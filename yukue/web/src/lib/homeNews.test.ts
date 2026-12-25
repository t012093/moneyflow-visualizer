import { describe, expect, it } from 'vitest';
import { update } from '../test/fixtures.ts';
import type { Briefing } from '../types.ts';
import { homeNews, NEWS_DAYS } from './homeNews.ts';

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

  it('締切のある人の書いた動き・ふだん外す発表・要約の無い動き・締切の過ぎた動きは入れない', () => {
    const ups = [hand('due', '2026-12-14', { deadline: '2026-12-25', summary: '' }), auto('noise', '2026-12-14', { noise: true }), auto('bare', '2026-12-14', { summary: '' }), auto('over', '2026-12-14', { deadline: '2026-12-20' })];
    expect(ids(homeNews(null, ups, TODAY))).toEqual([]);
    // きょうが締切のものは入れる。締切の時刻を過ぎたら（印は lib/timeUp.ts）、その日のうちから入れない
    const today = auto('today', '2026-12-14', { deadline: TODAY, deadlineTime: '09:00' });
    expect(ids(homeNews(null, [today], TODAY))).toEqual(['today']);
    expect(ids(homeNews(null, [{ ...today, timeUp: true }], TODAY))).toEqual([]);
  });

  it('同じ動き・同じ公式のページは、1度だけ', () => {
    const page = [{ name: '公式', url: 'https://example.go.jp/same' }];
    const r = homeNews(brief('a'), [auto('a', '2026-12-10', { links: page }), hand('b', '2026-12-11', { links: page })], TODAY);
    expect(ids(r)).toEqual(['a']);
    expect(r.sources).toBe(1);
  });

  it('まとめが無い・まとめの動きが一覧から無くなったときは、次の組から。何も無ければ空', () => {
    const ups = [hand('h', '2026-12-14')];
    expect(ids(homeNews(null, ups, TODAY))).toEqual(['h']);
    expect(ids(homeNews(brief('gone'), ups, TODAY))).toEqual(['h']);
    expect(homeNews(null, [], TODAY)).toEqual({ rows: [], sources: 0 });
  });
});
