import { describe, expect, it } from 'vitest';
import { isOver, statusLine } from '../lib/find.ts';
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
  'it-dx': ['保育園でも使える？', 'それも申し込みたい', 'この制度はいつからある？', 'この補助金に税金はかかる？', '年収 いくらまで', '税金を滞納していてももらえる？'],
  seiho: ['年寄りじゃなくても受けれる？', '働いてても受けられますか？']
};
/** その制度のことだろうが、載せていることの中に答えがあるとは限らない質問 */
const LIKELY: Record<string, readonly string[]> = {
  jidou: [
    '浪人生は？', '公務員だとどうなる', '引っ越したらどうなる？', '代理人が申請できる？', '申し込みは4月でもいい？', '書類はどこに送ればいい？', '高校を出たら自分で止める手続きするの？', '夫がアメリカ人でも関係ない?', '公務員なんですけど、市役所じゃなくて職場に出すんですか？', '通帳なくした 申し込みできる？', '養子縁組したばかりの子の分はいつから？',
    // ほかの制度やお金を、いまもらっている・持っているとして言っているだけ
    '借金があっても大丈夫？', 'ほかの補助金をもらっていても大丈夫？', '同居してるじいちゃんの年金も収入に入れられちゃう？',
    // 個人の制度は、「給付金」とも呼ぶ
    '給付金の支給日は？',
    // 2つをならべて聞く・知りたいことを言う・変える・数え方・使いみち・自分の事情
    '書類は郵送ですか、それとも窓口に持っていくんですか', 'もらえるのかどうか知りたい', '自分がもらえるのか分からない', '途中で変更できますか', '申請の取り消しってできる？', '双子だと倍になったりする？', 'ボーナスも計算に入る？',
    '生活費に使いたいんですけど', '借金の返済には使えないですよね', '離婚したばかりなんですが、もらえますか', '通帳が旧姓なんですが大丈夫ですか', '自己負担はいくら', '分割でもらえますか', '後で返すお金？',
    // 予算の分野の名前と同じことばでも、その人の場合を聞いている（国の予算の額では答えない）
    '高校を卒業したら', '高校を中退したら', '大学に行ったら？', '子どもが働き始めたら', '子どもが海外にいる', '年金に影響する？', '子どもが留学したら', '子どもが結婚したら', '高校をやめて働いても？', '大学生は？', '子どもが国にいます。日本にいません。もらえますか？'
  ],
  shugaku: ['高校は？', '通信制高校は？', '定時制は？', '大学は？', '私立の高校は？', '学校をやめたら', '学校を休学したら', '入学金は？', '授業料は先に払う？', '授業料の差額は？'],
  ikukyu: ['期間の延長ってできますか', '手続きって会社がやってくれるんですか、それとも自分で行くんですか？', 'お金がもらえるのは月末ですか、それとも月初ですか', 'パートなんですけど対象になる？'],
  jukyo: ['家賃に充てたいんですが', '引っ越し代に使える？', '友達と住んでるんだけど対象になる？', '光熱費に使ってもいい？'],
  'it-dx': [
    '医療法人でも？', '学校でも？', '介護事業所は？', '農家は？', '補助金の上限額は？', '補助金は返さなくていいの？', 'パソコンは補助金で買える？', 'リースの場合はどうなりますか', '前回落ちました。同じ内容で再チャレンジできます？', '消費税を滞納してても申請だけはできる？', 'NPO法人は対象外でしょうか。', 'てことは半分は自腹？', '会計ソフトを乗りかえるだけでもいい？', '開業届 出してない 申請できる？', 'コンビニのフランチャイズ店も申し込んでいいんですか？', '従業員ゼロで自分ひとりなんですが対象になりますか？'
  ],
  seiho: ['大学に行ける？', '医療費は無料になる？', '医療費はただ？', '年金は払う？', '年金をもらっていても？', '介護は？', '車は持てる？', '児童手当は収入に数えられちゃう？', '失業保険もらってる間は無理ですか？', 'スマホは持っててもいいですか？', '持ち家があるんですけど売らなきゃだめですか', 'メルカリで売ったお金も言うの？', '違う市に移ったら一からやり直し？']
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
  // ほかのものの、延長・変更・数え方・使いみち
  '電車で行くべきですか、それともバスですか', '日本の人口が何人か知りたいです', '明日雨が降るのか知りたい', '消費税が倍になる？', '図書館の本の延長ってできますか', 'ビザの延長ってできますか', '国会の延長はある？',
  '防衛費に海上保安庁は含まれますか', '税金を教育に使ってほしい', '免許を更新し忘れたんだけど大丈夫？', '友達に返すお金がない', '国債は返さなくていいお金？', '法案の一覧を見たい', '運転免許の更新にひつようなものは？',
  // 学校・病院・年金・子どもと言っていても、開いている制度のことではない
  '学校を休みたい', '病院に行きたい', '学校の施設は？', '年金の記録は残っている？', 'こども誰でも通園制度って何', '下の子の保育料はただになる？', '子ども2人いるともらえるお金は？', '学校はいつから休み？', '病院はやっている？', '学校の統廃合は進んでいる？', '年金はいくら払われている？',
  '高校の近くに住んでいます。騒音で困っています', '大学を辞めたい', '学校を休ませたい。どうすればいい？', '子ども食堂はどこにある？無料？', '障害物をどけてほしい。どうすればいい？', '子どもを保育園に入れたい', '高校を中退した。働ける制度は？', '医療費の予算は？', '介護の予算は増えている？',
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
        // 締切を過ぎた制度の、申請のしかたの答えは、過ぎたことから始まる（名前は、上の1文にある）
        const p = prog(id);
        // 聞かれたことばのある文を引いているとき（said.ts）は、そのあと
        const [, ...rest] = a.text.split('\n');
        const own = /^「.+」のことは、次のように書かれています。$/.test(rest[0]!) ? rest.slice(1).find(l => !l.startsWith('・'))! : rest[0]!;
        expect([own.includes(p.name), statusLine(p, today) === own], `${id}：${q}`).toContain(true);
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
        // 聞き方の例は、答えのあと（話を聞いてもらえる所の1行があれば、その前）
        const more = a.text.includes(hint(prog(id).name));
        hints += more ? 1 : 0;
        expect({ ...a, text: a.text.replace(hint(prog(id).name), '') }, `${id}：${q}`).toEqual(home);
      }
      expect(ask(q, at(grant.id)), `${grant.title}：${q}`).toEqual(home);
    }
    expect(hints).toBeGreaterThan(0);
    // 添えるのは、読み取れなかったときだけ。制度を開いていなければ、添えない
    for (const id of ['jidou', 'it-dx']) expect(ask('あいうえお', at(id)).text).toBe(ask('あいうえお').text + hint(prog(id).name));
    for (const hash of ['home', 'flow', 'find', `find/${grant.id}`]) expect(ask('あいうえお', open(hash)).text, hash).not.toContain('いま開いている');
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

describe('政策の動き・ウォッチで開いている1件の、続きの質問（実際のデータ。読み方は opened.ts）', () => {
  const unknown = 'この質問には、決まった規則では答えられません。';
  const upd = (id: string) => open(`updates/${id}`);
  /** 国会で審議中の法案（自動で作った記録だけで、中身の要点は無い） */
  const bill = model.matters.find(m => m.id.startsWith('gian:') && /審議中/.test(model.upById.get(m.updateIds[0] ?? '')?.stage?.label ?? '') && m.updateIds.some(id => !model.upById.get(id)?.qa));

  it('どの発表・法案でも、名前を言わずに聞ける。画面は動かさない', () => {
    for (const u of model.visibleUpdates) {
      for (const q of ['何が変わるの', 'その後は？', '誰が出したの']) {
        const a = ask(q, upd(u.id));
        expect(a.text.startsWith(unknown), `${u.id}：${q}`).toBe(false);
        expect(a.action, `${u.id}：${q}`).toBeUndefined();
      }
    }
    for (const m of model.matters) {
      for (const q of ['何が変わるの', 'いつ決まりますか', '次はどうなる？']) {
        const a = ask(q, open(`watch/${m.id}`));
        expect(a.text.startsWith(unknown), `${m.id}：${q}`).toBe(false);
        expect(a.action, `${m.id}：${q}`).toBeUndefined();
      }
    }
  });

  it('進み具合は「その後どうなった？」と同じ文。中身の要点が無い法案は、載せていないと先に言う', () => {
    if (!bill) return;
    const store = open(`watch/${bill.id}`);
    const how = ask('この件は、その後どうなった？', store).text;
    for (const q of ['いつ成立しますか', 'いまどうなっている？', 'いつから？']) expect(ask(q, store).text, q).toBe(how);
    // この先のことを聞かれたら、残りの段階を先に。もう一方の院にも行くかは、法律のきまりで
    const ahead = `法律は、ふつう、衆議院と参議院の両方で可決されると成立します。この先の段階は、${bill.steps.slice(bill.cur + 1).join(' → ')}です。`;
    for (const q of ['次はどうなる？', 'このあとの流れは？', '衆議院にも行くの？', '参議院にも行くの？']) expect(ask(q, store).text, q).toBe(`${ahead}\n${how}`);
    // 国会での発言は載せていないので、読める所を。出典にも
    for (const q of ['どんな議論があったの？', '会議録はどこで読める？']) {
      const talk = ask(q, store);
      expect(talk.text, q).toContain('国会での発言は、国立国会図書館の「国会会議録検索システム」で読めます。');
      expect(talk.sources?.at(-1)?.url, q).toBe('https://kokkai.ndl.go.jp/');
    }
    expect(ask('反対した党は？', store).text).not.toContain('国会会議録検索システム');
    for (const q of ['何が変わるの', '私にも関係ある？', 'この法案の内容は？']) expect(first(ask(q, store).text), q).toMatch(/^この法案で何が変わるか、だれに関係するかの説明は、載せていません。/);
    expect(first(ask('反対した党は？', store).text)).toMatch(/^賛否や、議論の中身は、載せていません。/);
    expect(first(ask('罰則はありますか', store).text)).toMatch(/^条文や罰則などのくわしい中身は、載せていません。/);
    expect(first(ask('通りそう？', store).text)).toBe('成立するかどうかの見通しは、載せていません。');
  });

  it('人が書いた記録には、要点がある。そこに答えがあるとは限らないことを聞かれたら、先にそう言う', () => {
    for (const u of model.visibleUpdates.filter(x => x.qa)) {
      const about = ask('何が変わるの', upd(u.id)).text;
      expect(about, u.id).toContain(u.qa!.what);
      expect(about, u.id).not.toContain('のことで、載せているのは次のとおりです。');
      expect(first(ask('財源は？', upd(u.id)).text), u.id).toMatch(/^いま開いている.+のことで、載せているのは次のとおりです。ここにないことは、公式ページで確かめてください。$/);
    }
  });

  it('意見募集・公募なら、締切と、出す所。どちらでもない1件なら、締切は無いことを言ってから、受付中の制度', () => {
    const call = model.visibleUpdates.find(u => u.sourceId === 'pubcomment' && u.deadline && u.deadline >= today);
    if (call) {
      expect(first(ask('締切は？', upd(call.id)).text)).toMatch(/^意見募集は.+まで（/);
      expect(first(ask('意見はどこに出しますか', upd(call.id)).text)).toBe('出し方と送り先は、下の「出典」の公式ページにあります。');
    }
    for (const u of model.visibleUpdates) expect(ask('誰が出したの', upd(u.id)).text, u.id).not.toContain('出し方と送り先');
    // 金額のある発表でも、もらえる額とは限らない（「被害額は約3,100億円」）
    for (const u of model.visibleUpdates.filter(x => x.amount && !x.qa && !x.deadline)) {
      expect(ask('いくらもらえるの', upd(u.id)).text, u.id).not.toContain('金額：');
      expect(ask('金額は？', upd(u.id)).text, u.id).toContain(`金額：${u.amount}`);
    }
    if (bill) expect(ask('締切は？', open(`watch/${bill.id}`)).text).toMatch(/^いま開いている「.+」の、締切や申し込み方は、載せていません。ほかのものは、次のとおりです。\n/);
  });

  it('ほかのことを聞かれたら、開いていないときと同じ答え。読み取れなければ、この1件の聞き方の例を添える', () => {
    if (!bill) return;
    const store = open(`watch/${bill.id}`);
    for (const q of ['防衛費はいくら？', '児童手当はいくら？', '審議中の法案は？', '消費税はいつ下がる？', '家賃が払えない', '死にたい', 'だれか助けて', 'ウォッチって何？', '最近の動きは？', '今月の締切は？']) expect(ask(q, store).text, q).toBe(ask(q).text);
    expect(ask('今日の天気は？', store).text).toMatch(/\nいま開いている「.+」のことは、「何が変わる？」.*「いまの段階は？」のように聞くと、答えられます。$/);
  });

  it('知らせを頼まれたら、届かないことと、ウォッチの使い方', () => {
    for (const store of [open(), ...(bill ? [open(`watch/${bill.id}`)] : [])]) expect(first(ask('動きがあったときにメールか何かで通知を受け取ることはできますか', store).text)).toBe('メールやアプリへのお知らせはありません。');
  });
});

describe('制度・お金の流れのページを開いたまま聞かれたとき：点検で見つかった取りちがえ（実際のデータ）', () => {
  it('ほかの制度をさがす頼みは、開いている制度の説明で答えない', () => {
    for (const hash of ['find/it-dx', `find/${grant.id}`]) {
      for (const q of ['ほかの補助金を探して', '使える補助金を探して', '補助金をさがして', '自分が使える制度を探して', '制度をさがしたい', '返さなくていい給付金をさがして']) expect(ask(q, open(hash)).text, `${hash}：${q}`).toBe(ask(q).text);
    }
  });

  it('「税金について教えて」は、国の税収のこと。「税金はかかりますか」は、載せていないことと、国税庁のページ', () => {
    for (const hash of ['find/it-dx', 'find/seiho', `find/${grant.id}`]) expect(ask('税金について教えて', open(hash)).text, hash).toBe(ask('税金について教えて').text);
    for (const [id, q] of [['jidou', '税金はかかりますか'], ['it-dx', '補助金に税金はかかりますか'], ['kihon', '税金はかかる？']] as const) {
      const a = ask(q, at(id));
      expect(a.text, `${id}：${q}`).toMatch(/載せていません/);
      expect(a.sources?.some(s => /nta\.go\.jp/.test(s.url ?? '')), `${id}：${q}`).toBe(true);
    }
  });

  it('いつまでに申請するかを聞かれたら、提出先と書類ではなく、受付の締切', () => {
    for (const id of ['jidou', 'it-dx', 'kunren', 'shussan']) {
      for (const q of ['いつまでに申請すればいい', '申請の期限はいつですか', '申請はいつまで？']) expect(ask(q, at(id)).text, `${id}：${q}`).toBe(ask('締切は？', at(id)).text);
    }
    // 受付が終わった制度の、次の回
    const closed = model.programs.find(p => isOver(p, today) && /次の回/.test(p.statusText));
    if (closed) for (const q of ['次はいつですか', '次はいつ', '次回はいつ']) expect(ask(q, at(closed.id)).text, q).toContain('次の回');
  });

  it('自分の年金のことや、離婚したときのことは、開いている制度のこと（年金の予算の額にしない）', () => {
    for (const q of ['年金が年100万円ですがもらえますか', '障害年金の人は？']) {
      const a = ask(q, at('nenkin-shien'));
      expect(a.text, q).toContain(prog('nenkin-shien').name);
      expect(a.action, q).toBeUndefined();
    }
    // 児童手当を開いて「離婚したら」：ひとり親の児童扶養手当も
    expect(ask('離婚したらどうなりますか', at('jidou')).text).toContain(prog('jifu').name);
  });

  it('「これはひどい」：聞いていないことに、制度の説明だけを返さない', () => {
    for (const q of ['これはひどい', 'それは無理じゃない？']) expect(ask(q, at('it-dx')).text, q).toMatch(/^(?:いま開いている|この質問には、決まった規則では答えられません。)/);
  });

  it('お金の流れのページで「去年より増えましたか」「去年と比べて」：その項目の増減', () => {
    const said = ask('前年度と比べて増えた？', open('flow/social')).text;
    expect(said).toContain('前年度の当初予算と比べると');
    for (const q of ['去年より増えましたか', '去年と比べて', '前の年より減った？']) expect(ask(q, open('flow/social')).text, q).toBe(said);
  });

  it('設定が無くても、「うちの会社」「うちの店」と言っていれば、事業者の制度の一覧。会社員の人は、個人', () => {
    for (const q of ['うちの会社で使える補助金は？', 'うちの店で使える補助金ある？']) expect(first(ask(q).text), q).toMatch(/^事業者・中小企業が対象の制度は\d+件です/);
    expect(first(ask('会社員が使える制度は？').text)).not.toMatch(/^事業者/);
    // 何の補助金かも言っていれば、そのことばのある補助金（「うちの店が使える」は、だれのことかを言っているだけ）
    const eco = ask('省エネの補助金は？').text;
    if (/^受付中の補助金/.test(eco)) for (const q of ['うちの店が使える省エネの補助金は？', 'うちの会社で使える省エネの補助金は？', '私が使える省エネの補助金は？']) expect(first(ask(q).text), q).toBe(first(eco));
  });
});
