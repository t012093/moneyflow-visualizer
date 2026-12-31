import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BudgetFile } from '../../types.ts';
import { budgetLife } from './life.ts';

const file = JSON.parse(readFileSync(new URL('../../../../data/budget/fy2026.json', import.meta.url), 'utf8')) as BudgetFile;
const at = (today: string) => budgetLife(file.life, file.fy, today);

describe('予算の段階の線：年度が終わったら、執行は済み', () => {
  it('年度の終わりの日（3月31日）までは、データのまま（執行が、いまここ）', () => {
    for (const day of ['2026-12-25', '2027-03-31']) expect(at(day)).toEqual({ steps: file.life, ended: '' });
    expect(file.life.find(s => s.s === 'now')).toEqual({ k: '執行', d: 'いまここ', s: 'now' });
  });

  it('次の日（4月1日）から、執行は済みで、いまの段階は無い。決算は、まだの形のまま', () => {
    const { steps, ended } = at('2027-04-01');
    expect(ended).toBe('令和8年度は、3月31日（水）に終わりました。');
    expect(steps.find(s => s.k === '執行')).toEqual({ k: '執行', d: '〜2027.03', s: 'done' });
    expect(steps.some(s => s.s === 'now')).toBe(false);
    expect(steps.at(-1)).toEqual(file.life.at(-1));
    expect(steps.at(-1)).toMatchObject({ k: '決算', s: '' });
    // 年が変われば、年から書く
    expect(at('2028-01-05').ended).toBe('令和8年度は、2027年3月31日（水）に終わりました。');
  });

  it('年度の西暦が読めなければ、データのまま', () => {
    expect(budgetLife(file.life, { label: '令和8年度', west: '' }, '2030-01-01')).toEqual({ steps: file.life, ended: '' });
  });
});
