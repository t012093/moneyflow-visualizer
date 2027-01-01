import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA_FILES, LOAD_TEXT, type AppData } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { TWIN_MARK } from '../lib/updates.ts';
import { waitCond } from '../lib/prep.ts';
import { wordMissDropAllName, wordMissDropName } from '../lib/standText.ts';
import { hitsOf, readCond, STANDS_MAX, wordGroupFacts, wordMissesOf, wordMissText, wordSets } from '../lib/watch.ts';
import { argText, textArg } from '../state/route.ts';
import { AppStore, type Env } from '../state/store.ts';
import { fakeStorage, jgrant, makeModel, matter, program, update } from '../test/fixtures.ts';
import type { Change, DietSession, Matter, Program } from '../types.ts';
import { applyChatEffects, runViewAction } from './actions.ts';
import { ChatController } from './controller.ts';
import { createLocalProvider, localAnswer } from './local.ts';
import { screenAi, screenLabel, suggestions } from './screen.ts';
import type { ChatContext } from './types.ts';
import { NOT_STORED, PROCESS_ONLY_LINE, watchAnswer } from './watch.ts';

const TODAY = '2026-12-02';
const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
const updates = [
  update({
    id: 'curated:hosei2',
    date: '2026-11-24',
    type: 'budget',
    theme: 'whole',
    sourceId: 'curated',
    enriched: 'curated',
    importance: 95,
    title: '令和8年度の第2次補正予算、首相が編成を指示',
    summary: '首相が財務相に第2次補正予算の編成を指示した。',
    stage: { steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'], index: 0, label: '編成を指示' },
    links: [{ name: '首相官邸', url: 'https://www.kantei.go.jp/' }]
  }),
  update({ id: 'gian:kaku-222-21', date: '2026-11-16', type: 'law', sourceId: 'shugiin', importance: 63, title: '商法及び国際海上物品運送法の一部を改正する法律案', stage: { steps: LAW, index: 2, label: '参議院で審議中' } }),
  update({ id: 'mof:1', date: '2026-11-21', type: 'news', title: '年金の検討会を開催' })
];
const hosei = matter({
  id: 'm:hosei2',
  title: '令和8年度 第2次補正予算',
  cur: 1,
  top: true,
  updateIds: ['curated:hosei2'],
  events: [
    { date: '2026-11-24', at: 0, text: '首相が、財務相に編成を指示', updateId: 'curated:hosei2' },
    { date: '2026-11-28', at: 1, text: '政府案を閣議決定' }
  ],
  open: [
    { q: '規模（総額）', s: '規模', at: 1, basis: 'said', quote: '規模はまだ公表されていない', due: '政府案の閣議決定のとき', by: 'curated' },
    { q: '財源（国債を追加で発行するか）', s: '財源', at: 1, basis: 'silent', by: 'curated' }
  ],
  next: { at: 2, when: '日程は未公表', s: '日程未定', what: '国会に提出' },
  links: [{ name: '首相官邸', url: 'https://www.kantei.go.jp/' }]
});
const grants = [
  jgrant({ id: 'j1', title: '中小企業の省エネルギー設備導入支援（省エネ補助金）', start: '2026-11-20', end: '2026-12-10' }),
  jgrant({ id: 'j2', title: '受付が近く終わる補助金', start: '2026-11-01', end: '2026-12-05' })
];

function setup(matters = [hosei], more: typeof updates = [], sessions?: DietSession[]) {
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') };
  const model = makeModel({
    updates: { generatedAt: '2026-12-01T21:00:00.000Z', items: [...updates, ...more] },
    jgrants: { generatedAt: '2026-12-01T22:00:00.000Z', items: grants },
    matters: { generatedAt: '', items: matters, ...(sessions && { sessions }) }
  });
  const store = new AppStore(model, env);
  const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY });
  /** 答えを返し、書きかえ（ウォッチに足すなど）と画面の移動も行う */
  const ask = (q: string) => {
    const a = localAnswer(q, ctx());
    if (a.effects) applyChatEffects(store, a.effects);
    if (a.action) runViewAction(store, a.action.run);
    return a;
  };
  return { store, model, ctx, ask };
}

describe('AIに聞く：ウォッチの聞き方', () => {
  it('「〜は、その後どうなった？」：段階、これまでの動き、まだ決まっていないこと、次の節目', () => {
    const { ask, store } = setup();
    const a = ask('「令和8年度 第2次補正予算」は、その後どうなった？');
    expect(a.text).toContain('「令和8年度 第2次補正予算」は、いま「政府案を決定」の段階です。');
    expect(a.text).toContain('・11月28日（土） 政府案を閣議決定');
    expect(a.text).toContain('・規模（総額）：発表で「未定」とされている（目安：政府案の閣議決定のとき）');
    expect(a.text).toContain('・財源（国債を追加で発行するか）：発表には書かれていない');
    expect(a.text).toContain('次の節目：国会に提出');
    expect(a.text).toContain('この案件は、まだウォッチしていません。');
    expect(a.effects).toBeUndefined();
    // ウォッチしていなければ、もとの動きを開く
    expect(a.action?.run).toEqual({ kind: 'update', id: 'curated:hosei2' });
    expect(store.getState().view).toBe('updates');
    expect(a.source).toBe('出典：首相官邸');
  });

  it('人が書いた「変わること」のある法案は、段階のすぐあとに、その短い行も（書いた順に、3つまで）。変わる日が決まっていれば、いつからかも', () => {
    /** 法案1本と、中身を書いた動き。「何が変わる」の見出しと、そのあとの行 */
    const say = (cur: number, start: Change['start'], more: { stop?: string; extra?: Change[] } = {}): string[] => {
      const title = '港の使い方の見直しに関する法律案';
      const m = matter({ id: 'gian:shu-222-30', title, type: 'law', origin: 'bill', steps: LAW, cur, updateIds: ['gian:shu-222-30'], events: [{ date: '2026-11-11', at: 0, text: '提出' }], ...(more.stop ? { stop: more.stop } : {}) });
      const change: Change = { name: '港の使用料', from: '1万円', to: '8,000円', start, checked: TODAY };
      const u = update({ id: m.id, title: '港の使用料を下げる法律案', type: 'law', stage: { steps: LAW, index: cur, label: more.stop ?? LAW[cur]! }, changes: [change, ...(more.extra ?? [])], qa: { what: '港の使用料を下げます。', who: '船を使う人です。', when: '公布の日からです。' } });
      const lines = setup([m], [u]).ask(`「${title}」は、その後どうなった？`).text.split('\n');
      const at = lines.findIndex(l => /^(?:何が変わる|案の中身)$/.test(l));
      const end = lines.findIndex((l, i) => i > at && !/^(?:・|ほかに\d+件)/.test(l));
      return at < 0 ? [] : lines.slice(at, end < 0 ? undefined : end);
    };
    expect(say(0, { none: '未定' })).toEqual(['何が変わる', '・港の使用料：1万円から8,000円に']);
    expect(say(LAW.indexOf('公布'), { on: '2027-04-01' })).toEqual(['何が変わる', '・港の使用料：1万円から8,000円に（2027年4月1日（木）から）']);
    // 成立しなかったものは、「案の中身」。いつからかは言わない
    expect(say(0, { on: '2027-04-01' }, { stop: '未了' })).toEqual(['案の中身', '・港の使用料：1万円から8,000円に']);
    // 変わることがいくつもあれば、書いた順（広く関わるものが先）。始まる日の早い順には、並べかえない
    const extra = (name: string, start: Change['start']): Change => ({ name, to: 'インターネットでできる', start, checked: TODAY });
    const fee = '・港の使用料：1万円から8,000円に';
    expect(say(0, { none: '未定' }, { extra: [extra('港の届け出', { none: '未定' })] })).toEqual(['何が変わる', fee, '・港の届け出：インターネットでできる']);
    const passed = say(LAW.indexOf('公布'), { none: '未定' }, { extra: [extra('港の届け出', { on: '2027-07-01' }), extra('港の地図', { on: '2027-04-01' }), extra('港の予約', { on: '2028-04-01' })] });
    expect(passed.slice(0, 4).map(l => /^・(.+?)：/.exec(l)?.[1] ?? l)).toEqual(['何が変わる', '港の使用料', '港の届け出', '港の地図']);
    expect(passed.slice(4)).toEqual(['ほかに1件あります。']);
  });

  it('成立して公布を待つ法律：次の段階の時期は、かっこの中の1つの句（公布の日は未記録と、閣議で公布を決めた日）。かっこの中に文を入れない', () => {
    // 閣法 第222回国会 11 の形（2026-12-17 の保存データ）：12月2日に成立、12月4日の閣議で公布を決定
    const law = matter({
      id: 'gian:kaku-222-11',
      title: '指定水路の利用の合理化に関する法律',
      type: 'law',
      origin: 'bill',
      steps: LAW,
      cur: 3,
      events: [
        { date: '2026-12-02', at: 3, text: '参議院で可決し、成立' },
        { date: '2026-12-04', at: 3, text: '閣議で公布を決定' }
      ],
      updateIds: [],
      updatedAt: '2026-12-04'
    });
    const text = setup([hosei, law]).ask('「指定水路の利用の合理化に関する法律」は、その後どうなった？').text;
    expect(text).toContain('次の段階：公布（日付は未記録・12月4日（金）に閣議で公布を決定）');
    const line = text.split('\n').find(l => l.startsWith('次の段階：'))!;
    expect(line.slice(line.indexOf('（'))).not.toMatch(/。/);
  });

  it('名前の一部でも、似ている案件をさがす。「この件」は、政策の動きで開いている項目のこと', () => {
    const { ask, store } = setup();
    expect(ask('商法の改正案は、その後どうなった？').text).toContain('いま「参議院で審議中」の段階です。');
    store.openUpdate('curated:hosei2');
    const a = ask('この件は、その後どうなった？');
    expect(a.text).toContain('「令和8年度 第2次補正予算」は、いま');
    // 動きのIDから、その動きが属する案件を引く
    store.openUpdate('mof:1');
    // 段階の情報の無い発表は、段階を言わず、発表であることと、その日を言う（ウォッチの行と同じ文）
    const one = ask('この件は、その後どうなった？').text;
    expect(one).toContain('「年金の検討会を開催」は、11月21日（土）の発表です。段階の情報はありません。');
    expect(one).not.toMatch(/いま「|次の段階|最後の段階/);
  });

  it('審議が止まった法案（否決して「本院議了」）は、記録だけを言い、次の段階も、この先のことも言わない', () => {
    const rejected = matter({
      id: 'gian:shu-222-1',
      title: '消費税の税率を引き下げる法律案',
      type: 'tax',
      origin: 'bill',
      steps: ['国会審議', '成立', '施行'],
      cur: 0,
      stop: '本院議了',
      events: [
        { date: '2026-10-09', at: 0, text: '提出' },
        { date: '2026-11-06', at: 0, text: '衆議院で否決' }
      ],
      updatedAt: '2026-11-06'
    });
    const { ask } = setup([hosei, rejected]);
    const a = ask('「消費税の税率を引き下げる法律案」は、その後どうなった？').text;
    expect(a).toContain('「消費税の税率を引き下げる法律案」は、11月6日（金）に衆議院で否決されました。いまの状況は「成立せず」です。');
    expect(a).toContain('・11月6日（金） 衆議院で否決');
    expect(a).not.toMatch(/次の段階|次の節目|この先|見込み|いま「/);
    // 未定の点が1つも無ければ、未定の点のことも言わない（ウォッチの行と同じく、これから決まることとしては読ませない）
    expect(a).not.toMatch(/未定/);
    // 印の無い前の matters.json でも、同じく次の段階を言わない
    const old = { ...rejected };
    delete old.stop;
    const b = setup([hosei, old]).ask('「消費税の税率を引き下げる法律案」は、その後どうなった？').text;
    expect(b).toContain('は、11月6日（金）に衆議院で否決されました。いまの状況は「否決」です。');
    expect(b).not.toMatch(/次の段階|この先|見込み/);
    // 撤回は、先へ進まないことを、記録として1回だけ
    const withdrawn = matter({ ...rejected, id: 'gian:shu-221-28', title: '撤回した法律案', stop: '撤回', events: [{ date: '2026-10-09', at: 0, text: '提出' }] });
    const c = setup([hosei, withdrawn]).ask('「撤回した法律案」は、その後どうなった？').text;
    expect(c.split('この先の段階には進みません').length).toBe(2);
    expect(c).not.toContain('見込み');
    expect(c).not.toContain('次の段階');
    for (const x of [b, c]) expect(x).not.toMatch(/未定/);
    // 人が書いた未定の点があれば、止まった案件でも、そのまま言う
    const noted = matter({ ...rejected, open: [{ q: '財源', s: '財源', at: 1, basis: 'silent', by: 'curated' }] });
    expect(setup([hosei, noted]).ask('「消費税の税率を引き下げる法律案」は、その後どうなった？').text).toContain('まだ決まっていないこと');
  });

  describe('名前が似ているだけの、審議が止まった法案', () => {
    // 2026-12-17 のデータの形：飲食料品の税率を下げる法律が成立し、似た題の参法は、議決不要・否決で止まった
    const LAW_T = '租税及び社会保険料による負担の軽減のための飲食料品に係る消費税率の臨時的な引下げ及び就業者負担軽減支援金の支給に関する法律';
    const DEAD_T = '消費税の税率を当分の間の措置として引き下げる等のために講ずべき措置に関する法律案';
    const ALONE_T = '生活負担軽減給付等の実施等のために講ずべき措置に関する法律案';
    const bill = (id: string, title: string, over: Partial<Matter>) =>
      matter({ id, title, type: 'tax', origin: 'bill', steps: LAW, cur: 2, updatedAt: '2026-11-30', events: [{ date: '2026-11-30', at: 2, text: '参議院で議決不要' }], ...over });
    const enacted = bill('gian:kaku-222-1', LAW_T, { cur: 3, summary: '内閣提出の法案です。', events: [{ date: '2026-11-30', at: 3, text: '参議院で可決し、成立' }] });
    const dead = bill('gian:san-222-2', DEAD_T, { stop: '議決不要', summary: '参議院議員提出の法案です。' });
    const alone = bill('gian:san-222-8', ALONE_T, { stop: '参議院議了', summary: '参議院議員提出の法案です。', events: [{ date: '2026-11-30', at: 2, text: '参議院で否決' }] });
    const all = [hosei, dead, alone, enacted];
    const LIKE = (t: string, state: string) => `似た名前の案件に、「${t}」（${state}）があります。`;

    it('「消費税の法案は、その後どうなった？」：成立した法律で答え、止まった法案は、似た名前の案件として添える', () => {
      for (const q of ['消費税の法案は、その後どうなった？', '消費税の引き下げの法案はどうなった？', '消費税の減税は、その後どうなった？']) {
        const a = setup(all).ask(q).text.split('\n');
        expect(a[0], q).toBe(`「${LAW_T}」は、いま「成立」の段階です。`);
        expect(a[1], q).toBe(LIKE(DEAD_T, '参議院で採決せず'));
      }
      // ほかに似た名前の案件が無ければ、止まった法案で答える
      const b = setup([hosei, dead]).ask('消費税の法案は、その後どうなった？').text;
      expect(b.split('\n')[0]).toBe(`「${DEAD_T}」は、11月30日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です。`);
      expect(b).not.toContain('似た名前');
    });

    it('題を引いた・題のほとんどを言った・開いている・ウォッチ中なら、止まった法案で答え、似た名前の法律を添える', () => {
      const first = `「${DEAD_T}」は、11月30日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です。`;
      for (const q of [`「${DEAD_T}」は、その後どうなった？`, `${DEAD_T}は、その後どうなった？`, `${DEAD_T.replace('法律案', '法案')}は、その後どうなった？`, '消費税の税率を当分の間の措置として引き下げる等のために講ずべき措置の法案は、その後どうなった？']) {
        const a = setup(all).ask(q).text.split('\n');
        expect(a.slice(0, 2), q).toEqual([first, LIKE(LAW_T, '成立')]);
      }
      const open = setup(all);
      open.store.showMatter(dead.id);
      expect(open.ask('消費税の法案は、その後どうなった？').text.split('\n').slice(0, 2)).toEqual([first, LIKE(LAW_T, '成立')]);
      const kept = setup(all);
      kept.store.watchMatter(dead.id);
      expect(kept.ask('消費税の法案は、その後どうなった？').text.split('\n').slice(0, 2)).toEqual([first, LIKE(LAW_T, '成立')]);
    });

    it('止まった法案も、成立した法律も、ウォッチしていれば、成立した法律で答える。「否決された」と言えば、止まった法案だけから', () => {
      const { ask, store } = setup(all);
      store.watchMatter(dead.id);
      store.watchMatter(enacted.id);
      for (const q of ['消費税の法案は、その後どうなった？', '消費税の減税はどうなった？', '参院の消費税の法案はどうなった？']) {
        expect(ask(q).text.split('\n').slice(0, 2), q).toEqual([`「${LAW_T}」は、いま「成立」の段階です。`, LIKE(DEAD_T, '参議院で採決せず')]);
      }
      expect(ask('消費税の法案をウォッチして').text.split('\n')[0]).toBe(`「${LAW_T}」は、すでにウォッチしています。`);
      const b = ask('否決された消費税の法案はどうなった？').text.split('\n');
      expect(b.slice(0, 2)).toEqual([`「${DEAD_T}」は、11月30日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です。`, LIKE(LAW_T, '成立')]);
    });

    it('ウォッチの頼み：似た名前だけでは、止まった法案を足さない。成立した法律を足すか、待ち受けにして、似た名前の案件として言う', () => {
      for (const q of ['消費税の法案をウォッチして', '消費税の減税が決まったら教えて', 'ウォッチに、消費税の引き下げの法案を足して']) {
        const { ask, store } = setup(all);
        const a = ask(q).text;
        expect(store.getState().watch.matters.map(m => m.id), q).toEqual([enacted.id]);
        expect(a, q).toContain(LIKE(DEAD_T, '参議院で採決せず'));
      }
      const { ask, store } = setup(all);
      const b = ask('生活負担軽減給付をウォッチして').text;
      expect(store.getState().watch.matters).toEqual([]);
      expect(b).toMatch(/^待ち受けに足しました：「生活負担軽減給付」/);
      expect(b).toContain(LIKE(ALONE_T, '参議院で否決'));
      // 題を引けば足す。段階が進むとは言わない
      const c = ask(`「${ALONE_T}」をウォッチして`).text;
      expect(store.getState().watch.matters.map(m => m.id)).toEqual([alone.id]);
      expect(c).toContain('\n新しい出来事があったときに、ウォッチとホームに出します。');
      expect(c).not.toContain('段階が進んだとき');
    });
  });

  it('「医療の法案をウォッチして」：法案と言われたら、似た名前からえらぶのは法案だけ。省令の意見募集や会議は足さず、待ち受けにする', () => {
    const comment = update({
      id: 'pubcomment:495260301',
      date: '2026-11-28',
      type: 'system',
      sourceId: 'egov',
      ministry: '厚生労働省',
      title: '高齢者の医療の確保に関する法律による保険者の前期高齢者交付金等の額の算定等に関する省令の一部を改正する省令案に関する意見募集について',
      stage: { steps: ['意見募集', '決定'], index: 0, label: '意見募集中' }
    });
    const { ask, store } = setup([hosei], [comment]);
    for (const q of ['医療の法案をウォッチして', '医療の法律案が成立したら教えて']) {
      const a = ask(q).text;
      expect(a, q).toMatch(/医療の法律?案」\n・種類：法律\n・ことば：医療/);
    }
    expect(store.getState().watch.matters).toEqual([]);
    expect(store.getState().watch.conds[0]).toMatchObject({ kind: ['法律'], words: ['医療'] });
    // 法案の名前なら、これまでどおり。法案と言わなければ、動きもえらぶ
    ask('国際海上物品運送法の法案をウォッチして');
    ask('高齢者の医療をウォッチして');
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['gian:kaku-222-21', comment.id]);
    // 「その後どうなった？」も同じ
    expect(ask('医療の確保の法案は、その後どうなった？').text).not.toContain('省令');
  });

  describe('前の国会までにできた法律：公布のあとの動きは、記録に入らないので、これから出るものを待つ頼みでは、えらばない', () => {
    const sessions: DietSession[] = [
      { no: 222, kind: '臨時会', from: '2026-10-05', to: '2026-12-23' },
      { no: 221, kind: '特別会', from: '2026-02-18', to: '2026-07-25' }
    ];
    const law = (id: string, title: string, easy: string, name: string, aka: string[]): { m: Matter; u: (typeof updates)[number] } => ({
      m: matter({ id: `gian:${id}`, title, type: 'law', origin: 'bill', steps: LAW, cur: LAW.indexOf('公布'), updateIds: [`curated:${id}`], events: [{ date: '2026-03-06', at: 2, text: '国会に提出' }, { date: '2026-07-10', at: 3, text: '参議院で可決し、成立' }, { date: '2026-07-17', at: 4, text: '公布（法律第56号）' }], updatedAt: '2026-07-17' }),
      u: update({ id: `curated:${id}`, sourceId: 'curated', title: easy, type: 'law', date: '2026-07-17', stage: { steps: LAW, index: LAW.indexOf('公布'), label: '公布' }, changes: [{ name, aka, to: '新しくする', start: { on: '2027-04-01' }, checked: TODAY }] })
    });
    const MADE = [
      law('kaku-221-30', '刑事訴訟法の一部を改正する法律', '裁判のやり直し（再審）の決まりを見直す法律が公布', '再審を求める手続きの証拠', ['再審の法律']),
      law('kaku-221-31', '種苗法の一部を改正する法律', '新しい品種をつくった人の権利を、長く守る法律が公布', '新しい品種の権利の期間', ['育成者の権利']),
      law('kaku-221-32', '経済施策を一体的に講ずることによる安全保障の確保の推進に関する法律等の一部を改正する法律', '医療の設備の審査などで、経済の安全を守る法律が公布', '病院などの、大事な設備の審査', ['医療の設備の審査'])
    ];
    const open = (on: DietSession[] | undefined = sessions) => setup([hosei, ...MADE.map(x => x.m)], MADE.map(x => x.u), on);

    it('変わることの名前か呼び方で言われたら、待ち受けにして、もう公布されていることと、いつからかを添える。開くボタンも', () => {
      const { ask, store } = open();
      const a = ask('再審の法律をウォッチして');
      expect(store.getState().watch.matters).toEqual([]);
      expect(a.text).toMatch(/^待ち受けに足しました：「再審の法律」\n/);
      expect(a.text).toContain('\n「再審を求める手続きの証拠」のことは、もう公布された法律「刑事訴訟法の一部を改正する法律」に入っています（2027年4月1日（木）から）。');
      expect([a.action, ...(a.actions ?? [])].map(x => x?.run.kind)).toContain('update');
    });
    it('題のはじめの法律の名前（「種苗法の改正」）なら、どの案件か分からないと言って、似た名前の案件として。題をそのまま言われたら、足す', () => {
      const { ask, store } = open();
      const a = ask('種苗法の改正をウォッチして');
      expect(a.text).toMatch(/^どの案件のことか、分かりませんでした。.*\n似た名前の案件に、「種苗法の一部を改正する法律」（公布）があります。$/);
      expect(a.action?.run.kind).toBe('update');
      expect(store.getState().watch.matters).toEqual([]);
      expect(ask('「種苗法の一部を改正する法律」をウォッチして').text).toMatch(/^ウォッチに足しました：「種苗法の一部を改正する法律」\n/);
      expect(store.getState().watch.matters.map(x => x.id)).toEqual(['gian:kaku-221-31']);
    });
    it('開いていれば、足す。会期の記録が無ければ、どの国会のものか分からないので、これまでどおり、えらぶ', () => {
      const { ask, store } = open();
      store.openUpdate('curated:kaku-221-31');
      ask('これをウォッチして');
      expect(store.getState().watch.matters.map(x => x.id)).toEqual(['gian:kaku-221-31']);
      const old = open([]);
      old.ask('種苗法の改正をウォッチして');
      expect(old.store.getState().watch.matters.map(x => x.id)).toEqual(['gian:kaku-221-31']);
    });
    it('「その後どうなった？」：言ったことばが、題か、人が書いた題にあるものだけ。字が似ているだけの法律では、答えない', () => {
      const { ask } = open();
      expect(ask('種苗法は、その後どうなった？').text).toMatch(/^「種苗法の一部を改正する法律」は、いま「公布」の段階です。\n何が変わる\n・新しい品種の権利の期間：/);
      expect(ask('経済の法案は、その後どうなった？').text).not.toContain('刑事訴訟法');
      expect(ask('介護の法案は、その後どうなった？').text).not.toMatch(/一体的に講ずる|刑事訴訟法|種苗法/);
    });
  });

  it('法律の名前だけ（「国籍法」「商法改正」）でも、題がその法律から始まる案件。2つ言ったら、どちらも足さずに並べる', () => {
    const bill = (id: string, title: string) => matter({ id, title, origin: 'bill', type: 'law', steps: LAW, cur: 2, summary: '参議院議員提出の法案です。', events: [{ date: '2026-11-20', at: 2, text: '提出' }] });
    const ms = [hosei, bill('gian:san-222-12', '国籍法の一部を改正する法律案'), bill('gian:shu-222-5', '公職選挙法の一部を改正する法律案'), bill('gian:san-222-10', '特別児童扶養手当等の支給に関する法律の一部を改正する法律案'), bill('gian:san-222-11', '児童扶養手当法の一部を改正する等の法律案')];
    const { ask, store } = setup(ms);
    expect(ask('国籍法はその後どうなった？').text).toContain('「国籍法の一部を改正する法律案」は、いま「国会審議」の段階です。');
    const two = ask('国籍法と公職選挙法をウォッチして');
    expect(two.effects).toBeUndefined();
    expect(two.text.split('\n')).toEqual([
      '名前に当たる案件が、2件あります。ウォッチには1件ずつ足せます（まだ、どれも足していません）。',
      '・「国籍法の一部を改正する法律案」（国会審議）',
      '・「公職選挙法の一部を改正する法律案」（国会審議）',
      '案件の名前を1つだけ入れて、もう一度聞いてください。'
    ]);
    ask('商法改正をウォッチして');
    // 名前の前の、いまある院のことばは、名前ではない（請願の処理などの、院の名前が題にある発表に当てない）
    const other = setup(ms, [update({ id: 'kakugi:1', date: '2026-11-30', type: 'system', title: '第221回国会の衆議院及び参議院において採択された請願の処理について' })]);
    other.ask('参議院で審議中の国籍法の改正案をウォッチして');
    expect(other.store.getState().watch.matters.map(m => m.id)).toEqual(['gian:san-222-12']);
    // 「可決されたら」「通ったら」「決定されたら」も、「決まったら」と同じ頼み
    for (const q of ['国籍法が可決されたら教えて', '国籍法の改正案が通ったら教えて', '国籍法の改正案が参議院を通過したら知らせて', '国籍法の改正が決定されたら教えて']) {
      const one = setup(ms);
      expect(one.ask(q).text, q).toMatch(/^ウォッチに足しました：「国籍法の一部を改正する法律案」/);
      expect(one.store.getState().watch.matters.map(m => m.id), q).toEqual(['gian:san-222-12']);
    }
    // 同じだけ似ていれば、名前のはじめの語から始まる題のほう（「特別児童扶養手当」ではない）。「法安」は「法案」の打ちまちがい
    ask('児童扶養手当の法安をウォッチして');
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['gian:kaku-222-21', 'gian:san-222-11']);
    expect(store.getState().watch.conds).toEqual([]);
  });

  it('「来年度予算」は、次の年度の予算の案件。年度が同じだけの頼み（「令和9年度の税制改正」）に、予算の案件を足さない', () => {
    const next = matter({ ...hosei, id: 'm:r9-budget', title: '令和9年度予算', open: [{ q: '支援金', s: '支援金', at: 2, basis: 'silent', by: 'curated' }] });
    const { ask, store } = setup([hosei, next]);
    expect(ask('来年度の予算案をウォッチして').text).toContain('ウォッチに足しました：「令和9年度予算」');
    store.unwatchMatter('m:r9-budget');
    for (const q of ['令和9年度の税制改正が決まったら教えて', '就学支援金の所得制限が決まったら教えて', '小規模事業者をウォッチして']) {
      ask(q);
      expect(store.getState().watch.matters, q).toEqual([]);
    }
  });

  it('何も開いていないときの「この法案をウォッチして」：どの案件か分からないと言う。「こ」ということばの待ち受けにしない', () => {
    const { ask, store } = setup();
    for (const q of ['この法案をウォッチして', 'ウォッチにこの法案を入れて。', 'いま開いている法案をウォッチに入れてください。', 'この補助金をウォッチしたい']) {
      expect(ask(q).text, q).toMatch(/^どの案件のことか、分かりませんでした。/);
    }
    expect(store.getState().watch.conds).toEqual([]);
  });

  describe('「この」のあとに名前も言ったとき', () => {
    const bill = (id: string, title: string) => matter({ id, title, origin: 'bill', type: 'law', steps: ['提出', '衆院', '参院', '成立', '公布', '施行'], cur: 2, events: [{ date: '2026-11-20', at: 2, text: '提出' }] });
    const nation = bill('gian:san-222-12', '国籍法の一部を改正する法律案');
    const single = bill('gian:san-222-11', '児童扶養手当法の一部を改正する等の法律案');
    const special = bill('gian:kaku-222-21', '特別児童扶養手当等の支給に関する法律の一部を改正する法律案');
    const all = [special, single, nation, hosei];

    it('その名前の案件。開いているのが別の案件でも、「この」だけを見て、ちがう法案を足さない', () => {
      for (const at of [null, nation.id, hosei.id]) {
        const { ask, store } = setup(all);
        if (at) store.showMatter(at);
        ask('この児童扶養手当の法案をウォッチに入れて');
        expect(store.getState().watch.matters.map(m => m.id), String(at)).toEqual([single.id]);
      }
      const { ask, store } = setup(all);
      store.showMatter(single.id);
      ask('その国籍法の改正案をウォッチして');
      ask('この補正予算をウォッチして');
      expect(store.getState().watch.matters.map(m => m.id)).toEqual([nation.id, hosei.id]);
      expect(ask('この児童扶養手当の法案は、その後どうなった？').text).toMatch(/^「児童扶養手当法の一部を改正する等の法律案」/);
    });

    it('その名前の案件が無ければ、名前だけのことばで待ち受ける。「この児童手当」という、どこにもないことばにしない', () => {
      for (const at of [null, nation.id]) {
        const { ask, store } = setup(all);
        if (at) store.showMatter(at);
        const a = ask('この児童手当の法案をウォッチに入れて').text;
        expect(a.split('\n')[0], String(at)).toBe('待ち受けに足しました：「児童手当の法案」');
        expect(store.getState().watch.conds.map(c => c.words), String(at)).toEqual([['児童手当']]);
        expect(store.getState().watch.matters, String(at)).toEqual([]);
      }
    });

    it('名前ではないことば（「この新しい法案」「この審議中の法案」「この件」「この国会の法案」）は、開いている案件', () => {
      for (const q of ['この件の動きがあったら通知して', 'この段階が進んだら教えて', 'この手続きが進んだら教えて', 'この状況が変わったら教えて', 'この先の動きがあったら教えて', 'この件の続きが出たら教えて', 'このニュースの続きが出たら教えて', 'この採決の結果が出たら教えて', 'この結果が出たら教えて', 'この新しい法案をウォッチして', 'この審議中の法案をウォッチして', 'この件をウォッチして', 'この国会の法案をウォッチして', 'この法律の改正をウォッチして', 'この地域の法案をウォッチして', 'この案件の動きをウォッチして', 'このニュースをウォッチして', 'この国籍法の改正案をウォッチして']) {
        const { ask, store } = setup(all);
        store.showMatter(nation.id);
        ask(q);
        expect(store.getState().watch.matters.map(m => m.id), q).toEqual([nation.id]);
      }
    });
  });

  it('いま見ているもののことを、どう言っても、開いている案件。何も開いていなければ、どの案件か分からないと言う。「もう片方」は、どれのことか決めない', () => {
    const SHOWN = ['いま見てる法案をウォッチして', 'いま開いているものをウォッチして', 'いま見ているページをウォッチして', '表示中の法案をウォッチして', 'こっちもウォッチして', 'こちらもウォッチしてください', '次はこれをウォッチして', 'それをお願い、ウォッチして', 'それと同じ法案をウォッチして'];
    for (const q of SHOWN) {
      const { ask, store } = setup();
      expect(ask(q).text, q).toMatch(/^どの案件のことか、分かりませんでした。/);
      expect([store.getState().watch.matters, store.getState().watch.conds], q).toEqual([[], []]);
      store.openUpdate('curated:hosei2');
      ask(q);
      expect(store.getState().watch.matters.map(m => m.id), q).toEqual([hosei.id]);
    }
    for (const q of ['もう片方もウォッチして', 'もう一方の法案をウォッチして', 'もう1つのほうをウォッチして']) {
      const { ask, store } = setup();
      store.openUpdate('curated:hosei2');
      expect(ask(q).text, q).toMatch(/^どの案件のことか、分かりませんでした。/);
      expect([store.getState().watch.matters, store.getState().watch.conds], q).toEqual([[], []]);
    }
  });

  describe('名前のまわりのことばを、名前と読まない', () => {
    const bill = (id: string, title: string, by = '参議院議員提出の法案') => matter({ id, title, origin: 'bill', type: 'law', steps: LAW, cur: 2, summary: `${by}です。`, events: [{ date: '2026-11-20', at: 2, text: '提出' }] });
    const nation = bill('gian:san-222-12', '国籍法の一部を改正する法律案');
    const tax = bill('gian:shu-222-1', '消費税の税率を引き下げる法律案', '衆議院議員提出の法案');
    // 出し手やいつのことばの字（「内閣」「国会」「12月4日」）が題にある、関係の無い発表
    const near = [
      update({ id: 'kakugi:1', date: '2026-11-30', type: 'system', title: '第221回国会の衆議院及び参議院において採択された請願の処理について' }),
      update({ id: 'pubcomment:1', date: '2026-11-29', type: 'system', title: '児童手当システムに関して内閣総理大臣が定める機能要件の標準の一部を改正する告示（案）に関する御意見の募集について' }),
      update({ id: 'mof:2', date: '2026-11-28', type: 'news', title: '12月4日に開く検討会のお知らせ' }),
      update({ id: 'mlit:1', date: '2026-11-27', type: 'system', title: '下水道法等の一部を改正する法律の施行期日を定める政令', ministry: '国土交通省', stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '政令を決定' } })
    ];
    const watched = (q: string): string[] => {
      const { ask, store } = setup([hosei, nation, tax], near);
      ask(q);
      return store.getState().watch.matters.map(m => m.id);
    };

    it('名前の前の、つなぎのことばと、いつ・どこで知ったか', () => {
      for (const w of ['えっと、', 'あの、', 'すみません、', 'それから、', 'あと', '次は', '今度は、', 'ニュースで見た、', 'さっき見た', 'この前の', '先月', '今の国会に', '第222回国会に', '12月4日に', '令和8年12月に']) {
        expect(watched(`${w}国籍法の改正案をウォッチして`), w).toEqual([nation.id]);
      }
      const { ask } = setup([hosei, nation, tax], near);
      expect(ask('ニュースで見た国籍法の改正案は、その後どうなった？').text).toContain('「国籍法の一部を改正する法律案」は、いま「国会審議」の段階です。');
    });

    it('頼みの前の、別の案件のこと（もうウォッチしている・否決された・それではなく・それとは別に）', () => {
      for (const w of [
        '第2次補正予算はもうウォッチしているので、',
        '第2次補正予算はウォッチしましたが、',
        '第2次補正予算はもう見ました。',
        '第2次補正予算ではなく、',
        '第2次補正予算じゃなくて、',
        '第2次補正予算とは別に、',
        '第2次補正予算のほかに、',
        '第2次補正予算に加えて、',
        '第2次補正予算はやめて、',
        '第2次補正予算は不要、',
        '第2次補正予算はいらない、',
        '第2次補正予算より、',
        '第2次補正予算をウォッチしてるけど、',
        '消費税の引き下げ法案は否決されたので、',
        '消費税の引き下げ法案はもういいので、'
      ]) {
        expect(watched(`${w}国籍法の改正案をウォッチして`), w).toEqual([nation.id]);
        expect(watched(`${w}国籍法の改正案もウォッチして`), w).toEqual([nation.id]);
      }
      // はじめに言ったものの、次の回・その後の頼みなら、はじめに言ったもの
      const { ask, store } = setup([hosei, nation, tax], near);
      expect(ask('消費税の引き下げ法案は否決されたけど、また出たら教えて').text.split('\n')[0]).toBe('待ち受けに足しました：「消費税の引き下げ法案」');
      expect(ask('省エネの補助金は締め切られたけど、次の公募が始まったら教えて').text.split('\n')[0]).toBe('待ち受けに足しました：「省エネの補助金」');
      expect(store.getState().watch.matters).toEqual([]);
      expect(watched('国籍法の改正案はまだ成立していないので、成立したら教えて')).toEqual([nation.id]);
      expect(watched('国籍法の改正案が気になるので、ウォッチして')).toEqual([nation.id]);
    });

    it('名前の前の出し手：その出し手の法案が無ければ、出し手のことばを除いた名前でさがす。似ているだけの、ちがう出し手の法案は足さない', () => {
      for (const w of ['内閣が出した', '政府が決めた', '衆議院議員が提出した', '内閣が閣議決定した']) expect(watched(`${w}国籍法の改正案をウォッチして`), w).toEqual([nation.id]);
      for (const w of ['内閣が決めた', '政府が出した', '国土交通省が決めた', '国交省が発表した', '国土交通省の']) expect(watched(`${w}下水道法の施行期日の政令をウォッチして`), w).toEqual(['mlit:1']);
      for (const q of ['参議院議員が出した消費税ゼロの法案をウォッチして', '内閣が決めたことをウォッチして', '政府が出した法案が成立したら教えて', '内閣が出した法律の施行日が決まったら教えて']) expect(watched(q), q).toEqual([]);
    });

    it('略した出し手と院（「参院議員が出した」「衆法の」「閣法の」「衆院を通過した」）も、名前とは読まない', () => {
      for (const w of ['参院議員が出した', '参法の', '参院議員提出の', '参院で審議中の', '参議院に送られた', '衆院を通過した', '衆議院を通った', '国会に提出された', '閣法の']) {
        expect(watched(`${w}国籍法の改正案をウォッチして`), w).toEqual([nation.id]);
      }
      for (const w of ['衆法の', '衆院議員が出した', '衆院で審議中の']) expect(watched(`${w}消費税の引き下げ法案をウォッチして`), w).toEqual([tax.id]);
      // かぎかっこの題の中は、そのまま読む
      const { ask } = setup([hosei, nation, tax], near);
      expect(ask('「参院議員提出の法案」をウォッチして').text.split('\n')[0]).toBe('待ち受けに足しました：「「参院議員提出の法案」」');
    });

    it('同じだけ似ている案件が2つ以上あれば、はじめの1つに決めず、並べて聞き直す。開いているもの・もうウォッチしているものがあれば、それ', () => {
      const other = update({ id: 'mlit:2', date: '2026-11-27', type: 'system', title: '下水道法等の一部を改正する法律の施行に伴う関係政令の整備等に関する政令', ministry: '国土交通省', stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '政令を決定' } });
      const { ask, store } = setup([hosei, nation, tax], [...near, other]);
      const a = ask('下水道法の政令をウォッチして');
      expect(a.text.split('\n')).toEqual([
        '「下水道法の政令」に似た名前の案件が、2件あります。どれのことか決められないので、ウォッチには足していません。',
        '・「下水道法等の一部を改正する法律の施行期日を定める政令」（政令を決定）',
        '・「下水道法等の一部を改正する法律の施行に伴う関係政令の整備等に関する政令」（政令を決定）',
        '案件の名前を、もう少し長く入れて、もう一度聞いてください。まだ出ていないものを待つなら、「下水道法の政令が出たら教えて」と聞いてください。'
      ]);
      expect([a.effects, a.action, store.getState().watch.matters]).toEqual([undefined, undefined, []]);
      // 長く言えば決まる
      ask('下水道法の施行期日の政令をウォッチして');
      expect(store.getState().watch.matters.map(m => m.id)).toEqual(['mlit:1']);
      // もうウォッチしているほうがあれば、それ。開いているほうがあれば、それ
      expect(ask('下水道法の政令をウォッチして').text).toMatch(/^「下水道法等の一部を改正する法律の施行期日を定める政令」は、すでにウォッチしています。/);
      const open = setup([hosei, nation, tax], [...near, other]);
      open.store.openUpdate('mlit:2');
      open.ask('下水道法の政令をウォッチして');
      expect(open.store.getState().watch.matters.map(m => m.id)).toEqual(['mlit:2']);
    });

    it('閣議の案件名（「…の大綱について」）と、担当の省の同じ題は、1つに数える', () => {
      const steps = { steps: ['検討', '閣議決定'], index: 1, label: '閣議決定' };
      const call = update({ id: 'kakugi:9', date: '2026-11-25', type: 'tax', title: '令和9年度税制改正の大綱について', ministry: '内閣官房', stage: steps });
      const paper = update({ id: 'mof:9', date: '2026-11-25', type: 'tax', title: '令和9年度税制改正の大綱', ministry: '財務省', stage: steps });
      const { ask, store } = setup([hosei, nation, tax], [...near, call, paper]);
      expect(ask('税制改正大綱が決まったら教えて').text).toMatch(/^ウォッチに足しました：「令和9年度税制改正の大綱/);
      expect(store.getState().watch.matters).toHaveLength(1);
    });

    it('国の予算は、いちばん新しい回に決める。案件の一覧のものなら、府省の発表とはくらべない', () => {
      const first = matter({ id: 'm:hosei1', title: '令和8年度 補正予算（第1号）', type: 'budget', events: [{ date: '2026-11-10', at: 5, text: '執行' }] });
      const about = update({ id: 'mof:3', date: '2026-11-27', type: 'news', title: '消費税の税率の引下げに関する政令', stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '政令を決定' } });
      for (const [q, id] of [['補正予算をウォッチして', hosei.id], ['消費税をウォッチして', tax.id]] as const) {
        const { ask, store } = setup([hosei, first, nation, tax], [...near, about]);
        ask(q);
        expect(store.getState().watch.matters.map(m => m.id), q).toEqual([id]);
      }
    });

    it('どの改正の題にもある「一部を改正する」だけ・「制度の見直し」「国土交通省の政令」だけでは、どの案件とも決めない', () => {
      for (const q of ['一部を改正する法律案をウォッチして', '特許法の一部を改正する法律案をウォッチして', '制度の見直しが決まったら教えて', '国土交通省の政令をウォッチして', '国土交通省の動きをウォッチして']) expect(watched(q), q).toEqual([]);
      expect(watched('国籍法の一部を改正する法律案をウォッチして')).toEqual([nation.id]);
    });
  });

  it('外す頼み：ここでは外せないことと、外す場所を言う', () => {
    const { ask, store } = setup();
    ask('商法の法案をウォッチして');
    for (const q of ['商法のウォッチを外して', '商法のウォッチをやめたい', 'ウォッチを全部消して', '待ち受けを解除して']) {
      const a = ask(q);
      expect(a.text, q).toBe('ウォッチから外すことは、ここではできません。ウォッチで、その行の「外す」（待ち受けは「待ち受けを外す」）を押すと、外れます。');
      expect(a.action, q).toEqual({ label: 'ウォッチを開く', run: { kind: 'watch' } });
    }
    expect(store.getState().watch.matters).toHaveLength(1);
  });

  it('「省エネの補助金の締切をウォッチして」：「締切」を題のことばにせず待ち受け、締切の足し方を言う', () => {
    for (const q of ['省エネの補助金の締切をウォッチして', '省エネの補助金の締め切りが近づいたら教えて', '省エネの補助金の〆切をウォッチしたい']) {
      const { ask, store } = setup();
      const a = ask(q).text;
      expect(store.getState().watch.conds.map(c => [c.q, c.words, c.kind]), q).toEqual([['省エネの補助金', ['省エネ'], ['補助金・助成金']]]);
      expect(a, q).toContain('\n締切は、「制度をさがす」で、それぞれの補助金や制度の「ウォッチする」を押すと、ウォッチに並びます。');
    }
  });

  describe('制度を名前で言って、ウォッチする・締切が近づいたら教えてほしいと頼む', () => {
    const IT = 'デジタル化・AI導入補助金2026（通常枠）';
    const NEWBIZ = '新事業進出・ものづくり商業サービス補助金（第2回）';
    const progs: Program[] = [
      program({ id: 'it-dx', name: IT, kind: '補助金', status: 'open', deadline: '2027-01-07', statusText: '受付中 ・ 2027年1月7日 17時まで（交付申請の最終締切）', short: { name: 'デジタル化・AI導入' } as Program['short'] }),
      program({ id: 'shinmono', name: NEWBIZ, kind: '補助金', status: 'open', deadline: '2026-12-25', statusText: '受付中 ・ 2026年12月25日 15時まで' }),
      program({ id: 'jidou', name: '児童手当', kind: '手当' }),
      program({ id: 'jifu', name: '児童扶養手当', kind: '手当' }),
      program({ id: 'seiho', name: '生活保護' }),
      program({ id: 'p4', name: '小規模事業者持続化補助金（創業型）第4回', kind: '補助金', status: 'closed', statusText: '第4回の受付は2026年11月15日 17時に終わりました', short: { name: '持続化補助金（創業型）' } as Program['short'] }),
      program({ id: 'p20', name: '小規模事業者持続化補助金（一般型 通常枠）第20回', kind: '補助金', status: 'closed', statusText: '第20回の受付は2026年11月15日 17時に終わりました', short: { name: '持続化補助金（一般型）' } as Program['short'] })
    ];
    // 制度の名前と、少しだけ重なる、関係の無い動きと法案
    const near = [
      update({ id: 'pubcomment:1', date: '2026-11-28', type: 'system', ministry: '経済産業省', title: 'デジタルガバナンス・コード（案）に対する意見公募要領について', stage: { steps: ['意見募集', '決定'], index: 0, label: '意見募集中' } }),
      update({ id: 'pubcomment:2', date: '2026-11-28', type: 'system', ministry: 'こども家庭庁', title: '児童手当システムに関する標準の意見募集について', stage: { steps: ['意見募集', '決定'], index: 0, label: '意見募集中' } })
    ];
    const allowance = matter({ id: 'gian:san-222-11', title: '児童扶養手当法の一部を改正する等の法律案', origin: 'bill', type: 'law', steps: LAW, cur: 2, summary: '参議院議員提出の法案です。', events: [{ date: '2026-11-20', at: 2, text: '提出' }], updatedAt: '2026-11-20' });
    const make = (more: typeof near = []) => {
      const s = setup([hosei, allowance], [...near, ...more]);
      const model = buildModel({ ...s.model.data, programs: progs });
      const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') };
      const store = new AppStore(model, env);
      const answer = (q: string, storedWatch?: ChatContext['storedWatch']) => watchAnswer(q, { model, state: store.getState(), screen: '', today: TODAY, storedWatch });
      const ask = (q: string) => {
        const a = answer(q)!;
        if (a.effects) applyChatEffects(store, a.effects);
        if (a.action) runViewAction(store, a.action.run);
        return a;
      };
      return { store, ask, answer, w: () => store.getState().watch };
    };

    it('締切のある制度：制度の行の「ウォッチする」と同じ締切を足す。案件も、「締切」ということばの待ち受けも足さない', () => {
      for (const [q, name, key, line] of [
        [`${IT}をウォッチして`, IT, 'prog:it-dx', '締切：2027年1月7日（木）17時まで（あと36日）'],
        ['デジタル化補助金の締切をウォッチして', IT, 'prog:it-dx', '締切：2027年1月7日（木）17時まで（あと36日）'],
        ['新事業進出補助金の締切をウォッチして', NEWBIZ, 'prog:shinmono', '締切：12月25日（金）15時まで（あと23日）'],
        ['ものづくり補助金の締切が近づいたら教えて', NEWBIZ, 'prog:shinmono', '締切：12月25日（金）15時まで（あと23日）'],
        ['ウォッチに、新事業進出補助金を入れて', NEWBIZ, 'prog:shinmono', '締切：12月25日（金）15時まで（あと23日）'],
        ['「新事業進出補助金」をウォッチしたい', NEWBIZ, 'prog:shinmono', '締切：12月25日（金）15時まで（あと23日）']
      ] as const) {
        const { ask, w, store } = make();
        const a = ask(q);
        expect(a.text.split('\n'), q).toEqual([`ウォッチに足しました：「${name}」の締切`, line, '締切が近づいたら、ウォッチとホームに出します。']);
        expect(a.unstored?.split('\n'), q).toEqual([`ウォッチに足しました：「${name}」の締切`, line, NOT_STORED]);
        expect(w().deadlines.map(d => d.key), q).toEqual([key]);
        expect([w().matters, w().conds], q).toEqual([[], []]);
        expect(store.isDeadlineWatched(key)).toBe(true);
        expect(a.action).toEqual({ label: 'ウォッチで締切を見る', run: { kind: 'watch', target: `wd-${key}` } });
      }
    });

    it('もうウォッチしていれば、そう言って、外さない。このタブの中だけなら、保存できていないことを言う', () => {
      const { ask, answer, w } = make();
      ask('新事業進出補助金をウォッチして');
      const a = ask('新事業進出補助金をウォッチして');
      expect(a.text.split('\n')[0]).toBe(`「${NEWBIZ}」の締切は、すでにウォッチしています。`);
      expect([a.effects, a.unstored, a.unsaved]).toEqual([undefined, undefined, undefined]);
      expect(w().deadlines).toHaveLength(1);
      const here = answer('新事業進出補助金をウォッチして', { ...w(), deadlines: [] })!;
      expect(here.unsaved).toBe(true);
      expect(here.text.endsWith(NOT_STORED)).toBe(true);
    });

    it('決まった締切の無い制度：何も足さず、そう言って、その制度を開く。名前の法案があれば添える', () => {
      const { ask, w, store } = make();
      for (const q of ['児童手当をウォッチして', '児童手当の締切をウォッチして', '児童手当の締切が近づいたら教えて', '児童手当の受付が始まったら教えて']) {
        const a = ask(q);
        expect(a.text, q).toBe('「児童手当」には、決まった締切がありません。ウォッチには足していません。\nいまの受付：通年');
        expect(a.action, q).toEqual({ label: 'この制度を開く', run: { kind: 'program', id: 'jidou' } });
        expect(store.getState(), q).toMatchObject({ view: 'find', findMode: 'all' });
        expect(argText(store.getState().arg!), q).toBe('jidou');
      }
      expect([w().matters, w().conds, w().deadlines]).toEqual([[], [], []]);
      expect(ask('児童扶養手当をウォッチして').text).toContain('似た名前の案件に、「児童扶養手当法の一部を改正する等の法律案」（国会審議）があります。');
      // 締切ではなく動きを待つ頼みは、名前の待ち受け（関係の無い案件は足さない）
      expect(ask('児童手当に動きがあったら教えて').text).toMatch(/^待ち受けに足しました：「児童手当」\n/);
      expect(w().matters).toEqual([]);
    });

    it('受付が終わった制度：制度の行の「次の回を待つ」と同じ待ち受け。2つに当たっても、待つ名前が同じなら1つ', () => {
      const cond = waitCond(progs.find(p => p.id === 'p4')!, '');
      for (const [q, first] of [
        ['持続化補助金（創業型）をウォッチして', '「小規模事業者持続化補助金（創業型）第4回」の受付は、終わっています。'],
        ['持続化補助金の次の回の受付が始まったら教えて', '「小規模事業者持続化補助金（創業型）第4回」と「小規模事業者持続化補助金（一般型 通常枠）第20回」の受付は、終わっています。']
      ] as const) {
        const { ask, w } = make();
        const a = ask(q);
        expect(a.text.split('\n').slice(0, 2), q).toEqual([first, '待ち受けに足しました：「持続化補助金」']);
        expect(w().conds.map(c => [c.q, c.words, c.kind]), q).toEqual([[cond.q, cond.words, cond.kind]]);
        expect([w().matters, w().deadlines], q).toEqual([[], []]);
        expect(ask(q).text.split('\n')[1], q).toBe('すでに、近い条件で待ち受けています：「持続化補助金」');
        expect(w().conds, q).toHaveLength(1);
      }
    });

    it('2つ以上の制度を言ったら、どれも足さずに並べる', () => {
      const { ask, w } = make();
      const a = ask('児童手当と新事業進出補助金をウォッチして');
      expect(a.text.split('\n')).toEqual([
        '名前に当たる制度が、2件あります。ウォッチには1件ずつ足せます（まだ、どれも足していません）。',
        '・児童手当：通年',
        `・${NEWBIZ}：受付中 ・ 2026年12月25日 15時まで`,
        '制度の名前を1つだけ入れて（「児童手当をウォッチして」のように）、もう一度聞いてください。'
      ]);
      expect(a.effects).toBeUndefined();
      expect([w().matters, w().conds, w().deadlines]).toEqual([[], [], []]);
    });

    it('書き方のちがう名前（「・」なし・「手当て」・「〆切」・略した名前）と、締切を知らせてほしい頼み', () => {
      for (const [q, key] of [
        ['デジタル化AI導入補助金をウォッチして', 'prog:it-dx'],
        ['デジタル化補助金の〆切をウォッチして', 'prog:it-dx'],
        ['デジタル化補助金の締め切りが近づいたら教えて', 'prog:it-dx'],
        ['デジタル化補助金の締切の3日前に教えて', 'prog:it-dx'],
        ['デジタル化補助金の締切を知らせて', 'prog:it-dx'],
        ['デジタル化補助金の締切を通知してほしい', 'prog:it-dx'],
        ['もの補助をウォッチして', 'prog:shinmono']
      ] as const) {
        const { ask, w } = make();
        expect(ask(q).text, q).toMatch(/^ウォッチに足しました：「.+」の締切\n締切：/);
        expect(w().deadlines.map(d => d.key), q).toEqual([key]);
        expect([w().matters, w().conds], q).toEqual([[], []]);
      }
      const { ask, answer } = make();
      expect(ask('児童手当てをウォッチして').text).toMatch(/^「児童手当」には、決まった締切がありません。/);
      // いつまでかを聞いただけのとき・決まった締切が無いときは、足さない（受付の状態は chat/local.ts）
      for (const q of ['デジタル化補助金の締切を教えて', '児童手当の締切を知らせて']) expect(answer(q), q).toBeNull();
      // 種類・話題のことばだけなら、1つの制度の名前にだけあっても、その制度とは読まない
      for (const q of ['補助金をウォッチして', '商業サービスの補助金をウォッチして', 'デジタル化をウォッチして']) expect(answer(q)!.text, q).not.toContain('の締切');
    });

    it('型・回を「の」で付けた名前と「次の公募」：終わった回の公募は足さず、次の回の待ち受け', () => {
      const ended = update({ id: 'curated:jizokuka4', date: '2026-11-15', type: 'grant', title: '小規模事業者持続化補助金（創業型）第4回の公募', deadline: '2026-11-15', stage: { steps: ['予告', '公募', '採択'], index: 1, label: '公募中' } });
      for (const [q, first] of [
        ['持続化補助金の創業型をウォッチして', '「小規模事業者持続化補助金（創業型）第4回」の受付は、終わっています。'],
        ['創業型の持続化補助金をウォッチして', '「小規模事業者持続化補助金（創業型）第4回」の受付は、終わっています。'],
        ['持続化補助金の第20回をウォッチして', '「小規模事業者持続化補助金（一般型 通常枠）第20回」の受付は、終わっています。'],
        ['次の持続化補助金をウォッチして', '「小規模事業者持続化補助金（創業型）第4回」と「小規模事業者持続化補助金（一般型 通常枠）第20回」の受付は、終わっています。']
      ] as const) {
        const { ask, w } = make([ended]);
        expect(ask(q).text.split('\n').slice(0, 2), q).toEqual([first, '待ち受けに足しました：「持続化補助金」']);
        expect([w().matters, w().deadlines], q).toEqual([[], []]);
      }
      // 受付中の制度の「次の公募」は、いまの回の締切ではなく、名前の待ち受け。終わったとは言わない
      const { ask, w } = make();
      const a = ask('新事業進出補助金の次の公募が始まったら教えて').text;
      expect(a).toMatch(/^待ち受けに足しました：「新事業進出・ものづくり/);
      expect([w().matters, w().deadlines]).toEqual([[], []]);
      // 名前が似ているだけの、受付が終わった公募も足さない。あることだけを言う
      const b = make([ended]);
      expect(b.ask('創業の補助金をウォッチして').text).toContain('似た名前の案件に、「小規模事業者持続化補助金（創業型）第4回の公募」（公募は11月15日（日）で終了）があります。');
      expect(b.w().matters).toEqual([]);
      expect(b.w().conds.map(c => c.q)).toEqual(['創業の補助金']);
    });

    it('制度の名前に何かを付けた頼みと、その制度のその後：システムの標準の意見募集や、名前の似た公募要領では答えない', () => {
      const std = update({ id: 'pubcomment:3', date: '2026-11-28', type: 'system', ministry: '厚生労働省', title: '生活保護システムに関して厚生労働大臣が定める機能要件の標準の改正について', stage: { steps: ['意見募集', '決定'], index: 0, label: '意見募集中' } });
      for (const [q, name] of [
        ['児童手当の改正が決まったら教えて', '児童手当の改正'],
        ['生活保護の基準が決まったら教えて', '生活保護の基準']
      ] as const) {
        const { ask, w } = make([std]);
        expect(ask(q).text, q).toMatch(new RegExp(`^待ち受けに足しました：「${name}」`));
        expect(w().matters, q).toEqual([]);
      }
      const { ask, answer, w } = make([std]);
      for (const q of ['児童手当はその後どうなった？', '生活保護はどうなった？', 'デジタル化補助金はどうなった？']) expect(answer(q), q).toBeNull();
      ask('児童扶養手当の改正が決まったら教えて');
      ask('生活保護システムの標準をウォッチして');
      expect(w().matters.map(m => m.id)).toEqual(['gian:san-222-11', 'pubcomment:3']);
    });

    it('制度の名前だけでないもの（話題・法案・案件の題）と、制度の名前だけの「〜が出たら教えて」は、これまでどおり', () => {
      const { ask, w } = make();
      // 話題に「の補助金」を付けて言ったら、題の似た意見募集を足さず、待ち受けにする
      ask('デジタル化の補助金をウォッチして');
      ask('持続化補助金が出たら教えて');
      expect(w().conds.map(c => c.q).sort()).toEqual(['デジタル化の補助金', '持続化補助金']);
      ask('児童扶養手当の法案をウォッチして');
      ask('「児童手当システムに関する標準の意見募集について」をウォッチして');
      expect(w().matters.map(m => m.id)).toEqual(['gian:san-222-11', 'pubcomment:2']);
      expect(w().deadlines).toEqual([]);
    });
  });

  it('参議院で否決（「参議院議了」）・「議決不要」の法案も、記録だけを言う（「議決不要されました」とは言わない）。ウォッチに足したときの1文も同じ', () => {
    const bill = (id: string, title: string, stop: string | undefined, last: string) =>
      matter({
        id,
        title,
        type: 'tax',
        origin: 'bill',
        steps: ['国会審議', '成立', '施行'],
        cur: 0,
        ...(stop ? { stop } : {}),
        events: [
          { date: '2026-11-11', at: 0, text: '提出' },
          { date: '2026-12-14', at: 0, text: last }
        ],
        updatedAt: '2026-12-14'
      });
    const rejected = bill('gian:san-222-3', '負担を軽くするための法律案', '参議院議了', '参議院で否決');
    const needless = bill('gian:san-222-2', '税率を引き下げる法律案', '議決不要', '参議院で議決不要');
    const old = bill('gian:san-222-9', '前のファイルの法律案', undefined, '参議院で議決不要');
    const { ask } = setup([hosei, rejected, needless, old]);
    const a = ask('「負担を軽くするための法律案」は、その後どうなった？').text;
    expect(a).toContain('「負担を軽くするための法律案」は、12月14日（月）に参議院で否決されました。いまの状況は「成立せず」です。');
    const b = ask('「税率を引き下げる法律案」は、その後どうなった？').text;
    expect(b).toContain('「税率を引き下げる法律案」は、12月14日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です。');
    const c = ask('「前のファイルの法律案」は、その後どうなった？').text;
    expect(c).toContain('は、12月14日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です。');
    for (const x of [a, b, c]) expect(x).not.toMatch(/次の段階|次の節目|この先|見込み|いま「|不要されました|未定/);
    // ウォッチに足したときの、いまの1文も記録だけ（「いまは「参議院で議決不要」の段階です。」とは言わない）
    const d = ask('「税率を引き下げる法律案」が決まったら教えて').text;
    expect(d).toContain('12月14日（月）に参議院で、採決しないことになりました。いまの状況は「成立せず」です。');
    expect(d).not.toMatch(/の段階です|不要されました/);
  });

  describe('同じ題の案件が2つ以上（衆議院と参議院の議員が同じ題で出した法案など）', () => {
    const TITLE = '消費税の税率を引き下げる法律案';
    const twin = (id: string, by: string, stop: string | undefined, last: string) =>
      matter({
        id,
        title: TITLE,
        type: 'tax',
        origin: 'bill',
        steps: ['国会審議', '成立', '施行'],
        cur: 0,
        summary: `${by}です。10月9日に提出、${last}。`,
        ...(stop ? { stop } : {}),
        events: [
          { date: '2026-10-09', at: 0, text: '提出' },
          { date: '2026-11-06', at: 0, text: last }
        ],
        updatedAt: '2026-11-06'
      });
    const shu = twin('gian:shu-222-1', '衆議院議員提出の法案', '本院議了', '衆議院で否決');
    const san = twin('gian:san-222-3', '参議院議員提出の法案', undefined, '参議院の委員会に付託');
    const kaku = twin('gian:kaku-222-30', '内閣提出の法案', undefined, '衆議院の委員会に付託');
    // 題だけでは、どちらのことか分からないので、議案の番号も
    const SHU_NOW = `「${TITLE}」（第222回国会・衆議院1号）は、11月6日（金）に衆議院で否決されました。いまの状況は「成立せず」です。`;
    const SAN_NOW = `「${TITLE}」（第222回国会・参議院3号）は、いま「国会審議」の段階です。`;
    const KAKU_NOW = `「${TITLE}」（第222回国会・内閣30号）は、いま「国会審議」の段階です。`;
    /** 1回だけ聞いた答えの、足す案件のID（足さなければ null） */
    const added = (q: string, ctx: ChatContext): string | null => {
      const e = watchAnswer(q, ctx)?.effects?.[0];
      return e?.kind === 'watch-matter' ? e.id : null;
    };

    it('開いている案件か、言った出し手の案件。決まらなければ、どちらも出し手といまの状態で並べ、ウォッチには足さない', () => {
      const { ask, store } = setup([hosei, san, shu]);
      const a = ask(`「${TITLE}」は、その後どうなった？`).text;
      expect(a.split('\n')).toEqual([
        `「${TITLE}」という題の案件が、2件あります。それぞれのいまの状態です。`,
        '・参議院議員提出の法案：いまは「国会審議」の段階です。',
        '・衆議院議員提出の法案：11月6日（金）に衆議院で否決されました。いまの状況は「成立せず」です。',
        'どれのことか、「参議院議員提出の」のように出し手を入れて、もう一度聞いてください。'
      ]);
      // 出し手を言えば、その案件
      expect(ask(`衆議院議員提出の「${TITLE}」は、その後どうなった？`).text).toContain(SHU_NOW);
      expect(ask(`参議院議員提出の「${TITLE}」は、その後どうなった？`).text).toContain(SAN_NOW);
      // ウォッチに足すときも、決まらなければ足さない
      const w = ask(`「${TITLE}」が決まったら教えて`);
      expect(w.text).toContain('どれのことか決められないので、ウォッチには足していません。');
      expect(w.effects).toBeUndefined();
      expect(store.getState().watch.matters).toEqual([]);
      // 開いている案件（ウォッチの画面のアドレスの案件）なら、それ
      store.go('watch', { arg: shu.id });
      expect(ask(`「${TITLE}」は、その後どうなった？`).text.split('\n')[0]).toBe(SHU_NOW);
      // 答えのボタンの動き（ask が行う）で画面が変わるので、開き直してから聞く
      store.go('watch', { arg: shu.id });
      expect(ask(`「${TITLE}」が決まったら教えて`).effects).toEqual([{ kind: 'watch-matter', id: shu.id }]);
    });

    it('院の名前だけ（「参議院で審議中の」「参議院の」）は、法案がいまある院のことかもしれないので、出し手と読まない：並べて聞き直し、ウォッチに足さない', () => {
      const { ctx } = setup([hosei, san, shu]);
      for (const w of [
        ...['参議院で審議中の', '参議院の', '参議院に送られた', '衆議院の', '衆議院を通過した', '衆議院に提出された'],
        // 出し手ではないことを言う文（反対・審議・採決・修正案・選挙）
        ...['参議院議員が反対している', '参議院議員の山田太郎さんが反対している', '参議院議員が修正案を提出した', '参議院議員から修正案が出されている', '参議院の先生から反対の声が出た'],
        ...['参議院議員が審議すると決めた', '参議院の委員会が可決した', '参議院議員選挙の前に出た', '参議院議員選挙のあと野党が提出した']
      ]) {
        expect(watchAnswer(`${w}「${TITLE}」は、その後どうなった？`, ctx())?.text, w).toContain(`「${TITLE}」という題の案件が、2件あります。それぞれのいまの状態です。`);
        for (const r of ['をウォッチして', 'が成立したら教えて']) {
          const a = watchAnswer(`${w}「${TITLE}」${r}`, ctx());
          expect(a?.text, w + r).toContain('どれのことか決められないので、ウォッチには足していません。');
          expect(a?.effects, w + r).toBeUndefined();
        }
      }
      // 内閣も同じ：「内閣委員会」「内閣府」は、内閣提出のことではない
      const k = setup([hosei, kaku, shu]);
      for (const w of ['内閣委員会で審議中の', '内閣府の', '内閣が反対すると決めた']) expect(watchAnswer(`${w}「${TITLE}」をウォッチして`, k.ctx())?.effects, w).toBeUndefined();
    });

    it('出し手のことば（「参議院議員が今国会に提出した」「参議院提出の」「内閣の」など）なら、その法案。法案がいまある院・出した先の院を合わせて言っても同じ', () => {
      const { ctx } = setup([hosei, san, shu]);
      for (const w of ['参議院議員提出の', '参議院議員たちの', '参議院議員のほうの', '参議院議員の方の', '参議院議員案の', '参議院議員の法案の', '参議院議員の法律案', '参議院議員が提出した', '参議院議員が国会に提出した', '参議院の議員が出した', '参議院議員から出された', '参議院議員による', '参議院議員立法の', '参議院議員の', '参議院提出の', '参議院が提出した', '参議院が出した', '衆議院を通過した、参議院議員提出の', '衆議院でも審議中の、参議院議員提出の', '参議院議員提出の、衆議院で審議中の', '参議院議員が衆議院に提出した']) {
        expect(watchAnswer(`${w}「${TITLE}」は、その後どうなった？`, ctx())?.text.split('\n')[0], w).toBe(SAN_NOW);
        expect(added(`${w}「${TITLE}」をウォッチして`, ctx()), w).toBe(san.id);
      }
      // 主語と「提出」のあいだに、いつ・どのように・だれがのことばや、題があっても
      for (const w of [
        '参議院議員が今国会に提出した',
        '参議院議員が今国会に提出している',
        '参議院議員が先月提出した',
        '参議院議員が先月、国会に提出した',
        '参議院議員が10月9日に提出した',
        '参議院議員が10月16日に国会に提出した',
        '参議院議員により提出された',
        '参議院議員らが共同で提出した',
        '参議院の野党議員たちが出した',
        '参議院の3会派が提出した',
        // 人や会の名前・人数・役職
        ...['参議院議員の山田太郎さんが提出した', '参議院議員山田太郎君外3名提出の', '参議院議員の山田太郎氏らによる', '参議院議員たちによる', '参議院議員有志提出の', '参議院議員の有志が出した'],
        ...['参議院議員ら5人が提出した', '参議院議員の5人による', '参議院議員ほか3名提出の', '参議院議員数人による', '参議院の野党議員提出の', '参議院の与党による', '参議院の3会派提出の'],
        ...['参議院の超党派の議員連盟が今国会に提出した', '参議院の○○の会が出した', '参議院の委員長が提出した'],
        // 出すことの、ほかの言い方と、いつ・どこに
        ...['提出', '発議', '提案', '立案', '起草', '上程'].flatMap(v => [`参議院議員が${v}した`, `参議院の委員長が${v}した`]),
        ...['参議院議員が作った', '参議院議員がつくった', '参議院議員がまとめた', '参議院議員が決めた', '参議院の議員立法の', '参議院発議の', '参議院から提出された'],
        ...['参議院議員が今週、国会に提出した', '参議院議員が昨日、衆議院へ提出した', '参議院議員が前年の12月10日、国会に提出した', '参議院議員が、令和8年10月9日の夕方に提出した'],
        // 画面と同じ、曜日付きの日付（かっこは全角でも半角でも）
        ...['参議院議員が10月9日（金）、国会に提出した', '参議院議員が10月9日(金)、国会に提出した', '参議院議員が10月9日（金）に提出した', '参議院議員が令和8年10月9日（金）の夕方に提出した', '参議院議員が10月9日（金）、参議院に提出した']
      ]) {
        for (const n of [`「${TITLE}」`, '消費税の引き下げ法案']) expect(added(`${w}${n}をウォッチして`, ctx()), w + n).toBe(san.id);
      }
      expect(watchAnswer(`参議院議員が「${TITLE}」を国会に提出しましたが、その後どうなりましたか`, ctx())?.text.split('\n')[0]).toBe(SAN_NOW);
      const k = setup([hosei, shu, kaku]);
      for (const w of [
        '内閣提出の',
        '内閣が提出した',
        '内閣総理大臣が提出した',
        '内閣が出した',
        '内閣の',
        '内閣が今国会に提出した',
        '内閣が閣議決定した',
        '内閣が10月16日に閣議決定した',
        '内閣が令和8年10月16日に閣議決定した',
        '内閣で決定した',
        '内閣が衆議院に提出した',
        '内閣が令和8年10月16日に参議院に提出した'
      ]) {
        expect(added(`${w}「${TITLE}」が成立したら教えて`, k.ctx()), w).toBe(kaku.id);
      }
    });

    it('両方の院の議員を言ったとき・片方の法案のことを言ってから、もう一方を院の名前だけで言ったときは、決めずに並べる', () => {
      const { ctx } = setup([hosei, san, shu]);
      for (const w of ['衆議院と参議院の議員が提出した', '衆議院議員・参議院議員が出した', '衆議院議員と参議院議員から提出された']) {
        expect(watchAnswer(`${w}「${TITLE}」は、その後どうなった？`, ctx())?.text, w).toContain('それぞれのいまの状態です。');
        expect(added(`${w}「${TITLE}」をウォッチして`, ctx()), w).toBeNull();
      }
      expect(watchAnswer(`参議院議員提出の法案は否決されましたが、衆議院の「${TITLE}」は、その後どうなりましたか？`, ctx())?.text).toContain('それぞれのいまの状態です。');
      expect(added(`参議院議員提出のほうはウォッチしています。衆議院の「${TITLE}」もウォッチして`, ctx())).toBeNull();
    });

    it('聞き直しの案内のとおりに出し手を入れれば、決まる：かぎかっこの題でも、かぎかっこなしの題でも、題のことばだけの短い名前でも', () => {
      for (const [first, second] of [[san, shu], [shu, san], [kaku, shu]] as const) {
        const { ctx } = setup([hosei, first, second]);
        /** 並べて聞き直す答えの、出し手の例 */
        const hint = (q: string): string | undefined => /どれのことか、「(.+?)」のように出し手を入れて/.exec(watchAnswer(q, ctx())?.text ?? '')?.[1];
        const by = `${/^(.+?)の法案/.exec(first.summary ?? '')?.[1]}の`;
        for (const n of [`「${TITLE}」`, TITLE, '消費税の引き下げ法案', '「消費税の引き下げ法案」', '消費税の引き下げ', '消費税率の引き下げ', '消費税の減税法案', '消費税の税率を引き下げる話']) {
          for (const r of ['をウォッチして', 'をウォッチに足して', 'をウォッチしたい', 'をウォッチに追加したい', 'をウォッチに足したいです', 'をウォッチへ入れてください', 'が成立したら教えて', 'の動きがあったら教えて', 'の採決の日程が決まったら教えて']) {
            expect(hint(n + r), n + r).toBe(by);
            expect(added(by + n + r, ctx()), by + n + r).toBe(first.id);
          }
          for (const r of ['は、その後どうなった？', 'って、その後どうなった？', 'は、いまどうなった？', 'は結局どうなった？', 'について、その後どうなった？']) {
            expect(hint(n + r), n + r).toBe(by);
            expect(watchAnswer(by + n + r, ctx())?.text.split('\n')[0], by + n + r).toBe(first === shu ? SHU_NOW : first === kaku ? KAKU_NOW : SAN_NOW);
          }
        }
      }
    });

    it('題のすぐ前に出し手を付けて、その法案だけのことを頼めば、開いている法案よりそちらを先に', () => {
      const { ctx, store } = setup([hosei, san, shu]);
      store.go('watch', { arg: shu.id });
      for (const w of ['参議院議員提出の', '参議院議員から提出された', '参議院議員の山田太郎さんの', '衆議院で審議中の、参議院議員提出の', '参議院議員提出のほうの', '参議院議員提出の方の', '参議院議員提出の法律案', '参議院議員提出の議案', '参議院議員提出の改正案', '参議院議員が提出した、']) {
        expect(added(`${w}「${TITLE}」をウォッチして`, ctx()), w).toBe(san.id);
      }
      expect(added('参議院議員提出の消費税の引き下げ法案をウォッチして', ctx())).toBe(san.id);
      // 題のあとの、その法案だけのことを言うことば（TAIL_FILL）：ウォッチに足す頼み
      for (const r of [
        // 呼び方と、頼みごとの終わり（「ない」「ので」「けど」があっても、ほかの法案のことではない）
        ...['という法案をウォッチして', 'という件名の議案をウォッチして', 'っていう名の法案をウォッチして', '（参法）をウォッチして', 'のやつをウォッチして', 'のページをウォッチして', 'の項目をウォッチして'],
        ...['をウォッチして。よろしくお願いします。', 'をウォッチして。これからもよろしくお願いします。', 'をウォッチしてくれない？', 'をウォッチしてもらえないでしょうか', 'をウォッチに入れていただけないでしょうか', 'をウォッチして頂けないでしょうか'],
        ...['をウォッチに入れてもらうことはできないでしょうか', 'が成立したら教えてもらうことは出来ないでしょうか', 'をウォッチしたいのですが、できますか？', 'をウォッチしたいんだけど', 'をウォッチしたいんですけど。'],
        // 前置き
        ...['なのですが、ウォッチして', 'なんですけれども、ウォッチして', 'だけど、ウォッチして', 'が気になるのでウォッチして', 'が気になっているので、ウォッチして', 'が気になってるから、ウォッチして', 'は気になる、ウォッチして', 'に関心があるから、ウォッチして', 'に興味があるので、ウォッチして'],
        // 途中の段階
        ...['が参議院で可決されて成立したら教えて', 'が衆議院に送られて、成立したら教えて', 'が参議院を通って成立したら教えて', 'の参議院での審議の日程が決まったら教えて', 'の衆議院での採決の日程が決まったら教えて'],
        // 何が・いつ・どうなったら
        ...['が成立するかどうか分かったら教えて', 'がいつ採決されるのか決まったら教えて', 'がいつ可決されるか分かったら教えて', 'の施行がいつになるか決まったら教えて', 'の施行日が決まったら教えて', 'の公布の日が決まったら教えて', 'の採決がある日が決まったら教えて'],
        ...['の修正が決まったら教えて', 'がどうなるか決まったら教えて', 'の減税が始まる時期が決まったら教えて', 'で税率が下がる時期が決まったら教えて', 'で税率が上がる時期が決まったら教えて', 'で税率がいつ変わるか決まったら教えて'],
        ...['の期間が決まったら教えて', 'の開始の時期が決まったら教えて', 'の実施の時期が決まったら教えて', 'の適用の時期が決まったら教えて', 'の継続審議が決まったら教えて', 'のその後の日程が決まったら教えて', 'の今後の日程が決まったら教えて'],
        ...['の今国会での採決の日程が決まったら教えて', 'の国会での扱いが決まったら教えて', 'の本会議の日程が決まったら教えて', 'の委員会の日程が決まったら教えて', 'の対象品目が決まったら教えて', 'の財源が決まったら教えて', 'の扱いが決まったら教えて'],
        ...['の見通しが分かったら教えて', 'の進み方が分かったら教えて', 'に何か動きがあったら教えて', 'に新しい動きがあったら教えて', 'がもし成立したら教えて', 'が無事成立したら教えて', 'が正式に決まったら教えて', 'が年内に成立したら教えて'],
        ...['をぜひウォッチして', 'をすぐにウォッチして', 'をずっとウォッチして', 'を忘れずにウォッチして', 'を引き続きウォッチして', 'をこれからウォッチして', 'を今日からウォッチして', 'もあわせてウォッチして', 'もついでにウォッチして', 'も一緒にウォッチして', 'もいっしょにウォッチして'],
        ...['を念のためウォッチして', 'をとりあえずウォッチして', 'を一応ウォッチして', 'をやっぱりウォッチして', 'をちゃんとウォッチして', 'を先にウォッチして', 'を追加でウォッチして', 'もまとめてウォッチして']
      ]) {
        expect(added(`参議院議員提出の「${TITLE}」${r}`, ctx()), r).toBe(san.id);
      }
      // 状態を聞く文
      for (const r of [
        ...['は、その後どうなった？', 'は、その後どうなったのですか', 'は、その後どうなったのでしょうか', 'の続報は？', 'のその後を教えて', 'なんですが、その後どうなりましたか？'],
        ...['は成立した？その後どうなった？', 'は成立しましたか？その後どうなりましたか？', 'は可決されたんですか？その後どうなった？', 'は否決されたの？その後どうなった？', 'は施行された？その後どうなった？', 'はもう成立した？その後どうなった？'],
        ...['はちゃんと成立したか？その後どうなった？', 'はなぜ否決されたのですか？その後どうなった？', 'は成立する？その後どうなった？', 'は？その後どうなった？'],
        ...['が衆議院で可決されたあと、どうなった？', 'が衆議院を通過したあと、どうなった？', 'が衆議院へ送付されたあと、どうなった？', 'が衆議院に送られた後、どうなった？', 'が参議院を通ったあと、どうなった？', 'が参議院を通ってから、どうなった？', 'が参議院を通った後、どうなった？'],
        ...['が提出されてから、どうなった？', 'が委員会に付託されて、その後どうなった？', 'が審議入りしてから、どうなった？', 'が採決されたあと、どうなった？', 'は可決されましたが、その後どうなりましたか？', 'は、参議院ではどうなった？', 'は、参議院では、どうなった？']
      ]) {
        expect(watchAnswer(`参議院議員提出の「${TITLE}」${r}`, ctx())?.text.split('\n')[0], r).toBe(SAN_NOW);
      }
      // 前の文が、頼みごとの形で終わっていなければ、前置き
      for (const h of ['いまの法案はウォッチしているので、', 'どうなったか気になるので、', '状況を教えてください。', '気になる法案があります。']) expect(added(`${h}参議院議員提出の「${TITLE}」をウォッチして`, ctx()), h).toBe(san.id);
      for (const [h, r] of [['ウォッチに、', 'を足して'], ['ウォッチへ、', 'も入れて'], ['ウォッチに', 'を、追加してください']] as const) expect(added(`${h}参議院議員提出の「${TITLE}」${r}`, ctx()), h + r).toBe(san.id);
      for (const r of ['をウォッチへ入れて', 'をウォッチに足して', 'をウォッチに追加してほしい', 'をウォッチへ足したい']) expect(added(`参議院議員提出の「${TITLE}」${r}`, ctx()), r).toBe(san.id);
      expect(watchAnswer(`法案の動きについて教えてください。参議院議員提出の「${TITLE}」は、その後どうなりましたか？`, ctx())?.text.split('\n')[0]).toBe(SAN_NOW);
    });

    it('出し手を付けた題のあとで、ほかの法案の話に移るかもしれなければ、出し手だけでは決めない：開いている法案。無ければ並べて、わきに置いた法案（否決された・不要）は足さない', () => {
      const { ctx, store } = setup([hosei, san, shu]);
      store.go('watch', { arg: shu.id });
      for (const q of [
        'この法案をウォッチして',
        `「${TITLE}」をウォッチして`,
        `参議院で審議中の「${TITLE}」をウォッチして`,
        `参議院議員提出のほうは不要。「${TITLE}」をウォッチして`,
        ...[
          'とは別に、この法案をウォッチして',
          'と一緒にウォッチして',
          'より先にウォッチして',
          'に加えて、ウォッチして',
          'も、この法案もウォッチして',
          'も、これもウォッチして',
          'も、こちらもウォッチして',
          'も、こっちもウォッチして',
          `も、「${TITLE}」もウォッチして`,
          'の、もう一方をウォッチして',
          'の、片方だけをウォッチして',
          '以外をウォッチして',
          'は別にして、ウォッチして',
          'のほかのほうをウォッチして',
          'の他のほうをウォッチして',
          'の同じ題の法案をウォッチして',
          'の違うほうをウォッチして',
          'の対案をウォッチして',
          'の修正案をウォッチして',
          'じゃないほうをウォッチして',
          'は見たので、ウォッチして',
          'は見たから、ウォッチして',
          'は見たけど、ウォッチして',
          'は見ましたが、ウォッチして',
          'は見ました。ウォッチして',
          'はウォッチしています。この法案をウォッチして',
          'の代わりに、ウォッチして',
          'のかわりに、ウォッチして',
          // いまウォッチしていることを言ってから、もう一方のことを
          'はウォッチしているけど、今見ているほうが決まったら教えて',
          'はウォッチしてるけど、今見ているほうが決まったら教えて',
          'はウォッチしてあるけど、今見ているほうが決まったら教えて',
          // 頼みごとのことばのあとで、もう一方のことを
          'をウォッチしたいのではなく、今見ているほうが決まったら教えて',
          'をウォッチしたいのでなく、今見ているほうが決まったら教えて',
          'をウォッチしたいわけじゃないから、今見ているほうが決まったら教えて',
          'をウォッチしたいと前は思ったけど、今見ているほうをウォッチして',
          `をウォッチしたいと前は思ったけど、「${TITLE}」が決まったら教えて`,
          ...['この法案も', 'これも', 'こちらも', 'こっちも', 'もう一方も', 'もう片方も', 'もう1つも'].map(o => `が成立したら教えて。${o}`),
          // もう一方の法案を、どう呼んでも
          'は否決されたけれど、今見ているほうをウォッチして',
          'は否決されたけれど、今見ている方をウォッチして',
          'は否決されたため、今見ている法案をウォッチして',
          'は否決されたため、今見ている案件をウォッチして',
          'は否決されたし、今見てるやつをウォッチして',
          'は否決されたのですが見ている案件が成立したら教えて',
          'が否決されたため、開いている議案が成立したら教えて',
          'は否決されましたよね？今見ているものをウォッチして',
          'は否決されました\n今見ているほうをウォッチしてください',
          'はやめて、いま開いている案件をウォッチして',
          'は不要です、いま開いている法律案に動きがあったら教えて',
          'は成立できないため、いま見ている案件をウォッチして'
        ].map(r => `参議院議員提出の「${TITLE}」${r}`),
        // 出し手のことばの前で、もうほかのことを頼み終えている
        ...['この法案をウォッチして。', 'いま開いている法案をウォッチに入れてください。', 'ウォッチにこの法案を入れて。', 'いま開いている法案が成立したら教えて。', 'いま開いている法案が成立したら、教えて。', 'いま開いている法案が成立したら知らせて。'].map(
          r => `${r}参議院議員提出の「${TITLE}」は不要です。`
        ),
        `いま開いている法案をウォッチに入れてください。参議院議員提出の「${TITLE}」はウォッチしたいと思いません。`
      ]) {
        expect(added(q, ctx()), q).toBe(shu.id);
      }
      for (const q of [
        `この法案は、その後どうなった？参議院議員提出の「${TITLE}」は知っています。`,
        `参議院議員提出の「${TITLE}」が否決されたあと、衆議院での審議はどうなった？`,
        `この法案は、参議院議員提出の「${TITLE}」が否決されたあと、どうなった？`
      ]) {
        expect(watchAnswer(q, ctx())?.text.split('\n')[0], q).toBe(SHU_NOW);
      }
      // どれも開いていないとき、片方を出し手で、もう片方を院の名前で言えば、決めない
      const none = setup([hosei, san, shu]);
      const S = `衆議院議員提出の「${TITLE}」`;
      for (const q of [
        `参議院議員提出の「${TITLE}」はいらないので、衆議院の「${TITLE}」をウォッチして`,
        `${S}と、参議院議員提出の「${TITLE}」をウォッチして`,
        ...['は否決されたけれど、', 'は否決されたため、', 'は否決されましたが、', 'は否決された。', 'は否決された\n', 'はやめて、', 'は成立できないため、'].flatMap(c =>
          ['ほうを', '案件を', '法律案を', 'やつを', 'のを', 'ほうだけ'].map(n => `${S}${c}参議院で審議中${n === 'のを' ? n : `の${n}`}ウォッチして`)
        ),
        ...['法案に動きがあったら教えて', '法案の採決の日程が決まったら教えて'].map(r => `${S}は否決されたため、参議院で審議中の${r}`),
        ...['をウォッチして', 'をウォッチしたいです', 'が成立したら教えて', 'に動きがあったら知らせて'].map(r => `参議院で審議中のほう${r}。${S}は不要です。`)
      ]) {
        const a = watchAnswer(q, none.ctx());
        expect(a?.text, q).toContain('どれのことか決められないので、ウォッチには足していません。');
        expect(a?.effects, q).toBeUndefined();
      }
      // 片方が否決されたあとの、もう一方の院のことを聞かれたら、否決されたほうのことだけを答えずに、並べる
      for (const r of ['が否決されたあと、参議院ではどうなった？', 'は否決されたけれど、参議院ではどうなった？']) expect(watchAnswer(S + r, none.ctx())?.text, r).toContain('それぞれのいまの状態です。');
    });

    it('出し手のことばに続く短い名前には、題に無くても、法案の呼び方と、聞くことのことばが付いていてよい', () => {
      const { ctx } = setup([hosei, san, shu]);
      for (const n of [
        ...['に関する法案', 'についての法案', 'という法案', 'っていう法案', 'という題の法案', 'という名前の法案', 'の改正案', 'の改正法', 'の一部改正の法律案', 'の見直し法案', 'の特措法案', 'の制度の法案', 'の措置の法案', '等の法案', 'の議案', 'の案件', 'の件', 'のこと', 'をする法案'],
        ...['の法案のほう', 'の法案の方', 'の法案だけ', 'の法案の動き', 'の法案の審議中の動き', 'の法案の議決の結果', 'の法案の審議の状況', 'の法案の行方', 'の法案の内容', 'の法案の中身', 'の法案のいまの状況', 'の法案の今の状況', 'の法案の現在の状況', 'の法案の最近の動き']
      ]) {
        for (const r of ['をウォッチして', 'が決まったら教えて']) expect(added(`参議院議員提出の消費税の引き下げ${n}${r}`, ctx()), n + r).toBe(san.id);
      }
    });

    it('題のあとで「…の参議院議員のほう」「…の内閣案」と言っても、その法案。「参議院議員のほうは不要です」「参議院議員の方が反対している」は、頼んでいないので、並べて聞き直す', () => {
      const { ctx } = setup([hosei, san, shu]);
      const Q = `「${TITLE}」`;
      for (const w of ['参議院議員のほう', '参議院議員の方', '参議院議員の法案', '参議院議員の法律案', '参議院議員案']) expect(added(`${Q}の${w}をウォッチして`, ctx()), w).toBe(san.id);
      expect(added(`${Q}（参議院議員の法案）をウォッチして`, ctx())).toBe(san.id);
      const k = setup([hosei, kaku, shu]);
      for (const w of ['内閣案', '内閣のほう']) expect(added(`${Q}の${w}をウォッチして`, k.ctx()), w).toBe(kaku.id);
      for (const q of [`${Q}をウォッチして。参議院議員のほうは不要です。`, `参議院議員のほうはいらないので、${Q}をウォッチして`, `参議院議員の方が反対している${Q}をウォッチして`]) expect(added(q, ctx()), q).toBeNull();
    });

    it('出し手のことばに続けて題をそのまま言えば、似た題の法案が、先に並んでいても、ウォッチ中でも、その題の法案', () => {
      const bill = (id: string, title: string) => matter({ ...shu, id, title });
      const like = bill('gian:shu-222-3', '現行の衆議院選挙制度の見直しのための公職選挙法の一部を改正する等の法律案');
      const same = bill('gian:shu-222-8', '公職選挙法の一部を改正する法律案');
      const { ctx, store } = setup([hosei, like, same]);
      store.watchMatter(like.id);
      for (const n of ['公職選挙法の一部を改正する法律案', '公職選挙法の一部を改正する法案']) {
        for (const r of ['をウォッチして', 'が成立したら教えて', 'の動きがあったら教えて']) expect(added(`衆議院議員提出の${n}${r}`, ctx()), n + r).toBe(same.id);
      }
      // 言った出し手に、その題の法案が無ければ、その出し手の、題のことばの合う法案（同じ題の、ほかの出し手の法案ではない）
      const near = matter({ ...san, id: 'gian:san-222-9', title: '公職選挙法等の一部を改正する法律案' });
      expect(added('参議院議員提出の公職選挙法の一部を改正する法律案をウォッチして', setup([hosei, same, near]).ctx())).toBe(near.id);
      // 本体の法案の題で始まる、別の法案（施行に伴う整備の法案）を言えば、そちら（とても長い文は、終わりの「法律」が落ちる：standPhrase）
      const law = matter({ ...kaku, id: 'gian:kaku-222-19', title: '法人等の実質的支配者に係る情報の把握等に関する法律案' });
      const rest = matter({ ...kaku, id: 'gian:kaku-222-20', title: '法人等の実質的支配者に係る情報の把握等に関する法律の施行に伴う関係法律の整備等に関する法律案' });
      const two = setup([hosei, law, rest]);
      two.store.watchMatter(law.id);
      for (const w of ['内閣提出の', '内閣が11月20日に国会に提出した']) {
        expect(added(`${w}法人等の実質的支配者に係る情報の把握等に関する法律の施行に伴う関係法律の整備等に関する法律をウォッチして`, two.ctx()), w).toBe(rest.id);
      }
    });

    it('題も出し手も同じ法案が2つなら、出し手を入れても決まらないので、番号を入れてもらう。開いていれば、それ', () => {
      const old = twin('gian:kaku-221-5', '内閣提出の法案', undefined, '衆議院の委員会に付託');
      const { ctx, store } = setup([hosei, old, kaku]);
      for (const n of [`「${TITLE}」`, TITLE, '消費税の引き下げ法案']) {
        store.go('watch', {});
        for (const q of [`${n}をウォッチして`, `内閣提出の${n}をウォッチして`]) {
          const a = watchAnswer(q, ctx());
          expect(a?.effects, q).toBeUndefined();
          // 出し手も同じなら、見分けられるように、議案の番号も
          expect(a?.text.match(/^・内閣提出の法案（第\d+回国会・内閣\d+号）：/gm), q).toHaveLength(2);
          expect(a?.text.split('\n').at(-1), q).toMatch(/^どれのことか、「第22[12]回国会・内閣(?:5|30)号」のように番号を入れて、もう一度聞いてください。$/);
        }
        store.go('watch', { arg: old.id });
        expect(added(`内閣提出の${n}をウォッチして`, ctx()), n).toBe(old.id);
      }
    });

    it('言われた出し手の法案が2つ以上なら、その出し手のものだけを並べる。出し手が1つだけのものは、出し手で決まる', () => {
      const old = twin('gian:shu-221-14', '衆議院議員提出の法案', undefined, '衆議院の委員会に付託');
      const { ctx, store } = setup([hosei, san, shu, old]);
      const NAMES = [`「${TITLE}」`, TITLE, '消費税の引き下げ法案'];
      const both = 'どれのことか、「参議院議員提出の」のように出し手を入れるか、「第222回国会・衆議院1号」のように番号を入れて、もう一度聞いてください。';
      for (const n of NAMES) {
        expect(watchAnswer(`${n}をウォッチして`, ctx())?.text.split('\n').at(-1), n).toBe(both);
        expect(added(`参議院議員提出の${n}をウォッチして`, ctx()), n).toBe(san.id);
        for (const r of ['をウォッチして', 'が成立したら教えて', 'は、その後どうなった？']) {
          const a = watchAnswer(`衆議院議員提出の${n}${r}`, ctx());
          expect(a?.effects, n + r).toBeUndefined();
          const said = a?.text.split('\n') ?? [];
          expect(said[0], n + r).toContain(`「${TITLE}」という題の案件が、2件あります。`);
          expect(said.slice(1, -1).map(l => l.split('：')[0]), n + r).toEqual(['・衆議院議員提出の法案（第222回国会・衆議院1号）', '・衆議院議員提出の法案（第221回国会・衆議院14号）']);
          expect(said.at(-1), n + r).toBe('どれのことか、「第222回国会・衆議院1号」のように番号を入れて、もう一度聞いてください。');
        }
      }
      // 開いていれば、それ
      store.go('watch', { arg: old.id });
      for (const n of NAMES) expect(added(`衆議院議員提出の${n}をウォッチして`, ctx()), n).toBe(old.id);
    });

    it('出し手のことばを除いた名前でさがすのは、その出し手の法案だけ。「ではなく」「…以外の」「…じゃないほう」「…の対案」「…は不要です」は、名前だけではないので、さがさない', () => {
      const { ctx } = setup([hosei, shu]);
      expect(added('衆議院議員提出の消費税の引き下げ法案をウォッチして', ctx())).toBe(shu.id);
      for (const q of [
        '参議院議員提出の消費税の引き下げ法案をウォッチして',
        '内閣提出の消費税の引き下げ法案が成立したら教えて',
        '衆議院議員提出ではなく、参議院議員提出の消費税の引き下げ法案をウォッチして',
        '衆議院議員提出ではないほうの消費税の引き下げ法案をウォッチして',
        '衆議院議員提出のもの以外の消費税の引き下げ法案をウォッチして',
        '衆議院議員提出の消費税の引き下げ法案じゃないほうをウォッチして',
        '衆議院議員提出の消費税の引き下げ法案の対案をウォッチして',
        '衆議院議員提出のと参議院議員提出の消費税の引き下げ法案をウォッチして'
      ]) {
        expect(added(q, ctx()), q).toBeNull();
      }
      // 別の案件のことを言い終えていれば、頼んでいるほう
      for (const q of [
        '衆議院議員提出の消費税の引き下げ法案は不要です。商法の改正案をウォッチして',
        '衆議院議員提出の消費税の引き下げ法案をウォッチしたいのではなく、商法の改正案をウォッチして',
        '衆議院議員提出の消費税の引き下げ法案をウォッチに入れたいわけじゃなくて、商法の改正案をウォッチして'
      ]) {
        expect(added(q, ctx()), q).toBe('gian:kaku-222-21');
      }
      // 法案でない案件（補正予算）は、出し手のことばを除いた名前でさがす
      expect(added('内閣提出の第2次補正予算案をウォッチして', ctx())).toBe(hosei.id);
      expect(watchAnswer('参議院議員提出の消費税の引き下げ法案は、その後どうなった？', ctx())).toBeNull();
      expect(watchAnswer('衆議院議員提出ではなく、参議院議員提出の消費税の引き下げ法案は、その後どうなった？', ctx())).toBeNull();
    });

    it('出し手のことばの字（「内閣」「参議院」）が、関係の無い項目の題に当たっても、その出し手の法案を先に', () => {
      const other = (id: string, title: string) => update({ id, date: '2026-11-20', type: 'system', title, stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' } });
      const police = matter({ ...kaku, id: 'gian:kaku-222-15', title: '警察官職務執行法の一部を改正する法律案' });
      const nation = matter({ ...san, id: 'gian:san-222-12', title: '国籍法の一部を改正する法律案' });
      const { ctx } = setup(
        [hosei, police, nation],
        [
          other('pubcomment:1', '児童手当システムに関して内閣総理大臣が定める機能要件の標準の一部を改正する告示（案）に関する御意見の募集について'),
          other('kakugi:1', '第221回国会の衆議院及び参議院において採択された「法務局の増員に関する請願」外571件の処理について')
        ]
      );
      for (const w of ['内閣提出の', '内閣が提出した', '内閣が決めた']) {
        expect(added(`${w}警察官職務執行法の改正案をウォッチして`, ctx()), w).toBe(police.id);
        expect(watchAnswer(`${w}警察官職務執行法の改正案は、その後どうなった？`, ctx())?.text, w).toContain('「警察官職務執行法の一部を改正する法律案」は、いま「国会審議」の段階です。');
      }
      for (const w of ['参議院議員提出の', '参議院議員が提出した', '参議院議員が国会に出した']) {
        expect(added(`${w}国籍法の改正案が成立したら教えて`, ctx()), w).toBe(nation.id);
        expect(watchAnswer(`${w}国籍法の改正案は、その後どうなった？`, ctx())?.text, w).toContain('「国籍法の一部を改正する法律案」は、いま「国会審議」の段階です。');
      }
    });

    it('「…の法案」なら、ほかの出し手の法案の題のほうが似ていても、その出し手の法案。どの改正案にもある「一部を改正する」だけでは、どの法案とも決めない', () => {
      const tax = matter({ ...kaku, id: 'gian:kaku-222-1', title: '租税及び社会保険料による負担の軽減のための飲食料品に係る消費税率の臨時的な引下げ及び就業者負担軽減支援金の支給に関する法律案' });
      const life = matter({ ...san, id: 'gian:san-222-8', title: '生活負担軽減給付等の実施等のために講ずべき措置に関する法律案' });
      const nation = matter({ ...san, id: 'gian:san-222-12', title: '国籍法の一部を改正する法律案' });
      const plan = matter({ ...hosei, id: 'm:energy', title: 'エネルギー基本計画の見直し' });
      const energy = matter({ ...kaku, id: 'gian:kaku-222-13', title: '独立行政法人エネルギー・金属鉱物資源機構法の一部を改正する法律案' });
      const { ctx } = setup([tax, life, nation, energy, plan]);
      for (const w of ['参議院議員が提出した', '参議院議員提出の']) {
        expect(added(`${w}負担軽減の法案をウォッチして`, ctx()), w).toBe(life.id);
        expect(watchAnswer(`${w}負担軽減の法案は、その後どうなった？`, ctx())?.text, w).toContain(`「${life.title}」`);
        expect(added(`${w}国籍法の一部を改正する法律案をウォッチして`, ctx()), w).toBe(nation.id);
      }
      expect(added('内閣が提出した負担軽減の法案をウォッチして', ctx())).toBe(tax.id);
      for (const q of ['参議院議員提出の一部を改正する法律案をウォッチして', '参議院議員提出の法律の一部を改正する法律案をウォッチして']) expect(added(q, ctx()), q).toBeNull();
      // 「法案」と言わなければ、法案とは決めない（計画の見直しは、法案でない案件）
      expect(added('内閣が決めたエネルギーの法案をウォッチして', ctx())).toBe(energy.id);
      expect(added('内閣が決めたエネルギーの見直しをウォッチして', ctx())).toBe(plan.id);
    });

    it('案件のファイルを待っている・読めなかったときは、出し手のことばを除いた名前ではさがさない（動き1件だけの代わりで答えない）', () => {
      const bill = update({ id: kaku.id, date: '2026-11-06', type: 'law', sourceId: 'shugiin', ministry: '内閣提出の法案', title: TITLE, stage: { steps: LAW, index: 2, label: '衆議院で審議中' } });
      const s = setup([hosei, kaku], [bill]);
      expect(added('内閣提出の消費税の引き下げ法案をウォッチして', s.ctx())).toBe(kaku.id);
      for (const late of [{ waiting: [DATA_FILES.matters] }, { missing: [{ path: DATA_FILES.matters, kind: 'failed' as const, reason: LOAD_TEXT.slow }] }]) {
        const model = buildModel({ ...s.model.data, matters: { generatedAt: '', items: [] }, ...late });
        const ctx = { ...s.ctx(), model };
        expect(added('内閣提出の消費税の引き下げ法案をウォッチして', ctx)).toBeNull();
        expect(watchAnswer('内閣提出の消費税の引き下げ法案は、その後どうなった？', ctx)).toBeNull();
      }
    });

    it('発表どうしは、これまでどおり：発表元が内閣府のものは「内閣府の」で決まり、決まらなければ並べる', () => {
      const name = '物価高への対応の補助金について';
      const from = (id: string, ministry: string, title = name) => update({ id, date: '2026-11-20', type: 'news', ministry, title, stage: { steps: ['意見募集', '結果'], index: 0, label: '意見募集' } });
      const OPEN = 'どれのことか、「政策の動き」でその項目を開いてから、もう一度聞いてください。';
      const { ctx, store } = setup([hosei], [from('mof:9', '財務省'), from('cao:9', '内閣府')]);
      expect(added(`内閣府の「${name}」をウォッチして`, ctx())).toBe('cao:9');
      expect(watchAnswer(`「${name}」をウォッチして`, ctx())?.text.split('\n').at(-1)).toBe(OPEN);
      // 「内閣」は、発表元のことを言ったとは限らないので、開いている項目が先
      store.openUpdate('mof:9');
      for (const w of ['内閣の方針で出た', '内閣が決めた']) expect(added(`${w}「${name}」をウォッチして`, ctx()), w).toBe('mof:9');
      // 同じ題の閣法と内閣府の発表は、どちらも「内閣」なので、出し手を入れる例は出さない
      const mixed = setup([hosei, kaku], [from('cao:9', '内閣府', TITLE)]);
      const a = watchAnswer(`「${TITLE}」をウォッチして`, mixed.ctx())?.text.split('\n') ?? [];
      expect(a.slice(1)).toEqual(['・内閣提出の法案：いまは「国会審議」の段階です。', expect.stringMatching(/^・内閣府：/), OPEN]);
      // 内閣府の発表は、「内閣提出の…法案」ではない
      const only = setup([hosei], [from('cao:9', '内閣府', TITLE)]);
      expect(added('消費税の引き下げ法案をウォッチして', only.ctx())).toBe('cao:9');
      expect(added('内閣提出の消費税の引き下げ法案をウォッチして', only.ctx())).toBeNull();
    });
  });

  it('ありふれたことば（「法律の改正案」）だけでは、どの案件とも決めない', () => {
    const { ctx } = setup();
    expect(watchAnswer('法律の改正案は、その後どうなった？', ctx())).toBeNull();
    expect(watchAnswer('予算は、その後どうなった？', ctx())).toBeNull();
  });

  it('matters.json が無いときは、段階の付いた動きから組み立てた案件で答える', () => {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') };
    const model = makeModel({ updates: { generatedAt: '2026-12-01T21:00:00.000Z', items: updates } });
    expect(model.data.matters.items).toEqual([]);
    expect(model.matters.length).toBeGreaterThan(0);
    const store = new AppStore(model, env);
    const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY });
    const a = watchAnswer('商法の改正案は、その後どうなった？', ctx());
    expect(a?.text).toContain('「商法及び国際海上物品運送法の一部を改正する法律案」は、いま「参議院で審議中」の段階です。');
    expect(a?.text).toContain('・11月16日（月） 参議院で審議中');
    expect(a?.text).toContain('この案件の未定の点は、まだ整理されていません。');
    expect(a?.text).toContain('次の段階：成立（時期は未記録）');
    const b = watchAnswer('令和8年度の第2次補正予算が決まったら教えて', ctx());
    expect(b?.effects).toEqual([{ kind: 'watch-matter', id: 'curated:hosei2' }]);
  });

  it('「〜をウォッチして」「ウォッチに足して」：その案件を足す。「この件」は開いている項目', () => {
    const { ask, store } = setup();
    const a = ask('第2次補正予算をウォッチして');
    expect(a.effects).toEqual([{ kind: 'watch-matter', id: 'm:hosei2' }]);
    expect(a.text).toContain('まだ決まっていないこと\n・規模\n・財源\n');
    store.openUpdate('gian:kaku-222-21');
    const b = ask('この件をウォッチに足して');
    expect(b.effects).toEqual([{ kind: 'watch-matter', id: 'gian:kaku-222-21' }]);
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2', 'gian:kaku-222-21']);
    // 「ウォッチしている」「待ち受けている」は、頼みごとではなく、いまの中身を聞いている
    const c = ask('ウォッチしている案件は？');
    expect(c.effects).toBeUndefined();
    expect(c.text).toContain('いまウォッチしているのは、案件2件、待ち受け0件、締切0件です。');
    const d = ask('待ち受けている条件はある？');
    expect(d.effects).toBeUndefined();
    expect(d.text).toContain('いまウォッチしているのは');
  });

  it('「〜が決まったら教えて」：その案件をウォッチに足し、言われた未定の点を答える。2回目は足さない', () => {
    const { ask, store } = setup();
    const a = ask('第2次補正予算の規模が決まったら教えて');
    expect(a.effects).toEqual([{ kind: 'watch-matter', id: 'm:hosei2' }]);
    expect(a.text).toContain('ウォッチに足しました：「令和8年度 第2次補正予算」');
    expect(a.text).toContain('・規模（総額）：発表で「未定」とされている（分かる時期の目安：政府案の閣議決定のとき）');
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2']);
    expect(store.getState()).toMatchObject({ view: 'watch', reveal: { kind: 'watch', id: 'wm-m:hosei2' } });
    const b = ask('第2次補正予算が決まったら教えて');
    expect(b.effects).toBeUndefined();
    expect(b.text).toContain('すでにウォッチしています');
    expect(b.text).toContain('まだ決まっていないこと\n・規模\n・財源\n');
  });

  it('名前を言わなくても、開いている項目の未定の点を言えば、その案件のこと', () => {
    const { ask, store } = setup();
    store.openUpdate('curated:hosei2');
    const a = ask('財源が決まったら教えて');
    expect(a.effects).toEqual([{ kind: 'watch-matter', id: 'm:hosei2' }]);
    expect(a.text).toContain('・財源（国債を追加で発行するか）：発表には書かれていない');
  });

  it('未定の点は、段階の線の札と同じ短い名前でも、問いの中のことばでも分かる（いまの matters.json と同じ書き方）', () => {
    // matters.json の m:r8-hosei2 と同じ未定の点（q は長い問い、s は札の短い名前）
    const real = {
      ...hosei,
      open: [
        { q: '規模（総額）', s: '規模', at: 1, basis: 'silent' as const, by: 'curated' as const },
        { q: '政府案の閣議決定と、国会への提出の日程', s: '日程', at: 1, basis: 'said' as const, by: 'curated' as const },
        { q: 'ガソリンなど燃料油の価格を抑える措置の財源（中東情勢等対応予備費の使い方）', s: '燃料油', at: 1, basis: 'silent' as const, by: 'curated' as const },
        { q: '介護報酬・障害福祉報酬の改定', s: '報酬改定', at: 1, basis: 'silent' as const, by: 'curated' as const }
      ]
    };
    const opened = setup([real]);
    opened.store.openUpdate('curated:hosei2');
    for (const [q, point] of [
      ['日程が決まったら教えて', '・政府案の閣議決定と、国会への提出の日程：'],
      ['燃料油が決まったら教えて', '・ガソリンなど燃料油の価格を抑える措置の財源'],
      ['報酬改定が決まったら教えて', '・介護報酬・障害福祉報酬の改定：'],
      ['介護報酬が決まったら知らせて', '・介護報酬・障害福祉報酬の改定：']
    ] as const) {
      const a = opened.ask(q);
      expect(a.text, q).toContain(point);
      expect(a.text, q).not.toContain('どの案件のことか');
      opened.store.openUpdate('curated:hosei2');
    }
    expect(opened.store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2']);
    // 何も開いていなくても、案件の名前と点の短い名前で、その点だけを答える
    const plain = setup([real]);
    const b = plain.ask('第2次補正予算の燃料油が決まったら教えて');
    expect(b.effects).toEqual([{ kind: 'watch-matter', id: 'm:hosei2' }]);
    expect(b.text).toContain('・ガソリンなど燃料油の価格を抑える措置の財源');
    expect(b.text).not.toContain('日程');
    expect(b.text).not.toContain('まだ決まっていないこと');
    // 名前も開いている項目もなくても、その点を持つ案件が1つだけなら、その案件のこと
    const bare = setup([real]);
    const c = bare.ask('燃料油が決まったら教えて');
    expect(c.effects).toEqual([{ kind: 'watch-matter', id: 'm:hosei2' }]);
    expect(c.text).toContain('・ガソリンなど燃料油の価格を抑える措置の財源');
    // 2回目に、点を言わずに聞けば、札と同じ短い名前で並べる（名前の中にも「、」があるので、1行に1つ）
    expect(plain.ask('第2次補正予算が決まったら教えて').text).toContain('まだ決まっていないこと\n・規模\n・日程\n・燃料油\n・報酬改定\n');
  });

  it('どの案件か分からないときは、そう答えて何もしない', () => {
    const { ask, store } = setup();
    const a = ask('コーヒー豆の値段が決まったら教えて');
    expect(a.text).toContain('どの案件のことか、分かりませんでした。');
    expect(a.effects).toBeUndefined();
    expect(store.getState().watch.matters).toEqual([]);
  });

  it('ことばだけを並べた「〜が決まったら教えて」は、どのつなぎのことばでも同じ答え（案件の名前とみなす）。「〜が出たら教えて」なら、どれも待ち受けに足す', () => {
    const spellings = ['AIとDX', 'AI、DX', 'AI,DX', 'AI&DX', 'AI & DX', 'AI/DX', 'AI / DX', 'AIまたはDX', 'AI もしくは DX', 'AI とDX', 'AI& DX'];
    for (const p of spellings) {
      const { ask, store } = setup();
      const set = ask(`${p}が決まったら教えて`);
      expect(set.text, p).toBe('どの案件のことか、分かりませんでした。案件の名前を入れるか、「政策の動き」で項目を開いてから、もう一度聞いてください。');
      expect(set.effects, p).toBeUndefined();
      expect(store.getState().watch.conds, p).toEqual([]);
      expect(store.getState().watch.matters, p).toEqual([]);
      // 「出たら」なら、条件として待ち受ける（ことばは、どれも「AI」か「DX」）
      const stand = ask(`${p}が出たら教えて`);
      expect(stand.text, p).toContain(`待ち受けに足しました：「${p}」`);
      expect(stand.text, p).toContain('・ことば：AI か DX');
      expect(store.getState().watch.conds.map(c => wordSets(c)), p).toEqual([[['AI', 'DX']]]);
    }
    // ことばの一部の「&」（「R&D」）も、ことばだけなら案件の名前とみなす
    expect(setup().ask('R&Dが決まったら教えて').text).toContain('どの案件のことか、分かりませんでした。');
    // 種類を読んだもの（「AI&DXの補助金」）は、つなぎのことばが何でも、待ち受けに足す
    for (const p of ['AIとDXの補助金', 'AI&DXの補助金', 'AI/DXの補助金']) expect(setup().ask(`${p}が決まったら教えて`).text, p).toContain(`待ち受けに足しました：「${p}」`);
  });

  it('種類やありふれたことばだけが題と重なる「〜の補助金・給付・法律が決まったら教えて」は、その案件を足さず、待ち受けに足す。名前の字が重なれば、その案件', () => {
    // 実データにある題と同じ形の案件：題の終わりが「補助金」「法律案」「法律」、動きの題に「の給付金」
    const inpit = matter({ id: 'jgrants:inpit', title: '【令和9年度・第1回】INPIT外国出願補助金' });
    const senkyo = matter({ id: 'gian:senkyo', title: '現行の衆議院選挙制度の見直しのための公職選挙法の一部を改正する等の法律案' });
    const kanen = matter({ id: 'gian:kanen', title: '特定B型肝炎ウイルス感染者給付金等の支給に関する特別措置法の一部を改正する法律', updateIds: ['gian:kanen-u'] });
    const kanenUp = update({ id: 'gian:kanen-u', date: '2026-11-20', type: 'law', title: 'B型肝炎の給付金、請求できる期限を延ばす改正法が公布' });
    const ms = [hosei, inpit, senkyo, kanen];
    for (const p of ['AIの補助金', '省エネの補助金', '省エネ補助金', 'AI&DXの補助金', '中小企業の補助金', '子育ての給付', '子育て給付', 'AIの法律', '税の法律']) {
      const { ask, store } = setup(ms, [kanenUp]);
      const a = ask(`${p}が決まったら教えて`);
      expect(a.text.split('\n')[0], p).toBe(`待ち受けに足しました：「${p}」`);
      expect(store.getState().watch.matters, p).toEqual([]);
      expect(store.getState().watch.conds.map(c => c.q), p).toEqual([p]);
    }
    // 名前の字（種類・対象・地域として読まなかったことば）が重なれば、その案件。「外国出願補助金」は、待ち受けの読み方が「補助金」を
    // 種類として外すので、重なるのは「外国出願」。「…感染者給付金」の「給付金」は語の中に残るが、語の終わりの種類のことばなので名前の字にしない
    for (const [p, m] of [
      ['INPIT外国出願補助金', inpit],
      ['外国出願補助金', inpit],
      ['公職選挙法の改正', senkyo],
      ['B型肝炎の給付金', kanen],
      ['特定B型肝炎ウイルス感染者給付金', kanen],
      ['第2次補正予算', hosei]
    ] as const) {
      const a = setup(ms, [kanenUp]).ask(`${p}が決まったら教えて`);
      expect(a.effects, p).toEqual([{ kind: 'watch-matter', id: m.id }]);
      expect(a.text.split('\n')[0], p).toBe(`ウォッチに足しました：「${m.title}」`);
    }
    // 「その後どうなった？」も、同じ見方（ありふれたことばの「改正案」は、名前の字が重なる語があるときだけ足す）
    const { ctx } = setup(ms, [kanenUp]);
    expect(watchAnswer('商法の改正案は、その後どうなった？', ctx())?.text).toContain('いま「参議院で審議中」の段階です。');
    expect(watchAnswer('B型肝炎の給付金は、その後どうなった？', ctx())?.text).toContain(`「${kanen.title}」は、いま`);
    expect(watchAnswer('子育ての給付は、その後どうなった？', ctx())).toBeNull();
  });

  it('ふつうのことば（支援・対策・推進・決定）、語の途中から始まる並び（化対策・法改正・者給付金）、話題の無い重なりだけでは、案件を足さない。名前で言えば、その案件', () => {
    // 実データにある題と同じ題の案件（以前の答えは、それぞれ、この案件を足していた）
    const t = (id: string, title: string) => matter({ id, title });
    const kanen = t('gian:kanen', '特定B型肝炎ウイルス感染者給付金等の支給に関する特別措置法の一部を改正する法律');
    const senkyo = t('gian:senkyo', '現行の衆議院選挙制度の見直しのための公職選挙法の一部を改正する等の法律案');
    const inpit = t('jgrants:inpit', '【令和9年度・第1回】INPIT外国出願補助金');
    const jido = t('gian:jido', '特別児童扶養手当等の支給に関する法律の一部を改正する法律案');
    const shohi = t('gian:shohi', '消費税の税率を当分の間の措置として引き下げる等のために講ずべき措置に関する法律案');
    const r9 = t('m:r9', '令和9年度予算');
    const ms = [
      hosei,
      kanen,
      senkyo,
      inpit,
      jido,
      shohi,
      r9,
      t('mhlw:josei', '第5回 困難な問題を抱える女性への支援に関する検討会を開催いたします'),
      t('env:ondanka', '地球温暖化対策の推進に関する法律に基づく温室効果ガス排出量算定・報告・公表制度における令和6年度温室効果ガス排出量の集計結果の公表について'),
      t('mof:gaitame', '外為法改正に伴う各種資料の公表について（ガイドライン・事前届出に係る添付書類）'),
      t('gian:sports', 'スポーツ競技不正対策の推進に関する法律案'),
      t('nta:shurui', '酒類事業者向け補助金の第6期採択事業者の決定'),
      t('gian:jogmec', '独立行政法人エネルギー・金属鉱物資源機構法の一部を改正する法律案'),
      t('mhlw:roudou', '労働安全衛生法及び作業環境測定法の一部を改正する法律の一部の施行に伴う関係省令の整備等に関する省令の一部を改正する省令案に関する御意見の募集について'),
      t('mhlw:kakutei', '「確定拠出年金制度について」及び「確定給付企業年金制度について」の一部改正案に関する御意見募集（パブリックコメント）について')
    ];
    const phrases = ['子育ての支援', '中小企業の支援', '農業の支援', '少子化対策', '高齢者給付金', '低所得者給付金', '民法改正案', '入管法改正案', '労働基準法改正案', '労働基準法の改正案', 'AIの見直し', 'DXの推進', 'AIの決定', '省エネの法律'];
    for (const p of phrases) {
      const { ask, store } = setup(ms);
      const a = ask(`${p}が決まったら教えて`);
      expect(a.text.split('\n')[0], p).toMatch(new RegExp(`^(待ち受けに足しました：「${p}」|どの案件のことか、分かりませんでした。)`));
      expect(store.getState().watch.matters, p).toEqual([]);
    }
    // 「その後どうなった？」も、同じ見方（どの案件とも決めない）
    const { ctx } = setup(ms);
    for (const p of ['子育ての支援', '少子化対策', '民法改正案', 'AIの見直し']) expect(watchAnswer(`${p}は、その後どうなった？`, ctx()), p).toBeNull();
    // 名前で言えば、その案件（「商法の改正案」は、段階の付いた動きの案件）
    for (const [p, title] of [
      ['商法の改正案', '商法及び国際海上物品運送法の一部を改正する法律案'],
      ['公職選挙法の改正', senkyo.title],
      ['B型肝炎の給付金', kanen.title],
      ['外国出願補助金', inpit.title],
      ['児童扶養手当', jido.title],
      ['消費税の引き下げ', shohi.title],
      ['9年度予算', r9.title],
      ['補正予算', hosei.title]
    ] as const) {
      const { ask, store } = setup(ms);
      expect(ask(`${p}が決まったら教えて`).text.split('\n')[0], p).toBe(`ウォッチに足しました：「${title}」`);
      expect(store.getState().watch.matters, p).toHaveLength(1);
    }
  });

  describe('手続きや段階のことばだけの「〜が決まったら教えて」と、かっこ書きのある名前', () => {
    // 実データにある題と同じ形の案件と動き（以前の答えは、手続きのことばが題に入っている案件を、どれか1つ足していた）
    const t = (id: string, title: string, more: Partial<Matter> = {}) => matter({ id, title, ...more });
    const PC = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
    const procUps = [
      update({ id: 'soumu:pc', date: '2026-11-30', type: 'system', title: '電気通信事業報告規則の一部を改正する省令案に対する意見募集', stage: PC, deadline: '2026-12-20' }),
      update({ id: 'mhlw:kentou', date: '2026-11-27', type: 'system', title: '妊娠・出産・産後における診療やケアの内容等に関する検討会 議論の整理', stage: { steps: ['検討', '決定', '開始'], index: 0, label: '検討' } }),
      // 補助金の公募の段階（収集システムの段階の名前：collector/src/classify.ts の STAGES.grant。「公募中」の呼び名は「公募」）
      update({ id: 'meti:shoryoku', date: '2026-11-26', type: 'grant', title: '中小企業省力化投資補助金の公募について', stage: { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' }, deadline: '2026-12-25' })
    ];
    const procMs = [
      hosei,
      t('gian:senkyo', '現行の衆議院選挙制度の見直しのための公職選挙法の一部を改正する等の法律案'),
      t('pubcomment:kakutei', '「確定拠出年金制度について」及び「確定給付企業年金制度について」の一部改正案に関する御意見募集（パブリックコメント）について'),
      t('mhlw:chingin', '中央最低賃金審議会 目安に関する小委員会'),
      t('cao:shiko', '民法等の一部を改正する法律の施行期日を定める政令'),
      t('meti:koubo', '省エネ設備導入補助金の公募開始について'),
      t('meti:saitaku', 'ものづくり補助金の採択結果'),
      t('cao:kihon', '令和9年度予算編成の基本方針'),
      t('cas:kakugi', '経済対策を閣議決定'),
      t('gian:kensho', '新型コロナウイルス感染症対策検証委員会等の設置等に関する法律案')
    ];
    const PROCESS = ['見直し', '意見募集', 'パブリックコメント', '検討会', '審議会', '施行期日', '公募開始', '採択結果', '基本方針', '閣議決定', '委員会の日程'];

    it('手続きや段階のことばだけなら、どの案件にもせず、そのことばで待ち受ける。そう言う（未定の点の名前からも案件を決めない）', () => {
      for (const p of PROCESS) {
        const { ctx } = setup(procMs, procUps);
        const a = watchAnswer(`${p}が決まったら教えて`, ctx());
        const lines = a?.text.split('\n') ?? [];
        expect(lines.slice(0, 2), p).toEqual([`待ち受けに足しました：「${p}」`, PROCESS_ONLY_LINE]);
        expect(a?.effects?.map(e => e.kind), p).toEqual(['add-condition']);
      }
      // ストアに入れても、ウォッチの案件は増えない
      const { ask, store } = setup(procMs, procUps);
      ask('閣議決定が決まったら教えて');
      expect(store.getState().watch.matters).toEqual([]);
      expect(store.getState().watch.conds.map(c => c.q)).toEqual(['閣議決定']);
    });

    it('手続きのことばと、案件の名前の字があれば、これまでどおり、その案件', () => {
      for (const [p, id] of [
        ['公職選挙法の見直し', 'gian:senkyo'],
        ['最低賃金審議会', 'mhlw:chingin'],
        ['感染症対策検証委員会の日程', 'gian:kensho'],
        ['電気通信事業報告規則の意見募集', 'soumu:pc'],
        ['予算編成の基本方針', 'cao:kihon']
      ] as const) {
        const a = watchAnswer(`${p}が決まったら教えて`, setup(procMs, procUps).ctx());
        expect(a?.effects, p).toEqual([{ kind: 'watch-matter', id }]);
        expect(a?.text, p).not.toContain(PROCESS_ONLY_LINE);
      }
    });

    it('「、」で区切った名前は、区切ったまま2つの語として読む（「医薬品、医療機器」は、両方の語を題に持つ医療機器の意見募集。「医薬品」だけの会議の発表ではない）', () => {
      const ms = [
        hosei,
        t('mhlw:ich', '医薬品規制調和国際会議（ICH）が開催されました'),
        t('pubcomment:kiki', '医薬品、医療機器等の品質、有効性及び安全性の確保等に関する法律に基づき指定する医療機器の一部を改正する件（案）に係る御意見の募集について')
      ];
      for (const p of ['医薬品、医療機器', '医薬品、医療機器の改正']) {
        expect(watchAnswer(`${p}が決まったら教えて`, setup(ms).ctx())?.effects, p).toEqual([{ kind: 'watch-matter', id: 'pubcomment:kiki' }]);
      }
    });

    it('かっこ書きを除くと同じ題が2つ以上：かっこ書きまで言えば、その案件。言わなければ、どれとも決めず、そう言う（題を並べる）', () => {
      const f4 = t('m:frontier4', 'フロンティアAI技術及び産業に関する検討会（第4回）');
      const f3 = t('m:frontier3', 'フロンティアAI技術及び産業に関する検討会（第3回）');
      const ro = t('m:nenkin-ro', '年金生活者支援給付金（老齢）');
      const sho = t('m:nenkin-sho', '年金生活者支援給付金（障害）');
      const ms = [hosei, f4, f3, ro, sho];
      for (const [p, m] of [
        ['フロンティアAI技術及び産業に関する検討会（第4回）', f4],
        ['フロンティアAI技術及び産業に関する検討会（第3回）', f3],
        ['フロンティアAI技術及び産業に関する検討会(第3回)', f3],
        ['年金生活者支援給付金（老齢）', ro],
        ['年金生活者支援給付金（障害）', sho]
      ] as const) {
        expect(watchAnswer(`${p}が決まったら教えて`, setup(ms).ctx())?.effects, p).toEqual([{ kind: 'watch-matter', id: m.id }]);
      }
      // 言い方の例は、並べた題のはじめのもののかっこ書き（年金の題に「（第4回）」の例は出さない）
      for (const [p, two, eg] of [
        ['フロンティアAI技術及び産業に関する検討会', [f4, f3], '（第4回）'],
        ['年金生活者支援給付金', [ro, sho], '（老齢）']
      ] as const) {
        const { ctx, store } = setup(ms);
        const a = watchAnswer(`${p}が決まったら教えて`, ctx());
        expect(a?.effects, p).toBeUndefined();
        expect(a?.text.split('\n'), p).toEqual([
          `「${p}」に当たる案件が、2件あります（かっこの中だけがちがいます）。どれのことか決められないので、ウォッチには足していません。`,
          ...two.map(m => `・「${m.title}」`),
          `かっこの中まで入れて（「…${eg}」のように）、もう一度聞いてください。`
        ]);
        expect(store.getState().watch.matters, p).toEqual([]);
      }
    });

    it('同じ件の知らせ（e-Gov の意見募集と、省庁の発表。題も同じ）は、2つの案件と数えない：聞き返さずに、1つを足す。開いているものがあれば、それ', () => {
      const TITLE = '住民基本台帳法施行令等の一部を改正する政令（案）に対する意見募集';
      const EGOV = 'https://public-comment.e-gov.go.jp/servlet/Public?id=145210811';
      const SOUMU = 'https://www.soumu.go.jp/menu_news/s-news/01gyosei02.html';
      const notice = (id: string, own: { name: string; url: string }, other: { name: string; url: string }) =>
        update({ id, date: '2026-11-30', deadline: '2027-01-18', type: 'system', title: TITLE, stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' }, links: [own, { ...other, name: `${other.name}${TWIN_MARK}` }] });
      const egov = { name: 'e-Gov パブリック・コメント', url: EGOV };
      const soumu = { name: '総務省', url: SOUMU };
      const two = [notice('pubcomment:145210811', egov, soumu), notice('soumu:357aa0d723b0', soumu, egov)];
      const { ctx, store } = setup([hosei], two);
      for (const q of [`「${TITLE}」をウォッチして`, `${TITLE}が決まったら教えて`, `${TITLE.replace(/（案）/, '')}が決まったら教えて`]) {
        const a = watchAnswer(q, ctx());
        expect(a?.text, q).not.toContain('2件あります');
        expect(a?.effects, q).toEqual([{ kind: 'watch-matter', id: two[0]!.id }]);
      }
      // 開いている知らせがあれば、そちら
      store.openUpdate(two[1]!.id);
      expect(watchAnswer(`「${TITLE}」をウォッチして`, ctx())?.effects).toEqual([{ kind: 'watch-matter', id: two[1]!.id }]);
      // たがいのリンクの無い、題だけが同じ2つの発表は、これまでどおり、どれのことかを聞く
      const apart = setup([hosei], two.map(u => ({ ...u, links: u.links!.slice(0, 1) })));
      const b = watchAnswer(`「${TITLE}」をウォッチして`, apart.ctx());
      expect(b?.text).toContain('2件あります');
      expect(b?.effects).toBeUndefined();
    });

    it('かっこ書きを除いた題が、ほかのどの題とも同じでなければ、かっこ書きを言っても言わなくても、その案件', () => {
      const ho = t('m:hoso', '放送システム委員会報告（案）');
      const bcp = t('m:bcp', '政府業務継続計画（首都直下地震対策）');
      const ro = t('m:nenkin-ro', '年金生活者支援給付金（老齢）');
      const ms = [hosei, ho, bcp, ro];
      for (const [p, m] of [
        ['放送システム委員会報告（案）', ho],
        ['放送システム委員会報告', ho],
        ['政府業務継続計画（首都直下地震対策）', bcp],
        ['政府業務継続計画', bcp],
        ['年金生活者支援給付金（老齢）', ro],
        ['年金生活者支援給付金', ro]
      ] as const) {
        expect(watchAnswer(`${p}が決まったら教えて`, setup(ms).ctx())?.effects, p).toEqual([{ kind: 'watch-matter', id: m.id }]);
      }
    });
  });

  it('「〜が出たら教えて」：条件にして待ち受ける。近い条件がすでにあれば、足さずにそれを使う', () => {
    const { ask, store } = setup();
    const a = ask('省エネの補助金が出たら教えて');
    expect(a.text).toContain('待ち受けに足しました：「省エネの補助金」');
    expect(a.text).toContain('・種類：補助金・助成金');
    expect(a.text).toContain('・ことば：省エネ');
    expect(a.text).toContain('・地域：全国');
    expect(a.text).toMatch(/^条件に合うものが、いま1件あります。\n・中小企業の省エネルギー設備導入支援（省エネ補助金）$/m);
    expect(a.effects?.[0]?.kind).toBe('add-condition');
    const id = store.getState().watch.conds[0]?.id;
    expect(store.getState()).toMatchObject({ view: 'watch', reveal: { kind: 'watch', id: `ws-${id}` } });
    const b = ask('省エネの補助金を待ち受けたい');
    expect(b.text).toContain('すでに、近い条件で待ち受けています：「省エネの補助金」');
    expect(b.effects).toBeUndefined();
    expect(store.getState().watch.conds).toHaveLength(1);
    // 地域や対象だけがちがう条件は、近い条件として使わず、別に足す
    const c = ask('東京都の省エネの補助金が出たら教えて');
    expect(c.text).toContain('待ち受けに足しました：「東京都の省エネの補助金」');
    const d = ask('大阪府の省エネの補助金が出たら教えて');
    expect(d.text).toContain('待ち受けに足しました：「大阪府の省エネの補助金」');
    expect(store.getState().watch.conds.map(x => x.q)).toEqual(['大阪府の省エネの補助金', '東京都の省エネの補助金', '省エネの補助金']);
    // 合うものがまだ無い条件も、待ち受けられる
    expect(ask('半導体の補助金が出たら知らせて').text).toContain('条件に合う補助金や制度が出たら、ウォッチとホームに出します。');
  });

  it('都道府県を変えたあとで、同じことばで頼んだら、前のものと入れかえて、そう言う', () => {
    const { ask, store } = setup();
    store.setProfileField('pref', '東京都');
    ask('省エネの補助金が出たら教えて');
    ask('半導体の補助金が出たら教えて');
    store.setProfileField('pref', '大阪府');
    const a = ask('省エネの補助金が出たら教えて');
    expect(a.text).toContain('待ち受けの条件を入れかえました：「省エネの補助金」');
    expect(a.text).toContain('・地域：大阪府（マイページから）');
    expect(store.getState().watch.conds.map(c => [c.q, c.area])).toEqual([
      ['半導体の補助金', ['東京都（マイページから）']],
      ['省エネの補助金', ['大阪府（マイページから）']]
    ]);
    expect(ask('省エネの補助金が出たら教えて').text).toContain('すでに、近い条件で待ち受けています：「省エネの補助金」');
  });

  it('待ち受けが足せる数まで来ていたら、足さずに、そう言う。すでにあるものは、いつもどおり答える', () => {
    const { ask, store } = setup();
    for (let i = 0; i < STANDS_MAX; i++) store.addCondition(readCond(`語${i}の補助金`));
    const a = ask('省エネの補助金が出たら教えて');
    expect(a).toMatchObject({ text: '待ち受けは100件までです。ウォッチで、どれかを外してから、もう一度聞いてください。', action: { run: { kind: 'watch', target: 'w-stand' } } });
    expect(a.effects).toBeUndefined();
    expect(store.getState().watch.conds).toHaveLength(STANDS_MAX);
    expect(ask('語3の補助金が出たら教えて').text).toContain('すでに、近い条件で待ち受けています：「語3の補助金」');
  });

  it('種類や地域のほかに残ったことばも条件に入れて、そう言う。前の読み方で保存した近い条件なら、ちがいを言う', () => {
    const { ask, store } = setup();
    const a = ask('建築の補助金が出たら教えて');
    expect(a.text).toContain('待ち受けに足しました：「建築の補助金」');
    expect(a.text).toContain('・ことば：建築');
    expect(store.getState().watch.conds[0]).toMatchObject({ q: '建築の補助金', kind: ['補助金・助成金'], words: ['建築'] });
    // 前の読み方で「建築」を捨てて保存した条件（書きかえない）。もう一度頼まれたら、その条件を使い、「建築」が入っていないと言う
    const other = setup();
    other.store.addCondition({ id: 'sold', q: '建築の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] });
    const b = other.ask('建築の補助金が出たら教えて');
    expect(b.text).toContain('すでに、近い条件で待ち受けています：「建築の補助金」');
    expect(b.text).not.toContain('・ことば：');
    // 入れ直すと、いまのデータでは合うものが無くなる（いまの条件には合うものがある）ので、入れ直すようには言わない
    expect(b.text).toContain('「建築」は、この条件に入っていません。入れたことばのとおりの条件に合うものは、いまはありません。');
    expect(b.text).not.toContain('入れ直して');
    expect(other.store.getState().watch.conds).toEqual([{ id: 'sold', q: '建築の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'], shown: expect.anything() }]);
    // 入れ直しても合うものがあるなら、入れ直し方を言う
    const third = setup();
    third.store.addCondition({ id: 'sold2', q: '省エネの補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] });
    expect(third.ask('省エネの補助金が出たら教えて').text).toContain('「省エネ」は、この条件に入っていません。入れたことばのとおりにするには、この待ち受けをやめて、入れ直してください。');
  });

  it('前の読み方で保存した、対象と並べたことばのある近い条件（「法人や個人の補助金」）には、入れ直すようには言わない。「いまはありません」は、並べたことばを除いた条件に合うものが無いときだけ（ウォッチの札と同じ一言）', () => {
    const n = (q: string, m: ReturnType<typeof setup>['model']) => hitsOf(readCond(q), m.watchIndex, TODAY, m.themeName).length;
    // 前の読み方は、どちらも種類だけ（「個人」を対象として読まず、「法人」「蓄電池」も捨てた）
    const legacy = (id: string, q: string) => ({ id, q, kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] });
    // 対象「個人」だけの条件に合うものがある：ちがいだけを言う
    const a = setup();
    a.store.addCondition(legacy('sn1', '法人や個人の補助金'));
    expect(n('個人向けの補助金', a.model)).toBeGreaterThan(0);
    const at = a.ask('法人や個人の補助金が出たら教えて').text;
    expect(at).toContain('すでに、近い条件で待ち受けています：「法人や個人の補助金」');
    expect(at.split('\n')).toContain('「個人」は、この条件に入っていません。');
    expect(at).not.toMatch(/入れ直|いまはありません/);
    // 入れたことば「蓄電池」と対象「個人」の条件には合うものが無く、札には合うものがある：それは言う。入れ直すようには言わない
    const b = setup();
    b.store.addCondition(legacy('sn2', '蓄電池の法人や個人の補助金'));
    expect(n('個人向けの蓄電池の補助金', b.model)).toBe(0);
    expect(n('補助金', b.model)).toBeGreaterThan(0);
    const bt = b.ask('蓄電池の法人や個人の補助金が出たら教えて').text;
    expect(bt.split('\n')).toContain('「個人」「蓄電池」は、この条件に入っていません。入れたことばのとおりの条件に合うものは、いまはありません。');
    expect(bt).not.toMatch(/入れ直/);
  });

  it('地域だけを言ったときは、待ち受けに足さず、何が要るかを言う', () => {
    const { ask, store } = setup();
    expect(ask('東京都が出たら教えて').text).toContain('「東京都」は地域だけなので、待ち受けにできません。');
    expect(ask('全国の新しいものが出たら教えて').text).toContain('地域だけなので');
    expect(store.getState().watch.conds).toEqual([]);
  });

  it('ことばの組は、ウォッチの札と同じに言う。だれ向けかが書かれていないものも合えば、その数も言う', () => {
    const { ask } = setup();
    expect(ask('建築のDXの補助金が出たら教えて').text).toContain('・ことば：建築、DX（どれも題にあるものだけ）');
    expect(ask('再エネと脱炭素の補助金が出たら教えて').text).toContain('・ことば：再エネ か 脱炭素');
    const npo = ask('NPO向けの省エネの補助金が出たら教えて').text;
    expect(npo).toContain('・対象：NPO');
    expect(npo).toContain('条件に合うものが、いま1件あります。\n・中小企業の省エネルギー設備導入支援（省エネ補助金）');
    expect(npo).toContain('どれも、だれ向けかがデータに書かれていません。');
  });

  it('何にも合わないときは、合わないわけになっていることばと、はずしたときの数を、ウォッチの行と同じことばで言い、はずし方も言う', () => {
    const { ask, model, store } = setup();
    const n = (q: string) => hitsOf(readCond(q), model.watchIndex, TODAY, model.themeName).length;
    const a = ask('蓄電池の補助金が出たら教えて').text;
    const saved = store.getState().watch.conds[0]!;
    const line = wordMissText(wordGroupFacts(saved, model.watchIndex, TODAY, model.themeName)[0]!);
    expect(line).toBe(`題に「蓄電池」があるものは、いまはありません（ほかの条件に合うものは${n('補助金')}件）`);
    expect(n('補助金')).toBeGreaterThan(0);
    expect(a.split('\n')).toContain(`${line}。`);
    // ボタンは、ウォッチの行にある名前で言う（その行には、待ち受けごと外す「外す」もある）
    expect(a).toContain(`ウォッチのこの待ち受けの「${wordMissDropName(['蓄電池'])}」を押すと、このことばを外せます。`);
    // はずすようにすすめはしない。出たら知らせる約束は、これまでどおり
    expect(a).not.toMatch(/はずしてください|入れ直/);
    expect(a).toContain('条件に合う補助金や制度が出たら、ウォッチとホームに出します。');
    // 題にはあることば（法律案の題の「商法」）でも、ほかの条件に合うものの題に無ければ、そう言う
    const law = ask('商法の補助金が出たら教えて').text;
    expect(law.split('\n')).toContain(`ほかの条件に合う${n('補助金')}件の題には、「商法」がありません。`);
    expect(law).toContain(`「${wordMissDropName(['商法'])}」を押すと`);
    // 合わないわけになっていることばが2つなら、1つずつのボタンがあることを言う
    const two = ask('省エネの「受付」の補助金が出たら教えて').text;
    expect(two).toContain(`ウォッチのこの待ち受けの「${wordMissDropName(['…'])}」のボタンで、ことばを1つずつ外せます。`);
    // ことばのほかに条件が無ければ、数もはずし方も言わない
    const b = ask('コーヒー豆が出たら教えて').text;
    expect(b).toContain('題に「コーヒー豆」があるものは、いまはありません。');
    expect(b).not.toContain('外せます');
    // 合うものがあれば、何も足さない
    const ok = ask('省エネの補助金が出たら教えて').text;
    expect(ok).not.toContain('いまはありません');
    expect(ok).not.toContain('外せます');
  });

  it('どのことばも題にはあるのに、1つずつはずしても合うものが出ないときは、ことばをどれもはずした数と、まとめてはずすボタンのことを言う', () => {
    const { ask, model, store } = setup();
    const n = (q: string) => hitsOf(readCond(q), model.watchIndex, TODAY, model.themeName).length;
    // 題にあることばを2つ、データからさがす：補助金の題には無く、ほかの種類の題にあるもの
    const seen = (w: string) => wordGroupFacts(readCond(`${w}の補助金`), model.watchIndex, TODAY, model.themeName)[0]?.seen === true;
    const away = ['商法', '法律案', '検討会', '意見募集', '約款', '省エネ法', '宅配便', '改正'].filter(w => seen(w) && n(`${w}の補助金`) === 0);
    expect(away.length).toBeGreaterThanOrEqual(2);
    const [a, b] = away as [string, string];
    const q = `${a}の${b}の補助金`;
    expect(wordSets(readCond(q))).toEqual([[a], [b]]);
    const text = ask(`${q}が出たら教えて`).text;
    const saved = store.getState().watch.conds[0]!;
    expect(wordMissesOf(saved, model.watchIndex, TODAY, model.themeName)).toEqual({ shown: [], more: 0, whole: { words: [a, b], rest: n('補助金') } });
    expect(text.split('\n')).toContain(`ことばのほかの条件に合う${n('補助金')}件に、ことばがどれも題にあるものはありません。`);
    expect(text).toContain(`ウォッチのこの待ち受けの「${wordMissDropAllName([a, b])}」を押すと、ことばをまとめて外せます。`);
    // 1つずつはずすボタンのことは言わない（どの行も無い）。はずすようにすすめはしない。出たら知らせる約束は、これまでどおり
    expect(text).not.toMatch(/このことばを外せます|1つずつ外せます/);
    expect(text).not.toMatch(/はずしてください|入れ直/);
    expect(text).toContain('条件に合う補助金や制度が出たら、ウォッチとホームに出します。');
  });

  it('何を待つかを言っていなければ、足さずに、言い方を答える。「また出たら」「私が使える…」は、待つものの名前に入れない', () => {
    const none = setup();
    for (const q of ['何か出たら教えて', '新しい情報が出たら教えて', '何かあったら知らせて']) {
      const a = none.ask(q);
      expect(a.text, q).toBe(none.ask('待ち受けって何？').text);
      expect(a.action?.run, q).toEqual({ kind: 'watch', target: 'w-stand' });
    }
    expect(none.store.getState().watch.conds).toEqual([]);
    for (const [q, name, words] of [
      ['省エネの補助金がまた出たら教えて', '省エネの補助金', ['省エネ']],
      ['私が使える補助金が出たら教えて', '私が使える補助金', []],
      ['公募が出たら教えて', '公募', ['公募']]
    ] as const) {
      const { ask, store } = setup();
      expect(ask(q).text, q).toMatch(new RegExp(`^待ち受けに足しました：「${name}」`));
      expect(store.getState().watch.conds.map(c => c.words), q).toEqual([words]);
    }
    // 「何かあったら」：案件を開いていれば、その案件のこと
    const [shown, named] = [setup(), setup()];
    for (const { store } of [shown, named]) store.openUpdate('curated:hosei2');
    expect(shown.ask('何かあったら教えて')).toEqual(named.ask('これに動きがあったら教えて'));
    expect(shown.store.getState().watch.matters).toHaveLength(1);
  });

  it('「〜たら」のあとで別のことを聞いていれば、待つ頼みではない。「決まったら、いつか教えて」は、待つもののこと', () => {
    const { ctx, store } = setup();
    for (const q of ['補助金が出たら税金はどうなるか教えて', '就職が決まったらもらえる手当を教えて', '子どもが生まれたら必要な手続きを教えて', '補助金が出たら何に使えるか教えて']) {
      expect(watchAnswer(q, ctx()), q).toBeNull();
      expect(localAnswer(q, ctx()).effects, q).toBeUndefined();
    }
    expect(store.getState().watch.conds).toEqual([]);
    for (const q of ['省エネの補助金が出たら、いつまでか教えて', '省エネの補助金が出たら、いくらか教えて']) expect(setup().ask(q).text, q).toMatch(/^待ち受けに足しました/);
  });

  it('「出たら、うちが使えるか教えて」は、待つ頼み（使えるかは、待ち受けの札が言う）。ほかのことがもらえるかを聞いていれば、ちがう', () => {
    for (const q of ['新しい補助金が出たら、うちが使えるか教えて', '新しい補助金が出たら使えるものを教えて', '省エネの補助金が出たら、私がもらえるか教えて']) expect(setup().ask(q).text, q).toMatch(/^待ち受けに足しました/);
    for (const q of ['就職が決まったら、もらえるものを教えて', '補助金が出たら何に使えるか教えて', '補助金が出たら、いつ使えるか教えて']) expect(watchAnswer(q, setup().ctx())?.effects, q).toBeUndefined();
  });

  it('「次の公募が始まったら」「この補助金がまた出たら」を、何も開かずに頼まれたら、頼み方を答える。「次」「この制度」ということばの待ち受けにしない', () => {
    const { ask, store } = setup();
    for (const q of ['次の公募が始まったら教えて', '今度の募集が始まったら教えて', '次回の公募が出たら教えて', '次が出たら教えて', 'この補助金がまた出たら教えて', 'この制度の次の募集が始まったら教えて', 'これがまた出たら教えて']) {
      const a = ask(q);
      expect(a.text, q).toMatch(/^待ち受けは、まだ出ていない補助金や制度を、条件で待つしくみです。/);
      expect(a.action?.run, q).toEqual({ kind: 'watch', target: 'w-stand' });
    }
    for (const q of ['次の公募をウォッチして', 'この給付金をウォッチして', 'この制度の次の募集をウォッチして', 'この手当の額が変わったら教えて']) expect(ask(q).text, q).toMatch(/^どの案件のことか、分かりませんでした。/);
    // 何の締切かを言っていなければ、案件のことか分からない
    expect(ask('次の締切が決まったら教えて').text).toMatch(/^どの案件のことか、分かりませんでした。/);
    expect([store.getState().watch.matters, store.getState().watch.conds]).toEqual([[], []]);
  });

  it('待つものの名前に付いた「次の」「締切」「受付」「公募」は、題には出てこないので、条件のことばにしない', () => {
    for (const [q, name, words] of [
      ['補助金の締切をウォッチして', '補助金の締切', []],
      ['省力化補助金の次の公募が始まったら教えて', '省力化補助金の公募', ['省力化']],
      ['省エネの補助金の受付が始まったら教えて', '省エネの補助金の受付', ['省エネ']],
      ['省エネの補助金がでたらおしえて', '省エネの補助金', ['省エネ']]
    ] as const) {
      const { ask, store } = setup();
      expect(ask(q).text, q).toMatch(new RegExp(`^待ち受けに足しました：「${name}」`));
      expect(store.getState().watch.conds.map(c => c.words), q).toEqual([words]);
    }
  });

  it('「出たら」を含むだけの質問は、頼みごととして受け取らない', () => {
    const { ctx, store } = setup();
    for (const q of ['補助金が出たらどうなるの？', 'AIの補助金が出たら、申請はだれがするの？', '結果が出たら、すぐ使える？']) {
      expect(watchAnswer(q, ctx()), q).toBeNull();
      expect(localAnswer(q, ctx()).effects, q).toBeUndefined();
    }
    expect(store.getState().watch.conds).toEqual([]);
  });

  it('「締切が近いものは？」：ウォッチしている締切を近い順に。無ければ、受付中の補助金の締切の近いもの', () => {
    const { ask, store } = setup();
    const empty = ask('締切が近いものは？');
    expect(empty.text).toContain('いま、締切をウォッチしているものはありません。');
    expect(empty.text).toContain('・受付が近く終わる補助金：12月5日（土）まで');
    store.toggleDeadline('jg:j1');
    store.toggleDeadline('jg:j2');
    const a = ask('締切が近いものは？');
    expect(a.text).toContain('ウォッチしている締切は2件です。');
    expect(a.text.indexOf('受付が近く終わる補助金：12月5日（土）まで（あと3日）')).toBeLessThan(a.text.indexOf('（あと8日）'));
    expect(a.action?.run).toEqual({ kind: 'watch', target: 'w-dl' });
  });

  it('「締切が近いものは？」：締切より前に済ませる手順の期限があれば、その期限で並べ、その期限を先に言う。過ぎたら、そのこと', () => {
    // 持続化補助金（一般型 通常枠）と同じ形：申請の締切は12月15日（火）17時、事業支援計画書（様式4）の発行依頼は12月4日まで
    const tsujo = program({
      id: 'jizoku-tsujo',
      name: '小規模事業者持続化補助金（一般型 通常枠）第20回',
      kind: '補助金',
      aud: ['biz'],
      theme: 'industry',
      status: 'open',
      statusText: '受付中 ・ 2026年12月15日 17時まで（商工会・商工会議所の書類の依頼は2026年12月4日まで）',
      deadline: '2026-12-15',
      cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }]
    });
    const model = makeModel({ jgrants: { generatedAt: '2026-12-01T22:00:00.000Z', items: grants }, programs: [tsujo] });
    const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(model, env);
    store.toggleDeadline('jg:j1');
    store.toggleDeadline('prog:jizoku-tsujo');
    const ask = (q: string, today: string) => watchAnswer(q, { model, state: store.getState(), screen: '', today })!;
    const NAME = '小規模事業者持続化補助金（一般型 通常枠）第20回';
    const before = ask('締切が近いものは？', '2026-12-03').text;
    expect(before).toContain(`・${NAME}：事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）。申請の締切は12月15日（火）17時です`);
    // 締切（12月15日）ではなく、手順の期限（12月4日）で並べる
    expect(before.indexOf(NAME)).toBeLessThan(before.indexOf('中小企業の省エネルギー設備導入支援'));
    expect(before).toContain('・中小企業の省エネルギー設備導入支援（省エネ補助金）：12月10日（木）まで（あと7日）');
    expect(ask('締切が近いものは？', '2026-12-04').text).toContain(`・${NAME}：事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで。申請の締切は12月15日（火）17時です`);
    const after = ask('締切が近いものは？', '2026-12-05').text;
    expect(after).toContain(`・${NAME}：事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時まで申請できます`);
    expect(after).not.toContain('あと10日');
    // 受付中のもののあとに並べる
    expect(after.indexOf(NAME)).toBeGreaterThan(after.indexOf('中小企業の省エネルギー設備導入支援'));
    expect(ask('締切が近いものは？', '2026-12-16').text).toContain(`・${NAME}：12月15日（火）17時まで（締切を過ぎました）`);
    // 「いま何をウォッチしている？」も、同じことばで
    expect(ask('いま何をウォッチしている？', '2026-12-03').text).toContain(`・${NAME}：事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）。申請の締切は12月15日（火）17時です`);
    expect(ask('いま何をウォッチしている？', '2026-12-05').text).toContain(`・${NAME}：事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。`);
  });

  it('「締切が近いものは？」（ウォッチしている締切が無いとき）：人が確かめた制度と受付中の補助金を、手順の期限で読む（同じ公募は、制度のほうで1つ）。期限を過ぎたものは受付中として出さない', () => {
    // 持続化補助金（創業型）と同じ形：Jグランツの補助金と、それをもとにしたページに持つ制度。申請の締切は12月15日（火）17時、様式4の発行依頼は12月4日まで
    const JG = 'a0WfQ000003kEuHUAU';
    const TITLE = '小規模事業者持続化補助金＜創業型＞ 第4回受付締切';
    const sogyo = program({
      id: 'jizoku-p',
      name: '小規模事業者持続化補助金（創業型）第4回',
      kind: '補助金',
      aud: ['biz'],
      theme: 'industry',
      status: 'open',
      statusText: '受付中 ・ 2026年12月15日 17時まで（商工会・商工会議所の書類の依頼は2026年12月4日まで）',
      deadline: '2026-12-15',
      cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }],
      link: { name: '補助金事務局', url: 'https://r6.jizokukahojokin.info/sogyo/' },
      sources: [{ name: 'Jグランツ', url: `https://www.jgrants-portal.go.jp/subsidy/${JG}` }]
    });
    const items = [
      jgrant({ id: 'a', title: 'きょうまでの補助金', start: '2026-11-01', end: '2026-12-03' }),
      jgrant({ id: JG, title: TITLE, start: '2026-11-05', end: '2026-12-15' }),
      jgrant({ id: 'b', title: '12月11日までの補助金', start: '2026-11-01', end: '2026-12-11' }),
      jgrant({ id: 'c', title: '12月15日までの補助金', start: '2026-11-01', end: '2026-12-15' }),
      jgrant({ id: 'd', title: '12月20日までの補助金', start: '2026-11-01', end: '2026-12-20' })
    ];
    const model = makeModel({ jgrants: { generatedAt: '2026-12-01T22:00:00.000Z', items }, programs: [sogyo] });
    const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(model, env);
    const ask = (today: string) => watchAnswer('締切が近いものは？', { model, state: store.getState(), screen: '', today })!.text;
    const lines = (today: string) => ask(today).split('\n').filter(l => l.startsWith('・'));
    // 期限の前：手順の期限（12月4日）で並べ、その期限を先に言う
    expect(lines('2026-12-03')).toEqual([
      '・きょうまでの補助金：12月3日（木）まで（きょうまで）',
      `・${sogyo.name}：事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）。申請の締切は12月15日（火）17時です`,
      '・12月11日までの補助金：12月11日（金）まで（あと8日）',
      '・12月15日までの補助金：12月15日（火）まで（あと12日）',
      '・12月20日までの補助金：12月20日（日）まで（あと17日）'
    ]);
    expect(ask('2026-12-03')).not.toContain(TITLE);
    expect(lines('2026-12-04')[0]).toBe(`・${sogyo.name}：事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで。申請の締切は12月15日（火）17時です`);
    // 期限を過ぎたら、締切の日（12月15日）が来ても、受付中としては出さない
    for (const today of ['2026-12-05', '2026-12-15']) {
      expect(ask(today), today).not.toContain(TITLE);
      expect(ask(today), today).not.toContain(sogyo.name);
      expect(ask(today), today).toContain('締切の近いものから並べます。');
    }
    expect(lines('2026-12-15')).toEqual(['・12月15日までの補助金：12月15日（火）まで（きょうまで）', '・12月20日までの補助金：12月20日（日）まで（あと5日）']);
  });

  it('「いま何をウォッチしている？」と「待ち受けって何？」', () => {
    const { ask, store, model } = setup();
    store.watchMatter('m:hosei2');
    ask('省エネの補助金が出たら教えて');
    const a = ask('いま何をウォッチしている？');
    expect(a.text).toContain('いまウォッチしているのは、案件1件、待ち受け1件、締切0件です。');
    expect(a.text).toContain('・令和8年度 第2次補正予算（政府案を決定）');
    expect(a.text).toContain('・「省エネの補助金」');
    // 「前回」は、確かめた日（はじめて置いた日）のことで、最後に見た日ではない
    // 足したのは、いちばん新しい情報（12月2日7:00）を集めたあとなので、動いていないとは言わない（ウォッチの帯と同じ：lib/watchRow.ts）
    expect(a.text).toContain('新しい情報は、まだありません。いちばん新しい情報は、12月2日（水）7:00に集めたものです。このあとに集めた情報に動きがあれば、ウォッチとホームに出します。');
    expect(a.text).not.toContain('動きはありません');
    expect(a.text).not.toMatch(/見たとき|変化/);
    // そのあとに集めた情報を見て、動きが無かったとき
    const st = store.getState();
    const later = localAnswer('いま何をウォッチしている？', { model, state: { ...st, watch: { ...st.watch, seen: '2026-12-01T21:30:00.000Z' } }, screen: '', today: TODAY });
    expect(later.text).toContain('前回から、動きはありません。');
    expect(later.text).not.toContain('新しい情報は');
    expect(a.action?.run).toEqual({ kind: 'watch' });
    // 何も置いていない人には、0件を並べず、置けるものを言う（ウォッチの画面と同じ文）
    const none = setup().ask('いま何をウォッチしている？');
    expect(none.text).toBe('まだ、何もウォッチしていません。\n追いかけたい案件、待っている補助金や制度、申し込みの締切を、ウォッチに置けます。');
    expect(none.action).toEqual({ label: 'ウォッチを開く', run: { kind: 'watch' } });
    const h = ask('待ち受けって何？');
    // 例は、いまのデータで合うものがある話題から作る
    expect(h.text).toContain('「省エネの補助金が出たら教えて」');
    expect(h.action?.run).toEqual({ kind: 'watch', target: 'w-stand' });
  });

  describe('足したのに、このブラウザーに保存できなかったとき：知らせる約束は言わず、そう言う（答えの下に「ファイルに保存」）', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });
    const full = () => {
      const ls = fakeStorage();
      ls.setItem = () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      };
      vi.stubGlobal('localStorage', ls);
    };

    it('答えは、保存できなかったときの文（unstored）も持つ。すでにウォッチしている・近い条件があるとき（足さない）は持たない', () => {
      vi.stubGlobal('localStorage', fakeStorage());
      const { ask } = setup();
      const a = ask('第2次補正予算の規模が決まったら教えて');
      expect(a.text).toContain('段階が進んだときと、新しい出来事があったときに、ウォッチとホームに出します。');
      expect(a.unstored?.split('\n')[0]).toBe('ウォッチに足しました：「令和8年度 第2次補正予算」');
      expect(a.unstored).toContain('・規模（総額）：発表で「未定」とされている');
      expect(a.unstored).not.toContain('ウォッチとホームに出します');
      expect(a.unstored?.endsWith(NOT_STORED)).toBe(true);
      expect(ask('第2次補正予算が決まったら教えて').unstored).toBeUndefined();
      const c = ask('半導体の補助金が出たら知らせて');
      expect(c.text).toContain('条件に合う補助金や制度が出たら、ウォッチとホームに出します。');
      expect(c.unstored).toBe(['待ち受けに足しました：「半導体の補助金」', ...c.text.split('\n').slice(1, -1), NOT_STORED].join('\n'));
      // 合うものがいまあるときは、その数は言う（いまのことなので）。約束は言わない
      const d = ask('省エネの補助金が出たら教えて');
      expect(d.unstored).toContain('条件に合うものが、いま1件あります');
      expect(d.unstored?.endsWith(NOT_STORED)).toBe(true);
      expect(ask('省エネの補助金を待ち受けたい').unstored).toBeUndefined();
    });

    it('「AIに聞く」：保存できなかったら、その文を出し、答えに「保存できなかった」の印（ファイルに保存を出す）を付ける', async () => {
      full();
      const { store } = setup();
      const chat = new ChatController(store, createLocalProvider(), () => true);
      await chat.ask('第2次補正予算が決まったら教えて');
      expect(store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2']);
      expect(store.getState().unsaved).toEqual(['watch']);
      const m = chat.getState().messages.at(-1)!;
      expect(m.text).toContain('ウォッチに足しました：「令和8年度 第2次補正予算」');
      expect(m.text).not.toContain('ウォッチとホームに出します');
      expect(m.text.endsWith(NOT_STORED)).toBe(true);
      expect(m.unsaved).toBe(true);
      await chat.ask('GXの補助金が出たら教えて');
      const n = chat.getState().messages.at(-1)!;
      expect(n.text).toContain('待ち受けに足しました：「GXの補助金」');
      expect(n.text).not.toContain('ウォッチとホームに出します');
      expect(n.unsaved).toBe(true);
    });

    it('もう一度頼まれても（すでにウォッチしている・近い条件で待ち受けている）、このタブの中だけなら、約束は言わずにそう言う（印も付ける）', async () => {
      full();
      const { store } = setup();
      const chat = new ChatController(store, createLocalProvider(), () => true);
      await chat.ask('第2次補正予算が決まったら教えて');
      await chat.ask('第2次補正予算の規模が決まったら教えて');
      const m = chat.getState().messages.at(-1)!;
      expect(m.text.split('\n')[0]).toBe('「令和8年度 第2次補正予算」は、すでにウォッチしています。');
      expect(m.text).toContain('・規模（総額）：発表で「未定」とされている');
      expect(m.text).not.toContain('ウォッチとホームに出します');
      expect(m.text.endsWith(NOT_STORED)).toBe(true);
      expect(m.unsaved).toBe(true);
      await chat.ask('GXの補助金が出たら教えて');
      await chat.ask('GXの補助金を待ち受けたい');
      const n = chat.getState().messages.at(-1)!;
      expect(n.text.split('\n')[0]).toBe('すでに、近い条件で待ち受けています：「GXの補助金」');
      expect(n.text).not.toContain('ウォッチとホームに出します');
      expect(n.text.endsWith(NOT_STORED)).toBe(true);
      expect(n.unsaved).toBe(true);
      // 書きかえはしない（1つのまま）
      expect(store.getState().watch.matters.length).toBe(1);
      expect(store.getState().watch.conds.length).toBe(1);
    });

    it('ほかの変更が保存できていなくても、その案件・待ち受けが保存されていれば、ふだんの文のまま（閉じても残るので）', async () => {
      const ls = fakeStorage();
      vi.stubGlobal('localStorage', ls);
      const { store } = setup();
      const chat = new ChatController(store, createLocalProvider(), () => true);
      await chat.ask('第2次補正予算が決まったら教えて');
      await chat.ask('GXの補助金が出たら教えて');
      expect(store.getState().unsaved).toEqual([]);
      // ここから空きがなくなる：次の書きかえ（待ち受けを足す）は、このタブの中だけ
      ls.setItem = () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      };
      await chat.ask('半導体の補助金が出たら教えて');
      expect(store.getState().unsaved).toEqual(['watch']);
      await chat.ask('第2次補正予算が決まったら教えて');
      const m = chat.getState().messages.at(-1)!;
      expect(m.text).toContain('すでにウォッチしています');
      expect(m.text).toContain('段階が進んだときと、新しい出来事があったときに、ウォッチとホームに出します。');
      expect(m.unsaved).toBeUndefined();
      await chat.ask('GXの補助金を待ち受けたい');
      const n = chat.getState().messages.at(-1)!;
      expect(n.text.split('\n')[0]).toBe('すでに、近い条件で待ち受けています：「GXの補助金」');
      expect(n.text.endsWith(NOT_STORED)).toBe(false);
      expect(n.unsaved).toBeUndefined();
      // 保存できなかった待ち受けは、このタブの中だけ
      await chat.ask('半導体の補助金を待ち受けたい');
      const o = chat.getState().messages.at(-1)!;
      expect(o.text.split('\n')[0]).toBe('すでに、近い条件で待ち受けています：「半導体の補助金」');
      expect(o.text.endsWith(NOT_STORED)).toBe(true);
      expect(o.unsaved).toBe(true);
    });

    it('保存に届いたときは、ふだんの文のまま（印も付けない）', async () => {
      vi.stubGlobal('localStorage', fakeStorage());
      const { store } = setup();
      const chat = new ChatController(store, createLocalProvider(), () => true);
      await chat.ask('第2次補正予算が決まったら教えて');
      expect(store.getState().unsaved).toEqual([]);
      const m = chat.getState().messages.at(-1)!;
      expect(m.text).toContain('段階が進んだときと、新しい出来事があったときに、ウォッチとホームに出します。');
      expect(m.unsaved).toBeUndefined();
    });
  });

  it('答えが届くと、ウォッチの書きかえと画面の移動を1回だけ行う（ボタンを押し直しても、足すことはしない）', async () => {
    const { store } = setup();
    const chat = new ChatController(store, createLocalProvider(), () => true);
    await chat.ask('第2次補正予算が決まったら教えて');
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2']);
    expect(store.getState().view).toBe('watch');
    store.unwatchMatter('m:hosei2');
    const msg = chat.getState().messages.at(-1);
    expect(msg?.action?.label).toBe('ウォッチでこの案件を見る');
    chat.runAction(msg!.action!.run);
    expect(store.getState().watch.matters).toEqual([]);
  });

  it('質問の例：ウォッチの画面と、未定の点のある項目を開いたとき。どれも答えて画面を動かす', () => {
    const { store, model, ctx } = setup();
    store.go('watch');
    const qs = suggestions(model, store.getState(), TODAY);
    expect(qs).toEqual(['「令和8年度 第2次補正予算」は、その後どうなった？', '省エネの補助金が出たら教えて', '締切が近いものは？']);
    for (const q of qs) expect(localAnswer(q, ctx()).action, q).toBeDefined();
    store.openUpdate('curated:hosei2');
    const up = suggestions(model, store.getState(), TODAY);
    expect(up).toEqual(['規模が決まったら教えて', 'この件は、その後どうなった？', '最近の大きな動きをまとめて教えて']);
    for (const q of up) expect(localAnswer(q, ctx()).action, q).toBeDefined();
    // 未定の点のない項目では、ふだんの例
    store.openUpdate('mof:1');
    expect(suggestions(model, store.getState(), TODAY)[0]).toBe('最近の大きな動きをまとめて教えて');
  });

  it('質問の例と画面の1行：AIが書いた題・AIが整理した点のことばは、札の付けられない質問の例に引かない。画面の1行の題には札', () => {
    const AI = 'pubcomment:ai';
    const AI_T = 'AIの題：省令の改正案への意見募集';
    const aiPoint = { q: 'AIが整理した点', s: 'AIの点', at: 2, basis: 'silent' as const, by: 'ai' as const };
    // AIが書いた動きから題を写した案件（未定の点はAIが整理したものだけ）と、未定の点の先頭がAIが整理した点の、人が定義した案件
    const aiMatter = matter({ id: AI, title: AI_T, cur: 1, updateIds: [AI], events: [{ date: '2026-11-30', at: 1, text: AI_T, updateId: AI }], open: [aiPoint] });
    const model = makeModel({
      updates: { generatedAt: '2026-12-01T21:00:00.000Z', items: [...updates, update({ id: AI, date: '2026-11-30', type: 'system', theme: 'social', enriched: 'ai', title: AI_T, stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' }, deadline: '2026-12-11' })] },
      jgrants: { generatedAt: '2026-12-01T22:00:00.000Z', items: grants },
      matters: { generatedAt: '', items: [matter({ ...hosei, open: [aiPoint, ...(hosei.open ?? [])] }), aiMatter] }
    });
    let hash = 'home';
    const store = new AppStore(model, { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') });
    const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY });
    // ウォッチ：追っている案件の題がAIの題なら、題を引かずに、ウォッチの一覧を聞く（答えでは題に［AI要約］）
    store.watchMatter(AI);
    store.go('watch');
    const qs = suggestions(model, store.getState(), TODAY);
    expect(qs[0]).toBe('いま何をウォッチしている？');
    expect(qs.join('\n')).not.toContain('AIの');
    expect(localAnswer(qs[0]!, ctx()).text).toContain(`・［AI要約］${AI_T}`);
    expect(screenAi(model, store.getState())).toBe(false);
    // 未定の点の先頭がAIが整理した点なら、人が確かめた点を引く
    store.openUpdate('curated:hosei2');
    expect(suggestions(model, store.getState(), TODAY)).toEqual(['規模が決まったら教えて', 'この件は、その後どうなった？', '最近の大きな動きをまとめて教えて']);
    expect(screenAi(model, store.getState())).toBe(false);
    // AIが整理した点しかない案件：点のことばは引かず、「この件」で聞く（開いている項目の案件に答える）
    store.openUpdate(AI);
    const up = suggestions(model, store.getState(), TODAY);
    expect(up).toEqual(['この件は、その後どうなった？', '最近の大きな動きをまとめて教えて', '最近、成立した法律は？']);
    // 「この件」は、開いている項目の案件に答える（あとの2つは、ふだんの例と同じもの）
    expect(localAnswer(up[0]!, ctx()).action).toBeDefined();
    expect(localAnswer(up[0]!, ctx()).text).toContain(`［AI要約］「${AI_T}」`);
    // 画面の1行（いま見ている画面）の終わりがAIの題：札を付ける
    expect(screenLabel(model, store.getState()).endsWith(` › ${AI_T}`)).toBe(true);
    expect(screenAi(model, store.getState())).toBe(true);
  });
});

describe('AIに聞く：ウォッチの案件の、公募・意見募集の、きょうの状態と、AIが書いた題の印', () => {
  const PC = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
  const GRANT = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
  const items = [
    update({ id: 'pubcomment:b', date: '2026-11-23', type: 'system', theme: 'social', importance: 80, enriched: 'ai', title: '母子手帳の様式を改める案への意見募集', summary: 'AIが書いた要約。', stage: PC, deadline: '2026-11-30' }),
    update({ id: 'jgrants:c', date: '2026-11-22', type: 'grant', theme: 'industry', importance: 60, title: '締切の書いていない補助金の公募', stage: GRANT }),
    update({ id: 'jgrants:d', date: '2026-11-22', type: 'grant', theme: 'industry', importance: 60, title: 'これから公募が始まる補助金', stage: { ...GRANT, index: 0, label: '予告' } })
  ];
  /** 案件のファイルは無く、段階の付いた動きから組み立てた案件（1件だけの案件。題と文は、その動きから写す） */
  function setupOn(today: string) {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date(`${today}T03:00:00Z`) };
    // 集めた日は、聞く日より前の1週間のうち（古いと「…までの記録では」と言う。それは when.test.ts が見る）
    const model = makeModel({ updates: { generatedAt: '2026-12-03T21:00:00.000Z', items } });
    const store = new AppStore(model, env);
    const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
    const ask = (q: string) => {
      const a = localAnswer(q, ctx());
      if (a.effects) applyChatEffects(store, a.effects);
      return a;
    };
    return { ask };
  }

  it('「その後どうなった？」：締切の前は、締切の日とあと何日。過ぎたら「意見募集中」と言わず、終わったことと、その日', () => {
    const q = '「母子手帳の様式を改める案への意見募集」は、その後どうなった？';
    expect(setupOn('2026-11-24').ask(q).text).toContain('［AI要約］「母子手帳の様式を改める案への意見募集」の意見募集は11月30日（月）まで（あと6日）です。');
    const over = setupOn('2026-12-04').ask(q).text;
    expect(over).toContain('［AI要約］「母子手帳の様式を改める案への意見募集」の意見募集は11月30日（月）で締め切られました。');
    expect(over).not.toMatch(/意見募集中|受付中/);
  });

  it('ウォッチに足したとき・ウォッチの一覧でも、同じ状態と印', () => {
    const { ask } = setupOn('2026-12-04');
    const a = ask('「母子手帳の様式を改める案への意見募集」をウォッチして');
    expect(a.text).toContain('ウォッチに足しました：［AI要約］「母子手帳の様式を改める案への意見募集」\n意見募集は11月30日（月）で締め切られました。');
    ask('「締切の書いていない補助金の公募」をウォッチして');
    const list = ask('いま何をウォッチしている？').text;
    expect(list).toContain('・［AI要約］母子手帳の様式を改める案への意見募集（意見募集は11月30日（月）で終了）');
    // 締切の日付がなければ、状態は言わず、段階の名前だけ（「公募中」と言わない）
    expect(list).toContain('・締切の書いていない補助金の公募（公募）');
  });

  it('締切の日付がない公募は「公募」の段階と言うだけ。次の段階の名前も、状態を言わない呼び名', () => {
    const { ask } = setupOn('2026-12-04');
    const a = ask('「締切の書いていない補助金の公募」は、その後どうなった？').text;
    expect(a).toContain('「締切の書いていない補助金の公募」は、いま「公募」の段階です。');
    expect(a).not.toContain('公募中');
    const b = ask('「これから公募が始まる補助金」は、その後どうなった？').text;
    expect(b).toContain('「これから公募が始まる補助金」は、いま「予告」の段階です。');
    expect(b).toContain('次の段階：公募（時期は未記録）');
    expect(b).not.toContain('公募中');
  });
});

describe('AIに聞く：ウォッチの答えの中で、AIが書いた題・文を言うときの札（画面の札と同じもの）', () => {
  const PC = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
  const AI = 'pubcomment:ai';
  const items = [
    ...updates,
    update({ id: AI, date: '2026-11-30', type: 'system', theme: 'social', importance: 80, enriched: 'ai', title: 'AIの題：省令の改正案への意見募集', stage: PC, deadline: '2026-12-11', firstSeen: '2026-11-30T00:00:00.000Z' })
  ];
  // 人が定義した案件に、AIが書いた動きの出来事と、AIが整理した未定の点
  const human = matter({
    ...hosei,
    events: [...hosei.events, { date: '2026-11-30', at: 1, text: 'AIの題：省令の改正案への意見募集', updateId: AI }],
    open: [...(hosei.open ?? []), { q: 'AIが整理した点', s: '点', at: 2, basis: 'silent', by: 'ai' }]
  });
  function setupAi(ms: Matter[] = [human]) {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') };
    const model = makeModel({
      updates: { generatedAt: '2026-12-01T21:00:00.000Z', items },
      jgrants: { generatedAt: '2026-12-01T22:00:00.000Z', items: grants },
      matters: { generatedAt: '', items: ms }
    });
    const store = new AppStore(model, env);
    const ask = (q: string) => watchAnswer(q, { model, state: store.getState(), screen: '', today: TODAY })!;
    return { store, ask };
  }

  it('締切の行：題がAIの題なら［AI要約］。人の題（Jグランツの補助金）には付けない', () => {
    const { store, ask } = setupAi();
    store.toggleDeadline('up:' + AI);
    store.toggleDeadline('jg:j1');
    const near = ask('締切が近いものは？').text;
    expect(near).toContain('・［AI要約］AIの題：省令の改正案への意見募集：12月11日（金）まで（あと9日）');
    expect(near).toContain('・中小企業の省エネルギー設備導入支援（省エネ補助金）：12月10日（木）まで（あと8日）');
    expect(ask('いま何をウォッチしている？').text).toContain('締切\n・中小企業の省エネルギー設備導入支援（省エネ補助金）：12月10日（木）まで（あと8日）\n・［AI要約］AIの題：省令の改正案への意見募集：12月11日（金）まで（あと9日）');
  });

  it('これまでの動きの行：もとの動きの題がAIの題なら［AI要約］。AIが整理した未定の点には「AIが整理」', () => {
    const a = setupAi().ask('「令和8年度 第2次補正予算」は、その後どうなった？').text;
    expect(a).toContain('・11月30日（月） ［AI要約］AIの題：省令の改正案への意見募集');
    expect(a).toContain('・11月28日（土） 政府案を閣議決定');
    expect(a).toContain('・AIが整理した点：発表には書かれていない（AIが整理）');
    expect(a).toContain('・規模（総額）：発表で「未定」とされている（目安：政府案の閣議決定のとき）\n');
  });

  it('「〜が決まったら教えて」：まだ決まっていないことは1行に1つ。AIが整理した点には「AIが整理」（「その後どうなった？」と同じことば）', () => {
    const a = setupAi().ask('第2次補正予算が決まったら教えて').text;
    expect(a).toContain('まだ決まっていないこと\n・規模\n・財源\n・点（AIが整理）\n');
    // 人が確かめた点には付けない
    expect(a.match(/（AIが整理）/g)).toHaveLength(1);
  });

  it('「〜が決まったら教えて」で点の名前を言ったとき：その点の行も、AIが整理した点なら終わりに「（AIが整理）」。人が整理した点には付けない', () => {
    // 名前で聞ける点（短い名前が2文字以上）を、AIが整理した点と人が整理した点で1つずつ
    const named = matter({
      ...hosei,
      open: [
        { q: '交付の時期', s: '交付時期', at: 1, basis: 'silent', by: 'ai' },
        { q: '対象の範囲', s: '対象範囲', at: 1, basis: 'said', quote: '対象は今後決める', due: '年明け', by: 'curated' }
      ]
    });
    const ai = setupAi([named]).ask('第2次補正予算の交付時期が決まったら教えて').text;
    expect(ai).toContain('ウォッチに足しました：「令和8年度 第2次補正予算」');
    expect(ai.split('\n')).toContain('・交付の時期：発表には書かれていない（分かる時期の目安：まだ示されていません）（AIが整理）');
    expect(ai).not.toContain('対象の範囲');
    const human = setupAi([named]).ask('第2次補正予算の対象範囲が決まったら教えて').text;
    expect(human.split('\n')).toContain('・対象の範囲：発表で「未定」とされている（分かる時期の目安：年明け）');
    expect(human).not.toContain('AIが整理');
    // 両方の名前を言えば、両方の行。印はAIが整理した点の行にだけ
    const both = setupAi([named]).ask('第2次補正予算の交付時期と対象範囲が決まったら教えて').text.split('\n');
    expect(both.filter(l => l.startsWith('・'))).toEqual([
      '・交付の時期：発表には書かれていない（分かる時期の目安：まだ示されていません）（AIが整理）',
      '・対象の範囲：発表で「未定」とされている（分かる時期の目安：年明け）'
    ]);
  });

  it('待ち受けに足したとき：いま合うものの名前も、AIの題なら［AI要約］', () => {
    const a = setupAi().ask('省令の改正が出たら教えて').text;
    expect(a).toMatch(/^条件に合うものが、いま1件あります。\n・［AI要約］AIの題：省令の改正案への意見募集$/m);
  });

  it('待ち受けに足したとき：合うものは1行に1つ。［AI要約］はAIが書いた題の行にだけ、題に「、」があっても区切りが分かる。4件目からは「ほか」の行に数で', () => {
    // 題に「、」の入った、AIが書いた題と人の題をまぜる（新しい順に並ぶ：日付の新しいものが先）
    const mixed = [
      update({ id: 'up:a', date: '2026-12-01', type: 'grant', theme: 'industry', enriched: 'ai', title: '省エネの補助金、2次公募を開始、締切は年明け' }),
      update({ id: 'up:b', date: '2026-11-30', type: 'grant', theme: 'industry', enriched: 'curated', title: '省エネの補助金、交付の決定' }),
      update({ id: 'up:c', date: '2026-11-29', type: 'grant', theme: 'industry', enriched: 'ai', title: '省エネの補助金、説明会を開催' }),
      update({ id: 'up:d', date: '2026-11-28', type: 'grant', theme: 'industry', title: '省エネの補助金、公募の予告' })
    ];
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') };
    const model = makeModel({ updates: { generatedAt: '2026-12-01T21:00:00.000Z', items: mixed }, jgrants: { generatedAt: '2026-12-01T22:00:00.000Z', items: [] }, matters: { generatedAt: '', items: [] } });
    const store = new AppStore(model, env);
    const a = watchAnswer('省エネの補助金が出たら教えて', { model, state: store.getState(), screen: '', today: TODAY })!.text;
    const lines = a.split('\n');
    const at = lines.indexOf('条件に合うものが、いま4件あります。');
    expect(at).toBeGreaterThan(0);
    expect(lines.slice(at + 1, at + 5)).toEqual([
      '・［AI要約］省エネの補助金、2次公募を開始、締切は年明け',
      '・省エネの補助金、交付の決定',
      '・［AI要約］省エネの補助金、説明会を開催',
      'ほか1件'
    ]);
    // 印は、AIが書いた題の行の数だけ（ひとつの印が、ほかの題までかかって読めることがない）
    expect(a.split('［AI要約］')).toHaveLength(3);
    expect(a).not.toContain('省エネの補助金、公募の予告');
  });
});

describe('AIに聞く：起動のあとに届くファイル（法案と予算の案件・受付中の補助金）が、まだ届いていない・読めなかったとき', () => {
  /** ふつうに読めた画面でウォッチしてから、そのファイルがまだ届いていない（読めなかった）データに置きかえる（起動のあとと同じ形） */
  function lateSetup(late: 'waiting' | 'failed', keys: ('matters' | 'jgrants')[], watch = true) {
    const s = setup();
    if (watch) {
      s.store.watchMatter('m:hosei2');
      s.store.toggleDeadline('jg:j1');
      s.ask('省エネの補助金が出たら教えて');
    }
    const data: AppData = {
      ...s.model.data,
      ...(keys.includes('matters') ? { matters: { generatedAt: '', items: [] } } : {}),
      ...(keys.includes('jgrants') ? { jgrants: { generatedAt: '', items: [] } } : {}),
      waiting: late === 'waiting' ? keys.map(k => DATA_FILES[k]) : [],
      missing: late === 'failed' ? keys.map(k => ({ path: DATA_FILES[k], kind: 'failed' as const, reason: LOAD_TEXT.slow })) : []
    };
    const model = buildModel(data);
    s.store.replaceModel(model);
    const ctx = (): ChatContext => ({ model, state: s.store.getState(), screen: screenLabel(model, s.store.getState()), today: TODAY });
    return { store: s.store, ask: (q: string) => localAnswer(q, ctx()) };
  }

  it('「その後どうなった？」：ウォッチしている案件は、保存してある題で「読み込んでいます」と言い、動き1件だけの代わりでは答えない', () => {
    const { ask } = lateSetup('waiting', ['matters']);
    for (const q of ['「令和8年度 第2次補正予算」は、その後どうなった？', '第2次補正予算は、その後どうなった？', 'その後どうなった？']) {
      const a = ask(q);
      expect(a.text, q).toBe('「令和8年度 第2次補正予算」の中身（法案と予算の案件）を読み込んでいます…。読み込めたら、もう一度聞いてください。');
      expect(a.action?.run, q).toEqual({ kind: 'watch', id: 'm:hosei2' });
    }
    const f = lateSetup('failed', ['matters']).ask('第2次補正予算は、その後どうなった？');
    expect(f.text).toBe('「令和8年度 第2次補正予算」の中身（法案と予算の案件）を読み込めませんでした。下のボタンで、もう一度読み込めます。');
    expect(f.action?.run).toEqual({ kind: 'watch', id: 'm:hosei2' });
    // 答えの下に、案件のファイルだけを読み直すボタン（届いたときに動くのは action だけ）
    expect(f.actions).toEqual([{ label: '法案と予算の案件をもう一度読み込む', run: { kind: 'retry', file: 'matters' } }]);
  });

  it('答えの下の「もう一度読み込む」は、そのファイルだけを読み直す（store.retryFile）。待っているあいだは、ボタンを付けない', () => {
    const retried: string[] = [];
    const store = new AppStore(makeModel(), { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') }, { retryFile: k => retried.push(k) });
    runViewAction(store, { kind: 'retry', file: 'matters' });
    expect(retried).toEqual(['matters']);
    expect(lateSetup('waiting', ['matters']).ask('第2次補正予算は、その後どうなった？').actions).toBeUndefined();
  });

  it('「〜が決まったら教えて」：ウォッチしている案件は、動き1件だけの代わりとして足し直さず、中身を読み込んでいると言う', () => {
    const s = lateSetup('waiting', ['matters']);
    const a = s.ask('第2次補正予算が決まったら教えて');
    expect(a.text).toBe('「令和8年度 第2次補正予算」の中身（法案と予算の案件）を読み込んでいます…。読み込めたら、もう一度聞いてください。');
    expect(a.effects).toBeUndefined();
    expect(s.store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2']);
    const f = lateSetup('failed', ['matters']).ask('第2次補正予算をウォッチしたい');
    expect(f.text).toContain('を読み込めませんでした。');
    expect(f.effects).toBeUndefined();
    expect(f.actions?.map(x => x.run)).toEqual([{ kind: 'retry', file: 'matters' }]);
  });

  it('「その後どうなった？」：ウォッチしていない案件は、分かっている段階と動きだけを言い、未定の点・次の節目・「まだウォッチしていません」は言わない', () => {
    for (const late of ['waiting', 'failed'] as const) {
      const a = lateSetup(late, ['matters']).ask('商法の改正案は、その後どうなった？');
      expect(a.text).toContain('「商法及び国際海上物品運送法の一部を改正する法律案」は、いま「参議院で審議中」の段階です。');
      expect(a.text).toContain('・11月16日（月） 参議院で審議中');
      expect(a.text).toContain(late === 'waiting' ? '法案と予算の案件を読み込んでから分かります（読み込んでいます…）' : '法案と予算の案件を読み込めなかったので、この案件のほかの動き、まだ決まっていないこと、次の節目は分かりません。');
      expect(a.actions, late).toEqual(late === 'failed' ? [{ label: '法案と予算の案件をもう一度読み込む', run: { kind: 'retry', file: 'matters' } }] : undefined);
      expect(a.text).not.toContain('まだ整理されていません');
      expect(a.text).not.toContain('次の段階');
      expect(a.text).not.toContain('まだウォッチしていません');
    }
  });

  it('「いま何をウォッチしている？」：案件を0件と言わず、保存してある題で並べる。「動きはありません」とは言わない', () => {
    const w = lateSetup('waiting', ['matters', 'jgrants']).ask('いま何をウォッチしている？');
    expect(w.text).toContain('いまウォッチしているのは、案件1件、待ち受け1件、締切1件です。');
    expect(w.text).toContain('・令和8年度 第2次補正予算（中身を読み込んでいます…）');
    expect(w.text).toContain('法案と予算の案件・受付中の補助金を読み込んでいます…。');
    expect(w.text).toContain('前回からの動きは、読み込めてから分かります。');
    expect(w.text).not.toContain('動きはありません');
    const f = lateSetup('failed', ['matters']).ask('いま何をウォッチしている？');
    expect(f.text).toContain('いまウォッチしているのは、案件1件、');
    expect(f.text).toContain('・令和8年度 第2次補正予算（中身を読み込めませんでした）');
    expect(f.text).toContain('法案と予算の案件を読み込めなかったので、前回からの動きを言い切れません。下のボタンで、もう一度読み込めます。');
    expect(f.text).not.toContain('動きはありません');
    expect(f.action?.run).toEqual({ kind: 'watch' });
    expect(f.actions).toEqual([{ label: '法案と予算の案件をもう一度読み込む', run: { kind: 'retry', file: 'matters' } }]);
    // 2つとも読めなかったら、ファイルごとにボタン
    expect(lateSetup('failed', ['matters', 'jgrants']).ask('いま何をウォッチしている？').actions?.map(a => a.label)).toEqual(['法案と予算の案件をもう一度読み込む', '受付中の補助金をもう一度読み込む']);
    // 読めていれば、ふだんどおり（ボタンなし）
    expect(setup().ask('いま何をウォッチしている？').actions).toBeUndefined();
  });

  it('「〜が出たら教えて」：受付中の補助金がまだ無いときは、合うかどうかを見ていないと言う（0件とは言わない）', () => {
    const { ask } = lateSetup('waiting', ['jgrants'], false);
    const a = ask('省エネの補助金が出たら教えて');
    expect(a.text).toContain('待ち受けに足しました：「省エネの補助金」');
    expect(a.text).toContain('受付中の補助金（Jグランツ）は、まだ読み込んでいるところなので、合うかどうかを見ていません。');
    expect(a.unstored).toContain('受付中の補助金（Jグランツ）は、まだ読み込んでいるところなので');
    const f = lateSetup('failed', ['jgrants'], false).ask('省エネの補助金が出たら教えて');
    expect(f.text).toContain('受付中の補助金（Jグランツ）は読み込めなかったので、合うかどうかを見ていません。下のボタンで、もう一度読み込めます。');
    expect(f.actions).toEqual([{ label: '受付中の補助金をもう一度読み込む', run: { kind: 'retry', file: 'jgrants' } }]);
    expect(f.action?.run.kind).toBe('watch');
    // 読めていれば、その1行は無い
    expect(setup().ask('省エネの補助金が出たら教えて').text).not.toContain('受付中の補助金（Jグランツ）は');
  });

  it('「締切が近いものは？」：補助金の締切はウォッチに置いたときの日付だと言う。ウォッチの締切が無ければ、補助金はまだ見ていないと言う', () => {
    const a = lateSetup('waiting', ['jgrants']).ask('締切が近いものは？');
    expect(a.text).toContain('ウォッチしている締切は1件です。');
    expect(a.text).toContain('受付中の補助金（Jグランツ）を読み込んでいるところなので、補助金の締切は、ウォッチに置いたときの日付です。');
    const none = lateSetup('failed', ['jgrants'], false).ask('締切が近いものは？');
    expect(none.text).toContain('いま、締切をウォッチしているものはありません。');
    expect(none.text).toContain('受付中の補助金（Jグランツ）を読み込めませんでした。下のボタンで、もう一度読み込めます。');
    // ボタンのことばどおり、受付中の補助金の一覧を開く
    expect(none.action).toEqual({ label: '受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants' } });
    expect(none.actions).toEqual([{ label: '受付中の補助金をもう一度読み込む', run: { kind: 'retry', file: 'jgrants' } }]);
    const stale = lateSetup('failed', ['jgrants']).ask('締切が近いものは？');
    expect(stale.text).toContain('受付中の補助金（Jグランツ）を読み込めなかったので、補助金の締切は、ウォッチに置いたときの日付です。下のボタンで、もう一度読み込めます。');
    expect(stale.actions).toEqual([{ label: '受付中の補助金をもう一度読み込む', run: { kind: 'retry', file: 'jgrants' } }]);
    const wait = lateSetup('waiting', ['jgrants'], false).ask('締切が近いものは？');
    expect(wait.text).toContain('受付中の補助金（Jグランツ）は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。');
    expect(wait.actions).toBeUndefined();
  });
});

describe('AIに聞く：AIが書いた題の案件を、題を引かずに聞く・中身を読み込めないあいだも札を付ける', () => {
  const PC = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
  const AI = 'pubcomment:ai';
  const AI_T = 'AIの題：省令の改正案への意見募集';
  const aiUp = update({ id: AI, date: '2026-11-30', type: 'system', theme: 'social', importance: 80, enriched: 'ai', title: AI_T, summary: 'AIが書いた要約。', stage: PC, deadline: '2026-12-11' });
  const aiMatter = matter({ id: AI, title: AI_T, steps: PC.steps, cur: 1, updateIds: [AI], events: [{ date: '2026-11-30', at: 1, text: AI_T, updateId: AI }] });
  function setupAiMatter() {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') };
    const model = makeModel({
      updates: { generatedAt: '2026-12-01T21:00:00.000Z', items: [...updates, aiUp] },
      jgrants: { generatedAt: '2026-12-01T22:00:00.000Z', items: grants },
      matters: { generatedAt: '', items: [hosei, aiMatter] }
    });
    const store = new AppStore(model, env);
    let current = model;
    const ask = (q: string) => localAnswer(q, { model: current, state: store.getState(), screen: screenLabel(current, store.getState()), today: TODAY });
    /** 案件のファイルを、まだ届いていない・読めなかったものに置きかえる（起動のあとと同じ形） */
    const late = (kind: 'waiting' | 'failed'): void => {
      const data: AppData = {
        ...model.data,
        matters: { generatedAt: '', items: [] },
        waiting: kind === 'waiting' ? [DATA_FILES.matters] : [],
        missing: kind === 'failed' ? [{ path: DATA_FILES.matters, kind: 'failed' as const, reason: LOAD_TEXT.slow }] : []
      };
      current = buildModel(data);
      store.replaceModel(current);
    };
    return { store, model, ask, late };
  }

  it('ウォッチの案件の「その後は？」：その案件を指してウォッチの画面を開き（store.showMatter。#watch/案件）「この件」で聞くと、その案件に答える。画面の1行に題と札', () => {
    const { store, model, ask } = setupAiMatter();
    store.watchMatter(AI);
    store.go('watch');
    // アドレスが案件を指していなければ、「この件」はどれか決めない
    expect(ask('この件は、その後どうなった？').text).not.toContain(AI_T);
    // ウォッチの行のボタンと同じ動かし方（人が書いた題の答えが動かすのと同じ）
    store.showMatter(AI);
    expect(store.getState().arg).toBe(textArg(AI));
    const a = ask('この件は、その後どうなった？');
    expect(a.text).toMatch(new RegExp(`^［AI要約］「${AI_T}」の意見募集は12月11日（金）まで（あと9日）です。`));
    expect(a.action?.run).toEqual({ kind: 'watch', id: AI });
    expect(screenLabel(model, store.getState())).toBe(`ウォッチ › ${AI_T}`);
    expect(screenAi(model, store.getState())).toBe(true);
    // 人が書いた題の案件なら、画面の1行に題を出しても札は付けない
    store.setArg(textArg('m:hosei2'));
    expect(screenLabel(model, store.getState())).toBe('ウォッチ › 令和8年度 第2次補正予算');
    expect(screenAi(model, store.getState())).toBe(false);
  });

  it('政策の動きで開いた動きの「AIに聞く」：AIが書いた題は引かず「この件を説明して」。開いている項目として答える（要約には［AI要約］）', () => {
    const { store, ask } = setupAiMatter();
    store.openUpdate(AI);
    const a = ask('この件をわかりやすく説明して');
    expect(a.text).toBe('意見募集は12月11日（金）まで（あと9日）です。\n［AI要約］AIが書いた要約。');
    expect(a.action?.run).toEqual({ kind: 'update', id: AI });
  });

  it('案件のファイルを待っている・読めなかったとき：控えにAIの題の印があれば、ウォッチの一覧と「その後どうなった？」の題に［AI要約］', () => {
    for (const kind of ['waiting', 'failed'] as const) {
      const s = setupAiMatter();
      s.store.watchMatter(AI);
      s.store.watchMatter('m:hosei2');
      expect(s.store.getState().watch.matters.map(w => [w.id, !!w.ai])).toEqual([
        [AI, true],
        ['m:hosei2', false]
      ]);
      s.late(kind);
      const state = kind === 'waiting' ? '中身を読み込んでいます…' : '中身を読み込めませんでした';
      const list = s.ask('いま何をウォッチしている？').text;
      expect(list, kind).toContain(`追っている案件\n・［AI要約］${AI_T}（${state}）\n・令和8年度 第2次補正予算（${state}）`);
      const after = s.ask(`「${AI_T}」は、その後どうなった？`).text;
      expect(after, kind).toMatch(new RegExp(`^［AI要約］「${AI_T}」の中身（法案と予算の案件）を読み込`));
      // 人が書いた題には付けない
      expect(s.ask('第2次補正予算は、その後どうなった？').text, kind).toMatch(/^「令和8年度 第2次補正予算」の中身/);
    }
  });
});

describe('AIに聞く：ウォッチの案件として見た公募も、同じ公募の制度の、締切より前の手順の期限を言う（政策の動きの行と同じ）', () => {
  const JG = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003kEuHUAU';
  const GRANT = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
  const T = '持続化補助金（創業型）第4回の公募';
  const u = update({ id: 'curated:jizoku', date: '2026-11-20', type: 'grant', theme: 'industry', importance: 90, sourceId: 'curated', enriched: 'curated', title: T, stage: GRANT, deadline: '2026-12-15', links: [{ name: 'Jグランツ', url: JG }] });
  const prog = program({ id: 'jizoku-p', name: '持続化補助金（創業型）', status: 'open', deadline: '2026-12-15', sources: [{ name: 'Jグランツ', url: JG }], cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] });
  // 次の回の公募（締切は2027年2月27日）。制度の公式のページにリンクしていても、ほかの回なので、この制度の期限は言わない
  const T5 = '持続化補助金（創業型）第5回の公募';
  const next = update({ id: 'curated:jizoku5', date: '2026-11-21', type: 'grant', theme: 'industry', importance: 80, sourceId: 'curated', enriched: 'curated', title: T5, stage: GRANT, deadline: '2027-02-27', links: [{ name: 'Jグランツ', url: JG }] });
  function on(today: string) {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date(`${today}T03:00:00Z`) };
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [u, next] }, programs: [prog] });
    const store = new AppStore(model, env);
    const ask = (q: string) => {
      const a = localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
      if (a.effects) applyChatEffects(store, a.effects);
      return a.text;
    };
    return { ask };
  }

  it('前の日・その日：「その後どうなった？」「決まったら教えて」「いま何をウォッチしている？」で、手順の期限まで', () => {
    for (const [day, left, cut, note] of [
      ['2026-12-03', 12, '事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）です。', '事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）'],
      ['2026-12-04', 11, '事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）までです。', '事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで']
    ] as const) {
      const { ask } = on(day);
      expect(ask(`「${T}」は、その後どうなった？`), day).toContain(`「${T}」の公募は12月15日（火）まで（あと${left}日）です。${cut}\n`);
      expect(ask(`「${T}」が決まったら教えて`), day).toContain(`ウォッチに足しました：「${T}」\n公募は12月15日（火）まで（あと${left}日）です。${cut}\n`);
      expect(ask('いま何をウォッチしている？'), day).toContain(`・${T}（公募中・12月15日（火）まで・${note}）`);
    }
  });

  it('次の日：「公募中」だけでは言わない。締め切られたことと、依頼した人だけが申請できること（制度をさがすと同じことば）', () => {
    const { ask } = on('2026-12-05');
    const past = '事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが申請できます。';
    expect(ask(`「${T}」は、その後どうなった？`)).toContain(`「${T}」の公募は12月15日（火）まで（あと10日）です。${past}\n`);
    expect(ask(`「${T}」が決まったら教えて`)).toContain(`ウォッチに足しました：「${T}」\n公募は12月15日（火）まで（あと10日）です。${past}\n`);
    expect(ask('いま何をウォッチしている？')).toContain(`・${T}（公募中・12月15日（火）まで・依頼済みの人だけ）`);
  });

  it('ほかの回の公募（締切がちがう）には、その制度の期限を言わない', () => {
    for (const day of ['2026-12-03', '2026-12-05']) {
      const { ask } = on(day);
      const a = ask(`「${T5}」は、その後どうなった？`);
      expect(a, day).toContain(`「${T5}」の公募は2027年2月27日（土）まで`);
      expect(a, day).not.toMatch(/様式4|依頼/);
      ask(`「${T5}」をウォッチして`);
      expect(ask('いま何をウォッチしている？'), day).toContain(`・${T5}（公募中・2027年2月27日（土）まで）`);
    }
  });
});

describe('制度の、ほかの呼び方・書き方と、名前の変わった補助金・名前の似た別の補助金', () => {
  const progs = [
    program({ id: 'kodomo', name: '児童手当', aka: ['子ども手当', 'こども手当'], status: 'always' }),
    program({ id: 'dx', name: 'デジタル化・AI導入補助金2026（通常枠）', aka: ['IT導入補助金'], nameNote: '「IT導入補助金」から、名前が変わりました。', status: 'open', deadline: '2026-12-20', kind: '補助金' }),
    program({ id: 'new', name: '新事業進出・ものづくり商業サービス補助金（第2回）', nameNote: '「ものづくり補助金（ものづくり・商業・サービス生産性向上促進補助金）」「中小企業新事業進出補助金」とは、別の補助金です。', status: 'open', deadline: '2026-12-20', kind: '補助金' })
  ];
  const on = (day: string) => {
    const model = makeModel({ programs: progs });
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${day}T03:00:00Z`) };
    const store = new AppStore(model, env);
    const ask = (q: string) => {
      const a = localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: day });
      if (a.effects) applyChatEffects(store, a.effects);
      return a;
    };
    return { ask, watch: () => store.getState().watch };
  };

  it('「子供手当」「IT導入の補助金」のような書き方でも、その制度のこと。名前が変わったときは、そのことも言う', () => {
    const { ask, watch } = on('2026-12-02');
    for (const q of ['子供手当をウォッチして', 'こどもの手当をウォッチして']) expect(ask(q).text, q).toMatch(/^「児童手当」には、決まった締切がありません。ウォッチには足していません。/);
    expect(watch().deadlines).toEqual([]);
    for (const q of ['IT導入補助金の締切をウォッチして', 'IT導入の補助金をウォッチして']) {
      const s = on('2026-12-02');
      expect(s.ask(q).text, q).toMatch(/^ウォッチに足しました：「デジタル化・AI導入補助金2026（通常枠）」の締切\n「IT導入補助金」から、名前が変わりました。\n締切：12月20日/);
      expect(s.watch().deadlines.map(d => d.key), q).toEqual(['prog:dx']);
    }
    // いまの名前で頼まれたときは、言わない
    expect(on('2026-12-02').ask('デジタル化・AI導入補助金をウォッチして').text).not.toContain('名前が変わりました');
  });

  it('名前の似た、別の補助金の名前で頼まれたら、別のものだと言い、足さない。開くボタンを出す', () => {
    for (const q of ['ものづくり補助金の締切をウォッチして', 'もの補助をウォッチして', '中小企業新事業進出補助金の締切が近づいたら教えて']) {
      const { ask, watch } = on('2026-12-02');
      const a = ask(q);
      expect(a.text, q).toMatch(/^載せているのは、名前の似た、新事業進出・ものづくり商業サービス補助金（第2回）です。「ものづくり補助金（.+）」「中小企業新事業進出補助金」とは、別の補助金です。\nウォッチには、まだ足していません。/);
      expect(a.action?.run, q).toEqual({ kind: 'program', id: 'new' });
      expect([watch().deadlines, watch().conds], q).toEqual([[], []]);
    }
    const own = on('2026-12-02');
    expect(own.ask('新事業進出・ものづくり商業サービス補助金の締切をウォッチして').text).toMatch(/^ウォッチに足しました/);
    expect(own.watch().deadlines.map(d => d.key)).toEqual(['prog:new']);
  });

  it('別の補助金の受付が終わっているとき・次の公募を待つ頼みは、載せている補助金の名前で待ち受けて、わけを言う。出るのを待つ頼みは、言われた名前で待ち受ける', () => {
    const why = '新事業進出・ものづくり商業サービス補助金は、「ものづくり補助金（ものづくり・商業・サービス生産性向上促進補助金）」「中小企業新事業進出補助金」とは、別の補助金です。';
    for (const [day, q, over, name] of [
      ['2026-12-21', 'ものづくり補助金の締切をウォッチして', true, '新事業進出・ものづくり商業サービス補助金'],
      ['2026-12-21', '中小企業新事業進出補助金が出たら教えて', true, '新事業進出・ものづくり商業サービス補助金'],
      ['2026-12-02', 'ものづくり補助金の次の公募が始まったら教えて', false, '新事業進出・ものづくり商業サービス補助金'],
      ['2026-12-02', 'もの補助が出たら教えて', false, 'ものづくり補助金'],
      ['2026-12-02', 'ものづくり補助金に動きがあったら教えて', false, 'ものづくり補助金']
    ] as const) {
      const { ask, watch } = on(day);
      const lines = ask(q).text.split('\n');
      if (over) expect(lines.shift(), q).toBe('「新事業進出・ものづくり商業サービス補助金（第2回）」の受付は、終わっています。');
      expect(lines.slice(0, 2), q).toEqual([`待ち受けに足しました：「${name}」`, why]);
      expect(watch().conds.map(c => c.q), q).toEqual([name]);
      expect(watch().deadlines, q).toEqual([]);
    }
  });

  it('ほかの呼び方・前の名前だけで「出たら・決まったら教えて」と頼まれたら、その名前か、いまの名前が題にあるものを待ち受けて、わけを言う', () => {
    for (const [q, name, words, why] of [
      ['子ども手当に動きがあったら教えて', '子ども手当や児童手当', ['子ども手当', '児童手当'], '「子ども手当」にあたる国の制度は、児童手当です。'],
      ['こども手当の金額が変わったら教えて', 'こども手当や児童手当', ['こども手当', '児童手当'], '「こども手当」にあたる国の制度は、児童手当です。'],
      ['IT導入補助金が出たら教えて', 'IT導入補助金やデジタル化・AI導入補助金', ['IT導入', 'デジタル化・AI導入'], '「IT導入補助金」から、名前が変わりました。']
    ] as const) {
      const { ask, watch } = on('2026-12-02');
      expect(ask(q).text.split('\n').slice(0, 2), q).toEqual([`待ち受けに足しました：「${name}」`, why]);
      expect(watch().conds.map(wordSets), q).toEqual([[words]]);
    }
    // いまの名前で頼まれたときは、その名前だけ。「金額が変わったら」の「金額」は、題のことばにしない
    const own = on('2026-12-02');
    expect(own.ask('児童手当の金額が変わったら教えて').text).toMatch(/^待ち受けに足しました：「児童手当」\n・種類/);
    expect(own.watch().conds.map(wordSets)).toEqual([[['児童手当']]]);
  });
});
