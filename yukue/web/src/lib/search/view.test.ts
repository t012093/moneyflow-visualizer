import { describe, expect, it } from 'vitest';
import { budget, update } from '../../test/fixtures.ts';
import { catalog, grants, matters, programs, rsIndex, rsPayees } from '../../test/searchFixtures.ts';
import { argParams, parseRoute, routeHref } from '../../state/route.ts';
import { EMPTY_ARG, parseSearchArg, plainSearchArg, searchArg } from './arg.ts';
import { budgetCorpus, datasetsCorpus, mattersCorpus, payeesCorpus, programsCorpus, projectsCorpus, updatesCorpus } from './corpora.ts';
import { makeDoc, parseQuery, searchAll, type Corpora } from './engine.ts';
import { candidateWords, exampleWords } from './examples.ts';
import type { SearchHit } from './types.ts';
import {
  ALL_READY,
  announce,
  bandSay,
  firstRows,
  groupNote,
  groupPlan,
  groupSources,
  hiddenOf,
  hitCall,
  hitContext,
  latePart,
  lateState,
  listHref,
  markedParts,
  nextRows,
  noHitHelp,
  programsWhat,
  rowAmount,
  rowDate,
  rowDue,
  rowsMaxYen,
  SEARCHED_APART,
  shortSay,
  stateOf,
  stateWord,
  tallies,
  tallyMark,
  totalOf,
  unsureOf,
  waitBlocks,
  yenLine,
  type BandSay,
  type KindStates,
  type KindTally
} from './view.ts';

describe('アドレス（#search/そのさき）', () => {
  it('ことばだけのときは、短い形（textArg）で書き、読める', () => {
    expect(searchArg({ q: '医療', kind: null, noise: false })).toBe('%E5%8C%BB%E7%99%82');
    expect(plainSearchArg('医療 介護')).toBe('%E5%8C%BB%E7%99%82%20%E4%BB%8B%E8%AD%B7');
    expect(parseSearchArg('%E5%8C%BB%E7%99%82')).toEqual({ q: '医療', kind: null, noise: false });
  });

  it('何も無ければ空', () => {
    expect(parseSearchArg('')).toEqual(EMPTY_ARG);
    expect(searchArg(EMPTY_ARG)).toBe('');
    expect(searchArg({ q: '   ', kind: null, noise: false })).toBe('');
  });

  it('種類で絞っているとき、定例の発表も出すときは、名前つきの形', () => {
    const arg = searchArg({ q: '医療', kind: 'projects', noise: false });
    expect(argParams(arg).get('k')).toBe('projects');
    expect(parseSearchArg(arg)).toEqual({ q: '医療', kind: 'projects', noise: false });
    expect(parseSearchArg(searchArg({ q: '人事', kind: null, noise: true }))).toEqual({ q: '人事', kind: null, noise: true });
  });

  it('ことばが空なら、絞り込みも定例の発表の指定も持たない（書くときも、読むときも）', () => {
    expect(searchArg({ q: '', kind: 'datasets', noise: false })).toBe('');
    expect(searchArg({ q: '  ', kind: 'projects', noise: true })).toBe('');
    expect(parseSearchArg('q=&k=projects')).toEqual(EMPTY_ARG);
    expect(parseSearchArg('k=projects&n=1')).toEqual(EMPTY_ARG);
    expect(parseSearchArg('q=%E5%8C%BB%E7%99%82&k=projects')).toEqual({ q: '医療', kind: 'projects', noise: false });
  });

  it('知らない種類は無視する', () => {
    expect(parseSearchArg('q=a&k=nothing')).toEqual({ q: 'a', kind: null, noise: false });
    expect(parseSearchArg('q=a&n=yes')).toEqual({ q: 'a', kind: null, noise: false });
  });

  it('「=」「&」「%」「+」を含むことばも、どちらの形でも行って戻る', () => {
    for (const q of ['q=1&k=projects', 'A&B', '100%', 'a+b', '#flow/x', 'ＧＸ　補助金']) {
      for (const kind of [null, 'payees'] as const) {
        const arg = searchArg({ q, kind, noise: false });
        expect(parseSearchArg(arg).q, `${q} ${kind}`).toBe(q.replace(/[\s　]+/g, ' '));
        expect(parseSearchArg(arg).kind).toBe(kind);
      }
    }
  });

  it('前後の空白、空白の並びを整える', () => {
    expect(parseSearchArg(plainSearchArg('  医療　　介護 '))).toEqual({ q: '医療 介護', kind: null, noise: false });
    expect(searchArg({ q: ' 医療 ', kind: null, noise: false })).toBe('%E5%8C%BB%E7%99%82');
  });

  it('% の形が壊れていても止まらない', () => {
    expect(parseSearchArg('%E5%8C')).toEqual({ q: '%E5%8C', kind: null, noise: false });
  });

  it('ほかの画面からのリンク（#search/<textArg>）が、この画面の形として読める', () => {
    const r = parseRoute(routeHref('search', plainSearchArg('国債')));
    expect(r.view).toBe('search');
    expect(parseSearchArg(r.arg).q).toBe('国債');
  });
});

describe('ことばの例', () => {
  it('予算の項目の名前を、2〜6文字のことばに分ける（同じことばは1つ）', () => {
    const words = candidateWords(budget);
    expect(words).toContain('社会保障');
    expect(words).toContain('国債');
    expect(words).toContain('借金');
    expect(words.every(w => w.length >= 2 && w.length <= 6)).toBe(true);
    expect(new Set(words).size).toBe(words.length);
  });

  it('いくつもの種類に当たることばを、多い順にえらぶ（足りない種類のことばは外す）', () => {
    const corpora = [
      updatesCorpus([update({ id: 'u1', title: '医療の発表' }), update({ id: 'u2', title: '国債の発行' })]),
      budgetCorpus(budget),
      projectsCorpus(rsIndex),
      payeesCorpus(rsPayees),
      datasetsCorpus(catalog)
    ];
    // 防衛は予算と事業の2種類だけ、国債は動き・予算・国のデータの3種類、医療は5種類すべて
    const ex = exampleWords(corpora, ['防衛', '国債', '医療', 'なにもない'], 6, 3);
    expect(ex).toEqual([
      { word: '医療', kinds: 5 },
      { word: '国債', kinds: 3 }
    ]);
    expect(exampleWords(corpora, ['防衛', '国債', '医療'], 6, 2).map(e => e.word)).toEqual(['医療', '国債', '防衛']);
    expect(exampleWords(corpora, ['防衛', '医療', '国債'], 1, 3)).toEqual([{ word: '医療', kinds: 5 }]);
    expect(exampleWords(corpora, ['なにもない', '  '], 6, 1)).toEqual([]);
  });
});

const corpora: Corpora = {
  updates: updatesCorpus([update({ id: 'u1', title: '国債の発行予定額' }), update({ id: 'u2', title: '医療の人事', noise: true })]),
  matters: mattersCorpus(matters),
  programs: programsCorpus(programs, grants),
  budget: budgetCorpus(budget),
  projects: projectsCorpus(rsIndex),
  payees: payeesCorpus(rsPayees),
  datasets: datasetsCorpus(catalog)
};

const LOADING: KindStates = { ...ALL_READY, projects: 'loading', payees: 'loading', datasets: 'loading' };
const SOME: KindStates = { ...ALL_READY, projects: 'loading', payees: 'loading', datasets: 'failed' };
const FAILED: KindStates = { ...ALL_READY, projects: 'failed', payees: 'failed', datasets: 'failed' };

describe('種類ごとの件数と状態', () => {
  it('数えられた種類だけ件数を持つ。並びは決まった順', () => {
    const r = searchAll(corpora, '医療');
    const t = tallies(r, LOADING);
    expect(t.map(x => x.kind)).toEqual(['updates', 'matters', 'programs', 'budget', 'projects', 'payees', 'datasets']);
    expect(t.find(x => x.kind === 'projects')).toEqual({ kind: 'projects', state: 'loading', total: null, strength: 0 });
    expect(t.find(x => x.kind === 'budget')).toMatchObject({ state: 'ready', total: 2, strength: 2 });
    expect(t.find(x => x.kind === 'programs')).toMatchObject({ state: 'ready', total: 4, strength: 1 });
    // 定例の発表（医療の人事）は数えない
    expect(t.find(x => x.kind === 'updates')?.total).toBe(0);
    expect(totalOf(t)).toBe(1 + 4 + 2);
  });

  it('まだ1回もさがしていなくても、状態だけは出せる', () => {
    expect(tallies(null, FAILED).map(x => x.total)).toEqual([null, null, null, null, null, null, null]);
  });
});

describe('まとまりを出す順', () => {
  it('当たった種類を強い順に、そのあとに読めていない種類。0件の種類は出さない', () => {
    const r = searchAll({ updates: corpora.updates, budget: corpora.budget, programs: corpora.programs }, '国債');
    expect(groupPlan(r, LOADING, null)).toEqual([
      { kind: 'budget', state: 'ready' },
      { kind: 'updates', state: 'ready' },
      { kind: 'projects', state: 'loading' },
      { kind: 'payees', state: 'loading' },
      { kind: 'datasets', state: 'loading' }
    ]);
  });

  it('絞り込んでいれば、その種類だけ（0件でも、読めていなくても）', () => {
    const r = searchAll(corpora, '国債');
    expect(groupPlan(r, ALL_READY, 'payees')).toEqual([{ kind: 'payees', state: 'ready' }]);
    expect(groupPlan(r, FAILED, 'datasets')).toEqual([{ kind: 'datasets', state: 'failed' }]);
  });

  it('何も当たらず、すべて読めていれば、まとまりは無い', () => {
    expect(groupPlan(searchAll(corpora, 'あいうえおかきくけこ'), ALL_READY, null)).toEqual([]);
  });

  it('当たったのが定例の発表だけの政策の動きも、まとまりにする（「出す」を押せるように）。当たった種類のあと、読めていない種類の前', () => {
    const only = searchAll(corpora, '人事');
    expect(only.kinds.updates).toMatchObject({ total: 0, hidden: 1 });
    expect(hiddenOf(only)).toBe(1);
    expect(groupPlan(only, ALL_READY, null)).toEqual([{ kind: 'updates', state: 'ready' }]);
    const r = searchAll(corpora, '医療');
    const plan = groupPlan(r, LOADING, null);
    expect(plan.map(g => g.kind)).toEqual(['budget', 'matters', 'programs', 'updates', 'projects', 'payees', 'datasets']);
    // 定例の発表も出しているときは、ふつうの当たりとして並ぶ
    expect(hiddenOf(searchAll(corpora, '人事', { noise: true }))).toBe(0);
    expect(hiddenOf(null)).toBe(0);
  });

  it('読めていない種類は、状態ごとに1つにまとめる（読み込み中の3種類を3回言わない）', () => {
    expect(waitBlocks(groupPlan(searchAll(corpora, '国債'), LOADING, null))).toEqual([{ state: 'loading', kinds: ['projects', 'payees', 'datasets'] }]);
    expect(waitBlocks(groupPlan(searchAll(corpora, '国債'), SOME, null))).toEqual([
      { state: 'loading', kinds: ['projects', 'payees'] },
      { state: 'failed', kinds: ['datasets'] }
    ]);
    expect(waitBlocks(groupPlan(searchAll(corpora, '国債'), ALL_READY, null))).toEqual([]);
  });
});

describe('読み上げる文', () => {
  it('何種類で何件か。読み込み中の種類も言う', () => {
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, ALL_READY))).toBe('医療：6種類で 15件見つかりました。');
    expect(announce(r.query, tallies(r, LOADING))).toBe('医療：3種類で 7件見つかりました。事業、支出先、国のデータの目録は読み込み中です。');
  });

  it('見つからないとき、絞り込み中のとき、何も打っていないとき', () => {
    const none = searchAll(corpora, 'あいうえお');
    expect(announce(none.query, tallies(none, ALL_READY))).toBe('あいうえお：見つかりませんでした。');
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, ALL_READY), 'projects')).toBe('医療：事業で 3件見つかりました。');
    expect(announce(r.query, tallies(r, ALL_READY), 'updates')).toBe('医療：政策の動きには見つかりませんでした。');
    expect(announce(parseQuery('  '), tallies(r, ALL_READY))).toBe('');
  });

  it('絞り込んだ種類が読み込み中なら、それだけを言う（まださがしていないので「見つからない」とは言わない）', () => {
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, LOADING), 'payees')).toBe('医療：支出先は読み込み中です。');
    expect(announce(r.query, tallies(r, LOADING), 'budget')).toBe('医療：予算の項目で 2件見つかりました。');
  });

  it('何も当たらず、まだ読み込み中の種類があれば、画面の見出しと同じ「いまのところ見つかっていません」', () => {
    const none = searchAll(corpora, 'あいうえお');
    expect(announce(none.query, tallies(none, LOADING))).toBe('あいうえお：いまのところ見つかっていません。事業、支出先、国のデータの目録は読み込み中です。');
  });

  it('出していない定例の発表があれば、その件数も言う。当たったのがそれだけなら「見つからない」とは言わない', () => {
    const only = searchAll(corpora, '人事');
    expect(announce(only.query, tallies(only, ALL_READY), null, hiddenOf(only))).toBe('人事：見つかったのは、定例の発表（人事・入札・会見など）1件だけです。いまは出していません。');
    expect(announce(only.query, tallies(only, ALL_READY), 'updates', 1)).toBe('人事：見つかったのは、定例の発表（人事・入札・会見など）1件だけです。いまは出していません。');
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, ALL_READY), null, hiddenOf(r))).toBe('医療：6種類で 15件見つかりました。ほかに、定例の発表（人事・入札・会見など）が 1件あります。');
    // ほかの種類に絞っているときは言わない
    expect(announce(r.query, tallies(r, ALL_READY), 'projects', 1)).toBe('医療：事業で 3件見つかりました。');
  });

  it('件数は3けたごとに区切る', () => {
    const t = tallies(null, ALL_READY).map(x => (x.kind === 'datasets' ? { ...x, total: 12345 } : x));
    expect(announce(parseQuery('の'), t)).toBe('の：1種類で 12,345件見つかりました。');
  });
});

describe('短いカタカナのことばが、長いことばの一部に当たっただけのとき（shortSay）', () => {
  const FIELDS = [{ key: 't', w: 30, name: true }];
  const kana = (...titles: string[]): Corpora => ({
    projects: { kind: 'projects', fields: FIELDS, docs: titles.map(t => makeDoc([t], 0)), raw: i => [titles[i] ?? ''], hit: i => ({ kind: 'projects', id: String(i), title: titles[i] ?? '', context: '', href: '#', external: false }) }
  });
  const say = (cs: Corpora, q: string, states = ALL_READY, filter: 'projects' | null = null): string => {
    const r = searchAll(cs, q);
    return shortSay(r, tallies(r, states), filter);
  };
  const LONG = ['クレジット制度', 'レジリエンス強化', '北海道レジリエンス', 'レジデンス', 'サイバーレジリエンスの強化'];

  it('そのことばだけのものが無ければ、そう言う。例は、出ている行の、書いてあるままのことばを3つまで（ことばで始まる題が先に並ぶ。同じことばは1つに）', () => {
    expect(say(kana(...LONG), 'レジ')).toBe('「レジ」だけのことばは、見つかりませんでした。下は、「レジリエンス」「レジデンス」「クレジット」など、長いことばの一部に入っているものです。');
    // 半角で打っても、全角で引く
    expect(say(kana('クレジット'), 'ﾚｼﾞ')).toContain('「レジ」だけのことばは、見つかりませんでした。下は、「クレジット」など、');
  });
  it('そのことばだけのものが1割に満たなければ、その件数。1割以上なら言わない', () => {
    const many = Array.from({ length: 11 }, (_, i) => `クレジット${i}`);
    expect(say(kana(...many, 'レジの導入'), 'レジ')).toBe('「レジ」だけのことばがあるのは1件で、先に並べています。ほかは、「クレジット」など、長いことばの一部です。');
    expect(say(kana(...many.slice(0, 9), 'レジの導入'), 'レジ')).toBe('');
  });
  it('ひらがなで書いてあるもの（「ごみ」は同じことば、「ひとり親」は「トリ」ではない。どちらかは、字からは分からない）：カタカナのことだけを言い、ほかを「長いことばの一部」と言い切らない。1割以上なら、何も言わない', () => {
    const many = Array.from({ length: 30 }, (_, i) => `ペトリオット${i}`);
    expect(say(kana(...many, 'トリの調査', 'ひとり親家庭の支援'), 'トリ')).toBe('カタカナの「トリ」だけのことばがあるのは1件で、先に並べています。ほかのほとんどは、「ペトリオット」など、長いことばの一部です。');
    expect(say(kana(...many, 'ひとり親家庭の支援'), 'トリ')).toBe('カタカナの「トリ」だけのことばは、見つかりませんでした。ほとんどは、「ペトリオット」など、長いことばの一部に入っているものです。');
    expect(say(kana(...many, 'ひとり親家庭の支援'), 'トリ', ALL_READY, 'projects')).toMatch(/^この中に、カタカナの「トリ」だけのことばはありません。ほとんどは、「ペトリオット」/);
    expect(say(kana('ゴミュ', 'ごみの処理'), 'ゴミ')).toBe('');
  });
  it('ほかのことばといっしょのとき・種類で絞っているときは、「見つからなかった」と言い切らない', () => {
    expect(say(kana(...LONG), 'レジ 制度')).toBe('この中に、「レジ」だけのことばはありません。「クレジット」など、長いことばの一部に入っているものです。');
    expect(say(kana(...LONG), 'レジ', ALL_READY, 'projects')).toMatch(/^この中に、/);
  });
  it('4文字以上・ひらがな・漢字のことば、読み込み中、何も見つからないとき、短いことばが2つのときは、何も言わない', () => {
    expect(say(kana(...LONG), 'レジリ')).not.toBe('');
    for (const q of ['クレジ' + 'ット', 'れじ', '制度', 'ダム', 'レジ サイ']) expect(say(kana(...LONG), q), q).toBe('');
    expect(say(kana(...LONG), 'レジ', LOADING)).toBe('');
  });
});

describe('見つからなかったときの次の手', () => {
  it('「書き方を変える」の例の2つの書き方は、ほんとうに別のことばとしてさがす（片方でさがすと、もう片方だけで書いてあるものは見つからない）', () => {
    const titles = SEARCHED_APART.map(w => `${w}のある人の支援`);
    const corpus: Corpora = { projects: { kind: 'projects', fields: [{ key: 't', w: 30, name: true }], docs: titles.map(t => makeDoc([t], 0)), raw: i => [titles[i] ?? ''], hit: i => ({ kind: 'projects', id: String(i), title: titles[i] ?? '', context: '', href: '#', external: false }) } };
    for (const [i, w] of SEARCHED_APART.entries()) expect(searchAll(corpus, w).kinds.projects?.hits.map(h => h.title), w).toEqual([titles[i]]);
  });
  it('さがせなかった種類と、読み込み中の種類（ことばを1つ減らすのは fewer.test.ts）', () => {
    expect(noHitHelp(FAILED)).toEqual({ skipped: ['projects', 'payees', 'datasets'], loading: [] });
    expect(noHitHelp(LOADING)).toEqual({ skipped: [], loading: ['projects', 'payees', 'datasets'] });
  });
});

describe('政策の動きの行：公募・意見募集の、きょうの状態', () => {
  const stage = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
  it('状態は札（hitCall：締切までは「意見募集中」、過ぎたら「意見募集は終了」）、あと何日かは行の左（rowDue）、締め切られたことは説明に。ほかの行は説明のまま', () => {
    const hit = { context: '厚生労働省', call: { stage, deadline: '2026-12-18' } };
    expect(hitCall(hit, '2026-12-04')?.word).toBe('意見募集中');
    expect(hitContext(hit, '2026-12-04')).toBe('厚生労働省');
    expect(rowDue(hit, '2026-12-04')).toMatchObject({ n: 14, date: '12月18日（金）', rest: 'まで', soon: true });
    expect(rowDue(hit, '2026-12-03')).toMatchObject({ n: 15, soon: false });
    expect(rowDue(hit, '2026-12-18')).toMatchObject({ word: 'きょう' });
    expect(hitCall(hit, '2026-12-19')?.word).toBe('意見募集は終了');
    expect(rowDue(hit, '2026-12-19')).toBeNull();
    expect(hitContext(hit, '2026-12-19')).toBe('厚生労働省 ・ 12月18日（金）で締め切られました');
    expect(hitContext(hit, '2027-02-04')).toBe('厚生労働省 ・ 2026年12月18日（金）で締め切られました');
    // 締切の日付が無ければ、状態は言わない（札も日付も出さない。段階の印のことば「意見募集」だけ）
    const bare = { context: '厚生労働省', call: { stage } };
    expect(hitCall(bare, '2026-12-19')).toBeNull();
    expect(rowDue(bare, '2026-12-19')).toBeNull();
    expect(hitContext(bare, '2026-12-19')).toBe('厚生労働省');
    expect(hitContext({ context: '内閣' }, '2026-12-19')).toBe('内閣');
    expect(hitContext({ context: '', call: { stage, deadline: '2026-12-18' } }, '2026-12-19')).toBe('12月18日（金）で締め切られました');
  });
});

describe('件数・リンク・日付・棒', () => {
  it('はじめに出す件数と、「もっと見る」のあとの件数', () => {
    expect(firstRows(false)).toBe(5);
    expect(firstRows(true)).toBe(30);
    expect(nextRows(5, 100)).toBe(35);
    expect(nextRows(35, 50)).toBe(50);
    expect(nextRows(5, 0)).toBe(0);
  });

  it('事業と支出先の一覧へのリンク', () => {
    expect(listHref('projects', '医療 介護')).toBe('#projects/q=%E5%8C%BB%E7%99%82+%E4%BB%8B%E8%AD%B7');
    expect(listHref('payees', 'A&B')).toBe('#projects/tab=payees&q=A%26B');
    expect(argParams(parseRoute(listHref('payees', 'A&B')).arg).get('q')).toBe('A&B');
  });

  it('日付：月・日・曜日。きょうと年がちがえば、年も。種類の呼び名を付ける。締切はここでは言わない（rowDue）', () => {
    expect(rowDate({ date: '2026-11-25', dateRole: 'event' }, '2026-12-02')).toEqual({ day: '11月25日（水）', label: '' });
    expect(rowDate({ date: '2021-03-05', dateRole: 'updated' }, '2026-12-02')).toEqual({ day: '2021年3月5日（金）', label: '更新' });
    // いまの段階の日付が記録に無いとき（lib/updates.ts の undated）の、記録のいちばん新しい出来事の日
    expect(rowDate({ date: '2026-12-03', dateRole: 'last' }, '2026-12-18')).toEqual({ day: '12月3日（木）', label: '最後の記録' });
    expect(rowDate({ date: '2027-01-31', dateRole: 'deadline' }, '2026-12-02')).toBeNull();
    expect(rowDate({}, '2026-12-02')).toBeNull();
    expect(rowDate({ date: '2026-13-40', dateRole: 'event' }, '2026-12-02')).toBeNull();
  });

  it('金額の線の長さ：いちばん大きい金額に対する割合。0や数でないものは0、とても小さいものは0.01', () => {
    expect(yenLine(50, 200)).toBe(0.25);
    expect(yenLine(200, 200)).toBe(1);
    expect(yenLine(1, 1e12)).toBe(0.01);
    expect(yenLine(0, 100)).toBe(0);
    expect(yenLine(undefined, 100)).toBe(0);
    expect(yenLine(Number.NaN, 100)).toBe(0);
    expect(yenLine(10, 0)).toBe(0);
    expect(yenLine(300, 200)).toBe(1);
  });

  it('行の金額：決まった文字（予算の項目）があればそれ、無ければ円の金額から。金額が無ければ出さない', () => {
    // 1兆円からの書き方がちがう：円の金額からだと 8.98兆円、お金の流れと同じ文字は 9.0兆円
    expect(rowAmount({ yen: 8.98e12, amount: { num: '9.0', unit: '兆円' } })).toEqual({ num: '9.0', unit: '兆円' });
    expect(rowAmount({ yen: 8.98e12 })).toEqual({ num: '8.98', unit: '兆円' });
    expect(rowAmount({ yen: 456.46721e8, amount: { num: '456', unit: '億円' } })).toEqual({ num: '456', unit: '億円' });
    expect(rowAmount({ yen: 12.34e8 })).toEqual({ num: '12.3', unit: '億円' });
    expect(rowAmount({ yen: 3.4e7 })).toEqual({ num: '3,400', unit: '万円' });
    expect(rowAmount({})).toBeNull();
    expect(rowAmount({ amount: { num: '456', unit: '億円' } })).toBeNull();
  });

  it('線の長さのもと：出している行の中のいちばん大きい金額（金額の無い行・数でない金額は数えない）', () => {
    expect(rowsMaxYen([{ yen: 3 }, { yen: 10 }, {}, { yen: Number.NaN }, { yen: 7 }])).toBe(10);
    expect(rowsMaxYen([])).toBe(0);
    expect(rowsMaxYen([{}, { yen: -5 }])).toBe(0);
  });

  it('出典：行のもとにした公式のページを、同じページは1つにして並べる。同じ名前のちがうページには、行の題の書き出しを添える', () => {
    const hit = (id: string, title: string, source?: { name: string; url: string }): SearchHit => ({
      kind: 'updates',
      id,
      title,
      context: '',
      href: `#updates/${id}`,
      external: false,
      score: 0,
      exact: false,
      ...(source ? { source } : {})
    });
    const list = groupSources([
      hit('a', '医療法の改正案', { name: '厚生労働省', url: 'https://www.mhlw.go.jp/a' }),
      hit('b', '予算の説明', { name: '財務省', url: 'https://www.mof.go.jp/b' }),
      hit('c', '地域医療構想の見直しについて', { name: '厚生労働省', url: 'https://www.mhlw.go.jp/c' }),
      hit('d', '医療法の改正案（再掲）', { name: '厚生労働省', url: 'https://www.mhlw.go.jp/a' }),
      hit('e', '出典の無い動き'),
      hit('f', '地域医療構想の見直しについて（続報）', { name: '厚生労働省', url: 'https://www.mhlw.go.jp/f' }),
      hit('g', '長い名前', { name: 'とても長い名前の公式のページで、出典の行に入りきらないもの', url: 'https://example.go.jp/g' })
    ]);
    expect(list).toEqual([
      { name: '厚生労働省「医療法の改正案」', url: 'https://www.mhlw.go.jp/a' },
      { name: '財務省', url: 'https://www.mof.go.jp/b' },
      { name: '厚生労働省「地域医療構想の見…」', url: 'https://www.mhlw.go.jp/c' },
      { name: '厚生労働省「地域医療構想の見…」（2）', url: 'https://www.mhlw.go.jp/f' },
      { name: 'とても長い名前の公式のページで、出典の行に入りきら…', url: 'https://example.go.jp/g' }
    ]);
    expect(groupSources([])).toEqual([]);
  });

  it('制度・補助金のタイル：補助金は「制度をさがす」と同じ数（受付中のもの全部）で言い、1行にまとめた数を添える', () => {
    expect(programsWhat(27, 239, 264)).toBe('人が確かめた制度 27件と、受付中の補助金 239件（同じもの 2件は1行に）');
    expect(programsWhat(27, 0, 27)).toBe('人が確かめた制度 27件と、受付中の補助金 0件');
    expect(programsWhat(1000, 2000, 3000)).toBe('人が確かめた制度 1,000件と、受付中の補助金 2,000件');
  });

  it('読み込みの結果を、種類の状態にする', () => {
    expect(stateOf({ status: 'loading' })).toBe('loading');
    expect(stateOf({ status: 'ready' })).toBe('ready');
    expect(stateOf({ status: 'error' })).toBe('failed');
  });
});

describe('起動のあとに届くファイル（法案と予算の案件・受付中の補助金）：届くまで・読めなかったときに、0件とも「見つからない」とも言わない', () => {
  const LATE: KindStates = { ...ALL_READY, matters: 'loading' };
  const LOST: KindStates = { ...ALL_READY, matters: 'failed' };

  it('ファイルの状態（待っている・読めなかった・それ以外）を、さがすときの状態にする', () => {
    expect([lateState('waiting'), lateState('failed'), lateState(null)]).toEqual(['loading', 'failed', 'ready']);
    expect([latePart('waiting'), latePart('failed'), latePart(null)]).toEqual(['loading', 'failed', null]);
  });

  it('法案と予算の案件：件数を数えず（0と言わない）、まとまりは読めていない種類に入る。「すべて」の件数は言い切らない', () => {
    const r = searchAll(corpora, '医療');
    expect(tallies(r, LATE).find(x => x.kind === 'matters')).toEqual({ kind: 'matters', state: 'loading', total: null, strength: 0 });
    expect(tallies(r, LOST).find(x => x.kind === 'matters')).toEqual({ kind: 'matters', state: 'failed', total: null, strength: 0 });
    expect(groupPlan(r, LOST, null).at(-1)).toEqual({ kind: 'matters', state: 'failed' });
    expect(groupPlan(r, LATE, 'matters')).toEqual([{ kind: 'matters', state: 'loading' }]);
    expect([unsureOf(tallies(r, LATE)), unsureOf(tallies(r, LOST)), unsureOf(tallies(r, FAILED)), unsureOf(tallies(r, ALL_READY))]).toEqual([true, true, true, false]);
  });

  it('読み上げ：読み込み中・読み込めなかった種類の名前を言う。絞り込んだ種類が読めなかったら、それだけを言う', () => {
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, LATE))).toBe('医療：5種類で 14件見つかりました。法案と予算の案件は読み込み中です。');
    expect(announce(r.query, tallies(r, LOST))).toBe('医療：5種類で 14件見つかりました。法案と予算の案件は読み込めませんでした。');
    expect(announce(r.query, tallies(r, LOST), 'matters')).toBe('医療：法案と予算の案件は読み込めませんでした。');
    expect(announce(r.query, tallies(r, LATE), 'matters')).toBe('医療：法案と予算の案件は読み込み中です。');
    const none = searchAll(corpora, 'あいうえお');
    expect(announce(none.query, tallies(none, LATE))).toBe('あいうえお：いまのところ見つかっていません。法案と予算の案件は読み込み中です。');
    expect(announce(none.query, tallies(none, LOST))).toBe('あいうえお：読み込めた種類には見つかりませんでした。法案と予算の案件は読み込めませんでした。');
    expect(announce(none.query, tallies(none, ALL_READY))).toBe('あいうえお：見つかりませんでした。');
  });

  it('受付中の補助金：制度・補助金の件数に印（part）を付け（人が確かめた制度だけの数）、当たりが0件でもまとまりを出す', () => {
    const only = { updates: corpora.updates, budget: corpora.budget, programs: programsCorpus(programs, []) };
    const r = searchAll(only, '国債');
    const t = tallies(r, ALL_READY, 'loading');
    expect(t.find(x => x.kind === 'programs')).toEqual({ kind: 'programs', state: 'ready', total: 0, strength: 0, part: 'loading' });
    expect(t.filter(x => x.part).map(x => x.kind)).toEqual(['programs']);
    expect(unsureOf(t)).toBe(true);
    // 当たった種類のあと、読めていない種類の前
    expect(groupPlan(r, LOADING, null, 'failed').map(g => g.kind)).toEqual(['budget', 'updates', 'programs', 'projects', 'payees', 'datasets']);
    expect(groupPlan(r, LOADING, null, 'failed').find(g => g.kind === 'programs')).toEqual({ kind: 'programs', state: 'ready' });
    // 読めたなら、0件のまとまりは出さない
    expect(groupPlan(r, ALL_READY, null).map(g => g.kind)).toEqual(['budget', 'updates']);
    // 当たりがあれば、ふつうの順に1回だけ
    const hit = searchAll(corpora, '医療');
    expect(groupPlan(hit, ALL_READY, null, 'loading').filter(g => g.kind === 'programs')).toHaveLength(1);
  });

  it('読み上げ：受付中の補助金をまださがせていなければ、そう言う（人が確かめた制度に無くても「見つからない」とは言い切らない）', () => {
    const none = searchAll(corpora, 'あいうえお');
    expect(announce(none.query, tallies(none, ALL_READY, 'loading'))).toBe('あいうえお：いまのところ見つかっていません。受付中の補助金は読み込み中です。');
    expect(announce(none.query, tallies(none, ALL_READY, 'failed'))).toBe('あいうえお：読み込めた種類には見つかりませんでした。受付中の補助金は読み込めませんでした。');
    expect(announce(none.query, tallies(none, ALL_READY, 'failed'), 'programs')).toBe('あいうえお：人が確かめた制度には見つかりませんでした。受付中の補助金は読み込めませんでした。');
    expect(announce(none.query, tallies(none, ALL_READY, 'loading'), 'programs')).toBe('あいうえお：いまのところ見つかっていません。受付中の補助金は読み込み中です。');
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, ALL_READY, 'loading'), 'programs')).toBe('医療：制度・補助金で 4件見つかりました。受付中の補助金は読み込み中です。');
    expect(announce(r.query, tallies(r, LATE, 'failed'))).toBe('医療：5種類で 14件見つかりました。法案と予算の案件は読み込み中です。受付中の補助金は読み込めませんでした。');
  });

  it('見つからなかったとき：受付中の補助金の状態も、次の手に', () => {
    expect(noHitHelp(ALL_READY, 'failed')).toEqual({ skipped: [], loading: [], part: 'failed' });
    expect(noHitHelp(ALL_READY)).toEqual({ skipped: [], loading: [] });
    expect(noHitHelp(LOST)).toEqual({ skipped: ['matters'], loading: [] });
  });

  it('制度・補助金のタイル：補助金は「制度をさがす」と同じ数（受付中のもの全部）で言い、1行にまとめた数を添える', () => {
    expect(programsWhat(27, 239, 264)).toBe('人が確かめた制度 27件と、受付中の補助金 239件（同じもの 2件は1行に）');
    expect(programsWhat(27, 0, 27)).toBe('人が確かめた制度 27件と、受付中の補助金 0件');
    expect(programsWhat(1000, 2000, 3000)).toBe('人が確かめた制度 1,000件と、受付中の補助金 2,000件');
  });

  it('読み込みの結果を、種類の状態にする', () => {
    expect(stateOf({ status: 'loading' })).toBe('loading');
    expect(stateOf({ status: 'ready' })).toBe('ready');
    expect(stateOf({ status: 'error' })).toBe('failed');
  });
});

describe('起動のあとに届くファイル（法案と予算の案件・受付中の補助金）：届くまで・読めなかったときに、0件とも「見つからない」とも言わない', () => {
  const LATE: KindStates = { ...ALL_READY, matters: 'loading' };
  const LOST: KindStates = { ...ALL_READY, matters: 'failed' };

  it('ファイルの状態（待っている・読めなかった・それ以外）を、さがすときの状態にする', () => {
    expect([lateState('waiting'), lateState('failed'), lateState(null)]).toEqual(['loading', 'failed', 'ready']);
    expect([latePart('waiting'), latePart('failed'), latePart(null)]).toEqual(['loading', 'failed', null]);
  });

  it('法案と予算の案件：件数を数えず（0と言わない）、まとまりは読めていない種類に入る。「すべて」の件数は言い切らない', () => {
    const r = searchAll(corpora, '医療');
    expect(tallies(r, LATE).find(x => x.kind === 'matters')).toEqual({ kind: 'matters', state: 'loading', total: null, strength: 0 });
    expect(tallies(r, LOST).find(x => x.kind === 'matters')).toEqual({ kind: 'matters', state: 'failed', total: null, strength: 0 });
    expect(groupPlan(r, LOST, null).at(-1)).toEqual({ kind: 'matters', state: 'failed' });
    expect(groupPlan(r, LATE, 'matters')).toEqual([{ kind: 'matters', state: 'loading' }]);
    expect([unsureOf(tallies(r, LATE)), unsureOf(tallies(r, LOST)), unsureOf(tallies(r, FAILED)), unsureOf(tallies(r, ALL_READY))]).toEqual([true, true, true, false]);
  });

  it('読み上げ：読み込み中・読み込めなかった種類の名前を言う。絞り込んだ種類が読めなかったら、それだけを言う', () => {
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, LATE))).toBe('医療：5種類で 14件見つかりました。法案と予算の案件は読み込み中です。');
    expect(announce(r.query, tallies(r, LOST))).toBe('医療：5種類で 14件見つかりました。法案と予算の案件は読み込めませんでした。');
    expect(announce(r.query, tallies(r, LOST), 'matters')).toBe('医療：法案と予算の案件は読み込めませんでした。');
    expect(announce(r.query, tallies(r, LATE), 'matters')).toBe('医療：法案と予算の案件は読み込み中です。');
    const none = searchAll(corpora, 'あいうえお');
    expect(announce(none.query, tallies(none, LATE))).toBe('あいうえお：いまのところ見つかっていません。法案と予算の案件は読み込み中です。');
    expect(announce(none.query, tallies(none, LOST))).toBe('あいうえお：読み込めた種類には見つかりませんでした。法案と予算の案件は読み込めませんでした。');
    expect(announce(none.query, tallies(none, ALL_READY))).toBe('あいうえお：見つかりませんでした。');
  });

  it('受付中の補助金：制度・補助金の件数に印（part）を付け（人が確かめた制度だけの数）、当たりが0件でもまとまりを出す', () => {
    const only = { updates: corpora.updates, budget: corpora.budget, programs: programsCorpus(programs, []) };
    const r = searchAll(only, '国債');
    const t = tallies(r, ALL_READY, 'loading');
    expect(t.find(x => x.kind === 'programs')).toEqual({ kind: 'programs', state: 'ready', total: 0, strength: 0, part: 'loading' });
    expect(t.filter(x => x.part).map(x => x.kind)).toEqual(['programs']);
    expect(unsureOf(t)).toBe(true);
    // 当たった種類のあと、読めていない種類の前
    expect(groupPlan(r, LOADING, null, 'failed').map(g => g.kind)).toEqual(['budget', 'updates', 'programs', 'projects', 'payees', 'datasets']);
    expect(groupPlan(r, LOADING, null, 'failed').find(g => g.kind === 'programs')).toEqual({ kind: 'programs', state: 'ready' });
    // 読めたなら、0件のまとまりは出さない
    expect(groupPlan(r, ALL_READY, null).map(g => g.kind)).toEqual(['budget', 'updates']);
    // 当たりがあれば、ふつうの順に1回だけ
    const hit = searchAll(corpora, '医療');
    expect(groupPlan(hit, ALL_READY, null, 'loading').filter(g => g.kind === 'programs')).toHaveLength(1);
  });

  it('読み上げ：受付中の補助金をまださがせていなければ、そう言う（人が確かめた制度に無くても「見つからない」とは言い切らない）', () => {
    const none = searchAll(corpora, 'あいうえお');
    expect(announce(none.query, tallies(none, ALL_READY, 'loading'))).toBe('あいうえお：いまのところ見つかっていません。受付中の補助金は読み込み中です。');
    expect(announce(none.query, tallies(none, ALL_READY, 'failed'))).toBe('あいうえお：読み込めた種類には見つかりませんでした。受付中の補助金は読み込めませんでした。');
    expect(announce(none.query, tallies(none, ALL_READY, 'failed'), 'programs')).toBe('あいうえお：人が確かめた制度には見つかりませんでした。受付中の補助金は読み込めませんでした。');
    expect(announce(none.query, tallies(none, ALL_READY, 'loading'), 'programs')).toBe('あいうえお：いまのところ見つかっていません。受付中の補助金は読み込み中です。');
    const r = searchAll(corpora, '医療');
    expect(announce(r.query, tallies(r, ALL_READY, 'loading'), 'programs')).toBe('医療：制度・補助金で 4件見つかりました。受付中の補助金は読み込み中です。');
    expect(announce(r.query, tallies(r, LATE, 'failed'))).toBe('医療：5種類で 14件見つかりました。法案と予算の案件は読み込み中です。受付中の補助金は読み込めませんでした。');
  });

  it('見つからなかったとき：受付中の補助金の状態も、次の手に', () => {
    expect(noHitHelp(ALL_READY, 'failed')).toEqual({ skipped: [], loading: [], part: 'failed' });
    expect(noHitHelp(ALL_READY)).toEqual({ skipped: [], loading: [] });
    expect(noHitHelp(LOST)).toEqual({ skipped: ['matters'], loading: [] });
  });

  it('制度・補助金のタイル：受付中の補助金の件数を 0 と言わず、読み込み中・読み込めなかったと言う', () => {
    expect(programsWhat(27, 0, 27, 'loading')).toBe('人が確かめた制度 27件と、受付中の補助金（読み込んでいます…）');
    expect(programsWhat(27, 0, 27, 'failed')).toBe('人が確かめた制度 27件と、受付中の補助金（読み込めませんでした）');
    expect(programsWhat(27, 0, 27, null)).toBe('人が確かめた制度 27件と、受付中の補助金 0件');
  });
});

describe('帯の答えの1文', () => {
  const list = (over: Partial<Record<KindTally['kind'], Partial<KindTally>>> = {}): KindTally[] =>
    tallies(null, ALL_READY).map(t => ({ ...t, total: 0, ...(over[t.kind] ?? {}) }));
  const said = (s: BandSay): string => `${s.lead}${s.n === undefined ? '' : `<${s.n}>件。`}`;

  it('すべて読めていれば、合う件数。1つの種類を見ているときは、その種類の件数', () => {
    const l = list({ programs: { total: 5 }, projects: { total: 19 } });
    expect(bandSay('省エネ', l)).toEqual({ lead: '「省エネ」に合うものは、', n: 24, sup: [] });
    expect(bandSay('省エネ', l, 'projects')).toEqual({ lead: '「省エネ」に合う事業は、', n: 19, sup: [] });
  });

  it('0件は、大きな数にしないで、ことばで言う。見ている種類だけが0件なら、ほかの種類の件数を添える', () => {
    expect(bandSay('ぬぬぬ', list())).toEqual({ lead: '「ぬぬぬ」に合うものは、ありませんでした。', sup: [] });
    const s = bandSay('省エネ', list({ projects: { total: 1200 } }), 'budget');
    expect(s).toEqual({ lead: '「省エネ」に合う予算の項目は、ありませんでした。', sup: ['ほかの種類には、1,200件あります。'] });
    // どの種類にも無ければ、そう言う。まだ読めていない種類や、出していない定例の発表があるときは、言い切らない
    expect(bandSay('ぬぬぬ', list(), 'budget').sup).toEqual(['ほかの種類にも、ありませんでした。']);
    expect(bandSay('ぬぬぬ', list({ payees: { state: 'loading', total: null } }), 'budget').sup).toEqual([]);
    expect(bandSay('ぬぬぬ', list({ payees: { state: 'failed', total: null } }), 'budget').sup).toEqual([]);
    expect(bandSay('ぬぬぬ', list(), 'budget', 3).sup).toEqual([]);
  });

  it('読み込み中・読み込めなかった種類があれば、数を「すべて」とも、0を「無い」とも言わない。何がまだかを支える文で言う', () => {
    const wait = { state: 'loading', total: null } as const;
    const lost = { state: 'failed', total: null } as const;
    const a = bandSay('省エネ', list({ programs: { total: 5 }, projects: wait, payees: wait }));
    expect([said(a), a.sup]).toEqual(['「省エネ」に合うものは、いまのところ<5>件。', ['事業、支出先は、読み込み中です。']]);
    const b = bandSay('省エネ', list({ programs: { total: 5 }, projects: lost }));
    expect([said(b), b.sup]).toEqual(['「省エネ」に合うものは、読み込めた種類に<5>件。', ['事業は、読み込めませんでした。']]);
    expect(bandSay('省エネ', list({ projects: wait, payees: lost }))).toEqual({ lead: '「省エネ」に合うものは、いまのところ見つかっていません。', sup: ['事業は、読み込み中です。支出先は、読み込めませんでした。'] });
    expect(bandSay('省エネ', list({ projects: lost })).lead).toBe('「省エネ」に合うものは、読み込めた種類には、ありませんでした。');
    // 見ている種類がまだ読めていないときは、それだけを言う
    expect(bandSay('省エネ', list({ projects: wait }), 'projects')).toEqual({ lead: '事業は、読み込み中です。', sup: [] });
    expect(bandSay('省エネ', list({ projects: lost }), 'projects').lead).toBe('事業は、読み込めませんでした。');
  });

  it('受付中の補助金をまださがせていなければ、人が確かめた制度だけの数だと言う', () => {
    const part = (p: 'loading' | 'failed', total: number) => list({ programs: { total, part: p } });
    expect(said(bandSay('省エネ', part('failed', 3), 'programs'))).toBe('人が確かめた制度のうち、「省エネ」に合うものは、<3>件。');
    expect(bandSay('省エネ', part('failed', 0), 'programs')).toEqual({ lead: '人が確かめた制度のうち、「省エネ」に合うものは、ありませんでした。', sup: ['受付中の補助金は、読み込めませんでした。'] });
    expect(said(bandSay('省エネ', part('loading', 3)))).toBe('「省エネ」に合うものは、いまのところ<3>件。');
    expect(bandSay('省エネ', part('failed', 0)).lead).toBe('「省エネ」に合うものは、読み込めた種類には、ありませんでした。');
  });

  it('当たったのが定例の発表だけなら、「ありません」とは言わない（ほかの種類を見ているときは、その種類のことだけ）', () => {
    expect(bandSay('人事異動', list(), null, 12)).toEqual({ lead: '「人事異動」に合うものは、定例の発表だけです。', sup: [] });
    expect(bandSay('人事異動', list(), 'updates', 12).lead).toBe('「人事異動」に合うものは、定例の発表だけです。');
    expect(bandSay('人事異動', list(), 'budget', 12).lead).toBe('「人事異動」に合う予算の項目は、ありませんでした。');
    expect(said(bandSay('人事異動', list({ projects: { total: 2 } }), null, 12))).toBe('「人事異動」に合うものは、<2>件。');
  });

  it('12文字より長いことばは、支える文のほうに引く（40文字まで）', () => {
    expect(bandSay('あ'.repeat(12), list()).lead).toContain('「あ');
    expect(bandSay('あ'.repeat(13), list({ budget: { total: 34 } }))).toEqual({ lead: '合うものは、', n: 34, sup: [`「${'あ'.repeat(13)}」でさがしました。`] });
    expect(bandSay('あ'.repeat(500), list()).sup).toEqual([`「${'あ'.repeat(40)}…」でさがしました。`]);
  });
});

describe('種類の切りかえの数・まとまりのひとこと・題の折れ目', () => {
  it('数の横のしるし：まだ数えられないものは「…」「—」、一部だけの数には「+」。わけは読み上げで言う', () => {
    const t = tallies(null, ALL_READY)[2]!;
    expect(tallyMark({ ...t, total: 0 })).toEqual({ n: 0, unit: '件' });
    expect(tallyMark({ ...t, total: 1234, part: 'failed' })).toEqual({ n: '1,234+', unit: '件（受付中の補助金は読み込めませんでした）' });
    expect(tallyMark({ ...t, state: 'loading', total: null })).toEqual({ n: '…', unit: '読み込み中…' });
    expect(tallyMark({ ...t, state: 'failed', total: null })).toEqual({ n: '—', unit: '読み込めませんでした' });
    expect(stateWord('ready')).toBe('');
  });

  it('ひとこと：金額の種類は、何の額か・線が何の長さか。締切の線のことは、線のある行が出ているときだけ', () => {
    expect(groupNote('budget', '令和8年度の当初予算', false)).toMatchObject({ note: '令和8年度の当初予算の金額です。', line: '下の線は、いちばん多い行とくらべた長さです。' });
    // 事業の金額は、シートの年度で言う（「今年度」とは書かない：日がたって、ちがう年を指す）
    expect(groupNote('projects', '令和8年度の当初予算', false)?.note).toBe('金額は、令和8年度の当初予算（一般会計と特別会計の合計）です。');
    expect(groupNote('programs', '', true)?.line).toBe('下の線は、締切までの日数です（右はしで30日）。');
    expect(groupNote('programs', '', false)).toMatchObject({ note: '', line: '' });
    // 出ている行が1つだけなら、くらべる相手が無いので、線のことは言わない
    expect(groupNote('payees', '', false, 1)?.line).toBe('');
    expect(groupNote('payees', '', false, 2)?.line).toBe('下の線は、いちばん多い行とくらべた長さです。');
    expect(groupNote('updates', '', false)).toBeNull();
    expect(groupNote('matters', '', false)).toBeNull();
  });

  it('題：当たった所と、文節の切れ目を合わせる。つなげると、もとの字のまま', () => {
    const text = '中小企業の省エネルギー設備の導入を支援する事業';
    const parts = markedParts(text, parseQuery('省エネ'), true);
    expect(parts.map(p => p.pieces.join('')).join('')).toBe(text);
    expect(parts.filter(p => p.hit).map(p => p.pieces.join(''))).toEqual(['省エネ']);
    expect(parts.flatMap(p => p.pieces).length).toBeGreaterThan(3);
    expect(parts[0]!.brk).toBe(false);
    expect(markedParts('', parseQuery('省エネ'))).toEqual([]);
    expect(markedParts('abc', parseQuery(''))).toEqual([{ hit: false, brk: false, pieces: ['abc'] }]);
  });
});
