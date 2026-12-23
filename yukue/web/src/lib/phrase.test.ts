import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { phrases } from './phrase.ts';

/** 切れ目に「｜」を入れて見せる */
const cut = (text: string, title = false): string => phrases(text, title).join('｜');

describe('文節の切れ目（phrases）', () => {
  it('つなげると、もとの文にもどる。空の文は、空の並び', () => {
    const texts = ['データを読み込んでいます…', '小規模事業者持続化補助金＜一般型 通常枠＞（第20回）', '  前後に空白  ', '12月25日（金）15時まで', 'GビズIDプライム'];
    for (const t of texts) for (const title of [false, true]) expect(phrases(t, title).join('')).toBe(t);
    expect(phrases('')).toEqual([]);
  });

  it('文節で切れる。字を1つずつには切らない', () => {
    expect(cut('いま申請できそうな制度は、3件。')).toBe('いま申請できそうな｜制度は、｜3件。');
    expect(cut('つぎの締切は、1月7日（木）17時。あと15日です。')).toContain('1月7日（木）');
  });

  it('数と単位、日付、年度は、ひとまとまりのまま', () => {
    for (const [text, whole] of [
      ['締切は12月25日（金）です', '12月25日（金）'],
      ['令和8年度の一般会計は122.3兆円です', '令和8年度'],
      ['令和8年度の一般会計は122.3兆円です', '122.3兆円'],
      ['補助の上限は最大9,000万円まで', '9,000万円'],
      ['あと15日で締め切ります', 'あと15日'],
      ['令和8（2026）年8月から始まります', '令和8（2026）年8月']
    ] as const) {
      expect(phrases(text).some(p => p.includes(whole)), `${text} → ${cut(text)}`).toBe(true);
    }
  });

  it('行のはじめに来てはいけない字の前と、行の終わりに来てはいけない字のあとでは、切らない', () => {
    const text = '「ものづくり補助金」（第21回）の公募を、始めました。くわしくは、（株）などのページで。';
    for (const title of [false, true]) {
      const ps = phrases(text, title);
      for (const p of ps.slice(1)) expect(p, cut(text, title)).not.toMatch(/^[、。）」』】ー・っゃゅょァィゥェォッャュョ]/);
      for (const p of ps.slice(0, -1)) expect(p, cut(text, title)).not.toMatch(/[「『（【]$/);
    }
  });

  it('よく出ることばの途中では切らない', () => {
    for (const w of ['小規模事業者', '都道府県', '確定申告書', '納税証明書', '病気やけがで', 'ものづくり']) {
      const text = `あなたの${w}を確かめます`;
      expect(phrases(text).some(p => p.includes(w)), cut(text)).toBe(true);
    }
  });

  it('短いかっこ書きは、途中で切らない（前では切ってよい）', () => {
    for (const w of ['（その一）', '（大企業）', '（創業型）']) {
      for (const title of [false, true]) expect(phrases(`長い名前の事業の例${w}`, title).at(-1), cut(`長い名前の事業の例${w}`, title)).toContain(w);
    }
    expect(phrases('この設定でくらべた、27の制度', true)).toEqual(['この', '設定で', 'くらべた、', '27の', '制度']);
  });

  it('題（title）は、漢字の長い並びを、ことばの切れ目でも切れるようにする', () => {
    const t = '令和7年度補正脱炭素社会構築設備導入支援事業費補助金の公募';
    expect(phrases(t, true).length).toBeGreaterThan(phrases(t).length);
    // いちばん長いまとまりが、電話の幅の1行（17pxで約20字）に入る
    expect(Math.max(...phrases(t, true).map(p => p.length))).toBeLessThanOrEqual(14);
  });

  it('アドレスや型番のように、日本語の字が無い文は分けない', () => {
    expect(phrases('https://www.jgrants-portal.go.jp/')).toEqual(['https://www.jgrants-portal.go.jp/']);
    expect(phrases('IT-2026 A/B')).toEqual(['IT-2026 A/B']);
  });

  it('実際の制度の名前と対象の文は、どれも、電話の幅の1行に入るまとまりに分かれる', () => {
    const file = JSON.parse(readFileSync(new URL('../../../data/programs/curated.json', import.meta.url), 'utf8')) as { name: string; who: string; short?: { who?: string } }[];
    for (const p of file) {
      for (const [text, title] of [[p.name, true], [p.short?.who ?? p.who, false]] as const) {
        const longest = phrases(text, title).reduce((a, b) => (b.length > a.length ? b : a), '');
        expect(longest.length, `${longest} ← ${cut(text, title)}`).toBeLessThanOrEqual(17);
      }
    }
  });
});
