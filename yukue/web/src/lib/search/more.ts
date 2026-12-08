/**
 * さがす画面の「もっと見る」で広げた行数を、履歴の項目（history.state）に書いておく。
 * 結果から1件を開いて「戻る」で戻ってきたとき、広げた行数のまま描くので、離れたときのスクロール位置（lib/scrollMemory.ts）に届く。
 * 行数は、さがしたことば・種類の絞り込み・定例の発表を出すか（key）ごと。key がちがえば使わない（ことばを打ちかえたら、最初の行数から）。
 * 事業と支出先の一覧の pjList（lib/projects.ts）、スクロールの ykPos と同じく、state のほかの値は消さない。
 */
import { isSearchKind, type SearchKind } from './types.ts';

export type MoreRows = Partial<Record<SearchKind, number>>;

export interface MoreMark {
  key: string;
  rows: MoreRows;
}

const MORE_MARK = 'sxMore';

/** 行数を数える条件の名前：ことば（整えたもの）・種類の絞り込み・定例の発表を出すか */
export const moreKeyOf = (q: string, kind: SearchKind | null | undefined, noise: boolean): string => `${q}|${kind ?? ''}|${noise ? 1 : 0}`;

/** 履歴の項目の state に、広げた行数を書き足したもの（ほかの値はそのまま残す） */
export function withMoreMark(state: unknown, mark: MoreMark): Record<string, unknown> {
  const base = state && typeof state === 'object' && !Array.isArray(state) ? (state as Record<string, unknown>) : {};
  return { ...base, [MORE_MARK]: { key: mark.key, rows: { ...mark.rows } } };
}

/** 履歴の項目の state から、同じ条件で広げた行数を読む。書いていない、条件がちがう、形がちがうときは null。おかしな行数は捨てる */
export function moreMarkOf(state: unknown, key: string): MoreRows | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const m = (state as Record<string, unknown>)[MORE_MARK];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const { key: k, rows } = m as { key?: unknown; rows?: unknown };
  if (k !== key || !rows || typeof rows !== 'object' || Array.isArray(rows)) return null;
  const out: MoreRows = {};
  for (const [kind, n] of Object.entries(rows as Record<string, unknown>)) {
    if (isSearchKind(kind) && typeof n === 'number' && Number.isInteger(n) && n > 0) out[kind] = n;
  }
  return Object.keys(out).length ? out : null;
}
