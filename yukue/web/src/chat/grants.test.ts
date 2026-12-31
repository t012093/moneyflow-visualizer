import { describe, expect, it } from 'vitest';
import { PREFS } from '../content.ts';
import { DATA_FILES, LOAD_TEXT } from '../data/load.ts';
import { makeModel, jgrant, program } from '../test/fixtures.ts';
import { acts, ask, ctxOf, model, open, today } from '../test/realData.ts';
import { filterJGrants, nearArea } from '../lib/jgrants.ts';
import { AppStore } from '../state/store.ts';
import { runViewAction } from './actions.ts';
import { findGrants, grantNote, ownGrants, prefNote, prefOf, prefShort, topicParts, withoutPref } from './grants.ts';
import { localAnswer } from './local.ts';
import type { ChatContext, ChatReply } from './types.ts';

/** 受付中の補助金（Jグランツ）を、ことばと都道府県でさがす答え（chat/grants.ts と、local.ts の ansTopic）。文は作ったデータで、数と並びは実際のデータでも確かめる */
const DAY = '2026-12-03';
const grants = [
  jgrant({ id: 'sakai', title: '【堺市】太陽光発電設備の補助金', area: '大阪府', end: '2027-02-26' }),
  jgrant({ id: 'panel', title: '太陽光パネルのリサイクル設備の補助金', area: '全国', end: '2027-01-15', maxAmount: 5000000 }),
  jgrant({ id: 'tokyo', title: '観光の新しい体験の補助金', area: '東京都', end: '2026-12-10' }),
  jgrant({ id: 'kyoto', title: '京都市の企業立地の補助金', area: '全国', end: '2027-03-31' }),
  jgrant({ id: 'car', title: '電気自動車の充電設備の補助金', area: '福井県', end: null }),
  jgrant({ id: 'soon', title: '介護ロボットの補助金', area: '東京都', start: '2026-12-20', end: '2027-01-31' }),
  jgrant({ id: 'over', title: '太陽光の補助金（終わった回）', area: '全国', end: '2026-12-01' }),
  jgrant({ id: 'after', title: '太陽光の補助金の実績報告', area: '全国', end: '2027-03-31', procedure: true })
];
const made = (over: Parameters<typeof makeModel>[0] = {}): ChatContext => {
  const m = makeModel({ jgrants: { generatedAt: `${DAY}T00:00:00.000Z`, items: grants }, ...over });
  const store = new AppStore(m, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${DAY}T03:00:00Z`) });
  return { model: m, state: store.getState(), screen: '', today: DAY };
};
const ctx = made();
const reply = (q: string, c = ctx, found: boolean | null = false): ChatReply => localAnswer(q, c, () => found);
const lines = (a: ChatReply): string[] => a.text.split('\n');
const idsOf = (q: string, c = ctx): string[] => findGrants(q, c)?.list.map(g => g.id) ?? [];

describe('都道府県の名前とことばの読み分け', () => {
  it('「東京」「東京都」「大阪府堺市」。「北海」「東」は都道府県ではない', () => {
    for (const p of PREFS) {
      expect(prefOf(p)).toBe(p);
      expect(prefOf(prefShort(p)), p).toBe(p);
      expect(withoutPref(p), p).toBe(p);
      expect(withoutPref(`${p}中央市`), p).toBe('中央市');
    }
    for (const w of ['北海', '東', '都', '京都市', '大阪府堺市', '']) expect(prefOf(w), w).toBe('');
    expect(withoutPref('堺市')).toBe('堺市');
  });
  it('空白で分ける。英字のことばどうしは、ひとつの名前（「Go To」）', () => {
    expect(topicParts('大阪 観光')).toEqual(['大阪', '観光']);
    expect(topicParts('Go To')).toEqual(['Go To']);
    expect(topicParts('DX 介護')).toEqual(['DX', '介護']);
    expect(topicParts('')).toEqual([]);
  });
});

describe('受付中の補助金を、ことばと都道府県でさがす（作ったデータ）', () => {
  it('名前にことばがある、受付中と受付前のものだけ。締切を過ぎたもの・新しく申し込めない窓口は入れない。締切の近い順', () => {
    expect(idsOf('太陽光')).toEqual(['panel', 'sakai']);
    expect(findGrants('太陽光', ctx)).toMatchObject({ said: ['太陽光'], words: '太陽光', pref: '' });
    expect(idsOf('介護')).toEqual(['soon']);
    expect(idsOf('半導体')).toEqual([]);
  });
  it('都道府県を言えば、そこと全国が対象のもの。「大阪府堺市」は、大阪府の「堺市」', () => {
    expect(idsOf('大阪')).toEqual(['panel', 'sakai', 'kyoto']);
    expect(findGrants('大阪', ctx)).toMatchObject({ said: [], words: '', pref: '大阪府' });
    expect(findGrants('大阪府堺市', ctx)).toMatchObject({ said: ['堺市'], words: '堺市', pref: '大阪府' });
    expect(idsOf('大阪府堺市')).toEqual(['sakai']);
    expect(idsOf('大阪 観光')).toEqual([]);
    expect(idsOf('東京都 観光')).toEqual(['tokyo']);
  });
  it('ふだんのことばは、補助金の名前の書き方に直す。終わりの広いことばは、そのままで無いときだけ外す', () => {
    expect(findGrants('EV', ctx)).toMatchObject({ said: ['EV'], words: '電気自動車' });
    expect(idsOf('EV')).toEqual(['car']);
    expect(findGrants('太陽光パネル', ctx)!.words).toBe('太陽光');
    expect(findGrants('観光業者', ctx)).toMatchObject({ words: '観光' });
    // 外しても当たらなければ、もとのことばのまま
    expect(findGrants('半導体関連', ctx)).toMatchObject({ said: ['半導体関連'], words: '半導体関連', list: [] });
    // 1字のことばではさがさない（「車」「農」は、ほかのことばの一部に当たる）
    expect(findGrants('車', ctx)).toBeNull();
  });
  it('「省エネ補助金」のようにつづけて書いたことばは、その名前のものが無ければ、補助金のことばを外す。「東京都補助金」は「東京都の補助金」と同じ', () => {
    expect(findGrants('太陽光補助金', ctx)).toMatchObject({ said: ['太陽光'], words: '太陽光', seek: '太陽光' });
    expect(findGrants('EV助成金', ctx)).toMatchObject({ said: ['EV'], words: '電気自動車' });
    expect(findGrants('半導体支援金', ctx)).toMatchObject({ said: ['半導体'], seek: '半導体', list: [] });
    expect(findGrants('東京都補助金', ctx)).toMatchObject({ said: [], pref: '東京都' });
    expect(findGrants('大阪 観光補助金', ctx)).toMatchObject({ said: ['観光'], pref: '大阪府', seek: '大阪 観光' });
    // その名前のものがあれば、そのまま。「給付金」は、べつの制度の名前なので外さない
    const named = made({ jgrants: { generatedAt: '', items: [...grants, jgrant({ id: 'named', title: '川越市観光補助金', end: '2027-01-31' })] } });
    expect(findGrants('観光補助金', named)!.list.map(g => g.id)).toEqual(['named']);
    expect(findGrants('持続化給付金', ctx)!.said).toEqual(['持続化給付金']);
  });
  it('3字までのカタカナのことばは、長いカタカナ語の一部にだけ当たっていれば、無いとする（「レジ」と「レジリエンス」）', () => {
    const c = made({ jgrants: { generatedAt: '', items: [jgrant({ id: 'a', title: '災害対応・レジリエンス強化の補助金' }), jgrant({ id: 'b', title: 'シャトルバスの補助金' }), jgrant({ id: 'c', title: 'バスケットの補助金' })] } });
    expect(findGrants('レジ', c)!.list).toEqual([]);
    // 「バス」は、「シャトルバス」にあるので、開く一覧（「バス」でしぼったもの）と同じ数
    expect(findGrants('バス', c)!.list.map(g => g.id)).toEqual(['b', 'c']);
    expect(findGrants('レジリエンス', c)!.list.map(g => g.id)).toEqual(['a']);
  });
  it('対象の地域が全国でも、名前で分かるものは、その都道府県のもの。「東京都」の中の「京都」は、京都ではない', () => {
    expect(ownGrants('京都府', ctx).map(g => g.id)).toEqual(['kyoto']);
    expect(ownGrants('東京都', ctx).map(g => g.id)).toEqual(['tokyo', 'soon']);
    expect(ownGrants('沖縄県', ctx)).toEqual([]);
  });
  it('補助金のファイルが、まだ届いていない・読めなかったとき：無いとは言わない', () => {
    const none = { generatedAt: '', items: [] };
    for (const c of [made({ jgrants: none, waiting: [DATA_FILES.jgrants] }), made({ jgrants: none, missing: [{ path: DATA_FILES.jgrants, kind: 'failed', reason: LOAD_TEXT.slow }] })]) {
      expect(findGrants('半導体', c)).toBeNull();
      expect(grantNote(['太陽光'], c)).toBeNull();
      expect(prefNote('大阪府', c)).toBeNull();
      expect(reply('半導体の補助金は？', c).text).not.toMatch(/いまの一覧にはありません/);
    }
  });
});

describe('答えの文とボタン（作ったデータ）', () => {
  it('ことばのある補助金を、締切・地域・上限額といっしょに並べ、おもに事業者向けだと言う。同じことばで絞った一覧を開くボタン', () => {
    const a = reply('太陽光の補助金は？');
    expect(lines(a)).toEqual([
      '受付中の補助金（Jグランツ）で、名前に「太陽光」とあるのは2件です。',
      '・太陽光パネルのリサイクル設備の補助金（全国・上限500万円）：2027年1月15日（金）まで（あと43日）',
      '・【堺市】太陽光発電設備の補助金（大阪府）：2027年2月26日（金）まで（あと85日）',
      'Jグランツの補助金は、おもに事業者や団体向けです。だれが対象かは、それぞれの公式ページで確かめてください。'
    ]);
    expect(a.action).toBeUndefined();
    expect(a.actions).toEqual([
      { label: '受付中の補助金を「太陽光」でしぼって表示', run: { kind: 'programs', aud: 'jgrants', query: '太陽光' } },
      { label: '「太陽光」でさがす', run: { kind: 'search', query: '太陽光' } }
    ]);
    expect(a.sources?.map(s => s.name)).toEqual(['太陽光パネルのリサイクル設備の補助金', '【堺市】太陽光発電設備の補助金']);
  });
  it('受付前のものは、いつからかを言う。締切の書いていないものは、そう言う', () => {
    expect(lines(reply('東京のロボットの補助金は？'))[1]).toBe('・介護ロボットの補助金（東京都）：2027年1月31日（日）まで（あと59日）。受付は12月20日（日）から');
    expect(lines(reply('EVの補助金は？'))[1]).toBe('・電気自動車の充電設備の補助金（福井県）：締切の記載なし');
  });
  it('都道府県だけなら、その地域のものを並べ、全国が対象のものは数だけ。市区町村の名前なら、ほとんど載せていないと先に言う', () => {
    const tokyo = reply('東京都の補助金は？');
    expect(lines(tokyo)[0]).toBe('受付中の補助金（Jグランツ）で、対象の地域か名前に「東京」とあるものは2件です（締切の近い順）。');
    expect(tokyo.text).toContain('\n全国が対象のものは、このほかに2件あります。\n');
    expect(tokyo.text).toContain('都道府県や市区町村の制度は、Jグランツに出ている補助金のほかは、載せていません。');
    expect(tokyo.actions).toEqual([{ label: '東京都の受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants', area: nearArea('東京都') } }]);
    const okinawa = reply('沖縄の補助金は？');
    expect(lines(okinawa).slice(0, 2)).toEqual(['受付中の補助金（Jグランツ）で、対象の地域か名前に「沖縄」とあるものはありません。', '全国が対象のものは、2件あります。']);
    const sakai = reply('大阪府堺市の補助金は？');
    expect(lines(sakai).slice(0, 2)).toEqual(['堺市の制度は、ほとんど載せていません。お住まいの市区町村のページで確かめてください。', '受付中の補助金（Jグランツ）で、名前に「堺市」とある、大阪府か全国が対象のものは1件です。']);
  });
  it('その地域に無ければ、ほかの地域の数。2つのことばの両方では無ければ、片方の数', () => {
    const a = reply('大阪の観光の補助金は？');
    expect(lines(a)).toEqual(['受付中の補助金（Jグランツ）で、名前に「観光」とある、大阪府か全国が対象のものはありません。', 'ほかの地域が対象のものは、1件あります。']);
    const osaka = { label: '大阪府の受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants', area: nearArea('大阪府') } };
    expect(a.actions).toEqual([{ label: '受付中の補助金を「観光」でしぼって表示', run: { kind: 'programs', aud: 'jgrants', query: '観光' } }, osaka]);
    // どの地域にも無ければ、その都道府県の一覧のボタン。さがすボタンは、都道府県といっしょでは当たらないときは、それを外したことばで
    const none = localAnswer('大阪の水車の補助金は？', ctx, w => w === '水車');
    expect(lines(none)).toEqual(['受付中の補助金（Jグランツ）で、名前に「水車」とある、大阪府か全国が対象のものはありません。', '下のボタンで、政策の動きや国の事業を「水車」でさがせます。']);
    expect(none.actions).toEqual([osaka, { label: '「水車」でさがす', run: { kind: 'search', query: '水車' } }]);
    expect(reply('大阪の水車の補助金は？').actions).toEqual([osaka]);
    expect(lines(reply('介護の人手不足への支援は？'))).toEqual(['名前や説明に「介護」と「人手不足」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。', '受付中の補助金（Jグランツ）で、名前に「介護」とあるのは1件です。']);
  });
  it('名前や「使える人」にことばのある制度も並べる。立場を言っていれば、その立場の制度だけ', () => {
    const solar = program({ id: 'solar', name: '家の発電の補助', kind: '補助金', aud: ['person'], who: '家に太陽光パネルを付ける人', scene: '家に太陽光パネルを付けるとき' });
    const c = made({ programs: [solar] });
    const a = reply('太陽光の補助金は？', c);
    expect(lines(a)[0]).toBe('名前や説明に「太陽光」とある制度は、1件です。');
    expect(acts(a).map(x => x.run)).toEqual([
      { kind: 'programs', aud: 'jgrants', query: '太陽光' },
      { kind: 'program', id: 'solar' },
      { kind: 'search', query: '太陽光' }
    ]);
    expect(reply('中小企業の太陽光の補助金は？', c).text).not.toContain('家の発電の補助');
  });
  it('どこにも無ければ、無いと言う。動きや事業に当たれば、さがすボタン。調べきれなければ、さがすボタンは出す', () => {
    for (const found of [true, null]) {
      const a = reply('半導体の補助金は？', ctx, found);
      expect(lines(a)).toEqual(['名前や説明に「半導体」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。', '下のボタンで、政策の動きや国の事業を「半導体」でさがせます。']);
      expect(acts(a).map(x => x.run)).toEqual([{ kind: 'search', query: '半導体' }, { kind: 'programs', aud: 'all' }]);
    }
    expect(lines(reply('半導体の補助金は？'))[0]).toBe('「半導体」ということばは、このサイトのデータには見つかりませんでした。');
  });
});

describe('一覧に載せていないこと・事業の困りごとの答えに添える数（作ったデータ）', () => {
  it('補助金や助成金のことばで聞いていれば、名前にそのことばがある受付中の補助金の数も。都道府県を言っていれば、そこか全国が対象のもの', () => {
    const at = (q: string): string | undefined => lines(reply(q)).find(l => l.includes('Jグランツ'));
    expect(at('介護の補助金は？')).toBe('受付中の補助金（Jグランツ）には、名前に「介護」とあるものが1件あります。おもに事業者や団体向けです。');
    expect(at('東京の介護の補助金は？')).toBe('受付中の補助金（Jグランツ）には、名前に「介護」とある、東京都か全国が対象のものが1件あります。おもに事業者や団体向けです。');
    // 大阪には無い。介護で困っている人には、事業者向けの補助金の数は言わない
    expect(at('大阪の介護の補助金は？')).toBeUndefined();
    expect(at('介護で困っている')).toBeUndefined();
  });
});

describe('実際のデータで：答えの数と並びは、ボタンで開く「受付中の補助金」の一覧と同じ', () => {
  const page = (a: ChatReply): string[] => {
    const run = acts(a).find(x => x.run.kind === 'programs' && x.run.aud === 'jgrants')!.run;
    const store = open();
    runViewAction(store, run);
    const { jgQuery, jgArea, view } = store.getState();
    expect(view).toBe('find');
    return filterJGrants(model.data.jgrants.items, { query: jgQuery, area: jgArea }, today).map(g => g.title);
  };
  const listed = (a: ChatReply): string[] => lines(a).filter(l => l.startsWith('・'));
  it('題に書いてあることば', () => {
    // 漢字・カタカナ2〜4字のことばを、いまの題から取り出して聞く（集め直すと変わる）
    const words = [...new Set(filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today).flatMap(g => g.title.match(/観光|省エネ|太陽光|水素|展示会|人材|研究|医療|防犯|テレワーク/g) ?? []))];
    for (const w of words) {
      const a = ask(`${w}の補助金は？`);
      if (!lines(a)[0]!.startsWith('受付中の補助金（Jグランツ）で、名前に')) continue;
      const titles = page(a);
      expect(lines(a)[0], w).toBe(`受付中の補助金（Jグランツ）で、名前に「${w}」とあるのは${titles.length}件です。`);
      const rows = listed(a);
      expect(rows.length, w).toBe(Math.min(5, titles.length));
      rows.forEach((l, i) => expect(l.startsWith(`・${titles[i]!.slice(0, 60)}`), `${w}：${l}`).toBe(true));
    }
  });
  it('どの都道府県でも：その地域のものと、全国が対象のものの合計が、開く一覧の数', () => {
    for (const p of PREFS) {
      const a = ask(`${p}の補助金は？`);
      const own = ownGrants(p, ctxOf(open())).length;
      const rest = Number(/^全国が対象のものは、(?:このほかに)?(\d+)件あります。$/m.exec(a.text)?.[1] ?? 0);
      expect(own + rest, p).toBe(page(a).length);
      expect(listed(a).length, p).toBe(Math.min(5, own));
      expect(ask(`${prefShort(p)}の補助金は？`).text, p).toBe(a.text);
    }
  });
  it('事業の困りごとでも、都道府県を言っていれば、そこと全国が対象のものの数', () => {
    for (const q of ['愛知県のDXの補助金は？', '沖縄で起業したい', '福岡で販路を広げたい', '東京でレジを買いたい。補助金はある？', '愛知でトラックを買いたい。補助金は？']) {
      const a = ask(q);
      const n = Number(/^受付中の補助金（Jグランツ）で、.*か全国が対象のものは(\d+)件です。$/m.exec(a.text)?.[1] ?? NaN);
      expect(n, `${q}：${a.text}`).toBe(page(a).length);
    }
  });
});
