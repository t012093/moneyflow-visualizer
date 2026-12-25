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
