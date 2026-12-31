/**
 * マイページの、準備している申請と、提出した申請（lib/me.ts の myApps で分けたもの）。
 * 行は、どの画面とも同じ形（Kit.tsx の Row）。「やめる」は、その場所に1行を残し、「もどす」で元の記録のままもどる（Undo.tsx）
 */
import { hasDraft } from '../../lib/apply.ts';
import { rowTodo } from '../../lib/applyPage.ts';
import { cutoffOf } from '../../lib/find.ts';
import { programDue, rowAmt, rowWho, shortName } from '../../lib/due.ts';
import { myApps, type AppEntry } from '../../lib/me.ts';
import { prepOf, prepProgress } from '../../lib/prep.ts';
import { appsWith, type Removed } from '../../lib/removed.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { CutChip, CutPast } from '../CutLine.tsx';
import { DoneWhen } from '../DoneWhen.tsx';
import { dueRow, Fold, Ja, P, Prog, Row, Rows, Section, When } from '../Kit.tsx';
import { ProgramAct } from '../ProgramAct.tsx';
import { useStay, useStayRow } from '../stayRow.ts';
import { UndoLine, useUndo } from '../Undo.tsx';
import { StaleLine, useStale } from '../Unsaved.tsx';

/** 提出した申請を、はじめから出す数。これより古いものは、たたむ */
const DONE_SHOWN = 5;

/** 進みぐあいの1行：書類（無ければ対象の確認）の数。そろったあとや、書類の前にすることが残っているときは、次にすることも */
function Progress({ p, rec }: AppEntry) {
  const { pf, today } = useUi();
  const prep = prepOf(p, pf, rec, today);
  const at = prepProgress(prep);
  const draft = p.apply?.draft;
  const next = rowTodo(prep, !!draft && hasDraft(draft, rec));
  if (!at) return next ? <P className="k-state">{next}</P> : null;
  return (
    <Prog done={at.done} all={at.all}>
      <span className="sn">
        <Ja text={at.text} />
      </span>
      {at.done >= at.all && next && (
        <span className="sn">
          <Ja text={next} />
        </span>
      )}
    </Prog>
  );
}

/** 締切より前の手順の期限（ある制度だけ） */
function Cut({ p }: Pick<AppEntry, 'p'>) {
  const { today } = useUi();
  const cut = cutoffOf(p, today);
  if (!cut.next && !cut.passed) return null;
  return (
    <div className="k-more">
      <CutPast p={p} today={today} />
      <CutChip p={p} today={today} />
    </div>
  );
}

function LiveRow({ p, rec, onDrop }: AppEntry & { onDrop: () => void }) {
  const { today } = useUi();
  const stay = useStayRow(p, today);
  return (
    <Row
      {...dueRow(programDue(p, today))}
      {...stay}
      data-app={p.id}
      name={shortName(p)}
      sub={rowWho(p)}
      amount={rowAmt(p)}
      mid={<Progress p={p} rec={rec} />}
      act={
        <>
          <ProgramAct p={p} chosen />
          <button className="lnk" type="button" data-drop={`app:${p.id}`} onClick={onDrop}>
            やめる<span className="sr">：{shortName(p)}</span>
          </button>
        </>
      }
      more={<Cut p={p} />}
    />
  );
}

function DoneRow({ p, rec }: AppEntry) {
  return <Row data-app={p.id} when={<DoneWhen done={rec.done} />} name={shortName(p)} sub={rowWho(p)} amount={rowAmt(p)} act={<ProgramAct p={p} chosen />} />;
}

function GoneRow({ name, r, back }: { name: string; r: Removed; back: (r: Removed) => void }) {
  return (
    <li className="k-row">
      <UndoLine name={name} onBack={() => back(r)}>
        の準備の記録を消しました。
      </UndoLine>
    </li>
  );
}

/** 準備している申請 */
export function LiveApps() {
  const { model } = useApp();
  const st = useUi();
  const undo = useUndo();
  const stale = useStale();
  const goneOf = (id: string): Removed | undefined => undo.gone.find(r => r.kind === 'app' && r.id === id);
  const list = myApps(model.programs, appsWith(st.apps, undo.gone), st.today, useStay());
  const shown = list.live.filter(x => !goneOf(x.p.id));
  const now = shown.length;
  const lines = shown.some(x => programDue(x.p, st.today).line !== undefined);
  return (
    <Section id="me-apps" title="準備している申請" n={now || undefined} note={now > 0 && (lines ? '締切が近い順。下の線は、残りの日数です（右はしで30日）。' : undefined)}>
      <StaleLine on={stale.line} n={stale.n} className="keep-at" />
      {!list.live.length && !list.lost.length && (
        <>
          <P className="k-empty">まだありません。</P>
          <P className="k-text">
            「制度をさがす」で「申請の準備をする」を押すか、条件や書類に印を付けると、ここに残ります。
            <a className="lnk me-in" href={routeHref('find')}>
              制度をさがす
            </a>
          </P>
        </>
      )}
      {list.live.length > 0 && (
        <Rows ordered>
          {list.live.map(x => {
            const gone = goneOf(x.p.id);
            return gone ? <GoneRow key={x.p.id} name={shortName(x.p)} r={gone} back={undo.back} /> : <LiveRow key={x.p.id} {...x} onDrop={() => stale.act(() => undo.take('app', x.p.id))} />;
          })}
        </Rows>
      )}
      {list.lost.length > 0 && (
        <Rows label="いまの一覧に無い制度の記録" className="me-lost">
          {list.lost.map(id => {
            const gone = goneOf(id);
            return gone ? (
              <GoneRow key={id} name="いまの一覧に無い制度" r={gone} back={undo.back} />
            ) : (
              <Row
                key={id}
                data-app={id}
                when={<When word="一覧に無い" />}
                name="いまの一覧に無い制度の記録"
                sub="前に準備した制度が、いまの一覧にありません。記録は、このブラウザーに残っています。"
                act={
                  <button className="lnk" type="button" data-drop={`app:${id}`} onClick={() => stale.act(() => undo.take('app', id))}>
                    記録を消す
                  </button>
                }
              />
            );
          })}
        </Rows>
      )}
    </Section>
  );
}

/** 提出した申請（1件も無ければ、節ごと出さない） */
export function DoneApps({ list }: { list: readonly AppEntry[] }) {
  if (!list.length) return null;
  const rows = (xs: readonly AppEntry[]) => (
    <Rows>
      {xs.map(x => (
        <DoneRow key={x.p.id} {...x} />
      ))}
    </Rows>
  );
  const rest = list.slice(DONE_SHOWN);
  return (
    <Section id="me-done" title="提出した申請" n={list.length}>
      {rows(list.slice(0, DONE_SHOWN))}
      {rest.length > 0 && (
        <Fold label={`前に提出したもの（${rest.length}件）`} rest>
          {rows(rest)}
        </Fold>
      )}
    </Section>
  );
}
