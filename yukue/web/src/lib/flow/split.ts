/**
 * えらんだ使いみちの線が、川の自分の列の下からつづいて、曲がって内訳の行に分かれる形（広い画面）。
 * 横は川と同じ 1440。行の高さは、文字を置いたあとの高さを受け取る。
 */
import { countLines, f1, minRadius, offsets, strand, strokes } from './lines.ts';
import type { Counted, Cubic, FlowItem, Stroke } from './lines.ts';
import { shadesOfUse } from './peel.ts';

/** 線の右の端。文字は、その右（TEXT）から */
const END = 574;
export const SPLIT_TEXT = 600;
/** 右の列から左へ寄せるときの、いちばん内側の半径 */
const TURN = 34;

export interface SplitLayout { h: number; solid: Stroke[]; dashed: Stroke[]; parts: Counted<FlowItem>[] }
export interface SplitOptions {
  /** 使いみちの番号（線の濃さを川とそろえる）と、線の数 */
  index: number;
  n: number;
  /** 線の間（川と同じ） */
  s: number;
  unit: number;
  /** 川の自分の列の、左の端 */
  x: number;
  /** 行がはじまる高さと、行ごとの高さ（px） */
  top: number;
  rows: readonly number[];
}

/** 左へ寄せたときの、柱の左の端（いちばん左でも、点線の分は余白に残す） */
const leftEdge = (x: number, n: number, s: number): number => Math.max(44, Math.min(330, x + s / 2 - TURN * 2 - 26) - (n - 1) * s);
/**
 * 自分の列からそのまま下りると、右へ曲がる場所が足りないので、いちど左へ流れてから落ちるか。
 * 左の端にある太い束は、左へ寄せる場所もないので、そのまま下りて小さく曲がる
 */
const turns = (x: number, n: number, s: number): boolean => END - 14 - (x + (n - 0.5) * s) < 200 && x + s / 2 - leftEdge(x, n, s) >= TURN * 2;
/** 見出しの上に空ける高さ（右のほうの列では、左へ流れる束の下から書く）と、行がはじまる高さ */
export const splitTop = (x: number, n: number, s: number): { head: number; rows: number } => {
  if (!turns(x, n, s)) return { head: 44, rows: 160 };
  const head = Math.ceil(TURN + 4 + n * s + 26);
  return { head, rows: Math.max(212, head + 116) };
};
/** 行の高さ。項目が多いほど低く、線の多い行は束が入るだけ高く */
export function splitRows(parts: readonly Counted<FlowItem>[], s: number): number[] {
  const n = parts.length, base = n >= 9 ? 60 : n >= 7 ? 65 : n >= 5 ? 84 : n >= 4 ? 90 : 104;
  return parts.map(p => Math.max(base, Math.ceil(p.n * s + 20)));
}

const arc = (r: number, sweep: 0 | 1, x: number, y: number): string => `A${f1(r)} ${f1(r)} 0 0 ${sweep} ${f1(x)} ${f1(y)}`;

export function split(items: readonly FlowItem[], o: SplitOptions): SplitLayout {
  const { n, s, top, rows } = o, parts = countLines(items, o.unit, n), sh = shadesOfUse(n, o.index), turn = turns(o.x, n, s);
  const xi = o.x + s / 2, few = parts.filter(p => p.n && !p.inTrunk).length;
  // 束の外の点線は、束の左に並べる（多いときは間をつめて、紙の端から出ないように）
  const gap = few ? Math.min(1.7, (Math.max(12, (turn ? leftEdge(o.x, n, s) : xi) - 6)) / few / s) : 1.7;
  const xT = turn ? leftEdge(o.x, n, s) : xi;
  const X = (j: number): number => xT + j * s, xr = X(n - 1), y2 = TURN * 2 + (n - 1) * s + 4, w = Math.min(270, END - 14 - xr), h = 124;
  const mid = rows.map((_, r) => top + rows.slice(0, r).reduce((a, b) => a + b, 0) + (rows[r] ?? 0) / 2);
  const core = (xc: number, yc: number): Cubic => [[xc, yc - h], [xc, yc - h * 0.3], [xc + w * 0.34, yc], [xc + w, yc]];
  // 束が太すぎるか場所が足りないときは、同じ中心の丸い曲がりにする（ゆるい曲線では、内側の線が乱れる）
  const round = w < 90 || parts.some(p => p.n > 1 && minRadius(core(0, 0)) < (p.n * s) / 2 + 6);
  /** 上の列から、内訳の柱まで */
  const head = (j: number): string => {
    if (!turn) return `M${f1(X(j))} 0`;
    const ra = TURN + j * s, rb = TURN + (n - 1 - j) * s, yh = 4 + ra;
    return `M${f1(xi + j * s)} 0V4${arc(ra, 1, xi - TURN, yh)}H${f1(xr + TURN)}${arc(rb, 0, X(j), yh + rb)}`;
  };
  /** 束の曲がり：下へ、それから右へ。間はずっと同じ */
  const bend = (xs: readonly number[], yc: number): { y0: number; d: string }[] => {
    const k = xs.length, c = ((xs[0] ?? 0) + (xs[k - 1] ?? 0)) / 2;
    if (!round) return strand(core(c, yc), { o0: offsets(k, s), seg: 4 }).map(l => {
      const m = /^M([\d.-]+) ([\d.-]+)(.*)$/.exec(l.d);
      return { y0: Number(m?.[2] ?? 0), d: `${m?.[3] ?? ''}H${END}` };
    });
    return xs.map((x, q) => {
      const r = Math.max(8, Math.min(30, w)) + (k - 1 - q) * s, y = yc + ((k - 1) / 2 - q) * s;
      return { y0: y - r, d: `${arc(r, 0, x + r, y)}H${END}` };
    });
  };
  const solid: string[] = [], sk: number[] = [], dashed: string[] = [], dk: number[] = [];
  let right = n - 1, q = 0;
  parts.forEach((p, r) => {
    const yc = mid[r] ?? 0;
    if (!p.n) return;
    if (!p.inTrunk) {
      const j = -(++q) * gap, b = bend([X(j)], yc)[0];
      if (b) { dashed.push(`${head(j)}V${f1(b.y0)}${b.d}`); dk.push(1 + (q % 2)); }
      return;
    }
    const from = Math.max(0, right - p.n + 1), js = Array.from({ length: right - from + 1 }, (_, i) => from + i);
    right = from - 1;
    bend(js.map(X), yc).forEach((b, i) => {
      const j = js[i] ?? 0, k = sh[j] ?? 1;
      if (!p.dash) { solid.push(`${head(j)}V${f1(b.y0)}${b.d}`); sk.push(k); return; }
      // 幹の中の、線1本に満たないもの：1つ上の行が分かれるあたりまでは実線、そこから点線
      const ys = Math.max(turn ? y2 + 8 : 20, r ? (mid[r - 1] ?? 0) - h + 18 : 0);
      if (b.y0 > ys) {
        solid.push(`${head(j)}V${f1(ys)}`);
        sk.push(Math.min(k, 2));
        dashed.push(`M${f1(X(j))} ${f1(ys)}V${f1(b.y0)}${b.d}`);
      } else dashed.push(`${head(j)}V${f1(b.y0)}${b.d}`);
      dk.push(k);
    });
  });
  const last = rows.length - 1;
  return { h: Math.ceil((mid[last] ?? top) + (rows[last] ?? 0) / 2 + 8), solid: strokes(solid, sk), dashed: strokes(dashed, dk, true), parts };
}
