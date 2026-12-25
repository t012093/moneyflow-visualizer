import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { JGrantsFile } from '../../types.ts';
import { addDays } from '../../test/days.ts';
import { GRANT_ENDS } from '../../test/grantEnds.ts';
import { jstDayOf } from '../dates.ts';
import { filterJGrants } from '../jgrants.ts';
import type { Pt } from './curve.ts';
import { FALL_DAYS, FALL_MAX, NARROW_STEPS, WIDE_STEPS, fallLayout, fallList, nearGroups, nearLines, type FallArt, type FallDay, type FallGrant } from './fall.ts';

const T = '2026-12-23';
/** いま手元にあるデータ（毎日変わる。どんなデータでも成り立つことだけを見る） */
const file = JSON.parse(readFileSync(new URL('../../../../data/programs/jgrants.json', import.meta.url), 'utf8')) as JGrantsFile;
const today = jstDayOf(file.generatedAt) ?? T;
const real = filterJGrants(file.items, { query: '', area: '' }, today);
const rnd = (i: number): number => {
  const x = Math.sin(i * 91.7 + 3.1) * 43758.5;
  return x - Math.floor(x);
};
/** left[i] 日あとに締切の補助金（null は締切なし） */
const of = (left: readonly (number | null)[]): FallGrant[] => left.map((n, i) => ({ id: `g${i}`, end: n === null ? null : addDays(T, n) }));
const spread = (n: number, to: number): FallGrant[] => of(Array.from({ length: n }, (_, i) => Math.floor(rnd(i) * to)));
const cases: [string, FallGrant[]][] = [
  ['12月23日の231件', [...GRANT_ENDS]],
  ['10件', spread(10, 130)],
  ['60件', spread(60, 130)],
  ['231件が2週間以内', spread(231, 15)],
  ['1日に76件', [...of(Array.from({ length: 76 }, () => 5)), ...spread(155, 130).map(g => ({ ...g, id: `h${g.id}` }))]],
  ['900件', spread(900, 130)],
  ['先のものだけ', of(Array.from({ length: 40 }, () => 36000))],
  ['締切の日がどれも無い', of(Array.from({ length: 40 }, () => null))],
  ['100日めに集まる', of(Array.from({ length: 80 }, () => 100))]
];
/** path の、たて線の x（落ちる所） */
const dropX = (d: string): number | null => {
  const m = /H([\d.-]+)a([\d.]+) [\d.]+ 0 0 1/.exec(d);
  return m ? Number(m[1]) + Number(m[2]) : null;
};

describe('補助金の帯', () => {
  it.each(cases)('%s：件数が合い、線はどれも1度だけ描く', (_, gs) => {
    const f = fallLayout(gs, T);
    expect(f.total).toBe(gs.length);
    expect(f.days.reduce((s, d) => s + d.ids.length, 0) + f.later).toBe(f.total);
    expect(fallList(f).reduce((s, d) => s + d.count, 0)).toBe(f.total);
    expect(f.near.length).toBeLessThanOrEqual(5);
    expect(f.near.flatMap(g => g.ids)).toEqual(f.days.filter(d => d.left <= 14).flatMap(d => d.ids));
    for (const a of [f.wide, f.narrow]) {
      if (!a) throw new Error('絵が無い');
      const ids = [...a.rest, ...a.soon].map(l => l.id);
      expect(new Set(ids).size).toBe(ids.length);
      if (f.per === 1) expect(ids.length).toBe(f.total);
      expect(ids.length).toBeLessThanOrEqual(FALL_MAX + FALL_DAYS);
      expect([...a.rest, ...a.soon].every(l => !/NaN|undefined|Infinity/.test(l.d))).toBe(true);
    }
    expect(f.narrow?.trunk.map(t => t.id)).toEqual(f.narrow?.soon.map(l => l.id));
  });

  it.each(cases)('%s：先の日ほど右へ落ち、絵の外へ出ない', (_, gs) => {
    const f = fallLayout(gs, T);
    for (const [a, hi] of [
      [f.wide, 1400],
      [f.narrow, 375]
    ] as [FallArt, number][]) {
      const xs = [...a.soon, ...a.rest].map(l => dropX(l.d)).filter(x => x !== null);
      xs.forEach((x, i) => expect(x).toBeGreaterThanOrEqual((xs[i - 1] ?? 0) - 0.21));
      expect(xs.at(-1) ?? 0).toBeLessThanOrEqual(hi);
    }
  });

  it.each(cases)('%s：札は重ならず、絵の中におさまる', (_, gs) => {
    const f = fallLayout(gs, T);
    for (const [a, steps, m] of [
      [f.wide, WIDE_STEPS, 28],
      [f.narrow, NARROW_STEPS, 13]
    ] as [FallArt, readonly number[], number][])
      steps.forEach((w, s) => {
        const at = a.labels.filter(l => l.steps.includes(s)).map(l => ({ c: Math.min((l.x / 100) * w, w - m - 39), half: 34 }));
        at.forEach((l, i) => {
          expect(l.c - l.half).toBeGreaterThan(0);
          const before = at[i - 1];
          if (before) expect(l.c - l.half).toBeGreaterThan(before.c + before.half);
        });
      });
  });

  /** 段 s の札の、日付の書き方 */
  const said = (a: FallArt | null, s: number): string[] => (a?.labels ?? []).filter(l => l.steps.includes(s)).map(l => l.dates.filter(d => d.steps.includes(s)).map(d => d.text).join('／'));

  it.each(cases)('%s：札の日付は、どの幅の段でも1つの書き方。長い形も、となりの札と重ならない', (_, gs) => {
    const f = fallLayout(gs, T);
    for (const [a, steps, m, px] of [
      [f.wide, WIDE_STEPS, 28, 16],
      [f.narrow, NARROW_STEPS, 13, 15]
    ] as [FallArt, readonly number[], number, number][])
      steps.forEach((w, s) => {
        let before = 0;
        for (const l of a.labels.filter(l => l.steps.includes(s))) {
          const at = l.dates.filter(d => d.steps.includes(s));
          expect(at.length).toBe(1);
          const text = at[0]?.text ?? '';
          // 見こみではなく、画面で測った幅（16px で「1月29日（金）」101px、「2027年1月29日（金）」146px、「2027.01.29」65px）
          const half = ((text.includes('.') ? 66 : text.includes('年') ? 154 : 108) * px) / 32;
          const c = text.includes('.') ? Math.min((l.x / 100) * w, w - m - 39) : (l.x / 100) * w;
          expect(c - half, `${w} ${text}`).toBeGreaterThan(before);
          expect(c + half, `${w} ${text}`).toBeLessThan(w - 13);
          before = c + half;
        }
      });
  });

  it('札の日付は、場所があれば長い形。年は、はじめの1つと、年が変わる所に付ける。となりに触れるときだけ短い形', () => {
    const on = (days: readonly (readonly [string, number])[]): FallGrant[] => days.flatMap(([end, n]) => Array.from({ length: n }, (_, i) => ({ id: `${end}-${i}`, end })));
    const apart = fallLayout(on([['2027-01-29', 14], ['2027-02-15', 8], ['2027-02-26', 18], ['2027-03-19', 8]]), T).wide;
    expect(said(apart, 3)).toEqual(['2027年1月29日（金）', '2月15日（月）', '2月26日（金）', '3月19日（金）']);
    expect(said(apart, 0)).toEqual(['2027年1月29日（金）', '2月26日（金）', '3月19日（金）']);
    expect(said(fallLayout(on([['2026-12-25', 6], ['2027-01-29', 6]]), '2026-11-01').wide, 3)).toEqual(['12月25日（金）', '2027年1月29日（金）']);
    // となりが近い：入らないほうだけ、短い形（いつも年つき）
    const close = fallLayout(on([['2027-02-10', 9], ['2027-02-20', 9], ['2027-03-19', 9]]), T).wide;
    expect([0, 3].map(s => said(close, s))).toEqual([
      ['2027年2月10日（水）', '3月19日（金）'],
      ['2027.02.10', '2月20日（土）', '3月19日（金）']
    ]);
  });

  it('列へ下りる線は、何本でも交わらない', () => {
    const line = (n: number, x: number, step: number): number[] => Array.from({ length: n }, (_, i) => x + i * step);
    for (const n of [
      [2, 1, 13, 13, 8],
      [14, 10, 79, 65, 63],
      [1, 80, 4, 3, 2],
      [1, 1, 1, 1, 90],
      [40, 1]
    ]) {
      let x = 60;
      const bs = n.map((k, c) => {
        const xs = line(k, x, 1.45);
        x += k * 1.45 + 8;
        return { xs, xe: line(k, 41 + c * (1386 / Math.max(3, n.length)), Math.min(3.7, 160 / k)) };
      });
      const { points } = nearLines(bs, 0, 260);
      points.forEach((p, j) => {
        const q = points[j + 1];
        if (!q) return;
        // 同じ高さで見て、右の線は、いつも右にある
        for (const [px, py] of p) {
          const X = xAt(q, py);
          if (X !== null) expect(X, `${n.join()} ${j}`).toBeGreaterThanOrEqual(px - 0.6);
        }
      });
    }
  });

  it('10件に足りないときは、線を描かず、列だけにする', () => {
    const f = fallLayout(of([0, 3, 3, 50]), T);
    expect([f.wide, f.narrow]).toEqual([null, null]);
    expect(f.near.map(g => [g.head, g.ids.length])).toEqual([
      ['きょう', 1],
      ['あと3日', 2]
    ]);
    expect(fallLayout([], T)).toMatchObject({ total: 0, later: 0, near: [], wide: null });
  });

  it('締切を過ぎたものは数えず、2124年のものと締切の無いものは「それ以降」', () => {
    const f = fallLayout([...of([-1, 100, 101, null]), { id: 'z', end: '2124-03-31' }], T);
    expect([f.total, f.days.length, f.later]).toEqual([4, 1, 3]);
  });

  it('近い日を5つの列にまとめる。きょうとあしたは分けておく', () => {
    const day = (left: number): FallDay => ({ left, end: addDays(T, left), ids: [`d${left}`] });
    const heads = (v: number[]): string[] => nearGroups(v.map(day), T).map(g => g.head);
    expect(heads([0, 1, 2, 5, 6, 8, 9, 15])).toEqual(['きょう', 'あした', 'あと2日', 'あと5日・6日', 'あと8日・9日']);
    expect(heads([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual(['きょう', 'あした', 'あと2日〜4日', 'あと5日・6日', 'あと7日〜10日']);
    expect(heads([1])).toEqual(['あした']);
    expect(nearGroups([8, 9].map(day), T, 1)[0]).toMatchObject({ dates: ['12月31日（木）', '2027年1月1日（金）'], joint: '・' });
  });

  it('いま手元にあるデータ：件数が合い、10件からは線を描く（受付中のものが無い日も）', () => {
    const f = fallLayout(real, today);
    expect(f.total).toBe(real.length);
    expect(f.days.reduce((n, d) => n + d.ids.length, 0) + f.later).toBe(f.total);
    expect(fallList(f).reduce((n, d) => n + d.count, 0)).toBe(f.total);
    expect([!!f.wide, !!f.narrow]).toEqual([real.length >= 10, real.length >= 10]);
    expect(JSON.stringify(f)).not.toMatch(/NaN|Infinity/);
  });

  it('年は、はじめの目盛りと、年が変わる所にだけ付ける', () => {
    expect(fallLayout(GRANT_ENDS, T).wide?.ticks.map(t => t.text)).toEqual(['2027年1月', '2月', '3月', '4月']);
    expect(fallLayout(spread(20, 90), '2026-10-05').wide?.ticks.map(t => t.text)).toEqual(['11月', '12月', '2027年1月']);
  });
});

/** 折れ線が高さ y を通る所の x（通らなければ null） */
function xAt(line: readonly Pt[], y: number): number | null {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    if (a && b && a[1] <= y && b[1] >= y && b[1] > a[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
  }
  return null;
}
