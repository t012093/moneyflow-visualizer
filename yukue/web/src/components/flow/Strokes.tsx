import type { Stroke } from '../../lib/flow/lines.ts';

/** 濃さごとにまとめた線。on は、えらんだ流れ（朱） */
export const Strokes = ({ of, on }: { of: readonly Stroke[]; on?: boolean }) => (
  <g className={on ? 'is-on' : undefined}>
    {of.map(s => (
      <path key={`${s.k}${s.dash ? 'd' : ''}`} className={`k${s.k}${s.dash ? ' ds' : ''}`} d={s.d} />
    ))}
  </g>
);
