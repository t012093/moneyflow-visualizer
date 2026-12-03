/**
 * 「AIに聞く」でサーバーに送るもの（ChatRequest）を組み立てる。
 * サーバーが受け付ける上限（会話は20件まで、1件2,000字まで、設定の要約は600字まで、本文は64キロバイトまで）に合わせて、
 * 古いやりとりから外す。いまの質問は削らない：長すぎるときは送らずに、そう知らせる（呼ぶ側）。
 * 設定の要約は、利用者が「AIの回答に、この設定を使う」を入れているときだけ付ける。
 */
import type { ChatRequest, ChatTurn } from '../../../shared/chat.ts';
import { AIMS, BFORM, INCOME, INDUSTRY, KIDS, KIND, KOYO, OFORM, WORK } from '../content.ts';
import { PROFILE_FIELDS, type Profile, type ProfileField } from '../lib/profile.ts';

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

const FIELD_LABEL: Record<ProfileField, string> = {
  kids: '子ども',
  work: '働き方',
  koyo: '雇用保険',
  income: '世帯の年収のめやす',
  bform: '事業の形',
  industry: '業種',
  years: '創業からの年数',
  staff: '人数',
  aims: '取り組みたいこと',
  oform: '団体の形'
};

/** 数の入力（従業員の数・創業からの年数）。数字だけのときに使う */
const num = (v: string): string | null => (/^\d{1,6}$/.test(v.trim()) ? String(Number(v.trim())) : null);

function fieldText(pf: Profile, f: ProfileField): string | null {
  switch (f) {
    case 'kids':
      return pf.kids.length ? pf.kids.map(k => KIDS[k]).join('・') : null;
    case 'work':
      return pf.work ? WORK[pf.work] : null;
    case 'koyo':
      return pf.koyo ? KOYO[pf.koyo] : null;
    case 'income':
      return pf.income ? INCOME[pf.income] : null;
    case 'bform':
      return pf.bform ? BFORM[pf.bform] : null;
    case 'industry':
      return pf.industry ? INDUSTRY[pf.industry] : null;
    case 'years': {
      const n = num(pf.years);
      return n == null ? null : n + '年';
    }
    case 'staff': {
      const n = num(pf.staff);
      return n == null ? null : n + '人';
    }
    case 'aims':
      return pf.aims.length ? pf.aims.map(a => AIMS[a]).join('・') : null;
    case 'oform':
      return pf.oform ? OFORM[pf.oform] : null;
  }
}

/**
 * AIに渡す設定の要約（マイページの項目の名前と、えらんだものの言い方。600字まで）。
 * 立場をえらんでいなければ空。その立場の画面にない項目（ほかの立場のときに入れた値）は入れない。
 * 例：「立場：個人／住んでいる都道府県：東京都／子ども：小・中学生／働き方：会社員・公務員」
 */
export function aiProfileSummary(pf: Profile): string {
  if (!pf.kind) return '';
  const parts = [`立場：${KIND[pf.kind]}`];
  if (pf.pref.trim()) parts.push(`${pf.kind === 'person' ? '住んでいる' : '活動している'}都道府県：${pf.pref.trim().slice(0, 10)}`);
  for (const f of PROFILE_FIELDS[pf.kind]) {
    const v = fieldText(pf, f);
    if (!v) continue;
    const label = f === 'staff' ? (pf.kind === 'npo' ? '職員の数' : '従業員の数') : FIELD_LABEL[f];
    parts.push(`${label}：${v}`);
  }
  return clipChars(parts.join('／'), CHAT_LIMITS.maxProfileChars);
}

/** 送る設定の要約。利用者が「AIの回答に、この設定を使う」を切っているとき、何も入れていないときは undefined */
export function profileForAi(pf: Profile): string | undefined {
  if (!pf.useInAi) return undefined;
  return aiProfileSummary(pf) || undefined;
}
