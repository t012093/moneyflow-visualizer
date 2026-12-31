/**
 * 1つの事業（#project/）と1つの支出先（#payee/）の計算。画面に依らないので、ここにまとめてテストする。
 *   ・年度ごとの予算と執行（歳出予算現額が空のときの補い方、執行のある最新の年度）
 *   ・「お金のゆくえ」の3本の横棒（予算・使ったお金・支出先）と、支出先の合計が執行額を超えるときの扱い
 *   ・シートの数字が合わない年度（使ったお金が使えたお金より多い。執行率100%超）の扱い
 *   ・支出先を、法人ごと・「府省から直接」と「その先」に分けてまとめる
 *   ・1つの法人に支払った事業
 * 金額はどれも円。
 */
import type { RsPayee, RsProject, RsProjectLite, RsYear } from '../types.ts';
import { pieces } from './format.ts';
import { foldText, tidyText } from './text.ts';
import { fmtYen } from './yen.ts';

/* ---------- 年度ごとの予算と執行 ---------- */

export interface YearRow {
  year: number;
  /** 当初予算 */
  initial: number;
  /** 補正予算 */
  supplementary: number;
  /** 前年度からの繰越し */
  carried: number;
  /** 予備費など */
  reserve: number;
  /** 使えたお金（歳出予算現額）。シートに無いときは、当初＋補正＋繰越し＋予備費（どれも0なら null）。0と書かれていても、使ったお金があれば null */
  available: number | null;
  /** 執行額（まだ無ければ null） */
  spent: number | null;
  /** 執行率（％）。シートに無ければ、執行額 ÷ 使えたお金 で出す */
  rate: number | null;
  /** 翌年度の要求額 */
  request: number | null;
}

export function yearRow(y: RsYear): YearRow {
  const [year, initial, supplementary, carried, reserve, avail, spent, rate, request] = y;
  const sum = initial + supplementary + carried + reserve;
  // 使えたお金が0なのに使ったお金がある年度は、シートの2つの数字が合わないので、「0円」ではなく、記載なしとして出す
  const available = avail === 0 && (spent ?? 0) > 0 ? null : (avail ?? (sum > 0 ? sum : null));
  const computed = available != null && available > 0 && spent != null ? Math.round((spent / available) * 1000) / 10 : null;
  return { year, initial, supplementary, carried, reserve, available, spent, rate: rate ?? computed, request };
}

/** 年度の古い順 */
export function yearRows(p: Pick<RsProject, 'years'>): YearRow[] {
  return p.years.map(yearRow).sort((a, b) => a.year - b.year);
}

/* ---------- シートの数字が合わない年度 ---------- */

/**
 * 執行率（％）がこれを超える年度は、シートの数字が合わないとみなす：使ったお金（執行額）が、使えたお金（歳出予算現額）より多く書かれている。
 * 使えたお金より多くは使えないので、どちらかの記入のまちがい（桁のちがいなど）か、流用などで増えた分がシートに載っていないことが考えられる。
 * シートの執行率は小数第1位まで。執行額を千円に丸めた端数のために、執行額が使えたお金をわずかに上回る年度は 100.0% と書かれているので、それは合うものとする。
 * 合わない年度の執行額からは、割合（執行率のほかの、支出先の割合や「一覧に載っていない分」）を出さない
 */
export const RATE_LIMIT = 100;

/** 執行率が100%を超える（シートの数字が合わない）か。執行率がなければ false */
export const rateOver = (rate: number | null | undefined): boolean => rate != null && Number.isFinite(rate) && rate > RATE_LIMIT;

/** 執行額のある、いちばん新しい年度。無ければ null */
export function latestSpent(rows: readonly YearRow[]): YearRow | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r && r.spent != null) return r;
  }
  return null;
}

/**
 * 使ったお金の書かれていない年度に書くことば。シートの年度（いまの年度）からは、まだ終わっていないので「まだなし」。
 * それより前の年度は、もう終わっていて、シートに書かれていないだけなので「記録なし」（「まだ」とは言わない）
 */
export const noSpentWord = (year: number, sheetYear: number): string => (year >= sheetYear ? 'まだなし' : '記録なし');

/** 使ったお金の記録が無いのは、まだ始まったばかりだからか（シートの年度からの事業で、前の年度の行も無い）。始まりが書かれていなければ、そうは言わない */
export const notYetSpent = (rows: readonly YearRow[], start: number | null, sheetYear: number): boolean =>
  start != null && start >= sheetYear && !rows.some(r => r.year < sheetYear && (r.available ?? 0) > 0);

/** シートのどこかに、0でない金額があるか（年度ごとの予算・使ったお金・要求か、支出先） */
export const hasAnyAmount = (rows: readonly YearRow[], payees: readonly Pick<RsPayee, 'amount'>[]): boolean =>
  payees.some(p => p.amount > 0) || rows.some(r => (r.available ?? 0) > 0 || (r.spent ?? 0) > 0 || (r.request ?? 0) > 0);

/* ---------- 支出先のまとめ ---------- */

export interface PayeeGroup {
  /** 「府省から直接」と「その先」で別のものにする */
  key: string;
  name: string;
  corp: string | null;
  /** 支出額の合計 */
  amount: number;
  /** 契約の件数の合計 */
  contracts: number;
  /** もとの記載（支出額の大きい順） */
  rows: RsPayee[];
  /** いちばん大きい記載の契約の方式 */
  method: string | null;
  direct: boolean;
}

/** 支出先を、法人番号（無ければ名前）ごとにまとめる。「府省から直接」と「その先」は分けたまま。どちらも支出額の大きい順 */
export function groupPayees(payees: readonly RsPayee[]): { direct: PayeeGroup[]; further: PayeeGroup[] } {
  const map = new Map<string, PayeeGroup>();
  for (const p of payees) {
    const name = tidyText(p.name);
    const key = (p.direct ? 'd:' : 'f:') + (p.corp ?? 'n:' + name);
    const g = map.get(key);
    if (g) {
      g.amount += p.amount;
      g.contracts += p.n;
      g.rows.push(p);
    } else {
      map.set(key, { key, name, corp: p.corp, amount: p.amount, contracts: p.n, rows: [p], method: null, direct: p.direct });
    }
  }
  const all = [...map.values()];
  for (const g of all) {
    g.rows.sort((a, b) => b.amount - a.amount);
    g.method = g.rows[0]?.method ?? null;
  }
  const order = (a: PayeeGroup, b: PayeeGroup): number => b.amount - a.amount || (a.name < b.name ? -1 : 1);
  return { direct: all.filter(g => g.direct).sort(order), further: all.filter(g => !g.direct).sort(order) };
}

/** くらべるための名前（全角・半角、大文字・小文字と、空白のちがいは気にしない） */
const nameKey = (name: string): string => foldText(name).replace(/ /g, '');

/** この記載の名前が、まとめた行の名前 shown とちがうとき、シートの名前。同じなら null */
export function otherName(r: Pick<RsPayee, 'name'>, shown: string): string | null {
  const name = tidyText(r.name);
  return name && nameKey(name) !== nameKey(shown) ? name : null;
}

/**
 * まとめた行に、行の名前とちがう名前の記載があるときの、そのことば（無ければ ''）。元のシートで、同じ法人番号に別の名前
 * （別の市、支社、1つの府省の中の局など）が書かれていることがある。まとめても、その名前を消さないために、行と契約の中身で言う。
 * 2つ以上なら、いくつの名前かも言う（10の局の合計が、行の名前の局だけの金額に見えないように）
 */
export function mixedNames(g: Pick<PayeeGroup, 'name' | 'rows'>): string {
  const n = new Set(g.rows.filter(r => otherName(r, g.name) != null).map(r => nameKey(r.name))).size;
  return n ? `ほかの${n > 1 ? `${pieces(n)}の` : ''}名前の記載を含む` : '';
}

/** シートに「その他」という名前でまとめて書かれた支出先に付ける説明。画面のほかの「そのほか」「一覧に載っていない分」と取りちがえないように */
export const payeeLabel = (name: string): string => (name === 'その他' ? 'その他（シートに、この名前でまとめて書かれた分）' : name);

/** 方式がいくつもあるときの、ちがう方式の一覧（記載の順） */
export function methodsOf(g: Pick<PayeeGroup, 'rows'>): string[] {
  return [...new Set(g.rows.map(r => r.method).filter((m): m is string => !!m))];
}

/** 支出先の合計が、その年度の執行額をこれ（割合）より超えたら「超えている」とみなす。端数の丸めのちがいは数えない */
export const EXCEED_TOLERANCE = 0.01;

/** 支出先に書かれた金額が、その年度の執行額より大きいか（何年分かの契約や、元の記載の誤りなど） */
export function exceedsSpent(amount: number, spent: number): boolean {
  if (!(amount > 0)) return false;
  if (!(spent > 0)) return true;
  return amount > spent * (1 + EXCEED_TOLERANCE);
}

/**
 * 支出先の割合（使ったお金のうち何％か）を出すときの分母。
 * 府省から直接の支出先の合計 listed が執行額を少し（端数の丸めのちがいほど、1%以内）超えるときは、その合計を分母にして、
 * 割合を足しても100%を超えないようにする。執行額が無い・0のとき、合計が執行額を1%より大きく超える（割合がうそになる）ときは null。
 */
export function shareBase(listed: number, spent: number | null): number | null {
  if (spent == null || !(spent > 0)) return null;
  if (exceedsSpent(listed, spent)) return null;
  return Math.max(spent, listed);
}

/**
 * 支出先の一覧の、割合の分母（base）と横棒の目盛り（max）。amounts は、並べる行の金額（同じ支出先への分は1行にまとめたもの：groupPayees）。
 * 支出先の年度の執行額（spent。その年度の支払いとして出せないときは null）に対する割合を出す。
 * その年度のシートの数字が合わない（unreconciled：執行率100%超）ときは、割合を出さず、目盛りも支出先の金額だけで決める
 * （まちがっているかもしれない執行額にそろえると、支出先の横棒が見えなくなる）
 */
export function payeeScale(amounts: readonly number[], listed: number, spent: number | null, unreconciled: boolean): { base: number | null; max: number } {
  const top = Math.max(0, ...amounts);
  if (unreconciled) return { base: null, max: top };
  return { base: shareBase(listed, spent), max: Math.max(spent ?? 0, top) };
}

/** 府省から直接の支出先の合計 */
export const directTotal = (groups: readonly Pick<PayeeGroup, 'amount' | 'direct'>[]): number => groups.reduce((s, g) => s + (g.direct ? g.amount : 0), 0);

/**
 * シートの支出先が、府省から直接の相手だけで終わっているか（その先の再委託などで、だれにいくら支払われたかは、シートに無い）。
 * データに全部の記載がある事業だけ（大きい順の10件までしか無い事業は、のこりの中に、その先の相手がいるかもしれない）。
 * この先の支払いそのものがシートに無い、という意味ではない：シートの図には、「医療機関」のように、支出先の名前も金額も無い先が
 * 書かれていることがある（2026年度のシートで36事業）。このデータは名前のある支出先だけなので、その事業を見分けられない
 */
export const endsAtDirect = (p: Pick<RsProject, 'payees' | 'payeeCount'>): boolean => p.payees.length > 0 && p.payeeCount <= p.payees.length && p.payees.every(x => x.direct);

/**
 * 支出先の一覧に、どの年度のものとして見出しを付けるか。
 *   names-only  金額がどれも0（シートに名前だけが載っている）。年度も金額も書かない
 *   no-exec     支出先の年度（シートの年度の前年度）の執行額の記録がない事業。その年度の支払いとは書かない
 *   year        その年度の支払いとして書く
 */
export type PayeeListKind = 'names-only' | 'no-exec' | 'year';

export function payeeListKind(payees: readonly Pick<RsPayee, 'amount'>[], rows: readonly YearRow[], payeeYear: number): PayeeListKind {
  if (!payees.some(p => p.amount > 0)) return 'names-only';
  const row = rows.find(r => r.year === payeeYear);
  return row && row.spent != null ? 'year' : 'no-exec';
}

/* ---------- 「お金のゆくえ」の横棒 ---------- */

export interface FlowSegment {
  /** 支出先のまとめの key。'rest' は一覧に載っているほかの支出先、'unlisted' は一覧に載っていない分 */
  key: string;
  name: string;
  amount: number;
  /** 色の番号（1〜）。0 は「そのほか」、−1 は「一覧に載っていない分」（枠だけで描く） */
  color: number;
}

export type PayeeBar =
  /** 支出先ごとに分けて描ける。listed は府省から直接の支出先の合計、base は割合の分母（shareBase） */
  | { kind: 'split'; segments: FlowSegment[]; listed: number; base: number }
  /** 府省から直接の支出先の合計が、執行額より大きい（割合を描かない） */
  | { kind: 'exceed'; listed: number }
  /** その年度のシートの数字が合わない（執行率100%超）。まちがっているかもしれない執行額に対する割合は描かない */
  | { kind: 'unreconciled'; listed: number }
  /** 府省から直接の支出先が書かれていない、または執行額が0 */
  | { kind: 'none' }
  /** 支出先と執行額の年度がちがう */
  | { kind: 'other-year' };

export interface FlowBars {
  year: number;
  /** 使えたお金（歳出予算現額）。分からなければ null */
  available: number | null;
  spent: number;
  /** 使わなかったお金（使えたお金 − 執行額。マイナスなら 0） */
  unspent: number;
  rate: number | null;
  /** シートの数字が合わない年度（使ったお金が使えたお金より多い。執行率100%超。rateOver） */
  unreconciled: boolean;
  /** 3本の横棒に共通の目盛りの最大値 */
  scale: number;
  payees: PayeeBar;
}

/** 色を付ける支出先の数（残りは「そのほか」） */
export const TOP_PAYEES = 5;

/**
 * 執行額のある最新の年度について、「お金のゆくえ」の3本の横棒を作る。執行額のある年度が無ければ null。
 * 支出先（シートの年度の前年度のもの）は、年度が執行額と同じときだけ重ねる。
 * 3本目は使ったお金の内訳：大きい支出先（府省から直接）を top 先まで色分けし、一覧に載っているほかの支出先を「そのほか」、
 * 使ったお金のうち一覧に載っていない分（上位10件の外の支出先など）を「一覧に載っていない分」にする。
 * 府省から直接の支出先の合計が執行額を超えるときは、まちがった割合を描かないように、支出先の棒は作らない。
 * シートの数字が合わない年度（執行率100%超）も、支出先の棒は作らない（執行額がまちがっているかもしれないので、それに対する割合も「一覧に載っていない分」も出さない）。
 */
export function flowBars(p: Pick<RsProject, 'years' | 'payees'>, payeeYear: number, top = TOP_PAYEES): FlowBars | null {
  const latest = latestSpent(yearRows(p));
  if (!latest || latest.spent == null) return null;
  const spent = latest.spent;
  const available = latest.available != null && latest.available > 0 ? latest.available : null;
  const unspent = available != null ? Math.max(0, available - spent) : 0;
  const { direct } = groupPayees(p.payees);
  const listed = direct.reduce((s, g) => s + g.amount, 0);
  const unreconciled = rateOver(latest.rate);

  let payees: PayeeBar;
  if (latest.year !== payeeYear) payees = { kind: 'other-year' };
  else if (unreconciled) payees = { kind: 'unreconciled', listed };
  else if (!direct.length || !(listed > 0) || !(spent > 0)) payees = { kind: 'none' };
  else if (exceedsSpent(listed, spent)) payees = { kind: 'exceed', listed };
  else {
    const shown = direct.slice(0, top).filter(g => g.amount > 0);
    const segments: FlowSegment[] = shown.map((g, i) => ({ key: g.key, name: payeeLabel(g.name) + (mixedNames(g) && `（${mixedNames(g)}）`), amount: g.amount, color: i + 1 }));
    const rest = listed - shown.reduce((s, g) => s + g.amount, 0);
    if (rest > 0) segments.push({ key: 'rest', name: 'そのほか', amount: rest, color: 0 });
    // 丸めのちがい（執行額の 1% 未満）は「一覧に載っていない分」にしない
    const unlisted = spent - listed;
    if (unlisted > spent * EXCEED_TOLERANCE) segments.push({ key: 'unlisted', name: '一覧に載っていない分', amount: unlisted, color: -1 });
    payees = { kind: 'split', segments, listed, base: Math.max(spent, listed) };
  }
  const payeeTotal = payees.kind === 'split' ? payees.segments.reduce((s, g) => s + g.amount, 0) : 0;
  return {
    year: latest.year,
    available,
    spent,
    unspent,
    rate: latest.rate,
    unreconciled,
    scale: Math.max(available ?? 0, spent, payeeTotal),
    payees
  };
}

/** 支出先のまとめ（key）→ 色の番号。横棒に描いた支出先だけ */
export function colorByKey(bars: FlowBars | null): Map<string, number> {
  const out = new Map<string, number>();
  if (bars?.payees.kind === 'split') for (const s of bars.payees.segments) if (s.color > 0) out.set(s.key, s.color);
  return out;
}

/** 支出先の線が1つの相手だけのとき（線は分かれていない）。番号と、番号の説明は、分けた線のためのものなので出さない */
export const onePayee = (bars: FlowBars | null): boolean => bars?.payees.kind === 'split' && bars.payees.segments.length === 1;

/* ---------- 一般会計と特別会計 ---------- */

export interface AccountSplit {
  total: number;
  general: number;
  special: number;
  /** 特別会計の名前（「年金」「労働保険」など） */
  specialNames: string[];
}

/** 今年度の当初予算の、一般会計と特別会計の内訳（索引の b と g、くわしい記録の accounts から） */
export function accountSplit(lite: Pick<RsProjectLite, 'b' | 'g'>, accounts: readonly string[]): AccountSplit {
  const special = Math.max(0, lite.b - lite.g);
  return { total: lite.b, general: lite.g, special, specialNames: accounts.filter(a => a !== '一般会計') };
}

/* ---------- 大きく出す数字（予算・使ったお金・来年度の要求） ---------- */

/** 支出先と執行額が表す年度（レビューシートの年度の前年度） */
export const payeeYearOf = (sheetYear: number): number => sheetYear - 1;

export interface BudgetFigure {
  year: number;
  /** initial：当初予算／available：当初予算は0で、補正や繰越しなどで使えるお金（歳出予算現額） */
  kind: 'initial' | 'available';
  value: number;
  /** 一般会計と特別会計の両方があるときだけ、その内訳 */
  split: AccountSplit | null;
  /** 特別会計だけでまかなうときの、特別会計の名前 */
  specialOnly: string[] | null;
}

/**
 * 今年度（シートの年度）の予算。当初予算があればそれ、当初予算が0でも補正や繰越しで使えるお金があればそれ。
 * その年度の記載が無い、またはどれも0なら null（0とは書かない）。
 * 一般会計・特別会計の内訳は、索引の b と g が当初予算と合うときだけ付ける。
 */
export function budgetFigure(
  rows: readonly YearRow[],
  year: number,
  lite: Pick<RsProjectLite, 'b' | 'g'> | null,
  accounts: readonly string[]
): BudgetFigure | null {
  const row = rows.find(r => r.year === year);
  if (!row) return null;
  if (row.initial > 0) {
    const split = lite && lite.b === row.initial ? accountSplit(lite, accounts) : null;
    const both = split != null && split.general > 0 && split.special > 0;
    const specialOnly = split != null && split.general === 0 && split.special > 0 ? split.specialNames : null;
    return { year, kind: 'initial', value: row.initial, split: both ? split : null, specialOnly };
  }
  if (row.available != null && row.available > 0) return { year, kind: 'available', value: row.available, split: null, specialOnly: null };
  return null;
}

export interface RequestFigure {
  /** 要求する年度（シートの年度の翌年度） */
  year: number;
  value: number;
  /** くらべる今年度の当初予算。0 や記載なしは null */
  base: number | null;
  diff: number | null;
  pct: number | null;
}

/** 来年度の要求額（シートの年度の行の「翌年度要求額」）と、今年度の当初予算からの増減。記載が無ければ null */
export function requestFigure(rows: readonly YearRow[], sheetYear: number): RequestFigure | null {
  const row = rows.find(r => r.year === sheetYear);
  if (!row || row.request == null) return null;
  const base = row.initial > 0 ? row.initial : null;
  return {
    year: sheetYear + 1,
    value: row.request,
    base,
    diff: base != null ? row.request - base : null,
    pct: base != null ? ((row.request - base) / base) * 100 : null
  };
}

/* ---------- 予算と執行の推移 ---------- */

export interface YearBar {
  year: number;
  available: number | null;
  spent: number | null;
  rate: number | null;
  /** シートの数字が合わない年度（執行率100%超。rateOver） */
  doubt: boolean;
  /** 使ったお金が目盛りをこえるので、右はしで止めている（合わない年度だけに起こる。目盛りは、ほかの年度の数で決めるため） */
  capped: boolean;
  /** 横棒の長さ（％、全年度に共通の目盛り） */
  availPct: number;
  spentPct: number;
}

/**
 * 年度ごとの「使えたお金」と「使ったお金」を、1つの目盛りの横棒にする。古い順。数の無い年度は除く。
 * シートの数字が合わない年度（doubt）の使ったお金は、目盛りを決めない（まちがっているかもしれない1つの数のために、ほかの年度の横棒が見えなくならないように）。
 * その横棒は、目盛りをこえるときは右はしで止める（capped。画面では、合わない年度の印を付けて描き、止めた年度があるときだけ凡例にそう書く）。ほかに数がなければ、その数で目盛りを決める
 */
export function yearBars(rows: readonly YearRow[]): { bars: YearBar[]; max: number } {
  const live = rows.filter(r => (r.available ?? 0) > 0 || r.spent != null);
  const top = (sure: boolean): number => Math.max(0, ...live.map(r => Math.max(r.available ?? 0, sure && rateOver(r.rate) ? 0 : (r.spent ?? 0))));
  const max = top(true) || top(false);
  const pct = (v: number | null): number => (v != null && v > 0 && max > 0 ? Math.min(100, (v / max) * 100) : 0);
  return {
    bars: live.map(r => ({
      year: r.year,
      available: r.available,
      spent: r.spent,
      rate: r.rate,
      doubt: rateOver(r.rate),
      capped: r.spent != null && max > 0 && r.spent > max,
      availPct: pct(r.available),
      spentPct: pct(r.spent)
    })),
    max
  };
}

/* ---------- 1つの法人に支払った事業 ---------- */

export interface PayeeProject {
  id: string;
  /** くわしい記録。読めなかった（一覧に無い）ときは null */
  project: RsProject | null;
  /** その事業の中の、この法人の記載（支出額の大きい順）。上位10件の支出先に入っていなければ空 */
  rows: RsPayee[];
  /** この法人への支出額の合計。記載が見つからなければ null。0 は金額の記載なし（画面では paidShow で「0円」と出さない） */
  amount: number | null;
  direct: boolean;
}

/**
 * 支出先の索引（payees.json）が挙げる事業 ids について、その法人への支払いを並べる。
 * 並びは、画面に出す金額（その事業の中の、この法人の記載をすべて足したもの）の大きい順。同じ額なら ID の順。
 * 事業のくわしい記録には上位10件の支出先しかないので、この法人が入っていない事業は、金額なし（null）で、索引の順のままうしろに残す。
 */
export function payeeProjects(corp: string, ids: readonly string[], projects: readonly RsProject[]): PayeeProject[] {
  const byId = new Map(projects.map(p => [p.id, p]));
  const out: PayeeProject[] = [];
  for (const id of new Set(ids)) {
    const project = byId.get(id) ?? null;
    const rows = project ? project.payees.filter(p => p.corp === corp).sort((a, b) => b.amount - a.amount) : [];
    out.push({ id, project, rows, amount: rows.length ? rows.reduce((s, r) => s + r.amount, 0) : null, direct: rows.some(r => r.direct) });
  }
  const known = out.filter(x => x.amount != null).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [...known, ...out.filter(x => x.amount == null)];
}

/** 支出先の画面の1行に並べる、シートの名前の数。1つの府省の局などで、10をこえることがある。のこりは数を言う（どれも、事業の画面の契約の中身に出ている） */
const SHEET_NAMES = 5;

/**
 * 1つの法人への記載が、法人の名前 corpName とちがう名前で書かれているときの、シートの名前（どれも同じ名前なら null）。
 * 2つ以上の名前があれば、名前ごとの金額（大きい順）も添える：別の相手への支払いが、この法人への支払いに見えないように
 */
export function sheetNames(rows: readonly RsPayee[], corpName: string): { name: string; amount: number | null }[] | null {
  const by = new Map<string, { name: string; amount: number }>();
  for (const r of rows) {
    const key = nameKey(r.name);
    const hit = by.get(key);
    if (hit) hit.amount += r.amount;
    else by.set(key, { name: tidyText(r.name), amount: r.amount });
  }
  if (!rows.some(r => otherName(r, corpName) != null)) return null;
  const list = [...by.values()].sort((a, b) => b.amount - a.amount);
  return list.map(x => ({ name: x.name, amount: list.length > 1 && x.amount > 0 ? x.amount : null }));
}

/** シートの名前の1文：「シートの名前：郡山市 1.4億円、いわき市 5,051万円」。どれも法人の名前と同じなら null */
export function sheetNamesText(rows: readonly RsPayee[], corpName: string): string | null {
  const names = sheetNames(rows, corpName);
  if (!names) return null;
  const said = names.slice(0, SHEET_NAMES).map(x => x.name + (x.amount != null ? ` ${fmtYen(x.amount)}` : ''));
  const rest = names.length - said.length;
  return `シートの名前：${said.join('、')}${rest > 0 ? `、ほか${pieces(rest)}` : ''}`;
}

/**
 * 支払った事業の1行に、金額をどう出すか。事業の画面（payeeListKind）と同じく、0 は「0円」ではなく「金額の記載なし」にする。
 *   amount              この法人への支出額（0より大きい）を出し、横棒を添える
 *   no-amount           記載はあるが、金額が0（金額の記載なし。名前だけの一覧の事業もこれ）
 *   unlisted            この事業の、支出額の大きい上位の支出先に入っていない。金額はここでは分からない
 *   unlisted-no-amount  上位の支出先に入っていないが、金額の記載がないと分かっている。
 *                       その事業の支出先にどれも金額が無い（上位は支出額の大きい順に選んでいるので、残りも0）か、この法人の記載の合計が0のとき。
 *                       「上位10件に入っていない」とは書かない（金額が無いので、大きい順に選んだわけではない）
 *   missing             くわしい記録が読めない
 */
export type PaidShow = 'amount' | 'no-amount' | 'unlisted' | 'unlisted-no-amount' | 'missing';

export function paidShow(item: Pick<PayeeProject, 'project' | 'rows' | 'amount'>, corpTotal: number): PaidShow {
  const p = item.project;
  if (!p) return 'missing';
  if (item.rows.length) return item.amount != null && item.amount > 0 ? 'amount' : 'no-amount';
  return corpTotal > 0 && p.payees.some(x => x.amount > 0) ? 'unlisted' : 'unlisted-no-amount';
}

/**
 * くわしい記録に、支出額の大きい順にいくつの支出先まで載っているか（多くても10）。1つの支出先に名前がいくつも書かれていると、
 * 記載の数（payees.length）は10より多い（yukue/collector/src/datasets/rs.ts の TOP_PAYEES）
 */
export const listedPayees = (p: Pick<RsProject, 'payees'>): number => Math.min(10, p.payees.length);

/**
 * 支払った事業が2つ以上あって、どの行も「支出額の大きい上位に入っていない」（unlisted）で、上位の件数も同じなら、その件数。
 * 同じわけを行ごとにくり返さず、一覧の上で1回だけ言うため。1つでもちがう行があれば null（行ごとに書く）
 */
export function allUnlisted(items: readonly Pick<PayeeProject, 'project' | 'rows' | 'amount'>[], corpTotal: number): number | null {
  if (items.length < 2 || !items.every(it => paidShow(it, corpTotal) === 'unlisted')) return null;
  const listed = new Set(items.map(it => (it.project ? listedPayees(it.project) : 0)));
  const [n] = listed;
  return listed.size === 1 && n ? n : null;
}

/**
 * 支出先の画面の「記載された支出額の合計」に付ける年度。事業の画面と同じ決まりで、
 * 合計が0（金額の記載なし）のときと、読めた事業に、支出先の年度の執行額の記録がない事業（payeeListKind が no-exec）があるときは付けない（null）。
 */
export function payeeTotalYear(total: number, projects: readonly Pick<RsProject, 'years' | 'payees'>[], payeeYear: number): number | null {
  if (!(total > 0)) return null;
  return projects.some(p => payeeListKind(p.payees, yearRows(p), payeeYear) === 'no-exec') ? null : payeeYear;
}

/** 国税庁 法人番号公表サイトの、その法人の情報のページ（13桁の数字のときだけ） */
export function ntaUrl(corp: string | null | undefined): string | null {
  return corp && /^\d{13}$/.test(corp) ? `https://www.houjin-bangou.nta.go.jp/henkorireki-johoto.html?selHouzinNo=${corp}` : null;
}

/**
 * 行政事業レビュー見える化サイトの「シート検索」のページ。サイトの「データに関する留意事項」に、「支出先名」でシートを検索できる
 * （法人番号が入力されている支出先が対象）と書かれている（docs/datasets.md）。支出先の画面に出しきれない記載の、次の行き先。
 * 出典がそのサイトのときだけ返す（ほかの出典のデータなら null）
 */
export const RS_SHEET_SEARCH = 'https://rssystem.go.jp/project';
export function sheetSearchUrl(sourceUrl: string | null | undefined): string | null {
  return typeof sourceUrl === 'string' && /^https:\/\/rssystem\.go\.jp(\/|$)/.test(sourceUrl) ? RS_SHEET_SEARCH : null;
}
