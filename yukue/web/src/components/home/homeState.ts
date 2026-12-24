/**
 * ホームで開いたもの・えらんだもの。画面を離れてもどったときに、同じ所を同じ形で見られるように、
 * ページを開いているあいだだけ覚える（保存もしないし、アドレスにも書かない）
 */
import { useSyncExternalStore } from 'react';
import type { Gate } from '../../lib/flow2/bills.ts';
import type { HomeGroupId } from '../../lib/homePrograms.ts';

export interface HomeState {
  /** えらんだ使いみち・法案（null は、はじめに選んであるもの） */
  use: string | null;
  bill: string | null;
  group: HomeGroupId | null;
  /** 補助金：名前を全部開いた列（FallGroup の key）と、細い画面で開いた、先の列 */
  columns: readonly string[];
  later: boolean;
  /** 細い画面で、残りの法案を開いた節目 */
  gates: ReadonlySet<Gate>;
  news: boolean;
}

let state: HomeState = { use: null, bill: null, group: null, columns: [], later: false, gates: new Set(), news: false };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const readHome = (): HomeState => state;

export function setHome(patch: Partial<HomeState>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export const useHome = (): HomeState => useSyncExternalStore(subscribe, readHome);
