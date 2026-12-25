/** 政策の動きの行の、いちばん左（いつまで・いまの状態）に出すもの。純粋な関数 */
import { dueView, type DueView } from './due.ts';
import { dayText } from './dates.ts';
import type { CallState } from './updates.ts';

export interface RowDue {
  /** 受付中の締切（あと何日・日付）。締切が無い・過ぎたときは null */
  due: DueView | null;
  /** 締切の時刻（「17時」）。無ければ '' */
  time: string;
  /** 締め切られた日と、分かれば時刻（「12月15日（火）17時」）。公募・意見募集が終わったときだけ */
  closed: string | null;
}

/**
 * 行の締切。公募・意見募集（call）は、きょうの状態で決める（終わっていれば、締め切られた日と時刻）。
 * そのほかの動きは、記録にある締切（deadline）。過ぎていれば、どちらも出さない（終わったのが何かを言えないため）
 */
export function rowDue(call: Pick<CallState, 'phase' | 'deadline' | 'time'> | null, deadline: string | null | undefined, today: string): RowDue {
  if (call?.phase === 'closed') return { due: null, time: '', closed: `${dayText(call.deadline, today)}${call.time}` };
  const time = call?.time ?? '';
  const due = dueView(call?.deadline ?? deadline, today, time);
  return { due: due && !due.over ? due : null, time, closed: null };
}
