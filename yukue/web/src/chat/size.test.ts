import { describe, expect, it } from 'vitest';
import { capOf, fitsSize, readSize, sizeText } from './size.ts';

describe('上限額の大きさの読み方', () => {
  it('いちばん大きいもの：大きさのことばを外した、残りの質問も返す', () => {
    for (const [q, rest] of [
      ['一番大きい補助金は？', '補助金は?'],
      ['東京都の補助で上限が高いのは？', '東京都の補助は?'],
      ['いちばん上限額の高い補助金は？', '補助金は?'],
      ['補助金のうち一番上限が高いのは？', '補助金は?'],
      ['最大の補助金は？', '補助金は?'],
      ['高額な助成金は？', '助成金は?']
    ] as const)
      expect(readSize(q), q).toEqual({ rest });
    expect(readSize('上限が高い順に補助金を教えて')).toMatchObject({ rest: expect.stringContaining('補助金') as string });
    expect(readSize('上限が高い順に補助金を教えて')).not.toHaveProperty('yen');
  });

  it('額：「万」か「億」の付いた数だけ。以上・以下・ちょうど', () => {
    expect(readSize('1億円以上の省エネの補助金は？')).toMatchObject({ yen: 1e8, how: '以上' });
    expect(readSize('100万円以上の補助金は？')).toMatchObject({ yen: 1e6, how: '以上' });
    expect(readSize('５０万円以下の補助金は？')).toMatchObject({ yen: 5e5, how: '以下' });
    expect(readSize('上限が1,000万円の補助金は？')).toMatchObject({ yen: 1e7, how: 'ちょうど' });
    expect(readSize('三百万円を超える補助金は？')).toMatchObject({ yen: 3e6, how: '以上' });
    expect(readSize('1000万円もらえる補助金は？')).toMatchObject({ yen: 1e7, rest: '補助金は?' });
  });

  it('額ではない数・ほかのことの額・補助金の名詞が無い質問は、読まない。「まで」「くらい」は、上か下か決められないので、読まない', () => {
    for (const q of ['65歳以上の給付金は？', '20人以下の会社が使える補助金は？', '3割の補助金は？', '資本金3億円以下の会社が使える補助金は？', '年収300万円以下の人の支援金は？', '100万円までの補助金は？', '100万円くらいの補助金は？', '一番大きい予算は？', '一番大きい動きは？', '補助金は？']) expect(readSize(q), q).toBeNull();
  });

  it('記録された額とくらべる。記録が無ければ、合わない', () => {
    const over = { yen: 1e8, how: '以上' as const, rest: '' };
    expect([fitsSize(over, 1e8), fitsSize(over, 9e7), fitsSize(over, null)]).toEqual([true, false, false]);
    expect([fitsSize({ yen: 5e5, how: '以下', rest: '' }, 5e5), fitsSize({ yen: 5e5, how: '以下', rest: '' }, 6e5)]).toEqual([true, false]);
    expect([fitsSize({ yen: 5e5, how: 'ちょうど', rest: '' }, 5e5), fitsSize({ yen: 5e5, how: 'ちょうど', rest: '' }, 6e5)]).toEqual([true, false]);
    // いちばん大きいものを聞かれたら、記録があるものはどれも
    expect([fitsSize({ rest: '' }, 1), fitsSize({ rest: '' }, null)]).toEqual([true, false]);
    expect(sizeText(over)).toBe('上限額が1億円以上と記録されている');
    expect(sizeText({ yen: 1e7, how: 'ちょうど', rest: '' })).toBe('上限額が1,000万円と記録されている');
    expect(sizeText({ rest: '' })).toBe('上限額の記録がある');
  });

  it('制度の一覧の金額の文からは、いちばん大きい額。割合や、1人・1か月あたりの額は、くらべない', () => {
    expect(capOf('5万円〜450万円')).toBe(4.5e6);
    expect(capOf('上限 最大9,000万円')).toBe(9e7);
    expect(capOf('最大1.5億円')).toBe(1.5e8);
    for (const s of ['月1万〜3万円', '子ども1人につき原則50万円', '休業前の賃金の67%', '最大600万円（1日8,000円）', '']) expect(capOf(s), s).toBeNull();
  });
});
