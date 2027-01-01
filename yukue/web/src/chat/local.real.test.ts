import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { plainStage } from '../../../shared/dietWords.ts';
import files from '../data/files.json';
import { cleanCatalog, cleanRsIndex, cleanRsPayees } from '../data/lazy.ts';
import { cleanJGrants, cleanMatters, cleanPrograms, cleanUpdates, isBudget, type AppData } from '../data/load.ts';
import { buildModel, type Model } from '../data/model.ts';
import { applySteps, DRAFT_HELP } from '../lib/apply.ts';
import { dayText, fyLabel, fyOf, jstDayOf } from '../lib/dates.ts';
import { rowKey } from '../lib/changes.ts';
import { nextBudgetLine } from '../test/realData.ts';
import { confirmNow, fitList, groupPrograms, isOver, orderMatches, programsFor, statusWord } from '../lib/find.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { matchPrograms, type Match } from '../lib/match.ts';
import { PF0, type Profile } from '../lib/profile.ts';
import { datasetsCorpus, modelCorpora, payeesCorpus, projectsCorpus } from '../lib/search/corpora.ts';
import { anyMatch, parseQuery } from '../lib/search/engine.ts';
import type { Corpus } from '../lib/search/types.ts';
import { isHttps, resolveBriefing } from '../lib/updates.ts';
import { AppStore, findModeOf, type Env } from '../state/store.ts';
import { runViewAction, searchLabel } from './actions.ts';
import { yearDigits } from './asks.ts';
import { basicAsk } from './basics.ts';
import { billAsk, lawTimeAsk } from './bills.ts';
import { changeNamed } from './changeSaid.ts';
import { budgetWhenAsk, dueAsk } from './dues.ts';
import { budgetNamesIn, localAnswer, wholeRuns } from './local.ts';
import { localAnswer as round1Answer } from './local.round1.ts';
import { absentIn } from './needs.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';
import type { JGrant, Program } from '../types.ts';

/**
 * 実際のデータ（yukue/data）で、かんたん応答を確かめる。
 * データが集め直されると中身は変わるので、件数や題そのものは書かない（データによらない決まりを見る）
 */
const dataFile = (p: string): string => fileURLToPath(new URL(`../../../data/${p}`, import.meta.url));
const raw = (p: string): string => readFileSync(dataFile(p), 'utf8');
const read = (p: string): unknown => JSON.parse(raw(p));
const budget = read(files.budget);
if (!isBudget(budget)) throw new Error('予算のファイルが読めません');
const data: AppData = {
  budget,
  updates: cleanUpdates(read(files.updates)) ?? { generatedAt: '', items: [] },
  programs: cleanPrograms(read(files.programs)) ?? [],
  briefing: null,
  calendar: [],
  jgrants: cleanJGrants(read(files.jgrants)) ?? { generatedAt: '', items: [] },
  run: null,
  matters: cleanMatters(read(files.matters)) ?? { generatedAt: '', items: [] },
  missing: [],
  waiting: []
};
const model = buildModel(data);
/** 確かめの「きょう」：集めた動きの日時（日本時間）の日 */
const now = new Date(Date.parse(data.updates.generatedAt) + 60 * 1000);
const today = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now };
const ctxOf = (store: AppStore, m: Model = model): ChatContext => ({ model: m, state: store.getState(), screen: screenLabel(m, store.getState()), today });
const ask = (q: string, store = new AppStore(model, env)) => localAnswer(q, ctxOf(store));
/** 日付に n 日足す（YYYY-MM-DD） */
const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

describe('かんたん応答（実際のデータ）', () => {
  it('題に「」の入った動きも、「<題>」で聞けば、その動きを答える（対になる閉じかっこまでが題）', () => {
    const quoted = model.updates.filter(u => !u.noise && /[「」]/.test(u.title));
    expect(quoted.length).toBeGreaterThan(0);
    const missed = quoted.filter(u => {
      const a = ask(`「${u.title}」をわかりやすく説明して`);
      const first = model.updates.find(x => x.title === u.title);
      return a.action?.run.kind !== 'update' || a.action.run.id !== first?.id;
    });
    expect(missed.map(u => u.title)).toEqual([]);
  });
});

describe('かんたん応答：制度の受付（実際のデータ。「制度をさがす」と同じ照合・並べ方・受付の状態）', () => {
  /** データの日に受付中のものが無いときに足すものの、名前のはじめ */
  const MARK = '確かめ用：';
  /** 答えの「・名前：…」の行の名前 */
  const listed = (text: string): string[] => text.split('\n').filter(l => l.startsWith('・')).map(l => l.slice(1, l.indexOf('：', l.startsWith(`・${MARK}`) ? 1 + MARK.length : 0)));
  const byName = (name: string) => model.programs.find(p => p.name === name);
  /** 一覧の行の、受付の時期のことば：締切の無い制度は、「制度をさがす」の行と同じ短いことば（「春と秋」「公募のとき」） */
  const rowWord = (p: Program): string => (statusWord(p, today) === '通年' ? (p.short?.when ?? '通年') : statusWord(p, today));
  /** 「制度をさがす」の「あなたに合う制度」に並ぶ順（組ごと。対象外の見込みを除く） */
  const findList = (pf: Profile) => fitList(groupPrograms(matchPrograms(model.programs, pf), today));
  const jgN = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today).length;

  it('「いま受付中の補助金は？」：受付中の制度を、すべて「制度をさがす」と同じ決まりで締切の近い順に。ほかの状態は、制度の行と同じ状態のことばで名前を。Jグランツは一覧と同じ数', () => {
    const same: Match = { lv: 'maybe', why: [], ask: [], confirm: [], checks: [] };
    const openIn = (ps: readonly Program[]) => orderMatches(ps.filter(p => p.status !== 'always').map(p => ({ p, m: same })), today).map(x => x.p).filter(p => statusWord(p, today) === '受付中');
    // データの日に、受付中の制度か受付中の補助金（Jグランツ）が無ければ、実際のものを写して受付中にしたものを足したデータで確かめる
    // （search/real.test.ts と同じやり方。id は「syn:」「syn」で、名前は「確かめ用：」で始める）。締切は、データの日の30日あと
    let m = model;
    if (!openIn(model.programs).length || !jgN) {
      const src = model.programs.find(p => p.status !== 'always');
      if (!src) throw new Error('期間を決めて受け付ける制度が、データに1つもありません');
      const prog: Program = { ...src, id: `syn:${src.id}`, name: `${MARK}${src.name}`, status: 'open', deadline: addDays(today, 30) };
      delete prog.cutoffs;
      const g0: JGrant = data.jgrants.items.find(g => !g.procedure) ?? { id: '', title: '補助金', area: '全国', maxAmount: null, url: 'https://www.jgrants-portal.go.jp/subsidy/syn', start: null, end: null, employees: null };
      const grant: JGrant = { ...g0, id: `syn${g0.id}`, title: `${MARK}${g0.title}`, start: addDays(today, -20), end: addDays(today, 30) };
      m = buildModel({
        ...data,
        programs: openIn(model.programs).length ? data.programs : [...data.programs, prog],
        jgrants: jgN ? data.jgrants : { ...data.jgrants, items: [...data.jgrants.items, grant] }
      });
    }
    const jgOpen = filterJGrants(m.data.jgrants.items, { query: '', area: '' }, today).length;
    const a = localAnswer('いま受付中の補助金は？', ctxOf(new AppStore(m, env), m));
    const lines = a.text.split('\n');
    const rounds = m.programs.filter(p => p.status !== 'always');
    const open = openIn(m.programs);
    expect(open.length).toBeGreaterThan(0);
    expect(listed(a.text)).toEqual(open.map(p => p.name));
    // 受付中でないものは、状態のことばのあとに名前（「受付終了：…」）。どの名前も、その制度のきょうの状態の行にある
    for (const p of rounds.filter(x => !open.includes(x))) expect(lines.find(l => l.startsWith(`${statusWord(p, today)}：`)) ?? '', p.name).toContain(p.name);
    expect(a.text).toContain(`このほか、通年などで受け付ける制度が${m.programs.length - rounds.length}件あります。`);
    expect(jgOpen).toBeGreaterThan(0);
    expect(lines.at(-1)).toBe(`受付中の補助金（Jグランツ）は${jgOpen}件です。`);
    expect(a.actions?.[0]?.run).toEqual({ kind: 'programs', aud: 'jgrants' });
    expect(a.action?.run).toEqual({ kind: 'programs', aud: 'all' });
  });

  /** 答えのはじめの行の数（「…は11件です」。設定とくらべた答えは、組ごとの数「…の結果は、いま申請できそう 1件、…です」の合計） */
  const said = (text: string): number => {
    const [, sum] = /とくらべた結果は、(.+)です。$/.exec(text.split('\n')[0] ?? '') ?? [];
    if (sum) return [...sum.matchAll(/ (\d+)件/g)].reduce((n, m) => n + Number(m[1]), 0);
    return Number((/は(\d+)件です/.exec(text.split('\n')[0] ?? '') ?? [])[1] ?? NaN);
  };
  /**
   * 答えのボタンで開く「制度をさがす」の一覧（views/FindView.tsx と同じ決まり：「あなたに合う制度」なら照合の一覧、ほかは立場を押した
   * 一覧を締切の近い順に。どちらも lib/find.ts の並べ方）
   */
  const opened = (store: AppStore, a: ReturnType<typeof ask>): string[] => {
    runViewAction(store, a.action!.run);
    const st = store.getState();
    return findModeOf(st) === 'match' ? findList(st.pf).map(x => x.p.name) : programsFor(model.programs, st.aud, today).map(p => p.name);
  };
  const QS = [
    ['個人が使える給付は？', 'person'],
    ['子育て世帯が使える制度は？', 'family'],
    ['中小企業が申請できる補助金は？', 'biz'],
    ['NPOが使える助成は？', 'npo'],
    ['自治体が使える制度は？', 'local']
  ] as const;

  it('立場で聞くと、答えの数とはじめの5件は、ボタンで開く「制度をさがす」の一覧と同じ（設定がまだ・例でためすの個人・事業者のどれでも）。どの行も画面の行と同じ状態のことば', () => {
    for (const preset of [null, 'person', 'biz'] as const) {
      for (const [q, aud] of QS) {
        const store = new AppStore(model, env);
        if (preset) store.usePreset(preset);
        const a = ask(q, store);
        const page = opened(store, a);
        const where = `${preset ?? '設定なし'}：${q}`;
        expect(page.length, where).toBeGreaterThan(0);
        expect(said(a.text), where).toBe(page.length);
        expect(listed(a.text), where).toEqual(page.slice(0, 5));
        for (const n of listed(a.text)) expect(a.text.split('\n').find(l => l.startsWith(`・${n}：`)), n).toContain(rowWord(byName(n)!));
        // 設定の立場が同じなら「あなたに合う制度」、ちがえば（まだなら）立場を押した一覧
        const same = !!preset && (preset === aud || (preset === 'person' && aud === 'family'));
        expect(findModeOf(store.getState()), where).toBe(same ? 'match' : 'all');
        // 設定があるのに「立場だけで見ています」とは言わない。立場がちがえば、画面の行に「対象外の見込み」と出る数を言う
        expect(a.text.includes('立場だけで見ています'), where).toBe(!preset);
        if (preset && !same) {
          const no = matchPrograms(model.programs.filter(p => p.aud.includes(aud)), store.getState().pf).filter(x => x.m.lv === 'no').length;
          if (no) expect(a.text, where).toContain('「対象外の見込み」と出ます。');
        }
      }
    }
  });

  it('一覧の行の金額は、画面の行と同じ短い言い方（「上限 最大9,000万円」と、同じことを2度言わない）。その言い方が何の額かを、「だれのため」の文で言うものは、もとの文', () => {
    const rows = (['person', 'family', 'biz', 'npo', 'local'] as const).flatMap(aud => {
      const store = new AppStore(model, env);
      const a = ask({ person: '個人が使える給付は？', family: '子育て世帯が使える制度は？', biz: '中小企業が申請できる補助金は？', npo: 'NPOが使える助成は？', local: '自治体が使える制度は？' }[aud], store);
      return a.text.split('\n').filter(l => l.startsWith('・'));
    });
    expect(rows.length).toBeGreaterThan(5);
    for (const l of rows) {
      const p = byName(l.slice(1, l.indexOf('：')))!;
      // 「年45万7,200円まで」は、私立の高校の上限。「だれのため」を並べない行では、公立の額も言うもとの文
      const amt = /金額は/.test(p.short?.who ?? '') ? p.amt : (p.short?.amt ?? p.amt);
      expect(l, p.id).toMatch(/、(?:受付中。|通年$|春と秋$|公募のとき$|入学時など$|これから$|受付終了$|締切を過ぎました$|依頼済みの人だけ$)/);
      expect(l, p.id).toContain(`：${amt}、${rowWord(p)}`);
      expect(l, p.id).not.toMatch(/上限 ?最大|（[^（）]*（[^（）]*（/);
    }
  });

  it('名前で「まだ申し込める？」と聞くと、その制度（同じ名前の型があれば、それも）の受付の文。受付中と言うのは、受付中の制度だけ', () => {
    const a = ask('持続化補助金はまだ申し込める？');
    const names = listed(a.text);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) {
      expect(n).toContain('持続化補助金');
      const line = a.text.split('\n').find(l => l.startsWith(`・${n}：`)) ?? '';
      if (statusWord(byName(n)!, today) !== '受付中') expect(line, n).not.toMatch(/^・[^：]+：受付中/);
    }
  });

  it('答えられない質問は、画面を動かさず、打ったことばでサイトの中をさがすボタンだけ（「半導体」で産業の予算を開かない）', () => {
    for (const [q, w] of [
      ['三菱重工業にいくら払った？', '三菱重工業'],
      ['物価高', '物価高'],
      ['令和9年度予算はいまどの段階？', '令和9年度予算']
    ] as const) {
      const a = ask(q);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'search', query: w }]);
    }
    // いくつものことば：どちらも入ったものがある・まだ調べきれていないときは、そのまま。無ければ、下の「ことばを1つずつ」
    for (const hit of [true, null]) expect(localAnswer('半導体の事業は？', ctxOf(new AppStore(model, env)), () => hit).actions?.map(x => x.run)).toEqual([{ kind: 'search', query: '半導体 事業' }]);
  });
});

describe('かんたん応答：規則の知らない話題のことば（実際のデータ）。前の回（c473105）と同じ答えか、条件がそろったときだけ、さがすボタンを先に', () => {
  const UNKNOWN = 'この質問には、決まった規則では答えられません。';
  /** さがすことばもない質問には、何なら答えられるかを言う */
  const CAN = `${UNKNOWN}答えられるのは、国の予算と税金、政策の動き、制度と補助金のことです。`;
  /** くらべる質問（local.questions.json）：ふだんの質問と、制度の名前を入れて聞く形（{N}。一覧のどの制度の名前でも聞く） */
  const QUESTIONS = JSON.parse(readFileSync(fileURLToPath(new URL('./local.questions.json', import.meta.url)), 'utf8')) as { questions: string[]; forms: string[] };
  /**
   * この確かめのあいだは、動きの「変わること」（changes）の記録を外す。あとの回から、質問のことばがそこに書いてあれば、それで答えるので
   * （chat/changeSaid.ts）、どの質問が前の回とちがう答えになるかが、記録しだいで変わる。その答えは changeSaid.test.ts と changeSaid.real.test.ts が確かめる
   */
  const bare = buildModel({ ...data, updates: { ...data.updates, items: data.updates.items.map(({ changes: _, ...u }) => u) } });
  /** さがすの画面と同じ7種類（画面のデータの4種類と、要るときに読む事業・支出先・国のデータの目録）。かんたん応答の provider と同じ */
  const later = [cleanRsIndex(read('rs/index.json')), cleanRsPayees(read('rs/payees.json')), cleanCatalog(read('catalog/datasets.json'))] as const;
  const corpora: Corpus[] = [
    ...Object.values(modelCorpora(bare, today)),
    ...(later[0] ? [projectsCorpus(later[0])] : []),
    ...(later[1] ? [payeesCorpus(later[1])] : []),
    ...(later[2] ? [datasetsCorpus(later[2])] : [])
  ].filter((c): c is Corpus => !!c);
  const hits = (w: string): boolean => {
    const q = parseQuery(w);
    return corpora.some(c => anyMatch(c, q));
  };
  const ctx = (): ChatContext => ctxOf(new AppStore(bare, env), bare);
  /** いまの答え（provider と同じく、7種類でさがして当たるときだけ、さがすボタンを先に） */
  const now = (q: string) => localAnswer(q, ctx(), hits);
  /** ボタンの名前だけ、いまの「制度をさがす」のメニューの名前（「受付中の補助金」）にそろえる。開くものは同じ */
  const grantsLabel = (x: ReplyAction): ReplyAction => (x.label === '受付中の補助金（Jグランツ）を表示' ? { ...x, label: '受付中の補助金を表示' } : x);
  /** 前の回の答え（local.round1.ts：コミット c473105 の src/chat/local.ts をそのまま写したもの）を、いまのデータで */
  const before = (q: string): ChatReply => {
    // 制度の名前の中の予算の名前（「年金生活者支援給付金（老齢）」の「年金」）は、あとの回から、予算の名前と数えない：
    // 前の回の答えも、その内訳が無い予算で（そのほかの制度の名前と同じ答えになる）
    const inside = model.programs.filter(p => [p.name, p.name.replace(/（[^（）]*）$/, '')].some(n => q.includes(n))).flatMap(p => budgetNamesIn(p.name, model.budget).map(n => n.item ?? n.id));
    const c = ctx();
    const budget = { ...model.budget, use: model.budget.use.map(u => (u.drill ? { ...u, drill: { ...u.drill, items: u.drill.items.filter(i => !inside.includes(i.id)) } } : u)) };
    const a = round1Answer(q, inside.length ? { ...c, model: { ...c.model, budget } } : c);
    return { ...a, ...(a.action ? { action: grantsLabel(a.action) } : {}), ...(a.actions ? { actions: a.actions.map(grantsLabel) } : {}) };
  };
  /**
   * 「所得税の法律は？」のことばが、いまの記録の法案の名前にあれば、あとの回から、その法案のことを答える（chat/bills.ts。答えは bills.test.ts の
   * 「題だけを載せている法案」が確かめる）。どの質問がそうなるかは、集めた法案しだいで変わる
   */
  const byBillName = (q: string, a: ChatReply): boolean => {
    const w = /名前に「([^」]+)」が入った(?:法案|法律)/.exec(a.text)?.[1];
    return !!w && q.includes(w) && bare.matters.some(m => m.origin === 'bill' && m.title.includes(w));
  };
  /** さがすボタンを先に出さないとき（どのことばも当たらないとしたとき）の答え */
  const missed = (q: string): ChatReply => untold(localAnswer(q, ctx(), () => false), q);
  /**
   * 答えられない質問の、いくつものことばのどれかが当たらないとき（あとの回から：当たるものが無いことばの、さがすボタンは出さない）の言い方。
   * 前の回と比べるときは、前の回の言い方（ぜんぶのことばでさがすボタン）に戻す
   */
  const ALONE_RE = /^この質問には、決まった規則では答えられません。((?:「[^」]+」){2,})の(?:両方|すべて)が入ったものは、このサイトのデータには見つかりませんでした。(?:下のボタンで、「([^」]+)」だけでさがせます。|答えられるのは、[^\n]+)$/;
  const together = (a: ChatReply): ChatReply => {
    const m = ALONE_RE.exec(a.text);
    if (!m) return a;
    const w = m[1]!.slice(1, -1).replaceAll('」「', ' ');
    return { text: `${UNKNOWN}下のボタンで、サイトの中を「${w}」でさがせます。`, actions: [{ label: searchLabel(w), run: { kind: 'search', query: w } }] };
  };
  const untold = (a: ChatReply, q: string): ChatReply => {
    // 制度の説明（条件や書類）にそのことばがあれば、見つからないとは言わずに、その制度の名前と、開くボタンを足す（ほかは、見つからないときと同じ）
    const name = TOLD_RE.exec(a.text)?.[1];
    if (!name) return a;
    const p = model.programs.find(x => x.name === name)!;
    expect(a.actions?.at(-1), q).toEqual({ label: `「${p.name}」を開く`, run: { kind: 'program', id: p.id } });
    return { ...a, text: a.text.replace(TOLD_RE, 'ということばは、このサイトのデータには見つかりませんでした。'), actions: a.actions!.slice(0, -1) };
  };
  /** 話題のことばが、制度の説明にだけあるときの言い方 */
  const TOLD_RE = /(?<=^「[^」]+」)ということばは、このサイトでは、「([^\n]+?)」の説明に出てきます。/;
  /** 話題が見つからないことを先に言う1文と、かわりに並べる動きの一覧の言い方（右は、一覧の答えの見出しの行）。制度は、並べずに、いまの数だけを言う（shortOf） */
  const MISSED_RE = /^(?:「([^」]+)」ということばは、|((?:「[^」]+」)+)の(?:両方|すべて)が入ったものは、)このサイトのデータには見つかりませんでした。(?:かわりに、([^\n]+))?\n/;
  const INSTEAD = new Map([
    ['最近の動きを並べます。', '最近の動きです。\n'],
    ['最近、成立・公布された法律を並べます。', '最近、成立・公布された法律です。\n'],
    ['税の動きを並べます。', '税の動きです。\n']
  ]);
  /** 見つからなかった話題のことば（言っていなければ ''） */
  const missedTopic = (a: ChatReply): string => {
    const m = MISSED_RE.exec(a.text);
    return m ? (m[1] ?? m[2]!.slice(1, -1).replaceAll('」「', ' ')) : '';
  };
  /**
   * 前の回と同じ答え：さがすボタンを先に出さないときの答えから、あとの回で足した「見つかりませんでした。かわりに…」の1文を外し、
   * はじめのボタンを、画面を動かす操作に戻したもの（あとの回から、聞かれたことの答えでない一覧は、画面を動かさない）
   */
  const plain = (q: string): ChatReply => {
    const a = missed(q);
    const m = MISSED_RE.exec(a.text);
    if (!m?.[3]) return a;
    expect(INSTEAD.has(m[3]), q).toBe(true);
    expect(a.action, q).toBeUndefined();
    const [action, ...more] = a.actions ?? [];
    return { ...a, text: `${INSTEAD.get(m[3])}${a.text.slice(m[0].length)}`, action, actions: more.length ? more : undefined };
  };
  /** 制度のことを聞かれて、話題のことばが見つからないときの答え：前の回の制度の一覧 b から、並べた制度を除いて、数の行とボタンだけにしたもの */
  const isShort = (a: ChatReply): boolean => !!MISSED_RE.exec(a.text) && !MISSED_RE.exec(a.text)![3];
  const shortOf = (a: ChatReply, b: ChatReply): ChatReply => {
    const [head = '', ...lines] = b.text.split('\n');
    return {
      text: [a.text.split('\n')[0], head.replace('（締切の近い順）', ''), ...lines.filter(l => l.startsWith('受付中の補助金（Jグランツ）'))].join('\n'),
      actions: [...(b.action ? [b.action] : []), ...(b.actions ?? [])]
    };
  };
  /** 話題のことば：どのことばも当たるとしたときに、さがすボタンに出ることば（データの中身によらない）。前の回と同じ答えになる質問は '' */
  const topicOf = (q: string): string => {
    const a = localAnswer(q, ctx(), () => true);
    const run = a.actions?.[0]?.run;
    return a.text.startsWith(UNKNOWN) && !plain(q).text.startsWith(UNKNOWN) && run?.kind === 'search' ? run.query : '';
  };
  /** さがすボタンを先に出す答え（ことばでさがすボタンと、前の回の答えのボタンを2つめに。画面は動かさない） */
  const handOff = (w: string, q: string): ChatReply => {
    const old = plain(q);
    const also = old.action ?? (isShort(old) ? old.actions?.[0] : undefined);
    return { text: `${UNKNOWN}下のボタンで、サイトの中を「${w}」でさがせます。`, actions: [{ label: searchLabel(w), run: { kind: 'search', query: w } }, ...(also ? [also] : [])] };
  };

  /** 話題がない質問（時・ようす・一覧を言う語、かなの入った語、一覧にある制度の名前、1字・かなの話題）：データがどうでも、前の回と同じ答え */
  const NEVER: readonly string[] = [
  // 時のことば
  ...'今日の動きは？ 昨日の動きは？ 今週の動きは？ 先週の動きは？ 12月の動きは？ 11月の動きは？ １２月の動きは？ 12月5日の動きは？ 年始の動きは？ 年末年始の動きは？ 直近の動きは？ 最新の動きは？ 上半期の動きは？ 先月成立した法律は？ 去年成立した法律は？ 令和8年の法律は？ 今国会で成立した法律は？ 今月締切の補助金は？ 今日締切の補助金は？ 明日締切の補助金は？ 今週締切の補助金は？ 来週締切の補助金は？ 年度末締切の補助金は？ 来月の補助金は？ 今年の補助金は？ 今年度の補助金は？ 来年度の補助金は？ 令和8年度の補助金は？ 令和9年度の補助金は？ 年末までに申請できる補助金は？ 年内に申請できる制度は？ 最近の補助金は？ 最新の補助金情報は？ 現在受付中の制度は？ 現在募集中の補助金は？ 次の公募はいつ？ 第2回の公募は？'.split(' '),
  // ようすのことば
  ...'重要な法律は？ 重要な動きは？ 大事な動きは？ 大事な法律は？ 注目の動きは？ 注目の法律は？ 話題の法案は？ 話題の補助金は？ 最近話題の補助金は？ 今話題の法律は？ 人気の補助金は？ 代表的な補助金は？ 一番大きい補助金は？ 一番新しい動きは？ 主な補助金は？ 最近成立した主な法律は？ 大きい補助金は？ 新しい補助金は？ おすすめの補助金は？ オススメの補助金は？ 全部の補助金は？ ほかの補助金は？'.split(' '),
  // 一覧そのものを言う語・お金を聞く語
  ...'補助金の種類は？ 補助金の一覧は？ 補助金の方法は？ 補助金の申請方法は？ 補助金の条件は？ 補助金の金額は？ 補助金の期限は？ 補助金の申請期限は？ 補助金の締切は？ 補助金の対象は？ 給付金の対象者は？ 補助金の内容は？ 補助金の概要は？ 補助金の情報は？ 補助金の状況は？ 補助金の予定は？ 補助金の結果は？ 補助金の理由は？ 補助金の違いは？ 補助金の意味は？ 補助金の例は？ 手当の金額は？ 法律の一覧は？ 動きの概要は？ 補助金の予算は？'.split(' '),
  // かなの入った語（語の一部を話題にしない）
  ...'働き方改革の動きは？ 働き方改革の助成金は？ 賃上げに関する最近の動きは？ 賃上げの助成金は？ 買い物弱者の補助金は？ 買い物弱者の支援は？ 値上げの動きは？ 値上げ対策の給付金は？ 子ども食堂の補助金は？ 引き上げの動きは？ 見直しの動きは？ 取り組みの補助金は？ 取り組みの動きは？ 立ち上げの補助金は？ 建て替えの補助金は？ 買い替えの補助金は？ 住み替えの支援は？ 引っ越しの補助金は？ 乗り換えの補助金は？ 一番大きい動きは？ 新しい半導体の補助金は？'.split(' '),
  // 一覧にある制度の名前
  ...'年金生活者支援給付金（老齢）はいくら？ 年金生活者支援給付金（老齢）はまだ申し込める？ 年金生活者支援給付金はいくら？'.split(' '),
  // この回の確かめで見つかった、ふつうのことば：「できる」の付く語・ようす・時・一覧と受付の状態の語、
  // 助詞で始まる・終わるだけのかなとつながった語（「ふるさと納税」「支払ってもらえる」「子どもの貧困対策」）、日付（「12/5」）
  ...'利用できる補助金は？ 利用できる制度は？ 活用できる補助金は？ 受給できる給付金は？ 併用できる補助金は？ 電子申請できる補助金は？ 簡単に申請できる補助金は？ 無料で使える制度は？ 気軽に使える制度は？ 手軽に使える制度は？ 有料の制度は？'.split(' '),
  ...'過去の動きは？ 以前の動きは？ 毎日の動きは？ 毎週の動きは？ 平日の動きは？ 休日の動きは？ 祝日の動きは？ 通年の補助金は？ R8の補助金は？ R8年度の補助金は？ 来春の補助金は？ 3月末締切の補助金は？ あと1週間で締切の補助金は？ 3日以内に締切の補助金は？ 4月以降の補助金は？ 将来の制度は？ 現状の制度は？'.split(' '),
  ...'高額の補助金は？ 少額の補助金は？ 大型の補助金は？ 小型の補助金は？ 特別の給付金は？ 緊急の動きは？ 臨時国会の動きは？ 通常国会の法案は？ 現行の制度は？ 既存の制度は？ 新設の制度は？ 独自の制度は？ 優先の制度は？ 実際の補助金は？ 本当の制度は？ 普通の補助金は？ 特定の補助金は？ 個別の補助金は？ 各種の補助金は？ 複数の補助金は？ 多数の制度は？ 類似の制度は？ 返済不要の補助金は？ 返済のいらない補助金は？'.split(' '),
  ...'給付金の支給日は？ 給付金の振込日は？ 補助金の倍率は？ 補助金の利用者は？ 補助金の目的は？ 補助金の総額は？ 審議中の法案は？ 検討中の法案は？ 実施中の補助金は？ 受付終了の補助金は？ 受付開始の補助金は？ 補助金の注意点は？ 補助金のメリットは？ 補助金の相談先は？ 給付金の所得制限は？ 所得制限のない給付金は？ 年収300万円でも使える制度は？ 郵送で申請できる補助金は？ オンラインで申請できる補助金は？ 各省庁の動きは？ 省庁の動きは？ 国内の動きは？ お米の値段の動きは？'.split(' '),
  ...'ふるさと納税の制度は？ ふるさと納税の動きは？ 支払ってもらえる給付金は？ 12/5の動きは？ 子どもの貧困対策の支援は？'.split(' '),
  // 一覧にあるのに、名前として読めない制度（年金生活者支援給付金（老齢））のあとの語も、話題にしない
  ...'年金生活者支援給付金（老齢）の支給日は？ 年金生活者支援給付金（老齢）の利用者は？ 年金生活者支援給付金（老齢）の過去の採択は？ 年金生活者支援給付金（老齢）は無料？ 年金生活者支援給付金（老齢）を使って広告を出したい'.split(' '),
  // 4回めの確かめの2組（ふつうの質問の形で、規則の知らない語を入れたもの）のうち、決まりで話題にならないもの（local.ts の NOT_TOPIC の上の説明）
  // 時のことば（C の形と、一覧の語（その2））
  ...'本年の動きは？ 前年の動きは？ 翌月の補助金は？ 翌年度の補助金は？ 当日の動きは？ 前日の動きは？ 近年の動きは？ 例年の補助金は？ 昨今の動きは？ 現時点の動きは？ 現時点で申請できる補助金は？ 月曜日の動きは？ 土日の動きは？ 連休中の動きは？ 午前の動きは？ 午後の動きは？ 昨夜の動きは？ 今晩の動きは？ 来期の補助金は？ 前期の補助金は？ 次期の補助金は？ 新年の動きは？ 元日の動きは？ 半年以内に締切の補助金は？ 半年の動きは？ 2026年の動きは？ 2026年度の補助金は？ 12月上旬の動きは？ 今年中に申請できる補助金は？ 年度内に申請できる補助金は？ 今月中に締切の補助金は？ 2回目の公募は？ 3件の補助金は？ 最終日の補助金は？ 最初の動きは？ 最後の動きは？ 随時受付の補助金は？ 常時募集の補助金は？ 長期の支援は？ 短期の支援は？ 一時的な支援は？ 当年度の補助金は？ 何月の補助金は？ 何日の動きは？ 今年分の給付金は？ 直前の動きは？ 直後の動きは？ 夏季の補助金は？ 夜間の動きは？ 早朝の動きは？ 10月から12月の動きは？ 12月1日から5日の動きは？ 先週末の動きは？ 今週末締切の補助金は？ 年度始めの補助金は？ 月曜の動きは？ 12月第1週の動きは？ 第1四半期の動きは？ 先日発表された補助金は？ 今季の補助金は？ 今春の補助金は？ 今夏の動きは？ 来秋の補助金は？ 年明け以降の動きは？ 当月の動きは？ 翌週の動きは？ 翌日の動きは？ 先頃の動きは？ 目下の動きは？ 現段階の動きは？ 当時の制度は？ 戦後の制度は？ 昔の制度は？ 今世紀の法律は？ 二年前の法律は？ 三日前の動きは？ 数日前の動きは？ 一週間の動きは？ 一か月の動きは？ 1か月以内に締切の補助金は？ 年2回の給付金は？ 年1回の公募は？ 日曜日の動きは？ 火曜の動きは？ 月初めの動きは？ 期限間近の補助金は？ 締切直前の補助金は？ 公募開始前の補助金は？ 受付前の補助金は？ 年度内の補助金は？ 年度途中の補助金は？ 年度初めの補助金は？ 新年度の補助金は？ 次年度の補助金は？ 今年度中の補助金は？ 当分の動きは？ 今晩のニュースは？ 正月の動きは？ お盆の動きは？ 連休の動きは？ 大型連休の動きは？ 常時の補助金は？ 随時の補助金は？ 定期の給付金は？ 早期の支援は？ 後期の補助金は？ 初期の支援は？'.split(' '),
  // ようすのことば（一覧の語（その2））
  ...'最安の制度は？ 最短でもらえる給付金は？ 最長の補助金は？ 最低の補助金は？ 有利な補助金は？ 便利な制度は？ 大規模な補助金は？ 大規模の補助金は？ 小規模の補助金は？ 巨額の補助金は？ 多額の補助金は？ 一部の補助金は？ 大半の補助金は？ 公的な支援は？ 公的支援は？ 公式の制度は？ 正式な制度は？ 具体的な制度は？ 一般的な補助金は？ 基本的な制度は？ 好評の補助金は？ 評判の補助金は？ 安全な補助金は？ 確実にもらえる給付金は？ 絶対にもらえる補助金は？ 必須の申請は？ 必要な申請は？ 任意の制度は？ 可能な補助金は？ 追加の補助金は？ 新型の補助金は？ 旧制度は？ 従来の制度は？ 変更のあった制度は？ 更新された制度は？ 廃止の制度は？ 廃止された制度は？ 中止の補助金は？ 延長の補助金は？ 延長された補助金は？ 再開した補助金は？ 継続中の補助金は？ 準備中の制度は？ 未定の制度は？ 確定した法律は？ 可決した法案は？ 提出中の法案は？ 公開中の補助金は？ 公表された動きは？ 掲載中の補助金は？ 大人気の補助金は？ 一番人気の補助金は？ 同様の補助金は？ 同種の補助金は？ 別の補助金は？ 他省の補助金は？ 各省の補助金は？ 各地の補助金は？ 全員がもらえる給付金は？ 国民全員がもらえる給付金は？ 誰でも使える制度は？ 自動的にもらえる給付金は？ 一緒に使える補助金は？ 同時に申請できる補助金は？ 自分で申請できる補助金は？ 一人で申請できる補助金は？ 直接もらえる給付金は？ 現金でもらえる給付金は？ 一括でもらえる給付金は？ 毎月もらえる給付金は？ 今すぐ使える制度は？ 初心者向けの補助金は？ 初めての補助金は？ 意外な補助金は？ 穴場の補助金は？ 狙い目の補助金は？ 定番の補助金は？ 有望な補助金は？ 上位の補助金は？ 高倍率の補助金は？ 低倍率の補助金は？ 超大型の補助金は？ 少人数の会社が使える補助金は？ 小さな会社が使える補助金は？ 零細企業が使える補助金は？ 新しい会社が使える補助金は？ 創業したばかりの会社が使える補助金は？ 赤字でも使える補助金は？ 黒字でも使える補助金は？ 自由に使える給付金は？ 確実な補助金は？ 有名な制度は？ 安全な制度は？ 民間の助成金は？ 地方の補助金は？ 地元の補助金は？ 近所の補助金は？ 身近な制度は？ 話題沸騰の補助金は？ 年齢に関係なく使える制度は？ 年齢制限のない補助金は？ 返済が不要な補助金は？ 審査が早い補助金は？ 金額が大きい補助金は？ 上限額が大きい補助金は？ 補助率が高い補助金は？ 手続が簡単な補助金は？ 書類が少ない補助金は？ 初心者でも申請できる補助金は？ 未経験でも使える制度は？ 一般向けの制度は？ 初回の補助金は？ 二回目の補助金は？ 再申請できる補助金は？ 重複して使える補助金は？ 単独で使える補助金は？ 共同で申請できる補助金は？ 連名で申請できる補助金は？ 匿名で使える制度は？ 即日もらえる給付金は？ 最速の補助金は？ 最多の補助金は？ 最少の補助金は？ 最重要の法律は？ 主力の補助金は？ 目玉の補助金は？ 看板の政策は？ 異例の動きは？ 大幅な改正は？ 小幅な改正は？ 軽微な改正は？ 重大な動きは？ 深刻な動きは？ 好調な政策は？ 不人気の補助金は？ 高評価の補助金は？'.split(' '),
  // 一覧について言う語（L：制度・動きを聞く名詞のあと。「決定の理由と背景は？」は、一覧の語の「背景」）
  ...'補助金の補助率は？ 補助金の上限額は？ 補助金の下限は？ 補助金の受給資格は？ 給付金の受給条件は？ 給付金の受給額は？ 給付金の受給者は？ 補助金の採択数は？ 補助金の採択者は？ 補助金の審査項目は？ 補助金の競争率は？ 補助金の合格率は？ 補助金の難易度は？ 補助金の連絡先は？ 補助金の担当は？ 補助金の担当省庁は？ 補助金の所管は？ 補助金の事務局は？ 補助金の公式サイトは？ 補助金のホームページは？ 補助金のURLは？ 補助金の資料は？ 補助金の公募要領は？ 補助金の募集要項は？ 補助金の要綱は？ 補助金のスケジュールは？ 補助金の開始日は？ 補助金の締切日は？ 補助金の受付時間は？ 補助金の募集人数は？ 補助金の定員は？ 補助金の予算枠は？ 補助金の残額は？ 補助金の規模は？ 補助金の比較は？ 補助金の特徴は？ 補助金の利点は？ 補助金の欠点は？ 補助金の注意事項は？ 補助金の留意点は？ 補助金の課題は？ 補助金の効果は？ 補助金の実績は？ 補助金の評価は？ 補助金の背景は？ 補助金の経緯は？ 補助金の歴史は？ 補助金の根拠は？ 補助金の定義は？ 補助金の名前は？ 補助金の名称は？ 補助金の数は？ 補助金の総数は？ 補助金の合計は？ 補助金の順位は？ 補助金の併用は？ 補助金の返還は？ 補助金の返済は？ 補助金に税金はかかる？ 補助金は課税される？ 補助金は非課税？ 補助金は確定申告が必要？ 補助金の会計処理は？ 補助金の実績報告は？ 補助金の報告書は？ 補助金の事前準備は？ 補助金の準備は？ 補助金の代理申請は？ 補助金の申請代行は？ 補助金の相談は？ 補助金の相談窓口は？ 補助金の説明会は？ 補助金のセミナーは？ 補助金の一覧表は？ 補助金の早見表は？ 補助金のカレンダーは？ 補助金の通知は？ 補助金の更新日は？ 補助金の出典は？ 補助金の情報源は？ 補助金のデータは？ 補助金の統計は？ 補助金の割合は？ 補助金の内訳は？ 補助金のルールは？ 補助金の規則は？ 補助金の罰則は？ 補助金の不正受給は？ 補助金の詐欺は？ 補助金の仕組みは？ 補助金の流れは？ 補助金の申請書は？ 補助金の様式は？ 補助金の入金は？ 補助金の入金日は？ 補助金の振込は？ 補助金の支払時期は？ 補助金の交付決定は？ 補助金の交付申請は？ 補助金の採択後は？ 補助金の申請回数は？ 補助金の回数制限は？ 補助金の年齢制限は？ 給付金の年齢は？ 給付金の対象年齢は？ 給付金の所得要件は？ 給付金の申請場所は？ 給付金の受取方法は？ 給付金の受け取り方は？ 給付金の金額一覧は？ 給付金の期間は？ 給付金の支給期間は？ 給付金の支給回数は？ 法律の条文は？ 法律の全文は？ 法律の名前は？ 法律の数は？ 法案の賛否は？ 法案の提出者は？ 法案の審議状況は？ 法案の採決は？ 法案の成立時期は？ 法案の内容と目的は？ 動きの数は？ 動きの件数は？ 動きの出典は？ 動きの担当省庁は？ 動きの種類は？ 動きの読み方は？ 最近の動きの要約は？ 最近の動きの要点は？ 最近の動きのポイントは？ 最近の動きの影響は？ 最近の動きの背景は？ 決定の理由と背景は？ 補助金の申込方法は？ 補助金の申込期限は？ 補助金の申請期間は？ 補助金の受付期間は？ 補助金の募集期間は？ 補助金の提出先は？ 補助金の提出書類は？ 補助金の添付書類は？ 補助金の問合せは？ 補助金の電話番号は？ 補助金の住所は？ 補助金のサイトは？ 補助金のリンクは？ 補助金の公式ページは？ 補助金の根拠法は？ 補助金の財源は？ 補助金の受け取り方は？ 補助金の使い道は？ 補助金の使途は？ 補助金の用途は？ 補助金の平均は？ 補助金の最高額は？ 補助金の件名は？ 補助金の本数は？ 補助金の更新は？ 補助金の変更点は？ 補助金の改正点は？ 補助金の新着情報は？ 補助金の審査期間は？ 補助金の採択結果は？ 補助金の採択件数は？ 補助金の受取は？ 補助金の税金は？ 補助金の確定申告は？ 給付金の受け取りは？ 給付金の申請書類は？ 給付金の支給額は？ 給付金の支給時期は？ 給付金の通知書は？ 法律の施行日は？ 法律の番号は？ 法律の提出者は？ 法律の賛否は？ 法律の採決は？ 動きの日付は？ 動きの一覧は？ 制度の担当者は？ 制度の所管省庁は？'.split(' '),
  // 数と記号の入った語（N・F・P・J）と、かなの入った語
  ...'ふるさと納税の補助金は？ お米券の給付は？ こども家庭庁の動きは？ こども食堂の補助金は？ ひきこもり支援の制度は？ がん検診の補助金は？ ものづくり補助金はまだ申し込める？ ものづくり補助金の締切は？ まちづくりの補助金は？ ひとり親家庭の支援は？ お金の動きは？ お年寄りが使える制度は？ うつ病で休んだときの給付は？ いじめ対策の動きは？ 子ども・子育て支援金の動きは？ 子育て世帯への給付金は？ 引っ越しの補助金は？ 乗り換えの補助金は？ 見守りの支援は？ 学び直しの支援は？ 建て替えの補助金は？ 借り換えの制度は？ 貸し付けの制度は？ 受け取りの方法は？ 2026/12/5の動きは？ 12-5の動きは？ 12.5の動きは？ 令和8年12月5日の動きは？ R8.12.5の動きは？ A/Bの補助金は？ 3〜5月の補助金は？ 100万円以上の補助金は？ 50万円以下の補助金は？ 1,000万円を超える補助金は？ 1億円の補助金は？ 2分の1の補助金は？ 3割の補助金は？ 50%の補助金は？ 10万円もらえる給付金は？ 月3万円の給付金は？ 20人以下の会社が使える補助金は？ 30歳以下が使える制度は？ 65歳以上が使える制度は？ 18歳までの給付金は？ 第2子の給付金は？ 3人目の給付金は？ 1人あたりの給付金は？ 1回だけの給付金は？ 2025年の法律は？ COVID-19の補助金は？ e-Taxの申請は？ 3分の1の補助金は？ 補助率3分の2の補助金は？ e-ラーニングの補助金は？ G-MISの補助金は？ J-Startupの補助金は？ U-25の給付金は？ 20代の給付金は？ 30歳以下の給付金は？ 65歳以上の給付金は？ 100万円までの補助金は？ 上限500万の補助金は？ 年収300万円以下の給付金は？ 3.5%の補助金は？ 3人目の子の給付金は？ 道の駅の補助金は？ 緑の基金の補助金は？ 食の安全の動きは？ 住まいの補助金は？ 働く女性の支援は？ 東京でもらえる補助金は？ こども未来戦略の動きは？ まち・ひと・しごとの交付金は？ IT導入補助金2025の締切は？ ｅ-Ｔａｘの申請は？'.split(' '),
  // 記号とつながった語・分数・「の」1字でつながった言い回し（P・F・J）：さがすボタンには、語の一部を出さない
  ...'e-Taxの申請は？ ｅ-Ｔａｘの申請は？ G-MISの補助金は？ J-Startupの補助金は？ e-ラーニングの補助金は？ Society5.0の補助金は？ 2分の1の補助金は？ 3分の1の補助金は？ 補助率3分の2の補助金は？ 緑の基金の補助金は？ 食の安全の動きは？'.split(' '),
  // 「の」1字でつながった言い回しの1字の前に、助詞でないかなや語があるもの（J：「この緑の基金」の「基金」、「いまの食の安全」の「安全」も出さない）
  // 1字のすぐ前が「…」「‥」「→」「⇒」（文の区切り：BOUND_MARK）のもの（J：「えっと…食の安全」の「安全」も出さない）
  ...'えっと…食の安全の動きは？ えっと‥緑の基金の補助金は？ →食の安全の動きは？ ⇒緑の基金の補助金は？'.split(' '),
  ...'この緑の基金の補助金は？ いまの食の安全の動きは？ 子供たちの食の安全の動きは？ 日本における食の安全の動きは？ 私たちの食の安全の動きは？ みんなの緑の基金の補助金は？ あの食の安全の動きは？ そもそも緑の基金の補助金って何？ やっぱり食の安全の動きは？ ところで緑の基金の補助金は？ ぜひ緑の基金の補助金を教えて 農家向けの緑の基金の補助金は？ 国による緑の基金の補助金は？ 食べ物の安全の動きは？ 働き方の改革の動きは？'.split(' '),
  // 1字の漢字・かなで書いた話題（読まない。README に書いた限り）
  ...'車の補助金は？ お米の補助金は？ 空き家の補助金は？ ひとり親が使える制度は？'.split(' '),
  // 1字の語の前にかなや語があっても、「の」でつながった話題（J と見分けられないので読まない。README に書いた限り）
  ...'お米の高騰の動きは？ 空き家の解体の補助金は？ わが家の省エネの補助金は？ この川の治水の動きは？ 新しい家の省エネの補助金は？ 若い人の就職の支援は？'.split(' '),
  ];
  /**
   * 話題のことばのある質問と、そのことば（打ったままのまとまりで、2字以上、時・ようす・一覧の語でない）。データの中身によらない。
   * そのことばでサイトの中をさがして当たれば、さがすボタンを先に。当たらなければ（このデータでは「パスポート」「産休」など）、前の回と同じ答え
   */
  const HANDOFF = new Map<string, string>([
    ['半導体に関する最近の動きは？', '半導体'],
    ['マイナンバーカードの申請は？', 'マイナンバーカード'],
    ['消費税に関する最近の動きは？', '消費税'],
    ['少子化対策の最近の動きは？', '少子化対策'],
    ['AIに関する法律は？', 'AI'],
    ['能登半島地震に関する動きは？', '能登半島地震'],
    ['最低賃金の引き上げの動きは？', '最低賃金'],
    ['食料品の値上げに関する最近の動きは？', '食料品'],
    ['林業の動きは？', '林業'],
    ['物流の法律は？', '物流'],
    ['所得税の法律は？', '所得税'],
    ['児童手当に使われているお金は？', '児童手当'],
    ['児童手当への支出は？', '児童手当'],
    ['児童手当にいくらかけている？', '児童手当'],
    ['児童手当の支出は？', '児童手当'],
    ['パスポートの申請は？', 'パスポート'],
    ['給食無償化の動きは？', '給食無償化'],
    ['減税の動きは？', '減税'],
    ['少子化対策の動きは？', '少子化対策'],
    ['物価高の動きは？', '物価高'],
    ['円安の動きは？', '円安'],
    ['マイナンバーの動きは？', 'マイナンバー'],
    ['インボイスの動きは？', 'インボイス'],
    ['最低賃金の動きは？', '最低賃金'],
    ['衆議院の動きは？', '衆議院'],
    ['参議院の動きは？', '参議院'],
    ['内閣の決定は？', '内閣'],
    ['総理の動きは？', '総理'],
    ['首相の動きは？', '首相'],
  ]);
  /**
   * 4回めの確かめの2組のうち、話題のある質問（上の HANDOFF には手を付けず、ここに足す）。分野・場所・病気・技術・名前のある集まりや予算の名前：
   * 予算（令和8年度補正・第2次補正予算）、福祉の事業所の種類（A型事業所）、病気（B型肝炎・新型コロナ・コロナ後）、場所（東京）、名前のある取り組み（SDGs・Go To・
   * 2025年問題・NISA・iDeCo）、技術（5G・5G基地局・Web3）、集まり（G7・母子 父子家庭）、金利の分野（低金利）。
   * あとから足したもの：文の区切りの記号（「…」）のすぐあとの話題（えっと…半導体）、増税・減税の名前
   */
  const HANDOFF_MORE = new Map<string, string>([
    ['令和8年度補正の動きは？', '令和8年度補正'],
    ['第2次補正予算の動きは？', '第2次補正予算'],
    ['2025年問題の動きは？', '2025年問題'],
    ['Web3の動きは？', 'Web3'],
    ['G7の動きは？', 'G7'],
    ['定額減税はまだ？', '定額減税'],
    ['防衛増税の動きは？', '防衛増税']
  ]);
  /**
   * あとの回で、困りごと（needs.ts）・府省の名前（office.ts）・制度のふだんの呼び名や前の名前から、答えるようにした質問。
   * 右は、いまの答えのはじめと、ボタンで開くもの（制度の id か、さがすことば）。前は、さがすボタンを出すか、立場の制度の一覧を並べていた
   */
  const LATER = new Map<string, readonly [string, ...string[]]>([
    ...['失業したら？', '失業したときに使える制度は？', '失業したときの給付は？'].map((q): [string, [string, ...string[]]] => [q, ['仕事を辞めたときの制度で、', 'kihon', 'kyushokusha', 'jukyo']]),
    ...['創業の補助金は？', '起業するときに使える補助金は？', '起業するときの補助金は？', '創業したばかりの会社が使える補助金は？'].map((q): [string, [string, ...string[]]] => [
      q,
      ['事業を始めるときの制度で、', 'jfc-sogyo', 'jizoku-p', 'jgrants']
    ]),
    ...['賃上げの助成金は？', '賃上げの補助金は？'].map((q): [string, [string, ...string[]]] => [q, ['賃金を上げるときの制度で、', 'gyomu', 'jgrants']]),
    ['医療費の補助は？', ['医療費が高いときの制度で、', 'kougaku']],
    ['65歳以上が使える制度は？', ['年金や収入が少ないときの制度で、', 'nenkin-shien', 'seiho']],
    ['65歳以上の給付金は？', ['年金や収入が少ないときの制度で、', 'nenkin-shien', 'seiho']],
    ['高齢者が使える制度は？', ['年金や収入が少ないときの制度で、', 'nenkin-shien', 'seiho']],
    ['お年寄りが使える制度は？', ['年金や収入が少ないときの制度で、', 'nenkin-shien', 'seiho']],
    ['病気で働けないときの給付は？', ['病気やけがで働けないときの制度で、', 'shoubyou', 'kougaku']],
    ['うつ病で休んだときの給付は？', ['病気やけがで働けないときの制度で、', 'shoubyou', 'kougaku']],
    ['高校の授業料の支援は？', ['高校に通うときの制度で、', 'shugaku']],
    ['大学の授業料の支援は？', ['大学や専門学校の学費に困るときの制度で、', 'koutou-shugaku']],
    ['家賃の支援は？', ['家賃に困ったときの制度で、', 'jukyo', 'seiho']],
    ['転職の支援は？', ['仕事をさがすときの制度で、', 'kyushokusha', 'kunren', 'kihon']],
    ['学び直しの支援は？', ['資格を取るときや、学び直すときの制度で、', 'kunren', 'kyushokusha']],
    ['育休の給付は？', ['育児休業をとるときの制度で、', 'ikukyu']],
    ['産休の給付は？', ['子どもが生まれるときの制度で、', 'shussan', 'jidou', 'ikukyu']],
    ['出産したらもらえるお金は？', ['子どもが生まれるときの制度で、', 'shussan', 'jidou', 'ikukyu']],
    ['出産でもらえる給付は？', ['子どもが生まれるときの制度で、', 'shussan', 'jidou', 'ikukyu']],
    ['子どもが生まれたときの給付金は？', ['子どもが生まれるときの制度で、', 'shussan', 'jidou', 'ikukyu']],
    ['母子・父子家庭の給付金は？', ['ひとり親で子どもを育てるときの制度で、', 'jifu', 'jidou']],
    ['ひとり親家庭の支援は？', ['ひとり親で子どもを育てるときの制度で、', 'jifu', 'jidou']],
    ['ひとり親が使える制度は？', ['ひとり親で子どもを育てるときの制度で、', 'jifu', 'jidou']],
    ['子ども食堂の補助金は？', ['団体が、社会の課題に取り組むときの制度で、', 'kyumin', 'jgrants']],
    ['こども食堂の補助金は？', ['団体が、社会の課題に取り組むときの制度で、', 'kyumin', 'jgrants']],
    ['DXの補助金は？', ['ソフトウェアやAIを入れるときの制度で、', 'it-dx', 'jgrants']],
    // どんなときのことかが分からない
    ['使える制度を教えて', ['どんなときのことかを入れると、そのときに使える制度を答えます。', 'person', 'all', 'view']],
    // 一覧に載せていないこと
    ['障害者が使える制度は？', ['特別児童扶養手当など、障害のある人や子どものための制度は、このサイトの制度の一覧にはありません。', '障害者']],
    ['被災者が使える制度は？', ['災害にあったときの制度は、このサイトの制度の一覧にはありません。', '被災者']],
    ['地震の補助金は？', ['災害にあったときの制度は、このサイトの制度の一覧にはありません。', '地震']],
    ['結婚の支援は？', ['結婚したときの制度は、このサイトの制度の一覧にはありません。', '結婚']],
    ...['保育の補助金は？', '保育園の補助金は？'].map((q): [string, [string, ...string[]]] => [q, ['保育や学童、ベビーシッターのための制度は、このサイトの制度の一覧にはありません。', q.slice(0, q.indexOf('の'))]]),
    ['リフォームの補助金は？', ['家を買うとき、建てるとき、直すときに、個人が使う制度は、このサイトの制度の一覧にはありません。', '補助金:リフォーム/住宅', 'リフォーム']],
    ['家を買うときの補助金は？', ['家を買うとき、建てるとき、直すときに、個人が使う制度は、このサイトの制度の一覧にはありません。', '補助金:住宅']],
    ...['電気代の補助は？', '電気代の補助金は？'].map((q): [string, [string, ...string[]]] => [q, ['電気代やガス代のために、家庭が申請する制度は、このサイトの制度の一覧にはありません。', '動き']]),
    ...['空き家の補助金は？', '空き家の解体の補助金は？'].map((q): [string, [string, ...string[]]] => [q, ['空き家を直すときや、こわすときの制度は、このサイトの制度の一覧にはありません。', '空き家']]),
    ['引きこもりの支援は？', ['ひきこもりの人や家族のための制度は、このサイトの制度の一覧にはありません。', '引きこもり']],
    ['ひきこもり支援の制度は？', ['ひきこもりの人や家族のための制度は、このサイトの制度の一覧にはありません。', 'ひきこもり']],
    ['移住の支援金は？', ['地方に移り住むときの制度は、このサイトの制度の一覧にはありません。', '移住']],
    ['外国人の制度は？', ['外国籍の人だけを対象にした制度は、このサイトの制度の一覧にはありません。', '外国人']],
    ['お米券の給付は？', ['物価高のときに、家庭が受け取る給付金は、このサイトの制度の一覧にはありません。', 'juten']],
    ['がん検診の補助金は？', ['健診や予防接種、めがねや補聴器などの費用のための制度は、このサイトの制度の一覧にはありません。', 'がん検診']],
    ['ふるさと納税の補助金は？', ['ふるさと納税や確定申告、控除など、税金の手続きは、このサイトの制度の一覧にはありません。', '補助金:ふるさと納税', 'ふるさと納税']],
    ...([['ふるさと納税の制度は？', 'ふるさと納税'], ['補助金は確定申告が必要？', '確定申告'], ['補助金の確定申告は？', '確定申告']] as const).map(([q, w]): [string, [string, ...string[]]] => [
      q,
      ['ふるさと納税や確定申告、控除など、税金の手続きは、このサイトの制度の一覧にはありません。', w]
    ]),
    ...['e-Taxの申請は？', 'ｅ-Ｔａｘの申請は？'].map((q): [string, [string, ...string[]]] => [q, ['ふるさと納税や確定申告、控除など、税金の手続きは、このサイトの制度の一覧にはありません。']]),
    // 立場だけ・いつもらえるかだけの質問は、どんなときのことかを聞き直す
    ...['給付金はいつもらえる？', '主婦が使える制度は？', '会社員が使える制度は？', '誰でも使える制度は？', '30歳以下が使える制度は？'].map((q): [string, [string, ...string[]]] => [q, ['どんなときのことかを入れると、そのときに使える制度を答えます。', 'person', 'all', 'view']]),
    ['学生が使える制度は？', ['大学や専門学校の学費に困るときの制度で、', 'koutou-shugaku']],
    ...['就職の支援は？', '若い人の就職の支援は？'].map((q): [string, [string, ...string[]]] => [q, ['仕事をさがすときの制度で、', 'kyushokusha', 'kunren', 'kihon']]),
    ...['第2子の給付金は？', '3人目の給付金は？'].map((q): [string, [string, ...string[]]] => [q, ['子どもを育てているときの制度で、', 'jidou', 'jifu']]),
    ['介護の補助金は？', ['介護をするときや受けるときに、個人が使う制度は、このサイトの制度の一覧にはありません。', '補助金:介護', '介護']],
    ['不妊治療の助成は？', ['不妊治療のための制度は、このサイトの制度の一覧にはありません。', '不妊治療']],
    ['引っ越しの補助金は？', ['引っ越しの費用のための制度は、このサイトの制度の一覧にはありません。', '引っ越し']],
    // 府省の名前
    ['こども家庭庁の動きは？', ['こども家庭庁の動きは、', 'こども家庭庁']],
    ['こども家庭庁の最近の動きは？', ['こども家庭庁の動きは、', 'こども家庭庁']],
    ['財務省の動きは？', ['財務省の動きは、', '財務省']],
    ['財務省の最近の動きは？', ['財務省の動きは、', '財務省']],
    ['厚生労働省の動きは？', ['厚生労働省の動きは、', '厚生労働省']],
    ['経済産業省の補助金は？', ['経済産業省が担当の制度は、', '経済産業省', 'all']],
    // 前の名前・名前の似た別の補助金
    ['IT導入補助金はまだ申し込める？', ['「IT導入補助金」にあたる国の制度は、デジタル化・AI導入補助金2026（通常枠）です。「IT導入補助金」から、名前が変わりました', 'it-dx']],
    ['IT導入補助金を使った事例は？', ['「IT導入補助金」にあたる国の制度は、', 'it-dx']],
    ['IT導入補助金の対象は？', ['「IT導入補助金」にあたる国の制度は、', 'it-dx']],
    ['IT導入補助金2025の締切は？', ['「IT導入補助金」にあたる国の制度は、', 'it-dx']],
    ['IT導入の補助金は？', ['「IT導入の補助金」にあたる国の制度は、', 'it-dx']],
    ['高校無償化の動きは？', ['「高校無償化」にあたる国の制度は、高等学校等就学支援金です。制度の予算や動きは、決まった規則では答えられません。', '高等学校等就学支援金', 'shugaku']],
    ...['はまだ申し込める？', 'の締切は？', 'の締切はいつ？', 'でいくら出る？', 'の上限は？'].map((form): [string, [string, ...string[]]] => [
      `ものづくり補助金${form}`,
      ['載せているのは、名前の似た、新事業進出・ものづくり商業サービス補助金（第2回）です。', 'shinmono']
    ])
  ]);
  /**
   * 話題のことばを言って、補助金や支援を聞いた質問と、その話題のことば。あとの回から、名前や説明にそのことばのある制度と、受付中の補助金を並べる
   * （local.ts の ansTopic・grants.ts。数や並べ方は grants.test.ts）
   */
  const TOPIC = new Map<string, string>([
    ['半導体の補助金は？', '半導体'],
    ['介護の人手不足への支援は？', '介護 人手不足'],
    ['物価高対策の給付金は？', '物価高対策'],
    ['防衛の補助金は？', '防衛'],
    ['医療の補助金は？', '医療'],
    ['年金の給付は？', '年金'],
    ['農業の補助金は？', '農業'],
    ['省エネの補助金は？', '省エネ'],
    ['脱炭素の補助金は？', '脱炭素'],
    ['設備投資に使える補助金は？', '設備投資'],
    ['東京都の補助金は？', '東京都'],
    ['大阪の補助金は？', '大阪'],
    ['観光の補助金は？', '観光'],
    ['ITの補助金は？', 'IT'],
    ['住宅の補助金は？', '住宅'],
    ['ガソリンの補助金は？', 'ガソリン'],
    ['農家が使える補助金は？', '農家'],
    ['飲食店が使える補助金は？', '飲食店'],
    ['製造業の補助金は？', '製造業'],
    ['EVの補助金は？', 'EV'],
    ['太陽光パネルの補助金は？', '太陽光パネル'],
    ['大学の補助金は？', '大学'],
    ['防災の補助金は？', '防災'],
    ['漁業の補助金は？', '漁業'],
    ['留学の支援は？', '留学'],
    ['副業の制度は？', '副業'],
    ['テレワークの助成金は？', 'テレワーク'],
    ['東京都の中小企業が使える補助金は？', '東京都'],
    ['中小企業の半導体の補助金は？', '半導体'],
    ['半導体関連の補助金は？', '半導体関連'],
    ['児童の補助金は？', '児童'],
    ['北海道の補助金は？', '北海道'],
    ['太陽光の補助金は？', '太陽光'],
    ['設備投資の補助金は？', '設備投資'],
    ['人手不足の補助金は？', '人手不足'],
    ['SDGsの補助金は？', 'SDGs'],
    ['Go Toの補助金は？', 'Go To'],
    ['5Gの補助金は？', '5G'],
    ['A型事業所の補助金は？', 'A型事業所'],
    ['B型肝炎の給付金は？', 'B型肝炎'],
    ['東京では補助金は？', '東京'],
    ['新型コロナの給付金は？', '新型コロナ'],
    ['えっと…半導体の補助金は？', '半導体'],
    ['定額減税の給付は？', '定額減税'],
    ['NISAの制度は？', 'NISA'],
    ['iDeCoの制度は？', 'iDeCo'],
    ['低金利の支援は？', '低金利'],
    ['5G基地局の補助金は？', '5G基地局'],
    ['コロナ後の補助金は？', 'コロナ後']
  ]);
  /** 話題のある質問のすべて（HANDOFF と HANDOFF_MORE） */
  const topicQs = new Map([...HANDOFF, ...HANDOFF_MORE]);
  /**
   * 制度・動きを聞くことばのない、答えられない質問（前の回のあと、あとの回とこの回で、さがすことばを直したもの）：
   * 支出先の名前のあとの「への支出」「への支払いは」を外す。1字しか残らなければ外さない。1字ではさがさない
   */
  const FALLBACK = new Map<string, string>([
    ['電通への支出は？', '電通'],
    ['三菱重工業への支出は？', '三菱重工業'],
    ['電通に対する支出は？', '電通'],
    ['NTTデータへの支払いは？', 'NTTデータ'],
    ['トヨタの支出額は？', 'トヨタ'],
    ['国の支出は？', '国 支出'],
    ['の', ''],
    ['は？', '']
  ]);
  /** 制度の名前 N を入れて聞く形のうち、制度に使っている国のお金を聞くもの（名前のまま、さがすボタンを先に。ほかの形は、制度の答え） */
  const SPEND_FORMS: readonly string[] = ['{N}の予算は？', '{N}にいくら使っている？', '{N}への支出は？', '{N}の予算はいくら？', '{N}に使われているお金は？', '{N}にいくらかけている？', '{N}の支出は？', '{N}にどれくらいのお金を使っている？'];
  const named = (form: string): string[] => model.programs.map(p => form.replace('{N}', p.name));
  const spendQs = new Set(SPEND_FORMS.flatMap(named));
  const all = [...new Set([...QUESTIONS.questions, ...NEVER, ...topicQs.keys(), ...LATER.keys(), ...TOPIC.keys(), ...FALLBACK.keys(), ...QUESTIONS.forms.flatMap(named), ...SPEND_FORMS.flatMap(named)])];
  /** 2つの答えが同じか（文・ボタン・図・出典のすべて） */
  const same = (a: ChatReply, b: ChatReply): boolean => {
    try {
      expect(a).toEqual(b);
      return true;
    } catch {
      return false;
    }
  };

  it('くらべる質問は80より多い（ふたりの確かめの質問、時・ようす・一覧の語、かなの入った語）。制度の名前を入れる形は、どの制度でも聞く', () => {
    expect(QUESTIONS.questions.length).toBeGreaterThan(80);
    expect(QUESTIONS.forms.length).toBeGreaterThan(20);
    for (const f of SPEND_FORMS) expect(QUESTIONS.forms, f).toContain(f);
  });

  /**
   * 申請で気をつけることの答え（ボタンが申請の準備）は、あとの回で、申請の準備の画面の段階にそろえた（lib/apply.ts の applySteps：
   * そろえるものの一覧がない制度に「次のとおりです」と言わず、下書きのひな形がある制度だけ、申請の準備で下書きまで手伝うと言う）。
   * 前の回の答えの、そろえるものの行だけを、その決まりで書きかえたもの（ほかの文・ボタンは前の回のまま）。
   * 受付が終わった回は、さらにあとの回から、終わったことのあとに、前の回の提出先だけ（local-apply.test.ts が確かめる）。ボタンも、制度の行のボタンにそろえた
   * （申請の準備をすすめず、その制度を開くボタンと公式ページ。制度について聞かれたときの答えと同じ）
   */
  const applyNow = (b: ChatReply): ChatReply => {
    const run = b.action?.run;
    const p = run?.kind === 'apply' ? model.programs.find(x => x.id === run.id) : undefined;
    const ap = p?.apply;
    if (!p || !ap) return b;
    const over = isOver(p, today);
    const steps = applySteps(ap, over);
    const list = `\nそろえるものは次のとおりです。\n${ap.needs.map(n => `・${n.name}`).join('\n')}`;
    const lines = `${steps.includes(1) ? list : ''}${steps.includes(2) ? `\n申請の準備では、${DRAFT_HELP}` : ''}`;
    const end = '\n提出はご本人が行います。';
    expect(b.text, run?.kind === 'apply' ? run.id : '').toContain(`${list}${end}`);
    if (!over) return { ...b, text: b.text.replace(`${list}${end}`, `${lines}${end}`) };
    const text = `${b.text.slice(0, b.text.indexOf(`${p.name}の提出先は、`))}前の回の提出先は、${ap.where}でした。次の回では変わることがあります。`;
    expect(b.action, p.id).toEqual({ label: '申請の準備を開く', run: { kind: 'apply', id: p.id } });
    return { text, action: { label: 'この制度を開く', run: { kind: 'program', id: p.id } }, sources: isHttps(p.link.url) ? [{ name: p.name, url: p.link.url }] : undefined };
  };

  /**
   * お金の流れは、あとの回で1つの項目に1つのページになった。項目の名前を言わないボタン「お金の流れを表示」は、開くページの名前を言う
   * （財源をぜんぶ並べた答えは、いちばん大きい財源ではなく、全体のページ）。
   * まとめの答えの出典は、ちがう動きのリンクが同じ名前なら、何件目のものかを添える（リンクの先と並びは、前の回のまま）
   */
  const pageNow = (b: ChatReply): ChatReply => {
    const run = b.action?.run;
    if (b.action?.label === 'お金の流れを表示' && run?.kind === 'flow') {
      const use = model.budget.use.find(u => u.id === run.id);
      const src = model.budget.src.find(s => s.id === run.id);
      if (use) return { ...b, action: { label: `お金の流れ › ${use.name} を表示`, run } };
      if (src && b.text.startsWith('税でいちばん大きいのは')) return { ...b, action: { label: `お金の流れ › ${src.name} を表示`, run } };
      return { ...b, action: { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } } };
    }
    if (run?.kind !== 'updates' || !b.sources) return b;
    const tops = resolveBriefing(model.data.briefing, model.updates).slice(0, 3);
    const at = (url: string): number => tops.findIndex(t => t.update.links.some(l => l.url === url));
    const links = b.sources;
    return { ...b, sources: links.map(l => ({ ...l, name: links.some(o => o.name === l.name && at(o.url) !== at(l.url)) ? `${l.name}（${at(l.url) + 1}件目）` : l.name })) };
  };

  /**
   * 制度の答えは、あとの回で、1つの文につめずに「だれが対象の何か」と金額・担当・いまの状態の行に分けた（中身は前の回の文と同じ）。
   * 条件や対象を聞いていれば、制度を開いた中と同じ条件の行も並べる。ボタンは、立場で絞った一覧ではなく、その制度を開く
   */
  const programNow = (q: string, b: ChatReply): ChatReply => {
    const END = '\n金額と条件は、公式ページで確かめた日の内容です。';
    const NOTE_NOW = `${END}申請の前に、公式ページで最新の条件を確かめてください。`;
    const open = (p: { id: string }) => ({ action: { label: 'この制度を開く', run: { kind: 'program' as const, id: p.id } } });
    const states = `${END}申請の前に、担当省庁のページで最新の条件を確認してください。`;
    if (b.text.endsWith(states)) {
      const lines = b.text.slice(0, -states.length).split('\n');
      const only = lines.length === 1 ? model.programs.find(p => lines[0]!.startsWith(`・${p.name}：`)) : undefined;
      if (only || !/条件|対象|要件/.test(q)) return { ...b, text: `${lines.join('\n')}${NOTE_NOW}`, ...(only ? open(only) : {}) };
      // いくつかの制度の条件を聞いているときは、それぞれの制度を開くボタン
      const ps = lines.map(l => model.programs.find(p => l.startsWith(`・${p.name}：`))!);
      return {
        text: `${lines.join('\n')}\n条件は制度ごとにちがいます。下のボタンで開く制度の「公式ページに書かれている条件」で見られます。${NOTE_NOW}`,
        actions: ps.map(p => ({ label: `${p.name}を開く`, run: { kind: 'program', id: p.id } })),
        sources: b.sources
      };
    }
    const p = model.programs.find(x => b.text.startsWith(`${x.name}は、${x.who}が対象の${x.kind}です。金額の目安は${x.amt}（${x.amtNote}）、担当は${x.by}`));
    const one = `${END}くわしい条件は担当省庁のページで確認してください。`;
    if (!p || !b.text.endsWith(one)) return b;
    const state = b.text.slice(b.text.indexOf(`、担当は${p.by}`) + `、担当は${p.by}`.length, -one.length);
    const quoted = `、いまの状態は「${p.statusText}」です。`;
    const now = state.startsWith(quoted) ? `${p.statusText}。${state.slice(quoted.length)}` : state.replace(/^です。/, '');
    const cond = /条件|対象|要件|資格[はがに]|所得制限/.test(q);
    const list = (head: string, items: readonly string[] = []) => (cond && items.length ? `\n${head}：${items.map(x => `\n・${x}`).join('')}` : '');
    const tail = p.who.endsWith('）') ? p.who.lastIndexOf('（') : p.who.length;
    return {
      ...b,
      text:
        `${p.name}は、${p.who.slice(0, tail)}が対象の${p.kind}です${p.who.slice(tail)}。\n・金額：${p.amt}。${p.amtNote.replace(/。$/, '')}。\n・担当：${p.by}\n・いまの状態：${now}` +
        list('公式ページに書かれている条件', p.criteria) +
        list('自分で確かめること', confirmNow(p, PF0, today)) +
        NOTE_NOW,
      ...open(p)
    };
  };

  /**
   * ことばは、あとの回で、1つのことに1つにそろえた（国の予算・目安・公式ページ・このブラウザー。「制度をさがす」はかぎかっこの中）。
   * 書きかえるのは、この文と出典の文、ボタンの文字だけ。文が見つからなければ、前の回の答えのまま（＝ちがいとして出る）
   */
  const WORDS: readonly (readonly [RegExp, string])[] = [
    [/で、一般会計の([\d.]+%)にあたります。/g, 'で、国の予算の$1にあたります。'],
    [/で、一般会計の財源の([\d.]+%)です。/g, 'で、国の予算の財源の$1です。'],
    // 締切の無い制度には「春と秋」「入学時など」のものもあるので、数は「通年など」（行のことばは、画面の行と同じ）
    [/\nこのほか、通年で受け付ける制度が/, '\nこのほか、通年などで受け付ける制度が'],
    [
      /入力は任意で、この端末に保存されます。$/,
      '入力は任意で、このブラウザーの中にだけ保存します。\n「仕事を辞めた」「家賃が払えない」のように、どんなときのことかを聞いても、使える制度を答えます。'
    ],
    [/\n判定はめやすです。正式な条件は、それぞれの募集要領で確認してください。/, '\n判定は目安です。正式な条件は、それぞれの公式ページで確かめてください。'],
    [/提出はご本人が行います。正式に必要なものは、公募要領や窓口で確認してください。$/, '提出はご本人が行います。正式に必要なものは、公式ページか窓口で確かめてください。'],
    [
      /^入れた設定は、この端末に保存されます。合う制度の判定と、申請の下書きに使います。/,
      '入れた設定は、このブラウザーの中にだけ保存します。合う制度の判定、そろえる書類の一覧、補助金の地域の絞り込み、ウォッチの待ち受けに使います。'
    ]
  ];
  const wordsNow = (b: ChatReply): ChatReply => {
    const act = <A extends ReplyAction | undefined>(a: A): A => (a && a.label === '制度をさがす を表示' ? { ...a, label: '「制度をさがす」を表示' } : a);
    return { ...b, text: WORDS.reduce((t, [re, to]) => t.replace(re, to), b.text).replace(/(?<=（[^（）\n]*)(未了|本院議了|参議院議了|議決不要|閉会中審査)(?=）(?:です。)?$)/gm, plainStage), ...(b.source ? { source: b.source.replace(/^それぞれの一次情報は、/, 'それぞれの公式ページは、') } : {}), ...(b.action ? { action: act(b.action) } : {}), ...(b.actions ? { actions: b.actions.map(act) } : {}) };
  };

  const TAX_ONLY = new Map([
    ['税の動きは？', '税の動きです。'],
    ['税の法律は？', '最近、成立・公布された、税の法律です。']
  ]);

  /**
   * あとの回で、聞かれたことの答えにした質問（右は、いまの答えのはじめ）。前の回は、「こども家庭庁」の「こども」で社会保障の全体の額を、
   * 「データはどこから？」の「どこから」で税収を、増税・減税の動きを聞かれて税収・防衛・いろいろな動きを、「教育の動き」に修学支援新制度を答えていた。
   * 「法案は？」に、法律のほかの動きも並べていた。
   * 国の予算の全体の額と、内訳の名前でもある生活保護の予算（「生活保護・福祉」）は、データにあるのに答えていなかった
   */
  const CHANGED: readonly (readonly [RegExp, string])[] = [
    // 事業のデータ（大きいので、聞かれたときに読む）を読む前の答え。読んだあとの答えは、下の「府省の名前」
    [/^こども家庭庁の予算は？$/, '府省ごとの事業と予算は、「事業と支出先」で見られます。'],
    [/^ガソリン税の暫定税率は？$/, 'この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「ガソリン税 暫定税率」でさがせます。'],
    [/^(?:データはどこから|動きの出典は)？$/, '集めている情報源、集めた日時、答えの作り方は、「このサイトについて」に書いています。'],
    // サイトそのもののことは、本当のことを答える（chat/site.ts）
    [/^このサイトは誰が作っているの？$/, '国や府省の公式サイトではありません。'],
    [/^こんにちは$/, 'こんにちは。'],
    [/^(?:予算|日本の予算は？)$/, `国の予算（${model.fy.label}の一般会計・当初予算）は122.3兆円です。`],
    [/^(?:定額減税はまだ|防衛増税の動きは|減税の動きは)？$/, '税の動きです。'],
    // まだ予算データに無い年度は、どの年度のことかと、その年度の案の額か、まだ入っていないことを言う（前は「聞かれた年度や、補正予算の額ではありません」とだけ。文は draftBudget.test.ts）
    [/^令和9年度予算$/, '令和9年度の予算'],
    [/^来年度の予算は？$/, `来年度（${fyLabel(fyOf(today)! + 1)}）の予算`],
    // 「何に使われているの？」には、何のお金かの説明を先に（前は、額だけ）
    [/^防衛費は何に使われているの？$/, '自衛隊の人件費、装備品の購入や維持、基地の運営などにあてるお金です。'],
    // 載せている情報がいつのものかを聞かれて、制度の一覧で答えていた
    [/^補助金の更新日は？$/, '動きと補助金は、'],
    // 段階で聞かれた法案は、さらにあとの回から、その段階のものだけ（chat/bills.ts。中身は bills.test.ts が確かめる）
    // しくみ・審査・税金のことを聞かれて、いま受付中の制度の一覧で答えていた
    [/^補助金の(?:併用|返還|返済|入金日?|振込)は？$|^給付金の振込日は？$/, '返す必要があるか、いつ振り込まれるか、'],
    [/^補助金の(?:採択(?:率|数|者|後|結果|件数)|審査(?:基準|項目|期間))は？$/, '審査のしかたや、採択される割合は、このサイトには載せていません。'],
    [/^補助金(?:に税金はかかる|は課税される|は非課税|の税金は)？$/, 'ふるさと納税や確定申告、控除など、税金の手続きは、このサイトの制度の一覧にはありません。'],
    [/^返済不要の給付金は？$/, 'どんなときのことかを入れると、そのときに使える制度を答えます。'],
    [/^通常国会の法案は？$|^法案の(?:賛否|提出者|採決|成立時期|内容と目的)は？$/, '法律と法案の動きです。'],
    [/^(?:可決された|可決した)法案は？$/, `${dayText(jstDayOf(data.matters.generatedAt)!, today)}までの記録で、成立した法律は`],
    [/^(?:(?:話題|今国会|審議中|提出中|検討中)の|(?:国会に)?提出された)法案は？$|^法案の審議状況は？$/, `${dayText(jstDayOf(data.matters.generatedAt)!, today)}までの記録で、審議中の法案は`],
    // ふだんの呼び名の制度・申請を代わりにすること・買いたいもの（車）を、制度の一覧で答えていた
    [/^補助金の申請代行は？$/, 'このサイトから申請を送ることはしません。提出は、本人が公式の窓口で行います。'],
    [/^車の補助金は？$/, '事業者・中小企業が対象の制度のうち、対象や条件の説明に「車」と書かれたものはありません。'],
    // 2つの制度をくらべて聞かれて、片方の説明だけを答えていた（chat/sides.ts。中身は sides.test.ts が確かめる）
    [/^(?!人材開発支援助成金).+と人材開発支援助成金のちがいは？$/, '対象・金額・いまの状態は、それぞれ次のとおりです。'],
    [/^補助金と助成金の(?:ちがい|違い)は？$/, '「補助金」と「助成金」のちがいの説明は、このサイトには載せていません。'],
    // 名前の合う制度が2つあるとき、額や対象を聞かれても、受付の文だけを答えていた
    [/^(?:持続化補助金(?:を使(?:って広告を出したい|ってみたい|ったことがない|った会社は)|の対象になる費用は|は(?:いくら出る|何に使える))|小規模の補助金は)？?$/, '名前の合う制度は、2件あります。対象・金額・いまの状態は、それぞれ次のとおりです。'],
    // 年や「規模」「公募」だけが名前の一部と同じ制度（「デジタル化・AI導入補助金2026」）のことにしていた
    [/^(?:2026年度?の補助金|補助金の(?:補助率|公募要領|規模))は？$/, '制度の一覧で、期間を決めて受け付けている制度は'],
    [/^2026年の動きは？$/, '最近の動きです。'],
    // 分野で絞った法律の並びは、どの分野かを言う（年金の法律だけに見せない）
    [/^年金の法律は？$/, '最近、成立・公布された、社会保障に関係する法律'],
    // 市区町村の制度は、ほとんど載せていないのに、国の制度の一覧だけで答えていた
    [/^市の補助金は？$/, '市区町村の制度は、ほとんど載せていません。お住まいの市区町村のページで確かめてください。'],
    // 自分の設定（マイページ）が無くても、「会社」「店」と言っていれば、事業者の制度の一覧
    [/^うちの会社が使える補助金は？$/, '事業者・中小企業が対象の制度は'],
    // さがすボタンに、語の途中で切ったことばや、質問の文そのもの（「まだ間に合う」）を出していた
    [/^(?:まだ間に合う？|？|について教えて|国への支払いは？)$/, CAN],
    [/^AIに聞くとは？$/, `${UNKNOWN}下のボタンで、サイトの中を「AI」でさがせます。`],
    [/^教育の最近の動きは？$/, '教育・科学に関係する動きです。'],
    [/^生活保護(?:の(?:予算|支出)は(?:いくら)?|へ(?:の支出は)|に(?:いくら(?:使って|かけて)いる|使われているお金は|どれくらいのお金を使っている))？$/, '生活保護・福祉は4.7兆円で、社会保障関係費の中の12.1%にあたります。']
  ];
  const changed = (q: string): string | undefined => LATER.get(q)?.[0] ?? CHANGED.find(([re]) => re.test(q))?.[1];

  /** 成立した税の法律も並べた答えは、あとの回で、並べたものがすべて入る一覧（種類を絞らない）を開くことにした */
  const lawsNow = (b: ChatReply): ChatReply => {
    const run = b.action?.run;
    if (!b.action || run?.kind !== 'updates' || run.type !== 'law' || !b.text.includes('（税・')) return b;
    return { ...b, action: { ...b.action, run: { ...run, type: 'all' } } };
  };
  /** 成立した法律の並びは、あとの回から、ぜんぶで何件かを先に言い、新しいものだけを並べたことも言う（bills.test.ts が確かめる）。その文を外す */
  const lawsCut = (text: string): string => text.replace(/^[^\n]+までの記録で、成立した法律は\d+件です。\n/, '').replace(/^(最近、成立・公布された[^\n]*法律)のうち、新しい4件です。/, '$1です。');

  /** 使いみちを決めた法律のある財源（消費税）の答えには、あとの回から、説明のあとにその文を足し、出典に法律を足した */
  const ruleNow = (b: ChatReply): ChatReply => {
    const run = b.action?.run;
    const s = run?.kind === 'flow' ? budget.src.find(x => x.id === run.id) : undefined;
    const law = budget.sources?.find(x => x.id === s?.rule?.src);
    return s?.rule && law && b.text.includes(s.desc) ? { ...b, text: b.text.replace(s.desc, `${s.desc}${s.rule.text}`), sources: [...(b.sources ?? []), { name: law.name, url: law.url }] } : b;
  };
  const HOW_LINE = /^(?:[^\n]+の提出先と、そろえる書類は、載せていません。申請のしかたは、公式ページで確かめてください。|提出先とそろえる書類は、制度ごとにちがいます。「[^」]+の必要な書類は？」のように、1つずつ聞いてください。|問い合わせや相談の窓口は、制度ごとにちがいます。電話番号などは載せていないので、それぞれの公式ページで確かめてください。)\n/;
  /** 立場の制度が5件より多ければ、あとの回から、一覧のボタンを「（立場）の制度をすべて見る」にした。a の文に、並べた件数と残りの件数がそろっているか */
  const listNow = (a: ChatReply, b: ChatReply): ChatReply | null => {
    const m = /^([^\n]+)が対象の制度は(\d+)件です/.exec(a.text);
    if (!m) return null;
    const more = Number(m[2]) - (a.text.match(/^・/gm)?.length ?? 0);
    if (more > 0 !== a.text.includes(`\nほかに${more}件あります。`)) return null;
    const act = (x: ReplyAction): ReplyAction => (more > 0 && x.label === '「制度をさがす」を表示' ? { ...x, label: `${m[1]}の制度をすべて見る` } : x);
    return { text: '', action: b.action && act(b.action), actions: b.actions?.map(act) };
  };

  it('さがすボタンを先に出さないときの答えは、前の回（c473105）の答えと、いまのデータで同じ（立場の答えは、あとの回で直した言い方と一覧。ボタンは同じ。申請で気をつけることの答えのそろえるもの・下書きは、申請の準備の段階にそろえたもの。お金の流れのボタンは、開くページの名前を言うもの）', () => {
    const differ: string[] = [];
    for (const q of all) {
      if (FALLBACK.has(q) || TOPIC.has(q)) continue;
      // 日・期間の締切と、予算がいつ決まるかは、あとの回から、聞かれたことに答える（chat/dues.ts。答えは dues.test.ts が確かめる）
      if (dueAsk(q, today) || budgetWhenAsk(q, model.matters)) continue;
      // 国会や政府が決めたこと・補正予算・決算（「きのう決まったことは？」「閣議決定は？」「補正予算はいくら」）は、あとの回から、記録で答える（chat/basics.ts。答えは basics.test.ts が確かめる）
      if (basicAsk(q, today)) continue;
      // 時期を言って聞かれた法律（「先月成立した法律は？」）は、あとの回から、その間に成立した数と日（chat/bills.ts。答えは bills.test.ts が確かめる）
      if (lawTimeAsk(yearDigits(q), today)) continue;
      // 「税」だけの動きは、あとの回から、種類が「税」の動きだけを並べる
      const tax = TAX_ONLY.get(q);
      if (tax) {
        expect(plain(q).text.split('\n')[0], q).toBe(tax);
        expect(plain(q).action?.run, q).toEqual({ kind: 'updates', type: 'tax', theme: 'all' });
        expect(plain(q).text.split('\n').slice(1).every(l => l.includes('（税')), q).toBe(true);
        continue;
      }
      const now = together(plain(q));
      if (byBillName(q, now)) continue;
      const first = changed(q);
      if (first) {
        expect(now.text.startsWith(first), `${q}：${now.text}`).toBe(true);
        continue;
      }
      // 制度の申請方法・提出先は、あとの回から、申請の準備と同じ答え（site.test.ts が確かめる）。制度を1つに決めずに聞かれたときは、
      // 1つずつ聞く聞き方の1行を先に置く（そのあとは、前の回と同じ）
      if (model.programs.some(p => p.apply && q === `${p.name}の申請方法は？`)) continue;
      const how = HOW_LINE.exec(now.text)?.[0] ?? '';
      if (how) expect(q).toMatch(/申請|申込|提出|書類|手続|問い合わせ|相談|連絡/);
      const a = { ...now, text: lawsCut(now.text.slice(how.length)) };
      const old = ruleNow(wordsNow(programNow(q, lawsNow(pageNow(applyNow(before(q)))))));
      const b = isShort(a) ? shortOf(a, old) : old;
      const list = listNow(a, b);
      const ok = /^[^\n]+が使えそうな制度は\d+件です/.test(b.text)
        ? !!list && same({ text: '', action: a.action, actions: a.actions }, list)
        : same(a, b);
      if (!ok) differ.push(`${q} → ${a.text.split('\n')[0]}（前の回：${b.text.split('\n')[0]}）`);
    }
    expect(differ).toEqual([]);
  });

  it('制度・動きを聞くことばのない、答えられない質問：さがすことばは、支出先の名前（「への支出」「への支払いは」を外す）。外すと1字になるなら外さず、1字ではさがさない', () => {
    for (const [q, w] of FALLBACK) {
      expect(now(q), q).toEqual(w ? { text: `${UNKNOWN}下のボタンで、サイトの中を「${w}」でさがせます。`, actions: [{ label: searchLabel(w), run: { kind: 'search', query: w } }] } : { text: CAN });
    }
  });

  it('答えられない質問の、いくつものことば：どれも入ったものが無ければ、そう言って、当たることば1つでさがすボタン（当たらないボタンは出さない）。ありふれたことばだけでは、さがさない', () => {
    let seen = 0;
    for (const q of [...all, '水道管の更新', '消防車の値段', '熊の駆除の予算', 'ジャンボタニシの対策', '手話通訳の派遣', '盲導犬の育成', '官房機密費の額', '木曽川の堤防']) {
      const a = now(q);
      const m = ALONE_RE.exec(a.text);
      if (!m) continue;
      seen++;
      const ws = m[1]!.slice(1, -1).split('」「');
      expect(hits(ws.join(' ')), q).toBe(false);
      expect(a.action, q).toBeUndefined();
      if (!m[2]) {
        expect(a.actions, q).toBeUndefined();
        continue;
      }
      expect(hits(m[2]), q).toBe(true);
      expect(ws.some(w => w === m[2] || w.slice(0, -1) === m[2]), q).toBe(true);
      expect(a.actions, q).toEqual([{ label: searchLabel(m[2]), run: { kind: 'search', query: m[2] } }]);
      expect(['予算', '対策', '事業', '更新', '値段', '派遣', '育成', '金額', '発表', '政策', '方針'], q).not.toContain(m[2]);
    }
    expect(seen).toBeGreaterThan(3);
    // どのことばも、読む前に伝える（読んだあとで、ほかのことばを足さない）
    const first: string[] = [];
    const second: string[] = [];
    localAnswer('水道管の更新', ctx(), w => (first.push(w), false));
    localAnswer('水道管の更新', ctx(), w => (second.push(w), hits(w)));
    expect(second.filter(w => !first.includes(w))).toEqual([]);
  });

  /** ボタンで開くもの（LATER）のうち、いまのデータでボタンになるもの：「補助金:住宅」は、名前にそのどれかがある受付中の補助金があるとき。ことばは、さがして当たるとき */
  const opened = (w: string): string[] => {
    if (w.startsWith('補助金:')) return w.slice(4).split('/').some(x => filterJGrants(model.data.jgrants.items, { query: x, area: '' }, today).length) ? ['jgrants'] : [];
    if (w === '動き') return model.upById.has(absentIn('電気代の補助は？')?.update ?? '') ? ['update'] : [];
    return /^[a-z-]+$/.test(w) || hits(w) ? [w] : [];
  };

  it('さがすボタンを先に出すのは、話題のことばがあって、さがして当たるときだけ。そのほかは、前の回と同じ答え（同じ文・同じボタン・画面の動き。話題のことばが当たらないときは、見つからなかったことを先に言い、画面は動かさない）', () => {
    for (const q of all) {
      const t = topicOf(q);
      const later = LATER.get(q);
      if (later) {
        const [first, ...opens] = later;
        const a = now(q);
        expect(t, q).toBe('');
        expect(a.text.startsWith(first), `${q}：${a.text}`).toBe(true);
        const runs = [...(a.action ? [a.action] : []), ...(a.actions ?? [])].map(x => x.run);
        expect(runs.map(r => (r.kind === 'program' ? r.id : r.kind === 'programs' ? r.aud : r.kind === 'search' ? r.query : r.kind)), q).toEqual(opens.flatMap(opened));
        continue;
      }
      if (TOPIC.has(q) || basicAsk(q, today) || byBillName(q, now(q))) continue;
      if (NEVER.includes(q)) expect(t, q).toBe('');
      if (topicQs.has(q)) expect(t, q).toBe(topicQs.get(q));
      // いくつものことばは、どれも入ったものが無ければ、1つずつさがした答え（下のテストが確かめる）
      expect(together(untold(now(q), q)), q).toEqual(t && hits(t) ? handOff(t, q) : together(missed(q)));
      // 見つからなかったことを先に言うのは、話題のことばがあるときだけ（どの話題かも言う）
      expect(missedTopic(missed(q)), q).toBe(spendQs.has(q) ? '' : t);
    }
  });

  it('話題のことばを言って補助金や支援を聞くと（TOPIC）、名前や説明にそのことばのある制度と受付中の補助金を並べる。画面は動かさない。ボタンで開く一覧の数は、答えに書いた数と同じ', () => {
    const held = Object.values(modelCorpora(bare, today));
    for (const [q, topic] of TOPIC) {
      const a = now(q);
      const where = `${q}：${a.text}`;
      expect(a.action, q).toBeUndefined();
      expect(a.text, q).not.toContain('決まった規則では答えられません');
      const acts = a.actions ?? [];
      // 名前にも説明にも、サイトのほかのデータにも無い：見つからなかったと言って、いまの制度と補助金の数だけ
      if (/見つかりませんでした/.test(a.text)) {
        expect(hits(topic), q).toBe(false);
        expect(a.text.split('\n')[0], q).toBe(`「${topic}」ということばは、このサイトのデータには見つかりませんでした。`);
        expect(a.text, q).not.toMatch(/^・/m);
        expect(acts.map(x => x.run), q).toEqual([{ kind: 'programs', aud: 'all' }, { kind: 'programs', aud: 'jgrants' }]);
        continue;
      }
      // 答えに書いた補助金の数（都道府県だけなら、その地域のものと、全国が対象のものの合計）は、ボタンで開く一覧の数
      const run = acts.find(x => x.run.kind === 'programs' && x.run.aud === 'jgrants')?.run;
      const store = new AppStore(model, env);
      if (run) runViewAction(store, run);
      const { jgQuery, jgArea } = store.getState();
      const page = run ? filterJGrants(model.data.jgrants.items, { query: jgQuery, area: jgArea }, today) : [];
      const counts = [...a.text.matchAll(/^(?:受付中の補助金（Jグランツ）で|ほかの地域が対象のものは|全国が対象のものは).*?(\d+)件(?:です|あります)/gm)].map(m => Number(m[1]));
      expect(counts.reduce((n, x) => n + x, 0), where).toBe(page.length);
      // 並べた制度には、名前か説明に、そのことばがある
      const names = a.text.split('\n').flatMap(l => model.programs.filter(p => l.startsWith(`・${p.name}：`)));
      for (const p of names) for (const w of topic.split(' ')) expect([p.name, ...(p.aka ?? []), p.scene, p.who].join('\n').toLowerCase(), `${q}：${p.name}`).toContain(w.toLowerCase());
      // さがすボタンは、当たるときだけ（並べるものがあれば、手元のデータで。無ければ、事業・支出先・国のデータの目録も）。都道府県の名前だけなら、出さない
      const none = /いまの一覧にはありません|対象のものはありません/.test(a.text);
      const found = none ? hits(topic) : held.some(c => anyMatch(c, parseQuery(topic)));
      const search = acts.flatMap(x => (x.run.kind === 'search' ? [x.run.query] : []));
      expect(search, where).toEqual(found && !/^(?:東京都?|大阪|北海道)$/.test(topic) ? [topic] : []);
    }
  });

  it('話題のことばがあるのは、書き出した質問（HANDOFF・HANDOFF_MORE）と、制度の名前での予算・支出の質問だけ（データの中身によらない。さがすボタンを先に出すのは、そのことばで当たるとき）', () => {
    expect(all.filter(q => !spendQs.has(q) && !topicQs.has(q) && topicOf(q))).toEqual([]);
  });

  it('どの制度の名前でも：もらえる額・対象・受付・使い方の聞き方は、前の回と同じ答えで、「いくら出る？」には答える。予算・支出の質問は、名前のまま（予算の名前が入った名前も）', () => {
    for (const p of model.programs) {
      for (const q of QUESTIONS.forms.filter(f => !SPEND_FORMS.includes(f)).map(f => f.replace('{N}', p.name))) {
        expect(topicOf(q), q).toBe('');
        expect(now(q), q).toEqual(plain(q));
      }
      expect(now(`${p.name}はいくら出る？`).text, p.name).not.toContain('決まった規則では答えられません');
      for (const f of SPEND_FORMS) {
        const q = f.replace('{N}', p.name);
        expect(topicOf(q), q).toBe(changed(q) ? '' : p.name);
      }
    }
  });

  it('さがすボタンのことばは、打ったままのまとまり（2字以上）か制度の名前そのもの。質問に出てくる制度の名前の一部にはならない', () => {
    for (const q of all) {
      const t = topicOf(q);
      if (!t) continue;
      const named = model.programs.filter(p => q.includes(p.name)).map(p => p.name);
      if (named.includes(t)) continue;
      for (const w of t.split(' ')) {
        expect(wholeRuns(q), `${q}：${w}`).toContain(w);
        expect([...w].length, `${q}：${w}`).toBeGreaterThanOrEqual(2);
        for (const n of model.programs.map(p => p.name)) if (q.includes(n)) expect(n.includes(w), `${q}：${w} は「${n}」の一部`).toBe(false);
      }
    }
  });

  /** 語の切れ目（local.ts の決まり P を、ここでは別に書いたもの）：何もない所・空白・文の区切り（「…」「‥」「→」「⇒」も）とかっこ */
  const EDGE = /^[\s、。，,､｡？?！!・･…‥→⇒「」『』｢｣（）()【】［］[\]〈〉《》〔〕｛｝{}＜＞<>“”"〝〟«»]$/u;
  const ONE = ['の', 'は', 'が', 'を', 'に', 'へ', 'と', 'で', 'や', 'も'];
  /** 助詞（ひとつか、2つ続けたもの） */
  const PARTICLES = new Set([...ONE, 'から', 'まで', 'より', 'など', 'について'].flatMap(a => [a, ...ONE.map(b => a + b)]));
  const isKana = (c: string | undefined): boolean => c !== undefined && c >= 'ぁ' && c <= 'ゟ';
  /**
   * 質問の at から始まる w の、前と後ろ。strict なら、話題の決まりと同じ切れ目（となりのかなは、ちょうど助詞のときだけ。前は「いま」なども、後ろは「って」「はいま」なども）。
   * strict でなければ、となりが英数字・漢字・カタカナ・記号（ハイフンなど）でないこと（語の途中で切っていない）
   */
  const bounded = (q: string, at: number, w: string, strict: boolean): boolean => {
    const end = at + w.length;
    let b = at;
    while (b > 0 && isKana(q[b - 1])) b--;
    let e = end;
    while (e < q.length && isKana(q[e])) e++;
    const before = q.slice(b, at);
    const after = q.slice(end, e);
    const edge = (c: string | undefined): boolean => c === undefined || EDGE.test(c);
    if (!strict) return (!!before || edge(q[at - 1])) && (!!after || edge(q[end]));
    const okBefore = before ? PARTICLES.has(before) || ['いま', 'まだ', 'どんな', 'これから', 'とくに', 'もっと', 'すべて'].includes(before) : edge(q[at - 1]);
    const okAfter = after ? [...PARTICLES, 'って'].some(p => after === p || after === `${p}いま` || after === `${p}まだ`) : edge(q[end]);
    return okBefore && okAfter;
  };
  /** w が、質問の中のどこかで、両側とも切れ目で区切られて出てくるか */
  const occursWhole = (q: string, w: string, strict: boolean): boolean => {
    for (let at = q.indexOf(w); at >= 0; at = q.indexOf(w, at + 1)) if (bounded(q, at, w, strict)) return true;
    return false;
  };

  it('どの質問でも、さがすボタンのことばは、質問の中で両側とも語の切れ目で区切られている（「e-Tax」の「Tax」、「3分の1」の「3分」、「緑の基金」の「基金」は出さない）', () => {
    const names = new Set(model.programs.map(p => p.name));
    for (const q of all) {
      // 話題のことば（さがすボタンを先に出すときのことば）：話題の決まりと同じ切れ目（制度の名前そのものは、名前のまま）
      const t = topicOf(q);
      if (t && !names.has(t)) for (const w of t.split(' ')) expect(occursWhole(q, w, true), `${q}：「${w}」`).toBe(true);
      // いまの答えの、どのさがすボタンも：語の途中で切っていない（決まりで答えられない質問の、質問のことばでさがすボタンも）
      for (const a of [...(now(q).actions ?? []), ...(localAnswer(q, ctx(), () => true).actions ?? [])]) {
        // 「審議中」でさがすボタンは、審議中の法案を並べた答えの、段階のことば（chat/bills.ts）
        if (a.run.kind !== 'search' || ((billAsk(q) || basicAsk(q, today)?.kind === 'debate') && a.run.query === '審議中')) continue;
        // ふだんの呼び名で聞かれた制度の、予算や動きは、その制度の名前でさがす（質問の中には、その名前は無い）
        const called = model.programs.some(p => p.name.replace(/（[^（）]*）$/, '') === (a.run.kind === 'search' ? a.run.query : ''));
        if (called && !q.includes(a.run.query)) {
          expect(now(q).text, q).toMatch(/^「[^」]+」にあたる国の制度は、/);
          continue;
        }
        // 一覧に載せていないこと（needs.ts）は、決めておいたことばでさがす（「ひきこもり支援」の「ひきこもり」）
        if (absentIn(q)?.word === a.run.query) {
          expect(q, q).toContain(a.run.query);
          continue;
        }
        const ws = names.has(a.run.query) ? [a.run.query] : a.run.query.split(' ');
        for (const w of ws) expect(occursWhole(q, w, false), `${q}：「${w}」`).toBe(true);
      }
    }
  });
});

/**
 * 人が打つ聞き方（かな・短いことば・ならべた2つ・前の答えの続き）。前は、聞かれたことと別のことを答えていたか、
 * データにあるのに答えられなかったもの。右は、いまの答えのはじめと、開くページ（action が無いものは null）
 */
describe('かんたん応答（実際のデータ）：聞かれたことに答える', () => {
  const at = (hash: string): AppStore => new AppStore(model, { ...env, readHash: () => hash });
  const check = (q: string, text: string | RegExp, run: object | null, store?: AppStore): void => {
    const a = ask(q, store);
    if (typeof text === 'string') expect(a.text.slice(0, text.length), q).toBe(text);
    else expect(a.text, q).toMatch(text);
    if (run) expect(a.action?.run, q).toMatchObject(run);
    else expect(a.action, q).toBeUndefined();
  };
  const cho = (oku: number): string => `${(Math.round(oku / 1000) / 10).toFixed(1)}兆円`;
  const use = (id: string) => model.useById.get(id)!;

  it('かなの「すくない」「ちいさい」、「減ったところ」「削られた予算」：いちばん小さいもの・減ったもので答える', () => {
    const small = ask('一番少ない支出は？');
    for (const q of ['一番すくないのは？', 'いちばんちいさい支出は？']) expect(ask(q), q).toEqual(small);
    expect(small.text).toMatch(/^使いみちでいちばん小さいのは/);
    const down = ask('一番減った予算は？');
    for (const q of ['予算が減ったところは？', '削られた予算は？', '減らされたのは何']) expect(ask(q), q).toEqual(down);
    // 分野のことばでも、その分野の内訳でくらべる（名前に「教育」のある制度の答えにしない）
    check('教育の中で一番増えたのは？', /^教育・科学の内訳でいちばん増えたのは/, { kind: 'flow' });
    check('教育の動き', '教育・科学に関係する動きです。', { kind: 'updates', theme: 'edu' });
  });

  it('「2番目に大きい支出は？」：いちばん大きいものと、その次を並べる答え（図は大きい順）', () => {
    const top = [...model.budget.use].sort((a, b) => (b.exact?.oku ?? 0) - (a.exact?.oku ?? 0));
    for (const q of ['2番目に大きい支出は？', '二番目に多い支出は？', '事業費が一番多い分野は？']) {
      check(q, `使いみちでいちばん大きいのは${top[0]!.name}の`, { kind: 'flow', id: top[0]!.id });
      expect(ask(q).text, q).toContain(`次が${top[1]!.name}`);
    }
  });

  it('省庁・事業・会社の順位は、分野の順位で答えず、「事業と支出先」のボタンを出す', () => {
    for (const q of ['一番予算が多い省は？', '一番予算が少ない省庁は？', '一番金額が大きい事業は？', '一番もらっている会社は？']) {
      check(q, 'この質問には、決まった規則では答えられません。府省・事業・支出先ごとの額は、「事業と支出先」で見られます。', null);
      expect(ask(q).actions?.map(a => a.run), q).toEqual([{ kind: 'view', view: 'projects' }]);
    }
  });

  it('税率がいつ変わるか：数字や「いつ」の並びがちがっても、成立した法律で。いまの税率（10%）や、データにない税の率は、その法律で答えない', () => {
    const law = ask('消費税はいつ下がる？');
    expect(law.action?.run).toEqual({ kind: 'update', id: 'curated:vat' });
    for (const q of ['消費税いつまで1%？', '消費税1%いつから', '税率が変わるのはいつ？']) expect(ask(q), q).toEqual(law);
    expect(ask('いつ下がるの？', at('flow/consumption')).text).toBe(law.text);
    check('消費税10%いつから', '消費税は', { kind: 'flow', id: 'consumption' });
    check('ガソリンの暫定税率いつなくなる', 'この質問には、決まった規則では答えられません。', null);
  });

  it('増税・減税・税制改正：税収や防衛の額で答えない（変わることの説明にあれば、それを。ことばが載っていなければ、そう言ってから税の動き）。財源の名前にない税は、額が無いと言う', () => {
    // 税制改正の動きは、いちばん新しい大綱の説明
    expect(ask('税制改正の動きは？')).toEqual(ask('税制改正の大綱は？'));
    // 「防衛増税」は、できた法律の「変わること」の呼び方
    const name = '所得税に上乗せする、防衛のための税';
    const turn = changeNamed(name, model.visibleUpdates)!;
    check('防衛増税はいつから', `「${name}」は、成立した法律`, { kind: 'update', id: rowKey(turn.u, turn.i) });
    for (const q of ['減税の法律は？', '減税される？']) {
      // 「減税」ということばが、変わることの説明にあれば（多くて並べられないとき）、税の法律の動き
      check(q, /^(?:この質問には、決まった規則では答えられません。下のボタンで|「[^」]+」のことは、次の動きの説明にあります。\n・|「[^」]+」ということばは、このサイトのデータには見つかりませんでした。かわりに、税の動きを並べます。\n|(?:最近、成立・公布された、)?税の(?:法律|動き)です。\n・)/, null);
    }
    check('固定資産税はいくら？', '「固定資産税」だけの額は、お金の流れのデータにはありません。', null);
    check('相続税いくら', '「相続税」だけの額は、お金の流れのデータにはありません。「その他の税」に入っています。\nその他の税は', { kind: 'flow', id: 'othertax' });
  });

  // 「補正予算はいくら？」は、記録にある補正予算の説明（chat/basics.test.ts）
  it('国の予算の全体の額。ほかの年度や、分野の補正予算を聞かれたら、いまの年度の当初予算の額だと先に言う', () => {
    const total = `国の予算（${model.fy.label}の${model.fy.kind}）は${cho(model.fy.exact!.oku)}です。`;
    for (const q of ['国の予算はいくら', '予算の総額教えて', `${model.fy.label}の予算は？`, '歳出は', '国家予算は']) check(q, total, { kind: 'view', view: 'flow' });
    check('国の収入は？', '財源', { kind: 'view', view: 'flow' });
    const lead = `下の額は、${model.fy.label}の当初予算です。聞かれた年度や、補正予算の額ではありません。\n`;
    // 10年の推移に無い年度（ある年度なら、その額を先に：chat/flowAsk.test.ts）
    check('防衛費の補正予算は？', `${lead}防衛関係費は`, { kind: 'flow', id: 'defense' });
    check('平成20年度の防衛費は？', /^平成20年度の額は、載せていません。いちばん古いのは平成\d+年度の当初予算で、防衛関係費は[\d.]+兆円です。\n下の額は、令和\d+年度の当初予算です。\n防衛関係費は/, { kind: 'flow', id: 'defense' });
    // まだ無い年度は、どの年度かを言う（chat/when.test.ts）
    const next = fyOf(today)! + 1;
    check('来年度の防衛費は？', new RegExp(`${nextBudgetLine(`来年度（${fyLabel(next)}）`, next).source.replace(/\$$/, '')}\n防衛関係費は`), { kind: 'flow', id: 'defense' });
    for (const q of [`${model.fy.label}の防衛費は？`, '防衛費は去年より増えた？']) check(q, '防衛関係費は', { kind: 'flow', id: 'defense' });
  });

  it('2つをならべて聞く言い方（「あと」「それと」「〜は〜より」「何倍」）は、どちらにも答える', () => {
    for (const q of ['防衛費いくら？あと教育費も', '防衛費あと教育費', '防衛費それと教育費']) expect(ask(q).actions?.map(a => a.run), q).toMatchObject([{ id: 'defense' }, { id: 'edu' }]);
    expect(ask('こども予算と防衛費どっちが多い？').actions?.map(a => a.run)).toMatchObject([{ id: 's-child' }, { id: 'defense' }]);
    const more = ask('防衛費は教育費より多い？');
    expect(more.text).toMatch(/\n防衛のほうが、教育・科学より.+多いです。$/);
    const x = use('defense').exact!.oku / use('edu').exact!.oku;
    expect(ask('防衛費は教育費の何倍？').text.endsWith(`\n防衛は、教育・科学の約${x.toFixed(1)}倍です。`)).toBe(true);
  });

  it('制度の名前のすぐあとに助詞なしで続く質問は、その制度。「こども予算」は子ども・子育ての内訳、長い語の一部（「こども家庭庁」）は分野の額で答えない', () => {
    check('児童手当いくらもらえるの', '児童手当は、', { kind: 'program', id: 'jidou' });
    check('こども予算はいくら', '子ども・子育ては', { kind: 'flow', id: 's-child' });
    check('生活保護の予算はいくら', '生活保護・福祉は', { kind: 'flow', id: 's-welfare' });
    // 「生活保護」の制度のことを聞いていれば、制度
    for (const q of ['生活保護はいくらもらえる？', '生活保護で支出した経費は対象？']) check(q, '生活保護は、', { kind: 'program', id: 'seiho' });
    check('こども家庭庁の予算は？', '府省ごとの事業と予算は、「事業と支出先」で見られます。', null);
    // ふだんの呼び名は、その制度
    check('大学無償化は', '「大学無償化」にあたる国の制度は、高等教育の修学支援新制度', { kind: 'program', id: 'koutou-shugaku' });
    check('子ども手当いくら', '「子ども手当」にあたる国の制度は、児童手当です。', { kind: 'program', id: 'jidou' });
    // 「地域の補助金」を、名前に「地域」のある制度の質問としない
    expect(ask('地域の補助金をさがしたい')).toEqual(ask('補助金をさがしたい'));
  });

  it('開いている制度・予算の項目の続きの質問（「条件は？」「締切は？」「内訳は？」）は、その制度・その項目のこと。開いていなければ、当てはめない', () => {
    const p = model.programs.find(x => x.id === 'jidou')!;
    // もう開いているページのボタンは、押したときだけ（actions）
    const open = (q: string, text: string, run: object, hash: string): void => {
      check(q, text, null, at(hash));
      expect(ask(q, at(hash)).actions?.[0]?.run, q).toMatchObject(run);
    };
    for (const q of ['条件は？', 'いくら？', '対象は？', '自分は対象？']) open(q, `${p.name}は、`, { kind: 'program', id: p.id }, `find/${p.id}`);
    for (const q of ['締切は？', '締め切りいつ？', '申請はいつまで？']) open(q, `・${p.name}：`, { kind: 'program', id: p.id }, `find/${p.id}`);
    expect(ask('条件は？', at(`find/${p.id}`)).text).toContain('公式ページに書かれている条件');
    check('必要な書類は？', `${p.name}の提出先は`, { kind: 'apply', id: p.id }, at(`find/${p.id}`));
    check('内訳は？', '防衛関係費は', { kind: 'flow', id: 'defense' }, at('flow/defense'));
    check('税率は？', '消費税は', { kind: 'flow', id: 'consumption' }, at('flow/consumption'));
    // ほかのことを聞けば、そのこと
    check('防衛費は？', '防衛関係費は', { kind: 'flow', id: 'defense' }, at(`find/${p.id}`));
    for (const h of ['home', 'flow', 'find']) check('条件は？', 'この質問には、決まった規則では答えられません。', null, at(h));
    for (const h of ['home', 'find']) check('内訳は？', 'この質問には、決まった規則では答えられません。', null, at(h));
    // お金の流れの、全体の図を開いていれば、国の予算のこと
    for (const q of ['内訳は？', 'いくら？']) check(q, `国の予算（${model.fy.label}`, { kind: 'view', view: 'flow' }, at('flow'));
  });

  it('このサイトのこと（出典・使い方・消し方・申請を送れるか・画面の名前）：予算や税収で答えない', () => {
    for (const q of ['データはどこから？', '出典は？']) {
      check(q, '集めている情報源、集めた日時、答えの作り方は、「このサイトについて」に書いています。', null);
      expect(ask(q).actions?.[0]?.run, q).toEqual({ kind: 'view', view: 'about' });
    }
    for (const q of ['全部消したい', '設定を消す方法は？', '履歴を消して']) check(q, 'マイページの「すべて消す」で、', null);
    // 政策のことを聞いていれば、消し方ではない
    expect(ask('規制をすべて削除する法律は？').text).not.toContain('マイページ');
    // 題を「」で引いた質問は、題のことばが何でも、その動き
    for (const u of model.updates.filter(u => !u.noise && !/[「」]/.test(u.title))) expect(ask(`「${u.title}」について教えて`).text, u.title).not.toMatch(/^(?:集めている情報源|マイページの「すべて消す」|このサイトから申請を)/);
    check('申請はここでできるの？', 'このサイトから申請を送ることはしません。提出は、本人が公式の窓口で行います。', null);
    for (const [q, view] of [['お金の流れを見せて', 'flow'], ['マイページを開いて', 'me'], ['ウォッチを見せて', 'watch']]) check(q!, `${q!.split(/を/)[0]}を開きます。`, { kind: 'view', view });
    // 制度の「使い方」は、制度の答え
    check('教育訓練給付金の使い方は？', '教育訓練給付金は、', { kind: 'program', id: 'kunren' });
  });

  it('ふだんのことばで聞いた法案（「献金の法案は？」「車の盗難の法案は？」）：正式な名前か、人が書いた題と呼び方に当たる法案を、もらさず、中身を書いた名前で', () => {
    const bills = model.matters.filter(m => m.id.startsWith('gian:'));
    const written = (m: (typeof bills)[number]) => model.updates.find(u => u.changes?.length && (u.id === m.id || m.updateIds.includes(u.id)));
    const calls = (m: (typeof bills)[number]): string[] => {
      const u = written(m);
      return [m.title, ...(u ? [u.title, ...u.changes!.flatMap(c => [c.name, ...(c.aka ?? [])])] : [])];
    };
    let said = 0;
    for (const w of ['献金', '寄附', '政党', '空き家', '下請け', '窃盗', '盗難', '自動車', '脱炭素', '国籍', '年金', '高校', '特別市', '解散', '障害', 'ものづくり', '中小企業', '高額療養費']) {
      const mine = bills.filter(m => calls(m).some(t => t.includes(w)));
      if (!mine.length) continue;
      const lines = ask(`${w}の法案は？`).text.split('\n');
      if (mine.length > 8) continue;
      for (const m of mine) {
        const u = written(m);
        const name = u ? u.changes![0]!.name : m.title.replace(/に関する法律案?$|(?:の一部)?を改正する法律案?$/, '');
        expect(lines.some(l => l.includes(name)), `${w}：${name}`).toBe(true);
        said += u ? 1 : 0;
      }
      // どの法案か聞き返したり、別の話で答えたりしない
      expect(lines.join('\n'), w).not.toMatch(/どれのことか|決まった規則では答えられません/);
    }
    expect(said).toBeGreaterThan(0);
  });

  it('「法案は？」は、国会の法案だけ（審議中のものと、ほかの法案の数）', () => {
    check('法案は？', /^(?:\d{4}年)?\d+月\d+日（.）までの記録で、審議中の法案は(?:\d+件です|ありません)。/, { kind: 'updates', type: 'law' });
    for (const l of ask('法案は？').text.split('\n').filter(x => x.startsWith('・'))) expect(l).toMatch(/：[衆参]議院で/);
  });
});
