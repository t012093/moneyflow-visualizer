import { describe, expect, it } from 'vitest';
import { PAGE_SIZE } from '../content.ts';
import { landFile, waitFile } from '../data/load.ts';
import { buildModel, type Model } from '../data/model.ts';
import { appData, matter, update } from '../test/fixtures.ts';
import type { Change } from '../types.ts';
import { textArg } from './route.ts';
import { AppStore, pointedUpdateId, type Env } from './store.ts';
import { changesOf, updatesPageOf } from './updatesPage.ts';

const NOW = '2026-12-31T03:00:00Z';
const TODAY = '2026-12-31';
const change = (over: Partial<Change> = {}): Change => ({ name: '飲食料品の消費税', from: '8%', to: '1%', start: { on: '2027-04-01' }, checked: TODAY, ...over });
const LAW = 'gian:kaku-222-1';
const DATA = {
  updates: {
    generatedAt: NOW,
    items: [
      update({ id: 'curated:vat', sourceId: 'curated', type: 'tax', date: '2026-12-18', changes: [change(), change({ name: '働く人への支援金', from: undefined, to: '最大2.7万円', start: { fy: 2027 } })] }),
      update({ id: 'press:1', date: '2026-12-16' })
    ]
  },
  matters: {
    generatedAt: NOW,
    items: [matter({ id: LAW, origin: 'bill' as const, type: 'law' as const, steps: ['国会審議', '成立', '公布', '施行'], cur: 2, updateIds: ['curated:vat'] })]
  }
};
const model = buildModel(appData(DATA));

function setup(hash: string, m: Model = model) {
  const env: Env & { hash: string; writes: string[] } = {
    hash,
    writes: [],
    readHash: () => env.hash,
    writeHash: path => {
      env.hash = path;
      env.writes.push(path);
    },
    isOverlay: () => false,
    now: () => new Date(NOW)
  };
  return { env, store: new AppStore(m, env) };
}

describe('政策の動きのアドレスを、どちらのページで開くか', () => {
  it('#updates は変わることのページ、#updates/list と条件は一覧', () => {
    expect(updatesPageOf(model, '', TODAY)).toEqual({ kind: 'changes', key: null });
    for (const arg of ['list', 'type=law', 'q=%E5%AD%90&open=press%3A1', 'open=curated%3Avat']) expect(updatesPageOf(model, arg, TODAY), arg).toEqual({ kind: 'list', pointed: null });
  });

  it('1件の動き：変わることのページに行があれば、その行。無ければ、一覧の「この動き」。いまのデータに無ければ、変わることのページ', () => {
    expect(updatesPageOf(model, textArg('curated:vat'), TODAY)).toEqual({ kind: 'changes', key: 'curated:vat' });
    // 一覧に出していない法案のIDでも、人が中身を書いた、その法案の行
    expect(updatesPageOf(model, textArg(LAW), TODAY)).toEqual({ kind: 'changes', key: 'curated:vat' });
    expect(updatesPageOf(model, textArg('press:1'), TODAY)).toEqual({ kind: 'list', pointed: 'press:1' });
    expect(updatesPageOf(model, 'no-such', TODAY)).toEqual({ kind: 'changes', key: null });
  });

  it('ページから外れた行のアドレスは、同じ法律のほかの行ではなく、一覧の「この動き」で、その動きを開く', () => {
    // 次の国会で法律ができたあと：始まって1年を過ぎた1つめの中身だけが、ページから外れる（2つめは、半年あとに始まる）
    const [vat, press] = DATA.updates.items;
    const items = [{ ...vat!, changes: vat!.changes!.map((c, i) => (i ? { ...c, start: { on: '2027-10-01' } } : c)) }, press!];
    const next = matter({ id: 'gian:kaku-223-1', origin: 'bill' as const, type: 'law' as const, steps: ['国会審議', '成立', '公布', '施行'], cur: 2, updateIds: [] });
    const late = buildModel(appData({ updates: { generatedAt: NOW, items }, matters: { generatedAt: NOW, items: [...DATA.matters.items, next] } }));
    const at = (id: string, day: string) => updatesPageOf(late, textArg(id), day);
    expect(at('curated:vat', '2027-04-02')).toEqual({ kind: 'changes', key: 'curated:vat' });
    expect(at('curated:vat', '2028-04-01')).toEqual({ kind: 'changes', key: 'curated:vat' });
    expect(at('curated:vat', '2028-04-02')).toEqual({ kind: 'list', pointed: 'curated:vat' });
    expect(at('curated:vat~2', '2028-04-02')).toEqual({ kind: 'changes', key: 'curated:vat~2' });
    // 法案のIDは、その法案の、残っている行へ。1つも残っていなければ、一覧で
    expect(at(LAW, '2028-04-02')).toEqual({ kind: 'changes', key: 'curated:vat~2' });
    expect(at(LAW, '2028-10-02')).toEqual({ kind: 'list', pointed: 'curated:vat' });
    expect(at('curated:vat~2', '2028-10-02')).toEqual({ kind: 'list', pointed: 'curated:vat' });
    // 無い行の名前（…~9）は、元の動き
    expect(at('curated:vat~9', '2027-04-02')).toEqual({ kind: 'list', pointed: 'curated:vat' });
  });

  it('同じデータと日付なら、中身を作り直さない。日付が変わったら、作り直す', () => {
    const a = changesOf(model, TODAY);
    expect(changesOf(model, TODAY)).toBe(a);
    expect(changesOf(model, '2027-04-02')).not.toBe(a);
  });
});

describe('1件を指して開いたときの状態', () => {
  it.each([['curated:vat'], [LAW]])('変わることのページの行（%s）：その行まで動かす。いま読んでいる動きとして覚える', id => {
    const { store } = setup('updates/' + textArg(id));
    expect(store.getState()).toMatchObject({ view: 'updates', openUp: 'curated:vat', upLimit: PAGE_SIZE, reveal: { kind: 'up', id: 'curated:vat', arrived: true } });
    expect(pointedUpdateId(model, store.getState())).toBeNull();
    // 画面の中から開いても同じ（アドレスは、指したID）
    const s = setup('home');
    s.store.openUpdate(id);
    expect(s.env.hash).toBe('updates/' + textArg(id));
    expect(s.store.getState()).toMatchObject({ openUp: 'curated:vat', reveal: { kind: 'up', id: 'curated:vat' } });
  });

  it('行の無い動きは、一覧の「この動き」に開いて出す', () => {
    const { store } = setup('updates/' + textArg('press:1'));
    expect(store.getState()).toMatchObject({ openUp: 'press:1', reveal: { kind: 'up', id: 'press:1' } });
    expect(pointedUpdateId(model, store.getState())).toBe('press:1');
  });

  it('行の開け閉めは、アドレスを変えず、いま読んでいる動きだけを変える', () => {
    const { store, env } = setup('updates');
    store.readChange('curated:vat', true);
    expect(store.getState().openUp).toBe('curated:vat');
    // ほかの行を閉じても、開いている行のまま
    store.readChange('press:1', false);
    expect(store.getState().openUp).toBe('curated:vat');
    store.readChange('curated:vat', false);
    expect(store.getState().openUp).toBeNull();
    // 動きの記録が無い法案（案件だけ）の行は、指す動きが無い
    store.readChange('gian:kaku-222-9', true);
    expect(store.getState().openUp).toBeNull();
    expect(env.writes).toEqual([]);
  });

  it('中身がいくつもある動きでは、どの行を読んでいるか（openRow）も覚える。動きの名前だけのアドレスで来たら、その動きの全体（null）', () => {
    const row = (store: AppStore) => [store.getState().openUp, store.getState().openRow];
    const { store } = setup('updates');
    store.readChange('curated:vat', true);
    expect(row(store)).toEqual(['curated:vat', 'curated:vat']);
    store.readChange('curated:vat~2', true);
    expect(row(store)).toEqual(['curated:vat', 'curated:vat~2']);
    // 前に開いた行を閉じても、いま読んでいる行のまま。その行を閉じたら、何も読んでいない
    store.readChange('curated:vat', false);
    expect(row(store)).toEqual(['curated:vat', 'curated:vat~2']);
    store.readChange('curated:vat~2', false);
    expect(row(store)).toEqual([null, null]);
    // 行を指して見せる（帯の「くわしく見る」）・行のアドレス
    store.showChange('curated:vat~2');
    expect(row(store)).toEqual(['curated:vat', 'curated:vat~2']);
    store.openUpdate('curated:vat~2');
    expect(row(store)).toEqual(['curated:vat', 'curated:vat~2']);
    // 動きの名前だけで来たら、開くのは1つめの行でも、全体のこと。その行を閉じたら、何も読んでいない
    store.openUpdate('curated:vat');
    expect(row(store)).toEqual(['curated:vat', null]);
    store.readChange('curated:vat~2', false);
    expect(row(store)).toEqual(['curated:vat', null]);
    store.readChange('curated:vat', false);
    expect(row(store)).toEqual([null, null]);
    // 一覧に移ったら、残さない
    store.readChange('curated:vat~2', true);
    store.showUpdates('law', 'all');
    expect(row(store)).toEqual([null, null]);
  });

  it('いまのデータに無い1件を画面の中から開いたら、前に読んでいた動きは残さない', () => {
    const { store } = setup('updates');
    store.readChange('curated:vat', true);
    store.openUpdate('no-such');
    expect(store.getState()).toMatchObject({ openUp: null, openRow: null, reveal: null });
  });

  it('法案のIDで開いて、案件のファイルがあとから届いたら、その行まで動かす（読む人がまだ何もしていないとき）', () => {
    const waiting = waitFile(appData({ ...DATA, matters: { generatedAt: '', items: [] } }), 'matters');
    const landed = buildModel(landFile(waiting, { key: 'matters', ok: true, value: DATA.matters }));
    const { store } = setup('updates/' + textArg(LAW), buildModel(waiting));
    expect(store.getState()).toMatchObject({ openUp: null, reveal: null });
    store.replaceModel(landed, { reveal: true });
    expect(store.getState()).toMatchObject({ openUp: 'curated:vat', reveal: { kind: 'up', id: 'curated:vat' } });
    // 読む人が何かしたあとなら、動かさない
    const s = setup('updates/' + textArg(LAW), buildModel(waiting));
    s.store.replaceModel(landed);
    expect(s.store.getState().reveal).toBeNull();
  });
});
