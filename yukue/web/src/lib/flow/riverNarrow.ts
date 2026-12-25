/**
 * 国の予算の川（細い画面）。池から出た線は左の幹になって下り、使いみちの行のたびに、その分が右へ分かれる。
 * 横は 390 を幅いっぱいに伸ばして使う。縦は px のまま（600px からは 1.5倍）。
 */
import { clamp, countLines, f2, guessWidth, lineUnit, minRadius, offsets, sCurve, shades, shortAmount, smallOf, strand, strokes, sum, pointAt } from './lines.ts';
import type { AmountOf, Counted, Cubic, FlowItem, Measure, Stroke } from './lines.ts';
import { bendHeight, bendPaths, peel, shadesOfUse } from './peel.ts';
import type { Branch } from './peel.ts';

/** 図の横の大きさ */
export const WN = 390;
const M = 16;
/** 出どころの名前の列（縦書き）の下から、池まで */
const TOP_Y = 26;
export const POOL_N = { cx: 195, cy: 226, rx: 165, ry: 42 } as const;
/** 池の下の曲がりの高さ。池に隠れる分（HID）だけ上から始める */
const BEND = 118, HID = 34;
/** 使いみちどうしの間 */
const GAP = 3.4;
/** 幹の幅（いちばん左の線から、いちばん右の線まで） */
const TRUNK = 152.6;

export interface NarrowSource { item: FlowItem; n: number; dash: boolean; strokes: Stroke[]; x: number; nameX: number }
export interface NarrowUse { item: FlowItem; n: number; strokes: Stroke[]; bend: Stroke[]; h: number; /** 文字の左の端 */ pad: number; /** 幹が細くなって、名前と金額を1行に置ける行 */ slim: boolean }
export interface NarrowLayout {
  unit: number;
  /** 1.5倍か（600px から） */
  z: number;
  sw: number;
  /** 出どころの文字を図の中に置けるか。置けないときは、図の上に並べて書く */
  labels: 'stand' | 'list';
  up: NarrowSource[];
  down: NarrowUse[];
  /** 池のまんなか・池の下の端・曲がりの終わり */
  cy: number;
  poolEnd: number;
  h: number;
  /** 文字の左の端（池の下の見出しと、幹が太いあいだの行） */
  text: number;
  xs: number[][];
}

export interface NarrowOptions { width: number; total?: number; amount: AmountOf; measure?: Measure }

const rim = (x: number): number => POOL_N.ry * Math.sqrt(1 - clamp(Math.abs(x - POOL_N.cx) / POOL_N.rx, 0, 1) ** 2);
const wide = (c: Counted<FlowItem>, s: number): number => (Math.max(1, c.n) - 1) * s;

/** 出どころの名前を縦に書いてみて、線にかかるなら、名前と金額を図の外に並べる */
export const riverNarrow = (src: readonly FlowItem[], use: readonly FlowItem[], o: NarrowOptions): NarrowLayout => lay(src, use, o, true) ?? lay(src, use, o, false);

function lay(src: readonly FlowItem[], use: readonly FlowItem[], o: NarrowOptions, inside: false): NarrowLayout;
function lay(src: readonly FlowItem[], use: readonly FlowItem[], o: NarrowOptions, inside: boolean): NarrowLayout | null;
function lay(src: readonly FlowItem[], use: readonly FlowItem[], o: NarrowOptions, inside: boolean): NarrowLayout | null {
  const z = o.width >= 600 ? 1.5 : 1, q = o.width / WN, m = o.measure ?? guessWidth;
  const total = o.total ?? sum(use.map(u => u.oku)), unit = lineUnit(total), lines = Math.round(total / unit);
  const S = countLines(src, unit, lines), U = countLines(use, unit, lines);
  const nameW = (z > 1 ? 21 : 19) / q, namePx = z > 1 ? 16 : 15, numPx = z > 1 ? 24 : 18;
  const numW = (i: FlowItem): number => {
    const a = shortAmount(o.amount(i));
    return (m(a.num, numPx, 'num') + m(smallOf(a), 15, 'name') + 5) / q;
  };

  // 出どころ：名前と金額が入る線の間をさがす。入らなければ、文字を図の外に出す
  const room = WN - 2 * M, long = Math.max(0, ...S.map(c => [...c.item.name].length)) * namePx * 1.03 > (POOL_N.cy - POOL_N.ry - TOP_Y) * z - 4;
  let s0 = 1.55, labels: NarrowLayout['labels'] = 'list', need: number[] = [];
  for (const s of [1.55, 1.4, 1.25, 1.15]) {
    const n = S.map(c => Math.max(wide(c, s) + nameW, numW(c.item)));
    if (!inside || long || sum(n) + (S.length - 1) * 4 > room) continue;
    s0 = s;
    need = n;
    labels = 'stand';
    break;
  }
  if (labels === 'list') {
    s0 = Math.min(1.55, (room - (S.length - 1) * 9) / Math.max(1, sum(S.map(c => wide(c, 1)))));
    need = S.map(c => wide(c, s0));
  }
  const y0 = labels === 'stand' ? TOP_Y : 0, drop = labels === 'stand' ? 0 : TOP_Y + 40, cy = POOL_N.cy - drop;
  const free = (room - sum(need)) / Math.max(1, S.length - 1), gap = Math.min(free, 46);
  const all = sum(need) + gap * Math.max(0, S.length - 1);
  let x = S.length === 1 || gap < free ? POOL_N.cx - all / 2 : M;
  const ringW = 262, s1 = Math.min(1.32, (ringW - (S.length - 1) * 8) / Math.max(1, sum(S.map(c => wide(c, 1))))), body = sum(S.map(c => wide(c, s1)));
  const ringGap = Math.min(46, (ringW - body) / Math.max(1, S.length - 1));
  let e = POOL_N.cx - (body + ringGap * (S.length - 1)) / 2;
  const seen: { P: Cubic; w0: number; w1: number; name: number; y: number }[] = [];
  const up = S.map((c, i): NarrowSource => {
    // 名前は、線が流れていくのと反対の側に書く
    const w = wide(c, s0), left = labels === 'stand' && e + wide(c, s1) / 2 > x + (need[i] ?? 0) / 2, bx = left ? x + nameW : x, w1 = wide(c, s1), far = Math.abs(e - POOL_N.cx) > Math.abs(e + w1 - POOL_N.cx) ? e : e + w1;
    const P = sCurve([bx + w / 2, y0], [e + w1 / 2, cy - rim(far) + 5], 0.56, 0.4), lean = clamp(((w / 2 + 3) / minRadius(P) - 0.6) / 0.35, 0, 1);
    const ls = c.n ? strand(P, { o0: offsets(c.n, s0), o1: offsets(c.n, s1), lean, seg: 5, fine: true }) : [];
    const r: NarrowSource = { item: c.item, n: c.n, dash: c.dash, strokes: strokes(ls.map(l => l.d), shades(c.n, i + 1), c.dash), x, nameX: left ? x : x + w + 4 / q };
    seen.push({ P, w0: w, w1, name: r.nameX, y: 28 + ([...c.item.name].length * namePx * 1.03) / z });
    x += (need[i] ?? 0) + gap;
    e += w1 + ringGap;
    return r;
  });
  // 縦の名前に、自分の束やとなりの束がかからないか
  const hits = (l: (typeof seen)[number], b: (typeof seen)[number]): boolean =>
    Array.from({ length: 41 }, (_, k) => k / 40).some(t => {
      const [px, py] = pointAt(b.P, 0, t), half = (b.w0 + (b.w1 - b.w0) * t) / 2 + 0.5 / q;
      return py >= 28 && py <= l.y && px + half > l.name && px - half < l.name + namePx / q;
    });
  if (labels === 'stand' && seen.some((l, i) => seen.slice(Math.max(0, i - 1), i + 2).some(b => hits(l, b)))) return null;

  // 幹：左から、最後の使いみち … 最初の使いみち。右の束から順に分かれる
  const inner = Math.max(1, sum(U.map(c => wide(c, 1)))), us = Math.min(2, (TRUNK - (U.length - 1) * GAP) / inner);
  let at = M + 0.6;
  const xs: number[][] = U.map(() => []);
  for (let i = U.length - 1; i >= 0; i--) {
    const n = Math.max(1, U[i]?.n ?? 1);
    xs[i] = Array.from({ length: n }, (_, j) => Math.round((at + j * us) * 100) / 100);
    at += (n - 1) * us + GAP;
  }
  const right = at - GAP, text = Math.max(74, Math.round(right + 17));
  const c = (M + right) / 2, c0 = Math.max(c + 56, 120), hb = BEND + HID, poolEnd = cy + POOL_N.ry + 2, by = poolEnd - HID;
  const P: Cubic = [[c0, by], [c0, by + hb * 0.2], [c, by + hb * 0.42], [c, by + hb]], lean = clamp((((right - M) / 2 + 3) / minRadius(P) - 0.6) / 0.35, 0, 1);
  const down = U.map((u, i): NarrowUse => {
    const own = u.n ? (xs[i] ?? []) : [], sh = shadesOfUse(u.n, i), off = own.map(v => v - c);
    const ls = strand(P, { o0: off, lean, seg: 6, fine: true });
    // 曲がりの終わりを、下の幹の線とぴったり同じ位置にする
    const ds = ls.map((l, j) => l.d.replace(/ [\d.-]+ [\d.-]+$/, ` ${f2(own[j] ?? 0)} ${f2(by + hb)}v2`));
    const R = 11, edge = own.at(-1) ?? M, slim = edge <= 62 && text > 74;
    return { item: u.item, n: u.n, strokes: strokes(ds, sh, u.dash), bend: strokes(bendPaths(own, us, R, WN + 10), sh, u.dash), h: u.n ? bendHeight(u.n, us, R, 2) : 0, pad: slim ? 74 : text, slim };
  });
  return { unit, z, sw: clamp(us * 0.93, 1.05, 1.6) * (z > 1 ? 1.6 : 1), labels, up, down, cy, poolEnd, h: by + hb, text, xs };
}

/** えらんだ使いみちの内訳。その使いみちの線だけが、内訳の行のたびに分かれる */
export function partsNarrow(l: NarrowLayout, index: number, parts: readonly FlowItem[]): Branch[] {
  const xs = l.xs[index] ?? [], n = l.down[index]?.n ?? 0;
  if (!n) return [];
  const step = xs.length > 1 ? (xs[1] ?? 0) - (xs[0] ?? 0) : 1.13;
  return peel(countLines(parts, l.unit, n), { xs, sh: shadesOfUse(n, index), pitch: step, radius: () => 11, end: WN + 10, outside: (q, of) => (xs[0] ?? 0) + 4 * (of - 1 - q) });
}
