/**
 * ウォッチ：追っている案件・待ち受け（条件）・締切・追う分野と、「前回見たとき」からの変化。
 * どれも純粋な関数（「きょう」は引数で受け取る）。保存と書きかえは state/store.ts、画面は views/WatchView.tsx。
 * ことばを条件に読みかえる規則（standPhrase・readCond）、条件に合うものをさがす規則（hitsOf）、変化の数え方（changes）は、
 * プロトタイプの同じ名前の関数を、実際のデータ（Jグランツ、人が整えた制度、政策の動き）に合わせて移したもの。
 */
import { AUD, KIND, PREFS, isThemeId } from '../content.ts';
import type { Audience, JGrant, Matter, Program, ThemeId, UpdateItem } from '../types.ts';
import { dayLabel, daysBetween, jstDayOf, leftText, parseYmd } from './dates.ts';
import { cutNextText, cutoffOf, cutPastText, deadlineTime } from './find.ts';
import { fmtYen } from './format.ts';
import { areaParts } from './jgrants.ts';
import { isMoving, nextStepName, stoppedWord } from './matters.ts';
import { aiWritten, isHttps, matterStepName, stepLabel, type AiSpot } from './updates.ts';

/* ---------- 保存する形 ---------- */

/** 追っている案件。cur と title は、前回「確認しました」を押したとき（または足したとき）の段階と名前 */
export interface WatchedMatter {
  id: string;
  /** 段階が進んだかを見るための控え。分からないときは -1 */
  cur: number;
  title: string;
  /**
   * 控えの題（title）が、AIが書いた動きの題を写したものか。データにあるあいだに足した・確かめたときに書く（watchedMatter）。
   * 案件がデータから消えたあとも、控えの題に「AI要約」の札を付けるため。この印ができる前に保存した控えには無い（だれが書いたか分からないので、札は付けない）
   */
  ai?: boolean;
}

/** 待ち受けの条件。どの欄も、画面に出す言い方のまま持つ（分野だけは ID） */
export interface Condition {
  id: string;
  /** 利用者が入れたことば（「AIの補助金」） */
  q: string;
  kind: string[];
  words: string[];
  aud: string[];
  theme: ThemeId[];
  area: string[];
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
}

export interface WatchState {
  matters: WatchedMatter[];
  conds: Condition[];
  deadlines: WatchedDeadline[];
  follow: ThemeId[];
  /** 前回「確認しました」を押した日時（ISO 8601）。はじめての人は、はじめて開いた日時 */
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

/** 同じ文字列から、いつも同じ短いIDを作る（FNV-1a） */
export function condIdOf(q: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < q.length; i++) {
    h ^= q.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 's' + h.toString(36);
}

export function cleanCondition(v: unknown): Condition | null {
  if (!isObj(v)) return null;
  const q = text(v.q, 60);
  if (!q) return null;
  const id = text(v.id, 40).replace(/[^\w-]/g, '') || condIdOf(q);
  const rawTheme = strList(v.theme);
  const theme = rawTheme.filter(isThemeId);
  // 分野の条件が、どれも知らない分野だったときは、条件の意味が変わってしまう（すべての分野に合う）ので捨てる
  if (rawTheme.length && !theme.length) return null;
  return {
    id,
    q,
    kind: strList(v.kind),
    words: strList(v.words),
    aud: strList(v.aud),
    theme,
    area: strList(v.area)
  };
}

/** 読み直したあとに残す数 */
const KEEP = { matters: 200, conds: 50, deadlines: 200 } as const;
/** 1つの並びから読む項目の数の上限。とても長い並び（こわれた・手で書きかえたもの）でも、読む手間をここで止める */
export const WATCH_READ_LIMIT = 5000;

/** 控えの題がAIの題かの印は、true か false のときだけ残す（ほかの値は捨てる。無いものは無いまま） */
const aiFlag = (v: unknown): { ai?: boolean } => (typeof v === 'boolean' ? { ai: v } : {});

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
    if (matters.length >= KEEP.matters) break;
    if (!isObj(m)) continue;
    const id = text(m.id, 200);
    if (!id || matterIds.has(id)) continue;
    matterIds.add(id);
    const cur = typeof m.cur === 'number' && Number.isInteger(m.cur) && m.cur >= 0 ? m.cur : -1;
    matters.push({ id, cur, title: text(m.title, 300), ...aiFlag(m.ai) });
  }
  const conds: Condition[] = [];
  const condIds = new Set<string>();
  for (const c of head(raw.conds)) {
    if (conds.length >= KEEP.conds) break;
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
    if (deadlines.length >= KEEP.deadlines) break;
    if (!isObj(d)) continue;
    const key = text(d.key, 210);
    const date = text(d.date, 10);
    if (!KEY_RE.test(key) || !YMD_RE.test(date) || keys.has(key)) continue;
    keys.add(key);
    deadlines.push({ key, title: text(d.title, 300), date, ...aiFlag(d.ai) });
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
    // 案件が変われば段階の数え方も変わるので、段階の控えは「分からない」にする（題の控えと、その題をだれが書いたかの印は、そのまま）
    matters.push(id === m.id ? m : { id, cur: -1, title: m.title, ...aiFlag(m.ai) });
  }
  return changed ? { ...w, matters } : w;
}

/**
 * 追っている案件の控えを書く（足したとき・「確認しました」のとき。state/store.ts）。いまの段階と題を写し、
 * 題が、AIが書いた動きから写したものなら ai: true（lib/updates.ts の matterAi と同じ決まり：案件と同じIDの動きをAIが書いたか）
 */
export function watchedMatter(id: string, m: Pick<Matter, 'id' | 'cur' | 'title'>, index: Pick<WatchIndex, 'aiIds'>): WatchedMatter {
  return { id, cur: m.cur, title: m.title, ...(index.aiIds.has(m.id) ? { ai: true } : {}) };
}

/* ---------- ことばを条件に読みかえる ---------- */

const KIND_RE: readonly (readonly [RegExp, string])[] = [
  [/補助金|助成/, '補助金・助成金'],
  [/給付|手当/, '給付'],
  [/法律|法案/, '法律'],
  [/税/, '税']
];
const AUD_RE: readonly (readonly [RegExp, string])[] = [
  [/子育て/, '子育て世帯'],
  [/中小|事業|会社/, '事業者'],
  [/NPO/i, 'NPO'],
  [/自治体/, '自治体']
];
/** 条件の「ことば」として読み取る話題 */
export const TOPICS: readonly string[] =
  '生成AI AI デジタル DX 省エネ 脱炭素 GX 子育て 創業 賃上げ 防災 農業 観光 輸出 介護 住宅 医療 教育 研究 再エネ 半導体 物価高'.split(' ');

/** 全角・半角と大文字・小文字をそろえる */
const fold = (s: string): string => s.normalize('NFKC').toUpperCase();
const FROM_PROFILE = '（マイページから）';
/** 「事業者（マイページから）」→「事業者」 */
export const baseLabel = (s: string): string => s.replace(/（.*$/, '');

/**
 * 頼みごとの文から、待ち受けることばだけを取り出す
 * （「AIの補助金が出たら教えて」→「AIの補助金」、「待ち受けに、「省エネ」」→「省エネ」）。
 */
export const standPhrase = (q: string): string =>
  String(q)
    .normalize('NFKC')
    .trim()
    .replace(/[。.！!？?\s]+$/, '')
    .replace(/^(待ち受け|ウォッチ)(に|へ)、?/, '')
    .replace(
      /(について|が|を|は|に|も|、)*(新しく)?(出たら|でたら|始まったら|決まったら|きまったら|分かったら|わかったら|進んだら|動いたら|動きがあったら|成立したら|施行されたら|待ち受け|ウォッチして|追って|追いかけて|足して|追加して).*$/,
      ''
    )
    .replace(/^「(.+)」$/, '$1')
    .trim()
    .slice(0, 60);

/**
 * ことばを条件にする。種類・話題・対象・地域を読み取り、どれも読み取れなければ、ことば全体で題をさがす。
 * 対象と地域を言っていないときは、マイページの設定があれば使う（「（マイページから）」と分かるようにする）。
 */
export function readCond(q: string, pf?: { kind: keyof typeof KIND | ''; pref: string }): Condition {
  const t = q.normalize('NFKC').trim().slice(0, 60);
  const up = fold(t);
  const pick = (list: readonly (readonly [RegExp, string])[]): string[] => [...new Set(list.filter(([re]) => re.test(t)).map(([, v]) => v))];
  const kind = pick(KIND_RE);
  const words = TOPICS.filter(w => up.includes(fold(w)));
  const aud = pick(AUD_RE);
  // 「京都」は「東京都」にも含まれるので、北から順に見て最初に合ったものを使う
  const pref = PREFS.find(p => t.includes(p.length > 2 ? p.slice(0, -1) : p));
  const area = pref ? [pref] : pf?.pref ? [pf.pref + FROM_PROFILE] : ['全国'];
  if (!kind.length && !words.length && !aud.length) words.push(t);
  if (!aud.length && pf?.kind) aud.push(KIND[pf.kind] + FROM_PROFILE);
  return { id: condIdOf(t), q: t, kind, words, aud, theme: [], area };
}

/** 保存してよい条件か（地域のほかに、何か1つは条件がある） */
export const isSavable = (c: Condition): boolean => COND_FIELDS.some(k => k !== 'area' && c[k].length > 0);

/** 欄の値を、順番と「（マイページから）」の有無を気にせずにくらべる形にする */
const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const x = [...new Set(a.map(baseLabel))].sort().join('\n');
  const y = [...new Set(b.map(baseLabel))].sort().join('\n');
  return x === y;
};

/**
 * 同じ待ち受け（すでにあれば、足さずにそれを使う）。
 * 入れたことばが同じか、種類・ことば・対象・分野・地域のどれもが同じものだけを同じとみなす
 * （「東京都の省エネの補助金」と「大阪府の省エネの補助金」、「子育ての補助金」と「事業者向けの子育ての補助金」は別のもの）。
 */
export function nearCondition(conds: readonly Condition[], c: Condition): Condition | null {
  return conds.find(s => s.id === c.id || s.q === c.q || COND_FIELDS.every(k => sameSet(s[k], c[k]))) ?? null;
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
   * Jグランツの補助金と同じものとして1件に数えたうえで、その動きが新しく出たことも知らせるために持つ
   */
  news: { title: string; firstSeen: string; ai: boolean } | null;
  /**
   * 人が整えた制度（制度そのものと、制度と同じものとしてまとめたJグランツの補助金・動き）。
   * 受付の状態と、締切より前に済ませる手順の期限（cutoffs）を、締切の札で読むために持つ
   */
  prog: Program | null;
  /** 題が、AIが書いた動きの題か（動きの候補だけ。行と答えに「AI要約」の札を付ける。lib/updates.ts の aiWritten） */
  ai: boolean;
}

export interface WatchIndex {
  /** 待ち受けで照合するもの（受付の終わったJグランツは、照合のときに外す） */
  candidates: readonly Candidate[];
  /**
   * 締切や、変化の行き先を引くための索引（すべての動き・Jグランツ・制度）。
   * 同じ補助金を指すもの（Jグランツの補助金と、そのページへのリンクを持つ制度や動き）は、どのキーからも同じものを引く
   */
  byKey: ReadonlyMap<string, Candidate>;
  /** 動きのIDから、その動きを最初に見つけた日時（ISO）。案件の出来事が新しいかを見るのに使う */
  updateSeen: ReadonlyMap<string, string>;
  /**
   * 題・要約をAIが書いた動きのID（定型の発表も含むすべての動き）。案件の題（同じIDの動きから写す）と、
   * 案件の出来事の文（もとになった動きの題）に札を付けるかを見る（lib/updates.ts の matterAi と同じ決まり）
   */
  aiIds: ReadonlySet<string>;
  /** データの新しさ（「最後に確かめた」） */
  checkedAt: string;
}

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

const UPDATE_KIND: Partial<Record<UpdateItem['type'], string>> = { grant: '補助金・助成金', system: '制度', law: '法律', tax: '税' };

const programKind = (p: Program): string =>
  /補助|助成/.test(p.kind) ? '補助金・助成金' : /給付|手当/.test(p.kind) ? '給付' : p.kind || '制度';

export function buildWatchIndex(src: {
  updates: readonly UpdateItem[];
  jgrants: readonly JGrant[];
  jgrantsAt: string;
  updatesAt: string;
  programs: readonly Program[];
}): WatchIndex {
  const candidates: Candidate[] = [];
  const byKey = new Map<string, Candidate>();
  for (const g of src.jgrants) {
    // 採択のあとの手続き（交付申請・実績報告など）と練習用の窓口は、新しく申し込む公募ではないので、索引に入れない
    // （待ち受けの条件が、新しい補助金として知らせない。lib/jgrants.ts の jgrantPhase、AIのサーバーの jgrantIsCall と同じ決まり）
    if (g.procedure) continue;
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
      urlName: p.link.name || '公式のページ',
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
  const aiIds = new Set<string>();
  for (const u of src.updates) {
    if (u.firstSeen) updateSeen.set(u.id, u.firstSeen);
    const ai = aiWritten(u);
    if (ai) aiIds.add(u.id);
    if (u.noise) continue;
    const own = updateKey(u.id);
    // Jグランツの補助金のページへのリンクを持つ動き（「〜、受付中」）は、その補助金と同じもの
    const jg = own.startsWith('up:') ? (u.links.map(l => jgrantIdOfUrl(l.url)).find(Boolean) ?? null) : null;
    const key = jg ? jgrantKey(jg) : own;
    const first = u.links.find(l => isHttps(l.url));
    const c: Candidate = {
      key,
      src: 'update',
      id: u.id,
      title: u.title,
      kind: UPDATE_KIND[u.type] ?? (u.type === 'budget' ? '予算' : '発表'),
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
      ai
    };
    // Jグランツの補助金（や、同じ補助金の制度）と同じものは、そちらを使う。
    // 人が書いた動きは、新しく出たことを知らせるために、その補助金の側に控える
    const same = byKey.get(key);
    if (same) {
      fillGaps(same, c);
      byKey.set(own, same);
      if (own !== key && u.firstSeen && (!same.news || same.news.firstSeen < u.firstSeen)) same.news = { title: u.title, firstSeen: u.firstSeen, ai };
      continue;
    }
    byKey.set(key, c);
    byKey.set(own, c);
    if (UPDATE_KIND[u.type]) candidates.push(c);
  }
  const checkedAt = [src.updatesAt, src.jgrantsAt].filter(Boolean).sort().pop() ?? '';
  return { candidates, byKey, updateSeen, aiIds, checkedAt };
}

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
}

/**
 * 条件に合うもの。種類を言っていなければ、補助金・制度・Jグランツ・人が整えた制度から（法律と税は、種類を言ったときだけ）。
 * ことばは題で、地域はJグランツの対象地域で（「全国」か、名前を出した都道府県）、
 * 対象は制度の対象で見る（対象を書いていないもの、たとえばJグランツや動きは、対象では外さない）。
 * 並びは新しい順（制度は最後）。
 */
export function hitsOf(cond: Condition, index: WatchIndex, today: string, themeName: (t: ThemeId) => string): Hit[] {
  const kinds = new Set(cond.kind);
  const words = cond.words.map(w => [w, fold(w)] as const);
  const auds = [...new Set(cond.aud.flatMap(audOf))];
  const prefs = cond.area.map(baseLabel).filter(Boolean);
  const wantPref = prefs.filter(p => p !== '全国');
  const out: Hit[] = [];
  for (const c of index.candidates) {
    if (c.src === 'jgrant' && c.end && c.end < today) continue;
    if (kinds.size ? !kinds.has(c.kind) : c.src === 'update' && c.kind !== '補助金・助成金' && c.kind !== '制度') continue;
    const title = fold(c.title);
    const hitWords = words.filter(([, w]) => title.includes(w)).map(([w]) => w);
    const audOk = !!c.aud && c.aud.some(a => auds.includes(a));
    if (auds.length && c.aud && !audOk) continue;
    // 「子育て」のように対象としても読んだことばは、制度の対象がその人たちだけなら、題に無くてもよい（児童手当など）。
    // だれでも使える制度（高額療養費など）は、題にことばが無ければ合わせない
    const byAud = !!c.aud?.length && c.aud.every(a => auds.includes(a)) && words.some(([w]) => cond.aud.some(a => a.includes(w)));
    if (words.length && !hitWords.length && !byAud) continue;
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
    const why = [
      hitWords.length ? '題に' + hitWords.map(w => `「${w}」`).join('') : '',
      auds.length && c.aud ? `対象が「${c.who || c.aud.map(a => AUD[a]).join('・')}」` : '',
      cond.theme.length && c.theme ? `分野が「${themeName(c.theme)}」` : '',
      areaWhy
    ]
      .filter(Boolean)
      .join('、');
    out.push({ c, why: why || `種類が「${c.kind}」` });
  }
  const rank = (c: Candidate): string => (c.src === 'program' ? '' : (c.date ?? ''));
  return out
    .map((h, i) => ({ h, i }))
    .sort((a, b) => {
      const x = rank(a.h.c);
      const y = rank(b.h.c);
      return x < y ? 1 : x > y ? -1 : a.i - b.i;
    })
    .map(x => x.h);
}

/** 日時 a が、日時 b より後か（どちらかが読めなければ false） */
const isLater = (a: string | null | undefined, b: string): boolean => {
  const x = a ? Date.parse(a) : NaN;
  const y = Date.parse(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && x > y;
};

/** Jグランツの補助金の受付開始日が、前回見た日より後で、きょうまでに来ているか */
const startedSince = (c: Candidate, seen: string, today: string): boolean => {
  const seenDay = jstDayOf(seen) ?? '';
  return c.src === 'jgrant' && !!c.start && c.start > seenDay && c.start <= today;
};

/**
 * 前回見たときより後に出てきたか。Jグランツは受付開始日（同じ補助金を指す動きを、前回より後に見つけたときも）、
 * 動きは最初に見つけた日時、制度は同じ補助金を指す動きを見つけた日時で見る
 */
export function isFreshHit(c: Candidate, seen: string, today: string): boolean {
  if (startedSince(c, seen, today)) return true;
  if (c.src === 'update') return isLater(c.firstSeen, seen);
  return isLater(c.news?.firstSeen, seen);
}

/**
 * 案件の出来事が、前回見たときより後に出てきたか。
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
}

/** 締切を引く。データにあればデータの名前と日付を、無ければ控えを使う */
export function deadlineInfo(index: WatchIndex, key: string): { title: string; date: string } | null {
  const c = index.byKey.get(key);
  return c && c.end && parseYmd(c.end) ? { title: c.title, date: c.end } : null;
}

/**
 * 締切の控えを書く（「締切をウォッチ」。state/store.ts）。データの名前と締切を写し、名前が、AIが書いた動きの題なら ai: true。
 * データに締切の無いものは null（足さない）
 */
export function watchedDeadline(index: WatchIndex, key: string): WatchedDeadline | null {
  const info = deadlineInfo(index, key);
  if (!info) return null;
  return { key, title: info.title, date: info.date, ...(index.byKey.get(key)?.ai ? { ai: true } : {}) };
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
  const p = c?.prog ?? null;
  // 手順の期限は、制度の締切と同じ締切の札でだけ読む（制度が無い・受付が終わった・締切を過ぎたものには無い）
  const cut = p ? cutoffOf({ status: p.status, deadline: end, cutoffs: p.cutoffs }, today) : null;
  const step = cut?.next ?? null;
  const endLeft = daysBetween(today, end) ?? 0;
  return {
    key: d.key,
    title: live?.title ?? (d.title || d.key),
    date: step?.date ?? end,
    left: step ? step.left : endLeft,
    end,
    time: p && p.deadline === end ? deadlineTime(p) : '',
    step,
    stepPast: cut?.passed ?? null,
    c,
    // 題をデータから取ったときは、その題の印。控えの題を使うときは、控えの印
    ai: live ? !!c?.ai : !!d.title && !!d.ai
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

/** 締切の日（「12月15日 17時」）。時刻が分からなければ日だけ */
export const endLabel = (d: Pick<DeadlineTile, 'end' | 'time'>, today: string): string => `${dayLabel(d.end, today)}${d.time ? ` ${d.time}` : ''}`;

/**
 * 締切の札を、文の中で言うとき（チャットの答え）。札の組（deadlineRank）、制度の受付の文（statusLine）、変化の一覧と同じ順に読む：
 * 手順の期限を過ぎて締切の前は、まずそのこと（制度の受付の文と同じことば）、次の手順の期限がまだあれば、そのあとに。
 * 手順の期限の前は、その期限を先に（「…は12月4日まで（あと1日）」）。ほかは「12月15日まで（あと12日）」
 */
export function deadlinePhrase(d: DeadlineTile, today: string): string {
  if (d.left >= 0 && d.stepPast)
    return `${cutPastText(d.stepPast)}。すでに依頼した人だけが、${endLabel(d, today)}まで申請できます${d.step ? `。${cutNextText(d.step)}です` : ''}`;
  if (d.left >= 0 && d.step) return `${cutNextText(d.step)}。申請の締切は${endLabel(d, today)}です`;
  return `${endLabel(d, today)}まで（${leftText(d.left)}）`;
}

/* ---------- 変化 ---------- */

export type ChangeKind = 'matter' | 'cond' | 'deadline';

export interface WatchChange {
  /** 現実の1つの出来事を表すキー（同じものを2回数えない） */
  key: string;
  kind: ChangeKind;
  /** いつのことか（YYYY-MM-DD、日が分からない出来事は YYYY-MM） */
  date: string;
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

/** ホームの行の2行目（「締切 ・ 〜」）。of がすでに種類の名前で始まっていれば（「待ち受け「〜」」）、くり返さない */
export const changeMeta = (kind: ChangeKind, of: string): string => (of.startsWith(CHANGE_LABEL[kind]) ? of : `${CHANGE_LABEL[kind]} ・ ${of}`);

/** 出来事の日付が、前回見た日より後か（日の分からない出来事は、月で比べる） */
export function isAfterDay(date: string, seenDay: string): boolean {
  return date.length === 7 ? date > seenDay.slice(0, 7) : date > seenDay;
}

export interface MatterView {
  w: WatchedMatter;
  /** データに見つからないときは null */
  m: Matter | null;
}

export interface CondView {
  cond: Condition;
  hits: Hit[];
  /** 前回見たときより後に出てきたもののキー */
  fresh: ReadonlySet<string>;
}

export interface UpcomingRow {
  /** YYYY-MM-DD。日程が分からないものは null */
  date: string | null;
  text: string;
  of: string;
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
  changes: WatchChange[];
  /** 変化が無いときにホームに出す、これからの締切と節目 */
  upcoming: UpcomingRow[];
}

export interface WatchDeps {
  matterOf: (id: string) => Matter | null;
  themeName: (t: ThemeId) => string;
}

/**
 * いまのウォッチの中身と、前回見たときからの変化をまとめる。
 * 変化として数えるのは：追っている案件の、前回見た日より後の日付の出来事／待ち受けに新しく合ったもの／
 * 前回から締切（締切より前に済ませる手順の期限があれば、その期限）まで14日以内に入ったもの、または前回のあとで手順の期限を過ぎたもの／
 * 段階が進んだ案件（その案件の新しい出来事を数えていないとき）。
 * 現実の1つの出来事は、1回だけ数える（同じ補助金が2つの待ち受けに合っても、案件の出来事でもあっても1件）。
 */
export function summarizeWatch(w: WatchState, index: WatchIndex, deps: WatchDeps, today: string): WatchSummary {
  const seenDay = jstDayOf(w.seen) ?? today;
  const matters = w.matters
    .map(x => ({ w: x, m: deps.matterOf(x.id) }))
    .sort((a, b) => {
      if (!a.m || !b.m) return a.m ? -1 : b.m ? 1 : 0;
      return a.m.updatedAt < b.m.updatedAt ? 1 : a.m.updatedAt > b.m.updatedAt ? -1 : 0;
    });
  const conds: CondView[] = w.conds.map(cond => {
    const hits = hitsOf(cond, index, today, deps.themeName);
    return { cond, hits, fresh: new Set(hits.filter(h => isFreshHit(h.c, w.seen, today)).map(h => h.c.key)) };
  });
  const deadlines = deadlineTiles(w, index, today);

  const changes: WatchChange[] = [];
  const counted = new Set<string>();
  // 行の文に、AIが書いた題（動きの題、それを写した案件の題）が入るときだけ、その題を書く。
  // text：1行目（text）の中の、of：2行目（of）の中の、AIが書いた題（札は、その題のすぐあと）
  const aiOf = (text?: string | false, of?: string | false): { ai?: AiSpot } =>
    text || of ? { ai: { ...(text ? { first: text } : {}), ...(of ? { second: of } : {}) } } : {};
  const matterAiOf = (m: Matter): boolean => index.aiIds.has(m.id);
  const push = (c: WatchChange): void => {
    if (counted.has(c.key)) return;
    counted.add(c.key);
    changes.push(c);
  };
  // 1. 待ち受けに、新しく合ったもの
  for (const cv of conds) {
    for (const h of cv.hits) {
      if (!cv.fresh.has(h.c.key)) continue;
      const started = startedSince(h.c, w.seen, today);
      const news = !started && h.c.src !== 'update' ? h.c.news : null;
      push({
        key: h.c.key,
        kind: 'cond',
        date: (started ? h.c.start : (jstDayOf(h.c.firstSeen ?? h.c.news?.firstSeen) ?? h.c.date)) ?? today,
        text: started ? `「${h.c.title}」の受付が始まりました` : news ? `「${news.title}」が出ました` : `「${h.c.title}」が出ました`,
        of: `待ち受け「${cv.cond.q}」`,
        target: 'ws-' + cv.cond.id,
        ...aiOf(news ? news.ai && news.title : h.c.ai && h.c.title)
      });
    }
  }
  // 2. 追っている案件の、新しい出来事。3. 新しい出来事が無いのに、段階が進んだ案件
  for (const { w: wm, m } of matters) {
    if (!m) continue;
    let fresh = false;
    const mAi = matterAiOf(m);
    m.events.forEach((e, i) => {
      if (!isFreshEvent(e, index, w.seen)) return;
      fresh = true;
      // 出来事の文は、もとになった動きの題（collector の derive/matters.ts）
      const eAi = !!e.updateId && index.aiIds.has(e.updateId);
      push({ key: e.updateId ? canonicalKey(index, updateKey(e.updateId)) : `ev:${m.id}:${i}`, kind: 'matter', date: e.date, text: e.text, of: m.title, target: 'wm-' + m.id, ...aiOf(eAi && e.text, mAi && m.title) });
    });
    if (!fresh && wm.cur >= 0 && m.cur > wm.cur) {
      const last = m.events[m.events.length - 1]?.date;
      push({
        key: 'stage:' + m.id,
        kind: 'matter',
        date: last && last > seenDay ? last : today,
        // 段階の名前として（「公募中」は「公募」。公募・意見募集の、きょうの状態は、案件の札が締切の日付で言う）
        text: `段階が「${matterStepName(m)}」に進みました`,
        of: m.title,
        target: 'wm-' + m.id,
        ...aiOf(false, mAi && m.title)
      });
    }
  }
  // 4. 前回から、動く日（締切か、締切より前に済ませる手順の期限）まで14日以内に入ったもの。
  //    日付は動く日（「12.03 きょうが締切です」と読めるように）。新しい順に並べると、これからの締切は、ほかの変化より上に来る。
  //    前回見たときにはまだだった手順の期限を過ぎたものは、そのこと（「…は12月4日で締め切られました」）を1件にする
  for (const d of deadlines) {
    if (d.left < 0) continue;
    const key = canonicalKey(index, d.key);
    const target = 'wd-' + d.key;
    if (d.stepPast) {
      const was = daysBetween(seenDay, d.stepPast.date);
      if (was != null && was >= 0) push({ key, kind: 'deadline', date: d.stepPast.date, text: cutPastText(d.stepPast), of: d.title, target, ...aiOf(false, d.ai && d.title) });
      continue;
    }
    const before = daysBetween(seenDay, d.date);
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
  const ordered = changes
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.date < b.c.date ? 1 : a.c.date > b.c.date ? -1 : a.i - b.i))
    .map(x => x.c);

  // これからの締切（締切の札と同じ順）。手順の期限を過ぎて締切の前は、締切の日とそのこと（次の手順の期限がまだあれば、そのあとに）。
  // 手順の期限の前は、その期限の日と名前
  const upcoming: UpcomingRow[] = [
    ...deadlines
      .filter(d => d.left >= 0)
      .map((d): UpcomingRow => {
        const target = 'wd-' + d.key;
        if (d.stepPast) {
          const of = d.step ? `${cutPastText(d.stepPast)} ・ ${cutNextText(d.step)}` : cutPastText(d.stepPast);
          return { date: d.end, text: `${d.title}の締切`, of, kind: 'deadline', target, ...aiOf(d.ai && d.title) };
        }
        if (d.step) return { date: d.date, text: `${d.step.what}の期限`, of: `${d.title} ・ ${leftText(d.left)}`, kind: 'deadline', target, ...aiOf(false, d.ai && d.title) };
        return { date: d.date, text: `${d.title}の締切`, of: leftText(d.left), kind: 'deadline', target, ...aiOf(d.ai && d.title) };
      }),
    ...matters.flatMap(({ m }): UpcomingRow[] => {
      if (!m) return [];
      const ai = aiOf(false, matterAiOf(m) && m.title);
      if (m.next) return [{ date: null, text: m.next.what, of: `${m.title} ・ ${m.next.when}`, kind: 'matter', target: 'wm-' + m.id, ...ai }];
      const nx = nextStepName(m);
      if (!nx || !isMoving(m)) return [];
      return [{ date: null, text: `次は「${stepLabel(nx)}」`, of: `${m.title} ・ 時期は、まだ示されていません`, kind: 'matter', target: 'wm-' + m.id, ...ai }];
    })
  ];

  return { seenDay, matters, conds, deadlines, changes: ordered, upcoming };
}

/** 案件が撤回・廃案になったときの説明（次の節目の欄） */
export const stoppedNote = (m: Matter): string | null => {
  const word = stoppedWord(m);
  return word ? `この案件は「${word}」となり、この先の段階には進みません` : null;
};
