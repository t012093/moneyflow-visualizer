import { describe, expect, it } from 'vitest';
import { foldText, hasAllTerms, markTerms, markWords, queryTerms, tidyText, typedWords } from './text.ts';

describe('文字をそろえる', () => {
  it('全角と半角、大文字と小文字', () => {
    expect(foldText('ＧＸ（ｸﾞﾘｰﾝ）　ＡＩ')).toBe('gx(ぐりーん) ai');
    expect(foldText('ＤＸ推進')).toBe('dx推進');
  });

  it('カタカナとひらがな', () => {
    expect(foldText('エネルギー')).toBe('えねるぎー');
    expect(foldText('こども家庭庁')).toBe(foldText('コドモ家庭庁'));
    expect(foldText('ヴァ')).toBe('ゔぁ');
  });

  it('空白の並びは1つに。前後は取る', () => {
    expect(foldText('  国民健康保険\n\n　負担金 ')).toBe('国民健康保険 負担金');
    expect(foldText('')).toBe('');
  });
});

describe('さがすことば', () => {
  it('空白で区切り、同じことばは1つにまとめる', () => {
    expect(queryTerms('省エネ　補助金 省エネ')).toEqual(['省えね', '補助金']);
    expect(queryTerms('   ')).toEqual([]);
  });

  it('打ったままの形で区切る（大文字とカタカナは残し、全角と半角はそろえる）', () => {
    expect(typedWords('　ＮＥＤＯ　省エネ  ')).toEqual(['NEDO', '省エネ']);
    expect(typedWords('   ')).toEqual([]);
  });

  it('ほかの書き方で入っているものにも当たる（shared/words.ts）', () => {
    const hay = foldText('障害者の雇用を支える補助金（厚生労働省）');
    expect(hasAllTerms(hay, queryTerms('障がい者 厚労省'))).toBe(true);
    expect(hasAllTerms(hay, queryTerms('障がい者 国交省'))).toBe(false);
  });

  it('すべてのことばを含むものだけが当たる', () => {
    const hay = foldText('中小企業省エネルギー設備導入補助金');
    expect(hasAllTerms(hay, queryTerms('省エネ 補助金'))).toBe(true);
    expect(hasAllTerms(hay, queryTerms('ショウエネ'))).toBe(false);
    expect(hasAllTerms(hay, queryTerms('省エネ 給付'))).toBe(false);
    expect(hasAllTerms(hay, [])).toBe(true);
  });
});

describe('画面に出す文字列を整える', () => {
  it('改行や全角の空白を、1つの空白にする', () => {
    expect(tidyText('①国民年金基金等給付費負担金　\n②存続厚生年金基金等未納掛金等交付金')).toBe('①国民年金基金等給付費負担金 ②存続厚生年金基金等未納掛金等交付金');
  });
});

describe('当たった部分に印を付ける', () => {
  const marked = (text: string, q: string): string =>
    markTerms(text, queryTerms(q))
      .map(p => (p.hit ? `[${p.text}]` : p.text))
      .join('');

  it('もとの文字のまま、当たった範囲だけを分ける', () => {
    expect(marked('省エネルギー設備の導入補助金', '省エネ 補助金')).toBe('[省エネ]ルギー設備の導入[補助金]');
    expect(marked('ＧＸ推進対策費', 'gx')).toBe('[ＧＸ]推進対策費');
    expect(marked('こども家庭庁の予算', 'コドモ')).toBe('[こども]家庭庁の予算');
  });

  it('半角カタカナの濁点も、前の字と組で扱う', () => {
    expect(marked('ｸﾞﾘｰﾝ成長', 'グリーン')).toBe('[ｸﾞﾘｰﾝ]成長');
  });

  it('1文字が何文字かに広がる字（㈱ など）は、その字ごと印が付く', () => {
    expect(marked('㈱日本総合研究所', '株')).toBe('[㈱]日本総合研究所');
  });

  it('重なって当たるときも、となり合う部分は1つにまとまる', () => {
    expect(marked('補助金', '補助 助金')).toBe('[補助金]');
    expect(marked('あいうえお', 'か')).toBe('あいうえお');
  });

  it('markWords：ほかの書き方で当たった所にも。英字は、英字の続きの途中には付けない', () => {
    const words = (text: string, q: string): string =>
      markWords(text, queryTerms(q))
        .map(p => (p.hit ? `[${p.text}]` : p.text))
        .join('');
    expect(words('障害者と障がい者の雇用', '障がい者')).toBe('[障害者]と[障がい者]の雇用');
    expect(words('ＥＶの充電とEVENT', '電気自動車')).toBe('[ＥＶ]の充電とEVENT');
    expect(words('省エネルギー設備', '省エネ')).toBe('[省エネ]ルギー設備');
    expect(words('医療', '')).toBe('医療');
    // 関係のない語の途中（「東京都」の「京都」、「EVENT」の「EV」）にも付けない。大文字ではじまる所は、語の切れ目
    expect(words('東京都と京都府', '京都')).toBe('東京都と[京都]府');
    expect(words('EVENT と EV、ＷｅｂＡＩ', 'EV')).toBe('EVENT と [EV]、ＷｅｂＡＩ');
    expect(words('FAIR と ＷｅｂＡＩ と OpenAI', 'ai')).toBe('FAIR と Ｗｅｂ[ＡＩ] と Open[AI]');
  });

  it('ことばがなければ、印は付かない', () => {
    expect(markTerms('国債費', [])).toEqual([{ text: '国債費', hit: false }]);
    expect(markTerms('', ['a'])).toEqual([]);
  });

  it('絵文字のような、2つの符号で1文字のものを割らない', () => {
    const parts = markTerms('𠮷野家の補助', queryTerms('補助'));
    expect(parts.map(p => p.text).join('')).toBe('𠮷野家の補助');
    expect(parts[0]).toEqual({ text: '𠮷野家の', hit: false });
  });
});
