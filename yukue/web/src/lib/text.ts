/**
 * ことばでさがすときの、ことばの区切り方と、当たった所の印。
 * 文字のそろえ方と、同じことばとして当てる、ほかの書き方（「厚労省」と「厚生労働省」）の決まりは、AIの道具と同じ shared/words.ts
 */
import { foldChars, foldText, holdsTerm, isCaseEdge, searchText, strayAt, wayEnd, waysOf } from '../../../shared/words.ts';

export { foldText, searchText };

/** さがすことばを、空白で区切る（打ったままの形。全角と半角だけをそろえる） */
export const typedWords = (query: string): string[] => query.normalize('NFKC').split(/\s+/).filter(Boolean);

/** さがすことばを、空白で区切る（そろえた形で返す。同じことばは1つにまとめる） */
export function queryTerms(query: string): string[] {
  return [...new Set(foldText(query).split(' ').filter(Boolean))];
}

/** そろえた文字列 folded（searchText）が、ことばをすべて含むか（ほかの書き方で入っているものも数え、関係のない語の途中は数えない）。ことばが1つもなければ true */
export function hasAllTerms(folded: string, terms: readonly string[]): boolean {
  return terms.every(t => holdsTerm(folded, t));
}

/** 題などの文字列を、画面に出すために整える（改行や全角の空白の並びを、1つの空白にする） */
export function tidyText(s: string): string {
  return s.replace(/[\s　]+/g, ' ').trim();
}

export interface TextPart {
  text: string;
  /** さがしたことばに当たっている部分 */
  hit: boolean;
}

/** そろえた文 folded の at にある、打ったことば term の終わり。関係のない語の途中なら -1 */
export const wordEnd = (folded: string, at: number, term: string, edge?: (i: number) => boolean): number => (strayAt(folded, at, term, edge) ? -1 : at + term.length);

/**
 * 文字列を、さがしたことばに当たる部分と、そうでない部分に分ける（当たった所に印を付けて見せるため）。
 * もとの文字列は書きかえない。全角・半角などをそろえてくらべ、当たった範囲をもとの文字に戻して返す。
 * terms は queryTerms の結果（そろえた形）。endOf は、そろえた文 folded の at で始まるところの、当たった範囲の終わり
 * （当たりとしないなら -1。ふつうは、ことばの長さだけ。関係のない語の途中は、当たりとしない）。edge は、もとの字で大文字が始まる所か。
 */
export function markTerms(
  text: string,
  terms: readonly string[],
  endOf: (folded: string, at: number, term: string, edge: (i: number) => boolean) => number = wordEnd
): TextPart[] {
  if (!text) return [];
  const live = terms.filter(Boolean);
  if (!live.length) return [{ text, hit: false }];

  // もとの1文字（合成用の濁点などは前の字と組にする）ごとにそろえて、そろえた側の各文字が、もとのどの組から来たかを覚える
  const units = text.match(/[\s\S][゙゚ﾞﾟ]?/gu) ?? [];
  let folded = '';
  const owner: number[] = [];
  // もとの字で、大文字が語のはじめを示している所（isCaseEdge。そろえると、ちがいが消える）
  const edges = new Set<number>();
  units.forEach((unit, i) => {
    const f = foldChars(unit).replace(/\s/g, ' ');
    if (isCaseEdge(units[i - 1], unit, units[i + 1])) edges.add(folded.length);
    for (let k = 0; k < f.length; k++) owner.push(i);
    folded += f;
  });
  const edge = (i: number): boolean => edges.has(i);

  const hit = new Array<boolean>(units.length).fill(false);
  for (const term of live) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(term, from);
      if (at < 0) break;
      const end = endOf(folded, at, term, edge);
      for (let k = at; k < end; k++) {
        const o = owner[k];
        if (o !== undefined) hit[o] = true;
      }
      from = at + 1;
    }
  }

  const parts: TextPart[] = [];
  units.forEach((unit, i) => {
    const h = hit[i] === true;
    const last = parts[parts.length - 1];
    if (last && last.hit === h) last.text += unit;
    else parts.push({ text: unit, hit: h });
  });
  return parts;
}

/** markTerms と同じ。ことばの、ほかの書き方で当たった所にも印を付ける（terms は queryTerms の結果） */
export function markWords(text: string, terms: readonly string[]): TextPart[] {
  const ways = new Set(terms.flatMap(t => waysOf(t).map(w => w.fold)));
  for (const t of terms) ways.delete(t);
  return markTerms(text, [...terms, ...ways], (folded, at, term, edge) => (ways.has(term) ? wayEnd(folded, at, { fold: term }, edge) : wordEnd(folded, at, term, edge)));
}
