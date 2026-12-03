/**
 * 画面のデータを、サイトと同じ場所の data/ から読み込む（ビルドには埋め込まない）。
 * 予算・動き・制度の3つは必須。そのほかは、読めなくても画面を出す（その旨を「このサイトについて」に示す）。
 * 案件（matters.json）は、まだ無いこともあるファイル。無いときは知らせずに、動きから案件を組み立てる。
 * 収集システムが書きかえるファイルなので、形のおかしい項目は1件ずつ捨てて、画面が止まらないようにする。
 */
import { isAudId, isThemeId, isUpdateType } from '../content.ts';
import files from './files.json';
import type {
  Audience,
  Briefing,
  BudgetFile,
  CalendarEntry,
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
  ProgramRule,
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
  missing: { path: string; reason: string }[];
}

type DataKey = 'budget' | 'updates' | 'programs' | 'briefing' | 'calendar' | 'jgrants' | 'run' | 'matters';

/** 読み込むファイル（data/ からの相対パス）。scripts/sync-data.mjs と開発サーバーも、同じ一覧を使う */
export const DATA_FILES: Readonly<Record<DataKey, string>> = files;

/** ファイルが置かれていない（404、またはJSONの代わりにページが返ってきた） */
class AbsentError extends Error {}

/** 必須のファイルが読めなかったときのエラー */
export class DataLoadError extends Error {
  readonly failures: { path: string; reason: string }[];
  constructor(failures: { path: string; reason: string }[]) {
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

const dataUrl = (path: string): string => `${import.meta.env.BASE_URL}data/${path}`;

async function fetchJson(path: string, signal?: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(dataUrl(path), { signal, cache: 'no-cache' });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error('サーバーにつながりませんでした');
  }
  if (res.status === 404) throw new AbsentError(`サーバーの応答が ${res.status} でした`);
  if (!res.ok) throw new Error(`サーバーの応答が ${res.status} でした`);
  // 置かれていないファイルに、サイトの入口のページ（HTML）を返すサーバーがある
  if ((res.headers.get('content-type') ?? '').includes('text/html')) throw new AbsentError('ファイルが見つかりませんでした');
  try {
    return (await res.json()) as unknown;
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error('JSON として読めませんでした');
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
  isNode(v) && (v.trend === undefined || isNumList(v.trend)) && (v.alias === undefined || (Array.isArray(v.alias) && v.alias.every(isStr)));
const isBudgetSource = (v: unknown): boolean => isObj(v) && isStr(v.id) && v.id !== '' && isStr(v.name) && isHttpsUrl(v.url) && (v.where === undefined || isStr(v.where));

/**
 * 予算のファイルは人が整えるものなので、形がちがえば全体を読み込みの失敗として扱う。
 * 使いみちと内訳が指す出典（src）、正確な金額の出典（exact.src）、予算のいまの出典（fy.lifeSrc）は、すべて sources にあること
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
    ...v.src.map(s => exactSrc(s as Json)),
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
    kind: strOr(v.kind, ''),
    aud,
    theme: isStr(v.theme) && isThemeId(v.theme) ? v.theme : 'other',
    amt: strOr(v.amt, ''),
    amtNote: strOr(v.amtNote, ''),
    who: strOr(v.who, ''),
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
    checkedAt: isStr(v.checkedAt) && YMD.test(v.checkedAt) ? v.checkedAt : undefined
  };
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
      url: strOr(g.url, '')
    });
  }
  return { generatedAt: strOr(v.generatedAt, ''), items };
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
      lastOk: isStr(s.lastOk) && s.lastOk ? s.lastOk : undefined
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
    next = { at: clampStep(v.next.at, n, Math.min(n - 1, cur + 1)), when: v.next.when, s: optStr(v.next.s), what: v.next.what.trim(), note: optStr(v.next.note) };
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
    updatedAt: isStr(v.updatedAt) && YMD.test(v.updatedAt) ? v.updatedAt : latest
  };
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
  return { generatedAt: strOr(v.generatedAt, ''), items };
}

const BAD_SHAPE = '中身の形が、想定とちがいます';

/* ---------- 読み込み ---------- */

export async function loadData(signal?: AbortSignal): Promise<AppData> {
  type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string; absent: boolean };
  async function read<T>(path: string, clean: (v: unknown) => T | null): Promise<Outcome<T>> {
    try {
      const value = clean(await fetchJson(path, signal));
      return value == null ? { ok: false, reason: BAD_SHAPE, absent: false } : { ok: true, value };
    } catch (e) {
      if (signal?.aborted) throw e;
      return { ok: false, reason: e instanceof Error ? e.message : String(e), absent: e instanceof AbsentError };
    }
  }

  const [budget, updates, programs, briefing, calendar, jgrants, run, matters] = await Promise.all([
    read(DATA_FILES.budget, v => (isBudget(v) ? v : null)),
    read(DATA_FILES.updates, cleanUpdates),
    read(DATA_FILES.programs, cleanPrograms),
    read(DATA_FILES.briefing, cleanBriefing),
    read(DATA_FILES.calendar, cleanCalendar),
    read(DATA_FILES.jgrants, cleanJGrants),
    read(DATA_FILES.run, cleanRun),
    read(DATA_FILES.matters, cleanMatters)
  ]);

  const failures: { path: string; reason: string }[] = [];
  if (!budget.ok) failures.push({ path: DATA_FILES.budget, reason: budget.reason });
  if (!updates.ok) failures.push({ path: DATA_FILES.updates, reason: updates.reason });
  if (!programs.ok) failures.push({ path: DATA_FILES.programs, reason: programs.reason });
  if (!budget.ok || !updates.ok || !programs.ok) throw new DataLoadError(failures);

  const missing: { path: string; reason: string }[] = [];
  if (!briefing.ok) missing.push({ path: DATA_FILES.briefing, reason: briefing.reason });
  if (!calendar.ok) missing.push({ path: DATA_FILES.calendar, reason: calendar.reason });
  if (!jgrants.ok) missing.push({ path: DATA_FILES.jgrants, reason: jgrants.reason });
  if (!run.ok) missing.push({ path: DATA_FILES.run, reason: run.reason });
  // 案件のファイルは、まだ作られていないことがある。置かれていないだけなら知らせない
  if (!matters.ok && !matters.absent) missing.push({ path: DATA_FILES.matters, reason: matters.reason });

  return {
    budget: budget.value,
    updates: updates.value,
    programs: programs.value,
    briefing: briefing.ok ? briefing.value : null,
    calendar: calendar.ok ? calendar.value : [],
    jgrants: jgrants.ok ? jgrants.value : { generatedAt: '', items: [] },
    run: run.ok ? run.value : null,
    matters: matters.ok ? matters.value : { generatedAt: '', items: [] },
    missing
  };
}
