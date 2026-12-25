/** ことばでさがすときの決まり（yukue/shared/words.ts）。画面とAIの道具（server）が、同じものを使う */
import { describe, expect, it } from 'vitest';
import { foldText, hasWay, holdsTerm, SAME, searchText, staffLimit, STRAY, strayAt, wayEnd, waysOf, waysSaid } from '../../../shared/words.ts';

const ways = (word: string): string[] => waysOf(word).map(w => w.text);
/** 文 text に、ことば word があるか（打ったままか、ほかの書き方で） */
const found = (text: string, word: string): boolean => holdsTerm(searchText(text), foldText(word));

describe('文字のそろえ方', () => {
  it('前の字体・別の字体と、いまの字体（どちらで打っても、どちらにも当たる）', () => {
    expect(foldText('學校法人慶應義塾')).toBe('学校法人慶応義塾');
    for (const [a, b] of [['國學院大學', '国学院大学'], ['髙島屋', '高島屋'], ['廣瀬', '広瀬'], ['邊見', '辺見'], ['齋藤', '斎藤'], ['圓山', '円山']] as const) expect(foldText(a), a).toBe(foldText(b));
  });

  it('小さい「ヶ」「ヵ」は「ケ」「カ」と同じ', () => {
    for (const [a, b] of [['鎌ヶ谷市', '鎌ケ谷市'], ['3ヵ年計画', '3カ年計画'], ['霞ヶ関', '霞ケ関']] as const) expect(foldText(a), a).toBe(foldText(b));
  });

  it('漢字とかなは、そろえない（決まった組は、ほかの書き方として見る）', () => {
    expect(foldText('予算')).not.toBe(foldText('よさん'));
    expect(foldText('子供')).not.toBe(foldText('こども'));
  });
});

describe('ほかの書き方', () => {
  it('漢字とかな、送りがな、略した言い方、国の資料での名前、府省の短い言い方', () => {
    for (const [word, want] of Object.entries({
      障がい: ['障害', '障碍'],
      子ども: ['こども', '子供'],
      引きこもり: ['ひきこもり', '引き籠もり'],
      手続き: ['手続'],
      取り組み: ['取組'],
      取り締まり: ['取締'],
      未払い賃金: ['未払賃金'],
      立て替え払い: ['立替払'],
      マネーロンダリング: ['マネー・ローンダリング', 'マネーローンダリング', 'マネロン'],
      熊被害: ['クマ被害'],
      省エネルギー: ['省エネ'],
      再エネ: ['再生可能エネルギー'],
      国防費: ['防衛費', '防衛関係費'],
      防衛費: ['防衛関係費'],
      ハローワーク: ['公共職業安定所'],
      ガソリン税: ['揮発油税'],
      厚労省: ['厚生労働省'],
      エネ庁: ['資源エネルギー庁'],
      NEDO: ['新エネルギー・産業技術総合開発機構'],
      JR東日本: ['東日本旅客鉄道'],
      // 終わりの「ー」を書かない書き方（短いほうは、長いほうの一部なので、打てばどちらも見つかる）
      センサー: ['センサ'],
      情報セキュリティー: ['情報セキュリティ'],
      核融合: ['フュージョンエネルギー']
    }))
      expect(ways(word), word).toEqual(want);
  });

  it('法律の略した名前（e-Gov 法令検索が略称として載せているもの）から、正式な名前へ。略した名前が2つ以上あれば、どれからどれへも', () => {
    for (const [word, want] of Object.entries({
      独禁法: ['独占禁止法', '私的独占の禁止及び公正取引の確保に関する法律'],
      独占禁止法: ['独禁法', '私的独占の禁止及び公正取引の確保に関する法律'],
      取適法: ['中小受託取引適正化法', '製造委託等に係る中小受託事業者に対する代金の支払の遅延等の防止に関する法律'],
      労基法: ['労働基準法'],
      再エネ特措法: ['再エネ特別措置法', '再生可能エネルギー特措法', '再生可能エネルギー特別措置法', '再生可能エネルギー電気の利用の促進に関する特別措置法'],
      マイナンバー法: ['番号法', '行政手続における特定の個人を識別するための番号の利用等に関する法律'],
      省エネ法: ['エネルギーの使用の合理化及び非化石エネルギーへの転換等に関する法律']
    }))
      expect(ways(word), word).toEqual(expect.arrayContaining(want));
    expect(ways('労働基準法')).toEqual([]);
  });

  it('全角・半角、大文字・小文字、カタカナ・ひらがなの、どれで打っても同じ', () => {
    expect(ways('ＮＥＤＯ')).toEqual(ways('nedo'));
    expect(waysOf('ﾄﾞﾛｰﾝ').map(w => w.fold)).toEqual(waysOf('ドローン').map(w => w.fold));
    expect(ways('㈱日立製作所')).toEqual(['株式会社日立製作所']);
  });

  it('ことばの一部でも読みかえる。2か所あれば、それぞれの組み合わせも見る', () => {
    expect(ways('障がい者スポーツ')).toEqual(['障害者スポーツ', '障碍者スポーツ']);
    expect(ways('国交省再エネ')).toEqual(['国土交通省再エネ', '国交省再生可能エネルギー', '国土交通省再生可能エネルギー']);
  });

  it('打ったことばを含む書き方は足さない（もう当たっている）', () => {
    for (const w of ['手続', '取組', '省エネ', 'NPO法人だけ', '防衛', '医療']) expect(ways(w).filter(x => x.includes(w)), w).toEqual([]);
    expect(ways('手続')).toEqual([]);
    expect(ways('省エネ')).toEqual([]);
  });

  it('1つの方向だけのものは、正式な名前からは、短い言い方をさがさない（「理研」は「管理研修」の中にもある）', () => {
    for (const w of ['理化学研究所', '国民健康保険', '東京大学', '日本銀行', '放課後児童', '高齢者']) expect(ways(w), w).toEqual([]);
  });

  it('英字と数字は、続きの途中を読みかえない・当てない（「EVENT」の「EV」）', () => {
    for (const w of ['EVENT', 'URL', 'FAIR', 'DVD', 'PHEV', 'CO23']) expect(ways(w), w).toEqual([]);
    expect(ways('EV充電')).toEqual(['電気自動車充電']);
    expect(found('EVENT 2026', '電気自動車')).toBe(false);
    expect(found('EV・PHEV の充電', '電気自動車')).toBe(true);
    expect(found('UNITED', '製品評価技術基盤機構')).toBe(false);
  });

  it('正式な名前の中の字は、ほかのことばの略とは読まない（「東京大学」の「京大」、「航空自衛隊」の「空自」）', () => {
    for (const w of ['東京大学', '大阪大学', '航空自衛隊', '全国健康保険協会', '東京大学先端科学技術研究センター']) expect(ways(w), w).toEqual([]);
  });

  it('打ったままで見つかるものは、減らない', () => {
    for (const [text, word] of [['厚労省の発表', '厚労省'], ['こどもと子供', '子供'], ['手続きの案内', '手続き'], ['有名大学', '名大']] as const) expect(found(text, word), word).toBe(true);
  });

  it('組み合わせが多すぎることばでも、数に上限がある', () => {
    const many = waysOf('厚労省と文科省と国交省と農水省と経産省と障がい者と子どもの手続きと取り組みと受け入れ');
    expect(many.length).toBeGreaterThan(5);
    expect(many.length).toBeLessThanOrEqual(12);
  });

  it('表：どの行も2つ以上の書き方で、同じ書き方を2つの行の左に書いていない（どちらで読むかが、行の順で変わらない）', () => {
    const left = SAME.flatMap(line => {
      const [from = '', to] = line.split(' > ');
      const said = from.split(' ');
      const all = [...said, ...(to?.split(' ') ?? [])];
      expect(all.length, line).toBeGreaterThan(1);
      expect(all.every(w => w.length > 0 && w === w.trim()), line).toBe(true);
      expect(new Set(all.map(foldText)).size, line).toBe(all.length);
      return said.map(foldText);
    });
    expect(left.filter((w, i) => left.indexOf(w) !== i)).toEqual([]);
  });

  it('表：左の書き方は、どれも、そのことばだけで打てば、同じ行のほかの書き方に当たる', () => {
    for (const line of SAME) {
      const [from = '', to] = line.split(' > ');
      const said = from.split(' ');
      for (const a of said) for (const b of to?.split(' ') ?? said) expect(found(b, a), `${line}：${a} → ${b}`).toBe(true);
    }
  });
});

describe('関係のない語の途中', () => {
  it('たまたま同じ字が入っているだけの所は、当たりに数えない', () => {
    for (const [text, word] of [
      ['東京都の施設', '京都'],
      ['条約締約国会議の分担金', '国会'],
      ['協議会の設置', '議会'],
      ['人材確保育成事業', '保育'],
      ['地下水の調査', '下水'],
      ['更生保護施設', '生保'],
      ['東京大学', '京大'],
      ['中日本航空株式会社', 'JAL'],
      ['株式会社南日本銀行', '日銀'],
      ['株式会社会議録研究所', '社会'],
      ['代表取締役', '取り締まり'],
      ['契約取引取扱要領', '引き取り'],
      ['大津市', '津市'],
      ['久留米市', '米'],
      ['熊本県', '熊'],
      ['がんばる企業の応援', 'がん'],
      ['テクノロジー', 'ノロ'],
      ['ジャパン', 'パン'],
      ['農林業センサス', 'センサ'],
      ['コンサルタント', 'サル'],
      ['インドネシア', 'インド'],
      ['リアルタイムの配信', 'タイ'],
      ['向けたインフラの整備', 'タイ']
    ] as const)
      expect(found(text, word), `「${text}」の「${word}」`).toBe(false);
  });

  it('同じ文のほかの所に、ほんとうに入っていれば当たる。長いほうの語で決める（「東京都市計画」の「都市」、「国会議員」の「国会」）', () => {
    for (const [text, word] of [
      ['東京都と京都府', '京都'],
      ['東京都市計画', '都市'],
      ['生涯学習分科会社会教育の在り方に関する特別部会', '社会教育'],
      ['国会議員の歳費', '国会'],
      ['国会議事堂', '国会'],
      ['国会議決', '国会'],
      ['航空機関連産業', '航空機'],
      ['バスターミナルの整備', 'バス'],
      ['全国家庭動向調査', '家'],
      ['日本海水温の観測', '日本海']
    ] as const)
      expect(found(text, word), `「${text}」の「${word}」`).toBe(true);
    // 「都市」は「京都市」の途中でも、「都市計画」と打てば「東京都市計画」に当たる。「京都市」は当たらない
    expect(found('東京都市計画', '都市計画')).toBe(true);
    expect(found('東京都市計画', '京都市')).toBe(false);
    expect(found('京都市整備基金', '都市整備')).toBe(false);
  });

  it('カタカナとひらがなは同じ字としてくらべるので、助詞の続いた形まで外さない', () => {
    for (const [text, word] of [
      ['シカなどの野生鳥獣', 'シカ'],
      ['被害はシカが最多', 'シカ'],
      ['バスと電車', 'バス'],
      ['ヘリからの映像', 'ヘリ'],
      ['パートなどの人', 'パート'],
      ['タイやラオス', 'タイ'],
      ['外国人向けタイ語の案内', 'タイ'],
      ['ベトナムをはじめタイ、マレーシア', 'タイ'],
      ['タイプロモーション事業', 'タイ'],
      ['ローンだけ', 'ローン'],
      ['がんコホート研究', 'がん'],
      ['がんバイオバンク', 'がん'],
      ['がんマーカー', 'がん'],
      ['パンフェア', 'パン'],
      ['テロは許さない', 'テロ']
    ] as const)
      expect(found(text, word), `「${text}」の「${word}」`).toBe(true);
  });

  it('意味のつながる語の一部は、当たりのまま（「電池」の「蓄電池」、「税」の「国税」）', () => {
    for (const [text, word] of [['蓄電池', '電池'], ['国税', '税'], ['大学校', '大学'], ['介護保険', '保険'], ['ネットワーク', 'ネット'], ['農家', '家'], ['米国の関税', '米']] as const) expect(found(text, word), word).toBe(true);
  });

  it('打ったことばの中に、その語がそのまま入っていれば、確かめない', () => {
    for (const w of ['東京都', '東京都庁', '国会議', '協議会', '久留米', 'がんばる', '熊本']) expect(found(`${w}の資料`, w), w).toBe(true);
  });

  it('短い英字は、英語のつづりの途中では当てない（1字から3字は語のはじめで、終わりが2字までなら語の終わりで。4字からは、どこでも）', () => {
    for (const [text, word] of [['EVENT 2026', 'EV'], ['FAIR', 'AI'], ['Kanagawa', 'ANA'], ['SITE', 'IT'], ['event', 'ev充電']] as const) expect(found(text, word), `「${text}」の「${word}」`).toBe(false);
    for (const [text, word] of [
      ['EVs の普及', 'EV'],
      ['ＥＶバス', 'EV'],
      ['SDGs の推進', 'SDG'],
      ['Microsoft', 'soft'],
      ['5G基地局', '5G'],
      ['GX2040', 'GX'],
      ['100tCO2 の削減', 'CO2'],
      // つづりの途中でも、意味のつながる語（表の「|」のあと）
      ['PHEV の補助', 'EV'],
      ['一般社団法人日本ＣＡＴＶ技術協会', 'TV'],
      ['株式会社ＪＡＰＡＮＤＸ', 'DX'],
      ['NICU の整備', 'ICU']
    ] as const)
      expect(found(text, word), `「${text}」の「${word}」`).toBe(true);
  });

  it('大文字ではじまる所は、英字の続きの中でも語の切れ目（「OpenAI」の「AI」、「DXSaaS」の「DX」）', () => {
    expect(searchText('株式会社OpenAI')).toBe('株式会社openai\n株式会社open ai');
    expect(searchText('窓口DXSaaS')).toBe('窓口dxsaas\n窓口dx saa s');
    // 切れ目が無ければ、foldText と同じ
    for (const w of ['EVENT', 'event', 'Event', '東京都', 'ＤＸ']) expect(searchText(w), w).toBe(foldText(w));
    for (const [text, word] of [['OpenAI', 'AI'], ['WebGIS', 'GIS'], ['窓口ＤＸＳａａＳ', 'DX'], ['OpenAI', 'openai']] as const) expect(found(text, word), `「${text}」の「${word}」`).toBe(true);
  });

  it('strayAt：関係のない語のある所を返す。もとの字で大文字が始まる所は、語の切れ目として渡せる', () => {
    expect(strayAt('東京都庁', 1, '京都')).toEqual({ from: 0, to: 3 });
    expect(strayAt('京都府', 0, '京都')).toBe(null);
    expect(strayAt('theevent', 3, 'ev')).toEqual({ from: 0, to: 8 });
    expect(strayAt('openai', 4, 'ai')).toEqual({ from: 0, to: 6 });
    expect(strayAt('openai', 4, 'ai', i => i === 4)).toBe(null);
  });

  it('表：1つのことばは1行。右の語は、どれも左のことばを途中に含み、同じ語を2度書いていない', () => {
    const words = STRAY.map(line => foldText(line.split(' > ')[0] ?? ''));
    expect(words.filter((w, i) => words.indexOf(w) !== i)).toEqual([]);
    for (const line of STRAY) {
      const [word = '', rest = ''] = line.split(' > ');
      const long = rest.replace(' | ', ' ').split(' ');
      expect(long.length, line).toBeGreaterThan(0);
      for (const w of long) expect(foldText(w).includes(foldText(word)) && foldText(w) !== foldText(word), `${word}：${w}`).toBe(true);
      expect(new Set(long.map(foldText)).size, line).toBe(long.length);
    }
  });

  it('表：左のことばは、「|」の前の語には当たらず、あとの語には当たる', () => {
    for (const line of STRAY) {
      const [word = '', rest = ''] = line.split(' > ');
      const [bad = '', good = ''] = rest.split(' | ');
      for (const w of bad.split(' ')) expect(found(w, word), `${word}：${w}`).toBe(false);
      for (const w of good.split(' ').filter(Boolean)) expect(found(w, word), `${word}：${w}`).toBe(true);
    }
  });
});

it('補助金の「従業員数」の記録：条件のあるものだけを、さがす欄に入れる', () => {
  for (const [recorded, want] of [
    ['300名以下', '300名以下'],
    ['901名以上', '901名以上'],
    ['従業員数の制約なし', ''],
    ['', ''],
    [null, ''],
    [undefined, '']
  ] as const)
    expect(staffLimit(recorded), String(recorded)).toBe(want);
});

describe('当たった所と、人に言う文', () => {
  it('当たった範囲の終わり。英字の続きの途中なら -1', () => {
    const [ev] = waysOf('電気自動車');
    expect(ev?.text).toBe('EV');
    expect(wayEnd('evの充電', 0, ev!)).toBe(2);
    expect(wayEnd('event', 0, ev!)).toBe(-1);
    expect(hasWay('phevとev', ev!)).toBe(true);
    expect(hasWay('phev', ev!)).toBe(false);
  });

  it('読みかえた所だけを、打った順に言う。同じところの書き方は、まとめる', () => {
    expect(waysSaid('厚労省', waysOf('厚労省'))).toBe('「厚労省」は「厚生労働省」でもさがしました。');
    expect(waysSaid('子ども', waysOf('子ども'))).toBe('「子ども」は「こども」「子供」でもさがしました。');
    expect(waysSaid('厚労省 障がい者雇用', [...waysOf('障がい者雇用'), ...waysOf('厚労省')])).toBe('「厚労省」は「厚生労働省」、「障がい」は「障害」「障碍」でもさがしました。');
    expect(waysSaid('厚労省', [])).toBe('');
    // 引くことばは、打ったままの字で。そろえると字の数が変わるもの（半角の濁点）だけ、そろえた字で
    expect(waysSaid('ＤＸ　（国研）', [...waysOf('(国研)'), ...waysOf('DX')])).toBe('「ＤＸ」は「デジタルトランスフォーメーション」「デジタル・トランスフォーメーション」、「（国研）」は「国立研究開発法人」でもさがしました。');
    expect(waysSaid('ｽﾏﾎ', waysOf('ｽﾏﾎ'))).toBe('「ｽﾏﾎ」は「スマートフォン」でもさがしました。');
    expect(waysSaid('ﾄﾞﾛｰﾝ', waysOf('ﾄﾞﾛｰﾝ'))).toBe('「ドローン」は「無人航空機」でもさがしました。');
  });
});
