/**
 * 何も見つからなかったとき、ことばを1つ減らすと見つかるものをさがす（React に依らない）。
 * 「横浜市 子ども 手当」なら、「子ども 手当」「横浜市 手当」「横浜市 子ども」のうち、1件でも見つかるものと、その件数
 */
import { foldText } from '../text.ts';
import { docHas, isBillAsked, parseQuery, searchCorpus, trimLongVowel, type Corpora } from './engine.ts';
import type { Corpus } from './types.ts';

/** 出す数の上限 */
export const FEWER_MAX = 4;

export interface FewerWords {
  /** true：1つ減らしたことば。false：1つ減らしても何も見つからないので、1つずつのことば */
  drop: boolean;
  tries: { text: string; hits: number }[];
}

/** 打ったことばを、1語ずつに（打ったままの形）。さがすときに同じ字になるもの（「モニター モニタ」「介護 カイゴ」）は、はじめの1つだけ */
export function distinctWords(text: string): string[] {
  const byTerm = new Map<string, string>();
  for (const w of text.split(/[\s　]+/).filter(Boolean)) {
    const key = trimLongVowel(foldText(w));
    if (key && !byTerm.has(key)) byTerm.set(key, w);
  }
  return [...byTerm.values()];
}

/** words のどれか1つだけが無い項目の数を、その1つごとに。全部のことばを何度もさがさず、項目を1回ずつ見るだけで数える */
function missingOne(corpora: readonly Corpus[], words: readonly string[]): number[] {
  const parsed = words.map(parseQuery);
  const out = words.map(() => 0);
  for (const { docs } of corpora) {
    for (const doc of docs) {
      if (doc.noise) continue;
      let gone = -1;
      for (let i = 0; i < parsed.length; i++) {
        const q = parsed[i];
        if (!q || isBillAsked(doc, q) || q.terms.every(t => docHas(doc, t, q))) continue;
        gone = gone < 0 ? i : -2;
        if (gone === -2) break;
      }
      if (gone >= 0) out[gone] = (out[gone] ?? 0) + 1;
    }
  }
  return out;
}

/**
 * 何も見つからなかったことばから、ためすことば。ちがうことばが2つより少なければ null。
 *   ・1つ減らして、残りのことばで見つかるもの（打った順。FEWER_MAX 個より多ければ、見つかる数の多いものから）
 *   ・どれを減らしても見つからなければ、1つずつのことばのうち、見つかるもの
 * 件数は、押した先の画面の「すべて」の数と同じ（定例の発表は数えない）
 */
export function fewerWords(text: string, corpora: Corpora): FewerWords | null {
  const words = distinctWords(text);
  if (words.length < 2) return null;
  const all = Object.values(corpora);
  const count = (t: string): number => {
    const q = parseQuery(t);
    return all.reduce((n, c) => n + searchCorpus(c, q, 0).total, 0);
  };
  const tried = (list: readonly string[]) => list.map(t => ({ text: t, hits: count(t) })).filter(t => t.hits > 0);
  const without = (i: number): string => words.filter((_, k) => k !== i).join(' ');
  let gone = words.map((_, i) => i);
  if (gone.length > FEWER_MAX) {
    const found = missingOne(all, words);
    const hits = (i: number): number => found[i] ?? 0;
    gone = gone.filter(i => hits(i) > 0).sort((a, b) => hits(b) - hits(a) || a - b).slice(0, FEWER_MAX).sort((a, b) => a - b);
  }
  const fewer = tried(gone.map(without));
  if (fewer.length || words.length === 2) return fewer.length ? { drop: true, tries: fewer } : null;
  const single = tried(words.slice(0, FEWER_MAX * 2)).slice(0, FEWER_MAX);
  return single.length ? { drop: false, tries: single } : null;
}
