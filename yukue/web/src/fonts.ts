/**
 * 書体。どれもこのサイトから配る（ほかの会社のサーバーには取りに行かない。見る人の情報を外へ渡さないため）。
 * 読むのは、次の書体と太さだけ：
 *   Zen Kaku Gothic New（文） 500・700
 *   Outfit（数字。styles.css の .n） 200・300・400
 * 文は 500 がふつうの太さで、強めるのは 700 だけ（ほかの太さを指定しない。足すと、画面に出る文字の範囲のファイルを、その太さの分も取りに行く）。
 * 数字は、ごく大きいものに 200、大きいものに 300、小さい印の中に 400。日本語の書体は、文字の範囲ごとに120ほどのファイルに分かれていて、
 * ブラウザーは画面に出てくる文字の分だけを取りに行く。はじめて開いたときの量の測り方と値は README の「書体」。
 * どれも SIL Open Font License 1.1 の書体（パッケージは @fontsource）。「このサイトについて」に名前と条件を出している。
 * 使わない形式（woff）と文字の範囲は外し、文字の範囲ごとのファイルは CSS に埋めこまない（src/lib/fontCss.ts、vite.config.ts）。
 * 読むのは、最初の画面が使えるようになり、データの読み込みが落ち着いてから（main.tsx・App.tsx。data/load.ts の whenDataQuiet）。
 * 書体が画面に要るデータと通信を取り合わないように。読み込むまでは styles.css の代わりの書体で出る（font-display: swap）。
 */
import '@fontsource/zen-kaku-gothic-new/500.css';
import '@fontsource/zen-kaku-gothic-new/700.css';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
