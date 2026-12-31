import { describe, expect, it, vi } from 'vitest';
import { KIND } from '../content.ts';
import { newAppRecord, NO_DAY } from './apply.ts';
import { APPS_CAP, BACKUP_MAX_BYTES, backupFileName, backupFromSaved, backupSummary, fileProfile, makeBackup, readBackup, repairWatchDates, type BackupData } from './backup.ts';
import { cleanProfile, PRESETS } from './profile.ts';
import { emptyWatch, WATCH_MAX, type WatchState } from './watch.ts';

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

describe('ファイルに保存', () => {
  it('印（app・kind・version）と、保存した日時をつける。名前に日付。「設定の要約をAIに送る」は入れない', () => {
    const f = makeBackup(data, NOW);
    const { sendToAi: _ai, ...pf } = data.profile;
    expect(f).toEqual({ app: 'yukue', kind: 'settings', version: 1, savedAt: '2026-12-03T01:00:00.000Z', ...data, profile: pf });
    expect(makeBackup({ ...data, profile: { ...data.profile, sendToAi: true } }, NOW).profile).toEqual(pf);
    expect('sendToAi' in fileProfile({ ...data.profile, sendToAi: true })).toBe(false);
    expect(backupFileName('2026-12-03')).toBe('yukue-settings-2026-12-03.json');
  });

  it('保存したものを読み込むと、同じ中身にもどる（往復）', () => {
    const r = readBackup(JSON.stringify(makeBackup(data, NOW)), NOW);
    expect(r).toEqual({ ok: true, savedAt: '2026-12-03T01:00:00.000Z', data });
  });

  it('提出した日も、日を記録していない提出も、そのまま往復する', () => {
    const sent: BackupData = { ...data, apps: { a: { ...newAppRecord(), done: '2026-12-01' }, b: { ...newAppRecord(), done: NO_DAY } } };
    expect(readBackup(JSON.stringify(makeBackup(sent, NOW)), NOW)).toEqual({ ok: true, savedAt: '2026-12-03T01:00:00.000Z', data: sent });
  });

  it('控えの題がAIの題だという印（ai）も、そのまま往復する', () => {
    const withAi: BackupData = {
      ...data,
      watch: {
        ...watch,
        matters: [{ id: 'pc:ai', cur: 1, title: 'AIの題', ai: true }, ...watch.matters],
        deadlines: [{ key: 'up:pc:ai', title: 'AIの題', date: '2026-12-19', ai: true }, ...watch.deadlines]
      }
    };
    expect(readBackup(JSON.stringify(makeBackup(withAi, NOW)), NOW)).toEqual({ ok: true, savedAt: '2026-12-03T01:00:00.000Z', data: withAi });
  });

  it('見せたものの控え（shown）も、そのまま往復する。形のちがう控えのあるファイルは断る', () => {
    const at = '2026-12-01T03:00:00.000Z';
    const noted: BackupData = {
      ...data,
      watch: {
        ...watch,
        matters: watch.matters.map(m => ({ ...m, shown: { at, keys: ['2026-11-28:1a2b3c'] } })),
        conds: [{ id: 's1', q: '省エネの補助金', kind: ['補助金・助成金'], words: ['省エネ'], group: [0], aud: [], theme: [], area: ['全国'], shown: { at, keys: ['jg:a0W', 'prog:p~soon'] } }],
        deadlines: watch.deadlines.map(d => ({ ...d, shown: { at } }))
      }
    };
    expect(readBackup(JSON.stringify(makeBackup(noted, NOW)), NOW)).toEqual({ ok: true, savedAt: '2026-12-03T01:00:00.000Z', data: noted });
    const bad = { ...noted, watch: { ...noted.watch, conds: noted.watch.conds.map(c => ({ ...c, shown: { at, keys: [3] } })) } };
    expect(readBackup(JSON.stringify(makeBackup(bad as unknown as BackupData, NOW)), NOW)).toMatchObject({ ok: false });
  });

  it('何も入れていなくても保存・読み込みできる', () => {
    const empty: BackupData = { profile: cleanProfile(null), apps: {}, watch: emptyWatch(NOW) };
    expect(readBackup(JSON.stringify(makeBackup(empty, NOW)), NOW)).toMatchObject({ ok: true, data: empty });
  });
});

describe('ファイルから読み込む：ちがうファイルは断る', () => {
  it('JSON でない・ゆくえのファイルでない・版が新しい・大きすぎる（どれも、見に来た人のことばで断る）', () => {
    const bad = (text: string) => {
      const r = readBackup(text, NOW);
      expect(r.ok).toBe(false);
      return r.ok ? '' : r.message;
    };
    // 文字として読めないファイルも、ほかのファイルと同じく「ゆくえで保存した設定のファイルではありません」。形式の名前は言わない
    expect(bad('これは文章です')).toBe('ゆくえで保存した設定のファイルではありません。何も変えていません。ゆくえの「ファイルに保存」で作ったファイルをえらんでください。');
    expect(bad('')).toContain('ゆくえで保存した設定のファイルではありません');
    for (const t of ['これは文章です', '', '{"app":', JSON.stringify({ app: 'yukue', kind: 'settings' })]) expect(bad(t), t).not.toMatch(/JSON|形|版/);
    expect(bad('[1,2,3]')).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad('null')).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad(JSON.stringify({ profile: data.profile }))).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad(JSON.stringify({ app: 'yukue', kind: 'other', version: 1 }))).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad(JSON.stringify({ app: 'yukue', kind: 'settings' }))).toContain('ゆくえで保存した設定のファイルではありません');
    expect(bad(JSON.stringify({ app: 'yukue', kind: 'settings', version: 2 }))).toContain('新しい版');
    expect(bad(' '.repeat(BACKUP_MAX_BYTES + 1))).toContain('大きすぎます');
  });

  it('中身が読み直しで1つでも落ちたり変わったりするファイルは、何も変えずに断る（前は捨てて読んでいた）', () => {
    const raw = {
      app: 'yukue',
      kind: 'settings',
      version: 1,
      savedAt: 'きのう',
      profile: { kind: 'biz', bform: 'giant', staff: 12, aims: ['sales', 'sales', 'fly'], sendToAi: false },
      apps: { a: { step: 9, q1: 1, draft: { gaiyo: '文', x: 3 } }, b: 'こわれた記録' },
      watch: { matters: [{ id: '' }, { id: 'm-2', cur: 1.5 }], deadlines: [{ key: 'bad', date: '2026-12-15' }], follow: ['social', 'nope'], seen: 'いつか' }
    };
    const r = readBackup('\ufeff' + JSON.stringify(raw), NOW);
    expect(r).toEqual({ ok: false, message: 'ファイルの「設定」に、このサイトで読めない値があります。何も変えていません。' });
  });
});

describe('ファイルから読み込む：中身を1つずつ確かめる', () => {
  const file = (patch: Partial<Record<'profile' | 'apps' | 'watch', unknown>>) => JSON.stringify({ ...makeBackup(data, NOW), ...patch });
  const why = (text: string): string => {
    const r = readBackup(text, NOW);
    return r.ok ? '' : r.message;
  };

  it('形のちがう部分（断る文には「形」と言わない）', () => {
    expect(why(file({ profile: [] }))).toBe('ファイルの「設定」を読み取れませんでした。何も変えていません。');
    expect(why(file({ apps: 'x' }))).toBe('ファイルの「申請の準備の記録」を読み取れませんでした。何も変えていません。');
    expect(why(file({ watch: null }))).toBe('ファイルの「ウォッチ」を読み取れませんでした。何も変えていません。');
    expect(why(file({ watch: { ...watch, conds: 'x' } }))).toBe('ファイルの「ウォッチ」の「待ち受けの条件」を読み取れませんでした。何も変えていません。');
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

  it('設定：前の版のファイル（「useInAi」を持ち、「sendToAi」が無い）も読む。AIに送るかどうかは、オフとして読む', () => {
    const { sendToAi: _now, ...rest } = data.profile;
    for (const useInAi of [true, false]) {
      const r = readBackup(file({ profile: { ...rest, useInAi } }), NOW);
      expect(r).toEqual({ ok: true, savedAt: '2026-12-03T01:00:00.000Z', data: { ...data, profile: { ...data.profile, sendToAi: false } } });
    }
    // オン・オフでない値は断る
    expect(why(file({ profile: { ...data.profile, sendToAi: 'yes' } }))).toContain('「設定」に、このサイトで読めない値があります');
  });

  it('設定：ファイルは「設定の要約をAIに送る」をオンにしない。オンと書いてあるファイルも受け取り、オフとして読む（オンにするのは、その端末で本人が切りかえたとき）', () => {
    for (const sendToAi of [true, false]) {
      const r = readBackup(file({ profile: { ...data.profile, sendToAi } }), NOW);
      expect(r).toEqual({ ok: true, savedAt: '2026-12-03T01:00:00.000Z', data: { ...data, profile: { ...data.profile, sendToAi: false } } });
    }
    // いまの版のファイルは、その値を持たない
    const r = readBackup(JSON.stringify(makeBackup({ ...data, profile: { ...data.profile, sendToAi: true } }, NOW)), NOW);
    expect(r.ok && r.data.profile.sendToAi).toBe(false);
  });

  it('申請の準備の記録：いまの一覧に無い制度の記録も、そのまま読む。読めない値・多すぎる記録は断る', () => {
    const apps = { ...data.apps, 'old-hojokin': { ...newAppRecord(), q1: '前に書いた答え' } };
    expect(readBackup(file({ apps }), NOW)).toMatchObject({ ok: true, data: { apps } });
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, newAppRecord()]));
    expect(why(file({ apps: many(APPS_CAP) }))).toBe('');
    expect(why(file({ apps: many(APPS_CAP + 1) }))).toBe('ファイルの「申請の準備の記録」が多すぎます（200件まで）。何も変えていません。');
    expect(why(file({ apps: { 'jizoku-p': { ...newAppRecord(), step: 9 } } }))).toContain('「申請の準備の記録」に、このサイトで読めない値があります');
    expect(why(file({ apps: { 'jizoku-p': { ...newAppRecord(), draft: { gaiyo: 3 } } } }))).toContain('「申請の準備の記録」に、このサイトで読めない値があります');
  });

  it('ウォッチ：上限より長い並びは、読み直す前に断る。読めない項目も断る', () => {
    const many = Array.from({ length: WATCH_MAX.matters + 1 }, (_, i) => ({ id: `m-${i}`, cur: 0, title: '' }));
    expect(why(file({ watch: { ...watch, matters: many } }))).toBe('ファイルの「ウォッチ」の「追っている案件」が多すぎます（1000件まで）。何も変えていません。');
    const conds = Array.from({ length: WATCH_MAX.conds + 1 }, (_, i) => ({ id: `c${i}`, q: `語${i}`, kind: [], words: [`語${i}`], aud: [], theme: [], area: [] }));
    expect(why(file({ watch: { ...watch, conds } }))).toContain('「待ち受けの条件」が多すぎます（200件まで）');
    expect(why(file({ watch: { ...watch, deadlines: [{ key: 'bad', title: '', date: '2026-12-15' }] } }))).toContain('「ウォッチ」に、このサイトで読めない値があります');
    expect(why(file({ watch: { ...watch, follow: ['social', 'nope'] } }))).toContain('「ウォッチ」に、このサイトで読めない値があります');
    // 上限ちょうどは読める
    const ok = Array.from({ length: WATCH_MAX.matters }, (_, i) => ({ id: `m-${i}`, cur: 0, title: '' }));
    expect(why(file({ watch: { ...watch, matters: ok } }))).toBe('');
  });

  it('日付：読めても、画面の日付の関数が扱えない日時（とても遠い年）は断る。どこが読めないかを言う', () => {
    // 読み込むと、画面のどこにも何も出なくなっていた値（JavaScript の日時のいちばん遠い時刻）
    expect(why(file({ watch: { ...watch, seen: '+275760-09-13T00:00:00.000Z' } }))).toBe('ファイルの「ウォッチ」の、確認した日時が読めませんでした。何も変えていません。');
    expect(why(file({ watch: { ...watch, seen: '+010000-01-01T00:00:00.000Z' } }))).toBe('ファイルの「ウォッチ」の、確認した日時が読めませんでした。何も変えていません。');
    expect(why(file({ watch: { ...watch, seen: '9999-12-31T00:00:00.000Z' } }))).toBe('');
    expect(why(file({ watch: { ...watch, deadlines: [{ ...watch.deadlines[0], date: '2026-13-45' }] } }))).toBe('ファイルの「ウォッチ」の「締切」に、読めない日付があります。何も変えていません。');
    // 保存した日時は見せるだけの印：扱えない日時なら出さずに、中身は読む
    const r = readBackup(JSON.stringify({ ...makeBackup(data, NOW), savedAt: '+275760-09-13T00:00:00.000Z' }), NOW);
    expect(r).toEqual({ ok: true, savedAt: '', data });
  });

  it('とても長い並びも、読み直す前にすぐ断る（大きすぎるファイルは JSON として読まず、多すぎる並びは項目を1つも見ない）', () => {
    // 速さは時計ではなく、した仕事で確かめる：JSON として読んだ回数と、読んだウォッチの並びの項目を見た回数
    const realParse = JSON.parse;
    let itemReads = 0;
    const parse = vi.spyOn(JSON, 'parse').mockImplementation((t: string) => {
      const v = realParse(t) as { watch?: { matters?: unknown } };
      const list = v.watch?.matters;
      if (Array.isArray(list)) {
        // 番号で項目を読むたびに数える（長さを見るだけなら数えない）
        v.watch!.matters = new Proxy(list, {
          get: (o, k, r) => {
            if (typeof k === 'string' && /^\d+$/.test(k)) itemReads++;
            return Reflect.get(o, k, r) as unknown;
          }
        });
      }
      return v;
    });
    try {
      const huge = `{"app":"yukue","kind":"settings","version":1,"profile":${JSON.stringify(data.profile)},"apps":{},"watch":{"matters":[${'0,'.repeat(BACKUP_MAX_BYTES / 2)}0],"conds":[],"deadlines":[],"follow":[],"seen":"2026-12-01T00:00:00.000Z"}}`;
      expect(huge.length).toBeGreaterThan(BACKUP_MAX_BYTES);
      expect(why(huge)).toContain('大きすぎます');
      expect(parse).not.toHaveBeenCalled();
      const big = JSON.stringify({ ...makeBackup(data, NOW), watch: { ...watch, matters: new Array(300000).fill(0) } });
      expect(big.length).toBeLessThan(BACKUP_MAX_BYTES);
      expect(why(big)).toContain('多すぎます');
      expect(parse).toHaveBeenCalledTimes(1);
      expect(itemReads).toBe(0);
      // 数え方の確かめ：上限までの並びなら、読み直しで項目を見る（数えられている）
      expect(why(file({ watch: { ...watch, matters: [{ id: 'm-1', cur: 2, title: '子ども・子育て支援金' }, { id: 'm-2', cur: 0, title: '' }] } }))).toBe('');
      expect(itemReads).toBeGreaterThan(0);
    } finally {
      parse.mockRestore();
    }
  });
});

describe('読み込む前に見せる中身', () => {
  it('読み込む前に見せる、ひとこと', () => {
    expect(backupSummary(data, kindName)).toBe('設定：事業者 ・ ウォッチ 2件 ・ 申請の準備の記録 1件');
    expect(backupSummary({ profile: cleanProfile(null), apps: {}, watch: emptyWatch(NOW) }, kindName)).toBe('設定：なし ・ ウォッチ 0件 ・ 申請の準備の記録 0件');
  });
});

describe('保存されていた中身を読む（起動のとき・画面が出せなくなったときの控え）', () => {
  it('扱えない「確認した日時」はいまにし、読めない日付の締切は捨てる。直すところがなければ同じもの', () => {
    expect(repairWatchDates(watch, NOW)).toBe(watch);
    const bad = { ...watch, seen: '+275760-09-13T00:00:00.000Z', deadlines: [...watch.deadlines, { key: 'prog:x', title: 'X', date: '2026-99-01' }] };
    expect(repairWatchDates(bad, NOW)).toEqual({ ...watch, seen: NOW.toISOString() });
  });

  it('いまより先の日時（時計が進んでいた端末）は、いまにする。見せたものの控えの中身は残す。数分の先は、そのまま', () => {
    const [later, now] = ['2028-12-17T00:00:00.000Z', NOW.toISOString()];
    const w = (at: string): WatchState => ({
      ...watch,
      seen: at,
      matters: [{ id: 'm-1', cur: 0, title: '', shown: { at, keys: ['2026-12-01:a'] } }, { id: 'm-2', cur: 0, title: '' }],
      conds: watch.conds.map(c => ({ ...c, shown: { at } })),
      deadlines: [{ key: 'prog:x', title: 'X', date: '2027-01-12', shown: { at } }]
    });
    expect(repairWatchDates(w(later), NOW)).toEqual(w(now));
    const soon = w(new Date(NOW.getTime() + 60_000).toISOString());
    expect(repairWatchDates(soon, NOW)).toBe(soon);
    // ファイルから読むときも
    const r = readBackup(JSON.stringify({ ...makeBackup(data, NOW), watch: w(later) }), NOW);
    expect(r.ok && r.data.watch).toEqual(w(now));
  });

  it('保存されている文字から、ファイルに保存する形を作る。こわれた部分は捨て、日付は直す。何も無ければ null', () => {
    expect(backupFromSaved({ profile: null, apps: null, watch: null }, NOW)).toBeNull();
    const d = backupFromSaved({ profile: JSON.stringify(data.profile), apps: '{こわれた', watch: JSON.stringify({ ...watch, seen: '+275760-09-13T00:00:00.000Z' }) }, NOW);
    expect(d).toEqual({ profile: data.profile, apps: {}, watch: { ...watch, seen: NOW.toISOString() } });
    // 作ったファイルは、そのまま読み込める
    const r = readBackup(JSON.stringify(makeBackup(d as BackupData, NOW)), NOW);
    expect(r.ok).toBe(true);
  });
});
