/**
 * 起動のあとに届くファイル（load.ts の waiting。必須でないもの）の、いまを言うための小さな決まり（React に依らない）。
 * 画面の1行（components/FileNote.tsx）も、さがす（views/SearchView.tsx）も、チャットの答え（chat/）も、ここから読む。
 *   待っている　：まだ届いていない（読み込みを続けている）
 *   読めなかった：届いたが読めなかった。置かれていない（404・ページが返った）ものも、load.ts が読めなかったものにする（見に来た人には同じ）。
 *   　　　　　　　置かれていない印（absent）は、いまの load.ts は出さない（出たときは、これまでどおり入れない）
 */
import { DATA_NAMES } from '../lib/about.ts';
import { jgrantKey, type WatchState } from '../lib/watch.ts';
import { fileStatus, type OptionalKey } from './load.ts';

/** 部品が要るファイルのうち、待っているものと、読めなかったもの（置かれていないものは入れない） */
export function fileWaits(data: Parameters<typeof fileStatus>[0], keys: readonly OptionalKey[]): { waiting: OptionalKey[]; failed: OptionalKey[] } {
  const waiting: OptionalKey[] = [];
  const failed: OptionalKey[] = [];
  for (const k of keys) {
    const s = fileStatus(data, k);
    if (s.state === 'waiting') waiting.push(k);
    else if (s.state === 'missing' && s.file.kind !== 'absent') failed.push(k);
  }
  return { waiting, failed };
}

/** ファイル1つが、まだ言い切れない状態か（待っている：waiting／読めなかった：failed）。読めた・置かれていないときは null */
export function fileUnsure(data: Parameters<typeof fileStatus>[0], key: OptionalKey): 'waiting' | 'failed' | null {
  const { waiting, failed } = fileWaits(data, [key]);
  return waiting.length ? 'waiting' : failed.length ? 'failed' : null;
}

/** ふつうの名前を「・」でつなぐ（「締切と予定・受付中の補助金」） */
export const fileNames = (keys: readonly OptionalKey[]): string => keys.map(k => DATA_NAMES[k]).join('・');

/**
 * ウォッチの「前回からの変化」が、言い切るのに要るファイル。追っている案件があれば案件のファイル、
 * 待ち受けか補助金の締切があれば補助金のファイル（待ち受けに合うものに、受付中の補助金も入る）
 */
export function watchNeeds(w: WatchState): OptionalKey[] {
  const out: OptionalKey[] = [];
  if (w.matters.length) out.push('matters');
  if (w.conds.length || w.deadlines.some(d => d.key.startsWith(jgrantKey('')))) out.push('jgrants');
  return out;
}
