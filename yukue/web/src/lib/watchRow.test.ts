import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import { SHUT_TEXT, type Candidate, type ChangeKind, type DeadlineTile, type WatchSummary } from './watch.ts';
import { BAND_ANSWER, bandState as stateOf, changesByKind, firstPart, orderTiles, tileDue, tileText, unreadText } from './watchRow.ts';

const TODAY = '2026-12-24';
const none = { waiting: 0, failed: 0 };
const AT = '2026-12-16T19:30:13.035Z';
/** 前回よりあとに集めた情報があるとき（下の「新しい情報が無いとき」のほかは、どれもこれ） */
const NEWER = { seen: '2026-12-10T03:00:00.000Z', checkedAt: AT };
const bandState = (n: number, watching: boolean, unsure: typeof none, from = NEWER) => stateOf(n, watching, unsure, from);

describe('帯の答え', () => {
  it('動きがあれば、ファイルが届いていなくても数を言う', () => {
    expect(bandState(3, true, none)).toBe('moved');
    expect(bandState(3, true, { waiting: 1, failed: 1 })).toBe('moved');
  });
  it('動きが0件のとき、「動きはありません」と言うのは、要るファイルがどれも読めたときだけ', () => {
    expect(bandState(0, true, none)).toBe('calm');
    expect(bandState(0, true, { waiting: 1, failed: 0 })).toBe('waiting');
    expect(bandState(0, true, { waiting: 1, failed: 1 })).toBe('failed');
  });
  it('前回よりあとに集めた情報が無いとき（前・同じ時刻・分からない）は、「動きはありません」と言わない', () => {
    const on = (seen: string, checkedAt: string) => bandState(0, true, none, { seen, checkedAt });
    expect(on('2026-12-10T03:00:00.000Z', AT)).toBe('calm');
    expect(on('2026-12-18T01:00:00.000Z', AT)).toBe('unread');
    expect(on(AT, AT)).toBe('unread');
    expect(on('2026-12-10T03:00:00.000Z', '')).toBe('unread');
    // 時刻の書き方がちがっても、時刻でくらべる（日本時間の 12月17日 4:00 は、4:30 より前）
    expect(on('2026-12-17T04:00:00+09:00', AT)).toBe('calm');
    // 変わったと分かっているもの（締切が近づいた、など）と、ファイルを待っている・読めなかったことは、先に言う
    const old = { seen: '2026-12-18T01:00:00.000Z', checkedAt: AT };
    expect(bandState(2, true, none, old)).toBe('moved');
    expect(bandState(0, true, { waiting: 1, failed: 0 }, old)).toBe('waiting');
    expect(bandState(0, true, { waiting: 0, failed: 1 }, old)).toBe('failed');
    expect(bandState(0, false, none, old)).toBe('empty');
  });
  it('「新しい情報は、まだありません。」のつづき：いつ集めた情報までかと、このあと。日時が分からなければ、このあとのことだけ', () => {
    expect(BAND_ANSWER.unread).toBe('新しい情報は、まだありません。');
    expect(unreadText(AT, TODAY)).toBe('いちばん新しい情報は、12月17日（木）4:30に集めたものです。このあとに集めた情報に動きがあれば、ここに出します。');
    expect(unreadText('', TODAY)).toBe('このあとに集めた情報に動きがあれば、ここに出します。');
    expect(unreadText('', TODAY, 'ウォッチとホーム')).toBe('このあとに集めた情報に動きがあれば、ウォッチとホームに出します。');
  });
  it('何も置いていなければ、ファイルのことは言わない', () => {
    expect(bandState(0, false, { waiting: 1, failed: 0 })).toBe('empty');
    expect(BAND_ANSWER.empty).toBe('まだ、何もウォッチしていません。');
  });
  it('内訳は、あるものだけを言う', () => {
    const of = (...kinds: ChangeKind[]) => changesByKind(kinds.map(kind => ({ kind })));
    expect(of('matter', 'deadline', 'matter', 'cond')).toBe('案件 2件、待ち受け 1件、締切 1件です。');
    expect(of('deadline')).toBe('締切 1件です。');
    expect(of()).toBe('');
  });
  it('動きが無いときのボタンは、空でないはじめの節へ', () => {
    const sum = (d: number, m: number, c: number) => ({ deadlines: Array(d), matters: Array(m), conds: Array(c) }) as unknown as WatchSummary;
    expect(firstPart(sum(1, 1, 1))).toEqual({ id: 'w-dl', label: '締切を見る' });
    expect(firstPart(sum(0, 1, 1))).toEqual({ id: 'w-m', label: '案件を見る' });
    expect(firstPart(sum(0, 0, 1))).toEqual({ id: 'w-stand', label: '待ち受けを見る' });
    expect(firstPart(sum(0, 0, 0))).toBeNull();
  });
});

describe('締切の行', () => {
  const prog = (p: Partial<Program>): Program => program({ id: 'p1', status: 'open', deadline: '2027-01-20', ...p });
  const cand = (c: Partial<Candidate>): Candidate => ({ key: 'jg:a', src: 'jgrant', id: 'a', title: '補助金A', kind: '補助金・助成金', area: '全国', ...c }) as unknown as Candidate;
  const tile = (d: Partial<DeadlineTile>): DeadlineTile => ({ key: 'jg:a', title: '補助金A', date: '2027-01-07', end: '2027-01-07', left: 14, time: '17時', c: null, step: null, stepPast: null, ...d }) as unknown as DeadlineTile;

  it('締切まで：日数と日付、14日以内なら朱。線は30日で右はしまで', () => {
    expect(tileDue(tile({}), TODAY)).toMatchObject({ n: 14, soon: true, over: false });
    const far = tileDue(tile({ date: '2027-06-30', end: '2027-06-30', left: 188 }), TODAY);
    expect(far).toMatchObject({ day: '2027年6月30日（水）', soon: false });
    expect(far.line).toBe(1);
  });
  it('過ぎた締切は、朱にしない', () => {
    expect(tileDue(tile({ date: '2026-12-20', end: '2026-12-20', left: -4 }), TODAY)).toMatchObject({ over: true, soon: false });
  });
  it('手順の期限を過ぎて締切の前は、日数を言わずに「依頼済みの人だけ」と締切の日', () => {
    const p = prog({ cutoffs: [{ date: '2026-12-20', what: '書類の発行依頼' }] });
    const due = tileDue(tile({ c: cand({ src: 'program', prog: p }), date: '2027-01-20', end: '2027-01-20', left: 27, stepPast: { date: '2026-12-20', what: '書類の発行依頼' } }), TODAY);
    expect(due).toMatchObject({ word: '依頼済みの人だけ', soon: false, over: false });
    expect(due.n).toBeUndefined();
    expect(due.line).toBeUndefined();
  });
  it('締切の日より早く受付が終わった制度は、残りの日数を言わない', () => {
    const due = tileDue(tile({ c: cand({ src: 'program', prog: prog({ status: 'closed' }) }), left: 14 }), TODAY);
    expect(due.n).toBeUndefined();
    expect(due.soon).toBe(false);
  });
  it('新しく申し込めない窓口：日付も日数も言わず「受付終了」と、何の窓口か', () => {
    const d = tile({ date: '2028-03-31', end: '2028-03-31', left: -1, shut: { url: null } });
    expect(tileDue(d, TODAY)).toEqual({ word: '受付終了', soon: false, over: true });
    expect(tileText(d)).toEqual({ name: '補助金A', who: `${SHUT_TEXT}。`, amount: '', noAmount: '' });
  });
  it('並び：終わったもの（受付終了・過ぎた締切）は、まだ動けるもののあと', () => {
    const closed = tile({ key: 'prog:p1', c: cand({ src: 'program', prog: program({ id: 'p1', status: 'closed' }) }), date: '2026-12-30', end: '2026-12-30', left: 6 });
    const past = tile({ key: 'jg:past', date: '2026-12-20', end: '2026-12-20', left: -4 });
    expect(orderTiles([closed, tile({ key: 'jg:a' }), past], TODAY).map(d => d.key)).toEqual(['jg:a', 'prog:p1', 'jg:past']);
  });
  it('ことば：Jグランツは対象の地域と上限額（無ければ、そう言う）。動きは種類と府省。金額が分からないことは「記載なし」と言わない', () => {
    expect(tileText(tile({ c: cand({ amount: '上限 3,500万円' }) }))).toMatchObject({ who: '対象の地域：全国', amount: '上限 3,500万円', noAmount: '' });
    expect(tileText(tile({ c: cand({ amount: null }) }))).toMatchObject({ amount: '', noAmount: '上限額の記載なし' });
    expect(tileText(tile({ c: cand({ src: 'update', kind: '意見募集' }) }), '総務省')).toEqual({ name: '補助金A', who: '意見募集・総務省', amount: '', noAmount: '' });
    expect(tileText(tile({}))).toEqual({ name: '補助金A', who: '', amount: '', noAmount: '' });
  });
});
