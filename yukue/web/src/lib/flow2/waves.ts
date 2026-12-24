/** 情報源の波：線1本が、動きを集めた情報源1つ。下へいくほど、間も高さも広がる。取れなかった情報源は点線。 */
import { r1, shades } from './curve.ts';

export interface WaveSource {
  id: string;
  /** 取れたか */
  ok: boolean;
}
export interface WaveLine {
  id: string;
  k: number;
  ok: boolean;
  d: string;
}
export interface WavesArt {
  /** viewBox（左の端・幅・高さ） */
  x: number;
  w: number;
  h: number;
  /** 線の太さの割合（多いときは細く。ふつうは1） */
  thin: number;
  lines: WaveLine[];
}

/** 波1つの長さと、左右へのばす数（幅3800pxの窓まで届く） */
const L = 288;
const TURNS = 32;

/**
 * 22までは、間をそろえたまま1本ずつ足す。それより多いときは、間をつめ、全体を少しだけ高くする。
 * つめるほど、となりの波とのずれも小さくする（ずれたままつめると、線がくっついて、濃い帯に見える）
 */
export function wavesArt(sources: readonly WaveSource[]): WavesArt {
  const n = sources.length;
  const sh = shades(n, 5, [0.22, 0.24, 0.22, 0.18, 0.09, 0.05]);
  const pack = n > 22 ? 21 / (n - 1) : 1;
  const tall = n > 22 ? Math.min(1.4, 1 + (n - 22) * 0.022) : 1;
  const lag = n > 22 ? Math.max(9, 23 - (n - 22) * 0.8) : 23;
  const y = (t: number): number => 14 + (4.6 * t + t * t * 0.24) * tall;
  const high = (t: number): number => 4 + t * 0.66;
  const t1 = Math.max(0, n - 1) * pack;
  return {
    x: -1200,
    w: 3840,
    h: Math.ceil(y(t1) + high(t1) + 3),
    thin: r1(Math.max(0.5, Math.min(1, pack * tall * 1.5)) * 100) / 100,
    lines: sources.map((s, i) => {
      const t = i * pack;
      const x0 = -L * 5 - ((t * lag) % L);
      return { id: s.id, ok: s.ok, k: sh[i] ?? 0, d: `M${r1(x0)} ${r1(y(t))}q${L / 4} ${r1(-high(t) * 2)} ${L / 2} 0t${Array.from({ length: TURNS }, () => `${L / 2} 0`).join(' ')}` };
    })
  };
}
