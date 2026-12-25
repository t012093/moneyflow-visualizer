/** ホームの「受付中の補助金」の列に出す名前：締切の近い日ごとに、全国か、マイページの都道府県のものから先に */
import type { JGrant } from '../types.ts';
import { dayText } from './dates.ts';
import { fmtYen } from './format.ts';
import { isTimeUp } from './find.ts';
import { areaLabel, areaParts } from './jgrants.ts';
import { callCut, cutText, roundTime, type CallProgram } from './updates.ts';

/** 列の中で開くのは、ここまで。多いときは、制度をさがすの一覧へ */
export const OPEN_MAX = 15;

/** 列の補助金を、出す順に：全国のもの・pref のものを先に、そのほかは締切の順のまま */
export function nearGrants(ids: readonly string[], byId: ReadonlyMap<string, JGrant>, pref: string): JGrant[] {
  const list = ids.flatMap(id => byId.get(id) ?? []);
  const mine = (g: JGrant): boolean => {
    const a = areaParts(g.area);
    return a.includes('全国') || (!!pref && a.includes(pref));
  };
  return [...list.filter(mine), ...list.filter(g => !mine(g))];
}

/**
 * 同じ公募の、人が確かめた制度（同じ回だけ）が言うこと：締切より前の手順の期限と、締切の時刻（「締切は、きょう17時まで」）。その時刻を過ぎたら、締め切られたこと。
 * 列と数は日付で決めるので、締切の日の終わりまで列に残る（lib/jgrants.ts の isListedGrant）。無ければ空
 */
export function grantRound(prog: CallProgram | null, end: string | null, today: string): string[] {
  if (!prog || !end || prog.deadline !== end) return [];
  const time = roundTime(prog, end);
  const day = end === today ? 'きょう' : dayText(end, today);
  if (isTimeUp(prog, today)) return [`締切の${time}を過ぎました`];
  const cut = callCut(prog, end, today);
  const line = cut && cutText(cut, today);
  return [...(line ? [line] : []), ...(time ? [`締切は、${day}${time}まで`] : [])];
}

/** 名前の下の1行：（列に2日より多く入るときは）締切の日・地域・上限の金額。分からないものは書かない */
export const grantMeta = (g: Pick<JGrant, 'area' | 'maxAmount' | 'end'>, today: string, withDay: boolean): string[] => {
  const max = fmtYen(g.maxAmount);
  return [withDay && g.end ? dayText(g.end, today) : '', areaLabel(g.area), max ? `上限${max}` : ''].filter(Boolean);
};
