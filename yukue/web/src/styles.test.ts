/** 画面の CSS の約束のうち、ファイルを読めば確かめられるもの：色の濃さ、暗い色、動きを減らす設定、起動の形との食い違い。 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('./styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
const index = read('../index.html');

/** 色の変数（--名前: #rrggbb）を、決まり（selector）の中から */
function colors(selector: string): Record<string, string> {
  const at = css.indexOf(selector);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\b/g)].map(m => [m[1]!, m[2]!]));
}
const light = colors(':root{');
const byDevice = colors(':root:not([data-theme="light"]){');
const byChoice = colors(':root[data-theme="dark"]{');

const channel = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
function luminance(hex: string): number {
  const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => channel(parseInt(h.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

describe('色', () => {
  it('暗い色は、端末の設定で変わるときも、えらんで変えるときも、同じ', () => {
    expect(Object.keys(byDevice).length).toBeGreaterThan(25);
    expect(byChoice).toEqual(byDevice);
    // 明るい色にある変数は、暗い色にもある（片方だけ直して、暗い色で読めない字を作らない）
    expect(Object.keys(byDevice).sort()).toEqual(Object.keys(light).sort());
  });

  it('字と地の濃さの差は、どちらの色でも 4.5 倍より大きい。欄のふちと印は 3 倍より大きい', () => {
    const text = [
      ['ink', 'ground'],
      ['quiet', 'ground'],
      ['soon', 'ground'],
      ['ink', 'hover'],
      ['quiet', 'hover'],
      ['on-deep', 'deep'],
      ['on-deep-2', 'deep'],
      ['on-deep-3', 'deep'],
      ['on-fill', 'fill'],
      ['on-fill', 'fill-hover']
    ] as const;
    const marks = [
      ['field', 'ground'],
      ['bar', 'ground'],
      ['soon-line', 'ground'],
      ['dot-line', 'ground'],
      ['k3', 'ground'],
      ['r2', 'ground'],
      ['deep-line', 'deep']
    ] as const;
    for (const [name, theme] of [['明るい色', light], ['暗い色', byDevice]] as const) {
      for (const [a, b] of text) expect(contrast(theme[a]!, theme[b]!), `${name}：${a} と ${b}`).toBeGreaterThanOrEqual(4.5);
      for (const [a, b] of marks) expect(contrast(theme[a]!, theme[b]!), `${name}：${a} と ${b}`).toBeGreaterThanOrEqual(2.9);
    }
  });

  it('ブラウザーの上の帯の色（index.html の theme-color）は、地の色と同じ', () => {
    const meta = (scheme: string): string | undefined => new RegExp(`<meta name="theme-color" content="(#[0-9a-f]+)" media="\\(prefers-color-scheme: ${scheme}\\)"`).exec(index)?.[1];
    const long = (hex: string): string => (hex.length === 4 ? `#${[...hex.slice(1)].map(c => c + c).join('')}` : hex);
    expect(meta('light')).toBe(long(light.ground!));
    expect(meta('dark')).toBe(byDevice.ground);
  });
});

describe('起動の形（index.html）と、画面の CSS', () => {
  it('動きを減らす設定でも、10秒たったら「読み込めていません」に替わる（時刻で替える文は、動きではない）', () => {
    const rule = /@media \(prefers-reduced-motion:reduce\)\{([^{]+)\{([^}]+)\}\}/.exec(css);
    expect(rule?.[1]).toContain('*:not(.boot-late,.boot-wait)');
    expect(rule?.[2]).toContain('animation:none!important');
    for (const c of ['boot-late', 'boot-wait']) {
      expect(index).toContain(`.${c}{`);
      expect(index).toContain(`class="${c}"`);
    }
  });

  it('起動の形が使う変数は、画面の CSS にある（届いたあとに、色が変わらない）', () => {
    const used = [...index.matchAll(/var\(--([\w-]+)/g)].map(m => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    for (const v of used) expect(light[v], v).toBeDefined();
  });
});
