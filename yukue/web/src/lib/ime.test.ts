import { describe, expect, it } from 'vitest';
import { halfDigits, imeWatch, isImeKey, readCount } from './ime.ts';

describe('キーが入力方法のものか', () => {
  it('変換中のキー（isComposing）は、入力方法のもの', () => {
    expect(isImeKey({ key: 'Enter', isComposing: true, keyCode: 229 })).toBe(true);
    expect(isImeKey({ key: 'Enter', isComposing: true, keyCode: 13 })).toBe(true);
  });

  it('keyCode 229 は、isComposing が false でも入力方法のもの（Safari は、確定の Enter が compositionend のあとに、これで届く）', () => {
    expect(isImeKey({ key: 'Enter', isComposing: false, keyCode: 229 })).toBe(true);
    expect(isImeKey({ key: 'Process', keyCode: 229 })).toBe(true);
  });

  it('ふつうの Enter は、入力方法のものではない', () => {
    expect(isImeKey({ key: 'Enter', isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeKey({ key: 'Enter' })).toBe(false);
  });

  it('compositionend の直後の Enter は、keyCode が 13 でも入力方法のもの。Enter でないキーは、直後でもちがう', () => {
    expect(isImeKey({ key: 'Enter', keyCode: 13 }, true)).toBe(true);
    expect(isImeKey({ key: 'a', keyCode: 65 }, true)).toBe(false);
  });
});

describe('compositionend の直後の見張り', () => {
  /** 次のタスクで呼ぶ関数を、ためておく（テストで、タスクが進んだことにする） */
  const tasks = () => {
    const q: (() => void)[] = [];
    return { later: (f: () => void) => void q.push(f), next: () => q.splice(0).forEach(f => f()) };
  };

  it('compositionend と同じタスクの Enter は入力方法のもの。次のタスクからは、ふつうの Enter', () => {
    const t = tasks();
    const w = imeWatch(t.later);
    const enter = { key: 'Enter', isComposing: false, keyCode: 13 };
    expect(w.owns(enter)).toBe(false);
    w.end();
    expect(w.owns(enter)).toBe(true);
    t.next();
    expect(w.owns(enter)).toBe(false);
  });

  it('Enter でないキーは、直後でも入力方法のものとしない', () => {
    const t = tasks();
    const w = imeWatch(t.later);
    w.end();
    expect(w.owns({ key: 'a', keyCode: 65 })).toBe(false);
    expect(w.owns({ key: 'Enter', keyCode: 13 })).toBe(true);
  });

  it('見張りの外でも、isComposing と keyCode 229 は入力方法のもの', () => {
    const w = imeWatch(() => undefined);
    expect(w.owns({ key: 'Enter', isComposing: true })).toBe(true);
    expect(w.owns({ key: 'Enter', keyCode: 229 })).toBe(true);
  });
});

describe('数の欄の字を読む', () => {
  it('全角の数字を半角に', () => {
    expect(halfDigits('１２')).toBe('12');
    expect(halfDigits('０９８７')).toBe('0987');
  });

  /** 読んだ結果（ふつうに読めたときの形に、ちがうところだけ重ねる） */
  const read = (digits: string, more: Partial<ReturnType<typeof readCount>> = {}) => ({ digits, dropped: '', cut: false, stop: '', minus: false, ...more });

  it('１２ も 12 も 12。空白は気にしない', () => {
    expect(readCount('１２')).toEqual(read('12'));
    expect(readCount('12')).toEqual(read('12'));
    expect(readCount(' １ ２　')).toEqual(read('12'));
  });

  it('読めない字は、捨てずに返す', () => {
    expect(readCount('12人')).toEqual(read('12', { dropped: '人' }));
    expect(readCount('約12人')).toEqual(read('12', { dropped: '約人' }));
    expect(readCount('十二')).toEqual(read('', { dropped: '十二' }));
    expect(readCount('1.')).toEqual(read('1', { dropped: '.' }));
  });

  it('数にするのは、はじめの数字のまとまりだけ。あとに数字があれば、読むのをやめた字を返す（数字をつないで 15・13 にしない）', () => {
    expect(readCount('1.5')).toEqual(read('1', { stop: '.' }));
    expect(readCount('１．５')).toEqual(read('1', { stop: '．' }));
    expect(readCount('1.5年')).toEqual(read('1', { stop: '.' }));
    expect(readCount('1e3')).toEqual(read('1', { stop: 'e' }));
    expect(readCount('12人3')).toEqual(read('12', { stop: '人' }));
    expect(readCount('約1.5')).toEqual(read('1', { dropped: '約', stop: '.' }));
  });

  it('マイナスの数は、数にしない（-3 を 3 にしない）', () => {
    expect(readCount('-3')).toEqual(read('', { minus: true }));
    expect(readCount('-1')).toEqual(read('', { minus: true }));
    expect(readCount('－３')).toEqual(read('', { minus: true }));
    expect(readCount('−3')).toEqual(read('', { minus: true }));
    expect(readCount('ー3')).toEqual(read('', { minus: true }));
    // カタカナのあとの「ー」は伸ばす音。マイナスではない
    expect(readCount('メーカー3')).toEqual(read('3', { dropped: 'メーカー' }));
  });

  it('数字のあいだのカンマは、けたの区切りとして黙って飛ばす', () => {
    expect(readCount('1,200')).toEqual(read('1200'));
    expect(readCount('１，２００')).toEqual(read('1200'));
    expect(readCount('1,234,567')).toEqual(read('123456', { cut: true }));
    // 数字のあいだでないカンマは、読めない字
    expect(readCount('1,')).toEqual(read('1', { dropped: ',' }));
  });

  it('6けたまで。それより長ければ、切ったと返す', () => {
    expect(readCount('1234567')).toEqual(read('123456', { cut: true }));
    expect(readCount('')).toEqual(read(''));
  });
});
