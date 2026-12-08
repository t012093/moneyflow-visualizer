import { describe, expect, it } from 'vitest';
import { fmtRate, fmtShare, fmtYen, yenParts } from './yen.ts';

describe('円で持っている金額の書き方', () => {
  it('兆円：10兆円以上は小数1桁、それ未満は2桁', () => {
    expect(fmtYen(28_851_000_000_000)).toBe('28.9兆円');
    expect(fmtYen(10_523_000_000_000)).toBe('10.5兆円');
    expect(fmtYen(2_540_000_000_000)).toBe('2.54兆円');
    expect(fmtYen(1_000_000_000_000)).toBe('1.00兆円');
  });

  it('億円：100億円以上は整数、それ未満は小数1桁', () => {
    expect(fmtYen(499_900_000_000)).toBe('4,999億円');
    expect(fmtYen(12_340_000_000)).toBe('123億円');
    expect(fmtYen(1_234_000_000)).toBe('12.3億円');
    expect(fmtYen(153_463_000)).toBe('1.5億円');
    expect(fmtYen(100_000_000)).toBe('1.0億円');
  });

  it('万円と円', () => {
    expect(fmtYen(34_928_000)).toBe('3,493万円');
    expect(fmtYen(10_000)).toBe('1万円');
    expect(fmtYen(8_000)).toBe('8,000円');
    expect(fmtYen(0)).toBe('0円');
  });

  it('四捨五入で次の単位に届くときは、次の単位で書く', () => {
    expect(fmtYen(999_960_000_000)).toBe('1.00兆円');
    expect(fmtYen(9_996_000_000_000)).toBe('10.0兆円');
    expect(fmtYen(9_996_000_000)).toBe('100億円');
    expect(fmtYen(99_996_000)).toBe('1.0億円');
    expect(fmtYen(9_999.6)).toBe('1万円');
  });

  it('数でないときは「—」。マイナスも書ける', () => {
    expect(fmtYen(null)).toBe('—');
    expect(fmtYen(undefined)).toBe('—');
    expect(fmtYen(Number.NaN)).toBe('—');
    expect(fmtYen(-1_234_000_000)).toBe('−12.3億円');
  });

  it('数字と単位に分けられる', () => {
    expect(yenParts(1_234_000_000)).toEqual({ num: '12.3', unit: '億円' });
    expect(yenParts(null)).toEqual({ num: '—', unit: '' });
  });
});

describe('割合の書き方', () => {
  it('執行率など、％の数をそのまま書く', () => {
    expect(fmtRate(93.2)).toBe('93.2%');
    expect(fmtRate(100)).toBe('100.0%');
    expect(fmtRate(null)).toBe('—');
  });

  it('全体に対する割合', () => {
    expect(fmtShare(1, 8)).toBe('12.5%');
    expect(fmtShare(1, 100_000)).toBe('0.1%未満');
    expect(fmtShare(0, 100)).toBe('0.0%');
    expect(fmtShare(5, 0)).toBe('—');
    expect(fmtShare(null, 100)).toBe('—');
  });
});
