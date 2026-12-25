import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { matter, program, update } from '../test/fixtures.ts';
import type { JGrant, Matter, Program, UpdateItem } from '../types.ts';
import { callProgram, grantProgram } from './callProgram.ts';
import { areaLabel, areaNames, areaParts, areaSplit, filterJGrants, grantUntil, isListedGrant, jgrantAreas, jgrantPhase, jgrantProcedures, listedAreas, listedRegions, shutText, toldText } from './jgrants.ts';
import {
  AI_MARK_TEXT,
  aiTitle,
  aiWritten,
  CABINET_PROMULGATION,
  callCut,
  callDetail,
  callKind,
  callState,
  cutText,
  filterUpdates,
  groupByDay,
  isHttps,
  isPassedLaw,
  lastRecorded,
  marksStep,
  matchesQuery,
  eventAi,
  matterAi,
  matterAiTitle,
  matterCall,
  matterCallUpdate,
  matterStage,
  matterStageWord,
  matterStepName,
  matterStop,
  noStageText,
  pageByDay,
  pickByTheme,
  resolveBriefing,
  safeLinks,
  sameRound,
  routineLeft,
  sortUpdates,
  stageName,
  STOPPED,
  stageText,
  stepLabel,
  TWIN_MARK,
  twinDeadline,
  twinOf,
  twinSeen,
  twinStaged,
  typeCounts,
  updateStage,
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
  it('種類ごとの件数は、その種類をえらんだときの一覧の件数（ほかの条件はそのまま）。いまえらんでいる種類では変わらない', () => {
    for (const f of [ALL, { ...ALL, type: 'law' as const }, { ...ALL, theme: 'social' as const }, { ...ALL, query: '財務' }, { ...ALL, showAll: true }]) {
      const n = typeCounts(items, f);
      for (const type of ['all', 'law', 'budget', 'tax', 'system', 'grant', 'news'] as const) expect(n.get(type) ?? 0, type).toBe(filterUpdates(items, { ...f, type }).length);
    }
    expect([...typeCounts([], ALL)]).toEqual([['all', 0]]);
  });

  it('日ごとの件数は、まだ出していない分も入れた、その日の全部。出すのは、はじめから limit 件', () => {
    const list = filterUpdates(sortUpdates(items), { ...ALL, showAll: true });
    expect(pageByDay(list, 3).map(g => [g.date, ids(g.items), g.of])).toEqual([
      ['2026-11-25', ['f'], 1],
      ['2026-11-24', ['c', 'e'], 4]
    ]);
    expect(pageByDay(list, 60).map(g => [g.items.length, g.of])).toEqual([[1, 1], [4, 4], [1, 1]]);
    expect(pageByDay([], 60)).toEqual([]);
  });

  it('新しい日付が先。同じ日のなかでは重要度の高い順（同じなら元の順）', () => {
    expect(ids(sortUpdates(items))).toEqual(['f', 'c', 'e', 'b', 'd', 'a']);
    // 元の配列は並べ替えない
    expect(ids(items)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('人事・入札・会見など（noise）は、「すべての発表を表示」のときだけ出す', () => {
    expect(ids(filterUpdates(sortUpdates(items), ALL))).toEqual(['f', 'c', 'e', 'b', 'a']);
    expect(ids(filterUpdates(sortUpdates(items), { ...ALL, showAll: true }))).toEqual(['f', 'c', 'e', 'b', 'd', 'a']);
  });

  it('出していない人事などの件数は、ほかの条件に合うものだけ。すべての発表を表示していれば0', () => {
    expect(routineLeft(items, ALL)).toBe(1);
    expect(routineLeft(items, { ...ALL, type: 'news', query: '財務' })).toBe(1);
    expect(routineLeft(items, { ...ALL, type: 'law' })).toBe(0);
    expect(routineLeft(items, { ...ALL, showAll: true })).toBe(0);
    expect(routineLeft([], ALL)).toBe(0);
    // 一覧の件数と足すと、すべての発表を表示したときの件数
    for (const f of [ALL, { ...ALL, theme: 'other' as const }, { ...ALL, query: '財務' }]) expect(filterUpdates(items, f).length + routineLeft(items, f)).toBe(filterUpdates(items, { ...f, showAll: true }).length);
  });

  it('AIが整えた動きでも、題が発表元の題と同じなら、題はAIが書いたものではない', () => {
    const u = { title: '補正予算の概要', originalTitle: '補正予算の概要' };
    expect(aiTitle({ ...u, enriched: 'ai' })).toBe(false);
    expect(aiTitle({ ...u, title: '補正予算のあらまし', enriched: 'ai' })).toBe(true);
    expect(aiTitle({ title: u.title, enriched: 'ai' })).toBe(true);
    expect(aiTitle({ ...u, title: '補正予算のあらまし', enriched: 'rules' })).toBe(false);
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

  it('キーワードは「さがす」と同じ当て方：カタカナとひらがな、ほかの書き方（shared/words.ts）でも', () => {
    const u = update({ id: 'x', title: '障害者の雇用と、ものづくりの支援', ministry: '厚生労働省' });
    for (const q of ['モノヅクリ', '厚労省', '障がい者', '障がい者 厚労省']) expect(matchesQuery(u, q), q).toBe(true);
    for (const q of ['国交省', '障がい者 国交省']) expect(matchesQuery(u, q), q).toBe(false);
    // 関係のない語の途中は数えない
    const tokyo = update({ id: 'y', title: '東京都で地下水の調査を始めます', ministry: '環境省' });
    for (const q of ['京都', '下水']) expect(matchesQuery(tokyo, q), q).toBe(false);
    for (const q of ['東京都', '地下水', '東京']) expect(matchesQuery(tokyo, q), q).toBe(true);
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
    // 税の率などを変える法律（種類は「税」）も
    const tax = ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'];
    expect(isPassedLaw(update({ id: 'x', type: 'tax', stage: { steps: tax, index: 4, label: '成立' } }))).toBe(true);
    expect(isPassedLaw(update({ id: 'x', type: 'tax', stage: { steps: tax, index: 3, label: '国会審議' } }))).toBe(false);
    // 条約の公布（閣議案件の欄）は、法律ではない
    expect(isPassedLaw(update({ id: 'x', type: 'law', section: '公布（条約）', stage: { steps, index: 4, label: '公布' } }))).toBe(false);
    expect(isPassedLaw(update({ id: 'x', type: 'law', section: '公布（法律）', stage: { steps, index: 4, label: '公布' } }))).toBe(true);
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

  it('都道府県が並んだ記録（収集システムが縮めたものも）は、名前のあるものを1つずつに分ける。地域で絞ると、そのどれでも出る', () => {
    expect(areaNames('東京都・神奈川県')).toEqual(['東京都', '神奈川県']);
    expect(areaNames('北海道・宮城県・茨城県など15地域')).toEqual(['北海道', '宮城県', '茨城県']);
    expect(areaNames('東京都')).toEqual(['東京都']);
    // 「・」の入った1つの名前は、分けない
    expect(areaNames('関東・甲信越地方')).toEqual(['関東・甲信越地方']);
    expect(areaNames('指定なし')).toEqual(['指定なし']);
    expect(areaNames(null)).toEqual([]);
    const wide = [...list, g({ id: 'many', title: '15の地域の補助金', area: '北海道・宮城県・茨城県など15地域', end: '2026-12-25' })];
    expect(ids(filterJGrants(wide, { query: '', area: '宮城県' }, '2026-11-24'))).toEqual(['many']);
    expect(ids(filterJGrants(wide, { query: '', area: '北海道' }, '2026-11-24'))).toEqual(['many', 'two']);
    expect(ids(filterJGrants(wide, { query: '', area: '埼玉県' }, '2026-11-24'))).toEqual([]);
    expect(jgrantAreas(wide)).toEqual(['全国', '北海道', '青森県', '宮城県', '茨城県', '東京都', '大阪府', 'その他の地域']);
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

  it('たくさん並ぶとき、えらんだ地域（地方でもよい）の名前を前に出す。入っていなければ、もとの順のまま', () => {
    const many = '北海道、宮城県、茨城県、滋賀県、京都府、大阪府、福岡県';
    expect(areaLabel(many, 2, '京都府')).toBe('京都府、北海道、ほか5地域');
    expect(areaLabel(many, 2, '近畿')).toBe('滋賀県、京都府、ほか5地域');
    expect(areaLabel(many, 2, '東京都')).toBe('北海道、宮城県、ほか5地域');
    expect(areaLabel(many, 7, '福岡県')).toBe('福岡県、北海道、宮城県、茨城県、滋賀県、京都府、大阪府');
    expect(areaLabel('全国 / 京都府', 2, '京都府')).toBe('全国');
    // 名前の出るものと、出ない残り
    expect(areaSplit(many, 2, '京都府')).toEqual({ shown: ['京都府', '北海道'], rest: ['宮城県', '茨城県', '滋賀県', '大阪府', '福岡県'] });
    expect(areaSplit('全国 / 京都府')).toEqual({ shown: ['全国'], rest: ['京都府'] });
    expect(areaSplit('東京都')).toEqual({ shown: ['東京都'], rest: [] });
    expect(areaSplit(null)).toEqual({ shown: [], rest: [] });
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
    // 「さがす」と同じ当て方：カタカナとひらがな、ほかの書き方（shared/words.ts）でも
    const more = [g({ id: 'hire', title: '障害者の雇用促進補助金', end: '2027-01-29' }), g({ id: 'mono', title: 'ものづくり補助金', end: '2027-01-30' })];
    expect(ids(filterJGrants(more, { query: '障がい者', area: '' }, '2026-11-24'))).toEqual(['hire']);
    expect(ids(filterJGrants(more, { query: 'モノヅクリ', area: '' }, '2026-11-24'))).toEqual(['mono']);
    // 関係のない語の途中は数えない（「久留米市」の「米」）
    const rice = [g({ id: 'kurume', title: '久留米市小規模事業者の補助金', end: '2027-01-29' }), g({ id: 'rice', title: '米の生産の補助金', end: '2027-01-30' })];
    expect(ids(filterJGrants(rice, { query: '米', area: '' }, '2026-11-24'))).toEqual(['rice']);
  });

  it('公式の説明の日を締切にした補助金（told）：もとの文・読んだ日・Jグランツに載っている日を言う。ほかの補助金は null', () => {
    const told = { quote: '交付申請は令和８年12月28日（月）締め切りです。', read: '2026-12-24', listed: '2027-03-19' };
    expect(toldText({ told }, '2026-12-25')).toBe('Jグランツの説明の文に「交付申請は令和８年12月28日（月）締め切りです。」とあります（12月24日（木）に確認）。受付の終わりとして載っているのは、2027年3月19日（金）です。');
    // 年が変わっても、読んだ日と締切の年が分かる（docs/dates.md）
    expect(toldText({ told }, '2027-01-05')).toContain('（2026年12月24日（木）に確認）。受付の終わりとして載っているのは、3月19日（金）です。');
    // 載っている時刻も。その日の終わり・読めない時刻は、日付だけ
    expect(toldText({ told: { ...told, listedTime: '17:00' } }, '2026-12-25')).toContain('載っているのは、2027年3月19日（金）17時です。');
    expect(toldText({ told: { ...told, listedTime: '23:59' } }, '2026-12-25')).toContain('載っているのは、2027年3月19日（金）です。');
    expect(toldText({}, '2026-12-25')).toBeNull();
    // 受付は終わったと書いてあった窓口（載っている日が無い）は、締切を説明の日にしたのではない
    expect(toldText({ told: { quote: '本年度の支援申込受付は終了いたしました。', read: '2026-12-24' } }, '2026-12-25')).toBeNull();
  });

  it('公式の説明の文で、受付が終わったと分かった窓口（procedure と told）：もとの文と読んだ日。題で分かった窓口と、公募は null', () => {
    const told = { quote: '本年度の支援申込受付は終了いたしました。', read: '2026-12-24' };
    expect(shutText({ procedure: true, told }, '2026-12-25')).toBe('Jグランツの説明の文に「本年度の支援申込受付は終了いたしました。」とあります（12月24日（木）に確認）。');
    expect(shutText({ procedure: true }, '2026-12-25')).toBeNull();
    expect(shutText({ told }, '2026-12-25')).toBeNull();
  });

  it('新しい申請を受け付けていない窓口（procedure）は、受付中として並べず、数えない。締切を過ぎていないものの数だけを言う', () => {
    const procs = [
      g({ id: 'p-report', title: '［第十回］事業再構築補助金（交付申請等）', start: '2023-09-22', end: '2031-01-21', procedure: true }),
      g({ id: 'p-practice', title: '申請練習用補助金【補助金の支払いはありません】', end: '2030-03-31', procedure: true }),
      g({ id: 'p-done', title: '終わった実績報告', end: '2026-11-23', procedure: true })
    ];
    const all = [...list, ...procs];
    expect(ids(filterJGrants(all, { query: '', area: '' }, '2026-11-24'))).toEqual(['today', 'all', 'tokyo', 'soon', 'two']);
    expect(ids(filterJGrants(all, { query: '補助金', area: '全国' }, '2026-11-24'))).toEqual(['all']);
    expect(procs.map(x => jgrantPhase(x, '2026-11-24'))).toEqual(['procedure', 'procedure', 'procedure']);
    expect(ids(jgrantProcedures(all, '2026-11-24'))).toEqual(['p-report', 'p-practice']);
    expect(jgrantProcedures(list, '2026-11-24')).toEqual([]);
  });

  it('「ほかの地域」に出すのは、一覧に並ぶ補助金の地域だけ（除いた窓口・締切を過ぎた補助金だけの地域は、えらんでも0件になるので出さない）', () => {
    const all = [...list, g({ id: 'p-area', area: '岡山県', end: '2027-03-31', procedure: true }), g({ id: 'past-area', area: '徳島県', end: '2026-11-23' })];
    expect(jgrantAreas(all)).toEqual(expect.arrayContaining(['岡山県', '徳島県']));
    const offered = listedAreas(all, '2026-11-24');
    expect(offered).not.toContain('岡山県');
    expect(offered).not.toContain('徳島県');
    for (const area of offered) expect(filterJGrants(all, { query: '', area }, '2026-11-24').length, area).toBeGreaterThan(0);
    // 地方も同じ。ほかの言い方の地方（「首都圏」）で絞って開いたときは、それも（欄に、いまえらんでいるものが出るように）
    expect(listedRegions(all, '2026-11-24')).toEqual(['東北', '関東', '近畿']);
    for (const area of ['首都圏', '九州']) expect(listedRegions(all, '2026-11-24', area), area).toEqual(['東北', '関東', '近畿', area]);
    for (const area of ['', '近畿', '大阪府', '全国', 'その他の地域']) expect(listedRegions(all, '2026-11-24', area), area).toEqual(['東北', '関東', '近畿']);
  });

  it('地方の名前で絞ると、その中のどれかの都道府県が対象のもの。全国が対象のものは入れない（「全国だけ」で見る）', () => {
    const wide = [...list, g({ id: 'many', title: '15の地域の補助金', area: '北海道・宮城県・茨城県など15地域', end: '2026-12-25' })];
    const by = (area: string, query = ''): string[] => ids(filterJGrants(wide, { query, area }, '2026-11-24'));
    expect(by('東北')).toEqual(['many', 'two']);
    expect(by('関東')).toEqual(expect.arrayContaining(['tokyo', 'many']));
    expect(by('関西')).toEqual(['today']);
    expect(by('近畿地方')).toEqual(by('関西'));
    expect(by('四国')).toEqual([]);
    expect(by('東北', '15の地域')).toEqual(['many']);
  });

  it('締切の書き方（grantUntil）：日付と残りの日数。きょうから10年より先の仮の締切は「定めなし」と記載の日付で、あと何日かを数えない', () => {
    const today = '2026-12-17';
    expect(grantUntil('2026-12-25', today)).toBe('12月25日（金）・あと8日');
    expect(grantUntil('2027-01-22', today)).toBe('2027年1月22日（金）・あと36日');
    expect(grantUntil('2026-12-17', today)).toBe('12月17日（木）・きょうまで');
    // 2026年12月の記録にある、遠い仮の締切（data/programs/jgrants.json）
    expect(grantUntil('2124-03-31', today)).toBe('定めなし（Jグランツの記載は2124年3月31日（金））');
    expect(grantUntil('2042-05-07', today)).toBe('定めなし（Jグランツの記載は2042年5月7日（水））');
    // 過ぎた締切・締切の無いもの・日付として読めないものは null
    expect(grantUntil('2026-12-16', today)).toBeNull();
    expect(grantUntil(null, today)).toBeNull();
    expect(grantUntil('12月中', today)).toBeNull();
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
      time: '',
      left: 11,
      word: '公募中',
      line: '締切 12月15日（火）・あと11日',
      short: '公募中・12月15日（火）まで',
      note: '公募中・12月15日（火）まで',
      sentence: '公募は12月15日（火）まで（あと11日）です。'
    });
    expect(callState(pc, '2026-12-18')).toEqual({
      kind: 'comment',
      phase: 'open',
      deadline: '2026-12-18',
      time: '',
      left: 0,
      word: '意見募集中',
      line: '締切 12月18日（金）・きょうまで',
      short: '意見募集中・きょうまで',
      note: '意見募集中・きょうまで',
      sentence: '意見募集は、きょう12月18日（金）までです。'
    });
    expect(stageText(pc, '2026-12-04')).toBe('意見募集中・12月18日（金）まで');
  });

  it('締切を過ぎたら、終わったことと、その日。「受付中」「公募中」「意見募集中」とは言わない', () => {
    const g = callState(grant, '2026-12-16');
    expect(g).toEqual({
      kind: 'call',
      phase: 'closed',
      deadline: '2026-12-15',
      time: '',
      left: -1,
      word: '公募は終了',
      line: '12月15日（火）で締め切られました',
      short: '公募は12月15日（火）で終了',
      note: '公募は12月15日（火）で終了',
      sentence: '公募は12月15日（火）で締め切られました。'
    });
    const p = callState(pc, '2027-02-04');
    expect(p).toMatchObject({ phase: 'closed', word: '意見募集は終了', line: '2026年12月18日（金）で締め切られました', short: '意見募集は2026年12月18日（金）で終了' });
    for (const s of [g, p]) expect(`${s?.word} ${s?.line} ${s?.short} ${s?.note} ${s?.sentence}`).not.toMatch(/受付中|公募中|募集中/);
    expect(stageText(grant, '2026-12-16')).toBe('公募は12月15日（火）で終了');
    expect(stageText(pc, '2026-12-19')).toBe('意見募集は12月18日（金）で終了');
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
        time: '',
        left: 12,
        word: '公募中',
        line: '締切 12月15日（火）・あと12日',
        short: '公募中・12月15日（火）まで・事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）',
        note: '公募中・12月15日（火）まで・事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）',
        sentence: '公募は12月15日（火）まで（あと12日）です。事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）です。',
        cut: { prog: 'jizoku-p', passed: null, next: { what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04', left: 1 }, word: null }
      });
    });

    it('その日：まだ間に合う（「きょう12月4日（金）まで」）', () => {
      const s = callState(call, '2026-12-04', prog);
      expect(s).toMatchObject({ word: '公募中', short: '公募中・12月15日（火）まで・事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで', cut: { passed: null, next: { left: 0 }, word: null } });
      expect(s?.sentence).toBe('公募は12月15日（火）まで（あと11日）です。事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）までです。');
    });

    it('次の日：印のことばは公式の「公募中」のまま、横に「依頼済みの人だけ」（制度をさがすと同じことば）。文では、締め切られたことと、依頼した人だけ', () => {
      const s = callState(call, '2026-12-05', prog);
      expect(s).toEqual({
        kind: 'call',
        phase: 'open',
        deadline: '2026-12-15',
        time: '',
        left: 10,
        word: '公募中',
        line: '締切 12月15日（火）・あと10日',
        short: '公募中・12月15日（火）まで・依頼済みの人だけ',
        note: '公募中・12月15日（火）まで・依頼済みの人だけ',
        sentence: '公募は12月15日（火）まで（あと10日）です。事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが申請できます。',
        cut: { prog: 'jizoku-p', passed: { what: '事業支援計画書（様式4）の発行依頼', date: '2026-12-04' }, next: null, word: '依頼済みの人だけ' }
      });
      expect(stageText(call, '2026-12-05', prog)).toBe('公募中・12月15日（火）まで・依頼済みの人だけ');
      // 制度を渡さなければ、これまでどおり（動きだけでは、期限は分からない）
      expect(stageText(call, '2026-12-05')).toBe('公募中・12月15日（火）まで');
    });

    it('締切を過ぎたら、公募の終わりだけを言う。期限の無い制度、意見募集には足さない', () => {
      expect(callState(call, '2026-12-16', prog)).toMatchObject({ phase: 'closed', word: '公募は終了', short: '公募は12月15日（火）で終了' });
      expect(callState(call, '2026-12-16', prog)?.cut).toBeUndefined();
      expect(callState(call, '2026-12-05', program({ id: 'p', status: 'open', deadline: '2026-12-15' }))?.cut).toBeUndefined();
      expect(callState(pc, '2026-12-05', prog)).toMatchObject({ short: '意見募集中・12月18日（金）まで' });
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

      it('行の言い方：手順の期限の前の日も、あとの日も、公募中と締切だけ（「依頼済みの人だけ」と言わない）', () => {
        for (const day of ['2026-12-03', '2026-12-04', '2026-12-05']) {
          const s = callState(next, day, callProgram(next, s2));
          expect(s?.cut, day).toBeUndefined();
          expect(s?.short, day).toBe('公募中・2027年2月27日（土）まで');
          expect(s?.sentence, day).not.toContain('様式4');
        }
        // 制度を渡されても、締切がちがえば言わない（callCut が、同じ回かを見る）
        expect(callState(next, '2026-12-05', tsujo)?.short).toBe('公募中・2027年2月27日（土）まで');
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
        expect(matterCall(m, upById, '2026-12-05', u => callProgram(u, s2))).toMatchObject({ short: '公募中・2027年2月27日（土）まで' });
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

    it('前の日・その日・次の日：政策の動きの行と同じ（callState と同じことば）', () => {
      for (const day of ['2026-12-03', '2026-12-04', '2026-12-05']) expect(matterCall(m, upById, day, progOf), day).toEqual(callState(call, day, prog));
      expect(matterCall(m, upById, '2026-12-03', progOf)?.short).toBe('公募中・12月15日（火）まで・事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）');
      expect(matterCall(m, upById, '2026-12-04', progOf)?.note).toBe('公募中・12月15日（火）まで・事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで');
      const after = matterCall(m, upById, '2026-12-05', progOf);
      expect(after).toMatchObject({ word: '公募中', short: '公募中・12月15日（火）まで・依頼済みの人だけ', cut: { prog: 'jizoku-p', word: '依頼済みの人だけ' } });
      expect(after?.sentence).toBe('公募は12月15日（火）まで（あと10日）です。事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが申請できます。');
      expect(cutText(after?.cut ?? { prog: '', passed: null, next: null, word: null }, '2026-12-05')).toBe('依頼済みの人だけ');
    });

    it('制度を渡さなければ、これまでどおり（公募中と締切だけ）', () => {
      expect(matterCall(m, upById, '2026-12-05')?.short).toBe('公募中・12月15日（火）まで');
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

describe('案件のいまの段階（matterStage）：どの画面・答えも、この読み方とことば', () => {
  const BUDGET = ['概算要求', '政府案', '国会審議', '成立'];
  const CALL_STEPS = ['予告', '公募中', '審査', '採択'];
  // 令和9年度予算と同じ形：概算要求に着いた（cur 0）。政府案へ向けた動き（編成の基本方針など）は、政府案の段階に置いてある
  const u = update({ id: 'mof:kihon', date: '2026-12-04', stage: { steps: BUDGET, index: 1, label: '政府案を編成中' } });
  const r9 = matter({
    id: 'm:r9',
    steps: BUDGET,
    cur: 0,
    events: [
      { date: '2026-08-29', at: 0, text: '概算要求の公表' },
      { date: '2026-11-21', at: 0, text: '概算要求の資料の追加' },
      { date: '2026-12-02', at: 1, text: '編成の基本方針の案' },
      { date: '2026-12-04', at: 1, text: '編成の基本方針', updateId: 'mof:kihon' }
    ],
    updateIds: ['mof:kihon']
  });
  const upById = new Map([[u.id, u]]);

  it('cur は着いた段階。それより先に出来事があれば、そこを進めている段階（toward）として、そこに立つ。ことばは、その段階の動きの呼び名', () => {
    const st = matterStage(r9, upById);
    expect(st).toMatchObject({ n: 4, reached: 0, toward: 1, at: 1, word: '政府案を編成中' });
    // 着いた日は、その段階のいちばん古い出来事の日。着いていない段階には着いた日を置かない
    expect(st?.reachedOn).toEqual([{ date: '2026-08-29', idx: 0 }, null, null, null]);
    // いま立っている段階の、いちばん新しい動き（着いた日とは別に「最新」として出す）
    expect(st?.latest).toEqual({ date: '2026-12-04', idx: 3 });
    expect(matterStageWord(r9, upById)).toBe('政府案を編成中');
  });

  it('進めている段階の呼び名が段階の名前だけなら「…に向けて進行中」（着いたようには言わない）', () => {
    expect(matterStage(r9, new Map())?.word).toBe('政府案に向けて進行中');
    // ほかの段階の動き（段階の名前がちがう）の呼び名は使わない
    const other = update({ id: 'mof:kihon', stage: { steps: ['編成を指示', '政府案を決定'], index: 1, label: '政府案を決定' } });
    expect(matterStage(r9, new Map([[other.id, other]]))?.word).toBe('政府案に向けて進行中');
  });

  it('先の段階に出来事が無ければ、着いた段階に立つ。ことばは、その段階の動きの呼び名か段階の名前。最新は、着いた日と別の日の動きがあるときだけ', () => {
    const law = matter({
      id: 'gian:1',
      steps: ['閣議決定', '国会審議', '成立'],
      cur: 1,
      events: [
        { date: '2026-11-10', at: 0, text: '閣議決定' },
        { date: '2026-11-20', at: 1, text: '衆議院で審議中' },
        { date: '2026-12-03', at: 1, text: '参議院で審議中', updateId: 'gian:1' }
      ]
    });
    const bill = update({ id: 'gian:1', date: '2026-12-03', stage: { steps: ['閣議決定', '国会審議', '成立'], index: 1, label: '参議院で審議中' } });
    const st = matterStage(law, new Map([[bill.id, bill]]));
    expect(st).toMatchObject({ reached: 1, toward: null, at: 1, word: '参議院で審議中', latest: { date: '2026-12-03', idx: 2 } });
    expect(st?.reachedOn).toEqual([{ date: '2026-11-10', idx: 0 }, { date: '2026-11-20', idx: 1 }, null]);
    expect(matterStage(law, new Map())?.word).toBe('国会審議');
    const one = matter({ id: 'x', steps: ['検討', '決定'], cur: 1, events: [{ date: '2026-12-01', at: 1, text: '決定' }] });
    expect(matterStage(one, new Map())).toMatchObject({ at: 1, word: '決定', latest: null });
    // cur がはみ出していても、段階の中に収める。公募は状態を言わない呼び名
    expect(matterStage(matter({ id: 'g', steps: ['予告', '公募中', '審査'], cur: 1, events: [] }), new Map())?.word).toBe('公募');
    expect(matterStage(matter({ id: 'h', steps: ['a', 'b'], cur: 9, events: [] }), new Map())).toMatchObject({ reached: 1, at: 1 });
  });

  it('衆議院から参議院へ進んだ法案：進んだ日は「国会審議」の日（提出の日）。ことばの「参議院で審議中」は、その日の上に置かず分けて出す（apart）', () => {
    // 独立行政法人エネルギー・金属鉱物資源機構法の一部を改正する法律案（gian:kaku-222-13）と同じ形：どの出来事も国会審議の段階
    const steps = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const bill = matter({
      id: 'gian:kaku-1',
      steps,
      cur: 2,
      events: [
        { date: '2026-10-13', at: 2, text: '提出' },
        { date: '2026-11-12', at: 2, text: '衆議院の経済産業委員会に付託' },
        { date: '2026-11-24', at: 2, text: '衆議院で可決' },
        { date: '2026-12-02', at: 2, text: '参議院の経済産業委員会に付託' }
      ],
      updateIds: ['gian:kaku-1']
    });
    const own = update({ id: 'gian:kaku-1', date: '2026-12-02', stage: { steps, index: 2, label: '参議院で審議中' } });
    const st = matterStage(bill, new Map([[own.id, own]]));
    expect(st).toMatchObject({ reached: 2, toward: null, at: 2, word: '参議院で審議中', step: '国会審議', apart: true });
    // 進んだ日は国会審議に進んだ日（提出）。参議院へ移った日ではない。いちばん新しい動き（参議院の委員会に付託）は「最新」
    expect(st?.reachedOn[2]).toEqual({ date: '2026-10-13', idx: 0 });
    expect(st?.latest).toEqual({ date: '2026-12-02', idx: 3 });
    // ことばが段階の名前と同じなら分けない（「国会審議」）。進んだ日の無い段階（進めている段階）でも分けない
    expect(matterStage(bill, new Map())).toMatchObject({ word: '国会審議', step: '国会審議', apart: false });
    expect(matterStage(r9, upById)).toMatchObject({ word: '政府案を編成中', step: '政府案', apart: false });
    // 公布まで進んだ法案：ことばは段階の名前そのもの
    const done = matter({ id: 'gian:kaku-2', steps, cur: 4, events: [{ date: '2026-10-23', at: 2, text: '提出' }, { date: '2026-11-25', at: 3, text: '参議院で可決し、成立' }, { date: '2026-12-02', at: 4, text: '公布' }] });
    expect(matterStage(done, new Map())).toMatchObject({ word: '公布', step: '公布', apart: false, latest: null });
  });

  it('段階の無い案件（段階の情報の無い発表1件から作ったもの）は null。代わりに、発表の日と、段階の情報が無いことを言う', () => {
    expect(matterStage(matter({ id: 'mof:1', steps: [], events: [{ date: '2026-12-04', at: 0, text: '発表' }] }), new Map())).toBeNull();
    expect(matterStageWord(matter({ id: 'mof:1', steps: [] }), new Map())).toBeNull();
    expect(noStageText({ updatedAt: '2026-12-04' }, '2026-12-09')).toBe('12月4日（金）の発表です。段階の情報はありません。');
  });

  it('案件のファイルが届いていない・読めなかったあいだ（unsure）は、記録の有無が分からないことを付ける。ことばと位置は変えない', () => {
    expect(updateStage(u, null, true)).toEqual({ n: 4, reached: 1, at: 1, word: '政府案を編成中', unsure: true });
    expect(updateStage(u, null, false)).toEqual({ n: 4, reached: 1, at: 1, word: '政府案を編成中' });
  });

  it('政策の動きの段階（updateStage）：行の印と開いた中の段階の線のことばは、データの呼び名。公募は「公募」。段階の無い動きは null', () => {
    expect(updateStage(u)).toEqual({ n: 4, reached: 1, at: 1, word: '政府案を編成中' });
    expect(updateStage(update({ id: 'k', stage: { steps: ['閣議決定', '国会審議', '成立'], index: 0, label: '' } }))).toEqual({ n: 3, reached: 0, at: 0, word: '閣議決定' });
    expect(updateStage(update({ id: 'g', stage: { steps: CALL_STEPS, index: 1, label: '公募中' } }))?.word).toBe('公募');
    expect(updateStage(update({ id: 'n' }))).toBeNull();
    expect(updateStage(update({ id: 'e', stage: { steps: [], index: 0, label: '' } }))).toBeNull();
  });

  it('動きが属する案件が、その段階にまだ着いていなければ、案件の段階の線と同じく進めているところ（着いた段階は案件の cur）', () => {
    const steps = u.stage!.steps;
    // 令和9年度予算：案件は「概算要求」に着いたところ。動きは「政府案」の段階で、ことばは「政府案を編成中」
    expect(updateStage(u, { steps, cur: 0 })).toEqual({ n: 4, reached: 0, at: 1, word: '政府案を編成中' });
    // 呼び名が段階の名前だけなら「…に向けて進行中」（着いたように読ませない）
    const bare = update({ id: 'b', stage: { steps, index: 1, label: '' } });
    expect(updateStage(bare, { steps, cur: 0 })).toEqual({ n: 4, reached: 0, at: 1, word: '政府案に向けて進行中' });
    // 案件がその段階に着いている・先にいる・段階の並びがちがう・案件が無いときは、動きの段階のまま
    expect(updateStage(bare, { steps, cur: 1 })).toEqual({ n: 4, reached: 1, at: 1, word: '政府案' });
    expect(updateStage(bare, { steps, cur: 3 })).toEqual({ n: 4, reached: 1, at: 1, word: '政府案' });
    expect(updateStage(bare, { steps: ['a', 'b', 'c', 'd'], cur: 0 })).toEqual({ n: 4, reached: 1, at: 1, word: '政府案' });
    expect(updateStage(bare, null)).toEqual({ n: 4, reached: 1, at: 1, word: '政府案' });
    // 国会の議案の案件より先に進んだ、人が書いた動き（「…法律が施行」。収集は、まだ公布まで）：書いたままの段階（docs/derive.md の「先に進んでいる」）
    const LAW = ['検討会', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const ahead = update({ id: 'curated:stat', type: 'law', stage: { steps: LAW, index: 5, label: '施行' } });
    expect(updateStage(ahead, { steps: LAW, cur: 4, origin: 'bill' })).toEqual({ n: 6, reached: 5, at: 5, word: '施行' });
    expect(updateStage(ahead, { steps: LAW, cur: 4, origin: 'curated' })).toEqual({ n: 6, reached: 4, at: 5, word: '施行に向けて進行中' });
  });

  // 消費税の法律案（gian:shu-222-1）と同じ形：議員が提出した税の法案。衆議院で否決され、一覧の審議状況は「本院議了」。
  // 案件は議員の法案の並び（閣議決定なし）に置き直してあり、動き（updates/latest.json）は前の並びのまま
  const TAX = ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'];
  const MEMBER_TAX = ['国会審議', '成立', '施行'];
  const rejectedItem = update({ id: 'gian:shu-222-1', date: '2026-11-06', type: 'tax', stage: { steps: TAX, index: 3, label: '本院議了' } });
  const rejected = matter({
    id: 'gian:shu-222-1',
    type: 'tax',
    steps: MEMBER_TAX,
    cur: 0,
    origin: 'bill',
    stop: '本院議了',
    events: [
      { date: '2026-10-09', at: 0, text: '提出' },
      { date: '2026-11-06', at: 0, text: '衆議院で否決' }
    ],
    updateIds: ['gian:shu-222-1']
  });

  it('審議が止まった案件（matterStop）：止まった印のことばと、止まったことを記録した出来事。印が無ければ、国会の議案の案件は、いちばん新しい出来事の文で読む', () => {
    expect(matterStop(rejected)).toEqual({ label: '本院議了', idx: 1 });
    // 止まったことを記録した出来事が無い（撤回した日の出来事が無い）ときは、印のことばだけ
    expect(matterStop({ stop: '撤回', origin: 'bill', events: [{ date: '2026-10-09', at: 0, text: '提出' }] })).toEqual({ label: '撤回', idx: null });
    // 印の無い前のファイルの議案：いちばん新しい出来事の文のことば（同じ日なら、あとの出来事）
    expect(matterStop({ origin: 'bill', events: rejected.events })).toEqual({ label: '否決', idx: 1 });
    expect(matterStop({ origin: 'bill', events: [{ date: '2026-11-06', at: 0, text: '衆議院で審議未了' }, { date: '2026-10-09', at: 0, text: '提出' }] })).toEqual({ label: '未了', idx: 0 });
    // 前の院で否決されても、そのあと成立した法案や、動いている法案は、止まっていない
    expect(matterStop({ origin: 'bill', events: [{ date: '2026-11-06', at: 0, text: '参議院で否決' }, { date: '2026-11-20', at: 1, text: '衆議院で再可決し、成立' }] })).toBeNull();
    expect(matterStop({ origin: 'bill', events: [{ date: '2026-10-09', at: 0, text: '提出' }] })).toBeNull();
  });

  it('一覧で成立した法案は、いちばん新しい出来事が「参議院で否決」でも、止まったとは読まない（衆議院の再可決で成立し、その日がまだ記録に無い）', () => {
    const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const own = update({ id: 'gian:kaku-222-37', date: '2026-12-03', type: 'law', stage: { steps: LAW, index: 3, label: '成立' } });
    const m = matter({
      id: own.id, type: 'law', steps: LAW, cur: 3, origin: 'bill', updateIds: [own.id],
      events: [{ date: '2026-10-23', at: 2, text: '提出' }, { date: '2026-11-17', at: 2, text: '衆議院で可決' }, { date: '2026-12-03', at: 2, text: '参議院で否決' }]
    });
    expect(matterStop(m)).toBeNull();
    expect(matterStage(m, new Map([[own.id, own]]))).toMatchObject({ reached: 3, at: 3, word: '成立', stopped: false, undated: true });
    expect(updateStage(own, m)).toEqual({ n: 6, reached: 3, at: 3, word: '成立', undated: true, recorded: [false, false, true, false, false, false] });
    // まだ成立していない（一覧も国会審議のまま）なら、否決で止まったと読む。止まった印は、どの段階でも読む
    expect(matterStop({ ...m, cur: 2 })).toEqual({ label: '否決', idx: 2 });
    expect(matterStop({ ...m, stop: '撤回' })?.label).toBe('撤回');
  });

  it('税の法案（段階に「公布」が無い）：成立の段階に置いた公布の記録は、成立した日ではない。成立させた議決の日が記録に無ければ、成立に進んだ日は出さない', () => {
    const own = update({ id: 'gian:shu-222-32', date: '2026-12-11', type: 'tax', stage: { steps: MEMBER_TAX, index: 1, label: '公布' } });
    const submitted = { date: '2026-10-20', at: 0, text: '提出' };
    const promulgated = { date: '2026-12-11', at: 1, text: '公布（法律第97号）' };
    const m = matter({ id: own.id, type: 'tax', steps: MEMBER_TAX, cur: 1, origin: 'bill', updateIds: [own.id], events: [submitted, promulgated] });
    const st = matterStage(m, new Map([[own.id, own]]));
    expect(st?.reachedOn).toEqual([{ date: '2026-10-20', idx: 0 }, null, null]);
    expect(st).toMatchObject({ word: '公布', latest: { date: '2026-12-11', idx: 1 }, undated: false });
    // 成立させた議決の日が記録にあれば、それが成立に進んだ日。公布の日は、いちばん新しい動き
    const passed = { date: '2026-12-04', at: 1, text: '参議院で可決し、成立' };
    const both = matterStage({ ...m, events: [submitted, passed, promulgated] }, new Map([[own.id, own]]));
    expect(both?.reachedOn[1]).toEqual({ date: '2026-12-04', idx: 1 });
    expect(both?.latest).toEqual({ date: '2026-12-11', idx: 2 });
  });

  it('審議が止まった案件の段階：止まった段階のことばは、止まったことを記録した出来事（「衆議院で否決」。「本院議了」ではない）。先の段階へ進めているところとしては描かない', () => {
    const st = matterStage(rejected, new Map([[rejectedItem.id, rejectedItem]]));
    expect(st).toMatchObject({ n: 3, reached: 0, toward: null, at: 0, word: '衆議院で否決', step: '国会審議', apart: true, stopped: true, latest: { date: '2026-11-06', idx: 1 } });
    expect(st?.reachedOn).toEqual([{ date: '2026-10-09', idx: 0 }, null, null]);
    // 印の無い前のファイル（前の並びのまま）でも、同じことば
    const old: Matter = { ...rejected, steps: TAX, cur: 3, events: rejected.events.map(e => ({ ...e, at: 3 })) };
    delete old.stop;
    expect(matterStage(old, new Map([[rejectedItem.id, rejectedItem]]))).toMatchObject({ at: 3, word: '衆議院で否決', stopped: true });
    // 先の段階に出来事が置かれていても、止まった案件は進めているところにしない
    const ahead = matter({ ...rejected, events: [...rejected.events, { date: '2026-11-07', at: 1, text: '参議院に送付' }] });
    expect(matterStage(ahead, new Map())).toMatchObject({ toward: null, at: 0, stopped: true });
    // 動いている案件は stopped が false
    expect(matterStage(r9, upById)?.stopped).toBe(false);
  });

  it('参議院で否決（「参議院議了」）・「議決不要」で止まった議員の法案：ことばは止まったことを記録した出来事。動きの行も同じ', () => {
    const MEMBER_LAW = ['国会審議', '成立', '公布', '施行'];
    const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    for (const [stop, text, steps, old] of [
      ['参議院議了', '参議院で否決', MEMBER_LAW, LAW],
      ['議決不要', '参議院で議決不要', MEMBER_TAX, TAX]
    ] as const) {
      const item = update({ id: 'gian:san-222-9', date: '2026-12-14', stage: { steps: old, index: old.indexOf('国会審議'), label: stop } });
      const m = matter({ id: item.id, steps, cur: 0, origin: 'bill', stop, events: [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text }], updateIds: [item.id] });
      expect(matterStage(m, new Map([[item.id, item]])), stop).toMatchObject({ at: 0, toward: null, word: text, stopped: true });
      expect(updateStage(item, m)?.word, stop).toBe(text);
      // 印の無い前のファイルでも
      const { stop: _s, ...plain } = m;
      expect(matterStage(plain, new Map([[item.id, item]]))?.word, stop).toBe(text);
      expect(updateStage(item, plain)?.word, stop).toBe(text);
    }
  });

  it('人が定義した案件（origin が curated）は、出来事の文に「否決」「未了」などがあっても、止まったとは読まない（出来事の文には、集めた発表の題も入る）。止まった印があれば読む', () => {
    // 第2次補正予算と同じ形：国会に提出したあと、予算委員会で野党の組み替え動議が否決されたという発表が、いちばん新しい出来事として加わった
    const hosei = matter({
      id: 'm:r8-hosei2',
      cur: 2,
      events: [
        { date: '2026-11-24', at: 0, text: '首相が編成を指示' },
        { date: '2026-12-05', at: 1, text: '第2次補正予算案を閣議決定' },
        { date: '2026-12-09', at: 2, text: '第2次補正予算案を国会に提出' },
        { date: '2026-12-16', at: 2, text: '参院予算委、野党の組み替え動議を否決' }
      ]
    });
    expect(hosei.origin).toBe('curated');
    expect(matterStop(hosei)).toBeNull();
    // いまの段階のことばは段階の名前のまま（発表の題「…を否決」を、止まったことを記録した出来事として出さない）。止まった形にもしない
    expect(matterStage(hosei, new Map())).toMatchObject({ at: 2, toward: null, word: '国会に提出', stopped: false });
    // 先の段階へ向けた出来事のある案件（令和9年度予算と同じ形。基本方針の発表は、政府案の段階に置く）も、進めているところのまま。属する動きの行も同じ
    const voted = { ...r9, events: [...r9.events, { date: '2026-12-08', at: 1, text: '予算編成の基本方針の見直しを求める野党の動議を否決' }] };
    expect(matterStage(voted, upById)).toMatchObject({ reached: 0, toward: 1, at: 1, word: '政府案を編成中', stopped: false });
    expect(updateStage(u, voted)).toEqual({ n: 4, reached: 0, at: 1, word: '政府案を編成中', recorded: [true, true, false, false] });
    // 同じ出来事の並びでも、国会の議案の案件なら、印の無い前のファイルとして、いちばん新しい出来事の文で読む
    expect(matterStop({ ...hosei, origin: 'bill' })).toEqual({ label: '否決', idx: 3 });
    // 止まった印は、どの案件でも読む
    expect(matterStop({ ...hosei, stop: '撤回' })?.label).toBe('撤回');
  });

  it('止まった法案の審議状況のことばの並びは、収集システムとAIのサーバーと同じ（閉会中審査は入れない）', () => {
    const src = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    const of = (text: string): string | undefined => /\bSTOPPED = (\/.+\/);/.exec(text)?.[1];
    expect(of(src('../../../collector/src/derive/matters.ts'))).toBe(String(STOPPED));
    expect(of(src('../../../server/src/tools.ts'))).toBe(String(STOPPED));
    for (const w of ['撤回', '未了', '否決', '廃案', '本院議了', '参議院議了', '議決不要']) expect(STOPPED.test(w), w).toBe(true);
    for (const w of ['衆議院で閉会中審査', '参議院で閉会中審査', '参議院で審議中', '成立']) expect(STOPPED.test(w), w).toBe(false);
  });

  it('議員が提出した法案の案件（閣議決定のない並び）でも、前の並びのままの動きの呼び名を、段階の名前で引く', () => {
    const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const MEMBER_LAW = ['国会審議', '成立', '公布', '施行'];
    const own = update({ id: 'gian:shu-222-6', date: '2026-11-20', stage: { steps: LAW, index: 2, label: '参議院で審議中' } });
    const m = matter({ id: 'gian:shu-222-6', type: 'law', steps: MEMBER_LAW, cur: 0, events: [{ date: '2026-10-09', at: 0, text: '提出' }, { date: '2026-11-20', at: 0, text: '衆議院で可決' }], updateIds: [own.id] });
    const st = matterStage(m, new Map([[own.id, own]]));
    expect(st).toMatchObject({ n: 4, reached: 0, at: 0, word: '参議院で審議中', step: '国会審議', apart: true, stopped: false });
    expect(m.steps.map(stepLabel)).not.toContain('閣議決定');
  });

  it('いまの段階の日付が記録に無い（undated）：記録に出来事があるのに、いまの段階に置いた出来事が無い案件と、その案件そのものの動き。ほかの成立した法案は付かない', () => {
    // 衆法 第222回国会 6 の形（2026-12-17 の保存データ）：一覧は「成立」、出来事は提出・衆議院で可決・参議院の委員会に付託まで
    const MEMBER_LAW = ['国会審議', '成立', '公布', '施行'];
    const own = update({ id: 'gian:shu-222-6', date: '2026-12-01', type: 'law', stage: { steps: MEMBER_LAW, index: 1, label: '成立' } });
    const events = [
      { date: '2026-11-26', at: 0, text: '提出' },
      { date: '2026-12-01', at: 0, text: '衆議院で可決' },
      { date: '2026-12-03', at: 0, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }
    ];
    const undated = matter({ id: own.id, type: 'law', steps: MEMBER_LAW, cur: 1, events, updateIds: [own.id], origin: 'bill', updatedAt: '2026-12-03' });
    expect(matterStage(undated, new Map([[own.id, own]]))).toMatchObject({ n: 4, reached: 1, toward: null, at: 1, word: '成立', stopped: false, undated: true });
    expect(updateStage(own, undated)).toEqual({ n: 4, reached: 1, at: 1, word: '成立', undated: true, recorded: [true, false, false, false] });
    expect(lastRecorded(undated.events)).toBe('2026-12-03');
    expect(lastRecorded([])).toBeNull();
    // 成立させた議決の日がある法案（参議院で可決し、成立）は付かない（行の日付は、これまでどおり出来事の日）
    const dated = { ...undated, events: [...events, { date: '2026-12-09', at: 1, text: '参議院で可決し、成立' }], updatedAt: '2026-12-09' };
    expect(matterStage(dated, new Map([[own.id, own]]))?.undated).toBe(false);
    const ownLater: UpdateItem = { ...own, date: '2026-12-09' };
    expect(updateStage(ownLater, dated)).toEqual({ n: 4, reached: 1, at: 1, word: '成立', recorded: [true, true, false, false] });
    // 出来事の無い案件・進めている段階（そこには出来事がある）・審議が止まった案件は付かない
    expect(matterStage({ ...undated, events: [] }, new Map())?.undated).toBe(false);
    expect(matterStage(r9, upById)?.undated).toBe(false);
    expect(matterStage(rejected, new Map([[rejectedItem.id, rejectedItem]]))?.undated).toBe(false);
    // 案件にひも付いた、ほかの id の発表は、その発表の日なので付けない。案件が無い・出来事の無い案件でも付けない
    const linked = update({ id: 'mlit:1', date: '2026-12-10', stage: { steps: MEMBER_LAW, index: 1, label: '成立' } });
    const both: Matter = { ...undated, updateIds: [own.id, linked.id] };
    expect(updateStage(linked, both)).toEqual({ n: 4, reached: 1, at: 1, word: '成立', recorded: [true, false, false, false] });
    expect(updateStage(own, null)).toEqual({ n: 4, reached: 1, at: 1, word: '成立' });
    expect(updateStage(own, { ...undated, events: [] })).toEqual({ n: 4, reached: 1, at: 1, word: '成立' });
  });

  it('閣議で公布を決めたこと（CABINET_PROMULGATION）は、成立の段階の記録だが、成立した日ではない：進んだ日にも、いまの段階の日にもしない', () => {
    // 衆法 第222回国会 6 の形（reclassify のあとの保存データ）：一覧は「成立」、成立させた議決の日は記録に無く、成立の段階には 12月11日の閣議で公布を決めたことだけ
    const MEMBER_LAW = ['国会審議', '成立', '公布', '施行'];
    const own = update({ id: 'gian:shu-222-6', date: '2026-12-11', type: 'law', stage: { steps: MEMBER_LAW, index: 1, label: '成立' } });
    const deliberation = [
      { date: '2026-11-26', at: 0, text: '提出' },
      { date: '2026-12-01', at: 0, text: '衆議院で可決' },
      { date: '2026-12-03', at: 0, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }
    ];
    const decided = { date: '2026-12-11', at: 1, text: CABINET_PROMULGATION };
    expect(CABINET_PROMULGATION).toBe('閣議で公布を決定');
    expect([marksStep(decided), marksStep(deliberation[0]!)]).toEqual([false, true]);
    const m = matter({ id: own.id, type: 'law', steps: MEMBER_LAW, cur: 1, events: [...deliberation, decided], updateIds: [own.id], origin: 'bill', updatedAt: '2026-12-11' });
    const st = matterStage(m, new Map([[own.id, own]]));
    // 成立に進んだ日は記録に無い（閣議の日を成立した日として出さない）。いちばん新しい動きは閣議の日で、行の日付は「最後の記録」の日（12月11日）と「日付は未記録」
    expect(st?.reachedOn[1]).toBeNull();
    expect(st?.latest).toEqual({ date: '2026-12-11', idx: 3 });
    expect(st?.undated).toBe(true);
    // 成立の段階に記録はある（閣議が、成立した法律として公布を決めた）
    expect(st?.recorded).toEqual([true, true, false, false]);
    expect(updateStage(own, m)).toEqual({ n: 4, reached: 1, at: 1, word: '成立', undated: true, recorded: [true, true, false, false] });
    expect(lastRecorded(m.events)).toBe('2026-12-11');
    // 成立させた議決の日が記録にあれば、それが成立に進んだ日。閣議の日は、いちばん新しい動き
    const passed = { date: '2026-12-09', at: 1, text: '参議院で可決し、成立' };
    const both = matter({ ...m, events: [...deliberation, passed, decided] });
    const st2 = matterStage(both, new Map([[own.id, own]]));
    expect(st2?.reachedOn[1]).toEqual({ date: '2026-12-09', idx: 3 });
    expect(st2?.latest).toEqual({ date: '2026-12-11', idx: 4 });
    expect(st2?.undated).toBe(false);
    expect(updateStage(own, both)).toEqual({ n: 4, reached: 1, at: 1, word: '成立', recorded: [true, true, false, false] });
  });

  it('政策の動きの段階（updateStage）：属する案件が審議の止まった案件なら、止まった審議状況の動きのことばは、止まったことを記録した出来事。進めているところにはしない', () => {
    // 段階ごとの記録の有無（recorded）は、属する案件の出来事から、段階の名前で引く（出来事は国会審議の段階にだけある）
    const ON_DIET = [false, false, false, true, false, false];
    // その先の段階は、案件の段階の線と同じ止まった形（stopped）
    expect(updateStage(rejectedItem, rejected)).toEqual({ n: 6, reached: 3, at: 3, word: '衆議院で否決', stopped: true, recorded: ON_DIET });
    // 前の並びのままの案件（印も無い前のファイル）でも同じ
    const old = { steps: TAX, cur: 3, origin: 'bill' as const, events: rejected.events.map(e => ({ ...e, at: 3 })) };
    expect(updateStage(rejectedItem, old)).toEqual({ n: 6, reached: 3, at: 3, word: '衆議院で否決', stopped: true, recorded: ON_DIET });
    // 案件の種類（origin）の分からない案件は、議案としては読まない：印が無ければ、出来事の文の「否決」からは止まったと読まない
    const { origin: _o, ...noOrigin } = old;
    expect(updateStage(rejectedItem, noOrigin)).toEqual({ n: 6, reached: 3, at: 3, word: '本院議了', recorded: ON_DIET });
    // 止まった印はあるが、止まったことを記録した出来事が無い案件でも、止まった審議状況の動きは止まった形（ことばは動きの呼び名のまま）
    expect(updateStage(rejectedItem, { ...rejected, events: rejected.events.slice(0, 1) })).toEqual({ n: 6, reached: 3, at: 3, word: '本院議了', stopped: true, recorded: ON_DIET });
    // 案件が無い・出来事の無い案件なら、動きの呼び名のまま
    expect(updateStage(rejectedItem, null)?.word).toBe('本院議了');
    expect(updateStage(rejectedItem, { steps: MEMBER_TAX, cur: 0 })?.word).toBe('本院議了');
    // 止まった案件の、審議状況でない呼び名の動き（審議中だったころの動き）は、その呼び名のまま
    const earlier = update({ id: 'x', stage: { steps: MEMBER_TAX, index: 0, label: '衆議院で審議中' } });
    expect(updateStage(earlier, rejected)).toEqual({ n: 3, reached: 0, at: 0, word: '衆議院で審議中', recorded: [true, false, false] });
  });

  it('段階ごとの記録の有無（recorded）：その段階に置いた出来事があるか。前の段階を「済み」と描くのは、記録のある段階だけ', () => {
    // 案件：段階の番号で引く（令和9年度予算の形：概算要求と、進めている政府案の段階にだけ出来事がある）
    expect(matterStage(r9, upById)?.recorded).toEqual([true, true, false, false]);
    // 成立の記録だけある補正予算（前の段階の記録は無い）
    const enacted = matter({ id: 'm:hosei', steps: BUDGET, cur: 3, events: [{ date: '2026-06-05', at: 3, text: '成立' }] });
    expect(matterStage(enacted, new Map())?.recorded).toEqual([false, false, false, true]);
    expect(matterStage({ ...enacted, events: [] }, new Map())?.recorded).toEqual([false, false, false, false]);
    // 政策の動き：属する案件の出来事から、段階の名前で引く。案件が無い・出来事の無い案件・名前の合う出来事が無ければ付けない（どの前の段階も記録なし）
    const item = update({ id: 'mof:pass', stage: { steps: BUDGET, index: 3, label: '成立' } });
    expect(updateStage(item, enacted)).toEqual({ n: 4, reached: 3, at: 3, word: '成立', recorded: [false, false, false, true] });
    expect(updateStage(item, null)).toEqual({ n: 4, reached: 3, at: 3, word: '成立' });
    expect(updateStage(item, { ...enacted, events: [] })).toEqual({ n: 4, reached: 3, at: 3, word: '成立' });
    expect(updateStage(item, { ...enacted, steps: ['a', 'b', 'c', 'd'] })).toEqual({ n: 4, reached: 3, at: 3, word: '成立' });
  });

  it('公募・意見募集の札の横の日付の1行（callDetail）：締切と、締切より前の手順の期限がまだなら、それも', () => {
    const g = update({ id: 'g', stage: { steps: CALL_STEPS, index: 1, label: '公募中' }, deadline: '2026-12-15' });
    const prog = program({ id: 'p', status: 'open', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '様式4の発行依頼' }] });
    expect(callDetail(callState(g, '2026-12-03', prog)!, '2026-12-03')).toBe('締切 12月15日（火）・あと12日 ・ 様式4の発行依頼は12月4日（金）まで（あと1日）');
    expect(callDetail(callState(g, '2026-12-05', prog)!, '2026-12-05')).toBe('締切 12月15日（火）・あと10日');
    expect(callDetail(callState(g, '2026-12-16', prog)!, '2026-12-16')).toBe('12月15日（火）で締め切られました');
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

  it('題が発表元のままなら、案件の題にも、動きの題から作った出来事の文にも、印は付けない（要約には付ける）', () => {
    const own = update({ id: 'gian:1', title: '予算関連法案', originalTitle: '予算関連法案', enriched: 'ai' });
    const said = update({ id: 'mof:2', title: 'やさしく書いた題', originalTitle: '予算の概要', enriched: 'ai' });
    const upById = new Map([own, said].map(u => [u.id, u]));
    expect([matterAi(matter({ id: 'gian:1' }), upById), matterAiTitle(matter({ id: 'gian:1' }), upById)]).toEqual([true, false]);
    expect(matterAiTitle(matter({ id: 'mof:2' }), upById)).toBe(true);
    expect(matterAiTitle(matter({ id: 'm:none' }), upById)).toBe(false);
    expect(eventAi({ text: own.title, updateId: own.id }, upById)).toBe(false);
    expect(eventAi({ text: said.title, updateId: said.id }, upById)).toBe(true);
    expect(eventAi({ text: '衆議院で可決', updateId: own.id }, upById)).toBe(true);
    expect(eventAi({ text: '衆議院で可決' }, upById)).toBe(false);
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

describe('同じ件の知らせ（twinOf・twinDeadline）：別の情報源が出した同じ件の動き', () => {
  const SYSTEM = ['検討', '意見募集', '決定', '開始'];
  const EGOV_URL = 'https://public-comment.e-gov.go.jp/servlet/Public?CLASSNAME=PCMMSTDETAIL&id=145210813&Mode=0';
  const SOUMU_URL = 'https://www.soumu.go.jp/menu_news/s-news/01kiban03_02001035.html';
  // 2026-12-17 の保存データと同じ形（収集システムが、たがいの一次情報のリンクを、印を付けて加えたもの：collector/src/store.ts の linkTwins）
  const egov = update({
    id: 'pubcomment:145210813', date: '2026-12-16', deadline: '2027-01-19', stage: { steps: SYSTEM, index: 1, label: '意見募集' },
    links: [{ name: 'e-Gov パブリック・コメント', url: EGOV_URL }, { name: `総務省${TWIN_MARK}`, url: SOUMU_URL }]
  });
  const soumu = update({
    id: 'soumu:369d0daf5173', date: '2026-12-15', stage: { steps: SYSTEM, index: 1, label: '意見募集' },
    links: [{ name: '総務省', url: SOUMU_URL }, { name: `e-Gov パブリック・コメント${TWIN_MARK}`, url: EGOV_URL }]
  });
  const upById = new Map([egov, soumu].map(u => [u.id, u] as const));

  it('印は収集システムと同じ。印のリンクの行き先が、一覧のほかの動きの最初のリンクなら、その動きと、相手の発表元の名前', () => {
    const src = readFileSync(fileURLToPath(new URL('../../../collector/src/store.ts', import.meta.url)), 'utf8');
    expect(/export const TWIN_MARK = '([^']+)';/.exec(src)?.[1]).toBe(TWIN_MARK);
    expect(twinOf(soumu, upById)).toEqual({ item: egov, source: 'e-Gov パブリック・コメント' });
    expect(twinOf(egov, upById)).toEqual({ item: soumu, source: '総務省' });
  });

  it('印のリンクが無い・相手が一覧に無い・自分を指すなら null（印の無いリンクは、同じ件の知らせとは読まない）', () => {
    expect(twinOf(update({ id: 'x', links: [{ name: '総務省', url: SOUMU_URL }] }), upById)).toBeNull();
    expect(twinOf(soumu, new Map([[soumu.id, soumu]]))).toBeNull();
    expect(twinOf(update({ id: 'y', links: [{ name: 'e-Gov', url: EGOV_URL }] }), upById)).toBeNull();
    expect(twinOf({ ...soumu, links: [{ name: `総務省${TWIN_MARK}`, url: SOUMU_URL }] }, upById)).toBeNull();
  });

  it('締切を記録していない動きは、同じ段階の相手が記録している締切を借りる。自分の締切があれば借りない。段階がちがえば借りない', () => {
    expect(twinDeadline(soumu, twinOf(soumu, upById))).toBe('2027-01-19');
    expect(twinDeadline(egov, twinOf(egov, upById))).toBeNull();
    expect(twinDeadline({ ...soumu, deadline: '2027-01-10' }, twinOf(soumu, upById))).toBeNull();
    expect(twinDeadline({ ...soumu, stage: { steps: SYSTEM, index: 2, label: '決定' } }, twinOf(soumu, upById))).toBeNull();
    expect(twinDeadline(soumu, null)).toBeNull();
    // 借りた締切で、相手と同じ状態と日付（意見募集中・1月19日まで）
    expect(callState({ ...soumu, deadline: twinDeadline(soumu, twinOf(soumu, upById))! }, '2026-12-17')?.short).toBe(callState(egov, '2026-12-17')?.short);
  });

  it('段階のことばは、同じ段階で、相手が段階の名前をくわしく言っていれば（「決定」と「政令を決定」）、相手のことばにそろえる', () => {
    // 2026-12-17 の保存データの、閣議の案件（kakugi:2026112701:df44d04a7686）と、同じ政令の農林水産省の発表（maff:18617d487eac）
    const KANTEI_URL = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112701.html';
    const MAFF_URL = 'https://www.maff.go.jp/j/press/kanbo/bunsyo/saigai/261127.html';
    const kakugi = update({
      id: 'kakugi:2026112701:df44d04a7686', stage: { steps: SYSTEM, index: 2, label: '政令を決定' },
      links: [{ name: '首相官邸 閣議案件', url: KANTEI_URL }, { name: `農林水産省${TWIN_MARK}`, url: MAFF_URL }]
    });
    const maff = update({
      id: 'maff:18617d487eac', stage: { steps: SYSTEM, index: 2, label: '決定' },
      links: [{ name: '農林水産省', url: MAFF_URL }, { name: `首相官邸 閣議案件${TWIN_MARK}`, url: KANTEI_URL }]
    });
    const by = new Map([kakugi, maff].map(u => [u.id, u] as const));
    const word = (u: typeof maff) => updateStage(twinStaged(u, twinOf(u, by)))?.word;
    expect(word(maff)).toBe('政令を決定');
    expect(word(kakugi)).toBe('政令を決定');
    // 自分のことばがくわしければ、そのまま。段階がちがえば、そろえない。相手が無ければ、そのまま
    expect(twinStaged({ ...maff, stage: { steps: SYSTEM, index: 2, label: '省令を決定' } }, twinOf(maff, by)).stage?.label).toBe('省令を決定');
    expect(twinStaged({ ...maff, stage: { steps: SYSTEM, index: 3, label: '開始' } }, twinOf(maff, by)).stage?.label).toBe('開始');
    expect(twinStaged(maff, null)).toBe(maff);
    // 意見募集どうし（同じことば）は、そのまま
    expect(twinStaged(soumu, twinOf(soumu, upById))).toBe(soumu);
  });

  it('読み合わせた動き（twinSeen）：締切を借りた動きと、相手と、借りた締切。相手が無ければ動きのまま。同じ動きには同じものを返す', () => {
    const seen = twinSeen(soumu, upById);
    expect(seen.item).toMatchObject({ id: soumu.id, deadline: '2027-01-19', stage: soumu.stage });
    expect(seen.twin?.item).toBe(egov);
    expect(seen.borrowed).toBe('2027-01-19');
    expect(twinSeen(soumu, upById)).toBe(seen);
    // 相手の締切に時刻があれば、時刻と、過ぎた印も借りる
    const timed = update({ ...egov, deadlineTime: '17:00', timeUp: true });
    expect(twinSeen({ ...soumu }, new Map([timed, soumu].map(u => [u.id, u] as const))).item).toMatchObject({ deadline: '2027-01-19', deadlineTime: '17:00', timeUp: true });
    expect(twinSeen({ ...soumu, deadline: '2027-01-10' }, new Map([timed, soumu].map(u => [u.id, u] as const))).item.deadlineTime).toBeUndefined();
    expect(twinSeen(egov, upById)).toMatchObject({ item: egov, borrowed: null });
    const alone = update({ id: 'z', links: [{ name: '総務省', url: 'https://www.soumu.go.jp/z.html' }] });
    expect(twinSeen(alone, upById)).toEqual({ item: alone, twin: null, borrowed: null, src: alone });
    // 同じ id でも、ちがう動き（読み直したデータ）なら、読み直す
    const later = { ...soumu, deadline: '2027-01-10' };
    expect(twinSeen(later, upById)).toMatchObject({ item: later, borrowed: null });
  });

  it('どの画面の状態も、読み合わせた動きで言う：締切を記録していない知らせの案件（ウォッチの札）も、相手と同じ状態・締切。段階のことばも、相手とそろえる', () => {
    // ウォッチした府省のページの動き（案件のファイルに無いので、その動きだけの案件。lib/matters.ts の matterFromUpdate）
    const own = matter({ id: soumu.id, title: soumu.title, steps: soumu.stage!.steps, cur: 1, events: [{ date: soumu.date, at: 1, text: '意見募集' }], updateIds: [soumu.id] });
    expect(matterCallUpdate(own, upById)).toMatchObject({ id: soumu.id, deadline: '2027-01-19' });
    expect(matterCall(own, upById, '2026-12-17')?.line).toBe(callState(egov, '2026-12-17')?.line);
    expect(matterCall(own, upById, '2026-12-17')?.word).toBe('意見募集中');
    // 相手の無い一覧では、これまでどおり状態を言わない（締切の分からない意見募集）
    expect(matterCall(own, new Map([[soumu.id, soumu]]), '2026-12-17')).toBeNull();
    // 閣議の案件と同じ政令の府省の発表：案件のいまの段階のことばも、相手のことば
    const KANTEI_URL = 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112701.html';
    const MAFF_URL = 'https://www.maff.go.jp/j/press/kanbo/bunsyo/saigai/261127.html';
    const kakugi = update({ id: 'kakugi:1', stage: { steps: SYSTEM, index: 2, label: '政令を決定' }, links: [{ name: '首相官邸 閣議案件', url: KANTEI_URL }, { name: `農林水産省${TWIN_MARK}`, url: MAFF_URL }] });
    const maff = update({ id: 'maff:1', stage: { steps: SYSTEM, index: 2, label: '決定' }, links: [{ name: '農林水産省', url: MAFF_URL }, { name: `首相官邸 閣議案件${TWIN_MARK}`, url: KANTEI_URL }] });
    const by = new Map([kakugi, maff].map(u => [u.id, u] as const));
    const small = matter({ id: maff.id, title: maff.title, steps: SYSTEM, cur: 2, events: [{ date: maff.date, at: 2, text: '決定' }], updateIds: [maff.id] });
    expect(matterStage(small, by)?.word).toBe('政令を決定');
    expect(matterStage(small, new Map([[maff.id, maff]]))?.word).toBe('決定');
  });
});
