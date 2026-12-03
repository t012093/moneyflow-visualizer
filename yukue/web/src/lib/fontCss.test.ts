import { describe, expect, it } from 'vitest';
import { bundlesFonts, isFontsourceCss, slimFontCss } from './fontCss.ts';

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
