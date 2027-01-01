import { describe, expect, it } from 'vitest';
import { holdScroll, type HoldMark } from './readingHold.ts';

/** 横の範囲を付けた目印 */
const mark = (moved: number | null, left = 0, right = 1000): HoldMark => ({ moved, left, right });
const mid = { focused: false, atTop: false, pointerX: null };

describe('holdScroll（届いたファイルで中身が伸びたとき、スクロールに足す分）', () => {
  it('1段：目印がそろって動いたら、その分だけ足す（上で伸びたら下へ、縮んだら上へ）', () => {
    expect(holdScroll([mark(245), mark(245), mark(245.4)], mid)).toBe(245);
    expect(holdScroll([mark(-60)], mid)).toBe(-60);
  });

  it('動かなかった・1px に満たない・目印が消えた・目印が無いときは、動かさない', () => {
    expect(holdScroll([mark(0), mark(0.5)], mid)).toBe(0);
    expect(holdScroll([mark(null), mark(null)], mid)).toBe(0);
    expect(holdScroll([], mid)).toBe(0);
    expect(holdScroll([mark(Number.NaN)], mid)).toBe(0);
  });

  it('消えた目印は除いて、残った目印で決める', () => {
    expect(holdScroll([mark(null), mark(120), mark(120)], mid)).toBe(120);
  });

  it('ページのいちばん上にいるときは、本文の目印では動かさない（題や件数を見ている）', () => {
    expect(holdScroll([mark(245), mark(245)], { ...mid, atTop: true })).toBe(0);
    expect(holdScroll([mark(72)], { ...mid, atTop: true, pointerX: 500 })).toBe(0);
  });

  it('フォーカスしている欄が目印なら、いちばん上でも、その欄に合わせる（打っている欄が動かない）', () => {
    expect(holdScroll([mark(80)], { focused: true, atTop: true, pointerX: null })).toBe(80);
    expect(holdScroll([mark(80)], { focused: true, atTop: false, pointerX: null })).toBe(80);
  });

  describe('2段：左の段だけが伸びた（右の段は動かない）', () => {
    const left = mark(253, 100, 700);
    const right = mark(2, 740, 1340);
    it('ポインターの所が分からなければ、どちらの段も動かさない', () => {
      expect(holdScroll([left, right], mid)).toBe(0);
    });
    it('本文の段に合わせるとき（「AIに聞く」をとなりに開く・閉じる）は、ポインターがどこにあっても、いちばん左の目印に。いちばん上では、動かさない', () => {
      for (const pointerX of [null, 300, 900, 1400]) expect(holdScroll([left, right], { ...mid, pointerX, lead: true })).toBe(253);
      expect(holdScroll([mark(null, 100, 700), right], { ...mid, lead: true })).toBe(2);
      expect(holdScroll([], { ...mid, lead: true })).toBe(0);
      expect(holdScroll([left, right], { ...mid, atTop: true, lead: true })).toBe(0);
    });
    it('ポインターが右の段にあれば、右の段に合わせる（ここでは、ほぼ動かない）', () => {
      expect(holdScroll([left, right], { ...mid, pointerX: 900 })).toBe(2);
    });
    it('ポインターが左の段にあれば、左の段に合わせる', () => {
      expect(holdScroll([left, right], { ...mid, pointerX: 300 })).toBe(253);
    });
    it('ポインターが段と段のすきまや、本文の外にあれば、動かさない', () => {
      expect(holdScroll([left, right], { ...mid, pointerX: 720 })).toBe(0);
      expect(holdScroll([left, right], { ...mid, pointerX: 20 })).toBe(0);
    });
    it('ポインターの段の中で、目印の動いた分がそろっていなければ、動かさない', () => {
      expect(holdScroll([mark(253, 100, 700), mark(40, 100, 700), right], { ...mid, pointerX: 300 })).toBe(0);
    });
    it('いちばん上にいれば、ポインターが左の段にあっても動かさない', () => {
      expect(holdScroll([left, right], { ...mid, atTop: true, pointerX: 300 })).toBe(0);
    });
  });
});
