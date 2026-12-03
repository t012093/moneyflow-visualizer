/**
 * 書体の CSS（@fontsource のパッケージ）を、サイトから配るのに要る分だけにする。ビルドのとき vite.config.ts が使う。
 *   ・形式は woff2 だけ（いまのブラウザーはどれも woff2 を読める。古い woff はビルドに入れない）
 *   ・キリル文字・ギリシャ文字・ベトナム語の範囲は外す（ゆくえの文は日本語と英数字。その文字が出たときは代わりの書体で出る）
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

/** @fontsource の、太さごとの CSS か（例：…/@fontsource/ibm-plex-sans-jp/400.css） */
export function isFontsourceCss(id: string): boolean {
  return /[\\/]@fontsource[\\/][^\\/]+[\\/][^\\/]+\.css$/.test(id.split('?')[0] ?? '');
}

/** @font-face を、使う範囲の woff2 だけにする（前にある「この面の名前」の注記ごと外す） */
export function slimFontCss(css: string): string {
  return css.replace(/(?:\/\*[^*]*\*\/\s*)?@font-face\s*\{[^}]*\}\s*/g, block =>
    UNUSED_RANGE.test(block) ? '' : block.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, '')
  );
}
