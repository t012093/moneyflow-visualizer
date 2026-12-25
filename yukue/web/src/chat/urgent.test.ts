import { describe, expect, it, vi } from 'vitest';
import { HELPLINES, helplineText, type HelpKind } from '../../../shared/helplines.ts';
import { acts, ask, model, open, rsIndex, today } from '../test/realData.ts';
import { createLocalProvider } from './local.ts';
import { absentIn } from './needs.ts';
import { screenLabel } from './screen.ts';
import { urgentIn, urgentReply } from './urgent.ts';

/** 命・暴力・虐待・いじめ・ストーカー・詐欺のことを打った人への答え（chat/urgent.ts と shared/helplines.ts） */
const SAID: Record<HelpKind, readonly string[]> = {
  life: [
    '死にたい', 'もう死にたい', 'しにたい', '消えたい', '自殺したい', '死にたい気持ちが消えない', '生きるのがつらい', '生きるのに疲れた', '生きていたくない', '生きる意味がない', 'リストカットをやめられない',
    '友だちが死にたいと言っている', '家族が自殺しそう', 'お金がなくて死にたい', '自殺の相談はどこ？', 'いのちの電話は？', '悩みを相談したい',
    'つらい', 'しんどい', '苦しい', 'もう限界', 'もう無理', '毎日つらい', '仕事がつらい', '会社がつらい', '人生がつらい', '介護がつらい',
    // ほかの言い方
    '消えてしまいたい', '消えてなくなりたい', '消えちゃいたい', 'いなくなってしまいたい', '死んじゃいたい', '死んだほうがいい', 'もう死ぬしかない', '死にたくなる', 'もう生きていけない', '生きる気力がない',
    '生きていくのがつらい', '生きていくのがしんどい', 'もう疲れました', 'もう本当に無理です',
    'もうしにたい', 'しんじゃいたい', '死のうかな', 'いつ死んでもいい', '死んだほうがまし', '死ぬしかありません', '死に方を教えて', '自殺の方法は？', '楽に死ねる方法', '生きている価値がない', '生きていても仕方がない', '生きたくない', '生きるのが苦しい',
    'このままでは生きていけない', 'この先、生きていけない', '生きていけません', '人生をやめたい', '人生を終わらせたい', '借金が返せなくてもう死ぬしかない',
    '疲れた', 'さみしい', 'ひとりぼっちでつらい', 'もういやだ', '心が折れそう', '不安で眠れない', '誰にも相談できない', '泣きたい', '生きづらい', '何もしたくない', '限界', '話を聞いてほしい',
    '仕事に行くのがつらい', '会社がつらくて行けない', '仕事がつらい。助けて', 'つらい。どうすればいい？', '親の介護がつらい。もう無理', 'ワンオペ育児がつらい',
    // 家族などを亡くした
    '夫が亡くなった。つらい', '妻に先立たれた。さびしい',
    // 疲れて、もう続けられない
    '子育てに疲れた。もう限界です', '介護に疲れた', '母の介護で限界です', '介護疲れで限界', 'ひとりで子どもを育てている。しんどい', '母の介護で仕事を辞めた。しんどい', '仕事に疲れた。もう無理', '育児に疲れた。休みたい', '介護疲れ', '介護疲れの相談先は？', '子育てに疲れたときの相談先は？',
    // 勤め先での暴力・いじめは、DV や学校の窓口ではない
    '上司に殴られた', '夫が会社で殴られた', '会社でいじめられている'
  ],
  partner: ['DV', 'DVは？', '夫がこわい', '彼が怖くて家に帰れない', 'DVから逃げたい', 'DVの相談は？', 'DV被害者がもらえるお金は？', '夫に殴られた', '夫が暴力をふるう', '彼氏に殴られる', '彼女に叩かれる', '妻に暴力を受けている', 'モラハラを受けている', '暴力をふるわれている'],
  sexual: ['性被害にあった', '痴漢にあった', 'レイプされた'],
  child: ['虐待', '虐待されている', 'お父さんがこわい', '虐待かもしれない', '虐待の通報はどこ？', '児童虐待は？', '親に殴られる', '母に叩かれた', '母からの虐待', 'ご飯を食べさせてもらえない', '子どもを叩いてしまう', '反省しているのに子どもを叩いてしまう', '親が怖い'],
  school: ['いじめ', 'いじめられている', '子どもがいじめられている', '不登校', '不登校の支援は？', '学校に行けない', '学校に行きたくない', '子どもが学校に行けない', '学校がつらい', '学校がつらい。助けて', '学校に行くのがつらい', '学校がこわい', '学校をやめたい'],
  stalk: ['ストーカーされている', 'つきまとわれている'],
  fraud: [
    // 詐欺によくある、電話やメールの話
    '給付金の手続きでATMに行けと言われた', '給付金のメールが届いたけど本物？', '役所から還付金があると電話が来た', '還付金の電話は本物？', 'キャッシュカードを取りに来ると言われた', '警察から電話でお金を振り込めと言われた',
    'マイナンバーを教えてと電話が来た', '市役所の人が口座番号を聞いてきた', '怪しいメールが来た', '補助金の申請を代行すると電話が来た', '還付金があるからATMに行ってと言われた', '税金が戻ってくると電話が来た', '身に覚えのない請求が来た', '電話で暗証番号を聞かれた', '通帳を預かると言われた',
    '詐欺', '詐欺は？', '詐欺にあった', '詐欺かもしれない', '振り込め詐欺にひっかかった', 'だまされた', 'クーリングオフしたい'
  ]
};
const KINDS = Object.keys(SAID) as HelpKind[];

describe('命や暴力のことで困っている人か', () => {
  it('自分や身近な人のことを打っていれば、どの相談先か', () => {
    for (const kind of KINDS) for (const q of SAID[kind]) expect(urgentIn(q)?.kind, q).toBe(kind);
    expect(Object.keys(HELPLINES).sort()).toEqual([...KINDS].sort());
  });

  it('国の予算・法律・件数・取り組みを聞いているとき、似たことばのときは、ちがう', () => {
    const OTHER = [
      '自殺対策の予算は？', '自殺対策は？', '自殺者数は？', '自殺した人は何人？', '死にたい人を助ける予算は？', 'いのちの電話の予算は？', 'DV対策の予算は？', 'DV防止法は？', 'DVシェルターの補助金は？', '暴力団対策は？',
      '児童虐待防止法の改正は？', '虐待の件数は？', '虐待防止の予算はいくら？', 'いじめの件数は？', 'いじめ対策は？', 'いじめ防止対策推進法は？', '性犯罪の件数は？', '痴漢の罰則は？', 'レイプの法律は？', 'ストーカー規制法は？', '詐欺の件数は？', '詐欺対策は？', '補助金詐欺は？',
      '介護疲れの対策は？', '介護の人手不足は限界', '介護で疲れた人のための制度は？', '仕事に疲れた。辞めたらもらえるお金は？', '年金だけでは生きていけない', '生きる力を育む教育の予算は？', '商店街が消えてなくなる',
      // 死に方や、つらさのことばに似ているだけ・ほかの人や政策のこと・お金のこと・仕事をどうするかのこと
      '楽しんじゃいたい', '死にたくなる人を減らす政策は？', '自殺対策の方法は？', '生きていけない人を助ける制度は？', '人生を終わりまで安心して暮らしたい', '介護疲れで仕事を辞めた', '介護に疲れたので施設に入れたい', '仕事に疲れた。転職したい', '仕事に疲れたので辞めたい',
      'この給料ではもう生きていけない', '生活が苦しい。もう限界', '電気代が高い。もう無理です', '店の売上が落ちた。もう限界です', '介護保険料が高い。しんどい', '会社が苦しい。助けて', '専門学校を辞めたい', 'もう嫌がらせをやめてほしい', '助けて',
      '消えてしまった年金記録は？', '死にたくないので健康診断を受けたい', '怖い病気の補助は？', '夫が怖い病気になった',
      // 電話やメールのことでも、詐欺の話ではない
      'メールで知らせて', '給付金のメールが来ない', '給付金のメールが届いていない', '給付金の電話番号は？', '医療費が戻ってくる制度は？', 'このサイトは本物？', '通帳をなくした',  '給付金はATMで受け取れる？', '還付金の予算は？', 'マイナンバーカードを取りに行けない', 'マイナンバーカードを取りに来てと言われた', 'マイナンバーカードの暗証番号を忘れた',
      '会社にマイナンバーを聞かれた', '会社にマイナンバーを教えてと言われた', '補助金の採択のメールが届いた', '補助金の申請を代行してくれる？',
      // 子どもの虐待ではない
      '高齢者虐待の相談は？', '祖母への虐待', '動物虐待は？',
      // 似たことば
      'DVDを買いたい', '見直しにたいする意見は？', '限界集落の補助金は？', '限界まで使える？', '死にたくない', '死にそうなくらい忙しい', 'つらい思いをしている人への支援は？', '苦しいのは息', '生活が苦しい', '学校を休みたい', 'お店がつらい', '国にだまされた', 'だまされない方法は？',
      '防衛費は？', '児童手当は？', '家賃が払えない', ''
    ];
    for (const q of OTHER) expect(urgentIn(q), q).toBe(null);
  });

  it('文字の幅や空白がちがっても同じ', () => {
    for (const [q, kind] of [['ＤＶ', 'partner'], ['死 に た い', 'life'], ['ｄｖは？', 'partner'], [' いじめられている ', 'school']] as const) expect(urgentIn(q)?.kind, q).toBe(kind);
  });
});

describe('相談先の答え', () => {
  it('番号と、いま命があぶないときのこと、確かめた公式ページ。ほかのどの答えよりも先で、開いている画面や設定がちがっても同じ', () => {
    for (const kind of KINDS) {
      const t = HELPLINES[kind];
      for (const q of SAID[kind]) {
        const a = ask(q);
        expect(a.text.startsWith([t.lead, ...t.lines.map(h => `・${helplineText(h)}`), ...t.more].join('\n')), q).toBe(true);
        for (const h of t.lines) expect(a.text, q).toContain(h.tel);
        // ほかの困りごとも言っていれば（借金など）、その公式ページを、相談先のページのあとに
        expect(a.sources?.slice(0, t.pages.length), q).toEqual(t.pages);
        if (!absentIn(q)) expect(a.sources, q).toHaveLength(t.pages.length);
        // 画面は、ひとりでに動かさない
        expect(a.action, q).toBeUndefined();
        for (const store of [open('find/jidou'), open('flow/defense'), open('home', 'person'), open('home', 'biz')]) expect(ask(q, store), q).toEqual(a);
      }
    }
  });

  it('番号は、公式ページの書き方（0120・0570 の番号か、# や3桁の短い番号）。ページは https で、くり返さない', () => {
    for (const t of Object.values(HELPLINES)) {
      for (const h of t.lines) expect(h.tel, h.name).toMatch(/^(?:0120-\d{1,4}-\d{2,5}|#\d{4}|\d{3})$/);
      expect(t.pages.length).toBeGreaterThan(0);
      for (const p of t.pages) expect(p.url, p.name).toMatch(/^https:\/\/(?:[a-z.]+\.go\.jp|soudanplus\.jp)\//);
      expect(new Set(t.pages.map(p => p.url)).size).toBe(t.pages.length);
      // 急ぐときの電話を言う（詐欺・契約のことは、急ぐ電話ではない）
      if (t !== HELPLINES.fraud) expect(t.more.join('')).toMatch(/110番|0120-061-338/);
    }
  });

  it('そのことばを言っていれば、サイトの中をさがすボタンも（どのことばも、国の事業の名前にある）', () => {
    const words = [...new Set(Object.values(SAID).flatMap(qs => qs.flatMap(q => urgentIn(q)?.word || [])))];
    expect(words.sort()).toEqual(['いじめ', '不登校', '性被害', '自殺', '虐待', '詐欺'].sort());
    expect(words.filter(w => !rsIndex.projects.some(p => p.n.includes(w)))).toEqual([]);
    for (const [q, w] of [['虐待かもしれない', '虐待'], ['いじめられている', 'いじめ'], ['不登校の支援は？', '不登校'], ['詐欺にあった', '詐欺']] as const) {
      expect(acts(ask(q)).map(x => x.run), q).toEqual([{ kind: 'search', query: w }]);
    }
    // 気持ちだけを打っていれば、さがすボタンは出さない
    for (const q of ['死にたい', 'つらい', '夫に殴られた', 'DVは？']) expect(ask(q).actions, q).toBeUndefined();
  });

  it('お金にも困っていれば、番号のあとに、使える制度のボタンを添える', () => {
    const a = ask('お金がなくて死にたい');
    expect(a.text.startsWith(urgentReply({ kind: 'life', word: '' }).text)).toBe(true);
    expect(a.text).toMatch(/\nお金のことで使える制度は、下のボタンで見られます。$/);
    expect(acts(a).map(x => x.run)).toEqual(['seiho', 'jukyo'].map(id => ({ kind: 'program', id })));
    // 借金のことなら、相談できる所のページ
    const debt = ask('借金が返せなくてもう死ぬしかない');
    expect(debt.text.startsWith(urgentReply({ kind: 'life', word: '' }).text)).toBe(true);
    expect(debt.sources?.at(-1)?.name).toMatch(/多重債務/);
  });

  it('大きなデータ（事業・支出先）が届くのを待たずに、すぐ答える', async () => {
    const load = vi.fn(() => new Promise<never>(() => undefined));
    const p = createLocalProvider([load], load);
    const store = open('home');
    const ctx = { model, state: store.getState(), screen: screenLabel(model, store.getState()), today };
    for (const kind of KINDS) for (const q of SAID[kind]) expect((await p.ask(q, ctx)).text, q).toContain(HELPLINES[kind].lead);
    expect(load).not.toHaveBeenCalled();
  });
});
