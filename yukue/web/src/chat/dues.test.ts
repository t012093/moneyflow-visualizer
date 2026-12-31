import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanCalendar, DATA_FILES, LOAD_TEXT } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { calendarDone } from '../../../shared/calendar.ts';
import { dayText } from '../lib/dates.ts';
import { deadlineTime } from '../lib/find.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { AppStore, type Env } from '../state/store.ts';
import { addDays } from '../test/days.ts';
import { appData, jgrant, matter, program, update } from '../test/fixtures.ts';
import { ask, data as realData, readData, today as realDay } from '../test/realData.ts';
import type { AppData } from '../data/load.ts';
import type { CalendarEntry, UpdateItem } from '../types.ts';
import { budgetPassAsk, budgetWhenAsk, calendarLine, calendarSaid, dueAsk, nearAsk, planAsk } from './dues.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatReply } from './types.ts';

/** 締切と予定の答え（chat/dues.ts）。木曜日の 2026-12-24 を「きょう」にして、日・期間の読み方と、答えの文を確かめる */
const DAY = '2026-12-24';

/** data を、日本時間の at（「2026-12-25T10:00」）に開いた画面で聞く */
function asker(data: AppData, at: string): (q: string) => ChatReply {
  const now = new Date(`${at}:00+09:00`);
  const model = buildModel(data, undefined, now.getTime());
  const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now };
  const store = new AppStore(model, env);
  return q => localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: at.slice(0, 10) });
}

describe('いつの締切を聞いているか', () => {
  it('日・期間のことばを読む（週は月曜から日曜まで。過ぎた日は入れず、きょうから）', () => {
    const SAID: Record<string, readonly [string, string]> = {
      'きょうが締切の補助金は？': ['2026-12-24', '2026-12-24'],
      '今日締切の補助金は？': ['2026-12-24', '2026-12-24'],
      '明日締切の補助金は？': ['2026-12-25', '2026-12-25'],
      'あさってが締切の補助金を教えて': ['2026-12-26', '2026-12-26'],
      '今週の締切は？': ['2026-12-24', '2026-12-27'],
      '今週末締切の補助金は？': ['2026-12-26', '2026-12-27'],
      '来週締切の補助金は？': ['2026-12-28', '2027-01-03'],
      '今月の締切は？': ['2026-12-24', '2026-12-31'],
      '今月末締切の補助金は？': ['2026-12-31', '2026-12-31'],
      '来月の締切は？': ['2027-01-01', '2027-01-31'],
      '2月の締切は？': ['2027-02-01', '2027-02-28'],
      '３月末締切の補助金は？': ['2027-03-31', '2027-03-31'],
      '1月中旬締切の補助金は？': ['2027-01-11', '2027-01-20'],
      '年内の締切は？': ['2026-12-24', '2026-12-31'],
      '来年締切の補助金は？': ['2027-01-01', '2027-12-31'],
      '来年1月の締切は？': ['2027-01-01', '2027-01-31'],
      '年度末締切の補助金は？': ['2027-03-31', '2027-03-31'],
      '12月25日の締切は？': ['2026-12-25', '2026-12-25'],
      '1/7締切の補助金は？': ['2027-01-07', '2027-01-07'],
      '28日締切の補助金は？': ['2026-12-28', '2026-12-28'],
      '7日締切の補助金は？': ['2027-01-07', '2027-01-07'],
      '1月31日までの補助金はある？': ['2026-12-24', '2027-01-31'],
      '3日以内に締切の補助金は？': ['2026-12-24', '2026-12-27'],
      'あと1週間で締切の補助金は？': ['2026-12-24', '2026-12-31'],
      '1か月以内に締切の補助金は？': ['2026-12-24', '2027-01-24'],
      '半年以内に締切の補助金は？': ['2026-12-24', '2027-06-24'],
      '今日までの補助金はある？': ['2026-12-24', '2026-12-24'],
      '今月で終わる補助金は？': ['2026-12-24', '2026-12-31'],
      '年内に締め切る補助金は？': ['2026-12-24', '2026-12-31'],
      '今年の締切は？': ['2026-12-24', '2026-12-31'],
      // 「今年度」は、3月末まで（「今年」ではない）
      '今年度の締切は？': ['2026-12-24', '2027-03-31'],
      '今年度中に締切の補助金は？': ['2026-12-24', '2027-03-31'],
      // 過ぎてから2か月までの月日は、過ぎたほう
      '12月14日締切の補助金は？': ['2026-12-14', '2026-12-14']
    };
    for (const [q, [from, to]] of Object.entries(SAID)) expect(dueAsk(q, DAY)?.span, q).toMatchObject({ from, to });
    // 月の終わりの日が無い月へは、その月の終わりまで
    expect(dueAsk('1か月以内に締切の補助金は？', '2027-01-31')?.span?.to).toBe('2027-02-28');
    // 無い日（2月30日）は、日として読まない
    expect(dueAsk('2月30日締切の補助金は？', DAY)).toBeNull();
  });

  it('「…までに申請できる」「…中に申し込める」は、締切ということばが無くても、その日までの締切のこと（doable）', () => {
    const SAID: Record<string, string> = {
      '年末までに申請できる補助金は？': '2026-12-31',
      '1月末までに申請できる補助金': '2027-01-31',
      '1月15日までに応募できる補助金は？': '2027-01-15',
      '来週までに出せる補助金': '2027-01-03',
      '年内に申請できる補助金は？': '2026-12-31',
      '今月中に申し込める制度は？': '2026-12-31',
      '年度末までに間に合う補助金は？': '2027-03-31',
      '今月中に申請が可能な助成金は？': '2026-12-31'
    };
    for (const [q, to] of Object.entries(SAID)) expect(dueAsk(q, DAY), q).toMatchObject({ what: 'grants', doable: true, span: { from: DAY, to } });
    // 締切を聞いていれば、これまでどおり
    for (const q of ['1月末までの補助金は？', '年内締切の補助金は？', '1月31日までの補助金はある？']) expect(dueAsk(q, DAY), q).not.toHaveProperty('doable');
    for (const q of ['1月末までに申請できる省エネの補助金は？', '児童手当は1月末までに申請できる？', '来年から申請できる補助金は？', '年内に申請できる法案は？']) expect(dueAsk(q, DAY)?.doable, q).toBeUndefined();
  });

  it('補助金のことか、意見募集のことか、どちらとも言っていないか', () => {
    expect(dueAsk('今月の締切は？', DAY)?.what).toBe('all');
    expect(dueAsk('今月締切の助成金は？', DAY)?.what).toBe('grants');
    expect(dueAsk('今月の意見募集の締切は？', DAY)?.what).toBe('comments');
    expect(dueAsk('パブコメは？', DAY)).toEqual({ what: 'comments', span: null });
    expect(dueAsk('締切が近い補助金は？', DAY)).toEqual({ what: 'grants', span: null });
    expect(dueAsk('もうすぐ終わる補助金は？', DAY)).toEqual({ what: 'grants', span: null });
    for (const q of ['一番早い締切の補助金は？', '次に締め切られる補助金は？', '直近で締切の助成金は？', '締切が最も近い補助金は？']) expect(dueAsk(q, DAY), q).toEqual({ what: 'grants', span: null });
  });

  it('ほかの話題・制度の名前・ウォッチの頼みがあれば、ここでは答えない', () => {
    const OTHER = [
      '持続化補助金の締切は？', '今月締切の省エネの補助金は？', '東京都の今月締切の補助金は？', '今月の締切をウォッチして', '締切が近づいたら教えて', '補助金の締切は？', '締切とは？',
      '今月の動きは？', '今年の防衛費は？', '来月から始まる補助金は？', '意見募集に参加したい', '意見募集って何？の答えは？', '12月の予算は？'
    ];
    for (const q of OTHER) expect(dueAsk(q, DAY), q).toBeNull();
    // 「締切が近いものは？」は、ウォッチしている締切のこと（chat/watch.ts）。名前や話題があれば、その制度のこと
    for (const q of ['締切が近いものは？', '近い締切は？', 'ウォッチしている締切で近いものは？', '締切が近い順に見せて', '締切が近づいたら教えて', '補助金の締切が迫ったら知らせてほしい']) expect(nearAsk(q), q).toBe(true);
    for (const q of ['一番早い締切は？', 'いちばん近い締切は？', '締切が最も早いのは？', '直近の締切は？', '次に締切が来るのは？']) expect(nearAsk(q), q).toBe(true);
    for (const q of ['持続化補助金の締切は近い？', '持続化補助金の次の締切は？', '一番早い新幹線は？', '次の締切は？', '省エネの補助金で締切が近いものは？', '持続化補助金の締切が近づいたら教えて']) expect(nearAsk(q), q).toBe(false);
  });

  it('予定のこと・予算がいつ決まるかのこと', () => {
    for (const q of ['今後の予定は？', 'これからの予定を教えて', '予定は？', '締切と予定は？', '近い予定は？']) expect(planAsk(q, DAY), q).toEqual({ span: null });
    expect(planAsk('来月の予定は？', DAY)?.span).toMatchObject({ from: '2027-01-01', to: '2027-01-31' });
    for (const q of ['今後の日程を教えて', 'これからの日程は？', 'この先のスケジュールは？']) expect(planAsk(q, DAY), q).toEqual({ span: null });
    expect(planAsk('来月の日程は？', DAY)?.span).toMatchObject({ from: '2027-01-01', to: '2027-01-31' });
    // 「まで」があれば、締切と同じく、きょうからその日まで
    const UNTIL = { 年末: '2026-12-31', 来週: '2027-01-03', '1月15日': '2027-01-15', '1月末': '2027-01-31', 来月: '2027-01-31', 年度末: '2027-03-31', '3月': '2027-03-31' };
    for (const [w, to] of Object.entries(UNTIL)) expect(planAsk(`${w}までの予定は？`, DAY)?.span, w).toMatchObject({ from: DAY, to });
    for (const q of ['日程は？', '国会の日程は？', '補助金の予定は？', '国会の予定は？', '子育ての予定は？', '今後はどうなる？']) expect(planAsk(q, DAY), q).toBeNull();
    const ms = [
      matter({ id: 'm:1', type: 'budget', title: '令和8年度 補正予算（第1号）', steps: ['国会に提出', '成立', '執行'], cur: 2, events: [{ date: '2026-06-05', at: 1, text: '成立' }] }),
      matter({ id: 'm:2', type: 'budget', title: '令和8年度 第2次補正予算', steps: ['編成を指示', '成立'], cur: 0, events: [{ date: '2026-11-24', at: 0, text: '指示' }] })
    ];
    const when = (q: string): string => budgetWhenAsk(q, ms);
    expect(when('令和9年度予算はいつ決まる？')).toBe('令和9年度予算はどうなった？');
    expect(when('来年度の予算案はいつごろ成立しますか？')).toBe('来年度の予算はどうなった？');
    expect(when('補正予算はいつ決まる？')).toBe('補正予算はどうなった？');
    expect(when('予算はいつ決まる？')).toBe('来年度の予算はどうなった？');
    expect(when('予算の日程は？')).toBe('来年度の予算はどうなった？');
    expect(when('補正予算の予定を教えて')).toBe('補正予算はどうなった？');
    expect(when('補正予算はいつ成立した？')).toBe('「令和8年度 補正予算（第1号）」はどうなった？');
    // 「来年の」「新年度」「2027年度」も、来年度の予算
    for (const q of ['来年の予算はいつ決まる？', '新年度予算はいつ成立する？', '次の予算はいつ決まる？', '予算案の成立時期は？']) expect(when(q), q).toBe('来年度の予算はどうなった？');
    expect(when('2027年度予算はいつ成立？')).toBe('令和9年度の予算はどうなった？');
    // 「予算案は？」は、その予算がどこまで進んだか。額や中身は、ここでは答えない
    for (const q of ['予算案は？', '政府予算案は？', '予算の政府案は？', '予算案について教えて', '予算案はどうなった？', '国の予算案の状況は？', '予算の政府案の閣議決定は？']) expect(when(q), q).toBe('来年度の予算はどうなった？');
    expect(when('令和9年度の予算案は？')).toBe('令和9年度の予算はどうなった？');
    expect(when('補正予算案は？')).toBe('補正予算はどうなった？');
    for (const q of ['予算案はいくら？', '防衛省の予算案は？', '予算案の中の教育は？', '東京都の予算案は？']) expect(when(q), q).toBe('');
    for (const q of ['令和9年度予算はいくら？', '防衛予算はいつ決まる？', '予算はいつから使える？', '税制改正大綱はいつ？', '東京都の予算はいつ決まる？', '暫定予算はいつ決まる？', '予算委員会はいつ？']) expect(when(q), q).toBe('');
  });

  it('予算の成立を、ほかの言い方で聞いているとき。国の予算のことでなければ、読まない', () => {
    for (const q of ['予算が成立するのはいつ？', '予算が成立したらどうなる？', '予算成立の見通しは？']) expect(budgetPassAsk(q, '予算'), q).toBe('来年度の予算はどうなった？');
    // 年を言わない「当初予算はいつ成立した？」は、もう成立した今年度のもの
    expect(budgetPassAsk('当初予算はいつ成立した？', '当初予算')).toBe('今年度の予算はどうなった？');
    expect(budgetPassAsk('補正予算が成立するのはいつ？', '補正予算')).toBe('補正予算はどうなった？');
    // 「一昨年度」は話題のことばではなく、年のこと
    expect(budgetPassAsk('一昨年度の予算はいつ成立した？', '一昨年度 予算')).toBe('一昨年度の予算はどうなった？');
    expect(budgetPassAsk('一昨年の予算はいつ成立した？', '予算')).toBe('一昨年の予算はどうなった？');
    for (const [q, topic] of [['東京都の予算が成立するのはいつ？', '東京都 予算'], ['暫定予算が成立するのはいつ？', '暫定予算'], ['予算委員会で成立したのは？', '予算委員会'], ['予算関連法案はいつ成立する？', '予算関連法案'], ['防衛の予算が成立するのはいつ？', '防衛']] as const) expect(budgetPassAsk(q, topic), q).toBe('');
  });
});

describe('締切の答え', () => {
  const JG = 'a0WfQ0000000001UAA';
  const TWIN = program({
    id: 'twin', name: '創業型の補助金 第4回', kind: '補助金', aud: ['biz'], theme: 'industry', status: 'open', statusText: '受付中 ・ 2026年12月25日 17時まで', deadline: '2026-12-25',
    link: { name: '事務局', url: 'https://example.jp/twin' }, sources: [{ name: 'Jグランツ', url: `https://www.jgrants-portal.go.jp/subsidy/${JG}` }]
  });
  const base = appData({
    programs: [
      TWIN,
      program({ id: 'big', name: '新事業の補助金（第2回）', kind: '補助金', aud: ['biz'], theme: 'industry', status: 'open', statusText: '受付中 ・ 2026年12月25日 15時まで', deadline: '2026-12-25', link: { name: '事務局', url: 'https://example.jp/big' } }),
      program({ id: 'step', name: '手順のある補助金', kind: '補助金', aud: ['biz'], theme: 'industry', status: 'open', statusText: '受付中 ・ 2027年1月20日 17時まで', deadline: '2027-01-20', cutoffs: [{ date: '2027-01-08', what: '計画書の発行依頼' }] }),
      program({ id: 'done', name: '終わった補助金', kind: '補助金', status: 'closed', statusText: '受付は2026年12月15日に終わりました' }),
      program({ id: 'any', name: '通年の手当' })
    ],
    jgrants: {
      generatedAt: '2026-12-23T19:30:00.000Z',
      items: [
        jgrant({ id: JG, title: '創業型の補助金（4回目の受付）', end: '2026-12-25' }),
        jgrant({ id: 'a', title: 'A県の補助金', end: '2026-12-24' }),
        jgrant({ id: 'b', title: 'B県の補助金', end: '2026-12-25' }),
        jgrant({ id: 'c', title: 'C市の補助金', end: '2027-02-10', start: '2027-01-15' })
      ]
    },
    updates: {
      generatedAt: '2026-12-23T19:30:00.000Z',
      items: [
        update({ id: 'c1', type: 'system', title: '省令案への意見募集', deadline: '2026-12-28', stage: { steps: ['意見募集', '決定'], index: 0, label: '意見募集' }, links: [{ name: 'e-Gov', url: 'https://example.jp/c1' }] }),
        update({ id: 'c2', type: 'system', title: '告示案への意見募集', deadline: '2026-12-20', stage: { steps: ['意見募集', '決定'], index: 0, label: '意見募集' } })
      ]
    }
  });

  it('「きょうが締切の補助金は？」：その日のものだけを、2つの所から。時刻が分かるものは時刻も。同じ公募は1つ', () => {
    const a = asker(base, '2026-12-24T10:00')('きょうが締切の補助金は？');
    expect(a.text).toBe('きょう（12月24日）が締切の補助金は、1件です。\n・A県の補助金\nJグランツの補助金は、締切の時刻を載せていません。きょうのうちでも締め切られることがあるので、公式ページで確かめてください。');
    expect(a.action?.run).toEqual({ kind: 'programs', aud: 'jgrants' });
    expect(a.sources).toEqual([{ name: 'A県の補助金', url: 'https://www.jgrants-portal.go.jp/subsidy/a' }]);
    const b = asker(base, '2026-12-24T10:00')('明日締切の補助金は？');
    expect(b.text).toBe('あした（12月25日）が締切の補助金は、3件（人が確かめた制度が2件、Jグランツが1件）です。\n・創業型の補助金 第4回：17時まで\n・新事業の補助金（第2回）：15時まで\n・B県の補助金');
    expect(b.actions?.map(x => x.run)).toEqual([{ kind: 'program', id: 'twin' }, { kind: 'program', id: 'big' }]);
  });

  it('締切の時刻を過ぎた制度は、受付中のものとしては数えず、その時刻で締め切られたと言う', () => {
    const at = (time: string): string => asker(base, `2026-12-25T${time}`)('今日が締切の補助金は？').text;
    expect(at('14:59')).toContain('3件（人が確かめた制度が2件、Jグランツが1件）です。');
    expect(at('15:00')).toContain('2件（人が確かめた制度が1件、Jグランツが1件）です。\n・創業型の補助金 第4回：17時まで\n・B県の補助金\n「新事業の補助金（第2回）」は、きょう15時で締め切られました。');
    expect(at('17:30')).toContain('きょう（12月25日）が締切の補助金は、1件です。\n・B県の補助金\n「創業型の補助金 第4回」は、きょう17時で締め切られました。');
  });

  it('その日に無ければ、無いことと、そのあとでいちばん近いもの（名前と、時刻）', () => {
    const one = appData({ ...base, jgrants: { ...base.jgrants, items: [] }, programs: base.programs.filter(p => p.id !== 'twin') });
    expect(asker(one, '2026-12-24T10:00')('きょうが締切の補助金は？').text).toBe('きょう（12月24日）が締切の補助金は、一覧にはありません。\nいちばん近いのは、12月25日（金）15時までの「新事業の補助金（第2回）」です。');
    // 名前にかぎかっこがあれば、行で（「「…」」と重ねない）
    const quoted = appData({ ...one, programs: [], jgrants: { generatedAt: '2026-12-23T19:30:00.000Z', items: [jgrant({ id: 'q', title: '「先端の研究開発」の公募', end: '2026-12-28' })] } });
    expect(asker(quoted, '2026-12-24T10:00')('きょうが締切の補助金は？').text).toBe('きょう（12月24日）が締切の補助金は、一覧にはありません。\nいちばん近い締切は、12月28日（月）で、1件です。\n・「先端の研究開発」の公募');
    const many = asker(base, '2026-12-24T10:00')('あさってが締切の補助金は？').text;
    expect(many).toBe('あさって（12月26日）が締切の補助金は、一覧にはありません。\nそのあとで、いちばん近いのは、「手順のある補助金」です。計画書の発行依頼は2027年1月8日（金）まで（あと15日）。申請の締切は2027年1月20日（水）17時です。');
  });

  it('期間：日ごとの締切と、残りの日数。先に済ませる手順の期限は、その期限で並べる。受付の始まる日も言う', () => {
    const ask = asker(base, '2026-12-24T10:00');
    const jan = ask('来月の締切は？').text;
    expect(jan).toBe('2027年1月に締切が来る補助金は、1件です。\n・手順のある補助金：計画書の発行依頼は2027年1月8日（金）まで（あと15日）。申請の締切は2027年1月20日（水）17時です');
    expect(ask('2月締切の補助金は？').text).toContain('・C市の補助金：2027年2月10日（水）まで（あと48日）。受付は2027年1月15日（金）から');
    const week = ask('今週の締切は？').text;
    expect(week).toContain('きょうから12月27日（日）までに締切が来る補助金は、4件');
    expect(week).toContain('・新事業の補助金（第2回）：12月25日（金）15時まで（あと1日）');
    // 補助金と言わずに締切を聞いたら、意見募集の締切があることも
    expect(ask('来週の締切は？').text).toContain('意見募集の締切も、この間に1件あります。');
    expect(ask('来週締切の補助金は？').text).not.toContain('意見募集');
    expect(ask('11月締切の補助金は？').text.split('\n')[0]).toBe('11月は、もう過ぎています。');
  });

  it('「締切が近い補助金は？」と、ウォッチしている締切が無いときの「締切が近いものは？」も、2つの所から', () => {
    const ask = asker(base, '2026-12-24T10:00');
    const a = ask('締切が近い補助金は？').text;
    expect(a).toContain('いま受付中で、締切のある補助金は、6件（人が確かめた制度が3件、Jグランツが3件）です。締切の近いものから並べます。\n・A県の補助金：12月24日（木）まで（きょうまで）\n・創業型の補助金 第4回：12月25日（金）17時まで（あと1日）');
    expect(a).toContain('\nほかに1件あります。');
    expect(ask('締切が近いものは？').text).toBe(`いま、締切をウォッチしているものはありません。「制度をさがす」で「ウォッチする」を押すと、ウォッチに並びます。\n${a}`);
  });

  it('意見募集：いま募集しているものだけを、政策の動きから', () => {
    const ask = asker(base, '2026-12-24T10:00');
    const a = ask('意見募集は？');
    expect(a.text).toBe('いま意見を募集しているものは、1件です。\n・省令案への意見募集：12月28日（月）まで（あと4日）');
    expect(a.actions).toEqual([{ label: '「意見募集」でさがす', run: { kind: 'search', query: '意見募集' } }]);
    expect(ask('今週締切の意見募集は？').text).toBe('きょうから12月27日（日）までに締切が来る意見募集は、一覧にはありません。\nいちばん近いのは、12月28日（月）までの「省令案への意見募集」です。');
  });

  it('意見募集：ふだんのことばで名前を書いたもの（暮らしに近いもの）を先に。締切を聞いたら、締切の近い順', () => {
    const call = (id: string, sourceId: string, title: string, deadline: string): UpdateItem => update({ id, sourceId, type: 'system', title, deadline, stage: { steps: ['意見募集', '決定'], index: 0, label: '意見募集' } });
    const items = [call('pubcomment:1', 'pubcomment', '施行規則の一部を改正する省令案', '2026-12-26'), call('curated:iken', 'curated', '介護保険の決まりへの意見募集', '2027-01-07'), call('curated:hyoji', 'curated', '食品の表示への意見募集', '2027-01-05')];
    const ask = asker(appData({ updates: { generatedAt: '2026-12-23T19:30:00.000Z', items } }), '2026-12-24T10:00');
    const [rule, care, food] = ['・施行規則の一部を改正する省令案：12月26日（土）まで（あと2日）', '・介護保険の決まりへの意見募集：2027年1月7日（木）まで（あと14日）', '・食品の表示への意見募集：2027年1月5日（火）まで（あと12日）'];
    for (const q of ['意見募集は？', 'いま意見を募集しているものは？', '意見を出せることは？']) expect(ask(q).text, q).toBe(['いま意見を募集しているものは、3件です。暮らしに近いものから並べます。', food, care, rule].join('\n'));
    for (const q of ['締切が近い意見募集は？', '意見募集の締切は？']) expect(ask(q).text, q).toBe(['いま意見を募集しているものは、3件です。締切の近いものから並べます。', rule, food, care].join('\n'));
    // 送り方を聞いたら、意見募集とは何かと、いま募集しているもの
    expect(ask('意見はどこに送ればいい？').text).toMatch(/^意見募集（パブリックコメント）は、[^\n]+\nいま意見を募集しているものは、3件です。暮らしに近いものから並べます。\n/);
  });

  it('集めた日から1週間より前のデータなら、はじめにそう言う。補助金のファイルが読めていなければ、無いとは言い切らない', () => {
    expect(asker(base, '2026-12-31T10:00')('きょうが締切の補助金は？').text.split('\n')[0]).toBe('きょう（12月31日）が締切の補助金は、一覧にはありません。');
    expect(asker(base, '2027-01-05T10:00')('きょうが締切の補助金は？').text.split('\n')[0]).toBe('載せている情報は、2026年12月24日（木）までのものです（12日前）。そのあとの動きや補助金は、入っていません。');
    const failed = appData({ ...base, jgrants: { generatedAt: '', items: [] }, missing: [{ path: DATA_FILES.jgrants, kind: 'failed', reason: LOAD_TEXT.slow }] });
    const a = asker(failed, '2026-12-24T10:00')('きょうが締切の補助金は？');
    expect(a.text).toContain('受付中の補助金（Jグランツ）を読み込めませんでした。下のボタンで、もう一度読み込めます。\nきょう（12月24日）が締切の補助金は、人が確かめた制度の一覧にはありません。');
    expect(a.actions?.at(-1)?.run).toEqual({ kind: 'retry', file: 'jgrants' });
  });
});

describe('人が書いた予定（calendar.json）のことば', () => {
  const YEAR_END: CalendarEntry = { date: '2026-12-25', when: '12月下旬', title: '令和9年度予算の政府案、税制改正大綱', note: '例年の時期。日程は未定' };
  const MEETING: CalendarEntry = { date: '2026-11-25', when: '11.25 水', title: '国民年金「第3号被保険者制度」の検討会（第2回）', note: '厚生労働省' };
  const CLOSED: CalendarEntry = { date: '2026-12-15', when: '12.15 火', title: '持続化補助金（創業型）第4回の締切', note: 'Jグランツ ・ 17時まで' };

  it('予定にあることばだけで言う。時期を過ぎたら、そのあとの記録が無いことも', () => {
    expect(calendarLine(YEAR_END, DAY)).toBe('令和9年度予算の政府案と税制改正大綱は、例年12月下旬です。日程は未定です。');
    expect(calendarLine(YEAR_END, '2027-01-04')).toBe('令和9年度予算の政府案と税制改正大綱は、例年12月下旬です。この時期は過ぎましたが、その後の記録は、まだありません。');
    expect(calendarLine(MEETING, '2026-11-20')).toBe('国民年金「第3号被保険者制度」の検討会（第2回）は、11月25日（水）です（厚生労働省）。');
    expect(calendarLine(MEETING, DAY)).toBe('国民年金「第3号被保険者制度」の検討会（第2回）は、11月25日（水）でした（厚生労働省）。そのあとの記録は、まだありません。');
  });

  it('その予定だけを指すことばで引く（「国民年金」「補正予算」のような広いことばでは引かない。補助金の締切は、締切の答え）', () => {
    const list = [YEAR_END, MEETING, CLOSED];
    const word = (q: string): string | undefined => calendarSaid(q, list)?.word;
    expect(word('税制改正大綱の内容は？')).toBe('税制改正大綱');
    expect(word('政府案はいつ？')).toBe('政府案');
    expect(word('第3号被保険者の検討会はいつ？')).toBe('第3号被保険者');
    for (const q of ['国民年金は？', '令和9年度予算は？', '検討会はいつ？', '持続化補助金の第4回は？']) expect(word(q), q).toBeUndefined();
  });

  it('答え：聞かれたのが予定だけなら、その1文。動きも聞いていれば、そのあとに動き。無いとは言わない', () => {
    const base = appData({ calendar: [YEAR_END, MEETING, CLOSED], updates: { generatedAt: '2026-12-23T19:30:00.000Z', items: [update({ id: 't', type: 'tax', title: '租税条約に合意', date: '2026-12-11' })] } });
    const ask = asker(base, '2026-12-24T10:00');
    const LINE = '令和9年度予算の政府案と税制改正大綱は、例年12月下旬です。日程は未定です。';
    for (const q of ['税制改正大綱はいつ？', '税制改正大綱は？', '与党の税制改正大綱はいつ出る？', '税制改正大綱はもう決まった？', '税制改正の大綱はいつ出る？', '税制大綱はいつ？', '政府予算案はいつ決まる？', '税制改正はいつ決まる？', '来年度の税制改正はいつ決まる？', '令和9年度予算の政府案は？']) expect(ask(q).text, q).toBe(LINE);
    // ほかの年度のことには、この予定で答えない
    expect(ask('令和8年度予算の政府案は？').text).not.toContain(LINE);
    expect(ask('税制改正大綱の動きは？').text).toBe(`${LINE}税の動きを並べます。\n・12月11日（金） 租税条約に合意（税）`);
    expect(ask('第3号被保険者制度は廃止される？').text).toBe(calendarLine(MEETING, DAY));
    // 載せていないことばは、これまでどおり、見つからなかったと言う
    expect(ask('防衛増税の動きは？').text).toContain('「防衛増税」ということばは、このサイトのデータには見つかりませんでした。');
  });

  it('買いたいもののことを聞かれたら、これから受付が始まるものも言う。受付が終わった制度の説明でも、まだ終わっていない期間を言っていれば、その文を出す', () => {
    const SOON: CalendarEntry = { date: '2027-01-15', when: '1.15 金', title: 'スマートレジ類型の申請受付の開始', note: '国の補助金 ・ レジの費用' };
    const NOTE = 'レジなどの機器は、この枠の対象の費用に入っていません。レジを改修する費用には、別の類型があり、申請の受付は2027年1月15日から3月31日までです';
    const soft = (confirm: string[]) =>
      program({ id: 'soft', name: 'ソフトの補助金', aud: ['biz'], who: '中小企業', criteria: [], confirm, status: 'open', statusText: '受付中 ・ 2027年1月7日 17時まで', deadline: '2027-01-07' });
    const at = (confirm: string[], day: string) => asker(appData({ programs: [soft(confirm)], calendar: [SOON] }), `${day}T10:00`);
    const Q = 'レジを買いたい。補助金はある？';
    const SAID = 'これからの予定では、スマートレジ類型の申請受付の開始は、2027年1月15日（金）です';
    // 説明がその日を言っていれば、予定の行でくり返さない
    expect(at([NOTE], DAY)(Q).text).toContain(NOTE);
    expect(at([NOTE], DAY)(Q).text).not.toContain('これからの予定では');
    expect(at(['レジは対象の費用に入っていません'], DAY)(Q).text).toContain(SAID);
    // 個人で買うときのことには、出さない
    expect(at(['レジは対象の費用に入っていません'], DAY)('家庭でレジを買いたい。個人向けの補助金はある？').text).not.toContain('これからの予定では');
    // この枠の受付が終わったあと：終わったと言ってから、まだ続く受付のことを。3月31日を過ぎたら、終わったことだけ
    for (const [day, still] of [['2027-01-09', true], ['2027-01-15', true], ['2027-03-31', true], ['2027-04-01', false]] as const) {
      const a = at([NOTE], day)(Q).text;
      expect(a, day).toMatch(/^説明に「レジ」のことが書かれている制度（ソフトの補助金）は、受付が終わっています。/);
      expect(a.includes('申請の受付は2027年1月15日から3月31日までです'), day).toBe(still);
      expect(a, day).not.toContain('これからの予定では');
    }
    expect(at(['レジは対象の費用に入っていません'], '2027-01-09')(Q).text).toContain(SAID.replace('2027年', ''));
    expect(at(['レジは対象の費用に入っていません'], '2027-01-16')(Q).text).not.toContain('これからの予定では');
  });

  it('予定の題が言う案件が、題の言う段階に着いたら、済み：予定の一覧からも、答えからも外れ、動きで答える', () => {
    const STEPS = ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'];
    const at = (cur: number, title = '令和9年度予算') => [{ title, steps: STEPS, cur }];
    expect([0, 1, 2].map(n => calendarDone(YEAR_END.title, at(n)))).toEqual([false, true, true]);
    expect(calendarDone(YEAR_END.title, at(1, '令和8年度予算'))).toBe(false);
    // 段階を2つ言う題は、先のほう。段階を言わない題は、案件の段階からは分からない
    expect([1, 2].map(n => calendarDone('令和9年度予算の政府案の国会審議', at(n)))).toEqual([false, true]);
    expect(calendarDone('令和9年度予算の説明会', at(5))).toBe(false);
    const items = [update({ id: 'k', type: 'tax', sourceId: 'kakugi', title: '令和9年度税制改正の大綱について', date: '2026-12-25', stage: { steps: ['税制調査会', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 2, label: '閣議決定' } })];
    const data = (cur: number) => appData({ calendar: [YEAR_END], updates: { generatedAt: '2026-12-25T21:17:00.000Z', items }, matters: { generatedAt: '2026-12-25T21:17:00.000Z', items: [matter({ id: 'm:r9', title: '令和9年度予算', steps: STEPS, cur })] } });
    const [before, after] = [0, 1].map(n => asker(data(n), '2026-12-26T10:00'));
    const LINE = calendarLine(YEAR_END, '2026-12-26');
    for (const q of ['税制改正はどうなった？', '税制改正大綱は決まった？']) {
      expect(before!(q).text, q).toContain(LINE);
      expect(after!(q).text, q).not.toContain('日程は未定');
      expect(after!(q).text, q).toContain('令和9年度税制改正の大綱について');
    }
    expect(before!('年末までの予定は？').text).toContain('令和9年度予算の政府案、税制改正大綱');
    expect(after!('年末までの予定は？').text).not.toContain('令和9年度予算の政府案、税制改正大綱');
  });
});

describe('実際のデータで', () => {
  const calendar = cleanCalendar(readData(files.calendar)) ?? [];
  const real: AppData = { ...realData, calendar };

  it('集めた日から100日のどの日でも、きょう・あしたの締切の数と名前は、データを自分で数えたものと同じ', () => {
    const model = buildModel(real);
    let seen = 0;
    for (let n = 0; n < 100; n++) {
      const day = addDays(realDay, n);
      const a = asker(real, `${day}T10:00`);
      for (const [q, on] of [['きょうが締切の補助金は？', day], ['明日締切の補助金は？', addDays(day, 1)]] as const) {
        // Jグランツの一覧に出るもの（新しく申し込めない窓口を除く）のうち、同じ公募の制度が無いものと、受付中の制度
        const grants = filterJGrants(real.jgrants.items, { query: '', area: '' }, day).filter(g => g.end === on && !grantProgram(g, model));
        const programs = real.programs.filter(p => p.status === 'open' && p.deadline === on && !(on === day && /^(?:[0-9]|10)時/.test(deadlineTime(p))));
        const { text } = a(q);
        const total = grants.length + programs.length;
        expect(text, `${day} ${q}`).toContain(total ? `が締切の補助金は、${total}件` : 'が締切の補助金は、一覧にはありません。');
        for (const p of programs) expect(text, `${day} ${q}`).toContain(`・${p.name}：${deadlineTime(p)}まで`);
        seen += total;
        if (!total) expect(text, `${day} ${q}`).toMatch(/いちばん近い(?:のは|締切は)、|一覧にはありません。$/);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('締切をくらべて聞かれたときに、予算の大きさで答えない', () => {
    const ask = asker(real, `${realDay}T10:00`);
    const near = ask('締切が近いものは？');
    for (const q of ['一番早い締切は？', '締切の早い順に並べて', '締切が早い順に見せて', '締切が近い順に見せて', '締切が一番早いものは？']) expect(ask(q), q).toEqual(near);
    for (const q of ['一番遅い締切は？', '一番近い窓口は？', '期限がいちばん長いのは？']) expect(ask(q).text, q).toMatch(/^この質問には、決まった規則では答えられません。/);
  });

  it('もう過ぎた日・月を言っていれば、そのことと、これからのものを答える', () => {
    const near = addDays(realDay, -6);
    const ask = asker(real, `${realDay}T10:00`);
    const said = `${Number(near.slice(5, 7))}月${Number(near.slice(8))}日`;
    for (const q of [`${said}までの補助金は？`, `${said}までの予定は？`]) expect(ask(q).text.split('\n')[0], q).toBe(`${dayText(near, realDay)}は、もう過ぎています。`);
    // 1件だけなら、その名前を文の中で言う（「いちばん近いのは、12月29日（火）までの「…」です。」）
    expect(ask(`${said}までの補助金は？`).text.split('\n')[1]).toMatch(/^いちばん近い(?:締切は|のは)、/);
    expect(ask(`${said}までの予定は？`).text.split('\n')[1]).toBe('これからの締切と予定です。');
    // 次の月の1日に、前の月の終わりまでを聞かれても（1年先のことにしない）
    const first = `${addDays(`${realDay.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;
    const last = addDays(first, -1);
    expect(asker(real, `${first}T10:00`)(`${Number(last.slice(5, 7))}月${Number(last.slice(8))}日までの予定は？`).text).toContain(`${Number(last.slice(5, 7))}月は、もう過ぎています。`);
  });

  it('「当初予算はいつ成立した？」：今年度の当初予算の、成立した日。来年度のことにしない', () => {
    const { text } = asker(real, `${realDay}T10:00`)('当初予算はいつ成立した？');
    expect(text.split('\n')[0]).toMatch(/^令和\d+年度の当初予算は、.*に成立しました。$/);
    for (const q of ['来年の予算はいつ決まる？', '新年度予算はいつ成立する？', '予算が成立するのはいつ？']) expect(asker(real, `${realDay}T10:00`)(q), q).toEqual(asker(real, `${realDay}T10:00`)('来年度の予算はどうなった？'));
  });

  it('予定にあることばを、データに無いとは言わない', () => {
    const ask = asker(real, `${realDay}T10:00`);
    // 案件の記録から済んだと分かる予定は、もう予定として答えない（data/model.ts の calendar）
    const ahead = buildModel(real).calendar;
    for (const c of ahead) {
      const word = calendarSaid(c.title, ahead)?.word;
      if (!word) continue;
      for (const q of [`${word}はいつ？`, `${word}の動きは？`, `${word}の法律は？`]) {
        expect(ask(q).text, q).not.toContain('見つかりませんでした');
        expect(ask(q).text, q).toContain(calendarLine(c, realDay));
      }
    }
    expect(ahead.some(c => calendarSaid(c.title, ahead))).toBe(true);
  });

  it('「今後の予定は？」：ホームの「締切と予定」と同じもの。どの行も日付か時期から', () => {
    const ask = asker(real, `${realDay}T10:00`);
    const { text, actions } = ask('今後の予定は？');
    // 「締切と予定」は、締切だけの答えにしない。「締切の予定」は、締切のこと
    for (const q of ['締切と予定は？', '次の締切と予定は？', '締切や予定を教えて']) expect(ask(q).text, q).toBe(text);
    expect(ask('今月の締切と予定は？')).toEqual(ask('今月の予定は？'));
    expect(ask('今月の予定と締切は？')).toEqual(ask('今月の予定は？'));
    for (const q of ['締切の予定は？', '今月の締切の予定は？']) expect(ask(q).text, q).toContain('補助金は、');
    const rows = text.split('\n').filter(l => l.startsWith('・'));
    expect(rows.length).toBeGreaterThan(0);
    for (const l of rows) expect(l).toMatch(/^・(?:[^：]*\d+月[^：]*|日程は[^：]*|時期は[^：]*|[^：]*年度[^：]*)：./);
    expect(actions?.[0]?.run).toEqual({ kind: 'view', view: 'home' });
    expect(text).not.toContain(dayText(addDays(realDay, -1), realDay));
  });
});

describe('「…だけ」で、締切を聞かれたとき', () => {
  it('同じ期間の質問と、同じ答え', () => {
    for (const [q, same] of [['今週が締切のやつだけ見せて', '今週が締切のものは？'], ['今月締切のものだけ教えて', '今月締切のものは？'], ['締切だけ教えて', '締切を教えて']] as const) expect(ask(q).text, q).toBe(ask(same).text);
  });
});
