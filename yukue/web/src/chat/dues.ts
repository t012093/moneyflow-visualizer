/**
 * かんたん応答（chat/local.ts）の、締切と予定の答え。
 *   ・「きょうが締切の補助金は？」「今月の締切は？」「3月末締切の補助金は？」「締切が近い補助金は？」：2つの所から合わせて答える
 *     （人が確かめた制度と、受付中の補助金（Jグランツ）。同じ公募は1つに数える）
 *   ・「締切が近い意見募集は？」「今月の意見募集の締切は？」：政策の動きから
 *   ・「今後の予定は？」：ホームの「締切と予定」と同じ集め方で
 *   ・「税制改正大綱はいつ？」：人が書いた予定（calendar.json）のことばで
 *
 * せまく読む（only.ts）：期間・締切・補助金を言うことばのほかに何か（「東京都」「省エネ」「持続化補助金」「ウォッチして」）があれば、ここでは答えない（null）。
 * 「きょう」は引数で受け取り、締切の時刻を過ぎた制度は、データの印（lib/timeUp.ts）で外す
 */
import { AI_MARK_TEXT } from '../lib/aiMark.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { calendarEnd, calendarWhen, dayText, daysBetween, leftText, monthText, parseYmd } from '../lib/dates.ts';
import { shortName } from '../lib/due.ts';
import { deadlineTime, isOpenNow, isOver, isTimeUp } from '../lib/find.ts';
import { agendaRest, homeAgenda, type HomeAgendaRow } from '../lib/home.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { NEXT_PAST } from '../lib/matters.ts';
import { staleText } from '../lib/stale.ts';
import { aiTitle, callKind, deadlineAhead, isHttps } from '../lib/updates.ts';
import { deadlinePhrase, deadlineTile, jgrantKey, programKey, updateKey, type DeadlineTile } from '../lib/watch.ts';
import { fileUnsure } from '../data/fileState.ts';
import type { CalendarEntry, Matter, Program, SourceLink, UpdateItem } from '../types.ts';
import { retryAct, searchLabel } from './actions.ts';
import { oldGrants, oldLead } from './asOf.ts';
import { only, plain } from './only.ts';
import { clipChars } from './request.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

/* ---------- いつのことか ---------- */

/** 聞かれた日・期間。from・to は YYYY-MM-DD（どちらの日も入る）。head は答えのはじめ（「きょう（12月24日）が締切の」） */
export interface Span {
  from: string;
  to: string;
  head: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;
/** n 日あと */
function plus(day: string, n: number): string {
  const p = parseYmd(day)!;
  return new Date(Date.UTC(p.y, p.m - 1, p.d + n)).toISOString().slice(0, 10);
}
/** その月の終わりの日。m は 13 以上でもよい（次の年） */
function monthEnd(y: number, m: number): string {
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
const NUMS: Readonly<Record<string, number>> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 十: 10 };

/** 期間のことば（長いものを先に）。読むのは spanOf。「まで」があれば、きょうからその日まで */
const SPAN =
  '(?:きょう|今日|本日|あした|明日|あす|あさって|明後日|(?:今|来|再来)週(?:末|中)?|(?:今|来|再来)月(?:末|中|いっぱい)?|年内|年末|今年(?!度)(?:中|いっぱい)?|来年(?!度|の?\\d)|今年度(?:内|末|中|いっぱい)?|年度(?:内|末|中)|' +
  '(?:あと|この先|これから|この)?(?:\\d{1,3}|[一二三四五六七十])(?:日|週間|(?:か|ヶ|カ|ヵ|ケ|箇)月)(?:以内|で|間)|(?:あと)?半年(?:以内|で)|(?:あと)?(?:1年|一年)(?:以内|で)|' +
  '(?:(?:\\d{4}年|来年の?)?\\d{1,2}月|\\d{1,2}\\/)(?:の?\\d{1,2}日?|の?(?:上旬|中旬|下旬|末|中|いっぱい))?|\\d{1,2}日)';
const SPAN_RE = new RegExp(SPAN);

/** 期間のことば w を読む。until なら、きょうからその終わりまで。読めなければ null */
function spanOf(w: string, until: boolean, today: string): Span | null {
  const t = parseYmd(today);
  if (!t) return null;
  // 「きょう（12月24日）が締切の」。ことばの無い日は「12月28日（月）が締切の」
  const day = (d: string, word = ''): Span => ({ from: d, to: d, head: `${word ? `${word}（${dayText(d, today).replace(/（.）$/, '')}）` : dayText(d, today)}が締切の` });
  const range = (from: string, to: string, word = ''): Span =>
    from <= today
      ? to === today ? day(today, 'きょう') : { from: today, to, head: `きょうから${dayText(to, today)}までに締切が来る` }
      : { from, to, head: `${word}${dayText(from, today)}から${dayText(to, today)}までに締切が来る` };
  const at = (d: string, word = ''): Span => (until ? range(today, d) : day(d, word));
  if (/^(?:きょう|今日|本日)$/.test(w)) return day(today, 'きょう');
  if (/^(?:あした|明日|あす)$/.test(w)) return at(plus(today, 1), 'あした');
  if (/^(?:あさって|明後日)$/.test(w)) return at(plus(today, 2), 'あさって');
  let m = /^(今|来|再来)週(末)?/.exec(w);
  if (m) {
    // 週は、月曜から日曜まで
    const dow = (new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay() + 6) % 7;
    const n = m[1] === '今' ? 0 : m[1] === '来' ? 1 : 2;
    const mon = plus(today, 7 * n - dow);
    return range(until ? today : m[2] ? plus(mon, 5) : mon, plus(mon, 6), n && !m[2] && !until ? `${m[1]}週、` : '');
  }
  /** 月の全体（「2027年1月に締切が来る」）。今月は、きょうから */
  const month = (y: number, mo: number): Span => {
    const first = new Date(Date.UTC(y, mo - 1, 1)).toISOString().slice(0, 10);
    const last = monthEnd(y, mo);
    return first <= today || until ? range(today, last) : { from: first, to: last, head: `${monthText(first.slice(0, 7), today)}に締切が来る` };
  };
  m = /^(今|来|再来)月(末)?/.exec(w);
  if (m) {
    const mo = t.m + (m[1] === '今' ? 0 : m[1] === '来' ? 1 : 2);
    return m[2] ? at(monthEnd(t.y, mo)) : month(t.y, mo);
  }
  if (/^(?:年内|年末|今年(?!度))/.test(w)) return range(today, ymd(t.y, 12, 31));
  if (w === '来年') return until ? range(today, ymd(t.y + 1, 12, 31)) : { from: ymd(t.y + 1, 1, 1), to: ymd(t.y + 1, 12, 31), head: `来年（${t.y + 1}年）に締切が来る` };
  if (/年度/.test(w)) {
    const end = ymd(t.m >= 4 ? t.y + 1 : t.y, 3, 31);
    return /末/.test(w) ? at(end) : range(today, end);
  }
  m = /^(?:(?:(\d{4})年|(来年)の?)?(\d{1,2})月|(\d{1,2})\/)(?:の?(\d{1,2})日?|の?(上旬|中旬|下旬|末|中|いっぱい))?$/.exec(w);
  if (m) {
    const mo = Number(m[3] ?? m[4]);
    if (mo < 1 || mo > 12) return null;
    const d = m[5] ? Number(m[5]) : 0;
    // 年を言っていなければ、これから来るほう。過ぎてから2か月までの月日は、過ぎたほう（「12月14日締切の補助金は？」を12月17日に）
    const ago = t.m - mo + (t.m < mo ? 12 : 0);
    const y = m[1] ? Number(m[1]) : m[2] ? t.y + 1 : mo > t.m ? (ago <= 2 ? t.y - 1 : t.y) : ago <= 2 ? t.y : t.y + 1;
    if (d) {
      const on = ymd(y, mo, d);
      return on.slice(0, 7) === monthEnd(y, mo).slice(0, 7) && on <= monthEnd(y, mo) ? at(on) : null;
    }
    const part = m[6];
    const last = monthEnd(y, mo);
    if (part === '末') return at(last);
    if (!part || part === '中' || part === 'いっぱい') return month(y, mo);
    return range(until ? today : ymd(y, mo, part === '上旬' ? 1 : part === '中旬' ? 11 : 21), part === '上旬' ? ymd(y, mo, 10) : part === '中旬' ? ymd(y, mo, 20) : last);
  }
  m = /^(\d{1,2})日$/.exec(w);
  if (m) {
    const d = Number(m[1]);
    const [y, mo] = d >= t.d ? [t.y, t.m] : t.m === 12 ? [t.y + 1, 1] : [t.y, t.m + 1];
    return d >= 1 && ymd(y, mo, d) <= monthEnd(y, mo) ? at(ymd(y, mo, d)) : null;
  }
  m = /(\d{1,3}|[一二三四五六七十])(日|週|.月)/.exec(w);
  const n = m ? (NUMS[m[1]!] ?? Number(m[1])) : 0;
  const months = /半年/.test(w) ? 6 : /1年|一年/.test(w) ? 12 : m && /月$/.test(m[2]!) ? n : 0;
  if (months) {
    const last = monthEnd(t.y, t.m + months);
    const same = `${last.slice(0, 8)}${pad(t.d)}`;
    return range(today, same < last ? same : last);
  }
  return m && n ? range(today, plus(today, m[2] === '週' ? 7 * n : n)) : null;
}

/* ---------- 何を聞いているか ---------- */

const COMMENT = '(?:意見(?:の)?(?:募集|公募)|パブリック・?コメント|パブコメ)';
const COMMENT_RE = new RegExp(COMMENT);
const DUE = '(?:締め?切[りる]?|〆切り?|しめきり|期限)';
const DUE_RE = new RegExp(DUE);
const GRANT = '(?:補助金|助成金|給付金|支援金|公募|募集|制度|受付|受け付け|申請|申し?込み?|応募)';
const GRANT_RE = new RegExp(GRANT);
/** 先に締め切られるもの（「一番早い締切は？」「締切の早い順に並べて」「次に締め切られる補助金は？」） */
const FIRST = '(?:(?:一番|いちばん|最も|もっとも)(?:早[いく]|はや[いく]|近[いく]|ちか[いく]|先に?)|(?:早|はや)い(?=順)|直近|次に)';
const NEAR = `(?:${FIRST}|近い|近く|ちかい|近づいて|もうすぐ|そろそろ|間近|まぢか|直前|迫って|せまって|ぎりぎり)`;
/** 近づいたら知らせてほしい頼み（「締切が近づいたら教えて」） */
const NEARING = '(?:近づいたら|ちかづいたら|近くなったら|間近になったら|(?:迫|せま)ったら)(?:教えて|おしえて|知らせて|しらせて)(?:ほしい|欲しい|くれる|もらえる)?';
const NEAR_RE = new RegExp(NEAR);
/** 「1月末までに申請できる補助金」「今月中に申し込めるもの」：締切ということばが無くても、締切のこと */
const DOABLE = '(?:(?:申請|応募|提出|手続き?)(?:が)?(?:でき(?:る|ます)|可能な?)|申し?込(?:みでき(?:る|ます)|め(?:る|ます))|出せ(?:る|ます)|間に合(?:う|います))';
const DOABLE_RE = new RegExp(`^(?:まで|中)?に(?:も|まだ)?${DOABLE}`);

export interface DueAsk {
  what: 'grants' | 'all' | 'comments';
  /** 聞かれた日・期間。言っていなければ null（「締切が近い補助金は？」「意見募集は？」） */
  span: Span | null;
  /** その日までに申請できるもの、と聞いている（締切がもっと先のものも、受付中なら申請できる） */
  doable?: true;
  /** 締切や、近いものを聞いている意見募集（「締切が近い意見募集は？」）。言っていなければ、暮らしに近いものから並べる */
  soon?: true;
}

/**
 * 締切を聞いているか（「きょうが締切の補助金は？」「今月の締切は？」「1月31日までの補助金は？」「締切が近い補助金は？」「意見募集は？」）。
 * all は、補助金とも意見募集とも言っていないとき。「締切が近いものは？」は、まずウォッチしている締切のことなので、ここではなく chat/watch.ts が答える
 * （ウォッチしている締切が無ければ、nearDues）
 */
export function dueAsk(typed: string, today: string): DueAsk | null {
  const q = plain(typed);
  const what = COMMENT_RE.test(q) ? 'comments' : GRANT_RE.test(q.replace(DUE_RE, '')) ? 'grants' : 'all';
  const m = SPAN_RE.exec(q);
  // 「もうすぐ終わる補助金は？」「今日までの補助金はある？」「今月で終わる補助金は？」は、締切ということばが無くても、締切のこと
  const due = (until: string): boolean => DUE_RE.test(q) || (what !== 'all' && (/^までの|(?:終わる|おわる|終了)/.test(until) || DOABLE_RE.test(until)));
  if (!m) {
    const near = due(q) && NEAR_RE.test(q);
    const soon = what === 'comments' && (DUE_RE.test(q) || NEAR_RE.test(q));
    return (what === 'comments' && only(q, COMMENT, DUE, NEAR)) || (what === 'grants' && near && only(q, DUE, NEAR, GRANT)) ? { what, span: null, ...(soon ? { soon } : {}) } : null;
  }
  const after = q.slice(m.index + m[0].length);
  if (!due(after)) return null;
  if (!only(q.slice(0, m.index) + after, COMMENT, DUE, DOABLE, GRANT, 'だけ')) return null;
  const doable = !DUE_RE.test(q) && DOABLE_RE.test(after);
  const span = spanOf(m[0], doable || after.startsWith('まで'), today);
  return span && { what, span, ...(doable ? { doable } : {}) };
}

/**
 * 締切の近いものを、名前も話題も言わずに聞いているか（「締切が近いものは？」「ウォッチ中の締切で近いのは？」「締切が近づいたら教えて」）。
 * 答えるのは chat/watch.ts（「持続化補助金の締切は近い？」は、その制度のこと）
 */
export const nearAsk = (typed: string): boolean => {
  const q = plain(typed);
  return DUE_RE.test(q) && new RegExp(`${NEARING}|${NEAR}`).test(q) && only(q, DUE, NEARING, NEAR, GRANT, 'ウォッチ(?:中|している|してる)?', '私|わたし|自分');
};

/** 「締切は？」「締切はいつ？」「次の締切は？」だけを聞いていて、開いている制度も動きも無いか（あれば、そのこと：chat/local.ts の ansHere） */
const bareAsk = (typed: string, { view, arg, openUp }: ChatContext['state']): boolean => {
  const q = plain(typed);
  return DUE_RE.test(q) && only(q, DUE, 'いつ', '次', 'だけ') && !(view === 'apply' || ((view === 'find' || view === 'watch') && arg) || (view === 'updates' && openUp));
};

/** 「締切と予定」（ホームの見出し）。「今月の締切の予定は？」は、締切のこと */
const BOTH_RE = new RegExp(`${DUE}(?:や|と|・)予定|予定(?:や|と|・)${DUE}`);

/** これからの予定を聞いているか（「今後の予定は？」「締切と予定は？」「来月の日程は？」）。「補助金の予定は？」は、受付のこと。「日程は？」だけでは、何の日程か分からない */
export function planAsk(typed: string, today: string): { span: Span | null } | null {
  const q = plain(typed);
  const m = SPAN_RE.exec(q);
  if (!/予定|スケジュール/.test(q) && !(/日程/.test(q) && (m || /今後|これから|この先/.test(q)))) return null;
  const rest = m ? q.slice(0, m.index) + q.slice(m.index + m[0].length) : q;
  if (!only(rest, DUE, 'スケジュール', '日程', '今後', 'これから', 'この先', '次', '主な', 'おもな', '政策', '近い', 'や|・')) return null;
  return { span: m ? spanOf(m[0], q.slice(m.index + m[0].length).startsWith('まで'), today) : null };
}

/* ---------- 締切の答え ---------- */

/** 一覧の行に出す数 */
const MAX = 5;
const seeGrants: ReplyAction = { label: '受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants' } };
const seePrograms: ReplyAction = { label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } };
const seeComments: ReplyAction = { label: searchLabel('意見募集'), run: { kind: 'search', query: '意見募集' } };

/** 締切のあるもの1件 */
interface DueRow {
  /** 動く日（YYYY-MM-DD）：先に済ませる手順の期限がまだなら、その期限。ほかは締切 */
  act: string;
  /** 締切の日（YYYY-MM-DD） */
  end: string;
  title: string;
  /** 締切の時刻（「15時」）。無ければ '' */
  time: string;
  /** 同じ日に締切が来るものだけを並べるときに、名前に添えることば（時刻か、ほかに言うこと）。無ければ '' */
  short: string;
  /** 期間で並べるときに、名前に添えることば（「12月25日（金）15時まで（あと1日）」） */
  long: string;
  /** 意見募集で、名前をふだんのことばで書いたもの（暮らしに近いもの） */
  named?: boolean;
  program?: Program;
  link?: SourceLink;
}

const byAct = (a: DueRow, b: DueRow): number => (a.act < b.act ? -1 : a.act > b.act ? 1 : 0);

/** 新しく申し込める制度と補助金を、動く日の近い順に（同じ日は、人が確かめた制度が先）。同じ公募は1つ */
function openRows({ model, today }: ChatContext): DueRow[] {
  const row = (d: DeadlineTile, start = ''): DueRow => {
    const from = start > today ? `受付は${dayText(start, today)}から` : '';
    // 先に済ませる手順の期限があるものは、いつも、締切の札と同じ文で言う（「…の発行依頼は12月4日（金）まで」「すでに依頼した人だけが…」）
    const long = deadlinePhrase(d, today);
    return { act: d.date, end: d.end, title: d.title, time: d.time, short: d.step || d.stepPast ? long : [d.time && `${d.time}まで`, from].filter(Boolean).join('。'), long: from ? `${long}。${from}` : long };
  };
  const programs = model.programs
    .filter(p => p.status === 'open' && !!p.deadline && !!parseYmd(p.deadline) && !isOver(p, today))
    .map((p): DueRow => ({ ...row(deadlineTile(model.watchIndex, { key: programKey(p.id), title: p.name, date: p.deadline! }, today)), title: p.name, program: p, link: isHttps(p.link.url) ? { name: p.name, url: p.link.url } : undefined }));
  // 同じ公募の、人が確かめた制度があるものは、制度のほうで（受付が終わっていれば、どちらも出さない）
  const grants = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today)
    .filter(g => !!g.end && !grantProgram(g, model))
    .map((g): DueRow => ({ ...row(deadlineTile(model.watchIndex, { key: jgrantKey(g.id), title: g.title, date: g.end! }, today), g.start ?? ''), link: isHttps(g.url) ? { name: g.title, url: g.url } : undefined }));
  return [...programs, ...grants].sort(byAct);
}

/** 意見募集の題は、省令や告示の正式な名前で、180字あるものもある。一覧の中では、はじめの部分だけ */
const short = (title: string): string => clipChars(title, 80);

/** ふだんのことばで名前を書いた意見募集（暮らしに近いもの）か */
const isNamed = (u: UpdateItem): boolean => u.sourceId === 'curated';
/** いま意見を募集しているものを、締切の近い順に */
const commentRows = ({ model, today }: ChatContext): DueRow[] =>
  model.visibleUpdates
    .filter((u): u is UpdateItem & { deadline: string } => callKind(u) === 'comment' && !!u.deadline && !!parseYmd(u.deadline) && deadlineAhead(u, today))
    .map(u => ({
      act: u.deadline,
      end: u.deadline,
      title: `${aiTitle(u) ? AI_MARK_TEXT : ''}${short(u.title)}`,
      time: '',
      short: '',
      long: `${dayText(u.deadline, today)}まで（${leftText(daysBetween(today, u.deadline) ?? 0)}）`,
      named: isNamed(u),
      link: u.links.filter(l => isHttps(l.url)).map(l => ({ name: short(u.title), url: l.url }))[0]
    }))
    .sort(byAct);

/** 行。締切が同じ日のものだけなら（sameDay）、日はくり返さない */
const lines = (rows: readonly DueRow[], sameDay: boolean): string[] => [
  ...rows.slice(0, MAX).map(r => `・${r.title}${sameDay ? (r.short ? `：${r.short}` : '') : `：${r.long}`}`),
  ...(rows.length > MAX ? [`ほかに${rows.length - MAX}件あります。`] : [])
];

/** 数。2つの所のものが混ざっていれば、それぞれの数も */
const count = (rows: readonly DueRow[], comments: boolean): string => {
  const p = rows.filter(r => r.program).length;
  return `${rows.length}件${!comments && p && p < rows.length ? `（人が確かめた制度が${p}件、Jグランツが${rows.length - p}件）` : ''}`;
};

/** 並べたもの（shown）が載っている一覧を開く操作と、制度のボタン、公式ページ。extra は、ほかに出すボタン */
const opens = (shown: readonly DueRow[], extra: readonly ReplyAction[]): Pick<ChatReply, 'action' | 'actions' | 'sources'> => {
  const top = shown.slice(0, MAX);
  const programs = top.flatMap(r => r.program ?? []);
  const actions = [...programs.slice(0, 2).map((p): ReplyAction => ({ label: `「${shortName(p)}」を開く`, run: { kind: 'program', id: p.id } })), ...extra];
  const sources = top.flatMap(r => r.link ?? []).slice(0, 4);
  return { action: top.length && programs.length === top.length ? seePrograms : seeGrants, ...(actions.length ? { actions } : {}), ...(sources.length ? { sources } : {}) };
};

/** 受付中の補助金（Jグランツ）が、まだ届いていない・読めなかったときに、先に言うことと、読み直すボタン */
const grantsLate = (ctx: ChatContext): { text: string[]; actions: ReplyAction[] } => {
  const late = fileUnsure(ctx.model.data, 'jgrants');
  if (late === 'waiting') return { text: ['受付中の補助金（Jグランツ）は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。'], actions: [] };
  if (late === 'failed') return { text: ['受付中の補助金（Jグランツ）を読み込めませんでした。下のボタンで、もう一度読み込めます。'], actions: [retryAct('jgrants')] };
  return { text: [], actions: [] };
};

/** Jグランツには締切の時刻が無い。きょうが締切のものを並べるときに言う */
const NO_HOUR = 'Jグランツの補助金は、締切の時刻を載せていません。きょうのうちでも締め切られることがあるので、公式ページで確かめてください。';
const noHour = (rows: readonly DueRow[], today: string): string[] => (rows.some(r => !r.program && r.end === today) ? [NO_HOUR] : []);

/** 締切が近い補助金：2つの所から、動く日の近い順に。lead は、はじめに言うこと（ウォッチしている締切が無いこと：chat/watch.ts） */
export function nearDues(ctx: ChatContext, lead?: string): ChatReply {
  const { today } = ctx;
  const late = grantsLate(ctx);
  // 先に済ませる手順の期限を過ぎたもの（すでに依頼した人だけが申請できるもの）は、いま受付中としては出さない
  const rows = openRows(ctx).filter(r => !r.program || isOpenNow(r.program, today));
  return {
    text: [
      ...oldGrants(ctx),
      ...(lead ? [lead] : []),
      ...late.text,
      ...(rows.length ? [`いま受付中で、締切のある補助金は、${count(rows, false)}です。締切の近いものから並べます。`, ...lines(rows, false), ...noHour(rows.slice(0, MAX), today)] : late.text.length ? [] : ['いま受付中で、締切のある補助金は、一覧にはありません。'])
    ].join('\n'),
    ...opens(rows, late.actions)
  };
}

/** 聞かれた日・期間に締切が来るもの。無ければ、そのあとで締切がいちばん近いもの */
function ansDues({ what, span, doable, soon }: DueAsk, ctx: ChatContext): ChatReply {
  if (!span && what !== 'comments') return nearDues(ctx);
  const { model, today } = ctx;
  const comments = what === 'comments';
  const all = comments ? commentRows(ctx) : openRows(ctx);
  const noun = comments ? '意見募集' : '補助金';
  const old = comments ? oldLead(ctx).trimEnd() : oldGrants(ctx)[0];
  const late = comments ? { text: [], actions: [] } : grantsLate(ctx);
  const within = (d: string): boolean => !span || (d >= span.from && d <= span.to);
  const past = !!span && span.to < today;
  const hit = past ? [] : all.filter(r => within(r.act) || within(r.end));
  // 聞かれた期間に無ければ、そのあとで、いちばん近い日のもの
  const later = hit.length || !span ? [] : all.filter(r => r.act > (past ? '' : span.to) && (!r.program || isOpenNow(r.program, today)));
  const near = later.filter(r => r.act === later[0]!.act);
  // 締切のことを言わずに意見募集を聞かれたら、「政策の動き」のページと同じく、暮らしに近いものを先に
  const named = comments && !span && !soon ? hit.filter(r => r.named) : [];
  const shown = named.length ? [...named, ...hit.filter(r => !r.named)] : hit.length ? hit : near;
  const next = past || (span && span.from === today) ? 'いちばん近い' : 'そのあとで、いちばん近い';
  const [one] = near;
  // 1件なら、その名前を文の中で言う（名前にかぎかっこがあれば、かっこが重なるので、行で）
  const nearText = !one
    ? []
    : near.length > 1 || one.title.includes('「')
      ? [`${next}締切は、${dayText(one.act, today)}で、${count(near, comments)}です。`, ...lines(near, true)]
      : [one.act === one.end ? `${next}のは、${dayText(one.end, today)}${one.time}までの「${one.title}」です。` : `${next}のは、「${one.title}」です。${one.long}。`];
  // きょうのうちに、締切の時刻を過ぎた制度は、そう言う（きょうの締切を聞いた人に、無かったことにしない）
  const shut = comments || past || !within(today) ? [] : model.programs.filter(p => p.status !== 'closed' && isTimeUp(p, today));
  const more = what === 'all' && !past ? commentRows(ctx).filter(r => within(r.end)).length : 0;
  return {
    text: [
      ...(old ? [old] : []),
      ...late.text,
      ...(!span
        ? [all.length ? `いま意見を募集しているものは、${all.length}件です。${all.length < 2 ? '' : named.length ? '暮らしに近いものから並べます。' : '締切の近いものから並べます。'}` : 'いま意見を募集しているものは、載せていません。']
        : past
          ? [goneText(span, today)]
          : hit.length
            ? [`${span.head}${noun}は、${count(hit, comments)}です。`]
            : [`${span.head}${noun}は、${late.text.length ? '人が確かめた制度の' : ''}一覧にはありません。`]),
      // 「1月末までに申請できる補助金は？」：締切がもっと先のものも、受付中なら、その日までに申請できる
      ...(doable && !past && all.some(r => r.act > span!.to) ? ['締切がそれより先の補助金も、受付中なら、いまから申請できます。'] : []),
      ...(hit.length ? lines(shown, !!span && span.from === span.to) : nearText),
      ...shut.map(p => `「${p.name}」は、きょう${deadlineTime(p)}で締め切られました。`),
      ...(comments ? [] : noHour(shown, today)),
      ...(more ? [`意見募集の締切も、この間に${more}件あります。`] : [])
    ].join('\n'),
    ...(comments ? { actions: [seeComments], sources: opens(shown, []).sources } : opens(shown, [...late.actions, ...(more ? [seeComments] : [])]))
  };
}

/* ---------- 予定の答え ---------- */

/** 予定の1行：「12月下旬：令和9年度予算の政府案、税制改正大綱（例年の時期。日程は未定）」「12月25日（金）15時：…の締切（あと1日）」 */
function planLine(r: HomeAgendaRow, { model, today }: ChatContext): string {
  const when = r.date && r.kind !== 'calendar' ? `${dayText(r.date, today)}${r.time ?? ''}` : r.when;
  const mark = r.ai?.first ? AI_MARK_TEXT : '';
  const left = r.days !== null ? leftText(r.days) : '';
  const title = short(r.title);
  // 「…の旅客運賃上限変更認可申請について」のように、題だけでは意見募集と分からないものがある
  const comment = r.kind === 'update' && !/意見|パブリック/.test(title) && model.updates.some(u => updateKey(u.id) === r.dkey && callKind(u) === 'comment');
  const say = r.kind === 'calendar' ? [r.note.replace(/ ・ /g, '・').replace(/。$/, ''), left] : r.kind === 'matter' ? [r.note.replace(/ ・ /g, '：')] : [comment ? '意見募集の締切' : r.kind === 'update' ? '締切' : '', left];
  const tail = say.filter(Boolean).join('・');
  return `・${when}：${mark}${title}${tail ? `（${tail}）` : ''}`;
}

/** 期間に入る予定か。日の決まっていない予定（「12月下旬」）は、その時期のどこかが入れば */
const inSpan = (r: HomeAgendaRow, span: Span, calendar: readonly CalendarEntry[]): boolean => {
  if (!r.date) return false;
  const c = r.kind === 'calendar' ? calendar.find(x => x.title === r.title && x.date === r.date) : undefined;
  return r.date <= span.to && (c ? calendarEnd(c) : r.date) >= span.from;
};

/**
 * もう過ぎた日・期間の言い方。月の終わりまでなら月の名前で（「1月は、もう過ぎています。」）、月の途中までなら、その日で
 * （1月20日の「1月15日までの締切は？」に、「1月は」と言わない）
 */
const goneText = (s: Span, today: string): string =>
  `${s.from !== s.to && s.to === monthEnd(Number(s.to.slice(0, 4)), Number(s.to.slice(5, 7))) ? monthText(s.to.slice(0, 7), today) : dayText(s.to, today)}は、もう過ぎています。`;

/** これからの予定：ホームの「締切と予定」と同じ集め方（lib/home.ts の homeAgenda） */
function ansPlans(asked: Span | null, ctx: ChatContext): ChatReply {
  const { model, today } = ctx;
  // もう過ぎた日・期間（2月1日の「1月31日までの予定は？」）は、そう言ってから、これからの予定を並べる
  const gone = !!asked && asked.to < today;
  const span = gone ? null : asked;
  const { rows, hidden } = homeAgenda(
    { calendar: model.calendar, matters: model.matters, programs: model.programs, updates: model.updates, index: model.watchIndex, hasUpdate: id => model.upById.has(id) },
    today,
    span ? { max: Infinity, maxAuto: Infinity, maxUndated: 0 } : { maxUndated: 3 }
  );
  const list = span ? rows.filter(r => inSpan(r, span, model.calendar)) : rows;
  const shown = list.slice(0, 8);
  // 並べきれないもの：政策の動きにある締切（意見募集）と、ほかの予定（ホームの「ほかの…の締切…件」と同じ数え方）
  const { updates, query, rest } = agendaRest([...list.slice(8), ...(span ? [] : hidden)], model.upById);
  const more = [...(updates ? [`${query ? '意見募集' : '政策の動き'}の締切が${updates}件`] : []), ...(rest.length ? [`${updates ? 'ほかの' : ''}予定が${rest.length}件`] : [])];
  const old = staleText(model.data.updates.generatedAt, today, model.later);
  const late = (['calendar', 'matters'] as const).some(k => fileUnsure(model.data, k));
  const when = !span ? 'これから' : span.from === span.to ? dayText(span.from, today) : `${dayText(span.from, today)}から${dayText(span.to, today)}まで`;
  return {
    text: [
      ...(old ? [old] : []),
      ...(late ? ['予定の一部は、まだ読み込めていません。'] : []),
      ...(gone ? [goneText(asked, today)] : []),
      shown.length ? `${when}の締切と予定です。${shown.length > 1 && span?.from !== span?.to ? '近い順に並べます。' : ''}` : `${when}の予定は、載せていません。`,
      ...shown.map(r => planLine(r, ctx)),
      ...(more.length ? [`このほか、${more.join('、')}あります。`] : []),
      'Jグランツの補助金の締切は、入れていません。「今月の締切は？」と聞くと、日付で答えます。'
    ].join('\n'),
    actions: [{ label: 'ホームを開く', run: { kind: 'view', view: 'home' } }, seeGrants, ...(updates && query ? [seeComments] : [])]
  };
}

/* ---------- 人が書いた予定（calendar.json）のことば ---------- */

/** 予定の名前にあっても、それだけではどの予定か分からないことば（予算の名前は、予算の答え：budgetWhenAsk） */
const PLAIN = /予算$|^(?:第\d+回|意見募集|検討会|会議|審議会|締切|\d+次公募|様式改正|政府|改正|日程|時期|予定)$/;
/**
 * 予定の名前の中の、その予定だけを指すことば。「」の名前があれば、それだけ（「国民年金「第3号被保険者制度」の検討会」の「国民年金」は、年金全体のこと）。
 * 無ければ、ひとまとまりごと（「令和9年度予算の政府案、税制改正大綱」→「政府案」「税制改正大綱」）。「制度」は、付けずに言うことがある
 */
const namesIn = (title: string): string[] => {
  const quoted = [...title.matchAll(/「([^「」]+)」/g)].map(m => m[1]!);
  const names = quoted.length ? quoted : title.replace(/[（(][^（）()]*[）)]/g, '').split(/[、・\s]|の(?=[\p{Script=Han}\p{Script=Katakana}])/u);
  return names.map(w => w.trim().replace(/(?<=.{3})制度$/, '')).filter(w => [...w].length >= 3 && !PLAIN.test(w));
};

/** 質問の中の、人が書いた予定のことば（「税制改正大綱」）と、その予定。いちばん長く当たったもの。補助金の締切と意見募集は、それぞれの答えがあるので入れない */
export function calendarSaid(q: string, calendar: readonly CalendarEntry[]): { c: CalendarEntry; word: string } | null {
  let out: { c: CalendarEntry; word: string } | null = null;
  for (const c of calendar) {
    if (/補助金|意見募集/.test(c.title)) continue;
    for (const word of namesIn(c.title.normalize('NFKC'))) if (q.normalize('NFKC').includes(word) && word.length > (out?.word.length ?? 0)) out = { c, word };
  }
  return out;
}

/**
 * 人が書いた予定の1文。予定にあることばだけで言う：「令和9年度予算の政府案と税制改正大綱は、例年12月下旬です。日程は未定です。」
 * 「国民年金「第3号被保険者制度」の検討会（第2回）は、11月25日（水）でした（厚生労働省）。」。時期を過ぎていれば、そのあとの記録が無いことも
 */
export function calendarLine(c: CalendarEntry, today: string): string {
  const when = calendarWhen(c, today);
  const over = calendarEnd(c) < today;
  // 説明のはじめの「例年の時期。」は、時期の前に置く。残りは、文なら（「日程は未定」）文で、名前なら（「厚生労働省」）かっこで
  const usual = /^例年の時期[。、]?/.exec(c.note)?.[0] ?? '';
  const note = c.note.slice(usual.length).replace(/ ・ /g, '・').replace(/。$/, '');
  const says = /(?:未定|未発表|未公表|予定|見込み)$/.test(note);
  const title = c.title.replace(/^([^、「」（）()]+)、([^、「」（）()]+)$/, '$1と$2');
  return `${title}は、${usual ? '例年' : ''}${when.text}${over && when.exact ? 'でした' : 'です'}${note && !says ? `（${note}）` : ''}。${says && !over ? `${note}です。` : ''}${over ? `${when.exact ? 'そのあとの記録は、まだありません' : NEXT_PAST}。` : ''}`;
}

/** 予定にあることばだけを聞かれたとき（「税制改正大綱はいつ？」「税制改正大綱は？」「政府案は決まった？」）。ほかの話題や、ほかの年度があれば null */
function ansCalendar(typed: string, ctx: ChatContext): ChatReply | null {
  const { model, today } = ctx;
  // 「税制改正はいつ決まる？」は、その中身が決まる大綱のこと。「税制改正の大綱」「税制大綱」も、「政府予算案」（政府案）も、同じ予定
  const q = plain(typed)
    .replace(/税制(?:改正(?:の?大綱)?|大綱)/, '税制改正大綱')
    .replace('政府予算案', '政府案');
  const hit = calendarSaid(q, model.calendar);
  if (!hit) return null;
  const rest = q.replace(hit.word, '');
  if (!only(rest, 'いつ(?:ごろ|頃)?', '時期', '日程', '何日', '決まった|決まる|決まり|きまる', 'もう', '出た|出る', '発表', '公表', '閣議決定', '(?:来|今)年度?', '令和\\d+年度', '与党', '政府', '国', '開かれ', '開催', '予算', 'どう(?:なった|なる)?', '制度', '検討会', '第\\d+回', '次')) return null;
  const [asked, its] = [q, hit.c.title].map(s => /令和\d+年度/.exec(s.normalize('NFKC'))?.[0]);
  if (asked && its && asked !== its) return null;
  const matter = model.matters.find(m => m.next && hit.c.title.includes(m.title));
  const old = staleText(model.data.updates.generatedAt, today, model.later);
  return {
    text: [...(old ? [old] : []), calendarLine(hit.c, today)].join('\n'),
    actions: [
      ...(matter ? [{ label: `ウォッチで「${matter.title}」を見る`, run: { kind: 'watch', id: matter.id } } as ReplyAction] : []),
      { label: '政策の動きを表示', run: { kind: 'updates', type: /税/.test(hit.word) ? 'tax' : 'all', theme: 'all' } }
    ]
  };
}

/**
 * 予算の成立を、budgetWhenAsk の形ではない言い方で聞いているとき（「予算が成立するのはいつ？」「予算成立の見通しは？」「今年の予算はいつ成立した？」）の、
 * 答えるかわりの質問。topic は、質問のほかの話題（local.ts の topicWords）。国の予算のことでなければ（「東京都の予算」「暫定予算」「予算委員会」「予算関連法案」）''
 */
export function budgetPassAsk(typed: string, topic: string): string {
  const q = plain(typed);
  if (!/成立/.test(q) || /法律|法案|条例|決算|暫定|委員会|[都道府県市区町村]の予算/.test(q) || topic.split(' ').some(w => w && !/予算案?$|^成立|^一昨年度?$/.test(w))) return '';
  const m = /(?:(令和\d+年度?|\d{4}年度?|一昨年度?|おととし|[来今昨]年度?|去年|前年度?)の?)?(?:国の|当初|本)*((?:第[\d一二三]次)?(?:補正)?予算)/.exec(q);
  if (!m) return '';
  // 年を言わない「当初予算はいつ成立した？」「予算が成立したのはいつ？」は、今年度のもの。ほかは、これから決まる来年度
  const year = m[1] ?? (m[2] !== '予算' ? '' : /成立した/.test(q) && /当初|いつ|何月/.test(q) ? '今年度' : '来年度');
  return `${year && `${year}の`}${m[2]}はどうなった？`;
}

/** 締切・予定を聞いた質問の答え。そうでなければ null */
export function dueAnswer(q: string, ctx: ChatContext): ChatReply | null {
  const plan = planAsk(q, ctx.today);
  if (plan && BOTH_RE.test(plain(q))) return ansPlans(plan.span, ctx);
  const due = dueAsk(q, ctx.today);
  if (due) return ansDues(due, ctx);
  if (bareAsk(q, ctx.state)) return nearDues(ctx);
  if (plan) return ansPlans(plan.span, ctx);
  return ansCalendar(q, ctx);
}

/**
 * 予算がいつ決まるか・決まったかを聞いているとき（「令和9年度予算はいつ決まる？」「来年度の予算の日程は？」「補正予算はいつ成立した？」）に、
 * 答えるかわりの質問（「令和9年度予算はどうなった？」：chat/watch.ts の、案件の答え）。そうでなければ ''。
 * 年度を言わなければ、これから決まる来年度の予算。「いつ成立した？」は、成立した予算の案件があれば、その案件（「令和8年度 補正予算（第1号）」）、無ければ今年度の予算
 */
export function budgetWhenAsk(q: string, matters: readonly Matter[]): string {
  // 「予算案は？」「政府予算案について教えて」「予算の政府案はどうなった？」：案といえば、その予算がいまどこまで進んだか
  const draft = /^((?:(?:令和\d+|\d{4}|[来次]|新)年度?の?)?)(?:国の)?(補正予算案|政府の?予算案|予算の?政府案|予算案)(.*)$/.exec(plain(q));
  if (draft && only(draft[3]!, 'について', '(?:閣議)?決定|発表|公表', 'どう(?:なった|なって(?:い)?る|なる)', '状況|段階|進み具合|その後')) return `${draft[2] === '補正予算案' ? `${draft[1]}補正予算` : `${draft[1] || '来年度の'}予算`}はどうなった？`;
  const m = /^((?:(?:令和\d+|来|今)年度の?)?(?:国の)?(?:第[\d一二三]次)?(?:補正)?予算)案?(?:の(?:政府案|成立))?(?:(?:は|って|が)?(?:いつ(?:ごろ|頃)?|何月(?:に|ごろ)?)(?:(?:決|き)ま|成立|でき|出来|固ま|出|通(?:る|過)|(?:閣議)?決定|閣議|です|なの|に?なる|か?$)|の(?:予定|日程|時期|スケジュール)(?=(?:は|を|って|教えて|知りたい|ですか?)*$))(.*)$/.exec(
    plain(q)
      .replace(/^(?:政府の?予算案|予算政府案)/, '予算案')
      .replace(/^(?:来年の?|新年度の?|次年度の?|次の|新しい|本)(?=(?:国の)?予算)/, '来年度の')
      .replace(/^(\d{4})年度?の?(?=(?:国の)?予算)/, (_, y: string) => `令和${Number(y) - 2018}年度の`)
      .replace(/(予算案?)(?:が|の)(成立|決ま)(?:する|る)?(?:の|時期|予定|見込み)(?:は|って)?(?:いつ(?:ごろ|頃)?)?$/, '$1はいつ$2')
      .replace(/(いつ(?:ごろ|頃)?)国会(?:で(?=成立|決ま|通)|を(?=通))/, '$1')
  );
  if (!m) return '';
  const name = m[1]!;
  if (/(?:った|した|た)(?:の|ん|です|か)*$/.test(m[2]!)) {
    const kind = /(?:第[\d一二三]次)?補正予算$/.exec(name)?.[0];
    const passed = matters.filter(x => x.type === 'budget' && x.events.some(e => x.steps[e.at] === '成立')).map(x => ({ x, t: x.title.normalize('NFKC') }));
    // 年度を言わない「予算はいつ成立した？」は、成立した記録のある、年度の予算。まだ無ければ、いまの年度の予算（成立した日は、その答えにある）
    const bare = /^(?:国の)?予算$/.test(name);
    const done = passed.filter(({ t }) => (kind ? t.includes(kind) : bare && /年度予算$/.test(t))).at(-1)?.x;
    if (done) return `「${done.title}」はどうなった？`;
    if (bare) return '今年度の予算はどうなった？';
  }
  return `${/^(?:国の)?予算$/.test(name) ? '来年度の予算' : name}はどうなった？`;
}
