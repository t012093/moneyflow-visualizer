/**
 * 大きくて、いつも要るわけではないデータを、要るときに読み込む。
 *   ・事業の一覧（行政事業レビュー）  data/rs/index.json
 *   ・事業のくわしい中身             data/rs/detail/NNN.json（100件ずつ）
 *   ・支出先（法人）の一覧           data/rs/payees.json
 *   ・国のデータの目録               data/catalog/datasets.json
 *
 * 一度読んだものは覚えておく（同時に何度呼ばれても、通信は1回）。
 * 通信に失敗した（ファイルが置かれていないときも）ときと、中身の形がちがうときは、わけを分けて返す。
 * どの読み込みも、決まった時間のうちに終わる（data/load.ts の fetchJsonWithin と LARGE_LIMITS。止まった通信は、失敗として返す）。
 * 形のおかしい項目は1件ずつ捨てて、画面が止まらないようにする（data/load.ts と同じ考え方）。
 * 金額の欄が数として読めない項目も、形のおかしい項目にする。0 や「記載なし」にすると、読めなかっただけの金額が、事実として出てしまう。
 *
 * ここで読むファイルの一覧は lazy-files.json（scripts/sync-data.mjs と開発サーバーも同じ一覧を使う）。
 */
import { useEffect, useState } from 'react';
import type { CatalogFile, CatalogItem, RsCategory, RsCorp, RsDetailFile, RsIndexFile, RsMinistry, RsPayeesFile, RsProject, RsProjectLite } from '../types.ts';
import { fetchJsonWithin, LARGE_LIMITS, LoadError, tracked, type LoadFailure } from './load.ts';

/** なぜ読めなかったか。failed：通信の失敗か、時間内に届かなかった（置かれていないときも）／shape：中身の形がちがう */
export type LazyFailure = LoadFailure;

/** 読めなかったときのエラー（data/load.ts の LoadError と同じもの） */
export { LoadError as LazyLoadError };

export type Lazy<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'error'; kind: LazyFailure; message: string; retry: () => void };

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strOr = (v: unknown, d: string): string => (isStr(v) ? v : d);
const numOr = (v: unknown, d: number): number => (isNum(v) ? v : d);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);
const strOrNull = (v: unknown): string | null => (isStr(v) && v ? v : null);
/** 記載が無いことのある金額として読めるか（無い・null か、数） */
const isAmountOrNone = (v: unknown): boolean => v == null || isNum(v);

/* ---------- 一度読んだものを覚えておく ---------- */

const cache = new Map<string, Promise<unknown>>();
/** 読み終わったもの。読み込みを始めずに、いま分かっていることだけを見るため（rsNameNow） */
const held = new Map<string, unknown>();

/** 同じ key なら、前に始めた読み込みをそのまま返す。失敗したものは覚えない（もう一度ためせるように） */
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit) return hit as Promise<T>;
  const p = load();
  cache.set(key, p);
  p.then(
    value => {
      if (cache.get(key) === p) held.set(key, value);
    },
    () => {
      if (cache.get(key) === p) cache.delete(key);
    }
  );
  return p;
}

/** 覚えているものが value なら捨てる（次に呼ぶと読み直す）。ほかの呼び出しがもう読み直していれば、そのままにする */
async function forget(key: string, value: unknown): Promise<void> {
  const p = cache.get(key);
  if (p && (await p.catch(() => null)) === value && cache.get(key) === p) {
    cache.delete(key);
    held.delete(key);
  }
}

/** テスト用：覚えているものを捨てる */
export function resetLazyCache(): void {
  cache.clear();
  held.clear();
}

/* ---------- 形の確認 ---------- */

const SHAPE = '中身の形が、想定とちがいます';

function cleanSource(v: unknown): { name: string; url: string; license: string } {
  const s = isObj(v) ? v : {};
  return { name: strOr(s.name, ''), url: strOr(s.url, ''), license: strOr(s.license, '') };
}

function cleanLite(v: unknown): RsProjectLite | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.n)) return null;
  if (!isNum(v.b) || !isNum(v.g) || ![v.e, v.r, v.q].every(isAmountOrNone)) return null;
  return {
    id: v.id,
    n: v.n,
    m: strOr(v.m, ''),
    c: strOr(v.c, ''),
    b: v.b,
    g: v.g,
    e: numOrNull(v.e),
    r: numOrNull(v.r),
    q: numOrNull(v.q)
  };
}

/** シートの年度として読めるか（西暦の整数。0年度などは読めないものとする） */
const isSheetYear = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 2000 && v <= 2100;

/**
 * 事業の一覧（index.json）を確かめる。事業が1件も読めない、シートの年度がない、合計（一般会計・特別会計・執行）がないものは、
 * 読めないもの（null）として扱う（「0年度のシート」「0円」と、事実のように出さないため）
 */
export function cleanRsIndex(v: unknown): RsIndexFile | null {
  if (!isObj(v) || !Array.isArray(v.projects) || !isNum(v.shardSize) || !(v.shardSize > 0)) return null;
  if (!isSheetYear(v.sheetYear)) return null;
  const t = v.totals;
  if (!isObj(t) || !isNum(t.general) || !isNum(t.special) || !isNum(t.exec)) return null;
  // 並び順が detail/NNN.json の場所を決めるので、形のおかしい項目も場所は空けておく（捨てると、うしろがずれる）
  const projects: RsProjectLite[] = [];
  for (const raw of v.projects) projects.push(cleanLite(raw) ?? { id: '', n: '', m: '', c: '', b: 0, g: 0, e: null, r: null, q: null });
  if (!projects.some(p => p.id)) return null;
  const ministries: RsMinistry[] = [];
  if (Array.isArray(v.ministries)) {
    for (const m of v.ministries) {
      if (!isObj(m) || !isStr(m.id) || !isStr(m.name) || !isNum(m.general) || !isNum(m.special)) continue;
      ministries.push({
        id: m.id,
        name: m.name,
        projects: numOr(m.projects, 0),
        general: m.general,
        special: m.special,
        exec: numOr(m.exec, 0)
      });
    }
  }
  const categories: RsCategory[] = [];
  if (Array.isArray(v.categories)) {
    for (const c of v.categories) {
      if (!isObj(c) || !isStr(c.name) || !isNum(c.budget)) continue;
      const by: Record<string, number> = {};
      if (isObj(c.by)) for (const [k, n] of Object.entries(c.by)) if (isNum(n)) by[k] = n;
      categories.push({ name: c.name, budget: c.budget, projects: numOr(c.projects, 0), by });
    }
  }
  return {
    generatedAt: strOr(v.generatedAt, ''),
    sheetYear: v.sheetYear,
    asOf: strOrNull(v.asOf),
    source: cleanSource(v.source),
    shardSize: v.shardSize,
    totals: { projects: numOr(t.projects, projects.length), general: t.general, special: t.special, exec: t.exec },
    ministries,
    categories,
    projects
  };
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isStr) : []);

/**
 * 1つの事業のくわしい中身。年度の行や支出先が書いてあるのに1つも読めないもの・年度の行の金額が数として読めないものは、
 * その事業を読めないもの（null）とする（「記載がありません」と、事実のように出さないため）
 */
function cleanProject(v: unknown): RsProject | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.name)) return null;
  const years: RsProject['years'] = [];
  if (Array.isArray(v.years)) {
    for (const y of v.years) {
      if (!Array.isArray(y) || y.length < 9 || !isNum(y[0])) continue;
      const [year, initial, supplementary, carried, reserve, ...rest] = y as unknown[];
      if (!isNum(year) || !isNum(initial) || !isNum(supplementary) || !isNum(carried) || !isNum(reserve) || !rest.slice(0, 4).every(isAmountOrNone)) return null;
      years.push([year, initial, supplementary, carried, reserve, numOrNull(rest[0]), numOrNull(rest[1]), numOrNull(rest[2]), numOrNull(rest[3])]);
    }
    if (v.years.length && !years.length) return null;
  }
  const payees: RsProject['payees'] = [];
  if (Array.isArray(v.payees)) {
    for (const p of v.payees) {
      if (!isObj(p) || !isStr(p.name) || !isNum(p.amount)) continue;
      payees.push({
        name: p.name,
        corp: strOrNull(p.corp),
        amount: p.amount,
        n: numOr(p.n, 1),
        method: strOrNull(p.method),
        what: strOrNull(p.what),
        role: strOrNull(p.role),
        direct: p.direct !== false
      });
    }
    if (v.payees.length && !payees.length) return null;
  }
  return {
    id: v.id,
    name: v.name,
    ministry: strOr(v.ministry, ''),
    bureau: strOrNull(v.bureau),
    cats: strList(v.cats),
    kind: strOrNull(v.kind),
    start: numOrNull(v.start),
    end: numOrNull(v.end),
    purpose: strOr(v.purpose, ''),
    overview: strOr(v.overview, ''),
    url: strOrNull(v.url),
    methods: strList(v.methods),
    accounts: strList(v.accounts),
    years,
    payees,
    payeeCount: numOr(v.payeeCount, payees.length),
    sheet: strOrNull(v.sheet)
  };
}

export function cleanRsDetail(v: unknown): RsDetailFile | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items: RsProject[] = [];
  for (const raw of v.items) {
    const p = cleanProject(raw);
    if (p) items.push(p);
  }
  return v.items.length && !items.length ? null : { items };
}

export function cleanRsPayees(v: unknown): RsPayeesFile | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items: RsCorp[] = [];
  for (const c of v.items) {
    if (!isObj(c) || !isStr(c.id) || !c.id || !isStr(c.n) || !isNum(c.a) || !isNum(c.k)) continue;
    items.push({ id: c.id, n: c.n, a: c.a, k: c.k, p: strList(c.p) });
  }
  if (v.items.length && !items.length) return null;
  return { generatedAt: strOr(v.generatedAt, ''), items };
}

export function cleanCatalog(v: unknown): CatalogFile | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items: CatalogItem[] = [];
  for (const d of v.items) {
    if (!isObj(d) || !isStr(d.id) || !d.id || !isStr(d.t)) continue;
    items.push({ id: d.id, t: d.t, o: strOr(d.o, ''), f: strList(d.f), m: strOr(d.m, ''), n: numOr(d.n, 0) });
  }
  const orgs: CatalogFile['orgs'] = [];
  if (Array.isArray(v.orgs)) {
    for (const o of v.orgs) if (isObj(o) && isStr(o.id) && isStr(o.name)) orgs.push({ id: o.id, name: o.name, count: numOr(o.count, 0) });
  }
  return { generatedAt: strOr(v.generatedAt, ''), source: cleanSource(v.source), total: numOr(v.total, items.length), orgs, items };
}

/** 1つ読んで形を確かめる（読んでいる途中のものとして数える：data/load.ts の tracked） */
const read = <T,>(path: string, clean: (v: unknown) => T | null): Promise<T> =>
  tracked(async () => {
    const value = clean(await fetchJsonWithin(path, LARGE_LIMITS));
    if (value == null) throw new LoadError('shape', SHAPE);
    return value;
  });

/* ---------- 読み込み ---------- */

/** 事業の一覧（軽い索引）と、府省・分野ごとの合計 */
export const loadRsIndex = (): Promise<RsIndexFile> => once('rs/index', () => read('rs/index.json', cleanRsIndex));

/** 支出先（法人）の一覧 */
export const loadRsPayees = (): Promise<RsPayeesFile> => once('rs/payees', () => read('rs/payees.json', cleanRsPayees));

/** 事業（予算事業ID）・支出先（法人番号）の名前。一覧をもう読み終わっているときだけ（読み込みは始めない）。まだ・載っていないときは null */
export function rsNameNow(kind: 'project' | 'payee', id: string): string | null {
  if (kind === 'project') return (held.get('rs/index') as RsIndexFile | undefined)?.projects.find(p => p.id === id)?.n ?? null;
  return (held.get('rs/payees') as RsPayeesFile | undefined)?.items.find(c => c.id === id)?.n ?? null;
}

/** 国のデータの目録 */
export const loadCatalog = (): Promise<CatalogFile> => once('catalog', () => read('catalog/datasets.json', cleanCatalog));

/** detail/NNN.json のファイル名（3桁） */
export const shardName = (n: number): string => String(n).padStart(3, '0');

const loadRsShard = (n: number): Promise<RsDetailFile> => once(`rs/detail/${n}`, () => read(`rs/detail/${shardName(n)}.json`, cleanRsDetail));

/**
 * 1つの事業のくわしい中身。その事業が一覧にないときは null。
 * 一覧にあるのに、くわしいファイルに無いときは「無い」のではなく、2つのファイルの版がちがう（データが新しくなる前から開いていたなど。
 * ファイルは一覧の並びから決めるので、事業が1件ふえるだけでずれる）。覚えていたものを捨てて1回だけ読み直し、それでも無ければ「読めなかった」とする。
 * 一覧に、形がおかしくて ID の読めない項目があるときも、「無い」とは言い切れないので同じ
 */
export async function loadRsProject(id: string): Promise<RsProject | null> {
  for (let again = false; ; again = true) {
    const index = await loadRsIndex();
    const at = index.projects.findIndex(p => p.id === id);
    if (at < 0 && index.projects.every(p => p.id)) return null;
    if (at >= 0) {
      const n = Math.floor(at / index.shardSize);
      const shard = await loadRsShard(n);
      const found = shard.items.find(p => p.id === id);
      if (found) return found;
      await forget(`rs/detail/${n}`, shard);
    }
    await forget('rs/index', index);
    if (again) throw new LoadError('shape', SHAPE);
  }
}

/** いくつかの事業のくわしい中身を、まとめて読む（同じファイルに入っているものは、1回の通信ですむ）。ないものは飛ばす */
export async function loadRsProjects(ids: readonly string[]): Promise<RsProject[]> {
  const found = await Promise.all(ids.map(id => loadRsProject(id)));
  return found.filter((p): p is RsProject => p !== null);
}

/* ---------- React から使う ---------- */

/**
 * 読み込みの状態を返す。load は、同じものを指すかぎり同じ関数を渡す（上の loadRsIndex など。
 * 引数つきで使うときは、key に引数を入れる。key が変わると読み直す）。
 * start が false のあいだは読みはじめない（状態は loading のまま。まだ読まないことを、呼ぶ側が自分で分けて出す）。
 * true になったところで読みはじめる
 */
export function useLazy<T>(load: () => Promise<T>, key = '', start = true): Lazy<T> {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; attempt: number; value: Lazy<T> } | null>(null);

  useEffect(() => {
    if (!start) return;
    let alive = true;
    const retry = (): void => setAttempt(n => n + 1);
    load().then(
      value => {
        if (alive) setState({ key, attempt, value: { status: 'ready', value } });
      },
      (e: unknown) => {
        if (!alive) return;
        const kind = e instanceof LoadError ? e.kind : 'failed';
        const message = e instanceof Error ? e.message : String(e);
        setState({ key, attempt, value: { status: 'error', kind, message, retry } });
      }
    );
    return () => {
      alive = false;
    };
    // load は、呼ぶ側が「同じものなら同じ関数」を渡す約束。読み直すかどうかは key と attempt で決める（start は、読みはじめるときだけ）
  }, [key, attempt, start]);

  // key が変わった直後や、もう一度ためしている間は、前の結果を出さない
  return state && state.key === key && state.attempt === attempt ? state.value : { status: 'loading' };
}

/**
 * 待つのが長くなったとき（LONG_WAIT_MS）に出す一言までの長さ。遅い回線（1.6Mbps・往復150ms）で、
 * 事業の一覧が届くまでが4〜5秒ほど。それより長く何も出ないと、止まったのか待っているのか分からないので、言葉で知らせる
 */
export const LONG_WAIT_MS = 4000;

/** waiting が続いて after ミリ秒たったら true（待っている画面に「まだ読み込んでいます」と出すため） */
export function useLongWait(waiting: boolean, after = LONG_WAIT_MS): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (!waiting) return;
    const t = setTimeout(() => setLong(true), after);
    return () => clearTimeout(t);
  }, [waiting, after]);
  return waiting && long;
}
