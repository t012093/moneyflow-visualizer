import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { AI_PROFILE_NONE, CHAT_MODE_LABEL } from '../content.ts';
import { dayText } from '../lib/dates.ts';
import { addDays } from '../test/days.ts';
import { fitList, groupPrograms, programsFor } from '../lib/find.ts';
import { matchPrograms } from '../lib/match.ts';
import { briefHeading, briefQuestion } from '../lib/home.ts';
import { applyPreset, PF0, profileSummary } from '../lib/profile.ts';
import { plainSearchArg } from '../lib/search/arg.ts';
import { modelCorpora } from '../lib/search/corpora.ts';
import { resolveBriefing } from '../lib/updates.ts';
import { DATA_FILES, LOAD_TEXT } from '../data/load.ts';
import { AppStore, findModeOf, type Env } from '../state/store.ts';
import { jgrant, makeModel, program, update } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { runViewAction } from './actions.ts';
import { ChatController } from './controller.ts';
import { briefLead, createLocalProvider, LATER_NOTE, LATER_NOTE_MS, LATER_WAIT_MS, localAnswer, quotedTitle, searchWords, topicWords, wholeRuns } from './local.ts';
import { BRIEF_QUESTION, LIFE_QUESTION, screenLabel, suggestions } from './screen.ts';
import type { ChatContext, ChatProvider, ChatReply } from './types.ts';

const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
const updates = [
  update({
    id: 'curated:hosei2',
    date: '2026-11-24',
    type: 'budget',
    theme: 'whole',
    importance: 95,
    title: '第2次補正予算、首相が編成を指示',
    summary: '首相が財務相に第2次補正予算の編成を指示した。',
    ministry: '内閣府・財務省',
    stage: { steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'], index: 0, label: '編成を指示' },
    qa: { what: '追加の支出が上乗せされる見通し。', who: 'まだ分からない。', when: '未公表。' },
    links: [{ name: '首相官邸', url: 'https://www.kantei.go.jp/' }]
  }),
  update({
    id: 'curated:bgata',
    date: '2026-11-20',
    type: 'law',
    theme: 'social',
    importance: 60,
    title: 'B型肝炎の給付金、請求できる期限を延ばす改正法が公布',
    stage: { steps: LAW, index: 4, label: '公布' }
  }),
  update({ id: 'mof:1', date: '2026-11-21', type: 'news', theme: 'social', importance: 40, title: '年金の検討会を開催', summary: '検討会を開いた。' }),
  update({ id: 'mof:2', date: '2026-11-22', type: 'news', theme: 'social', importance: 99, title: '人事異動', noise: true })
];
const briefing = {
  date: '2026-11-24',
  generatedAt: '2026-11-24T09:00:00.000Z',
  method: 'curated' as const,
  items: [{ id: 'curated:hosei2', text: '首相が、第2次補正予算を編成するよう指示した。' }]
};

function setup(hash = 'home') {
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
  const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates }, briefing });
  const store = new AppStore(model, env);
  const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: '2026-11-24' });
  return { store, model, ctx, ask: (q: string) => localAnswer(q, ctx()) };
}

describe('かんたん応答（手元の規則で答える）', () => {
  it('使いみちを聞かれたら、金額・割合・内訳を答えて、流れ図の内訳を開く', () => {
    const { ask } = setup();
    const a = ask('防衛費は何に使われているの？');
    expect(a.text).toContain('防衛関係費は9.0兆円で、国の予算の7.3%にあたります。');
    expect(a.text).toContain('内訳で大きいのは装備品の購入・開発（3.6兆円）と人件・糧食費（2.3兆円）です。');
    // 推移は2017〜2026年度の当初予算（0.1兆円に丸めた値）。最初と最後の値を並べるだけで、差は出さない
    expect(a.text).toContain('当初予算の推移では、平成29年度が5.1兆円、令和8年度が9.0兆円です。');
    expect(a.text).not.toMatch(/年で/);
    // このテストのデータには正確な金額（exact）がないので、前年度からの増減も言わない
    expect(a.text).not.toContain('前年度');
    expect(a.action).toEqual({ label: 'お金の流れ › 防衛 を表示', run: { kind: 'flow', id: 'defense', drill: true } });
    expect(a.figure?.title).toBe('防衛の内訳');
    expect(a.figure?.items.map(i => i.name)).toEqual(['装備品の購入・開発', '人件・糧食費', '維持整備・弾薬・燃料', '施設・基地対策']);
    expect(a.source).toBe('出典：財務省「令和8年度予算及び財政投融資計画の説明」');
  });

  it('設定の扱いを聞かれたら、マイページと同じことを言う（AIが答えるときだけ、サーバーとAIの会社（Anthropic）に要約を送る）', () => {
    // AIのサーバーにつなぐ作り（ビルドのときにサーバーの場所がある）
    vi.stubEnv('VITE_YUKUE_API', 'https://api.example.org');
    try {
      const a = setup().ask('設定はどう扱われるの？');
      expect(a.text).toContain('このブラウザーの中にだけ保存します');
      expect(a.text).toContain('AIに下書きを頼むときは、「設定の要約をAIに送る」をオンにした場合だけ、要約を添えます。');
      expect(a.text).toContain('「設定の要約をAIに送る」をオンにしたときだけ、「AIに聞く」でAIが答えるとき、短い要約を質問に添えて、このサイトのサーバーとAIの会社（Anthropic）に送ります。はじめはオフです。');
      expect(a.text).not.toMatch(/にだけ使います|AIに渡ります/);
      expect(a.action).toEqual({ label: 'マイページを開く', run: { kind: 'view', view: 'me' } });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('AIのサーバーにつながない作りでは、出していない切りかえの名前を言わず、外に出ないことを言う（マイページと同じ文）', () => {
    vi.stubEnv('VITE_YUKUE_API', '');
    try {
      const a = setup().ask('入れた情報は何に使われるの？');
      expect(a.text).toBe(`入れた設定は、このブラウザーの中にだけ保存します。合う制度の判定、そろえる書類の一覧、補助金の地域の絞り込み、ウォッチの待ち受けに使います。${AI_PROFILE_NONE}`);
      expect(a.text).not.toContain('設定の要約をAIに送る');
      expect(a.action).toEqual({ label: 'マイページを開く', run: { kind: 'view', view: 'me' } });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('関連する最近の動きは、重要度の高いものをえらぶ。ふだん外している発表（noise）からは選ばない', () => {
    const a = setup().ask('社会保障の内訳を見せて');
    // 新しいだけの「年金の検討会を開催」（重要度40）より、重要度60の法律を出す
    expect(a.text).toContain('関連する最近の動きは「B型肝炎の給付金、請求できる期限を延ばす改正法が公布」（公布）です。');
    expect(a.text).not.toContain('人事異動');
  });

  it('いちばん大きい支出・財源', () => {
    const { ask } = setup();
    const big = ask('いちばん大きい支出は？');
    expect(big.text).toContain('使いみちでいちばん大きいのは社会保障の39.1兆円で、全体の31.9%です。');
    expect(big.action?.run).toEqual({ kind: 'flow', id: 'social', drill: false });
    expect(big.figure?.items).toHaveLength(8);
    const rev = ask('税収はどこから来ている？');
    // 公表の税収は83.7兆円（837,350億円。yukue/docs/budget-sources.md）。税目の値を足すと四捨五入で83.8になるため、総額から税でない財源を引く
    expect(rev.text).toContain('財源122.3兆円のうち、税収は83.7兆円（68.5%）です。');
    // 財源はすべて並べる（その他収入も）
    expect(rev.text).toContain('その他収入（');
    // 財源をぜんぶ並べた答えは、全体のページを開く（いちばん大きい財源＝国債のページではなく）。1つの項目のページを開くボタンは、その名前を言う
    expect(rev.action).toEqual({ label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } });
    expect(big.action?.label).toBe('お金の流れ › 社会保障 を表示');
    expect(ask('一番多い税は？').action).toEqual({ label: 'お金の流れ › 消費税 を表示', run: { kind: 'flow', id: 'consumption', drill: false } });
    const one = ask('消費税は全体のどれくらい？');
    expect(one.text).toContain('消費税は26.7兆円で、国の予算の財源の21.8%です。');
    expect(one.action?.run).toEqual({ kind: 'flow', id: 'consumption', drill: false });
    expect(ask('国の借金の返済にいくら使っている？').action?.run).toEqual({ kind: 'flow', id: 'debt', drill: true });
    // 別名でも見つかる
    expect(ask('公債の発行はどれくらい？').action?.run).toEqual({ kind: 'flow', id: 'bond', drill: false });
  });

  it('国の借金の総額・残高を聞かれたら、データに無いことを先に言い、下の額が新しく借りる分だと言う。新しく借りる分を聞かれたら言わない', () => {
    const { ask } = setup();
    const lead = '国の借金の総額（国債の残高）は、このサイトのデータにはありません。下の額は、令和8年度の予算で新しく借りる分です。\n国債（借金）は29.6兆円で、';
    for (const q of ['国の借金の総額は？', '国債残高は？', '借金は全部でいくら？', 'これまでの国債の合計は？', '国の借金はいくら？']) {
      expect(ask(q).text.startsWith(lead), q).toBe(true);
      expect(ask(q).action?.run, q).toEqual({ kind: 'flow', id: 'bond', drill: false });
    }
    for (const q of ['国債はいくら？', '国債の発行の総額は？', '今年度の国債の合計は？', '国債費の総額は？', '消費税の総額は？']) expect(ask(q).text, q).not.toContain('残高');
  });

  it('税率がいつ・どう変わるかを聞かれたら、成立した法律の動きで答える。いまの税率・税収を聞かれたら、これまでどおり財源の答え', () => {
    const vat = update({
      id: 'curated:vat', date: '2026-11-22', type: 'tax', theme: 'whole', title: '飲食料品の消費税率を1%に下げる法律が成立',
      stage: { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 4, label: '成立' },
      qa: { what: '税率が下がる。', who: '買い物をする人。', when: '2027年4月1日から2年間です。' }
    });
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [...updates, vat] }, briefing });
    const ask = (q: string, m = model): ChatReply => localAnswer(q, { ...setup().ctx(), model: m });
    for (const q of ['食料品の消費税はいつから1%になる？', '消費税はいつ下がる？', '消費税減税の法律はいつから？', '消費税の引き下げは決まった？']) {
      expect(ask(q).action?.run, q).toEqual({ kind: 'update', id: 'curated:vat' });
      expect(ask(q).text, q).toContain('・いつから：2027年4月1日から2年間です。');
    }
    const rate = ask('消費税は何%？');
    expect(rate.text).toContain('消費税は26.7兆円で、');
    expect(rate.text.split('\n').at(-1)).toBe('関連する動きは「飲食料品の消費税率を1%に下げる法律が成立」（成立）です。2027年4月1日から2年間です。');
    expect(rate.action?.run).toEqual({ kind: 'flow', id: 'consumption', drill: false });
    expect(rate.actions).toEqual([{ label: 'この動きを開く', run: { kind: 'update', id: 'curated:vat' } }]);
    for (const q of ['消費税はいくら？', '消費税が下がると税収はいくら減る？', '所得税はいつ下がる？', '消費税は何に使われる？']) {
      // 使いみちを聞いていれば、お金の流れの画面（使いみちの一覧）へ
      expect(ask(q).action?.run, q).toMatchObject(q.includes('何に使われる') ? { kind: 'view', view: 'flow' } : { kind: 'flow' });
      expect(ask(q).text, q).not.toContain('関連する動き');
    }
    // 成立した法律の動きが無ければ、財源の答え
    expect(setup().ask('消費税はいつ下がる？').action?.run).toEqual({ kind: 'flow', id: 'consumption', drill: false });
  });

  it('いちばん小さい・増えた・減った、を聞かれたら、そのものさしで答える（いちばん大きいものを、かわりに答えない）', () => {
    // 正確な金額（今年度と前年度）の入った予算：防衛だけ減り、内訳は1つだけ減る
    const { ctx, model } = setup();
    const exact = (x: { v: number }, d: number) => ({ oku: x.v * 1e4, okuPrev: x.v * 1e4 - d, src: 'mof-yosetsu', where: '' });
    const budget: BudgetFile = {
      ...model.budget,
      use: model.budget.use.map((u, i) => ({ ...u, exact: exact(u, u.id === 'defense' ? -500 : 100 * (i + 1)) })),
      src: model.budget.src.map((s, i) => ({ ...s, exact: exact(s, 100 * (i + 1)) }))
    };
    const ask = (q: string, b = budget): ChatReply => localAnswer(q, { ...ctx(), model: makeModel({ budget: b, updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates } }) });
    const small = [...budget.use].sort((a, b) => a.v - b.v)[0]!;
    expect(ask('一番小さい支出は？').text).toContain(`使いみちでいちばん小さいのは${small.name}の`);
    expect(ask('一番小さい支出は？').action?.run).toEqual({ kind: 'flow', id: small.id, drill: false });
    const up = budget.use.at(-1)!;
    expect(ask('一番増えた支出は？').text).toContain(`使いみちでいちばん増えたのは${up.name}で、前年度の当初予算から${100 * budget.use.length}億円の増（`);
    const down = ask('いちばん減った予算は？');
    expect(down.text).toMatch(/^使いみちでいちばん減ったのは防衛で、前年度の当初予算から500億円の減（−0\.\d%）です。$/);
    expect(down.action).toEqual({ label: 'お金の流れ › 防衛 を表示', run: { kind: 'flow', id: 'defense', drill: false } });
    // 減ったものが無ければ、そう言う
    const tax = ask('一番減った税は？');
    expect(tax.text).toMatch(/^税の4つは、どれも前年度の当初予算より増えています。増えた額がいちばん小さいのは消費税で、前年度の当初予算から100億円の増/);
    expect(ask('一番増えた財源は？').text).toContain(`財源でいちばん増えたのは${budget.src.at(-1)!.name}で、`);
    // くらべる金額が無いとき・決まりで答えられない聞き方は、大きいものを答えずに、そう言う。画面は動かさない
    for (const a of [ask('いちばん減った予算は？', model.budget), ask('予算が増えたのはなぜ？')]) {
      expect(a.text).toBe('この質問には、決まった規則では答えられません。前年度からの増減は、「お金の流れ」の項目ごとのページで見られます。');
      expect(a.action).toBeUndefined();
      expect(a.actions).toEqual([{ label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } }]);
    }
    // 予算のことではない「一番」は、さがすボタン
    expect(ask('一番多い病気は？').actions?.[0]?.run).toEqual({ kind: 'search', query: '病気' });
    expect(ask('一番近い窓口は？').actions?.[0]?.run).toEqual({ kind: 'search', query: '窓口' });
    expect(ask('出生率が下がったのは？').actions?.[0]?.run.kind).toBe('search');
    expect(ask('一番多い税は？').text).toContain('税でいちばん大きいのは消費税');
  });

  it('内訳の名前の部分（「子育て」「雇用」「義務教育」）で聞かれたら、分野全体ではなく、その内訳で答える。分野のことばでなければ、国のお金を聞いているときだけ', () => {
    const { ctx, model } = setup();
    const items = [
      { id: 's-child', name: '子ども・子育て', v: 3.5 },
      { id: 's-work', name: '雇用・労災', v: 0.05 },
      { id: 's-loan', name: '奨学金（貸与）', v: 0.1 }
    ];
    const budget = { ...model.budget, use: model.budget.use.map(u => (u.id === 'social' ? { ...u, drill: { ...u.drill!, items: [...u.drill!.items.filter(i => !/子|雇用|奨学/.test(i.name)), ...items.map(i => ({ ...u.drill!.items[0]!, ...i }))] } } : u)) };
    const m = makeModel({ budget, updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates } });
    const ask = (q: string): ChatReply => localAnswer(q, { ...ctx(), model: m });
    for (const q of ['子育てにいくら使っている？', '子どもの予算は？', '子育て予算は？']) {
      expect(ask(q).text, q).toMatch(/^子ども・子育ては3\.5兆円で、社会保障関係費の中の9\.0%にあたります。/);
      expect(ask(q).action, q).toEqual({ label: 'お金の流れ › 社会保障 › 子ども・子育て を表示', run: { kind: 'flow', id: 's-child', drill: false } });
    }
    expect(ask('雇用にいくら使っている？').action?.run).toEqual({ kind: 'flow', id: 's-work', drill: false });
    // 国のお金を聞いていないときと、語の一部は、内訳で答えない
    for (const q of ['奨学金は？', '雇用は？', '雇用保険にいくら使っている？']) expect(ask(q).action?.run.kind, q).not.toBe('flow');
  });

  it('2つの名前をならべて・くらべて聞かれたら、両方の額と差を言い、画面は動かさずにボタンを2つ。3つめからは、1つずつ聞けると言う', () => {
    const { ctx, model } = setup();
    const exact = (x: { v: number }, d: number) => ({ oku: x.v * 1e4 + 7, okuPrev: x.v * 1e4 + 7 - d, src: 'mof-yosetsu', where: '' });
    const budget: BudgetFile = { ...model.budget, use: model.budget.use.map(u => ({ ...u, exact: exact(u, u.id === 'defense' ? 300 : 200) })) };
    const m = makeModel({ budget, updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates } });
    const ask = (q: string): ChatReply => localAnswer(q, { ...ctx(), model: m });
    const [d, e] = ['defense', 'edu'].map(id => budget.use.find(u => u.id === id)!);
    for (const q of ['防衛費と教育費はどちらが多い？', '防衛と教育の差は？', '防衛費より教育費のほうが多い？']) {
      const a = ask(q);
      const lines = a.text.split('\n');
      expect(lines, q).toHaveLength(4);
      expect(lines[0], q).toBe('令和8年度の当初予算の額です。');
      expect(lines[1], q).toMatch(/^・防衛：9\.0兆円（国の予算の7\.3%）$/);
      expect(lines[2], q).toMatch(/^・教育・科学：[\d.]+兆円（国の予算の[\d.]+%）$/);
      expect(lines[3], q).toBe(`防衛のほうが、教育・科学より${Math.floor(d!.v - e!.v)}兆${(Math.round((d!.v - e!.v) * 1e4) % 1e4).toLocaleString('ja-JP')}億円多いです。`);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'flow', id: 'defense', drill: false }, { kind: 'flow', id: 'edu', drill: false }]);
    }
    // くらべていなければ、差は言わない
    expect(ask('防衛費は？教育費は？').text.split('\n')).toHaveLength(3);
    expect(ask('防衛と教育はどちらが増えた？').text).toMatch(/・防衛：9\.0兆円。前年度の当初予算から300億円の増（\+0\.3%）\n[^\n]+\n増えた額は、防衛のほうが大きいです。$/);
    expect(ask('消費税と所得税はどちらが多い？').text).toMatch(/・消費税：26\.7兆円（財源の21\.8%）[^]*消費税のほうが、所得税より多いです。$/);
    expect(ask('防衛、教育、公共事業はどれが多い？').text).toMatch(/\n「公共事業」の額は、1つずつ聞くと答えます。$/);
    // 名前どうしがならんでいないとき・意味を聞いているときは、はじめの名前の答え
    for (const q of ['消費税は社会保障に使われる？', '社会保障の中の防衛は？', '国債と国債費のちがいは？']) {
      expect(ask(q).action?.run, q).toMatchObject(q.includes('に使われる') ? { kind: 'view', view: 'flow' } : { kind: 'flow' });
      expect(ask(q).text, q).not.toContain('当初予算の額です。');
    }
  });

  it('まとめの答えの出典：ちがう動きのリンクが同じ名前なら、何件目のものかを添える', () => {
    const { store } = setup();
    const item = (n: number) => update({ id: `mhlw:${n}`, date: '2026-11-24', importance: 90, title: `発表${n}`, links: [{ name: '厚生労働省', url: `https://example.go.jp/${n}` }] });
    const other = update({ id: 'mof:1', date: '2026-11-24', importance: 90, title: '発表3', links: [{ name: '財務省', url: 'https://example.go.jp/mof' }] });
    const model = makeModel({ briefing: null, updates: { generatedAt: '', items: [item(1), item(2), other] } });
    const tops = resolveBriefing(null, model.updates).map(t => t.update);
    expect(tops).toHaveLength(3);
    const a = localAnswer('きょうの動きをまとめて教えて', { model, state: store.getState(), screen: '', today: '2026-11-24' });
    // 1つしかない名前（財務省）は、そのまま
    expect(a.sources).toEqual(tops.map((u, i) => ({ name: u === other ? '財務省' : `厚生労働省（${i + 1}件目）`, url: u.links[0]?.url })));
  });

  it('きょうの動き：briefing.json のまとめを使い、いつ集めたかをデータの日付で言う', () => {
    const a = setup().ask('きょうの動きをまとめて教えて');
    expect(a.text).toBe('きょう11月24日（火）に集めた中で、とくに大きな動きは次の1件です。\n・首相が、第2次補正予算を編成するよう指示した。（編成を指示）');
    expect(a.action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
    expect(a.source).toBe('出典：首相官邸');
  });

  it('きょうの動き：まとめがきょうのものでなければ、その日付と何日前かを言い、「けさ」「きょう集めた」とは言わない', () => {
    const { model, store } = setup();
    const later = (today: string) => localAnswer('きょうの動きをまとめて教えて', { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
    const old = later('2026-12-03');
    expect(old.text).toBe('11月24日（火）に集めた中で、とくに大きな動きは次の1件です。9日前のまとめで、きょうの分ではありません。\n・首相が、第2次補正予算を編成するよう指示した。（編成を指示）');
    expect(old.text).not.toMatch(/けさ|今朝|きょう集め|きょう（/);
    expect(later('2026-11-25').text).toMatch(/^11月24日（火）に集めた中で、とくに大きな動きは次の1件です。1日前のまとめで、きょうの分ではありません。/);
    // 年がちがえば年も書く
    expect(later('2027-01-05').text).toMatch(/^2026年11月24日（火）に集めた中で、/);
  });

  it('質問の例のまとめの聞き方（「きょうの」と言わない）も、まとめで答える', () => {
    const a = setup().ask(BRIEF_QUESTION);
    expect(BRIEF_QUESTION).not.toMatch(/きょう|今日|けさ|今朝/);
    expect(a.text).toMatch(/^きょう11月24日（火）に集めた中で、とくに大きな動きは次の1件です。/);
    expect(a.action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
  });

  it('まとめより後に、法律・法案や予算のおもな動きが入っていれば、その大きなもの（大事な順に5件まで。新しい順に並べる）を答える。日付を言って聞けば、その日のまとめ', () => {
    const { store } = setup();
    const hand = (n: number, date: string, importance: number, over = {}) =>
      update({ id: `curated:${n}`, sourceId: 'curated', enriched: 'curated', date, importance, title: `動き${n}`, type: 'law', links: [{ name: `公式${n}`, url: `https://example.go.jp/${n}` }, { name: '別の表', url: `https://example.go.jp/${n}/b` }], ...over });
    const big = [hand(1, '2026-12-25', 94), hand(2, '2026-12-18', 72), hand(3, '2026-12-23', 78), hand(4, '2026-12-23', 62), hand(5, '2026-12-23', 50), hand(6, '2026-12-24', 90, { deadline: '2027-01-10' })];
    const model = (items = big) => makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [...updates, ...items] }, briefing });
    const on = (m: ReturnType<typeof model>, q: string, today: string) => localAnswer(q, { model: m, state: store.getState(), screen: '', today });
    const rows = '\n・12月25日（金） 動き1（法律）\n・12月23日（水） 動き3（法律）\n・12月23日（水） 動き4（法律）\n・12月18日（金） 動き2（法律）';
    for (const q of [BRIEF_QUESTION, 'きょうの動きをまとめて教えて']) {
      const a = on(model(), q, '2026-12-31');
      expect(a.text, q).toMatch(/^載せている情報は、11月24日（火）までのものです（37日前）。.+（12月25日（金）まで）。\n/);
      expect(a.text.endsWith(`\nそのあとの分のうち、とくに大きなものは次の4件です。${rows}`), `${q}\n${a.text}`).toBe(true);
      expect(a.action?.run, q).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
      expect(a.sources?.map(s => s.name), q).toEqual(['公式1', '公式3', '公式4', '公式2']);
    }
    // 集めてから日が浅ければ、いつまでの動きかだけを言う
    expect(on(model(big.map(u => ({ ...u, date: '2026-11-27' }))), BRIEF_QUESTION, '2026-11-28').text).toMatch(/^11月27日（金）までの動きのうち、とくに大きなものは次の4件です。\n・11月27日（金） 動き1（法律）/);
    expect(on(model(), '11月24日（火）の動きをまとめて教えて', '2026-12-31').text).toMatch(/^11月24日（火）に集めた中で、とくに大きな動きは次の1件です。37日前のまとめで/);
    // 大きなものが無ければ、まとめで
    expect(on(model([hand(5, '2026-12-23', 50)]), BRIEF_QUESTION, '2026-12-31').text).toMatch(/^11月24日（火）に集めた中で/);
  });

  it('ホームの「新しい動きについてAIに聞く」の質問（briefQuestion：見出しと同じ日の言い方）は、どの形でも日付つきのまとめで答える', () => {
    const { model, store } = setup();
    const askOn = (m: typeof model, q: string, today: string) => localAnswer(q, { model: m, state: store.getState(), screen: screenLabel(m, store.getState()), today });
    const item = '\n・首相が、第2次補正予算を編成するよう指示した。（編成を指示）';
    const cases: [today: string, heading: string, lead: string][] = [
      ['2026-11-24', 'きょうの動き', 'きょう11月24日（火）に集めた中で、とくに大きな動きは次の1件です。'],
      ['2026-11-25', 'きのうの動き', '11月24日（火）に集めた中で、とくに大きな動きは次の1件です。1日前のまとめで、きょうの分ではありません。'],
      ['2026-12-03', '11月24日（火）の動き', '11月24日（火）に集めた中で、とくに大きな動きは次の1件です。9日前のまとめで、きょうの分ではありません。']
    ];
    for (const [today, heading, lead] of cases) {
      // 質問は、ホームと同じ作り方（見出し → 質問）で作る
      expect(briefHeading(briefing.date, today)).toBe(heading);
      const q = briefQuestion(heading);
      const a = askOn(model, q, today);
      expect(a.text, q).toBe(lead + item);
      expect(a.action?.run, q).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
      expect(a.source, q).toBe('出典：首相官邸');
    }
    // まとめの日付が分からないとき（見出しは「最新の動き」）も、まとめで答える
    const undated = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates }, briefing: { ...briefing, date: '', generatedAt: '' } });
    const q0 = briefQuestion(briefHeading('', '2026-12-03'));
    expect(q0).toBe('最新の動きをまとめて教えて');
    expect(askOn(undated, q0, '2026-12-03').text).toBe('いちばん新しいまとめでは、とくに大きな動きは次の1件です。' + item);
    // どの月・日の見出しも（「1月1日の動き」〜「12月31日の動き」）、実際の予算の名前（内訳・財源・別名）と取りちがえない。
    // 答えの日付は、きょうと年がちがえば年も書く（12月29日のまとめを、年が明けて聞いたとき）
    const real = JSON.parse(readFileSync(fileURLToPath(new URL('../../../data/budget/fy2026.json', import.meta.url)), 'utf8')) as BudgetFile;
    const m = makeModel({ budget: real, updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates }, briefing });
    const asked: string[] = [];
    for (let day = '2026-01-01'; day <= '2026-12-31'; day = addDays(day, 1)) {
      const today = addDays(day, 3);
      const q = briefQuestion(briefHeading(day, today));
      // 見出しの日は、ほかの画面と同じ形（「12月29日（火）」。年がちがえば「2026年12月29日（火）」：lib/dates.ts の dayText）
      expect(q).toBe(`${dayText(day, today)}の動きをまとめて教えて`);
      const a = askOn({ ...m, data: { ...m.data, briefing: { ...briefing, date: day } } }, q, today);
      expect(a.text.startsWith(`${dayText(day, today)}に集めた中で、とくに大きな動きは次の1件です。3日前のまとめで、きょうの分ではありません。\n・`), `${q}\n${a.text}`).toBe(true);
      expect(a.action?.run, q).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
      asked.push(q);
    }
    expect(asked.length).toBe(365);
  });

  it('きょうの動き：まとめのファイルがまだ届いていない・読めなかったときは、そう言ってから、集めた動きから選んだと言う（まとめとしては言わない）', () => {
    for (const late of ['waiting', 'failed'] as const) {
      const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
      const model = makeModel({
        updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates },
        briefing: null,
        waiting: late === 'waiting' ? [DATA_FILES.briefing] : [],
        missing: late === 'failed' ? [{ path: DATA_FILES.briefing, kind: 'failed', reason: LOAD_TEXT.slow }] : []
      });
      const store = new AppStore(model, env);
      const a = localAnswer('きょうの動きをまとめて教えて', { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: '2026-11-24' });
      const [first, second] = a.text.split('\n');
      expect(first, late).toBe(late === 'waiting' ? '新しい動きは、まだ読み込んでいるところです（読み込めたら、もう一度聞いてください）。' : '新しい動きを読み込めませんでした（下のボタンで、もう一度読み込めます）。');
      expect(second, late).toMatch(/^11月24日（火）までの1週間に発表された動きのうち、とくに大きなものは次の\d件です。$/);
      expect(a.text, late).not.toMatch(/集めた中で/);
      // 届いたときに動くのは、ふだんと同じ「政策の動きを表示」。読めなかったときは、その下に、まとめだけを読み直すボタン
      expect(a.action?.run, late).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
      expect(a.actions, late).toEqual(late === 'failed' ? [{ label: '新しい動きをもう一度読み込む', run: { kind: 'retry', file: 'briefing' } }] : undefined);
    }
    // ファイルは読めて、まとめがまだ無い（briefing が null）ときは、ふだんどおり何も言わない
    const none = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates }, briefing: null });
    const st = new AppStore(none, { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') });
    expect(localAnswer('きょうの動きをまとめて教えて', { model: none, state: st.getState(), screen: '', today: '2026-11-24' }).text).toMatch(/^11月24日（火）までの1週間に/);
  });

  it('まとめのはじめの文（briefLead）：まとめの日付・日付がないとき・まとめが使えず直近1週間から選んだとき', () => {
    const tops = [{ update: { id: 'curated:hosei2', date: '2026-11-24' } }];
    // 日付の欄がなければ、作った時刻の日本時間の日（2026-11-24T22:39Z は 11月25日）
    expect(briefLead({ ...briefing, date: '', generatedAt: '2026-11-24T22:39:28Z' }, tops, '2026-11-25')).toBe('きょう11月25日（水）に集めた中で、とくに大きな動きは次の1件です。');
    // どちらも読めなければ、日付を言わない
    expect(briefLead({ ...briefing, date: '', generatedAt: '' }, tops, '2026-11-25')).toBe('いちばん新しいまとめでは、とくに大きな動きは次の1件です。');
    // まとめの項目が一覧になく、直近1週間の動きから選んだとき：いちばん新しい動きの日付まで
    const fallback = [{ update: { id: 'a', date: '2026-11-20' } }, { update: { id: 'b', date: '2026-11-22' } }];
    expect(briefLead(briefing, fallback, '2026-12-03')).toBe('11月22日（日）までの1週間に発表された動きのうち、とくに大きなものは次の2件です。');
    expect(briefLead(null, fallback, '2026-12-03')).toBe('11月22日（日）までの1週間に発表された動きのうち、とくに大きなものは次の2件です。');
  });

  it('最近の動き：分野や「成立した法律」で絞る。段階のない発表は、種類だけ添える', () => {
    const { ask } = setup();
    const laws = ask('最近、成立した法律は？');
    expect(laws.text).toBe('最近、成立・公布された法律です。\n・11月20日（金） B型肝炎の給付金、請求できる期限を延ばす改正法が公布（法律・公布）');
    expect(laws.action?.run).toEqual({ kind: 'updates', type: 'law', theme: 'all' });
    // 成立した税の法律（type が tax）も、法律として並べる。そのときは、並べたものがすべて入る一覧を開く
    const vat = update({ id: 'curated:vat', date: '2026-11-22', type: 'tax', theme: 'whole', title: '飲食料品の消費税率を1%に下げる法律が成立', stage: { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 4, label: '成立' } });
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [...updates, vat] }, briefing });
    const both = localAnswer('最近、成立した法律は？', { ...setup().ctx(), model });
    expect(both.text.split('\n').slice(1)).toEqual(['・11月22日（日） 飲食料品の消費税率を1%に下げる法律が成立（税・成立）', '・11月20日（金） B型肝炎の給付金、請求できる期限を延ばす改正法が公布（法律・公布）']);
    expect(both.action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
    const social = ask('社会保障に関係する最近の動きは？');
    expect(social.text).toBe(
      '社会保障に関係する動きです。\n・11月21日（土） 年金の検討会を開催（発表）\n・11月20日（金） B型肝炎の給付金、請求できる期限を延ばす改正法が公布（法律・公布）'
    );
    expect(social.action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'social' });
    expect(ask('防衛に関係する最近の動きは？').text).toBe('その条件に合う動きは、このサイトのデータにはありません。');
  });

  it('「題」で聞かれたら、その動きを説明して開く。要点（qa）や段階がなければ、要約だけ', () => {
    const { ask } = setup();
    const full = ask('「第2次補正予算、首相が編成を指示」をわかりやすく説明して');
    expect(full.text).toBe(
      '首相が財務相に第2次補正予算の編成を指示した。\n・何が変わる：追加の支出が上乗せされる見通し。\n・だれに関係：まだ分からない。\n・いつから：未公表。\nいまの段階は「編成を指示」です。'
    );
    expect(full.action).toEqual({ label: 'この動きを開く', run: { kind: 'update', id: 'curated:hosei2' } });
    expect(full.source).toBe('出典：首相官邸');
    const bare = ask('「年金の検討会を開催」をわかりやすく説明して');
    expect(bare.text).toBe('検討会を開いた。');
    expect(bare.source).toBeUndefined();
  });

  it('「」の入った題：対になる閉じかっこまでを題として読む（閣議の案件には、題が「」で始まるものがある）', () => {
    expect(quotedTitle('「「日本国とアメリカ合衆国との間の協定」第2条に基づく施設の追加提供について」をわかりやすく説明して')).toBe('「日本国とアメリカ合衆国との間の協定」第2条に基づく施設の追加提供について');
    expect(quotedTitle('「「政府業務継続計画（首都直下地震対策）」の変更について」とは？')).toBe('「政府業務継続計画（首都直下地震対策）」の変更について');
    expect(quotedTitle('「児童手当」と「児童扶養手当」のちがいは？')).toBe('児童手当');
    // 対になる閉じかっこが無ければ、はじめの」まで。中が空なら、題として読まない
    expect(quotedTitle('「「協定」第2条について をわかりやすく')).toBe('「協定');
    expect(quotedTitle('「」を説明して')).toBeUndefined();
    expect(quotedTitle('かっこの無い質問')).toBeUndefined();
    const titles = ['「日本国とアメリカ合衆国との間の協定」第2条に基づく施設の追加提供について', '「政府業務継続計画（首都直下地震対策）」の変更について'];
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-05T03:00:00Z') };
    const items = titles.map((title, i) => update({ id: `kakugi:${i}`, date: '2026-12-04', type: 'system', theme: 'whole', title, summary: `12月4日の閣議で決定。（${i}）`, stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '閣議決定' } }));
    const model = makeModel({ updates: { generatedAt: '2026-12-04T09:00:00.000Z', items } });
    const store = new AppStore(model, env);
    for (const [i, title] of titles.entries()) {
      const a = localAnswer(`「${title}」をわかりやすく説明して`, { model, state: store.getState(), screen: '', today: '2026-12-05' });
      expect(a.text).toBe(`12月4日の閣議で決定。（${i}）\nいまの段階は「閣議決定」です。`);
      expect(a.action).toEqual({ label: 'この動きを開く', run: { kind: 'update', id: `kakugi:${i}` } });
    }
  });

  it('段階のない制度の発表（題と説明に段階を言うことばが無いもの。収集の規則は段階を付けない）：種類だけ添え、「いまの段階は」と言わない', () => {
    const items = [
      update({ id: 'mof:kokko', date: '2026-11-23', type: 'system', theme: 'whole', importance: 45, title: '国庫の状況報告書（財務省調査）', ministry: '財務省' }),
      update({ id: 'kakugi:toshi', date: '2026-11-23', type: 'system', theme: 'other', importance: 63, title: '都市再生基本方針の一部変更について', summary: '11月23日の閣議で決定。', stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '閣議決定' } })
    ];
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items } });
    const store = new AppStore(model, env);
    const ask = (q: string) => localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: '2026-11-24' });
    expect(ask('最近の動きは？').text).toBe('最近の動きです。\n・11月23日（月） 都市再生基本方針の一部変更について（制度・閣議決定）\n・11月23日（月） 国庫の状況報告書（財務省調査）（制度）');
    // 題しか載せていない発表は、そう言う（題をくり返すだけの答えにしない）
    expect(ask('「国庫の状況報告書（財務省調査）」をわかりやすく説明して').text).toBe(
      '国庫の状況報告書（財務省調査）\n11月23日（月）の発表です。このサイトに載せているのは題だけなので、くわしいことは公式ページで確かめてください。'
    );
    expect(ask('「都市再生基本方針の一部変更について」をわかりやすく説明して').text).toBe('11月23日の閣議で決定。\nいまの段階は「閣議決定」です。');
  });

  it('制度：立場で絞る（設定がまだなら「制度をさがす」で立場を押した一覧と同じ数・同じ並び）。「題」で聞かれたら、その制度を答える', () => {
    const { ask, model } = setup();
    const family = ask('子育て世帯が使える制度は？');
    expect(family.text.split('\n').slice(0, 4)).toEqual(['子育て世帯が対象の制度は3件です（通年 3件）。', '・児童手当：通年', '・高等学校等就学支援金：通年', '・高額療養費制度：通年']);
    // 並びは、立場を押した「すべての制度」の一覧（対象に子育て世帯がある制度を、締切の近い順に。views/FindView.tsx と同じ lib/find.ts の programsFor）
    expect(family.text.split('\n').slice(1, 4).map(l => l.slice(1, l.indexOf('：')))).toEqual(programsFor(model.programs, 'family', '2026-11-24').map(p => p.name));
    expect(family.text).toContain('立場だけで見ています。');
    expect(family.action?.run).toEqual({ kind: 'programs', aud: 'family' });
    expect(ask('中小企業が申請できる補助金は？').action?.run).toEqual({ kind: 'programs', aud: 'biz' });
    expect(ask('NPOが使える助成は？').action?.run).toEqual({ kind: 'programs', aud: 'npo' });
    const one = ask('「児童手当」の対象になる条件を教えて');
    expect(one.text).toContain('児童手当は、');
    expect(one.action).toEqual({ label: 'この制度を開く', run: { kind: 'program', id: 'jidou' } });
    const apply = ask('「児童手当」の申請で気をつけることは？');
    expect(apply.text).toContain('児童手当の提出先は、市区町村です。');
    expect(apply.action).toEqual({ label: '申請の準備を開く', run: { kind: 'apply', id: 'jidou' } });
  });

  it('制度の答え：だれが対象の何か・金額・担当・状態を1行ずつ。条件を聞かれたら、開いた中と同じ条件の行も。読んでいる制度や申請の準備の画面からは、動かさない', () => {
    const p = program({
      id: 'hojo', name: 'テスト用の補助金', kind: '補助金', aud: ['biz'], who: '設備を入れる会社（NPO法人なども対象）', amt: '上限50万円', amtNote: '補助率は2分の1', by: '中小企業庁',
      criteria: ['中小企業であること', '計画を作ること'], confirm: ['計画を出せるか', 'NPO法人なら、収益事業をしているか']
    });
    const two = [program({ id: 'a1', name: '持続化補助金（一般型）', criteria: ['A'] }), program({ id: 'a2', name: '持続化補助金（創業型）', criteria: ['B'] })];
    const model = makeModel({ programs: [p, ...two] });
    let hash = 'home';
    const store = new AppStore(model, { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') });
    const ask = (q: string): ChatReply => localAnswer(q, { model, state: store.getState(), screen: '', today: '2026-12-03' });
    const head = `テスト用の補助金は、設備を入れる会社が対象の補助金です（NPO法人なども対象）。\n・金額：上限50万円。補助率は2分の1。\n・担当：中小企業庁\n・いまの状態：${p.statusText}。\n`;
    const conds = '公式ページに書かれている条件：\n・中小企業であること\n・計画を作ること\n自分で確かめること：\n・計画を出せるか\n';
    const note = '金額と条件は、公式ページで確かめた日の内容です。申請の前に、公式ページで最新の条件を確かめてください。';
    const open = { label: 'この制度を開く', run: { kind: 'program', id: 'hojo' } };
    expect(ask('テスト用の補助金について教えて').text).toBe(head + note);
    // 条件・対象（行の「条件をAIに確認」の聞き方も）
    for (const q of ['「テスト用の補助金」の対象になる条件を教えて', 'テスト用の補助金の条件は？', '「テスト用の補助金」の申請の条件は？']) {
      expect(ask(q).text, q).toBe(`${head}${conds}・NPO法人なら、収益事業をしているか\n${note}`);
      expect(ask(q).action, q).toEqual(open);
    }
    // 設定があれば、その人に出すものだけ（制度を開いた中と同じ）
    store.setProfileField('kind', 'biz');
    expect(ask('テスト用の補助金の条件は？').text).toBe(head + conds + note);
    // その制度を開いているとき・申請の準備の画面にいるときは、ボタンだけ（画面は動かさない）
    runViewAction(store, { kind: 'program', id: 'hojo' });
    expect(hash).toBe('find/hojo');
    expect(ask('テスト用の補助金の条件は？')).toMatchObject({ actions: [open] });
    expect(ask('テスト用の補助金の条件は？').action).toBeUndefined();
    store.go('apply', { applyId: 'hojo', arg: 'hojo' });
    expect(ask('テスト用の補助金の条件は？').action).toBeUndefined();
    // 締切を過ぎたら、締切の日までに出せるかは、もう聞かない（制度を開いた中と同じ）
    const dated = makeModel({ programs: [{ ...p, status: 'open', deadline: '2026-12-10', confirm: ['計画を出せるか', '2026年12月10日17時までに電子申請できるか'] }] });
    const said = (today: string): string => localAnswer('テスト用の補助金の条件は？', { model: dated, state: store.getState(), screen: '', today }).text;
    expect(said('2026-12-10')).toContain('・計画を出せるか\n・2026年12月10日17時までに電子申請できるか\n');
    expect(said('2026-12-11')).toContain('自分で確かめること：\n・計画を出せるか\n金額と条件は');
    // いくつかの制度に当たって条件を聞かれたら、それぞれの制度を開くボタン（行の中身は sides.test.ts）
    const both = ask('持続化補助金の条件は？');
    expect(both.text).toContain('くわしい条件は、下のボタンで開く制度の中で見られます。');
    expect(both.action).toBeUndefined();
    expect(both.actions).toEqual(two.map(x => ({ label: `「${x.name}」を開く`, run: { kind: 'program', id: x.id } })));
  });

  it('制度の答え：締切や、先に済ませる手順の期限を過ぎたら「受付中」と言わない（「制度をさがす」の行と同じことば）', () => {
    const hojo = program({
      id: 'hojo',
      name: 'テスト用の補助金',
      kind: '補助金',
      aud: ['biz'],
      amt: '上限50万円',
      by: '中小企業庁',
      status: 'open',
      statusText: '受付中 ・ 2026年12月15日 17時まで',
      deadline: '2026-12-15',
      cutoffs: [{ date: '2026-12-04', what: '書類の発行依頼' }],
      apply: { where: '電子申請', whereNote: '', url: 'https://example.go.jp/', needs: [{ id: 'plan', name: '計画書', note: '' }], draft: null }
    });
    const model = makeModel({ programs: [hojo] });
    const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(model, env);
    const ask = (q: string, today: string) => localAnswer(q, { model, state: store.getState(), screen: '', today });
    // 期限の前：データの文のまま。データの文が手順の期限を言っていないので、何がいつまでかを足す（制度の行と同じことば）
    // 一覧の行：画面と同じ状態のことばと、ウォッチの締切の札と同じ言い方の期限（手順の期限がまだなら、それを先に）
    expect(ask('中小企業が申請できる補助金は？', '2026-12-03').text).toContain('・テスト用の補助金：上限50万円、受付中。書類の発行依頼は12月4日（金）まで（あと1日）。申請の締切は12月15日（火）17時です\n');
    expect(ask('中小企業が申請できる補助金は？', '2026-12-04').text).toContain('・テスト用の補助金：上限50万円、受付中。書類の発行依頼は、きょう12月4日（金）まで。申請の締切は12月15日（火）17時です\n');
    expect(ask('「テスト用の補助金」について教えて', '2026-12-03').text).toContain('・担当：中小企業庁\n・いまの状態：受付中 ・ 2026年12月15日 17時まで。書類の発行依頼は12月4日（金）まで（あと1日）です。\n');
    expect(ask('「テスト用の補助金」について教えて', '2026-12-04').text).toContain('・担当：中小企業庁\n・いまの状態：受付中 ・ 2026年12月15日 17時まで。書類の発行依頼は、きょう12月4日（金）までです。\n');
    expect(ask('「テスト用の補助金」の申請で気をつけることは？', '2026-12-04').text).toMatch(/^書類の発行依頼は、きょう12月4日（金）までです。\nテスト用の補助金の提出先は、電子申請です。/);
    // 手順の期限を過ぎた：済ませた人だけ
    const cut = ask('中小企業が申請できる補助金は？', '2026-12-05').text;
    expect(cut).toContain('・テスト用の補助金：上限50万円、依頼済みの人だけ');
    expect(cut).not.toContain('受付中');
    const one = ask('「テスト用の補助金」について教えて', '2026-12-05').text;
    expect(one).toContain('・担当：中小企業庁\n・いまの状態：書類の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時まで申請できます。');
    expect(one).not.toContain('受付中');
    expect(ask('「テスト用の補助金」の申請で気をつけることは？', '2026-12-05').text).toMatch(/^書類の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時まで申請できます。\nテスト用の補助金の提出先は、電子申請です。/);
    // 締切を過ぎた
    const past = ask('中小企業が申請できる補助金は？', '2026-12-16').text;
    expect(past).toContain('・テスト用の補助金：上限50万円、締切を過ぎました');
    expect(past).not.toContain('受付中');
    expect(ask('「テスト用の補助金」について教えて', '2026-12-16').text).toContain('・担当：中小企業庁\n・いまの状態：締切の12月15日（火）17時を過ぎました。次の受付は、公式ページで確かめてください。');
    expect(ask('「テスト用の補助金」の申請で気をつけることは？', '2026-12-16').text).toBe('締切の12月15日（火）17時を過ぎました。次の受付は、公式ページで確かめてください。\n前の回の提出先は、電子申請でした。次の回では変わることがあります。');
  });

  it('申請で気をつけることの答え：受付が終わった回には「申請の準備を開く」を出さない（制度の行のボタンと同じ。終わった回の申請の準備をすすめない）。かわりに公式ページ', () => {
    const base = program({
      id: 'hojo',
      name: 'テスト用の補助金',
      kind: '補助金',
      aud: ['biz'],
      status: 'open',
      statusText: '受付中 ・ 2026年12月15日 17時まで',
      deadline: '2026-12-15',
      cutoffs: [{ date: '2026-12-04', what: '書類の発行依頼' }],
      link: { name: '公募のページ', url: 'https://example.go.jp/hojo/' },
      apply: { where: '電子申請', whereNote: '', url: 'https://example.go.jp/apply/', needs: [{ id: 'plan', name: '計画書', note: '' }], draft: null }
    });
    const ended = { ...base, status: 'closed' as const, statusText: '第1回の受付は2026年12月15日 17時に終わりました（次の回は未発表）', deadline: undefined, cutoffs: undefined };
    const ask = (p: typeof base, today: string) => {
      const model = makeModel({ programs: [p] });
      const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date(`${today}T03:00:00Z`) };
      return localAnswer('「テスト用の補助金」の申請で気をつけることは？', { model, state: new AppStore(model, env).getState(), screen: '', today });
    };
    // 受付中・先の手順の期限を過ぎた（依頼済みの人は申請できる。画面のボタンも「申請の準備をする（依頼済みの人）」）：申請の準備を開く
    for (const today of ['2026-12-03', '2026-12-05', '2026-12-15']) expect(ask(base, today).action, today).toEqual({ label: '申請の準備を開く', run: { kind: 'apply', id: 'hojo' } });
    // 締切を過ぎた・データの状態が「受付終了」：申請の準備を開かず、その制度と、次の回を確かめる公式ページ
    const cases: [typeof base, string][] = [
      [base, '2026-12-16'],
      [ended, '2026-12-17']
    ];
    for (const [p, today] of cases) {
      const a = ask(p, today);
      expect(a.text, today).toMatch(/^(締切の12月15日（火）17時を過ぎました。|第1回の受付は2026年12月15日 17時に終わりました)/);
      expect(a.action, today).toEqual({ label: 'この制度を開く', run: { kind: 'program', id: 'hojo' } });
      expect(a.actions, today).toBeUndefined();
      expect(a.sources, today).toEqual([{ name: 'テスト用の補助金', url: 'https://example.go.jp/hojo/' }]);
    }
  });

  it('制度の答え：受付の文が手順の期限の日をすでに言っていれば（持続化補助金）、日付をくり返さない。期限を過ぎたら、ほかの制度と同じ', () => {
    // 持続化補助金（一般型 通常枠）と同じ受付の文と期限
    const jizoku = program({
      id: 'jizoku-tsujo',
      name: '小規模事業者持続化補助金（一般型 通常枠）第20回',
      kind: '補助金',
      aud: ['biz'],
      amt: '上限 50万円',
      by: '中小企業庁',
      status: 'open',
      statusText: '受付中 ・ 2026年12月15日 17時まで（商工会・商工会議所の書類の依頼は2026年12月4日まで）',
      deadline: '2026-12-15',
      cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }],
      apply: { where: '電子申請（Jグランツ）', whereNote: '', url: 'https://www.jgrants-portal.go.jp/', needs: [{ id: 'f4', name: '事業支援計画書（様式4）', note: '' }], draft: null }
    });
    const model = makeModel({ programs: [jizoku] });
    const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(model, env);
    const ask = (q: string, today: string) => localAnswer(q, { model, state: store.getState(), screen: '', today }).text;
    const days = (t: string) => t.match(/12月4日/g)?.length ?? 0;
    for (const today of ['2026-12-03', '2026-12-04']) {
      const list = ask('中小企業が申請できる補助金は？', today);
      expect(list).toContain(
        `・小規模事業者持続化補助金（一般型 通常枠）第20回：上限 50万円、受付中。事業支援計画書（様式4）の発行依頼は${today === '2026-12-03' ? '12月4日（金）まで（あと1日）' : '、きょう12月4日（金）まで'}。申請の締切は12月15日（火）17時です\n`
      );
      expect(days(list)).toBe(1);
      const one = ask('「小規模事業者持続化補助金（一般型 通常枠）第20回」について教えて', today);
      expect(one).toContain(`・いまの状態：${jizoku.statusText}。\n`);
      expect(days(one)).toBe(1);
    }
    // 申請の答えは受付の文を出さないので、手順の期限を先に言う
    expect(ask('「小規模事業者持続化補助金（一般型 通常枠）第20回」の申請で気をつけることは？', '2026-12-03')).toMatch(
      /^事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）です。\n小規模事業者持続化補助金（一般型 通常枠）第20回の提出先は、/
    );
    // 期限を過ぎたら、制度の行と同じことば（あと何日、は言わない）
    const cut = ask('中小企業が申請できる補助金は？', '2026-12-05');
    expect(cut).toContain('・小規模事業者持続化補助金（一般型 通常枠）第20回：上限 50万円、依頼済みの人だけ\n');
    expect(cut).not.toContain('あと');
  });

  it('申請の答え：提出先の案内が手順の期限の日をすでに言っていれば（持続化補助金の第20回の受付中のデータ）、日付を先にくり返さない', () => {
    // yukue/data/programs/curated.json の jizoku-tsujo が第20回の受付中だったとき（2026年12月3日に確かめた）と同じ受付の文・期限・提出先の案内
    const jizoku = program({
      id: 'jizoku-tsujo',
      name: '小規模事業者持続化補助金（一般型 通常枠）第20回',
      kind: '補助金',
      aud: ['biz'],
      amt: '上限 50万円',
      by: '中小企業庁（小規模事業者持続化補助金事務局）',
      status: 'open',
      statusText: '受付中 ・ 2026年12月15日 17時まで（商工会・商工会議所の書類の依頼は2026年12月4日まで）',
      deadline: '2026-12-15',
      cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }],
      apply: {
        where: '持続化補助金の電子申請システム',
        whereNote:
          'オンラインだけで申請できます。GビズIDプライム（またはメンバー）のアカウントが必要で、取得には数週間かかります。地域の商工会・商工会議所に「事業支援計画書」の発行を2026年12月4日までに依頼してください。商工会地区と商工会議所地区で問い合わせ先が違います。',
        url: 'https://www.jizokuka-portal.info/',
        needs: [{ id: 'f4', name: '事業支援計画書（様式4）', note: '' }],
        draft: null
      }
    });
    const model = makeModel({ programs: [jizoku] });
    const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(model, env);
    const ask = (today: string) => localAnswer('「小規模事業者持続化補助金（一般型 通常枠）第20回」の申請で気をつけることは？', { model, state: store.getState(), screen: '', today }).text;
    for (const today of ['2026-12-03', '2026-12-04']) {
      const a = ask(today);
      expect(a, today).toMatch(/^小規模事業者持続化補助金（一般型 通常枠）第20回の提出先は、持続化補助金の電子申請システムです。/);
      expect(a.match(/12月4日/g)?.length, today).toBe(1);
      expect(a).toContain('「事業支援計画書」の発行を2026年12月4日までに依頼してください。');
    }
    // 期限を過ぎたら、まずそのことを言う（案内の文の日付は、データの文のまま残る）
    expect(ask('2026-12-05')).toMatch(/^事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時まで申請できます。\n/);
  });

  it('「申請の準備」の画面で制度をえらんでいないときは、ほかの制度の申請のしかたを答えない', () => {
    const { store, model } = setup('apply');
    expect(store.getState().view).toBe('apply');
    expect(screenLabel(model, store.getState())).toBe('申請の準備');
    expect(suggestions(model, store.getState(), '2026-11-24')).toEqual(['私に合う制度は？']);
    const a = localAnswer('申請に必要な書類は？', { model, state: store.getState(), screen: '申請の準備', today: '2026-11-24' });
    expect(a.text).not.toContain('の提出先は、');
  });

  it('私に合う制度：設定がなければマイページへ。あれば、「あなたに合う制度」と同じ並びで、段階・理由・受付の状態つきで', () => {
    const { ask, store } = setup();
    expect(ask('私に合う制度は？').action).toEqual({ label: 'マイページを開く', run: { kind: 'view', view: 'me' } });
    store.usePreset('person');
    const a = ask('私に合う制度は？');
    expect(a.text).toContain('いまの設定（東京都 ・ 個人 ・ 子ども：小・中学生 ・ 会社員・公務員）とくらべた結果は、いま申請できそう 2件、必要なとき・これから 2件です。');
    expect(a.text).toContain('・児童手当：対象の可能性が高い（高校生年代までの子どもがいる）。通年');
    expect(a.action).toEqual({ label: 'あなたに合う制度を表示', run: { kind: 'programs', aud: 'all', matched: true } });
  });

  it('情報の扱い、答えられない質問', () => {
    const { ask, store } = setup();
    expect(ask('入れた情報は何に使われるの？').action?.run).toEqual({ kind: 'view', view: 'me' });
    // 「このサイトについて」では、同じ文を、画面を動かさずに（マイページへ連れて行くボタンも出さずに）
    const home = ask('入れた情報は何に使われるの？').text;
    store.go('about');
    const about = ask('入れた情報は何に使われるの？');
    expect(about.text).toBe(home);
    expect(about.action).toBeUndefined();
    expect(about.actions).toBeUndefined();
    store.go('home');
    // 答えられない質問：そう1行で言い、打ったことばでサイトの中をさがすボタン（押したときだけ動く。画面は動かさない）
    const other = ask('ラーメン');
    expect(other.text).toBe('この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「ラーメン」でさがせます。');
    expect(other.text).not.toMatch(/試作|サンプル/);
    expect(other.action).toBeUndefined();
    expect(other.actions).toEqual([{ label: '「ラーメン」でさがす', run: { kind: 'search', query: 'ラーメン' } }]);
  });

  it('申請の準備の画面では、その制度のそろえるものを答える', () => {
    const { ask, store } = setup();
    store.startApply('jidou');
    const a = ask('提出のしかたは？');
    expect(a.text).toContain('・本人確認書類');
    expect(a.action?.run).toEqual({ kind: 'apply', id: 'jidou' });
  });

  it('画面ごとの質問の例は、どれも答えと画面の動きが返る。かんたん応答が画面のデータから答えない画面（事業の一覧・さがす・番号の無い事業と支出先のアドレス）には出さない', () => {
    const { store, model, ask } = setup();
    for (const v of ['project', 'payee', 'projects', 'search'] as const) {
      store.go(v);
      expect(suggestions(model, store.getState()), v).toEqual([]);
    }
    store.go('about');
    expect(suggestions(model, store.getState())).toEqual(['入れた情報は何に使われるの？']);
    const views = ['home', 'flow', 'updates', 'find', 'me', 'apply', 'connect', 'about'] as const;
    for (const v of views) {
      store.go(v);
      const qs = suggestions(model, store.getState());
      expect(qs.length).toBeGreaterThan(0);
      for (const q of qs) {
        const a = ask(q);
        expect(a.text.length, q).toBeGreaterThan(10);
        expect(a.text, q).not.toContain('決まった規則では答えられません');
        // 「このサイトについて」の質問の例（入れた情報の扱い）は、その画面の「設定とプライバシー」と同じことなので、画面を動かさずに答える
        if (v === 'about') {
          expect(a.text, q).toContain('入れた設定は、このブラウザーの中にだけ保存します。');
          expect(a.action, q).toBeUndefined();
          expect(a.actions, q).toBeUndefined();
        } else if (q === LIFE_QUESTION) {
          // 暮らしの状況：どの制度を開くかは読む人がえらぶので、画面は動かさず、ボタンを付ける（実際のデータでの答えは screen.test.ts）
          expect(a.action, q).toBeUndefined();
          expect(a.actions?.length, q).toBeGreaterThan(0);
        } else expect(a.action, q).toBeDefined();
      }
    }
    store.selectFlow('bond');
    expect(suggestions(model, store.getState())[0]).toBe('国債（借金）は全体のどれくらい？');
    store.usePreset('biz');
    store.go('find');
    expect(suggestions(model, store.getState())[0]).toBe('私に合う制度は？');
  });
});

describe('かんたん応答：公募・意見募集の、きょうの状態と、AIが書いた文の印', () => {
  const GRANT = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
  const PC = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
  const items = [
    update({
      id: 'jgrants:a',
      date: '2026-11-24',
      type: 'grant',
      theme: 'industry',
      importance: 90,
      enriched: 'ai',
      title: '中小企業の設備の補助金',
      summary: 'AIが書いた要約。',
      stage: GRANT,
      deadline: '2026-12-11',
      qa: { what: 'AIが書いた要点。', who: '中小企業。', when: '採択のあと。' }
    }),
    update({ id: 'pubcomment:b', date: '2026-11-23', type: 'system', theme: 'social', importance: 80, title: '様式の改正案への意見募集', summary: '様式を改める案。', stage: PC, deadline: '2026-11-30' }),
    update({ id: 'jgrants:c', date: '2026-11-22', type: 'grant', theme: 'industry', importance: 10, title: '締切の書いていない補助金', summary: '締切の日付がない。', stage: GRANT })
  ];
  // 集める仕組みのまとめ：3件のうち1件でもAIなら method は 'ai'。文は、動きの要約か題
  const brief = { date: '2026-11-24', generatedAt: '2026-11-24T09:00:00.000Z', method: 'ai' as const, items: [{ id: 'jgrants:a', text: 'AIが書いた要約。' }, { id: 'pubcomment:b', text: '様式の改正案への意見募集' }] };
  function ask(q: string, today: string) {
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${today}T03:00:00Z`) };
    // 集めた日は、聞く日の少し前（古いと、いつまでのものかを言う文が付く。それは when.test.ts が見る）
    const model = makeModel({ updates: { generatedAt: '2026-12-11T09:00:00.000Z', items }, briefing: brief });
    const store = new AppStore(model, env);
    return localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
  }

  it('「題」で聞かれた動き：公募の、きょうの状態を先に。締切を過ぎたら「公募中」と言わず、終わったことと、その日', () => {
    const q = '「中小企業の設備の補助金」をわかりやすく説明して';
    const rest = '［AI要約］AIが書いた要約。\n・何が変わる：AIが書いた要点。\n・だれに関係：中小企業。\n・いつから：採択のあと。';
    expect(ask(q, '2026-12-04').text).toBe(`公募は12月11日（金）まで（あと7日）です。\n${rest}`);
    expect(ask(q, '2026-12-11').text).toBe(`公募は、きょう12月11日（金）までです。\n${rest}`);
    const over = ask(q, '2026-12-12').text;
    expect(over).toBe(`公募は12月11日（金）で締め切られました。\n${rest}`);
    expect(over).not.toMatch(/公募中|受付中|募集中|いまの段階/);
    // 人・規則が書いた要約には、印を付けない
    expect(ask('「様式の改正案への意見募集」をわかりやすく説明して', '2026-12-04').text).toBe('意見募集は11月30日（月）で締め切られました。\n様式を改める案。');
    // 締切の日付がなければ、状態は言わない（「公募中」とも「段階は公募」とも言わない）
    expect(ask('「締切の書いていない補助金」をわかりやすく説明して', '2026-12-04').text).toBe('締切の日付がない。');
  });

  it('まとめ：AIが書いた行だけに印。公募・意見募集は、きょうの状態と日付', () => {
    expect(ask('きょうの動きをまとめて教えて', '2026-11-24').text).toBe(
      'きょう11月24日（火）に集めた中で、とくに大きな動きは次の2件です。\n・［AI要約］AIが書いた要約。（公募中・12月11日（金）まで）\n・様式の改正案への意見募集（意見募集中・11月30日（月）まで）'
    );
    const later = ask('まとめて教えて', '2026-12-04').text;
    expect(later).toContain('\n・［AI要約］AIが書いた要約。（公募中・12月11日（金）まで）\n・様式の改正案への意見募集（意見募集は11月30日（月）で終了）');
    expect(later).not.toContain('意見募集中');
  });

  it('最近の動き：AIが書いた題に印。締切を過ぎた公募・意見募集は「終了」', () => {
    expect(ask('最近の動きは？', '2026-12-12').text).toBe(
      '最近の動きです。\n・11月24日（火） ［AI要約］中小企業の設備の補助金（補助金・公募は12月11日（金）で終了）\n・11月23日（月） 様式の改正案への意見募集（制度・意見募集は11月30日（月）で終了）\n・11月22日（日） 締切の書いていない補助金（補助金・公募）'
    );
  });

  it('使いみちの答えの「関連する最近の動き」も、同じ印と状態', () => {
    const a = ask('産業・エネルギーの内訳を見せて', '2026-12-12').text;
    expect(a).toContain('関連する最近の動きは［AI要約］「中小企業の設備の補助金」（公募は12月11日（金）で終了）です。');
  });
});

describe('かんたん応答：締切より前の手順の期限がある公募（同じJグランツのページの、人が確かめた制度。lib/callProgram.ts）', () => {
  const JG = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003kEuHUAU';
  const GRANT = { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' };
  const u = update({ id: 'curated:jizoku', date: '2026-11-20', type: 'grant', theme: 'industry', importance: 90, sourceId: 'curated', enriched: 'curated', title: '持続化補助金（創業型）第4回の公募', summary: '創業した事業者の販路開拓を補助する。', stage: GRANT, deadline: '2026-12-15', links: [{ name: 'Jグランツ', url: JG }] });
  const prog = program({ id: 'jizoku-p', name: '持続化補助金（創業型）', status: 'open', deadline: '2026-12-15', sources: [{ name: 'Jグランツ', url: JG }], cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] });
  function ask(q: string, today: string) {
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${today}T03:00:00Z`) };
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [u] }, programs: [prog] });
    const store = new AppStore(model, env);
    return localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
  }
  const q = '「持続化補助金（創業型）第4回の公募」をわかりやすく説明して';

  it('前の日・その日：公募の締切と、手順の期限まで', () => {
    expect(ask(q, '2026-12-03').text).toBe('公募は12月15日（火）まで（あと12日）です。事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）です。\n創業した事業者の販路開拓を補助する。');
    expect(ask(q, '2026-12-04').text).toMatch(/^公募は12月15日（火）まで（あと11日）です。事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）までです。\n/);
  });

  it('次の日：「公募中」だけでは言わない。締め切られたことと、依頼した人だけが申請できること（制度をさがすと同じことば）', () => {
    expect(ask(q, '2026-12-05').text).toBe('公募は12月15日（火）まで（あと10日）です。事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが申請できます。\n創業した事業者の販路開拓を補助する。');
    expect(ask('最近の動きは？', '2026-12-05').text).toContain('・11月20日（金） 持続化補助金（創業型）第4回の公募（補助金・公募中・12月15日（火）まで・依頼済みの人だけ）');
  });

  it('ほかの回の公募（締切がちがう）は、同じJグランツのページや制度のページにリンクしていても、この制度の期限を言わない', () => {
    const next = update({ id: 'curated:jizoku5', date: '2026-11-21', type: 'grant', theme: 'industry', importance: 80, sourceId: 'curated', enriched: 'curated', title: '持続化補助金（創業型）第5回の公募', summary: '次の回。', stage: GRANT, deadline: '2027-02-27', links: [{ name: 'Jグランツ', url: JG }] });
    for (const day of ['2026-12-03', '2026-12-05']) {
      const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${day}T03:00:00Z`) };
      const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [u, next] }, programs: [prog] });
      const st = new AppStore(model, env).getState();
      const a = localAnswer('「持続化補助金（創業型）第5回の公募」をわかりやすく説明して', { model, state: st, screen: screenLabel(model, st), today: day });
      expect(a.text, day).toMatch(/^公募は2027年2月27日（土）まで（あと\d+日）です。\n次の回。$/);
    }
  });
});

describe('かんたん応答：制度の受付（「制度をさがす」と同じ照合・並べ方・受付の状態）', () => {
  const TODAY = '2026-12-05';
  // データの順は、受付が終わったもの・依頼済みの人だけのものが先（データの順のまま並べると、受付中のものが出ない形）
  const ps = [
    program({ id: 'owari', name: '終わった助成金', kind: '助成金', aud: ['biz'], amt: '最大600万円', status: 'closed', statusText: '2026年度の受付は終わりました', link: { name: '公式', url: 'https://example.go.jp/owari' } }),
    program({ id: 'irai', name: '持続化補助金（テスト）', kind: '補助金', aud: ['biz'], amt: '上限 50万円', status: 'open', statusText: '受付中 ・ 2026年12月15日 17時まで', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '事業支援計画書の発行依頼' }], link: { name: '公式', url: 'https://example.go.jp/irai' } }),
    program({ id: 'tsunen', name: '通年の助成金', kind: '助成金', aud: ['biz'], amt: '1人あたり最大80万円', link: { name: '公式', url: 'https://example.go.jp/tsunen' } }),
    program({ id: 'osoi', name: 'ものづくり補助金（テスト）', kind: '補助金', aud: ['biz'], amt: '上限 最大9,000万円', short: { name: 'ものづくり', who: '試しの事業者', amt: '最大9,000万円' }, status: 'open', statusText: '受付中 ・ 2026年12月25日 15時まで', deadline: '2026-12-25', link: { name: '公式', url: 'https://example.go.jp/osoi' } }),
    program({ id: 'hayai', name: 'GX補助金（テスト）', kind: '補助金', aud: ['biz'], amt: '上限 最大250億円', status: 'open', statusText: '受付中 ・ 2026年12月14日 12時まで', deadline: '2026-12-14', link: { name: '公式', url: 'https://example.go.jp/hayai' } }),
    program({ id: 'kore', name: '地方の交付金', kind: '交付金', aud: ['local'], status: 'soon', statusText: '受付はこれから' }),
    program({ id: 'kodomo', name: '子どもの手当', kind: '手当', aud: ['family'] })
  ];
  const grants = [jgrant({ id: 'jg1', title: '受付中の補助金', end: '2026-12-20' }), jgrant({ id: 'jg2', title: '終わった補助金', end: '2026-12-01' })];
  function setupCalls() {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date(`${TODAY}T03:00:00Z`) };
    const model = makeModel({ programs: ps, jgrants: { generatedAt: '2026-12-04T22:00:00.000Z', items: grants } });
    const store = new AppStore(model, env);
    const ask = (q: string) => localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY });
    return { model, store, ask, hash: () => hash };
  }

  it('「いま受付中の補助金は？」：受付中のものを締切の近い順に締切と。これから・依頼済みの人だけ・受付終了は、その名前で。通年は数。Jグランツは数と一覧へのボタン', () => {
    const { ask } = setupCalls();
    const a = ask('いま受付中の補助金は？');
    expect(a.text.split('\n')).toEqual([
      '制度の一覧で、期間を決めて受け付けている制度は5件で、いま受付中は2件です（締切の近い順）。',
      '・GX補助金（テスト）：12月14日（月）12時まで（あと9日）',
      '・ものづくり補助金（テスト）：12月25日（金）15時まで（あと20日）',
      'これから：地方の交付金',
      '依頼済みの人だけ：持続化補助金（テスト）',
      '受付終了：終わった助成金',
      'このほか、通年で受け付ける制度が2件あります。',
      '受付中の補助金（Jグランツ）は1件です。'
    ]);
    expect(a.action?.run).toEqual({ kind: 'programs', aud: 'all' });
    expect(a.actions).toEqual([{ label: '受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants' } }]);
    // 出典は、受付中の制度の公式のページ
    expect(a.sources?.map(s => s.url)).toEqual(['https://example.go.jp/hayai', 'https://example.go.jp/osoi']);
  });

  it('「中小企業が申請できる補助金は？」（設定がまだ）：開く画面（「すべての制度」で事業者を押した一覧）と同じ数・同じ並びで、どの行も画面の行と同じ状態', () => {
    const { ask, model, store } = setupCalls();
    const a = ask('中小企業が申請できる補助金は？');
    expect(a.text.split('\n')).toEqual([
      '事業者・中小企業が対象の制度は5件です（受付中 2件・通年 1件・依頼済みの人だけ 1件・受付終了 1件）。',
      '・GX補助金（テスト）：上限 最大250億円、受付中。12月14日（月）12時まで（あと9日）',
      '・ものづくり補助金（テスト）：最大9,000万円、受付中。12月25日（金）15時まで（あと20日）',
      '・通年の助成金：1人あたり最大80万円、通年',
      '・持続化補助金（テスト）：上限 50万円、依頼済みの人だけ',
      '・終わった助成金：最大600万円、受付終了',
      '立場だけで見ています。マイページで設定を入れると、合うかどうかがはっきりします。',
      '受付中の補助金（Jグランツ）は1件です。'
    ]);
    expect(a.action?.run).toEqual({ kind: 'programs', aud: 'biz' });
    // ボタンで開く画面：「すべての制度」で事業者を押した一覧（views/FindView.tsx と同じ決まり：対象に事業者がある制度を、締切の近い順に。
    // 受付中のものを締切の順、通年、先の手順の期限を過ぎたもの、受付が終わったもの。lib/find.ts の programsFor）
    runViewAction(store, a.action!.run);
    const st = store.getState();
    expect([st.view, findModeOf(st), st.aud]).toEqual(['find', 'all', 'biz']);
    const page = programsFor(model.programs, st.aud, TODAY);
    expect(a.text.split('\n')[0]).toContain(`は${page.length}件です`);
    expect(a.text.split('\n').slice(1, 6).map(l => l.slice(1, l.indexOf('：')))).toEqual(page.slice(0, 5).map(p => p.name));
  });

  it('立場で聞いたときの数と一覧は、ボタンで開く画面と同じ：個人の一覧に、子育て世帯だけが対象の制度は入らない（設定がまだ）', () => {
    const { ask, model, store } = setup();
    const a = ask('個人が使える給付は？');
    expect(a.text.split('\n').slice(0, 3)).toEqual(['個人が対象の制度は2件です（通年 2件）。', '・教育訓練給付金：通年', '・高額療養費制度：通年']);
    expect(a.text).not.toContain('児童手当');
    runViewAction(store, a.action!.run);
    const st = store.getState();
    expect([findModeOf(st), st.aud]).toEqual(['all', 'person']);
    expect(model.programs.filter(p => p.aud.includes('person')).map(p => p.name)).toEqual(['教育訓練給付金', '高額療養費制度']);
  });

  it('マイページの立場が、聞かれた立場と同じ（子育て世帯は「個人」）なら、「あなたに合う制度」と同じ数・同じ一覧。開くのも、その一覧', () => {
    const { ask, model, store } = setup();
    store.usePreset('person');
    const a = ask('子育て世帯が使える制度は？');
    const st = store.getState();
    const groups = groupPrograms(matchPrograms(model.programs, st.pf), '2026-11-24');
    const mine = fitList(groups);
    expect(mine.length).toBeGreaterThan(3);
    expect(a.text.split('\n')[0]).toBe(`いまの設定（${profileSummary(st.pf)}）とくらべた結果は、いま申請できそう ${groups.now.length}件、必要なとき・これから ${groups.when.length}件です。`);
    expect(a.text.split('\n').filter(l => l.startsWith('・')).map(l => l.slice(1, l.indexOf('：')))).toEqual(mine.slice(0, 5).map(x => x.p.name));
    expect(a.action).toEqual({ label: 'あなたに合う制度を表示', run: { kind: 'programs', aud: 'family', matched: true } });
    runViewAction(store, a.action!.run);
    expect(findModeOf(store.getState())).toBe('match');
  });

  it('マイページの立場が、聞かれた立場とちがうなら、立場を押した一覧と同じ数・並びで、画面の行に「対象外の見込み」と出る数を言う（「立場だけで見ています」とは言わない）', () => {
    const { ask, store, model } = setup();
    store.usePreset('person');
    const npo = ask('NPOが使える助成は？');
    expect(npo.text.split('\n').slice(0, 2)).toEqual(['NPO・団体が対象の制度は4件です（通年 4件）。', 'マイページの立場は「個人」なので、画面では、どれも「対象外の見込み」と出ます。']);
    expect(npo.text).not.toContain('立場だけで見ています');
    expect(npo.action?.run).toEqual({ kind: 'programs', aud: 'npo' });
    // 一部だけ対象外：事業者の設定で、NPO・団体の一覧（数は、画面の行と同じ照合：lib/match.ts）
    store.usePreset('biz');
    const part = ask('NPOが使える助成は？');
    const npoList = model.programs.filter(p => p.aud.includes('npo'));
    const no = matchPrograms(npoList, store.getState().pf).filter(x => x.m.lv === 'no').length;
    expect(no).toBeGreaterThan(0);
    expect(no).toBeLessThan(npoList.length);
    expect(part.text.split('\n')[1]).toBe(`マイページの立場は「事業者」なので、画面では、このうち${no}件が「対象外の見込み」と出ます。`);
    expect(part.text).not.toContain('判定は目安です');
  });

  it('マイページの立場が同じなら、その設定で照合した「あなたに合う制度」と同じ一覧（段階つき）。ボタンも、その一覧', () => {
    const { ask, store } = setupCalls();
    store.usePreset('biz');
    const a = ask('中小企業が申請できる補助金は？');
    expect(a.text).toContain('・GX補助金（テスト）：条件しだい。上限 最大250億円、受付中。12月14日（月）12時まで（あと9日）');
    expect(a.text).toContain('判定は目安です。');
    expect(a.action?.run).toEqual({ kind: 'programs', aud: 'biz', matched: true });
  });

  it('制度の名前で「まだ申し込める？」と聞かれたら、その制度の受付の文（開いた中の「受付」と同じ）。公式のページを出典に', () => {
    const { ask } = setupCalls();
    const a = ask('持続化補助金はまだ申し込める？');
    expect(a.text.split('\n')[0]).toBe('・持続化補助金（テスト）：事業支援計画書の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時まで申請できます。');
    expect(a.text).not.toContain('受付中');
    expect(a.sources).toEqual([{ name: '持続化補助金（テスト）', url: 'https://example.go.jp/irai' }]);
    expect(ask('ものづくり補助金の締切はいつ？').text.split('\n')[0]).toBe('・ものづくり補助金（テスト）：受付中 ・ 2026年12月25日 15時まで。');
  });

  it('答えられない質問：そう1行で言い、打ったことばでサイトの中をさがすボタン。画面は動かさない（「半導体」で産業の予算を開かない）', () => {
    const { ask } = setupCalls();
    for (const [q, words] of [
      ['三菱重工業にいくら払った？', '三菱重工業'],
      ['物価高', '物価高'],
      ['令和9年度予算はいまどの段階？', '令和9年度予算']
    ] as const) {
      const a = ask(q);
      expect(a.text, q).toBe(`この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「${words}」でさがせます。`);
      expect(a.action, q).toBeUndefined();
      expect(a.actions, q).toEqual([{ label: `「${words}」でさがす`, run: { kind: 'search', query: words } }]);
    }
    // いくつものことば：どれも入ったものが無いと分かっていれば、ボタンを出さずに、そう言う
    const two = ask('半導体の事業は？');
    expect(two.text).toBe('この質問には、決まった規則では答えられません。「半導体」「事業」の両方が入ったものは、このサイトのデータには見つかりませんでした。答えられるのは、国の予算と税金、政策の動き、制度と補助金のことです。');
    expect(two.actions).toBeUndefined();
  });

  it('さがすことば：問いの終わりのたずねることばと記号を外し、かなでないことばのあいだの「の」は空白に', () => {
    expect(searchWords('三菱重工業にいくら払った？')).toBe('三菱重工業');
    expect(searchWords('物価高について教えて')).toBe('物価高');
    expect(searchWords('令和9年度予算はいまどの段階？')).toBe('令和9年度予算');
    expect(searchWords('半導体の事業は？')).toBe('半導体 事業');
    // かなの中の「の」「は」は、ことばの一部
    expect(searchWords('ものづくり')).toBe('ものづくり');
    expect(searchWords('こんにちは')).toBe('こんにちは');
    expect(searchWords('？')).toBe('');
    // 支出先の名前のあとの「への支出」は外す（さがすのは名前）
    expect(searchWords('電通への支出は？')).toBe('電通');
    expect(searchWords('電通の支出額は？')).toBe('電通');
    // 「への支払いは」も外す
    expect(searchWords('NTTデータへの支払いは？')).toBe('NTTデータ');
    // 外すと2字に満たないときは外さない（「国の支出は？」は「国 支出」でさがす）
    expect(searchWords('国の支出は？')).toBe('国 支出');
  });

  it('さがすことばが2字に満たなければ（「の」「は？」）、さがすボタンは出さない', () => {
    const { ask } = setupCalls();
    for (const q of ['の', 'は？', '？']) {
      const a = ask(q);
      expect(a.text, q).toBe('この質問には、決まった規則では答えられません。答えられるのは、国の予算と税金、政策の動き、制度と補助金のことです。');
      expect(a.actions, q).toBeUndefined();
      expect(a.action, q).toBeUndefined();
    }
  });

  it('話題のことば：打ったままのまとまり（漢字・カタカナ・英数字の続き）を丸ごと。時・ようす・一覧を言う語・聞き方・立場の語だけのまとまり、語の一部は話題にしない', () => {
    expect(topicWords('半導体の補助金は？', [])).toBe('半導体');
    expect(topicWords('半導体に関する最近の動きは？', [])).toBe('半導体');
    expect(topicWords('物価高対策の給付金は？', [])).toBe('物価高対策');
    expect(topicWords('マイナンバーカードの申請は？', [])).toBe('マイナンバーカード');
    expect(topicWords('高校の授業料の支援は？', [])).toBe('高校 授業料');
    expect(topicWords('中小企業の半導体の補助金は？', [])).toBe('半導体');
    expect(topicWords('オンラインや郵送で半導体の補助金は？', [])).toBe('半導体');
    // 漢字だけでできた語は、まとまりのまま（「半導体支援」から「支援」を外さない）
    expect(topicWords('半導体支援の動きは？', [])).toBe('半導体支援');
    // 話題のない聞き方
    for (const q of ['いま受付中の補助金は？', '中小企業が申請できる補助金は？', '子育て世帯がいま申し込める制度は？', '補助金の申請のしかたは？', '助成金 一覧', '給付金はいつもらえる？', '出産したらもらえるお金は？', '最近、成立した法律は？', '閣議決定された法案は？', 'NPOが使える助成は？']) {
      expect(topicWords(q, []), q).toBe('');
    }
    // 時のことば
    for (const q of ['今週の動きは？', '昨日の動きは？', '先週の動きは？', '12月の動きは？', '１２月５日の動きは？', '先月成立した法律は？', '今月締切の補助金は？', '今日締切の補助金は？', '来月締切の補助金は？', '年内締切の補助金は？', '年末年始の動きは？', '令和8年度の補助金は？', '令和９年の法律は？', '最近話題の補助金は？', '上半期の動きは？', '第2回の公募は？', '過去の動きは？', '以前の動きは？', '毎日の動きは？', '通年の補助金は？', 'R8の補助金は？', 'R8年度の補助金は？', '来春の補助金は？', '3月末締切の補助金は？', '1週間以内に締切の補助金は？', '4月以降の補助金は？', '将来の制度は？', '平日の動きは？']) {
      expect(topicWords(q, []), q).toBe('');
    }
    // ようすのことば・一覧そのものを言う語・お金を聞く語
    for (const q of ['重要な法律は？', '注目の動きは？', '人気の補助金は？', '代表的な補助金は？', '主な補助金は？', '一番大きい補助金は？', '新しい補助金は？', 'おすすめの補助金は？', 'オススメの補助金は？', 'ほかの補助金は？', '補助金の種類は？', '補助金の一覧は？', '補助金の申請方法は？', '補助金の条件は？', '補助金の金額は？', '補助金の締切は？', '給付金の対象者は？', '補助金の概要は？', '補助金の違いは？', '補助金の例は？', '補助金の予算は？', '給付金の支給額は？']) {
      expect(topicWords(q, []), q).toBe('');
    }
    // ようすのことば（その2）・一覧や受付の状態を言う語
    for (const q of ['高額の補助金は？', '少額の補助金は？', '大型の補助金は？', '特別の給付金は？', '緊急の動きは？', '臨時国会の動きは？', '通常国会の法案は？', '現行の制度は？', '既存の制度は？', '新設の制度は？', '無料で使える制度は？', '簡単に申請できる補助金は？', '気軽に使える制度は？', '返済不要の補助金は？', '給付金の支給日は？', '給付金の振込日は？', '補助金の倍率は？', '審議中の法案は？', '検討中の法案は？', '実施中の補助金は？', '受付終了の補助金は？', '補助金の目的は？', '補助金の総額は？', '給付金の所得制限は？', '年収300万円でも使える制度は？', '郵送で申請できる補助金は？', 'オンラインで申請できる補助金は？', '各省庁の動きは？', '国内の動きは？', 'お米の値段の動きは？']) {
      expect(topicWords(q, []), q).toBe('');
    }
    // かなの所で切れた語の一部（「方改革」「賃上」「物弱者」「一番大」「値上 対策」「食堂」）は、話題にしない
    // 助詞で始まる・終わるだけのかなとつながった語（「利用できる」「ふるさと納税」「支払ってもらえる」「子どもの貧困対策」）と、「/」でつながった数（「12/5」）も
    for (const q of ['働き方改革の動きは？', '賃上げに関する最近の動きは？', '買い物弱者の補助金は？', '一番大きい動きは？', '値上げ対策の動きは？', '子ども食堂の補助金は？', 'こども家庭庁の動きは？', '新しい半導体の補助金は？', '利用できる補助金は？', '活用できる補助金は？', '受給できる給付金は？', '併用できる補助金は？', '電子申請できる補助金は？', 'ふるさと納税の制度は？', 'ふるさと納税の動きは？', '支払ってもらえる給付金は？', '返済のいらない補助金は？', '子どもの貧困対策の支援は？', '12/5の動きは？', '2026の動きは？']) {
      expect(topicWords(q, []), q).toBe('');
    }
    // 一覧にある制度の名前のまとまりは、制度を言っているので話題にしない（「生活者」「（老齢）」を残さない）
    expect(topicWords('年金生活者支援給付金（老齢）はいくら？', [program({ id: 'nenkin', name: '年金生活者支援給付金（老齢）' })])).toBe('');
  });

  it('打ったままのまとまり：前と後ろが記号・空白・助詞で区切られているものだけ（送りがなで切れたものは入れない）', () => {
    expect(wholeRuns('半導体の補助金は？')).toEqual(['半導体', '補助金']);
    expect(wholeRuns('働き方改革の動きは？')).toEqual([]);
    expect(wholeRuns('賃上げに関する最近の動きは？')).toEqual([]);
    expect(wholeRuns('買い物弱者の補助金は？')).toEqual(['補助金']);
    // 前のかなが助詞で終わらないもの（「する法律」の「法律」）も、語の始まりが分からないので入れない
    expect(wholeRuns('AIに関する法律は？')).toEqual(['AI']);
    expect(wholeRuns('ガソリンや電気の補助金')).toEqual(['ガソリン', '電気', '補助金']);
    expect(wholeRuns('子ども食堂の補助金は？')).toEqual(['補助金']);
    expect(wholeRuns('年金生活者支援給付金（老齢）はいくら？')).toEqual(['年金生活者支援給付金', '老齢']);
    // 「は」とたずねることばがつづくときも、そこで語が終わっている。「がある」（「人気がある」）は、語の途中のことがあるので入れない
    for (const tail of ['はいくら？', 'はいくらもらえる？', 'はいつまで？', 'はある？', 'はどうなった？', 'ってどこで申請できる？']) expect(wholeRuns(`省エネ補助金${tail}`)[0], tail).toBe('省エネ補助金');
    expect(wholeRuns('人気がある制度は？')).toEqual([]);
    // 前と後ろのかなは、ちょうど助詞のときだけ区切り（「ふるさと」「ってもらえる」「できる」「のいらない」は、語の途中）
    expect(wholeRuns('ふるさと納税の制度は？')).toEqual(['制度']);
    expect(wholeRuns('支払ってもらえる給付金は？')).toEqual([]);
    expect(wholeRuns('利用できる補助金は？')).toEqual([]);
    expect(wholeRuns('返済のいらない補助金は？')).toEqual([]);
    expect(wholeRuns('子どもの貧困対策の支援は？')).toEqual(['支援']);
    // 2つ続く助詞（「への」「では」「についての」）と、前置きの語（「いま」）は区切り。「使って広告」の「って」は動詞の形なので、区切りにしない
    expect(wholeRuns('農家への支援は？')).toEqual(['農家', '支援']);
    expect(wholeRuns('東京では半導体についての補助金は？')).toEqual(['東京', '半導体', '補助金']);
    expect(wholeRuns('いま半導体の補助金は？')).toEqual(['半導体', '補助金']);
    expect(wholeRuns('持続化補助金を使って広告を出したい')).toEqual(['持続化補助金', '使']);
    // 「/」とつながった数（日付の「12/5」）は、語の一部
    expect(wholeRuns('12/5の動きは？')).toEqual([]);
    expect(wholeRuns('半導体／AIの動きは？')).toEqual([]);
  });

  it('打ったままのまとまり：とても長い文でも、まとまりごとに、すぐ前と後ろだけを見て決める（かなと漢字が交互に続く文）', () => {
    const n = 20000;
    // 長いかなの続きのあとの「国」は区切られていない。そのあとの「の国の」は、どれも助詞で区切られている（「国」は、ふつうの1字の語）
    const q = `${'あ'.repeat(n)}国${'の国'.repeat(n / 2)}`;
    const runs = wholeRuns(q);
    expect(runs.length).toBe(n / 2);
    expect(runs.every(r => r === '国')).toBe(true);
    expect(wholeRuns(`${'あ漢'.repeat(n)}`)).toEqual([]);
    // ふつうの1字の語ではない「漢」が「の」1字でつながると、決まった言い回しの一部（J）。長くても、1回なめるだけ
    expect(wholeRuns(`${'あ'.repeat(n)}漢${'の漢'.repeat(n / 2)}`)).toEqual([]);
  });

  /** 話題のことばの決まり（local.ts の NOT_TOPIC の上の説明）を、形ごとに、話題にならない例と、話題のままの例で */
  describe('話題のことばの決まり（形ごと）', () => {
    const none = (qs: readonly string[]): void => {
      for (const q of qs) expect(topicWords(q, []), q).toBe('');
    };
    it('(L) 位置：制度・動きを聞く名詞のあとのまとまりは、一覧について言っている。前のものだけが話題', () => {
      none(['補助金の連絡先は？', '法律の番号は？', '制度の担当者は？', '補助金は非課税？', '補助金は確定申告が必要？', '補助金の担当省庁は？', '補助金のホームページは？', '補助金のURLは？', '給付金の受給者は？', '動きの担当省庁は？', '最近の動きの背景は？', '補助金の代理申請は？', '補助金の申請書は？']);
      expect(topicWords('不正受給の補助金のニュースは？', [])).toBe('不正受給');
      expect(topicWords('補助金の不正受給のニュースは？', [])).toBe('不正受給');
      expect(topicWords('半導体の補助金の連絡先は？', [])).toBe('半導体');
      // 名詞を含むまとまりは、その前にほかの名詞がないときだけ（「IT導入補助金」は話題、「補助金の代理申請」は一覧のこと）
      expect(topicWords('IT導入補助金の対象は？', [])).toBe('IT導入補助金');
      expect(topicWords('IT導入補助金の代理申請は？', [])).toBe('IT導入補助金');
      // 名詞がなく、聞き方が動詞や副詞だけ（決定・成立・最近・使える）なら、位置では決めない
      expect(topicWords('内閣の決定は？', [])).toBe('内閣');
      expect(topicWords('半導体に使える？', [])).toBe('半導体');
    });
    it('(N) 数の言い方：数＋数える語（＋以上・以下・前・目など）は話題にしない。数の入った名前は話題', () => {
      none(['65歳以上の給付金は？', '18歳までの給付金は？', '3人目の給付金は？', '20人以下の会社が使える補助金は？', '50万円以下の補助金は？', '100万円以上の補助金は？', '2回目の公募は？', '二回目の補助金は？', '二年前の法律は？', '三日前の動きは？', '数日前の動きは？', '一週間の動きは？', '年2回の給付金は？', '年1回の公募は？', '20代の給付金は？', '30歳以下の給付金は？', '上限500万の補助金は？', '年収300万円以下の給付金は？', '月3万円の給付金は？', '3割の補助金は？', '3件の補助金は？', '1億円の補助金は？', '何月の補助金は？', '第1四半期の動きは？', '12月第1週の動きは？', '第2子の給付金は？', '2026年の動きは？', '令和8年12月5日の動きは？']);
      for (const [q, w] of [
        ['B型肝炎の給付金は？', 'B型肝炎'],
        ['第2次補正予算の動きは？', '第2次補正予算'],
        ['A型事業所の補助金は？', 'A型事業所'],
        ['2025年問題の動きは？', '2025年問題'],
        ['5G基地局の補助金は？', '5G基地局'],
        ['5Gの補助金は？', '5G'],
        ['Web3の動きは？', 'Web3'],
        ['SDGsの補助金は？', 'SDGs'],
        ['G7の動きは？', 'G7'],
        ['四万十の補助金は？', '四万十']
      ] as const) {
        expect(topicWords(q, []), q).toBe(w);
      }
    });
    it('(F) 分数：「<数>分の<数>」は、ひとつの数の言い方（「2分」「補助率3分」を話題にしない）', () => {
      expect(wholeRuns('3分の1の補助金は？')).toEqual(['3分の1', '補助金']);
      expect(wholeRuns('補助率3分の2の補助金は？')).toEqual(['補助率3分の2', '補助金']);
      none(['2分の1の補助金は？', '3分の1の補助金は？', '補助率3分の2の補助金は？', '三分の一の補助金は？']);
      // 分数でない「の」は、これまでどおり区切り
      expect(wholeRuns('10分の動画の補助金は？')).toEqual(['10分', '動画', '補助金']);
      expect(topicWords('10分の動画の補助金は？', [])).toBe('動画');
    });
    it('(C) 時の言い方：今・翌・当・本・前・次… ＋ 日・週・月・年・季・期・晩・時・世紀など。曜日は「曜」があるときだけ', () => {
      none(['翌週の動きは？', '翌日の動きは？', '今季の補助金は？', '当月の動きは？', '本年の動きは？', '前日の動きは？', '前年の動きは？', '次期の補助金は？', '当時の制度は？', '今世紀の法律は？', '今晩のニュースは？', '昨夜の動きは？', '来期の補助金は？', '翌年度の補助金は？', '当年度の補助金は？', '同年の法律は？', '翌春の補助金は？', '月曜の動きは？', '月曜日の動きは？', '日曜日の動きは？', '火曜の動きは？', '土日の動きは？', '土日祝の動きは？', '連休の動きは？', '大型連休の動きは？', '正月の動きは？']);
      expect(topicWords('土木の補助金は？', [])).toBe('土木');
      expect(topicWords('金曜日の補助金は？', [])).toBe('');
      expect(topicWords('来日の動きは？', [])).toBe('来日');
      expect(topicWords('前橋の補助金は？', [])).toBe('前橋');
    });
    it('(W) 一覧の語（その2）：時・程度・やり方・申し込む人に一般に言えることは話題にしない。分野・場所・病気・名前のある集まりは話題', () => {
      none(['例年の補助金は？', '最初の動きは？', '最後の動きは？', '長期の支援は？', '短期の支援は？', '直後の動きは？', '戦後の制度は？', '当分の動きは？', '常時の補助金は？', '定期の給付金は？', '早期の支援は？', '後期の補助金は？', '初期の支援は？', '午前の動きは？', '午後の動きは？', '随時の補助金は？', '目下の動きは？', '先頃の動きは？', '現段階の動きは？', '年度途中の補助金は？', '期限間近の補助金は？', '締切直前の補助金は？']);
      none(['自由に使える給付金は？', '同時に申請できる補助金は？', '一人で申請できる補助金は？', '赤字でも使える補助金は？', '返済が不要な補助金は？', '年齢に関係なく使える制度は？', '共同で申請できる補助金は？', '匿名で使える制度は？', '単独で使える補助金は？', '連名で申請できる補助金は？', '最長の補助金は？', '最低の補助金は？', '最速の補助金は？', '最多の補助金は？', '最少の補助金は？', '最重要の法律は？', '大規模の補助金は？', '一部の補助金は？', '任意の制度は？', '追加の補助金は？', '新型の補助金は？', '従来の制度は？', '廃止の制度は？', '延長の補助金は？', '各省の補助金は？', '各地の補助金は？', '民間の助成金は？', '地方の補助金は？', '地元の補助金は？', '近所の補助金は？', '主力の補助金は？', '目玉の補助金は？', '異例の動きは？', '公式の制度は？', '初心者でも申請できる補助金は？', '未経験でも使える制度は？', '旧制度は？', '再申請できる補助金は？', '決定の理由と背景は？']);
      for (const [q, w] of [
        ['東京の補助金は？', '東京'],
        ['新型コロナの給付金は？', '新型コロナ'],
        ['低金利の支援は？', '低金利'],
        ['NISAの制度は？', 'NISA'],
        ['iDeCoの制度は？', 'iDeCo'],
        ['最低賃金の動きは？', '最低賃金'],
        ['地方創生の交付金は？', '地方創生'],
        ['共同親権の動きは？', '共同親権'],
        ['後期高齢者の制度は？', '後期高齢者']
      ] as const) {
        expect(topicWords(q, []), q).toBe(w);
      }
    });
    it('(P) 語の切れ目は、何もない所・空白・ちょうど助詞のかな・文の区切りとかっこだけ。ほかの記号とつながったまとまりは語の一部', () => {
      for (const q of ['e-Taxの申請は？', 'ｅ-Ｔａｘの申請は？', 'G-MISの補助金は？', 'J-Startupの補助金は？', 'e-ラーニングの補助金は？', 'Society5.0の補助金は？', 'U-25の給付金は？', 'COVID-19の補助金は？', 'A&Bの補助金は？', 'C++の補助金は？', 'AI:半導体の補助金は？', 'IoT_AIの補助金は？', 'ABC@XYZの補助金は？', "O'Reillyの補助金は？", '半導体〜AIの補助金は？', '半導体~AIの補助金は？', '3.5%の補助金は？']) {
        expect(topicWords(q, []), q).toBe('');
        // 記号のとなりの切れはしは、まとまりに入らない
        for (const r of wholeRuns(q)) expect(['申請', '補助金', '給付金'], `${q}：${r}`).toContain(r);
      }
      for (const [q, w] of [
        ['「半導体」の補助金は？', '半導体'],
        ['『半導体』の補助金は？', '半導体'],
        ['【半導体】の補助金は？', '半導体'],
        ['［半導体］の補助金は？', '半導体'],
        ['半導体（先端）の補助金は？', '半導体 先端'],
        ['半導体(先端)の補助金は？', '半導体 先端'],
        ['AI・半導体の補助金は？', 'AI 半導体'],
        ['AI、半導体の補助金は？', 'AI 半導体'],
        ['半導体 補助金', '半導体'],
        ['半導体　の補助金は？', '半導体'],
        ['“半導体”の補助金は？', '半導体'],
        // 「…」「‥」「→」「⇒」も文の区切り（BOUND_MARK）。半角の「:」「.」は語の続き（上の「AI:半導体」「Society5.0」）
        ['えっと…半導体の補助金は？', '半導体'],
        ['半導体…の補助金は？', '半導体'],
        ['えっと‥半導体の補助金は？', '半導体'],
        ['→半導体の補助金は？', '半導体'],
        ['AI⇒半導体の補助金は？', 'AI 半導体']
      ] as const) {
        expect(topicWords(q, []), q).toBe(w);
      }
    });
    it('(J) 1字のまとまりと「の」1字だけでつながったまとまりは、決まった言い回しの一部。国・県・今などのふつうの1字の語は、つながりを作らない', () => {
      expect(wholeRuns('緑の基金の補助金は？')).toEqual(['補助金']);
      expect(wholeRuns('食の安全の動きは？')).toEqual([]);
      none(['緑の基金の補助金は？', '食の安全の動きは？', '道の駅の補助金は？', '3人目の子の給付金は？']);
      // 1字の前に、助詞でないかなや語があっても同じ（「この」「いまの」「子供たちの」「日本における」「農家向けの」「食べ物の」「働き方の」）
      expect(wholeRuns('この緑の基金の補助金は？')).toEqual(['補助金']);
      expect(wholeRuns('いまの食の安全の動きは？')).toEqual([]);
      none(['この緑の基金の補助金は？', 'いまの食の安全の動きは？', '子供たちの食の安全の動きは？', '日本における食の安全の動きは？', '私たちの食の安全の動きは？', 'みんなの緑の基金の補助金は？', 'あの食の安全の動きは？', 'そもそも緑の基金の補助金って何？', 'やっぱり食の安全の動きは？', 'ところで緑の基金の補助金は？', 'ぜひ緑の基金の補助金を教えて', '農家向けの緑の基金の補助金は？', '国による緑の基金の補助金は？', '食べ物の安全の動きは？', '働き方の改革の動きは？']);
      // 1字のすぐ後ろが助詞でないかな（「動き」の「動」）と、すぐ前が記号の1字（「R&D」の「D」、「α線」の「線」）は、語の一部なので、つながりを作らない
      expect(topicWords('来日の動きは？', [])).toBe('来日');
      expect(topicWords('後期高齢者医療制度の動きは？', [])).toBe('後期高齢者医療制度');
      expect(topicWords('R&Dの半導体の補助金は？', [])).toBe('半導体');
      expect(topicWords('α線の半導体の補助金は？', [])).toBe('半導体');
      // 「…」「‥」「→」「⇒」は記号ではなく文の区切り（BOUND_MARK）なので、そのすぐあとの1字は、1字のまとまり（「安全」「基金」をさがすボタンに出さない）
      expect(wholeRuns('えっと…食の安全の動きは？')).toEqual([]);
      none(['えっと…食の安全の動きは？', 'えっと‥緑の基金の補助金は？', '→食の安全の動きは？', '⇒緑の基金の補助金は？']);
      // 時の1字（年・月・日・週・時）は、かなの数や「あの」のあとのふつうの語なので、つながりを作らない
      expect(topicWords('3か月の育児の給付金は？', [])).toBe('育児');
      expect(topicWords('あの日の地震の支援は？', [])).toBe('地震');
      // 1字の語の前にかなや語があっても（「この」「新しい」「若い」、かなまじりの語の「お米」「空き家」）、「の」でつながった話題は、話題にしない（README に書いた限り）
      none(['お米の高騰の動きは？', '空き家の解体の補助金は？', 'わが家の省エネの補助金は？', 'この川の治水の動きは？', '新しい家の省エネの補助金は？', '若い人の就職の支援は？']);
      expect(topicWords('国のAI戦略の動きは？', [])).toBe('AI戦略');
      expect(topicWords('県の半導体の補助金は？', [])).toBe('半導体');
      expect(topicWords('今の半導体の動きは？', [])).toBe('半導体');
      expect(topicWords('市の子育ての支援は？', [])).toBe('');
      // 「の」が2字以上の助詞（「への」「での」）なら、決まった言い回しではない
      expect(topicWords('海への半導体の補助金は？', [])).toBe('半導体');
    });
  });

  it('規則の知らない話題と、制度・動きを聞くことば（「半導体の補助金は？」）：そのことばでサイトの中をさがして当たるときだけ、さがすボタンを先に、一覧を開くボタンを2つめに。画面は動かさない', () => {
    const { model, store, ask } = setupCalls();
    const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY });
    // サイトの中をさがして当たることば（ここでは、決めた語だけ当たるとする）
    const hit = new Set(['半導体', 'パスポート', '物価高対策']);
    const askHit = (q: string) => localAnswer(q, ctx(), w => hit.has(w));
    // 制度や補助金のことなら、名前や説明にそのことばのある制度と受付中の補助金を並べ、無ければそう言う（chat/grants.ts。並べる例は grants.test.ts）
    for (const [q, w] of [
      ['半導体の補助金は？', '半導体'],
      ['物価高対策の給付金は？', '物価高対策'],
      ['中小企業の半導体の補助金は？', '半導体']
    ] as const) {
      const a = askHit(q);
      const lines = a.text.split('\n');
      expect(lines[0], q).toBe(`名前や説明に「${w}」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。`);
      expect(lines.at(-1), q).toBe(`下のボタンで、政策の動きや国の事業を「${w}」でさがせます。`);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'search', query: w }, { kind: 'programs', aud: q.startsWith('中小企業') ? 'biz' : 'all' }]);
      expect(a.actions?.[0]?.label, q).toBe(`「${w}」でさがす`);
    }
    // 手続きのことなら、さがすボタンだけ
    const pass = askHit('パスポートの申請は？');
    expect(pass.text).toBe('この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「パスポート」でさがせます。');
    expect(pass.actions?.map(x => x.run)).toEqual([{ kind: 'search', query: 'パスポート' }, { kind: 'programs', aud: 'all' }]);
    // さがしても当たらない話題のことばでは、空の結果へ連れて行かない：さがさないときと同じ答え（一覧と、その画面）
    for (const q of ['半導体の補助金は？', '中小企業の半導体の補助金は？', '少子化対策の動きは？']) {
      const none = localAnswer(q, ctx(), () => false);
      expect(none.text, q).not.toContain('決まった規則では答えられません');
      expect(localAnswer(q, ctx(), w => w === '別のことば'), q).toEqual(none);
    }
    // 話題のないことば・語の一部は、当たるとしても、さがさないときと同じ答え
    for (const q of ['今週の動きは？', '今月締切の補助金は？', '人気の補助金は？', '補助金の種類は？', '働き方改革の動きは？', '賃上げに関する最近の動きは？', '値上げ対策の動きは？', 'いま受付中の補助金は？', '利用できる補助金は？', '12/5の動きは？', '通年の補助金は？', '審議中の法案は？', '給付金の支給日は？']) {
      expect(localAnswer(q, ctx(), () => true), q).toEqual(localAnswer(q, ctx(), () => false));
    }
    // 話題のことばがなければ、これまでどおり一覧を答える
    expect(ask('いま受付中の補助金は？').action?.run).toEqual({ kind: 'programs', aud: 'all' });
    expect(ask('中小企業が申請できる補助金は？').action?.run).toEqual({ kind: 'programs', aud: 'biz' });
    // 動き：分野のことばがあれば、その分野の動き。ほかの話題は、当たるときだけ、さがすボタンを先に、動きの一覧を2つめに
    const up = setup();
    const upCtx = (): ChatContext => ({ model: up.model, state: up.store.getState(), screen: screenLabel(up.model, up.store.getState()), today: '2026-11-24' });
    const semi = localAnswer('半導体に関する最近の動きは？', upCtx(), w => hit.has(w));
    expect(semi.action).toBeUndefined();
    expect(semi.actions?.map(x => x.run)).toEqual([
      { kind: 'search', query: '半導体' },
      { kind: 'updates', type: 'all', theme: 'all' }
    ]);
    expect(localAnswer('社会保障に関係する最近の動きは？', upCtx(), () => true).action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'social' });
    expect(localAnswer('最近の動きは？', upCtx(), () => true).action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
    // 予算の名前（介護・消費税）も、分野の動きにならないときは、ほかの話題と同じ（当たれば、その名前でさがす）
    expect(localAnswer('介護の補助金は？', upCtx(), w => w === '介護').actions?.[0]?.run).toEqual({ kind: 'search', query: '介護' });
    expect(localAnswer('消費税に関する最近の動きは？', upCtx(), w => w === '消費税').actions?.[0]?.run).toEqual({ kind: 'search', query: '消費税' });
    // 分野のことばのある動きの質問（介護は社会保障）は、その分野の動き
    expect(localAnswer('介護に関する最近の動きは？', upCtx(), () => true).action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'social' });
  });

  it('当たるかは、さがすの画面と同じさがし方で、画面のデータ（政策の動き・案件・制度と補助金・予算）をさがして決める', () => {
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
    const ask = (items: ReturnType<typeof update>[], q: string) => {
      const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items } });
      const st = new AppStore(model, env).getState();
      return localAnswer(q, { model, state: st, screen: screenLabel(model, st), today: '2026-11-24' });
    };
    const semi = update({ id: 'semi', title: '次世代半導体の量産に向けた支援を決定', summary: '工場の建設を支援する。' });
    expect(ask([semi], '半導体の補助金は？').actions?.[0]?.run).toEqual({ kind: 'search', query: '半導体' });
    // 当たるものがなければ、そう言ってから、一覧の答え（聞かれたことの答えではないので、画面は動かさず、ボタンだけ）。
    // ふだん外す発表（人事・入札など）だけに当たるものは数えない（さがすの画面も、はじめは出さない）
    for (const items of [[], [{ ...semi, noise: true }]]) {
      const a = ask(items, '半導体の補助金は？');
      expect(a.text.split('\n')[0]).toBe('「半導体」ということばは、このサイトのデータには見つかりませんでした。');
      // 聞かれたことに関係のない制度は、並べない。いまの制度の数だけを言う
      expect(a.text).not.toMatch(/^・/m);
      expect(a.text.split('\n')[1]).toMatch(/^制度の一覧で、.*\d+件/);
      expect(a.action).toBeUndefined();
      expect(a.actions?.map(x => x.run)).toEqual([{ kind: 'programs', aud: 'all' }]);
    }
    // 動きの一覧は、見出しの行を重ねない。2つの話題は、両方に当てはまるものが無いと言う
    const other = update({ id: 'o', date: '2026-11-22', title: '検討会を開催' });
    expect(ask([other], '半導体の動きは？').text).toMatch(/^「半導体」ということばは、このサイトのデータには見つかりませんでした。かわりに、最近の動きを並べます。\n・11月22日（日） 検討会を開催（/);
    expect(ask([other], '酪農の後継者の動きは？').text).toMatch(/^「酪農」「後継者」の両方が入ったものは、このサイトのデータには見つかりませんでした。かわりに、/);
    // 並べる動きも無ければ、見つからなかったことだけ
    expect(ask([other], '半導体の法律は？')).toEqual({ text: '「半導体」ということばは、このサイトのデータには見つかりませんでした。' });
  });

  it('「税に関係する動きは？」は、種類が「税」の動き。「私立」「私学」の「私」は、自分のことではない。「年金はいくらもらえる？」に、分野に関係のない一覧を答えない', () => {
    const { ctx } = setup();
    const tax = update({ id: 'tax', date: '2026-11-19', type: 'tax', theme: 'whole', title: '税制改正の要望' });
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [...updates, tax] } });
    const ask = (q: string): ChatReply => localAnswer(q, { ...ctx(), model });
    for (const q of ['税に関係する最近の動きは？', '税の動きは？', '税金のニュースは？']) {
      expect(ask(q).text.split('\n'), q).toEqual(['税の動きです。', '・11月19日（木） 税制改正の要望（税）']);
      expect(ask(q).action?.run, q).toEqual({ kind: 'updates', type: 'tax', theme: 'all' });
    }
    for (const q of ['私立大学の助成は？', '私学助成は？', '私的年金の制度は？']) expect(ask(q).text, q).not.toContain('まだ設定がありません');
    for (const q of ['私が使える制度は？', '私に合う補助金は？', '自分がもらえる給付は？']) expect(ask(q).text, q).toContain('まだ設定がありません');
    const pension = ask('年金はいくらもらえる？');
    expect(pension.text.split('\n').slice(0, 2)).toEqual(['年金を受け取る年齢や金額、手続きは、このサイトの制度の一覧にはありません。', '年金のことは、日本年金機構のページで確かめてください。']);
    expect(pension.action).toBeUndefined();
    expect(pension.actions?.map(x => x.run)).toEqual([{ kind: 'search', query: '年金' }]);
  });

  it('かんたん応答（provider）：話題のことばが画面のデータに当たれば、さがすボタンを先に。大きなデータが読めないときは、調べきれなかったと言って、さがすボタンと一覧の答え', async () => {
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
    const provider = createLocalProvider();
    const ask = (items: ReturnType<typeof update>[], q: string) => {
      const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items } });
      const st = new AppStore(model, env).getState();
      return provider.ask(q, { model, state: st, screen: screenLabel(model, st), today: '2026-11-24' });
    };
    const semi = update({ id: 'semi', title: '次世代半導体の量産に向けた支援を決定' });
    expect((await ask([semi], '半導体の補助金は？')).actions?.map(x => x.run.kind)).toEqual(['search', 'programs']);
    // このテストでは、事業・支出先・国のデータの目録のファイルは読めない：「見つかりませんでした」とは言わない
    const none = await ask([], '半導体の補助金は？');
    expect(none.text).toBe('名前や説明に「半導体」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。\n下のボタンで、政策の動きや国の事業を「半導体」でさがせます。');
    expect(none.action).toBeUndefined();
    expect(none.actions?.map(x => x.run)).toEqual([{ kind: 'search', query: '半導体' }, { kind: 'programs', aud: 'all' }]);
    // どれも読めて、当たらなければ、見つからなかったと言う
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [] } });
    const st = new AppStore(model, env).getState();
    const ctx = { model, state: st, screen: screenLabel(model, st), today: '2026-11-24' };
    const read = createLocalProvider([async () => modelCorpora(model, '2026-11-24').updates!]);
    expect((await read.ask('半導体の補助金は？', ctx)).text.startsWith('「半導体」ということばは、このサイトのデータには見つかりませんでした。\n')).toBe(true);
    // 動きのことも、調べきれなければ、そう言ってから、さがすボタンと動きの一覧
    expect((await ask([semi], '酪農の動きは？')).text.startsWith('「酪農」ということばは、いま調べきれませんでした。かわりに、最近の動きを並べます。\n')).toBe(true);
  });

  describe('かんたん応答（provider）：大きなデータ（事業・支出先・国のデータの目録）の読み込みを待つとき', () => {
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
    const semi = update({ id: 'semi', title: '次世代半導体の量産に向けた支援を決定' });
    const items = (xs: ReturnType<typeof update>[]) => makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: xs } });
    const model = items([]);
    const ctx: ChatContext = { model, state: new AppStore(model, env).getState(), screen: 'ホーム', today: '2026-11-24' };
    const Q = '半導体の補助金は？';
    /** 届かないファイル（止まった通信） */
    const stalled = () => new Promise<never>(() => undefined);

    it('話題のない質問（決まり L・N・C・W・P・F・J で外れたまとまりしかない）は、大きな3種類を読まずに、すぐ一覧で答える', async () => {
      const load = vi.fn(async () => modelCorpora(items([semi]), '2026-11-24').updates!);
      const p = createLocalProvider([load]);
      for (const q of ['補助金の連絡先は？', '法律の番号は？', '65歳以上の給付金は？', '3人目の給付金は？', '翌週の動きは？', '前年の動きは？', '自由に使える給付金は？', '午後の動きは？', 'e-Taxの申請は？', '3分の1の補助金は？', '緑の基金の補助金は？']) {
        expect(await p.ask(q, ctx), q).toEqual(localAnswer(q, ctx, () => false));
      }
      expect(load).not.toHaveBeenCalled();
      // 話題のことば（「半導体」）が手元の4種類に当たらなければ、読んでさがす
      expect((await p.ask(Q, ctx)).actions?.[0]?.run).toEqual({ kind: 'search', query: '半導体' });
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('届けば、それでさがした答え（さがすボタンを先に）', async () => {
      // 手元の4種類には当たらず、大きなデータ（ここでは、半導体の発表の入ったもの）に当たる
      expect(localAnswer(Q, ctx).text).toContain('見つかりませんでした');
      const p = createLocalProvider([async () => modelCorpora(items([semi]), '2026-11-24').updates!]);
      expect((await p.ask(Q, ctx)).actions?.map(x => x.run)).toEqual([
        { kind: 'search', query: '半導体' },
        { kind: 'programs', aud: 'all' }
      ]);
    });

    it('届かなければ、LATER_WAIT_MS までで待つのをやめ、調べきれなかったと言って一覧の答え。画面を動かす操作は、ボタンだけにする', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        let got: ChatReply | undefined;
        const p = createLocalProvider([stalled])
          .ask(Q, ctx)
          .then(r => (got = r));
        await vi.advanceTimersByTimeAsync(LATER_WAIT_MS - 1);
        expect(got).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        await p;
        // おくれて届いた答えが、ひとりでに画面を動かさないように：操作は、押したときだけ動くボタン（actions）に
        expect(got).toEqual(localAnswer(Q, ctx, () => null));
        expect(got?.text).toMatch(/^名前や説明に「半導体」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。\n/);
        expect(got?.actions?.map(x => x.run)).toEqual([{ kind: 'search', query: '半導体' }, { kind: 'programs', aud: 'all' }]);
        expect(got?.action).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it('読み込みを待つあいだは、何を待っているかを「いま調べていること」で言う（LATER_NOTE_MS より早く済めば言わない）。答える前と、止めたときに消す', async () => {
      // すぐ届く（一度読んだあと）：1行は出さない。消す知らせ（null）だけ
      const quick: (string | null)[] = [];
      await createLocalProvider([async () => modelCorpora(items([semi]), '2026-11-24').updates!]).ask(Q, ctx, { onActivity: l => quick.push(l) });
      expect(quick).toEqual([null]);
      // 話題のない質問は、大きな3種類を読まないので、何も言わない
      const none: (string | null)[] = [];
      await createLocalProvider([stalled]).ask('補助金の連絡先は？', ctx, { onActivity: l => none.push(l) });
      expect(none).toEqual([]);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        // 届かない：LATER_NOTE_MS たったら1行を出し、待つのをやめて答える前に消す
        const slow: (string | null)[] = [];
        let got: ChatReply | undefined;
        const p = createLocalProvider([stalled])
          .ask(Q, ctx, { onActivity: l => slow.push(l) })
          .then(r => (got = r));
        await vi.advanceTimersByTimeAsync(LATER_NOTE_MS - 1);
        expect(slow).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(slow).toEqual([LATER_NOTE]);
        await vi.advanceTimersByTimeAsync(LATER_WAIT_MS - LATER_NOTE_MS);
        await p;
        expect(slow).toEqual([LATER_NOTE, null]);
        // 答えは、1行を出さないときと同じ（待つ長さを過ぎた答え）
        expect(got).toEqual(localAnswer(Q, ctx, () => null));
        // 待っているあいだに止めた：1行を消して、止めたことにする
        const stoppedAt: (string | null)[] = [];
        const ctl = new AbortController();
        const asked = createLocalProvider([stalled]).ask(Q, ctx, { signal: ctl.signal, onActivity: l => stoppedAt.push(l) });
        const failed = expect(asked).rejects.toMatchObject({ name: 'AbortError' });
        await vi.advanceTimersByTimeAsync(LATER_NOTE_MS);
        ctl.abort();
        await failed;
        expect(stoppedAt).toEqual([LATER_NOTE, null]);
        // 出す前に止めた：あとから1行が出ることはない
        const early: (string | null)[] = [];
        const ctl2 = new AbortController();
        const asked2 = createLocalProvider([stalled]).ask(Q, ctx, { signal: ctl2.signal, onActivity: l => early.push(l) });
        const failed2 = expect(asked2).rejects.toMatchObject({ name: 'AbortError' });
        ctl2.abort();
        await failed2;
        await vi.advanceTimersByTimeAsync(LATER_WAIT_MS);
        expect(early).toEqual([null]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('待っているあいだに止めたら、待つのをやめて止めたこと（AbortError）にする。止めてから聞いても同じ', async () => {
      const p = createLocalProvider([stalled]);
      const ctl = new AbortController();
      const asked = p.ask(Q, ctx, { signal: ctl.signal });
      ctl.abort();
      await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
      await expect(p.ask(Q, ctx, { signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('会話：待っているあいだに「止める」と、「止めました」と書き、送れるようにもどす。画面は動かさない', async () => {
      let hash = 'home';
      const store = new AppStore(model, { ...env, readHash: () => hash, writeHash: v => void (hash = v) });
      const chat = new ChatController(store, createLocalProvider([stalled]), () => true);
      const done = chat.ask(Q);
      await Promise.resolve();
      expect(chat.getState().busy).toBe(true);
      chat.stop();
      await done;
      expect(chat.getState().busy).toBe(false);
      expect(chat.getState().messages.at(-1)).toMatchObject({ role: 'ai', thinking: false, note: { kind: 'stopped' } });
      expect(store.getState().view).toBe('home');
      expect(hash).toBe('home');
    });
  });

  it('制度に使っている国のお金を聞かれたら（「児童手当の予算は？」）、制度の説明で答えず、制度の名前でさがすボタンを先に、その制度を開くボタンを2つめに', () => {
    const { ask } = setup();
    for (const q of ['児童手当の予算は？', '児童手当にいくら使っている？', '児童手当への支出は？', '児童手当にどれくらいかけている？', '児童手当に使われているお金は？']) {
      const a = ask(q);
      expect(a.text, q).toBe('この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「児童手当」でさがせます。');
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([
        { kind: 'search', query: '児童手当' },
        { kind: 'program', id: 'jidou' }
      ]);
    }
    // もらえる額・使い方・対象を聞くのは、制度の答え（前の回と同じ）
    // 「何に使われている？」は、制度の使いみちを聞いている（「に使われ」は、制度の名前のすぐあとのときだけ、国のお金の質問）
    for (const q of ['児童手当はいくら？', '児童手当はいくら出る？', '児童手当はいくら出ますか？', '児童手当はいくら払われる？', '児童手当はいくら払ってもらえる？', '児童手当は何に使う？', '児童手当の対象になる費用は？', '児童手当は何に使われている？', '児童手当はなにに使われている？']) {
      const a = ask(q);
      expect(a.text, q).toMatch(/^児童手当は、/);
      expect(a.action?.run, q).toEqual({ kind: 'program', id: 'jidou' });
    }
  });

  it('名前の制度の、もらえる額・使い方・対象の費用の質問（「出産育児一時金はいくら出ますか？」「持続化補助金を使って広告を出したい」）は、制度の答え', () => {
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${TODAY}T03:00:00Z`) };
    const model = makeModel({ programs: [...ps, program({ id: 'shussan', name: '出産育児一時金', kind: '給付', aud: ['family'], amt: '1児につき50万円' })] });
    const st = new AppStore(model, env).getState();
    const ask = (q: string) => localAnswer(q, { model, state: st, screen: screenLabel(model, st), today: TODAY }, () => true);
    expect(ask('出産育児一時金はいくら出ますか？').text).toMatch(/^出産育児一時金は、[^]*・金額：1児につき50万円/);
    for (const q of ['持続化補助金を使って広告を出したい', '持続化補助金を使ったことがない', '持続化補助金を使った会社は？', '持続化補助金の対象になる費用は？']) {
      const a = ask(q);
      expect(a.text, q).toMatch(/^持続化補助金（テスト）は、/);
      expect(a.actions, q).toBeUndefined();
    }
    // 制度の名前をそのまま書いた、予算の質問は、その名前のまま（かっこの中も）でさがす
    expect(ask('持続化補助金（テスト）の予算は？').actions?.[0]?.run).toEqual({ kind: 'search', query: '持続化補助金（テスト）' });
  });

  it('かんたん応答のボタン：Jグランツの一覧へ切りかえる。さがすは、さがすの画面が書くのと同じアドレス', () => {
    const { store, hash } = setupCalls();
    runViewAction(store, { kind: 'programs', aud: 'jgrants' });
    expect(store.getState()).toMatchObject({ view: 'find', findMode: 'jgrants' });
    runViewAction(store, { kind: 'search', query: ' 半導体  事業 ' });
    expect(hash()).toBe(`search/${plainSearchArg('半導体 事業')}`);
  });

  it('会話：答えられない質問は、画面を動かさず、ボタンを押したときだけ、さがすを開く', async () => {
    const { store, hash } = setupCalls();
    const chat = new ChatController(store, createLocalProvider(), () => true);
    await chat.ask('三菱重工業にいくら払った？');
    expect(store.getState().view).toBe('home');
    expect(hash()).toBe('home');
    const m = chat.getState().messages.at(-1)!;
    expect(m.actions?.map(x => x.label)).toEqual(['「三菱重工業」でさがす']);
    chat.runAction(m.actions![0]!.run);
    expect(store.getState().view).toBe('search');
    expect(hash()).toBe(`search/${plainSearchArg('三菱重工業')}`);
  });
});

describe('答えに付いた操作で、画面を動かす', () => {
  it('流れ図・動き・制度・申請の準備を開く', () => {
    const { store } = setup();
    runViewAction(store, { kind: 'flow', id: 'defense', drill: true });
    // 使いみちのページ（内訳も、そこに並ぶ）
    expect(store.getState()).toMatchObject({ view: 'flow', arg: 'defense' });
    runViewAction(store, { kind: 'updates', type: 'law', theme: 'social' });
    expect(store.getState()).toMatchObject({ view: 'updates', upType: 'law', upTheme: 'social' });
    runViewAction(store, { kind: 'update', id: 'curated:bgata' });
    expect(store.getState()).toMatchObject({ view: 'updates', upType: 'all', openUp: 'curated:bgata' });
    runViewAction(store, { kind: 'programs', aud: 'biz' });
    expect(store.getState()).toMatchObject({ view: 'find', aud: 'biz', findMode: 'all' });
    runViewAction(store, { kind: 'view', view: 'me' });
    expect(store.getState().view).toBe('me');
    runViewAction(store, { kind: 'apply', id: 'jidou' });
    expect(store.getState()).toMatchObject({ view: 'apply', applyId: 'jidou' });
  });

  it('「いま見ている画面」の言い方', () => {
    const { store, model } = setup();
    const label = (): string => screenLabel(model, store.getState());
    expect(label()).toBe('ホーム');
    store.selectFlow('defense');
    expect(label()).toBe('お金の流れ › 防衛');
    store.selectFlow('f-equip');
    expect(label()).toBe('お金の流れ › 防衛 › 装備品の購入・開発');
    store.openUpdate('curated:bgata');
    expect(label()).toBe('政策の動き › B型肝炎の給付金、請求できる期限を延ばす改正法が公布');
    store.showPrograms('biz');
    expect(label()).toBe('制度をさがす › 事業者・中小企業');
    store.setFindMode('jgrants');
    expect(label()).toBe('制度をさがす › 受付中の補助金');
    store.usePreset('person');
    expect(label()).toBe('制度をさがす › あなたに合う制度');
    store.startApply('jidou');
    expect(label()).toBe('申請の準備 › 児童手当');
    store.go('about');
    expect(label()).toBe('このサイトについて');
  });
});

describe('会話の進行', () => {
  it('質問すると、画面を動かしてから答えを出す。入力欄は空にする', async () => {
    const { store } = setup();
    const chat = new ChatController(store, createLocalProvider(), () => true);
    expect(chat.provider.modeLabel).toBe(CHAT_MODE_LABEL);
    expect(chat.getState().messages).toHaveLength(1);
    chat.setInput('防衛費は何に使われているの？');
    await chat.ask(chat.getState().input);
    const st = chat.getState();
    expect(st.busy).toBe(false);
    expect(st.input).toBe('');
    expect(st.messages.map(m => m.role)).toEqual(['ai', 'user', 'ai']);
    const last = st.messages[2]!;
    expect(last.thinking).toBe(false);
    expect(last.text).toContain('防衛関係費は9.0兆円');
    expect(last.action?.label).toBe('お金の流れ › 防衛 を表示');
    expect(last.figure?.items).toHaveLength(4);
    expect(store.getState()).toMatchObject({ view: 'flow', arg: 'defense', dock: true });
  });

  it('空の質問や、答えている途中の質問は受け付けない', async () => {
    const { store } = setup();
    const chat = new ChatController(store, createLocalProvider(), () => true);
    await chat.ask('   ');
    expect(chat.getState().messages).toHaveLength(1);
    const first = chat.ask('いちばん大きい支出は？');
    await chat.ask('税収はどこから来ている？');
    await first;
    expect(chat.getState().messages).toHaveLength(3);
  });

  it('少しずつ届く答え（サーバーの provider を想定）は、届いたところまで表示する。止めたら、そこで終える', async () => {
    const { store } = setup();
    let release: (() => void) | undefined;
    const slow: ChatProvider = {
      modeLabel: 'テスト',
      footnote: '',
      ask: (_q, _ctx, options) =>
        new Promise((_resolve, reject) => {
          options?.onText?.('途中まで');
          release = () => reject(new Error('aborted'));
          options?.signal?.addEventListener('abort', () => release?.());
        })
    };
    const chat = new ChatController(store, slow, () => true);
    const done = chat.ask('なにか');
    await Promise.resolve();
    expect(chat.getState().busy).toBe(true);
    // 届いた文は、次の1こまで出す
    await vi.waitFor(() => expect(chat.getState().messages[2]).toMatchObject({ text: '途中まで', thinking: false }));
    chat.stop();
    await done;
    expect(chat.getState().busy).toBe(false);
    // 届いたところまでを残し、止めたことを添える
    expect(chat.getState().messages[2]).toMatchObject({ text: '途中まで', thinking: false, note: { kind: 'stopped', text: '止めました。ここまでの答えです。' } });
  });

  it('答えを取得できなかったときは、そのことを伝える', async () => {
    const { store } = setup();
    const broken: ChatProvider = { modeLabel: '', footnote: '', ask: () => Promise.reject(new Error('down')) };
    const chat = new ChatController(store, broken, () => true);
    await chat.ask('なにか');
    expect(chat.getState().messages[2]).toMatchObject({ text: '', thinking: false, note: { kind: 'error', text: 'うまく答えを取得できませんでした。もう一度お試しください。' } });
    expect(chat.getState().busy).toBe(false);
  });

  it('provider には、画面の状態・いま見ている画面・きょうの日付を渡す（設定を外へ送ってよいかは sendToAi で分かる）', async () => {
    const { store } = setup();
    store.usePreset('person');
    store.setSendToAi(false);
    let seen: ChatContext | null = null;
    const spy: ChatProvider = {
      modeLabel: '',
      footnote: '',
      ask: (_q, ctx) => {
        seen = ctx;
        return Promise.resolve({ text: 'はい' });
      }
    };
    await new ChatController(store, spy, () => true).ask('なにか');
    const ctx = seen as ChatContext | null;
    expect(ctx?.state.pf.sendToAi).toBe(false);
    expect(ctx?.screen).toBe('ホーム');
    expect(ctx?.today).toBe('2026-11-24');
    // 設定の要約をAIに送るのは、本人がオンにしたときだけ（はじめはオフ）
    expect(applyPreset('person', PF0).sendToAi).toBe(false);
  });
});
