/**
 * URL の # 以下の読み書き。
 * 形は「#画面」か「#画面/そのさき」。そのさき（arg）には、1件を指すIDや、さがす条件を入れる。
 *
 *   #project/001234            1つの事業
 *   #payee/7010005013337       1つの支出先（法人番号）
 *   #search/%E7%9C%81%E3%82%A8%E3%83%8D   さがすことば（encodeURIComponent したもの）
 *   #projects/q=...&m=m24      条件つきの一覧（URLSearchParams の形）
 *
 * arg は、URL に書かれたままの文字列で持つ（% の形のまま）。読むときは argText / argParams を、
 * 作るときは textArg / paramsArg を使う。こうしておくと、条件の中に & や = が入っても壊れない。
 */
import { VIEWS, type ViewId } from '../content.ts';

export interface Route {
  view: ViewId;
  /** 「/」よりあと。なければ空文字。URL に書かれたまま（% の形のまま） */
  arg: string;
}

/** # 以下を、画面とそのさきに分ける。知らない画面はホーム。昔の #notes は「このサイトについて」 */
export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const cut = raw.indexOf('/');
  const name = cut < 0 ? raw : raw.slice(0, cut);
  if (name === 'notes') return { view: 'about', arg: '' };
  if (!(VIEWS as readonly string[]).includes(name)) return { view: 'home', arg: '' };
  return { view: name as ViewId, arg: cut < 0 ? '' : raw.slice(cut + 1) };
}

/** リンクの href に入れる形（先頭の # つき） */
export function routeHref(view: ViewId, arg = ''): string {
  return '#' + routePath(view, arg);
}

/** # を除いた形 */
export function routePath(view: ViewId, arg = ''): string {
  return arg ? `${view}/${arg}` : view;
}

/** arg を、1つの文字列（IDやことば）として読む。% の形が壊れているときは、そのまま返す */
export function argText(arg: string): string {
  try {
    return decodeURIComponent(arg);
  } catch {
    return arg;
  }
}

/** 1つの文字列を arg にする */
export function textArg(text: string): string {
  return encodeURIComponent(text);
}

/** arg を、名前つきの条件として読む（q=...&m=...） */
export function argParams(arg: string): URLSearchParams {
  return new URLSearchParams(arg);
}

/** 名前つきの条件を arg にする。空の値は書かない。並びは渡した順 */
export function paramsArg(params: Readonly<Record<string, string | null | undefined>>): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) out.set(k, v);
  return out.toString();
}
