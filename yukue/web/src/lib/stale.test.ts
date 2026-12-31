import { describe, expect, it } from 'vitest';
import { staleNote } from '../../../server/src/text.ts';
import { addDays } from '../test/days.ts';
import { data } from '../test/realData.ts';
import { jstDayOf } from './dates.ts';
import { asRecorded, laterText, staleBillText, staleGrantsText, staleRecordText, staleSetText, staleShortText, staleText } from './stale.ts';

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

  it('そのあとの分が、一部だけ入っていれば、何が、いつまで入っているかを言う', () => {
    const later = { at: '2026-12-31T03:30:00.000Z', what: '法律・法案と、予算・税のおもな動き' };
    const REST = 'そのあとの分は、法律・法案と、予算・税のおもな動きだけが入っています';
    for (const [today, text] of [
      ['2026-12-24', null],
      ['2026-12-31', `載せている情報は、12月17日（木）までのものです（14日前）。${REST}（12月31日（木）まで）。`],
      ['2027-01-15', `載せている情報は、2026年12月17日（木）までのものです（29日前）。${REST}（2026年12月31日（木）まで）。`]
    ] as const) {
      expect(staleText(AT, today, later), today).toBe(text);
      expect(staleNote(AT, today, later), 'AIのサーバーも同じ文').toBe(text);
    }
    expect([laterText(later, '2026-12-31'), laterText(null, '2026-12-31'), laterText({ ...later, at: '' }, '2026-12-31')]).toEqual([`${REST}（12月31日（木）まで）。`, '', '']);
    // 日の読めないものは、無いものとして
    for (const say of [staleText, staleNote]) expect(say(AT, '2026-12-31', { ...later, at: 'いつか' })).toBe(say(AT, '2026-12-31'));
  });

  it('短い形（電話の幅の「動きの一覧」）：いつまでの情報かと、そのあとの分が、おもな動きだけか、入っていないか。言うのは、長い形と同じとき', () => {
    const later = { at: '2026-12-31T03:30:00.000Z', what: '法律・法案の動き' };
    expect(staleShortText(AT, '2026-12-31', later)).toBe('12月17日（木）までの情報です。そのあとの分は、おもな動きだけです。');
    expect(staleShortText(AT, '2027-01-15', later)).toBe('2026年12月17日（木）までの情報です。そのあとの分は、おもな動きだけです。');
    expect(staleShortText(AT, '2026-12-31')).toBe('12月17日（木）までの情報です。そのあとの分は、入っていません。');
    expect(staleShortText(AT, '2026-12-31', { ...later, at: 'いつか' })).toBe('12月17日（木）までの情報です。そのあとの分は、入っていません。');
    for (const [iso, today, text] of CASES) expect(staleShortText(iso, today) === null, `${iso} を ${today}`).toBe(text === null);
  });

  it('法律と法案の記録：動きと同じ日に集めたものなら、同じ文。別の日に読んだものなら、その日から数えて、法律と法案のことだけを言う', () => {
    const bills = '2026-12-31T03:30:00.000Z';
    for (const today of ['2026-12-24', '2026-12-25', '2027-02-15']) expect(staleBillText(AT, AT, today), today).toBe(staleText(AT, today));
    expect(staleBillText(bills, AT, '2027-01-07')).toBeNull();
    expect(staleBillText(bills, AT, '2027-01-08')).toBe('法律と法案の記録は、2026年12月31日（木）までのものです（8日前）。そのあとの動きは、入っていません。');
    expect(staleBillText('', AT, '2027-01-08')).toBeNull();
  });

  it('受付中の補助金の数と、案件の段階に添える文も、同じ日から', () => {
    expect(staleGrantsText(AT, '2026-12-24')).toBeNull();
    expect(staleGrantsText(AT, '2026-12-25')).toBe('12月17日（木）までに集めた分です。そのあとに始まった補助金は、入っていません。');
    // 政策の動きの節に添える文も、同じ形（入っていないものの名前だけがちがう）
    expect(staleSetText(AT, '2026-12-24', 'の発表')).toBeNull();
    expect(staleSetText(AT, '2027-01-05', 'の発表')).toBe('2026年12月17日（木）までに集めた分です。そのあとの発表は、入っていません。');
    expect(staleRecordText(AT, '2026-12-24')).toBeNull();
    expect(staleRecordText(AT, '2027-04-01')).toBe('2026年12月17日（木）までの記録です。');
  });

  it('議案の説明の「いま」は、集めた日のことに。ほかの文は、そのまま', () => {
    const now = '参議院議員提出の法案です。12月9日に提出されました。いまは参議院で審議中です。';
    const over = '参議院議員提出の法案です。11月11日に提出、12月14日に参議院で否決されました。いまの状況は「参議院議了」です。';
    expect(asRecorded(now, AT, '2026-12-24')).toBe(now);
    // 国会だけのことば（「参議院議了」）は、新しいときも、ふだんのことばに（shared/dietWords.ts）
    expect(asRecorded(over, AT, '2026-12-24')).toBe('参議院議員提出の法案です。11月11日に提出、12月14日に参議院で否決されました。いまの状況は「成立せず」です。');
    expect(asRecorded(now, AT, '2026-12-25')).toBe('参議院議員提出の法案です。12月9日に提出されました。12月17日（木）の時点では、参議院で審議中です。');
    expect(asRecorded(over, AT, '2027-01-05')).toBe('参議院議員提出の法案です。11月11日に提出、12月14日に参議院で否決されました。2026年12月17日（木）の時点の状況は「成立せず」です。');
    for (const t of ['いまは、4つに1つの学校で使っています。', '「いまは審議中」という見出し', '']) expect(asRecorded(t, AT, '2027-01-05')).toBe(t);
  });

  it('いまのデータの動きと案件の要約には、古くなってから「いま」と言う文が残らない', () => {
    const later = addDays(jstDayOf(data.updates.generatedAt)!, 8);
    const says = [...data.updates.items.map(u => u.summary), ...data.matters.items.map(m => m.summary ?? '')].filter(t => /いま(?:は|の)/.test(t));
    expect(says.length).toBeGreaterThan(0);
    expect(says.map(t => asRecorded(t, data.updates.generatedAt, later)).filter(t => /いま(?:は|の)/.test(t))).toEqual([]);
  });
});
