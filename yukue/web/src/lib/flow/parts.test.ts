import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { okuParts } from '../format.ts';
import { countLines, guessWidth, SENOKU } from './lines.ts';
import type { AmountOf, FlowItem, Stroke } from './lines.ts';
import { pondLine, pondSpread } from './pond.ts';
import { partsNarrow, riverNarrow, WN } from './riverNarrow.ts';
import { split, splitRows, splitTop } from './split.ts';
import { trunk } from './trunk.ts';
import { labelledYears, layers, yearLines } from './years.ts';

interface Raw { id: string; name: string; short?: string; v: number; exact?: { oku: number }; trend?: number[]; drill?: { items: Raw[] } }
const budget = JSON.parse(readFileSync(new URL('../../../../data/budget/current.json', import.meta.url), 'utf8')) as { src: Raw[]; use: Raw[] };
const item = (x: Raw): FlowItem => ({ id: x.id, name: x.short ?? x.name, oku: x.exact?.oku ?? x.v * 1e4 });
const mk = (v: number[], name = '項目'): FlowItem[] => v.map((x, i) => ({ id: `x${i}`, name: `${name}${i}`, oku: x * 1e4 }));
const amount: AmountOf = i => okuParts(i.oku);
const SRC = budget.src.map(item), USE = budget.use.map(item);

/** path の数（M の数） */
const count = (s: readonly Stroke[]): number => s.reduce((n, x) => n + (x.d.match(/M/g)?.length ?? 0), 0);
/** 数字の壊れた path がないこと */
const sound = (s: readonly Stroke[]): void => s.forEach(x => expect(x.d).not.toMatch(/NaN|Infinity|undefined/));
const maxX = (s: readonly Stroke[]): number => Math.max(0, ...s.flatMap(x => [...x.d.matchAll(/H([\d.]+)/g)].map(m => Number(m[1]))));

describe('川（細い画面）', () => {
  const cases: Record<string, [FlowItem[], FlowItem[]]> = {
    いまのファイル: [SRC, USE],
    '12と12': [mk([26, 25, 20, 3, 2.4, 1.2, 0.9, 1, 1, 6, 29.6, 6.2]), mk([39, 31, 20, 9, 6, 6, 2.2, 0.4, 0.6, 1.3, 0.5, 6.3])],
    '1つが95%': [mk([116, 3, 2, 1.3]), mk([3, 2, 1.3, 116])],
    '1と1': [mk([122]), mk([122])],
    小さい全体: [mk([4.2, 2.1]), mk([3.6, 0.05])],
    空: [[], []],
  };
  for (const [name, [src, use]] of Object.entries(cases))
    for (const width of [320, 390, 600, 820, 1023])
      it(`${name}・${width}px：幹の線は左から順に並び、使いみちの間が空き、文字にかからない`, () => {
        const l = riverNarrow(src, use, { width, amount });
        const order = [...l.xs].reverse();
        order.forEach((xs, i) => {
          xs.forEach((x, j) => j && expect(x).toBeGreaterThan(xs[j - 1] ?? 0));
          const next = order[i + 1];
          if (next) expect((next[0] ?? 0) - (xs.at(-1) ?? 0)).toBeGreaterThanOrEqual(3.3);
        });
        expect(Math.max(0, ...l.xs.flat())).toBeLessThan(l.text - 10);
        l.down.forEach((d, i) => {
          sound(d.strokes);
          sound(d.bend);
          expect(count(d.strokes)).toBe(count(d.bend));
          if (d.n) expect((l.xs[i]?.at(-1) ?? 0) + 11).toBeLessThanOrEqual(d.pad);
        });
        // 図の中に書く出どころの文字は、となりの金額にも画面の端にもかからない
        if (l.labels === 'stand')
          l.up.forEach((s, i) => {
            const a = amount(s.item), end = s.x + (guessWidth(a.num, width >= 600 ? 24 : 18, 'num') * WN) / width;
            expect(end).toBeLessThanOrEqual(l.up[i + 1]?.x ?? WN);
          });
      });
  it('いまのファイル：390px では、出どころの名前と金額が図の中に入る', () => {
    const l = riverNarrow(SRC, USE, { width: 390, amount });
    expect([l.labels, l.down.reduce((s, d) => s + d.n, 0), l.down.map(d => d.slim)]).toEqual(['stand', 122, [false, false, false, true, true, true, true, true]]);
  });
  it('いまのファイル：330px からは縦の名前が線にかからずに入り、それより細いと図の外に並べる', () => {
    const at = [330, 360, 390, 420, 480, 570, 600, 700, 820, 1023].map(width => riverNarrow(SRC, USE, { width, amount }).labels);
    expect(at.every(l => l === 'stand')).toBe(true);
    expect(riverNarrow(SRC, USE, { width: 300, amount }).labels).toBe('list');
  });
  it('縦の名前に線がかかるときは、名前と金額を図の外に並べる', () => {
    const many = ['消費税', '所得税', '法人税', '相続税', '揮発油税', '酒税', 'たばこ税', '関税', '印紙収入', 'その他の税', '国債', 'その他収入'].map((name, i) => ({ id: name, name, oku: [26, 25, 20, 3, 2.4, 1.2, 0.9, 1, 1, 6, 29.6, 6.2].map(v => v * 1e4)[i] ?? 0 }));
    for (const width of [390, 1024]) expect(riverNarrow(many, USE, { width, amount }).labels).toBe('list');
  });
  it('えらんだ使いみちの内訳：幹の線をちょうど使いきり、小さなものは束の外の点線', () => {
    const l = riverNarrow(SRC, USE, { width: 390, amount });
    budget.use.forEach((u, i) => {
      const b = partsNarrow(l, i, (u.drill?.items ?? []).map(item));
      expect(b.filter(x => x.inTrunk).reduce((s, x) => s + x.n, 0)).toBe(l.down[i]?.n);
      b.forEach(x => sound(x.bend));
    });
    expect(partsNarrow(l, 99, mk([1]))).toEqual([]);
  });
});

describe('内訳（広い画面）', () => {
  const S = 3.7;
  const draw = (parts: FlowItem[], n: number, x: number, index = 0): ReturnType<typeof split> => {
    const rows = splitRows(countLines(parts, 1e4, n), S);
    return split(parts, { index, n, s: S, unit: 1e4, x, top: splitTop(x, n, S).rows, rows });
  };
  it('いまのファイルのどの使いみちでも：線の数が合い、文字の左で終わる', () => {
    const lines = countLines(USE, 1e4, 122);
    budget.use.forEach((u, i) => {
      const parts = (u.drill?.items ?? []).map(item), n = lines[i]?.n ?? 0, l = draw(parts, n, 40 + i * 170, i);
      sound([...l.solid, ...l.dashed]);
      expect(l.parts.filter(p => p.inTrunk).reduce((s, p) => s + p.n, 0)).toBe(n);
      expect(count(l.dashed)).toBe(l.parts.filter(p => p.dash).length);
      expect(maxX(l.dashed.concat(l.solid.filter(s => s.d.includes('H574'))))).toBeGreaterThanOrEqual(574);
    });
  });
  it('太い束・右の端の列・1つだけ・9つでも、紙の外へ出ない', () => {
    for (const [v, x] of [[[66, 41.8, 0.3], 40], [[66, 45], 971], [[122], 40], [[1, 1, 1, 1, 1, 0.2, 0.1, 0.1, 0.1], 1230], [[20, 12, 3], 300]] as [number[], number][]) {
      const l = draw(mk(v), Math.round(v.reduce((a, b) => a + b, 0)), x), all = [...l.solid, ...l.dashed];
      sound(all);
      for (const s of all) for (const m of s.d.matchAll(/M(-?[\d.]+)/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(0);
      expect(all.some(s => /A-/.test(s.d))).toBe(false);
    }
  });
  it('束が入る高さの行にする', () => {
    expect(splitRows(countLines(mk([60, 2]), 1e4), S)).toEqual([242, 104]);
  });
});

describe('年ごとの重なり', () => {
  it('小さな動きでは線の数を変えず、4分の3本以上ちがうときだけ変える', () => {
    const t = (id: string): number[] => budget.use.find(u => u.id === id)?.trend ?? [];
    expect(yearLines(t('debt'), 1e4)).toEqual([24, 24, 24, 24, 24, 25, 25, 27, 28, 31]);
    expect(yearLines(t('edu'), 1e4)).toEqual([6, 6, 6, 6, 6, 6, 6, 6, 6, 6]);
    expect(yearLines(t('social'), 1e4).at(-1)).toBe(39);
  });
  it('0の年は引かず、小さくてもあれば1本。空でも止まらない', () => {
    expect(yearLines([0.2, 0, 0.3], 1e4)).toEqual([1, 0, 1]);
    expect(yearLines([], 1e4)).toEqual([]);
    expect(layers([], { pitch: 5, dir: -1, y: 0, curves: true, apart: true, seed: 1 })).toEqual({ flow: [], now: [] });
  });
  it('1,000億円の線でも、同じ決まり', () => {
    expect(yearLines([2.2, 2.1, 2.3], SENOKU)).toEqual([22, 21, 23]);
  });
  it('いちばん新しい年を分けるときも分けないときも、線の数だけ描く', () => {
    const o = { pitch: 5, dir: -1 as const, y: 100, curves: true, seed: 1 }, a = layers([2, 3], { ...o, apart: true }), b = layers([2, 3], { ...o, apart: false });
    expect([count(a.flow), count(a.now), count(b.flow), count(b.now)]).toEqual([2, 3, 3, 0]);
    [...a.flow, ...a.now, ...b.flow].forEach(s => sound([s]));
  });
  it('数字は入る分だけ。いちばん新しい年は、いつも書く', () => {
    expect(labelledYears(10, 100, 40).every(Boolean)).toBe(true);
    const few = labelledYears(10, 28, 38);
    expect([few[9], few[8], few[7]]).toEqual([true, false, true]);
    expect(labelledYears(0, 28, 38)).toEqual([]);
  });
  it('いちばん多い年は、とばす年に当たっても書く。重なるとなりの数字は外す。いちばん新しい年と重なるなら、新しい年だけ', () => {
    const at = (peak: number): number[] => labelledYears(10, 28, 38, peak).flatMap((x, i) => (x ? [i] : []));
    expect(at(-1)).toEqual([1, 3, 5, 7, 9]);
    expect(at(5)).toEqual([1, 3, 5, 7, 9]);
    expect(at(4)).toEqual([1, 4, 7, 9]);
    expect(at(0)).toEqual([0, 3, 5, 7, 9]);
    expect(at(8)).toEqual([1, 3, 5, 7, 9]);
    expect(labelledYears(10, 100, 40, 4).every(Boolean)).toBe(true);
  });
});

describe('幹', () => {
  it('10兆円からは1本1兆円、小さければ1,000億円。線は、ちょうど使いきる', () => {
    for (const wide of [true, false])
      budget.use.forEach((u, i) => {
        const l = trunk((u.drill?.items ?? []).map(item), { wide, total: item(u).oku, index: i });
        expect(l.unit).toBe(item(u).oku >= 1e5 ? 1e4 : 1e3);
        expect(l.rows.filter(r => r.inTrunk).reduce((s, r) => s + r.n, 0)).toBe(l.n);
        l.rows.forEach(r => {
          sound([...r.bend, ...r.lead]);
          // 縦の線は、文字から 14 以上はなれる（曲がりは文字の下なので、文字の下まで入ってよい）
          if (r.inTrunk) expect(r.right + 14).toBeLessThanOrEqual(r.pad);
        });
      });
  });
  it('内訳がない・1つだけ・110本でも、幅におさまる', () => {
    expect(trunk([], { wide: true, total: 22429 }).rows).toHaveLength(1);
    expect(trunk([], { wide: true, total: 0 }).n).toBe(0);
    const l = trunk(mk([66, 41.8, 0.3]), { wide: true, total: 1100000 });
    expect(Math.max(...l.rows.map(r => r.right))).toBeLessThanOrEqual(294);
    expect(trunk(mk([5]), { wide: false, total: 50000 }).rows[0]?.n).toBe(50);
  });
});

describe('池の線', () => {
  it('近い締切ほど右。14件より遠いものは、いちばん左の線を共にする', () => {
    expect([0, 1, 2].map(i => pondLine(i, 3))).toEqual([1, 0.5, 0]);
    expect(pondLine(0, 1)).toBe(0);
    expect([pondLine(0, 40), pondLine(13, 40), pondLine(39, 40)]).toEqual([1, 0, 0]);
    expect([pondSpread(0, true), pondSpread(3, true), pondSpread(40, true), pondSpread(40, false)]).toEqual([0, 20, 40, 21]);
  });
});
