import type { DietSession, Matter, MatterEvent, MatterNext, OpenPoint, SourceLink, ThemeId, UpdateItem, UpdateType } from '../../../shared/types.ts';
import { join } from 'node:path';
import { DATA_DIR } from '../config.ts';
import { billEventsFromSummary, billEventsOn, billStageAgain, billStepsAgain, billSummaryAgain, CABINET_BILL, CABINET_PROMULGATION, cabinetEvents, markPassed } from '../sources/shugiin.ts';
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
  /** 国会の会期（衆議院の「国会会期一覧」から写す）。新しいものから */
  sessions?: DietSession[];
  items: CuratedMatterDef[];
}

/** 暦にある日（年月日）か。Date.parse は、2月30日を3月2日と読むので、書きもどして比べる */
function onCalendar(v: string | undefined): boolean {
  if (!v || !ISO_DATE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v);
}

/** 国会の種類（衆議院の「国会会期一覧」の書き方） */
const SESSION_KINDS: readonly unknown[] = ['常会', '臨時会', '特別会'] satisfies DietSession['kind'][];

/** 国会の会期の書きまちがい。無ければ null */
function sessionProblem(s: Partial<DietSession>): string | null {
  if (!Number.isInteger(s.no) || (s.no as number) < 1) return '国会の会期の no（回次）が、番号ではありません';
  if (s.kind !== undefined && !SESSION_KINDS.includes(s.kind)) return `第${s.no}回国会の kind（種類）が、${SESSION_KINDS.join('・')} のどれでもありません`;
  for (const [k, v] of [['from', s.from], ['to', s.to]] as const) if (!onCalendar(v)) return `第${s.no}回国会の ${k} が、暦にある日付（YYYY-MM-DD）ではありません`;
  return s.from! > s.to! ? `第${s.no}回国会の会期の終わりが、召集の日より前です` : null;
}

/** 法案の案件のID（gian:kaku-222-1）が言う、国会の回次。法案でなければ null */
export const billSession = (id: string): number | null => Number(/^gian:[a-z]+-(\d+)-\d+$/.exec(id)?.[1]) || null;

/** 記録に法案があるのに、会期がまだ書かれていない、新しい国会の回次 */
export function sessionsMissing(items: readonly Pick<Matter, 'id'>[], sessions: readonly DietSession[]): number[] {
  const last = Math.max(0, ...sessions.map(s => s.no));
  return [...new Set(items.map(m => billSession(m.id) ?? 0))].filter(no => no > last).sort((a, b) => a - b);
}

/** 人が定義した案件と、国会の会期を読み、書きまちがい（正規表現、段階の番号、日付）があるものは外して知らせる */
export function loadCuratedMatters(file: string): { defs: CuratedMatterDef[]; sessions: DietSession[]; errors: string[] } {
  const raw = readJson<CuratedMattersFile>(file, { items: [] });
  const defs: CuratedMatterDef[] = [];
  const errors: string[] = [];
  const sessions: DietSession[] = [];
  for (const s of raw.sessions ?? []) {
    const problem = sessionProblem(s) ?? (sessions.some(x => x.no === s.no) ? `第${s.no}回国会の会期が、2つあります` : null);
    if (problem) errors.push(problem);
    else sessions.push({ no: s.no, ...(s.kind ? { kind: s.kind } : {}), from: s.from, to: s.to });
  }
  sessions.sort((a, b) => b.no - a.no);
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
  return { defs, sessions, errors };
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
/** 日付の分かる出来事（年月日まで書いた日付）か */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const byNewestItem = (a: UpdateItem, b: UpdateItem) => b.date.localeCompare(a.date) || Number(b.enriched === 'curated') - Number(a.enriched === 'curated') || b.importance - a.importance || a.id.localeCompare(b.id);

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

/** 閣議の出来事の文か（cabinetEvents が作るもの。組み立て直すときは、リンクから作り直す） */
const isCabinet = (e: Pick<MatterEvent, 'text'>): boolean => e.text === CABINET_BILL || e.text === CABINET_PROMULGATION;

/**
 * 議案の案件の出来事に、議案の閣議案件のリンクから読む閣議の出来事（cabinetEvents）を加える。前に加えた閣議の出来事は除いてから加える
 * （リンクが変われば、作り直す）。古い順（同じ日は段階の順。同じ日・同じ段階は、もとの並び）
 */
function withCabinet<T extends MatterEvent>(events: readonly T[], bill: Pick<UpdateItem, 'title' | 'originalTitle' | 'links'>, steps: readonly string[]): MatterEvent[] {
  return [...events.filter(e => !isCabinet(e)), ...cabinetEvents(bill, steps)].sort(byOldest);
}

/**
 * 予算の案件のいまの段階の決まり：成立を記録した予算は、成立した日から執行の段階にある（お金の流れの「予算のいま」と同じ決まり。
 * 予算は成立すると執行される）。段階の並びに「成立」と、すぐあとの「執行」があり、着いた段階が成立で、成立の段階に出来事（日付のある記録）が
 * あれば、着いた段階を執行にし、執行の段階に、成立した日の出来事（BUDGET_UNDERWAY）を置く。そのとき次の段階が「決算」なら、
 * 次の節目は決算（BUDGET_SETTLEMENT。日付は作らない）。人が書いた次の節目（手書きの案件の定義の next）がすでに先の段階を指しているときは、それ
 */
export const BUDGET_UNDERWAY = '成立し、執行の段階に入りました';

/**
 * 決算の時期の言い方。財政法は「内閣は、会計検査院の検査を経た歳入歳出決算を、翌年度開会の常会において国会に提出するのを常例とする。」と定める
 * （e-Gov 法令API の財政法の本文で確かめた）。年度が終わってからでなければ決算は出せないので、時期は「年度の終了後」とだけ言い、日付は作らない
 * （ウォッチの段階の線の、狭い画面の列にも、句の中で折れずに入る短さ：「年度の｜終了後」）
 */
export const BUDGET_SETTLEMENT: Omit<MatterNext, 'at'> = {
  when: '年度の終了後',
  what: '決算',
  note: '決算は、会計検査院の検査を経て、翌年度の常会（通常国会）に出すのが常例です（財政法）。'
};

/**
 * 成立を記録した予算の案件を、執行の段階にする（上の決まり）。hand は人が書いた次の節目（手書きの案件の定義の next。無ければ undefined）。
 * すでに執行の段階にある案件（前に、この決まりで執行にしたもの）にも、同じ決まりを当て直す（決算の言い方を直したときに、reclassify で、
 * 保存した案件の次の節目にも行き渡るように。執行に入った出来事は、2つにしない）
 */
export function budgetUnderway<T extends Pick<Matter, 'type' | 'steps' | 'cur' | 'events'> & { next?: MatterNext }>(m: T, enactedOn: string | undefined, hand?: MatterNext): T {
  const passed = m.steps.indexOf('成立');
  const run = m.steps.indexOf('執行');
  if (m.type !== 'budget' || passed < 0 || run !== passed + 1 || (m.cur !== passed && m.cur !== run) || !enactedOn) return m;
  // 成立した日（enactedOn：enactedOnOf か curatedMatter が決める）の、成立の段階の出来事。その出典を、執行に入った出来事にも付ける
  const enacted = m.events.filter(e => e.at === passed && e.date === enactedOn).sort(byOldest)[0];
  if (!enacted) return m;
  const underway: MatterEvent = { date: enacted.date, at: run, text: BUDGET_UNDERWAY, ...(enacted.links?.length ? { links: enacted.links } : {}) };
  const events = m.events.some(e => e.at === run && e.text === BUDGET_UNDERWAY) ? m.events : [...m.events, underway].sort(byOldest);
  const settle = m.steps[run + 1] === '決算' ? run + 1 : -1;
  // 次の節目：人が書いた、執行より先の節目があればそれ。無ければ決算（決算の段階が無い並びなら、いまの次の節目のまま）
  const next = hand && hand.at > run ? hand : settle >= 0 ? { at: settle, ...BUDGET_SETTLEMENT } : m.next;
  return { ...m, cur: run, events, ...(next ? { next } : {}) };
}

/**
 * 保存した予算の案件の、成立した日（reclassify が使う）。手書きの案件の定義があれば、定義に書いた成立の出来事か、成立の決まり（stageRules）に
 * 文が合った成立の段階の出来事の、いちばん古い日（決まりに合わず、そのときの段階として成立の段階に置いた動きの日は、成立した日ではない：curatedMatter と同じ）。
 * 定義が無ければ、成立の段階の、いちばん古い日付のある出来事。日付（年月日）が分からなければ undefined（執行に進めない）
 */
export function enactedOnOf(m: Pick<Matter, 'steps' | 'events'>, def: CuratedMatterDef | undefined): string | undefined {
  const passed = m.steps.indexOf('成立');
  if (passed < 0) return undefined;
  const rules = (def?.stageRules ?? []).filter(r => r.advance && r.at === passed).map(r => new RegExp(r.when));
  const hand = new Set((def?.events ?? []).filter(e => e.at === passed).map(e => `${e.date}|${e.text}`));
  const told = (e: MatterEvent) => !def || hand.has(`${e.date}|${e.text}`) || rules.some(re => re.test(e.text));
  return m.events.filter(e => e.at === passed && ISO_DATE.test(e.date) && told(e)).map(e => e.date).sort()[0];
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
  // 閣議で法律案を決めた日と、成立した法律の公布を決めた日も、出来事にする（議案の項目に付いた、首相官邸の閣議案件のリンクから：sources/shugiin.ts の cabinetEvents）
  const evs = withCabinet(billEventsOn(markPassed([...events].sort(byOldest).map(e => ({ date: e.date, at: e.at, text: e.text })), done), stage.steps), bill, stage.steps);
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
  const textOf = (u: UpdateItem) => (u.id.startsWith('curated:') ? u.title : `${u.title} ${u.originalTitle ?? ''} ${u.summary}`);
  const matched = items
    .filter(u => !u.noise && any.some(re => re.test(textOf(u))) && !not.some(re => re.test(textOf(u))))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const hand = (def.events ?? []).map(e => ({ ...e }));
  const handIds = new Set(hand.map(e => e.updateId).filter(Boolean));
  const seen = new Set(hand.map(e => `${e.date}|${e.text}`));
  let cur = def.cur;
  // 予算の成立と執行の段階（budgetUnderway と同じ並びのときだけ）。決まりに合わない動きは、そのときの段階に置く。
  // 成立した日より後の動きは、執行の段階に置く（成立した予算は、その日から執行の段階）
  const passed = def.type === 'budget' ? def.steps.indexOf('成立') : -1;
  const run = passed >= 0 && def.steps[passed + 1] === '執行' ? passed + 1 : -1;
  let enactedOn = run < 0 ? undefined : hand.filter(e => e.at === passed && ISO_DATE.test(e.date)).map(e => e.date).sort()[0];
  const auto: MatterEvent[] = [];
  for (const u of matched) {
    const rule = rules.find(r => r.re.test(textOf(u)));
    if (rule?.advance && rule.at > cur) cur = rule.at;
    if (run >= 0 && rule?.advance && rule.at === passed && !handIds.has(u.id) && ISO_DATE.test(u.date) && (!enactedOn || u.date < enactedOn)) enactedOn = u.date;
    if (handIds.has(u.id) || seen.has(`${u.date}|${u.title}`)) continue;
    seen.add(`${u.date}|${u.title}`);
    const at = rule ? rule.at : cur === passed && enactedOn && u.date >= enactedOn ? run : cur;
    auto.push({ date: u.date, at, text: u.title, updateId: u.id, ...(u.links[0] ? { links: [u.links[0]] } : {}) });
  }
  // 段階へ向けた出来事（段階を進めない決まりに合うもの：「予算編成の基本方針」「建議」）は、その段階に着いたら、1つ前の段階に置く。
  // 段階に着いた日は、その段階のいちばん古い出来事の日と読まれるので（画面の matterStage）
  const led = (e: MatterEvent, text: string): boolean => { const r = rules.find(x => x.re.test(text)); return !!r && !r.advance && r.at === e.at; };
  const textById = new Map(matched.map(u => [u.id, textOf(u)]));
  const all = [...hand, ...auto]
    .map(e => (e.at > 0 && e.at <= cur && led(e, (e.updateId && textById.get(e.updateId)) || e.text) ? { ...e, at: e.at - 1 } : e))
    .sort(byOldest);
  if (!all.length) return null;
  // 成立を記録した予算は、成立した日から執行の段階（budgetUnderway）
  // 成立した日は、人が書いた成立の出来事か、成立の決まりに合った動きの日（決まりに合わず、そのときの段階として成立に置いた動きの日ではない）。分からなければ、執行に進めない
  const now = budgetUnderway({ type: def.type, steps: def.steps, cur, events: all, ...(def.next ? { next: def.next } : {}) }, enactedOn, def.next);
  cur = now.cur;
  const events = now.events;
  // 人が書いた「まだ決まっていないこと」・次の節目・「規模は未公表」は、書いたときの段階（def.cur）でのこと。
  // 集めた動きで先の段階に進んだら、着いた段階までのものは、もう決まったか起きたことなので、出さない（書き直す合図は mattersAhead）
  const still = cur === def.cur;
  const next = now.next && (still || now.next.at > cur) ? now.next : undefined;
  const amount = def.amount && (still || !/未公表|未定/.test(def.amount)) ? def.amount : undefined;
  const curatedOpen: OpenPoint[] = (def.open ?? []).filter(o => still || o.at > cur).map(o => ({ ...o, by: 'curated' as const }));
  const open = [...curatedOpen, ...prevOpen.filter(o => o.by === 'ai')];
  const updateIds = [...new Set([...matched].sort(byNewestItem).map(u => u.id).concat(hand.map(e => e.updateId).filter((id): id is string => !!id)))];
  return {
    id: def.id,
    title: def.title,
    type: def.type,
    theme: def.theme,
    steps: def.steps,
    cur,
    ...(amount ? { amount } : {}),
    ...(def.summary ? { summary: def.summary } : {}),
    ...(def.qa ? { qa: def.qa } : {}),
    events,
    ...(open.length ? { open } : {}),
    ...(next ? { next } : {}),
    links: def.links,
    updateIds,
    origin: 'curated',
    ...(def.top ? { top: true } : {}),
    updatedAt: events.reduce((d, e) => (e.date > d ? e.date : d), '')
  };
}

/**
 * 人が定義した案件のうち、集めた動きで、定義に書いた段階（cur）より先に進んだもの。説明・まだ決まっていないこと・次の節目は、書いたときの段階でのことなので、
 * 人が matters/curated.json を書き直す合図にする。成立と書いた予算が、成立した日から執行の段階になるのは、決まりどおり（budgetUnderway）なので挙げない
 */
export function mattersAhead(defs: readonly CuratedMatterDef[], items: readonly Matter[]): { id: string; title: string; own: string; live: string }[] {
  const live = new Map(items.map(m => [m.id, m] as const));
  return defs.flatMap(def => {
    const cur = live.get(def.id)?.cur ?? def.cur;
    const [own, now] = [def.steps[def.cur]!, def.steps[cur] ?? ''];
    return cur <= def.cur || !now || (own === '成立' && now === '執行') ? [] : [{ id: def.id, title: def.title, own, live: now }];
  });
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
 * 審議状況から付け直し、閣議で法律案を決めた日と公布を決めた日の出来事を、案件の閣議案件のリンクから作り直す（withCabinet）。
 * 人が定義した案件は、matters/curated.json の説明と「何が変わる／だれに関係／いつから」の文にする。
 * 成立を記録した予算の案件は、成立した日から執行の段階にし、次の節目を決算にする（budgetUnderway）。まだ決まっていないことなど、ほかの欄には触らない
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
      // 閣議で法律案を決めた日と、公布を決めた日の出来事を、案件の閣議案件のリンクから作り直す（billMatter と同じ：withCabinet）
      const cabinet = withCabinet(next.events, { title: m.title, links: m.links }, next.steps);
      if (JSON.stringify(cabinet) !== JSON.stringify(next.events)) {
        next.events = cabinet;
        next.updatedAt = cabinet[cabinet.length - 1]?.date ?? m.updatedAt;
      }
      if (status !== undefined) {
        // 止まった法案は、大事な動き（top）にも入れない（billMatter と同じ）。動き出した法案の top は、重要度を知る collect と matters コマンドが付ける
        if (STOPPED.test(status)) {
          next.stop = status;
          delete next.top;
        } else delete next.stop;
      }
    } else {
      if (def?.summary) next.summary = def.summary;
      if (def?.qa) next.qa = def.qa;
      // 成立を記録した予算は、成立した日から執行の段階（curatedMatter と同じ：budgetUnderway）
      const run = budgetUnderway(next, enactedOnOf(next, def), def?.next);
      if (run !== next) Object.assign(next, run);
    }
    if (JSON.stringify(next) === JSON.stringify(m)) return m;
    changed.push(next);
    return next;
  });
  return { items: out, changed };
}

/**
 * reclassify で変わった案件の、変わった欄の名前（コマンドの出力で言う）：段階の並び（steps と cur）・出来事の文（成立の印。出来事の text）・出来事の段階（出来事の at）・
 * 止まった印（stop。付けたときも外したときも）・説明（summary と qa）・注目の印（top）・次の節目（next）。どれでもない欄だけなら「そのほかの欄」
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
  if (!same(before.next, after.next)) out.push('次の節目');
  return out.length || same(before, after) ? out : ['そのほかの欄'];
}

/** 人が書いた動きの陰に隠れた議案の項目を、議案の記録から取り出す */
export function hiddenBills(gian: Record<string, BillState>): UpdateItem[] {
  return Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i);
}
