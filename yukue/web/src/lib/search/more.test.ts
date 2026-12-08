import { describe, expect, it } from 'vitest';
import { withListMark } from '../projects.ts';
import { entryKeyOf, withEntryKey } from '../scrollMemory.ts';
import { moreKeyOf, moreMarkOf, withMoreMark } from './more.ts';

describe('「もっと見る」で広げた行数を、履歴の項目に書く', () => {
  const key = moreKeyOf('保育', null, false);

  it('条件の名前は、ことば・種類・定例の発表を出すかで分かれる', () => {
    expect(key).toBe('保育||0');
    expect(moreKeyOf('保育', 'projects', true)).toBe('保育|projects|1');
    expect(moreKeyOf('保育', 'projects', false)).not.toBe(moreKeyOf('保育', 'payees', false));
  });

  it('書いたものを、同じ条件で読める。ほかの値（スクロールの名前・一覧の位置）は消さない', () => {
    const base = withListMark(withEntryKey(null, 'k1'), { arg: 'q=a', y: 10, limit: 120 });
    const s = withMoreMark(base, { key, rows: { projects: 25, updates: 10 } });
    expect(entryKeyOf(s)).toBe('k1');
    expect(s.pjList).toEqual({ arg: 'q=a', y: 10, limit: 120 });
    expect(moreMarkOf(s, key)).toEqual({ projects: 25, updates: 10 });
    // スクロールの名前をあとから足しても、行数は残る
    expect(moreMarkOf(withEntryKey(s, 'k2'), key)).toEqual({ projects: 25, updates: 10 });
  });

  it('書き直すと、新しい行数になる（前の値に混ぜない）', () => {
    const a = withMoreMark(null, { key, rows: { projects: 25 } });
    const b = withMoreMark(a, { key, rows: { payees: 15 } });
    expect(moreMarkOf(b, key)).toEqual({ payees: 15 });
  });

  it('書いていない、条件がちがう、形がちがうときは null', () => {
    expect(moreMarkOf(null, key)).toBeNull();
    expect(moreMarkOf('x', key)).toBeNull();
    expect(moreMarkOf([], key)).toBeNull();
    expect(moreMarkOf({}, key)).toBeNull();
    expect(moreMarkOf(withMoreMark(null, { key, rows: { projects: 25 } }), moreKeyOf('保育園', null, false))).toBeNull();
    expect(moreMarkOf({ sxMore: { key, rows: 3 } }, key)).toBeNull();
    expect(moreMarkOf({ sxMore: { key, rows: [] } }, key)).toBeNull();
    expect(moreMarkOf({ sxMore: [key] }, key)).toBeNull();
  });

  it('知らない種類と、おかしな行数は捨てる。残るものがなければ null', () => {
    expect(moreMarkOf({ sxMore: { key, rows: { projects: 25, nope: 10, payees: -1, updates: 2.5, datasets: '9', budget: 0 } } }, key)).toEqual({ projects: 25 });
    expect(moreMarkOf({ sxMore: { key, rows: { nope: 10, payees: Number.NaN } } }, key)).toBeNull();
  });
});
