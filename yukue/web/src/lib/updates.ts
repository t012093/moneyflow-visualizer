/** 「政策の動き」の並べ方・絞り込み・ホームに出す分の取り出し。どれも純粋な関数。 */
import type { Briefing, CalendarEntry, Matter, ThemeId, UpdateItem, UpdateType } from '../types.ts';
import { calendarWhen, dayLabel, daysBetween, deadlineLabel, parseYmd } from './dates.ts';

/** 新しい日付が先。同じ日のなかでは、重要度の高い順（同じなら元の順） */
export function sortUpdates(items: readonly UpdateItem[]): UpdateItem[] {
  return items
    .map((u, i) => ({ u, i }))
    .sort((a, b) => (a.u.date < b.u.date ? 1 : a.u.date > b.u.date ? -1 : b.u.importance - a.u.importance || a.i - b.i))
    .map(x => x.u);
}

/** 既定の一覧に出す分（人事・入札・会見などを外したもの） */
export const withoutNoise = (items: readonly UpdateItem[]): UpdateItem[] => items.filter(u => !u.noise);

/** 全角・半角、大文字・小文字のちがいをそろえる */
export const normalizeText = (s: string): string => s.normalize('NFKC').toLowerCase();

/** キーワード（空白で区切ると、すべてを含むもの）。題・要約・発表元を見る */
export function matchesQuery(u: UpdateItem, query: string): boolean {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = normalizeText(`${u.title}\n${u.summary}\n${u.ministry}`);
  return terms.every(t => hay.includes(t));
}

export interface UpdateFilter {
  type: UpdateType | 'all';
  theme: ThemeId | 'all';
  query: string;
  /** 人事・入札・会見なども出す */
  showAll: boolean;
}

export function filterUpdates(items: readonly UpdateItem[], f: UpdateFilter): UpdateItem[] {
  return items.filter(
    u =>
      (f.showAll || !u.noise) &&
      (f.type === 'all' || u.type === f.type) &&
      (f.theme === 'all' || u.theme === f.theme) &&
      matchesQuery(u, f.query)
  );
}

export interface DayGroup {
  date: string;
  items: UpdateItem[];
}

/** 日付ごとにまとめる（渡された順を保つ） */
export function groupByDay(items: readonly UpdateItem[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const u of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === u.date) last.items.push(u);
    else groups.push({ date: u.date, items: [u] });
  }
  return groups;
}

/** 収集したときの段階の呼び名（データのまま）。画面と答えに出すときは stageText（受付の段階は、きょうの日付で言い方を決める） */
export function stageName(u: Pick<UpdateItem, 'stage'>): string | null {
  if (!u.stage) return null;
  return u.stage.label || u.stage.steps[u.stage.index] || null;
}

/* ---------- 受付・意見募集の、きょうの状態 ---------- */

/** 締切まで受け付ける段階の種類。call：補助金などの公募／comment：意見募集（パブリック・コメント） */
export type CallKind = 'call' | 'comment';

/** 締切まで受け付ける段階の名前（収集システムの段階の名前：collector/src/classify.ts の STEPS） */
const CALL_STEP: Readonly<Record<string, CallKind>> = { 公募中: 'call', 公募: 'call', 意見募集: 'comment' };

/** 段階の名前としての呼び名（いまの状態は言わない） */
const CALL_NAME: Readonly<Record<CallKind, string>> = { call: '公募', comment: '意見募集' };

/**
 * 段階の呼び名を、状態を言わない名前に（「公募中」→「公募」。ほかの呼び名はそのまま）。段階を並べて見せるところ
 * （政策の動きのカードの「段階：」、ウォッチの案件の段階の線）で使う。いまの状態は callState の印と文で言う
 */
export function stepLabel(step: string): string {
  const kind = CALL_STEP[step];
  return kind ? CALL_NAME[kind] : step;
}

/** 案件のいまの段階の呼び名（状態を言わない名前。公募・意見募集の、きょうの状態は matterCall） */
export const matterStepName = (m: Pick<Matter, 'steps' | 'cur'>): string => stepLabel(m.steps[m.cur] ?? '');

/** いまの段階が、締切まで受け付ける段階（公募・意見募集）なら、その種類。ほかは null */
export function callKind(u: Pick<UpdateItem, 'stage'>): CallKind | null {
  const s = u.stage;
  if (!s) return null;
  return CALL_STEP[s.steps[s.index] ?? ''] ?? CALL_STEP[s.label] ?? null;
}

export interface CallState {
  kind: CallKind;
  /** open：締切の日まで（締切の日も含む）／closed：締切を過ぎた */
  phase: 'open' | 'closed';
  /** 締切（YYYY-MM-DD） */
  deadline: string;
  /** 締切まで、あと何日か（きょうが締切なら 0。過ぎていれば負） */
  left: number;
  /** 丸い印のことば（「公募中」「意見募集中」「公募は終了」「意見募集は終了」） */
  word: string;
  /** 印の横の、日付の1行（「締切 12月15日（あと11日）」「12月15日で締め切られました」） */
  line: string;
  /** 短い1行の中で言うとき（「意見募集中（12月18日まで）」「意見募集は12月18日で終了」） */
  short: string;
  /** かっこの中で言うとき（「意見募集中・12月18日まで」「意見募集は12月18日で終了」。かんたん応答の答え） */
  note: string;
  /** 文で言うとき（「意見募集は12月18日まで（あと14日）です。」「意見募集は12月18日で締め切られました。」） */
  sentence: string;
}

/**
 * 公募・意見募集が、きょう（日本時間）どうなっているか。締切（deadline）をきょうとくらべて決める。どの画面・答えも、これを使う
 * （収集したときの段階の名前「公募中」「意見募集」を、締切を過ぎてからも、いまの状態として出さないように）。
 * 受付の段階でないもの、締切の日付がない・読めないものは null（分からない状態は言わない）
 */
export function callState(u: Pick<UpdateItem, 'stage' | 'deadline'>, today: string): CallState | null {
  const kind = callKind(u);
  const deadline = u.deadline;
  if (!kind || !deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return null;
  const left = daysBetween(today, deadline);
  if (left == null) return null;
  const name = CALL_NAME[kind];
  const day = dayLabel(deadline, today);
  if (left < 0) {
    const short = `${name}は${day}で終了`;
    return { kind, phase: 'closed', deadline, left, word: `${name}は終了`, line: `${day}で締め切られました`, short, note: short, sentence: `${name}は${day}で締め切られました。` };
  }
  return {
    kind,
    phase: 'open',
    deadline,
    left,
    word: `${name}中`,
    line: deadlineLabel(deadline, today) ?? '',
    short: `${name}中（${left === 0 ? 'きょう' : day}まで）`,
    note: `${name}中・${left === 0 ? 'きょう' : day}まで`,
    sentence: left === 0 ? `${name}は、きょう（${day}）までです。` : `${name}は${day}まで（あと${left}日）です。`
  };
}

/**
 * 1行の中に出す段階の言い方（流れ図の関連する動き・さがすの行・ホームの行）。公募・意見募集は、きょうの状態と日付
 * （callState の short：「意見募集中（12月18日まで）」「意見募集は12月18日で終了」）。
 * 締切の日付がなくて状態が分からないときは、段階の名前だけ（「公募」「意見募集」）。ほかの段階は、データの呼び名のまま
 */
export function stageText(u: Pick<UpdateItem, 'stage' | 'deadline'>, today: string): string | null {
  const kind = callKind(u);
  if (!kind) return stageName(u);
  return callState(u, today)?.short ?? CALL_NAME[kind];
}

/** いまの段階が公募・意見募集の段階か（「公募中」「公募」「意見募集」） */
export const isCallStep = (step: string | undefined): boolean => !!CALL_STEP[step ?? ''];

/**
 * 案件のいまの段階が公募・意見募集なら、その状態をあらわす動き（案件と同じIDの動き、なければひも付いた動きのうち、
 * 受付の段階にあって締切の日付が読めるもの）。きょうの日付によらないので、データを読んだときに1回だけ引ける（さがすの行）
 */
export function matterCallUpdate(m: Pick<Matter, 'id' | 'steps' | 'cur' | 'updateIds'>, upById: ReadonlyMap<string, UpdateItem>): UpdateItem | null {
  if (!isCallStep(m.steps[m.cur])) return null;
  for (const id of [m.id, ...m.updateIds]) {
    const u = upById.get(id);
    if (u && callKind(u) && /^\d{4}-\d{2}-\d{2}$/.test(u.deadline ?? '') && parseYmd(u.deadline)) return u;
  }
  return null;
}

/** 案件のいまの段階が公募・意見募集で、その段階の動きに締切があれば、その状態（ウォッチの案件の札、さがすの行、チャットの答え） */
export function matterCall(m: Pick<Matter, 'id' | 'steps' | 'cur' | 'updateIds'>, upById: ReadonlyMap<string, UpdateItem>, today: string): CallState | null {
  const u = matterCallUpdate(m, upById);
  return u ? callState(u, today) : null;
}

/* ---------- AIが書いた文の印 ---------- */

/** AIが書いた文に付ける札（政策の動きのカードと同じ。「このサイトについて」の「AI要約」などの札） */
export const AI_MARK = 'AI要約';
/** 文の中で、AIが書いた文の前に付ける印（かんたん応答の答え） */
export const AI_MARK_TEXT = `［${AI_MARK}］`;

/** 題・要約・「何が変わる」などを、AIが書いた動きか */
export const aiWritten = (u: Pick<UpdateItem, 'enriched'> | null | undefined): boolean => u?.enriched === 'ai';

/** 案件の題・要約・「何が変わる」などが、AIが書いた動きから写したものか（案件の題と文は、同じIDの動きから写す） */
export const matterAi = (m: Pick<Matter, 'id'>, upById: ReadonlyMap<string, UpdateItem>): boolean => aiWritten(upById.get(m.id));

/** 成立・公布・施行まで進んだ法律か */
export function isPassedLaw(u: UpdateItem): boolean {
  if (u.type !== 'law' || !u.stage) return false;
  const passed = u.stage.steps.indexOf('成立');
  return u.stage.index >= (passed >= 0 ? passed : 3);
}

/** https:// で始まるリンクだけを通す */
export const isHttps = (url: string | null | undefined): url is string => typeof url === 'string' && /^https:\/\//.test(url);
export const safeLinks = <T extends { url: string }>(links: readonly T[] | null | undefined): T[] =>
  (links ?? []).filter(l => isHttps(l.url));

export interface BriefItem {
  update: UpdateItem;
  text: string;
  /**
   * text をAIが書いたか。動きの題・要約をそのまま使った行は、その動きをAIが整えたか（briefing.json の method は、
   * 3件のうち1件でもAIなら 'ai' なので、人が書いた要約の行にまで印を付けないように）。まとめが自分で書いた文は、method が 'ai' か
   */
  ai: boolean;
}

/**
 * 「きょうの国の動き」。briefing.json の id を動きの一覧と突き合わせ、見つからない id は飛ばす。
 * 1件も残らないときは、直近1週間で重要度の高い動きを3件、題のまま出す。
 */
export function resolveBriefing(briefing: Briefing | null, updates: readonly UpdateItem[], max = 5): BriefItem[] {
  const byId = new Map(updates.map(u => [u.id, u]));
  const out: BriefItem[] = [];
  for (const it of briefing?.items ?? []) {
    const update = byId.get(it.id);
    if (!update || out.some(x => x.update.id === update.id)) continue;
    const text = it.text || update.title;
    const own = text === update.title || text === update.summary;
    out.push({ update, text, ai: own ? aiWritten(update) : briefing?.method === 'ai' });
  }
  if (out.length) return out.slice(0, max);
  const visible = sortUpdates(withoutNoise(updates));
  const latest = visible[0]?.date;
  if (!latest) return [];
  return visible
    .filter(u => {
      const age = daysBetween(u.date, latest);
      return age != null && age <= 7;
    })
    .sort((a, b) => b.importance - a.importance)
    .slice(0, 3)
    .map(update => ({ update, text: update.title, ai: aiWritten(update) }));
}

export interface AgendaRow {
  /** 並べ替え用（YYYY-MM-DD） */
  date: string;
  /** 表示用（「12.14 月」「12月下旬」） */
  when: string;
  title: string;
  note: string;
  /** 関連する動き（一覧にあるものだけ） */
  updateId?: string;
}

/**
 * 「これからの予定」。calendar.json と、動きに書かれた締切を合わせて、近い順に並べる。
 * きょうより前のものは外す。同じ動きが両方にあるときは、calendar.json の書き方を使う。
 */
export function upcoming(
  calendar: readonly CalendarEntry[],
  updates: readonly UpdateItem[],
  today: string,
  max = 6
): AgendaRow[] {
  const ids = new Set(updates.map(u => u.id));
  const rows: AgendaRow[] = [];
  const linked = new Set<string>();
  for (const c of calendar) {
    if (!parseYmd(c.date) || c.date < today) continue;
    const updateId = c.updateId && ids.has(c.updateId) ? c.updateId : undefined;
    if (c.updateId) linked.add(c.updateId);
    rows.push({ date: c.date, when: c.when || calendarWhen(c.date), title: c.title, note: c.note, updateId });
  }
  for (const u of updates) {
    if (u.noise || !u.deadline || !parseYmd(u.deadline) || u.deadline < today || linked.has(u.id)) continue;
    rows.push({ date: u.deadline, when: calendarWhen(u.deadline), title: u.title, note: `締切 ・ ${u.ministry}`, updateId: u.id });
  }
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.i - b.i))
    .slice(0, max)
    .map(x => x.r);
}

/**
 * その分野の動きから、目立たせる分をえらぶ（ホームの「フォロー中のテーマ」、流れ図の「関連する動き」、チャット）。
 * 直近 days 日のものを、重要度の高い順（同じなら新しい順）に並べる。
 * それで足りないときだけ、もっと前のものを同じ並びで足す。人事・入札・会見などは選ばない。
 */
export function pickByTheme(
  updates: readonly UpdateItem[],
  theme: ThemeId,
  count: number,
  today: string,
  days = 14
): UpdateItem[] {
  const pool = updates.filter(u => !u.noise && u.theme === theme);
  const byWeight = (a: UpdateItem, b: UpdateItem): number =>
    b.importance - a.importance || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const isRecent = (u: UpdateItem): boolean => {
    const age = daysBetween(u.date, today);
    return age != null && age <= days;
  };
  const recent = pool.filter(isRecent).sort(byWeight);
  if (recent.length >= count) return recent.slice(0, count);
  const older = pool.filter(u => !isRecent(u)).sort(byWeight);
  return [...recent, ...older].slice(0, count);
}
