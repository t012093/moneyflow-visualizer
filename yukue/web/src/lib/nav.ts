/**
 * ナビの決まりごと（画面を持たない部分）。
 *   ・どのナビの項目に「いまここ」の印を付けるか（事業と支出先・事業・支出先は「お金の流れ」の下、など）
 *   ・ページの題（ブラウザーのタブと履歴に出る）
 *   ・「/」のキーで、さがす欄へ移るかどうか
 */
import { SITE_TITLE, VIEW_NAMES, type ViewId } from '../content.ts';
import { tidyText } from './text.ts';

/**
 * 画面の親。事業（1件）と支出先（1つ）は「事業と支出先」の下、「事業と支出先」は「お金の流れ」の下、
 * 申請の準備は「制度をさがす」の下。さがす画面は、どのナビの下でもない（ナビのどれにも印を付けない）。
 */
const PARENT: Partial<Record<ViewId, ViewId>> = {
  projects: 'flow',
  project: 'projects',
  payee: 'projects',
  apply: 'find'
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

/* ---------- 「/」で、さがす欄へ ---------- */

/** 自分のさがす欄を持つ画面と、その欄の id（ヘッダーには欄を重ねて出さず、この欄へ移る） */
const LOCAL_BOX: Partial<Record<ViewId, string>> = { search: 'sxQ', home: 'homeQ' };
export const localBoxId = (view: ViewId): string | null => LOCAL_BOX[view] ?? null;

/** キーを押したところ（入力欄か） */
export interface KeyTarget {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

/** 文字を打つ欄（ここで「/」を押したら、その欄に「/」を打つ。横取りしない） */
const NOT_TEXT = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image']);
export function isTypingTarget(t: KeyTarget | null | undefined): boolean {
  if (!t) return false;
  if (t.isContentEditable) return true;
  const tag = (t.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && !NOT_TEXT.has((t.type ?? 'text').toLowerCase());
}

export interface SlashKey {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

/**
 * 「/」を押したときにすること。
 *   'box'    … その画面のさがす欄へ移る（さがす画面とホーム。localBoxId）
 *   'header' … ヘッダーの入力欄へ移る（欄が見えている幅のとき）
 *   'open'   … さがす画面を開く（欄はその画面で、はじめから入力できる）
 *   null     … 何もしない（ほかのキー、修飾キーつき、文字を打つ欄の中、日本語の変換中）
 */
export function slashAction(e: SlashKey, target: KeyTarget | null, view: ViewId, headerField: boolean): 'box' | 'header' | 'open' | null {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return null;
  if (isTypingTarget(target)) return null;
  if (localBoxId(view)) return 'box';
  return headerField ? 'header' : 'open';
}
