import type { Stroke } from '../../lib/flow/lines.ts';

/** 濃さごとにまとめた線（1本は、d の中の「M」1つ）。on は、えらんだ流れ（朱）。id は、どの項目の線か（data-of） */
export const Strokes = ({ of, on, id }: { of: readonly Stroke[]; on?: boolean; id?: string }) => (
  <g className={on ? 'is-on' : undefined} data-of={id}>
    {of.map(s => (
      <path key={`${s.k}${s.dash ? 'd' : ''}`} className={`k${s.k}${s.dash ? ' ds' : ''}`} d={s.d} />
    ))}
  </g>
);
