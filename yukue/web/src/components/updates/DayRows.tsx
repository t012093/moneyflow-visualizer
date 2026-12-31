/** 「そのほかの発表」：日ごとに1行（日付と件数）。開くと、その日の発表の題が、公式のページへのリンクで並ぶ */
import { dayParts, dayText } from '../../lib/dates.ts';
import { aiTitle, safeLinks, type DayGroup } from '../../lib/updates.ts';
import { useOpened } from '../kept.ts';
import { Num } from '../Kit.tsx';
import { PlainLink } from './CallList.tsx';
import { RowToggle } from './ChangeRows.tsx';

function Day({ g, H, today }: { g: DayGroup; H: 'h3' | 'h4'; today: string }) {
  const [open, toggle] = useOpened(`up-day:${g.date}`, () => false);
  const d = dayParts(g.date);
  const id = `chg-day-${g.date}`;
  const text = dayText(g.date, today);
  return (
    <li className="chg">
      <div className="chg-r">
        <H className="chg-n">
          <span className="sr">{text}：</span>
          <Num n={g.items.length} after="件" />
        </H>
        <p className="chg-day" aria-hidden="true">
          <b>{d ? d.md : text}</b>
          {d && <span>（{d.dow}）</span>}
        </p>
        <RowToggle open={open} controls={id} of={`${text}の発表`} onClick={() => void toggle()} />
      </div>
      <div className="chg-d" id={id} hidden={!open}>
        {open && (
          <ul className="chg-pls">
            {g.items.map(u => (
              <PlainLink key={u.id} id={u.id} name={u.title || '題の記録が無い発表'} ai={aiTitle(u)} url={safeLinks(u.links)[0]?.url ?? null} sub={u.ministry} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/** under は、上に小見出しがあるか（あれば、日の見出しを1つ下げる） */
export function DayRows({ days, under = false, today }: { days: readonly DayGroup[]; under?: boolean; today: string }) {
  return (
    <ol className="chg-rows is-days">
      {days.map(g => (
        <Day key={g.date} g={g} H={under ? 'h4' : 'h3'} today={today} />
      ))}
    </ol>
  );
}
