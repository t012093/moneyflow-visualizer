import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { okuParts } from '../format.ts';
import { countLines, guessWidth, lineGap, lineUnit, shades } from './lines.ts';
import type { FlowItem, Pt } from './lines.ts';
import { ASIDE, columnsOf, riverWide, W } from './river.ts';
import type { RiverLayout } from './river.ts';

interface Raw { id: string; name: string; v: number; exact?: { oku: number }; short?: string }
const budget = JSON.parse(readFileSync(new URL('../../../../data/budget/fy2026.json', import.meta.url), 'utf8')) as { src: Raw[]; use: Raw[] };
const item = (x: Raw): FlowItem => ({ id: x.id, name: x.name, oku: x.exact?.oku ?? x.v * 1e4 });
const mk = (v: number[], name = '使いみち'): FlowItem[] => v.map((x, i) => ({ id: `x${i}`, name: `${name}${i}`, oku: x * 1e4 }));
const amount = (i: FlowItem): { num: string; unit: string } => okuParts(i.oku);

/** 使いみち・出どころの組み合わせ（兆円） */
const CASES: Record<string, [FlowItem[], FlowItem[]]> = {
  いまのファイル: [budget.src.map(item), budget.use.map(item)],
  '出どころ3・使いみち2': [mk([60, 40, 22.3]), mk([80, 42.3])],
  '1つが95%': [mk([116, 3, 2, 1.3]), mk([3, 116, 2, 1.3])],
  '95%が最初': [mk([110, 3, 2, 1.3, 4, 2]), mk([110, 3, 2, 1.3, 2, 2.4, 0.6, 1])],
  '95%が最後': [mk([3, 2, 1.3, 116]), mk([3, 2, 1.3, 2, 1, 1, 112])],
  '12と12': [mk([26, 25, 20, 3, 2.4, 1.2, 0.9, 1, 1, 6, 29.6, 6.2], '税'), mk([39, 31, 20, 9, 6, 6, 2.2, 0.4, 0.6, 1.3, 0.5, 6.3], '区分')],
  '1と1': [mk([122]), mk([122])],
  小さい全体: [mk([4.2, 2.1, 0.9, 1.1]), mk([3.6, 2.4, 1.2, 0.8, 0.05, 0.25])],
  大きい全体: [mk([33, 31, 26, 14, 36, 10]), mk([47, 39, 26, 14, 8, 7, 3, 6])],
};
const WIDTHS = [1440, 1360, 1240, 1130, 1024];

/** となりの束どうしの、画面での間（px。線の太さを引く） */
const gaps = (streams: RiverLayout['up'], l: RiverLayout, width: number): number[] => {
  const px = (p: readonly Pt[]): Pt[] => p.map(([x, y]): Pt => [(x * width) / W, y]);
  return streams.slice(0, -1).map((s, i) => lineGap(px(s.edge[1]), px(streams[i + 1]?.edge[0] ?? [])) - (l.sw * width) / W);
};

describe('川（広い画面）', () => {
  for (const [name, [src, use]] of Object.entries(CASES))
    for (const width of WIDTHS)
      it(`${name}・${width}px：束が触れず、交わらず、文字が入る`, () => {
        const l = riverWide(src, use, { width, amount });
        // 使いみちが多すぎてせまい画面に入らないときだけ、細い画面の形にまかせる
        if (!l) return expect(name === '12と12' || name.startsWith('95%')).toBe(true);
        for (const g of [...gaps(l.up, l, width), ...gaps(l.down, l, width)]) expect(g).toBeGreaterThanOrEqual(8);
        for (const side of [l.up, l.down])
          side.forEach((s, i) => {
            const next = side[i + 1];
            if (next) s.edge[1].forEach((p, j) => expect((next.edge[0][j]?.[0] ?? Infinity) - p[0] + Math.abs((next.edge[0][j]?.[1] ?? p[1]) - p[1]) * 5).toBeGreaterThan(0));
          });
        // 使いみちの文字は、列に入る
        l.cols.forEach((c, i) => {
          const a = amount(use[i] ?? { id: '', name: '', oku: 0 });
          expect((c * width) / W).toBeGreaterThanOrEqual(guessWidth(a.num, l.numPx, 'num') + guessWidth(a.unit, 15, 'name'));
          expect(c).toBeGreaterThan(l.down[i]?.w ?? 0);
        });
        // 出どころの文字は、次の束にかからず、右の文にもかからない
        if (l.labels === 'side') l.up.forEach((s, i) => expect(s.x + s.w + 8 + (l.labelW[i] ?? 0)).toBeLessThanOrEqual(l.up[i + 1]?.x ?? 961));
        // 右上の文の場所には、線が入らない
        for (const s of l.down) for (const [x, y] of s.edge[1]) expect(x > ASIDE - 10 && y < 440).toBe(false);
      });
  it('何もない・金額0・名前が長いときも、止まらない', () => {
    expect(riverWide([], [], { width: 1440, amount })?.down).toEqual([]);
    expect(riverWide(mk([10]), mk([10, 0, 5]), { width: 1440, amount })?.down.map(s => s.n)).toEqual([10, 0, 5]);
    expect(riverWide(mk([60, 62], 'とても長い名前のついた国の税金のひとつ'), mk([60, 62], 'とても長い名前のついた使いみちのひとつ'), { width: 1240, amount })).not.toBeNull();
  });
});

describe('線の数', () => {
  it('全体が15兆円からは1本1兆円、小さければ1,000億円', () => {
    expect([lineUnit(1223092), lineUnit(150000), lineUnit(149999), lineUnit(0)]).toEqual([1e4, 1e4, 1e3, 1e3]);
  });
  it('いまのファイル：出どころも使いみちも、合わせて122本', () => {
    const n = (a: FlowItem[]): number[] => countLines(a, 1e4, 122).map(c => c.n);
    expect(n(budget.src.map(item))).toEqual([27, 25, 21, 11, 29, 9]);
    expect(n(budget.use.map(item))).toEqual([39, 31, 21, 9, 6, 6, 2, 8]);
  });
  it('1本に満たないものは点線の1本。束に入るかは余りの順、金額0は引かない', () => {
    const c = countLines(mk([2.6, 0.9, 0.05, 0]), 1e4, 4);
    expect(c.map(x => [x.n, x.inTrunk, x.dash])).toEqual([[3, true, false], [1, true, true], [1, false, true], [0, false, false]]);
  });
  it('内訳の合計が全体とちがっても、数は負にならない', () => {
    expect(countLines(mk([5, 5]), 1e4, 7).map(c => c.n)).toEqual([4, 3]);
    expect(countLines(mk([2, 1]), 1e4, 9).map(c => c.n)).toEqual([3, 2]);
    expect(countLines([], 1e4)).toEqual([]);
  });
  it('濃さは毎回同じで、同じ濃さが3本つづかない', () => {
    const s = shades(200, 3);
    expect(s).toEqual(shades(200, 3));
    s.forEach((k, i) => expect(k === s[i - 1] && k === s[i - 2]).toBe(false));
  });
  it('列の幅：入らない列だけを広げ、合わせた幅は変えない', () => {
    expect(columnsOf([10, 10, 10, 10], 400)).toEqual([100, 100, 100, 100]);
    expect(columnsOf([250, 10, 10], 400)).toEqual([250, 75, 75]);
    expect(columnsOf([300, 200], 400)).toBeNull();
  });
});
