import type { RsCategory, RsCorp, RsDetailFile, RsIndexFile, RsMinistry, RsPayee, RsPayeesFile, RsProject, RsProjectLite, RsYear } from '../../../shared/types.ts';
import { plainKanji, RADICALS } from '../text.ts';
import { columns, type CsvTable } from './csv.ts';

/**
 * 行政事業レビューのCSV（4種類）から、画面用のデータを組み立てる。通信もファイルの読み書きもしない。
 *
 * 数字と並び順は、最初に Python で書いた版の出力と一致させている。Python と JavaScript で結果が変わるところ
 * （端数の丸め、前後の空白の落とし方、文字数の数え方、文字列の並び順）は、下の小さな関数で Python の側に合わせた。
 */

/** detail/NNN.json の1ファイルあたりの件数 */
export const RS_SHARD_SIZE = 100;
/** 事業ごとに残す支出先の数（支出額の大きい順）。1つの支出先に名前がいくつも書かれていれば、その記載は全部残すので、記載の数はこれより多いことがある */
const TOP_PAYEES = 10;
/** 事業の概要などの長い文を、何文字まで残すか */
const TEXT_MAX = 300;

export const RS_SOURCE = { name: '行政事業レビュー見える化サイト', url: 'https://rssystem.go.jp', license: '公共データ利用規約（第1.0版）' };

/** 使うCSVの4種類（この順で取りに行く）。名前は、見える化サイトのファイル名から年度を除いたもの */
export const RS_FILES = [
  { code: '1-2', name: '基本情報_事業概要等' },
  { code: '2-1', name: '予算・執行_サマリ' },
  { code: '5-1', name: '支出先_支出情報' },
  { code: '5-2', name: '支出先_支出ブロックのつながり' }
] as const;

/** CSV の ZIP の場所（例：https://rssystem.go.jp/files/2026/rs/2-1_RS_2026_予算・執行_サマリ.zip を符号化したもの） */
export function rsZipUrl(year: number, file: { code: string; name: string }): string {
  return `${RS_SOURCE.url}/files/${year}/rs/${encodeURIComponent(`${file.code}_RS_${year}_${file.name}`)}.zip`;
}

/** 公式のレビューシートの一覧（見える化サイトが画面に使っているJSON）の1ページ。1ページ1000件 */
export const RS_SHEET_PAGE_SIZE = 1000;
export function rsSheetListUrl(year: number, page: number): string {
  return `${RS_SOURCE.url}/api/projects/?sheet_type=RS&page=${page}&page_size=${RS_SHEET_PAGE_SIZE}&fiscal_year=${year}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * シートの一覧の1ページを読み、予算事業ID（6桁）→ シートのID を sheets に足す。全体の件数と、このページの件数を返す。
 * 形が想定とちがうときは止める（読めた分は sheets に残る）。
 */
export function addSheets(sheets: Map<string, string>, body: unknown): { count: number; results: number } {
  const b = body as { count?: unknown; results?: unknown } | null;
  if (!b || typeof b !== 'object' || typeof b.count !== 'number' || !Array.isArray(b.results)) throw new Error('シートの一覧の形が想定とちがいます');
  for (const r of b.results as { project_number?: unknown; id?: unknown }[]) {
    const p = typeof r?.project_number === 'string' ? r.project_number.trim() : '';
    const id = typeof r?.id === 'string' ? r.id.trim() : '';
    if (/^[0-9]{6}$/.test(p) && UUID.test(id) && !sheets.has(p)) sheets.set(p, id);
  }
  return { count: b.count, results: b.results.length };
}

/* ---------- Python に合わせた小さな道具 ---------- */

/** Python の str.strip() が落とす空白。JS の trim() とは、U+001C〜001F・U+0085（落とす）と U+FEFF（落とさない）がちがう */
const WS = '\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const WS_BOTH = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g');
const WS_END = new RegExp(`[${WS}]+$`);

export function strip(s: string | undefined): string {
  return (s ?? '').replace(WS_BOTH, '');
}

/** 同じ法人番号の中で名前をくらべるための形（全角・半角、大文字・小文字、空白だけのちがいは、同じ名前とする） */
const nameKey = (name: string): string => name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

/** 偶数への丸め（Python の round）。ちょうど半分のときだけ、Math.round と結果がちがう（2.5 → 2、3.5 → 4） */
export function roundHalfEven(x: number): number {
  const r = Math.abs(x - Math.trunc(x)) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x);
  return r === 0 ? 0 : r;
}

/**
 * 小数第1位への丸め（Python の round(x, 1)）。
 * toFixed とちがうのは、ちょうど半分のときに偶数の側へ寄せるところ。2進数で x.x5 を正確に表せるのは .25 と .75 だけなので、そこだけ別に扱う。
 */
export function round1(x: number): number {
  const quarters = x * 4;
  if (Number.isInteger(quarters) && Math.abs(quarters % 2) === 1) {
    const lower = Math.floor(x * 10);
    return (lower % 2 === 0 ? lower : lower + 1) / 10;
  }
  const r = Number(x.toFixed(1));
  return r === 0 ? 0 : r;
}

const NUMBER = /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;

/** 「1,234」「1234.5」を数にする。空や、数として読めないものは null */
function parseNumber(s: string | undefined): number | null {
  const t = strip((s ?? '').replaceAll(',', ''));
  if (!t || !NUMBER.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** 金額や年度。整数に丸める */
export function num(s: string | undefined): number | null {
  const v = parseNumber(s);
  return v === null ? null : roundHalfEven(v);
}

const n0 = (s: string | undefined): number => num(s) ?? 0;

/** 執行率（％）。小数第1位まで */
export function rate(s: string | undefined): number | null {
  const v = parseNumber(s);
  return v === null ? null : round1(v);
}

/**
 * 長い文を整えて、決めた長さで切る。空白の続きは1つに、空の行は詰める。
 * 長さは文字（符号位置）で数える。UTF-16 の単位で数えると、𠮷 のような字が2つ分になり、途中で切れてしまう。
 */
export function clip(s: string | undefined, max = TEXT_MAX): string {
  const t = strip((s ?? '').replaceAll('\r', '').replace(/[ \t　]+/g, ' ')).replace(/\n{2,}/g, '\n');
  if (t.length <= max) return t;
  const chars = Array.from(t);
  return chars.length <= max ? t : chars.slice(0, max - 1).join('').replace(WS_END, '') + '…';
}

/** 予算事業ID。CSVでは先頭の0が落ちているので、6桁にそろえる */
export function projectId(s: string | undefined): string {
  return strip(s).padStart(6, '0');
}

/** 法人番号として正しいか。13桁で、検査用の数字が合い、同じ数字の並び（番号のない相手に入れてある 9999999999999 など）でないもの */
export function isCorporateNumber(c: string): boolean {
  if (!/^[0-9]{13}$/.test(c) || /^(.)\1{12}$/.test(c)) return false;
  let total = 0;
  for (let n = 1; n <= 12; n++) total += Number(c[13 - n]) * (n % 2 === 1 ? 1 : 2);
  return Number(c[0]) === 9 - (total % 9);
}

/** UTF-16 の単位を、符号位置の順に並ぶ値へ置きかえる（サロゲートを U+E000〜FFFF よりうしろへ） */
const rank = (unit: number): number => (unit < 0xd800 ? unit : unit <= 0xdfff ? unit + 0x2000 : unit - 0x800);

/** 文字列を符号位置の順に比べる（Python の並び順）。JS の既定の比較は UTF-16 の単位で比べるので、𠮷 のような字で順番が変わる */
export function compareText(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x !== y) return rank(x) - rank(y);
  }
  return a.length - b.length;
}

/* ---------- 組み立て ---------- */

export interface RsInput {
  /** レビューシートの事業年度 */
  year: number;
  /** 1-2 基本情報_事業概要等 */
  projects: CsvTable;
  /** 2-1 予算・執行_サマリ */
  budgets: CsvTable;
  /** 5-1 支出先_支出情報 */
  payments: CsvTable;
  /** 5-2 支出先_支出ブロックのつながり */
  links: CsvTable;
  /** 予算事業ID（6桁）→ 公式のレビューシートのID。分からない事業は、シートへのリンクなしになる */
  sheets: ReadonlyMap<string, string>;
  generatedAt: string;
  asOf: string | null;
}

export interface RsOutput {
  index: RsIndexFile;
  /** detail/000.json, 001.json … の順 */
  details: RsDetailFile[];
  payees: RsPayeesFile;
}

/** 事業の、ある予算年度の数字 */
interface Budget {
  initial: number;
  supp: number;
  carry: number;
  reserve: number;
  total: number | null;
  exec: number | null;
  rate: number | null;
  request: number | null;
  general: number;
  special: number;
  accounts: Set<string>;
}

/** 支出先のまとまり（事業の中の「A」「B」…）。A から B へ、のように段階になっている */
interface Block {
  role: string;
  direct: boolean;
}

/** 事業の中の、1つの支出先 */
interface Entry {
  block: string;
  name: string;
  corp: string | null;
  amount: number;
  sum: number;
  n: number;
  method: string | null;
  what: string | null;
  /** what を取った契約の金額 */
  max: number;
}

/** 事業の中の、1つの支出先：まとまりの中の、1つの法人番号（なければ名前） */
const payeeKey = (e: Pick<Entry, 'block' | 'name' | 'corp'>): string => JSON.stringify([e.block, e.corp ?? e.name]);

const METHODS = [
  ['直接実施', '実施方法ー直接実施'],
  ['補助', '実施方法ー補助'],
  ['負担', '実施方法ー負担'],
  ['交付', '実施方法ー交付'],
  ['分担金・拠出金', '実施方法ー分担金・拠出金'],
  ['その他', '実施方法ーその他']
] as const;

const cell = (row: string[], at: number): string => row[at] ?? '';

function getOrCreate<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let v = map.get(key);
  if (v === undefined) {
    v = make();
    map.set(key, v);
  }
  return v;
}

/** 表のセルの部首の字（「活⽤」「⽀援」。CSV の元の PDF から写ったもの）を、ふつうの漢字にする。見出しはそのまま */
function plainTable(t: CsvTable): CsvTable {
  return { header: t.header, rows: t.rows.map(r => (r.some(c => RADICALS.test(c)) ? r.map(plainKanji) : r)) };
}

export function buildRs(raw: RsInput): RsOutput {
  // 部首の字は、組み立てる前にそろえる（同じ名前の支出先や府省庁が、字の形のちがいで別々にならないように）
  const input: RsInput = { ...raw, projects: plainTable(raw.projects), budgets: plainTable(raw.budgets), payments: plainTable(raw.payments), links: plainTable(raw.links) };
  const Y = input.year;
  const pc = columns(input.projects, '1-2 基本情報_事業概要等', [
    '予算事業ID', '事業名', '府省庁の建制順', '府省庁', '局・庁', '事業の目的', '事業の概要', '事業概要URL', '事業区分', '事業開始年度', '事業終了（予定）年度', '主要経費',
    ...METHODS.map(m => m[1])
  ]);
  const bc = columns(input.budgets, '2-1 予算・執行_サマリ', [
    '予算事業ID', '予算年度', '当初予算（一般会計・特別会計合計）', '補正予算（一般会計・特別会計合計）', '前年度から繰越し（一般会計・特別会計合計）', '予備費等（一般会計・特別会計合計）',
    '計（一般会計・特別会計歳出予算現額合計）', '執行額（一般会計・特別会計合計）', '執行率', '翌年度要求額（一般会計・特別会計合計）', '会計区分', '会計', '当初予算'
  ]);
  const yc = columns(input.payments, '5-1 支出先_支出情報', [
    '予算事業ID', '支出先ブロック番号', '事業を行う上での役割', '支出先名', '法人番号', '支出先の合計支出額', '契約概要', '金額', '契約方式等'
  ]);
  const lc = columns(input.links, '5-2 支出先_支出ブロックのつながり', ['予算事業ID', '担当組織からの支出', '支出先の支出先ブロック']);

  // 府省庁は、国の定めた並び順（建制順）で並べる
  const order = new Map<string, number>();
  for (const r of input.projects.rows) {
    const name = cell(r, pc['府省庁']);
    if (!order.has(name)) order.set(name, n0(r[pc['府省庁の建制順']]));
  }
  const ministryNames = [...order.keys()].sort((a, b) => order.get(a)! - order.get(b)! || compareText(a, b));
  const ministryId = new Map(ministryNames.map((name, i) => [name, `m${String(i + 1).padStart(2, '0')}`] as const));

  // 予算：事業ごと、予算年度ごと
  const budgets = new Map<string, Map<number, Budget>>();
  for (const r of input.budgets.rows) {
    const y = num(r[bc['予算年度']]);
    if (y === null) continue;
    const years = getOrCreate(budgets, projectId(r[bc['予算事業ID']]), () => new Map<number, Budget>());
    const b = getOrCreate(years, y, (): Budget => ({ initial: 0, supp: 0, carry: 0, reserve: 0, total: null, exec: null, rate: null, request: null, general: 0, special: 0, accounts: new Set() }));
    // 「合計」の列は、同じ事業・同じ年度のどの行にも同じ値がくり返し入っている（足さずに、そのまま使う）
    b.initial = n0(r[bc['当初予算（一般会計・特別会計合計）']]);
    b.supp = n0(r[bc['補正予算（一般会計・特別会計合計）']]);
    b.carry = n0(r[bc['前年度から繰越し（一般会計・特別会計合計）']]);
    b.reserve = n0(r[bc['予備費等（一般会計・特別会計合計）']]);
    b.total = num(r[bc['計（一般会計・特別会計歳出予算現額合計）']]);
    b.exec = num(r[bc['執行額（一般会計・特別会計合計）']]);
    b.rate = rate(r[bc['執行率']]);
    b.request = num(r[bc['翌年度要求額（一般会計・特別会計合計）']]);
    // 一般会計と特別会計の内訳は、会計ごとの行の当初予算を足して出す
    const initial = n0(r[bc['当初予算']]);
    const kind = cell(r, bc['会計区分']);
    if (kind === '一般会計') b.general += initial;
    else if (kind === '特別会計') b.special += initial;
    const account = cell(r, bc['会計']);
    if (account) b.accounts.add(account);
  }

  // 担当の府省庁から直接お金が出ているまとまり
  const direct = new Map<string, Set<string>>();
  for (const r of input.links.rows) {
    const to = cell(r, lc['支出先の支出先ブロック']);
    if (cell(r, lc['担当組織からの支出']) === 'TRUE' && to) getOrCreate(direct, projectId(r[lc['予算事業ID']]), () => new Set<string>()).add(to);
  }

  // 支出先：事業ごとに、（まとまり、法人番号、名前）でまとめる。1つのまとまりの中で、同じ法人番号に別の名前（1つの府省の中の局、
  // 番号の書きまちがいのある別の県など）が書かれていることがあるので、法人番号だけではまとめない（2つ目からの名前と金額が消えてしまう）
  const blocks = new Map<string, Map<string, Block>>();
  const entries = new Map<string, Map<string, Entry>>();
  for (const r of input.payments.rows) {
    const p = projectId(r[yc['予算事業ID']]);
    const block = cell(r, yc['支出先ブロック番号']);
    if (block) {
      const known = getOrCreate(blocks, p, () => new Map<string, Block>());
      if (!known.has(block)) known.set(block, { role: clip(r[yc['事業を行う上での役割']], 80), direct: direct.get(p)?.has(block) ?? false });
    }
    const name = strip(r[yc['支出先名']]);
    if (!name) continue;
    const number = strip(r[yc['法人番号']]);
    const corp = isCorporateNumber(number) ? number : null;
    const mine = getOrCreate(entries, p, () => new Map<string, Entry>());
    const e = getOrCreate(mine, JSON.stringify(corp ? [block, corp, nameKey(name)] : [block, name]), (): Entry => ({ block, name, corp, amount: 0, sum: 0, n: 0, method: null, what: null, max: -1 }));
    const total = num(r[yc['支出先の合計支出額']]);
    if (total !== null) e.amount = Math.max(e.amount, total);
    const amount = n0(r[yc['金額']]);
    e.sum += amount;
    if (strip(r[yc['契約概要']])) {
      e.n += 1;
      // 契約が複数あるときは、いちばん金額の大きいものの概要と方式を残す
      if (e.what === null || amount > e.max) {
        e.what = clip(r[yc['契約概要']], 60);
        e.method = strip(r[yc['契約方式等']]) || null;
        e.max = amount;
      }
    }
  }
  // 支出先ごとの合計が書かれていないときは、契約の金額を足したものを使う
  for (const mine of entries.values()) for (const e of mine.values()) if (!e.amount) e.amount = e.sum;

  // 事業：1つの事業が、主要経費だけがちがう複数の行になっていることがある。最初の行を使い、主要経費は足していく
  interface Seen { id: string; row: string[]; cats: string[]; years: Map<number, Budget> }
  const seen = new Map<string, Seen>();
  for (const r of input.projects.rows) {
    const id = projectId(r[pc['予算事業ID']]);
    const cat = strip(r[pc['主要経費']]) || 'その他';
    const first = seen.get(id);
    if (first) {
      if (!first.cats.includes(cat)) first.cats.push(cat);
      continue;
    }
    seen.set(id, { id, row: r, cats: [cat], years: budgets.get(id) ?? new Map() });
  }
  const projects = [...seen.values()].sort((a, b) => order.get(cell(a.row, pc['府省庁']))! - order.get(cell(b.row, pc['府省庁']))! || compareText(a.id, b.id));

  const lite: RsProjectLite[] = [];
  const details: RsProject[] = [];
  const categories = new Map<string, { budget: number; projects: number; by: Map<string, number> }>();
  const ministryTotals = new Map<string, { projects: number; general: number; special: number; exec: number }>();
  const corps = new Map<string, { id: string; n: string; a: number; k: number; uses: Map<string, number> }>();
  for (const x of projects) {
    const r = x.row;
    const id = x.id;
    const cur = x.years.get(Y);
    const prev = x.years.get(Y - 1);
    const ministry = cell(r, pc['府省庁']);
    const m = ministryId.get(ministry)!;
    const cat = x.cats[0];
    const general = cur?.general ?? 0;
    const special = cur?.special ?? 0;
    const name = strip(r[pc['事業名']]);
    lite.push({ id, n: name, m, c: cat, b: cur?.initial ?? 0, g: general, e: prev?.exec ?? null, r: prev?.rate ?? null, q: cur?.request ?? null });

    const ct = getOrCreate(categories, cat, () => ({ budget: 0, projects: 0, by: new Map<string, number>() }));
    ct.budget += general;
    ct.projects += 1;
    ct.by.set(m, (ct.by.get(m) ?? 0) + general);
    const mt = getOrCreate(ministryTotals, m, () => ({ projects: 0, general: 0, special: 0, exec: 0 }));
    mt.projects += 1;
    mt.general += general;
    mt.special += special;
    mt.exec += prev?.exec ?? 0;

    const payees = [...(entries.get(id)?.values() ?? [])].sort((a, b) => b.amount - a.amount || compareText(a.block, b.block) || compareText(a.name, b.name));
    // 上位の支出先（まとまりの中の、1つの法人番号か、番号のない名前）。その記載は、名前が分かれていても全部残す
    // （1つの府省のたくさんの局が、ほかの支出先を上位から押し出さないように）
    const sums = new Map<string, number>();
    for (const e of payees) sums.set(payeeKey(e), (sums.get(payeeKey(e)) ?? 0) + e.amount);
    const top = new Set([...sums].sort((a, b) => b[1] - a[1]).slice(0, TOP_PAYEES).map(([key]) => key));
    for (const e of payees) {
      if (!e.corp) continue;
      const c = getOrCreate(corps, e.corp, () => ({ id: e.corp!, n: e.name, a: 0, k: 0, uses: new Map() }));
      c.a += e.amount;
      c.k += 1;
      c.uses.set(id, (c.uses.get(id) ?? 0) + e.amount);
    }
    const accounts = cur?.accounts.size ? cur.accounts : (prev?.accounts ?? new Set<string>());
    const myBlocks = blocks.get(id);
    details.push({
      id,
      name,
      ministry,
      bureau: strip(r[pc['局・庁']]) || null,
      cats: x.cats,
      kind: strip(r[pc['事業区分']]) || null,
      start: num(r[pc['事業開始年度']]),
      end: num(r[pc['事業終了（予定）年度']]),
      purpose: clip(r[pc['事業の目的']], 200),
      overview: clip(r[pc['事業の概要']]),
      url: strip(r[pc['事業概要URL']]) || null,
      methods: METHODS.filter(([, column]) => ['1', 'TRUE'].includes(strip(r[pc[column]]))).map(([label]) => label),
      accounts: [...accounts].sort(compareText),
      years: [...x.years.entries()].sort((a, b) => a[0] - b[0]).map(([y, v]): RsYear => [y, v.initial, v.supp, v.carry, v.reserve, v.total, v.exec, v.rate, v.request]),
      payees: payees.filter(e => top.has(payeeKey(e))).map((e): RsPayee => {
        const block = myBlocks?.get(e.block);
        return { name: e.name, corp: e.corp, amount: e.amount, n: e.n, method: e.method, what: e.what, role: block?.role || null, direct: block?.direct ?? false };
      }),
      payeeCount: payees.length,
      sheet: input.sheets.has(id) ? `${RS_SOURCE.url}/project/${input.sheets.get(id)}` : null
    });
  }

  const sum = (values: Iterable<number>): number => { let t = 0; for (const v of values) t += v; return t; };
  const ministries: RsMinistry[] = ministryNames.map(name => {
    const id = ministryId.get(name)!;
    return { id, name, ...(ministryTotals.get(id) ?? { projects: 0, general: 0, special: 0, exec: 0 }) };
  });
  // 並べかえは、同じ値どうしの順番を保つ（先に出てきたものが先）
  const categoryList: RsCategory[] = [...categories.entries()]
    .sort((a, b) => b[1].budget - a[1].budget)
    .map(([name, v]) => ({ name, budget: v.budget, projects: v.projects, by: Object.fromEntries([...v.by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) }));
  const index: RsIndexFile = {
    generatedAt: input.generatedAt,
    sheetYear: Y,
    asOf: input.asOf,
    source: { ...RS_SOURCE },
    shardSize: RS_SHARD_SIZE,
    totals: { projects: lite.length, general: sum(lite.map(p => p.g)), special: sum(ministries.map(v => v.special)), exec: sum(ministries.map(v => v.exec)) },
    ministries,
    categories: categoryList,
    projects: lite
  };

  const shards: RsDetailFile[] = [];
  for (let at = 0; at < details.length; at += RS_SHARD_SIZE) shards.push({ items: details.slice(at, at + RS_SHARD_SIZE) });

  const items: RsCorp[] = [...corps.values()]
    .sort((a, b) => b.a - a.a || compareText(a.id, b.id))
    .map(c => ({
      id: c.id,
      n: c.n,
      a: c.a,
      k: c.k,
      // 事業ごとに、その法人への記載をすべて足した額の大きい順
      p: [...c.uses].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0])).slice(0, 5).map(([project]) => project)
    }));

  return { index, details: shards, payees: { generatedAt: input.generatedAt, items } };
}
