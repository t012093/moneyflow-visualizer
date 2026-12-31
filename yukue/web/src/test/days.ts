/** テストで使う日付の足し引き（画面は使わない） */
import { isUsableTime, parseYmd } from '../lib/dates.ts';

const HOUR_MS = 60 * 60 * 1000;

/** 'YYYY-MM-DD' の n 日あと（n が負なら前）。読めない日付と、扱える範囲の外に出るときは、そのまま返す */
export function addDays(ymd: string, n: number): string {
  const p = parseYmd(ymd);
  if (!p) return ymd;
  const t = Date.UTC(p.y, p.m - 1, p.d + n);
  return isUsableTime(t - 9 * HOUR_MS) ? new Date(t).toISOString().slice(0, 10) : ymd;
}
