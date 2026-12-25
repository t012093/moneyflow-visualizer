/** 載せている情報が古いことの1行（lib/stale.ts）。どれも、1週間以内に集めたものなら、何も出さない */
import { staleRecordText, staleText } from '../lib/stale.ts';
import { useApp, useUi } from '../state/context.ts';
import { KeepDates } from './KeepDates.tsx';

/** 帯の補足の、いちばん下に */
export function StaleLine() {
  const { model } = useApp();
  const { today } = useUi();
  const text = staleText(model.data.updates.generatedAt, today);
  return (
    text && (
      <p className="k-sup k-stale">
        <KeepDates text={text} />
      </p>
    )
  );
}

/** 案件や動きの段階のそばに：「12月17日（木）までの記録です。」 */
export function StaleRecord({ className }: { className?: string }) {
  const { model } = useApp();
  const { today } = useUi();
  const text = staleRecordText(model.data.updates.generatedAt, today);
  return (
    text && (
      <p className={className}>
        <KeepDates text={text} />
      </p>
    )
  );
}
