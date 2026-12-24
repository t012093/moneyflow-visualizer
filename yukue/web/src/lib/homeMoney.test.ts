import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { isBudget } from '../data/load.ts';
import { budget as fixture } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { detailOf, firstSentence, moneyModel, splitHeading } from './homeMoney.ts';

const exact = (oku: number, okuPrev: number) => ({ oku, okuPrev, src: 'x', where: '' });
const amountOf = (b: BudgetFile, id: string): string => {
  const a = moneyModel(b).amount({ id, name: '', oku: 0 });
  return a.num + a.unit;
};
const real: unknown = JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${files.budget}`, import.meta.url)), 'utf8'));

describe('moneyModel（川に渡す束）', () => {
  it('使いみちの順はファイルのまま。太さと大きさの順は、丸めた v ではなく公表の正確な金額から', () => {
    const one = fixture.use[0]!;
    const b: BudgetFile = {
      ...fixture,
      use: [
        { ...one, id: 'a', v: 0.05, exact: exact(456.46721, 400) },
        { ...one, id: 'b', v: 0.05, exact: exact(498.2, 400) },
        { ...one, id: 'c', v: 2.35, exact: exact(23456.95, 20000) }
      ]
    };
    const m = moneyModel(b);
    expect(m.uses.map(u => [u.id, u.oku])).toEqual([
      ['a', 456.46721],
      ['b', 498.2],
      ['c', 23456.95]
    ]);
    expect(m.largest).toBe('c');
    expect(['a', 'b', 'c'].map(id => amountOf(b, id))).toEqual(['456億円', '498億円', '2.3兆円']);
  });

  it('正確な金額が無ければ v（兆円）で。0 のものは束にしない', () => {
    const b: BudgetFile = { ...fixture, use: [...fixture.use, { ...fixture.use[0]!, id: 'zero', v: 0 }] };
    const m = moneyModel(b);
    expect(m.total).toBeCloseTo(fixture.fy.total * 1e4, 6);
    expect(m.uses.some(u => u.id === 'zero')).toBe(false);
    expect(m.uses).toHaveLength(fixture.use.length);
  });

  it('使いみちも出どころも無くても、こわれない', () => {
    expect(moneyModel({ ...fixture, src: [], use: [] })).toMatchObject({ sources: [], uses: [], largest: null, from: '税金など' });
  });
});

describe('firstSentence（内訳の説明は1文）', () => {
  it('はじめの1文だけ。おわりのかっこ書きは外し、途中のかっこと「」の中の「。」では切らない', () => {
    expect(firstSentence('国の負担（年金給付費）。基礎年金の半分です。')).toBe('国の負担。');
    expect(firstSentence('健診（がん検診など）と予防接種。')).toBe('健診（がん検診など）と予防接種。');
    expect(firstSentence('利子（利払費。割引料も）の支払い。のこり。')).toBe('利子（利払費。割引料も）の支払い。');
    expect(firstSentence('句点なし')).toBe('句点なし。');
    expect(firstSentence('（全部かっこ）')).toBe('（全部かっこ）。');
    expect(firstSentence('')).toBe('');
  });
});

describe('detailOf（えらんだ使いみち）', () => {
  it('無い使いみちは null', () => {
    expect(detailOf(fixture, null)).toBeNull();
    expect(detailOf(fixture, 'nanika')).toBeNull();
  });

  it('増減は正確な金額からだけ。無ければ出さない', () => {
    const u = fixture.use[0]!;
    const b: BudgetFile = { ...fixture, use: [{ ...u, exact: exact(390559, 382938) }] };
    expect(detailOf(b, u.id)?.change).toMatchObject({ amount: '+7,621億円', rate: '+2.0%' });
    expect(detailOf({ ...fixture, use: [{ ...u, exact: undefined }] }, u.id)?.change).toBeNull();
  });

  it('年度の数と合わない推移は、新しいほうからそろえる。1年ぶんだけなら出さない', () => {
    const u = { ...fixture.use[0]!, trend: [1, 2, 3] };
    const at = (years: number[]) => detailOf({ ...fixture, fy: { ...fixture.fy, years }, use: [u] }, u.id)?.years;
    expect(at([2025, 2026])).toEqual({ names: ['令和7年度', '令和8年度'], values: [2, 3] });
    expect(at([2026])).toBeNull();
  });

  it('内訳が1つ以下なら、「分かれます」と言わない', () => {
    expect(splitHeading({ name: '防衛', amount: '9.0兆円', parts: [] })).toBe('防衛は、9.0兆円です。');
    const parts = ['a', 'b'].map(id => ({ id, name: id, oku: 1 }));
    expect(splitHeading({ name: '防衛', amount: '9.0兆円', parts })).toBe('防衛の9.0兆円は、2つに分かれます。');
    // 10からは「個」（「10つ」とは言わない）
    const ten = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: '', oku: 1 }));
    expect(splitHeading({ name: '防衛', amount: '9.0兆円', parts: ten })).toBe('防衛の9.0兆円は、10個に分かれます。');
  });
});

describe('実際の予算のデータ', () => {
  it('8つの使いみちのどれを押しても、金額・1万円のうち・1人あたり・10年がそろい、内訳の説明は1文で30字より大きくはみ出さない', () => {
    expect(isBudget(real)).toBe(true);
    if (!isBudget(real)) return;
    const m = moneyModel(real);
    expect(m.uses.reduce((n, u) => n + u.oku, 0)).toBeCloseTo(m.total, 0);
    for (const u of m.uses) {
      const d = detailOf(real, u.id)!;
      expect(d.amount, u.id).toMatch(/^[\d,.]+(兆|億)円$/);
      expect(d.man, u.id).toMatch(/円$/);
      expect(d.perCapita, u.id).toMatch(/円$/);
      expect(d.years?.names.length, u.id).toBe(d.years?.values.length);
      for (const p of d.parts) {
        const text = d.desc.get(p.id) ?? '';
        expect(text.match(/。/g)?.length ?? 0, `${u.id} ${p.id}`).toBeGreaterThan(0);
        expect(text.endsWith('）。'), text).toBe(false);
      }
    }
  });
});
