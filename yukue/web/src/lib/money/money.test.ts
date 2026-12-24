import { describe, expect, it } from 'vitest';
import { budget, program, update } from '../../test/fixtures.ts';
import type { FlowItem } from '../flow/lines.ts';
import { makeFormatters } from '../format.ts';
import { amountIn, figureWidth, flowItem, splitAmount } from './amounts.ts';
import { FAN_W, fanOf } from './fan.ts';
import { isOpen, movesOf, programsOf, programState } from './links.ts';
import { changeWords, lineWords, pieces, shareWords, yearWords } from './words.ts';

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
        expect((a.pre ?? '') + a.num + a.unit, `${unit} ${u.id}`).toBe(fmt.by(unit)(u.v));
      }
    }
  });

  it('けたの多い数字ほど、幅が大きい', () => {
    expect(figureWidth('100,000')).toBeGreaterThan(figureWidth('3,778'));
    expect(figureWidth('3,778')).toBeGreaterThan(figureWidth('39.1'));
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
    expect(lineWords({ unit: 1e3, dash: false })).toEqual(['線1本が、およそ1,000億円です。']);
    expect(pieces(9)).toBe('9つ');
    expect(pieces(12)).toBe('12個');
  });

  it('年ごとの図の説明は、全体も描くときだけ、2つの色を言う', () => {
    expect(yearWords({ name: '社会保障', unit: 1e4, whole: true, others: 'そのほかの使いみち' })).toContain('赤が社会保障、青がそのほかの使いみちです。');
    expect(yearWords({ name: '国の予算', unit: 1e4, whole: false, others: '' })).not.toContain('赤');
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
