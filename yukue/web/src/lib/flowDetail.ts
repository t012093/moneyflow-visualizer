/**
 * お金の流れの、説明の欄と表に出す内容の計算。画面に依らないので、ここにまとめてテストする。
 *   ・正式な名前（主要経費の名前など）
 *   ・説明の文を、はじめの数文とつづきに分ける
 *   ・出典：その数字をとった資料と、資料の中の場所（1人あたりの金額に使った人口の資料も）
 *   ・表の行
 * 前年度からの増減は出さない。推移は小数第1位（0.1兆円）に丸めた値なので、2つの差は公表の増減と 0.1兆円ずれることがある
 * （公債金・文教及び科学振興費・その他）。前年度の当初予算の億円の値がデータに入れば、その差で出せる
 * 数字はどれも、予算のファイル（yukue/data/budget/fy2026.json）にある公表値だけを使う。
 */
import type { BudgetFile, BudgetSource, DrillItem, FlowSource, FlowUse } from '../types.ts';
import { POOL_ID, parentUseOf, sharedCats, type FlowModel, type FlowNode } from './flowModel.ts';

/* ---------- 文を分ける ---------- */

const OPEN = '（「『(［[';
const CLOSE = '）」』)］]';

/** かっこの外にある区切りの文字の位置で分ける（かっこの中の「。」や「、」では分けない）。区切りの文字は前の側に残す */
function splitOutside(text: string, sep: string, keepSep: boolean): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === sep) {
      if (keepSep) cur += ch;
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** 文ごとに分ける（「。」のあと。かっこの中の「。」では分けない） */
export function sentences(text: string): string[] {
  return splitOutside(text, '。', true);
}

/**
 * 説明の文を、はじめに見せる部分と、たたんでおく部分に分ける。
 * はじめの1文はいつも見せ、2文目は合わせて max 字までなら見せる（だいたい3行まで）。のこりは rest
 */
export function splitLead(text: string, max = 80): { lead: string; rest: string } {
  const ss = sentences(text);
  const first = ss[0] ?? '';
  let lead = first;
  let i = 1;
  const second = ss[1];
  if (second && first.length + second.length <= max) {
    lead += second;
    i = 2;
  }
  return { lead, rest: ss.slice(i).join('') };
}

/* ---------- 正式な名前 ---------- */

/**
 * 項目の正式な名前（画面の名前のあとに、かっこで添える）。添えないときは null。
 *   ・分野：主要経費の名前（社会保障 → 社会保障関係費）。名前と同じか、名前に説明を足しただけのとき（産業・エネルギー（…））は添えない
 *   ・内訳：その内訳だけの主要経費（年金 → 年金給付費）。分野のすべての内訳が同じ主要経費のとき（防衛）は添えない。
 *     主要経費のない内訳（国債費・地方交付税）は、説明の文のはじめのかっこの中の名前（債務償還費 など。10字まで）
 */
export function officialTerm(budget: BudgetFile, node: Pick<FlowNode, 'id' | 'kind' | 'name'>): string | null {
  const keep = (term: string | null | undefined): string | null => {
    const t = (term ?? '').trim();
    return t && t !== node.name && !node.name.includes(t) ? t : null;
  };
  if (node.kind === 'use') {
    const u = budget.use.find(x => x.id === node.id);
    if (!u || u.long.startsWith(node.name + '（')) return null;
    return keep(u.long);
  }
  if (node.kind !== 'item') return null;
  const parent = parentUseOf(budget, node.id);
  const item = parent?.drill?.items.find(i => i.id === node.id);
  if (!parent || !item) return null;
  if (sharedCats(parent)) return null;
  const cats = (item.cats ?? []).filter(Boolean);
  if (cats.length) return keep(cats[0]);
  return keep(firstParenTerm(item.desc));
}

/** 文の中のはじめのかっこ（…）の名前。「。」より前まで。長すぎる（説明の文になっている）ときは null */
export function firstParenTerm(text: string, max = 10): string | null {
  const m = /（([^（）]+)）/.exec(text);
  const t = m?.[1]?.split('。')[0]?.trim() ?? '';
  return t && t.length <= max ? t : null;
}

/* ---------- 出典 ---------- */

/** 資料の名前をくらべるための形（全角の数字などをそろえる） */
const norm = (s: string): string => s.normalize('NFKC');

/** 文の中の「…」のうち、資料の名前に当たるもの。長い名前から先に、重ならないように当てる */
export interface CiteMatch {
  /** 文の中の位置（「の位置） */
  start: number;
  /** 」の次の位置 */
  end: number;
  source: BudgetSource;
}

export function findCites(text: string, sources: readonly BudgetSource[]): CiteMatch[] {
  const out: CiteMatch[] = [];
  const re = /「([^「」]+)」/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const title = norm(`「${m[1]}」`);
    // 名前の中に「題名」がそのまま入っている資料。いくつもあれば、名前の短い（題名だけに近い）方
    const hit = sources.filter(s => norm(s.name).includes(title)).sort((a, b) => a.name.length - b.name.length)[0];
    if (hit) out.push({ start: m.index, end: m.index + m[0].length, source: hit });
  }
  return out;
}

/** 文の中で名前があがっている資料（出てくる順、重なりなし） */
export function citedSources(text: string, sources: readonly BudgetSource[]): BudgetSource[] {
  const seen = new Set<string>();
  const out: BudgetSource[] = [];
  for (const c of findCites(text, sources)) {
    if (seen.has(c.source.id)) continue;
    seen.add(c.source.id);
    out.push(c.source);
  }
  return out;
}

export type CitePart = { text: string; source?: BudgetSource };

/** 文を、資料の名前（「…」）のところでリンクにできるように分ける */
export function citeParts(text: string, sources: readonly BudgetSource[]): CitePart[] {
  const parts: CitePart[] = [];
  let at = 0;
  for (const c of findCites(text, sources)) {
    if (c.start > at) parts.push({ text: text.slice(at, c.start) });
    parts.push({ text: text.slice(c.start, c.end), source: c.source });
    at = c.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** 資料の中の場所（where）を、「、」で1か所ずつに分ける（かっこの中の「、」では分けない） */
export function whereClauses(where: string | undefined): string[] {
  return where ? splitOutside(where, '、', false) : [];
}

/** 場所のうち、どれかのことばを含むもの。ことばの順に、はじめに当たったことばのものだけを返す。どれも当たらなければ空 */
export function pickWhere(where: string | undefined, keys: readonly string[]): string[] {
  const all = whereClauses(where);
  for (const k of keys) {
    if (!k) continue;
    const hit = all.filter(c => c.includes(k));
    if (hit.length) return hit;
  }
  return [];
}

export interface SourceRef {
  source: BudgetSource;
  /** 資料の中の場所。この項目に当たる部分だけ。分からなければ、資料の where のすべて（なければ null） */
  where: string | null;
}

const ref = (source: BudgetSource, keys: readonly string[]): SourceRef => {
  const hit = pickWhere(source.where, keys);
  return { source, where: hit.length ? hit.join('、') : (source.where ?? null) };
};

/**
 * その項目の金額をとった資料と、資料の中の場所。
 *   ・分野と内訳：データの src が指す資料。場所は、分野の主要経費の名前（国債費・防衛関係費）に当たる部分。なければ主要経費別の表
 *   ・財源と一般会計：データに src がないので、図の説明の文（capRoot・capDrill）で名前があがっている資料のうち、場所がこの項目に当たるもの。
 *     ことばは、くわしい順にためし、はじめに当たったことばの資料だけを出す（税目ごとの税は「税目別」の表がある資料だけで、
 *     税収の合計しかない歳入歳出概算は出さない）
 */
export function amountSources(budget: BudgetFile, node: Pick<FlowNode, 'id' | 'kind'>): SourceRef[] {
  const sources = budget.sources ?? [];
  const byId = (id: string | undefined): BudgetSource | null => (id ? (sources.find(s => s.id === id) ?? null) : null);
  if (node.kind === 'use') {
    const u = budget.use.find(x => x.id === node.id);
    const s = byId(u?.src);
    return u && s ? [ref(s, [u.long, '主要経費'])] : [];
  }
  if (node.kind === 'item') {
    const parent = parentUseOf(budget, node.id);
    const item = parent?.drill?.items.find(i => i.id === node.id);
    const s = byId(item?.src);
    return parent && s ? [ref(s, [parent.long, '主要経費別'])] : [];
  }
  const keys = node.kind === 'pool' ? ['総額'] : revenueKeys(budget.src.find(s => s.id === node.id));
  if (!keys.length) return [];
  const cited = citedSources(budget.fy.capRoot, sources);
  const candidates = [...cited, ...citedSources(budget.fy.capDrill, sources).filter(s => !cited.some(c => c.id === s.id))];
  for (const k of keys) {
    const hits = candidates.filter(s => pickWhere(s.where, [k]).length > 0);
    if (hits.length) return hits.map(s => ref(s, [k]));
  }
  return cited.map(s => ({ source: s, where: s.where ?? null }));
}

/** 1人あたりの金額に使った人口の資料（統計局の人口推計）。なければ null */
export function popSource(budget: BudgetFile): BudgetSource | null {
  const sources = budget.sources ?? [];
  return sources.find(s => s.id === 'stat-pop') ?? sources.find(s => s.name.includes('人口推計')) ?? null;
}

/** 資料の短い名前：はじめの「…」まで（「財務省「令和８年度予算」（予算の…一覧）」→「財務省「令和８年度予算」」）。「…」がなければそのまま */
export function shortSourceName(name: string): string {
  const end = name.indexOf('」');
  return end >= 0 && name.indexOf('「') < end ? name.slice(0, end + 1) : name;
}

/**
 * 予算のいま（lifeNote）の出典：当初予算の成立と6月の補正予算（予算の一覧のページ・補正予算のフレーム）と、
 * 11月24日の第2次補正予算の編成の指示（首相官邸）。データに lifeNote の出典の欄がないので、資料のIDで引く（ない資料はとばす）
 */
export const LIFE_SOURCE_IDS = ['mof-fy2026', 'mof-hosei1-frame', 'kantei-1124'] as const;

export function lifeSources(budget: BudgetFile): BudgetSource[] {
  const sources = budget.sources ?? [];
  return LIFE_SOURCE_IDS.flatMap(id => sources.filter(s => s.id === id));
}

/** 財源の項目が、資料の場所のどのことばに当たるか */
function revenueKeys(s: FlowSource | undefined): string[] {
  if (!s) return [];
  if (s.tax) return ['税目別', '税収'];
  if (s.trend || s.alias?.includes('国債')) return ['公債金', '公債'];
  return [s.name];
}

/* ---------- 推移 ---------- */

/** 10年の推移（当初予算、兆円）。データにあるのは、分野・国債・一般会計の総額だけ（内訳にはない） */
export function trendOf(budget: BudgetFile, node: Pick<FlowNode, 'id' | 'kind'>): number[] | null {
  const t =
    node.kind === 'use'
      ? budget.use.find(u => u.id === node.id)?.trend
      : node.kind === 'src'
        ? budget.src.find(s => s.id === node.id)?.trend
        : node.kind === 'pool' || node.id === POOL_ID
          ? budget.fy.trend
          : undefined;
  return t && t.length > 1 ? t : null;
}

/* ---------- 表 ---------- */

export interface FlowRow {
  node: FlowNode;
  /** 表の中のまとまり（財源・一般会計・使いみち／分野・内訳） */
  group: string;
  /** 全体（一般会計の総額）に占める割合（0〜1） */
  share: number;
  /** 内訳の図で、分野の中に占める割合（0〜1）。全体の図では null */
  inGroup: number | null;
  /** 表の中でいちばん大きい項目に対する大きさ（0〜1）。行の横棒の長さ */
  bar: number;
  sources: SourceRef[];
}

/** 図と同じ内容の表の行（1つの項目に1行）。並びは図と同じ */
export function flowRows(budget: BudgetFile, fm: FlowModel): FlowRow[] {
  const total = budget.fy.total;
  const max = Math.max(0, ...fm.cols.flatMap(c => c.nodes.map(n => n.v)));
  return fm.cols.flatMap(c =>
    c.nodes.map(node => ({
      node,
      group: c.title,
      share: total > 0 ? node.v / total : 0,
      inGroup: node.share ?? (fm.key !== 'root' && node.kind === 'use' ? 1 : null),
      bar: max > 0 && node.v > 0 ? node.v / max : 0,
      sources: amountSources(budget, node)
    }))
  );
}

/** 表の下に並べる資料（行の出典を、はじめに出てきた順に番号をふる。extra は、そのあとに足す資料：1人あたりの人口など） */
export function sourceNotes(rows: readonly FlowRow[], extra: readonly BudgetSource[] = []): { notes: BudgetSource[]; numberOf: (id: string) => number } {
  const notes: BudgetSource[] = [];
  for (const s of [...rows.flatMap(r => r.sources.map(x => x.source)), ...extra]) if (!notes.some(n => n.id === s.id)) notes.push(s);
  return { notes, numberOf: id => notes.findIndex(n => n.id === id) + 1 };
}

/* ---------- 内訳の大きさ ---------- */

/** 内訳を開いた分野が、全体（一般会計の総額）の中でどれくらいか */
export function groupScale(budget: BudgetFile, u: Pick<FlowUse, 'v'>): { share: number; total: number } {
  const total = budget.fy.total;
  return { share: total > 0 ? u.v / total : 0, total };
}

/** 項目（分野か内訳）の DrillItem。なければ null */
export function itemOf(budget: BudgetFile, id: string): DrillItem | null {
  return parentUseOf(budget, id)?.drill?.items.find(i => i.id === id) ?? null;
}
