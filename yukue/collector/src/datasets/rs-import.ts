import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { RsDetailFile, RsIndexFile } from '../../../shared/types.ts';
import { HttpError, type Page } from '../http.ts';
import { readJson } from '../store.ts';
import { jstDate } from '../text.ts';
import { csvFromZip, type CsvTable } from './csv.ts';
import { count, NotServed, size, writeCompact, type DatasetEnv, type Outcome } from './record.ts';
import { addSheets, buildRs, RS_FILES, RS_SHARD_SIZE, RS_SHEET_PAGE_SIZE, RS_SOURCE, rsSheetListUrl, rsZipUrl, type RsOutput } from './rs.ts';
import { zipCsvTimes } from './zip.ts';

/**
 * 行政事業レビューの取り込み（node src/cli.ts rs）。
 * CSV の ZIP を4つ取り、前回から変わっていれば、事業ごとのデータを作り直して yukue/data/rs に書き出す。
 * 人がブラウザーで保存した4つの ZIP から作ることもできる（--from。ZIP は取りに行かない）。
 * すべてを手元で組み立てて確かめてから書くので、途中で失敗しても、前回のデータはそのまま残る。
 */

/** ZIP の大きさの上限。いちばん大きい 5-1 で 6MB ほど */
const ZIP_MAX_BYTES = 64 * 1024 * 1024;
/** シートの一覧の1ページの上限。1ページ 5MB ほど */
const LIST_MAX_BYTES = 32 * 1024 * 1024;
/** シートの一覧を読むページ数の上限（1ページ1000件。いまは6ページ） */
const LIST_MAX_PAGES = 30;

export interface RsOptions {
  /** レビューシートの年度。指定がなければ、日本時間の今年（手元にその年度のデータがなく、取れなければ前の年） */
  year?: number;
  /** 変わっていなくても作り直す */
  force: boolean;
  /** 書き出さない */
  dryRun: boolean;
}

export interface RsFromOptions {
  /** 4つの ZIP を置いたフォルダー */
  folder: string;
  /** 年度。指定がなければ、ファイル名の「RS_2026」から */
  year?: number;
  /** 元のファイルの日付（YYYY-MM-DD）。指定がなければ、ZIP の中の CSV の更新日時のうち、いちばん新しいもの */
  asOf?: string;
  dryRun: boolean;
}

/** detail/ の中のファイル名（000.json, 001.json …） */
export const rsShardName = (i: number): string => `${String(i).padStart(3, '0')}.json`;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const trillion = (yen: number): string => `${(yen / 1e12).toFixed(1)}兆円`;

/**
 * ZIP を受け取れなかった。404 のときと、ZIP の代わりに別のもの（サイトの画面の HTML など）が返ってきたとき。
 * 後者（served = false）は、このコンピューターにファイルが渡されなかったということで、ファイルがないとは限らない。
 */
class MissingFile extends Error {
  served: boolean;
  constructor(msg: string, served: boolean) {
    super(msg);
    this.served = served;
  }
}

/** ZIP の頭の印（PK と 03 04 ／ 05 06 ／ 07 08） */
const isZip = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && [3, 5, 7].includes(b[2]) && b[3] === b[2] + 1;

/** ZIP を1つ取る。条件付きで取って変わっていなければ、中身なし（notModified）で返る */
async function getZip(env: DatasetEnv, url: string, file: (typeof RS_FILES)[number], conditional: boolean): Promise<Page> {
  let page: Page;
  try {
    page = await env.http.get(url, { binary: true, maxBytes: ZIP_MAX_BYTES, conditional });
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new MissingFile(`${file.code} ${file.name} の ZIP がありません（HTTP 404）`, true);
    throw e;
  }
  if (page.bytes && !isZip(page.bytes)) {
    const head = new TextDecoder().decode(page.bytes.subarray(0, 64)).trimStart().toLowerCase();
    throw new MissingFile(`${file.code} ${file.name} の ZIP の代わりに、${head.startsWith('<') ? 'サイトの画面（HTML）' : 'ZIP ではないもの'}が返ってきました。サイトが、このコンピューターにファイルを渡していません（取得を断られたか、ファイルの場所が変わった可能性があります）`, false);
  }
  return page;
}

/** 手元の索引（rs/index.json）。なければ null */
function heldIndex(dataDir: string): Partial<RsIndexFile> | null {
  const ix = readJson<Partial<RsIndexFile> | null>(join(dataDir, 'rs/index.json'), null);
  return ix && Array.isArray(ix.projects) && ix.projects.length ? ix : null;
}

export async function importRs(env: DatasetEnv, opts: RsOptions): Promise<Outcome> {
  const requestsBefore = env.http.requests;
  const prev = heldIndex(env.dataDir);
  const heldYear = typeof prev?.sheetYear === 'number' ? prev.sheetYear : null;
  const thisYear = Number(jstDate(env.now).slice(0, 4));
  const years = opts.year ? [opts.year] : [thisYear, thisYear - 1];
  let year = years[0];
  let pages: Page[] = [];
  const failed: MissingFile[] = [];
  for (const [i, y] of years.entries()) {
    try {
      pages = await fetchZips(env, y, !opts.force);
      year = y;
      break;
    } catch (e) {
      if (!(e instanceof MissingFile)) throw e;
      failed.push(e);
      const held = heldYear !== null && heldYear >= y;
      if (held || i === years.length - 1) throw missingError(y, failed, held ? heldYear : null, years.slice(0, i + 1));
      // 手元にこの年度（以降）のデータがないときだけ、まだ公開されていない場合も考えて、前の年度にする
      env.log(`  ${y}年度の CSV を受け取れませんでした（${e.message}）。手元にこの年度のデータはないので、まだ公開されていない場合も考えて、${years[i + 1]}年度を試します。`);
    }
  }
  const urls = RS_FILES.map(f => rsZipUrl(year, f));

  const prevIds = new Set(prev?.projects?.map(p => p.id) ?? []);
  const haveOutput = heldYear === year;
  const changed = RS_FILES.filter((_, i) => !pages[i].notModified && pages[i].changed);
  if (!opts.force && !changed.length && haveOutput) {
    env.log(`  ${year}年度の CSV は、前回から変わっていません。作り直しません（通信 ${env.http.requests - requestsBefore}回）。`);
    return { fetched: 0, added: 0, unchanged: true, keep: urls };
  }
  env.log(opts.force ? `  ${year}年度の CSV から作り直します（--force）。`
    : !haveOutput ? `  ${year}年度の CSV から作ります（手元にこの年度のデータがありません）。`
    : urls.every(u => !env.httpBefore[u]) ? `  ${year}年度の CSV を取り直して、作り直します（前回の取得の記録がありません）。`
    : `  ${year}年度の CSV が更新されています（${changed.map(f => f.code).join('、')}）。作り直します。`);

  // 「変わっていない」と返ってきたファイルも、作り直すには中身が要るので、条件を付けずに取り直す
  for (const [i, p] of pages.entries()) {
    if (p.bytes) continue;
    try {
      pages[i] = await getZip(env, urls[i], RS_FILES[i], false);
    } catch (e) {
      if (e instanceof MissingFile) throw missingError(year, [e], heldYear !== null && heldYear >= year ? heldYear : null, [year]);
      throw e;
    }
  }
  const tables = pages.map((p, i): CsvTable => {
    if (!p.bytes) throw new Error(`${RS_FILES[i].code} ${RS_FILES[i].name} の中身を受け取れませんでした。`);
    return readZip(p.bytes, i);
  });

  // 元のファイルの更新日は、予算・執行のファイル（2-1）の Last-Modified から
  const lastModified = pages[1].lastModified ?? env.httpState[urls[1]]?.lastModified;
  const asOf = lastModified && !Number.isNaN(Date.parse(lastModified)) ? jstDate(new Date(lastModified)) : null;

  const { linksMissing, ...out } = await buildAndWrite(env, { year, tables, asOf, prevIds, dryRun: opts.dryRun, requestsBefore });
  if (!linksMissing) return { ...out, keep: urls };
  // シートの一覧を読めず、リンクのない事業が残った。ZIP を「取得ずみ」と記録すると、ZIP が変わるまで作り直さず、リンクも欠けたままになる。
  // そこで ZIP の通信の記録を消しておき、次の実行で（ZIP が変わっていなくても）作り直して、一覧を読み直す
  if (!opts.dryRun) env.log(`  シートへのリンクのない事業が ${count(linksMissing)}件残りました。次の実行で一覧を読み直せるように、今回は ZIP を「取得ずみ」と記録しません。`);
  return { ...out, keep: [], forget: urls };
}

/**
 * 受け取れなかったときの失敗。どの年度で何が起きたかを、すべて理由に入れる。
 * どれかで ZIP の代わりに別のものが返ってきていれば NotServed（終了コード 3）にする。
 * heldYear は、前の年度に切りかえなかった理由になった、手元のデータの年度。
 */
function missingError(year: number, failed: MissingFile[], heldYear: number | null, years: number[]): Error {
  const label = years.map(y => `${y}年度`).join('と');
  const reason = failed.map((e, i) => (years.length > 1 ? `${years[i]}年度：${e.message}` : e.message)).join('／');
  const keepNote = heldYear !== null ? `手元の${heldYear}年度のデータは、そのまま残します。` : '';
  if (failed.some(e => !e.served)) {
    return new NotServed(`${label}の CSV を受け取れませんでした（${reason}）。${keepNote}このコンピューターから取れないときは、ブラウザーで保存した ZIP から取り込めます（rs --from）。`);
  }
  if (heldYear !== null) {
    return new Error(`${year}年度の CSV が見つかりません（${reason}）。手元にこの年度以降のデータがあるので、前の年度には切りかえません。ファイルの場所が変わっていないか、サイトの「CSVデータ」のページで確かめてください。${keepNote}`);
  }
  return new Error(`${label}の CSV が見つかりません（${reason}）。`);
}

/** 4つの ZIP を順に取る。前回の記録があれば条件付きで取り、変わっていなければ中身は受け取らない。1つでもなければ、そこで止める */
async function fetchZips(env: DatasetEnv, year: number, conditional: boolean): Promise<Page[]> {
  const pages: Page[] = [];
  for (const f of RS_FILES) pages.push(await getZip(env, rsZipUrl(year, f), f, conditional));
  return pages;
}

/** ZIP の中の CSV を読む。i は RS_FILES の中の位置 */
function readZip(bytes: Uint8Array, i: number): CsvTable {
  const label = `${RS_FILES[i].code} ${RS_FILES[i].name}`;
  const table = csvFromZip(bytes, label);
  if (!table.rows.length) throw new Error(`${label} に行がありません。`);
  return table;
}

/**
 * 人がブラウザーで保存した4つの ZIP から取り込む（node src/cli.ts rs --from フォルダー）。ZIP は取りに行かない。
 * ファイル名は、サイトの名前のまま（1-2_ 2-1_ 5-1_ 5-2_ で始まる）。年度は --year か、名前の「RS_2026」から。
 */
export async function importRsFrom(env: DatasetEnv, opts: RsFromOptions): Promise<Outcome> {
  const requestsBefore = env.http.requests;
  const { year, files } = findZips(opts.folder, opts.year);
  env.log(`  ${year}年度の CSV を、手元のファイルから取り込みます（${opts.folder}）。ZIP は取りに行きません。`);
  const tables = files.map((path, i) => {
    const bytes = new Uint8Array(readFileSync(path));
    if (!isZip(bytes)) throw new Error(`${path} は ZIP ではありません。サイトの「CSVデータ」のページから、もう一度保存してください。`);
    return readZip(bytes, i);
  });

  let asOf = opts.asOf ?? null;
  if (!asOf) {
    const newest = files.flatMap(path => zipCsvTimes(new Uint8Array(readFileSync(path)))).sort().at(-1);
    asOf = newest ? newest.slice(0, 10) : null;
    if (!asOf) env.log('  ZIP の中に CSV の更新日時が見つかりませんでした。元のファイルの日付は「不明」にします（--as-of で指定できます）。');
  }

  const prevIds = new Set(heldIndex(env.dataDir)?.projects?.map(p => p.id) ?? []);
  const { linksMissing: _, ...out } = await buildAndWrite(env, { year, tables, asOf, prevIds, dryRun: opts.dryRun, requestsBefore });
  return { ...out, keep: [] };
}

/** フォルダーの中から4つの ZIP を探す。そろわない、年度がそろわない、同じ種類が2つある、などのときは止める */
export function findZips(folder: string, year?: number): { year: number; files: string[] } {
  let names: string[];
  try {
    if (!statSync(folder).isDirectory()) throw new Error();
    // 名前は、保存されているままの形で使う（Mac から写したファイルは濁点などが分かれた形のことがあり、形を変えると開けなくなる）。
    // 見分けに使うのは、先頭の番号と RS_年度 と拡張子だけ
    names = readdirSync(folder);
  } catch {
    throw new Error(`フォルダーが見つかりません: ${folder}`);
  }
  const yearOf = (name: string): number | null => {
    const m = /RS_(\d{4})/.exec(name);
    return m ? Number(m[1]) : null;
  };
  const expected = (y: number | string) => RS_FILES.map(f => `${f.code}_RS_${y}_${f.name}.zip`).join('、');
  const picked: string[] = [];
  const problems: string[] = [];
  for (const f of RS_FILES) {
    let found = names.filter(n => n.startsWith(`${f.code}_`) && /\.zip$/i.test(n));
    if (year) found = found.filter(n => yearOf(n) === null || yearOf(n) === year);
    if (found.length === 1) picked.push(found[0]);
    else if (!found.length) problems.push(`${f.code}（${f.name}）の ZIP がありません`);
    else problems.push(`${f.code} の ZIP が${found.length}つあります（${found.join('、')}）。1つだけにしてください`);
  }
  if (problems.length) {
    // 保存してほしいファイルの名前に入れる年度は、--year か、ほかのファイルの名前から（1つに決まらなければ「年度」）
    const seen = [...new Set(picked.map(yearOf).filter(y => y !== null))];
    throw new Error(`${folder} に、取り込む4つの ZIP がそろっていません：${problems.join('／')}。サイトの「CSVデータ」のページから、${expected(year ?? (seen.length === 1 ? String(seen[0]) : '年度'))} を保存してください。`);
  }

  const named = [...new Set(picked.map(yearOf).filter((y): y is number => y !== null))];
  if (named.length > 1) throw new Error(`4つの ZIP の年度がそろっていません（${picked.join('、')}）。同じ年度のファイルをそろえてください。`);
  const y = year ?? named[0];
  if (!y) throw new Error(`ファイル名から年度が分かりません（${picked.join('、')}）。--year で年度を指定してください。`);
  return { year: y, files: picked.map(n => join(folder, n)) };
}

interface BuildArgs {
  year: number;
  /** RS_FILES の順の4つの表 */
  tables: CsvTable[];
  asOf: string | null;
  /** 手元のデータにあった事業 */
  prevIds: ReadonlySet<string>;
  dryRun: boolean;
  requestsBefore: number;
}

interface Built extends Outcome {
  /** シートの一覧を最後まで読めず、リンクのないまま残った事業の数（一覧を読めていれば 0） */
  linksMissing: number;
}

/** シートの一覧を読み、組み立てて、確かめてから書き出す（dryRun なら書かない） */
async function buildAndWrite(env: DatasetEnv, a: BuildArgs): Promise<Built> {
  const [projects, budgets, payments, links] = a.tables;
  const { sheets, carried, note } = await sheetsFor(env, a.year);
  const out = buildRs({ year: a.year, projects, budgets, payments, links, sheets, generatedAt: env.now.toISOString(), asOf: a.asOf });
  const ix = out.index;
  if (!ix.projects.length) throw new Error('事業を1件も読み取れませんでした。元のファイルの作りが変わった可能性があります。');
  const added = ix.projects.filter(p => !a.prevIds.has(p.id)).length;
  const linked = ix.projects.filter(p => sheets.has(p.id)).length;
  if (note) env.log(note(ix.projects.filter(p => carried.has(p.id)).length));
  const linksMissing = note ? ix.projects.length - linked : 0;

  env.log(`  事業 ${count(ix.totals.projects)}件（新しく加わったもの ${count(added)}件）／ 府省庁 ${ix.ministries.length} ／ 主要経費 ${ix.categories.length} ／ 支出先の法人 ${count(out.payees.items.length)}`);
  env.log(`  ${a.year}年度の当初予算：一般会計 ${trillion(ix.totals.general)}、特別会計 ${trillion(ix.totals.special)} ／ 前年度の執行額 ${trillion(ix.totals.exec)}`);
  env.log(`  公式のレビューシートへのリンク：${count(linked)}件 ／ 元のファイルの更新日：${a.asOf ?? '不明'} ／ 通信 ${env.http.requests - a.requestsBefore}回`);
  if (a.dryRun) return { fetched: ix.projects.length, added, linksMissing };

  const sizes = writeRs(env.dataDir, out);
  env.log(`  書き出しました：rs/index.json ${size(sizes.index)}、rs/payees.json ${size(sizes.payees)}、rs/detail/ ${out.details.length}ファイル（計 ${size(sizes.detail)}）`);
  return { fetched: ix.projects.length, added, linksMissing };
}

/**
 * 予算事業ID → 公式のレビューシートのID。
 * 一覧を最後まで読めなかったときは、読めなかった事業の分を、手元のデータ（同じ年度）にあるリンクから引きつぐ
 * （一度の通信の失敗で、たくさんのリンクが消えて、ZIP が変わるまで戻らない、ということにならないように）。
 */
async function sheetsFor(env: DatasetEnv, year: number): Promise<{ sheets: Map<string, string>; carried: Set<string>; note: ((kept: number) => string) | null }> {
  const { sheets, error } = await fetchSheets(env, year);
  const carried = new Set<string>();
  if (!error) return { sheets, carried, note: null };
  const read = sheets.size;
  for (const [id, sheet] of heldSheets(env.dataDir, year)) {
    if (sheets.has(id)) continue;
    sheets.set(id, sheet);
    carried.add(id);
  }
  const what = read ? `公式のシートの一覧を、途中までしか読めませんでした（${error}）。` : `公式のシートの一覧を読めませんでした（${error}）。`;
  // 引きついだ数は、今回の事業の中で数える（組み立てたあとで分かる）
  const note = (kept: number): string => kept ? `  ${what}読めなかった事業のリンクは、手元のデータ（${year}年度）にあったものを ${count(kept)}件引きつぎました。`
    : read ? `  ${what}読めなかった事業は、シートへのリンクなしで作ります。`
    : `  ${what}シートへのリンクなしで作ります。`;
  return { sheets, carried, note };
}

/** シートの一覧を読む。読めなかったときは、そこまでに読めた分と、理由を返す（取り込みは止めない） */
async function fetchSheets(env: DatasetEnv, year: number): Promise<{ sheets: Map<string, string>; error: string | null }> {
  const sheets = new Map<string, string>();
  try {
    for (let page = 1; page <= LIST_MAX_PAGES; page++) {
      const got = await env.http.get(rsSheetListUrl(year, page), { conditional: false, maxBytes: LIST_MAX_BYTES, accept: 'application/json' });
      let body: unknown;
      try {
        body = JSON.parse(got.text);
      } catch {
        throw new Error(`${page}ページ目が JSON として読めません`);
      }
      const r = addSheets(sheets, body);
      if (!r.results || page * RS_SHEET_PAGE_SIZE >= r.count) return { sheets, error: null };
    }
    throw new Error(`${LIST_MAX_PAGES}ページを超えました`);
  } catch (e) {
    return { sheets, error: message(e) };
  }
}

const SHEET_URL = new RegExp(`^${RS_SOURCE.url.replaceAll('.', '\\.')}/project/([0-9a-f-]{36})$`, 'i');

/** 手元のデータ（index.json と detail/）が同じ年度のものなら、そこにある公式のシートへのリンク（予算事業ID → シートのID） */
export function heldSheets(dataDir: string, year: number): Map<string, string> {
  const out = new Map<string, string>();
  const ix = heldIndex(dataDir);
  if (ix?.sheetYear !== year || !ix.projects) return out;
  const shard = typeof ix.shardSize === 'number' && ix.shardSize > 0 ? ix.shardSize : RS_SHARD_SIZE;
  for (let i = 0; i * shard < ix.projects.length; i++) {
    const d = readJson<Partial<RsDetailFile> | null>(join(dataDir, 'rs/detail', rsShardName(i)), null);
    for (const p of Array.isArray(d?.items) ? d.items : []) {
      const m = typeof p?.sheet === 'string' ? SHEET_URL.exec(p.sheet) : null;
      if (m && typeof p.id === 'string') out.set(p.id, m[1]);
    }
  }
  return out;
}

/**
 * 組み立てたものを書き出す。事業ごとのファイルを先に、索引を最後に書く（索引が、まだないファイルを指さないように）。
 * 事業が減ってファイルの数が減ったときは、うしろの番号の古いファイルを消す。書いたバイト数を返す。
 */
export function writeRs(dataDir: string, out: RsOutput): { index: number; payees: number; detail: number } {
  const dir = join(dataDir, 'rs');
  let detail = 0;
  out.details.forEach((d, i) => { detail += writeCompact(join(dir, 'detail', rsShardName(i)), d); });
  const payees = writeCompact(join(dir, 'payees.json'), out.payees);
  const index = writeCompact(join(dir, 'index.json'), out.index);
  for (const f of readdirSync(join(dir, 'detail'))) {
    const m = /^(\d+)\.json$/.exec(f);
    if (m && Number(m[1]) >= out.details.length) rmSync(join(dir, 'detail', f));
  }
  return { index, payees, detail };
}
