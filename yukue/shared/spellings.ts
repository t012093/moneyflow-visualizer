/**
 * 同じことばの、ほかの書き方。どの書き方で打っても同じものが見つかるように、画面の「さがす」とAIのサーバーが、同じ決まりを使う。
 *   ・「子供」「こども」「子ども」
 *   ・「手当て」と「手当」
 *   ・制度の呼び名の、字の間の「の」（「高校の無償化」と「高校無償化」、「IT導入の補助金」と「IT導入補助金」）
 *   ・略した呼び名（「もの補助」と「ものづくり補助金」）
 * 「の」を除くのは、制度の種類のことばで終わるときだけ。どのことばでも除くと、「東京の大学」が「東京大学」に、「日本の銀行」が「日本銀行」に当たる。
 */
const KIDS = /子ども|子供|こども/g;
const KIDS_AS = ['子ども', 'こども', '子供'] as const;
/** 制度の種類のことばで終わる呼び名 */
const KIND_END = /(?:手当|無償化|補助金?|助成金?|給付金?|支援金?|奨学金|減免)$/;

/** 略した呼び名 → もとの名前 */
const SHORT: ReadonlyMap<string, string> = new Map([['もの補助', 'ものづくり補助金']]);

/** word（さがすときにそろえた形）の、ほかの書き方。無ければ空 */
export function otherSpellings(word: string): string[] {
  const base = SHORT.get(word) ?? word.replace(/手当て/g, '手当');
  const joined = KIND_END.test(base) ? base.replace(/(?<=..)の(?=..)/gu, '') : base;
  const out = new Set([base, joined].flatMap(w => KIDS_AS.map(k => w.replace(KIDS, k))));
  out.delete(word);
  return [...out];
}
