/**
 * 書体。どれもこのサイトから配る（ほかの会社のサーバーには取りに行かない。見る人の情報を外へ渡さないため）。
 * 読むのは、次の書体と太さだけ：
 *   IBM Plex Sans JP（本文） 400・600
 *   IBM Plex Mono（日付・数字の札） 400
 *   Zen Old Mincho（見出し・名前） 700
 * スタイルが指定するほかの太さは、ブラウザーが近い太さの書体で出す（Sans JP の 500 は 400、700 は 600。Mono の 500 は 400。Mincho の 900 は 700）。
 * 太さを1つ足すごとに、画面に出る文字の範囲のファイルを、その太さの分も取りに行く。ホーム・さがす・事業1件を電話の幅で測ると、
 * Sans JP の 700 と 500、Mono の 500、Mincho の 900 をやめ、CSS を小さくして、はじめて開いたときの書体の量は 1.17〜1.26MB から
 * 0.71〜0.74MB になった（どの画面も 1MB より少ない。測り方と値は README の「書体」）。
 * どれも SIL Open Font License 1.1 の書体（パッケージは @fontsource）。「このサイトについて」に名前と条件を出している。
 * 使わない形式（woff）と文字の範囲は外し、文字の範囲ごとのファイルは CSS に埋めこまない（src/lib/fontCss.ts、vite.config.ts）。
 * 読むのは、最初の画面が使えるようになり、データの読み込みが落ち着いてから（main.tsx・App.tsx。data/load.ts の whenDataQuiet）。
 * 書体が画面に要るデータと通信を取り合わないように。読み込むまでは styles.css の代わりの書体で出る（font-display: swap）。
 */
import '@fontsource/ibm-plex-sans-jp/400.css';
import '@fontsource/ibm-plex-sans-jp/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/zen-old-mincho/700.css';
