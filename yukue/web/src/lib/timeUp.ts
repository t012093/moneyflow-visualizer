/**
 * 締切の時刻を過ぎたもの。画面の「きょう」は日付だけなので、そのままでは「12月25日 15時まで」の制度が、15時を過ぎても、
 * その日の終わりまで「きょう」が締切に見える。締切の時刻を過ぎたものに印（timeUp）を付け、その日のうちから、締切の次の日と同じに扱う
 * （読むのは lib/find.ts の isTimeUp と、それを使う dueOf・lib/jgrants.ts の isPastEnd・lib/updates.ts の callState）。
 * 印は model を作るときに付け（data/model.ts）、開いたままのタブでは、その時刻に model を作り直す（App.tsx。知らせるのは state/day.ts）。
 * 時刻が分かるのは、人が確かめた制度（受付の文）と、Jグランツの補助金・Jグランツから集めた動き（記録の endTime・deadlineTime）。
 * 時刻の無い締切は、その日の終わりまで
 */
import { closeMoment, saidTime } from '../../../shared/clock.ts';
import type { JGrant, JGrantsFile, Program, Timed, UpdateItem, UpdatesFile } from '../types.ts';

/** 制度の締切の時刻（1970年からのミリ秒。日本時間で読む）。時刻の書かれていない締切・読めない日付・受付が終わった制度は null */
export const deadlineMoment = (p: Pick<Program, 'status' | 'deadline' | 'statusText'>): number | null => (p.status === 'closed' ? null : closeMoment(p.deadline, saidTime(p.statusText)));

const grantMoment = (g: Pick<JGrant, 'end' | 'endTime'>): number | null => closeMoment(g.end, g.endTime);
const updateMoment = (u: Pick<UpdateItem, 'deadline' | 'deadlineTime'>): number | null => closeMoment(u.deadline, u.deadlineTime);

/** now（ミリ秒）に締切の時刻（at）を過ぎているものに、印を付ける。1つも無ければ、渡した一覧のまま（印の付かないものも、同じもののまま） */
function stamp<T extends Timed>(list: readonly T[], at: (x: T) => number | null, now: number): readonly T[] {
  const up = (x: T): boolean => (at(x) ?? Infinity) <= now;
  return list.some(up) ? list.map(x => (up(x) ? { ...x, timeUp: true as const } : x)) : list;
}

/** now（ミリ秒）に締切の時刻を過ぎている制度に、印を付ける */
export const stampTimeUp = (programs: readonly Program[], now: number): readonly Program[] => stamp(programs, deadlineMoment, now);

/** 2つの一覧（同じものの、同じ順）で、印の付いているものが同じか */
export const sameTimeUp = (a: readonly Timed[], b: readonly Timed[]): boolean => a.length === b.length && a.every((p, i) => p.timeUp === b[i]?.timeUp);

/** 締切の時刻のあるデータ：人が確かめた制度・政策の動き・Jグランツの補助金（data/load.ts の AppData） */
export interface TimedData {
  programs: Program[];
  updates: UpdatesFile;
  jgrants: JGrantsFile;
}

/**
 * データの、now（ミリ秒）に締切の時刻を過ぎているものに、印を付ける（もとのデータには書き足さない）。
 * before は、前に印を付けたとき（raw は、そのもとのデータ）。もとの一覧も、印の付いたものも同じなら、前の一覧をそのまま使う
 * （画面が、同じ中身で描き直さないように）
 */
export function stampData<D extends TimedData>(data: D, now: number, before?: { raw: TimedData; data: TimedData }): D {
  const keep = <T extends Timed>(next: readonly T[], same: boolean, prev: readonly T[] | undefined): T[] => (same && prev && sameTimeUp(prev, next) ? prev : next) as T[];
  const programs = keep(stampTimeUp(data.programs, now), before?.raw.programs === data.programs, before?.data.programs);
  const updates = keep(stamp(data.updates.items, updateMoment, now), before?.raw.updates === data.updates, before?.data.updates.items);
  const grants = keep(stamp(data.jgrants.items, grantMoment, now), before?.raw.jgrants === data.jgrants, before?.data.jgrants.items);
  const file = <F extends { items: T[] }, T>(raw: F, items: T[], prev: F | undefined): F => (items === raw.items ? raw : items === prev?.items ? prev : { ...raw, items });
  return { ...data, programs, updates: file(data.updates, updates, before?.data.updates), jgrants: file(data.jgrants, grants, before?.data.jgrants) };
}

/** 2つのデータ（同じもとから作ったもの）で、印の付いているものが同じか */
export const sameStamps = (a: TimedData, b: TimedData): boolean =>
  sameTimeUp(a.programs, b.programs) && sameTimeUp(a.updates.items, b.updates.items) && sameTimeUp(a.jgrants.items, b.jgrants.items);

/** now より後の、いちばん近い締切の時刻（制度・政策の動き・Jグランツの補助金の、どれでも）。無ければ null */
export function nextMoment(data: TimedData, now: number): number | null {
  const all = [...data.programs.map(deadlineMoment), ...data.updates.items.map(updateMoment), ...data.jgrants.items.map(grantMoment)];
  const next = all.reduce<number>((min, t) => (t !== null && t > now && t < min ? t : min), Infinity);
  return Number.isFinite(next) ? next : null;
}
