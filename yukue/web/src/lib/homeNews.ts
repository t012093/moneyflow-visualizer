/**
 * ホームの「新しい動き」に並べるもの。動きのまとめ（briefing.json）の3件まで、人が書いた最近の大事な動き、要約のある動き、の順に
 * 10件までえらび、新しい順に並べる（2つめと3つめの組の中は、大事な順。同じなら新しい順）。締切のある動きは「締切と予定」に出すので、
 * 人が書いたものからは外す
 */
import type { Briefing, UpdateItem } from '../types.ts';
import { daysBetween } from './dates.ts';
import { resolveBriefing, safeLinks, aiTitle } from './updates.ts';

/** 人が書いた動きを「新しい」と言う日数 */
export const NEWS_DAYS = 60;
export const NEWS_MAX = 10;
/** 人が書いた動きのうち、ほかの動きより先にえらぶ大事さ（importance）。公務員の給与の改定のように、1行だけで知らせる法律（50）は、ほかの動きといっしょに、大事な順 */
export const HAND_FIRST = 55;

export interface NewsRow {
  update: UpdateItem;
  /** 題（まとめの行は、まとめの文） */
  text: string;
  ai: boolean;
}

export interface HomeNews {
  rows: NewsRow[];
  /** この並びがもとにした公式ページ（それぞれの動きに付いたリンク）の数 */
  sources: number;
}

const byHand = (u: Pick<UpdateItem, 'sourceId' | 'enriched'>): boolean => u.sourceId === 'curated' || u.enriched === 'curated';
const age = (u: UpdateItem, today: string): number => daysBetween(u.date, today) ?? Infinity;
const newer = (a: UpdateItem, b: UpdateItem): number => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
const weightier = (a: UpdateItem, b: UpdateItem): number => b.importance - a.importance || newer(a, b);

/**
 * その日（day）より後、きょうまでの、人が書いた大きな動き（重要度 60 から）を max 件まで：大事な順にえらび、新しい順に並べる。
 * 締切のあるもの（意見の募集）と、ふだん外す発表は入れない。「AIに聞く」の「最近の大きな動き」が使う
 */
export const bigMovesSince = (updates: readonly UpdateItem[], day: string, today: string, max: number): UpdateItem[] =>
  updates
    .filter(u => byHand(u) && !u.noise && !u.deadline && u.importance >= 60 && u.date > day && u.date <= today)
    .sort(weightier)
    .slice(0, max)
    .sort((a, b) => newer(a, b) || b.importance - a.importance);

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
  const visible = updates.filter(u => !u.noise);
  const hand = new Set(visible.filter(u => byHand(u) && !u.deadline && age(u, today) <= NEWS_DAYS));
  for (const u of [...hand].filter(u => u.importance >= HAND_FIRST).sort(weightier)) add(row(u));
  for (const u of visible.filter(u => hand.has(u) || (u.summary && !(u.deadline && u.deadline < today))).sort(weightier)) add(row(u));
  const rows = out.map((r, i) => ({ r, i })).sort((a, b) => newer(a.r.update, b.r.update) || a.i - b.i).map(x => x.r);
  return { rows, sources: new Set(rows.flatMap(r => safeLinks(r.update.links).map(l => l.url))).size };
}
