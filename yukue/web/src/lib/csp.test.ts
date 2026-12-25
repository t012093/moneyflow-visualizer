import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SITE_TITLE } from '../content.ts';
import { apiBase } from './api.ts';
import { apiOrigin, bundlesCsp, contentSecurityPolicy, REFERRER_POLICY } from './csp.ts';

const rulesOf = (csp: string): Map<string, string[]> => new Map(csp.split(';').map(r => r.trim().split(/\s+/)).map(([k, ...v]) => [k ?? '', v]));

describe('contentSecurityPolicy', () => {
  it('スクリプトはこのサイトからだけ。その場で書いたスクリプトと eval は許さない', () => {
    const r = rulesOf(contentSecurityPolicy({ api: null, styleHashes: [] }));
    expect(r.get('script-src')).toEqual(["'self'"]);
    expect(r.get('default-src')).toEqual(["'self'"]);
    expect([...r.values()].flat()).not.toContain("'unsafe-eval'");
  });

  it('スタイル：ファイルと、index.html の <style>（ハッシュ）だけ。style の属性は許さない', () => {
    const r = rulesOf(contentSecurityPolicy({ api: null, styleHashes: ['abc='] }));
    expect(r.get('style-src')).toEqual(["'self'", "'sha256-abc='"]);
    // 画面の色や長さ（React の style）は要素の style に直接書かれ、この決まりにかからないので、属性を許す決まりは要らない。
    // 書かなければ、属性も style-src のとおり（差しこまれた文字の style の属性は効かない）
    expect(r.has('style-src-attr')).toBe(false);
    expect(r.has('style-src-elem')).toBe(false);
    expect([...r.values()].flat()).not.toContain("'unsafe-inline'");
    expect([...r.values()].flat()).not.toContain("'unsafe-hashes'");
  });

  it('つなぐ先は、このサイトと、ビルドのときに決めたAIのサーバーだけ', () => {
    expect(rulesOf(contentSecurityPolicy({ api: null, styleHashes: [] })).get('connect-src')).toEqual(["'self'"]);
    expect(rulesOf(contentSecurityPolicy({ api: 'https://ai.example.jp', styleHashes: [] })).get('connect-src')).toEqual(["'self'", 'https://ai.example.jp']);
  });

  it('プラグインは使わせない。<base> で参照先を変えさせない', () => {
    const r = rulesOf(contentSecurityPolicy({ api: null, styleHashes: [] }));
    expect(r.get('object-src')).toEqual(["'none'"]);
    expect(r.get('base-uri')).toEqual(["'none'"]);
  });

  it('外へのリンクに、どのページから来たかを送らない', () => {
    expect(REFERRER_POLICY).toBe('no-referrer');
  });
});

describe('apiOrigin（画面が使うAIのサーバーの場所と同じ決まり）', () => {
  const cases = [
    '',
    '  ',
    'https://ai.example.jp',
    'https://ai.example.jp/',
    'https://ai.example.jp/yukue/',
    'https://ai.example.jp:8443/x',
    'http://ai.example.jp',
    'http://localhost:8787',
    'http://127.0.0.1:4453/',
    'http://[::1]:8787',
    'https://u:p@ai.example.jp',
    'https://ai.example.jp/?a=1',
    'https://ai.example.jp/#x',
    'ftp://ai.example.jp',
    'not a url'
  ];
  it('lib/api.ts の apiBase が使える場所のときだけ、その origin を返す', () => {
    for (const c of cases) {
      const base = apiBase(c);
      expect(apiOrigin(c), c).toBe(base ? new URL(base).origin : null);
    }
    expect(apiOrigin('https://ai.example.jp/yukue/')).toBe('https://ai.example.jp');
    expect(apiOrigin(undefined)).toBeNull();
  });
});

describe('bundlesCsp（VITE_YUKUE_CSP）', () => {
  it('何も入れなければ入れる。none のときだけ入れない', () => {
    expect(bundlesCsp(undefined)).toBe(true);
    expect(bundlesCsp('')).toBe(true);
    expect(bundlesCsp(' None ')).toBe(false);
    expect(bundlesCsp('off')).toBe(true);
  });
});

describe('index.html', () => {
  const html = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8');

  it('スクリプトが届かないときのために、サイトの名前と、読み込み直すリンクを書いておく（画面ができたら置きかわる）', () => {
    const root = /<div id="root">([\s\S]*?)<\/div>\s*<noscript>/.exec(html)?.[1] ?? '';
    expect(root).toContain(SITE_TITLE);
    // 「?」付きのリンク：public/reload.js も届かないときは、ブラウザーに残った古いページではなく、置き場所から取り直す
    expect(root).toMatch(/<a href="\?" data-reload>読み込み直してください<\/a>/);
    expect(html).toContain('<noscript>');
  });

  it('読み込み直すリンクは、いまのアドレスのまま（# より後も）読み込み直す（小さな public/reload.js。画面のスクリプトを待たせない async）', () => {
    // vite-ignore：ビルドでまとめず、そのまま書き出す（まとめられないという警告も出さない）。ビルドは、この印だけを外す
    expect(html).toMatch(/<script src="\.\/reload\.js" async vite-ignore><\/script>/);
    const js = readFileSync(fileURLToPath(new URL('../../public/reload.js', import.meta.url)), 'utf8');
    expect(js).toContain("closest('a[data-reload]')");
    expect(js).toContain('location.reload()');
    expect(js).not.toMatch(/\bimport\b|\bexport\b/);
  });

  it('スクリプトを止めたブラウザーでは、待っている・読み込めていない、の文を出さない（noscript の中の <style>）', () => {
    expect(html).toMatch(/<noscript><style>\.boot-msg\{display:none\}<\/style><\/noscript>/);
  });

  it('その場で書いたスクリプトはない（<style> は、表示のものと、スクリプトを止めたときのものの2つ。ビルドがハッシュを決まりに入れる）', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)];
    expect(styles).toHaveLength(2);
    for (const st of styles) expect(createHash('sha256').update(st[1] ?? '').digest('base64')).toMatch(/^[A-Za-z0-9+/]{43}=$/);
  });
});
