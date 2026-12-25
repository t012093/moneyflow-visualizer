import { describe, expect, it } from 'vitest';
import { DATA_FILES, LOAD_TEXT } from '../data/load.ts';
import { AppStore, type Env } from '../state/store.ts';
import { BILLS } from '../test/bills.ts';
import { makeModel, matter, update } from '../test/fixtures.ts';
import type { Matter, UpdateItem } from '../types.ts';
import { billAnswer, isLawName, LAW_RE, lawsIn, readBills, type BillTools } from './bills.ts';
import { localAnswer } from './local.ts';
import { matchTheme } from './money.ts';
import { ansUpdate } from './parts.ts';
import { topicRun } from './topicWords.ts';
import type { ChatContext, ChatReply } from './types.ts';

const TODAY = '2026-12-17';
const CURATED: Readonly<Record<string, string>> = { 'gian:kaku-222-1': 'curated:vat', 'gian:kaku-222-10': 'curated:sdfpay' };
/** 2026年12月17日の法案27件（test/bills.ts）。分野は、社会保障の3件（手当とB型肝炎）だけ、実際のデータと同じに */
const bills: Matter[] = BILLS.map(b => ({
  ...b,
  type: 'law',
  theme: /手当|肝炎/.test(b.title) ? 'social' : 'other',
  origin: 'bill',
  updateIds: [...(CURATED[b.id] ? [CURATED[b.id]!] : []), b.id]
}));
const budgets: Matter[] = [
  matter({ id: 'm:r9-budget', title: '令和9年度予算', cur: 0, events: [{ date: '2026-12-04', at: 0, text: '「予算編成の基本方針」を閣議決定' }], updatedAt: '2026-12-04' }),
  matter({ id: 'm:r8-hosei2', title: '令和8年度 第2次補正予算', cur: 0 }),
  matter({ id: 'm:r8-hosei1', title: '令和8年度 補正予算（第1号）', cur: 4, events: [{ date: '2026-06-05', at: 3, text: '政府案どおり成立' }], updatedAt: '2026-06-05' })
];
/** 議案の動き（段階のことばは、収集システムが付けたもの） */
const billUpdate = (m: Matter): UpdateItem => {
  const [, by] = /:(kaku|shu|san)-/.exec(m.id) ?? [];
  const passed = m.events.find(e => /^(?:衆|参)議院で可決$/.test(e.text))?.text.slice(0, 3);
  const at = passed ? (passed === '衆議院' ? '参議院' : '衆議院') : by === 'san' ? '参議院' : '衆議院';
  const open = m.cur <= m.steps.indexOf('国会審議');
  return update({
    id: m.id,
    date: m.updatedAt,
    type: 'law',
    theme: m.theme,
    title: m.title,
    summary: `${by === 'kaku' ? '内閣' : by === 'shu' ? '衆議院議員' : '参議院議員'}提出の法案です。${open && !m.stop ? '審議中です。' : ''}`,
    sourceId: 'shugiin',
    links: m.links,
    stage: { steps: m.steps, index: m.cur, label: open && !m.stop ? `${at}で審議中` : m.steps[m.cur]! }
  });
};
const updates: UpdateItem[] = [
  update({
    id: 'curated:vat',
    date: '2026-12-14',
    type: 'tax',
    theme: 'whole',
    title: '飲食料品の消費税率を1%に下げる法律が成立',
    summary: '2027年4月から2年間、飲食料品の消費税率を8%から1%に下げる法律です。',
    sourceId: 'curated',
    enriched: 'curated',
    qa: { what: '飲食料品の税率が1%になります。', who: '食料品を買うすべての人です。', when: '2027年4月1日から2年間です。' }
  }),
  update({ id: 'curated:sdfpay', date: '2026-11-20', type: 'law', title: '自衛官などの給与を改定する法律が公布', summary: '防衛省の職員の俸給月額などを改定する法律です。', sourceId: 'curated', enriched: 'curated', qa: { what: '俸給月額が変わります。', who: '自衛官などです。', when: '' } }),
  ...bills.map(billUpdate)
];
const data = { updates: { generatedAt: `${TODAY}T00:00:00.000Z`, items: updates }, matters: { generatedAt: `${TODAY}T00:00:00.000Z`, items: [...bills, ...budgets] } };
const model = makeModel(data);
const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date(`${TODAY}T03:00:00Z`) };
const state = new AppStore(model, env).getState();
const ctx: ChatContext = { model, state, screen: 'ホーム', today: TODAY };
const tools = (c = ctx): BillTools => ({ isTopic: topicRun, hits: () => false, themeOf: w => matchTheme(w, c), update: u => ansUpdate(u, c) });
const ask = (q: string, c = ctx): ChatReply | null => billAnswer(q, c, tools(c));
const text = (q: string): string => ask(q)?.text ?? '';
const lines = (q: string): string[] => text(q).split('\n');
const rows = (q: string): string[] => lines(q).filter(l => l.startsWith('・'));

describe('法律の名前の読み方', () => {
  it('法律の名前は、名前の中のかなも。「申請方法」「療法」「文法」は、法律ではない', () => {
    for (const s of ['民法', '国籍法', '児童扶養手当法', '子ども・子育て支援法', '働き方改革関連法', '空き家対策特別措置法', '公選法']) expect(isLawName(s), s).toBe(true);
    for (const s of ['申請方法', '理学療法', '文法', '法', '法律', '国籍法の改正']) expect(isLawName(s), s).toBe(false);
    expect(LAW_RE.exec('申請方法は？')).toBeNull();
  });

  it('名前と「改正」を分け、名前ではないもの（年金改正法）は、話題にする', () => {
    expect(lawsIn('改正道交法はいつから？').laws).toEqual(['道交法']);
    expect(lawsIn('公選法改正は？').laws).toEqual(['公選法']);
    expect(lawsIn('年金改正法は成立した？')).toMatchObject({ laws: [], topics: ['年金'] });
    expect(lawsIn('改正法は？')).toMatchObject({ laws: [], topics: [] });
  });
});

describe('国会の法案を聞かれた質問の読み方', () => {
  const read = (q: string) => readBills(q, topicRun);
  it('段階・院・出した人・話題', () => {
    expect(read('審議中の法案は？')).toMatchObject({ stage: 'open', house: null, by: null, words: [], loose: false });
    expect(read('参議院で審議中の法案は？')).toMatchObject({ stage: 'open', house: '参議院' });
    expect(read('否決された法案はある？')).toMatchObject({ stage: 'stopped', words: [] });
    expect(read('衆議院で可決された法案は？')).toMatchObject({ stage: 'half', house: '衆議院' });
    expect(read('まだ成立していない法案は？')).toMatchObject({ stage: 'open' });
    expect(read('議員立法は？')).toMatchObject({ by: '議員', stage: null });
    expect(read('内閣が出した法案は？')).toMatchObject({ by: '内閣' });
    // 「参議院議員」の院は、いまある院ではない
    expect(read('参議院議員が提出した法案は？')).toMatchObject({ by: '参議院', house: null });
    expect(read('国籍法の改正は成立した？')).toMatchObject({ laws: ['国籍法'], words: ['国籍法'], sure: true });
    expect(read('「国籍法」の改正は？')).toMatchObject({ laws: ['国籍法'] });
    expect(read('今月出された法案は？')).toMatchObject({ loose: true });
  });

  it('税のことは「税」でさがす。ほかのことばに「税」があれば、足さない', () => {
    expect(read('減税の法案は？')?.words).toEqual(['税']);
    expect(read('消費税の減税の法案は？')?.words).toEqual(['消費税']);
  });

  it('法案のことではない質問は、読まない', () => {
    for (const q of ['法案とは何ですか', '政令の改正は？', '条約は承認された？', '意見募集中の法案は？', '「○○法案」はどうなった？', '予算は成立した？', 'こどもの補助金は？', '法律の作り方は？', '法案が成立したら教えて']) expect(read(q), q).toBeNull();
  });
});

describe('国会の法案を聞かれたときの答え', () => {
  it('段階で聞かれたら、その段階のものを、新しく動いた順に数えて', () => {
    expect(lines('審議中の法案は？')[0]).toBe('いま審議中の法案は8件です（このサイトに載せている27件の中。新しく動いた順）。');
    expect(rows('審議中の法案は？')).toEqual([
      '・海洋鉱物資源開発等の推進：参議院で審議中、12月9日（水）提出',
      '・公職選挙法の改正：衆議院で審議中、12月8日（火）提出',
      expect.stringMatching(/^・国による全ての水俣病の/),
      expect.stringMatching(/：参議院で審議中、12月4日（金）提出$/),
      expect.stringMatching(/：参議院で審議中、12月4日（金）提出$/)
    ]);
    expect(lines('審議中の法案は？').at(-1)).toBe('ほかに3件あります。');
    expect(lines('参議院で審議中の法案は？')[0]).toMatch(/^いま参議院で審議中の法案は7件です/);
    // 何で止まったかも
    expect(lines('否決された法案はある？')[0]).toMatch(/^否決などで止まった法案は3件です/);
    expect(rows('否決された法案はある？')).toEqual([expect.stringMatching(/参議院で議決不要$/), expect.stringMatching(/参議院で否決$/), expect.stringMatching(/参議院で否決$/)]);
    expect(lines('公布された法律は？')[0]).toMatch(/^公布まで記録されている法案は4件です/);
    // 成立した法律の一覧は、ほかの答え（local.ts の ansUpdates）
    expect(ask('成立した法律は？')).toBeNull();
  });

  it('出した人で聞かれたら。だれが出したかを聞かれたら、出した人ごとの数を', () => {
    expect(lines('議員立法は？')[0]).toMatch(/^議員が提出した法案は14件です/);
    expect(lines('内閣が出した法案は？')[0]).toMatch(/^内閣が提出した法案は13件です/);
    expect(lines('参議院議員が提出した法案は？')[0]).toMatch(/^参議院議員が提出した法案は8件です/);
    expect(lines('法案は誰が出した？')[0]).toContain('内閣が提出したものが13件、衆議院議員が6件、参議院議員が8件です。');
    expect(rows('法案は誰が出した？')[0]).toContain('（内閣が提出）：12月14日（月）成立');
    expect(lines('国籍法の改正案を出したのは誰？')[0]).toBe('参議院議員が提出した法案です。どの議員かは、公式のページに書いてあります。');
  });

  it('どんな法案があるかを聞かれたら、段階ごとの数と、審議中のもの。読めない条件は、絞っていないと言う', () => {
    expect(lines('どんな法案が出ている？').slice(0, 2)).toEqual(['このサイトに載せている国会の法案は27件です（成立16件・いま審議中8件・否決などで止まったもの3件）。国会に出た法案の、すべてではありません。', 'いま審議中のもの（新しく動いた順）']);
    expect(lines('今月出された法案は？')[0]).toContain('聞かれた話題や条件では、絞っていません');
  });

  it('法律の名前か話題を言われたら、題に入っているもの。1件なら、いまの段階とこれまでの動き', () => {
    expect(lines('公職選挙法の改正は成立した？')).toEqual([
      '題に「公職選挙法」が入っている法案は2件です（このサイトに載せている27件の中。新しく動いた順）。',
      '・公職選挙法の改正：衆議院で審議中、12月8日（火）提出',
      '・現行の衆議院選挙制度の見直しのための公職選挙法の改正：参議院で審議中、12月1日（火）衆議院で可決'
    ]);
    // 並べた法案がどれも出る一覧だけを、開くボタンに
    expect(ask('公職選挙法の改正は成立した？')?.actions).toEqual([{ label: '政策の動きを、「公職選挙法」で絞って表示', run: { kind: 'updates', type: 'all', theme: 'all', query: '公職選挙法' } }]);
    expect(text('国籍法はどうなった？')).toMatch(/^「国籍法の一部を改正する法律案」は、いま「参議院で審議中」の段階です。/);
    expect(text('スポーツの法案は？')).toMatch(/^「スポーツ競技不正対策の推進に関する法律案」は/);
    // 2つの法律は、どちらかが入っているもの
    expect(lines('児童扶養手当法と国籍法の改正は？')[0]).toMatch(/^題に「児童扶養手当法」か「国籍法」が入っている法案は/);
  });

  it('人がまとめた動きがあれば、その中身で。ほかの法案も、そのあとに', () => {
    const vat = lines('消費税の法案は成立した？');
    expect(vat[0]).toMatch(/^2027年4月から2年間/);
    expect(vat).toContain('・いつから：2027年4月1日から2年間です。');
    expect(vat).toContain('題に「消費税」が入っている法案は、ほかに1件あります。');
    // どんな法案があるかだけを聞かれたら、並べる
    expect(lines('消費税の法案は？')[0]).toBe('題に「消費税」が入っている法案は2件です（このサイトに載せている27件の中。新しく動いた順）。');
  });

  it('ことばそのものが題に無ければ、短くしたか分けたことばで見て、そう言う', () => {
    expect(lines('給与法は成立した？')[0]).toBe('題に「給与法」が入っている法案はないので、「給与」が入っているもので答えます。');
    expect(lines('海洋資源の法案は？')[0]).toBe('題に「海洋資源」が入っている法案はないので、「海洋」と「資源」が入っているもので答えます。');
  });

  it('無ければ、無いと言う（国会に出た法案のすべてではないことも）。分野が分かれば、その分野の法案', () => {
    expect(ask('民法の改正は？')).toMatchObject({ none: true, text: '題に「民法」が入っている法案は、このサイトに載せている27件の中にありません。国会に出た法案の、すべてではありません。' });
    // サイトの中に当たれば、さがすボタンも
    const found = billAnswer('民法の改正は？', ctx, { ...tools(), hits: w => w === '民法' });
    expect(found?.actions?.[0]?.run).toEqual({ kind: 'search', query: '民法' });
    expect(lines('医療の法案は？')[0]).toBe('社会保障に関係する法案は3件です（このサイトに載せている27件の中。新しく動いた順）。');
    expect(lines('審議中の国籍法の改正は否決された？').at(0)).toContain('題に「国籍法」が入っている法案で、否決などで止まったものは、このサイトに載せている27件の中にありません。');
  });

  it('記録に無いこと（賛成と反対の数・施行される日）は、無いと先に言う', () => {
    expect(lines('国籍法の賛成と反対は？')[0]).toBe('賛成と反対の数は、このサイトの法案の記録にはありません。');
    expect(lines('国籍法はいつから施行される？')[0]).toBe('施行される日は、このサイトの法案の記録にはありません。');
    // 人がまとめた動きに「いつから」があれば、それが答える
    expect(text('消費税の減税はいつから施行される？')).not.toContain('記録にはありません');
  });

  it('案件のファイルがまだ届いていないときは、そう言う。「その後どうなった？」は、ウォッチの答えにまかせる', () => {
    const none = { ...data, matters: { generatedAt: '', items: [] } };
    const waiting = { ...ctx, model: makeModel({ ...none, waiting: [DATA_FILES.matters] }) };
    const failed = { ...ctx, model: makeModel({ ...none, missing: [{ path: DATA_FILES.matters, kind: 'failed' as const, reason: LOAD_TEXT.slow }] }) };
    expect(ask('審議中の法案は？', waiting)?.text).toMatch(/^法案と予算の案件は、まだ読み込んでいるところです。/);
    expect(ask('審議中の法案は？', failed)?.actions?.[0]?.run).toMatchObject({ kind: 'retry' });
    for (const q of ['国籍法の改正は、その後どうなった？', '第2次補正予算はどうなった？']) expect(ask(q, waiting), q).toBeNull();
  });
});

describe('予算案のゆくえを聞かれたときの答え', () => {
  it('年度と何次かで、1件に決まれば、その段階。決まらなければ、並べる', () => {
    for (const q of ['予算案は決まった？', '来年度の予算はいつ成立する？', '令和9年度予算は成立した？']) expect(text(q), q).toMatch(/^「令和9年度予算」は、いま/);
    expect(text('第2次補正予算はどうなった？')).toMatch(/^「令和8年度 第2次補正予算」は/);
    expect(text('第1号の補正予算は成立した？')).toMatch(/^「令和8年度 補正予算（第1号）」は/);
    expect(lines('補正予算は決まった？').slice(0, 2)).toEqual(['このサイトに載せている補正予算は2件です（新しく動いた順）。', expect.stringMatching(/^・令和8年度 第2次補正予算：/)]);
  });

  it('額・使いみち・分野の予算・案件の無い年度は、ここでは答えない', () => {
    for (const q of ['予算はいくらで成立した？', '防衛の予算は決まった？', '令和5年度の予算は決まった？', '予算の内訳は決まった？', '補助金の予算は決まった？']) expect(ask(q), q).toBeNull();
  });
});

describe('答えの順番の中で（local.ts）', () => {
  const local = (q: string): string => localAnswer(q, ctx, () => false).text.split('\n')[0]!;
  it('法案の答えが、成立した法律や最近の動きの一覧より先。ことばの意味を聞かれたら、一覧で答えない', () => {
    expect(local('審議中の法案は？')).toMatch(/^いま審議中の法案は8件です/);
    expect(local('国籍法の改正は成立した？')).toMatch(/^「国籍法の一部を改正する法律案」は/);
    for (const q of ['法案とは何ですか', '閣議決定とは？', '公布って何？', '成立と公布の違いは？']) expect(local(q), q).toMatch(/^この質問には、決まった規則では答えられません。/);
  });
});
