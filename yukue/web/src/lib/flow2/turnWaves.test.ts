import { describe, expect, it } from 'vitest';
import { placeApart, shades } from './curve.ts';
import { turnArt } from './turn.ts';
import { wavesArt } from './waves.ts';

const src = (n: number): { id: string; ok: boolean }[] => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, ok: i !== 14 }));

describe('新しい動きの線', () => {
  it.each([1, 4, 5, 10])('%i本：上の行の線ほど左にあり、文字の右のあきより右を通る', n => {
    for (const wide of [true, false]) {
      const a = turnArt(n, wide);
      const x = a.lines.map(l => Number(/^M([\d.]+)/.exec(l.row)?.[1]));
      expect(x.length).toBe(n);
      x.forEach((v, i) => {
        if (i) expect(v - (x[i - 1] ?? 0)).toBeGreaterThan(3.5);
        expect(v).toBeLessThan(a.w);
        expect(v).toBeGreaterThan(a.w * (1 - a.pad / 100));
      });
      // 上の曲がりの終わりと、行の線のはじまりは、同じ場所
      a.lines.forEach((l, i) => {
        const m = /H([\d.]+)a([\d.]+)/.exec(l.enter);
        expect(Number(m?.[1]) - Number(m?.[2])).toBeCloseTo(x[i] ?? 0, 0);
      });
    }
  });
  it('0本でも、こわれない', () => expect(turnArt(0, true).lines).toEqual([]));
});

describe('情報源の波', () => {
  it.each([0, 1, 3, 22, 40, 60])('%i本：情報源の数だけ線があり、となりの波と交わらない', n => {
    const a = wavesArt(src(n));
    expect(a.lines.map(l => l.id)).toEqual(src(n).map(s => s.id));
    expect(a.lines.filter(l => !l.ok).length).toBe(n > 14 ? 1 : 0);
    expect(a.h).toBeLessThan(320);
    const wave = a.lines.map(l => {
      const m = /^M([\d.-]+) ([\d.]+)q72 (-[\d.]+)/.exec(l.d);
      return { x: Number(m?.[1]), y: Number(m?.[2]), high: -Number(m?.[3]) / 2 };
    });
    const at = (w: { x: number; y: number; high: number }, x: number): number => {
      const u = (((x - w.x) % 288) + 288) % 288;
      const t = (u % 144) / 144;
      return w.y + (u < 144 ? -1 : 1) * 4 * w.high * t * (1 - t);
    };
    wave.forEach((w, i) => {
      const next = wave[i + 1];
      if (next) for (let x = 0; x < 288; x += 6) expect(at(next, x) - at(w, x)).toBeGreaterThan(0.8);
    });
    expect(wave.every(w => w.y - w.high > 0 && w.y + w.high < a.h)).toBe(true);
  });
  it('22のときは、もとの間のまま（高さ236px）', () => expect(wavesArt(src(22)).h).toBeGreaterThan(230));
});

describe('線の道具', () => {
  it('濃さは、いつも同じ並びで、同じ濃さが3つつづかない', () => {
    const s = shades(400, 7);
    expect(shades(400, 7)).toEqual(s);
    expect(s.filter((k, i) => i > 1 && s[i - 1] === k && s[i - 2] === k).length).toBeLessThan(3);
    expect(s.every(k => k >= 0 && k <= 5)).toBe(true);
  });
  it('束は順のまま、間をあけて、はみ出さずに並ぶ', () => {
    const xs = placeApart([{ want: 5, w: 10, weight: 1 }, { want: 6, w: 10, weight: 1 }, { want: 98, w: 10, weight: 5 }], 2, 0, 100);
    expect(xs[1]).toBeCloseTo((xs[0] ?? 0) + 12);
    expect(xs[2]).toBe(90);
    expect(placeApart([], 2, 0, 100)).toEqual([]);
  });
});
