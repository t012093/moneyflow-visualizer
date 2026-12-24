import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import files from '../../data/files.json';
import { budget, program, update } from '../../test/fixtures.ts';
import type { BudgetFile } from '../../types.ts';
import { CHO, SENOKU, type FlowItem } from '../flow/lines.ts';
import { trunk } from '../flow/trunk.ts';
import { drillModel } from '../flowModel.ts';
import { flowPageOf, pageItem } from '../flowPage.ts';
import { amountText, choOf, makeFormatters } from '../format.ts';
import { moneyModel } from '../homeMoney.ts';
import { amountBy, amountIn, amountWords, figureWidth, flowItem, splitAmount } from './amounts.ts';
import { FAN_W, fanOf } from './fan.ts';
import { isOpen, movesOf, POND_MAX, programsOf, programState, watchedIn, watchedRows } from './links.ts';
import { buildWatchIndex, emptyWatch, type WatchState } from '../watch.ts';
import { removedKey, type Removed } from '../removed.ts';
import { changeWords, linesOf, lineWords, pieces, shareWords, yearWords } from './words.ts';

describe('金額の見かた', () => {
  it('数字と、その前後の小さなことばに分ける。足すと、もとの文字', () => {
    expect(splitAmount('39.1兆円')).toEqual({ num: '39.1', unit: '兆円' });
    expect(splitAmount('約31.9万円')).toEqual({ pre: '約', num: '31.9', unit: '万円' });
    expect(splitAmount('約3,100円')).toEqual({ pre: '約', num: '3,100', unit: '円' });
    // 数字の無い文字は、そのまま大きく
    expect(splitAmount('—')).toEqual({ num: '—', unit: '' });
  });

  it('3つの見かたの金額は、文の金額（lib/format.ts）と同じ', () => {
    const fmt = makeFormatters(budget.fy.total, budget.fy.pop);
    for (const unit of ['cho', 'pc', 'man'] as const) {
      const amount = amountIn(fmt, unit);
      for (const u of budget.use) {
        const a = amount(flowItem(u));
        // 兆円・億円は、公表の金額が無ければ、丸めた兆円のまま（下のテスト）
        expect(amountWords(a), `${unit} ${u.id}`).toBe(unit === 'cho' ? amountText(u) : fmt.by(unit)(u.v));
      }
    }
  });

  it('けたの多い数字ほど、幅が大きい', () => {
    expect(figureWidth('100,000')).toBeGreaterThan(figureWidth('3,778'));
    expect(figureWidth('3,778')).toBeGreaterThan(figureWidth('39.1'));
  });
});

describe('公表の金額が無い項目（丸めた兆円しか分からない）', () => {
  const social = budget.use[0]!;
  const b: BudgetFile = { ...budget, use: [{ ...social, drill: { items: [{ ...social.drill!.items[0]!, id: 'x-new', v: 0.3 }, { ...social.drill!.items[0]!, id: 'x-exact', v: 0.05, exact: { oku: 456.46, okuPrev: 400, src: 'x', where: '' } }] } }, ...budget.use.slice(1)] };
  const fmt = makeFormatters(b.fy.total, b.fy.pop);

  it('ホーム・大きな数字・図・表のどれも、億円を作らず「0.30兆円」と書く', () => {
    const said = (id: string): string[] => {
      const x = b.use[0]!.drill!.items.find(i => i.id === id)!;
      const item = pageItem(b, flowPageOf(b, id)!);
      const node = drillModel(b, 'social')!.cols[1]!.nodes.find(n => n.id === id)!;
      return [moneyModel(b).amount({ id, name: '', oku: 0 }), amountBy(fmt, 'cho', item), amountIn(fmt, 'cho')(flowItem(x)), amountBy(fmt, 'cho', { words: node.words, cho: node.v })].map(amountWords);
    };
    expect(said('x-new')).toEqual(Array(4).fill('0.30兆円'));
    expect(said('x-exact')).toEqual(Array(4).fill('456億円'));
  });

  it('1人あたりと1万円のうちは、分かっている金額から', () => {
    expect(amountWords(amountBy(fmt, 'pc', pageItem(b, flowPageOf(b, 'x-new')!)))).toBe(fmt.pc(0.3));
    expect(amountWords(amountBy(fmt, 'man', pageItem(b, flowPageOf(b, 'x-new')!)))).toBe(fmt.man(0.3));
  });
});

describe('数字から作る文', () => {
  it('増減は、くらべる相手（前年度の当初予算）を言う', () => {
    expect(changeWords({ sen: 762_100_000, rate: 2 })).toMatch(/^前年度の当初予算から7,621億円の増（\+2\.0%）です。$/);
    expect(changeWords({ sen: 0, rate: 0 })).toBe('前年度の当初予算と同じ額です。');
  });

  it('割合の文。内訳は、使いみちの中の割合から。ほかの見かたのときは、兆円の金額から', () => {
    expect(shareWords({ whole: '31.9%', perHead: '約31.9万円' })).toBe('国の予算の31.9%、1人あたり約31.9万円です。');
    expect(shareWords({ inUse: '社会保障の中の35.6%', whole: '11.4%', perHead: '約11.4万円', amount: '金額は13.9兆円' })).toBe('金額は13.9兆円、社会保障の中の35.6%、国の予算の11.4%、1人あたり約11.4万円です。');
  });

  it('線の数え方。点線は、線1本に満たないものがあるときだけ言う', () => {
    expect(lineWords({ unit: 1e4, lines: 39, parts: 7, dash: true })).toEqual(['線1本が、およそ1兆円です。', '39本が7つに分かれます。', '1兆円に満たないものは、点線1本です。']);
    // 幹のとなりに点線が立つときは、その数も言う
    expect(lineWords({ unit: 1e4, lines: 39, parts: 7, beside: 2, dash: true })).toEqual(['線1本が、およそ1兆円です。', '線39本と点線2本が、7つに分かれます。', '点線は、1兆円に満たないものです。']);
    expect(lineWords({ unit: 1e3, dash: false })).toEqual(['線1本が、およそ1,000億円です。']);
    expect(pieces(9)).toBe('9つ');
    expect(pieces(12)).toBe('12個');
  });

  it('年ごとの図の説明は、全体も描くときだけ、2つの色を言う', () => {
    expect(yearWords({ name: '社会保障', unit: 1e4, whole: true, others: 'そのほかの使いみち' })).toContain('赤が社会保障、青がそのほかの使いみちです。');
    expect(yearWords({ name: '国の予算', unit: 1e4, whole: false, others: '' })).not.toContain('赤');
  });
});

describe('図の線の数の文（実際の予算のどの使いみちでも、描いた線の数と同じ）', () => {
  const real = JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../data/${files.budget}`, import.meta.url)), 'utf8')) as BudgetFile;
  const drawn = (list: readonly { d: string }[]): number => list.reduce((s, x) => s + (x.d.match(/M/g)?.length ?? 0), 0);

  it('「線39本と点線2本が、7つに分かれます」の39は幹の線、2はそのとなりの点線。広い画面でもせまい画面でも', () => {
    for (const u of real.use)
      for (const unit of [undefined, CHO, SENOKU])
        for (const wide of [true, false]) {
          const parts = (u.drill?.items ?? []).map(flowItem), l = trunk(parts, { wide, total: choOf(u) * 1e4, ...(unit ? { unit } : {}) });
          const n = linesOf(l, parts.length), where = `${u.id} ${unit} ${wide}`;
          expect(n.lines! + n.beside!, where).toBe(l.rows.reduce((s, r) => s + drawn(r.bend), 0));
          expect(n.beside, where).toBe(l.rows.filter(r => !r.inTrunk).reduce((s, r) => s + drawn(r.bend.filter(b => b.dash)), 0));
          const say = lineWords(n).join('');
          if (parts.length > 1) expect(say, where).toContain(n.beside ? `線${n.lines}本と点線${n.beside}本が、${pieces(parts.length)}に分かれます。` : n.lines! > 1 ? `${n.lines}本が${pieces(parts.length)}に分かれます。` : '。');
          // 点線があれば、かならず点線のことを言う
          expect(say.includes('点線'), where).toBe(l.rows.some(r => r.bend.some(b => b.dash)));
        }
  });
});

describe('ほかの使いみちの線', () => {
  const uses: FlowItem[] = [
    { id: 'a', name: 'A', oku: 390_600 },
    { id: 'b', name: 'B', oku: 22_000 },
    { id: 'c', name: 'C', oku: 3000 }
  ];
  const strokes = (list: { d: string }[]): number => list.reduce((s, x) => s + (x.d.match(/M/g)?.length ?? 0), 0);

  it('線の数は金額のとおり（およそ1兆円で1本）。満たないものは1本', () => {
    const fan = fanOf(uses, 415_600);
    expect(fan.items.map(i => strokes(i.fall))).toEqual([39, 2, 1]);
    expect(fan.items.map(i => strokes(i.tuft))).toEqual([39, 2, 1]);
  });

  it('線は図の中に収まり、束の高さは線の数に合わせる', () => {
    const fan = fanOf(uses, 415_600);
    const xs = fan.items.flatMap(i => i.fall.flatMap(s => [...s.d.matchAll(/1 ([\d.]+) [\d.]+V/g)].map(m => Number(m[1]))));
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(FAN_W);
    expect(fan.items[0]!.tuftH).toBeGreaterThan(fan.items[1]!.tuftH);
  });

  it('使いみちが1つも無くても、止まらない', () => {
    expect(fanOf([], 0).items).toEqual([]);
  });
});

describe('同じ分野の動きと制度', () => {
  const today = '2026-12-24';

  it('動きは、同じ分野のものを、新しい順に', () => {
    const items = [
      update({ id: 'old', date: '2026-12-01', theme: 'social', importance: 90 }),
      update({ id: 'new', date: '2026-12-20', theme: 'social', importance: 50 }),
      update({ id: 'other', date: '2026-12-21', theme: 'defense', importance: 99 })
    ];
    expect(movesOf(items, 'social', 6, today).map(u => u.id)).toEqual(['new', 'old']);
    expect(movesOf(items, 'social', 1, today)).toHaveLength(1);
  });

  it('いま申請できる制度があれば、それだけ。1つも無ければ、受付の終わったものも', () => {
    const open = program({ id: 'open', theme: 'social', status: 'always' });
    const over = program({ id: 'over', theme: 'social', status: 'open', deadline: '2026-12-01' });
    expect(programsOf([over, open], 'social', today).map(p => p.id)).toEqual(['open']);
    expect(programsOf([over], 'social', today).map(p => p.id)).toEqual(['over']);
    expect(isOpen(open, today)).toBe(true);
    expect(isOpen(over, today)).toBe(false);
  });

  it('受付のことば：締切が14日以内なら知らせる。いつでも申請できるものは、何も言わない', () => {
    expect(programState(program({ id: 'a', status: 'open', deadline: '2026-12-30' }), today)).toMatchObject({ soon: true, text: expect.stringContaining('あと6日') });
    expect(programState(program({ id: 'b', status: 'open', deadline: '2027-03-01' }), today)?.soon).toBe(false);
    expect(programState(program({ id: 'c', status: 'always' }), today)).toBeNull();
    expect(programState(program({ id: 'd', status: 'open', deadline: '2026-12-01' }), today)?.soon).toBe(false);
  });
});

describe('この分野の、ウォッチ中の締切（池の行）', () => {
  const today = '2026-12-24';
  const cut = program({ id: 'cut', theme: 'social', status: 'open', deadline: '2026-12-26', cutoffs: [{ date: '2026-12-10', what: '様式4の発行の依頼' }] });
  const rest = ['2026-12-28', '2026-12-30', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07'].map((deadline, i) => program({ id: `p${i}`, theme: 'social', status: 'open', deadline }));
  const other = program({ id: 'other', theme: 'defense', status: 'open', deadline: '2026-12-25' });
  const index = buildWatchIndex({ updates: [], jgrants: [], jgrantsAt: '', updatesAt: '', programs: [cut, ...rest, other] });
  const watch = (...ids: string[]): WatchState => ({ ...emptyWatch(new Date(0)), deadlines: ids.map(id => ({ key: `prog:${id}`, title: id, date: '2026-12-31' })) }) as WatchState;
  const keys = (w: WatchState, gone: readonly Removed[] = []): string[] => watchedRows(w, gone, index, 'social', today).map(d => d.key.slice(5));
  const take = (w: WatchState, id: string): [WatchState, Removed] => {
    const at = w.deadlines.findIndex(d => d.key === `prog:${id}`);
    return [{ ...w, deadlines: w.deadlines.filter((_, i) => i !== at) }, { kind: 'deadline', item: w.deadlines[at]!, at }];
  };

  it('ウォッチの画面と同じ順：近い順に並べ、先に済ませる手順の期限を過ぎたもの（もう申請できない）は、締切が近くてもあとに。ほかの分野は入れない', () => {
    expect(keys(watch('cut', 'p1', 'other', 'p0'))).toEqual(['p0', 'p1', 'cut']);
  });

  it('外した行は、もとあった所に残る。上限から出ていたものは、くり上がって入る', () => {
    const all = watch('cut', 'p5', 'p4', 'p3', 'p2', 'p1', 'p0');
    expect(keys(all)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    expect(watchedIn(all, index, 'social', today)).toHaveLength(POND_MAX + 1);
    const [w, gone] = take(all, 'p1');
    expect(removedKey(gone)).toBe('deadline:prog:p1');
    expect(keys(w, [gone])).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'cut']);
    const [w2, gone2] = take(w, 'cut');
    expect(keys(w2, [gone, gone2])).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'cut']);
  });
});
