import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import { newAppRecord, NO_DAY, type AppRecords } from './apply.ts';
import { startedPrograms } from './applyPage.ts';
import { aheadOf, meHead, myApps, nextDayLine, watchLine, type Line } from './me.ts';
import type { DeadlineTile } from './watch.ts';

const TODAY = '2026-12-24';
const APPLY = { where: '窓口', whereNote: '', url: 'https://example.go.jp/', needs: [], draft: null };
const prog = (id: string, over: Partial<Program> = {}): Program => program({ id, name: `制度${id}`, apply: APPLY, status: 'open', statusText: '受付中', ...over });
const near = prog('near', { deadline: '2027-01-07', statusText: '受付中。2027年1月7日17時まで' });
const always = prog('always', { status: 'open', statusText: '通年（審査あり）' });
const closed = prog('closed', { status: 'closed', statusText: '受付終了' });
const programs = [closed, always, near, prog('sent')];
const rec = (done = '') => ({ ...newAppRecord(), done });
const tile = (left: number, date: string, over: Partial<DeadlineTile> = {}): DeadlineTile => ({ key: `k${date}`, title: '題', date, left, end: date, time: '', step: null, stepPast: null, c: null, ai: false, ...over });
/** 制度をさがすの帯の答えの例（find.ts の fitAnswer） */
const FIT = { fit: { text: '条件を確かめれば使える制度は、', n: 6, rest: '必要なときに使える制度は、ほかに1件です。', restShort: '必要なとき・これから、ほかに1件。' }, listed: true };
const said = (l: Line | null | undefined): string => (l ? `${l.before}${l.strong ?? ''}${l.after ?? ''}` : '');
const head = (apps: AppRecords, x: Partial<Parameters<typeof meHead>[0]> = {}) => meHead({ apps: myApps(programs, apps, TODAY), tiles: [], kind: '', fit: { text: 'いまの設定で合いそうな制度は、ありません。' }, listed: false, programs: 27, today: TODAY, ...x });
const answer = (h: ReturnType<typeof meHead>): string => `${h.answer.before}${h.answer.n ?? ''}${h.answer.after ?? ''}`;

describe('申請の記録を分ける', () => {
  it('準備している申請は、締切の近い順 → 締切の無いもの → 受付が終わったもの。提出した申請は、新しい順', () => {
    const m = myApps([...programs, prog('sent2')], { closed: rec(), always: rec(), near: rec(), sent: rec('2026-11-01'), sent2: rec('2026-12-10') }, TODAY);
    expect(m.live.map(x => x.p.id)).toEqual(['near', 'always', 'closed']);
    expect(m.done.map(x => x.p.id)).toEqual(['sent2', 'sent']);
    expect(m.lost).toEqual([]);
  });

  it('提出した日を記録していないものは、日のあるもの（前からの記録の「11月24日」も）のあと', () => {
    const list = [prog('none'), prog('old'), prog('new')];
    const m = myApps(list, { none: rec(NO_DAY), old: rec('11月24日'), new: rec('2026-12-10') }, TODAY);
    expect(m.done.map(x => x.p.id)).toEqual(['new', 'old', 'none']);
    expect(m.live).toEqual([]);
    // 申請の準備の、制度をえらぶ画面とメニューも、同じ並び
    expect(startedPrograms(list, { none: rec(NO_DAY), old: rec('11月24日'), new: rec('2026-12-10') }, TODAY)).toEqual(m.done.map(x => x.p));
  });

  it('先に済ませる手順の期限を過ぎた制度も、締切の日の順に入る（依頼を済ませた人には、その締切が次に来る）。期限がまだなら、その日の順', () => {
    const cut = (id: string, deadline: string, date: string): Program => prog(id, { deadline, cutoffs: [{ what: '計画書の発行依頼', date }] as Program['cutoffs'] });
    const list = [prog('late', { deadline: '2027-01-29' }), cut('cutPast', '2027-01-06', '2026-12-20'), always, closed, near, cut('cutNext', '2027-02-26', '2026-12-28')];
    const all: AppRecords = Object.fromEntries(list.map(p => [p.id, rec()]));
    const { live } = myApps(list, all, TODAY);
    expect(live.map(x => x.p.id)).toEqual(['cutNext', 'cutPast', 'near', 'late', 'always', 'closed']);
    // 申請の準備の画面のメニューも、同じ並び
    expect(startedPrograms(list, all, TODAY)).toEqual(live.map(x => x.p));
    // 帯が言う「次の締切」は、いちばん近いもの
    delete all.cutNext;
    expect(said(nextDayLine(myApps(list, all, TODAY).live, TODAY))).toBe('次の締切は、2027年1月6日（水）。あと13日です。');
  });

  it('いまの一覧に無い制度の記録は、数えずに分ける。記録が無ければ、どれも空', () => {
    expect(myApps(programs, { gone: rec(), near: rec() }, TODAY)).toMatchObject({ lost: ['gone'], done: [] });
    expect(myApps(programs, {}, TODAY)).toEqual({ live: [], done: [], lost: [] });
    // 継いだ名前（toString など）は、記録ではない
    expect(myApps([prog('toString')], {}, TODAY).live).toEqual([]);
  });
});

describe('次に来る日', () => {
  const live = (...ps: Program[]) => ps.map(p => ({ p, rec: rec() }));
  it('締切の日と時刻と、あと何日か。きょう・あしたは、ことばで', () => {
    expect(said(nextDayLine(live(near), TODAY))).toBe('次の締切は、2027年1月7日（木）17時。あと14日です。');
    expect(said(nextDayLine(live(prog('a', { deadline: TODAY })), TODAY))).toBe('次の締切は、12月24日（木）。きょうです。');
    expect(said(nextDayLine(live(prog('a', { deadline: '2026-12-25' })), TODAY))).toBe('次の締切は、12月25日（金）。あしたです。');
  });
  it('100日から先は、日付だけ。終わったもの・締切の無いものは、とばす', () => {
    expect(said(nextDayLine(live(prog('a', { deadline: '2029-09-19' })), TODAY))).toBe('次の締切は、2029年9月19日（水）。');
    expect(said(nextDayLine(live(closed, always, prog('p', { deadline: '2026-12-01' }), near), TODAY))).toContain('2027年1月7日');
    expect(nextDayLine(live(always, closed), TODAY)).toBeNull();
    expect(nextDayLine([], TODAY)).toBeNull();
  });
  it('締切より前に済ませる手順の期限があれば、それを先に', () => {
    const p = prog('c', { deadline: '2027-01-20', cutoffs: [{ what: '計画書の発行依頼', date: '2026-12-26' }] as Program['cutoffs'] });
    expect(said(nextDayLine(live(p), TODAY))).toBe('計画書の発行依頼は、12月26日（土）まで。あと2日です。');
  });
});

describe('ウォッチ中の締切の1文', () => {
  it('まだ来ていないものだけを数える。1つも無ければ、言わない', () => {
    expect(watchLine([], TODAY)).toBeNull();
    expect(watchLine([tile(-3, '2026-12-21')], TODAY)).toBeNull();
    expect(aheadOf([tile(0, TODAY), tile(-1, '2026-12-23')])).toHaveLength(1);
    expect(said(watchLine([tile(0, TODAY), tile(-1, '2026-12-23')], TODAY))).toBe('ウォッチ中の締切は1件で、きょうです。');
    expect(said(watchLine([tile(2, '2026-12-26'), tile(9, '2027-01-02')], TODAY))).toBe('ウォッチ中の締切は2件で、いちばん近いのはあと2日です。');
    expect(said(watchLine([tile(400, '2028-01-28')], TODAY))).toBe('ウォッチ中の締切は1件で、2028年1月28日（金）です。');
  });
});

describe('帯の答えと、いちばんのボタン', () => {
  it('準備している申請があれば、その数。ボタンは、いちばん近いものの準備を続ける', () => {
    const h = head({ always: rec(), near: rec(), sent: rec('2026-12-10') }, { kind: 'biz', tiles: [tile(1, '2026-12-25')] });
    expect(answer(h)).toBe('準備している申請は、2件。');
    expect(h.lines.map(said)).toEqual(['次の締切は、2027年1月7日（木）17時。あと14日です。', 'ウォッチ中の締切は1件で、あしたです。']);
    expect(h.act).toMatchObject({ do: 'apply', label: '準備を続ける', entry: { p: { id: 'near' } } });
  });
  it('準備している申請の受付が、どれも終わっていたら、そう言って、記録を見せる', () => {
    const h = head({ closed: rec() });
    expect(h.lines.map(said)).toEqual(['どれも、受付が終わっています。']);
    expect(h.act).toMatchObject({ do: 'apply', label: '記録を見る' });
  });
  it('いまの一覧に無い制度の記録だけがあれば、「まだありません」と言わず、その数を言う', () => {
    expect(head({ gone1: rec(), gone2: rec() }, { kind: 'person', fit: { text: 'いま申請できそうな制度は、', n: 2 }, listed: true }).lines.map(said)).toEqual(['いまの一覧に無い制度の記録が、2件あります。']);
    expect(head({ gone1: rec(), done: rec('2026-12-01') }, { kind: 'person', ...FIT }).lines.map(said)).not.toContain('準備している申請は、まだありません。');
  });
  it('申請が無ければ、ウォッチ中の締切', () => {
    const h = head({}, { kind: 'person', tiles: [tile(2, '2026-12-26', { time: '17時' }), tile(20, '2027-01-13')] });
    expect(answer(h)).toBe('ウォッチ中の締切は、2件。');
    expect(h.lines.map(said)).toEqual(['いちばん近いのは、12月26日（土）17時で、あと2日です。', '準備している申請は、まだありません。']);
    expect(h.act).toEqual({ do: 'match', label: '合う制度を見る' });
    expect(said(head({}, { tiles: [tile(300, '2027-10-20')] }).lines[0])).toBe('2027年10月20日（水）です。');
  });
  it('ウォッチも無ければ、設定に合う制度。0件を大きな数で言わない', () => {
    // ことばも数も、制度をさがすの帯と同じ（find.ts の fitAnswer をそのまま言う）
    const h = head({}, { kind: 'biz', ...FIT });
    expect(answer(h)).toBe('条件を確かめれば使える制度は、6件。');
    expect(h.lines.map(said)).toEqual(['必要なときに使える制度は、ほかに1件です。', '準備している申請は、まだありません。']);
    expect(h.lines[0]!.short).toEqual({ before: '必要なとき・これから、ほかに1件。', after: '' });
    expect(h.act).toEqual({ do: 'match', label: '合う制度を見る' });
    const ended = head({}, { kind: 'biz', fit: { text: 'いまの設定で合いそうな制度は、どれも受付が終わりました。' }, listed: true });
    expect([answer(ended), ended.answer.n, ended.act.do]).toEqual(['いまの設定で合いそうな制度は、どれも受付が終わりました。', undefined, 'match']);
    const none = head({}, { kind: 'local' });
    expect([answer(none), none.answer.n]).toEqual(['いまの設定で合いそうな制度は、ありません。', undefined]);
    expect(none.act).toEqual({ do: 'find', label: '制度をさがす' });
  });
  it('何も無ければ、立場をえらんでもらう。提出した申請があれば、その数も言う', () => {
    expect(answer(head({}))).toBe('立場をえらぶと、27の制度とくらべます。');
    expect(head({}).act).toEqual({ do: 'kind', label: '立場をえらぶ' });
    expect(head({ sent: rec('2026-12-10') }).lines.map(said)).toEqual(['提出した申請は、1件です。']);
  });
  it('支える文は、いつも2行まで', () => {
    for (const apps of [{}, { near: rec() }, { sent: rec('2026-12-10') }] as AppRecords[])
      for (const kind of ['', 'biz'] as const) for (const tiles of [[], [tile(1, '2026-12-25')]]) expect(head(apps, { kind, tiles, ...FIT }).lines.length).toBeLessThanOrEqual(2);
  });
});
