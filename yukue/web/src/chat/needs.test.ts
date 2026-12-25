import { describe, expect, it } from 'vitest';
import { isOver } from '../lib/find.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { acts, ask, data, model, open, prog, today } from '../test/realData.ts';
import { ABSENT, absentIn, NEEDS, needsIn, whichAsk } from './needs.ts';

/** 困りごと・したいことの見分け（chat/needs.ts）と、その答え（chat/local.ts の ansNeed）。答えは実際のデータ（yukue/data）で確かめ、名前・件数はデータから読む */
const ids = (q: string): string[] => needsIn(q).map(n => n.id);

/** 困りごと・したいことといっしょに、どこへ行くか・何をするか・手続きを聞く質問 */
const WAY: Record<string, readonly string[]> = {
  quit: ['退職したらどこに行けばいい？', '会社をやめたら何をすればいい？', '仕事を辞めたらまず何をする？', '失業したらどこに相談すればいい？', '会社を辞めたら必要な手続きは？'],
  birth: ['子どもが生まれたらどこに届ける？', '子どもが生まれたら何をすればいい？', '出産したら何の手続きがある？', '妊娠したらどこに相談する？'],
  sick: ['病気で働けないときはどこに相談する？'],
  ward: ['入院の手続きは？'],
  rent: ['家賃が払えないときはどこに相談する？'],
  poor: ['生活に困っています。どこに相談すればいい？'],
  single: ['ひとり親の支援はどこに相談する？', '離婚の手続きは？'],
  found: ['お店を始めるにはどこに相談する？', '創業の相談はどこ？']
};

/** 載せていないことを聞く質問と、答えのことば（say）・さがすことば（なければ ''） */
const LACK: Record<string, readonly [string, string]> = {
  // 事業者・団体
  '人を雇いたい。補助金はある？': ['人を新しく雇うときの制度', ''],
  '障害者を雇いたい': ['人を新しく雇うときの制度', '障害者'],
  '採用の補助金は？': ['人を新しく雇うときの制度', '採用'],
  '雇用の助成金は？': ['人を新しく雇うときの制度', '雇用'],
  '運転資金が足りない': ['資金繰りのためのお金や、事業のためのお金を借りる制度', ''],
  '資金繰りに困っている': ['資金繰りのためのお金や、事業のためのお金を借りる制度', '資金繰り'],
  '融資を受けたい': ['資金繰りのためのお金や、事業のためのお金を借りる制度', '融資'],
  'コロナ融資が返せない': ['会社や店の経営が苦しいときに、お金を受け取ったり、返すのを待ってもらったりする制度', '融資'],
  '店の経営が苦しい': ['会社や店の経営が苦しいときに、お金を受け取ったり、返すのを待ってもらったりする制度', ''],
  // 税金と年金の手続き
  'ふるさと納税の制度は？': ['ふるさと納税や確定申告、控除など、税金の手続き', 'ふるさと納税'],
  '医療費控除は？': ['ふるさと納税や確定申告、控除など、税金の手続き', '医療費控除'],
  'e-Taxの申請は？': ['ふるさと納税や確定申告、控除など、税金の手続き', ''],
  '給付付き税額控除はどうなった？': ['給付付き税額控除', '給付付き税額控除'],
  '年金はいつからもらえる？': ['年金を受け取る年齢や金額、手続き', '年金'],
  '年金はいつ振り込まれる？': ['年金を受け取る年齢や金額、手続き', '年金'],
  '遺族年金は？': ['年金を受け取る年齢や金額、手続き', '年金'],
  '年金事務所はどこ？': ['年金を受け取る年齢や金額、手続き', '年金'],
  // 個人
  '介護の支援は？': ['介護をするときや受けるときに、個人が使う制度', '介護'],
  '介護はどこに相談すればいい？': ['介護をするときや受けるときに、個人が使う制度', '介護'],
  '親の介護でお金がかかる': ['介護をするときや受けるときに、個人が使う制度', '介護'],
  '障害者がもらえる手当は？': ['特別児童扶養手当など、障害のある人や子どものための制度', '障害者'],
  '障害年金はもらえる？': ['特別児童扶養手当など、障害のある人や子どものための制度', '障害年金'],
  '障害基礎年金はいくらもらえる？': ['特別児童扶養手当など、障害のある人や子どものための制度', '障害基礎年金'],
  '特別児童扶養手当は？': ['特別児童扶養手当など、障害のある人や子どものための制度', '特別児童扶養手当'],
  'うつ病の人の支援は？': ['精神の病気や難病のある人のための制度', 'うつ病'],
  '難病の手当は？': ['精神の病気や難病のある人のための制度', '難病'],
  '引きこもりの支援は？': ['ひきこもりの人や家族のための制度', '引きこもり'],
  '不妊治療の補助は？': ['不妊治療のための制度', '不妊治療'],
  'おむつ代の補助は？': ['おむつやミルクなど、赤ちゃんのものを買うときの制度', 'おむつ'],
  '子どもの医療費の助成は？': ['子どもの医療費の助成', '医療費'],
  '予防接種の補助は？': ['健診や予防接種、めがねや補聴器などの費用のための制度', '予防接種'],
  'めがねの補助は？': ['健診や予防接種、めがねや補聴器などの費用のための制度', ''],
  '給食費の補助は？': ['給食費を払うときの制度', '給食費'],
  '保育園のお金の補助は？': ['保育や学童、ベビーシッターのための制度', '保育園'],
  '保育の補助金は？': ['保育や学童、ベビーシッターのための制度', '保育'],
  '学童の補助は？': ['保育や学童、ベビーシッターのための制度', '学童'],
  '塾代の補助は？': ['塾や習い事、フリースクールの費用のための制度', ''],
  '外国人がもらえる給付金は？': ['外国籍の人だけを対象にした制度', '外国人'],
  '引越しの補助は？': ['引っ越しの費用のための制度', '引越し'],
  '引っ越したい': ['引っ越しの費用のための制度', '引っ越し'],
  '移住したい': ['地方に移り住むときの制度', '移住'],
  '農業を始めたい': ['農業や漁業を始めるときの制度', '農業'],
  '結婚したらもらえるお金は？': ['結婚したときの制度', '結婚'],
  '結婚の手続きは？': ['結婚したときの制度', '結婚'],
  '奨学金を返せない': ['奨学金を返すときの制度', '奨学金'],
  '国民年金が払えない': ['税金や保険料が払えないときの制度', '国民年金'],
  '住民税が払えない': ['税金や保険料が払えないときの制度', '住民税'],
  'お金を借りたい': ['個人が、生活のためのお金を借りる制度', ''],
  '住宅ローンが払えない': ['借金やローンを返せないときの制度', '住宅ローン'],
  '非課税世帯の給付金は？': ['物価高のときに、家庭が受け取る給付金', '非課税世帯'],
  'お米券はもらえる？': ['物価高のときに、家庭が受け取る給付金', 'お米券'],
  '3万円の給付金は？': ['物価高のときに、家庭が受け取る給付金', ''],
  '低所得者の支援は？': ['物価高のときに、家庭が受け取る給付金', '低所得者'],
  '電気代の補助は？': ['電気代やガス代のために、家庭が申請する制度', '電気代'],
  '電気代の補助の予算は？': ['電気代やガス代のために、家庭が申請する制度', '電気代'],
  '家を買いたい': ['家を買うとき、建てるとき、直すときに、個人が使う制度', ''],
  '耐震の補助金は？': ['家を買うとき、建てるとき、直すときに、個人が使う制度', '耐震'],
  '家に太陽光パネルをつけたい': ['省エネの家電や、家につける太陽光パネルなどを買うときに、個人が使う制度', '太陽光'],
  '車を買いたい': ['車を買うときや、免許をとるときに、個人が使う制度', ''],
  '空き家の補助金は？': ['空き家を直すときや、こわすときの制度', '空き家'],
  '葬式のお金の補助は？': ['葬儀の費用のための制度', '葬式'],
  '父が亡くなった': ['遺族年金など、家族が亡くなったときの制度', ''],
  'ペットの補助は？': ['犬や猫などのペットのための制度', 'ペット'],
  // 人の病気・入院・手術のときの制度では答えない
  'ペットの治療費の補助は？': ['犬や猫などのペットのための制度', 'ペット'],
  '犬の治療費が高くて困る': ['犬や猫などのペットのための制度', ''],
  '猫の避妊手術の補助金は？': ['犬や猫などのペットのための制度', ''],
  '猫が入院した': ['犬や猫などのペットのための制度', ''],
  '台風で困っている': ['災害にあったときの制度', '台風'],
  '火事になった': ['災害にあったときの制度', '火事']
};

describe('どんなときのことか', () => {
  it('困りごと・したいことの言い方から、どんなときのことかを読む（2つ以上なら、どれも）', () => {
    const SAID: Record<string, readonly string[]> = {
      quit: ['会社をやめたらもらえるお金は？', '仕事を辞めた。使える制度は？', '失業したらどうすればいい？', 'リストラされた', '会社が倒産した。もらえるお金はある？', 'クビになった', '雇い止めにあった', 'バイトを辞めた', '失業'],
      job: ['転職したい', '仕事をさがしている。支援は？', '正社員になりたい', '就職したい', '雇ってもらえない', '採用されない'],
      sick: ['病気で仕事を休んだら？', 'けがで働けない', 'うつ病で会社を休んでいる。お金は出る？'],
      ill: ['病気になった', 'けがをした', 'がんになった', 'がんと診断された', '足を骨折した。もらえるお金は？'],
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
      export: ['輸出したい。補助金は？', '海外に進出したい', '海外展開に使える補助金は？'],
      npo: ['子ども食堂をやりたい。助成はある？', 'NPOを始めたい'],
      'old,poor': ['年金だけでは暮らせない'],
      'found,newprod': ['新しい事業を始めたい。補助金は？'],
      'sell,export': ['海外の展示会に出たい'],
      'quit,rent': ['仕事を辞めて、家賃が払えない']
    };
    for (const [need, qs] of Object.entries(SAID)) for (const q of qs) expect(ids(q).join(), q).toBe(need);
    // どの行も、どれかの質問で当たる（使われない行を残さない）
    const seen = new Set(Object.keys(SAID).flatMap(k => k.split(',')));
    expect(NEEDS.map(n => n.id).filter(id => !seen.has(id))).toEqual([]);
  });

  it('どこへ行くか・何をするか・手続きを聞かれても、どんなときのことかを読む（個人のことと、事業を始めることだけ）', () => {
    for (const [need, qs] of Object.entries(WAY)) for (const q of qs) expect(ids(q).join(), q).toBe(need);
    for (const q of ['賃上げの手続きは？', '販路の相談はどこ？', '従業員の研修の申請は？', '介護の相談窓口は？', '大学の手続きの予算は？']) expect(ids(q), q).toEqual([]);
  });

  it('従業員のことか、本人のことかを見分ける', () => {
    expect(ids('従業員が育休をとる。助成金は？')).toEqual(['staff-leave']);
    expect(ids('育休をとりたい')).toEqual(['leave']);
    expect(ids('パートを辞めた')).toEqual(['quit']);
    expect(ids('社員になりたい。仕事を探している')).toEqual(['job']);
    // 「高齢者を雇いたい」「シングルマザーを雇うと助成金は出る？」は、雇う側のこと（その人が使う制度を並べない）
    for (const q of ['高齢者を雇いたい', 'シングルマザーを雇うと助成金は出る？', '仕事を辞めた人を雇いたい']) expect(ids(q), q).toEqual([]);
  });

  it('国のお金・動き・法律・数や割合を聞いているとき、制度の名前だけのとき、ほかの話のときは、答えない', () => {
    const OTHER = [
      '失業率は？', '失業者は何人？', '医療費はどれくらい増えた？', '医療費はなぜ増えた？', '医療費の自己負担の見直しは？', '医療費控除は？', '出産費用の無償化は決まった？', '年金の財源は？', '年金は減る？', '年金の改正は？',
      '起業支援の予算は？', '倒産件数は？', '最低賃金はいくら？', '賃上げの動きは？', '賃上げ税制は？', '子ども食堂の数は？', '奨学金の予算は？', '生活保護の予算は？', '研修の予算は？', '人材育成の予算は？', '開業率は？', '高校の予算は？', '正社員の数は？',
      '子どもの医療費の助成は？', '独立行政法人の予算は？', '大学に使うお金は？', 'お金の流れを見たい', '国のお金はどこに使われている？', '高齢者の人数は？', '工場を建てたい。補助金は？', '仕事が忙しい', '仕事を休みたい', '学校を休みたい', '入学式はいつ？', '物価が高くて困っている',
      '病気になる人の割合は？', '輸出額は？', '海外の動きは？', '輸出の動きは？'
    ];
    for (const q of OTHER) expect(ids(q), q).toEqual([]);
  });

  it('載せていないことか。さがすことばは、質問で打ったままの名前。予算・動き・会社や施設のことなら、ちがう', () => {
    for (const [q, [say, word]] of Object.entries(LACK)) expect([absentIn(q)?.say, absentIn(q)?.word], q).toEqual([say, word]);
    const seen = new Set(Object.values(LACK).map(([say]) => say));
    expect(ABSENT.map(a => a.say).filter(s => !seen.has(s))).toEqual([]);
    for (const q of ['介護保険の改正は？', '介護の予算は？', '災害対策の予算は？', '介護施設の補助金は？', '従業員の介護の支援は？', '結婚は？', '保育士の給料は？', '国の借金を返せないとどうなる？', '国の借金は？',
      '医療費控除の改正は？', '年金はいつ改正された？', '年金の財源は？', '保育の予算は？', '外国人労働者の数は？', '月3万円の給付金は？', '災害対策の動きは？', '国が雇っている人は何人？', '雇ってもらえない', '会社が人を雇わない', '車の補助金は？', '家計は？', '移住する人の数は？'])
      expect(absentIn(q)?.say ?? null, q).toBe(null);
  });

  it('どんなときのことかを言わずに、使えるお金や助けを聞いているか', () => {
    for (const q of ['もらえるお金は？', 'もらえる給付金はある？', '使える制度を教えて', 'お金がほしい', '困っている', '困った', '助けて', '何かもらえるお金はありますか？']) expect(whichAsk(q), q).toBe(true);
    // 「今すぐ使える制度は？」は、いま受け付けている制度のこと。「お金がない」は、生活に困ったときのこと
    for (const q of ['今すぐ使える制度は？', 'お金の流れは？', 'お金がない', '助けてくれる制度は？', '子どもの支援は？', '困っている人は何人？']) expect(whichAsk(q), q).toBe(false);
  });
});

describe('困りごとの答え（実際のデータ）', () => {
  const Q: Record<string, string> = {
    'staff-leave': '従業員が育休をとる。助成金は？', 'staff-rest': '売上が減って従業員を休ませたい', 'staff-train': '従業員の研修に使える助成金は？', train: '社員教育の補助', export: '輸出したい。補助金は？', regular: 'パートを正社員にしたい', wage: '時給を上げたい。助成金は？', found: 'お店を始めたい', sell: '販路を広げたい',
    soft: '会計ソフトを入れたい。補助金は？', newprod: '新商品を作りたい。補助金は？', npo: '子ども食堂をやりたい。助成はある？', quit: '仕事を辞めた', job: '転職したい', sick: 'けがで働けない', ill: '病気になった', ward: '入院したらお金が出る？', med: '医療費が高い', birth: '妊娠した', leave: '育休をとりたい', single: '離婚したらもらえるお金は？',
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
      // 個人の制度は、市区町村のことを、事業者の制度は、受付中の補助金（Jグランツ）の数を添える。名前に同じことを言うことばがあれば、その数と、そのことばで絞った一覧
      const some = (n.words ?? []).map(w => ({ w, n: filterJGrants(data.jgrants.items, { query: w, area: '' }, today).length })).find(x => x.n);
      if (some) {
        expect(a.text, q).toContain(`名前に「${some.w}」とあるのは${some.n}件です。`);
        expect(acts(a).map(x => x.run), q).toContainEqual({ kind: 'programs', aud: 'jgrants', query: some.w });
      } else if (n.biz) expect(a.text, q).toContain(`${jg}件`);
      else expect(a.text, q).toContain('市区町村の制度は、ほとんど載せていません');
      for (const store of [open('home', 'person'), open('home', 'biz'), open('find'), open('flow/social'), open('updates')]) expect(ask(q, store).text, q).toBe(a.text);
    }
  });

  it('どこへ行くか・何をするかを聞かれたら、制度ごとの提出先と、一覧に載せていない手続きのことも言う。聞いていなければ、言わない', () => {
    for (const [need, qs] of Object.entries(WAY)) {
      const n = NEEDS.find(x => x.id === need)!;
      const open = n.ids.map(prog).filter(p => p.apply && !isOver(p, today));
      expect(open.length, need).toBeGreaterThan(0);
      for (const q of qs) {
        const t = ask(q).text;
        for (const p of open) expect(t, `${q}：${p.id}`).toContain(`　提出先：${p.apply!.where}\n`);
        expect(t.split('提出先：').length - 1, q).toBe(open.length);
        if (n.also) expect(t, q).toContain(`\n${n.also}\n`);
      }
      const plain = ask(Q[need]!).text;
      expect(plain, need).not.toContain('提出先：');
      if (n.also) expect(plain, need).not.toContain(n.also);
    }
    // ここに書いた手続きは、ほんとうに一覧に無い
    for (const w of ['出生届', '開業届', '登記']) expect(model.programs.filter(p => p.name.includes(w)), w).toEqual([]);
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

  it('載せていないことは、載せていないと言う。ほかの制度を、それだと言わない（近い制度は、近い制度だと言って並べる）', () => {
    for (const [q, [say, word]] of Object.entries(LACK)) {
      const row = absentIn(q)!;
      const a = ask(q);
      const lines = a.text.split('\n');
      expect(lines[0], q).toBe(`${say}は、このサイトの制度の一覧にはありません。`);
      const near = (row.near ?? []).map(prog);
      const at = lines.indexOf('近い制度では、次のものを載せています。');
      expect(at < 0 ? [] : lines.slice(at + 1, at + 1 + near.length), q).toEqual(near.map(p => `・${p.name}（${p.scene}）`));
      // ボタン：書いてある動き・制度を開く・受付中の補助金（同じことばのもの）・ことばでさがす。画面は、ひとりでに動かさない
      expect(a.action, q).toBeUndefined();
      const opens = [...(row.open ?? []), ...(row.near ?? [])];
      const grants = a.text.match(/受付中の補助金（Jグランツ）には、名前に「([^」]+)」とあるものが(\d+)件あります。/);
      expect(acts(a).map(x => x.run).filter(r => r.kind !== 'search'), q).toEqual([
        ...(row.update ? [{ kind: 'update', id: row.update }] : []),
        ...opens.map(id => ({ kind: 'program', id })),
        ...(grants ? [{ kind: 'programs', aud: 'jgrants', query: grants[1] }] : [])
      ]);
      if (grants) expect(filterJGrants(data.jgrants.items, { query: grants[1]!, area: '' }, today), q).toHaveLength(Number(grants[2]));
      for (const r of acts(a).flatMap(x => (x.run.kind === 'search' ? [x.run.query] : []))) expect(r, q).toBe(word);
      // 確かめる先：公式ページのリンクか、市区町村（事業者・団体のことは、どちらも言わない）
      if (row.page) expect(a.sources, q).toContainEqual({ name: row.page.name, url: row.page.url });
      expect(a.text.includes('お住まいの市区町村のページで確かめてください'), q).toBe(!row.page && !row.biz);
    }
    for (const id of ABSENT.flatMap(a => [...(a.near ?? []), ...(a.open ?? [])])) expect(prog(id), id).toBeDefined();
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
    // 予算の書類のことば。「私学助成」は、内訳の「国立大学・私学などへの助成」に入っている
    for (const q of ['地方交付税交付金は？', '地方交付税交付金等はいくら？', '地方交付税交付金の予算は？']) expect(ask(q).action?.run, q).toEqual(ask('地方交付税はいくら？').action?.run);
    for (const q of ['私学助成は？', '私学助成金はいくら？', '私立大学への助成の予算は？']) expect(ask(q).action?.run, q).toMatchObject({ kind: 'flow', id: 'e-support' });
    // よくある書きまちがい
    expect(ask('住宅確保給付金は？').action?.run).toEqual({ kind: 'program', id: 'jukyo' });
    expect(ask('お店でレジを買いたい。補助金はある？').text).not.toMatch(/^事業を始めるときの制度/);
  });
});
