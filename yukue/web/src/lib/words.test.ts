/** ことばでさがすときの決まり（yukue/shared/words.ts）。画面とAIの道具（server）が、同じものを使う */
import { describe, expect, it } from 'vitest';
import { foldText, hasWay, holdsTerm, SAME, wayEnd, waysOf, waysSaid } from '../../../shared/words.ts';

const ways = (word: string): string[] => waysOf(word).map(w => w.text);
/** 文 text に、ことば word があるか（打ったままか、ほかの書き方で） */
const found = (text: string, word: string): boolean => holdsTerm(foldText(text), foldText(word));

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
      省エネルギー: ['省エネ'],
      再エネ: ['再生可能エネルギー'],
      国防費: ['防衛費', '防衛関係費'],
      防衛費: ['防衛関係費'],
      ハローワーク: ['公共職業安定所'],
      ガソリン税: ['揮発油税'],
      厚労省: ['厚生労働省'],
      エネ庁: ['資源エネルギー庁'],
      NEDO: ['新エネルギー・産業技術総合開発機構'],
      JR東日本: ['東日本旅客鉄道']
    }))
      expect(ways(word), word).toEqual(want);
  });

  it('全角・半角、大文字・小文字、カタカナ・ひらがなの、どれで打っても同じ', () => {
    expect(ways('ＮＥＤＯ')).toEqual(ways('nedo'));
    expect(waysOf('ﾄﾞﾛｰﾝ').map(w => w.fold)).toEqual(waysOf('ドローン').map(w => w.fold));
    expect(ways('㈱日立製作所')).toEqual(['株式会社日立製作所']);
  });

  it('ことばの一部でも読みかえる。2か所あれば、それぞれの組み合わせも見る', () => {
    expect(ways('障がい者スポーツ')).toEqual(['障害者スポーツ', '障碍者スポーツ']);
    expect(ways('再エネ特措法')).toEqual(['再生可能エネルギー特措法', '再エネ特別措置法', '再生可能エネルギー特別措置法']);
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
    // 打ったままのことばは、これまでどおり、どこに入っていても当たる
    expect(found('EVENT 2026', 'EV')).toBe(true);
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
