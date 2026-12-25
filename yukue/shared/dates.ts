/**
 * 日付の決まりのうち、画面（web）とAIの道具（server）が同じものを使うところ。決まりの全体は docs/dates.md。どれも純粋な関数。
 */

/**
 * 締切の定めがないものとして扱う、締切の遠さ（年）。Jグランツには、受付を続ける補助金の締切の欄に、遠い仮の日付を入れたものがある。
 * 2026年12月の記録（data/programs/jgrants.json）の締切は、2032年12月31日までのものと、2040年12月31日（新しい申請を受け付けていない窓口3件）・
 * 2042年5月6日・2124年3月31日とに分かれる。線は、その間（きょうから10年）に引く
 */
export const FAR_DEADLINE_YEARS = 10;

const isDay = (s: string): boolean => /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])/.test(s);

/**
 * 締切が、締切の定めがないものとして扱うほど遠いか（きょうから FAR_DEADLINE_YEARS 年より先）。
 * そう扱う締切には、あと何日かを数えず、締切のウォッチも置かない（記録の日付は、注として添える）
 */
export function farDeadline(deadline: string | null | undefined, today: string): boolean {
  if (!deadline || !isDay(deadline) || !isDay(today)) return false;
  return deadline.slice(0, 10) > `${Number(today.slice(0, 4)) + FAR_DEADLINE_YEARS}${today.slice(4, 10)}`;
}
