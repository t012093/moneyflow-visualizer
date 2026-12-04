/**
 * 政策の動きを出すところ（政策の動きのカード、お金の流れの「関連する動き」、さがすの行、ウォッチの案件、ホーム）で使う小さな印。
 * 公募・意見募集の、きょうの状態（lib/updates.ts の callState）と、AIが書いた文の札（「このサイトについて」の「AI要約」などの札）。
 */
import { AI_MARK, type CallState } from '../lib/updates.ts';
import '../styles/updates.css';

/** 公募・意見募集の、きょうの状態の丸い印（受付中は緑の点、終わったものは白抜きの点と灰色の字） */
export function CallChip({ s }: { s: CallState }) {
  return <span className={`st ${s.phase === 'open' ? 'open' : 'closed'} up-st`}>{s.word}</span>;
}

/** AIが書いた題・要約・説明に付ける札 */
export function AiTag() {
  return (
    <span className="tag up-ai" title="AIが、発表のページと資料から作った文です">
      {AI_MARK}
    </span>
  );
}
