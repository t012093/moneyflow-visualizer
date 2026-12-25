/**
 * Jグランツの補助金の行に出すもの：いつまで・対象の地域と規模・金額。どれも純粋な関数（「きょう」は引数で受け取る）。
 * prog は、同じ公募の、人が確かめた制度（lib/callProgram.ts の grantProgram。無ければ null）
 */
import type { JGrant } from '../types.ts';
import { dayText, farDeadline } from './dates.ts';
import { grantDue, type DueView } from './due.ts';
import { fmtYen } from './format.ts';
import { areaLabel, grantClock, grantUntil, jgrantPhase, type GrantProgram } from './jgrants.ts';

/**
 * いつまで。受付の始まる前なら「受付前」と始まる日、同じ公募の制度が受付を終えていれば「受付終了」。締切が載っていなければ「受付中」。
 * 先に済ませる手順の期限を過ぎたもの（依頼済みの人だけが申請できる）は、制度の行と同じく、締切の数のまま（そのことは行の中の1文で言う）。
 * 締切の時刻が分かれば、それも（「17時まで」：grantClock）
 */
export function grantWhen(g: Pick<JGrant, 'start' | 'end' | 'endTime' | 'procedure' | 'timeUp'>, today: string, prog: GrantProgram | null = null): DueView {
  const phase = jgrantPhase(g, today, prog);
  if (phase === 'closed' && prog) return { word: '受付終了', soon: false, over: true };
  if (phase === 'soon' && g.start) return { word: '受付前', date: dayText(g.start, today), rest: 'から', soon: false, over: false };
  return grantDue(g, today, grantClock(g, prog)) ?? { word: '受付中', rest: '締切の記載なし', soon: false, over: false };
}

/**
 * 名前の下：対象の地域、規模、受付の始まる前なら締切（1つずつ。「規模：」のすぐあとで折らないように、画面では1つをひとまとまりに置く）。
 * area は、一覧をしぼっている地域（多くの地域が並ぶとき、その名前を前に出す）
 */
export function grantSub(g: Pick<JGrant, 'area' | 'employees' | 'start' | 'end' | 'endTime' | 'procedure' | 'timeUp'>, today: string, area = ''): string[] {
  const parts = [`対象の地域：${areaLabel(g.area, 8, area) || '記載なし'}`];
  if (g.employees) parts.push(`規模：${g.employees}`);
  if (g.end && jgrantPhase(g, today) === 'soon') parts.push(`締切：${farDeadline(g.end, today) ? grantUntil(g.end, today) : `${dayText(g.end, today)}${grantClock(g)}`}`);
  return parts;
}

/** 金額：「上限200万円」。載っていなければ null（行には「上限額の記載なし」と出す） */
export function grantAmt(g: Pick<JGrant, 'maxAmount'>): string | null {
  const yen = fmtYen(g.maxAmount);
  return yen ? `上限${yen}` : null;
}
