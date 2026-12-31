/**
 * ホームの「使える制度をさがす」：人がえらんだ制度（curated.json の home）を、3つの組に4つずつ。
 * 受付が終わった・まだ始まっていない制度は外れ、同じ組の次の制度が上がる
 */
import type { Program } from '../types.ts';
import { isOpenNow } from './find.ts';

export const HOME_GROUPS = [
  { id: 'life', name: '子育て・くらし' },
  { id: 'work', name: '仕事・学び' },
  { id: 'biz', name: '事業者・団体' }
] as const;
export type HomeGroupId = (typeof HOME_GROUPS)[number]['id'];
export const HOME_EACH = 4;

export interface HomeGroup {
  id: HomeGroupId;
  name: string;
  programs: Program[];
}

/** いま使えるか：通年か、受付中（締切と、先に済ませる手順の期限が過ぎていない） */
const usable = (p: Program, today: string): boolean => p.status === 'always' || (p.status === 'open' && !(p.deadline && p.deadline < today) && isOpenNow(p, today));

export function homePrograms(programs: readonly Program[], today: string, each = HOME_EACH): HomeGroup[] {
  return HOME_GROUPS.map(g => ({
    ...g,
    programs: programs
      .filter(p => p.home?.g === g.id && usable(p, today))
      .sort((a, b) => (a.home?.o ?? 0) - (b.home?.o ?? 0))
      .slice(0, each)
  })).filter(g => g.programs.length > 0);
}

/** 金額のことばを、大きく書く数と、そのほかに分ける（「月1万〜3万円」→ 月・1・万〜・3・万円）。数が無ければ1つのまま */
export const amountPieces = (text: string): { t: string; big: boolean }[] =>
  text
    .split(/(\d[\d,.]*\d|\d)/)
    .filter(Boolean)
    .map(t => ({ t, big: /^\d/.test(t) }));

/** えらんだ制度の中で、いちばん新しく確かめた日 */
export const checkedUntil = (groups: readonly HomeGroup[]): string | null =>
  groups
    .flatMap(g => g.programs.map(p => p.checkedAt ?? ''))
    .reduce((a, b) => (a > b ? a : b), '') || null;

export interface ProgramLine {
  /** 列の中で、左から何番めの縦の線か（0 がいちばん左。上の行ほど右） */
  j: number;
  /** 上の束の中で、上から何番めか（右の列の線ほど上） */
  y: number;
  /** 線の色（濃いほうから 0〜5） */
  k: number;
}
const SHADES = [0, 2, 3, 1, 1, 3, 2, 4, 2, 0, 3, 1];

/** 線1本が1つの制度。左から入った束が、列ごとに下へ曲がり、行の下の線になる（交わらない順） */
export function programLines(counts: readonly number[]): ProgramLine[][] {
  return counts.map((n, c) => {
    const above = counts.slice(c + 1).reduce((s, x) => s + x, 0);
    const before = counts.slice(0, c).reduce((s, x) => s + x, 0);
    return Array.from({ length: n }, (_, r) => ({ j: n - 1 - r, y: above + r, k: SHADES[(before + r) % SHADES.length] ?? 0 }));
  });
}
