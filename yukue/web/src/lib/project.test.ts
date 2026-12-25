import { describe, expect, it } from 'vitest';
import type { RsPayee, RsProject, RsYear } from '../types.ts';
import {
  EXCEED_TOLERANCE,
  RATE_LIMIT,
  accountSplit,
  allUnlisted,
  budgetFigure,
  colorByKey,
  directTotal,
  exceedsSpent,
  flowBars,
  endsAtDirect,
  groupPayees,
  hasAnyAmount,
  latestSpent,
  methodsOf,
  mixedNames,
  noSpentWord,
  notYetSpent,
  otherName,
  ntaUrl,
  sheetSearchUrl,
  paidShow,
  payeeLabel,
  payeeListKind,
  payeeProjects,
  payeeScale,
  payeeTotalYear,
  payeeYearOf,
  rateOver,
  requestFigure,
  shareBase,
  sheetNames,
  sheetNamesText,
  yearBars,
  yearRow,
  yearRows
} from './project.ts';

const payee = (name: string, amount: number, over: Partial<RsPayee> = {}): RsPayee => ({
  name,
  corp: null,
  amount,
  n: 1,
  method: '一般競争契約（最低価格）',
  what: name + 'の業務',
  role: null,
  direct: true,
  ...over
});

const project = (years: RsYear[], payees: RsPayee[] = [], id = '000001'): RsProject => ({
  id,
  name: '事業' + id,
  ministry: '内閣官房',
  bureau: null,
  cats: [],
  kind: null,
  start: null,
  end: null,
  purpose: '',
  overview: '',
  url: null,
  methods: [],
  accounts: ['一般会計'],
  years,
  payees,
  payeeCount: payees.length,
  sheet: null
});

describe('年度ごとの予算と執行', () => {
  it('歳出予算現額があれば、それを使う', () => {
    expect(yearRow([2025, 100, 10, 5, 0, 115, 92, 80, 120])).toEqual({
      year: 2025,
      initial: 100,
      supplementary: 10,
      carried: 5,
      reserve: 0,
      available: 115,
      spent: 92,
      rate: 80,
      request: 120
    });
  });

  it('現額が空なら、当初＋補正＋繰越し＋予備費で補う。どれも0なら null。執行率も補う', () => {
    expect(yearRow([2025, 100, 0, 50, 0, null, 75, null, null])).toMatchObject({ available: 150, rate: 50 });
    expect(yearRow([2025, 0, 0, 0, 0, null, 246, null, null])).toMatchObject({ available: null, spent: 246, rate: null });
  });

  it('使えたお金が0と書かれているのに使ったお金がある年度は、使えたお金を「0円」とせず、執行率も出さない', () => {
    // 000011 の令和4年度の形
    expect(yearRow([2022, 0, 0, 0, 0, 0, 15_800_000_000, null, null])).toMatchObject({ available: null, spent: 15_800_000_000, rate: null });
    // 使ったお金も0・記載なしなら、書かれたとおりの0
    expect(yearRow([2022, 0, 0, 0, 0, 0, 0, null, null]).available).toBe(0);
    expect(yearRow([2022, 0, 0, 0, 0, 0, null, null, null]).available).toBe(0);
  });

  it('古い順に並べ、執行のある最新の年度をえらぶ（最新の年度にまだ執行が無いときは、その前）', () => {
    const rows = yearRows(project([[2026, 100, 0, 0, 0, 100, null, null, 110], [2024, 90, 0, 0, 0, 90, 80, 88.9, null], [2025, 95, 0, 0, 0, 95, 90, 94.7, 100]]));
    expect(rows.map(r => r.year)).toEqual([2024, 2025, 2026]);
    expect(latestSpent(rows)?.year).toBe(2025);
  });

  it('執行が1年も無ければ null。年度が1つも無くても止まらない', () => {
    expect(latestSpent(yearRows(project([[2026, 100, 0, 0, 0, 100, null, null, null]])))).toBeNull();
    expect(latestSpent([])).toBeNull();
  });

  it('執行額0の年度も「執行のある年度」として扱う', () => {
    expect(latestSpent(yearRows(project([[2025, 10, 0, 0, 0, 10, 0, 0, null]])))?.spent).toBe(0);
  });

  it('執行率が100%を超える年度は、シートの数字が合わない（100.0% は千円の丸めの端数なので、合うものとする）', () => {
    expect(RATE_LIMIT).toBe(100);
    expect(rateOver(77644.3)).toBe(true);
    expect(rateOver(100.1)).toBe(true);
    expect(rateOver(100)).toBe(false);
    expect(rateOver(64.3)).toBe(false);
    expect(rateOver(null)).toBe(false);
    expect(rateOver(undefined)).toBe(false);
    expect(rateOver(Number.NaN)).toBe(false);
    // シートに執行率が無いときは、執行額 ÷ 使えたお金 で出した値で決まる
    expect(rateOver(yearRow([2025, 100, 0, 0, 0, 100, 130, null, null]).rate)).toBe(true);
  });
});

describe('支出先のまとめ', () => {
  const list = [
    payee('株式会社Ａ', 30, { corp: '1111111111111', what: '調査', method: '随意契約（少額）' }),
    payee('株式会社Ｂ', 50, { corp: '2222222222222' }),
    payee('株式会社Ａ', 40, { corp: '1111111111111', what: '運営', method: '一般競争契約（総合評価）', n: 2 }),
    payee('その他', 5),
    payee('株式会社Ａ', 7, { corp: '1111111111111', direct: false }),
    payee('東京都\n（本庁）', 3, { direct: false })
  ];

  it('法人番号ごとにまとめ、金額と契約の件数を足す。いちばん大きい記載の方式を代表にする', () => {
    const { direct } = groupPayees(list);
    expect(direct.map(g => [g.name, g.amount, g.contracts, g.method])).toEqual([
      ['株式会社Ａ', 70, 3, '一般競争契約（総合評価）'],
      ['株式会社Ｂ', 50, 1, '一般競争契約（最低価格）'],
      ['その他', 5, 1, '一般競争契約（最低価格）']
    ]);
    expect(direct[0]?.rows.map(r => r.what)).toEqual(['運営', '調査']);
    expect(methodsOf(direct[0] ?? { rows: [] })).toEqual(['一般競争契約（総合評価）', '随意契約（少額）']);
  });

  it('「府省から直接」と「その先」は、同じ法人でも分ける。法人番号が無ければ名前でまとめる', () => {
    const { further } = groupPayees(list);
    expect(further.map(g => [g.name, g.amount, g.corp])).toEqual([
      ['株式会社Ａ', 7, '1111111111111'],
      ['東京都 （本庁）', 3, null]
    ]);
  });

  it('空なら空', () => {
    expect(groupPayees([])).toEqual({ direct: [], further: [] });
  });

  it('直接の相手だけで終わるシート（endsAtDirect）：その先の相手がいる・載せきれていない・支出先が無い事業は、ちがう', () => {
    const [a, b] = [payee('機構', 100), payee('会社', 5, { direct: false })];
    expect(endsAtDirect({ payees: [a], payeeCount: 1 })).toBe(true);
    expect(endsAtDirect({ payees: [a, b], payeeCount: 2 })).toBe(false);
    expect(endsAtDirect({ payees: [a], payeeCount: 11 })).toBe(false);
    expect(endsAtDirect({ payees: [], payeeCount: 0 })).toBe(false);
  });

  // 018657 のシートの形：郡山市といわき市に、同じ法人番号が書かれている
  const mixed = [payee('郡山市', 138_909_000, { corp: '9000020072044', direct: false }), payee('いわき市', 50_507_000, { corp: '9000020072044', direct: false }), payee('郡山市　', 1_000, { corp: '9000020072044', direct: false })];

  it('同じ法人番号に別の名前の記載があれば、行と契約の中身で、その名前を言える', () => {
    const { further } = groupPayees(mixed);
    expect(further).toHaveLength(1);
    const g = further[0]!;
    expect(g.name).toBe('郡山市');
    expect(mixedNames(g)).toBe('ほかの名前の記載を含む');
    // 2つ以上なら、いくつの名前かも言う（空白だけのちがいは、同じ名前）
    expect(mixedNames({ name: g.name, rows: [...g.rows, { ...g.rows[0]!, name: '北の市' }, { ...g.rows[0]!, name: '北の　市' }] })).toBe('ほかの2つの名前の記載を含む');
    // 空白や全角・半角だけのちがいは、別の名前にしない
    expect(g.rows.map(r => otherName(r, g.name))).toEqual([null, 'いわき市', null]);
    expect(mixedNames(groupPayees(list).direct[0]!)).toBe('');
  });

  it('支出先の画面：法人の名前とちがう名前で書かれていれば、シートの名前（2つ以上なら、名前ごとの金額も）', () => {
    expect(sheetNames(mixed, 'いわき市')).toEqual([
      { name: '郡山市', amount: 138_910_000 },
      { name: 'いわき市', amount: 50_507_000 }
    ]);
    expect(sheetNames([payee('沖縄総合事務局', 5)], '内閣府')).toEqual([{ name: '沖縄総合事務局', amount: null }]);
    expect(sheetNames([payee('内閣府', 5), payee('内閣府　', 5)], '内閣府')).toBeNull();
    expect(sheetNames([], '内閣府')).toBeNull();
    expect(sheetNamesText(mixed, 'いわき市')).toBe('シートの名前：郡山市 1.4億円、いわき市 5,051万円');
    expect(sheetNamesText([payee('内閣府', 5)], '内閣府')).toBeNull();
    // たくさんの局の名前があるときは、大きい5つまで。のこりは数を言う
    const many = Array.from({ length: 8 }, (_, i) => payee(`${'東西南北中上下外'[i]}の局`, 1000 * (9 - i)));
    expect(sheetNamesText(many, '国土交通省')).toBe('シートの名前：東の局 9,000円、西の局 8,000円、南の局 7,000円、北の局 6,000円、中の局 5,000円、ほか3つ');
  });

  it('シートに「その他」とだけ書かれた支出先は、画面の「そのほか」と取りちがえない言い方にする', () => {
    expect(payeeLabel('その他')).toBe('その他（シートに、この名前でまとめて書かれた分）');
    expect(payeeLabel('その他の支出先')).toBe('その他の支出先');
    const b = flowBars(project([[2025, 100, 0, 0, 0, 100, 100, 100, null]], [payee('その他', 60), ...mixed.map(m => ({ ...m, amount: 10, direct: true }))]), 2025);
    expect(b?.payees.kind === 'split' && b.payees.segments.map(s => s.name)).toEqual(['その他（シートに、この名前でまとめて書かれた分）', '郡山市（ほかの名前の記載を含む）', '一覧に載っていない分']);
  });
});

describe('支出先の合計が執行額を超えるか', () => {
  it('丸めのちがい（1% 以内）は超えたとみなさない', () => {
    expect(exceedsSpent(30323400, 30323000)).toBe(false);
    expect(exceedsSpent(100 * (1 + EXCEED_TOLERANCE), 100)).toBe(false);
    expect(exceedsSpent(102, 100)).toBe(true);
  });

  it('執行額が0なのに支払いがあれば、超えている。支払いが0なら超えていない', () => {
    expect(exceedsSpent(1, 0)).toBe(true);
    expect(exceedsSpent(0, 0)).toBe(false);
  });
});

describe('「お金のゆくえ」の横棒', () => {
  const years: RsYear[] = [
    [2025, 800, 100, 100, 0, 1000, 900, 90, 1000],
    [2026, 1000, 0, 0, 0, 1000, null, null, 1100]
  ];

  it('予算・使ったお金・使わなかったお金。目盛りは3本で共通', () => {
    const b = flowBars(project(years, [payee('Ａ', 600)]), 2025);
    expect(b).toMatchObject({ year: 2025, available: 1000, spent: 900, unspent: 100, rate: 90, scale: 1000 });
  });

  it('大きい支出先から色を付け、一覧のほかの支出先は「そのほか」、執行額の残りは「一覧に載っていない分」。足すと執行額', () => {
    const pay = [payee('Ａ', 300), payee('Ｂ', 200), payee('Ｃ', 100), payee('Ｄ', 50), payee('Ｅ', 40), payee('Ｆ', 30), payee('Ｇ', 20, { direct: false })];
    const b = flowBars(project(years, pay), 2025);
    expect(b?.payees.kind).toBe('split');
    if (b?.payees.kind !== 'split') return;
    expect(b.payees.segments.map(s => [s.name, s.amount, s.color])).toEqual([
      ['Ａ', 300, 1],
      ['Ｂ', 200, 2],
      ['Ｃ', 100, 3],
      ['Ｄ', 50, 4],
      ['Ｅ', 40, 5],
      ['そのほか', 30, 0],
      ['一覧に載っていない分', 180, -1]
    ]);
    expect(b.payees.segments.reduce((s, g) => s + g.amount, 0)).toBe(900);
    expect(b.payees.listed).toBe(720);
    expect(b.payees.base).toBe(900);
    expect(colorByKey(b).get('d:n:Ａ')).toBe(1);
    expect(colorByKey(b).has('rest')).toBe(false);
    expect(colorByKey(b).has('unlisted')).toBe(false);
  });

  it('同じ法人の複数の契約は、1つの区切りにまとめる', () => {
    const pay = [payee('Ａ', 300, { corp: '1' }), payee('Ａ', 200, { corp: '1' }), payee('Ｂ', 100)];
    const b = flowBars(project(years, pay), 2025);
    if (b?.payees.kind !== 'split') throw new Error('split のはず');
    expect(b.payees.segments.map(s => [s.name, s.amount])).toEqual([
      ['Ａ', 500],
      ['Ｂ', 100],
      ['一覧に載っていない分', 300]
    ]);
  });

  it('丸めのちがいほどの残りは「一覧に載っていない分」にしない', () => {
    const b = flowBars(project(years, [payee('Ａ', 896)]), 2025);
    if (b?.payees.kind !== 'split') throw new Error('split のはず');
    expect(b.payees.segments.map(s => s.name)).toEqual(['Ａ']);
  });

  it('府省から直接の支出先の合計が執行額を超えるときは、割合を描かない', () => {
    const b = flowBars(project(years, [payee('総務省', 2000), payee('東京都', 100, { direct: false })]), 2025);
    expect(b?.payees).toEqual({ kind: 'exceed', listed: 2000 });
    expect(b?.scale).toBe(1000);
    expect(colorByKey(b ?? null).size).toBe(0);
  });

  it('その先の支出先は、執行額の内訳に数えない', () => {
    const b = flowBars(project(years, [payee('Ａ', 100), payee('Ｂ', 5000, { direct: false })]), 2025);
    expect(b?.payees.kind).toBe('split');
  });

  it('府省から直接の支出先が無い・執行額が0なら、支出先の棒は作らない', () => {
    expect(flowBars(project(years, [payee('Ｂ', 50, { direct: false })]), 2025)?.payees.kind).toBe('none');
    expect(flowBars(project([[2025, 10, 0, 0, 0, 10, 0, 0, null]], [payee('Ａ', 0)]), 2025)?.payees.kind).toBe('none');
    expect(flowBars(project(years, []), 2025)?.payees.kind).toBe('none');
  });

  it('執行額のある最新の年度が、支出先の年度とちがえば重ねない', () => {
    const b = flowBars(project([[2023, 10, 0, 0, 0, 10, 9, 90, null]], [payee('Ａ', 5)]), 2025);
    expect(b).toMatchObject({ year: 2023, payees: { kind: 'other-year' } });
  });

  it('執行が予算より多い（執行率100%超）ときは、執行額を目盛りの最大にし、使わなかったお金は0', () => {
    const b = flowBars(project([[2025, 100, 0, 0, 0, 100, 114, 114, null]], [payee('Ａ', 50)]), 2025);
    expect(b).toMatchObject({ available: 100, spent: 114, unspent: 0, scale: 114 });
  });

  it('執行率100%超の年度はシートの数字が合わないので、支出先の割合も「一覧に載っていない分」も出さない', () => {
    const b = flowBars(project([[2025, 100, 0, 0, 0, 100, 114, 114, null]], [payee('Ａ', 50)]), 2025);
    expect(b).toMatchObject({ unreconciled: true, rate: 114, payees: { kind: 'unreconciled', listed: 50 } });
    expect(colorByKey(b ?? null).size).toBe(0);
    // 006511（児童虐待防止対策費）の令和7年度：使えたお金 3,090.3万円に、執行額 239.9億円・執行率 77,644.3% と書かれている
    const real = flowBars(
      project(
        [
          [2024, 30903000, 0, 0, 0, 30903000, 19866000, 64.3, 30903000],
          [2025, 30903000, 0, 0, 0, 30903000, 23994423000, 77644.3, 30903000]
        ],
        [payee('株式会社イマージュ', 6075000), payee('ユアサハラ法律特許事務所', 2358000)]
      ),
      2025
    );
    expect(real?.unreconciled).toBe(true);
    expect(real?.payees).toEqual({ kind: 'unreconciled', listed: 8433000 });
    // 支出先の年度とちがう年度でも、合わないことは分かる
    expect(flowBars(project([[2023, 10, 0, 0, 0, 10, 12, 120, null]], [payee('Ａ', 5)]), 2025)).toMatchObject({ unreconciled: true, payees: { kind: 'other-year' } });
  });

  it('執行率がちょうど100%（執行額を千円に丸めた端数で、わずかに上回るものを含む）は合うものとして描く', () => {
    const b = flowBars(project([[2025, 1000, 0, 0, 0, 1000, 1000.4, 100, null]], [payee('Ａ', 600)]), 2025);
    expect(b).toMatchObject({ unreconciled: false, payees: { kind: 'split' } });
    expect(flowBars(project(years, [payee('Ａ', 600)]), 2025)?.unreconciled).toBe(false);
  });

  it('予算の記載が無い年度は、使ったお金だけ', () => {
    const b = flowBars(project([[2025, 0, 0, 0, 0, null, 246, null, null]], [payee('Ａ', 200)]), 2025);
    expect(b).toMatchObject({ available: null, spent: 246, unspent: 0, rate: null, scale: 246 });
  });

  it('執行の記録が無ければ null', () => {
    expect(flowBars(project([[2026, 100, 0, 0, 0, 100, null, null, null]]), 2025)).toBeNull();
    expect(flowBars(project([]), 2025)).toBeNull();
  });
});

describe('一般会計と特別会計', () => {
  it('b − g を特別会計とし、特別会計の名前を添える', () => {
    expect(accountSplit({ b: 300, g: 100 }, ['一般会計', '労働保険'])).toEqual({ total: 300, general: 100, special: 200, specialNames: ['労働保険'] });
    expect(accountSplit({ b: 0, g: 0 }, [])).toEqual({ total: 0, general: 0, special: 0, specialNames: [] });
  });
});

describe('大きく出す数字', () => {
  const rows = yearRows(
    project([
      [2025, 800, 100, 0, 0, 900, 850, 94.4, 1000],
      [2026, 1000, 0, 0, 0, 1000, null, null, 1300]
    ])
  );

  it('支出先と執行額は、シートの年度の前年度', () => {
    expect(payeeYearOf(2026)).toBe(2025);
  });

  it('今年度の当初予算。一般会計と特別会計の両方があるときだけ内訳を付ける', () => {
    expect(budgetFigure(rows, 2026, { b: 1000, g: 400 }, ['一般会計', '労働保険'])).toEqual({
      year: 2026,
      kind: 'initial',
      value: 1000,
      split: { total: 1000, general: 400, special: 600, specialNames: ['労働保険'] },
      specialOnly: null
    });
    expect(budgetFigure(rows, 2026, { b: 1000, g: 1000 }, ['一般会計'])).toMatchObject({ value: 1000, split: null, specialOnly: null });
  });

  it('特別会計だけなら、その名前を添える', () => {
    expect(budgetFigure(rows, 2026, { b: 1000, g: 0 }, ['年金'])).toMatchObject({ split: null, specialOnly: ['年金'] });
  });

  it('索引の金額が当初予算と合わなければ、内訳は付けない', () => {
    expect(budgetFigure(rows, 2026, { b: 999, g: 0 }, ['年金'])).toMatchObject({ value: 1000, split: null, specialOnly: null });
    expect(budgetFigure(rows, 2026, null, [])).toMatchObject({ value: 1000, split: null });
  });

  it('当初予算が0でも、補正や繰越しで使えるお金があれば、それを出す。どれも無ければ null（0とは書かない）', () => {
    const r = yearRows(project([[2026, 0, 50, 20, 0, null, null, null, null]]));
    expect(budgetFigure(r, 2026, { b: 0, g: 0 }, [])).toMatchObject({ kind: 'available', value: 70 });
    expect(budgetFigure(yearRows(project([[2026, 0, 0, 0, 0, null, null, null, 30]])), 2026, null, [])).toBeNull();
    expect(budgetFigure(rows, 2027, null, [])).toBeNull();
    expect(budgetFigure([], 2026, null, [])).toBeNull();
  });

  it('来年度の要求と、今年度の当初予算からの増減', () => {
    expect(requestFigure(rows, 2026)).toEqual({ year: 2027, value: 1300, base: 1000, diff: 300, pct: 30 });
  });

  it('今年度の当初予算が0なら、増減は出さない。要求の記載が無ければ null', () => {
    expect(requestFigure(yearRows(project([[2026, 0, 0, 0, 0, null, null, null, 40]])), 2026)).toEqual({ year: 2027, value: 40, base: null, diff: null, pct: null });
    expect(requestFigure(yearRows(project([[2026, 10, 0, 0, 0, 10, null, null, null]])), 2026)).toBeNull();
    expect(requestFigure([], 2026)).toBeNull();
  });
});

describe('予算と執行の推移', () => {
  it('1つの目盛り（全年度の最大）で、古い順。数の無い年度は除く', () => {
    const { bars, max } = yearBars(
      yearRows(
        project([
          [2026, 100, 0, 0, 0, 100, null, null, null],
          [2023, 0, 0, 0, 0, null, null, null, null],
          [2024, 200, 0, 0, 0, 200, 50, 25, null],
          [2025, 0, 0, 0, 0, null, 0, null, null]
        ])
      )
    );
    expect(max).toBe(200);
    expect(bars.map(b => [b.year, b.availPct, b.spentPct])).toEqual([
      [2024, 100, 25],
      [2025, 0, 0],
      [2026, 50, 0]
    ]);
  });

  it('シートの数字が合わない年度（執行率100%超）の使ったお金は、目盛りを決めず、いちばん上で止める', () => {
    // 006511 の形：令和7年度だけ、使えたお金の777倍の執行額
    const { bars, max } = yearBars(
      yearRows(
        project([
          [2023, 30903000, 0, 0, 0, 30903000, 23504000, 76.1, 30903000],
          [2024, 30903000, 0, 0, 0, 30903000, 19866000, 64.3, 30903000],
          [2025, 30903000, 0, 0, 0, 30903000, 23994423000, 77644.3, 30903000],
          [2026, 30903000, 0, 0, 0, 30903000, null, null, 30903000]
        ])
      )
    );
    expect(max).toBe(30903000);
    expect(bars.map(b => [b.year, b.doubt, b.capped, b.availPct, Math.round(b.spentPct)])).toEqual([
      [2023, false, false, 100, 76],
      [2024, false, false, 100, 64],
      [2025, true, true, 100, 100],
      [2026, false, false, 100, 0]
    ]);
    // ほかに数がなければ、その数で目盛りを決める（止めてはいない）
    const only = yearBars(yearRows(project([[2025, 0, 0, 0, 0, null, 500, 120, null]])));
    expect(only.max).toBe(500);
    expect(only.bars[0]).toMatchObject({ doubt: true, capped: false, spentPct: 100 });
  });

  it('合わない年度でも、使ったお金が目盛りの中に収まれば、止めずに実際の高さで描く（capped は false）', () => {
    // 000050 の形：令和4年度は使えたお金 3,200万円に対して使ったお金 3,400万円（執行率106.3%）。いちばん上は令和6年度の 4,024.2万円
    const { bars, max } = yearBars(
      yearRows(
        project([
          [2021, 32000000, 0, 0, 0, 32000000, 24000000, 75, 37000000],
          [2022, 32000000, 0, 0, 0, 32000000, 34000000, 106.3, 35000000],
          [2023, 28000000, 0, 0, 0, 28000000, 27121000, 96.9, 28000000],
          [2024, 22242000, 18000000, 0, 0, 40242000, 21826000, 54.2, 30000000],
          [2025, 21618000, 0, 18000000, 0, 39618000, 27381000, 69.1, null]
        ])
      )
    );
    expect(max).toBe(40242000);
    const y2022 = bars.find(b => b.year === 2022);
    expect(y2022).toMatchObject({ doubt: true, capped: false });
    expect(y2022!.spentPct).toBeCloseTo((34000000 / 40242000) * 100, 6);
    expect(bars.some(b => b.capped)).toBe(false);
  });

  it('とても小さい値も見えるように残す。年度が無ければ空', () => {
    const { bars } = yearBars(yearRows(project([[2025, 1e9, 0, 0, 0, 1e9, 1, 0, null]])));
    expect(bars[0]?.spentPct).toBeGreaterThan(0);
    expect(yearBars([])).toEqual({ bars: [], max: 0 });
  });
});

describe('1つの法人に支払った事業', () => {
  const a = project([], [payee('Ａ', 10, { corp: 'X' }), payee('Ａ', 30, { corp: 'X', direct: false })], '000001');
  const b = project([], [payee('Ｂ', 5, { corp: 'Y' })], '000002');

  it('金額の出る事業を先に。記載が上位10件に無い事業は金額なしで、索引の順のままうしろに残し、読めなかった事業も残す', () => {
    const out = payeeProjects('X', ['000002', '000001', '000009', '000001'], [a, b]);
    expect(out.map(p => [p.id, p.project?.id ?? null, p.amount, p.direct, p.rows.map(r => r.amount)])).toEqual([
      ['000001', '000001', 40, true, [30, 10]],
      ['000002', '000002', null, false, []],
      ['000009', null, null, false, []]
    ]);
  });

  it('1つの事業に2つの記載がある法人は、足した額で並べる（索引の、1つの記載の大きい順とはちがうことがある）', () => {
    // 索引は1つの記載の大きい順：000011（63）、000012（57）。000012 は2つの記載（57 と 10）を足すと 67 で、こちらが先
    const p11 = project([], [payee('Ｍ', 63, { corp: 'M' })], '000011');
    const p12 = project([], [payee('Ｍ', 57, { corp: 'M' }), payee('Ｍ', 10, { corp: 'M', direct: false })], '000012');
    const p13 = project([], [payee('Ｍ', 63, { corp: 'M' })], '000013');
    const out = payeeProjects('M', ['000011', '000013', '000012'], [p11, p12, p13]);
    expect(out.map(p => [p.id, p.amount])).toEqual([
      ['000012', 67],
      ['000011', 63],
      ['000013', 63]
    ]);
  });

  describe('金額が0の記載（0円とは出さない）', () => {
    const exec = (): RsYear[] => [[2025, 100, 0, 0, 0, 100, 90, 90, null]];
    // 020937 のような形：ほかの支出先には金額があり、この法人（Ｔ）の記載は0
    const withOthers = project(exec(), [payee('Ｎ', 69, { corp: 'N' }), payee('Ｔ', 0, { corp: 'T', direct: false })], '000021');
    // 022103 のような形：支出先がどれも0（名前だけ）。この法人（Ｏ）は、このデータに載る支出先に入っていない
    const namesOnly = project([[2026, 300, 0, 0, 0, 300, null, null, 500]], [payee('Ａ', 0, { corp: 'A' }), payee('Ｂ', 0, { corp: 'B' })], '000022');
    // 金額のある事業で、この法人が上位に入っていない
    const ranked = project(exec(), [payee('Ｎ', 69, { corp: 'N' })], '000023');
    const paid = project(exec(), [payee('Ｔ', 40, { corp: 'T' })], '000024');

    it('記載が0の事業は金額0のまま残り、金額のある事業のうしろ、記載の見つからない事業の前に並ぶ', () => {
      const out = payeeProjects('T', ['000021', '000023', '000024'], [withOthers, ranked, paid]);
      expect(out.map(p => [p.id, p.amount, p.rows.length])).toEqual([
        ['000024', 40, 1],
        ['000021', 0, 1],
        ['000023', null, 0]
      ]);
    });

    it('記載が0なら「金額の記載なし」。ほかの支出先に金額があってもなくても同じ', () => {
      const [zero] = payeeProjects('T', ['000021'], [withOthers]);
      expect(zero && paidShow(zero, 40)).toBe('no-amount');
      const [names] = payeeProjects('A', ['000022'], [namesOnly]);
      expect(names && paidShow(names, 0)).toBe('no-amount');
      const [pos] = payeeProjects('T', ['000024'], [paid]);
      expect(pos && paidShow(pos, 40)).toBe('amount');
    });

    it('上位に入っていない記載：支出先にどれも金額の無い事業や、合計が0の法人では「上位10件に入っていない」とは言わない', () => {
      const [inNamesOnly] = payeeProjects('O', ['000022'], [namesOnly]);
      expect(inNamesOnly && paidShow(inNamesOnly, 0)).toBe('unlisted-no-amount');
      expect(inNamesOnly && paidShow(inNamesOnly, 500)).toBe('unlisted-no-amount');
      const [inRanked] = payeeProjects('O', ['000023'], [ranked]);
      expect(inRanked && paidShow(inRanked, 500)).toBe('unlisted');
      expect(inRanked && paidShow(inRanked, 0)).toBe('unlisted-no-amount');
      const [gone] = payeeProjects('O', ['000099'], []);
      expect(gone && paidShow(gone, 500)).toBe('missing');
    });

    it('合計の年度：合計が0なら付けない。支出先の年度の執行額の記録がない事業があっても付けない', () => {
      expect(payeeTotalYear(40, [withOthers, paid], 2025)).toBe(2025);
      expect(payeeTotalYear(0, [withOthers, paid], 2025)).toBeNull();
      expect(payeeTotalYear(0, [namesOnly], 2025)).toBeNull();
      const newer = project([[2026, 300, 0, 0, 0, 300, null, null, 500]], [payee('Ｔ', 30, { corp: 'T' })], '000025');
      expect(payeeTotalYear(70, [paid, newer], 2025)).toBeNull();
      // 名前だけの事業は、この法人の合計に足されないので、年度を外す理由にしない
      expect(payeeTotalYear(40, [paid, namesOnly], 2025)).toBe(2025);
      expect(payeeTotalYear(40, [], 2025)).toBe(2025);
    });
  });
});

describe('支出先の割合の分母', () => {
  it('合計が執行額以下なら執行額。丸めほど（1%以内）超えるなら合計。それより超えるか執行額が無ければ出さない', () => {
    expect(shareBase(800, 1000)).toBe(1000);
    expect(shareBase(1005, 1000)).toBe(1005);
    expect(shareBase(1011, 1000)).toBeNull();
    expect(shareBase(0, 1000)).toBe(1000);
    expect(shareBase(10, 0)).toBeNull();
    expect(shareBase(10, null)).toBeNull();
  });

  it('支出先の一覧：割合の分母と横棒の目盛り。シートの数字が合わない年度は割合を出さず、目盛りは支出先の金額だけ', () => {
    expect(payeeScale([600, 300], 900, 1000, false)).toEqual({ base: 1000, max: 1000 });
    expect(payeeScale([600, 300], 900, null, false)).toEqual({ base: null, max: 600 });
    // 006511：執行額 239.9億円に対しては割合を出さず、横棒は いちばん大きい支出先 607.5万円 を目盛りにする
    expect(payeeScale([6075000, 2358000], 8433000, 23994423000, true)).toEqual({ base: null, max: 6075000 });
    expect(payeeScale([], 0, 100, true)).toEqual({ base: null, max: 0 });
  });

  it('府省から直接の合計（その先は数えない）', () => {
    const { direct, further } = groupPayees([payee('Ａ', 300), payee('Ａ', 200), payee('Ｂ', 50, { direct: false })]);
    expect(directTotal([...direct, ...further])).toBe(500);
    expect(directTotal([])).toBe(0);
  });

  it('丸めほど超えるとき、横棒の色の割合は、足しても100%を超えない', () => {
    // 005612 のような形：執行額 1000 に対し、直接の支出先が 999 と 2（計 1001）
    const b = flowBars(project([[2025, 1000, 0, 0, 0, 1000, 1000, 100, null]], [payee('Ａ', 999), payee('Ｂ', 2)]), 2025);
    if (b?.payees.kind !== 'split') throw new Error('split のはず');
    expect(b.payees.listed).toBe(1001);
    expect(b.payees.base).toBe(1001);
    const { base } = b.payees;
    const sum = b.payees.segments.reduce((s, g) => s + g.amount / base, 0);
    expect(sum).toBeLessThanOrEqual(1);
  });
});

describe('支出先の一覧の年度', () => {
  const rows = yearRows(
    project([
      [2025, 100, 0, 0, 0, 100, 90, 90, null],
      [2026, 100, 0, 0, 0, 100, null, null, 120]
    ])
  );

  it('支出先の年度に執行額があれば、その年度の支払いとして出す', () => {
    expect(payeeListKind([payee('Ａ', 50)], rows, 2025)).toBe('year');
  });

  it('金額がどれも0なら、名前だけ（年度も金額も書かない）', () => {
    expect(payeeListKind([payee('Ａ', 0), payee('Ｂ', 0)], rows, 2025)).toBe('names-only');
  });

  it('支出先の年度の行が無い、または執行額が無い事業（新しく始まった事業など）は、その年度とは書かない', () => {
    const only2026 = yearRows(project([[2026, 100, 0, 0, 0, 100, null, null, 120]]));
    expect(payeeListKind([payee('Ａ', 50)], only2026, 2025)).toBe('no-exec');
    const noSpent = yearRows(project([[2025, 100, 0, 0, 0, 100, null, null, null]]));
    expect(payeeListKind([payee('Ａ', 50)], noSpent, 2025)).toBe('no-exec');
    expect(payeeListKind([payee('Ａ', 0)], only2026, 2025)).toBe('names-only');
  });
});

describe('国税庁 法人番号公表サイトへのリンク', () => {
  it('13桁の数字のときだけ', () => {
    expect(ntaUrl('7010005013337')).toBe('https://www.houjin-bangou.nta.go.jp/henkorireki-johoto.html?selHouzinNo=7010005013337');
    expect(ntaUrl('701000501333')).toBeNull();
    expect(ntaUrl('70100050133a7')).toBeNull();
    expect(ntaUrl(null)).toBeNull();
    expect(ntaUrl('')).toBeNull();
  });
});

describe('支出先の残りの記載をさがす、公式の「シート検索」', () => {
  it('出典が行政事業レビュー見える化サイトのときだけ、シート検索のページ', () => {
    expect(sheetSearchUrl('https://rssystem.go.jp')).toBe('https://rssystem.go.jp/project');
    expect(sheetSearchUrl('https://rssystem.go.jp/download-csv/2026')).toBe('https://rssystem.go.jp/project');
  });
  it('ほかのサイト・http・似た名前のサイト・空なら出さない', () => {
    expect(sheetSearchUrl('http://rssystem.go.jp')).toBeNull();
    expect(sheetSearchUrl('https://rssystem.go.jp.example.com/')).toBeNull();
    expect(sheetSearchUrl('https://example.com/rssystem.go.jp')).toBeNull();
    expect(sheetSearchUrl('')).toBeNull();
    expect(sheetSearchUrl(null)).toBeNull();
    expect(sheetSearchUrl(undefined)).toBeNull();
  });
});

describe('どの行も上位に入っていないとき、わけを1回だけ言う', () => {
  const listed = (n: number, id = '000001') => project([], Array.from({ length: n }, (_, i) => payee('社' + i, 10)), id);
  const item = (p: RsProject | null) => ({ project: p, rows: [], amount: null });

  it('2つ以上の事業が、同じ件数の一覧に入っていなければ、その件数', () => {
    expect(allUnlisted([item(listed(10)), item(listed(10, '000002'))], 100)).toBe(10);
    // 1つの支出先に名前がいくつも書かれていて、記載が10より多くても、支出先は10まで
    expect(allUnlisted([item(listed(10)), item(listed(17, '000002'))], 100)).toBe(10);
  });

  it('1つだけ・件数がちがう・載っている行がある・読めない事業があるときは、行ごとに言う', () => {
    expect(allUnlisted([item(listed(10))], 100)).toBeNull();
    expect(allUnlisted([item(listed(10)), item(listed(9, '000002'))], 100)).toBeNull();
    expect(allUnlisted([item(listed(10)), { project: listed(10, '000002'), rows: [payee('社0', 10)], amount: 10 }], 100)).toBeNull();
    expect(allUnlisted([item(listed(10)), item(null)], 100)).toBeNull();
  });
});

describe('使ったお金が書かれていないときのことば', () => {
  it('シートの年度からは「まだなし」、終わった年度は「記録なし」', () => {
    expect(noSpentWord(2026, 2026)).toBe('まだなし');
    expect(noSpentWord(2027, 2026)).toBe('まだなし');
    expect(noSpentWord(2025, 2026)).toBe('記録なし');
    expect(noSpentWord(2021, 2026)).toBe('記録なし');
  });

  it('「まだ記録がありません」と言うのは、シートの年度からの事業だけ', () => {
    const now = yearRow([2026, 100, 0, 0, 0, 100, null, null, null]);
    const before = yearRow([2025, 0, 50, 0, 0, 50, null, null, null]);
    const empty = yearRow([2025, 0, 0, 0, 0, null, null, null, null]);
    expect(notYetSpent([now], 2026, 2026)).toBe(true);
    expect(notYetSpent([], 2027, 2026)).toBe(true);
    // 前の年度の行があっても、お金が無かったなら、まだ始まっていない
    expect(notYetSpent([empty, now], 2026, 2026)).toBe(true);
    expect(notYetSpent([before, now], 2026, 2026)).toBe(false);
    expect(notYetSpent([now], 2019, 2026)).toBe(false);
    expect(notYetSpent([now], null, 2026)).toBe(false);
  });

  it('シートに金額があるか：年度ごとの金額か、支出先の金額のどれか1つでも', () => {
    const none = yearRow([2026, 0, 0, 0, 0, null, null, null, null]);
    expect(hasAnyAmount([], [])).toBe(false);
    expect(hasAnyAmount([none], [{ amount: 0 }])).toBe(false);
    expect(hasAnyAmount([none], [{ amount: 0 }, { amount: 1000 }])).toBe(true);
    expect(hasAnyAmount([yearRow([2025, 0, 30, 0, 0, 30, null, null, null])], [])).toBe(true);
    expect(hasAnyAmount([yearRow([2025, 0, 0, 0, 0, 0, null, null, 100])], [])).toBe(true);
  });
});
