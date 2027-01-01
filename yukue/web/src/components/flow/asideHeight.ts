import { useEffect, useRef, useState } from 'react';

const isWide = (el: HTMLElement): boolean => !!el.closest('.fl-aside') && (el.closest('.fl-river')?.clientWidth ?? 0) >= 1024;

/**
 * 川の右上の、見出しと文の高さを測るフック（River の asideH）。図がその下を通るように、線を引く。
 * 測った高さは覚えておく：「戻る」で来たとき、はじめから同じ形で描かないと、もとの位置に戻せない。
 * first は、その画面でのいつもの高さ：当たっていれば、いちばん計算の重い図を1度だけで描ける（ちがえば、測ってから描きなおす）。
 * 測るのは、広い形のとき（.fl-aside）で、列のはばも広い形のもの（1024px から）のときだけ。見出しと文は、細い形でも同じ部品のまま（River）
 * なので、細い形での高さや、細い形に描き直す直前の、せまくなった一瞬の高さを覚えると、広い形にもどったときの1枚目の図が、ずっと下までのびる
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
        if (!el.offsetHeight || Math.abs(last - el.offsetHeight) <= 1 || !isWide(el)) return;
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
