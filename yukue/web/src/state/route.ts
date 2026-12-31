/**
 * URL の # 以下の読み書き。
 * 形は「#画面」か「#画面/そのさき」。そのさき（arg）には、1件を指すIDや、さがす条件を入れる。
 *
 *   #project/001234            1つの事業
 *   #payee/7010005013337       1つの支出先（法人番号）
 *   #search/%E7%9C%81%E3%82%A8%E3%83%8D   さがすことば（encodeURIComponent したもの）
 *   #projects/q=...&m=m24      条件つきの一覧（URLSearchParams の形）
 *   #apply/jizoku-p/needs      申請の準備の、1つの段階（applyArg・applyArgOf。段階のない #apply/制度 も使える）
 *   #updates/list              全部の動きの一覧（#updates だけなら、決まったことと、これから変わることのページ）
 *   #updates/type=law&open=…   一覧の絞り込みと、開いている動き（updatesArg・updatesCondsOf。#updates/動き は1件の動き）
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

/** # 以下を、画面とそのさきに分ける。知らない画面はホーム（ホームの上に「その画面は無い」と1行出す：unknownView）。昔の #notes は「このサイトについて」 */
export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const cut = raw.indexOf('/');
  const name = cut < 0 ? raw : raw.slice(0, cut);
  if (name === 'notes') return { view: 'about', arg: '' };
  if (!(VIEWS as readonly string[]).includes(name)) return { view: 'home', arg: '' };
  return { view: name as ViewId, arg: cut < 0 ? '' : raw.slice(cut + 1) };
}

/**
 * # 以下が、知らない画面の名前を指しているとき、その名前（% の形は読める形にもどす）。知っている画面・空・昔の #notes なら null。
 * そのときはホームを出し、その上に「その画面は、このサイトにありません」と1行出す（App.tsx）。アドレスは書きかえない
 */
export function unknownView(hash: string): string | null {
  const raw = hash.replace(/^#/, '');
  const cut = raw.indexOf('/');
  const name = cut < 0 ? raw : raw.slice(0, cut);
  if (!name || name === 'notes' || (VIEWS as readonly string[]).includes(name)) return null;
  return argText(name);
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

/**
 * 申請の準備の段階の、アドレスでの名前（#apply/制度/段階）。並びは content.ts の ASTEPS と同じ
 * （0：対象を確かめる、1：書類をそろえる、2：下書きをつくる、3：提出する）
 */
export const APPLY_STEP_KEYS = ['check', 'needs', 'draft', 'submit'] as const;

/**
 * 申請の準備のアドレスの arg。段階（ASTEPS の番号）を渡せば「制度/段階」、渡さなければ制度だけ（#apply/制度。前からの形）。
 * 制度のIDは textArg で書くので、「/」は %2F になり、段階との区切りの「/」とまざらない
 */
export function applyArg(id: string, step: number | null = null): string {
  const key = step == null ? undefined : APPLY_STEP_KEYS[step];
  return key ? `${textArg(id)}/${key}` : textArg(id);
}

/**
 * 申請の準備のアドレスの arg を、制度のIDと段階（ASTEPS の番号）に分ける。段階が書いていない・知らない名前なら null
 * （どの段階を出すかは、ApplyView が決める）
 */
export function applyArgOf(arg: string): { id: string; step: number | null } {
  const cut = arg.indexOf('/');
  if (cut < 0) return { id: argText(arg), step: null };
  const step = (APPLY_STEP_KEYS as readonly string[]).indexOf(arg.slice(cut + 1));
  return { id: argText(arg.slice(0, cut)), step: step < 0 ? null : step };
}

/**
 * 申請の準備のアドレスの段階が、知らない名前のとき、その名前（% の形は読める形にもどす）。段階が書いていない・知っている名前なら null。
 * そのときは、ふだんの段階を出し、その上に「その段階はありません」と1行出す（ApplyView）
 */
export function applyStepText(arg: string): string | null {
  const cut = arg.indexOf('/');
  if (cut < 0) return null;
  const key = arg.slice(cut + 1);
  return (APPLY_STEP_KEYS as readonly string[]).includes(key) ? null : argText(key);
}

/** 名前つきの条件を arg にする。空の値は書かない。並びは渡した順 */
export function paramsArg(params: Readonly<Record<string, string | null | undefined>>): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) out.set(k, v);
  return out.toString();
}

/**
 * 政策の動きのアドレス（#updates/そのさき）は、4つ：
 *   #updates          何が、いつから、いくらから、いくらに変わるかのページ（components/updates/ChangesPage.tsx）
 *   #updates/list     全部の動きの一覧（components/updates/ListPage.tsx）。条件は無い
 *   #updates/条件     一覧を、条件で絞ったもの（下の UpdatesConds）
 *   #updates/動き     1件の動き（ホーム・さがす・AIの答えのリンク）。どちらのページで見せるかは state/updatesPage.ts が決める
 * 条件の形は、あるときだけ書く：
 *   type  種類（law など。すべてなら書かない）     theme  分野（すべてなら書かない）
 *   q     打ったことば                              all    1 なら「定例の発表も出す」
 *   open  開いている動きのID
 */
export interface UpdatesConds {
  type: string;
  theme: string;
  q: string;
  all: boolean;
  open: string;
}

/** 一覧の、条件の無いアドレスの arg（#updates/list）。動きのIDには「:」が入るので、重ならない（state/route.test.ts） */
export const UPDATES_LIST = 'list';

/** 条件の形に書く名前（この順に書く） */
export const UPDATES_KEYS = ['type', 'theme', 'q', 'all', 'open'] as const;

/**
 * #updates/そのさき を、一覧の条件として読む。list だけなら、条件なし。あとは「名前=値」を & でつないだもので、名前がどれも上の5つ
 * （同じ名前は1回まで）のときだけ。そうでなければ null（空、または1件の動きのID）。動きのIDに = は入らない（入っても、リンクは textArg で %3D になる）ので、
 * 1件の動きのアドレスを条件と読みちがえない（state/route.test.ts で、集めたすべての動きのIDで確かめる）
 */
export function updatesCondsOf(arg: string): UpdatesConds | null {
  if (!arg) return null;
  if (arg === UPDATES_LIST) return { type: '', theme: '', q: '', all: false, open: '' };
  const seen = new Set<string>();
  for (const part of arg.split('&')) {
    const cut = part.indexOf('=');
    const key = cut > 0 ? part.slice(0, cut) : '';
    if (!(UPDATES_KEYS as readonly string[]).includes(key) || seen.has(key)) return null;
    seen.add(key);
  }
  const p = argParams(arg);
  return { type: p.get('type') ?? '', theme: p.get('theme') ?? '', q: p.get('q') ?? '', all: p.get('all') === '1', open: p.get('open') ?? '' };
}

/** 一覧の条件を #updates/そのさき にする。空の条件は書かない（何も無ければ list：#updates/list）。ことばは、空白だけなら書かない */
export function updatesArg(c: Partial<UpdatesConds> = {}): string {
  return paramsArg({ type: c.type, theme: c.theme, q: c.q && c.q.trim() ? c.q : '', all: c.all ? '1' : '', open: c.open }) || UPDATES_LIST;
}
