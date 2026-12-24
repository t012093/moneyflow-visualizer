/** 情報源の波（形は lib/flow2/waves.ts）。飾りではなく、線の数が情報源の数。数と、取れなかった数は、呼ぶ側が文で書く。 */
import { useMemo, type CSSProperties } from 'react';
import { wavesArt, type WaveSource } from '../../lib/flow2/waves.ts';
import { usePour } from './Lines.tsx';
import '../../styles/drawings2.css';

export interface WavesProps {
  /** 情報源（runs/latest.json の sources の順） */
  sources: readonly WaveSource[];
  /** 目立たせる情報源の id */
  chosen?: string | null;
}

export function Waves({ sources, chosen }: WavesProps) {
  const [ref, pour] = usePour<HTMLDivElement>();
  const a = useMemo(() => wavesArt(sources), [sources]);
  if (!a.lines.length) return null;
  return (
    <div ref={ref} className={`f2 f2-waves${pour}`} style={{ '--thin': a.thin } as CSSProperties}>
      <svg className="f2-art" aria-hidden="true" focusable="false" viewBox={`${a.x} 0 ${a.w} ${a.h}`} preserveAspectRatio="xMidYMid slice" style={{ height: `calc(${a.h}px*var(--s))` }}>
        {a.lines.map(l => (
          <path key={l.id} className={`${l.id === chosen ? 'is-on' : `k${l.k}`}${l.ok ? '' : ' is-off'}`} d={l.d} />
        ))}
      </svg>
    </div>
  );
}
