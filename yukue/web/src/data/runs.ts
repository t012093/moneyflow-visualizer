/**
 * 収集の記録を読む。
 *   ・大きなデータ（行政事業レビュー・国のデータの目録）を集めた記録（data/runs/datasets.json）を、要るときに読む
 *   ・政策の動きと補助金を集めた記録（data/runs/latest.json）は、起動のときに data/load.ts が読む。読めなかったときだけ、ここで読み直す
 *   ・2つの記録の、いまの状態（useRunRecords）。ホームの「データの新しさ」と「このサイトについて」が、同じものを使う
 * 形は runs/latest.json と同じ（RunReport）なので、形の確認は data/load.ts の cleanRun を使う。読めなかった理由の分け方は data/lazy.ts と同じ。
 * runs/datasets.json は lazy-files.json に入れてある（開発サーバーと npm run sync-data が、同じ一覧で配る）。
 */
import { useState } from 'react';
import { isAbsentReason } from '../lib/jgrantsFile.ts';
import type { RecordState, RunRecord } from '../lib/about.ts';
import type { RunReport } from '../types.ts';
import { LazyLoadError, loadCatalog, loadRsIndex, useLazy, type Lazy } from './lazy.ts';
import { cleanRun, DATA_FILES } from './load.ts';

export const DATASETS_RUN_PATH = 'runs/datasets.json';

async function fetchRun(path: string): Promise<RunReport> {
  let res: Response;
  try {
    res = await fetch(`${import.meta.env.BASE_URL}data/${path}`, { cache: 'no-cache' });
  } catch {
    throw new LazyLoadError('failed', 'サーバーにつながりませんでした');
  }
  if (res.status === 404) throw new LazyLoadError('absent', 'この記録は、まだありません');
  if (!res.ok) throw new LazyLoadError('failed', `サーバーの応答が ${res.status} でした`);
  // ファイルがないときに、サイトの最初のページ（HTML）を返す置き場所もある。JSON でなければ「ない」とみなす
  if ((res.headers.get('content-type') ?? '').includes('text/html')) throw new LazyLoadError('absent', 'この記録は、まだありません');
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new LazyLoadError('shape', 'JSON として読めませんでした');
  }
  const run = cleanRun(body);
  if (!run) throw new LazyLoadError('shape', '中身の形が、想定とちがいます');
  return run;
}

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
const latestRun = remembered(DATA_FILES.run);

/** 大きなデータを集めた記録 */
export const loadDatasetsRun = (): Promise<RunReport> => datasetsRun.load();
/** 政策の動きと補助金を集めた記録を、読み直す（起動のときに読めなかったときの「もう一度読み込む」） */
export const reloadLatestRun = (): Promise<RunReport> => latestRun.load();

/** テスト用：覚えているものを捨てる */
export function resetDatasetsRun(): void {
  datasetsRun.reset();
  latestRun.reset();
}

/** 読み込む前の約束（ずっと待つ）。押されるまで読まないものに使う */
const never = (): Promise<never> => new Promise<never>(() => undefined);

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
 * 2つの収集の記録の、いまの状態。読めなかった（まだない）記録には、もう一度読む retry を付ける。
 * run と missing は、起動のときに読んだもの（data/load.ts の data.run と data.missing）
 */
export function useRunRecords(run: RunReport | null, missing: readonly { path: string; reason: string }[]): RunRecords {
  const [again, setAgain] = useState(false);
  const latest = useLazy(again ? reloadLatestRun : never, again ? 'runs/latest' : 'runs/latest-boot');
  const datasets = useLazy(loadDatasetsRun, 'runs/datasets');
  let updates: RunRecords['updates'];
  if (run) updates = { state: 'ready', report: run };
  else if (again) updates = recordOf(latest);
  else {
    const miss = missing.find(m => m.path === DATA_FILES.run);
    const state: RecordState = miss && isAbsentReason(miss.reason) ? 'absent' : 'failed';
    updates = { state, report: null, retry: () => setAgain(true) };
  }
  return { updates, datasets: recordOf(datasets) };
}

/**
 * 大きなデータの、いま載せている数（事業の数・目録の件数）。収集の記録から数が分からないとき
 * （直近の収集が失敗した、記録が読めない）だけ、データのファイルそのものを読んで数える。need が false の間は読まない
 */
const countProjects = (): Promise<number> => loadRsIndex().then(ix => ix.totals.projects);
const countDatasets = (): Promise<number> => loadCatalog().then(c => c.items.length);

export function useServedCount(kind: 'rs' | 'catalog', need: boolean): Lazy<number> {
  const load = kind === 'rs' ? countProjects : countDatasets;
  return useLazy(need ? load : never, need ? `served-${kind}` : `served-${kind}-wait`);
}
