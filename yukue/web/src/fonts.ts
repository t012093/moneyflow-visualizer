/**
 * 書体。どれもこのサイトから配る（ほかの会社のサーバーには取りに行かない。見る人の情報を外へ渡さないため）。
 * 読むのは、スタイル（styles.css と画面ごとの css）が使う太さだけ：
 *   IBM Plex Sans JP（本文） 400・500・600・700
 *   IBM Plex Mono（日付・数字の札） 400・500
 *   Zen Old Mincho（見出し・名前） 700・900
 * どれも SIL Open Font License 1.1 の書体（パッケージは @fontsource）。「このサイトについて」に名前と条件を出している。
 * 使わない形式（woff）と文字の範囲は、ビルドのときに外す（src/lib/fontCss.ts）。
 * 表示は待たせない（main.tsx があとから読む。font-display: swap。読み込むまでは、styles.css の代わりの書体で出る）。
 */
import '@fontsource/ibm-plex-sans-jp/400.css';
import '@fontsource/ibm-plex-sans-jp/500.css';
import '@fontsource/ibm-plex-sans-jp/600.css';
import '@fontsource/ibm-plex-sans-jp/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/zen-old-mincho/700.css';
import '@fontsource/zen-old-mincho/900.css';
