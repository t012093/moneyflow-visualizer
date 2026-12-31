/**
 * 「政策の動き」のふだんのページ（#updates と、行のある1件を指すアドレス）：何が、いつから、いくらから、いくらに変わるか。
 * 上から、決まったこと（法律）、政府の案、決まっていないこと（議員の案・成立しなかった案）、意見を出せること、そのほかの発表（日ごと）。
 * 何をどこに出すかは lib/changes.ts（changesPage）。全部の動きをさがすのは、動きの一覧（ListPage.tsx）。
 */
import type { ReactNode } from 'react';
import { MOVES_LIST } from '../../content.ts';
import type { ChangeLine, ChangeRow, ChangesPage as Page } from '../../lib/changes.ts';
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

/** はじめから出す行の数（電話の幅／それより広い幅）。のこりは「ほかの◯本の法律を見る」などで */
const FIRST = { done: [6, 10], gov: [5, 9], yet: [6, 10], say: [4, 5], day: [3, 5] } as const;

/** 1つだけをたたんでも、ボタンの行と高さは変わらない：1つなら、そのまま出す。more は、行のほかにもたたむものがあるか */
function split<T>(list: readonly T[], limit: number, more = false): [T[], T[]] {
  const at = !more && list.length <= limit + 1 ? list.length : limit;
  return [list.slice(0, at), list.slice(at)];
}

/**
 * 1件ずつの行（rows）と、1行だけのもの（lines。中身をまだ書いていない案）のうち、はじめから出すものと、たたむもの。1行だけのものは、行のあとにたたむ。
 * 行が1つも無ければ、1行だけのものを、はじめの何本か出しておく
 */
function splitBoth(rows: readonly ChangeRow[], lines: readonly ChangeLine[], limit: number): { shown: ChangeRow[]; top: ChangeLine[]; rest: ChangeRow[]; more: ChangeLine[] } {
  const [shown, rest] = split(rows, limit, lines.length > 0);
  const [top, more] = !shown.length ? split(lines, limit) : rest.length + lines.length > 1 ? [[], [...lines]] : [[...lines], []];
  return { shown, top, rest, more };
}

/**
 * のこりをたたんだもの。中の行が指されたら開く。first は、はじめから開けておく（上に、出している行が無いとき）。
 * what は、ボタンのことば（「ほかの17本の法律」を見る）。どの節のものかも言う（ほかの節のボタンと、数が同じになっても、名前が分かれるように）。
 * paper は、紙に刷る文（紙にはボタンを刷らないので、刷っていないものがあることを、文で）
 */
function Rest({ name, what, paper, keys = [], first = false, children }: { name: string; what: string; paper: string; keys?: readonly string[]; first?: boolean; children: ReactNode }) {
  const [open, toggle] = useRestOpen(name, keys, first);
  const id = `chg-rest-${name}`;
  return (
    <>
      <div className="k-rest">
        <button className="btn btn-ghost" type="button" aria-expanded={open} aria-controls={id} onClick={toggle}>
          {`${what}を${open ? 'とじる' : '見る'}`}
        </button>
        {!open && <span className="chg-pr">{paper}</span>}
      </div>
      <div className="chg-more" id={id} hidden={!open}>
        {open && children}
      </div>
    </>
  );
}

/** 中身をまだ書いていない案：題だけを並べる。何をする案かは、どこで読めるかを、先に言う */
function Titles({ lines, today, title = '題だけを載せている案' }: { lines: readonly ChangeLine[]; today: string; title?: string }) {
  if (!lines.length) return null;
  return (
    <div className="chg-g">
      <h3 className="k-h3">{title}</h3>
      <P className="k-note">何をする案かは、開いた中の、公式のページで読めます。</P>
      <ChangeLines lines={lines} today={today} />
    </div>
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
const keysOf = (...lists: (readonly { key: string }[])[]): string[] => lists.flatMap(list => list.map(x => x.key));

function Laws({ page, wide, today }: { page: Page; wide: 0 | 1; today: string }) {
  const { rows, groups, only, begun, n } = page.laws;
  const [shown, rest] = split(rows, FIRST.done[wide], groups.length > 0);
  const left = n - bills(shown);
  // 帯で、その国会のことを言っていれば、くり返さない
  const where = !only ? '国会でできた法律です。' : page.sessionNo === only.no ? null : today > only.to ? `${dayText(only.to, today)}に閉じた国会で、できた法律です。` : 'いまの国会で、できた法律です。';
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
        <Rest name="done" what={`ほかの${left}本の法律`} paper={`ほかに、${left}本の法律があります。`} keys={keysOf(rest, ...groups.map(g => g.lines))} first={!shown.length}>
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
  const { shown, top, rest, more } = splitBoth(rows, lines, FIRST.gov[wide]);
  const left = rest.length + more.length;
  return (
    <Section
      id={SEC.gov}
      title="政府の案"
      n={n}
      note={says(day ? `${dayText(day, today)}に、政府が決めた案です。` : '政府が決めた案です。', 'まだ決まりではありません。', '国会で可決されると、決まります。')}
    >
      <ChangeRows rows={shown} today={today} />
      <Titles lines={top} today={today} />
      {left > 0 && (
        <Rest name="gov" what={`ほかの${left}件の案`} paper={`ほかに、${left}件の案があります。`} keys={keysOf(rest, more)}>
          <ChangeRows rows={rest} today={today} />
          {top.length ? <ChangeLines lines={more} today={today} /> : <Titles lines={more} today={today} />}
        </Rest>
      )}
    </Section>
  );
}

function Undecided({ page, wide, today }: { page: Page; wide: 0 | 1; today: string }) {
  const { n, rows, lines, stopped, session, same } = page.undecided;
  const { shown, top, rest, more } = splitBoth(rows, lines, FIRST.yet[wide]);
  const left = rest.length + more.length;
  /** 成立しなかった案の国会が、もう閉じていれば、その日 */
  const over = session && today > session.to ? dayText(session.to, today) : null;
  const going = rows.length + lines.length > 0;
  /** 決まらなかった案のうち、何をする案かを書いたもの。1つも無ければ、分けない */
  const told = stopped.filter(l => l.c);
  return (
    <Section
      id={SEC.yet}
      title="決まっていないこと"
      n={n}
      unit="本"
      note={
        stopped.length
          ? says(over && same ? `${over}に閉じた国会で、法律にならなかった案です。` : '国会に出た案のうち、法律になっていないものです。', going && '話し合いが続くものを、先に載せています。')
          : says('国会に出ている、議員の案です。', 'まだ決まりではありません。')
      }
    >
      <ChangeRows rows={shown} talk today={today} />
      <Titles lines={top} today={today} />
      {left > 0 && (
        <Rest name="yet" what={`話し合い中の、ほかの${left}本`} paper={`話し合い中の案は、ほかに${left}本あります。`} keys={keysOf(rest, more)}>
          <ChangeRows rows={rest} talk today={today} />
          {top.length ? <ChangeLines lines={more} today={today} /> : <Titles lines={more} today={today} />}
        </Rest>
      )}
      {stopped.length > 0 && (
        <Rest name="stop" what={`決まらなかった${stopped.length}本`} paper={`決まらなかった案が、${stopped.length}本あります。`} keys={keysOf(stopped)} first={!going}>
          <div className="chg-g">
            <h3 className="k-h3">{!over ? '成立しなかった案' : same ? 'この国会では、決まらなかった案' : `${over}に閉じた国会で、決まらなかった案`}</h3>
            <ChangeLines lines={told.length ? told : stopped} today={today} />
          </div>
          {told.length > 0 && <Titles lines={stopped.filter(l => !l.c)} today={today} title="決まらなかった案のうち、題だけを載せているもの" />}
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
  const left = more.length + rest.length;
  return (
    <Section
      id={SEC.say}
      title="意見を出せること"
      n={n}
      note={says('だれでも、国に意見を送れます。', picked.length > 0 && rest.length > 0 && '暮らしに近いものを、先に載せています。', '変わる中身は、募集のページの案で読めます。', old)}
    >
      <CallRows rows={shown} today={today} />
      {left > 0 && (
        <Rest name="say" what={`ほかの${left}件の募集`} paper={`ほかに、${left}件の募集があります。`} first={!shown.length}>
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
  const { checked } = page;
  // いくつかの日に分けて確かめていれば、いちばん古い日から（新しい日だけを言うと、全部をその日に確かめたように読める）
  const when = checked && (checked.from === checked.to ? `${dayText(checked.to, today)}に` : `${dayText(checked.from, today)}から${dayText(checked.to, today)}までのあいだに`);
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
      {when && (
        <div className="chg-end">
          <P className="k-note">{`法律と案の中身は、${when}、公式の資料で確かめました。`}</P>
        </div>
      )}
    </section>
  );
}
