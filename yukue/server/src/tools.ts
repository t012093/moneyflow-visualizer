import { z } from 'zod';
import type { ActionLabelRule, ChatAction, ChatActionKind, ChatViewId } from '../../shared/chat.ts';
import { clockText, closeMoment, closeOrder, saidTime } from '../../shared/clock.ts';
import { farDeadline } from '../../shared/dates.ts';
import { coresInTitle, inArea, isPartialArea, NATION, PREFS, prefsOf, regionOf } from '../../shared/regions.ts';
import type { CatalogItem, JGrant, Matter, RsCorp, RsProject, RsProjectLite, SourceLink, ThemeId, UpdateItem } from '../../shared/types.ts';
import type { Way } from '../../shared/words.ts';
import { capText } from '../../shared/yen.ts';
import { looselyIncludes, ministryName, type Budget, type BudgetEntry, type DataStore, type Indexed, type Prog, type RsIdx } from './data.ts';
import { addDays, amountText, calendarEndDate, calendarWhenText, capLimit, choOf, clip, dayText, dedupeSources, fmtYen, looserTerm, looserTerms, paidText, pct, perPerson, saidWays, score, terms, waysIn, YMD_RE, type Amountish, type Term } from './text.ts';

/**
 * データを調べる道具。MCPサーバーと「AIに聞く」の両方が、この定義をそのまま使う。
 * 1つの道具は、名前・日本語の説明（AIが「いつ使うか」を判断する材料）・入力の形（zod）・処理（純粋な関数）からなる。
 * 結果は、そのまま JSON にできる小さなデータと、もとにした公式のページ（sources）。
 */

export interface ToolContext {
  data: DataStore;
  /** きょう（日本時間、YYYY-MM-DD） */
  today: string;
  /** いまの時刻（ミリ秒）。締切に時刻（「15時まで」）があるものを、その時刻に終わりにする。無ければ、日付だけで見る */
  now?: number;
  /** 道具が思わぬ失敗をしたときに、くわしいことを書く先（既定は標準エラー出力。結果には入れない） */
  log?: (line: string) => void;
}

/** 画面に出すための操作（「AIに聞く」では action のイベントになる） */
export interface ScreenAction {
  label: string;
  action: ChatAction;
}

export interface ToolResult {
  sources: SourceLink[];
  /** 画面に表示するための操作。MCP ではデータの一部として返す */
  screen?: ScreenAction;
  [key: string]: unknown;
}

export type ToolRun = { ok: true; result: ToolResult } | { ok: false; error: string };

export interface Tool {
  name: string;
  /** 画面や Claude の一覧に出す日本語の名前 */
  title: string;
  /** 人に向けた1行の説明（画面の「AIとつなぐ」の道具の一覧に出す。connector-tools.json） */
  summary: string;
  /** 「AIに聞く」で、調べているあいだに出す言い方 */
  label: string;
  description: string;
  schema: z.ZodObject;
  /** 「AIに聞く」の中だけで使う（MCP には出さない） */
  chatOnly?: boolean;
  run(input: unknown, ctx: ToolContext): ToolRun;
}

function tool<S extends z.ZodObject>(def: {
  name: string;
  title: string;
  summary: string;
  label: string;
  description: string;
  input: S;
  chatOnly?: boolean;
  handler: (input: z.infer<S>, ctx: ToolContext) => ToolResult;
}): Tool {
  return {
    name: def.name,
    title: def.title,
    summary: def.summary,
    label: def.label,
    description: def.description,
    schema: def.input,
    chatOnly: def.chatOnly,
    run(input, ctx) {
      const parsed = def.input.safeParse(input ?? {});
      if (!parsed.success) {
        // 受け取った値そのものは返さない（どの項目がどう合わないかだけ）
        return { ok: false, error: '入力の形が合いません：' + parsed.error.issues.map(i => `${i.path.join('.') || '入力'}：${i.message}`).join('、') };
      }
      try {
        return { ok: true, result: def.handler(parsed.data, ctx) };
      } catch (e) {
        // 思わぬ失敗：中身（エラーの文や内部の事情）は返さず、決まった1文だけを返す。くわしいことはログにだけ書く
        const detail = JSON.stringify({ t: new Date().toISOString(), tool: def.name, error: e instanceof Error ? e.name : 'unknown', message: clip(e instanceof Error ? e.message : String(e), 200) });
        (ctx.log ?? (line => console.error(line)))(detail);
        return { ok: false, error: TOOL_FAILED };
      }
    }
  };
}

/** AIに渡す入力の形（JSON Schema）。$schema は外す */
export function inputJsonSchema(t: Tool): { type: 'object'; [k: string]: unknown } {
  const { $schema: _drop, ...rest } = z.toJSONSchema(t.schema, { io: 'input' }) as Record<string, unknown>;
  return { ...rest, type: 'object' };
}

/* ---------- 共通の言い方 ---------- */

export const NOT_LOADED = 'このデータはまだ取り込まれていません';

/** 道具が思わぬ失敗をしたときに返す、決まった1文 */
export const TOOL_FAILED = 'データを調べるときに、うまく動きませんでした。条件を変えて、もう一度お試しください。';

const TYPE_NAMES: Record<string, string> = { law: '法律', budget: '予算', tax: '税', system: '制度', grant: '補助金', news: '発表' };
const THEME_NAMES: Record<ThemeId, string> = {
  social: '社会保障',
  debt: '国債費',
  local: '地方',
  defense: '防衛',
  infra: '公共事業',
  edu: '教育・科学',
  industry: '産業・エネルギー',
  other: 'その他',
  whole: '予算全体・税'
};
const AUD_NAMES: Record<string, string> = { family: '子育て世帯', person: '個人', biz: '事業者・中小企業', npo: 'NPO・団体', local: '自治体' };
/** 「画面を切り替えるだけ」で開ける画面と、その名前（ChatViewId のすべて。足りないと型の検査で止まる） */
const VIEW_NAMES: Record<ChatViewId, string> = {
  home: 'ホーム',
  flow: 'お金の流れ',
  updates: '政策の動き',
  find: '制度をさがす',
  watch: 'ウォッチ',
  me: 'マイページ',
  apply: '申請の準備',
  connect: 'AIとつなぐ',
  about: 'このサイトについて',
  projects: '事業と支出先',
  search: 'さがす'
};

/** ボタンの文字の長さの決まり（画面の chat/actions.ts と同じ数。ずれると型の検査で止まる） */
export const ACTION_LABEL_RULE: ActionLabelRule = { labelMax: 60, searchQueryMax: 100, searchLabelQueryMax: 40 };

/**
 * 横断検索のボタンの文字（「「ことば」で探す」）。ことばが長いときは、かぎかっこの中のことばだけを縮める
 * （できあがった文字は切らない。画面の chat/actions.ts の searchLabel と同じ）
 */
export function searchLabel(query: string): string {
  const max = ACTION_LABEL_RULE.searchLabelQueryMax;
  if (query.length <= max) return `「${query}」で探す`;
  // 「…」の分を1字あけ、サロゲートペアの途中では切らない
  let end = max - 1;
  const c = query.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end--;
  return `「${query.slice(0, end)}…」で探す`;
}

/** show_on_screen の view で選べる画面（VIEW_NAMES の並び） */
export const SCREEN_VIEWS = Object.keys(VIEW_NAMES) as [ChatViewId, ...ChatViewId[]];

/**
 * show_on_screen で頼める操作の種類と、それぞれに使う項目（AIへの説明）。
 * お金の流れ（flow）は show_flow が出すので、ここにはない。ChatAction のほかの種類は、すべてここにある（足りないと型の検査で止まる）
 */
const SCREEN_KIND_NOTES: Record<Exclude<ChatActionKind, 'flow'>, string> = {
  update: 'id：動きのID',
  updates: 'type・theme で絞り込んだ政策の動き',
  programs: 'aud：立場、matched：あなたに合う制度',
  apply: 'id：制度のID、申請の準備',
  watch: 'id：案件のID',
  project: 'id：予算事業ID（6桁）',
  payee: 'id：支出先の法人番号（13桁）',
  search: 'query：横断検索のことば',
  view: 'view：' + SCREEN_VIEWS.join('・')
};

export const SCREEN_KINDS = Object.keys(SCREEN_KIND_NOTES) as [Exclude<ChatActionKind, 'flow'>, ...Exclude<ChatActionKind, 'flow'>[]];
const WRITTEN_BY: Record<string, string> = { curated: '人が確かめて書いた', ai: 'AIが発表の本文から整えた', rules: '題と発表元から規則で分類した' };

/** 行政事業レビューのデータを使うときに、必ず添える注意 */
export const RS_CAVEATS = [
  '行政事業レビューの対象の事業だけです。国の支出のすべてではありません。',
  '支出先の金額は、事業の中で支出の段階（国から法人へ、その法人からさらに先へ）が重なると、二重に数えていることがあります。',
  '金額は円です。今年度の当初予算は、一般会計と特別会計の合計です。'
];

const themeName = (data: DataStore, t: string): string => data.budget()?.themes[t as ThemeId]?.name ?? THEME_NAMES[t as ThemeId] ?? t;

const UPDATE_TYPE_IDS = ['law', 'budget', 'tax', 'system', 'grant', 'news'] as const;
const THEME_IDS = ['social', 'debt', 'local', 'defense', 'infra', 'edu', 'industry', 'other', 'whole'] as const;
const AUD_IDS = ['family', 'person', 'biz', 'npo', 'local'] as const;

/**
 * 入力の大きさの上限。どの文字の入力にも長さの上限を、どの数の入力にも範囲を付ける
 * （長い入力をそのまま結果に返したり、大きすぎる数で日付の計算が壊れたりしないように）
 */
const MAX = { id: 100, name: 100, words: 200, area: 40, format: 20, days: 3660, limit: 1000 } as const;
/** ID（動き・案件・制度・予算の項目など） */
const idArg = () => z.string().max(MAX.id);
/** ことば（探すことば） */
const wordsArg = () => z.string().max(MAX.words);
/** 必ず入れることば。空白や読点だけのものは受けない（すべてに合ってしまうため） */
const queryArg = (desc: string) => wordsArg().refine(v => terms(v).length > 0, { message: 'ことばを入れてください' }).describe(desc);
/** 件数。範囲の中なら、道具ごとの最大（30件など）に丸める */
const limitArg = z.number().min(1).max(MAX.limit).optional().describe('返す件数（既定10、最大30）');
/** 日数（きょうから数える） */
const daysArg = (d: string) => z.number().min(0).max(MAX.days).optional().describe(d);
const ymdArg = (d: string) => z.string().max(10).regex(YMD_RE).optional().describe(d);

/** 道具の1回の検索 */
interface Finder {
  /** ことばがあるか（無い・空白だけなら、さがさない） */
  any: boolean;
  /**
   * 検索の結果を、点数の高い順（同点は tie の順）に並べる。
   * ひとつも合わなかったときは、「〇〇費」「〇〇補助金」を「〇〇」にゆるめて探し直す（looserTerms）。
   */
  rank: <T>(list: readonly Indexed<T>[], tie: (a: T, b: T) => number, keep?: (x: T) => boolean, boost?: (x: T) => number) => T[];
  /**
   * rank のあとで：打ったままのことばが無く、ほかの書き方（「厚労省」の「厚生労働省」）か、ゆるめたことば（「交通費」の「交通」）で合ったものがあれば、
   * それを言う文。無ければ ''
   */
  said: () => string;
}

function finder(query: string | undefined): Finder {
  const ts = terms(query);
  const looser = looserTerms(ts);
  const used = new Set<Way>();
  // 打ったままのことばで合った一覧があったか・ゆるめて合った一覧があったか（道具によっては、いくつもの一覧を同じことばでさがす）
  let asTyped = false;
  let loosened = false;
  return {
    any: ts.length > 0,
    rank: (list, tie, keep = () => true, boost = () => 1) => {
      const run = (words: readonly Term[]) =>
        list.flatMap(({ item, fields }) => {
          const s = keep(item) ? score(fields, words) * boost(item) : 0;
          if (s > 0) for (const w of waysIn(fields, words)) used.add(w);
          return s > 0 ? [{ item, s }] : [];
        });
      let hits = run(ts);
      if (hits.length) asTyped = true;
      else if (looser) {
        hits = run(looser);
        loosened ||= hits.length > 0;
      }
      return hits.sort((a, b) => b.s - a.s || tie(a.item, b.item)).map(h => h.item);
    },
    said: () => (loosened ? saidWays(query, [...ts, ...(looser ?? [])], used) + saidLooser(ts, asTyped) : saidWays(query, ts, used))
  };
}

/** ゆるめてさがしたことを言う1文：「そのままでは見つからないので、「交通費」を「交通」にしてさがしました。」。asTyped は、そのままで合った一覧もあるとき */
function saidLooser(ts: readonly Term[], asTyped: boolean): string {
  const swaps = ts.flatMap(t => {
    const to = looserTerm(t);
    return to ? [`「${clip(t.said, 40)}」を「${clip(to.said, 40)}」に`] : [];
  });
  return `そのままでは見つからない${asTyped ? '種類は' : 'ので'}、${swaps.join('、')}してさがしました。`;
}

/** 結果に添えるひとこと：さがし方（ほかの書き方で合ったこと）と、0件のわけ（emptyNote）。どちらも無ければ、何も足さない */
const noteOf = (find: Finder, empty = ''): { note?: string } => (find.said() || empty ? { note: find.said() + empty } : {});

/** 絞り込みの条件1つ */
interface Narrow<T> {
  /** 外したときのことば：呼んだ側が付けた条件は「地域（京都府）を外すと」、道具がはじめから付ける条件は「締切を過ぎたものも含めると」 */
  without: string;
  /** 道具がはじめから付ける条件か（呼んだ側が付けた条件の数には入れない） */
  own?: boolean;
  keep: (x: T) => boolean;
}

/** 使う条件だけを並べる（値の無い条件は false などで渡す） */
const narrowsOf = <T>(...given: (Narrow<T> | false)[]): Narrow<T>[] => given.filter((x): x is Narrow<T> => !!x);
const allOf = <T>(narrows: readonly Narrow<T>[]) => (x: T): boolean => narrows.every(n => n.keep(x));

/**
 * 0件のときの1文：どの条件を外せば、何件あるか（「見つからない」で終わらず、どの条件で0件になったかを言えるように）。
 * 呼んだ側の条件が1つだけなら、それを外した件数は言わない（絞り込まないのと同じ）。言うことが無ければ ''
 */
function emptyNote<T>(what: string, list: readonly Indexed<T>[], narrows: readonly Narrow<T>[], query: string | undefined): string {
  const find = finder(query);
  const several = narrows.filter(n => !n.own).length + (find.any ? 1 : 0) > 1;
  const count = (rest: readonly Narrow<T>[], words: boolean): number => {
    const keep = allOf(rest);
    return words ? find.rank(list, () => 0, keep).length : list.filter(x => keep(x.item)).length;
  };
  const found = [
    ...narrows.filter(n => n.own || several).map(n => ({ without: n.without, n: count(narrows.filter(x => x !== n), find.any) })),
    ...(find.any && several ? [{ without: `ことば（${clip(query, 40)}）を外すと`, n: count(narrows, false) }] : [])
  ].filter(x => x.n > 0);
  if (!found.length) return several ? `この条件に合う${what}は、0件です。条件を1つ外しても、見つかりません。` : '';
  return `この条件に合う${what}は、0件です。${found.map(x => `${x.without}${x.n}件`).join('、')}あります。${find.said()}`;
}

const byDateDesc = (a: { date: string }, b: { date: string }): number => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);

/* ---------- 予算 ---------- */

function budgetSources(b: Budget, ids: (string | undefined)[]): SourceLink[] {
  const picked = ids.flatMap(id => b.sources.filter(s => s.id === id));
  return dedupeSources(picked.length ? picked : b.sources);
}

function budgetBase(b: Budget) {
  return {
    year: `${b.fy.label}（${b.fy.west}）`,
    budgetKind: b.fy.kind,
    unit: '兆円',
    ...(b.fy.dataNote ? { dataNote: b.fy.dataNote } : {}),
    // 出典のURLがデータにないときは、出典の書き方だけでも渡す
    ...(!b.sources.length && b.fy.srcShort ? { sourceNote: b.fy.srcShort } : {})
  };
}

function trendOf(b: Budget, trend: number[] | undefined): { year: number; v: number; text: string }[] | undefined {
  if (!trend?.length) return undefined;
  const years = b.fy.years.slice(-trend.length);
  if (years.length !== trend.length) return undefined;
  // 推移は兆円に丸めた値なので、1兆円に満たなくても億円にはしない（amountText）
  return trend.map((v, i) => ({ year: years[i] as number, v, text: amountText({ v }) }));
}

/** 一般会計の総額（兆円）。正確な金額があればそれ（割合の分母） */
const totalOf = (b: Budget): number => choOf({ v: b.fy.total, exact: b.fy.exact });

/**
 * 金額（v はデータの兆円の値のまま）。文字・割合・1人あたりは、公表の正確な金額から出す（画面と同じ書き方。text.ts の amountText）。
 * 1兆円に満たない項目の億円は、公表の金額を億円に四捨五入したもの（0.01兆円に丸めた v から出すと、雇用・労災が 500億円になる。公表は456億円）
 */
const amount = (b: Budget, x: Amountish) => ({ v: x.v, text: amountText(x), shareOfTotal: pct(choOf(x), totalOf(b)), perPerson: perPerson(choOf(x), b.fy.pop) });

/** 億円の整数を「3,153億円」「8兆6,691億円」と書く（符号なし。画面の書き方と同じ） */
function okuText(oku: number): string {
  const cho = Math.floor(oku / 10000);
  const rest = oku - cho * 10000;
  if (!cho) return `${rest.toLocaleString('ja-JP')}億円`;
  return `${cho.toLocaleString('ja-JP')}兆${rest ? rest.toLocaleString('ja-JP') + '億' : ''}円`;
}

type Exact = NonNullable<Budget['fy']['exact']>;

/**
 * 前年度の当初予算からの増減。データの正確な金額（exact：資料の千円・百万円の値を億円に直したもの）の差だけから出す。
 * 推移（trend）は兆円に丸めた値なので、その差は公表の増減とずれることがある。正確な金額のない項目は undefined。
 * 差は億円に四捨五入（1億円に満たなければ「1億円未満」）、率は小数第1位まで（0.05%に満たなければ「0.1%未満」）。画面（web の lib/flowDetail.ts）と同じ書き方
 */
function changeOf(b: Budget, e: Exact | undefined) {
  if (!e) return undefined;
  const cur = Math.round(e.oku * 1e5);
  const prev = Math.round(e.okuPrev * 1e5);
  const sen = cur - prev;
  const sign = sen > 0 ? '+' : '−';
  const oku = Math.round(Math.abs(sen) / 1e5);
  const r = prev > 0 ? (Math.abs(sen) / prev) * 100 : null;
  return {
    base: '前年度の当初予算',
    previous: okuText(Math.round(prev / 1e5)),
    current: okuText(Math.round(cur / 1e5)),
    change: sen === 0 ? '増減なし' : sign + (oku ? okuText(oku) : '1億円未満'),
    rate: sen === 0 || r == null ? null : r < 0.05 ? '0.1%未満' : sign + r.toFixed(1) + '%',
    where: `${b.sources.find(s => s.id === e.src)?.name ?? ''} ${e.where}`.trim()
  };
}

/** 一覧の行に付ける増減（「+3,153億円（+3.6%）」）。正確な金額のない項目は付けない */
function changeShort(b: Budget, e: Exact | undefined): { change?: string } {
  const c = changeOf(b, e);
  return c ? { change: c.rate ? `${c.change}（${c.rate}）` : c.change } : {};
}

function relatedProjects(data: DataStore, cats: string[] | undefined) {
  if (!cats?.length) return undefined;
  const idx = data.rsIndex();
  if (!idx) return { available: false, note: NOT_LOADED + '（行政事業レビュー）' };
  const want = new Set(cats);
  const hits = idx.list.filter(p => want.has(p.item.c)).map(p => p.item).sort((a, b) => b.b - a.b);
  return {
    matchedBy: `行政事業レビューの「主要経費」が ${cats.join('・')} の事業`,
    total: hits.length,
    top: hits.slice(0, 5).map(p => projectLite(idx, p)),
    caveats: RS_CAVEATS
  };
}

function budgetEntryResult(data: DataStore, b: Budget, e: BudgetEntry): ToolResult {
  const base = budgetBase(b);
  if (e.kind === 'src') {
    const s = e.src;
    return {
      found: true,
      kind: '財源',
      ...base,
      id: s.id,
      name: s.name,
      amount: { v: s.v, text: amountText(s), shareOfRevenue: pct(choOf(s), totalOf(b)) },
      tax: !!s.tax,
      desc: s.desc,
      ...(s.exact ? { changeFromPreviousYear: changeOf(b, s.exact) } : {}),
      ...(trendOf(b, s.trend) ? { trend: trendOf(b, s.trend) } : {}),
      sources: budgetSources(b, [s.exact?.src])
    };
  }
  if (e.kind === 'use') {
    const u = e.use;
    const items = [...(u.drill?.items ?? [])].sort((x, y) => y.v - x.v);
    return {
      found: true,
      kind: '使いみち（主要経費）',
      ...base,
      id: u.id,
      name: u.name,
      longName: u.long || u.name,
      theme: themeName(data, u.theme),
      amount: amount(b, u),
      desc: u.desc,
      ...(u.exact ? { changeFromPreviousYear: changeOf(b, u.exact) } : {}),
      ...(trendOf(b, u.trend) ? { trend: trendOf(b, u.trend) } : {}),
      breakdown: items.map(d => ({ id: d.id, name: d.name, text: amountText(d), shareOfGroup: pct(choOf(d), choOf(u)), ...changeShort(b, d.exact) })),
      sources: budgetSources(b, [u.src, u.exact?.src, ...items.map(d => d.src)])
    };
  }
  const d = e.item;
  const rel = relatedProjects(data, d.cats);
  return {
    found: true,
    kind: '内訳',
    ...base,
    id: d.id,
    name: d.name,
    parent: { id: e.parent.id, name: e.parent.name },
    amount: { ...amount(b, d), shareOfGroup: pct(choOf(d), choOf(e.parent)) },
    ...(d.exact ? { changeFromPreviousYear: changeOf(b, d.exact) } : {}),
    desc: d.desc,
    ...(d.cats?.length ? { categories: d.cats } : {}),
    ...(rel ? { projects: rel } : {}),
    sources: dedupeSources([...budgetSources(b, [d.src, e.parent.src, d.exact?.src]), ...(rel && 'total' in rel ? [rsSource(data.rsIndex())] : [])])
  };
}

/* ---------- 事業（行政事業レビュー） ---------- */

const rsSource = (idx: RsIdx | null): SourceLink => ({ name: idx?.source.name ?? '行政事業レビュー見える化サイト', url: idx?.source.url ?? 'https://rssystem.go.jp' });

/**
 * 執行率（％）がこれを超える年度は、シートの数字が合わない：執行額が、歳出予算現額（使えたお金）より多く書かれている。
 * 記入のまちがいかもしれないので、その執行率は事実として返さない（web の src/lib/project.ts の RATE_LIMIT と同じ決まり）。
 * シートの執行率は小数第1位まで。執行額を千円に丸めた端数でわずかに上回る年度は 100.0% と書かれているので、合うものとする
 */
export const RATE_LIMIT = 100;

/** 執行率がないときは、執行額 ÷ 歳出予算現額 で確かめる（web と同じく、小数第1位に丸めて） */
const rateOver = (rate: number | null | undefined, available?: number | null, executed?: number | null): boolean => {
  if (rate != null) return Number.isFinite(rate) && rate > RATE_LIMIT;
  return available != null && available > 0 && executed != null && Math.round((executed / available) * 1000) / 10 > RATE_LIMIT;
};

/** 執行率の代わりに返す、合わないことの知らせ */
export const RATE_UNRECONCILED =
  'シートの数字が合いません：執行額が、歳出予算現額（使えたお金）より多く書かれています。記入のまちがいかもしれないので、執行率は出していません。公式のレビューシートで確かめてください。';

function projectLite(idx: RsIdx, p: RsProjectLite) {
  const over = rateOver(p.r);
  return {
    id: p.id,
    name: p.n,
    ministry: ministryName(idx, p.m),
    category: p.c,
    budget: fmtYen(p.b),
    ...(p.g !== p.b ? { generalAccount: fmtYen(p.g) } : {}),
    lastYearExecuted: fmtYen(p.e),
    lastYearRate: p.r == null || over ? null : p.r + '%',
    ...(over ? { lastYearCheck: RATE_UNRECONCILED } : {}),
    nextRequest: fmtYen(p.q)
  };
}

const YEAR_KEYS = ['initial', 'supplementary', 'carriedIn', 'reserve', 'available', 'executed'] as const;

function yearRow(y: RsProject['years'][number]) {
  const row: Record<string, string | number | null> = { year: y[0] };
  YEAR_KEYS.forEach((k, i) => {
    const v = y[i + 1] as number | null;
    if (v != null && (v !== 0 || k === 'initial' || k === 'executed')) row[k] = fmtYen(v);
  });
  const over = rateOver(y[7], y[5] ?? y[1] + y[2] + y[3] + y[4], y[6]);
  row.rate = y[7] == null || over ? null : y[7] + '%';
  if (over) row.check = RATE_UNRECONCILED;
  row.request = fmtYen(y[8]);
  return row;
}

/* ---------- 動き・案件 ---------- */

/** 締切まで受け付ける段階の名前（収集システムの段階の名前：collector/src/classify.ts の STAGES）と、状態を言わない呼び名 */
const CALL_STEP: Readonly<Record<string, '公募' | '意見募集'>> = { 公募中: '公募', 公募: '公募', 意見募集: '意見募集' };

/** 段階の呼び名を、状態を言わない名前に（「公募中」→「公募」。ほかはそのまま）。いまの状態は callNow が、きょうの日付で決める */
const stepName = (step: string | undefined): string | null => (step == null ? null : (CALL_STEP[step] ?? step));

/** 締切の日付がなくて、受け付けているかどうかを決められないときの status */
export const CALL_UNKNOWN = '締切の日付が分からないため、いま受け付けているかどうかは分かりません（一次情報で確かめてください）';

/** 公募・意見募集の状態の伝え方（動き・案件を返す道具の説明に入れる） */
const CALL_RULE =
  '公募・意見募集には、きょう（today）と締切をくらべて決めた状態（status・openNow）が付きます。締切は、deadlineTime（「17時」など）があれば、deadline の日のその時刻までです。' +
  'status のとおりに伝え、締切を過ぎたもの（openNow が false）を「公募中」「意見募集中」「受付中」と言わないでください。' +
  'openNow がないものは、受付中かどうかを言い切らないでください。';

/** 公募・意見募集の、きょうの状態。status は、そのまま伝えられることば（「公募中」「公募は終了」「意見募集中」「意見募集は終了」） */
interface CallNow {
  stage: '公募' | '意見募集';
  status: string;
  openNow?: boolean;
  deadline?: string;
  /** 締切の時刻（「17時」。日本時間）。記録に無ければ、その日の終わりまで */
  deadlineTime?: string;
  daysLeft?: number;
}

/** 段階の名前のほか：きょうの状態と締切 */
const callState = ({ stage: _stage, ...state }: CallNow): Omit<CallNow, 'stage'> => state;

/** 動きの締切と、記録にあれば、その時刻 */
const deadlineOf = (u: Pick<UpdateItem, 'deadline' | 'deadlineTime'>): { deadline?: string; deadlineTime?: string } => {
  const time = clockText(u.deadlineTime);
  return u.deadline ? { deadline: u.deadline, ...(time ? { deadlineTime: time } : {}) } : {};
};

/** 締切（day）を過ぎたか。時刻（time：HH:MM）が記録にある締切は、その日のうちでも、その時刻から（画面の lib/timeUp.ts と同じ決まり） */
const isPast = (day: string, time: string | null | undefined, { today, now }: Clock): boolean => day < today || (now != null && (closeMoment(day, time) ?? Infinity) <= now);

/**
 * 公募・意見募集の動きが、きょう（日本時間）どうなっているか。締切をいまとくらべて決める（締切の日の、その時刻までは受付中）。
 * 収集したときの段階の名前（「公募中」「意見募集」）を、締切を過ぎてからも、いまの状態として伝えないため。
 * 画面も同じ決め方をする（web/src/lib/updates.ts の callState）。
 * 公募・意見募集の段階でない動きは null。締切の日付がない・読めないものは、状態を決めない（CALL_UNKNOWN）
 */
function callNow(u: Pick<UpdateItem, 'stage' | 'deadline' | 'deadlineTime'>, clock: Clock): CallNow | null {
  const s = u.stage;
  if (!s) return null;
  const stage = CALL_STEP[s.steps[s.index] ?? ''] ?? CALL_STEP[s.label];
  if (!stage) return null;
  const deadline = u.deadline;
  if (!deadline || !YMD_RE.test(deadline) || Number.isNaN(Date.parse(`${deadline}T00:00:00Z`))) return { stage, status: CALL_UNKNOWN };
  if (isPast(deadline, u.deadlineTime, clock)) return { stage, status: `${stage}は終了`, openNow: false, ...deadlineOf(u) };
  return { stage, status: `${stage}中`, openNow: true, ...deadlineOf(u), daysLeft: daysBetween(clock.today, deadline) };
}

/** 動きの段階と締切。公募・意見募集は、きょうの状態（status・openNow）を付け、段階の名前では状態を言わない */
function stageFields(u: UpdateItem, clock: Clock): Record<string, string | number | boolean> {
  const call = callNow(u, clock);
  if (call) return { ...call };
  return {
    ...(u.stage ? { stage: u.stage.label || u.stage.steps[u.stage.index] } : {}),
    ...deadlineOf(u)
  };
}

/**
 * 審議が止まった（もう動かない）法案の審議状況のことば（撤回・審議未了・否決・廃案・本院議了・参議院議了・議決不要。閉会中審査は入れない）。
 * 収集システム（collector/src/derive/matters.ts の STOPPED）・画面（web/src/lib/updates.ts の STOPPED）と同じ並び（そろっていることはテストで確かめる）
 */
export const STOPPED = /撤回|未了|否決|廃案|本院議了|参議院議了|議決不要/;

type MatterStopNow = { label: string; event: Matter['events'][number] | null };

/**
 * 審議が止まった案件なら、止まった状態のことば（label）と、止まったことを記録した出来事（event：文に止まったことばのある、いちばん新しい出来事）。
 * ことばは、収集システムが付けた止まった印（Matter.stop。一覧の審議状況「参議院議了」）。印はどの案件でも読む。
 * 印が無いときに読むのは、国会の議案の案件（origin が bill）だけ：案件と同じIDの動きの段階の呼び名（収集システムが印を付けるのと同じ、
 * 一覧の審議状況）。それも無い前のファイルでは、いちばん新しい出来事の文の中のことば（画面の matterStop と同じ）。
 * 人が定義した案件（curated）の出来事の文には、集めた発表の題（「参院予算委、野党の組み替え動議を否決」は、案件の審議が止まったことではない）も入り、
 * 収集システムも止まった印を付けないので、文に「否決」「未了」などがあっても止まったとは読まない（読むと、答えから次の節目が消える）。
 * 成立の段階に着いた法案の文も、止まったとは読まない（参議院で否決されたあと、衆議院の再可決で成立した法案。画面の matterStop と同じ）。
 * 動いている案件は null
 */
function matterStop(data: DataStore, m: Matter): MatterStopNow | null {
  const byNewest = m.events.map((e, idx) => ({ e, idx })).sort((a, b) => (a.e.date < b.e.date ? 1 : a.e.date > b.e.date ? -1 : b.idx - a.idx));
  const recorded = byNewest.find(({ e }) => STOPPED.test(e.text))?.e ?? null;
  const mark = m.stop?.trim();
  if (mark) return { label: mark, event: recorded };
  if (m.origin !== 'bill') return null;
  const enacted = m.steps.indexOf('成立');
  if (enacted >= 0 && m.cur >= enacted) return null;
  const own = data.updates()?.byId.get(m.id)?.stage?.label.trim();
  if (own && STOPPED.test(own)) return { label: own, event: recorded };
  const top = byNewest[0];
  const hit = top ? STOPPED.exec(top.e.text) : null;
  return top && hit ? { label: hit[0], event: top.e } : null;
}

/** 審議が止まった案件の返し方：審議状況のことばと、止まったことを記録した出来事。この先のことは言わない（記録に無い） */
const stoppedOut = (s: MatterStopNow) => ({
  status: s.label,
  ...(s.event ? { date: s.event.date, event: s.event.text } : {}),
  note: `審議が止まった法案です（審議状況「${s.label}」）。記録にあるのはここまでで、次の段階や時期は、記録からは言えません。`
});

/**
 * 成立した法律の公布を閣議で決めたことの出来事の文。収集システム（collector/src/sources/shugiin.ts の CABINET_PROMULGATION）が、
 * 首相官邸の閣議案件の欄から、成立の段階に置いて加える。画面（web/src/lib/updates.ts の CABINET_PROMULGATION）と同じ文
 * （そろっていることはテストで確かめる）。成立のあとに起きたことで、成立した日でも、公布の日でもない
 */
export const CABINET_PROMULGATION = '閣議で公布を決定';

/** 出来事が、置いた段階に着いたことの記録か（画面の marksStep と同じ）。閣議で公布を決めたことは、成立の段階に置くが、成立した日の記録ではない */
const marksStep = (e: { text: string }): boolean => e.text !== CABINET_PROMULGATION;

/**
 * 案件のいまの段階。画面と同じ読み方とことば（web/src/lib/updates.ts の matterStage）：cur は、着いた段階のうち、いちばん先のもの。
 * cur より先の段階に出来事があれば、そのうちいちばん先の段階へ向けて進めているところ（toward。まだ着いていない）。
 * ことば（word）は、立っている段階の、案件の動き（案件と同じIDの動きと、ひも付いた動き）の段階の呼び名のうち、いちばん新しいもの
 * （「政府案を編成中」「参議院で審議中」）。無ければ段階の名前で、進めている段階なら「…に向けて進行中」（着いたように読ませない）。
 * 審議が止まった案件（stop：matterStop）は、先の段階へ進めているところとしては読まず、止まった段階のことばは、止まったことを記録した出来事の文
 * （「参議院で否決」。審議状況の「参議院議了」は stop で返す）。
 * 記録に出来事があるのに、立っている段階に着いたことの記録（marksStep）が1つも無ければ undated（一覧では「成立」なのに、成立させた議決の日が
 * 記録に無い法案。成立の段階に、閣議で公布を決めたことしか無い法案も同じ。画面の matterStage の undated と同じ）。
 * そのとき updatedAt は、ほかの出来事（ほかの段階の出来事や、閣議で公布を決めた日）の日で、いまの段階の日ではない（undatedNote で言う）
 */
function matterNow(data: DataStore, m: Matter): { word: string | null; reached: number; toward: number | null; stop: MatterStopNow | null; undated: boolean; reachedOn: string | null } {
  const n = m.steps.length;
  if (!n) return { word: null, reached: 0, toward: null, stop: null, undated: false, reachedOn: null };
  const reached = Math.min(n - 1, Math.max(0, Math.round(Number.isFinite(m.cur) ? m.cur : 0)));
  const stop = matterStop(data, m);
  const ahead = stop ? [] : m.events.filter(e => Number.isInteger(e.at) && e.at > reached && e.at < n).map(e => e.at);
  const toward = ahead.length ? Math.max(...ahead) : null;
  const at = toward ?? reached;
  const up = data.updates();
  // 動きの段階は、名前で引く（議員が提出した法案のように、案件の段階の並びを置き直したあとも、前の並びのままの動きの呼び名を引けるように）
  const own = [m.id, ...m.updateIds]
    .map(id => up?.byId.get(id))
    .filter((u): u is UpdateItem => !!u?.stage && u.stage.steps[u.stage.index] === m.steps[at])
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  const step = stepName(m.steps[at]) ?? '';
  const label = stop?.event && stop.event.at === at ? stop.event.text : own?.stage ? (stepName(own.stage.label.trim() || step) ?? step) : step;
  const undated = m.events.length > 0 && !m.events.some(e => e.at === at && marksStep(e));
  // いまの段階に着いた日：その段階に置いた、着いたことの記録（marksStep）のうち、いちばん新しい日（成立なら、成立させた議決の日）。
  // 進めている段階（toward）には、まだ着いていないので無し
  const reachedOn = toward == null ? (m.events.filter(e => e.at === at && marksStep(e) && e.date).map(e => e.date).sort().pop() ?? null) : null;
  return { word: toward != null && label === step ? `${step}に向けて進行中` : label, reached, toward, stop, undated, reachedOn };
}

/** いまの段階の日付が記録に無い案件（matterNow の undated）に添える1文。updatedAt を、いまの段階の日として答えさせない */
const undatedNote = (m: Matter, now: { reached: number; toward: number | null }): string => {
  const step = stepName(m.steps[now.toward ?? now.reached]) ?? '';
  return `いまの段階（${step}）の日付は、この記録にはまだありません。updatedAt は、記録にあるほかの出来事の日で、${step}の日ではありません。`;
};

/**
 * いまの段階の日についての欄（list_matters・search の案件・get_matter で同じ）。updatedAt（いちばん新しい出来事の日）を、いまの段階の日として
 * 読ませない：日付が記録に無ければ stageDate（そのことを言う1文）。着いた日（reachedOn）が updatedAt と違えば stageReachedOn（着いた日）。
 * 成立した法律の updatedAt が、成立のあとに閣議で公布を決めた日になっているとき、成立した日は stageReachedOn で言う（画面の検索の行と同じ日：web の lastMarked）
 */
const stageDateFields = (m: Matter, now: { reached: number; toward: number | null; undated: boolean; reachedOn: string | null }): { stageDate?: string; stageReachedOn?: string } =>
  now.undated ? { stageDate: undatedNote(m, now) } : now.reachedOn && now.reachedOn !== m.updatedAt ? { stageReachedOn: now.reachedOn } : {};

/** 案件のいまの段階が公募・意見募集のとき、その段階の動き（案件と同じIDの動き、ひも付いた動き）の締切から決めた、きょうの状態 */
function matterCall(data: DataStore, m: Matter, clock: Clock): Omit<CallNow, 'stage'> | null {
  if (!CALL_STEP[m.steps[m.cur] ?? '']) return null;
  const up = data.updates();
  for (const id of [m.id, ...m.updateIds]) {
    const u = up?.byId.get(id);
    const call = u ? callNow(u, clock) : null;
    if (call?.openNow != null) return callState(call);
  }
  // 締切の分かる動きがひも付いていない：受け付けているかどうかは決めない
  return { status: CALL_UNKNOWN };
}

function updateLite(data: DataStore, u: UpdateItem, clock: Clock) {
  return {
    id: u.id,
    date: u.date,
    type: TYPE_NAMES[u.type] ?? u.type,
    theme: themeName(data, u.theme),
    title: u.title,
    summary: clip(u.summary, 140),
    ministry: u.ministry,
    ...stageFields(u, clock),
    ...(u.amount ? { amount: u.amount } : {}),
    ...(u.noise ? { routine: true } : {})
  };
}

/** 目安の時期を過ぎた次の節目に添える一文（画面の web/src/lib/matters.ts の NEXT_PAST と同じ文。そろっていることはテストで確かめる） */
export const NEXT_PAST = 'この時期は過ぎましたが、その後の記録は、まだありません';

/** 次の節目：何が・いつ（目安）と、添える一文。目安の時期（until）を過ぎていれば、過ぎたことと、記録が無いことを言う */
function nextOut(n: NonNullable<Matter['next']>, today: string): { what: string; when: string; note?: string } {
  const past = !!n.until && today > n.until;
  const note = `${n.note?.trim() ?? ''}${past ? `${NEXT_PAST}。` : ''}`;
  return { what: n.what, when: n.when, ...(note ? { note } : {}) };
}

function matterLite(data: DataStore, m: Matter, clock: Clock) {
  // いまの段階のことばは、画面と同じ（matterNow）。進めている段階（まだ着いていない）があれば、着いた段階も添える
  const now = matterNow(data, m);
  return {
    id: m.id,
    title: m.title,
    type: TYPE_NAMES[m.type] ?? m.type,
    theme: themeName(data, m.theme),
    stage: now.word,
    ...(now.toward != null ? { reached: stepName(m.steps[now.reached]) } : {}),
    ...matterCall(data, m, clock),
    progress: `${now.reached + 1}/${m.steps.length}`,
    updatedAt: m.updatedAt,
    ...stageDateFields(m, now),
    // 審議が止まった案件は、止まった記録だけ（次の節目は言わない）
    ...(now.stop ? { stopped: stoppedOut(now.stop) } : m.next ? { next: nextOut(m.next, clock.today) } : {}),
    openPoints: m.open?.length ?? 0,
    ...(m.top ? { active: true } : {})
  };
}

/* ---------- 制度 ---------- */

/** 2つの日付（YYYY-MM-DD）の間の日数 */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** 締切より前の手順の期限のうち、過ぎたもの（いちばん遅いもの）と、まだのもの（いちばん近いもの） */
function cutoffState(p: Prog, today: string) {
  const list = [...(p.cutoffs ?? [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { passed: list.filter(c => c.date < today).at(-1), next: list.find(c => c.date >= today) };
}

/** きょうの日付と、いまの時刻（ToolContext） */
type Clock = Pick<ToolContext, 'today' | 'now'>;

/** 制度の締切の時刻（受付の文の「12月15日 17時まで」の「17時」）。書かれていなければ '' */
const hourOf = (p: Prog): string => clockText(saidTime(p.statusText));

/** 制度の締切を過ぎたか */
const pastDeadline = (p: Prog, clock: Clock): boolean => !!p.deadline && isPast(p.deadline, saidTime(p.statusText), clock);

function curatedOpen(p: Prog, clock: Clock): boolean {
  // soon：受付の前か、日程の発表待ち／closed：この年度（この回）の受付は終わった
  if (p.status === 'soon' || p.status === 'closed') return false;
  if (pastDeadline(p, clock)) return false;
  // 先に済ませる手順の期限を過ぎたら、すでに済ませた人しか申請できないので「いま受付中」とはしない
  return !cutoffState(p, clock.today).passed;
}

/** 受付が終わった回か：この回の受付が終わった（closed）か、締切を過ぎた（画面の lib/find.ts の isOver と同じ決まり） */
const curatedOver = (p: Prog, clock: Clock): boolean => p.status === 'closed' || pastDeadline(p, clock);

/** 受付の状態の文。締切や、先に済ませる手順の期限を過ぎたら、データの「受付中…」の文は使わない */
function curatedStatus(p: Prog, clock: Clock): string {
  const { today } = clock;
  if (p.status === 'soon' || p.status === 'closed') return p.statusText;
  // 文の中の日付は「12月15日（火）17時」の形（text.ts の dayText。docs/dates.md）
  const until = p.deadline ? `${dayText(p.deadline, today)}${hourOf(p)}` : '';
  if (pastDeadline(p, clock)) return `締切の${until}を過ぎました。次の受付は公式ページで確かめてください。`;
  const { passed } = cutoffState(p, today);
  if (passed) return `${passed.what}は${dayText(passed.date, today)}で締め切られました。すでに依頼した人だけが${until ? `、${until}までに` : ''}申請できます。`;
  return p.statusText;
}

/** 次に動くべき日：まだの手順の期限か、締切の近いほう */
function actBy(p: Prog, clock: Clock): string | undefined {
  const next = cutoffState(p, clock.today).next?.date;
  const deadline = pastDeadline(p, clock) ? undefined : p.deadline;
  return next && (!deadline || next <= deadline) ? next : deadline;
}

function programLite(p: Prog, clock: Clock) {
  const { today } = clock;
  return {
    id: p.id,
    name: p.name,
    // 前の名前で聞かれたとき、名前が変わったことを出典といっしょに伝えられるように
    ...(p.aka?.length ? { formerNames: p.aka.map(a => ({ name: a.name, now: a.now, source: a.src })) } : {}),
    kind: p.kind,
    audience: p.aud.map(a => AUD_NAMES[a] ?? a),
    who: p.who,
    amount: p.amt,
    amountNote: p.amtNote,
    by: p.by,
    status: curatedStatus(p, clock),
    openNow: curatedOpen(p, clock),
    ...(p.deadline
      ? { deadline: p.deadline, ...(hourOf(p) ? { deadlineTime: hourOf(p) } : {}), ...(pastDeadline(p, clock) ? {} : { daysLeft: daysBetween(today, p.deadline) }) }
      : {}),
    // 締切より前に済ませる手順の期限。「締切まであと◯日」より先に伝える
    ...(p.cutoffs?.length
      ? { cutoffs: p.cutoffs.map(c => ({ date: c.date, what: c.what, passed: c.date < today, ...(c.date >= today ? { daysLeft: daysBetween(today, c.date) } : {}) })) }
      : {}),
    ...(p.criteria?.length ? { criteria: p.criteria.slice(0, 4) } : {}),
    // 下書きのひな形がある（申請の準備に「下書き」の段階がある）。受付が終わった回には渡さない
    // （画面も、その回には下書きの段階を出さない：lib/apply.ts の applySteps。無い下書きを約束しない）
    ...(p.apply?.draft && !curatedOver(p, clock) ? { draftHelp: true } : {}),
    checkedAt: p.checkedAt ?? null,
    link: p.link
  };
}

/** 締切を過ぎていないか（受付前のものは含む） */
const jgrantNotClosed = (g: JGrant, clock: Clock): boolean => !g.end || !isPast(g.end, g.endTime, clock);

/** Jグランツの補助金の受付の状態（きょうの日付と、締切の時刻で決める） */
function jgrantStatus(g: JGrant, clock: Clock): '受付中' | '受付前' | '締切済み' {
  if (!jgrantNotClosed(g, clock)) return '締切済み';
  if (g.start && g.start > clock.today) return '受付前';
  return '受付中';
}
const jgrantOpen = (g: JGrant, clock: Clock): boolean => jgrantStatus(g, clock) === '受付中';

/** 補助金の並べ方：受付中 → 受付前 → 締切済み の順に、その中は締切の近い順（同じ日なら、時刻の早い順） */
function soonestGrant(clock: Clock): (a: JGrant, b: JGrant) => number {
  const rankOf = (g: JGrant): number => ['受付中', '受付前', '締切済み'].indexOf(jgrantStatus(g, clock));
  const endOf = (g: JGrant): string => closeOrder(g.end, g.endTime);
  return (a, b) => rankOf(a) - rankOf(b) || (endOf(a) < endOf(b) ? -1 : endOf(a) > endOf(b) ? 1 : 0);
}

/**
 * 新しく申し込む公募か。新しい申請を受け付けていない窓口（採択のあとの手続き・公募が終わった補助金・練習用など。JGrant.procedure）は、
 * Jグランツには「受付中」として載っているが、公募ではないので、補助金として数えない・並べない
 */
const jgrantIsCall = (g: JGrant): boolean => !g.procedure;

/** 地域で絞るときの、聞かれた地域の読み方 */
interface AreaAsked {
  /** 対象地域の記録とくらべる名前（都道府県・地方の名前か「全国」。読めなかったことばも、記録にそのままあれば合う） */
  places: string[];
  /** 答えで言う地域の名前（「大阪府と奈良県」）。どれも読めなければ '' */
  name: string;
  /** どう読んだか（地方に入る都道府県、市区町村では絞れないこと、読めなかったことば） */
  notes: string[];
}

const isPlace = (w: string): boolean => w === NATION || prefsOf(w).length > 0;
/** 地域の名前の、あいだに入ることば（「大阪府または奈良県」「大阪 or 奈良」）。どれも、市区町村の名前の中には無い */
const BETWEEN = /[、,/・&+\s]+|または|又は|もしくは|若しくは|および|及び|ならびに|並びに|\b(?:or|and)\b/i;
/** 「大阪と奈良」を分ける。「と」「や」は市区町村の名前の中にもある（「みやま市」）ので、分けたどれかが地域の名前のときだけ */
const splitAt = (mark: string, words: readonly string[]): string[] => words.flatMap(w => (w.split(mark).some(isPlace) ? w.split(mark) : [w]));
/** 「大阪か奈良」を分ける。「か」ではじまる市区町村は多い（「茨城県かすみがうら市」）ので、どちらも地域の名前のときだけ */
const splitOr = (w: string): string[] => (w.split('か').every(isPlace) ? w.split('か') : [w]);

/**
 * 聞かれた地域を読む：都道府県（「大阪」「大阪府」）と地方（「関西」「九州・沖縄」）の名前。いくつ並べてもよい（「大阪と奈良」「東京都、神奈川県」）。
 * 市区町村まで言われたら（「大阪府堺市」）、その都道府県として。画面の一覧・答えと同じ読み方（shared/regions.ts）
 */
function readArea(said: string): AreaAsked {
  const whole = said.normalize('NFKC').trim();
  const words = isPlace(whole) ? [whole] : splitAt('や', splitAt('と', whole.split(BETWEEN))).flatMap(splitOr).filter(Boolean);
  const places = new Set<string>();
  const notes: string[] = [];
  const unread: string[] = [];
  for (const w of words) {
    const inPref = isPlace(w) ? undefined : PREFS.find(p => w.startsWith(p));
    if (inPref) {
      notes.push(`市区町村では絞り込めないので、「${clip(w, 40)}」は${inPref}として見ました。市区町村の補助金は、query にその名前（「${clip(w.slice(inPref.length), 40)}」）を入れると、題からさがせます。`);
      places.add(inPref);
    } else if (isPlace(w)) places.add(regionOf(w) || prefsOf(w)[0] || w);
    else unread.push(w);
  }
  // 「全国」のものは、いつもいっしょに返す（「首都圏と全国」は「首都圏」）
  if (places.size > 1) places.delete(NATION);
  for (const p of places) if (prefsOf(p).length > 1) notes.push(`「${p}」は、${prefsOf(p).join('・')}として見ました。`);
  if (unread.length) {
    const only = places.size ? '地域の絞り込みには使っていません' : '対象が「全国」の補助金だけに絞り込みました';
    notes.push(`${unread.map(w => `「${clip(w, 40)}」`).join('')}は、都道府県や地方の名前として読めないので、${only}。市区町村の補助金は、area ではなく query にその名前を入れると、題からさがせます。`);
  }
  return { places: [...places, ...unread], name: [...places].join('と'), notes };
}

/** 地域で絞ったときの件数 */
interface AreaCounts {
  /** その地域が対象と記録されたもの */
  here: number;
  /** 記録は「全国」で、題にその地域の都道府県の名前（names）があるもの（「京都市企業立地…」） */
  titled: number;
  names: readonly string[];
  /** 全部（here と、対象が「全国」のもの） */
  total: number;
  /** ほかの条件（ことば・締切など）を外したときの、その地域が対象と記録されたもの */
  anyhow: number;
}

/** 地域で絞ったときの内訳：その地域のものと、対象が「全国」のもの（どこからでも申し込める）。混ぜた件数を、その地域の件数として言わないように */
function areaCounts({ name }: AreaAsked, { here, titled, names, total, anyhow }: AreaCounts): string {
  if (!name || name === NATION || !total) return '';
  if (here === total) return `Jグランツの${total}件は、どれも${name}が対象のものです。`;
  const named = titled ? `そのうち${titled}件は、題に${names.map(n => `「${n}」`).join('')}が入っています` : '';
  if (here)
    return `Jグランツの${total}件のうち、${name}が対象のものは${here}件で、ほかの${total - here}件は「全国」が対象です${named && `（${named}）`}。${name}のものを先に並べています。`;
  const none = anyhow
    ? `この条件に合うものの中に、${name}が対象と記録された補助金はありません（ほかの条件を外すと${anyhow}件あります）。`
    : `${name}が対象と記録された補助金はありません。`;
  return `${none}Jグランツの${total}件は、どれも「全国」が対象です。${named && `${named}（先に並べています）。`}`;
}

/** 除いた窓口のうち、わけを言う件数 */
const SHUT_NAMED = 3;

/**
 * 除いた窓口のうち、聞かれたことばに合い、公式の説明の文で受付が終わったと分かったもの（JGrant.told）の、そのわけ（画面の一覧の終わりの「除いたもの」と同じ文）。
 * 名前で聞かれた補助金が見つからないとき、「載っていない」ではなく、終わったことを出典の文で言えるように。ことばが無い・合うものが無ければ ''
 */
function shutWhy(shut: readonly Indexed<JGrant>[], query: string | undefined, today: string): string {
  const find = finder(query);
  if (!find.any) return '';
  return find
    .rank(shut, () => 0, g => !!g.told)
    .slice(0, SHUT_NAMED)
    .map(g => `「${g.title}」は、Jグランツの説明の文に「${g.told?.quote}」とあります（${dayText(g.told?.read ?? today, today)}に確認）。`)
    .join('');
}

function jgrantLite(g: JGrant, clock: Clock) {
  const { today } = clock;
  // 遠い仮の締切は、締切の定めがないものとして渡す（画面の「締切の定めなし」と同じ。日付だけを渡すと、締切として読まれる）
  const far = farDeadline(g.end, today);
  const time = far ? '' : clockText(g.endTime);
  return {
    id: g.id,
    title: g.title,
    area: g.area,
    maxAmount: capText(g.maxAmount) ?? '上限額の記載なし',
    status: jgrantStatus(g, clock),
    openNow: jgrantOpen(g, clock),
    start: g.start,
    end: far ? null : g.end,
    ...(time ? { endTime: time } : {}),
    // 締切が、Jグランツのページに出る日付とちがう補助金：そのわけ（画面のカードの、たたんだ文と同じ。web の src/lib/jgrants.ts の toldText）
    ...(g.told?.listed
      ? { endNote: `Jグランツの説明の文に「${g.told.quote}」とあります（${dayText(g.told.read, today)}に確認）。受付の終わりとして載っているのは、${dayText(g.told.listed, today)}${clockText(g.told.listedTime)}です。` }
      : g.end && far
        ? { endNote: `締切の定めなし（Jグランツの記載は${dayText(g.end, today)}）` }
        : g.end
          ? {}
          : { endNote: '締切の記載なし' }),
    ...(g.employees ? { employees: g.employees } : {}),
    url: g.url
  };
}

function datasetLite(c: CatalogItem, orgName: string) {
  return { id: c.id, title: c.t, org: orgName, formats: c.f, updated: c.m, files: c.n, url: `https://data.e-gov.go.jp/data/dataset/${encodeURIComponent(c.id)}` };
}

const unavailable = (what: string) => ({ available: false, note: `${NOT_LOADED}（${what}）`, total: 0, items: [] as unknown[], sources: [] as SourceLink[] });

/* ---------- 道具 ---------- */

const showFlow = tool({
  name: 'show_flow',
  title: 'お金の流れを表示する',
  summary: '予算の財源と使いみちの全体、または1つの分野の内訳を返します',
  label: 'お金の流れを調べています',
  description:
    '国の一般会計予算のお金の流れ（財源 → 使いみち）を返し、画面に図を表示します。id を省くと全体（財源と使いみちの一覧、総額に占める割合、人口1人あたり（総人口で割った値））。' +
    '使いみちの id（social・debt・local・defense・infra・edu・industry・other）を指定すると、その内訳。内訳や財源の id なら、その項目のページになります。' +
    '「予算の全体像」「何にいくら使っているか」「〇〇の内訳を見せて」と聞かれたら使います。金額の単位は兆円。いまの年度の当初予算だけです（どの年度かは、答えの year）。' +
    '前年度からの増減は change・changeFromPreviousYear（前年度の当初予算とくらべた、資料の正確な金額の差）を使い、推移（trend。兆円に丸めた値）の差から言わないでください。',
  input: z.object({
    id: idArg().optional().describe('使いみち・内訳・財源の id。省くと全体')
  }),
  handler: ({ id }, { data }) => {
    const b = data.budget();
    if (!b) return { ...unavailable('予算'), sources: [] };
    const base = budgetBase(b);
    if (!id) {
      return {
        ...base,
        total: {
          v: b.fy.total,
          text: amountText({ v: b.fy.total, exact: b.fy.exact }),
          perPerson: perPerson(totalOf(b), b.fy.pop),
          population: b.fy.popNote,
          ...(b.fy.exact ? { changeFromPreviousYear: changeOf(b, b.fy.exact) } : {})
        },
        revenue: [...b.src]
          .sort((x, y) => choOf(y) - choOf(x))
          .map(s => ({ id: s.id, name: s.name, text: amountText(s), share: pct(choOf(s), totalOf(b)), tax: !!s.tax, ...changeShort(b, s.exact) })),
        spending: [...b.use]
          .sort((x, y) => choOf(y) - choOf(x))
          .map(u => ({ id: u.id, name: u.name, text: amountText(u), share: pct(choOf(u), totalOf(b)), perPerson: perPerson(choOf(u), b.fy.pop), hasBreakdown: !!u.drill?.items.length, ...changeShort(b, u.exact) })),
        screen: { label: 'お金の流れを表示', action: { kind: 'view', view: 'flow' } },
        sources: budgetSources(b, [])
      };
    }
    const e = b.entries.find(x => x.item.id === id)?.item;
    if (!e) return { found: false, note: `「${id}」という項目は予算のデータにありません。id を省いて全体を見てください。`, sources: [] };
    const result = budgetEntryResult(data, b, e);
    const groupId = e.kind === 'use' ? e.id : e.kind === 'drill' ? e.parent.id : null;
    return {
      ...result,
      screen: {
        label: `お金の流れ › ${e.kind === 'drill' ? e.parent.name + ' › ' : ''}${e.name} を表示`,
        action: { kind: 'flow', id: e.id, drill: groupId !== null }
      }
    };
  }
});

const getBudgetItem = tool({
  name: 'get_budget_item',
  title: '予算の項目をくわしく見る',
  summary: '予算の項目1つ（または事業1件）の金額・割合・1人あたりの額・推移を返します',
  label: '予算の項目を調べています',
  description:
    '予算の1項目（使いみち・その内訳・財源）または行政事業レビューの事業1件について、金額、総額に占める割合、人口1人あたり（総人口で割った値）、推移（あれば）、説明、出典を返します。' +
    '「防衛費はいくら？」「年金にいくら使っている？」のように、特定の項目の金額を聞かれたら使います。id が分からなければ name に名前を入れます。' +
    '内訳に行政事業レビューの「主要経費」がひも付いていれば、その区分の大きな事業も返します。予算の金額は兆円、事業の金額は円です。' +
    '前年度からの増減は changeFromPreviousYear（前年度の当初予算とくらべた、資料の正確な金額の差と率。資料の場所つき）を使い、推移（trend。兆円に丸めた値）の差から言わないでください。',
  input: z.object({
    id: idArg().optional().describe('項目の id（例：defense、s-pension）か、予算事業ID（6桁）'),
    name: z.string().max(MAX.name).optional().describe('id が分からないときの名前（例：年金、消費税）')
  }),
  handler: ({ id, name }, { data }) => {
    if (id && /^\d{6}$/.test(id)) {
      const idx = data.rsIndex();
      if (!idx) return { ...unavailable('行政事業レビュー'), found: false };
      const hit = idx.byId.get(id);
      if (!hit) return { found: false, note: `予算事業ID ${id} の事業は見つかりません。`, sources: [] };
      return { found: true, kind: '事業（行政事業レビュー）', sheetYear: idx.sheetYear, ...projectLite(idx, hit.lite), more: 'くわしくは get_project', caveats: RS_CAVEATS, sources: [rsSource(idx)] };
    }
    const b = data.budget();
    if (!b) return { ...unavailable('予算'), found: false };
    let e = id ? b.entries.find(x => x.item.id === id)?.item : undefined;
    if (!e && (name || id)) {
      const find = finder(name ?? id);
      // 空白だけの名前では探さない（すべてに合ってしまうため）
      if (find.any) e = find.rank(b.entries, (x, y) => y.v - x.v)[0];
    }
    if (!e) return { found: false, note: '予算のデータに、その項目は見つかりません。show_flow で全体の一覧を見てください。', sources: [] };
    return budgetEntryResult(data, b, e);
  }
});

const listUpdates = tool({
  name: 'list_updates',
  title: '政策の動きを一覧する',
  summary: '政策の動きを、種類・分野・期間・発表元・ことばで絞り、新しい順に返します',
  label: '政策の動きを調べています',
  description:
    '各府省・国会・首相官邸の発表から集めた「政策の動き」（法律・予算・税・制度・補助金・その他の発表）を、新しい順に一覧します。' +
    '種類・分野・期間・発表元・ことばで絞り込めます。「最近の動き」「成立した法律」「社会保障の動き」「今週の発表」などを聞かれたら使います。' +
    '人事・入札・会議資料の掲載のような定型の発表は、includeNoise を true にしない限り外します。1件をくわしく見るときは get_update。' +
    CALL_RULE,
  input: z.object({
    type: z.enum([...UPDATE_TYPE_IDS, 'all']).optional().describe('種類：law 法律、budget 予算、tax 税、system 制度、grant 補助金、news その他の発表'),
    theme: z.enum([...THEME_IDS, 'all']).optional().describe('分野：social 社会保障、debt 国債、local 地方、defense 防衛、infra 公共事業・防災、edu 教育・科学、industry 産業・エネルギー・農業、whole 予算全体・税、other その他'),
    from: ymdArg('この日から（YYYY-MM-DD）'),
    to: ymdArg('この日まで（YYYY-MM-DD）'),
    days: daysArg('きょうから数えて、さかのぼる日数（from の代わり）'),
    ministry: z.string().max(MAX.name).optional().describe('発表元（府省の名前の一部でよい）'),
    query: wordsArg().optional().describe('ことば。空白で区切ると、すべてを含むもの'),
    includeNoise: z.boolean().optional().describe('定型の発表も含める'),
    limit: limitArg
  }),
  handler: (q, { data, today, now }) => {
    const idx = data.updates();
    if (!idx) return unavailable('政策の動き');
    const find = finder(q.query);
    const from = q.from ?? (q.days != null ? addDays(today, -Math.max(0, Math.round(q.days))) : undefined);
    const { type = 'all', theme = 'all', to, ministry } = q;
    const byType: Narrow<UpdateItem> | false = type !== 'all' && { without: `種類（${TYPE_NAMES[type]}）を外すと`, keep: u => u.type === type };
    const narrows = narrowsOf<UpdateItem>(
      !q.includeNoise && { without: '定型の発表も含めると', own: true, keep: u => !u.noise },
      byType,
      theme !== 'all' && { without: `分野（${themeName(data, theme)}）を外すと`, keep: u => u.theme === theme },
      (!!from || !!to) && { without: `期間（${from ? `${dayText(from, today)}から` : ''}${to ? `${dayText(to, today)}まで` : ''}）を外すと`, keep: u => (!from || u.date >= from) && (!to || u.date <= to) },
      !!ministry && { without: `発表元（${clip(ministry, 40)}）を外すと`, keep: u => looselyIncludes(u.ministry, ministry) }
    );
    // 新しい順の一覧なので、ことばで絞っても、合う順ではなく日付の順に並べる
    const pick = (by: Finder, keep: (u: UpdateItem) => boolean): UpdateItem[] => (by.any ? by.rank(idx.list, byDateDesc, keep).sort(byDateDesc) : idx.list.map(x => x.item).filter(keep));
    const hits = pick(find, allOf(narrows));
    const limit = capLimit(q.limit);
    const items = hits.slice(0, limit);
    const taxLaws = type === 'law' ? pick(finder(q.query), allOf(narrows.filter(n => n !== byType))).filter(u => isTaxLaw(u.type, u.stage?.steps)).length : 0;
    // 集めた発表は、新しいものだけがこの一覧に残る。それより前の期間を聞かれたら、そのことを言う（人が書いた主なものは、前のものもある）
    const oldest = idx.list.reduce((a, { item }) => (item.enriched !== 'curated' && (!a || item.date < a) ? item.date : a), '');
    const cut = !!oldest && (!!from || !!to) && (from ?? '') <= oldest;
    const dataNote = [
      cut ? `この一覧に残っている発表は、${dayText(oldest, today)}からのものです（それより前は、主なものだけ）。この期間の発表は、ほかにもあります。` : '',
      taxLaws ? taxLawNote(taxLaws) : ''
    ].join('');
    return {
      generatedAt: idx.generatedAt,
      today,
      ...noteOf(find, hits.length ? '' : emptyNote('政策の動き', idx.list, narrows, q.query)),
      ...(dataNote ? { dataNote } : {}),
      total: hits.length,
      limit,
      items: items.map(u => updateLite(data, u, { today, now })),
      sources: dedupeSources(items.flatMap(u => u.links.slice(0, 1)))
    };
  }
});

/** 税の法律か（種類は「税」で、国会で成立する段階のあるもの）。種類「法律」で絞ると入らないので、あることを言う */
const isTaxLaw = (type: string, steps: readonly string[] | undefined): boolean => type === 'tax' && !!steps?.includes('成立');
const taxLawNote = (n: number): string => `税の法律（${n}件）は、ここではなく、種類「税」（type: tax）に入れています。`;

const getUpdate = tool({
  name: 'get_update',
  title: '政策の動きを1件くわしく見る',
  summary: '政策の動き1件の要約・いまの段階・資料・一次情報のリンクを返します',
  label: '政策の動きをくわしく見ています',
  description:
    '政策の動き1件の全体を返します：要約、いまの段階、「何が変わる／だれに関係／いつから」（あれば）、発表に付いていた資料と、資料から作ったポイント（ページと元の文つき）、一次情報のリンク、関係する案件。' +
    'list_updates や search で見つけた動きについて、くわしく聞かれたら使います。' +
    CALL_RULE,
  input: z.object({ id: idArg().min(1).describe('動きのID（list_updates・search の結果の id）') }),
  handler: ({ id }, { data, today, now }) => {
    const idx = data.updates();
    if (!idx) return { ...unavailable('政策の動き'), found: false };
    const u = idx.byId.get(id);
    if (!u) return { found: false, note: 'そのIDの動きは見つかりません。list_updates か search で探してください。', sources: [] };
    const matter = data.matters()?.list.find(m => m.item.id === u.id || m.item.updateIds.includes(u.id))?.item;
    const docs = u.docs ?? [];
    const call = callNow(u, { today, now });
    return {
      found: true,
      today,
      id: u.id,
      date: u.date,
      type: TYPE_NAMES[u.type] ?? u.type,
      theme: themeName(data, u.theme),
      title: u.title,
      ...(u.originalTitle && u.originalTitle !== u.title ? { originalTitle: u.originalTitle } : {}),
      summary: u.summary,
      ministry: u.ministry,
      ...(u.amount ? { amount: u.amount } : {}),
      ...(u.stage ? { stage: { now: call?.stage ?? (u.stage.label || u.stage.steps[u.stage.index]), steps: u.stage.steps.map(stepName), index: u.stage.index } } : {}),
      ...(call ? callState(call) : deadlineOf(u)),
      ...(u.qa ? { whatChanges: u.qa.what, whoIsAffected: u.qa.who, when: u.qa.when } : {}),
      ...(docs.length ? { documents: docs.map(d => ({ title: d.title, kind: d.kind, url: d.url })) } : {}),
      ...(u.points?.length
        ? { points: u.points.map(p => ({ text: p.text, document: docs[p.doc]?.title ?? null, page: p.page, quote: p.quote, by: 'AIが資料から作成' })) }
        : {}),
      writtenBy: WRITTEN_BY[u.enriched] ?? u.enriched,
      ...(u.noise ? { routine: true } : {}),
      links: u.links,
      ...(matter ? { matter: { id: matter.id, title: matter.title, stage: matterNow(data, matter).word } } : {}),
      sources: dedupeSources([...u.links, ...docs.map(d => ({ name: d.title, url: d.url }))])
    };
  }
});

const findPrograms = tool({
  name: 'find_programs',
  title: '制度・補助金をさがす',
  summary: '制度とJグランツの補助金を、立場・地域・ことば・締切でさがします',
  label: '制度・補助金をさがしています',
  description:
    '個人・家庭・事業者などが使える制度と補助金をさがします。2種類を分けて返します：人が公式ページをもとに整えた主な制度（curated）と、Jグランツ（国の補助金の電子申請サイト）に載っている補助金（jgrants）。' +
    'Jグランツの補助金は、締切を過ぎたものを除いて返します（includeClosed で含められます）。受付前のものも含むので、項目ごとの status（受付中・受付前・締切済み）と openNow を伝えてください。' +
    '新しい申請を受け付けていない窓口（採択されたあとの手続き・公募が終わった補助金・練習用など）は返しません。' +
    '締切は、end の日の、endTime（「17時」など）があればその時刻まで、無ければその日の終わりまでです。締切の定めがない補助金は end が null で、endNote にそのわけがあります。maxAmount は、Jグランツに上限額として載っている額（丸めていません）です。事業全体の予算の額のこともあるので、「1件あたり」とは言わないでください。' +
    '立場・地域・ことば・いま受付中か・締切が何日以内か、で絞り込めます。「子育て世帯が使える制度は？」「東京都の中小企業向けの補助金」「締切が近い補助金」などを聞かれたら使います。' +
    'Jグランツの補助金には立場の情報がないので、立場では絞り込みません。対象になるかの判断はせず、条件は公式ページで確かめるよう伝えてください。' +
    '主な制度に cutoffs（締切より前に済ませる手順の期限）があるときは、締切までの日数（daysLeft）より先に、その期限と残りの日数を伝えてください。passed が true の期限を過ぎた制度は、その手順を済ませた人だけが申請できます（status のとおりに伝え、「受付中」とは言わないでください）。',
  input: z.object({
    audience: z.enum(AUD_IDS).optional().describe('立場：family 子育て世帯、person 個人、biz 事業者・中小企業、npo NPO・団体、local 自治体'),
    area: z.string().max(MAX.area).optional().describe('都道府県か地方の名前（例：東京都、関西、大阪と奈良）。Jグランツの対象地域で絞り込む（「全国」のものも、あとに並べる）'),
    query: wordsArg().optional().describe('ことば（例：省エネ 設備）'),
    openNow: z.boolean().optional().describe('いま受け付けているものだけ'),
    includeClosed: z.boolean().optional().describe('締切を過ぎたJグランツの補助金も含める（既定は含めない）'),
    deadlineWithinDays: daysArg('締切が、きょうから何日以内のものだけ'),
    source: z.enum(['all', 'curated', 'jgrants']).optional().describe('どちらから探すか（既定 all）'),
    limit: limitArg
  }),
  handler: (q, { data, today, now }) => {
    const clock = { today, now };
    const find = finder(q.query);
    const limit = capLimit(q.limit);
    const until = q.deadlineWithinDays != null ? addDays(today, Math.max(0, Math.round(q.deadlineWithinDays))) : null;
    const notes: string[] = [];
    const out: Record<string, unknown> = { today };
    const sources: SourceLink[] = [];

    if (q.source !== 'jgrants') {
      const curated = data.curated();
      if (!curated) out.curated = unavailable('制度');
      else {
        const { audience } = q;
        const narrows = narrowsOf<Prog>(
          !!audience && { without: `立場（${AUD_NAMES[audience]}）を外すと`, keep: p => p.aud.includes(audience) },
          !!q.openNow && { without: '「いま受付中」を外すと', keep: p => curatedOpen(p, clock) },
          !!until && { without: `締切（${dayText(until, today)}まで）を外すと`, keep: p => (d => !!d && d <= until)(actBy(p, clock)) }
        );
        const keep = allOf(narrows);
        const hits = find.any ? find.rank(curated, () => 0, keep) : curated.map(x => x.item).filter(keep);
        const items = hits.slice(0, limit);
        out.curated = { total: hits.length, items: items.map(p => programLite(p, clock)) };
        if (!hits.length) notes.push(emptyNote('主な制度', curated, narrows, q.query));
        sources.push(...items.flatMap(p => [p.link, ...(p.sources ?? [])]));
        if (q.area) notes.push('主な制度（curated）は国の制度で、地域では絞り込んでいません。');
        if (items.some(p => !p.checkedAt)) notes.push('checkedAt のない制度は、金額や条件を公式ページで確かめる前のものです。');
      }
    }
    if (q.source !== 'curated') {
      const jg = data.jgrants();
      if (!jg) out.jgrants = unavailable('Jグランツ');
      else {
        const calls = jg.list.filter(x => jgrantIsCall(x.item));
        const area = q.area?.trim() ? readArea(q.area) : null;
        // 対象地域の記録に、聞かれた地域があるもの（「全国」のものは、どこからでも申し込めるので、いっしょに返す）
        const isHere = (g: JGrant): boolean => !!area?.places.some(p => inArea(g.area, p));
        const coresOf = (g: JGrant): string[] => (area && !isHere(g) ? area.places.flatMap(p => coresInTitle(g.title, p)) : []);
        const byArea: Narrow<JGrant> | false = !!area && { without: `地域（${clip(q.area, 40)}）を外すと`, keep: g => isHere(g) || inArea(g.area, NATION) };
        const notClosed: Narrow<JGrant> | false = !q.includeClosed && { without: '締切を過ぎたものも含めると', own: true, keep: g => jgrantNotClosed(g, clock) };
        const narrows = narrowsOf<JGrant>(
          notClosed,
          byArea,
          !!q.openNow && { without: '「いま受付中」を外すと', keep: g => jgrantOpen(g, clock) },
          !!until && { without: `締切（${dayText(until, today)}まで）を外すと`, keep: g => !!g.end && jgrantNotClosed(g, clock) && g.end <= until }
        );
        const soonest = soonestGrant(clock);
        const pick = (by: Finder, keep: (g: JGrant) => boolean): JGrant[] => (by.any ? by.rank(calls, soonest, keep) : calls.map(x => x.item).filter(keep).sort(soonest));
        const found = pick(find, allOf(narrows));
        // 地域で聞かれたら、その地域のものが先（はじめの10件が「全国」のもので埋まらないように）。記録が「全国」でも、題にその地域の名前があるものは、その次に
        const here = found.filter(isHere);
        const titled = found.filter(g => coresOf(g).length > 0);
        const hits = [...here, ...titled, ...found.filter(g => !here.includes(g) && !titled.includes(g))];
        const items = hits.slice(0, limit);
        out.jgrants = { generatedAt: jg.generatedAt, total: hits.length, items: items.map(g => jgrantLite(g, clock)) };
        if (!hits.length) notes.push(emptyNote('Jグランツの補助金', calls, narrows, q.query));
        if (area) {
          const anyhow = calls.filter(x => isHere(x.item) && (!notClosed || notClosed.keep(x.item))).length;
          notes.push(...area.notes, areaCounts(area, { here: here.length, titled: titled.length, names: [...new Set(titled.flatMap(coresOf))], total: hits.length, anyhow }));
          // 対象の地域が一部しか記録に無いもの：聞かれた地域が対象か分からない（画面の「AIに聞く」と同じ文）
          const unsure = area.name && area.name !== NATION ? pick(finder(q.query), allOf(narrows.filter(n => n !== byArea))).filter(g => isPartialArea(g.area) && !isHere(g)) : [];
          if (unsure[0]) notes.push(`対象の地域が「${unsure[0].area}」のように一部しか記録に無いもの${unsure.length}件は、${area.name}が対象か分からないので、入れていません。`);
        }
        sources.push(...items.map(g => ({ name: `Jグランツ：${g.title}`, url: g.url })));
        if (q.audience) notes.push('Jグランツの補助金には立場の情報がないため、立場では絞り込んでいません。');
        if (!q.includeClosed) notes.push('Jグランツの補助金は、締切を過ぎたものを除いています。');
        const shut = jg.list.filter(x => !jgrantIsCall(x.item) && jgrantNotClosed(x.item, clock));
        if (shut.length) {
          notes.push(`Jグランツには、このほかに、新しい申請を受け付けていない窓口（採択されたあとの手続き・公募が終わった補助金・練習用など）が${shut.length}件載っています。受付中の補助金ではないので、除いています。${shutWhy(shut, q.query, today)}`);
        }
      }
    }
    const said = [find.said(), ...notes].filter(Boolean);
    if (said.length) out.notes = said;
    return { ...out, sources: dedupeSources(sources) };
  }
});

const search = tool({
  name: 'search',
  title: 'まとめて検索する',
  summary: '動き・制度・案件・予算・事業・データの目録を、ことばでまとめて探します',
  label: 'データ全体から探しています',
  description:
    'ことばで、政策の動き・制度と補助金・案件・予算の項目・行政事業レビューの事業・国のデータの目録をまとめて検索し、種類ごとに返します。' +
    '何について聞かれているか、どの道具で調べればよいかが分からないときに、最初に使います。空白で区切ると、すべてを含むものを探します（カタカナとひらがな、全角と半角、「厚労省」と「厚生労働省」のような書き方のちがいは区別しません）。' +
    CALL_RULE,
  input: z.object({
    query: queryArg('探すことば'),
    limit: z.number().min(1).max(MAX.limit).optional().describe('種類ごとに返す件数（既定5、最大10）')
  }),
  handler: ({ query, limit }, { data, today, now }) => {
    const clock = { today, now };
    const find = finder(query);
    const n = capLimit(limit, 5, 10);
    const groups: Record<string, unknown> = {};
    const sources: SourceLink[] = [];

    const up = data.updates();
    if (!up) groups.updates = unavailable('政策の動き');
    else {
      // 定型の発表は下げる
      const hits = find.rank(up.list, byDateDesc, () => true, u => (u.noise ? 0.4 : 1));
      groups.updates = { total: hits.length, items: hits.slice(0, n).map(u => updateLite(data, u, clock)) };
      sources.push(...hits.slice(0, n).flatMap(u => u.links.slice(0, 1)));
    }

    const cur = data.curated();
    const jg = data.jgrants();
    if (!cur && !jg) groups.programs = unavailable('制度');
    else {
      const mains = cur ? find.rank(cur, () => 0) : [];
      // 締切を過ぎた補助金と、新しい申請を受け付けていない窓口は出さない
      const grants = jg ? find.rank(jg.list, soonestGrant(clock), g => jgrantIsCall(g) && jgrantNotClosed(g, clock)) : [];
      // 主な制度が先。Jグランツの補助金もあれば、半分は残す（主な制度だけで埋まると、補助金が無いように見える）
      const shown = mains.slice(0, Math.max(n - grants.length, Math.ceil(n / 2)));
      groups.programs = {
        total: mains.length + grants.length,
        // 内訳：どちらから何件か。読めていないものは null（0件とは言わない）
        curatedTotal: cur ? mains.length : null,
        jgrantsTotal: jg ? grants.length : null,
        ...(cur && jg ? {} : { note: `${NOT_LOADED}（${cur ? 'Jグランツ' : '主な制度'}）` }),
        items: [
          ...shown.map(p => ({ from: '主な制度', ...programLite(p, clock) })),
          ...grants.slice(0, n - shown.length).map(g => ({ from: 'Jグランツ', ...jgrantLite(g, clock) }))
        ]
      };
      sources.push(...shown.map(p => p.link));
    }

    const mt = data.matters();
    if (!mt) groups.matters = unavailable('案件');
    else {
      const hits = find.rank(mt.list, (a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      groups.matters = { total: hits.length, items: hits.slice(0, n).map(m => matterLite(data, m, clock)) };
      sources.push(...hits.slice(0, n).flatMap(m => m.links.slice(0, 1)));
    }

    const b = data.budget();
    if (!b) groups.budget = unavailable('予算');
    else {
      const hits = find.rank(b.entries, (x, y) => y.v - x.v);
      groups.budget = {
        unit: '兆円',
        total: hits.length,
        items: hits.slice(0, n).map(e => {
          // 金額の文字と割合は、その項目の正確な金額から（画面と同じ書き方）
          const node = e.kind === 'src' ? e.src : e.kind === 'use' ? e.use : e.item;
          return { id: e.id, kind: e.kind === 'src' ? '財源' : e.kind === 'use' ? '使いみち' : '内訳', name: e.name, ...(e.kind === 'drill' ? { parent: e.parent.name } : {}), text: amountText(node), share: pct(choOf(node), totalOf(b)) };
        })
      };
      if (hits.length) sources.push(...budgetSources(b, []));
    }

    const rs = data.rsIndex();
    if (!rs) groups.projects = unavailable('行政事業レビュー');
    else {
      const hits = find.rank(rs.list, (x, y) => y.b - x.b);
      groups.projects = { total: hits.length, items: hits.slice(0, n).map(p => projectLite(rs, p)), caveats: RS_CAVEATS };
      if (hits.length) sources.push(rsSource(rs));
    }

    const cat = data.catalog();
    if (!cat) groups.datasets = unavailable('国のデータの目録');
    else {
      const hits = find.rank(cat.list, (x, y) => (x.m < y.m ? 1 : x.m > y.m ? -1 : 0));
      const items = hits.slice(0, n).map(c => datasetLite(c, cat.orgs.get(c.o)?.name ?? c.o));
      groups.datasets = { total: hits.length, items };
      sources.push(...items.map(i => ({ name: i.title, url: i.url })));
    }

    return { query, today, ...noteOf(find), groups, sources: dedupeSources(sources) };
  }
});

const listMatters = tool({
  name: 'list_matters',
  title: '案件の進み具合を一覧する',
  summary: '法案や予算の編成など、時間をかけて進む案件と、いまの段階を返します',
  label: '案件の進み具合を調べています',
  description:
    '時間をかけて進む案件（国会に出ている法案、来年度予算・補正予算の編成など）を一覧します。いまの段階、次に起きること、まだ決まっていないことの数を返します。' +
    '「いま国会で審議中の法案は？」「予算の編成はどこまで進んだ？」「追いかける価値のある動きは？」などを聞かれたら使います。1件をくわしく見るときは get_matter。' +
    CALL_RULE,
  input: z.object({
    type: z.enum(['law', 'budget', 'tax', 'system', 'grant']).optional().describe('種類'),
    theme: z.enum(THEME_IDS).optional().describe('分野'),
    query: wordsArg().optional().describe('ことば'),
    active: z.boolean().optional().describe('いま動いている主な案件だけ'),
    limit: limitArg
  }),
  handler: (q, { data, today, now }) => {
    const mt = data.matters();
    if (!mt) return unavailable('案件');
    const find = finder(q.query);
    const { type, theme } = q;
    const byType: Narrow<Matter> | false = !!type && { without: `種類（${TYPE_NAMES[type]}）を外すと`, keep: m => m.type === type };
    const narrows = narrowsOf<Matter>(
      byType,
      !!theme && { without: `分野（${themeName(data, theme)}）を外すと`, keep: m => m.theme === theme },
      !!q.active && { without: '「いま動いている主な案件だけ」を外すと', keep: m => !!m.top }
    );
    const pick = (by: Finder, keep: (m: Matter) => boolean): Matter[] => (by.any ? by.rank(mt.list, (a, b) => (a.updatedAt < b.updatedAt ? 1 : -1), keep) : mt.list.map(x => x.item).filter(keep));
    const hits = pick(find, allOf(narrows));
    const limit = capLimit(q.limit);
    const items = hits.slice(0, limit);
    const empty = hits.length ? '' : emptyNote('案件', mt.list, narrows, q.query);
    const taxLaws = type === 'law' ? pick(finder(q.query), allOf(narrows.filter(n => n !== byType))).filter(m => isTaxLaw(m.type, m.steps)).length : 0;
    return { generatedAt: mt.generatedAt, today, ...noteOf(find, empty), ...(taxLaws ? { dataNote: taxLawNote(taxLaws) } : {}), total: hits.length, limit, items: items.map(m => matterLite(data, m, { today, now })), sources: dedupeSources(items.flatMap(m => m.links.slice(0, 1))) };
  }
});

const getMatter = tool({
  name: 'get_matter',
  title: '案件を1件くわしく見る',
  summary: '案件1件の経過、まだ決まっていないこと、次の節目を返します',
  label: '案件の経過を調べています',
  description:
    '案件1件の全体を返します：段階の並びといまの段階、日付つきの出来事、まだ決まっていないこと（発表で「未定」とされたものか、発表に書かれていないものかの区別と、元の言葉）、次の節目、一次情報。' +
    '「この法案はいまどうなっている？」「何がまだ決まっていない？」「次はいつ動く？」と聞かれたら使います。' +
    CALL_RULE,
  input: z.object({ id: idArg().min(1).describe('案件のID（list_matters・search の結果の id）') }),
  handler: ({ id }, { data, today, now: at }) => {
    const mt = data.matters();
    if (!mt) return { ...unavailable('案件'), found: false };
    const m = mt.byId.get(id);
    if (!m) return { found: false, note: 'そのIDの案件は見つかりません。list_matters か search で探してください。', sources: [] };
    const up = data.updates();
    // いまの段階のことばは、画面と同じ（matterNow）。index は着いた段階。進めている段階があれば、着いた段階の名前も
    const now = matterNow(data, m);
    const related = m.updateIds.slice(0, 10).flatMap(uid => {
      const u = up?.byId.get(uid);
      return u ? [{ id: u.id, date: u.date, title: u.title }] : [];
    });
    return {
      found: true,
      id: m.id,
      title: m.title,
      type: TYPE_NAMES[m.type] ?? m.type,
      theme: themeName(data, m.theme),
      origin: m.origin === 'bill' ? '国会の議案から自動で組み立てた' : '人が定義し、動きを自動でひも付けた',
      steps: m.steps.map(stepName),
      stage: { now: now.word, index: now.reached, ...(now.toward != null ? { reached: stepName(m.steps[now.reached]) } : {}) },
      ...matterCall(data, m, { today, now: at }),
      ...(m.amount ? { amount: m.amount } : {}),
      ...(m.summary ? { summary: m.summary } : {}),
      ...(m.qa ? { whatChanges: m.qa.what, whoIsAffected: m.qa.who, when: m.qa.when } : {}),
      events: m.events.map(e => ({ date: e.date, stage: stepName(m.steps[e.at]), text: e.text, ...(e.links?.length ? { links: e.links } : {}) })),
      open: (m.open ?? []).map(p => ({
        question: p.q,
        basis: p.basis === 'said' ? '発表で「未定」とされている' : '発表に書かれていない',
        ...(p.quote ? { quote: p.quote } : {}),
        decidedAt: stepName(m.steps[p.at]),
        ...(p.due ? { due: p.due } : {}),
        writtenBy: p.by === 'ai' ? 'AI' : '人'
      })),
      // 審議が止まった案件は、審議状況と止まったことを記録した出来事だけ。次の節目は返さない（記録に無い先のことを言わない）
      ...(now.stop
        ? { stopped: stoppedOut(now.stop) }
        : m.next
          ? { next: { ...nextOut(m.next, today), stage: stepName(m.steps[m.next.at]) } }
          : {}),
      updatedAt: m.updatedAt,
      ...stageDateFields(m, now),
      relatedUpdates: related,
      links: m.links,
      sources: dedupeSources([...m.links, ...m.events.flatMap(e => e.links ?? [])])
    };
  }
});

const searchProjects = tool({
  name: 'search_projects',
  title: '事業をさがす（行政事業レビュー）',
  summary: '行政事業レビューの事業を、ことば・府省庁・区分でさがします',
  label: '国の事業を調べています',
  description:
    '行政事業レビューに載っている国の事業（約5,800件）を、ことば・府省庁・主要経費の区分でさがし、今年度の当初予算、前年度の執行額と執行率、翌年度の要求額を返します。' +
    '「〇〇の事業にいくら使われている？」「〇〇省の大きい事業は？」と、予算の内訳より細かい事業の単位で聞かれたら使います。金額は円。' +
    'レビューの対象の事業だけで国の支出のすべてではないこと、支出の段階が重なると合計が二重になることがあることを、答えに添えてください。' +
    '執行率が100%を超えて書かれた事業は、シートの数字が合わない（記入のまちがいかもしれない）ので、執行率を返さず lastYearCheck で知らせます。そのときは執行率を答えず、合わないことを伝えてください。1件をくわしく見るときは get_project。',
  input: z.object({
    query: wordsArg().optional().describe('ことば（事業名・区分・府省庁）'),
    ministry: z.string().max(MAX.name).optional().describe('府省庁の名前（一部でよい）'),
    category: z.string().max(MAX.name).optional().describe('主要経費の区分（例：防衛関係費、医療給付費）'),
    sort: z.enum(['relevance', 'budget']).optional().describe('並べ方（既定：ことばがあれば合う順、なければ予算の大きい順）'),
    limit: limitArg
  }),
  handler: (q, { data }) => {
    const idx = data.rsIndex();
    if (!idx) return { ...unavailable('行政事業レビュー'), caveats: RS_CAVEATS };
    const find = finder(q.query);
    const { ministry, category } = q;
    const narrows = narrowsOf<RsProjectLite>(
      !!ministry && { without: `府省庁（${clip(ministry, 40)}）を外すと`, keep: p => looselyIncludes(ministryName(idx, p.m), ministry) },
      !!category && { without: `区分（${clip(category, 40)}）を外すと`, keep: p => looselyIncludes(p.c, category) }
    );
    const keep = allOf(narrows);
    const byBudget = (a: RsProjectLite, b: RsProjectLite) => b.b - a.b;
    let hits = find.any ? find.rank(idx.list, byBudget, keep) : idx.list.map(x => x.item).filter(keep).sort(byBudget);
    if (q.sort === 'budget' && find.any) hits = [...hits].sort(byBudget);
    const limit = capLimit(q.limit);
    return {
      sheetYear: idx.sheetYear,
      asOf: idx.asOf,
      unit: '円',
      ...noteOf(find, hits.length ? '' : emptyNote('事業', idx.list, narrows, q.query)),
      total: hits.length,
      limit,
      items: hits.slice(0, limit).map(p => projectLite(idx, p)),
      caveats: RS_CAVEATS,
      sources: [rsSource(idx)]
    };
  }
});

const getProject = tool({
  name: 'get_project',
  title: '事業を1件くわしく見る（行政事業レビュー）',
  summary: '事業1件の年度ごとの予算と執行、主な支出先を返します',
  label: '事業の予算と支出先を調べています',
  description:
    '行政事業レビューの事業1件について、目的と概要、実施方法、年度ごとの予算と執行、主な支出先（法人名・金額・契約の方式・役割）、公式のレビューシートを返します。' +
    '「この事業のお金はどこに払われている？」「執行率は？」と聞かれたら使います。金額は円。支出先の金額は、支出の段階が重なると二重に数えていることがあります。' +
    '執行額が歳出予算現額より多く書かれた年度（執行率100%超）は、シートの数字が合わないので、執行率を返さず check で知らせます。そのときは執行率を答えず、合わないことと公式のシートを伝えてください。',
  input: z.object({
    id: z.string().max(6).regex(/^\d{6}$/).describe('予算事業ID（6桁）'),
    payeeLimit: z.number().min(1).max(MAX.limit).optional().describe('返す支出先の数（既定10、最大30）')
  }),
  handler: ({ id, payeeLimit }, { data }) => {
    const idx = data.rsIndex();
    if (!idx) return { ...unavailable('行政事業レビュー'), found: false, caveats: RS_CAVEATS };
    const hit = data.rsProject(id);
    if (!hit) return { found: false, note: `予算事業ID ${id} の事業は見つかりません。search_projects で探してください。`, sources: [rsSource(idx)] };
    const base = { found: true, sheetYear: idx.sheetYear, unit: '円', ...projectLite(idx, hit.lite), caveats: RS_CAVEATS };
    const d = hit.detail;
    if (!d) return { ...base, note: 'この事業のくわしいデータ（支出先など）は、まだ取り込まれていません', sources: [rsSource(idx)] };
    const n = capLimit(payeeLimit);
    return {
      ...base,
      bureau: d.bureau,
      categories: d.cats,
      kind: d.kind,
      period: { start: d.start, end: d.end },
      purpose: clip(d.purpose, 500),
      overview: clip(d.overview, 600),
      methods: d.methods,
      accounts: d.accounts,
      years: d.years.map(yearRow),
      payees: d.payees.slice(0, n).map(p => ({
        name: p.name,
        corporateNumber: p.corp,
        amount: paidText(p.amount),
        contracts: p.n,
        method: p.method,
        what: p.what,
        role: p.role,
        paidBy: p.direct ? '担当の府省庁から直接' : 'その先の支出'
      })),
      payeeCount: d.payeeCount,
      ...(d.sheet ? { sheet: d.sheet } : {}),
      ...(d.url ? { ministryPage: d.url } : {}),
      sources: dedupeSources([
        ...(d.sheet ? [{ name: `レビューシート：${d.name}`, url: d.sheet }] : []),
        ...(d.url ? [{ name: `${d.ministry}：${d.name}`, url: d.url }] : []),
        rsSource(idx)
      ])
    };
  }
});

const searchPayees = tool({
  name: 'search_payees',
  title: '支出先の法人をさがす',
  summary: '国の事業からお金を受け取った法人を、名前か法人番号でさがします',
  label: '支出先を調べています',
  description:
    '行政事業レビューで、国の事業からお金を受け取った法人を、名前か法人番号（13桁）でさがします。記載された支出額の合計、記載の件数、金額の大きい事業を返します。' +
    '「〇〇株式会社は国からいくら受け取っている？」と聞かれたら使います。金額は円。支出の段階が重なると二重に数えていることがあり、レビューの対象の事業だけの合計です。',
  input: z.object({
    query: queryArg('法人名（一部でよい）か法人番号（13桁）'),
    limit: limitArg
  }),
  handler: ({ query, limit }, { data }) => {
    const idx = data.rsIndex();
    const p = data.payees();
    if (!p) return { ...unavailable('支出先'), caveats: RS_CAVEATS };
    const q = query.normalize('NFKC').replace(/[\s-]/g, '');
    const find = finder(query);
    // 名前に合うものを、金額の大きい順に（画面の「支出先」の一覧と同じ。合う度合いで並べると、名前のはじめに合う小さな会社が先に出る）
    const byMoney = (a: RsCorp, b: RsCorp): number => b.a - a.a;
    const hits = /^\d{13}$/.test(q) ? (p.byCorp.get(q) ? [p.byCorp.get(q)!] : []) : find.rank(p.list, byMoney).sort(byMoney);
    const n = capLimit(limit);
    return {
      unit: '円',
      ...noteOf(find),
      total: hits.length,
      limit: n,
      items: hits.slice(0, n).map(c => ({
        corporateNumber: c.id,
        name: c.n,
        total: paidText(c.a),
        records: c.k,
        projects: c.p.map(pid => ({ id: pid, name: idx?.byId.get(pid)?.lite.n ?? null }))
      })),
      caveats: RS_CAVEATS,
      sources: [rsSource(idx)]
    };
  }
});

const searchDatasets = tool({
  name: 'search_datasets',
  title: '国のデータの目録をさがす',
  summary: 'e-Govデータポータルにある、国のデータの目録をさがします',
  label: '国のデータの目録を探しています',
  description:
    'e-Govデータポータルの、国や自治体が公開しているデータセットの目録を、ことば・機関・ファイルの形式（CSV・XLSX・PDF など）でさがします。題、機関、形式、更新日、ページのURLを返します。' +
    '「〇〇の統計データはどこにある？」「CSVで手に入るデータは？」と聞かれたら使います。データの中身は返しません。',
  input: z.object({
    query: wordsArg().optional().describe('ことば'),
    org: z.string().max(MAX.name).optional().describe('機関の名前（一部でよい）'),
    format: z.string().max(MAX.format).optional().describe('ファイルの形式（例：CSV）'),
    limit: limitArg
  }),
  handler: (q, { data }) => {
    const cat = data.catalog();
    if (!cat) return unavailable('国のデータの目録');
    const find = finder(q.query);
    const fmt = q.format ? q.format.normalize('NFKC').trim().toUpperCase() : null;
    const orgName = (c: CatalogItem) => cat.orgs.get(c.o)?.name ?? c.o;
    const { org } = q;
    const narrows = narrowsOf<CatalogItem>(
      !!fmt && { without: `形式（${fmt}）を外すと`, keep: c => c.f.some(f => f.toUpperCase() === fmt) },
      !!org && { without: `機関（${clip(org, 40)}）を外すと`, keep: c => looselyIncludes(orgName(c), org) }
    );
    const keep = allOf(narrows);
    const newest = (a: CatalogItem, b: CatalogItem) => (a.m < b.m ? 1 : a.m > b.m ? -1 : 0);
    const hits = find.any ? find.rank(cat.list, newest, keep) : cat.list.map(x => x.item).filter(keep).sort(newest);
    const n = capLimit(q.limit);
    const items = hits.slice(0, n).map(c => datasetLite(c, orgName(c)));
    return {
      generatedAt: cat.generatedAt,
      catalogTotal: cat.total,
      ...noteOf(find, hits.length ? '' : emptyNote('データ', cat.list, narrows, q.query)),
      total: hits.length,
      limit: n,
      items,
      license: cat.source.license,
      sources: dedupeSources([{ name: cat.source.name, url: cat.source.url }, ...items.map(i => ({ name: i.title, url: i.url }))])
    };
  }
});

const CALENDAR_NOTE =
  'この予定は、人が書いた主なものだけです。補助金・制度の締切は find_programs（deadlineWithinDays）、意見募集の締切は list_updates（query: 意見募集）で調べてください。';

const getCalendar = tool({
  name: 'get_calendar',
  title: 'これからの予定を見る',
  summary: 'これからの締切や会議などの予定を、日付の近い順に返します',
  label: 'これからの予定を見ています',
  description:
    'これからの予定（締切、会議、予算の決定の時期など）を、日付の近い順に返します。「今月の締切は？」「来週なにがある？」と聞かれたら使います。日付が決まっていないものは、目安の時期（「12月下旬」など）で書いてあります。',
  input: z.object({
    days: daysArg('きょうから何日先までか（既定60、最大366）'),
    limit: limitArg
  }),
  handler: ({ days, limit }, { data, today }) => {
    const cal = data.calendar();
    if (!cal) return unavailable('予定');
    const until = addDays(today, Math.min(366, Math.max(0, Math.round(days ?? 60))));
    const up = data.updates();
    // 日の決まっていない予定（「12月下旬」）は、並べ替えのための日を過ぎても、その時期が終わるまで「これから」
    const hits = cal.filter(c => calendarEndDate(c.date, c.when) >= today && c.date <= until);
    const n = capLimit(limit);
    const items = hits.slice(0, n).map(c => {
      const u = c.updateId ? up?.byId.get(c.updateId) : undefined;
      // when は、日の決まった予定なら「12月14日（月）」の形（データの「12.14 月」から書き直す）。決まっていない予定は「12月下旬」などのまま
      return { date: c.date, when: calendarWhenText(c.date, c.when, today), title: c.title, note: c.note, ...(u ? { update: { id: u.id, title: u.title } } : {}) };
    });
    const linked = hits.slice(0, n).flatMap(c => (c.updateId ? (up?.byId.get(c.updateId)?.links.slice(0, 1) ?? []) : []));
    return { today, until, total: hits.length, limit: n, items, dataNote: CALENDAR_NOTE, sources: dedupeSources(linked) };
  }
});

const showOnScreen = tool({
  name: 'show_on_screen',
  title: '画面に表示する',
  summary: '「AIに聞く」の答えに合わせて、このサイトの画面を切り替えます',
  label: '画面を切り替えています',
  chatOnly: true,
  description:
    '答えに合わせて、利用者が見ている画面を切り替えます。答えに出てきた1件の動き・案件・事業・支出先や、制度の一覧・検索の結果などを、利用者がその場で確かめられるようにしたいときに使います（1回の答えで1回まで）。' +
    'kind ごとに使う項目：' +
    SCREEN_KINDS.map(k => `${k}（${SCREEN_KIND_NOTES[k]}）`).join('、') +
    '。お金の流れの図は show_flow を使います。',
  input: z.object({
    kind: z.enum(SCREEN_KINDS),
    id: idArg().optional(),
    type: z.enum([...UPDATE_TYPE_IDS, 'all']).optional(),
    theme: z.enum([...THEME_IDS, 'all']).optional(),
    aud: z.enum([...AUD_IDS, 'all']).optional(),
    matched: z.boolean().optional(),
    query: z.string().max(ACTION_LABEL_RULE.searchQueryMax).optional(),
    view: z.enum(SCREEN_VIEWS).optional()
  }),
  handler: (q, { data, today, now }) => {
    const fail = (note: string): ToolResult => ({ ok: false, note, sources: [] });
    const done = (screen: ScreenAction): ToolResult => ({ ok: true, screen, sources: [] });
    switch (q.kind) {
      case 'update': {
        const u = q.id ? data.updates()?.byId.get(q.id) : undefined;
        return u ? done({ label: 'この動きを開く', action: { kind: 'update', id: u.id } }) : fail('そのIDの動きはありません。');
      }
      case 'updates':
        return done({ label: '政策の動きを表示', action: { kind: 'updates', type: q.type ?? 'all', theme: q.theme ?? 'all' } });
      case 'programs':
        return done({
          label: q.matched ? 'あなたに合う制度を表示' : '制度をさがす を表示',
          action: { kind: 'programs', aud: q.aud ?? 'all', ...(q.matched ? { matched: true } : {}) }
        });
      case 'apply': {
        const p = q.id ? data.program(q.id) : null;
        if (!p?.apply) return fail('その制度には、申請の準備の画面がありません。');
        // 受付が終わった回には、申請の準備をすすめない（画面の制度の行も、かんたん応答も、その回には申請の準備を出さない）
        if (curatedOver(p, { today, now })) return fail('その制度は受付が終わった回なので、申請の準備は開きません。受付の状態と公式ページを伝えてください。');
        return done({ label: '申請の準備を開く', action: { kind: 'apply', id: p.id } });
      }
      case 'watch': {
        const mt = data.matters();
        if (!mt) return fail(NOT_LOADED + '（案件）');
        const m = q.id ? mt.byId.get(q.id) : undefined;
        return m ? done({ label: 'この案件を開く', action: { kind: 'watch', id: m.id } }) : fail('そのIDの案件はありません。');
      }
      case 'project': {
        const idx = data.rsIndex();
        if (!idx) return fail(NOT_LOADED + '（行政事業レビュー）');
        return q.id && idx.byId.has(q.id) ? done({ label: 'この事業を開く', action: { kind: 'project', id: q.id } }) : fail('その予算事業IDの事業はありません。');
      }
      case 'payee': {
        const p = data.payees();
        if (!p) return fail(NOT_LOADED + '（支出先）');
        // 法人番号は、全角・空白・ハイフンが混じっていても読む（search_payees と同じ）
        const corp = (q.id ?? '').normalize('NFKC').replace(/[\s-]/g, '');
        return /^\d{13}$/.test(corp) && p.byCorp.has(corp)
          ? done({ label: 'この支出先を開く', action: { kind: 'payee', id: corp } })
          : fail('その法人番号の支出先はありません。search_payees で探してください。');
      }
      case 'search': {
        // 探すことばは縮めずに渡し（長さは入力の形で上限まで）、ボタンの文字だけを決まりどおりに作る
        const query = (q.query ?? '').replace(/\s+/g, ' ').trim();
        return query ? done({ label: searchLabel(query), action: { kind: 'search', query } }) : fail('query を入れてください。');
      }
      case 'view':
        return q.view ? done({ label: `${VIEW_NAMES[q.view]}を開く`, action: { kind: 'view', view: q.view } }) : fail('view を入れてください。');
    }
  }
});

/** すべての道具（並びは固定。AIに渡す定義が毎回同じになるように） */
export const TOOLS: readonly Tool[] = [
  showFlow,
  getBudgetItem,
  listUpdates,
  getUpdate,
  findPrograms,
  search,
  listMatters,
  getMatter,
  searchProjects,
  getProject,
  searchPayees,
  searchDatasets,
  getCalendar,
  showOnScreen
];

export const TOOL_BY_NAME: ReadonlyMap<string, Tool> = new Map(TOOLS.map(t => [t.name, t]));

/** MCP に出す道具（画面を動かす道具は外す） */
export const MCP_TOOLS: readonly Tool[] = TOOLS.filter(t => !t.chatOnly);
