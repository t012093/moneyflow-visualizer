/** 「意見を出せること」：受付中の意見募集。暮らしに近いもの（人が、ふだんのことばで名前を書いたもの）は1件ずつ、そのほかは題のリンク */
import type { CallRow } from '../../lib/changes.ts';
import { dueView } from '../../lib/due.ts';
import { aiTitle } from '../../lib/updates.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { NewTab } from '../Bits.tsx';
import { Ext } from '../Icons.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { DayAndRest, DayInColumn, Ja, Num } from '../Kit.tsx';
import { AiHelp, AiTag } from '../UpdateBits.tsx';

/** いつまで：「あと8日 1月8日（金）まで」。100日より先は、日付だけ */
function Until({ r, today }: { r: CallRow; today: string }) {
  const due = dueView(r.state.deadline, today, r.state.time);
  if (!due) return null;
  return (
    <p className={due.soon ? 'chg-day is-soon' : 'chg-day'}>
      <b>{due.n !== undefined ? <Num n={due.n} before="あと" after="日" /> : (due.word ?? <DayInColumn text={due.day ?? ''} />)}</b>
      <span>{due.date ? <DayAndRest date={due.date} rest={due.rest ?? ''} /> : due.rest}</span>
    </p>
  );
}

export function CallRows({ rows, today, label, className }: { rows: readonly CallRow[]; today: string; label?: string; className?: string }) {
  if (!rows.length) return null;
  return (
    <ol className={className ? `chg-rows is-call ${className}` : 'chg-rows is-call'} aria-label={label}>
      {rows.map(r => (
        <li className="chg" key={r.u.id}>
          <div className="chg-r">
            <div className="chg-n">
              <h3>
                <Ja text={r.name} title />
              </h3>
              {r.ministry && <p className="chg-w">{r.ministry}</p>}
            </div>
            <Until r={r} today={today} />
            {r.url && (
              <a className="btn btn-ghost chg-go" href={r.url} target="_blank" rel="noopener">
                募集のページ
                <Ext />
                <span className="sr">：{r.name}</span>
                <NewTab />
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

interface Plain {
  id: string;
  name: string;
  /** 題を、AIが書いたか */
  ai: boolean;
  url: string | null;
  sub: string;
}

/** 題のリンク1つと、その下の1行（いつまで・出したところ）。公式のページの無いものは、動きの一覧の1件へ */
function PlainLink({ r: { id, name, ai, url, sub } }: { r: Plain }) {
  const mark = ai && (
    <>
      <span className="ai-gap"> </span>
      <AiTag />
    </>
  );
  return (
    <li>
      {url ? (
        <a className="chg-pl" href={url} target="_blank" rel="noopener">
          <Ja text={name} title tail={<Ext />} />
          {mark}
          <NewTab />
        </a>
      ) : (
        <a className="chg-pl" href={routeHref('updates', textArg(id))}>
          <Ja text={name} title />
          {mark}
        </a>
      )}
      {sub && (
        <span className="chg-ps">
          <KeepDates text={sub} />
        </span>
      )}
    </li>
  );
}

/** 題のリンクの並び。AIの札は題のリンクの中に置くので、札の説明は、並びの前に1回だけ */
export function PlainLinks({ rows }: { rows: readonly Plain[] }) {
  if (!rows.length) return null;
  return (
    <>
      {rows.some(r => r.ai) && <AiHelp />}
      <ul className="chg-pls">
        {rows.map(r => (
          <PlainLink key={r.id} r={r} />
        ))}
      </ul>
    </>
  );
}

export function CallLinks({ rows, today }: { rows: readonly CallRow[]; today: string }) {
  return (
    <PlainLinks
      rows={rows.map(r => {
        const due = dueView(r.state.deadline, today, r.state.time);
        return { id: r.u.id, name: r.name, ai: aiTitle(r.u), url: r.url, sub: [due && `${due.date ?? due.day}${due.rest}`, r.ministry].filter(Boolean).join('・') };
      })}
    />
  );
}
