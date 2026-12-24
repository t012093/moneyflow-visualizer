import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { flushSync } from 'react-dom';

/** 紙に刷るときの幅。細い画面の形で刷る（広い画面の形は、紙の幅では文字が重なる） */
const PAPER = 700;

/**
 * 置かれた列の幅（px）。AIに聞く欄が開くと列がせまくなるので、窓の幅ではなく列の幅で図の形を決める。
 * 描く前に測るので、はじめの1枚から正しい幅で出る。
 */
export function useColumn<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const paper = window.matchMedia('print');
    const read = (): void => setWidth(paper.matches ? Math.min(PAPER, el.clientWidth || PAPER) : el.clientWidth || window.innerWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    const before = (): void => flushSync(() => setWidth(PAPER));
    paper.addEventListener('change', read);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', read);
    return () => {
      ro.disconnect();
      paper.removeEventListener('change', read);
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', read);
    };
  }, []);
  return [ref, width];
}
