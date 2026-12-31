import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Briefing, JGrantsFile, MattersFile, RunReport, SourceStatus, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { stageOf } from '../src/classify.ts';
import { cabinetMismatches, kakugiToItems, parseKakugiMeeting } from '../src/sources/kakugi.ts';
import { entriesToItems } from '../src/sources/rss.ts';
import { allSources, classifyDefs, knownFailures, LIST_PAGES, RSS_FEEDS } from '../src/sources/registry.ts';
import type { KnownFailure } from '../src/sources/rss.ts';
import { buildBriefing, dataJsonFiles, handsBehind, healthVerdict, mergeReportSources, mergeUpdates, radicalSpots, readArchive, reclassify, routineOnlySources, routineOnlyStatuses, syncCurated, trackHealth, type HealthState } from '../src/store.ts';
import { addDays } from '../src/text.ts';
import { asList, asMap, parseWorkflow } from './workflow.ts';

const NOW = new Date('2026-11-24T16:00:00Z');
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
/** collect を、ネットワークにつながずに動かすための差し替え（衆議院の議案と、国土交通省の大臣会見のフィードを返す） */
const OFFLINE = fileURLToPath(new URL('./fixtures/derive/offline.ts', import.meta.url));

function status(over: Partial<SourceStatus> & { id: string }): SourceStatus {
  return { name: over.id, kind: 'rss', url: `https://example.go.jp/${over.id}.xml`, ok: true, fetched: 1, added: 0, ms: 10, ...over };
}

/** 一時フォルダーをデータの置き場にして、コマンドを実行する。通信はしない命令だけを試す。 */
function runCli(args: string[], report?: RunReport, env: Record<string, string> = {}, latest?: UpdatesFile, grants?: JGrantsFile, curated?: UpdatesFile, briefing?: Briefing) {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-cli-'));
  if (briefing) writeFileSync(join(dir, 'briefing.json'), JSON.stringify(briefing));
  if (curated) {
    mkdirSync(join(dir, 'updates'), { recursive: true });
    writeFileSync(join(dir, 'updates/curated.json'), JSON.stringify(curated));
  }
  if (grants) {
    mkdirSync(join(dir, 'programs'), { recursive: true });
    writeFileSync(join(dir, 'programs/jgrants.json'), JSON.stringify(grants));
  }
  if (report) {
    mkdirSync(join(dir, 'runs'), { recursive: true });
    writeFileSync(join(dir, 'runs/latest.json'), JSON.stringify(report));
  }
  if (latest) {
    mkdirSync(join(dir, 'updates'), { recursive: true });
    writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify(latest));
  }
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir, ...env } });
  return { code: r.status, out: r.stdout + r.stderr, dir };
}

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24', type: 'news', theme: 'other', title: over.id, summary: '', ministry: '総務省',
    links: [{ name: '総務省', url: `https://www.soumu.go.jp/${over.id}.html` }], sourceId: 'soumu',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 30, enriched: 'rules', ...over
  };
}

const report = (sources: SourceStatus[]): RunReport => ({ startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), sources, totals: { fetched: 0, added: 0, items: 0 } });

test('調子の記録：失敗は数え、成功で0に戻り、最後に成功した日時は失敗しても残る', () => {
  const health: HealthState = {};
  assert.deepEqual(trackHealth(health, 'mof', false, NOW), { failures: 1 });
  assert.deepEqual(trackHealth(health, 'mof', false, NOW), { failures: 2 });
  assert.deepEqual(trackHealth(health, 'mof', true, NOW), { failures: 0, lastOk: NOW.toISOString() });
  const later = new Date(NOW.getTime() + 86_400_000);
  assert.deepEqual(trackHealth(health, 'mof', false, later), { failures: 1, lastOk: NOW.toISOString() });
  assert.deepEqual(health, { mof: { failures: 1, lastOk: NOW.toISOString() } });
});

test('実行の記録：一部だけ実行しても、ほかの情報源の前回の記録は残り、登録から外したものは消える', () => {
  const prev = report([status({ id: 'mof', fetched: 100 }), status({ id: 'mhlw', fetched: 50 }), status({ id: 'gone' })]);
  const merged = mergeReportSources(prev, ['kantei', 'mof', 'mhlw'], [status({ id: 'mof', ok: false, fetched: 0, error: 'HTTP 503' })]);
  assert.deepEqual(merged.map(s => [s.id, s.ok, s.fetched]), [['mof', false, 0], ['mhlw', true, 50]]);
  assert.deepEqual(mergeReportSources(null, ['mof'], [status({ id: 'mof' })]).map(s => s.id), ['mof']);
});

test('health：続けて失敗している情報源があると、終了コード1で知らせる', () => {
  const failing = report([status({ id: 'mof' }), status({ id: 'pubcomment', name: 'e-Gov パブリック・コメント', ok: false, error: 'HTTP 403', failures: 6, lastOk: '2026-11-20T21:17:00.000Z' })]);
  const bad = runCli(['health'], failing);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /e-Gov パブリック・コメント: 6回続けて失敗（HTTP 403）／最後に成功したのは 2026-11-21/);
  assert.match(bad.out, /6回以上続けて失敗しています/);
  // まだ回数が少ないうちは、知らせるだけで失敗にはしない
  const early = runCli(['health', '--max-failures', '7'], failing);
  assert.equal(early.code, 0);
  assert.match(early.out, /7回以上続けて失敗している情報源はありません/);
});

test('調子の見立て：理由の分かっている失敗の印に合う失敗だけを、期限まで、知らせから外す', () => {
  const mark: KnownFailure = { since: '2026-12-12', error: 'HTTP 403', until: '2027-01-15', reason: 'サイトが接続元を制限している' };
  const known = new Map([['nta', mark]]);
  const refused = status({ id: 'nta', ok: false, error: 'HTTP 403 https://www.nta.go.jp/', failures: 11 });
  const names = (v: ReturnType<typeof healthVerdict>) => ({ bad: v.bad.map(s => s.id), excused: v.excused.map(s => s.id), recovered: v.recovered.map(s => s.id) });

  // 印に合う失敗は、6回以上続いていても、知らせない（期限の日まで）
  for (const today of ['2026-12-15', '2027-01-15']) {
    const v = healthVerdict([status({ id: 'mof' }), refused], 6, known, today);
    assert.deepEqual(names(v), { bad: [], excused: ['nta'], recovered: [] }, today);
    assert.deepEqual(v.failing, [{ status: refused, known: mark }], today);
  }
  // 期限を過ぎたら、また知らせる（印を付けたまま忘れない）
  const late = healthVerdict([refused], 6, known, '2027-01-16');
  assert.deepEqual(names(late), { bad: ['nta'], excused: [], recovered: [] });
  assert.deepEqual(late.failing, [{ status: refused, known: mark, expired: true }]);
  // 同じ情報源でも、ほかの理由の失敗は、いつもどおり知らせる（ページの作りが変わった、ほかのHTTPの状態、理由なし）
  for (const error of ['新着の並びを読み取れませんでした', 'HTTP 404 https://www.nta.go.jp/', undefined]) {
    const v = healthVerdict([{ ...refused, error }], 6, known, '2026-12-15');
    assert.deepEqual(names(v), { bad: ['nta'], excused: [], recovered: [] }, String(error));
    assert.equal(v.failing[0].known, undefined, String(error));
  }
  // 印の無い情報源の同じ失敗は、知らせる。印に合う失敗でも、回数が少ないうちは、どちらにも入らない（失敗の並びには出る）
  assert.deepEqual(names(healthVerdict([status({ id: 'moj', ok: false, error: 'HTTP 403 https://www.moj.go.jp/', failures: 6 }), refused], 6, known, '2026-12-15')), { bad: ['moj'], excused: ['nta'], recovered: [] });
  const few = healthVerdict([{ ...refused, failures: 5 }], 6, known, '2026-12-15');
  assert.deepEqual(names(few), { bad: [], excused: [], recovered: [] });
  assert.equal(few.failing.length, 1);
  // 印が付いているのに取れた情報源は、印を外すものとして返す（変化なしで読み込みを省いた回も、取れた回）
  assert.deepEqual(names(healthVerdict([status({ id: 'nta' }), status({ id: 'mof' })], 6, known, '2026-12-15')), { bad: [], excused: [], recovered: ['nta'] });
  assert.deepEqual(names(healthVerdict([status({ id: 'nta', unchanged: true, fetched: 0 })], 6, known, '2027-02-01')), { bad: [], excused: [], recovered: ['nta'] });
  // 印がどこにも無ければ、前と同じ（6回以上の失敗を知らせる）
  assert.deepEqual(names(healthVerdict([refused], 6, new Map(), '2026-12-15')), { bad: ['nta'], excused: [], recovered: [] });
});

test('登録：理由の分かっている失敗の印は、日付と理由がそろい、期限は分かった日から60日まで', () => {
  for (const [id, k] of knownFailures()) {
    assert.match(k.since, /^\d{4}-\d{2}-\d{2}$/, id);
    assert.match(k.until, /^\d{4}-\d{2}-\d{2}$/, id);
    assert.ok(k.since <= k.until && k.until <= addDays(k.since, 60), `${id}：期限（${k.until}）は、分かった日（${k.since}）から60日まで`);
    assert.ok(k.error.trim().length >= 4 && k.reason.trim().length >= 10, id);
    assert.ok([...RSS_FEEDS, ...LIST_PAGES].some(d => d.id === id), id);
  }
});

test('health：登録に印のある情報源の、印に合う失敗は、出すだけで終了コード0。期限を過ぎるか、ほかの理由なら1。取れたら、印を外すように言う', t => {
  const entry = [...knownFailures()][0];
  if (!entry) { t.skip('登録に、理由の分かっている失敗の印が無い'); return; }
  const [id, k] = entry;
  const def = [...RSS_FEEDS, ...LIST_PAGES].find(d => d.id === id)!;
  const at = (day: string, sources: SourceStatus[]): RunReport => ({ ...report(sources), finishedAt: `${day}T03:00:00.000Z` });
  const failing = status({ id, name: def.name, ok: false, error: `${k.error} ${def.url}`, failures: 11, lastOk: '2026-12-09T05:51:57.981Z' });

  const excused = runCli(['health'], at(k.until, [status({ id: 'mof' }), failing]));
  assert.equal(excused.code, 0, excused.out);
  assert.ok(excused.out.includes(`× ${def.name}: 11回続けて失敗（${k.error} ${def.url}）／最後に成功したのは 2026-12-09`), excused.out);
  assert.ok(excused.out.includes(`理由の分かっている失敗です（${k.since} から。${k.until} までは、知らせから外します）：${k.reason}`), excused.out);
  assert.ok(excused.out.includes(`6回以上続けて失敗しているのは、理由の分かっている ${def.name} だけです（知らせから外しています）。`), excused.out);
  assert.doesNotMatch(excused.out, /確かめてください|情報源はありません/);

  // 期限の次の日の実行からは、また失敗として知らせる
  const expired = runCli(['health'], at(addDays(k.until, 1), [failing]));
  assert.equal(expired.code, 1, expired.out);
  assert.ok(expired.out.includes(`理由の分かっている失敗の印（${k.since} から）は、期限（${k.until}）を過ぎました。`), expired.out);
  assert.ok(expired.out.includes(`${def.name} が、6回以上続けて失敗しています。`), expired.out);

  // ほかの理由の失敗は、印があっても知らせる。ほかの情報源の失敗も、いっしょに知らせる
  const other = runCli(['health'], at(k.since, [{ ...failing, error: '新着の並びを読み取れませんでした' }]));
  assert.equal(other.code, 1, other.out);
  assert.doesNotMatch(other.out, /理由の分かっている/);
  const both = runCli(['health'], at(k.since, [failing, status({ id: 'pubcomment', name: 'e-Gov パブリック・コメント', ok: false, error: 'HTTP 503', failures: 6 })]));
  assert.equal(both.code, 1, both.out);
  assert.ok(both.out.includes('e-Gov パブリック・コメント が、6回以上続けて失敗しています。'), both.out);
  assert.ok(both.out.includes('理由の分かっている失敗です'), both.out);

  // 取れるようになったら、印を外すように言う（失敗にはしない）。GitHub Actions の中では、注意（::warning）にもする
  const back = runCli(['health'], at(k.since, [status({ id, name: def.name })]), { GITHUB_ACTIONS: '' });
  assert.equal(back.code, 0, back.out);
  assert.ok(back.out.includes(`△ ${def.name}: 取得できました。理由の分かっている失敗の印（src/sources/registry.ts の knownFailure）を外してください。`), back.out);
  assert.doesNotMatch(back.out, /::warning/);
  const backCi = runCli(['health'], at(k.since, [status({ id, name: def.name })]), { GITHUB_ACTIONS: 'true' });
  assert.equal(backCi.code, 0, backCi.out);
  assert.ok(backCi.out.includes(`::warning title=理由の分かっている失敗の印が残っています::${def.name} は取得できました。`), backCi.out);
});

test('health：すべて取得できていれば0、記録がなければ1、回数の指定がおかしければ2', () => {
  const ok = runCli(['health'], report([status({ id: 'mof' })]));
  assert.equal(ok.code, 0);
  assert.match(ok.out, /すべての情報源が、前回の実行で取得できています/);
  assert.equal(runCli(['health']).code, 1);
  assert.equal(runCli(['health', '--max-failures', '0'], report([status({ id: 'mof' })])).code, 2);
});

test('設定：空の環境変数は未設定として扱い、短すぎる取得間隔は受け付けない', () => {
  const blank = runCli(['sources'], undefined, { YUKUE_USER_AGENT: '', YUKUE_MIN_INTERVAL_MS: ' ', YUKUE_MODEL: '', YUKUE_ENRICH_LIMIT: '' });
  assert.equal(blank.code, 0);
  assert.match(blank.out, /^kantei\s+rss/m);
  const tooFast = runCli(['sources'], undefined, { YUKUE_MIN_INTERVAL_MS: '0' });
  assert.notEqual(tooFast.code, 0);
  assert.match(tooFast.out, /YUKUE_MIN_INTERVAL_MS は 500 以上の数で指定してください/);
});

test('知らないコマンドは、使い方を出して終了コード2', () => {
  const r = runCli(['fetch-everything']);
  assert.equal(r.code, 2);
  assert.match(r.out, /知らないコマンドです: fetch-everything/);
});

test('登録してある情報源：IDは重ならず、どれも https で、発表元の名前がある', () => {
  const sources = allSources();
  assert.equal(new Set(sources.map(s => s.id)).size, sources.length);
  assert.ok(sources.every(s => s.url.startsWith('https://') && s.name));
  assert.ok([...RSS_FEEDS, ...LIST_PAGES].every(d => d.ministry && /^[a-z]+$/.test(d.id)));
  assert.ok(LIST_PAGES.every(d => (d.more ?? []).every(u => new URL(u).origin === new URL(d.url).origin)), '続きのページは同じサイトの中');
  assert.deepEqual([...classifyDefs().keys()].sort(), [...RSS_FEEDS, ...LIST_PAGES].map(d => d.id).sort());
});

test('collect のまとめ：定例の発表しか届いていない情報源を、画面の行（△）・実行のまとめの表・注意（::warning）で知らせ、定例と登録した情報源は知らせない', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-routine-'));
  for (const d of ['updates', 'matters', 'state']) mkdirSync(join(dir, d), { recursive: true });
  // 前回までの一覧：衆議院と国土交通省の大臣会見の、きょうの定例の発表が1件ずつ。衆議院の議案（差し替えが返すもの）は11月11日までの日付なので、
  // 直近14日に届いたのは、どちらも定例の発表だけになる。国土交通省の大臣会見は、定例の発表だけを届けると登録してある（RSS_FEEDS の routine）
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
  const routine = (id: string, sourceId: string, ministry: string, url: string) => item({ id, date: today, sourceId, ministry, title: '定例の発表', links: [{ name: ministry, url }], importance: 15, noise: true });
  const latest: UpdatesFile = { generatedAt: '', items: [routine('shugiin:x', 'shugiin', '衆議院', 'https://www.shugiin.go.jp/x.html'), routine('mlit:x', 'mlit', '国土交通省', 'https://www.mlit.go.jp/report/interview/x.html')] };
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify(latest));
  writeFileSync(join(dir, 'updates/curated.json'), JSON.stringify({ generatedAt: '', items: [] }));
  writeFileSync(join(dir, 'matters/curated.json'), JSON.stringify({ items: [] }));
  const summary = join(dir, 'summary.md');
  writeFileSync(summary, '');
  const r = spawnSync(process.execPath, ['--import', OFFLINE, CLI, 'collect', '--only', 'shugiin,mlit', '--dry-run'], {
    encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_STEP_SUMMARY: summary }
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /○ 国土交通省 大臣会見: 2件を取得/, '定例と登録した情報源も、取れている');
  // 画面の行
  const marked = r.stdout.split('\n').filter(l => l.includes('△'));
  assert.deepEqual(marked, ['  △ 衆議院 議案情報: 直近14日に届いたのは、定例の発表（会見・人事など）だけです']);
  // 注意（GitHub Actions の ::warning）
  const warned = r.stdout.split('\n').filter(l => l.startsWith('::warning title=定例の発表しか届いていない情報源::'));
  assert.deepEqual(warned, ['::warning title=定例の発表しか届いていない情報源::衆議院 議案情報: 直近14日に届いたのは、定例の発表（会見・人事など）だけです。発表の場所が変わっていないか、確かめてください。']);
  // 実行のまとめの表：その情報源の行の結果に、定例の発表だけと書く。定例と登録した情報源の行は「○」だけ
  const rows = readFileSync(summary, 'utf8').split('\n');
  assert.ok(rows.some(l => l.startsWith('| 衆議院 議案情報 | ○（直近14日は定例の発表だけ） |')), rows.join('\n'));
  assert.ok(rows.some(l => l.startsWith('| 国土交通省 大臣会見 | ○ |')), rows.join('\n'));
  // 試運転は書き出さない
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')), latest);
  assert.equal(existsSync(join(dir, 'runs/latest.json')), false);

  // 書き出す実行：収集の記録（runs/latest.json）に、定例の発表だけを届けると登録した情報源の印（routine）を書く。
  // 画面の「このサイトについて」は、この印のある情報源を「定例の発表だけ」にしない（web/src/lib/about.ts の routineOnlyIds）
  const real = spawnSync(process.execPath, ['--import', OFFLINE, CLI, 'collect', '--only', 'shugiin,mlit'], {
    encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_STEP_SUMMARY: '' }
  });
  assert.equal(real.status, 0, real.stdout + real.stderr);
  const record = JSON.parse(readFileSync(join(dir, 'runs/latest.json'), 'utf8')) as RunReport;
  assert.deepEqual(Object.fromEntries(record.sources.map(s => [s.id, [s.ok, s.routine ?? null]])), { shugiin: [true, null], mlit: [true, true] });
});

test('定例の発表だけを届ける情報源（国土交通省の大臣会見のフィード）：項目は題によらず定例の発表にし、当て直しても変わらない', () => {
  const def = RSS_FEEDS.find(d => d.id === 'mlit')!;
  assert.deepEqual([def.name, def.routine], ['国土交通省 大臣会見', true]);
  const at = new Date('2026-12-05T22:00:00Z');
  const entry = (title: string, path: string) => ({ title, link: `https://www.mlit.go.jp/report/interview/${path}.html`, date: new Date('2026-12-04T03:00:00Z'), summary: '', categories: [], author: '' });
  // 実際の題（会見要旨）は、題のことばでも定例。題に定例のことばがなくても、この情報源の項目は定例にする
  const items = entriesToItems([entry('井林大臣会見要旨', 'daijin261204'), entry('井林大臣の発言', 'daijin261205')], def, at);
  assert.deepEqual(items.map(i => i.noise), [true, true]);
  const plain = entriesToItems([entry('井林大臣の発言', 'daijin261205')], { ...def, routine: undefined }, at)[0]!;
  assert.equal(plain.noise, undefined, '登録で定例としなければ、題のことばだけで決まる');
  assert.ok(items[1]!.importance < plain.importance, '重要度も、定例の発表として出す');
  assert.deepEqual(reclassify(items, classifyDefs()).changed, [], '当て直しても、定例のまま');
  assert.deepEqual(reclassify(items, new Map([['mlit', { ministry: '国土交通省' }]])).changed.map(i => [i.title, i.noise]), [['井林大臣の発言', undefined]]);
  // 保存した一覧と保管用ファイルでも、この情報源の項目はどれも定例の発表
  const dir = fileURLToPath(new URL('../../data/', import.meta.url));
  const stored = [...(JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items, ...readArchive(dir)].filter(i => i.sourceId === 'mlit');
  assert.ok(stored.length > 0 && stored.every(i => i.noise), stored.filter(i => !i.noise).map(i => i.id).join(' '));
});

test('定例の発表しか届いていない情報源：直近14日の項目がどれも定例の発表のもの。収集のまとめは、取れたものを、登録で定例とした情報源を除いて注意にする', () => {
  const now = new Date('2026-12-05T22:00:00Z'); // 日本時間 12月6日。14日は 11月23日から
  const it = (id: string, sourceId: string, date: string, noise: boolean) => item({ id, sourceId, date, ...(noise ? { noise: true } : {}) });
  const items = [
    it('a1', 'onlyroutine', '2026-12-05', true),
    it('b1', 'recent', '2026-12-05', true), it('b2', 'recent', '2026-11-23', false),
    it('c1', 'stale', '2026-12-04', true), it('c2', 'stale', '2026-11-22', false),
    it('d1', 'normal', '2026-12-01', false),
    it('e1', 'quiet', '2026-11-01', true),
    it('f1', 'curated', '2026-12-05', true)
  ];
  assert.deepEqual(routineOnlySources(items, now), ['onlyroutine', 'stale'], '14日の中に、ふだん出す発表が1件でもあれば外す。14日の中に項目がなければ数えない。人が書いた動きは数えない');
  const statuses = [status({ id: 'onlyroutine' }), status({ id: 'stale', ok: false }), status({ id: 'normal' }), status({ id: 'declared' })];
  const defs = new Map([['onlyroutine', { ministry: '〇〇省' }], ['declared', { ministry: '〇〇省', routine: true }]]);
  assert.deepEqual(routineOnlyStatuses(statuses, [...items, it('g1', 'declared', '2026-12-05', true)], now, defs).map(s => s.id), ['onlyroutine'], '取れなかった情報源は失敗として知らせるので除く。定例と登録した情報源も除く');
});

test('分類の当て直し：規則で分類した収集分だけを直し、人やAIが整えたもの・専用の読み方をするものは触らない', () => {
  const wrong = item({ id: 'soumu:a', title: '情報通信審議会の公募委員の募集について', type: 'grant', theme: 'industry', stage: stageOf('grant', 1), importance: 44 });
  const ai = item({ id: 'soumu:b', title: 'やさしく直した題', originalTitle: '情報通信審議会の公募委員の募集について', type: 'grant', enriched: 'ai' });
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', title: '消費税法の一部を改正する法律案', type: 'tax', stage: stageOf('tax', 3, '参議院で審議中') });
  const fine = item({ id: 'soumu:c', title: '令和8年度補正予算（第2号）の概要', type: 'budget', theme: 'whole' });
  const r = reclassify([wrong, ai, bill, fine], classifyDefs());
  assert.deepEqual(r.changed.map(i => i.id).sort(), ['soumu:a', 'soumu:c']);
  const fixed = r.items[0];
  // 委員の公募は、制度がいまどの段階かを言っていないので、段階なし（前は、分からないときの代わりに「検討」を付けていた）
  // 分野も、題に地方の話がないので「その他」（前は、総務省の発表をみな「地方」にしていた）
  assert.deepEqual([fixed.type, fixed.theme, fixed.stage?.label], ['system', 'other', undefined]);
  assert.equal(r.items[1], ai);
  assert.equal(r.items[2], bill);
  assert.ok(r.items[3].importance > fine.importance, '重要度も規則どおりに付け直す');
  // 2回目は、もう変わるものがない
  assert.deepEqual(reclassify(r.items, classifyDefs()).changed, []);
});

test('分類の当て直し：成立・公布した議案で、題が「…法案」のまま保存されているものは、法律の名前に直す', () => {
  const name = '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法';
  const bill = (over: Partial<UpdateItem>) => item({ id: 'gian:kaku-222-12', sourceId: 'shugiin', type: 'law', title: `${name}案`, stage: stageOf('law', 3, '成立'), ...over });
  const passed = bill({});
  const promulgated = bill({ id: 'gian:kaku-222-13', stage: stageOf('law', 4, '公布') });
  const pending = bill({ id: 'gian:kaku-222-14', stage: stageOf('law', 2, '参議院で審議中') });
  const failed = bill({ id: 'gian:kaku-222-15', stage: stageOf('law', 2, '不成立') });
  const ai = bill({ id: 'gian:kaku-222-16', enriched: 'ai', title: '船の保険を国が支える法律が成立', originalTitle: `${name}案` });
  const already = bill({ id: 'gian:kaku-222-17', title: name, originalTitle: `${name}案` });
  const r = reclassify([passed, promulgated, pending, failed, ai, already], classifyDefs());
  assert.deepEqual(r.changed.map(i => i.id), ['gian:kaku-222-12', 'gian:kaku-222-13']);
  // 集め直したときと同じ形：題は法律の名前、もとの題は originalTitle に残す
  assert.deepEqual(r.items[0], { ...passed, title: name, originalTitle: `${name}案` });
  assert.deepEqual(r.items[1], { ...promulgated, title: name, originalTitle: `${name}案` });
  assert.deepEqual([r.items[2], r.items[3], r.items[4], r.items[5]], [pending, failed, ai, already], '審議中・成立しなかったもの・AIが整えたもの・直してあるものは、そのまま');
  assert.deepEqual(r.removed, []);
  assert.deepEqual(reclassify(r.items, classifyDefs()).changed, [], '2回目は、もう変わるものがない');
});

test('分類の当て直し：議員が提出した法案（衆法・参法）の項目を、前の並び（閣議決定のある並び）から提出で始まる並びに置き直す。AIが整えた項目も。閣法はそのまま', () => {
  const member = item({ id: 'gian:san-222-3', sourceId: 'shugiin', type: 'tax', title: '〇〇の負担の軽減のために講ずべき措置に関する法律案', stage: stageOf('tax', 3, '参議院議了'), summary: '参議院議員提出の法案です。11月11日に提出、12月14日に参議院で否決されました。いまの状況は「参議院議了」です。' });
  const law = item({ id: 'gian:shu-222-4', sourceId: 'shugiin', type: 'law', title: '〇〇法の一部を改正する法律', stage: stageOf('law', 3, '成立'), summary: '衆議院議員提出の法案です。11月25日に提出、11月26日に衆議院で可決、12月11日に参議院で可決されました。' });
  const ai = item({ id: 'gian:shu-222-5', sourceId: 'shugiin', type: 'law', title: 'やさしい題', originalTitle: '〇〇法案', enriched: 'ai', stage: stageOf('law', 2, '参議院で審議中') });
  const cabinet = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', title: '消費税法の一部を改正する法律案', stage: stageOf('tax', 3, '参議院で審議中') });
  const r = reclassify([member, law, ai, cabinet], classifyDefs());
  assert.deepEqual(r.changed.map(i => i.id), ['gian:san-222-3', 'gian:shu-222-4', 'gian:shu-222-5']);
  assert.deepEqual(r.items.map(i => i.stage), [
    { steps: ['国会審議', '成立', '施行'], index: 0, label: '参議院議了' },
    { steps: ['国会審議', '成立', '公布', '施行'], index: 1, label: '成立' },
    { steps: ['国会審議', '成立', '公布', '施行'], index: 0, label: '参議院で審議中' },
    cabinet.stage
  ]);
  assert.deepEqual(r.items[0], { ...member, stage: r.items[0].stage }, '段階の並びのほかは変えない');
  assert.deepEqual([r.items[2].title, r.items[2].enriched], ['やさしい題', 'ai'], 'AIが整えた題には触らない');
  assert.equal(r.items[3], cabinet);
  assert.deepEqual(reclassify(r.items, classifyDefs()).changed, [], '2回目は、もう変わるものがない');
});

test('reclassify：通信をせずに一覧へ当て直し、--dry-run では書き出さない', () => {
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [item({ id: 'soumu:a', title: '情報通信審議会の公募委員の募集について', type: 'grant', theme: 'industry', stage: stageOf('grant', 1), importance: 44 })] };
  const dry = runCli(['reclassify', '--dry-run'], undefined, {}, latest);
  assert.equal(dry.code, 0);
  assert.match(dry.out, /1件の分類が変わりました（全1件）/);
  assert.equal((JSON.parse(readFileSync(join(dry.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items[0].type, 'grant');
  const real = runCli(['reclassify'], undefined, {}, latest);
  const written = JSON.parse(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual([written.items[0].type, written.generatedAt], ['system', latest.generatedAt]);
  assert.equal(runCli(['reclassify']).code, 1, '一覧がなければ失敗');
});

// 以前の決まりで作った、Jグランツとパブリック・コメントの項目（programs/jgrants.json と updates/latest.json に実際にあった形）
const oldGrant = (id: string, title: string, deadline: string): UpdateItem => item({
  id: `jgrants:${id}`, date: '2026-11-25', type: 'grant', theme: 'industry', title: `${title}、受付中`, originalTitle: title,
  summary: `Jグランツで申請を受け付けています。締切は${Number(deadline.slice(5, 7))}月${Number(deadline.slice(8))}日。対象地域：全国。`,
  ministry: 'Jグランツ掲載', amount: '上限 5億円', stage: stageOf('grant', 1), deadline,
  links: [{ name: 'Jグランツ', url: `https://www.jgrants-portal.go.jp/subsidy/${id}` }], sourceId: 'jgrants', importance: 50
});
const oldCase = item({
  id: 'pubcomment:145210800', date: '2026-11-21', type: 'system', theme: 'other', title: '意見募集 － 自律型海上無線機器',
  summary: '意見を募集しています。締切は12月21日。分野：電気通信。', stage: stageOf('system', 1), deadline: '2026-12-21',
  links: [{ name: 'e-Gov パブリック・コメント', url: 'https://public-comment.e-gov.go.jp/pcm/detail?CLASSNAME=PCMMSTDETAIL&id=145210800&Mode=0' }], sourceId: 'pubcomment'
});

test('分類の当て直し：Jグランツとパブリック・コメントの項目も、残っている値から作り直し、採択のあとの手続きは外す', () => {
  const procedure = oldGrant('a0W5h00000GMgXBEA1', '［第十回］事業再構築補助金（交付申請等）', '2031-01-21');
  const call = oldGrant('a0WJ200000CDL8JMAX', '令和6年度補正予算 商用車等の電動化促進事業', '2027-02-28');
  const r = reclassify([procedure, call, oldCase], classifyDefs());
  assert.deepEqual(r.removed.map(i => i.id), [procedure.id]);
  assert.deepEqual(r.items.map(i => i.id), [call.id, oldCase.id]);
  const [g, c] = r.items;
  assert.deepEqual([g.title, g.summary, g.deadline, g.amount, g.stage?.label, g.firstSeen, g.date], ['令和6年度補正予算 商用車等の電動化促進事業', 'Jグランツに掲載された補助金です。締切は2027年2月28日（日）です。対象地域は全国です。', '2027-02-28', '上限 5億円', '公募中', call.firstSeen, call.date]);
  assert.equal('originalTitle' in g, false);
  assert.equal(c.summary, '意見募集（パブリック・コメント）の案件です。締切は2026年12月21日（月）です。分野は電気通信です。');
  assert.equal(c.title, oldCase.title);
  // 2回目は、もう変わるものがない
  const again = reclassify(r.items, classifyDefs());
  assert.deepEqual([again.changed, again.removed], [[], []]);
  // 人やAIが整えた項目は、手続きなら外すが、文は書き換えない
  const ai = { ...call, title: 'やさしく直した題', summary: 'AIが書いた説明', enriched: 'ai' as const };
  assert.equal(reclassify([ai], classifyDefs()).items[0], ai);
  assert.deepEqual(reclassify([{ ...procedure, enriched: 'ai' }], classifyDefs()).removed.map(i => i.id), [procedure.id]);
});

test('reclassify --check：保存した一覧と補助金の印が、いまの規則と合っていなければ終了コード1で知らせ、書き出さない', () => {
  const stale: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [oldGrant('a0W5h00000GMgXBEA1', '［第十回］事業再構築補助金（交付申請等）', '2031-01-21'), oldCase] };
  const grants: JGrantsFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [{ id: 'a0W5h00000GMgXBEA1', title: '［第十回］事業再構築補助金（交付申請等）', area: '全国', maxAmount: 500_000_000, start: '2023-09-22', end: '2031-01-21', employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/a0W5h00000GMgXBEA1' }] };
  const check = runCli(['reclassify', '--check'], undefined, {}, stale, grants);
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /1件の分類が変わりました（全2件）/);
  assert.match(check.out, /1件は、いまの規則では一覧に載せないので外します/);
  assert.match(check.out, /新しく申し込めない窓口の印が1件変わります/);
  assert.deepEqual(JSON.parse(readFileSync(join(check.dir, 'updates/latest.json'), 'utf8')), stale, '--check では書き出さない');
  // 当て直したあとは、--check が通る
  const real = runCli(['reclassify'], undefined, {}, stale, grants);
  assert.equal(real.code, 0, real.out);
  const written = JSON.parse(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(written.items.map(i => i.id), ['pubcomment:145210800']);
  assert.equal((JSON.parse(readFileSync(join(real.dir, 'programs/jgrants.json'), 'utf8')) as JGrantsFile).items[0].procedure, true);
  const after = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: real.dir } });
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.match(after.stdout, /いまの分類の規則と合っています/);
  // 3件のまとめは、作った日のままで選び直す（当て直しで日付が進んで、空にならない）
  const briefing = JSON.parse(readFileSync(join(real.dir, 'briefing.json'), 'utf8')) as { date: string };
  assert.equal(briefing.date, '2026-11-25');
});

test('reclassify：月ごとの保管用ファイルの、一覧から外れた項目にも当て直し、--check はずれた保管用ファイルも知らせる', () => {
  const fine = reclassify([item({ id: 'soumu:fine', title: '情報通信審議会の公募委員の募集について' })], classifyDefs()).items[0]!;
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [fine] };
  const setup = runCli(['reclassify', '--check'], undefined, {}, latest);
  assert.equal(setup.code, 0, setup.out);
  // 一覧から外れた、前の決まりの項目（審議会の議事録に「国会審議」）と、いまの規則では一覧に載せない手続きの項目
  const stale = item({ id: 'mof:old', sourceId: 'mof', ministry: '財務省', date: '2026-10-06', title: '関税・外国為替等審議会 関税分科会（令和8年10月6日開催）議事録', type: 'tax', theme: 'whole', stage: stageOf('tax', 3), importance: 15, noise: true });
  const procedure = oldGrant('a0W5h00000GMgXBEA1', '［第十回］事業再構築補助金（交付申請等）', '2031-01-21');
  // 前の並び（閣議決定のある並び）のまま、題も法律案のままの、公布した議員の法案（分類は同じ。段階の並びと題が変わる）
  const bill = item({
    id: 'gian:shu-222-2', sourceId: 'shugiin', type: 'law', date: '2026-10-20', importance: 75, ministry: '衆議院議員提出の法案', title: '〇〇法の一部を改正する法律案',
    summary: '衆議院議員提出の法案です。10月9日に提出、10月14日に衆議院で可決、10月16日に参議院で可決、10月20日に公布されました（法律第81号）。',
    links: [{ name: '衆議院', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE0001.htm' }], stage: stageOf('law', 4, '公布')
  });
  const archive: UpdatesFile = { generatedAt: '2026-10-07T00:00:00.000Z', items: [stale, procedure, bill] };
  mkdirSync(join(setup.dir, 'updates/archive'), { recursive: true });
  writeFileSync(join(setup.dir, 'updates/archive/2026-10.json'), JSON.stringify(archive));
  const run = (...args: string[]) => spawnSync(process.execPath, [CLI, 'reclassify', ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: setup.dir } });
  const check = run('--check');
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /保管用ファイル（updates\/archive）で、2件の分類が変わります（一覧にない項目は2件）/);
  // 項目ごとに、変わった欄の名前を言う（案件の行と同じ形）
  assert.match(check.stdout, /保管用ファイルの項目の段階を、いまの決まりに   関税・外国為替等審議会/);
  assert.match(check.stdout, /保管用ファイルの項目の段階の並び・題を、いまの決まりに   〇〇法の一部を改正する法律\n/);
  assert.deepEqual(JSON.parse(readFileSync(join(setup.dir, 'updates/archive/2026-10.json'), 'utf8')), archive, '--check では書き出さない');
  assert.equal(run().status, 0);
  const written = JSON.parse(readFileSync(join(setup.dir, 'updates/archive/2026-10.json'), 'utf8')) as UpdatesFile;
  assert.equal(written.generatedAt, archive.generatedAt, '当て直しは集め直したのではないので、作成日時を進めない');
  assert.deepEqual(written.items.map(i => [i.id, i.stage?.label ?? null]), [[stale.id, null], [procedure.id, '公募中'], [bill.id, '公布']], '審議会の「審議」は国会の審議ではない。一覧に載せない項目も、保管用からは外さず、そのまま残す');
  assert.deepEqual(JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')), latest, '一覧は変わらない');
  const after = run('--check');
  assert.equal(after.status, 0, after.stdout + after.stderr);
});

test('reclassify：人が書いた動きの陰の法案（state/gian.json）と、案件の一覧（matters.json）の説明も、いまの書き方にそろえ、--check はずれを知らせる', () => {
  const fine = reclassify([item({ id: 'soumu:fine', title: '情報通信審議会の公募委員の募集について' })], classifyDefs()).items[0]!;
  const setup = runCli(['reclassify', '--check'], undefined, {}, { generatedAt: '2026-11-24T22:00:00.000Z', items: [fine] });
  assert.equal(setup.code, 0, setup.out);
  const OLD = '内閣提出の法案。10月9日に提出、11月6日に衆議院で可決。いまは参議院で審議中。';
  const NEW = '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。';
  const hidden = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', ministry: '内閣提出の法案', title: '消費税の法律案', stage: stageOf('tax', 3, '参議院で審議中'), summary: OLD });
  const gian = {
    'gian:kaku-222-1': { status: '参議院で審議中', events: [{ date: '2026-10-09', at: 3, text: '提出' }], item: hidden },
    'gian:kaku-222-2': { status: '衆議院で審議中' }
  };
  mkdirSync(join(setup.dir, 'state'), { recursive: true });
  writeFileSync(join(setup.dir, 'state/gian.json'), JSON.stringify(gian));
  mkdirSync(join(setup.dir, 'matters'), { recursive: true });
  const def = { id: 'm:x', title: '案件', type: 'budget', theme: 'whole', steps: ['a', 'b'], cur: 0, links: [], summary: '方針が決まりました。', qa: { what: '考え方が決まりました。', who: '国の事業すべてです。', when: '日は未公表です。' }, match: { any: ['当てはまらない言葉'] } };
  writeFileSync(join(setup.dir, 'matters/curated.json'), JSON.stringify({ items: [def] }));
  const billMatter = { id: hidden.id, title: hidden.title, type: 'tax', theme: 'other', steps: hidden.stage!.steps, cur: 3, summary: OLD, events: [{ date: '2026-10-09', at: 3, text: '提出' }], links: hidden.links, updateIds: [hidden.id], origin: 'bill', updatedAt: '2026-10-09' };
  const handMatter = { id: 'm:x', title: '案件', type: 'budget', theme: 'whole', steps: ['a', 'b'], cur: 0, summary: '方針が決まった。', qa: { what: '考え方が決まった。', who: '国の事業すべて。', when: '日は未公表です。' }, events: [{ date: '2026-11-01', at: 0, text: 'x' }], open: [{ q: '規模', s: '規模', at: 1, basis: 'silent', by: 'ai' }], links: [], updateIds: [], origin: 'curated', updatedAt: '2026-11-01' };
  const matters = { generatedAt: '2026-11-25T00:00:00.000Z', items: [billMatter, handMatter] };
  writeFileSync(join(setup.dir, 'matters.json'), JSON.stringify(matters));
  const run = (...args: string[]) => spawnSync(process.execPath, [CLI, 'reclassify', ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: setup.dir } });
  const check = run('--check');
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /議案の記録（state\/gian\.json）の項目を、いまの分類と書き方に   消費税の法律案/);
  assert.match(check.stdout, /案件の説明を、いまの決まりに   消費税の法律案/);
  assert.match(check.stdout, /案件の一覧（matters\.json）で、2件が変わります/);
  assert.deepEqual(JSON.parse(readFileSync(join(setup.dir, 'matters.json'), 'utf8')), matters, '--check では書き出さない');
  assert.equal(run().status, 0);
  const g = JSON.parse(readFileSync(join(setup.dir, 'state/gian.json'), 'utf8'));
  assert.deepEqual(g, { ...gian, 'gian:kaku-222-1': { ...gian['gian:kaku-222-1'], item: { ...hidden, summary: NEW } } }, '記録のほかの欄と、ほかの議案には触らない');
  const written = JSON.parse(readFileSync(join(setup.dir, 'matters.json'), 'utf8'));
  assert.deepEqual(written, { ...matters, items: [{ ...billMatter, summary: NEW }, { ...handMatter, summary: def.summary, qa: def.qa }] }, '説明のほかは変えない。作成日時も進めない');
  const after = run('--check');
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.match(after.stdout, /案件の一覧も、いまの書き方と決まりのとおりです/);
});

test('reclassify：議員が提出した法案の項目と案件の段階の並び、案件の止まった印をそろえ、案件ごとに変わった欄を言う', () => {
  const OLD_TAX = ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'];
  const MEMBER_TAX = ['国会審議', '成立', '施行'];
  const SUMMARY = '参議院議員提出の法案です。11月11日に提出、12月14日に参議院で否決されました。いまの状況は「参議院議了」です。';
  const it = item({ id: 'gian:san-222-3', sourceId: 'shugiin', type: 'tax', date: '2026-12-14', ministry: '参議院議員提出の法案', title: '負担の軽減のための法律案', stage: { steps: OLD_TAX, index: 3, label: '参議院議了' }, summary: SUMMARY });
  const setup = runCli(['reclassify', '--check'], undefined, {}, { generatedAt: '2026-12-16T22:00:00.000Z', items: [it] });
  mkdirSync(join(setup.dir, 'state'), { recursive: true });
  writeFileSync(join(setup.dir, 'state/gian.json'), JSON.stringify({ 'gian:san-222-3': { status: '参議院議了', events: [{ date: '2026-11-11', at: 3, text: '提出' }, { date: '2026-12-14', at: 3, text: '参議院で否決' }] } }));
  const matter = { id: it.id, title: it.title, type: 'tax', theme: 'other', steps: MEMBER_TAX, cur: 0, summary: SUMMARY, events: [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で否決' }], links: it.links, updateIds: [it.id], origin: 'bill', updatedAt: '2026-12-14' };
  const old = { ...matter, steps: OLD_TAX, cur: 3, events: matter.events.map(e => ({ ...e, at: 3 })), id: 'gian:san-222-2', title: '税率を引き下げる法律案' };
  writeFileSync(join(setup.dir, 'matters.json'), JSON.stringify({ generatedAt: '2026-12-16T22:00:00.000Z', items: [matter, old] }));
  const run = (...args: string[]) => spawnSync(process.execPath, [CLI, 'reclassify', ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: setup.dir } });
  const check = run('--check');
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /tax\/other\/参議院議了 \d+ {2}→ {2}（分類は同じ。段階の並びを、いまの決まりに） {3}負担の軽減のための法律案/, '項目は、段階の並びが変わったと言う（説明を書き直したとは言わない）');
  assert.match(check.stdout, /案件の止まった印を、いまの決まりに（止まった印は「参議院議了」） {3}負担の軽減のための法律案/);
  assert.match(check.stdout, /案件の段階の並び・出来事の段階を、いまの決まりに {3}税率を引き下げる法律案/, '記録の無い議案の印には触らない');
  assert.doesNotMatch(check.stdout, /案件の説明/);
  assert.equal(run().status, 0);
  const written = JSON.parse(readFileSync(join(setup.dir, 'matters.json'), 'utf8')) as MattersFile;
  assert.deepEqual(written.items, [{ ...matter, stop: '参議院議了' }, { ...old, steps: MEMBER_TAX, cur: 0, events: matter.events }]);
  const list = JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(list.items[0].stage, { steps: MEMBER_TAX, index: 0, label: '参議院議了' });
  const after = run('--check');
  assert.equal(after.status, 0, after.stdout + after.stderr);
});

test('fill-kakugi：保存した閣議案件に、写しのページから欄と印を書き入れ（通信しない）、reclassify で配った資料を「資料として配布」に戻す', () => {
  const fixture = (key: string) => readFileSync(new URL(`./fixtures/kakugi-sections-${key}.html`, import.meta.url), 'utf8');
  const pageOf = (key: string) => `https://www.kantei.go.jp/jp/kakugi/2026/kakugi-${key}.html`;
  // 欄を保存する前の形：欄と印がなく、配布の欄の資料は前の決まりで「決定」と書いてある
  const before = (key: string) => kakugiToItems(parseKakugiMeeting(fixture(key)), key, pageOf(key), NOW).map(i => {
    const o: UpdateItem = { ...i };
    delete o.section;
    delete o.mark;
    if (/資料として配布/.test(o.summary)) { o.summary = o.summary.replace('、資料として配布されました。', '決定。'); o.stage = stageOf('system', 2, '閣議決定'); }
    return o;
  });
  const lost = { ...before('2026120101')[0], id: 'kakugi:2026120101:000000000000', title: 'ページにない案件について', links: [{ name: '首相官邸 閣議案件', url: `${pageOf('2026120101')}#:~:text=x` }] };
  const latest: UpdatesFile = { generatedAt: '2026-12-04T22:00:00.000Z', items: [...before('2026120101'), lost] };
  const archive: UpdatesFile = { generatedAt: '2026-11-30T22:00:00.000Z', items: before('2026111701') };
  const setup = runCli(['health'], undefined, {}, latest);
  mkdirSync(join(setup.dir, 'updates/archive'), { recursive: true });
  writeFileSync(join(setup.dir, 'updates/archive/2026-11.json'), JSON.stringify(archive));
  const pages = mkdtempSync(join(tmpdir(), 'yukue-kakugi-'));
  for (const key of ['2026120101', '2026111701']) writeFileSync(join(pages, `kakugi-${key}.html`), fixture(key));
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: setup.dir } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  // 保存したデータの確かめ：配った資料に段階と「決定」があるのを、欄を書き入れたあとの --check が知らせる
  const dry = run('fill-kakugi', '--from', pages, '--dry-run');
  assert.equal(dry.code, 0, dry.out);
  assert.deepEqual(JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')), latest, '--dry-run では書き出さない');
  assert.match(dry.out, /--dry-run のため、書き出していません。/, '写しを読んだだけ（何も残していない）なら、前からの一言');
  const fill = run('fill-kakugi', '--from', pages);
  assert.equal(fill.code, 0, fill.out);
  assert.match(fill.out, /kakugi-2026120101\.html（保存した写し（[^）]+））：6件に欄を書き入れました。1件は合わせられず、そのままにします/);
  assert.match(fill.out, /30件に欄を書き入れました。合わせられなかった項目 1件。/);
  assert.match(fill.out, /× kakugi:2026120101:000000000000 {2}ページにない案件について/);
  assert.match(fill.out, /通信 0回/);
  const filled = JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(filled.items.map(i => [i.section ?? null, i.mark ?? null]), [['一般案件', '決定'], ['国会提出案件', '決定'], ['国会提出案件', '決定'], ['政令', '決定'], ['人事', '決定'], ['配布', null], [null, null]]);
  assert.deepEqual(filled.items.map(i => i.summary), latest.items.map(i => i.summary), '欄を書き入れるだけで、文は reclassify で直す');
  const archived = JSON.parse(readFileSync(join(setup.dir, 'updates/archive/2026-11.json'), 'utf8')) as UpdatesFile;
  assert.equal(archived.items.filter(i => i.section).length, archive.items.length, '保管用ファイルの項目にも書き入れる');
  const check = run('reclassify', '--check');
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /閣議案件：kakugi:2026120101:[0-9a-f]{12}（配布）労働力調査報告：配った資料や報告に、段階「閣議決定」が付いています/);
  assert.match(check.out, /閣議案件の4件が、ページの欄と印に合っていません/);
  assert.equal(run('reclassify').code, 0);
  const fixed = JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(fixed.items.filter(i => i.section === '配布').map(i => [i.title, i.summary, i.stage ?? null]), [['労働力調査報告', '12月1日の閣議で、資料として配布されました。', null]]);
  const fixedArchive = JSON.parse(readFileSync(join(setup.dir, 'updates/archive/2026-11.json'), 'utf8')) as UpdatesFile;
  assert.ok(fixedArchive.items.filter(i => i.section === '配布').every(i => i.summary === '11月17日の閣議で、資料として配布されました。' && !i.stage));
  const after = run('reclassify', '--check');
  assert.equal(after.code, 0, after.out);
  // 2回目は、欄を持たない項目の回だけ読む（合わせられなかった1件の回。写しがあるので通信しない）
  const again = run('fill-kakugi', '--from', pages);
  assert.match(again.out, /0件に欄を書き入れました。合わせられなかった項目 1件。通信 0回/);
});

test('fill-kakugi：取りに行ったページの写しを --from のフォルダに残す（無ければ作る）。写しを保存できなくても、取れたページを使い、残りの回も読みに行く', () => {
  const fixture = (key: string) => readFileSync(new URL(`./fixtures/kakugi-sections-${key}.html`, import.meta.url), 'utf8');
  const pageOf = (key: string) => `https://www.kantei.go.jp/jp/kakugi/2026/kakugi-${key}.html`;
  const bare = (key: string) => kakugiToItems(parseKakugiMeeting(fixture(key)), key, pageOf(key), NOW).map(i => {
    const o: UpdateItem = { ...i };
    delete o.section;
    delete o.mark;
    return o;
  });
  const latest: UpdatesFile = { generatedAt: '2026-12-04T22:00:00.000Z', items: [...bare('2026120101'), ...bare('2026111701')] };
  // 首相官邸のページは、差し替えが写しを返す（通信しない）
  const run = (dir: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, ['--import', OFFLINE, CLI, ...args], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, YUKUE_DATA_DIR: dir, YUKUE_MIN_INTERVAL_MS: '500' } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const sections = (dir: string) => (JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.filter(i => i.section).length;

  // 1) まだ無いフォルダ：作って、取ったページの写しを置く。次からは、その写しを読む
  const made = runCli(['health'], undefined, {}, latest);
  const pages = join(mkdtempSync(join(tmpdir(), 'yukue-kakugi-')), 'new/pages');
  const first = run(made.dir, 'fill-kakugi', '--from', pages);
  assert.equal(first.code, 0, first.out);
  assert.doesNotMatch(first.out, /取得できませんでした|取りに行きません|写しを保存できませんでした/, first.out);
  assert.match(first.out, /kakugi-2026111701\.html（取得）：\d+件に欄を書き入れました/);
  assert.match(first.out, /kakugi-2026120101\.html（取得）：6件に欄を書き入れました/);
  assert.match(first.out, new RegExp(`${latest.items.length}件に欄を書き入れました。合わせられなかった項目 0件。`));
  for (const key of ['2026120101', '2026111701']) assert.equal(readFileSync(join(pages, `kakugi-${key}.html`), 'utf8'), fixture(key), '取ったページの写し');
  assert.equal(sections(made.dir), latest.items.length);

  // 2) 写しを置けないフォルダ（ファイルの下）：保存できなかったと知らせるだけで、相手に断られたことにはしない。2回分とも読んで、書き入れる
  const blocked = runCli(['health'], undefined, {}, latest);
  const file = join(mkdtempSync(join(tmpdir(), 'yukue-kakugi-')), 'not-a-folder');
  writeFileSync(file, '');
  const second = run(blocked.dir, 'fill-kakugi', '--from', join(file, 'pages'));
  assert.equal(second.code, 0, second.out);
  assert.equal(second.out.split('\n').filter(l => /△ .*写しを保存できませんでした（.+）。取れたページは、そのまま使います/.test(l)).length, 2, second.out);
  assert.doesNotMatch(second.out, /取得できませんでした|取りに行くのをやめます|取りに行きません/, second.out);
  assert.match(second.out, /kakugi-2026111701\.html（取得）：\d+件に欄を書き入れました/);
  assert.match(second.out, /kakugi-2026120101\.html（取得）：6件に欄を書き入れました/);
  assert.equal(sections(blocked.dir), latest.items.length, '保存できなくても、欄は書き入れる');

  // 3) 相手が断ったとき（ページが無い回）は、これまでどおり、そこで取りに行くのをやめる
  const gone = { ...bare('2026120101')[0], id: 'kakugi:2026010601:000000000000', links: [{ name: '首相官邸 閣議案件', url: `${pageOf('2026010601')}#:~:text=x` }] };
  const refusedRun = runCli(['health'], undefined, {}, { generatedAt: latest.generatedAt, items: [gone, ...bare('2026120101')] });
  const third = run(refusedRun.dir, 'fill-kakugi');
  assert.match(third.out, /× https:\/\/www\.kantei\.go\.jp\/jp\/kakugi\/2026\/kakugi-2026010601\.html：取得できませんでした（.+）。ここで取りに行くのをやめます/);
  assert.match(third.out, /－ https:\/\/www\.kantei\.go\.jp\/jp\/kakugi\/2026\/kakugi-2026120101\.html：取りに行きません（先に相手が断ったため：/);
  assert.equal(sections(refusedRun.dir), 0);
});

test('fill-kakugi：案件を読めないページは写しにしない。案件を読めない写しは使わず、取りに行き直す。--dry-run でも写しは残し、そう知らせる', () => {
  const fixture = (key: string) => readFileSync(new URL(`./fixtures/kakugi-sections-${key}.html`, import.meta.url), 'utf8');
  const pageOf = (key: string) => `https://www.kantei.go.jp/jp/kakugi/2026/kakugi-${key}.html`;
  const bare = kakugiToItems(parseKakugiMeeting(fixture('2026120101')), '2026120101', pageOf('2026120101'), NOW).map(i => {
    const o: UpdateItem = { ...i };
    delete o.section;
    delete o.mark;
    return o;
  });
  // 2026121501 の回は、差し替えが「ただいま混み合っています」のページを返す（200。案件は読めない）
  assert.deepEqual(parseKakugiMeeting(fixture('2026121501')), []);
  const busy = { ...bare[0], id: 'kakugi:2026121501:000000000000', links: [{ name: '首相官邸 閣議案件', url: `${pageOf('2026121501')}#:~:text=x` }] };
  const made = runCli(['health'], undefined, {}, { generatedAt: '2026-12-16T22:00:00.000Z', items: [...bare, busy] });
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, ['--import', OFFLINE, CLI, ...args], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, YUKUE_DATA_DIR: made.dir, YUKUE_MIN_INTERVAL_MS: '500' } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const sections = () => (JSON.parse(readFileSync(join(made.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.filter(i => i.section).length;
  // フォルダには、前に取ってしまった、案件を読めない写しがある（2026120101 の回）
  const pages = join(mkdtempSync(join(tmpdir(), 'yukue-kakugi-')), 'pages');
  mkdirSync(pages, { recursive: true });
  writeFileSync(join(pages, 'kakugi-2026120101.html'), fixture('2026121501'));

  // 1) --dry-run：読めない写しは使わず、取りに行き直して、読めたページで写しを置きかえる。読めないページが返った回は、写しにしない
  const dry = run('fill-kakugi', '--from', pages, '--dry-run');
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.out, /△ \S*kakugi-2026120101\.html：保存した写しから案件を読み取れませんでした。取りに行き直します/);
  assert.match(dry.out, /kakugi-2026120101\.html（取得）：6件に欄を書き入れました/);
  assert.match(dry.out, /× https:\/\/www\.kantei\.go\.jp\/jp\/kakugi\/2026\/kakugi-2026121501\.html：案件を読み取れませんでした（取得）/);
  assert.doesNotMatch(dry.out, /取得できませんでした|取りに行きません/, dry.out);
  assert.equal(readFileSync(join(pages, 'kakugi-2026120101.html'), 'utf8'), fixture('2026120101'), '読めたページで、写しを置きかえる');
  assert.equal(existsSync(join(pages, 'kakugi-2026121501.html')), false, '案件を読めないページは、写しにしない');
  // 書き出していないのはデータだけ。写しを残したことを言う
  assert.ok(dry.out.includes(`--dry-run のため、データは書き出していません（取ったページの写し1件は、${pages} に残しました。次の実行は、この写しを読みます）。`), dry.out);
  assert.equal(sections(), 0, '--dry-run では、データを書き出さない');

  // 2) 本番の実行：--dry-run で残した写しを読む（その回は取りに行かない）。読めなかった回は、写しが無いので、もう一度取りに行く
  const real = run('fill-kakugi', '--from', pages);
  assert.equal(real.code, 0, real.out);
  assert.match(real.out, /kakugi-2026120101\.html（保存した写し（[^）]+））：6件に欄を書き入れました/);
  assert.doesNotMatch(real.out, /保存した写しから案件を読み取れませんでした/);
  assert.match(real.out, /× https:\/\/www\.kantei\.go\.jp\/jp\/kakugi\/2026\/kakugi-2026121501\.html：案件を読み取れませんでした（取得）/);
  assert.equal(existsSync(join(pages, 'kakugi-2026121501.html')), false);
  assert.equal(sections(), 6);
});

/* ---------- 人が書いた動きの写し ---------- */

const hand = (over: Partial<UpdateItem> & { id: string }): UpdateItem => item({
  sourceId: 'curated', enriched: 'curated', ministry: 'こども家庭庁', importance: 58, firstSeen: '2026-11-24T09:00:00.000Z',
  links: [{ name: 'e-Gov パブリック・コメント', url: `https://public-comment.e-gov.go.jp/pcm/detail?id=${over.id}` }], ...over
});

test('人が書いた動きの写し：curated.json を直すと、一覧の中の写しだけが入れかわり、ほかの項目と並びは動かない', () => {
  const old = hand({ id: 'curated:boshi', date: '2026-11-19', type: 'system', title: '様式改正、意見を募集中', summary: '12月18日まで意見を募集している。', stage: stageOf('system', 1), deadline: '2026-12-18' });
  const fixed = { ...old, title: '様式改正案への意見募集', summary: '意見募集の締切は2026年12月18日。' };
  const a = item({ id: 'soumu:a', date: '2026-11-25' });
  const b = item({ id: 'soumu:b', date: '2026-11-10' });
  // 保存してある並びは、新しい順でなくても、そのまま保つ（写しは、もとの位置で入れかえる）
  const list = [b, old, a];
  const r = syncCurated(list, [fixed]);
  assert.deepEqual(r.items, [b, fixed, a]);
  assert.deepEqual([r.changed, r.removed], [[fixed], []]);
  assert.equal(r.items[2], a, '集めた項目は、同じものをそのまま返す');
  // 2回目は、もう変わるものがなく、配列もそのまま
  const again = syncCurated(r.items, [fixed]);
  assert.equal(again.items, r.items);
  assert.deepEqual([again.changed, again.removed], [[], []]);
});

test('人が書いた動きの写し：消した項目は外し、足した項目は新しい順の位置に入れる', () => {
  const gone = hand({ id: 'curated:gone', date: '2026-11-20' });
  const kept = hand({ id: 'curated:kept', date: '2026-11-18' });
  const added = hand({ id: 'curated:new', date: '2026-11-22' });
  const a = item({ id: 'soumu:a', date: '2026-11-25' });
  const b = item({ id: 'soumu:b', date: '2026-11-21' });
  const c = item({ id: 'soumu:c', date: '2026-11-10' });
  const r = syncCurated([a, b, gone, kept, c], [kept, added]);
  assert.deepEqual(r.items.map(i => i.id), ['soumu:a', 'curated:new', 'soumu:b', 'curated:kept', 'soumu:c']);
  assert.deepEqual([r.changed.map(i => i.id), r.removed.map(i => i.id)], [['curated:new'], ['curated:gone']]);
  // いちばん古い項目は、最後に入る
  assert.deepEqual(syncCurated([a], [hand({ id: 'curated:old', date: '2026-10-01' })]).items.map(i => i.id), ['soumu:a', 'curated:old']);
});

test('人が書いた動きの写し：法案を指す動きの段階は、実際の経過に合わせたものを保つ（文は curated.json のとおりに）', () => {
  const keika = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  const law = hand({ id: 'curated:vat', date: '2026-11-06', type: 'tax', title: '消費税率を下げる法案', stage: stageOf('tax', 3), links: [{ name: '衆議院 議案経過', url: keika }] });
  // 収集のとき、同じ経過のページを指す議案の段階が写しに入る（mergeUpdates）
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', date: '2026-11-20', type: 'tax', title: '消費税法の一部を改正する法律案', stage: stageOf('tax', 3, '参議院で審議中'), links: [{ name: '衆議院 議案経過', url: keika }] });
  const merged = mergeUpdates([], [law], [bill], new Date('2026-11-25T00:00:00Z')).items;
  assert.equal(merged.find(i => i.id === 'curated:vat')?.stage?.label, '参議院で審議中');
  // そのあと人が題を直した：題は新しく、段階は実際の経過のまま
  const edited = { ...law, title: '飲食料品の消費税率を1%に下げる法案' };
  const r = syncCurated(merged, [edited]);
  const copy = r.items.find(i => i.id === 'curated:vat');
  assert.deepEqual([copy?.title, copy?.stage?.label], ['飲食料品の消費税率を1%に下げる法案', '参議院で審議中']);
  // 何も直していなければ、写しはそのまま（収集のあとに当て直しても、差が出ない）
  assert.deepEqual(syncCurated(merged, [law]).changed, []);
  // 法案を指さない動きの段階は、curated.json に書いたものにする
  const call = hand({ id: 'curated:boshi', date: '2026-11-19', stage: stageOf('system', 1) });
  const moved = { ...call, stage: stageOf('system', 2) };
  assert.equal(syncCurated([call], [moved]).items[0]?.stage?.index, 2);
});

test('人が書いた動きの写し：法案を指す動きの段階が、法案の実際の経過より前のままなら、写しは法案の題・日付・説明にする（追いつけば人の文に戻る）', () => {
  const keika = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  const law = hand({ id: 'curated:vat', date: '2026-11-06', type: 'tax', title: '消費税率を下げる法案、参議院で審議中', summary: '衆議院で可決されました。', amount: '未公表', qa: { what: '何が', who: 'だれに', when: '成立すれば来年から' }, stage: stageOf('tax', 3), links: [{ name: '衆議院 議案経過', url: keika }] });
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', date: '2026-12-14', type: 'tax', title: '消費税法', originalTitle: '消費税法案', summary: '12月14日に参議院で可決されました。', stage: stageOf('tax', 4, '成立'), links: [{ name: '衆議院 議案経過', url: keika }] });
  // 一覧の写しは、前の収集で段階だけを合わせたもの（題と説明は人が書いた前の状態のまま）
  const stored = { ...law, stage: bill.stage };
  const r = syncCurated([stored], [law], [bill]);
  const copy = r.items[0]!;
  assert.deepEqual([copy.id, copy.title, copy.originalTitle, copy.date, copy.summary, copy.stage?.label, 'qa' in copy, 'amount' in copy], ['curated:vat', '消費税法', '消費税法案', '2026-12-14', '12月14日に参議院で可決されました。', '成立', false, false]);
  assert.deepEqual(r.changed.map(i => i.id), ['curated:vat']);
  assert.deepEqual(syncCurated(r.items, [law], [bill]).changed, [], '2回目は変わらない');
  assert.deepEqual(handsBehind([law], [bill]), [{ id: 'curated:vat', title: law.title, own: '国会審議', live: '成立', bill: 'gian:kaku-222-1' }]);
  // 人が書き直して追いついた：人が書いた文に戻り、知らせも消える
  const fixed = { ...law, title: '消費税率を下げる法律が成立', stage: stageOf('tax', 4) };
  const back = syncCurated(r.items, [fixed], [bill]);
  assert.deepEqual([back.items[0]!.title, back.items[0]!.qa], [fixed.title, fixed.qa]);
  assert.deepEqual(handsBehind([fixed], [bill]), []);
  // 法案を指さない動き、ほかのページを指す動きは挙げない
  assert.deepEqual(handsBehind([hand({ id: 'curated:boshi', stage: stageOf('system', 1) })], [bill]), []);
});

test('reclassify --check と health：集めた動きで、定義より先の段階に進んだ、人が定義した案件を挙げる（終了コードは変えない）', () => {
  const ok: SourceStatus = { id: 'soumu', name: '総務省', kind: 'rss', url: 'https://www.soumu.go.jp/', ok: true, fetched: 1, added: 0, ms: 1, failures: 0 };
  const setup = runCli(['reclassify'], report([ok]), {}, { generatedAt: '2026-12-26T00:00:00.000Z', items: [] });
  const def = { id: 'm:r9', title: '令和9年度予算', type: 'budget', theme: 'whole', steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'], cur: 0, links: [], match: { any: ['令和9年度予算'] } };
  const at = (cur: number) => ({ generatedAt: '2026-12-26T00:00:00.000Z', items: [{ ...def, match: undefined, cur, events: [{ date: '2026-12-25', at: cur, text: '令和9年度予算政府案' }], updateIds: [], origin: 'curated', updatedAt: '2026-12-25' }] });
  mkdirSync(join(setup.dir, 'matters'), { recursive: true });
  writeFileSync(join(setup.dir, 'matters/curated.json'), JSON.stringify({ items: [def] }));
  const run = (args: string[], cur: number, env: Record<string, string> = {}) => {
    writeFileSync(join(setup.dir, 'matters.json'), JSON.stringify(at(cur)));
    return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', YUKUE_DATA_DIR: setup.dir, ...env } });
  };
  const LINE = /△ 人が定義した案件 m:r9「令和9年度予算」は、集めた動きで「政府案」の段階に進みました（定義は「概算要求」のまま）。.*matters\/curated\.json/;
  for (const args of [['health'], ['reclassify', '--check']]) {
    const ahead = run(args, 1, { GITHUB_ACTIONS: 'true' });
    assert.equal(ahead.status, 0, ahead.stdout + ahead.stderr);
    assert.match(ahead.stdout, LINE);
    assert.match(ahead.stdout, /::warning title=人が定義した案件が先の段階に進みました::m:r9 は「政府案」の段階です/);
    assert.doesNotMatch(run(args, 0).stdout, /人が定義した案件/);
  }
});

test('reclassify --check と health：自分の段階が法案の実際の経過より前のままの、人が書いた動きを挙げる（終了コードは変えない）', () => {
  const keika = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  const law = hand({ id: 'curated:vat', date: '2026-11-06', type: 'tax', title: '消費税率を下げる法案、参議院で審議中', summary: '衆議院で可決されました。', stage: stageOf('tax', 3), links: [{ name: '衆議院 議案経過', url: keika }] });
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', date: '2026-12-14', type: 'tax', ministry: '内閣提出の法案', title: '消費税法', summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決、12月14日に参議院で可決されました。', stage: stageOf('tax', 4, '成立'), links: [{ name: '衆議院 議案経過', url: keika }] });
  const fine = reclassify([item({ id: 'soumu:fine', title: '情報通信審議会の公募委員の募集について' })], classifyDefs()).items[0]!;
  const ok: SourceStatus = { id: 'soumu', name: '総務省', kind: 'rss', url: 'https://www.soumu.go.jp/', ok: true, fetched: 1, added: 0, ms: 1, failures: 0 };
  const setup = runCli(['reclassify'], report([ok]), {}, { generatedAt: '2026-12-15T00:00:00.000Z', items: [fine, { ...law, stage: bill.stage }] }, undefined, { generatedAt: '', items: [law] });
  mkdirSync(join(setup.dir, 'state'), { recursive: true });
  writeFileSync(join(setup.dir, 'state/gian.json'), JSON.stringify({ 'gian:kaku-222-1': { status: '成立', item: bill } }));
  const run = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', YUKUE_DATA_DIR: setup.dir, ...env } });
  assert.equal(run(['reclassify']).status, 0);
  const LINE = /△ 人が書いた動き curated:vat「消費税率を下げる法案、参議院で審議中」の段階（国会審議）が、法案（gian:kaku-222-1）の実際の経過（成立）より前のままです。一覧には法案の題と説明を出しています。updates\/curated\.json を書き直してください。/;
  const check = run(['reclassify', '--check']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, LINE);
  const copy = (JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.find(i => i.id === 'curated:vat')!;
  assert.deepEqual([copy.title, copy.summary, copy.stage?.label], [bill.title, bill.summary, '成立'], '一覧の写しは法案の題と説明');
  const health = run(['health'], { GITHUB_ACTIONS: 'true' });
  assert.equal(health.status, 0, health.stdout + health.stderr);
  assert.match(health.stdout, LINE);
  assert.match(health.stdout, /::warning title=人が書いた動きが法案の経過より前のままです::curated:vat の段階（国会審議）が、gian:kaku-222-1 の実際の経過（成立）より前です。/);
  // 書き直して追いついたら、挙げない
  writeFileSync(join(setup.dir, 'updates/curated.json'), JSON.stringify({ generatedAt: '', items: [{ ...law, title: '消費税率を下げる法律が成立', stage: stageOf('tax', 4) }] }));
  assert.equal(run(['reclassify']).status, 0);
  const after = run(['reclassify', '--check']);
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.doesNotMatch(after.stdout + run(['health']).stdout, /△ 人が書いた動き/);
});

test('reclassify --check と health：同じ国会審議の中で、法案がもう一方の院に移ったのに、題が前の院のままの動きも挙げる（略した院の名前も）。先に進んでいる動き（法案がまだ移っていない院のことを書いた・撤回と書いた）と、成立と書いて公布された動きは挙げず、人が書いた文のまま', () => {
  const page = (n: string) => `https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/${n}.htm`;
  const on = (n: string, over: Partial<UpdateItem> & { id: string }) => hand({ date: '2026-11-06', type: 'law', summary: '人が書いた説明です。', qa: { what: '何が', who: 'だれに', when: 'いつから' }, links: [{ name: '衆議院 議案経過', url: page(n) }], ...over });
  const billAt = (n: string, over: Partial<UpdateItem>) => item({ id: `gian:kaku-222-${n}`, sourceId: 'shugiin', date: '2026-12-14', type: 'law', ministry: '内閣提出の法案', title: `法律${n}`, summary: `内閣提出の法案です。法律${n}の集めた説明です。`, links: [{ name: '衆議院 議案経過', url: page(n) }], ...over });
  // 1) 題は「衆議院で審議中」のまま、法案は参議院へ（どちらも国会審議）  2) 人が「施行」と書いた（収集システムは、施行を記録しない）
  // 3) 人が「成立」と書いた法律が公布された  4) 人が法律の並びで「公布」と書いた、税の並びの法律（公布は「成立」の位置、呼び名「公布」）
  const moved = on('1', { id: 'curated:moved', title: '法案1、衆議院で審議中', stage: stageOf('law', 2) });
  const inForce = on('2', { id: 'curated:inforce', title: '法律2が施行', stage: stageOf('law', 5) });
  const enacted = on('3', { id: 'curated:enacted', title: '法律3が成立', stage: stageOf('law', 3) });
  const taxLaw = on('4', { id: 'curated:taxlaw', title: '法律4が公布', stage: stageOf('law', 4) });
  // 5) 参議院から先に審議する法案が、まだ参議院にあるのに、人が「衆議院で審議中」と書いた（参議院の議決のあと、集める前）
  // 6) 題が、略した院の名前で前の院のまま（「衆院で審議入り」）  7) 人が「撤回」と書いたが、集めた経過はまだ審議中
  const early = on('5', { id: 'curated:early', title: '法案5、参議院で可決し衆議院で審議中', stage: stageOf('law', 2, '衆議院で審議中') });
  const short = on('6', { id: 'curated:short', title: '法案6、衆院で審議入り', stage: stageOf('law', 2) });
  const withdrawn = on('7', { id: 'curated:withdrawn', title: '法案7を撤回', stage: stageOf('law', 2, '撤回') });
  const curated = [moved, inForce, enacted, taxLaw, early, short, withdrawn];
  const bills = [
    // 法案1は、衆議院で可決されて参議院へ（説明の日付のある出来事から、衆議院を出たと読む：store.ts の votedHouses）
    billAt('1', { stage: stageOf('law', 2, '参議院で審議中'), title: '法律案1', summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。' }),
    billAt('2', { stage: stageOf('law', 4) }),
    billAt('3', { stage: stageOf('law', 4) }),
    billAt('4', { type: 'tax', stage: stageOf('tax', 4, '公布'), title: '消費税法の一部を改正する法律' }),
    // 法案5は、参議院から先に審議する参法（最初の院は、法案の種類から参議院と読む：votedHouses）
    billAt('5', { id: 'gian:san-222-5', ministry: '参議院議員提出の法案', stage: stageOf('law', 2, '参議院で審議中'), summary: '参議院議員提出の法案です。11月20日に提出されました。いまは参議院で審議中です。' }),
    billAt('6', { stage: stageOf('law', 2, '参議院で審議中'), title: '法律案6', summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。' }),
    billAt('7', { stage: stageOf('law', 2, '衆議院で審議中') })
  ];
  const ok: SourceStatus = { id: 'soumu', name: '総務省', kind: 'rss', url: 'https://www.soumu.go.jp/', ok: true, fetched: 1, added: 0, ms: 1, failures: 0 };
  // 一覧の写しは、まだ人が書いたまま（curated.json を足したところ）
  const setup = runCli(['health'], report([ok]), {}, { generatedAt: '2026-12-15T00:00:00.000Z', items: curated }, undefined, { generatedAt: '', items: curated });
  mkdirSync(join(setup.dir, 'state'), { recursive: true });
  writeFileSync(join(setup.dir, 'state/gian.json'), JSON.stringify(Object.fromEntries(bills.map(b => [b.id, { status: b.stage!.label, item: b }]))));
  const run = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', YUKUE_DATA_DIR: setup.dir, ...env } });
  assert.equal(run(['reclassify']).status, 0);
  const check = run(['reclassify', '--check']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  // 前のままとしたのは、題の言う院のため：段階の呼び名（国会審議）に、その院を添えて言う（前は「段階（国会審議）が」とだけ言い、書き直すのが題だと分からなかった）
  const LINE = /△ 人が書いた動き curated:moved「法案1、衆議院で審議中」の段階（国会審議・衆議院）が、法案（gian:kaku-222-1）の実際の経過（参議院で審議中）より前のままです。一覧には法案の題と説明を出しています。updates\/curated\.json を書き直してください。/;
  assert.match(check.stdout, LINE);
  const SHORT = /△ 人が書いた動き curated:short「法案6、衆院で審議入り」の段階（国会審議・衆議院）が、法案（gian:kaku-222-6）の実際の経過（参議院で審議中）より前のままです。/;
  assert.match(check.stdout, SHORT);
  assert.equal(check.stdout.match(/△ 人が書いた動き/g)?.length, 2, check.stdout);
  const health = run(['health'], { GITHUB_ACTIONS: 'true' });
  assert.equal(health.status, 0, health.stdout + health.stderr);
  assert.match(health.stdout, LINE);
  assert.match(health.stdout, SHORT);
  assert.equal(health.stdout.match(/::warning title=人が書いた動きが法案の経過より前のままです::/g)?.length, 2, health.stdout);
  const copies = new Map((JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.map(i => [i.id, i] as const));
  // 挙げた動きの写しは、法案の題と説明。前の状態のために書いた「何が／だれに／いつから」は出さない
  assert.deepEqual([copies.get('curated:moved')!.title, copies.get('curated:moved')!.summary, copies.get('curated:moved')!.stage?.label, 'qa' in copies.get('curated:moved')!], ['法律案1', bills[0]!.summary, '参議院で審議中', false]);
  // 先に進んでいる動きは、段階も人が書いたまま。並んでいる動きは、人が書いた文のまま、段階だけを法案の実際の経過に
  assert.deepEqual(copies.get('curated:inforce'), inForce);
  assert.deepEqual(copies.get('curated:enacted'), { ...enacted, stage: bills[2]!.stage });
  assert.deepEqual(copies.get('curated:taxlaw'), { ...taxLaw, stage: bills[3]!.stage });
  // 先に進んでいる動き（まだ参議院にある法案の、衆議院のことを書いた動き。撤回と書いた動き）は、段階も人が書いたまま
  assert.deepEqual(copies.get('curated:early'), early);
  assert.deepEqual(copies.get('curated:withdrawn'), withdrawn);
  assert.deepEqual([copies.get('curated:short')!.title, copies.get('curated:short')!.stage?.label], ['法律案6', '参議院で審議中']);
});

test('rebuild：人が書いた動きの陰の法案（state/gian.json にだけ残した項目）も重ね、写しを法案に合わせたまま作り直す（作り直したあとも reclassify --check を通る）', () => {
  const page = (n: string) => `https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/${n}.htm`;
  const on = (n: string, over: Partial<UpdateItem> & { id: string }) => hand({ date: '2026-11-06', type: 'tax', summary: '人が書いた説明です。', qa: { what: '何が', who: 'だれに', when: 'いつから' }, links: [{ name: '衆議院 議案経過', url: page(n) }], ...over });
  const billAt = (n: string, over: Partial<UpdateItem>) => item({ id: `gian:kaku-222-${n}`, sourceId: 'shugiin', date: '2026-12-14', type: 'tax', ministry: '内閣提出の法案', title: `法律${n}`, summary: `内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。`, links: [{ name: '衆議院 議案経過', url: page(n) }], ...over });
  // 1) 並んでいる動き（写しの段階は、法案の「参議院で審議中」）  2) 前のままの動き（写しは、成立した法案の題と説明）
  const level = on('1', { id: 'curated:level', title: '消費税率を下げる法案', stage: stageOf('tax', 3) });
  const behind = on('2', { id: 'curated:behind', title: '支援金の法案', stage: stageOf('tax', 3) });
  const bills = [
    billAt('1', { stage: stageOf('tax', 3, '参議院で審議中') }),
    billAt('2', { stage: stageOf('tax', 4, '成立'), summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決、12月14日に参議院で可決し、成立しました。' })
  ];
  const setup = runCli(['health'], undefined, {}, { generatedAt: '2026-12-15T00:00:00.000Z', items: [level, behind] }, undefined, { generatedAt: '', items: [level, behind] });
  mkdirSync(join(setup.dir, 'state'), { recursive: true });
  writeFileSync(join(setup.dir, 'state/gian.json'), JSON.stringify(Object.fromEntries(bills.map(b => [b.id, { status: b.stage!.label, item: b }]))));
  const run = (args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', YUKUE_DATA_DIR: setup.dir } });
  const copies = () => new Map((JSON.parse(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items.map(i => [i.id, i] as const));
  // 写しを、法案に合わせておく（collect のあとと同じ姿）
  assert.equal(run(['reclassify']).status, 0);
  const before = copies();
  assert.deepEqual([before.get('curated:level')!.stage?.label, before.get('curated:behind')!.title], ['参議院で審議中', '法律2']);
  const fine = run(['reclassify', '--check']);
  assert.equal(fine.status, 0, fine.stdout + fine.stderr);
  // 作り直す：写しは、法案に合わせたまま（前は、陰の法案を重ねず、写しが人が書いた段階と文に戻り、次の --check が終了コード1で知らせた）
  const rebuilt = run(['rebuild']);
  assert.equal(rebuilt.status, 0, rebuilt.stdout + rebuilt.stderr);
  const after = copies();
  assert.deepEqual([after.get('curated:level'), after.get('curated:behind')], [before.get('curated:level'), before.get('curated:behind')]);
  assert.equal(after.has('gian:kaku-222-1') || after.has('gian:kaku-222-2'), false, '陰の法案そのものは、一覧に出さない');
  const check = run(['reclassify', '--check']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /人が書いた動きの写しも、updates\/curated\.json と同じです/);
});

test('reclassify：人が書いた動きを直したら、--check が知らせ、当て直すと一覧の写しとまとめに映る（集めた日時は進めない）', () => {
  // 3件のまとめに入る日付にしておく（まとめは、作った日までの3日間の動きから選ぶ）
  const old = hand({ id: 'curated:boshi', date: '2026-11-24', type: 'system', theme: 'social', title: '様式改正、意見を募集中', summary: '12月18日まで意見を募集している。', stage: stageOf('system', 1), deadline: '2026-12-18' });
  const fixed = { ...old, title: '様式改正案への意見募集', summary: '意見募集の締切は2026年12月18日。' };
  // 集めた項目は、いまの規則で分類したものにしておく（ここで見るのは、人が書いた動きの写しだけ）
  const other = reclassify([item({ id: 'soumu:c', date: '2026-11-24', title: '令和8年度補正予算（第2号）の概要' })], classifyDefs()).items[0]!;
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [other, old] };
  // 同じなら通る
  const same = runCli(['reclassify', '--check'], undefined, {}, latest, undefined, { generatedAt: '', items: [old] });
  assert.equal(same.code, 0, same.out);
  assert.match(same.out, /人が書いた動きの写しも、updates\/curated\.json と同じです/);
  // ずれていれば、終了コード1で知らせ、書き出さない
  const check = runCli(['reclassify', '--check'], undefined, {}, latest, undefined, { generatedAt: '', items: [fixed] });
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /人が書いた動き（updates\/curated\.json）の写しが1件変わります/);
  assert.match(check.out, /人が書いた動き（updates\/curated\.json）と合っていません/);
  assert.deepEqual(JSON.parse(readFileSync(join(check.dir, 'updates/latest.json'), 'utf8')), latest, '--check では書き出さない');
  // 当て直す
  const real = runCli(['reclassify'], undefined, {}, latest, undefined, { generatedAt: '', items: [fixed] });
  assert.equal(real.code, 0, real.out);
  const written = JSON.parse(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(written, { generatedAt: latest.generatedAt, items: [other, fixed] });
  const briefing = JSON.parse(readFileSync(join(real.dir, 'briefing.json'), 'utf8')) as { date: string; items: { id: string; text: string }[] };
  assert.equal(briefing.date, '2026-11-25', '3件のまとめは、作った日のまま');
  assert.deepEqual(briefing.items.find(b => b.id === fixed.id), { id: fixed.id, text: fixed.summary }, 'まとめにも、直した文が入る');
  assert.equal(existsSync(join(real.dir, 'updates/archive')), false, '保管用ファイルには、人が書いた動きを入れない');
  const after = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: real.dir } });
  assert.equal(after.status, 0, after.stdout + after.stderr);
  // curated.json がないフォルダーでは、写しに触らない
  const none = runCli(['reclassify', '--check'], undefined, {}, latest);
  assert.equal(none.code, 0, none.out);
  assert.doesNotMatch(none.out, /人が書いた動き/);
});

test('reclassify：きょうの3件が、いまの決まりで選び直すと変わるなら、--check が知らせ、当て直すと作った日のままで選び直す', () => {
  // 一覧は、いまの規則で分類したものにしておく（ここで見るのは、3件のまとめだけ）
  const mk = (id: string, title: string) => reclassify([item({ id, date: '2026-11-24', title })], classifyDefs()).items[0]!;
  const items = [
    mk('soumu:a', '令和8年度補正予算（第2号）の概要'),
    mk('soumu:b', '令和8年度補正予算（第2号）の概要（別紙）'),
    mk('soumu:c', '地方税法施行規則の一部を改正する省令の公布について'),
    mk('soumu:d', '電波利用料の改定に関する答申')
  ];
  assert.ok(items.every(i => !i.noise && i.importance >= 45), '4件とも、まとめの候補になる重要度');
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items };
  // まとめを作ったのは、一覧を最後に書いた時刻より前（日本時間では前の日）。選び直しは、まとめを作った日のままで行う
  const asOf = new Date('2026-11-24T14:30:00.000Z');
  const right = buildBriefing(items, null, asOf);
  assert.equal(right.date, '2026-11-24');
  assert.equal(right.items.length, 3);
  assert.equal(right.items.some(x => x.id === 'soumu:b'), false, '題がほとんど同じ2つ目は、まとめに入らない');
  // 前の決まりで選んだまとめ（同じ知らせが2つ入っている）
  const ranked = [...items].sort((x, y) => y.importance - x.importance);
  const stale: Briefing = { ...right, items: ranked.slice(0, 3).map(i => ({ id: i.id, text: i.summary || i.title })) };
  assert.notDeepEqual(stale.items, right.items);

  const check = runCli(['reclassify', '--check'], undefined, {}, latest, undefined, undefined, stale);
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /きょうの3件（briefing\.json）が、いまの決まりで選び直すと変わります/);
  assert.deepEqual(JSON.parse(readFileSync(join(check.dir, 'briefing.json'), 'utf8')), stale, '--check では書き出さない');
  const dry = runCli(['reclassify', '--dry-run'], undefined, {}, latest, undefined, undefined, stale);
  assert.equal(dry.code, 0, dry.out);
  assert.deepEqual(JSON.parse(readFileSync(join(dry.dir, 'briefing.json'), 'utf8')), stale, '--dry-run でも書き出さない');

  const real = runCli(['reclassify'], undefined, {}, latest, undefined, undefined, stale);
  assert.equal(real.code, 0, real.out);
  assert.deepEqual(JSON.parse(readFileSync(join(real.dir, 'briefing.json'), 'utf8')), right, '作った日時も日付も、もとのまま');
  assert.equal(readFileSync(join(real.dir, 'updates/latest.json'), 'utf8'), JSON.stringify(latest), '一覧は変わらないので、書き直さない（1字も）');
  assert.equal(existsSync(join(real.dir, 'updates/archive')), false);
  const after = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: real.dir } });
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.match(after.stdout, /きょうの3件も、いまの決まりで選んだものと同じです/);

  // 人が書いた当日分のまとめは、選び直さない。まとめのファイルがなければ、まとめのことは言わない
  const hand: Briefing = { date: '2026-11-24', generatedAt: '2026-11-24T14:30:00.000Z', method: 'curated', items: [{ id: 'soumu:d', text: '人が書いた' }] };
  const kept = runCli(['reclassify'], undefined, {}, latest, undefined, undefined, hand);
  assert.equal(kept.code, 0, kept.out);
  assert.deepEqual(JSON.parse(readFileSync(join(kept.dir, 'briefing.json'), 'utf8')), hand);
  assert.equal(runCli(['reclassify', '--check'], undefined, {}, latest, undefined, undefined, hand).code, 0);
  for (const args of [['reclassify', '--check'], ['reclassify']]) {
    const none = runCli(args, undefined, {}, latest);
    assert.equal(none.code, 0, none.out);
    assert.doesNotMatch(none.out, /きょうの3件/);
    assert.equal(existsSync(join(none.dir, 'briefing.json')), false, '一覧が変わらなければ、まとめのファイルを新しく作らない');
  }
});

test('実際のデータ：一覧の中の人が書いた動きは、curated.json と同じ（段階のほかは1字もちがわない）', () => {
  const dir = fileURLToPath(new URL('../../data/updates/', import.meta.url));
  const latest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8')) as UpdatesFile;
  const curated = JSON.parse(readFileSync(join(dir, 'curated.json'), 'utf8')) as UpdatesFile;
  // 法案を指す動きは、議案の記録に残した陰の法案に合わせる（段階と、人が書いた段階が前のままのときの文：store.ts の liveHand）
  const gian = JSON.parse(readFileSync(join(dir, '../state/gian.json'), 'utf8')) as Record<string, { item?: UpdateItem }>;
  const bills = reclassify(Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i), classifyDefs()).items;
  const r = syncCurated(latest.items, curated.items, bills);
  assert.deepEqual([r.changed.map(i => i.id), r.removed.map(i => i.id)], [[], []], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  assert.deepEqual(handsBehind(curated.items, bills).map(h => h.id), [], '人が書いた動きの段階が、法案の実際の経過より前のまま。updates/curated.json を書き直す');
  assert.equal(latest.items.filter(i => i.sourceId === 'curated').length, curated.items.length);
});

test('実際のデータ：閣議案件は、どれもページの欄と印を持ち、配った資料・報告に段階や「決定」がなく、決めた案件はその段階（一覧と保管用ファイル）', () => {
  const dir = fileURLToPath(new URL('../../data/', import.meta.url));
  const latest = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  const items = [...latest.items, ...readArchive(dir)].filter(i => i.sourceId === 'kakugi');
  assert.ok(items.length > 0);
  assert.deepEqual(items.filter(i => !i.section).map(i => i.id), [], '欄のない閣議案件（fill-kakugi で書き入れる）');
  assert.deepEqual(cabinetMismatches(items), [], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  // 配った資料は、どれも「資料として配布」と書き、段階を持たない
  const handed = items.filter(i => i.section === '配布');
  assert.ok(handed.length > 0);
  assert.ok(handed.every(i => /^\d+月\d+日の閣議で、資料として配布されました。/.test(i.summary) && !i.stage), handed.map(i => i.id).join(' '));
});

test('実際のデータ：きょうの3件は、いまの決まりで、作った日のままで選び直しても同じ', () => {
  const dir = fileURLToPath(new URL('../../data/', import.meta.url));
  const latest = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  const stored = JSON.parse(readFileSync(join(dir, 'briefing.json'), 'utf8')) as Briefing;
  const again = buildBriefing(latest.items, stored, new Date(stored.generatedAt));
  assert.deepEqual([again.date, again.method, again.items], [stored.date, stored.method, stored.items], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  assert.ok(stored.items.every(b => latest.items.some(i => i.id === b.id)), 'まとめの項目は、どれも一覧にある');
});


test('radicals：保存したファイルの部首の字を、ふつうの漢字にする。字だけを置きかえ（書き方はそのまま）、書きかえた場所を id で示す。通信はしない', () => {
  const title = '⼩規模事業者持続化補助⾦＜⼀般型 災害支援枠（令和8年熊本地震）＞2次公募【商⼯会地区】';
  const grants = { generatedAt: NOW.toISOString(), items: [{ id: 'a0WfQ000003tCA5UAM', title, area: '熊本県', maxAmount: null, start: null, end: null, employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003tCA5UAM' }] } as JGrantsFile;
  const latest: UpdatesFile = { generatedAt: NOW.toISOString(), items: [item({ id: 'ok', title: '補助金の公募' })] };
  const setup = runCli(['radicals', '--check'], undefined, {}, latest, grants);
  // 字下げのある書き方と、詰めた書き方（事業ごとのファイル）の両方
  mkdirSync(join(setup.dir, 'rs/detail'), { recursive: true });
  const detail = JSON.stringify({ items: [{ id: '007148', name: '植物品種保護・活⽤推進対策', by: { '国⺠': 1 } }] });
  writeFileSync(join(setup.dir, 'rs/detail/000.json'), detail);
  const run = (...args: string[]) => spawnSync(process.execPath, [CLI, 'radicals', ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: setup.dir } });
  const grantsBefore = readFileSync(join(setup.dir, 'programs/jgrants.json'), 'utf8');
  const latestBefore = readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8');

  const check = run('--check');
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /programs\/jgrants\.json {2}items\[id=a0WfQ000003tCA5UAM\]\.title {2}⼩→小 ⾦→金 ⼀→一 ⼯→工/);
  assert.match(check.stdout, /rs\/detail\/000\.json {2}items\[id=007148\]\.name {2}⽤→用/);
  assert.match(check.stdout, /rs\/detail\/000\.json {2}items\[id=007148\]\.by\{名前\} {2}⺠→民/);
  assert.match(check.stdout, /部首の字を持つ文 3か所（2ファイル）。通信 0回。/);
  const dry = run('--dry-run');
  assert.equal(dry.status, 0);
  assert.equal(readFileSync(join(setup.dir, 'programs/jgrants.json'), 'utf8'), grantsBefore, '--dry-run は書き出さない');

  const fix = run();
  assert.equal(fix.status, 0, fix.stdout + fix.stderr);
  assert.equal(readFileSync(join(setup.dir, 'programs/jgrants.json'), 'utf8'), grantsBefore.replace(title, '小規模事業者持続化補助金＜一般型 災害支援枠（令和8年熊本地震）＞2次公募【商工会地区】'));
  assert.equal(readFileSync(join(setup.dir, 'rs/detail/000.json'), 'utf8'), detail.replace('活⽤', '活用').replace('国⺠', '国民'), '詰めた書き方のまま');
  assert.equal(readFileSync(join(setup.dir, 'updates/latest.json'), 'utf8'), latestBefore, '部首の字の無いファイルには触らない');
  const again = run('--check');
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(again.stdout, /部首の字を持つ文 0か所（0ファイル）/);

  // ふつうの漢字の分からない字は、作らずに残し、その字を示して終了コード1
  writeFileSync(join(setup.dir, 'rs/detail/001.json'), JSON.stringify({ items: [{ id: '000001', name: '⺀' }] }));
  const odd = run();
  assert.equal(odd.status, 1);
  assert.match(odd.stdout, /部首の字を持つ文 1か所（1ファイル）。ふつうの漢字の分からない字 ⺀（U\+2E80）は、そのまま残します/);
  assert.equal(readFileSync(join(setup.dir, 'rs/detail/001.json'), 'utf8'), JSON.stringify({ items: [{ id: '000001', name: '⺀' }] }));
});

test('実際のデータ：保存したファイル（yukue/data の JSON すべて）に、部首の字（U+2E80〜2EFF・U+2F00〜2FDF）が無い', () => {
  const dir = fileURLToPath(new URL('../../data/', import.meta.url));
  const files = dataJsonFiles(dir);
  assert.ok(files.length > 10, `${files.length}`);
  const spots = files.flatMap(f => radicalSpots(JSON.parse(readFileSync(f, 'utf8'))).map(s => `${relative(dir, f)} ${s.where}`));
  assert.deepEqual(spots, [], 'あれば、yukue/collector で `node src/cli.ts radicals` を実行する');
});

test('CI：収集システムの段は、保存した一覧の当て直しの確かめ（reclassify --check）のあとに、部首の字の確かめ（radicals --check）も走らせる', () => {
  // main の収集は、main にある規則で書く。そのデータを新しい規則のブランチに取り込んだときにも、ここで気づくように
  const ci = parseWorkflow(readFileSync(fileURLToPath(new URL('../../../.github/workflows/yukue-ci.yml', import.meta.url)), 'utf8'));
  const collector = asMap(asMap(ci.jobs, 'jobs').collector, 'jobs.collector');
  assert.equal(asMap(asMap(collector.defaults, 'defaults').run, 'defaults.run')['working-directory'], 'yukue/collector');
  const runs = asList(collector.steps, 'steps').map(s => asMap(s, 'step').run);
  const reclassifyAt = runs.indexOf('node src/cli.ts reclassify --check');
  assert.ok(reclassifyAt >= 0, runs.join('｜'));
  assert.equal(runs[reclassifyAt + 1], 'node src/cli.ts radicals --check', runs.join('｜'));
});
