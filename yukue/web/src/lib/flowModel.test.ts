import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { budget } from '../test/fixtures.ts';
import type { BudgetFile, DrillItem, FlowUse } from '../types.ts';
import { drillModel, parentUseOf, POOL_ID, projectCatsOf, rootModel, sharedCats, type FlowModel, type FlowNode } from './flowModel.ts';

const root = rootModel(budget);
const social = drillModel(budget, 'social');
const findNode = (m: FlowModel, id: string): FlowNode | undefined => m.cols.flatMap(c => c.nodes).find(n => n.id === id);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

describe('お金の流れの内容（モデル）', () => {
  it('全体：財源の合計と使いみちの合計が、どちらも総額と合う', () => {
    const [src, pool, use] = root.cols;
    expect(root.cols).toHaveLength(3);
    expect(sum(src!.nodes.map(n => n.v))).toBeCloseTo(budget.fy.total, 1);
    expect(sum(use!.nodes.map(n => n.v))).toBeCloseTo(budget.fy.total, 1);
    expect(pool!.nodes).toEqual([{ id: POOL_ID, name: '一般会計', v: budget.fy.total, kind: 'pool', words: { num: '122.3', unit: '兆円' } }]);
  });

  it('内訳：分野 → 内訳の2段だけ。内訳の合計は分野の金額で、どの内訳も分野の中の割合を持つ', () => {
    expect(social).not.toBeNull();
    const m = social!;
    expect(m.key).toBe('social');
    expect(m.cols.map(c => c.title)).toEqual(['分野', '内訳']);
    expect(m.cols.map(c => c.nodes.length)).toEqual([1, 7]);
    expect(m.cols[0]!.nodes[0]).toMatchObject({ id: 'social', name: '社会保障', kind: 'use', v: 39.06, theme: 'social' });
    const items = m.cols[1]!.nodes;
    expect(items.every(n => n.kind === 'item' && n.theme === 'social')).toBe(true);
    expect(sum(items.map(n => n.v))).toBeCloseTo(39.06, 6);
    // 割合は 分野の中で（年金 13.9 ÷ 39.06）。合わせると 1
    expect(findNode(m, 's-pension')?.share).toBeCloseTo(13.9 / 39.06, 9);
    expect(sum(items.map(n => n.share ?? 0))).toBeCloseTo(1, 9);
  });

  it('内訳のない使いみち・知らないIDは null', () => {
    expect(drillModel(budget, 'debt')).toBeNull();
    expect(drillModel(budget, 'nothing')).toBeNull();
  });

  it('前の形の届け先（to・recips）がファイルに残っていても、ページには出さない', () => {
    const legacy = {
      ...budget,
      recips: { x: '届け先X' },
      use: [{ id: 'u', name: '使いみち', long: '', v: 3, theme: 'other', desc: '', drill: { items: [{ id: 'x', name: '内訳X', v: 3, desc: '', to: { x: 2, y: 1 } }] } }]
    } as unknown as BudgetFile;
    const m = drillModel(legacy, 'u')!;
    expect(m.cols.map(c => c.nodes.map(n => n.id))).toEqual([['u'], ['x']]);
  });

  it('内訳のIDから、親の使いみちをさがせる', () => {
    expect(parentUseOf(budget, 'f-equip')?.id).toBe('defense');
    expect(parentUseOf(budget, 'social')).toBeNull();
  });
});

/** 主要経費（cats）を変えて試すための、内訳だけの小さな予算 */
const item = (id: string, v: number, cats?: string[]): DrillItem => ({ id, name: id, v, desc: '', ...(cats ? { cats } : {}) });
const withItems = (items: DrillItem[]): BudgetFile => ({
  ...budget,
  use: [{ id: 'g', name: '分野', long: '分野の経費', v: sum(items.map(i => i.v)), theme: 'other', desc: '', drill: { items } }]
});

describe('事業の一覧を出す主要経費（cats）', () => {
  it('すべての内訳が同じ主要経費を指すときだけ、分野の主要経費とする（順と重なりは問わない）', () => {
    expect(sharedCats(withItems([item('a', 1, ['防衛関係費']), item('b', 2, ['防衛関係費'])]).use[0]!)).toEqual(['防衛関係費']);
    expect(sharedCats(withItems([item('a', 1, ['X', 'Y']), item('b', 2, ['Y', 'X', 'X'])]).use[0]!)).toEqual(['X', 'Y']);
    // ちがう主要経費・主要経費のない内訳がある・内訳が1つだけ・どれも空 は、分野にまとめない
    expect(sharedCats(withItems([item('a', 1, ['X']), item('b', 2, ['Y'])]).use[0]!)).toBeNull();
    expect(sharedCats(withItems([item('a', 1, ['X']), item('b', 2)]).use[0]!)).toBeNull();
    expect(sharedCats(withItems([item('a', 1, ['X'])]).use[0]!)).toBeNull();
    expect(sharedCats(withItems([item('a', 1, []), item('b', 2, [])]).use[0]!)).toBeNull();
    expect(sharedCats(withItems([item('a', 1, ['']), item('b', 2, [''])]).use[0]!)).toBeNull();
  });

  it('分野でまとめて出すときは内訳には出さない。主要経費のない内訳にも出さない', () => {
    const shared = withItems([item('a', 1, ['防衛関係費']), item('b', 2, ['防衛関係費'])]);
    expect(projectCatsOf(shared, { id: 'g', kind: 'use' })).toEqual(['防衛関係費']);
    expect(projectCatsOf(shared, { id: 'a', kind: 'item' })).toBeNull();
    const each = withItems([item('a', 1, ['年金給付費', '年金給付費']), item('b', 2, []), item('c', 3)]);
    expect(projectCatsOf(each, { id: 'g', kind: 'use' })).toBeNull();
    expect(projectCatsOf(each, { id: 'a', kind: 'item' })).toEqual(['年金給付費']);
    expect(projectCatsOf(each, { id: 'b', kind: 'item' })).toBeNull();
    expect(projectCatsOf(each, { id: 'c', kind: 'item' })).toBeNull();
    // 財源・一般会計・知らないID
    expect(projectCatsOf(each, { id: 'bond', kind: 'src' })).toBeNull();
    expect(projectCatsOf(each, { id: POOL_ID, kind: 'pool' })).toBeNull();
    expect(projectCatsOf(each, { id: 'zz', kind: 'item' })).toBeNull();
    expect(projectCatsOf(each, { id: 'zz', kind: 'use' })).toBeNull();
  });
});

describe('実際のデータ（yukue/data/budget/current.json）', () => {
  const file = fileURLToPath(new URL('../../../data/budget/current.json', import.meta.url));
  const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

  it.skipIf(!real)('使いみちを合わせると総額、財源を合わせても総額（どちらも 0.02兆円の内）', () => {
    expect(Math.abs(sum(real!.use.map(u => u.v)) - real!.fy.total)).toBeLessThanOrEqual(0.02 + 1e-9);
    expect(Math.abs(sum(real!.src.map(s => s.v)) - real!.fy.total)).toBeLessThanOrEqual(0.02 + 1e-9);
  });

  it.skipIf(!real)('どの使いみちも2段の内訳を持ち、内訳を合わせると分野の金額になる（0.02兆円の内）', () => {
    for (const u of real!.use) {
      const m = drillModel(real!, u.id);
      expect(m, u.id).not.toBeNull();
      if (!m) continue;
      expect(m.cols.map(c => c.nodes.length), u.id).toEqual([1, u.drill!.items.length]);
      expect(m.cols.flatMap(c => c.nodes).every(n => n.kind === 'use' || n.kind === 'item'), u.id).toBe(true);
      const items = m.cols[1]!.nodes;
      expect(Math.abs(sum(items.map(n => n.v)) - u.v), u.id).toBeLessThanOrEqual(0.02 + 1e-9);
      // 割合は、分野の正確な金額に対するもの（図の項目の金額は正確な金額。lib/flowModel.ts）
      const group = m.cols[0]!.nodes[0]!;
      expect(group.v, u.id).toBeCloseTo(u.exact!.oku / 1e4, 12);
      for (const n of items) expect(n.share, n.id).toBeCloseTo(n.v / group.v, 9);
    }
  });

  it.skipIf(!real)('事業の一覧：防衛は分野に1回だけ。主要経費のない国債費・地方交付税・予備費には出さない', () => {
    const b = real!;
    const use = (id: string): FlowUse => b.use.find(u => u.id === id)!;
    expect(sharedCats(use('defense'))).toEqual(['防衛関係費']);
    expect(projectCatsOf(b, { id: 'defense', kind: 'use' })).toEqual(['防衛関係費']);
    for (const it of use('defense').drill!.items) expect(projectCatsOf(b, { id: it.id, kind: 'item' }), it.id).toBeNull();
    for (const id of ['d-principal', 'd-interest', 'd-admin', 'l-tax', 'l-special', 'o-reserve']) expect(projectCatsOf(b, { id, kind: 'item' }), id).toBeNull();
    expect(projectCatsOf(b, { id: 's-pension', kind: 'item' })).toEqual(['年金給付費']);
    expect(projectCatsOf(b, { id: 'i-road', kind: 'item' })).toEqual(['道路整備事業費']);
    // 防衛のほかに、分野でまとめる使いみちはない
    expect(b.use.filter(u => sharedCats(u)).map(u => u.id)).toEqual(['defense']);
  });
});
