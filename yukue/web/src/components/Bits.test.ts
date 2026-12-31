import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NEW_TAB, NewTab, OfficialLink, SrcLink, SrcLinks } from './Bits.tsx';
import * as Rs from './RsBits.tsx';

/** 読み上げで聞こえる文（タグを外したもの。見えない一言 .sr も入る） */
const spoken = (html: string): string => html.replace(/<[^>]+>/g, '');

describe('出典のリンク（SrcLink）は、新しいタブで開くことを自分で言う', () => {
  it('名前のあとに、外向きの矢印と、読み上げだけの「（新しいタブで開きます）」。新しいタブで開き、開いた先に元のページを渡さない', () => {
    const html = renderToStaticMarkup(createElement(SrcLink, { link: { name: '財務省', url: 'https://www.mof.go.jp/a.pdf' } }));
    expect(html).toMatch(/^<a class="srcl" href="https:\/\/www\.mof\.go\.jp\/a\.pdf" target="_blank" rel="noopener">財<ja-t>務省<svg[^>]*>.*<\/svg><\/ja-t><span class="sr">（新しいタブで開きます）<\/span><\/a>$/);
    expect(spoken(html)).toBe(`財務省${NEW_TAB}`);
  });

  it('長い名前は、文節で折れる（「令和」と「８年度」を分けない）。字はそのまま', () => {
    const name = '財務省「令和８年度予算及び財政投融資計画の説明」';
    for (const Link of [SrcLink, OfficialLink]) {
      const html = renderToStaticMarkup(createElement(Link, { link: { name, url: 'https://www.mof.go.jp/a.pdf' } }));
      expect(spoken(html)).toBe(name + NEW_TAB);
      const parts = html.replace(/<\/?ja-t>/g, '').split('<wbr/>');
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.some(p => p.includes('令和８年度'))).toBe(true);
    }
  });

  it('一言は1回だけ（並べたリンクのどれも、1回ずつ）', () => {
    const html = renderToStaticMarkup(
      createElement(SrcLinks, {
        links: [
          { name: '発表', url: 'https://www.example.go.jp/1' },
          { name: '資料', url: 'https://www.example.go.jp/2' }
        ]
      })
    );
    const links = html.split('</a>').filter(Boolean);
    expect(links).toHaveLength(2);
    for (const a of links) expect(spoken(a).split(NEW_TAB)).toHaveLength(2);
  });

  it('https でないリンク・アドレスの無いリンクは出さない（一言だけが残ることもない）', () => {
    for (const url of ['http://example.go.jp/', 'javascript:alert(1)', '', null, undefined]) {
      expect(renderToStaticMarkup(createElement(SrcLink, { link: { name: 'x', url } })), String(url)).toBe('');
    }
    expect(renderToStaticMarkup(createElement(SrcLinks, { links: [{ name: 'x', url: 'http://example.go.jp/' }] }))).toBe('');
  });

  it('一言はどの画面も同じ1つ：事業・支出先の画面が読み込む一言（RsBits）も、これと同じもの', () => {
    expect(NEW_TAB).toBe('（新しいタブで開きます）');
    expect(renderToStaticMarkup(createElement(NewTab))).toBe(`<span class="sr">${NEW_TAB}</span>`);
    expect(Rs.NEW_TAB).toBe(NEW_TAB);
    expect(Rs.NewTab).toBe(NewTab);
  });
});
