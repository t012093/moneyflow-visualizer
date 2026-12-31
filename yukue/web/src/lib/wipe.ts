/**
 * マイページの「すべて消す」：このサイトがこのブラウザーに保存したもの（localStorage の「yukue.」で始まるキー）を、すべて消す。
 * 設定（profile）・申請の準備の記録（apps）・ウォッチ（watch）・「AIに聞く」を開いていたか（dock）と、前の版が残したもの（login など）。
 * 画面の色（明るい・暗い）は、ブラウザーの設定に従っていて、このサイトは保存していない。
 */
const PREFIX = 'yukue.';

/** 消すものの説明（画面に出す。lib/storage.ts のキーと合わせる。やりとりは保存していないが、開いているあいだは画面に残るので、いっしょに消す：chat/controller.ts の reset） */
export const WIPE_NOTE = '設定・ウォッチ・申請の準備の記録・「AIに聞く」のやりとりと、「AIに聞く」を開いていたかどうか。このサイトがこのブラウザーに保存したものは、ほかにありません。';

/** 「yukue.」で始まるキーをすべて消し、消したキー（「yukue.」を除いた名前）を返す。保存を使えないブラウザーでは何もしない */
export function wipeSiteKeys(ls?: Storage): string[] {
  let st: Storage;
  try {
    st = ls ?? localStorage;
  } catch {
    return [];
  }
  const keys: string[] = [];
  try {
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) st.removeItem(k);
  } catch {
    return [];
  }
  return keys.map(k => k.slice(PREFIX.length));
}
