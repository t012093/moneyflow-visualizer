/**
 * まだ何も置いていないときの「はじめに」：いま動いている案件を1回押すだけで足せる行と、待ち受けの例、締切の置き方。
 * 案件の行（CandidateRow）と例（Examples）は、「ほかに動いている案件」と待ち受けの欄でも使う
 */
import { useRef, useState } from 'react';
import type { OptionalKey } from '../../data/load.ts';
import { callProgram } from '../../lib/callProgram.ts';
import { callDetail, matterAiTitle, matterCall, matterStage } from '../../lib/updates.ts';
import type { Condition } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { Matter } from '../../types.ts';
import { FileNote, fileUnsure } from '../FileNote.tsx';
import { Ic } from '../Icons.tsx';
import { Ja, jumpTo, P, Row, Rows, Section } from '../Kit.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { AiTag, Phrases } from '../UpdateBits.tsx';
import { focusAdded } from '../viewFocus.ts';
import { HitCount } from './bits.tsx';

/** 「はじめに」に、はじめに出す候補の数 */
const START_FIRST = 6;

export interface Example {
  phrase: string;
  cond: Condition;
  hits: number;
}

/** 1回押すとウォッチに足せる案件。行のどこを押してもよい。左は、いまの段階か、公募・意見募集のきょうの状態 */
export function CandidateRow({ m, onAdd }: { m: Matter; onAdd: (id: string) => void }) {
  const { model } = useApp();
  const { today } = useUi();
  // 同じ公募の制度に、締切より前の手順の期限があれば、そのことも（政策の動きの行と同じ。lib/callProgram.ts）
  const call = matterCall(m, model.upById, today, u => callProgram(u, model));
  const st = matterStage(m, model.upById);
  const word = call ? [call.word, call.cut?.word].filter(Boolean).join('・') : (st?.word ?? '');
  return (
    <Row
      go
      wide
      className="w-cand"
      when={
        <div className="k-when">
          <p className="k-date">
            <b>
              <Phrases text={word} />
            </b>
          </p>
        </div>
      }
      name={
        <button className="k-go" type="button" id={`wa-${m.id}`} onClick={() => onAdd(m.id)}>
          <span className="sr">ウォッチに足す：</span>
          <Ja text={m.title} title />
          {matterAiTitle(m, model.upById) && <AiTag />}
        </button>
      }
      sub={call && <KeepDates text={callDetail(call, today)} />}
      act={
        <span className="tog" aria-hidden="true">
          <Ic name="plus" />
          ウォッチする
        </span>
      }
    />
  );
}

/** 足せる案件の行。はじめは first 件、残りは「ほかのN件も見る」で（数は、残りの全部。「前回からの動き」と同じ形） */
export function Candidates({ id, list, first, label, onAdd }: { id: string; list: readonly Matter[]; first: number; label: string; onAdd: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const rest = list.length - first;
  return (
    <>
      <div id={id} ref={box}>
        <Rows label={label}>
          {(all ? list : list.slice(0, first)).map(m => (
            <CandidateRow key={m.id} m={m} onAdd={onAdd} />
          ))}
        </Rows>
      </div>
      {rest > 0 && (
        <p className="k-after w-screen">
          <button
            className="btn btn-ghost"
            type="button"
            aria-expanded={all}
            aria-controls={id}
            onClick={e => {
              const byKey = e.detail === 0;
              setAll(!all);
              requestAnimationFrame(() => (all ? jumpTo(id) : focusAdded(box.current?.querySelectorAll('.w-cand')[first], rest, byKey)));
            }}
          >
            {all ? `はじめの${first}件だけにする` : `ほかの${rest}件も見る`}
          </button>
        </p>
      )}
    </>
  );
}

/** 待ち受けの例：押すと、その条件で待ち受ける */
export function Examples({ items, onAdd }: { items: readonly Example[]; onAdd: (c: Condition) => void }) {
  const { model } = useApp();
  if (!items.length) return null;
  return (
    <div className="k-after w-ex">
      <h3 className="k-h3">待ち受けの例</h3>
      <P className="k-hint">押すと、その条件で待ち受けます。</P>
      <div className="chips">
        {items.map(x => (
          <button className="chip" type="button" key={x.phrase} onClick={() => onAdd(x.cond)}>
            {`${x.phrase}が出たら`}
            <small>
              <HitCount n={x.hits} grants={fileUnsure(model.data, 'jgrants')} pre="いま" />
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Start(props: { suggested: readonly Matter[]; examples: readonly Example[]; notes: OptionalKey[]; onMatter: (id: string) => void; onExample: (c: Condition) => void }) {
  return (
    <Section id="w-start" className="w-start" title="はじめに" note={props.suggested.length > 0 && 'いま動いている案件から選ぶと、ウォッチに足せます。'}>
      {/* 案件のファイルが届くまで・読めなかったときは、候補を動きから作らず、そう書く（届けば、ここに候補が入る） */}
      <FileNote keys={props.notes} what="いま動いている案件" />
      {props.suggested.length > 0 && (
        <Candidates id="w-cands" list={props.suggested} first={START_FIRST} label="いま動いている案件から選ぶ" onAdd={props.onMatter} />
      )}
      <Examples items={props.examples} onAdd={props.onExample} />
      <P className="k-text k-after">締切は、「制度をさがす」の「ウォッチする」や、「政策の動き」の「締切をウォッチ」から置けます。</P>
    </Section>
  );
}
