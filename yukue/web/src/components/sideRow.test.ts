import { describe, expect, it } from 'vitest';
import { moreSide } from './sideRow.ts';

describe('横に流れる列の、続きのある側（moreSide）', () => {
  it('ぜんぶ入っていれば、何も言わない', () => {
    expect(moreSide(0, 0)).toBeUndefined();
    // 端数の1px は、続きではない
    expect(moreSide(0, 1)).toBeUndefined();
  });
  it('はじめは右、終わりは左、とちゅうは両方', () => {
    expect(moreSide(0, 184)).toBe('end');
    expect(moreSide(184, 184)).toBe('start');
    expect(moreSide(183.5, 184)).toBe('start');
    expect(moreSide(60, 184)).toBe('both');
  });
});
