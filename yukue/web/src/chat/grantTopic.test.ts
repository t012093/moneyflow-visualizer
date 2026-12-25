import { describe, expect, it, vi } from 'vitest';
import { DATA_FILES, type AppData } from '../data/load.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { AppStore, type Env } from '../state/store.ts';
import { jgrant, makeModel, program } from '../test/fixtures.ts';
import type { JGrant, Program } from '../types.ts';
import { runViewAction } from './actions.ts';
import { readGrantTopic } from './grantTopic.ts';
import { createLocalProvider, localAnswer, topicRun } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext, ChatReply } from './types.ts';

const TODAY = '2026-12-05';
const env = (): Env => {
  let hash = 'home';
  return { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date(`${TODAY}T03:00:00Z`) };
};
const link = (id: string) => ({ name: `${id}の公式のページ`, url: `https://example.go.jp/${id}` });
/** 締切の決まった補助金（事業者向け） */
const call = (over: Partial<Program> & { id: string }): Program =>
  program({ kind: '補助金', aud: ['biz'], theme: 'industry', status: 'open', statusText: '受付中', amt: '上限 100万円', deadline: '2026-12-25', link: link(over.id), ...over });

const PROGRAMS: Program[] = [
  call({ id: 'dx', name: 'デジタル化・AI導入補助金（テスト）', who: 'ソフトウェアを入れる中小企業', aka: [{ name: 'IT導入補助金', now: 'デジタル化・AI導入補助金', src: link('dx-top') }] }),
  call({ id: 'mono', name: 'ものづくり商業サービス補助金（テスト）', who: '設備投資をする中小企業', deadline: '2026-12-20' }),
  call({ id: 'jizoku', name: '小規模事業者持続化補助金（創業型・テスト）', who: '創業して1年以内の小規模事業者', status: 'closed', deadline: '2026-12-01', amt: '上限 200万円' }),
  call({ id: 'gyomu', name: '業務改善助成金（テスト）', kind: '助成金', who: '最も低い時給を引き上げる中小企業', status: 'closed', deadline: '2026-11-30' }),
  program({ id: 'loan', name: '新規開業資金（テスト）', kind: '融資', aud: ['biz'], who: 'これから開業する人', link: link('loan') }),
  program({ id: 'kid', name: '子育て手当（テスト）', kind: '手当', aud: ['family'], who: '子どもを育てている人', link: link('kid') })
];
const GRANTS: JGrant[] = [
  jgrant({ id: 'g-shoene-b', title: '小樽市省エネルギー診断補助金', area: '北海道', end: '2027-02-26', maxAmount: 50000 }),
  jgrant({ id: 'g-shoene-a', title: '【和泉市】再エネ・省エネ機器設置補助金', area: '大阪府', end: '2027-02-01' }),
  jgrant({ id: 'g-shoene-old', title: '省エネ設備補助金（終わった回）', area: '全国', end: '2026-12-04' }),
  jgrant({ id: 'g-shoene-desk', title: '省エネ設備補助金の実績報告', area: '全国', end: '2027-03-31', procedure: true }),
  jgrant({ id: 'g-ev', title: '電気自動車等普及促進対策補助金', area: '埼玉県', start: '2026-12-20', end: '2027-03-19' }),
  jgrant({ id: 'g-kurume', title: '久留米市デジタル化支援補助金', area: '福岡県', end: '2026-12-28', maxAmount: 200000 }),
  jgrant({ id: 'g-park', title: '駐車場整備補助金', area: '東京都', end: '2027-01-15' }),
  jgrant({ id: 'g-truck', title: '商用車の電動化促進事業', area: '全国', end: '2027-01-29' }),
  jgrant({ id: 'g-kaigo', title: '介護ロボット導入支援事業', area: '東京都', end: '2027-02-15' }),
  jgrant({ id: 'g-kyoto', title: '京都市企業立地促進制度補助金', area: '全国', end: '2027-03-31' }),
  jgrant({ id: 'g-many', title: '既存住宅流通活性化事業', area: '北海道・宮城県・茨城県など15地域', end: '2026-12-25' }),
  jgrant({ id: 'g-akiya', title: '空家等除却補助金', area: '長野県', end: '2027-03-31' })
];

function setup(over: Partial<AppData> = {}) {
  const model = makeModel({ programs: PROGRAMS, jgrants: { generatedAt: '2026-12-04T22:00:00.000Z', items: GRANTS }, ...over });
  const store = new AppStore(model, env());
  const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY });
  return { model, store, ctx, ask: (q: string, hits: (w: string) => boolean = () => false) => localAnswer(q, ctx(), hits) };
}
const rows = (a: ChatReply): string[] => a.text.split('\n').filter(l => l.startsWith('・'));
const list = (query: string, area = ''): { kind: 'programs'; aud: string; query?: string; area?: string } => ({ kind: 'programs', aud: 'jgrants', ...(query ? { query } : {}), ...(area ? { area } : {}) });

describe('話題で補助金を聞く質問を読む（readGrantTopic）', () => {
  const read = (q: string) => readGrantTopic(q, { isTopic: topicRun, today: TODAY });
  /** 読んだ話題を「半導体」「空き家 解体」「AI｜半導体」「大阪府＋省エネ」の形で */
  const say = (q: string): string | null => {
    const t = read(q);
    return t && [t.places.join('と'), t.topics.map(ws => ws.join(' ')).join('｜')].filter(Boolean).join('＋');
  };

  it('「<話題>の補助金」の形なら、話題を読む（たずねる言い方・補助金の言い方・前置きがちがっても）', () => {
    for (const [q, topic] of [
      ['省エネの補助金は？', '省エネ'],
      ['省エネの補助金ってありますか？', '省エネ'],
      ['省エネの助成金を教えて', '省エネ'],
      ['省エネに使える補助金はどれ？', '省エネ'],
      ['省エネ補助金の締切はいつ？', '省エネ'],
      ['省エネの補助金はいくらまで出る？', '省エネ'],
      ['いま募集中の省エネの補助金は？', '省エネ'],
      ['えっと、省エネの補助金や助成金は？', '省エネ'],
      ['省エネに関する補助金制度について知りたいです', '省エネ'],
      ['令和8年度の省エネの補助金は？', '省エネ'],
      ['「省エネ」の補助金', '省エネ'],
      ['「省エネ」と「空き家」の補助金は？', '省エネ｜空き家'],
      ['車の補助金は？', '車'],
      ['家を買うときの補助金は？', '家'],
      ['空き家の解体の補助金は？', '空き家 解体'],
      ['働き方改革の助成金は？', '働き方改革'],
      ['障がい者雇用の助成金はありますか', '障がい者雇用'],
      ['子ども食堂の補助金は？', '子ども食堂'],
      ['ものづくりの補助金は？', 'ものづくり'],
      ['がん検診の補助金は？', 'がん検診'],
      ['中小企業が使える半導体の補助金は？', '半導体'],
      ['太陽光パネルの設置の補助金は？', '太陽光パネル'],
      ['設備の導入の補助金は？', '設備 導入'],
      ['Go Toの補助金は？', 'GoTo'],
      ['AIと半導体の補助金は？', 'AI｜半導体'],
      ['AI、半導体の補助金は？', 'AI｜半導体'],
      ['省エネの補助金と空き家の補助金は？', '省エネ｜空き家'],
      ['大阪府の補助金は？', '大阪府'],
      ['大阪の省エネの補助金は？', '大阪府＋省エネ'],
      ['都内で使える創業の補助金は？', '東京都＋創業'],
      ['大阪府のものづくり補助金は？', '大阪府＋ものづくり'],
      ['新潟のお米の補助金は？', '新潟県＋お米'],
      ['賃上げとものづくりの補助金は？', '賃上げ｜ものづくり'],
      ['大阪府堺市の補助金は？', '堺市'],
      ['岡崎市内の補助金は？', '岡崎市'],
      // 英字のあとに空白を打っても同じ。略語が2つ並んだものは、2つの語
      ['IT の補助金は？', 'IT'],
      ['AI と 半導体 の補助金は？', 'AI｜半導体'],
      ['IT AIの補助金は？', 'IT AI'],
      ['Jグランツの省エネの補助金は？', '省エネ'],
      ['EV V2Hの補助金は？', 'EV V2H'],
      // 同じことばでさがす語と話題は、1つに
      ['創業や起業の補助金は？', '創業'],
      ['IT DXの補助金は？', 'IT'],
      // 事業を始める、の言い方
      ['事業を始めたい人の補助金は？', '創業'],
      ['大阪で会社を作るときに使える補助金は？', '大阪府＋創業'],
      ['新しい事業を始めるための補助金は？', '創業'],
      // することの語は、ほかの語があれば外す
      ['省エネの設備投資の補助金は？', '省エネ'],
      ['設備投資の補助金は？', '設備投資'],
      // 同じことを言うだけの、語の終わり
      ['省エネ分野の補助金は？', '省エネ'],
      ['半導体関連の補助金は？', '半導体'],
      ['太陽光等の補助金は？', '太陽光'],
      ['男女平等の補助金は？', '男女平等'],
      ['創業時の補助金は？', '創業'],
      ['創業5年以内に使える補助金は？', '創業'],
      // ほかのたずね方。名詞を先に打つ、さがすことばのような言い方も
      ['省エネの補助金はございますか？', '省エネ'],
      ['省エネの補助金があれば教えてください', '省エネ'],
      ['省エネの補助金がほしいんだけど', '省エネ'],
      ['省エネの補助金について', '省エネ'],
      ['起業したいんだけど補助金ない？', '起業'],
      ['カフェを開くときの補助金は？', 'カフェ 開業'],
      ['補助金 省エネ', '省エネ'],
      ['補助金：省エネ', '省エネ'],
      ['愛知 補助金 創業', '愛知県＋創業'],
      // つなぎのことばの前とあとの英字を、1つの語にしない
      ['SDGsのためのDXの補助金は？', 'SDGs DX'],
      // 都道府県の名前とつながった語。別の語になるもの（東京都立）は分けない
      ['大阪府対象の補助金は？', '大阪府'],
      ['大阪限定の補助金は？', '大阪府'],
      ['大阪府企業立地補助金は？', '大阪府＋企業立地'],
      ['東京都立病院の補助金は？', '東京都立病院'],
      ['東京23区の補助金は？', '東京都'],
      ['東京の23区内の補助金は？', '東京都'],
      ['全国の省エネの補助金は？', '全国＋省エネ'],
      // かなの入った市区町村の名前
      ['福島県いわき市の補助金は？', 'いわき市'],
      ['埼玉県のさいたま市の車の補助金は？', '埼玉県＋さいたま市 車'],
      ['茨城のつくば市で使える補助金は？', '茨城県＋つくば市'],
      ['南あわじ市の創業の補助金は？', '南あわじ市 創業'],
      // 地方の名前。「九州の福岡」のように続けて言えば、せまいほう
      ['九州の補助金は？', '九州'],
      ['関西で使える創業の補助金は？', '関西＋創業'],
      ['東北地方の省エネの補助金は？', '東北＋省エネ'],
      ['九州全域の補助金は？', '九州'],
      ['九州・沖縄の補助金は？', '九州・沖縄'],
      ['中国・四国地方の補助金は？', '中国・四国'],
      ['中国地方の補助金は？', '中国地方'],
      ['1都3県の補助金は？', '1都3県'],
      ['首都圏の創業の補助金は？', '首都圏＋創業'],
      ['九州の福岡の補助金は？', '福岡県'],
      ['九州の福岡県の創業の補助金は？', '福岡県＋創業'],
      // 地方の名前ではじまっても、ほかの語なら、話題のまま。「中国」だけなら、国の名前とみる
      ['東北大学の補助金は？', '東北大学'],
      ['関西国際空港の補助金は？', '関西国際空港'],
      ['中国の補助金は？', '中国'],
      // いくつもの地域（全国のものは、いつもいっしょに答えるので、ほかの地域があれば外す）
      ['大阪と奈良の補助金は？', '大阪府と奈良県'],
      ['東京と大阪の省エネの補助金は？', '東京都と大阪府＋省エネ'],
      ['東京、神奈川、埼玉の補助金は？', '東京都と神奈川県と埼玉県'],
      ['北海道と東北の補助金は？', '北海道と東北'],
      ['九州や福岡の補助金は？', '九州と福岡県'],
      ['全国と大阪の補助金は？', '大阪府'],
      // 話しことば（音声で打つと入る、つなぎのことばや、助詞のない言い方）
      ['あのー省エネの補助金について教えてほしいんですけど', '省エネ'],
      ['えーと、いま募集してる省エネの補助金ある？', '省エネ'],
      ['質問：省エネの補助金は？', '省エネ'],
      ['省エネの補助金を教えてもらえますか？', '省エネ'],
      ['国がやってる省エネの補助金は？', '省エネ'],
      ['省エネとか太陽光とかの補助金ある？', '省エネ｜太陽光'],
      ['蓄電池つけたいんだけど補助金ある？', '蓄電池'],
      ['エアコンを買い替えたら補助金出る？', 'エアコン'],
      ['省エネだと補助金ある？', '省エネ'],
      // 載っている所と、だれが使うか（「うちの工場」の「工場」は話題。「私立」の「私」は、自分のことではない）
      ['このサイトにある省エネの補助金は？', '省エネ'],
      ['Jグランツにある省エネの補助金は？', '省エネ'],
      ['ECサイトの補助金は？', 'ECサイト'],
      ['うちの会社で使える省エネの補助金は？', '省エネ'],
      ['私の店の省エネの補助金は？', '省エネ'],
      ['うちの工場の補助金は？', '工場'],
      ['私立高校の補助金は？', '私立高校'],
      // することの言い方は、題にあることばに
      ['人を雇うときの助成金は？', '雇用'],
      ['社員を増やすための助成金は？', '雇用'],
      ['障がい者を雇うときの助成金は？', '障がい者雇用'],
      // 職の名前は、2つの語で見る（「雇用」だけに当たるものも言えるように）
      ['デザイナーを雇うときの補助金は？', 'デザイナー 雇用'],
      ['マーケティング担当者を雇うときの補助金は？', 'マーケティング担当者 雇用'],
      // 「地域の」は、どの地域とも言っていない。補助金を先に言う聞き方も
      ['地域の防犯カメラの補助金は？', '防犯カメラ'],
      ['補助金で省エネのものは？', '省エネ'],
      ['外国人を採用したい会社の補助金は？', '外国人雇用'],
      ['資格を取らせるための助成金は？', '資格取得'],
      ['社員に研修を受けさせる助成金は？', '研修'],
      ['店を継ぐときの補助金は？', '事業承継'],
      ['親の会社を引き継いだ人の補助金は？', '事業承継'],
      ['空き家を壊すときの補助金は？', '空き家 解体'],
      ['年収の壁の助成金は？', '年収の壁'],
      ['130万円の壁の助成金は？', '年収の壁'],
      ['創業したばかりの会社が使える補助金は？', '創業'],
      ['これから起業する人の補助金は？', '起業'],
      // 「対象」を言う聞き方
      ['東京都が対象の補助金は？', '東京都'],
      ['大阪府を対象にした補助金は？', '大阪府'],
      ['対象が東京都の補助金は？', '東京都'],
      ['北海道だけの補助金は？', '北海道'],
      ['エアコンが対象の補助金は？', 'エアコン'],
      ['省エネを対象とした補助金はある？', '省エネ'],
      // 締切の近いこと（どの答えも、締切の近い順）
      ['締切が近い大阪府の補助金は？', '大阪府'],
      ['省エネの補助金で締切が近いのは？', '省エネ'],
      ['もうすぐ締め切られる省エネの補助金は？', '省エネ'],
      ['締切間近の省エネの補助金は？', '省エネ'],
      // 会社が、働く人の奨学金を返すこと・海外に売ること
      ['奨学金を会社が返してあげるときの補助金は？', '奨学金返還'],
      ['社員の奨学金を肩代わりする会社の補助金は？', '奨学金返還'],
      ['海外に売りたいときの補助金は？', '海外展開'],
      ['外国へ進出する補助金は？', '海外展開'],
      // その会社で働く人は、だれが申し込むかと同じに、話題ではない。1つの語（「社員旅行」）なら、話題
      ['社員の研修の補助金は？', '研修'],
      ['従業員の健康の補助金は？', '健康'],
      ['社員旅行の補助金は？', '社員旅行']
    ] as const)
      expect(say(q), q).toBe(topic);
  });

  it('話題といっしょに、ほかの種類のお金の制度（融資・減税など）も聞かれたら、覚えておく。それだけなら読まない', () => {
    for (const [q, kinds] of [
      ['創業の融資と補助金は？', ['融資']],
      ['創業の補助金や融資は？', ['融資']],
      ['省エネの減税と補助金は？', ['減税']],
      ['IT導入補助金や融資は？', ['融資']],
      ['省エネの補助金は？', undefined]
    ] as const)
      expect(read(q)?.kinds, q).toEqual(kinds);
    for (const q of ['融資と補助金は？', '補助金や融資は？', '東京の融資と補助金は？']) expect(read(q), q).toBeNull();
  });

  it('話題も地域も言わず、Jグランツの補助金を聞いたら、その全部のこと', () => {
    for (const q of ['Jグランツの補助金は？', 'Jグランツで受付中の補助金は？', 'jGrantsの補助金を教えて']) expect(read(q), q).toEqual({ topics: [], places: [], name: '', all: true });
  });

  it('外して答えると、聞かれたこととちがう答えになる語があれば、読まない（これまでの答えのまま）', () => {
    for (const q of [
      // 時・金額・数・ようす
      '今月締切の補助金は？ 来月の省エネの補助金は？ 100万円以上の補助金は？ 高額の補助金は？ 新しい補助金は？ 新しい家の省エネの補助金は？ 年明けの補助金は？ 年度初めの補助金は？ 狙い目の補助金は？ 人気の補助金は？',
      // 人の立場と暮らしのこと（Jグランツの補助金は、人がもらうお金ではない）
      '子育ての補助金は？ 高齢者の補助金は？ 学生が使える補助金は？ 引っ越しの補助金は？ 個人が使える補助金は？ 家賃の補助は？',
      // どこか分からない地域、4つ以上の地域、いくつもの地域か話題を組にしたもの、府省の名前
      '地元の補助金は？ 県内の補助金は？ 地方の補助金は？ 東京、神奈川、千葉、埼玉の補助金は？ 経済産業省の補助金は？ 県庁の補助金は？ 関西のAIと半導体の補助金は？ 東京のAIと半導体の補助金は？',
      // 出し方や、人数・年数の条件。題には書いていない
      '先着順の補助金は？ 抽選の補助金は？ 後払いの補助金は？ 業種別の補助金は？ 都道府県別の補助金は？ 従業員5人の会社の補助金は？ 設立3年の会社の補助金は？',
      // 住む人のこと、都道府県の局、立場だけを言った「全国の」（確かめた制度の一覧で答える）
      '大阪府民の補助金は？ 東京都環境局の補助金は？ NPO向けの全国の補助金は？',
      // 外したもの、決まりのないあたり
      '大阪以外の補助金は？ 東京近郊の補助金は？ 駅周辺の補助金は？',
      // 補助金ではないお金の制度、お金ではない公募、どの補助金のことも言う語
      '融資の補助金は？ 給付金の補助金は？ 意見の公募は？ 委員の公募はある？ 事業の補助金は？ 補助事業の公募は？',
      // 立場のことばに「支援」「対策」の付いたもの
      '子育て支援の補助金は？ 高齢者対策の補助金は？',
      // 決まった言い回しの1字、記号とつながった語
      '緑の基金の補助金は？ R&Dの補助金は？ e-ラーニングの補助金は？ 2分の1の補助金は？',
      // 補助金のほかのこと、いくつもの文
      '省エネの補助金はどうなった？ 省エネの補助金の予算は？ 省エネの補助金と手当の違いは？ 省エネの補助金は増えた？ 半導体の支援は？ 物価高対策の給付金は？ 省エネの制度は？ 省エネは何？補助金は？',
      // 話題が無い
      '補助金は？ いま受付中の補助金は？ 中小企業が使える補助金は？ 補助金の一覧は？ 補助金の締切は？ どんな補助金がある？',
      // 自分のこと・締切の近さ・載っている所だけ
      '私が使える補助金は？ うちの補助金は？ うちの会社の補助金は？ 締切が近い補助金は？ このサイトにある補助金は？ いま募集してる補助金ある？ 中小企業が対象の補助金は？ 個人が対象の補助金は？ 何が対象の補助金？ 対象が広い補助金は？'
    ]
      .join(' ')
      .split(' '))
      expect(say(q), q).toBeNull();
  });

  it('続けて打った、名前のような言い方を、覚えておく（名前で聞かれた制度と見分ける）', () => {
    for (const [q, name] of [
      ['ものづくり補助金の締切は？', 'ものづくり補助金'],
      ['いま、IT導入補助金は？', 'IT導入補助金'],
      ['中小企業の持続化補助金は？', '持続化補助金'],
      ['省エネ補助金制度は？', '省エネ補助金'],
      ['IT導入補助金や融資は？', 'IT導入補助金'],
      ['ものづくりの補助金は？', ''],
      ['省エネに使える補助金は？', ''],
      ['補助金 省エネ', '']
    ] as const)
      expect(read(q)?.name, q).toBe(name);
  });
});

describe('話題で補助金を聞かれたときの答え', () => {
  it('題にそのことばの入った受付中の補助金を、件数と名前で、締切の近い順に。終わったもの・手続きの窓口は数えない。一覧も、同じものだけに絞って開く', () => {
    const { ask, store, model } = setup();
    const a = ask('省エネの補助金は？');
    expect(a.text.split('\n')).toEqual([
      '題や対象に「省エネ」が入っている補助金・助成金は2件です（どれも受付中。締切の近い順）。',
      '・【和泉市】再エネ・省エネ機器設置補助金（大阪府）：受付中・2027年2月1日（月）まで（あと58日）',
      '・小樽市省エネルギー診断補助金（北海道）：上限 5万円（受付中・2027年2月26日（金）まで（あと83日））',
      '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
    ]);
    expect(a.action).toEqual({ label: '受付中の補助金を、「省エネ」で絞って表示', run: list('省エネ') });
    expect(a.sources?.map(s => s.name)).toEqual(['【和泉市】再エネ・省エネ機器設置補助金', '小樽市省エネルギー診断補助金']);
    // 届いたときに開く一覧に並ぶのは、答えが数えたもの
    runViewAction(store, a.action!.run);
    const st = store.getState();
    expect([st.view, st.jgQuery, st.jgArea]).toEqual(['find', '省エネ', '']);
    expect(filterJGrants(model.data.jgrants.items, { query: st.jgQuery, area: st.jgArea }, TODAY).map(g => g.title)).toEqual(a.sources?.map(s => s.name));
  });

  it('ほかの書き方・近いことばでも当て、何で当てたかを言う（空き家＝空家、EV＝電気自動車、太陽光パネル→太陽光、賃上げ→時給）', () => {
    const { ask } = setup();
    expect(ask('空き家の補助金は？').text).toMatch(/^題や対象に「空き家」に近い「空家」が入っている補助金・助成金は1件です（受付中）。\n・空家等除却補助金（長野県）：/);
    // 受付の始まる前のものは、いつからかも
    expect(ask('EVの補助金は？').text.split('\n').slice(0, 2)).toEqual([
      '題や対象に「EV」に近い「電気自動車」が入っている補助金・助成金は1件です（受付前）。',
      '・電気自動車等普及促進対策補助金（埼玉県）：受付前・12月20日（日）から・2027年3月19日（金）まで（あと104日）'
    ]);
    expect(ask('賃上げの助成金は？').text).toMatch(/^題や対象に「賃上げ」に近い「時給」が入っている補助金・助成金は1件です（受付終了）。\n・業務改善助成金（テスト）：/);
    // ほかの字とつながった語も、書きかえて見る
    expect(ask('省エネ診断の補助金は？').text).toMatch(/^題や対象に「省エネ診断」に近い「省エネルギー診断」が入っている補助金・助成金は1件です/);
    // 英字の語は、ほかの英語の途中では当てない（「IT」は「SITE」に当たらない）
    const en = setup({ programs: [], jgrants: { generatedAt: '', items: [jgrant({ id: 'e1', title: 'NEW SITE 整備補助金' }), jgrant({ id: 'e2', title: '中小企業 IT 化補助金' })] } });
    expect(rows(en.ask('ITの補助金は？'))).toEqual([expect.stringContaining('中小企業 IT 化補助金')]);
    expect(en.ask('ITの補助金は？').text).not.toContain('語の途中に');
    // 「IT」で絞った一覧にも「SITE」は並ばない（shared/words.ts の strayAt）ので、届いたときに開く
    runViewAction(en.store, en.ask('ITの補助金は？').action!.run);
    const st = en.store.getState();
    expect(st.jgQuery).toBe('IT');
    expect(filterJGrants(en.model.data.jgrants.items, { query: st.jgQuery, area: st.jgArea }, TODAY).map(g => g.id)).toEqual(['e2']);
    // 右のことばから左へは広げない（「太陽光」のことを聞かれて「家」のものは出さない、「住宅」で「家」も同じ）
    expect(rows(ask('住宅の補助金は？'))).toHaveLength(1);
  });

  it('略した言い方は、「さがす」と同じ表（shared/words.ts）で読む（ケアマネ＝介護支援専門員、原発＝原子力発電）', () => {
    const { ask, model, store } = setup({
      programs: [],
      jgrants: { generatedAt: '', items: [jgrant({ id: 'care', title: '介護支援専門員の資格の更新にかかる費用の補助金' }), jgrant({ id: 'plant', title: '原子力発電施設等の周辺地域の企業立地支援事業' }), jgrant({ id: 'other', title: '展示会の出展の補助金' })] }
    });
    const care = ask('ケアマネの補助金は？');
    expect(care.text).toMatch(/^題や対象に「ケアマネ」に近い「介護支援専門員」が入っている補助金・助成金は1件です/);
    expect(rows(care)).toEqual([expect.stringContaining('介護支援専門員の資格の更新')]);
    // 届いたときに開く一覧も、同じ1件（題に見えている書き方で絞る）
    runViewAction(store, care.action!.run);
    const st = store.getState();
    expect(st.jgQuery).toBe('介護支援専門員');
    expect(filterJGrants(model.data.jgrants.items, { query: st.jgQuery, area: st.jgArea }, TODAY).map(g => g.id)).toEqual(['care']);
    expect(ask('原発の補助金は？').text).toMatch(/^題や対象に「原発」に近い「原子力発電」が入っている補助金・助成金は1件です/);
  });

  it('語の途中に同じ字が入っているだけのものは、数えず、その数と例を言う（「久留米」の「米」、「駐車場」の「車」）', () => {
    const { ask, model } = setup();
    const rice = ask('お米の補助金は？');
    expect(rice.text).toContain('題や対象に「お米」に近い「米」か「コメ」か「水田」が入っている補助金・助成金は、このサイトのデータにありません');
    expect(rice.text).toContain('「久留米」のように、語の途中に同じ字が入っているだけのもの1件は、数えていません。');
    const car = ask('車の補助金は？');
    expect(rows(car).map(r => r.slice(1, r.indexOf('（')))).toEqual(['商用車の電動化促進事業', '電気自動車等普及促進対策補助金']);
    expect(car.text).toContain('「駐車場」のように、語の途中に同じ字が入っているだけのもの1件は、数えていません。');
    // 並ばない理由を答えで言っているので、「車」の一覧（駐車場も並ぶ。だれが見ても関係のない語ではないので）を開く
    expect(car.action?.run).toEqual(list('車'));
    // 「米」の一覧には、久留米市のものは並ばない
    expect(filterJGrants(model.data.jgrants.items, { query: '米', area: '' }, TODAY)).toEqual([]);
  });

  it('「職場環境」の「環境」、「農林水産」の「水産」、「セキュリティトークン」の「セキュリティ」も、途中に入っているだけ', () => {
    const items = ['職場環境改善補助金', '環境配慮型設備補助金', '農林水産物輸出補助金', 'セキュリティトークン発行支援事業', '歯科医師確保事業'].map((title, i) => jgrant({ id: `w${i}`, title }));
    const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items } });
    expect(rows(ask('環境の補助金は？')).map(r => r.slice(1, 9))).toEqual(['環境配慮型設備補']);
    expect(ask('環境の補助金は？').text).toContain('「職場環境」のように、語の途中に同じ字が入っているだけのもの1件は、数えていません。');
    for (const w of ['水産', 'セキュリティ', '医師']) expect(ask(`${w}の補助金は？`).text, w).toMatch(/このサイトのデータにありません[^\n]+\n「[^」]+」のように、語の途中に同じ字が入っているだけのもの1件は、/);
  });

  it('市区町村の名前は、題のはじめの「市」のない書き方でも当てる（「岡崎市」と「岡崎ものづくり支援補助金」）。題の途中・都道府県と同じ名前は、当てない', () => {
    const titles = ['岡崎市工場等建設奨励金', '岡崎ものづくり支援補助金', '【愛知県】岡崎にぎわい補助金', '令和8年度岡崎商店街補助金'];
    const others = ['株式会社岡崎製作所の補助金', '広島空港利用促進補助金', '東広島市創業補助金', '成田空港の若者の補助金', '国立研究開発法人の委託'];
    const items = [...titles.map((title, i) => jgrant({ id: `t${i}`, title, area: '愛知県' })), ...others.map((title, i) => jgrant({ id: `u${i}`, title }))];
    const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items } });
    const a = ask('岡崎市の補助金は？');
    expect(a.text.split('\n')[0]).toBe('題や対象に「岡崎」が入っている補助金・助成金は4件です（どれも受付中。締切の近い順）。');
    expect(rows(a).map(r => r.slice(1, r.indexOf('（')))).toEqual(titles);
    // 題の途中にあるだけのもの・対象の地域がちがうものは、数えずに、題を言う。言ったので、「岡崎」の一覧（それも並ぶ）を開く
    expect(a.text).toContain('\n「岡崎市」ではなく「岡崎」とある題のものは、ほかに1件あります（「株式会社岡崎製作所の補助金」）。\n');
    expect(a.action?.run).toEqual(list('岡崎'));
    expect(ask('広島市の補助金は？').text).toContain('題や対象に「広島市」が入っている補助金・助成金は、このサイトのデータにありません');
    // その名前のままの題が1つも無ければ、その市のものとは数えない
    const b = ask('成田市の補助金は？');
    expect(b.text.split('\n').slice(0, 2)).toEqual([
      expect.stringMatching(/^題や対象に「成田市」が入っている補助金・助成金は、このサイトのデータにありません（/),
      '「成田市」ではなく「成田」とある題のものは、1件あります（「成田空港の若者の補助金」）。'
    ]);
    expect([b.action, b.actions?.[0]?.run]).toEqual([undefined, list('成田')]);
    // 1字の名前（「堺市」）は、「市」を外さない
    expect(ask('堺市の補助金は？').text).toMatch(/^題や対象に「堺市」が入っている補助金・助成金は、このサイトのデータにありません（[^\n]+\n全国が対象のものが5件あります。\nこのサイトに無い制度/);
  });

  it('市区町村の名前だけで聞かれたら、都道府県のときと同じに、全国が対象のものの数とボタンも', () => {
    const items = [
      jgrant({ id: 'a', title: '【倉敷市】実証実験補助金' }),
      jgrant({ id: 'b', title: '省エネ補助金' }),
      jgrant({ id: 'c', title: '令和8年度八王子市創業補助金', area: '東京都' }),
      jgrant({ id: 'd', title: '東広島市創業補助金', area: '広島県' })
    ];
    const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items } });
    const lines = (q: string) => ask(q).text.split('\n').filter(l => /件(?:です|あります)/.test(l));
    // 年度のすぐあとの名前にも当てる
    expect(lines('八王子市の補助金は？')).toEqual([expect.stringMatching(/「八王子市」が入っている補助金・助成金は1件です/), 'このほか、全国が対象のものが2件あります。']);
    // 記録が「全国」のものは、その数に入っている
    expect(lines('倉敷市の補助金は？')).toEqual([expect.stringMatching(/「倉敷市」が入っている補助金・助成金は1件です/), 'これも入れて、全国が対象のものが2件あります。']);
    expect(ask('倉敷市の補助金は？').actions?.map(x => x.run)).toContainEqual(list('', '全国'));
    expect(ask('横浜市の補助金は？').text).toContain('\n全国が対象のものが2件あります。\n');
    // 話題も言われたとき・市区町村を2つ言われたときは、足さない
    for (const q of ['八王子市の創業の補助金は？', '倉敷市と東広島市の補助金は？']) expect(ask(q).text, q).not.toContain('全国が対象のものが');
    // 「市」「区」「村」で終わっても、市区町村の名前ではない語（「都市」「地区」「漁村」）は、ふつうの話題
    const words = setup({ programs: [], jgrants: { generatedAt: '', items: ['都市ガス災害対応補助金', '大規模開発地区企業立地補助金', '農山漁村振興補助金', '京都市創業補助金'].map((title, i) => jgrant({ id: `w${i}`, title })) } });
    for (const [w, title] of [['都市', '都市ガス'], ['地区', '大規模開発地区'], ['農山漁村', '農山漁村']] as const) expect(rows(words.ask(`${w}の補助金は？`)), w).toEqual([expect.stringContaining(title)]);
  });

  it('行は、受け付けているものから、締切の近い順に。受付が終わった制度の締切が近くても、先に並べない', () => {
    const items = [
      jgrant({ id: 'far', title: '宇宙開発補助金（後期）', start: '2026-10-01', end: '2027-02-26' }),
      jgrant({ id: 'near', title: '宇宙開発補助金（前期）', start: '2026-10-01', end: '2027-01-15' }),
      jgrant({ id: 'soon', title: '宇宙旅行補助金', start: '2027-01-10', end: '2027-01-12' })
    ];
    const ended = program({ id: 'end', name: '宇宙産業補助金（テスト）', kind: '補助金', aud: ['biz'], who: '宇宙の会社', status: 'closed', deadline: '2026-11-30', link: link('end') });
    const a = setup({ programs: [ended], jgrants: { generatedAt: '', items } }).ask('宇宙の補助金は？');
    expect(a.text.split('\n')[0]).toBe('題や対象に「宇宙」が入っている補助金・助成金は4件です（受付中 2件・受付前 1件・受付終了 1件。締切の近い順）。');
    expect(rows(a).map(r => /宇宙[^（：]+(?:（.期）)?/.exec(r)?.[0])).toEqual(['宇宙開発補助金（前期）', '宇宙開発補助金（後期）', '宇宙旅行補助金', '宇宙産業補助金']);
  });

  it('続けて打った語は、市区町村の名前のところや、題にあるカタカナの語のところで分けて見る', () => {
    const items = [
      jgrant({ id: 'a', title: '久留米市小規模事業者デジタル化支援補助金', area: '福岡県' }),
      jgrant({ id: 'b', title: 'プラスチック高度リサイクル設備導入事業' }),
      jgrant({ id: 'c', title: '太陽光パネルリサイクル設備導入事業' }),
      jgrant({ id: 'd', title: 'プラスチック代替素材の製造設備導入事業' }),
      jgrant({ id: 'e', title: 'リサイクル拠点整備事業' })
    ];
    const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items } });
    expect(ask('久留米市デジタル化支援補助金は？').text.split('\n')[1]).toBe('「久留米市」と、「デジタル化支援」の両方なら、1件です（受付中）。');
    expect(ask('プラスチックリサイクルの補助金は？').text.split('\n')[1]).toBe('「プラスチック」と、「リサイクル」の両方なら、1件です（受付中）。');
  });

  it('終わりの「ー」があるかないかだけのちがい（「センサー」「センサ」）は、同じことば。打ったほうで言う', () => {
    const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items: [jgrant({ id: 'a', title: '見守りセンサ導入補助金' })] } });
    expect(ask('センサーの補助金は？').text.split('\n')[0]).toBe('題や対象に「センサー」が入っている補助金・助成金は1件です（受付中）。');
    expect(ask('センサの補助金は？').text.split('\n')[0]).toBe('題や対象に「センサ」が入っている補助金・助成金は1件です（受付中）。');
    expect(ask('ボイラーの補助金は？').text.split('\n')[0]).toContain('題や対象に「ボイラー」が入っている補助金・助成金は、このサイトのデータにありません');
  });

  it('受付中の補助金の題の一部を、そのまま打って聞かれたら（話題として読めない題でも）、その補助金', () => {
    const items = [
      jgrant({ id: 'a', title: '【福岡県宗像市】令和8年度 食のまち宗像推進補助金（前期）', area: '福岡県' }),
      jgrant({ id: 'b', title: '令和8年度 育児・介護との両立のためのテレワーク活用促進奨励金', area: '東京都' }),
      jgrant({ id: 'c', title: 'テレワーク環境整備補助金' })
    ];
    const { ask } = setup({ jgrants: { generatedAt: '', items } });
    // 長い名前は、はじめの語だけを話題として読まない（「育児」「介護」）
    for (const [q, id] of [['食のまち宗像推進補助金の締切は？', 0], ['育児・介護との両立のためのテレワーク活用促進奨励金は？', 1]] as const) {
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toMatch(/^題に「.+」が入っている補助金は1件です（受付中）。$/);
      expect(a.sources?.map(x => x.name), q).toEqual([items[id]!.title]);
      expect(a.action?.run, q).toMatchObject({ kind: 'programs', aud: 'jgrants' });
    }
    // 短い言い方は、話題として読む
    expect(ask('テレワークの補助金は？').text.split('\n')[0]).toContain('「テレワーク」が入っている補助金・助成金は2件です');
  });

  describe('題をぜんぶ、そのまま打って（貼って）聞かれたら（pastedGrant）', () => {
    const items = [
      jgrant({ id: 'med', title: '令和8年度先端医療機器アクセラレーションプロジェクト（継続）', area: '東京都', end: '2026-12-17', maxAmount: 100_000_000 }),
      jgrant({ id: 'kan', title: '感染症対策設備整備事業', end: '2026-12-25' }),
      jgrant({ id: 'kan2', title: '感染症対策設備整備事業（第2回）', end: '2027-01-29' }),
      jgrant({ id: 'old', title: '終わった回の大学連携推進事業', end: '2026-12-01' }),
      jgrant({ id: 'desk', title: '令和7年度 運営費補助金（実績報告）', end: '2027-03-31', procedure: true }),
      jgrant({ id: 'short', title: '創業補助金' })
    ];
    const { ask } = setup({ jgrants: { generatedAt: '', items } });

    it('話題にも予算の名前にも読まず（「医療」）、その補助金の締切と上限を答えて、一覧でそれを出す。聞き方・かっこ・全角と半角は問わない', () => {
      const title = items[0]!.title;
      for (const q of [title, `${title}の締切は？`, `「${title}」の締切は近い？`, `${title}について教えて`, title.normalize('NFKC')]) {
        const a = ask(q);
        expect(a.text.split('\n'), q).toEqual([
          'この題の補助金は1件です（受付中）。',
          `・${title}（東京都）：上限 1億円（受付中・12月17日（木）まで（あと12日））`,
          '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
        ]);
        expect(a.action, q).toEqual({ label: '一覧で、この補助金を表示', run: list(title) });
        expect(a.sources?.map(x => x.name), q).toEqual([title]);
      }
    });

    it('ほかの題がその中に入っていれば、長いほう。短いほうを打てば、その題のもの', () => {
      expect(rows(ask('感染症対策設備整備事業（第2回）の締切は？'))).toEqual([expect.stringMatching(/^・感染症対策設備整備事業（第2回）/)]);
      expect(rows(ask('感染症対策設備整備事業の締切は？'))).toEqual([expect.stringMatching(/^・感染症対策設備整備事業（全国）/)]);
    });

    it('受付の終わった公募は、そう。新しい申請を受け付けていない窓口は、数えずにそう言う。どちらも、一覧は開かない', () => {
      const old = ask('終わった回の大学連携推進事業は？');
      expect(old.text).toContain('この題の補助金は1件です（受付終了）。');
      expect(old.action).toBeUndefined();
      const desk = ask('令和7年度 運営費補助金（実績報告）');
      expect(desk.text.split('\n')[0]).toBe('「令和7年度 運営費補助金（実績報告）」は、新しい申請を受け付けていない窓口です（採択されたあとの手続きなど）。');
      expect(rows(desk)).toEqual([]);
      expect(desk.action).toBeUndefined();
    });

    it('同じ公募の、人が確かめた制度があれば、その制度のいつもの答え', () => {
      const page = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ0000099TwinAA';
      const twin = jgrant({ id: 'a0WfQ0000099TwinAA', title: '令和8年度 水素ステーション整備補助金', end: '2027-01-20', url: page });
      const { ask } = setup({
        programs: [call({ id: 'h2', name: '水素ステーション補助金（テスト）', deadline: '2027-01-20', link: { name: 'Jグランツ', url: page } })],
        jgrants: { generatedAt: '', items: [twin] }
      });
      expect(ask(twin.title).text).toMatch(/^水素ステーション補助金（テスト）は、/);
      expect(ask(`${twin.title}はまだ申し込める？`).text).toMatch(/^・水素ステーション補助金（テスト）：受付中/);
    });

    it('短い題（「創業補助金」）は、話題として読む。題の一部だけのときも、ここでは答えない', () => {
      expect(ask('創業補助金は？').text.split('\n')[0]).toMatch(/^題や対象に「創業」が入っている/);
      expect(ask('先端医療機器の補助金は？').text.split('\n')[0]).toMatch(/^題や対象に「先端医療機器」が入っている/);
    });
  });

  describe('締め切る日を言って聞かれたら（dueAnswer。日の読み方は due.test.ts）', () => {
    const { ask } = setup();

    it('その日のあいだに締め切るものを、確かめた制度も一緒に、数と名前で。もう終わったものは入れない', () => {
      const a = ask('今月締切の補助金は？');
      expect(a.text.split('\n')).toEqual([
        '12月31日（木）までに締め切る補助金・助成金は4件です（どれも受付中。締切の近い順）。',
        expect.stringMatching(/^・ものづくり商業サービス補助金（テスト）：/),
        expect.stringMatching(/^・デジタル化・AI導入補助金（テスト）：/),
        expect.stringMatching(/^・既存住宅流通活性化事業（/),
        expect.stringMatching(/^・久留米市デジタル化支援補助金（福岡県）：/),
        '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
      ]);
      // 一覧は日では絞れないので、押したときだけ
      expect(a.action).toBeUndefined();
      expect(a.actions).toEqual([{ label: '受付中の補助金を表示', run: list('') }]);
      expect(ask('12月25日締切の補助金は？').text.split('\n')[0]).toBe('12月25日（金）に締め切る補助金・助成金は2件です（どれも受付中。締切の近い順）。');
      expect(ask('来週締切の補助金は？').text.split('\n')[0]).toBe('12月7日（月）から12月13日（日）までに締め切る補助金・助成金は、このサイトのデータにありません。');
    });

    it('1件も無ければ、そのあとで早く締め切るものを3件', () => {
      const a = ask('明日締切の補助金は？');
      expect(a.text.split('\n').slice(0, 2)).toEqual(['12月6日（日）に締め切る補助金・助成金は、このサイトのデータにありません。', 'そのあとで、早く締め切るのは次のものです。']);
      expect(rows(a).map(l => l.slice(1, l.indexOf('：')))).toEqual(['ものづくり商業サービス補助金（テスト）', 'デジタル化・AI導入補助金（テスト）', expect.stringMatching(/^既存住宅流通活性化事業/)]);
    });

    it('話題や地域も言えば、その答えに、そのうち何件がその日のあいだに締め切るかを足す', () => {
      expect(ask('来月締切の東京都の補助金は？').text).toContain('\nこのうち、2027年1月1日（金）から1月31日（日）までに締め切るのは1件です。\n');
      expect(ask('今月締切の省エネの補助金は？').text).toContain('\n12月31日（木）までに締め切るものは、この中にありません。\n');
    });

    it('「来月も申し込める」なら、来月になっても受け付けているもの', () => {
      const a = ask('来月も申し込める補助金は？');
      expect(a.text.split('\n')[0]).toMatch(/^2027年1月1日（金）以降に締め切る補助金・助成金は\d+件です/);
      expect(a.text).not.toContain('ものづくり商業サービス補助金');
    });

    it('日のほかに読めないことばがあれば、これまでの答えのまま（絞っていないと言う）', () => {
      expect(ask('今月締切の審査がない補助金は？').text.split('\n')[0]).toBe('聞かれた話題や条件では、絞っていない一覧です。');
    });
  });

  describe('上限額の大きさを言って聞かれたら（大きさの読み方は size.test.ts）', () => {
    const items = [...GRANTS, jgrant({ id: 'g-big', title: '電動トラック導入事業', area: '全国', end: '2027-02-10', maxAmount: 17_500_000_000 }), jgrant({ id: 'g-old', title: '終わった大きな補助金', area: '全国', end: '2026-12-01', maxAmount: 90_000_000_000 })];
    const { ask } = setup({ jgrants: { generatedAt: '2026-12-04T22:00:00.000Z', items } });

    it('受付中のもののうち、上限額の記録があるものを、額の大きい順に。確かめた制度も一緒に', () => {
      const a = ask('一番大きい補助金は？');
      const lines = a.text.split('\n');
      expect(lines[0]).toMatch(/^受付中の補助金・助成金は\d+件です。$/);
      expect(lines[1]).toBe('このうち、上限額の記録があるのは5件です（額の大きい順）。');
      expect(rows(a).map(l => l.slice(1, l.indexOf('：')))).toEqual(['電動トラック導入事業（全国）', 'ものづくり商業サービス補助金（テスト）', 'デジタル化・AI導入補助金（テスト）', '久留米市デジタル化支援補助金（福岡県）', '小樽市省エネルギー診断補助金（北海道）']);
      // 上限額の欄に、事業全体の予算額が書いてあることがある（1億円からの額があるときだけ言う）
      expect(a.text).toContain('上限額はJグランツの記録のままです。1件の申請の上限ではなく、事業全体の予算額が書かれていることもあります。');
      expect(a.text).toMatch(/\n上限額の記録が無い\d+件は、くらべていません。\n/);
      // 一覧は額では絞れないので、押したときだけ
      expect(a.action).toBeUndefined();
      expect(a.actions).toEqual([{ label: '受付中の補助金を表示', run: list('') }]);
    });

    it('いくら以上・以下。合うものが無ければ、そう言う', () => {
      expect(ask('1億円以上の補助金は？').text.split('\n')[1]).toBe('このうち、上限額が1億円以上と記録されているのは1件です。');
      const small = ask('10万円以下の補助金は？');
      expect(rows(small).map(l => l.slice(1, l.indexOf('：')))).toEqual(['小樽市省エネルギー診断補助金（北海道）']);
      expect(small.text).not.toContain('事業全体の予算額');
      expect(ask('200億円以上の補助金は？').text.split('\n')[1]).toBe('上限額が200億円以上と記録されているものは、この中にありません。');
    });

    it('話題や地域や締切の日も言えば、その答えに、そのうち何件がそうかを足す', () => {
      const text = ask('上限が10万円以下の省エネの補助金は？').text;
      expect(text.split('\n')[0]).toMatch(/^題や対象に「省エネ」/);
      expect(text).toContain('\nこのうち、上限額が10万円以下と記録されているのは1件です。\n');
      expect(text).toContain('・小樽市省エネルギー診断補助金');
      const due = ask('今月締切で一番大きい補助金は？').text.split('\n');
      expect(due[0]).toMatch(/^12月31日（木）までに締め切る補助金・助成金は4件です/);
      expect(due[1]).toBe('このうち、上限額の記録があるのは3件です（額の大きい順）。');
    });
  });

  it('Jグランツの補助金を聞かれたら、受付中の補助金の全部の数と、締切の近いもの。一覧も全部を開く', () => {
    const { ask } = setup();
    for (const q of ['Jグランツの補助金は？', 'Jグランツの受付中の補助金を教えて']) {
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toBe('受付中の補助金（Jグランツ）は10件です（受付中 9件・受付前 1件。締切の近い順）。');
      expect(rows(a)[0], q).toMatch(/^・既存住宅流通活性化事業（/);
      expect(a.text, q).toContain('\nほかに5件あります。\n');
      expect(a.action, q).toEqual({ label: '受付中の補助金を表示', run: list('') });
    }
  });

  it('このサイトで確かめた補助金・助成金も、一緒に数える（名前と対象を見る）。ほかの種類（融資・手当）は、別に名前だけ', () => {
    const { ask } = setup();
    const a = ask('開業の補助金は？');
    expect(a.text.split('\n')).toEqual([
      '題や対象に「創業」が入っている補助金・助成金は1件です（受付終了）。'.replace('に「創業」', 'に「開業」に近い「創業」'),
      '・小規模事業者持続化補助金（創業型・テスト）：上限 200万円（受付終了）',
      '補助金・助成金のほかでは、「新規開業資金（テスト）」（融資・通年）があります。',
      '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
    ]);
    // Jグランツに当たるものが無ければ、制度の画面へのボタンだけ。画面は動かさない
    expect(a.action).toBeUndefined();
    expect(a.actions?.map(x => x.run)).toEqual([{ kind: 'programs', aud: 'all' }]);
    const b = ask('設備投資の補助金は？');
    expect(rows(b)).toEqual(['・ものづくり商業サービス補助金（テスト）：上限 100万円（受付中・12月20日（日）まで（あと15日））']);
  });

  it('同じ公募がJグランツにもあれば、確かめた制度のほうだけを1件に数える', () => {
    const page = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ0000099TwinAA';
    const twin = jgrant({ id: 'a0WfQ0000099TwinAA', title: '令和8年度 水素ステーション整備補助金', end: '2027-01-20', url: page });
    const { ask } = setup({
      programs: [call({ id: 'h2', name: '水素ステーション補助金（テスト）', deadline: '2027-01-20', link: { name: 'Jグランツ', url: page } })],
      jgrants: { generatedAt: '', items: [twin, jgrant({ id: 'g-h2-other', title: '水素自動車の導入補助金', end: '2027-02-10' })] }
    });
    const a = ask('水素の補助金は？');
    expect(a.text.split('\n')[0]).toBe('題や対象に「水素」が入っている補助金・助成金は2件です（どれも受付中。締切の近い順）。');
    expect(rows(a)).toEqual([
      '・水素ステーション補助金（テスト）：上限 100万円（受付中・2027年1月20日（水）まで（あと46日））',
      '・水素自動車の導入補助金（全国）：受付中・2027年2月10日（水）まで（あと67日）'
    ]);
    // 一覧には並ばない、確かめた制度の数も言う
    expect(a.text).toContain('\nこのうち1件は受付中の補助金（Jグランツ）、1件はこのサイトで確かめた制度です。\n');
    // 「水素」の一覧には、数えなかったほう（同じ公募）も並ぶが、答えの制度と同じものなので、開く
    expect(a.action?.run).toEqual(list('水素'));
  });

  it('5件より多ければ、はじめの5件と、残りの数', () => {
    const many = Array.from({ length: 8 }, (_, i) => jgrant({ id: `m${i}`, title: `水素の補助金 その${i}`, end: `2027-01-${String(20 - i).padStart(2, '0')}` }));
    const a = setup({ jgrants: { generatedAt: '', items: many } }).ask('水素の補助金は？');
    expect(a.text.split('\n')[0]).toContain('8件です');
    expect(rows(a).map(r => r.slice(1, r.indexOf('（')))).toEqual([7, 6, 5, 4, 3].map(i => `水素の補助金 その${i}`));
    expect(a.text).toContain('\nほかに3件あります。\n');
    expect(a.sources).toHaveLength(5);
  });

  it('1件も無ければ、無いと言い、いくつの中を見たかを言う。画面は動かさない。サイトのほかの所に当たるときだけ、さがすボタンを先に', () => {
    const { ask, model } = setup();
    const n = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, TODAY).length;
    const a = ask('半導体の補助金は？');
    expect(a.text.split('\n')).toEqual([
      `題や対象に「半導体」が入っている補助金・助成金は、このサイトのデータにありません（受付中の補助金（Jグランツ）${n}件と、このサイトで確かめた補助金・助成金4件の中）。`,
      'このサイトに無い制度もあるので、担当省庁や市区町村のページで確かめてください。'
    ]);
    expect(a.action).toBeUndefined();
    expect(a.actions?.map(x => x.run)).toEqual([{ kind: 'programs', aud: 'all' }]);
    const b = ask('半導体の補助金は？', w => w === '半導体');
    expect(b.text).toContain('\n「半導体」の出てくるものは、下のボタンで、サイトの中をさがせます。\n');
    expect(b.actions?.map(x => x.run)).toEqual([
      { kind: 'search', query: '半導体' },
      { kind: 'programs', aud: 'all' }
    ]);
  });

  it('そのままでは無いとき、一部の語や、終わりの「購入」「対策」を外したことばで当たれば、そう分けて言う。一覧は押したときだけ開く', () => {
    const { ask } = setup();
    const a = ask('EV購入の補助金は？');
    // 語の中を書きかえて見たことば（「電気自動車購入」）は、言わない
    expect(a.text.split('\n').slice(0, 2)).toEqual([expect.stringMatching(/^題や対象に「EV購入」が入っている補助金・助成金は、このサイトのデータにありません/), '「電気自動車」なら、1件です（受付前）。']);
    expect(a.action).toBeUndefined();
    expect(a.actions?.[0]?.run).toEqual(list('電気自動車'));
    const b = ask('空き家の改修の補助金は？');
    expect(b.text).toContain('「空き家」か「空家」と、「改修」か「リフォーム」の両方が入っている補助金・助成金は、このサイトのデータにありません');
    expect(b.text).toContain('\n「空家」だけなら、1件です（受付中）。\n');
    // 語が2つなら、終わりの語（聞かれたもの）から
    const { ask: at } = setup({ programs: [], jgrants: { generatedAt: '', items: [jgrant({ id: 'x1', title: '商店街にぎわい補助金' }), jgrant({ id: 'x2', title: '空き店舗改修補助金' })] } });
    const c = at('商店街の空き店舗の補助金は？');
    expect(c.text.split('\n')[1]).toBe('「空き店舗」だけなら、1件です（受付中）。');
    // ほかの語は、件数とボタンだけ
    expect(c.text).toContain('\n「商店街」だけなら、1件です（受付中）。\n対象や条件');
    expect(c.actions?.map(x => x.run)).toEqual([list('空き店舗'), list('商店街')]);
    // 市区町村の名前があれば、それを先に
    expect(ask('和泉市の半導体の補助金は？').text.split('\n')[1]).toBe('「和泉市」だけなら、1件です（受付中）。');
    expect(at('空き店舗化の補助金は？').text.split('\n')[1]).toBe('「空き店舗」なら、1件です（受付中）。');
  });

  it('前の名前（IT導入補助金）で当たった制度は、いまの名前の行に、前の名前も書く', () => {
    const { ask } = setup();
    const row = '・デジタル化・AI導入補助金（テスト）（前の名前は「IT導入補助金」）：上限 100万円（受付中・12月25日（金）まで（あと20日））';
    expect(rows(ask('東京都のIT導入の補助金は？'))).toEqual([row]);
    expect(rows(ask('IT導入と半導体の補助金は？'))).toEqual([row]);
    // いまの名前にも入っていることば（「AI」「導入」）なら、書かない
    expect(rows(ask('東京都のAI導入の補助金は？'))).toEqual([row.replace('（前の名前は「IT導入補助金」）', '')]);
    // ほかに当たるものが無ければ、その制度の答え
    expect(ask('IT導入に使える補助金は？').text).toMatch(/^デジタル化・AI導入補助金（テスト）は、/);
  });

  it('いっしょに聞かれた融資・減税も答える：確かめた制度にあれば、その名前。無ければ、無いと言う', () => {
    const { ask } = setup();
    expect(ask('開業の融資と補助金は？').text).toContain('\n補助金・助成金のほかでは、「新規開業資金（テスト）」（融資・通年）があります。\n');
    expect(ask('省エネの減税と補助金は？').text).toContain('\nいっしょに聞かれた「減税」で、「省エネ」が名前や対象に入っているものは、このサイトで確かめた制度の中にありません。\n');
  });

  it('立場や業種を言って聞かれて、題にそのことばが無ければ、その立場の制度の一覧も続ける', () => {
    // 業種の名前（漁師・薬局・工務店など）は、立場のことばの一覧（中小企業・事業者など）に無くても、事業者
    for (const q of ['漁師が使える補助金は？', '薬局の補助金は？', '工務店が使える補助金は？']) expect(setup().ask(q).text, q).toMatch(/このサイトのデータにありません[^]+\n話題を限らなければ、事業者・中小企業が対象の制度は/);
    expect(setup().ask('タクシー会社が使える補助金は？').text).toContain('\n話題を限らなければ、事業者・中小企業が対象の制度は');
    const npo = program({ id: 'npo', name: '休眠預金の助成（テスト）', kind: '助成', aud: ['npo'], who: '社会の課題に取り組むNPO', link: link('npo') });
    expect(setup({ programs: [...PROGRAMS, npo] }).ask('社会福祉法人の補助金は？').text).toContain('\n話題を限らなければ、NPO・団体が対象の制度は1件です');
    // 語の一部に「法人」「屋」「業」「店」「団体」があるだけの語は、立場ではない
    for (const w of ['半導体', '法人税', '名古屋', '部屋', '残業', '卒業', '開店', '団体旅行', '個人情報保護']) expect(setup().ask(`${w}の補助金は？`).text, w).not.toContain('話題を限らなければ');
    const a = setup().ask('飲食店が使える補助金は？');
    expect(a.text).toContain('題や対象に「飲食店」に近い「飲食」が入っている補助金・助成金は、このサイトのデータにありません');
    expect(a.text).toContain('\n話題を限らなければ、事業者・中小企業が対象の制度は5件です');
    expect(a.actions?.map(x => x.run)).toEqual([
      { kind: 'programs', aud: 'biz' },
      { kind: 'programs', aud: 'jgrants' }
    ]);
    expect(a.action).toBeUndefined();
  });

  it('いくつかの話題を言えば、話題ごとに答える。一覧は、押したときだけ開く', () => {
    const a = setup().ask('介護と半導体の補助金は？');
    expect(a.text.split('\n').filter(l => l.startsWith('題や対象に')).map(l => l.slice(0, 32))).toEqual(['題や対象に「介護」が入っている補助金・助成金は1件です（受付中）', '題や対象に「半導体」が入っている補助金・助成金は、このサイトのデ']);
    expect(a.action).toBeUndefined();
    expect(a.actions?.map(x => x.run)).toEqual([list('介護')]);
  });

  describe('地域を言って聞かれたとき', () => {
    it('その地域のものを数え、全国が対象のものの数と、地域の記録が一部しか無いものは、分けて言う', () => {
      const { ask } = setup();
      const a = ask('大阪の補助金は？');
      expect(a.text.split('\n')).toEqual([
        '受付中の補助金（Jグランツ）のうち、大阪府が対象のものは1件です（受付中）。',
        '・【和泉市】再エネ・省エネ機器設置補助金（大阪府）：受付中・2027年2月1日（月）まで（あと58日）',
        'このほか、全国が対象のものが2件あります。',
        '対象の地域が「北海道・宮城県・茨城県など15地域」のように一部しか記録に無いもの1件は、大阪府が対象か分からないので、数えていません。',
        '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
      ]);
      expect(a.action).toEqual({ label: '受付中の補助金を、大阪府で絞って表示', run: list('', '大阪府') });
      expect(a.actions?.map(x => x.run)).toEqual([list('', '全国')]);
    });

    it('多くの地域が対象の補助金は、聞かれた地域の名前を前に出す（なぜ並ぶのかが分かるように）', () => {
      const many = '北海道、宮城県、茨城県、滋賀県、京都府、大阪府';
      const { ask } = setup({ jgrants: { generatedAt: '2026-12-04T22:00:00.000Z', items: [jgrant({ id: 'm', title: '既存住宅の流通の補助金', area: many, end: '2026-12-25' })] } });
      const row = (q: string): string | undefined => rows(ask(q))[0];
      expect(row('京都の補助金は？')).toMatch(/^・既存住宅の流通の補助金（京都府、北海道、ほか4地域）：/);
      expect(row('関西の補助金は？')).toMatch(/^・既存住宅の流通の補助金（滋賀県、京都府、ほか4地域）：/);
      expect(row('住宅の補助金は？')).toMatch(/^・既存住宅の流通の補助金（北海道、宮城県、ほか4地域）：/);
    });

    it('地域の並びの中に名前があれば数え、一覧も同じ地域で絞る（「北海道・宮城県・茨城県など15地域」）', () => {
      const a = setup().ask('茨城県の補助金は？');
      expect(rows(a).map(r => r.slice(1, r.indexOf('（')))).toEqual(['既存住宅流通活性化事業']);
      expect(a.action?.run).toEqual(list('', '茨城県'));
      expect(filterJGrants(GRANTS, { query: '', area: '茨城県' }, TODAY).map(g => g.title)).toEqual(['既存住宅流通活性化事業']);
    });

    it('地方の名前なら、その中のどれかの都道府県が対象のもの。どの都道府県として見たかも言い、一覧も同じ地方で絞って開く', () => {
      const { ask, store, model } = setup();
      const a = ask('関西の補助金は？');
      expect(a.text.split('\n')).toEqual([
        '受付中の補助金（Jグランツ）のうち、関西（滋賀県・京都府・大阪府・兵庫県・奈良県・和歌山県）が対象のものは1件です（受付中）。',
        '・【和泉市】再エネ・省エネ機器設置補助金（大阪府）：受付中・2027年2月1日（月）まで（あと58日）',
        'このほか、全国が対象のものが2件あり、そのうち1件は題に「京都」が入っています（「京都市企業立地促進制度補助金」）。',
        '対象の地域が「北海道・宮城県・茨城県など15地域」のように一部しか記録に無いもの1件は、関西が対象か分からないので、数えていません。',
        '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
      ]);
      expect(a.action).toEqual({ label: '受付中の補助金を、関西で絞って表示', run: list('', '関西') });
      runViewAction(store, a.action!.run);
      const st = store.getState();
      expect(st.jgArea).toBe('関西');
      expect(filterJGrants(model.data.jgrants.items, { query: st.jgQuery, area: st.jgArea }, TODAY).map(g => g.id)).toEqual(['g-shoene-a']);
      // 「15地域」の中の1つでも、その地方の都道府県なら数える
      expect(rows(ask('東北の補助金は？')).map(r => r.slice(1, r.indexOf('（')))).toEqual(['既存住宅流通活性化事業']);
      // 話題もいっしょに
      const b = ask('関東の車の補助金は？');
      expect(b.text.split('\n')[0]).toBe('題や対象に「車」が入っている補助金・助成金で、関東（茨城県・栃木県・群馬県・埼玉県・千葉県・東京都・神奈川県）が対象のものは1件です（受付前）。');
      expect(b.action?.run).toEqual(list('車', '関東'));
      expect(ask('四国の空き家の補助金は？').text).toContain('四国（徳島県・香川県・愛媛県・高知県）が対象のものも、全国が対象のものも、このサイトのデータにありません');
      expect(ask('四国の補助金は？').text.split('\n')[0]).toBe('受付中の補助金（Jグランツ）10件の中に、対象の地域が四国（徳島県・香川県・愛媛県・高知県）と記録されたものはありません。');
    });

    it('地域を2つ以上言えば、地域ごとに数と名前を。一覧は1つに決まらないので、どれも押したときだけ開く', () => {
      const a = setup().ask('大阪と福岡と高知の補助金は？');
      expect(a.text.split('\n')).toEqual([
        '受付中の補助金（Jグランツ）10件を、対象の地域の記録で見ました。',
        '大阪府が対象のものは、1件です（受付中）。',
        '・【和泉市】再エネ・省エネ機器設置補助金（大阪府）：受付中・2027年2月1日（月）まで（あと58日）',
        '福岡県が対象のものは、1件です（受付中）。',
        '・久留米市デジタル化支援補助金（福岡県）：上限 20万円（受付中・12月28日（月）まで（あと23日））',
        '高知県が対象と記録されたものは、ありません。',
        'このほか、全国が対象のものが2件あります。',
        '対象の地域が「北海道・宮城県・茨城県など15地域」のように一部しか記録に無いもの1件は、大阪府と福岡県と高知県が対象か分からないので、数えていません。',
        '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
      ]);
      expect([a.action, a.actions?.map(x => x.run)]).toEqual([undefined, [list('', '大阪府'), list('', '福岡県'), list('', '全国')]]);
      const b = setup().ask('北海道と大阪の省エネの補助金は？');
      expect(b.text.split('\n').slice(0, 4)).toEqual([
        '題や対象に「省エネ」が入っている補助金・助成金で、北海道が対象のものは1件です（受付中）。',
        '・小樽市省エネルギー診断補助金（北海道）：上限 5万円（受付中・2027年2月26日（金）まで（あと83日））',
        '大阪府が対象のものは、1件です（受付中）。',
        '・【和泉市】再エネ・省エネ機器設置補助金（大阪府）：受付中・2027年2月1日（月）まで（あと58日）'
      ]);
      expect([b.action, b.actions?.map(x => x.run)]).toEqual([undefined, [list('省エネ', '北海道'), list('省エネ', '大阪府')]]);
      expect(setup().ask('高知と香川の空き家の補助金は？').text).toContain('高知県と香川県が対象のものも、全国が対象のものも、このサイトのデータにありません');
    });

    it('題にその名前があるだけのもの（対象の地域の記録は「全国」）は、数に入れずに分けて言う。「東京都」の「京都」は数えない', () => {
      const { ask, model } = setup();
      const kyoto = ask('京都の補助金は？');
      // 記録が京都府のものは無い：そう言ってから、題にあるものを並べる
      expect(kyoto.text.split('\n')[0]).toBe('受付中の補助金（Jグランツ）に、対象の地域の記録が京都府のものはありませんが、題に「京都」が入っているものは1件です（受付中）。');
      expect(rows(kyoto).map(r => r.slice(1, r.indexOf('（')))).toEqual(['京都市企業立地促進制度補助金']);
      // 「京都府」で絞った一覧には並ばないので、題の「京都」で絞った一覧を開く（東京都のものは並ばない）
      expect(kyoto.action?.run).toEqual(list('京都'));
      expect(filterJGrants(model.data.jgrants.items, { query: '京都', area: '' }, TODAY).map(g => g.title)).toEqual(['京都市企業立地促進制度補助金']);
      expect(kyoto.text).toContain('\nこれも入れて、全国が対象のものが2件あります。\n');
      // 記録が東京都のものがある：数えるのはそれだけ。題に「東京」があるものは、別の行で
      const tokyo = setup({ jgrants: { generatedAt: '', items: [...GRANTS, jgrant({ id: 'g-port', title: '東京港物流効率化事業', area: '全国', end: '2027-03-30' })] } }).ask('東京の補助金は？');
      expect(tokyo.text.split('\n')).toEqual([
        '受付中の補助金（Jグランツ）のうち、東京都が対象のものは2件です（どれも受付中。締切の近い順）。',
        '・駐車場整備補助金（東京都）：受付中・2027年1月15日（金）まで（あと41日）',
        '・介護ロボット導入支援事業（東京都）：受付中・2027年2月15日（月）まで（あと72日）',
        'このほか、全国が対象のものが3件あり、そのうち1件は題に「東京」が入っています（「東京港物流効率化事業」）。',
        '対象の地域が「北海道・宮城県・茨城県など15地域」のように一部しか記録に無いもの1件は、東京都が対象か分からないので、数えていません。',
        '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。'
      ]);
      expect(tokyo.action?.run).toEqual(list('', '東京都'));
    });

    it('話題も言えば、その地域のものと、全国が対象のもの（確かめた制度も）を分けて言う。どちらも無ければ、そう言う', () => {
      const { ask } = setup();
      const a = ask('東京の創業の補助金は？');
      expect(a.text.split('\n').slice(0, 3)).toEqual([
        expect.stringMatching(/^題や対象に「創業」か「起業」か「開業」が入っている補助金・助成金で、東京都が対象のものは、このサイトのデータにありません（/),
        '全国が対象のものは、1件です（受付終了）。',
        '・小規模事業者持続化補助金（創業型・テスト）：上限 200万円（受付終了）'
      ]);
      const b = ask('大阪の省エネの補助金は？');
      expect(b.text.split('\n')[0]).toBe('題や対象に「省エネ」が入っている補助金・助成金で、大阪府が対象のものは1件です（受付中）。');
      expect(b.action?.run).toEqual(list('省エネ', '大阪府'));
      expect(ask('沖縄の空き家の補助金は？').text).toContain('沖縄県が対象のものも、全国が対象のものも、このサイトのデータにありません');
      // そのままでは無いとき、言いかえたことばで、その地域と全国のもの。一覧は、押したときだけ開く
      const c = ask('大阪の省エネ対策の補助金は？');
      expect(c.text.split('\n').slice(0, 3)).toEqual([
        expect.stringMatching(/^題や対象に「省エネ対策」が入っている補助金・助成金で、大阪府が対象のものも、全国が対象のものも、このサイトのデータにありません（/),
        '「省エネ」なら、大阪府が対象のものは、1件です（受付中）。',
        expect.stringMatching(/^・【和泉市】再エネ・省エネ機器設置補助金（大阪府）：/)
      ]);
      expect([c.action, c.actions?.[0]?.run]).toEqual([undefined, list('省エネ', '大阪府')]);
    });

    it('その地域の記録が1件も無ければ、そう言い、全国が対象のものの数を。題に市区町村の名前があるもの（記録は「全国」）が、その中にあることも言う', () => {
      expect(setup().ask('高知県の補助金は？').text.split('\n').slice(0, 2)).toEqual([
        '受付中の補助金（Jグランツ）10件の中に、対象の地域が高知県と記録されたものはありません。',
        '全国が対象のものが2件あります（題に市区町村の名前があるもの1件も、「全国」と記録されています）。'
      ]);
      // ほかの都道府県と記録されたものは、題に同じ字があっても数えない（「河内長野市」は、長野県ではない）
      const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items: [jgrant({ id: 'k', title: '【大阪府河内長野市】創業補助金', area: '大阪府' }), jgrant({ id: 'n', title: '長野の創業補助金', area: '長野県' })] } });
      expect(rows(ask('長野県の補助金は？'))).toEqual([expect.stringContaining('長野の創業補助金')]);
      expect(rows(ask('長野の創業の補助金は？'))).toEqual([expect.stringContaining('長野の創業補助金')]);
    });

    it('全国が対象のものに、題にほかの地域の名前があるものがまじっていれば、そのことを言う', () => {
      const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items: [jgrant({ id: 'k', title: '京都市企業立地促進補助金' }), jgrant({ id: 'e', title: '今治市企業立地奨励金', area: '愛媛県' }), jgrant({ id: 'z', title: '企業立地調査補助金' })] } });
      const a = ask('愛媛の企業立地の補助金は？');
      expect(a.text).toContain('\n題に市や県の名前があるもの（「京都市企業立地促進補助金」）は、全国から申し込めても、その地域での事業が対象のことがあります。\n');
      expect(a.actions?.map(x => x.run)).toEqual([list('企業立地', '全国')]);
    });

    it('その地域に無ければ、言いかえたことばで、その地域のものも見る（全国のものがあっても）', () => {
      const { ask } = setup({ programs: [], jgrants: { generatedAt: '', items: [jgrant({ id: 'k', title: '岡崎市創業補助金', area: '愛知県' }), jgrant({ id: 'z', title: '創業支援事業補助金' })] } });
      expect(ask('愛知県の創業支援の補助金は？').text.split('\n').filter(l => /ありません|件です/.test(l))).toEqual([
        expect.stringMatching(/「創業支援」が入っている補助金・助成金で、愛知県が対象のものは、このサイトのデータにありません/),
        '「創業」なら、愛知県が対象のものは、1件です（受付中）。',
        '全国が対象のものは、1件です（受付中）。'
      ]);
    });

    it('「全国の」と言って聞かれたら、全国が対象のものと、地域を限ったものを分けて言う', () => {
      const { ask } = setup();
      const a = ask('全国の補助金は？');
      expect(a.text.split('\n')[0]).toBe('受付中の補助金（Jグランツ）のうち、全国が対象のものは2件です（どれも受付中。締切の近い順）。');
      expect(a.action?.run).toEqual(list('', '全国'));
      const b = ask('全国の省エネの補助金は？');
      expect(b.text.split('\n').slice(0, 2)).toEqual([
        expect.stringMatching(/「省エネ」が入っている補助金・助成金で、全国が対象のものは、このサイトのデータにありません（/),
        '地域を限ったものは、2件です（どれも受付中。締切の近い順）。'
      ]);
      expect(rows(ask('全国の車の補助金は？')).map(r => r.slice(1, 6))).toEqual(['商用車の電', '電気自動車']);
    });
  });

  describe('名前で聞かれた制度', () => {
    it('打った名前が制度の名前にあれば、その制度の答え。話題の聞き方なら、ほかに当たるものがあるときだけ、数えて答える', () => {
      const { ask } = setup();
      expect(ask('ものづくり補助金の締切は？').text).toMatch(/^・ものづくり商業サービス補助金（テスト）：/);
      expect(ask('持続化補助金は？').text).toMatch(/^小規模事業者持続化補助金（創業型・テスト）は、/);
      // 地域を言えば、その地域のことを先に答える
      expect(ask('大阪府のものづくり補助金は？').text).toMatch(/大阪府が対象のものは、このサイトのデータにありません（.+）。\n全国が対象のものは、1件です（受付中）。\n・ものづくり商業サービス補助金（テスト）：/);
      // 「AIの補助金」に当たるのは、この制度だけ：その制度の答え
      expect(ask('AIの補助金は？').text).toMatch(/^デジタル化・AI導入補助金（テスト）は、/);
      // 話題（ほかにも当たるものがある）なら、数えて答える
      expect(ask('デジタル化の補助金は？').text).toMatch(/^題や対象に「デジタル化」に近い「デジタル」が入っている補助金・助成金は2件です/);
    });

    it('前の名前（IT導入補助金）で聞かれたら、いまの名前を先に言い、そのことを書いた公式のページも出典に', () => {
      const { ask } = setup();
      for (const q of ['IT導入補助金は？', 'ＩＴ導入補助金はまだ申し込める？', 'IT導入補助金の締切は？', '旧IT導入補助金は？']) {
        const a = ask(q);
        expect(a.text, q).toMatch(/^「IT導入補助金」は、いまは「デジタル化・AI導入補助金」という名前です。\n(?:・)?デジタル化・AI導入補助金（テスト）/);
        expect(a.sources?.map(s => s.url), q).toEqual([link('dx').url, link('dx-top').url]);
      }
      // いまの名前で聞かれたら、言わない
      expect(ask('デジタル化・AI導入補助金は？').text).not.toContain('という名前です');
      // 「の」を入れて打っても同じ
      expect(ask('IT導入の補助金は？').text).toMatch(/^「IT導入補助金」は、いまは「デジタル化・AI導入補助金」という名前です。\n/);
      // 前に、ほかの語を言っても同じ。年度の数字で、ほかの制度（「…2026」）に当てない
      const year = setup({ programs: [...PROGRAMS, call({ id: 'gx', name: 'GX地域共創補助金2026（テスト）', who: '工場に投資する事業者', status: 'closed', deadline: '2026-12-01' })] });
      for (const q of ['いま、IT導入補助金は？', '中小企業のIT導入補助金は？', '2026年度のIT導入補助金の締切は？', '令和8年度のIT導入補助金は？'])
        expect(year.ask(q).text, q).toMatch(/^「IT導入補助金」は、いまは「デジタル化・AI導入補助金」という名前です。\n(?:(?!GX)[^])*$/);
      expect(year.ask('2026年度の補助金は？').text).not.toMatch(/^・GX/);
      expect(year.ask('地域別の補助金は？').text).not.toMatch(/^GX/);
    });

    it('中点を落とした名前・途中の語を省いた名前でも、その制度。ほかに当たるものがあれば、話題として数える', () => {
      const { ask } = setup();
      for (const q of ['デジタル化AI導入補助金の締切は？', 'デジタル化・AI導入補助金の締切は？']) expect(ask(q).text, q).toMatch(/^・デジタル化・AI導入補助金（テスト）：/);
      expect(ask('小規模持続化補助金は？').text).toMatch(/^小規模事業者持続化補助金（創業型・テスト）は、/);
      const { ask: with1 } = setup({ jgrants: { generatedAt: '', items: [jgrant({ id: 'x', title: '岡崎市小規模持続化補助金', area: '愛知県' })] } });
      expect(with1('小規模持続化補助金は？').text).toMatch(/^題や対象に「小規模持続化」が入っている補助金・助成金は1件です/);
      // することや立場だけの語（「導入補助金」「中小企業補助金」）は、名前ではない
      for (const q of ['導入補助金は？', '設備補助金は？']) expect(ask(q).text, q).toMatch(/^題や対象に「/);
    });

    it('補助金のほかの種類（給付・支援金）の制度も、名前で聞かれたら、その制度の答え。前に「高校の」「大阪の」があっても', () => {
      const { ask } = setup({ programs: [...PROGRAMS, program({ id: 'gakuhi', name: '高等学校等就学支援金（テスト）', kind: '給付', aud: ['family'], who: '高校などに通う生徒の家庭', link: link('gakuhi') })] });
      for (const q of ['就学支援金は？', '高校の就学支援金は？', '大阪の就学支援金は？']) expect(ask(q).text, q).toMatch(/^高等学校等就学支援金（テスト）は、/);
    });

    it('補助金や融資を並べて聞かれても、名前を融資とつなげない（「IT導入融資」）', () => {
      const a = setup().ask('IT導入補助金や融資は？');
      expect(a.text).toMatch(/^「IT導入補助金」は、いまは/);
      expect(a.text).not.toContain('IT導入融資');
    });

    it('同じことばの入った補助金がほかにもあれば、制度の答えに、その数とボタンを添える。受付が終わったあとも、同じ制度のことを先に答える', () => {
      const okazaki = [jgrant({ id: 'o1', title: '岡崎ものづくり支援補助金（依頼試験事業）' }), jgrant({ id: 'o2', title: '岡崎ものづくり支援補助金（共同研究事業）' })];
      for (const status of ['open', 'closed'] as const) {
        const { ask } = setup({
          programs: PROGRAMS.map(p => (p.id === 'mono' ? { ...p, status, deadline: status === 'open' ? '2026-12-20' : '2026-12-01' } : p)),
          jgrants: { generatedAt: '', items: okazaki }
        });
        const a = ask('ものづくり補助金は？');
        expect(a.text.split('\n')[0], status).toMatch(/^ものづくり商業サービス補助金（テスト）は、/);
        expect(a.text.split('\n').at(-1), status).toBe('題や対象に「ものづくり」が入っている補助金・助成金は、ほかに2件あります（どれも受付中）。');
        expect(a.actions?.map(x => x.run), status).toContainEqual(list('ものづくり'));
        // 「の」を入れて打てば、話題：数えて答える
        expect(ask('ものづくりの補助金は？').text, status).toMatch(/^題や対象に「ものづくり」が入っている補助金・助成金は3件です/);
        // 打った名前がそのまま制度の名前にあれば、添えない
        expect(ask('ものづくり商業サービス補助金は？').text, status).not.toContain('ほかに');
      }
    });

    it('中点の入った長い名前も、はじめの2つの語がつづけて名前にあれば、その制度。ばらばらの話題（「省エネ・省力化補助金」）は、話題ごと', () => {
      const { ask } = setup();
      for (const q of ['ものづくり・商業・サービス生産性向上促進補助金は？', 'ものづくり・商業・サービス補助金は？']) expect(ask(q).text, q).toMatch(/^ものづくり商業サービス補助金（テスト）は、/);
      expect(ask('省エネ・半導体補助金は？').text.split('\n').filter(l => l.startsWith('題や対象に'))).toHaveLength(2);
    });
  });

  describe('受付中の補助金（Jグランツ）のファイルが、まだ・読めなかったとき', () => {
    it('見ていないことを言う（無いとは言わない）。読めなかったら、もう一度読み込むボタンも', () => {
      const none = { generatedAt: '', items: [] };
      const waiting = setup({ jgrants: none, waiting: [DATA_FILES.jgrants] }).ask('省エネの補助金は？');
      expect(waiting.text.split('\n')[0]).toBe('題や対象に「省エネ」が入っている補助金・助成金は、このサイトで確かめた補助金・助成金4件の中にありません。');
      expect(waiting.text).toContain('受付中の補助金（Jグランツ）は、まだ読み込んでいるところなので、見ていません');
      const failed = setup({ jgrants: none, missing: [{ path: DATA_FILES.jgrants, kind: 'failed', reason: '読めませんでした' }] }).ask('省エネの補助金は？');
      expect(failed.text).toContain('受付中の補助金（Jグランツ）は、読み込めなかったので、見ていません。');
      expect(failed.actions?.some(x => x.run.kind === 'retry')).toBe(true);
    });

    it('地域を言って聞かれても、0件の中を見たとは言わない。立場の一覧を続けるときも、断りとボタンは1つ', () => {
      const none = { generatedAt: '', items: [] };
      const late = { waiting: { jgrants: none, waiting: [DATA_FILES.jgrants] }, failed: { jgrants: none, missing: [{ path: DATA_FILES.jgrants, kind: 'failed' as const, reason: '読めませんでした' }] } };
      for (const over of [late.waiting, late.failed]) {
        const { ask } = setup(over);
        const a = ask('大阪府の補助金は？');
        expect(a.text).toMatch(/^受付中の補助金（Jグランツ）は、(?:まだ読み込んでいるところ|読み込めなかった)/);
        expect(a.text).not.toMatch(/0件の中|ありません/);
        expect(ask('大阪府のデジタル化の補助金は？').text).toMatch(/^題や対象に「デジタル化」に近い「デジタル」が入っている補助金・助成金は1件です/);
        const b = ask('漁師が使える補助金は？');
        expect(b.text.match(/受付中の補助金（Jグランツ）/g)).toHaveLength(1);
      }
      const retries = (q: string) => setup(late.failed).ask(q).actions?.filter(x => x.run.kind === 'retry');
      for (const q of ['大阪府の補助金は？', '漁師が使える補助金は？', 'Jグランツの補助金は？']) expect(retries(q), q).toHaveLength(1);
    });
  });

  it('見つかった答えは、大きなファイル（事業・支出先・目録）を待たずに、すぐ答える。見つからなければ、読んでさがしてから', async () => {
    const { ctx } = setup();
    const load = vi.fn(async () => Promise.reject<never>(new Error('読めません')));
    const p = createLocalProvider([load]);
    expect((await p.ask('省エネの補助金は？', ctx())).text).toContain('2件です');
    expect(load).not.toHaveBeenCalled();
    expect((await p.ask('半導体の補助金は？', ctx())).text).toContain('このサイトのデータにありません');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
