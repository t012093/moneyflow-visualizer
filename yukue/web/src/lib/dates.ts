/**
 * 日付の扱いと書き方。画面に出す日付は、どれも日本時間（UTC+9、夏時間なし）。
 * 日付・締切・年度・集めた日時を画面と答えに書くのは、この節の関数だけ（決まりは docs/dates.md）：
 *   ・年は4けた（「2026」）か、元号つきの年度（「令和8年度」）。「25.08」「26.04」「27年」のような2けたの年は書かない
 *   ・文と一覧の日：「12月5日（土）」。きょう（画面の日）と年がちがえば「2027年2月1日（月）」（dayText）
 *   ・線・印・表のます目で長い形が入らないところだけ、短い形：「12.05」「2026.12.05」「2026.04」「2027年」（dayCompact・monthCompact）
 *   ・曜日は「（土）」の形だけ
 *   ・年度は「令和8年度」。西暦を添えるときは「令和8年度（2026年度）」（fyLabel・fyFull）
 *   ・締切は「締切 12月21日（月）・あと16日」（deadlineLabel）
 *   ・集めた日時は「12月5日（土）7:05（3日前）」。きょうなら「（きょう）」（collectedText）
 */
import { isDayOnly } from '../../../shared/recorded.ts';

const DOW = '日月火水木金土';
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Ymd {
  y: number;
  m: number;
  d: number;
}

/** 'YYYY-MM-DD' を読む。形式がちがうときは null */
export function parseYmd(s: string | null | undefined): Ymd | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

const utcOf = (p: Ymd): number => Date.UTC(p.y, p.m - 1, p.d);
const dowOf = (p: Ymd): string => DOW[new Date(utcOf(p)).getUTCDay()] ?? '';
const pad2 = (n: number): string => String(n).padStart(2, '0');

/** JavaScript の日時が表せるいちばん遠い時刻（1970年からのミリ秒。前後とも） */
const MAX_TIME_MS = 8.64e15;

/**
 * この節の関数が扱える時刻か（1970年からのミリ秒）。日本時間にして、年が4けた（0000〜9999年）の範囲。
 * これより遠い時刻（こわれた・手で書きかえた保存の値など）は、日本時間に直すと JavaScript の日時の外に出て止まったり、
 * 「+275760-09-13」のように、ほかの日付とくらべられない形になったりする
 */
export function isUsableTime(t: number): boolean {
  if (!Number.isFinite(t)) return false;
  const j = t + JST_OFFSET_MS;
  return Math.abs(j) <= MAX_TIME_MS && /^\d{4}-/.test(new Date(j).toISOString());
}

/** ISO 8601 の日時が読めて、この節の関数で扱えるか */
export function isUsableIso(iso: string | null | undefined): boolean {
  return !!iso && isUsableTime(Date.parse(iso));
}

/** きょうの日付（日本時間）を 'YYYY-MM-DD' で */
export function todayJst(now: Date = new Date()): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** from から to までの日数（to が先なら正）。読めない日付があれば null */
export function daysBetween(from: string, to: string): number | null {
  const a = parseYmd(from);
  const b = parseYmd(to);
  if (!a || !b) return null;
  return Math.round((utcOf(b) - utcOf(a)) / DAY_MS);
}

/** ISO 8601 の日時が、日本時間で何日か（'YYYY-MM-DD'）。読めないとき・扱える範囲の外（isUsableTime）のときは null */
export function jstDayOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return isUsableTime(t) ? todayJst(new Date(t)) : null;
}

export interface Stamp {
  /** 2026.11.24（データの形。画面には、このまま出さない：dateTimeText・collectedText） */
  date: string;
  /** 火 */
  dow: string;
  /** 18:00 */
  time: string;
  /** 2026-11-24 */
  ymd: string;
}

/** ISO 8601 の日時を、日本時間の日付と時刻にする。読めないとき・扱える範囲の外（isUsableTime）のときは null */
export function stampJst(iso: string | null | undefined): Stamp | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!isUsableTime(t)) return null;
  const d = new Date(t + JST_OFFSET_MS);
  const ymd = d.toISOString().slice(0, 10);
  return {
    ymd,
    date: ymd.replace(/-/g, '.'),
    dow: DOW[d.getUTCDay()] ?? '',
    time: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`
  };
}

/** 'YYYY-MM'（日の分からない日付）を読む。形式がちがうときは null */
function parseYm(s: string | null | undefined): { y: number; m: number } | null {
  const m = s ? /^(\d{4})-(\d{2})$/.exec(s) : null;
  if (!m) return null;
  const mo = Number(m[2]);
  return mo >= 1 && mo <= 12 ? { y: Number(m[1]), m: mo } : null;
}

/** 年を書かずにすむか：きょう（画面の日）と同じ年のときだけ。きょうが読めなければ、年を書く */
const thisYear = (y: number, today: string): boolean => parseYmd(today)?.y === y;

/* ---------- 日 ---------- */

/** 文と一覧の日付：「12月5日（土）」。きょうと年がちがえば「2027年2月1日（月）」。読めなければ、そのまま */
export function dayText(ymd: string, today: string): string {
  const p = parseYmd(ymd);
  return p ? `${thisYear(p.y, today) ? '' : `${p.y}年`}${p.m}月${p.d}日（${dowOf(p)}）` : ymd;
}

/** 段階の線の、日付（曜日は書かない）：「12月14日」。きょうと年がちがえば「2027年4月1日」。読めなければ、そのまま */
export function dayPlain(ymd: string, today: string): string {
  const p = parseYmd(ymd);
  return p ? `${thisYear(p.y, today) ? '' : `${p.y}年`}${p.m}月${p.d}日` : ymd;
}

/** 日付を分けて置くとき（「政策の動き」の、いつからの列：年、月日、曜日を、行を変えて出す）。読めなければ null */
export function dayParts(ymd: string | null | undefined): (Ymd & { md: string; dow: string }) | null {
  const p = parseYmd(ymd);
  return p && { ...p, md: `${p.m}月${p.d}日`, dow: dowOf(p) };
}

/** 短い形（線・印・表のます目で、長い形が入らないところだけ）：「12.05」。きょうと年がちがえば「2026.12.05」。読めなければ、そのまま */
export function dayCompact(ymd: string, today: string): string {
  const p = parseYmd(ymd);
  return p ? `${thisYear(p.y, today) ? '' : `${p.y}.`}${pad2(p.m)}.${pad2(p.d)}` : ymd;
}

/* ---------- 月・年 ---------- */

/** 文の中の月（日の分からない日付 'YYYY-MM'）：「6月」。きょうと年がちがえば「2025年8月」。読めなければ、そのまま */
export function monthText(ym: string, today: string): string {
  const p = parseYm(ym);
  return p ? `${thisYear(p.y, today) ? '' : `${p.y}年`}${p.m}月` : ym;
}

/** 月の短い形：「2026.04」（いつも年つき）。読めなければ、そのまま */
export function monthCompact(ym: string): string {
  const p = parseYm(ym);
  return p ? `${p.y}.${pad2(p.m)}` : ym;
}

/**
 * 出来事の日付を文で（'YYYY-MM-DD' は dayText、日の分からない 'YYYY-MM' は monthText）。
 * どちらでもない書き方（「12月下旬」など）は、そのまま
 */
export function eventDateLabel(d: string, today: string): string {
  return parseYm(d) ? monthText(d, today) : dayText(d, today);
}

/**
 * データの短い日付の、読み上げの形。文の中の日付と同じ決まり（dayText・monthText）で書く：「2025.12.26」→「2025年12月26日（金）」、
 * 「〜2026.04」→「4月まで」（きょうと年がちがえば「2026年4月まで」）。ほかのことば（「いまここ」「2027年」）は、そのまま
 */
export function spokenDay(d: string, today: string): string {
  const m = /^(〜?)(\d{4})\.(\d{1,2})(?:\.(\d{1,2}))?$/.exec(d);
  if (!m) return d;
  const iso = [m[2], m[3]?.padStart(2, '0'), m[4]?.padStart(2, '0')].filter(Boolean).join('-');
  return `${m[4] ? dayText(iso, today) : monthText(iso, today)}${m[1] ? 'まで' : ''}`;
}

/** 段階の線に載せる短い日付（'YYYY-MM-DD' は dayCompact、'YYYY-MM' は monthCompact） */
export function trackDate(d: string, today: string): string {
  return parseYm(d) ? monthCompact(d) : dayCompact(d, today);
}

/**
 * 予定（calendar.json）の when が、date と同じ日を指しているか。データの短い形（「12.14 月」「12.14」「12/14」）の月と日が
 * date と同じなら true。日の決まっていない書き方（「12月下旬」「例年の時期」）は false
 */
function sameDayWhen(when: string, date: string): boolean {
  const p = parseYmd(date);
  const m = /^(\d{1,2})[./](\d{1,2})(?:\s*[（(]?[日月火水木金土][)）]?)?$/.exec(when.trim());
  return !!p && !!m && Number(m[1]) === p.m && Number(m[2]) === p.d;
}

/**
 * 予定の日付のことば。when が空か、date と同じ日を指すなら、date から書く（dayText。exact：true）。
 * 日の決まっていない予定（「12月下旬」）は、データのことばのまま（exact：false。date は並べ替えのための日で、その日とは言わない）
 */
export function calendarWhen(c: { date: string; when?: string | null }, today: string): { text: string; exact: boolean } {
  const when = c.when?.trim() ?? '';
  if (!when || sameDayWhen(when, c.date)) return { text: parseYmd(c.date) ? dayText(c.date, today) : when, exact: !!parseYmd(c.date) };
  return { text: when, exact: false };
}

/** 予定のことばの中の、月と、その中の時期か日（「12月下旬」「2027年1月」「12月20日」「12月20日ごろ」） */
const WHEN_MONTH = /(?:(\d{4})年)?(\d{1,2})月(?:(上旬|初旬|中旬)|(\d{1,2})日(?!ごろ|頃|前後))?/g;

/**
 * 予定が、いつまで「これから」か（YYYY-MM-DD。この日を過ぎたら、一覧から外す）。日の決まった予定は、その日。
 * 日の決まっていない予定の date は並べ替えのための日なので、ことばの時期の終わりまで：上旬は10日、中旬は20日、下旬と月だけのものは月の終わり。
 * 時期が2つあれば（「12月下旬〜1月上旬」）あとのほう。読めないことば（「春ごろ」）は、date の月の終わりまで。date より前にはならない
 */
export function calendarEnd(c: { date: string; when?: string | null }): string {
  const p = parseYmd(c.date);
  const when = c.when?.trim() ?? '';
  if (!p || !when || sameDayWhen(when, c.date)) return c.date;
  const last = [...when.normalize('NFKC').matchAll(WHEN_MONTH)].at(-1);
  const m = last ? Number(last[2]) : p.m;
  // 年を書いていない月は、date にいちばん近い年の月（date が12月で、ことばが「1月上旬」なら、次の年）
  const y = last?.[1] ? Number(last[1]) : p.y + (m - p.m > 6 ? -1 : p.m - m > 6 ? 1 : 0);
  const part = last?.[3];
  const day = part ? (part === '中旬' ? 20 : 10) : last?.[4] ? Number(last[4]) : new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${pad2(m)}-${pad2(day)}`;
  return parseYmd(end) && end > c.date ? end : c.date;
}

/* ---------- 時刻・日時・集めた日時 ---------- */

/** 時刻：「7:05」（時は0で埋めない）。読めない日時は null */
export function timeText(iso: string | null | undefined): string | null {
  const s = stampJst(iso);
  return s ? `${Number(s.time.slice(0, 2))}:${s.time.slice(3)}` : null;
}

/** 日時：「12月5日（土）7:05」（日は dayText）。日だけが分かっている記録なら「12月5日（土）」（shared/recorded.ts の isDayOnly）。読めない日時は null */
export function dateTimeText(iso: string | null | undefined, today: string): string | null {
  const p = collectedParts(iso, today);
  return p && `${p.day}${p.time}`;
}

/** 期間の終わりの日（「2027年4月1日から2029年3月31日まで」の2つめ） */
const SPAN_END = /(\d{4}年\d{1,2}月(?:\d{1,2}日)?から)\d{4}年\d{1,2}月(?:\d{1,2}日)?(?=まで)/g;

/**
 * 文が、きょうより先の日か月（「2027年4月1日」「2027年1月末」）を言っているか。年の無い日付（「12月から」）は、いつの年か分からないので数えない。
 * 期間は、始まりの日だけを見る（始まったあとは、もう「これから」のことではない）
 */
export function namesLaterDay(text: string, today: string): boolean {
  return [...text.replace(SPAN_END, '$1').matchAll(/(\d{4})年(\d{1,2})月(?:(\d{1,2})日)?/g)].some(([, y, m, d]) => {
    const ymd = [y, pad2(Number(m)), ...(d ? [pad2(Number(d))] : [])].join('-');
    return ymd > today.slice(0, ymd.length);
  });
}

/** 文が言っている期間（「2027年1月15日から3月31日まで」）の終わりが、きょうか、きょうより先か。終わりの日に年が無ければ、始まりの日のあとの、その日 */
export function spanAhead(text: string, today: string): boolean {
  return [...text.matchAll(/(\d{4})年(\d{1,2})月(\d{1,2})日(?:（.）)?から(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日(?:（.）)?まで/g)].some(([, y, m, d, y2, m2, d2]) => {
    const [from, to] = [`${pad2(Number(m))}-${pad2(Number(d))}`, `${pad2(Number(m2))}-${pad2(Number(d2))}`];
    return `${y2 ?? Number(y) + (to < from ? 1 : 0)}-${to}` >= today;
  });
}

/** その日が、きょうから何日前か：「きょう」「きのう」「3日前」。読めないとき・先の日（端末の時計が、集めた日より前）のときは null */
export function ageText(ymd: string, today: string): string | null {
  const n = daysBetween(ymd, today);
  if (n == null || n < 0) return null;
  return n === 0 ? 'きょう' : n === 1 ? 'きのう' : `${n}日前`;
}

/** 集めた日時の部品（ことばのまとまりの途中で折り返さないように、画面が分けて置くとき）。読めない日時は null */
export interface CollectedParts {
  /** 「12月5日（土）」 */
  day: string;
  /** 「7:05」。日だけが分かっている記録なら '' */
  time: string;
  /** 「きょう」「きのう」「3日前」。先の日なら null（ageText） */
  age: string | null;
}

/** 集めた日時の部品（collectedText と同じもの）。読めない日時は null */
export function collectedParts(iso: string | null | undefined, today: string): CollectedParts | null {
  const s = stampJst(iso);
  const time = timeText(iso);
  const age = s ? ageText(s.ymd, today) : null;
  return s && time ? { day: dayText(s.ymd, today), time: isDayOnly(iso) ? '' : time, age } : null;
}

/**
 * 集めた日時と、その古さ：「12月5日（土）7:05（3日前）」。きょうなら「（きょう）」、きのうなら「（きのう）」。
 * 端末の時計が集めた日より前なら、古さは書かない（「12月5日（土）7:05」）。日だけが分かっている記録なら「12月5日（土）・3日前」（かっこを、2つ続けない）。
 * ホームの上と下・政策の動き・このサイトについて・かんたん応答は、どれもこれで書く。読めない日時は null
 */
export function collectedText(iso: string | null | undefined, today: string): string | null {
  const p = collectedParts(iso, today);
  return p ? `${p.day}${p.time}${!p.age ? '' : p.time ? `（${p.age}）` : `・${p.age}`}` : null;
}

/* ---------- 年度 ---------- */

/** 年度：「令和8年度」。令和元年度（2019）より前は平成・昭和で書く。元号の無い年は「1900年度」 */
export function fyLabel(year: number): string {
  if (!Number.isInteger(year) || year < 1926) return `${year}年度`;
  const era = year >= 2019 ? ['令和', 2018] : year >= 1989 ? ['平成', 1988] : ['昭和', 1925];
  const n = year - (era[1] as number);
  return `${era[0] as string}${n === 1 ? '元' : n}年度`;
}

/** その日の年度（4月はじまり：2027年3月31日は2026、2027年4月1日は2027）。読めない日は null */
export function fyOf(ymd: string | null | undefined): number | null {
  const p = parseYmd(ymd);
  return p && (p.m >= 4 ? p.y : p.y - 1);
}

/** 年度に添える西暦：「（2026年度）」。元号で書けない年は、年度がもう西暦なので空 */
export function fyWest(year: number): string {
  return fyLabel(year) === `${year}年度` ? '' : `（${year}年度）`;
}

/** 西暦を添えた年度：「令和8年度（2026年度）」（入るところで。西暦の日付が並ぶ画面では、少なくとも1回） */
export function fyFull(year: number): string {
  return fyLabel(year) + fyWest(year);
}

/* ---------- 締切 ---------- */

/** あと何日か。きょうなら 0。過ぎていれば null */
export function daysLeft(deadline: string | null | undefined, today: string): number | null {
  if (!deadline) return null;
  const n = daysBetween(today, deadline);
  return n == null || n < 0 ? null : n;
}

/** 締切までの残りを言葉で（「あと12日」「きょうまで」「締切を過ぎました」） */
export function leftText(n: number): string {
  return n > 0 ? `あと${n}日` : n === 0 ? 'きょうまで' : '締切を過ぎました';
}

/** 「12月14日（月）・あと20日」。きょうが締切なら「12月14日（月）・きょうまで」。過ぎていれば null。time は締切の時刻（「17時」。日のすぐあとに） */
export function untilLabel(deadline: string | null | undefined, today: string, time = ''): string | null {
  const n = daysLeft(deadline, today);
  if (n == null || !deadline) return null;
  return `${dayText(deadline, today)}${time}・${leftText(n)}`;
}

/** 「締切 12月14日（月）・あと20日」（時刻があれば「締切 12月14日（月）17時・あと20日」）。過ぎていれば null。政策の動き・ウォッチ・制度をさがす・ホーム・さがすの締切は、どれもこの形 */
export function deadlineLabel(deadline: string | null | undefined, today: string, time = ''): string | null {
  const s = untilLabel(deadline, today, time);
  return s ? `締切 ${s}` : null;
}
