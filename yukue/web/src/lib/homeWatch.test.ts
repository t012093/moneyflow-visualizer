import { describe, expect, it } from 'vitest';
import type { Matter, UpdateItem } from '../types.ts';
import type { DeadlineTile, UpcomingRow, WatchChange } from './watch.ts';
import { homeWatch, POND_CHANGES, POND_DEADLINES, POND_NEXT, pondDeadlines, pondMeta } from './homeWatch.ts';

const change = (i: number, over: Partial<WatchChange> = {}): WatchChange => ({ key: `ev:${i}`, kind: 'matter', date: '2026-12-15', text: `変化${i}`, of: '案件', target: `wm-${i}`, ...over });
const tile = (i: number, left: number): DeadlineTile => ({ key: `prog:${i}`, title: `締切${i}`, date: '2026-12-25', left, end: '2026-12-25', time: '', step: null, stepPast: null, c: null, ai: false });
const next = (i: number, over: Partial<UpcomingRow> = {}): UpcomingRow => ({ date: null, text: `次${i}`, of: '案件', kind: 'matter', target: `wm-${i}`, ...over });
const many = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

describe('homeWatch（ホームの池）', () => {
  it('何も無ければ、数は出さない', () => {
    expect(homeWatch({ changes: [], upcoming: [], deadlines: [] })).toEqual({ count: null, changes: [], deadlines: [], next: [], more: 0 });
  });

  it('変化があれば、その全部の数（上のメニューの数と同じ）。無ければ、過ぎていない締切の数', () => {
    expect(homeWatch({ changes: many(9, change), upcoming: [], deadlines: [tile(1, 1)] }).count).toEqual({ kind: 'changes', n: 9 });
    const w = homeWatch({ changes: [], upcoming: [], deadlines: [tile(1, 1), tile(2, 0), tile(3, -1)] });
    expect(w.count).toEqual({ kind: 'deadlines', n: 2 });
    expect(w.deadlines.map(d => d.key)).toEqual(['prog:1', 'prog:2']);
  });

  it('それぞれ決めた数まで出し、出さなかった数を数える。日の決まった節目は、締切の行と重なるので出さない', () => {
    const w = homeWatch({ changes: many(5, change), upcoming: [...many(4, i => next(i)), next(9, { date: '2026-12-25', kind: 'deadline' })], deadlines: many(7, i => tile(i, i)) });
    expect([w.changes.length, w.deadlines.length, w.next.length]).toEqual([POND_CHANGES, POND_DEADLINES, POND_NEXT]);
    expect(w.more).toBe(2 + 2 + 2);
  });

  it('「締切が近づいています」は、同じ締切の行が下に出ていれば重ねない（数には入れたまま）。行が無ければ残す', () => {
    const near = (i: number): WatchChange => change(i, { kind: 'deadline', key: `dl:${i}`, target: `wd-prog:${i}` });
    const w = homeWatch({ changes: [near(1), near(8), change(3)], upcoming: [], deadlines: [tile(1, 1)] });
    expect(w.changes.map(c => c.target)).toEqual(['wd-prog:8', 'wm-3']);
    expect([w.count?.n, w.more]).toEqual([3, 0]);
  });

  it('外した締切は、同じ日の締切が並んでいても、もとあった所に残る。出していない締切は増やさない', () => {
    const all = many(8, i => tile(i, 0));
    const keys = (gone: number[], shown: number[]): string[] => pondDeadlines(shown.map(i => tile(i, 0)), all, new Set(gone.map(i => `prog:${i}`))).map(d => d.key.slice(5));
    expect(keys([0], [1, 2, 3, 4, 5])).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(keys([2, 1], [0, 3, 4, 5, 6])).toEqual(['0', '1', '2', '3', '4', '5', '6']);
  });
});

describe('pondMeta（池の、押すと動く行の2行目と、読み上げに足す名前）', () => {
  const LAW = '租税及び社会保険料による負担の軽減のための飲食料品に係る消費税率の臨時的な引下げに関する法律';
  const SHORT = '飲食料品の消費税率を1%に下げる法律が成立';
  const law: Matter = { id: 'gian:1', title: LAW, type: 'tax', theme: 'whole', origin: 'bill', summary: '', steps: ['国会審議', '成立', '公布', '施行'], cur: 1, events: [], open: [], links: [], updateIds: ['curated:law'], updatedAt: '2026-12-14' };
  const hand = { id: 'curated:law', title: SHORT, date: '2026-12-14', enriched: 'curated' } as UpdateItem;
  const none = new Map<string, UpdateItem>();
  const by = new Map([[hand.id, hand]]);
  const row = (kind: WatchChange['kind'], of: string, note?: string) => ({ kind, of, ...(note ? { note } : {}) });

  it('案件の行は、種類を言わず、名前から。待ち受けと締切の行は、種類を言う', () => {
    expect(pondMeta(row('matter', LAW), law, none)).toEqual({ name: LAW, text: LAW });
    expect(pondMeta(row('cond', '待ち受け「GXの補助金」'), null, none)).toEqual({ name: '待ち受け「GXの補助金」', text: '待ち受け「GXの補助金」' });
    expect(pondMeta(row('deadline', 'GX地域共創補助金'), null, none)).toEqual({ name: 'GX地域共創補助金', text: '締切 ・ GX地域共創補助金' });
  });

  it('人が書いた短い題がある法律は、その題で言う（読み上げの名前も同じ）。案件が引けなければ、控えの名前のまま', () => {
    expect(pondMeta(row('matter', LAW), law, by)).toEqual({ name: SHORT, text: SHORT });
    expect(pondMeta(row('matter', LAW, '時期は未記録'), law, by)).toEqual({ name: SHORT, text: `時期は未記録 ・ ${SHORT}` });
    expect(pondMeta(row('matter', LAW), null, by).name).toBe(LAW);
  });

  it('時期のことばと名前は、短いほうを先に（「…」で切れるのは、長いほうの終わり）', () => {
    expect(pondMeta(row('matter', LAW, '日付は未記録'), law, none).text).toBe(`日付は未記録 ・ ${LAW}`);
    expect(pondMeta(row('matter', LAW, '税率の引き下げは、2027年4月1日からです'), law, none).text).toBe(`税率の引き下げは、2027年4月1日からです ・ ${LAW}`);
    // 短い名前の前に、長い時期のことばを置くと、狭い幅で名前がまるごと消える
    const YEARLY = '例年は12月下旬（令和8年度予算は令和7年12月26日）';
    expect(pondMeta(row('matter', '令和9年度予算', YEARLY), { ...law, title: '令和9年度予算', origin: 'curated' }, none).text).toBe(`令和9年度予算 ・ ${YEARLY}`);
  });
});
