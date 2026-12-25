/**
 * 縦の束（幹）から、右の線が順に右へ分かれる形。幹の左に文字の並びを置き、1つの項目のたびに、その分の線が分かれて行の下の線になる。
 *
 * 1本の線は、上の端から行の終わりまで1つの path にする。曲がりの絵から上へ長くのばして（UP）、上の端で切る。
 * 文字の行数が変わっても、縮小して見ても、つぎ目が出ない。
 */
import { f1, f2, shades, strokes } from './lines.ts';
import type { Counted, FlowItem, Stroke } from './lines.ts';

/** 曲がりの絵から上へのばす長さ（ページのどの図よりも長い） */
const UP = 9000;

export interface Branch {
  item: FlowItem;
  n: number;
  dash: boolean;
  inTrunk: boolean;
  /** 曲がりの絵の高さ */
  h: number;
  /** 曲がりの、いちばん内側の半径（行の下の、いちばん上の線の高さ） */
  r: number;
  /** 上の端からつづく線 */
  bend: Stroke[];
  /** 幹の中の点線：自分の行の上の端までは、幹と同じ実線 */
  lead: Stroke[];
  /** この行の左に残っている幹の、右の端 */
  right: number;
}

export interface PeelOptions {
  /** 幹の線の横の位置（左から） */
  xs: readonly number[];
  /** 幹の線の濃さ */
  sh: readonly number[];
  /** 曲がったあとの線の間（縦） */
  pitch: number;
  /** いちばん内側の半径（線の数から） */
  radius: (n: number) => number;
  /** 線の右の端 */
  end: number;
  /** 線の数に入らない小さなもの（q 番目、全部で of）の、点線の横の位置 */
  outside: (q: number, of: number) => number;
}

/** 線が曲がりはじめから右へ流れる形（いちばん右の線が、いちばん内側） */
export function bendPaths(xs: readonly number[], pitch: number, r: number, end: number): string[] {
  return xs.map((x, j) => {
    const R = f1(r + (xs.length - 1 - j) * pitch);
    return `M${f2(x)} ${-UP}V0a${R} ${R} 0 0 0 ${R} ${R}H${end}`;
  });
}
/** 曲がりの絵の高さ。偶数にして、1.5倍に大きくしても画素の境に合わせる */
export const bendHeight = (n: number, pitch: number, r: number, rest = pitch): number => Math.ceil((r + (Math.max(1, n) - 1) * pitch + rest) / 2) * 2;

export function peel(parts: readonly Counted<FlowItem>[], o: PeelOptions): Branch[] {
  let right = o.xs.length - 1, q = 0;
  const of = parts.filter(p => p.n && !p.inTrunk).length;
  return parts.map((p): Branch => {
    const edge = o.xs[right] ?? o.xs[0] ?? 0, r = o.radius(p.n), base = { item: p.item, n: p.n, dash: p.dash, inTrunk: p.inTrunk, r, right: edge };
    if (!p.n) return { ...base, h: 0, bend: [], lead: [] };
    if (!p.inTrunk) return { ...base, h: bendHeight(1, o.pitch, r), bend: strokes(bendPaths([o.outside(q++, of)], o.pitch, r, o.end), [1], true), lead: [] };
    const from = Math.max(0, right - p.n + 1), xs = o.xs.slice(from, right + 1), sh = o.sh.slice(from, right + 1);
    right = from - 1;
    return {
      ...base,
      h: bendHeight(xs.length, o.pitch, r),
      bend: strokes(bendPaths(xs, o.pitch, r, o.end), p.dash ? sh.map(k => Math.min(k, 2)) : sh, p.dash),
      lead: p.dash ? strokes(xs.map(x => `M${f2(x)} ${-UP}V0`), sh.map(k => Math.min(k, 2))) : [],
    };
  });
}

/** 使いみち1つの線の濃さ（川・内訳・幹で同じ並びにして、同じ線がつづいて見えるようにする） */
export const shadesOfUse = (n: number, index: number): number[] => shades(n, index + 11);
