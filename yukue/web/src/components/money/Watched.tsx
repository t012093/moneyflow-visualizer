/** 池の帯：この分野の、ウォッチ中の締切（近い順）。1つもウォッチしていなければ出さない */
import { watchedDue } from '../../lib/due.ts';
import { POND_MAX, watchedIn, watchedRows } from '../../lib/money/links.ts';
import type { DeadlineTile } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import type { ThemeId } from '../../types.ts';
import { Pond, pondRow } from '../flow/Pond.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Ja, Num } from '../Kit.tsx';
import { UndoLine, useUndo } from '../Undo.tsx';
import { AiTag } from '../UpdateBits.tsx';
import { StaleLine, useStale } from '../Unsaved.tsx';

/** 開く先（このサイトの中） */
const hrefOf = (d: DeadlineTile): string | null => (!d.c ? null : routeHref(d.c.src === 'update' ? 'updates' : 'find', textArg(d.c.src === 'update' ? d.c.id : (d.c.prog?.id ?? d.c.id))));

export function Watched({ theme, name }: { theme: ThemeId; name: string }) {
  const { model } = useApp();
  const st = useUi();
  const undo = useUndo(), stale = useStale();
  const list = watchedIn(st.watch, model.watchIndex, theme, st.today);
  const gone = new Map(undo.gone.flatMap(r => (r.kind === 'deadline' ? [[r.item.key, r] as const] : [])));
  if (!list.length && !gone.size) return null;
  const rows = watchedRows(st.watch, undo.gone, model.watchIndex, theme, st.today);
  return (
    <section className="mn-pond" id="fl-watched" aria-labelledby="fl-watched-h">
      <Pond>
        <div className="mn-pg">
          <div className="fl-pond-head">
            <h2 id="fl-watched-h">{list.length ? <Ja text={`${name}の、ウォッチ中の締切は`} title /> : <Ja text={`${name}の、ウォッチ中の締切`} title />}</h2>
            {list.length > 0 && (
              <p className="mn-pn">
                <Num n={list.length} after="件。" />
              </p>
            )}
            <p>{list.length > POND_MAX ? `近い順に${POND_MAX}件を出しています。` : '締切の近い順に並びます。'}</p>
            <a className="lnk" href={routeHref('watch')}>
              ウォッチを見る
            </a>
          </div>
          <ol>
            {rows.map((d, i) => {
              // 外したものは、外したことの1行にして、もとの所に残す
              const r = gone.get(d.key);
              return (
                <li key={d.key} {...pondRow(i, rows.length, !r && watchedDue(d, st.today).soon)}>
                  {r ? <UndoLine name={d.title} ai={d.ai} onBack={() => undo.back(r)} /> : <Line d={d} today={st.today} onDrop={() => stale.act(() => undo.take('deadline', d.key))} />}
                </li>
              );
            })}
          </ol>
        </div>
        <StaleLine on={stale.line} n={stale.n} />
      </Pond>
    </section>
  );
}

function Line({ d, today, onDrop }: { d: DeadlineTile; today: string; onDrop: () => void }) {
  const v = watchedDue(d, today), href = hrefOf(d), id = `fw-${d.key}`;
  return (
    <div className="mn-pl">
      <p className="mn-left">{v.n !== undefined ? <Num n={v.n} before="あと" after="日" /> : <b>{v.word}</b>}</p>
      <div>
        <h3 id={id}>
          {href ? (
            <a href={href}>
              <Ja text={d.title} title />
              {d.ai && <AiTag />}
            </a>
          ) : (
            <Ja text={d.title} title />
          )}
        </h3>
        <p>
          {v.steps.map(s => (
            <span key={s} className="sn">
              <KeepDates text={s} />
            </span>
          ))}
          <KeepDates text={v.until} />
        </p>
      </div>
      <button className="btn btn-ghost" type="button" data-drop={`deadline:${d.key}`} aria-describedby={id} onClick={onDrop}>
        外す
      </button>
    </div>
  );
}
