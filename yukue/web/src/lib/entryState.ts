/**
 * 履歴の項目（history.state）に、名前を付けた値を置く。
 * いくつもの仕組みが同じ state に書く（スクロールの名前 ykPos・事業と支出先の一覧の pjList・さがす画面の sxMore・「このサイトについて」の abOpen）ので、
 * 書くときは自分の値だけを足し、ほかの値は消さない。読むときは、形がちがう state（前の版が書いた・壊れた）を、値が無いものとして扱う。
 */

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** state に、名前の値を書き足したもの（ほかの値はそのまま残す。state が形のちがうものなら、その値だけ） */
export function withEntryValue(state: unknown, name: string, value: unknown): Record<string, unknown> {
  return { ...(isRecord(state) ? state : {}), [name]: value };
}

/** state の、名前の値。無い・形がちがうときは undefined */
export function entryValueOf(state: unknown, name: string): unknown {
  return isRecord(state) ? state[name] : undefined;
}

/** いまの履歴の項目の state（読めない環境では null） */
export function currentEntry(): unknown {
  try {
    return history.state as unknown;
  } catch {
    return null;
  }
}

/** いまの履歴の項目の state を書きかえる（履歴は積まない。to は、ほかの値を残した state を返す。書けない環境では何もしない） */
export function updateEntry(to: (state: unknown) => Record<string, unknown>): void {
  try {
    history.replaceState(to(history.state), '');
  } catch {
    /* 履歴に書けなくても、画面は使える（「戻る」で同じ所に戻せないだけ） */
  }
}
