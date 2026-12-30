/**
 * 読む人がいる所：画面が変わったとき・一覧に行を足したときの、フォーカスと読み上げ。
 *   ・say：画面に1つの、見えない「お知らせ」の欄（App.tsx の Shell が置く #ykSay。role="status"、polite）に、短い文を書く
 *   ・focusQuietly：要素にフォーカスを移す。スクロールは動かさない（位置は lib/scrollMemory.ts と、それぞれの画面が決める）。
 *     ふだんフォーカスを受けない要素（見出し・入れ物）は、そのときだけ受けられるようにする（離れたら元に戻す）
 *   ・focusInView：フォーカスを移し、行き先が見えている所からはみ出していれば、見える所までだけ動かす（「外す」「もどす」）
 *   ・mainTarget：本文の始まり（画面の見出し h1。申請の準備のように、読みはじめがその下の見出しなら、そこに data-start を付ける）。
 *     「本文へ」のリンクと、画面が変わったときのフォーカスの行き先
 *   ・focusAdded：「もっと見る」で足した行の最初へフォーカスを移し、足した件数を読み上げる
 */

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

/** 窓に残っているメニューの場所。低い窓では、本文といっしょに流れる（styles.css の max-height:480px）ので、数えない */
function barBox(sel: string): DOMRect | undefined {
  const el = document.querySelector(sel);
  return el && /^(?:sticky|fixed)$/.test(getComputedStyle(el).position) ? el.getBoundingClientRect() : undefined;
}

/** 本文のうち、いま見えている高さの範囲（上のメニューの下から、下のメニューの上まで） */
export function readingBand(): { top: number; bottom: number } {
  const hdr = barBox('.hdr');
  const tab = barBox('.tabbar');
  const top = hdr && hdr.height ? Math.max(0, hdr.bottom) : 0;
  const bottom = tab && tab.height ? Math.min(window.innerHeight, tab.top) : window.innerHeight;
  return { top, bottom: Math.max(top + 1, bottom) };
}

/** 見えている高さの範囲に、少しでも入っている要素か（幅の無い・隠した要素は false） */
export function inBand(el: Element, band = readingBand()): boolean {
  const r = el.getBoundingClientRect();
  // たたんだ欄（details）の中は、寸法があってもフォーカスを受けない
  if ((!r.width && !r.height) || el.checkVisibility?.() === false) return false;
  return r.bottom > band.top && r.top < band.bottom;
}

/** その要素か、その中で、最初にフォーカスを受ける（見えている）要素 */
export function firstFocusable(el: Element): HTMLElement | null {
  if (el instanceof HTMLElement && el.matches(FOCUSABLE) && el.getClientRects().length > 0) return el;
  for (const c of el.querySelectorAll<HTMLElement>(FOCUSABLE)) if (c.getClientRects().length > 0) return c;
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

/**
 * フォーカスを移し、そのまとまり（whole。無ければ要素そのもの）が、見えている所からはみ出していれば、見える所までだけ動かす。
 * 押したボタンごと、行が短くなる・長くなるとき（「外す」「もどす」）に：電話では行が画面より高いので、行き先が、画面の上や下の外になる
 */
export function focusInView(el: HTMLElement, whole: Element = el): void {
  focusQuietly(el);
  const r = whole.getBoundingClientRect();
  const band = readingBand();
  if (r.top < band.top || r.bottom > band.bottom) whole.scrollIntoView({ block: 'nearest' });
}

/** 本文の始まり：画面が印（data-start）を付けた見出しか、画面の見出し（h1）。見えているもの。無ければ本文の入れ物 */
export function mainTarget(): HTMLElement | null {
  const main = document.getElementById('main');
  if (!main) return null;
  for (const sel of ['[data-start]', 'h1']) for (const h of main.querySelectorAll<HTMLElement>(sel)) if (h.getClientRects().length > 0) return h;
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
