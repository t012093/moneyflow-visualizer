/**
 * まだ何も打っていないときに出す「ことばの例」。決め打ちにせず、いまのデータで実際に
 * いくつもの種類に当たることばを、予算の項目の名前からえらぶ（データが変われば、例も変わる）。
 */
import type { BudgetFile } from '../../types.ts';
import { foldText } from '../text.ts';
import { anyMatch, parseQuery } from './engine.ts';
import type { Corpus } from './types.ts';

/** 予算の項目の名前を、ことばの候補に分ける（「子ども・子育て」→「子ども」「子育て」、「国債（借金）」→「国債」「借金」） */
export function candidateWords(budget: BudgetFile): string[] {
  const names: string[] = [];
  for (const u of budget.use) {
    names.push(u.name);
    for (const d of u.drill?.items ?? []) names.push(d.name);
  }
  for (const s of budget.src) names.push(s.name);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    for (const part of name.split(/[・、（）()「」\s]+/)) {
      const w = part.trim();
      const key = foldText(w);
      // 1文字のことばは当たりすぎ、長いことばは例として打ちにくい
      if (w.length < 2 || w.length > 6 || seen.has(key)) continue;
      seen.add(key);
      out.push(w);
    }
  }
  return out;
}

export interface ExampleWord {
  word: string;
  /** 当たった種類の数 */
  kinds: number;
}

/**
 * 候補のうち、minKinds 以上の種類に当たることばを、当たる種類の多い順に max 個まで返す（同じなら候補の順）。
 * 種類ごとに「1件でも当たるか」だけを見るので、全部をさがすより軽い。
 */
export function exampleWords(corpora: readonly Corpus[], candidates: readonly string[], max = 6, minKinds = 3): ExampleWord[] {
  const scored: (ExampleWord & { at: number })[] = [];
  candidates.forEach((word, at) => {
    const q = parseQuery(word);
    if (!q.terms.length) return;
    let kinds = 0;
    for (const c of corpora) if (anyMatch(c, q)) kinds++;
    if (kinds >= minKinds) scored.push({ word, kinds, at });
  });
  return scored
    .sort((a, b) => b.kinds - a.kinds || a.at - b.at)
    .slice(0, max)
    .map(({ word, kinds }) => ({ word, kinds }));
}
