import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewId } from '../content.ts';
import { newAppRecord } from '../lib/apply.ts';
import { makeBackup, readBackup } from '../lib/backup.ts';
import { cleanProfile, PF0, PRESETS } from '../lib/profile.ts';
import { readCond, type WatchState } from '../lib/watch.ts';
import { fakeStorage, jgrant, makeModel, matter, program } from '../test/fixtures.ts';
import { AppStore, type Env } from './store.ts';

const APPLY = { where: '窓口', whereNote: '', url: 'https://example.go.jp/', needs: [], draft: null };
const env: Env = {
  readHash: () => 'me',
  writeHash: (_v: ViewId) => undefined,
  isOverlay: () => false,
  now: () => new Date('2026-12-03T01:00:00.000Z')
};

describe('ファイルから読み込んだ中身で置きかえる（restore）', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('保存して、画面の状態もすぐ変わる（読み込み直さない）', () => {
    const store = new AppStore(makeModel(), env);
    let changes = 0;
    store.subscribe(() => changes++);
    const pf = cleanProfile(PRESETS.biz);
    const apps = { 'jizoku-p': { ...newAppRecord(), step: 2, q1: '豆を売る' } };
    const watch: WatchState = { matters: [], conds: [], deadlines: [{ key: 'prog:jizoku-p', title: '持続化', date: '2026-12-15' }], follow: ['social'], seen: '2026-12-01T00:00:00.000Z' };
    store.restore({ pf, apps, watch });
    const st = store.getState();
    expect(st.pf).toEqual(pf);
    expect(st.apps).toEqual(apps);
    expect(st.watch).toEqual(watch);
    expect(changes).toBeGreaterThan(0);
    expect(JSON.parse(ls.getItem('yukue.profile') ?? 'null')).toEqual(pf);
    expect(JSON.parse(ls.getItem('yukue.apps') ?? 'null')).toEqual(apps);
    expect(JSON.parse(ls.getItem('yukue.watch') ?? 'null')).toEqual(watch);
    // 読み込み直しても、同じ中身
    const again = new AppStore(makeModel(), env).getState();
    expect(again.pf).toEqual(pf);
    expect(again.apps).toEqual(apps);
    expect(again.watch.deadlines).toEqual(watch.deadlines);
  });

  it('このサイトが持てる記録は、どれも、ファイルに保存して読み込むと、同じ中身にもどる', () => {
    const programs = [program({ id: 'p1', apply: APPLY, deadline: '2026-12-15', cutoffs: [{ what: '発行依頼', date: '2026-12-10' }] }), program({ id: 'p2', apply: APPLY }), program({ id: 'p3', apply: APPLY })];
    const model = makeModel({
      programs,
      jgrants: { generatedAt: '', items: [jgrant({ id: 'j1', end: '2026-12-20' })] },
      matters: { generatedAt: '', items: [matter({ id: 'm:a' }), matter({ id: 'm:b' })] }
    });
    // 一覧から外れた制度の記録と、前からの記録（年の無い、提出した日）
    ls.setItem('yukue.apps', JSON.stringify({ 'old-hojokin': { ...newAppRecord(), step: 1, q1: '前の答え' }, 'old-done': { ...newAppRecord(), done: '11月24日' } }));
    const store = new AppStore(model, env);
    const roundTrip = (): void => {
      const { pf, apps, watch } = store.getState();
      const r = readBackup(JSON.stringify(makeBackup({ profile: pf, apps, watch }, env.now())), env.now());
      expect(r).toMatchObject({ ok: true, data: { profile: { ...pf, sendToAi: false }, apps, watch } });
    };
    roundTrip();
    // 設定：立場ごとに、どの項目も
    for (const [kind, x] of Object.entries({
      person: { kids: ['pre', 'school'], work: 'emp', koyo: 'yes', income: 'b' },
      biz: { bform: 'sole', staff: '0', years: '999999', industry: 'shop', aims: ['sales', 'wage'] },
      npo: { oform: 'npo', staff: '5' },
      local: {}
    })) {
      const pf = cleanProfile({ ...PF0, kind, pref: '北海道', ...x, sendToAi: true });
      expect(pf).toMatchObject(x);
      store.restore({ pf, apps: store.getState().apps, watch: store.getState().watch });
      roundTrip();
    }
    // 申請の準備：始めただけ・印・答え・書きかけと空の下書き・提出した
    store.startApply('p1');
    store.setStep('p1', 3);
    store.setCheck('p1', 'c:対象か', true);
    store.setCheck('p1', 'n1', false);
    store.setAnswer('p1', 'q1', '答え\n2行目「かぎ」');
    store.setDraftPart('p1', 'gaiyo', '【要記入：時期】');
    store.setDraftPart('p1', 'kouka', '');
    store.startApply('p2');
    store.setDone('p2', true);
    roundTrip();
    // ウォッチ：案件、待ち受け、制度と補助金の締切、分野
    expect(store.watchMatter('m:a')).toBe(true);
    for (const q of ['省エネの補助金', '子育ての法案', '東京都の中小企業向けの補助金']) store.addCondition(readCond(q));
    expect(store.toggleDeadline('prog:p1')).toBe(true);
    expect(store.toggleDeadline('jg:j1')).toBe(true);
    store.toggleFollow('social');
    const { watch, apps } = store.getState();
    expect([watch.matters.length, watch.conds.length, watch.deadlines.length, watch.follow.length, Object.keys(apps).length]).toEqual([1, 3, 2, 1, 4]);
    roundTrip();
    store.markSeen();
    roundTrip();
  });
});
