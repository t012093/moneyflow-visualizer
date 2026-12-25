import { describe, expect, it } from 'vitest';
import { keyFigures } from './keyFigures.ts';
import { yearRow } from './project.ts';

/** 年度・当初・補正・繰越し・予備費・使えたお金・使ったお金・執行率・翌年度の要求 */
const rows = (...years: Parameters<typeof yearRow>[0][]) => years.map(yearRow);
const lite = { b: 100, g: 100 };

describe('事業の画面の、いちばん上の数字', () => {
  it('予算 → 使ったお金 → 要求 の順に並び、はじめの1つがいちばん大きく出る', () => {
    const f = keyFigures(rows([2025, 100, 0, 0, 0, 100, 92.3, 92.3, 0], [2026, 100, 0, 0, 0, 100, null, null, 110]), 2026, lite, ['一般会計']);
    expect(f.map(x => x.key)).toEqual(['budget', 'spent', 'request']);
    expect(f.map(x => x.label)).toEqual(['令和8年度の当初予算', '令和7年度に使ったお金', '令和9年度の要求']);
    expect(f[1]?.notes).toEqual(['使えたお金の92.3%（執行率）']);
    expect(f[2]?.notes).toEqual(['令和8年度より +10.0%']);
    expect(f.some(x => x.doubt)).toBe(false);
  });

  it('使ったお金が使えたお金より多い年度は、執行率を数で出さず、合わないと言う', () => {
    const [, spent] = keyFigures(rows([2025, 100, 0, 0, 0, 100, 900, 900, 0], [2026, 100, 0, 0, 0, 100, null, null, null]), 2026, lite, ['一般会計']);
    expect(spent).toMatchObject({ key: 'spent', doubt: true, notes: ['シートの数字が合いません'] });
  });

  it('一般会計と特別会計の両方からの予算は、両方の金額を添える', () => {
    const [b] = keyFigures(rows([2026, 1e8, 0, 0, 0, 1e8, null, null, null]), 2026, { b: 1e8, g: 4e7 }, ['一般会計', 'エネルギー対策']);
    expect(b?.notes).toEqual(['一般会計 4,000万円', '特別会計 6,000万円']);
  });

  it('当初予算が無く、使えるお金があるときは、そう言う', () => {
    const [b] = keyFigures(rows([2026, 0, 0, 500, 0, 500, null, null, null]), 2026, { b: 0, g: 0 }, []);
    expect(b).toMatchObject({ key: 'budget', label: '令和8年度に使えるお金（補正・繰越しなど）', yen: 500, notes: ['当初予算はありません'] });
  });

  it('金額の記載が1つも無ければ、空', () => {
    expect(keyFigures([], 2026, null, [])).toEqual([]);
    expect(keyFigures(rows([2026, 0, 0, 0, 0, 0, null, null, null]), 2026, null, [])).toEqual([]);
  });
});
