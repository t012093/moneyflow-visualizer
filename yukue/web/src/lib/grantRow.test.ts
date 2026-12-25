import { describe, expect, it } from 'vitest';
import type { JGrant } from '../types.ts';
import { grantAmt, grantSub, grantWhen } from './grantRow.ts';
import { areaName, areaNow, filterJGrants, nearArea } from './jgrants.ts';

const TODAY = '2026-12-24';
const grant = (over: Partial<JGrant>): JGrant => ({ id: 'g', title: '補助金', maxAmount: null, start: '2026-12-01', end: null, area: '全国', employees: '', url: 'https://www.jgrants-portal.go.jp/subsidy/g', ...over });

describe('補助金の行：いつまで', () => {
  it('締切の数（きょう・あしたは、ことば）', () => {
    expect(grantWhen(grant({ end: '2026-12-24' }), TODAY)).toMatchObject({ word: 'きょう', soon: true, over: false });
    expect(grantWhen(grant({ end: '2026-12-25' }), TODAY)).toMatchObject({ word: 'あした', date: '12月25日（金）', rest: 'まで' });
    expect(grantWhen(grant({ end: '2027-01-20' }), TODAY)).toMatchObject({ n: 27, soon: false });
    expect(grantWhen(grant({ end: '2029-12-24' }), TODAY)).toMatchObject({ day: '2029年12月24日（月）', line: 1 });
  });

  it('締切の時刻が記録にあれば、日付のすぐあとに。同じ公募の制度に書いてあれば、そちら', () => {
    const g = grant({ end: '2026-12-28', endTime: '16:30' });
    expect(grantWhen(g, TODAY)).toMatchObject({ n: 4, date: '12月28日（月）', rest: '16時30分まで' });
    expect(grantWhen(g, TODAY, { status: 'open', deadline: '2026-12-28', statusText: '受付中 ・ 2026年12月28日 17時まで' })).toMatchObject({ rest: '17時まで' });
    expect(grantWhen(g, TODAY, { status: 'open', deadline: '2026-12-28', statusText: '受付中' })).toMatchObject({ rest: '16時30分まで' });
    expect(grantSub(grant({ start: '2027-01-08', end: '2027-02-01', endTime: '12:00' }), TODAY)).toEqual(['対象の地域：全国', '締切：2027年2月1日（月）正午']);
    // 遠い仮の締切には、時刻も言わない
    expect(grantWhen(grant({ end: '2124-03-31', endTime: '17:00' }), TODAY).rest).toBe('Jグランツの記載は2124年3月31日（金）');
  });

  it('並びは締切の近い順。同じ日なら、時刻の早いものから、時刻の無いもの（その日の終わりまで）はあと', () => {
    const list = [grant({ id: 'none' }), grant({ id: 'day', end: '2026-12-28' }), grant({ id: 'five', end: '2026-12-28', endTime: '17:00' }), grant({ id: 'noon', end: '2026-12-28', endTime: '12:00' }), grant({ id: 'soon', end: '2026-12-27' })];
    expect(filterJGrants(list, { query: '', area: '' }, TODAY).map(g => g.id)).toEqual(['soon', 'noon', 'five', 'day', 'none']);
  });

  it('遠い仮の締切（10年より先）は「締切の定めなし」。始まる前なら、締切の欄にそう書く', () => {
    expect(grantWhen(grant({ end: '2124-03-31' }), TODAY)).toEqual({ word: '締切の定めなし', rest: 'Jグランツの記載は2124年3月31日（金）', soon: false, over: false });
    expect(grantSub(grant({ start: '2027-01-08', end: '2124-03-31' }), TODAY)).toEqual(['対象の地域：全国', '締切：定めなし（Jグランツの記載は2124年3月31日（金））']);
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
    // 9つ以上が並ぶときは「ほかN地域」。一覧を地域でしぼっているときは、その名前を前に
    const many = '北海道、宮城県、茨城県、埼玉県、千葉県、東京都、神奈川県、愛知県、滋賀県、京都府';
    expect(grantSub(grant({ area: many }), TODAY)).toEqual(['対象の地域：北海道、宮城県、茨城県、埼玉県、千葉県、東京都、神奈川県、愛知県、ほか2地域']);
    expect(grantSub(grant({ area: many }), TODAY, '京都府')).toEqual(['対象の地域：京都府、北海道、宮城県、茨城県、埼玉県、千葉県、東京都、神奈川県、ほか2地域']);
    expect(grantSub(grant({ start: '2027-01-08', end: '2027-02-01' }), TODAY)).toEqual(['対象の地域：全国', '締切：2027年2月1日（月）']);
  });

  it('金額が載っていなければ null', () => {
    expect(grantAmt(grant({ maxAmount: 2_000_000 }))).toBe('上限200万円');
    // 切り上げない（2,798,000円を「280万円」と、公表より多く言わない）
    expect(grantAmt(grant({ maxAmount: 2_798_000 }))).toBe('上限279.8万円');
    expect(grantAmt(grant({ maxAmount: 443_200 }))).toBe('上限44万3,200円');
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
    expect(ids('')).toHaveLength(6);
  });

  it('設定の都道府県が変われば読みかえ、空になれば、すべての地域', () => {
    expect(areaNow(nearArea('大阪府'), '京都府')).toBe(nearArea('京都府'));
    expect(areaNow(nearArea('大阪府'), '')).toBe('');
    expect(areaNow('東京都', '大阪府')).toBe('東京都');
    expect(areaName(nearArea('大阪府'))).toBe('全国と大阪府');
    expect(areaName('')).toBe('');
  });
});
