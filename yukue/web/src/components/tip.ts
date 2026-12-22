/**
 * 図にポインターを合わせたときの小さな吹き出しを、出したり消したりする。
 * 吹き出しはページに1つだけ（components/Tip.tsx の TipLayer）。位置と中身を直接書きかえる。
 */
let tipEl: HTMLDivElement | null = null;

/** TipLayer が、自分の要素を知らせる（外すときは null） */
export function registerTip(el: HTMLDivElement | null): void {
  tipEl = el;
}

/**
 * 吹き出しを出す。ふつうは、指す点（ポインターの位置）の右下に置き、画面に入らなければ左・上へ返す。
 * 要素に添えるとき（ことばの説明をフォーカスや指で出すとき）は、clientX・clientY に要素の左下の角、anchorTop に要素の上端を渡す。
 * 下に入らずに上へ返すとき、吹き出しは要素の上端より上に置く（要素を隠さない）
 */
export function showTip(e: { clientX: number; clientY: number; anchorTop?: number }, strong: string, sub: string): void {
  const el = tipEl;
  if (!el) return;
  const [b, s] = [el.children[0], el.children[1]];
  if (b) b.textContent = strong;
  if (s) s.textContent = sub;
  el.hidden = false;
  const r = el.getBoundingClientRect();
  let x = e.clientX + 14;
  let y = e.clientY + 16;
  if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > window.innerHeight - 8) y = e.anchorTop == null ? e.clientY - r.height - 14 : e.anchorTop - r.height - 6;
  el.style.left = Math.max(8, x) + 'px';
  el.style.top = Math.max(8, y) + 'px';
}

export function hideTip(): void {
  if (tipEl) tipEl.hidden = true;
}
