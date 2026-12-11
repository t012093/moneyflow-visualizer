/**
 * お金の流れの、えらんだ項目とアドレス（#flow/項目）の決まり。画面に依らないので、ここにまとめてテストする。
 *
 *   ・#flow/財源・#flow/一般会計・#flow/分野 は、全体の図でその項目をえらんだ状態。#flow/内訳 は、その分野の内訳の図でその内訳をえらんだ状態
 *   ・同じ図の中でえらび直したときは、アドレスを書きかえるだけ（履歴は積まない：store.setArg）
 *   ・内訳を開く・全体に戻るときは、履歴を積む（store.go）。ブラウザの「戻る」で、ひとつ前の図に戻れる
 *   ・内訳を開いたときは、いちばん大きい内訳をえらぶ。こうすると、内訳の図はいつも #flow/内訳 のアドレスを持ち、
 *     「戻る」で全体の図（#flow/分野）に戻れる
 *   ・内訳の図では分野そのものをえらばない（分野の柱を押すと全体の図に戻る）。#flow/分野 は全体の図のアドレスだから
 *   ・チャットやほかの画面が内訳を開くとき（store.selectFlow(分野, { drill: true })）も、同じ breakdownPatch を使う。
 *     サーバーのAIの操作（show_flow・show_on_screen の flow）も、この形で届く
 */
import { textArg } from '../state/route.ts';
import type { BudgetFile } from '../types.ts';
import { largestItem, type FlowNode } from './flowModel.ts';

/** store.go('flow', …) に渡す書きかえ。表と図の切り替え（mode）は、そのまま残す */
export interface FlowNavPatch {
  path: string[];
  sel: string;
  arg: string;
}

/** 項目をえらんだときのアドレスの「そのさき」 */
export const selectionArg = (id: string): string => textArg(id);

/** 分野の内訳を開く。いちばん大きい内訳をえらぶ。内訳のない分野や知らないIDなら null */
export function breakdownPatch(budget: BudgetFile, id: string): FlowNavPatch | null {
  const u = budget.use.find(x => x.id === id);
  const first = u ? largestItem(u) : null;
  if (!u || !first) return null;
  return { path: [u.id], sel: first.id, arg: selectionArg(first.id) };
}

/** 内訳の図から全体に戻る。開いていた分野をえらぶ */
export function wholePatch(openId: string): FlowNavPatch {
  return { path: [], sel: openId, arg: selectionArg(openId) };
}

/** 図の項目を押したときにすること：えらぶ ／ 内訳を開く ／ 全体の図に戻る */
export type PickAction = 'select' | 'open' | 'whole';

/**
 * 図の項目を押したとき。
 *   ・全体の図で、えらんである分野（内訳あり）をもう一度押すと、内訳を開く
 *   ・内訳の図の分野の柱は、全体の図に戻ってその分野をえらぶ（#flow/分野 は全体の図のアドレスなので、内訳の図のまま分野をえらぶと、
 *     アドレスと見えている図が食いちがう）
 *   ・ほかは、えらぶだけ
 */
export function pickAction(isRoot: boolean, node: Pick<FlowNode, 'id' | 'kind' | 'drill'>, selId: string | null): PickAction {
  if (isRoot) return node.drill && node.id === selId ? 'open' : 'select';
  return node.kind === 'use' ? 'whole' : 'select';
}

/**
 * 押すと、えらぶのではなく別のことをする項目の、読み上げに足す説明。なければ null。
 * 図の柱・表の行・分野の色のボタンは、どれも同じ pickAction で動くので、説明もここで1つに決める
 * （説明のある項目は「えらんでいるか」を伝えない。押してもえらぶのではないため）
 */
export function pickNote(isRoot: boolean, node: Pick<FlowNode, 'id' | 'kind' | 'drill'>): string | null {
  return pickAction(isRoot, node, null) === 'whole' ? '押すと全体の図に戻ります' : null;
}

/** 画面の上下の範囲（ナビやタブを除いた、見えている帯） */
export interface Band {
  top: number;
  bottom: number;
}

/**
 * 外から来たとき、図まで動かす必要があるか。図の上端が見えていて、図の大部分（見える高さの6割、
 * 図がそれより低ければ図の全部）が見えているなら動かさない（パソコンの広い画面で、むだに動かさないため）
 */
export function needsReveal(card: Band, view: Band): boolean {
  if (card.top < view.top || card.top >= view.bottom) return true;
  const shown = Math.min(card.bottom, view.bottom) - card.top;
  const want = Math.min(card.bottom - card.top, (view.bottom - view.top) * 0.6);
  return shown + 0.5 < want;
}

/**
 * 図とえらんだ項目を見せるために、ページを縦にどれだけ動かすか（px。下へ動かすと正）。動かさなくてよければ 0。
 *   ・図の上端（階層と、分野の大きさの見出し）が見えていて、図の大部分が見えていて、えらんだ項目も見えていれば動かさない
 *   ・動かすときは、図の上端をナビのすぐ下（margin）に合わせる
 *   ・それでもえらんだ項目が下に切れるなら、項目が画面の下端に入るところまで動かす（項目の上端は切らない）
 * item が null なら、図だけを見る（説明の欄の一部を見せるときにも使う）
 */
export function revealDelta(card: Band, item: Band | null, view: Band, margin = 8): number {
  const itemSeen = !item || (item.top >= view.top && item.bottom <= view.bottom);
  if (!needsReveal(card, view) && itemSeen) return 0;
  let d = card.top - view.top - margin;
  if (item && item.bottom - d > view.bottom - margin) d = item.bottom - view.bottom + margin;
  if (item && item.top - d < view.top + margin) d = item.top - view.top - margin;
  return Math.round(d);
}
