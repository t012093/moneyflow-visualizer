import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NAV_FOOT } from '../content.ts';
import { SiteFoot } from './SiteFoot.tsx';

const html = (props: Parameters<typeof SiteFoot>[0]): string => renderToStaticMarkup(createElement(SiteFoot, props));
const text = (s: string): string => s.replace(/<[^>]+>/g, '');

describe('ページの終わり（SiteFoot）', () => {
  it('上のメニューに無い画面へのリンクが、どの画面にもある。いまの画面には印', () => {
    const out = html({ view: 'about' });
    for (const n of NAV_FOOT) expect(out).toContain(`>${n.label}</a>`);
    expect(out.match(/aria-current="page"/g)).toHaveLength(1);
    expect(out).toMatch(/<a href="#about" aria-current="page">/);
  });

  it('いつ集めた内容か・だれが決めるか・名前が仮であることを言う。読み込む前は、日時の文を出さない', () => {
    const out = text(html({ view: 'find', collectedAt: '2026-12-16T19:30:00Z', today: '2026-12-23' }));
    expect(out).toContain('動きと補助金は、12月17日（木）4:30に集めたものです。');
    // 1週間を過ぎたら、何日前かも
    expect(text(html({ view: 'find', collectedAt: '2026-12-16T19:30:00Z', today: '2026-12-25' }))).toContain('動きと補助金は、12月17日（木）4:30（8日前）に集めたものです。');
    expect(out).toContain('対象かどうかは、担当の窓口が決めます。');
    expect(out).toContain('「ゆくえ」は仮の名前です。');
    expect(text(html({ view: 'find' }))).not.toContain('集めたもの');
    expect(text(html({ view: 'find', collectedAt: null, today: '2026-12-23' }))).not.toContain('集めたもの');
  });

  it('ホームで出どころの節を前に置いたときは、同じことを2回言わない', () => {
    const out = html({ view: 'home', collectedAt: '2026-12-16T19:30:00Z', today: '2026-12-23', before: 'まえ', after: 'あと' });
    expect(out).not.toContain('foot-p');
    expect(text(out)).toMatch(/^まえ.*あと$/);
  });
});
