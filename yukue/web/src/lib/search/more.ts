/**
 * さがす画面の「もっと見る」で広げた行数を、履歴の項目（history.state）に書いておく。
 * 結果から1件を開いて「戻る」で戻ってきたとき、広げた行数のまま描くので、離れたときのスクロール位置（lib/scrollMemory.ts）に届く。
 * 行数は、さがしたことば・種類の絞り込み・定例の発表を出すか（key）ごと。key がちがえば使わない。
 * 一覧の決まりは、事業と支出先の一覧（lib/projects.ts の pjList）と同じ：
 *   ・条件が変わったら（打ちかえた・打ち戻した）、最初の行数から
 *   ・履歴の項目には、その項目のアドレスの条件で、いま広げている行数を書く（moreMarkStale のときだけ書き直す。打つたびには書かない）
 *   ・読むのは、その項目に来たとき（「戻る」「進む」・リンク・読み込み直し）だけ。その項目が位置も覚えているときだけ使う（arrivalMore）
 * スクロールの ykPos と同じく、state のほかの値は消さない（lib/entryState.ts）。
 */
import { entryValueOf, withEntryValue } from '../entryState.ts';
import { placeOf } from '../scrollMemory.ts';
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
  return withEntryValue(state, MORE_MARK, { key: mark.key, rows: { ...mark.rows } });
}

/** 書いてある行数（条件は問わない）。形がちがうものは null、おかしな行数は捨てる */
function rawMoreMark(state: unknown): MoreMark | null {
  const m = entryValueOf(state, MORE_MARK);
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const { key, rows } = m as { key?: unknown; rows?: unknown };
  if (typeof key !== 'string' || !rows || typeof rows !== 'object' || Array.isArray(rows)) return null;
  const out: MoreRows = {};
  for (const [kind, n] of Object.entries(rows as Record<string, unknown>)) {
    if (isSearchKind(kind) && typeof n === 'number' && Number.isInteger(n) && n > 0) out[kind] = n;
  }
  return { key, rows: out };
}

/** 履歴の項目の state から、同じ条件で広げた行数を読む。書いていない、条件がちがう、形がちがうときは null。おかしな行数は捨てる */
export function moreMarkOf(state: unknown, key: string): MoreRows | null {
  const m = rawMoreMark(state);
  return m && m.key === key && Object.keys(m.rows).length ? m.rows : null;
}

/**
 * 来たときに使う行数：同じ条件で広げた行数が書いてあり、その項目が位置も覚えている（lib/scrollMemory.ts の placeOf）ときだけ。
 * 位置を覚えていない項目で行数だけを戻すと、広げた行のいちばん上に出てしまうので、最初の行数から（事業と支出先の一覧と同じ）
 */
export function arrivalMore(state: unknown, key: string): MoreRows | null {
  return placeOf(state) ? moreMarkOf(state, key) : null;
}

const sameRows = (a: MoreRows, b: MoreRows): boolean => {
  const ka = Object.keys(a) as SearchKind[];
  return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k]);
};

/**
 * 項目のアドレスの条件（key）で、いま広げている行数（rows。広げていなければ空）を出しているとき、履歴の項目を書き直すか。
 * 書いてあるものと同じなら書かない。何も広げていないときは、ほかの条件で広げた行数が残っていれば消す（打ち戻したとき、古い行数で描かないように）
 */
export function moreMarkStale(state: unknown, key: string, rows: MoreRows): boolean {
  const m = rawMoreMark(state);
  const has = Object.keys(rows).length > 0;
  if (!m) return has;
  if (m.key !== key) return has || Object.keys(m.rows).length > 0;
  return !sameRows(m.rows, rows);
}
