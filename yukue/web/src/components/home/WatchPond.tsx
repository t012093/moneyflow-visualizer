/**
 * 藍の池：ウォッチ中の動き。変化があればまずそれを（数は、上のメニューの「ウォッチ」の数と同じ）、次に近い締切、日の決まっていない節目。
 * 何も置いていない人には、何ができるかと、始め方を
 */
import { useMemo, type ReactNode } from 'react';
import { aiMarked } from '../../lib/aiMark.ts';
import { dayText } from '../../lib/dates.ts';
import { rowAmt, watchedDue } from '../../lib/due.ts';
import { homeWatch, pondDeadlines, pondMeta } from '../../lib/homeWatch.ts';
import { removedKey, watchWith } from '../../lib/removed.ts';
import { grantMeta } from '../../lib/homeGrants.ts';
import { hasWatches, summarizeWatch, type DeadlineTile, type UpcomingRow, type WatchChange } from '../../lib/watch.ts';
import { BAND_ANSWER, bandState, unreadText, type BandState } from '../../lib/watchRow.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { FileNote, fileWaits, watchNeeds } from '../FileNote.tsx';
import { Pond, pondRow } from '../flow/Pond.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { DayInColumn, Ja, Num } from '../Kit.tsx';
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
  const sum = store.watchSummary();
  const w = homeWatch(sum);
  const needs = watchNeeds(watch);
  const waits = fileWaits(model.data, needs);
  const unsure = waits.waiting.length > 0 || waits.failed.length > 0;
  // ウォッチの帯と同じ決め方（lib/watchRow.ts）
  const state = bandState(sum.changes.length, hasWatches(watch), { waiting: waits.waiting.length, failed: waits.failed.length }, { seen: watch.seen, checkedAt: model.watchIndex.checkedAt });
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
    return { key: d.key, soon: watchedDue(d, today).soon, body: <Deadline d={d} today={today} onDrop={() => drop(d)} /> };
  });
  /** 行の2行目と、読み上げに足す名前。人が書いた短い題で言う案件には、案件の題のAIの札を付けない */
  const meta = (r: WatchChange | UpcomingRow): Pick<Parameters<typeof PondGo>[0], 'of' | 'sub'> => {
    const { name, text } = pondMeta(r, r.kind === 'matter' ? model.matterOf(r.target.slice('wm-'.length)) : null, model.upById);
    const ai = name === r.of ? r.ai?.second : null;
    return { of: aiMarked(name, ai), sub: <AiAfter text={text} ai={ai} /> };
  };
  const lines: Line[] = [
    ...w.changes.map(c => ({
      key: `c:${c.key}`,
      soon: false,
      body: (
        <PondGo when={c.undated ? '日付は未記録' : dayText(c.date, today)} onGo={() => store.showWatch(c.target)} {...meta(c)}>
          <AiAfter text={c.text} ai={c.ai?.first} />
        </PondGo>
      )
    })),
    ...due,
    ...w.next.map(r => ({
      key: `n:${r.target}:${r.text}`,
      soon: false,
      body: (
        <PondGo when="これから" onGo={() => store.showWatch(r.target)} {...meta(r)}>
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
            {!unsure && (
              <HomeText>
                <KeepDates text={lead(state, w.count?.kind ?? null, lines.length, w.deadlines.length > 0, unreadText(model.watchIndex.checkedAt, today))} />
              </HomeText>
            )}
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

/** due は、下に締切の行が並ぶか（無ければ、締切のことは言わない）。unread は、前回よりあとに集めた情報が無いときの、つづきの文 */
function lead(state: BandState, kind: 'changes' | 'deadlines' | null, rows: number, due: boolean, unread: string): string {
  if (state === 'empty') return '気になる法案や補助金をウォッチに入れておくと、動きがあったときと、締切が近づいたときに、ここに出ます。';
  if (kind === 'changes') return due ? '前回から変わったことと、近い締切です。' : '前回から変わったことです。';
  if (kind === 'deadlines') return 'えらんだ締切が、近い順に並びます。';
  if (state === 'unread') return `${rows ? '次の節目です。' : ''}${BAND_ANSWER.unread}${unread}${rows ? '' : 'これからの締切や節目は、いまはありません。'}`;
  return rows ? '次の節目です。前回から、変化はありません。' : '前回から、変化はありません。これからの締切や節目も、いまはありません。';
}

/** 行のはじめの、数でない日：日付は「2027年」のあとでだけ、ことば（「依頼済みの人だけ」）は文節で折る */
const DayWord = ({ text }: { text: string }) => (/日（/.test(text) ? <DayInColumn text={text} /> : <Ja text={text} />);

/** 押すとウォッチの画面の、その行へ行く行。of は、どの案件・待ち受けのことか（同じ日に同じことが起きた案件が2つあっても、ボタンの名前だけで分かるように、読み上げ用に足す） */
function PondGo({ when, onGo, of, sub, children }: { when: string; onGo: () => void; of: string; sub: ReactNode; children: ReactNode }) {
  return (
    <div className="hm-pr is-go">
      <p className="hm-pd is-day">
        <DayWord text={when} />
      </p>
      <div>
        <h3>
          <button type="button" onClick={onGo}>
            <span className="hm-cl">{children}</span>
            <span className="sr">：{of}</span>
          </button>
        </h3>
        <p>{sub}</p>
      </div>
    </div>
  );
}

function Deadline({ d, today, onDrop }: { d: DeadlineTile; today: string; onDrop: () => void }) {
  const { model } = useApp();
  const v = watchedDue(d, today);
  const nameId = `hw-${d.key}`;
  const name = <AiAfter text={d.title} ai={d.ai ? d.title : null} />;
  const c = d.c;
  const grant = useMemo(() => (c?.src === 'jgrant' ? model.data.jgrants.items.find(g => g.id === c.id) : undefined), [c, model.data.jgrants.items]);
  const meta = c?.prog ? rowAmt(c.prog) : grant ? grantMeta(grant, today, false).join('・') : '';
  return (
    <div className="hm-pr">
      <p className={v.n === undefined ? 'hm-pd is-day' : 'hm-pd'}>{v.n === undefined ? <DayWord text={v.word ?? ''} /> : <Num n={v.n} before="あと" after="日" />}</p>
      <div>
        <h3 id={nameId}>{c ? <a href={routeHref(c.src === 'update' ? 'updates' : 'find', textArg(c.id))}>{name}</a> : name}</h3>
        <p>
          {v.steps.map(s => (
            <span key={s} className="sn">
              <KeepDates text={s} />
            </span>
          ))}
          <span className="nb">
            <KeepDates text={v.until} />
          </span>
          {meta && (
            <>
              <span className="hm-gap"> </span>
              <span className="hm-pm">{meta}</span>
            </>
          )}
        </p>
      </div>
      <button className="hm-drop" type="button" data-drop={`deadline:${d.key}`} aria-describedby={nameId} onClick={onDrop}>
        外す
      </button>
    </div>
  );
}
