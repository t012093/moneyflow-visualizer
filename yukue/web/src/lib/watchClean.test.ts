import { describe, expect, it } from 'vitest';
import { cleanWatch, WATCH_READ_LIMIT } from './watch.ts';

const NOW = new Date('2026-12-03T01:00:00.000Z');

/**
 * 並びを包んで、番号で項目を読んだ回数を、番号ごとに数える（長さを見るだけなら数えない）。
 * 速さは時計ではなく、した仕事（項目を何回読んだか）で確かめる。時計は、ほかの仕事で混んだ機械では、中身が同じでも落ちる
 */
function counted<T>(list: T[]): { list: T[]; reads: Map<number, number> } {
  const reads = new Map<number, number>();
  const proxy = new Proxy(list, {
    get: (o, k, r) => {
      if (typeof k === 'string' && /^\d+$/.test(k)) reads.set(Number(k), (reads.get(Number(k)) ?? 0) + 1);
      return Reflect.get(o, k, r) as unknown;
    }
  });
  return { list: proxy, reads };
}

/** 読んだ番号が、先頭から上限までの中で、どれも1回だけか */
function onceEachInHead(reads: Map<number, number>): boolean {
  return [...reads].every(([i, n]) => i < WATCH_READ_LIMIT && n === 1);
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

  it('100万件の並びでも、読むのは先頭から上限までの1回ずつ（同じIDばかり・こわれた項目ばかりでも）', () => {
    // 同じ案件ばかり：IDを読んだ回数も数える（項目は同じものなので、読んだ回数がそのまま、見た項目の数）
    let idReads = 0;
    const one = {
      get id(): string {
        idReads++;
        return 'm-1';
      }
    };
    const matters = counted(new Array<unknown>(1_000_000).fill(one));
    const junk = new Array<unknown>(1_000_000).fill(0);
    const conds = counted(junk);
    const deadlines = counted(junk);
    const follow = counted(new Array<unknown>(1_000_000).fill('social'));
    const w = cleanWatch({ matters: matters.list, conds: conds.list, deadlines: deadlines.list, follow: follow.list, seen: 'x' }, NOW);
    expect(w.matters).toEqual([{ id: 'm-1', cur: -1, title: '' }]);
    expect(w.conds).toEqual([]);
    expect(w.follow).toEqual(['social']);
    for (const c of [matters, conds, deadlines, follow]) {
      expect(c.reads.size).toBe(WATCH_READ_LIMIT);
      expect(onceEachInHead(c.reads)).toBe(true);
    }
    expect(idReads).toBe(WATCH_READ_LIMIT);
    // ちがう締切ばかり：残す数（200）に届いたら、そこで見るのをやめる（201件目からは、キーを読まない）
    let keyReads = 0;
    const many = counted(
      Array.from({ length: 200_000 }, (_, i) => ({
        get key(): string {
          keyReads++;
          return `prog:p${i}`;
        },
        date: '2026-12-15'
      }))
    );
    const distinct = cleanWatch({ deadlines: many.list }, NOW);
    expect(distinct.deadlines).toHaveLength(200);
    expect(distinct.deadlines[199]?.key).toBe('prog:p199');
    expect(keyReads).toBe(200);
    expect(onceEachInHead(many.reads)).toBe(true);
    // 上限より短い並びは、そのまま先頭から読み、残す数に届いたら止める。
    // for…of は次の項目を渡してから、残す数に届いたのを見て止まるので、並びから取り出すのは201件目まで（201件目の中は見ない）
    let shortIds = 0;
    const short = counted(
      Array.from({ length: 300 }, (_, i) => ({
        get id(): string {
          shortIds++;
          return `m-${i}`;
        }
      }))
    );
    expect(cleanWatch({ matters: short.list }, NOW).matters).toHaveLength(200);
    expect(shortIds).toBe(200);
    expect(short.reads.size).toBe(201);
    expect(onceEachInHead(short.reads)).toBe(true);
    // 締切（残す数 200）と待ち受けの条件（残す数 50）も同じ
    let shortKeys = 0;
    const shortDl = counted(
      Array.from({ length: 300 }, (_, i) => ({
        get key(): string {
          shortKeys++;
          return `prog:p${i}`;
        },
        date: '2026-12-15'
      }))
    );
    const shortConds = counted(Array.from({ length: 60 }, (_, i) => ({ q: `保育${i}`, words: [`保育${i}`] })));
    const sw = cleanWatch({ deadlines: shortDl.list, conds: shortConds.list }, NOW);
    expect(sw.deadlines).toHaveLength(200);
    expect(shortKeys).toBe(200);
    expect(shortDl.reads.size).toBe(201);
    expect(sw.conds).toHaveLength(50);
    expect(shortConds.reads.size).toBe(51);
    expect(onceEachInHead(shortDl.reads) && onceEachInHead(shortConds.reads)).toBe(true);
  });

  it('読むのは、並びの先頭から上限まで', () => {
    const late = [...new Array(WATCH_READ_LIMIT).fill(null), { id: 'm-late' }];
    expect(cleanWatch({ matters: late }, NOW).matters).toEqual([]);
  });
});
