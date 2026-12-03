/** 上のナビと、スマホ（と、文字のナビが入りきらない幅）の下のタブ。 */
import type { ViewId } from '../content.ts';
import { Ic, Seal } from './Icons.tsx';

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

const NAV: readonly (readonly [ViewId, string])[] = [
  ['home', 'ホーム'],
  ['flow', 'お金の流れ'],
  ['updates', '政策の動き'],
  ['find', '制度をさがす'],
  ['watch', 'ウォッチ'],
  ['connect', 'AIとつなぐ']
];

const current = (view: ViewId, v: ViewId): 'page' | undefined => (view === v ? 'page' : undefined);

export function Header({ view, dock, changes = 0, onToggleDock }: NavProps) {
  return (
    <header className="hdr">
      <div className="hdr-in">
        <a className="brand" href="#home" aria-label="ゆくえ ホーム">
          <Seal />
          <span className="brand-name">ゆくえ</span>
          <span className="brand-tag">仮称</span>
        </a>
        <nav className="nav" aria-label="メイン">
          {NAV.map(([v, name]) => (
            <a key={v} href={`#${v}`} aria-current={current(view, v)}>
              {name}
              {v === 'watch' && changes > 0 && (
                <span className="nav-n">
                  {changes}
                  <span className="sr">件の変化</span>
                </span>
              )}
            </a>
          ))}
        </nav>
        <div className="hdr-act">
          {/* どの画面からも「さがす」へ行けるようにする（どの幅でもアイコンだけ） */}
          <a className="hdr-link hdr-ico" href="#search" aria-current={current(view, 'search')} aria-label="さがす" title="さがす">
            <Ic name="search" />
          </a>
          {/* 文字のナビが入りきらない幅では、ウォッチは目のアイコンにし、変化があれば点を付ける */}
          <a
            className="hdr-link m-only"
            href="#watch"
            aria-current={current(view, 'watch')}
            aria-label={changes > 0 ? `ウォッチ（${changes}件の変化）` : 'ウォッチ'}
          >
            <Ic name="eye" />
            {changes > 0 && <i className="nav-dot" />}
          </a>
          <a className="hdr-link m-only" href="#connect" aria-current={current(view, 'connect')} aria-label="AIとつなぐ">
            <Ic name="plug" />
          </a>
          <a className="hdr-link" href="#about" aria-current={current(view, 'about')} aria-label="このサイトについて">
            <Ic name="note" />
            <span>このサイトについて</span>
          </a>
          <a className="hdr-link" href="#me" aria-current={current(view, 'me')} aria-label="マイページ">
            <Ic name="user" />
            <span>マイページ</span>
          </a>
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
      <a href="#home" aria-current={current(view, 'home')}>
        <Ic name="home" />
        ホーム
      </a>
      <a href="#flow" aria-current={current(view, 'flow')}>
        <Ic name="flow" />
        流れ
      </a>
      <a href="#updates" aria-current={current(view, 'updates')}>
        <Ic name="pulse" />
        動き
      </a>
      <a href="#find" aria-current={current(view, 'find')}>
        <Ic name="search" />
        制度
      </a>
      <button type="button" disabled={!onOpenDock} onClick={onOpenDock}>
        <Ic name="spark" />
        AIに聞く
      </button>
    </nav>
  );
}
