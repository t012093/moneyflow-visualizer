/**
 * 予算の段階の線（budget の life）の、きょうの形。データの「いまここ」は、データを書いた日のもの。その予算の年度が終われば（3月31日の次の日から）、
 * 執行は済んだ段階で、決算はこれから（まだ始まったとは言わない：データに記録が無い）
 */
import type { BudgetFile } from '../../types.ts';
import { dayText } from '../dates.ts';

type Step = BudgetFile['life'][number];
const RUN = '執行';

export function budgetLife(steps: readonly Step[], fy: Pick<BudgetFile['fy'], 'label' | 'west'>, today: string): { steps: readonly Step[]; ended: string } {
  const year = /^\d{4}/.exec(fy.west)?.[0];
  const end = year ? `${Number(year) + 1}-03-31` : '';
  if (!end || today <= end) return { steps, ended: '' };
  return {
    steps: steps.map(s => (s.k === RUN && s.s === 'now' ? { ...s, s: 'done', d: `〜${end.slice(0, 4)}.03` } : s)),
    ended: `${fy.label}は、${dayText(end, today)}に終わりました。`
  };
}
