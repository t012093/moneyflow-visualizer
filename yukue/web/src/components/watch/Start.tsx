/**
 * まだ何も置いていないときの「はじめに」：いま動いている案件を1回押すだけで足せる行と、待ち受けの例（締切の置き方は、すぐ下の「締切」の節が言う）。
 * 案件の行（CandidateRow）と例（Examples）は、「ほかに動いている案件」と待ち受けの欄でも使う
 */
import type { OptionalKey } from '../../data/load.ts';
import { callProgram } from '../../lib/callProgram.ts';
import { plainTitle } from '../../lib/matters.ts';
import { callDetail, matterAiTitle, matterCall, matterStage } from '../../lib/updates.ts';
import type { Condition } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { Matter } from '../../types.ts';
import { FileNote, fileUnsure } from '../FileNote.tsx';
import { Ic } from '../Icons.tsx';
import { Ja, P, Row, Rows, Section } from '../Kit.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { AiTag, Phrases } from '../UpdateBits.tsx';
import { HitCount } from './bits.tsx';

export interface Example {
  phrase: string;
  cond: Condition;
  hits: number;
}

/**
 * 1回押すとウォッチに足せる案件。行のどこを押してもよい。左は、いまの段階か、公募・意見募集のきょうの状態。
 * idPre は、押すところの id の前（同じ案件が、待ち受けの下書きと「ほかに動いている案件」の両方に並ぶことがある）
 */
export function CandidateRow({ m, onAdd, idPre = 'wa' }: { m: Matter; onAdd: (id: string) => void; idPre?: string }) {
  const { model } = useApp();
  const { today } = useUi();
  // 同じ公募の制度に、締切より前の手順の期限があれば、そのことも（政策の動きの行と同じ。lib/callProgram.ts）
  const call = matterCall(m, model.upById, today, u => callProgram(u, model));
  const st = matterStage(m, model.upById);
  const plain = plainTitle(m, model.upById);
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
        <button className="k-go" type="button" id={`${idPre}-${m.id}`} onClick={() => onAdd(m.id)}>
          <span className="sr">ウォッチに足す：</span>
          <Ja text={model.nameOf(m)} title />
          {matterAiTitle(m, model.upById) && <AiTag />}
        </button>
      }
      sub={plain ? <Ja text={plain} title /> : call && <KeepDates text={callDetail(call, today)} />}
      act={
        <span className="tog" aria-hidden="true">
          <Ic name="plus" />
          ウォッチする
        </span>
      }
    />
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
    <Section id="w-start" className="w-start" title="はじめに" note={props.suggested.length > 0 && 'いま動いている案件からえらぶと、ウォッチに足せます。'}>
      {/* 案件のファイルが届くまで・読めなかったときは、候補を動きから作らず、そう書く（届けば、ここに候補が入る） */}
      <FileNote keys={props.notes} what="いま動いている案件" />
      {props.suggested.length > 0 && (
        <Rows label="いま動いている案件からえらぶ">
          {props.suggested.map(m => (
            <CandidateRow key={m.id} m={m} onAdd={props.onMatter} />
          ))}
        </Rows>
      )}
      <Examples items={props.examples} onAdd={props.onExample} />
    </Section>
  );
}
