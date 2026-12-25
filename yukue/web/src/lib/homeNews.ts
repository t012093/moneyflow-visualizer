/**
 * ホームの「新しい動き」に並べるもの。動きのまとめ（briefing.json）の3件まで、人が書いた最近の動き、要約のある大事な動き、の順に
 * 10件までえらび、新しい順に並べる。締切のある動きは「締切と予定」に出すので、人が書いたものからは外す
 */
import type { Briefing, UpdateItem } from '../types.ts';
import { daysBetween } from './dates.ts';
import { isTimeUp } from './find.ts';
import { resolveBriefing, safeLinks, aiTitle } from './updates.ts';

/** 人が書いた動きを「新しい」と言う日数 */
export const NEWS_DAYS = 60;
export const NEWS_MAX = 10;

export interface NewsRow {
  update: UpdateItem;
  /** 題（まとめの行は、まとめの文） */
  text: string;
  ai: boolean;
}

export interface HomeNews {
  rows: NewsRow[];
  /** この並びがもとにした一次情報（公式のページ）の数 */
  sources: number;
}

const byHand = (u: Pick<UpdateItem, 'sourceId' | 'enriched'>): boolean => u.sourceId === 'curated' || u.enriched === 'curated';
const age = (u: UpdateItem, today: string): number => daysBetween(u.date, today) ?? Infinity;

export function homeNews(briefing: Briefing | null, updates: readonly UpdateItem[], today: string, max = NEWS_MAX): HomeNews {
  const out: NewsRow[] = [];
  const ids = new Set<string>();
  const pages = new Set<string>();
  /** 同じ動き（id か、公式のページが同じ）は1度だけ */
  const add = (r: NewsRow): void => {
    const page = safeLinks(r.update.links)[0]?.url;
    if (out.length >= max || ids.has(r.update.id) || (page && pages.has(page))) return;
    ids.add(r.update.id);
    if (page) pages.add(page);
    out.push(r);
  };
  const listed = new Set(updates.map(u => u.id));
  // まとめに、いまの一覧にある動きが1つも無ければ、代わりの3件（resolveBriefing）は使わず、次の組から始める
  if (briefing?.items.some(i => listed.has(i.id))) for (const b of resolveBriefing(briefing, updates).slice(0, 3)) add(b);
  const row = (u: UpdateItem): NewsRow => ({ update: u, text: u.title, ai: aiTitle(u) });
  const newer = (a: UpdateItem, b: UpdateItem): number => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const visible = updates.filter(u => !u.noise);
  for (const u of visible.filter(u => byHand(u) && !u.deadline && age(u, today) <= NEWS_DAYS).sort(newer)) add(row(u));
  for (const u of visible.filter(u => u.summary && !(u.deadline && (u.deadline < today || isTimeUp(u, today)))).sort((a, b) => b.importance - a.importance || newer(a, b))) add(row(u));
  const rows = out.map((r, i) => ({ r, i })).sort((a, b) => newer(a.r.update, b.r.update) || a.i - b.i).map(x => x.r);
  return { rows, sources: new Set(rows.flatMap(r => safeLinks(r.update.links).map(l => l.url))).size };
}
