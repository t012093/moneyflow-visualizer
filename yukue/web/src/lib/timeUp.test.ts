import { describe, expect, it } from 'vitest';
import { buildModel } from '../data/model.ts';
import { appData, jgrant, program, update } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import { applyAnswer, applySupport, cutInBand } from './applyPage.ts';
import { newAppRecord } from './apply.ts';
import { callProgram, grantProgram } from './callProgram.ts';
import { programDue } from './due.ts';
import { byActDay, cutoffOf, dueOf, groupAll, isCutPast, isOpenNow, isOver, isTimeUp, statusLine, statusWord, withDeadline } from './find.ts';
import { grantWhen } from './grantRow.ts';
import { homeAgenda } from './home.ts';
import { homePrograms } from './homePrograms.ts';
import { jgrantPhase } from './jgrants.ts';
import { nextDayLine } from './me.ts';
import { isOpen, programState } from './money/links.ts';
import { prepOf, progAct } from './prep.ts';
import { cleanProfile } from './profile.ts';
import { deadlineMoment, nextDeadlineMoment, sameTimeUp, stampTimeUp } from './timeUp.ts';
import { rowDue as hitDue } from './search/view.ts';
import { rowDue } from './updateRow.ts';
import { callState, deadlineAhead } from './updates.ts';
import { deadlinePhrase, deadlineTile, emptyWatch, hitsOf, programKey, readCond, summarizeWatch, updateKey } from './watch.ts';
import { tileDue } from './watchRow.ts';

/** 締切の日と、その次の日 */
const DAY = '2026-12-25';
const NEXT = '2026-12-26';
const jst = (ymd: string, hm: string): number => Date.parse(`${ymd}T${hm}:00+09:00`);

const open = (over: Partial<Program> = {}): Program =>
  program({ id: 'a', name: '試しの補助金', status: 'open', deadline: DAY, statusText: '受付中 ・ 2026年12月25日 15時まで', apply: { where: '申請先', whereNote: '', url: 'https://example.go.jp/a', needs: [], draft: null }, ...over });
/** その時刻の印を付けた制度 */
const at = (p: Program, ymd: string, hm: string): Program => stampTimeUp([p], jst(ymd, hm))[0]!;

describe('締切の時刻（deadlineMoment）', () => {
  it('受付の文の時刻を、日本時間で読む（15時・15時30分・24時）', () => {
    expect(deadlineMoment(open())).toBe(jst(DAY, '15:00'));
    expect(deadlineMoment(open({ statusText: '受付中 ・ 2026年12月25日 15時30分まで' }))).toBe(jst(DAY, '15:30'));
    expect(deadlineMoment(open({ statusText: '受付中 ・ 2026年12月25日 24時まで' }))).toBe(jst(NEXT, '00:00'));
  });

  it('時刻の書かれていない締切・締切の無い制度・読めない日付・受付が終わった制度は null（日付だけで見る）', () => {
    expect(deadlineMoment(open({ statusText: '受付中 ・ 2026年12月25日まで' }))).toBeNull();
    expect(deadlineMoment(open({ deadline: undefined }))).toBeNull();
    expect(deadlineMoment(open({ deadline: '12月中' }))).toBeNull();
    expect(deadlineMoment(open({ status: 'closed' }))).toBeNull();
  });
});

describe('印を付ける（stampTimeUp）', () => {
  const list = [open(), open({ id: 'b', statusText: '受付中 ・ 2026年12月25日 17時まで' }), open({ id: 'c', statusText: '通年', status: 'always', deadline: undefined })];

  it('時刻まで（15時ちょうどから過ぎたもの）は、渡した一覧のまま。過ぎたものだけに付け、ほかの制度は同じもののまま', () => {
    expect(stampTimeUp(list, jst(DAY, '15:00') - 1)).toBe(list);
    const up = stampTimeUp(list, jst(DAY, '15:00'));
    expect(up.map(p => p.timeUp)).toEqual([true, undefined, undefined]);
    expect(up[1]).toBe(list[1]);
    expect(up[2]).toBe(list[2]);
    // もとの一覧（データ）には、書き足さない
    expect(list[0]!.timeUp).toBeUndefined();
    expect(stampTimeUp(list, jst(DAY, '17:00')).map(p => p.timeUp)).toEqual([true, true, undefined]);
  });

  it('次にかわる時刻は、まだ来ていない、いちばん近い締切の時刻。もう無ければ null', () => {
    expect(nextDeadlineMoment(list, jst('2026-12-01', '09:00'))).toBe(jst(DAY, '15:00'));
    expect(nextDeadlineMoment(list, jst(DAY, '15:00'))).toBe(jst(DAY, '17:00'));
    expect(nextDeadlineMoment(list, jst(DAY, '17:00'))).toBeNull();
    expect(nextDeadlineMoment([], 0)).toBeNull();
  });

  it('model を作るときに付ける。時刻を渡さなければ付けない。あとから届いたファイルで作り直しても、印が同じなら同じ一覧のまま', () => {
    const data = appData({ programs: list });
    expect(buildModel(data).programs).toBe(data.programs);
    const before = buildModel(data, undefined, jst(DAY, '14:00'));
    expect(before.programs).toBe(data.programs);
    const after = buildModel(data, before, jst(DAY, '15:10'));
    expect(after.programs.map(p => p.timeUp)).toEqual([true, undefined, undefined]);
    expect(sameTimeUp(before.programs, after.programs)).toBe(false);
    // ウォッチの索引の制度も、同じもの
    expect(after.watchIndex.byKey.get(programKey('a'))?.prog).toBe(after.programs[0]);
    expect(buildModel({ ...data }, after, jst(DAY, '15:20')).programs).toBe(after.programs);
    expect(buildModel({ ...data }, after, jst(DAY, '17:20')).programs.map(p => p.timeUp)).toEqual([true, true, undefined]);
  });
});

describe('時刻を過ぎたら、その日のうちから、締切の次の日と同じに扱う', () => {
  const pf = cleanProfile(null);
  const rec = newAppRecord();
  const cases: [string, Program][] = [
    ['ふつうの制度', open()],
    ['先に済ませる手順の期限が、締切と同じ日', open({ cutoffs: [{ what: '様式4の発行依頼', date: DAY }] })],
    ['手順の期限を過ぎている', open({ cutoffs: [{ what: '様式4の発行依頼', date: '2026-12-10' }] })],
    ['受付の前のことば', open({ status: 'soon' })]
  ];

  it.each(cases)('%s：受付の状態・いつまで・並び・ボタン・申請の準備', (_, p) => {
    const up = at(p, DAY, '15:00');
    const said = (x: Program, today: string) => ({
      due: dueOf(x, today),
      over: [isOver(x, today), isOpenNow(x, today), isCutPast(x, today), isOpen(x, today)],
      cut: [cutoffOf(x, today), cutInBand(x, today)],
      words: [statusWord(x, today), statusLine(x, today), programState(x, today), programDue(x, today)],
      group: Object.entries(groupAll([x], 'all', today)).filter(([, l]) => l.length).map(([k]) => k),
      act: [progAct(x, undefined, today), prepOf(x, pf, undefined, today).next],
      apply: [applyAnswer(x, undefined, today), applySupport(x, undefined, today)],
      next: nextDayLine([{ p: x, rec }] as Parameters<typeof nextDayLine>[0], today),
      home: homePrograms([{ ...x, home: { g: 'biz', o: 1 } }], today).length
    });
    expect(said(up, DAY)).toEqual(said(p, NEXT));
    // 時刻の前は、きょうが締切
    expect(dueOf(at(p, DAY, '14:59'), DAY)).toEqual({ date: DAY, left: 0, past: false });
  });

  it('並べ方：時刻を過ぎたものは、まだのもののあと', () => {
    const list = [at(open(), DAY, '15:00'), open({ id: 'b', deadline: '2027-01-07', statusText: '受付中 ・ 2027年1月7日 17時まで' })];
    expect(byActDay(list, DAY, x => x).map(p => p.id)).toEqual(['b', 'a']);
  });

  it('印は、締切の日だけで見る。ほかの控えの日で読むときは、同じ日のときだけ引き継ぐ', () => {
    const up = at(open(), DAY, '16:00');
    expect(isTimeUp(up, DAY)).toBe(true);
    expect(isTimeUp(up, '2026-12-24')).toBe(false);
    expect(isTimeUp(withDeadline(up, DAY), DAY)).toBe(true);
    expect(isTimeUp(withDeadline(up, NEXT), NEXT)).toBe(false);
    expect(dueOf(withDeadline(up, NEXT), DAY)).toEqual({ date: NEXT, left: 1, past: false });
  });
});

describe('ウォッチ・ホーム・政策の動きも、同じ時刻から', () => {
  const page = 'https://example.go.jp/koubo';
  const p = open({ kind: '補助金', link: { name: '公募', url: page } });
  const call = update({ id: 'u1', type: 'grant', title: '試しの公募', date: '2026-12-01', deadline: DAY, stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, links: [{ name: '公募', url: page }] });
  const other = update({ id: 'u2', type: 'system', title: '試しの意見募集', date: '2026-12-01', deadline: DAY, stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, links: [{ name: '公募', url: page }] });
  const data = appData({ programs: [p], updates: { generatedAt: '', items: [call, other] } });
  const before = buildModel(data, undefined, jst(DAY, '14:59'));
  const after = buildModel(data, undefined, jst(DAY, '15:00'));
  const key = programKey('a');
  const kept = { key, title: '試しの補助金', date: DAY };

  it('ウォッチの締切：「きょう」から「締切を過ぎました」へ。並びは受付中のあと、近づいた知らせからも外れる', () => {
    const a = deadlineTile(before.watchIndex, kept, DAY), b = deadlineTile(after.watchIndex, kept, DAY);
    expect(a.left).toBe(0);
    expect(tileDue(a, DAY)).toMatchObject({ word: 'きょう', over: false });
    expect(b.left).toBe(-1);
    expect(tileDue(b, DAY)).toEqual({ word: '締切を過ぎました', date: '12月25日（金）', rest: '15時まで', soon: false, over: true });
    expect(deadlinePhrase(b, DAY)).toBe('12月25日（金）15時まで（締切を過ぎました）');
    const watch = { ...emptyWatch(new Date(jst('2026-12-01', '09:00'))), deadlines: [kept] };
    const sum = (m: typeof before) => summarizeWatch(watch, m.watchIndex, { matterOf: m.matterOf, themeName: m.themeName }, DAY);
    expect(sum(before).changes.map(c => c.text)).toEqual(['きょうが締切です']);
    expect(sum(after).changes).toEqual([]);
    expect(sum(before).upcoming.map(r => r.text)).toEqual(['試しの補助金の締切']);
    expect(sum(after).upcoming).toEqual([]);
  });

  it('待ち受けに「いま合うもの」からも外れる（制度も、同じ公募のページの動きも。意見募集は残る）', () => {
    const hits = (m: typeof before, q: string) => hitsOf(readCond(q), m.watchIndex, DAY, m.themeName).map(h => h.c.id).sort();
    expect(hits(before, '試しの補助金')).toEqual(['a', 'u1']);
    expect(hits(after, '試しの補助金')).toEqual([]);
    expect(hits(after, '試しの意見募集')).toEqual(['u2']);
  });

  it('同じ公募のページの動きの締切をウォッチしている行も、時刻まで言い、その時刻に終わる', () => {
    const up = { key: updateKey('u1'), title: '試しの公募', date: DAY };
    expect(tileDue(deadlineTile(before.watchIndex, up, DAY), DAY)).toMatchObject({ word: 'きょう', rest: '15時まで' });
    expect(tileDue(deadlineTile(after.watchIndex, up, DAY), DAY)).toMatchObject({ word: '締切を過ぎました', rest: '15時まで', over: true });
    // 意見募集の締切は、日付だけで見る
    const op = { key: updateKey('u2'), title: '試しの意見募集', date: DAY };
    expect(tileDue(deadlineTile(after.watchIndex, op, DAY), DAY)).toMatchObject({ word: 'きょう', rest: 'まで' });
  });

  it('同じ公募の動き：公募は終了と言い、締切をウォッチするボタンも出さない。意見募集は、制度の受付ではないので、日付だけで見る', () => {
    expect(callProgram(call, after)?.id).toBe('a');
    expect(callState(call, DAY, callProgram(call, before))).toMatchObject({ phase: 'open', left: 0 });
    expect(callState(call, DAY, callProgram(call, after))).toMatchObject({ phase: 'closed', left: -1, line: '12月25日（金）15時で締め切られました', short: '公募は12月25日（金）15時で終了', sentence: '公募は12月25日（金）15時で締め切られました。' });
    expect(deadlineAhead(call, DAY, callProgram(call, before))).toBe(true);
    expect(deadlineAhead(call, DAY, callProgram(call, after))).toBe(false);
    expect(callState(other, DAY, callProgram(other, after))).toMatchObject({ phase: 'open', left: 0 });
    expect(deadlineAhead(other, DAY, callProgram(other, after))).toBe(true);
  });

  it('時刻までの間は、どの画面・答えのことばにも、日付のすぐあとに時刻がある。意見募集と、回のちがう制度の時刻は言わない', () => {
    const p1 = callProgram(call, before);
    expect(callState(call, DAY, p1)).toMatchObject({ time: '15時', line: '締切 12月25日（金）15時・きょうまで', note: '公募中・きょう15時まで', short: '公募中・きょう15時まで', sentence: '公募は、きょう12月25日（金）15時までです。' });
    expect(callState(call, '2026-12-20', p1)).toMatchObject({ line: '締切 12月25日（金）15時・あと5日', note: '公募中・12月25日（金）15時まで', sentence: '公募は12月25日（金）15時まで（あと5日）です。' });
    expect(callState(other, DAY, callProgram(other, before))).toMatchObject({ time: '', note: '意見募集中・きょうまで' });
    // 制度の締切が、ほかの回のもの
    expect(callState(call, '2026-12-20', { ...before.programs[0]!, deadline: '2027-01-29' })).toMatchObject({ time: '', note: '公募中・12月25日（金）まで' });
    // 行の左
    expect(rowDue(callState(call, DAY, p1), null, DAY)).toMatchObject({ time: '15時', due: { word: 'きょう', rest: '15時まで' } });
    const hit = { call: { stage: call.stage!, deadline: DAY, prog: p1! } };
    expect(hitDue(hit, DAY)).toMatchObject({ word: 'きょう', date: '12月25日（金）', rest: '15時まで' });
    expect(grantWhen(jgrant({ id: 'g1', end: DAY }), DAY, before.programs[0])).toMatchObject({ word: 'きょう', rest: '15時まで' });
    expect(programState(before.programs[0]!, '2026-12-20')).toEqual({ text: '締切 12月25日（金）15時・あと5日', soon: true });
  });

  it('ホームの締切と予定：制度の行も、同じ公募の動きの行も消える。意見募集は残る', () => {
    const rows = (m: typeof before) =>
      homeAgenda({ calendar: [], matters: [], programs: m.programs, updates: m.updates, index: m.watchIndex, hasUpdate: () => true }, DAY, { max: 10, maxAuto: 10 }).rows.map(r => r.key);
    expect(rows(before)).toEqual(expect.arrayContaining([key, updateKey('u2')]));
    expect(rows(after)).toEqual([updateKey('u2')]);
  });

  it('ホームの締切と予定：人が書いた予定のうち、その公募の締切の行も、同じ時刻に消える。同じ日のほかの予定は、その日の終わりまで。行には時刻も添える', () => {
    const calendar = [
      { date: DAY, when: '12月25日', title: '試しの公募の締切', note: '15時まで', updateId: 'u1' },
      { date: DAY, when: '12月25日', title: '試しの会議', note: '' }
    ];
    const rows = (m: typeof before, cal: typeof calendar) => homeAgenda({ calendar: cal, matters: [], programs: m.programs, updates: m.updates, index: m.watchIndex, hasUpdate: () => true }, DAY, { max: 10, maxAuto: 10 }).rows;
    expect(rows(before, calendar).filter(r => r.kind === 'calendar').map(r => r.title)).toEqual(['試しの公募の締切', '試しの会議']);
    expect(rows(after, calendar).filter(r => r.kind === 'calendar').map(r => r.title)).toEqual(['試しの会議']);
    expect(rows(before, []).map(r => [r.key, r.time, r.when])).toEqual([
      [key, '15時', '締切 12月25日（金）15時'],
      [updateKey('u1'), '15時', '締切 12月25日（金）15時'],
      [updateKey('u2'), undefined, '締切 12月25日（金）']
    ]);
  });

  it('同じ補助金のJグランツの行は「受付終了」', () => {
    const g = jgrant({ id: 'g1', end: DAY });
    expect(jgrantPhase(g, DAY, after.programs[0])).toBe('closed');
    expect(grantWhen(g, DAY, after.programs[0])).toMatchObject({ word: '受付終了', over: true });
    expect(jgrantPhase(g, DAY, before.programs[0])).toBe('open');
    expect(grantProgram(g, after)).toBeNull();
  });
});
