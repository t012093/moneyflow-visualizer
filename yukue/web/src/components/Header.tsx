/**
 * 上のメニューと、電話の幅の下のメニュー。どちらも、ことばで書く（印は虫めがねだけ）。
 * 項目と名前は content.ts（NAV_*）、どこに「いまここ」の印を付けるかは lib/nav.ts、幅ごとの形は styles.css の .hdr と .tabbar：
 *   900px から    … お金の流れ・政策の動き・制度をさがす・ウォッチ・マイページ・虫めがね・AIに聞く
 *   680〜899px    … 同じ並びで、はじめの3つを短く（流れ・動き・制度。読み上げの名前は同じ）
 *   679px まで    … 上は、虫めがね・ウォッチ・マイページだけ。ホーム・流れ・動き・制度・AIに聞くは、下のメニュー（TabBar）
 * さがす：虫めがねで、さがす画面を開く（欄にすぐ打てる）。さがす画面では、その欄へ移る。「/」のキーも同じ。
 * いちばん最初に Tab で止まるのは「本文へ」のリンク（フォーカスしたときだけ見える）。押すと、画面の見出しへフォーカスを移す（アドレスは変えない）。
 */
import { useEffect, useRef, type MouseEvent } from 'react';
import { NAV_HOME, NAV_MAIN, NAV_SEARCH, SITE_NAME, type NavItem, type ViewId } from '../content.ts';
import { countLabel, localBoxId, navCurrent, slashAction } from '../lib/nav.ts';
import { routeHref } from '../state/route.ts';
import { Ic, Mark, TabIcon } from './Icons.tsx';
import { focusQuietly, inBand, mainTarget } from './viewFocus.ts';

interface NavProps {
  view: ViewId;
  /** 「AIに聞く」を開いているか */
  dock: boolean;
  /** ウォッチの、前回見たときからの変化の数（データの読み込み中は無し） */
  changes?: number;
  /** データの読み込みが済むまでは undefined（ボタンは押せない） */
  onToggleDock?: () => void;
  onOpenDock?: () => void;
}

/** 画面のさがす欄へ移る（打ってあることばは選んでおき、すぐ打ち直せるようにする） */
function focusBox(id: string): boolean {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLInputElement)) return false;
  el.focus();
  el.select();
  return true;
}

/** 虫めがね：さがす画面を開くリンク。さがす画面では、その欄へ移るボタン */
function SearchLink({ view }: { view: ViewId }) {
  const box = localBoxId(view);
  return box ? (
    <button className="hdr-link hdr-mag" type="button" onClick={() => focusBox(box)} aria-label="この画面のさがす欄へ移る" aria-keyshortcuts="/" title="さがす欄へ（/）">
      <Ic name="search" />
    </button>
  ) : (
    <a className="hdr-link hdr-mag" href={routeHref(NAV_SEARCH.view)} aria-label={NAV_SEARCH.label} aria-keyshortcuts="/" title="さがす（/）">
      <Ic name="search" />
    </a>
  );
}

/** メニューのことば。せまい幅では、long の部分だけを隠す（読み上げには残る） */
function Words({ item }: { item: NavItem }) {
  const { before = '', after = '' } = item.long ?? {};
  const kept = item.label.slice(before.length, item.label.length - after.length);
  return (
    <>
      {before && <span className="nav-long">{before}</span>}
      {kept}
      {after && <span className="nav-long">{after}</span>}
    </>
  );
}

/** メニューの1つ。ウォッチには、前回見たときからの変化の数を付ける（無ければ付けない） */
function NavLink({ item, view, changes, className }: { item: NavItem; view: ViewId; changes: number; className?: string }) {
  return (
    <a className={className} href={routeHref(item.view)} aria-current={navCurrent(view, item.view)}>
      <Words item={item} />
      {item.view === 'watch' && changes > 0 && (
        <span className="nav-n">
          {countLabel(changes)}
          <span className="sr">件の変化</span>
        </span>
      )}
    </a>
  );
}

/** 「/」のキーで、さがす欄へ（文字を打つ欄の中、修飾キーつき、変換中は何もしない） */
function useSlashKey(view: ViewId): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const act = slashAction(e, e.target instanceof HTMLElement ? e.target : null, view);
      if (!act) return;
      e.preventDefault();
      const box = localBoxId(view);
      if (act === 'box' && box) focusBox(box);
      else window.location.hash = routeHref(NAV_SEARCH.view);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);
}

/**
 * 「本文へ」：画面の見出し（画面が変わったときにフォーカスを移すのと同じ所。components/viewFocus.ts の mainTarget）へフォーカスを移す。
 * アドレスの # は画面の切り替えに使っているので、変えない。見出しが見えていなければ、見える所まで動かす
 */
function skipToMain(e: MouseEvent<HTMLAnchorElement>): void {
  e.preventDefault();
  const to = mainTarget();
  if (!to) return;
  focusQuietly(to);
  if (!inBand(to)) to.scrollIntoView({ block: 'start' });
}

export function Header({ view, dock, changes = 0, onToggleDock }: NavProps) {
  useSlashKey(view);
  const ref = useRef<HTMLElement>(null);

  // ページのいちばん上では、下の線を引かない（すぐ下が帯か、白い地のままの画面）。動かしたら、本文と分ける線を出す
  useEffect(() => {
    const on = (): void => {
      if (ref.current) ref.current.toggleAttribute('data-moved', window.scrollY > 2);
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  return (
    <header className="hdr" ref={ref}>
      <a className="skip" href="#main" onClick={skipToMain}>
        本文へ
      </a>
      <div className="hdr-in">
        <a className="brand" href={routeHref('home')} aria-label={`${SITE_NAME} ホーム`}>
          <Mark />
          <span className="brand-name">{SITE_NAME}</span>
        </a>
        <nav className="nav" aria-label="メイン">
          {NAV_MAIN.map(n => (
            <NavLink key={n.view} item={n} view={view} changes={changes} />
          ))}
        </nav>
        <div className="hdr-act">
          <SearchLink view={view} />
          {/* 電話の幅では、下のメニューに入らないウォッチとマイページを、ここに */}
          {NAV_MAIN.filter(n => !n.tab).map(n => (
            <NavLink key={n.view} item={n} view={view} changes={changes} className="hdr-link hdr-watch" />
          ))}
          <button className="btn-ai" type="button" aria-expanded={dock} aria-controls="dock" disabled={!onToggleDock} onClick={onToggleDock}>
            AIに聞く
          </button>
        </div>
      </div>
    </header>
  );
}

export function TabBar({ view, onOpenDock }: NavProps) {
  return (
    <nav className="tabbar" aria-label="メイン（下部）">
      {[NAV_HOME, ...NAV_MAIN].map(
        n =>
          n.tab && (
            <a key={n.view} href={routeHref(n.view)} aria-current={navCurrent(view, n.view)}>
              <TabIcon name={n.tab.icon} />
              {n.tab.name}
            </a>
          )
      )}
      <button type="button" disabled={!onOpenDock} onClick={onOpenDock}>
        <TabIcon name="ask" />
        AIに聞く
      </button>
    </nav>
  );
}
