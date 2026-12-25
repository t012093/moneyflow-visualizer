/**
 * かんたん応答：どの年度の予算を聞かれたか（「去年の税収は？」「令和7年度の防衛費は？」「来年度の予算はいくら？」）。
 * お金の流れの数字は、ひとつの年度（budget.fy）の当初予算なので、ほかの年度を聞かれたら、その年度の額を先に言う。
 * データに無ければ、無いと先に言ってから、いまの年度の答えを出す（いまの年度の額を、聞かれた年度の額に見せない）。
 *
 *   ・前の年度の額は、公表の正確な金額（exact.okuPrev）。もっと前は、当初予算の推移（trend。0.1兆円に丸めた値）。推移の無いもの
 *     （内訳・税目）は、前の年度まで
 *   ・「去年」「2025年」は、その年の4月に始まる年度。「昨年度」「来年度」は、きょうの年度から数える
 *   ・「去年より増えた？」「令和2年度と比べて」「平成29年度からの推移」は、ほかの年度の額ではなく、くらべた答え（前年度との差と推移は、
 *     いまの年度の答えに入っている）
 */
import { fyLabel, parseYmd } from '../lib/dates.ts';
import { amountText, totalOf } from '../lib/format.ts';
import type { BudgetFile } from '../types.ts';

const YEAR = '(?:(20\\d{2})|(?:令和|R)(\\d{1,2}|元)|平成(\\d{1,2}))(?:年度?|(?=の|は|予算))';
const PAST = '(一昨年度?|おととし|昨年度?|去年度?|前年度?|前の年度?|再来年度?|来年度?|今年度|本年度|(\\d{1,2})年前)';
const ANY = new RegExp(`${YEAR}|${PAST}`, 'gu');
/** くらべる言い方（「去年より」「前年度と比べて」「平成29年度から」「前年比」） */
const COMPARED = /^(?:の[^?。、]{0,10}?)?(?:より|から|比|と(?:比べ|くらべ|の?(?:差|ちがい|違い|比較|同じ))|に(?:比べ|くらべ|対して)|まで)/;

/** 質問が言っている、いまの予算（budgetYear）とは別の年度。言っていない・くらべているだけなら null */
export function otherYear(question: string, budgetYear: number, today: string): number | null {
  const q = question.normalize('NFKC');
  const d = parseYmd(today);
  if (!d) return null;
  const fiscal = d.m < 4 ? d.y - 1 : d.y;
  for (const m of q.matchAll(ANY)) {
    const [said, ad, reiwa, heisei, word, ago] = m;
    if (COMPARED.test(q.slice(m.index + said.length))) return null;
    // 「年度」はきょうの年度から、「年」はきょうの年から数える
    const base = word?.endsWith('度') || ago ? fiscal : d.y;
    const year = ad
      ? Number(ad)
      : reiwa
        ? 2018 + (reiwa === '元' ? 1 : Number(reiwa))
        : heisei
          ? 1988 + Number(heisei)
          : base + (ago ? -Number(ago) : /^(?:一昨年|おととし)/.test(word!) ? -2 : /^(?:昨年|去年|前)/.test(word!) ? -1 : word!.startsWith('再来年') ? 2 : word!.startsWith('来年') ? 1 : 0);
    if (year !== budgetYear) return year;
  }
  return null;
}

/** 年度ごとの額を持つもの：使いみち・内訳・財源・総額 */
export interface Yearly {
  name: string;
  /** 前の年度の当初予算（億円） */
  okuPrev?: number;
  /** fy.years の終わりに、そろえて並んだ額（兆円） */
  trend?: readonly number[];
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
  `${YEAR}|${PAST}|今年|ことし|いま|今|現在|国家|国|日本|政府|一般会計|当初|本予算|予算案?|歳出|歳入|総額|合計|全部|全体|ぜんぶ|規模|金額|額|いくら|どれ?くらい|どのくらい|どれだけ|どのぐらい|何兆円?|何円|教えて|おしえて|知りたい|ください|って|です|だった|でした|ありま|なりま|なる|なった|する|した|ます|[のはがをにでとかねよな、。?!\\s]`,
  'gu'
);
/** 国の予算の全体を聞いているか（「国の予算はいくら？」「一般会計の総額は？」「去年の予算は？」） */
export const asksTotal = (question: string): boolean => {
  const q = question.normalize('NFKC');
  return /予算|歳出|歳入|一般会計/.test(q) && !q.replace(TOTAL_WORDS, '');
};

/** 予算の全体（総額）の、年度ごとの額 */
export const totalYearly = (fy: BudgetFile['fy']): Yearly & { now: number } => ({ name: '国の予算（一般会計の総額）', okuPrev: fy.exact?.okuPrev, trend: fy.trend, now: totalOf(fy) });
