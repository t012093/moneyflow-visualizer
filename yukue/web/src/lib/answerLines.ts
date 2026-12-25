/**
 * 「AIに聞く」の答えの文を、行ごとの形に分ける（components/Dock.tsx）。
 * 「・」で始まる行は、一覧の1件（続けば、ひとつの一覧）。そのすぐあとの、空きで始まる行（「　使える人：…」）は、上の1件の続き。
 * AIが書く「- 」「1. 」の行も、同じ形で出す。字は1つも変えない（印も空きも、そのまま残す。コピーしても、もとの文のまま）。
 */
export interface AnswerLine {
  /** 行のはじめの印か空き（「・」「　」「- 」「1. 」）。右に続く字の左の端をそろえるために分ける。無ければ空 */
  mark: string;
  text: string;
}

/** 文の1行か、一覧（1件は1行か、続きのある何行か） */
export type AnswerBlock = { kind: 'line'; line: AnswerLine } | { kind: 'list'; items: AnswerLine[][] };

/** 1件のはじめの印。「・」「-」だけの行も（少しずつ届くとき、字より先に印が届く。形が途中で変わって、行が動かないように） */
const ITEM = /^(?:・|[-*•](?: +|$)|\d{1,2}[.．)] +(?=\S))/;
const MORE = /^(?:　+| {2,})(?=\S)/;

const cut = (s: string, mark: string): AnswerLine => ({ mark, text: s.slice(mark.length) });

export function answerBlocks(text: string): AnswerBlock[] {
  const out: AnswerBlock[] = [];
  for (const s of text.split('\n')) {
    const last = out[out.length - 1];
    const list = last?.kind === 'list' ? last.items : null;
    const item = ITEM.exec(s)?.[0];
    const more = list && MORE.exec(s)?.[0];
    if (item) {
      if (list) list.push([cut(s, item)]);
      else out.push({ kind: 'list', items: [[cut(s, item)]] });
    } else if (more) list[list.length - 1]!.push(cut(s, more));
    else out.push({ kind: 'line', line: cut(s, '') });
  }
  return out;
}
