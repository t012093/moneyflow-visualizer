import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import { dueLine, dueView, firstDay, grantDue, programDue, rowAmt, rowWho, shortName, watchedDue } from './due.ts';

const TODAY = '2026-12-23';

describe('いつまで（dueView）', () => {
  it('2日から先は数、きょうとあしたはことば。日付は曜日つきで、時刻は日付のすぐあと', () => {
    expect(dueView('2026-12-25', TODAY, '15時')).toEqual({ n: 2, date: '12月25日（金）', rest: '15時まで', soon: true, line: 2 / 30, over: false });
    expect(dueView('2026-12-24', TODAY)).toMatchObject({ word: 'あした', date: '12月24日（木）', rest: 'まで', soon: true, over: false });
    expect(dueView(TODAY, TODAY, '17時')).toMatchObject({ word: 'きょう', date: '12月23日（水）', rest: '17時まで', soon: true, over: false });
    expect(dueView('2026-12-24', TODAY)?.n).toBeUndefined();
    expect(dueView(TODAY, TODAY)?.n).toBeUndefined();
  });

  it('年がちがえば、日付に年を書く（docs/dates.md）', () => {
    expect(dueView('2027-01-07', TODAY, '17時')).toMatchObject({ n: 15, date: '2027年1月7日（木）', rest: '17時まで' });
  });

  it('もうすぐ（朱）は14日まで。15日からは、ふつうの色', () => {
    expect(dueView('2027-01-06', TODAY)?.soon).toBe(true);
    expect(dueView('2027-01-07', TODAY)?.soon).toBe(false);
  });

  it('線は30日で右はしまで。それより先も、右はしより長くしない。きょうでも、見えるだけの長さは残す', () => {
    expect(dueLine(15)).toBe(0.5);
    expect(dueLine(30)).toBe(1);
    expect(dueLine(200)).toBe(1);
    expect(dueLine(0)).toBe(0.015);
  });

  it('99日までは数、100日からは日付そのもの（「あと35,526日」とは言わない）', () => {
    expect(dueView('2027-04-01', TODAY)).toMatchObject({ n: 99, date: '2027年4月1日（木）' });
    expect(dueView('2027-04-02', TODAY, '17時')).toEqual({ day: '2027年4月2日（金）', rest: '17時まで', soon: false, line: 1, over: false });
    const later = dueView('2032-12-31', TODAY)!;
    expect(later).toEqual({ day: '2032年12月31日（金）', rest: 'まで', soon: false, line: 1, over: false });
  });

  it('締切を過ぎたら、過ぎたと言う。日数も線も出さない。読めない日付は null', () => {
    expect(dueView('2026-12-15', TODAY, '17時')).toEqual({ word: '締切を過ぎました', date: '12月15日（火）', rest: '17時まで', soon: false, over: true });
    for (const d of [null, undefined, '', '12月中']) expect(dueView(d, TODAY)).toBeNull();
  });
});

describe('制度のいつまで（programDue）', () => {
  it('締切があれば、締切と時刻', () => {
    const p = program({ id: 'a', status: 'open', deadline: '2026-12-25', statusText: '受付中 ・ 2026年12月25日 15時まで' });
    expect(programDue(p, TODAY)).toMatchObject({ n: 2, date: '12月25日（金）', rest: '15時まで', soon: true });
    expect(programDue(p, '2026-12-26')).toMatchObject({ word: '締切を過ぎました', over: true });
  });

  it('受付が終わったものは「受付終了」。終わった日は、受付の文にあるときだけ', () => {
    expect(programDue(program({ id: 'a', status: 'closed', statusText: '第20回の受付は2026年12月15日 17時に終わりました（次の回は未発表）' }), TODAY)).toEqual({ word: '受付終了', date: '12月15日（火）', soon: false, over: true });
    expect(programDue(program({ id: 'a', status: 'closed', statusText: '2026年度の受付は終わりました' }), TODAY)).toEqual({ word: '受付終了', soon: false, over: true });
    // 先の日付（次の回など）は、終わった日と取りちがえない
    expect(programDue(program({ id: 'a', status: 'closed', statusText: '受付は終わりました。次の回は2027年4月1日からです' }), TODAY).date).toBeUndefined();
  });

  it('締切の無い制度は、データの短いことば。無ければ、受付の状態と、受付の文のかっこの中', () => {
    const text = '通年（生まれた日・転入した日の翌日から15日以内に申請）';
    expect(programDue(program({ id: 'a', status: 'always', statusText: text, short: { when: '通年', whenText: '生まれて15日以内' } }), TODAY)).toEqual({ word: '通年', rest: '生まれて15日以内', soon: false, over: false });
    // 長いかっこの中は、行に出さない（「くわしく」に元の文がある）
    expect(programDue(program({ id: 'a', status: 'always', statusText: text }), TODAY)).toEqual({ word: '通年', soon: false, over: false });
    expect(programDue(program({ id: 'a', status: 'always', statusText: '通年（審査あり）' }), TODAY)).toEqual({ word: '通年', rest: '審査あり', soon: false, over: false });
    expect(programDue(program({ id: 'a', status: 'soon', statusText: '日程は未発表' }), TODAY)).toEqual({ word: 'これから', soon: false, over: false });
  });
});

describe('行に出す短い言い方', () => {
  it('補助金の締切は、日付だけ。締切の無いものは null', () => {
    expect(grantDue({ end: '2026-12-28' }, TODAY)).toMatchObject({ n: 5, date: '12月28日（月）', rest: 'まで' });
    expect(grantDue({ end: null }, TODAY)).toBeNull();
  });

  it('補助金の、きょうから10年より先の仮の締切は「締切の定めなし」と、Jグランツの記載の日付。日数も線も出さない', () => {
    expect(grantDue({ end: '2124-03-31' }, TODAY)).toEqual({ word: '締切の定めなし', rest: 'Jグランツの記載は2124年3月31日（金）', soon: false, over: false });
    // ちょうど10年の日までは、ふつうの締切
    expect(grantDue({ end: '2036-12-23' }, TODAY)).toMatchObject({ day: '2036年12月23日（火）', rest: 'まで', line: 1 });
    expect(grantDue({ end: '2036-12-24' }, TODAY)?.word).toBe('締切の定めなし');
  });

  it('短い言い方があればそれ、無ければ元の文', () => {
    const p = program({ id: 'a', name: '高等学校等就学支援金', amt: '公立 年11万8,800円・私立 年45万7,200円まで', who: '高校などに通う日本人などの生徒' });
    expect([shortName(p), rowAmt(p), rowWho(p)]).toEqual([p.name, p.amt, p.who]);
    const q = { ...p, short: { name: '高校の就学支援金', amt: '年45万7,200円まで' } };
    expect([shortName(q), rowAmt(q), rowWho(q)]).toEqual(['高校の就学支援金', '年45万7,200円まで', p.who]);
  });

  it('文の中のはじめの日付。年の無い日付と、実在しない日付は読まない', () => {
    expect(firstDay('2026年度の受付は2026年11月30日までに終わりました')).toBe('2026-11-30');
    expect(firstDay('２０２６年１２月５日に終了')).toBe('2026-12-05');
    for (const t of ['12月15日に終わりました', '2026年2月30日', '']) expect(firstDay(t), t).toBeNull();
  });
});

describe('ウォッチ中の締切の行のことば（ホームとお金の流れの池で同じ）', () => {
  const day = '2026-12-25';
  const tile = (o: Partial<Parameters<typeof watchedDue>[0]> = {}): Parameters<typeof watchedDue>[0] => ({ date: '2027-01-07', left: 13, end: '2027-01-07', time: '17時', step: null, stepPast: null, ...o });
  const past = { what: '事業支援計画書の発行依頼', date: '2026-12-18' };
  const step = { what: '事業支援計画書の発行依頼', date: '2026-12-30', left: 5 };

  it('手順の期限が無ければ、残りの日数と、時刻までの締切', () => {
    expect(watchedDue(tile(), day)).toEqual({ n: 13, word: '', soon: true, steps: [], until: '2027年1月7日（木）17時まで' });
    expect(watchedDue(tile({ date: day, end: day, left: 0 }), day)).toMatchObject({ word: 'きょう', soon: true, until: '12月25日（金）17時まで' });
    expect(watchedDue(tile({ date: day, end: day, left: 0 }), day).n).toBeUndefined();
    expect(watchedDue(tile({ date: '2027-01-09', end: '2027-01-09', left: 15 }), day).soon).toBe(false);
    expect(watchedDue(tile({ date: '2027-06-01', end: '2027-06-01', left: 158, time: '' }), day)).toEqual({ word: '2027年6月1日（火）', soon: false, steps: [], until: '2027年6月1日（火）まで' });
  });

  it('締切を過ぎたら、過ぎたと言う。締切の日のうちに時刻を過ぎたとき（left は負、日付はきょう）も', () => {
    expect(watchedDue(tile({ date: day, end: day, left: -1, time: '15時' }), day)).toEqual({ word: '締切を過ぎました', soon: false, steps: [], until: '12月25日（金）15時まで' });
    expect(watchedDue(tile({ date: '2026-12-24', end: '2026-12-24', left: -1 }), day)).toMatchObject({ word: '締切を過ぎました', soon: false });
  });

  it('手順の期限を過ぎたら、残りの日数も「もうすぐ」も言わず、依頼済みの人だけ、と言う', () => {
    expect(watchedDue(tile({ stepPast: past }), day)).toEqual({ word: '依頼済みの人だけ', soon: false, steps: ['事業支援計画書の発行依頼は12月18日（金）で締め切られました。'], until: '2027年1月7日（木）17時まで' });
  });

  it('手順の期限がまだなら、数はその期限まで。そのあとの締切も言う', () => {
    expect(watchedDue(tile({ step, date: step.date, left: 5 }), day)).toEqual({ n: 5, word: '', soon: true, steps: ['事業支援計画書の発行依頼は12月30日（水）まで（あと5日）。'], until: '申請は2027年1月7日（木）17時まで' });
  });

  it('過ぎた期限と、まだの期限があれば、両方を言う', () => {
    const v = watchedDue(tile({ stepPast: { ...past, what: '申し込み' }, step, date: step.date, left: 5 }), day);
    expect(v).toMatchObject({ word: '依頼済みの人だけ', soon: false, until: '申請は2027年1月7日（木）17時まで' });
    expect(v.steps).toEqual(['申し込みは12月18日（金）で締め切られました。', '事業支援計画書の発行依頼は12月30日（水）まで（あと5日）。']);
  });
});
