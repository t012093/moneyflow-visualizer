import { describe, expect, it } from 'vitest';
import { filterJGrants } from '../lib/jgrants.ts';
import { ask, data, model, open, prog, today } from '../test/realData.ts';
import { followAsk, listAsk } from './asks.ts';

/**
 * 制度・受付中の補助金（Jグランツ）・法律を開いたまま、名前を言わずに聞かれたとき（読み方は asks.ts の followAsk と listAsk、答えは local.ts の ansFollow・ansOpened・ansOpenGrant）。
 * 開いているもののことなら、それで答える。ほかのことなら、開いていないときと同じ答え（開いている制度の説明を、聞かれたことの答えに見せない）
 */
const at = (id: string) => open(`find/${id}`);
const first = (t: string): string => t.split('\n')[0]!;
/** 開いている制度のことだと決めきれないときの、はじめの1文 */
const lead = (name: string): string => `いま開いている「${name}」のことで、載せているのは次のとおりです。ここにないことは、公式ページで確かめてください。`;
/** 読み取れない質問に添える、聞き方の例 */
const hint = (name: string): string => `\nいま開いている「${name}」のことは、「対象は？」「いくら？」「必要な書類は？」のように聞くと、答えられます。`;
/** 受付中の補助金のうち、いちばん早く締め切るもの */
const grant = filterJGrants(data.jgrants.items, { query: '', area: '' }, today)[0]!;

/** その制度のことだと、はっきり分かる質問 */
const SURE: Record<string, readonly string[]> = {
  jidou: ['住民税が非課税でももらえる？', 'なんさいまで もらえるの', '子供が海外留学してても続くの', 'この制度って自営業の家でも使えますか'],
  'it-dx': ['それも申し込みたい', 'この制度はいつからある？', 'この補助金に税金はかかる？', '年収 いくらまで', '税金を滞納していてももらえる？'],
  seiho: ['年寄りじゃなくても受けれる？', '働いてても受けられますか？']
};
/** その制度のことだろうが、載せていることの中に答えがあるとは限らない質問 */
const LIKELY: Record<string, readonly string[]> = {
  jidou: [
    '浪人生は？', '公務員だとどうなる', '引っ越したらどうなる？', '代理人が申請できる？', '申し込みは4月でもいい？', '書類はどこに送ればいい？', '高校を出たら自分で止める手続きするの？', '夫がアメリカ人でも関係ない?', '公務員なんですけど、市役所じゃなくて職場に出すんですか？', '通帳なくした 申し込みできる？', '養子縁組したばかりの子の分はいつから？',
    // ほかの制度やお金を、いまもらっている・持っているとして言っているだけ
    '借金があっても大丈夫？', 'ほかの補助金をもらっていても大丈夫？', '同居してるじいちゃんの年金も収入に入れられちゃう？',
    // 個人の制度は、「給付金」とも呼ぶ
    '給付金の支給日は？'
  ],
  'it-dx': [
    '補助金の上限額は？', '補助金は返さなくていいの？', 'パソコンは補助金で買える？', 'リースの場合はどうなりますか', '前回落ちました。同じ内容で再チャレンジできます？', '消費税を滞納してても申請だけはできる？', 'NPO法人は対象外でしょうか。', 'てことは半分は自腹？', '会計ソフトを乗りかえるだけでもいい？', '開業届 出してない 申請できる？', 'コンビニのフランチャイズ店も申し込んでいいんですか？', '従業員ゼロで自分ひとりなんですが対象になりますか？'
  ],
  seiho: ['児童手当は収入に数えられちゃう？', '失業保険もらってる間は無理ですか？', 'スマホは持っててもいいですか？', '持ち家があるんですけど売らなきゃだめですか', 'メルカリで売ったお金も言うの？', '違う市に移ったら一からやり直し？']
};
/** ほかのことを聞いている質問 */
const OTHER: readonly string[] = [
  // 予算・税・法律・動き・事業
  '防衛費は？', '公共事業は？', '予備費は？', '社会保障の推移は？', '消費税はいくら？', '借金はいくら？', '動きの一覧は？', '国籍法改正案の中身は？', '民法は変わる？', '同性婚が認められたら教えて', 'NTTデータへの支払いは？', '健康保険料はいくら？',
  // 名前のはじめが予算の項目
  '公共事業はまだ申し込める？', '義務教育（先生の給与）はまだ申し込める？',
  // 制度をさがしている
  '補助金の一覧は？', 'ほかの補助金は？', '受付前の補助金は？', '締切が近い補助金は？', '使える制度は？', '誰でも使える制度は？', '年収300万円でも使える制度は？', '省エネの補助金は誰が使える？',
  // ほかの制度
  '高校無償化の所得制限は？', '年金は何歳から？', '年金 何歳から', '給付型奨学金 年収 いくらまで', '給付奨学金と授業料免除は両方もらえる？', '教員になれば奨学金を返さなくていい？', '年金をもらいながら、週3日働いても問題ない？', '育休中に働いてもいい？',
  // 困りごと・自分の税金
  '食べるものがない', '家賃が払えない', '海外に進出したい', 'ペットの治療費の補助は？', '副業の税金は？', '親からお金をもらったら税金かかる？', 'だまされない方法は？',
  // このサイトのこと
  'この情報を使ってもいい？'
];

describe('制度を開いたまま聞かれたとき：見分け（asks.ts）', () => {
  it('自分の場合や、申請のしかたを言っていれば、開いている制度のこと。ほかの制度・税・法律・さがしものを言っていれば、ちがう', () => {
    for (const q of ['住民税が非課税でももらえる？', 'この制度って自営業の家でも使えますか', '税金を滞納していてももらえる？', '年寄りじゃなくても受けれる？']) expect(followAsk(q)?.kind, q).toBe('sure');
    for (const q of ['浪人生は？', '公務員だとどうなる', '前回落ちました。同じ内容で再チャレンジできます？', 'てことは半分は自腹？']) expect(followAsk(q)?.kind, q).toBe('likely');
    for (const q of ['補助金の一覧は？', '国籍法改正案の中身は？', '高速道路は無料になる？', 'この情報を使ってもいい？', '年金は何歳から？', '副業の税金は？', '児童手当']) expect(followAsk(q), q).toBe(null);
  });

  it('その制度の名前や説明にあることばは、ほかの話題ではない', () => {
    // 「奨学金」は、奨学金の制度を開いていれば、その制度のこと
    expect(followAsk('奨学金は成績が悪いともらえない？')).toBe(null);
    expect(followAsk('奨学金は成績が悪いともらえない？', '高等教育の修学支援新制度、給付奨学金')).not.toBe(null);
  });

  it('制度をさがしている・ならべて見たい質問か', () => {
    for (const q of ['補助金の一覧は？', 'ほかの補助金は？', '受付前の補助金は？', '締切が近い補助金は？', '一番多くもらえる補助金は？']) expect(listAsk(q), q).toBe(true);
    for (const q of ['補助金の上限額は？', '給付金の支給日は？', '補助金は返さなくていいの？', '申請書はどこに送る？']) expect(listAsk(q), q).toBe(false);
  });
});

describe('制度を開いたまま聞かれたとき：答え（実際のデータ）', () => {
  it('はっきり分かる質問は、その制度の答え。画面は動かさない', () => {
    for (const [id, qs] of Object.entries(SURE)) {
      for (const q of qs) {
        const a = ask(q, at(id));
        expect(first(a.text), `${id}：${q}`).toContain(prog(id).name);
        expect(first(a.text), `${id}：${q}`).not.toBe(lead(prog(id).name));
        expect(a.action, `${id}：${q}`).toBeUndefined();
        // 開いていなければ、その制度だと決めない
        expect(ask(q).text, q).not.toBe(a.text);
      }
    }
  });

  it('決めきれない質問は、開いている制度について載せていることだと先に言う。画面は動かさない', () => {
    for (const [id, qs] of Object.entries(LIKELY)) {
      for (const q of qs) {
        const a = ask(q, at(id));
        expect(first(a.text), `${id}：${q}`).toBe(lead(prog(id).name));
        expect(a.text.split('\n')[1], `${id}：${q}`).toContain(prog(id).name);
        expect(a.action, `${id}：${q}`).toBeUndefined();
        expect(ask(q).text, q).not.toContain('いま開いている');
      }
    }
  });

  it('ほかのことを聞いていれば、開いていないときと同じ答え。読み取れなければ、聞き方の例を添える', () => {
    let hints = 0;
    for (const q of OTHER) {
      const home = ask(q);
      for (const id of ['jidou', 'it-dx']) {
        const a = ask(q, at(id));
        const more = a.text.endsWith(hint(prog(id).name));
        hints += more ? 1 : 0;
        expect({ ...a, text: more ? a.text.slice(0, -hint(prog(id).name).length) : a.text }, `${id}：${q}`).toEqual(home);
      }
      expect(ask(q, at(grant.id)), `${grant.title}：${q}`).toEqual(home);
    }
    expect(hints).toBeGreaterThan(0);
    // 添えるのは、読み取れなかったときだけ。制度を開いていなければ、添えない
    for (const id of ['jidou', 'it-dx']) expect(ask('あいうえお', at(id)).text).toBe(ask('あいうえお').text + hint(prog(id).name));
    for (const hash of ['home', 'flow/defense', 'find', `find/${grant.id}`]) expect(ask('あいうえお', open(hash)).text, hash).not.toContain('いま開いている');
  });

  it('その制度の名前を言って聞かれたら、名前で聞かれたときと同じ答え', () => {
    for (const [q, id] of [['児童手当の対象は？', 'jidou'], ['生活保護って車を持ってたらだめ？', 'seiho'], ['IT導入補助金でパソコンは買える？', 'it-dx']] as const) expect(first(ask(q, at(id)).text), q).toBe(first(ask(q).text));
  });

  it('育児休業の制度を開いていれば、「育休中に働いてもいい？」は、その制度のこと', () => {
    expect(ask('育休中に働いてもいい？', at('ikukyu')).text).toContain(prog('ikukyu').name);
  });

  it('申請の準備を開いていても、同じ', () => {
    for (const q of [...SURE['it-dx']!, ...LIKELY['it-dx']!]) expect(first(ask(q, open('apply/it-dx')).text), q).toContain(prog('it-dx').name);
    for (const q of ['防衛費は？', '補助金の一覧は？', '家賃が払えない']) expect(ask(q, open('apply/it-dx')).text, q).toBe(ask(q).text);
  });
});

describe('受付中の補助金（Jグランツ）を開いたまま聞かれたとき（実際のデータ）', () => {
  it('名前・地域・締切を言い、条件と書類は載せていないと言う。公式ページを出典に', () => {
    for (const q of ['締切はいつ', '必要な書類は？', 'この補助金はいくら？', 'だれが使える？', '補助金の上限額は？', '前回落ちました。同じ内容で再チャレンジできます？']) {
      const a = ask(q, at(grant.id));
      expect(a.text, q).toContain('いま開いている補助金は、次のものです。条件や必要な書類は、このサイトには載せていません。');
      expect(a.text, q).toContain(grant.title);
      expect(a.sources?.length, q).toBeGreaterThan(0);
      expect(a.action, q).toBeUndefined();
    }
  });

  it('個人の制度の言い方（給付金・支援金）なら、開いている補助金のことではない', () => {
    for (const q of ['給付金の受け取りは？', '支援金の対象は？']) expect(ask(q, at(grant.id)), q).toEqual(ask(q));
  });
});

describe('ウォッチの案件を開いたまま聞かれたとき（実際のデータ）', () => {
  const unknown = first(ask('あいうえお').text).slice(0, 20);
  // 案件の動きは、案件と同じ番号の記録のことも、人が書いた記録のこともある。まだ1件も無いこともある（令和8年度の補正予算）
  const matters = model.matters;

  it('「この件について」「この法律はいつから？」：その案件の、いちばん新しい動きの説明。動きが無ければ、進み具合', () => {
    for (const m of matters) {
      const u = m.updateIds.map(id => model.upById.get(id)).find(x => !!x);
      for (const q of ['この件について', 'この件はいつから？', 'この法律はいつから？']) {
        const a = ask(q, open(`watch/${m.id}`));
        expect(a.text.startsWith(unknown), `${m.id}：${q}`).toBe(false);
        if (u) expect(a.text, `${m.id}：${q}`).toContain(first(u.summary).slice(0, 20));
        else expect(a.text, `${m.id}：${q}`).toContain(m.title);
      }
    }
  });

  it('「この件はどうなってる？」「いつ決まる？」：進み具合（「その後どうなった？」と同じ答え）', () => {
    for (const m of matters) {
      const store = open(`watch/${m.id}`);
      const how = ask('この件は、その後どうなった？', store);
      expect(first(how.text), m.id).toContain(m.title);
      for (const q of ['この件はどうなってる？', 'この件はいつ決まる？', 'この法案はいつ成立する？', 'この予算はいつごろ決まる？']) expect(ask(q, store), `${m.id}：${q}`).toEqual(how);
    }
  });

  it('案件を開いていなければ、どれのことか決めない', () => {
    for (const hash of ['watch', 'home', 'watch/ない案件']) expect(ask('この件について', open(hash)).text.startsWith(unknown), hash).toBe(true);
  });
});
