/**
 * 「さがす」の画面で使う、純粋な計算（React に依らない）。
 *   ・種類ごとの件数と、データの状態（読み込み中・まだ無い・失敗）のまとめ
 *   ・帯の答えの1文
 *   ・まとまりを出す順（当たったもの → まだ読めていない大きなデータ）
 *   ・読み上げる文、見つからなかったときの次の手
 *   ・行の日付・締切と金額、金額の線の長さ、題の折れ目と印、まとまりのひとことと出典
 */
import { paramsArg, routeHref } from '../../state/route.ts';
import { dayText, parseYmd } from '../dates.ts';
import { dueView, type DueView } from '../due.ts';
import { phrases } from '../phrase.ts';
import { cutText, callState, type CallState } from '../updates.ts';
import { yenParts, type YenParts } from '../yen.ts';
import { markQuery, orderKinds, quoteText, type MarkQuery, type Query, type SearchResults } from './engine.ts';
import { KIND_NAMES, SEARCH_KINDS, type SearchHit, type SearchKind, type Strength } from './types.ts';

/** 種類ごとのデータの状態。ready：さがせる／loading：読み込み中／failed：読み込めなかった */
export type SourceState = 'ready' | 'loading' | 'failed';
export type KindStates = Readonly<Record<SearchKind, SourceState>>;

/**
 * 制度と補助金のうち、受付中の補助金（Jグランツの一覧。起動のあとに届く：data/load.ts）の状態。
 *   loading：読み込み中／failed：読み込めなかった。どちらのときも、さがしたのは人が確かめた制度だけ（0件でも「無い」とは言い切らない）
 *   null　 ：読めた（あるものが全部なので、何も言わない）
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

/** 読めていない種類の言い方（どの画面とも同じ文。置かれていないファイルも、見に来た人には同じ「読み込めませんでした」：data/load.ts） */
export const stateWord = (state: SourceState): string => (state === 'loading' ? '読み込み中…' : state === 'ready' ? '' : '読み込めませんでした');

/** 種類の切りかえの横に出す数 n と、読み上げで添えることば unit（受付中の補助金をまださがせていない数には「+」、数えられないときは「…」「—」） */
export function tallyMark(t: KindTally): { n: number | string; unit: string } {
  if (t.total === null) return { n: t.state === 'loading' ? '…' : '—', unit: stateWord(t.state) };
  if (!t.part) return { n: t.total, unit: '件' };
  return { n: `${n(t.total)}+`, unit: `件（${PART_NAME}は${t.part === 'loading' ? '読み込み中' : '読み込めませんでした'}）` };
}

/** 当たった件数の合計（数えられた種類だけ） */
export const totalOf = (list: readonly KindTally[]): number => list.reduce((n, t) => n + (t.total ?? 0), 0);

/** まだ言い切れない件数か（読み込み中・読み込めなかった種類、さがせていない部分がある）。「すべて」の件数に「+」を付ける */
export const unsureOf = (list: readonly KindTally[]): boolean => list.some(t => t.state !== 'ready' || !!t.part);

export interface GroupPlan {
  kind: SearchKind;
  state: SourceState;
}

/**
 * まとまりを出す順。
 *   ・当たったものがある種類を、当たり方の強い順（engine.ts の orderKinds）に
 *   ・当たったのが定例の発表（出していないもの）だけの種類（政策の動き）。「出す」を押せるように、まとまりは出す
 *   ・受付中の補助金をまださがせていない制度と補助金（grants）。0件でも出す（人が確かめた制度だけをさがしたと言うため）
 *   ・そのあとに、まだ読めていない種類（読み込み中・読み込めなかった）を、決まった順に（「何をさがせなかったか」を見せるため）
 *   ・当たりが0件の種類は、まとまりにしない（丸いボタンで0と分かる）
 * filter があれば、その種類だけ（0件でも、まだ読めていなくても出す）。
 */
export function groupPlan(results: SearchResults | null, states: KindStates, filter: SearchKind | null, grants: PartState = null): GroupPlan[] {
  if (filter) return [{ kind: filter, state: states[filter] }];
  const ready = SEARCH_KINDS.filter(k => states[k] === 'ready' && (results?.kinds[k]?.total ?? 0) > 0);
  const ordered = orderKinds(ready.map(kind => ({ kind, strength: results?.kinds[kind]?.strength ?? 0, short: results?.kinds[kind]?.short })));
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
 * まだ読めていない種類を、状態ごとに1つのまとまりにする（「読み込んでいます」を3回くり返さないため）。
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

/** 定例の発表の呼び名 */
export const NOISE_NAME = '定例の発表（人事・入札・会見など）';

/** 見つかったのが、出していない定例の発表だけのときの文（画面にも、読み上げにも） */
export const onlyNoiseSay = (hidden: number): string => `見つかったのは、${NOISE_NAME}${n(hidden)}件だけです。いまは出していません。`;

/**
 * 打ち終わったあとに読み上げる文（まわりに知らせる領域に入れる）。画面の見出しと同じことを言う。
 * 例：「医療：6種類で 893件見つかりました。国のデータの目録は読み込み中です。」
 *   ・絞り込んだ種類が読み込み中・読み込めなかったなら、それだけを言う（さがしていないので「見つからない」とは言わない）
 *   ・何も当たらず、まだ読み込み中の種類（受付中の補助金も）があれば「いまのところ見つかっていません」
 *   ・何も当たらず、読み込めなかった種類があれば「読み込めた種類には見つかりませんでした」（読めなかったものを「無い」とは言わない）
 *   ・読み込み中の種類と、読み込めなかった種類は、名前を言う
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
    head = `${q.text}：${onlyNoiseSay(noise)}`;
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
  /** 読めなかったので、さがせなかった種類 */
  skipped: SearchKind[];
  /** まだ読み込み中の種類（これから当たるかもしれない） */
  loading: SearchKind[];
  /** 制度と補助金のうち、受付中の補助金をまださがせていないとき（読み込み中・読み込めなかった） */
  part?: Exclude<PartState, null>;
}

/** 見つからなかったときに、さがせなかったもの（ことばを1つ減らしてためすことばは fewer.ts）。grants は、受付中の補助金の状態 */
export function noHitHelp(states: KindStates, grants: PartState = null): NoHitHelp {
  const part = grants && states.programs === 'ready' ? { part: grants } : {};
  return {
    skipped: SEARCH_KINDS.filter(k => states[k] === 'failed'),
    loading: SEARCH_KINDS.filter(k => states[k] === 'loading'),
    ...part
  };
}

/** 帯の答え：1文（大きな数 n があれば、そのあとに「件。」が続く）と、支える文（2行まで） */
export interface BandSay {
  lead: string;
  n?: number;
  sup: string[];
}

/** 帯の1文の中に引くことばの長さ。これより長いことばは、支える文のほうに引く（大きな字の1文が、ことばだけで何行にもならないように） */
export const BAND_QUOTE_MAX = 12;

/**
 * 帯の答えの1文（読み上げる文 announce と同じことを、目で読む形で言う）。list は種類ごとの件数、filter は見ている種類、
 * hidden は出していない定例の発表の件数。
 *   ・大きな数にするのは、1件からの件数だけ（0は、ことばで言う）
 *   ・読み込み中・読み込めなかったものがあるあいだは、その数を「すべて」とも、0を「無い」とも言わない。何がまだかは、支える文で言う
 *   ・見ている種類が0件でも、ほかの種類に当たりがあれば、その数を添える。どの種類にも無ければ、そう言う
 *   ・受付中の補助金をまださがせていない「制度・補助金」は、人が確かめた制度のうちの数だと、はじめに言う
 *     （「「介護」に合う人が確かめた制度」とは書かない。「介護に合う人」が確かめた、と読めてしまう）
 */
export function bandSay(text: string, list: readonly KindTally[], filter: SearchKind | null = null, hidden = 0): BandSay {
  const long = [...text].length > BAND_QUOTE_MAX;
  const sup = long ? [`「${quoteText(text)}」でさがしました。`] : [];
  const about = long ? '' : `「${text}」に`;
  const counted = filter ? list.filter(t => t.kind === filter) : list;
  const loading = counted.filter(t => t.state === 'loading').map(t => t.kind);
  const failed = counted.filter(t => t.state === 'failed').map(t => t.kind);
  if (filter && loading.length) return { lead: `${KIND_NAMES[filter]}は、読み込み中です。`, sup };
  if (filter && failed.length) return { lead: `${KIND_NAMES[filter]}は、読み込めませんでした。`, sup };
  const part = counted.find(t => t.part)?.part ?? null;
  const waits = [...loading.map(k => KIND_NAMES[k]), ...(part === 'loading' ? [PART_NAME] : [])];
  const fails = [...failed.map(k => KIND_NAMES[k]), ...(part === 'failed' ? [PART_NAME] : [])];
  const rest = `${waits.length ? `${waits.join('、')}は、読み込み中です。` : ''}${fails.length ? `${fails.join('、')}は、読み込めませんでした。` : ''}`;
  if (rest) sup.push(rest);
  const topic = filter && part ? `${PART_DONE}のうち、${about}合うものは、` : `${about}合う${filter ? KIND_NAMES[filter] : 'もの'}は、`;
  const total = totalOf(counted);
  if (total) return { lead: `${topic}${waits.length ? SO_FAR : fails.length && !filter ? '読み込めた種類に' : ''}`, n: total, sup };
  if (hidden && (!filter || filter === 'updates')) return { lead: `${about}合うものは、定例の発表だけです。`, sup };
  const others = filter ? totalOf(list) : 0;
  if (others) sup.push(`ほかの種類には、${n(others)}件あります。`);
  else if (filter && !hidden && !unsureOf(list)) sup.push('ほかの種類にも、ありませんでした。');
  if (waits.length) return { lead: `${topic}${SO_FAR}見つかっていません。`, sup };
  return { lead: `${topic}${fails.length && !filter ? '読み込めた種類には、' : ''}ありませんでした。`, sup };
}

/** 短いカタカナのことばの1文は、そのことばだけで書いてあるものも、ひらがなで書いてあるものも、見つかったもののこれだけ分の1より少ないとき */
const FEW = 10;

/**
 * 短いカタカナのことば（「レジ」）でさがしたとき、見つかったものの多くが、長いことばの一部（「クレジット」）に当たっただけなら、そう言う1文。
 *   ・そのことばだけで書いてあるものが1つも無いときと、1割に満たないとき。ほかのときと、短いことばが2つ以上のときは、何も言わない
 *   ・ひらがなで書いてあるものは、そのことば（「ごみ」）か、ほかのことばの中（「ひとり親」）かが、字からは分からない。1割に満たなければ、
 *     カタカナのことだけを言い（「カタカナの「トリ」だけ…」）、ほかは「ほとんど」と言う。1割以上なら、何も言わない
 *   ・読み込み中のものがあるあいだは言わない（これから見つかるかもしれない）。無いときの文は、出していない定例の発表にあるときも言わない
 *   ・ほかのことばといっしょにさがしたときは「見つからなかった」と言わない（そのことばだけなら、見つかるかもしれない）
 * 例のことばは、画面に出ている行から（まとまりを出す順）
 */
export function shortSay(results: SearchResults, list: readonly KindTally[], filter: SearchKind | null = null): string {
  const { short, terms } = results.query;
  const [word] = short.values();
  const counted = filter ? list.filter(t => t.kind === filter) : list;
  const total = totalOf(counted);
  if (!word || short.size > 1 || !total || counted.some(t => t.state === 'loading' || t.part === 'loading')) return '';
  const kinds = orderKinds(Object.values(results.kinds).filter(k => counted.some(t => t.kind === k.kind && t.total))).flatMap(k => results.kinds[k]?.short ?? []);
  const sum = (key: 'alone' | 'unsure' | 'hidden'): number => kinds.reduce((s, k) => s + k[key], 0);
  const alone = sum('alone');
  const unsure = sum('unsure');
  if (alone * FEW >= total || unsure * FEW >= total || (!alone && sum('hidden'))) return '';
  const own = `${unsure ? 'カタカナの' : ''}「${word}」だけのことば`;
  const longer = [...new Set(kinds.flatMap(k => k.longer))].slice(0, 3).map(w => `「${w}」`);
  if (alone) return `${own}があるのは${n(alone)}件で、先に並べています。${unsure ? 'ほかのほとんどは' : 'ほかは'}、${longer.slice(0, 2).join('')}${longer.length ? 'など、' : ''}長いことばの一部です。`;
  const inside = `${longer.join('')}${longer.length ? 'など、' : ''}長いことばの一部に入っているものです。`;
  if (terms.length > 1 || filter) return `この中に、${own}はありません。${unsure ? 'ほとんどは、' : ''}${inside}`;
  return `${own}は、見つかりませんでした。${unsure ? 'ほとんどは' : '下は'}、${inside}`;
}

/** 読み込み中の種類があるあいだの、数の前のことば */
export const SO_FAR = 'いまのところ';

/** 何も無いときの案内（NoHits.tsx）の例：漢字とかなで、別のことばとしてさがす2つの書き方。どちらでも同じものが見つかる組は、例にできない */
export const SEARCHED_APART = ['障害', '障がい'] as const;

/** 「事業と支出先」の一覧を、同じことばで開くリンク（#projects/q=… と #projects/tab=payees&q=…） */
export function listHref(kind: 'projects' | 'payees', q: string): string {
  return routeHref('projects', kind === 'payees' ? paramsArg({ tab: 'payees', q }) : paramsArg({ q }));
}

/**
 * 金額の線の長さのもと：画面に出ている行の中で、いちばん大きい金額（「もっと見る」で行がふえれば、また求める）。
 * 当たったもの全部の中の最大にすると、画面に無い金額にくらべることになり、線がみな短くなって何も伝えない。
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

/** 行の下の、金額の線の長さ（いちばん大きい金額に対する割合、0〜1）。0より大きい金額は、見えるように最低 0.01 にする */
export function yenLine(yen: number | undefined, max: number): number {
  if (yen == null || !Number.isFinite(yen) || yen <= 0 || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0.01, Math.min(1, yen / max));
}

/**
 * 公募・意見募集の、きょうの状態（lib/updates.ts の callState）。行の印（components/UpdateBits.tsx の CallChip）で出す。
 * 締切の日付がなければ null（状態は言わず、段階の印のことば「公募」「意見募集」だけ）
 */
export function hitCall(hit: Pick<SearchHit, 'call'>, today: string): CallState | null {
  return hit.call ? callState(hit.call, today, hit.call.prog) : null;
}

/**
 * 行の1行の説明。締切まであと何日か（rowWhen）は行の左に出すので、ここには、締め切られたこと（「12月18日（金）で締め切られました」）と、
 * 同じ公募の制度に、締切より前の手順の期限がまだあれば、そのこと（過ぎたら、印の「依頼済みの人だけ」で言う）だけを足す
 */
export function hitContext(hit: Pick<SearchHit, 'context' | 'call'>, today: string): string {
  const call = hitCall(hit, today);
  const step = call?.phase === 'closed' ? call.line : call?.cut?.next ? cutText(call.cut, today) : null;
  return [hit.context, step].filter(Boolean).join(' ・ ');
}

/** 題の下に抜き出した文に、AIが書いた文（要約・「何が変わる」など）が入っているか。題にもう札があるときは、くり返さない */
export const aiExcerpt = (hit: Pick<SearchHit, 'aiText' | 'excerpt'>): boolean => !!hit.aiText && /(?:^| ／ )(?:要約|説明)：/.test(hit.excerpt ?? '');

export interface RowDate {
  /** 日付（lib/dates.ts の dayText：「11月25日（水）」、年がちがえば「2025年11月25日（火）」） */
  day: string;
  /** 前に付ける呼び名（「更新」「最後の記録」）。出来事の日には付けない */
  label: string;
}

/** 出来事・更新・最後の記録の日。日付のない結果と、締切（rowDue で言う）は null */
export function rowDate(hit: Pick<SearchHit, 'date' | 'dateRole'>, today: string): RowDate | null {
  const date = hit.date ?? '';
  if (!parseYmd(date) || hit.dateRole === 'deadline') return null;
  return { day: dayText(date, today), label: hit.dateRole === 'updated' ? '更新' : hit.dateRole === 'last' ? '最後の記録' : '' };
}

/** 行の左に出す、いつまで：制度と補助金（due）と、受け付けている公募・意見募集の締切。どの画面の締切とも同じ言い方（lib/due.ts） */
export function rowDue(hit: Pick<SearchHit, 'due' | 'call'>, today: string): DueView | null {
  if (hit.due) return hit.due;
  const call = hitCall(hit, today);
  return call?.phase === 'open' ? dueView(call.deadline, today, call.time) : null;
}

/** 題や文の1区切り：続けて当たっている（いない）字と、その中の折ってよい所（文節）。brk は、この区切りの前で折ってよいか */
export interface MarkedPart {
  hit: boolean;
  brk: boolean;
  pieces: string[];
}

/** さがしたことばに当たった所（engine.ts の markQuery）と、文節の切れ目（lib/phrase.ts）を合わせる（字はそのまま） */
export function markedParts(text: string, query: MarkQuery, title = false): MarkedPart[] {
  const breaks = new Set<number>();
  let at = 0;
  for (const p of phrases(text, title)) breaks.add((at += p.length));
  const out: MarkedPart[] = [];
  at = 0;
  for (const part of markQuery(text, query)) {
    const end = at + part.text.length;
    const inside = [...breaks].filter(b => b > at && b < end).sort((a, b) => a - b);
    const cuts = [at, ...inside, end];
    out.push({ hit: part.hit, brk: at > 0 && breaks.has(at), pieces: cuts.slice(1).map((c, i) => text.slice(cuts[i], c)) });
    at = end;
  }
  return out;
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
 * 何も打っていないときの、制度・補助金の行の説明。
 * rows は「さがす」の行の数（人が確かめた制度と同じ補助金は、1行にまとめてある）。
 * 補助金の件数は、「制度をさがす」の補助金の一覧と同じ数（受付中のもの全部）を言い、まとめた数を添える。
 * 受付中の補助金がまだ読めていない（grants）ときは、その件数を 0 と言わず、読み込み中・読み込めなかったと言う。
 */
export function programsWhat(programs: number, openGrants: number, rows: number, grants: PartState = null): string {
  if (grants) return `${PART_DONE} ${n(programs)}件と、${PART_NAME}（${grants === 'loading' ? '読み込んでいます…' : '読み込めませんでした'}）`;
  const merged = Math.max(0, programs + openGrants - rows);
  return `人が確かめた制度 ${n(programs)}件と、受付中の補助金 ${n(openGrants)}件${merged ? `（同じもの ${n(merged)}件は1行に）` : ''}`;
}

/** 種類ごとのデータの状態を、読み込みの結果から決める（どのわけでも「読めなかった」） */
export function stateOf(lazy: { status: 'loading' | 'ready' | 'error' }): SourceState {
  if (lazy.status === 'ready') return 'ready';
  if (lazy.status === 'loading') return 'loading';
  return 'failed';
}

/** まとまりの見出しの下のひとこと（データの範囲 note と、行の下の線が何の長さか line）と、押すと開くくわしい数え方 more */
export interface GroupNote {
  note: string;
  line: string;
  more: string;
}

/** 金額の線のことわり */
const YEN_LINE = '下の線は、いちばん多い行とくらべた長さです。';
const DAY_LINE = '下の線は、締切までの日数です（右はしで30日）。';

/** 種類ごとのひとこと。budget は、金額が何の予算か（「令和8年度の一般会計・当初予算」。事業では、シートの年度の「令和8年度の当初予算」）。lined は、締切までの日数の線がある行が出ているか。rows は出ている行の数（1行だけなら、「いちばん多い行とくらべた」とは言わない） */
export function groupNote(kind: SearchKind, budget: string, lined: boolean, rows = 2): GroupNote | null {
  const yenSay = rows > 1 ? YEN_LINE : '';
  switch (kind) {
    case 'budget':
      return { note: `${budget}の金額です。`, line: yenSay, more: '' };
    case 'programs':
      return {
        note: '',
        line: lined ? DAY_LINE : '',
        more: 'Jグランツの補助金は、締切を過ぎたものを外しています。人が確かめた制度と同じ補助金は、1行にまとめています（Jグランツでの名前でも見つかります）。'
      };
    case 'projects':
      return {
        note: `金額は、${budget}（一般会計と特別会計の合計）です。`,
        line: yenSay,
        more:
          '当初予算の無い事業（補正予算などで手当てされる事業など）は「当初予算なし」と出します。予算の項目（財務省の資料。一般会計だけ）とは数え方がちがい、事業の金額を足しても、予算の項目の金額と一致するとは限りません。'
      };
    case 'payees':
      return {
        note: '支出額は、レビューシートに書かれた額の合計です。',
        line: yenSay,
        more: '事業の中で支出が何段階にもなるとき、同じお金を二重に数えていることがあります。「シートに ○回」は、シートの支出先の表に名前が出てくる回数です。'
      };
    case 'datasets':
      return { note: '目録の題・機関・形式からさがします。中身は、開いた先のページで見られます。', line: '', more: '' };
    default:
      return null;
  }
}
