/**
 * 国の予算の川（広い画面）。出どころの束が上から池に入り、使いみちの束が池から出て、下の列に着く。
 * 横は 1440 を幅いっぱいに伸ばして使う（高さは px のまま）。文字が入る間は、画面の幅から計算して空ける。
 */
import { clamp, countLines, f2, guessWidth, lineUnit, minRadius, offsets, pointAt, sCurve, shades, shortAmount, smallOf, strand, strokes, sum } from './lines.ts';
import type { AmountOf, Counted, Cubic, FlowItem, Measure, Pt, Stroke } from './lines.ts';

/** 図の横の大きさ（左右の余白 40 を含む） */
export const W = 1440;
const M = 40;
/** 出どころの文字が使える右の端。その右は、呼ぶ側の見出しと文（ASIDE から右） */
const SRC_R = 960;
export const ASIDE = 1016;
/** 池 */
export const POOL = { cx: 466, cy: 262, rx: 350, ry: 82 } as const;
/** 線の間（中心から中心）に対する、線の太さの割合。間 3.7・太さ 2.1 が、いちばん落ちついて見える */
const THICK = 2.1 / 3.7;

export interface RiverStream {
  item: FlowItem;
  n: number;
  dash: boolean;
  /** 束の左の端と幅（文字の側：出どころは上の端、使いみちは下の端） */
  x: number;
  w: number;
  strokes: Stroke[];
  /** すき間を調べる点の並び（左の端の線、右の端の線） */
  edge: [Pt[], Pt[]];
}

/** 出どころの名前の置き方。side：束の右に名前と金額／stand：名前を縦に、金額を上に／list：図の上に並べて書く */
export type SourceLabels = 'side' | 'stand' | 'list';

export interface RiverLayout {
  h: number;
  /** 池の中心の高さ */
  cy: number;
  /** 線1本の金額（億円） */
  unit: number;
  /** 線の間と太さ（1440 のとき） */
  s: number;
  sw: number;
  up: RiverStream[];
  down: RiverStream[];
  labels: SourceLabels;
  /** 出どころの名前を2行に折る（金額を上に書いて、数字の高さをそろえる） */
  fold: boolean;
  /** 出どころの線がはじまる高さ */
  y0: number;
  /** 出どころの文字に使ってよい幅（図の座標） */
  labelW: number[];
  /** 使いみちの列の幅（図の座標。合わせて W−2×40） */
  cols: number[];
  /** 使いみちの金額の大きさ（px） */
  numPx: number;
}

export interface RiverOptions {
  /** 図の幅（px） */
  width: number;
  /** 全体の金額（億円）。無ければ、使いみちの合計 */
  total?: number;
  /** 右上の、呼ぶ側の文のために空けておく高さ（px） */
  asideH?: number;
  amount: AmountOf;
  measure?: Measure;
}

const rim = (x: number): number => POOL.ry * Math.sqrt(1 - clamp(Math.abs(x - POOL.cx) / POOL.rx, 0, 1) ** 2);

interface Box { x: number; w: number }
interface Run { n: number; dash: boolean; a: Pt; b: Pt; hw: number }
interface Shape { P: Cubic; lean: number; L: Pt[]; R: Pt[]; r: number }

/** 太い束がきつく曲がるときは、線を真横に離す（直角に離すと、内側の線が乱れる） */
const leanOf = (hw: number, r: number): number => clamp(((hw + 4) / r - 0.55) / 0.35, 0, 1);

function shapeOf(run: Run, k0: number, k1: number, pts: number): Shape {
  const P = sCurve(run.a, run.b, k0, k1), r = minRadius(P, 24), lean = leanOf(run.hw, r), L: Pt[] = [], R: Pt[] = [];
  for (let i = 0; i <= pts; i++) {
    L.push(pointAt(P, -run.hw, i / pts, lean));
    R.push(pointAt(P, run.hw, i / pts, lean));
  }
  return { P, lean, L, R, r };
}

const near = (A: readonly Pt[], B: readonly Pt[]): number => {
  let m = Infinity;
  for (const a of A) for (const b of B) {
    const dx = a[0] - b[0], dy = a[1] - b[1], d = dx * dx + dy * dy;
      if (d < m) m = d;
  }
  return Math.sqrt(m);
};
/** となりの束と交わっているか（同じ高さで、右の束の左の端が、左の束の右の端より左にある） */
const crosses = (A: readonly Pt[], B: readonly Pt[]): boolean => {
  let j = 1;
  for (const a of A) {
    while (j < B.length - 1 && (B[j]?.[1] ?? 0) < a[1]) j++;
    const p = B[j - 1], q = B[j];
    if (!p || !q || a[1] < p[1] || a[1] > q[1]) continue;
    const t = (a[1] - p[1]) / (q[1] - p[1] || 1);
    if (p[0] + (q[0] - p[0]) * t < a[0]) return true;
  }
  return false;
};

/**
 * となりどうしが触れない曲がり方をさがす。束を左から順に見て、両どなりとの間がいちばん空き、曲がりがゆるい形をえらぶ。これを何度かくり返す。
 * keep は、線が入ってはいけない所（呼ぶ側の文）
 */
function settle(runs: readonly Run[], keep: readonly { x0: number; x1: number; y1: number }[]): { shapes: Shape[]; gap: number } {
  const PTS = 26, cache = new Map<string, Shape>();
  const get = (i: number, k: Pt): Shape | null => {
    const run = runs[i];
    if (!run) return null;
    const key = `${i}:${k[0]}:${k[1]}`, hit = cache.get(key);
    if (hit) return hit;
    const s = shapeOf(run, k[0], k[1], PTS);
    cache.set(key, s);
    return s;
  };
  // 同じ形・同じ組み合わせの点は、何度も回るあいだに変わらない。1度だけ計算する
  const own = new Map<Shape, number>(), both = new Map<Shape, Map<Shape, number>>();
  const alone = (i: number, k: Pt): number => {
    const s = get(i, k), run = runs[i];
    if (!s || !run) return 0;
    const known = own.get(s);
    if (known !== undefined) return known;
    let v = -Math.max(0, Math.min(run.hw, 90) + 30 - s.r) * 1.6 - Math.abs(k[0] - 0.5) * 9 - Math.abs(k[1] - 0.5) * 9;
    for (const b of keep) for (const p of s.R) if (p[0] > b.x0 && p[0] < b.x1 && p[1] < b.y1) v -= 40 + (b.y1 - p[1]);
    own.set(s, v);
    return v;
  };
  const beside = (A: Shape, B: Shape): number => {
    if (crosses(A.R, B.L)) return -600;
    const g = near(A.R, B.L) - 2.1;
    return g < 10 ? g * 24 - 260 : Math.min(g, 26) * 2.2;
  };
  const pair = (A: Shape | null, B: Shape | null): number => {
    if (!A || !B) return 0;
    let known = both.get(A);
    if (!known) both.set(A, (known = new Map()));
    let v = known.get(B);
    if (v === undefined) known.set(B, (v = beside(A, B)));
    return v;
  };
  const K: Pt[] = runs.map(() => [0.48, 0.48]);
  const grid: number[] = [];
  for (let v = 0.24; v <= 0.801; v += 0.08) grid.push(+v.toFixed(2));
  const improve = (i: number, tries: readonly Pt[]): void => {
    let best = -Infinity, bk = K[i] ?? [0.48, 0.48];
    const L = i ? get(i - 1, K[i - 1] ?? bk) : null, R = i < runs.length - 1 ? get(i + 1, K[i + 1] ?? bk) : null;
    for (const k of tries) {
      const s = alone(i, k) + pair(L, get(i, k)) + pair(get(i, k), R);
      if (s > best) { best = s; bk = k; }
    }
    K[i] = bk;
  };
  const all = grid.flatMap(a => grid.map((b): Pt => [a, b]));
  for (let q = 0; q < 3; q++) runs.forEach((_, i) => improve(i, all));
  for (let q = 0; q < 2; q++) runs.forEach((_, i) => {
    const [a, b] = K[i] ?? [0.48, 0.48];
    improve(i, [-0.04, 0, 0.04].flatMap(u => [-0.04, 0, 0.04].map((v): Pt => [clamp(+(a + u).toFixed(2), 0.2, 0.84), clamp(+(b + v).toFixed(2), 0.2, 0.84)])));
  });
  const shapes = runs.map((_, i) => get(i, K[i] ?? [0.48, 0.48])).filter((s): s is Shape => !!s);
  let gap = Infinity;
  shapes.forEach((s, i) => {
    const b = shapes[i + 1];
    if (b) gap = Math.min(gap, crosses(s.R, b.L) ? -1 : near(s.R, b.L) - 2.1);
    for (const box of keep) if (s.R.some(p => p[0] > box.x0 && p[0] < box.x1 && p[1] < box.y1)) gap = Math.min(gap, 0);
  });
  return { shapes, gap };
}

/** 束の中の線の間が、いちばんつまる所の割合（1＝つまらない）。真横に離した束は、寝るほど線がつまる */
const tightest = (g: Shape): number => {
  let m = 1;
  g.L.forEach((p, i) => {
    const b = g.L[i + 1];
    if (b) m = Math.min(m, 1 - g.lean * (1 - (b[1] - p[1]) / (Math.hypot(b[0] - p[0], b[1] - p[1]) || 1)));
  });
  return m;
};

/** 池のふちでの、束の置き場所。合わせた幅を T に近づけ、間は 14〜110 */
function slots(ns: readonly number[], s: number, T: number): Box[] {
  const total = sum(ns) * s, gaps = Math.max(1, ns.length - 1);
  const gap = clamp((T - total) / gaps, Math.min(14, (650 - total) / gaps), 110);
  let x = POOL.cx - (total + gap * (ns.length - 1)) / 2;
  return ns.map(n => {
    const b = { x, w: n * s };
    x += b.w + gap;
    return b;
  });
}
const farEdge = (b: Box): number => (Math.abs(b.x - POOL.cx) > Math.abs(b.x + b.w - POOL.cx) ? b.x : b.x + b.w);

/** 使いみちの列。みな同じ幅から始めて、束や文字が入らない列だけを広げる。入りきらなければ null */
export function columnsOf(need: readonly number[], room: number): number[] | null {
  if (!need.length) return [];
  if (sum(need) > room + 0.01) return null;
  const fixed = new Set<number>();
  for (;;) {
    const free = need.length - fixed.size, each = free ? (room - sum([...fixed].map(i => need[i] ?? 0))) / free : 0;
    const over = need.findIndex((n, i) => !fixed.has(i) && n > each + 0.01);
    if (over < 0) return need.map((n, i) => (fixed.has(i) ? n : each));
    fixed.add(over);
  }
}

/** 名前を2行までにしたときの幅 */
const foldedWidth = (name: string, size: number, m: Measure): number => {
  const n = [...name].length, w = m(name, size, 'name');
  return n <= 5 ? w : Math.min(w, (w / n) * Math.min(7, Math.ceil(n / 2) + 1));
};

interface Fit { s: number; labels: SourceLabels; fold: boolean; numPx: number }

/** 広い画面の川。どうしても入らないとき（使いみちが多く、画面がせまいとき）は null（細い画面の形を使う） */
export function riverWide(src: readonly FlowItem[], use: readonly FlowItem[], o: RiverOptions): RiverLayout | null {
  const width = Math.min(W, o.width), q = width / W, m = o.measure ?? guessWidth;
  const total = o.total ?? sum(use.map(u => u.oku)), unit = lineUnit(total), lines = Math.round(total / unit);
  const S = countLines(src, unit, lines), U = countLines(use, unit, lines);
  const big = clamp(0.032 * width, 34, 46), srcNum = clamp(0.018 * width, 21, 26);
  const w1 = (c: Counted<FlowItem> | undefined, s: number): number => Math.max(1, c?.n ?? 1) * s;

  /** 出どころの金額の幅（兆円でないときは、小さな単位も） */
  const numW = (item: FlowItem): number => {
    const a = shortAmount(o.amount(item));
    return m(a.num, srcNum, 'num') + m(smallOf(a), 15, 'name');
  };
  const topOf = (fit: Fit): { x: number[]; labelW: number[] } | null => {
    if (!S.length) return { x: [], labelW: [] };
    const lab = S.map(({ item }) => {
      const num = numW(item);
      if (fit.labels === 'list') return 0;
      if (fit.labels === 'stand') return 0;
      return Math.max(num, fit.fold ? foldedWidth(item.name, 15, m) : m(item.name, 15, 'name')) / q;
    });
    const lead = fit.labels === 'side' ? 8 : 0;
    const need = S.map((c, i) => (fit.labels === 'stand' ? Math.max(w1(c, fit.s) + 24 / q, (numW(c.item) + 4) / q) : w1(c, fit.s) + lead + (lab[i] ?? 0)));
    const room = SRC_R - M, pad0 = S.length > 1 ? (room - sum(need)) / (S.length - 1) : room - sum(need);
    if (pad0 < (S.length > 1 ? (fit.labels === 'list' ? 26 : 8) : 0)) return null;
    const pad = S.length > 1 ? Math.min(pad0, 84) : 0, last = S.length - 1;
    // 束の群れ（最後の文字はのぞく）のまんなかを、池のまんなかに。左の余白と、右の文字の端は出ない
    const body = sum(need) + pad * last - (lab[last] ?? 0) - lead - (fit.labels === 'stand' ? 24 / q : 0);
    let x = clamp(POOL.cx - body / 2, M, Math.max(M, SRC_R - (body + (lab[last] ?? 0) + lead)));
    const xs = need.map(n => { const at = x; x += n + pad; return at; });
    return { x: xs, labelW: lab };
  };
  const colsOf = (fit: Fit): number[] | null =>
    columnsOf(U.map(c => {
      const a = o.amount(c.item);
      return Math.max(w1(c, fit.s) + 14, (Math.max(foldedWidth(c.item.name, 17, m), m(a.num, fit.numPx, 'num') + 3 + m(smallOf(a), 15, 'name')) + 12) / q);
    }), W - 2 * M);

  const tries: Omit<Fit, 'numPx'>[] = [
    { s: 3.7, labels: 'side', fold: false }, { s: 3.5, labels: 'side', fold: false },
    { s: 3.7, labels: 'side', fold: true }, { s: 3.5, labels: 'side', fold: true }, { s: 3.3, labels: 'side', fold: true },
    ...[3.7, 3.4, 3.1, 2.8].map(s => ({ s, labels: 'stand' as const, fold: false })),
    ...[3.7, 3.2, 2.8].map(s => ({ s, labels: 'list' as const, fold: false })),
  ];
  for (const t of tries) for (const step of [1, 0.8, 0.68]) {
    const fit: Fit = { ...t, numPx: Math.max(26, Math.round(big * step * 10) / 10) };
    const slotRoom = (n: number): boolean => lines * t.s + (n - 1) * 13 <= 650;
    if (!slotRoom(S.length) || !slotRoom(U.length)) continue;
    const top = topOf(fit), cols = colsOf(fit);
    if (!top || !cols) continue;

    const { s } = fit, longest = Math.max(0, ...S.map(c => [...c.item.name].length));
    const y0 = fit.labels === 'stand' ? 34 : 0, straight = fit.labels === 'stand' ? Math.max(50, y0 + longest * 15.5 - 8) : 50, down = straight - 50;
    const cy = POOL.cy + down, topW = Math.min(650, Math.max(612, sum(S.map(c => w1(c, s))) + (S.length - 1) * 14)), botW = Math.min(650, Math.max(556, sum(U.map(c => w1(c, s))) + (U.length - 1) * 14));
    const rt = slots(S.map(c => Math.max(1, c.n)), s, topW), rb = slots(U.map(c => Math.max(1, c.n)), s, botW);
    const runsT = S.map((c, i): Run => {
      const r = rt[i] ?? { x: 0, w: 0 }, w = w1(c, s);
      return { n: c.n, dash: c.dash, a: [(top.x[i] ?? 0) + w / 2, straight], b: [r.x + r.w / 2, cy - rim(farEdge(r)) + 5], hw: ((Math.max(1, c.n) - 1) * s) / 2 };
    });
    let x = M;
    const colX = cols.map(c => { const at = x; x += c; return at; });
    let best: { h: number; mark: number; got: ReturnType<typeof settle> } | null = null;
    // 横に長く流れる束が多いと、低いままでは束どうしが近づき、太い束は寝た所で線がつまる。足りなければ、川を長くする
    for (const extra of [0, 70, 150, 250, 370, 500]) {
      const h = 612 + down + Math.max(0, (o.asideH ?? 440) - 440) + extra;
      const runsB = U.map((c, i): Run => {
        const r = rb[i] ?? { x: 0, w: 0 };
        return { n: c.n, dash: c.dash, a: [r.x + r.w / 2, cy + rim(farEdge(r)) - 5], b: [(colX[i] ?? 0) + w1(c, s) / 2, h], hw: ((Math.max(1, c.n) - 1) * s) / 2 };
      });
      const got = settle(runsB, [{ x0: ASIDE - 16, x1: W + 9, y1: (o.asideH ?? 440) + 14 }, { x0: 824, x1: 1000, y1: cy + 84 }]);
      const steep = Math.min(1, ...got.shapes.map(tightest)), mark = Math.min(11, got.gap) / 11 + Math.min(0.62, steep);
      if (!best || mark > best.mark + 0.02) best = { h, mark, got };
      if (got.gap >= 11 && steep >= 0.62) break;
    }
    const upGot = settle(runsT, []);
    if (!best) continue;
    const make = (c: Counted<FlowItem>, sh: Shape | undefined, seed: number, box: Box, lead: boolean): RiverStream => {
      const ls = sh && c.n ? strand(sh.P, { o0: offsets(c.n, s), lean: sh.lean, seg: 6 }) : [];
      const ds = ls.map(l => (lead ? l.d.replace(/^M([\d.-]+) ([\d.-]+)/, (_, a: string, b: string) => `M${a} ${y0}V${b}`) : l.d));
      return { item: c.item, n: c.n, dash: c.dash, x: box.x, w: box.w, strokes: strokes(ds, shades(c.n, seed), c.dash), edge: [sh?.L ?? [], sh?.R ?? []] };
    };
    return {
      h: best.h, cy, unit, s, sw: s * THICK, labels: fit.labels, fold: fit.fold, y0, labelW: top.labelW, cols, numPx: fit.numPx,
      up: S.map((c, i) => make(c, upGot.shapes[i], i + 1, { x: top.x[i] ?? 0, w: w1(c, s) }, true)),
      down: U.map((c, i) => make(c, best.got.shapes[i], i + 11, { x: colX[i] ?? 0, w: w1(c, s) }, false)),
    };
  }
  return null;
}

/** 同じ川は1度だけ計算する（川と、その下の内訳が同じ形を使う。画面を行き来しても計算しなおさない） */
const kept = new Map<string, RiverLayout | null>();
export function riverOf(src: readonly FlowItem[], use: readonly FlowItem[], o: RiverOptions): RiverLayout | null {
  const say = (i: FlowItem): string => {
    const a = o.amount(i);
    return [i.id, i.name, i.oku, smallOf(a), a.num].join(':');
  };
  const key = [o.width, o.total, o.asideH, src.map(say).join(), use.map(say).join()].join('|'), hit = kept.get(key);
  if (hit !== undefined) return hit;
  const l = riverWide(src, use, o);
  if (kept.size > 20) kept.clear();
  kept.set(key, l);
  return l;
}

/** 計算する幅のきざみ（いつもせまいほうに合わせる）。幅が1px変わるたびに、線を計算しなおさない */
const STEPS = [1440, 1360, 1240, 1130, 1024];
export const stepOf = (w: number): number => STEPS.find(s => s <= w) ?? 1024;

/** 楕円を、短い曲線をつないで描く（長くて平らな曲線のままだと、描く区画の境目で線がずれて見えることがある） */
export function oval(cx: number, cy: number, rx: number, ry: number, n = 56): string {
  const a = (i: number): number => (i / n) * 2 * Math.PI, c = 1 / Math.cos(Math.PI / n);
  let d = `M${f2(cx + rx)} ${f2(cy)}`;
  for (let i = 1; i <= n; i++) d += `Q${f2(cx + rx * c * Math.cos(a(i - 0.5)))} ${f2(cy + ry * c * Math.sin(a(i - 0.5)))} ${f2(cx + rx * Math.cos(a(i)))} ${f2(cy + ry * Math.sin(a(i)))}`;
  return d + 'z';
}

/** 池のふちの線（大きさの割合・下へのずれ・濃さの割合・太さ・色） */
export const RINGS: readonly { q: number; dy: number; o: number; w: number; k: number }[] = [
  { q: 1, dy: 0, o: 1, w: 2.2, k: 3 }, { q: 0.965, dy: 0.4, o: 1, w: 1.4, k: 4 }, { q: 0.93, dy: 0.9, o: 0.95, w: 2, k: 2 }, { q: 0.895, dy: 1.5, o: 0.8, w: 1.3, k: 5 },
  { q: 0.855, dy: 2.2, o: 0.8, w: 1.9, k: 2 }, { q: 0.815, dy: 3, o: 0.6, w: 1.3, k: 4 }, { q: 0.77, dy: 3.9, o: 0.7, w: 1.6, k: 2 }, { q: 0.725, dy: 4.9, o: 0.4, w: 1.2, k: 3 },
];
