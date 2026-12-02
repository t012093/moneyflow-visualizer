import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { RsIndexFile } from '../../../shared/types.ts';
import { HttpError, type Page } from '../http.ts';
import { readJson } from '../store.ts';
import { jstDate } from '../text.ts';
import { csvFromZip, type CsvTable } from './csv.ts';
import { count, size, writeCompact, type DatasetEnv, type Outcome } from './record.ts';
import { addSheets, buildRs, RS_FILES, RS_SHEET_PAGE_SIZE, rsSheetListUrl, rsZipUrl, type RsOutput } from './rs.ts';

/**
 * 行政事業レビューの取り込み（node src/cli.ts rs）。
 * CSV の ZIP を4つ取り、前回から変わっていれば、事業ごとのデータを作り直して yukue/data/rs に書き出す。
 * すべてを手元で組み立てて確かめてから書くので、途中で失敗しても、前回のデータはそのまま残る。
 */

/** ZIP の大きさの上限。いちばん大きい 5-1 で 6MB ほど */
const ZIP_MAX_BYTES = 64 * 1024 * 1024;
/** シートの一覧の1ページの上限。1ページ 5MB ほど */
const LIST_MAX_BYTES = 32 * 1024 * 1024;
/** シートの一覧を読むページ数の上限（1ページ1000件。いまは6ページ） */
const LIST_MAX_PAGES = 30;

export interface RsOptions {
  /** レビューシートの年度。指定がなければ、日本時間の今年（まだ出ていなければ前の年） */
  year?: number;
  /** 変わっていなくても作り直す */
  force: boolean;
  /** 書き出さない */
  dryRun: boolean;
}

/** detail/ の中のファイル名（000.json, 001.json …） */
export const rsShardName = (i: number): string => `${String(i).padStart(3, '0')}.json`;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const trillion = (yen: number): string => `${(yen / 1e12).toFixed(1)}兆円`;

/**
 * ファイルが見つからない。見える化サイトは、ないファイルにも 404 ではなく、200 でサイトの画面（HTML）を返すので、
 * 中身が ZIP でないものも、これとして扱う（404 と同じく、前の年に切りかえる合図にする）。
 */
class MissingFile extends Error {}

/** ZIP の頭の印（PK と 03 04 ／ 05 06 ／ 07 08） */
const isZip = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && [3, 5, 7].includes(b[2]) && b[3] === b[2] + 1;

/** ZIP を1つ取る。条件付きで取って変わっていなければ、中身なし（notModified）で返る */
async function getZip(env: DatasetEnv, url: string, file: (typeof RS_FILES)[number], conditional: boolean): Promise<Page> {
  let page: Page;
  try {
    page = await env.http.get(url, { binary: true, maxBytes: ZIP_MAX_BYTES, conditional });
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new MissingFile(`${file.code} ${file.name} の ZIP がありません（HTTP 404）`);
    throw e;
  }
  if (page.bytes && !isZip(page.bytes)) {
    const head = new TextDecoder().decode(page.bytes.subarray(0, 64)).trimStart().toLowerCase();
    throw new MissingFile(`${file.code} ${file.name} の ZIP の代わりに、${head.startsWith('<') ? 'サイトの画面（HTML）' : 'ZIP ではないもの'}が返ってきました。ファイルの場所が変わったか、取得を断られている可能性があります`);
  }
  return page;
}

export async function importRs(env: DatasetEnv, opts: RsOptions): Promise<Outcome> {
  const requestsBefore = env.http.requests;
  const thisYear = Number(jstDate(env.now).slice(0, 4));
  const years = opts.year ? [opts.year] : [thisYear, thisYear - 1];
  let year = years[0];
  let pages: Page[] = [];
  for (const [i, y] of years.entries()) {
    try {
      pages = await fetchZips(env, y, !opts.force);
      year = y;
      break;
    } catch (e) {
      if (!(e instanceof MissingFile)) throw e;
      if (i === years.length - 1) throw new Error(`${y}年度の CSV が見つかりません（${e.message}）。`);
      env.log(`  ${y}年度の CSV が見つかりません（${e.message}）。まだ公開されていないとみて、${years[i + 1]}年度を試します。`);
    }
  }
  const urls = RS_FILES.map(f => rsZipUrl(year, f));

  const prev = readJson<Partial<RsIndexFile> | null>(join(env.dataDir, 'rs/index.json'), null);
  const prevIds = new Set(Array.isArray(prev?.projects) ? prev.projects.map(p => p.id) : []);
  const haveOutput = prev?.sheetYear === year && prevIds.size > 0;
  const changed = RS_FILES.filter((_, i) => !pages[i].notModified && pages[i].changed);
  if (!opts.force && !changed.length && haveOutput) {
    env.log(`  ${year}年度の CSV は、前回から変わっていません。作り直しません（通信 ${env.http.requests - requestsBefore}回）。`);
    return { fetched: 0, added: 0, unchanged: true, keep: urls };
  }
  env.log(opts.force ? `  ${year}年度の CSV から作り直します（--force）。`
    : !haveOutput ? `  ${year}年度の CSV から作ります（手元にこの年度のデータがありません）。`
    : `  ${year}年度の CSV が更新されています（${changed.map(f => f.code).join('、')}）。作り直します。`);

  // 「変わっていない」と返ってきたファイルも、作り直すには中身が要るので、条件を付けずに取り直す
  for (const [i, p] of pages.entries()) {
    if (!p.bytes) pages[i] = await getZip(env, urls[i], RS_FILES[i], false);
  }
  const [projects, budgets, payments, links] = pages.map((p, i): CsvTable => {
    const label = `${RS_FILES[i].code} ${RS_FILES[i].name}`;
    if (!p.bytes) throw new Error(`${label} の中身を受け取れませんでした。`);
    const table = csvFromZip(p.bytes, label);
    if (!table.rows.length) throw new Error(`${label} に行がありません。`);
    return table;
  });

  // 元のファイルの更新日は、予算・執行のファイル（2-1）の Last-Modified から
  const lastModified = pages[1].lastModified ?? env.httpState[urls[1]]?.lastModified;
  const asOf = lastModified && !Number.isNaN(Date.parse(lastModified)) ? jstDate(new Date(lastModified)) : null;

  const sheets = await fetchSheets(env, year);
  const out = buildRs({ year, projects, budgets, payments, links, sheets, generatedAt: env.now.toISOString(), asOf });
  const ix = out.index;
  if (!ix.projects.length) throw new Error('事業を1件も読み取れませんでした。元のファイルの作りが変わった可能性があります。');
  const added = ix.projects.filter(p => !prevIds.has(p.id)).length;
  const linked = ix.projects.filter(p => sheets.has(p.id)).length;

  env.log(`  事業 ${count(ix.totals.projects)}件（新しく加わったもの ${count(added)}件）／ 府省庁 ${ix.ministries.length} ／ 主要経費 ${ix.categories.length} ／ 支出先の法人 ${count(out.payees.items.length)}`);
  env.log(`  ${year}年度の当初予算：一般会計 ${trillion(ix.totals.general)}、特別会計 ${trillion(ix.totals.special)} ／ 前年度の執行額 ${trillion(ix.totals.exec)}`);
  env.log(`  公式のレビューシートへのリンク：${count(linked)}件 ／ 元のファイルの更新日：${asOf ?? '不明'} ／ 通信 ${env.http.requests - requestsBefore}回`);
  if (opts.dryRun) return { fetched: ix.projects.length, added, keep: urls };

  const sizes = writeRs(env.dataDir, out);
  env.log(`  書き出しました：rs/index.json ${size(sizes.index)}、rs/payees.json ${size(sizes.payees)}、rs/detail/ ${out.details.length}ファイル（計 ${size(sizes.detail)}）`);
  return { fetched: ix.projects.length, added, keep: urls };
}

/** 4つの ZIP を順に取る。前回の記録があれば条件付きで取り、変わっていなければ中身は受け取らない。1つでもなければ、そこで止める */
async function fetchZips(env: DatasetEnv, year: number, conditional: boolean): Promise<Page[]> {
  const pages: Page[] = [];
  for (const f of RS_FILES) pages.push(await getZip(env, rsZipUrl(year, f), f, conditional));
  return pages;
}

/**
 * 予算事業ID → 公式のレビューシートのID。見える化サイトが画面に使っている一覧から作る。
 * 読めなかったときは、そこまでに読めた分だけを返す（取り込みは止めない。読めなかった事業は、シートへのリンクなしになる）。
 */
async function fetchSheets(env: DatasetEnv, year: number): Promise<Map<string, string>> {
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
      if (!r.results || page * RS_SHEET_PAGE_SIZE >= r.count) return sheets;
    }
    throw new Error(`${LIST_MAX_PAGES}ページを超えました`);
  } catch (e) {
    env.log(sheets.size
      ? `  公式のシートの一覧を、途中までしか読めませんでした（${message(e)}）。読めなかった事業は、シートへのリンクなしで作ります。`
      : `  公式のシートの一覧を読めませんでした（${message(e)}）。シートへのリンクなしで作ります。`);
    return sheets;
  }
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
