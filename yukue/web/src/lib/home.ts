/**
 * ホームの決まりごと（画面を持たない部分）。
 *   ・お金の流れ：8つの使いみちを1本の帯に（割合と、いちばん大きいもの）。前年度からの増減は、正確な金額から（changeOf）
 *   ・締切と予定：人が書いた予定（calendar.json）、案件の次の節目、制度の締切、締切のある動き、受付中の補助金の締切を1つの一覧に
 *   ・受付中の補助金の数と、2週間以内に締切のものの数
 *   ・動きのまとめの見出し（きょうのものでなければ、その日の名前）
 * データの新しさの一行は、「このサイトについて」と同じまとめ（lib/about.ts の collectionStatus・groupLine）から書く。
 */
import type { BudgetFile, BudgetSource, CalendarEntry, JGrant, Matter, Program, ThemeId, UpdateItem } from '../types.ts';
import { textArg, routeHref } from '../state/route.ts';
import { calendarWhen, daysBetween, monthDay, parseYmd } from './dates.ts';
import { cutoffOf, isOpenNow } from './find.ts';
import { changeOf, changeText, citedSources, type ChangeText } from './flowDetail.ts';
import { POOL_ID } from './flowModel.ts';
import { tidyText } from './text.ts';
import { canonicalKey, jgrantKey, NEAR_DAYS, programKey, updateKey, type WatchIndex } from './watch.ts';

/* ---------- お金の流れ：1本の帯 ---------- */

export interface BarSegment {
  id: string;
  name: string;
  theme: ThemeId;
  /** 兆円 */
  cho: number;
  /** 帯の中の割合（0〜1。8つで1） */
  share: number;
}

export interface SpendingBar {
  /** 一般会計の総額（兆円） */
  total: number;
  /** 使いみち。大きい順 */
  segments: BarSegment[];
  /** いちばん大きい使いみち（帯の上に名前を出す） */
  largest: BarSegment | null;
  /** 前年度の当初予算からの増減（正確な金額がなければ null。推移の丸めた値からは出さない） */
  change: ChangeText | null;
  /** 出典：総額と使いみちの資料（流れ図の「出典：」と同じ fy.srcChip が指すもの）と、増減の2つの金額をとった資料 */
  sources: { total: BudgetSource | null; change: BudgetSource | null };
}

export function spendingBar(budget: BudgetFile): SpendingBar {
  const uses = budget.use.filter(u => u.v > 0);
  const sum = uses.reduce((s, u) => s + u.v, 0);
  const segments = uses
    .map(u => ({ id: u.id, name: u.name, theme: u.theme, cho: u.v, share: sum > 0 ? u.v / sum : 0 }))
    .sort((a, b) => b.cho - a.cho);
  const c = changeOf(budget, { id: POOL_ID, kind: 'pool' });
  const total = citedSources(budget.fy.srcChip, budget.sources ?? [])[0] ?? null;
  return {
    total: budget.fy.total,
    segments,
    largest: segments[0] ?? null,
    change: c ? changeText(c) : null,
    sources: { total, change: c?.source ?? null }
  };
}

/** 割合を「32%」と書く。1% に届かないものは「1%未満」 */
export const shareText = (share: number): string => (share * 100 < 0.5 ? '1%未満' : `${Math.round(share * 100)}%`);

/* ---------- 締切と予定 ---------- */

export type AgendaKind = 'calendar' | 'program' | 'update' | 'grant' | 'matter';

export interface HomeAgendaRow {
  /** 同じものを1つに数えるためのキー */
  key: string;
  kind: AgendaKind;
  /** 日付（YYYY-MM-DD）。日程の決まっていない節目は null */
  date: string | null;
  /** あと何日か。きょうなら 0。日付が目安（「12月下旬」）のときと、日程が決まっていないときは null */
  days: number | null;
  /** 日付の書き方（「12.14 月」「12月下旬」「日程は未公表」） */
  when: string;
  title: string;
  /** 種類と出どころ（「締切 ・ Jグランツ」） */
  note: string;
  /** 開く先（無ければ null） */
  href: string | null;
}

export interface AgendaInput {
  calendar: readonly CalendarEntry[];
  matters: readonly Matter[];
  programs: readonly Program[];
  /** 動きの一覧（締切のあるもの：意見募集・人が書いた補助金の動きなど） */
  updates: readonly UpdateItem[];
  jgrants: readonly JGrant[];
  /** 同じ補助金を1つにまとめる索引（Jグランツの補助金・制度・動き） */
  index: Pick<WatchIndex, 'byKey'>;
  /** 一覧にある動きか（リンクを付けるかどうか） */
  hasUpdate: (id: string) => boolean;
}

export interface AgendaOptions {
  /** 日付のある行の上限 */
  max?: number;
  /** そのうち、自動で集めた締切（Jグランツの補助金と、自動で集めた動きの締切）の行の上限 */
  maxAuto?: number;
  /** 日程の決まっていない節目の行の上限（日付のある行のあとに出す） */
  maxUndated?: number;
}

const norm = (s: string): string => tidyText(s).normalize('NFKC');

/** 受付中か（受付が始まっていて、締切を過ぎていない） */
export const isOpenGrant = (g: Pick<JGrant, 'start' | 'end'>, today: string): boolean =>
  (!g.start || g.start <= today) && (!g.end || g.end >= today);

/** 人が書いた動きか（人が書いた予定と同じく、先に残す） */
const isCuratedUpdate = (u: Pick<UpdateItem, 'sourceId' | 'enriched'>): boolean => u.sourceId === 'curated' || u.enriched === 'curated';

/** 予定の名前に案件の名前が入っていれば、その予定は案件の次の節目のこと（「令和9年度予算の政府案、税制改正大綱」と「令和9年度予算」） */
const matterOfCalendar = (c: CalendarEntry, matters: readonly Matter[]): Matter | null =>
  matters.find(m => m.next && norm(m.title).length >= 4 && norm(c.title).includes(norm(m.title))) ?? null;

/**
 * 締切と予定の一覧。近い順。きょうより前のものは外す。
 *   ・人が書いた予定（calendar.json）。日付が目安のもの（「12月下旬」）は、残りの日数を出さない
 *   ・人が整えた制度のうち、受付中で締切のあるもの
 *   ・締切のある動き（人が書いた動きと、意見募集などの自動で集めた動き。ふだん外す発表は除く）
 *   ・受付中の補助金（Jグランツ）のうち、全国が対象のもの。地域の補助金は、その地域の人のためのものなので、ここには出さない
 *     （Jグランツから自動で集めた動きも、同じ決まりで、補助金の一覧の側から出す）
 *   ・いま動いている案件の次の節目（日程が決まっていないので、日付のある行のあとに）
 * 同じものを指す行（予定・制度・動き・Jグランツ）は1行にまとめ、人が書いた予定、制度、人が書いた動き、Jグランツ、
 * 自動で集めた動きの順に、先にあるものの書き方を使う。
 * 行が多いときは、人が書いたもの（予定・制度・動き）と案件を先に残し、自動で集めた締切は maxAuto 行まで（どれも近い順）。
 * more は、出さなかった行があるか。moreGrants は、そのうちに受付中の補助金があるか（「もっと見る」の行き先を決める）。
 */
export function homeAgenda(input: AgendaInput, today: string, opt: AgendaOptions = {}): { rows: HomeAgendaRow[]; more: boolean; moreGrants: boolean } {
  const max = opt.max ?? 6;
  const maxAuto = opt.maxAuto ?? 2;
  const maxUndated = opt.maxUndated ?? 1;
  const seen = new Set<string>();
  const dated: HomeAgendaRow[] = [];
  const auto: HomeAgendaRow[] = [];
  const undated: HomeAgendaRow[] = [];
  const left = (date: string): number | null => {
    const n = daysBetween(today, date);
    return n == null || n < 0 ? null : n;
  };
  const take = (key: string): boolean => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  const coveredMatters = new Set<string>();
  for (const c of input.calendar) {
    if (!parseYmd(c.date) || c.date < today) continue;
    const key = c.updateId ? canonicalKey(input.index, updateKey(c.updateId)) : `cal:${c.date}:${c.title}`;
    if (!take(key)) continue;
    const matter = matterOfCalendar(c, input.matters);
    if (matter) coveredMatters.add(matter.id);
    const exact = !c.when || c.when === calendarWhen(c.date);
    const href = c.updateId && input.hasUpdate(c.updateId) ? routeHref('updates', textArg(c.updateId)) : matter ? routeHref('watch', textArg(matter.id)) : null;
    dated.push({ key, kind: 'calendar', date: c.date, days: exact ? left(c.date) : null, when: c.when || calendarWhen(c.date), title: c.title, note: c.note, href });
  }

  // 制度は、いま受付中のもの（締切も、先に済ませる手順の期限も過ぎていない）だけ。日付は、動くべき日（まだの手順の期限か、締切）
  for (const p of input.programs) {
    if (p.status !== 'open' || !p.deadline || !parseYmd(p.deadline) || p.deadline < today || !isOpenNow(p, today)) continue;
    const key = canonicalKey(input.index, programKey(p.id));
    if (!take(key)) continue;
    const { next } = cutoffOf(p, today);
    const act = next?.date ?? p.deadline;
    const by = p.by ? ` ・ ${p.by}` : '';
    dated.push({
      key,
      kind: 'program',
      date: act,
      days: left(act),
      when: calendarWhen(act),
      title: next ? `${p.name}：${next.what}の期限` : `${p.name}の締切`,
      note: next ? `申請の締切は${monthDay(p.deadline)}${by}` : `締切${by}`,
      href: routeHref('find', textArg(p.id))
    });
  }

  const withDeadline = input.updates.filter(u => !u.noise && !!u.deadline && !!parseYmd(u.deadline) && u.deadline >= today);
  const updateRow = (u: UpdateItem, key: string): HomeAgendaRow => ({
    key,
    kind: 'update',
    date: u.deadline ?? null,
    days: u.deadline ? left(u.deadline) : null,
    when: calendarWhen(u.deadline ?? ''),
    title: u.title,
    note: u.ministry ? `締切 ・ ${u.ministry}` : '締切',
    href: input.hasUpdate(u.id) ? routeHref('updates', textArg(u.id)) : null
  });
  for (const u of withDeadline) {
    if (!isCuratedUpdate(u)) continue;
    const key = canonicalKey(input.index, updateKey(u.id));
    if (take(key)) dated.push(updateRow(u, key));
  }

  for (const g of input.jgrants) {
    if (!g.end || !parseYmd(g.end) || !isOpenGrant(g, today) || g.area !== '全国') continue;
    const key = canonicalKey(input.index, jgrantKey(g.id));
    if (!take(key)) continue;
    auto.push({ key, kind: 'grant', date: g.end, days: left(g.end), when: calendarWhen(g.end), title: `${g.title}の締切`, note: '締切 ・ 受付中の補助金（Jグランツ）', href: routeHref('find', textArg(g.id)) });
  }

  for (const u of withDeadline) {
    if (isCuratedUpdate(u)) continue;
    const key = canonicalKey(input.index, updateKey(u.id));
    // Jグランツの補助金は、補助金の一覧の側から出す（全国が対象のものだけ）
    if (key.startsWith(jgrantKey('')) || !take(key)) continue;
    auto.push(updateRow(u, key));
  }

  for (const m of input.matters) {
    if (!m.top || !m.next || coveredMatters.has(m.id)) continue;
    const key = `matter:${m.id}`;
    if (!take(key)) continue;
    undated.push({ key, kind: 'matter', date: null, days: null, when: m.next.when, title: m.next.what, note: `次の節目 ・ ${m.title}`, href: routeHref('watch', textArg(m.id)) });
  }

  const byDate = (a: HomeAgendaRow, b: HomeAgendaRow): number => ((a.date ?? '') < (b.date ?? '') ? -1 : (a.date ?? '') > (b.date ?? '') ? 1 : 0);
  // 同じ日のものは、入れた順（人が書いたものが先）
  const sortStable = (list: HomeAgendaRow[]): HomeAgendaRow[] =>
    list
      .map((r, i) => ({ r, i }))
      .sort((a, b) => byDate(a.r, b.r) || a.i - b.i)
      .map(x => x.r);
  const datedSorted = sortStable(dated);
  const autoSorted = sortStable(auto);
  const a = autoSorted.slice(0, Math.min(maxAuto, max));
  const d = datedSorted.slice(0, max - a.length);
  const rows = sortStable([...d, ...a]);
  const u = undated.slice(0, maxUndated);
  const hidden = [...datedSorted.slice(d.length), ...autoSorted.slice(a.length), ...undated.slice(u.length)];
  return { rows: [...rows, ...u], more: hidden.length > 0, moreGrants: hidden.some(r => r.kind === 'grant') };
}

/* ---------- 制度・補助金の数 ---------- */

/**
 * 受付中の補助金（Jグランツ）の数と、そのうち締切まで days 日以内（きょうと、ちょうど days 日後を含む）のものの数。
 * 日数は、ウォッチの「締切まで14日以内」と同じ（lib/watch.ts の NEAR_DAYS）
 */
export function grantCounts(items: readonly JGrant[], today: string, days = NEAR_DAYS): { open: number; closing: number } {
  let open = 0;
  let closing = 0;
  for (const g of items) {
    if (!isOpenGrant(g, today)) continue;
    open++;
    const n = g.end ? daysBetween(today, g.end) : null;
    if (n != null && n >= 0 && n <= days) closing++;
  }
  return { open, closing };
}

/* ---------- 動きのまとめの見出し ---------- */

/**
 * ホームの、動きのまとめ（briefing.json）の見出し。まとめの日（YYYY-MM-DD）がきょうなら「きょうの動き」、
 * きのうなら「きのうの動き」、それより前なら「11月25日の動き」。日が分からなければ「最新の動き」
 */
export function briefHeading(date: string | null | undefined, today: string): string {
  const n = date && parseYmd(date) ? daysBetween(date, today) : null;
  if (n == null || !date) return '最新の動き';
  if (n <= 0) return 'きょうの動き';
  if (n === 1) return 'きのうの動き';
  return `${monthDay(date)}の動き`;
}

/**
 * ホームの「このまとめについて聞く」で、AIに聞くへ送る質問。見出し（briefHeading）と同じ日の言い方で聞く
 * （何日も前のまとめを「きょうの動き」と呼ばない）
 */
export const briefQuestion = (heading: string): string => `${heading}をまとめて教えて`;
