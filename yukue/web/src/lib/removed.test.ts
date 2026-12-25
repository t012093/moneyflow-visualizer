import { describe, expect, it } from 'vitest';
import { newAppRecord } from './apply.ts';
import { appsWith, planBack, putInto, removedKey, watchWith, type Removed } from './removed.ts';
import { emptyWatch, readCond, type WatchState } from './watch.ts';

const m = (id: string) => ({ id, cur: 1, step: '国会審議', title: id });
const w = (...ids: string[]): WatchState => ({ ...emptyWatch(new Date('2026-12-01T00:00:00Z')), matters: ids.map(m) });
const ids = (x: WatchState): string[] => x.matters.map(v => v.id);
/** ids から id を外した形と、その控え */
const take = (x: WatchState, id: string): { w: WatchState; r: Removed } => {
  const at = x.matters.findIndex(v => v.id === id);
  return { w: { ...x, matters: x.matters.filter(v => v.id !== id) }, r: { kind: 'matter', item: x.matters[at]!, at } };
};

describe('外したものを、もとの場所にもどす', () => {
  it('種類ごとに、その並びの、外したときの場所へ入れる。中身はそのまま', () => {
    const { w: after, r } = take(w('A', 'B', 'C'), 'B');
    expect(ids(after)).toEqual(['A', 'C']);
    expect(putInto(after, r)).toEqual(w('A', 'B', 'C'));
    const c = { ...readCond('GX'), id: 'c1' };
    expect(putInto(w('A'), { kind: 'cond', item: c, at: 0 }).conds).toEqual([c]);
    const d = { key: 'prog:x', title: 'X', date: '2027-01-07' };
    expect(putInto(w('A'), { kind: 'deadline', item: d, at: 5 }).deadlines).toEqual([d]);
  });

  it('いくつ外しても、画面に並べる形は、外す前と同じ並び', () => {
    const start = w('A', 'B', 'C', 'D');
    for (const order of [['A', 'B'], ['B', 'A'], ['C', 'A', 'D'], ['A', 'B', 'C', 'D'], ['D', 'C', 'B', 'A']]) {
      let now = start;
      const gone: Removed[] = [];
      for (const id of order) {
        const t = take(now, id);
        now = t.w;
        gone.push(t.r);
      }
      expect(ids(watchWith(now, gone))).toEqual(['A', 'B', 'C', 'D']);
    }
  });

  it('どの順に外して、どの順にもどしても、画面の並びは外す前のまま。ぜんぶもどすと、外す前とまったく同じ', () => {
    const perms = (xs: string[]): string[][] => (xs.length ? xs.flatMap(x => perms(xs.filter(y => y !== x)).map(p => [x, ...p])) : [[]]);
    const start = w('A', 'B', 'C', 'D');
    let n = 0;
    for (const off of perms(['A', 'B', 'C', 'D']).flatMap(p => [p.slice(0, 2), p.slice(0, 3), p])) {
      for (const on of perms(off)) {
        let now = start;
        let gone: Removed[] = [];
        for (const id of off) {
          const t = take(now, id);
          now = t.w;
          gone.push(t.r);
        }
        for (const id of on) {
          const plan = planBack(now, gone, gone.find(x => removedKey(x) === `matter:${id}`)!);
          now = putInto(now, plan.back);
          gone = plan.rest;
          expect(ids(watchWith(now, gone))).toEqual(['A', 'B', 'C', 'D']);
          n++;
        }
        expect(now).toEqual(start);
        expect(gone).toEqual([]);
      }
    }
    expect(n).toBeGreaterThan(2000);
  });

  it('ちがう種類のものは、たがいの場所に触れない', () => {
    const c = { ...readCond('GX'), id: 'c1' };
    const x = take(w('A', 'B'), 'A');
    const gone: Removed[] = [x.r, { kind: 'cond', item: c, at: 0 }, { kind: 'app', id: 'p', item: newAppRecord() }];
    const plan = planBack(x.w, gone, gone[1]!);
    expect(plan).toEqual({ back: gone[1], rest: [gone[0], gone[2]] });
    expect(planBack(x.w, gone, gone[2]!)).toEqual({ back: gone[2], rest: [gone[0], gone[1]] });
  });

  it('申請の記録は、IDで入れる', () => {
    const rec = { ...newAppRecord(), q1: '答え' };
    expect(appsWith({ a: newAppRecord() }, [{ kind: 'app', id: 'b', item: rec }, { kind: 'cond', item: readCond('GX'), at: 0 }])).toEqual({ a: newAppRecord(), b: rec });
    expect(watchWith(w('A'), [{ kind: 'app', id: 'b', item: rec }])).toEqual(w('A'));
  });

  it('同じ補助金を二度置いていた締切は、いっしょに外れて、どの順にもどしても、もとの並びにもどる', () => {
    const d = (key: string) => ({ key, title: key, date: '2027-01-07' });
    // j1 と p1 が同じ補助金、j2 と u2 も同じ補助金
    const list = [d('jg:j1'), d('up:x'), d('jg:j2'), d('prog:p1'), d('up:u2')];
    const start: WatchState = { ...w(), deadlines: list };
    const twin = (now: WatchState, a: string, b?: string): { w: WatchState; r: Removed } => {
      const [one, ...twins] = now.deadlines.flatMap((item, at) => (item.key === a || item.key === b ? [{ item, at }] : []));
      return { w: { ...now, deadlines: now.deadlines.filter(x => x.key !== a && x.key !== b) }, r: { kind: 'deadline', ...one!, ...(twins.length ? { twins } : {}) } };
    };
    const picks: Record<'one' | 'two' | 'x', [string, string?]> = { one: ['jg:j1', 'prog:p1'], two: ['jg:j2', 'up:u2'], x: ['up:x'] };
    const names = Object.keys(picks) as (keyof typeof picks)[];
    const perms = <T,>(xs: readonly T[]): T[][] => (xs.length ? xs.flatMap(x => perms(xs.filter(y => y !== x)).map(p => [x, ...p])) : [[]]);
    for (const off of perms(names)) {
      for (const on of perms(names)) {
        let now = start;
        let gone: Removed[] = [];
        const by = new Map<string, string>();
        for (const n of off) {
          const t = twin(now, ...picks[n]);
          now = t.w;
          gone.push(t.r);
          by.set(n, removedKey(t.r));
          expect(watchWith(now, gone)).toEqual(start);
        }
        expect(now.deadlines).toEqual([]);
        for (const n of on) {
          const plan = planBack(now, gone, gone.find(r => removedKey(r) === by.get(n))!);
          now = putInto(now, plan.back);
          gone = plan.rest;
          expect(watchWith(now, gone)).toEqual(start);
        }
        expect(now).toEqual(start);
      }
    }
  });
});
