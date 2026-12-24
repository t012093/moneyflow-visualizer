import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import type { RsDetailFile, RsIndexFile, RsPayeesFile, RunReport } from '../../shared/types.ts';
import { parseCsvTable } from '../src/datasets/csv.ts';
import { DATASETS, openEnv, runDataset } from '../src/datasets/record.ts';
import { findZips, heldSheets, importRs, importRsFrom, type RsFromOptions, type RsOptions } from '../src/datasets/rs-import.ts';
import { addSheets, buildRs, clip, compareText, isCorporateNumber, num, projectId, rate, RS_FILES, rsSheetListUrl, rsZipUrl, type RsOutput } from '../src/datasets/rs.ts';
import { zipCsvTimes } from '../src/datasets/zip.ts';
import { PoliteClient } from '../src/http.ts';

/**
 * 行政事業レビューの取り込み。
 * fixtures/rs の CSV は、確かめたい場合（主要経費だけちがう行、会計をまたぐ事業、支出先の段階、11件以上の支出先など）を入れた小さな CSV。
 * fixtures/rs/expected.json は、同じ CSV を最初に Python で書いた版に通した出力をそのまま保存したもの。
 */

// 実行のまとめを GitHub Actions の画面に書かないように（テストの中の失敗は、本物の失敗ではない）
delete process.env.GITHUB_STEP_SUMMARY;

const NOW = new Date('2026-11-24T16:00:00Z'); // 日本時間 11月25日 1時
const fixture = (name: string) => readFileSync(new URL(`./fixtures/rs/${name}`, import.meta.url), 'utf8');
const expected = JSON.parse(fixture('expected.json')) as { index: RsIndexFile; details: RsDetailFile[]; payees: RsPayeesFile };
const SHEETS = new Map([['000012', '00000000-0000-4000-8000-000000000012'], ['000003', '00000000-0000-4000-8000-000000000003'], ['000007', '00000000-0000-4000-8000-000000000007']]);

function build(sheets: ReadonlyMap<string, string> = SHEETS, payments = fixture('5-1.csv')): RsOutput {
  return buildRs({
    year: 2026,
    projects: parseCsvTable(fixture('1-2.csv')),
    budgets: parseCsvTable(fixture('2-1.csv')),
    payments: parseCsvTable(payments),
    links: parseCsvTable(fixture('5-2.csv')),
    sheets,
    generatedAt: '2026-11-25T00:00:00.000Z',
    asOf: '2026-10-24'
  });
}

/* ---------- 小さな道具 ---------- */

test('法人番号：13桁で検査用の数字が合うものだけ。番号のない相手に入れる 9999999999999 などは外す', () => {
  assert.equal(isCorporateNumber('4101000000001'), true);
  assert.equal(isCorporateNumber('6202000000004'), true);
  assert.equal(isCorporateNumber('5101000000001'), false); // 検査用の数字がちがう
  assert.equal(isCorporateNumber('9999999999999'), false);
  assert.equal(isCorporateNumber('0000000000000'), false);
  assert.equal(isCorporateNumber('410100000001'), false);
  assert.equal(isCorporateNumber('４101000000001'), false);
  assert.equal(isCorporateNumber(''), false);
});

test('数：カンマを除いて整数に丸める。ちょうど半分は偶数の側へ（最初に Python で書いた版と同じ）', () => {
  assert.equal(num('1,100'), 1100);
  assert.equal(num(' 2.5 '), 2);
  assert.equal(num('3.5'), 4);
  assert.equal(num('4000.5'), 4000);
  assert.equal(num('-2.5'), -2);
  assert.equal(num('1e3'), 1000);
  assert.equal(num(''), null);
  assert.equal(num('－'), null);
  assert.equal(num(undefined), null);
  // 執行率は小数第1位まで。85.25 は 85.2（JavaScript の toFixed では 85.3 になる）
  assert.equal(rate('85.25'), 85.2);
  assert.equal(rate('85.75'), 85.8);
  assert.equal(rate('48.741372310190826'), 48.7);
  assert.equal(rate('88.94'), 88.9);
  assert.equal(rate(''), null);
});

test('文の切り詰め：空白と空の行を詰め、文字（符号位置）で数えて切り、末尾に「…」', () => {
  assert.equal(clip('  １．研修\r\n\n\n２．　　セミナー\t \n'), '１．研修\n２． セミナー');
  assert.equal(clip('あいうえおかきくけこ', 5), 'あいうえ…');
  assert.equal(clip('あいう えおか', 5), 'あいう…'); // 切った端の空白は落とす
  assert.equal(clip('𠮷野家の𠮷', 5), '𠮷野家の𠮷'); // 𠮷 は1文字
  assert.equal(clip('𠮷𠮷𠮷𠮷𠮷𠮷', 5), '𠮷𠮷𠮷𠮷…');
  assert.equal(clip(undefined), '');
});

test('予算事業IDは6桁にそろえ、文字列は符号位置の順に比べる', () => {
  assert.equal(projectId(' 12 '), '000012');
  assert.equal(projectId('123456'), '123456');
  assert.ok(compareText('エネルギー対策特別会計', '一般会計') < 0);
  assert.ok(compareText('～', '𠮷') < 0); // UTF-16 の単位で比べると逆になる
});

/* ---------- 組み立て ---------- */

test('組み立て：テスト用の CSV から、最初に Python で書いた版と同じものを作る', () => {
  const out = build();
  assert.deepEqual(out.index, expected.index);
  assert.deepEqual(out.details, expected.details);
  assert.deepEqual(out.payees, expected.payees);
});

test('組み立て：主要経費だけちがう行は1つの事業にまとめ、先頭の区分で数える', () => {
  const { index, details } = build();
  const p12 = details[0].items.find(p => p.id === '000012')!;
  assert.deepEqual(p12.cats, ['社会保障関係費', '文教及び科学振興費']);
  assert.equal(p12.name, '研修の事業');
  assert.deepEqual(p12.methods, ['直接実施', '補助']);
  assert.equal(index.projects.filter(p => p.id === '000012').length, 1);
  assert.equal(index.categories.find(c => c.name === '文教及び科学振興費'), undefined);
  // 主要経費が空の事業は「その他」
  assert.deepEqual(index.projects.find(p => p.id === '000007')?.c, 'その他');
});

test('組み立て：府省庁は建制順、事業は府省庁の順のあと予算事業IDの順', () => {
  const { index } = build();
  assert.deepEqual(index.ministries.map(m => [m.id, m.name]), [['m01', 'みどり庁'], ['m02', 'あおぞら省']]);
  assert.deepEqual(index.projects.map(p => p.id), ['000012', '000045', '000003', '000007']);
  assert.equal(index.shardSize, 100);
});

test('組み立て：「合計」の列はくり返しなので足さず、一般会計と特別会計は会計ごとの当初予算を足す', () => {
  const { index, details } = build();
  const lite = index.projects.find(p => p.id === '000007')!;
  assert.deepEqual([lite.b, lite.g, lite.e, lite.r, lite.q], [3000, 2000, 2610, 90, 3200]);
  const m02 = index.ministries.find(m => m.id === 'm02')!;
  assert.deepEqual([m02.projects, m02.general, m02.special, m02.exec], [2, 7000, 1000, 6610]);
  assert.deepEqual(index.totals, { projects: 4, general: 8200, special: 1000, exec: 7718 });
  const p7 = details[0].items.find(p => p.id === '000007')!;
  assert.deepEqual(p7.accounts, ['エネルギー対策特別会計', '一般会計']);
});

test('組み立て：予算は年度ごと。今年度の当初予算、前年度の執行額と執行率、翌年度の要求額', () => {
  const { index, details } = build();
  const p12 = details[0].items.find(p => p.id === '000012')!;
  assert.deepEqual(p12.years, [
    [2024, 1000, 0, 0, 0, 1000, 900, 90, 1100],
    [2025, 1100, 200, 0, 0, 1300, 1108, 85.2, 1200],
    [2026, 1200, 0, 0, 0, 1200, null, null, 1500]
  ]);
  assert.deepEqual(index.projects[0], { id: '000012', n: '研修の事業', m: 'm01', c: '社会保障関係費', b: 1200, g: 1200, e: 1108, r: 85.2, q: 1500 });
  // 予算の行がない事業
  assert.deepEqual(index.projects[1], { id: '000045', n: '新しい事業', m: 'm01', c: '社会保障関係費', b: 0, g: 0, e: null, r: null, q: null });
});

test('組み立て：支出先は（まとまり、法人番号または名前）でまとめ、支出額の大きい順', () => {
  const { details } = build();
  const p12 = details[0].items.find(p => p.id === '000012')!;
  assert.deepEqual(p12.payees.map(p => [p.name, p.corp, p.amount, p.n, p.direct]), [
    ['かもめ株式会社', '4101000000001', 500, 2, true],
    ['つばめ協会', '3101000000002', 400, 0, false], // 2段目のまとまり（府省庁から直接ではない）
    ['ひばり商店', null, 120, 1, true], // 法人番号なし
    ['個人（10名）', null, 80, 1, true] // 9999999999999 は法人番号として扱わない
  ]);
  // 契約が2つある支出先は、金額の大きいほうの概要と方式を残す
  assert.deepEqual([p12.payees[0].what, p12.payees[0].method], ['会場の設営', '一般競争契約（最低価格）']);
  // 契約の概要がない支出先
  assert.deepEqual([p12.payees[1].what, p12.payees[1].method], [null, null]);
  assert.equal(p12.payeeCount, 4);
  // 支出先ごとの合計がないときは、契約の金額を足す。検査用の数字が合わない番号は外す
  const p7 = details[0].items.find(p => p.id === '000007')!;
  assert.deepEqual(p7.payees.map(p => [p.name, p.corp, p.amount, p.n, p.what, p.direct]), [['うみねこ組合', null, 1000, 2, '機器の更新（その１）', false]]);
});

test('組み立て：1つのまとまりの中で、同じ法人番号に別の名前が書かれていれば、名前ごとに分け、金額も名前ごとに残す', () => {
  // 1つの府省の中の局や、自治体の番号の書きまちがいなど。まとめると、2つ目からの名前と金額が消える
  const row = (name: string, corp: string, total: number, what: string) => `12,A,研修の実施,3,研修の会場と運営,900,${name},${corp},${total},${what},${total},その他`;
  const { details, payees } = build(SHEETS, fixture('5-1.csv').trimEnd() + '\n' + [row('みなと地方局', '2101000000003', 700, '運営'), row('かもめ地方局', '2101000000003', 650, '運営'), row('みなと　地方局', '2101000000003', 700, '点検'), ''].join('\n'));
  const p12 = details[0].items.find(p => p.id === '000012')!;
  assert.deepEqual(p12.payees.filter(p => p.corp === '2101000000003').map(p => [p.name, p.amount, p.n]), [
    ['みなと地方局', 700, 2], // 空白や、全角・半角だけのちがいは、同じ名前
    ['かもめ地方局', 650, 1]
  ]);
  assert.equal(p12.payeeCount, 6);
  const c = payees.items.find(x => x.id === '2101000000003')!;
  // 事業は、その法人への記載をすべて足した額の順（1つの記載では 000003 の1200が大きいが、足すと 000012 の1350）
  assert.deepEqual([c.a, c.k, c.p], [1200 + 700 + 650, 3, ['000012', '000003']]);
});

test('組み立て：上位10の支出先は、法人番号ごとに数える（1つの番号にたくさんの名前があっても、ほかの支出先を押し出さない）', () => {
  const row = (name: string, total: number) => `3,A,補修の実施,12,点検と補修,7900,${name},2101000000003,${total},業務,${total},その他`;
  const { details } = build(SHEETS, fixture('5-1.csv').trimEnd() + '\n' + [row('北の局', 1150), row('南の局', 1150), row('東の局', 10), ''].join('\n'));
  const was = expected.details[0].items.find(p => p.id === '000003')!;
  const p3 = details[0].items.find(p => p.id === '000003')!;
  assert.deepEqual(p3.payees.map(p => p.name), ['支出先01', '北の局', '南の局', ...was.payees.slice(1).map(p => p.name), '東の局']);
  assert.equal(p3.payeeCount, was.payeeCount + 3);
});

test('組み立て：支出先は上位10件だけ残し、法人の索引には11件目より下も入れる', () => {
  const { details, payees } = build();
  const p3 = details[0].items.find(p => p.id === '000003')!;
  assert.equal(p3.payees.length, 10);
  assert.equal(p3.payeeCount, 12);
  // 同じ金額は名前の順
  assert.deepEqual(p3.payees.slice(-1).map(p => [p.name, p.amount]), [['支出先10', 300]]);
  assert.deepEqual(payees.items.map(c => [c.id, c.n, c.a, c.k, c.p]), [
    ['4101000000001', 'かもめ株式会社', 1500, 2, ['000003', '000012']],
    ['2101000000003', '支出先01', 1200, 1, ['000003']],
    ['3101000000002', 'つばめ協会', 400, 1, ['000012']],
    ['6202000000004', '支出先12', 100, 1, ['000003']]
  ]);
});

test('組み立て：長い文は切り詰める（目的200字、概要300字、役割80字、契約の概要60字）', () => {
  const { details } = build();
  const items = details[0].items;
  const p3 = items.find(p => p.id === '000003')!;
  assert.equal(Array.from(p3.purpose).length, 200);
  assert.ok(p3.purpose.endsWith('…'));
  assert.equal(Array.from(p3.overview).length, 300);
  assert.ok(p3.overview.startsWith('１．点検\n２．補修 を進める\n'));
  assert.ok(!/\n\n|　/.test(p3.overview));
  assert.equal(Array.from(p3.payees[1].what!).length, 60);
  assert.ok(p3.payees[1].what!.endsWith('…'));
  const role = items.find(p => p.id === '000012')!.payees[1].role!;
  assert.equal(Array.from(role).length, 80);
});

test('組み立て：CSV の部首の字（「⽤」「⾷」）は、ふつうの漢字にしてから組み立てる', () => {
  const swap = (csv: string, from: string, to: string) => {
    assert.ok(csv.includes(from), from);
    return csv.replaceAll(from, to);
  };
  const { details, index } = buildRs({
    year: 2026,
    projects: parseCsvTable(swap(swap(fixture('1-2.csv'), ' 研修の事業 ', ' 研修の活⽤事業 '), 'みどり庁', 'みどり⾷品庁')),
    budgets: parseCsvTable(fixture('2-1.csv')),
    payments: parseCsvTable(swap(swap(fixture('5-1.csv'), 'ひばり商店', 'ひばり⾷品'), '会場の設営', '会場の⽤意')),
    links: parseCsvTable(fixture('5-2.csv')),
    sheets: SHEETS,
    generatedAt: '2026-11-25T00:00:00.000Z',
    asOf: '2026-10-24'
  });
  const p12 = details[0].items.find(p => p.id === '000012')!;
  assert.equal(p12.name, '研修の活用事業');
  assert.equal(p12.ministry, 'みどり食品庁');
  assert.deepEqual(p12.payees.map(p => p.name).filter(n => n.startsWith('ひばり')), ['ひばり食品']);
  assert.equal(p12.payees[0].what, '会場の用意');
  assert.equal(index.projects.find(p => p.id === '000012')?.n, '研修の活用事業');
  assert.ok(index.ministries.some(m => m.name === 'みどり食品庁'));
  assert.doesNotMatch(JSON.stringify({ details, index }), /[\u2E80-\u2EFF\u2F00-\u2FDF]/u);
});

test('組み立て：シートのIDが分からない事業は、シートへのリンクなし', () => {
  const { details } = build();
  assert.deepEqual(details[0].items.map(p => [p.id, p.sheet]), [
    ['000012', 'https://rssystem.go.jp/project/00000000-0000-4000-8000-000000000012'],
    ['000045', null],
    ['000003', 'https://rssystem.go.jp/project/00000000-0000-4000-8000-000000000003'],
    ['000007', 'https://rssystem.go.jp/project/00000000-0000-4000-8000-000000000007']
  ]);
});

test('組み立て：必要な列がない CSV は、まちがった数字を作らずに止める', () => {
  assert.throws(() => buildRs({
    year: 2026,
    projects: parseCsvTable('予算事業ID,事業名\n1,a\n'),
    budgets: parseCsvTable(fixture('2-1.csv')),
    payments: parseCsvTable(fixture('5-1.csv')),
    links: parseCsvTable(fixture('5-2.csv')),
    sheets: SHEETS,
    generatedAt: '',
    asOf: null
  }), /1-2 基本情報_事業概要等 に、必要な列がありません: 府省庁の建制順、府省庁/);
});

test('シートの一覧：6桁の予算事業IDと、IDの形をしたものだけを拾う', () => {
  const sheets = new Map<string, string>();
  assert.deepEqual(addSheets(sheets, JSON.parse(fixture('sheets-1.json'))), { count: 4, results: 4 });
  assert.deepEqual([...sheets.keys()], ['000012', '000003', '000007']);
  assert.throws(() => addSheets(sheets, { detail: 'not found' }), /形が想定とちがいます/);
  assert.equal(rsSheetListUrl(2026, 2), 'https://rssystem.go.jp/api/projects/?sheet_type=RS&page=2&page_size=1000&fiscal_year=2026');
  assert.equal(rsZipUrl(2026, RS_FILES[1]), 'https://rssystem.go.jp/files/2026/rs/2-1_RS_2026_%E4%BA%88%E7%AE%97%E3%83%BB%E5%9F%B7%E8%A1%8C_%E3%82%B5%E3%83%9E%E3%83%AA.zip');
});

/* ---------- 取り込み（にせの見える化サイトに向けて） ---------- */

interface Served { body?: Uint8Array<ArrayBuffer> | string; etag?: string; lastModified?: string; status?: number }

/**
 * 見える化サイトの代わり。ETag が合えば 304 を返す。
 * shell のときは、置いていないファイルに 200 でサイトの画面（index.html）を返す（ファイルを渡してもらえないときの様子）
 */
function site(shell = false) {
  const files = new Map<string, Served>();
  /** 置いてあっても、サイトの画面を返すURL */
  const shellFor = new Set<string>();
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, headers });
    const f = files.get(url);
    if (shellFor.has(url) || (!f && shell)) return new Response('<!doctype html><html lang="ja"><head><title>行政事業レビュー見える化サイト</title></head><body><div id="root"></div></body></html>', { headers: { 'content-type': 'text/html' } });
    if (!f) return new Response('not found', { status: 404 });
    if (f.status) return new Response('error', { status: f.status });
    if (f.etag && headers['if-none-match'] === f.etag) return new Response(null, { status: 304 });
    const h: Record<string, string> = {};
    if (f.etag) h.etag = f.etag;
    if (f.lastModified) h['last-modified'] = f.lastModified;
    return new Response(f.body ?? '', { headers: h });
  }) as typeof fetch;
  return { files, shellFor, calls, fetchImpl };
}

const zipOf = (code: string, csv: string) => zipSync({ [`${code}_RS_2026.csv`]: strToU8(csv) });

/** 2026年度の4つの ZIP とシートの一覧を置いたサイト */
function site2026(year = 2026, shell = false) {
  const s = site(shell);
  for (const f of RS_FILES) s.files.set(rsZipUrl(year, f), { body: zipOf(f.code, fixture(`${f.code}.csv`)), etag: `"${f.code}-v1"`, lastModified: 'Fri, 23 Oct 2026 16:30:00 GMT' });
  s.files.set(rsSheetListUrl(year, 1), { body: fixture('sheets-1.json') });
  return s;
}

async function run(dir: string, s: ReturnType<typeof site>, opts: Partial<RsOptions> = {}, now = NOW) {
  const logs: string[] = [];
  const env = openEnv(dir, state => new PoliteClient({ userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 1500, timeoutMs: 5000, state, sleep: async () => {}, fetchImpl: s.fetchImpl }), now, m => logs.push(m));
  const o: RsOptions = { force: false, dryRun: false, ...opts };
  const code = await runDataset(env, DATASETS.rs, o.dryRun, () => importRs(env, o));
  return { code, logs, log: logs.join('\n') };
}

const read = <T>(dir: string, path: string): T => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;
const tmp = () => mkdtempSync(join(tmpdir(), 'yukue-rs-'));

test('取り込み：4つの ZIP とシートの一覧から作って書き出し、通信の記録には ZIP だけを残す', async () => {
  const dir = tmp();
  // 前回のほうが事業が多かったときの、うしろの番号のファイル
  mkdirSync(join(dir, 'rs/detail'), { recursive: true });
  writeFileSync(join(dir, 'rs/detail/001.json'), '{"items":[]}\n');
  writeFileSync(join(dir, 'rs/detail/002.json'), '{"items":[]}\n');
  const s = site2026();
  const r = await run(dir, s);
  assert.equal(r.code, 0, r.log);

  const index = read<RsIndexFile>(dir, 'rs/index.json');
  assert.deepEqual(index, { ...expected.index, generatedAt: NOW.toISOString(), asOf: '2026-10-24' });
  assert.deepEqual(read(dir, 'rs/detail/000.json'), expected.details[0]);
  assert.deepEqual(read(dir, 'rs/payees.json'), { ...expected.payees, generatedAt: NOW.toISOString() });
  assert.deepEqual(readdirSync(join(dir, 'rs/detail')), ['000.json']);
  // すき間のないJSONで、最後に改行
  const text = readFileSync(join(dir, 'rs/index.json'), 'utf8');
  assert.equal(text, JSON.stringify(index) + '\n');

  const state = read<Record<string, unknown>>(dir, 'state/http.json');
  assert.deepEqual(Object.keys(state).sort(), RS_FILES.map(f => rsZipUrl(2026, f)).sort());
  const report = read<RunReport>(dir, 'runs/datasets.json');
  assert.deepEqual(report.sources.map(x => [x.id, x.kind, x.ok, x.fetched, x.added, x.failures]), [['rs', 'file', true, 4, 4, 0]]);
  // 手で取り込むデータの印と、手元にある事業・支出先の法人の数（画面が大きなファイルを読まずに数を出せるように）
  assert.deepEqual([report.sources[0].refresh, report.sources[0].held], ['manual', { projects: 4, payees: expected.payees.items.length }]);
  assert.equal(report.totals.items, 4);
  assert.match(r.log, /事業 4件（新しく加わったもの 4件）／ 府省庁 2 ／ 主要経費 3 ／ 支出先の法人 4/);
  // robots.txt を除いて、ZIP 4つとシートの一覧1ページ
  assert.equal(s.calls.length, 5);
});

test('取り込み：ZIP が前回から変わっていなければ、シートの一覧も取りに行かず、作り直さない。1つ変われば、ほかも取り直して作る', async () => {
  const dir = tmp();
  const s = site2026();
  assert.equal((await run(dir, s)).code, 0);
  const before = readFileSync(join(dir, 'rs/index.json'), 'utf8');

  s.calls.length = 0;
  const later = new Date('2026-12-01T00:00:00Z');
  const second = await run(dir, s, {}, later);
  assert.equal(second.code, 0, second.log);
  assert.deepEqual(s.calls.map(c => [c.url, c.headers['if-none-match']]), RS_FILES.map(f => [rsZipUrl(2026, f), `"${f.code}-v1"`]));
  assert.equal(readFileSync(join(dir, 'rs/index.json'), 'utf8'), before);
  assert.match(second.log, /前回から変わっていません/);
  const report = read<RunReport>(dir, 'runs/datasets.json');
  assert.deepEqual([report.sources[0].unchanged, report.sources[0].fetched, report.sources[0].checkedAt], [true, 0, later.toISOString()]);

  // 予算・執行（2-1）だけが更新された
  const url21 = rsZipUrl(2026, RS_FILES[1]);
  s.files.set(url21, { body: zipOf('2-1', fixture('2-1.csv').replace('3,2026,5000,0,0,0,5000,,,5200,一般会計,一般会計,5000', '3,2026,6000,0,0,0,6000,,,5200,一般会計,一般会計,6000')), etag: '"2-1-v2"', lastModified: 'Mon, 30 Nov 2026 01:00:00 GMT' });
  s.calls.length = 0;
  const third = await run(dir, s, {}, later);
  assert.equal(third.code, 0, third.log);
  assert.match(third.log, /更新されています（2-1）/);
  // 304 だった3つは、条件を付けずに取り直す
  const refetched = s.calls.filter(c => c.url !== url21 && c.url.endsWith('.zip') && !c.headers['if-none-match']).length;
  assert.equal(refetched, 3);
  const index = read<RsIndexFile>(dir, 'rs/index.json');
  assert.equal(index.projects.find(p => p.id === '000003')?.b, 6000);
  assert.equal(index.asOf, '2026-11-30');
  assert.equal(index.generatedAt, later.toISOString());
  assert.equal(read<RunReport>(dir, 'runs/datasets.json').sources[0].added, 0);
});

test('取り込み：--force なら、変わっていなくても作り直す', async () => {
  const dir = tmp();
  const s = site2026();
  await run(dir, s);
  s.calls.length = 0;
  const later = new Date('2026-12-01T00:00:00Z');
  const r = await run(dir, s, { force: true }, later);
  assert.equal(r.code, 0, r.log);
  assert.ok(s.calls.every(c => !c.headers['if-none-match']));
  assert.equal(read<RsIndexFile>(dir, 'rs/index.json').generatedAt, later.toISOString());
});

test('取り込み：今年の CSV がまだ出ていなければ（404）、前の年を取り込む', async () => {
  const dir = tmp();
  const r = await run(dir, site2026(), {}, new Date('2027-01-10T03:00:00Z'));
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /2027年度の CSV を受け取れませんでした（1-2 基本情報_事業概要等 の ZIP がありません（HTTP 404））。手元にこの年度のデータはないので、まだ公開されていない場合も考えて、2026年度を試します。/);
  assert.equal(read<RsIndexFile>(dir, 'rs/index.json').sheetYear, 2026);
});

test('取り込み：ZIP の代わりにサイトの画面（HTML）が返ってきたら、ZIP として読もうとしない。手元にその年度のデータがなければ、前の年を試す', async () => {
  const dir = tmp();
  const s = site2026(2026, true);
  const r = await run(dir, s, {}, new Date('2027-01-10T03:00:00Z'));
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /2027年度の CSV を受け取れませんでした（1-2 基本情報_事業概要等 の ZIP の代わりに、サイトの画面（HTML）が返ってきました。サイトが、このコンピューターにファイルを渡していません（取得を断られたか、ファイルの場所が変わった可能性があります））。手元にこの年度のデータはないので/);
  assert.equal(read<RsIndexFile>(dir, 'rs/index.json').sheetYear, 2026);
  // 2027年度は1つ目で止め、ほかの3つは取りに行かない
  assert.equal(s.calls.filter(c => c.url.includes('/files/2027/')).length, 1);

  // どの年度も HTML なら、受け取れなかったと知らせて終了コード 3。何も書かない（手で取り込むデータなので、実行の記録にも）。理由には両方の年度を入れる
  const empty = tmp();
  const none = site(true);
  const failed = await run(empty, none);
  assert.equal(failed.code, 3);
  assert.equal(existsSync(join(empty, 'rs')), false);
  assert.equal(existsSync(join(empty, 'runs')), false);
  assert.match(failed.log, /× 行政事業レビュー[^:]*: 2026年度と2025年度の CSV を受け取れませんでした（2026年度：1-2 基本情報_事業概要等 の ZIP の代わりに、サイトの画面（HTML）が返ってきました。.*／2025年度：1-2 基本情報_事業概要等 の ZIP の代わりに/);
  assert.match(failed.log, /手で取り込むデータなので、失敗は実行の記録（runs\/datasets\.json）に残しません/);
  assert.deepEqual(none.calls.map(c => c.url), [rsZipUrl(2026, RS_FILES[0]), rsZipUrl(2025, RS_FILES[0])]);
});

/** 2026年度のデータを持っている状態から、2026年度の ZIP が受け取れなくなったサイト（2025年度は受け取れる） */
async function held2026(refuse: (s: ReturnType<typeof site>) => void) {
  const dir = tmp();
  const s = site2026();
  assert.equal((await run(dir, s)).code, 0);
  for (const f of RS_FILES) s.files.set(rsZipUrl(2025, f), { body: zipOf(f.code, fixture(`${f.code}.csv`)), etag: `"${f.code}-2025"` });
  s.files.set(rsSheetListUrl(2025, 1), { body: fixture('sheets-1.json') });
  refuse(s);
  const files = () => ['rs/index.json', 'rs/payees.json', 'rs/detail/000.json', 'state/http.json'].map(p => readFileSync(join(dir, p), 'utf8'));
  const before = files();
  s.calls.length = 0;
  const r = await run(dir, s, {}, new Date('2026-12-07T00:00:00Z'));
  return { dir, s, r, unchangedFiles: () => assert.deepEqual(files(), before), status: () => read<RunReport>(dir, 'runs/datasets.json').sources[0] };
}

test('取り込み：手元にある年度の ZIP の代わりにサイトの画面が返ってきたら、前の年に切りかえず、データを残して終了コード 3', async () => {
  // 2026年度は、2-1 だけがサイトの画面になる（1-2 は「変わっていない」と返る）
  const t = await held2026(s => { s.shellFor.add(rsZipUrl(2026, RS_FILES[1])); });
  assert.equal(t.r.code, 3, t.r.log);
  t.unchangedFiles();
  assert.equal(read<RsIndexFile>(t.dir, 'rs/index.json').sheetYear, 2026);
  assert.equal(t.s.calls.some(c => c.url.includes('/files/2025/')), false);
  assert.doesNotMatch(t.r.log, /2025年度を試します|まだ公開されていない/);
  // 実行の記録は、前回の取り込み（成功）のまま。取り込む人への指示（rs --from）は、公開する記録に入れない
  const st = t.status();
  assert.deepEqual([st.ok, st.failures, st.lastOk, st.error], [true, 0, NOW.toISOString(), undefined]);
  assert.doesNotMatch(readFileSync(join(t.dir, 'runs/datasets.json'), 'utf8'), /rs --from|受け取れませんでした/);
  assert.match(t.r.log, /× 行政事業レビュー[^:]*: 2026年度の CSV を受け取れませんでした（2-1 予算・執行_サマリ の ZIP の代わりに、サイトの画面（HTML）が返ってきました。サイトが、このコンピューターにファイルを渡していません.*）。手元の2026年度のデータは、そのまま残します。/);
});

test('取り込み：手元にある年度の ZIP が 404 になったら、前の年に切りかえず、データを残して失敗（終了コード 1）', async () => {
  const t = await held2026(s => { s.files.delete(rsZipUrl(2026, RS_FILES[0])); });
  assert.equal(t.r.code, 1, t.r.log);
  t.unchangedFiles();
  assert.equal(t.s.calls.some(c => c.url.includes('/files/2025/')), false);
  assert.equal(t.status().ok, true, '実行の記録は、前回の取り込みのまま');
  assert.match(t.r.log, /× 行政事業レビュー[^:]*: 2026年度の CSV が見つかりません（1-2 基本情報_事業概要等 の ZIP がありません（HTTP 404））。手元にこの年度以降のデータがあるので、前の年度には切りかえません。/);
});

test('取り込み：--year の年度の CSV がなければ、失敗として知らせ、データも実行の記録も書かない', async () => {
  const dir = tmp();
  const r = await run(dir, site2026(), { year: 2025 });
  assert.equal(r.code, 1);
  assert.equal(existsSync(join(dir, 'rs')), false);
  assert.equal(existsSync(join(dir, 'state/http.json')), false);
  assert.equal(existsSync(join(dir, 'runs')), false);
  assert.match(r.log, /× 行政事業レビュー[^:]*: 2025年度の CSV が見つかりません/);
});

test('取り込み：シートの一覧が読めなくても止めず、シートへのリンクなしで作る', async () => {
  const dir = tmp();
  const s = site2026();
  s.files.set(rsSheetListUrl(2026, 1), { status: 503 });
  const r = await run(dir, s);
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /公式のシートの一覧を読めませんでした（HTTP 503 .*）。シートへのリンクなしで作ります。/);
  const detail = read<RsDetailFile>(dir, 'rs/detail/000.json');
  assert.ok(detail.items.every(p => p.sheet === null));
});

test('取り込み：一覧を読めずリンクが欠けたときは、ZIP を「取得ずみ」と記録せず、次の実行で作り直してリンクを入れる', async () => {
  const dir = tmp();
  const s = site2026();
  const list = s.files.get(rsSheetListUrl(2026, 1));
  assert.ok(list);
  s.files.set(rsSheetListUrl(2026, 1), { status: 503 });
  const first = await run(dir, s);
  assert.equal(first.code, 0, first.log);
  assert.match(first.log, /シートへのリンクのない事業が \d+件残りました。次の実行で一覧を読み直せるように、今回は ZIP を「取得ずみ」と記録しません。/);
  const kept = existsSync(join(dir, 'state/http.json')) ? Object.keys(read<Record<string, unknown>>(dir, 'state/http.json')) : [];
  assert.deepEqual(kept.filter(u => RS_FILES.some(f => u === rsZipUrl(2026, f))), []);

  // 一覧が戻ったら、ZIP が変わっていなくても作り直して、リンクが入る
  s.files.set(rsSheetListUrl(2026, 1), list);
  const second = await run(dir, s);
  assert.equal(second.code, 0, second.log);
  assert.match(second.log, /2026年度の CSV を取り直して、作り直します（前回の取得の記録がありません）。/);
  assert.equal(read<RsDetailFile>(dir, 'rs/detail/000.json').items.filter(p => p.sheet).length, 3);

  // そのあとは、いつもどおり「変わっていない」で止まる
  const third = await run(dir, s);
  assert.match(third.log, /前回から変わっていません。作り直しません/);
});

test('取り込み：前の記録があっても、リンクが欠けた回のあとは ZIP の記録を消して、次の実行で作り直す', async () => {
  const dir = tmp();
  const s = site2026();
  assert.equal((await run(dir, s)).code, 0);
  const zipUrls = RS_FILES.map(f => rsZipUrl(2026, f));
  const recorded = (): string[] => Object.keys(read<Record<string, unknown>>(dir, 'state/http.json')).filter(u => zipUrls.includes(u));
  assert.equal(recorded().length, 4);

  // 引きつげるリンクが手元になく（事業ごとのファイルがない）、その回に一覧も読めなかった
  rmSync(join(dir, 'rs/detail'), { recursive: true });
  const list = s.files.get(rsSheetListUrl(2026, 1));
  assert.ok(list);
  s.files.set(rsSheetListUrl(2026, 1), { status: 503 });
  const forced = await run(dir, s, { force: true });
  assert.equal(forced.code, 0, forced.log);
  assert.match(forced.log, /シートへのリンクのない事業が \d+件残りました/);
  assert.deepEqual(recorded(), []);

  // 一覧が戻れば、ZIP が同じでも次の実行で作り直して、リンクが入る
  s.files.set(rsSheetListUrl(2026, 1), list);
  const next = await run(dir, s);
  assert.match(next.log, /取り直して、作り直します（前回の取得の記録がありません）/);
  assert.equal(read<RsDetailFile>(dir, 'rs/detail/000.json').items.filter(p => p.sheet).length, 3);
  assert.equal(recorded().length, 4);
});

test('取り込み：途中で失敗したときは、前のデータも通信の記録も実行の記録も書きかえず、失敗を知らせる', async () => {
  const dir = tmp();
  const s = site2026();
  assert.equal((await run(dir, s)).code, 0);
  const snapshot = () => ['rs/index.json', 'rs/payees.json', 'rs/detail/000.json', 'state/http.json'].map(p => readFileSync(join(dir, p), 'utf8'));
  const before = snapshot();

  // 2-1 は更新されたが、5-1 はサーバーの不調で取れない
  s.files.set(rsZipUrl(2026, RS_FILES[1]), { body: zipOf('2-1', fixture('2-1.csv')), etag: '"2-1-v2"' });
  s.files.set(rsZipUrl(2026, RS_FILES[2]), { status: 500 });
  const record = readFileSync(join(dir, 'runs/datasets.json'), 'utf8');
  const failed = await run(dir, s, {}, new Date('2026-12-01T00:00:00Z'));
  assert.equal(failed.code, 1);
  assert.deepEqual(snapshot(), before);
  assert.equal(readFileSync(join(dir, 'runs/datasets.json'), 'utf8'), record, '実行の記録は、前回の取り込みのまま');
  const st = read<RunReport>(dir, 'runs/datasets.json').sources[0];
  assert.deepEqual([st.ok, st.failures, st.lastOk], [true, 0, NOW.toISOString()]);
  assert.match(failed.log, /× 行政事業レビュー[^:]*: .*HTTP 500/);

  // 作りの変わった CSV（必要な列がない）も、書く前に止まる
  s.files.set(rsZipUrl(2026, RS_FILES[2]), { body: zipOf('5-1', '予算事業ID,支出先名\n12,かもめ株式会社\n'), etag: '"5-1-v2"' });
  const broken = await run(dir, s, {}, new Date('2026-12-02T00:00:00Z'));
  assert.equal(broken.code, 1);
  assert.deepEqual(snapshot(), before);
  assert.equal(readFileSync(join(dir, 'runs/datasets.json'), 'utf8'), record);
  assert.match(broken.log, /× 行政事業レビュー[^:]*: .*5-1 支出先_支出情報 に、必要な列がありません/);
});

test('取り込み：--dry-run は取りに行って合計を表示するが、何も書かない', async () => {
  const dir = tmp();
  const r = await run(dir, site2026(), { dryRun: true });
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /事業 4件/);
  assert.match(r.log, /--dry-run のため、書き出していません。/);
  assert.deepEqual(readdirSync(dir), []);
});

test('取り込み：シートの一覧が読めないときは、手元の同じ年度のデータにあるリンクを、事業ごとに引きつぐ', async () => {
  const dir = tmp();
  const s = site2026();
  assert.equal((await run(dir, s)).code, 0);
  const before = read<RsDetailFile>(dir, 'rs/detail/000.json');
  assert.equal(before.items.filter(p => p.sheet).length, 3);
  assert.equal(heldSheets(dir, 2026).get('000012'), '00000000-0000-4000-8000-000000000012');
  assert.equal(heldSheets(dir, 2025).size, 0); // ちがう年度のリンクは使わない

  s.files.set(rsSheetListUrl(2026, 1), { status: 503 });
  const r = await run(dir, s, { force: true }, new Date('2026-12-07T00:00:00Z'));
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /公式のシートの一覧を読めませんでした（HTTP 503 .*）。読めなかった事業のリンクは、手元のデータ（2026年度）にあったものを 3件引きつぎました。/);
  assert.deepEqual(read<RsDetailFile>(dir, 'rs/detail/000.json').items.map(p => [p.id, p.sheet]), before.items.map(p => [p.id, p.sheet]));
});

/* ---------- 手元の ZIP から（--from） ---------- */

/** サイトのファイル名で4つの ZIP を置いたフォルダー。CSV の更新日時は、5-1 だけ新しい */
function folder(year = 2026, names?: (code: string, name: string) => string) {
  const dir = tmp();
  for (const f of RS_FILES) {
    const mtime = f.code === '5-1' ? new Date(2026, 10, 17, 4, 21, 54) : new Date(2026, 10, 16, 10, 44, 44);
    const zip = zipSync({ [`${f.code}_RS_${year}.csv`]: [strToU8(fixture(`${f.code}.csv`)), { mtime }] });
    writeFileSync(join(dir, names ? names(f.code, f.name) : `${f.code}_RS_${year}_${f.name}.zip`), zip);
  }
  return dir;
}

async function runFrom(dir: string, s: ReturnType<typeof site>, opts: Partial<RsFromOptions> & { folder: string }) {
  const logs: string[] = [];
  const env = openEnv(dir, state => new PoliteClient({ userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 1500, timeoutMs: 5000, state, sleep: async () => {}, fetchImpl: s.fetchImpl }), NOW, m => logs.push(m));
  const o: RsFromOptions = { dryRun: false, ...opts };
  const code = await runDataset(env, DATASETS.rs, o.dryRun, () => importRsFrom(env, o));
  return { code, logs, log: logs.join('\n') };
}

test('--from：保存した4つの ZIP から作る。ZIP は取りに行かず、日付は ZIP の中の CSV のいちばん新しい更新日', async () => {
  const dir = tmp();
  const s = site2026();
  const r = await runFrom(dir, s, { folder: folder() });
  assert.equal(r.code, 0, r.log);
  assert.deepEqual(read<RsIndexFile>(dir, 'rs/index.json'), { ...expected.index, generatedAt: NOW.toISOString(), asOf: '2026-11-17' });
  assert.deepEqual(read(dir, 'rs/detail/000.json'), expected.details[0]);
  assert.deepEqual(read(dir, 'rs/payees.json'), { ...expected.payees, generatedAt: NOW.toISOString() });
  // 通信はシートの一覧だけ。ZIP の取得の記録は残さない
  assert.deepEqual(s.calls.map(c => c.url), [rsSheetListUrl(2026, 1)]);
  assert.equal(existsSync(join(dir, 'state/http.json')), false);
  const st = read<RunReport>(dir, 'runs/datasets.json').sources[0];
  assert.deepEqual([st.ok, st.fetched, st.added, st.failures], [true, 4, 4, 0]);
  assert.match(r.log, /2026年度の CSV を、手元のファイルから取り込みます/);
  assert.match(r.log, /元のファイルの更新日：2026-11-17 ／ 通信 2回/); // robots.txt とシートの一覧
});

test('--from：--as-of で日付を指定できる。--dry-run は何も書かない', async () => {
  const dir = tmp();
  const r = await runFrom(dir, site2026(), { folder: folder(), asOf: '2026-11-27', dryRun: true });
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /事業 4件（新しく加わったもの 4件）/);
  assert.match(r.log, /元のファイルの更新日：2026-11-27/);
  assert.deepEqual(readdirSync(dir), []);
});

test('--from：シートの一覧が読めなければ、手元の同じ年度のデータにあるリンクを引きつぐ', async () => {
  const dir = tmp();
  const s = site2026();
  assert.equal((await runFrom(dir, s, { folder: folder() })).code, 0);
  s.files.set(rsSheetListUrl(2026, 1), { status: 500 });
  const r = await runFrom(dir, s, { folder: folder() });
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /3件引きつぎました/);
  assert.equal(read<RsDetailFile>(dir, 'rs/detail/000.json').items.filter(p => p.sheet).length, 3);
  assert.equal(read<RunReport>(dir, 'runs/datasets.json').sources[0].ok, true);
});

test('--from：4つそろわない、同じ種類が2つ、年度がそろわない、年度が分からないときは、何も書かずに止める', async () => {
  const two = folder();
  writeFileSync(join(two, '1-2_RS_2026_基本情報_事業概要等 (1).zip'), zipSync({ 'a.csv': strToU8('x') }));
  assert.throws(() => findZips(two), /1-2 の ZIP が2つあります（.*）。1つだけにしてください/);

  const short = folder();
  rmSync(join(short, `5-2_RS_2026_${RS_FILES[3].name}.zip`));
  assert.throws(() => findZips(short), /そろっていません：5-2（支出先_支出ブロックのつながり）の ZIP がありません。サイトの「CSVデータ」のページから、1-2_RS_2026_基本情報_事業概要等\.zip、/);

  const mixed = folder(2026, (code, name) => `${code}_RS_${code === '2-1' ? 2025 : 2026}_${name}.zip`);
  assert.throws(() => findZips(mixed), /4つの ZIP の年度がそろっていません/);
  // --year があれば、その年度のものだけを使う（2-1 は 2025 しかないので足りない）
  assert.throws(() => findZips(mixed, 2026), /2-1（予算・執行_サマリ）の ZIP がありません/);

  // Mac から写したファイルは、名前の濁点などが分かれた形（NFD）で保存されていることがある。そのままの名前で開ける
  const nfd = folder(2026, (code, name) => `${code}_RS_2026_${name}.zip`.normalize('NFD'));
  const got = findZips(nfd);
  assert.equal(got.year, 2026);
  assert.deepEqual(got.files.map(f => existsSync(f)), [true, true, true, true]);
  assert.ok(got.files.some(f => f !== f.normalize('NFC')), 'テストの前提：名前が NFD で保存されている');

  const plain = folder(2026, code => `${code}_data.zip`);
  assert.throws(() => findZips(plain), /ファイル名から年度が分かりません.*--year で年度を指定してください/);
  assert.deepEqual(findZips(plain, 2026).year, 2026);
  assert.throws(() => findZips(join(plain, 'ない')), /フォルダーが見つかりません/);

  // ZIP でないもの（ブラウザーが保存したサイトの画面など）
  const html = folder();
  writeFileSync(join(html, `2-1_RS_2026_${RS_FILES[1].name}.zip`), '<!doctype html><html></html>');
  const dir = tmp();
  const r = await runFrom(dir, site2026(), { folder: html });
  assert.equal(r.code, 1);
  assert.equal(existsSync(join(dir, 'rs')), false);
  assert.equal(existsSync(join(dir, 'runs')), false);
  assert.match(r.log, /× 行政事業レビュー[^:]*: .*は ZIP ではありません/);
});

test('ZIP の中の日時：拡張の日時（UTC）があれば日本時間に直し、なければ書かれた日時をそのまま使う。CSV 以外は見ない', () => {
  const ut = new Uint8Array(5);
  ut[0] = 1;
  new DataView(ut.buffer).setUint32(1, Date.UTC(2026, 10, 26, 20, 0, 0) / 1000, true);
  const zip = zipSync({
    'a.csv': [strToU8('x'), { mtime: new Date(2026, 10, 16, 10, 44, 44), extra: { 0x5455: ut } }],
    'b.CSV': [strToU8('y'), { mtime: new Date(2026, 0, 2, 3, 4, 6) }],
    'c.txt': [strToU8('z'), { mtime: new Date(2027, 0, 1) }]
  });
  assert.deepEqual(zipCsvTimes(zip), ['2026-11-27T05:00:00', '2026-01-02T03:04:06']);
  assert.deepEqual(zipCsvTimes(strToU8('not a zip')), []);
});
