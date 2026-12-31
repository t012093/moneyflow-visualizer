import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { lineWords } from '../../lib/money/words.ts';
import { Say } from './Block.tsx';

const html = (text: string): string => renderToStaticMarkup(createElement(Say, null, text));
const held = (text: string): string[] => [...html(text).matchAll(/<span class="nb">([^<]*)<\/span>/g)].map(m => m[1] ?? '');
/** 折れ目 <wbr> で分けた、読む字の並び */
const pieces = (text: string): string[] =>
  html(text)
    .split('<wbr/>')
    .map(p => p.replace(/<[^>]+>/g, ''));

describe('お金の流れの文（Say）', () => {
  it('日付は、曜日まで1つのまとまり。金額・かっこ書きも、途中で折らない。読む字は変わらない', () => {
    const now = '6月5日に補正予算（+3.1兆円）が成立しました。令和8年度は、3月31日（水）に終わりました。';
    expect(held(now)).toEqual(['6月5日', '（+3.1兆円）', '3月31日（水）']);
    expect(html(now)).toContain('<ja-t><span class="nb">3月31日（水）</span>に</ja-t>');
    expect(held('令和8年度は、2027年3月31日（水）に終わりました。')).toEqual(['2027年3月31日（水）']);
    expect(held('国の予算の7.3%、1人あたり約7.3万円です。線1本が、およそ1兆円です。')).toEqual(['7.3%', '約7.3万円', '線1本', '1兆円']);
    expect(html(now).replace(/<[^>]+>/g, '')).toBe(now);
  });

  it('線の数の文：「点線2本が、」を「点」と「線2本が、」に分けない', () => {
    const say = pieces(lineWords({ unit: 1e4, lines: 39, parts: 7, beside: 2, dash: true }).join(''));
    expect(say).toEqual(expect.arrayContaining(['線1本が、', '線39本と', '点線2本が、']));
    expect(say.join('')).toBe('線1本が、およそ1兆円です。線39本と点線2本が、7つに分かれます。点線は、1兆円に満たないものです。');
  });

  it('金額・割合・短いかっこ書きは、途中で折らない', () => {
    const say = pieces('前年度の当初予算から2兆6,590億円の増（+2.0%）です。1人あたり約31.9万円です。');
    for (const word of ['2兆6,590億円', '（+2.0%）', '約31.9万円']) expect(say.some(p => p.includes(word)), word).toBe(true);
  });
});
