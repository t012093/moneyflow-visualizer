/**
 * かんたん応答の、いつまでの記録かを言う文。載せている情報が古いとき（lib/stale.ts：集めてから7日を過ぎた）だけ、ふだんとちがう言い方になる。
 * 動き・法律・公募・補助金の一覧は、そのあとのものが入っていないので、「最近」「いま」とだけ言うと、読む人は、きょうのことと受け取る。
 * 予算の額（年度で言う）と、制度の説明（公式ページで確かめた日を自分で持つ）には付けない
 */
import { staleOf, staleText, type Stale } from '../lib/stale.ts';
import type { ChatContext } from './types.ts';

type Ctx = Pick<ChatContext, 'model' | 'today'>;

/** 動きと案件が古ければ、その日と日数 */
export const oldOf = ({ model, today }: Ctx): Stale | null => staleOf(model.data.updates.generatedAt, today);

/** 古ければ old、新しければ fresh */
export const byAge = <T>(ctx: Ctx, fresh: T, old: T): T => (oldOf(ctx) ? old : fresh);

/** 動きや補助金を並べる答えの、はじめの1行（改行つき。「載せている情報は、12月17日（木）までのものです（8日前）。…」）。新しければ '' */
export function oldLead({ model, today }: Ctx): string {
  const text = staleText(model.data.updates.generatedAt, today);
  return text ? `${text}\n` : '';
}

/** 答えの文を、はじめの1行（oldLead）と、そのあとに分ける */
export function cutOld(text: string, ctx: Ctx): [string, string] {
  const lead = oldLead(ctx);
  return lead && text.startsWith(lead) ? [lead, text.slice(lead.length)] : ['', text];
}

/** 受付中の補助金（Jグランツ）の数の1行。古ければ、いつまでに集めた分の数かと、そのあとのものは数えていないこと */
export function grantsNow({ model, today }: Ctx, n: number): string {
  const old = staleOf(model.data.jgrants.generatedAt, today);
  if (!old) return `受付中の補助金（Jグランツ）は${n}件です。`;
  return `${old.day}までに集めた補助金（Jグランツ）のうち、いま受付中${n ? `は${n}件です` : 'のものはありません'}。そのあとに始まった補助金は、入っていません。`;
}
