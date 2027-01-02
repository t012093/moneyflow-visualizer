import { describe, expect, it } from 'vitest';
import type { AppData } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { rowKey } from '../lib/changes.ts';
import { AppStore, type Env } from '../state/store.ts';
import { appData, matter, program, update } from '../test/fixtures.ts';
import type { Change, Matter, UpdateItem } from '../types.ts';
import { changeNamed, changeSaid, changesFor, changesMain, changesWith, isBudgetTotal, lawNamesIn, partsOf, saysWhich, spokenWords } from './changeSaid.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext, ChatReply } from './types.ts';

/** 質問が、人が書いた「変わること」のどれを言っているか（changeSaid.ts）と、その答え方（local.ts の changeFirst・changeLate・ansOpenedMove）。作ったデータで */
const TODAY = '2026-12-31';
const change = (name: string, over: Partial<Change> = {}): Change => ({ name, to: '新しくする', start: { none: '記載なし' }, checked: TODAY, ...over });
const STEPS = ['国会審議', '成立', '公布', '施行'];
type Fate = 'law' | 'lost' | 'open' | 'plan';
/** 動き1件と、その案件。law は公布された法律、lost は未了の法案、open は審議中の法案、plan は政府の案 */
function move(id: string, title: string, fate: Fate, changes: Change[], over: Partial<UpdateItem> = {}): { u: UpdateItem; m: Matter | null } {
  const stage = fate === 'plan' ? { steps: ['要望', '閣議決定', '国会審議', '成立', '施行'], index: 1, label: '閣議決定' } : { steps: STEPS, index: fate === 'law' ? 2 : 0, label: { law: '公布', lost: '未了', open: '参議院で審議中' }[fate] };
  const u = update({
    id: `curated:${id}`,
    sourceId: 'curated',
    title,
    type: fate === 'plan' ? 'tax' : 'law',
    date: '2026-12-18',
    ministry: fate === 'plan' ? '財務省' : '衆議院議員提出の法案',
    summary: `${title}の説明です。`,
    qa: { what: `${title}で変わることの説明です。`, who: 'みんなです。', when: 'まだ決まっていません。' },
    stage,
    links: [{ name: '公式ページ', url: `https://example.go.jp/${id}` }],
    changes,
    ...over
  });
  const m = fate === 'plan' ? null : matter({ id: `gian:shu-222-${id}`, title: over.originalTitle ?? title, type: 'law', origin: 'bill', steps: STEPS, cur: stage.index, updateIds: [u.id], updatedAt: u.date, ...(fate === 'lost' ? { stop: '未了' } : {}) });
  return { u, m };
}
const MOVES = [
  move('vat', '飲食料品の消費税率を下げる法律が公布', 'law', [
    change('飲食料品の消費税', { aka: ['食料品の消費税'], from: '8%', to: '1%', start: { on: '2027-04-01' } }),
    change('働く人への支援金', { to: '最大2.7万円', start: { fy: 2027 }, qa: { what: '働く人に、支援金が出ます。', when: '2027年度からです。' } })
  ]),
  move('taiko', '税制改正の大綱を閣議決定', 'plan', [
    change('ベビーシッターの利用料', { aka: ['ベビーシッター代'], to: '20%を税金から引く', start: { on: '2028-01-01' }, qa: { what: '利用料の20%を、所得税から引きます。減税になります。', who: '子どもを預ける人です。', when: '2028年1月1日（土）からです。' } }),
    change('電気自動車の重量税', { aka: ['EVの重量税', '電気自動車の増税'], to: '年3,000円から9,400円', label: '上乗せ', start: { on: '2028-05-01' }, qa: { what: '重量税に、車の重さで決まる額を上乗せします。', who: '電気自動車を持つ人です。', when: '2028年5月1日（月）からです。' } })
  ]),
  move('seats', '衆議院の議員を減らす法律が成立', 'law', [change('衆議院の議員の数', { aka: ['議員定数の削減'], from: '465人', to: '434人' })]),
  move('ship', '貿易保険の法律が成立', 'law', [change('貨物と船の保険', { aka: ['船の保険'], to: '国が引き受ける範囲を広げる' })]),
  move('land', '外国人の土地の法律案、成立せず', 'lost', [change('外国の人や会社が持つ土地', { aka: ['外国人土地法'], to: '土地を持つ権利を制限する' })], { originalTitle: '外国人土地法の改正に関する法律案' }),
  move('jido1', '障害のある子どもの手当の法律案（12月4日提出）、成立せず', 'lost', [change('障害のある子どもの手当', { aka: ['障害児の手当'], to: '所得の制限をなくし、保護者の負担を減らす' })]),
  move('jido2', '障害のある子どもの手当の法律案（11月18日提出）、成立せず', 'lost', [change('障害のある子どもの手当', { aka: ['障害児の手当'], to: '所得の制限をなくし、保護者の負担を減らす' })], { date: '2026-11-18', ministry: '参議院議員提出の法案' }),
  move('pay', '検察官の給料を変える法律が公布', 'law', [change('検察官', { aka: ['検察官の給料'], group: '公務員の給料', to: '給料の額を変える' })]),
  move('kokuseki', '日本の国籍を取る条件の法律案', 'open', [change('日本の国籍を取る条件', { aka: ['帰化の条件'], to: '永住者として5年以上住むこと' })], { originalTitle: '国籍法の一部を改正する法律案' }),
  move('undo', '選挙運動の年齢を下げる法律案', 'open', [change('選挙運動をしてよい年齢', { aka: ['選挙運動の年齢'], from: '18歳から', to: '15歳になった後の、最初の4月から' })]),
  move('yosan', '令和9年度予算の政府案を閣議決定', 'plan', [change('2027年度の国の予算', { from: '122.3兆円', to: '151.7兆円' })], { type: 'budget' })
];
const DATA = appData({
  updates: { generatedAt: `${TODAY}T01:00:00.000Z`, items: [...MOVES.map(x => x.u), update({ id: 'press:1', title: 'ガソリンの価格を調べた結果', date: '2026-12-16', summary: 'ガソリンと電気自動車の数を調べました。' })] },
  matters: { generatedAt: `${TODAY}T01:00:00.000Z`, items: MOVES.flatMap(x => (x.m ? [x.m] : [])) },
  programs: [program({ id: 'jidou', name: '児童手当', scene: '子どもを育てているとき' })]
});
const UPDATES = DATA.updates.items;
const said = (q: string) => {
  const hit = changeSaid(q, UPDATES);
  return hit && { key: rowKey(hit.u, hit.i).replace('curated:', ''), only: hit.only, turn: hit.turn };
};

/** 作ったデータの画面（会話に渡すもの）。at は、先に開いておくもの */
function ctxOf(at?: (s: AppStore) => void, data: AppData = DATA): ChatContext {
  const now = new Date(`${TODAY}T10:00:00+09:00`);
  const model = buildModel(data, undefined, now.getTime());
  const env: Env = { readHash: () => 'updates', writeHash: () => undefined, isOverlay: () => false, now: () => now };
  const store = new AppStore(model, env);
  at?.(store);
  return { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY };
}
/** 作ったデータで聞く */
const ask = (q: string, at?: (s: AppStore) => void, data: AppData = DATA): ChatReply => localAnswer(q, ctxOf(at, data));
const runs = (a: ChatReply) => [a.action, ...(a.actions ?? [])].flatMap(x => (x ? [x.run] : []));
/** 作ったデータに、動きと案件を足したもの */
const plus = (own: readonly ReturnType<typeof move>[]): AppData => ({
  ...DATA,
  updates: { ...DATA.updates, items: [...DATA.updates.items, ...own.map(x => x.u)] },
  matters: { ...DATA.matters, items: [...DATA.matters.items, ...own.flatMap(x => (x.m ? [x.m] : []))] }
});

describe('質問が言っている「変わること」', () => {
  it('呼び方は「の」「・」「、」で区切って、ことばに。つなぎのことばと（ ）の中は除く', () => {
    expect(partsOf('衆議院の議員の数')).toEqual(['衆議院', '議員', '数']);
    expect(partsOf('結婚などの前の名字（旧姓）の使用')).toEqual(['結婚など', '前', '名字', '使用']);
    expect(partsOf('重要な施設のまわりの土地')).toEqual(['重要な施設', '土地']);
    expect(partsOf('ベビーシッターと、家事サービス')).toEqual(['ベビーシッター', '家事サービス']);
  });

  it('「への」「での」と、漢字やカタカナのあいだの「と」でも区切る', () => {
    expect(partsOf('離島への支援')).toEqual(['離島', '支援']);
    expect(partsOf('AIと個人情報')).toEqual(['ai', '個人情報']);
    expect(partsOf('ほかの人とつくる会社')).toEqual(['ほか', '人とつくる会社']);
  });

  it('名前か、ほかの呼び方のことばが、順番にかかわらず、ぜんぶあれば当たる。いくつも当たれば、長いほう', () => {
    expect(said('EVの重量税は上がる？')).toEqual({ key: 'taiko~2', only: true, turn: true });
    expect(said('重量税はEVだと上がる？')?.key).toBe('taiko~2');
    expect(said('食料品の消費税はいつから？')?.key).toBe('vat');
    expect(said('重量税は？')).toBeNull();
    expect(said('ベビーシッター代は税金から引ける？')).toEqual({ key: 'taiko', only: true, turn: false });
    // 予算の総額は、専用の規則がある（chat/draftBudget.ts）
    expect(said('2027年度の国の予算は？')).toBeNull();
  });

  it('「削減」「増税」のような、変わることのことばは、「減る？」「増やす？」のような言い方にも', () => {
    for (const q of ['議員定数の削減は？', '議員定数は減る？', '議員定数は削る？']) expect(said(q)?.key, q).toBe('seats');
    expect(said('議員定数は？')).toBeNull();
  });

  it('「年齢」は、「何歳から？」「17歳でもできる？」のような聞き方にも。言っている年齢は、ほかの話とみなさない', () => {
    for (const q of ['選挙運動の年齢は？', '選挙運動は何歳から？', '何歳から選挙運動していい？', '15歳で選挙運動できるの？', '17歳は選挙運動できる？']) expect(said(q), q).toMatchObject({ key: 'undo', only: true });
    expect(said('選挙運動は？')).toBeNull();
    expect(said('東京都で、17歳は選挙運動できる？')).toMatchObject({ key: 'undo', only: false });
    // 「2歳児」は、年齢ではなく、子どものこと
    expect(said('2歳児と選挙運動に行ける？')).toBeNull();
  });

  it('ほかの話が混ざっているか（only）と、変わることを聞いているか（turn）', () => {
    expect(said('検察官の給料はどうなった？')).toEqual({ key: 'pay', only: true, turn: true });
    expect(said('東京都の検察官の給料はどうなった？')).toMatchObject({ only: false });
    expect(said('食料品の消費税')).toEqual({ key: 'vat', only: true, turn: false });
  });

  it('「ルール」は「決まり」と同じに読む（「ドローンのルールは変わった？」は、その変更のことだけを言っている）', () => {
    const own = [move('drone', 'ドローンの法律が公布', 'law', [change('ドローンを飛ばせない場所', { aka: ['ドローン'], to: '1,000メートルまで' })]).u];
    for (const q of ['ドローンのルールは変わった？', 'ドローンの決まりは変わった？', 'ドローンのルールはいつから？']) expect(changeSaid(q, own), q).toMatchObject({ only: true, turn: true });
    expect(changeSaid('ドローンの練習のルールは？', own)).toMatchObject({ only: false });
  });

  it('主題が同じで、片方だけに「増額」と付いた呼び方：「変わる？」は付かないほう、「増える？」は付いたほう', () => {
    const own = [
      move('work', '労災の法律が公布', 'law', [
        change('妻を亡くした夫の年金', { aka: ['労災の遺族年金'], to: '年齢の条件をなくす' }),
        change('遺族が1人のときの額', { aka: ['労災の遺族年金の増額'], to: '175日分' })
      ]).u
    ];
    const row = (q: string) => changeSaid(q, own)?.i;
    for (const q of ['労災の遺族年金は変わる？', '労災の遺族年金はどうなった？', '労災の遺族年金はいつから？']) expect(row(q), q).toBe(0);
    for (const q of ['労災の遺族年金は増える？', '労災の遺族年金は上がる？', '労災の遺族年金の増額は変わる？']) expect(row(q), q).toBe(1);
  });

  describe('ふだんの言い方', () => {
    const own = [
      move('flag', '国旗を守る法律が公布', 'law', [change('国旗の損壊', { aka: ['国旗を燃やすこと', '国旗を破ること'], to: '2年以下の拘禁刑か、20万円以下の罰金' })]).u,
      move('seed', '種苗の法律が公布', 'law', [change('新しい品種の、外国への持ち出し', { aka: ['品種の持ち出し'], to: '登録を待つあいだも、やめるよう求めることができる' })]).u,
      move('rice', '米の法律が公布', 'law', [change('国の備蓄米', { aka: ['米の不足'], to: '買う人が増えて足りないときにも備える' })]).u,
      move('panel', 'パネルの法律が公布', 'law', [change('パネルを捨てるとき', { aka: ['太陽光パネルの廃棄'], to: '計画を、前もって国に届け出る' })]).u,
      move('isle', '離島の法律が公布', 'law', [change('離島への支援', { to: '期限を延ばす' })]).u,
      move('bus', 'バスの法律が公布', 'law', [change('地域の足', { to: '役所の車で運ぶ' })]).u
    ];
    const hit = (q: string) => {
      const h = changeSaid(q, own);
      return h && { key: rowKey(h.u, h.i).replace('curated:', ''), only: h.only, deed: h.deed };
    };

    it('「国旗を燃やすこと」は、「国旗を燃やしたら」にも。罰を書いてある変更なら、「捕まる？」「罪になる？」は、ほかの話とみなさない', () => {
      for (const q of ['国旗を燃やすと罪になる？', '国旗を燃やしたら捕まる？', '国旗を破ったら逮捕される？']) expect(hit(q), q).toEqual({ key: 'flag', only: true, deed: true });
      expect(hit('国旗を買ったら捕まる？')).toBeNull();
      // された側の言い方は、困っている人のこと
      expect(hit('国旗を燃やされた')).toBeNull();
    });

    it('「持ち出し」は「持ち出すと」、「不足」は「足りなくなったら」、「廃棄」は「捨てる」、「支援」は「助ける」にも', () => {
      expect(hit('品種を外国に持ち出すと？')?.key).toBe('seed');
      expect(hit('米が足りなくなったら？')?.key).toBe('rice');
      // 「お米」は「米」のこと。「米国」は、ちがう
      expect(hit('お米は不足する？')?.key).toBe('rice');
      expect(hit('米国の医師は不足する？')).toBeNull();
      expect(hit('太陽光パネルはどうやって捨てる？')?.key).toBe('panel');
      expect(hit('離島を助ける法律は？')?.key).toBe('isle');
    });

    it('1字のことばに送りがなが続けば（「足す」の「足」）、そのことばではない', () => {
      expect(hit('地域の足はどうなる？')?.key).toBe('bus');
      expect(hit('地域の名前を足せる？')).toBeNull();
    });
  });

  it('1行で並べるもの（group）の短い名前だけでは、当てない。1字のことばは、ほかのことばの一部なら、当てない', () => {
    expect(said('検察官は何人？')).toBeNull();
    expect(said('船の保険は変わる？')?.key).toBe('ship');
    expect(said('船保険は変わる？')?.key).toBe('ship');
    expect(said('船員保険は変わる？')).toBeNull();
  });

  it('1行で並べるもの（group）の、7字からの名前は、画面に出ているまま言えば当たる（「、」は、あってもなくても）。区切ったことばでは、当てない', () => {
    const own = [
      move('pole', '南極の法律が公布', 'law', [change('南極に行く船の確認', { aka: ['南極旅行'], group: 'そのほか' })]).u,
      move('gift', '地方税の法律が公布', 'law', [change('ふるさと納税で、自治体が使えるお金', { aka: ['ふるさと納税の経費'], group: '自治体のお金' })]).u
    ];
    for (const q of ['南極に行く船の確認はいつから？', '南極に行く船の確認は？']) expect(changeSaid(q, own), q).toMatchObject({ u: { id: 'curated:pole' }, words: ['南極に行く船の確認'], whole: true, only: true });
    for (const q of ['ふるさと納税で、自治体が使えるお金はどう変わる？', 'ふるさと納税で自治体が使えるお金は？']) expect(changeSaid(q, own), q).toMatchObject({ u: { id: 'curated:gift' }, whole: true, only: true });
    for (const q of ['船の確認で南極に行くのはいつから？', '自治体が使えるお金は変わる？']) expect(changeSaid(q, own), q).toBeNull();
    expect(changeSaid('南極旅行は変わる？', own)?.whole).toBe(false);
    // ほかのことばもあれば、その名前のことだけを言っているのではない
    expect(changeSaid('東京都は、南極に行く船の確認をする？', own)).toMatchObject({ whole: true, only: false });
  });

  it('予算の総額の行は見ない（専用の規則が答える）。名前に「予算」とあるだけの変更は、見る', () => {
    expect(said('2027年度の国の予算は変わる？')).toBeNull();
    for (const [name, want] of [['2027年度の国の予算', true], ['2026年度の追加の予算（第2次補正）', true], ['足りない予算を補う国債', false], ['予算の決め方', false]] as const) expect(isBudgetTotal(change(name)), name).toBe(want);
    const own = [move('bond', '国債の法律が公布', 'law', [change('足りない予算を補う国債', { aka: ['特例公債'], group: '国のお金' })]).u];
    expect(changeSaid('足りない予算を補う国債はいつから？', own)).toMatchObject({ u: { id: 'curated:bond' }, whole: true });
    // 「続く？」も、変わることを聞いている。「手続き」は、ちがう
    expect(changeSaid('特例公債は続く？', own)).toMatchObject({ only: true, turn: true });
    expect(changeSaid('特例公債の手続きは？', own)?.turn).toBe(false);
  });

  it('短いカタカナのことばは、もっと長いことばの一部（「カードローン」の「ドローン」）なら、当てない', () => {
    const own = [move('drone', 'ドローンの法律', 'law', [change('ドローンの規制', { to: '飛ばせない場所を広げる' })]).u];
    for (const q of ['ドローンの規制は？', '規制されるドローンは？', 'ドローン、規制は変わる？']) expect(changeSaid(q, own)?.u.id, q).toBe('curated:drone');
    for (const q of ['カードローンの規制は？', 'ドローンレースの規制は？']) expect(changeSaid(q, own), q).toBeNull();
  });

  it('同じ長さで当たれば、変わることのことば（「廃止」）も当たったほう', () => {
    const own = [
      move('invoice', 'インボイスの特例の法律', 'law', [change('小さな会社の消費税の特例', { aka: ['インボイス'], to: '2年のばす' })]).u,
      move('end', 'インボイスをやめる法律案', 'open', [change('消費税の請求書の決まり', { aka: ['インボイスの廃止'], to: 'なくす' })]).u
    ];
    for (const q of ['インボイスは？', 'インボイスはどうなった？']) expect(changeSaid(q, own)?.u.id, q).toBe('curated:invoice');
    for (const q of ['インボイスの廃止は？', 'インボイスはなくなる？']) expect(changeSaid(q, own)?.u.id, q).toBe('curated:end');
  });

  it('法律の名前は、呼び方に書いてあるものだけ（ほかは、法案のさがし方で）', () => {
    expect(said('外国人土地法は改正される？')?.key).toBe('land');
    expect(said('食料品の消費税法の改正は？')).toBeNull();
    expect(said('食料品の消費税が下がる方法は？')?.key).toBe('vat');
    // 「法人」は、法律の名前ではない。カタカナの入った名前は、漢字の所だけを見て、呼び方とくらべる
    expect(lawNamesIn('学校法人の寄付の方法は？')).toEqual([]);
    expect(lawNamesIn('医療的ケア児支援法と国籍法は？')).toEqual(['児支援法', '国籍法']);
    const own = [move('care', '医療的ケア児の法律', 'law', [change('医療的ケア児の支援', { aka: ['医療的ケア児支援法'], to: '大人になっても続ける' })]).u];
    expect(changeSaid('医療的ケア児支援法はどうなった？', own)?.u.id).toBe('curated:care');
    expect(changeSaid('医療的ケア児の支援と、生活保護法の改正は？', own)).toBeNull();
  });

  it('同じ名前の案が2つ（衆議院と参議院）なら、新しいほうと、もう1つ。中身のちがうものが同じ長さで当たれば、決めない', () => {
    const hit = changeSaid('障害児の手当はどうなった？', UPDATES)!;
    expect([hit.u.id, hit.twins.map(t => t.u.id)]).toEqual(['curated:jido1', ['curated:jido2']]);
    const two = [move('a', 'A', 'law', [change('港の利用料')]).u, move('b', 'B', 'law', [change('利用料の港')]).u];
    expect(changeSaid('港の利用料は？', two)).toBeNull();
  });

  it('書いてあることからさがす：画面に出さない呼び方だけのことばと、続きの項目だけのことばは、いっしょに数えない', () => {
    const car = [move('car', '古い車の税の法律案', 'open', [change('古い車の上乗せ', { aka: ['古い車の減税'], to: '上乗せをなくす', more: [{ k: '対象にならない車', v: 'ガソリンで走るハイブリッド車などです。' }] })]).u];
    expect(changesWith(['ガソリン', '減税'], car)).toEqual([]);
    for (const words of [['ガソリン', '上乗せ'], ['減税', '上乗せ'], ['ガソリン'], ['減税']]) expect(changesWith(words, car), words.join()).toHaveLength(1);
  });

  it('書いてあることからさがす：ことばが、ぜんぶある変更を、新しい順に。1字のことばでは、さがさない', () => {
    expect(changesWith(['所得', '制限'], UPDATES).map(r => r.u.id)).toEqual(['curated:jido1', 'curated:jido2']);
    expect(changesWith(['重さ'], UPDATES).map(r => rowKey(r.u, r.i))).toEqual(['curated:taiko~2']);
    expect(changesWith(['重さ', '港'], UPDATES)).toEqual([]);
    expect(changesWith(['船'], UPDATES)).toEqual([]);
    expect(changesWith([], UPDATES)).toEqual([]);
  });

  it('続きの項目（more）にだけ出てくることばでは、そのことの変更とみなさない。どれも、続きにだけなら、そのまま', () => {
    const own = [...UPDATES, move('kifu', '企業の寄附を制限する法律案', 'open', [change('企業の、政治への寄附', { to: '制限する', more: [{ k: 'これから検討すること', v: '寄附した人の所得税を軽くする決まりの、見直しです。' }] })]).u];
    const ids = (words: string[]): string[] => changesMain(words, changesWith(words, own), own).map(r => rowKey(r.u, r.i).replace('curated:', ''));
    expect(changesWith(['所得税'], own).map(r => r.u.id)).toEqual(['curated:taiko', 'curated:kifu']);
    expect(ids(['所得税'])).toEqual(['taiko']);
    expect(ids(['軽くする'])).toEqual(['kifu']);
    expect(ids(['所得', '制限'])).toEqual(['jido1', 'jido2']);
  });

  it('「改正」「見直し」は、どの変更のことかを言わない。ほかのことばがあれば、そのことばだけでさがす', () => {
    expect(['改正', '改正案', '法改正', '見直し', '見直', '変更'].filter(saysWhich)).toEqual([]);
    for (const w of ['所得税', '制限', '改正薬事法']) expect(saysWhich(w), w).toBe(true);
    const at = (q: string, words: string[]): string[] => changesFor(q, words, UPDATES).refs.map(r => rowKey(r.u, r.i).replace('curated:', ''));
    expect(at('子どもの手当の改正はいつから？', ['子ども', '手当', '改正'])).toEqual(['jido1', 'jido2']);
    expect(at('法律の改正は？', ['法律', '改正'])).toEqual([]);
  });

  it('ほかの規則で答えられない質問：変わることを聞いていて、何のことかが決まるときだけ', () => {
    const at = (q: string, words: string[]) => {
      const { words: w, refs, main } = changesFor(q, words, UPDATES);
      return [w.join('+'), refs.map(r => rowKey(r.u, r.i).replace('curated:', '')).join(), main];
    };
    // 2つのことばが、どちらもある。変わることのことば（「制限」「規制」）は、当たれば数え、当たらなければ除いてさがし直す。「法律」は、数えない
    expect(at('子どもの手当の制限はなくなる？', ['子ども', '手当', '制限'])).toEqual(['子ども+手当+制限', 'jido1,jido2', false]);
    expect(at('子どもの手当の規制はなくなる？', ['子ども', '手当', '規制'])).toEqual(['子ども+手当', 'jido1,jido2', false]);
    expect(at('重量税の車の重さの法律は？', ['重量税', '重さ', '法律'])).toEqual(['重量税+重さ', 'taiko~2', false]);
    // 1つだけなら、呼び方のはじめのことば（main）か、その変更にしか書いていないことば
    expect(at('電気自動車はどうなる？', ['電気自動車'])).toEqual(['電気自動車', 'taiko~2', true]);
    expect(at('国籍法の動きは？', ['国籍法'])).toEqual(['国籍法', 'kokuseki', false]);
    // ほかの動きにも出てくることばは、何のことか決まらない
    expect(at('ガソリンの法律は？', ['ガソリン'])).toEqual(['ガソリン', '', false]);
    // 変わることを聞いていない
    expect(at('電気自動車がほしい', ['電気自動車'])).toEqual(['', '', false]);
    expect(at('法律の改正は？', ['法律', '改正'])).toEqual(['', '', false]);
  });

  it('当たったことばの言い方：「の」でつながっていれば、質問で打ったまま、ひとつづきに', () => {
    expect(spokenWords('所得の低い世帯への給付金は？', ['所得', '低い世帯へ', '給付金'])).toEqual(['所得の低い世帯への給付金']);
    expect(spokenWords('ＥＶの重量税は上がる？', ['重量税', 'ev'])).toEqual(['EVの重量税']);
    expect(spokenWords('議員の定数は？', ['議員', '定数'])).toEqual(['議員の定数']);
    expect(spokenWords('重量税はEVだと上がる？', ['ev', '重量税'])).toEqual(['ev', '重量税']);
  });

  it('名前そのもの（画面のボタンが、かぎかっこで引く）', () => {
    expect(changeNamed('電気自動車の重量税', UPDATES)).toMatchObject({ u: { id: 'curated:taiko' }, i: 1 });
    expect(changeNamed('障害のある子どもの手当', UPDATES)?.u.id).toBe('curated:jido1');
    expect(changeNamed('重量税', UPDATES)).toBeNull();
  });
});

/** 同じ主題（会社の献金）で、中身のちがう3つの案と、同じ名前の案がもう1つ。fate は、禁止する案と検討する案の段階 */
const GIFTS = (fate: Fate): ReturnType<typeof move>[] => [
  move('limit1', '会社の寄附を制限する法律案（11月25日提出）', 'open', [change('会社の、政党への寄附', { aka: ['会社の献金', '会社の献金の制限'], to: '1つの政党に出せる額を制限する', start: { on: '2028-01-01' } })]),
  move('limit2', '会社の寄附を制限する法律案（3月2日提出）', 'open', [change('会社の、政党への寄附', { aka: ['会社の献金', '会社の献金の制限'], to: '1つの政党に出せる額を制限する', start: { on: '2027-01-01' } })], { date: '2026-10-05' }),
  move('ban', '会社の寄附を禁止する法律案', fate, [change('会社の寄附と、催しの券', { aka: ['会社の献金の禁止'], to: '寄附と券の購入を、すべて禁止する' })], { date: '2026-10-06' }),
  move('think', '政党のお金を検討する法律案', fate, [change('政党のお金の集め方', { aka: ['会社の献金の検討'], to: '国会の組織で検討する' })], { date: '2026-10-07' })
];
const withGifts = (fate: Fate): AppData => plus(GIFTS(fate));

describe('同じ主題で、中身のちがう案がいくつも国会に出ているとき', () => {
  const all = withGifts('open').updates.items;
  const near = (q: string): unknown => {
    const hit = changeSaid(q, all)!;
    return [hit.u.id, hit.about, hit.twins.map(r => r.u.id), hit.near.map(r => r.u.id)];
  };

  it('主題のことばと、ほかの案が分かる。「禁止」「検討」は、主題のことばではない', () => {
    expect(near('会社の献金はどうなった？')).toEqual(['curated:limit1', ['会社', '献金'], ['curated:limit2'], ['curated:think', 'curated:ban']]);
    expect(near('会社の献金は禁止される？')).toEqual(['curated:ban', ['会社', '献金'], [], ['curated:limit1', 'curated:think', 'curated:limit2']]);
    // 主題の同じ案が、ほかに無ければ、空
    expect(changeSaid('食料品の消費税は下がる？', all)!.near).toEqual([]);
  });

  const lines = (q: string, fate: Fate = 'open'): string[] => ask(q, undefined, withGifts(fate)).text.split('\n');

  it('主題だけの質問には、1つの案だけを言わず、どの案も同じ形で1件ずつ', () => {
    for (const q of ['会社の献金はどうなった？', '会社の献金は？', '会社の献金の法案は？', '会社の献金は変わる？'])
      expect(lines(q), q).toEqual([
        '「会社の献金」のことで国会に出ている法案は、12月31日（木）までの記録で、4件です。',
        expect.stringMatching(/^・会社の、政党への寄附（.*11月25日.*）：参議院で審議中$/),
        '　何が変わる：1つの政党に出せる額を制限する',
        expect.stringMatching(/^・政党のお金の集め方.*：参議院で審議中$/),
        '　何が変わる：国会の組織で検討する',
        expect.stringMatching(/^・会社の寄附と、催しの券.*：参議院で審議中$/),
        '　何が変わる：寄附と券の購入を、すべて禁止する',
        expect.stringMatching(/^・会社の、政党への寄附（.*3月2日.*）：参議院で審議中$/),
        '　何が変わる：1つの政党に出せる額を制限する'
      ]);
    // 「いつから？」なら、どの案も、いつから
    expect(lines('会社の献金はいつから？').filter(l => l.startsWith('　'))).toHaveLength(4);
    expect(lines('会社の献金はいつから？').filter(l => !/^(?:　いつから：|・|「)/.test(l))).toEqual([]);
  });

  it('1つの案のことを言っていれば、その説明のあとに、ほかの案も', () => {
    const a = ask('会社の献金は禁止される？', undefined, withGifts('open'));
    expect(a.text).toContain('会社の寄附を禁止する法律案で変わることの説明です。');
    expect(a.text.split('\n').slice(-4)).toEqual([
      '「会社の献金」のことは、ほかの案も、国会に出ています。',
      '・会社の寄附を制限する法律案（11月25日提出）（衆議院議員提出の法案）',
      '・政党のお金を検討する法律案（衆議院議員提出の法案）',
      '・会社の寄附を制限する法律案（3月2日提出）（衆議院議員提出の法案）'
    ]);
    expect(runs(a)).toEqual(['ban', 'limit1', 'think', 'limit2'].map(id => ({ kind: 'update', id: `curated:${id}` })));
  });

  it('ほかの案が、もう国会に出ていなければ（法律になった・成立しなかった）、その説明だけ。法律になったものは、終わりに1行で', () => {
    for (const fate of ['law', 'lost'] as const) {
      const text = ask('会社の献金はどうなった？', undefined, withGifts(fate)).text;
      expect(text, fate).toContain('会社の寄附を制限する法律案（11月25日提出）で変わることの説明です。');
      expect(text, fate).toContain('同じ名前の案が、ほかにもあります。');
      expect(text, fate).not.toContain('ほかの案も、国会に出ています');
      const law = ['「会社の献金」のことは、成立した法律にもあります。', '・政党のお金の集め方：国会の組織で検討する（成立した法律）', '・会社の寄附と、催しの券：寄附と券の購入を、すべて禁止する（成立した法律）'];
      if (fate === 'law') expect(text.split('\n').slice(-3)).toEqual(law);
      else expect(text).not.toContain('成立した法律にもあります');
    }
  });
});

describe('同じ主題で、成立した法律と、まだ決まっていない案の両方があるとき', () => {
  const bond = (own: Partial<Change> = {}): AppData =>
    plus([
      move('bond', '赤字の国債を出せる期間をのばす法律が公布', 'law', [change('足りない予算を補う国債', { aka: ['赤字国債', '赤字国債の法律'], from: '2025年度まで', to: '2030年度まで', start: { on: '2026-04-01' }, group: '国のお金', ...own })]),
      move('bond2', '2026年度に赤字の国債を出せるようにする法律案', 'open', [change('赤字国債を出すための決まり', { aka: ['赤字国債の法案'], to: '1年だけ、出せるようにする' })])
    ]);

  it('成立した法律を答え、まだ決まっていない案のことも、終わりに。案を聞かれたら、その逆', () => {
    for (const q of ['赤字国債はどうなる？', '赤字国債は続く？', '赤字国債の法律は？']) {
      const a = ask(q, undefined, bond());
      expect(a.text, q).toContain('赤字の国債を出せる期間をのばす法律が公布で変わることの説明です。');
      expect(a.text.split('\n').slice(-2), q).toEqual(['「赤字国債」のことは、まだ決まっていない案も、国会に出ています。', '・赤字国債を出すための決まり：1年だけ、出せるようにする（国会に出ている案）']);
      expect(runs(a), q).toEqual(['bond', 'bond2'].map(id => ({ kind: 'update', id: `curated:${id}` })));
    }
    const bill = ask('赤字国債の法案は？', undefined, bond());
    expect(bill.text).toContain('2026年度に赤字の国債を出せるようにする法律案で変わることの説明です。');
    expect(bill.text.split('\n').slice(-2)).toEqual(['「赤字国債」のことは、成立した法律にもあります。', '・足りない予算を補う国債：「2025年度まで」を「2030年度まで」に（成立した法律。4月1日（水）から）']);
    expect(runs(bill)).toEqual(['bond2', 'bond'].map(id => ({ kind: 'update', id: `curated:${id}` })));
  });

  it('画面に出ている名前（1行で並べるもの）をそのまま言えば、変わることを聞いていなくても、名前に「予算」とあっても、その行のこと', () => {
    for (const q of ['足りない予算を補う国債はいつから？', '足りない予算を補う国債は？', '足りない予算を補う国債のことを教えて']) expect(ask(q, undefined, bond()).action?.run, q).toEqual({ kind: 'update', id: 'curated:bond' });
  });

  it('1字のことばだけが同じなら（「年収の壁」の「壁」）、同じ主題とみなさない', () => {
    const data = plus([
      move('wall', '所得税の法律が公布', 'law', [change('所得税がかからない年収', { aka: ['年収の壁'], to: '178万円まで' })]),
      move('wall2', '障害のある人の支援の法律案', 'open', [change('障害のある人と、家族への支援', { aka: ['18歳の壁'], to: '18歳からも続ける' })])
    ]);
    expect(changeSaid('年収の壁はどうなった？', data.updates.items)).toMatchObject({ about: ['壁'], near: [{ u: { id: 'curated:wall2' } }] });
    expect(ask('年収の壁はどうなった？', undefined, data).text).not.toContain('国会に出ています');
  });
});

describe('変わることの答え', () => {
  it('変わることが1つの動きなら、その動きの説明。いくつもある動きなら、聞かれた1つだけ', () => {
    const seats = ask('議員定数は減る？');
    expect(seats.text).toContain('衆議院の議員を減らす法律が成立で変わることの説明です。');
    expect(seats.action?.run).toEqual({ kind: 'update', id: 'curated:seats' });
    const ev = ask('EVの重量税は上がる？');
    expect(ev.text.split('\n')).toEqual([
      '「電気自動車の重量税」は、政府の案（税制改正の大綱を閣議決定）に入っています。',
      '・いくら：年3,000円から9,400円を上乗せ',
      '・何が変わる：重量税に、車の重さで決まる額を上乗せします。',
      '・だれに関係：電気自動車を持つ人です。',
      '・いつから：2028年5月1日（月）からです。',
      'いまの段階は「閣議決定」です。国会で可決されると、決まります。'
    ]);
    expect(ev.action?.run).toEqual({ kind: 'update', id: 'curated:taiko~2' });
    expect(ev.text).not.toContain('ベビーシッター');
  });

  it('同じ名前の案が2つあれば、もう1つのことも、ボタンも', () => {
    const a = ask('障害児の手当の所得制限はなくなる？');
    expect(a.text).toContain('同じ名前の案が、ほかにもあります。\n・障害のある子どもの手当の法律案（11月18日提出）、成立せず（参議院議員提出の法案）');
    expect(runs(a)).toEqual([{ kind: 'update', id: 'curated:jido1' }, { kind: 'update', id: 'curated:jido2' }]);
  });

  it('画面のボタンが引く名前（「電気自動車の重量税」をわかりやすく説明して）', () => {
    expect(ask('「電気自動車の重量税」をわかりやすく説明して').action?.run).toEqual({ kind: 'update', id: 'curated:taiko~2' });
    expect(ask('「ベビーシッターの利用料」をわかりやすく説明して').text).toContain('利用料の20%を、所得税から引きます。');
  });

  it('答えられない質問に、ことばが書いてある変わることを、短く足す：同じ名前の案は1行に。どちらのことばで当たったかを言う', () => {
    const a = ask('保護者の負担は変わる？');
    expect(a.text.split('\n')).toEqual([
      'この質問には、決まった規則では答えられません。「保護者」「負担」の両方が出てくるのは、次の動きの説明です。',
      '・障害のある子どもの手当：所得の制限をなくし、保護者の負担を減らす（法律にならなかった案が2つ）'
    ]);
    expect(runs(a)[0]).toEqual({ kind: 'update', id: 'curated:jido1' });
    // ことばが1つ：その変更にしか書いていないことばと、呼び方のはじめのことば
    expect(ask('永住者の条件は変わる？').text).toBe('この質問には、決まった規則では答えられません。「永住者」ということばは、次の動きの説明に出てきます。\n・日本の国籍を取る条件：永住者として5年以上住むこと（国会に出ている案）');
    expect(ask('食料品はいつから安くなる？').text).toBe('この質問には、決まった規則では答えられません。「食料品」のことは、次の動きの説明にあります。\n・飲食料品の消費税：8%から1%に（成立した法律。2027年4月1日（木）から）');
    // 変わることを聞いていなければ、足さない
    expect(ask('永住者に会いたい').text).not.toContain('次の動きの説明');
  });

  it('財源の名前に無い税：その税を変える案があれば、いっしょに。変わることを聞いていれば、額が無いことは言わない', () => {
    const over = [
      move('juryo', '車の重量税の上乗せをなくすよう求める法律案', 'open', [change('車の重量税の上乗せ', { aka: ['重量税の上乗せ'], to: 'いまの上乗せをなくす', label: '国に求める' })]),
      move('jido-zei', '古い車の税の上乗せをなくすよう求める法律案', 'open', [change('古い車の、自動車税の上乗せ', { aka: ['自動車税の上乗せ'], to: '上乗せを、なくす', label: '国に求める' })])
    ];
    const data: AppData = { ...DATA, updates: { ...DATA.updates, items: [...DATA.updates.items, ...over.map(x => x.u)] }, matters: { ...DATA.matters, items: [...DATA.matters.items, ...over.map(x => x.m!)] } };
    const row = '・古い車の、自動車税の上乗せ：上乗せを、なくすことを、国に求める（国会に出ている案）';
    for (const q of ['自動車税は下がる？', '自動車税はなくなる？', '自動車税は変わる？']) expect(ask(q, undefined, data).text.split('\n'), q).toEqual(['「自動車税」のことは、次の動きの説明にあります。', row]);
    const a = ask('自動車税は？', undefined, data);
    expect(a.text.split('\n')).toEqual(['「自動車税」だけの額は、お金の流れのデータにはありません。', '「自動車税」のことは、次の動きの説明にあります。', row]);
    expect(runs(a).map(r => r.kind)).toEqual(['update', 'view', 'search']);
    // その税が出てくる案が2つなら、どちらも
    expect(ask('重量税は上がる？', undefined, data).text.split('\n')).toEqual([
      '「重量税」のことは、次の動きの説明にあります。',
      '・電気自動車の重量税：年3,000円から9,400円を上乗せ（政府の案。2028年5月1日（月）から）',
      '・車の重量税の上乗せ：いまの上乗せをなくすことを、国に求める（国会に出ている案）'
    ]);
    // 払う時期のこと・案の無い税
    expect(ask('自動車税はいつ払う？', undefined, data).text).toBe('「自動車税」を払う時期は、載せていません。「自動車税」だけの額は、お金の流れのデータにはありません。');
    expect(ask('固定資産税は上がる？', undefined, data).text).toBe('「固定資産税」の税率や、それが変わる時期は、載せていません。「固定資産税」だけの額は、お金の流れのデータにはありません。');
  });

  it('もののことで聞いた税（「車の税金」）：国の税収の全体ではなく、名前か呼び方に、そのものと税の両方がある変わることを。無ければ、額が無いことだけ', () => {
    const over = [
      move('jido-zei', '古い車の税の上乗せをなくすよう求める法律案', 'open', [change('古い車の、自動車税の上乗せ', { aka: ['自動車税の上乗せ'], to: '上乗せを、なくす', label: '国に求める' })]),
      move('akiya', '家の税の法律案', 'open', [change('人の住んでいない家などの税', { aka: ['空き家の税金'], to: '市区町村が決められる' }), change('マンションの短い期間の売り買いの税', { to: '重くする' }), change('家事を手伝う人の税', { to: '軽くする' })]),
      move('densha', '電車の税の法律案', 'open', [change('電車の税', { to: '軽くする' })])
    ];
    const data: AppData = { ...DATA, updates: { ...DATA.updates, items: [...DATA.updates.items, ...over.map(x => x.u)] }, matters: { ...DATA.matters, items: [...DATA.matters.items, ...over.map(x => x.m!)] } };
    const names = (q: string): string[] => ask(q, undefined, data).text.split('\n').flatMap(l => /^・(.+?)：/.exec(l)?.[1] ?? []);
    const CARS = ['電気自動車の重量税', '古い車の、自動車税の上乗せ'];
    // 「給料を上げた会社の減税」は、給料にかかる税のことではない（「を」が続く）
    const pay = move('chinage', '税制改正の法律', 'law', [change('給料を上げた会社の減税', { to: '大企業は対象から外す' })], { type: 'tax' });
    expect(ask('給料の税金は？', undefined, { ...DATA, updates: { ...DATA.updates, items: [pay.u] } }).text).not.toContain('給料を上げた会社の減税');
    for (const q of ['車の税金はどうなる？', '車の税金は？', '自動車の税金は上がる？', 'マイカーにかかる税金は？', 'くるまの税金は変わる？', '車検の税金は？', '車にはどんな税金がかかる？']) expect(names(q).sort(), q).toEqual([...CARS].sort());
    // 「家」は「家事」のことではない。住まいの言い方は、どれも同じ
    for (const q of ['家の税金は？', '住宅の税金はどうなる？', 'マンションの税金は上がる？']) expect(names(q).sort(), q).toEqual(['マンションの短い期間の売り買いの税', '人の住んでいない家などの税'].sort());
    expect(names('電車の税金は？')).toEqual(['電車の税']);
    // 「電気」は、「電気自動車」のことではない
    expect(names('電気の税金は？')).toEqual([]);
    // 変わることを聞いていなければ、額が無いことも言う
    expect(ask('車の税金は？', undefined, data).text.split('\n').slice(0, 2)).toEqual(['「車の税金」だけの額は、お金の流れのデータにはありません。', '「車の税金」のことは、次の動きの説明にあります。']);
    expect(ask('車の税金はどうなる？', undefined, data).text.split('\n')[0]).toBe('「車の税金」のことは、次の動きの説明にあります。');
    // 変わることの無いもの
    expect(ask('土地の税金は？', undefined, data).text).toBe('「土地の税金」だけの額は、お金の流れのデータにはありません。');
  });

  it('「減税は？」：呼び方や説明に「減税」とある変わることを、5つまで並べる。多ければ、成立しなかった案を除く。それでも多ければ、呼び方に「減税」とあるものを先に5つと、残りの数。開くボタンは3つまで', () => {
    const cut = (id: string, name: string, fate: Fate): ReturnType<typeof move> => move(id, `${name}を下げる法律案`, fate, [change(name, { aka: [`${name}の減税`], to: '下げる' })], { type: 'tax' });
    const extra = [cut('a', '船の税', 'open'), cut('b', '港の税', 'law'), cut('c', '橋の税', 'open'), cut('d', '道の税', 'lost'), cut('e', '川の税', 'open'), cut('f', '森の税', 'open')];
    const say = (n: number): string[] => {
      const own = extra.slice(0, n);
      const data: AppData = { ...DATA, updates: { ...DATA.updates, items: [...DATA.updates.items, ...own.map(x => x.u)] }, matters: { ...DATA.matters, items: [...DATA.matters.items, ...own.map(x => x.m!)] } };
      const a = ask('減税は？', undefined, data);
      return [...a.text.split('\n').map(l => /^・(.+?)：/.exec(l)?.[1] ?? l), String(runs(a).filter(r => r.kind === 'update').length)];
    };
    const HEAD = '「減税」のことは、次の動きの説明にあります。';
    expect(say(2)).toEqual([HEAD, 'ベビーシッターの利用料', '船の税', '港の税', '3']);
    // もとから「減税」のことばがあるのは、ベビーシッターの利用料だけ
    expect(say(4)).toEqual([HEAD, 'ベビーシッターの利用料', '船の税', '港の税', '橋の税', '道の税', '3']);
    expect(say(5)).toEqual([HEAD, 'ベビーシッターの利用料', '船の税', '港の税', '橋の税', '川の税', '3']);
    expect(say(6)).toEqual([HEAD, '船の税', '港の税', '橋の税', '川の税', '森の税', 'ほかに1件あります。', '3']);
  });

  it('短く足すとき、だれが使えるか・対象かを聞かれていて、当たるものが1つなら、だれに関係するかも。成立しなかった案には、出さない', () => {
    const lines = (q: string): string[] => ask(q).text.split('\n').filter(l => l.startsWith('・'));
    const plan = '・ベビーシッターの利用料：20%を税金から引く（政府の案。2028年1月1日（土）から）';
    expect(lines('ベビーシッターの減税はだれが使える？')).toEqual([plan, '・だれに関係：子どもを預ける人です。']);
    expect(lines('ベビーシッターの減税は始まる？')).toEqual([plan]);
    expect(lines('保護者の負担はだれが減る？')).toEqual(['・障害のある子どもの手当：所得の制限をなくし、保護者の負担を減らす（法律にならなかった案が2つ）']);
  });

  it('政府の案が、そのあとどうなったか：成立した予算を案と言わず、記録が古くて分からなければ、分からないと言う', () => {
    const steps = ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'];
    const { u } = move('nendo', '2027年度の国の予算の政府案を閣議決定', 'plan', [
      change('2027年度の国の予算の額', { from: '122.3兆円', to: '151.7兆円', start: { month: '2027-04' }, qa: { what: '予算が増えます。', who: 'みんなです。', when: '2027年4月からです。' } }),
      change('学校給食の補助', { to: '月5,200円', start: { fy: 2027 } })
    ], { type: 'budget', stage: { steps, index: 1, label: '政府案を閣議決定' } });
    const at = (day: string, cur: number, seen = day): ((q: string) => ChatReply) => {
      const m = matter({ id: 'm:budget', title: '2027年度予算', type: 'budget', steps, cur, updateIds: [u.id], events: [{ date: '2026-12-18', at: 1, text: '政府案を閣議決定' }, ...(cur > 1 ? [{ date: '2027-03-26', at: cur, text: steps[cur]! }] : [])], updatedAt: seen });
      const data = { ...DATA, updates: { generatedAt: `${seen}T01:00:00.000Z`, items: [u] }, matters: { generatedAt: `${seen}T01:00:00.000Z`, items: [m] } };
      return q => localAnswer(q, { ...ctxOf(undefined, data), today: day });
    };
    const said = (ask: (q: string) => ChatReply): string[] => ask('「学校給食の補助」をわかりやすく説明して').text.split('\n');
    const now = said(at(TODAY, 1));
    expect([now[0], now.at(-1)]).toEqual(['「学校給食の補助」は、政府の案（2027年度の国の予算の政府案を閣議決定）に入っています。', 'いまの段階は「政府案を閣議決定」です。国会で可決されると、決まります。']);
    // 国会に出したあとは、いまの段階のことばだけ
    expect(said(at('2027-03-26', 2)).at(-1)).toBe('いまの段階は「国会審議」です。');
    const done = said(at('2027-03-31', 3));
    expect([done[0], done.at(-1)]).toEqual(['「学校給食の補助」は、成立した予算（2027年度の国の予算の政府案を閣議決定）に入っています。', 'いまの段階は「成立」です。']);
    // 年度が始まったのに、記録は12月のまま
    const old = said(at('2027-04-10', 1, TODAY));
    expect(old[0]).toBe('「学校給食の補助」は、政府の案（2027年度の国の予算の政府案を閣議決定）に入っていました。決まったかどうかは、この記録では分かりません。');
    expect(old.at(-1)).toBe('2026年12月31日（木）までの記録では、「政府案を閣議決定」の段階です。そのあとの動きは、入っていません。');
    // 短い行でも。いつからかは、決まったかどうかが分からないので、言わない
    const row = (ask: (q: string) => ChatReply): string => ask('給食の値段は下がる？').text.split('\n').find(l => l.startsWith('・')) ?? '';
    expect(row(at(TODAY, 1))).toBe('・学校給食の補助：月5,200円（政府の案。2027年度から）');
    expect(row(at('2027-03-31', 3))).toBe('・学校給食の補助：月5,200円（成立した予算。2027年度から）');
    expect(row(at('2027-04-10', 1, TODAY))).toBe('・学校給食の補助：月5,200円（政府の案だったもの。決まったかどうかは、この記録では分かりません）');
  });

  describe('ふだんの言い方の質問', () => {
    const own = plus([
      move('will', '遺言の法律が公布', 'law', [
        change('自分で書く遺言書の押印', { aka: ['遺言のはんこ'], from: '要る', to: '要らない', start: { on: '2027-06-01' } }),
        change('パソコンで作る遺言書', { aka: ['デジタル遺言'], to: '法務局に預ければ有効' })
      ]),
      move('flag', '国旗を守る法律が公布', 'law', [change('国旗の損壊', { to: '2年以下の拘禁刑か、20万円以下の罰金' })]),
      move('data', '個人情報の法律が公布', 'law', [change('子どもの個人情報', { to: '同意がいるときは、親などから取る' })]),
      move('pass', 'パスポートの法律が公布', 'law', [change('パスポートの手数料', { aka: ['パスポート'], from: '1万6,300円', to: '9,300円' })])
    ]);
    const at = (q: string) => ask(q, undefined, own);
    const LEAD = 'この質問には、決まった規則では答えられません。';

    it('呼び方のことばがそろっていなくても、質問の中身のことばが、いちばん多く書いてある変わることを、そう断って出す', () => {
      expect(at('遺言はハンコなしで出せる？').text).toBe(`${LEAD}「遺言」「ハンコ」のことは、次の動きの説明にあります。\n・自分で書く遺言書の押印：「要る」を「要らない」に（成立した法律。2027年6月1日（火）から）`);
      // 罰を書いてある変わることなら、することの言い方がちがっていても
      expect(at('国旗を破ったら捕まる？').text).toBe(`${LEAD}「国旗」のことは、次の動きの説明にあります。\n・国旗の損壊：2年以下の拘禁刑か、20万円以下の罰金（成立した法律）`);
    });

    it('したいこと・困っていること・だれなのか・わけを言っていれば、出さない。その行に書いていないことを聞いていても', () => {
      for (const q of ['国旗を買いたい', '遺言はだれが書く？', '国旗が燃えた。どうすればいい？', '国旗の工場の見学は？', '国旗の補助金はある？']) expect(at(q).text, q).not.toContain('次の動きの説明');
      // なくしたと言っている人に、手数料のことを答えない
      for (const q of ['パスポートをなくした', 'パスポートをなくしたら？']) expect(at(q).text, q).not.toContain('パスポートの法律');
      expect(at('パスポートはいくら？').text).toContain('パスポートの法律が公布の説明です。');
    });

    it('してよいか・要るかを、2つ以上のことばで聞いていれば、変わることを聞くのと同じに。予算の額で答えない', () => {
      const a = at('子どもの個人情報は、親の同意がいる？');
      expect(a.text.split('\n')[0]).toBe('個人情報の法律が公布の説明です。');
      expect(runs(a)[0]).toEqual({ kind: 'update', id: 'curated:data' });
    });

    it('まだ決まっていない案の中のお金では、いまの手当の質問に答えない。お金が何に使われているかにも', () => {
      // いまの手当のことは載せていないと、先に言う
      expect(at('障害のある子どもの手当は？').text.split('\n')[0]).toContain('このサイトの制度の一覧にはありません');
      expect(at('障害のある子どもの手当は増える？').text.split('\n')[0]).toBe('障害のある子どもの手当の法律案（12月4日提出）、成立せずの説明です。');
      expect(at('個人情報に使われているお金は？').text).toMatch(/^この質問には、決まった規則では答えられません。/);
    });
  });

  it('当たる変わることが多すぎれば（4つ以上）、足さない', () => {
    const many = ['港', '橋', '道', '川'].map((w, i) => move(`m${i}`, `${w}の法律`, 'law', [change(`${w}の利用料`, { to: '通行料をなくす' })]));
    const some = (n: number): AppData => ({ ...DATA, updates: { ...DATA.updates, items: many.slice(0, n).map(x => x.u) }, matters: { ...DATA.matters, items: many.slice(0, n).map(x => x.m!) } });
    expect(ask('利用料の通行料は変わる？', undefined, some(3)).text.split('\n').slice(1)).toEqual(['・港の利用料：通行料をなくす（成立した法律）', '・橋の利用料：通行料をなくす（成立した法律）', '・道の利用料：通行料をなくす（成立した法律）']);
    expect(ask('利用料の通行料は変わる？', undefined, some(4)).text).not.toContain('次の動きの説明');
  });
});

describe('いくつもの中身がある動きの、1つの行を読んでいるとき', () => {
  const row = (key: string) => (s: AppStore) => s.readChange(key, true);
  it('名前を言わない質問は、その行のこと', () => {
    for (const q of ['いつから？', '何が変わるの？', 'だれに関係する？', 'くわしく教えて']) {
      const a = ask(q, row('curated:taiko~2'));
      expect(a.text, q).toContain('・いつから：2028年5月1日（月）からです。');
      expect(a.text, q).not.toContain('ベビーシッター');
    }
    expect(ask('いつから？', row('curated:taiko')).text).toContain('・いつから：2028年1月1日（土）からです。');
    // 「この件」も
    expect(ask('この件をわかりやすく説明して', row('curated:taiko~2')).text).toContain('重量税に、車の重さで決まる額を上乗せします。');
    // 答えが載っていないこと
    expect(ask('財源は？', row('curated:taiko~2')).text.split('\n')[0]).toBe('いま開いている「電気自動車の重量税」のことで、載せているのは次のとおりです。ここにないことは、公式ページで確かめてください。');
  });

  it('動きの名前だけで開いたときと、一覧の行は、その動きの全体のこと', () => {
    const whole = ask('何が変わるの？', s => s.openUpdate('curated:taiko')).text;
    expect(whole).toContain('税制改正の大綱を閣議決定で変わることの説明です。');
    expect(ask('何が変わるの？', s => (s.showUpdates('tax', 'all'), s.toggleUp('curated:taiko'))).text).toBe(whole);
  });

  it('「いま見ている画面」は、行の名前を先に言う（長い1行の終わりが切れても、残る）。動きの題は、かっこの中', () => {
    expect(ctxOf(row('curated:taiko~2')).screen).toBe('政策の動き › 電気自動車の重量税（税制改正の大綱を閣議決定）');
    expect(ctxOf(row('curated:taiko')).screen).toBe('政策の動き › ベビーシッターの利用料（税制改正の大綱を閣議決定）');
    // 変わることが1つの動きと、動きの名前だけで開いたときは、題
    expect(ctxOf(row('curated:seats')).screen).toBe('政策の動き › 衆議院の議員を減らす法律が成立');
    expect(ctxOf(s => s.openUpdate('curated:taiko')).screen).toBe('政策の動き › 税制改正の大綱を閣議決定');
  });

  it('ほかの行のことを名前で聞かれたら、そちらのこと', () => {
    expect(ask('ベビーシッター代はいつから引ける？', row('curated:taiko~2')).text).toContain('・いつから：2028年1月1日（土）からです。');
  });
});
