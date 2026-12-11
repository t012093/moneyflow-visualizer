import { describe, expect, it } from 'vitest';
import { entryValueOf, withEntryValue } from './entryState.ts';

describe('履歴の項目に、名前を付けた値を置く', () => {
  it('書き足しても、ほかの値は消さない', () => {
    const s = withEntryValue({ ykPos: 'k1', sxMore: { key: 'a', rows: { projects: 25 } } }, 'pjList', { arg: '', limit: 120 });
    expect(s).toEqual({ ykPos: 'k1', sxMore: { key: 'a', rows: { projects: 25 } }, pjList: { arg: '', limit: 120 } });
    expect(entryValueOf(s, 'ykPos')).toBe('k1');
    expect(entryValueOf(s, 'pjList')).toEqual({ arg: '', limit: 120 });
  });

  it('同じ名前は書き直す', () => {
    const a = withEntryValue(null, 'pjList', { arg: 'q=a', limit: 120 });
    const b = withEntryValue(a, 'pjList', { arg: 'q=a', limit: 60 });
    expect(entryValueOf(b, 'pjList')).toEqual({ arg: 'q=a', limit: 60 });
  });

  it('形のちがう state（空・文字・配列）は、値が無いものとして扱い、書くときはその値だけにする', () => {
    for (const bad of [null, undefined, 'x', 3, [1, 2]]) {
      expect(entryValueOf(bad, 'pjList')).toBeUndefined();
      expect(withEntryValue(bad, 'pjList', 1)).toEqual({ pjList: 1 });
    }
    expect(entryValueOf({}, 'pjList')).toBeUndefined();
  });
});
