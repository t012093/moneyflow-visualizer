/**
 * 線の絵（締切の帯・法案の節目・新しい動き・情報源の波）が共通に使う、曲線と色の道具。
 * どれも数だけを受けとって数と path の文字を返す（画面の大きさは測らない。横の伸び縮みは SVG の viewBox にまかせる）。
 */

/** 点（x, y） */
export type Pt = readonly [number, number];
/** 3次曲線の芯：はじまり・2つの持ち手・おわり */
export type Cubic = readonly [Pt, Pt, Pt, Pt];
/** 1本の線：だれの線か（id）、濃さ（0 が濃い、5 がうすい）、path */
export interface Stroke {
  id: string;
  k: number;
  d: string;
}

/** 0.1 まで丸める（-0 は 0） */
export const r1 = (n: number): number => Math.round(n * 10) / 10 + 0;
/** lo 以上 hi 以下にする */
export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

const rnd = (i: number): number => {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * n 本の線の濃さ。いつも同じ並びになる。同じ濃さが3本つづかず、うすい線は、うすい線の となりに来ない。
 * w は濃さ 0〜5 の割合
 */
export function shades(n: number, seed = 0, w: readonly number[] = [0.2, 0.22, 0.22, 0.18, 0.11, 0.07]): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let k = 0;
    for (let q = 0; q < 12; q++) {
      const r = rnd(i + seed * 97 + q * 31);
      let sum = w[0] ?? 0;
      k = 0;
      while (k < 5 && r > sum) sum += w[++k] ?? 0;
      const prev = out[i - 1];
      const thrice = i > 1 && prev === k && out[i - 2] === k;
      const pale = prev !== undefined && k >= 4 && prev === k;
      if (!thrice && !pale) break;
    }
    out.push(k);
  }
  return out;
}

const cub = (a: number, b: number, c: number, d: number, t: number): number => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};
const dcub = (a: number, b: number, c: number, d: number, t: number): number => {
  const u = 1 - t;
  return 3 * u * u * (b - a) + 6 * u * t * (c - b) + 3 * t * t * (d - c);
};
const ease = (t: number): number => t * t * (3 - 2 * t);

/** 芯の曲線から、横へ o0 → o1 だけ離れた線の、t（0〜1）での場所 */
export function besideAt(P: Cubic, o0: number, o1: number, t: number): Pt {
  const [[x0, y0], [a0, b0], [a1, b1], [x1, y1]] = P;
  const o = o0 + (o1 - o0) * ease(t);
  const dx = dcub(x0, a0, a1, x1, t);
  const dy = dcub(y0, b0, b1, y1, t);
  const L = Math.hypot(dx, dy) || 1e-6;
  return [cub(x0, a0, a1, x1, t) + (dy / L) * o, cub(y0, b0, b1, y1, t) - (dx / L) * o];
}

/** 芯から離れて走る線の path（M のあとの、C のつづき）。seg は区切りの数 */
export function besidePath(P: Cubic, o0: number, o1: number, seg = 6): string {
  const h = 1e-3;
  const at = (t: number): Pt => besideAt(P, o0, o1, t);
  const der = (t: number): Pt => {
    const a = at(Math.max(0, t - h));
    const b = at(Math.min(1, t + h));
    const w = Math.min(1, t + h) - Math.max(0, t - h);
    return [(b[0] - a[0]) / w, (b[1] - a[1]) / w];
  };
  let p = at(0);
  let v = der(0);
  let d = '';
  const k = 1 / seg / 3;
  for (let i = 1; i <= seg; i++) {
    const q = at(i / seg);
    const w = der(i / seg);
    d += `C${r1(p[0] + v[0] * k)} ${r1(p[1] + v[1] * k)} ${r1(q[0] - w[0] * k)} ${r1(q[1] - w[1] * k)} ${r1(q[0])} ${r1(q[1])}`;
    p = q;
    v = w;
  }
  return d;
}

/** 芯の、いちばんきつい曲がりの半径。束の幅の半分がこれをこえると、内がわの線が折れる */
export function minRadius(P: Cubic): number {
  let m = Infinity;
  const h = 1e-3;
  const g = (t: number): Pt => [dcub(P[0][0], P[1][0], P[2][0], P[3][0], t), dcub(P[0][1], P[1][1], P[2][1], P[3][1], t)];
  for (let i = 1; i < 60; i++) {
    const a = g(i / 60 - h);
    const b = g(i / 60 + h);
    const c = g(i / 60);
    const turn = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));
    if (turn > 0) m = Math.min(m, (2 * h * Math.hypot(c[0], c[1])) / turn);
  }
  return m;
}

/** 芯から離れて走る線の上の点を、n 個に分けて返す（すき間を確かめるとき） */
export const besidePoints = (P: Cubic, o0: number, o1: number, n = 24): Pt[] => Array.from({ length: n + 1 }, (_, i) => besideAt(P, o0, o1, i / n));

const segDist = (p: Pt, a: Pt, b: Pt): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1e-9), 0, 1);
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};

/** 2本の折れ線の、いちばん近い所の間 */
export function lineGap(A: readonly Pt[], B: readonly Pt[]): number {
  let m = Infinity;
  for (const p of A)
    for (let i = 1; i < B.length; i++) {
      const a = B[i - 1];
      const b = B[i];
      if (a && b) m = Math.min(m, segDist(p, a, b));
    }
  return m;
}

/** 線を、濃さごとに1つの path にまとめる（DOM を軽くする）。うすい線から先に描き、濃い線を上にする */
export function byShade(lines: readonly Stroke[]): { k: number; d: string }[] {
  const g = new Map<number, string[]>();
  for (const l of lines) g.set(l.k, [...(g.get(l.k) ?? []), l.d]);
  return [...g.entries()].sort((a, b) => b[0] - a[0]).map(([k, d]) => ({ k, d: d.join('') }));
}

/**
 * 束を横に並べる。want の場所にできるだけ近く、となりの束と gap 以上はなし、lo〜hi に収める。順は変えない。
 * 大きな束ほど動かさない。返すのは、それぞれの左の端
 */
export function placeApart(items: readonly { want: number; w: number; weight: number }[], gap: number, lo: number, hi: number): number[] {
  const before: number[] = [];
  let sum = 0;
  for (const it of items) {
    before.push(sum);
    sum += it.w + gap;
  }
  // 幅のぶんを引くと、「順に大きくなる数の並びのうち、want にいちばん近いもの」をさがす問題になる
  const pools: { z: number; m: number; n: number }[] = [];
  items.forEach((it, i) => {
    let p = { z: it.want - (before[i] ?? 0), m: it.weight, n: 1 };
    for (let q = pools.at(-1); q && q.z > p.z; q = pools.at(-1)) {
      p = { z: (q.z * q.m + p.z * p.m) / (q.m + p.m), m: q.m + p.m, n: q.n + p.n };
      pools.pop();
    }
    pools.push(p);
  });
  const top = hi - (sum - gap);
  const z = pools.flatMap(p => Array.from({ length: p.n }, () => Math.max(lo, Math.min(top, p.z))));
  return z.map((v, i) => v + (before[i] ?? 0));
}
