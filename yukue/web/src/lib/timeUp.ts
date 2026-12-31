/**
 * 締切の時刻を過ぎた制度。画面の「きょう」は日付だけなので、そのままでは「12月25日 15時まで」の制度が、15時を過ぎても、
 * その日の終わりまで「きょう」が締切に見える。締切の時刻を過ぎたものに印（timeUp）を付け、その日のうちから、締切の次の日と同じに扱う
 * （読むのは lib/find.ts の isTimeUp と dueOf）。
 * 印は model を作るときに付け（data/model.ts）、開いたままのタブでは、その時刻に model を作り直す（App.tsx。知らせるのは state/day.ts）。
 * 時刻が書かれているのは、人が確かめた制度だけ（Jグランツの補助金と政策の動きの締切は、データに日付しか無いので、その日の終わりまで）
 */
import type { Program } from '../types.ts';
import { parseYmd } from './dates.ts';
import { deadlineTime } from './find.ts';

/** 締切の時刻（1970年からのミリ秒。日本時間で読む）。時刻の書かれていない締切・読めない日付・受付が終わった制度は null */
export function deadlineMoment(p: Pick<Program, 'status' | 'deadline' | 'statusText'>): number | null {
  if (p.status === 'closed' || !p.deadline || !parseYmd(p.deadline)) return null;
  const m = /^(\d+)時(?:(\d+)分)?$/.exec(deadlineTime(p));
  return m ? Date.parse(`${p.deadline}T00:00:00+09:00`) + (Number(m[1]) * 60 + Number(m[2] ?? 0)) * 60_000 : null;
}

/** now（ミリ秒）に締切の時刻を過ぎている制度に、印を付ける。1つも無ければ、渡した一覧のまま（印の付かない制度も、同じもののまま） */
export function stampTimeUp(programs: readonly Program[], now: number): readonly Program[] {
  const up = (p: Program): boolean => (deadlineMoment(p) ?? Infinity) <= now;
  return programs.some(up) ? programs.map(p => (up(p) ? { ...p, timeUp: true as const } : p)) : programs;
}

/** 2つの一覧（同じ制度の、同じ順）で、印の付いている制度が同じか */
export const sameTimeUp = (a: readonly Program[], b: readonly Program[]): boolean => a.length === b.length && a.every((p, i) => p.timeUp === b[i]?.timeUp);

/** now より後の、いちばん近い締切の時刻。無ければ null */
export function nextDeadlineMoment(programs: readonly Program[], now: number): number | null {
  const next = Math.min(...programs.map(p => deadlineMoment(p) ?? Infinity).filter(t => t > now));
  return Number.isFinite(next) ? next : null;
}
