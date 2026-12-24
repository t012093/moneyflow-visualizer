/**
 * 「AIに聞く」の会話の欄を、どこまで送るか（components/Dock.tsx）。
 * 質問を送ったら、答えを上から読めるように、その質問が欄のいちばん上に来るところまで送り、そこで止める（長い答えで、はじめの文を
 * 欄の外へ押し出さない）。答えが短くて、欄に収まるあいだは、いちばん下まで。
 * そのあとは、読む人が動かしたとおりにする：
 *   ・もっと下まで読み進めて、いちばん下に着いたら、届く答えについていく（bottom）
 *   ・上へ戻したら、動かさない（off）。いちばん下にもどれば、またついていく
 */
export type Follow = 'question' | 'bottom' | 'off';

/** 欄のいまの形。question は、いちばん新しい質問が欄のいちばん上に来る位置（質問がまだ無ければ null） */
export interface Pane {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  question: number | null;
}

/** いちばん下を見ている、とみなす幅（px） */
const NEAR = 48;

/** 会話が進んだときに送る先。動かさなくてよければ null */
export function followTo(mode: Follow, p: Pane): number | null {
  if (mode === 'off') return null;
  const bottom = Math.max(0, p.scrollHeight - p.clientHeight);
  if (mode === 'bottom' || p.question === null) return bottom;
  const to = Math.min(bottom, Math.max(0, p.question));
  // 質問を上に出したあと、読む人が下へ読み進めたら、上へは引きもどさない
  return to > p.scrollTop ? to : null;
}

/** 欄がスクロールしたあとの、ついていき方。last は、直前の位置（上へ戻したのかを見分ける） */
export function followAfter(mode: Follow, p: Pane, last: number): Follow {
  if (p.scrollHeight - p.scrollTop - p.clientHeight < NEAR) return p.question !== null && p.scrollTop <= p.question + 2 ? 'question' : 'bottom';
  // 答えがのびて下が遠くなっただけのときは、そのまま
  return p.scrollTop < last - 2 ? 'off' : mode;
}
