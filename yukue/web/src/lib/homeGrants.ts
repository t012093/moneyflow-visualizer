/** ホームの「受付中の補助金」の列に出す名前：締切の近い日ごとに、全国か、マイページの都道府県のものから先に */
import type { JGrant } from '../types.ts';
import { dayText } from './dates.ts';
import { fmtYen } from './format.ts';
import { areaLabel, areaParts, grantClock } from './jgrants.ts';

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
 * 名前の下の1行：締切の時刻（「17時まで」。列にいくつかの日が入るときは、日も：「12月28日（月）17時」）・地域・上限の金額。
 * 分からないものは書かない（時刻の無い締切は、その日の終わりまで）。pref は、マイページの都道府県（地域が多いとき、その名前を前に出す）
 */
export const grantMeta = (g: Pick<JGrant, 'area' | 'maxAmount' | 'end' | 'endTime'>, today: string, withDay: boolean, pref = ''): string[] => {
  const max = fmtYen(g.maxAmount);
  const time = grantClock(g);
  const until = withDay && g.end ? `${dayText(g.end, today)}${time}` : time && `${time}まで`;
  return [until, areaLabel(g.area, 2, pref), max ? `上限${max}` : ''].filter(Boolean);
};
