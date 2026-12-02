import type { Page, PoliteClient } from '../http.ts';

/** ページを取る口。PoliteClient そのものか、それを包んだ PageCache */
export type PageGetter = Pick<PoliteClient, 'get'>;
type GetOptions = Parameters<PoliteClient['get']>[1];

/**
 * 1回の実行の中で、同じページを二度取りに行かないための入れ物。
 * 資料を集める段とAIによる整形の段は、同じ発表ページを読むので、これを共有する。
 * いつも本文を受け取る形（条件付きでない取得）で取る。前回から変わっていなくても、本文が要るため。
 */
export class PageCache implements PageGetter {
  private readonly http: PageGetter;
  private readonly pages = new Map<string, Promise<Page>>();

  constructor(http: PageGetter) {
    this.http = http;
  }

  get(url: string, opts: GetOptions = {}): Promise<Page> {
    const key = `${opts.binary ? 'bin' : 'text'} ${url}`;
    let p = this.pages.get(key);
    if (!p) {
      p = this.http.get(url, { ...opts, conditional: false });
      this.pages.set(key, p);
    }
    return p;
  }
}

/**
 * 国の機関のサイト（go.jp）の https のURLか。資料のリンクは外から来た値なので、取りに行くのはこれに限る。
 * enrich.ts の isReadablePage と同じ考え方で、PDF なども含める。
 */
export function isGovUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.port && /(^|\.)go\.jp$/.test(u.hostname);
  } catch {
    return false;
  }
}
