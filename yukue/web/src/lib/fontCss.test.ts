import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { bundlesFonts, interleaveFontFaces, isFontFile, isFontsourceCss, slimFontCss } from './fontCss.ts';

const face = (name: string, weight = 400): string => `/* ${name}-${weight}-normal */
@font-face {
  font-family: 'IBM Plex Mono';
  font-style: normal;
  font-display: swap;
  font-weight: ${weight};
  src: url(./files/${name}-${weight}-normal.woff2) format('woff2'), url(./files/${name}-${weight}-normal.woff) format('woff');
  unicode-range: U+0000-00FF;
}

`;

describe('isFontsourceCss', () => {
  it('@fontsource の太さごとの CSS だけを対象にする', () => {
    expect(isFontsourceCss('/w/node_modules/@fontsource/ibm-plex-sans-jp/400.css')).toBe(true);
    expect(isFontsourceCss('C:\\w\\node_modules\\@fontsource\\zen-old-mincho\\900.css?direct')).toBe(true);
    expect(isFontsourceCss('/w/node_modules/@fontsource/ibm-plex-mono/files/x.woff2')).toBe(false);
    expect(isFontsourceCss('/w/src/styles.css')).toBe(false);
    expect(isFontsourceCss('/w/node_modules/other/400.css')).toBe(false);
  });
});

describe('slimFontCss', () => {
  const css =
    face('ibm-plex-mono-cyrillic-ext') +
    face('ibm-plex-mono-cyrillic') +
    face('ibm-plex-mono-vietnamese') +
    face('zen-old-mincho-greek', 700) +
    face('ibm-plex-mono-latin-ext') +
    face('ibm-plex-mono-latin') +
    face('ibm-plex-sans-jp-119', 600);
  const out = slimFontCss(css);

  it('キリル・ギリシャ・ベトナム語の範囲を、注記ごと外す', () => {
    expect(out).not.toMatch(/cyrillic|greek|vietnamese/);
    expect(out.match(/@font-face/g)).toHaveLength(3);
  });

  it('woff を外し、woff2 と表示の指定（swap）は残す', () => {
    expect(out).not.toMatch(/\.woff\)/);
    expect(out.match(/\.woff2\) format\('woff2'\);/g)).toHaveLength(3);
    expect(out.match(/font-display: swap;/g)).toHaveLength(3);
    expect(out).toContain('/* ibm-plex-sans-jp-119-600-normal */');
    expect(out).toContain('unicode-range: U+0000-00FF;');
  });

  it('@font-face のない CSS は、そのまま', () => {
    expect(slimFontCss('.a{color:red}')).toBe('.a{color:red}');
  });
});

describe('bundlesFonts（VITE_YUKUE_FONTS）', () => {
  it('何も入れなければ、書体を配る', () => {
    expect(bundlesFonts(undefined)).toBe(true);
    expect(bundlesFonts('')).toBe(true);
  });

  it('none のときだけ配らない（大文字・小文字と前後の空白は問わない）', () => {
    expect(bundlesFonts('none')).toBe(false);
    expect(bundlesFonts(' NONE ')).toBe(false);
    expect(bundlesFonts('None')).toBe(false);
  });

  it('ほかの値は、ふだんどおり配る', () => {
    expect(bundlesFonts('self')).toBe(true);
    expect(bundlesFonts('0')).toBe(true);
    expect(bundlesFonts('nonee')).toBe(true);
  });
});

describe('isFontFile（書体のファイルは CSS に埋めこまない）', () => {
  it('書体のファイルだけ', () => {
    expect(isFontFile('/w/node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2')).toBe(true);
    expect(isFontFile('/w/x.woff?v=1')).toBe(true);
    expect(isFontFile('/w/src/icon.svg')).toBe(false);
    expect(isFontFile('/w/src/styles.css')).toBe(false);
  });
});

describe('interleaveFontFaces', () => {
  const f = (w: number, range: string): string => `@font-face{font-family:A;font-weight:${w};src:url(./a-${range}-${w}.woff2)format("woff2");unicode-range:${range}}`;

  it('同じ文字の範囲の @font-face を、となりに並べる（範囲ははじめに出てきた順）。1つも落とさない', () => {
    const css = [f(400, 'U+1'), f(400, 'U+2'), f(400, 'U+3'), f(700, 'U+1'), f(700, 'U+2'), f(700, 'U+3')].join('\n');
    const out = interleaveFontFaces(css);
    expect(out.match(/@font-face/g)).toHaveLength(6);
    expect([...out.matchAll(/url\(\.\/a-([^)]*)\.woff2\)/g)].map(m => m[1])).toEqual(['U+1-400', 'U+1-700', 'U+2-400', 'U+2-700', 'U+3-400', 'U+3-700']);
  });

  it('@font-face のほかに中身のある CSS は、そのまま', () => {
    const css = `.a{color:red}${f(400, 'U+1')}`;
    expect(interleaveFontFaces(css)).toBe(css);
    expect(interleaveFontFaces('.a{color:red}')).toBe('.a{color:red}');
  });

  it('実際の書体の CSS（日本語の書体2つの太さ）で、gzip が小さくなる', () => {
    const read = (p: string): string => slimFontCss(readFileSync(fileURLToPath(new URL(`../../node_modules/@fontsource/${p}`, import.meta.url)), 'utf8'));
    const joined = read('ibm-plex-sans-jp/400.css') + read('ibm-plex-sans-jp/700.css');
    const out = interleaveFontFaces(joined);
    expect(out.match(/@font-face/g)?.length).toBe(joined.match(/@font-face/g)?.length);
    expect(gzipSync(out).length).toBeLessThan(gzipSync(joined).length * 0.7);
  });
});
