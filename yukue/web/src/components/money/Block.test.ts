import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Say } from './Block.tsx';

const html = (text: string): string => renderToStaticMarkup(createElement(Say, null, text));
const held = (text: string): string[] => [...html(text).matchAll(/<span class="nb">([^<]*)<\/span>/g)].map(m => m[1] ?? '');

describe('お金の流れの文（Say）', () => {
  it('日付は、曜日まで1つのまとまり。金額・かっこ書きも、途中で折らない。読む字は変わらない', () => {
    const now = '6月5日に補正予算（+3.1兆円）が成立しました。令和8年度は、3月31日（水）に終わりました。';
    expect(held(now)).toEqual(['6月5日', '（+3.1兆円）', '3月31日（水）']);
    expect(html(now)).toContain('<ja-t><span class="nb">3月31日（水）</span>に</ja-t>');
    expect(held('令和8年度は、2027年3月31日（水）に終わりました。')).toEqual(['2027年3月31日（水）']);
    expect(held('国の予算の7.3%、1人あたり約7.3万円です。線1本が、およそ1兆円です。')).toEqual(['7.3%', '約7.3万円', '線1本', '1兆円']);
    expect(html(now).replace(/<[^>]+>/g, '')).toBe(now);
  });
});
