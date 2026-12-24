import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fmtOku as serverFmtOku, amountText as serverAmountText } from '../../../server/src/text.ts';
import { localAnswer } from '../chat/local.ts';
import { screenLabel } from '../chat/screen.ts';
import type { ChatContext } from '../chat/types.ts';
import { isBudget } from '../data/load.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel } from '../test/fixtures.ts';
import type { BudgetFile, DrillItem, ExactAmount, FlowSource, FlowUse } from '../types.ts';
import { changeOf, changeText, flowRows, sentences } from './flowDetail.ts';
import { drillModel, rootModel, type FlowModel } from './flowModel.ts';
import { amountText, fmtCho, fmtOku, makeFormatters } from './format.ts';
import { amountLabel, spendingBar } from './home.ts';
import { amountIn } from './money/amounts.ts';
import { catsNote } from './projects.ts';
import { budgetCorpus } from './search/corpora.ts';
import { rowAmount } from './search/view.ts';

/**
 * 画面に出す予算の金額が、公表の金額（yukue/data/budget/fy2026.json の exact.oku。出どころは yukue/docs/budget-sources.md）と同じか。
 * 決まり：億円で出す金額は、公表の金額を億円に四捨五入したもの。1兆円からは兆円の小数1桁（これも公表の金額から）。
 * 0.01兆円に丸めた v から億円を出すと、公表とずれる（雇用・労災 0.05兆円 → 500億円。公表は456億円）。
 * お金の流れの図・説明の欄・表、ホームのお金の帯、事業の一覧のくらべの文、かんたん応答、さがす画面の予算の項目、サーバーの道具（server/src/text.ts）が、
 * どれも同じ文字を出すことを確かめる
 */
const file = fileURLToPath(new URL('../../../data/budget/fy2026.json', import.meta.url));
const budget = JSON.parse(readFileSync(file, 'utf8')) as BudgetFile;

/** 公表の金額（億円）を、決まりどおりに書いたもの（このテストだけの、別の書き方で出す） */
const official = (oku: number): string => {
  const r = Math.round(oku);
  return r >= 1e4 ? `${(Math.round(r / 1000) / 10).toFixed(1)}兆円` : `${r.toLocaleString('ja-JP')}億円`;
};

type Node = (FlowSource | FlowUse | DrillItem) & { exact?: ExactAmount };
const items = budget.use.flatMap(u => (u.drill?.items ?? []).map(it => ({ u, it })));
const nodes: Node[] = [...budget.src, ...budget.use, ...items.map(x => x.it)];
const byId = new Map<string, Node>(nodes.map(n => [n.id, n]));
const okuOf = (id: string): number => (id === 'pool' ? budget.fy.exact!.oku : byId.get(id)!.exact!.oku);

function ctx(): ChatContext {
  const model = makeModel({ budget });
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
  const st = new AppStore(model, env).getState();
  return { model, state: st, screen: screenLabel(model, st), today: '2026-12-03' };
}

const models = (): FlowModel[] => [rootModel(budget), ...budget.use.map(u => drillModel(budget, u.id)).filter((m): m is FlowModel => !!m)];

describe('予算の金額は、公表の金額を億円に四捨五入したもの（実際のデータ）', () => {
  it('読み込みを通り、総額・財源・使いみち・内訳のすべてに公表の金額（exact）がある（ないと、億円の金額を正しく出せない）', () => {
    expect(isBudget(budget)).toBe(true);
    expect(budget.fy.exact).toBeTruthy();
    expect(items.length).toBeGreaterThan(0);
    for (const n of nodes) expect(n.exact, n.id).toBeTruthy();
  });

  it('1兆円に満たない内訳は、億円の公表の金額のとおりに出す（0.01兆円の v からは出さない）', () => {
    const small = items.filter(x => x.it.v < 1);
    expect(small.length).toBeGreaterThanOrEqual(23);
    expect(fmtOku(okuOf('s-work'))).toBe('456億円');
    expect(fmtOku(okuOf('l-special'))).toBe('8,156億円');
    expect(fmtOku(okuOf('f-local'))).toBe('233億円');
    expect(fmtOku(okuOf('i-disaster'))).toBe('618億円');
    // 1兆円をこえるものも、公表の金額から（海上自衛隊 23,456.95億円 → 2.3兆円。v の 2.35 からだと 2.4兆円）
    expect(fmtOku(okuOf('f-msdf'))).toBe('2.3兆円');
    for (const n of nodes) expect(amountText(n), n.id).toBe(official(n.exact!.oku));
  });

  it('お金の流れ：図の項目・図のラベル・表の行・説明の欄の大きな金額が、公表の金額と同じ', () => {
    for (const m of models()) {
      for (const nd of m.cols.flatMap(c => c.nodes)) expect(fmtCho(nd.v), `${m.key}/${nd.id}`).toBe(official(okuOf(nd.id)));
      // 図の金額（数字と単位を、分けて書く）
      const amount = amountIn(makeFormatters(budget.fy.total, budget.fy.pop), 'cho');
      for (const nd of m.cols.flatMap(c => c.nodes)) {
        const a = amount({ id: nd.id, name: nd.name, oku: nd.v * 1e4 });
        expect(a.num + a.unit, `${m.key}/${nd.id}`).toBe(official(okuOf(nd.id)));
      }
      for (const r of flowRows(budget, m)) expect(fmtCho(r.node.v), r.node.id).toBe(official(okuOf(r.node.id)));
    }
  });

  it('お金の流れ：金額と、となりに出す前年度からの増減が合う（公表の金額を億円にしたものの差と、1億円の内）', () => {
    for (const m of models())
      for (const nd of m.cols.flatMap(c => c.nodes)) {
        const ch = changeOf(budget, nd);
        if (!ch) continue;
        const e = nd.kind === 'pool' ? budget.fy.exact! : byId.get(nd.id)!.exact!;
        const shownDiff = Math.round(e.oku) - Math.round(e.okuPrev);
        const t = changeText(ch);
        const amount = t.dir === 'flat' ? 0 : (t.dir === 'up' ? 1 : -1) * Math.round(Math.abs(ch.sen) / 1e5);
        expect(Math.abs(shownDiff - amount), nd.id).toBeLessThanOrEqual(1);
      }
  });

  it('ホームのお金の帯：総額と使いみちの金額は、お金の流れの画面と同じ文字。帯の長さと順は公表の金額の割合', () => {
    const bar = spendingBar(budget);
    const root = rootModel(budget);
    const flowText = new Map(root.cols.flatMap(c => c.nodes).map(n => [n.id, fmtCho(n.v)]));
    expect(amountLabel(bar.totalAmount)).toBe(official(budget.fy.exact!.oku));
    expect(amountLabel(bar.totalAmount)).toBe(flowText.get('pool'));
    expect(bar.segments).toHaveLength(budget.use.length);
    const sum = budget.use.reduce((t, u) => t + u.exact!.oku, 0);
    for (const s of bar.segments) {
      expect(amountLabel(s.amount), s.id).toBe(official(okuOf(s.id)));
      expect(amountLabel(s.amount), s.id).toBe(flowText.get(s.id));
      expect(s.share, s.id).toBeCloseTo(okuOf(s.id) / sum, 12);
    }
    const order = [...budget.use].sort((a, b) => b.exact!.oku - a.exact!.oku).map(u => u.id);
    expect(bar.segments.map(s => s.id)).toEqual(order);
    expect(bar.largest?.id).toBe(order[0]);
  });

  it('事業の一覧のくらべの文：予算の資料の金額は、お金の流れの画面と同じ文字', () => {
    for (const { it: d } of items) {
      if (!d.cats?.length) continue;
      const v = drillModel(budget, items.find(x => x.it.id === d.id)!.u.id)!.cols[1]!.nodes.find(n => n.id === d.id)!.v;
      const note = catsNote(d.cats, { general: 1e12, count: 1 }, v);
      expect(note, d.id).toContain(`予算の資料の ${official(d.exact!.oku)} `);
    }
    // 雇用・労災：一般会計の分 190億円と、予算の資料 456億円
    expect(catsNote(['雇用労災対策費'], { general: 190e8, count: 213 }, okuOf('s-work') / 1e4)).toContain('予算の資料の 456億円 とは合いません');
  });

  it('かんたん応答：分野・内訳・財源の答えの金額が、公表の金額と同じ', () => {
    const c = ctx();
    for (const { u, it } of items) {
      if (it.name === u.name) continue;
      expect(localAnswer(`${it.name}について教えて`, c).text, it.id).toMatch(new RegExp(`^${it.name.replace(/[()（）・]/g, m => '\\' + m)}は${official(it.exact!.oku).replace('.', '\\.')}で、`));
    }
    const local = localAnswer('地方交付税について教えて', c).text;
    expect(local).toContain('内訳で大きいのは地方交付税（20.1兆円）と地方特例交付金（8,156億円）です。');
    expect(local).not.toContain('8,200億円');
    const social = localAnswer('社会保障は何に使われているの？', c);
    // 図の金額（Dock.tsx が fmtCho で書く）も公表の金額
    for (const f of social.figure!.items) expect(fmtCho(f.v), f.name).toBe(official(items.find(x => x.it.name === f.name)!.it.exact!.oku));
    const revenue = localAnswer('税収はどこから来ている？', c).text;
    for (const s of budget.src) expect(revenue, s.id).toContain(`${s.short ?? s.name}（${official(s.exact!.oku)}）`);
  });

  it('さがす画面：予算の項目（財源・使いみち・内訳）の行の金額が、公表の金額と同じ。棒と並べ方の金額も公表の金額', () => {
    const c = budgetCorpus(budget);
    expect(c.docs.length).toBe(nodes.length);
    const seen = new Set<string>();
    for (let i = 0; i < c.docs.length; i++) {
      const hit = c.hit(i);
      const n = byId.get(hit.id)!;
      seen.add(hit.id);
      // 画面の行（SearchView の Row）が出す文字は rowAmount（amount があればそれ）
      expect(hit.amount, hit.id).toBeDefined();
      const row = rowAmount(hit)!;
      expect(row.num + row.unit, hit.id).toBe(official(n.exact!.oku));
      expect(hit.yen! / 1e8, hit.id).toBeCloseTo(n.exact!.oku, 4);
      expect(c.docs[i]!.rank / 1e8, hit.id).toBeCloseTo(n.exact!.oku, 4);
    }
    expect(seen.size).toBe(nodes.length);
    // 指摘のあった形：0.01兆円の v から出すと 500億円・200億円・8,200億円 になる項目
    const shown = (id: string): string => {
      const i = [...Array(c.docs.length).keys()].find(k => c.hit(k).id === id)!;
      const a = rowAmount(c.hit(i))!;
      return a.num + a.unit;
    };
    expect([shown('s-work'), shown('f-local'), shown('l-special'), shown('o-pension'), shown('defense')]).toEqual(['456億円', '233億円', '8,156億円', '493億円', official(okuOf('defense'))]);
  });

  it('サーバーの道具も同じ書き方（server/src/text.ts の fmtOku・amountText）', () => {
    for (const n of nodes) {
      expect(serverFmtOku(n.exact!.oku), n.id).toBe(fmtOku(n.exact!.oku));
      expect(serverAmountText(n), n.id).toBe(amountText(n));
    }
    expect(serverFmtOku(budget.fy.exact!.oku)).toBe(fmtOku(budget.fy.exact!.oku));
    for (const oku of [0, 0.4, 0.6, 99.5, 456.46721, 9999.4, 9999.6, 23456.95, 1223092.47035]) expect(serverFmtOku(oku), String(oku)).toBe(fmtOku(oku));
  });
});

describe('お金の流れの「数字について」の文（たたんだ中の文ぜんたい：全体の図は capRoot の2文めから、内訳の図は capDrill、どちらも続けて dataNote）は、画面の金額の書き方と、足したときのずれを、画面のとおりに1回だけ言う（実際のデータ）', () => {
  /** 画面の金額の文字（official）を兆円の数にしたもの */
  const cho = (oku: number): number => {
    const t = official(oku);
    const m = /^([\d,.]+)(兆円|億円)$/.exec(t)!;
    const n = Number(m[1]!.replace(/,/g, ''));
    return m[2] === '兆円' ? n : n / 1e4;
  };
  /** 使いみちごとの、内訳の画面の金額を足した額と、使いみちの画面の金額とのずれ（兆円） */
  const gaps = budget.use
    .filter(u => u.drill?.items.length)
    .map(u => ({ id: u.id, gap: Math.abs(u.drill!.items.reduce((s, it) => s + cho(okuOf(it.id)), 0) - cho(okuOf(u.id))) }));
  /** 全体の図の、使いみち・財源の画面の金額を足した額と、総額の画面の金額とのずれ（兆円） */
  const rootGaps = [budget.use, budget.src].map(xs => Math.abs(xs.reduce((s, x) => s + cho(okuOf(x.id)), 0) - cho(okuOf('pool'))));
  /** たたんだ「数字について」の中の文（views/FlowView.tsx の FlowCaption と同じ組み立て）：全体の図と、内訳の図 */
  const folds = {
    root: [...sentences(budget.fy.capRoot).slice(1), ...sentences(budget.fy.dataNote)].join(''),
    drill: [...sentences(budget.fy.capDrill), ...sentences(budget.fy.dataNote)].join('')
  };
  const count = (text: string, word: string): number => text.split(word).length - 1;

  it('金額の書き方は、画面の決まり（1兆円以上は兆円の小数第1位、1兆円未満は億円。lib/format.ts の fmtOku）。どちらの図のたたんだ中も、それを1回だけ言い、小数第2位までとも、兆円に直したとも言わない', () => {
    expect(fmtOku(okuOf('defense'))).toMatch(/^\d+\.\d兆円$/);
    expect(fmtOku(okuOf('s-work'))).toMatch(/^[\d,]+億円$/);
    for (const [name, text] of Object.entries(folds)) {
      expect(count(text, '1兆円以上は兆円の小数第1位まで、1兆円未満は億円で示しています'), name).toBe(1);
      expect(count(text, '四捨五入'), name).toBe(1);
      expect(text, name).not.toMatch(/小数第2位|兆円に直して/);
    }
  });

  it('内訳を足した額と全体の額のずれは、画面の金額で最大0.1兆円ほど（0.01兆円より大きい。全体の図の足し算も0.1兆円まで）。どちらの図のたたんだ中も、そう1回だけ言う', () => {
    const worst = Math.max(...gaps.map(g => g.gap));
    expect(worst).toBeGreaterThan(0.01);
    expect(worst).toBeLessThanOrEqual(0.1 + 1e-9);
    for (const g of rootGaps) expect(g).toBeLessThanOrEqual(0.1 + 1e-9);
    for (const [name, text] of Object.entries(folds)) {
      expect(count(text, '最大で0.1兆円ほど合わないことがあります'), name).toBe(1);
      expect(count(text, '合わない'), name).toBe(1);
      expect(text, name).not.toMatch(/0\.01兆円|わずかに合わない/);
    }
  });
});
