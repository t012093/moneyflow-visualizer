import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isMoving } from '../lib/matters.ts';
import { matter } from '../test/fixtures.ts';
import type { MattersFile } from '../types.ts';
import { suggestOrder } from './WatchView.tsx';

describe('ウォッチのはじめの一歩の候補の順（suggestOrder）', () => {
  it('次の節目の記録がある案件を先に、ないものをそのあとに。それぞれの中は、渡された順', () => {
    const next = { at: 1, when: '例年は12月下旬', what: '政府案の閣議決定' };
    const list = [matter({ id: 'a' }), matter({ id: 'b', next }), matter({ id: 'c' }), matter({ id: 'd', next: { ...next, when: '日程は未公表' } })];
    expect(suggestOrder(list).map(m => m.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(suggestOrder([])).toEqual([]);
    // 渡したものは変えない
    expect(list.map(m => m.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('実際の案件（yukue/data/matters.json）：top の付いた動いている案件のうち、次の節目の記録があるもの（令和9年度予算など）が、はじめの6件に入る', () => {
    const file = JSON.parse(readFileSync(fileURLToPath(new URL('../../../data/matters.json', import.meta.url)), 'utf8')) as MattersFile;
    const top = file.items.filter(m => m.top && isMoving(m));
    const order = suggestOrder(top);
    const withNext = top.filter(m => m.next);
    expect(withNext.length).toBeGreaterThan(0);
    // 次の節目の記録があるものが、みな、ないものより前
    const firstWithout = order.findIndex(m => !m.next);
    expect(firstWithout === -1 || order.slice(firstWithout).every(m => !m.next)).toBe(true);
    expect(order.slice(0, 6).map(m => m.id)).toEqual(expect.arrayContaining(withNext.slice(0, 6).map(m => m.id)));
    expect(new Set(order.map(m => m.id))).toEqual(new Set(top.map(m => m.id)));
  });
});
