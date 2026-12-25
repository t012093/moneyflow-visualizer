/**
 * かんたん応答：どの年度の予算を聞かれたか（「去年の税収は？」「令和7年度の防衛費は？」「五年前の防衛費は？」「来年度の予算はいくら？」）。
 * お金の流れの数字は、ひとつの年度（budget.fy）の当初予算なので、ほかの年度を聞かれたら、その年度の額を先に言う。
 * データに無ければ、無いと先に言ってから、いまの年度の答えを出す（いまの年度の額を、聞かれた年度の額に見せない）。
 *
 *   ・前の年度の額は、公表の正確な金額（exact.okuPrev）。もっと前は、当初予算の推移（trend。0.1兆円に丸めた値）。推移の無いもの
 *     （内訳・税目）は、前の年度まで
 *   ・「去年」「2025年」は、その年の4月に始まる年度。「昨年度」「来年度」は、きょうの年度から数える
 *   ・漢数字の年（「令和七年度」「五年前」「二〇二〇年度」）も、昭和と19xx年（データに無いと言うため）も読む
 *   ・「去年より増えた？」「令和2年度と比べて」「平成29年度からの推移」は、ほかの年度の額ではなく、くらべた答え（前年度との差と推移は、
 *     いまの年度の答えに入っている）
 */
import { fyLabel, parseYmd } from '../lib/dates.ts';
import { amountText, totalOf } from '../lib/format.ts';
import type { BudgetFile } from '../types.ts';

/** 元号の、はじめの年の前の年 */
const ERAS: Readonly<Record<string, number>> = { 令和: 2018, R: 2018, 平成: 1988, 昭和: 1925 };
const YEAR = '(?:(19\\d{2}|20\\d{2})|(令和|R|平成|昭和)(\\d{1,2}|元))(?:年度?|(?=の|は|予算))';
const PAST = '(さきおととし|一昨年度?|おととし|昨年度?|去年度?|前年度?|前の年度?|再来年度?|来年度?|今年度|本年度|(\\d{1,2})年前)';
/** 年度の言い方（「2025年度」「令和7年」「去年」「5年前」） */
export const YEAR_WORDS = new RegExp(`${YEAR}|${PAST}`, 'gu');
/** くらべる言い方（「去年より」「前年度と比べて」「平成29年度から」「前年比」） */
const COMPARED = /^(?:の[^?。、]{0,10}?)?(?:より|から|比|と(?:比べ|くらべ|の?(?:差|ちがい|違い|比較|同じ))|に(?:比べ|くらべ|対して)|まで)/;

/** 漢数字の年（「令和七年度」「五年前」「二〇二〇年度」「平成二十九年」）を、数字の年に直す。「十年間」「数年前」は、そのまま */
export const arabicYears = (question: string): string =>
  question.normalize('NFKC').replace(/[〇一二三四五六七八九十]+(?=年(?:度|前|[のはにもがを、\s]|予算|当初|$))/g, said => {
    const digit = (c: string): string => String('〇一二三四五六七八九'.indexOf(c));
    if (!said.includes('十')) return [...said].map(digit).join('');
    const [, tens = '', ones = ''] = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(said) ?? [];
    return said.length > tens.length + ones.length + 1 ? said : `${tens ? digit(tens) : 1}${ones ? digit(ones) : 0}`;
  });

/** 質問が言っている年度を、出てくる順に。compared は、くらべる言い方（「より」「と比べて」「から」「まで」）が続くもの */
function yearsSaid(question: string, today: string): { year: number; compared: boolean }[] {
  const q = arabicYears(question);
  const d = parseYmd(today);
  if (!d) return [];
  const fiscal = d.m < 4 ? d.y - 1 : d.y;
  return [...q.matchAll(YEAR_WORDS)].map(m => {
    const [said, ad, era, nth, word, ago] = m;
    // 「年度」はきょうの年度から、「年」はきょうの年から数える
    const base = word?.endsWith('度') || ago ? fiscal : d.y;
    const year = ad
      ? Number(ad)
      : era
        ? ERAS[era]! + (nth === '元' ? 1 : Number(nth))
        : base + (ago ? -Number(ago) : word === 'さきおととし' ? -3 : /^(?:一昨年|おととし)/.test(word!) ? -2 : /^(?:昨年|去年|前)/.test(word!) ? -1 : word!.startsWith('再来年') ? 2 : word!.startsWith('来年') ? 1 : 0);
    return { year, compared: COMPARED.test(q.slice(m.index + said.length)) };
  });
}

/** 質問が言っている、いまの予算（budgetYear）とは別の年度。言っていない・くらべているだけなら null */
export function otherYear(question: string, budgetYear: number, today: string): number | null {
  for (const { year, compared } of yearsSaid(question, today)) {
    if (compared) return null;
    if (year !== budgetYear) return year;
  }
  return null;
}

/**
 * 質問がくらべている年度（「2020年から2023年まで」「令和5年度と令和6年度の」）。1つだけなら、いまの予算の年度と（「令和2年度と比べて増えた？」）。
 * 前の年度とだけなら空（いまの年度の答えに、前の年度からの増減が入っている）
 */
export function yearsCompared(question: string, budgetYear: number, today: string): number[] {
  const said = yearsSaid(question, today);
  const years = [...new Set(said.map(y => y.year))];
  if (years.length > 1) return years;
  return said.some(y => y.compared) && years[0]! < budgetYear - 1 ? [years[0]!, budgetYear] : [];
}

/** 年度ごとの額を持つもの：使いみち・内訳・財源・総額 */
export interface Yearly {
  name: string;
  /** 前の年度の当初予算（億円） */
  okuPrev?: number;
  /** fy.years の終わりに、そろえて並んだ額（兆円） */
  trend?: readonly number[];
  /** 分野の説明（ある年度だけのことわりが入っていることがある） */
  desc?: string;
}

/** 聞かれた年度（year）の額の1文。データに無ければ、無いと言う */
export function yearLine({ name, okuPrev, trend = [] }: Yearly, year: number, fy: BudgetFile['fy']): string {
  const now = fy.years.at(-1) ?? 0;
  const label = fyLabel(year);
  if (year > now) return `${label}の${name}の額は、まだこのサイトのデータにありません。`;
  if (year === now - 1 && okuPrev != null) return `${label}の${name}は、当初予算で${amountText({ v: okuPrev / 1e4, exact: { oku: okuPrev } })}です。`;
  const v = trend[trend.length - 1 - (now - year)];
  return v == null ? `${label}の${name}の額は、このサイトのデータにありません。` : `${label}の${name}は、当初予算で${amountText({ v })}です。`;
}

/** 国の予算の全体を聞いていることばのほかに、何か言っているか（言っていなければ、全体のこと） */
const TOTAL_WORDS = new RegExp(
  `${YEAR}|${PAST}|今年|ことし|いま|今|現在|(?:国民|人口)?[1１一]人(?:当|あ)たり|国家|国|日本|政府|一般会計|当初|本予算|予算案?|歳出|歳入|総額|合計|全部|全体|ぜんぶ|規模|金額|額|いくら(?:(?:に|で)(?:成立|決定|編成|決ま(?=[っり]))[ぁ-ん]*)?|どれ?くらい|どのくらい|どれだけ|どのぐらい|何兆円?|何円|教えて|おしえて|知りたい|見せて|見たい|ください|って|です|だった|でした|ありま|なりま|なる|なった|する|した|ます|[のはがをにでとかねよな、。?!\\s]`,
  'gu'
);
const REVISED = /補正(?:予算)?(?:後|(?:も|を|まで)?(?:入れ|含め|含む|込み|足し))た?|補正(?:予算)?の?あと/;
/** 補正予算を入れたあとの額を聞いているか（「補正後の国債の発行額は？」「補正を入れた予算は？」） */
export const asksRevised = (question: string): boolean => REVISED.test(question);

/** 国の予算の全体を聞いているか（「国の予算はいくら？」「一般会計の総額は？」「去年の予算は？」「補正後の予算は？」） */
export const asksTotal = (question: string): boolean => {
  const q = arabicYears(question).replace(REVISED, '');
  return /予算|歳出|歳入|一般会計/.test(q) && !q.replace(TOTAL_WORDS, '');
};

/** 予算の全体（総額）の、年度ごとの額 */
export const totalYearly = (fy: BudgetFile['fy']): Yearly & { now: number } => ({ name: '国の予算（一般会計の総額）', okuPrev: fy.exact?.okuPrev, trend: fy.trend, now: totalOf(fy) });
