/**
 * 事業と支出先（#projects）：行政事業レビューの事業を、ことば・府省・主要経費でさがし、3つの並べ方で並べる。
 * 条件は URL の「そのさき」に書く（#projects/q=…&m=…&c=…&sort=…&tab=…）。打っている間は履歴を積まず、
 * 府省や区分をえらんだときは履歴を積む（「戻る」で1つ前の条件に戻れる）。
 * 条件が無いときは、上に全体の姿（事業の数と合計、府省ごと・主要経費ごとの順位）を出す。
 * 2つめのタブ「支出先」では、法人を名前か法人番号でさがす。
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Seg } from '../components/Bits.tsx';
import { Ic } from '../components/Icons.tsx';
import { LongWaitNote, bigDataWait } from '../components/LongWait.tsx';
import { ACCOUNT_COLOR, Bar, LazyFailure, RsCredit, Yen, corpsOf, rowsOf } from '../components/RsBits.tsx';
import { PAGE_SIZE } from '../content.ts';
import { loadRsIndex, loadRsPayees, useLazy } from '../data/lazy.ts';
import {
  SORTS,
  barPct,
  count,
  filterCorps,
  filterProjects,
  fmtChange,
  fmtYenChange,
  fyLabel,
  hasConditions,
  listMarkOf,
  ministryNames,
  parseProjectsArg,
  projectMarks,
  projectsArg,
  rankCategories,
  rankMinistries,
  requestChange,
  sortProjects,
  sumProjects,
  withListMark,
  ymdLabel,
  type ListMark,
  type CorpRow,
  type ProjectRow,
  type ProjectsQuery,
  type ProjectsSort,
  type ProjectsTab
} from '../lib/projects.ts';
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
  const ix = useLazy(loadRsIndex, 'rs/index');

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
        <LazyFailure state={ix} what="事業のデータ">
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

/** 履歴の項目に書いた、一覧の位置（読めない環境では何もしない） */
function readListMark(arg: string): { y: number; limit: number } | null {
  try {
    return listMarkOf(history.state, arg);
  } catch {
    return null;
  }
}

function writeListMark(mark: ListMark): void {
  try {
    history.replaceState(withListMark(history.state, mark), '');
  } catch {
    /* 履歴に書けなくても、開くことはできる */
  }
}

/* ---------- 一覧の位置と、出す件数 ---------- */

/**
 * 出す件数（60件ずつふやす）と、一覧から1件を開いて「戻る」で戻ってきたときの位置。
 * 条件（arg）が変わったら60件に戻す。1件を開くときに、いまの件数と位置を一覧の履歴の項目（history.state）に書いておき、
 * 「戻る」「進む」でその項目に戻ってきたときだけ、開く前の件数とスクロール位置にする。
 * パンくずやリンクで新しく一覧に来たときは、履歴の項目に何も書かれていないので、上（全体の姿）から見せる。
 */
function useListPaging(arg: string, ready: boolean) {
  const [paging, setPaging] = useState<{ key: string; limit: number }>({ key: arg, limit: PAGE_SIZE });
  const limit = paging.key === arg ? paging.limit : PAGE_SIZE;
  const pending = useRef<{ y: number; limit: number } | null>(null);
  const recalled = useRef(false);

  // 画面を出したとき（データがそろったとき）に1回だけ、履歴の項目に書いた位置を読む
  useEffect(() => {
    if (!ready || recalled.current) return;
    recalled.current = true;
    const mark = readListMark(arg);
    if (!mark) return;
    pending.current = mark;
    if (mark.limit !== limit) setPaging({ key: arg, limit: mark.limit });
  }, [ready, arg, limit]);

  // 開く前と同じ件数を描いたあとで、スクロール位置を戻す（App が画面の切り替えで上へ戻したあと）
  useEffect(() => {
    const mem = pending.current;
    if (!mem || mem.limit !== limit) return;
    pending.current = null;
    const frame = requestAnimationFrame(() => window.scrollTo(0, mem.y));
    return () => cancelAnimationFrame(frame);
  }, [ready, limit]);

  return {
    limit,
    more: (): void => setPaging({ key: arg, limit: limit + PAGE_SIZE }),
    /** 一覧から1件を開くとき（新しいタブで開くときは書かない） */
    remember: (e: MouseEvent): void => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      writeListMark({ arg, y: window.scrollY, limit });
    }
  };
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
  const paging = useListPaging(st.arg, index != null);
  const shown = sorted.slice(0, paging.limit);
  const max = shown.reduce((m, r) => Math.max(m, r.p.b), 0);
  const conditions = hasConditions(query);
  // 全体の姿は、何も絞らず、いつもの並べ方のときだけ（並べ方を変えたら、一覧を見たいとき）
  const overview = !conditions && query.sort === 'budget';
  const resultsRef = useRef<HTMLHeadingElement>(null);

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
            value={query.q}
            onChange={e => store.setArg(projectsArg({ ...query, q: e.target.value }))}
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
          <label className="field">
            <span className="f-l">主要経費</span>
            <select className="sel" value={query.c} disabled={!index} onChange={e => set({ c: e.target.value })}>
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
          </label>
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
            <div className="pj-res-h" aria-live="polite">
              <h2 className="sec-h" ref={resultsRef} tabIndex={-1}>
                {conditions ? 'あてはまる事業' : 'すべての事業'}
                <small>{SORTS.find(([k]) => k === query.sort)?.[1]}</small>
              </h2>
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
            {shown.length ? (
              <ol className="pj-list">
                {shown.map(r => (
                  <li key={r.p.id}>
                    <ProjectLink row={r} max={max} sort={query.sort} ministry={names.get(r.p.m) ?? ''} terms={terms} onOpen={paging.remember} />
                  </li>
                ))}
              </ol>
            ) : (
              <div className="pj-empty">
                <p>この条件に合う事業はありません。</p>
                <button className="btn btn-ghost" type="button" onClick={() => set({ q: '', m: '', c: '' })}>
                  条件を消す
                </button>
              </div>
            )}
            {sorted.length > shown.length && (
              <div className="feed-more">
                <button className="btn btn-ghost" type="button" onClick={paging.more}>
                  もっと見る
                </button>
                <span className="cap">{`${count(sorted.length)}件のうち、${count(shown.length)}件を表示しています`}</span>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

/** 事業の1行：名前（2行まで）、府省・主要経費・小さな印、金額と横棒 */
function ProjectLink(props: { row: ProjectRow; max: number; sort: ProjectsSort; ministry: string; terms: readonly string[]; onOpen: (e: MouseEvent) => void }) {
  const { row: r, max, sort, ministry, terms } = props;
  const p = r.p;
  const marks = projectMarks(p);
  const special = Math.max(0, p.b - p.g);
  const ch = requestChange(p);
  return (
    <a className="pj-row" href={routeHref('project', p.id)} onClick={props.onOpen}>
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
        <Bar
          parts={[
            { pct: barPct(p.g, max), color: ACCOUNT_COLOR.general },
            { pct: barPct(special, max), color: ACCOUNT_COLOR.special }
          ]}
        />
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
        <RankList id="pjRankC" title="主要経費ごと" sub="一般会計の当初予算。押すと、その区分の事業を並べます" items={cats} max={max} onPick={props.onCategory} />
      </div>
    </div>
  );
}

/** 順位の横棒。max は横棒の目盛りの最大（並べて見るもう1つの順位と共通にする） */
function RankList(props: { id: string; title: string; sub: string; legend?: boolean; items: readonly RankItem[]; max: number; onPick: (key: string) => void }) {
  const [all, setAll] = useState(false);
  const { items, max } = props;
  const shown = all ? items : items.slice(0, RANK_TOP);
  return (
    <section className="pj-rank" aria-labelledby={`${props.id}H`}>
      <h2 className="sec-h" id={`${props.id}H`}>
        {props.title}
        <small>{props.sub}</small>
      </h2>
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
  const pz = useLazy(loadRsPayees, 'rs/payees');
  const words = useDeferredValue(query.q);
  const terms = useMemo(() => queryTerms(words), [words]);
  const rows = pz.status === 'ready' ? corpsOf(pz.value) : null;
  const matched = useMemo(() => (rows ? filterCorps(rows, terms) : []), [rows, terms]);
  const paging = useListPaging(st.arg, rows != null);
  const shown = matched.slice(0, paging.limit);
  const max = shown.reduce((m, r) => Math.max(m, r.c.a), 0);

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
            value={query.q}
            onChange={e => store.setArg(projectsArg({ ...query, q: e.target.value }))}
          />
        </div>
      </div>
      {pz.status === 'loading' ? (
        <ListSkeleton overview={false} what="支出先のデータ" />
      ) : pz.status === 'error' ? (
        <LazyFailure state={pz} what="支出先のデータ" />
      ) : (
        <div className="pj-res">
          <div className="pj-res-h" aria-live="polite">
            <h2 className="sec-h">
              {terms.length ? 'あてはまる支出先' : '支出額の大きい支出先'}
              <small>記載された支出額の合計の大きい順</small>
            </h2>
            <p className="pj-sum">
              <b>{count(matched.length)}</b>
              <span>法人</span>
            </p>
            <p className="cap">支出先の合計は、同じお金を段階ごとに数えて、二重になっていることがあります。</p>
          </div>
          {shown.length ? (
            <ol className="pj-list">
              {shown.map(r => (
                <li key={r.c.id}>
                  <CorpLink row={r} max={max} terms={terms} onOpen={paging.remember} />
                </li>
              ))}
            </ol>
          ) : (
            <div className="pj-empty">
              <p>このことばに合う支出先はありません。法人番号のない相手（個人など）は、ここには出ません。</p>
              <button className="btn btn-ghost" type="button" onClick={() => store.setArg(projectsArg({ ...query, q: '' }))}>
                ことばを消す
              </button>
            </div>
          )}
          {matched.length > shown.length && (
            <div className="feed-more">
              <button className="btn btn-ghost" type="button" onClick={paging.more}>
                もっと見る
              </button>
              <span className="cap">{`${count(matched.length)}件のうち、${count(shown.length)}件を表示しています`}</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function CorpLink({ row: r, max, terms, onOpen }: { row: CorpRow; max: number; terms: readonly string[]; onOpen: (e: MouseEvent) => void }) {
  return (
    <a className="pj-row" href={routeHref('payee', r.c.id)} onClick={onOpen}>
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
