/**
 * 画面全体の組み立て。
 * データ（data/*.json）を読み込み、読めたら状態（store）と会話（chat）を作って、いまの画面を出す。
 * 画面の切り替えは、デザインのファイル（design/yukue-sample/index.html）と同じく URL の # で行う（#home、#flow、#updates、#find、#watch、#me、#apply、#connect、#about）。
 * 1件を指す画面や、条件つきの一覧は「#画面/そのさき」の形（#project/001234、#search/ことば など。state/route.ts）。
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ChatController } from './chat/controller.ts';
import { createLocalProvider } from './chat/local.ts';
import { createRemoteProvider } from './chat/remote.ts';
import { showAboutSection } from './components/aboutSection.ts';
import { Dock, Scrim } from './components/Dock.tsx';
import { Header, TabBar } from './components/Header.tsx';
import { IconSprite } from './components/Icons.tsx';
import { BOOT_WAIT, LongWaitNote } from './components/LongWait.tsx';
import { revealElement } from './components/reveal.ts';
import { ShellBoundary } from './components/ShellBoundary.tsx';
import { TipLayer } from './components/Tip.tsx';
import { hideTip } from './components/tip.ts';
import { UnsavedMark } from './components/Unsaved.tsx';
import { ViewBoundary } from './components/ViewBoundary.tsx';
import type { ViewId } from './content.ts';
import { loadRsIndex, loadRsPayees } from './data/lazy.ts';
import { DataLoadError, DATA_FILES, landFile, loadData, readOptional, waitFile, whenDataQuiet, type AppData, type Landing, type MissingFile, type OptionalKey } from './data/load.ts';
import { buildModel } from './data/model.ts';
import { aboutSectionOf, missingText } from './lib/about.ts';
import { apiBase } from './lib/api.ts';
import { prefersReducedMotion } from './lib/hooks.ts';
import { docTitle } from './lib/nav.ts';
import { corpIdOf, projectIdOf } from './lib/projects.ts';
import { holdScroll } from './lib/readingHold.ts';
import { ScrollMemory } from './lib/scrollMemory.ts';
import { parseSearchArg } from './lib/search/arg.ts';
import { AppContext, useApp, useUi, type AppServices } from './state/context.ts';
import { holdOnDayChange, type DayHold } from './state/dayHold.ts';
import { argText } from './state/route.ts';
import { AppStore, browserEnv, viewFromHash, type Reveal } from './state/store.ts';
import { AboutView } from './views/AboutView.tsx';
import { ApplyView } from './views/ApplyView.tsx';
import { ConnectView } from './views/ConnectView.tsx';
import { FindView } from './views/FindView.tsx';
import { FlowView } from './views/FlowView.tsx';
import { HomeView } from './views/HomeView.tsx';
import { MeView } from './views/MeView.tsx';
import { PayeeView } from './views/PayeeView.tsx';
import { ProjectView } from './views/ProjectView.tsx';
import { ProjectsView } from './views/ProjectsView.tsx';
import { SearchView } from './views/SearchView.tsx';
import { UpdatesView } from './views/UpdatesView.tsx';
import { WatchView } from './views/WatchView.tsx';

type Boot =
  | { status: 'loading' }
  | { status: 'error'; failures: MissingFile[] }
  | { status: 'ready'; services: AppServices };

const VIEW: Record<ViewId, () => ReactNode> = {
  home: HomeView,
  flow: FlowView,
  updates: UpdatesView,
  find: FindView,
  watch: WatchView,
  me: MeView,
  apply: ApplyView,
  connect: ConnectView,
  about: AboutView,
  projects: ProjectsView,
  project: ProjectView,
  payee: PayeeView,
  search: SearchView
};

/** 見せる相手の要素の id */
const revealTarget = (r: Reveal): string =>
  r.kind === 'up' ? 'up-' + r.id : r.kind === 'prog' ? 'prog-' + r.id : r.kind === 'jg' ? 'jg-' + r.id : r.id;

/** 「そのさき」が変わったら別のページとして扱う画面（1件を指す画面）。条件つきの一覧では、打つたびに上へ戻さない */
const PAGE_PER_ARG: ReadonlySet<ViewId> = new Set<ViewId>(['project', 'payee']);

/** 「戻る」「進む」で来た画面を、離れたときの位置で見せる（lib/scrollMemory.ts） */
const scrollMemory = new ScrollMemory({
  readState: () => history.state as unknown,
  writeState: state => history.replaceState(state, ''),
  scrollY: () => window.scrollY,
  maxScroll: () => document.documentElement.scrollHeight - window.innerHeight,
  scrollTo: y => window.scrollTo(0, y),
  newKey: () => `${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}`
});

/** 戻している途中で、読む人が自分で動かしたら、そこでやめる */
const USER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * 本文といっしょには動かない所：上の帯（ヘッダー）、下のタブ、「AIに聞く」の欄、保存できていない印。
 * ここにある要素は、見ている所の目印にしない（クリックしたあとフォーカスが残っていても、読む人が見ているのは本文）
 */
const FIXED_PARTS = '.hdr, .tabbar, .dock, .scrim, .keep';

/** 本文のうち、いま見えている高さの範囲（上の帯の下から、下のタブの上まで） */
function readingBand(): { top: number; bottom: number } {
  const hdr = document.querySelector('.hdr')?.getBoundingClientRect();
  const tab = document.querySelector('.tabbar')?.getBoundingClientRect();
  const top = hdr && hdr.height ? Math.max(0, hdr.bottom) : 0;
  const bottom = tab && tab.height ? Math.min(window.innerHeight, tab.top) : window.innerHeight;
  return { top, bottom: Math.max(top + 1, bottom) };
}

/** 本文の中にあり、見えている高さの範囲に入っている要素か */
function inReading(el: Element, band: { top: number; bottom: number }): boolean {
  const main = document.getElementById('main');
  if (!main || el === main || !main.contains(el) || el.closest(FIXED_PARTS)) return false;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return false;
  return r.bottom > band.top && r.top < band.bottom;
}

/** 読む位置を測る横の位置（本文の幅に対する割合）。段組みの画面では、左の段・まんなか・右の段に当たる */
const PROBE_X = [0.3, 0.5, 0.7] as const;

/** 読む位置で、目印にする要素を、上下にどれだけずらしてさがすか（px） */
const PROBE_DY = [0, 24, -24, 48, -48, 72, -72, 96, -96] as const;

/**
 * 読む人が最後にポインター（マウス・指）やホイールを使った所の横の位置。段組みの画面で、どちらの段を読んでいるかの手がかり（holdPlace）。
 * まだ使っていなければ null
 */
let pointerX: number | null = null;

/**
 * ここまでは「ページのいちばん上にいる」とする、スクロールの量（px）。指やトラックパッドがほんの少し触れただけで、題も件数も見えたままなら、
 * いちばん上と同じに扱う（holdPlace）。少しでも読み進めていたら（広い画面では 40px ほどでも）読んでいる所を保つので、それより小さくしておく
 */
const TOP_PX = 16;

/**
 * 読む位置にある本文の要素（左・まんなか・右で1つずつ。同じ要素は1つにまとめる）。読む位置は、見えている範囲の上から3分の1あたり。
 * ページの終わりまでスクロールしてきたとき（見えている高さの3分の1より多く進んで、終わりに着いたとき）は、終わりのほうを読んでいるので、
 * 下から3分の1あたり（上で中身が伸びても、読んでいた終わりのほうが動かないように。少ししかスクロールできないページでは、上から読んでいるものとする）。
 * 本文の上に重なっているもの（スマートフォンの「AIに聞く」など）は飛ばす。段組みのすきまや、カードとカードのすきまで、外側の大きな入れ物に
 * 当たったときは、少し下・上もさがし、見えている高さの半分より小さな要素を取る（大きな入れ物は、中が伸びても上の端が動かず、目印にならない）。
 * どの位置でも小さな要素が見つからないときだけ、大きな入れ物を1つ返す
 */
function readingAnchors(band: { top: number; bottom: number }): HTMLElement[] {
  const main = document.getElementById('main')?.getBoundingClientRect();
  if (!main) return [];
  const left = Math.max(0, main.left);
  const width = Math.max(1, Math.min(window.innerWidth, main.right) - left);
  const height = band.bottom - band.top;
  const atEnd = window.scrollY > height / 3 && window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2;
  const y = band.top + (height * (atEnd ? 2 : 1)) / 3;
  const found: HTMLElement[] = [];
  let wide: HTMLElement | null = null;
  for (const fx of PROBE_X) {
    for (const dy of PROBE_DY) {
      const at = Math.min(band.bottom - 1, Math.max(band.top, y + dy));
      const el = document.elementsFromPoint(left + width * fx, at).find((e): e is HTMLElement => e instanceof HTMLElement && inReading(e, band));
      if (!el) continue;
      if (el.getBoundingClientRect().height < height / 2) {
        if (!found.includes(el)) found.push(el);
        break;
      }
      wide ??= el;
    }
  }
  return found.length ? found : wide ? [wide] : [];
}

/**
 * 目印の段の横の範囲：目印から外へたどり、ほかの目印（目印と入れ子でないもの）を含まない、いちばん外側の入れ物の左右（本文の外へは出ない）。
 * 目印が1つなら、画面の本文の幅
 */
function columnOf(el: HTMLElement, all: readonly HTMLElement[]): { left: number; right: number } {
  const main = document.getElementById('main');
  const others = all.filter(o => o !== el && !o.contains(el) && !el.contains(o));
  let col = el;
  for (let p = el.parentElement; p && p !== main && p !== document.body; p = p.parentElement) {
    const box = p;
    if (others.some(o => box.contains(o))) break;
    col = p;
  }
  const r = col.getBoundingClientRect();
  return { left: r.left, right: r.right };
}

/**
 * 起動のあとに届いたファイルで部品が入れかわる前に、いまのフォーカスと見ている所を覚えておき、入れかわったあとで呼ぶ関数を返す。
 *   フォーカス：フォーカスしていた要素が消えていたら、同じ id の要素（「読み込んでいます」の箱が中身のカードに替わったとき）へ、
 *   　　　　　　無ければ、いちばん近い、残っている入れ物へ移す（スクロールは動かさない）。読む人がほかへ動かしていたら、何もしない
 *   見ている所：目印の要素が、画面の同じ高さに残るように、スクロールを足し引きする
 *   　　　　　　（上で中身が伸び縮みしても、打っている欄や読んでいる所が動かないように。ブラウザーのスクロールの固定は、伸びた所が画面に入っていると効かない）。
 *   　　　　　　目印は、フォーカスしている要素が本文の見えている所にあれば、それ（打っている欄など）。上の帯・下のタブ・「AIに聞く」の欄にあるときや、
 *   　　　　　　スクロールして見えなくなっているときは、読む位置の左・まんなか・右にある本文の要素（readingAnchors）。
 *   　　　　　　目印が入れかわって消えたときは、残っているいちばん近い入れ物で測る。
 *   　　　　　　足し引きする分は lib/readingHold.ts の holdScroll で決める（ページのいちばん上（TOP_PX まで）では、フォーカスした欄のほかは目印にしない。
 *   　　　　　　段ごとに動いた分がちがえば、ポインターのある段に合わせ、分からなければ動かさない）
 */
function holdPlace(): () => void {
  const active = document.activeElement;
  const was = active instanceof HTMLElement && active !== document.body ? active : null;
  const band = readingBand();
  const focused = !!was && inReading(was, band);
  const anchors = was && focused ? [was] : readingAnchors(band);
  const atTop = window.scrollY < TOP_PX;
  // 目印ごとに、目印とその入れ物（本文の外へは出ない）の、いまの高さと、段の横の範囲
  const main = document.getElementById('main');
  const marks = anchors.map(anchor => {
    const chain: { el: HTMLElement; top: number }[] = [];
    for (let el: HTMLElement | null = anchor; el && el !== main && el !== document.body; el = el.parentElement) chain.push({ el, top: el.getBoundingClientRect().top });
    return { chain, ...columnOf(anchor, anchors) };
  });
  const named = was?.closest<HTMLElement>('[id]') ?? null;
  const chain: HTMLElement[] = [];
  for (let el = was?.parentElement ?? null; el && el !== document.body; el = el.parentElement) chain.push(el);
  return () => {
    const moved = holdScroll(
      marks.map(m => {
        const c = m.chain.find(x => x.el.isConnected);
        return { moved: c ? c.el.getBoundingClientRect().top - c.top : null, left: m.left, right: m.right };
      }),
      { focused, atTop, pointerX }
    );
    if (moved) window.scrollBy(0, moved);
    if (!was || was.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
    // id の付いた入れ物ごと入れかわったときだけ、新しい同じ id の要素へ
    const same = named && !named.isConnected ? document.getElementById(named.id) : null;
    const to = same ?? chain.find(el => el.isConnected);
    if (!to) return;
    if (!to.hasAttribute('tabindex') && to.tabIndex < 0) {
      // 入れ物は、ふだんはフォーカスを受けないので、いちどだけ受けられるようにする
      to.setAttribute('tabindex', '-1');
      to.addEventListener('blur', () => to.removeAttribute('tabindex'), { once: true });
    }
    to.focus({ preventScroll: true });
  };
}

/** ページが伸びる（データを読み込む）のを待つ長さ */
const RESTORE_WAIT_MS = 2500;

/**
 * 画面を切り替えたら、いちばん上から見せる（1件を指す画面は、指す相手が変わったときも）。
 * 「戻る」「進む」で来たときは、離れたときの位置へ戻す。ページが短いうちは、伸びるまで少し待つ。
 */
function useScrollPlace(route: string, page: string): void {
  const lastPage = useRef<string | null>(null);

  useEffect(() => {
    try {
      history.scrollRestoration = 'manual';
    } catch {
      /* 変えられない環境では、ブラウザーにまかせる */
    }
    const onScroll = (): void => scrollMemory.record();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useLayoutEffect(() => {
    const changed = lastPage.current !== page;
    lastPage.current = page;
    scrollMemory.arrive(changed);
    if (changed) hideTip();
    if (!scrollMemory.restoring) return;
    const until = performance.now() + RESTORE_WAIT_MS;
    let frame = 0;
    const off = (): void => {
      cancelAnimationFrame(frame);
      for (const t of USER_INPUT) window.removeEventListener(t, onInput);
    };
    function onInput(): void {
      off();
      scrollMemory.stop();
    }
    const tick = (): void => {
      if (scrollMemory.step() || performance.now() > until) {
        off();
        scrollMemory.stop();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    for (const t of USER_INPUT) window.addEventListener(t, onInput, { passive: true });
    frame = requestAnimationFrame(tick);
    return () => {
      off();
      scrollMemory.cancel();
    };
  }, [route, page]);
}

/**
 * ページの題。事業・支出先は名前が読めたら名前を入れる（読めるまでは画面の名前だけ）。
 * 名前のファイルは、その画面が読むものと同じ（読み込みは1回だけ）。
 */
function useDocTitle(view: ViewId, arg: string): void {
  useEffect(() => {
    document.title = docTitle(view, view === 'search' ? parseSearchArg(arg).q : null);
    let live = true;
    const named = (name: string | undefined): void => {
      if (live && name) document.title = docTitle(view, name);
    };
    const project = view === 'project' ? projectIdOf(arg) : null;
    const corp = view === 'payee' ? corpIdOf(arg) : null;
    if (project) loadRsIndex().then(ix => named(ix.projects.find(p => p.id === project)?.n), () => undefined);
    if (corp) loadRsPayees().then(f => named(f.items.find(c => c.id === corp)?.n), () => undefined);
    return () => {
      live = false;
    };
  }, [view, arg]);
}

function Shell() {
  const { store } = useApp();
  const st = useUi();
  const View = VIEW[st.view];
  // ナビの数字・ホーム・ウォッチの画面は、どれも同じまとめ（store.watchSummary）から数える
  const changes = store.watchSummary().changes.length;

  // URL の # が変わったら（リンク、戻る・進む）、その画面にする
  useEffect(() => {
    const onHash = (): void => store.show(window.location.hash);
    window.addEventListener('hashchange', onHash);
    onHash();
    return () => window.removeEventListener('hashchange', onHash);
  }, [store]);

  // 画面を切り替えたら、いちばん上から（「戻る」「進む」では、離れたときの位置から）見せる
  const route = `${st.view}/${st.arg}`;
  const page = PAGE_PER_ARG.has(st.view) ? route : st.view;
  useScrollPlace(route, page);
  useDocTitle(st.view, st.arg);

  // 開いたままのタブで日付が変わったときも、届いたファイルと同じく、フォーカスと見ている所を保つ（holdPlace。state/dayHold.ts）
  const dayHold = useRef<DayHold | null>(null);
  useEffect(() => {
    const h = holdOnDayChange(store, holdPlace);
    dayHold.current = h;
    return () => {
      h.stop();
      dayHold.current = null;
    };
  }, [store]);
  useLayoutEffect(() => dayHold.current?.flush(), [st.today]);

  // 1件の動き・1つの制度・ウォッチの1件を指して開いたときは、画面を描いたあとで、それが見える位置まで動かす。
  // ウォッチの1件にはフォーカスも移し、しばらく枠を付けて、どれのことか分かるようにする
  // 「戻る」「進む」で離れたときの位置へ戻したときは、動かさない（読んでいた所を見せる）
  const reveal = st.reveal;
  useEffect(() => {
    if (!reveal || scrollMemory.restored) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(revealTarget(reveal));
      if (!el) return;
      const smooth = reveal.kind !== 'prog' && !prefersReducedMotion();
      revealElement(el, { smooth, focus: reveal.kind === 'watch', mark: reveal.kind === 'watch' || reveal.kind === 'jg' });
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  // 「このサイトについて」の節を指して開いたとき（#about/<節の id>）は、節の中のたたんだ本文を開き、その節まで動かし、フォーカスを移す。
  // ほかの画面（申請の準備など）は、この形でリンクする。「戻る」「進む」で離れたときの位置へ戻したときは、動かさない
  const section = st.view === 'about' ? aboutSectionOf(argText(st.arg)) : null;
  useEffect(() => {
    if (!section || scrollMemory.restored) return;
    const frame = requestAnimationFrame(() => showAboutSection(section, !prefersReducedMotion()));
    return () => cancelAnimationFrame(frame);
  }, [section]);

  return (
    <>
      <Header view={st.view} dock={st.dock} changes={changes} onToggleDock={() => store.setDock(!st.dock, true)} />
      <div className={st.dock ? 'shell dock-open' : 'shell'} id="shell">
        <main className="main" id="main">
          <ViewBoundary resetKey={route} atHome={st.view === 'home'}>
            <View />
          </ViewBoundary>
        </main>
        <Dock />
      </div>
      <Scrim />
      <TabBar view={st.view} dock={st.dock} onOpenDock={() => store.setDock(true, true)} />
    </>
  );
}

const subscribeHash = (onChange: () => void): (() => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** 読み込み中と、読み込めなかったとき。上のナビは先に出しておく */
function BootScreen({ boot, onRetry }: { boot: Exclude<Boot, { status: 'ready' }>; onRetry: () => void }) {
  const view = useSyncExternalStore(subscribeHash, () => viewFromHash(window.location.hash));
  return (
    <>
      <Header view={view} dock={false} />
      <div className="shell" id="shell">
        <main className="main" id="main">
          {boot.status === 'loading' ? (
            <div className="state" role="status">
              <p>データを読み込んでいます…</p>
              <LongWaitNote text={BOOT_WAIT} />
            </div>
          ) : (
            <div className="state" role="alert">
              <h1>データを読み込めませんでした</h1>
              <p>通信の状態を確かめて、もう一度お試しください。しばらくしても直らないときは、データの更新中かもしれません。</p>
              {boot.failures.length > 0 && (
                <ul className="state-list">
                  {boot.failures.map(f => (
                    <li key={f.path}>{missingText(f)}</li>
                  ))}
                </ul>
              )}
              <button className="btn btn-solid" type="button" onClick={onRetry}>
                もう一度読み込む
              </button>
            </div>
          )}
        </main>
      </div>
      <TabBar view={view} dock={false} />
    </>
  );
}

/**
 * onReady：最初の画面が出て、データの読み込みが落ち着いたら（data/load.ts の whenDataQuiet）1回呼ぶ。
 * main.tsx が書体を読むのに使う（書体が、画面に要るデータと通信を取り合わないように）
 */
export function App({ onReady }: { onReady?: (() => void) | undefined } = {}) {
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  /** 読み込めたが、組み立てで止まった（保存した値が原因のときも）。画面全体の受け皿を出す */
  const [broken, setBroken] = useState(false);

  // 最初の画面ができたら（この effect は、画面の部品が読み込みを始めたあとに動く）、読み込みが落ち着くのを待って onReady
  const ready = boot.status === 'ready';
  useEffect(() => {
    if (!ready || !onReady) return;
    let live = true;
    void whenDataQuiet().then(() => {
      if (live) onReady();
    });
    return () => {
      live = false;
    };
  }, [ready, onReady]);

  // 画面ができてから、読む人が操作したか（キー・ポインター・スクロール）。届いたファイルの相手まで動かすのは、まだ何もしていないときだけ
  const touched = useRef(false);
  useEffect(() => {
    if (!ready) return;
    touched.current = false;
    const on = (): void => {
      touched.current = true;
      off();
    };
    const off = (): void => {
      for (const t of USER_INPUT) window.removeEventListener(t, on);
    };
    for (const t of USER_INPUT) window.addEventListener(t, on, { passive: true });
    return off;
  }, [ready]);

  // 読む人が最後にポインターやホイールを使った所（段組みの画面で、どちらの段を読んでいるかの手がかり：holdPlace）
  useEffect(() => {
    const on = (e: PointerEvent | WheelEvent): void => {
      pointerX = e.clientX;
    };
    window.addEventListener('pointermove', on, { passive: true });
    window.addEventListener('pointerdown', on, { passive: true });
    window.addEventListener('wheel', on, { passive: true });
    return () => {
      window.removeEventListener('pointermove', on);
      window.removeEventListener('pointerdown', on);
      window.removeEventListener('wheel', on);
    };
  }, []);

  // 届いたファイルで部品が入れかわったあと、フォーカスと見ている所をもどす（holdPlace）
  const refocus = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const f = refocus.current;
    refocus.current = null;
    f?.();
  }, [boot]);

  // attempt がふえるたびに読み込む（最初の1回と、「もう一度読み込む」を押したとき）
  useEffect(() => {
    const ctl = new AbortController();
    /** いま画面に出しているデータと、それを使う部品。必須でないファイルが届くたびに、データを入れて model を作り直す */
    let live: { data: AppData; services: AppServices } | null = null;
    /** 画面を出す前に届いたもの（出したあとで入れる） */
    const early: Landing[] = [];
    // 組み立てで止まったら、「読み込んでいます」のままにせず、画面全体の受け皿（components/ShellBoundary.tsx）を出す
    const show = (data: AppData): void => {
      if (!live || ctl.signal.aborted) return;
      try {
        const model = buildModel(data, live.services.model);
        // 部品（store・chat）はそのまま。画面の状態（開いているもの・打った文字・スクロール・フォーカス）は変えない
        refocus.current ??= holdPlace();
        live.services.store.replaceModel(model, { reveal: !touched.current });
        live = { data, services: { ...live.services, model } };
        setBoot({ status: 'ready', services: live.services });
      } catch (e) {
        console.error(e);
        setBroken(true);
      }
    };
    const onLate = (l: Landing): void => {
      if (ctl.signal.aborted) return;
      if (!live) early.push(l);
      else show(landFile(live.data, l));
    };
    /** 「もう一度読み込む」：そのファイルだけを読み直す（読み直している間は「読み込んでいます」） */
    const retryFile = (key: OptionalKey): void => {
      if (!live || live.data.waiting.includes(DATA_FILES[key])) return;
      show(waitFile(live.data, key));
      readOptional(key, ctl.signal).then(onLate, () => undefined);
    };
    loadData(ctl.signal, { onLate }).then(
      data => {
        if (ctl.signal.aborted) return;
        try {
          const model = buildModel(data);
          const store = new AppStore(model, browserEnv, { retryFile });
          // サーバーの場所（VITE_YUKUE_API）があればサーバーのAIが答え、なければ（AIにつながらないときも）かんたん応答が答える
          const api = apiBase();
          const provider = api ? createRemoteProvider({ base: api, fallback: createLocalProvider() }) : createLocalProvider();
          const chat = new ChatController(store, provider, prefersReducedMotion);
          live = { data, services: { store, chat, model } };
          setBoot({ status: 'ready', services: live.services });
        } catch (e) {
          console.error(e);
          setBroken(true);
          return;
        }
        for (const l of early.splice(0)) onLate(l);
      },
      (e: unknown) => {
        if (ctl.signal.aborted) return;
        const failures = e instanceof DataLoadError ? e.failures : [];
        setBoot({ status: 'error', failures });
      }
    );
    return () => ctl.abort();
  }, [attempt]);

  return (
    <>
      <IconSprite />
      {/* 画面全体の受け皿：ナビ・本文・「AIに聞く」・下のタブのどこで止まっても、白い画面にせず、出口を出す */}
      <ShellBoundary failed={broken}>
        {boot.status === 'ready' ? (
          <AppContext.Provider value={boot.services}>
            <Shell />
            {/* このブラウザーに保存できていないあいだ、どの画面にも出す小さな印 */}
            <UnsavedMark />
          </AppContext.Provider>
        ) : (
          <BootScreen
            boot={boot}
            onRetry={() => {
              setBoot({ status: 'loading' });
              setAttempt(n => n + 1);
            }}
          />
        )}
      </ShellBoundary>
      <TipLayer />
    </>
  );
}
