import { describe, expect, it } from 'vitest';
import { matter, program, update } from '../test/fixtures.ts';
import type { CalendarEntry, JGrant, Program, UpdateItem } from '../types.ts';
import { callProgram, grantProgram } from './callProgram.ts';
import { areaLabel, areaParts, filterJGrants, isListedGrant, jgrantAreas, jgrantPhase, jgrantProcedureCount, jgrantStatus } from './jgrants.ts';
import {
  AI_MARK_TEXT,
  aiWritten,
  callCut,
  callKind,
  callState,
  cutText,
  filterUpdates,
  groupByDay,
  isHttps,
  isPassedLaw,
  matchesQuery,
  matterAi,
  matterCall,
  matterStepName,
  pickByTheme,
  resolveBriefing,
  safeLinks,
  sameRound,
  sortUpdates,
  stageName,
  stageText,
  stepLabel,
  upcoming,
  type UpdateFilter
} from './updates.ts';
import { buildWatchIndex } from './watch.ts';

const ALL: UpdateFilter = { type: 'all', theme: 'all', query: '', showAll: false };
const ids = (xs: { id: string }[]): string[] => xs.map(x => x.id);

const items = [
  update({ id: 'a', date: '2026-11-20', importance: 60, type: 'law', theme: 'social', title: 'B型肝炎の給付金', ministry: '厚生労働省' }),
  update({ id: 'b', date: '2026-11-24', importance: 56, type: 'system', theme: 'other', title: 'AI・デジタル改革推進会議', summary: '専門調査会が初会合' }),
  update({ id: 'c', date: '2026-11-24', importance: 95, type: 'budget', theme: 'whole', title: '第2次補正予算', ministry: '内閣府・財務省' }),
  update({ id: 'd', date: '2026-11-24', importance: 30, type: 'news', theme: 'other', title: '人事異動', noise: true, ministry: '財務省' }),
  update({ id: 'e', date: '2026-11-24', importance: 95, type: 'grant', theme: 'industry', title: 'ＧＸ補助金', deadline: '2026-12-14', ministry: 'Jグランツ掲載' }),
  update({ id: 'f', date: '2026-11-25', importance: 10, type: 'news', theme: 'social', title: '会見の概要' })
];

describe('政策の動き：並べ方と絞り込み', () => {
  it('新しい日付が先。同じ日のなかでは重要度の高い順（同じなら元の順）', () => {
    expect(ids(sortUpdates(items))).toEqual(['f', 'c', 'e', 'b', 'd', 'a']);
    // 元の配列は並べ替えない
    expect(ids(items)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('人事・入札・会見など（noise）は、「すべての発表を表示」のときだけ出す', () => {
    expect(ids(filterUpdates(sortUpdates(items), ALL))).toEqual(['f', 'c', 'e', 'b', 'a']);
    expect(ids(filterUpdates(sortUpdates(items), { ...ALL, showAll: true }))).toEqual(['f', 'c', 'e', 'b', 'd', 'a']);
  });

  it('種類と分野で絞る', () => {
    expect(ids(filterUpdates(items, { ...ALL, type: 'news' }))).toEqual(['f']);
    expect(ids(filterUpdates(items, { ...ALL, type: 'news', showAll: true }))).toEqual(['d', 'f']);
    expect(ids(filterUpdates(items, { ...ALL, theme: 'social' }))).toEqual(['a', 'f']);
    expect(ids(filterUpdates(items, { ...ALL, type: 'law', theme: 'other' }))).toEqual([]);
  });

  it('キーワードは、題・要約・発表元を見る。全角と半角、大文字と小文字は区別しない', () => {
    expect(ids(filterUpdates(items, { ...ALL, query: '肝炎' }))).toEqual(['a']);
    expect(ids(filterUpdates(items, { ...ALL, query: '初会合' }))).toEqual(['b']);
    expect(ids(filterUpdates(items, { ...ALL, query: '財務省' }))).toEqual(['c']);
    expect(ids(filterUpdates(items, { ...ALL, query: '財務省', showAll: true }))).toEqual(['c', 'd']);
    expect(ids(filterUpdates(items, { ...ALL, query: 'gx' }))).toEqual(['e']);
    expect(ids(filterUpdates(items, { ...ALL, query: 'ＡＩ　会議' }))).toEqual(['b']);
    expect(ids(filterUpdates(items, { ...ALL, query: 'ai 肝炎' }))).toEqual([]);
    expect(ids(filterUpdates(items, { ...ALL, query: '   ' }))).toEqual(['a', 'b', 'c', 'e', 'f']);
    expect(matchesQuery(update({ id: 'x', title: '題', originalTitle: '正式な名前' }), '正式')).toBe(false);
  });

  it('日付ごとにまとめる', () => {
    const groups = groupByDay(filterUpdates(sortUpdates(items), ALL));
    expect(groups.map(g => [g.date, ids(g.items)])).toEqual([
      ['2026-11-25', ['f']],
      ['2026-11-24', ['c', 'e', 'b']],
      ['2026-11-20', ['a']]
    ]);
    expect(groupByDay([])).toEqual([]);
  });

  it('段階の呼び名。段階のない発表は null', () => {
    const steps = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    expect(stageName(update({ id: 'x' }))).toBeNull();
    expect(stageName(update({ id: 'x', stage: { steps, index: 4, label: '公布' } }))).toBe('公布');
    expect(stageName(update({ id: 'x', stage: { steps, index: 2, label: '' } }))).toBe('国会審議');
    expect(stageName(update({ id: 'x', stage: { steps, index: 9, label: '' } }))).toBeNull();
  });

  it('成立まで進んだ法律かどうか', () => {
    const steps = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    expect(isPassedLaw(update({ id: 'x', type: 'law', stage: { steps, index: 4, label: '公布' } }))).toBe(true);
    expect(isPassedLaw(update({ id: 'x', type: 'law', stage: { steps, index: 2, label: '国会審議' } }))).toBe(false);
    expect(isPassedLaw(update({ id: 'x', type: 'law', stage: { steps: ['提出', '審議', '成立'], index: 2, label: '成立' } }))).toBe(true);
    expect(isPassedLaw(update({ id: 'x', type: 'law' }))).toBe(false);
    expect(isPassedLaw(update({ id: 'x', type: 'budget', stage: { steps, index: 5, label: '' } }))).toBe(false);
  });

  it('リンクは https:// で始まるものだけ。#:~:text= の付いたURLは、そのまま通す', () => {
    const fragment = 'https://www.mof.go.jp/policy/budget/index.html#:~:text=%E4%BB%A4%E5%92%8C8%E5%B9%B4%E5%BA%A6';
    expect(isHttps(fragment)).toBe(true);
    expect(isHttps('http://example.go.jp/')).toBe(false);
    expect(isHttps('javascript:alert(1)')).toBe(false);
    expect(isHttps(' https://example.go.jp/')).toBe(false);
    expect(isHttps('')).toBe(false);
    expect(isHttps(undefined)).toBe(false);
    const links = [
      { name: 'A', url: fragment },
      { name: 'B', url: 'http://example.go.jp/' },
      { name: 'C', url: '/relative' }
    ];
    expect(safeLinks(links)).toEqual([{ name: 'A', url: fragment }]);
    expect(safeLinks(null)).toEqual([]);
  });
});

describe('ホームに出す分', () => {
  it('きょうの動き：briefing.json の id を突き合わせ、見つからない id は飛ばす', () => {
    const briefing = {
      date: '2026-11-25',
      generatedAt: '2026-11-24T22:06:48.044Z',
      method: 'rules' as const,
      items: [
        { id: 'c', text: '補正予算の編成を指示。' },
        { id: 'もう無い', text: '消えた動き' },
        { id: 'a', text: '' },
        { id: 'c', text: '同じ id の2つめ' }
      ]
    };
    expect(resolveBriefing(briefing, items).map(x => [x.update.id, x.text])).toEqual([
      ['c', '補正予算の編成を指示。'],
      ['a', 'B型肝炎の給付金']
    ]);
  });

  it('きょうの動き：1件も残らないときは、直近1週間で重要度の高い動きを3件（noise は除く）', () => {
    const stale = { date: '', generatedAt: '', method: 'ai' as const, items: [{ id: 'x', text: 'x' }] };
    const more = [...items, update({ id: 'old', date: '2026-11-01', importance: 100, title: '古いが重要' })];
    expect(resolveBriefing(stale, more).map(x => [x.update.id, x.text])).toEqual([
      ['c', '第2次補正予算'],
      ['e', 'ＧＸ補助金'],
      ['a', 'B型肝炎の給付金']
    ]);
    expect(resolveBriefing(null, more).map(x => x.update.id)).toEqual(['c', 'e', 'a']);
    expect(resolveBriefing(null, [])).toEqual([]);
    expect(resolveBriefing(null, [update({ id: 'n', noise: true })])).toEqual([]);
  });

  it('これからの予定：calendar.json と締切を合わせて、近い順に6件まで', () => {
    const calendar: CalendarEntry[] = [
      { date: '2026-12-25', when: '12月下旬', title: '政府案', note: '例年の時期' },
      { date: '2026-11-20', when: '11.20 金', title: 'もう過ぎた予定', note: '' },
      { date: '2026-12-14', when: '12.14 月', title: 'GX補助金の締切', note: 'Jグランツ ・ 正午まで', updateId: 'e' },
      { date: '2026-11-25', when: '11.25 水', title: '検討会', note: '厚生労働省', updateId: 'もう無い' }
    ];
    const ups = [
      ...items,
      update({ id: 'g', title: '意見募集', ministry: 'こども家庭庁', deadline: '2026-12-18' }),
      update({ id: 'h', title: '過ぎた締切', deadline: '2026-11-23' }),
      update({ id: 'i', title: 'きょうが締切', ministry: '総務省', deadline: '2026-11-24' }),
      update({ id: 'j', title: '入札', deadline: '2026-12-01', noise: true }),
      update({ id: 'k', title: '日付が読めない', deadline: '12月中' })
    ];
    expect(upcoming(calendar, ups, '2026-11-24')).toEqual([
      { date: '2026-11-24', when: '11.24 火', title: 'きょうが締切', note: '締切 ・ 総務省', updateId: 'i' },
      { date: '2026-11-25', when: '11.25 水', title: '検討会', note: '厚生労働省', updateId: undefined },
      // 同じ動きが両方にあるときは、calendar.json の書き方を使う（重ねて出さない）
      { date: '2026-12-14', when: '12.14 月', title: 'GX補助金の締切', note: 'Jグランツ ・ 正午まで', updateId: 'e' },
      { date: '2026-12-18', when: '12.18 金', title: '意見募集', note: '締切 ・ こども家庭庁', updateId: 'g' },
      { date: '2026-12-25', when: '12月下旬', title: '政府案', note: '例年の時期', updateId: undefined }
    ]);
    const many = Array.from({ length: 9 }, (_, n) => update({ id: `m${n}`, deadline: `2026-12-0${n + 1}` }));
    expect(upcoming([], many, '2026-11-24').map(r => r.date)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06'
    ]);
    expect(upcoming([], [], '2026-11-24')).toEqual([]);
  });

  it('分野ごとに目立たせる動き：直近14日の中で、重要度の高い順（同じなら新しい順）', () => {
    const list = [
      update({ id: 'visit', date: '2026-11-24', theme: 'social', importance: 20, title: '視察に参加しました' }),
      update({ id: 'law', date: '2026-11-13', theme: 'social', importance: 80, title: '改正法が成立' }),
      update({ id: 'bill', date: '2026-11-20', theme: 'social', importance: 80, title: '法案を提出' }),
      update({ id: 'opinion', date: '2026-11-22', theme: 'social', importance: 45, title: '意見募集' }),
      update({ id: 'old', date: '2026-10-01', theme: 'social', importance: 99, title: '前の月の大きな動き' }),
      update({ id: 'jinji', date: '2026-11-24', theme: 'social', importance: 100, noise: true, title: '人事異動' }),
      update({ id: 'other', date: '2026-11-24', theme: 'industry', importance: 90, title: 'ほかの分野' })
    ];
    // 新しいだけの軽い発表（視察）や、人事などは選ばない
    expect(ids(pickByTheme(list, 'social', 2, '2026-11-25'))).toEqual(['bill', 'law']);
    expect(ids(pickByTheme(list, 'social', 1, '2026-11-25'))).toEqual(['bill']);
    // 14日より前のものは、足りないときだけ足す（足すときも重要度の高い順）
    expect(ids(pickByTheme(list, 'social', 5, '2026-11-25'))).toEqual(['bill', 'law', 'opinion', 'visit', 'old']);
    expect(ids(pickByTheme(list, 'social', 2, '2026-12-20'))).toEqual(['old', 'bill']);
    expect(ids(pickByTheme(list, 'social', 2, '2026-11-25', 3))).toEqual(['opinion', 'visit']);
    expect(ids(pickByTheme(list, 'industry', 2, '2026-11-25'))).toEqual(['other']);
    expect(pickByTheme(list, 'defense', 2, '2026-11-25')).toEqual([]);
    // 元の配列は並べ替えない
    expect(ids(list)).toEqual(['visit', 'law', 'bill', 'opinion', 'old', 'jinji', 'other']);
  });
});

describe('Jグランツの受付中の補助金', () => {
  const g = (over: Partial<JGrant> & { id: string }): JGrant => ({
    title: over.id,
    area: '全国',
    maxAmount: null,
    start: null,
    end: null,
    employees: null,
    url: `https://www.jgrants-portal.go.jp/subsidy/${over.id}`,
    ...over
  });
  const list = [
    g({ id: 'tokyo', title: '東京都の省エネ補助金', area: '東京都', end: '2026-12-20' }),
    g({ id: 'all', title: 'ＩＴ導入補助金', area: '全国', end: '2026-11-30' }),
    g({ id: 'two', title: '北国の雪対策', area: '北海道 / 青森県', end: null }),
    g({ id: 'done', title: '終わった公募', area: '全国', end: '2026-11-23' }),
    g({ id: 'today', title: 'きょうまでの公募', area: '大阪府', end: '2026-11-24' }),
    g({ id: 'soon', title: 'これから始まる公募', area: 'その他の地域', start: '2026-12-01', end: '2027-01-31' })
  ];

  it('対象地域を1つずつに分ける', () => {
    expect(areaParts('北海道 / 青森県')).toEqual(['北海道', '青森県']);
    expect(areaParts('東京都、神奈川県')).toEqual(['東京都', '神奈川県']);
    expect(areaParts('全国')).toEqual(['全国']);
    expect(areaParts('')).toEqual([]);
    expect(areaParts(null)).toEqual([]);
  });

  it('対象地域を短く書く（たくさん並ぶときは「ほかN地域」）', () => {
    expect(areaLabel('東京都')).toBe('東京都');
    expect(areaLabel('北海道 / 青森県')).toBe('北海道、青森県');
    expect(areaLabel('茨城県 / 栃木県 / 群馬県 / 埼玉県 / 千葉県 / 東京都 / 神奈川県 / 山梨県')).toBe('茨城県、栃木県、ほか6地域');
    expect(areaLabel('茨城県 / 栃木県 / 群馬県 / 埼玉県 / 千葉県 / 東京都 / 神奈川県 / 山梨県', 8)).toBe(
      '茨城県、栃木県、群馬県、埼玉県、千葉県、東京都、神奈川県、山梨県'
    );
    expect(areaLabel('全国 / 北海道 / 青森県 / 岩手県')).toBe('全国');
    expect(areaLabel('関東・甲信越地方')).toBe('関東・甲信越地方');
    expect(areaLabel('')).toBe('');
    expect(areaLabel(null)).toBe('');
  });

  it('地域の選択肢：「全国」、都道府県（北から）、それ以外の順', () => {
    expect(jgrantAreas(list)).toEqual(['全国', '北海道', '青森県', '東京都', '大阪府', 'その他の地域']);
    expect(jgrantAreas([])).toEqual([]);
  });

  it('受付が終わったものは外し、締切の近い順に並べる（締切のないものは最後）', () => {
    expect(ids(filterJGrants(list, { query: '', area: '' }, '2026-11-24'))).toEqual(['today', 'all', 'tokyo', 'soon', 'two']);
  });

  it('キーワード（名前・地域）と地域で絞る', () => {
    expect(ids(filterJGrants(list, { query: 'it', area: '' }, '2026-11-24'))).toEqual(['all']);
    expect(ids(filterJGrants(list, { query: '補助金', area: '' }, '2026-11-24'))).toEqual(['all', 'tokyo']);
    expect(ids(filterJGrants(list, { query: '青森', area: '' }, '2026-11-24'))).toEqual(['two']);
    expect(ids(filterJGrants(list, { query: '', area: '青森県' }, '2026-11-24'))).toEqual(['two']);
    expect(ids(filterJGrants(list, { query: '', area: '全国' }, '2026-11-24'))).toEqual(['all']);
    expect(ids(filterJGrants(list, { query: '補助金', area: '大阪府' }, '2026-11-24'))).toEqual([]);
  });

  it('受付の状態', () => {
    expect(jgrantStatus(list[0]!, '2026-11-24')).toEqual({ cls: 'open', text: '受付中 ・ 12月20日まで' });
    expect(jgrantStatus(list[2]!, '2026-11-24')).toEqual({ cls: 'open', text: '受付中' });
    expect(jgrantStatus(list[5]!, '2026-11-24')).toEqual({ cls: 'soon', text: '受付前 ・ 12月1日から' });
    expect(jgrantStatus(g({ id: 'far', end: '2027-01-31' }), '2026-11-24')).toEqual({ cls: 'open', text: '受付中 ・ 2027年1月31日まで' });
  });

  it('採択のあとの手続き・練習用の窓口（procedure）は、受付中として並べず、数えない。締切を過ぎていないものの数だけを言う', () => {
    const procs = [
      g({ id: 'p-report', title: '［第十回］事業再構築補助金（交付申請等）', start: '2023-09-22', end: '2031-01-21', procedure: true }),
      g({ id: 'p-practice', title: '申請練習用補助金【補助金の支払いはありません】', end: '2030-03-31', procedure: true }),
      g({ id: 'p-done', title: '終わった実績報告', end: '2026-11-23', procedure: true })
    ];
    const all = [...list, ...procs];
    expect(ids(filterJGrants(all, { query: '', area: '' }, '2026-11-24'))).toEqual(['today', 'all', 'tokyo', 'soon', 'two']);
    expect(ids(filterJGrants(all, { query: '補助金', area: '全国' }, '2026-11-24'))).toEqual(['all']);
    expect(procs.map(x => jgrantPhase(x, '2026-11-24'))).toEqual(['procedure', 'procedure', 'procedure']);
    expect(jgrantProcedureCount(all, '2026-11-24')).toBe(2);
    expect(jgrantProcedureCount(list, '2026-11-24')).toBe(0);
  });

  it('きょうの状態は1つの決まり：締切の日の終わりまでは受付中、始まる前は受付前、締切を過ぎたら終わり', () => {
    expect(list.map(x => jgrantPhase(x, '2026-11-24'))).toEqual(['open', 'open', 'open', 'closed', 'open', 'soon']);
    expect(jgrantPhase(list[4]!, '2026-11-25')).toBe('closed');
    expect(jgrantPhase(list[5]!, '2026-12-01')).toBe('open');
  });

  describe('同じ公募の、人が確かめた制度（grantProgram）があれば、その制度と同じ状態とことば', () => {
    // 持続化補助金＜創業型＞第4回：Jグランツの補助金のページを、制度がもとにしたページにしている。締切12月15日、様式4の発行依頼は12月4日まで
    const JG = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003kEuHUAU';
    const cutoffs = [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }];
    const prog = program({ id: 'jizoku-p', status: 'open', deadline: '2026-12-15', cutoffs, link: { name: '事務局', url: 'https://r6.jizokukahojokin.info/sogyo/' }, sources: [{ name: 'Jグランツ', url: JG }] });
    const grant = g({ id: 'a0WfQ000003kEuHUAU', title: '小規模事業者持続化補助金＜創業型＞ 第4回受付締切', start: '2026-11-05', end: '2026-12-15', url: JG });
    // 題が似ているだけの、ほかの補助金（ページがちがう）と、同じページでも締切のちがう回
    const lookalike = g({ id: 'other-jizoku', title: '小規模事業者持続化補助金＜創業型＞ 第5回受付締切', end: '2026-12-15' });
    const items = [...list, grant, lookalike];
    const src = { watchIndex: buildWatchIndex({ updates: [], jgrants: items, jgrantsAt: '', updatesAt: '', programs: [prog] }), programs: [prog] };
    const progOf = (x: JGrant) => grantProgram(x, src);

    it('結ぶのは、制度のデータにある同じJグランツのページで、締切が同じ回のものだけ（題が似ているだけでは結ばない）', () => {
      expect(grantProgram(grant, src)?.id).toBe('jizoku-p');
      expect(grantProgram(lookalike, src)).toBeNull();
      expect(grantProgram({ ...grant, end: '2027-02-27' }, src)).toBeNull();
      expect(list.map(progOf)).toEqual(list.map(() => null));
    });

    it('手順の期限の前は受付中のまま。期限を過ぎたら「依頼済みの人だけ」（held）', () => {
      expect(jgrantPhase(grant, '2026-12-04', progOf(grant))).toBe('open');
      expect(jgrantPhase(grant, '2026-12-05', progOf(grant))).toBe('held');
      expect(jgrantPhase(grant, '2026-12-15', progOf(grant))).toBe('held');
      expect(jgrantPhase(grant, '2026-12-16', progOf(grant))).toBe('closed');
      // 制度を渡さなければ、Jグランツに載っている状態のまま
      expect(jgrantPhase(grant, '2026-12-05')).toBe('open');
      // 制度が受付を終えていれば、Jグランツの締切の前でも終わり
      expect(jgrantPhase(grant, '2026-12-05', { ...prog, status: 'closed' })).toBe('closed');
    });

    it('一覧と数：期限を過ぎた補助金も、Jグランツの締切までは一覧に並べて数える（どの画面の数も、AIのサーバーの数え方と同じ）。札だけが「依頼済みの人だけ」', () => {
      for (const day of ['2026-12-04', '2026-12-05', '2026-12-15']) {
        expect(isListedGrant(grant, day), day).toBe(true);
        expect(ids(filterJGrants(items, { query: '持続化', area: '' }, day)), day).toEqual(['a0WfQ000003kEuHUAU', 'other-jizoku']);
      }
      expect(isListedGrant(grant, '2026-12-16')).toBe(false);
      expect(ids(filterJGrants(items, { query: '持続化', area: '' }, '2026-12-16'))).toEqual([]);
    });

    it('札のことばは、制度のカードと同じ（lib/find.ts の statusWord）', () => {
      expect(jgrantStatus(grant, '2026-12-05', progOf(grant))).toEqual({ cls: 'held', text: '依頼済みの人だけ ・ 12月15日まで' });
      expect(jgrantStatus(grant, '2026-12-04', progOf(grant))).toEqual({ cls: 'open', text: '受付中 ・ 12月15日まで' });
      expect(jgrantStatus(lookalike, '2026-12-05', progOf(lookalike))).toEqual({ cls: 'open', text: '受付中 ・ 12月15日まで' });
      // 制度のデータが受付を終えたと言うときは、Jグランツの締切の前でも、制度のカードと同じ「受付終了」
      expect(jgrantStatus(grant, '2026-12-05', { ...prog, status: 'closed' })).toEqual({ cls: 'held', text: '受付終了' });
    });
  });
});

describe('公募・意見募集の、きょうの状態（callState・stageText）', () => {
  const GRANT = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
  const PC = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
  const grant = update({ id: 'jgrants:x', type: 'grant', stage: GRANT, deadline: '2026-12-15' });
  const pc = update({ id: 'pubcomment:1', type: 'system', stage: PC, deadline: '2026-12-18' });

  it('受付の段階は、公募と意見募集だけ。段階の名前で決める（収集システムの呼び名）', () => {
    expect(callKind(grant)).toBe('call');
    expect(callKind(pc)).toBe('comment');
    expect(callKind(update({ id: 'g0', stage: { ...GRANT, index: 0, label: '予告' } }))).toBeNull();
    expect(callKind(update({ id: 'p2', stage: { ...PC, index: 2, label: '決定' } }))).toBeNull();
    expect(callKind(update({ id: 'n' }))).toBeNull();
  });

  it('締切の日まで（締切の日も含む）は受付中。あと何日かと、締切の1行', () => {
    expect(callState(grant, '2026-12-04')).toEqual({
      kind: 'call',
      phase: 'open',
      deadline: '2026-12-15',
      left: 11,
      word: '公募中',
      line: '締切 12月15日（あと11日）',
      short: '公募中（12月15日まで）',
      note: '公募中・12月15日まで',
      sentence: '公募は12月15日まで（あと11日）です。'
    });
    expect(callState(pc, '2026-12-18')).toEqual({
      kind: 'comment',
      phase: 'open',
      deadline: '2026-12-18',
      left: 0,
      word: '意見募集中',
      line: '締切 12月18日（きょうまで）',
      short: '意見募集中（きょうまで）',
      note: '意見募集中・きょうまで',
      sentence: '意見募集は、きょう（12月18日）までです。'
    });
    expect(stageText(pc, '2026-12-04')).toBe('意見募集中（12月18日まで）');
  });

  it('締切を過ぎたら、終わったことと、その日。「受付中」「公募中」「意見募集中」とは言わない', () => {
    const g = callState(grant, '2026-12-16');
    expect(g).toEqual({
      kind: 'call',
      phase: 'closed',
      deadline: '2026-12-15',
      left: -1,
      word: '公募は終了',
      line: '12月15日で締め切られました',
      short: '公募は12月15日で終了',
      note: '公募は12月15日で終了',
      sentence: '公募は12月15日で締め切られました。'
    });
    const p = callState(pc, '2027-02-04');
    expect(p).toMatchObject({ phase: 'closed', word: '意見募集は終了', line: '2026年12月18日で締め切られました', short: '意見募集は2026年12月18日で終了' });
    for (const s of [g, p]) expect(`${s?.word} ${s?.line} ${s?.short} ${s?.note} ${s?.sentence}`).not.toMatch(/受付中|公募中|募集中/);
    expect(stageText(grant, '2026-12-16')).toBe('公募は12月15日で終了');
    expect(stageText(pc, '2026-12-19')).toBe('意見募集は12月18日で終了');
  });

  it('日本時間の0時で切りかわる（締切の日の終わりまでは受付中）', () => {
    expect(callState(pc, '2026-12-18')?.phase).toBe('open');
    expect(callState(pc, '2026-12-19')?.phase).toBe('closed');
  });

  it('締切の日付がない・読めないときは、状態を言わない。段階の名前だけ（「公募」「意見募集」）', () => {
    for (const deadline of [undefined, '', '12月18日', '2026-13-01', '2026-12']) {
      const u = update({ id: 'x', type: 'system', stage: PC, deadline });
      expect(callState(u, '2026-12-04')).toBeNull();
      expect(stageText(u, '2026-12-04')).toBe('意見募集');
    }
    expect(stageText(update({ id: 'y', type: 'grant', stage: GRANT }), '2026-12-04')).toBe('公募');
  });

  it('受付の段階でないものは、データの段階の呼び名のまま（締切があっても）', () => {
    const law = update({ id: 'gian:1', type: 'law', stage: { steps: ['検討', '閣議決定', '国会審議', '成立'], index: 2, label: '衆議院で審議中' }, deadline: '2026-12-01' });
    expect(callState(law, '2026-12-04')).toBeNull();
    expect(stageText(law, '2026-12-04')).toBe('衆議院で審議中');
    expect(stageText(update({ id: 'n' }), '2026-12-04')).toBeNull();
  });

  it('ウォッチの案件：いまの段階が受付の段階なら、その段階の動きの締切で決める', () => {
    const upById = new Map([grant, pc].map(u => [u.id, u]));
    const solo = matter({ id: 'pubcomment:1', steps: PC.steps, cur: 1, updateIds: ['pubcomment:1'] });
    expect(matterCall(solo, upById, '2026-12-19')).toMatchObject({ phase: 'closed', word: '意見募集は終了' });
    expect(matterCall(solo, upById, '2026-12-04')).toMatchObject({ phase: 'open', word: '意見募集中' });
    expect(matterCall({ ...solo, cur: 2 }, upById, '2026-12-19')).toBeNull();
    expect(matterCall(matter({ id: 'm:x', steps: PC.steps, cur: 1, updateIds: [] }), upById, '2026-12-19')).toBeNull();
  });

  describe('公募と同じ公募の、人が確かめた制度の、締切より前の手順の期限（持続化補助金の様式4の発行依頼。12月4日まで、締切12月15日）', () => {
    const prog = program({ id: 'jizoku-p', status: 'open', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] });
    const call = update({ id: 'curated:jizoku', type: 'grant', stage: GRANT, deadline: '2026-12-15' });

    it('前の日：公募中のまま、期限まであと1日', () => {
      expect(callState(call, '2026-12-03', prog)).toEqual({
        kind: 'call',
        phase: 'open',
        deadline: '2026-12-15',
        left: 12,
        word: '公募中',
        line: '締切 12月15日（あと12日）',
        short: '公募中（12月15日まで）・事業支援計画書（様式4）の発行依頼は12月4日まで（あと1日）',
        note: '公募中・12月15日まで・事業支援計画書（様式4）の発行依頼は12月4日まで（あと1日）',
        sentence: '公募は12月15日まで（あと12日）です。事業支援計画書（様式4）の発行依頼は12月4日まで（あと1日）です。',
        cut: { prog: 'jizoku-p', passed: null, next: { what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04', left: 1 }, word: null }
      });
    });

    it('その日：まだ間に合う（「きょう（12月4日）まで」）', () => {
      const s = callState(call, '2026-12-04', prog);
      expect(s).toMatchObject({ word: '公募中', short: '公募中（12月15日まで）・事業支援計画書（様式4）の発行依頼は、きょう（12月4日）まで', cut: { passed: null, next: { left: 0 }, word: null } });
      expect(s?.sentence).toBe('公募は12月15日まで（あと11日）です。事業支援計画書（様式4）の発行依頼は、きょう（12月4日）までです。');
    });

    it('次の日：印のことばは公式の「公募中」のまま、横に「依頼済みの人だけ」（制度をさがすと同じことば）。文では、締め切られたことと、依頼した人だけ', () => {
      const s = callState(call, '2026-12-05', prog);
      expect(s).toEqual({
        kind: 'call',
        phase: 'open',
        deadline: '2026-12-15',
        left: 10,
        word: '公募中',
        line: '締切 12月15日（あと10日）',
        short: '公募中（12月15日まで）・依頼済みの人だけ',
        note: '公募中・12月15日まで・依頼済みの人だけ',
        sentence: '公募は12月15日まで（あと10日）です。事業支援計画書（様式4）の発行依頼は12月4日で締め切られました。すでに依頼した人だけが申請できます。',
        cut: { prog: 'jizoku-p', passed: { what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04' }, next: null, word: '依頼済みの人だけ' }
      });
      expect(stageText(call, '2026-12-05', prog)).toBe('公募中（12月15日まで）・依頼済みの人だけ');
      // 制度を渡さなければ、これまでどおり（動きだけでは、期限は分からない）
      expect(stageText(call, '2026-12-05')).toBe('公募中（12月15日まで）');
    });

    it('締切を過ぎたら、公募の終わりだけを言う。期限の無い制度、意見募集には足さない', () => {
      expect(callState(call, '2026-12-16', prog)).toMatchObject({ phase: 'closed', word: '公募は終了', short: '公募は12月15日で終了' });
      expect(callState(call, '2026-12-16', prog)?.cut).toBeUndefined();
      expect(callState(call, '2026-12-05', program({ id: 'p', status: 'open', deadline: '2026-12-15' }))?.cut).toBeUndefined();
      expect(callState(pc, '2026-12-05', prog)).toMatchObject({ short: '意見募集中（12月18日まで）' });
      expect(callState(pc, '2026-12-05', prog)?.cut).toBeUndefined();
    });
  });

  describe('公募の動きと、人が確かめた制度を結ぶ決まり（callProgram）', () => {
    const JG = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003kEuHUAU';
    const DL = '2026-12-15';
    const viaSources = program({ id: 'jizoku-p', status: 'open', deadline: DL, link: { name: '公式', url: 'https://r6.jizokukahojokin.info/sogyo/' }, sources: [{ name: 'Jグランツ', url: JG }] });
    const viaPage = program({ id: 'call-page', status: 'open', deadline: DL, link: { name: '公募のページ', url: 'https://www.example.go.jp/koubo/' } });
    const viaApply = program({ id: 'apply-page', status: 'open', deadline: DL, link: { name: '省', url: 'https://www.example.go.jp/' }, apply: { where: '電子申請', whereNote: '', url: 'https://apply.example.go.jp/form' } as Program['apply'] });
    const grantUp = update({ id: 'curated:jizoku', type: 'grant', stage: GRANT, deadline: DL, links: [{ name: 'Jグランツ', url: JG }] });
    const src = (updates: UpdateItem[], programs: Program[]) => ({ watchIndex: buildWatchIndex({ updates, jgrants: [], jgrantsAt: '', updatesAt: '', programs }), programs });

    it('1. 同じJグランツの補助金のページ：動きのリンクと、制度のもとにしたページ（ウォッチの索引が1つにまとめたもの）', () => {
      expect(callProgram(grantUp, src([grantUp], [viaPage, viaSources]))?.id).toBe('jizoku-p');
      // Jグランツから集めた動き（jgrants:ID）も、そのページの補助金
      const fromJg = update({ id: 'jgrants:a0WfQ000003kEuHUAU', type: 'grant', stage: GRANT, deadline: DL });
      expect(callProgram(fromJg, src([fromJg], [viaSources]))?.id).toBe('jizoku-p');
    });

    it('2. 同じ公募のページ：動きのリンクが、制度の公式のページか申請のページと同じ', () => {
      const a = update({ id: 'mhlw:1', type: 'grant', stage: GRANT, deadline: DL, links: [{ name: '発表', url: 'https://www.example.go.jp/press/1' }, { name: '公募', url: 'https://www.example.go.jp/koubo/' }] });
      expect(callProgram(a, src([a], [viaSources, viaPage, viaApply]))?.id).toBe('call-page');
      const b = update({ id: 'mhlw:2', type: 'grant', stage: GRANT, deadline: DL, links: [{ name: '申請', url: 'https://apply.example.go.jp/form' }] });
      expect(callProgram(b, src([b], [viaSources, viaPage, viaApply]))?.id).toBe('apply-page');
    });

    it('結ばないもの：ページがちがう動き（同じサイトのほかのページ）、公募でない段階、意見募集、リンクの無い動き、締切の日付の無い動き', () => {
      const other = update({ id: 'mhlw:3', type: 'grant', stage: GRANT, deadline: DL, links: [{ name: '発表', url: 'https://www.example.go.jp/press/3' }] });
      expect(callProgram(other, src([other], [viaSources, viaPage, viaApply]))).toBeNull();
      const before = update({ id: 'curated:j0', type: 'grant', stage: { ...GRANT, index: 0, label: '予告' }, deadline: DL, links: [{ name: 'Jグランツ', url: JG }] });
      expect(callProgram(before, src([before], [viaSources]))).toBeNull();
      const comment = update({ id: 'pubcomment:9', type: 'system', stage: PC, deadline: DL, links: [{ name: '公募', url: 'https://www.example.go.jp/koubo/' }] });
      expect(callProgram(comment, src([comment], [viaPage]))).toBeNull();
      const bare = update({ id: 'x:1', type: 'grant', stage: GRANT, deadline: DL, links: [] });
      expect(callProgram(bare, src([bare], [viaPage]))).toBeNull();
      const undated = update({ id: 'mhlw:4', type: 'grant', stage: GRANT, links: [{ name: '公募', url: 'https://www.example.go.jp/koubo/' }] });
      expect(callProgram(undated, src([undated], [viaPage]))).toBeNull();
    });

    describe('ほかの回・ほかの枠の公募（締切がちがう）は、同じページにリンクしていても結ばない（sameRound）', () => {
      // 持続化補助金の一般型（通常枠）第20回：公式のページは事務局のトップページ（回をまたいだ案内）。締切12月15日、様式4の発行依頼は12月4日まで
      const cutoffs = [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }];
      const tsujo = program({ id: 'jizoku-tsujo', status: 'open', deadline: DL, cutoffs, link: { name: '事務局', url: 'https://r6.jizokukahojokin.info/' } });
      const sogyo = program({ ...viaSources, cutoffs });
      // 次の回の公募（締切は2027年2月27日）の動き。事務局のトップページ・創業型のページにリンクしている
      const next = update({ id: 'mhlw:next', type: 'grant', stage: GRANT, deadline: '2027-02-27', links: [{ name: '事務局', url: 'https://r6.jizokukahojokin.info/' }, { name: '創業型', url: 'https://r6.jizokukahojokin.info/sogyo/' }] });
      // 同じJグランツの補助金のページでも、締切がちがえば、ほかの回
      const nextJg = update({ id: 'curated:jizoku5', type: 'grant', stage: GRANT, deadline: '2027-02-27', links: [{ name: 'Jグランツ', url: JG }] });
      const s2 = src([next, nextJg], [tsujo, sogyo]);

      it('結ぶ制度は無い（ページの決まりでも、同じ補助金の決まりでも）', () => {
        expect(sameRound(tsujo, '2027-02-27')).toBe(false);
        expect(sameRound(tsujo, DL)).toBe(true);
        expect(sameRound(program({ id: 'x' }), undefined)).toBe(false);
        expect(callProgram(next, s2)).toBeNull();
        expect(callProgram(nextJg, s2)).toBeNull();
      });

      it('カード・行の言い方：手順の期限の前の日も、あとの日も、公募中と締切だけ（「依頼済みの人だけ」と言わない）', () => {
        for (const day of ['2026-12-03', '2026-12-04', '2026-12-05']) {
          const s = callState(next, day, callProgram(next, s2));
          expect(s?.cut, day).toBeUndefined();
          expect(s?.short, day).toBe('公募中（2027年2月27日まで）');
          expect(s?.sentence, day).not.toContain('様式4');
        }
        // 制度を渡されても、締切がちがえば言わない（callCut が、同じ回かを見る）
        expect(callState(next, '2026-12-05', tsujo)?.short).toBe('公募中（2027年2月27日まで）');
        expect(callCut(tsujo, '2027-02-27', '2026-12-05')).toBeNull();
        expect(callCut(tsujo, DL, '2026-12-05')).toMatchObject({ prog: 'jizoku-tsujo', word: '依頼済みの人だけ' });
      });

      it('同じページの制度が2つあれば、締切が同じ回のほうと結ぶ', () => {
        const round21 = program({ id: 'jizoku-tsujo21', status: 'open', deadline: '2027-02-27', link: { name: '事務局', url: 'https://r6.jizokukahojokin.info/' } });
        expect(callProgram(next, src([next], [tsujo, round21]))?.id).toBe('jizoku-tsujo21');
      });

      it('案件として見ても（ウォッチの案件の札、チャット）、ほかの回の制度の期限は言わない', () => {
        const m = matter({ id: 'mhlw:next', steps: GRANT.steps, cur: 1, updateIds: ['mhlw:next'] });
        const upById = new Map([[next.id, next]]);
        expect(matterCall(m, upById, '2026-12-05', u => callProgram(u, s2))).toMatchObject({ short: '公募中（2027年2月27日まで）' });
        expect(matterCall(m, upById, '2026-12-05', u => callProgram(u, s2))?.cut).toBeUndefined();
      });
    });
  });

  describe('案件として見た公募（matterCall）も、同じ公募の制度の手順の期限を言う（ウォッチの案件の札・チャット・さがすの行）', () => {
    const prog = program({ id: 'jizoku-p', status: 'open', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] });
    const call = update({ id: 'curated:jizoku', type: 'grant', stage: GRANT, deadline: '2026-12-15' });
    const m = matter({ id: 'curated:jizoku', steps: GRANT.steps, cur: 1, updateIds: ['curated:jizoku'] });
    const upById = new Map([[call.id, call]]);
    const progOf = (u: UpdateItem) => (u.id === 'curated:jizoku' ? prog : null);

    it('前の日・その日・次の日：政策の動きのカードと同じ（callState と同じことば）', () => {
      for (const day of ['2026-12-03', '2026-12-04', '2026-12-05']) expect(matterCall(m, upById, day, progOf), day).toEqual(callState(call, day, prog));
      expect(matterCall(m, upById, '2026-12-03', progOf)?.short).toBe('公募中（12月15日まで）・事業支援計画書（様式4）の発行依頼は12月4日まで（あと1日）');
      expect(matterCall(m, upById, '2026-12-04', progOf)?.note).toBe('公募中・12月15日まで・事業支援計画書（様式4）の発行依頼は、きょう（12月4日）まで');
      const after = matterCall(m, upById, '2026-12-05', progOf);
      expect(after).toMatchObject({ word: '公募中', short: '公募中（12月15日まで）・依頼済みの人だけ', cut: { prog: 'jizoku-p', word: '依頼済みの人だけ' } });
      expect(after?.sentence).toBe('公募は12月15日まで（あと10日）です。事業支援計画書（様式4）の発行依頼は12月4日で締め切られました。すでに依頼した人だけが申請できます。');
      expect(cutText(after?.cut ?? { prog: '', passed: null, next: null, word: null })).toBe('依頼済みの人だけ');
    });

    it('制度を渡さなければ、これまでどおり（公募中と締切だけ）', () => {
      expect(matterCall(m, upById, '2026-12-05')?.short).toBe('公募中（12月15日まで）');
      expect(matterCall(m, upById, '2026-12-05')?.cut).toBeUndefined();
    });
  });

  it('段階を並べて見せるときの名前は、状態を言わない（「公募中」→「公募」）。ほかの段階は、そのまま', () => {
    expect(GRANT.steps.map(stepLabel)).toEqual(['予告', '公募', '審査', '採択']);
    expect(PC.steps.map(stepLabel)).toEqual(PC.steps);
    expect(matterStepName(matter({ id: 'jgrants:x', steps: GRANT.steps, cur: 1 }))).toBe('公募');
    expect(matterStepName(matter({ id: 'm', steps: ['検討', '閣議決定', '国会審議', '成立'], cur: 2 }))).toBe('国会審議');
  });
});

describe('AIが書いた文の印', () => {
  it('AIが整えた動きだけ。人・規則が整えたものには付けない', () => {
    expect(aiWritten(update({ id: 'a', enriched: 'ai' }))).toBe(true);
    expect(aiWritten(update({ id: 'b', enriched: 'curated' }))).toBe(false);
    expect(aiWritten(update({ id: 'c', enriched: 'rules' }))).toBe(false);
    expect(aiWritten(null)).toBe(false);
    expect(AI_MARK_TEXT).toBe('［AI要約］');
  });

  it('案件の題と文は、同じIDの動きから写したもの。その動きがAIなら印', () => {
    const ai = update({ id: 'gian:1', enriched: 'ai' });
    const upById = new Map([[ai.id, ai]]);
    expect(matterAi(matter({ id: 'gian:1' }), upById)).toBe(true);
    expect(matterAi(matter({ id: 'm:r9', updateIds: ['gian:1'] }), upById)).toBe(false);
  });

  it('まとめ：AIがまとめた文、またはAIが書いた題・要約をそのまま使った行に印', () => {
    const us = [
      update({ id: 'a', title: 'AIの題', summary: 'AIの要約', enriched: 'ai', date: '2026-11-24' }),
      update({ id: 'b', title: '発表元の題', date: '2026-11-24' }),
      update({ id: 'c', title: '人が書いた題', summary: '人が書いた要約', enriched: 'curated', date: '2026-11-24' })
    ];
    const brief = (method: 'ai' | 'rules' | 'curated', items: { id: string; text: string }[]) => ({ date: '2026-11-24', generatedAt: '', method, items });
    expect(resolveBriefing(brief('ai', [{ id: 'b', text: '短い文' }]), us).map(x => x.ai)).toEqual([true]);
    expect(resolveBriefing(brief('rules', [{ id: 'a', text: '' }, { id: 'b', text: '' }]), us).map(x => x.ai)).toEqual([true, false]);
    expect(resolveBriefing(brief('curated', [{ id: 'a', text: '人が書いた文' }]), us).map(x => x.ai)).toEqual([false]);
    // 集める仕組みのまとめ（method は、3件のうち1件でもAIなら 'ai'）：AIの要約の行だけに印。人が書いた要約・発表元の題の行には付けない
    expect(resolveBriefing(brief('ai', [{ id: 'a', text: 'AIの要約' }, { id: 'c', text: '人が書いた要約' }, { id: 'b', text: '発表元の題' }]), us).map(x => x.ai)).toEqual([true, false, false]);
    expect(resolveBriefing(null, us).map(x => [x.update.id, x.ai])).toEqual([
      ['a', true],
      ['b', false],
      ['c', false]
    ]);
  });
});
