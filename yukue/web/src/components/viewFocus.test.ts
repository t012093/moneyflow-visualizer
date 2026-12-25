import { describe, expect, it } from 'vitest';
import { arrivalKey, KEEP_GAP, keptTop, samePlacePress, type LinkPress } from './viewFocus.ts';

/** スマホ（390×844）：上の帯の下が 57px、下のタブの上が 784px */
const PHONE = { top: 57, bottom: 784 };

describe('行を取り除いたあと、残った所の要素を置く高さ（keptTop）', () => {
  it('取り除く前に見ていた高さが、見えている高さの中なら、そのまま（ページを動かさない）', () => {
    expect(keptTop(300, 40, PHONE)).toBe(300);
    expect(keptTop(PHONE.top, 40, PHONE)).toBe(PHONE.top);
    expect(keptTop(PHONE.bottom - 40, 40, PHONE)).toBe(PHONE.bottom - 40);
  });

  it('上へ外れていた（長いカードを下まで読んでいた）なら、上の帯の 16px 下', () => {
    expect(keptTop(-1200, 40, PHONE)).toBe(PHONE.top + KEEP_GAP);
    expect(keptTop(PHONE.top - 1, 40, PHONE)).toBe(PHONE.top + KEEP_GAP);
  });

  it('下へはみ出すなら、下の端が見えている高さの下の端に来る所', () => {
    expect(keptTop(770, 40, PHONE)).toBe(PHONE.bottom - 40);
  });

  it('見えている高さより高い要素は、上の帯の 16px 下', () => {
    expect(keptTop(700, 900, PHONE)).toBe(PHONE.top + KEEP_GAP);
  });

  it('見えている高さより高い行の、下のほうのボタンへ移すとき（tail）は、上の端より、ボタンを見せる（下の端の 16px 上まで）', () => {
    expect(keptTop(300, 900, PHONE, true)).toBe(PHONE.bottom - KEEP_GAP - 900);
    expect(keptTop(-50, 900, PHONE, true)).toBe(PHONE.bottom - KEEP_GAP - 900);
  });

  it('入る高さの行なら、下のほうのボタンへ移すときも、ほかと同じ', () => {
    expect(keptTop(300, 400, PHONE, true)).toBe(300);
    expect(keptTop(-50, 400, PHONE, true)).toBe(PHONE.top + KEEP_GAP);
    expect(keptTop(600, 400, PHONE, true)).toBe(PHONE.bottom - 400);
  });
});

const HERE = 'https://example.jp/yukue/#projects/sort=rate';
const press = (href: string, over: Partial<LinkPress> = {}): LinkPress => ({ button: 0, modified: false, prevented: false, target: '', download: false, href, ...over });

describe('いま出しているアドレスそのものへのリンクを押したか（samePlacePress）', () => {
  it('同じアドレス（同じ画面の同じそのさき）なら true', () => {
    expect(samePlacePress(press('https://example.jp/yukue/#projects/sort=rate'), HERE)).toBe(true);
    expect(samePlacePress(press('#projects/sort=rate'), HERE)).toBe(true);
  });

  it('そのさきがちがう・画面がちがうなら false（ふつうに移る）', () => {
    expect(samePlacePress(press('#projects'), HERE)).toBe(false);
    expect(samePlacePress(press('#projects/sort=budget'), HERE)).toBe(false);
    expect(samePlacePress(press('#flow'), HERE)).toBe(false);
  });

  it('ホームは、# の無いアドレスと #home が同じ', () => {
    expect(samePlacePress(press('#home'), 'https://example.jp/yukue/')).toBe(true);
    expect(samePlacePress(press('#home'), 'https://example.jp/yukue/#')).toBe(true);
    expect(samePlacePress(press('https://example.jp/yukue/'), 'https://example.jp/yukue/#home')).toBe(true);
  });

  it('知らない画面の名前のアドレスにいるときの「ホーム」は、ふつうに移る（「ありません」の1行を消す）', () => {
    expect(samePlacePress(press('#home'), 'https://example.jp/yukue/#nanika')).toBe(false);
    expect(samePlacePress(press('#nanika'), 'https://example.jp/yukue/#home')).toBe(false);
  });

  it('日本語のそのさきも、% の形と同じものとして比べる', () => {
    const at = 'https://example.jp/yukue/#search/' + encodeURIComponent('医療');
    expect(samePlacePress(press('#search/' + encodeURIComponent('医療')), at)).toBe(true);
    expect(samePlacePress(press('#search/医療'), at)).toBe(true);
    expect(samePlacePress(press('#search/' + encodeURIComponent('介護')), at)).toBe(false);
  });

  it('修飾キー付き・ふつう以外のボタン・新しいタブ・ダウンロード・ほかの受け手が扱ったものは、ブラウザーのまま', () => {
    const h = '#projects/sort=rate';
    expect(samePlacePress(press(h, { modified: true }), HERE)).toBe(false);
    expect(samePlacePress(press(h, { button: 1 }), HERE)).toBe(false);
    expect(samePlacePress(press(h, { target: '_blank' }), HERE)).toBe(false);
    expect(samePlacePress(press(h, { download: true }), HERE)).toBe(false);
    expect(samePlacePress(press(h, { prevented: true }), HERE)).toBe(false);
    expect(samePlacePress(press(h, { target: '_self' }), HERE)).toBe(true);
  });

  it('ほかのページ・ほかのサイトへのリンクは false', () => {
    expect(samePlacePress(press('https://example.jp/other/#projects/sort=rate'), HERE)).toBe(false);
    expect(samePlacePress(press('https://www.mof.go.jp/#projects/sort=rate'), HERE)).toBe(false);
    expect(samePlacePress(press('https://example.jp/yukue/?x=1#projects/sort=rate'), HERE)).toBe(false);
  });
});

describe('画面が来て止まるのを待つあいだの、読む人の操作（arrivalKey）', () => {
  it('ホイール・指・ポインター（キーでない操作）と、ページを動かすキーは、読む人に任せる', () => {
    expect(arrivalKey(null)).toBe('reader');
    for (const k of ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']) expect(arrivalKey(k)).toBe('reader');
  });

  it('Tab・Enter など、ページを動かさないキーは、いま置いて、止まるまで見る', () => {
    for (const k of ['Tab', 'Enter', 'Escape', 'a']) expect(arrivalKey(k)).toBe('early');
  });

  it('修飾キーだけ（Shift・Ctrl・Alt・⌘）は、何もせず待ちつづける', () => {
    for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) expect(arrivalKey(k)).toBe('none');
  });
});
