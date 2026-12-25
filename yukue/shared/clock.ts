/**
 * 締切の時刻（日本時間、HH:MM）を、日付のすぐあとに続けて書く形にする：「17時」「16時30分」「正午」（日付の書き方の決まり：docs/dates.md）。
 * その日の終わり（23:59・24:00）と、時刻として読めないものは ''（日付だけを書く）。
 * 収集システムの説明の文・画面・AIのサーバーの道具が、どれもこれを使う
 */
export function clockText(time: string | null | undefined): string {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time ?? '');
  if (!m || time === '23:59') return '';
  if (time === '12:00') return '正午';
  return `${Number(m[1])}時${m[2] === '00' ? '' : `${Number(m[2])}分`}`;
}

/** 受付の文（「受付中 ・ 2026年12月25日 15時30分まで」）に書いてある、締切の時刻（15:30）。無ければ null */
export function saidTime(text: string | null | undefined): string | null {
  const m = /(\d{1,2})時(?:(\d{1,2})分)?\s*まで/.exec(text ?? '');
  return m ? `${m[1]?.padStart(2, '0')}:${(m[2] ?? '').padStart(2, '0')}` : null;
}

/**
 * 締切の時刻（日本時間、HH:MM）が来る瞬間（1970年からのミリ秒）。時刻の無い締切（その日の終わりまで）と、読めない日付は null。
 * 画面（web/src/lib/timeUp.ts）とAIのサーバー（server/src/tools.ts）は、この瞬間から「締切を過ぎた」と言う
 */
export function closeMoment(day: string | null | undefined, time: string | null | undefined): number | null {
  if (!day || !clockText(time)) return null;
  const midnight = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return null;
  return Date.parse(`${day}T${time}:00+09:00`);
}

/** 締切を、早い順に並べるための文字。時刻の無い締切は、その日のいちばんあと。締切の無いものは、いちばんうしろ */
export const closeOrder = (day: string | null | undefined, time: string | null | undefined): string => (day ? `${day}T${clockText(time) ? time : '24:00'}` : '9999');
