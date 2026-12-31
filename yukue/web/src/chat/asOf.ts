/**
 * かんたん応答の、いつまでの記録かを言う文。載せている情報が古いとき（lib/stale.ts：集めてから7日を過ぎた）だけ、ふだんとちがう言い方になる。
 * 動き・法律・公募・補助金の一覧は、そのあとのものが入っていないので、「最近」「いま」とだけ言うと、読む人は、きょうのことと受け取る。
 * 予算の額（年度で言う）と、制度の説明（公式ページで確かめた日を自分で持つ）には付けない
 */
import { COLLECT_RULE } from '../lib/about.ts';
import { collectedText, dayText, fyLabel, fyOf, jstDayOf } from '../lib/dates.ts';
import { asRecorded, laterText, staleOf, staleText, type Stale } from '../lib/stale.ts';
import { argText } from '../state/route.ts';
import type { Matter, UpdateItem } from '../types.ts';
import type { DataAsk } from './asks.ts';
import type { ChatContext, ChatReply } from './types.ts';

type Ctx = Pick<ChatContext, 'model' | 'today'>;

/** その動き・案件（of）の記録が古ければ、いつまでのものかと、その日数（model.recordedAt：国会の議案と、人が確かめて書いた動きは、集めた日より新しいことがある）。of が無ければ、動きを集めた日 */
export const oldOf = ({ model, today }: Ctx, of?: Matter | UpdateItem): Stale | null => staleOf(of ? model.recordedAt(of) : model.data.updates.generatedAt, today);

/** 古ければ old、新しければ fresh */
export const byAge = <T>(ctx: Ctx, fresh: T, old: T): T => (oldOf(ctx) ? old : fresh);

/** 動きや補助金を並べる答えの、はじめの1行（改行つき。「載せている情報は、12月17日（木）までのものです（8日前）。…」）。新しければ '' */
export function oldLead({ model, today }: Ctx): string {
  const text = staleText(model.data.updates.generatedAt, today, model.later);
  return text ? `${text}\n` : '';
}

/** 補助金の締切を並べる答えの、はじめの1行（oldLead と同じ文）。補助金を集めた日が、動きとちがえば、補助金の日で */
export function oldGrants({ model, today }: Ctx): string[] {
  const [grants, moves] = [model.data.jgrants.generatedAt, model.data.updates.generatedAt];
  const text = staleText(grants, today, jstDayOf(grants) === jstDayOf(moves) ? model.later : null);
  return text ? [text] : [];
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
  return `${old.day}までに集めた補助金（Jグランツ）のうち、いま受付中${n ? `は${n}件です` : 'のものはありません'}。${LATE_GRANTS}`;
}
const LATE_GRANTS = 'そのあとに始まった補助金は、入っていません。';

/**
 * 受付中の補助金（Jグランツ）を、ことばや地域で絞った数の1行。what は絞り方と数（「名前に「観光」とあるのは3件です。」）、at は新しいときのつなぎ（「には」のほうが合う文もある）。
 * 古ければ、いつまでに集めた分のうちかと、そのあとのものは入っていないこと（grantsNow と同じ言い方）
 */
export function grantsSay({ model, today }: Ctx, what: string, at = 'で'): string {
  const old = staleOf(model.data.jgrants.generatedAt, today);
  return old ? `${old.day}までに集めた補助金（Jグランツ）のうち、いま受付中で、${what}${LATE_GRANTS}` : `受付中の補助金（Jグランツ）${at}、${what}`;
}

/** 制度といっしょに「ありません」と言う文のあとに添える、補助金をいつまでに集めたか。新しければ '' */
export function grantsTill({ model, today }: Ctx): string {
  const old = staleOf(model.data.jgrants.generatedAt, today);
  return old ? `補助金は、${old.day}までに集めたものです。` : '';
}

/** 古い記録の文の終わり */
export const REST = 'そのあとの動きは、入っていません。';

/** 段階のことを言う答えに添える1行（「12月17日（木）までの記録です。そのあとの動きは、入っていません。」）。新しければ、何も添えない */
export function oldRecord(ctx: Ctx, of?: Matter | UpdateItem): string[] {
  const old = oldOf(ctx, of);
  return old ? [`${old.day}までの記録です。${REST}`] : [];
}

/** 案件のいまの段階の文。新しければ fresh（「いまは「…」の段階です。」）。古ければ「12月17日（木）までの記録では、「…」の段階です。そのあとの動きは、入っていません。」 */
export function stageNow(word: string, fresh: string, ctx: Ctx, of?: Matter | UpdateItem): string {
  const old = oldOf(ctx, of);
  return old ? `${old.day}までの記録では、「${word}」の段階です。${REST}` : fresh;
}

/** 審議が止まった案件の状況の文。古ければ「12月17日（木）までの記録では、状況は「参議院議了」です。そのあとの動きは、入っていません。」 */
export function statusNow(label: string, ctx: Ctx, of?: Matter | UpdateItem): string {
  const old = oldOf(ctx, of);
  return old ? `${old.day}までの記録では、状況は「${label}」です。${REST}` : `いまの状況は「${label}」です。`;
}

/** 議案の説明の「いまは参議院で審議中です。」を、古ければ、集めた日のことに（画面の行と同じ決まり：lib/stale.ts の asRecorded） */
export const pastNow = (text: string, { model, today }: Ctx, of: Matter | UpdateItem): string => asRecorded(text, model.recordedAt(of), today);

/**
 * 載せている情報が、いつのものか（「最終更新はいつ？」「データは古くない？」「何年度の予算？」：asks.ts の dataAsk）。
 * 集めた日時とその古さ・そのあとは入っていないこと。予算の額は年度、制度は公式ページで確かめた日で言う。画面は動かさず、ボタンだけ。
 * 集めた日時が読めなければ null（どこに書いてあるかだけの答え：local.ts の ansSite）
 */
export function ansDataAge({ of, often }: DataAsk, { model, state, today }: ChatContext): ChatReply | null {
  const { fy, data } = model;
  const at = collectedText(data.updates.generatedAt, today);
  const calls = collectedText(data.jgrants.generatedAt, today);
  if (!at) return null;
  const gathered = `${calls && calls !== at ? `動きは、${at}に集めたものです。受付中の補助金は、${calls}に集めたものです。` : `動きと補助金は、${at}に集めたものです。`}${laterText(model.later, today) || 'そのあとのことは、入っていません。'}`;
  const now = fyOf(today) ?? 0;
  const money = `国の予算の額は、${fy.label}の当初予算です。${now > fy.years.at(-1)! ? `今年度（${fyLabel(now)}）の予算は、まだこのサイトに入っていません。` : ''}`;
  // 開いている制度（「この情報はいつのもの？」）
  const p = state.view === 'find' && state.arg ? model.programs.find(x => x.id === argText(state.arg)) : undefined;
  const checked = p?.checkedAt ? `${p.name}の説明は、${dayText(p.checkedAt, today)}に公式ページで確かめた内容です。` : '制度の説明には、公式ページで確かめた日を、制度ごとに書いています。';
  const lines =
    of === 'project'
      ? ['事業と支出先は、年に数回、手で取り込みます。最後に取り込んだ日は、「このサイトについて」に書いています。']
      : of === 'budget'
        ? [money]
        : of === 'program' || (of === 'all' && p && !often)
          ? [checked, gathered]
          : [gathered, ...(often ? [COLLECT_RULE] : of === 'grant' ? [checked] : of === 'all' ? [money] : [])];
  return { text: lines.join('\n'), actions: [{ label: '「このサイトについて」を開く', run: { kind: 'view', view: 'about', arg: 'about-sources' } }] };
}
