import { describe, expect, it } from 'vitest';
import { amountParts, amountText, choOf, fmtCho, fmtOku, fmtYen, makeFormatters, n1, okuParts, textWidth, totalOf, yoyOf } from './format.ts';

const fmt = makeFormatters(122.31, 1.2243e8);

describe('金額の書き方', () => {
  it('小数1桁に丸める', () => {
    expect(n1(122.31)).toBe('122.3');
    expect(n1(39.06)).toBe('39.1');
    expect(n1(9)).toBe('9.0');
  });

  it('1兆円以上は兆円、それより小さければ億円', () => {
    expect(fmtCho(122.31)).toBe('122.3兆円');
    expect(fmtCho(1)).toBe('1.0兆円');
    expect(fmtCho(0.88)).toBe('8,800億円');
    expect(fmtCho(0.26)).toBe('2,600億円');
    expect(fmtCho(0.05)).toBe('500億円');
  });

  it('予算の金額（fmtOku）：公表の正確な金額（億円）を億円に四捨五入。1兆円からは兆円の小数1桁。1億円に満たなければ「1億円未満」', () => {
    expect(fmtOku(456.46721)).toBe('456億円');
    expect(fmtOku(8156)).toBe('8,156億円');
    expect(fmtOku(233.33)).toBe('233億円');
    expect(fmtOku(9999.4)).toBe('9,999億円');
    // 四捨五入で1兆円に届くときは兆円
    expect(fmtOku(9999.6)).toBe('1.0兆円');
    expect(fmtOku(23456.95)).toBe('2.3兆円');
    expect(fmtOku(1223092.47035)).toBe('122.3兆円');
    expect(fmtOku(0.3)).toBe('1億円未満');
    expect(fmtOku(0)).toBe('0億円');
    // fmtCho は兆円で受け取って、同じ決まりで書く
    expect(fmtCho(456.46721 / 1e4)).toBe(fmtOku(456.46721));
  });

  it('項目の金額：正確な金額（exact.oku）があればそれから。なければ v を兆円のまま（1兆円に満たなくても億円にしない）', () => {
    const work = { v: 0.05, exact: { oku: 456.46721 } };
    expect(choOf(work)).toBeCloseTo(0.045646721, 12);
    expect(amountText(work)).toBe('456億円');
    expect(fmtCho(choOf(work))).toBe('456億円');
    expect(choOf({ v: 0.05 })).toBe(0.05);
    expect(amountText({ v: 0.05 })).toBe('0.05兆円');
    expect(amountText({ v: 0.05, exact: null })).toBe('0.05兆円');
    expect(amountText({ v: 2.35, exact: { oku: 23456.95 } })).toBe('2.3兆円');
    expect(amountText({ v: 39.06 })).toBe('39.1兆円');
    expect(totalOf({ total: 122.31, exact: { oku: 1223092.47035 } })).toBeCloseTo(122.309247035, 12);
    expect(totalOf({ total: 122.31 })).toBe(122.31);
  });

  it('数字と単位に分けた形（さがす画面の行）：つなげると fmtOku・amountText と同じ文字', () => {
    expect(okuParts(456.46721)).toEqual({ num: '456', unit: '億円' });
    expect(okuParts(8156)).toEqual({ num: '8,156', unit: '億円' });
    expect(okuParts(23456.95)).toEqual({ num: '2.3', unit: '兆円' });
    expect(okuParts(0.3)).toEqual({ num: '1', unit: '億円未満' });
    for (const oku of [0, 0.3, 0.6, 99.5, 233.33, 456.46721, 8156, 9999.4, 9999.6, 23456.95, 89999.9, 1223092.47035]) {
      const p = okuParts(oku);
      expect(p.num + p.unit, String(oku)).toBe(fmtOku(oku));
    }
    expect(amountParts({ v: 0.05, exact: { oku: 456.46721 } })).toEqual({ num: '456', unit: '億円' });
    expect(amountParts({ v: 0.05 })).toEqual({ num: '0.05', unit: '兆円' });
    expect(amountParts({ v: 39.06, exact: null })).toEqual({ num: '39.1', unit: '兆円' });
  });

  it('国民1人あたり：1万円以上は万円、それより小さければ100円単位', () => {
    expect(fmt.pc(122.31)).toBe('約99.9万円');
    expect(fmt.pc(39.06)).toBe('約31.9万円');
    expect(fmt.pc(0.05)).toBe('約400円');
    expect(fmt.pc(0.26)).toBe('約2,100円');
  });

  it('1万円のうち：10円以上は整数、それより小さければ0.1円まで', () => {
    expect(fmt.man(122.31)).toBe('10,000円');
    expect(fmt.man(39.06)).toBe('3,194円');
    expect(fmt.man(8.98)).toBe('734円');
    expect(fmt.man(0.05)).toBe('4.1円');
  });

  it('全体に占める割合', () => {
    expect(fmt.pct(39.06)).toBe('31.9%');
    expect(fmt.pct(122.31)).toBe('100.0%');
    expect(fmt.pct(2.24)).toBe('1.8%');
  });

  it('単位の切り替え', () => {
    expect(fmt.by('cho')(8.98)).toBe('9.0兆円');
    expect(fmt.by('pc')(8.98)).toBe(fmt.pc(8.98));
    expect(fmt.by('man')(8.98)).toBe('734円');
  });

  it('前年度からの増減は、最後の2つの値から', () => {
    expect(yoyOf([115.2, 122.3])).toBe('+6.2%');
    expect(yoyOf([97.5, 97.7, 101.5, 102.7, 106.6, 107.6, 114.4, 112.6])).toBe('−1.6%');
    expect(yoyOf([6.1, 6.1])).toBe('+0.0%');
    expect(yoyOf([5])).toBeNull();
    expect(yoyOf(null)).toBeNull();
    expect(yoyOf(undefined)).toBeNull();
  });

  it('文字幅の見積もり：全角は 1.03、半角は 0.6 文字ぶん', () => {
    expect(textWidth('消費税')).toBeCloseTo(3 * 1.03 * 12, 5);
    expect(textWidth('26.7')).toBeCloseTo(4 * 0.6 * 12, 5);
    expect(textWidth('兆', 10)).toBeCloseTo(10.3, 5);
    expect(textWidth('')).toBe(0);
  });
});

describe('円の金額（Jグランツの補助上限額）', () => {
  it('万円と億円で書く', () => {
    expect(fmtYen(2_000_000)).toBe('200万円');
    expect(fmtYen(5_000_000)).toBe('500万円');
    expect(fmtYen(12_345_678)).toBe('1,234万5,678円');
    expect(fmtYen(55_000)).toBe('5.5万円');
    expect(fmtYen(100_000_000)).toBe('1億円');
    expect(fmtYen(25_000_000_000)).toBe('250億円');
    expect(fmtYen(150_000_000)).toBe('1億5,000万円');
    expect(fmtYen(99_999_900)).toBe('9,999万9,900円');
    expect(fmtYen(9_800)).toBe('9,800円');
  });

  it('上限の額は、切り上げない（千円の位までなら万円の小数1桁、それより細かければ円まで）', () => {
    // Jグランツの記録にある上限額（data/programs/jgrants.json）
    expect(fmtYen(2_725_000)).toBe('272.5万円');
    expect(fmtYen(2_798_000)).toBe('279.8万円');
    expect(fmtYen(2_212_849_000)).toBe('22億1,284.9万円');
    expect(fmtYen(443_200)).toBe('44万3,200円');
    expect(fmtYen(100_000_500)).toBe('1億500円');
    expect(fmtYen(100_005_000)).toBe('1億5,000円');
    expect(fmtYen(9_999.6)).toBe('9,999円');
  });

  it('分からないとき（null・0・負の数）は null', () => {
    expect(fmtYen(null)).toBeNull();
    expect(fmtYen(undefined)).toBeNull();
    expect(fmtYen(0)).toBeNull();
    expect(fmtYen(-1)).toBeNull();
    expect(fmtYen(Number.NaN)).toBeNull();
  });
});
