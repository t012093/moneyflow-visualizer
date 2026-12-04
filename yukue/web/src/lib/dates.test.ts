import { describe, expect, it } from 'vitest';
import {
  addDays,
  eventDateLabel,
  jstDayOf,
  leftText,
  trackDate,
  calendarWhen,
  dateLabel,
  dateTimeLabel,
  dayLabel,
  daysBetween,
  isUsableIso,
  isUsableTime,
  daysLeft,
  deadlineLabel,
  monthDay,
  parseYmd,
  shortDate,
  slashDate,
  stampJst,
  todayJst,
  untilLabel
} from './dates.ts';

describe('日付は日本時間で扱う', () => {
  it('UTC では前の日でも、日本時間の日付にする', () => {
    // 収集の時刻 2026-11-24T22:06Z は、日本では 11月25日 7:06
    expect(todayJst(new Date('2026-11-24T22:06:48.044Z'))).toBe('2026-11-25');
    expect(todayJst(new Date('2026-11-24T14:59:59Z'))).toBe('2026-11-24');
    expect(todayJst(new Date('2026-11-24T15:00:00Z'))).toBe('2026-11-25');
    expect(todayJst(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
  });

  it('更新の日時を、日本時間の日付・曜日・時刻にする', () => {
    expect(stampJst('2026-11-24T09:00:00.000Z')).toEqual({ ymd: '2026-11-24', date: '2026.11.24', dow: '火', time: '18:00' });
    expect(stampJst('2026-11-24T22:06:48.044Z')).toEqual({ ymd: '2026-11-25', date: '2026.11.25', dow: '水', time: '07:06' });
    expect(stampJst('2026-11-25T07:06:48+09:00')?.time).toBe('07:06');
    expect(stampJst('')).toBeNull();
    expect(stampJst('いつか')).toBeNull();
    expect(dateTimeLabel('2026-11-24T22:08:39.861Z')).toBe('2026年11月25日 07:08');
    expect(dateTimeLabel(undefined)).toBeNull();
  });

  it('日付の書き方', () => {
    expect(dateLabel('2026-11-24')).toBe('11月24日（火）');
    expect(dateLabel('2026-11-02')).toBe('11月2日（月）');
    expect(monthDay('2026-12-14')).toBe('12月14日');
    expect(shortDate('2026-11-06')).toBe('11.06');
    expect(slashDate('2026-11-06')).toBe('11/06');
    expect(calendarWhen('2026-12-14')).toBe('12.14 月');
    expect(dateLabel('未定')).toBe('未定');
  });

  it('読めない日付は null', () => {
    expect(parseYmd('2026-13-01')).toBeNull();
    expect(parseYmd('2026/11/24')).toBeNull();
    expect(parseYmd(null)).toBeNull();
    expect(parseYmd('2026-11-24')).toEqual({ y: 2026, m: 11, d: 24 });
  });

  it('日数を数える（月や年をまたいでも）', () => {
    expect(daysBetween('2026-11-24', '2026-12-14')).toBe(20);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-11-24', '2026-11-20')).toBe(-4);
    expect(daysBetween('2026-11-24', 'x')).toBeNull();
  });

  it('締切は、これからのものだけ「あとN日」で出す', () => {
    expect(deadlineLabel('2026-12-14', '2026-11-24')).toBe('締切 12月14日（あと20日）');
    expect(deadlineLabel('2026-11-25', '2026-11-24')).toBe('締切 11月25日（あと1日）');
    expect(deadlineLabel('2026-11-24', '2026-11-24')).toBe('締切 11月24日（きょうまで）');
    expect(deadlineLabel('2026-11-23', '2026-11-24')).toBeNull();
    expect(deadlineLabel(undefined, '2026-11-24')).toBeNull();
    expect(deadlineLabel('12月中', '2026-11-24')).toBeNull();
    expect(daysLeft('2026-11-23', '2026-11-24')).toBeNull();
    expect(daysLeft('2026-11-24', '2026-11-24')).toBe(0);
  });

  it('年をまたぐ締切は、年も書く', () => {
    expect(deadlineLabel('2027-01-29', '2026-11-25')).toBe('締切 2027年1月29日（あと65日）');
    expect(deadlineLabel('2031-01-21', '2026-11-25')).toBe('締切 2031年1月21日（あと1518日）');
    expect(untilLabel('2026-12-31', '2026-11-25')).toBe('12月31日（あと36日）');
    expect(dayLabel('2026-12-14', '2026-11-25')).toBe('12月14日');
    expect(dayLabel('2027-03-31', '2026-11-25')).toBe('2027年3月31日');
    expect(dayLabel('未定', '2026-11-25')).toBe('未定');
  });
});

describe('ウォッチで使う日付', () => {
  it('n日あと・前（月と年をまたぐ）', () => {
    expect(addDays('2026-12-10', -14)).toBe('2026-11-26');
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('未定', 1)).toBe('未定');
  });

  it('日時が日本時間で何日か', () => {
    expect(jstDayOf('2026-11-24T23:00:00.000Z')).toBe('2026-11-25');
    expect(jstDayOf('2026-11-24T14:59:59.000Z')).toBe('2026-11-24');
    expect(jstDayOf('きのう')).toBeNull();
    expect(jstDayOf(null)).toBeNull();
  });

  it('締切までの残り', () => {
    expect(leftText(12)).toBe('あと12日');
    expect(leftText(0)).toBe('きょうまで');
    expect(leftText(-3)).toBe('締切を過ぎました');
  });

  it('出来事の日付：日の分からないものは月まで。きょうと年がちがえば年も書く', () => {
    expect(eventDateLabel('2026-11-24', '2026-12-02')).toBe('11月24日（火）');
    expect(eventDateLabel('2025-12-20', '2026-12-02')).toBe('2025年12月20日（土）');
    expect(eventDateLabel('2026-06', '2026-12-02')).toBe('2026年6月');
    expect(trackDate('2026-11-24')).toBe('11.24');
    expect(trackDate('2026-06')).toBe('2026.6');
  });

  it('扱えない遠い日時（保存の値がこわれた・手で書きかえた）は、止まらずに「読めない」とする', () => {
    // JavaScript の日時のいちばん遠い時刻。日本時間に直すと日時の外に出る
    const edge = '+275760-09-13T00:00:00.000Z';
    expect(Date.parse(edge)).toBe(8.64e15);
    expect(isUsableIso(edge)).toBe(false);
    expect(jstDayOf(edge)).toBeNull();
    expect(stampJst(edge)).toBeNull();
    expect(dateTimeLabel(edge)).toBeNull();
    expect(jstDayOf('-271821-04-20T00:00:00.000Z')).toBeNull();
    // 年が4けたでない日時は、ほかの日付と文字でくらべられないので、扱わない
    expect(isUsableIso('+010000-01-01T00:00:00.000Z')).toBe(false);
    expect(jstDayOf('+010000-01-01T00:00:00.000Z')).toBeNull();
    expect(isUsableIso('9999-12-31T14:59:59.999Z')).toBe(true);
    expect(jstDayOf('9999-12-31T14:59:59.999Z')).toBe('9999-12-31');
    expect(isUsableIso('9999-12-31T15:00:00.000Z')).toBe(false);
    expect(isUsableIso('2026-12-03T01:00:00.000Z')).toBe(true);
    expect(isUsableIso('')).toBe(false);
    expect(isUsableIso('いつか')).toBe(false);
    expect(isUsableTime(Number.NaN)).toBe(false);
    expect(isUsableTime(Number.POSITIVE_INFINITY)).toBe(false);
    // 日数を足して範囲の外に出るときは、そのまま返す（止まらない）
    expect(addDays('9999-12-31', 1)).toBe('9999-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-03', 1e12)).toBe('2026-12-03');
  });
});
