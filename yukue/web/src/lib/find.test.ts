import { describe, expect, it } from 'vitest';
import { program, programs } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import { askFields, byActDay, cardChecks, confirmNow, cutNextText, cutoffOf, deadlineTime, dueOf, fieldLabel, fitAnswer, fitList, groupAll, groupPrograms, isCutPast, isOpenNow, isOver, nameLines, namesDate, orderMatches, programsFor, reasonsOf, sourcesOf, statusLine, statusWord, type Stay } from './find.ts';
import { matchPrograms, type Match, type ProgramMatch } from './match.ts';
import { PF0, type Profile } from './profile.ts';
import { dayText } from './dates.ts';

const TODAY = '2026-12-03';
const pf = (over: Partial<Profile>): Profile => ({ ...PF0, kids: [], aims: [], ...over });
const mt = (lv: Match['lv'], over: Partial<Match> = {}): Match => ({ lv, why: [], ask: [], confirm: [], checks: [], ...over });
const pm = (id: string, lv: Match['lv'], over: Partial<Program> = {}, m: Partial<Match> = {}): ProgramMatch => ({ p: program({ id, ...over }), m: mt(lv, m) });
const ids = (list: readonly ProgramMatch[]): string[] => list.map(x => x.p.id);

describe('締切と受付', () => {
  it('締切までの日数。きょうが締切なら 0、過ぎていれば past', () => {
    expect(dueOf({ deadline: '2026-12-15' }, TODAY)).toEqual({ date: '2026-12-15', left: 12, past: false });
    expect(dueOf({ deadline: TODAY }, TODAY)).toEqual({ date: TODAY, left: 0, past: false });
    expect(dueOf({ deadline: '2026-12-02' }, TODAY)).toEqual({ date: '2026-12-02', left: null, past: true });
  });

  it('確かめた日は、ほかの日付と同じ形（曜日つき。きょうと年がちがえば年も：lib/dates.ts の dayText）', () => {
    expect(dayText('2026-12-02', TODAY)).toBe('12月2日（水）');
    expect(dayText('2027-01-07', TODAY)).toBe('2027年1月7日（木）');
    expect(dayText('2026-12-02', '2027-01-14')).toBe('2026年12月2日（水）');
    expect(dayText('きのう', TODAY)).toBe('きのう');
  });

  it('締切のない制度・読めない日付は null', () => {
    expect(dueOf({}, TODAY)).toBeNull();
    expect(dueOf({ deadline: '' }, TODAY)).toBeNull();
    expect(dueOf({ deadline: '12月15日' }, TODAY)).toBeNull();
  });

  it('受付終了（closed）と、締切を過ぎたものは「終わっている」。受付中とは言わない', () => {
    expect(isOver({ status: 'closed' }, TODAY)).toBe(true);
    expect(isOver({ status: 'open', deadline: '2026-12-01' }, TODAY)).toBe(true);
    expect(isOver({ status: 'open', deadline: TODAY }, TODAY)).toBe(false);
    expect(isOver({ status: 'always' }, TODAY)).toBe(false);
    expect(statusWord({ status: 'open', deadline: '2026-12-01' }, TODAY)).toBe('締切を過ぎました');
    expect(statusWord({ status: 'closed', deadline: '2026-12-01' }, TODAY)).toBe('受付終了');
    expect(statusWord({ status: 'open', deadline: '2026-12-15' }, TODAY)).toBe('受付中');
    expect(statusWord({ status: 'soon' }, TODAY)).toBe('これから');
    expect(statusWord({ status: 'always' }, TODAY)).toBe('通年');
  });
});

describe('合う制度の並べ方', () => {
  it('段階の順が先。段階は合いそうな順に5つ', () => {
    const list = [pm('a', 'no'), pm('b', 'maybe'), pm('c', 'high'), pm('d', 'when'), pm('e', 'later')];
    expect(ids(orderMatches(list, TODAY))).toEqual(['c', 'd', 'e', 'b', 'a']);
  });

  it('同じ段階では締切の近い順、締切のないものはそのあと（データの順）', () => {
    const list = [
      pm('none1', 'high'),
      pm('late', 'high', { status: 'open', deadline: '2027-01-07' }),
      pm('none2', 'high'),
      pm('soon', 'high', { status: 'open', deadline: '2026-12-14' }),
      pm('today', 'high', { status: 'open', deadline: TODAY })
    ];
    expect(ids(orderMatches(list, TODAY))).toEqual(['today', 'soon', 'late', 'none1', 'none2']);
  });

  it('受付が終わった制度と、締切を過ぎた制度は、その段階のいちばん後ろ（ほかの段階より前には出ない）', () => {
    const list = [
      pm('closed', 'high', { status: 'closed' }),
      pm('past', 'high', { status: 'open', deadline: '2026-11-30' }),
      pm('open', 'high', { status: 'open', deadline: '2026-12-20' }),
      pm('always', 'high'),
      pm('maybe', 'maybe', { status: 'open', deadline: '2026-12-04' })
    ];
    expect(ids(orderMatches(list, TODAY))).toEqual(['open', 'always', 'closed', 'past', 'maybe']);
  });

  it('同じ締切なら、データの順。もとの並びは変えない', () => {
    const list = [pm('x', 'maybe', { deadline: '2026-12-15' }), pm('y', 'maybe', { deadline: '2026-12-15' })];
    const before = ids(list);
    expect(ids(orderMatches(list, TODAY))).toEqual(['x', 'y']);
    expect(ids(list)).toEqual(before);
    expect(orderMatches([], TODAY)).toEqual([]);
  });
});

describe('することで5つに分ける（groupPrograms）', () => {
  const g = (list: readonly ProgramMatch[], today = TODAY): Record<string, string[]> => Object.fromEntries(Object.entries(groupPrograms(list, today)).map(([k, v]) => [k, ids(v as ProgramMatch[])]));

  it('いま申請できそう：対象の可能性が高く、受付中か通年。締切の近い順、締切の無いものはそのあと', () => {
    const list = [pm('always', 'high'), pm('late', 'high', { status: 'open', deadline: '2027-01-07' }), pm('near', 'high', { status: 'open', deadline: '2026-12-14' })];
    expect(g(list)).toEqual({ now: ['near', 'late', 'always'], cond: [], when: [], over: [], no: [] });
  });

  it('条件しだいの制度は「条件を確かめれば使える」。必要なときに使えるもの・受付を待つもの・これから対象になるものは「必要なとき・これから」', () => {
    const list = [
      pm('later', 'later'),
      pm('maybe', 'maybe'),
      pm('maybeNear', 'maybe', { status: 'open', deadline: '2026-12-14' }),
      pm('maybeSoon', 'maybe', { status: 'soon' }),
      pm('soon', 'high', { status: 'soon' }),
      pm('when', 'when')
    ];
    // 組のなかは、段階の順。同じ段階では、締切の近い順
    expect(g(list)).toEqual({ now: [], cond: ['maybeNear', 'maybe'], when: ['when', 'soon', 'maybeSoon', 'later'], over: [], no: [] });
  });

  it('いつ使うかの書かれた制度は、条件しだいでも「必要なとき・これから」。見られる条件が1つも合わない制度も、そのいちばん後ろに', () => {
    const ng = { field: 'work', state: 'ng', text: '学生が対象', lv: 'maybe' } as const;
    const ask = { field: 'income', state: 'ask', text: '世帯の年収' } as const;
    const cap = { field: 'income', state: 'cap', text: '年金収入が一定以下', lv: 'maybe' } as const;
    const whenNote = '家賃に困ったときに使えます。';
    const list = [
      pm('misfit', 'maybe', {}, { checks: [cap, ng] }),
      pm('later', 'later'),
      pm('need', 'maybe', { whenNote }, { checks: [ng] }),
      pm('needAsk', 'maybe', { whenNote }, { checks: [ask] }),
      // 答えていない項目がある・合う条件がある・設定では分からない条件だけ、の制度は、条件を確かめれば使える
      pm('ask', 'maybe', {}, { checks: [ng, ask] }),
      pm('ok', 'maybe', {}, { checks: [ng, { field: 'koyo', state: 'ok', text: '入っている' }] }),
      pm('cap', 'maybe', {}, { checks: [cap] }),
      // 対象外・受付が終わったは、そのまま
      pm('no', 'no', { whenNote }),
      pm('over', 'maybe', { whenNote, status: 'closed' })
    ];
    expect(g(list)).toEqual({ now: [], cond: ['ask', 'ok', 'cap'], when: ['need', 'needAsk', 'later', 'misfit'], over: ['over'], no: ['no'] });
  });

  it('先に済ませる手順の期限を過ぎたものは、いま申請できそうに入れない（すでに依頼した人だけが申請できる）', () => {
    const list = [pm('cut', 'high', { status: 'open', deadline: '2026-12-15', cutoffs: [{ what: '発行依頼', date: '2026-12-02' }] })];
    expect(g(list)).toMatchObject({ now: [], cond: ['cut'] });
    expect(g(list, '2026-12-02')).toMatchObject({ now: ['cut'], cond: [] });
  });

  it('受付が終わったもの・締切を過ぎたものは「受付が終わった」。対象外の見込みなら、終わっていても対象外', () => {
    const list = [
      pm('closed', 'high', { status: 'closed' }),
      pm('past', 'maybe', { status: 'open', deadline: '2026-12-01' }),
      pm('noClosed', 'no', { status: 'closed' }),
      pm('no', 'no')
    ];
    expect(g(list)).toEqual({ now: [], cond: [], when: [], over: ['closed', 'past'], no: ['no', 'noClosed'] });
  });

  it('どの制度も、どれか1つに入る。もとの並びは変えない', () => {
    const all = matchPrograms(programs, pf({ kind: 'biz', bform: 'sole', staff: '3' }));
    const before = ids(all);
    const r = groupPrograms(all, TODAY);
    expect(Object.values(r).flat().map(x => x.p.id).sort()).toEqual([...before].sort());
    expect(ids(all)).toEqual(before);
    // 対象外の見込みを除いた、画面に並ぶ順
    expect(ids(fitList(r))).toEqual([...r.now, ...r.cond, ...r.when, ...r.over].map(x => x.p.id));
    expect(fitList(r).some(x => x.m.lv === 'no')).toBe(false);
  });
});

describe('すべての制度の並べ方（programsFor）', () => {
  const list = [
    program({ id: 'always1', aud: ['person'] }),
    program({ id: 'closed', aud: ['biz'], status: 'closed' }),
    program({ id: 'late', aud: ['biz'], status: 'open', deadline: '2027-01-07' }),
    program({ id: 'soon', aud: ['local'], status: 'soon' }),
    program({ id: 'near', aud: ['biz', 'npo'], status: 'open', deadline: '2026-12-14' }),
    program({ id: 'always2', aud: ['family'] })
  ];

  it('合う制度の一覧の1つの段階のなかと同じ順：締切の近い順 → 締切のないもの（データの順） → 受付が終わったもの', () => {
    expect(programsFor(list, 'all', TODAY).map(p => p.id)).toEqual(['near', 'late', 'always1', 'soon', 'always2', 'closed']);
    const asMatches = orderMatches(list.map(p => ({ p, m: mt('high') })), TODAY).map(x => x.p.id);
    expect(programsFor(list, 'all', TODAY).map(p => p.id)).toEqual(asMatches);
  });

  it('立場でえらぶ（その立場の制度だけ）。もとの並びは変えない', () => {
    const before = list.map(p => p.id);
    expect(programsFor(list, 'biz', TODAY).map(p => p.id)).toEqual(['near', 'late', 'closed']);
    expect(programsFor(list, 'npo', TODAY).map(p => p.id)).toEqual(['near']);
    expect(programsFor(list, 'family', TODAY).map(p => p.id)).toEqual(['always2']);
    expect(list.map(p => p.id)).toEqual(before);
    expect(programsFor([], 'all', TODAY)).toEqual([]);
  });

  it('締切を過ぎたら、受付が終わったものと同じ組（いちばん後ろ）', () => {
    expect(programsFor(list, 'biz', '2026-12-20').map(p => p.id)).toEqual(['late', 'closed', 'near']);
  });
});

describe('答えると分かること', () => {
  it('立場がまだなら空', () => {
    expect(askFields([], '')).toEqual([]);
  });

  it('設定がまだの項目を、項目ごとに1つ。関係する制度の多い順', () => {
    const list = matchPrograms(programs, pf({ kind: 'biz' }));
    const asks = askFields(list, 'biz');
    // 従業員の数・取り組みたいことは3制度ずつ（同じ数なら、マイページの項目の順）、事業の形は2制度、業種と創業からの年数は1制度ずつ
    expect(asks.map(a => [a.field, a.programs.length])).toEqual([['staff', 3], ['aims', 3], ['bform', 2], ['industry', 1], ['years', 1]]);
    expect(asks[0]).toEqual({ field: 'staff', label: '従業員の数', programs: ['小規模事業者持続化補助金（創業型）第4回', '業務改善助成金', 'キャリアアップ助成金（正社員化コース）'] });
    // 同じ制度が同じ項目を2回たずねても、制度は1回だけ数える
    const first = asks[0]?.programs ?? [];
    expect(new Set(first).size).toBe(first.length);
  });

  it('対象外の見込みの制度は数えない（答えても変わらない）', () => {
    const list = [
      pm('a', 'no', {}, { checks: [{ field: 'staff', state: 'ask', text: '従業員の数' }] }),
      pm('b', 'maybe', { name: 'B' }, { checks: [{ field: 'kids', state: 'ask', text: '子どもの年齢' }] })
    ];
    expect(askFields(list, 'person')).toEqual([{ field: 'kids', label: '子ども', programs: ['B'] }]);
  });

  it('答えた項目は出ない。NPO・団体では「職員の数」と呼ぶ', () => {
    const list = matchPrograms(programs, pf({ kind: 'person', kids: ['school'], koyo: 'yes' }));
    expect(askFields(list, 'person')).toEqual([]);
    expect(fieldLabel('staff', 'npo')).toBe('職員の数');
    expect(fieldLabel('staff', 'biz')).toBe('従業員の数');
    const npo = askFields(matchPrograms(programs, pf({ kind: 'npo' })), 'npo');
    expect(npo.find(a => a.field === 'staff')?.label).toBe('職員の数');
  });
});

describe('行に出す条件', () => {
  it('段階を決めた条件が先、そのあと、ほかの合わない条件・設定で答える項目・合った条件', () => {
    const m = mt('maybe', {
      checks: [
        { field: 'bform', state: 'ok', text: '小規模な事業者' },
        { field: 'years', state: 'ask', text: '創業からの年数' },
        { field: 'aims', state: 'ng', text: 'later の条件', lv: 'later' },
        { field: 'oform', state: 'cap', text: '設定では分からない条件', lv: 'maybe' }
      ]
    });
    expect(cardChecks(m, {}).map(c => c.state)).toEqual(['cap', 'ng', 'ask', 'ok']);
    expect(cardChecks(m, {})[2]).toEqual({ state: 'ask', text: '創業からの年数', field: 'years' });
  });

  it('実際の条件：持続化補助金（創業型）を、創業2年・従業員3人の個人事業主で', () => {
    const p = programs.find(x => x.id === 'jizoku-p') as Program;
    const x = matchPrograms([p], pf({ kind: 'biz', bform: 'sole', staff: '3', years: '2', industry: 'shop' }))[0] as ProgramMatch;
    expect(x.m.lv).toBe('no');
    const list = cardChecks(x.m, p);
    expect(list[0]).toMatchObject({ state: 'ng', text: '開業日が公募締切から過去1年以内の事業者が対象' });
    expect(list.slice(1).map(c => c.state)).toEqual(['ok', 'ok', 'ok']);
    expect(list.length).toBeGreaterThan(3);
  });

  it('条件の無い制度は、判定の理由を出す（「必要なときに使える」の説明は別に出すので入れない）', () => {
    expect(cardChecks(mt('no', { why: ['子育て世帯が対象'] }), {})).toEqual([{ state: 'ng', text: '子育て世帯が対象' }]);
    expect(cardChecks(mt('high', { why: ['地方公共団体が対象'] }), {})).toEqual([{ state: 'ok', text: '地方公共団体が対象' }]);
    const note = '1か月の医療費の自己負担が上限額を超えたときに使えます。';
    expect(cardChecks(mt('when', { why: [note] }), { whenNote: note })).toEqual([]);
    expect(cardChecks(mt('maybe'), {})).toEqual([]);
  });
});

/** 持続化補助金（一般型）と同じ形：締切は12月15日 17時、事業支援計画書（様式4）の発行依頼は12月4日まで */
const JIZOKU = program({
  id: 'jz',
  status: 'open',
  statusText: '受付中 ・ 2026年12月15日 17時まで（商工会・商工会議所の書類の依頼は2026年12月4日まで）',
  deadline: '2026-12-15',
  cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }]
});

describe('締切より前の手順の期限（cutoffs）と、受付の文', () => {
  it('期限の前と当日は、あと何日か。過ぎたら passed（締切を過ぎたら、どちらも出さない）', () => {
    expect(cutoffOf(JIZOKU, '2026-12-03')).toEqual({ next: { what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04', left: 1 }, passed: null });
    expect(cutoffOf(JIZOKU, '2026-12-04').next?.left).toBe(0);
    expect(cutoffOf(JIZOKU, '2026-12-05')).toEqual({ next: null, passed: { what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04' } });
    expect(cutoffOf(JIZOKU, '2026-12-16')).toEqual({ next: null, passed: null });
    expect(cutoffOf(program({ id: 'x', deadline: '2026-12-15' }), '2026-12-05')).toEqual({ next: null, passed: null });
    expect(isCutPast(JIZOKU, '2026-12-04')).toBe(false);
    expect(isCutPast(JIZOKU, '2026-12-05')).toBe(true);
    expect(isCutPast(JIZOKU, '2026-12-16')).toBe(false);
  });

  it('いくつかあるときは、いちばん近いまだのものと、いちばん遅い過ぎたもの', () => {
    const p = program({ id: 'y', deadline: '2026-12-20', cutoffs: [{ date: '2026-12-10', what: 'B' }, { date: '2026-12-01', what: 'A' }, { date: '2026-12-02', what: 'C' }] });
    expect(cutoffOf(p, '2026-12-05')).toEqual({ next: { what: 'B', date: '2026-12-10', left: 5 }, passed: { what: 'C', date: '2026-12-02' } });
  });

  it('締切の時刻を、受付の文から読む', () => {
    expect(deadlineTime(JIZOKU)).toBe('17時');
    expect(deadlineTime({ statusText: '受付中 ・ 2026年12月14日 12時まで' })).toBe('12時');
    expect(deadlineTime({ statusText: '受付中 ・ 2026年12月25日 15時30分まで' })).toBe('15時30分');
    expect(deadlineTime({ statusText: '通年' })).toBe('');
  });

  it('締切の時刻のほかの書き方（全角・17:00・必着・正午・午後5時）も読み、ことばより早くは閉じない', () => {
    const read = (words: string): string => deadlineTime({ statusText: `受付中 ・ 2026年12月25日 ${words}` });
    expect(['１７時まで', '17:00まで', '17：30まで', '17時必着', '17時（必着）', '正午まで', '午後5時まで', '午前10時まで'].map(read)).toEqual(['17時', '17時', '17時30分', '17時', '17時', '12時', '17時', '10時']);
    // 昼とも夜とも読める「午後12時」と、いくつも時刻があるときは、遅いほう
    expect(['午後12時まで', '12時までに登録、17時まで'].map(read)).toEqual(['24時', '17時']);
    // 何時か決められない書き方は、時刻なし（その日の終わりまで受付中）
    expect(['夕方5時まで', 'PM5:00まで', '25時まで', '17時から'].map(read)).toEqual(['', '', '', '']);
  });

  it('受付の文：期限の前は、データの文のまま', () => {
    for (const today of ['2026-12-03', '2026-12-04']) {
      expect(statusLine(JIZOKU, today)).toBe(JIZOKU.statusText);
      expect(statusWord(JIZOKU, today)).toBe('受付中');
      expect(isOpenNow(JIZOKU, today)).toBe(true);
    }
  });

  it('受付の文：期限を過ぎて締切の前は「受付中」と言わない。すでに依頼した人だけが申請できる', () => {
    for (const today of ['2026-12-05', '2026-12-15']) {
      // 日付は曜日つき、時刻は日のすぐあと（lib/dates.ts の dayText。かっこは重ねない）
      expect(statusLine(JIZOKU, today)).toBe('事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時まで申請できます。');
      expect(statusLine(JIZOKU, today)).not.toContain('受付中');
      expect(statusWord(JIZOKU, today)).toBe('依頼済みの人だけ');
      expect(isOpenNow(JIZOKU, today)).toBe(false);
      expect(isOver(JIZOKU, today)).toBe(false);
    }
  });

  it('受付の文：締切を過ぎたら、データの「受付中…」の文は使わない', () => {
    for (const today of ['2026-12-16', '2027-02-01']) {
      expect(statusWord(JIZOKU, today)).toBe('締切を過ぎました');
      expect(isOpenNow(JIZOKU, today)).toBe(false);
    }
    // 年が明けたら、年も書く
    expect(statusLine(JIZOKU, '2026-12-16')).toBe('締切の12月15日（火）17時を過ぎました。次の受付は、公式ページで確かめてください。');
    expect(statusLine(JIZOKU, '2027-02-01')).toBe('締切の2026年12月15日（火）17時を過ぎました。次の受付は、公式ページで確かめてください。');
    const open = program({ id: 'o', status: 'open', statusText: '受付中 ・ 12月1日まで', deadline: '2026-12-01' });
    expect(statusLine(open, TODAY)).toBe('締切の12月1日（火）を過ぎました。次の受付は、公式ページで確かめてください。');
    // 受付が終わった制度は、データの文のまま（「受付は終わりました」）
    const closed = program({ id: 'c', status: 'closed', statusText: '2026年度の受付は終わりました', deadline: '2026-12-01' });
    expect(statusLine(closed, TODAY)).toBe('2026年度の受付は終わりました');
  });

  it('並べ方：まだの期限が近いものが先。期限を過ぎたものは、受付中のものと締切のないもののあと、受付が終わったものの前', () => {
    const gx = pm('gx', 'high', { deadline: '2026-12-14' });
    const jz = { p: { ...JIZOKU, id: 'jz' }, m: mt('high') };
    const always = pm('always', 'high');
    const closed = pm('closed', 'high', { status: 'closed' });
    expect(ids(orderMatches([always, gx, closed, jz], '2026-12-03'))).toEqual(['jz', 'gx', 'always', 'closed']);
    expect(ids(orderMatches([always, gx, closed, jz], '2026-12-05'))).toEqual(['gx', 'always', 'jz', 'closed']);
    // 締切を過ぎたら、受付が終わったものと同じ組（その中はデータの順）
    expect(ids(orderMatches([always, gx, closed, jz], '2026-12-16'))).toEqual(['always', 'gx', 'closed', 'jz']);
  });
});

describe('まだの手順の期限を、文の中で言う', () => {
  it('期限の前は「…は12月4日（金）まで（あと1日）」、当日は「…は、きょう12月4日（金）まで」', () => {
    const at = (today: string) => cutoffOf(JIZOKU, today).next;
    expect(cutNextText(at('2026-12-03')!, '2026-12-03')).toBe('事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）');
    expect(cutNextText(at('2026-11-20')!, '2026-11-20')).toBe('事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと14日）');
    expect(cutNextText(at('2026-12-04')!, '2026-12-04')).toBe('事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで');
    expect(at('2026-12-05')).toBeNull();
  });

  it('受付の文が、その日をすでに言っているか（「12月14日」「2月4日」や、年のちがう日とは取りちがえない）', () => {
    expect(namesDate(JIZOKU.statusText, '2026-12-04')).toBe(true);
    expect(namesDate('受付中 ・ 12月4日まで', '2026-12-04')).toBe(true);
    expect(namesDate('受付中 ・ １２月４日まで', '2026-12-04')).toBe(true);
    expect(namesDate('受付中 ・ 2026年12月15日 17時まで', '2026-12-04')).toBe(false);
    expect(namesDate('受付中 ・ 12月14日まで', '2026-12-04')).toBe(false);
    expect(namesDate('受付中 ・ 12月4日まで', '2027-02-04')).toBe(false);
    expect(namesDate('受付中 ・ 2025年12月4日まで', '2026-12-04')).toBe(false);
    expect(namesDate('受付中', 'あした')).toBe(false);
  });
});

describe('自分で確かめること：締切の日までに出せるかを聞く文は、過ぎたら出さない（confirmNow）', () => {
  const D = '2026-12-25';
  const p = program({
    id: 'a',
    status: 'open',
    deadline: D,
    cutoffs: [{ what: '計画書の発行依頼', date: '2026-12-10' }],
    confirm: ['計画書の発行を2026年12月10日までに依頼できるか', '開業日が2025年12月25日〜2026年12月25日の間か', '2026年12月25日15時までに電子申請できるか', '転換の前日までに計画を出せるか', 'NPO法人なら、12月25日までに認定を受けられるか']
  });
  const [cut, opened, inTime, plan, npo] = p.confirm!;

  it('締切を過ぎる（日が変わる・その日の時刻を過ぎる）と、その日までにと聞く文だけが無くなる。その日を言うだけの文（開業日の範囲）は残る', () => {
    expect(confirmNow(p, PF0, '2026-12-10')).toEqual(p.confirm);
    expect(confirmNow(p, PF0, D)).toEqual([opened, inTime, plan, npo]);
    expect(confirmNow({ ...p, timeUp: true }, PF0, D)).toEqual([opened, plan]);
    expect(confirmNow(p, PF0, '2027-02-15')).toEqual([opened, plan]);
  });

  it('先に済ませる手順の期限の日も同じ。設定で除く文（confirmFor）は、そのまま', () => {
    expect(confirmNow(p, PF0, '2026-12-11')).not.toContain(cut);
    expect(confirmNow(p, { ...PF0, kind: 'biz' }, '2026-12-01')).toEqual([cut, opened, inTime, plan]);
  });
});

describe('帯の答え（fitAnswer）', () => {
  const answer = (...xs: ProgramMatch[]) => fitAnswer(groupPrograms(xs, TODAY));
  const high = (n: number) => Array.from({ length: n }, (_, i) => pm(`h${i}`, 'high', { status: 'always' }));

  it('いま申請できそうな制度の数。ほかに、条件を確かめれば使えるものの数を言う', () => {
    expect(answer(...high(3), pm('m1', 'maybe'), pm('m2', 'maybe'), pm('n', 'no'))).toEqual({
      text: 'いま申請できそうな制度は、',
      n: 3,
      rest: '条件を確かめれば使える制度は、ほかに2件です。',
      restShort: '条件を確かめれば、ほかに2件。'
    });
    expect(answer(...high(1))).toEqual({ text: 'いま申請できそうな制度は、', n: 1 });
  });

  it('0件とは言わない：つぎに言えることを答えにする', () => {
    expect(answer(pm('m', 'maybe'), pm('w', 'when'))).toMatchObject({ text: '条件を確かめれば使える制度は、', n: 1, rest: '必要なときに使える制度は、ほかに1件です。' });
    expect(answer(pm('w', 'when'), pm('n', 'no'))).toEqual({ text: '必要なときに使える制度は、', n: 1 });
    expect(answer(pm('w', 'when'), pm('l', 'later'))).toEqual({ text: '必要なときや、これから使える制度は、', n: 2 });
    expect(answer(pm('s', 'high', { status: 'soon' }))).toEqual({ text: 'これから受付や対象になる制度は、', n: 1 });
    // いまの設定では合わない見込みのものがあれば、使えるとは言わない
    const misfit = pm('x', 'maybe', {}, { checks: [{ field: 'work', state: 'ng', text: '学生が対象', lv: 'maybe' }] });
    expect(answer(pm('m', 'maybe'), pm('w', 'when'), misfit)).toMatchObject({ n: 1, rest: '「必要なとき・これから」の制度は、ほかに2件です。', restShort: '必要なとき・これから、ほかに2件。' });
    expect(answer(pm('c', 'high', { status: 'closed' }))).toEqual({ text: 'いまの設定で合いそうな制度は、どれも受付が終わりました。' });
    expect(answer(pm('n', 'no'))).toEqual({ text: 'いまの設定で合いそうな制度は、ありません。' });
    expect(answer()).toEqual({ text: 'いまの設定で合いそうな制度は、ありません。' });
  });
});

describe('すべての制度を、受付のようすで分ける（groupAll）', () => {
  const list = [
    program({ id: 'closed', status: 'closed' }),
    program({ id: 'always', status: 'always' }),
    program({ id: 'late', status: 'open', deadline: '2026-12-20' }),
    program({ id: 'soon', status: 'soon' }),
    program({ id: 'held', status: 'open', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-01', what: '依頼' }] }),
    program({ id: 'near', status: 'open', deadline: '2026-12-03' }),
    program({ id: 'past', status: 'open', deadline: '2026-12-02' })
  ];

  it('締切がある（近い順）／通年・これから／依頼済みの人だけ／受付が終わった', () => {
    const g = groupAll(list, 'all', TODAY);
    expect(g.dated.map(p => p.id)).toEqual(['near', 'late']);
    expect(g.always.map(p => p.id)).toEqual(['always', 'soon']);
    expect(g.held.map(p => p.id)).toEqual(['held']);
    expect(g.over.map(p => p.id)).toEqual(['closed', 'past']);
  });

  it('つなげると、programsFor と同じ並び（実際の制度でも、どの立場でも）', () => {
    for (const aud of ['all', 'family', 'person', 'biz', 'npo', 'local'] as const) {
      const g = groupAll(programs, aud, TODAY);
      expect([...g.dated, ...g.always, ...g.held, ...g.over]).toEqual(programsFor(programs, aud, TODAY));
    }
    // 「通年・これから」の説明（ProgramLists.tsx の ALL_NOTES）は「決まった締切日が無い制度と、これから受付が始まる制度」
    expect(groupAll(programs, 'all', TODAY).always.filter(p => p.deadline && p.status !== 'soon').map(p => p.id)).toEqual([]);
    expect(groupAll([], 'all', TODAY)).toEqual({ dated: [], always: [], held: [], over: [] });
  });
});

describe('読んでいる行は、時刻が変わっても動かさない（Stay）', () => {
  const D = '2026-12-25';
  const open = (id: string, deadline: string, over: Partial<Program> = {}): Program => program({ id, status: 'open', deadline, ...over });
  /** 15時に締め切られるもの（b・c）と、その前後 */
  const at = (up: boolean): Program[] => [open('a', '2026-12-25'), open('b', D, up ? { timeUp: true } : {}), open('c', D, up ? { timeUp: true } : {}), open('d', '2027-01-07'), program({ id: 'e' }), program({ id: 'f', status: 'closed' })];
  const all = (ps: Program[], today: string, stay?: Stay): Record<string, string[]> => Object.fromEntries(Object.entries(groupAll(ps, 'all', today, stay)).map(([k, v]) => [k, v.map(p => p.id)]));
  const before: Stay = new Map([['b', { today: D, timeUp: false }]]);

  it('すべての制度：締切の時刻を過ぎても、開いている行は、同じ節の同じ所。ほかの行は、受付が終わった節へ', () => {
    expect(all(at(false), D)).toEqual({ dated: ['a', 'b', 'c', 'd'], always: ['e'], held: [], over: ['f'] });
    expect(all(at(true), D)).toEqual({ dated: ['a', 'd'], always: ['e'], held: [], over: ['b', 'c', 'f'] });
    expect(all(at(true), D, before)).toEqual({ dated: ['a', 'b', 'd'], always: ['e'], held: [], over: ['c', 'f'] });
    // 時刻が変わる前は、何も変わらない
    expect(all(at(false), D, before)).toEqual(all(at(false), D));
    // 過ぎてから開いた行は、受付が終わった節のまま
    expect(all(at(true), D, new Map([['b', { today: D, timeUp: true }]]))).toEqual(all(at(true), D));
  });

  it('日付が変わったときも同じ（時刻の無い締切・先に済ませる手順の期限）。動かない行は、日付が2回変わっても、もとの所', () => {
    const list = [open('a', D), open('cut', '2027-01-29', { cutoffs: [{ what: '計画書の発行依頼', date: '2026-12-24' }] }), open('d', '2027-01-07')];
    const day = '2026-12-24';
    expect(all(list, day)).toEqual({ dated: ['cut', 'a', 'd'], always: [], held: [], over: [] });
    expect(all(list, '2026-12-26')).toEqual({ dated: ['d'], always: [], held: ['cut'], over: ['a'] });
    const stay: Stay = new Map(['a', 'cut'].map(id => [id, { today: day, timeUp: false }]));
    for (const today of [D, '2026-12-26']) expect(all(list, today, stay)).toEqual({ dated: ['cut', 'a', 'd'], always: [], held: [], over: [] });
  });

  it('あなたに合う制度：開いている行は、その組に残る。設定が変われば、新しい組へ', () => {
    const list = (up: boolean, lv: Match['lv'] = 'high'): ProgramMatch[] => at(up).map(p => ({ p, m: mt(p.id === 'b' ? lv : 'high') }));
    const of = (l: ProgramMatch[], stay?: Stay): Record<string, string[]> => Object.fromEntries(Object.entries(groupPrograms(l, D, stay)).map(([k, v]) => [k, ids(v)]));
    expect(of(list(true))).toEqual({ now: ['a', 'd', 'e'], cond: [], when: [], over: ['b', 'c', 'f'], no: [] });
    expect(of(list(true), before)).toEqual({ now: ['a', 'b', 'd', 'e'], cond: [], when: [], over: ['c', 'f'], no: [] });
    expect(of(list(true, 'maybe'), before)).toMatchObject({ now: ['a', 'd', 'e'], cond: ['b'] });
    expect(of(list(true, 'no'), before)).toMatchObject({ now: ['a', 'd', 'e'], no: ['b'] });
  });

  it('準備している申請の順（byActDay）も同じ', () => {
    const order = (up: boolean, stay?: Stay): string[] => byActDay(at(up), D, p => p, stay).map(p => p.id);
    expect(order(false)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(order(true)).toEqual(['a', 'd', 'e', 'b', 'c', 'f']);
    expect(order(true, before)).toEqual(['a', 'b', 'd', 'e', 'c', 'f']);
  });
});

describe('設定とくらべた理由（reasonsOf）と、公式ページ（sourcesOf）', () => {
  it('合っている点・合わない点・条件・設定に入れるとはっきりすること、に分ける', () => {
    const m = mt('no', {
      checks: [
        { field: 'bform', state: 'ok', text: '小規模な事業者' },
        { field: 'years', state: 'ng', text: '1年以内が対象', lv: 'no' },
        { field: 'staff', state: 'ng', text: '5人以下が条件', lv: 'maybe' },
        { field: 'aims', state: 'cap', text: '収益事業をしているか', lv: 'maybe' },
        { field: 'industry', state: 'ask', text: '業種' }
      ]
    });
    expect(reasonsOf({}, m)).toEqual({ ok: ['小規模な事業者'], no: ['1年以内が対象'], cond: ['5人以下が条件', '収益事業をしているか'], asks: [{ field: 'industry', text: '業種' }] });
  });

  it('いつ使えるかの説明は、必要なときに使える制度と、設定がまだの人に。設定がまだなら、ほかの理由は無い', () => {
    const whenNote = '出産したときに使えます。';
    expect(reasonsOf({ whenNote }, null)).toEqual({ ok: [], no: [], cond: [whenNote], asks: [] });
    expect(reasonsOf({ whenNote }, mt('when', { why: [whenNote] })).cond).toEqual([whenNote]);
    expect(reasonsOf({ whenNote }, mt('maybe', { checks: [{ field: 'work', state: 'ng', text: '求職中の人が対象', lv: 'maybe' }] })).cond).toEqual([whenNote, '求職中の人が対象']);
    expect(reasonsOf({ whenNote }, mt('no', { why: ['個人が対象'] }))).toEqual({ ok: [], no: ['個人が対象'], cond: [], asks: [] });
    expect(reasonsOf({}, null)).toEqual({ ok: [], no: [], cond: [], asks: [] });
  });

  it('いまの設定では合わない見込みの制度では、合わない条件を「合わない点」に', () => {
    const m = mt('maybe', { checks: [{ field: 'work', state: 'ng', text: '学生が対象', lv: 'maybe' }, { field: 'income', state: 'cap', text: '年金収入が一定以下', lv: 'maybe' }] });
    expect(reasonsOf({}, m)).toEqual({ ok: [], no: ['学生が対象'], cond: ['年金収入が一定以下'], asks: [] });
  });

  it('名前について：説明の文と、ほかの呼び方。説明が、どの呼び方ももう言っていれば、くり返さない', () => {
    expect(nameLines({})).toEqual([]);
    expect(nameLines({ aka: ['子ども手当', 'こども手当'] })).toEqual(['ほかの呼び方：子ども手当、こども手当']);
    expect(nameLines({ nameNote: '「失業手当」とも呼ばれる給付です。', aka: ['失業保険', '失業手当'] })).toEqual(['「失業手当」とも呼ばれる給付です。', 'ほかの呼び方：失業保険、失業手当']);
    expect(nameLines({ nameNote: '「IT導入補助金」から、名前が変わりました。', aka: ['IT導入補助金'] })).toEqual(['「IT導入補助金」から、名前が変わりました。']);
    expect(nameLines({ nameNote: '「ものづくり補助金」とは、別の補助金です。' })).toEqual(['「ものづくり補助金」とは、別の補助金です。']);
  });

  it('公式ページは、https のものだけ・同じページは1つ', () => {
    const link = { name: '案内', url: 'https://example.go.jp/a' };
    expect(sourcesOf({ link })).toEqual([link]);
    expect(sourcesOf({ link, sources: [{ name: '要領', url: 'https://example.go.jp/b' }, { name: '案内', url: 'https://example.go.jp/a' }, { name: '古い', url: 'http://example.go.jp/c' }] }).map(l => l.url)).toEqual([
      'https://example.go.jp/b',
      'https://example.go.jp/a'
    ]);
  });
});
