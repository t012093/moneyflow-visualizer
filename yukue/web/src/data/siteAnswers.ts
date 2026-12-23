/**
 * サイトそのもの（このページ）が、いま答えるか。起動の画面の2回めの「もう一度読み込む」が、ページごと読み込み直す前に確かめる（App.tsx）。
 * 電波が弱い・Wi-Fi にはつながっているがその先へ出られないとき、ブラウザーは「つながっている」（navigator.onLine）と言うので、
 * それだけを見て読み込み直すと、サイトの知らせとボタンが消えて、ブラウザーの「ページを開けません」に変わってしまう。
 * 決まった時間で終わり、確かめられなかったとき（通信の失敗・時間切れ・サーバーの断り・つなぐ先を止めているページの中・ファイルとして
 * 開いたページ）は、どれも false。エラーは投げない
 */

/** 答えを待つ長さ（ms）。これより遅いなら、ページを読み込み直しても、長いあいだ白いまま待たせることになる */
export const SITE_ANSWER_MS = 5000;

/** いまのアドレス（# より後は除く）を取りに行って、答えたか。ブラウザーに残った古いページでは確かめない（no-store） */
export async function siteAnswers(href: string, get: typeof fetch = fetch, ms: number = SITE_ANSWER_MS): Promise<boolean> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>(done => {
    timer = setTimeout(() => done(false), ms);
  });
  const asked = (async () => {
    const res = await get(href.replace(/#.*$/, ''), { cache: 'no-store', signal: ctl.signal });
    return res.ok;
  })().catch(() => false);
  try {
    return await Promise.race([asked, late]);
  } finally {
    clearTimeout(timer);
    // 答えの頭（番号）だけを見れば足りる。中身を待たない・止まった通信を残さない
    ctl.abort();
  }
}
