/**
 * 「AIに聞く」を本文のとなりに開く・閉じるときも、読む人の見ている所を保つ。
 *
 * となりに開くと本文がせまくなり、字が折り返して行がふえる（閉じると、もとにもどる）。ブラウザーのスクロールの固定は、
 * 画面のいちばん上に見えている要素を目印にするので、押したボタンや読んでいる行は上下に動く。目印は、開くときと閉じるときで
 * 別の要素になることもあり、開いて閉じただけで、1行から数行ずれた所にもどっていた（固定の無いブラウザーでは、もっと大きく動く）。
 *   ・開くとき　：押したボタンや読んでいる所が、画面の同じ高さに残るようにする（App.tsx の holdPlace）
 *   ・閉じるとき：開いてから、画面も位置も動かしていなければ、開く前とちょうど同じ位置に。動かしていれば、いま見ている所を保つ
 * 本文にかぶせて開くとき（せまい画面）は、うしろの本文が変わらないので、何もしない。
 *
 * ストアが知らせた時点では、画面はまだ前のまま（描き直しは、そのあと）なので、そこで測る。描き直したあと（useLayoutEffect）に flush を呼ぶと、
 * もどす（state/dayHold.ts と同じ）。列の幅で形を決める図など（components/flow/useColumn.ts）は、数こま遅れて描き直すので、
 * ページの高さが落ち着くまで見届けて、変わるたびにもどす。読む人が操作したら・ほかの仕組みがページを動かしたら
 * （答えが、別の画面や1件を見せたとき）、そこでやめる（取り合わない）
 */

/** 開いているかと、いまの画面・見せる1件を持つストア（state/store.ts の AppStore の一部） */
export interface DockSource {
  getState(): { dock: boolean; view: string; arg: string; reveal: unknown };
  subscribe(fn: () => void): () => void;
  isOverlay(): boolean;
}

/** ページのスクロールの位置と、全体の高さ（px） */
export interface PageAt {
  y: number;
  height: number;
}

export interface PageEnv {
  /** いま見ている所を測り、もどす関数を返す（App.tsx の holdPlace。もどす関数は、中身が変わるたびに、くり返し呼べる） */
  hold(): () => void;
  at(): PageAt;
  to(y: number): void;
  /** 次のこまで呼ぶ。返すのは、やめる関数 */
  frame(fn: () => void): () => void;
  /** 読む人が操作したら呼ぶ（ホイール・指・ポインター・キー）。返すのは、やめる関数 */
  input(fn: () => void): () => void;
}

export interface DockHold {
  /** 開いて・閉じて描き直したあとに呼ぶ。測っていたら、もどす（測っていなければ、何もしない） */
  flush(): void;
  /** 知らせを受けるのをやめる（測ったものも捨てる） */
  stop(): void;
}

/** 小数の丸めのちがい（px）。これ以下なら、同じ位置・同じ高さとする */
const SAME_PX = 1;
const same = (a: number, b: number): boolean => Math.abs(a - b) <= SAME_PX;

/** 落ち着いたとみなす、ページの高さが変わらない、続けてのこまの数（図の描き直しは、1〜3こま遅れる） */
const REST_FRAMES = 8;
/** 見届けるこまの数の上限（60こまの画面で、2秒） */
const MAX_FRAMES = 120;

export function holdOnDock(store: DockSource, page: PageEnv): DockHold {
  let open = store.getState().dock;
  /** 描き直しを待っているもの（flush で始める） */
  let waiting: (() => void) | null = null;
  /** 見届けているのを、いまの位置でやめる */
  let finish: (() => void) | null = null;
  /** となりに開いているあいだの、開く前の所（before）と、開いて落ち着いたときの位置（after） */
  let opened: { route: string; before: PageAt; after: number } | null = null;

  const route = (): string => {
    const { view, arg } = store.getState();
    return `${view}/${arg}`;
  };

  /**
   * 落ち着くまで、高さが変わるたびに put でもどす。落ち着いたら（読む人が操作したら）end(true)、
   * others（答えが、別の画面や1件を見せた）か、ほかの仕組みがページを動かしたら end(false)
   */
  const follow = (put: () => void, others: () => boolean, end: (still: boolean) => void): void => {
    put();
    let last = page.at();
    let rest = 0;
    let frames = 0;
    let cancel = (): void => undefined;
    const off = page.input(() => stop(true));
    const stop = (still: boolean): void => {
      finish = null;
      cancel();
      off();
      end(still);
    };
    const step = (): void => {
      const now = page.at();
      const grew = !same(now.height, last.height);
      // 高さが変わらないのに位置だけが変わったら、読む人（スクロールバー）か、ほかの仕組みが動かした
      if (others() || (!grew && !same(now.y, last.y))) return stop(false);
      if (grew) put();
      last = page.at();
      rest = grew ? 0 : rest + 1;
      if (rest >= REST_FRAMES || ++frames >= MAX_FRAMES) return stop(true);
      cancel = page.frame(step);
    };
    finish = () => stop(true);
    cancel = page.frame(step);
  };

  const unsubscribe = store.subscribe(() => {
    const next = store.getState().dock;
    if (next === open) return;
    open = next;
    waiting = null;
    // 落ち着く前に、また開け閉めしたら、いまの位置を、落ち着いた位置とする
    finish?.();
    const was = opened;
    opened = null;
    if (store.isOverlay()) return;
    const here = route();
    const { reveal } = store.getState();
    const others = (): boolean => route() !== here || store.getState().reveal !== reveal;
    const now = page.at();
    const back = page.hold();
    // 開いてから動かしていないか（別の画面へ移っていれば、位置の数が同じでも、ちがう所）
    const before = !next && was && was.route === here && same(now.y, was.after) ? was.before : null;
    waiting = () => {
      if (others()) return;
      follow(
        // ページの高さが開く前とちがうあいだは（図が描き直す前・中身が変わったとき）、前の位置の数は同じ所ではない
        () => (before && same(page.at().height, before.height) ? page.to(before.y) : back()),
        others,
        still => {
          if (next && still) opened = { route: here, before: now, after: page.at().y };
        }
      );
    };
  });

  return {
    flush: () => {
      const f = waiting;
      waiting = null;
      f?.();
    },
    stop: () => {
      unsubscribe();
      waiting = null;
      finish?.();
      opened = null;
    }
  };
}
