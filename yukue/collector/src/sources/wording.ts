/**
 * 収集した項目に、決まった形で書き込む文のための小さな道具。
 *
 * 項目の題や説明は保存されて、何日も、何か月も読まれる。だから「受け付けています」「募集中」のような、
 * その日にしか正しくない言い方は書かない。日付は日付のまま（年も付けて）書き、いま開いているかどうかは画面がその日に決める。
 */

/**
 * 「2031年1月21日（火）」。年は、今年のうちでも必ず書く（保存した文は年をまたいで読まれるため）。
 * 曜日は「（火）」の形で添える（日付の書き方の決まり：docs/dates.md）
 */
export function jaDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = y && m && d ? ('日月火水木金土'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '') : '';
  return `${y}年${m}月${d}日${dow ? `（${dow}）` : ''}`;
}

/**
 * 1つの文に並べる日付（古い順）：「2026年10月16日（金）」「10月30日（金）」「2027年1月21日（木）」。
 * 年は、はじめの日付と、前の日付から年が変わったところにだけ書く。曜日は、どれにも添える
 */
export function jaDates(days: readonly string[]): string[] {
  return days.map((day, i) => (i > 0 && days[i - 1]!.slice(0, 5) === day.slice(0, 5) ? jaDate(day).replace(/^\d+年/, '') : jaDate(day)));
}

/** 文の中の日付の形（正規表現の部品）：いまの書き方（jaDate・jaDates）と、年と曜日の無い前の書き方（「12月4日」） */
export const JA_DAY = '(?:\\d{4}年)?\\d{1,2}月\\d{1,2}日(?:（[日月火水木金土]）)?';

/**
 * 説明の文は、です・ます（画面のほかの文と同じ形）で書く。規則で作る説明（閣議案件・意見募集・補助金・国会の議案）も、
 * 人が書いた動きと案件（updates/curated.json・matters/curated.json）の説明も、AIが書く説明（enrich.ts）も。
 * 発表元の文をそのまま写したもの（フィードの説明など）は、発表元のことばなので書き直さない（ここでは見ない）。
 * 文の終わり（「。」の前。終わりのかっこ書き「（法律第90号）」は除く）が、この形なら、です・ます
 */
const POLITE_END = /(?:です|ます|でした|ました|ません|ませんでした|でしょう|ください)$/;

/** 文のうち、です・ますで終わっていない最初の1文（すべてです・ますなら null。空の文も null） */
export function plainSentence(text: string): string | null {
  for (const s of sentences(text)) {
    const body = withoutTrailingNote(s.replace(/。$/, ''));
    if (body && !POLITE_END.test(body)) return s;
  }
  return null;
}

/** 「。」で文に分ける。かっこの中の「。」（「（例年は12月下旬。令和8年度予算は…でした）」）では分けない */
function sentences(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '（' || c === '(') depth++;
    else if ((c === '）' || c === ')') && depth > 0) depth--;
    else if (c === '。' && depth === 0) {
      out.push(text.slice(start, i + 1).trim());
      start = i + 1;
    }
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

/** 文の終わりのかっこ書きを除く（入れ子のかっこも1つとして：「…です（1回目の補正予算（第1号）は6月に成立しました）」） */
function withoutTrailingNote(body: string): string {
  let b = body.trimEnd();
  while (/[）)]$/.test(b)) {
    let depth = 0;
    let i = b.length - 1;
    for (; i >= 0; i--) {
      const c = b[i];
      if (c === '）' || c === ')') depth++;
      else if ((c === '（' || c === '(') && --depth === 0) break;
    }
    // 閉じかっこに合う開きかっこが無いときは、そのまま見る
    if (i < 0) break;
    b = b.slice(0, i).trimEnd();
  }
  return b;
}
