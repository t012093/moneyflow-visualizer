/**
 * 事業と支出先（#projects）：行政事業レビューの事業を、ことば・府省・主要経費でさがし、3つの並べ方で並べる。
 * 条件は URL の「そのさき」に書く（#projects/q=…&m=…&c=…&sort=…&tab=…）。打っている間は履歴を積まず、
 * 府省や区分をえらんだときは履歴を積む（「戻る」で1つ前の条件に戻れる）。
 * 条件が無いときは、一覧の前に全体の姿（府省ごと・主要経費ごとの順位）を出す。
 * 帯の答えの数は、条件があるあいだは、一覧と同じ、条件に合う数（政策の動きの帯と同じ決まり）。
 * 2つめの切りかえ「支出先」では、法人を名前か法人番号でさがす。さがす欄は帯にあり、どちらでも、待っているあいだも読めないときも、同じ1つの欄。
 */
import { useDeferredValue, useMemo, type ReactNode } from 'react';
import { SrcLink } from '../components/Bits.tsx';
import { KeepDates } from '../components/KeepDates.tsx';
import { Band, Ja, Local, Num, P, Section } from '../components/Kit.tsx';
import { useSayCount, useTypedWords } from '../components/listWords.ts';
import { ACCOUNT_COLOR, LazyFailure, corpsOf, rowsOf, useLazyHeld } from '../components/RsBits.tsx';
import { AboutData } from '../components/rs/AboutData.tsx';
import { Conditions } from '../components/rs/Conditions.tsx';
import { CorpItem, ProjectItem } from '../components/rs/lists.tsx';
import { LIST_HEAD_ID, LIST_ID, PagedRows, toListHead, useListPaging } from '../components/rs/paging.tsx';
import { Out, RsWait, isHttps } from '../components/rs/parts.tsx';
import { Ranks } from '../components/rs/Ranks.tsx';
import { NoResults } from '../components/States.tsx';
import { loadRsIndex, loadRsPayees, useLazy } from '../data/lazy.ts';
import { RS_SOURCE_ID, heldCount, loadDatasetsRun } from '../data/runs.ts';
import { dayText, fyFull, fyLabel, parseYmd } from '../lib/dates.ts';
import { rateOver } from '../lib/project.ts';
import {
  barMax,
  count,
  filterCorps,
  filterProjects,
  hasConditions,
  ministryNames,
  parseProjectsArg,
  partOfCorpNumber,
  projectsArg,
  sortProjects,
  sortSay,
  sumProjects,
  type MoneySum,
  type ProjectsQuery,
  type ProjectsSort,
  type ProjectsTab
} from '../lib/projects.ts';
import { officeSay, parseQuery } from '../lib/search/engine.ts';
import { fmtYen } from '../lib/yen.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import type { RsIndexFile } from '../types.ts';
import '../styles/projects.css';

export function ProjectsView() {
  const { store } = useApp();
  const st = useUi();
  const query = useMemo(() => parseProjectsArg(st.arg), [st.arg]);
  // 読めなかったあと、読み直しているあいだも、読めなかった箱のまま待つ（フォーカスを箱に残す）
  const ix = useLazyHeld(useLazy(loadRsIndex, 'rs/index'), 'rs/index');
  const index = ix.status === 'ready' ? ix.value : null;
  const names = useMemo(() => (index ? ministryNames(index) : new Map<string, string>()), [index]);
  const payees = query.tab === 'payees';
  // 一覧と帯が、同じ件数を言うように、絞り込みはここで1回だけ
  const projects = useProjects(index, ix.status === 'error', query);
  const corps = useCorps(query, payees);
  // 全体の姿は、何も絞らず、いつもの並べ方のときだけ（並べ方を変えたら、一覧を見たいとき）
  const overview = !payees && !hasConditions(query) && query.sort === 'budget';

  const set = (patch: Partial<ProjectsQuery>): void => store.go('projects', { arg: projectsArg({ ...query, ...patch }) });
  const pick = (patch: Partial<ProjectsQuery>): void => {
    set(patch);
    toListHead();
  };
  const setTab = (tab: ProjectsTab): void => {
    if (tab === query.tab) return;
    // 支出先の一覧には、府省・区分・並べ方は無い。ことばだけ持っていく
    store.go('projects', { arg: projectsArg(tab === 'payees' ? { q: query.q, tab } : { q: query.q }) });
  };

  return (
    <section className="view pj" id="v-projects" data-view="projects">
      <ProjectsBand query={query} index={index} failed={ix.status === 'error'} found={payees ? corps.found : projects.found} setTab={setTab} />
      {!payees && <Conditions index={index} failed={ix.status === 'error'} names={names} query={query} set={set} onList={overview ? toListHead : null} />}
      {payees ? (
        <CorpsTab query={query} of={corps} />
      ) : ix.status === 'error' ? (
        <LazyFailure state={ix} what="事業のデータ" size="section">
          <a className="lnk" href={routeHref('flow')}>
            お金の流れ（予算の全体）を見る
          </a>
        </LazyFailure>
      ) : index ? (
        <>
          {overview && <Ranks index={index} names={names} onMinistry={m => pick({ m })} onCategory={c => pick({ c })} />}
          <ProjectsList of={projects} sheetYear={index.sheetYear} names={names} query={query} set={set} />
        </>
      ) : (
        <RsWait what="事業のデータ" />
      )}
      {index && <AboutData index={index} />}
      {payees && ix.status === 'error' && <LazyFailure state={ix} what="このデータの出典" size="line" />}
    </section>
  );
}

/* ---------- 絞り込み ---------- */

/** 条件に合う数。undefined：条件が無い（か、データを読めない）ので、載せている数を言う。null：条件はあるが、まだ数えられない */
type Found = number | null | undefined;

/** 条件に合う事業。打つたびに全件を絞り直すので、打つ手を止めないように、ことばは少し遅れて追いかける */
function useProjects(index: RsIndexFile | null, failed: boolean, query: ProjectsQuery) {
  const words = useDeferredValue(query.q);
  const q = useMemo(() => parseQuery(words), [words]);
  const matched = useMemo(() => (index ? filterProjects(rowsOf(index), { q, m: query.m, c: query.c }) : null), [index, q, query.m, query.c]);
  const found: Found = !failed && hasConditions({ q: words, m: query.m, c: query.c }) ? (matched?.length ?? null) : undefined;
  return { q, matched: matched ?? [], found };
}

/** ことばに合う支出先。大きなファイルは、支出先を見るとき（on）にだけ読む */
function useCorps(query: ProjectsQuery, on: boolean) {
  const pz = useLazyHeld(useLazy(loadRsPayees, 'rs/payees', on), 'rs/payees');
  const words = useDeferredValue(query.q);
  const q = useMemo(() => parseQuery(words), [words]);
  const rows = pz.status === 'ready' ? corpsOf(pz.value) : null;
  const matched = useMemo(() => (rows && on ? filterCorps(rows, q) : []), [rows, q, on]);
  const found: Found = pz.status !== 'error' && q.terms.length ? (rows ? matched.length : null) : undefined;
  return { pz, q, rows, matched, found };
}

/* ---------- 帯 ---------- */

interface BandProps {
  query: ProjectsQuery;
  index: RsIndexFile | null;
  failed: boolean;
  found: Found;
  setTab: (tab: ProjectsTab) => void;
}

function ProjectsBand({ query, index, failed, found, setTab }: BandProps) {
  const payees = query.tab === 'payees';
  // 載せている数は、収集の記録（小さなファイル）から。数のために、大きな支出先のファイルは読まない
  const run = useLazy(loadDatasetsRun, 'runs/datasets');
  const rs = run.status === 'ready' ? run.value.sources.find(s => s.id === RS_SOURCE_ID) : null;
  const held = { projects: heldCount(rs, 'projects') ?? index?.totals.projects ?? null, payees: heldCount(rs, 'payees') };
  return (
    <Band
      title="事業と支出先"
      local={
        <Local
          className="pj-tabs"
          label="さがすもの"
          items={[
            { label: '事業', n: held.projects ?? undefined, on: !payees, go: () => setTab('projects') },
            { label: '支出先（法人）', n: held.payees ?? undefined, unit: '法人', on: payees, go: () => setTab('payees') }
          ]}
        />
      }
      answer={
        found !== undefined ? (
          <Matched of={payees ? '支出先' : '事業'} n={found} unit={payees ? '法人' : '件'} />
        ) : payees ? (
          <Held of="支出先" n={held.payees} unit="法人" waiting={run.status === 'loading'} />
        ) : (
          <Held of="国の事業" n={held.projects} unit="件" waiting={run.status === 'loading' || (!index && !failed)} />
        )
      }
    >
      <WordField query={query} />
      {payees ? (
        <P className="k-sup is-s">支出先の合計は、同じお金を段階ごとに数えて、二重になっていることがあります。</P>
      ) : (
        !failed && (
          // 待っているあいだも、届いたあとと同じ行数をとっておく（下の条件の欄が動かないように）
          <div className={index ? 'k-sup is-s' : 'k-sup is-s pj-hold'} aria-hidden={!index || undefined}>
            {/* 特別会計の分も入れているので、事業だけの合計が、「お金の流れ」の国の予算（一般会計だけ）より大きい */}
            <P>{`金額は、レビューの対象の事業だけの、${index ? fyLabel(index.sheetYear) : '令和0年度'}の当初予算です。年金などの特別会計の分も入れているので、一般会計だけの「お金の流れ」とは、くらべられません。`}</P>
            {index && <SrcLink link={{ name: '出典', url: index.source.url }} />}
          </div>
        )
      )}
      {!failed && <SheetVersion index={index} />}
    </Band>
  );
}

/** 載せている数の1文。待っているあいだは、同じ幅の見えない数で場所をとる。数が分からないときは、できることを言う */
function Held({ of, n, unit, waiting }: { of: string; n: number | null; unit: string; waiting: boolean }) {
  if (n == null && !waiting) return <Ja text={`${of}を、ことばでさがせます。`} />;
  return (
    <>
      <Ja text={`載せている${of}は、`} />
      <span className={n == null ? 'pj-ans pj-hold' : 'pj-ans'} aria-hidden={n == null || undefined}>
        <Num n={n ?? '0,000'} after={`${unit}。`} />
      </span>
    </>
  );
}

/** 条件に合う数の1文。一覧の見出しの数と同じ。0件は、大きな数にしない。まだ数えられないあいだは、見えない数で場所をとる */
function Matched({ of, n, unit }: { of: string; n: number | null; unit: string }) {
  if (n === 0) return <Ja text={`条件に合う${of}は、0${unit}です。`} />;
  return (
    <>
      <Ja text={`条件に合う${of}は、`} />
      <span className={n == null ? 'pj-ans pj-hold' : 'pj-ans'} aria-hidden={n == null || undefined}>
        <Num n={n ?? '000'} after={`${unit}。`} />
      </span>
    </>
  );
}

/** ことばの欄。打つたびに絞る。日本語の変換中は絞らず、決まった文字だけをアドレスに書く（履歴は積まない） */
function WordField({ query }: { query: ProjectsQuery }) {
  const { store } = useApp();
  const typed = useTypedWords(query.q, q => store.setArg(projectsArg({ ...query, q })));
  // 何をさがす欄か（読み上げの名前と、見える案内）
  const hint = query.tab === 'payees' ? '法人名か法人番号でさがす' : '事業名・府省・主要経費・予算事業IDでさがす';
  return (
    <div className="k-ask">
      <label className="sr" htmlFor="pjQ">
        {hint}
      </label>
      <input
        className="inp"
        id="pjQ"
        type="search"
        // 電話の幅で、「でさがす」のために、さがせる欄の名前が切れないように
        placeholder={hint.replace(/でさがす$/, '')}
        autoComplete="off"
        enterKeyHint="search"
        {...typed}
      />
    </div>
  );
}

/** シートの年度と、元のファイルの日付。出典のサイトを新しいタブで開く。西暦の日付と並ぶので、年度には西暦を添える */
function SheetVersion({ index }: { index: RsIndexFile | null }) {
  const { today } = useUi();
  if (!index)
    return (
      <p className="k-sup is-s pj-ver pj-hold" aria-hidden="true">
        <Version sheet="令和0年度（2000年度）のシート" version="00月00日（土）の版" />
      </p>
    );
  const date = index.asOf && parseYmd(index.asOf) ? dayText(index.asOf, today) : null;
  const version = { sheet: `${fyFull(index.sheetYear)}のシート`, version: date && `${date}の版` };
  return (
    <p className="k-sup is-s pj-ver">
      {isHttps(index.source.url) ? (
        <Out href={index.source.url} title={`出典：${index.source.name}`}>
          {arrow => <Version {...version} tail={arrow} />}
        </Out>
      ) : (
        <Version {...version} />
      )}
    </p>
  );
}

/** 年度と版。あいだは、あきだけ（政策の動きの帯の、集めた日時の行と同じ）。せまい幅では、版が次の行に。tail は、終わりの字と離さない矢印 */
function Version({ sheet, version, tail }: { sheet: string; version: string | null; tail?: ReactNode }) {
  return (
    // 1つの要素に包む（リンクが横並びの箱（inline-flex）になる幅で、あいだの空きが消えないように）
    <span>
      <KeepDates text={sheet} tail={version ? undefined : tail} />
      {version && (
        <>
          <span className="pj-ver-s"> </span>
          <KeepDates text={version} tail={tail} />
        </>
      )}
    </span>
  );
}

/* ---------- 事業の一覧 ---------- */

/** 一覧の左の列：略した名前を正式な名前でもさがしていること、並べ方、合計、線の意味 */
function ListNote({ sheetYear, offices, sort, sum, max, over }: { sheetYear: number; offices: string; sort: ProjectsSort; sum: MoneySum; max: number; over: boolean }) {
  return (
    <div className="pj-note-b">
      {offices && <P className="k-note">{offices}</P>}
      {sum.count > 1 && <P className="k-note">{sortSay(sort, sheetYear)}</P>}
      {sum.general + sum.special > 0 && (
        <P className="k-note pj-sum">
          {`${fyLabel(sheetYear)}の当初予算は、計 ${fmtYen(sum.general + sum.special)}${sum.general > 0 && sum.special > 0 ? `（一般会計 ${fmtYen(sum.general)}・特別会計 ${fmtYen(sum.special)}）` : ''}。`}
        </P>
      )}
      {sort === 'rate' ? <RateKey year={fyLabel(sheetYear - 1)} over={over} /> : max > 0 && <BudgetKey max={max} />}
    </div>
  );
}

/** 予算の線の意味 */
function BudgetKey({ max }: { max: number }) {
  return (
    <ul className="pj-legend">
      <li>
        線は当初予算
        <wbr />
        {`（右はしで${fmtYen(max)}）`}
      </li>
      <li>
        <i className="pj-key" style={{ background: ACCOUNT_COLOR.general }} />
        一般会計
      </li>
      <li>
        <i className="pj-key" style={{ background: ACCOUNT_COLOR.special }} />
        特別会計
      </li>
    </ul>
  );
}

/** 執行率の順の線の意味 */
function RateKey({ year, over }: { year: string; over: boolean }) {
  return (
    <ul className="pj-legend pj-rate-key">
      <li>
        {`線は、${year}の執行率`}
        <wbr />
        （使えたお金のうち、
        <wbr />
        使った割合。0〜100%）
      </li>
      <li>
        <i className="pj-key" style={{ background: 'var(--k1)' }} />
        使ったお金
      </li>
      <li>
        <i className="pj-key pj-unspent" />
        使わなかったお金
      </li>
      {over && (
        <li>
          <i className="pj-key pj-doubt" />
          シートの数字が合わない
        </li>
      )}
    </ul>
  );
}

function ProjectsList({ of: { q, matched }, sheetYear, names, query, set }: { of: ReturnType<typeof useProjects>; sheetYear: number; names: Map<string, string>; query: ProjectsQuery; set: (patch: Partial<ProjectsQuery>) => void }) {
  const st = useUi();
  const sorted = useMemo(() => sortProjects(matched, query.sort), [matched, query.sort]);
  const sum = useMemo(() => sumProjects(matched), [matched]);
  // 線の目盛りは、置いている範囲ではなく、絞り込んだ全部から（「もっと見る」のたびに線が伸び縮みしないように）
  const max = useMemo(() => barMax(matched, r => r.p.b), [matched]);
  const anyOver = useMemo(() => query.sort === 'rate' && matched.some(r => rateOver(r.p.r)), [matched, query.sort]);
  const paging = useListPaging(st.arg, sorted.length);
  // 条件が変わって落ち着いたら、件数だけを読み上げる
  useSayCount(st.arg, sum.count ? `${count(sum.count)}事業` : null);
  return (
    <Section
      id={LIST_ID}
      headId={LIST_HEAD_ID}
      title={hasConditions(query) ? 'あてはまる事業' : 'すべての事業'}
      n={sum.count || undefined}
      side={sum.count > 0 && <ListNote sheetYear={sheetYear} offices={officeSay(q)} sort={query.sort} sum={sum} max={max} over={anyOver} />}
    >
      {sorted.length ? (
        <PagedRows paging={paging} total={sorted.length}>
          {sorted.slice(paging.from, paging.to).map(r => (
            <ProjectItem key={r.p.id} row={r} max={max} sort={query.sort} sheetYear={sheetYear} ministry={names.get(r.p.m) ?? ''} words={q} />
          ))}
        </PagedRows>
      ) : (
        <NoResults
          conds={[query.q.trim(), query.m ? (names.get(query.m) ?? query.m) : '', query.c]}
          typed={query.q.trim()}
          what="事業"
          onClear={() => {
            // はずすと、この知らせ（とボタン）は消えるので、フォーカスは、ことばの欄へ
            document.getElementById('pjQ')?.focus();
            set({ q: '', m: '', c: '' });
          }}
        />
      )}
    </Section>
  );
}

/* ---------- 支出先（法人）の一覧 ---------- */

function CorpsTab({ query, of: { pz, q, rows, matched } }: { query: ProjectsQuery; of: ReturnType<typeof useCorps> }) {
  const { store } = useApp();
  const st = useUi();
  const max = useMemo(() => barMax(matched, r => r.c.a), [matched]);
  const paging = useListPaging(st.arg, matched.length);
  useSayCount(st.arg, !rows ? '' : matched.length ? `${count(matched.length)}法人` : null);

  if (pz.status === 'loading') return <RsWait what="支出先のデータ" />;
  if (pz.status === 'error') return <LazyFailure state={pz} what="支出先のデータ" size="section" />;
  return (
    <Section
      id={LIST_ID}
      headId={LIST_HEAD_ID}
      title={q.terms.length ? 'あてはまる支出先' : '支出額の大きい支出先'}
      n={matched.length || undefined}
      unit="法人"
      note={officeSay(q) + (matched.length > 1 ? `記載された支出額の合計の大きい順です。${max > 0 ? `線はその合計です（右はしで${fmtYen(max)}）。` : ''}` : '')}
    >
      {matched.length ? (
        <PagedRows paging={paging} total={matched.length}>
          {matched.slice(paging.from, paging.to).map(r => (
            <CorpItem key={r.c.id} row={r} max={max} words={q} />
          ))}
        </PagedRows>
      ) : (
        <NoResults
          conds={[query.q.trim()]}
          typed={query.q.trim()}
          what="支出先"
          clearLabel="ことばを消す"
          onClear={() => {
            document.getElementById('pjQ')?.focus();
            store.setArg(projectsArg({ ...query, q: '' }));
          }}
        >
          <p className="nr-note">{partOfCorpNumber(q) ? '法人番号でさがすときは、13けたすべてを入れてください。' : '法人番号のない相手（個人など）は、ここには出ません。'}</p>
        </NoResults>
      )}
    </Section>
  );
}
