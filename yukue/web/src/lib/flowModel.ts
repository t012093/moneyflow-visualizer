/**
 * 流れ図に描く内容（列・項目・帯）を、予算のデータから組み立てる。
 * 図は2つ：全体（財源 → 一般会計 → 使いみち）と、使いみち1つの内訳（分野 → 内訳）。
 * どちらも、財務省が公表した数字だけで描く（内訳より先の、お金の受け取り手ごとの公表値はないので描かない）。
 */
import type { BudgetFile, DrillItem, FlowUse, ThemeId } from '../types.ts';
import { choOf, totalOf } from './format.ts';

export type NodeKind = 'src' | 'pool' | 'use' | 'item';

export interface FlowNode {
  id: string;
  name: string;
  /** 狭い画面で使う短い名前 */
  short?: string;
  /**
   * 兆円。データに正確な金額（exact.oku、億円）があれば、それを兆円にした値（丸めない。choOf）。
   * 図のラベル・説明の欄・表の金額と割合・1人あたりは、どれもこの値から出すので、億円の金額は公表の金額を億円に四捨五入したものになる
   */
  v: number;
  kind: NodeKind;
  theme?: ThemeId;
  /** 押すと内訳に進める */
  drill?: boolean;
  /** 内訳の図で、分野の中に占める割合（0〜1）。ラベルの金額の横に出す */
  share?: number;
}

export interface FlowCol {
  title: string;
  titleShort?: string;
  /** 見出しに金額も出す（一般会計の列） */
  showValue?: boolean;
  /** 図の見出しだけに添える説明（表のまとまりの名前には付けない）。headNoteShort は狭い図で使う */
  headNote?: string;
  headNoteShort?: string;
  nodes: FlowNode[];
}

export interface FlowLink {
  /** 出どころの項目ID */
  s: string;
  /** 行き先の項目ID */
  t: string;
  v: number;
  /** 帯の色にする分野。null は中立の色 */
  c: ThemeId | null;
}

export interface FlowModel {
  /** 'root'（全体）か、内訳を開いている使いみちのID */
  key: string;
  cols: FlowCol[];
  links: FlowLink[];
  /**
   * 内訳の図（分野 → 内訳）。ラベルはいつも内訳の柱の右に置き、内訳の名前を省かずに出す。
   * 狭い図では、分野の柱のラベルを省く（分野の名前と金額は、図の上の見出しに出している）
   */
  endLabels?: boolean;
}

export const POOL_ID = 'pool';

const hasDrill = (u: FlowUse): boolean => !!u.drill && u.drill.items.length > 0;

/** 全体：財源 → 一般会計 → 使いみち */
export function rootModel(budget: BudgetFile): FlowModel {
  return {
    key: 'root',
    cols: [
      {
        title: '財源（どこから）',
        titleShort: '財源',
        nodes: budget.src.map(s => ({ id: s.id, name: s.name, short: s.short, v: choOf(s), kind: 'src' as const }))
      },
      { title: '一般会計', showValue: true, nodes: [{ id: POOL_ID, name: '一般会計', v: totalOf(budget.fy), kind: 'pool' }] },
      {
        title: '使いみち（どこへ）',
        titleShort: '使いみち',
        nodes: budget.use.map(u => ({
          id: u.id,
          name: u.name,
          short: u.short,
          v: choOf(u),
          theme: u.theme,
          kind: 'use' as const,
          drill: hasDrill(u)
        }))
      }
    ],
    links: [
      ...budget.src.map(s => ({ s: s.id, t: POOL_ID, v: choOf(s), c: null })),
      ...budget.use.map(u => ({ s: POOL_ID, t: u.id, v: choOf(u), c: u.theme }))
    ]
  };
}

/** 内訳：分野 → 内訳。内訳のない使いみちなら null */
export function drillModel(budget: BudgetFile, id: string): FlowModel | null {
  const u = budget.use.find(x => x.id === id);
  if (!u || !u.drill || !hasDrill(u)) return null;
  const items = u.drill.items;
  const uv = choOf(u);
  return {
    key: u.id,
    endLabels: true,
    cols: [
      { title: '分野', nodes: [{ id: u.id, name: u.name, short: u.short, v: uv, theme: u.theme, kind: 'use' }] },
      {
        title: '内訳',
        // ラベルの割合は、全体ではなく分野の中の割合なので、図の見出しにそう書く
        headNote: `（${u.name}の中の割合）`,
        headNoteShort: `（${u.short ?? u.name}の中の割合）`,
        nodes: items.map(it => ({ id: it.id, name: it.name, v: choOf(it), theme: u.theme, kind: 'item' as const, share: uv > 0 ? choOf(it) / uv : 0 }))
      }
    ],
    links: items.map(it => ({ s: u.id, t: it.id, v: choOf(it), c: u.theme }))
  };
}

export function findNode(model: FlowModel, id: string): FlowNode | null {
  for (const c of model.cols) {
    const n = c.nodes.find(x => x.id === id);
    if (n) return n;
  }
  return null;
}

/** 内訳の項目IDから、それを持つ使いみちをさがす */
export function parentUseOf(budget: BudgetFile, itemId: string): FlowUse | null {
  return budget.use.find(u => !!u.drill && u.drill.items.some(i => i.id === itemId)) ?? null;
}

/** 内訳を開いたときに、はじめにえらぶ項目（いちばん大きい内訳。同じなら先の方）。内訳がなければ null */
export function largestItem(u: FlowUse): DrillItem | null {
  let best: DrillItem | null = null;
  for (const it of u.drill?.items ?? []) if (!best || it.v > best.v) best = it;
  return best;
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
