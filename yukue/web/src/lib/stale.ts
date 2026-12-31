/**
 * 載せている情報が古くなったこと。データは毎日集めるので、いちばん新しい収集が画面の日より1週間より前なら、そのあとの動きと補助金は
 * 入っていない（集めるしくみが止まっている）。それを、情報を使う画面の帯・ホーム・開いた案件・ページの終わりで言う（components/StaleLine.tsx）。
 * かんたん応答も同じ文を使うので、画面の部品には頼らない。AIのサーバーは、同じ文を自分で持つ（server/src/text.ts の staleNote。stale.test.ts が、
 * 同じ例で両方を確かめる）
 */
import { plainRecord } from '../../../shared/dietWords.ts';
import type { LaterRecords } from '../../../shared/recorded.ts';
import { dayText, daysBetween, jstDayOf } from './dates.ts';

/** 集めた日から、この日数を過ぎたら古い（7日前までは言わない） */
export const STALE_DAYS = 7;

export interface Stale {
  /** いつまでの情報か：「12月17日（木）」（年がちがえば年から） */
  day: string;
  /** 何日前か */
  age: number;
}

/** 古ければ、その日と日数。新しい・日時が読めない・画面の日のほうが前（時計がちがう端末）なら null */
export function staleOf(iso: string | null | undefined, today: string): Stale | null {
  const ymd = jstDayOf(iso);
  const age = ymd ? daysBetween(ymd, today) : null;
  return ymd && age !== null && age > STALE_DAYS ? { day: dayText(ymd, today), age } : null;
}

/**
 * 古いことの1文：「載せている情報は、12月17日（木）までのものです（8日前）。そのあとの動きや補助金は、入っていません。」。古くなければ null。
 * later は、そのあとの分として入っているもの（shared/recorded.ts）。あれば「そのあとの分は、法律・法案と、予算・税のおもな動きだけが入っています（12月31日（木）まで）。」
 */
export function staleText(iso: string | null | undefined, today: string, later: LaterRecords | null = null): string | null {
  const s = staleOf(iso, today);
  return s && `載せている情報は、${s.day}までのものです（${s.age}日前）。${laterText(later, today) || 'そのあとの動きや補助金は、入っていません。'}`;
}

/**
 * 古いことを、電話の幅の帯で言う短い形：「12月17日（木）までの情報です。そのあとの分は、おもな動きだけです。」。古くなければ null。
 * 一覧の1件めの題を、最初の画面に入れるため（docs/design.md）。何が入っているかまでは、広い幅の帯で言う
 */
export function staleShortText(iso: string | null | undefined, today: string, later: LaterRecords | null = null): string | null {
  const s = staleOf(iso, today);
  return s && `${s.day}までの情報です。そのあとの分は、${laterText(later, today) ? 'おもな動きだけです' : '入っていません'}。`;
}

/** 集めた日よりあとの分として、何が入っているか：「そのあとの分は、法律・法案の動きだけが入っています（12月31日（木）まで）。」。無ければ '' */
export function laterText(later: LaterRecords | null, today: string): string {
  const till = later && jstDayOf(later.at);
  return till ? `そのあとの分は、${later.what}だけが入っています（${dayText(till, today)}まで）。` : '';
}

/** 国会の法律・法案の記録が古いことの1文。ほかの動きと同じ日に集めたものなら、同じ文（staleText）。古くなければ null */
export function staleBillText(mattersAt: string | null | undefined, updatesAt: string | null | undefined, today: string): string | null {
  const s = staleOf(mattersAt, today);
  if (!s || jstDayOf(mattersAt) === jstDayOf(updatesAt)) return staleText(mattersAt, today);
  return `法律と法案の記録は、${s.day}までのものです（${s.age}日前）。そのあとの動きは、入っていません。`;
}

/** 数や一覧に添える：集めた日までの分だけ。after は、入っていないもの（「に始まった募集」「の発表」） */
export function staleSetText(iso: string | null | undefined, today: string, after: string): string | null {
  const s = staleOf(iso, today);
  return s && `${s.day}までに集めた分です。そのあと${after}は、入っていません。`;
}

/** 受付中の補助金の数に添える：数は、集めた日までの分だけ（そのあとに始まったものは数えていない） */
export const staleGrantsText = (iso: string | null | undefined, today: string): string | null => staleSetText(iso, today, 'に始まった補助金');

/**
 * 集める仕組みが議案の説明に書く文の「いま」（「いまは参議院で審議中です。」「いまの状況は「参議院議了」です。」：collector/src/sources/shugiin.ts）を、
 * 古ければ、集めた日のことに（「12月17日（木）の時点では、参議院で審議中です。」）。新しければ、そのまま。
 * 国会だけのことば（「参議院議了」）は、どちらでも、ふだんのことばに（shared/dietWords.ts）
 */
export function asRecorded(text: string, iso: string | null | undefined, today: string): string {
  const s = staleOf(iso, today);
  const plain = plainRecord(text);
  return s ? plain.replace(/いまは(?=[^。「」]*審議中(?:です)?。)/g, `${s.day}の時点では、`).replace(/いまの状況は/g, `${s.day}の時点の状況は`) : plain;
}

/** 案件の段階に添える：「12月17日（木）までの記録です。」 */
export function staleRecordText(iso: string | null | undefined, today: string): string | null {
  const s = staleOf(iso, today);
  return s && `${s.day}までの記録です。`;
}
