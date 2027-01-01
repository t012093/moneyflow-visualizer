import { describe, expect, it } from 'vitest';
import { budget, update } from '../../test/fixtures.ts';
import { catalog, grants, matters, programs, rsIndex, rsPayees } from '../../test/searchFixtures.ts';
import { budgetCorpus, datasetsCorpus, mattersCorpus, payeesCorpus, programsCorpus, projectsCorpus, updatesCorpus } from './corpora.ts';
import { anyMatch, excerptOf, hasAllWords, hasTerm, makeDoc, markQuery, officeSay, orderKinds, parseQuery, scoreDoc, searchAll, searchCorpus, trimLongVowel, type Corpora } from './engine.ts';
import { BONUS, W, type Corpus, type FieldSpec, type SearchKind } from './types.ts';
import { rowsMaxYen } from './view.ts';
import type { RsIndexFile } from '../../types.ts';
import { fromKana, fullNames, holdsWord, otherSpellings, wordAt } from '../../../../shared/spellings.ts';
import { foldText } from '../text.ts';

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

  it('かなと漢字のちがいまでは、そろえない（「子供」「こども」「子ども」だけは、同じことば。下の「ほかの書き方」）', () => {
    expect(titles(c, 'れんけい')).toEqual([]);
    expect(titles(c, '子供')).toEqual(['こども家庭庁の予算']);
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

describe('すべてのことばを含むものだけ（AND）', () => {
  it('そろえた文が、ことばを全部含むか（事業・支出先の一覧も、これで決める）', () => {
    const has = (words: string): boolean => hasAllWords(foldText('中小企業省エネルギー設備導入補助金'), parseQuery(words));
    expect(['省エネ 補助金', 'ショウエネ', '省エネ 給付', ''].map(has)).toEqual([true, false, false, true]);
  });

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

  it('法案と予算の案件：いちばん新しい出来事の日付が新しい順', () => {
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
      const q = parseQuery(words);
      return excerptOf(makeDoc(raw, 0), fields, raw, q);
    };
    // 題にある「年金」ではなく、題に無い「介護」の前後を出す
    expect(at('年金の話', '', `年金の${'あ'.repeat(50)}介護のこと`, '年金 介護')).toBe(`説明：…${'あ'.repeat(14)}介護のこと`);
    // 離れた2か所
    const far = at('予算', '', `医療のこと。${'い'.repeat(60)}介護のこと。`, '医療 介護');
    expect(far).toBe(`説明：医療のこと。${'い'.repeat(30)}…${'い'.repeat(14)}介護のこと。`);
    // 重なる2か所・となり合う2か所は、ひとつづきに（まん中を「…」で切らない）。離れた所は、書いてある順に
    const two = (gap: number, words: string): string | undefined => at('予算', '', `${'あ'.repeat(20)}医療${'い'.repeat(gap)}介護${'う'.repeat(60)}`, words);
    for (const gap of [33, 40, 48, 49]) for (const words of ['医療 介護', '介護 医療']) expect(two(gap, words), `${gap} ${words}`).toBe(`説明：…${'あ'.repeat(14)}医療${'い'.repeat(gap)}介護${'う'.repeat(34)}…`);
    for (const words of ['医療 介護', '介護 医療']) expect(two(50, words), words).toBe(`説明：…${'あ'.repeat(14)}医療${'い'.repeat(34)}…${'い'.repeat(14)}介護${'う'.repeat(34)}…`);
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

describe('府省や団体の略した名前（yukue/shared/offices.ts）', () => {
  const fields: readonly FieldSpec[] = [
    { key: 't', w: 30, name: true },
    { key: 'o', w: 5, org: true, ex: true, label: '府省' },
    { key: 's', w: 3, ex: true, label: '説明' }
  ];
  const of = (rows: readonly (readonly [string, string?, string?])[]): Corpus => ({
    kind: 'projects',
    fields,
    docs: rows.map(r => makeDoc([r[0], r[1], r[2]], 0)),
    raw: i => [rows[i]?.[0] ?? '', rows[i]?.[1] ?? '', rows[i]?.[2] ?? ''],
    hit: i => ({ kind: 'projects', id: String(i), title: rows[i]?.[0] ?? '', context: '', href: '#', external: false })
  });
  const c = of([
    ['道路の補修', '国土交通省'],
    ['国土交通省の庁舎', '財務省'],
    ['国交省の写し', '環境省'],
    ['港の整備', '国土交通省　海上保安庁'],
    ['農道の補修', '農林水産省', '国土交通省と連携する'],
    ['空き家の調査', '総務省']
  ]);
  const titles = (q: string): string[] => searchCorpus(c, parseQuery(q), 20).hits.map(h => h.title);

  it('正式な名前で書いてあるものにも、略した名前のままで書いてあるものにも当たる。点数の付け方も、正式な名前でさがしたときと同じ', () => {
    expect(titles('国交省').sort()).toEqual([...titles('国土交通省'), '国交省の写し'].sort());
    // 府省の欄がぴったり同じものが先（名前で始まる題より）
    expect(titles('国交省').slice(0, 2)).toEqual(['道路の補修', '国土交通省の庁舎']);
    expect(searchCorpus(c, parseQuery('国交省'), 20).strength).toBe(2);
    expect(titles('国交省　補修')).toEqual(['道路の補修', '農道の補修']);
    expect(titles('農水省 補修')).toEqual(['農道の補修']);
  });
  it('印と抜き出しは、正式な名前にも付く', () => {
    const q = parseQuery('国交省');
    expect(markQuery('国土交通省と国交省', q).filter(p => p.hit).map(p => p.text)).toEqual(['国土交通省', '国交省']);
    expect(searchCorpus(c, parseQuery('国交省 農道'), 20).hits[0]?.excerpt).toBe('説明：国土交通省と連携する');
  });
  it('全角・小文字で打っても同じ。正式な名前で打ったとき・略した名前がことばの一部のときは、そのまま', () => {
    expect(officeSay(parseQuery('ｊｉｃａ 拠出'))).toBe('「jica」は、「国際協力機構」でもさがしています。');
    expect(officeSay(parseQuery('国交省 農水省'))).toBe('「国交省」は、「国土交通省」でもさがしています。「農水省」は、「農林水産省」でもさがしています。');
    for (const q of ['国土交通省', '国交省の予算', '道路', '']) expect(officeSay(parseQuery(q)), q).toBe('');
  });
});

describe('同じことばの、ほかの書き方（yukue/shared/spellings.ts）', () => {
  const c = plain([{ t: '児童手当の支給', desc: 'こども手当とも呼ばれた' }, { t: 'こども家庭庁の事業' }, { t: '子ども・子育ての支援' }, { t: '子供の事故を防ぐ' }, { t: '高校無償化の動き' }, { t: '東京大学の研究' }]);

  it('「子供」「こども」「子ども」、「手当て」、呼び名の中の「の」は、どれで書いても同じ', () => {
    expect(otherSpellings('子供手当').sort()).toEqual(['こども手当', '子ども手当', '子供の手当', 'こどもの手当', '子どもの手当'].sort());
    // どの書き方で打っても、同じ書き方の集まりになる
    for (const w of ['子ども手当', 'こどもの手当', '子どもの手当て', '子供手当て']) expect(new Set([w.replace('手当て', '手当'), ...otherSpellings(w)]), w).toEqual(new Set(['子供手当', ...otherSpellings('子供手当')]));
    expect(otherSpellings('ひとり親手当')).toEqual(['ひとり親の手当']);
    expect(otherSpellings('子ども医療費助成')).toEqual(expect.arrayContaining(['子ども医療費の助成', '子どもの医療費助成']));
    // 「子ども」のあとが「・」なら、「の」は入れない
    expect(otherSpellings('子ども・子育て支援金').filter(w => /どもの|供の/.test(w))).toEqual([]);
    expect(otherSpellings('児童手当て')).toEqual(['児童手当', '児童の手当']);
    expect(otherSpellings('もの補助')).toEqual(['ものづくり補助金', 'ものづくりの補助金']);
    expect(otherSpellings('公選法')).toEqual(['公職選挙法']);
    expect(otherSpellings('警職法')).toEqual(['警察官職務執行法']);
    expect(['政治とカネの問題', '政治とお金', '政治と金融'].map(fullNames)).toEqual(['政治資金の問題', '政治資金', '政治と金融']);
    expect(['もの補助と公選法の改正', 'もの補助金', '道交法'].map(fullNames)).toEqual(['ものづくり補助金と公職選挙法の改正', 'もの補助金', '道路交通法']);
    expect(otherSpellings('高校の無償化')).toEqual(['高校無償化']);
    expect(otherSpellings('子どもの手当て')).toEqual(expect.arrayContaining(['子どもの手当', '子ども手当', 'こども手当', '子供手当']));
    for (const w of ['it導入の補助金', '大学の授業料の減免']) expect(otherSpellings(w), w).toContain(w.replaceAll('の', ''));
    // 制度の種類のことばで終わらなければ、「の」は除かない（「東京の大学」は「東京大学」ではない）。1字のあとの「の」も
    for (const w of ['東京の大学', '日本の銀行', '国の補助金', 'ものづくり', '手当', '補助金']) expect(otherSpellings(w), w).toEqual([]);
  });
  it('カタカナの入った呼び名も、そろえた形（ひらがな）で、読みかえる', () => {
    const news = plain([{ t: '政治資金規正法の一部を改正する法律案' }, { t: '政治と金融' }]);
    for (const q of ['政治とカネ', '政治とかね', '政治とお金', '政治資金']) expect(titles(news, q), q).toEqual(['政治資金規正法の一部を改正する法律案']);
  });
  it('ふだんの呼び名でさがしても、発表の題の書き方のものが当たる。質問の文は書きかえない', () => {
    const news = plain([{ t: '令和9年度税制改正の大綱について' }, { t: '令和9年度予算政府案' }, { t: '令和9年度税制改正要望' }]);
    for (const q of ['税制改正大綱', '税制大綱', '税制改正の大綱']) expect(titles(news, q), q).toEqual(['令和9年度税制改正の大綱について']);
    for (const q of ['予算案', '政府予算案', '予算政府案']) expect(titles(news, q), q).toEqual(['令和9年度予算政府案']);
    // 「AIに聞く」が答える前にそろえる文では、そのまま（予定の「税制改正大綱」「政府案」に当たらなくなる）
    for (const q of ['税制改正大綱はいつ？', '来年度の予算案はいつ決まる？', '政府予算案の中身は？']) expect(fullNames(q)).toBe(q);
  });
  it('どの書き方でさがしても、同じものが当たる。題にそのまま書いてあるものが先', () => {
    for (const q of ['子供', 'こども', '子ども']) expect([...titles(c, q)].sort(), q).toEqual(['児童手当の支給', 'こども家庭庁の事業', '子ども・子育ての支援', '子供の事故を防ぐ'].sort());
    for (const q of ['子供手当', '子どもの手当', 'こども手当て']) expect(titles(c, q), q).toEqual(['児童手当の支給']);
    expect(titles(c, '高校の無償化')).toEqual(['高校無償化の動き']);
    expect(titles(c, '東京の大学')).toEqual([]);
    expect(titles(c, '子供 家庭庁')).toEqual(['こども家庭庁の事業']);
  });
  it('強さ・印・抜き出しも、書いてあるほうの書き方で', () => {
    expect(searchCorpus(c, parseQuery('高校の無償化の動き'), 20).hits).toEqual([]);
    expect(searchCorpus(c, parseQuery('子供家庭庁'), 20).strength).toBe(searchCorpus(c, parseQuery('こども家庭庁'), 20).strength);
    const q = parseQuery('子供');
    expect(markQuery('子ども・こども・子供', q).filter(p => p.hit).map(p => p.text)).toEqual(['子ども', 'こども', '子供']);
    expect(searchCorpus(c, parseQuery('子供手当'), 20).hits[0]?.excerpt).toContain('こども手当');
  });
  it('ひらがなで打った、制度と予算のことばは、漢字の書き方でもさがす。ほかのことばの一部は、そのまま', () => {
    expect(['じどうてあて', 'こうこうむしょうか', 'ほじょきんのしんせい', 'くにのよさん'].map(otherSpellings)).toEqual([['児童手当', '児童の手当'], ['高校無償化', '高校の無償化'], ['補助金の申請'], ['国の予算']]);
    expect(titles(c, 'じどうてあて')).toEqual(['児童手当の支給']);
    expect(titles(c, 'こうこうむしょうか')).toEqual(['高校無償化の動き']);
    expect(['しごとをやめた', 'かいごがたいへん', 'きょうのよさん', 'こどものてあて', 'ぜいきんがさがる', 'でんきだいのねあがり'].map(fromKana)).toEqual(['仕事をやめた', '介護がたいへん', 'きょうの予算', 'こどもの手当', '税金が下がる', '電気代の値上がり']);
    // 「ことし」は、うしろに続く字で、今年だと分かるときだけ（「こんなことして」「育休のこと調べて」）
    expect(['ことしの予算', 'ことしは何が変わる', 'ことし決まったこと', 'ことしから'].map(fromKana)).toEqual(['今年の予算', '今年は何が変わる', '今年決まったこと', '今年から']);
    for (const q of ['こんなことして大丈夫？', '変なことしてくる', '育休のことしらべて']) expect(fromKana(q), q).toBe(q);
    // 語の途中や、うしろに続く字でちがうことばになるもの・かなで書く名前
    const KEEP = ['もりこんで', 'みよさん', 'しんせいかつ', 'かいごう', 'かいしゃく', 'せいふく', 'せいどく', 'いりょうひん', 'おみせて', 'おやこうこうしたい', 'とくにのうぎょう', 'あんしんせいかつ', 'ものをさがす', 'いたさがひどい', 'おさがり', 'まち・ひと・しごと創生', 'ねんきんネット', 'ねんきん定期便', '児童手当'];
    for (const q of KEEP) expect(fromKana(q), q).toBe(q);
  });
});

describe('短い英字のことば（3文字まで）：ほかの英字のことばの一部には、当てない（yukue/shared/spellings.ts の wordAt）', () => {
  it('前にもうしろにも英字が続かない所だけ。日本語・記号・数字のとなりは、ことばの切れ目。4文字からと、日本語のまざることばは、これまでどおり', () => {
    const at = (text: string, word: string) => wordAt(foldText(text), foldText(word));
    for (const [text, word, want] of [
      ['ITを活用する', 'IT', 0],
      ['中小企業のＩＴ化', 'it', 5],
      ['digitalとIT', 'IT', 8],
      ['INPITの相談', 'IT', -1],
      ['Development', 'EV', -1],
      ['EVs と PHEV', 'EV', 0],
      ['EVsの', 'EV', 0],
      ['Everest', 'EV', -1],
      ['ESG・SDGs', 'SDG', 4],
      ['窓口DXSaaSの提供', 'DX', 2],
      ['DXSaaSX', 'DX', -1],
      ['ITSの整備', 'IT', 0],
      ['ITSMの資格', 'IT', -1],
      ['GX2040ビジョン', 'GX', 0],
      ['Beyond5G', '5G', 6],
      ['15Gbps', '5G', -1],
      ['5G基地局', '5G', 0],
      ['H30年度', 'H3', -1],
      ['H3ロケット', 'H3', 0],
      ['CO2の排出', 'CO2', 0],
      ['OpenJAXA', 'JAXA', 4],
      ['Ｗｅｂサイト', 'web', 0],
      ['digit導入', 'it導入', 3],
      ['補助金', '補助', 0],
      ['', 'IT', -1]
    ] as const) expect(at(text, word), `${text}／${word}`).toBe(want);
    expect(wordAt('it, it', 'it', 1)).toBe(4);
    // 大文字にそろえた文（待ち受けの照合）でも同じ
    expect([holdsWord('INPITの公募', 'IT'), holdsWord('IT導入補助金', 'IT'), holdsWord('SDGSの推進', 'SDG')]).toEqual([false, true, true]);
  });
  it('さがしたとき：一部に当たるだけのものは出ない。印も付けない', () => {
    const c = plain([{ t: 'ITの活用' }, { t: 'INPITの相談窓口' }, { t: '地域の産業', desc: 'Digital と IT 人材' }, { t: 'Visit Japan' }]);
    expect(titles(c, 'IT')).toEqual(['ITの活用', '地域の産業']);
    expect(titles(c, 'digital')).toEqual(['地域の産業']);
    expect(titles(c, 'it 人材')).toEqual(['地域の産業']);
    const marks = (text: string, word: string) => markQuery(text, parseQuery(word)).filter(p => p.hit).map(p => p.text);
    expect(marks('Digital と IT 人材、INPIT', 'it')).toEqual(['IT']);
    expect(searchCorpus(c, parseQuery('IT'), 20).hits[1]?.excerpt).toContain('Digital と IT 人材');
  });
});

describe('短いカタカナのことば（3文字まで）：そのことばだけで書いてあるものを、先に', () => {
  const fields: readonly FieldSpec[] = [
    { key: 't', w: 30, name: true },
    { key: 'c', w: 3, ex: true, kana: true, label: '確かめること' }
  ];
  const of = (rows: readonly (readonly [string, string?])[]): Corpus => ({
    kind: 'programs',
    fields,
    docs: rows.map(([t, c]) => makeDoc([t, c], 0, { kana: 1 })),
    raw: i => [rows[i]?.[0] ?? '', rows[i]?.[1] ?? ''],
    hit: i => ({ kind: 'programs', id: String(i), title: rows[i]?.[0] ?? '', context: '', href: '#', external: false })
  });
  const titles = (c: Corpus, q: string): string[] => searchCorpus(c, parseQuery(q), 20).hits.map(h => h.title);
  const found = (c: Corpus, q: string) => searchCorpus(c, parseQuery(q), 20).short;

  it('「レジ」：クレジット・レジリエンスは、題がことばで始まっていても、あとに。1件も減らさない', () => {
    const c = of([['レジリエンス強化'], ['クレジット制度'], ['ＰＯＳレジの改修'], ['ソフトウェア', '（レジやパソコンなどの機器）']]);
    expect(titles(c, 'レジ')).toEqual(['ＰＯＳレジの改修', 'ソフトウェア', 'レジリエンス強化', 'クレジット制度']);
    expect(titles(c, 'ﾚｼﾞ')).toEqual(titles(c, 'レジ'));
    expect(found(c, 'レジ')).toEqual({ alone: 2, unsure: 0, inside: 2, hidden: 0, longer: ['レジリエンス', 'クレジット'] });
  });
  it('そのことばだけ：記号・漢字・英字・ひらがなが隣にあってもよい。長音が続けば、長いことばの一部', () => {
    const c = of([['バス・タクシー'], ['路線バス'], ['BRTバスの整備'], ['バスー'], ['マイクロバス']]);
    expect(found(c, 'バス')).toEqual({ alone: 3, unsure: 0, inside: 2, hidden: 0, longer: ['バスー', 'マイクロバス'] });
  });
  it('ひらがなで書いてある所は、そのことば（「ごみ」）か、ほかのことばの中（「ひとり親」「確かめられる」）か、字からは決められない：先に出さず、「そのことばだけ」とも「長いことばの一部」とも数えない', () => {
    const c = of([['ひとり親家庭の支援'], ['トリの調査'], ['ペトリオット'], ['確かめられる資料'], ['カメラの更新'], ['ごみの処理'], ['よりフォーラム']]);
    expect(titles(c, 'トリ')).toEqual(['トリの調査', 'ひとり親家庭の支援', 'ペトリオット']);
    expect(found(c, 'トリ')).toEqual({ alone: 1, unsure: 1, inside: 1, hidden: 0, longer: ['ペトリオット'] });
    expect(titles(c, 'カメラ')[0]).toBe('カメラの更新');
    expect(found(c, 'カメラ')).toMatchObject({ alone: 1, unsure: 1 });
    // 当たるもの自体は減らさない
    expect(titles(c, 'ゴミ')).toEqual(['ごみの処理']);
    expect(found(c, 'ゴミ')).toMatchObject({ alone: 0, unsure: 1, longer: [] });
    // ひらがなとカタカナにまたがる所も
    expect(found(c, 'リフォ')).toMatchObject({ alone: 0, unsure: 1, longer: [] });
  });
  it('3つ以上の音のことばは、終わりの長音のちがいを、ちがうことばとみなさない（さがすときと同じ）', () => {
    const c = of([['サーバーワークス'], ['サーバーの更新'], ['人口センサス']]);
    expect(titles(c, 'サーバ')).toEqual(['サーバーの更新', 'サーバーワークス']);
    expect(found(c, 'センサ')).toMatchObject({ alone: 0, longer: ['センサス'] });
  });
  it('4文字以上のカタカナ・ひらがな・漢字のことばの並びは、変わらない', () => {
    const c = of([['クレジットカード'], ['クレジット制度'], ['ごみの処理']]);
    for (const q of ['クレジット', 'ごみ', '制度']) expect(found(c, q), q).toBeUndefined();
  });
  it('「確かめること」（kana の欄）は、カタカナのことばだけで見る。ひらがなで書いてある所には当てない', () => {
    const c = of([['ソフトウェア', 'レジやパソコンなどの機器か。使っていないか'], ['その他', '']]);
    expect(titles(c, 'パソコン')).toEqual(['ソフトウェア']);
    expect(searchCorpus(c, parseQuery('パソコン'), 1).hits[0]?.excerpt).toBe('確かめること：レジやパソコンなどの機器か。使っていないか');
    for (const q of ['機器', 'イカ', 'いか']) expect(titles(c, q), q).toEqual([]);
  });
  it('種類の順：そのことばだけのものがある種類が、題に長いことばのある種類より先。ひらがなで書いてあるもののほうが多いことば（「ゴミ」→「ごみ」）では、変えない', () => {
    const short = (alone: number, unsure: number, inside: number) => ({ alone, unsure, inside, hidden: 0, longer: [] });
    const of = (projects: ReturnType<typeof short>) => orderKinds([{ kind: 'projects', strength: 2, short: projects }, { kind: 'programs', strength: 0, short: short(1, 0, 0) }]);
    expect(of(short(0, 0, 3))).toEqual(['programs', 'projects']);
    expect(of(short(0, 1, 3))).toEqual(['programs', 'projects']);
    expect(of(short(0, 3, 1))).toEqual(['projects', 'programs']);
  });
});
