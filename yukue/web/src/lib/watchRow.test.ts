import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import type { Candidate, ChangeKind, DeadlineTile, WatchSummary } from './watch.ts';
import { BAND_ANSWER, bandState, changesByKind, digestNews, firstPart, orderTiles, tileDue, tileText, type DigestShown } from './watchRow.ts';

const TODAY = '2026-12-24';
const none = { waiting: 0, failed: 0 };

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
  it('前に置いた、Jグランツの遠い仮の締切は「締切の定めなし」。日数も線も出さない', () => {
    expect(tileDue(tile({ date: '2124-03-31', end: '2124-03-31', left: 35526, time: '', far: true }), TODAY)).toEqual({ word: '締切の定めなし', rest: 'Jグランツの記載は2124年3月31日（金）', soon: false, over: false });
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
  it('新しい申請を受け付けていない窓口は、残りの日数を言わず、朱にも線にもしない。日付は、Jグランツの記載として', () => {
    const shut = tile({ shut: cand({ amount: '上限 500万円' }), date: '2026-12-28', end: '2026-12-28', left: 4 });
    const due = tileDue(shut, TODAY);
    expect(due).toEqual({ word: '新規の受付なし', rest: 'Jグランツの記載は12月28日（月）17時まで', soon: false, over: true });
    expect(tileDue({ ...shut, time: '' }, TODAY).rest).toBe('Jグランツの記載は12月28日（月）まで');
    // 地域と上限額は、Jグランツの記録のまま
    expect(tileText(shut)).toEqual({ name: '補助金A', who: '対象の地域：全国', amount: '上限 500万円', noAmount: '' });
    expect(orderTiles([shut, tile({ key: 'jg:b' })], TODAY).map(d => d.key)).toEqual(['jg:b', 'jg:a']);
    // 載っている日を過ぎたら、ほかの過ぎた締切と同じ
    expect(tileDue({ ...shut, left: -1 }, '2026-12-29')).toMatchObject({ word: '締切を過ぎました', over: true });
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

/** 締切の行（lib/watch.ts の summarizeWatch が作る形のうち、読み上げを決めるのに見るところ） */
const digestRow = (key: string, text: string, of = `「${key}」の締切`) => ({ key, text, of });
/** 読む人が置いたもの。中身は見ず、置いたものが変わった（別の配列になった）かだけを見る */
const placed = { matters: [], conds: [], deadlines: [] };
const shown = (rows: DigestShown['rows'], over: Partial<DigestShown> = {}): DigestShown => ({ rows, unsure: false, w: placed, ...over });

describe('「前回からの変化」に、読み上げることが起きたか（digestNews）', () => {
  it('日付が変わって、行がふえた', () => {
    expect(digestNews(shown([]), shown([digestRow('a', '締切が近づいています（あと14日）')]))).toBe(true);
  });

  it('数は同じでも、行の文が変わった（「あと1日」が「きょうが締切です」になった）', () => {
    expect(digestNews(shown([digestRow('a', '締切が近づいています（あと1日）')]), shown([digestRow('a', 'きょうが締切です')]))).toBe(true);
    // 2行目（どの締切・案件のことか）が変わったときも
    expect(digestNews(shown([digestRow('a', 'きょうが締切です', '前の題')]), shown([digestRow('a', 'きょうが締切です', '新しい題')]))).toBe(true);
  });

  it('数は同じでも、1つ消えて、別の1つがふえた（締切が過ぎ、ほかの締切が14日以内に入った）', () => {
    expect(digestNews(shown([digestRow('a', 'きょうが締切です')]), shown([digestRow('b', '締切が近づいています（あと14日）')]))).toBe(true);
  });

  it('行が減っただけ・並びが変わっただけ・何も変わらないときは、言わない', () => {
    const a = digestRow('a', 'きょうが締切です');
    const b = digestRow('b', '締切が近づいています（あと3日）');
    expect(digestNews(shown([a, b]), shown([b]))).toBe(false);
    expect(digestNews(shown([a]), shown([]))).toBe(false);
    expect(digestNews(shown([a, b]), shown([{ ...b }, { ...a }]))).toBe(false);
    expect(digestNews(shown([a]), shown([{ ...a }]))).toBe(false);
  });

  it('読む人が置いたものが変わったとき（足した・外した・もどした・ほかのタブで変えた）は、行が変わっても言わない', () => {
    const rows = [digestRow('a', 'きょうが締切です')];
    for (const key of ['matters', 'conds', 'deadlines'] as const) expect(digestNews(shown([]), shown(rows, { w: { ...placed, [key]: [] } }))).toBe(false);
  });

  it('要るファイルが届いて、言い切れるようになったら、変化が無くても言う。まだ言い切れないあいだは言わない', () => {
    expect(digestNews(shown([], { unsure: true }), shown([]))).toBe(true);
    expect(digestNews(shown([], { unsure: true }), shown([digestRow('a', 'きょうが締切です')]))).toBe(true);
    expect(digestNews(shown([], { unsure: true }), shown([digestRow('a', 'きょうが締切です')], { unsure: true }))).toBe(false);
    expect(digestNews(shown([]), shown([digestRow('a', 'きょうが締切です')], { unsure: true }))).toBe(false);
  });
});
