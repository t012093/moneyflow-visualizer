/**
 * 新しい動きの線：右の端から入って下へ曲がり、上から1本ずつ、行の下の線になる。
 * 行の高さは中の文字で変わるので、行ごとの絵にして、それぞれの線を上へ長くのばす（枠の上の端で切る）。
 */
import { r1 } from './curve.ts';

export interface TurnLine {
  k: number;
  /** 右から入って下へ曲がる所（枠の上に1枚） */
  enter: string;
  /** 行の下の線（行の下の端に、高さ h の絵を置く） */
  row: string;
}
export interface TurnArt {
  w: number;
  enterH: number;
  rowH: number;
  lines: TurnLine[];
  /** 行の文字の、右のあき（%） */
  pad: number;
}

/** 上へのばす長さ（枠で切る） */
const UP = 9000;
const K = [1, 2, 0, 2, 1, 3] as const;

/** n 本の線（いちばん上の行が、いちばん左）。wide は1440、細い画面は390を幅とする */
export function turnArt(n: number, wide: boolean): TurnArt {
  const w = wide ? 1440 : 390;
  const last = wide ? 1398.5 : 372;
  const step = Math.min(wide ? 8 : 5, (wide ? 88 : 36) / Math.max(1, n - 1));
  const x = (i: number): number => last - (n - 1 - i) * step;
  const out = wide ? w : w + 12; // 細い画面では、窓の外で曲がりはじめる
  const enterH = Math.ceil((out - x(0) + 2) / 2) * 2;
  const rowH = wide ? 60 : 14;
  return {
    w,
    enterH,
    rowH,
    pad: r1(((w - x(0) + (wide ? 77 : 14)) / w) * 100),
    lines: Array.from({ length: n }, (_, i) => {
      const X = r1(x(i));
      const q = r1(out - x(i));
      const r = wide ? Math.min(58, 24 + i * 7) : 12;
      return { k: K[i % K.length] ?? 1, enter: `M${wide ? 2740 : out} ${r1(enterH - q)}H${out}a${q} ${q} 0 0 0 -${q} ${q}V${enterH + 0.5}`, row: `M${X} -${UP}V${rowH - 1 - r}a${r} ${r} 0 0 1 -${r} ${r}H${wide ? -1300 : -10}` };
    })
  };
}
