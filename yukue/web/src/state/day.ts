/**
 * 日付が変わるのを見張る（日本時間）。画面の「きょう」は、ストアの state.today の1か所にあり（state/store.ts）、
 * ここが知らせたときに、ストアが日付をくらべて、変わっていれば入れかえる（どの画面も、同じ「きょう」で描き直す）。
 *
 * 知らせるのは、次の日本時間の0時（そのときに1回だけ動くタイマー。毎日かけ直す）と、
 * タブがまた見えるようになったとき・窓にフォーカスが来たとき・戻る／進むでページがそのまま戻ってきたとき。
 * 見えていないタブのタイマーは遅れて動くことがあり、早く動くこともありうるので、タイマーが動いたことは信じず、
 * そのたびに日付をくらべる（くらべるのはストア。ここは、くらべる時を知らせるだけ）。
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 0時ちょうどより、これだけあとに動かす（タイマーの誤差で、0時の少し前に動いて空振りしないように） */
export const AFTER_MIDNIGHT_MS = 50;

/**
 * t（1970年からのミリ秒）の次の、日本時間の0時（同じくミリ秒）。t がちょうど0時なら、その次の日の0時。
 * 日の最後のミリ秒（23:59:59.999）なら、1ミリ秒あと
 */
export function nextJstMidnight(t: number): number {
  return Math.floor((t + JST_OFFSET_MS) / DAY_MS) * DAY_MS + DAY_MS - JST_OFFSET_MS;
}

/** 次の0時のタイマーまでの待ち時間（ミリ秒）。0時を少し過ぎたところ（AFTER_MIDNIGHT_MS） */
export const waitForMidnight = (t: number): number => nextJstMidnight(t) - t + AFTER_MIDNIGHT_MS;

/** タイマーと時計（テストでは差しかえる） */
export interface DayClock {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
}

/**
 * 日付が変わったかもしれない時に check を呼ぶ。listen は、タブが見えるようになった・フォーカスが来たなどのときに
 * 渡した関数を呼ぶようにし、それをやめる関数を返す。見張りをやめる関数を返す
 */
export function watchDay(check: () => void, clock: DayClock, listen: (fn: () => void) => () => void): () => void {
  let timer: unknown = null;
  let stopped = false;
  const arm = (): void => {
    if (timer != null) clock.clearTimer(timer);
    timer = stopped ? null : clock.setTimer(fire, waitForMidnight(clock.now()));
  };
  function fire(): void {
    timer = null;
    if (stopped) return;
    check();
    // 早く動いて、まだ同じ日だったときも、次の0時（すぐあと）にかけ直す
    arm();
  }
  const unlisten = listen(() => {
    if (stopped) return;
    check();
    // 見えていないあいだに止まっていたタイマーも、ここでかけ直す
    arm();
  });
  arm();
  return () => {
    stopped = true;
    if (timer != null) clock.clearTimer(timer);
    timer = null;
    unlisten();
  };
}

/** ブラウザーでの見張り（state/store.ts の browserEnv） */
export function watchDayInBrowser(check: () => void): () => void {
  return watchDay(
    check,
    { now: () => Date.now(), setTimer: (fn, ms) => window.setTimeout(fn, ms), clearTimer: id => window.clearTimeout(id as number) },
    fn => {
      const onVisible = (): void => {
        if (document.visibilityState === 'visible') fn();
      };
      const onShow = (e: PageTransitionEvent): void => {
        if (e.persisted) fn();
      };
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('focus', fn);
      window.addEventListener('pageshow', onShow);
      return () => {
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('focus', fn);
        window.removeEventListener('pageshow', onShow);
      };
    }
  );
}
