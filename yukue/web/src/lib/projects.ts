/**
 * 「事業と支出先」の一覧（#projects）の計算。画面に依らないので、ここにまとめてテストする。
 *   ・さがす条件と URL の「そのさき」の読み書き
 *   ・ことば・府省・主要経費での絞り込みと、3つの並べ方
 *   ・府省・主要経費ごとの順位、合計、行に付ける小さな印
 *   ・支出先（法人）の検索
 * 金額はどれも円（yukue/shared/types.ts の行政事業レビューの型）。
 */
import { argParams, paramsArg } from '../state/route.ts';
import type { RsCategory, RsCorp, RsIndexFile, RsMinistry, RsProjectLite } from '../types.ts';
import { fyLabel } from './dates.ts';
import { entryValueOf, withEntryValue } from './entryState.ts';
import { fmtCho } from './format.ts';
import { rateOver } from './project.ts';
import { placeOf } from './scrollMemory.ts';
import { foldField, hasAllWords, isCodeOf, type Query } from './search/engine.ts';
import { tidyText } from './text.ts';
import { fmtRate, fmtYen } from './yen.ts';

/* ---------- さがす条件 ⇔ URL ---------- */

export type ProjectsTab = 'projects' | 'payees';
export type ProjectsSort = 'budget' | 'rate' | 'request';

export interface ProjectsQuery {
  /** さがすことば（打ったまま。前後の空白も残す） */
  q: string;
  /** 府省庁の id（m24 など） */
  m: string;
  /** 主要経費の名前 */
  c: string;
  tab: ProjectsTab;
  sort: ProjectsSort;
}

/** 並べ方の札。年度は、札では言わず（「来年度」と書くと、日がたって、ちがう年を指す）、一覧のそばの文（sortSay）で言う */
export const SORTS: readonly (readonly [ProjectsSort, string])[] = [
  ['budget', '予算の大きい順'],
  ['rate', '執行率が低い順'],
  ['request', '要求が多く増えた順']
];

/** 並べ方を言う1文。執行率はシートの前の年度のもの、要求は次の年度のもの */
export const sortSay = (sort: ProjectsSort, sheetYear: number): string => {
  const name = SORTS.find(([k]) => k === sort)?.[1] ?? '';
  return `${sort === 'rate' ? `${fyLabel(sheetYear - 1)}の` : sort === 'request' ? `${fyLabel(sheetYear + 1)}の` : ''}${name}に並べています。`;
};

const isSort = (v: string): v is ProjectsSort => SORTS.some(([k]) => k === v);

/** #projects/ のそのさきを読む。知らない値は既定にもどす */
export function parseProjectsArg(arg: string): ProjectsQuery {
  const p = argParams(arg);
  const tab = p.get('tab') === 'payees' ? 'payees' : 'projects';
  const sort = p.get('sort') ?? '';
  return { q: p.get('q') ?? '', m: p.get('m') ?? '', c: p.get('c') ?? '', tab, sort: isSort(sort) ? sort : 'budget' };
}

/** 条件を #projects/ のそのさきにする。既定の値（事業のタブ、予算の大きい順）は書かない */
export function projectsArg(query: Partial<ProjectsQuery>): string {
  return paramsArg({
    q: query.q,
    m: query.m,
    c: query.c,
    tab: query.tab === 'payees' ? 'payees' : '',
    sort: query.sort && query.sort !== 'budget' ? query.sort : ''
  });
}

/** 絞り込みの条件があるか（並べ方とタブは条件に数えない） */
export function hasConditions(query: Pick<ProjectsQuery, 'q' | 'm' | 'c'>): boolean {
  return query.q.trim() !== '' || query.m !== '' || query.c !== '';
}

/* ---------- 事業の一覧 ---------- */

export interface ProjectRow {
  p: RsProjectLite;
  /** 画面に出す名前（改行や全角の空白を1つの空白にしたもの） */
  name: string;
  /** さがすための、そろえた文字列（名前・府省・主要経費。「さがす」の事業と同じ欄：lib/search/corpora.ts の PROJECT_FIELDS） */
  folded: string;
}

/**
 * 索引の事業を、さがしやすい形にする（1回だけ作って使い回す）。場所を空けるための空の項目は除く。
 * ministries は、府省の id → 名前（ministryNames）
 */
export function projectRows(projects: readonly RsProjectLite[], ministries: ReadonlyMap<string, string> = new Map()): ProjectRow[] {
  const out: ProjectRow[] = [];
  for (const p of projects) {
    if (!p.id) continue;
    const name = tidyText(p.n);
    out.push({ p, name, folded: foldField([name, ministries.get(p.m) ?? '', p.c]) });
  }
  return out;
}

export interface ProjectFilter {
  /** さがすことば（lib/search/engine.ts の parseQuery） */
  q: Query;
  m: string;
  c: string;
}

/**
 * 条件に合う事業。並びはそのまま。ことばの決まりは「さがす」と同じ（engine.ts の hasAllWords と isCodeOf。予算事業IDは、
 * ことばが6桁の数字1つのときだけくらべる）なので、「さがす」の件数と、そこから開いた一覧の件数は、いつも同じ
 */
export function filterProjects(rows: readonly ProjectRow[], f: ProjectFilter): ProjectRow[] {
  return rows.filter(r => (!f.m || r.p.m === f.m) && (!f.c || r.p.c === f.c) && (hasAllWords(r.folded, f.q) || isCodeOf(r.p.id, f.q)));
}

/** 来年度の要求が、今年度の当初予算からどれだけ変わるか。要求の記載がなければ null。当初予算が0なら割合は null */
export function requestChange(p: Pick<RsProjectLite, 'b' | 'q'>): { diff: number; pct: number | null } | null {
  if (p.q == null) return null;
  return { diff: p.q - p.b, pct: p.b > 0 ? ((p.q - p.b) / p.b) * 100 : null };
}

/** 数が無いものを、いつもうしろに回すくらべ方 */
function lastIfMissing(a: number | null, b: number | null, cmp: (x: number, y: number) => number): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return cmp(a, b);
}

const byId = (a: ProjectRow, b: ProjectRow): number => (a.p.id < b.p.id ? -1 : a.p.id > b.p.id ? 1 : 0);

/**
 * 執行率で並べるときの組。0：執行率で並べる、1：シートの数字が合わない（執行率100%超。lib/project.ts の rateOver）、2：執行率の記載なし。
 * 合わない執行率は、まちがっているかもしれない数なので、それで順位を付けない
 */
export function rateGroup(r: number | null): 0 | 1 | 2 {
  if (r == null) return 2;
  return rateOver(r) ? 1 : 0;
}

/**
 * 並べ方。どれも、数の無い事業はうしろに回し、同じなら ID の順。
 *   budget  今年度の当初予算（一般会計＋特別会計）の大きい順
 *   rate    前年度の執行率の低い順。シートの数字が合わない事業（執行率100%超）は、そのあとに当初予算の大きい順で、
 *           執行率の記載がない事業はいちばんうしろ
 *   request 来年度の要求額が今年度の当初予算より増える額の大きい順（円の差で並べる。割合で並べると、当初予算が数千円の事業が
 *           何万％で先頭に来るため。行には円の差と割合の両方を出す。要求の記載がない事業はうしろ）
 */
export function sortProjects(rows: readonly ProjectRow[], sort: ProjectsSort): ProjectRow[] {
  const out = [...rows];
  if (sort === 'rate')
    out.sort((a, b) => {
      const ga = rateGroup(a.p.r);
      return ga - rateGroup(b.p.r) || (ga === 0 ? (a.p.r as number) - (b.p.r as number) : 0) || b.p.b - a.p.b || byId(a, b);
    });
  else if (sort === 'request')
    out.sort((a, b) => lastIfMissing(requestChange(a.p)?.diff ?? null, requestChange(b.p)?.diff ?? null, (x, y) => y - x) || byId(a, b));
  else out.sort((a, b) => b.p.b - a.p.b || byId(a, b));
  return out;
}

export interface MoneySum {
  count: number;
  /** 今年度の当初予算：一般会計 */
  general: number;
  /** 今年度の当初予算：特別会計（b − g） */
  special: number;
}

export function sumProjects(rows: readonly ProjectRow[]): MoneySum {
  let general = 0;
  let special = 0;
  for (const r of rows) {
    general += r.p.g;
    special += Math.max(0, r.p.b - r.p.g);
  }
  return { count: rows.length, general, special };
}

/* ---------- 行に付ける小さな印 ---------- */

/** これより低い執行率（％）に「執行率が低い」の印を付ける */
export const LOW_RATE = 50;
/** 来年度の要求が、これ以上（％）増えているときに印を付ける（要求の増え方の中央は1割に届かないが、上の4分の1は5割を超える。目立つものだけに付ける） */
export const GROWTH = 50;

export interface ProjectMarks {
  /** 特別会計だけでまかなう事業 */
  specialOnly: boolean;
  /** 低い執行率（％）。低くなければ null */
  lowRate: number | null;
  /** 要求の増え方（％）。大きく増えていなければ null */
  growth: number | null;
  /** 今年度の当初予算は0で、来年度の要求がある。前から続く事業（補正予算でまかなう事業など）も多いので、「新しく要求」とは言わない */
  requestOnly: boolean;
}

export function projectMarks(p: RsProjectLite): ProjectMarks {
  const ch = requestChange(p);
  return {
    specialOnly: p.g === 0 && p.b > 0,
    lowRate: p.r != null && p.r < LOW_RATE ? p.r : null,
    growth: ch?.pct != null && ch.pct >= GROWTH ? ch.pct : null,
    requestOnly: p.b === 0 && (p.q ?? 0) > 0
  };
}

/** 行の名前の下に並べる、短いことば。いま並べている数（執行率・要求）は、別の1行（orderLine）で言うので、ここでは言わない。要求は、シートの次の年度のもの */
export function projectWords(p: RsProjectLite, sort: ProjectsSort, sheetYear: number): string[] {
  const m = projectMarks(p);
  const out: string[] = [];
  if (m.specialOnly) out.push('特別会計のみ');
  if (sort !== 'rate' && m.lowRate != null) out.push(`執行率 ${fmtRate(m.lowRate)}`);
  if (sort !== 'request' && m.growth != null) out.push(`${fyLabel(sheetYear + 1)}の要求 ${fmtChange(m.growth)}`);
  if (sort !== 'request' && m.requestOnly) out.push(`${fyLabel(sheetYear + 1)}に要求あり`);
  return out;
}

/**
 * 執行率・要求の順のときに、行に出す、並べている数の1行。予算の順では null（金額の列にある）。
 * 100%を超える執行率は、使えたお金より多く使ったと書かれていて合わないので、数として出さない
 */
export function orderLine(p: RsProjectLite, sort: ProjectsSort, sheetYear: number): string | null {
  if (sort === 'rate') return p.r == null ? '執行率の記載なし' : rateOver(p.r) ? `シートの、${fyLabel(sheetYear - 1)}の数字が合いません` : `${fyLabel(sheetYear - 1)}の執行率 ${fmtRate(p.r)}`;
  if (sort !== 'request') return null;
  const ch = requestChange(p);
  if (!ch) return `${fyLabel(sheetYear + 1)}の要求の記載なし`;
  const now = fyLabel(sheetYear);
  return `${now}より ${fmtYenChange(ch.diff)}（${ch.pct != null ? fmtChange(ch.pct) : `${now}は当初予算なし`}）`;
}

/* ---------- 府省・主要経費の順位 ---------- */

export interface MinistryRank {
  m: RsMinistry;
  total: number;
}

/** 府省を、今年度の当初予算（一般会計＋特別会計）の大きい順に */
export function rankMinistries(ministries: readonly RsMinistry[]): MinistryRank[] {
  return ministries
    .map(m => ({ m, total: m.general + m.special }))
    .sort((a, b) => b.total - a.total || (a.m.id < b.m.id ? -1 : 1));
}

/** 主要経費を、一般会計の当初予算の大きい順に */
export function rankCategories(categories: readonly RsCategory[]): RsCategory[] {
  return [...categories].sort((a, b) => b.budget - a.budget || b.projects - a.projects);
}

/**
 * 横棒の長さ（％）。全体の最大値 max に対する割合で、0〜100 に収める。
 * 金額のとおりの長さにする（見えるように 1px を残すのは、描くほう：styles/projects.css・cats.css）
 */
export function barPct(value: number, max: number): number {
  return max > 0 && value > 0 ? Math.min(100, (value / max) * 100) : 0;
}

/**
 * 一覧の横棒の目盛りの最大。一覧に置いている範囲（listWindow）ではなく、絞り込んで並べた全部から取る。
 * 置く範囲から取ると、「もっと見る」「前の60件を見る」を押すたびに目盛りが変わり、同じ行の横棒が伸び縮みする
 */
export function barMax<T>(rows: readonly T[], value: (row: T) => number): number {
  let max = 0;
  for (const r of rows) {
    const v = value(r);
    if (v > max) max = v;
  }
  return max;
}

/**
 * 執行率の低い順で、行に添える横棒（予算の横棒の代わり）。並べている数（前年度の執行率）を、0〜100%の決まった目盛りで描く：
 * used は使ったお金の割合、unused は使わなかったお金の割合（％。足すと100。事業の画面の「使ったお金」の横棒と同じ分け方）。
 * 執行率の記載が無ければ null（横棒を出さない）。100%を超える（シートの数字が合わない。rateOver）ときは 'over'：
 * 事業の画面と同じく、割合としては描かない（合わない印のしまだけ）
 */
export function rateBar(rate: number | null | undefined): { used: number; unused: number } | 'over' | null {
  if (rate == null || !Number.isFinite(rate)) return null;
  if (rateOver(rate)) return 'over';
  const used = Math.max(0, rate);
  return { used, unused: 100 - used };
}

/** 府省の id → 名前（府省名の全角の空白は、見やすいように1つの空白に） */
export function ministryNames(index: Pick<RsIndexFile, 'ministries'>): Map<string, string> {
  return new Map(index.ministries.map(m => [m.id, tidyText(m.name)]));
}

/* ---------- 主要経費ごとの大きな事業（お金の流れの横に出すもの） ---------- */

export interface CatsSummary {
  /** 今年度の当初予算（一般会計と特別会計の合計）の大きい順（当初予算が0の事業は除く） */
  top: ProjectRow[];
  /** その区分に入る事業の数（当初予算が0の事業も数える） */
  count: number;
  /** その区分の、一般会計の当初予算の合計 */
  general: number;
  /** その区分の、当初予算（一般会計と特別会計）の合計 */
  budget: number;
  /** 区分ごとの事業の数（渡した順。同じ名前は1つ） */
  perCat: { name: string; count: number }[];
  /** 一般会計が0で、特別会計だけから払う事業：数と、今年度の当初予算の合計 */
  specialOnly: { count: number; budget: number };
  /** 一般会計と特別会計の両方から払う事業：数と、そのうち特別会計の分の合計 */
  partSpecial: { count: number; special: number };
}

/** 1つの事業が、どの会計から払うか（general：一般会計だけ ／ part：一部を特別会計から ／ special：特別会計だけ ／ none：当初予算なし） */
export type AccountKind = 'general' | 'part' | 'special' | 'none';

export function accountKind(p: Pick<RsProjectLite, 'b' | 'g'>): AccountKind {
  if (!(p.b > 0)) return 'none';
  if (!(p.g > 0)) return 'special';
  return p.g < p.b ? 'part' : 'general';
}

/** 主要経費（先頭の区分）が cats のどれかに当たる事業をまとめる */
export function projectsOfCats(rows: readonly ProjectRow[], cats: readonly string[], limit: number): CatsSummary {
  const names = [...new Set(cats.filter(Boolean))];
  const want = new Set(names);
  const per = new Map<string, number>(names.map(n => [n, 0]));
  const hit: ProjectRow[] = [];
  let general = 0;
  let budget = 0;
  const specialOnly = { count: 0, budget: 0 };
  const partSpecial = { count: 0, special: 0 };
  for (const r of rows) {
    if (!want.has(r.p.c)) continue;
    hit.push(r);
    general += r.p.g;
    budget += r.p.b;
    per.set(r.p.c, (per.get(r.p.c) ?? 0) + 1);
    const kind = accountKind(r.p);
    if (kind === 'special') {
      specialOnly.count++;
      specialOnly.budget += r.p.b;
    } else if (kind === 'part') {
      partSpecial.count++;
      partSpecial.special += r.p.b - r.p.g;
    }
  }
  const top = hit
    .filter(r => r.p.b > 0)
    .sort((a, b) => b.p.b - a.p.b || byId(a, b))
    .slice(0, Math.max(0, limit));
  return { top, count: hit.length, general, budget, perCat: names.map(name => ({ name, count: per.get(name) ?? 0 })), specialOnly, partSpecial };
}

/**
 * 予算の資料の金額（一般会計、円）と、レビューのシートの一般会計の合計（円）をくらべる。
 * 数え方のちがう2つの資料なので、差が 50億円か 1% のどちらか大きいほうまでなら「ほぼ同じ」とする。
 * 金額が分からなければ null
 */
export function compareWithBudget(general: number, amount: number | null | undefined): 'close' | 'apart' | null {
  if (amount == null || !Number.isFinite(amount) || !(amount > 0) || !Number.isFinite(general)) return null;
  return Math.abs(general - amount) <= Math.max(50e8, amount * 0.01) ? 'close' : 'apart';
}

/**
 * 「この区分の事業」の上に置く1行：区分（主要経費）の名前と、予算の資料とのくらべ。
 * どの項目でも本当のことを言うように、合うかどうかは compareWithBudget で決める。amount（兆円）がなければ、くらべずに合わないことだけを言う。
 * amount は予算の資料の正確な金額（兆円。lib/format.ts の choOf）。お金の流れの画面と同じ書き方（fmtCho）で書くので、画面の金額と同じ文字になる
 */
export function catsNote(names: readonly string[], sum: Pick<CatsSummary, 'general' | 'count'>, amount?: number | null): string {
  const head = `行政事業レビューのシートで、主要経費${names.map(c => `「${c}」`).join('')}に入れられている事業です。`;
  const yen = amount != null && Number.isFinite(amount) ? amount * 1e12 : null;
  const cmp = sum.count > 0 ? compareWithBudget(sum.general, yen) : null;
  if (cmp && amount != null) {
    const pair = `一般会計の分を足すと ${fmtYen(sum.general)} で、予算の資料の ${fmtCho(amount)} `;
    return cmp === 'close' ? `${head}予算の資料とは数え方がちがいますが、${pair}とほぼ同じです。` : `${head}予算の資料とは数え方がちがうので、${pair}とは合いません。`;
  }
  return `${head}予算の資料とは数え方がちがうので、合計は合いません。`;
}

/**
 * 「この区分の事業」の一覧のすぐ下に置く、1行の断り書き（くわしい説明 catsNote は、すぐ下の「数え方のちがい」にたたんでおく）。
 * 事業の一般会計の分の合計が、予算の資料とほぼ同じか合わないか（compareWithBudget で決める。どの項目でも本当のことを言うため）。
 * くらべられないとき（予算の資料の金額がない・事業がない）は、数え方がちがうことだけを言う。
 * 説明の欄のいちばんせまい枠（幅 320px の画面で約256px、11.5px の字）でも1行に入るように、21字まで
 */
export function catsLine(sum: Pick<CatsSummary, 'general' | 'count' | 'budget'>, amount?: number | null): string {
  const yen = amount != null && Number.isFinite(amount) ? amount * 1e12 : null;
  const cmp = sum.count > 0 ? compareWithBudget(sum.general, yen) : null;
  const all = compareWithBudget(sum.budget, yen) === 'close';
  // 特別会計の分もある区分では、一般会計の分だけを足すか、全部を足すかで、合う合わないが分かれることがある。そのときは、一般会計の分のことだと言う
  if (cmp === 'close') return all ? '足すと、上の予算額とほぼ同じです。' : '一般会計の分は、上の予算額とほぼ同じです。';
  if (cmp === 'apart') return all ? '一般会計の分は、上の予算額と合いません。' : '足しても、上の予算額とは合いません。';
  return '予算の資料とは、数え方がちがいます。';
}

/** 特別会計から払う事業の数の1文（たたんだ説明に入れる）。なければ空 */
export function specialNote(sum: Pick<CatsSummary, 'specialOnly' | 'partSpecial'>): string {
  const parts = [
    sum.specialOnly.count > 0 ? `${count(sum.specialOnly.count)}事業（当初予算 計 ${fmtYen(sum.specialOnly.budget)}）は特別会計だけから` : '',
    sum.partSpecial.count > 0 ? `${count(sum.partSpecial.count)}事業は一部を特別会計から` : ''
  ].filter(Boolean);
  return parts.length ? parts.join('、') + '払います。特別会計の分は、予算の資料の一般会計の金額とはくらべられません。' : '';
}

/* ---------- 支出先（法人）の検索 ---------- */

export interface CorpRow {
  c: RsCorp;
  name: string;
  /** さがすための、そろえた名前 */
  folded: string;
}

/** 法人を、記載された支出額の大きい順に並べ、さがしやすい形にする */
export function corpRows(items: readonly RsCorp[]): CorpRow[] {
  return items
    .map(c => {
      const name = tidyText(c.n);
      return { c, name, folded: foldField(name) };
    })
    .sort((a, b) => b.c.a - a.c.a || (a.c.id < b.c.id ? -1 : 1));
}

/**
 * 法人名か法人番号でさがす。ことばが無ければ、そのまま（金額の大きい順）。決まりは「さがす」と同じ（engine.ts の hasAllWords と isCodeOf）：
 * 法人番号は13桁の全部でくらべ（途中のハイフンや空白は無視する）、番号の一部には当てない
 */
export function filterCorps(rows: readonly CorpRow[], q: Query): CorpRow[] {
  return rows.filter(r => hasAllWords(r.folded, q) || isCodeOf(r.c.id, q));
}

/** 法人番号の途中までに見える数字か（4〜12桁）。1件も無いときに、13桁すべてが要ることを言うため */
export const partOfCorpNumber = (q: Query): boolean => /^\d{4,12}$/.test(q.whole.replace(/[\s\-ー]/g, ''));

/* ---------- 年度の書き方 ---------- */

/** 事業の期間：「平成26年度から」「令和3年度〜令和7年度」「令和7年度まで」（年度は lib/dates.ts の fyLabel）。どちらも無ければ null */
export function yearsRun(start: number | null, end: number | null): string | null {
  if (start != null && end != null) return start === end ? fyLabel(start) : `${fyLabel(start)}〜${fyLabel(end)}`;
  if (start != null) return `${fyLabel(start)}から`;
  if (end != null) return `${fyLabel(end)}まで`;
  return null;
}

/** 件数を「1,234」の形に */
export const count = (n: number): string => n.toLocaleString('ja-JP');

/** 増減の割合を「+12.3%」「−4.0%」の形に */
export function fmtChange(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return '—';
  const a = Math.abs(pct);
  const s = a >= 1000 ? Math.round(a).toLocaleString('ja-JP') : a.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (s === '0.0') return '±0%';
  return (pct > 0 ? '+' : '−') + s + '%';
}

/** 金額の増減を「+1.6兆円」「−3.2億円」の形に（lib/yen.ts の書き方に符号を付ける）。数でなければ「—」 */
export function fmtYenChange(diff: number | null | undefined): string {
  if (diff == null || !Number.isFinite(diff)) return '—';
  const s = fmtYen(diff);
  if (/^−?0円$/.test(s)) return '±0円';
  return diff > 0 ? '+' + s : s;
}

/* ---------- ID の読み取り ---------- */

/** #project/ のそのさきから、予算事業ID（6桁）を取り出す。形がちがえば null */
export function projectIdOf(arg: string): string | null {
  const id = safeDecode(arg).trim();
  return /^\d{6}$/.test(id) ? id : null;
}

/** #payee/ のそのさきから、法人番号（13桁）を取り出す。形がちがえば null */
export function corpIdOf(arg: string): string | null {
  const id = safeDecode(arg).trim();
  return /^\d{13}$/.test(id) ? id : null;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/* ---------- 一覧に置いておく行（「もっと見る」と「前の60件を見る」） ---------- */

/**
 * 一覧に一度に置いておく行の上限。「もっと見る」は下に60件を足し、置いた行がこれを超えるときは、上から同じだけ外す。
 * 何千件先まで進んでも、画面に置く行はこれだけなので、ことばを打ちかえたときに、たくさんの行を消す手間で入力が止まらない。
 * 外した行は、一覧の上の「前の60件を見る」でまた出す
 */
export const LIST_WINDOW = 240;

/**
 * いまの「何件目まで出したか」（limit）から、一覧に置く範囲を決める：[from, to)（0始まり、to は含まない）。
 * to は limit と件数の小さいほう、from はそこから LIST_WINDOW 件さかのぼった所（0より前には行かない）
 */
export function listWindow(total: number, limit: number, max: number = LIST_WINDOW): { from: number; to: number } {
  const to = Math.max(0, Math.min(total, limit));
  return { from: Math.max(0, to - Math.max(1, max)), to };
}

/**
 * 「前の60件を見る」を押したあとの limit：上に page 件を足し、下から同じだけ外す（置く行の数は変えない）。
 * いちばん上まで戻ったら、はじめの max 件
 */
export function earlierLimit(total: number, limit: number, page: number, max: number = LIST_WINDOW): number {
  const { from } = listWindow(total, limit, max);
  return Math.max(0, from - page) + Math.max(1, max);
}

/** 一覧の下の1行：はじめから出しているときは「◯件のうち、◯件を表示しています」、上を外しているときは「◯〜◯件目」 */
export function windowLabel(total: number, from: number, to: number): string {
  if (from <= 0) return `${count(total)}件のうち、${count(to)}件を表示しています`;
  return `${count(total)}件のうち、${count(from + 1)}〜${count(to)}件目を表示しています`;
}

/* ---------- 一覧の履歴の項目が覚える、出している範囲 ---------- */

/**
 * 一覧の履歴の項目（history.state）に書いておく、条件（arg）と、出している件数（何件目までか。置いている範囲は listWindow で決まる）。
 * 一覧は、出す範囲が変わるたび（「もっと見る」「前の60件を見る」「1件目から見る」、条件が変わって60件に戻ったとき）に、
 * いまの項目の印を、いま出している範囲に書き直す（listMarkStale）。来たとき（画面を出したとき・条件が変わったとき）は、その項目の印を読み、
 * 同じ条件ならその件数、ちがえば（新しい項目は state が空）はじめの60件から。だから、
 *   ・「戻る」「進む」で来た項目は、離れたときの範囲で出る（スクロール位置は lib/scrollMemory.ts が戻す）
 *   ・同じ項目の中で打ったり選んだりして条件が変わると、いつも60件から（同じ条件にまた戻ってきても、前の深さは引き継がない）
 * 前の版は、位置（y）も書いていた。その形の印も読めるが、位置は使わない（位置はスクロールの仕組みだけが戻す）。
 */
export interface ListMark {
  arg: string;
  limit: number;
}

const LIST_MARK = 'pjList';

/** 履歴の項目の state に、一覧の範囲を書き足したもの（ほかの値はそのまま残す） */
export function withListMark(state: unknown, mark: ListMark): Record<string, unknown> {
  return withEntryValue(state, LIST_MARK, { arg: mark.arg, limit: mark.limit });
}

/** 項目の印（条件と件数）。書いていない・形がちがうときは null */
function rawListMark(state: unknown): ListMark | null {
  const m = entryValueOf(state, LIST_MARK);
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const { arg, limit } = m as Partial<ListMark>;
  if (typeof arg !== 'string' || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1) return null;
  return { arg, limit };
}

/** 履歴の項目の state から、同じ条件の一覧の件数を読む。書いていない（新しく来た）、条件がちがう、形がちがうときは null */
export function listMarkOf(state: unknown, arg: string): number | null {
  const m = rawListMark(state);
  return m && m.arg === arg ? m.limit : null;
}

/**
 * 来たときに使う件数：その項目の印が同じ条件を言い、その項目が位置も覚えている（lib/scrollMemory.ts の placeOf）ときだけ。
 * 位置を覚えていない項目（前の版が書いた項目・履歴に位置を書けなかったとき）で範囲だけを戻すと、深い範囲（181件目〜）の
 * いちばん上に出てしまうので、60件から出す（範囲と位置は、どちらも戻すか、どちらも戻さない）。
 * 深く出した項目は、「もっと見る」を押したときに位置も書いている（押すと、位置を項目に書く）
 */
export function arrivalLimit(state: unknown, arg: string): number | null {
  return placeOf(state) ? listMarkOf(state, arg) : null;
}

/**
 * いまの項目の印を、書き直す要があるか：
 *   ・はじめの件数（first）より深く出しているのに、印がそれ（この条件と件数）を言っていないとき
 *   ・はじめの件数で出しているのに、印が、どれかの条件で深い件数を言っているとき（同じ項目の中で、その条件にまた戻ってきたときに、
 *     前の深さから始まらないように。打ったことばを消した、選んだ府省を外した、など）
 * はじめの件数で出していて、印が無い・はじめの件数を言っているだけなら、書かない（来たときに、どちらも60件になる）。
 * 打つたびに履歴に書くと、ブラウザーが履歴の書きかえを止めることがあるので、要るときだけ書く
 */
export function listMarkStale(state: unknown, arg: string, limit: number, first: number): boolean {
  const m = rawListMark(state);
  if (limit <= first) return !!m && m.limit > first;
  return !m || m.arg !== arg || m.limit !== limit;
}
