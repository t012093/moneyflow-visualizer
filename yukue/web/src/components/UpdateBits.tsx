/**
 * 政策の動きを出すところ（政策の動きのカード、お金の流れの「関連する動き」、さがすの行、ウォッチの案件、ホーム）で使う小さな印。
 * 公募・意見募集の、きょうの状態（lib/updates.ts の callState）と、AIが書いた文の札（「このサイトについて」の「AI要約」などの札）。
 */
import type { ReactNode } from 'react';
import { AI_MARK, type CallState } from '../lib/updates.ts';
import { routeHref, textArg } from '../state/route.ts';
import type { Program } from '../types.ts';
import { CutChip, CutPast } from './FindBits.tsx';
import '../styles/updates.css';

/**
 * 公募・意見募集の、きょうの状態の丸い印（受付中は緑の点、終わったものは白抜きの点と灰色の字）。
 * 同じ公募の制度の、締切より前の手順の期限を過ぎたら（lib/updates.ts の CallState の cut）、公式の「公募中」の横に
 * 「制度をさがす」と同じひとこと（「依頼済みの人だけ」）の印を並べる
 */
export function CallChip({ s }: { s: CallState }) {
  const chip = <span className={`st ${s.phase === 'open' ? 'open' : 'closed'} up-st`}>{s.word}</span>;
  if (!s.cut?.word) return chip;
  return (
    <span className="up-sts">
      {chip}
      <span className="st up-st">{s.cut.word}</span>
    </span>
  );
}

/**
 * 公募と同じ回の制度の、締切より前に済ませる手順の期限（題の下の1行。たたんだままでも出す。政策の動きのカードと、ウォッチの案件のカード）。
 * ことばと形は「制度をさがす」のもの（まだなら期限とあと何日、過ぎたら締め切られたことと、依頼した人だけが申請できること）。
 * その制度を「制度をさがす」で開くリンクを添える（見出しのボタンの外に置く）。札と文の形は styles/find.css（使う画面が読み込む）
 */
export function CallCut({ p, today }: { p: Program; today: string }) {
  return (
    <div className="up-cut">
      <CutChip p={p} today={today} />
      <CutPast p={p} today={today} />
      <a className="lnk" href={routeHref('find', textArg(p.id))}>
        制度をさがすで見る
      </a>
    </div>
  );
}

/**
 * 途中で折らないことば：短いかっこ書き（「（様式4）」「（12月15日まで）」。中が10字まで）と、
 * 日付（「12月15日」「2027年1月8日」）と、和暦の年・年度（「令和8年度」）と、残りの日数（「あと12日」）
 */
const WHOLE = /（[^（）]{1,10}）|(?:\d{4}年)?\d{1,2}月\d{1,2}日|(?:令和|平成)\d+年度?|あと\d+日/g;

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

/** AIが書いた題・要約・説明に付ける札 */
export function AiTag() {
  return (
    <span className="tag up-ai" title="AIが、発表のページと資料から作った文です">
      {AI_MARK}
    </span>
  );
}

/**
 * 1行の文（text）を出し、その中の、AIが書いた題（ai。lib/updates.ts の AiSpot の first・second）のすぐあとに札を付ける
 * （「題の締切」なら題のあと、2行目の「追っている案件 ・ 題 ・ 未定」なら題のあと。サイトや人が書いた「の締切」「・ 未定」の横には付けない）。
 * 題をかぎかっこで囲んだ文（「「題」が出ました」）では、札は閉じかっこのあと（「題」［AI要約］が出ました）。かっこの中に札を入れない。
 * ai が無ければ文だけ。文の中に見つからないときは、札を落とさないように、文の終わりに付ける。
 * 文の中の短いかっこ書きと日付と年度と残りの日数は、途中で折らない（KeepDates）
 */
export function AiAfter({ text, ai }: { text: string; ai?: string | null }) {
  if (!ai) return <KeepDates text={text} />;
  const at = text.indexOf(ai);
  // かぎかっこで囲んだ題なら、閉じかっこまでを題の側に
  const quoted = at > 0 && text[at - 1] === '「' && text[at + ai.length] === '」';
  const end = at < 0 ? text.length : at + ai.length + (quoted ? 1 : 0);
  return (
    <>
      <KeepDates text={text.slice(0, end)} />
      <AiTag />
      <KeepDates text={text.slice(end)} />
    </>
  );
}
