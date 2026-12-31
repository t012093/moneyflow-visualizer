/**
 * 政策の動きの行の、いちばん左：締切まであと何日か、いまの段階か状態、種類。どの行にも、終わりに種類のことばがある（締切も段階も無い動きは、種類だけ）。
 * 見出し（題）のあとに読まれるように、文書では題のうしろに置く（左に出すのは styles/updates.css）
 */
import type { CallState, RowStage } from '../../lib/updates.ts';
import { stepLabel } from '../../lib/updates.ts';
import type { RowDue } from '../../lib/updateRow.ts';
import type { UpdateItem } from '../../types.ts';
import { DayInColumn, Ja, Num } from '../Kit.tsx';
import { StageMark } from '../UpdateBits.tsx';

/** あと何日か。きょう・あしたと、100日より先の日付は、数ではなくことばで（lib/due.ts の dueView） */
function Due({ due, time }: { due: NonNullable<RowDue['due']>; time: string }) {
  const { n, word, day, date } = due;
  return (
    <>
      {n !== undefined ? (
        <p className="k-days">
          <Num n={n} before="あと" after="日" />
        </p>
      ) : (
        word !== undefined && (
          <p className="k-days is-word">
            <Ja text={word} />
          </p>
        )
      )}
      <p className="k-date">
        締切 {day ? <b><DayInColumn text={day} /></b> : <DayInColumn text={date ?? ''} />}
        {time && <span className="nb">{time}</span>}
      </p>
    </>
  );
}

interface Props {
  due: RowDue;
  /** 段階（あれば）と、行の印 */
  stage: UpdateItem['stage'];
  st: RowStage | null;
  call: CallState | null;
  /** 種類のことば */
  type: string;
}

export function UpdateWhen({ due: { due, time, closed }, stage, st, call, type }: Props) {
  return (
    <div className="k-when up-when">
      {due && <Due due={due} time={time} />}
      {stage && st && (
        <p className="up-stage" title={stage.steps.map(stepLabel).join(' → ')}>
          <StageMark st={st} call={call} />
        </p>
      )}
      {closed && (
        <p className="up-closed">
          <DayInColumn text={`${closed}で`} />
          <wbr />
          <span className="nb">締め切られました</span>
        </p>
      )}
      <p className="up-type">{type}</p>
    </div>
  );
}
