/**
 * 開いたもの・出した残りを、このタブを開いているあいだ覚えておく（ほかの画面へ行って戻っても、同じ高さ・同じ所で読めるように）。
 *   useKept   … 名前ごとに、開いているか
 *   useOpened … それに加えて、アドレス・チャットの答え・ほかの画面のリンクが、その行を指して来たら（store の reveal）、開いて見せる
 */
import { useState } from 'react';
import { useUi } from '../state/context.ts';
import type { UiState } from '../state/store.ts';

const kept = new Map<string, boolean>();

/** first は、まだ開け閉めしていないときの形（はじめから開いておくもの） */
export function useKept(name: string, first = false): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => kept.get(name) ?? first);
  const set = (v: boolean): void => {
    kept.set(name, v);
    setOn(v);
  };
  return [on, set];
}

type Reveal = NonNullable<UiState['reveal']>;

/** 指されて開いたものを、読む人が閉じたときの、何回めに指されたか（同じ「指した」のあいだは、閉じたまま） */
const shut = new Map<string, number>();

/**
 * はじめから開いておいた行を、覚える。読んでいるうちに日が変わって、行がほかの並びへ移っても（政策の動きの「これから始まること」から
 * 「もう始まったこと」へ）、開いたままにするため。もう開け閉めしていれば、何もしない
 */
export function keepOpen(name: string): void {
  if (!kept.has(name)) kept.set(name, true);
}

/** 開いているかと、開け閉めする関数（開いたかどうかを返す）。hit は、指されたのが、これか（行そのものか、たたんだ中の行か） */
export function useOpened(name: string, hit: (r: Reveal) => boolean, first = false): [boolean, () => boolean] {
  const { reveal } = useUi();
  const n = reveal && hit(reveal) ? reveal.n : 0;
  const [on, setOn] = useKept(name, first);
  const [seen, setSeen] = useState(() => shut.get(name) ?? 0);
  const open = on || (n > 0 && seen !== n);
  const toggle = (): boolean => {
    if (n) {
      shut.set(name, n);
      setSeen(n);
    }
    setOn(!open);
    return !open;
  };
  return [open, toggle];
}
