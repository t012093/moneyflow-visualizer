/**
 * 「このサイトについて」の1つの節を見せる。#about/<節の id> で来たとき（App.tsx）と、
 * いまの # と同じ節を帯のメニューでもう一度押したとき（AboutView.tsx。# が変わらないので、ブラウザーは何もしない）に使う。
 *   ・節の中の、たたんだ本文（details[data-deep]）を開く。リンクで来た人が読みに来た文を、たたんだままにしない
 *   ・節の頭まで動かし、見出しにフォーカスを移す（読み上げでも、どこへ来たか分かるように）
 */
import { focusQuietly } from './viewFocus.ts';

export function showAboutSection(id: string, smooth: boolean): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  for (const d of el.querySelectorAll<HTMLDetailsElement>('details[data-deep]')) d.open = true;
  el.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
  focusQuietly(el.querySelector<HTMLElement>('h2') ?? el);
  return true;
}
