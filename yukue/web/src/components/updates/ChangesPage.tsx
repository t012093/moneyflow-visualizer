/**
 * 「政策の動き」のふだんのページ（#updates と、行のある1件を指すアドレス）：何が、いつから、いくらから、いくらに変わるか。
 * 上から、決まったこと（法律）、政府の案、決まっていないこと（議員の案・成立しなかった案）、意見を出せること、そのほかの発表（日ごと）。
 * 何をどこに出すかは lib/changes.ts（changesPage）。全部の動きをさがすのは、動きの一覧（ListPage.tsx）。
 */
import type { ReactNode } from 'react';
import { MOVES_LIST } from '../../content.ts';
import type { ChangeRow, ChangesPage as Page } from '../../lib/changes.ts';
import { dayText } from '../../lib/dates.ts';
import { useStackedOnScreen } from '../../lib/hooks.ts';
import { staleSetText } from '../../lib/stale.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, updatesArg } from '../../state/route.ts';
import { updatesTarget } from '../../state/target.ts';
import { changesOf } from '../../state/updatesPage.ts';
import { FileNote } from '../FileNote.tsx';
import { Ja, P, Section } from '../Kit.tsx';
import { NotHereLine } from '../States.tsx';
import { CallLinks, CallRows } from './CallList.tsx';
import { ChangeLines, ChangeRows } from './ChangeRows.tsx';
import { ChangesBand, SEC } from './ChangesBand.tsx';
import { DayRows } from './DayRows.tsx';
import { useRestOpen } from './openRows.ts';

/** はじめから出す行の数（電話の幅／それより広い幅）。のこりは「ほかの◯本を見る」で */
const FIRST = { done: [6, 10], gov: [5, 9], yet: [6, 10], say: [4, 5], day: [3, 5] } as const;

/** 1つだけをたたんでも、ボタンの行と高さは変わらない：1つなら、そのまま出す。more は、行のほかにもたたむものがあるか */
function split<T>(list: readonly T[], limit: number, more = false): [T[], T[]] {
  const at = !more && list.length <= limit + 1 ? list.length : limit;
  return [list.slice(0, at), list.slice(at)];
}

/** のこりをたたんだもの。中の行が指されたら開く。first は、はじめから開けておく（上に、出している行が無いとき） */
function Rest({ name, what, keys = [], first = false, children }: { name: string; what: string; keys?: readonly string[]; first?: boolean; children: ReactNode }) {
  const [open, toggle] = useRestOpen(name, keys, first);
  const id = `chg-rest-${name}`;
  return (
    <>
      <div className="k-rest">
        <button className="btn btn-ghost" type="button" aria-expanded={open} aria-controls={id} onClick={toggle}>
          {`ほかの${what}を${open ? 'とじる' : '見る'}`}
        </button>
        {/* 紙にはボタンを刷らない：刷っていないものがあることを、文で */}
        {!open && <span className="chg-pr">{`ほかに、${what}あります。`}</span>}
      </div>
      <div className="chg-more" id={id} hidden={!open}>
        {open && children}
      </div>
    </>
  );
}

/** 見出しの下の説明：1文ずつ、ひとまとまりで折る。古いことの文（old）も、ここに */
const says = (...list: (string | false | null | undefined)[]): ReactNode =>
  list.filter(Boolean).map(t => (
    <span className="chg-s" key={t as string}>
      <Ja text={t as string} />
    </span>
  ));

const bills = (rows: readonly ChangeRow[]): number => new Set(rows.map(r => r.u.id)).size;

function Laws({ page, wide, today }: { page: Page; wide: 0 | 1; today: string }) {
  const { rows, groups, only, begun, n } = page.laws;
  const [shown, rest] = split(rows, FIRST.done[wide], groups.length > 0);
  // 帯で、国会のことを言っていれば、くり返さない
  const where = !only ? '国会でできた法律です。' : page.session ? null : today > only.to ? `${dayText(only.to, today)}に閉じた国会で、できた法律です。` : 'いまの国会で、できた法律です。';
  return (
    <Section
      id={SEC.done}
      title="決まったこと"
      n={n}
      unit="本"
      note={says(where, rows.length > 1 && '始まる日が近い順です。', begun && 'もう始まっているものは、下にあります。')}
    >
      <ChangeRows rows={shown} first={page.lead?.row.key} today={today} />
      {(rest.length > 0 || groups.length > 0) && (
        <Rest name="done" what={`${n - bills(shown)}本`} keys={[...rest.map(r => r.key), ...groups.flatMap(g => g.lines.map(l => l.key))]} first={!shown.length}>
          <ChangeRows rows={rest} today={today} />
          {groups.map(g => (
            <div className="chg-g" key={g.title}>
              <h3 className="k-h3">{g.title}</h3>
              <ChangeLines lines={g.lines} today={today} />
            </div>
          ))}
        </Rest>
      )}
    </Section>
  );
}

function Drafts({ page, wide, today }: { page: Page; wide: 0 | 1; today: string }) {
  const { n, rows, lines, day } = page.drafts;
  const [shown, rest] = split(rows, FIRST.gov[wide]);
  return (
    <Section
      id={SEC.gov}
      title="政府の案"
      n={n}
      note={says(day ? `${dayText(day, today)}に、政府が決めた案です。` : '政府が決めた案です。', 'まだ決まりではありません。', '国会で可決されると、決まります。')}
    >
      <ChangeRows rows={shown} today={today} />
      {rest.length > 0 && (
        <Rest name="gov" what={`${rest.length}件`} keys={rest.map(r => r.key)}>
          <ChangeRows rows={rest} today={today} />
        </Rest>
      )}
      <ChangeLines lines={lines} today={today} />
    </Section>
  );
}

function Undecided({ page, wide, today }: { page: Page; wide: 0 | 1; today: string }) {
  const { n, rows, lines, stopped, session } = page.undecided;
  const [shown, rest] = split(rows, FIRST.yet[wide]);
  const over = session && today > session.to;
  const going = rows.length + lines.length > 0;
  return (
    <Section
      id={SEC.yet}
      title="決まっていないこと"
      n={n}
      unit="本"
      note={
        stopped.length
          ? says(over ? `${dayText(session.to, today)}に閉じた国会に出て、法律にならなかった案です。` : '国会に出た案のうち、法律になっていないものです。', going && '話し合いが続くものを、先に載せています。')
          : says('国会に出ている、議員の案です。', 'まだ決まりではありません。')
      }
    >
      <ChangeRows rows={shown} talk today={today} />
      {rest.length > 0 && (
        <Rest name="yet" what={`${rest.length}本`} keys={rest.map(r => r.key)}>
          <ChangeRows rows={rest} talk today={today} />
        </Rest>
      )}
      <ChangeLines lines={lines} today={today} />
      {stopped.length > 0 && (
        <Rest name="stop" what={`${stopped.length}本`} keys={stopped.map(l => l.key)} first={!going}>
          <div className="chg-g">
            <h3 className="k-h3">{over ? 'この国会では、決まらなかった案' : '成立しなかった案'}</h3>
            <ChangeLines lines={stopped} today={today} />
          </div>
        </Rest>
      )}
    </Section>
  );
}

function Calls({ page, wide, today }: { page: Page; wide: 0 | 1; today: string }) {
  const { model } = useApp();
  const { n, picked, rest } = page.calls;
  const old = staleSetText(model.data.updates.generatedAt, today, 'に始まった募集');
  const [shown, more] = split(picked, FIRST.say[wide], rest.length > 0);
  return (
    <Section
      id={SEC.say}
      title="意見を出せること"
      n={n}
      note={says('だれでも、国に意見を送れます。', picked.length > 0 && rest.length > 0 && '暮らしに近いものを、先に載せています。', '変わる中身は、募集のページの案で読めます。', old)}
    >
      <CallRows rows={shown} today={today} />
      {more.length + rest.length > 0 && (
        <Rest name="say" what={`${more.length + rest.length}件`} first={!shown.length}>
          <CallRows rows={more} today={today} />
          <CallLinks rows={rest} today={today} />
        </Rest>
      )}
    </Section>
  );
}

function Others({ page, wide, today }: { page: Page; wide: 0 | 1; today: string }) {
  const { model } = useApp();
  const old = staleSetText(model.data.updates.generatedAt, today, 'の発表');
  return (
    <Section
      id={SEC.day}
      title="そのほかの発表"
      note={
        page.main.length
          ? says('暮らしや国のお金に、広くかかわるものを先に載せています。', page.days.length > 0 && '会議、調べた結果、表彰、職員の募集などは、日ごとにまとめています。', old)
          : says('会議、調べた結果、表彰、職員の募集などです。', '日ごとにまとめています。', old)
      }
    >
      {page.main.length > 0 && (
        <div className="chg-g">
          <h3 className="k-h3">おもな発表</h3>
          <ChangeLines lines={page.main} today={today} />
        </div>
      )}
      {page.days.length > 0 && (
        <div className={page.main.length ? 'chg-g' : undefined}>
          {page.main.length > 0 && <h3 className="k-h3">日ごと</h3>}
          <DayRows days={split(page.days, FIRST.day[wide])[0]} under={page.main.length > 0} today={today} />
        </div>
      )}
      <p className="k-rest">
        <a className="btn btn-ghost" href={routeHref('updates', updatesArg())}>
          {`${MOVES_LIST}で、全部を見る`}
        </a>
      </p>
    </Section>
  );
}

export function ChangesPage() {
  const { model } = useApp();
  const st = useUi();
  const { today } = st;
  const page = changesOf(model, today);
  const wide = useStackedOnScreen() ? 0 : 1;
  const checked = page.checked?.to;
  return (
    <section className="view" id="v-updates" data-view="updates">
      <ChangesBand page={page} today={today} />
      <div className="k-strip">
        {/* アドレスの動きが、もう載っていないとき */}
        <NotHereLine target={updatesTarget(model, st.view === 'updates' ? st.arg : '', today)} />
        {/* 法律と法案は、案件のファイルから。遅いとき・読めなかったときは、ここで言う */}
        <FileNote keys={['matters']} what="法律と法案の記録" />
      </div>
      {page.laws.n > 0 && <Laws page={page} wide={wide} today={today} />}
      {page.drafts.n > 0 && <Drafts page={page} wide={wide} today={today} />}
      {page.undecided.n > 0 && <Undecided page={page} wide={wide} today={today} />}
      {page.calls.n > 0 && <Calls page={page} wide={wide} today={today} />}
      {page.main.length + page.days.length > 0 && <Others page={page} wide={wide} today={today} />}
      {checked && (
        <div className="chg-end">
          <P className="k-note">{`法律と案の中身は、${dayText(checked, today)}に、公式の資料で確かめました。`}</P>
        </div>
      )}
    </section>
  );
}
