/**
 * ことばでさがすときの、ことばの区切り方と、当たった所の印。
 * 文字のそろえ方と、同じことばとして当てる、ほかの書き方（「厚労省」と「厚生労働省」）の決まりは、AIの道具と同じ shared/words.ts
 */
import { foldChars, foldText, holdsTerm, wayEnd, waysOf } from '../../../shared/words.ts';

export { foldText };

/** さがすことばを、空白で区切る（打ったままの形。全角と半角だけをそろえる） */
export const typedWords = (query: string): string[] => query.normalize('NFKC').split(/\s+/).filter(Boolean);

/** さがすことばを、空白で区切る（そろえた形で返す。同じことばは1つにまとめる） */
export function queryTerms(query: string): string[] {
  return [...new Set(foldText(query).split(' ').filter(Boolean))];
}

/** そろえた文字列 folded が、ことばをすべて含むか（ほかの書き方で入っているものも数える）。ことばが1つもなければ true */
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

/**
 * 文字列を、さがしたことばに当たる部分と、そうでない部分に分ける（当たった所に印を付けて見せるため）。
 * もとの文字列は書きかえない。全角・半角などをそろえてくらべ、当たった範囲をもとの文字に戻して返す。
 * terms は queryTerms の結果（そろえた形）。endOf は、そろえた文 folded の at で始まるところの、当たった範囲の終わり
 * （当たりとしないなら -1。ふつうは、ことばの長さだけ）。
 */
export function markTerms(
  text: string,
  terms: readonly string[],
  endOf: (folded: string, at: number, term: string) => number = (_, at, term) => at + term.length
): TextPart[] {
  if (!text) return [];
  const live = terms.filter(Boolean);
  if (!live.length) return [{ text, hit: false }];

  // もとの1文字（合成用の濁点などは前の字と組にする）ごとにそろえて、そろえた側の各文字が、もとのどの組から来たかを覚える
  const units = text.match(/[\s\S][゙゚ﾞﾟ]?/gu) ?? [];
  let folded = '';
  const owner: number[] = [];
  units.forEach((unit, i) => {
    const f = foldChars(unit).replace(/\s/g, ' ');
    for (let k = 0; k < f.length; k++) owner.push(i);
    folded += f;
  });

  const hit = new Array<boolean>(units.length).fill(false);
  for (const term of live) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(term, from);
      if (at < 0) break;
      const end = endOf(folded, at, term);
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
  return markTerms(text, [...terms, ...ways], (folded, at, term) => (ways.has(term) ? wayEnd(folded, at, { fold: term }) : at + term.length));
}
