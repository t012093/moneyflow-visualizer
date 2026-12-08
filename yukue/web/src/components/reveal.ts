/**
 * 画面の中の1つの要素まで動かして見せる（ほかの画面から「この件」を開いたときなど）。
 * 見える高さより低い要素は真ん中に、高い要素は上端に合わせる（スマホで、上が画面の外に切れないように）。
 * 上端は CSS の scroll-margin-top で、上のナビの下に来る。
 */
const MARK_MS = 2400;

export function revealElement(el: HTMLElement, opt: { smooth: boolean; focus?: boolean; mark?: boolean }): void {
  const header = document.querySelector('.hdr')?.getBoundingClientRect().height ?? 0;
  const tabbar = document.querySelector('.tabbar');
  const bottom = tabbar && getComputedStyle(tabbar).display !== 'none' ? tabbar.getBoundingClientRect().height : 0;
  const room = window.innerHeight - header - bottom - 24;
  const tall = el.getBoundingClientRect().height > room;
  el.scrollIntoView({ block: tall ? 'start' : 'center', behavior: opt.smooth ? 'smooth' : 'auto' });
  if (opt.focus) el.focus({ preventScroll: true });
  if (opt.mark) {
    el.classList.add('w-hi');
    window.setTimeout(() => el.classList.remove('w-hi'), MARK_MS);
  }
}
