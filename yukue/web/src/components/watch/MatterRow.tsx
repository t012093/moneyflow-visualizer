/**
 * 追っている案件の1行：いまの段階（公募・意見募集は、きょうの状態と締切）、題とこの先のこと、段階の線。くわしくは「内容と経過を見る」で開く。
 * preview を渡すと、まだウォッチしていない案件（アドレスが指すもの）を、開いたまま見せる形になる（id は、候補の行のボタンと同じ wa-…）
 */
import { useState, type ReactNode } from 'react';
import { AI_MARK_TEXT } from '../../lib/aiMark.ts';
import { callProgram } from '../../lib/callProgram.ts';
import { dayText, eventDateLabel, leftText } from '../../lib/dates.ts';
import { useMediaQuery } from '../../lib/hooks.ts';
import { hasStages, nextSentence, plainTitle } from '../../lib/matters.ts';
import { lastRecorded, matterAiTitle, matterCall, matterStage, matterStageWord, type CallState } from '../../lib/updates.ts';
import { freshEvents, matterMoved, NEAR_DAYS, type MatterView } from '../../lib/watch.ts';
import { typeInfo } from '../../content.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { Matter } from '../../types.ts';
import { LoadFailed } from '../FileNote.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { DayInColumn, Ja, MoreArea, Row, When } from '../Kit.tsx';
import { AiTag, CallCut, Phrases, stoppedAhead } from '../UpdateBits.tsx';
import { DropButton } from './bits.tsx';
import { MatterMore } from './MatterMore.tsx';
import { StageTrack } from './StageTrack.tsx';
import type { WatchPart } from './types.ts';

/**
 * 行のいちばん左：公募・意見募集なら、きょうの状態と締切。ほかは、いまの段階（段階の無い発表は種類）と、いちばん新しい動きの日。
 * 朱は、締切まで14日以内の公募・意見募集（状態と「あと○日」）と、「前回から動きました」のことばだけ。動いただけの案件の、段階のことばは墨のまま
 */
function MatterWhen({ m, call, moved }: { m: Matter; call: CallState | null; moved: boolean }) {
  const { model } = useApp();
  const { today } = useUi();
  if (call) {
    const day = dayText(call.deadline, today);
    return (
      <When
        word={<Phrases text={call.word} />}
        date={day}
        rest={`${call.time}${call.phase === 'open' ? 'まで' : 'に終了'}`}
        className={call.phase === 'open' && call.left <= NEAR_DAYS ? 'w-near' : undefined}
      >
        {call.phase === 'open' && <p className="k-date w-left">{leftText(call.left)}</p>}
        {call.cut?.word && <p className="k-date">{call.cut.word}</p>}
        {moved && <p className="k-date"><span className="is-moved">前回から動きました</span></p>}
      </When>
    );
  }
  // 日付は、いまの段階に進んだ日ではないことがある（成立のあとの閣議など）ので、いちばん新しい動きの日だと書き添える
  const day = lastRecorded(m.events) ?? m.updatedAt;
  const word = matterStageWord(m, model.upById) ?? typeInfo(model.upById.get(m.id)?.type ?? m.type).n;
  return (
    <When word={<Phrases text={word} />}>
      <p className="k-date">
        <span className={moved ? 'is-moved' : undefined}>{moved ? '前回から動きました' : '最新の動き'}</span>{' '}
        <DayInColumn text={eventDateLabel(day, today)} />
      </p>
    </When>
  );
}

/** 行を1列に積む幅（styles/kit.css の 719.98px。窓がこれより狭ければ、本文もかならず1列） */
const STACKED_QUERY = '(max-width:719.98px)';

interface Props extends WatchPart {
  v: MatterView & { m: Matter };
  seen: string;
  preview?: { onWatch: () => void; onClose: () => void };
}

export function MatterRow({ v, seen, focusLater, undo, preview }: Props) {
  const { m } = v;
  const { model } = useApp();
  const { today } = useUi();
  const [open, setOpen] = useState(!!preview);
  // 公募・意見募集の段階にある案件は、きょうの状態と日付。同じ公募の、人が確かめた制度に、締切より前の手順の期限があれば、
  // 政策の動きの行と同じく、そのことも言う（lib/callProgram.ts）
  const call = matterCall(m, model.upById, today, x => callProgram(x, model));
  const cutProg = call?.cut ? model.programs.find(p => p.id === call.cut?.prog) : undefined;
  const ai = matterAiTitle(m, model.upById);
  const plain = plainTitle(m, model.upById);
  // 審議が止まった案件の、この先のことは、段階の線の下の1文が言う（StoppedLine）。題の下では、くり返さない
  const st = matterStage(m, model.upById);
  const next = st && stoppedAhead(st) ? null : nextSentence(m, today, model.upById);
  const moved = !preview && matterMoved(v, model.watchIndex, seen);
  const fresh = freshEvents(v, model.watchIndex, seen);
  const logId = `wlog-${m.id}`;
  /** くわしい中身を開いて、その中の1か所まで動かす */
  const showIn = (id: string): void => {
    setOpen(true);
    focusLater(id);
  };
  // 段階の線は、1列に積む幅ではボタンの上に、広い幅では（名前の横にある）ボタンの下に見える。タブで進む順・読み上げの順も見える順と同じになるように、
  // 文書でも、幅に合わせてボタンの前かあとに置く（見える場所は、どちらに置いても styles が決める）
  const stacked = useMediaQuery(STACKED_QUERY);
  const track = hasStages(m) && <StageTrack m={m} fresh={fresh} today={today} onEvent={i => showIn(`wev-${m.id}-${i}`)} onOpen={() => showIn(`wo-${m.id}`)} />;
  const quoted = `${ai ? AI_MARK_TEXT : ''}「${m.title}」`;
  const watchActs = preview && (
    <>
      <button className="btn" type="button" onClick={preview.onWatch}>
        ウォッチする
      </button>
      <button className="lnk" type="button" onClick={preview.onClose}>
        とじる
      </button>
    </>
  );
  return (
    <Row
      wide
      className="wm"
      id={`${preview ? 'wa' : 'wm'}-${m.id}`}
      tabIndex={-1}
      nameId={`wmt-${m.id}`}
      when={<MatterWhen m={m} call={call} moved={moved} />}
      name={
        <>
          {m.title}
          {ai && <AiTag link />}
        </>
      }
      sub={
        (plain || m.amount || next) && (
          <>
            {plain && (
              <span className="w-plain">
                <Ja text={plain} title />
              </span>
            )}
            {m.amount && <b className="w-amt">{m.amount}</b>}
            {next && <KeepDates text={next} />}
          </>
        )
      }
      mid={
        <>
          {cutProg && <CallCut p={cutProg} today={today} />}
          {stacked && track}
        </>
      }
      act={
        watchActs || (
          <>
            <button className="btn btn-ghost" type="button" aria-expanded={open} aria-controls={logId} onClick={() => setOpen(!open)}>
              {open ? 'とじる' : '内容と経過を見る'}
              <span className="sr">：{ai ? quoted : m.title}</span>
            </button>
            <DropButton undo={undo} kind="matter" id={v.w.id} what={`${quoted}のウォッチをやめる`} />
          </>
        )
      }
      more={
        <>
          {!stacked && track}
          <MoreArea id={logId} open={open}>
            <MatterMore m={m} fresh={fresh} />
            {watchActs && <div className="k-acts">{watchActs}</div>}
          </MoreArea>
        </>
      }
    />
  );
}

/** ウォッチの控えだけで出す行の名前（控えに、AIが書いた題の印があれば、札を付ける） */
const SavedName = ({ w }: { w: MatterView['w'] }): ReactNode => (
  <>
    <Ja text={w.title || w.id} title />
    {w.title && w.ai && <AiTag link />}
  </>
);

/**
 * 追っている案件のうち、案件のファイルが届くのを待っているもの・ファイルが読めなかったもの。
 * 「見当たりません」とは言わず、外させもしない。読めなかったときは、そのファイルだけを読み直せる
 * （届くと、同じ id の行に入れかわる。フォーカスは App.tsx が、同じ id の行に移す）
 */
export function LaterMatter({ w, failed }: { w: MatterView['w']; failed: boolean }) {
  const { store } = useApp();
  return (
    <Row
      wide
      className="wm"
      id={`wm-${w.id}`}
      tabIndex={-1}
      nameId={`wmt-${w.id}`}
      aria-busy={!failed}
      when={null}
      name={<SavedName w={w} />}
      mid={
        <LoadFailed
          what="この案件の中身"
          size="line"
          onRetry={() => {
            // フォーカスは、1行ではなく行に置く（届くと同じ id の行に入れかわり、App.tsx がフォーカスをそこへ移す）
            document.getElementById(`wm-${w.id}`)?.focus();
            store.retryFile('matters');
          }}
          waiting={failed ? null : <span>この案件の中身を読み込んでいます…</span>}
        />
      }
      act={null}
    />
  );
}

/** 読めた案件のファイルに無い（か、ファイルがまだ無く、動きからも作れない）案件。名前は、ウォッチの控えの題 */
export function LostMatter({ w, undo }: { w: MatterView['w'] } & Pick<WatchPart, 'undo'>) {
  return (
    <Row
      wide
      className="wm"
      id={`wm-${w.id}`}
      tabIndex={-1}
      nameId={`wmt-${w.id}`}
      when={null}
      name={<SavedName w={w} />}
      sub="いまのデータには見当たりません。一覧から外れたか、名前が変わったのかもしれません。"
      act={<DropButton undo={undo} kind="matter" id={w.id} what={`${w.ai ? AI_MARK_TEXT : ''}「${w.title || w.id}」のウォッチをやめる`} />}
    />
  );
}
