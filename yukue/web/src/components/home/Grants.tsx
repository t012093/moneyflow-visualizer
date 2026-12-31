/**
 * 受付中の補助金（Jグランツ）。線1本が1件で、締切の日に落ちる（components/flow2/Fall.tsx）。近い締切の列に、名前を2つずつ出し、
 * 「ほかN件を見る」でその場に開く。数え方は、制度をさがすの一覧と同じ（lib/jgrants.ts の isListedGrant）
 */
import { useMemo, useRef } from 'react';
import { fileStatus } from '../../data/load.ts';
import { JGRANTS_PORTAL } from '../../lib/about.ts';
import { grantProgram } from '../../lib/callProgram.ts';
import { collectedText, dayText } from '../../lib/dates.ts';
import { fallLayout, fallList, type FallGroup, type FallLayout } from '../../lib/flow2/fall.ts';
import { grantCounts } from '../../lib/home.ts';
import { grantMeta, grantRound, nearGrants, OPEN_MAX } from '../../lib/homeGrants.ts';
import { isListedGrant, jgrantPhase } from '../../lib/jgrants.ts';
import { staleGrantsText } from '../../lib/stale.ts';
import { jgrantKey } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import type { JGrant } from '../../types.ts';
import { SrcLink } from '../Bits.tsx';
import { FileNote } from '../FileNote.tsx';
import { Fall } from '../flow2/Fall.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Ja } from '../Kit.tsx';
import { focusAdded } from '../viewFocus.ts';
import { DeadlineButton } from '../WatchBits.tsx';
import { Big, HomeHead, HomeText } from './HomeHead.tsx';
import { setHome, useHome } from './homeState.ts';

export function Grants() {
  const { model } = useApp();
  const { today } = useUi();
  const { jgrants } = model.data;
  const state = fileStatus(model.data, 'jgrants').state;
  const listed = useMemo(() => jgrants.items.filter(g => isListedGrant(g, today)), [jgrants, today]);
  const layout = useMemo(() => fallLayout(listed, today), [listed, today]);
  const soon = useMemo(() => grantCounts(listed, today).soon, [listed, today]);
  const byId = useMemo(() => new Map(listed.map(g => [g.id, g])), [listed]);
  const { later } = useHome();
  const at = collectedText(jgrants.generatedAt, today);
  /** 集めてから1週間を過ぎたら、数がいつまでの分かを、数のすぐあとで言う（古さは、いちばん上の文が言う） */
  const old = staleGrantsText(jgrants.generatedAt, today);
  if (state === 'waiting' || state === 'missing')
    return (
      <section className={`hm-due hm-sec${state === 'waiting' ? ' is-wait' : ''}`} aria-labelledby="homeGrantsH" aria-busy={state === 'waiting'}>
        <HomeHead id="homeGrantsH" title="受付中の補助金" className="is-plain">
          <FileNote keys={['jgrants']} />
          <GrantLinks />
        </HomeHead>
      </section>
    );
  if (!layout.total)
    return (
      <section className="hm-due hm-sec" aria-labelledby="homeGrantsH">
        <HomeHead id="homeGrantsH" title="受付中の補助金" className="is-plain">
          <HomeText>{`Jグランツに出ている補助金を${at ? `、${at}に` : ''}集めました。いま受付中のものは、ありません。${old ? 'そのあとに始まった補助金は、入っていません。' : ''}`}</HomeText>
          <GrantLinks />
        </HomeHead>
      </section>
    );
  return (
    <section className="hm-due hm-sec" aria-labelledby="homeGrantsH">
      <HomeHead
        id="homeGrantsH"
        title={
          <>
            受付中の補助金は <br />
            <span className="nb">
              <Big n={layout.total} />
              件。
            </span>
          </>
        }
      >
        {old && (
          <p className="hm-p hm-old">
            <KeepDates text={old} />
          </p>
        )}
        <HomeText>
          {layout.wide && `${layout.per > 1 ? `線1本は${layout.per}件` : '線1本が1件'}です。締切の日に、その数だけ線が落ちます。`}
          {layout.soon > 0 && `${layout.wide ? '赤い線の' : ''}${layout.soon}件は、2週間以内に締切です。`}
          {soon > 0 && `受付が始まる前のものが、${soon}件入っています。`}
          {!old && `Jグランツに出ている補助金を${at ? `、${at}に` : ''}集めました。`}
        </HomeText>
        <GrantLinks />
      </HomeHead>
      <FarDays layout={layout} today={today} />
      <Fall layout={layout} open={later} onOpen={openLater}>
        {g => <Column g={g} byId={byId} />}
      </Fall>
    </section>
  );
}

/** 細い画面で、先の締切の列を開く。フォーカスは、足した1つめの補助金へ */
function openLater(): void {
  setHome({ later: true });
  requestAnimationFrame(() => {
    const added = document.querySelectorAll('.hm-due .is-rest .hm-gr > li');
    focusAdded(added[0], added.length, false);
  });
}

function GrantLinks() {
  const { store } = useApp();
  return (
    <p className="hm-links">
      <button className="lnk" type="button" onClick={() => store.setFindMode('jgrants')}>
        受付中の補助金を見る
      </button>
      <SrcLink link={{ name: '出典：Jグランツ', url: JGRANTS_PORTAL }} />
    </p>
  );
}

/** 帯の数は絵の一部なので、近い締切の列より先の日の件数を、読み上げのための一覧で */
function FarDays({ layout, today }: { layout: FallLayout; today: string }) {
  const rest = fallList(layout).slice(layout.near.reduce((n, g) => n + g.days.length, 0));
  if (!layout.wide || !rest.length) return null;
  return (
    <ul className="sr" aria-label="先の締切と件数">
      {rest.map(d => (
        <li key={d.end ?? ''}>{`${d.end ? dayText(d.end, today) : 'それ以降'} ${d.count}件`}</li>
      ))}
    </ul>
  );
}

function Column({ g, byId }: { g: FallGroup; byId: ReadonlyMap<string, JGrant> }) {
  const { store } = useApp();
  const { pf, today } = useUi();
  const list = useRef<HTMLUListElement>(null);
  const opened = useHome().columns;
  const open = opened.includes(g.key);
  const all = useMemo(() => nearGrants(g.ids, byId, pf.pref), [g, byId, pf.pref]);
  // 1件だけをたたまない
  const shown = open || all.length <= 3 ? all : all.slice(0, 2);
  const rest = all.length - shown.length;
  // どの日の補助金かを、読み上げの名前で言う（法案の「ほかN件を見る」や、ほかの日の列と、数が同じことがある）
  const which = <span className="sr">{`：締切が${g.dates.join(g.joint)}の補助金`}</span>;
  const showAll = (): void => {
    setHome({ columns: [...opened, g.key] });
    requestAnimationFrame(() => focusAdded(list.current?.children[shown.length], rest, false));
  };
  return (
    <>
      <ul className="hm-gr" ref={list}>
        {shown.map(x => (
          <Grant key={x.id} g={x} withDay={g.days.length > 1} today={today} />
        ))}
      </ul>
      {rest > 0 &&
        (all.length > OPEN_MAX ? (
          <button className="lnk" type="button" onClick={() => store.setFindMode('jgrants')}>
            {`ほか${rest}件は一覧で見る`}
            {which}
          </button>
        ) : (
          <button className="lnk" type="button" onClick={showAll}>
            {`ほか${rest}件を見る`}
            {which}
          </button>
        ))}
    </>
  );
}

function Grant({ g, withDay, today }: { g: JGrant; withDay: boolean; today: string }) {
  const { model } = useApp();
  const id = `hj-${g.id}`;
  const prog = grantProgram(g, model);
  const round = grantRound(prog, g.end, today);
  return (
    <li>
      <h4 id={id}>
        <a href={routeHref('find', textArg(g.id))}>
          <Ja text={g.title} title />
        </a>
      </h4>
      {round.map(t => (
        <p className="hm-cut" key={t}>
          <KeepDates text={t} />
        </p>
      ))}
      <p className="hm-gm">
        <KeepDates text={grantMeta(g, today, withDay).join('・')} />
      </p>
      {jgrantPhase(g, today, prog) !== 'closed' && <DeadlineButton dkey={jgrantKey(g.id)} name={id} />}
    </li>
  );
}
