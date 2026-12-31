/** 線の絵の、共通の部品：濃さごとにまとめて描く線（Lines）と、見える所に来たときに一度だけ流す動き（usePour）。 */
import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { byShade, type Stroke } from '../../lib/flow2/curve.ts';

/** 線の束。chosen の線だけを、朱の太い線にして、いちばん上に描く */
export const Lines = memo(function Lines({ lines, chosen, className }: { lines: readonly Stroke[]; chosen?: string | null; className?: string }) {
  const on = chosen ? lines.filter(l => l.id === chosen) : [];
  return (
    <g className={className}>
      {byShade(on.length ? lines.filter(l => l.id !== chosen) : lines).map(g => (
        <path key={g.k} className={`k${g.k}`} d={g.d} />
      ))}
      {on.map(l => (
        <path key={l.id} className="is-on" d={l.d} />
      ))}
    </g>
  );
});

/** 横にだけ伸び縮みする絵。高さは px（細い画面では --z 倍）で決まっている。読み上げには出さない */
export function Art({ w, h, className, children, style }: { w: number; h: number; className: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <svg className={`f2-art ${className}`} aria-hidden="true" focusable="false" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ '--h': `${h}px`, ...style } as CSSProperties}>
      {children}
    </svg>
  );
}

/** 絵が画面に入ってきたときに、一度だけ is-pour を付ける（線が上から流れる。動きを減らす設定では、CSS が動かさない） */
export function usePour<T extends Element>(): [RefObject<T | null>, string] {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      setOn(true);
      io.disconnect();
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, on ? ' is-pour' : ''];
}
