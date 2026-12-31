import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BILLS } from '../../test/bills.ts';
import type { MatterEvent, MattersFile } from '../../types.ts';
import { jstDayOf } from '../dates.ts';
import { buildMatterIndex } from '../matters.ts';
import { billEvents, billGate, billLines, billShort, foldName, upright, uprightLength, type BillLine, type BillMatter } from './bills.ts';
import { drawnText, GATES_MAX, gatesLayout, latestBill } from './gates.ts';

const T = '2026-12-23';
/** 2026年12月17日の法案（控え） */
const held = billLines(BILLS, T);
/** いま手元にあるデータ（毎日変わる。どんなデータでも成り立つことだけを見る） */
const file = JSON.parse(readFileSync(new URL('../../../../data/matters.json', import.meta.url), 'utf8')) as MattersFile;
const today = jstDayOf(file.generatedAt) ?? T;
const real = billLines(file.items, today);
const ev = (...v: [string, string][]): MatterEvent[] => v.map(([date, text]) => ({ date, at: 0, text }));
const bill = (id: string, events: MatterEvent[], more: Partial<BillMatter> = {}): BillMatter => ({ id: `gian:${id}`, title: '国籍法の一部を改正する法律案', steps: ['国会審議', '成立', '公布', '施行'], cur: 0, events, links: [], origin: 'bill', updatedAt: events.at(-1)?.date ?? T, ...more });
const one = (m: BillMatter): BillLine => {
  const [l] = billLines([m], T);
  if (!l) throw new Error('法案として読めない');
  return l;
};
/** 控えの法案をくり返して n 件にしたもの */
const many = (n: number): BillLine[] => Array.from({ length: n }, (_, i) => ({ ...(held[(i * 7) % held.length] as BillLine), id: `x${String(i).padStart(3, '0')}` }));

describe('法案のいまの節目', () => {
  it('記録と段階の、どちらからでも読む', () => {
    expect(billGate(bill('shu-1', [])).gate).toBe(0);
    expect(billGate(bill('shu-1', ev(['2026-12-01', '提出'], ['2026-12-02', '衆議院で可決']))).gate).toBe(1);
    expect(billGate(bill('shu-1', ev(['2026-12-02', '衆議院で可決'], ['2026-12-05', '参議院で可決し、成立']))).gate).toBe(2);
    expect(billGate(bill('shu-1', ev(['2026-12-05', '公布（法律第9号）']))).gate).toBe(3);
    // 出来事の記録が無くても、段階が着いていれば、そこまで
    expect(billGate(bill('shu-1', [], { cur: 1 }))).toEqual({ gate: 2, event: null });
    expect(billGate(bill('shu-1', [], { cur: 3 })).gate).toBe(3);
    // 公布の段階が無い税の法律は、施行の前なら成立まで
    expect(billGate(bill('kaku-1', [], { steps: ['国会審議', '成立', '施行'], cur: 1 })).gate).toBe(2);
  });

  it('「閣議で公布を決定」は、まだ公布ではない', () => {
    expect(billGate(bill('kaku-1', ev(['2026-12-11', '参議院で可決し、成立'], ['2026-12-15', '閣議で公布を決定']), { cur: 1 })).gate).toBe(2);
  });

  it('参議院が先に可決した法案は、2つめの節目に立ち、節目の名前も変わる', () => {
    const l = one(bill('san-3', ev(['2026-12-01', '提出'], ['2026-12-04', '参議院で可決'])));
    expect([l.gate, l.house, l.first, l.when]).toEqual([1, '参議院', '参議院', '12月4日（金）参議院で可決']);
    expect(gatesLayout([l]).gates[1]?.name).toBe('一方の院で可決');
    expect(gatesLayout(held).gates[1]?.name).toBe('衆議院で可決');
  });

  it('止まった法案は、節目はそのままで、止まったことを言う', () => {
    const l = one(bill('san-3', ev(['2026-12-01', '提出'], ['2026-12-14', '参議院で否決']), { stop: '参議院議了' }));
    expect([l.gate, l.stop, l.when]).toEqual([0, '否決', '12月14日（月）参議院で否決']);
    expect(one(bill('shu-3', ev(['2026-12-01', '提出']), { stop: '撤回' }))).toMatchObject({ stop: '撤回', when: '衆議院に提出、12月1日（火）。撤回', brief: '撤回' });
  });

  it('国会の記録のことば（「未了」「議決不要」）は、ふだんのことばで言う', () => {
    expect(one(bill('san-4', ev(['2026-12-04', '提出']), { stop: '未了' }))).toMatchObject({ gate: 0, stop: '未了', when: '参議院に提出、12月4日（金）。話し合いが終わらず', brief: '話し合いが終わらず' });
    const l = one(bill('san-5', ev(['2026-12-01', '提出'], ['2026-12-14', '参議院で議決不要']), { stop: '議決不要' }));
    expect([l.when, l.brief]).toEqual(['12月14日（月）参議院で、採決しないことに', '12月14日（月）参議院で、採決しないことに']);
  });

  it('日の記録が無いときは、そう言う', () => {
    expect(one(bill('shu-6', ev(['2026-12-01', '衆議院で可決']), { cur: 1 })).when).toBe('成立（日付は未記録）');
    expect(one(bill('kaku-6', [])).when).toBe('国会に提出');
  });

  it('予算などの案件は入れない', () => {
    expect(billLines([{ ...bill('x', []), id: 'm:r9-budget', origin: 'curated' }], T)).toEqual([]);
    expect([held.length, BILLS.length]).toEqual([27, 27]);
    expect(real.length).toBe(file.items.filter(m => m.id.startsWith('gian:')).length);
  });

  it('同じ日の閣議と提出は、1つの出来事にする', () => {
    expect(billEvents(bill('kaku-1', ev(['2026-10-23', '閣議で法律案を決定'], ['2026-10-23', '提出'], ['2026-11-10', '衆議院で可決'])), T).map(e => e.text)).toEqual(['閣議で決め、国会に提出', '衆議院で可決']);
    expect(billEvents(bill('san-1', ev(['2025-12-04', '提出'])), T)).toEqual([{ when: '2025年12月4日（木）', text: '参議院に提出' }]);
  });
});

describe('同じ題の法案', () => {
  const NO = '第222回国会・参議院9号';
  const long = '就業者の租税及び社会保険料による負担の軽減のために講ずべき措置に関する法律案';
  const twin = (id: string, title: string): BillMatter => bill(id, ev(['2026-12-04', '提出']), { title });
  const lines = (title: string): BillLine[] => billLines([twin('san-222-9', title), bill('shu-222-8', ev(['2026-12-05', '提出']))], T, id => (id === 'gian:san-222-9' ? NO : ''));

  it('名前の終わりに、議案の番号を添える。同じ題のものが無い法案には、添えない', () => {
    const [a, b] = lines('政治資金規正法の一部を改正する法律案');
    expect(a).toMatchObject({ title: `政治資金規正法の一部を改正する法律案（${NO}）`, name: `政治資金規正法の改正（${NO}）` });
    expect(b).toMatchObject({ title: '国籍法の一部を改正する法律案', name: '国籍法の改正' });
  });

  it('線の絵で、名前が長くて入りきらないときも、番号は残る（1行のときも、2行のときも）', () => {
    const drawn = (n: number, title: string) => gatesLayout([...lines(title), ...many(n)]).bills.find(b => b.bill.id === 'gian:san-222-9');
    // 30件：2行にできる間が無い。1行に入らない長い名前は、「…」のあとに番号
    const one = drawn(28, long);
    expect([one?.two, one?.one.endsWith(`…（${NO}）`)]).toEqual([null, true]);
    // 少ないとき：2行に分ける。つなげると、もとの名前と番号
    const two = drawn(5, long)?.two;
    expect(two?.length).toBe(2);
    expect(two?.join('')).toBe(`就業者の租税及び社会保険料による負担の軽減のための措置（${NO}）`);
    const most = drawn(5, `${'長い名前の'.repeat(20)}に関する法律案`)?.two;
    expect([most?.length, most?.at(-1)?.endsWith(`…（${NO}）`)]).toEqual([2, true]);
    // 短い名前は、そのまま1行
    expect(drawn(28, '政治資金規正法の一部を改正する法律案')?.one).toBe(`政治資金規正法の改正（${NO}）`);
  });
});

describe('法案の短い名前', () => {
  it.each([
    ['国籍法の一部を改正する法律案', '国籍法の改正'],
    ['児童扶養手当法の一部を改正する等の法律案', '児童扶養手当法の改正'],
    ['フュージョンエネルギーの研究開発及び利用の推進に関する法律', 'フュージョンエネルギーの研究開発及び利用の推進'],
    ['生活負担軽減給付等の実施等のために講ずべき措置に関する法律案', '生活負担軽減給付等の実施等のための措置'],
    ['特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法', '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法'],
    ['独立行政法人エネルギー・金属鉱物資源機構法の一部を改正する法律', 'エネルギー・金属鉱物資源機構法の改正'],
    ['民法', '民法']
  ])('%s', (title, short) => expect(billShort(title)).toBe(short));

  it('縦書きでは、2けたの数と英字1字だけを立てる', () => {
    expect(upright('B型肝炎 12月8日 2027年 GX').filter(p => p.kind).map(p => p.t)).toEqual(['B', '12', '8']);
    expect(uprightLength('12月8日')).toBe(4);
  });

  it('入らない名前は、行を分け、それでも入らなければ「…」で終わる', () => {
    const name = '国による全ての水俣病の被害者の救済の実現に向けた給付金等の支給に係る制度の創設';
    expect(foldName(name, [60])).toEqual([name]);
    const two = foldName(name, [22, 22]);
    expect(two.join('')).toBe(name);
    const cut = foldName(name, [12, 10]);
    expect(cut[1]?.endsWith('…')).toBe(true);
    cut.forEach((l, i) => expect(uprightLength(l)).toBeLessThanOrEqual([12, 10][i] ?? 0));
    expect(foldName('長'.repeat(120), [20])[0]).toBe(`${'長'.repeat(19)}…`);
  });
});

/** どの件数でも：数が合い、線は右から順に短くなり、交わらず、名前は絵の中におさまる */
function sound(all: readonly BillLine[]): void {
  const lead = latestBill(all)?.id ?? null;
  const L = gatesLayout(all, lead);
  expect(L.total).toBe(all.length);
  expect(L.bills.length + L.rest.length).toBe(all.length);
  expect(L.bills.length).toBeLessThanOrEqual(GATES_MAX);
  expect(L.gates.map(g => g.n)).toEqual([0, 1, 2, 3].map(g => all.filter(b => b.gate >= g).length));
  L.bills.forEach((b, i) => {
    const next = L.bills[i + 1];
    if (next) {
      expect(next.x).toBeGreaterThan(b.x);
      expect(next.end).toBeLessThanOrEqual(b.end);
    }
    // 名前は、絵の高さの中におさまる
    expect(uprightLength(b.one) * (b.small ? 15 : 17)).toBeLessThan(L.wide.h - b.end);
    expect(b.x).toBeLessThan(97.3);
  });
  const order = L.narrow.lists.flat();
  expect(order.length).toBe(L.bills.length);
  order.forEach((b, i) => expect(b.trunk).toBeLessThan(order[i - 1]?.trunk ?? 80.01));
  expect(order.at(-1)?.trunk ?? 16).toBeCloseTo(16, 0);
  expect(JSON.stringify(L)).not.toMatch(/NaN|Infinity/);
  if (lead) expect(L.narrow.lists.some(l => l[0]?.bill.id === lead)).toBe(true);
}

describe('節目の絵', () => {
  it.each([0, 1, 2, 5, 27, 60, 150])('%i件：数が合い、線は右から順に短くなり、交わらない', n => sound(many(n)));

  it('描く数が限られるときも、えらんだ法案は入れる', () => {
    const all = many(80);
    const old = [...all].sort((a, b) => (a.movedAt < b.movedAt ? -1 : 1))[0]?.id ?? '';
    const L = gatesLayout(all, old);
    expect(L.bills.some(b => b.bill.id === old)).toBe(true);
    // 着いた法案のある節目には、どれも線がある
    expect(L.narrow.lists.map(l => l.length > 0)).toEqual([0, 1, 2, 3].map(g => all.some(b => b.gate === g)));
  });

  it('描ききれないとき（34件）は、載せている数と、線にした数を分けて言う。全部描けるときは、1つの数で言う', () => {
    const L = gatesLayout(many(34));
    expect([L.bills.length, L.rest.length]).toEqual([30, 4]);
    expect(drawnText(L)).toBe('国会に出た法案のうち、34件を載せています。図にしたのは30件です。線1本が1件で、いまの段階まで延びています。');
    expect(drawnText(gatesLayout(many(30)))).toBe('国会に出た法案のうち、この30件を載せています。線1本が1件で、いまの段階まで延びています。');
  });

  it('控えの法案：節目ごとの数', () => {
    expect(gatesLayout(held).gates.map(g => g.n)).toEqual([27, 18, 16, 4]);
  });

  it('いま手元にあるデータ：どの法案にも名前と着いた日のことばがあり、絵にできる（法案が無い日も）。番号を添えれば、同じ名前は無い', () => {
    expect(real.every(b => b.name && b.when)).toBe(true);
    sound(real);
    const numbered = billLines(file.items, today, buildMatterIndex(file.items, [], new Map()).twinNo);
    sound(numbered);
    expect(new Set(numbered.map(b => b.title)).size).toBe(numbered.length);
  });
});
