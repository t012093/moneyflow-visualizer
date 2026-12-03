import { describe, expect, it } from 'vitest';
import type { RsCorp, RsMinistry, RsProjectLite } from '../types.ts';
import {
  barPct,
  corpIdOf,
  corpRows,
  filterCorps,
  filterProjects,
  fmtChange,
  fmtYenChange,
  fyLabel,
  hasConditions,
  listMarkOf,
  ministryNames,
  parseProjectsArg,
  projectIdOf,
  projectMarks,
  projectRows,
  projectsArg,
  projectsOfCats,
  rankCategories,
  rankMinistries,
  requestChange,
  sortProjects,
  sumProjects,
  withListMark,
  yearsRun,
  ymdLabel
} from './projects.ts';
import { queryTerms } from './text.ts';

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
  ]);

  it('場所を空けるための空の項目は除き、名前は改行や全角の空白をそろえる', () => {
    expect(rows.map(r => r.p.id)).toEqual(['000001', '000002', '000003']);
    expect(rows[0]?.name).toBe('保険給付に必要な経費 （年金特別会計 厚生年金勘定）');
  });

  it('ことばは全角・半角、大文字・小文字、カタカナ・ひらがなを気にしない。すべてのことばを含むものだけ', () => {
    expect(filterProjects(rows, { terms: queryTerms('it'), m: '', c: '' }).map(r => r.p.id)).toEqual(['000003']);
    expect(filterProjects(rows, { terms: queryTerms('年金 厚生'), m: '', c: '' }).map(r => r.p.id)).toEqual(['000001']);
    expect(filterProjects(rows, { terms: queryTerms('年金 デジタル'), m: '', c: '' })).toEqual([]);
  });

  it('予算事業ID でもさがせる', () => {
    expect(filterProjects(rows, { terms: queryTerms('000002'), m: '', c: '' }).map(r => r.p.id)).toEqual(['000002']);
  });

  it('府省と主要経費（先頭の区分）で絞る', () => {
    expect(filterProjects(rows, { terms: [], m: 'm10', c: '' }).map(r => r.p.id)).toEqual(['000002', '000003']);
    expect(filterProjects(rows, { terms: [], m: 'm10', c: '科学技術振興費' }).map(r => r.p.id)).toEqual(['000003']);
    expect(filterProjects(rows, { terms: [], m: 'm99', c: '' })).toEqual([]);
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
    expect(projectMarks(lite('1', { b: 100, g: 0, r: 49.9, q: 150 }))).toEqual({ specialOnly: true, lowRate: 49.9, growth: 50, newRequest: false });
    expect(projectMarks(lite('2', { b: 100, g: 100, r: 50, q: 149 }))).toEqual({ specialOnly: false, lowRate: null, growth: null, newRequest: false });
  });

  it('予算が0の事業は「特別会計だけ」にしない。今年度0で要求があれば、それを印にする', () => {
    expect(projectMarks(lite('3', { b: 0, g: 0, r: null, q: 10 }))).toEqual({ specialOnly: false, lowRate: null, growth: null, newRequest: true });
    expect(projectMarks(lite('4', { b: 0, g: 0, r: null, q: null })).newRequest).toBe(false);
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

  it('横棒の長さ：0〜100 に収め、小さくても見えるように残す。0 と最大0は描かない', () => {
    expect(barPct(50, 100)).toBe(50);
    expect(barPct(200, 100)).toBe(100);
    expect(barPct(1, 1e6)).toBe(0.6);
    expect(barPct(0, 100)).toBe(0);
    expect(barPct(10, 0)).toBe(0);
    expect(barPct(Number.NaN, 10)).toBe(0);
  });

  it('府省名の全角の空白をそろえる', () => {
    expect(ministryNames({ ministries: [m('m31', 0, 0)].map(x => ({ ...x, name: '国土交通省　気象庁' })) }).get('m31')).toBe('国土交通省 気象庁');
  });
});

describe('主要経費ごとの大きな事業', () => {
  const rows = projectRows([
    lite('000001', { c: '医療給付費', g: 10 }),
    lite('000002', { c: '医療給付費', g: 0, b: 999 }),
    lite('000003', { c: '介護給付費', g: 30 }),
    lite('000004', { c: '医療給付費', g: 20 }),
    lite('000005', { c: '防衛関係費', g: 99 })
  ]);

  it('一般会計の大きい順に limit 件。一般会計0の事業は並べないが、数には入れる', () => {
    const s = projectsOfCats(rows, ['医療給付費', '介護給付費'], 2);
    expect(s.top.map(r => r.p.id)).toEqual(['000003', '000004']);
    expect(s.count).toBe(4);
    expect(s.general).toBe(60);
    expect(s.perCat).toEqual([
      { name: '医療給付費', count: 3 },
      { name: '介護給付費', count: 1 }
    ]);
  });

  it('特別会計だけの事業（並べない事業）の数と当初予算の合計を返す', () => {
    expect(projectsOfCats(rows, ['医療給付費', '介護給付費'], 2).specialOnly).toEqual({ count: 1, budget: 999 });
    expect(projectsOfCats(rows, ['介護給付費'], 5).specialOnly).toEqual({ count: 0, budget: 0 });
    // 当初予算も0の事業は「特別会計だけ」に数えない
    expect(projectsOfCats(projectRows([lite('000009', { c: '年金給付費', g: 0, b: 0 })]), ['年金給付費'], 5).specialOnly).toEqual({ count: 0, budget: 0 });
  });

  it('当たる区分が無い・空の一覧・同じ区分の重なり', () => {
    expect(projectsOfCats(rows, ['存在しない'], 5)).toEqual({
      top: [],
      count: 0,
      general: 0,
      perCat: [{ name: '存在しない', count: 0 }],
      specialOnly: { count: 0, budget: 0 }
    });
    expect(projectsOfCats([], ['医療給付費'], 5).count).toBe(0);
    expect(projectsOfCats(rows, ['医療給付費', '医療給付費', ''], 5).perCat).toEqual([{ name: '医療給付費', count: 3 }]);
    expect(projectsOfCats(rows, ['医療給付費'], 0).top).toEqual([]);
  });
});

describe('支出先（法人）の検索', () => {
  const corp = (id: string, n: string, a: number): RsCorp => ({ id, n, a, k: 1, p: [] });
  const rows = corpRows([corp('1000020130001', '東京都', 5), corp('7010005013337', '全国健康保険協会', 50), corp('8010401050387', '三菱重工業株式会社', 20)]);

  it('記載された支出額の大きい順', () => {
    expect(rows.map(r => r.c.id)).toEqual(['7010005013337', '8010401050387', '1000020130001']);
  });

  it('ことばが無ければ全部。名前（カナ・全角半角をそろえて）でさがす', () => {
    expect(filterCorps(rows, [])).toHaveLength(3);
    expect(filterCorps(rows, queryTerms('三菱')).map(r => r.c.id)).toEqual(['8010401050387']);
    expect(filterCorps(rows, queryTerms('けんこう')).map(r => r.c.id)).toEqual([]);
    expect(filterCorps(rows, queryTerms('健康保険')).map(r => r.c.id)).toEqual(['7010005013337']);
  });

  it('法人番号：途中まで、全角数字、ハイフンや空白で区切っても', () => {
    expect(filterCorps(rows, queryTerms('７０１０')).map(r => r.c.id)).toEqual(['7010005013337']);
    expect(filterCorps(rows, queryTerms('7010-0050-13337')).map(r => r.c.id)).toEqual(['7010005013337']);
    expect(filterCorps(rows, queryTerms('8010401 050387')).map(r => r.c.id)).toEqual(['8010401050387']);
  });
});

describe('年度・日付・増減の書き方', () => {
  it('和暦の年度', () => {
    expect(fyLabel(2026)).toBe('令和8年度');
    expect(fyLabel(2019)).toBe('令和元年度');
    expect(fyLabel(2018)).toBe('平成30年度');
    expect(fyLabel(1989)).toBe('平成元年度');
    expect(fyLabel(1986)).toBe('昭和61年度');
    expect(fyLabel(1900)).toBe('1900年度');
  });

  it('事業の期間', () => {
    expect(yearsRun(2014, null)).toBe('2014年度から');
    expect(yearsRun(2021, 2025)).toBe('2021〜2025年度');
    expect(yearsRun(2025, 2025)).toBe('2025年度');
    expect(yearsRun(null, 2025)).toBe('2025年度まで');
    expect(yearsRun(null, null)).toBeNull();
  });

  it('元のファイルの日付', () => {
    expect(ymdLabel('2026-10-24')).toBe('2026年10月24日');
    expect(ymdLabel(null)).toBeNull();
    expect(ymdLabel('いつか')).toBe('いつか');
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

describe('一覧に戻ったときの位置（履歴の項目に書く）', () => {
  it('書いた項目に「戻る」で来たときは、同じ条件なら位置と件数を読める', () => {
    const state = withListMark(null, { arg: 'q=a', y: 1200, limit: 120 });
    expect(listMarkOf(state, 'q=a')).toEqual({ y: 1200, limit: 120 });
    // 何度戻ってきても同じ項目なら同じ位置
    expect(listMarkOf(state, 'q=a')).toEqual({ y: 1200, limit: 120 });
  });

  it('リンクや入力で新しく来た項目（state が空）では使わない', () => {
    expect(listMarkOf(null, '')).toBeNull();
    expect(listMarkOf(undefined, 'q=a')).toBeNull();
    expect(listMarkOf({}, 'q=a')).toBeNull();
  });

  it('条件がちがえば使わない（打って条件を変えたあと、state は残っても条件が合わない）', () => {
    const state = withListMark(null, { arg: 'q=a', y: 1200, limit: 120 });
    expect(listMarkOf(state, 'q=ab')).toBeNull();
    expect(listMarkOf(state, '')).toBeNull();
  });

  it('ほかの値は残し、書き直すと新しい位置になる', () => {
    const first = withListMark({ other: 1 }, { arg: '', y: 10, limit: 60 });
    const again = withListMark(first, { arg: '', y: 900, limit: 120 });
    expect(again.other).toBe(1);
    expect(listMarkOf(again, '')).toEqual({ y: 900, limit: 120 });
    expect(withListMark('x', { arg: '', y: 0, limit: 60 })).toEqual({ pjList: { arg: '', y: 0, limit: 60 } });
  });

  it('形がちがう state は読まない', () => {
    expect(listMarkOf({ pjList: { arg: '', y: '10', limit: 60 } }, '')).toBeNull();
    expect(listMarkOf({ pjList: { arg: '', y: 10, limit: 0 } }, '')).toBeNull();
    expect(listMarkOf({ pjList: { arg: '', y: -5, limit: 60 } }, '')).toBeNull();
    expect(listMarkOf({ pjList: 'x' }, '')).toBeNull();
  });
});
