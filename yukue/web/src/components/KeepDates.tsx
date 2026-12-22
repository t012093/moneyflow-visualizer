/**
 * 1行の文の中で、途中で折らないことば（日付・短いかっこ書き・年度・残りの日数）。
 * 政策の動きの小さな印（components/UpdateBits.tsx）と、制度の手順の期限を過ぎたことの1文（components/FindBits.tsx の CutPast）の
 * 両方で使うので、どちらからも読み込める、この小さなファイルに置く（UpdateBits.tsx は FindBits.tsx を読み込むので、逆向きには読み込まない）。
 * 形（.up-nw）は styles/updates.css。
 */
import type { ReactNode } from 'react';
import '../styles/updates.css';

/**
 * 途中で折らないことば：短いかっこ書き（「（様式4）」「（あと12日）」。中が10字まで）と、
 * 日付（「12月15日（火）」「2027年1月8日（金）」。曜日と、すぐあとの時刻「17時」「7:05」まで。書き方は lib/dates.ts の dayText）と、
 * 和暦の年・年度（「令和8年度」「令和8年度（2026年度）」）と、残りの日数（「あと12日」）
 */
const WHOLE =
  /（[^（）]{1,10}）|(?:\d{4}年)?\d{1,2}月\d{1,2}日(?:（[日月火水木金土]）)?(?:\d{1,2}(?::\d{2}|時(?:\d{1,2}分)?))?|(?:令和|平成)(?:\d+|元)年度?(?:（\d{4}年度?）)?|あと\d+日/g;

/**
 * 1行の文を出し、その中の短いかっこ書きと日付と年度と残りの日数だけは途中で折らない（狭い画面で「12月 / 15日」「（様式 / 4）」「令和 / 8年度」と分けない）。
 * 文の字はそのまま（読み上げ・コピーも同じ）。行のほかのところは、置き場所の決まりどおりに折り返す
 */
export function KeepDates({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(WHOLE)) {
    if (m.index > at) parts.push(text.slice(at, m.index));
    parts.push(
      <span className="up-nw" key={m.index}>
        {m[0]}
      </span>
    );
    at = m.index + m[0].length;
  }
  if (!parts.length) return <>{text}</>;
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}
