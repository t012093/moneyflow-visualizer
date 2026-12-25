import { describe, expect, it } from 'vitest';
import { askedAt, followAfter, followTo, type Pane } from './follow.ts';

/** 高さ 400 の欄。質問は 1000 のところ */
const pane = (scrollTop: number, scrollHeight: number, question: number | null = 1000): Pane => ({ scrollTop, scrollHeight, clientHeight: 400, question });

describe('「AIに聞く」の会話の欄を、どこまで送るか', () => {
  it('質問を送ったら、答えが欄に収まるあいだは、いちばん下まで。のびて収まらなくなったら、質問を欄のいちばん上に出したところで止める', () => {
    expect(followTo('question', pane(600, 1200))).toBe(800);
    expect(followTo('question', pane(800, 1390))).toBe(990);
    expect(followTo('question', pane(990, 2600))).toBe(1000);
    // もう質問が上にある：のびても動かさない
    expect(followTo('question', pane(1000, 3000))).toBeNull();
  });

  it('質問を上に出したあと、下へ読み進めた人を、引きもどさない', () => {
    expect(followTo('question', pane(1300, 2600))).toBeNull();
  });

  it('送ったばかりの質問へは、いまの位置がその下でも送る（低い窓では、入力欄が会話の下にあって、いっしょに動く）。そのあとは、引きもどさない', () => {
    expect(followTo('question', pane(1300, 2600), true)).toBe(1000);
    expect(followTo('question', pane(1300, 1350), true)).toBe(950);
    expect(followTo('question', pane(1300, 2600))).toBeNull();
  });

  it('いちばん上に出すのは質問。質問が長い・窓が低いで、答えのはじめの2行が入らないときは、答えのいちばん上', () => {
    expect(askedAt(1000, { top: 1070, first: 1160 }, 400)).toBe(1000);
    // ちょうど入る
    expect(askedAt(1000, { top: 1070, first: 1160 }, 160)).toBe(1000);
    expect(askedAt(1000, { top: 1070, first: 1160 }, 159)).toBe(1070);
    // 6行の質問
    expect(askedAt(1000, { top: 1194, first: 1286 }, 256)).toBe(1194);
    // 答えがまだ無い
    expect(askedAt(1000, null, 100)).toBe(1000);
  });

  it('いちばん下に着いた人は、届く答えについていく。上へ戻したら、動かさない。いちばん下にもどれば、またついていく', () => {
    // 質問が上にあるまま、いちばん下も見えている（答えが欄に収まっている）あいだは、質問のところで止める
    expect(followAfter('question', pane(980, 1390), 800)).toBe('question');
    // 読み進めて、いちばん下に着いた
    expect(followAfter('question', pane(1800, 2210), 1500)).toBe('bottom');
    expect(followTo('bottom', pane(1800, 2400))).toBe(2000);
    // 上へ戻した
    expect(followAfter('bottom', pane(1500, 2400), 2000)).toBe('off');
    expect(followTo('off', pane(1500, 2600))).toBeNull();
    expect(followAfter('off', pane(1700, 2600), 1500)).toBe('off');
    expect(followAfter('off', pane(2190, 2600), 1700)).toBe('bottom');
  });

  it('答えがのびて下が遠くなっただけのときは、ついていき方を変えない', () => {
    expect(followAfter('bottom', pane(1800, 2600), 1800)).toBe('bottom');
    expect(followAfter('question', pane(1000, 2600), 1000)).toBe('question');
  });

  it('質問がまだ無いとき（あいさつだけ）は、いちばん下。欄に収まる中身では、動かさない位置（0）', () => {
    expect(followTo('bottom', pane(0, 380, null))).toBe(0);
    expect(followTo('question', pane(0, 500, null))).toBe(100);
    expect(followAfter('bottom', pane(100, 500, null), 0)).toBe('bottom');
  });
});
