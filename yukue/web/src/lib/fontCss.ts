/**
 * 書体の CSS（@fontsource のパッケージ）を、サイトから配るのに要る分だけにする。ビルドのとき vite.config.ts が使う。
 *   ・形式は woff2 だけ（いまのブラウザーはどれも woff2 を読める。古い woff はビルドに入れない）
 *   ・キリル文字・ギリシャ文字・ベトナム語の範囲は外す（ゆくえの文は日本語と英数字。その文字が出たときは代わりの書体で出る）
 *   ・書体のファイルは、CSS の中に埋めこまない（isFontFile。埋めこむと、使わない範囲の分まで CSS といっしょに届く）
 *   ・@font-face を、文字の範囲ごとに並べかえる（interleaveFontFaces。同じ範囲の長い一覧がとなり合い、gzip で小さくなる）
 * 日本語の書体は、文字の範囲ごとに120ほどのファイルに分かれていて、ブラウザーはページに出てくる文字の分だけを取りに行く。
 * ビルドのときに VITE_YUKUE_FONTS=none とすると、書体をまったく配らない（bundlesFonts。置き場所のファイルの数に上限があるときなど）。
 */

/**
 * 書体を配るか。ビルドのときの VITE_YUKUE_FONTS が none（大文字・小文字と前後の空白は問わない）なら配らない。
 * そのときは書体のファイルも書体の CSS もビルドに入れず、画面は styles.css の代わりの書体（または置き場所のページが用意した書体）で出る。
 * 何も入れなければ（ふだんのビルド）配る。vite.config.ts が使い、結果を __YUKUE_FONTS__ として画面に渡す
 */
export function bundlesFonts(value: string | undefined): boolean {
  return (value ?? '').trim().toLowerCase() !== 'none';
}

/** 配らない文字の範囲（ファイル名の一部） */
const UNUSED_RANGE = /-(?:cyrillic|cyrillic-ext|greek|greek-ext|vietnamese)-\d{3}-(?:normal|italic)\./;

/** @fontsource の、太さごとの CSS か（例：…/@fontsource/zen-kaku-gothic-new/500.css） */
export function isFontsourceCss(id: string): boolean {
  return /[\\/]@fontsource[\\/][^\\/]+[\\/][^\\/]+\.css$/.test(id.split('?')[0] ?? '');
}

/** @font-face を、使う範囲の woff2 だけにする（前にある「この面の名前」の注記ごと外す） */
export function slimFontCss(css: string): string {
  return css.replace(/(?:\/\*[^*]*\*\/\s*)?@font-face\s*\{[^}]*\}\s*/g, block =>
    UNUSED_RANGE.test(block) ? '' : block.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, '')
  );
}

/** 書体のファイルか（ビルドで CSS に埋めこまず、ファイルのまま配る。vite.config.ts の assetsInlineLimit） */
export function isFontFile(path: string): boolean {
  return /\.(?:woff2?|ttf|otf)$/i.test(path.split('?')[0] ?? '');
}

/**
 * @font-face を、文字の範囲（unicode-range）ごとにまとめて並べかえる。範囲は、はじめに出てきた順。
 * 太さごとの CSS をつなげただけだと、同じ範囲の長い一覧（日本語の書体では1つ数KB）が、gzip の届く距離より離れてしまう。
 * となりに並べると、2つめからは前の一覧の写しとして小さくなる。@font-face は、どれも別々に効くので、順を変えても表示は変わらない。
 * @font-face のほかに中身のある CSS は、そのまま返す（書体だけの CSS にしか使わない）
 */
export function interleaveFontFaces(css: string): string {
  const faces = css.match(/@font-face\s*\{[^}]*\}/g);
  if (!faces) return css;
  if (css.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\//g, '').trim()) return css;
  const groups = new Map<string, string[]>();
  for (const face of faces) {
    const range = /unicode-range\s*:\s*([^;}]*)/.exec(face)?.[1]?.trim() ?? '';
    const list = groups.get(range);
    if (list) list.push(face);
    else groups.set(range, [face]);
  }
  return [...groups.values()].flat().join('\n') + '\n';
}
