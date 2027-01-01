import { describe, expect, it } from 'vitest';
import { rowKey } from '../lib/changes.ts';
import { acts, ask, model, open, prog } from '../test/realData.ts';
import { absentIn } from './needs.ts';
import { urgentIn } from './urgent.ts';

/**
 * 暮らしの中の聞き方で、前は、聞かれたことと別のこと（国の予算・制度の一覧）を答えていたもの（実際のデータ）。
 * どれも、似ていて別のことを聞いている質問と、組にして確かめる
 */
const first = (q: string, hash?: string): string => ask(q, open(hash)).text.split('\n')[0]!;
/** 答えのボタンで開く制度 */
const programs = (q: string, hash?: string): string[] => acts(ask(q, open(hash))).flatMap(a => (a.run.kind === 'program' ? [a.run.id] : []));
const kinds = (qs: readonly string[]) => qs.map(q => [q, urgentIn(q)?.kind ?? null]);
const all = <T,>(qs: readonly string[], v: T) => qs.map(q => [q, v]);

describe('かんたん応答：暮らしの中の聞き方（実際のデータ）', () => {
  it('消えてしまいたい・生きていけない・疲れきったと言う人には、電話で相談できる所', () => {
    const LIFE = ['消えてしまいたい', '消えてなくなりたい', 'いなくなってしまいたい', '死んでしまいたい', 'もう生きていけない', '生きていけません', '生きていくのがつらい', '生きるのがしんどい', '生きる気力がない', '首を吊りたい', '死ぬしかない', '死んだほうがまし', '自殺の方法は？', '楽に死ねる方法'];
    const WORN = ['介護に疲れた', '介護疲れ', '親の介護がつらい', '母の介護で限界です', '子育てに疲れた。もう限界です', '育児に疲れた', '仕事に疲れた。もう無理', '人生に疲れた', 'ひとりで子どもを育てている。しんどい'];
    expect(kinds([...LIFE, ...WORN])).toEqual(all([...LIFE, ...WORN], 'life'));
    const OTHER = [
      '死にたくないので健康診断を受けたい', '死にたくなる人を減らす政策は？', '消えてしまった年金記録は？', '楽しんじゃいたい', '年金だけでは生きていけない', '生きていけない人を助ける制度は？', '自殺対策の方法は？', '人生を終わりまで安心して暮らしたい',
      '介護疲れの対策は？', '介護の人手不足は限界', '介護保険料が高い。しんどい', '電気代が高い。もう無理です'
    ];
    expect(kinds(OTHER)).toEqual(all(OTHER, null));
    // 疲れていて、どうしたいかも言っている人には、使える制度を先に（電話は最後に添える：urgent.test.ts）
    for (const q of ['仕事に疲れた。転職したい', '仕事に疲れたので辞めたい', '生活が苦しい。もう限界']) expect(first(q), q).toMatch(/の制度で、このサイトの一覧に載せているのは、次の\d+件です。$/);
  });

  it('あやしい電話・メール・請求のことは、詐欺の相談先。役所への問い合わせや、届かない給付金のことではない', () => {
    const FRAUD = ['還付金があるからATMに行ってと言われた', 'ATMで手続きするように電話で言われた', '給付金のメールが届いたけど本物？', '年金事務所から電話が来たけど本物？', '怪しいメールが来た', '身に覚えのない請求が来た', 'キャッシュカードを取りに来ると言われた', '電話で暗証番号を聞かれた', '税金が戻ってくると電話が来た', 'ATMに行けば給付金がもらえる？'];
    expect(kinds(FRAUD)).toEqual(all(FRAUD, 'fraud'));
    const OTHER = ['マイナンバーカードを取りに来るように言われた', '会社にマイナンバーを教えてと言われた', '給付金のメールが届いていない', '給付金のメールが来ない', '給付金の電話番号は？', '医療費が戻ってくる制度は？', 'このサイトは本物？', '通帳をなくした', 'オレオレ詐欺の対策は？'];
    expect(kinds(OTHER)).toEqual(all(OTHER, null));
  });

  it('買えるものを、制度の名前か、開いている制度で聞かれたら、そのもののことを書いた文を先に', () => {
    const told = /^「(?:レジ|パソコン)」のことは、次のように書かれています：.*対象の費用に入っていません/m;
    for (const q of ['IT導入補助金でレジは買える？', 'IT導入補助金でパソコンは買える？', 'IT導入補助金 パソコン']) {
      expect(ask(q).text, q).toMatch(told);
      expect(programs(q), q).toEqual(['it-dx']);
    }
    for (const q of ['パソコンは買える？', 'レジは対象？', 'この補助金でレジは買える？']) expect(first(q, 'find/it-dx'), q).toMatch(told);
    // 制度の名前がなければ、そのもののことを書いた制度をならべる（「名前や説明に「パソコン」とある制度はない」と言わない）
    for (const q of ['補助金でパソコンは買える？', 'パソコンは補助金で買える？']) expect(ask(q).text, q).toMatch(/説明に「パソコン」のことが書かれている(?:のは|制度（)/);
    expect(first('省エネ補助金でエアコンは買える？')).not.toMatch(/のことは、次のように書かれています/);
  });

  it('「私は」「うちは」と言っていても、制度の名前を言っていれば、その制度の答え。言っていなければ、マイページの設定で合う制度', () => {
    const id = (name: string): string => model.programs.find(p => p.name.includes(name))!.id;
    for (const [q, name] of [['私は児童手当もらえる？', '児童手当'], ['うちは高額療養費制度使える？', '高額療養費制度'], ['私でも生活保護もらえる？', '生活保護'], ['うちの会社は業務改善助成金の対象？', '業務改善助成金']] as const) {
      for (const preset of [undefined, 'person', 'biz'] as const) expect(acts(ask(q, open('home', preset))).map(a => a.run), q).toContainEqual({ kind: 'program', id: id(name) });
    }
    const any = ask('私に合う制度は？');
    for (const q of ['うちが使える補助金は？', '私がもらえる給付金は？']) expect(ask(q), q).toEqual(any);
  });

  it('収入・働いた期間・立場で、自分にあてはまるかを聞かれたら、公式ページに書かれている条件も', () => {
    for (const [q, id] of [
      ['3か月しか働いていないけど失業保険は出る？', 'kihon'],
      ['失業保険はパートでももらえる？', 'kihon'],
      ['児童手当の所得制限は？', 'jidou'],
      ['生活保護は貯金があってももらえる？', 'seiho'],
      ['児童扶養手当は年収いくらまで？', 'jifu']
    ] as const) for (const c of prog(id).criteria ?? []) expect(ask(q).text, q).toContain(c);
    expect(ask('児童手当はいくら？').text).not.toContain('公式ページに書かれている条件');
  });

  it('自分の年金・税金・借金のことは、制度の一覧に無いことと、手続きをする所。国のお金のことは、いつもの答え', () => {
    const say = (q: string): string | null => absentIn(q)?.say ?? null;
    for (const q of ['年金はいつまで払う？', '年金を払っていない期間がある', '年金のはがきが届いた', '年金が振り込まれない', '学生の年金の免除は？', '夫が亡くなった。年金は？']) expect(say(q), q).toMatch(/年金|税金/);
    for (const q of ['税金の払い方は？', '給料から引かれる税金は？', '税金を滞納している', '税金の控除は？', '宝くじの税金は？', '副業の税金は？', '補助金に税金はかかる？']) expect(say(q), q).toMatch(/税金/);
    for (const q of ['借金で首がまわらない', '借金がある', '夫の借金', '借金の取り立てがこわい', 'サラ金に追われている']) expect(say(q), q).toBe('借金やローンを返せないときの制度');
    expect(say('会社の借金が返せない')).not.toBe(null);
    const STATE = [
      '年金は？', '年金の予算は？', '国は年金をいくら払っている？', '年金の財源は？', '年金の納付率は？', '年金の改正で減らされる？',
      '税金は何に使われている？', '私の税金は何に使われているの？', '税金の内訳は？', 'ガソリンの税金はいくらかかる？', '税金を減らす法律は？', '補助金は税金？',
      '国の借金は？', '国の借金は返せるの？', '借金はいくら？', '借金は増えている？', '借金の返済にいくら使っている？'
    ];
    for (const q of STATE) expect(say(q), q).toBe(null);
  });

  it('開いている制度のことを、名前を言わずに聞かれたら、その制度の答え。開いていなければ、制度の一覧', () => {
    const { name } = prog('jidou');
    const QS = ['いつもらえる？', 'お金はいつ入る？', '毎月もらえる？', 'もらえる金額は？', 'いつからもらえる？', 'この手当はいくら？', 'この制度はいくらもらえる？', 'この手当の条件は？', 'この制度はいつもらえる？', 'この手当について教えて', 'この制度って何？'];
    for (const hash of ['find/jidou', 'apply/jidou']) for (const q of QS) {
      expect(first(q, hash).startsWith(`${name}は、`), `${hash} ${q}：${first(q, hash)}`).toBe(true);
      expect(programs(q, hash), `${hash} ${q}`).toEqual(['jidou']);
    }
    for (const q of QS) expect(programs(q), q).toEqual([]);
    for (const q of ['もらえる補助金は？', 'もらえるお金は？', '使える制度は？', 'いつもらえる給付金がある？']) expect(ask(q, open('find/jidou')).text, q).toBe(ask(q).text);
  });

  it('「支援金はいくら？」は、高校の就学支援金のことに決めない。説明に「支援金」とある動きが1件なら、その動き（中身がいくつもあれば、支援金の行）。就学支援金を開いていれば、その制度', () => {
    const news = model.updates.filter(u => /(?<!就学)支援金/.test(u.summary));
    const row = (u: (typeof news)[number]): string => rowKey(u, Math.max(0, u.changes?.findIndex(c => c.name.includes('支援金')) ?? 0));
    const QS = ['支援金はいくら？', '支援金はだれがもらえる？', '支援金の対象は？', '支援金はいつもらえる？'];
    for (const q of QS) {
      expect(programs(q), q).not.toContain('shugaku');
      if (news.length === 1) expect(ask(q).action?.run, q).toEqual({ kind: 'update', id: row(news[0]!) });
      for (const u of news) expect(ask(q, open(`updates/${u.id}`)).action?.run, q).toEqual({ kind: 'update', id: row(u) });
    }
    for (const q of ['支援金はいくら？', '支援金の対象は？']) expect(programs(q, 'find/shugaku'), q).toEqual(['shugaku']);
    for (const q of ['就学支援金はいくら？', '支援金 高校', '高校の支援金はいくら？', '公立高校でも支援金はもらえる？', '私立高校に通う子どもの支援金は？']) expect(programs(q), q).toEqual(['shugaku']);
  });

  it('働き方や収入を言って「支援金」のことを聞かれたら、働く人への支援金。学校・災害の支援金と、さがしている支援金は、ちがう', () => {
    const news = model.updates.filter(u => u.changes?.some(c => c.name.includes('支援金')));
    const row = (u: (typeof news)[number]): string => rowKey(u, u.changes!.findIndex(c => c.name.includes('支援金')));
    const mine = (q: string): boolean => news.some(u => [ask(q).action, ...(ask(q).actions ?? [])].some(a => a?.run.kind === 'update' && a.run.id === row(u)));
    if (news.length === 1) for (const q of ['自営業でも支援金はもらえる？', 'フリーランスでも支援金はもらえる？', 'パートでも支援金はもらえる？', '個人事業主も支援金の対象？', '年収500万円でも支援金はもらえる？', '年金をもらっていても支援金はもらえる？', '専業主婦でも支援金はもらえる？', '子どもがいると支援金は増える？']) expect(mine(q), q).toBe(true);
    for (const q of ['個人事業主が使える支援金は？', '自営業の支援金はある？', '私立高校でも支援金はもらえる？', '年収600万円の家庭でも高校の支援金はもらえる？', '被災したら支援金はもらえる？', '学生でも支援金はもらえる？']) expect(mine(q), q).toBe(false);
  });

  it('開いた法律のことを「この法律は」と聞かれたら、その法律。何も開いていなければ、法律の一覧', () => {
    const law = model.updates.find(u => u.type === 'law' && u.summary)!;
    for (const q of ['この法律はいつから？', 'この法律の内容は？', 'この法律について教えて']) {
      expect(ask(q, open(`updates/${law.id}`)).action?.run, q).toEqual({ kind: 'update', id: law.id });
      expect(ask(q).action?.run.kind, q).toBe('updates');
    }
    for (const q of ['この件について', 'この動きについて教えて', 'この件はいつから？']) expect(ask(q, open(`updates/${law.id}`)).action?.run, q).toEqual({ kind: 'update', id: law.id });
  });

  it('制度の名前だけが当たる「…の法律は？」では、その制度のこととして答えず、「さがす」のボタン。ことばのまちがい（失業保健）は、制度として読む', () => {
    const law = ask('奨学金の返済を減らす法律は？');
    for (const p of model.programs) expect(law.text, p.name).not.toContain(p.name);
    expect([law.action, ...(law.actions ?? [])].filter(Boolean).map(a => a!.run)).toContainEqual({ kind: 'search', query: '奨学金' });
    const typo = ask('失業保健は何日分もらえるの？');
    expect(typo.text).toMatch(/^「失業保険」にあたる国の制度は、雇用保険の基本手当（失業給付）です。/);
  });

  it('任意団体のことを聞かれたら、一覧の中で、法人格のない団体が対象外の制度を言う', () => {
    for (const q of ['任意団体が使える助成金は？', '法人格のない団体の補助金は？']) expect(ask(q).text, q).toMatch(/\nこのうち、.+は、法人格のない任意団体は対象外です。/);
    for (const q of ['NPOの補助金は？', '団体の助成金は？']) expect(ask(q).text, q).not.toContain('任意団体');
  });
});
