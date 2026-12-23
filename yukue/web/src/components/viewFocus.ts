/**
 * 読む人がいる所：画面が変わったとき・一覧に行を足したときの、フォーカスと読み上げ。
 *   ・say：画面に1つの、見えない「お知らせ」の欄（App.tsx の Shell が置く #ykSay。role="status"、polite）に、短い文を書く
 *   ・focusQuietly：要素にフォーカスを移す。スクロールは動かさない（位置は lib/scrollMemory.ts と、それぞれの画面が決める）。
 *     ふだんフォーカスを受けない要素（見出し・入れ物）は、そのときだけ受けられるようにする（離れたら元に戻す）
 *   ・canTakeFocus：いまフォーカスを受けられる所か（たたんだ所の中・隠した所は、受けられない）
 *   ・shownHost：たたんだ所の中の要素の代わりに、見えているもの（その見出し）
 *   ・mainTarget：本文の始まり（画面の見出し h1。無ければ本文の入れ物）。「本文へ」のリンクと、画面が変わったときのフォーカスの行き先
 *   ・focusAdded：「もっと見る」で足した行の最初へフォーカスを移し、足した件数を読み上げる
 *   ・focusKept：行を取り除いたあと（ウォッチをやめた、など）、残った所の要素を、読む人が見ていた高さに置いて、フォーカスを移す
 *   ・placeRestored：いちばん新しい画面の切り替えで、「戻る」「進む」・読み込み直しで、読む人のいた所へ戻ったか（App.tsx がつなぐ）
 *   ・samePlacePress：押したリンクが、いま出しているアドレスそのものか（App.tsx が、ブラウザーに任せず、その画面のいちばん上へ戻す）
 *   ・arrivalKey：画面が来てページが止まるのを待っているあいだのキーを、どう扱うか（App.tsx の whenStill）
 */

import { parseRoute, unknownView } from '../state/route.ts';

/** キーボードでフォーカスを受ける要素 */
export const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** お知らせの欄の id（App.tsx の Shell が置く） */
export const SAY_ID = 'ykSay';

/** 同じ文が続いても読み上げるように、文の終わりに見えない空白を付けたり外したりする */
let flip = false;

/** 見えない「お知らせ」の欄に、短い文を書く（読み上げソフトが、いまの読み上げのあとで読む）。欄が無いとき（起動中）は何もしない */
export function say(text: string): void {
  const el = document.getElementById(SAY_ID);
  if (!el) return;
  flip = !flip;
  el.textContent = flip ? text : `${text} `;
}

/** 本文のうち、いま見えている高さの範囲（上の帯の下から、下のタブの上まで） */
export function readingBand(): { top: number; bottom: number } {
  const hdr = document.querySelector('.hdr')?.getBoundingClientRect();
  const tab = document.querySelector('.tabbar')?.getBoundingClientRect();
  const top = hdr && hdr.height ? Math.max(0, hdr.bottom) : 0;
  const bottom = tab && tab.height ? Math.min(window.innerHeight, tab.top) : window.innerHeight;
  return { top, bottom: Math.max(top + 1, bottom) };
}

/** 見えている高さの範囲に、少しでも入っている要素か（幅の無い・隠した要素は false） */
export function inBand(el: Element, band = readingBand()): boolean {
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return false;
  return r.bottom > band.top && r.top < band.bottom;
}

/**
 * 要素を隠している、たたんだ所（開いていない details）。いくつも重なっていれば、いちばん外側（見えているのは、その見出しだけ）。
 * たたんだ所の見出し（summary）とその中は、隠れていない。無ければ null
 */
function hidingFold(el: Element): HTMLDetailsElement | null {
  let out: HTMLDetailsElement | null = null;
  for (let d = el.parentElement?.closest('details') ?? null; d; d = d.parentElement?.closest('details') ?? null) {
    if (!d.open && !d.querySelector(':scope > summary')?.contains(el)) out = d;
  }
  return out;
}

/**
 * いまフォーカスを受けられる所にある要素か。たたんだ所（開いていない details）の中・inert の中・見えなくした要素（visibility）は、
 * 受けられない（focus を呼んでも何も起きず、フォーカスの行き場が無くなる）。たたんだ所の中の要素は、ブラウザーによっては四角
 * （getClientRects）を持ったままなので、四角だけでは見分けられない
 */
export function canTakeFocus(el: Element): boolean {
  return el.getClientRects().length > 0 && !el.closest('[inert]') && !hidingFold(el) && getComputedStyle(el).visibility === 'visible';
}

/** 要素の代わりに見えているもの：たたんだ所の中の要素なら、その見出し（開いてから押したリンクも、「戻る」と、たたんだ所の中にある）。ほかは、そのまま */
export function shownHost(el: HTMLElement): HTMLElement {
  return hidingFold(el)?.querySelector<HTMLElement>(':scope > summary') ?? el;
}

/** その要素か、その中で、最初にフォーカスを受ける（見えている）要素 */
export function firstFocusable(el: Element): HTMLElement | null {
  if (el instanceof HTMLElement && el.matches(FOCUSABLE) && canTakeFocus(el)) return el;
  for (const c of el.querySelectorAll<HTMLElement>(FOCUSABLE)) if (canTakeFocus(c)) return c;
  return null;
}

/** フォーカスを移す（スクロールは動かさない）。ふだんフォーカスを受けない要素は、そのときだけ受けられるようにする */
export function focusQuietly(el: HTMLElement): void {
  if (!el.matches(FOCUSABLE) && !el.hasAttribute('tabindex')) {
    el.setAttribute('tabindex', '-1');
    el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
  }
  el.focus({ preventScroll: true });
}

/** 本文の始まり：画面の見出し（h1。見えているもの）。無ければ本文の入れ物 */
export function mainTarget(): HTMLElement | null {
  const main = document.getElementById('main');
  if (!main) return null;
  for (const h of main.querySelectorAll<HTMLElement>('h1')) if (h.getClientRects().length > 0) return h;
  return main;
}

/**
 * 「もっと見る」のあと：足した行の最初（row の中で最初にフォーカスを受ける要素）へフォーカスを移し、足した件数を読み上げる。
 * スクロールは動かさない。ただし、キーボードで押したとき（byKey）に、その行が見えている所の外にあれば、見える所までだけ動かす
 * （ボタンのすぐ下に行が出るので、ふつうは見えている。指やマウスで押したときは、読んでいる所を動かさない）
 */
export function focusAdded(row: Element | null | undefined, added: number, byKey: boolean): void {
  const to = row ? firstFocusable(row) : null;
  if (to) {
    to.focus({ preventScroll: true });
    if (byKey && !inBand(to)) to.scrollIntoView({ block: 'nearest' });
  }
  if (added > 0) say(`${added.toLocaleString('ja-JP')}件を追加しました`);
}

/** 上の帯とのあき（px）。見えている高さの外にある要素を入れるときは、上の端をここに置く（components/reveal.ts の、高い要素の止まる所と同じ） */
export const KEEP_GAP = 16;

/**
 * 行を取り除いたあと、残った所の入れ物（見せたい所までの高さ height）の上の端を置く高さ（画面の上から）：取り除く前に読む人が見ていた高さ was。
 * そこでは見えている高さ（band）からはみ出すなら、中に入るいちばん近い所（上へ外れるなら、上の帯の 16px 下。下へ外れるなら、
 * 見せたい所の下の端が見えている高さの下に来る所。それでも入らない高い要素は、上の帯の 16px 下）
 */
export function keptTop(was: number, height: number, band: { top: number; bottom: number }): number {
  if (was >= band.top && was + height <= band.bottom) return was;
  const lo = band.top + KEEP_GAP;
  if (was < band.top) return lo;
  return Math.max(lo, band.bottom - height);
}

/**
 * 行を取り除いたあと（描き終えてから呼ぶ）：box（残った所の入れ物）の上の端が、取り除く前に見ていた高さ was に来るように置き、
 * to（box の中の見出し）にフォーカスを移す。box の上の端から to の下の端までが、見えている高さに入る所に置く（keptTop：box の上の端が
 * 上の帯に隠れて、カードが途中から始まって見えることはない）。ページは一度に動かす（なめらかにはしない：読む人の見ている所をずらさない）。
 * ページの端では、端で止まる
 */
export function focusKept(box: HTMLElement, was: number, to: HTMLElement = box): void {
  const top = box.getBoundingClientRect().top;
  const d = top - keptTop(was, to.getBoundingClientRect().bottom - top, readingBand());
  if (Math.abs(d) >= 1) window.scrollBy({ top: d, behavior: 'instant' });
  focusQuietly(to);
}

/** いちばん新しい画面の切り替えで、読む人のいた所へ戻ったか（App.tsx が lib/scrollMemory.ts の returned をつなぐ。つなぐ前は false） */
let restoredNow: () => boolean = () => false;

/** App.tsx が、位置を覚える仕組みをつなぐ */
export function linkPlaceRestored(f: () => boolean): void {
  restoredNow = f;
}

/**
 * いちばん新しい画面の切り替えで、「戻る」「進む」・読み込み直しで、読む人のいた所へ戻ったか（いちばん上で離れたなら、いちばん上）。
 * そのときは、画面が自分で見せたい所（お金の流れの項目の図など）へは動かさない（読んでいた所と、開いた行を見せる）
 */
export const placeRestored = (): boolean => restoredNow();

/** 押したリンクと、押し方（MouseEvent と、押したリンクの要素から） */
export interface LinkPress {
  /** 押したボタン（0 が、ふつうの押し方） */
  button: number;
  /** Ctrl・⌘・Shift・Alt を押しながらか */
  modified: boolean;
  /** ほかの受け手が、もう扱ったか（defaultPrevented） */
  prevented: boolean;
  /** リンクの target（新しいタブ・窓で開くなら、ブラウザーのまま） */
  target: string;
  /** ダウンロードのリンクか */
  download: boolean;
  /** リンクの行き先（解決した URL） */
  href: string;
}

/** アドレスの # 以下が指す画面とそのさき（state/route.ts の parseRoute）。知らない画面の名前（ホームを出して、ないと1行言う：unknownView）なら null */
function knownRoute(hash: string): string | null {
  if (unknownView(hash) != null) return null;
  const r = parseRoute(hash);
  return `${r.view}/${r.arg}`;
}

/**
 * 押したリンクが、いま出しているアドレスそのもの（同じ画面の同じそのさき。#home と # の無いアドレスも同じ）を指しているか。
 * そのときブラウザーに任せると、履歴の項目を、state の空のものに置きかえ（覚えた位置や一覧の範囲が消える）、hashchange も起きないので、
 * 何も起きないように見える。修飾キー付き・ふつう以外のボタン・新しいタブや窓で開くリンク・ダウンロード・ほかの受け手が扱ったものは、
 * ブラウザーのまま（false）
 */
export function samePlacePress(p: LinkPress, here: string): boolean {
  if (p.button !== 0 || p.modified || p.prevented || p.download) return false;
  if (p.target && p.target !== '_self') return false;
  let to: URL;
  let at: URL;
  try {
    to = new URL(p.href, here);
    at = new URL(here);
  } catch {
    return false;
  }
  if (to.origin !== at.origin || to.pathname !== at.pathname || to.search !== at.search) return false;
  if (to.hash === at.hash) return true;
  const a = knownRoute(to.hash);
  return a != null && a === knownRoute(at.hash);
}

/**
 * 画面が来て、ページが止まるのを待っているあいだの、読む人の操作（App.tsx の whenStill）：
 *   ・'reader'：ページを動かす操作（ホイール・指・ポインター・ページを動かすキー）。待つのをやめ、読む人に任せる
 *   ・'early'：ページを動かさないキー（Tab・Enter など）。いまフォーカスを置き（Tab は、そこから先へ進む）、止まるまで見つづける
 *   ・'none'：それだけでは何もしないキー（Shift・Ctrl などの修飾キー）。待ちつづける
 * key は、キーのとき KeyboardEvent の key（キーでない操作は null）
 */
export function arrivalKey(key: string | null): 'reader' | 'early' | 'none' {
  if (key == null || SCROLL_KEYS.has(key)) return 'reader';
  return BARE_KEYS.has(key) ? 'none' : 'early';
}

/** ページを動かすキー（フォーカスを移す Tab などは、ページを動かさない） */
const SCROLL_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Spacebar']);

/** それだけでは何もしないキー（修飾キーと、切りかえのキー） */
const BARE_KEYS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'Super', 'Hyper', 'Fn', 'FnLock', 'CapsLock', 'NumLock', 'ScrollLock', 'Symbol', 'SymbolLock', 'Unidentified', 'Process', 'Dead']);
