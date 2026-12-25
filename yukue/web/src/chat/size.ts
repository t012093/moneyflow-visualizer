/**
 * 上限額の大きさを言って聞かれた補助金の質問を読む（「一番大きい補助金は？」「東京都の補助で上限が高いのは？」「1億円以上の省エネの補助金は？」）。
 * どの大きさのものを聞いているかと、大きさのことばを外した残りの質問を返す（答えは grantTopic.ts の sizeAnswer）。
 *   ・くらべるのは、記録された上限額だけ。補助率・採択のしやすさ・人気は、データに無いので読まない
 *   ・「1000万円以上」のように額を言うのは、「万」か「億」の付いた数だけ（「65歳以上」「3か月以上」は、額のことではない）
 */
import { fmtYen } from '../lib/format.ts';

export interface Size {
  /** 言われた額（円）。いちばん大きいものを聞かれたら、無い */
  yen?: number;
  /** その額以上か、以下か、ちょうどか */
  how?: '以上' | '以下' | 'ちょうど';
  /** 大きさのことばを外した質問（「東京で一番大きい補助金は？」→「東京で補助金は？」） */
  rest: string;
}

const NOUN = '(?:補助金|助成金|奨励金|支援金|補助|助成)';
/** 「補助金で」「補助のうち、」：名詞のあとで大きさを言うときの、つなぐことば */
const AFTER_NOUN = `(?:(?<=${NOUN})(?:の(?:中|なか|うち)?)?(?:で|に|は|が)?[、\\s]*)?`;
/** あとの「の」「もの」まで外す（外せば「補助金は？」になるように） */
const THING = '(?:なの(?=は|が|を|って|$|[?])|の?(?:もの|やつ|制度)|の)?';
const CAP = '(?:(?:補助|助成)?(?:の?上限)?(?:の?(?:金額|額))|(?:補助|助成)?の?上限|補助金額|予算規模|規模)';
const TOP = '(?:いちばん|一番|最も|もっとも)';
const BIG = '(?:大き(?:い|な|く)|高(?:い|く|額な?)|多(?:い|く)|たくさん)(?:もらえる|出る|受け取れる|補助される)?';
const MOST = new RegExp(
  `${AFTER_NOUN}(?:${CAP}(?:が|の|は)?[、\\s]*${TOP}[、\\s]*${BIG}|${TOP}[、\\s]*(?:${CAP}(?:が|の)?[、\\s]*)?${BIG}(?:${CAP}の)?|${CAP}(?:が|の)?[、\\s]*${BIG}|(?:${CAP}(?:が|の)?[、\\s]*)?(?:大きい|高い|多い)順(?:に|で)?|最大(?=の${NOUN})|高額な?(?=の?${NOUN}))(?:順(?:に|で)?)?${THING}`,
  'u'
);
const AMOUNT = '([0-9][0-9,]*(?:\\.[0-9]+)?|[一二三四五六七八九十]+)(億|千万|百万|万)円?';
const LIMIT = new RegExp(`${AFTER_NOUN}(?:${CAP}(?:が|の|は|で)?[、\\s]*)?(?:最大)?${AMOUNT}(以上|以下|超|を超える|を超す|未満|まで|くらい|ぐらい|程度)?(?:の?(?:お金)?(?:が|を)?(?:もらえる|出る|受け取れる|補助される))?${THING}`, 'u');

const KANJI = '一二三四五六七八九';
const numberOf = (s: string): number => {
  if (/^[0-9]/.test(s)) return Number(s.replace(/,/g, ''));
  const [tens = '', ones = ''] = s.includes('十') ? s.split('十') : [undefined, s];
  const digit = (c: string): number => KANJI.indexOf(c) + 1;
  return (s.includes('十') ? (tens ? digit(tens) : 1) * 10 : 0) + (ones ? digit(ones) : 0);
};
const UNIT: Readonly<Record<string, number>> = { 億: 1e8, 千万: 1e7, 百万: 1e6, 万: 1e4 };

/** 前にこのことばがあれば、上限額ではない額（「資本金3億円以下の会社が使える補助金」「年収300万円以下の」） */
const OTHER_YEN = /(?:資本金|年収|年商|売り?上げ?高?|所得|収入|利益|給料|給与|賃金|投資額?|費用|経費|見積もり?|工事費?|家賃|残高|借金|貯金)(?:が|は|の)?[、\s]*$/;

/** 質問が、上限額の大きさを言っているか。言っていなければ null */
export function readSize(question: string): Size | null {
  const q = question.normalize('NFKC').trim();
  if (!new RegExp(NOUN).test(q)) return null;
  const without = (m: RegExpExecArray): string => q.slice(0, m.index) + q.slice(m.index + m[0].length);
  const most = MOST.exec(q);
  if (most) return { rest: without(most) };
  const said = LIMIT.exec(q);
  if (!said || OTHER_YEN.test(q.slice(0, said.index))) return null;
  const [, n = '', unit = '', side = ''] = said;
  // 「100万円まで」「100万円くらい」は、上か下か決められないので、読まない
  if (/まで|くらい|ぐらい|程度/.test(side)) return null;
  return { yen: Math.round(numberOf(n) * UNIT[unit]!), how: /以下|未満/.test(side) ? '以下' : side ? '以上' : 'ちょうど', rest: without(said) };
}

/** 記録された上限額（円。0や無記録は null）が、聞かれた大きさに合うか。いちばん大きいものを聞かれたら、記録があればどれも合う */
export const fitsSize = ({ yen, how }: Size, cap: number | null): boolean =>
  cap !== null && (yen === undefined || (how === '以下' ? cap <= yen : how === '以上' ? cap >= yen : cap === yen));

/** 「上限額が1億円以上と記録されている」 */
export const sizeText = ({ yen, how }: Size): string => (yen === undefined ? '上限額の記録がある' : `上限額が${fmtYen(yen) ?? ''}${how === 'ちょうど' ? '' : how}と記録されている`);

/**
 * 制度の一覧の金額の文（Program.amt）の、いちばん大きい額（円）。「5万円〜450万円」→ 450万円、「上限 最大9,000万円」→ 9,000万円。
 * 割合や、1人あたり・月ごとの額だけの文は null（ほかの補助金の上限額とは、くらべられない）
 */
export function capOf(amt: string): number | null {
  if (/人|月|日|%|合わせて/.test(amt)) return null;
  const all = [...amt.normalize('NFKC').matchAll(/([0-9][0-9,]*(?:\.[0-9]+)?)(億|万)円/g)].map(([, n = '', unit = '']) => Math.round(Number(n.replace(/,/g, '')) * UNIT[unit]!));
  return all.length ? Math.max(...all) : null;
}
