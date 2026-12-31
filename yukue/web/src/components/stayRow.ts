/** 制度の一覧で、読んでいる行の場所を、時刻が変わっても動かさない（決まりと、控えは state/stayRows.ts）：一覧の側と、行の側 */
import { useEffect, useRef, useState, useSyncExternalStore, type HTMLAttributes } from 'react';
import { isOver, type PlacedAt, type Stay } from '../lib/find.ts';
import { stayRows } from '../state/stayRows.ts';
import type { Program } from '../types.ts';
import { say } from './viewFocus.ts';

/** 一覧の側：並べる関数（groupPrograms・groupAll・myApps・startedPrograms）に渡す */
export const useStay = (): Stay => useSyncExternalStore(stayRows.subscribe, stayRows.get);

/** 読んでいるあいだに受付が終わったことの、読み上げ */
const OVER_SAY = 'この制度の受付は、終わりました。';

/** 行の側：open（くわしくが開いている）か、フォーカスが中にあるあいだ、場所を動かさない。返すものは、行（Kit.tsx の Row）に渡す */
export function useStayRow(p: Program, today: string, open = false): Required<Pick<HTMLAttributes<HTMLElement>, 'onFocus' | 'onBlur'>> {
  const [focused, setFocused] = useState(false);
  const row = useRef<Element | null>(null);
  // フォーカスのあった部品が、行の中から無くなった（blur は来ない）
  useEffect(() => {
    if (focused && !row.current?.contains(document.activeElement)) setFocused(false);
  });
  const on = open || focused;
  const now = useRef<PlacedAt>({ today, timeUp: false });
  now.current = { today, timeUp: p.timeUp === true };
  useEffect(() => {
    if (!on) return undefined;
    stayRows.stay(p.id, now.current);
    return () => stayRows.leave(p.id, now.current);
  }, [on, p.id]);
  const over = isOver(p, today);
  const was = useRef(over);
  useEffect(() => {
    if (over && !was.current && on) say(OVER_SAY);
    was.current = over;
    // 受付が終わったときだけ（開いた・とじたときには、言わない）
  }, [over]);
  return {
    onFocus: e => {
      row.current = e.currentTarget;
      setFocused(true);
    },
    // ほかの窓へ移っただけなら、フォーカスは、もどったときも、ここにある
    onBlur: e => {
      const to = e.relatedTarget ?? document.activeElement;
      if (!e.currentTarget.contains(to)) setFocused(false);
    }
  };
}
