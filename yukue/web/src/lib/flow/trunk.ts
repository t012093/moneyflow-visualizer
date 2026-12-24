/**
 * 1つの使いみちのページの幹。左を下りる線の束から、内訳の行ごとに、その分の線が右へ分かれて行の下の線になる。
 */
import { clamp, countLines, lineUnit, sum } from './lines.ts';
import type { FlowItem } from './lines.ts';
import { peel, shadesOfUse } from './peel.ts';
import type { Branch } from './peel.ts';
import { WN } from './riverNarrow.ts';
import { W } from './river.ts';

export interface TrunkLayout {
  /** 図の横の大きさ（1440 か 390） */
  vb: number;
  unit: number;
  /** 幹の線の数 */
  n: number;
  /** 線の太さ（この横の大きさのとき。px） */
  sw: number;
  rows: (Branch & { /** 文字の左の端（図の座標） */ pad: number; /** 金額の大きさ（px） */ fs: number })[];
  /** 見出しの文字の左の端（図の座標） */
  pad: number;
}
export interface TrunkOptions {
  wide: boolean;
  /** 全体の金額（億円） */
  total: number;
  /** 線1本の金額。無ければ、全体が10兆円以上なら1兆円、小さければ1,000億円 */
  unit?: number;
  /** 使いみちの番号（濃さの並びを川とそろえる） */
  index?: number;
}

/** 内訳がないときに、幹の線を見出しの下で右へ流す行 */
export const NO_PARTS = '';

export function trunk(parts: readonly FlowItem[], o: TrunkOptions): TrunkLayout {
  const { wide } = o, total = o.total || sum(parts.map(p => p.oku)), unit = o.unit ?? lineUnit(total, 10), n = total > 0 ? Math.max(1, Math.round(total / unit)) : 0;
  const x0 = wide ? 43.5 : 17.5, p = Math.min(wide ? 6.4 : 3, (wide ? 250 : 114) / Math.max(1, n - 1)), xs = Array.from({ length: n }, (_, j) => x0 + j * p);
  const list = parts.length ? parts : [{ id: NO_PARTS, name: '', oku: total }];
  const got = peel(countLines(list, unit, n), {
    xs, sh: shadesOfUse(n, o.index ?? 0), pitch: p, end: wide ? W * 2 : WN + 10,
    // 線が多い束ほど、ゆるく曲げる
    radius: k => (wide ? Math.round(clamp(40 + 1.8 * (k - 1), 40, 64)) : k >= 13 ? 16 : 14),
    outside: (q, of) => x0 - (q + 1) * Math.min(wide ? 8 : 3.75, (wide ? 38 : 14) / of),
  });
  const maxRight = x0 + Math.max(0, n - 1) * p, near = 104, far = Math.max(near, Math.round(maxRight + 18));
  const pad = (right: number): number => (wide ? 392 : right + 14 > near ? far : Math.min(near, far));
  return {
    vb: wide ? W : WN, unit, n, sw: wide ? Math.max(1.2, p * 0.61) : Math.max(1, p * 0.6), pad: wide ? 392 : far,
    rows: got.map(b => ({ ...b, pad: pad(b.right), fs: b.dash || !b.n ? 44 : Math.round(clamp(50 + 3.4 * b.n * Math.min(1, 40 / Math.max(n, 1)), 52, 96)) })),
  };
}
