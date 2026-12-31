/**
 * 画面全体の組み立て。
 * データ（data/*.json）を読み込み、読めたら状態（store）と会話（chat）を作って、いまの画面を出す。
 * 画面の切り替えは、デザインのファイル（design/yukue-sample/index.html）と同じく URL の # で行う（#home、#flow、#updates、#find、#watch、#me、#apply、#connect、#about）。
 * 1件を指す画面や、条件つきの一覧は「#画面/そのさき」の形（#project/001234、#search/ことば など。state/route.ts）。
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ChatController } from './chat/controller.ts';
import { createLocalProvider } from './chat/local.ts';
import { createRemoteProvider } from './chat/remote.ts';
import { showAboutSection } from './components/aboutSection.ts';
import { Dock, Scrim } from './components/Dock.tsx';
import { Header, TabBar } from './components/Header.tsx';
import { IconSprite } from './components/Icons.tsx';
import { Ja, P } from './components/Kit.tsx';
import { BOOT_WAIT, LongWaitNote } from './components/LongWait.tsx';
import { revealElement } from './components/reveal.ts';
import { ShellBoundary } from './components/ShellBoundary.tsx';
import { HomeFootAfter, HomeFootBefore } from './components/home/FootSources.tsx';
import { SiteFoot } from './components/SiteFoot.tsx';
import { NotHereLine } from './components/States.tsx';
import { FOCUSABLE, firstFocusable, focusQuietly, inBand, mainTarget, readingBand, say, SAY_ID } from './components/viewFocus.ts';
import { TipLayer } from './components/Tip.tsx';
import { hideTip } from './components/tip.ts';
import { UnsavedMark } from './components/Unsaved.tsx';
import { ViewBoundary } from './components/ViewBoundary.tsx';
import { MOVES_LIST, VIEW_NAMES, type ViewId } from './content.ts';
import { loadRsIndex, loadRsPayees } from './data/lazy.ts';
import { DataLoadError, DATA_FILES, landFile, loadData, readOptional, waitFile, whenDataQuiet, type AppData, type Landing, type MissingFile, type OptionalKey } from './data/load.ts';
import { buildModel } from './data/model.ts';
import { aboutSectionOf, dataName } from './lib/about.ts';
import { apiBase } from './lib/api.ts';
import { flowTitle } from './lib/flowPage.ts';
import { prefersReducedMotion } from './lib/hooks.ts';
import { docTitle } from './lib/nav.ts';
import { corpIdOf, projectIdOf } from './lib/projects.ts';
import { holdScroll } from './lib/readingHold.ts';
import { ScrollMemory, type Anchor } from './lib/scrollMemory.ts';
import { parseSearchArg } from './lib/search/arg.ts';
import { nextDeadlineMoment, sameTimeUp, stampTimeUp } from './lib/timeUp.ts';
import { AppContext, useApp, useUi, type AppServices } from './state/context.ts';
import { watchMomentsInBrowser } from './state/day.ts';
import { holdOnDayChange, type DayHold } from './state/dayHold.ts';
import { holdOnDock, type DockHold } from './state/dockHold.ts';
import { moveRowsWith } from './state/stayRows.ts';
import { argText, unknownView } from './state/route.ts';
import { AppStore, browserEnv, viewFromHash, type Reveal } from './state/store.ts';
import { unknownViewTarget } from './state/target.ts';
import { updatesPageOf } from './state/updatesPage.ts';
import { AboutView } from './views/AboutView.tsx';
import { applyTarget, ApplyView } from './views/ApplyView.tsx';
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
const PAGE_PER_ARG: ReadonlySet<ViewId> = new Set<ViewId>(['flow', 'project', 'payee']);

/**
 * 「戻る」「進む」で来た画面と、読み込み直した画面を、離れたときの位置で見せる（lib/scrollMemory.ts）。
 * 位置は、その履歴の項目の state にだけ書く（このタブの保存場所 localStorage・sessionStorage には書かない）
 */
const scrollMemory = new ScrollMemory({
  readState: () => history.state as unknown,
  writeState: state => history.replaceState(state, ''),
  scrollY: () => window.scrollY,
  maxScroll: () => document.documentElement.scrollHeight - window.innerHeight,
  scrollTo: y => window.scrollTo(0, y),
  newKey: () => `${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}`,
  anchor: () => topAnchor(),
  toAnchor: (a, near) => anchorY(a, near)
});

/**
 * スクロールが止まってから、位置を項目の state に書くまでの長さ（ms）。ブラウザーの「戻る」のボタンは、押す前に知らせが来ないので、
 * 止まったときに書いておく（書きかえの回数には、ブラウザーの上限がある：打つたびの書きかえと合わせても届かないよう、止まったときだけ）
 */
const PIN_AFTER_SCROLL_MS = 400;

/**
 * 目印にしてよい id。部品が自分で付ける id（React の useId。「_r_3_」のような通し番号）は、読み込み直すと、ほかの要素の id になるか、
 * 無くなるので、目印にしない（その外側の、決まった id の要素を使う）
 */
const FIXED_ID = '[id]:not([id^="_r_"])';

/**
 * 上のメニューのすぐ下に見えている本文の要素の目印（リンクの行き先か id。focusMark）と、帯の下からのずれ。
 * 離れるときに覚え、戻すときに同じ要素を同じずれに合わせる（lib/scrollMemory.ts）。見つからなければ null（位置だけで戻す）
 */
function topAnchor(): Anchor | null {
  const main = document.getElementById('main');
  if (!main) return null;
  const band = readingBand().top;
  const box = main.getBoundingClientRect();
  const x = box.left + box.width / 2;
  for (let dy = 2; dy < 160; dy += 8) {
    const hit = document.elementFromPoint(x, band + dy);
    if (!hit || !main.contains(hit) || hit.closest(FIXED_PARTS)) continue;
    const el = hit.closest(`a[href], ${FIXED_ID}`);
    if (!el || el === main || !main.contains(el)) continue;
    const mark = focusMark(el);
    const off = Math.round(el.getBoundingClientRect().top - band);
    // 画面より上から始まる大きな入れ物（節など）は、目印にしない（中の高さが変わると、同じ所を指さない）
    if (mark && off > -window.innerHeight) return { mark, off };
  }
  return null;
}

/** 目印の要素を、覚えたずれに見せるスクロール位置。同じ目印の要素がいくつかあれば、near に近いもの。無ければ null */
function anchorY(a: Anchor, near: number): number | null {
  const main = document.getElementById('main');
  if (!main) return null;
  let els: NodeListOf<HTMLElement>;
  try {
    els = main.querySelectorAll<HTMLElement>(a.mark);
  } catch {
    return null;
  }
  const band = readingBand().top;
  let best: number | null = null;
  for (const el of els) {
    if (!el.getClientRects().length || el.closest(FIXED_PARTS)) continue;
    const y = window.scrollY + el.getBoundingClientRect().top - band - a.off;
    if (best == null || Math.abs(y - near) < Math.abs(best - near)) best = y;
  }
  return best == null ? null : Math.round(best);
}

/** 戻している途中で、読む人が自分で動かしたら、そこでやめる */
const USER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * 本文といっしょには動かない所：上のメニュー（ヘッダー）、下のメニュー、「AIに聞く」の欄、保存できていない印。
 * ここにある要素は、見ている所の目印にしない（クリックしたあとフォーカスが残っていても、読む人が見ているのは本文）
 */
const FIXED_PARTS = '.hdr, .tabbar, .dock, .scrim, .keep';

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
 * 本文の上に重なっているもの（スマートフォンの「AIに聞く」など）は飛ばす。段組みのすきまや、行と行のすきまで、外側の大きな入れ物に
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
 *   フォーカス：フォーカスしていた要素が消えていたら、同じ id の要素（「読み込んでいます」の箱が中身に替わったとき）へ、
 *   　　　　　　無ければ、いちばん近い、残っている入れ物へ移す（スクロールは動かさない）。読む人がほかへ動かしていたら、何もしない
 *   見ている所：目印の要素が、画面の同じ高さに残るように、スクロールを足し引きする
 *   　　　　　　（上で中身が伸び縮みしても、打っている欄や読んでいる所が動かないように。ブラウザーのスクロールの固定は、伸びた所が画面に入っていると効かない）。
 *   　　　　　　目印は、フォーカスしている要素が本文の見えている所にあれば、それ（打っている欄など）。上のメニュー・下のメニュー・「AIに聞く」の欄にあるときや、
 *   　　　　　　スクロールして見えなくなっているときは、読む位置の左・まんなか・右にある本文の要素（readingAnchors）。
 *   　　　　　　ふだんフォーカスを受けない見出しや入れ物（画面が変わったときや「本文へ」で置いた所）は、本文の始まりの印で、打っている所ではないので、
 *   　　　　　　見えていても目印にせず、読む位置で測る（見出しを止めると、その下で伸びた分だけ、読み進めた所が下へずれる）。
 *   　　　　　　目印が入れかわって消えたときは、残っているいちばん近い入れ物で測る。
 *   　　　　　　足し引きする分は lib/readingHold.ts の holdScroll で決める（ページのいちばん上（TOP_PX まで）では、フォーカスした欄のほかは目印にしない。
 *   　　　　　　段ごとに動いた分がちがえば、ポインターのある段に合わせ、分からなければ動かさない。lead なら、本文の段（いちばん左）に）
 */
function holdPlace(lead = false): () => void {
  const active = document.activeElement;
  const was = active instanceof HTMLElement && active !== document.body ? active : null;
  const band = readingBand();
  const focused = !!was && was.matches(FOCUSABLE) && inReading(was, band);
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
      { focused, atTop, pointerX, lead }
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
/** データの読み込みが落ち着いたあと（data/load.ts の whenDataQuiet）、描き終えるのを待つ長さ。遅い端末で読み込みが長引いても、届いてから描くまでは待つ */
const RESTORE_AFTER_DATA_MS = 1000;

/** 覚えた位置へ戻し終えたら（戻していなければ、すぐ）呼ぶもの。別のアドレスへ移ったら捨てる（useViewArrival） */
let afterRestore: (() => void) | null = null;
function whenRestored(fn: () => void): void {
  if (scrollMemory.restoring) afterRestore = fn;
  else fn();
}
function restoreDone(): void {
  const f = afterRestore;
  afterRestore = null;
  f?.();
}

/**
 * 画面を切り替えたら、いちばん上から見せる（1件を指す画面は、指す相手が変わったときも）。
 * 「戻る」「進む」で来たとき・読み込み直したときは、離れたときの位置へ戻す（lib/scrollMemory.ts）。
 * ページが短いうちは、伸びるまで待つ（決まった長さと、データの読み込みが落ち着いてから少しの、長いほう）。
 * 覚えた位置は、押したとき・スクロールが止まったとき・ページを離れるとき・見えなくなったときに、その履歴の項目の state に書いておく。
 */
function useScrollPlace(route: string, page: string): void {
  /**
   * 前に扱ったアドレスと、そのときページが変わったか。開発用の StrictMode（src/main.tsx）は、最初の画面で effect を2回動かす
   * （あいだで片づけるので、1回目に始めた「覚えた位置へ戻す」は止まる）。同じアドレスでもう一度動いたときは、同じ扱いをくり返す
   */
  const last = useRef<{ route: string; page: string; changed: boolean } | null>(null);

  useEffect(() => {
    try {
      history.scrollRestoration = 'manual';
    } catch {
      /* 変えられない環境では、ブラウザーにまかせる */
    }
    let pinTimer = 0;
    // 読み込み直すときは、pagehide の中で書いた state が、読み込み直したページに届かない（Chromium。別のページへ移って「戻る」なら届く）。
    // 書く前の位置があるあいだ（スクロールしてから止まるまで）だけ、その前の beforeunload でも書く。書いたら受け手を外す
    // （beforeunload の受け手を置いたままにすると、ブラウザーによっては、離れたページを「戻る」ですぐ出す仕組みが使えなくなる）
    let unpinned = false;
    const pinNow = (): void => {
      window.clearTimeout(pinTimer);
      scrollMemory.pin();
      if (!unpinned) return;
      unpinned = false;
      window.removeEventListener('beforeunload', pinNow);
    };
    const onScroll = (): void => {
      scrollMemory.record();
      if (!unpinned) {
        unpinned = true;
        window.addEventListener('beforeunload', pinNow);
      }
      window.clearTimeout(pinTimer);
      pinTimer = window.setTimeout(pinNow, PIN_AFTER_SCROLL_MS);
    };
    // アドレスが変わる前（画面を描きかえる前）にも、いまの位置と、上に見えている要素の目印を覚える。スクロールの知らせは
    // 次の描画で届くので、スクロールしてすぐ移ったときに、その前の位置を覚えたままにしない（ほかの受け手より先に聞く）。
    // 押したときにも覚える（画面の中のボタンで移るときは、アドレスが変わる前に新しい画面を描くことがある）
    const onLeave = (): void => scrollMemory.pin();
    const onHide = (): void => scrollMemory.pin();
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') onHide();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', onLeave, true);
    window.addEventListener('hashchange', onLeave, true);
    document.addEventListener('click', onLeave, true);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(pinTimer);
      window.removeEventListener('beforeunload', pinNow);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onLeave, true);
      window.removeEventListener('hashchange', onLeave, true);
      document.removeEventListener('click', onLeave, true);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useLayoutEffect(() => {
    const was = last.current;
    const changed = was && was.route === route && was.page === page ? was.changed : was?.page !== page;
    last.current = { route, page, changed };
    scrollMemory.arrive(changed);
    if (changed) hideTip();
    if (!scrollMemory.restoring) return;
    let until = performance.now() + RESTORE_WAIT_MS;
    let quiet = false;
    let live = true;
    void whenDataQuiet().then(() => {
      if (!live) return;
      quiet = true;
      until = Math.max(until, performance.now() + RESTORE_AFTER_DATA_MS);
    });
    let frame = 0;
    const off = (): void => {
      live = false;
      cancelAnimationFrame(frame);
      for (const t of USER_INPUT) window.removeEventListener(t, onInput);
    };
    function onInput(): void {
      off();
      scrollMemory.stop();
      restoreDone();
    }
    const tick = (): void => {
      if (scrollMemory.step() || (quiet && performance.now() > until)) {
        off();
        scrollMemory.stop();
        restoreDone();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    for (const t of USER_INPUT) window.addEventListener(t, onInput, { passive: true });
    frame = requestAnimationFrame(tick);
    return () => {
      off();
      scrollMemory.cancel();
      afterRestore = null;
    };
  }, [route, page]);
}

/**
 * 本文の中で、フォーカスした（開いた）要素の目印（あとで同じ要素をさがせるもの：リンクの行き先か、制度のボタンの data-act か、id）。
 * 目印にできなければ null
 */
function focusMark(el: Element): string | null {
  const href = el.closest('a[href]')?.getAttribute('href');
  if (href) return `a[href="${CSS.escape(href)}"]`;
  const act = el.closest('[data-act]')?.getAttribute('data-act');
  if (act) return `[data-act="${CSS.escape(act)}"]`;
  return el.matches(FIXED_ID) ? `#${CSS.escape(el.id)}` : null;
}

/** 本文の、同じことばのボタン（上から） */
const sameButtons = (text: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#main button')].filter(b => b.textContent === text);

/** id も行き先も無いボタン（「受付中の補助金を見る」）の目印：ことばと、同じことばのボタンの中で何番めか */
function buttonMark(el: Element): string | null {
  const b = el.closest<HTMLElement>('button');
  const text = b?.textContent;
  return b && text ? `button:${sameButtons(text).indexOf(b)}:${text}` : null;
}

/** 目印（focusMark・buttonMark）の要素が、見えている所にあれば、それ */
function markedInBand(mark: string): HTMLElement | undefined {
  const band = readingBand();
  const [, no, text] = /^button:(\d+):([^]*)$/.exec(mark) ?? [];
  const els = text === undefined ? [...(document.getElementById('main')?.querySelectorAll<HTMLElement>(mark) ?? [])] : sameButtons(text).slice(Number(no), Number(no) + 1);
  return els.find(el => inBand(el, band));
}

/** 見えている所にある、最初の sel（ふだんは、フォーカスを受ける要素）。本文から。本文がもう見えていなければ、ページの終わり（.foot）から */
function firstInBand(sel = FOCUSABLE): HTMLElement | null {
  const band = readingBand();
  for (const el of document.querySelectorAll<HTMLElement>(`:is(#main, .foot) :is(${sel})`)) {
    if (el.closest(FIXED_PARTS) || !el.getClientRects().length || el.checkVisibility?.() === false) continue;
    const r = el.getBoundingClientRect();
    if (r.top >= band.top && r.bottom <= band.bottom) return el;
  }
  return null;
}

/**
 * 画面が自分で動かして見せている所（節や1件を指すアドレスで来たときなど）：見えている高さの中で
 * 始まる、フォーカスを移す先として作った入れ物（tabindex="-1"。節の見出しなど）のうち、最初のもの。無ければ、見えている最初の要素
 */
function shownTarget(): HTMLElement | null {
  const main = document.getElementById('main');
  if (!main) return null;
  const band = readingBand();
  for (const el of main.querySelectorAll<HTMLElement>('[tabindex="-1"]')) {
    if (el.closest(FIXED_PARTS) || el.closest('[aria-hidden="true"]') || !el.getClientRects().length) continue;
    const top = el.getBoundingClientRect().top;
    if (top >= band.top - 1 && top < band.bottom) return el;
  }
  return firstInBand();
}

/** ページが止まったとみなす、位置の変わらないコマの数と、待つのをやめるコマの数（ずっと動きつづけるとき） */
const STILL_FRAMES = 6;
const STILL_MAX = 180;

/** ページを動かすキー（フォーカスを移す Tab などは、ページを動かさない） */
const SCROLL_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Spacebar']);

/**
 * ページが止まってから呼ぶ（なめらかに動かしている途中なら、着いてから）。画面が来たときに自分で動かすことがあり、
 * 動かしはじめは、次のコマまで位置が変わらないことがあるので、続けて STILL_FRAMES コマ変わらなければ止まったとする。
 * 待っているあいだに読む人が操作したら（ホイール・指・ポインター・キー）、待たずにすぐ呼ぶ。byReader は、その操作でページを動かすのが
 * 読む人か（ホイール・指・ポインター・ページを動かすキー）。Tab などのキーでは false（読む人は、画面が見せている所から先へ進む）。
 * やめる関数を返す
 */
function whenStill(fn: (byReader: boolean) => void): () => void {
  let frame = 0;
  let last = window.scrollY;
  let still = 0;
  let n = 0;
  const off = (): void => {
    cancelAnimationFrame(frame);
    for (const t of USER_INPUT) window.removeEventListener(t, onInput, true);
  };
  function onInput(e: Event): void {
    off();
    fn(!(e instanceof KeyboardEvent) || SCROLL_KEYS.has(e.key));
  }
  const tick = (): void => {
    const y = window.scrollY;
    still = y === last ? still + 1 : 0;
    last = y;
    if (still >= STILL_FRAMES || ++n >= STILL_MAX) {
      off();
      fn(false);
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  for (const t of USER_INPUT) window.addEventListener(t, onInput, { capture: true, passive: true });
  frame = requestAnimationFrame(tick);
  return off;
}

/** 読む人が最後に押した（クリック・Enter）要素。画面が切り替わったとき、それがどこにあったかを見る（useViewArrival） */
let activated: { el: Element; inDock: boolean } | null = null;

/**
 * 画面が切り替わったとき（最初の画面のほか。条件を打っている・えらんでいるときは、切り替わりではない）：
 *   ・見えない「お知らせ」の欄（#ykSay）で、画面の名前を1回だけ読み上げる
 *   ・フォーカスを、新しい画面の本文へ移す（スクロールは動かさない）。
 *     　新しく来た画面：画面の見出し（h1）。1件を指して開いた（reveal）ときは、その1件。
 *     　　画面が自分で動かして、見出しが見えている所の外に出たとき（節を指すアドレスなど）は、見せている所（shownTarget）
 *     　「戻る」「進む」で来た画面：前にその画面で開いた・フォーカスしていた要素（見えている所にあれば）、
 *     　　なければ、戻した位置で見えている最初の要素（押せるものが無ければ、見出しや行）。位置がいちばん上なら見出し
 *   同じ画面の中の「戻る」「進む」（1件・条件のちがうアドレスへ）も、「戻る」「進む」で来た画面と同じに置く（名前は読み上げない。
 *     フォーカスが、見えている所にあれば、動かさない）。申請の準備の段階のあいだは、画面が自分で決める（components/apply/place.ts）
 *   画面が自分でフォーカスを置いたとき（入力欄・節・ウォッチの1件など）や、「AIに聞く」の欄で押したとき・打っているときは、動かさない。
 *   本文にかぶさっていた「AIに聞く」を、中のボタンやリンクで画面を開いて閉じたとき（left がふえたとき）は、画面が前から同じでも、開いた所へ移す。
 *   動かすのは、フォーカスが行き場を失った（消えた要素にあった）とき、上のメニュー・下のメニューのリンクで来たとき、押したリンクが新しい画面にも残ったとき、
 *   「戻る」「進む」で、見えている所の外に残ったとき（次の Tab で、ページがそこまで動いてしまう）。
 *   位置を戻しているあいだは待ち、戻し終えて、ページが止まってから置く（見出しや「1件を見せる」の動きのあと：この effect は、それらのあとに置く）。
 *   見出しや開いた行がまだ描かれていない（データを読んでいる）ときは、いったん本文の入れ物などに置き、データが届いて落ち着いたら、
 *   フォーカスがそのままならそこへ移す
 */
function useViewArrival(page: string, route: string, name: string, reveal: Reveal | null, left: number): void {
  /**
   * 前に扱った画面（最初の画面から始める：最初の画面では、フォーカスも読み上げも動かさない）。開発用の StrictMode（src/main.tsx）は
   * 最初の画面で effect を2回動かすので、回数ではなく、画面がちがうかでくらべる
   */
  const handled = useRef({ page, route, left });

  useEffect(() => {
    // 押した要素と、本文の中でフォーカスした要素を覚える（「戻る」で来たとき、そこへ戻す：scrollMemory.focusOf）
    const inMain = (t: EventTarget | null): t is Element => t instanceof Element && !!document.getElementById('main')?.contains(t);
    const note = (t: EventTarget | null): void => {
      if (inMain(t)) scrollMemory.noteFocus(focusMark(t) ?? buttonMark(t));
    };
    const onFocus = (e: FocusEvent): void => note(e.target);
    // Safari は、クリックしたリンクにフォーカスを移さないので、押したときにも覚える
    const onClick = (e: MouseEvent): void => {
      if (!(e.target instanceof Element)) return;
      activated = { el: e.target.closest(FOCUSABLE) ?? e.target, inDock: !!e.target.closest('.dock') };
      note(e.target);
    };
    // ほかの操作（キー・ポインター）が始まったら、前に押したものは忘れる（ブラウザーの「戻る」で来たときに、古いものを使わない）
    const onOther = (): void => {
      activated = null;
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onOther, true);
    document.addEventListener('pointerdown', onOther, true);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onOther, true);
      document.removeEventListener('pointerdown', onOther, true);
    };
  }, []);

  useEffect(() => {
    const was = handled.current;
    handled.current = { page, route, left };
    const moved = was.page !== page;
    const opened = was.left !== left;
    // 同じ画面の中の「戻る」「進む」（1件・条件のちがうアドレスへ）
    const within = !moved && !opened && was.route !== route && scrollMemory.traversed;
    if (!moved && !opened && !within) return;
    const act = activated;
    activated = null;
    if (moved) say(name);
    // 「AIに聞く」の中から開いたときは、前にこの画面へ「戻る」で来ていても、いま開いたもの
    const traversed = !opened && scrollMemory.traversed;
    const restored = (): boolean => !opened && scrollMemory.restored;
    /**
     * 置く先。best は、ねらった所が見つかったか（見つからなければ、データが届いて描き終えたあとで、もう一度さがす）。
     * byReader は、来てから読む人がページを動かしたか（そのときは、見出しが見えないのは読む人が動かしたからなので、見せている所ではなく見出しへ）
     */
    const choose = (byReader: boolean): { to: HTMLElement | null; best: boolean } => {
      if (traversed) {
        const mark = scrollMemory.focusOf();
        const marked = mark ? markedInBand(mark) : undefined;
        if (marked) return { to: marked, best: true };
        if (restored()) {
          // 押せるものが見えていない所（ページの終わりの、文だけの所）でも、離れた見出しには置かない（次の Tab で、ページがいちばん上へ動く）
          const first = firstInBand() ?? firstInBand('h2, h3, h4, li, p, dd, td');
          if (first) return { to: first, best: !mark };
        }
      } else if (reveal && !restored()) {
        const el = document.getElementById(revealTarget(reveal));
        if (el) return { to: firstFocusable(el) ?? el, best: true };
      }
      const to = mainTarget();
      // 画面が自分で動かして、見出しが見えている所の外に出た：見出しに置くと、次の Tab でページがいちばん上へ戻ってしまう
      if (!byReader && to && to.id !== 'main' && !restored() && !inBand(to)) {
        const shown = shownTarget();
        if (shown) return { to: shown, best: true };
      }
      return { to, best: !!to && to.id !== 'main' };
    };
    let frame = 0;
    let still: (() => void) | null = null;
    let live = true;
    whenRestored(() => {
      still = whenStill(byReader => {
        const at = document.activeElement;
        // 「AIに聞く」の欄で押した・打っている：欄が自分でフォーカスを置く（閉じたら、開いた所へ戻す）
        if ((act?.inDock && !opened) || at?.closest('.dock')) return;
        // 本文の入れ物（#main）は、どの画面でも同じ要素なので、前の画面で置いたままなら、行き場を失ったのと同じ
        const gone = !at || at === document.body || at.id === 'main' || !at.isConnected || !!at.closest('.hdr, .tabbar');
        const lost = gone || (at === act?.el && !within) || (traversed && !inBand(at));
        if (!lost) return;
        const first = choose(byReader);
        if (!first.to) return;
        focusQuietly(first.to);
        if (first.best) return;
        // 見出しや開いた行は、データが届いてから描かれることがある。届いて落ち着いたとき、フォーカスがまだ置いた所にあれば、そこへ移す
        void whenDataQuiet().then(() => {
          if (!live) return;
          frame = requestAnimationFrame(() => {
            if (document.activeElement !== first.to) return;
            const next = choose(byReader);
            if (next.to && next.to !== first.to) focusQuietly(next.to);
          });
        });
      });
    });
    return () => {
      live = false;
      still?.();
      cancelAnimationFrame(frame);
      afterRestore = null;
    };
    // 画面が切り替わったとき・同じ画面の中で「戻る」「進む」を押したとき・「AIに聞く」の中から開いたときだけ（name と reveal は、そのときの値を使う）
  }, [page, route, left]);
}

/**
 * ページの題。お金の流れの項目のページは、項目の名前（item）を入れる（動きの一覧は、その名前）。事業・支出先は名前が読めたら名前を入れる（読めるまでは画面の名前だけ）。
 * 名前のファイルは、その画面が読むものと同じ（読み込みは1回だけ）。
 */
function useDocTitle(view: ViewId, arg: string, item: string | null): void {
  useEffect(() => {
    document.title = docTitle(view, view === 'search' ? parseSearchArg(arg).q : item);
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
  }, [view, arg, item]);
}

function Shell() {
  const { store, model } = useApp();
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
  // 1件や条件を指すアドレスのまま、メニューでその画面を押したら（store の bareN）、別のページとして扱う。
  // 申請の準備は、制度の無いとき（準備の記録の一覧）と、1つの制度の準備とで、別のページ
  const list = st.view === 'apply' && !applyTarget(model.programs, st.arg, st.applyId).p;
  // 政策の動きは、ふだんのページと、動きの一覧とで、別のページ（条件を変えても、同じ一覧のページのまま）
  const moves = st.view === 'updates' && updatesPageOf(model, st.arg, st.today).kind === 'list';
  const page = PAGE_PER_ARG.has(st.view) ? route : list ? 'apply:list' : moves ? 'updates:list' : `${st.view}:${st.bareN}`;
  useScrollPlace(route, page);
  // お金の流れの項目のページは、項目の名前を題にし、着いたことを読み上げる。動きの一覧も、その名前で
  const item = st.view === 'flow' ? flowTitle(model.budget, argText(st.arg)) : moves ? MOVES_LIST : null;
  useDocTitle(st.view, st.arg, item);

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
  // 「AIに聞く」をとなりに開く・閉じるときも。動かさずに閉じたら、開く前とちょうど同じ位置に（state/dockHold.ts）
  const dockHold = useRef<DockHold | null>(null);
  useEffect(() => {
    const h = holdOnDock(store, {
      hold: () => holdPlace(true),
      at: () => ({ y: window.scrollY, height: document.documentElement.scrollHeight }),
      to: y => window.scrollTo({ top: y, behavior: 'instant' }),
      frame: fn => {
        const id = requestAnimationFrame(fn);
        return () => cancelAnimationFrame(id);
      },
      input: fn => {
        for (const t of USER_INPUT) window.addEventListener(t, fn, { capture: true, passive: true });
        return () => {
          for (const t of USER_INPUT) window.removeEventListener(t, fn, true);
        };
      }
    });
    dockHold.current = h;
    return () => {
      h.stop();
      dockHold.current = null;
    };
  }, [store]);
  useLayoutEffect(() => dockHold.current?.flush(), [st.dock]);
  // 読み終えた行が、いまの時点の場所へ移るときも（state/stayRows.ts）
  useEffect(
    () =>
      moveRowsWith(move => {
        const back = holdPlace();
        flushSync(move);
        back();
      }),
    []
  );

  // 1件の動き・1つの制度・ウォッチの1件を指して開いたときは、画面を描いたあとで、それが見える位置まで動かす。
  // ウォッチの1件にはフォーカスも移し、しばらく枠を付けて、どれのことか分かるようにする
  // （「AIに聞く」の欄で押した・打っているときは、枠だけ。フォーカスは欄に残し、続けて聞けるように）
  // 「戻る」「進む」・読み直しで離れたときの位置へ戻したときは、そのアドレスの1件には動かさない（読んでいた所を見せる）。
  // そのあとに画面の中で押したもの（「前回からの動き」の行など。reveal.arrived が付かない）には、動かす。
  // 動かしはじめたあとも、ページが落ち着くまで、その1件の位置を追う（足した行の書体があとから届いて、上の行の高さが変わるなど：
  // components/reveal.ts）。読む人が操作したら、そこでやめる。ほかの1件を見せるとき・画面を離れるときも、やめる
  const reveal = st.reveal;
  useEffect(() => {
    if (!reveal || (reveal.arrived && scrollMemory.restored)) return;
    let stop: (() => void) | null = null;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(revealTarget(reveal));
      if (!el) return;
      const smooth = reveal.kind !== 'prog' && !prefersReducedMotion();
      const asking = !!document.activeElement?.closest('.dock');
      stop = revealElement(el, { smooth, focus: reveal.kind === 'watch' && !asking, mark: reveal.kind === 'watch' || reveal.kind === 'jg' });
    });
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [reveal]);

  // 「このサイトについて」の節を指して開いたとき（#about/<節の id>）は、節の中のたたんだ本文を開き、その節まで動かし、フォーカスを移す。
  // ほかの画面（申請の準備など）は、この形でリンクする。「戻る」「進む」で離れたときの位置へ戻したときは、動かさない
  const section = st.view === 'about' ? aboutSectionOf(argText(st.arg)) : null;
  useEffect(() => {
    if (!section || scrollMemory.restored) return;
    const frame = requestAnimationFrame(() => showAboutSection(section, !prefersReducedMotion()));
    return () => cancelAnimationFrame(frame);
  }, [section]);

  // 画面が切り替わったら、画面の名前を読み上げ、フォーカスを本文へ（上の「見せる」の動きのあとに置く）
  useViewArrival(page, st.view === 'apply' ? '' : route, item ?? VIEW_NAMES[st.view], reveal, st.dockLeft);

  // 知らない画面の名前のアドレス（#なにか）では、ホームを出し、その上に「その画面は、このサイトにありません」と1行（アドレスは書きかえない）
  const unknown = useSyncExternalStore(subscribeHash, () => unknownView(window.location.hash));

  return (
    <>
      <Header view={st.view} dock={st.dock} changes={changes} onToggleDock={() => store.setDock(!st.dock, true)} />
      <div className={st.dock ? 'shell dock-open' : 'shell'} id="shell">
        <div className="col">
          <main className="main" id="main">
            {st.view === 'home' && <NotHereLine target={unknownViewTarget(unknown)} />}
            <ViewBoundary resetKey={route} atHome={st.view === 'home'}>
              <View />
            </ViewBoundary>
          </main>
          <SiteFoot
            view={st.view}
            collectedAt={model.data.updates.generatedAt}
            today={st.today}
            before={(st.view === 'home' || st.view === 'flow') && <HomeFootBefore />}
            after={(st.view === 'home' || st.view === 'flow') && <HomeFootAfter />}
          />
        </div>
        <Dock />
      </div>
      <Scrim />
      <TabBar view={st.view} dock={st.dock} onOpenDock={() => store.setDock(true, true)} />
      {/* 見えない「お知らせ」の欄：画面の名前、「もっと見る」で足した件数など（components/viewFocus.ts の say） */}
      <p className="sr" id={SAY_ID} role="status" aria-live="polite" aria-atomic="true" />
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
        <div className="col">
          <main className="main" id="main">
            {boot.status === 'loading' ? (
              <div className="state" role="status">
                <p>データを読み込んでいます…</p>
                <LongWaitNote text={BOOT_WAIT} />
              </div>
            ) : (
              <div className="state" role="alert">
                <h1>データを読み込めませんでした</h1>
                <P>通信の状態を確かめて、もう一度お試しください。しばらくしても直らないときは、データの更新中かもしれません。</P>
                {boot.failures.length > 0 && (
                  <ul className="state-list">
                    {boot.failures.map(f => (
                      <li key={f.path}>
                        <Ja text={dataName(f.path)} />
                      </li>
                    ))}
                  </ul>
                )}
                <button className="btn" type="button" onClick={onRetry}>
                  もう一度読み込む
                </button>
              </div>
            )}
          </main>
          <SiteFoot view={view} />
        </div>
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
        const model = buildModel(data, live.services.model, Date.now());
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
    /** 締切の時刻を過ぎた制度が出たら（lib/timeUp.ts）、印を付けた model に入れかえる。開いたままのタブで「きょう」が締切のままにならないように */
    let stopMoments = (): void => undefined;
    const checkMoments = (): void => {
      if (live && !sameTimeUp(live.services.model.programs, stampTimeUp(live.data.programs, Date.now()))) show(live.data);
    };
    loadData(ctl.signal, { onLate }).then(
      data => {
        if (ctl.signal.aborted) return;
        try {
          const model = buildModel(data, undefined, Date.now());
          const store = new AppStore(model, browserEnv, { retryFile });
          // サーバーの場所（VITE_YUKUE_API）があればサーバーのAIが答え、なければ（AIにつながらないときも）かんたん応答が答える
          const api = apiBase();
          const provider = api ? createRemoteProvider({ base: api, fallback: createLocalProvider() }) : createLocalProvider();
          const chat = new ChatController(store, provider, prefersReducedMotion);
          live = { data, services: { store, chat, model } };
          setBoot({ status: 'ready', services: live.services });
          stopMoments = watchMomentsInBrowser(checkMoments, t => nextDeadlineMoment(data.programs, t));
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
    return () => {
      ctl.abort();
      stopMoments();
    };
  }, [attempt]);

  return (
    <>
      <IconSprite />
      {/* 画面全体の受け皿：ナビ・本文・「AIに聞く」・下のメニューのどこで止まっても、白い画面にせず、出口を出す */}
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
