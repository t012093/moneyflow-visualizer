/**
 * データの JSON を人が書きまちがえたとき、場所を行で言う。
 * 使うのは、収集システム（collector/src/store.ts の readJson）と、画面のビルドの前の写し（web/scripts/sync-data.mjs）。
 * Node.js の知らせ（JSON.parse の message）は英語で、いちばん多い書きまちがい（最後の要素の後ろに残ったカンマ）では、場所を行で言わない。
 * そこで、JSON の決まりで読み直して、はじめに合わなくなる場所をさがす
 */
const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
const ATOM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
const SPACE = /[ \t\n\r]*/y;

/** はじめのまちがいの場所（0から数えた字の位置。終わりまで読んで足りなければ、文の長さ）。JSON として読めるなら -1 */
export function jsonErrorAt(text: string): number {
  let i = 0;
  const eat = (re: RegExp): boolean => {
    re.lastIndex = i;
    const m = re.exec(text);
    if (m) i += m[0].length;
    return !!m;
  };
  const group = (close: string, one: () => boolean): boolean => {
    i++;
    eat(SPACE);
    if (text[i] === close) return !!++i;
    for (;;) {
      if (!one()) return false;
      eat(SPACE);
      if (text[i] === close) return !!++i;
      if (text[i] !== ',') return false;
      i++;
    }
  };
  const pair = (): boolean => {
    eat(SPACE);
    if (!eat(STRING)) return false;
    eat(SPACE);
    if (text[i] !== ':') return false;
    i++;
    return value();
  };
  const value = (): boolean => {
    eat(SPACE);
    return text[i] === '{' ? group('}', pair) : text[i] === '[' ? group(']', value) : eat(STRING) || eat(ATOM);
  };
  if (!value()) return i;
  eat(SPACE);
  return i < text.length ? i : -1;
}

/** JSON として読めない文の、書きまちがいの場所を言う文 */
export function jsonTrouble(text: string): string {
  if (!text.trim()) return 'ファイルが空です';
  const at = jsonErrorAt(text);
  const line = text.slice(0, Math.max(at, 0)).split('\n').length;
  if (text.startsWith('\uFEFF')) return 'ファイルのはじめに、見えない字（BOM）があります。BOM の無い UTF-8 で保存してください';
  if (at >= text.length) return `終わり（${line}行め）まで読んでも、かっこか「"」が閉じていません`;
  const near = [...text.slice(at).split('\n')[0]!.trimEnd()].slice(0, 16).join('');
  return `${line}行めの「${near}」のところ。この行か、すぐ前の行の、カンマ・かっこ・「"」を確かめてください`;
}
