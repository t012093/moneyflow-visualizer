import { describe, expect, it } from 'vitest';
import type { DeadlineTile, UpcomingRow, WatchChange } from './watch.ts';
import { homeWatch, POND_CHANGES, POND_DEADLINES, POND_NEXT, pondDeadlines } from './homeWatch.ts';

const change = (i: number, over: Partial<WatchChange> = {}): WatchChange => ({ key: `ev:${i}`, kind: 'matter', date: '2026-12-15', text: `変化${i}`, of: '案件', target: `wm-${i}`, ...over });
const tile = (i: number, left: number): DeadlineTile => ({ key: `prog:${i}`, title: `締切${i}`, date: '2026-12-25', left, end: '2026-12-25', time: '', far: false, step: null, stepPast: null, c: null, shut: null, ai: false });
const next = (i: number, over: Partial<UpcomingRow> = {}): UpcomingRow => ({ date: null, text: `次${i}`, of: '案件', kind: 'matter', target: `wm-${i}`, ...over });
const many = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

describe('homeWatch（ホームの池）', () => {
  it('何も無ければ、数は出さない', () => {
    expect(homeWatch({ changes: [], upcoming: [], deadlines: [] })).toEqual({ count: null, changes: [], deadlines: [], next: [], more: 0 });
  });

  it('変化があれば、その全部の数（上のメニューの数と同じ）。無ければ、過ぎていない締切の数', () => {
    expect(homeWatch({ changes: many(9, change), upcoming: [], deadlines: [tile(1, 1)] }).count).toEqual({ kind: 'changes', n: 9 });
    const w = homeWatch({ changes: [], upcoming: [], deadlines: [tile(1, 1), tile(2, 0), tile(3, -1)] });
    expect(w.count).toEqual({ kind: 'deadlines', n: 2 });
    expect(w.deadlines.map(d => d.key)).toEqual(['prog:1', 'prog:2']);
  });

  it('遠い仮の締切（締切の定めなし）は、締切の数にも行にも入れず、「ほかN件」に数える', () => {
    const far: DeadlineTile = { ...tile(9, 35526), end: '2124-03-31', date: '2124-03-31', far: true };
    const w = homeWatch({ changes: [], upcoming: [], deadlines: [tile(1, 1), far] });
    expect([w.count, w.deadlines.map(d => d.key), w.more]).toEqual([{ kind: 'deadlines', n: 1 }, ['prog:1'], 1]);
    expect(homeWatch({ changes: [], upcoming: [], deadlines: [far] })).toMatchObject({ count: null, deadlines: [], more: 1 });
  });

  it('新しい申請を受け付けていない窓口は、締切の行にも見出しの数にもせず、ウォッチで見る数に入れる（知らせの行に出ていれば、重ねて数えない）', () => {
    const shut = { ...tile(2, 4), shut: { key: 'prog:2' } as DeadlineTile['shut'] };
    const quiet = homeWatch({ changes: [], upcoming: [], deadlines: [tile(1, 1), shut] });
    expect([quiet.count, quiet.deadlines.map(d => d.key), quiet.more]).toEqual([{ kind: 'deadlines', n: 1 }, ['prog:1'], 1]);
    expect(homeWatch({ changes: [], upcoming: [], deadlines: [shut] })).toMatchObject({ count: null, deadlines: [], more: 1 });
    const told = homeWatch({ changes: [change(2, { kind: 'deadline', key: 'prog:2', target: 'wd-prog:2' })], upcoming: [], deadlines: [shut] });
    expect([told.count, told.changes.length, told.more]).toEqual([{ kind: 'changes', n: 1 }, 1, 0]);
  });

  it('それぞれ決めた数まで出し、出さなかった数を数える。日の決まった節目は、締切の行と重なるので出さない', () => {
    const w = homeWatch({ changes: many(5, change), upcoming: [...many(4, i => next(i)), next(9, { date: '2026-12-25', kind: 'deadline' })], deadlines: many(7, i => tile(i, i)) });
    expect([w.changes.length, w.deadlines.length, w.next.length]).toEqual([POND_CHANGES, POND_DEADLINES, POND_NEXT]);
    expect(w.more).toBe(2 + 2 + 2);
  });

  it('「締切が近づいています」は、同じ締切の行が下に出ていれば重ねない（数には入れたまま）。行が無ければ残す', () => {
    const near = (i: number): WatchChange => change(i, { kind: 'deadline', key: `dl:${i}`, target: `wd-prog:${i}` });
    const w = homeWatch({ changes: [near(1), near(8), change(3)], upcoming: [], deadlines: [tile(1, 1)] });
    expect(w.changes.map(c => c.target)).toEqual(['wd-prog:8', 'wm-3']);
    expect([w.count?.n, w.more]).toEqual([3, 0]);
  });

  it('外した締切は、同じ日の締切が並んでいても、もとあった所に残る。出していない締切は増やさない', () => {
    const all = many(8, i => tile(i, 0));
    const keys = (gone: number[], shown: number[]): string[] => pondDeadlines(shown.map(i => tile(i, 0)), all, new Set(gone.map(i => `prog:${i}`))).map(d => d.key.slice(5));
    expect(keys([0], [1, 2, 3, 4, 5])).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(keys([2, 1], [0, 3, 4, 5, 6])).toEqual(['0', '1', '2', '3', '4', '5', '6']);
  });
});
