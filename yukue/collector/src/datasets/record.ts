import { appendFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CatalogFile, RsIndexFile, RsPayeesFile, RunReport, SourceStatus } from '../../../shared/types.ts';
import { env as envVar } from '../config.ts';
import type { HttpState, PoliteClient } from '../http.ts';
import { loadState, mergeReportSources, readJson, saveState, writeJson } from '../store.ts';
import { jstDate } from '../text.ts';

/**
 * まとまったデータの取り込み（rs・catalog）に共通の部分：
 * 実行の記録（runs/datasets.json）、通信の記録（state/http.json）の保存、ファイルの書き出し。
 */

export interface DatasetDef {
  id: string;
  name: string;
  kind: SourceStatus['kind'];
  url: string;
  /**
   * manual：人が手で取り込むデータ。毎週の自動実行では取りに行かず、実行の記録には成功した取り込みだけを残す
   * （失敗の理由には、取り込む人に向けた指示やこのコンピューターのフォルダーが入る。記録は公開する画面が読む）
   */
  refresh?: 'manual';
}

/** 取り込むデータの一覧。runs/datasets.json には、この順で並ぶ */
export const DATASETS = {
  // rssystem.go.jp は GitHub の実行環境からの取得を断るので、手で取り込む（断るサイトには、ほかの手段で取りに行かない）
  rs: { id: 'rs', name: '行政事業レビュー（事業ごとの予算・執行・支出先）', kind: 'file', url: 'https://rssystem.go.jp/download-csv', refresh: 'manual' },
  catalog: { id: 'catalog', name: 'e-Govデータポータル（国のデータの目録）', kind: 'api', url: 'https://data.e-gov.go.jp/data/dataset' }
} as const satisfies Record<string, DatasetDef>;

/** 1回の実行に使うもの。テストでは、にせの通信相手と一時フォルダーに差し替える */
export interface DatasetEnv {
  /** 書き出し先（yukue/data） */
  dataDir: string;
  http: PoliteClient;
  /** http が書きかえていく通信の記録（state/http.json の中身） */
  httpState: HttpState;
  /** 始めたときの httpState の写し。今回さわったURLを見分けるのに使う */
  httpBefore: HttpState;
  now: Date;
  log: (msg: string) => void;
}

export function openEnv(dataDir: string, makeClient: (state: HttpState) => PoliteClient, now = new Date(), log: (msg: string) => void = msg => console.log(msg)): DatasetEnv {
  const httpState = loadState(dataDir).http;
  return { dataDir, http: makeClient(httpState), httpState, httpBefore: { ...httpState }, now, log };
}

/**
 * 取得先が、このコンピューターにファイルを渡さなかった（ファイルの代わりにサイトの画面が返ってきた、など）。
 * ほかの失敗と同じく記録するが、終了コードを 3 にして分ける（毎週の自動実行では、注意として知らせるだけにする）。
 */
export class NotServed extends Error {}

/** NotServed で止まったときの終了コード */
export const EXIT_NOT_SERVED = 3;

/** 取り込みの結果。失敗は例外で知らせる */
export interface Outcome {
  /** 受け取った件数（事業・データセット） */
  fetched: number;
  /** そのうち、手元になかったもの */
  added: number;
  /** 前回から変わっていなかったので、作り直さなかった */
  unchanged?: boolean;
  /**
   * 通信の記録（state/http.json）に残すURL。次の実行で「変わったか」を確かめたいものだけを入れる
   * （一覧のページのように毎回すべて読み直すものは、記録しても役に立たず、ファイルがふくらむだけなので入れない）
   */
  keep?: string[];
  /**
   * 通信の記録から消すURL。次の実行で、変わっていなくても取り直したいもの
   * （作ったデータに欠けがあり、もう一度作り直したいとき）。
   */
  forget?: string[];
}

/**
 * 1つのデータの取り込みを実行し、結果を記録して、終了コードを返す（成功 0、失敗 1、ファイルを渡してもらえなかった 3）。
 * 失敗したときは、データにも通信の記録にも触らず、失敗したことだけを記録する
 * （通信の記録を残すと、次の実行で「変わっていない」と見なして、作り直さなくなってしまう）。
 * 手で取り込むデータ（refresh: manual）の失敗は、記録にも残さず、画面と終了コードだけで知らせる。
 */
export async function runDataset(env: DatasetEnv, def: DatasetDef, dryRun: boolean, body: () => Promise<Outcome>): Promise<number> {
  const t0 = Date.now();
  const base = { id: def.id, name: def.name, kind: def.kind, url: def.url, checkedAt: env.now.toISOString() };
  let status: SourceStatus;
  let notServed = false;
  try {
    const out = await body();
    if (!dryRun) saveHttpState(env, out.keep ?? [], out.forget ?? []);
    status = { ...base, ok: true, fetched: out.fetched, added: out.added, ...(out.unchanged ? { unchanged: true } : {}), ms: Date.now() - t0 };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    notServed = e instanceof NotServed;
    status = { ...base, ok: false, fetched: 0, added: 0, error, ms: Date.now() - t0 };
    env.log(`  × ${def.name}: ${error}`);
  }
  if (dryRun) env.log('  --dry-run のため、書き出していません。');
  else if (!recordRun(env.dataDir, status, env.now)) env.log('  手で取り込むデータなので、失敗は実行の記録（runs/datasets.json）に残しません。記録は前回の取り込みのままです。');
  ciSummary(status, dryRun, env.now, notServed);
  return status.ok ? 0 : notServed ? EXIT_NOT_SERVED : 1;
}

/** いま手元にある件数（事業とデータセットの合計） */
function held(dataDir: string): number {
  const rs = readJson<Partial<RsIndexFile> | null>(join(dataDir, 'rs/index.json'), null);
  const catalog = readJson<Partial<CatalogFile> | null>(join(dataDir, 'catalog/datasets.json'), null);
  return (Array.isArray(rs?.projects) ? rs.projects.length : 0) + (Array.isArray(catalog?.items) ? catalog.items.length : 0);
}

/** 最後の取り込みのあと、手元にある件数（そのデータのファイルがなければ undefined） */
export function heldOf(dataDir: string, id: string): SourceStatus['held'] {
  if (id === DATASETS.rs.id) {
    const ix = readJson<Partial<RsIndexFile> | null>(join(dataDir, 'rs/index.json'), null);
    if (!Array.isArray(ix?.projects)) return undefined;
    const payees = readJson<Partial<RsPayeesFile> | null>(join(dataDir, 'rs/payees.json'), null);
    return { projects: ix.projects.length, ...(Array.isArray(payees?.items) ? { payees: payees.items.length } : {}) };
  }
  if (id === DATASETS.catalog.id) {
    const catalog = readJson<Partial<CatalogFile> | null>(join(dataDir, 'catalog/datasets.json'), null);
    return Array.isArray(catalog?.items) ? { datasets: catalog.items.length } : undefined;
  }
  return undefined;
}

const defOf = (id: string): DatasetDef | undefined => (Object.values(DATASETS) as DatasetDef[]).find(d => d.id === id);

/**
 * 実行の記録（runs/datasets.json）に、今回の結果を重ねる。もう片方のデータの記録は、前のまま残す。
 * 続けて失敗した回数と、最後に成功した日時も、前の記録から引きついで入れる。
 * 成功したときは、手元にある件数（held）を数え直す。失敗したときは、前の数を残す。
 * 手で取り込むデータ（refresh: manual）の失敗は記録せず、null を返す。
 */
export function recordRun(dataDir: string, status: SourceStatus, startedAt: Date, finishedAt = new Date()): RunReport | null {
  const def = defOf(status.id);
  if (def?.refresh === 'manual' && !status.ok) return null;
  const file = join(dataDir, 'runs/datasets.json');
  const read = readJson<RunReport | null>(file, null);
  const prev = read && Array.isArray(read.sources) ? read : null;
  const before = prev?.sources.find(s => s.id === status.id);
  const health = status.ok
    ? { failures: 0, lastOk: startedAt.toISOString() }
    : { failures: (before?.failures ?? 0) + 1, ...(before?.lastOk ? { lastOk: before.lastOk } : {}) };
  const counts = status.ok ? heldOf(dataDir, status.id) : before?.held;
  const entry: SourceStatus = { ...status, ...health, ...(def?.refresh ? { refresh: def.refresh } : {}), ...(counts ? { held: counts } : {}) };
  const sources = mergeReportSources(prev, Object.keys(DATASETS), [entry]);
  const report: RunReport = {
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    sources,
    totals: { fetched: sources.reduce((n, s) => n + s.fetched, 0), added: sources.reduce((n, s) => n + s.added, 0), items: held(dataDir) }
  };
  writeJson(file, report);
  return report;
}

/**
 * 実行の記録の、取り込み方（refresh）と手元にある件数（held）を、いまのファイルと定義から付け直す。通信はしない。
 * 取り込みの結果（ok・fetched・日時など）には触らない。記録がなければ null。
 */
export function recountRun(dataDir: string): { before: RunReport; after: RunReport } | null {
  const read = readJson<RunReport | null>(join(dataDir, 'runs/datasets.json'), null);
  if (!read || !Array.isArray(read.sources)) return null;
  const sources = read.sources.map(s => {
    const { refresh: _r, held: _h, ...rest } = s;
    const def = defOf(s.id);
    const counts = heldOf(dataDir, s.id);
    return { ...rest, ...(def?.refresh ? { refresh: def.refresh } : {}), ...(counts ? { held: counts } : {}) } satisfies SourceStatus;
  });
  return { before: read, after: { ...read, sources, totals: { ...read.totals, items: held(dataDir) } } };
}

/**
 * 通信の記録のうち、今回さわったURLで、keep に入っているものを保存する。forget に入っているURLの記録は消す。
 * 保存の直前に読み直して重ねる。取り込みには数分かかるので、そのあいだに毎日の収集などが書いた記録を、古い内容で上書きしないため。
 */
export function saveHttpState(env: DatasetEnv, keep: readonly string[], forget: readonly string[] = []): void {
  const wanted = new Set(keep);
  const touched = Object.entries(env.httpState).filter(([url, entry]) => wanted.has(url) && env.httpBefore[url] !== entry);
  if (!touched.length && !forget.length) return;
  const fresh = loadState(env.dataDir);
  const gone = forget.filter(url => url in fresh.http);
  if (!touched.length && !gone.length) return;
  for (const [url, entry] of touched) fresh.http[url] = entry;
  for (const url of gone) delete fresh.http[url];
  saveState(env.dataDir, fresh, env.now);
}

/**
 * すき間を入れないJSONで書く（画面が読み込む大きなファイル用）。書いたバイト数を返す。
 * 途中で止まっても壊れたファイルを残さないよう、別名で書いてから置き換える。
 */
export function writeCompact(file: string, value: unknown): number {
  mkdirSync(dirname(file), { recursive: true });
  const text = JSON.stringify(value) + '\n';
  const tmp = file + '.tmp';
  writeFileSync(tmp, text);
  renameSync(tmp, file);
  return Buffer.byteLength(text);
}

/**
 * GitHub Actions で動いているときは、実行のまとめのページに結果を出し、失敗を注意として目立たせる。
 * ファイルを渡してもらえなかったとき（notServed）の注意は、ワークフローのほうで1行だけ出すので、ここでは出さない。
 */
function ciSummary(s: SourceStatus, dryRun: boolean, now: Date, notServed: boolean): void {
  const file = envVar('GITHUB_STEP_SUMMARY');
  if (!file) return;
  const result = !s.ok ? `× ${(s.error ?? '').replace(/\s+/g, ' ')}` : s.unchanged ? '○ 前回から変更なし' : `○ 取得 ${count(s.fetched)}件 ・ 追加 ${count(s.added)}件`;
  try {
    appendFileSync(file, `### ゆくえ データの取り込み：${s.name}（${jstDate(now)}）\n\n${result}（${(s.ms / 1000).toFixed(1)}秒）${dryRun ? ' ／ 試運転（書き出しなし）' : ''}\n\n`);
  } catch { /* まとめが書けなくても、取り込みそのものは続ける */ }
  if (!s.ok && !notServed) console.log(`::warning title=取り込めなかったデータ::${s.name}: ${(s.error ?? '').replace(/\r?\n/g, ' ')}`);
}

/* ---------- 表示用 ---------- */

export const count = (n: number): string => n.toLocaleString('ja-JP');

/** バイト数を「1.2MB」「340KB」の形にする */
export function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}
