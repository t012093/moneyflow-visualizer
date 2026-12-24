/** ウォッチの画面の部品が、いっしょに使うもの */
import type { Undo } from '../Undo.tsx';

export interface WatchPart {
  /** 外した行と「もどす」（画面に1つ） */
  undo: Undo;
  /** 画面の中の要素まで動かして、フォーカスを移す（このあと描かれる要素は、描き終えてから） */
  focusLater: (id: string) => void;
}

/** 受付中の補助金のファイルを待っている・読めなかった（読めたときは null） */
export type GrantsUnsure = 'waiting' | 'failed' | null;
