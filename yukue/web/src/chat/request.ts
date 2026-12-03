/**
 * 「AIに聞く」でサーバーに送るもの（ChatRequest）を組み立てる。
 * サーバーが受け付ける上限（会話は20件まで、1件2,000字まで、設定の要約は600字まで、本文は64キロバイトまで）に合わせて、
 * 古いやりとりから外す。いまの質問は削らない：長すぎるときは送らずに、そう知らせる（呼ぶ側）。
 * 設定の要約は、利用者が「AIの回答に、この設定を使う」を入れているときだけ付ける。
 */
import type { ChatRequest, ChatTurn } from '../../../shared/chat.ts';

/** サーバーの上限（yukue/server/src/config.ts の既定、yukue/docs/server.md）。本文は、上限より少し小さくしておく */
export const CHAT_LIMITS = {
  maxMessages: 20,
  maxMessageChars: 2000,
  maxProfileChars: 600,
  maxScreenView: 40,
  maxScreenLabel: 200,
  maxBodyBytes: 60_000
} as const;

const utf8 = new TextEncoder();
const byteLength = (s: string): number => utf8.encode(s).length;

/**
 * max 字までに切る（サーバーと同じく、JavaScript の文字列の長さで数える）。切ったときは最後を「…」にする。
 * 絵文字などの2つで1文字のものは、途中で切らない。長すぎる過去のやりとりに使う（いまの質問には使わない）
 */
export function clipChars(text: string, max: number, mark = '…'): string {
  if (text.length <= max) return text;
  let end = max - mark.length;
  const c = text.charCodeAt(end - 1);
  if (end > 0 && c >= 0xd800 && c <= 0xdbff) end--;
  return text.slice(0, Math.max(0, end)) + mark;
}

/** 文字数（サーバーと同じく、JavaScript の文字列の長さで数える） */
export const questionLength = (q: string): number => q.trim().length;

export type BuiltRequest =
  | { ok: true; request: ChatRequest; /** 上限のために外した、古いやりとりの数 */ dropped: number }
  | { ok: false; reason: 'too_long'; chars: number; max: number };

export interface RequestParts {
  question: string;
  /** これまでのやりとり（古い順。いまの質問は含まない） */
  history: readonly ChatTurn[];
  screen?: { view: string; label: string };
  /** 設定の要約。送らないときは undefined */
  profile?: string;
}

export function buildChatRequest(parts: RequestParts, lim: typeof CHAT_LIMITS = CHAT_LIMITS): BuiltRequest {
  const question = parts.question.trim();
  if (question.length > lim.maxMessageChars) return { ok: false, reason: 'too_long', chars: question.length, max: lim.maxMessageChars };
  const past: ChatTurn[] = parts.history
    .filter(t => (t.role === 'user' || t.role === 'assistant') && t.text.trim())
    .map(t => ({ role: t.role, text: clipChars(t.text.trim(), lim.maxMessageChars) }));
  const total = past.length;
  let kept = past.slice(-(lim.maxMessages - 1));
  // 最初は利用者の質問から（サーバーも、はじめの返事は使わない）
  const fromUser = (turns: ChatTurn[]): ChatTurn[] => {
    const i = turns.findIndex(t => t.role === 'user');
    return i < 0 ? [] : turns.slice(i);
  };
  kept = fromUser(kept);
  const base: Omit<ChatRequest, 'messages'> = {};
  if (parts.screen) base.screen = { view: parts.screen.view.slice(0, lim.maxScreenView), label: clipChars(parts.screen.label, lim.maxScreenLabel) };
  const profile = parts.profile?.trim();
  if (profile) base.profile = clipChars(profile, lim.maxProfileChars);
  const build = (turns: ChatTurn[]): ChatRequest => ({ messages: [...turns, { role: 'user', text: question }], ...base });
  let request = build(kept);
  // 本文の大きさの上限に入るまで、古いやりとりから外す
  while (kept.length && byteLength(JSON.stringify(request)) > lim.maxBodyBytes) {
    kept = fromUser(kept.slice(1));
    request = build(kept);
  }
  return { ok: true, request, dropped: total - kept.length };
}

/* ---------- 設定の要約 ---------- */

// 設定の要約は、下書き（lib/draft.ts）とマイページの表示と同じ1つの関数（lib/aiProfile.ts）で作る。画面に出す文と、送る文が同じになるように
export { aiProfileSummary, profileForAi } from '../lib/aiProfile.ts';
