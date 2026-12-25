/** 提出した申請の行の、いちばん左：「提出ずみ」と、提出した日。日を記録していなければ、そのこと（日付ではないので、細い字で。細い列では折り返す） */
import { doneText, NO_DAY } from '../lib/apply.ts';
import { useUi } from '../state/context.ts';
import { Ja, When } from './Kit.tsx';

export function DoneWhen({ done }: { done: string }) {
  const { today } = useUi();
  return <When word="提出ずみ" {...(done === NO_DAY ? { rest: <Ja text={NO_DAY} /> } : { date: doneText(done, today) })} />;
}
