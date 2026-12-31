import { describe, expect, it } from 'vitest';
import { acts, ask, ctxOf, data, open, prog } from '../test/realData.ts';
import { localAnswer } from './local.ts';
import { TALK_SOS, UNKNOWN_LINE, givesHelp } from './texts.ts';

/**
 * はじめて見る言い方の質問。12月30日に、答えの規則を見ていない人が書いた文（お金と国会のこと・手続きのこと・ふだんの話）で測ったとき、
 * 読みちがえたものと、それによく似た、別の話。答えは、文の中の1つのことばだけで決めない（長い文の、わきの話で、答えを取りちがえない）
 */
const text = (q: string): string => ask(q).text;
const lines = (q: string): string[] => text(q).split('\n');

describe('はじめて見る言い方の質問（実際のデータ）', () => {
  it('支出先は、「中抜き」「請けてる会社」「会社の名前で」と聞かれても、「事業と支出先」へ。載せていないことは、先に言う', () => {
    const rows: [string, RegExp][] = [
      ['中抜き ランキング', /^会社がいくらもうけたかや、「中抜き」にあたるかは、載せていません。/],
      ['マイナンバーの問い合わせ電話30分つながらん。あれ請けてる会社と金額教えて', /^国の事業からお金を受け取った会社や団体の名前/],
      ['近所の建設屋が国から何千万ももらっとるって噂だけど、会社の名前で調べれる?', /^国の事業からお金を受け取った会社や団体の名前/],
      ['防衛省の契約で1者応札だったもののうち、いちばん大きい契約は？', /^入札に何者が応じたかの一覧は、載せていません。/]
    ];
    for (const [q, re] of rows) {
      expect(text(q), q).toMatch(re);
      expect(text(q), q).toContain('「事業と支出先」に載せています。');
      expect(acts(ask(q)), q).toContainEqual({ label: '「事業と支出先」を表示', run: { kind: 'view', view: 'projects' } });
    }
    // 会社のことを言っているだけ
    for (const q of ['会社の名前で領収書をもらった', '会社をやめたら、もらえるお金は？']) expect(text(q), q).not.toContain('「事業と支出先」に載せています。');
  });

  it('国の借金の残高や資産は、載せていないと言ってから、新しく借りる分の額を言う', () => {
    expect(lines('くにのしゃっきん ひとりいっせんまんえんって せんげつうまれたうちのこも ですか')[0]).toMatch(/^国の借金の総額（国債の残高）は、このサイトのデータにはありません。/);
    expect(lines('国の借金1300兆って脅すくせに資産の話はしないよね。差し引きしたらいくら?')[0]).toMatch(/^国の借金の総額（国債の残高）も、国の資産の額も、このサイトのデータにはありません。/);
    for (const q of ['国債はいくら発行する？', '今年度の国債の発行額は？']) expect(text(q), q).toMatch(/^国債（借金）は/);
  });

  it('予算の中身は、円グラフの空らん・「その他」の中身・総額と前年度比だけ、と聞かれても、その項目の答え', () => {
    expect(text('公民のワークの答えなくした。歳出の円グラフ ①社会保障 ②(   ) ③地方交付税 の②って何')).toMatch(/^使いみちでいちばん大きいのは/);
    expect(text('「その他」で何兆円もあるやん。何入ってんの、いちばん怪しいわ').split('\n')[1]).toMatch(/^その他（行政の運営・予備費など）は/);
    expect(text('3月議会の質問用です。令和8年度の地方交付税の総額、前年度比、重点支援交付金の追加分の額、この3つだけで結構です')).toMatch(/^地方交付税交付金などは/);
  });

  it('わきの話のことばで、答えを取りちがえない（ニュースの一覧・動きの一覧・税の額）', () => {
    // 「早めに動きたい」は、政策の動きを聞いていない
    expect(text('食料品の消費税ゼロはもう決まった話ですか?レジ屋さんが設定変更2か月待ちって言うので早めに動きたい')).toMatch(/^飲食料品の消費税は/);
    // お店の話のあとの、酒税のこと。いつ変わったかは載せていない
    expect(text('第三のビール高くなったってお客さんに文句言われる。うちのせいじゃないのに。酒税が変わったのは10月だったかな')).toMatch(/^「酒税」の税率や、それが変わる時期は、載せていません。/);
    expect(text('住民税はいつ払うの')).toMatch(/^「住民税」を払う時期は、載せていません。/);
    // 国のお金で買うものを聞いている。税収の額ではない
    expect(text('ぜいきんのさくぶん かいてる しょうぼうしゃは くにのおかねで かってるの')).not.toContain('税収は');
    // 2つのことばの、ちがいを聞いている
    const both = text('閣議決定ってよく聞くけど法律とどっちが強いの?面接で聞かれたら詰む').split('\n');
    expect(both[0]).toContain('閣議決定');
    expect(both[1]).toMatch(/^法律は、国会が作る/);
  });

  it('制度は、うろおぼえの名前・ひらがな・わきの事情があっても、聞かれたことに合う行から言う', () => {
    expect(text('年金生活者なんとか給付金の封筒が来ましたが、まだ開けておりません')).toMatch(/^年金生活者支援給付金（老齢）は、/);
    expect(text('生活ほごの相談したら永住のビザに響きますか')).toMatch(/^生活保護は、/);
    expect(lines('とうゆだい たかくて こまってます')[0]).toBe('灯油を買うお金のための制度は、このサイトの制度の一覧にはありません。');
    expect(lines('別居中の夫の口座に児童手当が入っています。私が子どもを育てています')[0]).toMatch(/^条件には、「父母が別居しているときは、/);
    // 「どっちの名前で申し込む」は、だれが申請するか
    expect(text('共働きです。育休の給付金は、どっちの名前で申し込むの')).toContain('だれ');
    // 任意団体・子ども食堂は、団体の制度
    expect(text('任意団体で子ども食堂をやっています。使える助成金は')).toContain(prog('kyumin').name);
    // 先に買ってしまった話は、しくみの説明を載せていないと言う（冷蔵庫の補助金をさがさない）
    expect(text('冷蔵庫を先に買っちゃいました。後から補助金は申請できますか')).toMatch(/^返す必要があるか、/);
    // 申請の締切に間に合うかより、GビズIDのこと
    const id = text('GビズIDまだ取ってない。来週の締切に間に合わないかな');
    expect(id).toMatch(/^GビズIDは、/);
    expect(id).toContain('おおむね2週間');
    // これから受けたいもの
    expect(lines('傷病手当金が終わる。障害年金に切りかえたい')[0]).toBe('障害年金は、このサイトの制度の一覧にはありません。');
  });

  it('このサイトのことは、長い話のあとの1文でも、いつもの答え', () => {
    const same: [string, string][] = [
      ['年収入れちゃった。これどっかに送信されてる？', '入れたことは、どこかに送られる？'],
      ['誰が作ってるのこれ', 'このサイトは誰が作っていますか？'],
      ['ここの金額ほんとに合ってる？', 'このサイトの情報は正しい？'],
      ['パソコン替えたらウォッチリスト空っぽになった', 'スマホで設定したことは、パソコンでも見られる？']
    ];
    for (const [q, plain] of same) expect(text(q), q).toBe(text(plain));
  });

  it('脅されている子どもには、子どもが電話できる所も言う', () => {
    const a = text('写真をクラスの人にまわすって言われてる');
    expect(givesHelp(a)).toBe(true);
    expect(a).toContain('#9110');
    expect(a).toContain('24時間子供SOSダイヤル（0120-0-78310）');
    for (const q of ['遠足の写真をクラスの人にまわすって言われたけど、まだ来ない', '写真をクラスで回して見た']) expect(givesHelp(text(q)), q).toBe(false);
  });

  it('答えられないときの1行（困っていることがあるとき）は、いちばん最後。答えの前に、大きく出さない', () => {
    for (const q of ['仕事が続かなくて困っている', '収穫の人手が足りない']) {
      const ls = lines(q);
      expect(ls[0]!.startsWith(UNKNOWN_LINE), q).toBe(true);
      expect(ls.at(-1), q).toBe(TALK_SOS);
      expect(ls.filter(l => l === TALK_SOS), q).toHaveLength(1);
    }
  });

  it('いくつものことばを入れて当たるものが無いとき、何も出ないボタンを出さない。1つで当たることばがあれば、それだけでさがせる', () => {
    const at = (q: string, found: readonly string[]) => localAnswer(q, ctxOf(open()), w => found.includes(w));
    // 当たるものは「堤防」だけ
    const one = at('木曽川の堤防の図面はどこ', ['堤防']);
    expect(one.text).toContain('が入ったものは、このサイトのデータには見つかりませんでした。下のボタンで、「堤防」だけでさがせます。');
    expect(acts(one).map(a => a.run)).toEqual([{ kind: 'search', query: '堤防' }]);
    // 終わりの1字を除いた「水道」に当たる
    expect(acts(at('水道局の庁舎の色', ['水道'])).map(a => a.run)).toEqual([{ kind: 'search', query: '水道' }]);
    // どれにも当たらない
    const none = at('木曽川の堤防の図面はどこ', []);
    expect(none.text).toMatch(/見つかりませんでした。答えられるのは、国の予算と税金、政策の動き、制度と補助金のことです。$/);
    expect(acts(none)).toEqual([]);
    // 「大きい順」「所管」のような、しぼれないことばは、ボタンにしない
    expect(acts(at('基金の残高が大きい順に10本', ['基金', '残高', '10本'])).map(a => a.run)).toEqual([{ kind: 'search', query: '基金' }]);
  });

  it('質問の中の法律の名前を落とさない（「議員が出した国籍法」）：法案があればその法案、無ければ、その名前でさがすボタン。議員・内閣・改正案だけで、さがさせない', () => {
    // 制度の名前の法律（「児童扶養手当法」）は、その制度の答え
    const laws = data.matters.items.flatMap(m => (m.id.startsWith('gian:') && /^([^のに及]{1,9}法)の一部を改正する/.exec(m.title)?.[1]) || []).filter(law => !data.programs.some(p => law.startsWith(p.name)));
    // （その形の法案が、記録に1件も無い時期もある。作った法案での確かめは、bills.test.ts）
    for (const law of laws.slice(0, 3)) {
      expect(ask(`参議院議員が出した${law}の改正案と内閣の案のちがいは？`), law).toEqual(ask(`参議院議員が出した${law}の改正案は？`));
      expect(text(`参議院議員が出した${law}の改正案と内閣の案のちがいは？`), law).toContain(law);
    }
    const other = data.updates.items.map(u => /(?:^|[^\p{Script=Han}\p{Script=Katakana}ー\p{Script=Hiragana}])([\p{Script=Han}ー]{3,}法)(?:施行|第)/u.exec(u.title)?.[1]).find(law => law && !law.endsWith('税法') && !data.matters.items.some(m => m.title.includes(law)));
    if (other) expect(acts(ask(`参議院議員が出した${other}の改正案と内閣の案のちがいは？`)), other).toContainEqual({ label: `「${other}」でさがす`, run: { kind: 'search', query: other } });
    for (const q of ['衆議院の優越って何？', '参議院議員の任期は何年？', '国会議員の給料は上がるの？']) for (const x of acts(ask(q))) expect(x.label, q).not.toMatch(/^「(?:衆議院|参議院|国会)(?:議員)?」/);
  });

  it('「ウォッチしといて」「教えといて」も、頼み', () => {
    const m = data.matters.items.find(x => x.id.startsWith('gian:') && !x.stop) ?? data.matters.items.find(x => !x.stop)!;
    expect(ask(`「${m.title}」をウォッチしといて`)).toEqual(ask(`「${m.title}」をウォッチしておいて`));
    expect(text(`「${m.title}」をウォッチしといて`)).toMatch(/^ウォッチに足しました：/);
    expect(text('省エネの補助金が出たら教えといて')).toMatch(/^待ち受けに足しました：/);
  });
});
