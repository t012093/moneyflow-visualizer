/**
 * 画面全体の組み立て。
 * データ（data/*.json）を読み込み、読めたら状態（store）と会話（chat）を作って、いまの画面を出す。
 * 画面の切り替えは、プロトタイプと同じく URL の # で行う（#home、#flow、#updates、#find、#watch、#me、#apply、#connect、#about）。
 * 1件を指す画面や、条件つきの一覧は「#画面/そのさき」の形（#project/001234、#search/ことば など。state/route.ts）。
 */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ChatController } from './chat/controller.ts';
import { createLocalProvider } from './chat/local.ts';
import { Dock, Scrim } from './components/Dock.tsx';
import { Header, TabBar } from './components/Header.tsx';
import { IconSprite } from './components/Icons.tsx';
import { revealElement } from './components/reveal.ts';
import { TipLayer } from './components/Tip.tsx';
import { hideTip } from './components/tip.ts';
import { VIEW_NAMES, type ViewId } from './content.ts';
import { DataLoadError, loadData } from './data/load.ts';
import { buildModel } from './data/model.ts';
import { prefersReducedMotion } from './lib/hooks.ts';
import { storage } from './lib/storage.ts';
import { AppContext, useApp, useUi, type AppServices } from './state/context.ts';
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

const SITE_TITLE = 'ゆくえ（試作版）';

type Boot =
  | { status: 'loading' }
  | { status: 'error'; failures: { path: string; reason: string }[] }
  | { status: 'ready'; services: AppServices };

/** ページのいちばん上の注意書き */
function SampleNote() {
  return (
    <p className="sample-note">
      <span className="tag">試作版</span>
      <span>
        内訳や届け先の一部は、サンプルの値です。
        <a className="lnk" href="#about">
          くわしく見る
        </a>
      </span>
    </p>
  );
}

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

  // 画面を切り替えたら、いちばん上から見せる（1件を指す画面は、指す相手が変わったときも）
  const page = PAGE_PER_ARG.has(st.view) ? `${st.view}/${st.arg}` : st.view;
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    hideTip();
  }, [page]);

  useEffect(() => {
    document.title = st.view === 'home' ? SITE_TITLE : `${VIEW_NAMES[st.view]} ・ ${SITE_TITLE}`;
  }, [st.view]);

  // 1件の動き・1つの制度・ウォッチの1件を指して開いたときは、画面を描いたあとで、それが見える位置まで動かす。
  // ウォッチの1件にはフォーカスも移し、しばらく枠を付けて、どれのことか分かるようにする
  const reveal = st.reveal;
  useEffect(() => {
    if (!reveal) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(revealTarget(reveal));
      if (!el) return;
      const smooth = reveal.kind !== 'prog' && !prefersReducedMotion();
      revealElement(el, { smooth, focus: reveal.kind === 'watch', mark: reveal.kind === 'watch' || reveal.kind === 'jg' });
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  return (
    <>
      <Header view={st.view} login={st.login} dock={st.dock} changes={changes} onToggleDock={() => store.setDock(!st.dock, true)} />
      <div className={st.dock ? 'shell dock-open' : 'shell'} id="shell">
        <main className="main" id="main">
          <SampleNote />
          <View />
        </main>
        <Dock />
      </div>
      <Scrim />
      <TabBar view={st.view} login={st.login} dock={st.dock} onOpenDock={() => store.setDock(true, true)} />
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
  const login = storage.get('login') === true;
  return (
    <>
      <Header view={view} login={login} dock={false} />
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
                    <li key={f.path}>
                      <code>data/{f.path}</code>：{f.reason}
                    </li>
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
      <TabBar view={view} login={login} dock={false} />
    </>
  );
}

export function App() {
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // attempt がふえるたびに読み込む（最初の1回と、「もう一度読み込む」を押したとき）
  useEffect(() => {
    const ctl = new AbortController();
    loadData(ctl.signal).then(
      data => {
        if (ctl.signal.aborted) return;
        const model = buildModel(data);
        const store = new AppStore(model);
        const chat = new ChatController(store, createLocalProvider(), prefersReducedMotion);
        setBoot({ status: 'ready', services: { store, chat, model } });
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
      {boot.status === 'ready' ? (
        <AppContext.Provider value={boot.services}>
          <Shell />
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
      <TipLayer />
    </>
  );
}
