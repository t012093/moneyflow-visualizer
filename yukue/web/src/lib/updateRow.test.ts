import { describe, expect, it } from 'vitest';
import { rowDue } from './updateRow.ts';

const TODAY = '2026-12-24';
const open = (deadline: string) => ({ phase: 'open' as const, deadline });

describe('政策の動きの行の、締切（rowDue）', () => {
  it('受付中：2日から99日は数、きょう・あしたはことば、100日より先は日付そのもの', () => {
    expect(rowDue(open('2026-12-24'), null, TODAY).due).toMatchObject({ word: 'きょう', date: '12月24日（木）', soon: true });
    expect(rowDue(open('2026-12-25'), null, TODAY).due).toMatchObject({ word: 'あした', soon: true });
    expect(rowDue(open('2027-01-07'), null, TODAY).due).toMatchObject({ n: 14, date: '2027年1月7日（木）', soon: true });
    expect(rowDue(open('2027-01-08'), null, TODAY).due).toMatchObject({ n: 15, soon: false });
    const far = rowDue(open('2029-09-19'), null, TODAY).due;
    expect(far).toMatchObject({ day: '2029年9月19日（水）', soon: false });
    expect(far?.n).toBeUndefined();
  });

  it('公募・意見募集が終わったら、締め切られた日だけ。あと何日は言わない', () => {
    expect(rowDue({ phase: 'closed', deadline: '2026-12-15' }, '2026-12-15', TODAY)).toEqual({ due: null, closed: '12月15日（火）' });
    expect(rowDue({ phase: 'closed', deadline: '2025-11-19' }, null, TODAY).closed).toBe('2025年11月19日（水）');
  });

  it('公募でない動きは、記録にある締切。過ぎた・無い・読めない締切は、何も出さない', () => {
    expect(rowDue(null, '2026-12-27', TODAY).due).toMatchObject({ n: 3 });
    for (const d of ['2026-12-23', null, undefined, '', 'きのう']) expect(rowDue(null, d, TODAY)).toEqual({ due: null, closed: null });
  });
});
