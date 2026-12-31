/**
 * 画面のデータを、サイトと同じ場所の data/ から読み込む（ビルドには埋め込まない）。
 * 予算・動き・制度の3つは必須。そのほかは、読めなくても画面を出す（その旨を「このサイトについて」に示す）。
 * 画面を出すのは、必須の3つがそろったとき。そのほかのファイルは、そこから少し（OPTIONAL_GRACE_MS）だけ待つ（ふだんは、そろって1回で描けるように）。
 * それまでに届かなかったものは「まだ届いていない」（waiting）として画面を出し、読み込みはそのまま続ける。
 * 届いたら（読めても、読めなくても）onLate で知らせ、画面がそれを入れて描き直す（1つの遅いファイルが、画面全体を止めないように）。
 * どの読み込みも、決まった時間で終わる（fetchJsonWithin。止まった通信を待ち続けない）。
 * 置かれていないファイル（404、またはデータの代わりにページが返ってきた）も、見に来た人には「読み込めなかった」と同じ（もう一度読み込める）。
 * 収集システムが書きかえるファイルなので、形のおかしい項目は1件ずつ捨てて、画面が止まらないようにする。
 */
import { isAudId, isThemeId, isUpdateType } from '../content.ts';
import files from './files.json';
import type {
  Audience,
  Briefing,
  BudgetFile,
  CalendarEntry,
  Change,
  ChangeFact,
  ChangeStart,
  DietSession,
  DocKind,
  DocLink,
  DocPoint,
  JGrant,
  JGrantsFile,
  Matter,
  MatterEvent,
  MatterNext,
  MattersFile,
  OpenPoint,
  Program,
  ProgramApply,
  ProgramCutoff,
  ProgramHome,
  ProgramRule,
  ProgramShort,
  RunReport,
  SourceLink,
  SourceStatus,
  UpdateItem,
  UpdatesFile
} from '../types.ts';

export interface AppData {
  budget: BudgetFile;
  updates: UpdatesFile;
  programs: Program[];
  briefing: Briefing | null;
  calendar: CalendarEntry[];
  jgrants: JGrantsFile;
  run: RunReport | null;
  /** 案件。ファイルが無いときは items が空 */
  matters: MattersFile;
  /** 読めなかった（必須でない）ファイル */
  missing: MissingFile[];
  /** まだ届いていない（読み込みを続けている）必須でないファイルの path。届いたら、中身か missing に移る */
  waiting: string[];
}

/**
 * 読めなかったわけ。画面は、文ではなく、この値で分ける（文の言い回しが変わっても、出し方が変わらないように）。
 *   failed：通信の失敗、サーバーの断り、時間内に届かなかった。置かれていない（404、またはデータの代わりにページが返ってきた）ときも、これ
 *           （見に来た人には、置かれていないファイルも「読み込めなかった」と同じなので、分けない）
 *   shape ：届いたが、こわれているか、中身の形がちがう
 */
export type LoadFailure = 'failed' | 'shape';

/** 読めなかったファイル。kind で分け、reason は、そのわけの一言（見に来た人にも読める、ふつうの言葉） */
export interface MissingFile {
  path: string;
  kind: LoadFailure;
  reason: string;
}

type DataKey = 'budget' | 'updates' | 'programs' | 'briefing' | 'calendar' | 'jgrants' | 'run' | 'matters';

/** 読み込むファイル（data/ からの相対パス）。scripts/sync-data.mjs と開発サーバーも、同じ一覧を使う */
export const DATA_FILES: Readonly<Record<DataKey, string>> = files;

/** 読めなかったときのエラー。kind が、読めなかったわけ */
export class LoadError extends Error {
  readonly kind: LoadFailure;
  constructor(kind: LoadFailure, message: string) {
    super(message);
    this.name = 'LoadError';
    this.kind = kind;
  }
}

/** 必須のファイルが読めなかったときのエラー */
export class DataLoadError extends Error {
  readonly failures: MissingFile[];
  constructor(failures: MissingFile[]) {
    super('データを読み込めませんでした');
    this.name = 'DataLoadError';
    this.failures = failures;
  }
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strOr = (v: unknown, d: string): string => (isStr(v) ? v : d);

/* ---------- 時間を区切った読み込み（data/lazy.ts と data/runs.ts も、これを使う） ---------- */

/**
 * 1つのファイルを読むときに待つ長さ（ミリ秒）。どの読み込みも、この長さのうちに終わる。
 *   answer ：サーバーが答え始めるまで。答えないサーバーや、つながったまま止まった通信は、ここで切る
 *   silence：中身が届いている途中で、何も届かない長さ。少しずつでも届いていれば、待ち続ける
 *   total  ：全部が届くまでの上限
 */
export interface FetchLimits {
  answer: number;
  silence: number;
  total: number;
}

/**
 * 起動のときに読むファイル（いちばん大きい updates/latest.json が、圧縮して約54KB）。
 * 遅い回線（1.6Mbps・往復150ms）で1秒ほどで届くもの。45秒は、毎秒1.2KBほどしか届かない回線でも読み切れる長さ。
 * 15秒は、GitHub Pages のような置き場所が答え始めるのに、ふつうはかからない長さ（止まった通信を早めに切って、もう一度を出す）
 */
export const BOOT_LIMITS: Readonly<FetchLimits> = { answer: 15_000, silence: 15_000, total: 45_000 };

/**
 * 要るときに読む大きなファイル（支出先の一覧が、圧縮して約560KB）。遅い回線で10秒ほど。
 * 120秒は、毎秒5KBほどしか届かない回線でも読み切れる長さ。止まったとき（answer・silence）は、起動のときと同じ長さで切る
 */
export const LARGE_LIMITS: Readonly<FetchLimits> = { answer: 15_000, silence: 15_000, total: 120_000 };

/**
 * 読めなかったわけの一言（画面に出ることがあるので、見に来た人のことばで書く。ファイルの名前・応答の番号・サーバー・形のような機械の言葉は入れない）。
 * 置かれていない（404・ページが返ってきた）ときも、断られたときと同じ一言（見に来た人には、どちらも「受け取れなかった」）
 */
export const LOAD_TEXT = {
  offline: '通信がつながりませんでした',
  slow: '時間内に届きませんでした',
  refused: 'データを受け取れませんでした',
  broken: 'データが途中で切れているか、こわれていました',
  shape: 'データの中身を読み取れませんでした'
} as const;

const dataUrl = (path: string): string => `${import.meta.env.BASE_URL}data/${path}`;

/* いま読んでいる途中のデータの数（書体を読み始めてよいかを決める。whenDataQuiet） */
let inFlight = 0;
let quietTimer: ReturnType<typeof setTimeout> | undefined;
const quietWaiters: (() => void)[] = [];
/** データの読み込みが、この長さだけ1つもなければ「落ち着いた」とする（続けて読むもののあいだの、すき間を越える長さ） */
export const QUIET_MS = 500;

function armQuiet(): void {
  clearTimeout(quietTimer);
  if (inFlight > 0 || !quietWaiters.length) return;
  quietTimer = setTimeout(() => {
    if (inFlight > 0) return;
    for (const done of quietWaiters.splice(0)) done();
  }, QUIET_MS);
}

/** 読み込み（形の確認まで）を、途中のものとして数える */
export async function tracked<T>(load: () => Promise<T>): Promise<T> {
  inFlight++;
  clearTimeout(quietTimer);
  try {
    return await load();
  } finally {
    inFlight--;
    armQuiet();
  }
}

/**
 * データの読み込みが落ち着いたら（QUIET_MS のあいだ、読んでいる途中のものが1つもなければ）解決する。
 * 書体のように、画面に要るデータと通信を取り合わせたくないものを、あとから読むために使う（main.tsx）
 */
export function whenDataQuiet(): Promise<void> {
  return new Promise(done => {
    quietWaiters.push(done);
    armQuiet();
  });
}

/** 外から止められたら、こちらも止める（AbortSignal.any が無いブラウザーのため） */
function follow(ctl: AbortController, signal: AbortSignal | undefined): () => void {
  if (!signal) return () => undefined;
  if (signal.aborted) {
    ctl.abort();
    return () => undefined;
  }
  const stop = (): void => ctl.abort();
  signal.addEventListener('abort', stop, { once: true });
  return () => signal.removeEventListener('abort', stop);
}

/**
 * data/ の JSON を1つ読む。決まった時間（limits）のうちに終わり、読めなければ LoadError（kind が、わけ）を投げる。
 * signal で止められたときは、止められたこと（AbortError）をそのまま投げる。
 * 中身は少しずつ読み、何かが届くたびに silence の時計を戻す（遅くても届いている通信は切らない）
 */
export async function fetchJsonWithin(path: string, limits: Readonly<FetchLimits>, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<unknown> {
  const ctl = new AbortController();
  const unfollow = follow(ctl, signal);
  let slow = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const cut = (): void => {
    slow = true;
    ctl.abort();
  };
  const wait = (ms: number): void => {
    clearTimeout(idle);
    idle = setTimeout(cut, ms);
  };
  const whole = setTimeout(cut, limits.total);
  // 止めたとき（時間切れ・外から）は、そのわけで投げる
  const stopped = (e: unknown): never => {
    if (signal?.aborted) throw e;
    if (slow) throw new LoadError('failed', LOAD_TEXT.slow);
    throw e;
  };
  try {
    wait(limits.answer);
    let res: Response;
    try {
      res = await fetcher(dataUrl(path), { signal: ctl.signal, cache: 'no-cache' });
    } catch (e) {
      if (ctl.signal.aborted) stopped(e);
      throw new LoadError('failed', LOAD_TEXT.offline);
    }
    // 置かれていない（404）・断られた・データの代わりにページ（HTML）が返ってきた（置かれていないファイルに、サイトの入口のページを返すサーバーがある）。
    // どれも、見に来た人には「読み込めなかった」（もう一度読み込める）
    if (!res.ok) throw new LoadError('failed', LOAD_TEXT.refused);
    if ((res.headers.get('content-type') ?? '').includes('text/html')) throw new LoadError('failed', LOAD_TEXT.refused);
    let text = '';
    try {
      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        // 時間切れで止めたら、読みかけのものも止める
        ctl.signal.addEventListener('abort', () => void reader.cancel().catch(() => undefined), { once: true });
        wait(limits.silence);
        for (;;) {
          const { done, value } = await reader.read();
          if (ctl.signal.aborted) stopped(new DOMException('aborted', 'AbortError'));
          if (done) break;
          wait(limits.silence);
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } else {
        text = await res.text();
      }
    } catch (e) {
      if (e instanceof LoadError) throw e;
      if (ctl.signal.aborted) stopped(e);
      throw new LoadError('failed', LOAD_TEXT.offline);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new LoadError('shape', LOAD_TEXT.broken);
    }
  } finally {
    clearTimeout(idle);
    clearTimeout(whole);
    unfollow();
  }
}

/* ---------- 形の確認 ---------- */

const isNumList = (v: unknown): v is number[] => Array.isArray(v) && v.every(isNum);

/**
 * 正確な金額（億円）を、ファイルの兆円の値（v）の書き方に直す：億円に四捨五入してから、兆円の小数第2位に四捨五入する
 * （yukue/docs/budget-sources.md の決まり）。値は 0.01兆円を1とする整数で返す（小数の誤差でくらべそこなわないため）
 */
export const okuToCentiCho = (oku: number): number => Math.round(Math.round(oku) / 100);

/** 正確な金額の形（今年度と前年度の当初予算、資料のID、資料の中の場所）。今年度の金額は、丸めるとその項目の v になること */
const isExact = (v: unknown, cho: unknown): boolean =>
  isObj(v) &&
  isNum(v.oku) &&
  v.oku >= 0 &&
  isNum(v.okuPrev) &&
  v.okuPrev >= 0 &&
  isStr(v.src) &&
  v.src !== '' &&
  isStr(v.where) &&
  isNum(cho) &&
  okuToCentiCho(v.oku) === Math.round(cho * 100);
/** 正確な金額は無くてもよい（前年度の金額が資料にない内訳など）。あるなら形を確かめる */
const isExactOf = (v: Json): boolean => v.exact === undefined || isExact(v.exact, v.v);

const isNode = (v: unknown): v is Json => isObj(v) && isStr(v.id) && isStr(v.name) && isNum(v.v) && v.v >= 0 && isStr(v.desc) && isExactOf(v);
/** 出典のID（sources の id）。無くてもよいが、あるなら文字列 */
const isSrcRef = (v: unknown): boolean => v === undefined || (isStr(v) && v !== '');
const isDrillItem = (v: unknown): boolean => isNode(v) && (v.cats === undefined || (Array.isArray(v.cats) && v.cats.every(isStr))) && isSrcRef(v.src);
const isUse = (v: unknown): boolean =>
  isNode(v) &&
  isStr(v.theme) &&
  isStr(v.long) &&
  isSrcRef(v.src) &&
  (v.trend === undefined || isNumList(v.trend)) &&
  (v.drill === undefined || (isObj(v.drill) && Array.isArray(v.drill.items) && v.drill.items.every(isDrillItem)));
const isSrc = (v: unknown): boolean =>
  isNode(v) &&
  (v.trend === undefined || isNumList(v.trend)) &&
  (v.alias === undefined || (Array.isArray(v.alias) && v.alias.every(isStr))) &&
  (v.rule === undefined || (isObj(v.rule) && isStr(v.rule.text) && v.rule.text !== '' && isStr(v.rule.src) && v.rule.src !== ''));
const isBudgetSource = (v: unknown): boolean => isObj(v) && isStr(v.id) && v.id !== '' && isStr(v.name) && isHttpsUrl(v.url) && (v.where === undefined || isStr(v.where));

/**
 * 予算のファイルは人が整えるものなので、形がちがえば全体を読み込みの失敗として扱う。
 * 使いみちと内訳が指す出典（src）、正確な金額の出典（exact.src）、使いみちの決まりの出典（rule.src）、予算のいまの出典（fy.lifeSrc）は、すべて sources にあること
 * （画面は、そこから資料の名前・場所・リンクを出す）。正確な金額は、丸めるとファイルの兆円の値になること
 */
export function isBudget(v: unknown): v is BudgetFile {
  if (!isObj(v) || !isObj(v.fy) || !isObj(v.themes)) return false;
  const fy = v.fy;
  if (!isNum(fy.total) || !(fy.total > 0) || !isNum(fy.pop) || !(fy.pop > 0)) return false;
  if (!isStr(fy.label) || !isStr(fy.west) || !isStr(fy.kind) || !isNumList(fy.years) || !isNumList(fy.trend)) return false;
  if (fy.exact !== undefined && !isExact(fy.exact, fy.total)) return false;
  if (fy.lifeSrc !== undefined && !(Array.isArray(fy.lifeSrc) && fy.lifeSrc.every(id => isStr(id) && id !== ''))) return false;
  if (!Object.values(v.themes).every(t => isObj(t) && isStr(t.name) && isStr(t.c))) return false;
  if (!Array.isArray(v.src) || !v.src.length || !v.src.every(isSrc)) return false;
  if (!Array.isArray(v.use) || !v.use.length || !v.use.every(isUse)) return false;
  if (!Array.isArray(v.life) || !v.life.every(x => isObj(x) && isStr(x.k) && isStr(x.d))) return false;
  if (v.sources !== undefined && !(Array.isArray(v.sources) && v.sources.every(isBudgetSource))) return false;
  const known = new Set((Array.isArray(v.sources) ? v.sources : []).map(s => (s as Json).id));
  const exactSrc = (n: Json): unknown => (isObj(n.exact) ? n.exact.src : undefined);
  const refs = [
    exactSrc(fy),
    ...(Array.isArray(fy.lifeSrc) ? fy.lifeSrc : []),
    ...v.src.flatMap(s => [exactSrc(s as Json), isObj((s as Json).rule) ? ((s as Json).rule as Json).src : undefined]),
    ...v.use.flatMap(u => {
      const use = u as Json;
      const items = isObj(use.drill) && Array.isArray(use.drill.items) ? (use.drill.items as Json[]) : [];
      return [use.src, exactSrc(use), ...items.flatMap(i => [i.src, exactSrc(i)])];
    })
  ].filter(isStr);
  if (!refs.every(id => known.has(id))) return false;
  return Array.isArray(v.tiles) && v.tiles.every(x => isObj(x) && isStr(x.label) && isStr(x.value) && isNumList(x.series));
}

function cleanLinks(v: unknown): SourceLink[] {
  if (!Array.isArray(v)) return [];
  const out: SourceLink[] = [];
  for (const l of v) if (isObj(l) && isStr(l.name) && isStr(l.url)) out.push({ name: l.name, url: l.url });
  return out;
}

const DOC_KINDS: Record<DocKind, true> = { pdf: true, sheet: true, csv: true, zip: true, doc: true, slide: true, other: true };
const isHttpsUrl = (v: unknown): v is string => isStr(v) && /^https:\/\/[^\s]+$/.test(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** 暦にある日か（Date.parse は、2月30日を3月2日と読む） */
const onCalendar = (d: string): boolean => {
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d);
};

/**
 * 発表に付いていた資料と、AIが資料から作ったポイント。
 * 資料は https のリンクだけを残す。ポイントは、残った資料のどれか（何番目か）を指し、元の文を持つものだけを残す
 * （資料を捨てて番号がずれても、ポイントが別の資料を指さないように、番号を付け直す）。
 */
export function cleanDocs(docsRaw: unknown, pointsRaw: unknown): { docs?: DocLink[]; points?: DocPoint[] } {
  const docs: DocLink[] = [];
  const renumber = new Map<number, number>();
  if (Array.isArray(docsRaw)) {
    docsRaw.forEach((d, i) => {
      if (docs.length >= 12 || !isObj(d) || !isHttpsUrl(d.url)) return;
      const title = isStr(d.title) && d.title.trim() ? d.title.trim() : d.url.split('/').pop() || d.url;
      const kind = isStr(d.kind) && Object.hasOwn(DOC_KINDS, d.kind) ? (d.kind as DocKind) : 'other';
      renumber.set(i, docs.length);
      docs.push({ title, url: d.url, kind });
    });
  }
  const points: DocPoint[] = [];
  if (Array.isArray(pointsRaw)) {
    for (const p of pointsRaw) {
      if (!isObj(p) || !isStr(p.text) || !p.text.trim() || !isInt(p.doc) || !isStr(p.quote) || !p.quote.trim()) continue;
      const doc = renumber.get(p.doc);
      if (doc == null) continue;
      const page = isInt(p.page) && p.page >= 1 ? p.page : null;
      points.push({ text: p.text.trim(), doc, page, quote: p.quote.trim() });
    }
  }
  return { docs: docs.length ? docs : undefined, points: points.length ? points : undefined };
}

function cleanUpdate(v: unknown): UpdateItem | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.date) || !isStr(v.title) || !isStr(v.type) || !isStr(v.theme)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return null;
  const stage =
    isObj(v.stage) && Array.isArray(v.stage.steps) && v.stage.steps.every(isStr) && v.stage.steps.length > 0 && isNum(v.stage.index)
      ? { steps: v.stage.steps, index: v.stage.index, label: strOr(v.stage.label, '') }
      : undefined;
  const qa = cleanQa(v.qa);
  const { docs, points } = cleanDocs(v.docs, v.points);
  return {
    id: v.id,
    date: v.date,
    // 知らない種類は「発表」、知らない分野は「その他」として出す
    type: isUpdateType(v.type) ? v.type : 'news',
    theme: isThemeId(v.theme) ? v.theme : 'other',
    title: v.title,
    originalTitle: isStr(v.originalTitle) && v.originalTitle ? v.originalTitle : undefined,
    summary: strOr(v.summary, ''),
    ministry: strOr(v.ministry, ''),
    amount: isStr(v.amount) && v.amount ? v.amount : undefined,
    stage,
    deadline: isStr(v.deadline) && /^\d{4}-\d{2}-\d{2}$/.test(v.deadline) ? v.deadline : undefined,
    qa,
    changes: cleanChanges(v.changes),
    links: cleanLinks(v.links),
    sourceId: strOr(v.sourceId, ''),
    firstSeen: strOr(v.firstSeen, ''),
    importance: isNum(v.importance) ? v.importance : 0,
    noise: v.noise === true,
    enriched: v.enriched === 'ai' || v.enriched === 'curated' ? v.enriched : 'rules',
    docs,
    docsChecked: isStr(v.docsChecked) && v.docsChecked ? v.docsChecked : undefined,
    points,
    pointsChecked: isStr(v.pointsChecked) && v.pointsChecked ? v.pointsChecked : undefined
  };
}

function cleanQa(v: unknown): UpdateItem['qa'] {
  return isObj(v) && isStr(v.what) && isStr(v.who) && isStr(v.when) ? { what: v.what, who: v.who, when: v.when } : undefined;
}

const text = (v: unknown): string | undefined => (isStr(v) && v.trim() ? v : undefined);
const ymd = (v: unknown): string | undefined => (isStr(v) && YMD.test(v) && onCalendar(v) ? v : undefined);

/** いつから。日・月・年度・この日まで・日付が無い理由の、どれか1つだけ。2つ以上あるか、どれも読めなければ、無いものとして扱う（画面は、文の「いつから」を出す） */
function cleanStart(v: unknown): ChangeStart | undefined {
  if (!isObj(v)) return undefined;
  const kinds: ChangeStart[] = [
    ...(ymd(v.on) ? [{ on: ymd(v.on), and: ymd(v.and) }] : []),
    ...(isStr(v.month) && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(v.month) ? [{ month: v.month }] : []),
    ...(isInt(v.fy) && v.fy > 2000 && v.fy < 2100 ? [{ fy: v.fy }] : []),
    ...(ymd(v.by) ? [{ by: ymd(v.by) }] : []),
    ...(v.none === '未定' || v.none === '記載なし' ? [{ none: v.none } as ChangeStart] : [])
  ];
  return kinds.length === 1 ? { ...kinds[0], until: ymd(v.until), note: text(v.note) } : undefined;
}

/** 変わること（人が書いた動きだけにある）。名前と、変わったあとが無いもの・確かめた日の読めないものは出さない */
export function cleanChanges(v: unknown): Change[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.flatMap((c): Change[] => {
    if (!isObj(c)) return [];
    const [name, to, checked] = [text(c.name), text(c.to), ymd(c.checked)];
    if (!name || !to || !checked) return [];
    const more = (Array.isArray(c.more) ? c.more : []).flatMap((m): ChangeFact[] => {
      const k = isObj(m) ? text(m.k) : undefined;
      if (!k || !isObj(m)) return [];
      const list = (Array.isArray(m.list) ? m.list : []).flatMap(x => (isObj(x) && text(x.name) && text(x.v) ? [{ name: text(x.name)!, v: text(x.v)! }] : []));
      return list.length ? [{ k, list }] : text(m.v) ? [{ k, v: text(m.v) }] : [];
    });
    const qa = isObj(c.qa) && text(c.qa.what) && text(c.qa.when) ? { what: text(c.qa.what)!, who: text(c.qa.who), when: text(c.qa.when)! } : undefined;
    return [
      { name, aka: cleanTexts(c.aka), who: text(c.who), start: cleanStart(c.start), from: text(c.from), to, label: text(c.label), note: text(c.note), qa, more: more.length ? more : undefined, group: text(c.group), lead: text(c.lead), checked }
    ];
  });
  return out.length ? out : undefined;
}

export function cleanUpdates(v: unknown): UpdatesFile | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items: UpdateItem[] = [];
  const seen = new Set<string>();
  for (const raw of v.items) {
    const u = cleanUpdate(raw);
    if (u && !seen.has(u.id)) {
      seen.add(u.id);
      items.push(u);
    }
  }
  return { generatedAt: strOr(v.generatedAt, ''), items };
}

function cleanApply(v: unknown): ProgramApply | undefined {
  if (!isObj(v) || !Array.isArray(v.needs)) return undefined;
  const needs: ProgramApply['needs'] = [];
  for (const n of v.needs) if (isObj(n) && isStr(n.id) && isStr(n.name)) needs.push({ id: n.id, name: n.name, note: strOr(n.note, '') });
  let draft: ProgramApply['draft'] = null;
  if (isObj(v.draft) && Array.isArray(v.draft.parts)) {
    const parts: { id: string; name: string }[] = [];
    for (const p of v.draft.parts) if (isObj(p) && isStr(p.id) && isStr(p.name)) parts.push({ id: p.id, name: p.name });
    if (parts.length) {
      draft = {
        q1: strOr(v.draft.q1, ''),
        q1ph: strOr(v.draft.q1ph, ''),
        q2: strOr(v.draft.q2, ''),
        q2ph: strOr(v.draft.q2ph, ''),
        parts
      };
    }
  }
  return {
    where: strOr(v.where, ''),
    whereNote: strOr(v.whereNote, ''),
    url: strOr(v.url, ''),
    urlName: isStr(v.urlName) && v.urlName ? v.urlName : undefined,
    needs,
    draft
  };
}

/** 条件が見る設定の項目。pick は選択肢（anyOf で見る）、num は数の入力欄（min・max で見る） */
const RULE_FIELDS: Record<ProgramRule['field'], 'pick' | 'num'> = {
  kids: 'pick',
  koyo: 'pick',
  work: 'pick',
  income: 'pick',
  bform: 'pick',
  aims: 'pick',
  industry: 'pick',
  oform: 'pick',
  staff: 'num',
  years: 'num'
};

/**
 * 設定と見くらべる条件（rules）を読む。1つでも読めない条件があれば null を返し、呼ぶ側はその制度ごと出さない
 * （条件を1つ落としたまま判定すると、合わない人に「対象の可能性が高い」と言ってしまうため）。
 * 見るもの：項目の名前、3つの文、anyOf（文字の並び。数の項目では、空のものだけ）、min・max（数の項目だけ）、otherwise。
 */
function cleanRules(v: unknown): ProgramRule[] | null {
  if (!Array.isArray(v)) return null;
  const out: ProgramRule[] = [];
  for (const r of v) {
    if (!isObj(r) || !isStr(r.field) || !Object.hasOwn(RULE_FIELDS, r.field)) return null;
    if (!isStr(r.yes) || !isStr(r.no) || !isStr(r.ask)) return null;
    const field = r.field as ProgramRule['field'];
    const rule: ProgramRule = { field, yes: r.yes, no: r.no, ask: r.ask };
    const hasMin = r.min !== undefined;
    const hasMax = r.max !== undefined;
    if (r.anyOf !== undefined) {
      if (!Array.isArray(r.anyOf) || !r.anyOf.every(isStr)) return null;
      if (hasMin || hasMax || (RULE_FIELDS[field] === 'num' && r.anyOf.length > 0)) return null;
      rule.anyOf = [...r.anyOf];
    } else {
      if (RULE_FIELDS[field] !== 'num' || (!hasMin && !hasMax)) return null;
      if (hasMin) {
        if (!isNum(r.min)) return null;
        rule.min = r.min;
      }
      if (hasMax) {
        if (!isNum(r.max)) return null;
        rule.max = r.max;
      }
      if (rule.min !== undefined && rule.max !== undefined && rule.min > rule.max) return null;
    }
    if (r.otherwise !== undefined) {
      if (r.otherwise !== 'no' && r.otherwise !== 'later' && r.otherwise !== 'maybe') return null;
      rule.otherwise = r.otherwise;
    }
    out.push(rule);
  }
  return out;
}

/** 文の並び（空の文は捨てる）。並びでなければ undefined */
const cleanTexts = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => isStr(x) && x.trim() !== '') : undefined;

/** 実在する日付（YYYY-MM-DD）か */
const isDay = (v: unknown): v is string => {
  if (!isStr(v) || !YMD.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/**
 * 締切より前に済ませる手順の期限（Program.cutoffs）。1つでも読めなければ null（呼ぶ側で、その制度を出さない）。
 * 読めないもの：並びでない、日付が無い・実在しない、何をするかが空、締切より後
 */
function cleanCutoffs(v: unknown, deadline: string | undefined): ProgramCutoff[] | null {
  if (!Array.isArray(v)) return null;
  const out: ProgramCutoff[] = [];
  for (const c of v) {
    if (!isObj(c) || !isDay(c.date) || !isStr(c.what) || !c.what.trim()) return null;
    if (deadline && c.date > deadline) return null;
    out.push({ date: c.date, what: c.what.trim() });
  }
  return out;
}

/** 一覧の行に出す短い言い方。文字でないもの・空のものは無いことにする（元の文を出す） */
function cleanShort(v: unknown): ProgramShort | undefined {
  if (!isObj(v)) return undefined;
  const out: ProgramShort = {};
  for (const k of ['name', 'amt', 'who', 'when', 'whenText'] as const) {
    const s = v[k];
    if (isStr(s) && s.trim()) out[k] = s.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanProgram(v: unknown): Program | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.name)) return null;
  const aud: Audience[] = [];
  if (Array.isArray(v.aud)) for (const a of v.aud) if (isStr(a) && isAudId(a) && a !== 'all') aud.push(a);
  const link = isObj(v.link) ? { name: strOr(v.link.name, ''), url: strOr(v.link.url, '') } : { name: '', url: '' };
  let rules: ProgramRule[] | undefined;
  if (v.rules !== undefined) {
    const read = cleanRules(v.rules);
    // 条件を読めない制度は、判定をまちがえるより、出さない
    if (!read) return null;
    rules = read;
  }
  const deadline = isStr(v.deadline) && YMD.test(v.deadline) ? v.deadline : undefined;
  let cutoffs: ProgramCutoff[] | undefined;
  if (v.cutoffs !== undefined) {
    const read = cleanCutoffs(v.cutoffs, deadline);
    // 先に済ませる手順の期限を読めない制度は、その期限を落として見せるより、出さない
    if (!read) return null;
    cutoffs = read;
  }
  return {
    id: v.id,
    name: v.name,
    aka: cleanTexts(v.aka),
    nameNote: isStr(v.nameNote) && v.nameNote.trim() ? v.nameNote : undefined,
    kind: strOr(v.kind, ''),
    aud,
    theme: isStr(v.theme) && isThemeId(v.theme) ? v.theme : 'other',
    amt: strOr(v.amt, ''),
    amtNote: strOr(v.amtNote, ''),
    who: strOr(v.who, ''),
    scene: isStr(v.scene) && v.scene.trim() ? v.scene : undefined,
    short: cleanShort(v.short),
    by: strOr(v.by, ''),
    status: v.status === 'open' || v.status === 'soon' || v.status === 'closed' ? v.status : 'always',
    statusText: strOr(v.statusText, ''),
    link,
    apply: cleanApply(v.apply),
    criteria: cleanTexts(v.criteria),
    rules,
    confirm: cleanTexts(v.confirm),
    whenNote: isStr(v.whenNote) && v.whenNote.trim() ? v.whenNote : undefined,
    // 締切のある制度は「締切をウォッチ」できる
    deadline,
    cutoffs,
    // もとにした公式ページ。https のリンクだけを残す
    sources: Array.isArray(v.sources) ? cleanLinks(v.sources).filter(l => isHttpsUrl(l.url)) : undefined,
    checkedAt: isStr(v.checkedAt) && YMD.test(v.checkedAt) ? v.checkedAt : undefined,
    home: cleanProgramHome(v.home)
  };
}

/** ホームに出す組と順。読めないものは、ホームに出さないだけ（制度そのものは残す） */
function cleanProgramHome(v: unknown): ProgramHome | undefined {
  if (!isObj(v) || !isNum(v.o)) return undefined;
  return v.g === 'life' || v.g === 'work' || v.g === 'biz' ? { g: v.g, o: v.o } : undefined;
}

export function cleanPrograms(v: unknown): Program[] | null {
  if (!Array.isArray(v)) return null;
  const out: Program[] = [];
  for (const raw of v) {
    const p = cleanProgram(raw);
    if (p && !out.some(x => x.id === p.id)) out.push(p);
  }
  return out;
}

export function cleanBriefing(v: unknown): Briefing | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items: Briefing['items'] = [];
  for (const it of v.items) if (isObj(it) && isStr(it.id)) items.push({ id: it.id, text: strOr(it.text, '') });
  const method = v.method === 'ai' || v.method === 'curated' ? v.method : 'rules';
  return { date: strOr(v.date, ''), generatedAt: strOr(v.generatedAt, ''), method, items };
}

export function cleanCalendar(v: unknown): CalendarEntry[] | null {
  if (!Array.isArray(v)) return null;
  const out: CalendarEntry[] = [];
  for (const c of v) {
    if (!isObj(c) || !isStr(c.date) || !isStr(c.title)) continue;
    out.push({
      date: c.date,
      when: strOr(c.when, ''),
      title: c.title,
      note: strOr(c.note, ''),
      updateId: isStr(c.updateId) ? c.updateId : undefined
    });
  }
  return out;
}

export function cleanJGrants(v: unknown): JGrantsFile | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items: JGrant[] = [];
  for (const g of v.items) {
    if (!isObj(g) || !isStr(g.id) || !isStr(g.title)) continue;
    items.push({
      id: g.id,
      title: g.title,
      area: strOr(g.area, ''),
      maxAmount: isNum(g.maxAmount) ? g.maxAmount : null,
      start: isStr(g.start) && g.start ? g.start : null,
      end: isStr(g.end) && g.end ? g.end : null,
      employees: isStr(g.employees) && g.employees ? g.employees : null,
      url: strOr(g.url, ''),
      // 新しく申し込めない窓口（採択のあとの手続き・公募の終わった補助金・練習用）の印（収集システムが付ける）。公募として数えない（lib/jgrants.ts の jgrantPhase）
      ...(g.procedure === true ? { procedure: true } : {})
    });
  }
  return { generatedAt: strOr(v.generatedAt, ''), items };
}

/** 0 以上の整数か（件数） */
const isCount = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;

/** 手元にある件数（runs/datasets.json）。件数として読めるものだけを残し、1つもなければ undefined */
function cleanHeld(v: unknown): SourceStatus['held'] {
  if (!isObj(v)) return undefined;
  const held: NonNullable<SourceStatus['held']> = {};
  if (isCount(v.projects)) held.projects = v.projects;
  if (isCount(v.payees)) held.payees = v.payees;
  if (isCount(v.datasets)) held.datasets = v.datasets;
  return Object.keys(held).length ? held : undefined;
}

export function cleanRun(v: unknown): RunReport | null {
  if (!isObj(v) || !Array.isArray(v.sources)) return null;
  const sources: SourceStatus[] = [];
  for (const s of v.sources) {
    if (!isObj(s) || !isStr(s.name)) continue;
    sources.push({
      id: strOr(s.id, s.name),
      name: s.name,
      kind: s.kind === 'rss' || s.kind === 'api' || s.kind === 'file' ? s.kind : 'html',
      url: strOr(s.url, ''),
      ok: s.ok === true,
      fetched: isNum(s.fetched) ? s.fetched : 0,
      added: isNum(s.added) ? s.added : 0,
      unchanged: s.unchanged === true ? true : undefined,
      error: isStr(s.error) && s.error ? s.error : undefined,
      ms: isNum(s.ms) ? s.ms : 0,
      checkedAt: isStr(s.checkedAt) && s.checkedAt ? s.checkedAt : undefined,
      failures: isNum(s.failures) && s.failures > 0 ? s.failures : undefined,
      lastOk: isStr(s.lastOk) && s.lastOk ? s.lastOk : undefined,
      refresh: s.refresh === 'manual' ? 'manual' : undefined,
      routine: s.routine === true ? true : undefined,
      held: cleanHeld(s.held)
    });
  }
  const t = isObj(v.totals) ? v.totals : {};
  return {
    startedAt: strOr(v.startedAt, ''),
    finishedAt: strOr(v.finishedAt, ''),
    sources,
    totals: { fetched: isNum(t.fetched) ? t.fetched : 0, added: isNum(t.added) ? t.added : 0, items: isNum(t.items) ? t.items : 0 }
  };
}

/* ---------- 案件（matters.json） ---------- */

const MATTER_TYPES: Record<Matter['type'], true> = { law: true, budget: true, tax: true, system: true, grant: true };
const EVENT_DATE = /^\d{4}-\d{2}(-\d{2})?$/;
const optStr = (v: unknown): string | undefined => (isStr(v) && v.trim() ? v : undefined);
const clampStep = (v: unknown, n: number, d: number): number => (isNum(v) ? Math.min(n - 1, Math.max(0, Math.round(v))) : d);

function cleanOpenPoint(v: unknown, n: number, cur: number): OpenPoint | null {
  if (!isObj(v) || !isStr(v.q) || !v.q.trim()) return null;
  if (v.basis !== 'said' && v.basis !== 'silent') return null;
  return {
    q: v.q.trim(),
    s: isStr(v.s) && v.s.trim() ? v.s.trim() : v.q.trim(),
    at: clampStep(v.at, n, Math.min(n - 1, cur + 1)),
    basis: v.basis,
    quote: optStr(v.quote),
    due: optStr(v.due),
    by: v.by === 'curated' ? 'curated' : 'ai'
  };
}

function cleanMatter(v: unknown): Matter | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.title) || !v.title.trim()) return null;
  if (!Array.isArray(v.steps) || !v.steps.length || !v.steps.every(isStr) || !isNum(v.cur)) return null;
  const steps: string[] = v.steps;
  const n = steps.length;
  const cur = clampStep(v.cur, n, 0);
  const events: MatterEvent[] = [];
  if (Array.isArray(v.events)) {
    for (const e of v.events) {
      if (!isObj(e) || !isStr(e.date) || !EVENT_DATE.test(e.date) || !isStr(e.text) || !e.text.trim()) continue;
      const links = cleanLinks(e.links);
      events.push({
        date: e.date,
        at: clampStep(e.at, n, cur),
        text: e.text.trim(),
        updateId: optStr(e.updateId),
        links: links.length ? links : undefined
      });
    }
  }
  // 古い順に並べ直す（同じ日付は、もとの順）
  const sorted = events.map((e, i) => ({ e, i })).sort((a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i));
  const open = Array.isArray(v.open)
    ? v.open.map(o => cleanOpenPoint(o, n, cur)).filter((o): o is OpenPoint => o !== null)
    : undefined;
  let next: MatterNext | undefined;
  if (isObj(v.next) && isStr(v.next.what) && v.next.what.trim() && isStr(v.next.when)) {
    const until = isStr(v.next.until) && YMD.test(v.next.until) ? v.next.until : undefined;
    next = { at: clampStep(v.next.at, n, Math.min(n - 1, cur + 1)), when: v.next.when, until, s: optStr(v.next.s), what: v.next.what.trim(), note: optStr(v.next.note) };
  }
  const latest = sorted[sorted.length - 1]?.e.date ?? '';
  return {
    id: v.id,
    title: v.title.trim(),
    type: isStr(v.type) && Object.hasOwn(MATTER_TYPES, v.type) ? (v.type as Matter['type']) : 'system',
    theme: isStr(v.theme) && isThemeId(v.theme) ? v.theme : 'other',
    steps,
    cur,
    amount: optStr(v.amount),
    summary: optStr(v.summary),
    qa: cleanQa(v.qa),
    events: sorted.map(x => x.e),
    open,
    next,
    links: cleanLinks(v.links),
    updateIds: Array.isArray(v.updateIds) ? [...new Set(v.updateIds.filter((x): x is string => isStr(x) && !!x))] : [],
    origin: v.origin === 'bill' ? 'bill' : 'curated',
    top: v.top === true ? true : undefined,
    updatedAt: isStr(v.updatedAt) && YMD.test(v.updatedAt) ? v.updatedAt : latest,
    // 審議が止まった法案の、公式の審議状況のことば（収集システムが付ける。無ければ、国会の議案の案件にかぎり、画面は出来事の文から読む：lib/updates.ts の matterStop）
    stop: optStr(v.stop)?.trim()
  };
}

const SESSION_KINDS = ['常会', '臨時会', '特別会'] as const;

/** 国会の会期。新しいものから。番号と日付が読めないものは捨てる（種類は、読めなければ、その印だけを捨てる） */
function cleanSessions(v: unknown): DietSession[] {
  if (!Array.isArray(v)) return [];
  const out = v.flatMap((s): DietSession[] => {
    if (!isObj(s) || !isInt(s.no)) return [];
    const [from, to] = [ymd(s.from), ymd(s.to)];
    const kind = SESSION_KINDS.find(k => k === s.kind);
    return from && to && from <= to ? [{ no: s.no, ...(kind ? { kind } : {}), from, to }] : [];
  });
  return out.sort((a, b) => b.no - a.no);
}

export function cleanMatters(v: unknown): MattersFile | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items: Matter[] = [];
  const seen = new Set<string>();
  for (const raw of v.items) {
    const m = cleanMatter(raw);
    if (m && !seen.has(m.id)) {
      seen.add(m.id);
      items.push(m);
    }
  }
  const sessions = cleanSessions(v.sessions);
  return { generatedAt: strOr(v.generatedAt, ''), ...(sessions.length ? { sessions } : {}), items };
}

/* ---------- 読み込み ---------- */

/** 必須でないファイル（起動のときに読むが、読めなくても画面は出る） */
export type OptionalKey = 'briefing' | 'calendar' | 'jgrants' | 'run' | 'matters';
export const OPTIONAL_KEYS: readonly OptionalKey[] = ['briefing', 'calendar', 'jgrants', 'run', 'matters'];

/** 必須でないファイルの、読めたときの中身 */
interface Loaded {
  briefing: Briefing;
  calendar: CalendarEntry[];
  jgrants: JGrantsFile;
  run: RunReport;
  matters: MattersFile;
}

const OPTIONAL_CLEAN: { [K in OptionalKey]: (v: unknown) => Loaded[K] | null } = {
  briefing: cleanBriefing,
  calendar: cleanCalendar,
  jgrants: cleanJGrants,
  run: cleanRun,
  matters: cleanMatters
};

/** 読めなかった・まだ届いていないときの中身（画面は、中身ではなく fileStatus で、そのことを言う） */
const EMPTY: Readonly<Pick<AppData, OptionalKey>> = {
  briefing: null,
  calendar: [],
  jgrants: { generatedAt: '', items: [] },
  run: null,
  matters: { generatedAt: '', items: [] }
};

/** 必須でないファイル1つを読んだ結果。読めたら中身、読めなければ、そのわけ */
export type Landing =
  | { [K in OptionalKey]: { key: K; ok: true; value: Loaded[K] } }[OptionalKey]
  | { key: OptionalKey; ok: false; kind: LoadFailure; reason: string };

/**
 * 必須でないファイルを1つ読む（起動のときと、「もう一度読み込む」）。起動のときと同じ長さ（BOOT_LIMITS）で終わり、
 * 読めなければ LoadError（kind が、わけ。中身の形がちがえば shape）を投げる。読んでいる途中のものとして数える（tracked）
 */
export function fetchOptional<K extends OptionalKey>(key: K, signal?: AbortSignal, fetcher?: typeof fetch, limits: Readonly<FetchLimits> = BOOT_LIMITS): Promise<Loaded[K]> {
  return tracked(async () => {
    const value = OPTIONAL_CLEAN[key](await fetchJsonWithin(DATA_FILES[key], limits, signal, fetcher));
    if (value == null) throw new LoadError('shape', LOAD_TEXT.shape);
    return value;
  });
}

/** fetchOptional の結果を、データに入れる形（Landing）にする。signal で止めたときだけは、止めたことを投げる */
export async function readOptional(key: OptionalKey, signal?: AbortSignal, fetcher?: typeof fetch, limits?: Readonly<FetchLimits>): Promise<Landing> {
  try {
    const value = await fetchOptional(key, signal, fetcher, limits);
    return { key, ok: true, value } as Landing;
  } catch (e) {
    if (signal?.aborted) throw e;
    if (e instanceof LoadError) return { key, ok: false, kind: e.kind, reason: e.message };
    return { key, ok: false, kind: 'failed', reason: LOAD_TEXT.offline };
  }
}

const put = <K extends OptionalKey>(d: AppData, key: K, value: AppData[K]): AppData => ({ ...d, [key]: value });

/**
 * 届いたファイルを、データに入れる（もとのデータは変えずに、新しいデータを返す）。読めたものは中身に、読めなかったものは missing に。
 * どちらも waiting から外す。案件のファイルも、ほかと同じ（読めなければ、案件を「見つからない」とは言わずに、読み込めなかったと出す）
 */
export function landFile(data: AppData, l: Landing): AppData {
  const path = DATA_FILES[l.key];
  const next: AppData = { ...data, waiting: data.waiting.filter(p => p !== path), missing: data.missing.filter(m => m.path !== path) };
  if (l.ok) return put(next, l.key, l.value as AppData[typeof l.key]);
  return put({ ...next, missing: [...next.missing, { path, kind: l.kind, reason: l.reason }] }, l.key, EMPTY[l.key]);
}

/** 読み直しを始めたファイルを、「まだ届いていない」にもどす（読めなかったことは、いったん外す） */
export function waitFile(data: AppData, key: OptionalKey): AppData {
  const path = DATA_FILES[key];
  return { ...data, waiting: [...data.waiting.filter(p => p !== path), path], missing: data.missing.filter(m => m.path !== path) };
}

/**
 * 必須でないファイル1つの、いま。
 *   ready  ：読めた
 *   waiting：まだ届いていない（読み込みを続けている）
 *   missing：読めなかった（file.kind が、わけ）。置かれていない（404）ときも、これ（動きから代わりを組み立てない）
 */
export type FileStatus = { state: 'ready' } | { state: 'waiting' } | { state: 'missing'; file: MissingFile };

export function fileStatus(data: Pick<AppData, 'missing' | 'waiting'>, key: OptionalKey): FileStatus {
  const path = DATA_FILES[key];
  if (data.waiting.includes(path)) return { state: 'waiting' };
  const file = data.missing.find(m => m.path === path);
  return file ? { state: 'missing', file } : { state: 'ready' };
}

/** 必須の3つがそろってから、そのほかのファイルを待つ長さ。ふだんは、この間にそろい、画面を1回で描ける */
export const OPTIONAL_GRACE_MS = 1000;

export interface LoadOptions {
  /** 1つのファイルを待つ長さ（ふだんは BOOT_LIMITS） */
  limits?: Readonly<FetchLimits>;
  /** 必須の3つがそろってから、そのほかを待つ長さ（ふだんは OPTIONAL_GRACE_MS） */
  grace?: number;
  /** 画面を出したあとに届いた（読めた・読めなかった）必須でないファイル。waiting にあったものだけ、1回ずつ */
  onLate?: (l: Landing) => void;
  /** テスト用：通信の代わり */
  fetcher?: typeof fetch;
}

/**
 * 起動のときのデータを読む。必須の3つ（予算・動き・制度）がそろったら、そのほかは grace だけ待って先に進む。
 * 待っても届かなかったものは waiting に入れ、読み込みは続ける（それぞれ、決まった時間で終わる）。届いたら onLate で知らせる。
 * 必須のものが読めなければ、そのほかを止めて DataLoadError を投げる。signal で止めたときは、止めたことを投げる（そのほかも止まる）
 */
export async function loadData(signal?: AbortSignal, opt: LoadOptions = {}): Promise<AppData> {
  const limits = opt.limits ?? BOOT_LIMITS;
  const grace = opt.grace ?? OPTIONAL_GRACE_MS;
  type Outcome<T> = { ok: true; value: T } | { ok: false; kind: LoadFailure; reason: string };
  async function read<T>(path: string, clean: (v: unknown) => T | null): Promise<Outcome<T>> {
    try {
      const value = clean(await fetchJsonWithin(path, limits, signal, opt.fetcher));
      return value == null ? { ok: false, kind: 'shape', reason: LOAD_TEXT.shape } : { ok: true, value };
    } catch (e) {
      if (signal?.aborted) throw e;
      if (e instanceof LoadError) return { ok: false, kind: e.kind, reason: e.message };
      return { ok: false, kind: 'failed', reason: LOAD_TEXT.offline };
    }
  }

  // そのほかのファイルは、必須のものとは別に止められるようにしておく（必須のものが読めなかったとき）
  const rest = new AbortController();
  const unfollow = follow(rest, signal);
  // 起動までに届いたもの
  const landed = new Map<OptionalKey, Landing>();
  const reads = OPTIONAL_KEYS.map(key =>
    readOptional(key, rest.signal, opt.fetcher, limits).then(l => {
      landed.set(key, l);
      return l;
    })
  );
  // 止めたときに、受け取る人のいない失敗が残らないように
  for (const r of reads) r.catch(() => undefined);
  try {
    const data = await tracked(async () => {
      // 必須のもの（3つとも、時間を区切って待つ）。読めなかったものがあれば、そのほかは止め、読めなかったものをすべて知らせる
      const [budget, updates, programs] = await Promise.all([
        read(DATA_FILES.budget, v => (isBudget(v) ? v : null)),
        read(DATA_FILES.updates, cleanUpdates),
        read(DATA_FILES.programs, cleanPrograms)
      ]);
      const failures: MissingFile[] = [];
      if (!budget.ok) failures.push({ path: DATA_FILES.budget, kind: budget.kind, reason: budget.reason });
      if (!updates.ok) failures.push({ path: DATA_FILES.updates, kind: updates.kind, reason: updates.reason });
      if (!programs.ok) failures.push({ path: DATA_FILES.programs, kind: programs.kind, reason: programs.reason });
      if (!budget.ok || !updates.ok || !programs.ok) {
        rest.abort();
        throw new DataLoadError(failures);
      }
      // そのほかを、grace だけ待つ（そろえば、すぐ）
      let late: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.allSettled(reads), new Promise(r => (late = setTimeout(r, grace)))]);
      clearTimeout(late);
      let out: AppData = {
        budget: budget.value,
        updates: updates.value,
        programs: programs.value,
        ...EMPTY,
        missing: [],
        waiting: OPTIONAL_KEYS.map(k => DATA_FILES[k])
      };
      for (const key of OPTIONAL_KEYS) {
        const l = landed.get(key);
        if (l) out = landFile(out, l);
      }
      return out;
    });
    // まだ届いていないものは、届いたら知らせる（止めたときは知らせない）
    reads.forEach((r, i) => {
      const key = OPTIONAL_KEYS[i];
      if (!key || !data.waiting.includes(DATA_FILES[key])) return;
      r.then(
        l => {
          if (!signal?.aborted) opt.onLate?.(l);
        },
        () => undefined
      );
    });
    return data;
  } finally {
    // 起動のあとも読み続けるものがあるので、外から止めたら、それも止まるようにしておく（読み終われば外す）
    void Promise.allSettled(reads).then(unfollow);
  }
}
