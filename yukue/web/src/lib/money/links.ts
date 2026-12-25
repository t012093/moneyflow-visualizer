/** お金の流れの項目のページに出す、同じ分野の動き・制度・ウォッチ中の締切をえらぶ決まり */
import type { Program, ThemeId, UpdateItem } from '../../types.ts';
import { daysLeft, deadlineLabel } from '../dates.ts';
import { deadlineTime, isCutPast, isOver, programsFor, statusWord, type Dated } from '../find.ts';
import { pondDeadlines } from '../homeWatch.ts';
import { watchWith, type Removed } from '../removed.ts';
import { pickByTheme } from '../updates.ts';
import { deadlineTiles, isAhead, NEAR_DAYS, type DeadlineTile, type WatchIndex, type WatchState } from '../watch.ts';

/** 1つの列に出す数の上限 */
export const COLUMN_MAX = 6;
/** ウォッチ中の締切を、このページに並べる数の上限（のこりはウォッチの画面で） */
export const POND_MAX = 6;

/** 分野の動き：目立つものを max 件えらび（lib/updates.ts の pickByTheme）、新しい順に並べる */
export function movesOf(updates: readonly UpdateItem[], theme: ThemeId, max: number, today: string): UpdateItem[] {
  return [...pickByTheme(updates, theme, max, today)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** いま申請できる制度か（「使える制度」と言ってよいか） */
export const isOpen = (p: Dated, today: string): boolean => p.status !== 'soon' && !isOver(p, today) && !isCutPast(p, today);

/**
 * 分野の制度：「制度をさがす」と同じ順（締切の近い順）。いま申請できるものがあれば、それだけ（見出しは「使える制度」）。
 * 1つも無ければ、受付の前や、受付の終わったもの（見出しは「関連する制度」）
 */
export function programsOf(programs: readonly Program[], theme: ThemeId, today: string, max = COLUMN_MAX): Program[] {
  const all = programsFor(programs.filter(p => p.theme === theme), 'all', today), open = all.filter(p => isOpen(p, today));
  return (open.length ? open : all).slice(0, max);
}

export interface ProgramState {
  text: string;
  soon: boolean;
}

/** 制度の行の、受付のことば：締切が先にあれば締切とあと何日、ほかは状態のことば。いつでも申請できるもの（通年）は何も言わない */
export function programState(p: Dated & Partial<Pick<Program, 'statusText'>>, today: string): ProgramState | null {
  const word = statusWord(p, today);
  if (isOver(p, today) || isCutPast(p, today)) return { text: word, soon: false };
  const left = daysLeft(p.deadline, today), line = deadlineLabel(p.deadline, today, deadlineTime(p));
  if (left !== null && line) return { text: line, soon: left <= NEAR_DAYS };
  return word === '通年' ? null : { text: word, soon: false };
}

/** ウォッチ中の締切のうち、この分野の、まだ過ぎていないもの（ウォッチの画面と同じ順：近い順。先に済ませる手順の期限を過ぎたものは、そのあと） */
export const watchedIn = (w: WatchState, index: WatchIndex, theme: ThemeId, today: string): DeadlineTile[] =>
  deadlineTiles(w, index, today).filter(d => isAhead(d) && d.c?.theme === theme);

/** 池の行：この分野の締切を POND_MAX まで。いま外した行も、もとあった所に（ホームの池と同じ並べ方：lib/homeWatch.ts） */
export function watchedRows(w: WatchState, gone: readonly Removed[], index: WatchIndex, theme: ThemeId, today: string): DeadlineTile[] {
  const keys = new Set(gone.flatMap(r => (r.kind === 'deadline' ? [r.item.key] : [])));
  return pondDeadlines(watchedIn(w, index, theme, today).slice(0, POND_MAX), deadlineTiles(watchWith(w, gone), index, today), keys);
}
