/**
 * 開いたままのタブで日付が変わったときも、起動のあとにファイルが届いたときと同じく、読む人のフォーカスと見ている所を保つ
 * （測ってもどすのは App.tsx の holdPlace）。0時に、見ている所より上の行がふえたり減ったりしても（ウォッチの「締切が近づいています」など）、
 * 打っている欄や読んでいる所が動かないように。
 *
 * ストアが新しい日付を入れて知らせた時点（state/store.ts の checkDay）では、画面はまだ前の日のまま（描き直しは、そのあと）なので、
 * そこで測る（hold）。描き直したあと（新しい日付で描いた画面の useLayoutEffect）に flush を呼ぶと、もどす。
 */

/** 日付を持つストア（state/store.ts の AppStore の一部） */
export interface DaySource {
  getState(): { today: string };
  subscribe(fn: () => void): () => void;
}

export interface DayHold {
  /** 日付が変わってから描き直したあとに呼ぶ。測っていたら、もどす（測っていなければ、何もしない） */
  flush(): void;
  /** 知らせを受けるのをやめる（測ったものも捨てる） */
  stop(): void;
}

/** hold はいまの所を測り、もどす関数を返す（App.tsx の holdPlace）。日付が変わった知らせのたびに1回だけ測る（もどすまでは測り直さない） */
export function holdOnDayChange(store: DaySource, hold: () => () => void): DayHold {
  let day = store.getState().today;
  let restore: (() => void) | null = null;
  let stopped = false;
  const unsubscribe = store.subscribe(() => {
    const next = store.getState().today;
    if (stopped || next === day) return;
    day = next;
    restore ??= hold();
  });
  return {
    flush: () => {
      const f = restore;
      restore = null;
      f?.();
    },
    stop: () => {
      stopped = true;
      restore = null;
      unsubscribe();
    }
  };
}
