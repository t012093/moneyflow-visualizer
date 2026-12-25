/**
 * お金の流れの図の道具：線の束の形・濃さの割りふり・線の数の配り方・束どうしのすき間の測り方。
 * どれも数を受け取って形を返すだけで、画面には触れない。
 */

/** 図に出す1つの項目（財源・使いみち・内訳） */
export interface FlowItem {
  id: string;
  name: string;
  /** 金額（億円） */
  oku: number;
  /** 兆円・億円での金額のことば（lib/format.ts の amountParts）。無ければ、oku から */
  words?: AmountParts;
}

/** 点（図の座標） */
export type Pt = readonly [number, number];
/** 3次曲線（はじめ・曲がりの点2つ・おわり） */
export type Cubic = readonly [Pt, Pt, Pt, Pt];
/** 1本の線。p は、すき間を調べるための点の並び（頼んだときだけ） */
export interface Line {
  d: string;
  p: Pt[];
}
/** 同じ濃さの線をまとめたもの（k：0〜5 の濃さ、dash：点線） */
export interface Stroke {
  k: number;
  d: string;
  dash: boolean;
}

/** 小数1桁までの数字（図の座標） */
export const f1 = (n: number): string => {
  const s = String(Math.round(n * 10) / 10);
  return s === '-0' ? '0' : s;
};
/** 小数2桁までの数字（細い画面の、こまかい間隔） */
export const f2 = (n: number): string => {
  const s = String(Math.round(n * 100) / 100);
  return s === '-0' ? '0' : s;
};
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const sum = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0);

/* ---------- 線1本がいくらか、何本か ---------- */

/** 1兆円（億円で） */
export const CHO = 1e4;
/** 1,000億円（億円で） */
export const SENOKU = 1e3;

/** 線1本の金額（億円）。全体が cut（兆円）以上なら1兆円、それより小さければ1,000億円 */
export const lineUnit = (totalOku: number, cut = 15): number => (totalOku >= cut * CHO ? CHO : SENOKU);

/** 線1本の金額のことば（図の説明に使う） */
export const unitText = (unit: number): string => (unit >= CHO ? '1兆円' : '1,000億円');

/** 配られた線の数 */
export interface Counted<T> {
  item: T;
  /** 引く線の数。金額があれば1本以上（点線の1本を含む） */
  n: number;
  /** 全体の線の数のうちに入っているか。入らない小さなものは、束の外に点線を1本引く */
  inTrunk: boolean;
  /** 線1本に満たないので、点線にする */
  dash: boolean;
}

/**
 * 線を金額のとおりに配る（余りの大きい順）。合わせて lines 本。
 * 線1本に満たないものは点線の1本にする（配られなかったものは束の外へ）。金額がないものは0本。
 */
export function countLines<T extends { oku: number }>(items: readonly T[], unit: number, lines = Math.round(sum(items.map(i => Math.max(0, i.oku))) / unit)): Counted<T>[] {
  const v = items.map(i => (Number.isFinite(i.oku) ? Math.max(0, i.oku) / unit : 0));
  const n = v.map(Math.floor);
  const rest = (i: number): number => (v[i] ?? 0) - Math.floor(v[i] ?? 0);
  const order = v.map((_, i) => i).sort((a, b) => rest(b) - rest(a) || a - b);
  let left = lines - sum(n);
  for (const i of order) if (left > 0 && (v[i] ?? 0) > 0) { n[i] = (n[i] ?? 0) + 1; left--; }
  // 内訳の合計が全体より大きいときは、余りの小さい順に減らす
  while (left < 0 && n.some(x => x > 1)) for (const i of [...order].reverse()) if (left < 0 && (n[i] ?? 0) > 1) { n[i] = (n[i] ?? 0) - 1; left++; }
  return items.map((item, i) => {
    const x = v[i] ?? 0, got = n[i] ?? 0;
    return { item, n: x > 0 ? Math.max(1, got) : 0, inTrunk: got > 0, dash: x > 0 && x < 0.9999 };
  });
}

/* ---------- 濃さ ---------- */

const rnd = (i: number): number => {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
const WEIGHT = [0.2, 0.22, 0.22, 0.18, 0.11, 0.07];

/** n 本の線の濃さ（0〜5）。毎回同じ並び。同じ濃さは3本つづかず、うすい線は1〜2本おきに入る */
export function shades(n: number, seed = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = out[i - 1], b = out[i - 2];
    let k = 0;
    for (let q = 0; q < 12; q++) {
      const r = rnd(i + seed * 97 + q * 31);
      let acc = 0;
      k = 0;
      while (k < 5 && r > (acc += WEIGHT[k] ?? 0)) k++;
      if (!((a === k && b === k) || (k >= 4 && a === k))) break;
    }
    out.push(k);
  }
  return out;
}

/** 線を、濃さごとに1本の path にまとめる（描く要素の数を減らす） */
export function strokes(ds: readonly string[], sh: readonly number[], dash = false): Stroke[] {
  const g = new Map<number, string>();
  ds.forEach((d, i) => {
    // 点線の1本は、うすい色では見えにくいので、濃いほうの4つから
    const k = dash ? Math.min(sh[i] ?? 1, 2) : (sh[i] ?? 1);
    g.set(k, (g.get(k) ?? '') + d);
  });
  return [...g].sort((a, b) => a[0] - b[0]).map(([k, d]) => ({ k, d, dash }));
}

/* ---------- 曲線に沿う線の束 ---------- */

const cub = (a: number, b: number, c: number, d: number, t: number): number => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};
const dcub = (a: number, b: number, c: number, d: number, t: number): number => {
  const u = 1 - t;
  return 3 * u * u * (b - a) + 6 * u * t * (c - b) + 3 * t * t * (d - c);
};
/** なめらかに 0→1 */
export const ease = (t: number): number => t * t * (3 - 2 * t);

/** 縦の S 字の芯。k0・k1 は、曲がりはじめと曲がりおわりの深さ（0〜1） */
export const sCurve = (a: Pt, b: Pt, k0 = 0.5, k1 = 0.5): Cubic => [a, [a[0], a[1] + (b[1] - a[1]) * k0], [b[0], b[1] - (b[1] - a[1]) * k1], b];

/** 芯からの離れ off のところの点。lean=0 は線の向きに直角に離し（間がそろう）、1 は真横に離す（太い束がきつく曲がっても、線が乱れない） */
export function pointAt(P: Cubic, off: number, t: number, lean = 0): Pt {
  const [p0, p1, p2, p3] = P;
  const dx = dcub(p0[0], p1[0], p2[0], p3[0], t), dy = dcub(p0[1], p1[1], p2[1], p3[1], t), L = Math.hypot(dx, dy) || 1e-6;
  return [cub(p0[0], p1[0], p2[0], p3[0], t) + ((dy / L) * (1 - lean) + lean) * off, cub(p0[1], p1[1], p2[1], p3[1], t) - (dx / L) * off * (1 - lean)];
}

export interface StrandOptions {
  /** はじめとおわりの、線ごとの離れ */
  o0: readonly number[];
  o1?: readonly number[];
  /** 区切りの数 */
  seg?: number;
  /** すき間を調べる点の数 */
  dense?: number;
  lean?: number;
  /** 座標の桁（細い画面では2桁） */
  fine?: boolean;
}

/** n 本の線の、芯からの離れ（まんなかが 0） */
export const offsets = (n: number, s: number): number[] => Array.from({ length: n }, (_, j) => (j - (n - 1) / 2) * s);

/** 芯 P に沿う線の束。線ごとの離れの順が変わらないかぎり、束の中の線は交わらない */
export function strand(P: Cubic, o: StrandOptions): Line[] {
  const { o0, o1 = o0, seg = 6, dense = 0, lean = 0 } = o, f = o.fine ? f2 : f1;
  return o0.map((a, j) => {
    const b = o1[j] ?? a, at = (t: number): Pt => pointAt(P, a + (b - a) * ease(t), t, lean);
    const der = (t: number): Pt => {
      const h = 1e-3, t0 = Math.max(0, t - h), t1 = Math.min(1, t + h), u = at(t0), v = at(t1);
      return [(v[0] - u[0]) / (t1 - t0), (v[1] - u[1]) / (t1 - t0)];
    };
    let p = at(0), v = der(0), d = `M${f(p[0])} ${f(p[1])}`;
    const k = 1 / seg / 3;
    for (let i = 1; i <= seg; i++) {
      const q = at(i / seg), w = der(i / seg);
      d += `C${f(p[0] + v[0] * k)} ${f(p[1] + v[1] * k)} ${f(q[0] - w[0] * k)} ${f(q[1] - w[1] * k)} ${f(q[0])} ${f(q[1])}`;
      p = q;
      v = w;
    }
    return { d, p: dense ? Array.from({ length: dense + 1 }, (_, i) => at(i / dense)) : [] };
  });
}

/** 芯の、いちばんきつい曲がりの半径。束の幅の半分より小さいと、直角に離した内側の線が乱れる */
export function minRadius(P: Cubic, steps = 40): number {
  const [p0, p1, p2, p3] = P;
  const g = (u: number): Pt => [dcub(p0[0], p1[0], p2[0], p3[0], u), dcub(p0[1], p1[1], p2[1], p3[1], u)];
  let m = 1e9;
  for (let i = 1; i < steps; i++) {
    const h = 1e-3, t = i / steps, a = g(t - h), b = g(t + h), c = g(t);
    const k = Math.abs(Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0])) / (2 * h * Math.hypot(c[0], c[1]));
    if (k > 0) m = Math.min(m, 1 / k);
  }
  return m;
}

/** 点の並び2つの、いちばん近いところの距離（点と線分） */
export function lineGap(A: readonly Pt[], B: readonly Pt[]): number {
  let m = Infinity;
  for (const p of A)
    for (let i = 1; i < B.length; i++) {
      const a = B[i - 1], b = B[i];
      if (!a || !b) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1e-9), 0, 1);
      m = Math.min(m, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
  return m;
}

/* ---------- 金額の文字と、幅のめやす ---------- */

/** 金額の文字。pre は、数字の前に小さく書くことば（「約」） */
export interface AmountParts {
  num: string;
  unit: string;
  pre?: string;
}
/** 金額の書き方（数字と単位） */
export type AmountOf = (item: FlowItem) => AmountParts;
/** 数字のまわりの小さな文字（幅を測るとき） */
export const smallOf = (a: AmountParts): string => (a.pre ?? '') + a.unit;

/** 出どころの金額：兆円は数字だけ（図の説明に「単位は兆円」とある）。ほかの単位は、読みちがえないように単位も書く */
export const shortAmount = (a: AmountParts): AmountParts => (a.unit === '兆円' ? { num: a.num, unit: '' } : a);

/** 文字の幅を返す関数（kind：name＝日本語の書体の太字、num＝大きな数の書体） */
export type Measure = (text: string, size: number, kind: 'name' | 'num') => number;

/** 書体を読み込む前でも同じ答えになる、文字の幅のめやす（少し広め） */
export const guessWidth: Measure = (text, size) => {
  let w = 0;
  for (const c of text) w += c.charCodeAt(0) > 255 ? 1.02 : /[.,:]/.test(c) ? 0.28 : 0.6;
  return w * size;
};
