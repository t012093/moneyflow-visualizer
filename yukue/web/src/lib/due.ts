/**
 * 行のいちばん左（いつまで）に出すもの。制度をさがす・マイページ・ウォッチ・申請の準備・ホームで、締切を同じ形で言う：
 *   大きな数（「あと2日」）か、ことば（「きょう」「あした」「受付終了」「通年」）。その下に、日付（「12月25日（金）」）と、そのあとのことば（「15時まで」）。
 *   100日より先は、日付そのものを大きく（「2027年4月2日（金）」）、その下に「まで」。
 *   Jグランツの遠い仮の締切（きょうから10年より先）は、「締切の定めなし」と、その下に、Jグランツに書いてある日付。
 * 形は components/Kit.tsx の When と Row。日付の書き方は dates.ts（docs/dates.md）。どれも純粋な関数（「きょう」は引数で受け取る）
 */
import type { JGrant, Program } from '../types.ts';
import { dayText, daysBetween, farDeadline } from './dates.ts';
import { cutNextText, cutPastText, deadlineTime, isTimeUp, statusWord, type Dated } from './find.ts';
import { farNote, grantClock, isPastEnd } from './jgrants.ts';
import { endLabel, NEAR_DAYS, type DeadlineTile } from './watch.ts';

/** 行の下の線の右はしが表す日数（残りの日数の線） */
export const LINE_DAYS = 30;
/** 「あと何日」と言うのは、この日数まで。それより先は、日付そのもののほうが分かりやすい（「あと1,193日」とは言わない） */
export const COUNT_DAYS = 99;

export interface DueView {
  /** 数で言わないときの、大きなことば */
  word?: string;
  /** あと何日か（2日から99日まで） */
  n?: number;
  /** 100日より先：数の代わりに大きく出す、日付そのもの */
  day?: string;
  /** 日付（太い字）と、そのあとに続くことば */
  date?: string;
  rest?: string;
  /** もうすぐ（朱）：14日まで。ウォッチの「締切が近い」（lib/watch.ts の NEAR_DAYS）と同じ */
  soon: boolean;
  /** 残りの日数の線の長さ（0〜1。30日で1）。締切の日が無いもの・終わったものには無い */
  line?: number;
  /** 締切を過ぎた・受付が終わった */
  over: boolean;
}

/** 残りの日数の線の長さ。きょうが締切でも、線が見えるだけの長さは残す */
export const dueLine = (days: number): number => Math.min(1, Math.max(0.015, days / LINE_DAYS));

/**
 * 締切の日付から、いつまで。time は締切の時刻（「17時」。無ければ ''）。up は、きょうが締切で、その時刻をもう過ぎたとき。読めない日付は null。
 * きょうとあしたは、ことばで言う（「あと0日」「あと1日」とは言わない）
 */
export function dueView(date: string | null | undefined, today: string, time = '', up = false): DueView | null {
  if (!date) return null;
  const n = daysBetween(today, date);
  if (n === null) return null;
  const day = dayText(date, today);
  if (n < 0 || (up && n === 0)) return { word: '締切を過ぎました', date: day, rest: `${time}まで`, soon: false, over: true };
  const at = { rest: `${time}まで`, soon: n <= NEAR_DAYS, line: dueLine(n), over: false };
  if (n > COUNT_DAYS) return { day, ...at };
  return { ...(n < 2 ? { word: n ? 'あした' : 'きょう' } : { n }), date: day, ...at };
}

/** 文の中の、はじめの日付（「2026年12月15日」）を YYYY-MM-DD で。年の無い日付・実在しない日付は null */
export function firstDay(text: string): string | null {
  const m = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(text.normalize('NFKC'));
  if (!m) return null;
  const ymd = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd ? ymd : null;
}

/** 受付の文のかっこの中（「通年（審査あり）」の「審査あり」）。行に入る長さのものだけ */
const inParens = (text: string): string => /（([^（）]{1,18})）/.exec(text)?.[1] ?? '';

/**
 * 制度のいつまで。
 *   受付が終わった … 「受付終了」と、終わった日（受付の文に日付があるとき）
 *   締切がある     … dueView（過ぎていれば「締切を過ぎました」）
 *   締切が無い     … データの短いことば（short.when。「通年」「春と秋」）と、その説明。無ければ、受付の状態（「通年」「これから」）と、受付の文のかっこの中
 * 先に済ませる手順の期限を過ぎたもの（依頼済みの人だけが申請できる）も、締切の数で言う（そのことは、行の中の1文で言う：components/CutLine.tsx の CutPast）。
 * time は、締切の時刻（受付の文に書いてあるもの。締切を、同じ補助金のJグランツの記録から補ったときは、その記録の時刻）
 */
export function programDue(p: Dated & Pick<Program, 'statusText' | 'short'>, today: string, time = deadlineTime(p)): DueView {
  if (p.status === 'closed') {
    const end = firstDay(p.statusText);
    return { word: '受付終了', ...(end && end <= today ? { date: dayText(end, today) } : {}), soon: false, over: true };
  }
  const due = dueView(p.deadline, today, time, isTimeUp(p, today));
  if (due) return due;
  const text = p.short?.when ? (p.short.whenText ?? '') : inParens(p.statusText);
  return { word: p.short?.when ?? statusWord(p, today), ...(text ? { rest: text } : {}), soon: false, over: false };
}

export interface WatchedDue {
  /** 行のいちばん左：残りの日数か、ことば（「きょう」「依頼済みの人だけ」）か、100日より先の日付 */
  n?: number;
  word: string;
  /** もうすぐ（朱）。いまから申請できないものは、知らせない */
  soon: boolean;
  /** 締切より前に済ませる手順のこと（過ぎた期限、まだの期限の順）。1つが1つの文 */
  steps: string[];
  /** 締切（「2027年1月7日（木）17時まで」。まだの手順の期限があれば「申請は…まで」） */
  until: string;
}

/**
 * ウォッチ中の締切（lib/watch.ts の deadlineTiles）の行に出すことば。ホームの池（components/home/WatchPond.tsx）と、
 * お金の流れの池（components/money/Watched.tsx）が、同じことを言う。手順の期限を過ぎたら、残りの日数は言わず「依頼済みの人だけ」。
 * 手順の期限がまだなら、数はその期限までで、期限と締切の両方を言う（文の中で言うときは、lib/watch.ts の deadlinePhrase）
 */
export function watchedDue(d: Pick<DeadlineTile, 'date' | 'left' | 'end' | 'time' | 'step' | 'stepPast'>, today: string): WatchedDue {
  // 締切の時刻を過ぎたもの（left が負）は、その日のうちから「締切を過ぎました」
  const v = dueView(d.date, today, '', d.left < 0);
  const steps = [...(d.stepPast ? [`${cutPastText(d.stepPast, today)}。`] : []), ...(d.step ? [`${cutNextText(d.step, today)}。`] : [])];
  const until = `${d.step ? '申請は' : ''}${endLabel(d, today)}まで`;
  if (d.stepPast) return { word: '依頼済みの人だけ', soon: false, steps, until };
  return { ...(v?.n === undefined ? {} : { n: v.n }), word: v?.word ?? v?.day ?? '', soon: d.left >= 0 && d.left <= NEAR_DAYS, steps, until };
}

/** Jグランツの遠い仮の締切：締切の定めがないものとして扱う。日数も線も「まで」も言わず、書いてある日付は、もとを名指して添える（docs/dates.md） */
export const farDue = (end: string, today: string): DueView => ({ word: '締切の定めなし', rest: farNote(end, today), soon: false, over: false });

/** Jグランツの補助金のいつまで。time は締切の時刻（lib/jgrants.ts の grantClock）。遠い仮の締切（lib/dates.ts の farDeadline）は farDue */
export const grantDue = (g: Pick<JGrant, 'end' | 'endTime' | 'timeUp'>, today: string, time = grantClock(g)): DueView | null =>
  g.end && farDeadline(g.end, today) ? farDue(g.end, today) : dueView(g.end, today, time, isPastEnd(g, today));

/** 行に出す金額・だれのため・名前：短い言い方があればそれ、無ければ元の文 */
export const rowAmt = (p: Pick<Program, 'amt' | 'short'>): string => p.short?.amt ?? p.amt;
export const rowWho = (p: Pick<Program, 'who' | 'short'>): string => p.short?.who ?? p.who;
export const shortName = (p: Pick<Program, 'name' | 'short'>): string => p.short?.name ?? p.name;
