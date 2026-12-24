/** お金の流れの、金額の3つの見かた。ページの大きな数字・図・表は、どれもこれで書く（丸め方は lib/format.ts のまま） */
import type { AmountOf, AmountParts, FlowItem } from '../flow/lines.ts';
import { amountParts, choOf, okuParts, type Amountish, type Formatters, type Unit } from '../format.ts';

export const UNITS: readonly (readonly [Unit, string])[] = [
  ['cho', '兆円・億円'],
  ['pc', '国民1人あたり'],
  ['man', '予算1万円のうち']
];

/** 表の列の見出し（金額の列。見かたごと） */
export const UNIT_HEAD: Record<Unit, string> = { cho: '金額', pc: '1人あたり', man: '1万円のうち' };

/** 金額の文字を、大きく書く数字と、その前後の小さなことばに分ける（「約31.9万円」→ 約・31.9・万円） */
export function splitAmount(text: string): AmountParts {
  const m = /^(\D*)([\d.,]+)(.*)$/.exec(text);
  if (!m) return { num: text, unit: '' };
  return { num: m[2] ?? '', unit: m[3] ?? '', ...(m[1] ? { pre: m[1] } : {}) };
}

/** 兆円・億円での金額：項目のことば（公表の金額の無いものは、丸めた兆円のまま。「0.30兆円」。ホームと同じ決まり）。無ければ、億円の金額から */
export const ownAmount: AmountOf = item => item.words ?? okuParts(item.oku);

/** 図に渡す、金額の書き方 */
export const amountIn = (fmt: Formatters, unit: Unit): AmountOf => {
  if (unit === 'cho') return ownAmount;
  const by = fmt.by(unit);
  return item => splitAmount(by(item.oku / 1e4));
};

/** 金額を、1つづきの文字で（「約31.9万円」） */
export const amountWords = (a: AmountParts): string => (a.pre ?? '') + a.num + a.unit;

/** 大きな数字と表の金額：図と同じ決まりで（words は項目のことば、cho は兆円の金額） */
export const amountBy = (fmt: Formatters, unit: Unit, x: { words: AmountParts; cho: number }): AmountParts => (unit === 'cho' ? x.words : splitAmount(fmt.by(unit)(x.cho)));

/** 図に渡す項目（金額は億円と、そのことば） */
export const flowItem = (x: Amountish & { id: string; name: string; short?: string }): FlowItem => ({ id: x.id, name: x.short ?? x.name, oku: choOf(x) * 1e4, words: amountParts(x) });

/** 大きな数字の、文字の大きさを1としたときの幅のめやす（けたの多い金額が、列に入る大きさを決める） */
export const figureWidth = (num: string): number => Math.round([...num].reduce((w, c) => w + (/[.,]/.test(c) ? 0.27 : c === '1' ? 0.42 : 0.62), 0) * 100) / 100;
