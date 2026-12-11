/**
 * 事業と支出先（#projects）：行政事業レビューの事業を、ことば・府省・主要経費でさがし、3つの並べ方で並べる。
 * 条件は URL の「そのさき」に書く（#projects/q=…&m=…&c=…&sort=…&tab=…）。打っている間は履歴を積まず、
 * 府省や区分をえらんだときは履歴を積む（「戻る」で1つ前の条件に戻れる）。
 * 条件が無いときは、上に全体の姿（事業の数と合計、府省ごと・主要経費ごとの順位）を出す。
 * 2つめのタブ「支出先」では、法人を名前か法人番号でさがす。
 */
import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CompositionEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Seg } from '../components/Bits.tsx';
import { Ic } from '../components/Icons.tsx';
import { LongWaitNote, bigDataWait } from '../components/LongWait.tsx';
import { ACCOUNT_COLOR, Bar, LazyFailure, RsCredit, SecHead, TERMS, Term, Yen, corpsOf, rowsOf, useLazyHeld } from '../components/RsBits.tsx';
import { NoResults } from '../components/States.tsx';
import { focusAdded, say } from '../components/viewFocus.ts';
import { PAGE_SIZE } from '../content.ts';
import { loadRsIndex, loadRsPayees, useLazy } from '../data/lazy.ts';
import {
  SORTS,
  arrivalLimit,
  barMax,
  barPct,
  count,
  earlierLimit,
  filterCorps,
  filterProjects,
  fmtChange,
  fmtYenChange,
  fyLabel,
  hasConditions,
  listMarkStale,
  listWindow,
  ministryNames,
  parseProjectsArg,
  projectMarks,
  projectsArg,
  rankCategories,
  rankMinistries,
  rateBar,
  requestChange,
  sortProjects,
  sumProjects,
  windowLabel,
  withListMark,
  ymdLabel,
  type CorpRow,
  type ProjectRow,
  type ProjectsQuery,
  type ProjectsSort,
  type ProjectsTab
} from '../lib/projects.ts';
import { currentEntry, updateEntry } from '../lib/entryState.ts';
import { rateOver } from '../lib/project.ts';
import { markTerms, queryTerms } from '../lib/text.ts';
import { fmtRate, fmtYen } from '../lib/yen.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import type { RsIndexFile } from '../types.ts';

const TABS: readonly (readonly [ProjectsTab, string])[] = [
  ['projects', '事業'],
  ['payees', '支出先（法人）']
];

/** 全体の姿の順位で、はじめに出す数 */
const RANK_TOP = 8;

export function ProjectsView() {
  const { store } = useApp();
  const st = useUi();
  const query = useMemo(() => parseProjectsArg(st.arg), [st.arg]);
  // 読めなかったあと、読み直しているあいだも、読めなかった箱のまま待つ（フォーカスを箱に残す）
  const ix = useLazyHeld(useLazy(loadRsIndex, 'rs/index'), 'rs/index');

  const setTab = (tab: ProjectsTab): void => {
    if (tab === query.tab) return;
    // 支出先のタブには、府省・区分・並べ方は無い。ことばだけ持っていく
    store.go('projects', { arg: projectsArg(tab === 'payees' ? { q: query.q, tab } : { q: query.q }) });
  };

  return (
    <section className="view pj" id="v-projects" data-view="projects">
      <header className="vh">
        <p className="eyebrow pj-eyebrow">
          行政事業レビュー
          {ix.status === 'ready' ? (
            <SheetChip index={ix.value} />
          ) : (
            // 読み込めたときに札が入っても、下の検索欄が動かないように、場所だけ取っておく
            ix.status === 'loading' && (
              <span className="tag pj-chip pj-chip-a pj-chip-ph" aria-hidden="true">
                令和0年度のシート ・ 2000年00月00日の版
                <Ic name="ext" />
              </span>
            )
          )}
        </p>
        <h1 className="vt">事業と支出先</h1>
        <p className="lead">国の事業ごとの予算と、前年度に使ったお金・支払った先を、府省が公表する「行政事業レビューシート」から並べます。</p>
      </header>

      <div className="ctrl pj-tabs">
        <Seg value={query.tab} options={TABS} onChange={setTab} label="さがすもの" />
      </div>

      {ix.status === 'error' ? (
        <LazyFailure state={ix} what="事業のデータ" size="section">
          <a className="lnk" href={routeHref('flow')}>
            お金の流れ（予算の全体）を見る
          </a>
        </LazyFailure>
      ) : (
        <>
          {/* 読み込み中も、さがす欄は先に出しておく（打ち始められる。府省・区分の選択は、読み込めてから） */}
          {query.tab === 'payees' ? <PayeesTab query={query} /> : <ProjectsTab index={ix.status === 'ready' ? ix.value : null} query={query} />}
          {ix.status === 'ready' && (
            <>
              <AboutData index={ix.value} />
              <RsCredit source={ix.value.source} />
            </>
          )}
        </>
      )}
    </section>
  );
}

const isHttps = (url: string): boolean => /^https:\/\//.test(url);

/** シートの年度と、元のファイルの日付（控えめな札）。出典のサイトを新しいタブで開く */
function SheetChip({ index }: { index: RsIndexFile }) {
  const date = ymdLabel(index.asOf);
  const text = `${fyLabel(index.sheetYear)}のシート${date ? ` ・ ${date}の版` : ''}`;
  if (!isHttps(index.source.url)) return <span className="tag pj-chip">{text}</span>;
  return (
    <a className="tag pj-chip pj-chip-a" href={index.source.url} target="_blank" rel="noopener" title={`出典：${index.source.name}`}>
      {text}
      <Ic name="ext" />
    </a>
  );
}

/* ---------- 出す件数と、履歴の項目が覚える範囲 ---------- */

/**
 * 出す件数（60件ずつふやす）。履歴の項目（history.state）が、いま出している範囲を覚える（lib/projects.ts の ListMark）：
 *   ・来たとき（画面を出したとき・条件 arg が変わったとき）は、その項目の印を読む。同じ条件ならその件数、ちがえば60件から。
 *     項目が位置を覚えていなければ（前の版が書いた項目など）、範囲も60件から（arrivalLimit。範囲と位置をそろえる）。
 *     「戻る」「進む」で来た項目は、離れたときの範囲で出る（行を開いたときも、ナビやパンくずで別の画面へ行ったときも同じ）。
 *     リンク・パンくず・ナビで新しく来た項目は、state が空なので60件から（上の全体の姿から見せる）
 *   ・出す範囲が変わったら（もっと見る・前の60件・1件目から・条件が変わって60件に戻った）、いまの項目の印を書き直す（要るときだけ）。
 *     だから、同じ項目の中で打ったり選んだりして同じ条件にまた戻ってきても、前の深さ（181〜420件目など）からは始まらない
 * スクロール位置は、どの画面とも同じく lib/scrollMemory.ts が戻す（一覧は自分では戻さない。範囲が先にそろうので、離れたときの位置に届く）。
 * 画面に置く行は、多くても LIST_WINDOW 件（lib/projects.ts の listWindow）。「もっと見る」で上から外した行は、「前の60件を見る」でまた出す。
 * どちらを押したときも、押す前に見ていた所（いちばん下の行・一覧の上の端）が画面の同じ高さに残るように、スクロールを合わせる。
 * 「もっと見る」のあとは、足した行の最初にフォーカスを移し（Tab で次の行へ進める。スクロールは動かさない）、足した件数を読み上げる。
 * 「前の60件を見る」は、ボタンが同じ所に残り、すぐ下に足した行が来るので、フォーカスはそのまま（いちばん上に着いてボタンが消えたら、1件目へ）
 */
function useListPaging(arg: string, total: number, head: RefObject<HTMLElement | null>) {
  const [paging, setPaging] = useState(() => ({ key: arg, limit: arrivalLimit(currentEntry(), arg) ?? PAGE_SIZE }));
  // 条件が変わったら（打った・選んだ・「戻る」で同じ画面の別の項目に来た）、その場で、いまの項目の印を読み直す。
  // 前の条件で出していた件数は捨てる（同じ項目の中では印も書き直すので、同じ条件にまた戻ってきても60件から）
  const arrived = paging.key === arg ? null : { key: arg, limit: arrivalLimit(currentEntry(), arg) ?? PAGE_SIZE };
  if (arrived) setPaging(arrived);
  const limit = (arrived ?? paging).limit;
  const { from, to } = listWindow(total, limit);
  const listRef = useRef<HTMLOListElement>(null);
  /** 押す前に見ていた要素と、その画面の中の高さ。描き直したあと、同じ高さに戻す */
  const anchor = useRef<{ el: Element; top: number } | null>(null);
  /** 描き直したあとにフォーカスを移す行（何件目か。0始まり）と、足した件数・キーボードで押したか（「もっと見る」のときだけ） */
  const focusAt = useRef<{ at: number; added: number; byKey: boolean } | null>(null);
  const keep = (el: Element | null | undefined): void => {
    anchor.current = el ? { el, top: el.getBoundingClientRect().top } : null;
  };

  // 出す範囲が変わったら、いまの項目の印を、いま出している範囲に書き直す（要るときだけ）
  useEffect(() => {
    if (listMarkStale(currentEntry(), arg, limit, PAGE_SIZE)) updateEntry(state => withListMark(state, { arg, limit }));
  }, [arg, limit]);

  // 置く範囲が変わったら、描いたあと、絵が出る前に、見ていた所を同じ高さに戻す（上の行を外しても、読んでいた所が動かない）
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (a && a.el.isConnected) {
      const d = a.el.getBoundingClientRect().top - a.top;
      if (Math.abs(d) >= 1) window.scrollBy(0, d);
    }
    const f = focusAt.current;
    focusAt.current = null;
    if (!f) return;
    const row = listRef.current?.children[f.at - from];
    if (f.added > 0) focusAdded(row, f.added, f.byKey);
    else row?.querySelector('a')?.focus({ preventScroll: true });
  }, [from, to]);

  return {
    from,
    to,
    listRef,
    /** 下に60件を足す（置く行が多すぎるときは、上から同じだけ外す）。足した行の最初へフォーカスを移す */
    more: (e: MouseEvent): void => {
      keep(listRef.current?.lastElementChild);
      focusAt.current = { at: to, added: Math.min(total, limit + PAGE_SIZE) - to, byKey: e.detail === 0 };
      setPaging({ key: arg, limit: limit + PAGE_SIZE });
    },
    /** 上に外していた行を、60件までまた出す（下から同じだけ外す） */
    earlier: (): void => {
      keep(listRef.current);
      const next = earlierLimit(total, limit, PAGE_SIZE);
      const top = listWindow(total, next).from;
      if (top === 0) focusAt.current = { at: 0, added: 0, byKey: false };
      say(`前の${count(from - top)}件を追加しました`);
      setPaging({ key: arg, limit: next });
    },
    /** 1件目から出しなおし、一覧の見出しへ */
    fromStart: (): void => {
      setPaging({ key: arg, limit: PAGE_SIZE });
      requestAnimationFrame(() => {
        const h = head.current;
        if (!h) return;
        h.scrollIntoView({ block: 'start' });
        h.focus({ preventScroll: true });
      });
    }
  };
}

/**
 * さがす欄の文字。日本語の変換中（まだ決まっていない文字）は欄にだけ出し、絞り込み・アドレス・読み上げには使わない
 * （変換の途中の「こそだて」で0件にならない）。決まった文字（変換を終えた・ふつうに打った）は、すぐアドレスに書く（write。履歴は積まない）。
 * アドレスがほかの所から変わったら（「戻る」・条件を消す・タブ）、欄もそれに合わせる（さがす画面の箱と同じ）
 */
function useTypedWords(q: string, write: (q: string) => void) {
  const [text, setText] = useState(q);
  /** アドレスに書いた（または、アドレスから読んだ）ことば */
  const written = useRef(q);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setText(q);
  }, [q]);
  const commit = (v: string): void => {
    if (v === written.current) return;
    written.current = v;
    write(v);
  };
  return {
    value: text,
    onChange: (e: ChangeEvent<HTMLInputElement>): void => {
      setText(e.target.value);
      if (!(e.nativeEvent as InputEvent).isComposing) commit(e.target.value);
    },
    onCompositionEnd: (e: CompositionEvent<HTMLInputElement>): void => commit(e.currentTarget.value)
  };
}

/** 打ち終わってから、読み上げるまで（さがす画面と同じ長さ） */
const SAY_DELAY = 900;

/**
 * 条件が変わって一覧が落ち着いたら、件数だけを短く読み上げる（「12事業」）。打っている間は待ち、打ち終わってから1回。
 * 画面を出したとき（読み込めて最初に件数が出たとき）は読まない（画面の名前を読み上げるので）。text が空のあいだは読み込み中。
 * null は0件：0件の知らせ（components/States.tsx の NoResults）が、何で絞ったかを言う文で読むので、ここでは読まない（2回言わない）
 */
function useSayCount(arg: string, text: string | null): void {
  const shown = useRef(false);
  useEffect(() => {
    if (text === '') return;
    if (!shown.current) {
      shown.current = true;
      return;
    }
    if (text === null) return;
    const t = window.setTimeout(() => say(text), SAY_DELAY);
    return () => window.clearTimeout(t);
  }, [arg, text]);
}

/* ---------- 事業のタブ ---------- */

const NO_ROWS: ProjectRow[] = [];

/** 事業のタブ。index が null の間（読み込み中）は、さがす欄だけを出し、その下は形だけを見せる */
function ProjectsTab({ index, query }: { index: RsIndexFile | null; query: ProjectsQuery }) {
  const { store } = useApp();
  const st = useUi();
  const rows = index ? rowsOf(index) : NO_ROWS;
  const names = useMemo(() => (index ? ministryNames(index) : new Map<string, string>()), [index]);
  const ministries = useMemo(() => (index ? rankMinistries(index.ministries) : []), [index]);
  const cats = useMemo(() => (index ? rankCategories(index.categories) : []), [index]);

  // 打つたびに全件を絞り直すので、打つ手を止めないように、ことばは少し遅れて追いかける
  const words = useDeferredValue(query.q);
  const terms = useMemo(() => queryTerms(words), [words]);
  const matched = useMemo(() => filterProjects(rows, { terms, m: query.m, c: query.c }), [rows, terms, query.m, query.c]);
  const sorted = useMemo(() => sortProjects(matched, query.sort), [matched, query.sort]);
  const sum = useMemo(() => sumProjects(matched), [matched]);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  // 主要経費の欄の説明（読み上げで、欄の説明として読む）
  const catTermId = useId();
  const paging = useListPaging(st.arg, sorted.length, resultsRef);
  // 日本語の変換中は、絞り込まない（決まった文字だけをアドレスに書く）
  const typed = useTypedWords(query.q, q => store.setArg(projectsArg({ ...query, q })));
  // 条件が変わって落ち着いたら、件数だけを読み上げる（読み込み中は読まない）
  useSayCount(st.arg, !index ? '' : sum.count ? `${count(sum.count)}事業` : null);
  const shown = sorted.slice(paging.from, paging.to);
  // 横棒の目盛りは、置いている範囲ではなく、絞り込んだ全部から（押すたびに横棒が伸び縮みしないように）
  const max = useMemo(() => barMax(matched, r => r.p.b), [matched]);
  // 執行率の順の横棒の見方に、「シートの数字が合わない」も入れるか（絞り込んだ中に、執行率100%超があるときだけ）
  const anyOver = useMemo(() => query.sort === 'rate' && matched.some(r => rateOver(r.p.r)), [matched, query.sort]);
  const conditions = hasConditions(query);
  // 全体の姿は、何も絞らず、いつもの並べ方のときだけ（並べ方を変えたら、一覧を見たいとき）
  const overview = !conditions && query.sort === 'budget';

  const set = (patch: Partial<ProjectsQuery>, jump = false): void => {
    store.go('projects', { arg: projectsArg({ ...query, ...patch }) });
    if (jump)
      requestAnimationFrame(() => {
        const h = resultsRef.current;
        if (!h) return;
        h.scrollIntoView({ block: 'start' });
        h.focus({ preventScroll: true });
      });
  };

  return (
    <>
      <div className="pj-ctrl">
        <div className="pj-kw">
          <label className="sr" htmlFor="pjQ">
            事業名でさがす
          </label>
          <Ic name="search" />
          <input
            className="inp"
            id="pjQ"
            type="search"
            placeholder="事業名か予算事業IDでさがす"
            autoComplete="off"
            enterKeyHint="search"
            {...typed}
          />
        </div>
        <div className="pj-sels">
          <label className="field">
            <span className="f-l">府省</span>
            <select className="sel" value={query.m} disabled={!index} onChange={e => set({ m: e.target.value })}>
              <option value="">すべての府省</option>
              {ministries.map(({ m }) => (
                <option key={m.id} value={m.id}>
                  {names.get(m.id) ?? m.name}
                </option>
              ))}
              {query.m && !ministries.some(({ m }) => m.id === query.m) && (
                <option value={query.m}>{index ? `${query.m}（いまのデータにない府省）` : '読み込んでいます…'}</option>
              )}
            </select>
          </label>
          {/* 主要経費は公式のことば。名前を押すと短い説明が出る（ボタンを label の中に置けないので、欄の名前は aria-label で付ける）。
              説明は、読み上げでは欄の説明として読む。狭い幅では名前を見せないので、押す名前も出さない */}
          <div className="field pj-field-term">
            <span className="f-l">
              <Term term="mainCost" />
            </span>
            <select className="sel" aria-label={TERMS.mainCost.word} aria-describedby={catTermId} value={query.c} disabled={!index} onChange={e => set({ c: e.target.value })}>
              <option value="">すべての区分</option>
              {cats.map(c => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
              {query.c && !cats.some(c => c.name === query.c) && (
                <option value={query.c}>{index ? `${query.c}（いまのデータにない区分）` : '読み込んでいます…'}</option>
              )}
            </select>
            <span id={catTermId} hidden>
              {TERMS.mainCost.text}
            </span>
          </div>
          <label className="field">
            <span className="f-l">並べ方</span>
            <select className="sel" value={query.sort} disabled={!index} onChange={e => set({ sort: e.target.value as ProjectsSort })}>
              {SORTS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {index && (query.m || query.c) && (
          <div className="chips pj-conds" role="group" aria-label="えらんでいる条件">
            {query.m && (
              <button className="chip" type="button" onClick={() => set({ m: '' })} aria-label={`府省「${names.get(query.m) ?? query.m}」の条件を外す`}>
                {names.get(query.m) ?? query.m}
                <Ic name="x" />
              </button>
            )}
            {query.c && (
              <button className="chip" type="button" onClick={() => set({ c: '' })} aria-label={`主要経費「${query.c}」の条件を外す`}>
                {query.c}
                <Ic name="x" />
              </button>
            )}
          </div>
        )}
      </div>

      {!index ? (
        <ListSkeleton overview={overview} />
      ) : (
        <>
          {overview && <Overview index={index} names={names} onMinistry={m => set({ m }, true)} onCategory={c => set({ c }, true)} />}

          <div className="pj-res">
            <div className="pj-res-h">
              <SecHead headRef={resultsRef} title={conditions ? 'あてはまる事業' : 'すべての事業'} note={SORTS.find(([k]) => k === query.sort)?.[1]} />
              <p className="pj-sum">
                <b>{count(sum.count)}</b>
                <span>事業</span>
                {sum.count > 0 && (
                  <span className="pj-sum-m">
                    今年度の当初予算 計 <Yen yen={sum.general + sum.special} />
                    {sum.general > 0 && sum.special > 0 && (
                      <small>{`（一般会計 ${fmtYen(sum.general)}・特別会計 ${fmtYen(sum.special)}）`}</small>
                    )}
                  </span>
                )}
              </p>
            </div>
            {query.sort === 'rate' && sum.count > 0 && <RateKey over={anyOver} />}
            <EarlierRows paging={paging} total={sorted.length} />
            {shown.length ? (
              <ol className="pj-list" ref={paging.listRef} start={paging.from + 1}>
                {shown.map(r => (
                  <li key={r.p.id}>
                    <ProjectLink row={r} max={max} sort={query.sort} ministry={names.get(r.p.m) ?? ''} terms={terms} />
                  </li>
                ))}
              </ol>
            ) : (
              <NoResults
                className="pj-empty"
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
            <MoreRows paging={paging} total={sorted.length} />
          </div>
        </>
      )}
    </>
  );
}

type Paging = ReturnType<typeof useListPaging>;

/** 一覧の下：「もっと見る」と、何件のうち何件目を出しているか（最後まで出して上を外しているときは、件数の行だけ） */
function MoreRows({ paging, total }: { paging: Paging; total: number }) {
  if (total <= paging.to && paging.from === 0) return null;
  return (
    <div className="feed-more">
      {total > paging.to && (
        <button className="btn btn-ghost" type="button" onClick={paging.more}>
          もっと見る
        </button>
      )}
      <span className="cap">{windowLabel(total, paging.from, paging.to)}</span>
    </div>
  );
}

/** 一覧の上：「もっと見る」で上の行を外しているときだけ、外した行をまた出すボタンと、1件目から出しなおすボタン */
function EarlierRows({ paging, total }: { paging: Paging; total: number }) {
  if (paging.from === 0) return null;
  return (
    <div className="feed-more" id="pjEarlier">
      <button className="btn btn-ghost" type="button" onClick={paging.earlier}>
        {`前の${count(Math.min(PAGE_SIZE, paging.from))}件を見る`}
      </button>
      <button className="btn btn-ghost" type="button" onClick={paging.fromStart}>
        1件目から見る
      </button>
      <span className="cap">{windowLabel(total, paging.from, paging.to)}</span>
    </div>
  );
}

/** 事業の1行：名前（2行まで）、府省・主要経費・小さな印、金額と横棒 */
function ProjectLink(props: { row: ProjectRow; max: number; sort: ProjectsSort; ministry: string; terms: readonly string[] }) {
  const { row: r, max, sort, ministry, terms } = props;
  const p = r.p;
  const marks = projectMarks(p);
  const special = Math.max(0, p.b - p.g);
  const ch = requestChange(p);
  return (
    <a className="pj-row" href={routeHref('project', p.id)}>
      <span className="pj-row-b">
        <span className="pj-row-n">
          <Marked text={r.name} terms={terms} />
        </span>
        <span className="pj-row-m">
          <span>{ministry}</span>
          <span>{p.c}</span>
          {marks.specialOnly && <span className="pj-mk">特別会計のみ</span>}
          {sort !== 'rate' && marks.lowRate != null && <span className="pj-mk">{`執行率 ${fmtRate(marks.lowRate)}`}</span>}
          {sort !== 'request' && marks.growth != null && <span className="pj-mk">{`要求 ${fmtChange(marks.growth)}`}</span>}
          {sort !== 'request' && marks.newRequest && <span className="pj-mk">来年度に新しく要求</span>}
        </span>
      </span>
      <span className="pj-row-f">
        {p.b > 0 ? <Yen yen={p.b} /> : <span className="pj-none">当初予算なし</span>}
        {/* 執行率の順では、並べている数（執行率）を横棒にする。予算の横棒は、執行率の順では大きな予算がばらばらにあり、目盛りが合わない */}
        {sort === 'rate' ? (
          <RateBar rate={p.r} />
        ) : (
          <Bar
            parts={[
              { pct: barPct(p.g, max), color: ACCOUNT_COLOR.general },
              { pct: barPct(special, max), color: ACCOUNT_COLOR.special }
            ]}
          />
        )}
        {/* 100%を超える執行率は、使えたお金より多く使ったと書かれていて合わないので、数として出さない（くわしいことと公式のシートは、事業の画面に） */}
        {sort === 'rate' &&
          (p.r == null ? (
            <span className="pj-row-x">執行率の記載なし</span>
          ) : rateOver(p.r) ? (
            <span className="pj-row-x warn">前年度のシートの数字が合いません</span>
          ) : (
            <span className="pj-row-x">{`前年度の執行率 ${fmtRate(p.r)}`}</span>
          ))}
        {sort === 'request' && (
          <span className="pj-row-x">
            {ch == null ? '来年度の要求の記載なし' : `今年度より ${fmtYenChange(ch.diff)}（${ch.pct != null ? fmtChange(ch.pct) : '今年度は当初予算なし'}）`}
          </span>
        )}
      </span>
    </a>
  );
}

/**
 * 執行率の順の行の横棒：前年度の執行率を、0〜100%の決まった目盛りで（使ったお金と、しまの使わなかったお金。事業の画面の横棒と同じ描き方）。
 * 予算の横棒とは、いつも端まで描くこと（しまの残り）で見分ける。100%を超える（シートの数字が合わない）ときは、合わない印のしまだけ。
 * 記載が無ければ描かない。数は横棒の下の行に書くので、横棒は読み上げない
 */
function RateBar({ rate }: { rate: number | null }) {
  const bar = rateBar(rate);
  if (!bar) return null;
  return (
    <span className="pj-bar pj-rate" aria-hidden="true">
      {bar === 'over' ? (
        <i className="pj-doubt" style={{ width: '100%' }} />
      ) : (
        <>
          {bar.used > 0 && <i style={{ width: `${bar.used}%`, background: 'var(--accent-solid)' }} />}
          {bar.unused > 0 && <i className="pj-unspent" style={{ width: `${bar.unused}%` }} />}
        </>
      )}
    </span>
  );
}

/** 執行率の順の横棒の見方（横棒の名前と、色としまの意味）。横棒と同じく読み上げない（数とことばは、行に書いてある） */
function RateKey({ over }: { over: boolean }) {
  return (
    <p className="pj-legend pj-rate-key" aria-hidden="true">
      <span>横棒は前年度の執行率（0〜100%）</span>
      <span>
        <i className="pj-key" style={{ background: 'var(--accent-solid)' }} />
        使ったお金
      </span>
      <span>
        <i className="pj-key pj-unspent" />
        使わなかったお金
      </span>
      {over && (
        <span>
          <i className="pj-key pj-doubt" />
          シートの数字が合わない
        </span>
      )}
    </p>
  );
}

/** さがしたことばに当たった部分に印を付ける */
function Marked({ text, terms }: { text: string; terms: readonly string[] }) {
  if (!terms.length) return <>{text}</>;
  return (
    <>
      {markTerms(text, terms).map((part, i) =>
        part.hit ? (
          <mark key={i} className="pj-hit">
            {part.text}
          </mark>
        ) : (
          part.text
        )
      )}
    </>
  );
}

/* ---------- 全体の姿 ---------- */

interface RankItem {
  key: string;
  name: string;
  total: number;
  general: number;
  special: number;
  projects: number;
}

function Overview(props: { index: RsIndexFile; names: Map<string, string>; onMinistry: (id: string) => void; onCategory: (name: string) => void }) {
  const { index, names } = props;
  const t = index.totals;
  const ministries = useMemo<RankItem[]>(
    () => rankMinistries(index.ministries).map(({ m, total }) => ({ key: m.id, name: names.get(m.id) ?? m.name, total, general: m.general, special: m.special, projects: m.projects })),
    [index, names]
  );
  const cats = useMemo<RankItem[]>(
    () => rankCategories(index.categories).map(c => ({ key: c.name, name: c.name, total: c.budget, general: c.budget, special: 0, projects: c.projects })),
    [index]
  );
  const year = fyLabel(index.sheetYear);
  const max = [...ministries, ...cats].reduce((m, it) => Math.max(m, it.total), 0);
  return (
    <div className="pj-over">
      <dl className="pj-figs">
        <div>
          <dt>事業の数</dt>
          <dd>
            <span className="pj-yen">
              {count(t.projects)}
              <small>事業</small>
            </span>
          </dd>
        </div>
        <div>
          <dt>
            <i className="pj-key" style={{ background: ACCOUNT_COLOR.general }} />
            一般会計
          </dt>
          <dd>
            <Yen yen={t.general} />
          </dd>
        </div>
        <div>
          <dt>
            <i className="pj-key" style={{ background: ACCOUNT_COLOR.special }} />
            特別会計
          </dt>
          <dd>
            <Yen yen={t.special} />
          </dd>
        </div>
      </dl>
      <p className="cap pj-figs-note">
        {`金額は${year}の当初予算。レビューの対象になっている事業だけの合計で、国の予算全体ではありません。`}
        {isHttps(index.source.url) && (
          <a className="srcl" href={index.source.url} target="_blank" rel="noopener">
            出典
            <Ic name="ext" />
          </a>
        )}
      </p>

      {/* 2つの順位は並べて見るので、横棒は1つの目盛り（両方の最大）で描く。同じ金額は同じ長さになる */}
      <div className="pj-ranks">
        <RankList
          id="pjRankM"
          title="府省ごと"
          sub="当初予算（一般会計と特別会計）。押すと、その府省の事業を並べます"
          legend
          items={ministries}
          max={max}
          onPick={props.onMinistry}
        />
        <RankList
          id="pjRankC"
          title={
            <>
              <Term term="mainCost" />
              ごと
            </>
          }
          sub="一般会計の当初予算。押すと、その区分の事業を並べます" items={cats} max={max} onPick={props.onCategory} />
      </div>
    </div>
  );
}

/** 順位の横棒。max は横棒の目盛りの最大（並べて見るもう1つの順位と共通にする） */
function RankList(props: { id: string; title: ReactNode; sub: string; legend?: boolean; items: readonly RankItem[]; max: number; onPick: (key: string) => void }) {
  const [all, setAll] = useState(false);
  const { items, max } = props;
  const shown = all ? items : items.slice(0, RANK_TOP);
  return (
    <section className="pj-rank" aria-labelledby={`${props.id}H`}>
      <SecHead id={`${props.id}H`} title={props.title} note={props.sub} />
      {props.legend && (
        <p className="pj-legend" aria-hidden="true">
          <span>
            <i className="pj-key" style={{ background: ACCOUNT_COLOR.general }} />
            一般会計
          </span>
          <span>
            <i className="pj-key" style={{ background: ACCOUNT_COLOR.special }} />
            特別会計
          </span>
        </p>
      )}
      <ol className="pj-rank-list" id={props.id}>
        {shown.map(it => (
          <li key={it.key}>
            <button type="button" className="pj-rank-row" onClick={() => props.onPick(it.key)}>
              <span className="pj-rank-n">
                {it.name}
                <small>{`${count(it.projects)}事業`}</small>
              </span>
              {it.total > 0 ? <Yen yen={it.total} className="pj-rank-v" /> : <span className="pj-none pj-rank-v">0円</span>}
              <Bar
                parts={[
                  { pct: barPct(it.general, max), color: ACCOUNT_COLOR.general },
                  { pct: barPct(it.special, max), color: ACCOUNT_COLOR.special }
                ]}
              />
              {it.general > 0 && it.special > 0 && <span className="sr">{`（一般会計 ${fmtYen(it.general)}、特別会計 ${fmtYen(it.special)}）`}</span>}
            </button>
          </li>
        ))}
      </ol>
      {items.length > RANK_TOP && (
        <button className="mini pj-all" type="button" aria-expanded={all} aria-controls={props.id} onClick={() => setAll(!all)}>
          {all ? '上位だけにする' : `すべて見る（${count(items.length)}）`}
          <Ic name="chev" />
        </button>
      )}
    </section>
  );
}

/* ---------- 支出先のタブ ---------- */

function PayeesTab({ query }: { query: ProjectsQuery }) {
  const { store } = useApp();
  const st = useUi();
  const pz = useLazyHeld(useLazy(loadRsPayees, 'rs/payees'), 'rs/payees');
  const words = useDeferredValue(query.q);
  const terms = useMemo(() => queryTerms(words), [words]);
  const rows = pz.status === 'ready' ? corpsOf(pz.value) : null;
  const matched = useMemo(() => (rows ? filterCorps(rows, terms) : []), [rows, terms]);
  const headRef = useRef<HTMLHeadingElement>(null);
  const paging = useListPaging(st.arg, matched.length, headRef);
  const typed = useTypedWords(query.q, q => store.setArg(projectsArg({ ...query, q })));
  useSayCount(st.arg, !rows ? '' : matched.length ? `${count(matched.length)}法人` : null);
  const shown = matched.slice(paging.from, paging.to);
  // 横棒の目盛りは、置いている範囲ではなく、絞り込んだ全部から
  const max = useMemo(() => barMax(matched, r => r.c.a), [matched]);

  return (
    <>
      <div className="pj-ctrl">
        <div className="pj-kw">
          <label className="sr" htmlFor="pjQ">
            法人名か法人番号でさがす
          </label>
          <Ic name="search" />
          <input
            className="inp"
            id="pjQ"
            type="search"
            placeholder="法人名か法人番号でさがす"
            autoComplete="off"
            enterKeyHint="search"
            {...typed}
          />
        </div>
      </div>
      {pz.status === 'loading' ? (
        <ListSkeleton overview={false} what="支出先のデータ" />
      ) : pz.status === 'error' ? (
        <LazyFailure state={pz} what="支出先のデータ" size="section" />
      ) : (
        <div className="pj-res">
          <div className="pj-res-h">
            <SecHead headRef={headRef} title={terms.length ? 'あてはまる支出先' : '支出額の大きい支出先'} note="記載された支出額の合計の大きい順" />
            <p className="pj-sum">
              <b>{count(matched.length)}</b>
              <span>法人</span>
            </p>
            <p className="cap">支出先の合計は、同じお金を段階ごとに数えて、二重になっていることがあります。</p>
          </div>
          <EarlierRows paging={paging} total={matched.length} />
          {shown.length ? (
            <ol className="pj-list" ref={paging.listRef} start={paging.from + 1}>
              {shown.map(r => (
                <li key={r.c.id}>
                  <CorpLink row={r} max={max} terms={terms} />
                </li>
              ))}
            </ol>
          ) : (
            <NoResults
              className="pj-empty"
              conds={[query.q.trim()]}
              typed={query.q.trim()}
              what="支出先"
              clearLabel="ことばを消す"
              onClear={() => {
                document.getElementById('pjQ')?.focus();
                store.setArg(projectsArg({ ...query, q: '' }));
              }}
            >
              <p className="nr-note">法人番号のない相手（個人など）は、ここには出ません。</p>
            </NoResults>
          )}
          <MoreRows paging={paging} total={matched.length} />
        </div>
      )}
    </>
  );
}

function CorpLink({ row: r, max, terms }: { row: CorpRow; max: number; terms: readonly string[] }) {
  return (
    <a className="pj-row" href={routeHref('payee', r.c.id)}>
      <span className="pj-row-b">
        <span className="pj-row-n">
          <Marked text={r.name} terms={terms} />
        </span>
        <span className="pj-row-m">
          <span className="pj-num">{`法人番号 ${r.c.id}`}</span>
          <span>{`記載 ${count(r.c.k)}件`}</span>
        </span>
      </span>
      {/* 記載の合計が0の法人は、支出先の画面と同じく「0円」ではなく「金額の記載なし」 */}
      <span className="pj-row-f">
        {r.c.a > 0 ? (
          <>
            <Yen yen={r.c.a} />
            <Bar parts={[{ pct: barPct(r.c.a, max), color: 'var(--accent-solid)' }]} />
          </>
        ) : (
          <span className="pj-none">金額の記載なし</span>
        )}
      </span>
    </a>
  );
}

/* ---------- このデータについて ---------- */

function AboutData({ index }: { index: RsIndexFile }) {
  const year = fyLabel(index.sheetYear);
  const prev = fyLabel(index.sheetYear - 1);
  const url = /^https:\/\//.test(index.source.url) ? index.source.url : null;
  const date = ymdLabel(index.asOf);
  return (
    <details className="pj-about">
      <summary>
        このデータについて
        <Ic name="chev" />
      </summary>
      <ul>
        <li>行政事業レビューの対象になっている国の事業だけです。国の予算のすべてではありません。</li>
        <li>{`予算は今年度（${year}）の当初予算です。使ったお金（執行額）と支出先は、前年度（${prev}）のものです。`}</li>
        <li>事業が2つ以上の主要経費にまたがるときは、先頭の区分で数えています。</li>
        <li>支出先は、事業ごとに支出額の大きい10件までです。それより多い分は、公式のシートで見られます。</li>
        <li>支出先の合計は、同じお金が「府省 → 法人 → その先」と段階を経て数えられ、二重になっていることがあります。</li>
        <li>
          {'出典：'}
          {url ? (
            <a className="lnk" href={url} target="_blank" rel="noopener">
              {`${index.source.name}（${url}）`}
            </a>
          ) : (
            index.source.name
          )}
          {date ? `。元のファイルは${date}の版です。` : '。'}
          {index.source.license && `利用の条件：${index.source.license}。`}
          ゆくえで、事業ごと・府省ごと・主要経費ごと・法人ごとに集計し、文を切り詰めるなど、表示のために加工しています。
        </li>
      </ul>
    </details>
  );
}

/* ---------- 読み込み中 ---------- */

function ListSkeleton({ overview, what = '事業のデータ' }: { overview: boolean; what?: string }) {
  return (
    <div className="pj-sk-wrap" role="status" aria-label={`${what}を読み込んでいます`}>
      <LongWaitNote text={bigDataWait(what)} />
      {overview && (
        <div className="pj-figs pj-sk-figs" aria-hidden="true">
          <i className="pj-sk" />
          <i className="pj-sk" />
          <i className="pj-sk" />
        </div>
      )}
      <ul className="pj-sk-list" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="pj-sk-row">
            <i className="pj-sk" />
            <i className="pj-sk short" />
          </li>
        ))}
      </ul>
    </div>
  );
}
