/**
 * 「AIに聞く」の会話の欄（components/Dock.tsx の .msgs）を、どこで止めるか。高さと位置を受けて、スクロールの位置を返すだけの関数
 * （測るのと動かすのは Dock.tsx）。長さはどれも px で、位置は欄の中身のいちばん上から数える（scrollTop と同じ）。
 *
 * 決まり：見せるのは、いちばん新しいやりとり（質問の吹き出しと、その答えに付くもの全部：文・図・ボタン・出典・知らせ）
 *   ・全部入るあいだは、終わりを見せる
 *   ・入りきらなくなったら、やりとりの始まりを上の端に置いて、そこから動かさない。答えが伸びても、ボタンや出典があとから届いても、
 *     読む人は最初の行から自分の速さで読める（終わりまで流してしまうと、質問と答えの最初の行という、いちばん先に要るものが見えなくなる）
 *   ・始まりは、質問の吹き出し。質問だけで欄の5分の2をこえるとき（貼り付けた長い文など）は、答えの最初の行。質問の終わりを、上に少し残す
 *   ・読む人が自分で動かしたら、次の質問まで、そこに置く（上へ動かしても、下へ動かしても）
 *   ・答えの下のボタンを押しただけでは、動かしたことにしない（答えが届いている途中で押しても、そのあとも上の決まりのまま）。
 *     押した結果が1行で出るボタン（「…をもう一度読み込む」「ファイルに保存」）なら、その1行が見えるところまでだけ動かす
 *   ・質問がまだ無いとき（はじめのあいさつだけ）は、終わり
 */

/** 質問の高さが、欄の見えている高さのこの割合をこえたら、答えの最初の行を上に置く */
const ASK_SHARE = 2 / 5;

/** そのとき、答えの上に残す高さ（px）。答えとの間（22px）と、質問の吹き出しの下のあき（9px）と、終わりの1行半：行の途中で切れて、質問に続きがあると分かる */
export const ASK_PEEK = 70;

/** 位置のずれを、動いたと数えない幅（px。画面の細かさによっては、位置に端数が付く） */
const SLACK = 1;

/** 押したボタンを上の端に残すときの、上のあき（px。フォーカスの輪が切れない分。styles/chat.css の scroll-margin-block と同じ） */
export const BUTTON_ROOM = 8;

/**
 * 答えの最初の行より上に、質問をどれだけ残すか（px）。null なら、質問の吹き出しを全部見せる。
 * 質問を送ったときに1回だけ決めて、答えが終わるまで変えない（答えているあいだに欄の高さは変わる。そのたびに決め直すと、読んでいる所が動く）
 */
export function askPeek(askHeight: number, view: number): number | null {
  const most = view * ASK_SHARE;
  return askHeight > most ? Math.min(ASK_PEEK, most) : null;
}

export interface Exchange {
  /** 質問の吹き出しの上の端 */
  ask: number;
  /** 答えの上の端 */
  answer: number;
  /** 答えの上に残す質問の高さ（askPeek） */
  peek: number | null;
}

/** 押したボタンの結果の1行（「…を読み込めませんでした。」など） */
export interface Result {
  /** 1行の上の端と下の端（折り返して2行になることもある） */
  top: number;
  bottom: number;
  /** 押したボタンの上の端。結果が出て無くなったら（読み込めたとき）null */
  button: number | null;
}

export interface Pane {
  /** 欄の高さ */
  view: number;
  /** 中身ぜんぶの高さ（上下の余白も入れて） */
  total: number;
  /** 上の端に置くときの、上のあき（欄の余白） */
  gap: number;
  /** 欄の上のほうで、いま見えていない高さ（スマホで、画面のキーボードが開いて、画面が上へずれているとき。ふだんは 0） */
  hidden: number;
  /** いちばん新しいやりとり。質問がまだ無ければ null */
  exchange: Exchange | null;
  /** 読む人が自分で動かした位置。動かしていなければ null */
  held: number | null;
  /** 読む人が押したボタンの結果の1行。押していない・まだ出ていないなら null */
  result: Result | null;
}

/** 動ける、いちばん下の位置 */
export const endOf = (p: Pick<Pane, 'view' | 'total'>): number => Math.max(0, p.total - p.view);

/**
 * at に置くと結果の1行が見えないときに、見えるところまで動かした位置（見えているなら at のまま）。
 * 1行の下には欄の余白と同じだけあける。押したボタンが上へ出てしまうなら、ボタンが上の端に来る所まで。
 * ボタンと1行の両方は入らないほど低い欄では、1行のほうを見せる（押したのに何も起きないように見えるのが、いちばん困る）
 */
function toResult(at: number, p: Pane, r: Result): number {
  if (r.top < at + p.hidden) return r.top - p.gap - p.hidden;
  if (r.bottom <= at + p.view) return at;
  const most = r.button === null ? Infinity : r.button - BUTTON_ROOM - p.hidden;
  const least = r.bottom - p.view;
  return Math.max(least, Math.min(least + p.gap, most));
}

/** 欄を止める位置（scrollTop） */
export function panePlace(p: Pane): number {
  const end = endOf(p);
  const x = p.exchange;
  const start = x ? (x.peek === null ? x.ask - p.gap : x.answer - x.peek) - p.hidden : end;
  const inside = (y: number): number => Math.max(0, Math.min(end, y));
  const at = inside(p.held ?? start);
  return p.result ? inside(toResult(at, p, p.result)) : at;
}

/**
 * 欄の位置が now になっているのは、読む人が動かしたからか。known は、ここで最後に置いた（見た）位置、end は、いま動けるいちばん下。
 * 中身や欄の高さが変わって、known まで動けなくなり、ブラウザーがいちばん下へ寄せただけのときは、読む人ではない
 */
export function movedByReader(now: number, known: number, end: number): boolean {
  if (Math.abs(now - known) <= SLACK) return false;
  return !(known > end && now >= end - SLACK);
}

/**
 * 欄を置き直さなくてよいか：止める位置 to が、前に置いたとき（aim）と変わっていなくて、いまの位置 now は、置いた位置 known から
 * SLACK までのずれだけ。このずれは movedByReader が数えないだけで、読む人がゆっくり動かしはじめた1歩かもしれない。もどさずに残せば、
 * 次の1歩と足し合わさって、読む人が動かしたと分かる（答えが届くたびにもどすと、ゆっくりした動きは、いつまでも数えられない）
 */
export const leaveStep = (now: number, known: number, to: number, aim: number): boolean => Math.abs(to - aim) < SLACK && Math.abs(now - known) <= SLACK;

/** 読む人が、決まりの位置に自分でもどしたか（もどしたら、また決まりにまかせる。そこから先は、答えが入るあいだは終わり、入らなければ始まり） */
export const backAtRule = (now: number, rule: number): boolean => Math.abs(now - rule) <= SLACK;

/** 下に、まだ見えていない中身があるか（foot は欄の下の余白。余白だけが隠れているときは、続きは無い） */
export const moreBelow = (p: Pick<Pane, 'view' | 'total'>, top: number, foot: number): boolean => endOf(p) - top > foot;
