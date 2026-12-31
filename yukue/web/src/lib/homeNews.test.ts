import { describe, expect, it } from 'vitest';
import { update } from '../test/fixtures.ts';
import type { Briefing } from '../types.ts';
import { bigMovesSince, HAND_FIRST, homeNews, NEWS_DAYS } from './homeNews.ts';

const TODAY = '2026-12-24';
const brief = (...ids: string[]): Briefing => ({ date: '2026-12-17', generatedAt: '', method: 'rules', items: ids.map(id => ({ id, text: `${id}のまとめ` })) });
const hand = (id: string, date: string, over = {}) => update({ id, date, sourceId: 'curated', enriched: 'curated', links: [{ name: '公式', url: `https://example.go.jp/${id}` }], ...over });
const auto = (id: string, date: string, over = {}) => update({ id, date, sourceId: 'mof', summary: '1文。', importance: 1, links: [{ name: '公式', url: `https://example.go.jp/${id}` }], ...over });
const ids = (r: ReturnType<typeof homeNews>): string[] => r.rows.map(x => x.update.id);

describe('homeNews（新しい動き）', () => {
  it('まとめの3件まで → 人が書いた60日以内の動き → 要約のある大事な動き、の順に入れ、新しい順に並べる。まとめの行は、まとめの文', () => {
    const ups = [
      auto('b1', '2026-12-10'), auto('b2', '2026-12-09'), auto('b3', '2026-12-08'), auto('b4', '2026-12-07', { importance: 0 }),
      hand('h1', '2026-12-14'), hand('old', '2026-10-24'),
      auto('big', '2026-12-01', { importance: 3 }), auto('small', '2026-12-16', { importance: 0 })
    ];
    const r = homeNews(brief('b1', 'b2', 'b3', 'b4'), ups, TODAY, 5);
    expect(ids(r)).toEqual(['h1', 'b1', 'b2', 'b3', 'big']);
    expect(r.rows[1]?.text).toBe('b1のまとめ');
    expect(r.sources).toBe(5);
    expect(NEWS_DAYS).toBe(60);
  });

  it('人が書いた動きは、大事な順にえらぶ（同じなら新しいもの）。1行だけで知らせる法律は、ほかの動きといっしょに、大事な順', () => {
    const ups = [
      hand('pay1', '2026-12-18', { importance: 50 }), hand('pay2', '2026-12-17', { importance: 50 }),
      hand('tax', '2026-11-20', { importance: 92 }), hand('law', '2026-12-16', { importance: HAND_FIRST }), hand('law2', '2026-12-17', { importance: HAND_FIRST }),
      auto('plan', '2026-12-01', { importance: 63 })
    ];
    expect(ids(homeNews(null, ups, TODAY, 1))).toEqual(['tax']);
    expect(ids(homeNews(null, ups, TODAY, 2))).toEqual(['law2', 'tax']);
    expect(ids(homeNews(null, ups, TODAY, 4))).toEqual(['law2', 'law', 'plan', 'tax']);
    expect(ids(homeNews(null, ups, TODAY, 5))).toEqual(['pay1', 'law2', 'law', 'plan', 'tax']);
  });

  it('締切のある人の書いた動き・ふだん外す発表・要約の無い動き・締切の過ぎた動きは入れない', () => {
    const ups = [hand('due', '2026-12-14', { deadline: '2026-12-25', summary: '' }), auto('noise', '2026-12-14', { noise: true }), auto('bare', '2026-12-14', { summary: '' }), auto('over', '2026-12-14', { deadline: '2026-12-20' })];
    expect(ids(homeNews(null, ups, TODAY))).toEqual([]);
  });

  it('同じ動き・同じ公式のページは、1度だけ', () => {
    const page = [{ name: '公式', url: 'https://example.go.jp/same' }];
    const r = homeNews(brief('a'), [auto('a', '2026-12-10', { links: page }), hand('b', '2026-12-11', { links: page })], TODAY);
    expect(ids(r)).toEqual(['a']);
    expect(r.sources).toBe(1);
  });

  it('bigMovesSince：その日より後、きょうまでの、人が書いた大事な動き（60から）を、大事な順にえらび、新しい順に並べる。締切のあるもの・ふだん外す発表は入れない', () => {
    const ups = [
      hand('same', '2026-12-17', { importance: 95 }), hand('a', '2026-12-18', { importance: 72 }), hand('b', '2026-12-25', { importance: 60 }), hand('c', '2026-12-23', { importance: 80 }), hand('d', '2026-12-23', { importance: 90 }),
      hand('low', '2026-12-25', { importance: 59 }), hand('due', '2026-12-25', { importance: 90, deadline: '2027-01-10' }), hand('noise', '2026-12-25', { importance: 90, noise: true }), auto('auto', '2026-12-25', { importance: 90 })
    ];
    expect(bigMovesSince(ups, '2026-12-17', '2026-12-31', 9).map(u => u.id)).toEqual(['b', 'd', 'c', 'a']);
    expect(bigMovesSince(ups, '2026-12-17', '2026-12-31', 3).map(u => u.id)).toEqual(['d', 'c', 'a']);
    expect(bigMovesSince(ups, '2026-12-17', '2026-12-24', 9).map(u => u.id)).toEqual(['d', 'c', 'a']);
    expect(bigMovesSince(ups, '2026-12-25', '2026-12-31', 3)).toEqual([]);
  });

  it('まとめが無い・まとめの動きが一覧から無くなったときは、次の組から。何も無ければ空', () => {
    const ups = [hand('h', '2026-12-14')];
    expect(ids(homeNews(null, ups, TODAY))).toEqual(['h']);
    expect(ids(homeNews(brief('gone'), ups, TODAY))).toEqual(['h']);
    expect(homeNews(null, [], TODAY)).toEqual({ rows: [], sources: 0 });
  });
});
