/**
 * かんたん応答の、過ぎた時期のことば（「今年」「先月」「2026年11月」「きのう」）の読み方。「先月成立した法律は？」（chat/bills.ts）に使う。
 * これから来る締切の時期（「今月中」「1月末」）は chat/dues.ts、予算の年度（「去年の予算」）は chat/asks.ts の yearsSaid
 */
import { dayText, fyLabel, fyOf, monthText, parseYmd } from '../lib/dates.ts';

/** 言われた時期。from・to は YYYY-MM-DD（どちらの日も入る。to は、きょうより先にしない）。name は、日付を添えた呼び方（「先月（11月）」） */
export interface Past {
  from: string;
  to: string;
  name: string;
}

/** 元号の、元年の前の年（令和8年は、2018 + 8） */
export const ERA_START: Readonly<Record<string, number>> = { 令和: 2018, 平成: 1988, 昭和: 1925 };

const YEAR = '(?:\\d{4}|(?:令和|平成|昭和)(?:元|\\d{1,2}))年';
const WORD_YEAR = '(?:(?:一昨|昨|去|今|本)年|おととし)';
/** 1つの時期のことば（長いものを先に） */
const ONE = `(?:(?:(?:${YEAR}|${WORD_YEAR})の?)?\\d{1,2}月(?:\\d{1,2}日)?|(?:一昨|昨|去|前|今|本)年度?|おととし|(?<!\\d)\\d{1,2}年前|先々月|先月|今月|先々週|先週|今週|一昨日|おととい|昨日|きのう|今朝|けさ|きょう|今日|本日|${YEAR}度?)`;
/** 過ぎた時期のことば（plain した質問に使う）。「から」「まで」「以降」が付けば、そこまで（「11月1日から11月15日まで」も）。読むのは pastSpan */
export const PAST = `(?:${ONE}(?:から(?:きょう|今日|いま|今(?![日月週年朝]))(?:まで)?|から${ONE}(?:まで|の?(?:間|あいだ))?|から|以降|以来|まで|以前)?)`;

/** 月や日が、はみ出していてもよい（0か月は、前の年の12月）。YYYY-MM-DD */
const day = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/** 時期のことば w（PAST に当たったもの）を読む。「11月から」は、きょうまで。「9月まで」は、はじめから。読めなければ null。まだ来ていない時期（2026年に聞いた「2027年」）も null */
export function pastSpan(w: string, today: string): Past | null {
  const span = spanSaid(w, today);
  return span && span.from <= today ? span : null;
}

/** まだ来ていない時期のことばか（2026年に聞いた「2027年」） */
export const notYet = (w: string, today: string): boolean => (spanSaid(w, today)?.from ?? '') > today;

function spanSaid(w: string, today: string): Past | null {
  // 「11月1日から11月15日まで」。「11月からきょうまで」は、下
  const both = /^(.+?)から(?!(?:きょう|今日|いま|今)(?:まで)?$)(.+?)(?:まで|の?(?:間|あいだ))?$/.exec(w);
  if (both) {
    const [a, b] = [pastSpan(both[1]!, today), spanSaid(both[2]!, today)];
    return a && b && a.from <= b.from ? { from: a.from, to: b.to, name: `${a.name}から${b.name}まで` } : null;
  }
  const end = /^(.+?)(?:(から.*|以降|以来)|(まで|以前))$/.exec(w);
  if (end) {
    const one = pastSpan(end[1]!, today);
    // 「きょうまで」は、いままでのぜんぶ
    return one && (end[2] ? { from: one.from, to: today, name: `${one.name}からきょうまで` } : { from: '', to: one.to, name: `${one.name}まで` });
  }
  const t = parseYmd(today);
  const fy = fyOf(today);
  if (!t || fy === null) return null;
  const past = (from: string, to: string, name: string): Past => ({ from, to: to < today ? to : today, name });
  const year = (y: number, word = ''): Past => past(day(y, 1, 1), day(y, 12, 31), word ? `${word}（${y}年）` : `${y}年`);
  const term = (y: number, word = ''): Past => past(day(y, 4, 1), day(y + 1, 3, 31), word ? `${word}（${fyLabel(y)}）` : fyLabel(y));
  const month = (y: number, m: number, word = ''): Past => {
    const said = monthText(day(y, m, 1).slice(0, 7), today);
    return past(day(y, m, 1), day(y, m + 1, 0), word ? `${word}（${said}）` : said);
  };
  const date = (d: string, word = ''): Past => past(d, d, word ? `${word}（${dayText(d, today)}）` : dayText(d, today));

  let m = /^(一昨|昨|去|前|今|本)年(度)?$/.exec(w);
  if (m) {
    const n = m[1] === '一昨' ? 2 : m[1] === '今' || m[1] === '本' ? 0 : 1;
    const word = `${n === 2 ? '一昨' : n ? (m[2] ? '昨' : '去') : '今'}年${m[2] ?? ''}`;
    return m[2] ? term(fy - n, word) : year(t.y - n, word);
  }
  if (w === 'おととし') return year(t.y - 2, w);
  m = /^(\d{1,2})年前$/.exec(w);
  if (m) return year(t.y - Number(m[1]), w);
  // 「去年の11月」は、年を数にして読む
  m = /^(?:(一昨|昨|去|今|本)年|おととし)の?(\d.*)$/.exec(w);
  if (m) return pastSpan(`${t.y - (!m[1] || m[1] === '一昨' ? 2 : /[今本]/.test(m[1]) ? 0 : 1)}年${m[2]}`, today);
  m = /^(今|先々?)月$/.exec(w);
  if (m) return month(t.y, t.m - (m[1]!.length - (m[1] === '今' ? 1 : 0)), w);
  m = /^(今|先々?)週$/.exec(w);
  if (m) {
    // 週は、月曜から日曜まで
    const mon = t.d - ((new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay() + 6) % 7) - 7 * (m[1] === '今' ? 0 : m[1]!.length);
    const [from, to] = [day(t.y, t.m, mon), day(t.y, t.m, mon + 6)];
    return past(from, to, `${w}（${dayText(from, today)}から${to < today ? dayText(to, today) : 'きょう'}まで）`);
  }
  if (/^(?:一昨日|おととい)$/.test(w)) return date(day(t.y, t.m, t.d - 2), 'おととい');
  if (/^(?:昨日|きのう)$/.test(w)) return date(day(t.y, t.m, t.d - 1), 'きのう');
  if (/^(?:今朝|けさ|きょう|今日|本日)$/.test(w)) return date(today, 'きょう');
  m = /^(?:(?:(\d{4})|(令和|平成|昭和)(元|\d{1,2}))年の?)?(?:(度)|(?:(\d{1,2})月(?:(\d{1,2})日)?)?)$/.exec(w);
  if (!m) return null;
  const said = m[1] ? Number(m[1]) : m[2] ? ERA_START[m[2]]! + (m[3] === '元' ? 1 : Number(m[3])) : 0;
  if (m[4]) return said ? term(said) : null;
  // 西暦に直した年が、言われた年のことだと分かるように（「平成30年（2018年）」）
  if (!m[5]) return said ? year(said, m[2] && m[2] !== '令和' ? `${m[2]}${m[3]}年` : '') : null;
  const mo = Number(m[5]);
  if (mo < 1 || mo > 12) return null;
  // 年を言っていない月は、もう来たほう（1月に聞いた「12月」は、前の年の12月）
  const y = said || (mo > t.m || (mo === t.m && Number(m[6] ?? 0) > t.d) ? t.y - 1 : t.y);
  if (!m[6]) return month(y, mo);
  const on = day(y, mo, Number(m[6]));
  return on.slice(5, 7) === String(mo).padStart(2, '0') ? date(on) : null;
}
