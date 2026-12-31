/**
 * ナビの決まりごと（画面を持たない部分）。
 *   ・どのナビの項目に「いまここ」の印を付けるか（事業と支出先・事業・支出先は「お金の流れ」の下、など）
 *   ・ページの題（ブラウザーのタブと履歴に出る）
 *   ・虫めがねが、さがす画面を開くか、その画面の欄へ移るか
 */
import { SITE_TITLE, VIEW_NAMES, type ViewId } from '../content.ts';
import { tidyText } from './text.ts';

/**
 * 画面の親。事業（1件）と支出先（1つ）は「事業と支出先」の下、「事業と支出先」は「お金の流れ」の下、
 * 申請の準備は「マイページ」の下（準備している申請の一覧が、そこにある）。さがす画面は、どのナビの下でもない（ナビのどれにも印を付けない）。
 */
const PARENT: Partial<Record<ViewId, ViewId>> = {
  projects: 'flow',
  project: 'projects',
  payee: 'projects',
  apply: 'me'
};

/** その画面と、その親たち（近い順） */
export function navChain(view: ViewId): ViewId[] {
  const out: ViewId[] = [view];
  for (let v = PARENT[view]; v && !out.includes(v); v = PARENT[v]) out.push(v);
  return out;
}

/**
 * ナビの項目 target に付ける aria-current。
 * いまの画面そのものなら 'page'、いまの画面がその下にあるなら 'true'（どちらも印を付ける）、ほかは付けない。
 */
export function navCurrent(view: ViewId, target: ViewId): 'page' | 'true' | undefined {
  if (view === target) return 'page';
  return navChain(view).includes(target) ? 'true' : undefined;
}

/** ナビの数字（ウォッチの変化の数）。3けたからは「99+」 */
export const countLabel = (n: number): string => (n > 99 ? '99+' : String(Math.max(0, Math.floor(n))));

/**
 * ページの題。ホームはサイトの名前だけ、ほかは「画面の名前 ・ サイトの名前」。
 * 事業・支出先は、名前が読めたら「名前 ・ 事業 ・ サイトの名前」（読めるまでは、画面の名前だけ）。
 * さがす画面は、ことばがあれば「ことば ・ さがす ・ サイトの名前」。
 */
export function docTitle(view: ViewId, detail?: string | null): string {
  if (view === 'home') return SITE_TITLE;
  const name = detail ? tidyText(detail) : '';
  const short = name.length > 60 ? name.slice(0, 59) + '…' : name;
  return [short, VIEW_NAMES[view], SITE_TITLE].filter(Boolean).join(' ・ ');
}

/** 自分のさがす欄を持つ画面と、その欄の id（虫めがねは、画面を開く代わりに、この欄へ移る） */
const LOCAL_BOX: Partial<Record<ViewId, string>> = { search: 'sxQ' };
export const localBoxId = (view: ViewId): string | null => LOCAL_BOX[view] ?? null;
