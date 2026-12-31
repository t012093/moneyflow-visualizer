/**
 * ホームの決まりごと（画面を持たない部分）。
 *   ・事業と支出先の数：収集の記録（runs/datasets.json）にある、取り込んだ数から（大きな事業のファイルは読まない）
 *   ・締切と予定：人が書いた予定（calendar.json）、案件の次の節目、制度の締切、締切のある動きを1つの一覧に
 *   ・受付中の補助金の数と、2週間以内に締切のものの数
 *   ・動きのまとめについて、AIに聞くへ送る質問（きょうのものでなければ、その日の名前で）
 * お金の流れの図は lib/homeMoney.ts、補助金の列は lib/homeGrants.ts。
 * データの新しさの一行は、「このサイトについて」と同じまとめ（lib/about.ts の collectionStatus・groupLine）から書く。
 */
import type { CalendarEntry, JGrant, Matter, Program, SourceStatus, UpdateItem } from '../types.ts';
import { argText, textArg, routeHref } from '../state/route.ts';
import { heldCount, RS_SOURCE_ID } from '../data/runs.ts';
import type { RecordState } from './about.ts';
import { calendarEnd, calendarWhen, dayText, daysBetween, parseYmd } from './dates.ts';
import { callProgram, keyProgram } from './callProgram.ts';
import { cutoffOf, deadlineTime, isOpenNow, isTimeUp } from './find.ts';
import { isListedGrant, jgrantPhase } from './jgrants.ts';
import { nextPassed } from './matters.ts';
import { tidyText } from './text.ts';
import { aiTitle, callCut, cutText, deadlineAhead, filterUpdates, matchesQuery, matterAiTitle, roundTime, sameRound, type AiSpot } from './updates.ts';
import { canonicalKey, jgrantKey, NEAR_DAYS, programKey, updateKey, type WatchIndex } from './watch.ts';

/* ---------- 割合の書き方 ---------- */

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

export type AgendaKind = 'calendar' | 'program' | 'update' | 'matter';

export interface HomeAgendaRow {
  /** 同じものを1つに数えるためのキー */
  key: string;
  kind: AgendaKind;
  /** 日付（YYYY-MM-DD）。日程の決まっていない節目は null */
  date: string | null;
  /** あと何日か。きょうなら 0。日付が目安（「12月下旬」）のときと、日程が決まっていないときは null */
  days: number | null;
  /** 日付の書き方（締切は「締切 12月14日（月）」、時刻があれば「締切 12月14日（月）17時」。予定は「12月14日（月）」「12月下旬」「日程は未公表」。lib/dates.ts の dayText・calendarWhen） */
  when: string;
  /** 締切の時刻（「17時」）。締切の行で、時刻が分かるときだけ */
  time?: string;
  title: string;
  /** 出どころと説明（「中小企業庁」「次の節目 ・ 令和8年度 第2次補正予算」） */
  note: string;
  /** 開く先（無ければ null） */
  href: string | null;
  /**
   * AIが書いた文（lib/updates.ts の AiSpot）。first：題（title）の中の、AIが書いた動きの題／second：説明（note）の中の、
   * AIが書いた動きから名前を写した案件の名前。札は、その題のすぐあと（lib/updates.ts の aiTitle・matterAiTitle）
   */
  ai?: AiSpot;
  /** 制度の行：その制度の id（金額と対象を添えるため） */
  program?: string;
  /** 「締切をウォッチ」に渡すキー（予定と節目の行には無い） */
  dkey?: string;
}

export interface AgendaInput {
  calendar: readonly CalendarEntry[];
  matters: readonly Matter[];
  programs: readonly Program[];
  /** 動きの一覧（締切のあるもの：意見募集・人が書いた補助金の動きなど） */
  updates: readonly UpdateItem[];
  /** 同じ補助金を1つにまとめる索引（Jグランツの補助金・制度・動き） */
  index: Pick<WatchIndex, 'byKey'>;
  /** 一覧にある動きか（リンクを付けるかどうか） */
  hasUpdate: (id: string) => boolean;
}

export interface AgendaOptions {
  /** 日付のある行の上限 */
  max?: number;
  /** そのうち、自動で集めた締切（意見募集など）の行の上限 */
  maxAuto?: number;
  /** 日程の決まっていない節目の行の上限（日付のある行のあとに出す） */
  maxUndated?: number;
  /** 出さない行のキー（ホームで、すぐ上の補助金の帯にもう出ているもの） */
  skip?: (key: string) => boolean;
}

const norm = (s: string): string => tidyText(s).normalize('NFKC');

/** 人が書いた動きか（人が書いた予定と同じく、先に残す） */
const isCuratedUpdate = (u: Pick<UpdateItem, 'sourceId' | 'enriched'>): boolean => u.sourceId === 'curated' || u.enriched === 'curated';

/** 予定の名前に案件の名前が入っていれば、その予定は案件の次の節目のこと（「令和9年度予算の政府案、税制改正大綱」と「令和9年度予算」） */
const matterOfCalendar = (c: CalendarEntry, matters: readonly Matter[]): Matter | null =>
  matters.find(m => m.next && norm(m.title).length >= 4 && norm(c.title).includes(norm(m.title))) ?? null;

/**
 * 締切と予定の一覧。近い順。きょうより前のものは外す。
 *   ・人が書いた予定（calendar.json）。日付が目安のもの（「12月下旬」）は、残りの日数を出さず、その時期が終わるまで置く（lib/dates.ts の calendarEnd）
 *   ・人が整えた制度のうち、受付中で締切のあるもの
 *   ・締切のある動き（人が書いた動きと、意見募集などの自動で集めた動き。ふだん外す発表は除く）
 *     Jグランツの補助金は、すぐ上の帯（components/home/Grants.tsx）が全部を出すので、その動きも、ここには出さない
 *   ・いま動いている案件の次の節目（日程が決まっていないので、日付のある行のあとに）
 * 同じものを指す行（予定・制度・動き）は1行にまとめ、人が書いた予定、制度、人が書いた動き、自動で集めた動きの順に、先にあるものの書き方を使う。
 * 行が多いときは、人が書いたもの（予定・制度・動き）と案件を先に残し、自動で集めた締切は maxAuto 行まで（どれも近い順）。
 * 公募の締切の行（予定・動き）と同じ公募の、同じ回の制度に、締切より前に済ませる手順の期限があるときは（結び方は lib/callProgram.ts、
 * 同じ回か・期限のことばは lib/updates.ts の callCut・cutText。政策の動きの行と同じ決まり）、締切の行はそのままに、説明の前に、期限がまだならその期限
 * （「事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）」）、期限を過ぎたら「依頼済みの人だけ」（制度をさがすと同じことば）と添える。
 * hidden は、出さなかった行（日付のあるもの、日程の決まっていないものの順）。どこで見られるかは agendaRest。
 */
export function homeAgenda(input: AgendaInput, today: string, opt: AgendaOptions = {}): { rows: HomeAgendaRow[]; hidden: HomeAgendaRow[] } {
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
  const take = (key: string, always = false): boolean => {
    if (seen.has(key) || (!always && opt.skip?.(key))) return false;
    seen.add(key);
    return true;
  };

  // 公募の締切の行と同じ公募の制度（その制度の締切の日の行だけ。lib/updates.ts の callCut）に、手順の期限があれば、行に添えることば：
  // 期限まではその期限（「…は12月4日まで（あと1日）」）、過ぎたら「依頼済みの人だけ」（cutText）。どちらでもなければ null。
  // 制度は、政策の動きの行と同じ callProgram（その動きが一覧から無くなっていれば、同じ補助金としてまとめた制度：keyProgram）
  let upOf: Map<string, UpdateItem> | null = null;
  const join = { watchIndex: input.index, programs: input.programs };
  const progOfRow = (key: string, updateId?: string): Program | null => {
    upOf ??= new Map(input.updates.map(u => [u.id, u]));
    const u = updateId ? upOf.get(updateId) : undefined;
    return u ? callProgram(u, join) : keyProgram(key, join);
  };
  const cutOfRow = (key: string, date: string, updateId?: string): string | null => {
    const cut = callCut(progOfRow(key, updateId), date, today);
    return cut ? cutText(cut, today) : null;
  };
  const withCut = (note: string, cut: string | null): string => (cut ? (note ? `${cut} ・ ${note}` : cut) : note);
  // 締切の行の日付は「締切 12月14日（月）」「締切 12月14日（月）17時」（政策の動き・ウォッチ・制度をさがす・さがすの締切と同じ形。残りの日数は、行の左の数で出す）
  const dueWhen = (date: string, time = ''): string => `締切 ${dayText(date, today)}${time}`;

  const coveredMatters = new Set<string>();
  for (const c of input.calendar) {
    if (!parseYmd(c.date) || calendarEnd(c) < today) continue;
    const key = c.updateId ? canonicalKey(input.index, updateKey(c.updateId)) : `cal:${c.date}:${c.title}`;
    // 同じ公募の制度の、締切の時刻（「正午まで」）を過ぎた締切は、次の日と同じに、もう出さない（lib/timeUp.ts）
    const prog = c.updateId ? progOfRow(key, c.updateId) : null;
    if (prog && sameRound(prog, c.date) && isTimeUp(prog, today)) continue;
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
    const { next } = cutoffOf(p, today);
    // 締切より前の手順の期限は、帯（締切の日）には出ないので、いつも出す
    if (!take(key, !!next)) continue;
    const act = next?.date ?? p.deadline;
    const by = p.by ? ` ・ ${p.by}` : '';
    dated.push({
      key,
      kind: 'program',
      date: act,
      days: left(act),
      when: next ? dayText(act, today) : dueWhen(act, deadlineTime(p)),
      ...(!next && deadlineTime(p) ? { time: deadlineTime(p) } : {}),
      title: next ? `${p.name}：${next.what}の期限` : `${p.name}の締切`,
      note: next ? `申請の締切は${dayText(p.deadline, today)}${deadlineTime(p)}${by}` : (p.by ?? ''),
      href: routeHref('find', textArg(p.id)),
      program: p.id,
      dkey: programKey(p.id)
    });
  }

  const withDeadline = input.updates.filter(u => !u.noise && !!u.deadline && !!parseYmd(u.deadline) && deadlineAhead(u, today, callProgram(u, join)));
  const updateRow = (u: UpdateItem, key: string, cut: string | null, time = roundTime(callProgram(u, join), u.deadline ?? '')): HomeAgendaRow => ({
    key,
    kind: 'update',
    date: u.deadline ?? null,
    days: u.deadline ? left(u.deadline) : null,
    when: dueWhen(u.deadline ?? '', time),
    ...(time ? { time } : {}),
    title: u.title,
    note: withCut(u.ministry ?? '', cut),
    href: input.hasUpdate(u.id) ? routeHref('updates', textArg(u.id)) : null,
    dkey: updateKey(u.id),
    ...(aiTitle(u) ? { ai: { first: u.title } } : {})
  });
  for (const u of withDeadline) {
    if (!isCuratedUpdate(u)) continue;
    const key = canonicalKey(input.index, updateKey(u.id));
    if (take(key)) dated.push(updateRow(u, key, cutOfRow(key, u.deadline ?? '', u.id)));
  }

  for (const u of withDeadline) {
    if (isCuratedUpdate(u)) continue;
    const key = canonicalKey(input.index, updateKey(u.id));
    // Jグランツの補助金は、帯に出ている
    if (key.startsWith(jgrantKey('')) || !take(key)) continue;
    auto.push(updateRow(u, key, cutOfRow(key, u.deadline ?? '', u.id)));
  }

  // 案件の名前は、同じIDの動きから写す（その題をAIが書いていれば、札を付ける）
  let upById: Map<string, UpdateItem> | null = null;
  for (const m of input.matters) {
    // 目安の時期（「例年は12月下旬」）を過ぎた節目は、これからの予定ではない（ウォッチでは、過ぎたことと、記録が無いことを言う）
    if (!m.top || !m.next || nextPassed(m, today) || coveredMatters.has(m.id)) continue;
    const key = `matter:${m.id}`;
    if (!take(key)) continue;
    upById ??= new Map(input.updates.map(u => [u.id, u]));
    const ai = matterAiTitle(m, upById);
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
  const hidden = [...sortStable([...datedSorted.slice(d.length), ...autoSorted.slice(a.length)]), ...undated.slice(u.length)];
  return { rows: [...rows, ...u], hidden };
}

/**
 * 自動で集めた締切のほとんどは、意見募集。政策の動きの一覧を、このことばで絞る（「締切」も入れる：結果の公表のような、締切の無い発表を並べない）
 */
const CALLS = '意見募集 締切';

/**
 * 出さなかった行を、見られる所で分けたもの：政策の動きの一覧にある締切の数（updates）と、そのほかの行（rest）。
 * 政策の動きの一覧は新しい順で、締切だけに絞る所が無いので、どれも意見募集なら、一覧を絞ることば（query）と、その一覧に並ぶ件数（listed）を添える
 * （listed は、ホームに出した行も、締切を過ぎたばかりのものも入った、開いた先の件数）。
 * 制度と案件の行は、1つずつ、その制度・案件へ案内する（制度をさがすは、設定のある人には合う制度だけを、ウォッチは、動いている案件の一部だけを
 * 並べるので、一覧へ案内しても見つからないことがある）。行き先の無い予定は、名前と時期だけを言う
 */
export function agendaRest(hidden: readonly HomeAgendaRow[], upById: ReadonlyMap<string, UpdateItem>): { updates: number; query: string; listed: number; rest: HomeAgendaRow[] } {
  const VIEW = routeHref('updates') + '/';
  const [ups, rest] = [hidden.filter(r => r.href?.startsWith(VIEW)), hidden.filter(r => !r.href?.startsWith(VIEW))];
  const calls = ups.every(r => {
    const u = upById.get(argText(r.href?.slice(VIEW.length) ?? ''));
    return !!u && matchesQuery(u, CALLS);
  });
  const query = ups.length && calls ? CALLS : '';
  return { updates: ups.length, query, listed: query ? filterUpdates([...upById.values()], { type: 'all', theme: 'all', query, showAll: false }).length : 0, rest };
}

/* ---------- 制度・補助金の数 ---------- */

/**
 * 受付中の補助金（Jグランツ）の数（open）と、そのうち受付の始まる前のもの（soon）、締切まで days 日以内（きょうと、ちょうど days 日後を含む）のもの（closing）の数。
 * open は「制度をさがす」の一覧・このサイトについて・さがすの数と同じ数え方（lib/jgrants.ts の isListedGrant。
 * 新しく申し込めない窓口（procedure）は数えない。AIのサーバーと同じ）。日数は、ウォッチの「締切まで14日以内」と同じ（lib/watch.ts の NEAR_DAYS）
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

/* ---------- 動きのまとめの呼び方 ---------- */

/**
 * 動きのまとめ（briefing.json）の呼び方。まとめの日（YYYY-MM-DD）がきょうなら「きょうの動き」、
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
 * ホームの「新しい動きについてAIに聞く」で、AIに聞くへ送る質問。まとめの日の言い方（briefHeading）で聞く
 * （何日も前のまとめを「きょうの動き」と呼ばない）
 */
export const briefQuestion = (heading: string): string => `${heading}をまとめて教えて`;
