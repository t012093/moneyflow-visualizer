import { describe, expect, it } from 'vitest';
import { moneyLeft } from './moneyRead.ts';

/** 質問 q から、予算の名前 name と、答えの文 text にあることばと、お金を聞くことばを除いて、残ったもの */
const left = (q: string, name: string, text = '') => moneyLeft(q, name ? [{ at: q.indexOf(name), len: name.length }] : [], text);

describe('お金の質問のうち、額の答えが読んでいないこと（moneyLeft）', () => {
  it('額・割合・推移・使いみち・年度・くらべることばだけなら、残らない', () => {
    for (const q of [
      '防衛費はいくら？',
      '防衛費はどれくらい増えた？',
      '防衛費は去年より増えた？',
      '防衛費の推移を教えて',
      '防衛費の内訳は？',
      '防衛費は1人あたりいくら？',
      '令和8年度の防衛費は？',
      '補正後の防衛費は？',
      '国は防衛にいくら使っている？',
      '防衛のお金は何に使われている？',
      '防衛の予算を見せて',
      '防衛費はいくらに決まった？',
      '防衛の予算はいくらで成立した？'
    ])
      expect(left(q, '防衛'), q).toBeNull();
  });

  it('残ったことば：漢字・カタカナの話題は words に、かなの入ったことばは、残ったことだけを', () => {
    expect(left('年金の確定申告は？', '年金')).toEqual({ words: ['確定申告'], other: false, why: false, national: false });
    expect(left('年金の繰り下げは？', '年金')).toMatchObject({ words: [], other: true });
    // 気持ちや、よしあしは、話題の名前ではない
    expect(left('防衛費は大丈夫？', '防衛')).toMatchObject({ words: [], other: true });
    // 額が決まったかを聞いているのは、額ではない（「いくらに決まった？」は、額）
    expect(left('防衛費は決まった？', '防衛')).toMatchObject({ other: true });
  });

  it('増税・減税は、額の増減ではない', () => {
    expect(left('防衛費の増税は？', '防衛')).toMatchObject({ words: ['増税'] });
    expect(left('減税の予算は？', '')).toMatchObject({ words: ['減税'] });
    expect(left('防衛費の増額は？', '防衛')).toBeNull();
    expect(left('税金の増減は？', '')).toBeNull();
  });

  it('予算の名前を一部に含む、別のもの。ほかの部分も答えの文にあれば、同じもの', () => {
    expect(left('医療費控除はいくら？', '医療')?.joined).toBe('医療費控除');
    expect(left('文部科学省の予算は？', '科学')?.joined).toBe('文部科学省');
    expect(left('介護保険にいくら？', '介護')?.joined).toBe('介護保険');
    expect(left('介護保険にいくら？', '介護', '介護保険への国の負担です。')).toBeNull();
    expect(left('中小企業支援の予算は？', '中小企業')?.joined).toBe('中小企業支援');
    expect(left('中小企業支援の予算は？', '中小企業', '中小企業の資金繰りの支援などです。')).toBeNull();
  });

  it('わけを聞いているか・国のお金を聞いていると分かるか', () => {
    expect(left('防衛費はなぜ増えた？', '防衛')).toEqual({ words: [], other: false, why: true, national: true });
    expect(left('年金が減る理由は？', '年金')).toEqual({ words: [], other: false, why: true, national: false });
    expect(left('国の年金の支給日は？', '年金')?.national).toBe(true);
    // 控除・費用の「費」は、国のお金のことではない
    expect(left('医療費控除の対象は？', '医療')?.national).toBe(false);
  });
});
