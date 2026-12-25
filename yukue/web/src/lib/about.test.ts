import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { RunReport, SourceStatus } from '../types.ts';
import { collectedText } from './dates.ts';
import {
  ABOUT_SECTIONS,
  JGRANTS_PORTAL,
  collectionStatus,
  groupAsOf,
  groupLine,
  oldestIso,
  sourceName,
  sourcePage,
  DATA_NAMES,
  dataName,
  humanPage,
  missingText,
  plainCiteName,
  DATA_CREDIT_RULE,
  DATA_CREDITS,
  DIET_PROCESSED,
  DIET_TERMS,
  FONT_CREDITS,
  PHRASE_CREDIT,
  FONT_LICENSE,
  GRANTS_PROCESSED,
  LAW_SECTION_ID,
  NEWS_PROCESSED,
  NEWS_TERMS,
  PUBLIC_DATA_LICENSE,
  aboutSectionOf,
  openFoldsOf,
  withOpenFolds,
  failReason,
  failStreak,
  isManual,
  latestIso,
  manualText,
  routineNote,
  routineOnlyIds,
  sourceOverview,
  sourceState
} from './about.ts';

const repo = (p: string): string => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const web = (p: string): string => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

const src = (over: Partial<SourceStatus>): SourceStatus => ({ id: 'x', name: 'x', kind: 'rss', url: 'https://example.go.jp', ok: true, fetched: 0, added: 0, ms: 0, ...over });

describe('節の id', () => {
  it('id は重ならず、どれも about- で始まる（#about/<id> で移る）', () => {
    const ids = ABOUT_SECTIONS.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(id => /^about-[a-z]+$/.test(id))).toBe(true);
    expect(ids).toContain(LAW_SECTION_ID);
  });

  it('知っている節だけを返す', () => {
    expect(aboutSectionOf('about-apply')).toBe('about-apply');
    expect(aboutSectionOf(' about-limits ')).toBe('about-limits');
    expect(aboutSectionOf('')).toBeNull();
    expect(aboutSectionOf('main')).toBeNull();
    expect(aboutSectionOf('about-')).toBeNull();
  });

  it('開いている本文の名前は、履歴の項目に書き、ほかの値は消さない。書いていない・形がちがうときは null', () => {
    const state = withOpenFolds({ ykPos: 'a' }, ['about-rules/段階', 'about-credits/news']);
    expect(state).toEqual({ ykPos: 'a', abOpen: ['about-rules/段階', 'about-credits/news'] });
    expect(openFoldsOf(state)).toEqual(['about-rules/段階', 'about-credits/news']);
    // どれもたたんで離れたときは、空の並び（はじめて来たときの null とは、ちがう）
    expect(openFoldsOf(withOpenFolds(null, []))).toEqual([]);
    for (const odd of [null, undefined, 'x', [], {}, { abOpen: 'about-rules' }, { abOpen: [1] }]) expect(openFoldsOf(odd)).toBeNull();
  });
});

describe('情報源の記録', () => {
  it('続けて失敗した回数は、2回からだけ書く', () => {
    expect(failStreak({ failures: undefined })).toBeNull();
    expect(failStreak({ failures: 1 })).toBeNull();
    expect(failStreak({ failures: 3 })).toBe('3回つづけて失敗');
    expect(failStreak({ failures: 1200 })).toBe('1,200回つづけて失敗');
  });

  it('集められなかったわけは、ふつうのことばで（応答の番号・英語・住所は見せない）。分からないものは、分からないと言う', () => {
    const say = (error?: string): string => failReason({ error });
    expect(say('HTTP 403 https://www.example.go.jp/')).toBe('相手のサイトが、自動での取得を受け付けませんでした');
    expect(say('HTTP 404 https://www.example.go.jp/')).toBe('いつものページが見つかりませんでした');
    expect(say('HTTP 503 https://www.example.go.jp/')).toBe('相手のサイトが、応えられない状態でした');
    expect(say('新着の並びを読み取れませんでした（ページの作りが変わった可能性があります）')).toBe('相手のページの作りが変わったらしく、読み取れませんでした');
    expect(say('フィードとして読めませんでした（RSS・RDF・Atom のいずれでもない）')).toBe('相手のページの作りが変わったらしく、読み取れませんでした');
    expect(say('取得できませんでした: https://www.example.go.jp/（The operation was aborted due to timeout）')).toBe('時間までに、返事がありませんでした');
    expect(say('取得できませんでした: https://www.example.go.jp/（fetch failed）')).toBe('相手のサイトにつながりませんでした');
    for (const e of [undefined, '', 'TypeError: x is not a function', 'HTTP 418 https://www.example.go.jp/']) expect(say(e)).toBe('わけは、収集の記録からは分かりません');
  });

  it('いまの状態：取れた・1回だけ失敗・続けて失敗', () => {
    expect(sourceState({ ok: true, failures: 5 })).toBe('ok');
    expect(sourceState({ ok: false })).toBe('failed');
    expect(sourceState({ ok: false, failures: 1 })).toBe('failed');
    expect(sourceState({ ok: false, failures: 2 })).toBe('failing');
  });

  it('手で取り込む情報源（refresh が manual）は、取れた・失敗ではなく「手で更新」と、最後に取り込んだ日（日本時間）', () => {
    expect(isManual({ refresh: 'manual' })).toBe(true);
    expect(isManual({})).toBe(false);
    expect(sourceState({ ok: true, refresh: 'manual' })).toBe('manual');
    // 記録が失敗を持っていても、失敗とは言わない
    expect(sourceState({ ok: false, failures: 4, refresh: 'manual' })).toBe('manual');
    // 最後に取り込んだ日時は、集めた日時と同じ形（日・時刻・古さ。lib/dates.ts の collectedText）
    expect(manualText({ ok: true, lastOk: '2026-12-02T20:33:08.090Z' }, '2026-12-03')).toBe('手で更新 ・ 最後に取り込んだのは 12月3日（木）5:33（きょう）');
    expect(manualText({ ok: true, checkedAt: '2026-11-30T01:00:00Z' }, '2026-12-03')).toBe('手で更新 ・ 最後に取り込んだのは 11月30日（月）10:00（3日前）');
    expect(manualText({ ok: true, checkedAt: '2026-11-30T01:00:00Z' }, '2027-01-14')).toBe('手で更新 ・ 最後に取り込んだのは 2026年11月30日（月）10:00（45日前）');
    expect(manualText({ ok: false, checkedAt: '2026-11-30T01:00:00Z' }, '2026-12-03')).toBe('手で更新');
    expect(manualText({ ok: true, lastOk: 'x' }, '2026-12-03')).toBe('手で更新');
  });

  it('定例の発表しか届いていない情報源：取れていて、直近14日の一覧の項目がどれも定例の発表のもの（収集のまとめの注意と同じ決まり）', () => {
    // 記録の開始は日本時間 12月6日。14日は 11月23日から（collector/test/health-cli.test.ts と同じ例）
    // press は、定例の発表だけを届けると登録した情報源（収集の記録の routine。大臣会見のフィード）。定例の発表しか届かなくても、入れない
    const report = { startedAt: '2026-12-05T22:00:00Z', sources: [src({ id: 'onlyroutine' }), src({ id: 'recent' }), src({ id: 'stale' }), src({ id: 'normal' }), src({ id: 'quiet' }), src({ id: 'ng', ok: false }), src({ id: 'rs', refresh: 'manual' }), src({ id: 'press', routine: true })] };
    const it = (sourceId: string, date: string, noise: boolean) => ({ sourceId, date, noise });
    const items = [
      it('onlyroutine', '2026-12-05', true),
      it('recent', '2026-12-05', true), it('recent', '2026-11-23', false),
      it('stale', '2026-12-04', true), it('stale', '2026-11-22', false),
      it('normal', '2026-12-01', false),
      it('quiet', '2026-11-01', true),
      it('ng', '2026-12-05', true),
      it('rs', '2026-12-05', true),
      it('press', '2026-12-05', true), it('press', '2026-12-04', true),
      it('curated', '2026-12-05', true)
    ];
    expect([...routineOnlyIds(report, items)].sort()).toEqual(['onlyroutine', 'stale']);
    // 印の無い前の記録（印を書くようになる前の収集）では、これまでどおり入る
    expect([...routineOnlyIds({ ...report, sources: report.sources.map(s => ({ ...s, routine: undefined })) }, items)].sort()).toEqual(['onlyroutine', 'press', 'stale']);
    expect(routineOnlyIds(null, items).size).toBe(0);
    expect(routineOnlyIds({ ...report, startedAt: 'x' }, items).size).toBe(0);
    // 表の結果：取れていても「取れた」ではなく、定例の発表だけ。失敗と手で取り込むものは、そちらが先
    expect(sourceState({ ok: true }, true)).toBe('routine');
    expect(sourceState({ ok: false, failures: 3 }, true)).toBe('failing');
    expect(sourceState({ ok: true, refresh: 'manual' }, true)).toBe('manual');
    expect(routineNote(1)).toBe('1つは、定例の発表しか届いていません');
    expect(routineNote(10)).toBe('10個は、定例の発表しか届いていません');
    expect(routineNote(0)).toBeNull();
  });

  it('手で取り込む情報源は、取れなかった情報源に数えない', () => {
    const o = sourceOverview([[src({ id: 'rs', kind: 'file', ok: false, failures: 3, refresh: 'manual', lastOk: '2026-11-01T00:00:00Z' }), src({ id: 'env', ok: false })]]);
    expect([o.sources, o.failing]).toEqual([2, 1]);
  });

  it('いちばん新しい日時。読めない値は飛ばす', () => {
    expect(latestIso(['2026-11-24T22:35:43.761Z', '2026-12-02T20:33:08.090Z', 'x', null, undefined])).toBe('2026-12-02T20:33:08.090Z');
    expect(latestIso([])).toBeNull();
    expect(latestIso(['', 'nope'])).toBeNull();
  });

  it('2つの記録をまとめて数える（同じ id は1つ、取り方ごと、取れなかったもの、最後に取れた日時）', () => {
    const a = [
      src({ id: 'mof', kind: 'rss', checkedAt: '2026-11-24T22:35:43.761Z', lastOk: '2026-11-24T22:35:43.761Z' }),
      src({ id: 'env', kind: 'html', ok: false, failures: 3, lastOk: '2026-11-20T00:00:00Z', checkedAt: '2026-11-30T00:00:00Z' })
    ];
    const b = [src({ id: 'rs', kind: 'file', checkedAt: '2026-12-02T20:33:08.090Z' }), src({ id: 'mof', kind: 'api' })];
    const o = sourceOverview([a, b, null]);
    expect(o.sources).toBe(3);
    expect(o.failing).toBe(1);
    expect(o.kinds).toEqual({ rss: 1, html: 1, api: 0, file: 1 });
    // 取れなかった情報源の「確かめた日時」は、取れた日時ではない
    expect(o.lastOk).toBe('2026-12-02T20:33:08.090Z');
    expect(sourceOverview([]).lastOk).toBeNull();
  });

  it('実際の記録（runs/latest.json と runs/datasets.json）', () => {
    const latest = readJson(repo('data/runs/latest.json')) as { sources: SourceStatus[] };
    const datasets = readJson(repo('data/runs/datasets.json')) as { sources: SourceStatus[] };
    const o = sourceOverview([latest.sources, datasets.sources]);
    expect(o.sources).toBe(new Set([...latest.sources, ...datasets.sources].map(s => s.id)).size);
    expect(o.kinds.rss + o.kinds.html + o.kinds.api + o.kinds.file).toBe(o.sources);
    expect(o.lastOk).not.toBeNull();
  });
});

describe('収集の記録のまとめ（ホームの一行と、このサイトについて）', () => {
  const TODAY = '2026-12-03';
  const report = (sources: SourceStatus[]): RunReport => ({ startedAt: '', finishedAt: '', sources, totals: { fetched: 0, added: 0, items: 0 } });
  const updates = report([
    src({ id: 'mof', kind: 'rss', checkedAt: '2026-11-24T22:38:54.219Z' }),
    src({ id: 'env', kind: 'html', checkedAt: '2026-11-24T22:35:43.761Z' }),
    src({ id: 'jgrants', kind: 'api', ok: false, failures: 2, lastOk: '2026-11-20T00:00:00Z' })
  ]);
  const datasets = report([src({ id: 'rs', kind: 'file', checkedAt: '2026-12-02T20:33:08.090Z' }), src({ id: 'catalog', kind: 'api', checkedAt: '2026-12-02T17:11:32.278Z' })]);
  const ready = (r: RunReport) => ({ state: 'ready' as const, report: r });

  it('2つの記録をまとめて数え、記録ごとに、取れた情報源のうち、いちばん古い取れた日時を出す', () => {
    const c = collectionStatus(ready(updates), ready(datasets));
    expect([c.sources, c.failing, c.loading, c.unread.length]).toEqual([5, 1, false, 0]);
    expect(c.kinds).toEqual({ rss: 1, html: 1, api: 2, file: 1 });
    // 動き：取れた2つのうち古いほう（取れなかった jgrants の11月20日は、一行の「1つは取れませんでした」で言う）。
    // 事業と目録：同じ日に取れた2つのうち、古いほう（目録の 17:11。事業の 20:33 で、記録の全体を新しく見せない）
    expect(c.groups.map(g => [g.key, g.sources, g.failing, g.lastOk])).toEqual([
      ['updates', 3, 1, '2026-11-24T22:35:43.761Z'],
      ['datasets', 2, 0, '2026-12-02T17:11:32.278Z']
    ]);
    // 8日前に集めた動きと、きょう集めた事業を、それぞれの日で書く（どちらかの日で全体を言わない）
    expect(c.groups.map(g => groupLine(g, TODAY))).toEqual(['11月25日（水）7:35（8日前） ・ 3の情報源（1つは取れませんでした）', '12月3日（木）2:11（きょう） ・ 2の情報源']);
  });

  it('1つの記録に取り込んだ日のちがう情報源があれば、古いほうの日で書く（新しいほうの日で、記録の全体を新しく見せない）', () => {
    // 実際にあった形（runs/datasets.json）：事業と支出先は手で12月3日に取り込み、データの目録は12月14日に集めた
    const big = report([
      src({ id: 'rs', kind: 'file', refresh: 'manual', checkedAt: '2026-12-02T20:33:08.090Z', lastOk: '2026-12-02T20:33:08.090Z' }),
      src({ id: 'catalog', kind: 'api', checkedAt: '2026-12-14T09:11:31.269Z', lastOk: '2026-12-14T09:11:31.269Z' })
    ]);
    const g = collectionStatus(ready(updates), ready(big)).groups[1]!;
    expect(g.lastOk).toBe('2026-12-02T20:33:08.090Z');
    expect(groupLine(g, '2026-12-18')).toBe('12月3日（木）5:33（15日前） ・ 2の情報源');
    // 手で取り込む情報源は、失敗の印があっても、最後に取り込んだ日時のデータを載せている（失敗とは数えない）
    const stale = report([src({ id: 'rs', kind: 'file', refresh: 'manual', ok: false, failures: 1, lastOk: '2026-12-02T20:33:08.090Z' }), src({ id: 'catalog', kind: 'api', checkedAt: '2026-12-14T09:11:31.269Z' })]);
    expect(collectionStatus(ready(updates), ready(stale)).groups[1]!.lastOk).toBe('2026-12-02T20:33:08.090Z');
    // どれからも取れていなければ、最後に取れた日時のうち新しいほう（一行は「（2つは取れませんでした）」と言う）
    const none = report([src({ id: 'a', ok: false, failures: 2, lastOk: '2026-11-20T00:00:00Z' }), src({ id: 'b', ok: false, failures: 1, lastOk: '2026-11-22T00:00:00Z' })]);
    const n = collectionStatus(ready(none), ready(big)).groups[0]!;
    expect([n.lastOk, groupLine(n, TODAY)]).toEqual(['2026-11-22T00:00:00Z', '11月22日（日）9:00（11日前） ・ 2の情報源（2つは取れませんでした）']);
    expect(groupAsOf([])).toBeNull();
    expect(oldestIso(['2026-12-14T09:11:31.269Z', 'x', null, '2026-12-02T20:33:08.090Z'])).toBe('2026-12-02T20:33:08.090Z');
  });

  it('読めない記録は数に入れず、読めなかったと言う（0とは言わない）。読み込み中は数を決めない', () => {
    const c = collectionStatus({ state: 'absent', report: null }, { state: 'failed', report: null });
    expect([c.sources, c.failing, c.unread.map(g => g.key)]).toEqual([0, 0, ['updates', 'datasets']]);
    expect(c.groups.map(g => groupLine(g, TODAY))).toEqual(['収集の記録は、まだありません', '収集の記録を読み込めませんでした']);
    const l = collectionStatus(ready(updates), { state: 'loading', report: null });
    expect([l.loading, l.sources, l.unread.length]).toEqual([true, 3, 0]);
    expect(groupLine(l.groups[1]!, TODAY)).toBe('読み込んでいます');
    // ready でも中身がなければ、読めなかったものとして扱う
    expect(collectionStatus({ state: 'ready', report: null }, ready(datasets)).unread.map(g => g.key)).toEqual(['updates']);
    expect(groupLine(collectionStatus(ready(report([])), ready(datasets)).groups[0]!, TODAY)).toBe('収集の記録は、まだありません');
  });

  it('日時の書き方：きょう・きのう・何日前（政策の動きの「集めた日時」と同じ関数：lib/dates.ts の collectedText）', () => {
    expect(collectedText('2026-12-03T01:05:00Z', TODAY)).toBe('12月3日（木）10:05（きょう）');
    expect(collectedText('2026-12-02T10:00:00Z', TODAY)).toBe('12月2日（水）19:00（きのう）');
    expect(collectedText('2026-11-24T22:38:55.789Z', TODAY)).toBe('11月25日（水）7:38（8日前）');
    expect(collectedText('x', TODAY)).toBeNull();
    expect(collectedText(null, TODAY)).toBeNull();
  });

  it('実際の記録：動きと補助金の情報源と、事業と目録の情報源を合わせた数', () => {
    const latest = readJson(repo('data/runs/latest.json')) as RunReport;
    const big = readJson(repo('data/runs/datasets.json')) as RunReport;
    const c = collectionStatus(ready(latest), ready(big));
    expect(c.sources).toBe(latest.sources.length + big.sources.length);
    expect(c.groups[0]?.sources).toBe(latest.sources.length);
    expect(c.groups.every(g => g.lastOk)).toBe(true);
  });
});

describe('情報源の名前とページ', () => {
  it('機械が読む窓口の名前は、ふつうのことばに', () => {
    expect(sourceName({ id: 'jgrants', name: 'Jグランツ（補助金の公開API）' })).toBe('Jグランツ（補助金の一覧）');
    expect(sourceName({ id: 'mof', name: '財務省 新着情報' })).toBe('財務省 新着情報');
  });

  it('新着の配信と窓口は、そのサイトのトップページへ。ページはそのまま。https でなければ null', () => {
    expect(sourcePage({ id: 'kantei', kind: 'rss', url: 'https://www.kantei.go.jp/index-jnews.rdf' })).toBe('https://www.kantei.go.jp/');
    expect(sourcePage({ id: 'jgrants', kind: 'api', url: 'https://api.jgrants-portal.go.jp/exp/v1/public/subsidies' })).toBe(JGRANTS_PORTAL);
    expect(sourcePage({ id: 'env', kind: 'html', url: 'https://www.env.go.jp/press/index.html' })).toBe('https://www.env.go.jp/press/index.html');
    expect(sourcePage({ id: 'x', kind: 'rss', url: 'http://example.go.jp/a.rss' })).toBeNull();
    expect(sourcePage({ id: 'x', kind: 'html', url: 'nope' })).toBeNull();
  });

  it('実際の記録：どの情報源にも、人が読める https のページがある', () => {
    const latest = readJson(repo('data/runs/latest.json')) as RunReport;
    const big = readJson(repo('data/runs/datasets.json')) as RunReport;
    for (const s of [...latest.sources, ...big.sources]) {
      const page = sourcePage(s);
      expect(page, s.id).toMatch(/^https:\/\//);
      expect(page, s.id).not.toMatch(/\.(rdf|rss|xml)$/);
      expect(sourceName(s), s.id).not.toMatch(/API|RSS/);
    }
  });
});

describe('人が読むページと、資料の名前', () => {
  it('配信のファイルと窓口は、そのサイトのトップページへ', () => {
    expect(humanPage('https://www.mof.go.jp/news.rss')).toBe('https://www.mof.go.jp/');
    expect(humanPage('https://www.kantei.go.jp/index-jnews.rdf')).toBe('https://www.kantei.go.jp/');
    expect(humanPage('https://laws.e-gov.go.jp/api/1/lawdata/329AC0000000164')).toBe('https://laws.e-gov.go.jp/');
    expect(humanPage('https://www.mof.go.jp/policy/budget/reference/statistics/19b.xlsx')).toBe('https://www.mof.go.jp/policy/budget/reference/statistics/19b.xlsx');
    expect(humanPage('https://example.go.jp/a.html', true)).toBe('https://example.go.jp/');
    expect(humanPage('http://example.go.jp/a.html')).toBeNull();
    expect(humanPage('')).toBeNull();
  });

  it('名前の「（ＲＳＳ）」は「（新着の配信）」に。ほかは、そのまま', () => {
    expect(plainCiteName('財務省「新着情報」（ＲＳＳ）')).toBe('財務省「新着情報」（新着の配信）');
    expect(plainCiteName('首相官邸 (RSS)')).toBe('首相官邸 （新着の配信）');
    expect(plainCiteName('財務省「令和８年度予算のポイント」')).toBe('財務省「令和８年度予算のポイント」');
  });

  it('実際の予算のデータ：どの出典にも人が読める https のページがあり、名前に RSS・API がない', () => {
    const budget = readJson(repo('data/budget/current.json')) as { sources: { id: string; name: string; url: string }[] };
    expect(budget.sources.length).toBeGreaterThan(0);
    for (const s of budget.sources) {
      expect(humanPage(s.url), s.id).toMatch(/^https:\/\//);
      expect(humanPage(s.url), s.id).not.toMatch(/\.(rdf|rss|xml)$|\/api\//);
      expect(plainCiteName(s.name), s.id).not.toMatch(/RSS|ＲＳＳ|API/);
    }
  });
});

describe('読めなかったデータの、ふつうの名前', () => {
  const files = readJson(web('src/data/files.json')) as Record<string, string>;

  it('起動のときに読むファイルの1つずつに、呼び名がある（ファイルの名前ではない）', () => {
    expect(Object.keys(DATA_NAMES).sort()).toEqual(Object.keys(files).sort());
    for (const path of Object.values(files)) {
      expect(dataName(path), path).not.toMatch(/\.json|\//);
      expect(dataName(path), path).not.toBe('データの一部');
    }
    expect(dataName('nope.json')).toBe('データの一部');
  });

  it('読めなかったことを、ファイルの名前も応答の番号も出さずに言う', () => {
    expect(missingText({ path: files.run ?? '' })).toBe('収集の記録（読み込めませんでした）');
    expect(missingText({ path: files.briefing ?? '' })).toBe('動きのまとめ（読み込めませんでした）');
    for (const path of Object.values(files)) expect(missingText({ path })).not.toMatch(/\d{3}|\.json/);
  });
});

describe('出典と利用の条件は、リポジトリにある文とデータから', () => {
  it('名前・URL・規約の名前は、データの source と同じ', () => {
    const files = ['data/rs/index.json', 'data/catalog/datasets.json'].map(p => readJson(repo(p)) as { source: { name: string; url: string; license: string } });
    for (const [i, f] of files.entries()) {
      const c = DATA_CREDITS[i];
      expect(c).toBeDefined();
      expect({ name: c?.name, url: c?.url, license: c?.license }).toEqual(f.source);
    }
  });

  it('出典の書き方と加工の説明は、docs/datasets.md の「出典と利用の条件」と同じ', () => {
    const doc = readFileSync(repo('docs/datasets.md'), 'utf8');
    const part = doc.slice(doc.indexOf('## 出典と利用の条件'));
    expect(part.indexOf('## 出典と利用の条件')).toBe(0);
    expect(part).toContain(DATA_CREDIT_RULE);
    // 加工の説明は、文書の文の「CSV の数字」だけを、ふつうのことばにしたもの
    const plain = part.replaceAll('CSV の数字', 'ダウンロードした表の数字');
    for (const c of DATA_CREDITS) {
      expect(part).toContain(`「${c.credit}」`);
      expect(plain).toContain(c.processed);
      expect(c.processed).not.toMatch(/CSV|API|RSS/);
      expect(part).toContain(c.license);
    }
  });

  it('政策の動き・議案の集め先の利用の条件：名前・情報源・ページは、docs/data-terms.md の表と同じ', () => {
    const doc = readFileSync(repo('docs/data-terms.md'), 'utf8');
    // 表の行：| 集め先 | `id`・`id` | 利用の条件のページ | …
    const rows = [...doc.matchAll(/^\| ([^|]+) \| ((?:`[a-z0-9_-]+`・?)+) \| (\S+) \|/gm)].map(m => ({ name: m[1], ids: [...(m[2] ?? '').matchAll(/`([^`]+)`/g)].map(x => x[1]), url: m[3] }));
    expect(rows.length).toBeGreaterThan(3);
    // Jグランツの行は、公開APIの仕様のページ（画面には、Jグランツのサイトへのリンクを出す）
    expect(rows.filter(r => !r.ids.includes('jgrants'))).toEqual([...NEWS_TERMS, DIET_TERMS].map(t => ({ name: t.name, ids: [...t.ids], url: t.url })));
    for (const t of [...NEWS_TERMS, DIET_TERMS]) expect(new URL(t.url).protocol).toBe('https:');
    expect(new Set([...NEWS_TERMS, DIET_TERMS].map(t => t.name)).size).toBe(NEWS_TERMS.length + 1);
  });

  it('実際の収集の記録：動き・議案・補助金のどの情報源にも、利用の条件が書いてある（足したばかりで、まだ1度も集めていない情報源は、記録にない）', () => {
    const run = readJson(repo('data/runs/latest.json')) as RunReport;
    const known = [...NEWS_TERMS, DIET_TERMS].flatMap(t => t.ids);
    expect(new Set(known).size).toBe(known.length);
    expect(run.sources.length).toBeGreaterThan(10);
    expect(run.sources.map(s => s.id).filter(id => id !== 'jgrants' && !known.includes(id))).toEqual([]);
  });

  it('規約の名前と、加工の説明は、docs/data-terms.md と同じ', () => {
    const doc = readFileSync(repo('docs/data-terms.md'), 'utf8');
    expect(DATA_CREDITS.every(c => c.license === PUBLIC_DATA_LICENSE.name)).toBe(true);
    expect(doc).toContain(`[${PUBLIC_DATA_LICENSE.name}](${PUBLIC_DATA_LICENSE.url})`);
    for (const s of [NEWS_PROCESSED, DIET_PROCESSED, GRANTS_PROCESSED]) expect(doc, s).toContain(s);
  });

  it('書体：名前・著作権の表示・パッケージと版・使う条件は、README の「書体」の表と package-lock.json に記録したもの', () => {
    const lock = readJson(web('package-lock.json')) as { packages: Record<string, { version?: string; license?: string }> };
    const fonts = readFileSync(web('src/fonts.ts'), 'utf8');
    const readme = readFileSync(web('README.md'), 'utf8');
    const part = readme.slice(readme.indexOf('### 書体'));
    expect(part.indexOf('### 書体')).toBe(0);
    expect(FONT_CREDITS).toHaveLength(2);
    for (const f of FONT_CREDITS) {
      const pkg = lock.packages[`node_modules/${f.pkg}`];
      expect(pkg?.license).toBe('OFL-1.1');
      expect(fonts).toContain(`'${f.pkg}/`);
      // 表の1行：| 書体 | 著作権の表示 | OFL-1.1 | `パッケージ` 版 |
      expect(part).toContain(`| ${f.name} | ${f.copyright} | OFL-1.1 | \`${f.pkg}\` ${pkg?.version} |`);
    }
    expect(part).toContain('SIL Open Font License, Version 1.1');
    expect(part).toContain('http://scripts.sil.org/OFL');
    expect(FONT_LICENSE.url).toBe('https://scripts.sil.org/OFL');
    expect(part).toContain(FONT_LICENSE.url);
  });

  it('文の折り返しの表：名前・著作権の表示・使う条件は、いっしょに配る全文（LICENSE-budoux.txt）と、フォルダーの説明と同じ', () => {
    const text = readFileSync(web('src/lib/phrase/LICENSE-budoux.txt'), 'utf8');
    const note = readFileSync(web('src/lib/phrase/README.md'), 'utf8');
    expect(text.split('\n').slice(0, 2)).toEqual([`${PHRASE_CREDIT.name} (${PHRASE_CREDIT.url})`, PHRASE_CREDIT.copyright]);
    expect(text).toMatch(/Apache License\s+Version 2\.0, January 2004/);
    expect(PHRASE_CREDIT.license).toBe('Apache License 2.0');
    expect(note).toContain(PHRASE_CREDIT.copyright);
    expect(note).toContain(PHRASE_CREDIT.url);
  });
});
