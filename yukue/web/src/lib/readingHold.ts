/**
 * 起動のあとに届いたファイルで中身が伸び縮みしたとき、読んでいる所を動かさないために、スクロールをどれだけ足し引きするか
 * （測るのは App.tsx の holdPlace。ここは、測った結果から決めるだけ）。
 *   ・フォーカスしている要素が本文の見えている所にあれば（打っている欄など）、その要素の動いた分。ページのいちばん上にいても合わせる
 *   ・そうでなければ、読む位置の左・まんなか・右で測った目印の動いた分。ただし、ページのいちばん上にいるときは動かさない
 *     （題や件数など、ページの頭を見ている。ブラウザーのスクロールの固定も、いちばん上では働かない。
 *     指が少し触れた程度のスクロールも、いちばん上のうち：どこまでかは App.tsx の TOP_PX）
 *   ・段組みで、目印ごとに動いた分がちがうとき（左の段だけが伸びたなど）は、読む人が最後にポインターやホイールを使った所の段に合わせる。
 *     その所が分からないとき・どの段にも当たらないときは、動かさない（どちらの段を読んでいるか分からないのに、片方を動かさない）。
 *     本文のはば全体が変わるとき（「AIに聞く」をとなりに開く・閉じる。lead）は、ポインターはメニューのボタンの上にあって手がかりにならず、
 *     動かさないと、読んでいる所が大きくずれるので、本文の段（いちばん左の目印）に合わせる
 */

/** 目印1つぶんの測った結果 */
export interface HoldMark {
  /** 目印が画面の上で動いた分（px。下へ動いたら正）。目印も入れ物も消えていたら null */
  moved: number | null;
  /** 目印の段の、画面の上の横の範囲（px） */
  left: number;
  right: number;
}

export interface HoldWhere {
  /** 目印が、フォーカスしている要素か（本文の見えている所にあるとき） */
  focused: boolean;
  /** 測りはじめたとき、ページのいちばん上（ほんの少し動いただけの所も）にいたか */
  atTop: boolean;
  /** 読む人が最後にポインターやホイールを使った所の横の位置（分からなければ null） */
  pointerX: number | null;
  /** 動いた分が段ごとにちがうとき、ポインターの所ではなく、本文の段（はじめの目印。いちばん左）に合わせるか */
  lead?: boolean;
}

/** 目印どうしの動いた分が、これ以下の差なら「同じだけ動いた」とする（小数の丸めのちがい） */
const SAME_PX = 1;

/** スクロールに足す分（px）。動かさないときは 0 */
export function holdScroll(marks: readonly HoldMark[], where: HoldWhere): number {
  if (where.atTop && !where.focused) return 0;
  const known = marks.filter((m): m is HoldMark & { moved: number } => m.moved !== null && Number.isFinite(m.moved));
  const moved = sameMove(known) ?? (where.lead ? (known[0]?.moved ?? 0) : columnMove(known, where.pointerX));
  return Math.abs(moved) >= 1 ? moved : 0;
}

/** 目印がそろって動いた分（目印が無い・そろっていなければ null） */
function sameMove(marks: readonly (HoldMark & { moved: number })[]): number | null {
  const first = marks[0];
  if (!first) return null;
  const moves = marks.map(m => m.moved);
  return Math.max(...moves) - Math.min(...moves) <= SAME_PX ? first.moved : null;
}

/** 動いた分が段ごとにちがうとき：ポインターのある段の分（分からない・どの段にも当たらない・その段の中でもそろっていなければ 0） */
function columnMove(marks: readonly (HoldMark & { moved: number })[], x: number | null): number {
  if (x === null || !Number.isFinite(x)) return 0;
  return sameMove(marks.filter(m => m.left <= x && x <= m.right)) ?? 0;
}
