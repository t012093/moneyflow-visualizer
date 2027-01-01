/**
 * ウォッチ：追っている案件・待ち受け（条件）・締切・追う分野と、「前回見たとき」からの変化。
 * どれも純粋な関数（「きょう」は引数で受け取る）。保存と書きかえは state/store.ts、画面は views/WatchView.tsx と components/watch/。
 * ことばを条件に読みかえる規則（standPhrase・readCond）、条件に合うものをさがす規則（hitsOf）、変化の数え方（changes）は、
 * デザインのファイル（design/yukue-sample/index.html）の同じ名前の関数を、実際のデータ（Jグランツ、人が整えた制度、政策の動き）に合わせて移したもの。
 */
import { plainRecord, plainStage } from '../../../shared/dietWords.ts';
import { newestAt } from '../../../shared/recorded.ts';
import { holdsWord, otherSpellings } from '../../../shared/spellings.ts';
import { AUD, KIND, PREFS, isThemeId } from '../content.ts';
import type { Audience, JGrant, Matter, Program, ThemeId, UpdateItem } from '../types.ts';
import { dayText, daysBetween, eventDateLabel, isUsableIso, jstDayOf, leftText, parseYmd } from './dates.ts';
import { cutNextText, cutoffOf, cutPastText, deadlineTime, isTimeUp, withDeadline } from './find.ts';
import { fmtYen, pieces } from './format.ts';
import { areaParts } from './jgrants.ts';
import { isMoving, NEXT_PAST_SHORT, nextWord } from './matters.ts';
import { aiTitle, callKind, eventAi, isHttps, matterStage, matterStepName, matterStop, pageProgram, twinOf, type AiSpot } from './updates.ts';

/* ---------- 保存する形 ---------- */

/** 追っている案件。cur・step と title は、前回「確認ずみにする」を押したとき（または足したとき）の段階と、案件の名前 */
export interface WatchedMatter {
  id: string;
  /**
   * 段階が進んだかを見るための控え：そのときの案件の段階の並び（steps）の何番目か（0から数える）。分からないときは -1。
   * 段階の並びが変わると、同じ番号が別の段階を指す（議員が提出した法案の並びが変わって、法律の並びでは、国会審議の番号は2から0に、成立は3から1に、
   * 税の並びでは、国会審議は3から0に、成立は4から1になった）ので、
   * くらべるときは、段階の名前でいまの並びの番号に読みかえる（watchedAt）
   */
  cur: number;
  /**
   * 控えの段階の名前（そのときの案件の steps[cur]。「国会審議」）。データにあるあいだに足した・確かめたときに書く（watchedMatter）。
   * この控えができる前に保存した控えと、この控えを知らない前の版のタブが保存し直した控えには無い（番号だけ。watchedAt が、控えを書いたときの
   * 段階の並びで名前に読みかえる）。
   * 段階の無い案件の控えと、名前が上限（STEP_MAX）より長い段階の控え、案件が変わった控え（resolveMatterIds）にも無い
   */
  step?: string;
  title: string;
  /**
   * 控えの題（title）が、AIが書いた動きの題を写したものか。データにあるあいだに足した・確かめたときに書く（watchedMatter）。
   * 案件がデータから消えたあとも、控えの題に「AI要約」の札を付けるため。この印ができる前に保存した控えには無い（だれが書いたか分からないので、札は付けない）
   */
  ai?: boolean;
  /** ここまで見せた（keys は、そのときあった出来事：eventNote） */
  shown?: Shown;
}

/**
 * ここまで見せた、という控え。足したとき（案件・待ち受け・締切）と「確認ずみにする」のとき（案件・待ち受け）に書く。
 * 「前回からの動き」は、これに無かったもの。前回見た日と、出来事や受付開始の日付とをくらべるだけでは、あとから集まったものを落とす：
 * 議案の経過はその日より後に載り、受付が始まってから載る補助金もある。開いたままのタブで「確認ずみにする」を押した人には、そのあいだに集まったものが見えていない。
 * 足したときに書くので、足しただけで「前回からの動き」が増えることもない。
 * この控えができる前に保存したものには無い。データのファイルがそろっていないあいだに書いたものは、日時だけ（どちらも、日時でくらべる）
 */
export interface Shown {
  /** 書いた日時（ISO 8601） */
  at: string;
  /** 見せたもの。待ち受けは、合っていたもののキー（noteKeys）。案件は、出来事（eventNote） */
  keys?: string[];
}

/** 待ち受けの条件。どの欄も、画面に出す言い方のまま持つ（分野だけは ID） */
export interface Condition {
  id: string;
  /** 利用者が入れたことば（「AIの補助金」） */
  q: string;
  kind: string[];
  words: string[];
  /**
   * ことばの組（words と同じ長さで、ことばごとに組の番号）。組どうしは、どれも題になければならない（「建築のDX」→「建築」と「DX」の両方）。
   * 同じ組のことばは、どれか1つでよい（並べるつなぎのことばで並べたもの：「再エネと脱炭素」「AI/DX」。つなぎのことばは readCond の上の決まり）。
   * 無ければ（前の読み方で保存した条件）、ことばのどれか1つでよい（保存したときの合い方のまま）
   */
  group?: number[];
  aud: string[];
  theme: ThemeId[];
  area: string[];
  /** ここまで見せた（保存した条件だけ。keys は、そのとき合っていたもの） */
  shown?: Shown;
}

/** 締切をウォッチしているもの。データから消えても残せるように、名前と日付の控えを持つ */
export interface WatchedDeadline {
  /** jg:<JグランツのID>／up:<動きのID>／prog:<制度のID> */
  key: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** 控えの題（title）が、AIが書いた動きの題か（watchedDeadline が書く。読み方は WatchedMatter の ai と同じ） */
  ai?: boolean;
  /** 足した日時（keys は無い）。足したときにもう近かった締切を、「締切が近づいています」と数えないように */
  shown?: Shown;
}

export interface WatchState {
  matters: WatchedMatter[];
  conds: Condition[];
  deadlines: WatchedDeadline[];
  follow: ThemeId[];
  /** 前回「確認ずみにする」を押した日時（ISO 8601）。はじめての人は、はじめて開いた日時 */
  seen: string;
}

export const COND_LABELS = { kind: '種類', words: 'ことば', aud: '対象', theme: '分野', area: '地域' } as const;
export type CondField = keyof typeof COND_LABELS;
export const COND_FIELDS = Object.keys(COND_LABELS) as CondField[];

/** まだ決まっていないことの根拠 */
export const BASIS = { said: '発表で「未定」とされている', silent: '発表には書かれていない' } as const;

/** 締切が近いとみなす日数（この日数以内に入ったら、変化として知らせる） */
export const NEAR_DAYS = 14;

export const emptyWatch = (now: Date): WatchState => ({ matters: [], conds: [], deadlines: [], follow: [], seen: now.toISOString() });

/** 案件・待ち受け・締切のどれかがあるか（分野だけを追っているときは、まだ「何もない」とみなす） */
export const hasWatches = (w: WatchState): boolean => w.matters.length > 0 || w.conds.length > 0 || w.deadlines.length > 0;

/* ---------- 保存されていた値の確認 ---------- */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const strList = (v: unknown, maxItems = 10, maxLen = 60): string[] =>
  Array.isArray(v) ? [...new Set(v.map(x => text(x, maxLen)).filter(Boolean))].slice(0, maxItems) : [];
const KEY_RE = /^(jg|up|prog):\S{1,200}$/;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 同じ文字列から、いつも同じ短い印を作る（FNV-1a） */
function hashOf(q: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < q.length; i++) {
    h ^= q.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** 待ち受けのID。同じことばなら、いつも同じ */
export const condIdOf = (q: string): string => 's' + hashOf(q);

/** 案件の出来事を、見せたものとして控えるときの形（「2026-12-14:1x2y3z」。日付と、文の印） */
const eventNote = (e: Pick<Matter['events'][number], 'date' | 'text'>): string => `${e.date}:${hashOf(e.text)}`;
const EVENT_NOTE_RE = /^\d{4}-\d{2}(?:-\d{2})?:[0-9a-z]{1,8}$/;
/** 1つの控えに書くものの数の上限。いまあるものだけでこれより多ければ、日時だけを控える（前に見せたものは、古いものから落とす：shownHits） */
const SHOWN_MAX = 1000;

/** 見せたものの控えを読み直す。日時が扱えなければ、控えごと捨てる。中身の形がちがえば、日時だけを残す */
function shownField(v: unknown, key: RegExp | null): { shown?: Shown } {
  if (!isObj(v) || typeof v.at !== 'string' || !isUsableIso(v.at)) return {};
  const ok = !!key && Array.isArray(v.keys) && v.keys.length <= SHOWN_MAX && v.keys.every(k => typeof k === 'string' && key.test(k));
  return { shown: { at: new Date(v.at).toISOString(), ...(ok ? { keys: [...(v.keys as string[])] } : {}) } };
}

/** 見せたものの控えを書く。多すぎるときは、日時だけ */
const shownNow = (at: string, keys: readonly string[]): Shown => ({ at, ...(keys.length <= SHOWN_MAX ? { keys: [...keys] } : {}) });

export function cleanCondition(v: unknown): Condition | null {
  if (!isObj(v)) return null;
  const q = text(v.q, 60);
  if (!q) return null;
  const id = text(v.id, 40).replace(/[^\w-]/g, '') || condIdOf(q);
  const rawTheme = strList(v.theme);
  const theme = rawTheme.filter(isThemeId);
  // 分野の条件が、どれも知らない分野だったときは、条件の意味が変わってしまう（すべての分野に合う）ので捨てる
  if (rawTheme.length && !theme.length) return null;
  const { words, group } = cleanWords(v.words, v.group);
  return {
    id,
    q,
    kind: strList(v.kind),
    words,
    ...(group ? { group } : {}),
    aud: strList(v.aud),
    theme,
    area: strList(v.area),
    ...shownField(v.shown, KEY_RE)
  };
}

/**
 * ことばと、その組の番号を読み直す（strList と同じく、空のもの・重なりを捨て、10個まで）。
 * 組の番号が無ければ、前の読み方の条件として組を持たせない（どれか1つでよい、のまま）。
 * 番号がこわれていれば、そのことばだけで1つの組にする（どれも題にあることが要る、いちばんせまい読み方。条件を広げない）
 */
function cleanWords(rawWords: unknown, rawGroup: unknown): { words: string[]; group: number[] | null } {
  const list = Array.isArray(rawWords) ? rawWords : [];
  const nums = Array.isArray(rawGroup) && rawGroup.length === list.length ? rawGroup : null;
  const words: string[] = [];
  const group: number[] = [];
  for (let i = 0; i < list.length && i < WATCH_READ_LIMIT && words.length < 10; i++) {
    const w = text(list[i], 60);
    if (!w || words.includes(w)) continue;
    const g = nums?.[i];
    words.push(w);
    group.push(typeof g === 'number' && Number.isInteger(g) && g >= 0 && g < 10 ? g : 10 + i);
  }
  return { words, group: Array.isArray(rawGroup) ? renumber(group) : null };
}

/** 組の番号を、出てきた順に 0, 1, 2 … にそろえる */
function renumber(group: readonly number[]): number[] {
  const order: number[] = [];
  return group.map(g => {
    if (!order.includes(g)) order.push(g);
    return order.indexOf(g);
  });
}

/** ことばを組に分ける（組どうしは「どれも」、組の中は「どれか1つ」）。組の番号が無い条件（前の読み方）は、全部で1つの組 */
export function wordSets(c: Pick<Condition, 'words' | 'group'>): string[][] {
  if (!c.words.length) return [];
  const g = c.group && c.group.length === c.words.length ? c.group : null;
  if (!g) return [[...c.words]];
  const sets: string[][] = [];
  const at = new Map<number, number>();
  c.words.forEach((w, i) => {
    const k = g[i]!;
    if (!at.has(k)) {
      at.set(k, sets.length);
      sets.push([]);
    }
    sets[at.get(k)!]!.push(w);
  });
  return sets;
}

/** 足せる待ち受けの数（state/store.ts の addCondition。ここまで来たら、ウォッチの「待ち受け」の節がそう言う） */
export const STANDS_MAX = 100;
/**
 * 読み直したあとに残す数。どれも、足せる数より多い（足したものが、次に開いたときに、だまって消えないように）：
 * 案件と締切は、データにある数（案件は数十件、締切のあるものは数百件）より多い。待ち受けは STANDS_MAX の2倍（外したものは、足したあとでももどせるので）。
 * ファイルから読むとき（lib/backup.ts）も、同じ数で見る
 */
export const WATCH_MAX = { matters: 1000, conds: 2 * STANDS_MAX, deadlines: 1000 } as const;
/** 1つの並びから読む項目の数の上限。とても長い並び（こわれた・手で書きかえたもの）でも、読む手間をここで止める */
export const WATCH_READ_LIMIT = 5000;

/** 控えの題がAIの題かの印は、true か false のときだけ残す（ほかの値は捨てる。無いものは無いまま） */
const aiFlag = (v: unknown): { ai?: boolean } => (typeof v === 'boolean' ? { ai: v } : {});

/** 段階の名前の控えの長さの上限（集めた段階の名前は、どれも短い：「国会審議」「政府案を決定」） */
const STEP_MAX = 60;
/**
 * 段階の名前の控えは、空でない、上限までの長さの文字列だけを、そのまま残す（ほかの値は捨てる。無いものは無いまま）。
 * 名前は、案件の段階の名前と同じ文字でなければ引けない（watchedAt）ので、ほかの欄のように端の空白をはずしたり、切りつめたりはしない。
 * 控えを書くとき（watchedMatter）も、この決まりに合う名前だけを書く（ファイルに保存した控えを、読み直しで変えないように：lib/backup.ts の checkWatch）
 */
const stepField = (v: unknown): { step?: string } => (typeof v === 'string' && v.length > 0 && v.length <= STEP_MAX ? { step: v } : {});

/** 並びの先頭から、上限までだけを返す */
const head = (v: unknown): readonly unknown[] => (Array.isArray(v) ? (v.length > WATCH_READ_LIMIT ? v.slice(0, WATCH_READ_LIMIT) : v) : []);

/**
 * 保存されていた値を読み直す。形がちがう部分は捨て、全体がこわれていれば空にする。
 * 重なりは Set で見て、残す数に届いたら読むのをやめる（並びが長くても、かかる手間は長さに比例し、上限で止まる）
 */
export function cleanWatch(raw: unknown, now: Date): WatchState {
  if (!isObj(raw)) return emptyWatch(now);
  const matters: WatchedMatter[] = [];
  const matterIds = new Set<string>();
  for (const m of head(raw.matters)) {
    if (matters.length >= WATCH_MAX.matters) break;
    if (!isObj(m)) continue;
    const id = text(m.id, 200);
    if (!id || matterIds.has(id)) continue;
    matterIds.add(id);
    const cur = typeof m.cur === 'number' && Number.isInteger(m.cur) && m.cur >= 0 ? m.cur : -1;
    matters.push({ id, cur, ...stepField(m.step), title: text(m.title, 300), ...aiFlag(m.ai), ...shownField(m.shown, EVENT_NOTE_RE) });
  }
  const conds: Condition[] = [];
  const condIds = new Set<string>();
  for (const c of head(raw.conds)) {
    if (conds.length >= WATCH_MAX.conds) break;
    const n = cleanCondition(c);
    // 地域のほかに条件が1つも残らないものは、すべてに合ってしまうので捨てる
    if (n && isSavable(n) && !condIds.has(n.id)) {
      condIds.add(n.id);
      conds.push(n);
    }
  }
  const deadlines: WatchedDeadline[] = [];
  const keys = new Set<string>();
  for (const d of head(raw.deadlines)) {
    if (deadlines.length >= WATCH_MAX.deadlines) break;
    if (!isObj(d)) continue;
    const key = text(d.key, 210);
    const date = text(d.date, 10);
    if (!KEY_RE.test(key) || !YMD_RE.test(date) || keys.has(key)) continue;
    keys.add(key);
    deadlines.push({ key, title: text(d.title, 300), date, ...aiFlag(d.ai), ...shownField(d.shown, null) });
  }
  const follow = new Set<ThemeId>();
  for (const x of head(raw.follow)) if (typeof x === 'string' && isThemeId(x)) follow.add(x);
  const t = typeof raw.seen === 'string' ? Date.parse(raw.seen) : NaN;
  return {
    matters,
    conds,
    deadlines,
    follow: [...follow],
    seen: Number.isNaN(t) ? now.toISOString() : new Date(t).toISOString()
  };
}

/**
 * 追っている案件のIDを、いまの案件のIDにそろえる（matters.json が無いときに動きのIDでウォッチしたものを、
 * その動きを含む案件に読みかえる）。同じ案件になったものは1つにする。変わらなければ、同じものを返す
 */
export function resolveMatterIds(w: WatchState, matterIdOf: (id: string) => string): WatchState {
  const matters: WatchedMatter[] = [];
  let changed = false;
  for (const m of w.matters) {
    const id = matterIdOf(m.id);
    if (id !== m.id) changed = true;
    const at = matters.findIndex(x => x.id === id);
    if (at >= 0) {
      changed = true;
      // もともとその案件のIDでウォッチしていたほう（段階の控えが正しいほう）を残す
      if (id === m.id) matters[at] = m;
      continue;
    }
    // 案件が変われば段階の並びも出来事も変わるので、段階の控えは「分からない」にし（番号は -1。段階の名前は持たせない）、見せた出来事の控えは
    // 日時だけにする。題の控えと、その題をだれが書いたかの印は、そのまま
    matters.push(id === m.id ? m : { id, cur: -1, title: m.title, ...aiFlag(m.ai), ...(m.shown ? { shown: { at: m.shown.at } } : {}) });
  }
  return changed ? { ...w, matters } : w;
}

/**
 * 追っている案件の控えを書く（足したとき・「確認ずみにする」のとき。state/store.ts）。いまの段階（番号と、段階の名前）と題を写し、
 * 題が、AIが書いた題なら ai: true（lib/updates.ts の matterAiTitle と同じ決まり：案件と同じIDの動きの題をAIが書いたか）。
 * 段階の名前は、読み直しで残る名前（stepField）のときだけ書く（段階の無い案件には無い）。at は、いまの日時（いまある出来事を、見せたものとして控える）
 */
export function watchedMatter(
  id: string,
  m: Pick<Matter, 'id' | 'cur' | 'title' | 'steps' | 'events'>,
  index: Pick<WatchIndex, 'aiTitles'>,
  at: string
): WatchedMatter {
  return {
    id,
    cur: m.cur,
    ...stepField(m.steps[m.cur]),
    title: m.title,
    ...(index.aiTitles.has(m.id) ? { ai: true } : {}),
    shown: shownNow(at, m.events.map(eventNote))
  };
}

/** 議員が提出した法案（衆法・参法）の案件のID（collector/src/sources/shugiin.ts の kindCodeOf の shu・san） */
const MEMBER_BILL = /^gian:(?:shu|san)-/;

/**
 * 議員が提出した法案の、前の段階の並び。収集システムの collector/src/classify.ts の STAGES の law と tax を写したもの。
 * 前は、議員の法案も、内閣が提出した法案と同じ、種類ごとのこの並びで数えていた。いまは閣議を通らないので、提出から始まる並び
 * （classify.ts の MEMBER_STAGES：「国会審議・成立・公布・施行」「国会審議・成立・施行」）で、同じ段階でも番号がちがう
 * （法律の国会審議は2から0に、成立は3から1に。税の国会審議は3から0に、成立は4から1に）。段階の名前の無い、前に保存した控えの番号は、
 * この並びの番号として読む（watchedAt）。ただし、いまの並び（m.steps）で書いたと分かる控えと、まだこの並びのままのデータの案件は、
 * いまの並びで読む（stepsWhenSaved）。
 * 前に保存した控えの数え方なので、classify.ts の STAGES が変わっても、ここは変えない
 */
const MEMBER_STEPS_BEFORE: Record<'law' | 'tax', readonly string[]> = {
  law: ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'],
  tax: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行']
};

const sameSteps = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((s, i) => s === b[i]);

/** 段階の控えのうち、段階を読むのに見る欄。題（title）は、段階の名前の無い控えだけで見る（stepsWhenSaved） */
type SavedStep = Pick<WatchedMatter, 'cur' | 'step'> & Partial<Pick<WatchedMatter, 'title'>>;

/**
 * 段階の名前の無い控えの番号（cur）を、どの段階の並びで数えたか。議員が提出した法案で、いまの並びが前の並び（MEMBER_STEPS_BEFORE）と
 * ちがえば、ふつうは前の並び（前に保存した控え）。いまの並びで書いた控えも、入れかえの前から開いていたタブの前の版が、段階の名前を落として
 * 保存し直すことがある。次の2つは、そうした控えと分かるので、いまの並びで読む。
 * 1. 国会審議の番号より小さい番号（法律の0・1、税の0〜2）：前の並びでは、議員の法案を国会審議より前の段階に置かなかった
 *    （収集システムは国会審議の位置から置いた）
 * 2. 法律の番号2（前の並びの国会審議か、いまの並びの公布か）で、控えの題が法律の名前（「…法律」「…法」）のもの：法案の題は、
 *    成立すると「案」の付かない法律の名前に変わる（collector/src/sources/shugiin.ts）ので、国会審議のころの控えではない
 * 法律の番号3（前の並びの成立か、いまの並びの施行か）は、前の並びで読む（収集システムは、議員の法案を施行の段階には置かない：
 * collector/src/sources/shugiin.ts の BillStep。いまの並びの施行の控えはできない）。税の番号3（前の並びの国会審議）は、いまの並びには無い番号なので、
 * 前の並びで読む。ほかの案件（と、まだ前の並びのままのデータ）は、いまの並び
 */
function stepsWhenSaved(m: Pick<Matter, 'id' | 'type' | 'origin' | 'steps'>, wm: SavedStep): readonly string[] {
  const before = m.origin === 'bill' && MEMBER_BILL.test(m.id) && (m.type === 'law' || m.type === 'tax') ? MEMBER_STEPS_BEFORE[m.type] : null;
  if (!before || sameSteps(before, m.steps)) return m.steps;
  const diet = before.indexOf('国会審議');
  const promulgated = wm.cur === diet && diet < m.steps.length && /法律?$/.test(wm.title ?? '');
  return wm.cur < diet || promulgated ? m.steps : before;
}

/**
 * 控えの段階（前回「確認ずみにする」を押したとき、または足したときの段階）が、案件のいまの段階の並びの何番目か。分からなければ -1。
 * 控えの段階の名前は、段階の名前の控え（step）。名前の無い、前に保存した控えは、番号を、控えを書いたときの並び（stepsWhenSaved）で名前に読みかえる
 * （議員の法律の法案の番号2は、前の並びの「国会審議」。控えの題が、成立したあとの法律の名前なら、いまの並びの「公布」。税の法案の番号3は、前の並びの
 * 「国会審議」。それより小さい番号は、いまの並びで読む）。いまの並びの同じ番号が同じ名前なら、その番号（段階の並びの変わっていない案件は、前と同じに番号でくらべる）。
 * ちがえば、いまの並びでその名前を引く（「国会審議」は、いまの議員の並びの番号0。いまの並びに無い名前なら -1）。
 * 控えを書いたときの並びの外の番号と、案件が変わった控え（resolveMatterIds）など、番号が -1 の控えも -1
 */
export function watchedAt(wm: SavedStep, m: Pick<Matter, 'id' | 'type' | 'origin' | 'steps'>): number {
  if (wm.cur < 0) return -1;
  const name = wm.step ?? stepsWhenSaved(m, wm)[wm.cur];
  if (name === undefined) return -1;
  return m.steps[wm.cur] === name ? wm.cur : m.steps.indexOf(name);
}

/* ---------- ことばを条件に読みかえる ---------- */

const KIND_RE: readonly (readonly [RegExp, string])[] = [
  [/補助金|助成/, '補助金・助成金'],
  [/給付|手当/, '給付'],
  [/法律|法案/, '法律'],
  [/税/, '税']
];
/** 名前にじかに付いていても、はずす種類（「ものづくり補助金」→「ものづくり」、「AI法案」→「AI」、「中小企業補助金」→ 対象だけ） */
const LOOSE_KINDS = '補助金|助成金|助成|法律案|法律|法案';
/** 「個人」「企業」が、名前の中（「個人事業主」「個人情報」「企業版ふるさと納税」「大企業」）でなく、それだけで言われているところ */
const alone = (term: string): RegExp =>
  new RegExp(`(?:^|[^\\p{L}\\p{N}]|[のとやか])${term}(?=$|[^\\p{L}\\p{N}]|[のにとやか]|向け|むけ|など|等|${LOOSE_KINDS})`, 'u');
const AUD_RE: readonly (readonly [RegExp, string])[] = [
  [/子育て/, '子育て世帯'],
  [/中小|事業|会社/, '事業者'],
  // 「企業向けの」「自治体や企業向けの」の「企業」は、事業者（対象の「事業者・中小企業」。「会社」と同じ）
  [alone('企業'), '事業者'],
  [/NPO/i, 'NPO'],
  [/自治体/, '自治体'],
  // 「個人向けの給付」「個人補助金」の「個人」
  [alone('個人'), '個人']
];
/** 条件の「ことば」として読み取る話題 */
export const TOPICS: readonly string[] =
  '生成AI AI デジタル DX 省エネ 脱炭素 GX 子育て 創業 賃上げ 防災 農業 観光 輸出 介護 住宅 医療 教育 研究 再エネ 半導体 物価高'.split(' ');

/** 全角・半角と大文字・小文字をそろえる */
const fold = (s: string): string => s.normalize('NFKC').toUpperCase();
/** 題（fold した形）に、ことば（同じ）があるか。ほかの書き方（yukue/shared/spellings.ts）でも：「税制改正大綱」と「税制改正の大綱」 */
const titled = (title: string, w: string): boolean => [w, ...otherSpellings(w)].some(x => holdsWord(title, x));
const FROM_PROFILE = '（マイページから）';
/** 「事業者（マイページから）」→「事業者」 */
export const baseLabel = (s: string): string => s.replace(/（.*$/, '');

/** 頼みの終わり（「…たら」のあとの「教えて」「すぐに知らせてほしい」） */
const TELL_ME = '、?(?:すぐに?|また|ぜひ|必ず|メールで|ここで)?、?(?:教え|おしえ|お?知らせ|お?しらせ|連絡|通知|伝え)';
/** 頼みの前置き（「できたら、」「時間があったら」「すみませんが、」）。待つことばではない。あとに、頼みの文が続くときだけ */
const POLITE =
  /^(?:(?:もし)?(?:できたら|出来たら|できれば|出来れば|よかったら|良かったら|よければ|良ければ|可能なら(?:ば)?|可能であれば|(?:お?時間|余裕|ひま|暇)(?:が|の)?(?:あったら|あれば|ある(?:とき|時)に?)|お?手(?:が)?(?:すき|空き)(?:の(?:とき|時)に?|でしたら|なら)|(?:すみません|すいません|恐れ入ります)(?:が|けど)?|お願い(?:です|します)?(?:が|けど)?)[、。,\s]*)+(?=.*(?:たら|ウォッチ|待ち受け))/;
/** 「子ども」「ものづくり」「もう」の「も」は、つなぎのことばではない */
const ALSO = '(?<!子ど|こど|と|で|ど)も(?![のうしっ])';

/**
 * 頼みごとの文から、待ち受けることばだけを取り出す
 * （「AIの補助金が出たら教えて」→「AIの補助金」、「待ち受けに、「省エネ」」→「省エネ」）。
 * 「次の給付金」の「次の」と、「給付金の中身」の「の中身」は、題でさがすことばではないので、はずす。
 * 全体をくくったかぎかっこは、はずしても同じ条件に読めるときだけはずす。読み方が変わるとき（「「建築 DX」」は2つのことばに、
 * 「「子育て」」は対象にもなる）は、そのまま1つのことばにするため、かっこを残す
 */
export function standPhrase(q: string): string {
  const said = String(q)
    .normalize('NFKC')
    .trim()
    .replace(POLITE, '')
    // 「まとめて法案をウォッチして」「法案をまとめてウォッチして」の「まとめて」は、題でさがすことばではない
    .replace(/^まとめて、?(?=.{2,}(?:ウォッチ|待ち受け|たら))|を?、?まとめて(?=(?:ウォッチ|待ち受け))/, m => (m.startsWith('を') ? 'を' : ''))
    .replace(/^もし(?!も)、?/, '')
    // 「年金の法案が気になるので、ウォッチして」：頼むわけは、待つことばではない
    .replace(/[がはも、]*気にな(?:って(?:い?る|い?ます)|る|ります)(?:ので|から|けど|のですが|んですが|んだけど|が)、?(?=(?:ウォッチ|待ち受け))/, 'を')
    .replace(/^(?:次回?|今度)の(?=[^。、]{0,20}(?:(?:補助|助成|給付|支援|奨励|交付)金|手当))/, '')
    .replace(/^(?!この|その|こちら)(.*(?:金|手当|制度))の(?:次回?|今度)の?(?=(?:公募|募集|受付|受け付け)(?:が|を|は|の|に|も|、)*(?:新しく|また|もう一度|いつか)?(?:出|で|始ま|はじま|再開|決ま|開始|あっ))/, '$1の')
    .replace(/[。.！!？?\s]+$/, '');
  const bare = said.replace(/^(待ち受け|ウォッチ)(に|へ)、?/, '');
  // 「ウォッチに、…を入れて」の「入れて」は、頼みのことば
  const p = (bare === said ? bare : bare.replace(/[をも、]*(入れて|入れたい|足したい|追加したい).*$/, ''))
    .replace(
      new RegExp(
        // 何が起きたらか。「閣議で」「国会で」「正式に」は、そのことばの一部
        `(?:について|(?<!なん|何|いつ|どこ|誰|だれ)でも|が|を|は|に|${ALSO}|、)*(?:(?:新しく|新たに|また|再び|ふたたび|もう(?:一度|一回|1度|1回)|もし|今度|次に|いつか|正式に|無事に?|ついに|実際に|(?:国会|[衆参]議?院|本会議|委員会|閣議)(?:で|にて|を)?)、?)*` +
          '(?:出たら|でたら|始まったら|発表されたら|公表されたら|発表になったら|公開されたら|決まったら|きまったら|分かったら|わかったら|進んだら|動いたら|動きがあったら|' +
          `(?:あったら|見つかったら|できたら|出来たら)(?=${TELL_ME}|$)|` +
          '成立したら|通ったら|通過したら|可決(?:され|し)たら|決定(?:され|し)たら|(?:公募|募集|受け?付け?)?開始(?:され|し|になっ)たら|施行されたら|変わったら|変更されたら|改正されたら|再開したら|再開されたら|待ち受け|ウォッチして|追って|追いかけて|足して|追加して).*$'
      ),
      ''
    )
    // ほかの「…たら教えて」（「省エネの補助金があったら教えて」「住宅の補助金が復活したら知らせて」）も、待つのは「が」「を」の前まで
    // （「子どもの手当増えたら教えて」のように、「が」を書かないときは、「手当」「補助金」などの名前の終わりまで）
    .replace(new RegExp(`((?:補助|助成|給付|支援|奨励|交付)金|手当|制度|減税|無償化|法案|法律)[^がをはも、。の「」]{1,12}たら${TELL_ME}.*$`), '$1')
    .replace(new RegExp(`(?:について|が|を|は|${ALSO}|、)+[^がをはも、。]{0,14}たら${TELL_ME}.*$`), '')
    // 「…をウォッチしたい」「…をウォッチに入れて」（「…をウォッチしたいのではなく、…」は、ちがう）
    .replace(/[をも]、?ウォッチ((したい|[にへ])[^、。]*)?$/, '')
    .replace(/((?:補助|助成|給付|支援|奨励|交付)金|手当)の(?:中身|内容|詳細|日程|規模|総額|金額|額)$/, '$1')
    // 「補助金でも助成金でも」は、どちらか
    .replace(/((?:補助|助成|給付|支援|奨励|交付)金|手当|制度)でも(?=(?:補助|助成|給付|支援|奨励|交付)金|手当|制度)/g, '$1か')
    .trim()
    .slice(0, 60);
  const inner = /^「([^「」『』]+)」$/.exec(p)?.[1]?.trim();
  if (!inner) return p;
  const a = readCond(inner);
  const b = readCond(p);
  return COND_FIELDS.every(k => (k === 'words' ? sameWords(a, b) : sameSet(a[k], b[k]))) ? inner : p;
}

/*
 * ことばを条件に読む決まり（readCond）。入れたことばは、部分を「つなぎのことば」でつないだもの。
 * 部分は、次のどれか1つとして読む：種類（補助金・助成金・給付・手当・法律・税…）、対象（中小企業・事業者・NPO・自治体・個人・
 * 「対象が子育て世帯の」）、地域（都道府県、「全国」、「地域を問わない」）、何も言っていない添えことば（「新しい」「情報」「関連」）、
 * 題でさがすことば。種類・対象・地域として読んだ部分は、どのつなぎのことばのとなりにあっても、ことばにはしない
 * （「法律と税」は種類が2つでことばは無い。「全国の補助金」は地域「全国」と種類が1つ）。
 * つなぎのことば：
 *   ・どちらも要る（ことばなら、どれも題になければならない。hitsOf）：「の」、空白（半角・全角）、「に関する」「向けの」などの添えことば。
 *     種類・対象・地域をはさんだ前と後ろも、どちらも要る（「建築に関するDX」「GX補助金の建築」→「建築」と「DX」「GX」と「建築」）
 *   ・どれか1つでよい（並べる）：「と」「や」「か」、「、」「,」「/」「&」、「および」「または」「もしくは」「あるいは」「ないし」「ならびに」
 *     （漢字の「及び」「又は」「若しくは」「並びに」も。「再エネと脱炭素」「省エネか再エネ」）。
 *     「&」「,」「/」がことばの一部になるのは、決まった3つの形だけ（くわしくは AMP_IN_WORD の上）：英字1文字どうしのあいだの「&」
 *     （「R&D」「M&A」。「R & D」も同じ）、空白を入れない位取りの「,」（「1,000万円」）、空白を入れない数字のあいだの「/」（「補助率1/2」）。
 *     ほかは、どれも並べる（「AI&DX」「3&4」「2025,2026」「AI/DX」「1 / 2」は、どれか1つ）。
 *     つなぎのことばの前後の空白は、片側だけでも、つなぎの一部（「AI, DX」「AI& DX」「建築 または DX」「再エネ と 脱炭素」「AI とDX」も、どれか1つ）。
 *     片側だけに空白のある「と」「や」「か」は、そこにあるままでつなぎのことばと読めるときだけ（「AI とうもろこし」の「と」は、ことばのはじまり）。
 *     「・」は種類どうしを並べるときだけ（「給付・税」）。ことばの中の「・」（「GX・DX」「デジタル化・AI導入」）は、ことばの一部。
 *     対象を「でも」「も」で並べたもの（「事業者でも個人でも使える」）も、並べる。対象と並べた、対象でないことば（「中小企業や農家向けの」の
 *     「農家」）は、ことばにする（対象とことばの両方が要るので、並べた意味より狭い）
 *   ・かな書きのことばの中の「の」「と」「や」「か」では分けない（「ふるさと納税」「ひとり親」「おかね」「のり」）。
 *     前が話題か、かなで終わる知っていることば（「子育ての」「ものづくりと」「こどもの未来」）なら分ける。「豊かな」「健やか」の中でも分けない
 * 名前にじかに付いた「手当」「給付」「税」は、名前の一部としてそのまま残し、種類としても読む（「児童手当」は「児童扶養手当」とは別のもの、
 *   「消費税」「ふるさと納税」）。長い名前のはじまりの種類も残す（「給付付き税額控除」「税額控除」）。
 *   話題に付いたもの（「賃上げ税制」「子育て給付」）と、「補助金」「法案」は、はずして話題・名前だけにする。
 *   名前の中の対象のことば（「小規模事業者持続化」「株式会社」）も、名前ごと残して、対象としても読む。
 * 話題の「子育て」（「子育て世帯」「子育て家庭」も）は、ことば「子育て」で、対象「子育て世帯」も言う（子育て世帯だけの制度は、
 *   題に「子育て」が無くても合う。hitsOf）。対象だけを言うのは「対象が子育て世帯の」。
 * 話題に何かが付いた言い方（「AI人材」「医療DX」「省エネ住宅」「研究開発」）は、話題だけにせず、そのまま1つのことばにする。
 * かぎかっこ（「」『』）でくくったところは、空白もふくめてそのまま1つのことばにし、種類・対象・地域としても読まない（「『子育て』の補助金」）
 */

/** かぎかっこでくくったところ（そのまま1つのことば） */
const QUOTED = /[「『]([^「」『』]+)[」』]/g;
/** かぎかっこでくくったところの、読むあいだの目印（私用の文字。どの読み方の規則にも当たらない） */
const MARK = /(\d+)/g;
/** 種類として読んだ部分（KIND_RE で読むもの）。前の「の」ごとはずす。長いものから */
const KIND_CUT = /(の)?(補助金|助成金|助成|給付金|給付|手当て?|法律案|法律|法案|税制|減税|増税|納税|税金|税)/g;
/** 種類のすぐ後ろの「制度」（「補助金制度」「助成制度」「給付金制度」は、種類だけ）。「税制」「税制改正」は、このまま */
const KIND_SYSTEM = /(補助金|助成金|助成|給付金)制度(?![\p{sc=Han}\p{sc=Katakana}A-Za-z0-9])/gu;
/** 名前の終わりとみなす文字（種類が長い名前のはじまりか、それだけかを見るとき）。かぎかっこの目印（私用の文字）も */
const NAME_END = /[|のにをがはでへとやか、・\s\p{Co}]/u;
/*
 * 部分の区切り：対象・地域のことばが、そこで1つの部分としてはじまる（終わる）ところ。はじめ・終わり、はずしたところ（|）、空白、
 * 並べる「、」（「または」「および」「/」なども、読む前に「、」にそろえる：listed）、「・」、つなぎの「の」「に」「と」「や」「か」、「向け」、
 * 後ろの「対象」（「中小企業対象の」「全国対象の」）。
 * 種類のほうは、前の名前（stemOf）と後ろの名前の続き（nameGoesOn）で、同じ区切りを見る
 */
const EDGE_BEFORE = '^|[|\\s、・のにとやか]|向け|むけ';
const EDGE_AFTER = '$|[|\\s、・のにとやか]|向け|むけ|対象';
/**
 * 「対象が子育て世帯の」は、対象だけを言う（ことば「子育て」にはしない）。ことばの「子育て」を外した条件の名前に使う。
 * 「子育て世帯向けの補助金」「子育ての補助金」と入れたときは、これまでどおり、ことば「子育て」にもする
 */
const FAMILY_FOR = /の?対象が子育て(?:世帯|家庭)の/g;
/** 地域を言わない（全国にかぎらない）ことの言い方。名前を作り直すときにも使う */
const AREA_ANY = /(?:どの地域でも|地域を問わ(?:ず|ない))の?/;
/** 地域の「全国」と言ったところ（部分の区切りのあいだ：「全国の補助金」「中小企業向けの全国の補助金」「補助金の全国」「日本全国の」「全国対象の」）。名前の中の「全国」（「全国旅行支援」）は、ことばのまま */
const NATION = new RegExp(`(?<=${EDGE_BEFORE})(?:日本)?全国(?:の|で|に|(?=${EDGE_AFTER}))`);
const KIND_LOOSE = new RegExp(`^(?:${LOOSE_KINDS})$`);
/**
 * 対象として読んだ部分（AUD_RE で読むもの）。後ろの「など」「向けの」などごとはずす。名前の中（「小規模事業者持続化」「株式会社」「個人情報」
 * 「中小企業等経営強化法」）でははずさない。名前にじかに付けても、はずす種類（「中小企業補助金」「NPO助成金」）の前なら、対象だけ。
 * 「子育て」は話題としても読むので、ここでははずさない
 */
const AUD_TERMS = '中小企業者|中小企業|中小事業者|中小|小規模事業者|個人事業主|事業者|事業|会社|企業|個人|NPO・団体|NPO法人|NPO|地方自治体|自治体';
/** 部分が、対象のことばだけか（「中小企業」「個人など」） */
const AUD_ONLY = new RegExp(`^(?:${AUD_TERMS})(?:など|等)?$`, 'i');
const AUD_CUT = new RegExp(
  `の?(?<=${EDGE_BEFORE})(?:${AUD_TERMS})(?:など|等)?(?:向け|むけ|向き)?(?:の|に|(?=${EDGE_AFTER}|${LOOSE_KINDS}))`,
  'gi'
);
/** どこにあっても区切りになる添えことば（どちらも要るつなぎ：「AIに関する研究開発」「子育てのための補助金」） */
const FILLER_CUT = /に関する|に関して|に関わる|に係る|に係わる|にかかる|に対する|に向けた|について|関連の|のための|のために|向けの|向けに|向け|むけの|むけ/g;
/**
 * だれが・どう使うかを言うだけの言い方（「中小企業が使える」「個人がもらえる」「AIを活用した」「中小企業が対象の」「個人対象の」）。
 * 前の助詞は、長いものから（「中小企業でも使える」「個人にも」「NPOは」「自治体なら」「中小企業だけが」「中小企業だけでも」）。
 * 「どこでも使える」「誰でも使える」は、何も言っていない。添えことばと同じく区切りにする（前の対象・ことばは、そのまま読む）
 */
const VERB_CUT =
  /(?:どこでも|誰でも|だれでも|だけでも|だけが|でも|にも|なら|だけ|が|で|に|も|は|を)?(?:使える|使う|使った|もらえる|受けられる|受け取れる|申請できる|申し込める|利用できる|活用できる|活用する|活用した|導入する|導入した|対象(?:の|と(?:した|する|して)|として|に|(?=$|[|\s、・])))/g;
/**
 * 対象を「でも」「にも」「も」で並べたところ（「事業者でも個人でも使える」「中小企業も個人も対象の」の、はじめの「でも」「も」）。
 * 並べるつなぎ（「、」）にする。対象のとなりのことば（「学生でも個人でも」の「学生」）も、対象と並べたことばになる。
 * かなのことば（「中小企業ものづくり」の「ものづくり」）の前では、並べるつなぎにしない
 */
const AUD_ALSO = new RegExp(
  `(?<=${AUD_TERMS})(?:でも|にも|も)(?=[^\\p{sc=Hiragana}|、\\s])|(?<=[^\\p{sc=Hiragana}|、\\s])(?:でも|にも|も)(?=${AUD_TERMS})`,
  'gu'
);
/**
 * 種類・対象・話題の前に付いた「新しい」（「新しい補助金」「大阪府の新しいAIの補助金」「新しい中小企業補助金」）。
 * 名前の一部のとき（「新しい資本主義」）は、はずさない
 */
const NEW_CUT = new RegExp(`(?:新しい|新しく|新たな|最新の?|新着の?)(?=補助金|助成|給付|手当|法律|法案|税|${AUD_TERMS}|${TOPICS.join('|')})`, 'gi');
/**
 * 添えことば（どちらも要るつなぎ）、だれが・どう使うかの言い方、前に付いた「新しい」を、区切り（|）にする。
 * 対象を「でも」「も」で並べたところは、並べるつなぎ（「、」）にする
 */
const cutFillers = (s: string): string => s.replace(FILLER_CUT, '|').replace(VERB_CUT, '|').replace(NEW_CUT, '|').replace(AUD_ALSO, '、');
/** どちらも要る部分の区切り：種類・対象・地域・添えことばをはずしたところ（|）と、空白 */
const PART_SEP = /[|\s]+/;
/**
 * ことばの一部になる「&」「,」「/」は、決まった3つの形だけ。ほかのところの「&」「,」「/」は、どれも並べるつなぎ
 * （空白の有る無しで、読み方は変わらない。変わるのは、空白を入れないときだけと決めた位取りの「,」と数字のあいだの「/」だけ）：
 *   ・英字1文字どうしのあいだの「&」（「R&D」「M&A」「Q&A」「O&M」。その英字の外側に、英字・数字が続かないもの）。前後に空白があっても同じ
 *     （「R & D」は「R&D」）。「AI&DX」「AI & DX」「3&4」は並べたもの。「A&B&C」は、どの「&」も英字1文字のあいだなので、1つのことば
 *   ・位取りの「,」：1〜3けたの数字に、「,」と3けたの数字が1つ以上続き、そのあとに数字が無いもの（「1,000万円」「12,345,678円」）。
 *     空白を入れないときだけ（「2025,2026」「2025, 2026」「令和8, 9年度」「Web3, 5G」「1, 000万円」は並べたもの）
 *   ・数字のあいだの「/」（「補助率1/2」「2/3」）。空白を入れないときだけ（「1 / 2」「AI/DX」「IT/DX導入」は並べたもの）
 * （全角の「，」「／」「＆」も、読む前に半角にそろえる（NFKC）ので同じ）
 */
const AMP_IN_WORD = '(?<=(?<![A-Za-z0-9])[A-Za-z]\\s*)&(?=\\s*[A-Za-z](?![A-Za-z0-9]))';
const COMMA_IN_WORD = '(?<=(?<![0-9])[0-9]{1,3}(?:,[0-9]{3})*),(?=[0-9]{3}(?:,[0-9]{3})*(?![0-9]))';
const SLASH_IN_WORD = '(?<=[0-9])/(?=[0-9])';
/**
 * 並べるときの区切り（「と」「や」「か」は、かな書きのことばの中では区切らないので、別に見る：joinsAt）。
 * 「&」「,」「/」は、ことばの一部になる形（上の3つ）のほかは、どれも並べるつなぎ（「AI/DX」「AI,DX,GX」「AI&DX」）
 */
const LIST_SEP = new RegExp(
  `、|(?!${AMP_IN_WORD}|${COMMA_IN_WORD}|${SLASH_IN_WORD})[&,/]|および|及び|または|又は|ならびに|並びに|もしくは|若しくは|あるいは|ないし`
);
/**
 * 並べるつなぎのことばを「、」にそろえる（種類・対象・地域の区切りを、どのつなぎのことばでも同じに見るため）。
 * つなぎのことばの前後の空白は、つなぎの一部（「AI, DX」「AI / DX」「AI & DX」「建築 または DX」は、空白が無いときと同じ：どれか1つ）。
 * 空白にはさまれた「と」「や」「か」も、並べるつなぎ（「再エネ と 脱炭素」）。空白だけなら、これまでどおり、どちらも要る（「建築 DX」）
 */
const LIST_SEP_SPACED = new RegExp(`\\s*(?:${LIST_SEP.source})\\s*`, 'g');
/**
 * ことばの一部になる「&」（英字1文字どうしのあいだ）の前後の空白。これもつなぎの一部なので、空白を除いて、空白が無いときと同じに読む
 * （「R & D」は「R&D」。「R」か「D」とは読まない）。位取りの「,」と数字のあいだの「/」は、空白を入れれば並べるつなぎ（LIST_SEP_SPACED）
 */
const IN_WORD_SPACED = new RegExp(`\\s*${AMP_IN_WORD}\\s*`, 'g');
/**
 * 片側だけに空白がある「と」「や」「か」（「AI とDX」「AIと DX」）。そこにあるまま（空白で区切った部分のはじめ・終わり）で
 * つなぎのことば（joinsAt）なら、空白もつなぎの一部なので除く（空白が無い書き方「AIとDX」と同じに読む）。
 * かな書きのことばの一部（「AI とうもろこし」の「と」、「ふるさと 納税」の「と」、「やさい かご」の「か」）なら、これまでどおり
 */
const LONE_ONE_SIDE = /(?<=(\S+))(?:\s+([とやか])(?=(\S+))|([とやか])\s+(?=\S))/g;
const oneSide = (m: string, before: string, head: string | undefined, after: string | undefined, tail: string | undefined): string =>
  head !== undefined ? (joinsAt(head + after, 0, 0) ? head : m) : joinsAt(before + tail, 0, before.length) ? tail! : m;
const listed = (s: string): string =>
  s
    .replace(IN_WORD_SPACED, '&')
    .replace(LIST_SEP_SPACED, '、')
    .replace(/(?<=\S)\s+[とやか]\s+(?=\S)/g, '、')
    .replace(LONE_ONE_SIDE, oneSide);
const HIRA = /[ぁ-ゟ]/;
const KANJI = /\p{Script=Han}/u;
const PARTICLE = 'のにをがはでへとや';
/**
 * 後ろに付く添えことば（「AIの情報」「AI関連」「AIなど」「AI等」→「AI」）。
 * 「等」は、それで1つのことばになるもの（「男女平等」「機会均等」「高等」「初等」）では、はずさない
 */
const TAIL_FILLER = /(?:の(?:新しい|新たな|最新|情報|お知らせ|ニュース|動き|こと|もの|全般)|関連|全般|など|(?<![平均高初中同対上劣特優一])等)$/;
/**
 * それだけなら何も言っていない部分（「新しい」「情報」「こと」）。待ち受けは、これから出るものを待つので、
 * 受付中か・新しく出たか（「受付中の」「公募」「新しく出た」）と、国のものであること（「国の」「政府の」。どれも国のデータ）も、
 * だれが使うか（「私が」「うちの会社が」）も、何も言っていない（題には出てこない）
 */
const EMPTY_PIECE =
  /^(?:(?:新しい|新しく|新たな?|最新|新着|新規)?(?:もの|こと|情報|お知らせ|ニュース|動き|一覧|まとめ)?|関連|関係|全般|すべて|全部|など|等|いろいろ|色々|対象|(?:新しく)?(?:出た|でた|出る|出ている)|最近|受付中|募集中|公募中|(?:公募|募集)(?:情報|中)?|国|政府|省庁|各省庁|(?:私|わたし|僕|ぼく|俺|自分|うち|[我わ]が家)(?:たち|達)?(?:の(?:店|お店|会社|家|業種|県|町|市|地域))?(?:に(?:合う|あう))?|(?:(?:条件|設定)に)?(?:合う|あう)|県|(?:何か|なにか|なんか)?(?:いい|良い|よい|お?得な|使えそうな|もらえそうな)|何か?|なにか|なんか|なる)$/;
/**
 * かなで終わる、話題のほかに知っていることば（このあとの「の」「と」「や」「か」は、つなぎのことば：「ものづくりのDX」「こどもと若者」）。
 * 集めた題にあるもの（「こども家庭審議会」「子ども・子育て支援」「製造たばこ」「さいたま市」）
 */
const KANA_WORDS: readonly string[] = ['ものづくり', 'まちづくり', 'こども', '子ども', 'たばこ', 'さいたま'];
// 添えことばの「など」のあとも、つなぎのことば（「AIなどのDX」「補助金などの全国」）
const KNOWN = [...TOPICS, ...KANA_WORDS, 'など'].map(fold);

/** ことばの終わり・はじまりが、話題か知っていることばか（「子育て」の「て」は、かなでも助詞ではない） */
const endsWithKnown = (s: string): boolean => KNOWN.some(w => fold(s).endsWith(w));
const startsWithKnown = (s: string): boolean => KNOWN.some(w => fold(s).startsWith(w));

/**
 * s の i にある「の」「と」「や」「か」が、つなぎのことばか（from は、いまの部分のはじまり）。
 * かな書きのことばの中（「ふるさと」「ひとり親」「おかね」）ではない。前が話題か知っていることば（「子育て」「こども」）なら、つなぎのことば。
 * 部分のはじまりで、後ろがかな（「のり」「とうもろこし」「やさい」）なら、ことばのはじまり（後ろが知っていることばなら、つなぎのことば）。
 * 「豊かな」「静かに」「健やか」の中の「か」「や」も、つなぎのことばではない
 */
function joinsAt(s: string, from: number, i: number): boolean {
  const prev = i > from ? s[i - 1]! : '';
  const next = s.slice(i + 1);
  if (prev && HIRA.test(prev) && !endsWithKnown(s.slice(from, i))) return false;
  if (!prev && HIRA.test(next.charAt(0)) && !startsWithKnown(next)) return false;
  if (s[i] === 'か' && KANJI.test(prev) && /^[なにさでくいだっ]/.test(next)) return false;
  return !(s[i] === 'や' && next.startsWith('か'));
}

/** chars のうちの、つなぎのことば（joinsAt）のところで分ける。部分の端にあるものでも分ける（「AIと」→「AI」と空） */
function splitAt(s: string, chars: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (!chars.includes(s[i]!) || !joinsAt(s, from, i)) continue;
    out.push(s.slice(from, i));
    from = i + 1;
  }
  out.push(s.slice(from));
  return out;
}

/** 種類（term）の前に、じかに付いている名前（区切りのすぐあとなら ''）。区切りは、どちらも要るもの・並べるもの・「・」 */
function stemOf(all: string, at: number, term: string): string {
  const seg = all.slice(0, at).split(PART_SEP).pop()!.split(LIST_SEP).pop()!.split('・').pop()!;
  const last = splitAt(seg + term, 'のとやか').pop()!;
  return last.slice(0, last.length - term.length);
}

/**
 * 種類のすぐ後ろ（rest）が、名前の続きか（「税額控除」の「額控除」、「給付付き税額控除」の「付き税額控除」）。
 * 区切り（NAME_END）までが、何も言っていない添えことば（「補助金情報」「補助金公募」「補助金一覧」「補助金など」「補助金等」「税全般」）なら、名前ではない。
 * かなの添えことば（「補助金まとめ」の「まとめ」）は、中の「と」で切る前に、部分の区切りまで全部を見る
 */
function nameGoesOn(rest: string): boolean {
  const whole = trimPiece(rest.split(/[|\s、・\p{Co}]/u)[0]!);
  if (!whole || EMPTY_PIECE.test(whole)) return false;
  const said = trimPiece(rest.split(NAME_END)[0]!);
  return !!said && !EMPTY_PIECE.test(said);
}

/**
 * 端に残った助詞と添えことばをはずす。かなで終わることば（「ふるさと」）の終わりは、知っていることばで終わるとき（「子育ての」）と、
 * 何も言っていないことばのとき（「まとめの」）だけはずす
 */
function trimPiece(s: string): string {
  let p = s.trim();
  for (let before = ''; before !== p; ) {
    before = p;
    p = p.replace(/^[・\s]+|[・\s]+$/g, '').replace(TAIL_FILLER, '');
    if (p.length > 1 && PARTICLE.includes(p[0]!) && !HIRA.test(p[1]!)) p = p.slice(1);
    const last = p.length > 1 ? p[p.length - 1]! : '';
    if (last && PARTICLE.includes(last) && (!HIRA.test(p[p.length - 2]!) || endsWithKnown(p.slice(0, -1)) || EMPTY_PIECE.test(p.slice(0, -1)))) p = p.slice(0, -1);
    p = p.trim();
  }
  return p;
}

/** ことばの中の都道府県（北から順に。「京都」は「東京都」にも含まれるので、見つけた名前を消してから次を見る） */
function prefsIn(s: string): string[] {
  const out: string[] = [];
  let rest = s;
  for (const p of PREFS) {
    const short = p.length > 2 ? p.slice(0, -1) : p;
    if (!rest.includes(short)) continue;
    out.push(p);
    rest = rest.split(short).join('|');
  }
  return out;
}

/**
 * ことばの残りを、題でさがすことばの組にする（組どうしは「どれも」、組の中は「どれか1つ」）。
 * prefs は地域として読んだ都道府県（その名前をはずす）。quoted は、かぎかっこでくくったところ（t の中では目印になっている）。
 * 話題そのものなら話題の書き方に、そうでなければ入れたとおりに（全角・半角だけそろえる）。同じことばは、はじめの1つだけにする
 */
function restWords(t: string, prefs: readonly string[], quoted: readonly string[], beside: string[] = []): string[][] {
  let s = t.replace(/[「」『』"“”]/g, '').replace(AREA_ANY, '|').replace(FAMILY_FOR, '|').replace(/子育て(?:世帯|家庭)/g, '子育て');
  for (const pref of prefs) {
    const short = pref.length > 2 ? pref.slice(0, -1) : pref;
    // 「東京都でも大阪府でも使える」の、はじめの「でも」も地域ごとはずす（「東京都ものづくり」「東京都でもらえる」の「も」は、後ろのことばのはじまり）
    s = s.replace(new RegExp(`の?${short}(?:都|道|府|県)?(?:(?:でも|にも|も)(?!\\p{sc=Hiragana})|の|で|内の?)?`, 'gu'), '|');
  }
  // 添えことばを先にはずす（「中小企業が使える全国の」の「全国」も、区切りのあいだ）
  s = cutFillers(s).replace(new RegExp(NATION, 'g'), '|');
  // 対象と並べたことば（「中小企業や農家向けの」の「農家」、「法人または個人の」の「法人」）。対象ではないので、ことばのまま読むが、
  // 読んだ条件は、対象とことばの両方が要るので、並べたときより狭い（condGap は、この読み方に入れ直すようには言わない）
  for (const part of s.split(PART_SEP)) {
    for (const seg of splitAt(part, 'の')) {
      const pieces = seg.split(LIST_SEP).flatMap(x => splitAt(x, 'とやか')).map(trimPiece).filter(Boolean);
      if (pieces.length > 1 && pieces.some(p => AUD_ONLY.test(p))) beside.push(...pieces.filter(p => !AUD_ONLY.test(p)));
    }
  }
  s = s.replace(AUD_CUT, '|').replace(KIND_SYSTEM, '$1');
  s = s.replace(KIND_CUT, (m: string, no: string | undefined, term: string, at: number, all: string) => {
    const at2 = at + (no ? 1 : 0);
    // 前に付いた名前。何も言っていないもの（「新規」「受付中」）は、名前ではない
    const stem = stemOf(all, at2, term);
    const named = !!stem && !EMPTY_PIECE.test(trimPiece(stem));
    // 長い名前のはじまり（「給付付き税額控除」「税額控除」「AIの税額控除」）は、名前ごと残す。
    // 後ろが何も言っていない添えことばだけ（「補助金情報」「補助金など」）なら、種類だけ（nameGoesOn）
    if (!named && nameGoesOn(all.slice(at + m.length))) return m;
    if (no || KIND_LOOSE.test(term)) return '|';
    // 名前にじかに付いているとき：名前が話題そのもの（「賃上げ税制」）か、名前が無い（「税」だけ、「給付・税」「法律と税」）ときだけはずす
    return !named || TOPICS.some(w => fold(w) === fold(stem)) ? '|' : m;
  });
  // はずしたところのすぐあとの「の」「と」「や」「か」は、つなぎのことば（「補助金のふるさと納税」の「の」）。
  // 名前にじかに付いた種類をはずしたあと（「IT導入補助金と事業再構築補助金」「IT導入補助金、建築」）の「と」「や」「か」「、」は、並べるつなぎのことばのまま
  s = s
    .replace(new RegExp(`(?<=[\\p{L}\\p{N}\\p{Co}])\\|(?=${LIST_SEP.source})`, 'gu'), '')
    .replace(/(?<=[\p{L}\p{N}\p{Co}])\|[とやか]/gu, '、')
    .replace(/\|[のとやか]/g, '|');
  const sets: string[][] = [];
  const used: string[] = [];
  for (const part of s.split(PART_SEP)) {
    for (const seg of splitAt(part, 'の')) {
      // 「省力化補助金の次の公募」「ものづくり補助金の次の締切」「省エネの補助金の受付」の「次」「締切」「受付」は、題には出てこない
      if (/(?:補助金|助成金|給付金|支援金|手当)/.test(t) && /^(?:次回?|今度|締め?切り?日?|〆切り?|しめきり|期限|日程|発表|(?:公募|募集|受け?付け?|申請)開始|(?:申請)?受け?付け?|申請|申し?込み?)$/.test(trimPiece(seg))) continue;
      const alts: string[] = [];
      for (const piece of seg.split(LIST_SEP).flatMap(x => splitAt(x, 'とやか'))) {
        const p = trimPiece(piece);
        if (!p || EMPTY_PIECE.test(p) || [...p].every(ch => PARTICLE.includes(ch)) || !/[\p{L}\p{N}]/u.test(p)) continue;
        const lit = p.replace(MARK, (_: string, i: string) => quoted[Number(i)] ?? '').trim();
        if (!lit) continue;
        const w = TOPICS.find(x => fold(x) === fold(lit)) ?? lit;
        if (used.some(x => fold(x) === fold(w))) continue;
        used.push(w);
        alts.push(w);
      }
      if (alts.length) sets.push(alts);
    }
  }
  return sets;
}

/**
 * ことばを条件にする。種類・対象・地域を読み取り、残りを題でさがすことばにする（上の決まり）。
 * 何も読み取れず（地域も言わず）、何も残らなければ、ことば全体で題をさがす。地域だけを言ったとき（「東京都」）は、地域だけの条件（保存できない）。
 * 対象と地域を言っていないときは、マイページの設定があれば使う（「（マイページから）」と分かるようにする）。
 * 「地域を問わない」と言えば、地域では外さない（地域の欄は空。マイページの地域も使わない）。「全国」と言えば、マイページの地域は使わない
 */
export function readCond(q: string, pf?: { kind: keyof typeof KIND | ''; pref: string }): Condition {
  return reading(q, pf).c;
}

/** readCond と同じ読み方。対象と並べたことば（beside：「中小企業や農家向けの」の「農家」）と、何も読み取れなかったか（none）も返す */
function reading(q: string, pf?: Parameters<typeof readCond>[1]): { c: Condition; beside: string[]; none: boolean } {
  const t = q.normalize('NFKC').trim().slice(0, 60);
  const quoted: string[] = [];
  const quotedOut = t.replace(QUOTED, (_: string, w: string) => `${quoted.push(w) - 1}`);
  // 並べるつなぎのことば（「または」「および」）は「、」にそろえる（かぎかっこの中は、そのまま）
  const marked = listed(quotedOut);
  // 種類・対象・地域は、かぎかっこの外だけで読む
  const bare = marked.replace(MARK, '|');
  const pick = (list: readonly (readonly [RegExp, string])[]): string[] => [...new Set(list.filter(([re]) => re.test(bare)).map(([, v]) => v))];
  const kind = pick(KIND_RE);
  // 対象と「全国」は、「地域を問わない」と添えことば・「が使える」などをはずして読む（restWords と同じ区切り：
  // 「地域を問わない個人向けの」「個人がもらえる」「AIに関する個人補助金」の「個人」、「中小企業が使える全国の」の「全国」）
  const forAud = cutFillers(bare.replace(AREA_ANY, '|'));
  const aud = [...new Set(AUD_RE.filter(([re]) => re.test(forAud)).map(([, v]) => v))];
  const prefs = prefsIn(bare);
  const any = AREA_ANY.test(bare);
  const nation = NATION.test(forAud);
  const beside: string[] = [];
  const sets = restWords(marked, prefs, quoted, beside);
  // 法律・計画・予算を待つ条件には、だれ向けか・どこの地域かが無いので、マイページの設定は使わない
  const official = officialOnly(kind, sets.flat());
  const area = prefs.length ? prefs : any ? [] : nation || official ? ['全国'] : pf?.pref ? [pf.pref + FROM_PROFILE] : ['全国'];
  const none = !kind.length && !sets.length && !aud.length && !prefs.length && !any && !nation;
  if (none) sets.push([t]);
  if (!aud.length && pf?.kind && !official) aud.push(KIND[pf.kind] + FROM_PROFILE);
  return { c: { id: condIdOf(t), q: t, kind, words: sets.flat(), group: sets.flatMap((g, i) => g.map(() => i)), aud, theme: [], area }, beside, none };
}

/**
 * チャットで「〜が決まったら教えて」と言われたとき、ことばから何も読めなかったか（種類も対象も地域も無く、
 * ことばが、入れた言い方をつなぎのことばで分けただけのもの）。そのときは、案件の名前として聞かれたとみなす。
 * つなぎのことばは、条件を読むとき（readCond）と同じ見方で見る：並べるつなぎ（「、」「,」「&」「/」「または」「もしくは」など。
 * 前後や片側の空白も）は listed で「、」にそろえてから、ことばを除く。残ってよいのは、そろえた「、」、そこにあるまま読む「と」「や」「か」、
 * どちらも要るつなぎの「の」と空白、ことばの中ではない「・」だけ。ことばの一部の「&」「,」「/」（「R&D」「1,000万円」）は、ことばごと除く。
 * 対象・地域・添えことば（「中小企業」「東京都」「関連」）は、ことばにならずに残るので、何かを読んだことになる。
 * 対象の欄に入っていても、入れた言い方に対象のことばが無いもの（話題の「子育て」がことばと一緒に言う対象「子育て世帯」と、
 * マイページの設定から入れた対象）は、何かを読んだことにはしない。「子育て」「子育てとDX」は、「省エネ」と同じく、ことばだけのもの
 */
export function readsNothing(c: Condition, p: string): boolean {
  if (c.kind.length || !c.words.length) return false;
  let rest = fold(listed(p.normalize('NFKC')));
  for (const w of c.words) rest = rest.replace(fold(w), '');
  return /^[のとやか、・\s]*$/.test(rest);
}

/** 何を待つかを、何も言っていないか（「何か」「新しい情報」「いいもの」）。題には出てこないことばなので、待ち受けにしても、何にも当たらない。「公募」「募集」は、題にある */
export const saysNothing = (q: string): boolean => reading(q).none && !/公募|募集/.test(q);

/** 保存してよい条件か（地域のほかに、何か1つは条件がある） */
export const isSavable = (c: Condition): boolean => COND_FIELDS.some(k => k !== 'area' && c[k].length > 0);

/** 欄の値を、順番と「（マイページから）」の有無を気にせずにくらべる形にする */
const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const x = [...new Set(a.map(baseLabel))].sort().join('\n');
  const y = [...new Set(b.map(baseLabel))].sort().join('\n');
  return x === y;
};

/** ことばを、組ごとに（組の順番と、組の中の順番を気にせずに）くらべる */
const sameWords = (a: Pick<Condition, 'words' | 'group'>, b: Pick<Condition, 'words' | 'group'>): boolean => {
  const key = (c: Pick<Condition, 'words' | 'group'>): string =>
    wordSets(c)
      .map(g => [...new Set(g)].sort().join('\n'))
      .sort()
      .join('\n\n');
  return key(a) === key(b);
};

const sameName = (a: Condition, b: Condition): boolean => a.id === b.id || a.q === b.q;
const sameFields = (a: Condition, b: Condition, but?: CondField): boolean => COND_FIELDS.every(k => k === but || (k === 'words' ? sameWords(a, b) : sameSet(a[k], b[k])));
/** 条件のうち、名前（入れたことば）が言うもの。マイページから入った対象と地域は、言っていないのと同じ形にそろえる */
const saidOf = (c: Condition): Condition => ({ ...c, aud: c.aud.filter(x => !x.endsWith(FROM_PROFILE)), area: c.area.map(x => (x.endsWith(FROM_PROFILE) ? '全国' : x)) });

/**
 * 同じ待ち受け（すでにあれば、足さずにそれを使う）。種類・ことば（組も）・対象・分野・地域のどれもが同じものを同じとみなす
 * （「東京都の省エネの補助金」と「大阪府の省エネの補助金」、「子育ての補助金」と「事業者向けの子育ての補助金」は別のもの）。
 * 名前（入れたことば）が同じなら、前の読み方で保存した、条件のちがうものも使う（ちがいは gapNote が言う）。ただし、ちがいが
 * マイページから入った対象・地域だけなら、同じではない：設定を変えた人が同じことばを入れたのは、いまの設定で待つため（swapOf）
 */
export const nearCondition = (conds: readonly Condition[], c: Condition): Condition | null => conds.find(s => sameFields(s, c) || (sameName(s, c) && !sameFields(saidOf(s), saidOf(c)))) ?? null;

/** その名前のものを、もう待ち受けているか（制度の「次の回を待つ」）。マイページから入った対象と、地域は、ちがっていてもよい */
export const namedCondition = (conds: readonly Condition[], c: Condition): Condition | null => conds.find(s => sameName(s, c) || sameFields(saidOf(s), saidOf(c), 'area')) ?? null;

/** 名前が同じで、マイページから入った対象・地域だけがちがう待ち受け。足すと、これと入れかわる（state/store.ts の addCondition） */
export const swapOf = (conds: readonly Condition[], c: Condition): Condition | null => (nearCondition(conds, c) ? null : (conds.find(s => sameName(s, c)) ?? null));

/**
 * 入れたことば（q）と、条件の欄が合っているか。q をいまの読み方で読み直してくらべる。
 *   missing：q が言っているのに、ことばの欄のどれとも重ならないもの（前の読み方で「建築の補助金」を種類だけにしたときの「建築」）と、
 *     地域の欄に無い都道府県（前の読み方は、はじめの1つだけを地域にした：「東京都や神奈川県の補助金」の「神奈川県」）と、
 *     対象の欄に無い対象（前の読み方は「個人」を対象として読まなかった：「個人向けの補助金」の「個人」）
 *   extra：ことばの欄にあって、q のことばをどれも含まないもの。題にこれがあるだけで合うので、条件を q より広げている
 *     （前の読み方の「生成AIの補助金」の「AI」、「医療DXの補助金」の「医療」「DX」）。q のことばを含むもの（「持続化補助金」）は広げない
 *   loose：q では、どのことばも題にあることが要るのに、条件では、どれか1つでよいもの（前の読み方の「AIの半導体」→「AI」か「半導体」）
 *   対象と並べたことば（「中小企業や農家向けの」の「農家」）は、いまの読み方でも、並べた意味（どれか1つ）より狭く読む（対象とことばの両方が要る）ので、
 *     missing にしない。そういうことばがあれば narrow（入れ直しても、入れたことばの意味にはならない）
 * 分野の待ち受け（お金の流れから）は、q が分野の名前なので見ない。欄から作った名前（condLabel）は、欄のとおりなので見ない。
 * 保存されている条件は書きかえない（見せて、直すのは読む人）
 */
export function condGap(c: Condition): { missing: string[]; extra: string[]; loose?: true; narrow?: true } {
  if (c.theme.length || c.q === condLabel(c)) return { missing: [], extra: [] };
  const { c: again, beside } = reading(standPhrase(c.q) || c.q);
  const freshSets = wordSets(again);
  const listedWithAud = (w: string): boolean => beside.some(b => fold(b).includes(fold(w)));
  const fresh = freshSets.flat().map(w => [w, fold(w)] as const);
  const saved = c.words.map(w => [w, fold(w)] as const);
  const areas = c.area.map(baseLabel);
  const auds = c.aud.map(baseLabel);
  const missing = [
    ...again.area.filter(a => a !== '全国' && !areas.includes(a)),
    ...again.aud.filter(a => !auds.includes(a)),
    ...fresh.filter(([w, fw]) => !listedWithAud(w) && !saved.some(([, s]) => s.includes(fw) || fw.includes(s))).map(([w]) => w)
  ];
  // q にことばが無ければ（「補助金」だけ）、欄のことばは条件をせまくするだけなので、広げてはいない
  const extra = fresh.length ? saved.filter(([, s]) => !fresh.some(([, w]) => s.includes(w))).map(([s]) => s) : [];
  // q の組のどれかを、条件の組のどれも求めていなければ（その組のことばを含むことばだけの組が無ければ）、条件のほうが広い
  const savedSets = wordSets(c).map(g => g.map(fold));
  const loose =
    !missing.length && freshSets.length > 1 && freshSets.some(f => !savedSets.some(g => g.every(s => f.some(w => s.includes(fold(w))))));
  const out: { missing: string[]; extra: string[]; loose?: true; narrow?: true } = loose ? { missing, extra, loose } : { missing, extra };
  if ((missing.length || extra.length || loose) && fresh.some(([w]) => listedWithAud(w))) out.narrow = true;
  return out;
}

/**
 * 入れたことばと条件が合っていないときの一言（合っていれば null）。
 * count（条件に、いま合うものの数）を渡せば、入れ直すと合うものが無くなるとき（いまは合うものがあるのに）は、入れ直すようには言わず、
 * 入れたことばのとおりの条件には、いま合うものが無いことを言う（合うもののある待ち受けを、合うもののない待ち受けに変えさせない）。
 * 入れ直したときの条件は、欄に入れたときと同じく、マイページの設定（pf）も使う。
 * 入れ直しても、対象と並べたことばを狭く読むだけのとき（condGap の narrow）は、入れ直すようには言わない（ちがいだけを言う）。
 * そのとき、合うものが無くなるかは、並べたことばを入れない条件（対象だけ）で見る（狭く読んだ条件に合うものが無いことを、入れたことばのせいにしない）
 */
export function gapNote(c: Condition, count?: (x: Condition) => number, pf?: Parameters<typeof readCond>[1]): string | null {
  const { missing, extra, loose, narrow } = condGap(c);
  if (!missing.length && !extra.length && !loose) return null;
  const quote = (ws: readonly string[]): string => ws.map(w => `「${w}」`).join('');
  // 入れたことばのとおりの条件。対象と並べたことば（narrow）は、並べた意味（どれか1つ）より狭く読んでいるので、そのことばは数えない
  // （「法人や個人の補助金」は、対象「個人」だけの条件で数える。対象だけなら合うものがあるのに「いまはありません」とは言わない）
  const { c: again, beside } = reading(standPhrase(c.q) || c.q, pf);
  const typed = narrow ? dropWords(again, again.words.filter(w => beside.some(b => fold(b).includes(fold(w))))) : again;
  const dead = !!count && count(typed) === 0 && count(c) > 0;
  return [
    missing.length ? `${quote(missing)}は、この条件に入っていません。` : '',
    extra.length ? `題に${quote(extra)}があるだけでも合います。` : '',
    loose ? 'ことばのどれか1つが題にあるだけでも合います。' : '',
    dead ? '入れたことばのとおりの条件に合うものは、いまはありません。' : narrow ? '' : '入れたことばのとおりにするには、この待ち受けをやめて、入れ直してください。'
  ].join('');
}

type CondFields = Pick<Condition, CondField | 'group'>;

/**
 * 名前を読み直すと、条件の欄と同じになるか。withProfile でなければ、マイページからのもの（名前が言わないもの）はくらべない
 * （マイページからの地域は、名前の上では、地域を言っていないのと同じ「全国」とみなす）
 */
function readsAs(name: string, c: CondFields, withProfile = false): boolean {
  if (!name) return false;
  const r = readCond(name);
  const own = (xs: readonly string[]): string[] => (withProfile ? xs.map(baseLabel) : xs.filter(x => !x.endsWith(FROM_PROFILE)));
  const area = own(c.area);
  return (
    sameSet(r.kind, c.kind) &&
    sameWords(r, c) &&
    sameSet(r.aud, own(c.aud)) &&
    sameSet(r.area, c.area.length && !area.length ? ['全国'] : area) &&
    sameSet(r.theme, c.theme)
  );
}

/**
 * 条件の欄から作る名前（「東京都の事業者向けの建築のDXの補助金・助成金」）。readCond で読み直すと、同じ欄になる（readsAs）。
 * いくつかの言い方を短い順に試して、読み直して同じになる最初のものにする：
 * ことばから読める種類・対象は言わない（「児童手当」、「事業承継の補助金・助成金」の対象「事業者」）、
 * 並べたことばは「と」で、かな書きで分からなくなるときは「、」で、それでも分からなければ、ことばをかぎかっこ（『』）でくくる。
 * 地域の欄が空（全国にかぎらない）のときは「地域を問わない」と言う。
 * マイページからの対象・地域は、ほかに何も無いときだけ使う。ことばが長くて60文字に入らないなどで、どれも同じにならなければ、最後の言い方
 */
function condLabel(c: CondFields): string {
  const tries = (withProfile: boolean): string[] => {
    const own = (xs: readonly string[]): string[] => xs.filter(x => withProfile || !x.endsWith(FROM_PROFILE)).map(baseLabel);
    const areas = own(c.area).filter(x => x !== '全国');
    const area = areas.length ? `${areas.join('、')}の` : c.area.length ? '' : '地域を問わない';
    const auds = own(c.aud);
    const sets = wordSets(c);
    const out: string[] = [];
    for (const [alt, q] of [['と', ''], ['、', ''], ['と', '『']] as const) {
      const w = (x: string): string => (q ? `『${x}』` : x);
      const words = sets.map(g => g.map(w).join(alt)).join('の');
      for (const sayKind of [false, true]) {
        for (const sayAud of [false, true]) {
          if ((sayKind && !c.kind.length) || (sayAud && !auds.length)) continue;
          const kind = sayKind ? c.kind.join('・') : '';
          // 「子育て世帯」は、「向け」と言うと、ことば「子育て」としても読むので、「対象が子育て世帯の」と言う
          const others = auds.filter(a => a !== '子育て世帯');
          const forFamily = others.length < auds.length ? `対象が子育て世帯の${others.length ? '、' : ''}` : '';
          const aud = sayAud ? `${forFamily}${others.length ? `${others.map(a => `${a}向け`).join('、')}${words || kind ? 'の' : ''}` : ''}` : '';
          out.push([area, aud, words, words && kind ? 'の' : '', kind].join('').slice(0, 60));
        }
      }
    }
    return out;
  };
  // 名前が言うものだけで保存できる名前にする（地域だけの名前（「東京都の」「地域を問わない」）は、マイページからのものも言う）
  const own = tries(false);
  const found = own.find(n => readsAs(n, c) && isSavable(readCond(n)));
  if (found) return found;
  // 入れたことばから読んだものが、何も残っていない：マイページからの対象・地域で名前を作る
  const withProfile = tries(true);
  return withProfile.find(n => readsAs(n, c, true)) ?? withProfile[withProfile.length - 1] ?? '';
}

/**
 * 下書きの条件から、欄の値を1つはずす。名前（q）を読み直して、残った欄と同じなら、名前はそのまま
 * （マイページからの対象など、名前が言っていないものをはずしたとき）。ちがえば、残った欄から作り直す（名前が、条件より多くも少なくも言わないように）。
 * 地域のほかに何も残らなければ、名前を無くす（保存できない。何を待つかを入れ直してもらう）。ID は名前に合わせる
 */
export function dropFromCond(c: Condition, k: CondField, i: number): Condition {
  const v = c[k][i];
  if (v === undefined) return c;
  const next: Condition = { ...c, [k]: c[k].filter((_, j) => j !== i) };
  if (k === 'words' && c.group) next.group = renumber(c.group.filter((_, j) => j !== i));
  if (!isSavable(next)) return { ...next, q: '', id: condIdOf('') };
  if (k === 'theme' || readsAs(c.q, next)) return next;
  const q = condLabel(next);
  return { ...next, q, id: condIdOf(q) };
}

/** ことばの欄から、words のことばをはずす（札を1枚ずつはずすのと同じ：dropFromCond を、後ろのことばから順に） */
export function dropWords(c: Condition, words: readonly string[]): Condition {
  let next = c;
  for (let i = c.words.length - 1; i >= 0; i--) if (words.includes(c.words[i]!)) next = dropFromCond(next, 'words', i);
  return next;
}

/* ---------- 条件に合うものをさがす ---------- */

/** 待ち受けの相手になるもの：Jグランツの補助金、人が整えた制度、政策の動き（補助金・制度・法律・税） */
export interface Candidate {
  /** 同じものを1つに数えるためのキー（jg:… / up:… / prog:…）。Jグランツから集めた動きは、その補助金と同じキー */
  key: string;
  src: 'jgrant' | 'program' | 'update';
  /** もとのID */
  id: string;
  title: string;
  /**
   * 動きの正式な名前（法律案の名前など。題を、人かAIが、ふだんのことばで書いた動きだけ）。条件のことばは、題か、これにあれば合う
   * （「医療の法案をウォッチして」に、題を「高額療養費を決めるときの…」と書いた、「…医療を受けられる環境の整備…法律案」）
   */
  formal?: string;
  /** 補助金・助成金／給付／法律／税／制度、または制度の種類そのもの（交付金など） */
  kind: string;
  theme: ThemeId | null;
  /** 対象地域（Jグランツだけ） */
  area: string | null;
  /** 対象（人が整えた制度と、制度と同じものとしてまとめたJグランツの補助金だけ） */
  aud: Audience[] | null;
  who: string | null;
  /** 表示と並べ替えの日付（動きの日付、Jグランツの受付開始日） */
  date: string | null;
  /** 新しく出たかを見る：Jグランツは受付開始日（YYYY-MM-DD）、動きは最初に見つけた日時（ISO） */
  start: string | null;
  firstSeen: string | null;
  /** 締切（YYYY-MM-DD） */
  end: string | null;
  /** 公式のページ（https だけ） */
  url: string | null;
  urlName: string;
  amount: string | null;
  /**
   * 同じ補助金を指す動き（人が書いた「2次公募を受付中」など）のうち、いちばん新しく見つけたもの。
   * Jグランツの補助金と同じものとして1件に数えたうえで、その動きが新しく出たことも知らせるために持つ（key は、その動きのキー）
   */
  news: { key: string; title: string; firstSeen: string; ai: boolean } | null;
  /**
   * 人が整えた制度（制度そのものと、制度と同じものとしてまとめたJグランツの補助金・動き）。
   * 受付の状態と、締切より前に済ませる手順の期限（cutoffs）を、締切の札で読むために持つ
   */
  prog: Program | null;
  /**
   * 公募の動きの候補だけ：同じ公募のページの、同じ回の制度（lib/updates.ts の pageProgram）。ウォッチでは別のものとして数えるが、
   * 締切の時刻（動きには日付しか無い）は、これで読む
   */
  round?: Program | null;
  /** 意見募集の動きの候補だけ：同じ件の知らせ（府省のページと e-Gov。lib/updates.ts の twinOf）の候補のキー。1つの意見募集を2回知らせないため */
  twin?: string;
  /** 題が、AIが書いた動きの題か（動きの候補だけ。行と答えに「AI要約」の札を付ける。lib/updates.ts の aiTitle） */
  ai: boolean;
}

export interface WatchIndex {
  /** 待ち受けで照合するもの（締切を過ぎたもの・受付が終わった制度は、照合のときに外す） */
  candidates: readonly Candidate[];
  /**
   * 締切や、変化の行き先を引くための索引（すべての動き・Jグランツ・制度）。
   * 同じ補助金を指すもの（Jグランツの補助金と、そのページへのリンクを持つ制度や動き）は、どのキーからも同じものを引く
   */
  byKey: ReadonlyMap<string, Candidate>;
  /**
   * 新しく申し込めない窓口（JGrant.procedure）のキーと、そのJグランツのページ（無ければ null）。待ち受けでは照合せず、締切としても足さない。
   * 印の付く前にウォッチした人の行で、「あと何日」と数えずに、そう言うためのもの
   */
  shut: ReadonlyMap<string, string | null>;
  /** 動きのIDから、その動きを最初に見つけた日時（ISO）。案件の出来事が新しいかを見るのに使う */
  updateSeen: ReadonlyMap<string, string>;
  /**
   * 題をAIが書いた動きのID（定型の発表も含むすべての動き）。案件の題（同じIDの動きから写す）と、
   * 案件の出来事の文（もとになった動きの題）に札を付けるかを見る（lib/updates.ts の aiTitle・matterAiTitle と同じ決まり）
   */
  aiTitles: ReadonlySet<string>;
  /** 動きのIDから動き（案件のいまの段階のことばを、画面と同じ決まりで引く：lib/updates.ts の matterStage）。無ければ段階の名前で言う */
  upById?: ReadonlyMap<string, UpdateItem>;
  /** データの新しさ（前回より新しい情報があるか）：動き・補助金を集めた日時と、そのあとの分（laterAt）の、いちばん新しいもの */
  checkedAt: string;
  /** 動きと補助金を、まとめて集めた日時（そのあとの分は、数えない） */
  gatheredAt: string;
}

/**
 * その待ち受けに合うものを、最後に確かめた日時（「まだ出ていません」の行の「最後に確かめた」）。法律だけを待っているなら、集めた日よりあとの分（議案の記録）も。
 * ほかの待ち受けは、まとめて集めた日時：そのあとの分には、法律・法案と、予算・税のおもな動きしか入っていない（補助金は、集めた日のまま）
 */
export const lastChecked = (c: Pick<Condition, 'kind'>, ix: Pick<WatchIndex, 'checkedAt' | 'gatheredAt'>): string => (c.kind.length && c.kind.every(k => k === '法律') ? ix.checkedAt : ix.gatheredAt);

export const jgrantKey = (id: string): string => 'jg:' + id;
export const programKey = (id: string): string => 'prog:' + id;
/** 動きのキー。Jグランツから集めた動き（jgrants:ID）は、その補助金と同じキーにする */
export const updateKey = (id: string): string => (id.startsWith('jgrants:') ? jgrantKey(id.slice('jgrants:'.length)) : 'up:' + id);

/**
 * Jグランツの補助金のページ（https://www.jgrants-portal.go.jp/subsidy/ID）か、
 * Jグランツの公開APIの1件（https://api.jgrants-portal.go.jp/exp/v1/public/subsidies/id/ID）から、補助金のIDを取り出す
 */
const JG_URL = /^https:\/\/(?:www\.)?jgrants-portal\.go\.jp\/subsidy\/([A-Za-z0-9]+)(?:[/?#]|$)/;
const JG_API_URL = /^https:\/\/api\.jgrants-portal\.go\.jp\/exp\/v\d+\/public\/subsidies\/id\/([A-Za-z0-9]+)(?:[/?#]|$)/;
export const jgrantIdOfUrl = (url: string | undefined): string | null =>
  url ? (JG_URL.exec(url)?.[1] ?? JG_API_URL.exec(url)?.[1] ?? null) : null;

/**
 * 人が整えた制度が、どのJグランツの補助金と同じか。公式のページがJグランツならそれ、
 * 無ければ、もとにしたページ（sources）に出てくるJグランツの補助金が1つだけのとき、それ
 * （いくつも出てくるときは、Jグランツのデータにあるものが1つだけなら、それ）
 */
function programGrantId(p: Program, isGrant: (id: string) => boolean): string | null {
  const own = jgrantIdOfUrl(p.link.url);
  if (own) return own;
  const ids = [...new Set((p.sources ?? []).map(s => jgrantIdOfUrl(s.url)).filter((x): x is string => !!x))];
  if (ids.length <= 1) return ids[0] ?? null;
  const known = ids.filter(isGrant);
  return known.length === 1 ? (known[0] ?? null) : null;
}

/**
 * 同じ補助金として1つにまとめるとき、先に作ったもの（Jグランツの補助金など）に無い項目を、
 * あとのもの（人が整えた制度や、人が書いた動き）で埋める。分野と対象は、人が整えたデータにしかない
 */
function fillGaps(into: Candidate, from: Candidate): void {
  into.theme ??= from.theme;
  if (!into.aud && from.aud) {
    into.aud = from.aud;
    // 対象の言い方は、対象と同じところから（Jグランツの従業員数の条件は、対象の言い方にしない）
    into.who = from.who;
  }
  into.amount ??= from.amount;
  into.end ??= from.end;
  // 締切より前に済ませる手順の期限は、人が整えた制度にしかない（持続化補助金の様式4の発行依頼など）
  into.prog ??= from.prog;
}

/** 同じものを1つに数えるためのキー（索引に無いキーは、そのまま） */
export const canonicalKey = (index: Pick<WatchIndex, 'byKey'>, key: string): string => index.byKey.get(key)?.key ?? key;

const UPDATE_KIND: Record<UpdateItem['type'], string> = { grant: '補助金・助成金', system: '制度', law: '法律', tax: '税', budget: '予算', news: '発表' };

/**
 * 法律・計画・予算の名前で終わることば（「国籍法」「税制改正大綱」「令和9年度予算」「国債発行計画」）。補助金や制度の名前ではないので、
 * 種類を言っていなくても、政策の動きのどの種類からもさがす（もう記録にあるものを「ありません」と言わないように）。
 * 「方法」「療法」「事業計画」のような、名前ではないことばは入れない
 */
const OFFICIAL_NAME =
  /(?:(?<=\p{Script=Han}{1,20})(?<![方手作療文工製用寸技話語書画便魔司違合不適無立農漁解算])法|法案|法律案|条約|協定|大綱|(?:基本|整備|行動|発行|総合|実施|推進)計画|方針|予算案?|政府案|(?:三|3)文書)$/u;
/** 条件のことばが、どれも法律・計画・予算の名前か（種類は、言っていないか、法律か税） */
const officialOnly = (kind: readonly string[], words: readonly string[]): boolean =>
  kind.every(k => k === '法律' || k === '税') && (kind.length > 0 || words.length > 0) && words.every(w => kind.length > 0 || OFFICIAL_NAME.test(w));

const programKind = (p: Program): string =>
  /補助|助成/.test(p.kind) ? '補助金・助成金' : /給付|手当/.test(p.kind) ? '給付' : p.kind || '制度';

export function buildWatchIndex(src: {
  updates: readonly UpdateItem[];
  jgrants: readonly JGrant[];
  jgrantsAt: string;
  updatesAt: string;
  /** 動きを集めた日よりあとの分として入っているもの（議案の記録・人が確かめて書いた動き）が、いつまでの分か（shared/recorded.ts の laterRecords） */
  laterAt?: string | undefined;
  programs: readonly Program[];
}): WatchIndex {
  const candidates: Candidate[] = [];
  const byKey = new Map<string, Candidate>();
  const shut = new Map<string, string | null>();
  for (const g of src.jgrants) {
    // 新しく申し込めない窓口（採択のあとの手続き・公募の終わった補助金・練習用）は、索引に入れない
    // （待ち受けの条件が、新しい補助金として知らせない。lib/jgrants.ts の jgrantPhase、AIのサーバーの jgrantIsCall と同じ決まり）
    if (g.procedure) {
      shut.set(jgrantKey(g.id), isHttps(g.url) ? g.url : null);
      continue;
    }
    const amount = fmtYen(g.maxAmount);
    const c: Candidate = {
      key: jgrantKey(g.id),
      src: 'jgrant',
      id: g.id,
      title: g.title,
      kind: '補助金・助成金',
      theme: null,
      area: g.area || null,
      aud: null,
      who: g.employees,
      date: g.start,
      start: g.start,
      firstSeen: null,
      end: g.end,
      url: isHttps(g.url) ? g.url : null,
      urlName: 'Jグランツ',
      amount: amount ? `上限 ${amount}` : null,
      news: null,
      prog: null,
      ai: false
    };
    candidates.push(c);
    byKey.set(c.key, c);
  }
  for (const p of src.programs) {
    // Jグランツの補助金のページを公式のページや、もとにしたページにしている制度は、その補助金と同じもの
    const jg = programGrantId(p, id => byKey.get(jgrantKey(id))?.src === 'jgrant');
    const key = jg ? jgrantKey(jg) : programKey(p.id);
    const c: Candidate = {
      key,
      src: 'program',
      id: p.id,
      title: p.name,
      kind: programKind(p),
      theme: p.theme,
      area: null,
      aud: p.aud,
      who: p.who || null,
      date: null,
      start: null,
      firstSeen: null,
      end: p.deadline ?? null,
      url: isHttps(p.link.url) ? p.link.url : null,
      urlName: p.link.name || '公式ページ',
      amount: p.amt || null,
      news: null,
      prog: p,
      ai: false
    };
    const same = byKey.get(key);
    if (same) {
      fillGaps(same, c);
      byKey.set(programKey(p.id), same);
      continue;
    }
    candidates.push(c);
    byKey.set(c.key, c);
    byKey.set(programKey(p.id), c);
  }
  const updateSeen = new Map<string, string>();
  const aiTitles = new Set<string>();
  const upById = new Map(src.updates.map(u => [u.id, u]));
  for (const u of src.updates) {
    if (u.firstSeen) updateSeen.set(u.id, u.firstSeen);
    const ai = aiTitle(u);
    if (ai) aiTitles.add(u.id);
    if (u.noise) continue;
    const own = updateKey(u.id);
    // Jグランツの補助金のページへのリンクを持つ動き（「〜、受付中」）は、その補助金と同じもの
    const jg = own.startsWith('up:') ? (u.links.map(l => jgrantIdOfUrl(l.url)).find(Boolean) ?? null) : null;
    const key = jg ? jgrantKey(jg) : own;
    const first = u.links.find(l => isHttps(l.url));
    const twin = callKind(u) === 'comment' ? twinOf(u, upById) : null;
    const c: Candidate = {
      key,
      src: 'update',
      id: u.id,
      title: u.title,
      ...(u.originalTitle && u.originalTitle !== u.title ? { formal: u.originalTitle } : {}),
      kind: UPDATE_KIND[u.type],
      theme: u.theme,
      area: null,
      aud: null,
      who: null,
      date: u.date,
      start: null,
      firstSeen: u.firstSeen || null,
      end: u.deadline ?? null,
      url: first?.url ?? null,
      urlName: first?.name ?? '',
      amount: u.amount ?? null,
      news: null,
      prog: null,
      round: pageProgram(u, src.programs),
      ...(twin ? { twin: updateKey(twin.item.id) } : {}),
      ai
    };
    // Jグランツの補助金（や、同じ補助金の制度）と同じものは、そちらを使う。
    // 人が書いた動きは、新しく出たことを知らせるために、その補助金の側に控える
    const same = byKey.get(key);
    if (same) {
      fillGaps(same, c);
      byKey.set(own, same);
      if (own !== key && u.firstSeen && (!same.news || same.news.firstSeen < u.firstSeen)) same.news = { key: own, title: u.title, firstSeen: u.firstSeen, ai };
      continue;
    }
    byKey.set(key, c);
    byKey.set(own, c);
    candidates.push(c);
  }
  const gatheredAt = newestAt(src.updatesAt, src.jgrantsAt);
  return { candidates, byKey, shut, updateSeen, aiTitles, upById, checkedAt: newestAt(gatheredAt, src.laterAt), gatheredAt };
}

/** 条件のことばを当てる字：題と、正式な名前 */
const namesOf = (c: Pick<Candidate, 'title' | 'formal'>): string => fold(c.formal ? `${c.title}\n${c.formal}` : c.title);

/** 条件の「対象」を、制度の対象（Audience）に読みかえる */
function audOf(label: string): Audience[] {
  const b = baseLabel(label);
  if (b === '子育て世帯') return ['family'];
  if (b === '個人') return ['person', 'family'];
  if (b === '事業者') return ['biz'];
  if (b === 'NPO' || b === 'NPO・団体') return ['npo'];
  if (b === '自治体') return ['local'];
  return [];
}

export interface Hit {
  c: Candidate;
  /** 合った理由（「題に「省エネ」、地域が「全国」」） */
  why: string;
  /**
   * 対象を条件にしているのに、だれ向けかがデータに書かれていないもの（Jグランツの補助金や政策の動き）。
   * 対象では外さず、対象が合うものの後ろに並べ、そう言う（「NPO向けの助成金」が、だれ向けか分からない補助金にだまって合わないように）
   */
  noAud: boolean;
}

/** 締切 end の時刻（「17時」）。同じ回の、人が確かめた制度に書かれているときだけ。無ければ '' */
export const endTime = (c: Pick<Candidate, 'prog' | 'round'> | null, end: string): string => {
  const p = c?.prog ?? c?.round;
  return p?.deadline === end ? deadlineTime(p) : '';
};

/** 締切 end の時刻を、もう過ぎたか（時刻が分かるのは、人が確かめた制度と、同じ公募のものだけ） */
const endTimeUp = (c: Pick<Candidate, 'prog' | 'round'> | null, end: string, today: string): boolean => {
  const p = c?.prog ?? c?.round;
  return !!p && isTimeUp(withDeadline(p, end), today);
};

/**
 * いま動けるものか：締切を過ぎたもの・受付が終わった制度は、待ち受けに合ったものとして数えない
 * （「次の回を待つ」で入れた待ち受けが、終わった回にすぐ合ってしまわないように）
 */
const isOpenNow = (c: Pick<Candidate, 'src' | 'end' | 'prog' | 'round'>, today: string): boolean =>
  !(c.end && (c.end < today || endTimeUp(c, c.end, today))) && !(c.src === 'program' && c.prog?.status === 'closed');

/** 補助金でも制度でもない、政策の動き（法律・税・予算・発表） */
const isRecord = (c: Pick<Candidate, 'src' | 'kind'>): boolean => c.src === 'update' && c.kind !== '補助金・助成金' && c.kind !== '制度';

/**
 * 条件に合うもの。種類を言っていなければ、補助金・制度・Jグランツ・人が整えた制度から（法律・税・予算・発表は、種類を言ったときと、
 * ことばが法律・計画・予算の名前のときだけ：OFFICIAL_NAME）。
 * ことばは題と正式な名前で（ことばの組のどれも。組の中はどれか1つ）、地域はJグランツの対象地域で（「全国」か、名前を出した都道府県）、
 * 対象は制度の対象で見る（対象を書いていないもの、たとえばJグランツや動きは、対象では外さず、noAud にする）。
 * 並びは、対象が合うもの（対象を条件にしていなければ、すべて）が先、だれ向けかが書かれていないものが後。それぞれ新しい順（制度は最後）。
 * 締切を過ぎたもの・受付が終わった制度は除く（isOpenNow）。
 */
export function hitsOf(cond: Condition, index: WatchIndex, today: string, themeName: (t: ThemeId) => string): Hit[] {
  const kinds = new Set(cond.kind);
  const sets = wordSets(cond).map(g => g.map(w => [w, fold(w)] as const));
  const words = sets.flat();
  const auds = [...new Set(cond.aud.flatMap(audOf))];
  const prefs = cond.area.map(baseLabel).filter(Boolean);
  const wantPref = prefs.filter(p => p !== '全国');
  const out: Hit[] = [];
  for (const c of index.candidates) {
    if (!isOpenNow(c, today)) continue;
    if (kinds.size && !kinds.has(c.kind)) continue;
    const names = namesOf(c);
    const hitWords = words.filter(([, w]) => titled(names, w)).map(([w]) => w);
    if (!kinds.size && isRecord(c) && !hitWords.some(w => OFFICIAL_NAME.test(w))) continue;
    const audOk = !!c.aud && c.aud.some(a => auds.includes(a));
    if (auds.length && c.aud && !audOk) continue;
    // 「子育て」のように対象としても読んだことばは、制度の対象がその人たちだけなら、題に無くてもよい（児童手当など）。
    // だれでも使える制度（高額療養費など）は、題にことばが無ければ合わせない
    const onlyAud = !!c.aud?.length && c.aud.every(a => auds.includes(a));
    const setOk = (g: readonly (readonly [string, string])[]): boolean => g.some(([w, f]) => titled(names, f) || (onlyAud && cond.aud.some(a => a.includes(w))));
    if (!sets.every(setOk)) continue;
    if (cond.theme.length && (!c.theme || !cond.theme.includes(c.theme))) continue;
    let areaWhy = '';
    if (prefs.length && c.area != null) {
      const parts = areaParts(c.area);
      const nation = parts.includes('全国');
      const local = wantPref.find(p => c.area?.includes(p));
      if (!nation && !local) continue;
      // 地域を名前で言ったときだけ、地域を理由に書く（「全国」は、ほとんどの補助金に当てはまるので書かない）
      if (wantPref.length) areaWhy = nation ? '地域が「全国」' : `地域に「${local}」`;
    }
    const noAud = auds.length > 0 && !c.aud;
    const title = fold(c.title);
    const inTitle = hitWords.filter(w => titled(title, fold(w)));
    const said = (place: string, ws: readonly string[]): string => (ws.length ? place + ws.map(w => `「${w}」`).join('') : '');
    const why = [
      said('題に', inTitle),
      said('正式な名前に', hitWords.filter(w => !inTitle.includes(w))),
      auds.length && c.aud ? `対象が「${c.who || c.aud.map(a => AUD[a]).join('・')}」` : '',
      cond.theme.length && c.theme ? `分野が「${themeName(c.theme)}」` : '',
      areaWhy
    ]
      .filter(Boolean)
      .join('、');
    out.push({ c, why: (why || `種類が「${c.kind}」`) + (noAud ? '、だれ向けかは書かれていない' : ''), noAud });
  }
  const rank = (c: Candidate): string => (c.src === 'program' ? '' : (c.date ?? ''));
  return out
    .map((h, i) => ({ h, i }))
    .sort((a, b) => {
      if (a.h.noAud !== b.h.noAud) return a.h.noAud ? 1 : -1;
      const x = rank(a.h.c);
      const y = rank(b.h.c);
      return x < y ? 1 : x > y ? -1 : a.i - b.i;
    })
    .map(x => x.h);
}

/**
 * 条件のことばが、題にどれもある案件（法案・予算）。待ち受けは、まだ記録の無いものを待つしくみで、もう記録のあるものが次の段階へ
 * 進んだことは知らせない（合うものの数が増えない）。「国籍法が可決されたら教えて」と入れた人には、その案件のウォッチをすすめる。
 * 補助金や制度を待つ条件（種類を言ったもの）と、もう動かない案件（最後の段階まで進んだもの・審議が止まったもの）は入れない
 */
export function mattersFor(c: Pick<Condition, 'kind' | 'words' | 'group'>, matters: readonly Matter[]): Matter[] {
  if (!c.words.length || c.kind.some(k => k !== '法律' && k !== '税')) return [];
  const sets = wordSets(c).map(g => g.map(fold));
  return matters.filter(m => isMoving(m) && sets.every(g => g.some(w => titled(fold(m.title), w))));
}

/**
 * 合うもののうち、だれ向けかがデータに書かれていないもの（Hit.noAud）の一言。無ければ null。
 * listed なら、並びのどこにあるかも言う（待ち受けの札では、対象が合うものの後ろ）
 */
export function noAudNote(noAud: number, hits: number, listed: boolean): string | null {
  if (!noAud) return null;
  const where = listed && noAud < hits ? '（対象が合うものの後ろに並べています）' : '';
  return noAud >= hits ? `どれも、だれ向けかがデータに書かれていません${where}。` : `うち${noAud}件は、だれ向けかがデータに書かれていません${where}。`;
}

/** ことばをどれもはずした条件のようす（wordMisses の whole）：はずすことば全部と、はずした条件に合うものの数（1件以上） */
export interface WordsOff {
  words: string[];
  rest: number;
}

/** ことばの組の、いまのデータでのようす（wordGroupFacts） */
export interface WordGroupFact {
  /** 組のことば（どれか1つが題にあればよい） */
  words: string[];
  /** どれかが、いまのデータの題にあるか */
  seen: boolean;
  /** この組をはずした条件に、いま合うものの数。はずすと地域のほかに何も残らない（保存できない）ときは null */
  rest: number | null;
}

/**
 * 読みきれなかった言い方の見張り。ことばの組ごとに、いまのデータの題にあるかと、その組をはずした条件（dropWords）に合うものの数。
 * 決まりの外の言い方（「中小企業ならば使える」の「中小企業ならば」、対象と並べた「農家」）は、捨てずにことばとして残す（readCond）。
 * そのことばが、ほかの条件に合うものの題に無ければ、条件は何にも合わない。下書きとチャットで、どのことばのせいか、はずせば何件かを、数で見せるのに使う。
 * seen の題は、待ち受けが照合するものすべて（締切を過ぎたもの・受付が終わった制度と、名前を言ったときだけ見る予算・発表は除く）で見る。種類・対象・地域では外さない（「いまは、どの題にも無い」と言えるように）
 */
export function wordGroupFacts(c: Condition, index: WatchIndex, today: string, themeName: (t: ThemeId) => string): WordGroupFact[] {
  const titles = index.candidates.filter(x => isOpenNow(x, today) && x.kind !== '予算' && x.kind !== '発表').map(namesOf);
  return wordSets(c).map(words => {
    const seen = words.some(w => titles.some(t => titled(t, fold(w))));
    const rest = dropWords(c, words);
    return { words, seen, rest: isSavable(rest) ? hitsOf(rest, index, today, themeName).length : null };
  });
}

/**
 * 何にも合わない条件の、合わないわけになっていることばの組（wordGroupFacts から）：どの題にも無いもの（seen でない）と、
 * 題にはあるが、はずすと合うものが出てくるもの（ほかの条件に合うものの題には無い：「法人や個人の補助金」の「法人」）。
 * はじめの max 組まで（下書きの行・札の行・チャットの答え）。ほかにもあれば、その数（more）。条件に合うものがあるときは使わない。
 * whole：ことばの組が2つ以上あって、どの組を1つはずしても合うものが出ない（どの行の数も0件か、行が無い）のに、ことばをどれもはずした条件
 * （off：wordsOffCount）には合うものがあるとき、そのことば全部と数（「高齢者向けの住宅の補助金」：どちらのことばも、ほかの種類の題にはあるが、
 * 補助金の題には無い）。これが無いと、どのことばのせいか、ほかの条件に何件合うのかを、数で言えない
 */
export function wordMisses(facts: readonly WordGroupFact[], max = 2, off: number | null = null): { shown: WordGroupFact[]; more: number; whole: WordsOff | null } {
  const miss = facts.filter(f => !f.seen || (f.rest ?? 0) > 0);
  const whole = facts.length > 1 && !!off && !facts.some(f => (f.rest ?? 0) > 0) ? { words: facts.flatMap(f => f.words), rest: off } : null;
  return { shown: miss.slice(0, max), more: Math.max(0, miss.length - max), whole };
}

/**
 * ことばの欄を空にした条件（種類・対象・分野・地域だけ）に、いま合うものの数（wordMisses の off）。
 * ことばが無いとき、はずすと地域のほかに何も残らない（保存できない）ときは null
 */
export function wordsOffCount(c: Condition, index: WatchIndex, today: string, themeName: (t: ThemeId) => string): number | null {
  if (!c.words.length) return null;
  const rest = dropWords(c, c.words);
  return isSavable(rest) ? hitsOf(rest, index, today, themeName).length : null;
}

/**
 * 何にも合わない条件の見張りを、いまのデータで作る（wordGroupFacts・wordsOffCount・wordMisses を1か所で。下書き・札・チャットが同じものを使う）。
 * removable なら、はずせない組（はずすと保存できない：rest が null）は入れない（札は、はずせるものだけを見せる）
 */
export function wordMissesOf(
  c: Condition,
  index: WatchIndex,
  today: string,
  themeName: (t: ThemeId) => string,
  removable = false
): { shown: WordGroupFact[]; more: number; whole: WordsOff | null } {
  const facts = wordGroupFacts(c, index, today, themeName);
  return wordMisses(removable ? facts.filter(f => f.rest !== null) : facts, 2, wordsOffCount(c, index, today, themeName));
}

/**
 * 合わないわけになっていることばの組の一言（下書きの行・札の行と、チャットの答えで同じことば）。数を先に、事実だけを言う。
 * 読む人に、はずすようには言わない（まだデータに無いことばを待つのも、待ち受けの使い方）。
 *   どの題にも無い：「題に「中小企業ならば」があるものは、いまはありません（ほかの条件に合うものは93件）」。ことばのほかに条件が無ければ、数は言わない
 *   題にはある：「ほかの条件に合う83件の題には、「法人」がありません」
 */
export function wordMissText(f: WordGroupFact): string {
  if (f.seen && f.rest !== null) {
    const none = f.words.length > 1 ? `${f.words.map(w => `「${w}」も`).join('')}ありません` : `「${f.words[0]}」がありません`;
    return `ほかの条件に合う${f.rest}件の題には、${none}`;
  }
  const q = f.words.map(w => `「${w}」`).join('か');
  return `題に${q}があるものは、いまはありません${f.rest === null ? '' : `（ほかの条件に合うものは${f.rest}件）`}`;
}

/**
 * ことばをどれもはずした条件に合うものの数の一言（wordMisses の whole。下書きの行・札の行と、チャットの答えで同じことば）。
 * 事実だけを言う（はずすようには言わない）：「ことばのほかの条件に合う94件に、ことばがどれも題にあるものはありません」
 */
export const wordMissWholeText = (rest: number): string => `ことばのほかの条件に合う${rest}件に、ことばがどれも題にあるものはありません`;

/** 見せきれなかった、合わないわけになっていることばの組の数の一言 */
export const wordMissMoreText = (more: number): string => `ほかに${pieces(more)}、同じようなことばがあります`;

/**
 * ことばの欄を、組ごとに見せる形にする：組どうしは別の札（どれも題に要る）、組の中は「か」でつなぐ（どれか1つ）。
 * 前の読み方の条件（組が無い）は、全部が1つの組なので「か」でつながる（そのとおりに合う）
 */
export const wordLines = (c: Pick<Condition, 'words' | 'group'>): string[] => wordSets(c).map(g => g.join(' か '));

/** 日時 a が、日時 b より後か（どちらかが読めなければ false） */
const isLater = (a: string | null | undefined, b: string): boolean => {
  const x = a ? Date.parse(a) : NaN;
  const y = Date.parse(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && x > y;
};

/** その項目を、最後に見せた日時：「確認ずみにする」を押した日時（seen）と、足した日時の、あとのほう */
const sinceOf = (seen: string, x: { shown?: Shown }): string => (x.shown && isLater(x.shown.at, seen) ? x.shown.at : seen);

/**
 * 見せていなかった動き・出来事でも、最後に見せた日（base）より、これより前の日付のものは、「前回からの動き」にしない（日数）。
 * あとから集まるのは、ふつう数日のうち。これより前のものは、前からあった記録を足したり、読み方を直したりして、出てきただけのもの。
 * 補助金と制度は、いま申し込めるものなので、いつのものでも知らせる
 */
const LATE_DAYS = 31;
/** この日（YYYY-MM-DD。日本時間）より前のものは、前からあったもの。読めない日時なら空（どの日付も、これより前ではない） */
const oldLine = (base: string): string => {
  const t = Date.parse(base);
  return Number.isNaN(t) ? '' : (jstDayOf(new Date(t - LATE_DAYS * 86_400_000).toISOString()) ?? '');
};

/** まだ受付の始まっていないJグランツの補助金か（始まった日に知らせる） */
const notStarted = (c: Pick<Candidate, 'src' | 'start'>, today: string): boolean => c.src === 'jgrant' && !!c.start && c.start > today;

/** Jグランツの補助金の受付開始日が、最後に見せた日より後で、きょうまでに来ているか */
const startedSince = (c: Candidate, base: string, today: string): boolean =>
  c.src === 'jgrant' && !!c.start && c.start > (jstDayOf(base) ?? '') && !notStarted(c, today);

/**
 * 待ち受けに合ったものが、どう新しいか。
 *   itself … それ自身が新しい（受付が始まった・新しく出た・受付が終わっていた制度が、また受け付けるようになった）
 *   news   … 前から合っていたものに、新しい知らせが出た（同じ補助金を指す動き）
 */
export type Fresh = 'itself' | 'news';

/** 控えの無い待ち受けの見方：Jグランツは受付開始日、動きは最初に見つけた日時、知らせも最初に見つけた日時で、base（最後に見せた日時）より後か */
function freshByDate(c: Candidate, base: string, today: string): Fresh | null {
  if (startedSince(c, base, today)) return 'itself';
  if (c.src === 'update') return isLater(c.firstSeen, base) ? 'itself' : null;
  return isLater(c.news?.firstSeen, base) ? 'news' : null;
}

/**
 * 制度を、見せたものとして控えるときのキー。受付の前と、受付中の回（締切の日）を分ける：受付が始まったとき・次の回が始まったときに、また知らせる。
 * 受付が終わった制度は、そもそも合わない（hitsOf）ので、控えに入らない
 */
const programNote = (p: Program): string => programKey(p.id) + (p.status === 'soon' ? '~soon' : p.status === 'open' && p.deadline ? `~${p.deadline}` : '');
/**
 * 合ったものを、見せたものとして控えるときのキー。まとめたときのキー（key）ではなく、そのもの自身のキー：
 * Jグランツの補助金を指す知らせだけが載っているあいだも、key は、その補助金のキーになる（あとで補助金そのものが載ったら、知らせる）
 */
const noteKey = (c: Candidate): string => (c.src === 'program' && c.prog ? programNote(c.prog) : c.src === 'update' ? updateKey(c.id) : c.key);
/** 控えに書くキー。1つにまとまっているもの（補助金と、同じ補助金の制度・知らせ）は、どれも書く（あとで分かれても、新しいとは言わないように） */
const noteKeys = (c: Candidate, today: string): string[] => [
  ...(notStarted(c, today) ? [] : [noteKey(c)]),
  ...(c.prog ? [programNote(c.prog)] : []),
  ...(c.news ? [c.news.key] : [])
];

/**
 * 待ち受けに合っているものを、見せたものとして控える（足したときと「確認ずみにする」のとき。state/store.ts）。まだ受付の始まっていない補助金は入れない
 * （始まった日に知らせる）。前の控えに、いま合っているものを足す：集めた回にたまたま無かった補助金が、次の回にもどっても、また「始まりました」と
 * 言わないように（多すぎれば、古いものから落とす）。受付が終わった制度だけは、控えから外す（次に受付が始まったら、また知らせる）。
 * whole は、データのファイルがそろっているか。そろっていなくて、前の控えも無ければ、日時だけ（見えていないものを、見せたことにしない）
 */
export function shownHits(cond: Condition, index: WatchIndex, today: string, themeName: (t: ThemeId) => string, at: string, whole: boolean): Shown {
  const before = cond.shown?.keys ?? (whole ? [] : null);
  if (!before) return { at };
  const now = new Set(hitsOf(cond, index, today, themeName).flatMap(h => noteKeys(h.c, today)));
  const ended = (key: string): boolean => {
    const id = /^prog:([^~]+)/.exec(key)?.[1];
    const prog = id && index.byKey.get(programKey(id))?.prog;
    return !!prog && prog.id === id && prog.status === 'closed';
  };
  const old = before.filter(k => !now.has(k) && !ended(k));
  return shownNow(at, [...old.slice(Math.max(0, old.length + now.size - SHOWN_MAX)), ...now]);
}

/** 待ち受けに合ったもののうち、まだ見せていなかったもの（キーと、どう新しいか）。控え（cond.shown の keys）があれば、控えに無いもの */
export function freshHits(cond: Condition, hits: readonly Hit[], seen: string, today: string): Map<string, Fresh> {
  const base = sinceOf(seen, cond);
  const known = cond.shown?.keys && new Set(cond.shown.keys);
  const old = oldLine(base);
  const isOld = (day: string | null): boolean => !!day && day < old;
  const how = (c: Candidate): Fresh | null => {
    if (!known) return freshByDate(c, base, today);
    if (startedSince(c, base, today)) return 'itself';
    if (!known.has(noteKey(c)) && !notStarted(c, today) && !(c.src === 'update' && isOld(jstDayOf(c.firstSeen) ?? c.date))) return 'itself';
    return c.news && !known.has(c.news.key) && !isOld(jstDayOf(c.news.firstSeen)) ? 'news' : null;
  };
  const out = new Map<string, Fresh>();
  for (const { c } of hits) {
    const f = how(c);
    if (f) out.set(c.key, f);
  }
  // 同じ件の意見募集（府省のページと、あとから載る e-Gov）は、1回だけ：相手も合っていて、もう見せたなら言わない。どちらもまだなら、締切の書いてあるほう
  const pairs = hits.flatMap(({ c }) => (c.twin && out.has(c.key) ? [{ c, twin: hits.find(h => h.c.key === c.twin)?.c }] : []));
  for (const { c, twin } of pairs) {
    if (!twin) continue;
    const both = pairs.some(p => p.c === twin);
    if (!both || (c.end ? !!twin.end && c.key > twin.key : !!twin.end || c.key > twin.key)) out.delete(c.key);
  }
  return out;
}

/**
 * 案件の出来事が、前回見たときより後に出てきたか（見せた出来事の控えが無いときの見方：freshEvents）。
 * もとの動きを最初に見つけた日時が分かればそれで（動きは、その日付より1日以上あとに集まることが多い）、
 * 分からなければ出来事の日付で見る
 */
export function isFreshEvent(e: Pick<Matter['events'][number], 'date' | 'updateId'>, index: Pick<WatchIndex, 'updateSeen'>, seen: string): boolean {
  const first = e.updateId ? index.updateSeen.get(e.updateId) : undefined;
  if (first && !Number.isNaN(Date.parse(first))) return isLater(first, seen);
  const seenDay = jstDayOf(seen);
  return !!seenDay && isAfterDay(e.date, seenDay);
}

/**
 * 待ち受けの例。いまのデータで実際に合うものがある話題から、合う数の多い順に3つまで
 * （「省エネの補助金が出たら」）。すでに待ち受けているものは出さない。
 */
export function exampleConditions(
  index: WatchIndex,
  today: string,
  themeName: (t: ThemeId) => string,
  pf?: { kind: keyof typeof KIND | ''; pref: string },
  existing: readonly Condition[] = [],
  max = 3
): { phrase: string; cond: Condition; hits: number }[] {
  const rows: { phrase: string; cond: Condition; hits: number }[] = [];
  for (const w of TOPICS) {
    // 「生成AI」と「AI」のように、ほかの話題に含まれるものは、短いほうだけにする
    if (TOPICS.some(o => o !== w && w.includes(o))) continue;
    const phrase = `${w}の補助金`;
    const cond = readCond(phrase, pf);
    if (nearCondition(existing, cond)) continue;
    const hits = hitsOf(cond, index, today, themeName).length;
    if (hits > 0) rows.push({ phrase, cond, hits });
  }
  return rows.sort((a, b) => b.hits - a.hits).slice(0, max);
}

/* ---------- 締切 ---------- */

export interface DeadlineTile {
  key: string;
  title: string;
  /**
   * 動く日（YYYY-MM-DD）。締切より前に済ませる手順の期限がまだ来ていなければ、その期限（step.date）、ほかは締切。
   * 並べる順、あと何日か、締切が近づいたことの知らせは、この日で決める
   */
  date: string;
  /** date まであと何日か（きょうなら0、過ぎていれば負） */
  left: number;
  /** 締切（YYYY-MM-DD）。手順の期限が無ければ date と同じ */
  end: string;
  /** 締切の時刻（制度の受付の文に書かれていれば「17時」、無ければ ''） */
  time: string;
  /** まだ来ていない、締切より前に済ませる手順の期限（lib/find.ts の cutoffOf の next）。あれば date と left は、この期限のもの */
  step: { what: string; date: string; left: number } | null;
  /**
   * 締切はまだだが、過ぎてしまった手順の期限（cutoffOf の passed）。その手順を済ませた人だけが申請できるので、
   * 受付中としては数えず、受付中のものと締切を過ぎたものの間に並べる。
   * 言うときは、まだの手順の期限（step）があっても、こちらを先に言う（date と left は、step があればそのもの、無ければ締切のもの）
   */
  stepPast: { what: string; date: string } | null;
  /** 画面の中で開く先（データに無いときは null） */
  c: Candidate | null;
  /**
   * 題が、AIが書いた動きの題か。データにあればデータの名前で、データに無ければ控えの印（WatchedDeadline の ai）で決める
   * （その印の無い、前に保存した控えの題は、だれが書いたか分からないので付けない）
   */
  ai: boolean;
  /** 新しく申し込めない窓口だと、いまは分かっているもの（WatchIndex の shut）。日付は言わず、締切を過ぎたものと同じところに並べる。url はJグランツのページ */
  shut?: { url: string | null };
}

/** 締切を引く。データにあればデータの名前と日付を、無ければ控えを使う */
export function deadlineInfo(index: WatchIndex, key: string): { title: string; date: string } | null {
  const c = index.byKey.get(key);
  return c && c.end && parseYmd(c.end) ? { title: c.title, date: c.end } : null;
}

/**
 * 締切の控えを書く（「締切をウォッチ」。state/store.ts）。データの名前と締切、足した日時（at）を写し、名前が、AIが書いた動きの題なら ai: true。
 * データに締切の無いものは null（足さない）
 */
export function watchedDeadline(index: WatchIndex, key: string, at: string): WatchedDeadline | null {
  const info = deadlineInfo(index, key);
  if (!info) return null;
  return { key, title: info.title, date: info.date, ...(index.byKey.get(key)?.ai ? { ai: true } : {}), shown: { at } };
}

/** 締切の札の組：0 受付中（動く日の近い順）／1 先に済ませる手順の期限を過ぎたもの（動く日の近い順）／2 締切を過ぎたもの（新しく過ぎた順） */
export const deadlineRank = (d: Pick<DeadlineTile, 'left' | 'stepPast'>): 0 | 1 | 2 => (d.left < 0 ? 2 : d.stepPast ? 1 : 0);

/**
 * 締切の札を1枚つくる（d はウォッチの控え。データにあれば、データの名前と締切を使う）。
 * ウォッチしていない補助金を、チャットで札と同じ順とことばで言うときにも使う
 */
export function deadlineTile(index: WatchIndex, d: { key: string; title: string; date: string; ai?: boolean }, today: string): DeadlineTile {
  const live = deadlineInfo(index, d.key);
  const end = live?.date ?? d.date;
  const c = index.byKey.get(d.key) ?? null;
  const p = c?.prog ? withDeadline(c.prog, end) : null;
  // 手順の期限は、この札の締切で読む（制度が無い・受付が終わった・締切を過ぎたものには無い）
  const cut = p ? cutoffOf(p, today) : null;
  const step = cut?.next ?? null;
  // 締切の時刻を過ぎたら、その日のうちでも、締切を過ぎたもの
  const shut = index.shut.has(d.key) ? { url: index.shut.get(d.key) ?? null } : null;
  const endLeft = shut || endTimeUp(c, end, today) ? -1 : (daysBetween(today, end) ?? 0);
  return {
    key: d.key,
    title: live?.title ?? (d.title || d.key),
    date: step?.date ?? end,
    left: step ? step.left : endLeft,
    end,
    time: endTime(c, end),
    step,
    stepPast: cut?.passed ?? null,
    c,
    // 題をデータから取ったときは、その題の印。控えの題を使うときは、控えの印
    ai: live ? !!c?.ai : !!d.title && !!d.ai,
    ...(shut ? { shut } : {})
  };
}

/** 締切の札の並べ方：組（deadlineRank）の順。受付中と手順の期限を過ぎたものは動く日の近い順、締切を過ぎたものは新しく過ぎた順 */
export function byDeadline(a: DeadlineTile, b: DeadlineTile): number {
  const ra = deadlineRank(a);
  const rb = deadlineRank(b);
  if (ra !== rb) return ra - rb;
  return ra === 2 ? b.left - a.left : a.left - b.left;
}

/** 締切の一覧。動く日の近い順に並べ、先に済ませる手順の期限を過ぎたものはそのあと、締切を過ぎたものは最後に */
export function deadlineTiles(w: WatchState, index: WatchIndex, today: string): DeadlineTile[] {
  // 同じ補助金を、ちがう入口（Jグランツ・制度・動き）からウォッチしていても、1枚にする
  const seenKeys = new Set<string>();
  return w.deadlines
    .filter(d => {
      const k = canonicalKey(index, d.key);
      if (seenKeys.has(k)) return false;
      seenKeys.add(k);
      return true;
    })
    .map(d => deadlineTile(index, d, today))
    .sort(byDeadline);
}

/** 新しく申し込めない窓口の行のことば（「制度をさがす」の一覧の下の説明と同じ見方） */
export const SHUT_TEXT = '新しく申し込めない窓口です（受付の終わった補助金か、採択されたあとの手続き）';

/** 締切の日（「12月15日（火）17時」。日は lib/dates.ts の dayText、時刻は間をあけずに）。時刻が分からなければ日だけ */
export const endLabel = (d: Pick<DeadlineTile, 'end' | 'time'>, today: string): string => `${dayText(d.end, today)}${d.time ?? ''}`;

/**
 * 締切の札を、文の中で言うとき（チャットの答え）。札の組（deadlineRank）、制度の受付の文（statusLine）、変化の一覧と同じ順に読む：
 * 手順の期限を過ぎて締切の前は、まずそのこと（制度の受付の文と同じことば）、次の手順の期限がまだあれば、そのあとに。
 * 手順の期限の前は、その期限を先に（「…は12月4日（金）まで（あと1日）」）。ほかは「12月15日（火）まで（あと12日）」
 */
export function deadlinePhrase(d: DeadlineTile, today: string): string {
  if (d.shut) return SHUT_TEXT;
  if (d.left >= 0 && d.stepPast)
    return `${cutPastText(d.stepPast, today)}。すでに依頼した人だけが、${endLabel(d, today)}まで申請できます${d.step ? `。${cutNextText(d.step, today)}です` : ''}`;
  if (d.left >= 0 && d.step) return `${cutNextText(d.step, today)}。申請の締切は${endLabel(d, today)}です`;
  return `${endLabel(d, today)}まで（${leftText(d.left)}）`;
}

/* ---------- 変化 ---------- */

export type ChangeKind = 'matter' | 'cond' | 'deadline';

export interface WatchChange {
  /** 現実の1つの出来事を表すキー（同じものを2回数えない）。締切が近づいたことは dl:…（同じ補助金の受付が始まったこととは、別の出来事） */
  key: string;
  kind: ChangeKind;
  /** いつのことか（YYYY-MM-DD、日が分からない出来事は YYYY-MM） */
  date: string;
  /** その日が、データの記録に無い（段階が進んだのに、進んだ日の記録が無い案件）。date は並べるためだけのもので、画面には出さない */
  undated?: true;
  /** 何が起きたか */
  text: string;
  /** どの案件・待ち受け・締切のことか */
  of: string;
  /** ウォッチの画面で見せる相手の id */
  target: string;
  /** AIが書いた文（動きの題・案件の題）。first は text の中の、second は of の中の、その題（札は、その題のすぐあと） */
  ai?: AiSpot;
}

export const CHANGE_LABEL: Record<ChangeKind, string> = { matter: '追っている案件', cond: '待ち受け', deadline: '締切' };

/** ホームの行の2行目（「締切 ・ 〜」。案件の行は種類を言わない：lib/homeWatch.ts の pondMeta）。of がすでに種類の名前で始まっていれば（「待ち受け「〜」」）、くり返さない */
export const changeMeta = (kind: ChangeKind, of: string): string => (of.startsWith(CHANGE_LABEL[kind]) ? of : `${CHANGE_LABEL[kind]} ・ ${of}`);

/**
 * 変化の並べ方：もう起きたことが先（新しい順）、そのあとに、これから来る締切と手順の期限（近い順）。
 * 日付だけで新しい順にすると、いちばん遠い締切が、いちばん上に来てしまう。きょうが締切のものは、これから来るほうの、いちばん先
 */
export function orderChanges(changes: readonly WatchChange[], today: string): WatchChange[] {
  const ahead = (c: WatchChange): boolean => c.kind === 'deadline' && c.date >= today;
  const by = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...changes].sort((a, b) => {
    const x = ahead(a);
    if (x !== ahead(b)) return x ? 1 : -1;
    return x ? by(a.date, b.date) : by(b.date, a.date);
  });
}

/** 出来事の日付が、前回見た日より後か（日の分からない出来事は、月で比べる） */
export function isAfterDay(date: string, seenDay: string): boolean {
  return date.length === 7 ? date > seenDay.slice(0, 7) : date > seenDay;
}

export interface MatterView {
  w: WatchedMatter;
  /** データに見つからないときは null */
  m: Matter | null;
}

/**
 * 追っている案件の出来事のうち、まだ見せていなかったもの（events の番号）。控え（w.shown の keys）があれば、控えに無いもの。
 * 日付と文が同じ控えを先に合わせ、残った出来事は、日付か文が同じ控えが残っていれば、書き方や日付が直されただけとみなす
 */
export function freshEvents(v: MatterView, index: Pick<WatchIndex, 'updateSeen'>, seen: string): ReadonlySet<number> {
  const out = new Set<number>();
  if (!v.m) return out;
  const base = sinceOf(seen, v.w);
  const keys = v.w.shown?.keys;
  if (!keys) {
    v.m.events.forEach((e, i) => isFreshEvent(e, index, base) && out.add(i));
    return out;
  }
  const left = [...keys];
  const take = (at: number): boolean => at >= 0 && left.splice(at, 1).length > 0;
  const rest = v.m.events.map((e, i) => ({ e, i, note: eventNote(e) })).filter(x => !take(left.indexOf(x.note)));
  const old = oldLine(base);
  for (const { e, i, note } of rest) {
    const [day, words] = note.split(':') as [string, string];
    if (take(left.findIndex(k => k.startsWith(`${day}:`) || k.endsWith(`:${words}`)))) continue;
    if (e.date >= old.slice(0, e.date.length)) out.add(i);
  }
  return out;
}

/**
 * 追っている案件が、前回見たときから動いたか：新しい出来事があるか、段階が進んだか（summarizeWatch が変化として数えるのと同じ決まり）。
 * 同じ出来事を待ち受けのほうで数えたときも、案件の行では「前回から動きました」と言う
 */
export function matterMoved(v: MatterView, index: Pick<WatchIndex, 'updateSeen'>, seen: string): boolean {
  const { w, m } = v;
  if (!m) return false;
  const was = watchedAt(w, m);
  return freshEvents(v, index, seen).size > 0 || (was >= 0 && m.cur > was);
}

export interface CondView {
  cond: Condition;
  hits: Hit[];
  /** 前回見たときより後に出てきたもののキーと、どう新しいか */
  fresh: ReadonlyMap<string, Fresh>;
}

export interface UpcomingRow {
  /** YYYY-MM-DD。日程が分からないものは null */
  date: string | null;
  text: string;
  of: string;
  /** 案件の節目の、時期について言えること（「日程は未公表」「日付は未記録」。案件の行だけ）。名前との並べ方は、出す側（lib/homeWatch.ts の pondMeta） */
  note?: string;
  kind: ChangeKind;
  target: string;
  /** AIが書いた文（動きの題・案件の題）の場所（WatchChange の ai と同じ） */
  ai?: AiSpot;
}

export interface WatchSummary {
  /** 前回見た日（日本時間） */
  seenDay: string;
  /** 新しい順（いちばん新しい出来事の日付）。データに見つからない案件は最後 */
  matters: MatterView[];
  conds: CondView[];
  deadlines: DeadlineTile[];
  /** もう起きたことが先（新しい順）、そのあとに、近づいた締切（近い順）：orderChanges */
  changes: WatchChange[];
  /** 変化が無いときにホームに出す、これからの締切と節目 */
  upcoming: UpcomingRow[];
}

export interface WatchDeps {
  matterOf: (id: string) => Matter | null;
  themeName: (t: ThemeId) => string;
  /** 案件の名前（同じ題の法案がほかにもあれば、番号を添えたもの）。渡さなければ、題のまま（テスト） */
  nameOf?: (m: Matter) => string;
}

/** 待ち受けに新しく合ったもの（それ自身が新しいもの）を言う1行。制度は、いまの受付の状態で言う（いつ始まったかは、データに無い） */
const hitText = (c: Candidate): string => {
  if (c.src === 'jgrant' && c.start) return `「${c.title}」の受付が始まりました`;
  if (c.src !== 'program') return `「${c.title}」が出ました`;
  return c.prog?.status === 'open' ? `「${c.title}」を、いま受け付けています` : `「${c.title}」が、合うものに加わりました`;
};

/**
 * いまのウォッチの中身と、前回見たときからの変化をまとめる。
 * 変化として数えるのは：追っている案件の、まだ見せていなかった出来事／待ち受けに新しく合ったもの（どちらも Shown の控えとくらべる）／
 * 前回から締切（締切より前に済ませる手順の期限があれば、その期限）まで14日以内に入ったもの、または前回のあとで手順の期限を過ぎたもの／
 * 段階が進んだ案件（その案件の新しい出来事を数えていないとき。控えの段階を、段階の名前でいまの段階の並びの番号に読みかえてくらべる：watchedAt）。
 * 現実の1つの出来事は、1回だけ数える（同じ補助金が2つの待ち受けに合っても、案件の出来事でもあっても1件）。
 */
export function summarizeWatch(w: WatchState, index: WatchIndex, deps: WatchDeps, today: string): WatchSummary {
  const seenDay = jstDayOf(w.seen) ?? today;
  const nameOf = deps.nameOf ?? ((m: Matter): string => m.title);
  const matters = w.matters
    .map(x => ({ w: x, m: deps.matterOf(x.id) }))
    .sort((a, b) => {
      if (!a.m || !b.m) return a.m ? -1 : b.m ? 1 : 0;
      return a.m.updatedAt < b.m.updatedAt ? 1 : a.m.updatedAt > b.m.updatedAt ? -1 : 0;
    });
  const conds: CondView[] = w.conds.map(cond => {
    const hits = hitsOf(cond, index, today, deps.themeName);
    return { cond, hits, fresh: freshHits(cond, hits, w.seen, today) };
  });
  const deadlines = deadlineTiles(w, index, today);

  const changes: WatchChange[] = [];
  const counted = new Set<string>();
  // 行の文に、AIが書いた題（動きの題、それを写した案件の題）が入るときだけ、その題を書く。
  // text：1行目（text）の中の、of：2行目（of）の中の、AIが書いた題（札は、その題のすぐあと）
  const aiOf = (text?: string | false, of?: string | false): { ai?: AiSpot } =>
    text || of ? { ai: { ...(text ? { first: text } : {}), ...(of ? { second: of } : {}) } } : {};
  const matterAiOf = (m: Matter): boolean => index.aiTitles.has(m.id);
  const push = (c: WatchChange): void => {
    if (counted.has(c.key)) return;
    counted.add(c.key);
    changes.push(c);
  };
  // 1. 待ち受けに、新しく合ったもの
  for (const cv of conds) {
    for (const { c } of cv.hits) {
      const how = cv.fresh.get(c.key);
      if (!how) continue;
      const news = how === 'news' ? c.news : null;
      const day = news ? jstDayOf(news.firstSeen) : c.src === 'jgrant' ? c.start : (jstDayOf(c.firstSeen) ?? c.date);
      push({
        key: c.key,
        kind: 'cond',
        // 制度のデータには、受付が始まった日が無い（日付は出さない）
        date: day ?? today,
        ...(day ? {} : { undated: true as const }),
        text: news ? `「${news.title}」が出ました` : hitText(c),
        of: `待ち受け「${cv.cond.q}」`,
        target: 'ws-' + cv.cond.id,
        ...aiOf(news ? news.ai && news.title : c.ai && c.title)
      });
    }
  }
  // 2. 追っている案件の、新しい出来事。3. 新しい出来事が無いのに、段階が進んだ案件
  for (const { w: wm, m } of matters) {
    if (!m) continue;
    const fresh = freshEvents({ w: wm, m }, index, w.seen);
    const mAi = matterAiOf(m);
    m.events.forEach((e, i) => {
      if (!fresh.has(i)) return;
      // 出来事の文は、もとになった動きの題（collector の derive/matters.ts）
      const eAi = !!index.upById && eventAi(e, index.upById);
      push({ key: e.updateId ? canonicalKey(index, updateKey(e.updateId)) : `ev:${m.id}:${i}`, kind: 'matter', date: e.date, text: plainRecord(e.text), of: nameOf(m), target: 'wm-' + m.id, ...aiOf(eAi && e.text, mAi && m.title) });
    });
    // 控えの段階は、いまの段階の並びの番号に読みかえてからくらべる（watchedAt。段階の並びが変わった議員の法案でも、同じ段階どうしをくらべる）
    const was = watchedAt(wm, m);
    if (!fresh.size && was >= 0 && m.cur > was) {
      // 日付は、その段階に進んだ日（段階の線の点の下と同じ日）。記録に無ければ、無いとだけ言う（きょう進んだようには言わない）
      const st = matterStage(m, index.upById ?? new Map());
      const day = st?.reachedOn[st.reached]?.date;
      push({
        key: 'stage:' + m.id,
        kind: 'matter',
        date: day ?? today,
        ...(day ? {} : { undated: true as const }),
        // いまの段階のことば（画面の段階の線・行の印と同じ：lib/updates.ts の matterStage。「公募中」は「公募」。
        // 公募・意見募集の、きょうの状態は、案件の札が締切の日付で言う）
        text: `段階が「${st?.word ?? matterStepName(m)}」に進みました`,
        of: nameOf(m),
        target: 'wm-' + m.id,
        ...aiOf(false, mAi && m.title)
      });
    }
  }
  // 4. 前回から、動く日（締切か、締切より前に済ませる手順の期限）まで14日以内に入ったもの。
  //    日付は動く日（「12月3日（木）　きょうが締切です」と読めるように）。前回見たときにはまだだった手順の期限を過ぎたものは、そのこと（「…は12月4日で締め切られました」）を1件にする
  //    待ち受けや案件のほうで、同じ補助金の受付が始まったことを言っていても、締切が近いことは別のことなので、別のキーにして、どちらも言う
  const added = new Map(w.deadlines.map(d => [d.key, jstDayOf(sinceOf(w.seen, d)) ?? seenDay]));
  for (const d of deadlines) {
    if (d.left < 0) continue;
    const key = 'dl:' + canonicalKey(index, d.key);
    const target = 'wd-' + d.key;
    // 前回見た日と、足した日の、あとのほうから数える（足したときにもう近かったものは、変化ではない）
    const from = added.get(d.key) ?? seenDay;
    if (d.stepPast) {
      const was = daysBetween(from, d.stepPast.date);
      if (was != null && was >= 0) push({ key, kind: 'deadline', date: d.stepPast.date, text: cutPastText(d.stepPast, today), of: d.title, target, ...aiOf(false, d.ai && d.title) });
      continue;
    }
    const before = daysBetween(from, d.date);
    if (before == null || before <= NEAR_DAYS || d.left > NEAR_DAYS) continue;
    const text = d.step
      ? d.left === 0
        ? `${d.step.what}は、きょうが期限です`
        : `${d.step.what}の期限が近づいています（あと${d.left}日）`
      : d.left === 0
        ? 'きょうが締切です'
        : `締切が近づいています（あと${d.left}日）`;
    push({ key, kind: 'deadline', date: d.date, text, of: d.title, target, ...aiOf(false, d.ai && d.title) });
  }
  const ordered = orderChanges(changes, today);

  // これからの締切（締切の札と同じ順）。手順の期限を過ぎて締切の前は、締切の日とそのこと（次の手順の期限がまだあれば、そのあとに）。
  // 手順の期限の前は、その期限の日と名前
  const upcoming: UpcomingRow[] = [
    ...deadlines
      .filter(d => d.left >= 0)
      .map((d): UpcomingRow => {
        const target = 'wd-' + d.key;
        if (d.stepPast) {
          const of = d.step ? `${cutPastText(d.stepPast, today)} ・ ${cutNextText(d.step, today)}` : cutPastText(d.stepPast, today);
          return { date: d.end, text: `${d.title}の締切`, of, kind: 'deadline', target, ...aiOf(d.ai && d.title) };
        }
        if (d.step) return { date: d.date, text: `${d.step.what}の期限`, of: `${d.title} ・ ${leftText(d.left)}`, kind: 'deadline', target, ...aiOf(false, d.ai && d.title) };
        return { date: d.date, text: `${d.title}の締切`, of: leftText(d.left), kind: 'deadline', target, ...aiOf(d.ai && d.title) };
      }),
    ...matters.flatMap(({ m }): UpcomingRow[] => {
      // 審議が止まった案件には、次の節目も次の段階も無い（stoppedNote）
      if (!m || matterStop(m)) return [];
      const ai = aiOf(false, matterAiOf(m) && m.title);
      // 次の節目・次の段階の言い方は、ウォッチの案件を開いた中の「次の節目」の欄・かんたん応答と同じ（lib/matters.ts の nextWord）
      const nw = nextWord(m, today, index.upById);
      if (!nw) return [];
      const row = { date: null, of: nameOf(m), kind: 'matter' as const, target: 'wm-' + m.id, ...ai };
      if (nw.kind === 'next') return [{ ...row, text: nw.what, note: `${nw.when}${nw.past ? ` ・ ${NEXT_PAST_SHORT}` : ''}` }];
      // 公布された法律は、始まる日か月が先のものだけ（もう始まっているものは、これからのことではない）
      if (nw.kind === 'start') return nw.ahead ? [{ ...row, text: '変わる時期', note: nw.short }] : [];
      // 次の段階の時期は、行の短い言い方（文にしない。くわしい文は、案件を開いた中の「次の節目」の欄：lib/matters.ts の nextWord）
      return [{ ...row, text: `次は「${nw.what}」`, note: nw.short }];
    })
  ];

  return { seenDay, matters, conds, deadlines, changes: ordered, upcoming };
}

/**
 * 出来事のことばのうち、「されました」を付けて言えるもの（収集システムの議案の説明の文と同じ：collector/src/sources/shugiin.ts の DONE_BY）。
 * ほかのことば（「閉会中審査」「審議未了」など）には「となりました」
 */
const DONE_BY = /(?:提出|付託|可決|否決|修正|議決|公布)$/;

/** 国会が閉じるまでに、採決まで行かなかった法案（審議状況の「未了」）。記録に出来事の日が無いので、ことばの意味を言う */
const LAPSED = '国会が閉じるまでに、話し合いが終わりませんでした';

/** 記録の日付（「11月6日（金）」。きょうと年がちがえば年も。日の分からないものは「6月」「2025年6月」）。lib/dates.ts の eventDateLabel */
const recordDay = (d: string, today: string): string => eventDateLabel(d, today);

/**
 * 審議が止まった案件（lib/updates.ts の matterStop）の記録。撤回・廃案は、そのことば（end）。ほかの止まり方（否決・審議未了・本院議了など）は、
 * 止まったことを記録した出来事とその日の文（told：「11月6日に衆議院で否決されました」。出来事の文が審議状況のことばと同じ・記録が無ければ null。
 * 「未了」は、その意味を言う：LAPSED）と、いまの状況（label：審議状況の「本院議了」「未了」は「成立せず」）。
 * 国会だけのことばは、ふだんのことばで言う（shared/dietWords.ts）。この先のことは言わない（記録だけ）。動いている案件は null。
 * 案件の種類（origin）も受け取る：止まった印の無い前のファイルで、いちばん新しい出来事の文から止まったと読むのは、国会の議案の案件だけだから
 * （人が定義した案件の出来事の文には、集めた発表の題も入るので読まない：matterStop）
 */
export function stoppedRecord(m: Pick<Matter, 'stop' | 'events' | 'origin'>, today: string): { end: string } | { told: string | null; label: string } | null {
  const stop = matterStop(m);
  if (!stop) return null;
  const end = /撤回|廃案/.exec(stop.label);
  if (end) return { end: end[0] };
  const e = stop.idx != null ? m.events[stop.idx] : null;
  const told = e && e.text !== stop.label ? `${recordDay(e.date, today)}に${plainRecord(`${e.text}${DONE_BY.test(e.text) ? 'されました' : 'となりました'}`)}` : /未了/.test(stop.label) ? LAPSED : null;
  return { told, label: plainStage(stop.label) };
}

/**
 * 審議が止まった案件の説明の文（かんたん応答の答え：chat/watch.ts）。撤回・廃案は「この案件は「撤回」となり、この先の段階には進みません」。
 * ほかの止まり方は、記録だけ：「11月6日に衆議院で否決されました。いまの状況は「成立せず」です」（stoppedRecord）。動いている案件は null
 */
export const stoppedNote = (m: Pick<Matter, 'stop' | 'events' | 'origin'>, today: string): string | null => {
  const r = stoppedRecord(m, today);
  if (!r) return null;
  if ('end' in r) return `この案件は「${r.end}」となり、この先の段階には進みません`;
  return `${r.told ? `${r.told}。` : ''}いまの状況は「${r.label}」です`;
};

/**
 * 審議が止まった案件の、ウォッチの案件を開いた中の「審議の状況」の欄（次の節目の欄の代わり）に、文にせず形で出すもの：
 * 止まったことを記録した出来事の日（date：「2026-12-14」、day：「12月14日」。記録が無ければ null）、いまの状況（label：止まった印「参議院議了」は「成立せず」。
 * 印の無い前のファイルの国会の議案の案件では、出来事の文の中のことば「否決」）、その出来事の文（event：「参議院で否決」。審議状況のことばと同じ・記録が無ければ null。「未了」は、その意味：LAPSED）。
 * 国会だけのことばは、ふだんのことばで（shared/dietWords.ts）。
 * 要約（内容の欄）が同じことを文で言うので、文はくり返さない。この先のことは言わない（記録だけ）。動いている案件は null。
 * 案件の種類（origin）を受け取るわけは、stoppedRecord と同じ
 */
export function stoppedState(m: Pick<Matter, 'stop' | 'events' | 'origin'>, today: string): { date: string | null; day: string | null; label: string; event: string | null } | null {
  const stop = matterStop(m);
  if (!stop) return null;
  const e = stop.idx != null ? m.events[stop.idx] : null;
  return { date: e?.date ?? null, day: e ? recordDay(e.date, today) : null, label: plainStage(stop.label), event: e && e.text !== stop.label ? plainRecord(e.text) : /未了/.test(stop.label) ? LAPSED : null };
}
