import { describe, expect, it } from 'vitest';
import { filterJGrants } from '../lib/jgrants.ts';
import { acts, ask, data, model, open, prog, today } from '../test/realData.ts';
import { ABSENT, absentIn, NEEDS, needsIn, whichAsk } from './needs.ts';

/** 困りごと・したいことの見分け（chat/needs.ts）と、その答え（chat/local.ts の ansNeed）。答えは実際のデータ（yukue/data）で確かめ、名前・件数はデータから読む */
const ids = (q: string): string[] => needsIn(q).map(n => n.id);

describe('どんなときのことか', () => {
  it('困りごと・したいことの言い方から、どんなときのことかを読む（2つ以上なら、どれも）', () => {
    const SAID: Record<string, readonly string[]> = {
      quit: ['会社をやめたらもらえるお金は？', '仕事を辞めた。使える制度は？', '失業したらどうすればいい？', 'リストラされた', '会社が倒産した。もらえるお金はある？', 'クビになった', '雇い止めにあった', 'バイトを辞めた', '失業'],
      job: ['転職したい', '仕事をさがしている。支援は？', '正社員になりたい', '就職したい'],
      sick: ['病気で仕事を休んだら？', 'けがで働けない', 'うつ病で会社を休んでいる。お金は出る？'],
      ward: ['入院したらお金が出る？', '手術でお金がかかる。補助はある？', '入院は？'],
      med: ['医療費が高い', '医療費が払えない', '医療費の負担を軽くする制度は？', 'がんの治療費は？'],
      birth: ['妊娠した', '出産したらもらえるお金は？', '子どもが生まれたらどんな手当がある？', '産休中のお金は？'],
      leave: ['育休中のお金は？', '育休をとりたい'],
      child: ['子育て中にもらえるお金は？', '子どもの手当は？', '育児の給付金は？'],
      single: ['ひとり親がもらえる手当は？', '母子家庭の支援は？', 'シングルマザーが使える制度は？', '離婚したらもらえるお金は？'],
      high: ['高校の授業料は無料？', '子どもが高校に入る。もらえるお金は？'],
      edu: ['子どもの教育にお金がかかる', '教育費が払えない'],
      college: ['学費が払えない', '大学の学費を助けてくれる制度は？', '返さなくていい奨学金は？'],
      rent: ['家賃が払えない', '家賃の補助はある？', '家賃補助', '住む家がない'],
      poor: ['生活に困っている', 'お金がない', '生活が苦しい', '収入が減った', '食べるものがない'],
      old: ['年金が少ない', '高齢者がもらえる給付金は？'],
      study: ['資格を取りたい', '学び直しの支援は？', 'リスキリングの補助金は？', '職業訓練を受けたい'],
      found: ['創業の補助金は？', '起業したい。使える制度は？', 'お店を始めたい', 'カフェを開きたい。補助金はある？', '独立したい', '女性の起業支援は？'],
      sell: ['販路を広げたい', '広告に使える補助金は？', '展示会に出たい'],
      regular: ['パートを正社員にしたい', '正社員にすると助成金が出る？'],
      wage: ['時給を上げたい。助成金は？', '賃上げの補助金は？', '最低賃金を上げるときの助成は？'],
      'staff-rest': ['売上が減った', '売上が減って従業員を休ませたい'],
      'staff-train': ['従業員の研修に使える助成金は？'],
      train: ['社員教育の補助'],
      'staff-leave': ['従業員が育休をとる。助成金は？', '男性社員が育休をとったらもらえる助成金は？'],
      soft: ['会計ソフトを入れたい。補助金は？', 'IT化の補助金は？', 'AIを導入したい。補助金はある？', 'ＩＴ化の補助金は？'],
      newprod: ['新商品を作りたい。補助金は？'],
      npo: ['子ども食堂をやりたい。助成はある？', 'NPOを始めたい'],
      'old,poor': ['年金だけでは暮らせない'],
      'found,newprod': ['新しい事業を始めたい。補助金は？'],
      'quit,rent': ['仕事を辞めて、家賃が払えない']
    };
    for (const [need, qs] of Object.entries(SAID)) for (const q of qs) expect(ids(q).join(), q).toBe(need);
    // どの行も、どれかの質問で当たる（使われない行を残さない）
    const seen = new Set(Object.keys(SAID).flatMap(k => k.split(',')));
    expect(NEEDS.map(n => n.id).filter(id => !seen.has(id))).toEqual([]);
  });

  it('従業員のことか、本人のことかを見分ける', () => {
    expect(ids('従業員が育休をとる。助成金は？')).toEqual(['staff-leave']);
    expect(ids('育休をとりたい')).toEqual(['leave']);
    expect(ids('パートを辞めた')).toEqual(['quit']);
    expect(ids('社員になりたい。仕事を探している')).toEqual(['job']);
  });

  it('国のお金・動き・法律・数や割合を聞いているとき、制度の名前だけのとき、ほかの話のときは、答えない', () => {
    const OTHER = [
      '失業率は？', '失業者は何人？', '医療費はどれくらい増えた？', '医療費はなぜ増えた？', '医療費の自己負担の見直しは？', '医療費控除は？', '出産費用の無償化は決まった？', '年金の財源は？', '年金は減る？', '年金の改正は？',
      '起業支援の予算は？', '倒産件数は？', '最低賃金はいくら？', '賃上げの動きは？', '賃上げ税制は？', '子ども食堂の数は？', '奨学金の予算は？', '生活保護の予算は？', '研修の予算は？', '人材育成の予算は？', '開業率は？', '高校の予算は？', '正社員の数は？',
      '子どもの医療費の助成は？', '独立行政法人の予算は？', '大学に使うお金は？', 'お金の流れを見たい', '国のお金はどこに使われている？', '高齢者の人数は？', '工場を建てたい。補助金は？', '仕事が忙しい', '仕事を休みたい', '学校を休みたい', '入学式はいつ？', '物価が高くて困っている'
    ];
    for (const q of OTHER) expect(ids(q), q).toEqual([]);
  });

  it('載せていないことか。さがすことばは、質問で打ったままの名前。予算・動き・会社や施設のことなら、ちがう', () => {
    const SAID: Record<string, readonly [string, string]> = {
      '介護の支援は？': ['介護をするときや受けるときに、個人が使う制度', '介護'],
      '親の介護でお金がかかる': ['介護をするときや受けるときに、個人が使う制度', '介護'],
      '障害者がもらえる手当は？': ['特別児童扶養手当など、障害のある人や子どものための制度', '障害者'],
      '障害年金はもらえる？': ['特別児童扶養手当など、障害のある人や子どものための制度', '障害年金'],
      '特別児童扶養手当は？': ['特別児童扶養手当など、障害のある人や子どものための制度', '特別児童扶養手当'],
      '不妊治療の補助は？': ['不妊治療のための制度', '不妊治療'],
      '子どもの医療費の助成は？': ['子どもの医療費の助成', '医療費'],
      '保育園のお金の補助は？': ['保育や学童のための制度', '保育園'],
      '引越しの補助は？': ['引っ越しの費用のための制度', '引越し'],
      '結婚したらもらえるお金は？': ['結婚したときの制度', '結婚'],
      '奨学金を返せない': ['奨学金を返すときの制度', '奨学金'],
      '国民年金が払えない': ['税金や保険料が払えないときの制度', '国民年金'],
      '住民税が払えない': ['税金や保険料が払えないときの制度', '住民税'],
      'お金を借りたい': ['個人が、生活のためのお金を借りる制度', ''],
      '住宅ローンが払えない': ['借金やローンを返せないときの制度', '住宅ローン'],
      '葬式のお金の補助は？': ['葬儀の費用のための制度', '葬式'],
      '台風で困っている': ['災害にあったときの制度', '台風']
    };
    for (const [q, [say, word]] of Object.entries(SAID)) expect([absentIn(q)?.say, absentIn(q)?.word], q).toEqual([say, word]);
    const seen = new Set(Object.values(SAID).map(([say]) => say));
    expect(ABSENT.map(a => a.say).filter(s => !seen.has(s))).toEqual([]);
    for (const q of ['介護保険の改正は？', '介護の予算は？', '災害対策の予算は？', '介護施設の補助金は？', '従業員の介護の支援は？', '結婚は？', '保育士の給料は？', '国の借金を返せないとどうなる？', '国の借金は？']) expect(absentIn(q)?.say ?? null, q).toBe(null);
  });

  it('どんなときのことかを言わずに、使えるお金や助けを聞いているか', () => {
    for (const q of ['もらえるお金は？', 'もらえる給付金はある？', '使える制度を教えて', 'お金がほしい', '困っている', '困った', '助けて', '何かもらえるお金はありますか？']) expect(whichAsk(q), q).toBe(true);
    // 「今すぐ使える制度は？」は、いま受け付けている制度のこと。「お金がない」は、生活に困ったときのこと
    for (const q of ['今すぐ使える制度は？', 'お金の流れは？', 'お金がない', '助けてくれる制度は？', '子どもの支援は？', '困っている人は何人？']) expect(whichAsk(q), q).toBe(false);
  });
});

describe('困りごとの答え（実際のデータ）', () => {
  const Q: Record<string, string> = {
    'staff-leave': '従業員が育休をとる。助成金は？', 'staff-rest': '売上が減って従業員を休ませたい', 'staff-train': '従業員の研修に使える助成金は？', train: '社員教育の補助', regular: 'パートを正社員にしたい', wage: '時給を上げたい。助成金は？', found: 'お店を始めたい', sell: '販路を広げたい',
    soft: '会計ソフトを入れたい。補助金は？', newprod: '新商品を作りたい。補助金は？', npo: '子ども食堂をやりたい。助成はある？', quit: '仕事を辞めた', job: '転職したい', sick: 'けがで働けない', ward: '入院したらお金が出る？', med: '医療費が高い', birth: '妊娠した', leave: '育休をとりたい', single: '離婚したらもらえるお金は？',
    child: '子どもを育てている。子育ての手当は？', high: '高校の授業料は無料？', edu: '教育費が払えない', college: '学費が払えない', rent: '家賃が払えない', old: '年金が少ない', poor: '生活が苦しい', study: '資格を取りたい'
  };

  it('表の制度は、どれもデータにある。同じ制度を、1つの行に2回書かない', () => {
    const known = new Set(model.programs.map(p => p.id));
    expect(NEEDS.flatMap(n => n.ids).filter(id => !known.has(id))).toEqual([]);
    for (const n of NEEDS) expect(new Set(n.ids).size, n.id).toBe(n.ids.length);
    expect(Object.keys(Q).sort()).toEqual(NEEDS.map(n => n.id).sort());
  });

  it('どんなときのことかを言ってから、表の制度をすべて、名前と使える人といっしょに並べ、1つずつ開くボタンを出す。設定があっても、ほかの画面を開いていても同じ', () => {
    const jg = filterJGrants(data.jgrants.items, { query: '', area: '' }, today).length;
    for (const n of NEEDS) {
      const q = Q[n.id]!;
      expect(ids(q), q).toEqual([n.id]);
      const a = ask(q);
      const head = a.text.split('\n')[0]!;
      const only = n.ids.length === 1 ? prog(n.ids[0]!).name : `次の${n.ids.length}件`;
      expect(head, q).toBe(`${n.when}の制度で、このサイトの一覧に載せているのは、${only}です。`);
      for (const id of n.ids) expect(a.text, `${q}：${id}`).toContain(prog(id).name);
      expect(acts(a).flatMap(x => (x.run.kind === 'program' ? [x.run.id] : [])).sort(), q).toEqual([...n.ids].sort());
      // 個人の制度は、市区町村のことを、事業者の制度は、受付中の補助金（Jグランツ）の数を添える
      if (n.biz) expect(a.text, q).toContain(`${jg}件`);
      else expect(a.text, q).toContain('市区町村の制度は、ほとんど載せていません');
      for (const store of [open('home', 'person'), open('home', 'biz'), open('find'), open('flow/social'), open('updates')]) expect(ask(q, store).text, q).toBe(a.text);
    }
  });

  it('2つ以上のときは、1つずつの制度を、重ねずに並べる', () => {
    const a = ask('仕事を辞めて、家賃が払えない');
    expect(a.text.split('\n')[0]).toMatch(/^仕事を辞めたときや、家賃に困ったときの制度で、このサイトの一覧に載せているのは、次の\d+件です。$/);
    const want = [...new Set(NEEDS.filter(n => n.id === 'quit' || n.id === 'rent').flatMap(n => n.ids))];
    expect(acts(a).flatMap(x => (x.run.kind === 'program' ? [x.run.id] : [])).sort()).toEqual([...want].sort());
    expect(a.text.split('\n').filter(l => l.startsWith('・'))).toHaveLength(want.length);
  });

  it('市区町村の名前を言っていれば、そのことを先に言う', () => {
    expect(ask('横浜市で家賃が払えない').text.split('\n')[0]).toBe('横浜市の制度は、ほとんど載せていません。お住まいの市区町村のページで確かめてください。');
  });

  it('載せていないことは、載せていないと言う。ほかの制度を、それだと言わない', () => {
    for (const [q, say] of [['介護の支援は？', '介護をするときや受けるときに、個人が使う制度'], ['特別児童扶養手当は？', '特別児童扶養手当など、障害のある人や子どものための制度'], ['奨学金を返せない', '奨学金を返すときの制度'], ['子どもの医療費の助成は？', '子どもの医療費の助成']] as const) {
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toBe(`${say}は、このサイトの制度の一覧にはありません。`);
      expect(acts(a).every(x => x.run.kind === 'search'), q).toBe(true);
      expect(a.sources ?? [], q).toEqual([]);
    }
    // 個人が使う制度の「こんなとき」に、載せていないことのことばは無い（入ったら、その制度で答える。そのときは ABSENT の行を外す）
    const personal = model.programs.filter(p => p.aud.some(x => x === 'person' || x === 'family'));
    for (const a of ABSENT) expect(personal.filter(p => a.re.test(p.scene ?? '')).map(p => p.id), a.say).toEqual([]);
  });

  it('どんなときのことかを言っていなければ、入れ方の例を言う。設定があって「使える制度は？」なら、合う制度', () => {
    for (const q of ['もらえるお金は？', '困っている', '助けて']) expect(ask(q).text, q).toMatch(/^どんなときのことかを入れると、そのときに使える制度を答えます。/);
    // 例のことばは、どれも、答えになる
    for (const said of [...ask('困っている').text.split('\n')[0]!.matchAll(/「([^」]+)」/g)].map(m => m[1]!)) expect(needsIn(said), said).toHaveLength(1);
    expect(ask('もらえるお金は？', open('home', 'person')).text).not.toMatch(/^どんなときのことか/);
  });

  it('制度の名前・買いたいもの・予算のことを聞いていれば、いつもの答え', () => {
    expect(ask('出産育児一時金はいくら？').text).toContain(prog('shussan').name);
    expect(ask('出産育児一時金はいくら？').text).not.toMatch(/このサイトの一覧に載せているのは/);
    for (const q of ['子育て支援の予算は？', '少子化対策費は？', '中小企業支援の予算は？']) expect(ask(q).action?.run.kind, q).toBe('flow');
    expect(ask('お店でレジを買いたい。補助金はある？').text).not.toMatch(/^事業を始めるときの制度/);
  });
});
