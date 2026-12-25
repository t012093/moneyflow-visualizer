/**
 * 画面の中の1つの要素まで動かして見せる（ほかの画面から「この件」を開いたときなど）。
 * 止まる所（revealTop）：本文の見えている高さ（上のメニューの下から、下のメニューの上まで：viewFocus.ts の readingBand）より低い要素は、
 * その高さの真ん中に。高い要素は、上の端を上のメニューの 16px 下に（スマホで、上が画面の外に切れないように）。ページの端では、端で止まる。
 * 動かしはじめたあとも、ページが止まって中身が落ち着くまで、コマごとに行き先を測り直し、変わったら、そこへ動かし直す（followStep）。
 * 一覧のうしろのほうまで行を足して動かすときは、足した行の文字の書体があとから届き、上の行の高さが変わる（狭い画面ほど、
 * 折り返しが変わって大きくずれる）。なめらかに動かしている途中は、ブラウザーのスクロールの固定も効かないので、
 * はじめに決めた位置のままでは、その要素を通り過ぎて止まってしまう。
 * 追っているあいだは、ブラウザーのスクロールの固定（overflow-anchor）を止める。固定は、見えている所の最初の要素（見せた要素の中の
 * 行のこともある）を止めようとして、書体が届いたときにページを数 px 動かし、見せた要素の位置をずらす（位置は、ここで決める）。
 * 止めるのは html と body の両方（Chrome は、ページ全体の固定を body の指定で止める。html だけでは止まらず、390px の幅で
 * 「この動き」の節の中の行が縮んだとき、ページが 21px 上へずれた）。
 * 読む人がホイール・指・ポインター・キーを使ったら、そこでやめる（読む人の動きと取り合わない）。なめらかに動かしている途中なら、
 * その動きもそこで止める（Chrome は、ホイールを回しても、なめらかな動きを止めずに行き先まで動かしつづける）。
 */
/// <reference path="../env.d.ts" />
// ↑ __YUKUE_FONTS__ の宣言（テストの型の確かめでも読むように）
import { focusQuietly, readingBand } from './viewFocus.ts';

const MARK_MS = 2400;

/** 高い要素の上の端と、上のメニューとのあき（px） */
export const REVEAL_GAP = 16;

/** 見えている高さから引く余り（px）。見えている高さからこれを引いた高さより高い要素は、上の端に合わせる */
const ROOM_SLACK = 24;

/**
 * ページが止まったとみなす、行き先に着いてから、位置も行き先も書体の数も変わらないコマの数。
 * ブラウザーは、足した行の書体を、描いてから数コマのうちに取りに行く（そのあいだ document.fonts の status は、まだ 'loaded'）。
 * 画面が書体の決まり（@font-face）をあとから入れたときも同じ。それより長く待ってから、書体を取りに行っていないかを見る
 */
export const REVEAL_REST_FRAMES = 12;

/** 読む人の操作。どれかが来たら、動かすのをやめる */
const READER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** いま追っている数（追っているあいだ、ページのスクロールの固定を止める。重なっても、最後の1つがやめたときに戻す） */
let following = 0;

/** ページ全体のスクロールの固定を決める要素 */
const anchorRoots = (): HTMLElement[] => [document.documentElement, document.body].filter((e): e is HTMLElement => !!e);

/** ページ全体のスクロールの固定を止める。返す関数を呼ぶと戻す（重ねて止めたときは、最後の1つが戻したとき） */
export function pauseAnchoring(): () => void {
  if (following++ === 0) for (const e of anchorRoots()) e.style.overflowAnchor = 'none';
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    if (--following > 0) return;
    for (const e of anchorRoots()) {
      e.style.overflowAnchor = '';
      if (!e.getAttribute('style')) e.removeAttribute('style');
    }
  };
}

/** 見せる要素と、ページのいまのようす（どれも px） */
export interface RevealBox {
  /** 要素の上の端（画面の上から。getBoundingClientRect().top） */
  top: number;
  height: number;
  /** いまのスクロールの位置 */
  scrollY: number;
  /** 本文の見えている高さの範囲（上のメニューの下から、下のメニューの上まで） */
  band: { top: number; bottom: number };
  /** いちばん下までスクロールしたときの位置 */
  maxScroll: number;
}

/** 要素を見せるスクロールの位置：低い要素は見えている高さの真ん中に、高い要素は上の端を上のメニューの 16px 下に（ページの端では、端で止まる） */
export function revealTop(b: RevealBox): number {
  const room = b.band.bottom - b.band.top - ROOM_SLACK;
  const shift = b.height > room ? b.top - (b.band.top + REVEAL_GAP) : b.top + b.height / 2 - (b.band.top + b.band.bottom) / 2;
  // 丸めない（なめらかに動かしている途中の位置は小数のことがあり、丸めると、同じ行き先が 1px ずつ行き来して見える）
  return Math.min(Math.max(0, b.scrollY + shift), Math.max(0, b.maxScroll));
}

/** 見せている途中のようす（コマごとに followStep で進める） */
export interface Follow {
  /** 向かっている行き先（スクロールの位置） */
  to: number;
  /** 前のコマのスクロールの位置 */
  y: number;
  /** 位置も行き先も書体の決まりの数も変わらなかった、続けてのコマの数 */
  still: number;
  /** 行き先に着いたか */
  arrived: boolean;
  /** 前のコマの、ページの書体の決まりの数（document.fonts.size。変わったら、落ち着くまで数えなおす） */
  faces: number;
}

/** 動かしはじめたときのようす（to へ動かしはじめた直後の位置 y で。すぐに着く動かし方なら、もう着いている） */
export function followStart(to: number, y: number, faces = 0): Follow {
  return { to, y, still: 0, arrived: Math.abs(y - to) < 1, faces };
}

/**
 * 1コマぶん進める。now は、測り直した行き先（want）・いまの位置（y）・書体が落ち着いたか（fontsIdle：取りに行っているものが無く、
 * 書体を配るビルドなら、書体の決まりも入っている）・書体の決まりの数（faces）。
 *   ・行き先が変わった（上の中身の高さが変わった・ページが短くなった）：そこへ動かし直す（move）
 *   ・行き先に着いたあとで、行き先は同じなのに、位置が行き先から 1px 以上離れた：読む人か、ほかの仕組みが動かした。
 *     取り合わずにやめる（done）。行き先のまわり 1px の中の動きは、まだ自分の動き（なめらかな動きは、小数の行き先の 1px 手前を
 *     通ってから、丸めた所まで、もう 1px 動く。それを読む人の動きとすると、書体が届く前にやめてしまい、届いたときにスクロールの
 *     固定がページを動かす）
 *   ・着いて REVEAL_REST_FRAMES コマ、位置も書体の決まりの数も変わらず、書体も落ち着いている：落ち着いた（done）
 *   ・着く前に、REVEAL_REST_FRAMES コマ動かなかった：ブラウザーが、なめらかな動きを途中でやめた（動かしている途中で書体の決まりが
 *     入ったときなど）。同じ行き先へ、もう一度動かす（move）。着く前に止まっても、落ち着いたとはしない
 *   ・それ以外は待つ（wait。なめらかに動かしている途中・書体が届くのを待っている）
 */
export function followStep(f: Follow, now: { want: number; y: number; fontsIdle: boolean; faces: number }): { f: Follow; act: 'move' | 'wait' | 'done' } {
  if (Math.abs(now.want - f.to) >= 1) return { f: { to: now.want, y: now.y, still: 0, arrived: false, faces: now.faces }, act: 'move' };
  const moved = Math.abs(now.y - f.y) >= 1;
  if (f.arrived && Math.abs(now.y - f.to) >= 1) return { f: { ...f, y: now.y, faces: now.faces }, act: 'done' };
  const arrived = f.arrived || Math.abs(now.y - f.to) < 1;
  const still = !moved && now.faces === f.faces ? f.still + 1 : 0;
  if (!arrived && still >= REVEAL_REST_FRAMES) return { f: { to: f.to, y: now.y, still: 0, arrived, faces: now.faces }, act: 'move' };
  const next = { to: f.to, y: now.y, still, arrived, faces: now.faces };
  return { f: next, act: arrived && still >= REVEAL_REST_FRAMES && now.fontsIdle ? 'done' : 'wait' };
}

/**
 * ページの書体のようす。書体を配るビルドでは、画面は書体の決まりを、データの読み込みが落ち着いてから入れる（main.tsx）。
 * 入るまでは、まだ落ち着いていない（入ると、どの文字の幅も行の高さも変わる）
 */
export function fontsNow(): { fontsIdle: boolean; faces: number } {
  const set = typeof document.fonts === 'undefined' ? null : document.fonts;
  if (!set) return { fontsIdle: true, faces: 0 };
  return { fontsIdle: set.status !== 'loading' && (!__YUKUE_FONTS__ || set.size > 0), faces: set.size };
}

/**
 * 要素まで動かす（smooth なら、なめらかに）。focus なら、要素にフォーカスを移し（スクロールは動かさない）、mark なら、しばらく枠を付ける。
 * 落ち着くまで行き先を追い、やめる関数を返す（画面が変わるとき・ほかの1件を見せるときに呼ぶ。要素が消えたときも、自分でやめる）
 */
export function revealElement(el: HTMLElement, opt: { smooth: boolean; focus?: boolean; mark?: boolean }): () => void {
  const behavior: ScrollBehavior = opt.smooth ? 'smooth' : 'auto';
  const want = (): number => {
    const r = el.getBoundingClientRect();
    const root = document.documentElement;
    return revealTop({ top: r.top, height: r.height, scrollY: window.scrollY, band: readingBand(), maxScroll: root.scrollHeight - root.clientHeight });
  };
  const resume = pauseAnchoring();
  const to = want();
  window.scrollTo({ top: to, behavior });
  if (opt.focus) focusQuietly(el);
  if (opt.mark) {
    el.classList.add('w-hi');
    window.setTimeout(() => el.classList.remove('w-hi'), MARK_MS);
  }
  let f = followStart(to, window.scrollY, fontsNow().faces);
  let frame = 0;
  let live = true;
  const stop = (): void => {
    if (!live) return;
    live = false;
    cancelAnimationFrame(frame);
    for (const t of READER_INPUT) window.removeEventListener(t, yieldToReader, true);
    resume();
  };
  const tick = (): void => {
    if (!el.isConnected) return stop();
    const step = followStep(f, { want: want(), y: window.scrollY, ...fontsNow() });
    f = step.f;
    if (step.act === 'done') return stop();
    if (step.act === 'move') window.scrollTo({ top: f.to, behavior });
    frame = requestAnimationFrame(tick);
  };
  // 読む人の操作：追うのをやめ、なめらかな動きの途中なら、いまの位置で止める（読む人のスクロールは、そのあとに効く）
  const yieldToReader = (): void => {
    if (live && opt.smooth) window.scrollTo({ top: window.scrollY, behavior: 'instant' });
    stop();
  };
  for (const t of READER_INPUT) window.addEventListener(t, yieldToReader, { capture: true, passive: true });
  frame = requestAnimationFrame(tick);
  return stop;
}
