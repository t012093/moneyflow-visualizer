/**
 * お金の流れの表に並べる内容（まとまりと項目）を、予算のデータから組み立てる。
 * 表は2つ：全体（財源・一般会計・使いみち）と、使いみち1つの内訳（分野・内訳）。
 * どちらも、財務省が公表した数字だけ（内訳より先の、お金の受け取り手ごとの公表値はないので出さない）。
 */
import type { BudgetFile, FlowUse, ThemeId } from '../types.ts';
import { amountParts, choOf, totalOf, type AmountParts } from './format.ts';

export type NodeKind = 'src' | 'pool' | 'use' | 'item';

export interface FlowNode {
  id: string;
  name: string;
  /**
   * 兆円。データに正確な金額（exact.oku、億円）があれば、それを兆円にした値（丸めない。choOf）。
   * 図と表の金額・割合・1人あたりは、どれもこの値から出すので、億円の金額は公表の金額を億円に四捨五入したものになる
   */
  v: number;
  /** 兆円・億円での金額のことば（lib/format.ts の amountParts）。公表の金額が無い項目は、v から億円を作らず、丸めた兆円のまま */
  words: AmountParts;
  kind: NodeKind;
  theme?: ThemeId;
  /** 内訳の、分野の中に占める割合（0〜1） */
  share?: number;
}

export interface FlowCol {
  title: string;
  nodes: FlowNode[];
}

export interface FlowModel {
  /** 'root'（全体）か、使いみちのID */
  key: string;
  cols: FlowCol[];
}

export const POOL_ID = 'pool';

/** 全体：財源・一般会計・使いみち */
export const rootModel = (budget: BudgetFile): FlowModel => ({
  key: 'root',
  cols: [
    { title: '財源（どこから）', nodes: budget.src.map(s => ({ id: s.id, name: s.name, v: choOf(s), words: amountParts(s), kind: 'src' as const })) },
    { title: '一般会計', nodes: [{ id: POOL_ID, name: '一般会計', v: totalOf(budget.fy), words: amountParts({ v: budget.fy.total, exact: budget.fy.exact }), kind: 'pool' }] },
    { title: '使いみち（どこへ）', nodes: budget.use.map(u => ({ id: u.id, name: u.name, v: choOf(u), words: amountParts(u), theme: u.theme, kind: 'use' as const })) }
  ]
});

/** 内訳：分野・内訳。内訳のない使いみちなら null */
export function drillModel(budget: BudgetFile, id: string): FlowModel | null {
  const u = budget.use.find(x => x.id === id);
  if (!u?.drill?.items.length) return null;
  const uv = choOf(u);
  return {
    key: u.id,
    cols: [
      { title: '分野', nodes: [{ id: u.id, name: u.name, v: uv, words: amountParts(u), theme: u.theme, kind: 'use' }] },
      { title: '内訳', nodes: u.drill.items.map(it => ({ id: it.id, name: it.name, v: choOf(it), words: amountParts(it), theme: u.theme, kind: 'item' as const, share: uv > 0 ? choOf(it) / uv : 0 })) }
    ]
  };
}

/** 内訳の項目IDから、それを持つ使いみちをさがす */
export function parentUseOf(budget: BudgetFile, itemId: string): FlowUse | null {
  return budget.use.find(u => !!u.drill && u.drill.items.some(i => i.id === itemId)) ?? null;
}

/** 主要経費の名前の組（順と重なりを無視して、同じかどうかをくらべるための形） */
const catsKey = (cats: readonly string[] | undefined): string => [...new Set((cats ?? []).filter(Boolean))].sort().join('\u0000');

/**
 * 分野のすべての内訳が、同じ主要経費（cats）を指しているか。そうなら、その主要経費（防衛：防衛関係費）。
 * 内訳が2つ以上あり、どれも同じで空でないときだけ返す。事業の一覧は、内訳ごとではなく分野に1回だけ出す
 */
export function sharedCats(u: FlowUse): string[] | null {
  const items = u.drill?.items ?? [];
  if (items.length < 2) return null;
  const first = catsKey(items[0]?.cats);
  if (!first || !items.every(i => catsKey(i.cats) === first)) return null;
  return [...new Set((items[0]?.cats ?? []).filter(Boolean))];
}

/**
 * えらんだ項目の説明に出す、事業の一覧の主要経費。出さないときは null。
 *   ・分野：すべての内訳が同じ主要経費を指すときだけ（防衛）
 *   ・内訳：その内訳の主要経費。分野ですでに出すとき（防衛）と、主要経費がないとき（国債費・地方交付税・予備費）は出さない
 */
export function projectCatsOf(budget: BudgetFile, node: { id: string; kind: NodeKind }): string[] | null {
  if (node.kind === 'use') {
    const u = budget.use.find(x => x.id === node.id);
    return u ? sharedCats(u) : null;
  }
  if (node.kind !== 'item') return null;
  const parent = parentUseOf(budget, node.id);
  const item = parent?.drill?.items.find(i => i.id === node.id);
  if (!parent || !item) return null;
  if (sharedCats(parent)) return null;
  const cats = [...new Set((item.cats ?? []).filter(Boolean))];
  return cats.length ? cats : null;
}
