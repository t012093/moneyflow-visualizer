/**
 * ビルドした画面に入れる、安全の決まり（Content-Security-Policy）と、リンク先に送るもの（referrer）。vite.config.ts が index.html の meta にする。
 * GitHub Pages のように、応答のヘッダーを決められない置き場所でも効くように meta で入れる（meta では効かない frame-ancestors などは書かない）。
 *   ・スクリプト・スタイル・書体・データは、このサイトからだけ（その場で書いたスクリプトは動かさない）
 *   ・つなぐ先は、このサイトと、ビルドのときに決めたAIのサーバー（VITE_YUKUE_API）だけ
 *   ・<style> は、index.html にあるもの（読み込めないときの表示）だけ（ハッシュで指定）。style の属性は許さない。
 *     画面が付ける色や長さ（React の style）は、要素の style（CSSOM）に直接書かれるので、この決まりにかからない。
 *     許すと、差しこまれた文字の中の style の属性まで効いてしまう（style-src-attr は書かず、style-src のとおりにする）
 *   ・プラグイン（object・embed）と、<base> での参照先の書きかえはさせない
 * 外へのリンクには、どのページから来たかを送らない（referrer: no-referrer）。
 * 開発サーバー（npm run dev）には入れない（開発サーバーは、その場で書いたスクリプトを差しこむため）。
 * VITE_YUKUE_CSP=none でビルドすると、Content-Security-Policy だけ入れない（その場で書いたスクリプトのある別のページの中で、画面を見せるときなど）。
 * 画面だけで決まりのファイルなので、node（vite.config.ts）からも読める（import.meta.env を使わない）。
 */

/** 外へのリンクと読み込みで、どのページから来たかを送らない */
export const REFERRER_POLICY = 'no-referrer';

/**
 * Content-Security-Policy を入れるか。ビルドのときの VITE_YUKUE_CSP が none（大文字・小文字と前後の空白は問わない）なら入れない。
 * 何も入れなければ（ふだんのビルド）入れる
 */
export function bundlesCsp(value: string | undefined): boolean {
  return (value ?? '').trim().toLowerCase() !== 'none';
}

/**
 * AIのサーバーの場所（VITE_YUKUE_API）の origin（「https://ai.example.jp」）。読めない・使えない場所なら null。
 * 画面が使う場所と同じ決まりで読む（lib/api.ts の apiBase：https。手元で試すときだけ localhost・127.0.0.1 の http。
 * ユーザー名・パスワード・? や # の付いたものは使わない）。テストで、apiBase と同じ答えになることを確かめる
 */
export function apiOrigin(raw: string | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return url.origin;
}

export interface CspInput {
  /** AIのサーバーの origin（apiOrigin）。無ければ、このサイトにだけつなぐ */
  api: string | null;
  /** index.html の <style> の中身の sha256（base64） */
  styleHashes: readonly string[];
}

/** Content-Security-Policy の文 */
export function contentSecurityPolicy({ api, styleHashes }: CspInput): string {
  const rules: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'"]],
    ['style-src', ["'self'", ...styleHashes.map(h => `'sha256-${h}'`)]],
    // 印（favicon）は index.html に data: で書いてある
    ['img-src', ["'self'", 'data:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...(api ? [api] : [])]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'none'"]],
    ['form-action', ["'self'"]]
  ];
  return rules.map(([name, list]) => `${name} ${list.join(' ')}`).join('; ');
}
