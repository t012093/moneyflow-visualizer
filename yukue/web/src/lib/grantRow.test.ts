import { describe, expect, it } from 'vitest';
import type { JGrant } from '../types.ts';
import { grantAmt, grantSub, grantWhen } from './grantRow.ts';
import { areaName, areaNow, areaPref, filterJGrants, fitsStaff, nearArea, OWN_AREA } from './jgrants.ts';

const TODAY = '2026-12-24';
const grant = (over: Partial<JGrant>): JGrant => ({ id: 'g', title: '補助金', maxAmount: null, start: '2026-12-01', end: null, area: '全国', employees: '', url: 'https://www.jgrants-portal.go.jp/subsidy/g', ...over });

describe('補助金の行：いつまで', () => {
  it('締切の数（きょう・あしたは、ことば）。締切の時刻はデータに無い', () => {
    expect(grantWhen(grant({ end: '2026-12-24' }), TODAY)).toMatchObject({ word: 'きょう', soon: true, over: false });
    expect(grantWhen(grant({ end: '2026-12-25' }), TODAY)).toMatchObject({ word: 'あした', date: '12月25日（金）', rest: 'まで' });
    expect(grantWhen(grant({ end: '2027-01-20' }), TODAY)).toMatchObject({ n: 27, soon: false });
    expect(grantWhen(grant({ end: '2029-12-24' }), TODAY)).toMatchObject({ day: '2029年12月24日（月）', line: 1 });
  });

  it('締切の記載が無い・受付の始まる前', () => {
    expect(grantWhen(grant({}), TODAY)).toEqual({ word: '受付中', rest: '締切の記載なし', soon: false, over: false });
    expect(grantWhen(grant({ start: '2027-01-08', end: '2027-02-01' }), TODAY)).toEqual({ word: '受付前', date: '2027年1月8日（金）', rest: 'から', soon: false, over: false });
  });

  it('同じ公募の制度が受付を終えていれば「受付終了」。手順の期限を過ぎただけなら、締切の数のまま', () => {
    const g = grant({ end: '2026-12-28' });
    expect(grantWhen(g, TODAY, { status: 'closed' })).toMatchObject({ word: '受付終了', over: true });
    expect(grantWhen(g, TODAY, { status: 'open', deadline: '2026-12-28', cutoffs: [{ date: '2026-12-20', what: '依頼' }] })).toMatchObject({ n: 4, soon: true });
  });
});

describe('補助金の行：対象の地域・規模・金額', () => {
  it('地域（無ければ「記載なし」）と、あれば規模。受付の始まる前なら、締切も', () => {
    expect(grantSub(grant({ area: '東京都 / 神奈川県', employees: '20名以下' }), TODAY)).toEqual(['対象の地域：東京都、神奈川県', '規模：20名以下']);
    expect(grantSub(grant({ area: '' }), TODAY)).toEqual(['対象の地域：記載なし']);
    expect(grantSub(grant({ start: '2027-01-08', end: '2027-02-01' }), TODAY)).toEqual(['対象の地域：全国', '締切：2027年2月1日（月）']);
  });

  it('金額が載っていなければ null', () => {
    expect(grantAmt(grant({ maxAmount: 2_000_000 }))).toBe('上限200万円');
    expect(grantAmt(grant({}))).toBeNull();
  });
});

describe('地域で絞る：全国と〈県〉', () => {
  const items = [
    grant({ id: 'jp' }),
    grant({ id: 'osaka', area: '大阪府' }),
    grant({ id: 'tokyo', area: '東京都' }),
    grant({ id: 'many', area: '北海道・大阪府・茨城県など15地域' }),
    grant({ id: 'end', area: '北海道・大阪府など3地域' }),
    grant({ id: 'none', area: '' })
  ];
  const ids = (area: string): string[] => filterJGrants(items, { query: '', area }, TODAY).map(g => g.id);

  it('全国のものと、その県のもの（「・」で並べた中の県も）', () => {
    expect(ids(nearArea('大阪府'))).toEqual(['jp', 'osaka', 'many', 'end']);
    expect(ids('全国')).toEqual(['jp']);
    expect(ids('東京都')).toEqual(['tokyo']);
    // 「〈県〉だけ」は、「全国と〈県〉」から全国のものを除いたもの
    expect(ids('大阪府')).toEqual(['osaka', 'many', 'end']);
    // その県だけの補助金が無い県でも、全国のものは出る
    expect([ids(nearArea('福岡県')), ids('福岡県')]).toEqual([['jp'], []]);
    expect(ids('')).toHaveLength(6);
  });

  it('設定の都道府県の札は、設定が変われば読みかえ、空になれば、すべての地域。自分でえらんだ都道府県は、そのまま', () => {
    expect(areaNow(OWN_AREA, '京都府')).toBe(nearArea('京都府'));
    expect(areaNow(OWN_AREA, '')).toBe('');
    expect(areaNow(nearArea('大阪府'), '京都府')).toBe(nearArea('大阪府'));
    expect(areaNow(nearArea('大阪府'), '')).toBe(nearArea('大阪府'));
    expect(['', '全国', '大阪府', nearArea('大阪府')].map(areaPref)).toEqual(['', '', '大阪府', '大阪府']);
    expect(areaName('大阪府')).toBe('大阪府だけ');
    expect(areaNow('東京都', '大阪府')).toBe('東京都');
    expect(areaName(nearArea('大阪府'))).toBe('全国と大阪府');
    expect(areaName('')).toBe('');
  });
});

describe('規模で絞る：従業員（職員）の数', () => {
  it('その数も入る。制約なし・書いていない・読めない規模は、残す', () => {
    const fits = (n: number, xs: (string | null)[]) => xs.filter(x => fitsStaff(x, n));
    const all = ['従業員数の制約なし', '300名以下', '20名以下', '901名以上', '5人以上100人以下', '1,000名以下', '小規模なところ', '', null];
    expect(fits(4, all)).toEqual(['従業員数の制約なし', '300名以下', '20名以下', '1,000名以下', '小規模なところ', '', null]);
    expect(fits(20, ['20名以下', '19名以下'])).toEqual(['20名以下']);
    expect(fits(901, all)).toEqual(['従業員数の制約なし', '901名以上', '1,000名以下', '小規模なところ', '', null]);
    expect(fits(0, ['20名以下', '901名以上'])).toEqual(['20名以下']);
  });

  it('一覧は、数を渡したときだけ絞る', () => {
    const items = [grant({ id: 'any', employees: '従業員数の制約なし' }), grant({ id: 'big', employees: '901名以上' })];
    const ids = (staff?: number | null) => filterJGrants(items, { query: '', area: '', ...(staff === undefined ? {} : { staff }) }, TODAY).map(g => g.id);
    expect([ids(), ids(null), ids(4), ids(901)]).toEqual([['any', 'big'], ['any', 'big'], ['any'], ['any', 'big']]);
  });
});
