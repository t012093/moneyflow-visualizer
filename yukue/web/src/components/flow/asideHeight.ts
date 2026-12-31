import { useEffect, useRef, useState } from 'react';

/**
 * 川の右上の、見出しと文の高さを測るフック（River の asideH）。図がその下を通るように、線を引く。
 * 測った高さは覚えておく：「戻る」で来たとき、はじめから同じ形で描かないと、もとの位置に戻せない。
 * first は、その画面でのいつもの高さ：当たっていれば、いちばん計算の重い図を1度だけで描ける（ちがえば、測ってから描きなおす）
 */
export function asideHeight(first: number): () => [(el: HTMLDivElement | null) => void, number] {
  let last = first;
  return function useAsideHeight() {
    const [h, setH] = useState(last);
    const ro = useRef<ResizeObserver | null>(null);
    useEffect(() => () => ro.current?.disconnect(), []);
    const [ref] = useState(() => (el: HTMLDivElement | null): void => {
      ro.current?.disconnect();
      if (!el || typeof ResizeObserver === 'undefined') return;
      const read = (): void => {
        if (!el.offsetHeight || Math.abs(last - el.offsetHeight) <= 1) return;
        last = el.offsetHeight;
        setH(last);
      };
      ro.current = new ResizeObserver(read);
      ro.current.observe(el);
      read();
    });
    return [ref, h];
  };
}
