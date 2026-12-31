import { describe, expect, it } from 'vitest';
import { jgrant, program } from '../test/fixtures.ts';
import { grantMeta, grantRound, nearGrants } from './homeGrants.ts';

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

describe('grantRound（同じ公募の、人が確かめた制度が言うこと）', () => {
  const p = program({ id: 'p', status: 'open', deadline: '2026-12-15', statusText: '受付中 ・ 2026年12月15日 17時まで', cutoffs: [{ date: '2026-12-04', what: '様式4の発行依頼' }] });

  it('手順の期限と、締切の時刻。時刻を過ぎたら、過ぎたことだけ。ちがう回・制度が無いときは、何も言わない', () => {
    expect(grantRound(p, '2026-12-15', '2026-12-03')).toEqual(['様式4の発行依頼は12月4日（金）まで（あと1日）', '締切は、12月15日（火）17時まで']);
    expect(grantRound(p, '2026-12-15', '2026-12-15')).toEqual(['依頼済みの人だけ', '締切は、きょう17時まで']);
    expect(grantRound({ ...p, timeUp: true }, '2026-12-15', '2026-12-15')).toEqual(['締切の17時を過ぎました']);
    expect(grantRound({ ...p, statusText: '受付中', cutoffs: undefined }, '2026-12-15', '2026-12-15')).toEqual([]);
    for (const [q, end] of [[p, '2027-01-15'], [p, null], [null, '2026-12-15']] as const) expect(grantRound(q, end, '2026-12-15')).toEqual([]);
  });
});
