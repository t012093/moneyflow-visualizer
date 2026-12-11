import type { Matter, MatterEvent, MatterNext, OpenPoint, SourceLink, ThemeId, UpdateItem, UpdateType } from '../../../shared/types.ts';
import { billEventsFromSummary, billSummaryAgain } from '../sources/shugiin.ts';
import type { BillEvent, BillState } from '../sources/types.ts';
import { readJson } from '../store.ts';

/**
 * 案件（時間をかけて進むもの。ウォッチの単位）を組み立てる。通信はしない。
 * - 国会の議案：収集した議案の項目ごとに1件。経過の出来事（提出、各院での議決、公布）を段階の線の上に置く
 * - 人が定義した案件（data/matters/curated.json）：題と要約が決まりに合う動きを、出来事としてひも付ける
 */

/** 人が定義する案件（data/matters/curated.json の1件） */
export interface CuratedMatterDef {
  /** m: で始める */
  id: string;
  title: string;
  type: Exclude<UpdateType, 'news'>;
  theme: ThemeId;
  steps: string[];
  cur: number;
  amount?: string;
  summary?: string;
  qa?: { what: string; who: string; when: string };
  /** まだ決まっていないこと。by は書かなくてよい（curated になる） */
  open?: (Omit<OpenPoint, 'by'> & { by?: 'curated' })[];
  next?: MatterNext;
  links: SourceLink[];
  top?: boolean;
  /** 人が書いた出来事 */
  events?: MatterEvent[];
  /** ひも付ける動き：any のどれかが題か要約に合い、not のどれにも合わないもの（正規表現） */
  match: { any: string[]; not?: string[] };
  /** ひも付けた動きを、どの段階に置くか。上から順に見て、最初に合ったもの。advance なら、いまの段階もそこまで進める */
  stageRules?: { when: string; at: number; advance?: boolean }[];
}

export interface CuratedMattersFile {
  /** 人が最後に見直した日（任意） */
  updatedAt?: string;
  items: CuratedMatterDef[];
}

/** 人が定義した案件を読み、書きまちがい（正規表現、段階の番号）があるものは外して知らせる */
export function loadCuratedMatters(file: string): { defs: CuratedMatterDef[]; errors: string[] } {
  const raw = readJson<CuratedMattersFile>(file, { items: [] });
  const defs: CuratedMatterDef[] = [];
  const errors: string[] = [];
  for (const d of raw.items ?? []) {
    const problems: string[] = [];
    if (!/^m:/.test(d.id ?? '')) problems.push('id は m: で始めてください');
    if (!Array.isArray(d.steps) || !d.steps.length) problems.push('steps がありません');
    const inRange = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < (d.steps?.length ?? 0);
    if (!inRange(d.cur)) problems.push('cur が steps の範囲にありません');
    for (const re of [...(d.match?.any ?? []), ...(d.match?.not ?? []), ...(d.stageRules ?? []).map(r => r.when)]) {
      try { new RegExp(re); } catch { problems.push(`正規表現として読めません: ${re}`); }
    }
    if (!d.match?.any?.length) problems.push('match.any がありません');
    for (const r of d.stageRules ?? []) if (!inRange(r.at)) problems.push(`stageRules の at が steps の範囲にありません: ${r.when}`);
    for (const e of d.events ?? []) if (!inRange(e.at)) problems.push(`events の at が steps の範囲にありません: ${e.text}`);
    for (const o of d.open ?? []) if (!inRange(o.at)) problems.push(`open の at が steps の範囲にありません: ${o.q}`);
    if (problems.length) errors.push(`${d.id ?? '（idなし）'}: ${problems.join('、')}`);
    else defs.push(d);
  }
  return { defs, errors };
}

export interface BuildInput {
  /** 一覧（latest.json）の項目 */
  items: UpdateItem[];
  /** 人が書いた動きの陰に隠れて一覧に出ない、議案の項目（state/gian.json の item） */
  hidden: UpdateItem[];
  defs: CuratedMatterDef[];
  /** 議案の記録（state/gian.json）。経過の出来事が記録されていなければ、要約の文から読み戻す */
  gian: Record<string, BillState>;
  /** 前回の案件（matters.json）。AIが書いた「まだ決まっていないこと」を引き継ぎ、新しい出来事を見分けるのに使う */
  prev: Matter[];
}

export interface BuildResult {
  matters: Matter[];
  /** 案件ごとの、前回の matters.json になかった出来事 */
  fresh: Map<string, MatterEvent[]>;
}

const eventKey = (e: MatterEvent) => `${e.date}|${e.text}|${e.updateId ?? ''}`;
/** 古い順。同じ日は段階の順 */
const byOldest = (a: MatterEvent, b: MatterEvent) => a.date.localeCompare(b.date) || a.at - b.at;
const byNewestItem = (a: UpdateItem, b: UpdateItem) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

/** 審議が止まった（もう動かない）法案の審議状況 */
const STOPPED = /撤回|未了|否決|廃案|本院議了/;

/** 議案の経過の出来事。記録があればそれを、なければ要約の文から読み戻したものを使う */
export function billEventsOf(bill: UpdateItem, gian: Record<string, BillState>): BillEvent[] {
  return gian[bill.id]?.events ?? billEventsFromSummary(bill);
}

function billMatter(bill: UpdateItem, events: BillEvent[], hands: UpdateItem[], prevOpen: OpenPoint[]): Matter | null {
  if (!bill.stage || (bill.type !== 'law' && bill.type !== 'tax') || !events.length) return null;
  const promulgated = events.some(e => /^公布/.test(e.text));
  const moving = !promulgated && !STOPPED.test(bill.stage.label);
  const importance = Math.max(bill.importance, ...hands.map(h => h.importance));
  const evs = [...events].sort(byOldest).map(e => ({ date: e.date, at: e.at, text: e.text }));
  const m: Matter = {
    id: bill.id,
    title: bill.title,
    type: bill.type,
    theme: bill.theme,
    steps: bill.stage.steps,
    cur: bill.stage.index,
    ...(bill.amount ? { amount: bill.amount } : {}),
    summary: bill.summary,
    ...(bill.qa ? { qa: bill.qa } : {}),
    events: evs,
    ...(prevOpen.length ? { open: prevOpen } : {}),
    links: bill.links,
    updateIds: [bill, ...hands].sort(byNewestItem).map(i => i.id),
    origin: 'bill',
    ...(moving && importance >= 70 ? { top: true } : {}),
    updatedAt: evs[evs.length - 1].date
  };
  return m;
}

function curatedMatter(def: CuratedMatterDef, items: UpdateItem[], prevOpen: OpenPoint[]): Matter | null {
  const any = def.match.any.map(re => new RegExp(re));
  const not = (def.match.not ?? []).map(re => new RegExp(re));
  const rules = (def.stageRules ?? []).map(r => ({ ...r, re: new RegExp(r.when) }));
  const textOf = (u: UpdateItem) => `${u.title} ${u.originalTitle ?? ''} ${u.summary}`;
  const matched = items
    .filter(u => !u.noise && any.some(re => re.test(textOf(u))) && !not.some(re => re.test(textOf(u))))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const hand = (def.events ?? []).map(e => ({ ...e }));
  const handIds = new Set(hand.map(e => e.updateId).filter(Boolean));
  const seen = new Set(hand.map(e => `${e.date}|${e.text}`));
  let cur = def.cur;
  const auto: MatterEvent[] = [];
  for (const u of matched) {
    const rule = rules.find(r => r.re.test(textOf(u)));
    if (rule?.advance && rule.at > cur) cur = rule.at;
    if (handIds.has(u.id) || seen.has(`${u.date}|${u.title}`)) continue;
    seen.add(`${u.date}|${u.title}`);
    auto.push({ date: u.date, at: rule ? rule.at : cur, text: u.title, updateId: u.id, ...(u.links[0] ? { links: [u.links[0]] } : {}) });
  }
  const events = [...hand, ...auto].sort(byOldest);
  if (!events.length) return null;
  const curatedOpen: OpenPoint[] = (def.open ?? []).map(o => ({ ...o, by: 'curated' as const }));
  const open = [...curatedOpen, ...prevOpen.filter(o => o.by === 'ai')];
  const updateIds = [...new Set([...matched].sort(byNewestItem).map(u => u.id).concat(hand.map(e => e.updateId).filter((id): id is string => !!id)))];
  return {
    id: def.id,
    title: def.title,
    type: def.type,
    theme: def.theme,
    steps: def.steps,
    cur,
    ...(def.amount ? { amount: def.amount } : {}),
    ...(def.summary ? { summary: def.summary } : {}),
    ...(def.qa ? { qa: def.qa } : {}),
    events,
    ...(open.length ? { open } : {}),
    ...(def.next ? { next: def.next } : {}),
    links: def.links,
    updateIds,
    origin: 'curated',
    ...(def.top ? { top: true } : {}),
    updatedAt: events.reduce((d, e) => (e.date > d ? e.date : d), '')
  };
}

/**
 * 案件を組み立てる。出来事が1つもない案件は出さない。
 * 並びは、いちばん新しい出来事の日付の新しい順、同じ日はIDの順。
 */
export function buildMatters(input: BuildInput): BuildResult {
  const prevById = new Map(input.prev.map(m => [m.id, m] as const));
  const prevAi = (id: string) => (prevById.get(id)?.open ?? []).filter(o => o.by === 'ai');
  const out: Matter[] = [];

  // 人が書いた動きのうち、最初のリンクが議案の経過のページを指しているもの（その法案の案件に加える）
  const handsByUrl = new Map<string, UpdateItem[]>();
  for (const it of input.items) {
    if (it.sourceId !== 'curated') continue;
    for (const l of it.links) handsByUrl.set(l.url, [...(handsByUrl.get(l.url) ?? []), it]);
  }
  const bills = [...input.items.filter(i => i.sourceId === 'shugiin'), ...input.hidden.filter(h => h.sourceId === 'shugiin')];
  const doneBills = new Set<string>();
  for (const bill of bills) {
    if (doneBills.has(bill.id)) continue;
    doneBills.add(bill.id);
    const hands = handsByUrl.get(bill.links[0]?.url ?? '') ?? [];
    const m = billMatter(bill, billEventsOf(bill, input.gian), hands, prevAi(bill.id));
    if (m) out.push(m);
  }
  for (const def of input.defs) {
    const m = curatedMatter(def, input.items, prevAi(def.id));
    if (m) out.push(m);
  }
  out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));

  const fresh = new Map<string, MatterEvent[]>();
  for (const m of out) {
    const before = new Set((prevById.get(m.id)?.events ?? []).map(eventKey));
    const added = m.events.filter(e => !before.has(eventKey(e)));
    if (added.length) fresh.set(m.id, added);
  }
  return { matters: out, fresh };
}

/**
 * 保存した案件の一覧（matters.json）の説明を、いまの書き方にそろえる（reclassify コマンド。通信はしない）。
 * 国会の議案の案件は、議案の項目と同じ書き直し（billSummaryAgain）。人が定義した案件は、matters/curated.json の説明と
 * 「何が変わる／だれに関係／いつから」の文にする。段階・出来事・まだ決まっていないことなど、ほかの欄には触らない
 * （それは collect と matters コマンドが組み立てる）。changed は説明が変わった案件
 */
export function rewordMatters(items: Matter[], defs: CuratedMatterDef[]): { items: Matter[]; changed: Matter[] } {
  const byId = new Map(defs.map(d => [d.id, d] as const));
  const changed: Matter[] = [];
  const out = items.map(m => {
    const next: Matter = { ...m };
    const def = byId.get(m.id);
    if (m.origin === 'bill' && m.summary !== undefined) next.summary = billSummaryAgain(m.summary);
    else if (m.origin !== 'bill' && def) {
      if (def.summary) next.summary = def.summary;
      if (def.qa) next.qa = def.qa;
    }
    if (JSON.stringify(next) === JSON.stringify(m)) return m;
    changed.push(next);
    return next;
  });
  return { items: out, changed };
}

/** 人が書いた動きの陰に隠れた議案の項目を、議案の記録から取り出す */
export function hiddenBills(gian: Record<string, BillState>): UpdateItem[] {
  return Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i);
}
