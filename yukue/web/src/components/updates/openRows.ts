/**
 * 「政策の動き」のページの、行と「ほかの◯本」が開いているか（覚えておくことと、指されたら開くことは components/kept.ts）。
 * 行は、指されたら開く：アドレス（#updates/動き）、ホームの「新しい動き」、「AIに聞く」の答え、帯の「くわしく見る」（state/store.ts の reveal）。
 * 「ほかの◯本」は、その中の行が指されたら開く。
 */
import { idOfKey } from '../../lib/changes.ts';
import { useApp } from '../../state/context.ts';
import { useOpened } from '../kept.ts';

/** 行の要素の id（App.tsx の revealTarget が、これで行をさがす）と、開いた中の id */
export const rowId = (key: string): string => `up-${key}`;
export const bodyId = (key: string): string => `upb-${key}`;

/** 1つの行。開け閉めしたら、いま読んでいる動きとしても覚える（「AIに聞く」の「この件」が、これを指す） */
export function useRowOpen(key: string, first = false): [boolean, () => void] {
  const { store } = useApp();
  const [open, toggle] = useOpened(`up:${key}`, r => r.kind === 'up' && r.id === key, first);
  return [open, () => store.readChange(idOfKey(key), toggle())];
}

/** 「ほかの◯本を見る」。keys は、たたんだ中の行の名前。first は、はじめから開けておくか */
export function useRestOpen(name: string, keys: readonly string[], first = false): [boolean, () => void] {
  const [open, toggle] = useOpened(`up-rest:${name}`, r => r.kind === 'up' && keys.includes(r.id), first);
  return [open, () => void toggle()];
}
