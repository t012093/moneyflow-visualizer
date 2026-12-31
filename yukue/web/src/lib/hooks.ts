import { useMemo, useSyncExternalStore } from 'react';

/** メディアクエリに合っているか。変わったら描き直す */
export function useMediaQuery(query: string): boolean {
  const mq = useMemo(() => window.matchMedia(query), [query]);
  return useSyncExternalStore(
    onChange => {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    () => mq.matches
  );
}

/** 行を1列に積む幅（styles/kit.css の @container main (max-width:719.98px) と同じ数。変えるときは、いっしょに） */
const STACKED_QUERY = '(max-width:719.98px)';
const isStacked = (): boolean => window.matchMedia(STACKED_QUERY).matches || document.documentElement.clientWidth < 720;
const onStacked = (onChange: () => void): (() => void) => {
  const mq = window.matchMedia(STACKED_QUERY);
  mq.addEventListener('change', onChange);
  window.addEventListener('resize', onChange);
  return () => {
    mq.removeEventListener('change', onChange);
    window.removeEventListener('resize', onChange);
  };
};

/**
 * 行（components/Kit.tsx の Row）が1列に積まれているか。見える場所は styles が決めるので、文書の順を、見える順にそろえるときだけ使う。
 * 窓の幅のメディアクエリだけでは足りない：縦のスクロールバーが場所を取る窓では、本文は窓よりせまい（幅1440px の画面を200%に拡大すると、
 * 窓は720px、本文はそれより下）。紙に刷るときは、メディアクエリが紙の幅で答える。「AIに聞く」を横に開いた本文は、いつも720px より広い
 */
export const useStacked = (): boolean => useSyncExternalStore(onStacked, isStacked, () => false);

/** 画面での答え。紙に刷るあいだは、刷る前のまま */
let onScreen = false;
const isStackedOnScreen = (): boolean => (window.matchMedia('print').matches ? onScreen : (onScreen = isStacked()));

/**
 * 画面で、行が1列に積まれているか。はじめに出す行の数や、文の長さを決めるときに使う（紙に刷っても、画面に出ていた行と文のまま）。
 * 紙の幅で決め直すと、広い画面から刷ったとき、出ていた行が減り、ブラウザーが先に数えた紙が余って、白い紙が出る
 */
export const useStackedOnScreen = (): boolean => useSyncExternalStore(onStacked, isStackedOnScreen, () => false);

/** 動きを減らす設定にしているか（呼んだ時点の値） */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
