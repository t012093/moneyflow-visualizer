/**
 * ことばの当て方。どの書き方で打っても同じものが見つかるように、画面の一覧と「さがす」、AIのサーバーが、同じ決まりを使う。
 *
 * 1. 書いてある所（wordAt）：3文字までの英字のことば（「IT」「EV」「5G」）は、ほかの英字のことばの一部（「digital」「development」）に当てない。
 * 2. ほかの書き方（otherSpellings）：
 *   ・「子供」「こども」「子ども」
 *   ・「手当て」と「手当」
 *   ・制度の呼び名の、字の間の「の」（「高校の無償化」と「高校無償化」、「IT導入の補助金」と「IT導入補助金」）
 *   ・略した呼び名（「もの補助」と「ものづくり補助金」、「公選法」と「公職選挙法」）
 * 「の」を除くのは、制度の種類のことばで終わるときだけ。どのことばでも除くと、「東京の大学」が「東京大学」に、「日本の銀行」が「日本銀行」に当たる。
 */
const KIDS = /子ども|子供|こども/g;
const KIDS_AS = ['子ども', 'こども', '子供'] as const;
/** 制度の種類のことばで終わる呼び名 */
const KIND_END = /(?:手当|無償化|補助金?|助成金?|給付金?|支援金?|奨学金|減免)$/;

/** 略した呼び名 → もとの名前。「独占禁止法」も略した名前だが、発表の題に書いてあるのは、この名前 */
const SHORT: ReadonlyMap<string, string> = new Map([
  ['もの補助', 'ものづくり補助金'],
  ['公選法', '公職選挙法'],
  ['労基法', '労働基準法'],
  ['道交法', '道路交通法'],
  ['入管法', '出入国管理及び難民認定法'],
  ['独禁法', '独占禁止法']
]);
/**
 * ふだんの呼び名 → 発表の題に書いてある名前。さがすとき（otherSpellings）だけ読みかえる。
 * 質問の文は書きかえない（fullNames に入れると、予定（calendar.json）の「税制改正大綱」「政府案」に当たらなくなる）
 */
const TITLED: ReadonlyMap<string, string> = new Map([
  ['税制改正大綱', '税制改正の大綱'],
  ['税制大綱', '税制改正の大綱'],
  ['政府予算案', '予算政府案'],
  ['予算案', '予算政府案']
]);
const SHORT_IN = new RegExp(`(?:${[...SHORT.keys()].join('|')})(?!金)`, 'g');

/** 文の中の、略した呼び名を、もとの名前に（「公選法の改正案をウォッチして」。「AIに聞く」は、答える前にそろえる） */
export const fullNames = (text: string): string => text.replace(SHORT_IN, short => SHORT.get(short) ?? short);

/** word（さがすときにそろえた形）の、ほかの書き方。無ければ空 */
export function otherSpellings(word: string): string[] {
  const base = SHORT.get(word) ?? TITLED.get(word) ?? word.replace(/手当て/g, '手当');
  const joined = KIND_END.test(base) ? base.replace(/(?<=..)の(?=..)/gu, '') : base;
  const out = new Set([base, joined].flatMap(w => KIDS_AS.map(k => w.replace(KIDS, k))));
  out.delete(word);
  return [...out];
}

/** 3文字までの、英字の入ったことば（半角にそろえたもの） */
const SHORT_LATIN = /^(?=.*[a-z])[a-z0-9]{1,3}$/i;
/** 2つの字が、英字どうしか、数字どうしか（＝1つのことばの中で続いている） */
const sameRun = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && [/[a-z]/i, /[0-9]/].some(re => re.test(a) && re.test(b));
/** 短い英字のことばのすぐあとに続いてもよい英字：複数形の s（「SDGs」）と、SaaS（「窓口DXSaaS」） */
const LATIN_TAIL = /^(?:s|saas)(?![a-z])/i;

/**
 * そろえた文 text の、from から先で、ことば word（同じくそろえた形）が、はじめに書いてある所。無ければ -1。
 * 3文字までの英字のことばは、そのことばだけで書いてある所（前にもうしろにも、同じ種類の字が続かない。LATIN_TAIL は、あってもよい：「SDG」と「SDGs」）
 */
export function wordAt(text: string, word: string, from = 0): number {
  let at = text.indexOf(word, from);
  if (!SHORT_LATIN.test(word)) return at;
  for (; at >= 0; at = text.indexOf(word, at + 1)) {
    const end = at + word.length;
    if (sameRun(text[at - 1], word[0])) continue;
    if (!sameRun(word.at(-1), text[end]) || (/[a-z]$/i.test(word) && LATIN_TAIL.test(text.slice(end, end + 5)))) return at;
  }
  return -1;
}

/** そろえた文 text に、ことば word が書いてあるか（wordAt の決まりで） */
export const holdsWord = (text: string, word: string): boolean => wordAt(text, word) >= 0;
