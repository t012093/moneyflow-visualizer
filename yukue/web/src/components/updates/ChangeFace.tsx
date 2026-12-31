/**
 * 変わること1つの、見せ方：いつから（左の列）と、いくらから、いくらに。
 * ことばと数の分け方は lib/changes.ts（startView・toFace）。ここは、形だけ
 */
import { fromWord, toFace, toLabel, type StartView } from '../../lib/changes.ts';
import type { Change } from '../../types.ts';
import { Ja, P } from '../Kit.tsx';

/** いつから：「2027年 4月1日（木）から あと91日」。soon は、2週間以内（朱） */
export function StartDay({ at, soon = false }: { at: Pick<StartView, 'top' | 'main' | 'sub' | 'state'>; soon?: boolean }) {
  return (
    <p className={soon ? 'chg-day is-soon' : 'chg-day'}>
      {at.top && <span className="chg-y">{at.top}</span>}
      <b>{at.main}</b>
      {at.sub && (
        <span>
          <Ja text={at.sub} />
        </span>
      )}
      {at.state && (
        <>
          {' '}
          <span className="chg-z">
            <Ja text={at.state} />
          </span>
        </>
      )}
    </p>
  );
}

/** いまの額から、これからの額への矢印（読み上げは、これからの額の前の「これから」） */
const Arrow = () => (
  <svg className="chg-arr" viewBox="0 0 46 14" width="46" height="14" aria-hidden="true" focusable="false">
    <path d="M2 7H43M37 1.5L43 7L37 12.5" />
  </svg>
);

/** これからの額：数は大きく、短いことばは中くらい、句は読む大きさ */
function To({ to }: { to: string }) {
  const { kind, parts } = toFace(to);
  if (kind === 'text') return <Ja text={to} />;
  return (
    <>
      {parts.map((p, i) => (p.big ? <span key={i} className="n">{p.t}</span> : p.t))}
    </>
  );
}

/** いくらから、いくらに。変わる前の額が無いもの（新しくつくるもの）は、札（「新しく」）と、つくるもの */
export function ChangeFace({ c, start }: { c: Change; start: StartView | null }) {
  const text = toFace(c.to).kind === 'text';
  const from = fromWord(start);
  return (
    <div className="chg-c">
      {c.from ? (
        <p className={text ? 'chg-ft is-text' : 'chg-ft'}>
          <span className="chg-a">
            <i>{from}</i>
            <Ja text={c.from} />
          </span>
          <span className="chg-to">
            <Arrow />
            <b className="chg-b">
              <span className="sr">{from === 'いま' ? 'これから' : 'いまは'}</span>
              <To to={c.to} />
            </b>
          </span>
        </p>
      ) : (
        <p className={text ? 'chg-ft is-new is-text' : 'chg-ft is-new'}>
          <span className="chg-lb">{toLabel(c)}</span>
          <b className="chg-b">
            <To to={c.to} />
          </b>
        </p>
      )}
      {c.note && <P className="chg-w">{c.note}</P>}
    </div>
  );
}
