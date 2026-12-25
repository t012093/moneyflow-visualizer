/**
 * 待ち受けに合った1件。題を押すと、画面の中のその件へ。
 * 同じ補助金の制度に、締切より前に済ませる手順の期限があれば、締切の行と同じに読む（この行の締切で）：
 * 期限の前は何がいつまでか、過ぎたら「依頼済みの人だけ」と制度の行と同じ注意の文（受付中のようには見せない）
 */
import { farDeadline, untilLabel } from '../../lib/dates.ts';
import { cutoffOf, statusWord, withDeadline } from '../../lib/find.ts';
import { grantUntil } from '../../lib/jgrants.ts';
import { isHttps } from '../../lib/updates.ts';
import { endTime, type Hit } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { OfficialLink } from '../Bits.tsx';
import { CutChip, CutPast } from '../CutLine.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Ja, P } from '../Kit.tsx';
import { AiTag } from '../UpdateBits.tsx';
import { DeadlineButton } from '../WatchBits.tsx';
import { NewMark, openCandidate } from './bits.tsx';

export function HitRow({ h, fresh, of }: { h: Hit; fresh: boolean; of: string }) {
  const { store } = useApp();
  const { today } = useUi();
  const c = h.c;
  const facts = c.prog && c.end ? withDeadline(c.prog, c.end) : null;
  const passed = !!facts && !!cutoffOf(facts, today).passed;
  // 締切とあと何日か（docs/dates.md の文の形）。Jグランツの遠い仮の締切は「定めなし（…）」で、締切のウォッチも置かない（制度をさがすの行と同じ）
  const grant = c.src === 'jgrant';
  const far = grant && farDeadline(c.end, today);
  const until = far ? grantUntil(c.end, today) : untilLabel(c.end, today, endTime(c, c.end ?? ''));
  const watchable = !!c.end && !far;
  const nameId = `wh-${of}-${c.key}`;
  return (
    <li className="w-hit">
      <h4 id={nameId}>
        <button className="k-go" type="button" onClick={() => openCandidate(store, c)}>
          <Ja text={c.title} title />
          {c.ai && <AiTag />}
        </button>
      </h4>
      <p className="w-facts">
        {fresh && <NewMark />}
        <span>{grant ? 'Jグランツ' : c.kind}</span>
        {facts && passed && <b>{statusWord(facts, today)}</b>}
        {until && (
          <span>
            <KeepDates text={`締切 ${until}`} />
          </span>
        )}
        {c.amount && <span>{c.amount}</span>}
      </p>
      {facts && <CutChip p={facts} today={today} />}
      {facts && passed && <CutPast p={facts} today={today} />}
      <P className="k-hint">{h.why}</P>
      {(watchable || isHttps(c.url)) && (
        <div className="w-ways">
          {watchable && <DeadlineButton dkey={c.key} name={nameId} />}
          {isHttps(c.url) && <OfficialLink link={{ name: c.urlName || '公式のページ', url: c.url }} name={nameId} />}
        </div>
      )}
    </li>
  );
}
