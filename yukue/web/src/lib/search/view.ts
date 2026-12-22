/**
 * 「さがす」の画面で使う、純粋な計算（React に依らない）。
 *   ・種類ごとの件数と、データの状態（読み込み中・まだ無い・失敗）のまとめ
 *   ・まとまりを出す順（当たったもの → まだ読めていない大きなデータ）
 *   ・読み上げる文、見つからなかったときの次の手
 *   ・行の右に出す日付と金額、金額の棒の長さ、まとまりの下の出典
 */
import { paramsArg, routeHref } from '../../state/route.ts';
import { dayCompact, dayText, farDeadline, parseYmd, untilLabel } from '../dates.ts';
import { grantUntil } from '../jgrants.ts';
import { callDetail, callState, type CallState } from '../updates.ts';
import { yenParts, type YenParts } from '../yen.ts';
import { orderKinds, type Query, type SearchResults } from './engine.ts';
import { KIND_NAMES, SEARCH_KINDS, type SearchHit, type SearchKind, type Strength } from './types.ts';

/** 種類ごとのデータの状態。ready：さがせる／loading：読み込み中／absent：まだ集めていない／failed：読み込めなかった */
export type SourceState = 'ready' | 'loading' | 'absent' | 'failed';
export type KindStates = Readonly<Record<SearchKind, SourceState>>;

/**
 * 制度と補助金のうち、受付中の補助金（Jグランツの一覧。起動のあとに届く：data/load.ts）の状態。
 *   loading：読み込み中／failed：読み込めなかった。どちらのときも、さがしたのは人が確かめた制度だけ（0件でも「無い」とは言い切らない）
 *   null　 ：読めた、または、まだ集めていない（あるものが全部なので、何も言わない）
 */
export type PartState = 'loading' | 'failed' | null;
/** 制度と補助金の、まださがせていない部分と、さがせた部分の名前 */
export const PART_NAME = '受付中の補助金';
export const PART_DONE = '人が確かめた制度';

/** 起動のあとに届くファイルの状態（data/fileState.ts の fileUnsure）を、さがすときの状態にする */
export const lateState = (s: 'waiting' | 'failed' | null): SourceState => (s === 'waiting' ? 'loading' : s === 'failed' ? 'failed' : 'ready');
export const latePart = (s: 'waiting' | 'failed' | null): PartState => (s === 'waiting' ? 'loading' : s);

/** すべての種類が「さがせる」状態 */
export const ALL_READY: KindStates = { updates: 'ready', matters: 'ready', programs: 'ready', budget: 'ready', projects: 'ready', payees: 'ready', datasets: 'ready' };

/** 絞らずに見るとき、1つの種類で、はじめに出す件数 */
export const FIRST_ROWS = 5;
/** 1つの種類だけを見るとき、はじめに出す件数。「もっと見る」で、この数ずつふやす */
export const MORE_ROWS = 30;

/** はじめに出す件数 */
export const firstRows = (filtered: boolean): number => (filtered ? MORE_ROWS : FIRST_ROWS);

/** 「もっと見る」を押したあとの件数（total より多くはしない） */
export const nextRows = (shown: number, total: number): number => Math.max(0, Math.min(total, shown + MORE_ROWS));

export interface KindTally {
  kind: SearchKind;
  state: SourceState;
  /** 当たった件数。数えられない（読み込み中・データが無い）ときは null */
  total: number | null;
  strength: Strength;
  /** 制度と補助金で、受付中の補助金がまださがせていないとき（件数は、人が確かめた制度だけの数） */
  part?: Exclude<PartState, null>;
}

/** 種類ごとの件数と状態（絞り込みの丸いボタン用）。並びは決まった順（SEARCH_KINDS）。grants は、受付中の補助金の状態 */
export function tallies(results: SearchResults | null, states: KindStates, grants: PartState = null): KindTally[] {
  return SEARCH_KINDS.map(kind => {
    const r = results?.kinds[kind];
    const state = states[kind];
    const part = kind === 'programs' && state === 'ready' && grants ? { part: grants } : {};
    return { kind, state, total: state === 'ready' && r ? r.total : null, strength: state === 'ready' && r ? r.strength : 0, ...part };
  });
}

/** 当たった件数の合計（数えられた種類だけ） */
export const totalOf = (list: readonly KindTally[]): number => list.reduce((n, t) => n + (t.total ?? 0), 0);

/** まだ言い切れない件数か（読み込み中・読み込めなかった種類、さがせていない部分がある）。「すべて」の件数に「+」を付ける */
export const unsureOf = (list: readonly KindTally[]): boolean => list.some(t => t.state === 'loading' || t.state === 'failed' || !!t.part);

export interface GroupPlan {
  kind: SearchKind;
  state: SourceState;
}

/**
 * まとまりを出す順。
 *   ・当たったものがある種類を、当たり方の強い順（engine.ts の orderKinds）に
 *   ・当たったのが定例の発表（出していないもの）だけの種類（政策の動き）。「出す」を押せるように、まとまりは出す
 *   ・受付中の補助金をまださがせていない制度と補助金（grants）。0件でも出す（人が確かめた制度だけをさがしたと言うため）
 *   ・そのあとに、まだ読めていない種類（読み込み中・まだ無い・失敗）を、決まった順に（「何をさがせなかったか」を見せるため）
 *   ・当たりが0件の種類は、まとまりにしない（丸いボタンで0と分かる）
 * filter があれば、その種類だけ（0件でも、まだ読めていなくても出す）。
 */
export function groupPlan(results: SearchResults | null, states: KindStates, filter: SearchKind | null, grants: PartState = null): GroupPlan[] {
  if (filter) return [{ kind: filter, state: states[filter] }];
  const ready = SEARCH_KINDS.filter(k => states[k] === 'ready' && (results?.kinds[k]?.total ?? 0) > 0);
  const ordered = orderKinds(ready.map(kind => ({ kind, strength: results?.kinds[kind]?.strength ?? 0 })));
  const onlyHidden = SEARCH_KINDS.filter(k => states[k] === 'ready' && (results?.kinds[k]?.total ?? 0) === 0 && (results?.kinds[k]?.hidden ?? 0) > 0);
  const partial: SearchKind[] = grants && states.programs === 'ready' && (results?.kinds.programs?.total ?? 0) === 0 ? ['programs'] : [];
  const waiting = SEARCH_KINDS.filter(k => states[k] !== 'ready');
  return [...[...ordered, ...onlyHidden, ...partial].map(kind => ({ kind, state: 'ready' as const })), ...waiting.map(kind => ({ kind, state: states[kind] }))];
}

/** 出していない定例の発表の件数（何も当たらなくても、これがあれば「見つからなかった」とは言わない） */
export const hiddenOf = (results: SearchResults | null): number => results?.kinds.updates?.hidden ?? 0;

export interface WaitBlock {
  state: Exclude<SourceState, 'ready'>;
  kinds: SearchKind[];
}

/**
 * まだ読めていない種類を、状態ごとに1つのまとまりにする（「まだ集めていません」を3回くり返さないため）。
 * 並びは、その状態の種類がはじめて出てくる順。読み込めなかった種類も1つにまとめ、種類ごとに「もう一度読み込む」を付ける。
 */
export function waitBlocks(plan: readonly GroupPlan[]): WaitBlock[] {
  const out: WaitBlock[] = [];
  for (const g of plan) {
    if (g.state === 'ready') continue;
    const block = out.find(b => b.state === g.state);
    if (block) block.kinds.push(g.kind);
    else out.push({ state: g.state, kinds: [g.kind] });
  }
  return out;
}

const n = (x: number): string => x.toLocaleString('ja-JP');

/** 種類の名前を「、」でつなぐ */
export const kindList = (kinds: readonly SearchKind[]): string => kinds.map(k => KIND_NAMES[k]).join('、');

/** 定例の発表の呼び名 */
export const NOISE_NAME = '定例の発表（人事・入札・会見など）';

/**
 * 打ち終わったあとに読み上げる文（まわりに知らせる領域に入れる）。画面の見出しと同じことを言う。
 * 例：「医療：6種類で 893件見つかりました。国のデータ・資料は読み込み中です。」
 *   ・絞り込んだ種類が読み込み中・読み込めなかったなら、それだけを言う（さがしていないので「見つからない」とは言わない）
 *   ・何も当たらず、まだ読み込み中の種類（受付中の補助金も）があれば「いまのところ見つかっていません」
 *   ・何も当たらず、読み込めなかった種類があれば「読み込めた種類には見つかりませんでした」（読めなかったものを「無い」とは言わない）
 *   ・読み込み中の種類と、読み込めなかった種類は、名前を言う。まだ集めていない種類は言わない（あるものが全部）
 *   ・出していない定例の発表（hidden）があれば、その件数も言う
 */
export function announce(q: Query, list: readonly KindTally[], filter: SearchKind | null = null, hidden = 0): string {
  if (!q.terms.length) return '';
  const counted = filter ? list.filter(t => t.kind === filter) : list;
  const loading = counted.filter(t => t.state === 'loading').map(t => t.kind);
  if (filter && loading.length) return `${q.text}：${KIND_NAMES[filter]}は読み込み中です。`;
  const failed = counted.filter(t => t.state === 'failed').map(t => t.kind);
  if (filter && failed.length) return `${q.text}：${KIND_NAMES[filter]}は読み込めませんでした。`;
  const part = counted.find(t => t.part)?.part ?? null;
  const total = totalOf(counted);
  const hitKinds = counted.filter(t => (t.total ?? 0) > 0).length;
  const noise = !filter || filter === 'updates' ? hidden : 0;
  let head: string;
  if (total) {
    head = filter ? `${q.text}：${KIND_NAMES[filter]}で ${n(total)}件見つかりました。` : `${q.text}：${hitKinds}種類で ${n(total)}件見つかりました。`;
    if (noise) head += `ほかに、${NOISE_NAME}が ${n(noise)}件あります。`;
  } else if (noise) {
    head = `${q.text}：当たったのは、${NOISE_NAME} ${n(noise)}件だけです。いまは出していません。`;
  } else if (loading.length || part === 'loading') {
    head = `${q.text}：いまのところ見つかっていません。`;
  } else if (failed.length || part === 'failed') {
    // 絞り込んでいるなら、ここに来るのは制度と補助金（受付中の補助金を読み込めなかった）だけ
    head = filter ? `${q.text}：${PART_DONE}には見つかりませんでした。` : `${q.text}：読み込めた種類には見つかりませんでした。`;
  } else {
    head = filter ? `${q.text}：${KIND_NAMES[filter]}には見つかりませんでした。` : `${q.text}：見つかりませんでした。`;
  }
  const waits = [...loading.map(k => KIND_NAMES[k]), ...(part === 'loading' ? [PART_NAME] : [])];
  const fails = [...failed.map(k => KIND_NAMES[k]), ...(part === 'failed' ? [PART_NAME] : [])];
  return `${head}${waits.length ? `${waits.join('、')}は読み込み中です。` : ''}${fails.length ? `${fails.join('、')}は読み込めませんでした。` : ''}`;
}

export interface NoHitHelp {
  /** ことばを減らしてためすときの、1語ずつのことば（2語以上のときだけ） */
  words: string[];
  /** データが無い・読めなかったので、さがせなかった種類 */
  skipped: SearchKind[];
  /** まだ読み込み中の種類（これから当たるかもしれない） */
  loading: SearchKind[];
  /** 制度と補助金のうち、受付中の補助金をまださがせていないとき（読み込み中・読み込めなかった） */
  part?: Exclude<PartState, null>;
}

/** 見つからなかったときの次の手。grants は、受付中の補助金の状態 */
export function noHitHelp(q: Query, states: KindStates, grants: PartState = null): NoHitHelp {
  const part = grants && states.programs === 'ready' ? { part: grants } : {};
  return {
    words: q.terms.length > 1 ? q.text.split(/[\s　]+/).filter(Boolean).slice(0, 4) : [],
    skipped: SEARCH_KINDS.filter(k => states[k] === 'absent' || states[k] === 'failed'),
    loading: SEARCH_KINDS.filter(k => states[k] === 'loading'),
    ...part
  };
}

/**
 * 見つからなかったときの見出し（読み上げる文 announce と同じことを言う）。
 * 読み込み中のもの（受付中の補助金も）があれば「いまのところ見つかっていません」、読み込めなかったものがあれば
 * 「読み込めた種類には見つかりませんでした」（読めなかったものを「無い」とは言わない）。まだ集めていない種類は、あるものが全部
 */
export function noHitHead(q: Query, help: NoHitHelp, states: KindStates): string {
  if (help.loading.length || help.part === 'loading') return `「${q.text}」は、いまのところ見つかっていません`;
  if (help.part === 'failed' || help.skipped.some(k => states[k] === 'failed')) return `「${q.text}」は、読み込めた種類には見つかりませんでした`;
  return `「${q.text}」に当たるものは、見つかりませんでした`;
}

/** 「事業と支出先」の一覧を、同じことばで開くリンク（#projects/q=… と #projects/tab=payees&q=…） */
export function listHref(kind: 'projects' | 'payees', q: string): string {
  return routeHref('projects', kind === 'payees' ? paramsArg({ tab: 'payees', q }) : paramsArg({ q }));
}

/**
 * 棒の長さのもと：画面に出ている行の中で、いちばん大きい金額（「もっと見る」で行がふえれば、また求める）。
 * 当たったもの全部の中の最大にすると、画面に無い金額にくらべることになり、棒がみな短くなって何も伝えない。
 */
export function rowsMaxYen(hits: readonly Pick<SearchHit, 'yen'>[]): number {
  let max = 0;
  for (const h of hits) if (typeof h.yen === 'number' && Number.isFinite(h.yen) && h.yen > max) max = h.yen;
  return max;
}

/**
 * 行の右に出す金額（数字と単位）。金額が無ければ null。
 * 金額の文字が決まっている結果（予算の項目：お金の流れと同じ文字。lib/format.ts の amountParts）はそれを、ほかは円の金額から書く
 */
export function rowAmount(hit: Pick<SearchHit, 'yen' | 'amount'>): YenParts | null {
  if (hit.yen === undefined) return null;
  return hit.amount ?? yenParts(hit.yen);
}

/** 金額の棒の長さ（いちばん大きい金額に対する割合、0〜100）。0より大きい金額は、見えるように最低1にする */
export function barPercent(yen: number | undefined, max: number): number {
  if (yen == null || !Number.isFinite(yen) || yen <= 0 || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(1, Math.min(100, (yen / max) * 100));
}

/**
 * 公募・意見募集の、きょうの状態（lib/updates.ts の callState）。行の印（components/UpdateBits.tsx の CallChip）で出す。
 * 締切の日付がなければ null（状態は言わず、段階の印のことば「公募」「意見募集」だけ）
 */
export function hitCall(hit: Pick<SearchHit, 'call'>, today: string): CallState | null {
  return hit.call ? callState(hit.call, today, hit.call.prog) : null;
}

/**
 * 行の1行の説明。政策の動きの公募・意見募集は、状態の印（hitCall）の横に、締切の日付の1行を足す（lib/updates.ts の callDetail：
 * 「締切 12月18日（金）・あと13日」「12月18日（金）で締め切られました」）。同じ公募の制度に、締切より前の手順の期限がまだあれば、そのことも
 * （過ぎたら、印の「依頼済みの人だけ」で言う）
 */
export function hitContext(hit: Pick<SearchHit, 'context' | 'call'>, today: string): string {
  const call = hitCall(hit, today);
  return [hit.context, call ? callDetail(call, today) : null].filter(Boolean).join(' ・ ');
}

export interface RowDate {
  /**
   * 画面に出す日付。出来事・更新・最後の記録の日は短い形（「11.25」、年がちがえば「2025.11.25」。lib/dates.ts の dayCompact）。
   * 締切は、ほかの画面の締切と同じ形（呼び名「締切」のあとに「2027年1月31日（日）・あと60日」。過ぎていれば日だけ：docs/dates.md）。
   * Jグランツの遠い仮の締切は、制度をさがすのカードと同じ「定めなし（Jグランツの記載は2124年3月31日（金））」（lib/jgrants.ts の grantUntil）
   */
  text: string;
  /** 読み上げ用の長い言い方（「11月25日（水）」、年がちがえば「2025年11月25日（火）」。lib/dates.ts の dayText） */
  long: string;
  /** 前に付ける呼び名（「締切」「更新」「最後の記録」）。出来事の日には付けない */
  label: string;
  /** text が長い文か（「定めなし（…）」）。画面は、1行にせず折り返す */
  wraps?: true;
}

/** 行の右に出す日付。日付のない結果は null */
export function rowDate(hit: Pick<SearchHit, 'date' | 'dateRole' | 'grantEnd'>, today: string): RowDate | null {
  if (!parseYmd(hit.date)) return null;
  const date = hit.date ?? '';
  if (hit.dateRole === 'deadline') {
    const text = (hit.grantEnd ? grantUntil(date, today) : untilLabel(date, today)) ?? dayText(date, today);
    return { text, long: text, label: '締切', ...(hit.grantEnd && farDeadline(date, today) ? { wraps: true as const } : {}) };
  }
  return {
    text: dayCompact(date, today),
    long: dayText(date, today),
    label: hit.dateRole === 'updated' ? '更新' : hit.dateRole === 'last' ? '最後の記録' : ''
  };
}

/** 出典の名前の長さの上限（それより長い名前は「…」で切る。行き先のページの名前は、開けば分かる） */
const SOURCE_NAME_MAX = 26;
/** 同じ名前の出典に添える、行の題の書き出しの長さと、そのときの名前の長さの上限 */
const TITLE_HEAD = 9;
const SHARED_NAME_MAX = 16;

const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max - 1) + '…' : s);

/**
 * まとまりの下の「出典」：画面に出ている行のもとにした公式のページ（同じページは1つ）。
 * 同じ名前（「厚生労働省」「Jグランツ」など）でページがちがうときは、どの行の出典か分かるように、行の題の書き出しを添える。
 */
export function groupSources(hits: readonly SearchHit[]): { name: string; url: string }[] {
  const byUrl = new Map<string, { name: string; url: string; hit: SearchHit }>();
  for (const h of hits) if (h.source && !byUrl.has(h.source.url)) byUrl.set(h.source.url, { ...h.source, hit: h });
  const list = [...byUrl.values()];
  const count = new Map<string, number>();
  for (const s of list) count.set(s.name, (count.get(s.name) ?? 0) + 1);
  const used = new Set<string>();
  return list.map(s => {
    const shared = (count.get(s.name) ?? 0) > 1;
    let name = shared ? `${clip(s.name, SHARED_NAME_MAX)}「${clip(s.hit.title, TITLE_HEAD)}」` : clip(s.name, SOURCE_NAME_MAX);
    const base = name;
    for (let k = 2; used.has(name); k++) name = `${base}（${k}）`;
    used.add(name);
    return { name, url: s.url };
  });
}

/**
 * 何も打っていないときの、制度・補助金のタイルの説明。
 * rows は「さがす」の行の数（人が確かめた制度と同じ補助金は、1行にまとめてある）。
 * 補助金の件数は、「制度をさがす」の補助金の一覧と同じ数（受付中のもの全部）を言い、まとめた数を添える。
 * 受付中の補助金がまだ読めていない（grants）ときは、その件数を 0 と言わず、読み込み中・読み込めなかったと言う。
 */
export function programsWhat(programs: number, openGrants: number, rows: number, grants: PartState = null): string {
  if (grants) return `${PART_DONE} ${n(programs)}件と、${PART_NAME}（${grants === 'loading' ? '読み込んでいます…' : '読み込めませんでした'}）`;
  const merged = Math.max(0, programs + openGrants - rows);
  return `人が確かめた制度 ${n(programs)}件と、受付中の補助金 ${n(openGrants)}件${merged ? `（同じもの ${n(merged)}件は1行に）` : ''}`;
}

/** 種類ごとのデータの状態を、読み込みの結果から決める（失敗の理由 shape は「読めなかった」として扱う） */
export function stateOf(lazy: { status: 'loading' } | { status: 'ready' } | { status: 'error'; kind: 'absent' | 'failed' | 'shape' }): SourceState {
  if (lazy.status === 'ready') return 'ready';
  if (lazy.status === 'loading') return 'loading';
  return lazy.kind === 'absent' ? 'absent' : 'failed';
}
