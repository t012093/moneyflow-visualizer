import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { RunReport, SourceStatus } from '../../shared/types.ts';
import { DATASETS, NotServed, openEnv, recordRun, runDataset } from '../src/datasets/record.ts';
import { PoliteClient } from '../src/http.ts';

/** まとまったデータの取り込みに共通の部分：実行の記録（runs/datasets.json）と、失敗したときに何も書きかえないこと */

delete process.env.GITHUB_STEP_SUMMARY;

const T1 = new Date('2026-11-23T20:41:00Z');
const T2 = new Date('2026-11-30T20:41:00Z');
const T3 = new Date('2026-12-07T20:41:00Z');
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), 'yukue-datasets-'));
const report = (dir: string) => JSON.parse(readFileSync(join(dir, 'runs/datasets.json'), 'utf8')) as RunReport;

function status(id: 'rs' | 'catalog', over: Partial<SourceStatus> = {}): SourceStatus {
  const d = DATASETS[id];
  return { id: d.id, name: d.name, kind: d.kind, url: d.url, ok: true, fetched: 10, added: 1, ms: 5, checkedAt: T1.toISOString(), ...over };
}

test('実行の記録：片方だけ実行しても、もう片方の前回の記録は残る。並びは rs、catalog の順', () => {
  const dir = tmp();
  recordRun(dir, status('catalog', { fetched: 18825, added: 18825 }), T1);
  recordRun(dir, status('rs', { fetched: 5826, added: 5826 }), T2);
  const r = report(dir);
  assert.deepEqual(r.sources.map(s => [s.id, s.kind, s.fetched, s.lastOk]), [['rs', 'file', 5826, T2.toISOString()], ['catalog', 'api', 18825, T1.toISOString()]]);
  assert.equal(r.startedAt, T2.toISOString());
  assert.deepEqual(r.totals, { fetched: 5826 + 18825, added: 5826 + 18825, items: 0 });
});

test('実行の記録：続けて失敗した回数を数え、最後に成功した日時は残し、成功で0に戻す', () => {
  const dir = tmp();
  recordRun(dir, status('catalog'), T1);
  recordRun(dir, status('catalog', { ok: false, fetched: 0, added: 0, error: 'HTTP 503' }), T2);
  recordRun(dir, status('catalog', { ok: false, fetched: 0, added: 0, error: 'HTTP 503' }), T3);
  let catalog = report(dir).sources[0];
  assert.deepEqual([catalog.ok, catalog.failures, catalog.lastOk, catalog.error], [false, 2, T1.toISOString(), 'HTTP 503']);
  recordRun(dir, status('catalog', { unchanged: true, fetched: 0, added: 0 }), T3);
  catalog = report(dir).sources[0];
  assert.deepEqual([catalog.ok, catalog.failures, catalog.lastOk, catalog.unchanged], [true, 0, T3.toISOString(), true]);
});

test('実行の記録：手で取り込むデータ（行政事業レビュー）は、印を付け、失敗は記録しない（失敗が週ごとにふえたり、取り込む人への指示が公開の記録に入ったりしない）', () => {
  const dir = tmp();
  assert.equal(DATASETS.rs.refresh, 'manual');
  assert.equal('refresh' in DATASETS.catalog, false);
  recordRun(dir, status('rs'), T1);
  const before = readFileSync(join(dir, 'runs/datasets.json'), 'utf8');
  assert.equal(recordRun(dir, status('rs', { ok: false, fetched: 0, added: 0, error: '受け取れませんでした。ブラウザーで保存した ZIP から取り込めます（rs --from）。' }), T2), null);
  assert.equal(readFileSync(join(dir, 'runs/datasets.json'), 'utf8'), before);
  const rs = report(dir).sources[0];
  assert.deepEqual([rs.ok, rs.failures, rs.lastOk, rs.refresh, rs.error], [true, 0, T1.toISOString(), 'manual', undefined]);
});

test('実行の記録：成功したら、手元にある件数（事業・支出先の法人・データセット）を数えて残し、失敗した回は前の数のまま', () => {
  const dir = tmp();
  mkdirSync(join(dir, 'rs'), { recursive: true });
  mkdirSync(join(dir, 'catalog'), { recursive: true });
  writeFileSync(join(dir, 'rs/index.json'), JSON.stringify({ projects: [{}, {}, {}] }));
  writeFileSync(join(dir, 'rs/payees.json'), JSON.stringify({ items: [{}, {}] }));
  writeFileSync(join(dir, 'catalog/datasets.json'), JSON.stringify({ items: [{}, {}, {}, {}] }));
  recordRun(dir, status('rs'), T1);
  recordRun(dir, status('catalog'), T1);
  assert.deepEqual(report(dir).sources.map(s => [s.id, s.held]), [['rs', { projects: 3, payees: 2 }], ['catalog', { datasets: 4 }]]);
  // 目録の取り込みに失敗：ファイルはそのままなので、数も前のまま
  writeFileSync(join(dir, 'catalog/datasets.json'), JSON.stringify({ items: [] }));
  recordRun(dir, status('catalog', { ok: false, fetched: 0, added: 0, error: 'HTTP 503' }), T2);
  assert.deepEqual(report(dir).sources[1].held, { datasets: 4 });
  // ファイルがなければ、数の欄は付けない
  const none = tmp();
  recordRun(none, status('catalog'), T1);
  assert.equal('held' in report(none).sources[0], false);
});

test('recount：手元のファイルから、実行の記録の件数と、手で取り込むデータの印を付け直す。取り込みの結果には触らない', () => {
  const dir = tmp();
  mkdirSync(join(dir, 'runs'), { recursive: true });
  mkdirSync(join(dir, 'rs'), { recursive: true });
  // 件数と印を持たない、前の形の記録
  const old: RunReport = { startedAt: T1.toISOString(), finishedAt: T1.toISOString(), sources: [status('rs', { failures: 0, lastOk: T1.toISOString() }), status('catalog', { ok: false, error: 'HTTP 503', failures: 1 })], totals: { fetched: 20, added: 2, items: 0 } };
  writeFileSync(join(dir, 'runs/datasets.json'), JSON.stringify(old));
  writeFileSync(join(dir, 'rs/index.json'), JSON.stringify({ projects: [{}, {}] }));
  writeFileSync(join(dir, 'rs/payees.json'), JSON.stringify({ items: [{}] }));
  const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir } });
  const dry = cli('recount', '--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /件数なし {2}→ {2}手で取り込む ／ 事業 2件・支出先の法人 1件/);
  assert.deepEqual(report(dir), old);
  assert.equal(cli('recount').status, 0);
  const r = report(dir);
  assert.deepEqual(r.sources.map(s => [s.id, s.refresh ?? null, s.held ?? null]), [['rs', 'manual', { projects: 2, payees: 1 }], ['catalog', null, null]]);
  assert.deepEqual(r.sources.map(({ refresh: _r, held: _h, ...rest }) => rest), old.sources, '取り込みの結果はそのまま');
  assert.deepEqual([r.startedAt, r.totals], [old.startedAt, { ...old.totals, items: 2 }]);
  assert.match(cli('recount').stdout, /変わるものはありません/);
  assert.equal(spawnSync(process.execPath, [CLI, 'recount'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: tmp() } }).status, 1, '記録がなければ失敗');
});

test('実行の記録：壊れた記録ファイルは、なかったものとして作り直す', () => {
  const dir = tmp();
  mkdirSync(join(dir, 'runs'), { recursive: true });
  writeFileSync(join(dir, 'runs/datasets.json'), '{"sources": "こわれている"');
  recordRun(dir, status('catalog'), T1);
  assert.deepEqual(report(dir).sources.map(s => s.id), ['catalog']);
});

/** URL ごとに決まった本文を返すにせの相手で、取り込みの外側（runDataset）を試す */
function envFor(dir: string, now = T1) {
  const logs: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/robots.txt')) return new Response('');
    return new Response(`本文 ${url}`, { headers: { etag: `"${url.length}"` } });
  }) as typeof fetch;
  const env = openEnv(dir, state => new PoliteClient({ userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 1500, timeoutMs: 5000, state, sleep: async () => {}, fetchImpl }), now, m => logs.push(m));
  return { env, logs };
}

test('取り込みの外側：成功したら、keep に入れたURLの通信の記録だけを、保存の直前に読み直したものへ重ねる', async () => {
  const dir = tmp();
  const { env } = envFor(dir);
  // 取り込みのあいだに、毎日の収集が別のURLの記録を書いた
  mkdirSync(join(dir, 'state'), { recursive: true });
  writeFileSync(join(dir, 'state/http.json'), JSON.stringify({ 'https://www.mof.go.jp/news.rss': { etag: '"mof"' } }));
  const code = await runDataset(env, DATASETS.rs, false, async () => {
    await env.http.get('https://rssystem.go.jp/files/2026/rs/a.zip');
    await env.http.get('https://rssystem.go.jp/api/projects/?page=1');
    return { fetched: 3, added: 1, keep: ['https://rssystem.go.jp/files/2026/rs/a.zip'] };
  });
  assert.equal(code, 0);
  const state = JSON.parse(readFileSync(join(dir, 'state/http.json'), 'utf8')) as Record<string, { etag?: string }>;
  assert.deepEqual(Object.keys(state), ['https://rssystem.go.jp/files/2026/rs/a.zip', 'https://www.mof.go.jp/news.rss']);
  assert.equal(state['https://www.mof.go.jp/news.rss'].etag, '"mof"');
  assert.deepEqual(report(dir).sources.map(s => [s.id, s.ok, s.fetched, s.added]), [['rs', true, 3, 1]]);
});

test('取り込みの外側：失敗したら、データにも通信の記録にも触らず、失敗だけを記録して終了コード1', async () => {
  const dir = tmp();
  mkdirSync(join(dir, 'state'), { recursive: true });
  writeFileSync(join(dir, 'state/http.json'), '{}\n');
  recordRun(dir, status('rs', { fetched: 7 }), T1);
  const { env, logs } = envFor(dir, T2);
  const code = await runDataset(env, DATASETS.catalog, false, async () => {
    await env.http.get('https://data.e-gov.go.jp/data/api/3/action/package_search?rows=1000&start=0');
    throw new Error('1,001件目からのページが JSON として読めません');
  });
  assert.equal(code, 1);
  assert.equal(readFileSync(join(dir, 'state/http.json'), 'utf8'), '{}\n');
  assert.equal(existsSync(join(dir, 'catalog')), false);
  const r = report(dir);
  assert.deepEqual(r.sources.map(s => [s.id, s.ok, s.error ?? null, s.failures]), [['rs', true, null, 0], ['catalog', false, '1,001件目からのページが JSON として読めません', 1]]);
  assert.match(logs.join('\n'), /× e-Govデータポータル.*: 1,001件目からのページが JSON として読めません/);

  // 手で取り込むデータ（行政事業レビュー）の失敗は、知らせるだけで、記録は前回のまま
  const record = readFileSync(join(dir, 'runs/datasets.json'), 'utf8');
  const rs = await runDataset(env, DATASETS.rs, false, async () => {
    await env.http.get('https://rssystem.go.jp/files/2026/rs/a.zip');
    throw new Error('5-1 支出先_支出情報 に行がありません。');
  });
  assert.equal(rs, 1);
  assert.equal(readFileSync(join(dir, 'state/http.json'), 'utf8'), '{}\n');
  assert.equal(existsSync(join(dir, 'rs')), false);
  assert.equal(readFileSync(join(dir, 'runs/datasets.json'), 'utf8'), record);
  assert.match(logs.join('\n'), /× 行政事業レビュー.*: 5-1 支出先_支出情報 に行がありません。/);
  assert.match(logs.join('\n'), /手で取り込むデータなので、失敗は実行の記録（runs\/datasets\.json）に残しません/);
});

test('取り込みの外側：ファイルを渡してもらえなかったとき（NotServed）は、終了コード3で、実行のまとめに出す。手で取り込むデータなので記録はしない。GitHub の注意の行は出さない（ワークフローが出す）', async () => {
  const dir = tmp();
  const summary = join(dir, 'summary.md');
  const printed: string[] = [];
  const log = console.log;
  process.env.GITHUB_STEP_SUMMARY = summary;
  console.log = (...a: unknown[]) => { printed.push(a.join(' ')); };
  let code: number;
  try {
    const { env } = envFor(dir, T2);
    code = await runDataset(env, DATASETS.rs, false, async () => { throw new NotServed('2026年度の CSV を受け取れませんでした。'); });
  } finally {
    console.log = log;
    delete process.env.GITHUB_STEP_SUMMARY;
  }
  assert.equal(code, 3);
  assert.equal(existsSync(join(dir, 'runs')), false);
  assert.match(readFileSync(summary, 'utf8'), /× 2026年度の CSV を受け取れませんでした。/);
  assert.equal(printed.filter(l => l.startsWith('::warning')).length, 0);
});

test('取り込みの外側：--dry-run では、実行の記録も通信の記録も書かない', async () => {
  const dir = tmp();
  const { env, logs } = envFor(dir);
  const code = await runDataset(env, DATASETS.catalog, true, async () => {
    await env.http.get('https://data.e-gov.go.jp/data/api/3/action/package_search?rows=1000&start=0');
    return { fetched: 1, added: 0, keep: ['https://data.e-gov.go.jp/data/api/3/action/package_search?rows=1000&start=0'] };
  });
  assert.equal(code, 0);
  assert.equal(existsSync(join(dir, 'runs')), false);
  assert.equal(existsSync(join(dir, 'state')), false);
  assert.match(logs.join('\n'), /--dry-run のため、書き出していません。/);
});

test('コマンド：指定のまちがいは、通信をせずに終了コード2で知らせる。ヘルプに2つのコマンドが出る', () => {
  const dir = tmp();
  const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir } });
  const year = cli('rs', '--year', '26');
  assert.equal(year.status, 2);
  assert.match(year.stderr, /--year は西暦の4桁で指定してください/);
  const extra = cli('catalog', 'all');
  assert.equal(extra.status, 2);
  assert.match(extra.stderr, /catalog に余分な指定があります: all/);
  const asOf = cli('rs', '--as-of', '2026-11-27');
  assert.equal(asOf.status, 2);
  assert.match(asOf.stderr, /--as-of は --from といっしょに使います/);
  const badDate = cli('rs', '--from', dir, '--as-of', '2026-02-30');
  assert.equal(badDate.status, 2);
  assert.match(badDate.stderr, /--as-of は YYYY-MM-DD の形の日付で指定してください/);
  const notRs = cli('catalog', '--from', dir);
  assert.equal(notRs.status, 2);
  assert.match(notRs.stderr, /--from と --as-of は rs だけの指定です/);
  const help = cli('--help');
  assert.match(help.stdout, /\n\n  node src\/cli\.ts rs \[--year 年度\] \[--force\] \[--from フォルダー \[--as-of 日付\]\] \[--dry-run\]\n/);
  assert.match(help.stdout, /\n        --from {5}.*\n        --as-of {4}/);
  // catalog の説明のあとにも、ほかのコマンドと同じく空の行が1つ入る
  assert.match(help.stdout, /node src\/cli\.ts catalog \[--full\] \[--dry-run\]\n(?:.+\n)+?        --dry-run  書き出さずに、結果だけ表示する\n\n  node src\/cli\.ts /);
  assert.equal(existsSync(join(dir, 'runs')), false);
});
