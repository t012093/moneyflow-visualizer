/**
 * 藍の池：ウォッチ中の動き。変化があればまずそれを（数は、上のメニューの「ウォッチ」の数と同じ）、つぎに近い締切、日の決まっていない節目。
 * 何も置いていない人には、何ができるかと、始め方を
 */
import { useMemo, type ReactNode } from 'react';
import { dayText } from '../../lib/dates.ts';
import { dueView, rowAmt } from '../../lib/due.ts';
import { cutNextText, cutPastText } from '../../lib/find.ts';
import { homeWatch, pondDeadlines } from '../../lib/homeWatch.ts';
import { removedKey, watchWith } from '../../lib/removed.ts';
import { grantMeta } from '../../lib/homeGrants.ts';
import { changeMeta, endLabel, hasWatches, NEAR_DAYS, summarizeWatch, type DeadlineTile } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { FileNote, fileWaits, watchNeeds } from '../FileNote.tsx';
import { Pond, pondRow } from '../flow/Pond.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Num } from '../Kit.tsx';
import { UndoLine, useUndo } from '../Undo.tsx';
import { StaleLine, useStale } from '../Unsaved.tsx';
import { AiAfter } from '../UpdateBits.tsx';
import { Big, HomeText } from './HomeHead.tsx';

interface Line {
  key: string;
  soon: boolean;
  body: ReactNode;
}

export function WatchPond() {
  const { store, model } = useApp();
  const { watch, today } = useUi();
  const undo = useUndo();
  const w = homeWatch(store.watchSummary());
  const needs = watchNeeds(watch);
  const waits = fileWaits(model.data, needs);
  const unsure = waits.waiting.length > 0 || waits.failed.length > 0;
  const stale = useStale();
  const drop = (d: DeadlineTile): void => stale.act(() => undo.take('deadline', d.key));
  // 外した行は、もとあった所に、もどすための1行として残す
  const gone = new Map(undo.gone.flatMap(r => (r.kind === 'deadline' ? [[r.item.key, r] as const] : [])));
  const whole = useMemo(
    () => (undo.gone.length ? summarizeWatch(watchWith(watch, undo.gone), model.watchIndex, { matterOf: model.matterOf, themeName: model.themeName }, today).deadlines : null),
    [undo.gone, watch, model, today]
  );
  const due = (whole ? pondDeadlines(w.deadlines, whole, new Set(gone.keys())) : w.deadlines).map((d): Line => {
    const r = gone.get(d.key);
    if (r) return { key: removedKey(r), soon: false, body: <UndoLine name={r.item.title} onBack={() => undo.back(r)} /> };
    return { key: d.key, soon: !d.stepPast && d.left <= NEAR_DAYS, body: <Deadline d={d} today={today} onDrop={() => drop(d)} /> };
  });
  const lines: Line[] = [
    ...w.changes.map(c => ({
      key: `c:${c.key}`,
      soon: false,
      body: (
        <PondGo when={c.undated ? '日付は未記録' : dayText(c.date, today)} onGo={() => store.showWatch(c.target)} sub={<AiAfter text={changeMeta(c.kind, c.of)} ai={c.ai?.second} />}>
          <AiAfter text={c.text} ai={c.ai?.first} />
        </PondGo>
      )
    })),
    ...due,
    ...w.next.map(r => ({
      key: `n:${r.target}:${r.text}`,
      soon: false,
      body: (
        <PondGo when="これから" onGo={() => store.showWatch(r.target)} sub={<AiAfter text={changeMeta(r.kind, r.of)} ai={r.ai?.second} />}>
          <AiAfter text={r.text} ai={r.ai?.first} />
        </PondGo>
      )
    }))
  ];
  return (
    <section className="hm-pond" aria-labelledby="homeWatchH">
      <Pond>
        <div className={lines.length ? 'hm-pond-g' : 'hm-pond-g is-none'}>
          <div className="fl-pond-head">
            <h2 id="homeWatchH">
              {w.count ? (
                <>
                  {w.count.kind === 'changes' ? 'ウォッチ中の変化は ' : 'ウォッチ中の締切は '}
                  <br className="hm-w" />
                  <span className="nb">
                    <Big n={w.count.n} />
                    件。
                  </span>
                </>
              ) : (
                'ウォッチ中の動き'
              )}
            </h2>
            {!unsure && <HomeText>{lead(hasWatches(watch), w.count?.kind ?? null, lines.length)}</HomeText>}
            <FileNote keys={needs} />
            <StaleLine on={stale.line} n={stale.n} />
            <p className="hm-links">
              <a className="lnk" href={routeHref('watch')}>
                {hasWatches(watch) ? (w.more ? `ほか${w.more}件も、ウォッチで見る` : 'ウォッチを見る') : 'ウォッチを始める'}
              </a>
            </p>
          </div>
          <ol id="homeWatchRows">
            {lines.map((l, i) => {
              const row = pondRow(i, lines.length, l.soon);
              return (
                <li key={l.key} className={`${row.className}${l.soon ? ' is-near' : ''}`} style={row.style}>
                  {l.body}
                </li>
              );
            })}
          </ol>
        </div>
      </Pond>
    </section>
  );
}

function lead(any: boolean, kind: 'changes' | 'deadlines' | null, rows: number): string {
  if (!any) return '気になる法案や補助金を置いておくと、動きがあったときと、締切が近づいたときに、ここに出ます。';
  if (kind === 'changes') return '前回見たときから変わったことと、近い締切です。';
  if (kind === 'deadlines') return '選んだ締切が、近い順に並びます。';
  return rows ? '次の節目です。前回見たときから、変化はありません。' : '前回見たときから、変化はありません。これからの締切や節目も、いまはありません。';
}

/** 押すとウォッチの画面の、その行へ行く行 */
function PondGo({ when, onGo, sub, children }: { when: string; onGo: () => void; sub: ReactNode; children: ReactNode }) {
  return (
    <div className="hm-pr is-go">
      <p className="hm-pd is-day">{when}</p>
      <div>
        <h3>
          <button type="button" onClick={onGo}>
            <span className="hm-cl">{children}</span>
          </button>
        </h3>
        <p>{sub}</p>
      </div>
    </div>
  );
}

function Deadline({ d, today, onDrop }: { d: DeadlineTile; today: string; onDrop: () => void }) {
  const { model } = useApp();
  const v = dueView(d.date, today);
  const nameId = `hw-${d.key}`;
  const name = <AiAfter text={d.title} ai={d.ai ? d.title : null} />;
  const c = d.c;
  const grant = useMemo(() => (c?.src === 'jgrant' ? model.data.jgrants.items.find(g => g.id === c.id) : undefined), [c, model.data.jgrants.items]);
  const meta = c?.prog ? rowAmt(c.prog) : grant ? grantMeta(grant, today, false).join('・') : '';
  return (
    <div className="hm-pr">
      <p className={v?.n && !d.stepPast ? 'hm-pd' : 'hm-pd is-day'}>{d.stepPast ? '依頼済みの人だけ' : v?.n ? <Num n={v.n} before="あと" after="日" /> : (v?.word ?? v?.day)}</p>
      <div>
        <h3 id={nameId}>{c ? <a href={routeHref(c.src === 'update' ? 'updates' : 'find', textArg(c.id))}>{name}</a> : name}</h3>
        <p>
          {(d.stepPast || d.step) && (
            <span className="sn">
              <KeepDates text={d.stepPast ? `${cutPastText(d.stepPast, today)}。` : d.step ? `${cutNextText(d.step, today)}。` : ''} />
            </span>
          )}
          <span className="nb">
            <KeepDates text={`${d.step ? '申請は' : ''}${endLabel(d, today)}まで`} />
          </span>
          {meta && <span className="hm-pm">{meta}</span>}
        </p>
      </div>
      <button className="hm-drop" type="button" data-drop={`deadline:${d.key}`} aria-describedby={nameId} onClick={onDrop}>
        外す
      </button>
    </div>
  );
}
