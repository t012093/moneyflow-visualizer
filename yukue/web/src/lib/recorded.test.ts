import { describe, expect, it } from 'vitest';
import { laterRecords, matterRecordedAt, newestAt, updateRecordedAt } from '../../../shared/recorded.ts';
import { matter, update } from '../test/fixtures.ts';
import type { Change, UpdateItem } from '../types.ts';
import { jstDayOf } from './dates.ts';

/** 動きは 12月17日（日本時間）に集めた。議案の記録は、12月31日に読んだ */
const AT = { updatesAt: '2026-12-16T19:30:00.000Z', mattersAt: '2026-12-31T03:30:00.000Z' };
/** ふだん：どちらも同じ日 */
const SAME = { ...AT, mattersAt: AT.updatesAt };
const change = (checked: string): Change => ({ name: '港の決まり', to: '新しくする', checked });
const day = (iso: string): string | null => jstDayOf(iso);
const isBill = (u: UpdateItem): boolean => u.id.startsWith('gian:') || u.id === 'curated:port';

describe('1件ずつの、いつまでの記録か（shared/recorded.ts）', () => {
  it('いちばん新しい日時。読めないものは数えない', () => {
    expect(newestAt('2026-12-01T00:00:00Z', undefined, '2026-12-03T00:00:00Z', '2026-12-02T00:00:00Z')).toBe('2026-12-03T00:00:00Z');
    expect(newestAt('', 'いつか', '2026-12-03T00:00:00Z')).toBe('2026-12-03T00:00:00Z');
    expect([newestAt(), newestAt('', undefined)]).toEqual(['', '']);
  });

  it('集めただけの動きは、集めた日。国会の議案は、議案の記録を読んだ日。人が書いた動きは、その動きの日と、確かめた日も', () => {
    const got = (u: UpdateItem, bill = false, at = AT): string | null => day(updateRecordedAt(u, bill, at));
    expect(got(update({ id: 'mof:1', sourceId: 'mof' }))).toBe('2026-12-17');
    expect(got(update({ id: 'gian:1', sourceId: 'shugiin' }), true)).toBe('2026-12-31');
    // 人が書いた動き：日付だけ新しい・変わることを確かめた日が新しい・どちらも、集めた日より前
    expect(got(update({ id: 'curated:a', sourceId: 'curated', date: '2026-12-25' }))).toBe('2026-12-25');
    expect(got(update({ id: 'curated:a', sourceId: 'curated', date: '2026-12-25', changes: [change('2026-12-28'), change('2026-12-31')] }))).toBe('2026-12-31');
    expect(got(update({ id: 'curated:a', sourceId: 'curated', date: '2026-11-18' }))).toBe('2026-12-17');
    // 集めた動きの日付（府省が先の日付を書いたもの）は、確かめた日ではない
    expect(got(update({ id: 'mof:1', sourceId: 'mof', date: '2027-01-05' }))).toBe('2026-12-17');
  });

  it('案件は、属する動きのうち、いちばん新しいもの。議案でなければ、議案の記録の日は見ない', () => {
    const [bill, budget] = [update({ id: 'curated:port', sourceId: 'curated', date: '2026-12-11' }), update({ id: 'curated:fy', sourceId: 'curated', date: '2026-12-25', changes: [change('2026-12-31')] })];
    const byId = new Map([bill, budget].map(u => [u.id, u]));
    const got = (over: Parameters<typeof matter>[0], at = AT): string | null => day(matterRecordedAt(matter(over), id => byId.get(id), at));
    expect(got({ id: 'gian:1', origin: 'bill', updateIds: ['curated:port'] })).toBe('2026-12-31');
    expect(got({ id: 'm:fy', origin: 'curated', updateIds: ['curated:fy', 'mof:0'] })).toBe('2026-12-31');
    expect(got({ id: 'm:old', origin: 'curated', updateIds: ['mof:0'] })).toBe('2026-12-17');
    expect(got({ id: 'm:old', origin: 'curated', updateIds: [], updatedAt: '2026-12-20' })).toBe('2026-12-20');
    expect(got({ id: 'gian:1', origin: 'bill', updateIds: ['curated:port'] }, SAME)).toBe('2026-12-17');
  });
});

describe('動きを集めた日よりあとの分として、何が、いつまで入っているか', () => {
  const news = update({ id: 'mof:1', sourceId: 'mof', type: 'budget' });
  const law = update({ id: 'gian:1', sourceId: 'shugiin', type: 'law' });
  const hand = (over: Partial<UpdateItem>): UpdateItem => update({ id: `curated:${over.type}`, sourceId: 'curated', date: '2026-12-25', ...over });

  it('すべて同じ日に集めていれば、無い（ふだん）', () => {
    expect(laterRecords([news, law, hand({ type: 'budget', date: '2026-12-10' })], isBill, SAME)).toBeNull();
    expect(laterRecords([], isBill, AT)).toBeNull();
    // 議案が1件も無ければ、議案の記録の日が新しくても、言うことが無い
    expect(laterRecords([news], isBill, AT)).toBeNull();
  });

  it('議案だけ・人が書いた動きだけ・両方で、ことばが変わる。日は、いちばん新しいもの', () => {
    const what = (items: UpdateItem[], at = AT): [string, string | null] | null => {
      const r = laterRecords(items, isBill, at);
      return r && [r.what, day(r.at)];
    };
    expect(what([news, law])).toEqual(['法律・法案の動き', '2026-12-31']);
    expect(what([news, hand({ type: 'budget' }), hand({ type: 'tax' })], SAME)).toEqual(['予算・税のおもな動き', '2026-12-25']);
    expect(what([news, law, hand({ type: 'tax' }), hand({ type: 'budget' })])).toEqual(['法律・法案と、予算・税のおもな動き', '2026-12-31']);
    // 種類の決まっていないものは「発表」。議案を人が書いた動き（curated:port）は、法律・法案のうち
    expect(what([hand({ type: 'news' }), hand({ type: 'grant' })], SAME)).toEqual(['補助金・発表のおもな動き', '2026-12-25']);
    expect(what([update({ id: 'curated:port', sourceId: 'curated', type: 'law', date: '2026-12-11' })])).toEqual(['法律・法案の動き', '2026-12-31']);
  });
});
