/**
 * さがす（#search、#search/ことば、#search/q=ことば&k=種類）：
 * 各府省の動き・追える案件・制度と補助金・予算の項目・事業・支出先・国のデータを、1つの箱でまとめてさがす。
 * さがす中身は lib/search（React に依らない）。この画面は、ことばとアドレスのやりとり、読み込みの状態、見せ方だけを受け持つ。
 *
 * アドレスの決まり：
 *   ・打っている間は、少し間をおいてアドレスを書きかえる（履歴は積まない）。読み込み直しても、送っても、同じ結果になる
 *   ・Enter で送ると、そのことばを「区切り」にする。区切りのことば（何も打っていない最初の画面も区切り）から打ちかえたときだけ、
 *     履歴を1つ積む（戻るで前のことば、または最初の画面に戻れる）
 *   ・種類の絞り込みも、履歴を1つ積む
 *   ・ことばが空なら、絞り込みはアドレスに残さない
 * 「もっと見る」で広げた行数は、ほかの一覧と同じ決まり（lib/search/more.ts）：条件が変わったら最初の行数から。履歴の項目に書き、その項目に来たときだけ読む。
 * 押したあとは、足した行の最初へフォーカスを移し、足した件数を読み上げる（components/viewFocus.ts の focusAdded）
 * 大きなデータ（事業・支出先・国のデータの目録）は、さがす気になったとき（アドレスにことばがある・箱に1字でも打った・
 * 「ためしに」の例を押した）に読みはじめる。それまでの件数は、収集の記録の手元の件数（ホームの数と同じ）で出す
 */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { SrcLink } from '../components/Bits.tsx';
import { FileNote, LOAD_FAILED } from '../components/FileNote.tsx';
import { Ic, type IconName } from '../components/Icons.tsx';
import { focusAdded } from '../components/viewFocus.ts';
import { AiTag, KeepDates, StageMark } from '../components/UpdateBits.tsx';
import { SecHead } from '../components/RsBits.tsx';
import { fileUnsure } from '../data/fileState.ts';
import { LongWaitNote, bigDataWait } from '../components/LongWait.tsx';
import { loadCatalog, loadRsIndex, loadRsPayees, useLazy, type Lazy } from '../data/lazy.ts';
import { loadDatasetsRun } from '../data/runs.ts';
import { DATA_CREDITS } from '../lib/about.ts';
import type { OptionalKey } from '../data/load.ts';
import { searchArg, parseSearchArg, plainSearchArg, type SearchArg } from '../lib/search/arg.ts';
import { datasetsCorpus, heldTiles, modelCorpora, payeesCorpus, projectsCorpus, type HeldTiles } from '../lib/search/corpora.ts';
import { QUERY_MAX, quoteText, searchAll, type Corpora, type Query, type SearchResults } from '../lib/search/engine.ts';
import { currentEntry, updateEntry } from '../lib/entryState.ts';
import { arrivalMore, moreKeyOf, moreMarkStale, withMoreMark, type MoreMark, type MoreRows } from '../lib/search/more.ts';
import { candidateWords, exampleWords } from '../lib/search/examples.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { KIND_NAMES, SEARCH_KINDS, type KindResult, type SearchHit, type SearchKind } from '../lib/search/types.ts';
import {
  ALL_READY,
  announce,
  barPercent,
  firstRows,
  groupPlan,
  groupSources,
  hiddenOf,
  hitCall,
  hitContext,
  latePart,
  lateState,
  listHref,
  nextRows,
  noHitHead,
  noHitHelp,
  NOISE_NAME,
  PART_DONE,
  PART_NAME,
  programsWhat,
  rowAmount,
  rowDate,
  rowsMaxYen,
  stateOf,
  tallies,
  totalOf,
  unsureOf,
  waitBlocks,
  type KindStates,
  type PartState,
  type KindTally,
  type SourceState,
  type WaitBlock
} from '../lib/search/view.ts';
import { markTerms, tidyText } from '../lib/text.ts';
import { fyFull } from '../lib/dates.ts';
import { isHttps } from '../lib/updates.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import type { CatalogFile, RsIndexFile, RsPayeesFile } from '../types.ts';
import '../styles/search.css';

/** 種類の印 */
const KIND_ICON: Record<SearchKind, IconName> = {
  updates: 'pulse',
  matters: 'eye',
  programs: 'gift',
  budget: 'flow',
  projects: 'layers',
  payees: 'yen',
  datasets: 'note'
};

/** さがす気になったときに読む、大きなデータの種類（data/lazy.ts） */
const BIG_KINDS: readonly SearchKind[] = ['projects', 'payees', 'datasets'];

/** 打つのをやめてから、アドレスを書きかえるまで（ミリ秒） */
const WRITE_DELAY = 400;
/** 打つのをやめてから、件数を読み上げるまで（ミリ秒） */
const SAY_DELAY = 900;

const num = (n: number): string => n.toLocaleString('ja-JP');

/** ことばが長すぎて、はじめの QUERY_MAX 文字だけでさがしたときの1行（結果の上に出し、読み上げにも付ける） */
const CLIPPED_NOTE = `ことばが長すぎるため、はじめの${QUERY_MAX}文字でさがしました。`;

/** 見出しと読み上げに引くことばは、はじめの QUOTE_MAX 文字まで（さがしたことばの全部は、さがす箱にだけ残す） */
const quoted = (q: Query): Query => ({ ...q, text: quoteText(q.text) });

/** 「ことばを減らす」の札に見せる長さ。札は折り返さないので、320px の幅に入る長さまで（行き先は、そのことばの全部でさがす） */
const WORD_CHIP_MAX = 16;

/** 「もっと見る」を押していないとき */
const NO_MORE: MoreRows = {};

/** いまの履歴の項目に書いた、広げた行数（その項目が位置も覚えているときだけ。読めない環境では null） */
const readMoreMark = (key: string): MoreRows | null => arrivalMore(currentEntry(), key);

/** アドレスの条件の名前（「もっと見る」の行数を数える条件） */
const keyOfArg = (a: SearchArg): string => moreKeyOf(tidyText(a.q), a.kind, !!a.noise);

export function SearchView() {
  const { store, model } = useApp();
  const st = useUi();
  const today = st.today;
  const arg = useMemo(() => parseSearchArg(st.arg), [st.arg]);

  /* ---------- データ：すぐにさがせる4種類と、さがす気になったときに読む3種類 ---------- */
  const [text, setText] = useState(arg.q);
  // 大きなデータ（事業の一覧・支出先・国のデータの目録。あわせて数MB）は、アドレスにことばがある・箱に1字でも打った・
  // 「ためしに」の例を押した（例は、ことばをアドレスに書くリンク）ときに読みはじめる。画面を開いただけや、箱にフォーカスが
  // あるだけ（開くと箱にフォーカスを置く）では読まない。一度読みはじめたら、箱を空にしても続ける
  const [asked, setAsked] = useState(false);
  const wants = asked || text !== '' || arg.q !== '';
  if (wants && !asked) setAsked(true);
  const index = useLazy(loadRsIndex, '', wants);
  const payees = useLazy(loadRsPayees, '', wants);
  const catalog = useLazy(loadCatalog, '', wants);
  // 読みはじめる前の、最初の画面の件数：収集の記録（runs/datasets.json。小さなファイル）の手元の件数
  const run = useLazy(loadDatasetsRun, 'runs/datasets', !wants);
  const held = wants ? null : heldTiles(run);
  const small = useMemo(() => modelCorpora(model, today), [model, today]);
  const indexFile = index.status === 'ready' ? index.value : null;
  const payeesFile = payees.status === 'ready' ? payees.value : null;
  const catalogFile = catalog.status === 'ready' ? catalog.value : null;
  // 大きなデータは、ファイルごとに1回だけそろえる（corpora.ts が覚えておく）
  const corpora = useMemo<Corpora>(
    () => ({
      ...small,
      ...(indexFile ? { projects: projectsCorpus(indexFile) } : {}),
      ...(payeesFile ? { payees: payeesCorpus(payeesFile) } : {}),
      ...(catalogFile ? { datasets: datasetsCorpus(catalogFile) } : {})
    }),
    [small, indexFile, payeesFile, catalogFile]
  );
  // 追える案件と、制度と補助金のうちの受付中の補助金は、起動のあとに届くファイル（data/load.ts）。届くまで・読めなかったときは、
  // 0件とも「見つからない」とも言わず、読み込み中・読み込めなかったと言う（届けば、model が変わって中身が入る）
  const states: KindStates = {
    ...ALL_READY,
    matters: lateState(fileUnsure(model.data, 'matters')),
    projects: held ? held.projects.state : stateOf(index),
    payees: held ? held.payees.state : stateOf(payees),
    datasets: held ? held.datasets.state : stateOf(catalog)
  };
  const grants: PartState = latePart(fileUnsure(model.data, 'jgrants'));
  const lazies: Partial<Record<SearchKind, Lazy<unknown>>> = { projects: index, payees, datasets: catalog };
  /** 起動のあとに届くファイルの種類：読み込めなかったときは、そのファイルだけを読み直す（store.retryFile） */
  const late: Partial<Record<SearchKind, OptionalKey>> = { matters: 'matters', programs: 'jgrants' };

  /* ---------- ことばとアドレス（箱のことば text は、上のデータの所で持つ） ---------- */
  /** アドレスに書いた（または、アドレスから読んだ）ことば */
  const written = useRef(arg.q);
  /**
   * この画面が最後にアドレスに書いた（または、最後に見た）「そのさき」。ちがうアドレスになったら、外から来た（戻る・進む・リンク）。
   * 外から来たアドレスも、描いたあとでここに覚える。覚えないと、戻ってから進んだとき、前に自分が書いたアドレスを
   * 「自分が書いた」と取りちがえて、履歴の項目の行数（もっと見る）を読まずに、最初の行数で上書きしてしまう
   */
  const ownArg = useRef(st.arg);
  useEffect(() => {
    ownArg.current = st.arg;
  }, [st.arg]);
  /**
   * いまの履歴の1つが、残しておく区切りか（送ったことば、リンクで来たことば、何も打っていない最初の画面）。
   * 区切りから打ちはじめると、それを残すために履歴を1つ積む。そのあとの打ち足しは、積んだ1つを書きかえる
   */
  const committed = useRef(true);
  const latest = useRef<SearchArg>(arg);
  latest.current = arg;

  // 戻る・進む・リンクでアドレスが変わったら、箱のことばもそれに合わせる
  useEffect(() => {
    if (arg.q === written.current) return;
    written.current = arg.q;
    committed.current = true;
    setText(arg.q);
  }, [arg.q]);

  // ことばが空なのに絞り込みなどが付いたアドレス（#search/q=&k=projects）は、何も付かない形に書きかえる
  useEffect(() => {
    if (arg.q || !st.arg) return;
    ownArg.current = '';
    store.setArg('');
  }, [arg.q, st.arg, store]);

  /**
   * ことばをアドレスに書く。いまの履歴が区切りのことばを持っているときは、それを残すために履歴を1つ積み、
   * そうでなければ（打っている途中のことばなら）書きかえる。送ったとき（submit）は、そのことばを区切りにする
   */
  const write = (q: string, submit: boolean): void => {
    if (q !== written.current) {
      const next = searchArg({ ...latest.current, q });
      written.current = q;
      ownArg.current = next;
      if (committed.current) store.go('search', { arg: next });
      else store.setArg(next);
      committed.current = false;
    }
    if (submit) committed.current = true;
  };

  // 打つのをやめて少したったら、アドレスを書きかえる（読み込み直し・共有に使えるように）
  useEffect(() => {
    const q = tidyText(text);
    if (q === written.current) return;
    const t = window.setTimeout(() => write(q, false), WRITE_DELAY);
    return () => window.clearTimeout(t);
    // write は毎回作り直すが、中で使う値は ref から読むので、text だけを見ればよい
  }, [text]);

  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    write(tidyText(text), true);
    // 指で操作する画面では、キーボードを閉じて結果を見せる
    if (window.matchMedia('(pointer: coarse)').matches) (document.activeElement as HTMLElement | null)?.blur();
  };

  /** 種類の絞り込み（履歴を積む） */
  const setKind = (kind: SearchKind | null): void => {
    const q = tidyText(text);
    written.current = q;
    committed.current = true;
    ownArg.current = searchArg({ ...latest.current, q, kind });
    store.go('search', { arg: ownArg.current });
  };

  /** 定例の発表（人事・入札・会見など）を出すか（履歴は積まない） */
  const setNoise = (noise: boolean): void => {
    const q = tidyText(text);
    written.current = q;
    ownArg.current = searchArg({ ...latest.current, q, noise });
    store.setArg(ownArg.current);
  };

  /* ---------- もう一度読み込む：押したボタンは消えるので、フォーカスをその種類の見出しへ移す ---------- */
  const [refocus, setRefocus] = useState<SearchKind | null>(null);
  const retry = (kind: SearchKind): (() => void) | null => {
    const key = late[kind];
    const again = key ? (fileUnsure(model.data, key) === 'failed' ? () => store.retryFile(key) : null) : retryOf(lazies[kind]);
    if (!again) return null;
    return () => {
      setRefocus(kind);
      again();
    };
  };
  const refocusState = refocus ? states[refocus] : null;
  useEffect(() => {
    if (!refocus || !refocusState) return;
    const frame = requestAnimationFrame(() => {
      // 結果の見出し → 最初の画面のタイル → 状態ごとのまとまりの見出し → 見つからなかったときの見出し の順にさがす
      const ids = [`sx-g-${refocus}`, `sx-t-${refocus}`, `sx-w-${refocusState}`, 'sx-nh'];
      const el = ids.map(id => document.getElementById(id)).find((x): x is HTMLElement => !!x);
      el?.focus();
      if (refocusState !== 'loading') setRefocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [refocus, refocusState]);

  /* ---------- さがす ---------- */
  // 打つたびに全部をさがしても数ミリ秒だが、念のため入力を先に反映する（さがすのは、そのあと）
  const query = useDeferredValue(text);
  // 「もっと見る」で広げた行数（打っていることばの条件ごと。lib/search/more.ts）。
  // 外から来たとき（戻る・進む・リンク・最初）は、履歴の項目に書いた行数で描く（離れたときのスクロール位置に届くように）。
  // 打って条件が変わったら、最初の行数から（打ち戻しても、前に広げた行数は使わない）
  const typedKey = moreKeyOf(tidyText(text), arg.kind, !!arg.noise);
  const [more, setMore] = useState<MoreMark>(() => ({ key: typedKey, rows: readMoreMark(typedKey) ?? NO_MORE }));
  const [seenArg, setSeenArg] = useState(st.arg);
  let shownMore = more;
  if (seenArg !== st.arg) {
    setSeenArg(st.arg);
    if (st.arg !== ownArg.current) {
      // 外から来た：ことばも、この描画からアドレスのものにする（行数を、そのことばの条件で読むため）
      if (text !== arg.q) setText(arg.q);
      const key = keyOfArg(arg);
      shownMore = { key, rows: readMoreMark(key) ?? NO_MORE };
      setMore(shownMore);
    }
  }
  if (shownMore === more && more.key !== typedKey) {
    shownMore = { key: typedKey, rows: NO_MORE };
    setMore(shownMore);
  }
  const moreKey = shownMore.key;
  const rows = shownMore.rows;
  // 履歴の項目には、そのアドレスの条件で、いま広げている行数を書く（打っている途中で、アドレスがまだ前の条件のときは書かない）
  const addrKey = keyOfArg(arg);
  useEffect(() => {
    if (moreKey !== addrKey || !moreMarkStale(currentEntry(), addrKey, rows)) return;
    updateEntry(state => withMoreMark(state, { key: addrKey, rows }));
  }, [moreKey, addrKey, rows]);
  const limits = useMemo(() => {
    const out: Partial<Record<SearchKind, number>> = {};
    for (const k of SEARCH_KINDS) out[k] = rows[k] ?? firstRows(arg.kind === k);
    return out;
  }, [rows, arg.kind]);
  const results = useMemo<SearchResults | null>(
    () => (tidyText(query) ? searchAll(corpora, query, { limits, noise: arg.noise }) : null),
    [corpora, query, limits, arg.noise]
  );
  const counts = tallies(results, states, grants);
  const hidden = arg.noise ? 0 : hiddenOf(results);
  // 押したら、打ったことばをすぐアドレスに書き（行数を、そのことばの履歴の項目に書くため）、足した行の最初へフォーカスを移す
  const added = useRef<{ kind: SearchKind; from: number; byKey: boolean } | null>(null);
  const showMore = (kind: SearchKind, shown: number, total: number, e: MouseEvent<HTMLButtonElement>): void => {
    write(tidyText(text), false);
    added.current = { kind, from: shown, byKey: e.detail === 0 };
    setMore({ key: moreKey, rows: { ...rows, [kind]: nextRows(shown, total) } });
  };
  useLayoutEffect(() => {
    const a = added.current;
    const now = a ? (results?.kinds[a.kind]?.hits.length ?? 0) : 0;
    if (!a || now <= a.from) return;
    added.current = null;
    const list = document.getElementById(`sx-g-${a.kind}`)?.closest('section')?.querySelectorAll('.sx-rows > li');
    focusAdded(list?.[a.from], now - a.from, a.byKey);
  }, [results]);

  /* ---------- 読み上げ：打ち終わってから、件数を知らせる ---------- */
  const [said, setSaid] = useState('');
  const message = results ? announce(quoted(results.query), counts, arg.kind, hidden) + (results.query.clipped ? CLIPPED_NOTE : '') : '';
  useEffect(() => {
    const t = window.setTimeout(() => setSaid(message), SAY_DELAY);
    return () => window.clearTimeout(t);
  }, [message]);

  const hasQuery = !!results && results.query.terms.length > 0;

  return (
    <section className="view sx" id="v-search" data-view="search">
      <header className="vh sx-vh">
        <p className="eyebrow">国の情報を7種類、まとめて</p>
        <h1 className="vt">さがす</h1>
      </header>

      <form className="sx-form" role="search" onSubmit={onSubmit}>
        <label className="sr" htmlFor="sxQ">
          さがすことば
        </label>
        <div className="sx-box">
          <Ic name="search" />
          <input
            className="sx-inp"
            id="sxQ"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            placeholder="ことば、法人番号、事業ID"
            // ことばが空で来たときだけ、箱にすぐ打てるようにする
            autoFocus={!arg.q}
            value={text}
            onChange={e => setText(e.target.value)}
          />
          <button className="btn btn-solid sx-go" type="submit">
            さがす
          </button>
        </div>
      </form>

      <p className="sr" role="status" aria-live="polite">
        {hasQuery ? said : ''}
      </p>

      {hasQuery && results?.query.clipped && <p className="sx-note" id="sx-clip">{CLIPPED_NOTE}</p>}

      {hasQuery && results ? (
        <Results results={results} counts={counts} hidden={hidden} states={states} grants={grants} retry={retry} arg={arg} today={today} files={{ index: indexFile, catalog: catalogFile }} onKind={setKind} onNoise={setNoise} onMore={showMore} />
      ) : (
        <Landing corpora={corpora} states={states} grants={grants} retry={retry} today={today} files={{ index: indexFile, payees: payeesFile, catalog: catalogFile }} held={held} />
      )}
    </section>
  );
}

/* ---------- 何も打っていないとき ---------- */

/** 大きなデータを読む前の出典（名前・URL は、それぞれのデータの source と同じ：lib/about.ts の DATA_CREDITS） */
const RS_CREDIT = DATA_CREDITS.find(c => c.url === 'https://rssystem.go.jp') ?? null;
const CATALOG_CREDIT = DATA_CREDITS.find(c => c.url === 'https://data.e-gov.go.jp') ?? null;
function SrcOr({ credit, text }: { credit: { name: string; url: string } | null; text: string }) {
  return credit && isHttps(credit.url) ? <SrcLink link={{ name: credit.name, url: credit.url }} /> : <span>{text}</span>;
}

/** まとめてさがせるもの：種類ごとの件数（大きなデータの件数は、読み込めたところで出る）と、ことばの例 */
function Landing(props: {
  corpora: Corpora;
  states: KindStates;
  grants: PartState;
  retry: (kind: SearchKind) => (() => void) | null;
  today: string;
  files: { index: RsIndexFile | null; payees: RsPayeesFile | null; catalog: CatalogFile | null };
  /** 大きなデータを読みはじめる前の件数（読みはじめたら null） */
  held: HeldTiles | null;
}) {
  const { model } = useApp();
  const { corpora, states, grants, files, retry, today, held } = props;
  // ことばの例：すぐにさがせる4種類のうち、3種類以上に当たる予算の項目の名前（データが変われば例も変わる）
  const examples = useMemo(() => {
    const small = (['updates', 'matters', 'programs', 'budget'] as const).map(k => corpora[k]).filter((c): c is NonNullable<typeof c> => !!c);
    return exampleWords(small, candidateWords(model.budget), 6, 3);
  }, [corpora.updates, corpora.matters, corpora.programs, corpora.budget, model.budget]);
  // 受付中の補助金は「制度をさがす」の補助金の一覧と同じ数え方（受付の終わったものを外す）
  const openGrants = useMemo(() => filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today).length, [model.data.jgrants.items, today]);

  const count: Record<SearchKind, number | null> = {
    updates: model.visibleUpdates.length,
    matters: model.matters.length,
    // 受付中の補助金がまだ読めていなければ、制度と補助金の件数は出さない（人が確かめた制度の件数は、説明に書く）
    programs: grants ? null : (corpora.programs?.docs.length ?? null),
    budget: corpora.budget?.docs.length ?? null,
    projects: corpora.projects?.docs.length ?? held?.projects.n ?? null,
    payees: corpora.payees?.docs.length ?? held?.payees.n ?? null,
    datasets: corpora.datasets?.docs.length ?? held?.datasets.n ?? null
  };
  const what: Record<SearchKind, ReactNode> = {
    updates: '各府省・国会・Jグランツの発表',
    matters: '国会の議案と、予算などの節目',
    programs: programsWhat(model.programs.length, openGrants, count.programs ?? model.programs.length + openGrants, grants),
    budget: `${model.fy.label}の${model.fy.kind}の、財源・使いみち・内訳`,
    // シートの年度は、事業と支出先の画面の札と同じ形（「令和8年度（2026年度）のシート」：lib/dates.ts の fyFull）
    projects: files.index ? `行政事業レビューの${fyFull(files.index.sheetYear)}のシート` : '行政事業レビューの事業',
    payees: '事業のお金を受け取った法人',
    // 狭いタイルでも「e-／Gov」「ポータ／ル」と切らず、ことばの切れ目で折り返す
    datasets: (
      <>
        <span className="sx-nb">e-Gov</span>
        <wbr />
        <span className="sx-nb">データポータル</span>の目録
      </>
    )
  };
  const href: Record<SearchKind, string | null> = {
    updates: routeHref('updates'),
    matters: routeHref('watch'),
    programs: routeHref('find'),
    budget: routeHref('flow'),
    projects: states.projects === 'ready' ? listHref('projects', '') : null,
    payees: states.payees === 'ready' ? listHref('payees', '') : null,
    datasets: null
  };
  const budgetSource = model.budget.sources?.find(s => isHttps(s.url));
  const collected = model.data.run?.sources.length ?? 0;

  return (
    <div className="sx-land">
      {examples.length > 0 && (
        <div className="sx-ex">
          <p className="sx-ex-l" id="sx-ex-l">
            ためしに
          </p>
          <ul className="chips" aria-labelledby="sx-ex-l">
            {examples.map(e => (
              <li key={e.word}>
                <a className="chip" href={routeHref('search', plainSearchArg(e.word))}>
                  {e.word}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <section aria-labelledby="sx-what">
        {/* 見出しの名前は題だけ（「いまの件数」は、見出しの横に小さく。事業と支出先の節の見出しと同じ SecHead） */}
        <SecHead id="sx-what" title="ここでまとめてさがせるもの" note="いまの件数" />
        <ul className="sx-kinds">
          {SEARCH_KINDS.map(k => (
            <li key={k}>
              <KindTile kind={k} n={count[k]} state={states[k]} what={what[k]} href={href[k]} retry={retry(k)} />
            </li>
          ))}
        </ul>
        {/* どの種類も、どこから来たかを言う（公式のページは新しいタブで。各府省などの一覧は、このサイトについての画面に） */}
        <dl className="sx-srcs" aria-label="出典">
          <dt>出典</dt>
          <dd>
            <span className="sx-sk">予算の項目</span>
            {budgetSource ? <SrcLink link={{ name: '財務省', url: budgetSource.url }} /> : <span>財務省</span>}
          </dd>
          <dd>
            <span className="sx-sk">事業・支出先</span>
            {files.index ? <SrcLink link={{ name: files.index.source.name || '行政事業レビュー', url: files.index.source.url }} /> : <SrcOr credit={RS_CREDIT} text="行政事業レビュー" />}
          </dd>
          <dd>
            <span className="sx-sk">国のデータ・資料</span>
            {files.catalog ? <SrcLink link={{ name: files.catalog.source.name || 'e-Govデータポータル', url: files.catalog.source.url }} /> : <SrcOr credit={CATALOG_CREDIT} text="e-Govデータポータル" />}
          </dd>
          <dd>
            <span className="sx-sk">政策の動き・追える案件・補助金</span>
            <a className="srcl" href={routeHref('about', 'about-sources')}>
              {collected ? `各府省・国会・Jグランツなど ${num(collected)}か所の一覧` : '各府省・国会・Jグランツなど（一覧）'}
            </a>
          </dd>
          <dd>
            <span className="sx-sk">制度</span>
            <span>各府省などの公式ページ（「制度をさがす」で1件ずつ開けます）</span>
          </dd>
        </dl>
      </section>
    </div>
  );
}

/** 「もう一度読み込む」は、読み込めなかったときに出す（置かれていないファイルも、見に来た人には同じ「読み込めませんでした」：data/load.ts） */
const retryOf = (lazy: Lazy<unknown> | undefined): (() => void) | null => (lazy && lazy.status === 'error' ? lazy.retry : null);

/**
 * 種類の1つ分のタイル（何も打っていないとき）。id は「もう一度読み込む」のあとにフォーカスを戻す先。
 * さがせるが件数がまだ決まらない（制度と補助金で、受付中の補助金がまだ読めていない）ときは、件数の所を「—」にし、わけは説明に書く。
 * 「もう一度読み込む」があるときは、タイルをリンクにしない（ボタンをリンクの中に置かない）
 */
function KindTile(props: { kind: SearchKind; n: number | null; state: SourceState; what: ReactNode; href: string | null; retry: (() => void) | null }) {
  const { kind, n, state, what, href, retry } = props;
  const id = `sx-t-${kind}`;
  const body = (
    <>
      <span className="sx-kt">
        <Ic name={KIND_ICON[kind]} />
        {KIND_NAMES[kind]}
      </span>
      {state === 'ready' && n != null ? (
        <b className="sx-kn">
          {num(n)}
          <small>件</small>
        </b>
      ) : state === 'ready' ? (
        <b className="sx-kn sx-kn-part" aria-hidden="true">
          —
        </b>
      ) : (
        <span className={`sx-kn sx-kn-${state}`}>{stateWord(state)}</span>
      )}
      <span className="sx-kw">{what}</span>
    </>
  );
  if (href && state === 'ready' && !retry) {
    return (
      <a className="panel sx-tile" id={id} href={href}>
        {body}
      </a>
    );
  }
  return (
    <div className={`panel sx-tile is-${state}`} id={id} tabIndex={-1}>
      {body}
      {retry && (
        <button className="btn btn-ghost sx-retry" type="button" onClick={retry}>
          {LOAD_FAILED.retry}
        </button>
      )}
    </div>
  );
}

/** 読めていない種類の言い方（読めなかったときは、どの画面とも同じ文：LOAD_FAILED。置かれていないファイルも同じ） */
function stateWord(state: SourceState): string {
  if (state === 'loading') return '読み込み中…';
  if (state === 'absent' || state === 'failed') return LOAD_FAILED.word;
  return '';
}

/* ---------- 結果 ---------- */

interface ResultsProps {
  results: SearchResults;
  counts: KindTally[];
  /** 出していない定例の発表の件数（出しているときは 0） */
  hidden: number;
  states: KindStates;
  /** 受付中の補助金（制度と補助金の一部）の状態 */
  grants: PartState;
  retry: (kind: SearchKind) => (() => void) | null;
  arg: SearchArg;
  today: string;
  files: { index: RsIndexFile | null; catalog: CatalogFile | null };
  onKind: (kind: SearchKind | null) => void;
  onNoise: (noise: boolean) => void;
  onMore: (kind: SearchKind, shown: number, total: number, e: MouseEvent<HTMLButtonElement>) => void;
}

function Results(props: ResultsProps) {
  const { results, counts, hidden, states, grants, arg, onKind } = props;
  const plan = groupPlan(results, states, arg.kind, grants);
  const total = totalOf(counts);
  // 読み込み中・読み込めなかった種類（一部だけのものも）があれば、件数はまだ言い切れない（「+」を付ける）
  const waiting = unsureOf(counts);
  // 当たったのが出していない定例の発表だけなら、「見つからなかった」とは言わず、政策の動きのまとまりで「出す」を押せるようにする
  const nothing = total === 0 && hidden === 0 && !arg.kind;

  return (
    <div className="sx-res">
      <div className="chips sx-chips" role="group" aria-label="種類で絞る">
        <button className="chip sx-chip" type="button" aria-pressed={!arg.kind} onClick={() => onKind(null)}>
          すべて
          <span className="sx-cn">
            {num(total)}
            {waiting && <span aria-hidden="true">+</span>}
          </span>
        </button>
        {counts.map(t => (
          <button
            key={t.kind}
            className={`chip sx-chip${t.total === 0 && !t.part ? ' is-zero' : ''}${t.state !== 'ready' ? ' is-' + t.state : ''}${t.part ? ' is-part-' + t.part : ''}`}
            type="button"
            aria-pressed={arg.kind === t.kind}
            onClick={() => onKind(arg.kind === t.kind ? null : t.kind)}
          >
            {KIND_NAMES[t.kind]}
            {t.total != null ? (
              <span className="sx-cn">
                {num(t.total)}
                {/* 受付中の補助金をまださがせていない：数は人が確かめた制度だけ。「+」を付け、わけは読み上げで言う */}
                {t.part && (
                  <>
                    <span aria-hidden="true">+</span>
                    <span className="sr">{`（${PART_NAME}は${t.part === 'loading' ? '読み込み中' : '読み込めませんでした'}）`}</span>
                  </>
                )}
              </span>
            ) : (
              <span className="sx-cn sx-cn-wait">
                <span aria-hidden="true">{t.state === 'loading' ? '…' : '—'}</span>
                <span className="sr">{stateWord(t.state)}</span>
              </span>
            )}
          </button>
        ))}
      </div>

      {nothing ? (
        <NoHits {...props} />
      ) : (
        <div className="sx-groups">
          {plan.map(g => (g.state === 'ready' ? <Group key={g.kind} kind={g.kind} r={results.kinds[g.kind]} {...props} /> : null))}
          {waitBlocks(plan).map(b => (
            <WaitGroup key={b.state} block={b} retry={props.retry} />
          ))}
        </div>
      )}
    </div>
  );
}

/** 出典の行に、そのまま並べる数（それより多いときは、残りをたたむ。行の多い画面で、出典の行が本文より長くならないように） */
const SOURCES_SHOWN = 3;

/** 1つの種類のまとまり */
function Group(props: ResultsProps & { kind: SearchKind; r: KindResult | undefined }) {
  const { kind, r, results, today, arg, files, onMore, onNoise, onKind } = props;
  const { model } = useApp();
  const terms = results.query.terms;
  const id = `sx-g-${kind}`;
  // 制度と補助金で、受付中の補助金をまださがせていないとき：その1行（「もう一度読み込む」は、そのファイルだけを読み直す）
  const part = kind === 'programs' && props.grants;
  const partNote = part ? <FileNote keys={['jgrants']} className="sx-part" /> : null;
  if (!r) return null;
  const onlyHidden = r.total === 0 && r.hidden > 0 && !arg.noise;
  const hiddenNote =
    kind === 'updates' && (r.hidden > 0 || arg.noise) ? (
      <p className="sx-note">
        {arg.noise
          ? '人事・入札・会見などの定例の発表も出しています。'
          : onlyHidden
            ? `当たったのは、${NOISE_NAME} ${num(r.hidden)}件だけです。いまは出していません。`
            : `人事・入札・会見などの定例の発表 ${num(r.hidden)}件は出していません。`}
        <button className="qbtn" type="button" onClick={() => onNoise(!arg.noise)}>
          {arg.noise ? '定例の発表を外す' : '定例の発表も出す'}
        </button>
      </p>
    ) : null;

  if (r.total === 0) {
    return (
      <section className="sx-g" aria-labelledby={id}>
        <GroupHead id={id} kind={kind} total={0} part={part || null} />
        {!onlyHidden && (
          <p className="sx-none">
            {`「${quoteText(results.query.text)}」は、${part ? PART_DONE : KIND_NAMES[kind]}には見つかりませんでした。`}
            {arg.kind && (
              <button className="qbtn" type="button" onClick={() => onKind(null)}>
                すべての種類で見る
              </button>
            )}
          </p>
        )}
        {partNote}
        {hiddenNote}
      </section>
    );
  }

  const shown = r.hits.length;
  // 棒は、画面に出ている行の中のいちばん大きい金額にそろえる（「もっと見る」で行がふえれば、また求める）
  const maxYen = rowsMaxYen(r.hits);
  return (
    <section className="sx-g" aria-labelledby={id}>
      <GroupHead id={id} kind={kind} total={r.total} part={part || null} />
      {partNote}
      <ol className="sx-rows">
        {r.hits.map(h => (
          <li key={`${h.kind}:${h.id}`}>
            <Row hit={h} terms={terms} today={today} maxYen={maxYen} />
          </li>
        ))}
      </ol>
      <div className="sx-gf">
        {shown < r.total && (
          <button className="btn btn-ghost sx-more" type="button" onClick={e => onMore(kind, shown, r.total, e)}>
            もっと見る
            <small>{`あと${num(r.total - shown)}件`}</small>
          </button>
        )}
        {(kind === 'projects' || kind === 'payees') && (
          <a className="lnk sx-list" href={listHref(kind, results.query.text)}>
            {kind === 'projects' ? '事業の一覧で、同じことばで見る' : '支出先の一覧で、同じことばで見る'}
          </a>
        )}
      </div>
      {hiddenNote}
      <GroupNote kind={kind} model={model} files={files} sources={groupSources(r.hits)} />
    </section>
  );
}

/**
 * まとまりの見出し。part（制度と補助金で、受付中の補助金をまださがせていない）のときは、上の丸いボタンと同じく、
 * 数に「+」を付け、わけは読み上げで言う（人が確かめた制度だけの数を、制度と補助金のすべてとしては言わない）
 */
function GroupHead({ id, kind, total, part }: { id: string; kind: SearchKind; total: number; part: PartState }) {
  return (
    <h2 className="sx-gh" id={id} tabIndex={-1}>
      <Ic name={KIND_ICON[kind]} />
      {KIND_NAMES[kind]}
      <span className="w-cnt">
        {num(total)}
        {part && (
          <>
            <span aria-hidden="true">+</span>
            <span className="sr">{`（${PART_NAME}は${part === 'loading' ? '読み込み中' : '読み込めませんでした'}）`}</span>
          </>
        )}
        件
      </span>
    </h2>
  );
}

/** まとまりの下の、ひとこと（データの範囲・数え方）と出典。1行を超える分はたたむ */
function GroupNote(props: {
  kind: SearchKind;
  model: ReturnType<typeof useApp>['model'];
  files: { index: RsIndexFile | null; catalog: CatalogFile | null };
  /** 行に出ているもののもとにした公式のページ（予算の項目・政策の動き・追える案件・制度と補助金） */
  sources: { name: string; url: string }[];
}) {
  const { kind, model, files, sources } = props;
  let note: ReactNode = null;
  let more: ReactNode = null;
  let links: { name: string; url: string }[] = sources;
  if (kind === 'budget') {
    note = `${model.fy.label}の${model.fy.kind}の金額です。`;
  } else if (kind === 'programs') {
    note = 'Jグランツの補助金は、締切を過ぎたものを外しています。';
    more = '人が確かめた制度と同じ補助金は、1行にまとめています（Jグランツでの名前でも見つかります）。';
  } else if (kind === 'projects' && files.index) {
    note = '金額は、今年度の当初予算（一般会計と特別会計の合計）です。';
    more =
      '当初予算の無い事業（補正予算などで手当てされる事業など）は「当初予算なし」と出します。予算の項目（財務省の資料。一般会計だけ）とは数え方がちがい、事業の金額を足しても、予算の項目の金額と一致するとは限りません。';
    links = [{ name: files.index.source.name || '行政事業レビュー', url: files.index.source.url }];
  } else if (kind === 'payees' && files.index) {
    note = '支出額は、レビューシートに書かれた額の合計です。';
    more = '事業の中で支出が何段階にもなるとき、同じお金を二重に数えていることがあります。「支出の記載」は、シートの支出先の表に出てくる回数です。';
    links = [{ name: files.index.source.name || '行政事業レビュー', url: files.index.source.url }];
  } else if (kind === 'datasets' && files.catalog) {
    note = '目録の題・機関・形式からさがします。中身は、開いた先のページで見られます。';
    links = [{ name: files.catalog.source.name || 'e-Govデータポータル', url: files.catalog.source.url }];
  }
  if (!note && !links.length) return null;
  const first = links.slice(0, SOURCES_SHOWN);
  const rest = links.slice(SOURCES_SHOWN);
  return (
    <div className="sx-gn">
      {more ? (
        <details className="sx-cav">
          <summary>{note}</summary>
          <p>{more}</p>
        </details>
      ) : (
        note && <p className="cap">{note}</p>
      )}
      {links.length > 0 && (
        <p className="srcs">
          出典
          {first.map(l => (
            <SrcLink key={l.url} link={l} />
          ))}
        </p>
      )}
      {rest.length > 0 && (
        <details className="sx-cav sx-more-src">
          <summary>{`ほかの出典 ${num(rest.length)}件`}</summary>
          <p className="srcs">
            {rest.map(l => (
              <SrcLink key={l.url} link={l} />
            ))}
          </p>
        </details>
      )}
    </div>
  );
}

/**
 * まだ読めていない大きなデータ（読み込み中・読み込めなかった）。同じ状態の種類は1つにまとめる。
 * 見出しの id（sx-w-状態）は、「もう一度読み込む」のあとにフォーカスを置く先
 */
function WaitGroup({ block, retry }: { block: WaitBlock; retry: (kind: SearchKind) => (() => void) | null }) {
  const { state, kinds } = block;
  const big = kinds.filter(k => BIG_KINDS.includes(k));
  const id = `sx-w-${state}`;
  const many = kinds.length > 1;
  return (
    <section className={`sx-g sx-wait is-${state}`} aria-labelledby={id}>
      <h2 className="sx-gh" id={id} tabIndex={-1}>
        {kinds.map(k => (
          <span key={k} className="sx-wk">
            <Ic name={KIND_ICON[k]} />
            {KIND_NAMES[k]}
          </span>
        ))}
      </h2>
      <p className="sx-none">
        {state === 'loading' && '読み込み中です。読み終わると、ここに結果が出ます。'}
        {(state === 'absent' || state === 'failed') && `${LOAD_FAILED.head(many ? 'これらのデータ' : 'このデータ')}。ほかの種類だけをさがしました。`}
        {(state === 'absent' || state === 'failed') &&
          kinds.map(k => {
            const again = retry(k);
            return again ? (
              <button key={k} className="btn btn-ghost sx-retry" type="button" onClick={again}>
                {many ? `${KIND_NAMES[k]}を${LOAD_FAILED.retry}` : LOAD_FAILED.retry}
              </button>
            ) : null;
          })}
      </p>
      {/* 待つのが長くなったら、止まったのではなく大きいデータを待っていると言う（事業・支出先の画面と同じ文。大きいデータの種類だけを言う） */}
      {state === 'loading' && big.length > 0 && <LongWaitNote text={bigDataWait(big.map(k => KIND_NAMES[k]).join('・'))} />}
    </section>
  );
}

/** 1件の行。行ぜんたいが1つのリンク */
function Row({ hit, terms, today, maxYen }: { hit: SearchHit; terms: readonly string[]; today: string; maxYen: number }) {
  const date = rowDate(hit, today);
  // 政策の動きの公募・意見募集は、きょうの状態の札（CallChip）と締切の日付の1行（締切を過ぎたら「…で締め切られました」）
  const context = hitContext(hit, today);
  const call = hitCall(hit, today);
  // 予算の項目は、お金の流れと同じ文字（rowAmount）
  const yen = rowAmount(hit);
  const pct = barPercent(hit.yen, maxYen);
  const ext = hit.external ? { target: '_blank', rel: 'noopener' } : {};
  return (
    <a className={yen || hit.noYen ? 'sx-row' : 'sx-row sx-dated'} href={hit.href} {...ext}>
      <span className="sx-main">
        <span className="sx-t">
          <Marked text={hit.title} terms={terms} />
          {hit.ai && <AiTag />}
          {hit.external && (
            <>
              <Ic name="ext" />
              <span className="sr">（新しいタブで開きます）</span>
            </>
          )}
        </span>
        {(hit.badge || context || hit.stage) && (
          <span className="sx-c">
            {hit.badge && <Badge badge={hit.badge} />}
            {/* 段階の印（政策の動きの行・ウォッチと同じ形とことば。公募・意見募集は、きょうの状態の札） */}
            {hit.stage && <StageMark st={hit.stage} call={call} />}
            {/* 日付・短いかっこ書き・残りの日数は、狭い画面でも途中で折らない（「12月 / 4日」と分けない） */}
            {context && (
              <span>
                <KeepDates text={context} />
              </span>
            )}
          </span>
        )}
        {hit.excerpt && (
          <span className="sx-x">
            <Marked text={hit.excerpt} terms={terms} />
          </span>
        )}
      </span>
      {(yen || hit.noYen || date) && (
        <span className="sx-v">
          {yen && (
            <>
              <b className="sx-yen">
                {yen.num}
                <small>{yen.unit}</small>
              </b>
              <span className="sx-bar" aria-hidden="true">
                <i style={{ width: `${pct}%` }} />
              </span>
            </>
          )}
          {!yen && hit.noYen && <span className="sx-noyen">{hit.noYen}</span>}
          {date && (
            <time className={date.wraps ? 'sx-date sx-wrap' : 'sx-date'} dateTime={hit.date}>
              {date.label && <small>{date.label}</small>}
              <span aria-hidden="true">{date.wraps ? <KeepDates text={date.text} /> : date.text}</span>
              <span className="sr">{date.long}</span>
            </time>
          )}
        </span>
      )}
    </a>
  );
}

function Badge({ badge }: { badge: NonNullable<SearchHit['badge']> }) {
  if (badge.tone) return <span className={`st ${badge.tone} sx-st`}>{badge.text}</span>;
  return (
    <span className="sx-b">
      {badge.icon && <Ic name={badge.icon} />}
      {badge.text}
    </span>
  );
}

/** さがしたことばに当たった所に印（<mark>）を付ける */
function Marked({ text, terms }: { text: string; terms: readonly string[] }) {
  const parts = markTerms(text, terms);
  return (
    <>
      {parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/* ---------- 見つからなかったとき ---------- */

function NoHits(props: ResultsProps) {
  const { results, states, grants } = props;
  const q = results.query;
  const help = noHitHelp(q, states, grants);
  const searched = SEARCH_KINDS.filter(k => states[k] === 'ready');
  // 受付中の補助金をまださがせていなければ、制度と補助金は「人が確かめた制度だけ」をさがした
  const searchedNames = searched.map(k => (k === 'programs' && help.part ? `${KIND_NAMES[k]}（${PART_DONE}だけ）` : KIND_NAMES[k]));
  const loadingNames = [...help.loading.map(k => KIND_NAMES[k]), ...(help.part === 'loading' ? [PART_NAME] : [])];
  const partAgain = help.part === 'failed' ? props.retry('programs') : null;
  return (
    <div className="sx-nohit panel">
      <h2 className="sx-nh" id="sx-nh" tabIndex={-1}>
        {noHitHead(quoted(q), help, states)}
      </h2>
      <p className="sx-nw">
        <span className="sx-nl">さがしたもの</span>
        {`${searchedNames.join('、')}（${searched.length}種類）`}
      </p>
      <ul className="sx-next">
        {help.words.length > 0 && (
          <li>
            <span className="sx-nl">ことばを減らす</span>
            <span className="chips">
              {help.words.map(w => (
                <a key={w} className="chip" href={routeHref('search', plainSearchArg(w))}>
                  {quoteText(w, WORD_CHIP_MAX)}
                </a>
              ))}
            </span>
          </li>
        )}
        <li>
          <span className="sx-nl">書き方を変える</span>
          ひらがなとカタカナ、全角と半角は区別しません。漢字とかなは区別します（「子ども」と「子供」は別のことば）。
        </li>
        {(help.skipped.length > 0 || help.part === 'failed') && (
          <li>
            <span className="sx-nl">さがせなかった種類</span>
            {help.part === 'failed' && (
              <span className="sx-skip">
                {`${PART_NAME}（${LOAD_FAILED.word}）`}
                {partAgain && (
                  <button className="qbtn" type="button" onClick={partAgain}>
                    {LOAD_FAILED.retry}
                  </button>
                )}
              </span>
            )}
            {help.skipped.map(k => (
              <span key={k} className="sx-skip">
                {`${KIND_NAMES[k]}（${stateWord(states[k])}）`}
                {props.retry(k) && (
                  <button className="qbtn" type="button" onClick={props.retry(k)!}>
                    {LOAD_FAILED.retry}
                  </button>
                )}
              </span>
            ))}
          </li>
        )}
        {loadingNames.length > 0 && (
          <li>
            <span className="sx-nl">読み込み中</span>
            {`${loadingNames.join('、')}は、読み終わると、ここに結果が出ます。`}
          </li>
        )}
      </ul>
      {/* 0件のときは、どの画面とも同じく、条件（ここでは、さがすことば）をはずす道を出す（components/States.tsx の NoResults と同じボタン） */}
      <a className="btn btn-ghost nr-clear sx-clear" href={routeHref('search')}>
        ことばを消す
      </a>
    </div>
  );
}
