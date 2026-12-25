import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanCatalog, cleanRsIndex, cleanRsPayees } from '../data/lazy.ts';
import { cleanJGrants, cleanMatters, cleanPrograms, cleanUpdates, isBudget, type AppData } from '../data/load.ts';
import { buildModel, type Model } from '../data/model.ts';
import { applySteps, DRAFT_HELP } from '../lib/apply.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { fitList, groupPrograms, isOver, orderMatches, programsFor, statusWord } from '../lib/find.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { matchPrograms, type Match } from '../lib/match.ts';
import { type Profile } from '../lib/profile.ts';
import { datasetsCorpus, modelCorpora, payeesCorpus, projectsCorpus } from '../lib/search/corpora.ts';
import { anyMatch, parseQuery } from '../lib/search/engine.ts';
import type { Corpus } from '../lib/search/types.ts';
import { isHttps, isPassedLaw, matchesQuery, resolveBriefing } from '../lib/updates.ts';
import { AppStore, findModeOf, type Env } from '../state/store.ts';
import { runViewAction, searchLabel } from './actions.ts';
import { billAnswer } from './bills.ts';
import { readDue } from './due.ts';
import { readGrantTopic } from './grantTopic.ts';
import { lifeOf } from './life.ts';
import { budgetNamesIn, localAnswer, topicRun, wholeRuns } from './local.ts';
import { localAnswer as round1Answer } from './local.round1.ts';
import { matchTheme } from './money.ts';
import { ansUpdate } from './parts.ts';
import { screenLabel } from './screen.ts';
import { readSize } from './size.ts';
import type { ChatContext, ChatReply, ReplyAction, ViewAction } from './types.ts';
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
  /** 答えの「・名前：…」の行の名前 */
  const listed = (text: string): string[] => text.split('\n').filter(l => l.startsWith('・')).map(l => l.slice(1, l.indexOf('：')));
  const byName = (name: string) => model.programs.find(p => p.name === name);
  /** 「制度をさがす」の「あなたに合う制度」に並ぶ順（組ごと。対象外の見込みを除く） */
  const findList = (pf: Profile) => fitList(groupPrograms(matchPrograms(model.programs, pf), today));
  const jgN = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today).length;

  it('「いま受付中の補助金は？」：受付中の制度を、すべて「制度をさがす」と同じ決まりで締切の近い順に。ほかの状態は、制度の行と同じ状態のことばで名前を。Jグランツは一覧と同じ数', () => {
    const same: Match = { lv: 'maybe', why: [], ask: [], confirm: [], checks: [] };
    const openIn = (ps: readonly Program[]) => orderMatches(ps.filter(p => p.status !== 'always').map(p => ({ p, m: same })), today).map(x => x.p).filter(p => statusWord(p, today) === '受付中');
    // データの日に、受付中の制度か受付中の補助金（Jグランツ）が無ければ、実際のものを写して受付中にしたものを足したデータで確かめる
    // （search/real.test.ts と同じやり方。id は「syn:」「syn」で、名前は「確かめ用の」で始める。答えの行は「・名前：…」なので、名前に「：」は入れない）。締切は、データの日の30日あと
    let m = model;
    if (!openIn(model.programs).length || !jgN) {
      const src = model.programs.find(p => p.status !== 'always');
      if (!src) throw new Error('期間を決めて受け付ける制度が、データに1つもありません');
      const prog: Program = { ...src, id: `syn:${src.id}`, name: `確かめ用の${src.name}`, status: 'open', deadline: addDays(today, 30) };
      delete prog.cutoffs;
      const g0: JGrant = data.jgrants.items.find(g => !g.procedure) ?? { id: '', title: '補助金', area: '全国', maxAmount: null, url: 'https://www.jgrants-portal.go.jp/subsidy/syn', start: null, end: null, employees: null };
      const grant: JGrant = { ...g0, id: `syn${g0.id}`, title: `確かめ用の${g0.title}`, start: addDays(today, -20), end: addDays(today, 30) };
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
    expect(a.text).toContain(`通年で受け付ける制度が${m.programs.length - rounds.length}件あります。`);
    expect(jgOpen).toBeGreaterThan(0);
    expect(lines.at(-1)).toBe(`受付中の補助金（Jグランツ）は${jgOpen}件です。`);
    expect(a.actions?.[0]?.run).toEqual({ kind: 'programs', aud: 'jgrants' });
    expect(a.action?.run).toEqual({ kind: 'programs', aud: 'all' });
  });

  /** 答えのはじめの行の数（「…は11件です」） */
  const said = (text: string): number => Number((/は(\d+)件です/.exec(text.split('\n')[0] ?? '') ?? [])[1] ?? NaN);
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
        for (const n of listed(a.text)) expect(a.text.split('\n').find(l => l.startsWith(`・${n}：`)), n).toContain(statusWord(byName(n)!, today));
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
      ['半導体の事業は？', '半導体 事業'],
      ['三菱重工業にいくら払った？', '三菱重工業'],
      ['物価高', '物価高'],
      ['令和9年度予算はいまどの段階？', '令和9年度予算']
    ] as const) {
      const a = ask(q);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'search', query: w }]);
    }
  });
});

describe('かんたん応答：規則の知らない話題のことば（実際のデータ）。前の回（c473105）と同じ答えか、条件がそろったときだけ、さがすボタンを先に', () => {
  const UNKNOWN = 'この質問には、決まった規則では答えられません。';
  /** くらべる質問（local.questions.json）：ふだんの質問と、制度の名前を入れて聞く形（{N}。一覧のどの制度の名前でも聞く） */
  const QUESTIONS = JSON.parse(readFileSync(fileURLToPath(new URL('./local.questions.json', import.meta.url)), 'utf8')) as { questions: string[]; forms: string[] };
  /** さがすの画面と同じ7種類（画面のデータの4種類と、要るときに読む事業・支出先・国のデータの目録）。かんたん応答の provider と同じ */
  const later = [cleanRsIndex(read('rs/index.json')), cleanRsPayees(read('rs/payees.json')), cleanCatalog(read('catalog/datasets.json'))] as const;
  const corpora: Corpus[] = [
    ...Object.values(modelCorpora(model, today)),
    ...(later[0] ? [projectsCorpus(later[0])] : []),
    ...(later[1] ? [payeesCorpus(later[1])] : []),
    ...(later[2] ? [datasetsCorpus(later[2])] : [])
  ].filter((c): c is Corpus => !!c);
  const hits = (w: string): boolean => {
    const q = parseQuery(w);
    return corpora.some(c => anyMatch(c, q));
  };
  const ctx = (): ChatContext => ctxOf(new AppStore(model, env));
  /** いまの答え（provider と同じく、7種類でさがして当たるときだけ、さがすボタンを先に） */
  const now = (q: string) => localAnswer(q, ctx(), hits);
  /** ボタンの名前だけ、いまの「制度をさがす」のメニューの名前（「受付中の補助金」）にそろえる。開くものは同じ */
  const grantsLabel = (x: ReplyAction): ReplyAction => (x.label === '受付中の補助金（Jグランツ）を表示' ? { ...x, label: '受付中の補助金を表示' } : x);
  /** 前の回の答え（local.round1.ts：コミット c473105 の src/chat/local.ts をそのまま写したもの）を、いまのデータで */
  const before = (q: string): ChatReply => {
    const a = round1Answer(q, ctx());
    return { ...a, ...(a.action ? { action: grantsLabel(a.action) } : {}), ...(a.actions ? { actions: a.actions.map(grantsLabel) } : {}) };
  };
  /** 前の回と同じ答え：さがすボタンを先に出さないとき（どのことばも当たらないとしたとき）の答え */
  const plain = (q: string) => localAnswer(q, ctx(), () => false);
  /** 話題のことば：どのことばも当たるとしたときに、さがすボタンに出ることば（データの中身によらない）。前の回と同じ答えになる質問は '' */
  const topicOf = (q: string): string => {
    const a = localAnswer(q, ctx(), () => true);
    const run = a.actions?.[0]?.run;
    return a.text.startsWith(UNKNOWN) && !plain(q).text.startsWith(UNKNOWN) && run?.kind === 'search' ? run.query : '';
  };
  /** さがすボタンを先に出す答え（ことばでさがすボタンと、前の回の答えのボタンを2つめに。画面は動かさない） */
  const handOff = (w: string, q: string): ChatReply => {
    const also = plain(q).action;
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
  ...'働き方改革の動きは？ 賃上げに関する最近の動きは？ 買い物弱者の支援は？ 値上げの動きは？ 値上げ対策の給付金は？ 引き上げの動きは？ 見直しの動きは？ 取り組みの補助金は？ 取り組みの動きは？ 住み替えの支援は？ 引っ越しの補助金は？ 一番大きい動きは？ 新しい半導体の補助金は？'.split(' '),
  // この回の確かめで見つかった、ふつうのことば：「できる」の付く語・ようす・時・一覧と受付の状態の語、
  // 助詞で始まる・終わるだけのかなとつながった語（「ふるさと納税」「支払ってもらえる」「子どもの貧困対策」）、日付（「12/5」）
  ...'利用できる補助金は？ 利用できる制度は？ 活用できる補助金は？ 受給できる給付金は？ 併用できる補助金は？ 電子申請できる補助金は？ 簡単に申請できる補助金は？ 無料で使える制度は？ 気軽に使える制度は？ 手軽に使える制度は？ 有料の制度は？'.split(' '),
  ...'過去の動きは？ 以前の動きは？ 毎日の動きは？ 毎週の動きは？ 平日の動きは？ 休日の動きは？ 祝日の動きは？ 通年の補助金は？ R8の補助金は？ R8年度の補助金は？ 来春の補助金は？ 3月末締切の補助金は？ あと1週間で締切の補助金は？ 3日以内に締切の補助金は？ 4月以降の補助金は？ 将来の制度は？ 現状の制度は？'.split(' '),
  ...'高額の補助金は？ 少額の補助金は？ 大型の補助金は？ 小型の補助金は？ 特別の給付金は？ 緊急の動きは？ 臨時国会の動きは？ 通常国会の法案は？ 現行の制度は？ 既存の制度は？ 新設の制度は？ 独自の制度は？ 優先の制度は？ 実際の補助金は？ 本当の制度は？ 普通の補助金は？ 特定の補助金は？ 個別の補助金は？ 各種の補助金は？ 複数の補助金は？ 多数の制度は？ 類似の制度は？ 返済不要の補助金は？ 返済のいらない補助金は？'.split(' '),
  ...'給付金の支給日は？ 給付金の振込日は？ 補助金の倍率は？ 補助金の利用者は？ 補助金の目的は？ 補助金の総額は？ 審議中の法案は？ 検討中の法案は？ 実施中の補助金は？ 受付終了の補助金は？ 受付開始の補助金は？ 補助金の注意点は？ 補助金のメリットは？ 補助金の相談先は？ 給付金の所得制限は？ 所得制限のない給付金は？ 年収300万円でも使える制度は？ 郵送で申請できる補助金は？ オンラインで申請できる補助金は？ 各省庁の動きは？ 省庁の動きは？ 国内の動きは？ お米の値段の動きは？'.split(' '),
  ...'ふるさと納税の制度は？ ふるさと納税の動きは？ 支払ってもらえる給付金は？ 12/5の動きは？ 子どもの貧困対策の支援は？'.split(' '),
  // 4回めの確かめの2組（ふつうの質問の形で、規則の知らない語を入れたもの）のうち、決まりで話題にならないもの（topicWords.ts の NOT_TOPIC の上の説明）
  // 時のことば（C の形と、一覧の語（その2））
  ...'本年の動きは？ 前年の動きは？ 翌月の補助金は？ 翌年度の補助金は？ 当日の動きは？ 前日の動きは？ 近年の動きは？ 例年の補助金は？ 昨今の動きは？ 現時点の動きは？ 現時点で申請できる補助金は？ 月曜日の動きは？ 土日の動きは？ 連休中の動きは？ 午前の動きは？ 午後の動きは？ 昨夜の動きは？ 今晩の動きは？ 来期の補助金は？ 前期の補助金は？ 次期の補助金は？ 新年の動きは？ 元日の動きは？ 半年以内に締切の補助金は？ 半年の動きは？ 2026年の動きは？ 2026年度の補助金は？ 12月上旬の動きは？ 今年中に申請できる補助金は？ 年度内に申請できる補助金は？ 今月中に締切の補助金は？ 2回目の公募は？ 3件の補助金は？ 最終日の補助金は？ 最初の動きは？ 最後の動きは？ 随時受付の補助金は？ 常時募集の補助金は？ 長期の支援は？ 短期の支援は？ 一時的な支援は？ 当年度の補助金は？ 何月の補助金は？ 何日の動きは？ 今年分の給付金は？ 直前の動きは？ 直後の動きは？ 夏季の補助金は？ 夜間の動きは？ 早朝の動きは？ 10月から12月の動きは？ 12月1日から5日の動きは？ 先週末の動きは？ 今週末締切の補助金は？ 年度始めの補助金は？ 月曜の動きは？ 12月第1週の動きは？ 第1四半期の動きは？ 先日発表された補助金は？ 今季の補助金は？ 今春の補助金は？ 今夏の動きは？ 来秋の補助金は？ 年明け以降の動きは？ 当月の動きは？ 翌週の動きは？ 翌日の動きは？ 先頃の動きは？ 目下の動きは？ 現段階の動きは？ 当時の制度は？ 戦後の制度は？ 昔の制度は？ 今世紀の法律は？ 二年前の法律は？ 三日前の動きは？ 数日前の動きは？ 一週間の動きは？ 一か月の動きは？ 1か月以内に締切の補助金は？ 年2回の給付金は？ 年1回の公募は？ 日曜日の動きは？ 火曜の動きは？ 月初めの動きは？ 期限間近の補助金は？ 締切直前の補助金は？ 公募開始前の補助金は？ 受付前の補助金は？ 年度内の補助金は？ 年度途中の補助金は？ 年度初めの補助金は？ 新年度の補助金は？ 次年度の補助金は？ 今年度中の補助金は？ 当分の動きは？ 今晩のニュースは？ 正月の動きは？ お盆の動きは？ 連休の動きは？ 大型連休の動きは？ 常時の補助金は？ 随時の補助金は？ 定期の給付金は？ 早期の支援は？ 後期の補助金は？ 初期の支援は？'.split(' '),
  // ようすのことば（一覧の語（その2））
  ...'最安の制度は？ 最短でもらえる給付金は？ 最長の補助金は？ 最低の補助金は？ 有利な補助金は？ 便利な制度は？ 大規模な補助金は？ 大規模の補助金は？ 小規模の補助金は？ 巨額の補助金は？ 多額の補助金は？ 一部の補助金は？ 大半の補助金は？ 公的な支援は？ 公的支援は？ 公式の制度は？ 正式な制度は？ 具体的な制度は？ 一般的な補助金は？ 基本的な制度は？ 好評の補助金は？ 評判の補助金は？ 安全な補助金は？ 確実にもらえる給付金は？ 絶対にもらえる補助金は？ 必須の申請は？ 必要な申請は？ 任意の制度は？ 可能な補助金は？ 追加の補助金は？ 新型の補助金は？ 旧制度は？ 従来の制度は？ 変更のあった制度は？ 更新された制度は？ 廃止の制度は？ 廃止された制度は？ 中止の補助金は？ 延長の補助金は？ 延長された補助金は？ 再開した補助金は？ 継続中の補助金は？ 準備中の制度は？ 未定の制度は？ 確定した法律は？ 可決した法案は？ 提出中の法案は？ 公開中の補助金は？ 公表された動きは？ 掲載中の補助金は？ 大人気の補助金は？ 一番人気の補助金は？ 同様の補助金は？ 同種の補助金は？ 別の補助金は？ 他省の補助金は？ 各省の補助金は？ 各地の補助金は？ 全員がもらえる給付金は？ 国民全員がもらえる給付金は？ 誰でも使える制度は？ 自動的にもらえる給付金は？ 一緒に使える補助金は？ 同時に申請できる補助金は？ 自分で申請できる補助金は？ 一人で申請できる補助金は？ 直接もらえる給付金は？ 現金でもらえる給付金は？ 一括でもらえる給付金は？ 毎月もらえる給付金は？ 今すぐ使える制度は？ 初心者向けの補助金は？ 初めての補助金は？ 意外な補助金は？ 穴場の補助金は？ 狙い目の補助金は？ 定番の補助金は？ 有望な補助金は？ 上位の補助金は？ 高倍率の補助金は？ 低倍率の補助金は？ 超大型の補助金は？ 少人数の会社が使える補助金は？ 小さな会社が使える補助金は？ 零細企業が使える補助金は？ 新しい会社が使える補助金は？ 創業したばかりの会社が使える補助金は？ 赤字でも使える補助金は？ 黒字でも使える補助金は？ 自由に使える給付金は？ 確実な補助金は？ 有名な制度は？ 安全な制度は？ 民間の助成金は？ 地方の補助金は？ 地元の補助金は？ 近所の補助金は？ 身近な制度は？ 話題沸騰の補助金は？ 年齢に関係なく使える制度は？ 年齢制限のない補助金は？ 返済が不要な補助金は？ 審査が早い補助金は？ 金額が大きい補助金は？ 上限額が大きい補助金は？ 補助率が高い補助金は？ 手続が簡単な補助金は？ 書類が少ない補助金は？ 初心者でも申請できる補助金は？ 未経験でも使える制度は？ 一般向けの制度は？ 初回の補助金は？ 二回目の補助金は？ 再申請できる補助金は？ 重複して使える補助金は？ 単独で使える補助金は？ 共同で申請できる補助金は？ 連名で申請できる補助金は？ 匿名で使える制度は？ 即日もらえる給付金は？ 最速の補助金は？ 最多の補助金は？ 最少の補助金は？ 最重要の法律は？ 主力の補助金は？ 目玉の補助金は？ 看板の政策は？ 異例の動きは？ 大幅な改正は？ 小幅な改正は？ 軽微な改正は？ 重大な動きは？ 深刻な動きは？ 好調な政策は？ 不人気の補助金は？ 高評価の補助金は？'.split(' '),
  // 一覧について言う語（L：制度・動きを聞く名詞のあと。「決定の理由と背景は？」は、一覧の語の「背景」）
  ...'補助金の補助率は？ 補助金の上限額は？ 補助金の下限は？ 補助金の受給資格は？ 給付金の受給条件は？ 給付金の受給額は？ 給付金の受給者は？ 補助金の採択数は？ 補助金の採択者は？ 補助金の審査項目は？ 補助金の競争率は？ 補助金の合格率は？ 補助金の難易度は？ 補助金の連絡先は？ 補助金の担当は？ 補助金の担当省庁は？ 補助金の所管は？ 補助金の事務局は？ 補助金の公式サイトは？ 補助金のホームページは？ 補助金のURLは？ 補助金の資料は？ 補助金の公募要領は？ 補助金の募集要項は？ 補助金の要綱は？ 補助金のスケジュールは？ 補助金の開始日は？ 補助金の締切日は？ 補助金の受付時間は？ 補助金の募集人数は？ 補助金の定員は？ 補助金の予算枠は？ 補助金の残額は？ 補助金の規模は？ 補助金の比較は？ 補助金の特徴は？ 補助金の利点は？ 補助金の欠点は？ 補助金の注意事項は？ 補助金の留意点は？ 補助金の課題は？ 補助金の効果は？ 補助金の実績は？ 補助金の評価は？ 補助金の背景は？ 補助金の経緯は？ 補助金の歴史は？ 補助金の根拠は？ 補助金の定義は？ 補助金の名前は？ 補助金の名称は？ 補助金の数は？ 補助金の総数は？ 補助金の合計は？ 補助金の順位は？ 補助金の併用は？ 補助金の返還は？ 補助金の返済は？ 補助金に税金はかかる？ 補助金は課税される？ 補助金は非課税？ 補助金は確定申告が必要？ 補助金の会計処理は？ 補助金の実績報告は？ 補助金の報告書は？ 補助金の事前準備は？ 補助金の準備は？ 補助金の代理申請は？ 補助金の申請代行は？ 補助金の相談は？ 補助金の相談窓口は？ 補助金の説明会は？ 補助金のセミナーは？ 補助金の一覧表は？ 補助金の早見表は？ 補助金のカレンダーは？ 補助金の通知は？ 補助金の更新日は？ 補助金の出典は？ 補助金の情報源は？ 補助金のデータは？ 補助金の統計は？ 補助金の割合は？ 補助金の内訳は？ 補助金のルールは？ 補助金の規則は？ 補助金の罰則は？ 補助金の不正受給は？ 補助金の詐欺は？ 補助金の仕組みは？ 補助金の流れは？ 補助金の申請書は？ 補助金の様式は？ 補助金の入金は？ 補助金の入金日は？ 補助金の振込は？ 補助金の支払時期は？ 補助金の交付決定は？ 補助金の交付申請は？ 補助金の採択後は？ 補助金の申請回数は？ 補助金の回数制限は？ 補助金の年齢制限は？ 給付金の年齢は？ 給付金の対象年齢は？ 給付金の所得要件は？ 給付金の申請場所は？ 給付金の受取方法は？ 給付金の受け取り方は？ 給付金の金額一覧は？ 給付金の期間は？ 給付金の支給期間は？ 給付金の支給回数は？ 法律の条文は？ 法律の全文は？ 法律の名前は？ 法律の数は？ 法案の賛否は？ 法案の提出者は？ 法案の審議状況は？ 法案の採決は？ 法案の成立時期は？ 法案の内容と目的は？ 動きの数は？ 動きの件数は？ 動きの出典は？ 動きの担当省庁は？ 動きの種類は？ 動きの読み方は？ 最近の動きの要約は？ 最近の動きの要点は？ 最近の動きのポイントは？ 最近の動きの影響は？ 最近の動きの背景は？ 決定の理由と背景は？ 補助金の申込方法は？ 補助金の申込期限は？ 補助金の申請期間は？ 補助金の受付期間は？ 補助金の募集期間は？ 補助金の提出先は？ 補助金の提出書類は？ 補助金の添付書類は？ 補助金の問合せは？ 補助金の電話番号は？ 補助金の住所は？ 補助金のサイトは？ 補助金のリンクは？ 補助金の公式ページは？ 補助金の根拠法は？ 補助金の財源は？ 補助金の受け取り方は？ 補助金の使い道は？ 補助金の使途は？ 補助金の用途は？ 補助金の平均は？ 補助金の最高額は？ 補助金の件名は？ 補助金の本数は？ 補助金の更新は？ 補助金の変更点は？ 補助金の改正点は？ 補助金の新着情報は？ 補助金の審査期間は？ 補助金の採択結果は？ 補助金の採択件数は？ 補助金の受取は？ 補助金の税金は？ 補助金の確定申告は？ 給付金の受け取りは？ 給付金の申請書類は？ 給付金の支給額は？ 給付金の支給時期は？ 給付金の通知書は？ 法律の施行日は？ 法律の番号は？ 法律の提出者は？ 法律の賛否は？ 法律の採決は？ 動きの日付は？ 動きの一覧は？ 制度の担当者は？ 制度の所管省庁は？'.split(' '),
  // 数と記号の入った語（N・F・P・J）と、かなの入った語
  ...'お米券の給付は？ こども家庭庁の動きは？ ひきこもり支援の制度は？ ものづくり補助金はまだ申し込める？ ものづくり補助金の締切は？ ひとり親家庭の支援は？ お金の動きは？ お年寄りが使える制度は？ うつ病で休んだときの給付は？ いじめ対策の動きは？ 子ども・子育て支援金の動きは？ 子育て世帯への給付金は？ 引っ越しの補助金は？ 見守りの支援は？ 学び直しの支援は？ 借り換えの制度は？ 貸し付けの制度は？ 受け取りの方法は？ 2026/12/5の動きは？ 12-5の動きは？ 12.5の動きは？ 令和8年12月5日の動きは？ R8.12.5の動きは？ A/Bの補助金は？ 3〜5月の補助金は？ 100万円以上の補助金は？ 50万円以下の補助金は？ 1,000万円を超える補助金は？ 1億円の補助金は？ 2分の1の補助金は？ 3割の補助金は？ 50%の補助金は？ 10万円もらえる給付金は？ 月3万円の給付金は？ 20人以下の会社が使える補助金は？ 30歳以下が使える制度は？ 65歳以上が使える制度は？ 18歳までの給付金は？ 第2子の給付金は？ 3人目の給付金は？ 1人あたりの給付金は？ 1回だけの給付金は？ 2025年の法律は？ COVID-19の補助金は？ e-Taxの申請は？ 3分の1の補助金は？ 補助率3分の2の補助金は？ e-ラーニングの補助金は？ G-MISの補助金は？ J-Startupの補助金は？ U-25の給付金は？ 20代の給付金は？ 30歳以下の給付金は？ 65歳以上の給付金は？ 100万円までの補助金は？ 上限500万の補助金は？ 年収300万円以下の給付金は？ 3.5%の補助金は？ 3人目の子の給付金は？ 道の駅の補助金は？ 緑の基金の補助金は？ 食の安全の動きは？ 住まいの補助金は？ 働く女性の支援は？ こども未来戦略の動きは？ まち・ひと・しごとの交付金は？ ｅ-Ｔａｘの申請は？'.split(' '),
  // 記号とつながった語・分数・「の」1字でつながった言い回し（P・F・J）：さがすボタンには、語の一部を出さない
  ...'e-Taxの申請は？ ｅ-Ｔａｘの申請は？ G-MISの補助金は？ J-Startupの補助金は？ e-ラーニングの補助金は？ Society5.0の補助金は？ 2分の1の補助金は？ 3分の1の補助金は？ 補助率3分の2の補助金は？ 緑の基金の補助金は？ 食の安全の動きは？'.split(' '),
  // 「の」1字でつながった言い回しの1字の前に、助詞でないかなや語があるもの（J：「この緑の基金」の「基金」、「いまの食の安全」の「安全」も出さない）
  // 1字のすぐ前が「…」「‥」「→」「⇒」（文の区切り：BOUND_MARK）のもの（J：「えっと…食の安全」の「安全」も出さない）
  ...'えっと…食の安全の動きは？ えっと‥緑の基金の補助金は？ →食の安全の動きは？ ⇒緑の基金の補助金は？'.split(' '),
  ...'この緑の基金の補助金は？ いまの食の安全の動きは？ 子供たちの食の安全の動きは？ 日本における食の安全の動きは？ 私たちの食の安全の動きは？ みんなの緑の基金の補助金は？ あの食の安全の動きは？ そもそも緑の基金の補助金って何？ やっぱり食の安全の動きは？ ところで緑の基金の補助金は？ ぜひ緑の基金の補助金を教えて 農家向けの緑の基金の補助金は？ 国による緑の基金の補助金は？ 食べ物の安全の動きは？ 働き方の改革の動きは？'.split(' '),
  // 1字の漢字・かなで書いた話題（読まない。README に書いた限り）
  ...'ひとり親が使える制度は？'.split(' '),
  // 1字の語の前にかなや語があっても、「の」でつながった話題（J と見分けられないので読まない。README に書いた限り）
  ...'お米の高騰の動きは？ わが家の省エネの補助金は？ この川の治水の動きは？ 新しい家の省エネの補助金は？ 若い人の就職の支援は？'.split(' '),
  ];
  /**
   * 話題のことばのある質問と、そのことば（打ったままのまとまりで、2字以上、時・ようす・一覧の語でない）。データの中身によらない。
   * そのことばでサイトの中をさがして当たれば、さがすボタンを先に。当たらなければ（このデータでは「パスポート」「産休」など）、前の回と同じ答え
   */
  const HANDOFF = new Map<string, string>([
    ['半導体に関する最近の動きは？', '半導体'],
    ['物価高対策の給付金は？', '物価高対策'],
    ['マイナンバーカードの申請は？', 'マイナンバーカード'],
    ['年金の給付は？', '年金'],
    ['学生が使える制度は？', '学生'],
    ['高齢者が使える制度は？', '高齢者'],
    ['障害者が使える制度は？', '障害者'],
    ['消費税に関する最近の動きは？', '消費税'],
    ['少子化対策の最近の動きは？', '少子化対策'],
    ['AIに関する法律は？', 'AI'],
    ['財務省の最近の動きは？', '財務省'],
    ['能登半島地震に関する動きは？', '能登半島地震'],
    ['最低賃金の引き上げの動きは？', '最低賃金'],
    ['食料品の値上げに関する最近の動きは？', '食料品'],
    ['不妊治療の助成は？', '不妊治療'],
    ['移住の支援金は？', '移住'],
    ['結婚の支援は？', '結婚'],
    ['林業の動きは？', '林業'],
    ['物流の法律は？', '物流'],
    ['外国人の制度は？', '外国人'],
    ['留学の支援は？', '留学'],
    ['就職の支援は？', '就職'],
    ['副業の制度は？', '副業'],
    ['所得税の法律は？', '所得税'],
    ['主婦が使える制度は？', '主婦'],
    ['児童手当に使われているお金は？', '児童手当'],
    ['生活保護にどれくらいのお金を使っている？', '生活保護'],
    ['児童手当への支出は？', '児童手当'],
    ['児童手当にいくらかけている？', '児童手当'],
    ['児童手当の支出は？', '児童手当'],
    ['児童の補助金は？', '児童'],
    ['介護の人手不足への支援は？', '介護 人手不足'],
    ['パスポートの申請は？', 'パスポート'],
    ['給食無償化の動きは？', '給食無償化'],
    ['減税の動きは？', '減税'],
    ['定額減税の給付は？', '定額減税'],
    ['少子化対策の動きは？', '少子化対策'],
    ['物価高の動きは？', '物価高'],
    ['円安の動きは？', '円安'],
    ['マイナンバーの動きは？', 'マイナンバー'],
    ['インボイスの動きは？', 'インボイス'],
    ['最低賃金の動きは？', '最低賃金'],
    ['被災者が使える制度は？', '被災者'],
    ['衆議院の動きは？', '衆議院'],
    ['参議院の動きは？', '参議院'],
    ['内閣の決定は？', '内閣'],
    ['総理の動きは？', '総理'],
    ['首相の動きは？', '首相'],
    ['厚生労働省の動きは？', '厚生労働省'],
    ['財務省の動きは？', '財務省'],
    ['経済産業省の補助金は？', '経済産業省'],
  ]);
  /**
   * 4回めの確かめの2組のうち、話題のある質問（上の HANDOFF には手を付けず、ここに足す）。分野・場所・病気・技術・名前のある集まりや予算の名前：
   * 予算（令和8年度補正・第2次補正予算）、福祉の事業所の種類（A型事業所）、病気（B型肝炎・新型コロナ・コロナ後）、場所（東京）、名前のある取り組み（SDGs・Go To・
   * 2025年問題・NISA・iDeCo）、技術（5G・5G基地局・Web3）、集まり（G7・母子 父子家庭）、金利の分野（低金利）。
   */
  const HANDOFF_MORE = new Map<string, string>([
    ['令和8年度補正の動きは？', '令和8年度補正'],
    ['第2次補正予算の動きは？', '第2次補正予算'],
    ['B型肝炎の給付金は？', 'B型肝炎'],
    ['新型コロナの給付金は？', '新型コロナ'],
    ['2025年問題の動きは？', '2025年問題'],
    ['NISAの制度は？', 'NISA'],
    ['iDeCoの制度は？', 'iDeCo'],
    ['Web3の動きは？', 'Web3'],
    ['G7の動きは？', 'G7'],
    ['低金利の支援は？', '低金利'],
  ]);
  /**
   * かなの入った話題のことばで、動きを聞いた質問と、そのことば。あとの回から、動きの一覧が答えることばのほかに残った語を、話題と読む
   * （listRead.ts の newsLeft。前の回は、かなの入った語を読めずに、話題を外した一覧で答えていた）
   */
  const NEWS_TOPICS = new Map<string, string>([
    ['引き上げの動きは？', '引き上げ'],
    ['働き方改革の動きは？', '働き方改革'],
    ['賃上げに関する最近の動きは？', '賃上げ'],
    ['値上げの動きは？', '値上げ'],
    ['ガソリン値下げの動きは？', 'ガソリン値下げ'],
    ['お米の値段の動きは？', 'お米の値段'],
    ['お米の高騰の動きは？', 'お米の高騰'],
    ['ふるさと納税の動きは？', 'ふるさと納税'],
    ['いじめ対策の動きは？', 'いじめ対策'],
    ['お金の動きは？', 'お金'],
    ['食の安全の動きは？', '食の安全'],
    ['えっと…食の安全の動きは？', '食の安全'],
    ['→食の安全の動きは？', '食の安全'],
    ['いまの食の安全の動きは？', '食の安全'],
    ['あの食の安全の動きは？', '食の安全'],
    ['日本における食の安全の動きは？', '食の安全'],
    ['私たちの食の安全の動きは？', '食の安全'],
    ['やっぱり食の安全の動きは？', '食の安全'],
    ['子供たちの食の安全の動きは？', '子供たちの食の安全'],
    ['食べ物の安全の動きは？', '食べ物の安全'],
    ['この川の治水の動きは？', '川の治水']
  ]);
  /** 話題のある質問のすべて（HANDOFF と HANDOFF_MORE と NEWS_TOPICS） */
  const topicQs = new Map([...HANDOFF, ...HANDOFF_MORE, ...NEWS_TOPICS]);
  /** 動きの答えのうち、話題のことばが題や説明に入っているものを数えた答え（あとの回で足した。無ければ、無いと言ってから、その分野の一覧） */
  const BY_WORD = /^「([^」]+)」が題や説明に入っている(動き|、成立・公布された法律)は(?:(\d+)件です|、このサイトに集めた中にはありません)/;
  /**
   * 話題か地域で補助金を聞いた質問と、読んだ話題（'｜' は別の話題、空白は1つの話題の語、地域は '＋' の前）。あとの回から、題や対象にそのことばの
   * 入った補助金・助成金を数えて答える（grantTopic.ts。答えの中身は grantTopic.real.test.ts）ので、前の回の答えとはくらべない
   */
  const BY_TOPIC = new Map<string, string>([
    ['半導体の補助金は？', '半導体'],
    ['介護の補助金は？', '介護'],
    ['防衛の補助金は？', '防衛'],
    ['医療の補助金は？', '医療'],
    ['農業の補助金は？', '農業'],
    ['省エネの補助金は？', '省エネ'],
    ['脱炭素の補助金は？', '脱炭素'],
    ['創業の補助金は？', '創業'],
    ['起業するときに使える補助金は？', '起業'],
    ['設備投資に使える補助金は？', '設備投資'],
    ['賃上げの助成金は？', '賃上げ'],
    ['東京都の補助金は？', '東京都'],
    ['大阪の補助金は？', '大阪府'],
    ['観光の補助金は？', '観光'],
    ['DXの補助金は？', 'DX'],
    ['ITの補助金は？', 'IT'],
    ['住宅の補助金は？', '住宅'],
    ['リフォームの補助金は？', 'リフォーム'],
    ['ガソリンの補助金は？', 'ガソリン'],
    ['農家が使える補助金は？', '農家'],
    ['飲食店が使える補助金は？', '飲食店'],
    ['製造業の補助金は？', '製造業'],
    ['働き方改革の助成金は？', '働き方改革'],
    ['空き家の補助金は？', '空き家'],
    ['子ども食堂の補助金は？', '子ども食堂'],
    ['お米の補助金は？', 'お米'],
    ['車の補助金は？', '車'],
    ['EVの補助金は？', 'EV'],
    ['太陽光パネルの補助金は？', '太陽光パネル'],
    ['大学の補助金は？', '大学'],
    ['保育の補助金は？', '保育'],
    ['保育園の補助金は？', '保育園'],
    ['防災の補助金は？', '防災'],
    ['漁業の補助金は？', '漁業'],
    ['テレワークの助成金は？', 'テレワーク'],
    ['東京都の中小企業が使える補助金は？', '東京都'],
    ['立ち上げの補助金は？', '立ち上げ'],
    ['建て替えの補助金は？', '建て替え'],
    ['買い替えの補助金は？', '買い替え'],
    ['乗り換えの補助金は？', '乗り換え'],
    ['買い物弱者の補助金は？', '買い物弱者'],
    ['中小企業の半導体の補助金は？', '半導体'],
    ['半導体向けの補助金は？', '半導体'],
    ['半導体関連の補助金は？', '半導体'],
    ['賃上げの補助金は？', '賃上げ'],
    ['値上げ対策の補助金は？', '値上げ対策'],
    ['北海道の補助金は？', '北海道'],
    ['家を買うときの補助金は？', '家'],
    ['太陽光の補助金は？', '太陽光'],
    ['起業するときの補助金は？', '起業'],
    ['設備投資の補助金は？', '設備投資'],
    ['人手不足の補助金は？', '人手不足'],
    ['地震の補助金は？', '地震'],
    ['ふるさと納税の補助金は？', 'ふるさと納税'],
    ['こども食堂の補助金は？', 'こども食堂'],
    ['がん検診の補助金は？', 'がん検診'],
    ['まちづくりの補助金は？', 'まちづくり'],
    ['SDGsの補助金は？', 'SDGs'],
    ['Go Toの補助金は？', 'GoTo'],
    ['5Gの補助金は？', '5G'],
    ['5G基地局の補助金は？', '5G基地局'],
    ['A型事業所の補助金は？', 'A型事業所'],
    ['東京でもらえる補助金は？', '東京都'],
    ['東京では補助金は？', '東京都'],
    ['コロナ後の補助金は？', 'コロナ後'],
    ['空き家の解体の補助金は？', '空き家 解体'],
    ['えっと…半導体の補助金は？', '半導体'],
    ['創業したばかりの会社が使える補助金は？', '創業']
  ]);
  /**
   * 暮らしの場面を聞いた質問と、答える制度の id。あとの回から、人が確かめた制度の名前・金額・受付で答える（life.ts の表。当てはまる場面と
   * 言い方は life.test.ts）ので、前の回の答え（さがすボタンか、立場の一覧）とはくらべない
   */
  const LIFE = new Map<string, string>([
    ['高校の授業料の支援は？', 'shugaku'],
    ['大学の授業料の支援は？', 'koutou-shugaku'],
    ['病気で働けないときの給付は？', 'shoubyou'],
    ['うつ病で休んだときの給付は？', 'shoubyou'],
    ['失業したら？', 'kihon kyushokusha'],
    ['失業したときの給付は？', 'kihon kyushokusha'],
    ['失業したときに使える制度は？', 'kihon kyushokusha'],
    ['転職の支援は？', 'kyushokusha kunren'],
    ['学び直しの支援は？', 'kunren'],
    ['家賃の支援は？', 'jukyo'],
    ['育休の給付は？', 'ikukyu'],
    ['ひとり親が使える制度は？', 'jifu jidou'],
    ['ひとり親家庭の支援は？', 'jifu jidou'],
    ['母子・父子家庭の給付金は？', 'jifu jidou'],
    ['出産したらもらえるお金は？', 'shussan jidou ikukyu'],
    ['出産でもらえる給付は？', 'shussan jidou ikukyu'],
    ['子どもが生まれたときの給付金は？', 'shussan jidou ikukyu'],
    ['雇用保険の給付は？', 'kihon ikukyu kunren']
  ]);
  /**
   * あとの回で、ほかの答えに直した質問と、いまのボタンで開くもの：会社員は、事業者ではなく個人。こども家庭庁の予算は、社会保障の全体の額ではないので、
   * 名前でさがす。税の答えには、税率を変える成立した法律があれば、その1行とボタンを足す（local-budget.test.ts）。
   */
  const REDONE = new Map<string, ViewAction>([
    ['会社員が使える制度は？', { kind: 'programs', aud: 'person' }],
    ['こども家庭庁の予算は？', { kind: 'search', query: 'こども家庭庁' }],
    ['消費税の税収は？', { kind: 'flow', id: 'consumption', drill: false }]
  ]);
  /**
   * あとの回で、ほかの答えに直した質問と、いまの答えのはじめの行：国の予算の全体（年度を言えば、その年度の額か、データに無いこと）、
   * 一覧に無い制度は無いと言う、まだ決まっていない法案は成立した法律で答えない、データに無い税は名前でさがす、名前の似ていない制度では答えない
   */
  const RETOLD = new Map<string, RegExp>([
    ['予算', /^国の予算（一般会計の総額）は[\d.]+兆円です/],
    ['日本の予算は？', /^国の予算（一般会計の総額）は[\d.]+兆円です/],
    ['来年度の予算は？', /^(?:令和\d+年度の)?国の予算（一般会計の総額）/],
    ['令和9年度予算', /^(?:令和\d+年度の)?国の予算（一般会計の総額）/],
    ['法律の採決は？', /^聞かれた話題や条件では、絞っていない一覧です。$/],
    ['産休の給付は？', /^出産手当金（産休のあいだの給付）は、このサイトの制度の一覧（\d+件）にありません。/],
    ['ガソリン税の暫定税率は？', /サイトの中を「ガソリン税」でさがせます。$/],
    ['定額減税はまだ？', /サイトの中を「定額減税」でさがせます。$/],
    ['データはどこから？', /サイトの中を「データ」でさがせます。$/],
    ['自治体向けの交付金はまだ申し込める？', /サイトの中を「自治体向けの交付金」でさがせます。$/],
    ['防衛費の増額は決まった？', /^この答えは、国の予算の額だけです。$/],
    ['医療費の補助は？', /^高額療養費制度は、/],
    // 手書きの動き（冬の電気・ガス料金への支援）があれば、その動き（life.ts の TOLD）。無ければ、題や対象に「電気代」が入っている補助金
    ['電気代の補助は？', /電気/],
    ['電気代の補助金は？', /電気/],
    ['国への支払いは？', /サイトの中を「国への支払い」でさがせます。$/],
    ['手当の金額は？', /^「金額」のことは、この答えに入っていません。$/],
    ['補助金の補助率は？', /^「補助率」のことは、この答えに入っていません。$/],
    ['補助金の公募要領は？', /^「公募要領」のことは、この答えに入っていません。$/]
  ]);
  /** 名前のちがう2つの制度を、くらべて聞いた質問。あとの回から、どちらの対象と金額も並べる */
  const PAIR = 'と人材開発支援助成金のちがいは？';
  /** 前の名前（Program.aka）で制度を聞いた質問。あとの回から、いまの名前の制度で答える */
  const RENAMED: readonly string[] = [
    'IT導入補助金はまだ申し込める？',
    'IT導入補助金を使った事例は？',
    'IT導入補助金の対象は？',
    'IT導入の補助金は？',
    'IT導入補助金2025の締切は？'
  ];
  /**
   * 年か年度だけを付けて聞いた質問と、それを外した質問。前の回は、名前に同じ年が入っているだけの制度（「…補助金2026」）で答えていた。
   * あとの回から、年のない質問と同じ答え
   */
  const YEARS = new Map<string, string>([
    ['2026年の補助金は？', '補助金は？'],
    ['2026年度の補助金は？', '補助金は？'],
    ['2026年の動きは？', '動きは？'],
    ['2025年の法律は？', '法律は？']
  ]);
  /**
   * 名前に予算の名前（「年金」）が入っている制度（年金生活者支援給付金（老齢））。前の回は、「年金」を予算の名前と読むので、制度の名前として読めず、
   * 立場を絞らない一覧で答えていた。あとの回から、ほかの制度と同じに、その制度で答える
   */
  const budgetNamed = model.programs.filter(p => budgetNamesIn(p.name, model.budget).length);
  const byBudgetNamed = (q: string): Program | undefined => budgetNamed.find(p => q.includes(p.name.replace(/（.*$/, '')));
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
  /**
   * あとの回で足した決まりが答える質問（答えの中身は、それぞれのテスト）：国会の法案と予算案（bills.test.ts）、額の大きさで聞いた補助金（size.test.ts）、
   * 題や説明にそのことばが入っている動きを数えたもの（下の「動きの話題」）、制度の申請のしかた（下）
   */
  const APPLY_FORM = '{N}の申請方法は？';
  const billTools = { isTopic: topicRun, hits, themeOf: (word: string) => matchTheme(word, ctx()), update: (u: Parameters<typeof ansUpdate>[0]) => ansUpdate(u, ctx()) };
  const byBill = (q: string): boolean => {
    const a = billAnswer(q, ctx(), billTools);
    return !!a && !a.none;
  };
  const bySize = (q: string): boolean => !!readSize(q);
  const byWord = (q: string): boolean => BY_WORD.test(plain(q).text);
  const byRule = (q: string): boolean => byBill(q) || bySize(q) || byWord(q) || model.programs.some(p => p.apply && q === APPLY_FORM.replace('{N}', p.name));
  const every = [...new Set([...QUESTIONS.questions, ...NEVER, ...topicQs.keys(), ...FALLBACK.keys(), ...QUESTIONS.forms.flatMap(named), ...SPEND_FORMS.flatMap(named)])].filter(q => !BY_TOPIC.has(q) && !LIFE.has(q) && !REDONE.has(q) && !RETOLD.has(q) && !q.endsWith(PAIR) && !RENAMED.includes(q) && !YEARS.has(q) && !byBudgetNamed(q) && !readDue(q, today));
  const all = every.filter(q => !byRule(q));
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
   * そろえるものの一覧がない制度に「次のとおりです」と言わず、下書きのひな形がある制度だけ、申請の準備で下書きまで手伝うと言う。
   * 受付が終わった回には、下書きを言わない）。前の回の答えの、そろえるものの行だけを、その決まりで書きかえたもの（ほかの文・ボタンは前の回のまま）。
   * 受付が終わった回のボタンも、あとの回で制度の行のボタンにそろえた（申請の準備をすすめず、制度をさがす と公式ページ。制度について聞かれたときの答えと同じ）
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
    const text = b.text.replace(`${list}${end}`, `${lines}${end}`);
    if (!over) return { ...b, text };
    expect(b.action, p.id).toEqual({ label: '申請の準備を開く', run: { kind: 'apply', id: p.id } });
    return { text, action: { label: '制度をさがす を表示', run: { kind: 'programs', aud: p.aud[0] ?? 'all' } }, sources: isHttps(p.link.url) ? [{ name: p.name, url: p.link.url }] : undefined };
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
   * 成立した法律を並べる答えは、あとの回から、税の法律（種類が「税」の動き）も並べ、国会に出た法律の一部なので、このサイトに何件あるかも言う。
   * その中に「法律」でないものがあれば、ボタンは、それも並ぶ「すべて」の一覧を開く
   */
  const lawsNow = (b: ChatReply): ChatReply => {
    const run = b.action?.run;
    if (run?.kind !== 'updates' || run.type !== 'law') return b;
    const laws = model.visibleUpdates.filter(u => isPassedLaw(u) && (run.theme === 'all' || u.theme === run.theme));
    const count = `このサイトに${laws.length}件あります${laws.length > 1 ? '（新しい順）' : ''}。`;
    const lines = b.text.split('\n');
    const head = lines[0]!.replace(/^最近、成立・公布された法律です。$/, `最近、成立・公布された法律は、${count}`).replace(/^(.+に関係する)、?最近、成立・公布された法律です。$/, `$1法律で、最近、成立・公布されたものは、${count}`);
    const more = laws.length > 4 ? [`ほかに${laws.length - 4}件あります。`] : [];
    return { ...b, text: [head, ...lines.slice(1), ...more].join('\n'), action: { ...b.action!, run: { ...run, type: laws.every(u => u.type === 'law') ? 'law' : 'all' } } };
  };

  /**
   * 名前のような言い方で聞いた質問（「ものづくり補助金の締切は？」）は、その制度の答えに、同じことばの入った補助金の数とボタンを添える
   * （chat/grantTopic.ts）。添えた1行とボタンを外したもの
   */
  const bare = (a: ChatReply): ChatReply => {
    const lines = a.text.split('\n');
    if (lines.length < 2 || !/^題や対象に「.+が入っている補助金・助成金は、ほかに\d+件あります（.+）。$/.test(lines.at(-1)!)) return a;
    const actions = a.actions?.filter(x => !(x.run.kind === 'programs' && x.run.query));
    return { ...a, text: lines.slice(0, -1).join('\n'), actions: actions?.length ? actions : undefined };
  };

  /**
   * あとの回で足した、答えの頭の断り：聞かれた話題や条件では絞っていない一覧であることと、聞かれたのに答えに入っていないこと
   * （「「採択率」のことは、この答えに入っていません。」「いつもらえるかは、この答えに入っていません。」）。それを外したもの
   */
  const UNNARROWED = /^(?:((?:「[^」]+」)+)|聞かれた話題や条件)では、絞っていない一覧です。\n/;
  const NOT_IN_ANSWER = /^[^\n]+は、この答えに入っていません。\n/;
  const unsaid = (a: ChatReply): ChatReply => ({ ...a, text: a.text.replace(UNNARROWED, '').replace(NOT_IN_ANSWER, '') });

  it('さがすボタンを先に出さないときの答えは、前の回（c473105）の答えと、いまのデータで同じ（立場の答えは、あとの回で直した言い方と一覧。ボタンは同じ。申請で気をつけることの答えのそろえるもの・下書きは、申請の準備の段階にそろえたもの。お金の流れのボタンは、開くページの名前を言うもの）', () => {
    const differ: string[] = [];
    for (const q of all) {
      if (FALLBACK.has(q)) continue;
      const a = unsaid(bare(plain(q)));
      const b = before(q);
      const ok = /^[^\n]+が使えそうな制度は\d+件です/.test(b.text)
        ? /^[^\n]+が対象の制度は\d+件です/.test(a.text) && same({ text: '', action: a.action, actions: a.actions }, { text: '', action: b.action, actions: b.actions })
        : same(a, lawsNow(pageNow(applyNow(b))));
      if (!ok) differ.push(`${q} → ${a.text.split('\n')[0]}（前の回：${b.text.split('\n')[0]}）`);
    }
    expect(differ).toEqual([]);
  });

  it('絞っていない一覧の断り：話題のことばのある質問には、そのことばを。言うことばは、どれも質問にあるもの。一覧（制度・動き）の答えにだけ付ける', () => {
    let named = 0;
    for (const q of all) {
      const a = plain(q);
      const [line, words] = UNNARROWED.exec(a.text) ?? [];
      if (line) expect(['programs', 'updates'], q).toContain(a.action?.run.kind);
      for (const w of words?.slice(1, -1).split('」「') ?? []) expect(q.normalize('NFKC'), q).toContain(w.normalize('NFKC'));
      // 話題のことば（HANDOFF）で、当たるものが無いときの答え。予算・支出の質問は、一覧ではなく「答えられません」
      if (topicQs.has(q) && !spendQs.has(q)) {
        expect(words, q).toBe(topicQs.get(q)!.split(' ').map(w => `「${w}」`).join(''));
        named++;
      }
    }
    expect(named).toBeGreaterThan(40);
  });

  it('答えに入っていないことの断り：言うことばは、どれも質問にあるもの。その先は、制度の答えか一覧', () => {
    let said = 0;
    for (const q of all) {
      const [line] = NOT_IN_ANSWER.exec(plain(q).text.replace(UNNARROWED, '')) ?? [];
      if (!line) continue;
      said++;
      for (const [, w = ''] of line.matchAll(/「([^」]+)」/g)) expect(q.normalize('NFKC'), q).toContain(w.replace('違い', '').normalize('NFKC'));
      expect(plain(q).action?.run.kind, q).toBe('programs');
    }
    expect(said).toBeGreaterThan(100);
  });

  it('動きの話題：題や説明にそのことばが入っている動きを、データから数えたとおりに。開くのは、そのことばで絞った一覧。無ければ、無いと言ってから、分野の一覧', () => {
    let counted = 0;
    for (const q of every) {
      const a = plain(q);
      const [, word = '', what, n] = BY_WORD.exec(a.text) ?? [];
      if (!word) continue;
      expect(q.normalize('NFKC'), q).toContain(word);
      const found = model.visibleUpdates.filter(u => (what === '動き' || isPassedLaw(u)) && matchesQuery(u, word));
      expect(found.length, q).toBe(Number(n ?? 0));
      const run = a.action?.run;
      expect(run?.kind, q).toBe('updates');
      if (n) expect(run?.kind === 'updates' ? run.query : '', q).toBe(word);
      if (n) counted++;
    }
    expect(counted).toBeGreaterThan(5);
  });

  it('制度の申請のしかたを聞いた質問：提出先。受付が終わった回は、そのことを先に', () => {
    expect(QUESTIONS.forms).toContain(APPLY_FORM);
    for (const p of model.programs.filter(x => x.apply)) {
      const a = now(APPLY_FORM.replace('{N}', p.name));
      expect(a.text, p.name).toContain(`${p.name}の提出先は、${p.apply!.where}です。`);
      expect(a.action?.run, p.name).toEqual(isOver(p, today) ? { kind: 'programs', aud: p.aud[0] ?? 'all' } : { kind: 'apply', id: p.id });
    }
  });

  it('額の大きさで補助金を聞いた質問：一覧だけの答えにせず、上限額の記録がある件数を言う', () => {
    const asked = every.filter(q => bySize(q) && !byBill(q));
    expect(asked.length).toBeGreaterThan(5);
    for (const q of asked) expect(now(q).text, q).toMatch(/上限額/);
  });

  it('締め切る日を言って聞いた質問（「今月締切の補助金は？」）：その日のあいだに締め切る補助金・助成金を、データから数えたとおりに', () => {
    const asked = QUESTIONS.questions.flatMap(q => {
      const due = readDue(q, today);
      return due ? [{ q, ...due }] : [];
    });
    expect(asked.length).toBeGreaterThan(5);
    const open = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today);
    for (const { q, from, to } of asked) {
      const within = (end: string | null | undefined): boolean => !!end && end >= from && end <= to;
      const programs = model.programs.filter(p => /補助|助成/.test(p.kind) && !isOver(p, today) && p.deadline);
      const twins = open.filter(g => programs.includes(grantProgram(g, model)!));
      const n = programs.filter(p => within(p.deadline)).length + open.filter(g => within(g.end) && !twins.includes(g)).length;
      expect(now(q).text.split('\n')[0], q).toMatch(n ? new RegExp(`に締め切る補助金・助成金は${n}件です（.+）。$`) : /に締め切る補助金・助成金は、このサイトのデータにありません。$/);
    }
  });

  it('名前に予算の名前（「年金」）が入っている制度も、名前で聞けば、その制度の答え。予算の名前だけの質問（「年金の予算は？」）は、予算の答えのまま', () => {
    expect(budgetNamed.map(p => p.id)).toContain('nenkin-shien');
    for (const p of budgetNamed) {
      const forms = QUESTIONS.forms.filter(f => !SPEND_FORMS.includes(f) && !f.endsWith(PAIR));
      for (const q of [...forms.map(f => f.replace('{N}', p.name)), `${p.name.replace(/（.*$/, '')}はいくら？`, `${p.name}はまだ申し込める？`]) {
        expect(now(q).text, q).toContain(p.name);
        expect(now(q).action?.run, q).toEqual({ kind: 'programs', aud: p.aud[0] ?? 'all' });
      }
    }
    expect(now('年金の予算は？').action?.run).toEqual({ kind: 'flow', id: 's-pension', drill: false });
  });

  it('話題か地域で補助金を聞いた質問：書き出したとおりに読み、数えた答え（一覧だけの答えや「答えられません」にしない）。話題を読むのは、書き出した質問だけ', () => {
    const read = (q: string): string => {
      const t = readGrantTopic(q, { isTopic: topicRun, today });
      return t ? [t.places.join('と'), t.topics.map(ws => ws.join(' ')).join('｜')].filter(Boolean).join('＋') : '';
    };
    // 当たる補助金が無い日に、名前や対象にそのことばのある制度（「IT」のデジタル化・AI導入補助金）があれば、その制度の答えになる
    const byName = (t: string): boolean => model.programs.some(p => t.startsWith(`${p.name}は、`) || t.startsWith(`・${p.name}：`) || p.aka?.some(a => t.startsWith(`「${a.name}」は、いまは`)));
    for (const [q, topic] of BY_TOPIC) {
      expect(read(q), q).toBe(topic);
      const { text } = now(q);
      if (!byName(text)) expect(text, q).toMatch(/^(?:題や対象に「|受付中の補助金（Jグランツ）(?:のうち、|に、対象の地域の記録が|\d+件の中に、))/);
    }
    // どれも制度の答えになっていたら、数える答えを確かめたことにならない
    expect([...BY_TOPIC.keys()].filter(q => !byName(now(q).text)).length).toBeGreaterThan(BY_TOPIC.size / 2);
    // ほかの質問で読めるのは、制度の名前を打ったものだけ（その制度の答え。前の回と同じ：上のテスト）
    for (const q of all) if (read(q)) expect(now(q).text, q).not.toMatch(/^題や対象に「/);
  });

  it('暮らしの場面を聞いた質問：書き出したとおりの制度で答える。場面を読むのは、書き出した質問だけ', () => {
    for (const [q, ids] of LIFE) {
      const life = lifeOf(q, model.programs);
      expect((life?.programs ?? []).map(p => p.id).join(' '), q).toBe(ids);
      const { text, action } = now(q);
      for (const p of life?.programs ?? []) expect(text, q).toContain(p.name);
      expect(action?.run.kind, q).toBe('programs');
    }
    expect(all.filter(q => lifeOf(q, model.programs))).toEqual([]);
  });

  it('あとの回で、ほかの答えに直した質問：いまのボタン', () => {
    for (const [q, run] of REDONE) {
      const a = now(q);
      expect((a.action ?? a.actions?.[0])?.run, q).toEqual(run);
    }
  });

  it('あとの回で、ほかの答えに直した質問：いまのはじめの行', () => {
    for (const [q, re] of RETOLD) expect(now(q).text.split('\n')[0], q).toMatch(re);
  });

  it('名前のちがう2つの制度をくらべて聞いた質問：どちらも、だれが・いくらを1行ずつ。ボタンは、どちらも入っている立場の一覧', () => {
    expect(QUESTIONS.forms).toContain(`{N}${PAIR}`);
    const other = model.programs.find(p => p.name.startsWith('人材開発支援助成金'))!;
    for (const p of model.programs.filter(x => x !== other)) {
      const a = now(`${p.name}${PAIR}`);
      for (const x of [p, other]) expect(a.text.split('\n').some(l => l.startsWith(`・${x.name}：${x.who}。`)), p.name).toBe(true);
      expect(a.action?.run, p.name).toEqual({ kind: 'programs', aud: p.aud.find(x => other.aud.includes(x)) ?? 'all' });
    }
  });

  it('前の名前（IT導入補助金）で聞いた質問：いまの名前の制度で答える。前の名前をそのまま打ったら、名前が変わったことを先に、その公式のページも出典に', () => {
    const p = model.programs.find(x => x.aka?.some(a => a.name === 'IT導入補助金'));
    expect(p).toBeDefined();
    for (const q of RENAMED) {
      const a = now(q);
      expect(a.text, q).toContain(p!.name);
      // 「の」を入れて打っても（「IT導入の補助金」）、同じ
      const whole = /IT導入の?補助金/.test(q);
      expect(a.text.startsWith(`「IT導入補助金」は、いまは「${p!.aka![0]!.now}」という名前です。\n`), q).toBe(whole);
      if (whole) expect(a.sources?.map(x => x.url), q).toContain(p!.aka![0]!.src.url);
    }
  });

  it('年か年度だけを付けて聞いた質問は、年のない質問と同じ答え（名前に同じ年が入っているだけの制度で答えない）', () => {
    // 成立した法律の一覧は、件数を言うので、その年では絞っていないと断る
    for (const [q, bare] of YEARS) expect(unsaid(now(q)), q).toEqual(now(bare));
  });

  it('制度・動きを聞くことばのない、答えられない質問：さがすことばは、支出先の名前（「への支出」「への支払いは」を外す）。外すと1字になるなら外さず、1字ではさがさない', () => {
    for (const [q, w] of FALLBACK) {
      expect(now(q), q).toEqual(w ? { text: `${UNKNOWN}下のボタンで、サイトの中を「${w}」でさがせます。`, actions: [{ label: searchLabel(w), run: { kind: 'search', query: w } }] } : { text: UNKNOWN });
    }
  });

  it('さがすボタンを先に出すのは、話題のことばがあって、さがして当たるときだけ。そのほかは、前の回と同じ答え（同じ文・同じボタン・画面の動き）', () => {
    for (const q of all) {
      const t = topicOf(q);
      if (NEVER.includes(q) && !NEWS_TOPICS.has(q)) expect(t, q).toBe('');
      if (topicQs.has(q)) expect(t, q).toBe(topicQs.get(q));
      expect(now(q), q).toEqual(t && hits(t) ? handOff(t, q) : plain(q));
    }
  });

  it('話題のことばがあるのは、書き出した質問（HANDOFF・HANDOFF_MORE）と、制度の名前での予算・支出の質問だけ（データの中身によらない。さがすボタンを先に出すのは、そのことばで当たるとき）', () => {
    expect(all.filter(q => !spendQs.has(q) && !topicQs.has(q) && topicOf(q))).toEqual([]);
  });

  it('どの制度の名前でも：もらえる額・対象・受付・使い方の聞き方は、前の回と同じ答えで、「いくら出る？」には答える。予算・支出の質問は、名前のまま', () => {
    for (const p of model.programs) {
      for (const q of QUESTIONS.forms.filter(f => !SPEND_FORMS.includes(f)).map(f => f.replace('{N}', p.name))) {
        expect(topicOf(q), q).toBe('');
        expect(now(q), q).toEqual(plain(q));
      }
      expect(now(`${p.name}はいくら出る？`).text, p.name).not.toContain('決まった規則では答えられません');
      for (const f of SPEND_FORMS) {
        const q = f.replace('{N}', p.name);
        expect(topicOf(q), q).toBe(p.name);
      }
    }
  });

  it('さがすボタンのことばは、打ったままのまとまり（2字以上）か制度の名前そのもの。質問に出てくる制度の名前の一部にはならない', () => {
    for (const q of all) {
      const t = topicOf(q);
      // かなの入った話題（NEWS_TOPICS）のことばは、書き出したもの
      if (!t || NEWS_TOPICS.has(q)) continue;
      const named = model.programs.filter(p => q.includes(p.name)).map(p => p.name);
      if (named.includes(t)) continue;
      for (const w of t.split(' ')) {
        expect(wholeRuns(q), `${q}：${w}`).toContain(w);
        expect([...w].length, `${q}：${w}`).toBeGreaterThanOrEqual(2);
        for (const n of model.programs.map(p => p.name)) if (q.includes(n)) expect(n.includes(w), `${q}：${w} は「${n}」の一部`).toBe(false);
      }
    }
  });

  /** 語の切れ目（topicWords.ts の決まり P を、ここでは別に書いたもの）：何もない所・空白・文の区切り（「…」「‥」「→」「⇒」も）とかっこ */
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
      if (t && !names.has(t) && !NEWS_TOPICS.has(q)) for (const w of t.split(' ')) expect(occursWhole(q, w, true), `${q}：「${w}」`).toBe(true);
      // いまの答えの、どのさがすボタンも：語の途中で切っていない（決まりで答えられない質問の、質問のことばでさがすボタンも）
      for (const a of [...(now(q).actions ?? []), ...(localAnswer(q, ctx(), () => true).actions ?? [])]) {
        if (a.run.kind !== 'search') continue;
        const ws = names.has(a.run.query) ? [a.run.query] : a.run.query.split(' ');
        for (const w of ws) expect(occursWhole(q, w, false), `${q}：「${w}」`).toBe(true);
      }
    }
  });
});
