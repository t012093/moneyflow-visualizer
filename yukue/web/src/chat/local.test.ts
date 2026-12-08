import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { AI_PROFILE_NONE, CHAT_MODE_LABEL } from '../content.ts';
import { addDays, dayLabel, monthDay } from '../lib/dates.ts';
import { briefHeading, briefQuestion } from '../lib/home.ts';
import { applyPreset, PF0 } from '../lib/profile.ts';
import { DATA_FILES, LOAD_TEXT } from '../data/load.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel, program, update } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { runViewAction } from './actions.ts';
import { ChatController } from './controller.ts';
import { briefLead, createLocalProvider, localAnswer } from './local.ts';
import { BRIEF_QUESTION, screenLabel, suggestions } from './screen.ts';
import type { ChatContext, ChatProvider } from './types.ts';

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
    expect(a.text).toContain('防衛関係費は9.0兆円で、一般会計の7.3%にあたります。');
    expect(a.text).toContain('内訳で大きいのは装備品の購入・開発（3.6兆円）と人件・糧食費（2.3兆円）です。');
    // 推移は2017〜2026年度の当初予算（0.1兆円に丸めた値）。最初と最後の値を並べるだけで、差は出さない
    expect(a.text).toContain('当初予算の推移では、2017年度が5.1兆円、2026年度が9.0兆円です。');
    expect(a.text).not.toMatch(/年で/);
    // このテストのデータには正確な金額（exact）がないので、前年度からの増減も言わない
    expect(a.text).not.toContain('前年度');
    expect(a.action).toEqual({ label: 'お金の流れ › 防衛 を表示', run: { kind: 'flow', id: 'defense', drill: true } });
    expect(a.figure?.title).toBe('防衛の内訳');
    expect(a.figure?.items.map(i => i.name)).toEqual(['装備品の購入・開発', '人件・糧食費', '維持整備・弾薬・燃料', '施設・基地対策']);
    expect(a.source).toBe('出典：財務省「令和8年度予算及び財政投融資計画の説明」');
  });

  it('設定の扱いを聞かれたら、マイページと同じことを言う（AIが答えるときだけ、サーバーとAIの提供元に要約を送る）', () => {
    // AIのサーバーにつなぐ作り（ビルドのときにサーバーの場所がある）
    vi.stubEnv('VITE_YUKUE_API', 'https://api.example.org');
    try {
      const a = setup().ask('設定はどう扱われるの？');
      expect(a.text).toContain('この端末に保存されます');
      expect(a.text).toContain('「設定の要約をAIに送る」をオンにしたときだけ、「AIに聞く」でAIが答えるとき、短い要約を質問に添えて、このサイトのサーバーとAIの提供元に送ります。はじめはオフです。');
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
      expect(a.text).toBe(`入れた設定は、この端末に保存されます。合う制度の判定と、申請の下書きに使います。${AI_PROFILE_NONE}`);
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
    expect(rev.action?.run).toEqual({ kind: 'flow', id: 'bond', drill: false });
    const one = ask('消費税は全体のどれくらい？');
    expect(one.text).toContain('消費税は26.7兆円で、一般会計の財源の21.8%です。');
    expect(one.action?.run).toEqual({ kind: 'flow', id: 'consumption', drill: false });
    expect(ask('国の借金の返済にいくら使っている？').action?.run).toEqual({ kind: 'flow', id: 'debt', drill: true });
    // 別名でも見つかる
    expect(ask('公債の発行はどれくらい？').action?.run).toEqual({ kind: 'flow', id: 'bond', drill: false });
  });

  it('きょうの動き：briefing.json のまとめを使い、いつ集めたかをデータの日付で言う', () => {
    const a = setup().ask('きょうの動きをまとめて教えて');
    expect(a.text).toBe('きょう（11月24日）集めた中で、とくに大きな動きは次の1件です。\n・首相が、第2次補正予算を編成するよう指示した。（編成を指示）');
    expect(a.action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
    expect(a.source).toBe('出典：首相官邸');
  });

  it('きょうの動き：まとめがきょうのものでなければ、その日付と何日前かを言い、「けさ」「きょう集めた」とは言わない', () => {
    const { model, store } = setup();
    const later = (today: string) => localAnswer('きょうの動きをまとめて教えて', { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
    const old = later('2026-12-03');
    expect(old.text).toBe('11月24日に集めた中で、とくに大きな動きは次の1件です。9日前のまとめで、きょうの分ではありません。\n・首相が、第2次補正予算を編成するよう指示した。（編成を指示）');
    expect(old.text).not.toMatch(/けさ|今朝|きょう集め|きょう（/);
    expect(later('2026-11-25').text).toMatch(/^11月24日に集めた中で、とくに大きな動きは次の1件です。1日前のまとめで、きょうの分ではありません。/);
    // 年がちがえば年も書く
    expect(later('2027-01-05').text).toMatch(/^2026年11月24日に集めた中で、/);
  });

  it('質問の例のまとめの聞き方（「きょうの」と言わない）も、まとめで答える', () => {
    const a = setup().ask(BRIEF_QUESTION);
    expect(BRIEF_QUESTION).not.toMatch(/きょう|今日|けさ|今朝/);
    expect(a.text).toMatch(/^きょう（11月24日）集めた中で、とくに大きな動きは次の1件です。/);
    expect(a.action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
  });

  it('ホームの「このまとめについて聞く」の質問（briefQuestion：見出しと同じ日の言い方）は、どの形でも日付つきのまとめで答える', () => {
    const { model, store } = setup();
    const askOn = (m: typeof model, q: string, today: string) => localAnswer(q, { model: m, state: store.getState(), screen: screenLabel(m, store.getState()), today });
    const item = '\n・首相が、第2次補正予算を編成するよう指示した。（編成を指示）';
    const cases: [today: string, heading: string, lead: string][] = [
      ['2026-11-24', 'きょうの動き', 'きょう（11月24日）集めた中で、とくに大きな動きは次の1件です。'],
      ['2026-11-25', 'きのうの動き', '11月24日に集めた中で、とくに大きな動きは次の1件です。1日前のまとめで、きょうの分ではありません。'],
      ['2026-12-03', '11月24日の動き', '11月24日に集めた中で、とくに大きな動きは次の1件です。9日前のまとめで、きょうの分ではありません。']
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
      expect(q).toBe(`${monthDay(day)}の動きをまとめて教えて`);
      const a = askOn({ ...m, data: { ...m.data, briefing: { ...briefing, date: day } } }, q, today);
      expect(a.text, q).toMatch(new RegExp(`^${dayLabel(day, today)}に集めた中で、とくに大きな動きは次の1件です。3日前のまとめで、きょうの分ではありません。\\n・`));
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
      expect(first, late).toBe(late === 'waiting' ? '動きのまとめは、まだ読み込んでいるところです（読み込めたら、もう一度聞いてください）。' : '動きのまとめを読み込めませんでした（下のボタンで、もう一度読み込めます）。');
      expect(second, late).toMatch(/^11月24日までの1週間に発表された動きのうち、とくに大きなものは次の\d件です。$/);
      expect(a.text, late).not.toMatch(/集めた中で/);
      // 届いたときに動くのは、ふだんと同じ「政策の動きを表示」。読めなかったときは、その下に、まとめだけを読み直すボタン
      expect(a.action?.run, late).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
      expect(a.actions, late).toEqual(late === 'failed' ? [{ label: '動きのまとめをもう一度読み込む', run: { kind: 'retry', file: 'briefing' } }] : undefined);
    }
    // まだ集めていない（置かれていない）ときは、ふだんどおり何も言わない
    const absent = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates }, briefing: null, missing: [{ path: DATA_FILES.briefing, kind: 'absent', reason: '' }] });
    const st = new AppStore(absent, { readHash: () => 'home', writeHash: () => {}, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') });
    expect(localAnswer('きょうの動きをまとめて教えて', { model: absent, state: st.getState(), screen: '', today: '2026-11-24' }).text).toMatch(/^11月24日までの1週間に/);
  });

  it('まとめのはじめの文（briefLead）：まとめの日付・日付がないとき・まとめが使えず直近1週間から選んだとき', () => {
    const tops = [{ update: { id: 'curated:hosei2', date: '2026-11-24' } }];
    // 日付の欄がなければ、作った時刻の日本時間の日（2026-11-24T22:39Z は 11月25日）
    expect(briefLead({ ...briefing, date: '', generatedAt: '2026-11-24T22:39:28Z' }, tops, '2026-11-25')).toBe('きょう（11月25日）集めた中で、とくに大きな動きは次の1件です。');
    // どちらも読めなければ、日付を言わない
    expect(briefLead({ ...briefing, date: '', generatedAt: '' }, tops, '2026-11-25')).toBe('いちばん新しいまとめでは、とくに大きな動きは次の1件です。');
    // まとめの項目が一覧になく、直近1週間の動きから選んだとき：いちばん新しい動きの日付まで
    const fallback = [{ update: { id: 'a', date: '2026-11-20' } }, { update: { id: 'b', date: '2026-11-22' } }];
    expect(briefLead(briefing, fallback, '2026-12-03')).toBe('11月22日までの1週間に発表された動きのうち、とくに大きなものは次の2件です。');
    expect(briefLead(null, fallback, '2026-12-03')).toBe('11月22日までの1週間に発表された動きのうち、とくに大きなものは次の2件です。');
  });

  it('最近の動き：分野や「成立した法律」で絞る。段階のない発表は、種類だけ添える', () => {
    const { ask } = setup();
    const laws = ask('最近、成立した法律は？');
    expect(laws.text).toBe('最近、成立・公布された法律です。\n・11/20 B型肝炎の給付金、請求できる期限を延ばす改正法が公布（法律・公布）');
    expect(laws.action?.run).toEqual({ kind: 'updates', type: 'law', theme: 'all' });
    const social = ask('社会保障に関係する最近の動きは？');
    expect(social.text).toBe(
      '社会保障に関係する動きです。\n・11/21 年金の検討会を開催（発表）\n・11/20 B型肝炎の給付金、請求できる期限を延ばす改正法が公布（法律・公布）'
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

  it('段階のない制度の発表（題と説明に段階を言うことばが無いもの。収集の規則は段階を付けない）：種類だけ添え、「いまの段階は」と言わない', () => {
    const items = [
      update({ id: 'mof:kokko', date: '2026-11-23', type: 'system', theme: 'whole', importance: 45, title: '国庫の状況報告書（財務省調査）', ministry: '財務省' }),
      update({ id: 'kakugi:toshi', date: '2026-11-23', type: 'system', theme: 'other', importance: 63, title: '都市再生基本方針の一部変更について', summary: '11月23日の閣議で決定。', stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '閣議決定' } })
    ];
    const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items } });
    const store = new AppStore(model, env);
    const ask = (q: string) => localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: '2026-11-24' });
    expect(ask('最近の動きは？').text).toBe('最近の動きです。\n・11/23 都市再生基本方針の一部変更について（制度・閣議決定）\n・11/23 国庫の状況報告書（財務省調査）（制度）');
    expect(ask('「国庫の状況報告書（財務省調査）」をわかりやすく説明して').text).toBe('国庫の状況報告書（財務省調査）');
    expect(ask('「都市再生基本方針の一部変更について」をわかりやすく説明して').text).toBe('11月23日の閣議で決定。\nいまの段階は「閣議決定」です。');
  });

  it('制度：立場で絞る。「題」で聞かれたら、その制度を答える', () => {
    const { ask } = setup();
    const family = ask('子育て世帯が使える制度は？');
    expect(family.text).toContain('子育て世帯が使える制度は3件あります。');
    expect(family.action?.run).toEqual({ kind: 'programs', aud: 'family' });
    expect(ask('中小企業が申請できる補助金は？').action?.run).toEqual({ kind: 'programs', aud: 'biz' });
    expect(ask('NPOが使える助成は？').action?.run).toEqual({ kind: 'programs', aud: 'npo' });
    const one = ask('「児童手当」の対象になる条件を教えて');
    expect(one.text).toContain('児童手当は、');
    expect(one.action?.run).toEqual({ kind: 'programs', aud: 'family' });
    const apply = ask('「児童手当」の申請で気をつけることは？');
    expect(apply.text).toContain('児童手当の提出先は、市区町村です。');
    expect(apply.action).toEqual({ label: '申請の準備を開く', run: { kind: 'apply', id: 'jidou' } });
  });

  it('制度の答え：締切や、先に済ませる手順の期限を過ぎたら「受付中」と言わない（「制度をさがす」のカードと同じことば）', () => {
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
    // 期限の前：データの文のまま。データの文が手順の期限を言っていないので、何がいつまでかを足す（カードの札と同じことば）
    expect(ask('中小企業が申請できる補助金は？', '2026-12-03').text).toContain('・テスト用の補助金：上限50万円（受付中 ・ 2026年12月15日 17時まで）。書類の発行依頼は12月4日まで（あと1日）\n');
    expect(ask('中小企業が申請できる補助金は？', '2026-12-04').text).toContain('・テスト用の補助金：上限50万円（受付中 ・ 2026年12月15日 17時まで）。書類の発行依頼は、きょう（12月4日）まで\n');
    expect(ask('「テスト用の補助金」について教えて', '2026-12-03').text).toContain('担当は中小企業庁、いまの状態は「受付中 ・ 2026年12月15日 17時まで」です。書類の発行依頼は12月4日まで（あと1日）です。\n');
    expect(ask('「テスト用の補助金」について教えて', '2026-12-04').text).toContain('担当は中小企業庁、いまの状態は「受付中 ・ 2026年12月15日 17時まで」です。書類の発行依頼は、きょう（12月4日）までです。\n');
    expect(ask('「テスト用の補助金」の申請で気をつけることは？', '2026-12-04').text).toMatch(/^書類の発行依頼は、きょう（12月4日）までです。\nテスト用の補助金の提出先は、電子申請です。/);
    // 手順の期限を過ぎた：済ませた人だけ
    const cut = ask('中小企業が申請できる補助金は？', '2026-12-05').text;
    expect(cut).toContain('・テスト用の補助金：上限50万円（依頼済みの人だけ）');
    expect(cut).not.toContain('受付中');
    const one = ask('「テスト用の補助金」について教えて', '2026-12-05').text;
    expect(one).toContain('担当は中小企業庁です。書類の発行依頼は12月4日で締め切られました。すでに依頼した人だけが、2026年12月15日 17時まで申請できます。');
    expect(one).not.toContain('受付中');
    expect(ask('「テスト用の補助金」の申請で気をつけることは？', '2026-12-05').text).toMatch(/^書類の発行依頼は12月4日で締め切られました。すでに依頼した人だけが、2026年12月15日 17時まで申請できます。\nテスト用の補助金の提出先は、電子申請です。/);
    // 締切を過ぎた
    const past = ask('中小企業が申請できる補助金は？', '2026-12-16').text;
    expect(past).toContain('・テスト用の補助金：上限50万円（締切を過ぎました）');
    expect(past).not.toContain('受付中');
    expect(ask('「テスト用の補助金」について教えて', '2026-12-16').text).toContain('担当は中小企業庁です。締切（2026年12月15日 17時）を過ぎました。次の受付は、公式ページで確かめてください。');
    expect(ask('「テスト用の補助金」の申請で気をつけることは？', '2026-12-16').text).toMatch(/^締切（2026年12月15日 17時）を過ぎました。次の受付は、公式ページで確かめてください。\nテスト用の補助金の提出先/);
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
      expect(list).toContain(`・小規模事業者持続化補助金（一般型 通常枠）第20回：上限 50万円（${jizoku.statusText}）\n`);
      expect(days(list)).toBe(1);
      const one = ask('「小規模事業者持続化補助金（一般型 通常枠）第20回」について教えて', today);
      expect(one).toContain(`いまの状態は「${jizoku.statusText}」です。\n`);
      expect(days(one)).toBe(1);
    }
    // 申請の答えは受付の文を出さないので、手順の期限を先に言う
    expect(ask('「小規模事業者持続化補助金（一般型 通常枠）第20回」の申請で気をつけることは？', '2026-12-03')).toMatch(
      /^事業支援計画書（様式4）の発行依頼は12月4日まで（あと1日）です。\n小規模事業者持続化補助金（一般型 通常枠）第20回の提出先は、/
    );
    // 期限を過ぎたら、カードと同じことば（あと何日、は言わない）
    const cut = ask('中小企業が申請できる補助金は？', '2026-12-05');
    expect(cut).toContain('・小規模事業者持続化補助金（一般型 通常枠）第20回：上限 50万円（依頼済みの人だけ）\n');
    expect(cut).not.toContain('あと');
  });

  it('申請の答え：提出先の案内が手順の期限の日をすでに言っていれば（持続化補助金のいまのデータ）、日付を先にくり返さない', () => {
    // yukue/data/programs/curated.json の jizoku-tsujo と同じ受付の文・期限・提出先の案内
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
    expect(ask('2026-12-05')).toMatch(/^事業支援計画書（様式4）の発行依頼は12月4日で締め切られました。すでに依頼した人だけが、2026年12月15日 17時まで申請できます。\n/);
  });

  it('「申請の準備」の画面で制度をえらんでいないときは、ほかの制度の申請のしかたを答えない', () => {
    const { store, model } = setup('apply');
    expect(store.getState().view).toBe('apply');
    expect(screenLabel(model, store.getState())).toBe('申請の準備');
    expect(suggestions(model, store.getState(), '2026-11-24')).toEqual(['私に合う制度は？']);
    const a = localAnswer('申請に必要な書類は？', { model, state: store.getState(), screen: '申請の準備', today: '2026-11-24' });
    expect(a.text).not.toContain('の提出先は、');
  });

  it('私に合う制度：設定がなければマイページへ。あれば、合う制度を理由つきで', () => {
    const { ask, store } = setup();
    expect(ask('私に合う制度は？').action).toEqual({ label: 'マイページを開く', run: { kind: 'view', view: 'me' } });
    store.usePreset('person');
    const a = ask('私に合う制度は？');
    expect(a.text).toContain('いまの設定（個人 ・ 東京都 ・ 子ども：小・中学生 ・ 会社員・公務員）に合いそうな制度は4件です。');
    expect(a.text).toContain('・児童手当：対象の可能性が高い（高校生年代までの子どもがいる）');
    expect(a.action).toEqual({ label: 'あなたに合う制度を表示', run: { kind: 'programs', aud: 'all', matched: true } });
  });

  it('情報の扱い、答えられない質問', () => {
    const { ask } = setup();
    expect(ask('入れた情報は何に使われるの？').action?.run).toEqual({ kind: 'view', view: 'me' });
    const other = ask('こんにちは');
    expect(other.text).toContain('かんたん応答は、決まった規則で、このサイトのデータから答えます。');
    expect(other.text).toContain('令和8年度一般会計のお金の流れ（財源・使いみち・その内訳と推移）、最近の政策の動き、制度の一覧、ウォッチの案件についてです。');
    expect(other.text).not.toMatch(/試作|サンプル/);
    expect(other.action).toBeUndefined();
  });

  it('申請の準備の画面では、その制度のそろえるものを答える', () => {
    const { ask, store } = setup();
    store.startApply('jidou');
    const a = ask('提出のしかたは？');
    expect(a.text).toContain('・本人確認書類');
    expect(a.action?.run).toEqual({ kind: 'apply', id: 'jidou' });
  });

  it('画面ごとの質問の例は、どれも答えと画面の動きが返る', () => {
    const { store, model, ask } = setup();
    const views = ['home', 'flow', 'updates', 'find', 'me', 'apply', 'connect', 'about'] as const;
    for (const v of views) {
      store.go(v);
      const qs = suggestions(model, store.getState());
      expect(qs.length).toBeGreaterThan(0);
      for (const q of qs) {
        const a = ask(q);
        expect(a.text.length, q).toBeGreaterThan(10);
        expect(a.action, q).toBeDefined();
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
    const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items }, briefing: brief });
    const store = new AppStore(model, env);
    return localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
  }

  it('「題」で聞かれた動き：公募の、きょうの状態を先に。締切を過ぎたら「公募中」と言わず、終わったことと、その日', () => {
    const q = '「中小企業の設備の補助金」をわかりやすく説明して';
    const rest = '［AI要約］AIが書いた要約。\n・何が変わる：AIが書いた要点。\n・だれに関係：中小企業。\n・いつから：採択のあと。';
    expect(ask(q, '2026-12-04').text).toBe(`公募は12月11日まで（あと7日）です。\n${rest}`);
    expect(ask(q, '2026-12-11').text).toBe(`公募は、きょう（12月11日）までです。\n${rest}`);
    const over = ask(q, '2026-12-12').text;
    expect(over).toBe(`公募は12月11日で締め切られました。\n${rest}`);
    expect(over).not.toMatch(/公募中|受付中|募集中|いまの段階/);
    // 人・規則が書いた要約には、印を付けない
    expect(ask('「様式の改正案への意見募集」をわかりやすく説明して', '2026-12-04').text).toBe('意見募集は11月30日で締め切られました。\n様式を改める案。');
    // 締切の日付がなければ、状態は言わない（「公募中」とも「段階は公募」とも言わない）
    expect(ask('「締切の書いていない補助金」をわかりやすく説明して', '2026-12-04').text).toBe('締切の日付がない。');
  });

  it('まとめ：AIが書いた行だけに印。公募・意見募集は、きょうの状態と日付', () => {
    expect(ask('きょうの動きをまとめて教えて', '2026-11-24').text).toBe(
      'きょう（11月24日）集めた中で、とくに大きな動きは次の2件です。\n・［AI要約］AIが書いた要約。（公募中・12月11日まで）\n・様式の改正案への意見募集（意見募集中・11月30日まで）'
    );
    const later = ask('まとめて教えて', '2026-12-04').text;
    expect(later).toContain('\n・［AI要約］AIが書いた要約。（公募中・12月11日まで）\n・様式の改正案への意見募集（意見募集は11月30日で終了）');
    expect(later).not.toContain('意見募集中');
  });

  it('最近の動き：AIが書いた題に印。締切を過ぎた公募・意見募集は「終了」', () => {
    expect(ask('最近の動きは？', '2026-12-12').text).toBe(
      '最近の動きです。\n・11/24 ［AI要約］中小企業の設備の補助金（補助金・公募は12月11日で終了）\n・11/23 様式の改正案への意見募集（制度・意見募集は11月30日で終了）\n・11/22 締切の書いていない補助金（補助金・公募）'
    );
  });

  it('使いみちの答えの「関連する最近の動き」も、同じ印と状態', () => {
    const a = ask('産業・エネルギーの内訳を見せて', '2026-12-12').text;
    expect(a).toContain('関連する最近の動きは［AI要約］「中小企業の設備の補助金」（公募は12月11日で終了）です。');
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
    expect(ask(q, '2026-12-03').text).toBe('公募は12月15日まで（あと12日）です。事業支援計画書（様式4）の発行依頼は12月4日まで（あと1日）です。\n創業した事業者の販路開拓を補助する。');
    expect(ask(q, '2026-12-04').text).toMatch(/^公募は12月15日まで（あと11日）です。事業支援計画書（様式4）の発行依頼は、きょう（12月4日）までです。\n/);
  });

  it('次の日：「公募中」だけでは言わない。締め切られたことと、依頼した人だけが申請できること（制度をさがすと同じことば）', () => {
    expect(ask(q, '2026-12-05').text).toBe('公募は12月15日まで（あと10日）です。事業支援計画書（様式4）の発行依頼は12月4日で締め切られました。すでに依頼した人だけが申請できます。\n創業した事業者の販路開拓を補助する。');
    expect(ask('最近の動きは？', '2026-12-05').text).toContain('・11/20 持続化補助金（創業型）第4回の公募（補助金・公募中・12月15日まで・依頼済みの人だけ）');
  });

  it('ほかの回の公募（締切がちがう）は、同じJグランツのページや制度のページにリンクしていても、この制度の期限を言わない', () => {
    const next = update({ id: 'curated:jizoku5', date: '2026-11-21', type: 'grant', theme: 'industry', importance: 80, sourceId: 'curated', enriched: 'curated', title: '持続化補助金（創業型）第5回の公募', summary: '次の回。', stage: GRANT, deadline: '2027-02-27', links: [{ name: 'Jグランツ', url: JG }] });
    for (const day of ['2026-12-03', '2026-12-05']) {
      const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${day}T03:00:00Z`) };
      const model = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [u, next] }, programs: [prog] });
      const st = new AppStore(model, env).getState();
      const a = localAnswer('「持続化補助金（創業型）第5回の公募」をわかりやすく説明して', { model, state: st, screen: screenLabel(model, st), today: day });
      expect(a.text, day).toMatch(/^公募は2027年2月27日まで（あと\d+日）です。\n次の回。$/);
    }
  });
});

describe('答えに付いた操作で、画面を動かす', () => {
  it('流れ図・動き・制度・申請の準備を開く', () => {
    const { store } = setup();
    runViewAction(store, { kind: 'flow', id: 'defense', drill: true });
    // 内訳の図で、いちばん大きい内訳をえらぶ（アドレスも #flow/内訳）
    expect(store.getState()).toMatchObject({ view: 'flow', path: ['defense'], sel: 'f-equip', arg: 'f-equip' });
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
    store.drill('defense');
    expect(label()).toBe('お金の流れ › 防衛');
    store.selectNode('f-equip');
    expect(label()).toBe('お金の流れ › 防衛 › 装備品の購入・開発');
    store.openUpdate('curated:bgata');
    expect(label()).toBe('政策の動き › B型肝炎の給付金、請求できる期限を延ばす改正法が公布');
    store.showPrograms('biz');
    expect(label()).toBe('制度をさがす › 事業者・中小企業');
    store.setFindMode('jgrants');
    expect(label()).toBe('制度をさがす › 受付中の補助金（Jグランツ）');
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
    expect(store.getState()).toMatchObject({ view: 'flow', path: ['defense'], dock: true });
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
