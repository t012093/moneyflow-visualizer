/** 締切と予定：すぐ上の補助金の帯に入っていない、国の制度・意見募集・予定（lib/home.ts の homeAgenda） */
import { useMemo } from 'react';
import type { OptionalKey } from '../../data/load.ts';
import { dayText, daysBetween } from '../../lib/dates.ts';
import { dueView, programDue, rowAmt, rowWho } from '../../lib/due.ts';
import { agendaRest, homeAgenda, type HomeAgendaRow } from '../../lib/home.ts';
import { cutoffOf, deadlineTime } from '../../lib/find.ts';
import { isListedGrant } from '../../lib/jgrants.ts';
import { jgrantKey } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, updatesArg } from '../../state/route.ts';
import { FileNote, fileWaits } from '../FileNote.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { dueRow, Ja, Row, Rows, Section, When } from '../Kit.tsx';
import { AiAfter } from '../UpdateBits.tsx';
import { DeadlineButton } from '../WatchBits.tsx';

const FILES: readonly OptionalKey[] = ['calendar', 'jgrants', 'matters'];

export function Agenda() {
  const { model } = useApp();
  const { today } = useUi();
  const { data } = model;
  const { rows, hidden } = useMemo(() => {
    const band = new Set(data.jgrants.items.filter(g => isListedGrant(g, today)).map(g => jgrantKey(g.id)));
    return homeAgenda(
      {
        calendar: model.calendar,
        matters: model.matters,
        programs: model.programs,
        updates: model.updates,
        index: model.watchIndex,
        hasUpdate: id => model.upById.has(id)
      },
      today,
      { max: 5, skip: key => band.has(key) }
    );
  }, [data.jgrants.items, model, today]);
  const unsure = fileWaits(data, FILES);
  if (!rows.length && !unsure.waiting.length && !unsure.failed.length) return null;
  return (
    <Section id="homeAgenda" headId="homeAgendaH" title="締切と予定" note={rows.length > 0 && '近い順です。Jグランツの補助金は入れていません。'} className="hm-ag">
      {rows.length > 0 && (
        <Rows ordered>
          {rows.map(r => (
            <AgendaRow key={r.key} r={r} today={today} />
          ))}
        </Rows>
      )}
      <FileNote keys={FILES} what="締切と予定" />
      <Elsewhere hidden={hidden} />
    </Section>
  );
}

/** 出さなかった行の名前と時期。「…の締切」の時期に「締切」をくり返さない */
const restText = (r: HomeAgendaRow): string => `${r.title}（${r.when.replace(/^締切 /, '')}）`;

/** 出さなかった締切と予定：いくつあって、どこで見られるか */
function Elsewhere({ hidden }: { hidden: readonly HomeAgendaRow[] }) {
  const { model } = useApp();
  if (!hidden.length) return null;
  const { updates, query, listed, rest } = agendaRest(hidden, model.upById);
  return (
    <p className="k-after hm-links">
      {updates > 0 && (
        <a className="lnk" href={routeHref('updates', updatesArg({ q: query }))}>
          <KeepDates text={query ? `「政策の動き」にある、意見募集の締切${listed}件` : `「政策の動き」にある、ほかの締切${updates}件`} />
        </a>
      )}
      {rest.map(r =>
        r.href ? (
          <a key={r.key} className="lnk" href={r.href}>
            <KeepDates text={restText(r)} />
          </a>
        ) : (
          <span key={r.key}>
            <KeepDates text={restText(r)} />
          </span>
        )
      )}
    </p>
  );
}

/** 締切のある行の「いつまで」。予定（会議・決定）は「まで」と言わない。日付が目安のものは、データのことばのまま */
function whenOf(r: HomeAgendaRow, today: string): Pick<Parameters<typeof Row>[0], 'when' | 'soon' | 'line'> {
  if (!r.date || r.days == null) {
    // 「例年は12月下旬（令和8年度予算は令和7年12月26日）」のような長いことばは、かっこから先を小さく
    const at = r.when.indexOf('（');
    return { when: at > 0 ? <When word={r.when.slice(0, at)} rest={<Ja text={r.when.slice(at)} />} /> : <When word={r.when} /> };
  }
  const due = dueView(r.date, today, r.time);
  if (!due) return { when: <When word={r.when} /> };
  if (r.kind !== 'calendar') return dueRow(due);
  return { when: <When word={due.word} n={due.n} day={due.day} date={due.date} /> };
}

function AgendaRow({ r, today }: { r: HomeAgendaRow; today: string }) {
  const { model } = useApp();
  const nameId = `ha-${r.key}`;
  const p = r.program ? model.programs.find(x => x.id === r.program) : undefined;
  const step = p && cutoffOf(p, today).next;
  const title = p && !step ? p.name : r.title;
  const name = <AiAfter text={title} ai={r.ai?.first} />;
  return (
    <Row
      {...(p && !step ? dueRow(programDue(p, today)) : whenOf(r, today))}
      nameId={nameId}
      name={
        r.href ? (
          <a href={r.href}>
            <span className="hm-cl">{name}</span>
          </a>
        ) : (
          name
        )
      }
      sub={
        <>
          {p ? rowWho(p) : <AiAfter text={r.note} ai={r.ai?.second} />}
          {step && p?.deadline && <KeepDates text={`。申請の締切は${dayText(p.deadline, today)}${deadlineTime(p)}`} />}
        </>
      }
      amount={p ? rowAmt(p) : null}
      act={r.dkey && r.date && (daysBetween(today, r.date) ?? -1) >= 0 ? <DeadlineButton dkey={r.dkey} name={nameId} /> : null}
    />
  );
}
