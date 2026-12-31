import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type {
  Briefing,
  BudgetSource,
  CalendarEntry,
  CatalogItem,
  DietSession,
  Change,
  DocLink,
  DocPoint,
  DrillItem,
  FlowSource,
  FlowUse,
  JGrant,
  Matter,
  RsCorp,
  RsProject,
  RsProjectLite,
  RunReport,
  SourceLink,
  Theme,
  ThemeId,
  UpdateItem,
  UpdateType
} from '../../shared/types.ts';
import { holdsWord } from '../../shared/spellings.ts';
import { field, isHttps, norm, wordForms, YMD_RE, type Field } from './text.ts';

/**
 * yukue/data の読み込み。
 * - ファイルは、使うときに読み、更新日時（mtime）が変わっていたら読み直す（確かめるのは数秒に1回まで）
 * - 形の合わない項目は1件ずつ捨てる。ファイルがない・壊れているときは null（壊れたときは前に読めた内容を使い続ける）
 * - 大きい任意のファイル（事業の詳しいデータ・支出先・目録）は、はじめて使うときに読む
 * - 読んだときに、検索用の索引もいっしょに作る
 */

/* ---------- 形の確かめ ---------- */

const THEME_IDS = ['social', 'debt', 'local', 'defense', 'infra', 'edu', 'industry', 'other', 'whole'] as const satisfies readonly ThemeId[];
const UPDATE_TYPES = ['law', 'budget', 'tax', 'system', 'grant', 'news'] as const satisfies readonly UpdateType[];
const AUDIENCES = ['family', 'person', 'biz', 'npo', 'local'] as const;

const Ymd = z.string().regex(YMD_RE);
/** 日が分からないときの YYYY-MM も許す */
const YmdOrYm = z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/);
const optStr = z.string().optional().catch(undefined);
const optNum = z.number().nullable().catch(null);
const ThemeS = z.enum(THEME_IDS).catch('other');

/** https のリンクだけを残す */
function safeLinks(v: unknown): SourceLink[] {
  if (!Array.isArray(v)) return [];
  const out: SourceLink[] = [];
  for (const l of v) {
    if (l && typeof l === 'object' && isHttps((l as SourceLink).url)) {
      const name = typeof (l as SourceLink).name === 'string' ? (l as SourceLink).name : '';
      out.push({ name: name || (l as SourceLink).url, url: (l as SourceLink).url });
    }
  }
  return out;
}
const Links = z.unknown().transform(safeLinks);
const Link = z.object({ name: z.string().catch(''), url: z.string().refine(isHttps) }).transform(l => ({ name: l.name || l.url, url: l.url }));
const HttpsOrNull = z.string().refine(isHttps).nullable().catch(null);

const Stage = z.object({ steps: z.array(z.string()).min(1), index: z.number().int().min(0), label: z.string().catch('') }).refine(s => s.index < s.steps.length);
const Qa = z.object({ what: z.string(), who: z.string(), when: z.string() });
const Doc = z.object({ title: z.string().catch(''), url: z.string().refine(isHttps), kind: z.enum(['pdf', 'sheet', 'csv', 'zip', 'doc', 'slide', 'other']).catch('other') });
/** 法律や案で変わること（動きの changes）。始まる日の書き方は shared/types.ts の ChangeStart */
const optYmd = Ymd.optional().catch(undefined);
const ChangeStartS = z.object({
  on: optYmd,
  and: optYmd,
  month: z.string().regex(/^\d{4}-\d{2}$/).optional().catch(undefined),
  fy: z.number().int().optional().catch(undefined),
  by: optYmd,
  none: z.enum(['未定', '記載なし']).optional().catch(undefined),
  until: optYmd,
  note: optStr
});
const ChangeFactS = z.object({ k: z.string().min(1), v: optStr, list: z.array(z.object({ name: z.string(), v: z.string() })).optional().catch(undefined) });
const ChangeS = z.object({
  name: z.string().min(1),
  aka: z.array(z.string()).optional().catch(undefined),
  who: optStr,
  start: ChangeStartS.optional().catch(undefined),
  from: optStr,
  to: z.string().min(1),
  label: optStr,
  note: optStr,
  qa: z.object({ what: z.string(), who: optStr, when: z.string() }).optional().catch(undefined),
  more: z.array(z.unknown()).optional().catch(undefined).transform(v => (v ? v.flatMap(f => { const r = ChangeFactS.safeParse(f); return r.success ? [r.data] : []; }) : undefined)),
  group: optStr,
  lead: optStr,
  checked: z.string().catch('')
});
const Point = z.object({ text: z.string().min(1), doc: z.number().int().min(0), page: z.number().int().nullable().catch(null), quote: z.string().catch('') });

/** 形の合わない項目を1件ずつ捨てて、並びを返す */
function each<T>(arr: unknown, schema: z.ZodType<T>, what: string, log: (m: string) => void): T[] {
  if (!Array.isArray(arr)) return [];
  const out: T[] = [];
  let bad = 0;
  for (const x of arr) {
    const r = schema.safeParse(x);
    if (r.success) out.push(r.data);
    else bad++;
  }
  if (bad) log(`${what}：形の合わない項目を${bad}件とばしました`);
  return out;
}

const UpdateS = z.object({
  id: z.string().min(1),
  date: Ymd,
  type: z.enum(UPDATE_TYPES).catch('news'),
  theme: ThemeS,
  title: z.string().min(1),
  originalTitle: optStr,
  summary: z.string().catch(''),
  ministry: z.string().catch(''),
  amount: optStr,
  stage: Stage.optional().catch(undefined),
  deadline: Ymd.optional().catch(undefined),
  qa: Qa.optional().catch(undefined),
  changes: z.array(z.unknown()).optional().catch(undefined).transform(v => (v ? v.flatMap(c => { const r = ChangeS.safeParse(c); return r.success ? [r.data as Change] : []; }) : undefined)),
  links: Links,
  sourceId: z.string().catch(''),
  firstSeen: z.string().catch(''),
  importance: z.number().catch(0),
  noise: z.boolean().optional().catch(undefined),
  enriched: z.enum(['curated', 'ai', 'rules']).catch('rules'),
  docs: z.array(z.unknown()).optional().catch(undefined).transform(v => (v ? v.flatMap(d => { const r = Doc.safeParse(d); return r.success ? [r.data as DocLink] : []; }) : undefined)),
  docsChecked: optStr,
  points: z.array(z.unknown()).optional().catch(undefined).transform(v => (v ? v.flatMap(p => { const r = Point.safeParse(p); return r.success ? [r.data as DocPoint] : []; }) : undefined)),
  pointsChecked: optStr
});

const MatterEventS = z.object({ date: YmdOrYm, at: z.number().int().min(0), text: z.string().min(1), updateId: optStr, links: Links.optional() });
const OpenPointS = z.object({
  q: z.string().min(1),
  s: z.string().catch(''),
  at: z.number().int().min(0),
  basis: z.enum(['said', 'silent']),
  quote: optStr,
  due: optStr,
  by: z.enum(['curated', 'ai']).catch('curated')
});
const MatterS = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  type: z.enum(['law', 'budget', 'tax', 'system', 'grant']),
  theme: ThemeS,
  steps: z.array(z.string()).min(1),
  cur: z.number().int().min(0),
  // 審議が止まった法案の、一覧の審議状況のことば（収集システムが付ける印）。法案の動きが一覧から外れたあとも、これで止まったと読む
  stop: optStr,
  amount: optStr,
  summary: optStr,
  qa: Qa.optional().catch(undefined),
  events: z.array(z.unknown()).catch([]).transform(v => v.flatMap(e => { const r = MatterEventS.safeParse(e); return r.success ? [r.data] : []; })),
  open: z.array(z.unknown()).optional().catch(undefined).transform(v => (v ? v.flatMap(p => { const r = OpenPointS.safeParse(p); return r.success ? [r.data] : []; }) : undefined)),
  next: z.object({ at: z.number().int().min(0), when: z.string(), until: optStr, s: optStr, what: z.string(), note: optStr }).optional().catch(undefined),
  links: Links,
  updateIds: z.array(z.string()).catch([]),
  origin: z.enum(['bill', 'curated']).catch('curated'),
  top: z.boolean().optional().catch(undefined),
  updatedAt: z.string().catch('')
});

const DraftS = z.object({
  q1: z.string(),
  q1ph: z.string().catch(''),
  q2: z.string(),
  q2ph: z.string().catch(''),
  parts: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })).min(1)
});
const ApplyS = z.object({
  where: z.string(),
  whereNote: z.string().catch(''),
  url: z.string().refine(isHttps),
  urlName: optStr,
  needs: z.array(z.object({ id: z.string(), name: z.string(), note: z.string().catch('') })).catch([]),
  draft: DraftS.nullable().catch(null)
});
/** 実在する日付（YYYY-MM-DD） */
const Day = Ymd.refine(v => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
});
/** 締切より前に済ませる手順の期限（shared/types.ts の ProgramCutoff）。読めないものは捨てずに、制度ごと外す（画面の load.ts と同じ） */
const CutoffS = z.object({ date: Day, what: z.string().trim().min(1) });
const ProgramS = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  aka: z.array(z.string()).optional().catch(undefined),
  nameNote: optStr,
  kind: z.string().catch(''),
  aud: z.array(z.enum(AUDIENCES)).catch([]),
  theme: ThemeS,
  amt: z.string().catch(''),
  amtNote: z.string().catch(''),
  who: z.string().catch(''),
  scene: optStr,
  by: z.string().catch(''),
  status: z.enum(['open', 'soon', 'always', 'closed']).catch('always'),
  statusText: z.string().catch(''),
  link: Link,
  apply: ApplyS.optional().catch(undefined),
  criteria: z.array(z.string()).optional().catch(undefined),
  confirm: z.array(z.string()).optional().catch(undefined),
  whenNote: optStr,
  deadline: Ymd.optional().catch(undefined),
  // .catch を付けない：期限を読めない制度は、期限を落として「受付中」と見せるより、出さない
  cutoffs: z.array(CutoffS).optional(),
  sources: Links.optional(),
  checkedAt: optStr
}).refine(p => !p.cutoffs || !p.deadline || p.cutoffs.every(c => c.date <= (p.deadline as string)), { message: '締切より後の期限' });
export type Prog = z.infer<typeof ProgramS>;

const JGrantS = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  area: z.string().catch(''),
  maxAmount: optNum,
  start: Ymd.nullable().catch(null),
  end: Ymd.nullable().catch(null),
  employees: z.string().nullable().catch(null),
  url: z.string().refine(isHttps),
  // 新しく申し込めない窓口（採択のあとの手続き・受付の終わった補助金・練習用）に、収集システムが付ける印（公募として数えない・並べない）
  procedure: z.boolean().optional().catch(undefined)
});

const CalendarS = z.object({ date: Ymd, when: z.string().catch(''), title: z.string().min(1), note: z.string().catch(''), updateId: optStr });

/** 正確な金額（億円）と、前年度の当初予算（億円）。前年度からの増減は、この2つの差だけで言う。形がちがえば無いものとする */
const ExactS = z.object({ oku: z.number(), okuPrev: z.number(), src: z.string().min(1), where: z.string().catch('') }).optional().catch(undefined);

const FlowSourceS = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  short: optStr,
  v: z.number(),
  tax: z.boolean().optional().catch(undefined),
  alias: z.array(z.string()).optional().catch(undefined),
  trend: z.array(z.number()).optional().catch(undefined),
  desc: z.string().catch(''),
  rule: z.object({ text: z.string().min(1), src: z.string().min(1) }).optional().catch(undefined),
  exact: ExactS
});
const DrillItemS = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  v: z.number(),
  desc: z.string().catch(''),
  cats: z.array(z.string()).optional().catch(undefined),
  src: optStr,
  exact: ExactS
});
const FlowUseS = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  short: optStr,
  long: z.string().catch(''),
  v: z.number(),
  theme: ThemeS,
  desc: z.string().catch(''),
  trend: z.array(z.number()).optional().catch(undefined),
  drill: z.object({ items: z.array(z.unknown()) }).optional().catch(undefined),
  src: optStr,
  exact: ExactS
});
const BudgetSourceS = z.object({ id: z.string().min(1), name: z.string().min(1), url: z.string().refine(isHttps), where: optStr });
const FyS = z.object({
  label: z.string(),
  west: z.string().catch(''),
  kind: z.string().catch(''),
  total: z.number().positive(),
  pop: z.number().positive(),
  popNote: z.string().catch(''),
  years: z.array(z.number()).catch([]),
  trend: z.array(z.number()).catch([]),
  srcShort: z.string().catch(''),
  srcChip: z.string().catch(''),
  dataNote: z.string().catch(''),
  exact: ExactS
});

const RsLiteS = z.object({
  id: z.string().min(1),
  n: z.string().min(1),
  m: z.string().catch(''),
  c: z.string().catch(''),
  b: z.number().catch(0),
  g: z.number().catch(0),
  e: optNum,
  r: optNum,
  q: optNum
});
const RsPayeeS = z.object({
  name: z.string().min(1),
  corp: z.string().nullable().catch(null),
  amount: z.number().catch(0),
  n: z.number().catch(0),
  method: z.string().nullable().catch(null),
  what: z.string().nullable().catch(null),
  role: z.string().nullable().catch(null),
  direct: z.boolean().catch(true)
});
const RsYearS = z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number().nullable(), z.number().nullable(), z.number().nullable(), z.number().nullable()]);
const RsProjectS = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  ministry: z.string().catch(''),
  bureau: z.string().nullable().catch(null),
  cats: z.array(z.string()).catch([]),
  kind: z.string().nullable().catch(null),
  start: optNum,
  end: optNum,
  purpose: z.string().catch(''),
  overview: z.string().catch(''),
  url: HttpsOrNull,
  methods: z.array(z.string()).catch([]),
  accounts: z.array(z.string()).catch([]),
  years: z.array(z.unknown()).catch([]).transform(v => v.flatMap(y => { const r = RsYearS.safeParse(y); return r.success ? [r.data] : []; })),
  payees: z.array(z.unknown()).catch([]).transform(v => v.flatMap(p => { const r = RsPayeeS.safeParse(p); return r.success ? [r.data] : []; })),
  payeeCount: z.number().catch(0),
  sheet: HttpsOrNull
});
const RsCorpS = z.object({ id: z.string().min(1), n: z.string().min(1), a: z.number().catch(0), k: z.number().catch(0), p: z.array(z.string()).catch([]) });
const CatalogItemS = z.object({ id: z.string().min(1), t: z.string().min(1), o: z.string().catch(''), f: z.array(z.string()).catch([]), m: z.string().catch(''), n: z.number().catch(0) });
const DataSourceS = z.object({ name: z.string(), url: z.string().refine(isHttps), license: z.string().catch('') });

// 形の確かめが、共有の型と食いちがっていないこと（型の検査で確かめる）
type Assignable<A extends B, B> = [A, B];
export type _Checks = [
  Assignable<z.infer<typeof UpdateS>, UpdateItem>,
  Assignable<z.infer<typeof MatterS>, Matter>,
  Assignable<z.infer<typeof JGrantS>, JGrant>,
  Assignable<z.infer<typeof CalendarS>, CalendarEntry>,
  Assignable<z.infer<typeof FlowSourceS>, FlowSource>,
  Assignable<z.infer<typeof DrillItemS>, DrillItem>,
  Assignable<z.infer<typeof BudgetSourceS>, BudgetSource>,
  Assignable<z.infer<typeof RsLiteS>, RsProjectLite>,
  Assignable<z.infer<typeof RsProjectS>, RsProject>,
  Assignable<z.infer<typeof RsCorpS>, RsCorp>,
  Assignable<z.infer<typeof CatalogItemS>, CatalogItem>
];
// 任意のキー（stop など）は、形の確かめに無くても上の検査を通り、読み込みで黙って捨てられる。案件は、共有の型のキーがすべてあることも確かめる
// （足りないと「Type '"stop"' does not satisfy the constraint 'never'」のように、そのキーの名前で落ちる）
type NoneLeft<K extends never> = K;
export type _KeyChecks = [NoneLeft<Exclude<keyof Matter, keyof z.infer<typeof MatterS>>>];

/* ---------- 読み込んだあとの形（索引つき） ---------- */

export interface Indexed<T> {
  item: T;
  fields: Field[];
}

export interface Budget {
  fy: z.infer<typeof FyS>;
  themes: Partial<Record<ThemeId, Theme>>;
  src: FlowSource[];
  use: (Omit<FlowUse, 'drill'> & { drill?: { items: DrillItem[] } })[];
  sources: BudgetSource[];
  /** 検索用：財源・使いみち・内訳を1つの並びに */
  entries: Indexed<BudgetEntry>[];
}

export type BudgetEntry =
  | { kind: 'src'; id: string; name: string; v: number; src: FlowSource }
  | { kind: 'use'; id: string; name: string; v: number; use: Budget['use'][number] }
  | { kind: 'drill'; id: string; name: string; v: number; item: DrillItem; parent: Budget['use'][number] };

export interface UpdatesIdx {
  generatedAt: string;
  /** 新しい順（同じ日は重要度の高い順） */
  list: Indexed<UpdateItem>[];
  byId: Map<string, UpdateItem>;
}

export interface MattersIdx {
  generatedAt: string;
  /** 国会の会期（法案の案件が、どの国会のものか） */
  sessions: DietSession[];
  list: Indexed<Matter>[];
  byId: Map<string, Matter>;
}

export interface ProgramsIdx {
  curated: Indexed<Prog>[] | null;
  byId: Map<string, Prog>;
}

export interface JGrantsIdx {
  generatedAt: string;
  list: Indexed<JGrant>[];
}

export interface RsIdx {
  generatedAt: string;
  sheetYear: number;
  asOf: string | null;
  source: { name: string; url: string; license: string };
  shardSize: number;
  totals: { projects: number; general: number; special: number; exec: number };
  ministries: Map<string, { id: string; name: string; projects: number; general: number; special: number; exec: number }>;
  categories: { name: string; budget: number; projects: number; by: Record<string, number> }[];
  list: (Indexed<RsProjectLite> & { i: number })[];
  byId: Map<string, { lite: RsProjectLite; i: number }>;
}

export interface PayeesIdx {
  generatedAt: string;
  list: Indexed<RsCorp>[];
  byCorp: Map<string, RsCorp>;
}

export interface CatalogIdx {
  generatedAt: string;
  source: { name: string; url: string; license: string };
  total: number;
  orgs: Map<string, { id: string; name: string; count: number }>;
  list: Indexed<CatalogItem>[];
}

type Log = (msg: string) => void;
type Parser<T> = (raw: unknown, log: Log) => T | null;

const obj = (raw: unknown): Record<string, unknown> | null => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function sortByDateImportance<T extends { date: string; importance: number }>(a: T, b: T): number {
  return a.date < b.date ? 1 : a.date > b.date ? -1 : b.importance - a.importance;
}

const parseBudget: Parser<Budget> = (raw, log) => {
  const o = obj(raw);
  const fy = FyS.safeParse(o?.fy);
  if (!o || !fy.success) {
    log('budget/fy2026.json：年度の情報（fy）が読めません');
    return null;
  }
  const src = each(o.src, FlowSourceS, 'budget の財源', log);
  const use = each(o.use, FlowUseS, 'budget の使いみち', log).map((u): Budget['use'][number] => {
    const { drill, ...rest } = u;
    return drill ? { ...rest, drill: { items: each(drill.items, DrillItemS, `budget の内訳（${u.id}）`, log) } } : rest;
  });
  const themes: Partial<Record<ThemeId, Theme>> = {};
  const rawThemes = obj(o.themes) ?? {};
  for (const id of THEME_IDS) {
    const t = obj(rawThemes[id]);
    if (t && typeof t.name === 'string') themes[id] = { name: t.name, c: str(t.c) };
  }
  const entries: Indexed<BudgetEntry>[] = [];
  for (const s of src) entries.push({ item: { kind: 'src', id: s.id, name: s.name, v: s.v, src: s }, fields: [field(s.name, 3), field((s.alias ?? []).join(' '), 2.5), field(s.short, 2), field(s.desc + (s.rule?.text ?? ''), 1)] });
  for (const u of use) {
    entries.push({ item: { kind: 'use', id: u.id, name: u.name, v: u.v, use: u }, fields: [field(u.name, 3), field(u.long, 2.5), field(u.short, 2), field(u.desc, 1)] });
    for (const d of u.drill?.items ?? []) {
      entries.push({ item: { kind: 'drill', id: d.id, name: d.name, v: d.v, item: d, parent: u }, fields: [field(d.name, 3), field((d.cats ?? []).join(' '), 2), field(d.desc, 1), field(u.name, 0.5)] });
    }
  }
  return { fy: fy.data, themes, src, use, sources: each(o.sources, BudgetSourceS, 'budget の出典', log), entries };
};

/** 変わることの中身の文（だれに・いくらに・くわしいこと）。ことばでさがすときだけに使う */
const changeText = (c: Change): string =>
  [c.who, c.from, c.to, c.note, c.start?.note, c.qa?.what, c.qa?.who, c.qa?.when, ...(c.more ?? []).flatMap(f => [f.k, f.v, ...(f.list ?? []).flatMap(x => [x.name, x.v])])].filter(Boolean).join('\n');

const updateFields = (u: UpdateItem): Field[] => [
  field(u.title, 3),
  // 変わることの名前（「飲食料品の消費税」）は、ふだんのことばで書いた短い名前なので、題より確か。ほかの呼び方（「議員定数」）は、題の次
  ...(u.changes ?? []).flatMap(c => [field(c.name, 3.2), ...(c.aka ?? []).map(x => field(x, 2.8))]),
  field(u.originalTitle, 2.5),
  field(u.summary, 1.5),
  field(u.ministry, 1.2),
  // 段階のことば（「衆議院で閉会中審査」「未了」）。ふだんのことば（「継続審議」「不成立」）でも当たる（shared/spellings.ts）
  field(u.stage?.label, 1),
  field(u.qa ? `${u.qa.what}\n${u.qa.who}\n${u.qa.when}` : '', 1),
  field((u.changes ?? []).map(changeText).join('\n'), 1),
  field(u.amount, 1)
];

const parseUpdates: Parser<UpdatesIdx> = (raw, log) => {
  const o = obj(raw);
  if (!o || !Array.isArray(o.items)) return null;
  const items = each(o.items, UpdateS, 'updates/latest.json', log) as UpdateItem[];
  items.sort(sortByDateImportance);
  return { generatedAt: str(o.generatedAt), list: items.map(u => ({ item: u, fields: updateFields(u) })), byId: new Map(items.map(u => [u.id, u])) };
};

/** 国会の会期。日付が読めないか、逆さまのものは捨てる（画面の web/src/data/load.ts の cleanSessions と同じ） */
const SessionS = z.object({ no: z.number().int().positive(), kind: z.enum(['常会', '臨時会', '特別会']).optional().catch(undefined), from: Ymd, to: Ymd }).refine(s => s.from <= s.to);

const parseMatters: Parser<MattersIdx> = (raw, log) => {
  const o = obj(raw);
  if (!o || !Array.isArray(o.items)) return null;
  const items = (each(o.items, MatterS, 'matters.json', log) as Matter[]).filter(m => m.cur < m.steps.length);
  items.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  return {
    generatedAt: str(o.generatedAt),
    sessions: each(o.sessions, SessionS, 'matters.json の国会の会期', log) as DietSession[],
    list: items.map(m => ({
      item: m,
      fields: [field(m.title, 3), field(m.summary, 1.5), field(m.qa ? `${m.qa.what}\n${m.qa.who}\n${m.qa.when}` : '', 1), field(m.events.map(e => e.text).join('\n'), 1), field(m.amount, 1)]
    })),
    byId: new Map(items.map(m => [m.id, m]))
  };
};

/** だれ向けの制度か（画面の「制度をさがす」の一覧の名前と同じ） */
export const AUD_NAMES: Record<string, string> = { family: '子育て世帯', person: '個人', biz: '事業者・中小企業', npo: 'NPO・団体', local: '自治体' };

const parseCurated: Parser<Indexed<Prog>[]> = (raw, log) => {
  const arr = Array.isArray(raw) ? raw : obj(raw)?.items;
  if (!Array.isArray(arr)) return null;
  return each(arr, ProgramS, 'programs/curated.json', log).map(p => ({
    item: p,
    fields: [field(p.name, 3), field((p.aka ?? []).join(' '), 2.5), field(p.nameNote, 1.5), field(p.kind, 1.5), field(p.who, 1.5), field(p.scene, 1.5), field(p.by, 1.2), field(p.aud.map(a => AUD_NAMES[a] ?? '').join(' '), 1.2), field(p.amt + ' ' + p.amtNote, 1), field((p.criteria ?? []).join('\n'), 1), field(p.statusText, 0.5)]
  }));
};

const parseJGrants: Parser<JGrantsIdx> = (raw, log) => {
  const o = obj(raw);
  if (!o || !Array.isArray(o.items)) return null;
  const items = each(o.items, JGrantS, 'programs/jgrants.json', log);
  return { generatedAt: str(o.generatedAt), list: items.map(g => ({ item: g, fields: [field(g.title, 3), field(g.area, 1), field(g.employees, 0.5)] })) };
};

const parseCalendar: Parser<CalendarEntry[]> = (raw, log) => {
  const arr = Array.isArray(raw) ? raw : obj(raw)?.items;
  if (!Array.isArray(arr)) return null;
  return each(arr, CalendarS, 'calendar.json', log).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
};

const parseBriefing: Parser<Briefing> = raw => {
  const o = obj(raw);
  if (!o || !Array.isArray(o.items)) return null;
  const items = o.items.flatMap(x => {
    const it = obj(x);
    return it && typeof it.id === 'string' && typeof it.text === 'string' ? [{ id: it.id, text: it.text }] : [];
  });
  const method = o.method === 'curated' || o.method === 'ai' ? o.method : 'rules';
  return { date: str(o.date), generatedAt: str(o.generatedAt), method, items };
};

const parseRun: Parser<RunReport> = raw => {
  const o = obj(raw);
  if (!o || !Array.isArray(o.sources)) return null;
  const sources = o.sources.flatMap(x => {
    const s = obj(x);
    if (!s || typeof s.id !== 'string') return [];
    return [{
      id: s.id,
      name: str(s.name),
      kind: (['rss', 'api', 'html', 'file'].includes(str(s.kind)) ? s.kind : 'html') as RunReport['sources'][number]['kind'],
      url: str(s.url),
      ok: s.ok === true,
      fetched: typeof s.fetched === 'number' ? s.fetched : 0,
      added: typeof s.added === 'number' ? s.added : 0,
      ms: typeof s.ms === 'number' ? s.ms : 0,
      ...(typeof s.checkedAt === 'string' ? { checkedAt: s.checkedAt } : {}),
      ...(typeof s.error === 'string' ? { error: s.error } : {}),
      ...(typeof s.lastOk === 'string' ? { lastOk: s.lastOk } : {}),
      ...(typeof s.failures === 'number' ? { failures: s.failures } : {})
    }];
  });
  const totals = obj(o.totals);
  return {
    startedAt: str(o.startedAt),
    finishedAt: str(o.finishedAt),
    sources,
    totals: { fetched: Number(totals?.fetched) || 0, added: Number(totals?.added) || 0, items: Number(totals?.items) || 0 }
  };
};

const parseRsIndex: Parser<RsIdx> = (raw, log) => {
  const o = obj(raw);
  const source = DataSourceS.safeParse(o?.source);
  if (!o || !Array.isArray(o.projects) || !source.success || typeof o.shardSize !== 'number' || o.shardSize < 1) {
    log('rs/index.json：形が合わないので使いません');
    return null;
  }
  // 事業 i は detail/floor(i/shardSize) にあるので、捨てた項目があっても元の並びの番号を保つ
  const list: RsIdx['list'] = [];
  let bad = 0;
  o.projects.forEach((x, i) => {
    const r = RsLiteS.safeParse(x);
    if (r.success) list.push({ item: r.data, i, fields: [] });
    else bad++;
  });
  if (bad) log(`rs/index.json：形の合わない事業を${bad}件とばしました`);
  const ministries = new Map<string, { id: string; name: string; projects: number; general: number; special: number; exec: number }>();
  for (const m of Array.isArray(o.ministries) ? o.ministries : []) {
    const mm = obj(m);
    if (mm && typeof mm.id === 'string' && typeof mm.name === 'string') {
      ministries.set(mm.id, { id: mm.id, name: mm.name, projects: Number(mm.projects) || 0, general: Number(mm.general) || 0, special: Number(mm.special) || 0, exec: Number(mm.exec) || 0 });
    }
  }
  for (const p of list) p.fields = [field(p.item.n, 3), field(p.item.c, 1.5), field(ministries.get(p.item.m)?.name, 1.2)];
  const categories = (Array.isArray(o.categories) ? o.categories : []).flatMap(c => {
    const cc = obj(c);
    if (!cc || typeof cc.name !== 'string') return [];
    const by: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj(cc.by) ?? {})) if (typeof v === 'number') by[k] = v;
    return [{ name: cc.name, budget: Number(cc.budget) || 0, projects: Number(cc.projects) || 0, by }];
  });
  const t = obj(o.totals);
  return {
    generatedAt: str(o.generatedAt),
    sheetYear: Number(o.sheetYear) || 0,
    asOf: typeof o.asOf === 'string' ? o.asOf : null,
    source: source.data,
    shardSize: o.shardSize,
    totals: { projects: Number(t?.projects) || list.length, general: Number(t?.general) || 0, special: Number(t?.special) || 0, exec: Number(t?.exec) || 0 },
    ministries,
    categories,
    list,
    byId: new Map(list.map(p => [p.item.id, { lite: p.item, i: p.i }]))
  };
};

const parseRsDetail: Parser<Map<string, RsProject>> = (raw, log) => {
  const o = obj(raw);
  if (!o || !Array.isArray(o.items)) return null;
  return new Map(each(o.items, RsProjectS, 'rs/detail', log).map(p => [p.id, p as RsProject]));
};

const parsePayees: Parser<PayeesIdx> = (raw, log) => {
  const o = obj(raw);
  if (!o || !Array.isArray(o.items)) return null;
  const items = each(o.items, RsCorpS, 'rs/payees.json', log);
  return { generatedAt: str(o.generatedAt), list: items.map(c => ({ item: c, fields: [field(c.n, 3)] })), byCorp: new Map(items.map(c => [c.id, c])) };
};

const parseCatalog: Parser<CatalogIdx> = (raw, log) => {
  const o = obj(raw);
  const source = DataSourceS.safeParse(o?.source);
  if (!o || !Array.isArray(o.items) || !source.success) {
    log('catalog/datasets.json：形が合わないので使いません');
    return null;
  }
  const orgs = new Map<string, { id: string; name: string; count: number }>();
  for (const x of Array.isArray(o.orgs) ? o.orgs : []) {
    const g = obj(x);
    if (g && typeof g.id === 'string' && typeof g.name === 'string') orgs.set(g.id, { id: g.id, name: g.name, count: Number(g.count) || 0 });
  }
  const items = each(o.items, CatalogItemS, 'catalog/datasets.json', log);
  return {
    generatedAt: str(o.generatedAt),
    source: source.data,
    total: Number(o.total) || items.length,
    orgs,
    // ことばに形式（「人口 CSV」の CSV）が入っていても当たるよう、形式も軽く数える
    list: items.map(c => ({ item: c, fields: [field(c.t, 3), field(orgs.get(c.o)?.name, 1.2), field(c.f.join(' '), 0.5)] }))
  };
};

/* ---------- ファイルごとの読み直し ---------- */

interface FileOptions {
  intervalMs: number;
  now: () => number;
  log: Log;
}

/** 1つのJSONファイル。mtime と大きさが変わったときだけ読み直す */
class JsonFile<T> {
  private value: T | null = null;
  private mtime = -1;
  private size = -1;
  private checkedAt = -Infinity;
  readonly path: string;
  private readonly parse: Parser<T>;
  private readonly opts: FileOptions;

  constructor(path: string, parse: Parser<T>, opts: FileOptions) {
    this.path = path;
    this.parse = parse;
    this.opts = opts;
  }

  get(): T | null {
    const t = this.opts.now();
    if (t - this.checkedAt < this.opts.intervalMs) return this.value;
    this.checkedAt = t;
    let st;
    try {
      st = statSync(this.path);
    } catch {
      this.value = null;
      this.mtime = -1;
      this.size = -1;
      return null;
    }
    if (st.mtimeMs === this.mtime && st.size === this.size) return this.value;
    try {
      const parsed = this.parse(JSON.parse(readFileSync(this.path, 'utf8')), this.opts.log);
      this.value = parsed;
      this.mtime = st.mtimeMs;
      this.size = st.size;
    } catch (e) {
      // 書きかけなどで読めないときは、前に読めた内容を使い続け、次の確認で読み直す
      this.opts.log(`${this.path} を読めませんでした：${e instanceof Error ? e.message : String(e)}`);
    }
    return this.value;
  }

  exists(): boolean {
    try {
      return statSync(this.path).isFile();
    } catch {
      return false;
    }
  }
}

export interface DataStoreOptions {
  dir: string;
  /** mtime を確かめる間隔（ミリ秒）。既定 2000。テストでは 0 */
  checkIntervalMs?: number;
  now?: () => number;
  log?: Log;
  /** 手元に置いておく事業の詳しいデータのファイル数 */
  maxShards?: number;
}

export class DataStore {
  readonly dir: string;
  private readonly opts: FileOptions;
  private readonly maxShards: number;
  private readonly files;
  private readonly shards = new Map<number, JsonFile<Map<string, RsProject>>>();

  constructor(o: DataStoreOptions) {
    this.dir = o.dir;
    this.opts = { intervalMs: o.checkIntervalMs ?? 2000, now: o.now ?? Date.now, log: o.log ?? (m => console.error(m)) };
    this.maxShards = o.maxShards ?? 6;
    const f = <T>(rel: string, p: Parser<T>) => new JsonFile(join(this.dir, rel), p, this.opts);
    this.files = {
      budget: f('budget/fy2026.json', parseBudget),
      updates: f('updates/latest.json', parseUpdates),
      curated: f('programs/curated.json', parseCurated),
      jgrants: f('programs/jgrants.json', parseJGrants),
      calendar: f('calendar.json', parseCalendar),
      briefing: f('briefing.json', parseBriefing),
      runs: f('runs/latest.json', parseRun),
      matters: f('matters.json', parseMatters),
      rsIndex: f('rs/index.json', parseRsIndex),
      payees: f('rs/payees.json', parsePayees),
      catalog: f('catalog/datasets.json', parseCatalog),
      datasetsRun: f('runs/datasets.json', parseRun)
    };
  }

  budget(): Budget | null {
    return this.files.budget.get();
  }
  updates(): UpdatesIdx | null {
    return this.files.updates.get();
  }
  curated(): Indexed<Prog>[] | null {
    return this.files.curated.get();
  }
  program(id: string): Prog | null {
    return this.curated()?.find(p => p.item.id === id)?.item ?? null;
  }
  jgrants(): JGrantsIdx | null {
    return this.files.jgrants.get();
  }
  calendar(): CalendarEntry[] | null {
    return this.files.calendar.get();
  }
  briefing(): Briefing | null {
    return this.files.briefing.get();
  }
  runs(): RunReport | null {
    return this.files.runs.get();
  }
  matters(): MattersIdx | null {
    return this.files.matters.get();
  }
  rsIndex(): RsIdx | null {
    return this.files.rsIndex.get();
  }
  payees(): PayeesIdx | null {
    return this.files.payees.get();
  }
  catalog(): CatalogIdx | null {
    return this.files.catalog.get();
  }
  datasetsRun(): RunReport | null {
    return this.files.datasetsRun.get();
  }

  /** 任意のファイルが置いてあるか（読み込まずに確かめる） */
  has(name: 'matters' | 'rsIndex' | 'payees' | 'catalog'): boolean {
    return this.files[name].exists();
  }

  /**
   * 事業の詳しいデータ。索引で番号を調べ、その番号の入ったファイル（detail/NNN.json）だけを読む。
   * 索引にない事業は null。詳しいデータのファイルがまだないときは detail が null。
   */
  rsProject(id: string): { lite: RsProjectLite; detail: RsProject | null } | null {
    const idx = this.rsIndex();
    const hit = idx?.byId.get(id);
    if (!idx || !hit) return null;
    const n = Math.floor(hit.i / idx.shardSize);
    let file = this.shards.get(n);
    if (file) {
      // 使った順に並べ直す（古いものから捨てる）
      this.shards.delete(n);
    } else {
      file = new JsonFile(join(this.dir, 'rs/detail', String(n).padStart(3, '0') + '.json'), parseRsDetail, this.opts);
    }
    this.shards.set(n, file);
    while (this.shards.size > this.maxShards) {
      const oldest = this.shards.keys().next().value;
      if (oldest === undefined) break;
      this.shards.delete(oldest);
    }
    return { lite: hit.lite, detail: file.get()?.get(id) ?? null };
  }

  /** いま読み込んでいる事業ファイルの数（テスト用） */
  get loadedShards(): number {
    return this.shards.size;
  }
}

/** 府省庁の名前（id から）。分からなければ id のまま */
export function ministryName(idx: RsIdx, id: string): string {
  return idx.ministries.get(id)?.name ?? id;
}

/** 名前の比べ方（府省庁・機関の名前を、ことばの一部でも、略した名前（「国交省」）でも当てる） */
export const looselyIncludes = (hay: string, needle: string): boolean => wordForms(norm(needle)).some(x => holdsWord(norm(hay), x));

/**
 * 発表元の欄に、その府省があるか。いっしょの発表では、あとの府省のほかは「省」を書かない（「厚生労働・財務省」）ので、その書き方の名前も見る。
 * 画面の web/src/chat/office.ts の isOf と同じ数になる
 */
export const ofMinistry = (field: string, said: string): boolean =>
  looselyIncludes(field, said) || wordForms(norm(said)).some(n => n.endsWith('省') && norm(field).split('・').includes(n.slice(0, -1)));
