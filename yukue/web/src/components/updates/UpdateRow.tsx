/**
 * 政策の動きの1行。左に、締切・段階・種類（UpdateWhen）、まん中に題と要約、右はしに開く印。行のどこを押しても開く・たたむ。
 * 押せるのは題（見出し h3 の中のボタン。名前は題だけ）で、押せる所を行の全体に広げる（styles/kit.css の .is-go）。
 * onToggle には、押した行の要素を渡す。anchor が false なら、id（up-動き）を付けない（「この動き」の節の中と、一覧の中の同じ動き。id は節に付ける）
 */
import { useRef } from 'react';
import { billNo, billWords } from '../../../../shared/billNo.ts';
import { typeInfo } from '../../content.ts';
import { fileUnsure } from '../../data/fileState.ts';
import { callProgram } from '../../lib/callProgram.ts';
import { dayText } from '../../lib/dates.ts';
import { asRecorded } from '../../lib/stale.ts';
import { aiTitle, aiWritten, callState, changesHit, formalHit, insideHit, isStopped, twinSeen, updateStage } from '../../lib/updates.ts';
import { rowDue } from '../../lib/updateRow.ts';
import { useApp } from '../../state/context.ts';
import type { UpdateItem } from '../../types.ts';
import { Ic } from '../Icons.tsx';
import { Ja, P } from '../Kit.tsx';
import { AiTag, CallCut } from '../UpdateBits.tsx';
import { useWatchKept, watchingLabel } from '../WatchBits.tsx';
import { UpdateOpen } from './UpdateOpen.tsx';
import { UpdateWhen } from './UpdateWhen.tsx';

/** 題と要約の下の1行：分野、発表元、金額、ウォッチ中 */
function Meta({ u, watched, query }: { u: UpdateItem; watched: boolean; query: string }) {
  const { model } = useApp();
  // 議案の番号：同じ題の法案がほかにもあるときと、番号でしぼっているとき（どれに当たったかが分かるように）
  const no = model.twinNo(u.id) || (billWords(query) ? billNo(u.id) || billNo(model.matterIdOf(u.id)) : '');
  // ウォッチが保存できていないあいだ、このタブの中だけのことか（開いた中のボタンと同じ言い方にする）
  const kept = useWatchKept().matter(model.matterIdOf(u.id));
  return (
    <p className="up-meta">
      <span>{model.themeName(u.theme)}</span>
      {u.ministry && <span>{u.ministry}</span>}
      {no && <span>{no}</span>}
      {u.amount && <b>{u.amount}</b>}
      {watched && (
        <span className="w-on">
          {kept ? <i className="keep-dot" aria-hidden="true" /> : <Ic name="check" />}
          {watchingLabel(kept)}
        </span>
      )}
    </p>
  );
}

/** 絞り込みのことばが、題や要約ではなく、開いた中にあるとき：どこに当たったか（変わることの名前と、正式な名前） */
const HITS_SHOWN = 3;
function HitIn({ u, query }: { u: UpdateItem; query: string }) {
  const { model } = useApp();
  const hits = changesHit(u, query);
  const formal = formalHit(u, query);
  const names = hits.slice(0, HITS_SHOWN).map(c => `「${c.name}」`).join('');
  return (
    <>
      {hits.length > 0 && <P className="up-in">{`${isStopped(u, model.matterOf(u.id)) ? '案の中身' : '変わること'}：${names}${hits.length > HITS_SHOWN ? `ほか${hits.length - HITS_SHOWN}つ` : ''}`}</P>}
      {formal && <P className="up-in">{`正式な名前：${formal}`}</P>}
      {!hits.length && insideHit(u, query) && <P className="up-in">さがしたことばは、開くと出る説明にあります</P>}
    </>
  );
}

interface Props {
  u: UpdateItem;
  open: boolean;
  today: string;
  watched: boolean;
  anchor?: boolean;
  /** 一覧の絞り込みのことば */
  query?: string;
  /** 一覧に同じ題の動きがほかにもある：題のボタンに、日付・発表元・種類の説明を添える（見出しの名前は、題だけのまま） */
  same?: boolean;
  onToggle: (el: HTMLElement | null) => void;
}

export function UpdateRow({ u, open, today, watched, anchor = true, query = '', same = false, onToggle }: Props) {
  const { model } = useApp();
  const row = useRef<HTMLElement>(null);
  // 同じ件の知らせ（別の情報源が出した、同じ件の動き）が、締切や段階のことばをくわしく記録していれば、それで言う（lib/updates.ts の twinSeen）
  const { item: seen, twin, borrowed } = twinSeen(u, model.upById);
  // 同じ公募の、人が確かめた制度に、締切より前の手順の期限や締切の時刻があれば、状態の横と題の下でそのことも言う（lib/callProgram.ts。借りた締切でも引く）
  const prog = callProgram(seen, model);
  const call = callState(seen, today, prog);
  // 行の印と、開いた中の段階の線は、同じことば。属する案件がその段階にまだ着いていなければ、進めているところの形
  const st = updateStage(seen, model.matterOf(u.id), fileUnsure(model.data, 'matters') !== null);
  const due = rowDue(call, borrowed ?? u.deadline, today);
  const bodyId = `upb-${u.id}`;
  const sayId = `ups-${u.id}`;
  return (
    <article className="up" id={anchor ? `up-${u.id}` : undefined} ref={row}>
      <div className={due.due?.soon ? 'up-hw is-go is-soon' : 'up-hw is-go'}>
        <div className="up-n">
          <h3>
            <button className="up-h k-go" type="button" aria-expanded={open} aria-controls={open ? bodyId : undefined} aria-describedby={same ? sayId : undefined} onClick={() => onToggle(row.current)}>
              {/* 行全体が押せるので、AIの札はリンクにしない（札の説明は、開いた中の1行：AiHelp） */}
              <span className="up-title">
                <Ja text={u.title || '題の記録が無い発表'} title />
                {aiTitle(u) && (
                  <>
                    <span className="ai-gap"> </span>
                    <AiTag />
                  </>
                )}
              </span>
            </button>
          </h3>
          {same && (
            <span id={sayId} hidden>
              {[dayText(u.date, today), u.ministry, model.twinNo(u.id), typeInfo(u.type).n, u.deadline && `締切 ${dayText(u.deadline, today)}`].filter(Boolean).join('、')}
            </span>
          )}
          {u.summary && (
            <P className="up-sum">
              {asRecorded(u.summary, model.recordedAt(u), today)}
              {/* 題が発表元のもので、要約だけをAIが書いた動き：札は、AIが書いた文のあとに */}
              {aiWritten(u) && !aiTitle(u) && (
                <>
                  {' '}
                  <AiTag />
                </>
              )}
            </P>
          )}
          <HitIn u={u} query={query} />
          <Meta u={u} watched={watched} query={query} />
        </div>
        <UpdateWhen due={due} stage={u.stage} st={st} call={call} type={typeInfo(u.type).n} />
        <span className="up-sign" aria-hidden="true">
          <Ic name="chev" />
        </span>
      </div>
      {call?.cut && prog && <CallCut p={prog} today={today} />}
      {open && <UpdateOpen id={bodyId} u={u} st={st} twin={twin} borrowed={!!borrowed} today={today} />}
    </article>
  );
}
