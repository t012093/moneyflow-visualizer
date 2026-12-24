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
  it('分かるものだけを書く。日付は、列に2日より多く入るときだけ', () => {
    const g = jgrant({ id: 'a', area: '全国', maxAmount: 1_000_000, end: '2027-01-07' });
    expect(grantMeta(g, '2026-12-24', false)).toEqual(['全国', '上限100万円']);
    expect(grantMeta(g, '2026-12-24', true)[0]).toBe('2027年1月7日（木）');
    expect(grantMeta({ area: '', maxAmount: null, end: null }, '2026-12-24', true)).toEqual([]);
  });
});
