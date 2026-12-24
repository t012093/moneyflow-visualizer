/**
 * Jグランツの補助金のファイル（programs/jgrants.json）の状態。
 * このファイルは必須ではないので、起動のときに届かなくても・読めなくても画面は出る（data/load.ts）。届けば、あとから入る。
 * 「制度をさがす」は、まだ届いていない・読めなかった・集めたが受付中のものがない・1件もない、を分けて伝える。
 * 読み直し（「もう一度読み込む」）は、ほかの必須でないファイルと同じく、そのファイルだけを決まった時間のうちに読む
 * （data/load.ts の fetchOptional。store.retryFile から）。
 */
import type { FileStatus } from '../data/load.ts';
import type { JGrantsFile } from '../types.ts';

export type JGrantsState =
  | { kind: 'waiting' }
  | { kind: 'missing'; reason: string }
  | { kind: 'empty'; file: JGrantsFile }
  | { kind: 'none-open'; file: JGrantsFile; total: number }
  | { kind: 'ok'; file: JGrantsFile };

/**
 * いまの状態。waiting はまだ届いていないとき、missing はファイルが読めなかったとき（置かれていないときも）、
 * empty は1件もないとき、none-open は受付中のものがないとき
 */
export function jgrantsState(file: JGrantsFile, status: FileStatus, openCount: number): JGrantsState {
  if (status.state === 'waiting') return { kind: 'waiting' };
  if (status.state === 'missing') return { kind: 'missing', reason: status.file.reason };
  if (!file.items.length) return { kind: 'empty', file };
  if (!openCount) return { kind: 'none-open', file, total: file.items.length };
  return { kind: 'ok', file };
}
