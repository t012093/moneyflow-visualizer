import { describe, expect, it } from 'vitest';
import { fyLabel } from '../lib/dates.ts';
import { flowPageOf, pageItem, pageLead } from '../lib/flowPage.ts';
import { amountText } from '../lib/format.ts';
import { ask, model, nextBudgetLine, open, today } from '../test/realData.ts';
import { worked } from '../test/worked.ts';
import { flowAsk, landsAsk, landsOnly, paidToAsk, partOnlyAsk, partsAsk, perHeadAsk, recordAsk, spentAsk, trendAsk, whatAsk, whichYearAsk, whyAsk, withoutLands, withoutYears, yearsOnly } from './flowAsk.ts';

const { budget, fy, fmt } = model;
const use = (id: string) => budget.use.find(u => u.id === id)!;
const at = (id: string) => open(id ? `flow/${id}` : 'flow');
const lines = (q: string, id = '', on = today): string[] => ask(q, at(id), on).text.split('\n');
const page = (id: string) => flowPageOf(budget, id)!;
const lead = (id: string): string => {
  const p = page(id);
  return p.kind === 'whole' ? '' : pageLead(p, today);
};
const [FIRST, LAST] = [fy.years[0]!, fy.years.at(-1)!];
const trillions = (v: number): string => amountText({ v });

describe('お金の流れの項目のページを開いたまま、名前を言わずに聞いた質問', () => {
  const READ = [
    ...['これって何？', 'これは何のお金？', 'どういう意味？', 'どんな事業がある？', '中身を教えて', 'わかりやすく教えて', 'これについて教えて', '何が含まれている？', '何に使われているの？'],
    ...['1人あたりいくら？', '国民一人あたりだといくら', '全体の何割？', '国の予算に占める割合は？', 'なんでこんなに多いの？', '増えた理由は？', '増えすぎじゃない？', '来年はいくら？', 'いつの数字？', 'グラフで見せて'],
    ...['去年は？', '令和5年度はいくらだった？', '3年前は？', '過去最大？', 'いちばん多かった年は？', 'いつがいちばん多かった？', '推移は？', '増え続けている？', 'この10年でどう変わった？', '前年比は？', '昔はいくらだった？']
  ];
  const OTHER = ['年金はいつもらえる？', '税金はいくら払う？', '来年の予算はいつ決まる？', '国の借金はいくら？', '使える補助金は？', 'いつ決まる？', '締切はいつ？', '今年の動きは？', '去年成立した法律は？', '10年住んだらもらえる？', '3年前に会社を辞めた', '毎年もらえる？', 'こんにちは', 'なんで？', ''];

  it('額だけを聞く、いちばん短い聞き方も、開いている項目の額。開いていなければ、読み取れない', () => {
    for (const q of ['これはいくら？', 'これっていくら？', 'この予算はいくら？', 'この項目の額は？', '額は？', '全部でいくら？', 'いくらなの？', '何兆円？', 'どれくらいの額？', 'いくら使ってる？', 'いくらかかる？', '合計は？']) {
      expect(flowAsk(q), q).toBe(true);
      for (const id of ['defense', 's-pension', 'income']) expect(lines(q, id), `${id}：${q}`).toEqual(lines('いくら？', id));
      expect(ask(q).text, q).toMatch(/^この質問には、決まった規則では答えられません。/);
    }
    for (const q of ['年金はいくら？', 'いくらもらえる？', 'これを買うといくら？', '合計特殊出生率は？', '何円から払うの？', 'お金がいくらか足りない']) expect(flowAsk(q), q).toBe(false);
  });

  it('項目のことを聞いているものだけを読む', () => {
    for (const q of READ) expect(flowAsk(q), q).toBe(true);
    for (const q of OTHER) expect(flowAsk(q), q).toBe(false);
  });
  it('使いみち・内訳・財源のどのページでも、その項目の額で答える。ほかのことを聞いていれば、開いていないときと同じ', () => {
    for (const [id, says] of [['defense', `${use('defense').long}は`], ['s-pension', '年金は'], ['income', '所得税は'], ['bond', '国債（借金）は']] as const) {
      // 財源の「何に使われている？」は、使いみちの決まりで答える（chat/taxes.test.ts）
      for (const q of READ.filter(x => id === 'defense' || id === 's-pension' || !/何に使/.test(x))) expect(lines(q, id).some(l => l.startsWith(says)), `${id}：${q} → ${ask(q, at(id)).text}`).toBe(true);
      for (const q of OTHER.filter(x => x && x !== 'なんで？')) expect(lines(q, id)[0], `${id}：${q}`).toBe(ask(q).text.split('\n')[0]);
    }
  });
  it('読み取れなければ、開いている項目の聞き方の例を添える（全体の図では、添えない）', () => {
    expect(lines('あいうえお', 'defense').at(-1)).toBe('いま開いている「防衛」のことは、「いくら？」「内訳は？」「去年より増えた？」のように聞くと、答えられます。');
    expect(lines('あいうえお').at(-1)).not.toContain('いま開いている');
  });
});

describe('金額の答えに添えること', () => {
  it('何のお金かを聞かれたら、説明を先に。額や、いちばん増えたものを聞かれたら、付けない', () => {
    for (const q of ['これって何？', '何に使われているの？', '中身を教えて']) expect(whatAsk(q), q).toBe(true);
    for (const q of ['いくら？', '去年より増えた？', '何割？', '何年度の額？']) expect(whatAsk(q), q).toBe(false);
    for (const id of ['defense', 'social', 's-pension']) expect(lines('これって何？', id)[0], id).toBe(lead(id));
    expect(ask('防衛費って何？').text.split('\n').slice(0, 2)).toEqual([lead('defense'), expect.stringContaining(`${use('defense').long}は`)]);
    // 説明は、1回だけ
    expect(ask('年金の予算って何？').text.split(lead('s-pension'))).toHaveLength(2);
    expect(lines('いくら？', 'defense')[0]).toMatch(/^防衛関係費は/);
    for (const q of ['予算がいちばん増えたのは何？', '予算がいちばん減ったのは何？', '一番お金使ってるのって何']) expect(ask(q).text, q).toMatch(/^使いみち/);
  });
  it('理由を聞かれたら、載せていないことを先に。「なんでも」「質問なんですけど」は、理由ではない', () => {
    for (const q of ['なんでこんなに多いの？', '防衛費が増えたのはなぜ？', '増えた理由は？']) expect(whyAsk(q), q).toBe(true);
    for (const q of ['質問なんですけど、防衛費はいくら？', 'なんでも教えて', '防衛費は何でしょう？', 'どうしても知りたい']) expect(whyAsk(q), q).toBe(false);
    expect(ask('防衛費が増えたのはなぜ？').text.split('\n')[0]).toBe('理由は、このサイトのデータにはありません。');
    // 読み取れなかった質問には、付けない
    expect(ask('あいうえおが増えたのはなぜ？').text).toMatch(/^この質問には、決まった規則では答えられません。/);
  });
  it('1人あたりを聞かれたら、その額を額のすぐあとに（使いみちの答えには、いつもある）', () => {
    expect(perHeadAsk('国民一人当たりいくら？')).toBe(true);
    const pension = pageItem(budget, page('s-pension'));
    expect(lines('1人あたりいくら？', 's-pension')[0]).toContain(`あたります。人口1人あたりにすると${fmt.pc(pension.cho)}です。`);
    expect(ask('国の借金は1人あたりいくら？').text.split('\n')[1]).toContain(`です。人口1人あたりにすると${fmt.pc(pageItem(budget, page('bond')).cho)}です。`);
    expect(ask('防衛費は1人あたりいくら？').text.match(/1人あたり/g)).toHaveLength(1);
  });
  it('いつの額かを聞かれたら、年度を先に', () => {
    expect(whichYearAsk('いつの数字？')).toBe(true);
    expect(lines('いつの数字？', 's-pension')[0]).toBe(`${fy.label}の当初予算の額です。`);
  });
});

describe('年度をくらべる質問（10年分の当初予算から）', () => {
  const D = use('defense');
  const yearAt = (n: number): string => fyLabel(LAST - n);
  const trendAt = (n: number): string => trillions(D.trend!.at(-1 - n)!);
  const now = `下の額は、${fy.label}の当初予算です。`;

  it('前の年度を聞かれたら、その年度の額を先に。そのあとの額が、いつのものかも言う', () => {
    for (const q of [`${yearAt(5)}の防衛費は？`, '5年前の防衛費はいくら？', '防衛費は5年前と比べてどう？', `防衛費は${yearAt(5)}より増えた？`]) {
      expect(ask(q).text.split('\n').slice(0, 2), q).toEqual([`${yearAt(5)}の当初予算では、${D.long}は${trendAt(5)}です。`, now]);
    }
    // 前の年度だけは、増減を出すのに使う正確な額から
    expect(ask('昨年度の防衛費は？').text).toMatch(new RegExp(`^${yearAt(1)}の当初予算では、${D.long}は${trillions(D.exact!.okuPrev! / 10000)}です。\n`));
    // 「去年」は、1〜3月には、どの年度のことか決められない（下と、chat/when.test.ts）
    expect(ask('去年の防衛費は？', open(), `${LAST}-12-17`).text).toBe(ask('昨年度の防衛費は？', open(), `${LAST}-12-17`).text);
    expect(ask('昨年度の消費税収は？').text).toMatch(new RegExp(`^${yearAt(1)}の当初予算では、消費税は`));
    expect(ask('昨年度の予算は？').text.split('\n').slice(0, 2)).toEqual([`${yearAt(1)}の当初予算では、国の予算（一般会計）は${trillions(fy.exact!.okuPrev! / 10000)}です。`, now]);
    expect(ask('5年前の国の予算はいくら？').text).toMatch(new RegExp(`^${yearAt(5)}の当初予算では、国の予算（一般会計）は${trillions(fy.trend!.at(-6)!)}です。\n`));
    // 2つの年度
    expect(ask(`${yearAt(3)}と${yearAt(2)}の防衛費は？`).text).toMatch(new RegExp(`^当初予算では、${D.long}は、${yearAt(3)}が${trendAt(3)}、${yearAt(2)}が${trendAt(2)}です。`));
    // 額をとった資料も、出典に
    const stat = budget.sources!.find(s => s.id === 'mof-stat19')!.url;
    expect(ask('5年前の国の予算はいくら？').sources?.filter(s => s.url === stat)).toHaveLength(1);
  });
  it('その年度だけの事情が説明にあれば、添える（防衛力強化資金への繰入れ）', () => {
    expect(ask('令和5年度の防衛費は？').text.split('\n')[0]).toMatch(/^令和5年度の当初予算では、防衛関係費は10\.2兆円です。令和5年度（2023年度）の当初予算は、.*「防衛力強化資金」への繰入れ3\.4兆円を含む/);
    expect(ask('令和6年度の防衛費は？').text.split('\n')[0]).toBe('令和6年度の当初予算では、防衛関係費は7.9兆円です。');
  });
  it('データに無い年度・補正予算・まだ無い年度は、下の額がそれではないことだけを言う', () => {
    const not = `${now}聞かれた年度や、補正予算の額ではありません。`;
    for (const q of [`${fyLabel(FIRST - 1)}の年金の予算は？`, `${yearAt(5)}の年金の予算は？`, '令和5年度の防衛費の補正予算は？']) expect(ask(q).text.split('\n')[0], q).toBe(not);
    // データの始まりより前なら、いちばん古い年度の額を
    for (const [q, name, v] of [[`${fyLabel(FIRST - 1)}の防衛費は？`, D.long, D.trend![0]!], ['20年前の国の予算は？', '国の予算（一般会計）', fy.trend![0]!]] as const)
      expect(ask(q).text.split('\n').slice(0, 2), q).toEqual([expect.stringMatching(new RegExp(`の額は、載せていません。いちばん古いのは${fyLabel(FIRST)}の当初予算で、${name}は${trillions(v)}です。$`)), now]);
    expect(ask(`${yearAt(3)}と${fyLabel(LAST + 1)}の防衛費は？`).text.split('\n')[0]).toMatch(nextBudgetLine(fyLabel(LAST + 1), LAST + 1));
    expect(ask(`${yearAt(3)}と${fyLabel(LAST + 2)}の防衛費は？`).text.split('\n')[0]).toContain(`${fyLabel(LAST + 2)}の予算は、まだこのサイトに入っていません。`);
    // 1〜3月の「去年」は、どの年度のことか決められない（chat/when.test.ts）
    expect(ask('去年の防衛費は？', open(), `${LAST + 1}-02-01`).text.split('\n')[0]).toBe(now);
  });
  it('「過去最大？」「いちばん多かった年は？」には、10年の中でいちばん大きい年度の額。どこからの額かも言う', () => {
    for (const q of ['防衛費は過去最大？', '予算がいちばん多かった年は？', 'いつがいちばん多かった？', 'これまでで一番大きい予算は？', '公共事業費は過去最低？']) expect(recordAsk(q), q).toBe(true);
    for (const q of ['いちばん大きい使いみちは？', '一番多い税は？', '過去の予算は？', 'いちばん多かった税は？']) expect(recordAsk(q), q).toBe(false);
    const top = Math.max(...D.trend!);
    const when = fyLabel(fy.years[D.trend!.indexOf(top)]!);
    expect(ask('防衛費は過去最大？').text).toMatch(new RegExp(`^${fyLabel(FIRST)}からの当初予算では、${D.long}がいちばん大きいのは、${when}の${trillions(top)}です。それより前の額は、載せていません。`));
    const total = `${fyLabel(FIRST)}からの当初予算では、国の予算（一般会計）がいちばん大きいのは、${fyLabel(fy.years[fy.trend!.indexOf(Math.max(...fy.trend!))]!)}の${trillions(Math.max(...fy.trend!))}です。`;
    for (const q of ['今年の予算は過去最大？', 'いつの予算が過去最大だった？', 'これまでで一番大きい予算は？', '予算がいちばん大きかった年は？']) expect(ask(q).text.startsWith(total), `${q} → ${ask(q).text}`).toBe(true);
    // 全体の図を開いているときは、国の予算のこと
    expect(lines('過去最大？')[0]!.startsWith(total)).toBe(true);
    const low = use('infra');
    expect(ask('公共事業費は過去最低？').text).toContain(`${low.long}がいちばん小さいのは、`);
    expect(ask('過去最大の補正予算？').text).not.toContain('いちばん大きいのは、');
  });
  it('「推移は？」「増え続けている？」には、はじめと終わりの年度の額を先に。同じ文は、1回だけ', () => {
    for (const q of ['予算の推移を教えて', '国の予算は増え続けている？', '予算は毎年増えてる？', '昔の防衛費は？', '10年でどれくらい増えた？']) expect(trendAsk(q), q).toBe(true);
    for (const q of ['令和8年で終わる？', '4年間でいくら減る？', '3年前の予算は？', '防衛費はいくら？']) expect(trendAsk(q), q).toBe(false);
    const line = (t: readonly number[]): string => `当初予算の推移では、${fyLabel(FIRST)}が${trillions(t[0]!)}、${fyLabel(LAST)}が${trillions(t.at(-1)!)}です。`;
    for (const q of ['国の予算の推移は？', '予算の推移を教えて', '国の予算は増え続けている？', '予算は毎年増えてる？']) expect(ask(q).text.split('\n')[0], q).toBe(line(fy.trend!));
    expect(ask('防衛費の推移は？').text.split(line(D.trend!))).toEqual(['', expect.stringContaining('防衛関係費は')]);
    expect(ask('防衛費はいくら？').text.split('\n')[0]).not.toContain('推移');
    expect(lines('増え続けている？', 'bond')[0]).toBe(line(budget.src.find(s => s.id === 'bond')!.trend!));
  });
  it('推移を載せていない項目（内訳・税）では、くらべられる年度を言う。国の借金は、残高が無いことを', () => {
    const none = `年度ごとの移り変わりは、載せていません。くらべられるのは、${yearAt(1)}と${fy.label}の当初予算だけです。`;
    for (const q of ['年金は過去最大？', '消費税の推移は？', '所得税は過去最高？', '年金は10年前と比べて増えた？']) expect(ask(q).text.split('\n')[0], q).toBe(none);
    for (const q of ['国の借金は過去最大？', '国の借金は増え続けている？', '借金は年々増えてる？']) expect(ask(q).text, q).toMatch(/^国の借金の総額（国債の残高）は、このサイトのデータにはありません。/);
  });
  it('税収の合計は、項目のページが無くても、10年分の額から', () => {
    const t = budget.tiles.find(x => x.label === '税収')!.series;
    const top = Math.max(...t);
    const first = (q: string): string => ask(q).text.split('\n')[0]!;
    for (const q of ['税収は過去最高？', '税収がいちばん多かった年は？']) {
      expect(first(q), q).toBe(`${fyLabel(FIRST)}からの当初予算では、税収がいちばん大きいのは、${fyLabel(fy.years[t.indexOf(top)]!)}の${trillions(top)}です。それより前の額は、載せていません。`);
    }
    for (const q of ['税収の推移は？', '税収は増え続けている？']) expect(first(q), q).toBe(`当初予算の推移では、税収は、${fyLabel(FIRST)}が${trillions(t[0]!)}、${fyLabel(LAST)}が${trillions(t.at(-1)!)}です。`);
    expect(ask(`${yearAt(3)}の税収は？`).text.split('\n').slice(0, 2)).toEqual([`${yearAt(3)}の当初予算では、税収は${trillions(t.at(-4)!)}です。`, now]);
  });
  it('出典には、その額をとった資料だけを足す', () => {
    const cited = (q: string): string[] => (ask(q).sources ?? []).map(s => budget.sources!.find(x => x.url === s.url)?.id ?? s.name);
    expect(cited('予算は過去最大？')).toContain('mof-stat19');
    expect(cited('国債の発行は昨年度いくら？')).toContain('mof-basic-bond');
    expect(cited('昨年度の税収は？')).toContain('mof-basic-tax');
    // 税目と内訳の前年度の額は、その項目の資料にある（推移の資料には無い）
    for (const q of ['昨年度の消費税収は？', '昨年度の年金の予算は？', '年金は過去最大？']) expect(cited(q).filter(id => /stat19|basic/.test(id)), q).toEqual([]);
  });
  it('年度のことばだけの質問か', () => {
    for (const q of ['去年は？', '2023年度は？', '前の年度は？', '前年度との差は？', '昨年度との比較', 'どの年がいちばん多い？', 'これの推移を見たい', '年々増えているの？']) expect(yearsOnly(q), q).toBe(true);
    for (const q of ['いくら？', '去年の補助金は？', '3年前に申請した', '来年は値上げされる？', '10年', '多い？']) expect(yearsOnly(q), q).toBe(q === '10年');
  });
});

describe('データに無いくらべ方と、払った相手', () => {
  const LANDS = 'ほかの国とくらべる数字は、このサイトには載せていません。';
  const GDP = 'GDPとくらべた割合は、このサイトには載せていません。';
  const PAID = 'どの会社や団体に払ったかは、お金の流れのデータにはありません。事業ごとの支払い先は、「事業と支出先」で見られます。';
  it('ほかの国やGDPとくらべて聞かれたら、載せていないと言ってから、その額', () => {
    for (const q of ['防衛費は他の国と比べて多い？', '社会保障は海外より少ない？', '日本の予算は世界何位？', '教育費の国際比較は？']) expect(landsAsk(q), q).toBe('lands');
    for (const q of ['防衛費はGDPの何%？', '国の予算はGDPの何割？']) expect(landsAsk(q), q).toBe('gdp');
    for (const q of ['外国人が使える制度は？', '海外にいる子どもは対象？', '中国地方の補助金は？', '世界遺産の予算は？', '去年と比べて多い？', '国際会議の予算は？']) expect(landsAsk(q), q).toBe('');
    const D = use('defense').long;
    for (const [q, said, name] of [
      ['防衛費は他の国と比べて多い？', LANDS, `${D}は`],
      ['防衛費はGDPの何%？', GDP, `${D}は`],
      ['日本の予算は他の国と比べて多い？', LANDS, '国の予算（'],
      ['国の予算はGDPの何％？', GDP, '国の予算（']
    ] as const)
      expect(ask(q).text.split('\n').slice(0, 2), q).toEqual([said, expect.stringContaining(name)]);
    expect(withoutLands('日本の予算は他の国と比べて多い？')).not.toContain('国と');
  });
  it('名前を言わなければ、開いている項目か、ホームなら国の予算のこと。ほかの画面では、読まない', () => {
    for (const q of ['他の国と比べて多い？', '外国とくらべて？', 'GDPの何％？']) {
      expect(landsOnly(q), q).toBe(true);
      expect(lines(q, 'defense')[1], q).toContain(`${use('defense').long}は`);
      expect(ask(q).text.split('\n')[1], q).toContain('国の予算（');
      expect(ask(q, open('find/jidou')).text, q).toContain('この質問には、決まった規則では答えられません。');
    }
    for (const q of ['外国人は多い？', '防衛費は他の国と比べて多い？', '海外に住んでいる']) expect(landsOnly(q), q).toBe(false);
  });
  it('払った相手を聞かれたら、「事業と支出先」を案内する', () => {
    for (const q of ['道路の予算はどの会社に払われた？', '防衛装備の契約先の会社は？', '教育の予算はどこに払われているの？']) {
      expect(paidToAsk(q), q).toBe(true);
      expect(ask(q).text.split('\n')[0], q).toBe(PAID);
      expect(ask(q).actions?.map(a => a.run), q).toContainEqual({ kind: 'view', view: 'projects' });
    }
    for (const q of ['防衛費はいくら？', '予算はどこに使われている？', '会社の税金はいくら？', '中小企業の予算は？', '税金はどこに払う？']) expect(paidToAsk(q), q).toBe(false);
  });
  it('「1人あたり」は、国の予算の全体と、税収でも。税収は、ひとりが納める額ではないと言う', () => {
    const { fmt: f } = model;
    expect(ask('国の予算は1人あたりいくら？').text.split('\n')[0]).toContain(`です。人口1人あたりにすると${f.pc(fy.total)}です。`);
    for (const q of ['国民一人当たりの予算は？', '国民1人あたりの国の予算は？']) expect(ask(q).text, q).toBe(ask('国の予算は1人あたりいくら？').text);
    expect(ask('1人あたりの税金はいくら？').text).toMatch(/国の税収を人口で割ると、1人あたり約[\d.]+万円です。ひとりが納める額ではありません。/);
    expect(ask('国の予算はいくら？').text).not.toContain('1人あたり');
  });
});

describe('読むのにかかる時間', () => {
  it('同じことばをくり返した長い文でも、すぐに読み終わる', () => {
    const PARTS = ['5年前より', '令和5年度の', '去年より', 'おととしの', '10年前と比べて', '推移は', '過去最大', '1人あたり', '他の国と比べて', '3年前の', '内訳を大きい順に', '使い残し', 'ミサイルに', 'お金が余って'];
    for (const p of PARTS) {
      const q = `${p.repeat(30)}猫`;
      const start = worked();
      for (const read of [yearsOnly, flowAsk, trendAsk, recordAsk, withoutYears, landsAsk, landsOnly, withoutLands, paidToAsk, perHeadAsk, partsAsk, spentAsk, partOnlyAsk]) read(q);
      expect(worked() - start, p).toBeLessThan(400);
    }
  });
});

describe('国の借金の返済と、似たことば', () => {
  it('「償還払い」（先に払って、あとで戻る）は、国債の返済ではない', () => {
    for (const q of ['償還払いって何？', '償還払いの手続きは？']) expect(ask(q).text, q).not.toContain('国債費');
    expect(ask('国債の償還はいくら？').text).toMatch(/^国債費は/);
  });
});

describe('開いている項目の、内訳・決算・もっと細かいもの', () => {
  it('内訳の並べ方：大きい順か小さい順か、いくつ並べるか。ほかのことばがあれば、読まない', () => {
    const READ: Record<string, readonly [boolean, number]> = {
      '内訳を大きい順に5つ並べて': [false, 5],
      '内訳を大きい順に教えて': [false, 0],
      'この内訳のトップ3は？': [false, 3],
      'いちばん大きい内訳は？': [false, 0],
      '内訳を小さい順に見せて': [true, 0],
      '大きい順に三つお願いします': [false, 3]
    };
    for (const [q, [small, n]] of Object.entries(READ)) expect(partsAsk(q), q).toEqual({ small, n });
    for (const q of ['内訳は？', '予算の内訳を大きい順に', '国の使いみちを大きい順に', '補助金を締切の近い順に', '年金の内訳を大きい順に', 'トップページは？', '人気の順位は？', '大きい会社は？']) expect(partsAsk(q), q).toBeNull();
  });

  it('内訳を並べる：画面の内訳と同じ額と割合。数を言えば、その数だけ。もう分かれない項目では、そう言う', () => {
    const u = use('defense');
    const byAmount = [...u.drill!.items].sort((a, b) => b.v - a.v);
    const five = lines('内訳を大きい順に5つ並べて', 'defense');
    expect(five[0]).toBe(`防衛関係費の内訳を、大きい順に5つ並べると、次のとおりです。（ ）は、${u.name}の中での割合です。`);
    expect(five.slice(1).map(l => /^・(.+?)：/.exec(l)?.[1])).toEqual(byAmount.slice(0, 5).map(i => i.name));
    expect(lines('内訳を小さい順に見せて', 'defense').slice(1).map(l => /^・(.+?)：/.exec(l)?.[1])).toEqual([...byAmount].reverse().map(i => i.name));
    expect(lines('内訳を大きい順に', 's-pension')[0]).toBe('年金の、これより細かい内訳は、載せていません。');
    expect(lines('大きい順に三つお願いします').slice(1)).toHaveLength(3);
  });

  it('実際に使った額・使い残しを聞いているか。お金のことと分からない「残りは？」は、読まない', () => {
    for (const q of ['決算では？', 'いくら使った？', '使い残しは？', '余ったお金は？', '使い切れなくて余った年があるって本当？', '実際に使った額は？', '予算の使い残しは？', '国の予算はちゃんと使われた？', '執行率は？', '不用額っていくら？']) expect(spentAsk(q), q).toBe(true);
    for (const q of ['残りは？', '余りは？', '残り日数は？', '残業代が余った', '予算の残りで買えるもの', '余った食べ物を配る制度は？', '使わなかった有給は？', '執行猶予って何？', '実際に会った人は？', '決算書の書き方は？', 'うちの決算は3月です', '使える補助金は？']) expect(spentAsk(q), q).toBe(false);
  });

  it('その項目だけの決算は無いと言い、国全体の決算の記録を。全体のページとホームでは、決算の記録だけ', () => {
    const settled = lines('決算は？');
    for (const q of ['使い残しは？', '決算では？']) {
      const a = lines(q, 'defense');
      expect(a[0], q).toBe('防衛関係費だけの決算（実際に使った額や、使わずに残った額）は、載せていません。国全体の決算は、次のとおりです。');
      expect(a.slice(1), q).toEqual(settled);
    }
    expect(lines('使い残しは？')).toEqual(settled);
    expect(ask('使い残しは？').text.split('\n')).toEqual(settled);
    // ほかの画面では、開いているもののことかもしれないので、決めない
    expect(ask('使い残しは？', open('find/jidou')).text).toMatch(/^この質問には、決まった規則では答えられません。/);
  });

  it('項目の中の、1つのもの：それだけの額は無いと言ってから、何にあてるお金かと、項目の額', () => {
    const READ: Record<string, string> = {
      'ミサイルにいくら使ってる？': 'ミサイル',
      'ミサイルに使ってるのはどのぐらいですか': 'ミサイル',
      '自衛官の給料もこの中に入ってます？': '自衛官の給料',
      'アメリカから買ってる分だけ知りたい': 'アメリカから買ってる分',
      '潜水艦だけだといくら？': '潜水艦'
    };
    for (const [q, w] of Object.entries(READ)) {
      expect(partOnlyAsk(q), q).toBe(w);
      const a = lines(q, 'defense');
      expect(a[0], q).toMatch(new RegExp(`^「${w}」だけの額は、載せていません。いま開いている「防衛」は、.+下の額は、その全体のものです。$`));
      expect(a.slice(1), q).toEqual(lines('これはいくら？', 'defense'));
    }
    expect(lines('内訳だけ教えて', 'defense')).toEqual(lines('内訳は？', 'defense'));
    for (const q of ['何に使われている？', 'これだけでいくら？', '国はいくら使っている？', '内訳だけ教えて', '私だけもらえない', '月曜だけ休みたい', '去年だけだといくら？']) expect(partOnlyAsk(q) && lines(q, 'defense')[0]!.startsWith('「') ? q : '', q).toBe('');
    // ほかの項目や、制度の名前なら、その答え
    expect(lines('年金にいくら使ってる？', 'defense')).toEqual(ask('年金にいくら使ってる？').text.split('\n'));
  });
});
