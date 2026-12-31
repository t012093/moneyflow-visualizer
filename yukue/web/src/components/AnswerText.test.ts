import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HELPLINES, helplineText } from '../../../shared/helplines.ts';
import { answerBlocks } from '../lib/answerLines.ts';
import { telHref } from '../lib/phones.ts';
import { AnswerText } from './AnswerText.tsx';

const html = (text: string): string => renderToStaticMarkup(createElement(AnswerText, { text }));
/** 読む字だけ（改行の字も、そのまま） */
const read = (s: string): string => s.replace(/<[^>]+>/g, '').replaceAll('&quot;', '"').replaceAll('&#x27;', "'");
const count = (s: string, re: RegExp): number => [...s.matchAll(re)].length;

const TWO = '仕事を辞めたときの制度は、2件です。\n・求職者支援制度：月10万円\n　使える人：雇用保険を受けられない人\n・住居確保給付金：家賃の額\n　使える人：離職した人\n条件は、公式ページで確かめてください。';

describe('「AIに聞く」の答えの文', () => {
  it('続く「・」の行は1つの一覧。空きで始まる行は、上の1件の続き。前とあとの文は、一覧の外', () => {
    const b = answerBlocks(TWO);
    expect(b.map(x => x.kind)).toEqual(['line', 'list', 'line']);
    expect(b[1]!.kind === 'list' && b[1]!.items.map(i => i.map(l => l.mark + l.text))).toEqual([
      ['・求職者支援制度：月10万円', '　使える人：雇用保険を受けられない人'],
      ['・住居確保給付金：家賃の額', '　使える人：離職した人']
    ]);
    const out = html(TWO);
    expect(count(out, /<ul role="list">/g)).toBe(1);
    expect(count(out, /<li>/g)).toBe(2);
  });

  it('読む字・コピーする字は、改行も印も、もとの文のまま（空の行・AIの書き方も）', () => {
    for (const t of [TWO, '一覧の無い文です。', '1行目です。\n\n空の行のあとです。', '・はじめから一覧\n・2つめ', 'まとめ：\n- 1つめ  の動き\n- 2つめの動き\n\n1. はじめに\n2. つぎに\n  くわしい話', '', '・'])
      expect(read(html(t)), t).toBe(t);
  });

  it('空の行は、低い1行（段落のあいだ）。終わりの空の行は出さない（届いているあいだも、答えの下に穴をあけない）', () => {
    expect(count(html('甲です。\n\n乙です。'), /<div class="bub-l bub-e"><br\/><\/div>/g)).toBe(1);
    for (const t of ['甲です。\n', '甲です。\n\n', '甲です。\n 　\n']) expect(html(t), JSON.stringify(t)).toBe(html('甲です。'));
  });

  it('AIの「- 」「1. 」も一覧。小数・日付・ただの空きで始まる行は、一覧にしない', () => {
    expect(answerBlocks('- 甲\n- 乙').map(b => b.kind)).toEqual(['list']);
    expect(answerBlocks('1. 甲\n2. 乙').map(b => b.kind)).toEqual(['list']);
    for (const s of ['1.5兆円です。', '12.15 に成立しました。', '-3.2％です。', '　続きではない行', '3. ']) expect(answerBlocks(s).map(b => b.kind), s).toEqual(['line']);
    // 空の行をはさむと、別の一覧
    expect(answerBlocks('- 甲\n\n- 乙').map(b => b.kind)).toEqual(['list', 'line', 'list']);
  });

  it('少しずつ届くあいだ：前の行の形は、あとの行が届いても変わらない', () => {
    // 印だけが先に届いても、もう1件の形（字が届いたときに、行が動かない）
    for (const m of ['・', '-', '- ']) expect(answerBlocks(m).map(b => b.kind), m).toEqual(['list']);
    const at = TWO.indexOf('　使える人');
    for (let i = at; i <= TWO.length; i += 3) {
      const b = answerBlocks(TWO.slice(0, i));
      expect(b[0]).toEqual(answerBlocks(TWO)[0]);
      expect(b[1]!.kind).toBe('list');
      expect(b[1]!.kind === 'list' && b[1]!.items[0]![0]).toEqual({ mark: '・', text: '求職者支援制度：月10万円' });
    }
  });

  it('相談先の番号は、押すと電話をかけられる。読む字・コピーする字は、もとの文のまま。ほかの番号は、字のまま', () => {
    for (const t of Object.values(HELPLINES)) {
      const text = [t.lead, ...t.lines.map(h => `・${helplineText(h)}`), ...t.more].join('\n');
      const out = html(text);
      expect(read(out), t.about).toBe(text);
      for (const h of t.lines) expect(out, h.name).toContain(`<a class="bub-tel" href="${telHref(h.tel)}" aria-label="${h.tel} に電話をかける">${h.tel}</a>`);
    }
    expect(html('いますぐ警察官に来てほしいときは、110番に電話してください。')).toMatch(/<a class="bub-tel" href="tel:110"[^>]*>110番<\/a>に/);
    for (const t of [TWO, '電話は 03-1234-5678 です。', '事業は189件です。']) expect(html(t), t).not.toContain('<a');
  });

  it('どの行も文節の切れ目でだけ折る（折れ目 <wbr>）。字は、字のまま出す', () => {
    expect(html('・雇用保険を受けられない人が使える制度です')).toMatch(/<span class="bub-m">・<\/span>[^<]+<wbr\/>/);
    expect(html('<b>太字</b>')).not.toContain('<b>');
  });
});
