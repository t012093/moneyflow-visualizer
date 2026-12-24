/** ホームの「受付中の補助金」の列に出す名前：締切の近い日ごとに、全国か、マイページの都道府県のものから先に */
import type { JGrant } from '../types.ts';
import { dayText } from './dates.ts';
import { fmtYen } from './format.ts';
import { areaLabel, areaParts } from './jgrants.ts';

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

/** 名前の下の1行：（列に2日より多く入るときは）締切の日・地域・上限の金額。分からないものは書かない */
export const grantMeta = (g: Pick<JGrant, 'area' | 'maxAmount' | 'end'>, today: string, withDay: boolean): string[] => {
  const max = fmtYen(g.maxAmount);
  return [withDay && g.end ? dayText(g.end, today) : '', areaLabel(g.area), max ? `上限${max}` : ''].filter(Boolean);
};
