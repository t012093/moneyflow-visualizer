/**
 * お金の流れの、どのページか（アドレス #flow/項目 から）。画面に依らないので、ここにまとめてテストする。
 *
 *   ・#flow と #flow/pool は、国の予算の全体
 *   ・#flow/使いみち・#flow/内訳・#flow/財源 は、その項目だけのページ（内訳のページは、親の使いみちも言う）
 *   ・どのページかはアドレスだけで決まる。ほかの所には覚えない（開き直しても、戻っても、同じページになる）
 */
import { vatDescOn } from '../../../shared/vatRate.ts';
import type { BudgetFile, DrillItem, FlowSource, FlowUse } from '../types.ts';
import { amountAndChangeSources, officialTerm, popSource, splitLead, type SourceRef } from './flowDetail.ts';
import { parentUseOf, POOL_ID, type NodeKind } from './flowModel.ts';
import { amountParts, choOf, totalOf, type AmountParts } from './format.ts';

export type FlowPage =
  | { kind: 'whole' }
  | { kind: 'use'; use: FlowUse }
  | { kind: 'item'; use: FlowUse; item: DrillItem }
  | { kind: 'src'; source: FlowSource };

/** 項目のID（空なら全体）から。予算に無い項目なら null */
export function flowPageOf(budget: BudgetFile, id: string): FlowPage | null {
  if (!id || id === POOL_ID) return { kind: 'whole' };
  const use = budget.use.find(u => u.id === id);
  if (use) return { kind: 'use', use };
  const source = budget.src.find(s => s.id === id);
  if (source) return { kind: 'src', source };
  const parent = parentUseOf(budget, id);
  const item = parent?.drill?.items.find(i => i.id === id);
  return parent && item ? { kind: 'item', use: parent, item } : null;
}

/** ページの項目：IDと種類（出典・増減・推移を引くとき）、名前、金額（兆円。正確な金額）と、そのことば */
export interface PageItem {
  id: string;
  kind: NodeKind;
  name: string;
  cho: number;
  /** 兆円・億円での金額のことば（公表の金額が無ければ、丸めた兆円のまま） */
  words: AmountParts;
}

export function pageItem(budget: BudgetFile, page: FlowPage): PageItem {
  switch (page.kind) {
    case 'whole':
      return { id: POOL_ID, kind: 'pool', name: '一般会計', cho: totalOf(budget.fy), words: amountParts({ v: budget.fy.total, exact: budget.fy.exact }) };
    case 'use':
      return { id: page.use.id, kind: 'use', name: page.use.name, cho: choOf(page.use), words: amountParts(page.use) };
    case 'item':
      return { id: page.item.id, kind: 'item', name: page.item.name, cho: choOf(page.item), words: amountParts(page.item) };
    case 'src':
      return { id: page.source.id, kind: 'src', name: page.source.name, cho: choOf(page.source), words: amountParts(page.source) };
  }
}

/**
 * 見出しの、名前のあとに小さく添えることば：正式な名前（社会保障 → 社会保障関係費）。
 * 使いみちの長い名前が「産業・エネルギー（食料・エネルギー・中小企業）」のように名前に説明を足したものなら、そのかっこの中
 */
export function pageTerm(budget: BudgetFile, page: FlowPage): string | null {
  if (page.kind === 'whole') return null;
  if (page.kind === 'use') {
    const { name, long } = page.use;
    if (long.startsWith(`${name}（`) && long.endsWith('）')) return long.slice(name.length + 1, -1);
  }
  return officialTerm(budget, pageItem(budget, page));
}

/**
 * 項目のページの、金額の下の説明：使いみちは、はじめに見せる所だけ（のこりは、10年の推移のまとまりに）。財源は、使いみちが法律で決まっていれば、その決まりも。
 * 消費税の税率は、画面の日の率で言う（yukue/shared/vatRate.ts）
 */
export function pageLead(page: Exclude<FlowPage, { kind: 'whole' }>, today: string): string {
  if (page.kind === 'use') return splitLead(page.use.desc).lead;
  return page.kind === 'item' ? page.item.desc : vatDescOn(page.source.desc, today) + (page.source.rule?.text ?? '');
}

/** ページの出典：金額と増減と、1人あたりの金額に使った人口を、どの資料のどこからとったか */
export function originOf(budget: BudgetFile, page: FlowPage): SourceRef[] {
  const pop = popSource(budget);
  return [...amountAndChangeSources(budget, pageItem(budget, page)), ...(pop ? [{ source: pop, where: `1人あたりの金額に使った人口。${pop.where ?? budget.fy.popNote}` }] : [])];
}

/**
 * ページの題と、読み上げる画面の名前に使う、項目の名前（「社会保障（社会保障関係費）」。同じ名前の項目が2つあるので、正式な名前も）。
 * 全体と、予算に無い項目は null（画面の名前だけ）
 */
export function flowTitle(budget: BudgetFile, id: string): string | null {
  const page = flowPageOf(budget, id);
  if (!page || page.kind === 'whole') return null;
  const term = pageTerm(budget, page);
  return pageItem(budget, page).name + (term ? `（${term}）` : '');
}
