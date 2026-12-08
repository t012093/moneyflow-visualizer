import { describe, expect, it } from 'vitest';
import { withListMark } from '../projects.ts';
import { entryKeyOf, withEntryKey, withPlace } from '../scrollMemory.ts';
import { arrivalMore, moreKeyOf, moreMarkOf, moreMarkStale, withMoreMark, type MoreRows } from './more.ts';

describe('「もっと見る」で広げた行数を、履歴の項目に書く', () => {
  const key = moreKeyOf('保育', null, false);

  it('条件の名前は、ことば・種類・定例の発表を出すかで分かれる', () => {
    expect(key).toBe('保育||0');
    expect(moreKeyOf('保育', 'projects', true)).toBe('保育|projects|1');
    expect(moreKeyOf('保育', 'projects', false)).not.toBe(moreKeyOf('保育', 'payees', false));
  });

  it('書いたものを、同じ条件で読める。ほかの値（スクロールの名前・一覧の位置）は消さない', () => {
    const base = withListMark(withEntryKey(null, 'k1'), { arg: 'q=a', limit: 120 });
    const s = withMoreMark(base, { key, rows: { projects: 25, updates: 10 } });
    expect(entryKeyOf(s)).toBe('k1');
    expect(s.pjList).toEqual({ arg: 'q=a', limit: 120 });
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

  it('来たときの行数は、項目が位置も覚えているときだけ使う（位置を覚えていない項目は、最初の行数から）', () => {
    const marked = withMoreMark(withEntryKey(null, 'k1'), { key, rows: { projects: 33 } });
    expect(arrivalMore(marked, key)).toBeNull();
    const placed = withPlace(marked, { y: 1083 });
    expect(arrivalMore(placed, key)).toEqual({ projects: 33 });
    expect(arrivalMore(placed, moreKeyOf('道路', null, false))).toBeNull();
    expect(arrivalMore({ ...placed, ykAt: [1083] }, key)).toBeNull();
    expect(arrivalMore(null, key)).toBeNull();
  });

  it('知らない種類と、おかしな行数は捨てる。残るものがなければ null', () => {
    expect(moreMarkOf({ sxMore: { key, rows: { projects: 25, nope: 10, payees: -1, updates: 2.5, datasets: '9', budget: 0 } } }, key)).toEqual({ projects: 25 });
    expect(moreMarkOf({ sxMore: { key, rows: { nope: 10, payees: Number.NaN } } }, key)).toBeNull();
  });

  it('履歴の項目を書き直すのは、書いてあるものと、いま出している行数がちがうときだけ', () => {
    const other = moreKeyOf('保育園', null, false);
    // 何も書いていない：広げていなければ書かない、広げたら書く
    expect(moreMarkStale(null, key, {})).toBe(false);
    expect(moreMarkStale({ ykPos: 'k' }, key, { projects: 35 })).toBe(true);
    // 同じ条件で同じ行数：書かない。行数がちがえば書く（広げた・打ち戻して最初の行数にした）
    const s = withMoreMark(null, { key, rows: { projects: 35 } });
    expect(moreMarkStale(s, key, { projects: 35 })).toBe(false);
    expect(moreMarkStale(s, key, { projects: 65 })).toBe(true);
    expect(moreMarkStale(s, key, {})).toBe(true);
    expect(moreMarkStale(s, key, { projects: 35, payees: 15 })).toBe(true);
    // ほかの条件で広げた行数が残っている：最初の行数でも消す（打ち戻したとき、古い行数で描かないように）
    expect(moreMarkStale(s, other, {})).toBe(true);
    expect(moreMarkStale(withMoreMark(null, { key: other, rows: {} }), key, {})).toBe(false);
    // 形がちがう state は、書いていないものとして扱う
    expect(moreMarkStale({ sxMore: 'x' }, key, {})).toBe(false);
    expect(moreMarkStale({ sxMore: { key, rows: { projects: '35' } } }, key, {})).toBe(false);
  });

  it('打って条件を変え、打ち戻すと、最初の行数から（同じ項目の中で、書き直す回数は条件の変わり目だけ）', () => {
    // さがす画面と同じ手順：アドレスの条件で広げた行数を出し、打っているあいだは書かず、アドレスを書きかえたら合わせる
    let state: unknown = withEntryKey(null, 'k1');
    let writes = 0;
    const sync = (addrKey: string, rows: MoreRows): void => {
      if (!moreMarkStale(state, addrKey, rows)) return;
      writes++;
      state = withMoreMark(state, { key: addrKey, rows });
    };
    sync(key, { projects: 35 });
    expect(moreMarkOf(state, key)).toEqual({ projects: 35 });
    // 打ちかえて、アドレスも書きかえた（同じ項目）：新しい条件は最初の行数
    const typed = moreKeyOf('保育 学校', null, false);
    sync(typed, {});
    sync(typed, {});
    // 打ち戻した：最初の行数。広げた行数はもう使わない
    sync(key, {});
    expect(moreMarkOf(state, key)).toBeNull();
    expect(writes).toBe(2);
    expect(entryKeyOf(state)).toBe('k1');
  });
});
