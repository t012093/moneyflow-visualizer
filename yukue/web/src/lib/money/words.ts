/** お金の流れの、数字から作る文。どれも純粋な関数（どの項目・どの年の予算でも、同じ決まりで書く） */
import { unitText } from '../flow/lines.ts';
import type { TrunkLayout } from '../flow/trunk.ts';
import { changeSentence, type Change } from '../flowDetail.ts';
import { pieces } from '../format.ts';

/** 前年度の当初予算からの増減の1文。くらべる相手は、いつも「前年度の当初予算」と言う（補正予算とまぎれないように） */
export const changeWords = (c: Pick<Change, 'sen' | 'rate'>): string =>
  c.sen === 0 ? '前年度の当初予算と同じ額です。' : `前年度の当初予算から${changeSentence(c)}です。`;

export interface ShareWords {
  /** 使いみちの中の割合（「社会保障の中の35.6%」）。内訳のページだけ */
  inUse?: string;
  /** 国の予算の中の割合（「31.9%」） */
  whole: string;
  /** 1人あたり（「約31.9万円」） */
  perHead: string;
  /** 兆円・億円の金額。大きな数字がほかの見かたのときだけ */
  amount?: string;
}

/** 大きな数字のそばの1文：「国の予算の31.9%、1人あたり約31.9万円です。」 */
export const shareWords = (w: ShareWords): string => [w.amount, w.inUse, `国の予算の${w.whole}`, `1人あたり${w.perHead}`].filter(Boolean).join('、') + 'です。';

export { pieces };

export interface LineCount {
  /** 線1本の金額（億円） */
  unit: number;
  /** 幹の線の数と、内訳の数 */
  lines?: number;
  parts?: number;
  /** 幹のとなりに立つ点線の数（内訳の金額が線1本に満たず、幹の線の数に入らなかったもの） */
  beside?: number;
  /** 線1本に満たない、点線のものがあるか */
  dash: boolean;
}

/** 幹の図（lib/flow/trunk.ts）に描いた線の数 */
export const linesOf = (l: TrunkLayout, parts: number): LineCount => ({
  unit: l.unit,
  lines: l.n,
  parts,
  beside: l.rows.filter(r => r.n > 0 && !r.inTrunk).length,
  dash: l.rows.some(r => r.dash && r.n > 0)
});

/** 図の線の数え方：線1本がいくらか、いくつに分かれるか（描いた線を、ぜんぶ数える）、点線は何か */
export function lineWords({ unit, lines = 0, parts = 0, beside = 0, dash }: LineCount): string[] {
  const u = unitText(unit), one = `線1本が、およそ${u}です。`;
  if (parts > 1 && beside > 0) return [one, `線${lines}本と点線${beside}本が、${pieces(parts)}に分かれます。`, `点線は、${u}に満たないものです。`];
  return [one, ...(parts > 1 && lines > 1 ? [`${lines}本が${pieces(parts)}に分かれます。`] : []), ...(dash ? [`${u}に満たないものは、点線1本です。`] : [])];
}

/** 年ごとの図の説明。whole：全体も描くとき（上の青が全体の残り、下の赤がこの項目） */
export function yearWords(o: { name: string; unit: number; whole: boolean; others: string }): string {
  const line = `線1本が、およそ${unitText(o.unit)}です。`;
  if (!o.whole) return `${line}数字の単位は兆円で、どれも各年度の当初予算です。`;
  return `${line}赤が${o.name}、青が${o.others}です。上の数字は予算の全体、下の赤い数字は${o.name}で、単位は兆円です。どちらも各年度の当初予算です。`;
}
