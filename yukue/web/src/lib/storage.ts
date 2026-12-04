/**
 * この端末への保存（localStorage）。キーは「yukue.*」。
 * 保存できない環境（保存を止める設定・プライベートウィンドウ・空きがない）でも、画面はそのまま動くようにする。
 * 書くときは、保存に届いたか（書いて、読み返して同じか）を返す。届かなかったときに、画面がそう言えるように（state/store.ts の unsaved）。
 */
const PREFIX = 'yukue.';

/** 読んだ結果。ok: false は、保存を読めない環境（読めなかったのか、無いのかが分からない） */
export type StorageRead = { ok: true; raw: string | null } | { ok: false };

export const storage = {
  get(key: string): unknown {
    try {
      const v = localStorage.getItem(PREFIX + key);
      return v == null ? null : (JSON.parse(v) as unknown);
    } catch {
      return null;
    }
  },
  /** 文字のまま読む。無ければ raw: null、読めない環境なら ok: false */
  read(key: string): StorageRead {
    try {
      return { ok: true, raw: localStorage.getItem(PREFIX + key) };
    } catch {
      return { ok: false };
    }
  },
  /** JSON にして書く。保存に届いたら true */
  set(key: string, value: unknown): boolean {
    let text: string;
    try {
      text = JSON.stringify(value);
    } catch {
      return false;
    }
    return storage.setRaw(key, text);
  },
  /** 消す。消せた（もともと無かったときも）なら true */
  del(key: string): boolean {
    try {
      localStorage.removeItem(PREFIX + key);
      return localStorage.getItem(PREFIX + key) === null;
    } catch {
      return false;
    }
  },
  /** JSON にしない素の文字列（「AIに聞く」を開いているかどうか） */
  getRaw(key: string): string | null {
    try {
      return localStorage.getItem(PREFIX + key);
    } catch {
      return null;
    }
  },
  /** 素の文字列を書く。書いて、読み返して同じなら true（保存を止める設定・空きがないときは false） */
  setRaw(key: string, value: string): boolean {
    try {
      localStorage.setItem(PREFIX + key, value);
      return localStorage.getItem(PREFIX + key) === value;
    } catch {
      return false;
    }
  },
  /** localStorage のキー（「yukue.profile」）から、このサイトのキー（「profile」）を取り出す。ほかのサイトのキーなら null */
  keyOf(full: string): string | null {
    return full.startsWith(PREFIX) ? full.slice(PREFIX.length) : null;
  }
};
