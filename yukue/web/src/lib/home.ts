/**
 * ホームの決まりごと（画面を持たない部分）。
 *   ・お金の流れ：8つの使いみちを1本の帯に（割合と、いちばん大きいもの）。金額・帯の長さ・前年度からの増減は、
 *     どれも公表の正確な金額から（お金の流れの画面と同じ書き方：lib/format.ts の amountParts・totalOf、changeOf）
 *   ・事業と支出先の数：収集の記録（runs/datasets.json）にある、取り込んだ数から（大きな事業のファイルは読まない）
 *   ・締切と予定：人が書いた予定（calendar.json）、案件の次の節目、制度の締切、締切のある動き、受付中の補助金の締切を1つの一覧に
 *   ・受付中の補助金の数と、2週間以内に締切のものの数
 *   ・動きのまとめの見出し（きょうのものでなければ、その日の名前）
 * データの新しさの一行は、「このサイトについて」と同じまとめ（lib/about.ts の collectionStatus・groupLine）から書く。
 */
import type { BudgetFile, BudgetSource, CalendarEntry, JGrant, Matter, Program, SourceStatus, ThemeId, UpdateItem } from '../types.ts';
import { textArg, routeHref } from '../state/route.ts';
import { heldCount, RS_SOURCE_ID } from '../data/runs.ts';
import type { RecordState } from './about.ts';
import { calendarWhen, dayText, daysBetween, deadlineDayLabel, farDeadline, parseYmd } from './dates.ts';
import { callProgram, keyProgram } from './callProgram.ts';
import { cutoffOf, isOpenNow } from './find.ts';
import { isListedGrant, jgrantPhase } from './jgrants.ts';
import { amountParts, choOf, totalOf, type AmountParts } from './format.ts';
import { changeOf, changeText, citedSources, type ChangeText } from './flowDetail.ts';
import { POOL_ID } from './flowModel.ts';
import { tidyText } from './text.ts';
import { aiWritten, callCut, cutText, matterAi, type AiSpot } from './updates.ts';
import { canonicalKey, jgrantKey, NEAR_DAYS, programKey, updateKey, type WatchIndex } from './watch.ts';

/* ---------- お金の流れ：1本の帯 ---------- */

export interface BarSegment {
  id: string;
  name: string;
  theme: ThemeId;
  /** 兆円（公表の正確な金額があればそれ。lib/format.ts の choOf） */
  cho: number;
  /** 画面に出す金額（「38.5」「兆円」、「456」「億円」。お金の流れの画面と同じ書き方） */
  amount: AmountParts;
  /** 帯の中の割合（0〜1。8つで1）。正確な金額から */
  share: number;
}

export interface SpendingBar {
  /** 一般会計の総額（兆円。正確な金額があればそれ） */
  total: number;
  /** 画面に出す総額（「122.3」「兆円」） */
  totalAmount: AmountParts;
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
  // 0.01兆円に丸めた v ではなく、公表の金額で並べ、割合を出す（丸めた値では、小さい項目の長さと順がずれる）
  const uses = budget.use.map(u => ({ u, cho: choOf(u) })).filter(x => x.cho > 0);
  const sum = uses.reduce((s, x) => s + x.cho, 0);
  const segments = uses
    .map(({ u, cho }) => ({ id: u.id, name: u.name, theme: u.theme, cho, amount: amountParts(u), share: sum > 0 ? cho / sum : 0 }))
    .sort((a, b) => b.cho - a.cho);
  const c = changeOf(budget, { id: POOL_ID, kind: 'pool' });
  const total = citedSources(budget.fy.srcChip, budget.sources ?? [])[0] ?? null;
  return {
    total: totalOf(budget.fy),
    totalAmount: amountParts({ v: budget.fy.total, exact: budget.fy.exact }),
    segments,
    largest: segments[0] ?? null,
    change: c ? changeText(c) : null,
    sources: { total, change: c?.source ?? null }
  };
}

/** 金額の文字（「38.5兆円」） */
export const amountLabel = (a: AmountParts): string => a.num + a.unit;

/** 割合を「32%」と書く。1% に届かないものは「1%未満」 */
export const shareText = (share: number): string => (share * 100 < 0.5 ? '1%未満' : `${Math.round(share * 100)}%`);

/* ---------- 事業と支出先の数 ---------- */

/** ホームの「事業と支出先」の札に出すもの */
export type ProjectsFig =
  | { kind: 'loading' }
  | { kind: 'counts'; projects: number; payees: number | null }
  | { kind: 'failed' }
  /** 数が無い（記録がまだ無い・記録に数が無い）。text はその一言。画面へのリンクは、いつも出す */
  | { kind: 'none'; text: string };

/**
 * 事業と支出先の数。収集の記録（runs/datasets.json）の行政事業レビューの held（取り込んだ数）から。
 * 数のために、数MBある事業と支出先のファイルは読まない。held の無い古い記録は、取れた数（fetched）を事業の数とする（data/runs.ts の heldCount）
 */
export function projectsFigure(state: RecordState, sources: readonly SourceStatus[] | null): ProjectsFig {
  if (state === 'loading') return { kind: 'loading' };
  if (state === 'failed') return { kind: 'failed' };
  if (state === 'absent') return { kind: 'none', text: '事業の数は、まだ収集の記録にありません。' };
  const rs = sources?.find(s => s.id === RS_SOURCE_ID) ?? null;
  const projects = heldCount(rs, 'projects');
  if (projects == null) return { kind: 'none', text: '事業の数は、収集の記録にありません。' };
  return { kind: 'counts', projects, payees: heldCount(rs, 'payees') };
}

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
  /** 日付の書き方（締切は「締切 12月14日（月）」、予定は「12月14日（月）」「12月下旬」「日程は未公表」。lib/dates.ts の dayText・calendarWhen） */
  when: string;
  title: string;
  /** 出どころと説明（「中小企業庁」「受付中の補助金（Jグランツ）」） */
  note: string;
  /** 開く先（無ければ null） */
  href: string | null;
  /**
   * AIが書いた文（lib/updates.ts の AiSpot）。first：題（title）の中の、AIが書いた動きの題／second：説明（note）の中の、
   * AIが書いた動きから名前を写した案件の名前。札は、その題のすぐあと（lib/updates.ts の aiWritten・matterAi）
   */
  ai?: AiSpot;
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

/**
 * 受付中か（新しく申し込む公募で、受付が始まっていて、締切を過ぎていない）。決まりは lib/jgrants.ts の jgrantPhase
 * （採択のあとの手続き・練習用の窓口は、受付中として数えない）
 */
export const isOpenGrant = (g: Pick<JGrant, 'start' | 'end' | 'procedure'>, today: string): boolean => jgrantPhase(g, today) === 'open';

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
 * 公募の締切の行（予定・動き・補助金）と同じ公募の、同じ回の制度に、締切より前に済ませる手順の期限があるときは（結び方は lib/callProgram.ts、
 * 同じ回か・期限のことばは lib/updates.ts の callCut・cutText。政策の動きのカードと同じ決まり）、締切の行はそのままに、説明の前に、期限がまだならその期限
 * （「事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）」）、期限を過ぎたら「依頼済みの人だけ」（制度をさがすと同じことば）と添える。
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

  // 公募の締切の行と同じ公募の制度（その制度の締切の日の行だけ。lib/updates.ts の callCut）に、手順の期限があれば、行に添えることば：
  // 期限まではその期限（「…は12月4日まで（あと1日）」）、過ぎたら「依頼済みの人だけ」（cutText）。どちらでもなければ null。
  // 制度は、動きの行なら政策の動きのカードと同じ callProgram、動きの無い補助金の行なら同じ補助金としてまとめた制度（keyProgram）
  let upOf: Map<string, UpdateItem> | null = null;
  const join = { watchIndex: input.index, programs: input.programs };
  const cutOfRow = (key: string, date: string, updateId?: string): string | null => {
    upOf ??= new Map(input.updates.map(u => [u.id, u]));
    const u = updateId ? upOf.get(updateId) : undefined;
    const cut = callCut(u ? callProgram(u, join) : keyProgram(key, join), date, today);
    return cut ? cutText(cut, today) : null;
  };
  const withCut = (note: string, cut: string | null): string => (cut ? (note ? `${cut} ・ ${note}` : cut) : note);
  // 締切の行の日付は「締切 12月14日（月）」（政策の動き・ウォッチ・制度をさがす・さがすの締切と同じ形。残りの日数は、行の左の数で出す。
  // lib/dates.ts の deadlineDayLabel）
  const dueWhen = (date: string): string => deadlineDayLabel(date, today);

  const coveredMatters = new Set<string>();
  for (const c of input.calendar) {
    if (!parseYmd(c.date) || c.date < today) continue;
    const key = c.updateId ? canonicalKey(input.index, updateKey(c.updateId)) : `cal:${c.date}:${c.title}`;
    if (!take(key)) continue;
    const cut = c.updateId ? cutOfRow(key, c.date, c.updateId) : null;
    const matter = matterOfCalendar(c, input.matters);
    if (matter) coveredMatters.add(matter.id);
    // 日の決まった予定は、日付を date から書く（lib/dates.ts の calendarWhen）。「12月下旬」のような目安は、データのことばのまま、残りの日数を出さない
    const when = calendarWhen(c, today);
    const href = c.updateId && input.hasUpdate(c.updateId) ? routeHref('updates', textArg(c.updateId)) : matter ? routeHref('watch', textArg(matter.id)) : null;
    dated.push({ key, kind: 'calendar', date: c.date, days: when.exact ? left(c.date) : null, when: when.text, title: c.title, note: withCut(c.note, cut), href });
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
      when: next ? dayText(act, today) : dueWhen(act),
      title: next ? `${p.name}：${next.what}の期限` : `${p.name}の締切`,
      note: next ? `申請の締切は${dayText(p.deadline, today)}${by}` : (p.by ?? ''),
      href: routeHref('find', textArg(p.id))
    });
  }

  const withDeadline = input.updates.filter(u => !u.noise && !!u.deadline && !!parseYmd(u.deadline) && u.deadline >= today);
  const updateRow = (u: UpdateItem, key: string, cut: string | null): HomeAgendaRow => ({
    key,
    kind: 'update',
    date: u.deadline ?? null,
    days: u.deadline ? left(u.deadline) : null,
    when: dueWhen(u.deadline ?? ''),
    title: u.title,
    note: withCut(u.ministry ?? '', cut),
    href: input.hasUpdate(u.id) ? routeHref('updates', textArg(u.id)) : null,
    ...(aiWritten(u) ? { ai: { first: u.title } } : {})
  });
  for (const u of withDeadline) {
    if (!isCuratedUpdate(u)) continue;
    const key = canonicalKey(input.index, updateKey(u.id));
    if (take(key)) dated.push(updateRow(u, key, cutOfRow(key, u.deadline ?? '', u.id)));
  }

  // 遠い仮の締切（lib/dates.ts の farDeadline）は、締切の定めがないものとして扱うので、締切の行にしない
  for (const g of input.jgrants) {
    if (!g.end || !parseYmd(g.end) || !isOpenGrant(g, today) || g.area !== '全国' || farDeadline(g.end, today)) continue;
    const key = canonicalKey(input.index, jgrantKey(g.id));
    if (!take(key)) continue;
    auto.push({ key, kind: 'grant', date: g.end, days: left(g.end), when: dueWhen(g.end), title: `${g.title}の締切`, note: withCut('受付中の補助金（Jグランツ）', cutOfRow(key, g.end)), href: routeHref('find', textArg(g.id)) });
  }

  for (const u of withDeadline) {
    if (isCuratedUpdate(u)) continue;
    const key = canonicalKey(input.index, updateKey(u.id));
    // Jグランツの補助金は、補助金の一覧の側から出す（全国が対象のものだけ）
    if (key.startsWith(jgrantKey('')) || !take(key)) continue;
    auto.push(updateRow(u, key, cutOfRow(key, u.deadline ?? '', u.id)));
  }

  // 案件の名前は、同じIDの動きから写す（その動きをAIが書いていれば、札を付ける）
  let upById: Map<string, UpdateItem> | null = null;
  for (const m of input.matters) {
    if (!m.top || !m.next || coveredMatters.has(m.id)) continue;
    const key = `matter:${m.id}`;
    if (!take(key)) continue;
    upById ??= new Map(input.updates.map(u => [u.id, u]));
    const ai = matterAi(m, upById);
    undated.push({ key, kind: 'matter', date: null, days: null, when: m.next.when, title: m.next.what, note: `次の節目 ・ ${m.title}`, href: routeHref('watch', textArg(m.id)), ...(ai ? { ai: { second: m.title } } : {}) });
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
 * 受付中の補助金（Jグランツ）の数（open）と、そのうち受付の始まる前のもの（soon）、締切まで days 日以内（きょうと、ちょうど days 日後を含む）のもの（closing）の数。
 * open は「制度をさがす」の一覧・このサイトについて・さがすの数と同じ数え方（lib/jgrants.ts の isListedGrant。
 * 採択のあとの手続き・練習用の窓口は数えない。AIのサーバーと同じ）。日数は、ウォッチの「締切まで14日以内」と同じ（lib/watch.ts の NEAR_DAYS）
 */
export function grantCounts(items: readonly JGrant[], today: string, days = NEAR_DAYS): { open: number; soon: number; closing: number } {
  let open = 0;
  let soon = 0;
  let closing = 0;
  for (const g of items) {
    if (!isListedGrant(g, today)) continue;
    open++;
    if (jgrantPhase(g, today) === 'soon') soon++;
    const n = g.end ? daysBetween(today, g.end) : null;
    if (n != null && n >= 0 && n <= days) closing++;
  }
  return { open, soon, closing };
}

/* ---------- 動きのまとめの見出し ---------- */

/**
 * ホームの、動きのまとめ（briefing.json）の見出し。まとめの日（YYYY-MM-DD）がきょうなら「きょうの動き」、
 * きのうなら「きのうの動き」、それより前なら「11月25日（水）の動き」（日付は lib/dates.ts の dayText）。日が分からなければ「最新の動き」
 */
export function briefHeading(date: string | null | undefined, today: string): string {
  const n = date && parseYmd(date) ? daysBetween(date, today) : null;
  if (n == null || !date) return '最新の動き';
  if (n <= 0) return 'きょうの動き';
  if (n === 1) return 'きのうの動き';
  return `${dayText(date, today)}の動き`;
}

/**
 * ホームの、動きのまとめの見出しと、行ごとに動きの日を出すか。見出しは、まとめに並ぶ動きの日（dates。並ぶ順）から決める
 * （まとめを作った日ではない。まとめは直近3日の動きから選ぶので、作った日の「きのうの動き」の下に、3日前の動きが並ぶことがある）。
 * 並ぶ動きがみな同じ日なら、その日の言い方（briefHeading：「きょうの動き」「きのうの動き」「12月15日（火）の動き」）で、行に日は出さない。
 * いくつかの日にまたがるとき（日の分からない動きがあるときも）は「最新の動き」で、行ごとにその動きの日（lib/dates.ts の dayText）を出す。
 * 並ぶ動きが無いときは、まとめの日（fallback）の言い方
 */
export function briefTitle(dates: readonly (string | null | undefined)[], fallback: string | null | undefined, today: string): { heading: string; rowDates: boolean } {
  if (!dates.length) return { heading: briefHeading(fallback, today), rowDates: false };
  const days = new Set(dates.map(d => (d && parseYmd(d) ? d.slice(0, 10) : '')));
  const [only] = days;
  if (days.size === 1 && only) return { heading: briefHeading(only, today), rowDates: false };
  return { heading: briefHeading(null, today), rowDates: true };
}

/**
 * ホームの「このまとめについて聞く」で、AIに聞くへ送る質問。見出し（briefHeading）と同じ日の言い方で聞く
 * （何日も前のまとめを「きょうの動き」と呼ばない）
 */
export const briefQuestion = (heading: string): string => `${heading}をまとめて教えて`;
