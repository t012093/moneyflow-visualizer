/**
 * 「さがす」の URL（#search/そのさき）の読み書き。
 *
 *   #search/%E5%8C%BB%E7%99%82          ことばだけ（textArg の形。ほかの画面からのリンクはこの形）
 *   #search/q=%E5%8C%BB%E7%99%82&k=projects     種類で絞っているとき
 *   #search/q=...&n=1                  人事・入札・会見などの定例の発表も出すとき
 *
 * 絞り込みがなければ、かならず1つめの短い形で書く。textArg は「=」と「&」を %3D・%26 にするので、
 * 1つめの形に「q=」などがそのまま現れることはなく、2つの形は取りちがえない。
 * ことばが空なら、絞り込みも定例の発表の指定も持たない（何も打っていない画面に、見えない絞り込みを残さない）。
 */
import { argParams, argText, paramsArg, textArg } from '../../state/route.ts';
import { tidyText } from '../text.ts';
import { isSearchKind, type SearchKind } from './types.ts';

export interface SearchArg {
  /** さがすことば（打ったまま。前後の空白と、空白の並びは整える） */
  q: string;
  /** 1つの種類だけを見ているとき、その種類 */
  kind: SearchKind | null;
  /** 人事・入札・会見などの定例の発表も出す */
  noise: boolean;
}

export const EMPTY_ARG: SearchArg = { q: '', kind: null, noise: false };

/** 名前つきの形か（q= k= n= のどれかがある） */
const PARAMS = /(?:^|&)(?:q|k|n)=/;

export function parseSearchArg(arg: string): SearchArg {
  if (!arg) return EMPTY_ARG;
  if (PARAMS.test(arg)) {
    const p = argParams(arg);
    const k = p.get('k');
    const q = tidyText(p.get('q') ?? '');
    return q ? { q, kind: isSearchKind(k) ? k : null, noise: p.get('n') === '1' } : EMPTY_ARG;
  }
  return { q: tidyText(argText(arg)), kind: null, noise: false };
}

export function searchArg(a: SearchArg): string {
  const q = tidyText(a.q);
  if (!q) return '';
  if (!a.kind && !a.noise) return textArg(q);
  return paramsArg({ q, k: a.kind, n: a.noise ? '1' : null });
}

/** ほかの画面から「このことばでさがす」へのリンクに使う形（#search/<textArg(ことば)>） */
export const plainSearchArg = (q: string): string => searchArg({ q, kind: null, noise: false });
