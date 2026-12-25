import { describe, expect, it } from 'vitest';
import { buildModel } from '../data/model.ts';
import { appData, jgrant, program, update } from '../test/fixtures.ts';
import type { AppData } from '../data/load.ts';
import type { JGrant, Program } from '../types.ts';
import { applyAnswer, applySupport, cutInBand } from './applyPage.ts';
import { newAppRecord } from './apply.ts';
import { callProgram, grantProgram } from './callProgram.ts';
import { programDue } from './due.ts';
import { byActDay, cutoffOf, dueOf, groupAll, isCutPast, isOpenNow, isOver, isTimeUp, statusLine, statusWord, withDeadline } from './find.ts';
import { grantWhen } from './grantRow.ts';
import { homeAgenda } from './home.ts';
import { grantMeta } from './homeGrants.ts';
import { homePrograms } from './homePrograms.ts';
import { filterJGrants, grantClock, jgrantPhase, jgrantProcedures } from './jgrants.ts';
import { nextDayLine } from './me.ts';
import { isOpen, programState } from './money/links.ts';
import { prepOf, progAct } from './prep.ts';
import { cleanProfile } from './profile.ts';
import { deadlineMoment, nextMoment, sameStamps, sameTimeUp, stampData, stampTimeUp } from './timeUp.ts';
import { modelCorpora } from './search/corpora.ts';
import type { Corpus } from './search/types.ts';
import { rowDue as hitDue } from './search/view.ts';
import { rowDue } from './updateRow.ts';
import { callState, deadlineAhead, stageText } from './updates.ts';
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
  it('受付の文の時刻を、日本時間で読む（15時・15時30分・12時）。24時は、その日の終わりなので、日付だけで見る', () => {
    expect(deadlineMoment(open())).toBe(jst(DAY, '15:00'));
    expect(deadlineMoment(open({ statusText: '受付中 ・ 2026年12月25日 15時30分まで' }))).toBe(jst(DAY, '15:30'));
    expect(deadlineMoment(open({ statusText: '受付中 ・ 2026年12月25日 12時まで' }))).toBe(jst(DAY, '12:00'));
    expect(deadlineMoment(open({ statusText: '受付中 ・ 2026年12月25日 24時まで' }))).toBeNull();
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

  it('次にかわる時刻は、まだ来ていない、いちばん近い締切の時刻（制度・政策の動き・Jグランツの補助金の、どれでも）。もう無ければ null', () => {
    const data = appData({ programs: list });
    expect(nextMoment(data, jst('2026-12-01', '09:00'))).toBe(jst(DAY, '15:00'));
    expect(nextMoment(data, jst(DAY, '15:00'))).toBe(jst(DAY, '17:00'));
    expect(nextMoment(data, jst(DAY, '17:00'))).toBeNull();
    expect(nextMoment(appData({}), 0)).toBeNull();
    const more = appData({
      programs: list,
      updates: { generatedAt: '', items: [update({ id: 'u', deadline: DAY, deadlineTime: '09:55' }), update({ id: 'v', deadline: DAY })] },
      jgrants: { generatedAt: '', items: [jgrant({ id: 'g', end: DAY, endTime: '16:30' }), jgrant({ id: 'h', end: DAY })] }
    });
    expect([jst(DAY, '09:00'), jst(DAY, '09:55'), jst(DAY, '15:00'), jst(DAY, '16:30')].map(t => nextMoment(more, t))).toEqual([jst(DAY, '09:55'), jst(DAY, '15:00'), jst(DAY, '16:30'), jst(DAY, '17:00')]);
  });

  it('政策の動きと補助金にも、締切の時刻から付ける。時刻の無いもの・読めない時刻は付けない（その日の終わりまで）', () => {
    const raw = appData({
      updates: { generatedAt: 'x', items: [update({ id: 'u', deadline: DAY, deadlineTime: '09:55' }), update({ id: 'v', deadline: DAY }), update({ id: 'w', deadline: DAY, deadlineTime: '25:00' })] },
      jgrants: { generatedAt: 'y', items: [jgrant({ id: 'g', end: DAY, endTime: '12:00' }), jgrant({ id: 'h', end: DAY }), jgrant({ id: 'i', end: null, endTime: '12:00' })] }
    });
    const marks = (d: Pick<AppData, 'updates' | 'jgrants'>) => [d.updates.items.map(u => u.timeUp), d.jgrants.items.map(g => g.timeUp)];
    // 時刻の前は、渡したファイルのまま
    const early = stampData(raw, jst(DAY, '09:54'));
    expect([early.updates, early.jgrants, early.programs]).toEqual([raw.updates, raw.jgrants, raw.programs]);
    expect(early.updates).toBe(raw.updates);
    expect(early.jgrants).toBe(raw.jgrants);
    const ten = stampData(raw, jst(DAY, '10:00'));
    expect(marks(ten)).toEqual([[true, undefined, undefined], [undefined, undefined, undefined]]);
    expect(ten.updates.generatedAt).toBe('x');
    expect(ten.jgrants).toBe(raw.jgrants);
    expect(marks(stampData(raw, jst(NEXT, '08:00')))).toEqual([[true, undefined, undefined], [true, undefined, undefined]]);
    expect(marks(raw)).toEqual([[undefined, undefined, undefined], [undefined, undefined, undefined]]);
    expect(sameStamps(early, ten)).toBe(false);
    // もとのファイルも印も同じなら、前に印を付けたファイルのまま（描き直さない）
    const again = stampData({ ...raw }, jst(DAY, '11:00'), { raw, data: ten });
    expect(again.updates).toBe(ten.updates);
    expect(sameStamps(again, ten)).toBe(true);
    // ファイルが入れかわったら、前のものは使わない
    const fresh = { ...raw, updates: { generatedAt: 'z', items: raw.updates.items.slice(0, 1) } };
    expect(stampData(fresh, jst(DAY, '11:00'), { raw, data: ten }).updates).toEqual({ generatedAt: 'z', items: [{ ...raw.updates.items[0], timeUp: true }] });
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

  it('あとから届いた補助金の一覧で model を作り直しても、もとのデータのまま持ち、印は動き・補助金・制度の全部に付く', () => {
    const u = update({ id: 'u', type: 'grant', deadline: DAY, deadlineTime: '12:00' });
    const first = appData({ programs: list, updates: { generatedAt: '', items: [u] } });
    const a = buildModel(first, undefined, jst(DAY, '15:10'));
    const b = buildModel({ ...first, jgrants: { generatedAt: '', items: [jgrant({ id: 'g', end: DAY, endTime: '12:00' })] } }, a, jst(DAY, '15:11'));
    expect(b.data.jgrants.items.map(g => g.timeUp)).toEqual([true]);
    expect(b.raw.jgrants.items.map(g => g.timeUp)).toEqual([undefined]);
    expect(b.updates).toBe(a.updates);
    expect(b.programs).toBe(a.programs);
    expect(b.upById.get('u')).toBe(b.updates[0]);
    expect(b.updates[0]!.timeUp).toBe(true);
    expect(b.watchIndex.byKey.get('jg:g')?.timeUp).toBe(true);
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
    expect(callState(call, DAY, callProgram(call, after))).toMatchObject({ phase: 'closed', left: -1, line: '12月25日（金）で締め切られました' });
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
    expect(rowDue(callState(call, DAY, p1), call, DAY)).toMatchObject({ time: '15時', due: { word: 'きょう', rest: '15時まで' } });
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

describe('Jグランツの記録にある時刻（制度の無い公募）', () => {
  const page = 'https://www.jgrants-portal.go.jp/subsidy/a0WTEST00000000001';
  const g = jgrant({ id: 'a0WTEST00000000001', title: '試しの設備補助金', start: '2026-12-01', end: DAY, endTime: '09:00', url: page });
  const other = jgrant({ id: 'a0WTEST00000000002', title: '試しの設備補助金（時刻の無いもの）', start: '2026-12-01', end: DAY });
  const shut = jgrant({ id: 'a0WTEST00000000003', title: '試しの設備補助金の実績報告', start: '2026-12-01', end: DAY, endTime: '09:00', procedure: true });
  const call = update({ id: `jgrants:${g.id}`, type: 'grant', title: '「試しの設備補助金」の公募', date: '2026-12-01', deadline: DAY, deadlineTime: '09:00', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, links: [{ name: 'Jグランツ', url: page }], sourceId: 'jgrants' });
  const data = appData({ updates: { generatedAt: '', items: [call] }, jgrants: { generatedAt: '', items: [g, other, shut] } });
  const before = buildModel(data, undefined, jst(DAY, '08:59'));
  const after = buildModel(data, undefined, jst(DAY, '09:00'));
  const grant = (m: typeof before, id = g.id): JGrant => m.data.jgrants.items.find(x => x.id === id)!;
  const all = (c: Corpus) => c.docs.map((_, i) => c.hit(i));

  it('時刻まで：一覧・動き・ウォッチ・さがす・ホームの、どこでも、日付のすぐあとに時刻', () => {
    expect(grantClock(g)).toBe('9時');
    expect(grantWhen(grant(before), DAY)).toMatchObject({ word: 'きょう', date: '12月25日（金）', rest: '9時まで', over: false });
    expect(grantWhen(g, '2026-12-20')).toMatchObject({ n: 5, rest: '9時まで' });
    expect(callState(call, '2026-12-20')).toMatchObject({ time: '9時', line: '締切 12月25日（金）9時・あと5日', note: '公募中・12月25日（金）9時まで', sentence: '公募は12月25日（金）9時まで（あと5日）です。' });
    expect(rowDue(callState(call, DAY), call, DAY)).toMatchObject({ time: '9時', due: { word: 'きょう', rest: '9時まで' } });
    const kept = { key: `jg:${g.id}`, title: g.title, date: DAY };
    expect(tileDue(deadlineTile(before.watchIndex, kept, DAY), DAY)).toMatchObject({ word: 'きょう', rest: '9時まで' });
    expect(deadlinePhrase(deadlineTile(before.watchIndex, kept, '2026-12-20'), '2026-12-20')).toBe('12月25日（金）9時まで（あと5日）');
    const c = modelCorpora(before, DAY);
    expect(hitDue(all(c.programs!).find(h => h.id.includes(g.id))!, DAY)).toMatchObject({ word: 'きょう', rest: '9時まで' });
    expect(hitDue(all(c.updates!).find(h => h.id === call.id)!, DAY)).toMatchObject({ word: 'きょう', rest: '9時まで' });
    expect(grantMeta(g, DAY, false)).toEqual(['9時まで', '全国']);
  });

  it('時刻を過ぎたら、その日のうちから：一覧と件数から外れ、動きは終了、ウォッチは「締切を過ぎました」。時刻の無いものは、その日の終わりまで', () => {
    const ids = (m: typeof before) => filterJGrants(m.data.jgrants.items, { query: '', area: '' }, DAY).map(x => x.id);
    expect(ids(before)).toEqual([g.id, other.id]);
    expect(ids(after)).toEqual([other.id]);
    expect([before, after].map(m => jgrantProcedures(m.data.jgrants.items, DAY).length)).toEqual([1, 0]);
    expect([before, after].map(m => jgrantPhase(grant(m), DAY))).toEqual(['open', 'closed']);
    expect(grantWhen(grant(after), DAY)).toMatchObject({ word: '締切を過ぎました', rest: '9時まで', over: true });
    const [u] = after.updates;
    expect(callState(u!, DAY)).toMatchObject({ phase: 'closed', left: -1, note: '公募は12月25日（金）で終了' });
    expect(stageText(u!, DAY)).toBe('公募は12月25日（金）で終了');
    expect(deadlineAhead(before.updates[0]!, DAY)).toBe(true);
    expect(deadlineAhead(u!, DAY)).toBe(false);
    const kept = { key: `jg:${g.id}`, title: g.title, date: DAY };
    expect(tileDue(deadlineTile(after.watchIndex, kept, DAY), DAY)).toEqual({ word: '締切を過ぎました', date: '12月25日（金）', rest: '9時まで', soon: false, over: true });
    const hits = (m: typeof before) => hitsOf(readCond('試しの設備補助金'), m.watchIndex, DAY, m.themeName).map(h => h.c.id);
    expect([hits(before), hits(after)]).toEqual([[g.id, other.id], [other.id]]);
    const c = modelCorpora(after, DAY);
    expect(all(c.programs!).some(h => h.id.includes(g.id))).toBe(false);
    expect(hitDue(all(c.updates!).find(h => h.id === call.id)!, DAY)).toBeNull();
    // 次の日も、印の有る無しで言うことは同じ
    expect(grantWhen(grant(after), NEXT)).toEqual(grantWhen(g, NEXT));
    expect(callState(u!, NEXT)).toEqual({ ...callState(call, NEXT), left: -1 });
  });

  it('同じ公募の制度に時刻が書いてあれば、そちらで読む（記録の時刻では閉めない）。書いていなければ、記録の時刻', () => {
    const p = program({ id: 'p', name: '試しの設備補助金', status: 'open', deadline: DAY, statusText: '受付中 ・ 2026年12月25日 17時まで', link: { name: 'Jグランツ', url: page } });
    const m = (x: Program, hm: string) => buildModel({ ...data, programs: [x] }, undefined, jst(DAY, hm));
    const noon = m(p, '12:00');
    const prog = callProgram(noon.updates[0]!, noon)!;
    expect(prog.id).toBe('p');
    expect(callState(noon.updates[0]!, DAY, prog)).toMatchObject({ phase: 'open', time: '17時' });
    expect(grantClock(g, prog)).toBe('17時');
    const evening = m(p, '17:00');
    expect(callState(evening.updates[0]!, DAY, callProgram(evening.updates[0]!, evening))).toMatchObject({ phase: 'closed' });
    const bare = m({ ...p, statusText: '受付中 ・ 2026年12月25日まで' }, '12:00');
    expect(callState(bare.updates[0]!, DAY, callProgram(bare.updates[0]!, bare))).toMatchObject({ phase: 'closed' });
  });
});
