import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { budget } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { flowPageOf, flowTitle, originOf, pageItem, pageTerm } from './flowPage.ts';

const file = fileURLToPath(new URL('../../../data/budget/current.json', import.meta.url));
const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

describe('お金の流れの、どのページか', () => {
  it('項目が無い・一般会計（pool）は、全体', () => {
    expect(flowPageOf(budget, '')).toEqual({ kind: 'whole' });
    expect(flowPageOf(budget, 'pool')).toEqual({ kind: 'whole' });
    expect(pageItem(budget, { kind: 'whole' })).toEqual({ id: 'pool', kind: 'pool', name: '一般会計', cho: 122.31, words: { num: '122.3', unit: '兆円' } });
  });

  it('使いみち・内訳・財源。内訳は、親の使いみちも', () => {
    expect(flowPageOf(budget, 'defense')).toMatchObject({ kind: 'use', use: { id: 'defense' } });
    expect(flowPageOf(budget, 's-care')).toMatchObject({ kind: 'item', use: { id: 'social' }, item: { id: 's-care' } });
    expect(flowPageOf(budget, 'bond')).toMatchObject({ kind: 'src', source: { id: 'bond' } });
  });

  it('予算に無い項目は null（題も無い）', () => {
    expect(flowPageOf(budget, 'nothing')).toBeNull();
    expect(flowTitle(budget, 'nothing')).toBeNull();
    expect(flowTitle(budget, '')).toBeNull();
    expect(flowTitle(budget, 'pool')).toBeNull();
  });

  it('題は、名前と正式な名前', () => {
    expect(flowTitle(budget, 'social')).toBe('社会保障（社会保障関係費）');
    expect(flowTitle(budget, 'bond')).toBe('国債（借金）');
  });

  it('長い名前が、名前に説明を足したものなら、かっこの中だけを添える', () => {
    const b: BudgetFile = { ...budget, use: [{ ...budget.use[0]!, name: '産業', long: '産業（食料・エネルギー）' }] };
    expect(pageTerm(b, flowPageOf(b, 'social')!)).toBe('食料・エネルギー');
  });

  it.skipIf(!real)('実際のデータ：どの項目にもページがあり、題はどれもちがい、出典がある', () => {
    const b = real!;
    const ids = [...b.src, ...b.use, ...b.use.flatMap(u => u.drill?.items ?? [])].map(x => x.id);
    const titles = ids.map(id => flowTitle(b, id));
    expect(titles.every(Boolean)).toBe(true);
    expect(new Set(titles).size).toBe(ids.length);
    for (const id of ids) expect(originOf(b, flowPageOf(b, id)!).length, id).toBeGreaterThan(0);
  });
});
