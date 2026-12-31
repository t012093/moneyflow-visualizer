/**
 * 押した行を、押した所に残す。細い画面では、えらんだものの中身が行のすぐ下に開くので、
 * 前にえらんでいた行（上のほう）がたたまれた分だけ、押した行が画面の外へ動き、ボタンも作り直されてフォーカスを失う
 */
import { flushSync } from 'react-dom';
import { focusQuietly } from '../viewFocus.ts';

export function keepAt(id: string, change: () => void): void {
  const was = document.getElementById(id);
  const focused = !!was && was === document.activeElement;
  const top = was?.getBoundingClientRect().top;
  flushSync(change);
  const now = document.getElementById(id);
  if (!now || top === undefined) return;
  if (focused && now !== document.activeElement) focusQuietly(now);
  const moved = now.getBoundingClientRect().top - top;
  if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' });
}
