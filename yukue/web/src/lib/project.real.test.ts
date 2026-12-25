import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cleanRsDetail, cleanRsIndex } from '../data/lazy.ts';
import type { RsProject } from '../types.ts';
import { directTotal, flowBars, groupPayees, latestSpent, mixedNames, otherName, payeeScale, payeeYearOf, rateOver, yearBars, yearRows } from './project.ts';
import { tidyText } from './text.ts';
import { projectRows, rateGroup, sortProjects } from './projects.ts';

/**
 * 実際の行政事業レビューのデータ（yukue/data/rs）を、事業の画面と同じ読み込みと計算に通して確かめる。
 * シートの数字が合わない年度（使ったお金が使えたお金より多く書かれている。執行率100%超）からは、
 * 支出先の割合も「一覧に載っていない分」も出さないこと
 */
const dir = fileURLToPath(new URL('../../../data/rs/', import.meta.url));
const index = cleanRsIndex(JSON.parse(readFileSync(dir + 'index.json', 'utf8')));
const projects: RsProject[] = readdirSync(dir + 'detail')
  .filter(f => f.endsWith('.json'))
  .flatMap(f => cleanRsDetail(JSON.parse(readFileSync(dir + 'detail/' + f, 'utf8')))?.items ?? []);

describe('シートの数字が合わない年度（実際のデータ）', () => {
  const payeeYear = payeeYearOf(index?.sheetYear ?? 0);

  it('読み込みを通る', () => {
    expect(index).toBeTruthy();
    expect(projects.length).toBeGreaterThan(1000);
  });

  it('お金のゆくえ：合わない年度は、支出先の棒（割合・「一覧に載っていない分」）を作らない。合う年度の割合は足して100%以内', () => {
    let over = 0;
    for (const p of projects) {
      const b = flowBars(p, payeeYear);
      if (!b) continue;
      const latest = latestSpent(yearRows(p))!;
      expect(b.unreconciled, p.id).toBe(rateOver(latest.rate));
      if (b.unreconciled) {
        over++;
        expect(b.payees.kind, p.id).not.toBe('split');
      } else if (b.payees.kind === 'split') {
        const { base, segments } = b.payees;
        expect(segments.reduce((s, g) => s + g.amount / base, 0), p.id).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
    // データが新しくなっても、合わない年度のある事業が1つもなければ、このテストは意味をなさない
    expect(over).toBeGreaterThan(0);
  });

  it('索引の前年度の執行率（r）が100%を超える事業は、くわしい記録でもその年度が合わない', () => {
    const byId = new Map(projects.map(p => [p.id, p]));
    const listed = (index?.projects ?? []).filter(p => rateOver(p.r) && byId.has(p.id));
    expect(listed.length).toBeGreaterThan(0);
    for (const lite of listed) {
      const row = yearRows(byId.get(lite.id)!).find(r => r.year === payeeYear);
      expect(rateOver(row?.rate), lite.id).toBe(true);
    }
  });

  it('支出先の一覧：合わない年度の事業には、使ったお金に対する割合を出さない', () => {
    for (const p of projects) {
      const row = yearRows(p).find(r => r.year === payeeYear);
      if (!row || row.spent == null || !rateOver(row.rate)) continue;
      const { direct, further } = groupPayees(p.payees);
      const amounts = [...direct, ...further].map(g => g.amount);
      const s = payeeScale(amounts, directTotal(direct), row.spent, true);
      expect(s.base, p.id).toBeNull();
      expect(s.max, p.id).toBe(Math.max(0, ...amounts));
    }
  });

  it('一覧の「前年度の執行率が低い順」：合わない執行率で順位を付けない（合う執行率のあと、記載なしの前）', () => {
    const sorted = sortProjects(projectRows(index?.projects ?? []), 'rate');
    const groups = sorted.map(r => rateGroup(r.p.r));
    for (let i = 1; i < groups.length; i++) expect(groups[i]!, sorted[i]!.p.id).toBeGreaterThanOrEqual(groups[i - 1]!);
    const over = sorted.filter(r => rateOver(r.p.r));
    expect(over.length).toBeGreaterThan(0);
    // 合わない事業の中は、当初予算の大きい順（執行率の順ではない）
    for (let i = 1; i < over.length; i++) expect(over[i]!.p.b, over[i]!.p.id).toBeLessThanOrEqual(over[i - 1]!.p.b);
  });

  it('児童虐待防止対策費（006511）：令和7年度は執行率 77,644.3% と書かれていて、合わない。推移の目盛りは、その年度の執行額で決めない', () => {
    // この事業の、この年度の書き方を見る確かめ（作りかえられない）。データから消えたら、黙って通さずに落とし、確かめを見直す
    const p = projects.find(x => x.id === '006511');
    expect(p, '事業 006511 が、事業のデータ（rs/detail）に無い').toBeDefined();
    if (!p) return;
    const b = flowBars(p, payeeYear);
    expect(b).toMatchObject({ year: 2025, unreconciled: true, payees: { kind: 'unreconciled' } });
    const { bars, max } = yearBars(yearRows(p));
    expect(bars.find(x => x.year === 2025)).toMatchObject({ doubt: true, capped: true, spentPct: 100 });
    expect(max).toBeLessThan(b!.spent);
  });

  it('予算と執行の推移：いちばん上で止めるのは、合わない年度の使ったお金が目盛りをこえるときだけ（凡例の「いちばん上で止めています」はそのときだけ）', () => {
    let capped = 0;
    let shown = 0;
    for (const p of projects) {
      const { bars, max } = yearBars(yearRows(p));
      for (const b of bars) {
        if (b.capped) {
          expect(b.doubt, `${p.id} ${b.year}`).toBe(true);
          expect(b.spent!, `${p.id} ${b.year}`).toBeGreaterThan(max);
        } else {
          // 止めていない横棒は、実際の高さ（目盛りに対する割合）で描いている
          expect(b.spent == null || b.spent <= max, `${p.id} ${b.year}`).toBe(true);
        }
      }
      if (bars.some(b => b.capped)) capped++;
      else if (bars.some(b => b.doubt)) shown++;
    }
    // 今日のデータには、止めた年度のある事業も、合わない年度を実際の高さで描く事業もある
    expect(capped).toBeGreaterThan(0);
    expect(shown).toBeGreaterThan(0);
  });
});

describe('支出先の名前（実際のデータ）', () => {
  it('どの記載の名前も、まとめた行の名前か、「シートの名前」として画面に残る', () => {
    let places = 0;
    for (const p of projects) {
      const { direct, further } = groupPayees(p.payees);
      const seen = new Set<string>();
      for (const g of [...direct, ...further]) {
        if (mixedNames(g)) places++;
        for (const r of g.rows) seen.add(otherName(r, g.name) ?? tidyText(r.name));
      }
      for (const r of p.payees) expect(seen.has(tidyText(r.name)), `${p.id} ${r.name}`).toBe(true);
    }
    // 同じ法人番号に別の名前がある所が、いまのデータにはある（2026-11-27 の版で 195か所）
    expect(places).toBeGreaterThan(0);
  });
});
