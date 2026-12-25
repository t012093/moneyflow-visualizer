import { describe, expect, it } from 'vitest';
import { clockText, closeMoment, closeOrder, saidTime } from '../../../shared/clock.ts';

describe('締切の時刻（shared/clock.ts。画面・AIのサーバー・収集システムが使う1つの決まり）', () => {
  it('書き方：「17時」「16時30分」、昼の12時は「正午」。その日の終わりと、読めないものは空', () => {
    expect(['09:00', '17:00', '16:30', '09:05', '12:00', '12:30', '00:30'].map(clockText)).toEqual(['9時', '17時', '16時30分', '9時5分', '正午', '12時30分', '0時30分']);
    expect(['23:59', '24:00', '25:00', '12:60', '9:00', '17時', '', null, undefined].map(clockText)).toEqual(Array.from({ length: 9 }, () => ''));
  });

  it('受付の文から読む：「…17時まで」。まで、の前の時刻だけ。無ければ null', () => {
    expect(saidTime('受付中 ・ 2026年12月25日 15時30分まで')).toBe('15:30');
    expect(saidTime('受付中 ・ 2026年12月25日 9時 まで（1月上旬に採択）')).toBe('09:00');
    expect(saidTime('受付中 ・ 2026年12月25日まで（窓口は17時に閉まります）')).toBeNull();
    expect(saidTime(undefined)).toBeNull();
    // その日の終わりまでの書き方は、日付だけで見る
    expect(clockText(saidTime('2026年12月25日 24時まで'))).toBe('');
  });

  it('過ぎたとする瞬間は、日本時間のその時刻ちょうど。時刻の無い締切・読めない日付は null（日付だけで見る）', () => {
    expect(closeMoment('2026-12-25', '17:00')).toBe(Date.parse('2026-12-25T08:00:00Z'));
    expect(closeMoment('2027-01-01', '08:30')).toBe(Date.parse('2026-12-31T23:30:00Z'));
    for (const [day, time] of [['2026-12-25', '23:59'], ['2026-12-25', ''], ['2026-12-25', undefined], ['2026-02-30', '17:00'], ['12月25日', '17:00'], [null, '17:00']] as const) expect(closeMoment(day, time), `${day} ${time}`).toBeNull();
  });

  it('並べる順：日の早い順、同じ日なら時刻の早い順、時刻の無いものはその日のあと、締切の無いものはいちばんうしろ', () => {
    const rows: [string | null, string?][] = [[null], ['2026-12-26', '09:00'], ['2026-12-25'], ['2026-12-25', '17:00'], ['2026-12-25', '09:30'], ['2026-12-25', '23:59']];
    const by = (r: [string | null, string?]): string => closeOrder(r[0], r[1]);
    expect([...rows].sort((a, b) => (by(a) < by(b) ? -1 : by(a) > by(b) ? 1 : 0))).toEqual([rows[4], rows[3], rows[2], rows[5], rows[1], rows[0]]);
  });
});
