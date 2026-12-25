import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { BudgetFile } from '../types.ts';
import { asksRevised, asksTotal, otherYear, totalYearly, yearLine, yearsCompared } from './fiscal.ts';

const TODAY = '2026-12-17';
const fy = (JSON.parse(readFileSync(fileURLToPath(new URL('../../../data/budget/current.json', import.meta.url)), 'utf8')) as BudgetFile).fy;

describe('どの年度の予算を聞かれたか（otherYear）', () => {
  it('いまの予算（令和8年度）とは別の年度を言っていれば、その年度', () => {
    for (const [q, year] of [
      ['去年の税収はいくら？', 2025],
      ['昨年度の税収は？', 2025],
      ['前年度の防衛費は？', 2025],
      ['おととしの防衛費は？', 2024],
      ['一昨年度の防衛費は？', 2024],
      ['来年度の防衛費はいくらになりますか', 2027],
      ['再来年度の予算は？', 2028],
      ['5年前の防衛費は？', 2021],
      ['令和7年度の社会保障費は？', 2025],
      ['令和元年度の予算は？', 2019],
      ['R7年度の防衛費は？', 2025],
      ['平成30年度の公共事業費は？', 2018],
      ['2020年度の防衛費は？', 2020],
      ['２０２０年の防衛費は？', 2020],
      ['さきおととしの防衛費は？', 2023],
      // 漢数字も、昭和も
      ['平成三十年度の公共事業費は？', 2018],
      ['令和五年度の防衛費は？', 2023],
      ['二〇二〇年度の予算は？', 2020],
      ['三年前の防衛費は？', 2023],
      ['昭和60年の予算は？', 1985]
    ] as const)
      expect(otherYear(q, 2026, TODAY), q).toBe(year);
  });

  it('いまの年度・年度を言わない・くらべているだけなら、null（いまの年度の答えに、前の年度との差と推移が入っている）', () => {
    for (const q of [
      '防衛費は？',
      '今年度の予算はいくら？',
      '今年の防衛費は？',
      '令和8年度の税収は？',
      '2026年度の予算は？',
      '防衛費は去年より増えた？',
      '防衛費は去年と比べてどう？',
      '防衛費は前年度から増えた？',
      '防衛費の前年度比は？',
      '令和2年度と比べて防衛費は増えた？',
      '去年の防衛費と比べて増えた？',
      '平成29年度からの推移は？'
    ])
      expect(otherYear(q, 2026, TODAY), q).toBeNull();
  });

  it('「年度」はきょうの年度から、「年」はきょうの年から数える（1月から3月は、年と年度の数字がちがう）', () => {
    const day = '2027-02-10';
    for (const [q, year] of [
      ['昨年度の税収は？', 2025],
      ['来年度の予算は？', 2027],
      ['今年度の予算は？', null],
      // 「去年」（2026年）の4月に始まったのが、いまの令和8年度。「今年」だけなら、いまの予算のこと
      ['去年の予算は？', null],
      ['今年の予算は？', null]
    ] as const)
      expect(otherYear(q, 2026, day), q).toBe(year);
  });
});

describe('いくつの年度をくらべているか（yearsCompared）', () => {
  it('並べた年度・から まで・と比べて。ひとつなら、くらべていない', () => {
    for (const [q, years] of [
      ['2020年から2023年まで防衛費はどれだけ増えた？', [2020, 2023]],
      ['令和3年度と令和5年度の防衛費は？', [2021, 2023]],
      ['おととしと去年の防衛費は？', [2024, 2025]],
      ['2020年度、2021年度、2022年度の税収は？', [2020, 2021, 2022]],
      // もう一方を言っていなければ、いまの予算とくらべる
      ['令和2年度と比べて防衛費は増えた？', [2020, 2026]],
      ['防衛費は5年前と比べて？', [2021, 2026]],
      ['平成29年度からの推移は？', [2017, 2026]]
    ] as const)
      expect(yearsCompared(q, 2026, TODAY), q).toEqual(years);
    for (const q of ['防衛費は？', '令和2年度の防衛費は？', '去年と今年の防衛費は？']) expect(yearsCompared(q, 2026, TODAY), q).toEqual([]);
  });
});

describe('その年度の額の1文（yearLine）', () => {
  const now = fy.years.at(-1)!;
  const item = { name: '防衛関係費', okuPrev: 87005, trend: fy.years.map((_, i) => i + 1) };

  it('前の年度は、公表の正確な額から。もっと前は、推移の額。推移の始まりより前と、これからの年度は、データに無いと言う', () => {
    expect(yearLine(item, now - 1, fy)).toBe('令和7年度の防衛関係費は、当初予算で8.7兆円です。');
    expect(yearLine(item, fy.years[0]!, fy)).toMatch(/^\S+年度の防衛関係費は、当初予算で1\.0兆円です。$/);
    expect(yearLine(item, fy.years[0]! - 1, fy)).toMatch(/の防衛関係費の額は、このサイトのデータにありません。$/);
    expect(yearLine(item, now + 1, fy)).toBe('令和9年度の防衛関係費の額は、まだこのサイトのデータにありません。');
  });

  it('推移の無いもの（内訳・税目）は、前の年度まで', () => {
    expect(yearLine({ name: '年金', okuPrev: 140000 }, now - 1, fy)).toBe('令和7年度の年金は、当初予算で14.0兆円です。');
    expect(yearLine({ name: '年金', okuPrev: 140000 }, now - 2, fy)).toBe('令和6年度の年金の額は、このサイトのデータにありません。');
  });

  it('総額：実際のデータの、前の年度と推移', () => {
    const total = totalYearly(fy);
    expect(yearLine(total, now - 1, fy)).toMatch(/^令和7年度の国の予算（一般会計の総額）は、当初予算で115\.2兆円です。$/);
    for (const y of fy.years.slice(0, -1)) expect(yearLine(total, y, fy), String(y)).toContain('は、当初予算で');
  });
});

describe('補正予算を入れたあとの額を聞いているか（asksRevised）', () => {
  it('入れた・含めた・後の額。補正予算そのものの額は、ちがう', () => {
    for (const q of ['補正後の予算は？', '補正予算を含めた額は？', '補正を入れた予算は？', '補正後の国債の発行額は？']) expect(asksRevised(q), q).toBe(true);
    for (const q of ['補正予算はいくら？', '補正予算の内容は？', '当初予算は？']) expect(asksRevised(q), q).toBe(false);
  });
});

describe('国の予算の全体を聞いているか（asksTotal）', () => {
  it('全体のことばだけなら、全体のこと。ほかのことばがあれば、それを聞いている', () => {
    for (const q of ['国の予算はいくら？', '予算は？', '予算', '日本の予算の総額は？', '一般会計の総額は？', '今年度の予算はいくら？', '去年の予算は？', '令和7年度の予算はいくら？', '来年度の予算はいくらですか？', '国の予算は全部でいくら？', '国家予算はいくら？', '歳出の総額は？'])
      expect(asksTotal(q), q).toBe(true);
    for (const q of ['防衛費の予算はいくら？', '防衛関係費の予算はいくら？', '教育の予算は？', '補正予算はいくら？', '予算の内訳は？', '児童手当の予算は？', '東京都の予算は？', '税収はいくら？', '国の借金はいくら？', '予算案はいつ決まる？'])
      expect(asksTotal(q), q).toBe(false);
  });

  it('いくらで成立した・いくらに決まった・見せて・1人あたりも、全体のこと。成立したか・いつかは、額を聞いていない', () => {
    for (const q of ['予算はいくらで成立した？', '予算はいくらに決まった？', '予算を見せて', '国の予算は1人あたりいくら？', '国民一人当たりの予算は？']) expect(asksTotal(q), q).toBe(true);
    for (const q of ['予算は成立した？', '予算は決まった？', '予算はいつ成立する？']) expect(asksTotal(q), q).toBe(false);
  });
});
