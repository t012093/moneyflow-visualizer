/** 始めた申請：帯のメニューと、準備する制度が決まっていないとき（#apply・知らない制度・ここでは準備できない制度）の画面 */
import { useEffect, useRef } from 'react';
import { applyMenu, startedPrograms } from '../../lib/applyPage.ts';
import { programDue, rowAmt, rowWho, shortName } from '../../lib/due.ts';
import { prepOf, prepProgress } from '../../lib/prep.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import type { Program } from '../../types.ts';
import { DoneWhen } from '../DoneWhen.tsx';
import { Band, dueRow, Local, P, Prog, Row, Rows, Section, type LocalItem } from '../Kit.tsx';
import { ProgramAct } from '../ProgramAct.tsx';
import { StaleLine } from '../StaleLine.tsx';
import { useStay, useStayRow } from '../stayRow.ts';
import { notHereSaid } from '../States.tsx';
import { say } from '../viewFocus.ts';

const FIND: LocalItem = { label: '制度をさがす', href: routeHref('find') };
/** 提出したものも入る（マイページは、準備している申請と、提出した申請を分けて並べる） */
const MENU_NAME = '申請の準備の記録';

/** 帯のメニュー：始めた申請（締切の近いものから）と、制度をさがす。横に流れる幅では、いま開いているものが見える所まで流す */
export function ApplyMenu({ current }: { current: Program }) {
  const { model } = useApp();
  const st = useUi();
  const box = useRef<HTMLDivElement>(null);
  const { items, rest } = applyMenu(model.programs, st.apps, current, st.today);
  useEffect(() => {
    const on = box.current?.querySelector<HTMLElement>('[aria-current]');
    const ul = on?.closest('ul');
    if (on && ul) ul.scrollLeft += on.getBoundingClientRect().left - ul.getBoundingClientRect().left - Number.parseFloat(getComputedStyle(ul).paddingLeft);
  }, [current.id]);
  return (
    <div ref={box}>
      <Local
        label={MENU_NAME}
        items={[
          ...items.map(p => ({ label: shortName(p), href: routeHref('apply', textArg(p.id)), on: p.id === current.id })),
          ...(rest ? [{ label: 'ほかの申請', n: rest, href: routeHref('me') }] : []),
          FIND
        ]}
      />
    </div>
  );
}

function StartedRow({ p }: { p: Program }) {
  const st = useUi();
  const rec = st.apps[p.id];
  const prog = prepProgress(prepOf(p, st.pf, rec, st.today));
  const stay = useStayRow(p, st.today);
  const due = rec?.done ? { when: <DoneWhen done={rec.done} /> } : dueRow(programDue(p, st.today));
  return (
    <Row
      {...due}
      {...(rec?.done ? null : stay)}
      nameId={`ap-m-${p.id}`}
      name={shortName(p)}
      sub={rowWho(p)}
      amount={rowAmt(p)}
      mid={
        !rec?.done && prog ? (
          <Prog done={prog.done} all={prog.all}>
            <span className="sn">
              {prog.text}
              {prog.end && <span className="k-long">{prog.end}</span>}
            </span>
          </Prog>
        ) : null
      }
      act={<ProgramAct p={p} chosen />}
    />
  );
}

/** 準備する制度が決まっていないとき。asked は、アドレスが指した制度（無ければ、まだえらんでいない） */
export function ApplyNone({ asked }: { asked: string }) {
  const { model } = useApp();
  const st = useUi();
  const known = asked ? model.programs.find(x => x.id === asked) : undefined;
  const how = model.programs.some(x => x.apply)
    ? '「制度をさがす」で制度をえらび、「申請の準備をする」か「条件を確かめる」を押すと、ここで準備できます。'
    : '申請の準備ができる制度は、いまのところありません。';
  const missing = known
    ? { title: `「${known.name}」は、ここでは申請の準備ができません`, text: '申請のしかたは、「制度をさがす」にある公式ページで確かめてください。' }
    : asked
      ? { title: '指定された制度が見つかりませんでした', text: how }
      : null;
  const said = missing ? notHereSaid(missing.title, missing.text) : '';
  useEffect(() => {
    // 画面の名前の読み上げ（App.tsx）のあとに言う
    const t = said ? window.setTimeout(() => say(said), 0) : 0;
    return () => window.clearTimeout(t);
  }, [said]);
  const mine = startedPrograms(model.programs, st.apps, st.today, useStay());
  return (
    <section className="view ap" id="v-apply" data-view="apply">
      <Band
        className="ap-none"
        title="申請の準備"
        top={
          <h2 className="k-top">
            <P className="ap-none-t">{missing?.title ?? '準備する制度を、えらんでください'}</P>
          </h2>
        }
        support={
          <>
            <P className="k-sup">{missing?.text ?? how}</P>
            <StaleLine />
          </>
        }
        action={
          <a className="btn" href={routeHref('find', known ? textArg(known.id) : '')}>
            制度をさがす
          </a>
        }
        block={missing ? { 'data-nh': 'page' } : undefined}
      />
      {mine.length > 0 && (
        <Section id="ap-mine" title={MENU_NAME} n={mine.length}>
          <Rows ordered>
            {mine.map(p => (
              <StartedRow key={p.id} p={p} />
            ))}
          </Rows>
        </Section>
      )}
    </section>
  );
}
