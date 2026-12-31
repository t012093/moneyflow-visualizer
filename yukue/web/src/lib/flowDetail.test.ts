import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { budget } from '../test/fixtures.ts';
import type { BudgetFile, BudgetSource } from '../types.ts';
import {
  amountAndChangeSources,
  amountSources,
  changeOf,
  changeSentence,
  changeText,
  citedSources,
  citeParts,
  findCites,
  exactOf,
  firstParenTerm,
  flowRows,
  groupRefs,
  itemOf,
  laterOnItem,
  lifeLine,
  lifeSources,
  officialTerm,
  pickWhere,
  popSource,
  sentences,
  shortSourceName,
  sourceNotes,
  splitLead,
  trendOf,
  trendPoints,
  whereClauses
} from './flowDetail.ts';
import { drillModel, POOL_ID, rootModel, type FlowModel } from './flowModel.ts';

const src = (id: string, name: string, where?: string): BudgetSource => ({ id, name, url: `https://www.mof.go.jp/${id}.pdf`, ...(where ? { where } : {}) });

describe('文を分ける', () => {
  it('「。」のあとで分ける。かっこの中の「。」では分けない', () => {
    expect(sentences('国債の利子（利子及割引料。利払費とも呼びます）。金利が上がると増えます。')).toEqual([
      '国債の利子（利子及割引料。利払費とも呼びます）。',
      '金利が上がると増えます。'
    ]);
    expect(sentences('終わりに句点がない')).toEqual(['終わりに句点がない']);
    expect(sentences('')).toEqual([]);
  });

  it('はじめの1文はいつも見せる。2文目は合わせて80字までなら見せる。のこりはたたむ', () => {
    expect(splitLead('一つ目です。二つ目です。三つ目です。')).toEqual({ lead: '一つ目です。二つ目です。', rest: '三つ目です。' });
    const long = 'あ'.repeat(76) + '。';
    expect(splitLead(long + '二つ目です。')).toEqual({ lead: long, rest: '二つ目です。' });
    expect(splitLead('一文だけ。')).toEqual({ lead: '一文だけ。', rest: '' });
    expect(splitLead('')).toEqual({ lead: '', rest: '' });
  });

  it('予算のいま：図の上には、はじめの1文だけ。のこりの文はたたむ（短い2文目も、たたむ）', () => {
    expect(lifeLine('6月5日に補正予算が成立しました。11月24日に編成が指示されました（12月4日の時点で、案はまだ出ていません）。')).toEqual({
      lead: '6月5日に補正予算が成立しました。',
      rest: '11月24日に編成が指示されました（12月4日の時点で、案はまだ出ていません）。'
    });
    expect(lifeLine('短い。短い。')).toEqual({ lead: '短い。', rest: '短い。' });
    expect(lifeLine('一文だけ。')).toEqual({ lead: '一文だけ。', rest: '' });
    expect(lifeLine(undefined)).toEqual({ lead: '', rest: '' });
    expect(lifeLine('')).toEqual({ lead: '', rest: '' });
  });

  it('項目のページ：補正予算の金額は、国の予算全体のものだと添える。金額の無い文には添えない', () => {
    expect(laterOnItem('6月5日に補正予算（+3.1兆円）が成立しました。11月24日に指示されました。')).toBe(
      '6月5日に補正予算（+3.1兆円）が成立しました。これは国の予算全体の額で、このページの金額（当初予算）には入っていません。'
    );
    expect(laterOnItem('4月7日に当初予算が成立しました。')).toBe('4月7日に当初予算が成立しました。');
    expect(laterOnItem(undefined)).toBe('');
  });

  it('資料の中の場所を「、」で分ける（かっこの中の「、」では分けない）', () => {
    expect(whereClauses('1ページ「概算」（総額・税収、公債金）、3ページ「主要経費別内訳」（金額）')).toEqual(['1ページ「概算」（総額・税収、公債金）', '3ページ「主要経費別内訳」（金額）']);
    expect(whereClauses(undefined)).toEqual([]);
  });

  it('場所のうち、はじめに当たったことばのものだけ', () => {
    const w = '11〜12ページ「比較表」（内訳の金額）、29ページ「国債費」（債務償還費）、33ページ「防衛関係費」（機関別）';
    expect(pickWhere(w, ['国債費', '内訳'])).toEqual(['29ページ「国債費」（債務償還費）']);
    expect(pickWhere(w, ['社会保障関係費', '内訳'])).toEqual(['11〜12ページ「比較表」（内訳の金額）']);
    expect(pickWhere(w, ['', 'ない'])).toEqual([]);
  });
});

describe('正式な名前', () => {
  const b: BudgetFile = {
    ...budget,
    use: [
      { id: 'social', name: '社会保障', long: '社会保障関係費', v: 2, theme: 'social', desc: '', drill: { items: [
        { id: 'p', name: '年金', v: 1, desc: '', cats: ['年金給付費'] },
        { id: 'q', name: '医療', v: 1, desc: '（医療給付費）の説明', cats: [] }
      ] } },
      { id: 'debt', name: '国債費', long: '国債費', v: 2, theme: 'debt', desc: '', drill: { items: [
        { id: 'd1', name: '元本の返済', v: 1, desc: '国債の元本を返すお金（債務償還費）。' },
        { id: 'd2', name: '利子の支払い', v: 1, desc: '利子（利子及割引料。利払費とも呼びます）。' }
      ] } },
      { id: 'defense', name: '防衛', long: '防衛関係費', v: 2, theme: 'defense', desc: '', drill: { items: [
        { id: 'f1', name: '陸上自衛隊', v: 1, desc: '（防衛関係費の機関別の内訳）', cats: ['防衛関係費'] },
        { id: 'f2', name: '海上自衛隊', v: 1, desc: '', cats: ['防衛関係費'] }
      ] } },
      { id: 'industry', name: '産業・エネルギー', long: '産業・エネルギー（食料・エネルギー・中小企業）', v: 1, theme: 'industry', desc: '' },
      { id: 'other', name: '予備費', long: '予備費', v: 1, theme: 'other', desc: '', drill: { items: [{ id: 'r', name: '予備費', v: 1, desc: '見通せない支出に備えるお金（予備費）。' }] } }
    ]
  };
  const term = (id: string, kind: 'use' | 'item', name: string): string | null => officialTerm(b, { id, kind, name });

  it('分野は主要経費の名前。名前と同じ・名前に説明を足しただけなら添えない', () => {
    expect(term('social', 'use', '社会保障')).toBe('社会保障関係費');
    expect(term('debt', 'use', '国債費')).toBeNull();
    expect(term('industry', 'use', '産業・エネルギー')).toBeNull();
    expect(term('nothing', 'use', 'x')).toBeNull();
  });

  it('内訳は、その内訳だけの主要経費。主要経費がなければ説明のはじめのかっこの名前', () => {
    expect(term('p', 'item', '年金')).toBe('年金給付費');
    expect(term('q', 'item', '医療')).toBe('医療給付費');
    expect(term('d1', 'item', '元本の返済')).toBe('債務償還費');
    expect(term('d2', 'item', '利子の支払い')).toBe('利子及割引料');
    // 名前と同じなら添えない
    expect(term('r', 'item', '予備費')).toBeNull();
  });

  it('分野のすべての内訳が同じ主要経費（防衛）なら、内訳には添えない。財源や知らない内訳にも添えない', () => {
    expect(term('f1', 'item', '陸上自衛隊')).toBeNull();
    expect(officialTerm(b, { id: 'bond', kind: 'src', name: '国債' })).toBeNull();
    expect(term('zz', 'item', 'x')).toBeNull();
  });

  it('かっこの中が長い説明なら名前とみなさない', () => {
    expect(firstParenTerm('…（防衛関係費の機関別の内訳）')).toBeNull();
    expect(firstParenTerm('かっこなし')).toBeNull();
    expect(firstParenTerm('…（地方交付税交付金）。…（ほか）')).toBe('地方交付税交付金');
  });
});

describe('出典', () => {
  const sources = [
    src('gaisan', '財務省「令和８年度一般会計歳入歳出概算」（令和7年12月26日閣議決定）', '1ページ「一般会計歳入歳出概算」（総額・税収・その他収入・公債金と伸び率）、3ページ「歳出概算主要経費別内訳」（主要経費ごとの金額と伸び率）'),
    src('point', '財務省「令和８年度予算のポイント」', '2ページ「ポイント」（公債依存度）、16ページ「歳出・歳入の構成」（税目別の内訳）'),
    src('index', '財務省「令和８年度予算」（資料の一覧）'),
    src('stat', '財務省「財政統計」第19表(2)')
  ];

  it('文の中の「…」を、名前にそれが入っている資料に当てる（全角・半角の数字はそろえる。題名がぴったりのものだけ）', () => {
    const text = '出典：財務省「令和8年度予算」（当初） ・ 推移は財務省「財政統計」などの各年度の当初予算';
    expect(citedSources(text, sources).map(s => s.id)).toEqual(['index', 'stat']);
    expect(findCites(text, sources).map(c => text.slice(c.start, c.end))).toEqual(['「令和8年度予算」', '「財政統計」']);
    // 「令和8年度予算のポイント」は「令和8年度予算」とはちがう資料
    expect(citedSources('「令和8年度予算のポイント」と「令和8年度予算のポイント」', sources).map(s => s.id)).toEqual(['point']);
    expect(citedSources('「産業・エネルギー」', sources)).toEqual([]);
  });

  it('資料の短い名前は、はじめの「…」まで。人口の資料はIDか名前でさがす', () => {
    expect(shortSourceName('財務省「令和８年度予算」（予算の編成・成立・補正・予備費使用の資料の一覧）')).toBe('財務省「令和８年度予算」');
    expect(shortSourceName('首相官邸「令和８年第１７回経済財政諮問会議」（令和8年11月24日）')).toBe('首相官邸「令和８年第１７回経済財政諮問会議」');
    expect(shortSourceName('かっこのない名前')).toBe('かっこのない名前');
    expect(shortSourceName('とじかっこ」だけ「あと')).toBe('とじかっこ」だけ「あと');
    expect(shortSourceName('')).toBe('');
    const pop = src('pop-x', '総務省統計局「人口推計」');
    expect(popSource({ ...budget, sources: [...sources, pop] })?.id).toBe('pop-x');
    expect(popSource({ ...budget, sources })).toBeNull();
    expect(popSource({ ...budget, sources: undefined })).toBeNull();
    expect(lifeSources({ ...budget, sources })).toEqual([]);
    // 予算のいまの出典は、データの fy.lifeSrc の順。sources にないIDはとばす
    expect(lifeSources({ ...budget, sources, fy: { ...budget.fy, lifeSrc: ['stat', 'nothing', 'index'] } }).map(s => s.id)).toEqual(['stat', 'index']);
  });

  it('同じ資料の出典は1つにまとめ、場所を出てきた順に並べる', () => {
    const [a, b] = sources;
    expect(groupRefs([{ source: a!, where: '1ページ' }, { source: b!, where: null }, { source: a!, where: '3ページ' }, { source: a!, where: '1ページ' }])).toEqual([
      { source: a, wheres: ['1ページ', '3ページ'] },
      { source: b, wheres: [] }
    ]);
    expect(groupRefs([])).toEqual([]);
  });

  it('文を、資料の名前のところでリンクにできるように分ける', () => {
    const parts = citeParts('出典：財務省「令和8年度予算」です', sources);
    expect(parts.map(p => [p.text, p.source?.id ?? null])).toEqual([
      ['出典：財務省', null],
      ['「令和8年度予算」', 'index'],
      ['です', null]
    ]);
    expect(citeParts('リンクなし', sources)).toEqual([{ text: 'リンクなし' }]);
    expect(citeParts('', sources)).toEqual([]);
  });
});

describe('推移', () => {
  it('推移があるのは、分野・国債・一般会計の総額だけ', () => {
    expect(trendOf(budget, { id: 'social', kind: 'use' })).toEqual(budget.use[0]!.trend);
    const withBond: BudgetFile = { ...budget, src: budget.src.map(s => (s.id === 'bond' ? { ...s, trend: [34.4, 29.6] } : s)) };
    expect(trendOf(withBond, { id: 'bond', kind: 'src' })).toEqual([34.4, 29.6]);
    expect(trendOf(budget, { id: 'consumption', kind: 'src' })).toBeNull();
    expect(trendOf(budget, { id: POOL_ID, kind: 'pool' })).toEqual(budget.fy.trend);
    expect(trendOf(budget, { id: 's-pension', kind: 'item' })).toBeNull();
  });

  it('年度と金額の書き方（ポインターの数字・図の名前・図の下の表で同じ）：金額は小数第1位まで、年度が分からない値は年度を空に', () => {
    // 年度は、見出しの「令和8年度」と同じ和暦（軸）。西暦を添えた形（full）は、ポインターの数字・図の名前・表で使う
    expect(trendPoints([32.5, 33, 39.14], [2017, 2018, 2019], '兆円')).toEqual([
      { year: '平成29年度', full: '平成29年度（2017年度）', value: '32.5兆円' },
      { year: '平成30年度', full: '平成30年度（2018年度）', value: '33.0兆円' },
      { year: '令和元年度', full: '令和元年度（2019年度）', value: '39.1兆円' }
    ]);
    // 数が年度の数と合わないときは、いちばん新しい年度からそろえる（図と同じ）
    expect(trendPoints([1, 2], [2025], '兆円')).toEqual([
      { year: '', full: '', value: '1.0兆円' },
      { year: '令和7年度', full: '令和7年度（2025年度）', value: '2.0兆円' }
    ]);
    expect(trendPoints([2.1, 2.2], [2023, 2024, 2025, 2026], '兆円').map(p => p.year)).toEqual(['令和7年度', '令和8年度']);
    expect(trendPoints([], [2025], '兆円')).toEqual([]);
  });
});

describe('前年度からの増減の書き方', () => {
  it('億円に四捨五入して符号を付ける。1兆円をこえたら兆と億で書く。率は小数第1位', () => {
    expect(changeText({ sen: 315286304, rate: 3.637 })).toEqual({ dir: 'up', amount: '+3,153億円', rate: '+3.6%', word: '増' });
    expect(changeText({ sen: -10988797, rate: -1.355 })).toEqual({ dir: 'down', amount: '−110億円', rate: '−1.4%', word: '減' });
    expect(changeText({ sen: 7111401787, rate: 6.17 })).toMatchObject({ amount: '+7兆1,114億円', rate: '+6.2%' });
    expect(changeText({ sen: 3057904638, rate: 10.84 }).amount).toBe('+3兆579億円');
    expect(changeText({ sen: 2000000000, rate: 1 }).amount).toBe('+2兆円');
    // 0.5億円は0から遠い方へ
    expect(changeText({ sen: 50000, rate: 1 }).amount).toBe('+1億円');
    expect(changeText({ sen: -50000, rate: -1 }).amount).toBe('−1億円');
  });

  it('1億円に満たない差、0.05%に満たない率は「未満」と書く。差がないとき、前年度が0のとき', () => {
    expect(changeText({ sen: 30000, rate: 0.01 })).toEqual({ dir: 'up', amount: '+1億円未満', rate: '0.1%未満', word: '増' });
    expect(changeText({ sen: -783000, rate: -0.031 })).toEqual({ dir: 'down', amount: '−8億円', rate: '0.1%未満', word: '減' });
    expect(changeText({ sen: 0, rate: 0 })).toEqual({ dir: 'flat', amount: '増減なし', rate: null, word: '増減なし' });
    expect(changeText({ sen: 73325400, rate: null })).toEqual({ dir: 'up', amount: '+733億円', rate: null, word: '増' });
    expect(changeSentence({ sen: 315286304, rate: 3.637 })).toBe('3,153億円の増（+3.6%）');
    expect(changeSentence({ sen: -12956645, rate: -20.81 })).toBe('130億円の減（−20.8%）');
    expect(changeSentence({ sen: 0, rate: 0 })).toBe('増減なし');
    expect(changeSentence({ sen: 100000, rate: null })).toBe('1億円の増');
  });
});

describe('表', () => {
  it('全体の表：図と同じ順に1項目1行。割合は全体の中。横棒は表の中でいちばん大きい項目（一般会計）に対する長さ', () => {
    const rows = flowRows(budget, rootModel(budget));
    expect(rows.map(r => r.node.id)).toEqual([...budget.src.map(s => s.id), POOL_ID, ...budget.use.map(u => u.id)]);
    expect(rows.find(r => r.node.id === POOL_ID)?.share).toBeCloseTo(1, 9);
    expect(rows.every(r => r.inGroup === null)).toBe(true);
    expect(rows.find(r => r.node.id === POOL_ID)?.bar).toBe(1);
    expect(rows.find(r => r.node.id === 'social')?.bar).toBeCloseTo(budget.use[0]!.v / budget.fy.total, 9);
    // 前年度からの増減は、正確な金額（exact）があるときだけ。推移の丸めた値からは出さない（このテストのデータには exact がない）
    expect(rows.every(r => r.change === null)).toBe(true);
  });

  it('前年度からの増減は、正確な金額の差だけ。行の出典に、増減の資料を足す（同じ資料なら表の番号は1つ）', () => {
    const yosetsu = src('yosetsu', '財務省「予算の説明」', '11ページ「比較表」');
    const b: BudgetFile = {
      ...budget,
      sources: [yosetsu],
      fy: { ...budget.fy, exact: { oku: 1223092.47035, okuPrev: 1151978.45248, src: 'yosetsu', where: '11ページ「計」の行' } },
      use: budget.use.map((u, i) => (i === 0 ? { ...u, exact: { oku: 390558.88714, okuPrev: 382938.27507, src: 'yosetsu', where: '11ページ' } } : u))
    };
    const rows = flowRows(b, rootModel(b));
    const social = rows.find(r => r.node.id === 'social')!;
    expect(social.change?.sen).toBe(762061207);
    expect(social.change?.rate).toBeCloseTo((762061207 / 38293827507) * 100, 9);
    expect(social.sources.map(s => s.where)).toEqual(['前年度との比較：11ページ']);
    expect(groupRefs(social.sources).map(g => g.source.id)).toEqual(['yosetsu']);
    expect(rows.find(r => r.node.id === POOL_ID)?.change?.sen).toBe(7111401787);
    // 推移があっても、exact のない項目は増減を持たない
    expect(rows.find(r => r.node.id === 'debt')?.change).toBeNull();
    expect(exactOf(b, { id: 'nothing', kind: 'item' })).toBeNull();
    expect(amountAndChangeSources(b, { id: 'debt', kind: 'use' })).toEqual([]);
  });

  it('内訳の表：分野と内訳。分野の中の割合を持ち、分野は 100%。横棒は分野に対する長さ', () => {
    const rows = flowRows(budget, drillModel(budget, 'social')!);
    expect(rows[0]).toMatchObject({ group: '分野', inGroup: 1, bar: 1 });
    expect(rows.slice(1).map(r => r.group)).toEqual(Array(7).fill('内訳'));
    expect(rows.find(r => r.node.id === 's-pension')?.inGroup).toBeCloseTo(13.9 / 39.06, 9);
    expect(rows.find(r => r.node.id === 's-pension')?.bar).toBeCloseTo(13.9 / 39.06, 9);
  });

  it('横棒：金額が0や負なら長さ0。項目がなければ空', () => {
    const m: FlowModel = { key: 'x', cols: [{ title: 'A', nodes: [{ id: 'a', name: 'a', v: 0, words: { num: '0', unit: '億円' }, kind: 'use' }, { id: 'b', name: 'b', v: -1, words: { num: '−1.0', unit: '兆円' }, kind: 'use' }] }] };
    expect(flowRows(budget, m).map(r => r.bar)).toEqual([0, 0]);
    expect(flowRows(budget, { key: 'x', cols: [] })).toEqual([]);
  });

  it('表の下の資料は、はじめに出てきた順に番号をふる（人口の資料などは、そのあとに足す）', () => {
    const a = src('a', 'A');
    const b = src('b', 'B');
    const pop = src('pop', '人口推計');
    const row = (id: string, ...ss: BudgetSource[]) => ({ node: { id, name: id, v: 1, words: { num: '1.0', unit: '兆円' }, kind: 'use' as const }, group: 'g', share: 0, inGroup: null, bar: 0, change: null, sources: ss.map(s => ({ source: s, where: null })) });
    const { notes, numberOf } = sourceNotes([row('x', b), row('y', a, b), row('z')], [pop, a]);
    expect(notes.map(n => n.id)).toEqual(['b', 'a', 'pop']);
    expect(numberOf('b')).toBe(1);
    expect(numberOf('a')).toBe(2);
    expect(numberOf('pop')).toBe(3);
    expect(numberOf('none')).toBe(0);
  });

  it('内訳のデータ', () => {
    expect(itemOf(budget, 'f-equip')?.name).toBe('装備品の購入・開発');
    expect(itemOf(budget, 'social')).toBeNull();
  });
});

describe('実際のデータ（yukue/data/budget/fy2026.json）の出典', () => {
  const file = fileURLToPath(new URL('../../../data/budget/fy2026.json', import.meta.url));
  const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

  it.skipIf(!real)('どの項目にも、資料（https）と資料の中の場所がある', () => {
    const b = real!;
    const nodes = [...rootModel(b).cols.flatMap(c => c.nodes), ...b.use.flatMap(u => drillModel(b, u.id)?.cols[1]?.nodes ?? [])];
    for (const n of nodes) {
      const refs = amountSources(b, n);
      expect(refs.length, n.id).toBeGreaterThan(0);
      for (const r of refs) {
        expect(r.source.url, n.id).toMatch(/^https:\/\//);
        expect(r.where, n.id).toBeTruthy();
      }
    }
  });

  it.skipIf(!real)('場所は、その項目に当たる部分だけ（国債費は29ページ、防衛は33〜35ページ、ほかの内訳は主要経費別の比較表、税は税目別、国債は公債金）', () => {
    const b = real!;
    const where = (id: string, kind: 'use' | 'item' | 'src' | 'pool'): string[] => amountSources(b, { id, kind }).map(r => `${r.source.id}:${r.where}`);
    const p1 = 'mof-gaisan:1ページ「一般会計歳入歳出概算」（総額・税収・その他収入・公債金と伸び率）';
    expect(where('d-interest', 'item')).toEqual(['mof-yosetsu:29ページ「国債費」（債務償還費・利子及割引料・国債事務取扱費）']);
    expect(where('f-gsdf', 'item')).toEqual(['mof-yosetsu:33〜35ページと37ページ「防衛関係費」（防衛本省の機関別内訳、地方防衛局、防衛装備庁）']);
    expect(where('s-pension', 'item')).toEqual(['mof-yosetsu:11〜12ページ「歳出予算主要経費別対前年度比較表」（内訳の金額）']);
    expect(where('l-tax', 'item')).toEqual(['mof-yosetsu:11〜12ページ「歳出予算主要経費別対前年度比較表」（内訳の金額）']);
    expect(where('social', 'use')).toEqual(['mof-gaisan:3ページ「歳出概算主要経費別内訳」（主要経費ごとの金額と伸び率）']);
    expect(where('consumption', 'src')).toEqual(['mof-point:16ページ「令和８年度一般会計予算 歳出・歳入の構成」（税目別の内訳）', 'mof-yosetsu:57ページ「租税及印紙収入」（税目別の内訳）']);
    expect(where('bond', 'src')).toEqual([p1]);
    expect(where(POOL_ID, 'pool')).toEqual([p1]);
    expect(where('otherrev', 'src')).toEqual([p1]);
  });

  it.skipIf(!real)('税目ごとの税は、税目別の表がある資料だけ（税収の合計しかない歳入歳出概算は出さない）。国債は公債金のある資料だけ', () => {
    const b = real!;
    const where = (id: string): string[] => amountSources(b, { id, kind: 'src' }).map(r => `${r.source.id}:${r.where}`);
    for (const id of ['consumption', 'income', 'corp', 'othertax']) {
      expect(where(id), id).toEqual([
        'mof-point:16ページ「令和８年度一般会計予算 歳出・歳入の構成」（税目別の内訳）',
        'mof-yosetsu:57ページ「租税及印紙収入」（税目別の内訳）'
      ]);
    }
    expect(where('bond')).toEqual(['mof-gaisan:1ページ「一般会計歳入歳出概算」（総額・税収・その他収入・公債金と伸び率）']);
  });

  it.skipIf(!real)('1人あたりの人口の資料と、予算のいまの出典（成立と補正は財務省、第2次補正の指示は首相官邸）', () => {
    const b = real!;
    expect(popSource(b)?.url).toBe('https://www.stat.go.jp/data/jinsui/new.html');
    expect(lifeSources(b).map(s => s.id)).toEqual(['mof-fy2026', 'mof-hosei1-frame', 'kantei-1124']);
    expect(lifeSources(b).map(s => shortSourceName(s.name))).toEqual([
      '財務省「令和８年度予算」',
      '財務省「令和８年度一般会計補正予算（第１号）フレーム」',
      '首相官邸「令和８年第１７回経済財政諮問会議」'
    ]);
    // lifeNote が言っていること（6月5日の補正、11月24日の指示）が、その資料の場所の説明にある
    expect(b.fy.lifeNote).toContain('6月5日');
    expect(b.fy.lifeNote).toContain('11月24日');
    expect(lifeSources(b).find(s => s.id === 'kantei-1124')?.where).toContain('第２次補正予算');
  });

  it.skipIf(!real)('前年度からの増減を推移から計算しない理由：推移（0.1兆円に丸めた値）の差は、公表の増減とずれる', () => {
    // 公表の億円の値（yukue/docs/budget-sources.md「もとの億円の値」の2025・2026年度）
    const exact: Record<string, [number, number]> = { bond: [286471, 295840], edu: [56560, 60406], other: [71611, 77241] };
    const series = (id: string): readonly number[] => (id === 'bond' ? b().src.find(s => s.id === id)!.trend! : b().use.find(u => u.id === id)!.trend!);
    const b = () => real!;
    for (const [id, [prev, cur]] of Object.entries(exact)) {
      const t = series(id);
      const fromSeries = Math.round((t[t.length - 1]! - t[t.length - 2]!) * 10) / 10;
      const published = Math.round((cur - prev) / 1000) / 10;
      expect(fromSeries, id).not.toBe(published);
    }
    expect(Math.round((295840 - 286471) / 1000) / 10).toBe(0.9);
    expect(Math.round((60406 - 56560) / 1000) / 10).toBe(0.4);
    expect(Math.round((77241 - 71611) / 1000) / 10).toBe(0.6);
  });

  it.skipIf(!real)('前年度からの増減：画面に出す増減は、どれも資料の増減と同じ（すべての項目にある）', () => {
    const b = real!;
    // 資料に印刷された増減（億円）と伸率（%）。歳入歳出概算 1ページ・3ページの「比較増△減額」と「伸率」
    const gaisan: Record<string, [number, number]> = {
      [POOL_ID]: [71114, 6.2], bond: [9369, 3.3], otherrev: [2585, 3.0],
      social: [7621, 2.0], edu: [3846, 6.8], debt: [30579, 10.8], local: [20050, 10.6], defense: [3153, 3.6], infra: [220, 0.4],
      'o-pension': [-130, -20.8], 'o-oda': [58, 1.1], 'n-sme': [5, 0.3], 'n-energy': [-110, -1.4], 'n-food': [120, 1.0],
      'o-admin': [3097, 5.3], 'o-reserve': [2605, 35.2], 'e-science': [156, 1.1]
    };
    // 予算及び財政投融資計画の説明 57ページの「前年度予算額に対する増△減収見込額」（億円。括弧の中の当初予算に対する値）。その他の税は合計 59,160 から3つの税を引いた値
    const tax: Record<string, number> = { consumption: 17800, income: 26590, corp: 14510, othertax: 59160 - 26590 - 14510 - 17800 };
    // 同じ資料 11〜12ページの比較表の「比較増△減（当初）」（千円）。いくつかの行をまとめた分野は、その行の合計
    const sen: Record<string, number> = {
      's-pension': 209521509, 's-medical': 352689262, 's-welfare': 200195299, 's-care': 53210283, 's-child': 12219346, 's-health': -65638441, 's-work': -136051,
      'e-support': 275635272, 'e-teacher': 90864000, 'e-science': 15629030, 'e-loan': 4825913, 'e-facility': -2327936,
      'l-tax': 1382961497, 'l-special': 622000000,
      'i-road': 6264000, 'i-grant': -21754000, 'i-river': 5204000, 'i-city': 1986000, 'i-agri': 5669000, 'i-port': 4367000, 'i-water': 22097000, 'i-promo': -3942000, 'i-disaster': 2109000,
      'n-food': 12003524, 'n-energy': -10988797, 'n-sme': 492188,
      'o-admin': 309701129, 'o-reserve': 260517312, 'o-oda': 5793151, 'o-pension': -12956645,
      industry: 12003524 - 10988797 + 492188, other: 309701129 + 260517312 + 5793151 - 12956645
    };
    // 同じ資料 29ページ（国債費）と34〜35ページ（防衛関係費）の今年度と、7年度の欄の括弧の中の当初予算（百万円）。この表には増減の欄がない
    const man: Record<string, [number, number]> = {
      'd-principal': [18208620, 17669333], 'd-interest': [13037146, 10522976], 'd-admin': [30014, 25567],
      'f-gsdf': [2490560, 2491343], 'f-msdf': [2345695, 2332012], 'f-asdf': [1864623, 1943423], 'f-hq': [933330, 920859], 'f-atla': [893091, 624788],
      'f-joint': [192922, 121964], 'f-intel': [181691, 147613], 'f-local': [23333, 22703],
      'f-school': [22444 + 33060 + 2837 + 737 + 20, 27987 + 32829 + 2813 + 705 + 17]
    };
    const okuOfPrinted = (id: string): number => {
      if (id in tax) return tax[id]!;
      if (id in sen) return Math.sign(sen[id]!) * Math.round(Math.abs(sen[id]!) / 1e5);
      if (id in man) return Math.round((man[id]![0] - man[id]![1]) / 100);
      return gaisan[id]![0];
    };
    const show = (oku: number): string => changeText({ sen: oku * 1e5, rate: 1 }).amount;
    const nodes = [...rootModel(b).cols.flatMap(c => c.nodes), ...b.use.flatMap(u => drillModel(b, u.id)?.cols[1]?.nodes ?? [])];
    expect(nodes).toHaveLength(1 + b.src.length + b.use.length + b.use.reduce((a, u) => a + (u.drill?.items.length ?? 0), 0));
    for (const n of nodes) {
      const c = changeOf(b, n);
      expect(c, n.id).not.toBeNull();
      const t = changeText(c!);
      expect(t.amount, n.id).toBe(show(okuOfPrinted(n.id)));
      // 歳入歳出概算に同じ行がある項目は、億円の増減も伸率も、資料に印刷された値と同じ
      if (n.id in gaisan) {
        expect(t.amount, n.id).toBe(show(gaisan[n.id]![0]));
        const r = gaisan[n.id]![1];
        expect(t.rate, n.id).toBe(`${r < 0 ? '−' : '+'}${Math.abs(r).toFixed(1)}%`);
      }
      // 千円の比較表の行は、千円の単位までぴったり同じ
      if (n.id in sen) expect(c!.sen, n.id).toBe(sen[n.id]);
      // 増減の資料は、予算及び財政投融資計画の説明。場所はページと表の名前
      expect(c!.source?.id, n.id).toBe('mof-yosetsu');
      expect(c!.where, n.id).toMatch(/^\d+(〜\d+)?ページ「/);
    }
    // 兆円の推移の最後の2つの差（0.1兆円単位）とは、ずれる項目がある（だから推移からは出さない）
    const debt = changeOf(b, { id: 'debt', kind: 'use' })!;
    expect(changeText(debt).amount).toBe('+3兆579億円');
  });

  it.skipIf(!real)('図の下や説明の欄に出す文に、「サンプル」ということばがない', () => {
    const fy = real!.fy;
    for (const t of [fy.capRoot, fy.capDrill, fy.srcShort, fy.srcDrill, fy.srcChip, fy.dataNote, fy.poolDesc, fy.lifeNote]) expect(t).not.toMatch(/サンプル|sample/i);
    // 出典の文に出てくる資料の名前は、どれも sources にある
    expect(citedSources(fy.capRoot, real!.sources ?? []).map(s => s.id)).toEqual(['mof-gaisan', 'mof-point']);
    expect(citedSources(fy.srcDrill, real!.sources ?? []).map(s => s.id)).toEqual(['mof-yosetsu']);
    expect(citedSources(fy.srcShort, real!.sources ?? []).map(s => s.id)).toEqual(['mof-fy2026', 'mof-stat19']);
    expect(citedSources(fy.srcChip, real!.sources ?? []).map(s => s.id)).toEqual(['mof-fy2026']);
  });
});
