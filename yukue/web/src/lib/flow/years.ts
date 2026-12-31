/**
 * 年ごとの金額を、右へ流れつづける線の重なりで描く。増えた線は年のさかいの手前で外から合流し、減った線は外へ離れる。
 * 横は1年を同じ幅にして、幅いっぱいに伸ばして使う。左右は、呼ぶ側の枠の端まで流れる（枠が切る）。
 */
import { CHO, f1, shades, strokes } from './lines.ts';
import type { Stroke } from './lines.ts';

/** 図の横の大きさ */
export const YW = 1360;
/** 枠の外まで流れる長さ（1440 より広い窓でも、端まで届く） */
const OUT = 2400;

/**
 * 年ごとの線の数。いちばん新しい年の数から始めて、1年ずつ前へ戻る。金額が線1本の4分の3以上ちがうときだけ数を変える。
 * 四捨五入だけで決めると、0.1兆円しか動いていない年に線が増えたり減ったりして、金額にない段が見えてしまう。
 */
export function yearLines(values: readonly number[], unit: number, last?: number): number[] {
  const v = values.map(x => (Math.max(0, x) * CHO) / unit), n = v.map(() => 0);
  let now = last ?? Math.round(v.at(-1) ?? 0);
  for (let i = v.length - 1; i >= 0; i--) {
    const x = v[i] ?? 0;
    if (i < v.length - 1 && Math.abs(x - now) >= 0.75) now = Math.round(x);
    if (x > 0 && now < 1) now = 1;
    n[i] = x > 0 ? now : 0;
  }
  return n;
}

export interface Layers {
  /** 流れる線（いちばん新しい年より前と、その年） */
  flow: Stroke[];
  now: Stroke[];
}
interface LayerOptions {
  /** 線の間と、外への向き（−1：上へ重なる、1：下へ重なる） */
  pitch: number;
  dir: -1 | 1;
  /** 1本目の線の高さ */
  y: number;
  /** 合流と離れの曲がりを描くか（せまい画面では描かず、さかいで始まり、さかいの手前で終わる） */
  curves: boolean;
  /** いちばん新しい年を、別の色にするか（しないときは now を空にして、つぎ目を作らない） */
  apart: boolean;
  seed: number;
}

/** 曲がりの高さ */
export const RISE = 38;

export function layers(n: readonly number[], o: LayerOptions): Layers {
  const years = n.length, w = YW / Math.max(1, years), run = Math.min(58, w * 0.43), max = Math.max(0, ...n), sh = shades(max, o.seed), X = (y: number): number => y * w;
  const flow: string[] = [], fk: number[] = [], now: string[] = [], nk: number[] = [];
  for (let l = 0; l < max; l++)
    for (let y = 0; y < years; y++) {
      if ((n[y] ?? 0) <= l || (y > 0 && (n[y - 1] ?? 0) > l)) continue;
      let e = y;
      while (e < years - 1 && (n[e + 1] ?? 0) > l) e++;
      const last = e === years - 1, yy = f1(o.y + o.dir * l * o.pitch), out = f1(o.y + o.dir * (l * o.pitch + RISE)), k = sh[l] ?? 1;
      const a = X(y), z = X(e + 1) - run;
      const join = y && o.curves ? `M${f1(a - run)} ${out}C${f1(a - run * 0.45)} ${out} ${f1(a - run * 0.55)} ${yy} ${f1(a)} ${yy}` : `M${y ? f1(a) : -OUT} ${yy}`;
      const leave = o.curves ? `H${f1(z)}C${f1(z + run * 0.55)} ${yy} ${f1(z + run * 0.45)} ${out} ${f1(z + run - 5)} ${out}` : `H${f1(X(e + 1) - w * 0.13)}`;
      if (last && !o.apart) {
        flow.push(`${join}H${YW + OUT}`);
        fk.push(k);
        break;
      }
      if (last && y === years - 1) now.push(`${join}H${YW + OUT}`);
      else {
        flow.push(join + (last ? `H${f1(X(years - 1))}` : leave));
        fk.push(k);
        if (last) now.push(`M${f1(X(years - 1))} ${yy}H${YW + OUT}`);
      }
      if (last) nk.push(k);
      y = e;
    }
  return { flow: strokes(flow, fk), now: strokes(now, nk) };
}

/** 線の間から決める、線の太さ */
export const layerWidth = (pitch: number): number => Math.round(Math.min(2.1, 0.25 + 0.47 * pitch) * 100) / 100;

/**
 * 数字を書く年。どの年も入ればすべて、入らなければ、いちばん新しい年から同じ間でとばす。はじめの年は、となりに重ならなければ書く。
 * peak は、いちばん多い年の番め。とばす年に当たっても書く（重なるとなりの年の数字を外す。いちばん新しい年と重なるときは、新しい年だけ）
 */
export function labelledYears(count: number, colPx: number, labelPx: number, peak = -1): boolean[] {
  const step = Math.max(1, Math.ceil((labelPx + 5) / Math.max(1, colPx)));
  const on = Array.from({ length: count }, (_, i) => (count - 1 - i) % step === 0), first = on.indexOf(true);
  if (first >= step) on[0] = true;
  if (peak >= 0 && !on[peak] && count - 1 - peak >= step) return on.map((x, i) => (Math.abs(i - peak) < step ? i === peak : x));
  return on;
}
