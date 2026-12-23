import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { budget } from '../test/fixtures.ts';
import type { BudgetFile, DrillItem, FlowUse } from '../types.ts';
import { LABEL_GAP, LABEL_GAP_2, SLOT_1, SLOT_3, SLOT_TOUCH, hitOf, labelHalfOf, layoutFlow, neighborhood, ribbonPath, sharePct, splitName, spreadLabels, type FlowLayout, type LaidNode } from './flowLayout.ts';
import { drillModel, findNode, largestItem, parentUseOf, POOL_ID, projectCatsOf, rootModel, sharedCats, type FlowModel } from './flowModel.ts';
import { fmtCho, makeFormatters, textWidth } from './format.ts';

const root = rootModel(budget);
const social = drillModel(budget, 'social');
const defense = drillModel(budget, 'defense');
const fmt = makeFormatters(budget.fy.total, budget.fy.pop);
const lay = (model: FlowModel, width: number, compact = false): FlowLayout => layoutFlow(model, width, { fmt: fmtCho, compact });

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
const byId = (l: FlowLayout, id: string): LaidNode => {
  const n = l.nodes.find(x => x.node.id === id);
  if (!n) throw new Error(`項目がありません: ${id}`);
  return n;
};
/** ラベルが占める横の範囲 */
const labelSpan = (n: LaidNode): [number, number] | null => {
  if (!n.label) return null;
  return n.label.anchor === 'end' ? [n.label.x - n.label.width, n.label.x] : [n.label.x, n.label.x + n.label.width];
};

/** 同じ列のラベルが縦に重ならず、ちがう列のラベルや柱とも横に重ならないこと */
function expectNoLabelOverlap(l: FlowLayout): void {
  const cols = new Map<number, LaidNode[]>();
  for (const n of l.nodes) cols.set(n.col, [...(cols.get(n.col) ?? []), n]);
  for (const nodes of cols.values()) {
    const ys = nodes.flatMap(n => (n.label ? [n.label.y] : [])).sort((a, b) => a - b);
    // 2行・3行のラベルは、2行分（28px）以上はなす
    const gap = nodes.some(n => (n.label?.lines ?? 1) > 1) ? LABEL_GAP_2 : LABEL_GAP;
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(gap - 1e-6);
    // 2行・3行のラベルの上下（行数に合わせた高さ）は、となりのラベルと重ならない（1行のラベルどうしは 15px はなせば重ならない）
    const labs = nodes.flatMap(n => (n.label ? [n] : [])).sort((a, b) => a.label!.y - b.label!.y);
    for (let i = 1; i < labs.length; i++) {
      const a = labs[i - 1]!;
      const b = labs[i]!;
      if (Math.max(a.label!.lines, b.label!.lines) > 1) expect(b.label!.y - labelHalf(b)).toBeGreaterThanOrEqual(a.label!.y + labelHalf(a) - 1e-6);
    }
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(l.height);
    }
  }
  const spans = [...cols.entries()].map(([col, nodes]) => {
    const xs = nodes.flatMap(n => labelSpan(n) ?? []);
    return { col, min: Math.min(...xs), max: Math.max(...xs), bars: nodes.map(n => [n.x, n.x + n.w] as const) };
  });
  for (const a of spans) {
    for (const b of spans) {
      if (a.col >= b.col || !Number.isFinite(a.min) || !Number.isFinite(b.min)) continue;
      // 左の列のラベルは、右の列のラベルより手前で終わる
      expect(a.max).toBeLessThanOrEqual(b.min);
    }
    // ラベルは、ほかの列の柱にかからない
    for (const b of spans) {
      if (a.col === b.col || !Number.isFinite(a.min)) continue;
      for (const [x0, x1] of b.bars) expect(a.max <= x0 || a.min >= x1).toBe(true);
    }
  }
}

/** 図の上の1点を押したときに当たる項目（あとに描く項目が上に重なるので、当たるもののうち最後） */
const nodeAt = (l: FlowLayout, x: number, y: number): string | null => {
  let hit: string | null = null;
  for (const n of l.nodes) {
    const inHit = x >= n.hit.x && x <= n.hit.x + n.hit.w && y >= n.hit.y && y <= n.hit.y + n.hit.h;
    const inBar = x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h;
    if (inHit || inBar) hit = n.node.id;
  }
  return hit;
};

/** ラベルの縦の半分の高さ（1行・2行・3行） */
const labelHalf = (n: LaidNode): number => labelHalfOf(n.label?.lines ?? 1);

/**
 * 押すところと、ラベルの置き場所：
 * どの柱も、柱の上・真ん中・下のどこを押しても、その項目に当たる。ラベルの真ん中を押しても、その項目に当たる。
 * 内訳の図の内訳の列では、ラベルは自分の柱の真横（柱の中心の高さ）にあり、押せる範囲はとなりと重ならない
 */
function expectOwnTargets(l: FlowLayout, endLabels: boolean): void {
  for (const n of l.nodes) {
    const cx = n.x + n.w / 2;
    for (const y of [n.y + 0.5, n.y + n.h / 2, n.y + n.h - 0.5]) expect(nodeAt(l, cx, y), `${n.node.id} の柱（${y.toFixed(1)}）`).toBe(n.node.id);
    if (n.label) {
      const mid = n.label.anchor === 'start' ? n.label.x + n.label.width / 2 : n.label.x - n.label.width / 2;
      expect(nodeAt(l, mid, n.label.y), `${n.node.id} のラベル`).toBe(n.node.id);
    }
  }
  if (!endLabels) return;
  const items = l.nodes.filter(n => n.col === 1).sort((a, b) => a.idx - b.idx);
  for (const n of items) {
    // ラベルの中心は、自分の柱の中心の高さ
    expect(Math.abs(n.label!.y - (n.y + n.h / 2)), `${n.node.id} のラベルの高さ`).toBeLessThan(0.5);
    // ラベルの上下は、押せる範囲の中
    expect(n.hit.y).toBeLessThanOrEqual(n.label!.y - labelHalf(n) + 1e-6);
    expect(n.hit.y + n.hit.h).toBeGreaterThanOrEqual(n.label!.y + labelHalf(n) - 1e-6);
  }
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1]!;
    const b = items[i]!;
    // 押せる範囲は重ならず、ラベルどうしもはなれている
    expect(b.hit.y).toBeGreaterThanOrEqual(a.hit.y + a.hit.h - 1e-6);
    expect(b.label!.y - a.label!.y).toBeGreaterThanOrEqual(labelHalf(a) + labelHalf(b) - 1e-6);
  }
}

/**
 * 押せる範囲は、同じ列のとなりの項目の押せる範囲と、すきまを残さない（あいだを押しても、どちらかに当たる）。
 * 重なるのは、柱かラベルの高さそのものが重なるところだけ（となりの押せる範囲の上下のはしは、自分の柱かラベルの中）
 */
function expectNoDeadGaps(l: FlowLayout): void {
  const cols = new Map<number, LaidNode[]>();
  for (const n of l.nodes) cols.set(n.col, [...(cols.get(n.col) ?? []), n]);
  for (const nodes of cols.values()) {
    const ns = [...nodes].sort((a, b) => a.idx - b.idx);
    for (let i = 1; i < ns.length; i++) {
      const a = ns[i - 1]!;
      const b = ns[i]!;
      const aEnd = a.hit.y + a.hit.h;
      expect(b.hit.y, `${a.node.id} と ${b.node.id} のあいだ`).toBeLessThanOrEqual(aEnd + 1e-6);
      if (b.hit.y < aEnd - 1e-6) {
        // 重なるなら、重なりは、それぞれの柱・ラベル・柱の中心から上下 11px のどれかがかかっているところ
        const need = (n: LaidNode) => {
          const mid = n.y + n.h / 2;
          const half = labelHalf(n);
          const y = n.label?.y ?? mid;
          return { top: Math.min(n.y, y - half, mid - 11), bottom: Math.max(n.y + n.h, y + half, mid + 11) };
        };
        expect(b.hit.y, `${b.node.id} の上のはし`).toBeCloseTo(need(b).top, 6);
        expect(aEnd, `${a.node.id} の下のはし`).toBeCloseTo(need(a).bottom, 6);
      }
    }
  }
}

/** 帯の太さと柱の高さが、金額と同じ縮尺になっていること */
function expectTotalsPreserved(model: FlowModel, l: FlowLayout): void {
  expect(l.scale).toBeGreaterThan(0);
  expect(l.ribbons).toHaveLength(model.links.length);
  for (const c of model.cols) {
    for (const nd of c.nodes) {
      const n = byId(l, nd.id);
      // 柱の高さは金額に比例する（細すぎるものだけ 2px に底上げ）
      expect(n.h).toBeCloseTo(Math.max(nd.v * l.scale, 2), 6);
      const out = l.ribbons.filter(r => r.link.s === nd.id);
      const inn = l.ribbons.filter(r => r.link.t === nd.id);
      for (const side of [out, inn]) {
        if (!side.length) continue;
        // 出入りする帯の太さの合計 ＝ 帯の金額の合計 × 縮尺
        expect(sum(side.map(r => r.th))).toBeCloseTo(sum(side.map(r => r.link.v)) * l.scale, 6);
        // 帯は柱の中に、すきまなく上から積む
        const tops = side.map(r => (r.link.s === nd.id ? r.sy : r.ty)).sort((a, b) => a - b);
        expect(tops[0]).toBeCloseTo(n.y, 6);
        expect(sum(side.map(r => r.th))).toBeLessThanOrEqual(n.h + 0.05 * l.scale + 2);
      }
    }
  }
  // 列の中は、上から下へ重ならずに並ぶ
  for (let ci = 0; ci < model.cols.length; ci++) {
    const nodes = l.nodes.filter(n => n.col === ci).sort((a, b) => a.idx - b.idx);
    for (let i = 1; i < nodes.length; i++) expect(nodes[i]!.y).toBeGreaterThanOrEqual(nodes[i - 1]!.y + nodes[i - 1]!.h);
    for (const n of nodes) {
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.y + n.h).toBeLessThanOrEqual(l.height + 1e-6);
    }
  }
}

describe('流れ図の内容（モデル）', () => {
  it('全体：財源の合計と使いみちの合計が、どちらも総額と合う', () => {
    const [src, pool, use] = root.cols;
    expect(root.cols).toHaveLength(3);
    expect(sum(src!.nodes.map(n => n.v))).toBeCloseTo(budget.fy.total, 1);
    expect(sum(use!.nodes.map(n => n.v))).toBeCloseTo(budget.fy.total, 1);
    expect(pool!.nodes).toEqual([{ id: POOL_ID, name: '一般会計', v: budget.fy.total, kind: 'pool' }]);
    expect(root.links).toHaveLength(budget.src.length + budget.use.length);
    expect(sum(root.links.filter(l => l.t === POOL_ID).map(l => l.v))).toBeCloseTo(sum(budget.src.map(s => s.v)), 9);
    expect(sum(root.links.filter(l => l.s === POOL_ID).map(l => l.v))).toBeCloseTo(sum(budget.use.map(u => u.v)), 9);
  });

  it('全体：内訳のある使いみちだけ、押すと進める', () => {
    expect(findNode(root, 'social')?.drill).toBe(true);
    expect(findNode(root, 'debt')?.drill).toBe(false);
    expect(findNode(root, 'consumption')?.drill).toBeUndefined();
  });

  it('内訳：分野 → 内訳の2段だけ。内訳の合計は分野の金額で、どの内訳も分野の中の割合を持つ', () => {
    expect(social).not.toBeNull();
    const m = social!;
    expect(m.key).toBe('social');
    expect(m.endLabels).toBe(true);
    expect(m.cols.map(c => c.title)).toEqual(['分野', '内訳']);
    expect(m.cols.map(c => c.nodes.length)).toEqual([1, 7]);
    expect(m.cols[0]!.nodes[0]).toMatchObject({ id: 'social', name: '社会保障', kind: 'use', v: 39.06, theme: 'social' });
    const items = m.cols[1]!.nodes;
    expect(items.every(n => n.kind === 'item' && n.theme === 'social')).toBe(true);
    expect(sum(items.map(n => n.v))).toBeCloseTo(39.06, 6);
    // 割合は 分野の中で（年金 13.9 ÷ 39.06）。合わせると 1
    expect(findNode(m, 's-pension')?.share).toBeCloseTo(13.9 / 39.06, 9);
    expect(sum(items.map(n => n.share ?? 0))).toBeCloseTo(1, 9);
    // 帯は 分野 → 内訳 の1本ずつ。金額は内訳の金額
    expect(m.links).toHaveLength(7);
    for (const it of items) expect(m.links.find(l => l.t === it.id)).toEqual({ s: 'social', t: it.id, v: it.v, c: 'social' });
  });

  it('内訳のない使いみち・知らないIDは null', () => {
    expect(drillModel(budget, 'debt')).toBeNull();
    expect(drillModel(budget, 'nothing')).toBeNull();
  });

  it('前の形の届け先（to・recips）がファイルに残っていても、図には出さない', () => {
    const legacy = {
      ...budget,
      recips: { x: '届け先X' },
      use: [{ id: 'u', name: '使いみち', long: '', v: 3, theme: 'other', desc: '', drill: { items: [{ id: 'x', name: '内訳X', v: 3, desc: '', to: { x: 2, y: 1 } }] } }]
    } as unknown as BudgetFile;
    const m = drillModel(legacy, 'u')!;
    expect(m.cols.map(c => c.nodes.map(n => n.id))).toEqual([['u'], ['x']]);
    expect(m.links).toEqual([{ s: 'u', t: 'x', v: 3, c: 'other' }]);
    const l = lay(m, 800);
    expect(l.nodes).toHaveLength(2);
    expect(l.ribbons).toHaveLength(1);
  });

  it('内訳のIDから、親の使いみちをさがせる', () => {
    expect(parentUseOf(budget, 'f-equip')?.id).toBe('defense');
    expect(parentUseOf(budget, 'social')).toBeNull();
  });

  it('内訳を開いたときにえらぶのは、いちばん大きい内訳（同じ金額なら先の方）', () => {
    const use = (id: string): FlowUse => budget.use.find(u => u.id === id)!;
    expect(largestItem(use('social'))?.id).toBe('s-pension');
    expect(largestItem(use('defense'))?.id).toBe('f-equip');
    expect(largestItem(use('debt'))).toBeNull();
    const tie = withItems([item('a', 1), item('b', 2), item('c', 2)]);
    expect(largestItem(tie.use[0]!)?.id).toBe('b');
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

describe('流れ図の配置：全体（財源 → 一般会計 → 使いみち）', () => {
  it.each([1000, 640, 560, 480, 400, 332, 300, 260])('幅 %ipx：金額と形が合っている', width => {
    expectTotalsPreserved(root, lay(root, width));
    expectTotalsPreserved(root, lay(root, width, true));
  });

  it('幅 1000px：ラベルが重ならない。両端のラベルは図の外', () => {
    const l = lay(root, 1000);
    expect(l.outside).toBe(true);
    expect(l.narrow).toBe(false);
    expect(l.scrolled).toBe(false);
    expect(l.width).toBe(1000);
    expectNoLabelOverlap(l);
    // 財源のラベルは柱の左、使いみちのラベルは柱の右
    const src = byId(l, 'consumption');
    expect(src.side).toBe('L');
    expect(src.label).toMatchObject({ anchor: 'end', halo: false, name: '消費税', value: '26.7兆円' });
    expect(labelSpan(src)![1]).toBeLessThan(src.x);
    expect(labelSpan(src)![0]).toBeGreaterThanOrEqual(0);
    const use = byId(l, 'industry');
    expect(use.side).toBe('R');
    expect(use.label).toMatchObject({ anchor: 'start', halo: false, name: '産業・エネルギー', value: '2.2兆円' });
    expect(labelSpan(use)![0]).toBeGreaterThan(use.x + use.w);
    // 右端のラベルと「内訳に進める」しるしまで、幅に収まる
    for (const n of l.nodes.filter(x => x.col === 2)) expect(labelSpan(n)![1]).toBeLessThanOrEqual(l.width);
  });

  it('幅 300px：ラベルが重ならない。ラベルはすべて図の内側で、短い名前と「兆」を使う', () => {
    const l = lay(root, 300);
    expect(l.outside).toBe(false);
    expect(l.narrow).toBe(true);
    expect(l.scrolled).toBe(false);
    expect(l.width).toBe(300);
    expect(l.nodeW).toBe(8);
    expectNoLabelOverlap(l);
    const bond = byId(l, 'bond');
    expect(bond.side).toBe('R');
    expect(bond.label).toMatchObject({ anchor: 'start', halo: true, name: '国債', value: '29.6兆' });
    const industry = byId(l, 'industry');
    expect(industry.side).toBe('L');
    expect(industry.label).toMatchObject({ anchor: 'end', halo: true, name: '産業・エネ', value: '2.2兆' });
    // すべてのラベルが、図の幅の中にある
    for (const n of l.nodes) {
      const span = labelSpan(n);
      if (!span) continue;
      expect(span[0]).toBeGreaterThanOrEqual(0);
      expect(span[1]).toBeLessThanOrEqual(l.width);
    }
    expect(l.headers.map(h => h.text)).toEqual(['財源', '一般会計　122.3兆', '使いみち']);
  });

  it.each([1000, 760, 642, 560, 559, 480, 400, 399, 358, 332, 300])('幅 %ipx：ラベルが重ならない', width => {
    expectNoLabelOverlap(lay(root, width));
    expectNoLabelOverlap(lay(root, width, true));
  });

  it('同じ列のラベルは 15px 以上はなれる（細い項目が続くところは、ラベルを下へずらす）', () => {
    // スマホのホームに置く低めの図。教育・科学と産業・エネルギーの柱の中心は 15px より近い
    const l = lay(root, 300, true);
    const use = l.nodes.filter(n => n.col === 2 && n.label).sort((a, b) => a.label!.y - b.label!.y);
    const centers = use.map(n => n.y + n.h / 2);
    expect(Math.min(...centers.slice(1).map((c, i) => c - centers[i]!))).toBeLessThan(LABEL_GAP);
    const gaps = use.slice(1).map((n, i) => n.label!.y - use[i]!.label!.y);
    expect(Math.min(...gaps)).toBeCloseTo(LABEL_GAP, 6);
    // 細い柱（産業・エネルギー）のラベルは、柱の真横から下へずらしてある
    const industry = byId(l, 'industry');
    expect(industry.label!.y).toBeGreaterThan(industry.y + industry.h / 2);
    // ずらしても、押せる範囲は柱とラベルの両方をおおう
    expect(industry.hit.y).toBeLessThanOrEqual(industry.y);
    expect(industry.hit.y + industry.hit.h).toBeGreaterThanOrEqual(industry.label!.y + 11 - 1e-6);
  });

  it('一般会計の柱にはラベルを付けず、見出しに金額を出す', () => {
    const l = lay(root, 1000);
    expect(byId(l, POOL_ID).label).toBeNull();
    expect(l.headers.map(h => [h.text, h.anchor])).toEqual([
      ['財源（どこから）', 'end'],
      ['一般会計　122.3兆円', 'middle'],
      ['使いみち（どこへ）', 'start']
    ]);
  });

  it('「内訳に進める」しるしは、広い図の使いみち（内訳あり）にだけ付く', () => {
    const wide = lay(root, 1000);
    expect(wide.nodes.filter(n => n.chevron).map(n => n.node.id)).toEqual(['social', 'defense']);
    expect(byId(wide, 'social').chevron).toMatch(/^M991,[\d.]+l4,4l-4,4$/);
    expect(lay(root, 1000, true).nodes.some(n => n.chevron)).toBe(false);
    expect(lay(root, 300).nodes.some(n => n.chevron)).toBe(false);
  });

  it('高さ：ふつうの図は 440px（狭いと 400px）、低めの図は 310px（狭いと 290px）', () => {
    expect(lay(root, 1000).height).toBe(440);
    expect(lay(root, 479).height).toBe(400);
    expect(lay(root, 1000, true).height).toBe(310);
    expect(lay(root, 300, true).height).toBe(290);
  });

  it('列のあいだは 64px 以上。余った幅は、列のあいだに等しく配る', () => {
    const l = lay(root, 1000);
    const xs = [byId(l, 'consumption').x, byId(l, POOL_ID).x, byId(l, 'social').x];
    expect(xs[1]! - xs[0]! - l.nodeW).toBeGreaterThanOrEqual(64);
    expect(xs[1]! - xs[0]!).toBeCloseTo(xs[2]! - xs[1]!, 6);
    expect(l.need).toBeLessThanOrEqual(1000);
  });

  it('押せる範囲は、柱とラベルをおおう', () => {
    for (const width of [1000, 300]) {
      const l = lay(root, width);
      for (const n of l.nodes) {
        expect(n.hit.x).toBeLessThanOrEqual(n.x);
        expect(n.hit.x + n.hit.w).toBeGreaterThanOrEqual(n.x + n.w);
        expect(n.hit.y).toBeLessThanOrEqual(n.y);
        expect(n.hit.y + n.hit.h).toBeGreaterThanOrEqual(n.y + n.h - 1e-6);
        expect(n.hit.h).toBeGreaterThanOrEqual(22);
        const span = labelSpan(n);
        if (span) {
          expect(n.hit.x).toBeLessThanOrEqual(span[0]);
          expect(n.hit.x + n.hit.w).toBeGreaterThanOrEqual(span[1]);
          expect(n.hit.y).toBeLessThanOrEqual(n.label!.y - 11 + 1e-6);
          expect(n.hit.y + n.hit.h).toBeGreaterThanOrEqual(n.label!.y + 11 - 1e-6);
        }
      }
    }
  });

  it('押せる範囲は、となりの項目とのすきまの真ん中まで広がり、あいだを押しても何も当たらないところを残さない', () => {
    for (const width of [1000, 560, 390, 358, 300, 262]) {
      for (const coarse of [false, true]) {
        const l = layoutFlow(root, width, { fmt: fmtCho, coarse });
        expectNoDeadGaps(l);
        expectOwnTargets(l, false);
      }
    }
    // 細い使いみちが続く狭い図でも、柱と柱のあいだ（すきま）は、どちらかの項目の押せる範囲
    const l = lay(root, 358);
    const uses = l.nodes.filter(n => n.col === 2).sort((a, b) => a.idx - b.idx);
    for (let i = 1; i < uses.length; i++) {
      const a = uses[i - 1]!;
      const b = uses[i]!;
      const gapMid = (a.y + a.h + b.y) / 2;
      expect([a.node.id, b.node.id]).toContain(nodeAt(l, a.x + a.w / 2, gapMid));
    }
  });

  it('単位を変えると、ラベルの金額と必要な幅が変わる', () => {
    const cho = layoutFlow(root, 1000, { fmt: fmtCho });
    const pc = layoutFlow(root, 1000, { fmt: fmt.pc });
    expect(byId(pc, 'social').label!.value).toBe('約31.9万円');
    expect(pc.need).toBeGreaterThan(cho.need);
    expectNoLabelOverlap(pc);
    expectNoLabelOverlap(layoutFlow(root, 300, { fmt: fmt.man }));
  });

  it('幅が 260px より狭くても、260px として配置する', () => {
    const l = lay(root, 120);
    expect(l.available).toBe(260);
    expect(l.scrolled).toBe(true);
    expect(l.width).toBe(l.need);
    expectNoLabelOverlap(l);
  });
});

describe('流れ図の配置：内訳（分野 → 内訳）', () => {
  /** ラベルがすべて図の幅の中にあること */
  const expectLabelsInside = (l: FlowLayout): void => {
    for (const n of l.nodes) {
      const span = labelSpan(n);
      if (!span) continue;
      expect(span[0]).toBeGreaterThanOrEqual(0);
      expect(span[1]).toBeLessThanOrEqual(l.width + 1e-6);
    }
  };

  it.each([1000, 760, 600, 560, 559, 480, 400, 390, 360, 332, 300, 260])('幅 %ipx：金額と形が合い、ラベルが重ならず、図の中に収まる', width => {
    for (const m of [social!, defense!]) {
      for (const compact of [false, true]) {
        const l = lay(m, width, compact);
        expectTotalsPreserved(m, l);
        expectNoLabelOverlap(l);
        expectLabelsInside(l);
        // 内訳のラベルは、いつも柱の右に、名前を省かずに出す
        for (const n of l.nodes.filter(x => x.col === 1)) {
          expect(n.side).toBe('R');
          expect(n.label).toMatchObject({ anchor: 'start', halo: false, name: n.node.name, share: sharePct(n.node.share!) });
          expect(n.label!.x).toBeGreaterThan(n.x + n.w);
        }
      }
    }
  });

  it('幅 1000px：分野のラベルは柱の左、内訳のラベルは柱の右（金額と、分野の中の割合）', () => {
    const l = lay(social!, 1000);
    expect(l.outside).toBe(true);
    expect(l.scrolled).toBe(false);
    expect(byId(l, 'social')).toMatchObject({ side: 'L' });
    expect(byId(l, 'social').label).toMatchObject({ anchor: 'end', name: '社会保障', value: '39.1兆円', share: null, lines: 1 });
    expect(byId(l, 's-pension').label).toMatchObject({ name: '年金', value: '13.9兆円', share: '35.6%', lines: 1 });
    expect(byId(l, 's-work').label).toMatchObject({ name: '雇用・労災', share: '0.7%' });
    expect(l.headers.map(h => [h.text, h.anchor])).toEqual([
      ['分野', 'end'],
      ['内訳（社会保障の中の割合）', 'start']
    ]);
    // 内訳の図には「内訳に進める」しるしはない
    expect(l.nodes.some(n => n.chevron)).toBe(false);
  });

  it('幅 390px：分野の柱にはラベルを付けず（見出しにある）、内訳のラベルを右の外側に1行で置く', () => {
    const l = lay(social!, 390);
    expect(l.outside).toBe(false);
    expect(l.narrow).toBe(true);
    expect(l.scrolled).toBe(false);
    expect(byId(l, 'social').label).toBeNull();
    expect(byId(l, 's-pension').label).toMatchObject({ name: '年金', value: '13.9兆', share: '35.6%', lines: 1 });
    // 列のあいだは 40px 以上
    expect(byId(l, 's-pension').x - byId(l, 'social').x - l.nodeW).toBeGreaterThanOrEqual(40);
    // 分野の柱も押せる
    expect(byId(l, 'social').hit.h).toBeGreaterThanOrEqual(22);
  });

  it('1行で入らない名前は、名前と金額を2行に分ける（ラベルのあいだは 28px）', () => {
    const long = '陸海空をまとめる部門（統合幕僚監部）';
    const m: FlowModel = {
      key: 'g',
      endLabels: true,
      cols: [
        { title: '分野', nodes: [{ id: 'g', name: '分野', v: 3, kind: 'use' }] },
        {
          title: '内訳',
          nodes: [
            { id: 'a', name: long, v: 2, kind: 'item', share: 2 / 3 },
            { id: 'b', name: 'B', v: 1, kind: 'item', share: 1 / 3 }
          ]
        }
      ],
      links: [
        { s: 'g', t: 'a', v: 2, c: null },
        { s: 'g', t: 'b', v: 1, c: null }
      ]
    };
    const l = lay(m, 300);
    const a = byId(l, 'a');
    expect(a.label).toMatchObject({ lines: 2, name: long, value: '2.0兆', share: '66.7%' });
    expect(l.scrolled).toBe(false);
    // 1行に並べると幅をこえる長さで、2行なら入る
    const one = textWidth(long) + 7 + textWidth('2.0兆') + 7 + textWidth('66.7%');
    expect(a.label!.x + one).toBeGreaterThan(l.width);
    expect(a.label!.width).toBeCloseTo(Math.max(textWidth(long), textWidth('2.0兆') + 7 + textWidth('66.7%')), 6);
    expect(Math.abs(byId(l, 'b').label!.y - a.label!.y)).toBeGreaterThanOrEqual(LABEL_GAP_2 - 1e-6);
    expectNoLabelOverlap(l);
    expectLabelsInside(l);
    // 押せる範囲は、2行のラベル（中心から上下 14px）をおおう
    expect(a.hit.y).toBeLessThanOrEqual(a.label!.y - 14 + 1e-6);
    expect(a.hit.y + a.hit.h).toBeGreaterThanOrEqual(a.label!.y + 14 - 1e-6);
    // 幅があれば1行のまま
    expect(byId(lay(m, 1000), 'a').label!.lines).toBe(1);
  });

  it('2行でも入らない名前は、名前を2行に折り返し、金額を3行目に置く（入る名前は2行のまま。わくは 44px）', () => {
    // 防衛の内訳と同じ名前。幅 262px は、幅 320px の画面での図の幅
    const long = '陸海空をまとめる部門（統合幕僚監部）';
    const m = drillModel(withItems([item('a', 2), item(long, 0.1), item('b', 1)]), 'g')!;
    const two = lay(m, 1000);
    expect(byId(two, long).label!.lines).toBe(1);
    const l = lay(m, 262);
    expect(l.scrolled).toBe(false);
    const n = byId(l, long);
    expect(n.label).toMatchObject({ lines: 3, name: long, nameLines: ['陸海空をまとめる部門', '（統合幕僚監部）'], value: '1,000億円' });
    expect(n.label!.width).toBeCloseTo(Math.max(textWidth('陸海空をまとめる部門'), textWidth('（統合幕僚監部）'), textWidth('1,000億円') + 7 + textWidth(n.label!.share!)), 6);
    expect(n.label!.x + n.label!.width).toBeLessThanOrEqual(l.width);
    // 入る名前は、折り返さない
    expect(byId(l, 'a').label).toMatchObject({ lines: 2, nameLines: ['a'] });
    // 3行のラベルのわくは 44px：細い柱でも、となりのラベルと重ならない
    expect(SLOT_3).toBe(44);
    expectOwnTargets(l, true);
    expectNoLabelOverlap(l);
    expectLabelsInside(l);
    expect(n.hit.h).toBeGreaterThanOrEqual(SLOT_3 - 1e-6);
  });

  it('名前を折り返しても入らないほど長い名前は、図を必要な幅で描いて横スクロールにする', () => {
    const long = '長い名前'.repeat(12);
    const m = drillModel(withItems([item(long, 2), item('b', 1)]), 'g')!;
    const l = lay(m, 300);
    expect(l.scrolled).toBe(true);
    expect(l.width).toBe(l.need);
    // いちばん短くなるように折り返した3行
    expect(byId(l, long).label).toMatchObject({ lines: 3, nameLines: ['長い名前'.repeat(6), '長い名前'.repeat(6)] });
    expectNoLabelOverlap(l);
    expectLabelsInside(l);
  });

  it('入りきるぎりぎりの幅までは横スクロールにしない（全体の図は必要な幅 − 8px、内訳の図はラベルが外側なので − 6px）', () => {
    // 全体の図（狭い画面の置き方のまま、幅だけ変える）
    const need = lay(root, 399).need;
    expect(need).toBeGreaterThanOrEqual(260 + 9);
    expect(need).toBeLessThan(400);
    expect(lay(root, need - 8).scrolled).toBe(false);
    expect(lay(root, need - 9).scrolled).toBe(true);
    // 内訳の図：2行のラベルで入るのは、必要な幅 − 6px まで。それより狭いと、名前を折り返した3行のラベル
    const m = drillModel(withItems([item('陸海空をまとめる部門（統合幕僚監部）', 2), item('b', 1)]), 'g')!;
    const two = lay(m, 300);
    expect(two.nodes.find(n => n.node.id !== 'g')!.label!.lines).toBe(2);
    expect(two.need).toBeGreaterThanOrEqual(260 + 7);
    const edge = lay(m, two.need - 6);
    expect(edge.scrolled).toBe(false);
    expect(edge.nodes.find(n => n.node.id !== 'g')!.label!.lines).toBe(2);
    for (const n of edge.nodes) if (n.label) expect(n.label.x + n.label.width).toBeLessThanOrEqual(edge.width);
    const wrapped = lay(m, two.need - 7);
    expect(wrapped.scrolled).toBe(false);
    expect(wrapped.nodes.find(n => n.node.id !== 'g')!.label!.lines).toBe(3);
    // 3行のラベルでも入らなくなる幅から、横スクロール（必要な幅 − 6px までは入る）
    const m3 = drillModel(withItems([item('長い名前'.repeat(10), 2), item('b', 1)]), 'g')!;
    const three = lay(m3, 260);
    expect(three.nodes.find(n => n.node.id !== 'g')!.label!.lines).toBe(3);
    expect(three.need).toBeGreaterThanOrEqual(260 + 7);
    const edge3 = lay(m3, three.need - 6);
    expect(edge3.scrolled).toBe(false);
    for (const n of edge3.nodes) if (n.label) expect(n.label.x + n.label.width).toBeLessThanOrEqual(edge3.width);
    expect(lay(m3, three.need - 7).scrolled).toBe(true);
  });

  it('名前を2行に分けるところ：かっこの前など切れ目のよいところを先に。閉じかっこ・句読点の前、開きかっこのあと、数字の中では分けない', () => {
    const w = (s: string): number => textWidth(s);
    expect(splitName('陸海空をまとめる部門（統合幕僚監部）', 200)).toEqual(['陸海空をまとめる部門', '（統合幕僚監部）']);
    // 「・」のあとも切れ目のよいところ。入る切れ目のうち、2行の長さがなるべくそろうほう
    expect(splitName('上下水道・ごみ処理・公園', w('上下水道・ごみ処理・'))).toEqual(['上下水道・', 'ごみ処理・公園']);
    expect(splitName('あ・いいいいいいいい・う', w('いいいいいいいい・う'))).toEqual(['あ・', 'いいいいいいいい・う']);
    // 切れ目のよいところが入るなら、長さのそろうほかの切れ目よりも先にえらぶ
    expect(splitName('あいうえおかき・くけ', 1000)).toEqual(['あいうえおかき・', 'くけ']);
    // 切れ目のよいところで入らなければ、ほかの文字のあいだで分ける（長さがそろうところ）
    expect(splitName('あいうえおかきくけこ', w('あいうえお'))).toEqual(['あいうえお', 'かきくけこ']);
    // 閉じかっこ・句読点・のばす音・小さい仮名の前と、開きかっこのあとでは分けない
    for (const name of ['ああ）いい', 'ああ、いい', 'エネルギー', 'ショップ', '（ああ）']) {
      const [a, b] = splitName(name, 1000)!;
      expect(['）', '、', 'ー', 'ョ', 'ッ'].includes([...b][0]!), name).toBe(false);
      expect(a.endsWith('（'), name).toBe(false);
    }
    // 数字と英字の中では分けない
    const n = splitName('予算1,900億円', 1000)!;
    expect(/[0-9,]$/.test(n[0]) && /^[0-9,]/.test(n[1])).toBe(false);
    // どこで分けても入らなければ、長いほうの行がいちばん短くなるところ
    expect(splitName('あいうえおかきくけこ', 10)).toEqual(['あいうえお', 'かきくけこ']);
    // 分けられないもの
    expect(splitName('あ', 100)).toBeNull();
    expect(splitName('', 100)).toBeNull();
    expect(splitName('1234', 10)).toBeNull();
  });

  it('単位を変えても、割合は分野の中の割合のまま', () => {
    const l = layoutFlow(social!, 1000, { fmt: fmt.pc });
    expect(byId(l, 's-pension').label).toMatchObject({ value: '約11.4万円', share: '35.6%' });
    expectNoLabelOverlap(l);
    expectNoLabelOverlap(layoutFlow(social!, 390, { fmt: fmt.man }));
  });

  it('列が2つでない図では、内訳の置き方を使わない', () => {
    const three: FlowModel = { ...root, endLabels: true };
    const l = lay(three, 1000);
    expect(byId(l, 'consumption').side).toBe('L');
    expect(byId(l, 'social').label).toMatchObject({ share: null, lines: 1 });
    expectNoLabelOverlap(l);
  });

  it('項目の多い列に合わせて、高さを足す（1項目あたり 27px）', () => {
    const many: FlowModel = {
      key: 'x',
      cols: [
        { title: 'A', nodes: [{ id: 'a', name: 'A', v: 20, kind: 'use' }] },
        { title: 'B', nodes: Array.from({ length: 20 }, (_, i) => ({ id: `b${i}`, name: `項目${i}`, v: 1, kind: 'item' as const })) }
      ],
      links: Array.from({ length: 20 }, (_, i) => ({ s: 'a', t: `b${i}`, v: 1, c: null }))
    };
    const l = lay(many, 800);
    expect(l.height).toBe(26 + 8 + 20 * 27);
    expectNoLabelOverlap(l);
    expectTotalsPreserved(many, l);
    const ends = lay({ ...many, endLabels: true }, 390);
    expectNoLabelOverlap(ends);
    expectTotalsPreserved(many, ends);
  });

  it('空の列や、行き先のない帯があっても止まらない', () => {
    const odd: FlowModel = {
      key: 'x',
      cols: [
        { title: 'A', nodes: [{ id: 'a', name: 'A', v: 2, kind: 'use' }] },
        { title: '空', nodes: [] },
        { title: 'B', nodes: [{ id: 'b', name: 'B', v: 2, kind: 'item' }] }
      ],
      links: [
        { s: 'a', t: 'b', v: 2, c: null },
        { s: 'a', t: 'ない', v: 1, c: null }
      ]
    };
    const l = lay(odd, 600);
    expect(l.nodes.map(n => n.node.id)).toEqual(['a', 'b']);
    expect(l.ribbons).toHaveLength(1);
    expect(lay({ key: 'x', cols: [], links: [] }, 600).nodes).toEqual([]);
  });
});

describe('流れ図の部品', () => {
  it('帯の形：太い帯は上下に 0.75px のすきま、細い帯は 0.8px を下回らない', () => {
    expect(ribbonPath(10, 20, 110, 40, 10)).toBe('M10.0,20.8C60.0,20.8 60.0,40.8 110.0,40.8L110.0,49.3C60.0,49.3 60.0,29.3 10.0,29.3Z');
    expect(ribbonPath(0, 0, 100, 0, 0.1)).toBe('M0.0,0.0C50.0,0.0 50.0,0.0 100.0,0.0L100.0,0.8C50.0,0.8 50.0,0.8 0.0,0.8Z');
  });

  it('押せる範囲（縦）：すきまの真ん中で接し、重なるわくはそのまま、列のはしは外があいていれば 44px まで広げる', () => {
    // すきまのある3つ（10〜30・40〜50・80〜90）：あいだは真ん中（35・65）で接する。上と下のはしは、44px になるまで外へ
    const s = [
      { top: 10, bottom: 30 },
      { top: 40, bottom: 50 },
      { top: 80, bottom: 90 }
    ];
    expect(hitOf(s, 0, -50, 200)).toEqual({ y: 35 - 44, h: 44 });
    expect(hitOf(s, 1, -50, 200)).toEqual({ y: 35, h: 30 });
    expect(hitOf(s, 2, -50, 200)).toEqual({ y: 65, h: 44 });
    // 上のはし（lo）より上には広げない。足りないぶんは、そこまで
    expect(hitOf(s, 0, 5, 200)).toEqual({ y: 5, h: 30 });
    // 下のはし（hi）より下には広げない
    expect(hitOf(s, 2, 0, 95)).toEqual({ y: 65, h: 30 });
    // 重なるわく（10〜32 と 30〜52）：自分のわくのまま（柱とラベルを切らない）
    const o = [
      { top: 10, bottom: 32 },
      { top: 30, bottom: 52 },
      { top: 70, bottom: 92 }
    ];
    expect(hitOf(o, 0, 0, 200).y + hitOf(o, 0, 0, 200).h).toBe(32);
    expect(hitOf(o, 1, 0, 200)).toEqual({ y: 30, h: 31 });
    // 列に1つだけ：上下に半分ずつ広げる。上が詰まっていれば、のこりは下へ
    expect(hitOf([{ top: 50, bottom: 60 }], 0, 0, 200)).toEqual({ y: 33, h: 44 });
    expect(hitOf([{ top: 20, bottom: 30 }], 0, 16, 200)).toEqual({ y: 16, h: 44 });
    // もう 44px 以上あれば、はしでも広げない
    expect(hitOf([{ top: 50, bottom: 100 }], 0, 0, 200)).toEqual({ y: 50, h: 50 });
    expect(hitOf([], 0, 0, 200)).toEqual({ y: 0, h: 0 });
  });

  it('押せる範囲（縦）：44px に足りない項目は、すきまの向こうのとなりが 44px 以上のままでいられるぶん、すきまを多くもらう', () => {
    // 0〜60・80〜90・110〜170：真ん中で接すると、まん中の項目は 70〜100 の 30px。
    // 上のすきま（60〜80）は、上の項目のわくの下端（60）まで、下のすきま（90〜110）は、足りない 4px だけもらって 44px に
    const s = [
      { top: 0, bottom: 60 },
      { top: 80, bottom: 90 },
      { top: 110, bottom: 170 }
    ];
    expect(hitOf(s, 0, 0, 300)).toEqual({ y: 0, h: 60 });
    expect(hitOf(s, 1, 0, 300)).toEqual({ y: 60, h: 44 });
    expect(hitOf(s, 2, 0, 300)).toEqual({ y: 104, h: 66 });
    // となりは 44px を割らない（0〜40・50〜60、下のはしが 60：真ん中の 45 で接すると、上は 45px・下は 15px。上がゆずれるのは 1px だけ）
    const t = [
      { top: 0, bottom: 40 },
      { top: 50, bottom: 60 }
    ];
    expect(hitOf(t, 0, 0, 60)).toEqual({ y: 0, h: 44 });
    expect(hitOf(t, 1, 0, 60)).toEqual({ y: 44, h: 16 });
    // どちらも足りなければ、真ん中のまま（10〜30・40〜50・80〜90 で、上のはしが 5 のとき）
    const u = [
      { top: 10, bottom: 30 },
      { top: 40, bottom: 50 },
      { top: 80, bottom: 90 }
    ];
    expect(hitOf(u, 1, 5, 95)).toEqual({ y: 35, h: 30 });
    // 譲り合っても、となりと接して重ならない（すきまを残さない）
    for (const slots of [s, t, u]) {
      for (let j = 1; j < slots.length; j++) {
        const a = hitOf(slots, j - 1, 0, 300);
        expect(hitOf(slots, j, 0, 300).y).toBeCloseTo(a.y + a.h, 9);
      }
    }
  });

  it('ラベルを上から 15px ずつはなし、下にはみ出したら下から詰め直す', () => {
    const a = [{ y: 10 }, { y: 12 }, { y: 14 }];
    spreadLabels(a, 15, 0, 100);
    expect(a.map(l => l.y)).toEqual([10, 25, 40]);
    const b = [{ y: 80 }, { y: 82 }, { y: 84 }];
    spreadLabels(b, 15, 0, 100);
    expect(b.map(l => l.y)).toEqual([70, 85, 100]);
    const c = [{ y: 50 }, { y: -5 }];
    spreadLabels(c, 15, 6, 100);
    expect(c.map(l => l.y)).toEqual([6, 50]);
    const none: { y: number }[] = [];
    spreadLabels(none, 15, 0, 100);
    expect(none).toEqual([]);
  });

  it('えらんだ項目の近く（つながる帯と、となりの項目）', () => {
    const l = lay(root, 1000);
    const near = neighborhood(l, 'social');
    expect([...near.nodes].sort()).toEqual([POOL_ID, 'social'].sort());
    expect(near.ribbons.size).toBe(1);
    const pool = neighborhood(l, POOL_ID);
    expect(pool.nodes.size).toBe(1 + budget.src.length + budget.use.length);
    expect(pool.ribbons.size).toBe(l.ribbons.length);
  });
});

describe('実際のデータ（yukue/data/budget/current.json）', () => {
  const file = fileURLToPath(new URL('../../../data/budget/current.json', import.meta.url));
  const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

  it.skipIf(!real)('全体の図：幅 1000px と 300px でラベルが重ならず、金額と形が合う', () => {
    const m = rootModel(real!);
    for (const width of [1000, 300]) {
      const l = lay(m, width);
      expect(l.scrolled).toBe(false);
      expectNoLabelOverlap(l);
      expectTotalsPreserved(m, l);
    }
  });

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
      expect(sum(m.links.map(l => l.v)), u.id).toBeCloseTo(sum(items.map(n => n.v)), 9);
      // 割合は、分野の正確な金額に対するもの（図の項目の金額は正確な金額。lib/flowModel.ts）
      const group = m.cols[0]!.nodes[0]!;
      expect(group.v, u.id).toBeCloseTo(u.exact!.oku / 1e4, 12);
      for (const n of items) expect(n.share, n.id).toBeCloseTo(n.v / group.v, 9);
    }
  });

  it.skipIf(!real)('内訳の図：幅 1000・560・390・360・300・282・262・260px でラベルが重ならず、名前を省かずに図の中に収まる（横スクロールなし）', () => {
    // 282px・262px は、幅 340px・320px の画面での図の幅
    for (const u of real!.use) {
      const m = drillModel(real!, u.id)!;
      for (const width of [1000, 560, 390, 360, 300, 282, 262, 260]) {
        const l = lay(m, width);
        expect(l.scrolled, `${u.id} ${width}`).toBe(false);
        expectNoLabelOverlap(l);
        expectTotalsPreserved(m, l);
        for (const n of l.nodes.filter(x => x.col === 1)) {
          expect(n.label?.name).toBe(n.node.name);
          expect(n.label!.nameLines.join('')).toBe(n.node.name);
          expect(n.label!.x + n.label!.width).toBeLessThanOrEqual(l.width + 1e-6);
        }
      }
      // 260px（いちばん狭い画面）でも、ラベルは重ならない
      expectNoLabelOverlap(lay(m, 260));
    }
  });

  it.skipIf(!real)('内訳の図：電話の幅（300〜430px）も広い幅も、どの柱を押してもその項目に当たり、ラベルは自分の柱の真横にある', () => {
    for (const u of real!.use) {
      const m = drillModel(real!, u.id)!;
      for (const width of [260, 262, 282, 300, 320, 340, 360, 375, 390, 414, 430, 480, 560, 600, 760, 1000]) {
        for (const coarse of [false, true]) {
          const l = layoutFlow(m, width, { fmt: fmtCho, coarse });
          expectOwnTargets(l, true);
          expectTotalsPreserved(m, l);
          expectNoLabelOverlap(l);
          const items = l.nodes.filter(n => n.col === 1);
          // 押せる高さ：指で押す画面は 44px 以上、ほかは 22px 以上
          for (const n of items) expect(n.hit.h, `${u.id} ${width} ${n.node.id}`).toBeGreaterThanOrEqual((coarse ? SLOT_TOUCH : SLOT_1) - 1e-6);
          // ラベルも柱も図の中
          for (const n of items) {
            expect(n.label!.y - labelHalf(n)).toBeGreaterThanOrEqual(0);
            expect(n.label!.y + labelHalf(n)).toBeLessThanOrEqual(l.height);
          }
        }
      }
    }
  });

  it.skipIf(!real)('全体の図：どの幅でも、どの柱を押してもその項目に当たる', () => {
    const m = rootModel(real!);
    for (const width of [300, 320, 360, 390, 430, 480, 560, 760, 1000]) expectOwnTargets(lay(m, width), false);
  });

  it.skipIf(!real)('全体の図と内訳の図：どの幅でも、となりの項目とのあいだに、押しても何も当たらないすきまを残さない', () => {
    const models = [rootModel(real!), ...real!.use.flatMap(u => drillModel(real!, u.id) ?? [])];
    for (const m of models) {
      for (const width of [262, 282, 300, 320, 358, 390, 430, 560, 760, 1000]) {
        for (const coarse of [false, true]) {
          const l = layoutFlow(m, width, { fmt: fmtCho, coarse });
          expectNoDeadGaps(l);
          expectOwnTargets(l, m.key !== 'root');
        }
      }
    }
  });

  it.skipIf(!real)('防衛の内訳：幅 320px の画面（図の幅 262px）では、統合幕僚監部の名前を2行に折り返し、横スクロールにしない', () => {
    const m = drillModel(real!, 'defense')!;
    const name = real!.use.find(u => u.id === 'defense')!.drill!.items.reduce((a, b) => (textWidth(b.name) > textWidth(a.name) ? b : a)).name;
    for (const coarse of [false, true]) {
      const l = layoutFlow(m, 262, { fmt: fmtCho, coarse });
      expect(l.scrolled).toBe(false);
      const n = l.nodes.find(x => x.node.name === name)!;
      expect(n.label!.lines).toBe(3);
      expect(n.label!.nameLines).toHaveLength(2);
      expect(n.label!.nameLines.join('')).toBe(name);
      // 3行にするのは、入らない名前だけ。ほかの内訳（防衛省の本省（大臣官房・各局）も）は2行のまま、図の中に入る
      for (const o of l.nodes.filter(x => x.col === 1 && x !== n)) {
        expect(o.label!.lines, o.node.id).toBe(2);
        expect(o.label!.x + o.label!.width, o.node.id).toBeLessThanOrEqual(l.width);
      }
    }
  });

  it.skipIf(!real)('内訳の図の高さ：細い項目が続く防衛は、電話の幅で高くなる（ラベルを柱からずらさないかわりに）', () => {
    const m = drillModel(real!, 'defense')!;
    const fine = layoutFlow(m, 390, { fmt: fmtCho });
    const touch = layoutFlow(m, 390, { fmt: fmtCho, coarse: true });
    expect(fine.height).toBeGreaterThan(400);
    expect(touch.height).toBeGreaterThan(fine.height);
    // わくが入りきる図（同じくらいの2つの内訳）は、もとの高さのまま
    const even = drillModel(withItems([item('a', 2), item('b', 1.5)]), 'g')!;
    expect(layoutFlow(even, 1000, { fmt: fmtCho }).height).toBe(440);
    expect(layoutFlow(even, 390, { fmt: fmtCho, coarse: true }).height).toBe(400);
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
