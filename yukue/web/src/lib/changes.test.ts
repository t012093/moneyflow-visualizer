import { describe, expect, it } from 'vitest';
import { buildModel } from '../data/model.ts';
import { appData, matter, update } from '../test/fixtures.ts';
import type { Change, Matter, MatterEvent, UpdateItem } from '../types.ts';
import { allBegun, billTrack, changeSay, changesPage, currentBills, cutPart, draftTrack, everydayName, fromWord, idOfKey, isLawMove, keyFor, lawName, lawParts, lawsOf, linkName, moveOf, placeOf, sessionText, shortLine, startPlain, startsIn, startView, startWords, talkView, toFace, widest, type ChangesPage, type TrackStop } from './changes.ts';
import { endWord } from './updates.ts';

const DAY = '2026-12-31';
const SESSIONS = [
  { no: 222, from: '2026-10-05', to: '2026-12-23' },
  { no: 221, from: '2026-02-18', to: '2026-07-25' }
];

const view = (s: Parameters<typeof startView>[0], today: string, decided = true, once = false): string => {
  const v = startView(s, today, { decided, once });
  return v ? [v.top, v.main, v.sub, v.state ?? '', v.phase].join('|') : 'null';
};

describe('文の中で言う「いつから」', () => {
  it('始まる日を、1つの句で。終わる日・添えることばがあれば、それも', () => {
    const say = (start: Change['start'], label?: '決まった日'): string => startWords({ ...(label ? { label } : {}), ...(start ? { start } : {}) }, DAY);
    expect(say({ on: '2027-04-01', until: '2029-03-31' })).toBe('2027年4月1日（木）から2029年3月31日（土）まで');
    expect(say({ on: '2026-12-16' })).toBe('12月16日（水）から');
    expect(say({ on: '2027-07-25' }, '決まった日')).toBe('2027年7月25日（日）');
    expect(say({ on: '2027-04-11', and: '2027-04-25' }, '決まった日')).toBe('2027年4月11日（日）と、2027年4月25日（日）');
    expect(say({ month: '2027-04', until: '2028-03-31', note: '1年間' })).toBe('2027年4月から1年間');
    expect(say({ month: '2027-10' })).toBe('2027年10月から');
    expect(say({ fy: 2027 })).toBe('2027年度から');
    expect(say({ fy: 2027, note: '始まる月は、書かれていません' })).toBe('2027年度。始まる月は、書かれていません');
    // 年度で終わるもの（補正予算）は、「…年度から」と言わない
    expect(say({ fy: 2026, until: '2027-03-31' })).toBe('2026年度。2027年3月31日（水）まで');
    expect(say({ fy: 2027, until: '2029-03-31' })).toBe('2027年度から2029年3月31日（土）まで');
    expect(say({ by: '2027-06-08' })).toBe('2027年6月までに始まります');
    // その日を過ぎたら、もう始まっている
    expect(say({ by: DAY })).toBe('2026年12月までに始まります');
    expect(say({ by: '2026-12-30' })).toBe('2026年12月までに始まっています');
    expect([say({ none: '未定' }), say(undefined)]).toEqual(['', '']);
  });

  it('言われたあいだに始まるか。1か月だけを聞かれたら、その月に始まると書いてあるものだけ', () => {
    const inApril = (s: Change['start']): boolean => startsIn(s, '2027-04-01', '2027-04-31');
    const in2027 = (s: Change['start']): boolean => startsIn(s, '2027-01-01', '2027-12-31');
    for (const s of [{ on: '2027-04-01' }, { on: '2027-03-30', and: '2027-04-25' }, { month: '2027-04' }]) expect([inApril(s), in2027(s)], JSON.stringify(s)).toEqual([true, true]);
    // 年度と「…までに」は、その月に始まるとは決まっていない
    for (const s of [{ fy: 2027 }, { by: '2027-04-20' }, { on: '2027-05-01' }, { month: '2027-10' }]) expect([inApril(s), in2027(s)], JSON.stringify(s)).toEqual([false, true]);
    for (const s of [{ on: '2028-01-01' }, { fy: 2028 }, { by: '2028-06-17' }, { none: '未定' as const }, undefined]) expect([inApril(s), in2027(s)], JSON.stringify(s)).toEqual([false, false]);
  });
});

describe('文の中で言う「いくらから、いくらに」', () => {
  it('前の額があれば「…から…に」。札（上乗せ・追加・これから）の意味も言い、日付や「…から」どうしは、読みちがえない形に', () => {
    expect(changeSay({ from: '8%', to: '1%' })).toBe('8%から1%に');
    expect(changeSay({ from: '10万円未満', to: '13万円未満' })).toBe('10万円未満から13万円未満に');
    expect(changeSay({ from: '2027年3月31日', to: '2032年3月31日' })).toBe('2027年3月31日から、2032年3月31日に');
    expect(changeSay({ from: '18歳から', to: '15歳になった後の、最初の4月から' })).toBe('「18歳から」を「15歳になった後の、最初の4月から」に');
    // 上乗せする額を、「3,000円から9,400円に変わる」と読ませない
    expect(changeSay({ to: '年3,000円から9,400円', label: '上乗せ' })).toBe('年3,000円から9,400円を上乗せ');
    expect(changeSay({ to: '14.1兆円', label: '追加' })).toBe('14.1兆円を追加');
    expect(changeSay({ to: '無料', label: 'これから' })).toBe('無料に');
    // 法律案が決めるのではなく、国に求めるだけのもの
    expect(changeSay({ to: '古い車の上乗せを、なくす', label: '国に求める' })).toBe('古い車の上乗せを、なくすことを、国に求める');
    // 前か後のことばに読点があれば、どこまでが前で、どこからが後か、分かるように
    expect(changeSay({ from: '年収160万円まで', to: '年収178万円まで' })).toBe('「年収160万円まで」を「年収178万円まで」に');
    expect(changeSay({ from: '40日以内', to: '26日以後、40日以内' })).toBe('「40日以内」を「26日以後、40日以内」に');
    expect(changeSay({ from: '10年以下の拘禁刑か、50万円以下の罰金', to: '1年以上の拘禁刑' })).toBe('「10年以下の拘禁刑か、50万円以下の罰金」を「1年以上の拘禁刑」に');
    expect(changeSay({ from: '人工衛星を打ち上げるときだけ', to: '人工衛星をのせない打ち上げも対象' })).toBe('「人工衛星を打ち上げるときだけ」を「人工衛星をのせない打ち上げも対象」に');
    // 文の形で終わることばは、そのまま「に」につながない（「ほかの人も使えるに」）
    expect(changeSay({ from: '候補者と政党などだけ', to: 'ほかの人も使える' })).toBe('「候補者と政党などだけ」を「ほかの人も使える」に');
    expect(changeSay({ from: '入るかどうかを選べる', to: '義務' })).toBe('「入るかどうかを選べる」を「義務」に');
    expect([changeSay({ to: '最大2.7万円' }), changeSay({ to: '国の許可が要る区域をつくる' }), changeSay({ to: '4月11日', label: '決まった日' })]).toEqual(['最大2.7万円', '国の許可が要る区域をつくる', '4月11日']);
  });
});

describe('いつから', () => {
  it('始まる日：年・月日・曜日を分け、決まったことには、きょうから見て何日かを言う', () => {
    const s = { on: '2027-04-01', until: '2029-03-31' };
    expect(view(s, '2026-12-22')).toBe('2027年|4月1日|（木）から||ahead');
    expect(view(s, '2026-12-23')).toBe('2027年|4月1日|（木）から|あと99日|ahead');
    expect(view(s, DAY)).toBe('2027年|4月1日|（木）から|あと91日|ahead');
    expect(view(s, '2027-03-30')).toBe('2027年|4月1日|（木）から|あと2日|ahead');
    expect(view(s, '2027-03-31')).toBe('2027年|4月1日|（木）から|あしたから|ahead');
    expect(view(s, '2027-04-01')).toBe('2027年|4月1日|（木）から|きょうから|begun');
    expect(view(s, '2027-04-02')).toBe('2027年|4月1日|（木）から|始まっています|begun');
    expect(view(s, '2029-03-31')).toBe('2027年|4月1日|（木）から|始まっています|begun');
    expect(view(s, '2029-04-01')).toBe('2027年|4月1日|（木）から|終わりました|ended');
  });

  it('その日だけのこと（投票日）には「から」を付けない。2つの日があれば、2つめの日が過ぎるまで', () => {
    const s = { on: '2027-04-11', and: '2027-04-25' };
    expect(view(s, DAY)).toBe('2027年|4月11日|（日）と25日（日）||ahead');
    expect(view(s, '2027-04-10')).toBe('2027年|4月11日|（日）と25日（日）|あしたです|ahead');
    expect(view(s, '2027-04-11')).toBe('2027年|4月11日|（日）と25日（日）|きょうです|ahead');
    expect(view(s, '2027-04-12')).toBe('2027年|4月11日|（日）と25日（日）|25日は、あと13日|ahead');
    expect(view(s, '2027-04-26')).toBe('2027年|4月11日|（日）と25日（日）|終わりました|ended');
    expect(view({ on: '2027-04-30', and: '2027-05-02' }, DAY)).toBe('2027年|4月30日|（金）と5月2日（日）||ahead');
    expect(view({ on: '2027-07-25' }, '2027-07-24', true, true)).toBe('2027年|7月25日|（日）|あしたです|ahead');
    expect(view({ on: '2027-07-25' }, '2027-07-26', true, true)).toBe('2027年|7月25日|（日）|終わりました|ended');
  });

  it('月・年度・いちばん遅い日・日の無いもの', () => {
    expect(view({ month: '2027-04', until: '2028-03-31', note: '1年間' }, DAY)).toBe('2027年|4月から|1年間||ahead');
    // その月のあいだは、もう始まったかが分からないので、言わない
    expect(view({ month: '2027-10' }, '2027-10-10')).toBe('2027年|10月から|||begun');
    expect(view({ month: '2027-10' }, '2027-11-01')).toBe('2027年|10月から||始まっています|begun');
    expect(view({ fy: 2027 }, DAY)).toBe('|2027年度|から||ahead');
    // その年度のうちは、もう始まったかが分からない
    expect(view({ fy: 2027 }, '2027-06-01')).toBe('|2027年度|から||unknown');
    expect(view({ fy: 2026, until: '2027-03-31' }, DAY)).toBe('|2026年度|3月まで||unknown');
    expect(view({ fy: 2027, note: '始まる月は、書かれていません' }, DAY)).toBe('|2027年度|始まる月は、書かれていません||ahead');
    expect(view({ by: '2027-06-08' }, '2027-06-08')).toBe('2027年|6月まで|に始まります||ahead');
    expect(view({ by: '2027-06-08' }, '2027-06-09')).toBe('2027年|6月までに||始まっています|begun');
    expect(view({ none: '未定', note: '別の法律で決めます' }, DAY)).toBe('始まる日は|未定|別の法律で決めます||unknown');
    expect(view({ none: '記載なし' }, DAY)).toBe('始まる日は|記載なし|||unknown');
    expect(view(undefined, DAY)).toBe('null');
  });

  it('決まっていない案には、あと何日・始まっていますを言わず、書いてある日が来ても、始まったものにしない', () => {
    expect(view({ on: '2027-01-10' }, DAY, false)).toBe('2027年|1月10日|（日）から||ahead');
    expect(view({ on: '2027-01-10' }, '2027-02-01', false)).toBe('2027年|1月10日|（日）から||ahead');
    expect(view({ fy: 2026, until: '2027-03-31' }, DAY, false)).toBe('|2026年度|3月まで||ahead');
    expect(view({ fy: 2026, until: '2027-03-31' }, '2027-04-01', false)).toBe('|2026年度|||ended');
    expect(view({ none: '未定' }, DAY, false)).toBe('始まる日は|未定|||unknown');
  });

  it('段階の線に置く、短い形', () => {
    const plain = (s: Parameters<typeof startPlain>[0], today = DAY): string => startPlain(s, today);
    expect(plain({ on: '2027-04-01' })).toBe('2027年4月1日');
    expect(plain({ on: '2026-12-16' })).toBe('12月16日');
    expect(plain({ on: '2027-04-11', and: '2027-04-25' })).toBe('2027年4月11日・25日');
    expect(plain({ month: '2027-10' })).toBe('2027年10月');
    expect(plain({ by: '2028-06-17' })).toBe('2028年6月までに');
    expect(plain({ fy: 2027 })).toBe('2027年度');
    expect(plain({ none: '未定' })).toBe('日は未定');
    expect(plain({ none: '記載なし' })).toBe('日は記載なし');
  });

  it('変わる前の額は、始まるまで「いま」、始まったら「前は」', () => {
    const at = (today: string, decided = true): string => fromWord(startView({ on: '2027-04-01' }, today, { decided }));
    expect(at(DAY)).toBe('いま');
    expect(at('2027-04-01')).toBe('前は');
    expect(at('2027-04-01', false)).toBe('いま');
    expect(fromWord(null)).toBe('いま');
  });
});

describe('変わったあとの見せ方', () => {
  const face = (to: string): string => {
    const f = toFace(to);
    expect(f.parts.map(p => p.t).join('')).toBe(to);
    return `${f.kind}:${f.parts.map(p => (p.big ? `[${p.t}]` : p.t)).join('')}`;
  };
  it('短いものは、数だけを大きく。日付では年だけを。数の無い短いことばは、ことばを。長いものは、句として', () => {
    expect(face('1%')).toBe('num:[1]%');
    expect(face('434人')).toBe('num:[434]人');
    expect(face('月18.2万円')).toBe('num:月[18.2]万円');
    expect(face('151.7兆円')).toBe('num:[151.7]兆円');
    expect(face('年3,000円から9,400円')).toBe('num:年[3,000]円から[9,400]円');
    expect(face('2032年3月31日')).toBe('num:[2032]年3月31日');
    expect(face('無料')).toBe('word:無料');
    expect(face('15歳になった後の、最初の4月から')).toBe('text:15歳になった後の、最初の4月から');
    expect(face('都道府県と政令市は4月11日、市区町村は4月25日')).toBe('text:都道府県と政令市は4月11日、市区町村は4月25日');
    expect(face('給料の額を変える')).toBe('text:給料の額を変える');
  });
});

/* ---------- ページ ---------- */

const ev = (list: string): MatterEvent[] =>
  list.split('|').map(x => {
    const [date = '', at = '0', ...text] = x.split(' ');
    return { date, at: Number(at), text: text.join(' ') };
  });
const KAKU = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
const MEMBER = ['国会審議', '成立', '公布', '施行'];

function bill(id: string, cur: number, events: string, over: Partial<Matter> = {}): Matter {
  const list = ev(events);
  return matter({ id: `gian:${id}`, title: `${id}の正式な名前`, type: 'law', steps: /^kaku/.test(id) ? KAKU : MEMBER, cur, events: list, updatedAt: list.at(-1)!.date, origin: 'bill', updateIds: [], ...over });
}
const change = (over: Partial<Change> & { name: string }): Change => ({ to: '変える', checked: DAY, ...over });
const hand = (id: string, date: string, changes: Change[] | undefined, over: Partial<UpdateItem> = {}): UpdateItem =>
  update({ id: `curated:${id}`, sourceId: 'curated', enriched: 'curated', type: 'law', date, title: `${id}の題`, stage: { steps: KAKU, index: 4, label: '公布' }, qa: { what: '何が。', who: 'だれに。', when: 'いつから。' }, ...(changes ? { changes } : {}), ...over });

const PASSED = '2026-10-09 2 提出|2026-11-06 2 衆議院で可決|2026-12-14 3 参議院で可決し、成立|2026-12-18 4 公布（法律第102号）';
const ENDED = '2026-11-13 0 提出';

const UPDATES: UpdateItem[] = [
  hand('vat', '2026-12-14', [
    change({ name: '飲食料品の消費税', start: { on: '2027-04-01', until: '2029-03-31' }, from: '8%', to: '1%', lead: '食料品の消費税は、2027年4月から1%です。' }),
    change({ name: '働く人への支援金', start: { fy: 2027 }, to: '最大2.7万円', lead: '働く人への支援金が、2027年度に始まります。', qa: { what: '出ます。', when: '2027年度からです。' } })
  ], { importance: 92 }),
  hand('snow', '2026-12-16', [change({ name: '除雪の費用', start: { on: '2026-12-16' } })], { importance: 57 }),
  hand('seats', '2026-12-23', [change({ name: '議員の数', start: { none: '未定' }, from: '465人', to: '434人' })], { importance: 78 }),
  hand('pay2', '2026-11-18', [change({ name: '裁判官', start: { on: '2026-11-18' }, group: '公務員などの給与' })]),
  hand('pay1', '2026-11-18', [change({ name: '国の一般の職員', start: { on: '2026-11-18' }, group: '公務員などの給与' })]),
  hand('ship', '2026-12-20', [change({ name: '船の保険', start: { by: '2027-03-08' }, group: '海の輸送' })]),
  update({ id: 'gian:shu-222-9', sourceId: 'shugiin', type: 'law', title: '中身をまだ書いていない法律', stage: { steps: MEMBER, index: 1, label: '成立' } }),
  hand('age', '2026-12-23', [change({ name: '選挙運動の年齢', start: { none: '未定', note: '公布から3か月後' }, from: '18歳から', to: '15歳になった後の、最初の4月から' })], { stage: { steps: MEMBER, index: 0, label: '衆議院で閉会中審査' }, importance: 64 }),
  hand('teate1', '2026-12-23', [change({ name: '子どもの手当' })], { stage: { steps: MEMBER, index: 0, label: '未了' }, importance: 45 }),
  hand('teate2', '2026-12-23', [change({ name: '子どもの手当' })], { stage: { steps: MEMBER, index: 0, label: '未了' }, importance: 45 }),
  hand('shohi', '2026-12-14', [change({ name: '消費税を、一律5%に' })], { type: 'tax', stage: { steps: MEMBER, index: 0, label: '議決不要' }, importance: 45 }),
  hand('budget', '2026-12-25', [
    change({ name: '来年度の予算', start: { month: '2027-04', until: '2028-03-31' }, from: '122.3兆円', to: '151.7兆円' }),
    change({ name: '介護の基準', start: { none: '記載なし' }, from: '年280万円', to: '年240万円' })
  ], { type: 'budget', importance: 94, stage: { steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'], index: 1, label: '政府案を閣議決定' } }),
  hand('taiko', '2026-12-25', [change({ name: 'ベビーシッター', start: { on: '2028-01-01' }, to: '利用料の20%' })], { type: 'tax', importance: 88, stage: { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 2, label: '閣議決定' } }),
  hand('iken', '2026-12-08', undefined, { type: 'system', title: '介護保険の決まりへの意見募集', deadline: '2027-01-07', ministry: '厚生労働省', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, links: [{ name: 'e-Gov', url: 'https://public-comment.e-gov.go.jp/1' }] }),
  update({ id: 'pubcomment:2', sourceId: 'pubcomment', type: 'system', title: '通訳案内士法施行規則の一部を改正する省令案', ministry: 'e-Gov パブリック・コメント', deadline: '2027-01-03', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, links: [{ name: 'e-Gov', url: 'https://public-comment.e-gov.go.jp/2' }, { name: '観光庁（同じ件の知らせ）', url: 'https://www.mlit.go.jp/2' }] }),
  update({ id: 'mlit:2', sourceId: 'mlit', type: 'system', title: '省令案の意見募集を始めます', ministry: '観光庁', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, links: [{ name: '観光庁', url: 'https://www.mlit.go.jp/2' }, { name: 'e-Gov（同じ件の知らせ）', url: 'https://public-comment.e-gov.go.jp/2' }] }),
  update({ id: 'pubcomment:3', sourceId: 'pubcomment', type: 'system', title: '終わった募集', deadline: '2026-12-30', date: '2026-12-01', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' } }),
  update({ id: 'mof:1', title: '会議を開きました', date: '2026-12-16' }),
  update({ id: 'mof:2', title: '職員の募集', date: '2026-12-16', noise: true })
];
const MATTERS: Matter[] = [
  bill('kaku-222-1', 4, PASSED, { updateIds: ['curated:vat'] }),
  bill('shu-222-6', 2, '2026-11-26 0 提出|2026-12-01 0 衆議院で可決|2026-12-09 1 参議院で可決し、成立|2026-12-16 2 公布（法律第95号）', { updateIds: ['curated:snow'] }),
  bill('shu-222-3', 1, '2026-11-12 0 提出|2026-12-01 0 衆議院で可決|2026-12-23 1 参議院で可決し、成立', { updateIds: ['curated:seats'] }),
  bill('kaku-222-5', 4, PASSED, { updateIds: ['curated:pay2'] }),
  bill('kaku-222-2', 4, PASSED, { updateIds: ['curated:pay1'] }),
  bill('kaku-222-12', 4, PASSED, { updateIds: ['curated:ship'] }),
  bill('shu-222-9', 1, '2026-11-12 0 提出|2026-12-01 0 衆議院で可決|2026-12-23 1 参議院で可決し、成立', { updateIds: ['gian:shu-222-9'] }),
  bill('shu-222-8', 0, '2026-12-08 0 提出|2026-12-10 0 衆議院の政治改革に関する特別委員会に付託', { updateIds: ['curated:age'] }),
  bill('san-222-10', 0, '2026-12-04 0 提出', { updateIds: ['curated:teate2'], stop: '未了' }),
  bill('san-222-5', 0, '2026-11-18 0 提出', { updateIds: ['curated:teate1'], stop: '未了' }),
  bill('san-222-2', 0, '2026-10-30 0 提出|2026-12-14 0 参議院で議決不要', { updateIds: ['curated:shohi'], stop: '議決不要' }),
  matter({ id: 'm:budget', title: '令和9年度予算', steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'], cur: 1, updateIds: ['curated:budget'], events: ev('2026-12-25 1 政府案を閣議決定'), updatedAt: '2026-12-25' })
];
const data = (over: Partial<Parameters<typeof appData>[0]> = {}): ReturnType<typeof appData> =>
  appData({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: UPDATES }, matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: MATTERS }, ...over });
const model = buildModel(data());
const at = (today: string, m = model): ChangesPage => changesPage(m, today);
const names = (list: readonly { c: Change | null }[]): string[] => list.map(r => r.c?.name ?? '');

describe('決まったこと', () => {
  it('始まる日が近い順。日の分からないものはそのあと、始まっているものは、いちばん下に、新しく始まったものから。本数は、法律の数', () => {
    const p = at(DAY);
    expect(names(p.laws.rows)).toEqual(['飲食料品の消費税', '働く人への支援金', '議員の数', '除雪の費用']);
    expect(p.laws.rows.map(r => r.key)).toEqual(['curated:vat', 'curated:vat~2', 'curated:seats', 'curated:snow']);
    // 1本の法律で2つ変わるものは、行は2つでも1本
    expect(p.laws.n).toBe(7);
    expect([p.laws.only?.no, p.laws.from]).toEqual([222, '2026-10-05']);
    const later = at('2027-04-02');
    expect(names(later.laws.rows)).toEqual(['働く人への支援金', '議員の数', '飲食料品の消費税', '除雪の費用']);
  });

  it('1行だけのものは、まとまりごとに、法案の番号の順。中身をまだ書いていない法律も「そのほか」に、題だけで（抜かない）', () => {
    const p = at(DAY);
    expect(p.laws.groups.map(g => [g.title, g.lines.map(l => l.name)])).toEqual([
      ['公務員などの給与', ['国の一般の職員', '裁判官']],
      ['海の輸送', ['船の保険']],
      ['そのほか', ['中身をまだ書いていない法律']]
    ]);
    expect(p.laws.groups.at(-1)!.lines[0]).toMatchObject({ key: 'gian:shu-222-9', to: '', end: '', c: null });
  });

  it('これから始まることと、もう始まったことに分ける。1行だけのものも、始まったかどうかで分け、始まる日の順に', () => {
    const show = (day: string): (string | null)[][] => {
      const { ahead, begun, bare } = lawParts(at(day).laws);
      return [...[ahead, begun].map(part => [...names(part.rows), ...part.groups.flatMap(g => [`${g.title}：`, ...g.lines.map(l => l.name)])]), bare.map(l => l.name)];
    };
    // 中身をまだ書いていない法律は、もう始まったかどうかが分からないので、どちらにも入れない
    expect(show(DAY)).toEqual([
      ['飲食料品の消費税', '働く人への支援金', '議員の数', '海の輸送：', '船の保険'],
      ['除雪の費用', '公務員などの給与：', '国の一般の職員', '裁判官'],
      ['中身をまだ書いていない法律']
    ]);
    expect(show('2027-04-02')).toEqual([
      ['働く人への支援金', '議員の数'],
      ['飲食料品の消費税', '除雪の費用', '公務員などの給与：', '国の一般の職員', '裁判官', '海の輸送：', '船の保険'],
      ['中身をまだ書いていない法律']
    ]);
    // まとまりの中も、始まる日の順（始まったものは、新しいものから）
    const more = (id: string, name: string, on: string): UpdateItem => hand(id, '2026-11-18', [change({ name, start: { on }, group: '公務員などの給与' })]);
    const extra = [more('w1', '遅く始まる手当', '2027-10-01'), more('w2', '早く始まる手当', '2027-04-01'), more('w3', '先に始まった手当', '2026-11-01')];
    const many = buildModel(data({
      updates: { generatedAt: '2026-12-16T19:30:00Z', items: [...UPDATES, ...extra] },
      matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: [...MATTERS, ...extra.map((u, i) => bill(`kaku-222-${30 + i}`, 4, PASSED, { updateIds: [u.id] }))] }
    }));
    const { ahead, begun } = lawParts(at(DAY, many).laws);
    expect([ahead, begun].map(p => p.groups.find(g => g.title === '公務員などの給与')?.lines.map(l => l.name))).toEqual([['早く始まる手当', '遅く始まる手当'], ['国の一般の職員', '裁判官', '先に始まった手当']]);
  });

  it('はじめから出す行は、暮らしに広くかかわるものから。同じ日のものは半分まで。順は変えない', () => {
    const pick = (list: string, max: number): string => widest(list.split(' ').map(x => ({ name: x, w: Number(x.slice(1).split('@')[0]), day: x.split('@')[1]! })), max, x => ({ weight: x.w, day: x.day })).map(x => x.name[0]).join('');
    // 広くかかわるもの（80以上、70以上…の順）を先に。並びは、もとのまま（始まる日の順）
    expect(pick('a50@1 b85@1 c60@2 d92@3 e75@4', 3)).toBe('bde');
    // 同じ段の中では、先にあるもの（95より先にある81も、同じ段）
    expect(pick('a81@1 b82@2 c95@3', 2)).toBe('ab');
    // 1日にいくつも重なっても、その日だけで埋めない。足りなければ、残りを先にあるものから
    expect(pick('a90@1 b90@1 c90@1 d90@1 e60@2 f60@3', 4)).toBe('abef');
    expect(pick('a90@1 b90@1 c90@1 d90@1', 3)).toBe('abc');
    expect([pick('a50@1 b90@2', 5), pick('a50@1', 0)]).toEqual(['ab', '']);
    // ページの行：のこりの数には、1行だけのものも入れる。のこりが1つだけなら、たたまない
    const { ahead } = lawParts(at(DAY).laws);
    expect([1, 2, 3].map(max => { const c = cutPart(ahead, max); return [names(c.shown), names(c.rest), c.left]; })).toEqual([
      [['飲食料品の消費税'], ['働く人への支援金', '議員の数'], 3],
      [['飲食料品の消費税', '議員の数'], ['働く人への支援金'], 2],
      [['飲食料品の消費税', '働く人への支援金', '議員の数'], [], 0]
    ]);
    // 短い行では、いくらから、いくらに を1つの文で
    expect(ahead.rows.map(r => shortLine(r).to)).toEqual(['8%から1%に', '最大2.7万円', '465人から434人に']);
  });

  it('帯の文：文の形のことば（「…を払う」）を、「…です」「…になります」につながない。いつからと、添えることばを言う', () => {
    const say = (over: Partial<Change>): string[] => {
      const items = UPDATES.map(u => (u.id === 'curated:vat' ? { ...u, changes: [change({ name: '薬代', start: { on: '2027-03-01' }, from: '薬代の1〜3割を払う', to: '薬代の4分の1を、別に払う', lead: '2027年3月から、薬代の4分の1を別に払います。', ...over })] } : u));
      return at(DAY, buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items } }))).lead!.support.map(s => (s.strong ? `【${s.t}】` : s.below ? `（${s.t}）` : s.t));
    };
    expect(say({ note: '残りの薬代に、いままでどおり1〜3割がかかります' })).toEqual(['【2027年3月1日（月）から】', 'です。', '（残りの薬代に、いままでどおり1〜3割がかかります。）', '【あと60日です。】']);
    expect(say({ from: '無料', to: '薬代の4分の1を払う' })).toEqual(['【2027年3月1日（月）から】', 'です。', '【あと60日です。】']);
    expect(say({ from: '3割', to: '4割' })).toEqual(['いまは3割です。', '【2027年3月1日（月）から】', '、4割になります。', '【あと60日です。】']);
  });

  it('次の国会で法律ができたら、前の国会の法律は、これから始まるものと、始まってから1年たたないものだけを残す', () => {
    const next = [...MATTERS, bill('kaku-223-1', 3, '2027-01-25 2 提出|2027-02-10 2 衆議院で可決|2027-02-20 3 参議院で可決し、成立')];
    const later = (day: string): ChangesPage => at(day, buildModel(data({ matters: { generatedAt: '2027-02-28T00:00:00Z', sessions: SESSIONS, items: next } })));
    const p = later('2027-03-01');
    // 中身の書かれていない前の国会の法律（いつからかも分からない）は、外れる。11月と12月に始まったものは、まだ残る
    expect(names(p.laws.rows)).toEqual(['飲食料品の消費税', '働く人への支援金', '議員の数', '除雪の費用']);
    expect(p.laws.groups.map(g => g.lines.map(l => l.name))).toEqual([['国の一般の職員', '裁判官'], ['船の保険'], ['kaku-223-1の正式な名前']]);
    expect(p.laws.n).toBe(7);
    // いくつもの国会の法律が並ぶので、いつの国会からかを言う（会期の記録があるときだけ）
    expect([p.laws.only, p.laws.from]).toEqual([null, '2026-10-05']);
    const has = (day: string, name: string): boolean => names(later(day).laws.rows).includes(name);
    expect([has('2027-12-17', '除雪の費用'), has('2027-12-18', '除雪の費用')]).toEqual([true, false]);
    // 始まったその日に、ページから消えない
    expect(['2027-04-01', '2028-04-01', '2028-04-02'].map(day => has(day, '飲食料品の消費税'))).toEqual([true, true, false]);
    // 会期が書かれていない国会の法案があるあいだは、国会のことを言わない（前の国会を、いまの国会のように言わない）
    expect(p.session).toBeNull();
    expect(p.sessionNo).toBeNull();
  });

  it('前の国会から引き継いだ法案が、次の国会で成立したら、次の国会の法律に数える。国会の1文も、法律の並びも', () => {
    const sessions = [{ no: 223, from: '2027-01-22', to: '2027-06-20' }, ...SESSIONS];
    const over = MATTERS.map(m => (m.id === 'gian:shu-222-8' ? { ...m, cur: 1, events: [...m.events, ...ev('2027-02-10 0 衆議院で可決|2027-02-20 1 参議院で可決し、成立')], updatedAt: '2027-02-20' } : m));
    const passed = buildModel(data({ matters: { generatedAt: '2027-02-28T00:00:00Z', sessions, items: over } }));
    const p = at('2027-03-01', passed);
    expect([p.sessionNo, p.session]).toEqual([223, '1月22日（金）に始まった国会で、2月28日（日）までに、1本の法律ができました。']);
    expect(names(p.laws.rows)).toContain('選挙運動の年齢');
    expect(names(lawsOf(passed, 223, '2027-03-01').rows)).toEqual(['選挙運動の年齢']);
    expect(lawsOf(passed, 222, '2027-03-01').n).toBe(7);
  });
});

describe('「AIに聞く」が、ページと同じ中身から答えるための部品', () => {
  it('1つの国会でできた法律：本数と、大事な順の行。1行だけで並べる小さな法律は入れず、中身をまだ書いていない法律は、題で', () => {
    const { n, rows, plain } = lawsOf(model, 222, DAY);
    expect([n, names(rows), plain]).toEqual([7, ['飲食料品の消費税', '働く人への支援金', '議員の数', '除雪の費用'], ['中身をまだ書いていない法律']]);
    expect(n).toBe(at(DAY).laws.n);
    // ほかに行が無ければ、小さな法律も
    const small = buildModel(data({ matters: { generatedAt: '2026-12-31T03:30:00Z', items: MATTERS.filter(m => ['curated:pay1', 'curated:ship'].includes(m.updateIds[0]!)) } }));
    expect(names(lawsOf(small, 222, DAY).rows).sort()).toEqual(['国の一般の職員', '船の保険']);
    expect(lawsOf(model, 221, DAY)).toEqual({ n: 0, rows: [], plain: [] });
    // AIが書いた題には、印
    const ai = buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: UPDATES.map(u => (u.id === 'gian:shu-222-9' ? { ...u, enriched: 'ai' as const, originalTitle: '正式な名前' } : u)) } }));
    expect(lawsOf(ai, 222, DAY).plain).toEqual(['［AI要約］中身をまだ書いていない法律']);
  });
  it('もう全部始まった法律か：始まる日の決まっていないもの・年度しか分からないものが残っていれば、まだ。中身の書かれていない法律と、話し合っている案は、そう言わない', () => {
    const begun = (day: string): string[] => MATTERS.filter(m => allBegun(m, model.upById, day)).map(m => m.updateIds[0]!.replace('curated:', ''));
    expect(begun('2026-11-01')).toEqual([]);
    expect(begun(DAY)).toEqual(['snow', 'pay2', 'pay1']);
    // 消費税は始まっても、働く人への支援金（2027年度）が残っている。船の保険は、いちばん遅い日を過ぎた
    expect(begun('2027-04-02')).toEqual(['snow', 'pay2', 'pay1', 'ship']);
    expect(begun('2028-04-01')).toEqual(['vat', 'snow', 'pay2', 'pay1', 'ship']);
  });
  it('法案の、ふだんの呼び方：変わることの名前。書かれていなければ空', () => {
    const say = (id: string): string => everydayName(MATTERS.find(m => m.updateIds.includes(id))!, model.upById);
    expect([say('curated:vat'), say('curated:age'), say('gian:shu-222-9')]).toEqual(['飲食料品の消費税と、働く人への支援金', '選挙運動の年齢', '']);
    const three = hand('three', DAY, ['手当', '税金', '保険'].map(name => change({ name })));
    expect(everydayName(MATTERS[0]!, new Map([['curated:vat', { ...three, id: 'curated:vat' }]]))).toBe('手当と、税金など');
  });
});

describe('政府の案と、決まっていないこと', () => {
  it('予算と税の案は、始まる日が近い順。日の書かれていないものは、いちばん下', () => {
    const p = at(DAY);
    expect(names(p.drafts.rows)).toEqual(['来年度の予算', 'ベビーシッター', '介護の基準']);
    expect(p.drafts).toMatchObject({ n: 3, day: '2026-12-25', lines: [] });
    expect(p.drafts.rows.every(r => r.start?.state === null)).toBe(true);
  });

  it('予算が成立したら、案には出さない。案件の無い大綱は、年度の終わりまで', () => {
    const passed = MATTERS.map(m => (m.id === 'm:budget' ? { ...m, cur: 3 } : m));
    const p = at('2027-03-31', buildModel(data({ matters: { generatedAt: '2027-03-30T00:00:00Z', sessions: SESSIONS, items: passed } })));
    expect(names(p.drafts.rows)).toEqual(['ベビーシッター']);
    expect(names(at('2027-04-01').drafts.rows)).toEqual([]);
  });

  it('始まる日が来たのに、記録がその前の日のままなら、案として出さない。記録が新しければ、出す', () => {
    // 集めるしくみが止まっているとき：もう決まったかどうかが分からない
    expect(names(at('2027-04-01').drafts.rows)).not.toContain('来年度の予算');
    const fresh = buildModel(data({ updates: { generatedAt: '2027-04-02T00:00:00Z', items: UPDATES } }));
    expect(names(at('2027-04-02', fresh).drafts.rows)).toEqual(['来年度の予算', '介護の基準']);
  });

  it('内閣が出して話し合っている法律案は、政府の案に。議員が出した案は、決まっていないことに', () => {
    const open = [...MATTERS, bill('kaku-223-1', 2, '2027-01-25 2 提出'), bill('san-223-1', 0, '2027-01-26 0 提出')];
    const p = at('2027-02-01', buildModel(data({ matters: { generatedAt: '2027-01-31T00:00:00Z', sessions: SESSIONS, items: open } })));
    expect(p.drafts.lines.map(l => l.name)).toEqual(['kaku-223-1の正式な名前']);
    expect(p.undecided.lines.map(l => l.name)).toEqual(['san-223-1の正式な名前']);
    expect(p.drafts.n).toBe(4);
    // 国会に出した法律案は、ほかの日に決めたもの：まとめて「12月25日に決めた案」とは言わない
    expect([at(DAY).drafts.day, p.drafts.day]).toEqual(['2026-12-25', null]);
    const kasa = hand('kasa', '2026-12-25', [change({ name: '傘の決まり' })], { stage: { steps: KAKU, index: 2, label: '国会審議' } });
    const sent = buildModel(data({ updates: { generatedAt: '2026-12-31T00:00:00Z', items: [...UPDATES, kasa] }, matters: { generatedAt: '2026-12-31T00:00:00Z', sessions: SESSIONS, items: [...MATTERS, bill('kaku-222-30', 2, '2026-12-08 2 提出', { updateIds: ['curated:kasa'] })] } }));
    expect([names(at(DAY, sent).drafts.rows).includes('傘の決まり'), at(DAY, sent).drafts.day]).toEqual([true, null]);
    // 成立しなかった案は前の国会のもの、話し合っている案には次の国会のものもある
    expect([at(DAY).undecided.same, p.undecided.same, p.undecided.session?.no]).toEqual([true, false, 222]);
  });

  it('同じ名前の、中身をまだ書いていない案は、国会に出た日か、議案の番号で見分ける。1件ずつの行と同じ名前なら、そこでも', () => {
    const title = '政治資金規正法の一部を改正する法律案';
    const lines = (...list: Matter[]): string[] => at('2027-02-01', buildModel(data({ matters: { generatedAt: '2027-01-31T00:00:00Z', sessions: SESSIONS, items: [...MATTERS, ...list] } }))).undecided.lines.map(l => l.name);
    const one = (id: string, events: string, name = title): Matter => bill(id, 0, events, { title: name });
    expect(lines(one('shu-223-1', '2027-01-25 0 提出'), one('shu-223-2', '2027-01-28 0 提出'))).toEqual([`${title}（1月25日に出た案）`, `${title}（1月28日に出た案）`]);
    // 出た日が同じ・記録に無い（前の国会から引き継いだ法案）
    expect(lines(one('shu-223-1', '2027-01-25 0 提出'), one('san-223-2', '2027-01-25 0 提出'))).toEqual([`${title}（第223回国会・衆議院1号）`, `${title}（第223回国会・参議院2号）`]);
    expect(lines(one('shu-221-1', '2026-10-05 0 衆議院の議院運営委員会に付託'), one('kaku-221-14', '2026-10-05 0 衆議院の議院運営委員会に付託'))).toEqual([`${title}（第221回国会・衆議院1号）`]);
    // 1件ずつの行と同じ名前（行の名前は、そのまま）
    const p = at('2027-02-01', buildModel(data({ matters: { generatedAt: '2027-01-31T00:00:00Z', sessions: SESSIONS, items: [...MATTERS, one('shu-223-1', '2027-01-25 0 提出', '選挙運動の年齢')] } })));
    expect([names(p.undecided.rows), p.undecided.lines.map(l => l.name)]).toEqual([['選挙運動の年齢'], ['選挙運動の年齢（1月25日に出た案）']]);
    // 中身を書いた案どうしが同じ名前（衆議院と参議院に出た、よく似た案）：1件ずつの行でも、同じように見分ける。ほかの行は、名前だけのまま
    const talks = (...list: [id: string, events: string][]): string[] => {
      const written = list.map(([id]) => hand(id, '2027-01-28', [change({ name: '政治への寄附' })], { stage: { steps: MEMBER, index: 0, label: '衆議院で審議中' } }));
      const items = [...MATTERS, ...list.map(([id, events]) => bill(id, 0, events, { updateIds: [`curated:${id}`] })), one('shu-223-9', '2027-01-29 0 提出', '政治への寄附')];
      const { undecided } = at('2027-02-01', buildModel(data({ updates: { generatedAt: '2027-01-31T00:00:00Z', items: [...UPDATES, ...written] }, matters: { generatedAt: '2027-01-31T00:00:00Z', sessions: SESSIONS, items } })));
      return [...undecided.rows, ...undecided.lines].map(x => x.name);
    };
    expect(talks(['shu-223-1', '2027-01-25 0 提出'], ['san-223-2', '2027-01-28 0 提出']).sort()).toEqual(['政治への寄附（1月25日に出た案）', '政治への寄附（1月28日に出た案）', '政治への寄附（1月29日に出た案）', '選挙運動の年齢']);
    expect(talks(['shu-223-1', '2027-01-25 0 提出'], ['san-223-2', '2027-01-25 0 提出']).sort()).toEqual(['政治への寄附（第223回国会・参議院2号）', '政治への寄附（第223回国会・衆議院1号）', '政治への寄附（第223回国会・衆議院9号）', '選挙運動の年齢']);
    // 1つだけなら、名前だけのまま（題だけの案のほうに添える）
    expect(talks(['shu-223-1', '2027-01-25 0 提出']).sort()).toEqual(['政治への寄附', '政治への寄附（1月29日に出た案）', '選挙運動の年齢']);
    // 議案の記録が無い、成立しなかった案は、動きの題で
    const bare = at(DAY, buildModel(data({ matters: { generatedAt: '', items: [] } })));
    expect(bare.undecided.stopped.map(l => l.name)).toEqual(['teate1の題', 'teate2の題', '消費税を、一律5%に']);
  });

  it('同じ名前の法律が2本成立したら、行でも、国会に出た日で見分ける。1本だけなら、名前だけのまま', () => {
    const rows = (...ids: string[]): string[] => {
      const written = ids.map(id => hand(id, '2026-12-16', [change({ name: '政治への寄附', start: { on: '2027-04-01' } })]));
      const made = ids.map((id, i) => bill(id, 2, `2026-1${i}-26 0 提出|2026-12-01 0 衆議院で可決|2026-12-09 1 参議院で可決し、成立|2026-12-16 2 公布（法律第9${i}号）`, { updateIds: [`curated:${id}`] }));
      const p = at(DAY, buildModel(data({ updates: { generatedAt: '2026-12-31T00:00:00Z', items: [...UPDATES, ...written] }, matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: [...MATTERS, ...made] } })));
      return p.laws.rows.map(r => r.name).filter(n => n.startsWith('政治への寄附')).sort();
    };
    expect(rows('shu-222-21')).toEqual(['政治への寄附']);
    expect(rows('shu-222-21', 'san-222-22')).toEqual(['政治への寄附（10月26日に出た案）', '政治への寄附（11月26日に出た案）']);
  });

  it('どこまで決まったものか：成立した法律・予算、国会に出ている案、政府の案。記録が古くて分からなくなったら、分からない', () => {
    const place = (id: string, today = DAY, m = model): string => placeOf(m, m.upById.get(`curated:${id}`)!, today);
    expect(['vat', 'age', 'teate1', 'shohi', 'budget', 'taiko'].map(id => place(id))).toEqual(['law', 'bill', 'stopped', 'stopped', 'plan', 'plan']);
    // 予算が成立したら、案ではない
    const passed = buildModel(data({ matters: { generatedAt: '2027-03-30T00:00:00Z', sessions: SESSIONS, items: MATTERS.map(m => (m.id === 'm:budget' ? { ...m, cur: 3 } : m)) } }));
    expect([place('budget', '2027-03-31', passed), place('budget', '2027-06-01', passed)]).toEqual(['done', 'done']);
    // 始まる日が来たのに、記録がその前の日のまま・案件の無い大綱の、年度の終わりのあと
    expect([place('budget', '2027-03-31'), place('budget', '2027-04-01'), place('taiko', '2027-03-31'), place('taiko', '2027-04-01')]).toEqual(['plan', 'unsure', 'plan', 'unsure']);
    // 議員の案は、記録が古くなっても、案のまま（いつの記録かを添えて出す：talkView）
    expect(place('age', '2027-06-01')).toBe('bill');
    // 内閣の法律案は、始まる日が来たら分からない
    const cabinet = hand('kasa', '2027-01-25', [change({ name: '傘の決まり', start: { on: '2027-04-01' } })], { stage: { steps: KAKU, index: 2, label: '国会審議' } });
    const sent = buildModel(data({ updates: { generatedAt: '2027-02-01T00:00:00Z', items: [...UPDATES, cabinet] }, matters: { generatedAt: '2027-02-01T00:00:00Z', sessions: SESSIONS, items: [...MATTERS, bill('kaku-223-1', 2, '2027-01-25 2 提出', { updateIds: ['curated:kasa'] })] } }));
    expect([place('kasa', '2027-02-01', sent), place('kasa', '2027-04-01', sent)]).toEqual(['bill', 'unsure']);
    expect([names(at('2027-02-01', sent).drafts.rows), names(at('2027-04-01', sent).drafts.rows)].map(x => x.includes('傘の決まり'))).toEqual([true, false]);
    // 議案の記録が届いていないとき：動きの段階で。税の法律案と、税制改正の大綱を、取りちがえない
    const bare = buildModel(data({ matters: { generatedAt: '', items: [] } }));
    expect(['vat', 'age', 'teate1', 'shohi', 'budget', 'taiko'].map(id => place(id, DAY, bare))).toEqual(['law', 'bill', 'stopped', 'stopped', 'plan', 'plan']);
    const tax = { ...UPDATES.find(u => u.id === 'curated:shohi')!, stage: { steps: MEMBER, index: 0, label: '衆議院で審議中' }, links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE.htm' }] };
    expect([isLawMove(tax), isLawMove(UPDATES.find(u => u.id === 'curated:taiko')!), isLawMove(UPDATES.find(u => u.id === 'curated:budget')!)]).toEqual([true, false, false]);
  });

  it('成立しなかった案は、国会に出た順に全部。同じ名前の案には、出た日を添える', () => {
    const p = at(DAY);
    expect(names(p.undecided.rows)).toEqual(['選挙運動の年齢']);
    expect(p.undecided.stopped.map(l => [l.name, l.end])).toEqual([
      ['消費税を、一律5%に', '参議院で、採決しないことに'],
      ['子どもの手当（11月18日に出た案）', '話し合いが終わらず'],
      ['子どもの手当（12月4日に出た案）', '話し合いが終わらず']
    ]);
    expect(p.undecided).toMatchObject({ n: 4, session: { no: 222 } });
    // 題だけの案（前の国会から引き継いで、撤回されたもの）は、先に出ていても、あとに
    const over = [...MATTERS, bill('shu-221-28', 0, '2026-10-05 0 衆議院の委員会に付託', { stop: '撤回' })];
    const more = at(DAY, buildModel(data({ matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: over } }))).undecided;
    expect(more.stopped.map(l => l.name).at(-1)).toBe('shu-221-28の正式な名前');
    expect(more.stopped.map(l => [!!l.c, l.end]).slice(-2)).toEqual([[true, '話し合いが終わらず'], [false, '撤回']]);
  });

  it('いまの法案（ホームの「法案のゆくえ」の範囲）：話し合いの続くものと、いちばん新しい国会で決まったもの。前の国会で終わったものは、記録に残っていても入れない', () => {
    const ids = (list: Matter[]): string[] => currentBills(list, SESSIONS).map(m => m.id.slice(5));
    const all = MATTERS.filter(m => m.origin === 'bill').map(m => m.id.slice(5));
    expect(ids(MATTERS)).toEqual(all);
    // 前の国会：できた法律と、成立しなかった案は外す。話し合いの続いている案は残す
    const before = [
      bill('kaku-221-3', 4, '2026-04-10 2 提出|2026-06-12 3 参議院で可決し、成立|2026-06-19 4 公布（法律第50号）'),
      bill('shu-221-5', 0, '2026-05-20 0 提出|2026-07-25 0 衆議院で審議未了', { stop: '未了' }),
      bill('shu-221-6', 0, '2026-10-05 0 衆議院の委員会に付託')
    ];
    expect(ids([...before, ...MATTERS])).toEqual(['shu-221-6', ...all]);
    // 次の国会で、はじめの法律ができたら、前の国会の法律は外れる。成立しなかった案は、次の国会で成立しなかった案が出るまで残る
    const next = bill('kaku-223-1', 3, '2027-01-25 2 提出|2027-02-19 3 参議院で可決し、成立');
    const open = ['shu-222-8', 'san-222-10', 'san-222-5', 'san-222-2'];
    expect(ids([...MATTERS, next])).toEqual([...open, 'kaku-223-1']);
    expect(ids([...MATTERS, next, bill('shu-223-1', 0, '2027-01-25 0 提出', { stop: '撤回' })])).toEqual(['shu-222-8', 'kaku-223-1', 'shu-223-1']);
    expect(currentBills([], undefined)).toEqual([]);
  });

  it('どうなったかを、ふだんのことばで', () => {
    const word = (stop: string, events: string): string => endWord(bill('san-222-1', 0, events, { stop }));
    expect(word('未了', ENDED)).toBe('話し合いが終わらず');
    expect(word('参議院議了', `${ENDED}|2026-12-14 0 参議院で否決`)).toBe('参議院で否決');
    expect(word('本院議了', `${ENDED}|2026-12-14 0 衆議院で否決`)).toBe('衆議院で否決');
    expect(word('議決不要', `${ENDED}|2026-12-14 0 参議院で議決不要`)).toBe('参議院で、採決しないことに');
    expect(word('撤回', ENDED)).toBe('撤回');
    expect(endWord(bill('kaku-222-1', 4, PASSED))).toBe('');
  });

  it('話し合っている案は、いまどこか。古い記録には、いつの記録かを添える', () => {
    const u = { stage: { steps: MEMBER, index: 0, label: '衆議院で閉会中審査' }, date: '2026-12-23' };
    const m = { events: ev('2026-12-08 0 提出|2026-12-10 0 衆議院の政治改革に関する特別委員会に付託'), updatedAt: '2026-12-10' };
    const talk = (x: Parameters<typeof talkView>[0], y: Parameters<typeof talkView>[1], recorded: string, today: string): string => {
      const v = talkView(x, y, recorded, today);
      return [v.top, v.main, v.sub, v.state ?? ''].join('|');
    };
    expect(talk(u, m, '2026-12-31T03:30:00Z', DAY)).toBe('|次の国会|でも話し合います|');
    expect(talk(u, m, '2026-12-31T03:30:00Z', '2027-02-01')).toBe('|次の国会|でも話し合います|2026年12月31日（木）の記録');
    // 議案の記録のほうが新しければ、記録の、いちばん新しい院
    const moved = { events: [...m.events, ...ev('2027-02-10 0 衆議院で可決|2027-02-12 0 参議院の政治改革に関する特別委員会に付託')], updatedAt: '2027-02-12' };
    expect(talk(u, moved, '2027-02-13T00:00:00Z', '2027-02-13')).toBe('いまは|話し合い中|参議院で|');
    expect(talk({ date: '2027-01-26' }, null, '2027-01-27T00:00:00Z', '2027-01-27')).toBe('いまは|話し合い中|国会で|');
  });
});

describe('意見募集と、そのほかの発表', () => {
  it('受付中のものだけ、締切の近い順。人がふだんのことばで書いたものは別に。同じ件の知らせは1つだけ', () => {
    const p = at(DAY);
    expect(p.calls.picked.map(c => [c.name, c.state.left, c.ministry, c.url])).toEqual([['介護保険の決まり', 7, '厚生労働省', 'https://public-comment.e-gov.go.jp/1']]);
    // 府省の名前の書かれていない募集には、出し手を言わない
    expect(p.calls.rest.map(c => [c.u.id, c.state.left, c.ministry])).toEqual([['pubcomment:2', 3, '']]);
    expect(p.calls.n).toBe(2);
    expect(at('2027-01-08').calls.n).toBe(0);
  });

  it('上のどれにも出していないものだけを、日ごとに。定例の発表と、同じ件の知らせは出さない', () => {
    const p = at(DAY);
    expect(p.days.map(d => [d.date, d.items.map(u => u.id)])).toEqual([
      ['2026-12-16', ['mof:1']],
      ['2026-12-01', ['pubcomment:3']]
    ]);
  });
});

describe('おもな発表', () => {
  const qa = { what: '出します。', who: '家庭です。', when: '12月からです。' };
  const news = (id: string, date: string, importance: number, over: Partial<UpdateItem> = {}): UpdateItem => update({ id, title: `${id}の題`, date, importance, ministry: '経済産業省', qa, ...over });
  const withNews = (...list: UpdateItem[]): ReturnType<typeof buildModel> => buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: [...UPDATES, ...list] } }));

  it('中身の書かれた、大事なものを、大事な順に。いつ・どこの発表かを添える。日ごとの並びには、もう出さない', () => {
    const p = at(DAY, withNews(news('kessan', '2026-11-20', 72), news('denki', '2026-11-13', 80), news('new', '2026-12-10', 72)));
    expect(p.main.map(l => [l.name, l.to])).toEqual([
      ['denkiの題', '11月13日（金）・経済産業省'],
      ['newの題', '12月10日（木）・経済産業省'],
      ['kessanの題', '11月20日（金）・経済産業省']
    ]);
    expect(p.days.flatMap(d => d.items.map(u => u.id))).toEqual(['mof:1', 'pubcomment:3']);
    expect(keyFor(p, model, 'denki')).toBe('denki');
  });

  it('中身の無いもの・小さなもの・締切のあるもの・60日より前のものは、日ごとの並びに', () => {
    const p = at(DAY, withNews(news('noqa', '2026-12-10', 90, { qa: undefined }), news('small', '2026-12-10', 59), news('due', '2026-12-10', 90, { deadline: '2027-01-31' }), news('old', '2026-10-31', 90), news('edge', '2026-11-01', 60)));
    expect(p.main.map(l => l.key)).toEqual(['edge']);
    expect(new Set(p.days.flatMap(d => d.items.map(u => u.id)))).toEqual(new Set(['noqa', 'small', 'due', 'old', 'mof:1', 'pubcomment:3']));
  });

  it('多くても6件。それより下のものは、日ごとの並びに残る（消さない）', () => {
    const list = Array.from({ length: 8 }, (_, i) => news(`n${i}`, '2026-12-10', 90 - i));
    const p = at(DAY, withNews(...list));
    expect(p.main.map(l => l.key)).toEqual(['n0', 'n1', 'n2', 'n3', 'n4', 'n5']);
    expect(p.days.find(d => d.date === '2026-12-10')!.items.map(u => u.id).sort()).toEqual(['n6', 'n7']);
  });
});

describe('いちばん上の答え', () => {
  it('これからいちばん近く始まるもの。額の所を大きく。いまの額・期間・あと何日かは、記録ときょうから', () => {
    const lead = at(DAY).lead!;
    expect(lead.row.key).toBe('curated:vat');
    // 次に来る4月なので、大きな1文は「4月」とだけ（年と日は、下の文にある）
    expect(lead.parts).toEqual([{ t: '食料品の消費税は、4月から', big: false }, { t: '1%', big: true }, { t: 'です。', big: false }]);
    expect(lead.support).toEqual([
      { t: 'いまは8%です。', strong: false },
      { t: '2027年4月1日（木）から', strong: true },
      { t: '2年間、1%になります。', strong: false },
      { t: 'あと91日です。', strong: true }
    ]);
    expect(at('2027-03-31').lead!.support.at(-1)).toEqual({ t: 'あしたからです。', strong: true });
    // 1年より先なら、年も言う。年が明けたら、下の文の年は消える
    expect(at('2026-04-30').lead!.parts[0]!.t).toBe('食料品の消費税は、2027年4月から');
    expect(at('2026-05-01').lead!.parts[0]!.t).toBe('食料品の消費税は、4月から');
    expect(at('2027-01-01').lead!.support[1]!.t).toBe('4月1日（木）から');
  });

  it('始まったら、次に始まるもの。無ければ null', () => {
    // 年度だけが分かっているものは、その年度に入ったら、まだ始まっていないとは言えない
    expect(at('2027-04-01').lead).toBeNull();
    const only = buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: UPDATES.map(u => (u.id === 'curated:vat' ? { ...u, changes: u.changes!.slice(1) } : u)) } }));
    const lead = at(DAY, only).lead!;
    expect(lead.parts).toEqual([{ t: '働く人への支援金が、2027年度に始まります。', big: false }]);
    expect(lead.support).toEqual([{ t: '2027年度からです。', strong: false }]);
  });

  it('期間が、ちょうど何年かでなければ、終わる日を', () => {
    const odd = UPDATES.map(u => (u.id === 'curated:vat' ? { ...u, changes: [{ ...u.changes![0]!, start: { on: '2027-04-01', until: '2029-03-30' } }] } : u));
    const lead = at(DAY, buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: odd } }))).lead!;
    expect(lead.support.map(x => x.t).join('')).toContain('2027年4月1日（木）から2029年3月30日（金）まで、1%になります。');
  });

  it('国会のことは、会期と、法案の記録から。会期の途中までの記録なら、いつまでの数かを言う', () => {
    const s = { session: SESSIONS[0]!, closed: true, laws: 7, bills: 11 };
    expect(sessionText(s, '2026-12-31T03:30:00Z', DAY)).toBe('12月23日（水）に閉じた国会で、7本の法律ができました。');
    expect(sessionText(s, '2026-12-16T19:30:00Z', DAY)).toBe('10月5日（月）に始まった国会で、12月17日（木）までに、7本の法律ができました。');
    expect(sessionText({ ...s, closed: false, laws: 0 }, '2026-10-20T00:00:00Z', '2026-10-20')).toBe('10月5日（月）に始まった国会で、10月20日（火）までに、できた法律はありません。');
    // その国会の法案の記録のうち、いちばん古いもので言う（人が一部だけを新しくしても、残りまで新しいようには言わない）
    const read = (seen: string): string | null => at(DAY, buildModel(data({ matters: { generatedAt: seen, sessions: SESSIONS, items: [...MATTERS, bill('san-222-14', 0, '2026-12-04 0 提出')] } }))).session;
    expect(read('2026-12-31T03:30:00Z')).toBe('12月23日（水）に閉じた国会で、7本の法律ができました。');
    expect(read('2026-12-16T19:30:00Z')).toBe('10月5日（月）に始まった国会で、12月17日（木）までに、7本の法律ができました。');
    expect(at(DAY, buildModel(data({ matters: { generatedAt: '', items: MATTERS } }))).session).toBeNull();
  });
});

describe('議案の記録が、まだ届いていない・読めなかったとき', () => {
  it('人が書いた動きの段階で分ける。国会のことは言わない', () => {
    const p = at(DAY, buildModel(data({ matters: { generatedAt: '', items: [] }, missing: [{ path: 'matters.json', kind: 'failed', reason: '' }] })));
    expect(names(p.laws.rows)).toEqual(['飲食料品の消費税', '働く人への支援金', '議員の数', '除雪の費用']);
    expect(p.laws.n).toBe(6);
    expect(names(p.drafts.rows)).toEqual(['来年度の予算', 'ベビーシッター', '介護の基準']);
    expect(names(p.undecided.rows)).toEqual(['選挙運動の年齢']);
    expect(p.undecided.stopped).toHaveLength(3);
    expect(p.session).toBeNull();
  });
});

describe('中身を確かめた日', () => {
  it('いちばん古い日から、新しい日まで。1行だけのものも入れる。中身の書かれたものが無ければ null', () => {
    const on = (id: string, checked: string) => (u: UpdateItem): UpdateItem => (u.id === `curated:${id}` ? { ...u, changes: u.changes!.map(c => ({ ...c, checked })) } : u);
    const read = (...edits: ((u: UpdateItem) => UpdateItem)[]) => at(DAY, buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: UPDATES.map(u => edits.reduce((x, f) => f(x), u)) } }))).checked;
    expect(read()).toEqual({ from: DAY, to: DAY });
    expect(read(on('vat', '2026-12-20'))).toEqual({ from: '2026-12-20', to: DAY });
    expect(read(on('teate1', '2026-12-01'), on('pay1', '2027-01-05'))).toEqual({ from: '2026-12-01', to: '2027-01-05' });
    expect(at(DAY, buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: [UPDATES.at(-2)!] } }))).checked).toBeNull();
  });
});

describe('アドレスの1件が、どの行か', () => {
  it('動きのIDでも、法案のIDでも、2つめの行でも引ける。ページに無いものは null', () => {
    const p = at(DAY);
    expect(keyFor(p, model, 'curated:vat')).toBe('curated:vat');
    expect(keyFor(p, model, 'curated:vat~2')).toBe('curated:vat~2');
    expect(keyFor(p, model, 'gian:kaku-222-1')).toBe('curated:vat');
    expect(keyFor(p, model, 'curated:pay1')).toBe('curated:pay1');
    expect(keyFor(p, model, 'gian:san-222-10')).toBe('curated:teate2');
    expect(keyFor(p, model, 'curated:budget')).toBe('curated:budget');
    expect(keyFor(p, model, 'mof:1')).toBeNull();
    expect(keyFor(p, model, 'なにか')).toBeNull();
    expect(idOfKey('curated:vat~2')).toBe('curated:vat');
    expect(idOfKey('gian:kaku-222-1')).toBe('gian:kaku-222-1');
  });

  it('その行がページから外れていたら、同じ動きのほかの行を、代わりに開かない。元の動きは、動きの一覧で見せる', () => {
    // 始まってから1年を過ぎた、前の国会の法律の、1つめの中身だけが外れた日（2つめは、2028年度から始まる）
    const next = [...MATTERS, bill('kaku-223-1', 3, '2027-01-25 2 提出|2027-02-10 2 衆議院で可決|2027-02-20 3 参議院で可決し、成立')];
    const items = UPDATES.map(u => (u.id === 'curated:vat' ? { ...u, changes: [u.changes![0]!, { ...u.changes![1]!, start: { fy: 2028 } }] } : u));
    const late = buildModel(data({ updates: { generatedAt: '2026-12-16T19:30:00Z', items }, matters: { generatedAt: '2028-04-09T00:00:00Z', sessions: SESSIONS, items: next } }));
    const p = at('2028-04-10', late);
    expect(p.laws.rows.map(r => r.key)).toEqual(['curated:vat~2', 'curated:seats']);
    expect([keyFor(p, late, 'curated:vat'), keyFor(p, late, 'curated:vat~2'), keyFor(p, late, 'curated:snow')]).toEqual([null, 'curated:vat~2', null]);
    // 法案のIDなら、その法案の、残っている行。行が1つも無ければ null
    expect([keyFor(p, late, 'gian:kaku-222-1'), keyFor(p, late, 'gian:shu-222-6')]).toEqual(['curated:vat~2', null]);
    expect(['curated:vat', 'curated:vat~2', 'gian:shu-222-6', 'gian:shu-222-9', 'mof:1'].map(id => moveOf(late, id))).toEqual(['curated:vat', 'curated:vat', 'curated:snow', 'gian:shu-222-9', 'mof:1']);
    // いまのデータに無いもの・動きの無い法案（案件だけ）
    expect(['なにか', 'なにか~2', 'gian:kaku-223-1', 'gian:kaku-299-1', 'm:budget'].map(id => moveOf(late, id))).toEqual([null, null, null, null, null]);
  });
});

describe('段階の線', () => {
  const MARK: Readonly<Record<TrackStop['state'], string>> = { done: '●', unrec: '◌', now: '★', stopped: '×', next: '○' };
  const line = (t: TrackStop[] | null): string | null => t && t.map(s => `${MARK[s.state]}${s.name}${s.sub ? `（${s.sub}）` : ''}`).join(' ');
  const law = (m: Matter, start: Change['start'], today = DAY, decided = true): string | null => {
    const c = change({ name: 'x', ...(start ? { start } : {}) });
    return line(billTrack(m, c, startView(c.start, today, { decided }), today, SESSIONS[0]));
  };

  it('成立した法律：提出、2つの院、公布、はじまる。いまの所は、着いたうちのいちばん先', () => {
    const m = bill('kaku-222-1', 4, PASSED);
    expect(law(m, { on: '2027-04-01' })).toBe('●内閣が提出（10月9日） ●衆議院で可決（11月6日） ●参議院で可決、成立（12月14日） ★公布（12月18日） ○はじまる（2027年4月1日）');
    expect(law(m, { on: '2027-04-01' }, '2027-04-01')).toBe('●内閣が提出（2026年10月9日） ●衆議院で可決（2026年11月6日） ●参議院で可決、成立（2026年12月14日） ●公布（2026年12月18日） ★はじまる（4月1日）');
    expect(law(m, undefined)).toBe('●内閣が提出（10月9日） ●衆議院で可決（11月6日） ●参議院で可決、成立（12月14日） ★公布（12月18日）');
  });

  it('公布の記録が無い法律：始まる前なら「まだ記録なし」、始まっていれば「日付は未記録」', () => {
    const m = bill('shu-222-3', 1, '2026-11-12 0 提出|2026-12-01 0 衆議院で可決|2026-12-23 1 参議院で可決し、成立');
    expect(law(m, { none: '未定' })).toBe('●国会に提出（11月12日） ●衆議院で可決（12月1日） ★参議院で可決、成立（12月23日） ○公布（まだ記録なし） ○はじまる（日は未定）');
    expect(law(m, { on: '2026-12-25' })).toBe('●国会に提出（11月12日） ●衆議院で可決（12月1日） ●参議院で可決、成立（12月23日） ◌公布（日付は未記録） ★はじまる（12月25日）');
  });

  it('話し合っている案と、成立しなかった案', () => {
    const open = bill('shu-222-8', 0, '2026-12-08 0 提出|2026-12-10 0 衆議院の政治改革に関する特別委員会に付託');
    expect(law(open, { none: '未定', note: '公布から3か月後' }, DAY, false)).toBe('●国会に提出（12月8日） ★衆議院（話し合いの途中） ○参議院 ○公布 ○はじまる（公布から3か月後）');
    const second = bill('san-222-9', 0, '2026-11-25 0 提出|2026-12-01 0 参議院で可決|2026-12-03 0 衆議院の内閣委員会に付託');
    expect(law(second, undefined, DAY, false)).toBe('●国会に提出（11月25日） ●参議院で可決（12月1日） ★衆議院（話し合いの途中） ○公布');
    expect(law(bill('kaku-223-1', 2, '2027-01-25 2 提出'), undefined, '2027-01-26', false)).toBe('★内閣が提出（1月25日） ○衆議院 ○参議院 ○公布');
    expect(law(bill('san-222-4', 0, ENDED, { stop: '未了' }), undefined, DAY, false)).toBe('●国会に提出（11月13日） ×話し合いが終わらず（12月23日に閉会）');
    expect(law(bill('san-222-3', 0, `${ENDED}|2026-12-14 0 参議院で否決`, { stop: '参議院議了' }), undefined, DAY, false)).toBe('●国会に提出（11月13日） ×参議院で否決（12月14日）');
  });

  it('衆議院で再可決・参議院が修正した法案は、議決の順に。成立させた議決が記録に無ければ、組み立てない', () => {
    const again = bill('kaku-223-2', 3, '2027-02-01 2 提出|2027-02-20 2 衆議院で可決|2027-03-10 2 参議院で否決|2027-03-20 3 衆議院で再可決し、成立');
    expect(law(again, undefined, '2027-03-31')).toBe('●内閣が提出（2月1日） ●衆議院で可決（2月20日） ★衆議院で再可決、成立（3月20日） ○公布（まだ記録なし）');
    expect(law(bill('shu-222-6', 1, '2026-11-26 0 提出|2026-12-01 0 衆議院で可決'), undefined)).toBeNull();
    expect(law(bill('kaku-222-7', 2, '2026-11-26 2 衆議院の内閣委員会に付託'), undefined)).toBeNull();
  });

  it('政府の案：案件の段階から。国会の段階の無い並びでは、組み立てない', () => {
    const m = MATTERS.at(-1)!;
    const c = change({ name: 'x', start: { month: '2027-04' } });
    const start = (today: string) => startView(c.start, today, { decided: false });
    expect(line(draftTrack(m, { date: '2026-12-25' }, c, start(DAY), DAY))).toBe('★政府の案（12月25日） ○国会で話し合い ○成立 ○はじまる（2027年4月）');
    const sent = { ...m, cur: 2, events: [...m.events, ...ev('2027-01-25 2 国会に提出')] };
    expect(line(draftTrack(sent, { date: '2026-12-25' }, c, start('2027-02-01'), '2027-02-01'))).toBe('●政府の案（2026年12月25日） ★国会で話し合い（1月25日） ○成立 ○はじまる（2027年4月）');
    // 政府の案の日が記録に無いとき：動きの日付は、案件がまだその段階にいるあいだだけ、その日のこと
    const bare = { ...m, events: [] };
    expect(line(draftTrack(bare, { date: '2026-12-25' }, c, start(DAY), DAY))).toBe('★政府の案（12月25日） ○国会で話し合い ○成立 ○はじまる（2027年4月）');
    expect(line(draftTrack({ ...bare, cur: 3 }, { date: '2027-03-30' }, c, start(DAY), DAY))).toBe('●政府の案 ●国会で話し合い ★成立 ○はじまる（2027年4月）');
    expect(draftTrack({ ...m, steps: ['検討', '決定'] }, { date: DAY }, c, null, DAY)).toBeNull();
  });
});

describe('法律の名前と、公式のページ', () => {
  it('公布の記録から、法律の番号。案は「法律案の名前」。法案でなければ null', () => {
    const u = { title: 'ふだんのことばの題', originalTitle: '租税…に関する法律' };
    expect(lawName(bill('kaku-222-1', 4, PASSED), u)).toEqual({ word: '法律の名前', name: '租税…に関する法律', no: '令和8年法律第102号' });
    expect(lawName(bill('san-222-4', 0, ENDED), null)).toEqual({ word: '法律案の名前', name: 'san-222-4の正式な名前', no: '' });
    expect(lawName(MATTERS.at(-1)!, u)).toBeNull();
    expect(lawName(null, u)).toBeNull();
  });

  it('リンクは、押すと何が読めるか', () => {
    expect(linkName('衆議院 議案経過', true)).toBe('国会での審議の記録（衆議院）');
    expect(linkName('衆議院 法律案の本文', true)).toBe('法律の本文（国会に出たときのもの）');
    expect(linkName('法案の本文', false)).toBe('法律案の本文（衆議院）');
    expect(linkName('財務省 令和9年度予算の政府案', false)).toBe('財務省 令和9年度予算の政府案');
  });
});
