import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { flowBars, yearRows } from '../../lib/project.ts';
import type { RsPayee, RsProject, RsYear } from '../../types.ts';
import { MoneyLines } from './MoneyLines.tsx';
import { Payees } from './Payees.tsx';
import { Years } from './Years.tsx';

const html = (el: ReactElement): string => renderToStaticMarkup(el);
/** 読み上げる字（aria-hidden の中と、折れ目・印を除く） */
const spoken = (s: string): string => s.replace(/<(span|i|ul|div)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g, '').replace(/<[^>]+>/g, '');

const payee = (name: string, amount: number): RsPayee => ({ name, corp: null, amount, n: 1, method: 'その他', what: null, role: null, direct: true });
const project = (years: RsYear[], payees: RsPayee[]): RsProject => ({
  id: '000001', name: '事業', ministry: '外務省', bureau: null, cats: [], kind: null, start: null, end: null, purpose: '', overview: '',
  url: null, methods: [], accounts: ['一般会計'], years, payees, payeeCount: payees.length, sheet: null
});
const y2025 = (available: number, spent: number): RsYear => [2025, available, 0, 0, 0, available, spent, null, null];

const lines = (p: RsProject): string => html(createElement(MoneyLines, { bars: flowBars(p, 2025)!, project: p, payeeYear: 2025, sheet: null }));
const list = (p: RsProject): string => html(createElement(Payees, { project: p, rows: yearRows(p), bars: flowBars(p, 2025), payeeYear: 2025, sheet: null }));
const NO = /class="n( pj-no)?"[^>]*>1</;

describe('お金のゆくえ：支出先の番号', () => {
  it('支出先が1つだけ（線が分かれていない）なら、線の下の番号も、番号の一覧も、支出先の行の番号も出さない。読み上げの表には名前と割合がある', () => {
    const p = project([y2025(830_000, 830_000)], [payee('アジア欧州財団', 830_000)]);
    const out = lines(p);
    expect(out).not.toMatch(NO);
    expect(out).not.toContain('pj-flow-key');
    expect(out).toContain('支出先：アジア欧州財団');
    expect(out).toContain('83万円（使ったお金の100.0%）');
    expect(list(p)).not.toContain('pj-no');
    expect(list(p)).toContain('100.0%');
  });

  it('支出先が1つでも、使わなかったお金があれば、その説明だけは残す', () => {
    const out = lines(project([y2025(1_000_000, 830_000)], [payee('財団', 830_000)]));
    expect(out).toContain('使わなかったお金');
    expect(out).not.toContain('pj-flow-kv');
    expect(out).not.toMatch(NO);
  });

  it('支出先の行の横棒は、並べた行のいちばん長いものが右はしまで。同じ支出先への2件は1行に足すので、1件ずつの金額とはくらべない', () => {
    const p = project([y2025(100_000, 100_000)], [payee('ア', 60_000), payee('ア', 50_000), payee('イ', 70_000)]);
    const widths = [...list(p).matchAll(/style="width:([\d.]+)%/g)].map(m => Number(m[1]));
    expect(spoken(list(p))).toContain('線は、いちばん大きい支払いとくらべた長さです。');
    expect(widths).toEqual([100, expect.closeTo((70 / 110) * 100, 0)]);
  });

  it('線が分かれているとき（支出先が2つ・一覧に載っていない分がある）は、番号と説明を出す', () => {
    for (const p of [project([y2025(100_000, 100_000)], [payee('ア', 60_000), payee('イ', 40_000)]), project([y2025(100_000, 100_000)], [payee('ア', 60_000)])]) {
      expect(lines(p)).toMatch(NO);
      expect(lines(p)).toContain('pj-flow-kv');
      expect(list(p)).toContain('pj-no');
    }
  });
});

describe('予算と執行の推移の読み上げ', () => {
  const rows = yearRows(project([[2024, 100_000, 0, 0, 0, 100_000, 230_000, null, null], [2025, 200_000, 0, 0, 0, 200_000, 150_000, null, null], [2026, 300_000, 0, 0, 0, 300_000, null, null, null]], []));
  const out = html(createElement(Years, { rows, sheetYear: 2026, sheet: null }));
  const items = [...(/<ul class="pj-years"[^>]*>(.*?)<\/ul>/.exec(out)?.[1] ?? '').matchAll(/<li class="pj-yr">(.*?)<\/li>/g)].map(m => spoken(m[1] ?? ''));

  it('年度ごとの一覧で、どの年度も、使えたお金と使ったお金を文字で読む（絵のかたまりにしない）', () => {
    expect(out).not.toContain('role="img"');
    expect(out).toContain('aria-label="年度ごとの、使えたお金と使ったお金"');
    expect(items).toHaveLength(3);
    expect(items[1]).toBe('令和7年度使えたお金20万円使ったお金15万円');
    expect(items[2]).toBe('令和8年度使えたお金30万円使ったお金まだなし');
  });

  it('数字が合わない年度は、その年度で、そう読む（見た目では線の印）', () => {
    expect(items[0]).toBe('令和6年度使えたお金10万円使ったお金23万円シートの数字が合いません');
    expect(items.filter(t => t.includes('合いません'))).toHaveLength(1);
  });
});
