import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiteOperator } from './SiteOperator.tsx';

const html = (props: { operator?: string | null; contact?: string | null }): string => renderToStaticMarkup(createElement(SiteOperator, props));
const plain = (s: string): string => s.replace(/<[^>]+>/g, '');

describe('運営する人と連絡先（「このサイトについて」）', () => {
  it('入れていなければ、何も出さない', () => {
    expect(html({ operator: null, contact: null })).toBe('');
    // 設定の無いビルド（テストもそう）では、既定の値も「無い」
    expect(html({})).toBe('');
  });

  it('名前と、連絡先のページへのリンク（新しいタブで開く）', () => {
    const both = html({ operator: 'お金の流れ編集室', contact: 'https://example.org/contact' });
    expect(plain(both)).toBe('運営：お金の流れ編集室運営への連絡・まちがいの知らせ（新しいタブで開きます）');
    expect(both).toContain('href="https://example.org/contact" target="_blank" rel="noopener"');
  });

  it('片方だけなら、あるほうだけを出す', () => {
    expect(plain(html({ operator: 'お金の流れ編集室', contact: null }))).toBe('運営：お金の流れ編集室');
    expect(plain(html({ operator: null, contact: 'https://example.org/contact' }))).toBe('運営への連絡・まちがいの知らせ（新しいタブで開きます）');
  });
});
