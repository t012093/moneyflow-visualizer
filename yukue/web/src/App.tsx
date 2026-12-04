/**
 * 画面全体の組み立て。
 * データ（data/*.json）を読み込み、読めたら状態（store）と会話（chat）を作って、いまの画面を出す。
 * 画面の切り替えは、プロトタイプと同じく URL の # で行う（#home、#flow、#updates、#find、#watch、#me、#apply、#connect、#about）。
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
import { revealElement } from './components/reveal.ts';
import { ShellBoundary } from './components/ShellBoundary.tsx';
import { TipLayer } from './components/Tip.tsx';
import { hideTip } from './components/tip.ts';
import { UnsavedMark } from './components/Unsaved.tsx';
import { ViewBoundary } from './components/ViewBoundary.tsx';
import type { ViewId } from './content.ts';
import { loadRsIndex, loadRsPayees } from './data/lazy.ts';
import { DataLoadError, loadData } from './data/load.ts';
import { buildModel } from './data/model.ts';
import { aboutSectionOf, missingText } from './lib/about.ts';
import { apiBase } from './lib/api.ts';
import { prefersReducedMotion } from './lib/hooks.ts';
import { docTitle } from './lib/nav.ts';
import { corpIdOf, projectIdOf } from './lib/projects.ts';
import { ScrollMemory } from './lib/scrollMemory.ts';
import { parseSearchArg } from './lib/search/arg.ts';
import { AppContext, useApp, useUi, type AppServices } from './state/context.ts';
import { argText } from './state/route.ts';
import { AppStore, viewFromHash, type Reveal } from './state/store.ts';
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
  | { status: 'error'; failures: { path: string; reason: string }[] }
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

export function App() {
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  /** 読み込めたが、組み立てで止まった（保存した値が原因のときも）。画面全体の受け皿を出す */
  const [broken, setBroken] = useState(false);

  // attempt がふえるたびに読み込む（最初の1回と、「もう一度読み込む」を押したとき）
  useEffect(() => {
    const ctl = new AbortController();
    loadData(ctl.signal).then(
      data => {
        if (ctl.signal.aborted) return;
        // 組み立てで止まったら、「読み込んでいます」のままにせず、画面全体の受け皿（components/ShellBoundary.tsx）を出す
        try {
          const model = buildModel(data);
          const store = new AppStore(model);
          // サーバーの場所（VITE_YUKUE_API）があればサーバーのAIが答え、なければ（AIにつながらないときも）かんたん応答が答える
          const api = apiBase();
          const provider = api ? createRemoteProvider({ base: api, fallback: createLocalProvider() }) : createLocalProvider();
          const chat = new ChatController(store, provider, prefersReducedMotion);
          setBoot({ status: 'ready', services: { store, chat, model } });
        } catch (e) {
          console.error(e);
          setBroken(true);
        }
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
