import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { folds, heldPhrases, phrases, tie } from './phrase.ts';

/** 切れ目に「｜」を入れて見せる */
const cut = (text: string, title = false): string => phrases(text, title).join('｜');

describe('文節の切れ目（phrases）', () => {
  it('つなげると、もとの文にもどる。空の文は、空の並び', () => {
    const texts = ['データを読み込んでいます…', '小規模事業者持続化補助金＜一般型 通常枠＞（第20回）', '  前後に空白  ', '12月25日（金）15時まで', 'GビズIDプライム'];
    for (const t of texts) for (const title of [false, true]) expect(phrases(t, title).join('')).toBe(t);
    expect(phrases('')).toEqual([]);
  });

  it('文節で切れる。字を1つずつには切らない', () => {
    expect(cut('いま申請できそうな制度は、3件。')).toBe('いま申請できそうな｜制度は、｜3件。');
    expect(cut('つぎの締切は、1月7日（木）17時。あと15日です。')).toContain('1月7日（木）');
  });

  it('数と単位、日付、年度は、ひとまとまりのまま', () => {
    for (const [text, whole] of [
      ['締切は12月25日（金）です', '12月25日（金）'],
      ['令和8年度の一般会計は122.3兆円です', '令和8年度'],
      ['令和8年度の一般会計は122.3兆円です', '122.3兆円'],
      ['補助の上限は最大9,000万円まで', '9,000万円'],
      ['あと15日で締め切ります', 'あと15日'],
      ['令和8（2026）年8月から始まります', '令和8（2026）年8月'],
      ['転換して6か月後から申請できます', '6か月後'],
      ['訓練経費の45〜75%を助成', '45〜75%'],
      ['月1万〜3万円を支給', '1万〜3万円'],
      ['70歳未満で年収約370万〜約770万円なら、', '約370万〜約770万円']
    ] as const) {
      expect(phrases(text).some(p => p.includes(whole)), `${text} → ${cut(text)}`).toBe(true);
    }
  });

  it('行のはじめに来てはいけない字の前と、行の終わりに来てはいけない字のあとでは、切らない', () => {
    const text = '「ものづくり補助金」（第21回）の公募を、始めました。くわしくは、（株）などのページで。';
    for (const title of [false, true]) {
      const ps = phrases(text, title);
      for (const p of ps.slice(1)) expect(p, cut(text, title)).not.toMatch(/^[、。）」』】ー・っゃゅょァィゥェォッャュョ]/);
      for (const p of ps.slice(0, -1)) expect(p, cut(text, title)).not.toMatch(/[「『（【]$/);
    }
  });

  it('「：」「；」は、とじるかっこのあとでも、前の字と離さない（行が「：」で始まらない）', () => {
    expect(cut('雇用保険の基本手当（失業給付）：賃金日額の約50〜80%')).toBe('雇用保険の｜基本手当｜（失業給付）：｜賃金日額の｜約50〜80%');
    for (const t of ['人材開発支援助成金（人材育成支援コース）：訓練経費の45〜75%', '両立支援等助成金（出生時両立支援コースほか）：1人あたり', '「GX」：意味', '【注】；続き'])
      for (const title of [false, true]) for (const p of phrases(t, title).flatMap(folds)) expect(p, cut(t, title)).not.toMatch(/^[：；]/);
  });

  it('よく出ることばの途中では切らない', () => {
    for (const w of ['小規模事業者', '都道府県', '確定申告書', '納税証明書', '病気やけがで', 'ものづくり']) {
      const text = `あなたの${w}を確かめます`;
      expect(phrases(text).some(p => p.includes(w)), cut(text)).toBe(true);
    }
  });

  it('「障がい」の途中では切らない（支出先と事業の名前、さがすの案内にある）', () => {
    expect(phrases('（「障害」と「障がい」は別のことば）。')).toEqual(['（「障害」と', '「障がい」は', '別の', 'ことば）。']);
    expect(phrases('障がい者スポーツの支援')).toEqual(['障がい者スポーツの', '支援']);
  });

  it('短いかっこ書きは、途中で切らない（前では切ってよい）', () => {
    for (const w of ['（その一）', '（大企業）', '（創業型）']) {
      for (const title of [false, true]) expect(phrases(`長い名前の事業の例${w}`, title).at(-1), cut(`長い名前の事業の例${w}`, title)).toContain(w);
    }
    expect(phrases('この設定でくらべた、27の制度', true)).toEqual(['この', '設定で', 'くらべた、', '27の', '制度']);
  });

  it('12字までのかっこ書きは、前で切り、途中では切らない。長いものは、途中で切れる', () => {
    expect(cut('小規模事業者持続化補助金（一般型 通常枠）第20回', true)).toBe('小規模事業者持続化｜補助金｜（一般型 通常枠）｜第20回');
    expect(cut('両立支援等助成金（出生時両立支援コースほか）', true)).toBe('両立支援等｜助成金｜（出生時両立支援コースほか）');
    expect(cut('人材開発支援助成金（人材育成支援コース）', true)).toMatch(/助成金｜（人材育成支援コース）$/);
    expect(cut('GビズIDプライム（またはメンバー）のアカウント')).toBe('GビズIDプライム｜（またはメンバー）の｜アカウント');
    expect(phrases('中小企業の研修支援助成金（ウクライナ避難民採用企業コース）', true).at(-1)).not.toMatch(/^（ウクライナ/);
  });

  it('同じ題の法案を見分ける議案の番号は、12字より長くても、ひとまとまり', () => {
    for (const no of ['第221回国会・衆議院14号', '第222回国会・参議院9号', '第222回国会・内閣21号']) {
      expect(cut(`政治資金規正法の一部を改正する法律案（${no}）`, true), no).toMatch(new RegExp(`法律案｜（${no}）$`));
    }
    // 列がそれより細いときは、国会の回のあとで
    expect(folds('（第221回国会・衆議院14号）')).toEqual(['（第221回国会・', '衆議院14号）']);
  });

  it('かっこ書きのまとまりが列より長いときに折る所（folds）。ほかのまとまりは、分けない', () => {
    expect(folds('（出生時両立支援コースほか）')).toEqual(['（出生時両立支援', 'コースほか）']);
    expect(folds('（またはメンバー）の').join('')).toBe('（またはメンバー）の');
    expect(folds('（またはメンバー）の').length).toBeGreaterThan(1);
    // とじるかっこのあとが長いとき。途中（「パブリックコメ｜ント）」）で折れないように
    expect(folds('（パブリックコメント）について')).toEqual(['（パブリックコメント）', 'について']);
    for (const p of ['（大企業）', '（正社員化）の', 'ものづくり', '国際海上物品運送法の']) expect(folds(p)).toEqual([p]);
  });

  it('ことばの途中の記号（ブラウザーが自分で折る「・」「：」「%」「～」）：箱に入れて、列より長いときにだけ、そこで折る（folds）', () => {
    expect(folds('（パブリック・コメント）の')).toEqual(['（パブリック・', 'コメント）の']);
    expect(folds('（b-2：人材育成）の')).toEqual(['（b-2：', '人材育成）の']);
    expect(folds('（1980年～1993年）')).toEqual(['（1980年～', '1993年）']);
    // 副題をひらく「～」も、うしろのことばといっしょに次の行へ送る（行の終わりに「～」だけが残らない）
    expect(folds('～インフラマネジメントへの')).toEqual(['～', 'インフラマネジメントへの']);
    // 割合は、数の前で（「3.5%」と「以上」を分けない）
    expect(folds('年平均成長率3.5%以上、')).toEqual(['年平均成長率', '3.5%以上、']);
    // 分けたものがまだ長ければ、もう一度（箱の中の箱）
    expect(folds('（パブリック・コメント）について').flatMap(folds)).toEqual(['（パブリック・', 'コメント）', 'について']);
    // 短いまとまりと、曜日のある日付は、折らない（tie が離さない）
    for (const p of ['出勤簿・タイム', '（7日前）に', '2027年1月13日（水）です。']) expect(folds(p)).toEqual([p]);
  });

  it('「に」と、ひとつのことばになるもの（関する・よる・おける など）は、離さない', () => {
    expect(cut('負担軽減支援金の支給に関する法律', true)).toMatch(/支給に関する｜法律$/);
    expect(cut('制度におけるコンビナート等の再生')).toMatch(/^制度における｜コンビナート/);
    expect(cut('人によって変わるので、確かめてください。')).toMatch(/^人によって｜変わるので、/);
    expect(cut('整備に関する経費を、目的としている。')).toMatch(/^整備に関する｜経費を、｜目的としている。$/);
    for (const w of ['について', 'に対して', 'に係る', 'に伴う', 'による', 'に向けた']) expect(cut(`事業の改善${w}検討会`), w).toContain(`${w}`);
  });

  it('読み手が見つけた、途中で切れていたことば', () => {
    expect(cut('令和8年4月7日に政府案どおり成立')).toBe('令和8年4月7日に｜政府案どおり｜成立');
    expect(cut('線90本と点線1本が、9つに分かれます。')).toContain('点線1本が、');
    expect(cut('全部で半日ほどかかることがあります。')).toContain('半日ほど');
    expect(phrases('R8年度第2回 インキュベーション施設支援機能強化事業助成金', true).flatMap(folds).join('｜')).toMatch(/インキュベーション｜施設/);
    // 10字より長いまとまりは、列が細いときに折る所を持つ。「に」と離さないことばは、長さに数えない
    expect(cut('GX戦略地域制度における、コンビナート等再生に向けた事業')).toMatch(/^GX戦略地域制度における、｜コンビナート等再生に向けた｜/);
    expect(folds('GX戦略地域制度における')).toEqual(['GX戦略地域', '制度における']);
    expect(folds('「マイナンバーカード」でさがせます。')).toEqual(['「マイナンバーカード」', 'でさがせます。']);
    expect(cut('中小企業人材確保のための奨学金返還支援事業【令和8年度企業登録】', true)).toMatch(/事業｜【令和8年度企業登録】$/);
    expect(cut('出典：行政事業レビュー見える化サイト')).toMatch(/行政事業レビュー｜見える化サイト$/);
    for (const w of ['集められませんでした', '下書き', '切り詰める', 'エネルギー', '日本維新の会', '小売・飲食']) expect(phrases(`この動きは${w}と書いてあります`).some(p => p.includes(w)), cut(`この動きは${w}と書いてあります`)).toBe(true);
  });

  it('決まった法律の中身によく出ることばの途中では切らない', () => {
    for (const [text, word] of [
      ['将来に助けてもらう人を決めるしくみをつくる', 'しくみを'],
      ['18歳未満の人は、これまでどおり、選挙運動ができません', '選挙運動が'],
      ['入り直せないので、もどれない人もいます', 'もどれない'],
      ['「航空自衛隊」の名前を変える', '「航空自衛隊」の'],
      ['軽自動車税の上乗せをなくす', '軽自動車税の'],
      ['仕事でけがや病気をした人', 'けがや'],
      ['税関での取り締まり', '税関での'],
      ['「任意後見」を求める', '「任意後見」を'],
      ['中東情勢などに備える予備費', '中東情勢などに'],
      ['薬（30日分）が対象です', '（30日分）が'],
      ['会社が毎年度納めます', '毎年度']
    ] as const)
      expect(phrases(text).some(p => p.includes(word)), phrases(text).join('｜')).toBe(true);
  });

  it('ならべた数（「受付中 2件」）は、ことばと数のあいだで切らない', () => {
    expect(cut('制度は8件です（受付中 2件・通年 5件・受付終了 1件）。')).toBe('制度は｜8件です｜（受付中 2件・｜通年 5件・｜受付終了 1件）。');
    expect(cut('いま申請できそう 2件、これから 1件です。')).toBe('いま｜申請できそう 2件、｜これから 1件です。');
    // 数のあとに文が続くときは、いつもの切れ目
    expect(cut('医療：6種類で 15件見つかりました。')).toBe('医療：6種類で ｜15件｜見つかりました。');
  });
  it('折り返さない空き（ことばと数のあいだ）の前後では、切らない', () => {
    const text = '新着の配信\u00a013・データの窓口\u00a02・ファイルの取り込み\u00a01';
    for (const title of [false, true]) for (const p of phrases(text, title)) expect(p, cut(text, title)).not.toMatch(/^\u00a0|\u00a0$/);
    for (const title of [false, true]) expect(phrases(text, title).some(p => p.includes('窓口\u00a02')), cut(text, title)).toBe(true);
  });

  it('元号と年のあいだでは切らない（数字が全角でも）', () => {
    for (const title of [false, true])
      for (const text of ['財務省「令和８年度予算及び財政投融資計画の説明」', '平成元年度の一般会計', '財務省「令和8年度一般会計歳入歳出概算」'])
        expect(phrases(text, title).some(p => /(?:令和|平成)(?:[8８]|元)年度/.test(p)), cut(text, title)).toBe(true);
  });

  it('ことばをつなぐハイフンの前後では切らない', () => {
    for (const title of [false, true]) {
      const text = 'J－クレジット制度文書の改定案に対する意見の募集';
      expect(phrases(text, title)[0], cut(text, title)).toMatch(/^J－クレジット/);
    }
  });

  it('題（title）は、漢字の長い並びを、ことばの切れ目でも切れるようにする', () => {
    const t = '令和7年度補正脱炭素社会構築設備導入支援事業費補助金の公募';
    expect(phrases(t, true).length).toBeGreaterThan(phrases(t).length);
    // いちばん長いまとまりが、電話の幅の1行（17pxで約20字）に入る
    expect(Math.max(...phrases(t, true).map(p => p.length))).toBeLessThanOrEqual(14);
  });

  it('長いまとまりは、記号・ことばの切れ目・漢字の並びの切れやすい所で、もう一段分ける', () => {
    for (const [text, want] of [
      ['独立行政法人農業者年金基金法施行令の一部を改正する政令', '独立行政法人｜農業者年金｜基金法施行令の｜一部を｜改正する｜政令'],
      ['第280回社会保障審議会介護給付費分科会', '第280回社会保障審議会｜介護給付費分科会'],
      ['令和8年度再生材供給サプライチェーン構築実証事業', '令和8年度｜再生材供給｜サプライチェーン｜構築実証｜事業'],
      ['株式会社WinGrow及び株式会社ConnectEarthに対する行政処分', '株式会社WinGrow及び｜株式会社｜ConnectEarthに対する｜行政処分']
    ] as const) {
      expect(cut(text, true)).toBe(want);
    }
    // 1字だけが残る所や、知らない漢字の並びでは、分けない
    expect(cut('甲乙丙丁戊己庚辛壬癸子丑寅卯')).toBe('甲乙丙丁戊己庚辛壬癸子丑寅卯');
  });

  it('「～」：副題をひらくものは、前で切る。とじるものと、範囲のものは、前で切らない', () => {
    expect(cut('薬の記事を公開しました～電子処方箋で便利に～', true)).toMatch(/公開しました｜～電子処方箋で｜便利に～$/);
    expect(cut('令和8年12月4日（金）～令和8年12月10日（木）に開く', true)).toMatch(/12月4日（金）～｜?令和8年12月10日（木）に/);
    for (const p of phrases('デジタルガバナンス・コード4.0～AI時代における企業価値向上に向けて～（案）', true)) expect(p).not.toMatch(/^[～〜]$/);
  });

  it('ブラウザーが自分で折る記号の所を、離さない（tie）', () => {
    const held = (p: string): string => p.slice(tie(p));
    // 短いまとまりは、ぜんぶ
    for (const p of ['「GX」の', '（原本）など。', '開催～', '出勤簿・タイム']) expect(held(p)).toBe(p);
    // 記号の無いまとまりと、かっこで始まるだけのまとまりは、何もしない
    for (const p of ['申請できそうな', '制度は、', '「令和8年度']) expect(held(p)).toBe('');
    // 長いまとまりは、終わりのかっこと「～」のまわりだけ
    expect(held('（ウクライナ避難民採用企業コース）')).toBe('ース）');
    expect(held('「令和8年度金融庁政策評価実施計画」の')).toBe('計画」の');
    // 長い英語をつなぐ「-」のあとは、折れてよい。短いもの（「e-Tax」）は、離さない
    expect(held('ASIA-EUROPE ')).toBe('');
    expect(held('e-Tax')).toBe('e-Tax');
    // 副題をひらく「～」のすぐあとの日付は、「～」から
    expect(held('～令和9年1月8日（金）に')).toBe('～令和9年1月8日（金）に');
    // 日付は、曜日まで。うしろのことばが長いときは、離してよい
    expect(held('2027年1月13日（水）です。')).toBe('2027年1月13日（水）です。');
    expect(held('令和8年12月10日（木）に')).toBe('令和8年12月10日（木）に');
    expect(phrases('締切は2026年12月15日（火）17時までです').map(held)).toEqual(['', '2026年12月15日（火）', '']);
    // ならべたことばの区切りは、前のことばに付ける
    expect(held('地域雇用開発助成金 ・ ')).toBe('成金 ・ ');
    expect(phrases('こども家庭庁 ・ その他の事項経費 ・ 特別会計のみ').map(held).join('')).toBe('こども家庭庁 ・ 事項経費 ・ ');
  });

  it('折らないことばを決めて分ける（heldPhrases）：つなげると、もとの文にもどる。ことばの途中では分けず、うしろの助詞を離さない', () => {
    const money = /約?(?:[\d.,]+[兆億万]?)+円|[\d.,]+%|（[^（）]{1,10}）/g;
    const cutBits = (text: string): string => heldPhrases(text, money).map(bits => bits.map(b => (b.word === undefined ? b.text : `[${b.text}]`)).join('')).join('｜');
    expect(cutBits('6月5日に補正予算（+3.1兆円）が成立しました。')).toBe('6月5日に｜補正予算｜[（+3.1兆円）が]｜成立しました。');
    expect(cutBits('国の予算の31.9%、1人あたり約31.9万円です。')).toBe('国の｜予算の｜[31.9%]、｜1人あたり｜[約31.9万円です]。');
    for (const t of ['', '（+2.0%）', '前年度の当初予算から7,621億円の増（+2.0%）です。', 'ことばだけの文です']) expect(heldPhrases(t, money).flat().map(b => b.text).join('')).toBe(t);
  });

  it('「だけ」のあとでは、折ってよい（細い列で、前の1語だけの行を作らない）', () => {
    expect(cut('このブラウザーの中にだけ保存します。')).toBe('この｜ブラウザーの｜中にだけ｜保存します。');
    expect(cut('対象は法人だけです')).toBe('対象は｜法人だけです');
  });

  it('アドレスや型番のように、日本語の字が無い文は分けない', () => {
    expect(phrases('https://www.jgrants-portal.go.jp/')).toEqual(['https://www.jgrants-portal.go.jp/']);
    expect(phrases('IT-2026 A/B')).toEqual(['IT-2026 A/B']);
  });

  it('実際の制度の名前と対象の文は、どれも、電話の幅の1行に入るまとまりに分かれる', () => {
    const file = JSON.parse(readFileSync(new URL('../../../data/programs/curated.json', import.meta.url), 'utf8')) as { name: string; who: string; short?: { who?: string } }[];
    for (const p of file) {
      for (const [text, title] of [[p.name, true], [p.short?.who ?? p.who, false]] as const) {
        // 12字までのかっこ書きは、前後のかっこを入れて14字まで。それより細い所では、中（folds）で折れる
        for (const p of phrases(text, title)) expect(p.length, p).toBeLessThanOrEqual(14);
        const longest = phrases(text, title).flatMap(folds).reduce((a, b) => (b.length > a.length ? b : a), '');
        expect(longest.length, `${longest} ← ${cut(text, title)}`).toBeLessThanOrEqual(13);
      }
    }
  });
});
