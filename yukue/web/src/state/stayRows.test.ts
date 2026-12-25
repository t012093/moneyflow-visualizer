import { describe, expect, it, vi } from 'vitest';
import type { PlacedAt } from '../lib/find.ts';
import { StayRows } from './stayRows.ts';

/** 15時の前と、あと。次の日 */
const BEFORE: PlacedAt = { today: '2026-12-25', timeUp: false };
const AFTER: PlacedAt = { today: '2026-12-25', timeUp: true };
const NEXT: PlacedAt = { today: '2026-12-26', timeUp: true };

function make() {
  const wait: (() => void)[] = [];
  const rows = new StayRows(fn => wait.push(fn));
  const told = vi.fn();
  rows.subscribe(told);
  /** 待っていた「移す」を動かす */
  const run = (): void => wait.splice(0).forEach(fn => fn());
  return { rows, told, run, wait };
}

describe('読んでいる行の場所を、時刻が変わっても動かさない（StayRows）', () => {
  it('読んでいるあいだに時刻が変わった行は、離れてから、いまの時点の場所へ移す（1回だけ知らせる）', () => {
    const { rows, told, run } = make();
    const first = rows.get();
    rows.stay('a', BEFORE);
    rows.stay('b', BEFORE);
    // 足しただけでは、場所は変わらないので、同じもののまま・知らせない
    expect(rows.get()).toBe(first);
    expect(rows.get().get('a')).toEqual(BEFORE);
    rows.leave('a', AFTER);
    expect(rows.get().get('a')).toEqual(BEFORE);
    expect(told).not.toHaveBeenCalled();
    run();
    expect(told).toHaveBeenCalledTimes(1);
    expect(rows.get()).not.toBe(first);
    // まだ読んでいる行は、そのまま
    expect([...rows.get()]).toEqual([['b', BEFORE]]);
    rows.leave('b', NEXT);
    run();
    expect([...rows.get()]).toEqual([]);
  });

  it('時刻が変わっていなければ、離れても、知らせない', () => {
    const { rows, told, wait } = make();
    rows.stay('a', BEFORE);
    rows.leave('a', BEFORE);
    expect([...rows.get()]).toEqual([]);
    expect(wait).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  it('移す前にもどってきたら（とじた行の中へ、またフォーカスが来た）、もとの場所のまま', () => {
    const { rows, told, run } = make();
    rows.stay('a', BEFORE);
    rows.leave('a', AFTER);
    rows.stay('a', AFTER);
    run();
    expect(rows.get().get('a')).toEqual(BEFORE);
    expect(told).not.toHaveBeenCalled();
  });

  it('時刻が変わってから読みはじめた行は、はじめから、いまの時点の場所', () => {
    const { rows } = make();
    rows.stay('a', AFTER);
    expect(rows.get().get('a')).toEqual(AFTER);
    rows.leave('知らない行', AFTER);
    expect([...rows.get().keys()]).toEqual(['a']);
  });
});
