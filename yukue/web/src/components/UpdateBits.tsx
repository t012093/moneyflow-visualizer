/**
 * 政策の動きを出すところ（政策の動きのカード、お金の流れの「関連する動き」、さがすの行、ウォッチの案件、ホーム）で使う小さな印。
 * 公募・意見募集の、きょうの状態（lib/updates.ts の callState）と、AIが書いた文の札（「このサイトについて」の「AI要約」などの札）。
 */
import { AI_MARK, type CallState } from '../lib/updates.ts';
import { routeHref, textArg } from '../state/route.ts';
import type { Program } from '../types.ts';
import { CutChip, CutPast } from './FindBits.tsx';
import { KeepDates } from './KeepDates.tsx';
import '../styles/updates.css';

// 途中で折らないことば（日付・短いかっこ書き・年度・残りの日数）は、制度の手順の期限の1文（FindBits.tsx の CutPast）でも使うので、
// 別の小さなファイル（KeepDates.tsx）に置き、ここからも、これまでどおり読み込めるようにする
export { KeepDates };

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
 * 案件の「まだ決まっていないこと」のうち、AIが発表から整理した点（OpenPoint の by が 'ai'）に付ける札のことば
 * （段階の線の札、案件の一覧の札、チャットの行の「（AIが整理）」と同じことば。ことばは、ここにだけ書く）
 */
export const AI_ARRANGED = 'AIが整理';
/**
 * 文の中で、AIが整理した点のあとに添える形（「（AIが整理）」）。チャットの答えの行、段階の線の札の押す前に出る文（title）と
 * 読み上げの名前（aria-label）で使う。札（AiTag）を置けない文字だけのところは、どれもこの形
 */
export const AI_ARRANGED_TEXT = `（${AI_ARRANGED}）`;

/** AIが書いた題・要約・説明に付ける札。arranged なら、AIが整理した「まだ決まっていないこと」の点の札（AI_ARRANGED） */
export function AiTag({ arranged = false }: { arranged?: boolean }) {
  return (
    <span className="tag up-ai" title={arranged ? 'AIが、発表のページと資料から整理した点です' : 'AIが、発表のページと資料から作った文です'}>
      {arranged ? AI_ARRANGED : AI_MARK}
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
