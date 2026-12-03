/**
 * 申請の下書き：AIのサーバーに頼むときに送るもの、うまくいかなかったときの、ひな形への切りかえ、【要記入：…】の見分け。
 * 下書きは、本人が自分の申請書を書くための手助け。提出は本人がする（ゆくえは送信を代行しない）。
 * 送るものの約束は yukue/shared/chat.ts（DraftRequest）、サーバーの説明は yukue/docs/server.md。
 */
import type { DraftRequest } from '../../../shared/chat.ts';
import { waitText } from '../chat/texts.ts';
import type { ProgramApply } from '../types.ts';
import { profileForAi } from './aiProfile.ts';
import { failureText, type ApiFailureCode, type DraftResult, type RequestOptions } from './api.ts';
import { localDraft } from './apply.ts';
import type { Profile } from './profile.ts';

export type DraftSpec = NonNullable<ProgramApply['draft']>;

/** サーバーが受け付ける1つの答えの長さ */
export const MAX_ANSWER_CHARS = 2000;

const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);

/**
 * 下書きといっしょに送る設定の要約。「AIに聞く」と同じ関数（lib/aiProfile.ts の profileForAi）で作る。
 * 「AIの回答に、この設定を使う」を切っているとき・何も入れていないときは送らない（undefined）
 */
export const draftProfile = (pf: Profile): string | undefined => profileForAi(pf);

/** サーバーに送る中身。答えのキーは、制度のデータの問いの id（q1・q2） */
export function draftRequest(programId: string, q1: string, q2: string, pf: Profile): DraftRequest {
  const answers: Record<string, string> = {};
  if (q1.trim()) answers.q1 = clip(q1.trim(), MAX_ANSWER_CHARS);
  if (q2.trim()) answers.q2 = clip(q2.trim(), MAX_ANSWER_CHARS);
  const profile = draftProfile(pf);
  return profile ? { programId, answers, profile } : { programId, answers };
}

/** AIの下書きを使えなかった理由（サーバー・通信の理由に、AIが書くのを控えた refusal・書き終えられなかった limit を足したもの） */
export type DraftFailCode = Exclude<ApiFailureCode, 'aborted'> | 'refusal' | 'limit';

export type DraftOutcome =
  /** AIの下書き。note は、サーバーが添える注意 */
  | { mode: 'ai'; parts: Record<string, string>; note: string }
  /** 端末の中のひな形に切りかえた。why は、その理由（1行）。retryAfterSec は、サーバーが言った待ち時間（秒） */
  | { mode: 'local'; parts: Record<string, string>; code: DraftFailCode; why: string; retryAfterSec?: number }
  /** 利用者が取り消した。下書きは変えない */
  | { mode: 'cancel' };

export type DraftRequester = (req: DraftRequest, opt?: RequestOptions) => Promise<DraftResult>;

export interface AskDraftArgs {
  programId: string;
  spec: DraftSpec;
  q1: string;
  q2: string;
  pf: Profile;
  /** ふつうは api.ts の requestDraft。テストでは作り物 */
  request: DraftRequester;
  base?: string | null;
  signal?: AbortSignal;
}

/**
 * AIのサーバーに下書きを頼む。うまくいかなければ（サーバーがない・混んでいる・断られた・つながらない・答えが読めない）、
 * 端末の中のひな形を返し、理由を1行そえる。例外にはしない。
 */
export async function askDraft(a: AskDraftArgs): Promise<DraftOutcome> {
  const local = (code: DraftFailCode, why: string, retryAfterSec?: number): DraftOutcome => ({
    mode: 'local',
    parts: localDraft(a.spec, a.q1, a.q2),
    code,
    why: waitWhy(why, retryAfterSec),
    ...(retryAfterSec !== undefined ? { retryAfterSec } : {})
  });
  const opt: RequestOptions = {};
  if (a.base !== undefined) opt.base = a.base;
  if (a.signal) opt.signal = a.signal;
  const res = await a.request(draftRequest(a.programId, a.q1, a.q2, a.pf), opt);
  if (!res.ok) return res.code === 'aborted' ? { mode: 'cancel' } : local(res.code, res.message, res.retryAfterSec);
  const r = res.response;
  if (r.programId !== a.programId) return local('bad_response', failureText('bad_response'));
  if (r.stop !== 'end') return local(r.stop, r.message);
  // 節は、制度が決めている節にそろえる。抜けた節は【要記入】にする（サーバーと同じ扱い）。1つも合わなければ読めない答え
  const parts: Record<string, string> = {};
  let got = 0;
  for (const part of a.spec.parts) {
    const text = r.sections.find(s => s.id === part.id)?.text.trim() ?? '';
    if (text) got++;
    parts[part.id] = text || `【要記入：${part.name}】`;
  }
  if (!got) return local('bad_response', failureText('bad_response'));
  return { mode: 'ai', parts, note: r.note };
}

/**
 * 理由の1行に、サーバーが言った待ち時間（Retry-After）を添える（「AIに聞く」と同じ言い方：分か時間）。
 * サーバーの文がすでに数で待ち時間を言っているときは、くり返さない
 */
export function waitWhy(why: string, sec: number | undefined): string {
  const wait = waitText(sec);
  return wait && !/\d/.test(why) ? `${why}（${wait}待ってから、もう一度お試しください）` : why;
}

/** 下書きのボタンを押したあと、画面がすること：parts を書く（null なら何も書かない）、知らせの文と種類 */
export interface DraftStep {
  parts: Record<string, string> | null;
  text: string;
  kind: 'ai' | 'fallback' | 'info';
}

/**
 * AIに頼んだ結果を、下書きにどう反映するか。
 * AIが使えなかったとき、ひな形を書くのは下書きがまだ無いときだけ。いまの下書きは、ひな形で上書きしない
 * （置きかえてよいと言われたのはAIの下書きであって、ひな形ではないため）。ひな形で作り直すのは「ひな形で作り直す」を押したときだけ。
 */
export function draftStep(out: DraftOutcome, hadDraft: boolean): DraftStep {
  if (out.mode === 'cancel') return { parts: null, text: '取り消しました。下書きは変えていません。', kind: 'info' };
  if (out.mode === 'ai') return { parts: out.parts, text: 'AIが下書きを作りました。色のついた【要記入】を書き足し、事実を確かめてください。', kind: 'ai' };
  if (hadDraft) return { parts: null, text: `AIの下書きを使えませんでした。いまの下書きはそのままです。${out.why}`, kind: 'fallback' };
  return { parts: out.parts, text: `AIの下書きを使えなかったので、ひな形で作りました。${out.why}`, kind: 'fallback' };
}

/* ---------- 【要記入：…】 ---------- */

const FILL = /【要記入：[^】]*】/g;

export interface DraftPiece {
  text: string;
  /** 【要記入：…】（本人が書き足すところ） */
  fill: boolean;
}

/** 文を、ふつうの部分と【要記入：…】に分ける（つなげると、もとの文にもどる） */
export function splitPlaceholders(text: string): DraftPiece[] {
  const out: DraftPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(FILL)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ text: text.slice(at, i), fill: false });
    out.push({ text: m[0], fill: true });
    at = i + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), fill: false });
  return out;
}

/** 残っている【要記入：…】の数 */
export const countPlaceholders = (texts: readonly string[]): number => texts.reduce((n, t) => n + (t.match(FILL)?.length ?? 0), 0);
