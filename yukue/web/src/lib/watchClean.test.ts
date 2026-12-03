import { describe, expect, it } from 'vitest';
import { cleanWatch, WATCH_READ_LIMIT } from './watch.ts';

const NOW = new Date('2026-12-03T01:00:00.000Z');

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

  it('100万件の並びでも、すぐに終わる（同じIDばかり・こわれた項目ばかりでも）', () => {
    const t0 = Date.now();
    const same = new Array(1_000_000).fill({ id: 'm-1' });
    const junk = new Array(1_000_000).fill(0);
    const w = cleanWatch({ matters: same, conds: junk, deadlines: junk, follow: new Array(1_000_000).fill('social'), seen: 'x' }, NOW);
    expect(w.matters).toEqual([{ id: 'm-1', cur: -1, title: '' }]);
    expect(w.conds).toEqual([]);
    expect(w.follow).toEqual(['social']);
    const distinct = cleanWatch({ deadlines: Array.from({ length: 200_000 }, (_, i) => ({ key: `prog:p${i}`, date: '2026-12-15' })) }, NOW);
    expect(distinct.deadlines).toHaveLength(200);
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('読むのは、並びの先頭から上限まで', () => {
    const late = [...new Array(WATCH_READ_LIMIT).fill(null), { id: 'm-late' }];
    expect(cleanWatch({ matters: late }, NOW).matters).toEqual([]);
  });
});
