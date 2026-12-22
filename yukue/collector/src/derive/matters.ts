import type { Matter, MatterEvent, MatterNext, OpenPoint, SourceLink, ThemeId, UpdateItem, UpdateType } from '../../../shared/types.ts';
import { join } from 'node:path';
import { DATA_DIR } from '../config.ts';
import { billEventsFromSummary, billEventsOn, billStageAgain, billStepsAgain, billSummaryAgain, markPassed } from '../sources/shugiin.ts';
import type { BillEvent, BillState } from '../sources/types.ts';
import { billPageOf, readJson } from '../store.ts';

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

/**
 * 審議が止まった（もう動かない）法案の審議状況（衆議院の議案の一覧のことば）。撤回・審議未了・否決・廃案と、院での審議を終えた
 * 「本院議了」（衆議院）・「参議院議了」（参議院）、「議決不要」。これに合う法案の案件には、審議状況のことばを止まった印（Matter.stop）として付ける。
 * 国会が閉じているあいだの「閉会中審査」は、審議が止まったことを表すことばではないので入れない。
 * 画面（web/src/lib/updates.ts の STOPPED）とAIのサーバー（server/src/tools.ts の STOPPED）も同じことばの並びを持ち（そろっていることは、
 * 画面とサーバーのテストで確かめる）、印の無い前の matters.json では、国会の議案の案件にかぎり、画面は、いちばん新しい出来事の文から、
 * サーバーは、まず案件と同じIDの動きの段階の呼び名（一覧の審議状況）から、無ければ、いちばん新しい出来事の文から読む
 * （人が定義した案件の出来事の文には、集めた発表の題も入るので読まない）
 */
export const STOPPED = /撤回|未了|否決|廃案|本院議了|参議院議了|議決不要/;

/** 議案の経過の出来事。記録があればそれを、なければ要約の文から読み戻したものを使う */
export function billEventsOf(bill: UpdateItem, gian: Record<string, BillState>): BillEvent[] {
  return gian[bill.id]?.events ?? billEventsFromSummary(bill);
}

function billMatter(bill: UpdateItem, events: BillEvent[], hands: UpdateItem[], prevOpen: OpenPoint[]): Matter | null {
  if (!bill.stage || (bill.type !== 'law' && bill.type !== 'tax') || !events.length) return null;
  const promulgated = events.some(e => /^公布/.test(e.text));
  const stopped = STOPPED.test(bill.stage.label);
  const moving = !promulgated && !stopped;
  const importance = Math.max(bill.importance, ...hands.map(h => h.importance));
  // 段階の並びは、提出した者の種類の並び（議員が提出した法案は、提出から：sources/shugiin.ts の billSteps）。
  // 前の並びのまま保存した項目と記録も、いまの並びに置き直す（出来事は、その文から置く段階を決める）
  const stage = billStageAgain(bill) ?? bill.stage;
  // 成立の印は、成立させた議決にだけ（前の決まりで記録した出来事も、いまの決まりで付け直す：sources/shugiin.ts の markPassed）
  const done = promulgated || bill.stage.label === '成立' || bill.stage.label === '公布';
  const evs = billEventsOn(markPassed([...events].sort(byOldest).map(e => ({ date: e.date, at: e.at, text: e.text })), done), stage.steps);
  const m: Matter = {
    id: bill.id,
    title: bill.title,
    type: bill.type,
    theme: bill.theme,
    steps: stage.steps,
    cur: stage.index,
    ...(bill.amount ? { amount: bill.amount } : {}),
    summary: bill.summary,
    ...(bill.qa ? { qa: bill.qa } : {}),
    events: evs,
    ...(prevOpen.length ? { open: prevOpen } : {}),
    links: bill.links,
    updateIds: [bill, ...hands].sort(byNewestItem).map(i => i.id),
    origin: 'bill',
    ...(moving && importance >= 70 ? { top: true } : {}),
    updatedAt: evs[evs.length - 1].date,
    // 止まった法案には、一覧の審議状況のことばを、そのまま（画面は、これを見て「次の段階」を言わない）
    ...(stopped ? { stop: bill.stage.label } : {})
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

  // 人が書いた動きのうち、最初のリンクが議案の経過のページを指しているもの（その法案の案件に加える）。2つ目以降のリンクで法案に触れているだけの
  // 動きは加えない（一覧の写しを法案に合わせる動きと同じ選び方：store.ts の billPageOf。触れているだけの動きを加えると、その動きが法案の案件の
  // 動きになり、画面で、その動きから法案の案件を開く・ウォッチすることになる）
  const handsByUrl = new Map<string, UpdateItem[]>();
  for (const it of input.items) {
    const url = it.sourceId === 'curated' ? billPageOf(it) : undefined;
    if (url) handsByUrl.set(url, [...(handsByUrl.get(url) ?? []), it]);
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

/** 収集システムが保存した議案の記録（state/gian.json）。reclassify コマンドが、案件の止まった印を記録の審議状況から付け直すのに読む */
const storedBills = (): Record<string, BillState> => readJson<Record<string, BillState>>(join(DATA_DIR, 'state/gian.json'), {});

/**
 * 保存した案件の一覧（matters.json）を、いまの書き方と決まりにそろえる（reclassify コマンド。通信はしない）。
 * 国会の議案の案件は、議案の項目と同じ書き直し（billSummaryAgain）にし、段階を提出した者の種類の並びに置き直し（billStepsAgain。
 * 出来事も、その文から置く段階を決める：billEventsOn）、出来事の成立の印を、成立させた議決にだけ付け直し（markPassed。成立した法案で、
 * 成立させた議決の日が記録した出来事に無ければ、どの出来事にも付けず、説明でそう言う）、止まった印（stop）を、議案の記録（gian。既定は state/gian.json）の
 * 審議状況から付け直す（記録の無い議案の印には触らない）。人が定義した案件は、matters/curated.json の説明と
 * 「何が変わる／だれに関係／いつから」の文にする。まだ決まっていないことなど、ほかの欄には触らない
 * （それは collect と matters コマンドが組み立てる）。changed は変わった案件
 */
export function rewordMatters(items: Matter[], defs: CuratedMatterDef[], gian: Record<string, BillState> = storedBills()): { items: Matter[]; changed: Matter[] } {
  const byId = new Map(defs.map(d => [d.id, d] as const));
  const changed: Matter[] = [];
  const out = items.map(m => {
    const next: Matter = { ...m };
    const def = byId.get(m.id);
    if (m.origin === 'bill') {
      const status = gian[m.id]?.status;
      // 成立・公布した法案か：議案の記録の審議状況が「成立」か、公布の出来事がある（記録の無い議案は、着いた段階が成立より先か）
      const promulgated = m.events.some(e => /^公布/.test(e.text));
      const done = status !== undefined ? status === '成立' || promulgated : promulgated || (m.steps.indexOf('成立') >= 0 && m.cur >= m.steps.indexOf('成立'));
      if (m.summary !== undefined) next.summary = billSummaryAgain(m.summary, done);
      const again = billStepsAgain(m.id, m.type, m.steps, m.cur);
      if (again) {
        next.steps = again.steps;
        next.cur = again.index;
      }
      // 成立の印を、成立させた議決にだけ付け直す（markPassed）。段階の並びか印が変わったら、出来事を文から置き直す（billEventsOn）
      const marked = markPassed(m.events, done);
      if (again || marked.some((e, i) => e !== m.events[i])) next.events = billEventsOn(marked, next.steps).map((e, i) => ({ ...marked[i]!, at: e.at }));
      if (status !== undefined) {
        // 止まった法案は、大事な動き（top）にも入れない（billMatter と同じ）。動き出した法案の top は、重要度を知る collect と matters コマンドが付ける
        if (STOPPED.test(status)) {
          next.stop = status;
          delete next.top;
        } else delete next.stop;
      }
    } else if (def) {
      if (def.summary) next.summary = def.summary;
      if (def.qa) next.qa = def.qa;
    }
    if (JSON.stringify(next) === JSON.stringify(m)) return m;
    changed.push(next);
    return next;
  });
  return { items: out, changed };
}

/**
 * reclassify で変わった案件の、変わった欄の名前（コマンドの出力で言う）：段階の並び（steps と cur）・出来事の文（成立の印。出来事の text）・出来事の段階（出来事の at）・
 * 止まった印（stop。付けたときも外したときも）・説明（summary と qa）・注目の印（top）。どれでもない欄だけなら「そのほかの欄」
 */
export function matterChanges(before: Matter, after: Matter): string[] {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const out: string[] = [];
  if (!same([before.steps, before.cur], [after.steps, after.cur])) out.push('段階の並び');
  if (!same(before.events.map(e => e.text), after.events.map(e => e.text))) out.push('出来事の文');
  if (!same(before.events.map(e => e.at), after.events.map(e => e.at))) out.push('出来事の段階');
  if (before.stop !== after.stop) out.push('止まった印');
  if (!same([before.summary, before.qa], [after.summary, after.qa])) out.push('説明');
  if (before.top !== after.top) out.push('注目の印');
  return out.length || same(before, after) ? out : ['そのほかの欄'];
}

/** 人が書いた動きの陰に隠れた議案の項目を、議案の記録から取り出す */
export function hiddenBills(gian: Record<string, BillState>): UpdateItem[] {
  return Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i);
}
