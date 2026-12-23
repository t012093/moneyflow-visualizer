/**
 * 上のナビと、スマホ（と、文字のナビが入りきらない幅）の下のタブ。
 * ナビの項目と名前は content.ts（NAV_*）、どこに「いまここ」の印を付けるかは lib/nav.ts。
 * さがす：広い幅ではヘッダーに入力欄、狭い幅では虫めがねのボタン（さがす画面を開き、欄にすぐ打てる）。
 * 自分のさがす欄を持つ画面（さがす・ホーム）では、ヘッダーに欄を重ねて出さず、その画面の欄へ移る虫めがねのボタンにする。「/」のキーでも欄へ移る。
 * 欄の中の案内は、ヘッダーもホームも同じ「ことばでさがす」。
 * いちばん最初に Tab で止まるのは「本文へ」のリンク（フォーカスしたときだけ見える）。押すと、画面の見出しへフォーカスを移す（アドレスは変えない）。
 */
import { useEffect, type FormEvent, type MouseEvent } from 'react';
import { NAV_ABOUT, NAV_MAIN, NAV_ME, NAV_PROJECTS, NAV_SEARCH, SITE_NAME, SITE_TAG, type NavItem, type ViewId } from '../content.ts';
import { plainSearchArg } from '../lib/search/arg.ts';
import { countLabel, localBoxId, navCurrent, slashAction } from '../lib/nav.ts';
import { routeHref } from '../state/route.ts';
import { Ic, Seal } from './Icons.tsx';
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

/** ヘッダーの入力欄の id */
const HEADER_Q = 'hdrQ';
/** さがす画面の欄の id */
const SEARCH_Q = localBoxId('search') ?? 'sxQ';

/** 画面のさがす欄へ移る（打ってあることばは選んでおき、すぐ打ち直せるようにする） */
function focusBox(id: string): boolean {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLInputElement)) return false;
  el.focus();
  el.select();
  return true;
}

/** さがす画面を開いた直後：画面が描かれるのを少し待ってから、欄へ移る */
function focusSearchBoxSoon(tries = 40): void {
  if (focusBox(SEARCH_Q) || tries <= 0) return;
  requestAnimationFrame(() => focusSearchBoxSoon(tries - 1));
}

/** 見えている要素か（幅によって CSS で隠しているものは false） */
const shown = (el: HTMLElement | null): el is HTMLElement => !!el && el.getClientRects().length > 0;

/** ヘッダーの「さがす」。広い幅は入力欄、狭い幅は虫めがね。自分の欄を持つ画面では、その欄へ移るボタン */
function HeaderSearch({ view }: { view: ViewId }) {
  const box = localBoxId(view);
  if (box)
    return (
      <button className="hdr-sx hdr-sx-to" type="button" onClick={() => focusBox(box)} aria-label="この画面のさがす欄へ移る" aria-keyshortcuts="/" title="さがす欄へ（/）">
        <Ic name="search" />
      </button>
    );

  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem('q');
    const words = input instanceof HTMLInputElement ? input.value : '';
    if (input instanceof HTMLInputElement) {
      input.value = '';
      input.blur();
    }
    window.location.hash = routeHref('search', plainSearchArg(words));
    // 開いたさがす画面の欄へ（ことばがあれば、結果の上の欄。続けて打ち直せる）
    focusSearchBoxSoon();
  };

  return (
    <>
      <form className="hdr-sx" role="search" onSubmit={onSubmit}>
        <label className="sr" htmlFor={HEADER_Q}>
          サイト全体をさがす
        </label>
        <button className="hdr-sx-go" type="submit" aria-label={NAV_SEARCH.label}>
          <Ic name={NAV_SEARCH.icon} />
        </button>
        <input
          className="hdr-sx-inp"
          id={HEADER_Q}
          name="q"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="ことばでさがす"
          aria-keyshortcuts="/"
        />
        <kbd className="hdr-sx-key" aria-hidden="true">
          /
        </kbd>
      </form>
      <a className="hdr-link hdr-sx-ico" href={routeHref('search')} aria-label={NAV_SEARCH.label} title="さがす（/）">
        <Ic name={NAV_SEARCH.icon} />
      </a>
    </>
  );
}

/** ヘッダーの右側のリンク（狭い幅ではアイコンだけ） */
function HeaderLink({ item, view, className = '' }: { item: NavItem; view: ViewId; className?: string }) {
  return (
    <a className={`hdr-link ${className}`.trim()} href={routeHref(item.view)} aria-current={navCurrent(view, item.view)} aria-label={item.label} title={item.label}>
      <Ic name={item.icon} />
      <span>{item.label}</span>
    </a>
  );
}

/** 「/」のキーで、さがす欄へ（文字を打つ欄の中、修飾キーつき、変換中は何もしない） */
function useSlashKey(view: ViewId): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const field = document.getElementById(HEADER_Q);
      const act = slashAction(e, e.target instanceof HTMLElement ? e.target : null, view, shown(field));
      if (!act) return;
      e.preventDefault();
      const box = localBoxId(view);
      if (act === 'box' && box) focusBox(box);
      else if (act === 'header' && field) field.focus();
      else window.location.hash = routeHref('search');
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
  const watch = NAV_MAIN.find(n => n.view === 'watch');
  const connect = NAV_MAIN.find(n => n.view === 'connect');
  return (
    <header className="hdr">
      <a className="skip" href="#main" onClick={skipToMain}>
        本文へ
      </a>
      <div className="hdr-in">
        <a className="brand" href={routeHref('home')} aria-label={`${SITE_NAME} ホーム`}>
          <Seal />
          <span className="brand-name">{SITE_NAME}</span>
          {SITE_TAG && <span className="brand-tag">{SITE_TAG}</span>}
        </a>
        <nav className="nav" aria-label="メイン">
          {NAV_MAIN.map(n => (
            <a key={n.view} href={routeHref(n.view)} aria-current={navCurrent(view, n.view)}>
              {n.label}
              {n.view === 'watch' && changes > 0 && (
                <span className="nav-n">
                  {countLabel(changes)}
                  <span className="sr">件の変化</span>
                </span>
              )}
            </a>
          ))}
        </nav>
        <div className="hdr-act">
          <HeaderSearch view={view} />
          {/* 事業と支出先は、どの画面からも1回で行けるようにする（お金の流れの下の画面） */}
          <HeaderLink item={NAV_PROJECTS} view={view} className="hdr-pj" />
          {/* 文字のナビが入りきらない幅では、ウォッチは目のアイコンにし、変化があれば点を付ける */}
          {watch && (
            <a
              className="hdr-link m-only"
              href={routeHref('watch')}
              aria-current={navCurrent(view, 'watch')}
              aria-label={changes > 0 ? `${watch.label}（${changes}件の変化）` : watch.label}
              title={watch.label}
            >
              <Ic name={watch.icon} />
              {changes > 0 && <i className="nav-dot" />}
            </a>
          )}
          {connect && (
            <a className="hdr-link m-only" href={routeHref('connect')} aria-current={navCurrent(view, 'connect')} aria-label={connect.label} title={connect.label}>
              <Ic name={connect.icon} />
            </a>
          )}
          <HeaderLink item={NAV_ABOUT} view={view} />
          <HeaderLink item={NAV_ME} view={view} />
          <button
            className="btn btn-ai"
            type="button"
            aria-expanded={dock}
            aria-controls="dock"
            disabled={!onToggleDock}
            onClick={onToggleDock}
          >
            <Ic name="spark" />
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
      {NAV_MAIN.filter(n => n.tab).map(n => (
        <a key={n.view} href={routeHref(n.view)} aria-current={navCurrent(view, n.view)}>
          <Ic name={n.icon} />
          {n.tab}
        </a>
      ))}
      <button type="button" disabled={!onOpenDock} onClick={onOpenDock}>
        <Ic name="spark" />
        AIに聞く
      </button>
    </nav>
  );
}
