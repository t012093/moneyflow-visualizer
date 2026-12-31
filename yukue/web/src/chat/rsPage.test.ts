import { describe, expect, it } from 'vitest';
import type { RsCorp, RsIndexFile, RsPayee, RsProject } from '../types.ts';
import { ansRsPage, openedRs, rsAsk, shortTo, type OpenedRs, type RsAsk, type RsPageData } from './rsPage.ts';

/**
 * 「事業と支出先」で1件を開いているときの質問の読み方と、答えの文。数字は手書きのデータ
 * （実際のデータの事業と支出先での答えは rsPage.real.test.ts）
 */
const TODAY = '2026-12-17';
const pay = (name: string, amount: number, over: Partial<RsPayee> = {}): RsPayee => ({ name, corp: null, amount, n: 1, method: '一般競争契約（最低価格）', what: '', role: '', direct: true, ...over });
const CORP = '1000000000001';
const PROJECT: RsProject = {
  id: '000123',
  name: '研修システムの運用',
  ministry: '内閣官房',
  bureau: '人事局',
  cats: ['その他の事項経費'],
  kind: '',
  start: 2020,
  end: null,
  purpose: '職員の研修を、いつでも受けられるようにする。あわせて、記録をまとめる。',
  overview: '研修の動画と、受けた記録を扱うシステムの運用。',
  url: 'https://example.go.jp/kenshu',
  methods: ['直接実施'],
  accounts: ['一般会計', '労働保険'],
  years: [
    [2024, 90_000_000, 0, 0, 0, 90_000_000, 60_000_000, 66.7, null],
    [2025, 100_000_000, 0, 0, 0, 100_000_000, 70_123_456, 70.1, null],
    [2026, 120_000_000, 0, 0, 0, 120_000_000, null, null, 130_000_000]
  ],
  payees: [
    pay('株式会社テスト計算機', 50_000_000, { corp: CORP, what: 'システムの保守' }),
    pay('有限会社みほん', 20_000_000, { method: '随意契約（少額）' }),
    pay('合同会社その先', 5_000_000, { direct: false, method: null })
  ],
  payeeCount: 3,
  sheet: 'https://rssystem.go.jp/project/1'
};
const INDEX: RsIndexFile = {
  generatedAt: '2026-12-02',
  sheetYear: 2026,
  asOf: '2026-11-27',
  source: { name: '行政事業レビュー見える化サイト', url: 'https://rssystem.go.jp', license: '' },
  shardSize: 100,
  totals: { projects: 1, general: 120_000_000, special: 0, exec: 70_123_456 },
  ministries: [{ id: 'm01', name: '内閣官房', projects: 1, general: 120_000_000, special: 0, exec: 70_123_456 }],
  categories: [],
  projects: [{ id: '000123', n: '研修システムの運用', m: 'm01', c: 'その他の事項経費', b: 120_000_000, g: 120_000_000, e: 70_123_456, r: 70.1, q: 130_000_000 }]
} as unknown as RsIndexFile;
const AT: OpenedRs = { kind: 'project', id: '000123' };
const page = (over: Partial<RsProject> = {}): RsPageData => ({ kind: 'project', index: INDEX, project: { ...PROJECT, ...over } });
const said = (q: string, over: Partial<RsProject> = {}, today = TODAY): string | null => ansRsPage(q, AT, page(over), today)?.text ?? null;
const CORP_AT: OpenedRs = { kind: 'payee', id: CORP };
const corp: RsCorp = { id: CORP, n: '株式会社テスト計算機', a: 50_000_000, k: 1, p: ['000123'] } as RsCorp;
const corpPage = (over: Partial<RsCorp> = {}, projects: RsProject[] = [PROJECT]): RsPageData => ({ kind: 'payee', index: INDEX, corp: { ...corp, ...over }, projects });
const corpSaid = (q: string, over: Partial<RsCorp> = {}): string | null => ansRsPage(q, CORP_AT, corpPage(over), TODAY)?.text ?? null;

describe('事業・支出先のページ：何を聞いているかの読み方（rsAsk）', () => {
  const project = (q: string): RsAsk | null => rsAsk(q, 'project', PROJECT.name, `${PROJECT.ministry} ${PROJECT.purpose} ${PROJECT.overview}`);
  const payee = (q: string): RsAsk | null => rsAsk(q, 'payee', corp.n, PROJECT.name);

  it('事業：名前を言わない、ふつうの聞き方を、聞いていることごとに読む', () => {
    const asked: Record<string, string[]> = {
      money: ['予算はいくら？', 'いくら使った？', '執行率は？', '来年度の要求はいくら？', '財源は？', '今年度の予算は？', '来年度は？', '使ったお金はいくら？', 'このお金はどこから出ている？'],
      beyond: ['同じ会社がほかの事業でも受注してる？', 'この会社はほかにも受注してる？', '支出先はほかの事業でも受け取っている？', '同じ会社がほかの事業でも受注してないか見たい'],
      paid: ['その先の会社も分かる？', '下請はどこ？', '一番多く払っている会社は？', 'この事業の支出先は？', 'だれが受け取った？', 'どこに支払っている？', 'どの会社がもらってるの', 'いちばん大きい支出先は？', '何社に払ってる？', '何件契約してる？', '再委託はある？'],
      year: ['去年はいくら？', '前の年はいくら使った？', '令和5年度はいくら？', '5年前は？'],
      trend: ['去年より増えた？', '推移を教えて', '予算が増えた理由は？', 'グラフにして'],
      term: ['いつから始まった？', 'いつまで続く？', '終わる予定はある？', 'なくなるの？'],
      about: ['この事業は何をしているの？', 'これって何？', '何の事業？', '目的は？', '概要は？', 'もっと詳しく', '一言で言うと？', 'どんな研修？'],
      used: ['何に使ってるんですか', '内訳は？'],
      office: ['担当の省庁は？', '誰がやっているの？', '担当の課はどこ？', '担当の役所と課の名前は？'],
      method: ['入札で決めているの？', 'どうやって選ばれたの？', '随意契約が多いのはなぜ？'],
      left: ['余ったお金はある？', 'なぜ使い切れなかったの？'],
      result: ['成果は出てる？', '無駄じゃない？', 'この事業は必要？', '計画どおり？'],
      source: ['この情報の出典は？', '公式のページは？', 'シートを見せて', 'データはどこから？'],
      apply: ['うちの会社が受注するには？', '応募できる？', 'いくらもらえる？', 'だれが対象？', 'うちは対象になる？'],
      rest: ['わたしにも関係ある？', 'これはだれのため？']
    };
    for (const [ask, qs] of Object.entries(asked)) for (const q of qs) expect(project(q), q).toBe(ask);
  });

  it('支出先：いくら・何の事業で・どんな会社か', () => {
    const asked: Record<string, string[]> = {
      paid: ['いくら受け取った？', '合計はいくら？', '何回受け取ったの？'],
      work: ['ほかにどんな仕事を受注してる？', '何の事業で受け取った？', 'どの事業から？', '内訳は？', 'どこの省から受け取っているの？', 'いちばん大きい事業は？', 'なぜこんなに多いの？'],
      company: ['何をしている会社？', '住所は？', 'この会社はどこ？', '社長は誰？', '法人番号は？'],
      method: ['入札で決めているの？'],
      trend: ['去年より増えた？'],
      year: ['去年はいくら？'],
      result: ['無駄じゃない？'],
      double: ['二重に数えてる？'],
      about: ['くわしく教えて', 'これって何？']
    };
    for (const [ask, qs] of Object.entries(asked)) for (const q of qs) expect(payee(q), q).toBe(ask);
  });

  it('ほかの話題・一覧・ほかの事業や会社・制度・手続き・ことばの意味は、ほかの規則に任せる', () => {
    for (const q of [
      '児童手当はいくら？', '防衛費は？', '国の予算はいくら？', '税金は何に使われている？', '借金はいくら？', '来年度の予算はいつ決まる？', '審議中の法案は？', '最近の動きは？', '今日の天気は？',
      'ほかの事業は？', '予算が大きい事業は？', '事業は何件ある？', '随意契約が多い省は？', '同じ役所のほかの事業は？', '国から一番お金をもらってる会社は？', 'マイナンバーの予算は？', 'トヨタはいくら受け取った？', '厚生労働省の事業は？',
      '使える補助金は？', '締切が近いものは？', 'いま申し込めるものだけ見せて', '申請書はどこでもらえる？', '手続きはどこ', 'お金が戻る手続きは？', '必要なものは？', '何が必要？',
      '法人って何？', '特別会計とは？', 'ありがとう', '死にたい', '家賃が払えない', '母が倒れました', 'だれか助けて'
    ]) {
      expect(project(q), q).toBeNull();
    }
    for (const q of ['予算はいくら？', 'ほかの会社は？', '会社の一覧は？', '使える補助金は？', '児童手当はいくら？', '法人って何？', 'ありがとう']) expect(payee(q), q).toBeNull();
  });

  it('データをまだ読めていないとき（名前が空）も、額や支出先のことを聞いていれば、読む', () => {
    expect(rsAsk('予算はいくら？', 'project', '', '')).toBe('money');
    expect(rsAsk('この会社はいくら受け取った？', 'payee', '', '')).toBe('paid');
    expect(rsAsk('児童手当はいくら？', 'project', '', '')).toBeNull();
  });
});

describe('事業のページの答え（ansRsPage）', () => {
  it('予算と、使ったお金：画面のいちばん上の数字と同じ3つ。出典は、公式のシート', () => {
    const a = ansRsPage('予算はいくら？', AT, page(), TODAY)!;
    expect(a.text).toBe(
      ['「研修システムの運用」の予算と、使ったお金は、次のとおりです。', '・令和8年度の当初予算：1.2億円', '・令和7年度に使ったお金：7,012万円（執行率70.1%）', '・令和9年度の要求：1.3億円（令和8年度より +8.3%）'].join('\n')
    );
    expect(a.sources).toEqual([{ name: '行政事業レビューシート（公式）', url: 'https://rssystem.go.jp/project/1' }]);
    // 画面は動かさない
    expect(a.action).toBeUndefined();
    expect(said('財源は？')).toMatch(/^会計は、一般会計と、特別会計（労働保険）です。\n/);
  });

  it('年度：去年は、画面の日の年度から数える。まだ使っていない年度・要求だけの年度・載っていない年度', () => {
    expect(said('去年はいくら？')).toBe('「研修システムの運用」の令和7年度は、当初予算が1.0億円、使ったお金が7,012万円（執行率70.1%）です。');
    expect(said('去年はいくら？', {}, '2026-02-01')).toContain('の令和6年度は、');
    expect(said('令和8年度はいくら？')).toBe('「研修システムの運用」の令和8年度は、当初予算が1.2億円で、使ったお金の記録は、まだありません。');
    expect(said('令和9年度の要求は？')).toContain('・令和9年度の要求：1.3億円');
    expect(said('10年前は？')).toMatch(/^平成28年度の額は、このシートに記載がありません。\n/);
    // 数字の合わない年度は、執行率を言わない
    expect(said('去年はいくら？', { years: [[2025, 100, 0, 0, 0, 100, 150, 150, null]] })).toContain('使ったお金が150円（シートの数字が合いません）です。');
  });

  it('増えたか：増減と、年度ごとの額。理由は載せていないと言う', () => {
    expect(said('去年より増えた？')).toMatch(/^令和8年度の当初予算は1\.2億円で、令和7年度（1\.0億円）とくらべると\+20\.0%です。\n年度ごとの予算と、使ったお金は、次のとおりです。\n・令和6年度：/);
    expect(said('予算が増えたのはなぜ？')).toMatch(/^増えた・減った理由は、載せていません。/);
    expect(said('去年より増えた？', { years: [] })).toBe('このシートには、年度ごとの金額の記載がありません。');
  });

  it('使わなかったお金：差は、上から3けたの「約」で。数字の合わない年度は、額を言わない', () => {
    expect(said('余ったお金はある？')).toMatch(/^令和7年度は、使えたお金1\.0億円のうち、7,012万円を使いました。使わなかったのは、約2,990万円です。\n/);
    expect(said('なぜ使い切れなかったの？')).toContain('使わなかった理由は、載せていません。');
    expect(said('余ったお金はある？', { years: [[2025, 100, 0, 0, 0, 100, 150, 150, null]] })).toMatch(/^令和7年度は、シートの数字が合わない/);
    expect(said('余ったお金はある？', { years: [[2025, 100, 0, 0, 0, 100, 100, 100, null]] })).toContain('使わなかったお金はありません。');
  });

  it('支出先：額の大きい順。会社のページを開くボタン。再委託は、その先への支払い', () => {
    const a = ansRsPage('どこに支払っている？', AT, page(), TODAY)!;
    expect(a.text.split('\n').slice(0, 3)).toEqual([
      '府省から直接の支出先は、支出額の大きい順に、次のとおりです（令和7年度）。',
      '・株式会社テスト計算機：5,000万円、一般競争契約（最低価格）',
      '・有限会社みほん：2,000万円、随意契約（少額）'
    ]);
    expect(a.actions).toEqual([{ label: '「株式会社テスト計算機」を開く', run: { kind: 'payee', id: CORP } }]);
    expect(said('再委託はある？')).toMatch(/^府省から受け取った先が、さらに支払った相手（再委託など）は、次のとおりです。.*\n・合同会社その先：500万円$/);
    expect(said('再委託はある？', { payees: PROJECT.payees.slice(0, 2), payeeCount: 2 })).toMatch(/^シートに載っている支出先は、府省から直接のものだけです。\n/);
    expect(said('再委託はある？', { payees: PROJECT.payees.slice(0, 2), payeeCount: 9 })).toMatch(/^載せている支出先は、府省から直接のものだけです。そのほかは、公式のシートで見られます。\n/);
    expect(said('何社に払ってる？')).toMatch(/^シートにある支出先の記載は、3件です。\n/);
    expect(said('どこに支払っている？', { payees: [], payeeCount: 0 })).toBe('このシートには、支出先の記載がありません。');
    expect(said('どこに支払っている？', { payees: [pay('株式会社なまえだけ', 0)], payeeCount: 1 })).toContain('このシートには、支出先の名前だけが載っています（金額の記載なし）。\n・株式会社なまえだけ：一般競争契約（最低価格）');
  });

  it('同じ支出先が、ほかの事業でも受け取っているか：支出先ごとのページで見られると言い、支出先と、開くボタン', () => {
    const a = ansRsPage('この会社はほかにも受注してる？', AT, page(), TODAY)!;
    expect(a.text).toMatch(/^支出先が、ほかの事業からも受け取っているかは、支出先ごとのページで見られます。\n府省から直接の支出先は、/);
    expect(a.actions).toEqual([{ label: '「株式会社テスト計算機」を開く', run: { kind: 'payee', id: CORP } }]);
    expect(said('この会社はほかにも受注してる？', { payees: [pay('株式会社なまえだけ', 100)], payeeCount: 1 })).toMatch(/^この事業の支出先には、ほかの事業での受け取りをまとめたページがありません。\n/);
  });

  it('予算と使ったお金がちがうわけ・問い合わせ先：載せていないと、先に言う', () => {
    expect(said('予算と使った額がちがうのはなぜ？')).toMatch(/^理由は、載せていません。公式のシートに書かれていることがあります。\n「研修システムの運用」の予算と、使ったお金は、次のとおりです。/);
    expect(said('担当の課と連絡先は？')).toMatch(/問い合わせ先は、載せていません。公式のページで確かめてください。$/);
    expect(said('担当の課はどこ？')).not.toContain('問い合わせ先');
  });

  it('支出先の名前を言われたら、その支出先への額。会社の種類（株式会社など）は、言わなくても分かる', () => {
    const a = ansRsPage('テスト計算機にはいくら払った？', AT, page(), TODAY)!;
    expect(a.text).toBe('この事業から「株式会社テスト計算機」への支出額は、5,000万円です（令和7年度、府省から直接、一般競争契約（最低価格））。内容：システムの保守');
    expect(a.actions?.[0]?.run).toEqual({ kind: 'payee', id: CORP });
    // 3字までの短い名前は、ほかのことばと取りちがえるので、見ない
    expect(said('みほんは何？')).toBeNull();
  });

  it('載せていないこと（成果・会社の選び方の理由・申し込み）は、そう言って、公式のシートか、制度の一覧へ', () => {
    expect(said('成果は出てる？')).toMatch(/^成果の目標や、点検の結果は、載せていません。公式のシートで確かめてください。/);
    const a = ansRsPage('応募できる？', AT, page(), TODAY)!;
    expect(a.text).toMatch(/^このページは、国の事業の予算と支出先の記録で、申し込みの受付ではありません。/);
    expect(a.actions).toEqual([{ label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } }]);
    expect(a.sources?.map(s => s.name)).toEqual(['行政事業レビューシート（公式）', '府省の事業紹介ページ']);
  });

  it('どんな事業か：担当・目的・概要。一言では、目的のはじめの1文。途中までの文は、そう断る', () => {
    expect(said('これって何？')).toBe(['「研修システムの運用」は、内閣官房（人事局）の事業です。', `目的：${PROJECT.purpose}`, `概要：${PROJECT.overview}`].join('\n'));
    expect(said('目的は？')).not.toContain('概要：');
    expect(said('概要は？')).not.toContain('目的：');
    expect(said('一言で言うと？')).toBe('「研修システムの運用」は、内閣官房（人事局）の事業です。\n職員の研修を、いつでも受けられるようにする。');
    expect(said('これって何？', { overview: '長い概要の途中…' })).toMatch(/長い文は、途中までです。全文は公式のシートにあります。$/);
    expect(said('いつまで続く？')).toBe('「研修システムの運用」は、令和2年度からの事業です。\n終わりの年度は、シートに記載がありません。');
    expect(said('いつまで続く？', { start: null })).toBe('このシートには、事業の期間の記載がありません。');
  });

  it('データがまだ・読めない・そのアドレスのものが無いときは、そう言う。ほかの話題なら、何も言わない（ほかの規則が答える）', () => {
    for (const p of [undefined, null]) expect(ansRsPage('予算はいくら？', AT, p, TODAY)?.text).toBe('いま開いている事業のデータを、読み込めていません。少し待ってから、もう一度聞いてください。');
    const none = ansRsPage('予算はいくら？', AT, { kind: 'project', index: INDEX, project: null }, TODAY)!;
    expect(none.text).toBe('開いているアドレスの事業は、いまのデータにはありません。');
    expect(none.actions?.[0]?.run).toEqual({ kind: 'view', view: 'projects' });
    for (const p of [undefined, null, page()]) expect(ansRsPage('児童手当はいくら？', AT, p, TODAY)).toBeNull();
  });
});

describe('支出先のページの答え（ansRsPage）', () => {
  it('受け取った額と、支払った事業。二重の分があることを、いつも添える', () => {
    const a = ansRsPage('いくら受け取った？', CORP_AT, corpPage(), TODAY)!;
    expect(a.text).toBe(
      [
        '「株式会社テスト計算機」への支出額として、国の事業のシートに書かれた額の合計は、5,000万円です（令和7年度）。シートには1回載っています。',
        '合計には、同じお金を「府省 → 法人 → その先」と段階ごとに数え、二重になっている分が含まれることがあります。',
        '支払った事業は、次のとおりです。',
        '・研修システムの運用（内閣官房）：5,000万円。システムの保守'
      ].join('\n')
    );
    expect(a.actions).toEqual([{ label: '「研修システムの運用」を開く', run: { kind: 'project', id: '000123' } }]);
    expect(corpSaid('何の事業で受け取った？')).toMatch(/^支払った事業は、次のとおりです。/);
    expect(corpSaid('いくら受け取った？', { a: 0 })).toContain('は、国の事業のシートに1回載っています。金額の記載はありません。');
  });

  it('会社そのもののことは載せていないので、国税庁の法人番号公表サイトへ。ほかの年度とはくらべられない', () => {
    const a = ansRsPage('何をしている会社？', CORP_AT, corpPage(), TODAY)!;
    expect(a.text).toMatch(/^業種や所在地など、この支出先そのもののことは、載せていません。/);
    expect(a.sources?.[0]?.name).toBe('国税庁の法人番号公表サイト');
    expect(corpSaid('去年より増えた？')).toMatch(/^令和7年度の1年度分だけを載せているので、ほかの年度とはくらべられません。/);
    expect(corpSaid('入札で決めているの？')).toMatch(/^載せている事業での、この支出先との契約の方式は、一般競争契約（最低価格）が1件です。/);
  });
});

describe('開いているページと、長い名前', () => {
  it('アドレスの番号が、予算事業ID（6けた）か法人番号（13けた）のときだけ', () => {
    expect(openedRs({ view: 'project', arg: '000123' })).toEqual(AT);
    expect(openedRs({ view: 'payee', arg: CORP })).toEqual(CORP_AT);
    for (const at of [{ view: 'project', arg: '' }, { view: 'payee', arg: '12' }, { view: 'projects', arg: '000123' }, { view: 'home', arg: '' }] as const) expect(openedRs(at), JSON.stringify(at)).toBeNull();
  });

  it('ボタンの名前は、長い事業の名前を途中で切る', () => {
    const long = '長い名前の事業'.repeat(20);
    const a = ansRsPage('いくら受け取った？', CORP_AT, corpPage({}, [{ ...PROJECT, name: long }]), TODAY)!;
    expect(a.actions![0]!.label).toBe(`「${shortTo(long, 40)}」を開く`);
    expect([...shortTo(long, 40)]).toHaveLength(41);
    expect(shortTo('短い', 40)).toBe('短い');
  });
});
