import { describe, expect, it } from 'vitest';
import { staleNote } from '../../../server/src/text.ts';
import { staleGrantsText, staleRecordText, staleText } from './stale.ts';

/** 日本時間の 12月17日（木）4:30 */
const AT = '2026-12-16T19:30:00Z';

/** 集めた日時・画面の日 → 文。AIのサーバーの道具（server/src/text.ts の staleNote）も、同じ例で同じ文 */
const CASES: [string | null | undefined, string, string | null][] = [
  [AT, '2026-12-17', null],
  // 7日前までは言わない。8日前から
  [AT, '2026-12-24', null],
  [AT, '2026-12-25', '載せている情報は、12月17日（木）までのものです（8日前）。そのあとの動きや補助金は、入っていません。'],
  // 年が変われば、年から
  [AT, '2027-02-15', '載せている情報は、2026年12月17日（木）までのものです（60日前）。そのあとの動きや補助金は、入っていません。'],
  // 日本時間の日で数える
  ['2026-12-16T14:59:00Z', '2026-12-24', '載せている情報は、12月16日（水）までのものです（8日前）。そのあとの動きや補助金は、入っていません。'],
  // 画面の日のほうが前（時計がちがう端末）・日時が無い・読めない
  [AT, '2026-12-01', null],
  ['', '2026-12-25', null],
  [null, '2026-12-25', null],
  [undefined, '2026-12-25', null],
  ['いつか', '2026-12-25', null],
  [AT, '', null]
];

describe('載せている情報が古いこと（集めてから7日を過ぎたら）', () => {
  it.each(CASES)('%s を %s に見る', (iso, today, text) => {
    expect(staleText(iso, today)).toBe(text);
    expect(staleNote(iso, today), 'AIのサーバーも同じ文').toBe(text);
  });

  it('受付中の補助金の数と、案件の段階に添える文も、同じ日から', () => {
    expect(staleGrantsText(AT, '2026-12-24')).toBeNull();
    expect(staleGrantsText(AT, '2026-12-25')).toBe('12月17日（木）までに集めた分です。そのあとに始まった補助金は、入っていません。');
    expect(staleRecordText(AT, '2026-12-24')).toBeNull();
    expect(staleRecordText(AT, '2027-04-01')).toBe('2026年12月17日（木）までの記録です。');
  });
});
