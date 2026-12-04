/**
 * 収集の記録を読む。
 *   ・大きなデータ（行政事業レビュー・国のデータの目録）を集めた記録（data/runs/datasets.json）を、要るときに読む
 *   ・政策の動きと補助金を集めた記録（data/runs/latest.json）は、起動のときに data/load.ts が読む（起動のあとに届くこともある）。
 *     読めなかったときの「もう一度読み込む」も、ほかの必須でないファイルと同じ道（store.retryFile → App.tsx）で読み直す
 *   ・2つの記録の、いまの状態（useRunRecords）。ホームの「データの新しさ」と「このサイトについて」が、同じものを使う
 * 形は runs/latest.json と同じ（RunReport）なので、形の確認は data/load.ts の cleanRun を使う。読めなかった理由の分け方は data/lazy.ts と同じ。
 * runs/datasets.json は lazy-files.json に入れてある（開発サーバーと npm run sync-data が、同じ一覧で配る）。
 */
import type { RunRecord } from '../lib/about.ts';
import type { RunReport, SourceStatus } from '../types.ts';
import { useLazy, type Lazy } from './lazy.ts';
import { BOOT_LIMITS, cleanRun, fetchJsonWithin, fileStatus, LOAD_TEXT, LoadError, tracked, type AppData } from './load.ts';

export const DATASETS_RUN_PATH = 'runs/datasets.json';

/** 記録を1つ読む（小さなファイルなので、待つ長さは起動のときと同じ） */
const fetchRun = (path: string): Promise<RunReport> =>
  tracked(async () => {
    const run = cleanRun(await fetchJsonWithin(path, BOOT_LIMITS));
    if (!run) throw new LoadError('shape', LOAD_TEXT.shape);
    return run;
  });

/** 一度読めたものは覚えておく（失敗したものは覚えず、もう一度ためせる） */
function remembered(path: string): { load: () => Promise<RunReport>; reset: () => void } {
  let pending: Promise<RunReport> | null = null;
  return {
    load: () => {
      if (pending) return pending;
      const p = fetchRun(path);
      pending = p;
      p.catch(() => {
        if (pending === p) pending = null;
      });
      return p;
    },
    reset: () => {
      pending = null;
    }
  };
}

const datasetsRun = remembered(DATASETS_RUN_PATH);

/** 大きなデータを集めた記録 */
export const loadDatasetsRun = (): Promise<RunReport> => datasetsRun.load();

/** テスト用：覚えているものを捨てる */
export function resetDatasetsRun(): void {
  datasetsRun.reset();
}

/** 要るときに読んだものの状態を、記録の状態にする */
function recordOf(lazy: Lazy<RunReport>): RunRecord & { retry?: () => void } {
  if (lazy.status === 'loading') return { state: 'loading', report: null };
  if (lazy.status === 'ready') return { state: 'ready', report: lazy.value };
  return { state: lazy.kind === 'absent' ? 'absent' : 'failed', report: null, retry: lazy.retry };
}

export interface RunRecords {
  /** 政策の動きと補助金（runs/latest.json） */
  updates: RunRecord & { retry?: () => void };
  /** 大きなデータ（runs/datasets.json） */
  datasets: RunRecord & { retry?: () => void };
}

/**
 * 政策の動きと補助金を集めた記録の、いまの状態。起動のときに読んだもの（data/load.ts の data.run）と、
 * その読み込みの状態（まだ届いていない：waiting、読めなかった・まだない：missing の kind）から決める。
 * 読めなかった（まだない）ときは、そのファイルだけを読み直す retry を付ける（store.retryFile。読めれば data.run に入る）
 */
export function latestRecord(data: Pick<AppData, 'run' | 'missing' | 'waiting'>, retry: () => void): RunRecords['updates'] {
  const s = fileStatus(data, 'run');
  if (s.state === 'waiting') return { state: 'loading', report: null };
  if (s.state === 'missing') return { state: s.file.kind === 'absent' ? 'absent' : 'failed', report: null, retry };
  return data.run ? { state: 'ready', report: data.run } : { state: 'absent', report: null, retry };
}

/** 2つの収集の記録の、いまの状態。読めなかった（まだない）記録には、もう一度読む retry を付ける */
export function useRunRecords(data: Pick<AppData, 'run' | 'missing' | 'waiting'>, retry: () => void): RunRecords {
  const datasets = useLazy(loadDatasetsRun, 'runs/datasets');
  return { updates: latestRecord(data, retry), datasets: recordOf(datasets) };
}

/** 大きなデータの記録の、情報源のID（収集システムの登録名） */
export const RS_SOURCE_ID = 'rs';
export const CATALOG_SOURCE_ID = 'catalog';

/** 手元にある件数の種類（runs/datasets.json の held） */
export type HeldKey = keyof NonNullable<SourceStatus['held']>;

/**
 * いま載せている件数。収集の記録の held（最後に取り込みに成功したあとの件数。失敗した回も前の数のまま残る）から読む。
 * held のない古い記録では、取り込みに成功した回の fetched（行政事業レビューは事業の数、目録はデータセットの数）を使う。
 * どちらからも分からなければ null（大きなファイルを読んで数えることはしない）
 */
export function heldCount(s: SourceStatus | null | undefined, key: HeldKey): number | null {
  if (!s) return null;
  const held = s.held?.[key];
  if (held != null) return held;
  if (s.held) return null;
  const old: Partial<Record<HeldKey, string>> = { projects: RS_SOURCE_ID, datasets: CATALOG_SOURCE_ID };
  return s.ok && old[key] === s.id ? s.fetched : null;
}

/**
 * 大きなデータの記録の表の「掲載中」。手元の件数（held の事業かデータセット。直近の取り込みが失敗しても、前の数のまま）が
 * 分かればそれを使う（同じページの札と同じ数）。held の無い記録は、取れた回の件数。どちらも分からなければ null（「―」と出す）
 */
export function listedCount(s: SourceStatus): number | null {
  return heldCount(s, 'projects') ?? heldCount(s, 'datasets') ?? (!s.held && s.ok ? s.fetched : null);
}
