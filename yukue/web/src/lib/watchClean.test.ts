import { describe, expect, it } from 'vitest';
import { cleanWatch, WATCH_READ_LIMIT } from './watch.ts';

const NOW = new Date('2026-12-03T01:00:00.000Z');

/** 並びを、何番目かの項目を読んだ回数を数える形にする（長さや関数を読むのは数えない） */
function counted<T>(items: T[]): { list: T[]; reads: () => number } {
  let n = 0;
  const list = new Proxy(items, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) n++;
      return Reflect.get(target, key, receiver) as unknown;
    }
  });
  return { list, reads: () => n };
}

describe('ウォッチの読み直し（cleanWatch）：とても長い並び', () => {
  it('ふつうの中身は、前と同じに読む（重なりは最初のもの、残す数まで）', () => {
    const w = cleanWatch(
      {
        matters: [{ id: 'm-1', cur: 1, title: 'a' }, { id: 'm-1', cur: 2 }, { id: ' m-2 ', cur: -3 }],
        conds: [{ q: '保育', words: ['保育'] }, { q: '保育', words: ['保育'] }],
        deadlines: [{ key: 'prog:x', date: '2026-12-15' }, { key: 'prog:x', date: '2026-12-16' }],
        follow: ['social', 'social', 'nope', 'debt'],
        seen: '2026-12-01T00:00:00.000Z'
      },
      NOW
    );
    expect(w.matters).toEqual([{ id: 'm-1', cur: 1, title: 'a' }, { id: 'm-2', cur: -1, title: '' }]);
    expect(w.conds).toHaveLength(1);
    expect(w.deadlines).toEqual([{ key: 'prog:x', title: '', date: '2026-12-15' }]);
    expect(w.follow).toEqual(['social', 'debt']);
    const many = cleanWatch({ matters: Array.from({ length: 300 }, (_, i) => ({ id: `m-${i}` })) }, NOW);
    expect(many.matters).toHaveLength(200);
    expect(many.matters[199]?.id).toBe('m-199');
  });

  it('100万件の並びでも、読む項目は上限まで（同じIDばかり・こわれた項目ばかりでも）', () => {
    // かかった時間ではなく、読んだ項目の数で確かめる（機械の速さに左右されない）
    const same = counted<unknown>(new Array(1_000_000).fill({ id: 'm-1' }));
    const conds = counted<unknown>(new Array(1_000_000).fill(0));
    const deadlines = counted<unknown>(new Array(1_000_000).fill(0));
    const follow = counted<unknown>(new Array(1_000_000).fill('social'));
    const w = cleanWatch({ matters: same.list, conds: conds.list, deadlines: deadlines.list, follow: follow.list, seen: 'x' }, NOW);
    expect(w.matters).toEqual([{ id: 'm-1', cur: -1, title: '' }]);
    expect(w.conds).toEqual([]);
    expect(w.follow).toEqual(['social']);
    for (const c of [same, conds, deadlines, follow]) {
      expect(c.reads()).toBeGreaterThan(0);
      expect(c.reads()).toBeLessThanOrEqual(WATCH_READ_LIMIT);
    }
    const many = counted<unknown>(Array.from({ length: 200_000 }, (_, i) => ({ key: `prog:p${i}`, date: '2026-12-15' })));
    const distinct = cleanWatch({ deadlines: many.list }, NOW);
    expect(distinct.deadlines).toHaveLength(200);
    expect(many.reads()).toBeLessThanOrEqual(WATCH_READ_LIMIT);
  });

  it('読むのは、並びの先頭から上限まで', () => {
    const late = [...new Array(WATCH_READ_LIMIT).fill(null), { id: 'm-late' }];
    expect(cleanWatch({ matters: late }, NOW).matters).toEqual([]);
  });
});
