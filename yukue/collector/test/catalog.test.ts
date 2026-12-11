import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { CatalogFile, CatalogItem, RunReport } from '../../shared/types.ts';
import { buildCatalog, catalogPageUrl, importCatalog, normalizeFormat, readCatalogPage, takeNewer, toCatalogItem, type CatalogOptions } from '../src/datasets/catalog.ts';
import { DATASETS, openEnv, runDataset } from '../src/datasets/record.ts';
import { PoliteClient } from '../src/http.ts';

/**
 * 国のデータの目録（e-Govデータポータル）。
 * fixtures/catalog/packages.json は、更新日の新しい順に並んだ5件（APIの返事から、使う項目を中心に切り出した形）。
 */

delete process.env.GITHUB_STEP_SUMMARY;

const NOW = new Date('2026-11-25T20:00:00Z');
const PACKAGES = JSON.parse(readFileSync(new URL('./fixtures/catalog/packages.json', import.meta.url), 'utf8')) as Record<string, unknown>[];

/**
 * e-Govデータポータルの代わり。start と rows で切り出して返す。fail に入れた start のページは失敗させる。
 * served は、ページを返したあとに呼ばれる（読んでいるあいだの更新を試すため）
 */
function portal(packages = [...PACKAGES]) {
  const calls: string[] = [];
  const fail = new Map<number, number>();
  const short = new Set<number>();
  const hooks: { served?: (start: number) => void } = {};
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /data/user/\n');
    calls.push(String(input));
    const start = Number(url.searchParams.get('start'));
    const rows = Number(url.searchParams.get('rows'));
    assert.equal(url.searchParams.get('sort'), 'metadata_modified desc,name asc');
    if (fail.has(start)) return new Response('error', { status: fail.get(start) });
    const results = packages.slice(start, start + rows - (short.has(start) ? 1 : 0));
    const body = JSON.stringify({ help: 'https://data.e-gov.go.jp/data/api/3/action/help_show?name=package_search', success: true, result: { count: packages.length, results, sort: 'metadata_modified desc' } });
    hooks.served?.(start);
    return new Response(body, { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { calls, fail, short, hooks, packages, fetchImpl };
}

async function run(dir: string, p: ReturnType<typeof portal>, opts: Partial<CatalogOptions> = {}, now = NOW) {
  const logs: string[] = [];
  const env = openEnv(dir, state => new PoliteClient({ userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 1500, timeoutMs: 5000, state, sleep: async () => {}, fetchImpl: p.fetchImpl }), now, m => logs.push(m));
  const o: CatalogOptions = { full: false, dryRun: false, rows: 2, ...opts };
  const code = await runDataset(env, DATASETS.catalog, o.dryRun, () => importCatalog(env, o));
  return { code, log: logs.join('\n') };
}

const tmp = () => mkdtempSync(join(tmpdir(), 'yukue-catalog-'));
const file = (dir: string) => join(dir, 'catalog/datasets.json');
const readCatalog = (dir: string) => JSON.parse(readFileSync(file(dir), 'utf8')) as CatalogFile;
const item = (over: Partial<CatalogItem> & { id: string }): CatalogItem => ({ t: over.id, o: 'org_a', f: [], m: '2026-11-01', n: 1, ...over });

test('目録：ファイルの形式は、全角を半角に、先頭の「.」と空白を落として大文字に。空のものは入れず、重複は最初の順で1つ', () => {
  assert.equal(normalizeFormat(' .csv '), 'CSV');
  assert.equal(normalizeFormat('ＣＳＶ'), 'CSV');
  assert.equal(normalizeFormat('xlsx'), 'XLSX');
  assert.equal(normalizeFormat(' '), '');
  assert.equal(normalizeFormat(null), '');
  assert.equal(normalizeFormat('その他'), 'その他');
  assert.deepEqual(toCatalogItem(PACKAGES[1]), { id: 'ds-d', t: '会議の資料 （第3回）', o: 'org_a', f: ['CSV', 'XLSX'], m: '2026-11-25', n: 3 });
  // 題の部首の字は、ふつうの漢字にする
  assert.equal(toCatalogItem({ ...PACKAGES[1], title: '会議の資料（⽀援）' })?.t, '会議の資料（支援）');
  assert.deepEqual(toCatalogItem(PACKAGES[0])?.f, ['PDF']);
  assert.deepEqual(toCatalogItem(PACKAGES[2])?.f, ['HTML']);
  assert.deepEqual(toCatalogItem(PACKAGES[3])?.f, []);
  assert.equal(toCatalogItem({ title: 'IDのないもの' }), null);
});

test('目録：返事の形が想定とちがえば止める', () => {
  assert.throws(() => readCatalogPage({ success: false, error: { message: 'x' } }), /形が想定とちがいます/);
  assert.throws(() => readCatalogPage('<html></html>'), /形が想定とちがいます/);
  const page = readCatalogPage({ success: true, result: { count: 9, results: PACKAGES.slice(0, 2) } });
  assert.deepEqual([page.count, page.received, page.items.length, [...page.orgs]], [9, 2, 2, [['org_b', 'あおぞら省'], ['org_a', 'みどり庁']]]);
});

test('目録：更新日の新しい順（同じ日は ID の順）、機関はデータセットの多い順', () => {
  const c = buildCatalog([item({ id: 'b', m: '2026-11-02', o: 'org_b' }), item({ id: 'c', m: '2026-11-03' }), item({ id: 'a', m: '2026-11-02' })], new Map([['org_a', 'みどり庁']]), 10, NOW.toISOString());
  assert.deepEqual(c.items.map(i => i.id), ['c', 'a', 'b']);
  assert.deepEqual(c.orgs, [{ id: 'org_a', name: 'みどり庁', count: 2 }, { id: 'org_b', name: 'org_b', count: 1 }]);
  assert.deepEqual([c.total, c.source.url], [10, 'https://data.e-gov.go.jp']);
});

test('目録：--full はページを順にすべて読み、目録を作り直す', async () => {
  const dir = tmp();
  const p = portal();
  const r = await run(dir, p, { full: true });
  assert.equal(r.code, 0, r.log);
  assert.deepEqual(p.calls, [0, 2, 4].map(start => catalogPageUrl(start, 2)));
  const c = readCatalog(dir);
  assert.deepEqual(c.items.map(i => [i.id, i.m]), [['ds-d', '2026-11-25'], ['ds-e', '2026-11-25'], ['ds-c', '2026-11-20'], ['ds-b', '2026-11-18'], ['ds-a', '2026-10-01']]);
  assert.deepEqual(c.orgs, [{ id: 'org_a', name: 'みどり庁', count: 3 }, { id: 'org_b', name: 'あおぞら省', count: 2 }]);
  assert.equal(c.total, 5);
  assert.equal(readFileSync(file(dir), 'utf8'), JSON.stringify(c) + '\n');
  const st = JSON.parse(readFileSync(join(dir, 'runs/datasets.json'), 'utf8')) as RunReport;
  assert.deepEqual(st.sources.map(s => [s.id, s.kind, s.ok, s.fetched, s.added]), [['catalog', 'api', true, 5, 5]]);
  // 一覧のページは通信の記録に残さない
  assert.equal(existsSync(join(dir, 'state/http.json')), false);
});

test('目録：--full で読んでいるあいだに更新されて先頭へ移ったものは、最後に先頭のページを読み直して拾う', async () => {
  const dir = tmp();
  const p = portal();
  // 1ページ目を返したあとで、いちばん古い ds-a が更新されて先頭へ移る（後ろのページが1件ずつずれる）
  p.hooks.served = start => {
    if (start !== 0 || p.packages[0].name === 'ds-a') return;
    const a = p.packages.pop()!;
    p.packages.unshift({ ...a, title: '統計表 その１（改訂）', metadata_modified: '2026-11-26T08:00:00.000000' });
  };
  const r = await run(dir, p, { full: true });
  assert.equal(r.code, 0, r.log);
  assert.deepEqual(p.calls, [0, 2, 4, 0].map(start => catalogPageUrl(start, 2)));
  assert.match(r.log, /先頭のページを読み直しました（1件を追加）/);
  const c = readCatalog(dir);
  assert.deepEqual(c.items.map(i => [i.id, i.m]), [['ds-a', '2026-11-26'], ['ds-d', '2026-11-25'], ['ds-e', '2026-11-25'], ['ds-c', '2026-11-20'], ['ds-b', '2026-11-18']]);
  assert.equal(c.items[0].t, '統計表 その１（改訂）');
});

test('目録：手元に目録がなければ、--full がなくても全件を読む', async () => {
  const dir = tmp();
  const p = portal();
  const r = await run(dir, p);
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /手元に目録がないので、全件を取り込みます。/);
  assert.equal(p.calls.length, 3);
  assert.equal(readCatalog(dir).items.length, 5);
});

test('目録：--full がなければ、手元にある分に届くまで新しいページだけを読んで重ねる（消えたものは残る）', async () => {
  const dir = tmp();
  mkdirSync(join(dir, 'catalog'), { recursive: true });
  const prev = buildCatalog([
    item({ id: 'ds-a', m: '2026-10-01', o: 'org_b' }),
    item({ id: 'ds-b', m: '2026-11-18' }),
    item({ id: 'ds-c', m: '2026-11-20', t: '統計表 その３' }),
    item({ id: 'ds-d', m: '2026-11-20', t: '会議の資料（案）' }),
    item({ id: 'ds-old', m: '2026-09-01', t: 'ポータルから消えたもの' })
  ], new Map([['org_a', 'みどり庁'], ['org_b', 'あおぞら省']]), 5, '2026-11-20T00:00:00.000Z');
  writeFileSync(file(dir), JSON.stringify(prev) + '\n');

  const p = portal();
  const r = await run(dir, p);
  assert.equal(r.code, 0, r.log);
  // 1ページ目：ds-e（新しい）と ds-d（更新された）。2ページ目：ds-c は手元のいちばん新しい日なので読み直し、ds-b で止まる
  assert.deepEqual(p.calls, [catalogPageUrl(0, 2), catalogPageUrl(2, 2)]);
  const c = readCatalog(dir);
  assert.deepEqual(c.items.map(i => i.id), ['ds-d', 'ds-e', 'ds-c', 'ds-b', 'ds-a', 'ds-old']);
  assert.equal(c.items.find(i => i.id === 'ds-d')?.t, '会議の資料 （第3回）');
  assert.deepEqual(c.items.find(i => i.id === 'ds-c'), { id: 'ds-c', t: '統計表 その３', o: 'org_a', f: ['HTML'], m: '2026-11-20', n: 2 });
  assert.equal(c.total, 5);
  // 消えたもの（ds-old）も、--full までは機関の件数に入る
  assert.deepEqual(c.orgs.map(o => [o.id, o.count]), [['org_a', 4], ['org_b', 2]]);
  const st = (JSON.parse(readFileSync(join(dir, 'runs/datasets.json'), 'utf8')) as RunReport).sources[0];
  assert.deepEqual([st.fetched, st.added], [3, 1]);

  // もう一度：同じ日のうちの分を読み直すだけで、中身が同じなら書き直さない
  const again = await run(dir, p, {}, new Date('2026-11-26T20:00:00Z'));
  assert.equal(again.code, 0, again.log);
  assert.match(again.log, /目録は前回から変わっていません/);
  assert.equal(readCatalog(dir).generatedAt, NOW.toISOString());
  assert.equal((JSON.parse(readFileSync(join(dir, 'runs/datasets.json'), 'utf8')) as RunReport).sources[0].checkedAt, '2026-11-26T20:00:00.000Z');

  // --full なら、消えたものが外れる
  const full = await run(dir, p, { full: true });
  assert.equal(full.code, 0, full.log);
  assert.deepEqual(readCatalog(dir).items.map(i => i.id), ['ds-d', 'ds-e', 'ds-c', 'ds-b', 'ds-a']);
});

test('目録：同じ日のうちにもう一度更新されたものは、手元にあっても読み直す', () => {
  const held = new Map([['x', item({ id: 'x', m: '2026-11-25' })], ['y', item({ id: 'y', m: '2026-11-24' })], ['z', item({ id: 'z', m: '2026-11-20' })]]);
  const page = [item({ id: 'w', m: '2026-11-25' }), item({ id: 'x', m: '2026-11-25', t: '題を直した' }), item({ id: 'y', m: '2026-11-24' }), item({ id: 'z', m: '2026-11-20' })];
  const r = takeNewer(held, '2026-11-25', page);
  assert.deepEqual([r.take.map(i => i.id), r.reached], [['w', 'x'], true]);
  assert.deepEqual(takeNewer(held, '2026-11-25', page.slice(0, 2)).reached, false);
});

test('目録：--full でページが1つでも失敗したら、何も書かずに止める', async () => {
  const dir = tmp();
  const p = portal();
  assert.equal((await run(dir, p, { full: true })).code, 0);
  const before = readFileSync(file(dir), 'utf8');

  p.fail.set(2, 500);
  const r = await run(dir, p, { full: true });
  assert.equal(r.code, 1);
  assert.equal(readFileSync(file(dir), 'utf8'), before);
  const st = (JSON.parse(readFileSync(join(dir, 'runs/datasets.json'), 'utf8')) as RunReport).sources[0];
  assert.deepEqual([st.ok, st.failures], [false, 1]);
  assert.match(st.error ?? '', /HTTP 500/);

  // 件数が足りないページ（途中が欠けた返事）も、失敗として止める
  p.fail.clear();
  p.short.add(2);
  const s = await run(dir, p, { full: true });
  assert.equal(s.code, 1);
  assert.match(s.log, /3件目からのページに、2件あるはずが1件しかありません/);
  assert.equal(readFileSync(file(dir), 'utf8'), before);

  // --full でなくても、ページが失敗したら書かない
  p.short.clear();
  p.fail.set(0, 404);
  assert.equal((await run(dir, p)).code, 1);
  assert.equal(readFileSync(file(dir), 'utf8'), before);
});

test('目録：--full で読めた件数が手元の半分に届かなければ、書き出さない', async () => {
  const dir = tmp();
  mkdirSync(join(dir, 'catalog'), { recursive: true });
  const many = Array.from({ length: 12 }, (_, i) => item({ id: `old-${String(i).padStart(2, '0')}` }));
  writeFileSync(file(dir), JSON.stringify(buildCatalog(many, new Map(), 12, '2026-11-01T00:00:00.000Z')) + '\n');
  const before = readFileSync(file(dir), 'utf8');
  const r = await run(dir, portal(), { full: true });
  assert.equal(r.code, 1);
  assert.match(r.log, /読み取れたのが5件で、手元の12件の半分に届きません/);
  assert.equal(readFileSync(file(dir), 'utf8'), before);
});

test('目録：--dry-run は読んで結果を表示するが、何も書かない', async () => {
  const dir = tmp();
  const r = await run(dir, portal(), { full: true, dryRun: true });
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /全件を読み直しました：5件/);
  assert.equal(existsSync(join(dir, 'catalog')), false);
  assert.equal(existsSync(join(dir, 'runs')), false);
});
