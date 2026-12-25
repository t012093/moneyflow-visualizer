import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITE_TITLE } from '../content.ts';
import { contactUrl, operatorName } from './site.ts';
import { OPERATOR_MAX } from './siteSettings.ts';

describe('運営する人の名前（VITE_YUKUE_OPERATOR）', () => {
  it('前後の空白を落として、そのまま出す', () => {
    expect(operatorName('お金の流れ編集室')).toBe('お金の流れ編集室');
    expect(operatorName('  Yukue Lab ')).toBe('Yukue Lab');
  });
  it('入れていない・空・改行のある・長すぎるものは出さない', () => {
    for (const raw of [undefined, '', '   ', 'お金の流れ\n編集室', 'あ'.repeat(OPERATOR_MAX + 1)]) expect(operatorName(raw)).toBeNull();
    expect(operatorName('あ'.repeat(OPERATOR_MAX))).toHaveLength(OPERATOR_MAX);
  });
});

describe('連絡先のページ（VITE_YUKUE_CONTACT_URL）', () => {
  it('https の URL だけを受け付ける', () => {
    expect(contactUrl('https://example.org/contact')).toBe('https://example.org/contact');
    expect(contactUrl(' https://example.org/form?from=yukue#top ')).toBe('https://example.org/form?from=yukue#top');
  });
  it('入れていない・URL でない・https でない・合言葉の入ったものは出さない', () => {
    for (const raw of [undefined, '', '  ', 'example.org/contact', 'http://example.org/contact', 'mailto:someone@example.org', 'javascript:alert(1)', 'https://user:pass@example.org/'])
      expect(contactUrl(raw)).toBeNull();
  });
});

describe('仮の名前', () => {
  const yukue = new URL('../../../', import.meta.url);
  const read = (f: string): string => readFileSync(new URL(f, yukue), 'utf8');
  /** 注記を外した中身（注記は画面に出ない。名前を決めたあとも、そのままでよい） */
  const code = (f: string): string => read(f).replace(/<!--[\s\S]*?-->|(?<![\w*'"`/.])\/\*[\s\S]*?\*\/|(?<![:'"`\\])\/\/.*$/gm, '');
  it('じかに書いてあるのは、shared/site.ts と web/index.html だけ（ほかは、どれも shared/site.ts から取る。名前を決めたあとは、どこにも残らない）', () => {
    const files = ['web/index.html', 'web/vite.config.ts'];
    for (const dir of ['shared', 'web/src', 'web/scripts', 'web/public', 'server/src', 'server/test', 'collector/src', 'collector/test']) {
      for (const f of readdirSync(new URL(`${dir}/`, yukue), { recursive: true, encoding: 'utf8' })) if (/\.(?:tsx?|c?js|html|css)$/.test(f)) files.push(`${dir}/${f}`);
    }
    expect(files.length).toBeGreaterThan(200);
    // 「お金のゆくえ」「国のお金の、〈改行〉ゆくえ。」のような、ことばとしての「ゆくえ」は、サイトの名前ではない
    const named = files.filter(f => /(?<!の、?(?:\s|<br \/>)*)ゆくえ/.test(code(f)));
    expect(named.filter(f => !['shared/site.ts', 'web/index.html', 'web/src/lib/site.test.ts'].includes(f))).toEqual([]);
  });
});

describe('index.html の題と説明', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const meta = (key: string): string | undefined => new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`).exec(html)?.[1];
  it('題は、画面の名前（SITE_TITLE）と同じ。画面ができるまでの表示も', () => {
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toBe(SITE_TITLE);
    expect(/<p class="boot-name">([^<]*)<\/p>/.exec(html)?.[1]).toBe(SITE_TITLE);
  });
  it('リンクを送ったときの札（og:title・og:description）は、題と説明と同じ文', () => {
    expect(meta('og:title')).toBe(SITE_TITLE);
    expect(meta('description')).toBeTruthy();
    expect(meta('og:description')).toBe(meta('description'));
  });
});
