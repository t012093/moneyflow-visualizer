import { join } from 'node:path';
import type { CatalogFile, CatalogItem } from '../../../shared/types.ts';
import { readJson } from '../store.ts';
import { plainKanji } from '../text.ts';
import { count, size, writeCompact, type DatasetEnv, type Outcome } from './record.ts';

/**
 * 国のデータの目録（node src/cli.ts catalog）。e-Govデータポータル（CKAN）の検索APIから、
 * データセットの題・機関・ファイルの形式・更新日を集めて、yukue/data/catalog/datasets.json に書き出す。
 *
 * ふだんは、更新日の新しい順に並べたページを、手元にある分に届くまで読んで重ねる（1〜2回の通信）。
 * --full のとき（と、手元に目録がないとき）は、全件を読み直す。消えたデータセットが一覧から外れるのは、このときだけ。
 */

export const CATALOG_SOURCE = { name: 'e-Govデータポータル', url: 'https://data.e-gov.go.jp', license: '公共データ利用規約（第1.0版）' };
/** 1ページの件数（APIの上限） */
export const CATALOG_ROWS = 1000;
/** 1ページの大きさの上限。1000件で 7MB ほど */
const PAGE_MAX_BYTES = 64 * 1024 * 1024;
/** 読むページ数の上限（いまは全件で19ページ） */
const MAX_PAGES = 100;

/**
 * 更新日の新しい順に並べた一覧の、start 件目（0始まり）からの1ページ。
 * 同じ時刻に更新されたものが多い（一括で更新された日がある）ので、ID の順を2番目の並べ方に足す。
 * これがないと、同じ時刻のものの順番が返事ごとに変わることがあり、ページの境目で読み落としや重なりが出る
 */
export function catalogPageUrl(start: number, rows = CATALOG_ROWS): string {
  return `${CATALOG_SOURCE.url}/data/api/3/action/package_search?rows=${rows}&start=${start}&sort=metadata_modified%20desc%2Cname%20asc`;
}

/**
 * ファイルの形式をそろえる：全角を半角に（ＣＳＶ → CSV）、前後の空白と先頭の「.」を落とし（.XLSX → XLSX）、大文字に。
 * 空になるもの（空白だけの記載など）は '' を返す。
 */
export function normalizeFormat(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFKC').trim().replace(/^\.+/, '').trim().toUpperCase();
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface CkanPackage {
  name?: unknown;
  title?: unknown;
  organization?: { name?: unknown; title?: unknown } | null;
  metadata_modified?: unknown;
  num_resources?: unknown;
  resources?: { format?: unknown }[];
}

/** APIの1件を、目録の1件にする。ID のないものは null */
export function toCatalogItem(p: CkanPackage): CatalogItem | null {
  const id = text(p.name).trim();
  if (!id) return null;
  const resources = Array.isArray(p.resources) ? p.resources : [];
  const formats: string[] = [];
  for (const r of resources) {
    const f = normalizeFormat(r?.format);
    if (f && !formats.includes(f)) formats.push(f);
  }
  const m = text(p.metadata_modified).slice(0, 10);
  return {
    id,
    t: plainKanji(text(p.title).replace(/\s+/g, ' ').trim()) || id,
    o: text(p.organization?.name).trim(),
    f: formats,
    m: /^\d{4}-\d{2}-\d{2}$/.test(m) ? m : '',
    n: typeof p.num_resources === 'number' && Number.isInteger(p.num_resources) && p.num_resources >= 0 ? p.num_resources : resources.length
  };
}

export interface CatalogPage {
  /** 検索に当たった全体の件数 */
  count: number;
  /** このページに返ってきた件数（読めなかったものも含む） */
  received: number;
  items: CatalogItem[];
  /** 機関のID → 名前 */
  orgs: Map<string, string>;
}

/** package_search の返事を読む。形が想定とちがうときは止める */
export function readCatalogPage(body: unknown): CatalogPage {
  const b = body as { success?: unknown; result?: { count?: unknown; results?: unknown } } | null;
  const result = b?.result;
  if (!b || b.success !== true || !result || typeof result.count !== 'number' || !Array.isArray(result.results)) {
    throw new Error('e-Govデータポータルの返事の形が想定とちがいます');
  }
  const items: CatalogItem[] = [];
  const orgs = new Map<string, string>();
  for (const p of result.results as CkanPackage[]) {
    if (!p || typeof p !== 'object') continue;
    const it = toCatalogItem(p);
    if (it) items.push(it);
    const id = text(p.organization?.name).trim();
    const name = plainKanji(text(p.organization?.title).trim());
    if (id && name) orgs.set(id, name);
  }
  return { count: result.count, received: result.results.length, items, orgs };
}

/** 目録のファイルを組み立てる。更新日の新しい順（同じ日は ID の順）、機関はデータセットの多い順 */
export function buildCatalog(items: Iterable<CatalogItem>, orgNames: ReadonlyMap<string, string>, total: number, generatedAt: string): CatalogFile {
  const list = [...items].sort((a, b) => cmp(b.m, a.m) || cmp(a.id, b.id));
  const counts = new Map<string, number>();
  for (const it of list) if (it.o) counts.set(it.o, (counts.get(it.o) ?? 0) + 1);
  const orgs = [...counts]
    .map(([id, n]) => ({ id, name: orgNames.get(id) ?? id, count: n }))
    .sort((a, b) => b.count - a.count || cmp(a.id, b.id));
  return { generatedAt, source: { ...CATALOG_SOURCE }, total, orgs, items: list };
}

/**
 * 新しい順に並んだ1ページのうち、どこまでが今回取り込む分かを決める。
 * 手元にあって更新日も同じもの、に来たら止める。ただし、手元のいちばん新しい更新日（newest）の分は止めずに読み直す。
 * 更新日は日付だけなので、前回の実行のあと同じ日のうちにもう一度更新されたものを、取りこぼさないため。
 */
export function takeNewer(held: ReadonlyMap<string, CatalogItem>, newest: string, items: readonly CatalogItem[]): { take: CatalogItem[]; reached: boolean } {
  const take: CatalogItem[] = [];
  for (const it of items) {
    if (held.get(it.id)?.m === it.m && it.m < newest) return { take, reached: true };
    take.push(it);
  }
  return { take, reached: false };
}

/** 手元の目録。ないとき、壊れているときは null */
function readCatalog(file: string): CatalogFile | null {
  const c = readJson<CatalogFile | null>(file, null);
  return c && Array.isArray(c.items) && Array.isArray(c.orgs) ? c : null;
}

async function fetchPage(env: DatasetEnv, start: number, rows: number): Promise<CatalogPage> {
  // 一覧は毎回中身が変わるので、条件付きでは取らない（通信の記録にも残さない）
  const got = await env.http.get(catalogPageUrl(start, rows), { conditional: false, maxBytes: PAGE_MAX_BYTES, accept: 'application/json' });
  let body: unknown;
  try {
    body = JSON.parse(got.text);
  } catch {
    throw new Error(`${count(start + 1)}件目からのページが JSON として読めません`);
  }
  return readCatalogPage(body);
}

export interface CatalogOptions {
  /** 全件を読み直す */
  full: boolean;
  /** 書き出さない */
  dryRun: boolean;
  /** 1ページの件数（テストで小さくする。既定は CATALOG_ROWS） */
  rows?: number;
}

export async function importCatalog(env: DatasetEnv, opts: CatalogOptions): Promise<Outcome> {
  const rows = opts.rows ?? CATALOG_ROWS;
  const requestsBefore = env.http.requests;
  const file = join(env.dataDir, 'catalog/datasets.json');
  const prev = readCatalog(file);
  const full = opts.full || !prev?.items.length;
  if (full && !opts.full) env.log('  手元に目録がないので、全件を取り込みます。');
  const orgNames = new Map((prev?.orgs ?? []).map(o => [o.id, o.name] as const));
  const held = new Map((prev?.items ?? []).map(i => [i.id, i] as const));
  const newest = (prev?.items ?? []).reduce((m, i) => (i.m > m ? i.m : m), '');
  const got = new Map<string, CatalogItem>();
  let total = 0;

  for (let start = 0, page = 1; ; start += rows, page++) {
    if (page > MAX_PAGES) throw new Error(`${MAX_PAGES}ページを超えました。APIの返事がおかしい可能性があるので、書き出しません。`);
    const p = await fetchPage(env, start, rows);
    total = p.count;
    for (const [id, name] of p.orgs) orgNames.set(id, name);
    const last = start + rows >= p.count;
    if (full) {
      // 途中のページが欠けていると、その分が目録から消えてしまうので、件数が足りないページは失敗として止める
      const expected = Math.min(rows, p.count - start);
      if (p.received < expected) throw new Error(`${count(start + 1)}件目からのページに、${count(expected)}件あるはずが${count(p.received)}件しかありません。書き出しません。`);
      for (const it of p.items) if (!got.has(it.id)) got.set(it.id, it);
      env.log(`    ${page}/${Math.max(1, Math.ceil(p.count / rows))}ページ（${count(got.size)}件）`);
      if (last) break;
    } else {
      const r = takeNewer(held, newest, p.items);
      for (const it of r.take) if (!got.has(it.id)) got.set(it.id, it);
      if (r.reached || last) break;
    }
  }

  if (full && got.size && got.size < total) {
    // 読んでいるあいだに更新されたデータセットは先頭へ移り、そのぶん後ろのページがずれて、読み落としが出る。
    // 移ったものは先頭のページにあるので、1回だけ読み直して拾う（読んだ分は新しい内容で置きかえる）
    const p = await fetchPage(env, 0, rows);
    total = p.count;
    for (const [id, name] of p.orgs) orgNames.set(id, name);
    const before = got.size;
    for (const it of p.items) got.set(it.id, it);
    env.log(`    読んでいるあいだに更新されたものを拾うため、先頭のページを読み直しました（${count(got.size - before)}件を追加）`);
  }
  if (full) {
    if (!got.size) throw new Error('データセットを1件も読み取れませんでした。書き出しません。');
    if (prev && got.size < prev.items.length / 2) {
      throw new Error(`読み取れたのが${count(got.size)}件で、手元の${count(prev.items.length)}件の半分に届きません。ポータルの一時的な不具合の可能性があるので、書き出しません。`);
    }
  }
  const items = full ? got.values() : new Map([...held, ...got]).values();
  const out = buildCatalog(items, orgNames, total, env.now.toISOString());
  const added = [...got.keys()].filter(id => !held.has(id)).length;
  const same = !!prev && JSON.stringify({ ...prev, generatedAt: '' }) === JSON.stringify({ ...out, generatedAt: '' });

  env.log(`  ${full ? '全件を読み直しました' : '新しく更新された分を読みました'}：${count(got.size)}件（新しく加わったもの ${count(added)}件）／ 目録 ${count(out.items.length)}件（ポータルの件数 ${count(total)}）／ 機関 ${out.orgs.length} ／ 通信 ${env.http.requests - requestsBefore}回`);
  if (opts.dryRun) return { fetched: got.size, added };
  if (same) {
    env.log('  目録は前回から変わっていません。書き直しません。');
    return { fetched: got.size, added };
  }
  const bytes = writeCompact(file, out);
  env.log(`  書き出しました：catalog/datasets.json ${size(bytes)}`);
  return { fetched: got.size, added };
}
