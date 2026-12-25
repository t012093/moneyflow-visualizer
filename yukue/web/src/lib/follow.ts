/**
 * 「AIに聞く」の会話の欄を、どこまで送るか（components/Dock.tsx）。
 * 質問を送ったら、答えを上から読めるように、その質問が欄のいちばん上に来るところまで送り、そこで止める（長い答えで、はじめの文を
 * 欄の外へ押し出さない）。答えが短くて、欄に収まるあいだは、いちばん下まで。質問が長くて、答えのはじめが欄に入らないときは、
 * 答えのいちばん上まで（askedAt）。
 * そのあとは、読む人が動かしたとおりにする：
 *   ・もっと下まで読み進めて、いちばん下に着いたら、届く答えについていく（bottom）
 *   ・上へ戻したら、動かさない（off）。いちばん下にもどれば、またついていく
 */
export type Follow = 'question' | 'bottom' | 'off';

/** 欄のいまの形。question は、いちばん新しい質問（askedAt）が欄のいちばん上に来る位置（質問がまだ無ければ null） */
export interface Pane {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  question: number | null;
}

/** いちばん下を見ている、とみなす幅（px） */
const NEAR = 48;

/**
 * 質問を送ったあとに、欄のいちばん上に出す位置。ふつうは質問（question）。長い質問や低い窓で、答えのはじめの2行（first は、その下の端）が
 * 欄に入らないときは、答えのいちばん上（top）。答えが出たことが、送らなくても見えるように
 */
export function askedAt(question: number, answer: { top: number; first: number } | null, clientHeight: number): number {
  return answer && answer.first - question > clientHeight ? answer.top : question;
}

/**
 * 会話が進んだときに送る先。動かさなくてよければ null。asked は、質問を送ったばかりのとき：いまの位置が質問の下でも、質問へ送る
 * （低い窓では、入力欄が会話の下にあって、会話といっしょに動く）
 */
export function followTo(mode: Follow, p: Pane, asked = false): number | null {
  if (mode === 'off') return null;
  const bottom = Math.max(0, p.scrollHeight - p.clientHeight);
  if (mode === 'bottom' || p.question === null) return bottom;
  const to = Math.min(bottom, Math.max(0, p.question));
  // 質問を上に出したあと、読む人が下へ読み進めたら、上へは引きもどさない
  return asked || to > p.scrollTop ? to : null;
}

/** 欄がスクロールしたあとの、ついていき方。last は、直前の位置（上へ戻したのかを見分ける） */
export function followAfter(mode: Follow, p: Pane, last: number): Follow {
  if (p.scrollHeight - p.scrollTop - p.clientHeight < NEAR) return p.question !== null && p.scrollTop <= p.question + 2 ? 'question' : 'bottom';
  // 答えがのびて下が遠くなっただけのときは、そのまま
  return p.scrollTop < last - 2 ? 'off' : mode;
}
