import { describe, expect, it } from 'vitest';
import type { RsCorp, RsMinistry, RsProjectLite } from '../types.ts';
import {
  arrivalLimit,
  accountKind,
  barMax,
  barPct,
  catsLine,
  catsNote,
  compareWithBudget,
  corpIdOf,
  corpRows,
  earlierLimit,
  filterCorps,
  filterProjects,
  partOfCorpNumber,
  fmtChange,
  fmtYenChange,
  hasConditions,
  LIST_WINDOW,
  type ListMark,
  listMarkOf,
  listMarkStale,
  listWindow,
  ministryNames,
  orderLine,
  parseProjectsArg,
  projectWords,
  sortSay,
  projectIdOf,
  projectMarks,
  projectRows,
  projectsArg,
  projectsOfCats,
  rankCategories,
  rankMinistries,
  rateBar,
  rateGroup,
  requestChange,
  sortProjects,
  specialNote,
  sumProjects,
  windowLabel,
  withListMark,
  yearsRun
} from './projects.ts';
import { dayText, fyLabel } from './dates.ts';
import { withPlace } from './scrollMemory.ts';
import { parseQuery } from './search/engine.ts';

const lite = (id: string, over: Partial<RsProjectLite> = {}): RsProjectLite => ({
  id,
  n: '事業' + id,
  m: 'm01',
  c: 'その他の事項経費',
  b: 100,
  g: 100,
  e: 90,
  r: 90,
  q: 100,
  ...over
});

describe('さがす条件と URL', () => {
  it('何も無ければ、事業のタブ・予算の大きい順', () => {
    expect(parseProjectsArg('')).toEqual({ q: '', m: '', c: '', tab: 'projects', sort: 'budget' });
  });

  it('書いた条件を、そのまま読み戻せる（& や = や日本語が入っても）', () => {
    const q = { q: '研究 & 開発=1 ', m: 'm24', c: '医療給付費', tab: 'payees' as const, sort: 'rate' as const };
    expect(parseProjectsArg(projectsArg(q))).toEqual(q);
  });

  it('既定の値と空の値は書かない。並びは q・m・c・tab・sort', () => {
    expect(projectsArg({ q: '', m: '', c: '', tab: 'projects', sort: 'budget' })).toBe('');
    expect(projectsArg({ c: '医療給付費' })).toBe('c=' + encodeURIComponent('医療給付費').replace(/%20/g, '+'));
    expect(projectsArg({ sort: 'request', m: 'm24', q: 'a' })).toBe('q=a&m=m24&sort=request');
  });

  it('知らないタブや並べ方は、既定にもどす', () => {
    expect(parseProjectsArg('tab=xyz&sort=abc')).toMatchObject({ tab: 'projects', sort: 'budget' });
  });

  it('% の形がこわれていても止まらない', () => {
    expect(() => parseProjectsArg('q=%E3%81')).not.toThrow();
  });

  it('条件があるか：空白だけのことばは条件にしない。並べ方とタブは条件ではない', () => {
    expect(hasConditions({ q: '  ', m: '', c: '' })).toBe(false);
    expect(hasConditions({ q: 'a', m: '', c: '' })).toBe(true);
    expect(hasConditions({ q: '', m: 'm01', c: '' })).toBe(true);
    expect(hasConditions({ q: '', m: '', c: '医療給付費' })).toBe(true);
  });
});

describe('事業の絞り込み', () => {
  const rows = projectRows([
    lite('000001', { n: '保険給付に必要な経費\n（年金特別会計　厚生年金勘定）', m: 'm24', c: '年金給付費' }),
    lite('000002', { n: 'デジタル基盤の整備', m: 'm10' }),
    lite('', { n: '' }),
    lite('000003', { n: 'ＩＴ人材の育成', m: 'm10', c: '科学技術振興費' })
  ], new Map([['m24', '厚生労働省'], ['m10', 'デジタル庁']]));
  const ids = (words: string): string[] => filterProjects(rows, { q: parseQuery(words), m: '', c: '' }).map(r => r.p.id);

  it('場所を空けるための空の項目は除き、名前は改行や全角の空白をそろえる', () => {
    expect(rows.map(r => r.p.id)).toEqual(['000001', '000002', '000003']);
    expect(rows[0]?.name).toBe('保険給付に必要な経費 （年金特別会計 厚生年金勘定）');
  });

  it('ことばは全角・半角、大文字・小文字、カタカナ・ひらがなを気にしない。すべてのことばを含むものだけ', () => {
    expect(filterProjects(rows, { q: parseQuery('it'), m: '', c: '' }).map(r => r.p.id)).toEqual(['000003']);
    expect(filterProjects(rows, { q: parseQuery('年金 厚生'), m: '', c: '' }).map(r => r.p.id)).toEqual(['000001']);
    expect(filterProjects(rows, { q: parseQuery('年金 デジタル'), m: '', c: '' })).toEqual([]);
  });

  it('予算事業ID でもさがせる。IDの一部や、ほかのことばと並べた数字は、IDに当てない（なぜ当たったか分からない行を出さない）', () => {
    expect(ids('000002')).toEqual(['000002']);
    expect(ids('００００02')).toEqual(['000002']);
    for (const w of ['2', '00000', '0000021', '2 デジタル', '000002 デジタル']) expect(ids(w), w).toEqual([]);
  });

  it('府省と主要経費の名前でもさがせる（どの欄に含まれていてもよい）', () => {
    expect(ids('厚生労働省')).toEqual(['000001']);
    expect(ids('デジタル庁')).toEqual(['000002', '000003']);
    expect(ids('科学技術')).toEqual(['000003']);
    expect(ids('デジタル庁 人材')).toEqual(['000003']);
    // 欄をまたいだことばは、つながっていない
    expect(ids('育成デジタル庁')).toEqual([]);
  });

  it('終わりの長音は、あってもなくても同じ（「さがす」と同じ決まり）', () => {
    const list = projectRows([lite('000011', { n: 'モニタリングの強化' }), lite('000012', { n: '大気モニタ' }), lite('000013', { n: 'データの整備' })]);
    const of = (words: string): string[] => filterProjects(list, { q: parseQuery(words), m: '', c: '' }).map(r => r.p.id);
    expect(of('モニター')).toEqual(['000011', '000012']);
    expect(of('データー')).toEqual(['000013']);
  });

  it('府省と主要経費（先頭の区分）で絞る', () => {
    expect(filterProjects(rows, { q: parseQuery(''), m: 'm10', c: '' }).map(r => r.p.id)).toEqual(['000002', '000003']);
    expect(filterProjects(rows, { q: parseQuery(''), m: 'm10', c: '科学技術振興費' }).map(r => r.p.id)).toEqual(['000003']);
    expect(filterProjects(rows, { q: parseQuery(''), m: 'm99', c: '' })).toEqual([]);
  });

  it('合計：一般会計と、特別会計（b − g）', () => {
    const s = sumProjects(projectRows([lite('1', { b: 300, g: 100 }), lite('2', { b: 50, g: 50 }), lite('3', { b: 0, g: 0 })]));
    expect(s).toEqual({ count: 3, general: 150, special: 200 });
    expect(sumProjects([])).toEqual({ count: 0, general: 0, special: 0 });
  });
});

describe('並べ方（数の無い事業はうしろ）', () => {
  const rows = projectRows([
    lite('000001', { b: 100, r: 80, q: 150 }),
    lite('000002', { b: 500, r: null, q: null }),
    lite('000003', { b: 0, r: 10, q: 300 }),
    lite('000004', { b: 500, r: 95, q: 400 }),
    lite('000005', { b: 20, r: 0, q: 20 })
  ]);
  const ids = (sort: 'budget' | 'rate' | 'request') => sortProjects(rows, sort).map(r => r.p.id);

  it('予算の大きい順。同じ額なら ID の順', () => {
    expect(ids('budget')).toEqual(['000002', '000004', '000001', '000005', '000003']);
  });

  it('執行率の低い順。執行率の無い事業はいちばんうしろ', () => {
    expect(ids('rate')).toEqual(['000005', '000003', '000001', '000004', '000002']);
  });

  it('執行率の低い順：シートの数字が合わない事業（執行率100%超）は、その数で順位を付けず、合う執行率のあと・記載なしの前に、当初予算の大きい順', () => {
    // 006511 の形（77,644.3%）と、少しだけ超える形（106.3%）。ちょうど100.0%は合うものとして並べる
    const mixed = projectRows([
      lite('000011', { b: 30, r: 77644.3 }),
      lite('000012', { b: 300, r: 106.3 }),
      lite('000013', { b: 10, r: 100 }),
      lite('000014', { b: 50, r: null }),
      lite('000015', { b: 20, r: 3.5 }),
      lite('000016', { b: 30, r: 106.3 })
    ]);
    expect(sortProjects(mixed, 'rate').map(r => r.p.id)).toEqual(['000015', '000013', '000012', '000011', '000016', '000014']);
    expect([rateGroup(3.5), rateGroup(100), rateGroup(100.1), rateGroup(77644.3), rateGroup(null)]).toEqual([0, 0, 1, 1, 2]);
  });

  it('来年度の要求が増える金額の大きい順。今年度0からの要求も増加。要求の無い事業はうしろ。減るものは増えないものよりうしろ', () => {
    // 000003: +300、000001: +50、000005: ±0、000004: −100、000002: 記載なし
    expect(ids('request')).toEqual(['000003', '000001', '000005', '000004', '000002']);
  });

  it('もとの並びは変えない', () => {
    sortProjects(rows, 'rate');
    expect(rows.map(r => r.p.id)).toEqual(['000001', '000002', '000003', '000004', '000005']);
  });

  it('要求の変わり方', () => {
    expect(requestChange({ b: 100, q: 150 })).toEqual({ diff: 50, pct: 50 });
    expect(requestChange({ b: 0, q: 30 })).toEqual({ diff: 30, pct: null });
    expect(requestChange({ b: 100, q: null })).toBeNull();
  });
});

describe('行の小さな印', () => {
  it('特別会計だけ・執行率が低い・要求が大きく増える', () => {
    expect(projectMarks(lite('1', { b: 100, g: 0, r: 49.9, q: 150 }))).toEqual({ specialOnly: true, lowRate: 49.9, growth: 50, requestOnly: false });
    expect(projectMarks(lite('2', { b: 100, g: 100, r: 50, q: 149 }))).toEqual({ specialOnly: false, lowRate: null, growth: null, requestOnly: false });
  });

  it('予算が0の事業は「特別会計だけ」にしない。今年度0で要求があれば、それを印にする', () => {
    expect(projectMarks(lite('3', { b: 0, g: 0, r: null, q: 10 }))).toEqual({ specialOnly: false, lowRate: null, growth: null, requestOnly: true });
    expect(projectMarks(lite('4', { b: 0, g: 0, r: null, q: null })).requestOnly).toBe(false);
  });
});

describe('府省・主要経費の順位と横棒', () => {
  const m = (id: string, general: number, special: number): RsMinistry => ({ id, name: id, projects: 1, general, special, exec: 0 });

  it('府省は一般会計＋特別会計の大きい順', () => {
    expect(rankMinistries([m('m01', 10, 0), m('m02', 1, 30), m('m03', 20, 0)]).map(r => [r.m.id, r.total])).toEqual([
      ['m02', 31],
      ['m03', 20],
      ['m01', 10]
    ]);
  });

  it('主要経費は一般会計の大きい順', () => {
    const cats = [
      { name: 'a', budget: 1, projects: 1, by: {} },
      { name: 'b', budget: 3, projects: 1, by: {} }
    ];
    expect(rankCategories(cats).map(c => c.name)).toEqual(['b', 'a']);
  });

  it('線の長さ：0〜100 に収め、金額のとおり（いちばん短い長さを決めたときだけ、残す）。0 と最大0は描かない', () => {
    expect(barPct(50, 100)).toBe(50);
    expect(barPct(200, 100)).toBe(100);
    expect(barPct(1, 1e6)).toBeCloseTo(0.0001, 10);
    expect(barPct(0, 100)).toBe(0);
    expect(barPct(10, 0)).toBe(0);
    expect(barPct(Number.NaN, 10)).toBe(0);
  });

  it('執行率の順の横棒：0〜100%の決まった目盛り（使った割合と使わなかった割合）。100%超は割合として描かず、記載が無ければ出さない', () => {
    expect(rateBar(0)).toEqual({ used: 0, unused: 100 });
    expect(rateBar(12.5)).toEqual({ used: 12.5, unused: 87.5 });
    expect(rateBar(100)).toEqual({ used: 100, unused: 0 });
    // 予算の大きさに依らない（同じ執行率なら、どの行でも同じ長さ。並べた全部の目盛りを取る必要もない）
    expect(rateBar(50)).toEqual(rateBar(50));
    // シートの数字が合わない（使えたお金より多く使ったと書かれている）：事業の画面と同じく、割合としては描かない
    expect(rateBar(100.1)).toBe('over');
    expect(rateBar(1843)).toBe('over');
    expect(rateBar(null)).toBeNull();
    expect(rateBar(undefined)).toBeNull();
    expect(rateBar(Number.NaN)).toBeNull();
    // 負の記載は0として
    expect(rateBar(-3)).toEqual({ used: 0, unused: 100 });
  });

  it('府省名の全角の空白をそろえる', () => {
    expect(ministryNames({ ministries: [m('m31', 0, 0)].map(x => ({ ...x, name: '国土交通省　気象庁' })) }).get('m31')).toBe('国土交通省 気象庁');
  });
});

describe('主要経費ごとの大きな事業', () => {
  const rows = projectRows([
    lite('000001', { c: '医療給付費', g: 10, b: 10 }),
    lite('000002', { c: '医療給付費', g: 0, b: 999 }),
    lite('000003', { c: '介護給付費', g: 30, b: 30 }),
    lite('000004', { c: '医療給付費', g: 20, b: 50 }),
    lite('000005', { c: '防衛関係費', g: 99, b: 99 }),
    lite('000006', { c: '医療給付費', g: 0, b: 0 })
  ]);

  it('当初予算（一般会計と特別会計の合計）の大きい順に limit 件。特別会計だけの事業も並べる。当初予算0の事業は並べないが、数には入れる', () => {
    const s = projectsOfCats(rows, ['医療給付費', '介護給付費'], 2);
    expect(s.top.map(r => r.p.id)).toEqual(['000002', '000004']);
    expect(projectsOfCats(rows, ['医療給付費', '介護給付費'], 5).top.map(r => r.p.id)).toEqual(['000002', '000004', '000003', '000001']);
    expect(s.count).toBe(5);
    expect(s.general).toBe(60);
    expect(s.budget).toBe(1089);
    expect(s.perCat).toEqual([
      { name: '医療給付費', count: 4 },
      { name: '介護給付費', count: 1 }
    ]);
  });

  it('同じ当初予算なら ID の順', () => {
    const tie = projectRows([lite('000012', { c: 'X', b: 5, g: 5 }), lite('000011', { c: 'X', b: 5, g: 1 })]);
    expect(projectsOfCats(tie, ['X'], 5).top.map(r => r.p.id)).toEqual(['000011', '000012']);
  });

  it('特別会計だけの事業と、一部を特別会計から払う事業の数と金額を返す', () => {
    const s = projectsOfCats(rows, ['医療給付費', '介護給付費'], 2);
    expect(s.specialOnly).toEqual({ count: 1, budget: 999 });
    expect(s.partSpecial).toEqual({ count: 1, special: 30 });
    expect(projectsOfCats(rows, ['介護給付費'], 5).specialOnly).toEqual({ count: 0, budget: 0 });
    expect(projectsOfCats(rows, ['介護給付費'], 5).partSpecial).toEqual({ count: 0, special: 0 });
    // 当初予算も0の事業は「特別会計だけ」に数えない
    expect(projectsOfCats(projectRows([lite('000009', { c: '年金給付費', g: 0, b: 0 })]), ['年金給付費'], 5).specialOnly).toEqual({ count: 0, budget: 0 });
  });

  it('事業がどの会計から払うか', () => {
    expect(accountKind({ b: 10, g: 10 })).toBe('general');
    expect(accountKind({ b: 50, g: 20 })).toBe('part');
    expect(accountKind({ b: 999, g: 0 })).toBe('special');
    expect(accountKind({ b: 0, g: 0 })).toBe('none');
    // 記載の食いちがいで一般会計が合計より大きくても、一般会計だけとして扱う
    expect(accountKind({ b: 10, g: 12 })).toBe('general');
  });

  it('当たる区分が無い・空の一覧・同じ区分の重なり', () => {
    expect(projectsOfCats(rows, ['存在しない'], 5)).toEqual({
      top: [],
      count: 0,
      general: 0,
      budget: 0,
      perCat: [{ name: '存在しない', count: 0 }],
      specialOnly: { count: 0, budget: 0 },
      partSpecial: { count: 0, special: 0 }
    });
    expect(projectsOfCats([], ['医療給付費'], 5).count).toBe(0);
    expect(projectsOfCats(rows, ['医療給付費', '医療給付費', ''], 5).perCat).toEqual([{ name: '医療給付費', count: 4 }]);
    expect(projectsOfCats(rows, ['医療給付費'], 0).top).toEqual([]);
  });

  it('予算の資料の金額（0.01兆円に丸めた値）と、レビューのシートの一般会計の合計をくらべる', () => {
    // 介護：37,466億円と 3.78兆円は 1% の内
    expect(compareWithBudget(37_466e8, 3.78e12)).toBe('close');
    // 奨学金：1,215億円と 0.12兆円は、丸めの幅（50億円）の内
    expect(compareWithBudget(1_215e8, 0.12e12)).toBe('close');
    expect(compareWithBudget(1_251e8, 0.12e12)).toBe('apart');
    // 道路：17,856億円と 1.68兆円、年金：7,192億円と 13.9兆円は合わない
    expect(compareWithBudget(17_856e8, 1.68e12)).toBe('apart');
    expect(compareWithBudget(7_192e8, 13.9e12)).toBe('apart');
    // 金額が分からないときは、くらべない
    expect(compareWithBudget(100, null)).toBeNull();
    expect(compareWithBudget(100, 0)).toBeNull();
    expect(compareWithBudget(Number.NaN, 1e12)).toBeNull();
  });

  it('上に置く1行は、区分の名前と、合うかどうか（数で決める）', () => {
    const close = catsNote(['介護給付費'], { general: 37_466e8, count: 3 }, 3.78);
    expect(close).toBe(
      '行政事業レビューのシートで、主要経費「介護給付費」に入れられている事業です。予算の資料とは数え方がちがいますが、一般会計の分を足すと 3.75兆円 で、予算の資料の 3.8兆円 とほぼ同じです。'
    );
    const apart = catsNote(['年金給付費'], { general: 7_192e8, count: 15 }, 13.9);
    expect(apart).toBe(
      '行政事業レビューのシートで、主要経費「年金給付費」に入れられている事業です。予算の資料とは数え方がちがうので、一般会計の分を足すと 7,192億円 で、予算の資料の 13.9兆円 とは合いません。'
    );
    // 金額がない・事業がない：くらべずに、合わないことだけ
    expect(catsNote(['X', 'Y'], { general: 1, count: 1 })).toBe('行政事業レビューのシートで、主要経費「X」「Y」に入れられている事業です。予算の資料とは数え方がちがうので、合計は合いません。');
    expect(catsNote(['X'], { general: 0, count: 0 }, 1)).toContain('合計は合いません');
  });

  it('予算の資料の金額は、お金の流れの画面と同じ書き方（正確な金額を億円に四捨五入。0.01兆円に丸めた値からは出さない）', () => {
    // 雇用・労災：公表 456.46721億円（データの v は 0.05兆円）。画面にも文にも「456億円」と出す（「500億円」ではない）
    const work = catsNote(['雇用労災対策費'], { general: 190e8, count: 213 }, 456.46721 / 1e4);
    expect(work).toContain('一般会計の分を足すと 190億円 で、予算の資料の 456億円 とは合いません。');
    expect(catsNote(['地方特例交付金'], { general: 8_156e8, count: 1 }, 8156 / 1e4)).toContain('予算の資料の 8,156億円 とほぼ同じです。');
  });

  it('一覧の下の1行：一般会計の分が合うかどうか（数で決める）。説明の欄でいちばんせまい枠でも1行に入る長さ', () => {
    const line = (general: number, budget: number, count: number, amount?: number): string => catsLine({ general, budget, count }, amount);
    expect(line(37_466e8, 37_466e8, 3, 3.78)).toBe('足すと、上の予算額とほぼ同じです。');
    expect(line(7_192e8, 56.7e12, 15, 13.9)).toBe('足しても、上の予算額とは合いません。');
    // 特別会計の分を足すと合わなくなるときは、合うのは一般会計の分だと言う（災害復旧等事業費）
    expect(line(605e8, 770e8, 40, 0.0617)).toBe('一般会計の分は、上の予算額とほぼ同じです。');
    // 全部を足すと、たまたまほぼ同じになるとき（中小企業対策費）は、「足しても合わない」と言わない
    expect(line(1_646.4e8, 1_656.5e8, 84, 0.169953656)).toBe('一般会計の分は、上の予算額と合いません。');
    // くらべられないとき（金額がない・事業がない）は、合う合わないを言わない
    expect(line(1, 1, 1)).toBe('予算の資料とは、数え方がちがいます。');
    expect(line(0, 0, 0, 3.78)).toBe('予算の資料とは、数え方がちがいます。');
    expect(line(0, 0, 0, 0)).toBe('予算の資料とは、数え方がちがいます。');
    for (const t of [line(37_466e8, 37_466e8, 3, 3.78), line(605e8, 770e8, 40, 0.0617), line(7_192e8, 7_192e8, 15, 13.9), line(1, 1, 1)]) expect(t.length).toBeLessThanOrEqual(21);
  });

  it('特別会計から払う事業の1文（なければ空）', () => {
    expect(specialNote({ specialOnly: { count: 11, budget: 56.0e12 }, partSpecial: { count: 0, special: 0 } })).toBe(
      '11事業（当初予算 計 56.0兆円）は特別会計だけから払います。特別会計の分は、予算の資料の一般会計の金額とはくらべられません。'
    );
    expect(specialNote({ specialOnly: { count: 1, budget: 5e8 }, partSpecial: { count: 2, special: 1e8 } })).toBe(
      '1事業（当初予算 計 5.0億円）は特別会計だけから、2事業は一部を特別会計から払います。特別会計の分は、予算の資料の一般会計の金額とはくらべられません。'
    );
    expect(specialNote({ specialOnly: { count: 0, budget: 0 }, partSpecial: { count: 0, special: 0 } })).toBe('');
  });
});

describe('支出先（法人）の検索', () => {
  const corp = (id: string, n: string, a: number): RsCorp => ({ id, n, a, k: 1, p: [] });
  const rows = corpRows([corp('1000020130001', '東京都', 5), corp('7010005013337', '全国健康保険協会', 50), corp('8010401050387', '三菱重工業株式会社', 20)]);

  it('記載された支出額の大きい順', () => {
    expect(rows.map(r => r.c.id)).toEqual(['7010005013337', '8010401050387', '1000020130001']);
  });

  it('ことばが無ければ全部。名前（カナ・全角半角をそろえて）でさがす', () => {
    expect(filterCorps(rows, parseQuery(''))).toHaveLength(3);
    expect(filterCorps(rows, parseQuery('三菱')).map(r => r.c.id)).toEqual(['8010401050387']);
    expect(filterCorps(rows, parseQuery('けんこう')).map(r => r.c.id)).toEqual([]);
    expect(filterCorps(rows, parseQuery('健康保険')).map(r => r.c.id)).toEqual(['7010005013337']);
  });

  it('法人番号：全角数字、ハイフンや空白で区切っても。番号の一部には当てず、13けたが要ることを言えるようにする', () => {
    expect(filterCorps(rows, parseQuery('７０１０００５０１３３３７')).map(r => r.c.id)).toEqual(['7010005013337']);
    expect(filterCorps(rows, parseQuery('7010'))).toEqual([]);
    expect(filterCorps(rows, parseQuery('1 東京都'))).toEqual([]);
    expect(['7010', '7010-0050-1333', '７０１０ ００５'].map(w => partOfCorpNumber(parseQuery(w)))).toEqual([true, true, true]);
    expect(['701', '7010005013337', '2026 東京', '東京'].map(w => partOfCorpNumber(parseQuery(w)))).toEqual([false, false, false, false]);
    expect(filterCorps(rows, parseQuery('7010-0050-13337')).map(r => r.c.id)).toEqual(['7010005013337']);
    expect(filterCorps(rows, parseQuery('8010401 050387')).map(r => r.c.id)).toEqual(['8010401050387']);
  });
});

describe('年度・日付・増減の書き方', () => {
  it('和暦の年度（lib/dates.ts の fyLabel。事業と支出先の画面は、どれもこれで書く）', () => {
    expect(fyLabel(2026)).toBe('令和8年度');
    expect(fyLabel(2019)).toBe('令和元年度');
    expect(fyLabel(2018)).toBe('平成30年度');
    expect(fyLabel(1989)).toBe('平成元年度');
    expect(fyLabel(1986)).toBe('昭和61年度');
    expect(fyLabel(1900)).toBe('1900年度');
  });

  it('事業の期間も、和暦の年度（「平成26年度から」。西暦だけの「2014年度」とは書かない）', () => {
    expect(yearsRun(2014, null)).toBe('平成26年度から');
    expect(yearsRun(2021, 2025)).toBe('令和3年度〜令和7年度');
    expect(yearsRun(2025, 2025)).toBe('令和7年度');
    expect(yearsRun(null, 2025)).toBe('令和7年度まで');
    expect(yearsRun(null, null)).toBeNull();
  });

  it('元のファイルの日付は、ほかの日付と同じ形（lib/dates.ts の dayText）', () => {
    expect(dayText('2026-10-24', '2026-12-17')).toBe('10月24日（土）');
    expect(dayText('2026-10-24', '2027-01-14')).toBe('2026年10月24日（土）');
    expect(dayText('いつか', '2026-12-17')).toBe('いつか');
  });

  it('増減の割合', () => {
    expect(fmtChange(12.34)).toBe('+12.3%');
    expect(fmtChange(-4)).toBe('−4.0%');
    expect(fmtChange(0.01)).toBe('±0%');
    expect(fmtChange(77644.3)).toBe('+77,644%');
    expect(fmtChange(null)).toBe('—');
  });

  it('金額の増減', () => {
    expect(fmtYenChange(1.6e12)).toBe('+1.60兆円');
    expect(fmtYenChange(-3.21e8)).toBe('−3.2億円');
    expect(fmtYenChange(0)).toBe('±0円');
    expect(fmtYenChange(0.4)).toBe('±0円');
    expect(fmtYenChange(-0.4)).toBe('±0円');
    expect(fmtYenChange(null)).toBe('—');
    expect(fmtYenChange(Number.NaN)).toBe('—');
  });
});

describe('一覧の行のことば', () => {
  it('短いことば：特別会計だけ・低い執行率・大きい増え方。並べている数は、くり返さない', () => {
    const p = lite('1', { g: 0, r: 20, q: 300 });
    expect(projectWords(p, 'budget', 2026)).toEqual(['特別会計のみ', '執行率 20.0%', '令和9年度の要求 +200.0%']);
    expect(projectWords(p, 'rate', 2026)).toEqual(['特別会計のみ', '令和9年度の要求 +200.0%']);
    expect(projectWords(p, 'request', 2026)).toEqual(['特別会計のみ', '執行率 20.0%']);
    expect(projectWords(lite('2'), 'budget', 2026)).toEqual([]);
  });

  it('並べ方の1文は、年度の名前で言う（札は「執行率が低い順」）', () => {
    expect(['budget', 'rate', 'request'].map(k => sortSay(k as Parameters<typeof sortSay>[0], 2026))).toEqual([
      '予算の大きい順に並べています。',
      '令和7年度の執行率が低い順に並べています。',
      '令和9年度の要求が多く増えた順に並べています。'
    ]);
  });

  it('当初予算が0で要求がある事業は「令和9年度に要求あり」。「新しく要求」とは言わない（前から続く事業も多い）', () => {
    const p = lite('1', { b: 0, g: 0, r: null, q: 5 });
    expect(projectWords(p, 'budget', 2026)).toEqual(['令和9年度に要求あり']);
    expect(projectWords(p, 'request', 2026)).toEqual([]);
  });

  it('並べている数の1行：予算の順では無し。100%を超える執行率は、数で出さない', () => {
    expect(orderLine(lite('1'), 'budget', 2026)).toBeNull();
    expect(orderLine(lite('1', { r: 92.3 }), 'rate', 2026)).toBe('令和7年度の執行率 92.3%');
    expect(orderLine(lite('1', { r: null }), 'rate', 2026)).toBe('執行率の記載なし');
    expect(orderLine(lite('1', { r: 900 }), 'rate', 2026)).toBe('シートの、令和7年度の数字が合いません');
    expect(orderLine(lite('1', { b: 1e8, q: 1.5e8 }), 'request', 2026)).toBe('令和8年度より +5,000万円（+50.0%）');
    expect(orderLine(lite('1', { b: 0, g: 0, q: 1e8 }), 'request', 2026)).toMatch(/^令和8年度より \+.+（令和8年度は当初予算なし）$/);
    expect(orderLine(lite('1', { q: null }), 'request', 2026)).toBe('令和9年度の要求の記載なし');
  });
});

describe('ID の読み取り', () => {
  it('予算事業IDは6桁、法人番号は13桁', () => {
    expect(projectIdOf('002826')).toBe('002826');
    expect(projectIdOf('%20002826')).toBe('002826');
    expect(projectIdOf('2826')).toBeNull();
    expect(projectIdOf('abcdef')).toBeNull();
    expect(projectIdOf('%E3%81')).toBeNull();
    expect(corpIdOf('7010005013337')).toBe('7010005013337');
    expect(corpIdOf('701000501333')).toBeNull();
    expect(corpIdOf('')).toBeNull();
  });
});

describe('一覧に置いておく行（もっと見る・前の60件を見る）', () => {
  const PAGE = 60;

  it('はじめから LIST_WINDOW 件までは、1件目から置く', () => {
    expect(listWindow(5826, 60)).toEqual({ from: 0, to: 60 });
    expect(listWindow(5826, LIST_WINDOW)).toEqual({ from: 0, to: LIST_WINDOW });
    // 件数より先まで出したときは、件数まで
    expect(listWindow(25, 60)).toEqual({ from: 0, to: 25 });
    expect(listWindow(0, 60)).toEqual({ from: 0, to: 0 });
  });

  it('「もっと見る」を何度押しても、置く行は LIST_WINDOW 件まで（上から外す）', () => {
    let limit = PAGE;
    let most = 0;
    // 5,826件の事業の、いちばん下まで（97回押す）
    while (limit < 5826) {
      limit += PAGE;
      const w = listWindow(5826, limit);
      most = Math.max(most, w.to - w.from);
      expect(w.to).toBe(Math.min(5826, limit));
    }
    expect(most).toBe(LIST_WINDOW);
    expect(listWindow(5826, limit)).toEqual({ from: 5826 - LIST_WINDOW, to: 5826 });
    // 支出先（1万9千件あまり）でも同じ
    expect(listWindow(19632, 19620)).toEqual({ from: 19620 - LIST_WINDOW, to: 19620 });
  });

  it('「前の60件を見る」：上に60件を足し、下から同じだけ外す。いちばん上まで戻ると、1件目から', () => {
    const limit = LIST_WINDOW + PAGE * 3;
    expect(listWindow(5826, limit)).toEqual({ from: PAGE * 3, to: limit });
    const back1 = earlierLimit(5826, limit, PAGE);
    expect(listWindow(5826, back1)).toEqual({ from: PAGE * 2, to: limit - PAGE });
    const back3 = earlierLimit(5826, earlierLimit(5826, back1, PAGE), PAGE);
    expect(listWindow(5826, back3)).toEqual({ from: 0, to: LIST_WINDOW });
    // 外しているのが60件より少ないとき（上に30件）は、その30件だけを足して、1件目から
    expect(listWindow(5826, earlierLimit(5826, LIST_WINDOW + 30, PAGE))).toEqual({ from: 0, to: LIST_WINDOW });
    // いちばん下まで出したあと（件数が60の倍数でない）も、60件ずつ戻る
    const end = listWindow(5826, 5880);
    const back = listWindow(5826, earlierLimit(5826, 5880, PAGE));
    expect(end.from - back.from).toBe(PAGE);
    expect(back.to - back.from).toBe(LIST_WINDOW);
  });

  it('件数の行：はじめから出しているときは「◯件を表示」、上を外しているときは「◯〜◯件目」', () => {
    expect(windowLabel(5826, 0, 60)).toBe('5,826件のうち、60件を表示しています');
    expect(windowLabel(5826, 180, 420)).toBe('5,826件のうち、181〜420件目を表示しています');
    expect(windowLabel(5826, 5586, 5826)).toBe('5,826件のうち、5,587〜5,826件目を表示しています');
  });

  it('置く行の数がおかしな値でも、1件以上', () => {
    expect(listWindow(100, 100, 0)).toEqual({ from: 99, to: 100 });
    expect(listWindow(100, -5)).toEqual({ from: 0, to: 0 });
  });

  it('横棒の目盛りは並べた全部から取る：置く範囲が動いても、同じ行の横棒の長さは変わらない', () => {
    // 執行率の順のように、予算の大きな事業が一覧の下のほうにある並び
    const vals = Array.from({ length: 900 }, (_, i) => (i === 700 ? 5e9 : 1e6 + ((i * 7919) % 1000) * 1e5));
    const max = barMax(vals, v => v);
    expect(max).toBe(5e9);
    const widths = (limit: number): Map<number, number> => {
      const w = listWindow(vals.length, limit);
      return new Map(vals.slice(w.from, w.to).map((v, k) => [w.from + k, barPct(v, max)]));
    };
    // 「もっと見る」を押していく：前にも置いていた行の長さは、どれも同じ
    let before = widths(PAGE);
    for (let limit = PAGE * 2; limit <= vals.length; limit += PAGE) {
      const now = widths(limit);
      for (const [i, pct] of before) if (now.has(i)) expect(now.get(i)).toBe(pct);
      before = now;
    }
    // 置く範囲だけから取ると、いちばん大きな行が入ったところで目盛りが変わる（前の作り）
    const local = (limit: number): number => { const w = listWindow(vals.length, limit); return barMax(vals.slice(w.from, w.to), v => v); };
    expect(local(660)).not.toBe(local(720));
    expect(barMax([], (v: number) => v)).toBe(0);
    expect(barMax([-3, Number.NaN], v => v)).toBe(0);
  });
});

describe('一覧の履歴の項目が覚える、出している範囲', () => {
  it('書いた項目に「戻る」で来たときは、同じ条件なら件数を読める', () => {
    const state = withListMark(null, { arg: 'q=a', limit: 120 });
    expect(listMarkOf(state, 'q=a')).toBe(120);
    // 何度戻ってきても同じ項目なら同じ件数
    expect(listMarkOf(state, 'q=a')).toBe(120);
  });

  it('リンクや入力で新しく来た項目（state が空）では使わない', () => {
    expect(listMarkOf(null, '')).toBeNull();
    expect(listMarkOf(undefined, 'q=a')).toBeNull();
    expect(listMarkOf({}, 'q=a')).toBeNull();
  });

  it('条件がちがえば使わない（打って条件を変えたあと、state は残っても条件が合わない）', () => {
    const state = withListMark(null, { arg: 'q=a', limit: 120 });
    expect(listMarkOf(state, 'q=ab')).toBeNull();
    expect(listMarkOf(state, '')).toBeNull();
  });

  it('ほかの値は残し、書き直すと新しい件数になる。書くのは条件と件数だけ', () => {
    const first = withListMark({ other: 1 }, { arg: '', limit: 60 });
    const again = withListMark(first, { arg: '', limit: 120 });
    expect(again.other).toBe(1);
    expect(listMarkOf(again, '')).toBe(120);
    expect(withListMark('x', { arg: '', limit: 60 })).toEqual({ pjList: { arg: '', limit: 60 } });
    expect(withListMark(null, { arg: 'q=a', limit: 180, y: 900 } as ListMark)).toEqual({ pjList: { arg: 'q=a', limit: 180 } });
  });

  it('形がちがう state は読まない', () => {
    expect(listMarkOf({ pjList: { arg: '', limit: '60' } }, '')).toBeNull();
    expect(listMarkOf({ pjList: { arg: '', limit: 0 } }, '')).toBeNull();
    expect(listMarkOf({ pjList: { arg: '', limit: 60.5 } }, '')).toBeNull();
    expect(listMarkOf({ pjList: { limit: 60 } }, '')).toBeNull();
    expect(listMarkOf({ pjList: 'x' }, '')).toBeNull();
    expect(listMarkOf({ pjList: [60] }, '')).toBeNull();
    expect(listMarkOf([{ arg: '', limit: 60 }], '')).toBeNull();
  });

  it('来たときの件数は、項目が位置も覚えているときだけ使う（範囲と位置は、どちらも戻すか、どちらも戻さない）', () => {
    const marked = withListMark({ ykPos: 'k1' }, { arg: 'sort=rate', limit: 420 });
    // 前の版が書いた項目・位置を書けなかった項目：範囲だけ戻すと、深い範囲のいちばん上に出るので、60件から
    expect(arrivalLimit(marked, 'sort=rate')).toBeNull();
    const placed = withPlace(marked, { y: 15398, anchor: { mark: 'a[href="#project/006635"]', off: -9 } });
    expect(arrivalLimit(placed, 'sort=rate')).toBe(420);
    expect(arrivalLimit(withPlace(marked, { y: 0 }), 'sort=rate')).toBe(420);
    expect(arrivalLimit(placed, 'sort=budget')).toBeNull();
    expect(arrivalLimit({ ...placed, ykAt: { y: 'x' } }, 'sort=rate')).toBeNull();
    expect(arrivalLimit(null, '')).toBeNull();
  });

  it('前の版が書いた印（位置 y つき）も、件数は読める（位置は使わない）', () => {
    expect(listMarkOf({ pjList: { arg: 'sort=rate', y: 15365, limit: 420 } }, 'sort=rate')).toBe(420);
    // 位置がおかしくても、件数が正しければ読む（位置は読まないので）
    expect(listMarkOf({ pjList: { arg: '', y: -5, limit: 60 } }, '')).toBe(60);
    expect(listMarkOf({ pjList: { arg: 'sort=rate', y: 15365, limit: 420 } }, 'sort=budget')).toBeNull();
  });

  it('書き直す要があるか：深く出しているのに印が言っていないときと、はじめの件数なのに印が深さを言っているとき', () => {
    const PAGE = 60;
    const at420 = withListMark(null, { arg: 'q=a', limit: 420 });
    // 同じ条件で深さがちがう（「1件目から見る」・条件を打って元に戻した）：書き直す
    expect(listMarkStale(at420, 'q=a', 60, PAGE)).toBe(true);
    expect(listMarkStale(at420, 'q=a', 480, PAGE)).toBe(true);
    expect(listMarkStale(at420, 'q=a', 420, PAGE)).toBe(false);
    // ほかの条件の深さが残っていると、その条件にまた戻ったときに前の深さから始まるので、60件でも書き直す
    expect(listMarkStale(at420, 'q=ab', 60, PAGE)).toBe(true);
    // 印が無い・はじめの件数だけを言っているなら、書かなくても、来たときに60件になる
    expect(listMarkStale(null, '', 60, PAGE)).toBe(false);
    expect(listMarkStale(withListMark(null, { arg: '', limit: 60 }), '', 60, PAGE)).toBe(false);
    expect(listMarkStale(withListMark(null, { arg: 'q=a', limit: 60 }), 'q=ab', 60, PAGE)).toBe(false);
    // 深く出しているのに、印が無い・ほかの条件：書く
    expect(listMarkStale(null, '', 120, PAGE)).toBe(true);
    expect(listMarkStale(at420, 'q=ab', 120, PAGE)).toBe(true);
    // 前の版の印（位置つき）で同じ深さなら、書かなくてよい
    expect(listMarkStale({ pjList: { arg: 'q=a', y: 900, limit: 420 } }, 'q=a', 420, PAGE)).toBe(false);
    // 形のちがう印は、無いものとして扱う
    expect(listMarkStale({ pjList: { arg: 'q=a', limit: '420' } }, 'q=a', 60, PAGE)).toBe(false);
  });

  it('ひとつの項目の中の流れ：打って元の条件に戻しても60件から、「戻る」で来た項目は離れたときの範囲', () => {
    const PAGE = 60;
    /** 一覧の決まり（views/ProjectsView.tsx の useListPaging）：来たときは印を読み、範囲が変わったら要るときだけ書き直す */
    let state: unknown = null;
    const arrive = (arg: string): number => listMarkOf(state, arg) ?? PAGE;
    const show = (arg: string, limit: number): void => {
      if (listMarkStale(state, arg, limit, PAGE)) state = withListMark(state, { arg, limit });
    };
    // 条件なしで「もっと見る」を6回
    let limit = arrive('sort=rate');
    for (let i = 0; i < 6; i++) show('sort=rate', (limit += PAGE));
    expect(arrive('sort=rate')).toBe(420);
    // 同じ項目の中で打つ（アドレスは書きかえ。履歴は積まない）：60件から
    expect(arrive('q=補助&sort=rate')).toBe(60);
    show('q=補助&sort=rate', 60);
    // 打ったことばを消して、元の条件に戻す：前の深さは引き継がない
    expect(arrive('sort=rate')).toBe(60);
    show('sort=rate', 60);
    // 打ち足しのたびには書かない（印はもう、深さを言っていない）
    const before = state;
    show('q=補&sort=rate', 60);
    show('q=補助金&sort=rate', 60);
    expect(state).toBe(before);
    // また深く進んでから、別の画面へ行って「戻る」：離れたときの範囲
    for (let i = 0; i < 3; i++) show('q=補助金&sort=rate', 60 + PAGE * (i + 1));
    expect(arrive('q=補助金&sort=rate')).toBe(240);
    // 新しい項目（state は空）では、同じ条件でも60件から
    state = null;
    expect(arrive('q=補助金&sort=rate')).toBe(60);
  });
});

