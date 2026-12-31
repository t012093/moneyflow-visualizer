/**
 * 横に流れる列（帯の中のメニュー、立場・地域の札）。列が入れ物より長いときだけ：
 *   ・まだ続きのある側を data-more（start・end・both）で言う。その側を、CSS がうすく消す（styles.css。スクロールの棒は出さないので）
 *   ・キーボードで移った項目が、列の外に隠れたままにならないように、見える所まで列を送る（ブラウザーは、端が少しでも見えていると動かさない）
 * 使い方：<ul ref={sideRow}>。返すのは、やめるための関数
 */

/** どちら側に続きがあるか。left は送った長さ、over は送れる長さ（列の中身 − 見えている幅） */
export function moreSide(left: number, over: number): 'start' | 'end' | 'both' | undefined {
  if (over <= 1) return undefined;
  const [start, end] = [left > 1, left < over - 1];
  return start && end ? 'both' : start ? 'start' : 'end';
}

export function sideRow(row: HTMLElement | null): (() => void) | undefined {
  if (!row) return undefined;
  const mark = (): void => {
    const side = moreSide(row.scrollLeft, row.scrollWidth - row.clientWidth);
    if (side) row.dataset.more = side;
    else delete row.dataset.more;
  };
  const onFocus = (e: FocusEvent): void => {
    if (row.dataset.more && e.target instanceof HTMLElement && e.target.matches(':focus-visible')) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  mark();
  row.addEventListener('scroll', mark, { passive: true });
  row.addEventListener('focusin', onFocus);
  const sizes = new ResizeObserver(mark);
  for (const el of [row, ...row.children]) sizes.observe(el);
  return () => {
    row.removeEventListener('scroll', mark);
    row.removeEventListener('focusin', onFocus);
    sizes.disconnect();
  };
}
