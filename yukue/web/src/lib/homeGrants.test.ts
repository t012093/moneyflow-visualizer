import { describe, expect, it } from 'vitest';
import { jgrant } from '../test/fixtures.ts';
import { grantMeta, nearGrants } from './homeGrants.ts';

describe('nearGrants（列に出す順）', () => {
  const list = [jgrant({ id: 'tokyo', area: '東京都' }), jgrant({ id: 'osaka', area: '大阪府 / 京都府' }), jgrant({ id: 'all', area: '全国' })];
  const byId = new Map(list.map(g => [g.id, g]));

  it('全国のものと、マイページの都道府県のものを先に。そのほかは、もとの順のまま', () => {
    const at = (pref: string) => nearGrants(['tokyo', 'osaka', 'all', 'gone'], byId, pref).map(g => g.id);
    expect(at('')).toEqual(['all', 'tokyo', 'osaka']);
    expect(at('大阪府')).toEqual(['osaka', 'all', 'tokyo']);
  });
});

describe('grantMeta（名前の下の1行）', () => {
  it('分かるものだけを書く。日付は、列に2日より多く入るときだけ。締切の時刻があれば、いつも', () => {
    const g = jgrant({ id: 'a', area: '全国', maxAmount: 1_000_000, end: '2027-01-07' });
    expect(grantMeta(g, '2026-12-24', false)).toEqual(['全国', '上限100万円']);
    expect(grantMeta(g, '2026-12-24', true)[0]).toBe('2027年1月7日（木）');
    const timed = { ...g, endTime: '17:00' };
    expect(grantMeta(timed, '2026-12-24', false)).toEqual(['17時まで', '全国', '上限100万円']);
    expect(grantMeta(timed, '2026-12-24', true)[0]).toBe('2027年1月7日（木）17時');
    expect(grantMeta({ area: '', maxAmount: null, end: null }, '2026-12-24', true)).toEqual([]);
    // 地域が多いときは、マイページの都道府県の名前を前に
    const many = { ...g, area: '北海道、宮城県、京都府、大阪府' };
    expect(grantMeta(many, '2026-12-24', false)[0]).toBe('北海道、宮城県、ほか2地域');
    expect(grantMeta(many, '2026-12-24', false, '京都府')[0]).toBe('京都府、北海道、ほか2地域');
  });
});
