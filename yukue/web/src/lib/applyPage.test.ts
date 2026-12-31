import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import type { Program, ProgramApply } from '../types.ts';
import { newAppRecord, NO_DAY, type AppRecord } from './apply.ts';
import { applyAnswer, applyMenu, applySupport, cutInBand, limitText, lineOf, otherText, startedPrograms, rowTodo, todoOf } from './applyPage.ts';
import { checkKey, prepOf } from './prep.ts';
import { PF0 } from './profile.ts';

const TODAY = '2026-12-24';
const DRAFT: NonNullable<ProgramApply['draft']> = { q1: '1', q1ph: '', q2: '2', q2ph: '', parts: [{ id: 'gaiyo', name: '概要' }, { id: 'x', name: 'ほか' }] };
const need = (id: string, name = id) => ({ id, name, note: '' });
const applyOf = (over: Partial<ProgramApply> = {}): ProgramApply => ({ where: '窓口', whereNote: '', url: 'https://example.go.jp/', needs: [], draft: null, ...over }) as ProgramApply;
const rec = (over: Partial<AppRecord> = {}): AppRecord => ({ ...newAppRecord(), ...over });
const open = (deadline: string, over: Partial<Program> = {}): Program => program({ id: 'p', status: 'open', deadline, statusText: '受付中 ・ 17時まで', amt: '上限50万円', ...over });

describe('帯の答え', () => {
  it('締切まで：2〜99日は数、きょう・あしたはことば、100日からは日付', () => {
    expect(applyAnswer(open('2027-01-08'), undefined, TODAY)).toEqual({ left: 15 });
    expect(applyAnswer(open('2026-12-26'), undefined, TODAY)).toEqual({ left: 2 });
    expect(applyAnswer(open('2026-12-25'), undefined, TODAY)).toEqual({ text: '締切は、あしたです。' });
    expect(applyAnswer(open(TODAY), undefined, TODAY)).toEqual({ text: '締切は、きょうです。' });
    expect(applyAnswer(open('2029-09-19'), undefined, TODAY)).toEqual({ text: '締切は、2029年9月19日（水）です。' });
  });

  it('締切の無い制度は、受付がいつかを言う（締切が決まっていないとは言わない）', () => {
    const always = program({ id: 'a', statusText: '通年（修了の翌日から1か月以内に申請）' });
    expect(applyAnswer(always, undefined, TODAY)).toEqual({ text: '受付は、通年です。' });
    expect(applySupport(always, undefined, TODAY)).toEqual({ text: '修了の翌日から1か月以内に申請' });
    expect(applyAnswer({ ...always, short: { name: 'a', amt: '', who: '', when: '春と秋', whenText: '' } }, undefined, TODAY)).toEqual({ text: '受付は、春と秋です。' });
    expect(applyAnswer(program({ id: 's', status: 'soon', statusText: '日程は未発表' }), undefined, TODAY)).toEqual({ text: '受付は、これからです。' });
    expect(applyAnswer(program({ id: 'o', status: 'open', statusText: '受付中' }), undefined, TODAY)).toEqual({ text: 'いま、受付中です。' });
  });

  it('終わった回・提出した', () => {
    expect(applyAnswer(open('2026-12-01'), undefined, TODAY)).toEqual({ text: 'この回の受付は、終わりました。' });
    expect(applySupport(open('2026-12-01'), undefined, TODAY).text).toContain('12月1日（火）17時を過ぎました');
    const done = rec({ done: '2026-12-14' });
    expect(applyAnswer(open('2026-12-01'), done, TODAY)).toEqual({ text: '12月14日（月）に、提出しました。' });
    expect(applySupport(open('2026-12-01'), done, TODAY)).toEqual({ text: '結果は、申請先からの知らせを待ってください。' });
    // 締切の日のあとに記録した：日は記録していないので、日を言わない
    expect(applyAnswer(open('2026-12-01'), rec({ done: NO_DAY }), TODAY)).toEqual({ text: '提出しました。' });
  });

  it('下の1行：日付と金額。ずっと先なら、時刻だけ', () => {
    expect(applySupport(open('2027-01-08'), undefined, TODAY)).toEqual({ day: '2027年1月8日（金）17時まで', text: '上限50万円' });
    expect(applySupport(open('2029-09-19'), undefined, TODAY)).toEqual({ day: '17時まで', text: '上限50万円' });
    expect(applySupport(open('2029-09-19', { statusText: '受付中' }), undefined, TODAY)).toEqual({ text: '上限50万円' });
  });

  it('受付の文のうち、時期のほかに言っていること', () => {
    expect(limitText({ statusText: '通年' })).toBe('');
    expect(limitText({ statusText: '通年（審査あり）' })).toBe('審査あり');
    expect(limitText({ statusText: '在学中の申込みは毎年春（4〜6月）と秋（9〜11月）。締切は学校ごと' })).toBe('在学中の申込みは毎年春（4〜6月）と秋（9〜11月）。締切は学校ごと');
  });

  it('先の手順の期限は、もうすぐか過ぎたときだけ、帯でも言う', () => {
    const cut = (date: string) => open('2027-03-31', { cutoffs: [{ date, what: '発行依頼' }] });
    expect(cutInBand(open('2027-03-31'), TODAY)).toBe(false);
    expect(cutInBand(cut('2027-01-07'), TODAY)).toBe(true);
    expect(cutInBand(cut('2027-01-08'), TODAY)).toBe(false);
    expect(cutInBand(cut('2026-12-23'), TODAY)).toBe(true);
  });
});

describe('次にすること', () => {
  const p = program({ id: 'p', confirm: ['対象か'], apply: applyOf({ needs: [need('a', '納税証明書（その1）'), need('b', 'シート（該当する人だけ）')], draft: DRAFT }) });
  const todo = (r: AppRecord) => todoOf(prepOf(p, PF0, r, TODAY), !!r.draft.gaiyo);
  const checks = { [checkKey('対象か')]: true, a: true };

  it('対象の確認 → 書類 → 下書き → 書き足し → 提出', () => {
    expect(todo(rec())?.at).toBe('check');
    expect(todo(rec({ checks: { [checkKey('対象か')]: true } }))).toMatchObject({ at: 'need', text: '次の書類は、納税証明書です。', label: '次の項目へ' });
    expect(todo(rec({ checks }))?.at).toBe('draft');
    expect(todo(rec({ checks, draft: { gaiyo: '【要記入：a】と【要記入：b】', x: '済み' } }))).toMatchObject({ at: 'draft', text: '下書きに、書き足すところが2か所あります。' });
    // 空の欄は、まだ書くところ。「ぜんぶ終わりました」と言わない
    expect(todo(rec({ checks, draft: { gaiyo: '済み', x: ' ' } }))).toMatchObject({ at: 'draft', text: '下書きに、書き足すところが1か所あります。', label: '次の項目へ' });
    expect(todo(rec({ checks, draft: { gaiyo: '済み' } }))?.at).toBe('draft');
    expect(todo(rec({ checks, draft: { gaiyo: '済み', x: '済み' } }))).toMatchObject({ at: 'submit', text: 'あとは、あてはまる人だけのものを確かめて、提出します。', label: '提出へ進む' });
    expect(todo(rec({ checks: { ...checks, b: true }, draft: { gaiyo: '済み', x: '済み' } }))?.text).toBe('ぜんぶ終わりました。あとは、提出するだけです。');
  });

  it('確かめることも書類も無い制度で「ぜんぶ終わりました」と言わない。提出したら、次は無い', () => {
    const bare = program({ id: 'b', apply: applyOf() });
    expect(todoOf(prepOf(bare, PF0, undefined, TODAY), false)?.text).toBe('次は、提出です。');
    expect(todoOf(prepOf(bare, PF0, rec({ done: TODAY }), TODAY), false)).toBeNull();
  });
});

describe('マイページの行に添える、次にすること', () => {
  const p = program({ id: 'p', confirm: ['対象か'], apply: applyOf({ needs: [need('a', '納税証明書（その1）'), need('b', 'シート（該当する人だけ）')] }) });
  const row = (checks: Record<string, boolean>, over: Partial<AppRecord> = {}) => rowTodo(prepOf(p, PF0, rec({ checks, ...over }), TODAY), false);
  const c = checkKey('対象か');

  it('帯と同じ文。書類の名前は、行の数が言うので出さない。あてはまる人だけのものが残っていれば「ぜんぶ終わりました」と言わない', () => {
    expect(row({})).toBe('次は、対象になるかを確かめます。');
    expect(row({ [c]: true })).toBe('');
    expect(row({ [c]: true, a: true })).toBe('あとは、あてはまる人だけのものを確かめて、提出します。');
    expect(row({ [c]: true, a: true, b: true })).toBe('ぜんぶ終わりました。あとは、提出するだけです。');
    expect(row({ [c]: true, a: true, b: true }, { done: TODAY })).toBe('');
  });
});

describe('縦の線', () => {
  const items = (n: number, on: readonly number[], at: string) => Array.from({ length: n }, (_, i) => ({ key: `${at}${i}`, name: '', note: '', on: on.includes(i) }));
  it('色は、はじめから続けて済んだ所まで', () => {
    const l = lineOf({ checks: items(2, [0, 1], 'c'), needs: items(3, [0, 2], 'n') }, null);
    expect([...l.on]).toEqual(['c0', 'c1', 'n0']);
    expect([0, 1, 3].map(l.reached)).toEqual([true, true, false]);
  });
  it('項目の無い段階は、通りぬける。下書きが残っていれば、提出へは届かない', () => {
    expect([0, 1, 2, 3].map(lineOf({ checks: [], needs: [] }, false).reached)).toEqual([true, true, true, false]);
    expect([0, 3].map(lineOf({ checks: [], needs: [] }, null).reached)).toEqual([true, true]);
    expect([0, 1, 3].map(lineOf({ checks: items(1, [], 'c'), needs: items(1, [0], 'n') }, null).reached)).toEqual([true, false, false]);
  });
});

describe('出していない書類', () => {
  const p = program({ id: 'p', apply: applyOf({ needs: [need('a', '証明書（法人）'), need('b', '決算書（法人）'), need('c', '開業届（個人事業主）')] }) });
  const say = (pf: Partial<typeof PF0>) => otherText(prepOf(p, { ...PF0, ...pf }, undefined, TODAY), { ...PF0, ...pf });
  it('設定のことばで言う。形が分からないとき・任意団体では、分けない', () => {
    expect(say({ kind: 'biz', bform: 'sole' })).toBe('設定が「個人事業主」なので、法人だけの書類2つは出していません。');
    expect(say({ kind: 'biz', bform: 'sme' })).toBe('設定が「中小企業（法人）」なので、個人事業主だけの書類1つは出していません。');
    expect(say({ kind: 'npo', oform: 'npo' })).toBe('設定が「NPO法人」なので、個人事業主だけの書類1つは出していません。');
    expect(say({ kind: 'npo', oform: 'vol' })).toBe('');
    expect(say({ kind: 'biz' })).toBe('');
    expect(say({})).toBe('');
  });
});

describe('始めた申請のメニュー', () => {
  const ap = applyOf();
  const list = [
    program({ id: 'any1', apply: ap }),
    program({ id: 'over', apply: ap, status: 'closed' }),
    program({ id: 'far', apply: ap, status: 'open', deadline: '2027-09-01' }),
    program({ id: 'near', apply: ap, status: 'open', deadline: '2026-12-25' }),
    program({ id: 'sent', apply: ap, status: 'open', deadline: '2026-12-24' }),
    program({ id: 'any2', apply: ap }),
    program({ id: 'noprep' })
  ];
  const all = Object.fromEntries([...list.map(p => [p.id, rec(p.id === 'sent' ? { done: TODAY } : {})]), ['gone', rec()]]);
  const byId = (id: string) => list.find(p => p.id === id)!;

  it('締切の近い順。無くなった制度・準備のできない制度の記録は出さない', () => {
    expect(startedPrograms(list, all, TODAY).map(p => p.id)).toEqual(['near', 'far', 'any1', 'any2', 'over', 'sent']);
    expect(startedPrograms(list, {}, TODAY)).toEqual([]);
  });
  it('4件まで。いま開いている制度は、いつも入る。残りは数で', () => {
    const ids = (cur: string, apps = all) => {
      const m = applyMenu(list, apps, byId(cur), TODAY);
      return [m.items.map(p => p.id).join(' '), m.rest];
    };
    expect(ids('near')).toEqual(['near far any1 any2', 2]);
    expect(ids('sent')).toEqual(['near far any1 sent', 2]);
    // まだ記録の無い制度を開いたとき
    expect(ids('any1', { near: rec() })).toEqual(['any1 near', 0]);
    expect(ids('any1', {})).toEqual(['any1', 0]);
  });
});
