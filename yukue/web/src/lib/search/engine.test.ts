import { describe, expect, it } from 'vitest';
import { budget, update } from '../../test/fixtures.ts';
import { catalog, grants, matters, programs, rsIndex, rsPayees } from '../../test/searchFixtures.ts';
import { budgetCorpus, datasetsCorpus, mattersCorpus, payeesCorpus, programsCorpus, projectsCorpus, updatesCorpus } from './corpora.ts';
import { anyMatch, excerptOf, hasTerm, makeDoc, markQuery, orderKinds, parseQuery, scoreDoc, searchAll, searchCorpus, trimLongVowel, type Corpora } from './engine.ts';
import { BONUS, W, type Corpus, type FieldSpec, type SearchKind } from './types.ts';
import { rowsMaxYen } from './view.ts';
import type { RsIndexFile } from '../../types.ts';

const FIELDS: readonly FieldSpec[] = [
  { key: 'title', w: W.title, name: true },
  { key: 'meta', w: W.meta },
  { key: 'desc', w: W.text, ex: true, label: '説明' }
];

/** 欄が [題, 府省など, 説明] の、テスト用の Corpus */
function plain(rows: readonly { t: string; meta?: string; desc?: string; rank?: number; noise?: boolean; code?: string }[]): Corpus {
  return {
    kind: 'updates',
    fields: FIELDS,
    docs: rows.map(r => makeDoc([r.t, r.meta, r.desc], r.rank ?? 0, { noise: r.noise, code: r.code })),
    raw: i => {
      const r = rows[i];
      return r ? [r.t, r.meta ?? '', r.desc ?? ''] : [];
    },
    hit: i => ({ kind: 'updates', id: String(i), title: rows[i]?.t ?? '', context: '', href: `#x/${i}`, external: false })
  };
}

const titles = (c: Corpus, q: string, limit = 10): string[] => searchCorpus(c, parseQuery(q), limit).hits.map(h => h.title);

describe('ことばの読み方', () => {
  it('13桁の法人番号は、空白・ハイフン・全角の数字・「ー」で区切っても読める', () => {
    for (const s of ['7010005013337', '7010-0050-13337', '７０１０００５０１３３３７', '7010 005 013337', '７０１０ー００５ー０１３３３７', '7010‐005−013337', ' 7010005013337 ']) {
      expect(parseQuery(s).corp, s).toBe('7010005013337');
    }
  });

  it('桁がちがう数字や、ほかの文字がまじるものは法人番号にしない', () => {
    for (const s of ['701000501333', '70100050133371', '7010005013337 医療', 'T7010005013337', '']) expect(parseQuery(s).corp, s).toBeNull();
  });

  it('6桁の事業IDは、区切りのない6桁のときだけ（全角も可）', () => {
    expect(parseQuery('002304').projectId).toBe('002304');
    expect(parseQuery('００２３０４').projectId).toBe('002304');
    expect(parseQuery('0023-04').projectId).toBeNull();
    expect(parseQuery('2026').projectId).toBeNull();
  });

  it('ことばはそろえた形で持ち、全体は1つの空白でつなぐ', () => {
    const q = parseQuery('  ＧＸ　補助金  ＧＸ ');
    expect(q.terms).toEqual(['gx', '補助金']);
    expect(q.whole).toBe('gx 補助金');
    expect(q.text).toBe('ＧＸ　補助金  ＧＸ');
    expect(parseQuery('   ').terms).toEqual([]);
  });
});

describe('文字のそろえ方（さがす側）', () => {
  const c = plain([{ t: 'データ連携基盤' }, { t: 'こども家庭庁の予算' }, { t: 'ＧＸ推進' }, { t: 'ｴﾈﾙｷﾞｰ対策' }]);

  it('のばす音（ー）、半角カナ、ひらがな・カタカナのちがいを気にしない', () => {
    expect(titles(c, 'でーた')).toEqual(['データ連携基盤']);
    expect(titles(c, 'ﾃﾞｰﾀ')).toEqual(['データ連携基盤']);
    expect(titles(c, 'エネルギー')).toEqual(['ｴﾈﾙｷﾞｰ対策']);
    expect(titles(c, 'コドモ')).toEqual(['こども家庭庁の予算']);
    expect(titles(c, 'gx')).toEqual(['ＧＸ推進']);
  });

  it('かなと漢字のちがいは、同じことばだと決めた組（shared/words.ts）だけを、ほかの書き方として当てる', () => {
    expect(titles(c, '子供')).toEqual(['こども家庭庁の予算']);
    expect(titles(c, 'よさん')).toEqual([]);
  });

  it('かなの終わりの長音（ー）は、あってもなくても同じ（コンピューター ⇔ コンピュータ、データー ⇔ データ）', () => {
    const lv = plain([{ t: 'コンピュータ教育' }, { t: 'コンピューターシステム' }, { t: 'データー放送' }, { t: 'データ連携' }, { t: 'ユーザ登録' }]);
    expect(titles(lv, 'コンピューター')).toEqual(['コンピュータ教育', 'コンピューターシステム']);
    expect(titles(lv, 'コンピュータ')).toEqual(['コンピュータ教育', 'コンピューターシステム']);
    expect(titles(lv, 'こんぴゅーたー')).toEqual(['コンピュータ教育', 'コンピューターシステム']);
    expect(titles(lv, 'データー')).toEqual(['データー放送', 'データ連携']);
    expect(titles(lv, 'ﾕｰｻﾞｰ')).toEqual(['ユーザ登録']);
    expect(parseQuery('コンピューター データ').terms).toEqual(['こんぴゅーた', 'でーた']);
  });

  it('長音を外すのは、かなのあとで、ことばの終わりのときだけ（長音だけのことば、英字のあとはそのまま）', () => {
    expect(trimLongVowel('でーたー')).toBe('でーた');
    expect(trimLongVowel('こーひーーー')).toBe('こーひ');
    expect(trimLongVowel('でーた')).toBe('でーた');
    expect(trimLongVowel('ー')).toBe('ー');
    expect(trimLongVowel('ab-ー')).toBe('ab-ー');
    expect(parseQuery('ー').terms).toEqual(['ー']);
    // 同じことばになったら1つにまとめる
    expect(parseQuery('データ データー').terms).toEqual(['でーた']);
  });

  it('名前の終わりの長音もそろえて、ぴったり同じかを見る', () => {
    const lv = plain([{ t: 'データー' }, { t: 'データ利活用' }]);
    const r = searchCorpus(lv, parseQuery('データ'), 5);
    expect(r.hits.map(h => [h.title, h.exact])).toEqual([
      ['データー', true],
      ['データ利活用', false]
    ]);
  });

  it('外すと3つより少ない音しか残らないことば（カー・ゴー・ツアー・シャワー）は、打ったまま', () => {
    expect(parseQuery('カー').terms).toEqual(['かー']);
    expect(parseQuery('ゴー').terms).toEqual(['ごー']);
    expect(parseQuery('ツアー').terms).toEqual(['つあー']);
    expect(parseQuery('シャワー').terms).toEqual(['しゃわー']);
    expect(parseQuery('カー').cut.size).toBe(0);
    // 3つ残るなら外す（データ・ユーザ・サーバ）
    expect(parseQuery('データー ユーザー サーバー').terms).toEqual(['でーた', 'ゆーざ', 'さーば']);
    expect([...parseQuery('データー ユーザー サーバー').cut]).toEqual(['でーた', 'ゆーざ', 'さーば']);
    // 打ったときから長音のないことばは、外したことばとしては扱わない
    expect(parseQuery('データ').cut.size).toBe(0);
  });

  it('「カー」「ゴー」「ツアー」は、「か」「ご」「つあ」だけを含むものには当たらない', () => {
    const c = plain([
      { t: 'カザフスタンに対する衛生分野の支援' },
      { t: '第13回大気汚染に関する日中韓三カ国政策対話' },
      { t: 'カーボンニュートラルの推進' },
      { t: '令和8年度岸和田市「市内丸ごとラボ」' },
      { t: 'ゴール設定の支援' },
      { t: 'デロイトトーマツアクト株式会社' },
      { t: '観光ツアー造成' }
    ]);
    expect(titles(c, 'カー')).toEqual(['カーボンニュートラルの推進']);
    expect(titles(c, 'ゴー')).toEqual(['ゴール設定の支援']);
    expect(titles(c, 'ツアー')).toEqual(['観光ツアー造成']);
    // 打ったことばが「か」「ご」「つあ」なら、それを含むものに当たる
    expect(titles(c, 'か').length).toBe(3);
    expect(titles(c, 'ご')).toEqual(['ゴール設定の支援', '令和8年度岸和田市「市内丸ごとラボ」']);
    expect(titles(c, 'つあ')).toEqual(['デロイトトーマツアクト株式会社', '観光ツアー造成']);
  });

  it('外したことばは、別のことばの途中で切れる所（次が「ん」や小さいかな）には当てない', () => {
    const c = plain([
      { t: '株式会社相双スマートエコカンパニー' },
      { t: 'エコカップの配布' },
      { t: 'エコカー減税' },
      { t: 'エコカ普及' },
      { t: 'コンテンポラリーダンスの公演' },
      { t: '地域のリーダー育成' },
      { t: 'スーパーコンピュータの利用' },
      { t: 'コンピュータセキュリティ' },
      { t: 'データベースの整備' }
    ]);
    expect(titles(c, 'エコカー')).toEqual(['エコカー減税', 'エコカ普及']);
    expect(titles(c, 'リーダー')).toEqual(['地域のリーダー育成']);
    // ほかのかなが続く所（ことばのつながり）は当てる
    // （題がことばで始まるものが先）
    expect(titles(c, 'コンピューター')).toEqual(['コンピュータセキュリティ', 'スーパーコンピュータの利用']);
    expect(titles(c, 'データー')).toEqual(['データベースの整備']);
    // 長音のないことばを打ったときは、打ったとおり、どこにでも当たる
    expect(titles(c, 'エコカ')).toHaveLength(4);
    expect(titles(c, 'エコカ')).toContain('株式会社相双スマートエコカンパニー');
  });

  it('hasTerm：外したことばは、長音・ことばの終わり・漢字・ほかのかなが続く所でだけ当たる', () => {
    expect(hasTerm('えこかんぱにー', 'えこか', true)).toBe(false);
    expect(hasTerm('えこかっぷ', 'えこか', true)).toBe(false);
    expect(hasTerm('えこかんぱにー', 'えこか', false)).toBe(true);
    expect(hasTerm('えこかー減税', 'えこか', true)).toBe(true);
    expect(hasTerm('えこか', 'えこか', true)).toBe(true);
    expect(hasTerm('えこか普及', 'えこか', true)).toBe(true);
    expect(hasTerm('こんぴゅーたしすてむ', 'こんぴゅーた', true)).toBe(true);
    // 切れている所のあとに、正しい所があれば当たる
    expect(hasTerm('えこかんぱにーのえこかー', 'えこか', true)).toBe(true);
    expect(hasTerm('', 'えこか', true)).toBe(false);
  });

  it('外したことばは、名前の始まりの加点と、題に当たったかの判定にも、同じ決まりを使う', () => {
    const c = plain([{ t: 'エコカンパニーの事業', desc: 'エコカー減税の案内' }]);
    const r = searchCorpus(c, parseQuery('エコカー'), 5);
    expect(r.hits).toHaveLength(1);
    // 題の「エコカ」は別のことばの途中なので、題には当たっていない（説明の重みだけ、書き出しの加点なし）
    expect(r.hits[0]?.score).toBe(W.text);
    expect(r.strength).toBe(0);
    expect(r.hits[0]?.excerpt).toBe('説明：エコカー減税の案内');
  });
});

describe('ほかの書き方（shared/words.ts）', () => {
  const via = (c: Corpus, q: string): string[] => [...searchCorpus(c, parseQuery(q), 10).via].map(w => w.text);

  it('ことばごとに、ほかの書き方を持つ。長音を外したことばでも引ける', () => {
    const q = parseQuery('厚労省 予算');
    expect(q.terms).toEqual(['厚労省', '予算']);
    expect([...q.ways].map(([t, ws]) => [t, ws.map(w => w.text)])).toEqual([['厚労省', ['厚生労働省']]]);
    expect(q.wholes).toEqual(['厚労省 予算', '厚生労働省 予算']);
    expect(q.whole).toBe(q.wholes[0]);
    expect(parseQuery('ケアマネジャー').ways.get('けあまねじゃ')?.map(w => w.text)).toContain('介護支援専門員');
    expect(parseQuery('医療').ways.size).toBe(0);
  });

  it('打ったままのものと、ほかの書き方のものは、同じ点数。どちらも残る', () => {
    const c = plain([{ t: '厚労省の発表', rank: 1 }, { t: '厚生労働省の発表', rank: 2 }, { t: '総務省の発表', rank: 3 }]);
    const r = searchCorpus(c, parseQuery('厚労省'), 10);
    expect(r.hits.map(h => h.title)).toEqual(['厚生労働省の発表', '厚労省の発表']);
    expect(new Set(r.hits.map(h => h.score)).size).toBe(1);
  });

  it('名前がほかの書き方とぴったり同じなら、ぴったり同じ。その書き方で始まるなら、始まりの加点', () => {
    const c = plain([{ t: '資源エネルギー庁' }, { t: '資源エネルギー庁の予算' }, { t: '令和8年度の資源エネルギー庁' }]);
    const r = searchCorpus(c, parseQuery('エネ庁'), 10);
    expect(r.hits.map(h => [h.title, h.exact, h.score])).toEqual([
      ['資源エネルギー庁', true, W.title + BONUS.exact],
      ['資源エネルギー庁の予算', false, W.title + BONUS.prefix],
      ['令和8年度の資源エネルギー庁', false, W.title]
    ]);
    expect(r).toMatchObject({ exact: true, strength: 2 });
  });

  it('英字の書き方は、英字の続きの途中には当てない（始まりの加点も同じ）', () => {
    const c = plain([{ t: 'EVENT の記録' }, { t: 'EV の充電' }, { t: '電気自動車の充電' }]);
    expect(titles(c, '電気自動車').sort()).toEqual(['EV の充電', '電気自動車の充電'].sort());
    expect(searchCorpus(c, parseQuery('電気自動車'), 10).hits.map(h => h.score)).toEqual([W.title + BONUS.prefix, W.title + BONUS.prefix]);
  });

  it('使った書き方（via）：打ったままでは当たらなかったものの分だけ。数えない定例の発表の分は入れない', () => {
    const c = plain([{ t: '厚労省の発表' }, { t: '厚労省と厚生労働省' }]);
    expect(via(c, '厚労省')).toEqual([]);
    expect(via(plain([{ t: '厚労省の発表' }, { t: '会議', meta: '厚生労働省' }]), '厚労省')).toEqual(['厚生労働省']);
    expect(via(plain([{ t: '厚労省の発表' }, { t: '厚生労働省の人事', noise: true }]), '厚労省')).toEqual([]);
    expect(via(plain([{ t: 'こどもの居場所' }, { t: '厚生労働省' }]), '子ども')).toEqual(['こども']);
    // すべてのことばに当たらないものの分も入れない
    expect(via(plain([{ t: '厚生労働省の予算' }]), '厚労省 決算')).toEqual([]);
  });

  it('抜き出しと印も、ほかの書き方の所に', () => {
    const c = plain([{ t: '会議の資料', desc: '障害者の雇用を進めるための資料です。' }]);
    const hit = searchCorpus(c, parseQuery('障がい者'), 1).hits[0];
    expect(hit?.excerpt).toBe('説明：障害者の雇用を進めるための資料です。');
    const marks = (text: string, words: string): string[] =>
      markQuery(text, parseQuery(words))
        .filter(p => p.hit)
        .map(p => p.text);
    expect(marks('こども家庭庁と子ども・子育て支援、子供の貧困', '子ども')).toEqual(['こども', '子ども', '子供']);
    expect(marks('EVENT と EV', '電気自動車')).toEqual(['EV']);
    expect(marks('厚生労働省の発表', '厚労省 発表')).toEqual(['厚生労働省', '発表']);
  });
});

describe('関係のない語の途中（shared/words.ts）', () => {
  it('当てない。印・抜き出し・始まりの加点・ぴったり同じの判定も、同じ決まり', () => {
    const c = plain([{ t: '東京都の計画' }, { t: '京都の計画' }, { t: '東京都と京都の協定' }, { t: '会議', desc: '東京都の会議のあと、京都でも開きます。' }]);
    const r = searchCorpus(c, parseQuery('京都'), 10);
    expect(r.hits.map(h => h.title)).toEqual(['京都の計画', '東京都と京都の協定', '会議']);
    expect(r.hits.map(h => h.score)).toEqual([W.title + BONUS.prefix, W.title, W.text]);
    expect(markQuery(r.hits[2]?.excerpt ?? '', parseQuery('京都')).filter(p => p.hit)).toEqual([{ text: '京都', hit: true }]);
    expect(markQuery('東京都と京都の協定', parseQuery('京都')).map(p => p.text)).toEqual(['東京都と', '京都', 'の協定']);
    // 「京都市」で始まるだけのものに、「都市」の始まりの加点は付かない。「|」のあとの語は数える
    expect(titles(plain([{ t: '京都市の条例' }, { t: '都市の条例' }, { t: '東京都市計画' }]), '都市')).toEqual(['都市の条例', '東京都市計画']);
  });

  it('短い英字は、つづりの途中では当てない。大文字ではじまる所は、語の切れ目', () => {
    const c = plain([{ t: 'EVENT の記録' }, { t: 'EV の充電' }, { t: '株式会社OpenEV' }, { t: 'EVs' }]);
    expect(titles(c, 'ev').sort()).toEqual(['EV の充電', 'EVs', '株式会社OpenEV'].sort());
    expect(markQuery('株式会社OpenEV の EVENT', parseQuery('ev')).filter(p => p.hit)).toEqual([{ text: 'EV', hit: true }]);
    // 切れ目を空けた形を足しても、名前がぴったり同じなら、ぴったり同じ
    expect(searchCorpus(c, parseQuery('株式会社openev'), 10)).toMatchObject({ total: 1, exact: true });
  });

  it('府省・機関の名前に、大文字の切れ目があっても、その機関のもの', () => {
    const fields: readonly FieldSpec[] = [{ key: 'title', w: W.title, name: true }, { key: 'org', w: W.meta, org: true }];
    const c: Corpus = { kind: 'datasets', fields, docs: [makeDoc(['統計', 'DigitalAgency'], 1)], raw: () => ['統計', 'DigitalAgency'], hit: i => ({ kind: 'datasets', id: String(i), title: '統計', context: '', href: '#x', external: false }) };
    expect(searchCorpus(c, parseQuery('digitalagency'), 5).hits[0]?.score).toBe(BONUS.org);
  });
});

describe('すべてのことばを含むものだけ（AND）', () => {
  const c = plain([
    { t: '医療保険の給付', meta: '厚生労働省' },
    { t: '介護保険の給付', meta: '厚生労働省' },
    { t: '医療機器の審査', meta: '独立行政法人', desc: '保険の適用' }
  ]);

  it('ことばは、どの欄に含まれていてもよい', () => {
    expect(titles(c, '医療 厚生労働省')).toEqual(['医療保険の給付']);
    expect(titles(c, '医療 保険')).toEqual(['医療保険の給付', '医療機器の審査']);
  });

  it('1つでも含まないことばがあれば当たらない', () => {
    expect(titles(c, '医療 介護')).toEqual([]);
  });
});

describe('点数（重み）', () => {
  it('題に当たったものは、説明に当たったものより上', () => {
    const c = plain([{ t: '国の行政の運営', desc: '警察、裁判所、デジタルなど' }, { t: 'デジタル基盤の整備' }]);
    expect(titles(c, 'デジタル')).toEqual(['デジタル基盤の整備', '国の行政の運営']);
  });

  it('名前がぴったり同じ ＞ ことばで始まる ＞ 題に含む ＞ 説明だけ', () => {
    const c = plain([
      { t: '地域医療の確保', rank: 4 },
      { t: '社会保障', desc: '年金・医療・介護', rank: 9 },
      { t: '医療給付費', rank: 3 },
      { t: '医療', rank: 1 }
    ]);
    const r = searchCorpus(c, parseQuery('医療'), 10);
    expect(r.hits.map(h => h.title)).toEqual(['医療', '医療給付費', '地域医療の確保', '社会保障']);
    expect(r.hits.map(h => h.score)).toEqual([BONUS.exact + W.title, BONUS.prefix + W.title, W.title, W.text]);
    expect(r.hits.map(h => h.exact)).toEqual([true, false, false, false]);
    expect(r.exact).toBe(true);
  });

  it('ことば全体が題の頭にあるものは、ことばが散らばっているものより上', () => {
    const c = plain([
      { t: '補助金の案内', meta: '省エネ', rank: 9 },
      { t: '省エネ 補助金の公募', rank: 1 }
    ]);
    expect(titles(c, '省エネ 補助金')).toEqual(['省エネ 補助金の公募', '補助金の案内']);
  });

  it('ことばごとに、いちばん重い欄だけを数える（同じことばが2つの欄にあっても二重に足さない）', () => {
    const c = plain([{ t: '医療', meta: '医療', desc: '医療' }]);
    expect(scoreDoc(c.docs[0]!, c.fields, parseQuery('医療 医療'))?.score).toBe(BONUS.exact + W.title);
  });

  it('別名（名前の欄の2つめ以降）がぴったり同じでも、ぴったり同じとして扱う', () => {
    const c = budgetCorpus(budget);
    const r = searchCorpus(c, parseQuery('借金'), 3);
    expect(r.hits[0]?.title).toBe('国債（借金）');
    expect(r.hits[0]?.exact).toBe(true);
  });

  it('番号が当たったものは、ほかのどれよりも上で、ぴったり同じとして扱う', () => {
    const c = plain([{ t: '7010005013337 の説明' }, { t: '全国健康保険協会', code: '7010005013337' }]);
    const r = searchCorpus(c, parseQuery('7010-0050-13337'), 5);
    expect(r.hits.map(h => h.title)).toEqual(['全国健康保険協会']);
    expect(r.hits[0]?.exact).toBe(true);
  });
});

describe('同じ点数のときの並び（種類ごと）', () => {
  it('政策の動き：新しい順、同じ日は重要度の高い順', () => {
    const c = updatesCorpus([
      update({ id: 'a', title: '医療A', date: '2026-11-20', importance: 90 }),
      update({ id: 'b', title: '医療B', date: '2026-11-25', importance: 10 }),
      update({ id: 'c', title: '医療C', date: '2026-11-25', importance: 60 })
    ]);
    expect(titles(c, '医療')).toEqual(['医療C', '医療B', '医療A']);
  });

  it('追える案件：いちばん新しい出来事の日付が新しい順', () => {
    const c = mattersCorpus([...matters, { ...matters[0]!, id: 'gian:old', title: '医療の古い法案', updatedAt: '2025-01-01' }]);
    expect(titles(c, '法')).toEqual(['医療法等の一部を改正する法律案', '医療の古い法案']);
  });

  it('制度・補助金：人が整えた制度が先、補助金は締切の近い順（締切のないものは最後）', () => {
    // どれも名前が「医療」で始まるので、点数は同じ
    const c = programsCorpus([{ ...programs[1]!, id: 'x', name: '医療費の助成' }], grants);
    expect(titles(c, '医療')).toEqual(['医療費の助成', '医療DX推進補助金', '医療機器導入補助金', '医療的ケア支援補助金']);
  });

  it('制度・補助金：名前に当たったものは、対象や金額の説明だけに当たったものより上', () => {
    expect(titles(programsCorpus(programs, grants), '医療')).toEqual(['医療DX推進補助金', '医療機器導入補助金', '医療的ケア支援補助金', '高額療養費制度']);
  });

  it('予算の項目：金額の大きい順', () => {
    const c = budgetCorpus(budget);
    expect(titles(c, '社会保障').slice(0, 3)).toEqual(['社会保障', '年金', '医療']);
  });

  it('事業：当初予算の大きい順（府省の名前で当たった3件は、点数が同じ）', () => {
    expect(titles(projectsCorpus(rsIndex), '厚生労働省')).toEqual(['医療保険給付費国庫負担金', '地域医療介護総合確保基金', '医療提供体制推進事業費補助金']);
  });

  it('事業：名前がことばで始まるものが先、その中は当初予算の大きい順', () => {
    expect(titles(projectsCorpus(rsIndex), '医療')).toEqual(['医療保険給付費国庫負担金', '医療提供体制推進事業費補助金', '地域医療介護総合確保基金']);
  });

  it('支出先：支出額の大きい順、同じ額ならデータの順', () => {
    expect(titles(payeesCorpus(rsPayees), '医療')).toEqual(['株式会社医療システム', '株式会社さくら医療', '一般社団法人 医療']);
  });

  it('国のデータ：更新日の新しい順（名前がぴったり同じものは先）', () => {
    expect(titles(datasetsCorpus(catalog), '医療施設')).toEqual(['医療施設調査（令和7年）', '医療施設調査']);
    expect(titles(datasetsCorpus(catalog), '調査')).toEqual(['医療施設調査（令和7年）', '医療施設調査']);
    expect(titles(datasetsCorpus(catalog), '医療施設調査')).toEqual(['医療施設調査', '医療施設調査（令和7年）']);
  });
});

describe('件数と、上から何件か', () => {
  const many = plain(Array.from({ length: 200 }, (_, i) => ({ t: `事業${i}`, rank: (i * 37) % 101, desc: i % 3 === 0 ? '事業の説明' : '' })));

  it('total はすべての件数、hits は上から limit 件', () => {
    const r = searchCorpus(many, parseQuery('事業'), 5);
    expect(r.total).toBe(200);
    expect(r.hits).toHaveLength(5);
    expect(searchCorpus(many, parseQuery('事業'), 0).hits).toEqual([]);
    expect(searchCorpus(many, parseQuery('事業'), 0).total).toBe(200);
    expect(searchCorpus(many, parseQuery('事業'), 1000).hits).toHaveLength(200);
  });

  it('上位だけを手元に置くやり方でも、全部を並べかえたときと同じ順になる', () => {
    const q = parseQuery('事業');
    const full = many.docs
      .map((d, i) => ({ i, s: scoreDoc(d, many.fields, q)!.score, r: d.rank }))
      .sort((a, b) => b.s - a.s || b.r - a.r || a.i - b.i)
      .map(x => String(x.i));
    for (const n of [1, 5, 35, 65]) expect(searchCorpus(many, q, n).hits.map(h => h.id)).toEqual(full.slice(0, n));
  });

  it('何も打っていなければ、何も当てない', () => {
    expect(searchCorpus(many, parseQuery(''), 5)).toMatchObject({ total: 0, hits: [], exact: false, strength: 0 });
  });

  it('金額の種類では、行が金額を持つ。棒の長さのもとは、返した行（画面に出す行）の中のいちばん大きい金額', () => {
    const one = searchCorpus(projectsCorpus(rsIndex), parseQuery('医療提供'), 1);
    expect(one.hits.map(h => h.yen)).toEqual([50_000_000_000]);
    // 当たったもの全部（医療保険給付費の9兆円を含む）ではなく、出す行の中で求める
    expect(rowsMaxYen(one.hits)).toBe(50_000_000_000);
    expect(rowsMaxYen(searchCorpus(projectsCorpus(rsIndex), parseQuery('医療'), 5).hits)).toBe(9_000_000_000_000);
  });
});

describe('定例の発表（人事・入札・会見など）', () => {
  const c = updatesCorpus([
    update({ id: 'a', title: '医療の制度', date: '2026-11-20' }),
    update({ id: 'b', title: '医療課長の人事', date: '2026-11-25', noise: true })
  ]);

  it('ことわりがなければ出さず、出さなかった件数を数える', () => {
    const r = searchCorpus(c, parseQuery('医療'), 5);
    expect(r.hits.map(h => h.id)).toEqual(['a']);
    expect(r).toMatchObject({ total: 1, hidden: 1 });
  });

  it('ことわりがあれば出す', () => {
    const r = searchCorpus(c, parseQuery('医療'), 5, { noise: true });
    expect(r.hits.map(h => h.id)).toEqual(['b', 'a']);
    expect(r).toMatchObject({ total: 2, hidden: 0 });
  });

  it('ことばの例えらびでは、定例の発表を数えない', () => {
    expect(anyMatch(c, parseQuery('人事'))).toBe(false);
    expect(anyMatch(c, parseQuery('制度'))).toBe(true);
  });
});

describe('当たった所の抜き出し', () => {
  const c = plain([
    { t: '国の行政の運営など', meta: '財務省', desc: '警察、裁判所、外交、税務、国会、デジタルなど、国の行政の運営にかかるお金です。予備費や経済協力は、別の項目に入れています。' },
    { t: 'デジタル庁の予算', desc: 'デジタル' }
  ]);

  it('題にないことばが、抜き出してよい欄に当たったら、呼び名を付けて前後を短く出す', () => {
    const r = searchCorpus(c, parseQuery('デジタル'), 5);
    expect(r.hits.find(h => h.id === '0')?.excerpt).toBe('説明：…、裁判所、外交、税務、国会、デジタルなど、国の行政の運営にかかるお金です。予備費や経済協力は、別の項…');
  });

  it('前後が短ければ、切らずに出す', () => {
    const d = plain([{ t: '予算', desc: 'デジタル庁' }]);
    expect(searchCorpus(d, parseQuery('デジタル'), 1).hits[0]?.excerpt).toBe('説明：デジタル庁');
  });

  it('題にすべてのことばがあれば、抜き出さない', () => {
    expect(searchCorpus(c, parseQuery('デジタル'), 5).hits.find(h => h.id === '1')?.excerpt).toBeUndefined();
  });

  it('抜き出してよくない欄（府省など、説明の行に出るもの）だけに当たったときは、抜き出さない', () => {
    expect(excerptOf(c.docs[0]!, c.fields, c.raw(0), parseQuery('財務省'))).toBeUndefined();
  });

  it('題に無いことばが2つ以上あれば、そのどれもが見えるまで、同じ欄の離れた所・ほかの欄からも抜き出す', () => {
    const fields = [
      { key: 'title', w: 10, name: true },
      { key: 'names', w: 8, ex: true, label: '別名' },
      { key: 'desc', w: 3, ex: true, label: '説明' }
    ];
    const at = (title: string, names: string, desc: string, words: string): string | undefined => {
      const raw = [title, names, desc];
      return excerptOf(makeDoc(raw, 0), fields, raw, parseQuery(words));
    };
    // 題にある「年金」ではなく、題に無い「介護」の前後を出す
    expect(at('年金の話', '', `年金の${'あ'.repeat(50)}介護のこと`, '年金 介護')).toBe(`説明：…${'あ'.repeat(14)}介護のこと`);
    // 離れた2か所
    const far = at('予算', '', `医療のこと。${'い'.repeat(60)}介護のこと。`, '医療 介護');
    expect(far).toBe(`説明：医療のこと。${'い'.repeat(30)}…${'い'.repeat(14)}介護のこと。`);
    // 2つの欄
    expect(at('予算', '医療給付費', '年金・介護など', '介護 医療')).toBe('別名：医療給付費 ／ 説明：年金・介護など');
  });
});

describe('すべての種類をさがす', () => {
  const corpora: Corpora = {
    updates: updatesCorpus([update({ id: 'u1', title: '国債の発行予定額', date: '2026-11-20' }), update({ id: 'u2', title: '国債市場の動向', date: '2026-11-21' })]),
    budget: budgetCorpus(budget),
    payees: payeesCorpus(rsPayees)
  };

  it('手元にある種類だけを返す（まだ読み込んでいない種類は入らない）', () => {
    const r = searchAll(corpora, '国債');
    expect(Object.keys(r.kinds).sort()).toEqual(['budget', 'payees', 'updates']);
    expect(r.kinds.updates?.total).toBe(2);
    expect(r.kinds.payees?.total).toBe(0);
  });

  it('種類ごとに件数を変えられる', () => {
    const r = searchAll(corpora, '国債', { limits: { updates: 1 } });
    expect(r.kinds.updates?.hits).toHaveLength(1);
    expect(r.kinds.updates?.total).toBe(2);
  });

  it('法人番号は、その支出先に直接当たる', () => {
    const r = searchAll(corpora, '７０１０－００５０－１３３３７');
    expect(r.kinds.payees?.hits.map(h => h.title)).toEqual(['全国健康保険協会']);
    expect(r.kinds.payees?.exact).toBe(true);
    expect(r.kinds.updates?.total).toBe(0);
  });
});

describe('種類（まとまり）を出す順', () => {
  const order = (strong: Partial<Record<SearchKind, 0 | 1 | 2>>, kinds: readonly SearchKind[]): SearchKind[] =>
    orderKinds(kinds.map(kind => ({ kind, strength: strong[kind] ?? 0 })));
  const ALL: SearchKind[] = ['updates', 'matters', 'programs', 'budget', 'projects', 'payees', 'datasets'];

  it('強さが同じなら、決まった順', () => {
    expect(order({}, ALL)).toEqual(ALL);
    expect(order({}, [...ALL].reverse())).toEqual(ALL);
    const all1 = Object.fromEntries(ALL.map(k => [k, 1])) as Record<SearchKind, 1>;
    expect(order(all1, [...ALL].reverse())).toEqual(ALL);
  });

  it('名前がぴったり同じものがある種類（強さ2）を先に出す', () => {
    expect(order({ budget: 2 }, ALL)).toEqual(['budget', 'updates', 'matters', 'programs', 'projects', 'payees', 'datasets']);
  });

  it('ぴったり同じ種類が2つ以上あれば、その中は決まった順', () => {
    expect(order({ payees: 2, budget: 2 }, ALL)).toEqual(['budget', 'payees', 'updates', 'matters', 'programs', 'projects', 'datasets']);
  });

  it('題にすべてのことばを含む種類（強さ1）は、説明などにだけ当たった種類（強さ0）より先', () => {
    expect(order({ projects: 1, datasets: 1 }, ALL)).toEqual(['projects', 'datasets', 'updates', 'matters', 'programs', 'budget', 'payees']);
    expect(order({ projects: 1, updates: 2 }, ALL)).toEqual(['updates', 'projects', 'matters', 'programs', 'budget', 'payees', 'datasets']);
  });

  it('強さ：名前がぴったり同じなら2、題にすべてのことばがあれば1、ほかの欄だけなら0', () => {
    const c = plain([{ t: '医療', meta: '厚生労働省' }, { t: '地域の医療', meta: '厚生労働省' }, { t: '介護', meta: '厚生労働省', desc: '医療' }]);
    expect(searchCorpus(c, parseQuery('医療'), 5).strength).toBe(2);
    expect(searchCorpus(c, parseQuery('地域'), 5).strength).toBe(1);
    expect(searchCorpus(c, parseQuery('厚生労働省'), 5).strength).toBe(0);
    // ことばが2つなら、2つとも題にあるときだけ1
    expect(searchCorpus(c, parseQuery('地域 医療'), 5).strength).toBe(1);
    expect(searchCorpus(c, parseQuery('介護 医療'), 5).strength).toBe(0);
    expect(searchCorpus(c, parseQuery('なにもない'), 5).strength).toBe(0);
  });

  it('本物の並び：「国債」は、別名が「国債」の予算の項目が、題に含むだけの12件の動きより先', () => {
    const r = searchAll(
      {
        updates: updatesCorpus(Array.from({ length: 12 }, (_, i) => update({ id: `u${i}`, title: `${i + 1}年利付国債の発行予定額` }))),
        budget: budgetCorpus(budget)
      },
      '国債'
    );
    expect(orderKinds(Object.values(r.kinds))).toEqual(['budget', 'updates']);
    expect(r.kinds.updates?.total).toBe(12);
  });

  it('本物の並び：府省の名前にだけ当たった事業は、題に当たった動きより下', () => {
    const r = searchAll(
      {
        updates: updatesCorpus([update({ id: 'u', title: '厚生労働省の発表', ministry: '厚生労働省' })]),
        projects: projectsCorpus(rsIndex)
      },
      '厚生労働省'
    );
    expect(r.kinds.projects?.total).toBe(3);
    expect(orderKinds(Object.values(r.kinds))).toEqual(['updates', 'projects']);
  });

  it('本物の並び：府省の名前の一部（「厚生」）にだけ当たった事業は、題に当たった動きより下', () => {
    const r = searchAll(
      {
        updates: updatesCorpus([update({ id: 'u', title: '厚生労働省の発表', ministry: '厚生労働省' })]),
        projects: projectsCorpus(rsIndex)
      },
      '厚生'
    );
    expect(r.kinds.projects).toMatchObject({ total: 3, strength: 0 });
    expect(orderKinds(Object.values(r.kinds))).toEqual(['updates', 'projects']);
  });

  it('本物の並び：法人番号は支出先が先', () => {
    const r = searchAll({ updates: updatesCorpus([]), programs: programsCorpus(programs, grants), payees: payeesCorpus(rsPayees) }, '7010005013337');
    expect(orderKinds(Object.values(r.kinds))[0]).toBe('payees');
    expect(r.kinds.payees?.strength).toBe(2);
  });
});

describe('府省・機関の名前でさがしたとき', () => {
  const ORG_FIELDS: readonly FieldSpec[] = [
    { key: 'title', w: W.title, name: true },
    { key: 'ministry', w: W.meta, org: true }
  ];
  const rows = [
    { t: '国土交通省所管の情報システム', m: '国土交通省', rank: 1e6 },
    { t: '道路整備事業', m: '国土交通省', rank: 5e12 },
    { t: '国土交通省との連携事業', m: '内閣府', rank: 9e12 },
    { t: '港湾整備事業', m: '国土交通省', rank: 1e12 }
  ];
  const c: Corpus = {
    kind: 'projects',
    fields: ORG_FIELDS,
    docs: rows.map(r => makeDoc([r.t, r.m], r.rank)),
    raw: i => [rows[i]?.t ?? '', rows[i]?.m ?? ''],
    hit: i => ({ kind: 'projects', id: String(i), title: rows[i]?.t ?? '', context: '', href: `#x/${i}`, external: false })
  };

  it('その府省のものは、みな同じ点数で金額の順。題が府省の名前で始まる小さな事業を先にしない。ほかの府省のものはその下', () => {
    const r = searchCorpus(c, parseQuery('国土交通省'), 10);
    expect(r.hits.map(h => h.title)).toEqual(['道路整備事業', '港湾整備事業', '国土交通省所管の情報システム', '国土交通省との連携事業']);
    expect(r.hits.map(h => h.score)).toEqual([BONUS.org, BONUS.org, BONUS.org, BONUS.prefix + W.title]);
    expect(r).toMatchObject({ strength: 2, exact: false });
  });

  it('全角・半角などがちがっても同じ。名前の一部や、ほかのことばを足したときは、ふだんの点数', () => {
    expect(searchCorpus(c, parseQuery(' 国土交通省 '), 10).hits[0]?.score).toBe(BONUS.org);
    const part = searchCorpus(c, parseQuery('国土'), 10);
    expect(part.hits[0]?.score).toBe(BONUS.prefix + W.title);
    expect(part.strength).toBe(1);
    expect(searchCorpus(c, parseQuery('国土交通省 道路'), 10).hits.map(h => h.title)).toEqual(['道路整備事業']);
    expect(searchCorpus(c, parseQuery('国土交通省 道路'), 10).strength).toBe(0);
  });

  it('短い言い方（「国交省」）でも、正式な名前でさがしたときと同じ並びと点数', () => {
    const [full, short] = ['国土交通省', '国交省'].map(w => searchCorpus(c, parseQuery(w), 10));
    expect(short?.hits.map(h => [h.title, h.score])).toEqual(full?.hits.map(h => [h.title, h.score]));
    expect(short).toMatchObject({ total: 4, strength: 2, exact: false });
    expect([...(short?.via ?? [])].map(w => w.text)).toEqual(['国土交通省']);
  });

  it('名前が府省と同じ支出先が1件あっても、その府省の事業より先には来ない（どちらも強さ2。決まった順で事業が先）', () => {
    const index: RsIndexFile = {
      ...rsIndex,
      ministries: [{ id: 'm10', name: '総務省', projects: 2, general: 0, special: 0, exec: 0 }],
      projects: [
        { id: '100001', n: '総務省LANの運用', m: 'm10', c: '', b: 1e9, g: 0, e: null, r: null, q: null },
        { id: '100002', n: '地方交付税交付金', m: 'm10', c: '', b: 1.8e13, g: 0, e: null, r: null, q: null }
      ]
    };
    const r = searchAll({ projects: projectsCorpus(index), payees: payeesCorpus(rsPayees) }, '総務省');
    expect(r.kinds.payees).toMatchObject({ total: 1, strength: 2, exact: true });
    expect(r.kinds.projects?.strength).toBe(2);
    expect(orderKinds(Object.values(r.kinds))).toEqual(['projects', 'payees']);
    expect(r.kinds.projects?.hits.map(h => h.title)).toEqual(['地方交付税交付金', '総務省LANの運用']);
  });

  it('府省・機関の欄：政策の動きの府省、制度の担当、事業の府省、データの機関', () => {
    const orgKeys = (x: Corpus): string[] => x.fields.filter(f => f.org).map(f => f.key);
    expect(orgKeys(updatesCorpus([]))).toEqual(['ministry']);
    expect(orgKeys(programsCorpus([], []))).toEqual(['by']);
    expect(orgKeys(projectsCorpus(rsIndex))).toEqual(['ministry']);
    expect(orgKeys(datasetsCorpus(catalog))).toEqual(['org']);
    expect(orgKeys(payeesCorpus(rsPayees))).toEqual([]);
    expect(orgKeys(budgetCorpus(budget))).toEqual([]);
    expect(orgKeys(mattersCorpus(matters))).toEqual([]);
  });
});

describe('markQuery（当たった所の印）', () => {
  const marks = (text: string, words: string): string[] =>
    markQuery(text, parseQuery(words))
      .filter(p => p.hit)
      .map(p => p.text);

  it('終わりの長音は、あれば印に入れる（「ー」だけを残さない）。無ければ、そこまで', () => {
    expect(marks('スーパーコンピューターの整備', 'コンピューター')).toEqual(['コンピューター']);
    expect(marks('スーパーコンピュータの整備', 'コンピューター')).toEqual(['コンピュータ']);
    expect(marks('スーパーコンピューターの整備', 'コンピュータ')).toEqual(['コンピュータ']);
  });
  it('長音を外したことばは、別のことばの途中で切れている所には付けない', () => {
    expect(marks('エコカンパニーとエコカー', 'エコカー')).toEqual(['エコカー']);
  });
  it('全角・半角、いくつかのことば', () => {
    expect(marks('ＤＸの推進とdx人材のﾃﾞｼﾞﾀﾙ教育', 'dx デジタル')).toEqual(['ＤＸ', 'dx', 'ﾃﾞｼﾞﾀﾙ']);
    expect(marks('医療', '')).toEqual([]);
  });
});
