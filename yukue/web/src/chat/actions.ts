/**
 * 答えに付いてきた操作（ViewAction）で画面を動かし、ウォッチの書きかえ（ChatEffect）を行う。
 * サーバーから届いた操作は、readChatAction で形を確かめてから使う。
 */
import type { ActionLabelRule, ChatAction, ChatActionKind, ChatViewId } from '../../../shared/chat.ts';
import type { FileStatus, OptionalKey } from '../data/load.ts';
import { DATA_NAMES } from '../lib/about.ts';
import { projectsArg } from '../lib/projects.ts';
import { plainSearchArg } from '../lib/search/arg.ts';
import { textArg } from '../state/route.ts';
import type { AppStore } from '../state/store.ts';
import { asViewAction, type ChatEffect, type ReplyAction, type ViewAction } from './types.ts';

/**
 * 申請の準備の画面を開く。聞いただけで申請を始めたことにはしない（記録は、読む人が画面で「申請の準備をする」を押すか、何かを書きかえたときに作る）。
 * もうその制度の申請の準備にいれば（どの段階でも）、動かさない
 */
function openApply(store: AppStore, id: string): void {
  const st = store.getState();
  if (st.view === 'apply' && st.applyId === id) return;
  store.openApply(id);
}

export function runViewAction(store: AppStore, action: ViewAction): void {
  switch (action.kind) {
    case 'flow':
      // 使いみちのページには内訳も並ぶので、内訳まで開く指定（action.drill）があっても、同じページを開く
      store.selectFlow(action.id);
      break;
    case 'updates':
      store.showUpdates(action.type, action.theme);
      break;
    case 'update':
      store.openUpdate(action.id);
      break;
    case 'programs':
      // 立場のかわりに 'jgrants' なら、受付中の補助金（Jグランツ）の一覧（かんたん応答の「受付中の補助金を表示」）。
      // 一覧の上の絞りこみ（Jグランツのことばと地域）は、答えで絞ったとおりにする。絞っていなければ外す（答えの数と、開いた一覧の数が同じになるように）
      if (action.aud === 'jgrants') store.showJGrantList(action.query, action.area);
      else store.showPrograms(action.aud, !!action.matched);
      break;
    case 'program':
      store.showProgram(action.id);
      break;
    case 'view':
      store.go(action.view, action.arg ? { arg: textArg(action.arg) } : undefined);
      break;
    case 'apply':
      openApply(store, action.id);
      break;
    case 'watch':
      // 案件のIDだけなら、#watch/案件 で開く（ウォッチ中ならその行、まだなら上に出る中身まで動かす）
      if (action.id && !action.target) store.showMatter(action.id);
      else store.showWatch(action.target ?? (action.id ? 'wm-' + action.id : undefined));
      break;
    case 'projects':
      store.go('projects', { arg: projectsArg({ m: action.ministry }) });
      break;
    case 'project':
      store.go('project', { arg: textArg(action.id) });
      break;
    case 'payee':
      store.go('payee', { arg: textArg(action.id) });
      break;
    case 'search':
      // さがすの画面が自分で書くのと同じ形（lib/search/arg.ts の plainSearchArg。前後と並びの空白は整える）
      store.go('search', { arg: plainSearchArg(action.query) });
      break;
    case 'retry':
      store.retryFile(action.file);
      break;
  }
}

/**
 * 答えのもとにするファイルを読めなかったときに、答えの下に付ける「もう一度読み込む」（そのファイルだけを読み直す）。
 * ほかのボタンと並ぶので、どのファイルかを名前で言う（「法案と予算の案件をもう一度読み込む」）
 */
export const retryAct = (file: OptionalKey): ReplyAction => ({ label: `${DATA_NAMES[file]}をもう一度読み込む`, run: { kind: 'retry', file } });

/** そのボタンが読み直すファイル（読み直しのボタンでなければ null） */
export const retryFileOf = (a: ReplyAction): OptionalKey | null => (a.run.kind === 'retry' ? a.run.file : null);

/**
 * 答えの下の「もう一度読み込む」（または画面の同じボタン）で読み直したあと、その答えの下に出す1行（ファイルの今から。chat/controller.ts の syncFiles）。
 * 読めたら、答えはそのファイルなしで作ったものなので、聞き直してもらう
 */
export function retryOutcome(file: OptionalKey, status: FileStatus): string {
  const name = DATA_NAMES[file];
  if (status.state === 'waiting') return `${name}を読み込んでいます…`;
  if (status.state === 'ready') return `${name}を読み込めました。もう一度聞いてください。`;
  return `${name}を読み込めませんでした。`;
}

/**
 * 締切を足す（足すだけ。すでにあれば外さない）。画面のボタンの toggleDeadline は、ほかのタブが変えていたら、画面をそれにするだけで足さないので、
 * そのときは、いまの中身を見て、もう一度だけ
 */
function watchDeadline(store: AppStore, key: string): void {
  for (let i = 0; i < 2 && !store.isDeadlineWatched(key); i++) store.toggleDeadline(key);
}

/** ウォッチを書きかえる。書いたあと、ウォッチがこのブラウザーに保存できているかを返す（できていなければ false） */
export function applyChatEffects(store: AppStore, effects: readonly ChatEffect[]): boolean {
  for (const e of effects) {
    if (e.kind === 'watch-matter') store.watchMatter(e.id);
    else if (e.kind === 'watch-deadline') watchDeadline(store, e.key);
    else store.addCondition(e.cond);
  }
  return !store.getState().unsaved.includes('watch');
}

/* ---------- サーバーから届いた操作を読む ---------- */

/** ボタンの文字の長さの決まり（サーバーの tools.ts と同じ数。shared/chat.ts の型とずれると、型の検査で止まる） */
export const ACTION_LABEL_RULE: ActionLabelRule = { labelMax: 60, searchQueryMax: 100, searchLabelQueryMax: 40 };

/**
 * 横断検索のボタンの文字（「「ことば」でさがす」）。ことばが長いときは、かぎかっこの中のことばだけを縮める
 * （できあがった文字は切らない。サーバーの tools.ts の searchLabel と同じ）
 */
export function searchLabel(query: string): string {
  const max = ACTION_LABEL_RULE.searchLabelQueryMax;
  if (query.length <= max) return `「${query}」でさがす`;
  // 「…」の分を1字あけ、サロゲートペアの途中では切らない
  let end = max - 1;
  const c = query.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end--;
  return `「${query.slice(0, end)}…」でさがす`;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 1件を指すID（空白を含まない、200字まで） */
const idOf = (v: unknown): string | null => (typeof v === 'string' && /^\S{1,200}$/.test(v) ? v : null);
/** 絞り込みの値（'all' か、英小文字のID）。知らない値は、開く側（store）が「すべて」に読みかえる */
const filterOf = (v: unknown): string => (typeof v === 'string' && /^[a-z]{1,20}$/.test(v) ? v : 'all');

/** 「画面を切り替えるだけ」で開ける画面（サーバーの SCREEN_VIEWS と同じ。足りないと型の検査で止まる） */
const CHAT_VIEWS: Record<ChatViewId, true> = {
  home: true,
  flow: true,
  updates: true,
  find: true,
  watch: true,
  me: true,
  apply: true,
  connect: true,
  about: true,
  projects: true,
  search: true
};
export const CHAT_VIEW_IDS = Object.keys(CHAT_VIEWS) as ChatViewId[];

/** 種類ごとの読み方。ChatAction のすべての種類がここにある（足りないと型の検査で止まる） */
const READERS: { [K in ChatActionKind]: (o: Obj) => Extract<ChatAction, { kind: K }> | null } = {
  flow: o => {
    const id = idOf(o.id);
    return id ? { kind: 'flow', id, drill: o.drill === true } : null;
  },
  updates: o => ({ kind: 'updates', type: filterOf(o.type), theme: filterOf(o.theme) }),
  update: o => {
    const id = idOf(o.id);
    return id ? { kind: 'update', id } : null;
  },
  programs: o => ({ kind: 'programs', aud: filterOf(o.aud), ...(o.matched === true ? { matched: true } : {}) }),
  view: o => (typeof o.view === 'string' && Object.hasOwn(CHAT_VIEWS, o.view) ? { kind: 'view', view: o.view as ChatViewId } : null),
  apply: o => {
    const id = idOf(o.id);
    return id ? { kind: 'apply', id } : null;
  },
  // サーバーは案件のIDだけを送る（画面の中の要素 target は、手元の答えだけが使う）
  watch: o => {
    const id = idOf(o.id);
    return o.id === undefined ? { kind: 'watch' } : id ? { kind: 'watch', id } : null;
  },
  project: o => (typeof o.id === 'string' && /^\d{6}$/.test(o.id) ? { kind: 'project', id: o.id } : null),
  payee: o => (typeof o.id === 'string' && /^\d{13}$/.test(o.id) ? { kind: 'payee', id: o.id } : null),
  search: o => {
    const query = typeof o.query === 'string' ? o.query.replace(/\s+/g, ' ').trim().slice(0, ACTION_LABEL_RULE.searchQueryMax) : '';
    return query ? { kind: 'search', query } : null;
  }
};

/** サーバーが送る操作の種類（サーバーの show_flow の flow と、show_on_screen の SCREEN_KINDS） */
export const CHAT_ACTION_KINDS = Object.keys(READERS) as ChatActionKind[];

/** 届いた操作を、画面の操作として読む。知らない種類や、形の合わないものは null（答えは続ける） */
export function readChatAction(raw: unknown): ViewAction | null {
  if (!isObj(raw) || typeof raw.kind !== 'string' || !Object.hasOwn(READERS, raw.kind)) return null;
  const read = READERS[raw.kind as ChatActionKind] as (o: Obj) => ChatAction | null;
  const a = read(raw);
  return a ? asViewAction(a) : null;
}

/** ボタンの文字の既定（サーバーが文字を付けなかったとき） */
const DEFAULT_LABEL: Record<ViewAction['kind'], string> = {
  flow: 'お金の流れを開く',
  updates: '政策の動きを開く',
  update: 'この動きを開く',
  programs: '「制度をさがす」を開く',
  program: 'この制度を開く',
  view: '画面を開く',
  apply: '申請の準備を開く',
  watch: 'ウォッチを開く',
  projects: '「事業と支出先」を開く',
  project: 'この事業を開く',
  payee: 'この支出先を開く',
  search: '「さがす」で開く',
  retry: 'もう一度読み込む'
};

/**
 * action のイベント（{ label, action }）を、答えに付けるボタンとして読む。読めなければ null。
 * 文字が長すぎるとき、横断検索のボタンは途中で切らずに、ことばを縮めて作り直す（サーバーと同じ決まり）
 */
export function readReplyAction(label: unknown, raw: unknown): ReplyAction | null {
  const run = readChatAction(raw);
  if (!run) return null;
  const text = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() : '';
  if (!text) return { label: DEFAULT_LABEL[run.kind], run };
  if (text.length <= ACTION_LABEL_RULE.labelMax) return { label: text, run };
  if (run.kind === 'search') return { label: searchLabel(run.query), run };
  return { label: text.slice(0, ACTION_LABEL_RULE.labelMax), run };
}
