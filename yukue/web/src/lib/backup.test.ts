import { describe, expect, it } from 'vitest';
import { KIND } from '../content.ts';
import { newAppRecord } from './apply.ts';
import { BACKUP_MAX_BYTES, backupFileName, backupSummary, makeBackup, readBackup, writeBackup, type BackupData, type KeyStore } from './backup.ts';
import { cleanProfile, PRESETS } from './profile.ts';
import { emptyWatch, type WatchState } from './watch.ts';

const NOW = new Date('2026-12-03T01:00:00.000Z');
const watch: WatchState = {
  matters: [{ id: 'm-1', cur: 2, title: '子ども・子育て支援金' }],
  conds: [],
  deadlines: [{ key: 'prog:jizoku-p', title: '小規模事業者持続化補助金（創業型）第4回', date: '2026-12-15' }],
  follow: ['social'],
  seen: '2026-12-01T00:00:00.000Z'
};
const data: BackupData = {
  profile: cleanProfile(PRESETS.biz),
  apps: { 'jizoku-p': { ...newAppRecord(), step: 2, q1: 'コーヒー豆を売っています', checks: { gbiz: true } } },
  watch
};
const kindName = (k: keyof typeof KIND): string => KIND[k];

function mapStore(): KeyStore & { data: Map<string, string> } {
  const m = new Map<string, string>();
  return { data: m, get: k => (m.has(k) ? (JSON.parse(m.get(k) as string) as unknown) : null), set: (k, v) => void m.set(k, JSON.stringify(v)) };
}

describe('ファイルに保存', () => {
  it('印（app・kind・version）と、保存した日時をつける。名前に日付', () => {
    const f = makeBackup(data, NOW);
    expect(f).toEqual({ app: 'yukue', kind: 'settings', version: 1, savedAt: '2026-12-03T01:00:00.000Z', ...data });
    expect(backupFileName('2026-12-03')).toBe('yukue-settings-2026-12-03.json');
  });

  it('保存したものを読み込むと、同じ中身にもどる（往復）', () => {
    const r = readBackup(JSON.stringify(makeBackup(data, NOW)), NOW);
    expect(r).toEqual({ ok: true, savedAt: '2026-12-03T01:00:00.000Z', data });
  });

  it('何も入れていなくても保存・読み込みできる', () => {
    const empty: BackupData = { profile: cleanProfile(null), apps: {}, watch: emptyWatch(NOW) };
    expect(readBackup(JSON.stringify(makeBackup(empty, NOW)), NOW)).toMatchObject({ ok: true, data: empty });
  });
});

describe('ファイルから読み込む：ちがうファイルは断る', () => {
  it('JSON でない・ゆくえのファイルでない・版が新しい・大きすぎる', () => {
    const bad = (text: string) => {
      const r = readBackup(text, NOW);
      expect(r.ok).toBe(false);
      return r.ok ? '' : r.message;
    };
    expect(bad('これは文章です')).toContain('JSON の形ではありません');
    expect(bad('')).toContain('JSON の形ではありません');
    expect(bad('[1,2,3]')).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad('null')).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad(JSON.stringify({ profile: data.profile }))).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad(JSON.stringify({ app: 'yukue', kind: 'other', version: 1 }))).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad(JSON.stringify({ app: 'yukue', kind: 'settings' }))).toContain('版が読めませんでした');
    expect(bad(JSON.stringify({ app: 'yukue', kind: 'settings', version: 2 }))).toContain('新しい版');
    expect(bad(' '.repeat(BACKUP_MAX_BYTES + 1))).toContain('大きすぎます');
  });

  it('中身が読み直しで1つでも落ちたり変わったりするファイルは、何も変えずに断る（前は捨てて読んでいた）', () => {
    const raw = {
      app: 'yukue',
      kind: 'settings',
      version: 1,
      savedAt: 'きのう',
      profile: { kind: 'biz', bform: 'giant', staff: 12, aims: ['sales', 'sales', 'fly'], useInAi: false },
      apps: { a: { step: 9, q1: 1, draft: { gaiyo: '文', x: 3 } }, b: 'こわれた記録' },
      watch: { matters: [{ id: '' }, { id: 'm-2', cur: 1.5 }], deadlines: [{ key: 'bad', date: '2026-12-15' }], follow: ['social', 'nope'], seen: 'いつか' }
    };
    const r = readBackup('\ufeff' + JSON.stringify(raw), NOW);
    expect(r).toEqual({ ok: false, message: 'ファイルの「設定」に、このサイトで読めない値があります。何も変えていません。' });
  });
});

describe('ファイルから読み込む：中身を1つずつ確かめる', () => {
  const file = (patch: Partial<Record<'profile' | 'apps' | 'watch', unknown>>) => JSON.stringify({ ...makeBackup(data, NOW), ...patch });
  const why = (text: string, ids?: ReadonlySet<string>): string => {
    const r = readBackup(text, NOW, ids ? { applyIds: ids } : {});
    return r.ok ? '' : r.message;
  };

  it('形のちがう部分', () => {
    expect(why(file({ profile: [] }))).toBe('ファイルの「設定」の形が読めませんでした。何も変えていません。');
    expect(why(file({ apps: 'x' }))).toBe('ファイルの「申請の準備の記録」の形が読めませんでした。何も変えていません。');
    expect(why(file({ watch: null }))).toBe('ファイルの「ウォッチ」の形が読めませんでした。何も変えていません。');
    expect(why(file({ watch: { ...watch, conds: 'x' } }))).toBe('ファイルの「ウォッチ」の「待ち受けの条件」の形が読めませんでした。何も変えていません。');
    expect(why(file({ watch: { ...watch, seen: 'いつか' } }))).toBe('ファイルの「ウォッチ」の、確認した日時が読めませんでした。何も変えていません。');
  });

  it('設定：都道府県は47のどれか、人数と年数は数字だけ。知らない値は断る', () => {
    expect(why(file({ profile: { ...data.profile, pref: 'アトランティス' } }))).toBe('ファイルの「都道府県」が、47都道府県のどれでもありません。何も変えていません。');
    expect(why(file({ profile: { ...data.profile, staff: '1e3' } }))).toBe('ファイルの「従業員の数」が、数字ではありません。何も変えていません。');
    expect(why(file({ profile: { ...data.profile, years: '-1' } }))).toBe('ファイルの「創業からの年数」が、数字ではありません。何も変えていません。');
    expect(why(file({ profile: { ...data.profile, bform: 'giant' } }))).toContain('「設定」に、このサイトで読めない値があります');
    expect(why(file({ profile: { ...data.profile, aims: ['sales', 'sales'] } }))).toContain('「設定」に、このサイトで読めない値があります');
    expect(why(file({ profile: { ...data.profile, extra: 1 } }))).toContain('「設定」に、このサイトで読めない値があります');
  });

  it('申請の準備の記録：準備できない制度のIDや、読めない値は断る', () => {
    const ids = new Set(['jizoku-p', 'jizoku-tsujo']);
    expect(why(file({}), ids)).toBe('');
    expect(why(file({ apps: { ...data.apps, '__proto__x': newAppRecord() } }), ids)).toBe('ファイルの「申請の準備の記録」に、このサイトで準備できない制度（__proto__x）があります。何も変えていません。');
    expect(why(file({ apps: { 'jizoku-p': { ...newAppRecord(), step: 9 } } }), ids)).toContain('「申請の準備の記録」に、このサイトで読めない値があります');
    expect(why(file({ apps: { 'jizoku-p': { ...newAppRecord(), draft: { gaiyo: 3 } } } }), ids)).toContain('「申請の準備の記録」に、このサイトで読めない値があります');
  });

  it('ウォッチ：上限より長い並びは、読み直す前に断る。読めない項目も断る', () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ id: `m-${i}`, cur: 0, title: '' }));
    expect(why(file({ watch: { ...watch, matters: many } }))).toBe('ファイルの「ウォッチ」の「追っている案件」が多すぎます（200件まで）。何も変えていません。');
    const conds = Array.from({ length: 51 }, (_, i) => ({ id: `c${i}`, q: `語${i}`, kind: [], words: [`語${i}`], aud: [], theme: [], area: [] }));
    expect(why(file({ watch: { ...watch, conds } }))).toContain('「待ち受けの条件」が多すぎます（50件まで）');
    expect(why(file({ watch: { ...watch, deadlines: [{ key: 'bad', title: '', date: '2026-12-15' }] } }))).toContain('「ウォッチ」に、このサイトで読めない値があります');
    expect(why(file({ watch: { ...watch, follow: ['social', 'nope'] } }))).toContain('「ウォッチ」に、このサイトで読めない値があります');
    // 上限ちょうどは読める
    const ok = Array.from({ length: 200 }, (_, i) => ({ id: `m-${i}`, cur: 0, title: '' }));
    expect(why(file({ watch: { ...watch, matters: ok } }))).toBe('');
  });

  it('とても長い並びも、読み直す前にすぐ断る', () => {
    const t0 = Date.now();
    const huge = `{"app":"yukue","kind":"settings","version":1,"profile":${JSON.stringify(data.profile)},"apps":{},"watch":{"matters":[${'0,'.repeat(600000)}0],"conds":[],"deadlines":[],"follow":[],"seen":"2026-12-01T00:00:00.000Z"}}`;
    expect(why(huge)).toContain('大きすぎます');
    const big = JSON.stringify({ ...makeBackup(data, NOW), watch: { ...watch, matters: new Array(300000).fill(0) } });
    expect(big.length).toBeLessThan(BACKUP_MAX_BYTES);
    expect(why(big)).toContain('多すぎます');
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('読み込んだ中身を書く', () => {
  it('起動のときに読む3つの場所に書き、読み返して確かめる', () => {
    const st = mapStore();
    expect(writeBackup(data, st)).toBe(true);
    expect([...st.data.keys()].sort()).toEqual(['apps', 'profile', 'watch']);
    expect(st.get('watch')).toEqual(watch);
  });

  it('保存できない場所なら false', () => {
    const broken: KeyStore = { get: () => null, set: () => undefined };
    expect(writeBackup(data, broken)).toBe(false);
  });

  it('読み込む前に見せる、ひとこと', () => {
    expect(backupSummary(data, kindName)).toBe('設定：事業者 ・ ウォッチ 2件 ・ 申請の準備 1件');
    expect(backupSummary({ profile: cleanProfile(null), apps: {}, watch: emptyWatch(NOW) }, kindName)).toBe('設定：なし ・ ウォッチ 0件 ・ 申請の準備 0件');
  });
});
