import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Briefing, RunReport, SourceStatus, Stage, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { KEEP_DAYS, KEEP_DAYS_LOW, KEEP_DAYS_MID, KEEP_DAYS_NOISE, LATEST_LIMIT } from './config.ts';
import { STOPPED } from './derive/matters.ts';
import { rederiveGrantItem } from './sources/jgrants.ts';
import { rederiveKakugiItem } from './sources/kakugi.ts';
import { rederiveCaseItem } from './sources/pubcomment.ts';
import { billEventsAgain, billStageAgain, billSummaryAgain } from './sources/shugiin.ts';
import { classifyFor, type ClassifyDef, type KnownFailure } from './sources/rss.ts';
import type { CollectorState } from './sources/types.ts';
import { addDays, jstDate, lawName, plainKanji, plainRadical, plainStrings, RADICALS } from './text.ts';

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** 途中で止まっても壊れたファイルを残さないよう、別名で書いてから置き換える。 */
export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, file);
}

export function loadState(dataDir: string): CollectorState {
  return {
    http: readJson(join(dataDir, 'state/http.json'), {}),
    seen: readJson(join(dataDir, 'state/seen.json'), {}),
    gian: readJson(join(dataDir, 'state/gian.json'), {})
  };
}

export function saveState(dataDir: string, state: CollectorState, now: Date): void {
  // 目印は400日で忘れる（ファイルが増え続けないように）
  const limit = new Date(now.getTime() - 400 * 86_400_000).toISOString();
  const seen = Object.fromEntries(Object.entries(state.seen).filter(([, at]) => at >= limit).sort(([a], [b]) => a.localeCompare(b)));
  const sortKeys = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  writeJson(join(dataDir, 'state/http.json'), sortKeys(state.http));
  writeJson(join(dataDir, 'state/seen.json'), seen);
  writeJson(join(dataDir, 'state/gian.json'), sortKeys(state.gian));
}

const byNewest = (a: UpdateItem, b: UpdateItem) => b.date.localeCompare(a.date) || b.importance - a.importance || a.id.localeCompare(b.id);

/**
 * 段階や題が変わったか。変わっていれば、AIが整えた文も作り直しの対象にし、AIによる整形を試した印（enrichChecked）も外す。
 * 段階は名前で比べ、位置（index）は段階の並びが同じときだけ比べる。議員の法案を前の並び（閣議決定のある並び）から
 * いまの並びへ置き直しただけ（「公布」が5番めから3番めへ）では、法案の状態は変わっていないので、変わったことにしない
 */
function titleOrStageChanged(a: UpdateItem, b: UpdateItem): boolean {
  if ((a.originalTitle ?? a.title) !== (b.originalTitle ?? b.title) || a.stage?.label !== b.stage?.label) return true;
  return !!a.stage && !!b.stage && isDeepStrictEqual(a.stage.steps, b.stage.steps) && a.stage.index !== b.stage.index;
}

/**
 * 国会の議案の項目の、日付が変わったか。議案の日付は、経過のページから読んだ、いまの段階の出来事の日（成立なら、成立させた議決の日）。
 * 経過のページは、あとから書き足されるので、題も段階も同じまま、日付だけが変わることがある（一覧が「成立」になった日には衆議院の議決までしか
 * 載っておらず、あとから参議院の議決の日が載る）。そのときも、題や段階が変わったときと同じに、集め直した項目に入れかえる。
 * ほかの情報源の項目は、日付のちがいを変わったことにしない（日付のないフィードの項目が、取りに行くたびに「きょう」へ動かないように）
 */
function billDateChanged(old: UpdateItem, next: UpdateItem): boolean {
  return next.sourceId === 'shugiin' && next.date !== old.date;
}

function withoutEnrichChecked(item: UpdateItem): UpdateItem {
  const out = { ...item };
  delete out.enrichChecked;
  return out;
}

export interface MergeResult {
  items: UpdateItem[];
  /** 今回はじめて加わったもの、または段階が進んで出し直したもの（題が変わったもの、国会の議案で日付が変わったものも） */
  touched: UpdateItem[];
  addedIds: string[];
  /**
   * 人が書いた動きと同じ一次情報を指すため一覧には出さない、国会の議案の項目と、その人が書いた動きのID
   * （その経過のページを、どこかのリンクに持つ動きのうち、最初のもの。段階を合わせる相手は、これでは決めない：billOfHand）。
   * 案件（matters.json）は、こちらの実際の経過から組み立てる
   */
  shadowed: { bill: UpdateItem; curatedId: string }[];
}

/**
 * 前回の項目に付けた資料とポイントを、新しく集めた項目に引き継ぐ。
 * 集め直した項目にはこれらが入っていないので、引き継がないと毎回取り直しになる（段階や題が変わっても引き継ぐ）。
 */
export function carryDerived(old: UpdateItem, next: UpdateItem): UpdateItem {
  const out = { ...next };
  if (out.docs === undefined && old.docs !== undefined) out.docs = old.docs;
  if (out.docsChecked === undefined && old.docsChecked !== undefined) out.docsChecked = old.docsChecked;
  if (out.points === undefined && old.points !== undefined) out.points = old.points;
  if (out.pointsChecked === undefined && old.pointsChecked !== undefined) out.pointsChecked = old.pointsChecked;
  return out;
}

/**
 * 国会の議案の項目にまとめた、閣議の案件のリンク（mergeUpdates が足す「首相官邸 閣議案件」）を、集め直した項目に引き継ぐ。
 * まとめた閣議の案件そのものは一覧から外しているので、引き継がないと、議案の経過を読み直したときにリンクが消える
 * （成立した法案は、公布を記録するまで、実行のたびに経過を読み直す：sources/shugiin.ts の followUpBills）。
 * 議案が自分で持つリンク（経過と本文）は、どれも最初のリンクと同じサイト（衆議院）にあるので、ほかのサイトを指すリンクだけを引き継ぐ
 */
function carryMergedLinks(old: UpdateItem, next: UpdateItem): UpdateItem {
  if (next.sourceId !== 'shugiin') return next;
  const host = (url: string | undefined): string => (url && URL.canParse(url) ? new URL(url).hostname : '');
  const own = host(next.links[0]?.url);
  const merged = old.links.filter(l => host(l.url) !== own && !next.links.some(n => n.url === l.url));
  return merged.length ? { ...next, links: [...next.links, ...merged] } : next;
}

/**
 * 前回までの一覧に、今回集めたものを重ねる。
 * - 人が整えた項目（curated）は常に残し、同じ一次情報を指す収集分は一覧に出さない（どのリンクで指していても。国会の議案は shadowed として返す）
 *   人が書いた動きの最初のリンクが議案の経過のページなら、人が書いた文はそのままに、段階だけをその議案の実際の経過に合わせる。
 *   人が書いた段階が実際の経過より前のままなら、文も法案の集めたものにし、先に進んでいれば、段階も人が書いたままにする（liveHand）
 * - 同じIDは上書きするが、最初に見つけた日時と、付けた資料・ポイントは保つ。題と段階が変わらなければ、日付は前のものを保ち、AIが整えた項目は
 *   書き戻さない。国会の議案は、日付が変わったときも、題や段階が変わったときと同じに扱う（billDateChanged。AIが整えた項目も、集め直した項目に入れかえる）
 * - AIによる整形を試した印（enrichChecked）は、題と段階（議案は日付も）が変わらないあいだだけ保つ（変わったら、待たずにもう一度試す。変わらなくても、印は日数で切れる：enrich.ts の ENRICH_RETRY_DAYS）
 * - 同じリンクを指す項目は、重要度の高いほうだけ残す
 * - 閣議で公布などを決めた法律は、国会の議案の項目にまとめる（閣議の案件のリンクを議案に足し、閣議の案件は外す）。足したリンクは、
 *   議案を集め直しても残す（carryMergedLinks）
 */
export function mergeUpdates(prev: UpdateItem[], curated: UpdateItem[], incoming: UpdateItem[], now: Date): MergeResult {
  const byId = new Map<string, UpdateItem>();
  for (const it of prev) if (it.sourceId !== 'curated') byId.set(it.id, it);
  const addedIds: string[] = [];
  const touched: UpdateItem[] = [];
  for (const it of incoming) {
    const old = byId.get(it.id);
    if (!old) {
      byId.set(it.id, it);
      addedIds.push(it.id);
      touched.push(it);
    } else if (titleOrStageChanged(old, it) || billDateChanged(old, it)) {
      const next = carryDerived(old, carryMergedLinks(old, { ...it, firstSeen: old.firstSeen }));
      byId.set(it.id, next);
      touched.push(next);
    } else if (old.enriched !== 'ai') {
      // 日付のないフィードの項目が、取りに行くたびに「きょう」へ動かないよう、日付は前のものを保つ
      const kept = carryDerived(old, carryMergedLinks(old, { ...it, firstSeen: old.firstSeen, date: old.date }));
      byId.set(it.id, old.enrichChecked ? { ...kept, enrichChecked: old.enrichChecked } : kept);
    }
  }
  // 同じ法律が「閣議での公布決定」と「国会の議案」の両方から来るので、経過の詳しい議案のほうにまとめる
  const lawKey = (i: UpdateItem) => (i.type === 'law' || i.type === 'tax' ? lawName(i.originalTitle ?? i.title).replace(/\s/g, '') : '');
  const bills = new Map<string, UpdateItem>();
  for (const it of byId.values()) if (it.sourceId === 'shugiin') bills.set(lawKey(it), it);
  for (const it of [...byId.values()]) {
    if (it.sourceId !== 'kakugi') continue;
    const bill = bills.get(lawKey(it));
    if (!bill) continue;
    if (!bill.links.some(l => l.url === it.links[0]?.url) && it.links[0]) {
      byId.set(bill.id, { ...bill, links: [...bill.links, it.links[0]] });
      bills.set(lawKey(it), byId.get(bill.id)!);
    }
    byId.delete(it.id);
  }
  // 人が整えた項目が指しているリンク → その項目（同じリンクを指す収集分は、一覧に出さない）
  const curatedByUrl = new Map<string, UpdateItem>();
  for (const c of curated) for (const l of c.links) if (!curatedByUrl.has(l.url)) curatedByUrl.set(l.url, c);
  const shadowed: MergeResult['shadowed'] = [];
  const today = jstDate(now);
  // 重要なものほど長く残す（月ごとの保管用ファイルには、どれも残る）
  const keepFrom = (it: UpdateItem) => addDays(today, -(it.noise ? KEEP_DAYS_NOISE : it.importance >= 50 ? KEEP_DAYS : it.importance >= 40 ? KEEP_DAYS_MID : KEEP_DAYS_LOW));
  // 別々の情報源が同じページを指しているときは、重要度の高いほうだけ残す
  const seenUrl = new Map<string, string>();
  const rest: UpdateItem[] = [];
  for (const it of [...byId.values()].sort((a, b) => b.importance - a.importance || byNewest(a, b))) {
    const url = it.links[0]?.url ?? it.id;
    const hand = curatedByUrl.get(url);
    if (hand) {
      if (it.sourceId === 'shugiin') shadowed.push({ bill: it, curatedId: hand.id });
      continue;
    }
    const owner = seenUrl.get(url);
    if (it.date < keepFrom(it) || (owner !== undefined && owner !== it.sourceId)) continue;
    seenUrl.set(url, it.sourceId);
    rest.push(it);
  }
  // 件数の上限を超えるときは、定型の発表の古いものから先に外す
  rest.sort((a, b) => Number(!!a.noise) - Number(!!b.noise) || byNewest(a, b));
  // 人が書いた動きが法案そのもの（最初のリンクが、その法案の経過のページ）なら、段階は実際の経過に合わせる。法案は、人が書いた動きごとに、
  // 最初のリンクで選ぶ（billOfHand。syncCurated・handsBehind と同じ選び方なので、reclassify で当て直しても同じ写しになる）。
  // 同じページを最初のリンクにした動きが2つあれば、どちらも合わせる。2つ目以降のリンクで触れているだけの動きは、合わせない
  // （陰にした法案を、そのページをどこかのリンクに持つ最初の動きのものと決めると、その動きが2つ目以降のリンクで触れているだけのとき、
  // 法案そのものを書いた動きが合わせられないまま残る）
  const hiddenByUrl = billsByUrl(shadowed.map(s => s.bill));
  const hands = curated.map(c => liveHand(c, billOfHand(c, hiddenByUrl)));
  const items = [...hands, ...rest.slice(0, LATEST_LIMIT)].sort(byNewest);
  const kept = new Set(items.map(i => i.id));
  return { items, touched: touched.filter(t => kept.has(t.id)), addedIds: addedIds.filter(id => kept.has(id)), shadowed };
}

/**
 * 保管用ファイルに書く項目。今回触った項目（touched：新しく加わった・題か段階が変わった・国会の議案の日付が変わった）と、そのあとの段で変えた項目（ids：
 * 資料やポイントを付けた・開催の知らせを直した・AIの文にした・AIによる整形を試した印を付けた）を、最後の姿（items）で。
 * 一覧から外れた項目は、触ったときの姿で。あとの段で変えた項目を入れておかないと、保管用ファイルから項目を戻したときに、
 * AIの文や試した印が無い姿で戻り、同じ項目をもう一度AIへ送ることになる
 */
export function archiveItems(touched: readonly UpdateItem[], ids: Iterable<string>, items: readonly UpdateItem[]): UpdateItem[] {
  const final = new Map(items.map(i => [i.id, i] as const));
  const out = new Map(touched.map(t => [t.id, final.get(t.id) ?? t] as const));
  for (const id of ids) {
    const item = final.get(id);
    if (item) out.set(id, item);
  }
  return [...out.values()];
}

/** 月ごとの保管用ファイルに、今回触った項目を重ねる。latest.json から落ちた古い項目も、ここには残る。 */
export function writeArchive(dataDir: string, touched: UpdateItem[], now: Date): void {
  const months = new Map<string, UpdateItem[]>();
  for (const it of touched) {
    const m = it.date.slice(0, 7);
    months.set(m, [...(months.get(m) ?? []), it]);
  }
  for (const [month, list] of months) {
    const file = join(dataDir, `updates/archive/${month}.json`);
    const old = readJson<UpdatesFile>(file, { generatedAt: '', items: [] });
    const byId = new Map(old.items.map(i => [i.id, i] as const));
    for (const it of list) byId.set(it.id, it);
    writeJson(file, { generatedAt: now.toISOString(), items: [...byId.values()].sort(byNewest) } satisfies UpdatesFile);
  }
}

/** 題を、2文字ずつの組にする（空白と記号のちがいは見ない） */
function pairs(title: string): Map<string, number> {
  const t = title.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '');
  const out = new Map<string, number>();
  for (let i = 0; i < t.length - 1; i++) out.set(t.slice(i, i + 2), (out.get(t.slice(i, i + 2)) ?? 0) + 1);
  return out;
}

/**
 * 同じ知らせを、相手や様式を変えて出したものか：同じ発表元が同じ日に出した、題がほとんど同じ発表
 * （種類は見ない。題の1語のちがいで種類が分かれることがある：「…予算使用の状況を…報告」と「…国庫の状況を…報告」）。
 * 法律と税は見ない（「…法の一部を改正する法律」のように、別々の法律でも題がよく似る）
 */
export function sameNotice(a: UpdateItem, b: UpdateItem): boolean {
  if (a.sourceId !== b.sourceId || a.date !== b.date) return false;
  if ([a, b].some(i => i.type === 'law' || i.type === 'tax')) return false;
  return alike(official(a), official(b));
}

/** 発表元が付けた題（AIが題を整えた項目は、もとの題） */
const official = (i: UpdateItem) => i.originalTitle ?? i.title;

/**
 * 閣議の案件と、同じ日に府省が出した同じ件の発表か（閣議で決めたことは、たいてい府省も自分のページで発表する）：
 * 府省の題（かっこの中は外す）の2文字の組の4分の3より多くが、閣議の案件の題に入っている。法律と税は見ない
 */
export function sameDecision(a: UpdateItem, b: UpdateItem): boolean {
  if (a.date !== b.date || (a.sourceId === 'kakugi') === (b.sourceId === 'kakugi')) return false;
  if ([a, b].some(i => i.type === 'law' || i.type === 'tax')) return false;
  const [cabinet, other] = a.sourceId === 'kakugi' ? [a, b] : [b, a];
  return within(official(other).normalize('NFKC').replace(/\([^()]*\)/g, ''), official(cabinet));
}

/** small の2文字の組の4分の3より多くが big に入っているか。small が短すぎる（組が6つに満たない）ときは、入っているとは見ない */
export function within(small: string, big: string): boolean {
  const x = pairs(small);
  const y = pairs(big);
  let n = 0;
  let both = 0;
  for (const [k, c] of x) { n += c; both += Math.min(c, y.get(k) ?? 0); }
  return n >= 6 && both / n > 0.75;
}

/** 2つの題が、ほとんど同じか（2文字の組の4分の3より多くが重なる）。短すぎる題は、同じ文字の並びのときだけ */
export function alike(a: string, b: string): boolean {
  const x = pairs(a);
  const y = pairs(b);
  let nx = 0;
  let ny = 0;
  let both = 0;
  for (const n of x.values()) nx += n;
  for (const [k, n] of y) { ny += n; both += Math.min(n, x.get(k) ?? 0); }
  if (nx < 4 || ny < 4) return a.normalize('NFKC').trim() === b.normalize('NFKC').trim();
  return (2 * both) / (nx + ny) > 0.75;
}

/**
 * 「きょうの国の動き」の3件。直近3日のうち、重要度の高いものから選ぶ。3件は別々のことにする（sameNotice・sameDecision）。
 * 人が書いた当日分のまとめがあるときは、上書きしない。
 */
export function buildBriefing(items: UpdateItem[], prev: Briefing | null, now: Date): Briefing {
  const today = jstDate(now);
  if (prev && prev.method === 'curated' && prev.date >= today) return prev;
  const from = addDays(today, -2);
  const top: UpdateItem[] = [];
  const ranked = items
    .filter(i => !i.noise && i.importance >= 45 && i.date <= today && i.date >= from)
    .sort((a, b) => b.importance - a.importance || b.date.localeCompare(a.date));
  // 同じ知らせの、相手や様式だけがちがうもの（題がほとんど同じ）と、閣議の案件と同じ件の府省の発表は、1つだけにする。
  // 3件は、別々のことにする。外したものと同じ件のものも外す（閣議の2つの報告のうち外したほうの、府省の発表など）
  const covered: UpdateItem[] = [];
  for (const i of ranked) {
    if (top.length === 3) break;
    if (!covered.some(t => sameNotice(t, i) || sameDecision(t, i))) top.push(i);
    covered.push(i);
  }
  return {
    date: today,
    generatedAt: now.toISOString(),
    method: top.some(t => t.enriched === 'ai') ? 'ai' : 'rules',
    items: top.map(i => ({ id: i.id, text: i.enriched === 'rules' || !i.summary ? i.title : i.summary }))
  };
}

/** 情報源ごとの調子（yukue/data/state/health.json）。フィードの引っ越しなど、続く失敗に気づくために持つ。 */
export type HealthState = Record<string, { failures: number; lastOk?: string }>;

/** 今回の結果を重ねて、その情報源の「続けて失敗した回数」と「最後に成功した日時」を返す。 */
export function trackHealth(health: HealthState, id: string, ok: boolean, now: Date): { failures: number; lastOk?: string } {
  const prev = health[id];
  const next = ok ? { failures: 0, lastOk: now.toISOString() } : { failures: (prev?.failures ?? 0) + 1, ...(prev?.lastOk ? { lastOk: prev.lastOk } : {}) };
  health[id] = next;
  return next;
}

/** 情報源の調子の見立て（cli.ts の health が、これを出して、終了コードを決める） */
export interface HealthVerdict {
  /**
   * 前回の実行で取れなかった情報源。known は、理由の分かっている失敗の印（KnownFailure）に、失敗の理由が合っているもの。
   * expired は、その印の期限（until）を過ぎたもの
   */
  failing: { status: SourceStatus; known?: KnownFailure; expired?: true }[];
  /** 知らせる（実行を失敗にする）情報源：maxFailures 回以上続けて失敗していて、印に合わないか、印の期限を過ぎたもの */
  bad: SourceStatus[];
  /** maxFailures 回以上続けて失敗しているが、印に合うので、知らせから外した情報源 */
  excused: SourceStatus[];
  /** 印が付いているのに、取れた情報源（印を外す） */
  recovered: SourceStatus[];
}

/**
 * 続けて失敗している情報源のうち、知らせるものと、理由が分かっているので知らせから外すものを分ける。
 * 外すのは、登録に印（known）があり、失敗の理由がその印の書き出し（error）で始まり、today（YYYY-MM-DD、日本時間）が印の期限（until）まで
 * のものだけ。同じ情報源でも、ほかの理由の失敗（ページの作りが変わった、など）は知らせる。期限を過ぎた印は、効かない（確かめ直すために、また知らせる）
 */
export function healthVerdict(sources: SourceStatus[], maxFailures: number, known: ReadonlyMap<string, KnownFailure>, today: string): HealthVerdict {
  const failing = sources.filter(s => !s.ok).map((status): HealthVerdict['failing'][number] => {
    const k = known.get(status.id);
    if (!k || !(status.error ?? '').startsWith(k.error)) return { status };
    return today > k.until ? { status, known: k, expired: true } : { status, known: k };
  });
  const over = failing.filter(f => (f.status.failures ?? 1) >= maxFailures);
  return {
    failing,
    bad: over.filter(f => !f.known || f.expired).map(f => f.status),
    excused: over.filter(f => f.known && !f.expired).map(f => f.status),
    recovered: sources.filter(s => s.ok && known.has(s.id))
  };
}

/** 定例の発表しか届いていないかを見る日数（日本時間で、その日を含む） */
export const ROUTINE_ONLY_DAYS = 14;

/**
 * 定例の発表しか届いていない情報源の id（収集のまとめで知らせる）。一覧の項目のうち、日付が直近 ROUTINE_ONLY_DAYS 日の
 * ものが1件以上あり、そのどれもが定例の発表（noise）である情報源。人が書いた動きは数えない。
 * 一覧は定例の発表を7日しか残さない（KEEP_DAYS_NOISE）ので、定例の発表は直近7日の分を見ることになる。
 * 画面の「このサイトについて」も、同じ一覧（updates/latest.json）から、収集の記録の開始の日時を now にして、
 * 同じ決まりで決める（web/src/lib/about.ts の routineOnlyIds。定例の発表だけを届けると登録した情報源は、
 * 収集の記録の routine の印で除く。収集のまとめは routineOnlyStatuses で除く）
 */
export function routineOnlySources(items: readonly UpdateItem[], now: Date, days = ROUTINE_ONLY_DAYS): string[] {
  const from = addDays(jstDate(now), -(days - 1));
  const allRoutine = new Map<string, boolean>();
  for (const i of items) {
    if (i.date < from || i.sourceId === 'curated') continue;
    allRoutine.set(i.sourceId, (allRoutine.get(i.sourceId) ?? true) && !!i.noise);
  }
  return [...allRoutine].filter(([, all]) => all).map(([id]) => id).sort();
}

/**
 * 収集のまとめで注意にする情報源：今回取れたのに、直近 ROUTINE_ONLY_DAYS 日に届いたのが定例の発表だけのもの（routineOnlySources）。
 * 発表の場所が変わったのに気づくため。定例の発表だけを届けると登録した情報源（routine）は、そのとおりなので除く
 * （収集の記録にも routine の印を書くので、画面も同じ情報源を除く）
 */
export function routineOnlyStatuses(statuses: readonly SourceStatus[], items: readonly UpdateItem[], now: Date, defs: Map<string, ClassifyDef>): SourceStatus[] {
  const ids = new Set(routineOnlySources(items, now));
  return statuses.filter(s => s.ok && ids.has(s.id) && !defs.get(s.id)?.routine);
}

/**
 * 実行の記録をまとめる。一部の情報源だけを実行した回でも、ほかの情報源の前回の記録が消えないようにする。
 * order は登録順のID。登録から外した情報源の記録は捨てる。
 */
export function mergeReportSources(prev: RunReport | null, order: string[], current: SourceStatus[]): SourceStatus[] {
  const now = new Map(current.map(s => [s.id, s] as const));
  const before = new Map((prev?.sources ?? []).map(s => [s.id, s] as const));
  return order.map(id => now.get(id) ?? before.get(id)).filter((s): s is SourceStatus => !!s);
}

/**
 * 専用の読み方で作る項目のうち、項目に残っている値だけから、いまの決まりで作り直せるもの。
 * null を返したものは、いまの決まりでは一覧に載せない（Jグランツの採択のあとの手続きなど）。
 */
const REDERIVE: Record<string, (item: UpdateItem) => UpdateItem | null> = {
  jgrants: rederiveGrantItem,
  kakugi: rederiveKakugiItem,
  pubcomment: rederiveCaseItem,
  shugiin: rederiveBillItem
};

/**
 * 国会の議案の項目。段階は、提出した者の種類の並びに置き直す（議員が提出した法案は、閣議決定のない、提出から始まる並び：billStageAgain。
 * 段階の名前と呼び名はそのまま。集めたときと同じ並び。前の並びのまま保存した項目も、これでそろう）。
 * 説明は、いまの書き方（です・ます）にする（billSummaryAgain。出来事といまの状態は、説明の文のまま。成立した法案で、成立させた議決の日が
 * 出来事に無いものには、そのことを言う1文を付ける）。
 * 成立・公布したものは、題を法律の名前にする（集めたときと同じ決まり。
 * 経過を読み直すのは、成立したあと公布を記録するまで（sources/shugiin.ts の followUpBills）なので、そのあとは、前の決まりで付けた題を
 * ここで直す）。AIや人が整えた題と説明には触らない
 * （段階の並びは、AIが整えた項目も同じ決まり）
 */
function rederiveBillItem(given: UpdateItem): UpdateItem {
  const stage = billStageAgain(given);
  const item = stage === given.stage ? given : { ...given, stage };
  if (item.enriched !== 'rules') return item;
  const done = item.stage?.label === '成立' || item.stage?.label === '公布';
  // 成立した法案で、成立させた議決の日が説明の出来事に無いものには、そのことを言う1文を付ける（sources/shugiin.ts の UNDATED）
  const summary = billSummaryAgain(item.summary, done);
  const said = summary === item.summary ? item : { ...item, summary };
  if (!done) return said;
  const original = item.originalTitle ?? item.title;
  const title = lawName(original);
  if (title === item.title) return said;
  return { ...said, title, ...(title !== original ? { originalTitle: original } : {}) };
}

/**
 * 手元の項目に、いまの分類の規則を当て直す。通信はしない。収集のたびに前回までの一覧へ当てるほか、
 * 規則を直したあとに reclassify コマンドで当てる。
 * 対象は、規則で分類した項目（フィードや新着ページから集めたもの）と、Jグランツ・パブリック・コメントの項目。
 * 閣議案件は、一般案件などの種類と段階を（公布・法律案・政令の欄は、欄で段階が決まるので触らない）。
 * 国会の議案は、説明をいまの書き方にし、成立・公布したものの題を直す。人やAIが整えたものは触らない。
 * changed は作り直して中身が変わったもの、removed は一覧から外したもの。
 */
export function reclassify(items: UpdateItem[], defs: Map<string, ClassifyDef>): { items: UpdateItem[]; changed: UpdateItem[]; removed: UpdateItem[] } {
  const changed: UpdateItem[] = [];
  const removed: UpdateItem[] = [];
  const out: UpdateItem[] = [];
  for (const item of items) {
    const made = again(item, defs);
    if (!made) { removed.push(item); continue; }
    if (made === item || JSON.stringify(made) === JSON.stringify(item)) { out.push(item); continue; }
    // 題か段階が変わったら、AIによる整形を試した印は外す（集め直したときと同じ。mergeUpdates）
    const next = made.enrichChecked && titleOrStageChanged(item, made) ? withoutEnrichChecked(made) : made;
    changed.push(next);
    out.push(next);
  }
  return { items: out, changed, removed };
}

function again(item: UpdateItem, defs: Map<string, ClassifyDef>): UpdateItem | null {
  const rederive = REDERIVE[item.sourceId];
  if (rederive) return rederive(item);
  const def = defs.get(item.sourceId);
  if (!def || item.enriched !== 'rules') return item;
  const c = classifyFor(def, item.title, item.summary);
  const next: UpdateItem = { ...item, type: c.type, theme: c.theme, importance: c.importance };
  if (c.stage) next.stage = c.stage; else delete next.stage;
  if (c.amount) next.amount = c.amount; else delete next.amount;
  if (c.noise) next.noise = true; else delete next.noise;
  return next;
}

/** 国会の議案の経過のページ。人が書いた動きの最初のリンクがこれなら、その動きは法案そのものを書いたものとして、法案の実際の経過と比べる（billOfHand・liveHand） */
const BILL_PAGE_RE = /shugiin\.go\.jp\/.*\/keika\//;

/**
 * 段階の位置を、どの並びでも同じ番号で言うための、段階の名前の位置：国会に出る前 0・国会審議 1・成立 2・公布 3・施行 4（stagePosition）
 */
const STEP_AT: ReadonlyMap<string, number> = new Map([['国会審議', 1], ['成立', 2], ['公布', 3], ['施行', 4]]);

/**
 * 段階の、並びによらない位置：国会に出る前 0・国会審議 1・成立 2・公布 3・施行 4。
 * 人が書いた動きの段階と、法案の実際の経過は、別々の並びの上にあることがあるので（人が法律の並びで書いた動きが、税の並びの法案を指す。
 * 議員の法案の並びは、国会審議から始まる）、並びの中の番号（index）では比べられない。
 * - いまの段階の名前（steps[index]）の位置と、呼び名（label）がこの名前そのもののときの呼び名の位置の、後ろのほう。
 *   税の並びには「公布」が無く、収集システムは公布を「成立」の位置に、呼び名「公布」で置く（sources/shugiin.ts の billAt）ので、呼び名も見る
 * - 表に無い名前は、自分の並びで「成立」より後ろにあれば 4（予算の並びの「執行」「決算」）。ほかの名前（「検討」「閣議決定」「要望」など）と、
 *   段階が無いときは 0
 */
export function stagePosition(stage: Stage | undefined): number {
  if (!stage) return 0;
  const name = stage.steps[stage.index];
  const passed = stage.steps.indexOf('成立');
  const byName = name === undefined ? 0 : STEP_AT.get(name) ?? (passed >= 0 && stage.index > passed ? 4 : 0);
  return Math.max(byName, STEP_AT.get(stage.label) ?? 0);
}

/**
 * 法案がいまどちらの院にあるかを言うことば：議案の一覧の審議状況「衆議院で審議中」「参議院で審議中」「衆議院で閉会中審査」と、
 * 人が題に書く「参議院で審議入り」など。院の名前が出てくるだけのことば（「衆議院を通過」「衆議院で可決」）は、いまある院を言っていないので、合わない
 */
const IN_HOUSE = /(衆議院|参議院)で(?:審議|閉会中審査)/g;

/** 文が、法案がいまあると言っている院（IN_HOUSE。言っていなければ空） */
function housesIn(text: string): string[] {
  return [...new Set([...text.matchAll(IN_HOUSE)].map(m => m[1]!))];
}

/** 人が書いた動きの段階と、指している法案の実際の経過との関係（handGap）：前のまま（behind）・並んでいる（level）・先に進んでいる（ahead） */
export type HandGap = 'behind' | 'level' | 'ahead';

/**
 * 人が書いた動き（updates/curated.json）に書いた段階と、指している法案の実際の経過（live）との関係。段階は、並びによらない位置で比べる（stagePosition）。
 * - 前のまま（behind）：
 *   法案の審議が止まった（撤回・否決など：derive/matters.ts の STOPPED）のに、人が書いた段階はそう言っていない（これを最初に見る）。
 *   人が書いた段階の位置が、法案の段階より手前。ただし、人が「成立」と書いた法案が公布されただけなら、並んでいるとする
 *   （成立したと言う題は、公布されても、まちがいにならない。人が書いた文と「何が変わる／だれに／いつから」を残す）。
 *   どちらも国会審議で、法案の段階の呼び名がいまある院を言い（「参議院で審議中」「衆議院で閉会中審査」）、人が書いた動きは、もう一方の院にあると言っている。
 *   人が書いた動きの言う院は、段階の呼び名から読み、呼び名が院を言っていなければ、題から読む（「衆議院で審議」「参議院で審議」「…で閉会中審査」の形だけ：IN_HOUSE。
 *   「衆議院を通過」のように院の名前が出てくるだけの題は、数えない。両方の院を言う題も、法案のいまある院を言っているので、前のままとしない）
 * - 先に進んでいる（ahead）：人が書いた段階の位置が、法案の段階より後ろ（収集が遅れている。人が「施行」と書いた：収集システムは、施行を記録しない）
 * - 並んでいる（level）：ほか。同じ段階の中でことばだけがちがう（「国会審議」と「参議院で審議中」）のも、ここ
 */
export function handGap(hand: UpdateItem, live: Stage): HandGap {
  const label = hand.stage?.label ?? '';
  if (STOPPED.test(live.label) && !STOPPED.test(label)) return 'behind';
  const handAt = stagePosition(hand.stage);
  const liveAt = stagePosition(live);
  if (handAt > liveAt) return 'ahead';
  if (handAt < liveAt) return handAt === 2 && liveAt === 3 ? 'level' : 'behind';
  if (handAt !== 1) return 'level';
  const [house, ...more] = housesIn(live.label);
  if (house === undefined || more.length) return 'level';
  const inLabel = housesIn(label);
  const said = inLabel.length ? inLabel : housesIn(hand.title);
  return said.length && !said.includes(house) ? 'behind' : 'level';
}

/** 人が書いた動きに書いた段階が、指している法案の実際の経過（live）より前のままか（handGap が behind） */
export function handBehind(hand: UpdateItem, live: Stage): boolean {
  return handGap(hand, live) === 'behind';
}

/** 前のままの写し（liveHand）から外す欄：人が、前の状態を前提に書いた・付けたもの（何が変わる／だれに／いつから、金額、締切、資料とそのポイント） */
const EARLIER_STATE_FIELDS = ['qa', 'amount', 'deadline', 'points', 'pointsChecked', 'docs', 'docsChecked'] as const;

/**
 * 法案の経過のページを指す人が書いた動きの写し（一覧に入れるもの。mergeUpdates と syncCurated）。人が書いた段階と、法案の実際の経過との関係（handGap）で決める。
 * - 並んでいる：人が書いた文のまま、段階だけを法案の実際の経過に合わせる
 * - 先に進んでいる：人が書いたまま。段階も合わせない（法案の手前の段階を付けると、こんどは人が書いた題より段階が前になる。
 *   収集が追いつけば、並ぶ。「施行」は収集システムが記録しないので、人が書いたままが正しい）
 * - 前のまま：人が書いた題・説明はその前の状態のことなので（「参議院で審議中」のまま成立した、など）、法案の集めた題・日付・説明・段階と、
 *   その書き手の印（enriched）を出す。ID・リンク・種類・分野・重要度は、人が書いたまま。前の状態を前提に書いた欄（EARLIER_STATE_FIELDS：
 *   「何が変わる／だれに／いつから」・金額・締切・資料・ポイント）は出さない。書き手の印が rules でも、この写しはAIで整えない（enrich.ts の enrichItems）。
 *   人が curated.json を書き直して追いつけば、人が書いた文に戻る
 * 法案の項目が無い・法案に段階が無いときは、人が書いたまま
 */
export function liveHand(hand: UpdateItem, bill: UpdateItem | undefined): UpdateItem {
  if (!bill?.stage) return hand;
  const gap = handGap(hand, bill.stage);
  if (gap === 'ahead') return hand;
  if (gap === 'level') return { ...hand, stage: bill.stage };
  const out: UpdateItem = { ...hand, title: bill.title, date: bill.date, summary: bill.summary, stage: bill.stage, enriched: bill.enriched };
  if (bill.originalTitle) out.originalTitle = bill.originalTitle;
  else delete out.originalTitle;
  for (const field of EARLIER_STATE_FIELDS) delete out[field];
  return out;
}

/** 人が書いた動きのうち、自分の段階が、指している法案の実際の経過より前のままのもの（reclassify --check と health が知らせる） */
export interface HandBehind {
  id: string;
  title: string;
  /** 人が書いた段階の呼び名 */
  own: string;
  /** 法案の実際の経過のいまの段階（ことば） */
  live: string;
  bill: string;
}

/**
 * 人が書いた動き（curated.json の項目そのもの）で、最初のリンクが法案の経過のページを指し、自分の段階がその法案の実際の経過より
 * 前のままのものを挙げる（handGap が behind のものだけ。並んでいるもの・先に進んでいるものは挙げない）。bills は法案の項目
 * （議案の記録 state/gian.json に残した、人が書いた動きの陰の法案と、一覧の法案）。画面は法案の文を出すので困らないが、人が書いた文を書き直す合図にする
 */
export function handsBehind(curated: readonly UpdateItem[], bills: readonly UpdateItem[]): HandBehind[] {
  const byUrl = billsByUrl(bills);
  return curated.flatMap(c => {
    const bill = billOfHand(c, byUrl);
    if (!bill?.stage || handGap(c, bill.stage) !== 'behind') return [];
    return [{ id: c.id, title: c.title, own: c.stage?.label ?? '（段階なし）', live: bill.stage.label, bill: bill.id }];
  });
}

/** 法案の項目を、最初のリンク（経過のページ）で引けるようにする。同じページを指す項目が2つあれば、日付の新しいほう */
function billsByUrl(bills: readonly UpdateItem[]): Map<string, UpdateItem> {
  const out = new Map<string, UpdateItem>();
  for (const b of bills) {
    const url = b.links[0]?.url;
    if (!url || b.sourceId !== 'shugiin') continue;
    const before = out.get(url);
    if (!before || b.date > before.date) out.set(url, b);
  }
  return out;
}

/**
 * 人が書いた動きが指している法案：最初のリンクが議案の経過のページ（BILL_PAGE_RE）のときの、そのページの法案の項目（byUrl は billsByUrl）。
 * 2つ目以降のリンクで経過のページに触れているだけの動きには、法案は無い。収集（mergeUpdates）も、当て直し（syncCurated）も、
 * 知らせ（handsBehind）も、これで選ぶ（選び方がちがうと、集めた一覧が reclassify --check を通らない）
 */
function billOfHand(hand: UpdateItem, byUrl: ReadonlyMap<string, UpdateItem>): UpdateItem | undefined {
  const url = hand.links[0]?.url ?? '';
  return BILL_PAGE_RE.test(url) ? byUrl.get(url) : undefined;
}

/**
 * 人が書いた動き（updates/curated.json）を、手元の一覧に入っている写しへ当て直す。通信はしない。
 * 一覧（updates/latest.json）は、人が書いた動きも入れた形で保存してあり、画面はそちらを読む。curated.json を直しても、
 * 次に集めるまでは一覧の中の写しが古い文のままなので、reclassify コマンドでこれを当てる
 * （CI は reclassify --check で、写しがずれたままの一覧を通さない）。
 * - 写しは、curated.json の項目そのものにする。段階だけは、国会の議案の実際の経過に合わせてあることがあるので
 *   （mergeUpdates）、最初のリンクが議案の経過のページなら、法案の項目（bills：議案の記録 state/gian.json に残した陰の法案）の
 *   段階に合わせ、人が書いた段階がそれより前のままなら、文も法案のものにし、先に進んでいれば、段階も人が書いたままにする
 *   （liveHand。法案の選び方も収集のときと同じ（billOfHand）なので、収集のときと同じ写しになる）。法案の項目が無ければ、一覧にある段階を保つ
 * - curated.json から消した項目は一覧からも外し、足した項目は一覧に入れる
 * changed は中身が変わった（か、新しく入れた）写し、removed は外した写し。何も変わらなければ、もとの配列をそのまま返す。
 */
export function syncCurated(items: UpdateItem[], curated: UpdateItem[], bills: readonly UpdateItem[] = []): { items: UpdateItem[]; changed: UpdateItem[]; removed: UpdateItem[] } {
  const stored = new Map(items.filter(i => i.sourceId === 'curated').map(i => [i.id, i] as const));
  const byUrl = billsByUrl(bills);
  const changed: UpdateItem[] = [];
  const hands = curated.map(c => {
    const old = stored.get(c.id);
    const bill = billOfHand(c, byUrl);
    const next: UpdateItem = bill?.stage ? liveHand(c, bill) : old?.stage && BILL_PAGE_RE.test(c.links[0]?.url ?? '') ? { ...c, stage: old.stage } : c;
    if (old && JSON.stringify(old) === JSON.stringify(next)) return old;
    changed.push(next);
    return next;
  });
  const ids = new Set(curated.map(c => c.id));
  const removed = [...stored.values()].filter(i => !ids.has(i.id));
  if (!changed.length && !removed.length) return { items, changed, removed };
  // 写しは、もとの位置で入れかえる（一覧のほかの項目の並びは動かさない）。新しく足した項目は、新しい順の位置に入れる
  const byId = new Map(hands.map(h => [h.id, h] as const));
  const out = items.flatMap(i => (i.sourceId !== 'curated' ? [i] : byId.has(i.id) ? [byId.get(i.id)!] : []));
  for (const h of hands) {
    if (stored.has(h.id)) continue;
    const at = out.findIndex(x => byNewest(h, x) < 0);
    out.splice(at < 0 ? out.length : at, 0, h);
  }
  return { items: out, changed, removed };
}

/** 月ごとの保管用ファイルの場所（古い月から） */
export function archiveFiles(dataDir: string): string[] {
  const dir = join(dataDir, 'updates/archive');
  try {
    return readdirSync(dir).filter(f => /^\d{4}-\d{2}\.json$/.test(f)).sort().map(f => join(dir, f));
  } catch {
    return [];
  }
}

/** 月ごとの保管用ファイルに入っている項目を、すべて読む。 */
export function readArchive(dataDir: string): UpdateItem[] {
  return archiveFiles(dataDir).flatMap(f => readJson<UpdatesFile>(f, { generatedAt: '', items: [] }).items);
}

/**
 * 議案の記録（state/gian.json）に残した法案の項目（人が書いた動きの陰になって一覧には出さないが、案件の一覧はこれから組み立てる）にも、
 * いまの規則を当て直す（reclassify コマンドと collect。通信はしない）。記録のほかの欄（いまの状態・経過の出来事）には触らない。
 * write が false のときは書き出さず、変わる項目を返すだけ
 */
export function reclassifyHiddenBills(dataDir: string, defs: Map<string, ClassifyDef>, write: boolean): UpdateItem[] {
  const file = join(dataDir, 'state/gian.json');
  const gian = readJson<CollectorState['gian']>(file, {});
  const changed: UpdateItem[] = [];
  const next = Object.fromEntries(Object.entries(gian).map(([id, g]) => {
    const r = g.item ? reclassify([g.item], defs) : null;
    if (!r?.changed.length) return [id, g];
    changed.push(r.changed[0]!);
    return [id, { ...g, item: r.changed[0] }];
  }));
  if (write && changed.length) writeJson(file, next);
  return changed;
}

/**
 * 議案の記録（state/gian.json）の経過の出来事の、成立の印（「…し、成立」）を、いまの決まりに付け直す（reclassify コマンドと collect。
 * 通信はしない：sources/shugiin.ts の billEventsAgain）。一覧は「成立」でも、成立させた議決の日を経過のページから読めなかった法案の、
 * 前の決まりで最後の議決に付けた印を外す（「衆議院で可決し、成立」のあとに、参議院の委員会への付託がある）。
 * 記録のほかの欄（いまの状態・項目）には触らない。write が false のときは書き出さず、変わる議案の id を返すだけ
 */
export function reclassifyBillEvents(dataDir: string, write: boolean): string[] {
  const file = join(dataDir, 'state/gian.json');
  const gian = readJson<CollectorState['gian']>(file, {});
  const changed: string[] = [];
  const next = Object.fromEntries(Object.entries(gian).map(([id, g]) => {
    const events = g.events ? billEventsAgain(g.events, g.status) : undefined;
    if (!events || events === g.events) return [id, g];
    changed.push(id);
    return [id, { ...g, events }];
  }));
  if (write && changed.length) writeJson(file, next);
  return changed;
}

/** 当て直しで変わった項目の、前と後の姿 */
export interface ItemChange {
  before: UpdateItem;
  after: UpdateItem;
}

/**
 * reclassify で変わった項目の、変わった欄の名前（コマンドの出力で言う。案件の derive/matters.ts の matterChanges と同じ形）：
 * 分類（種類・分野・重要度・定型の印）・段階の並び（steps）・段階（段階の名前と、同じ並びの中の位置。段階を付けた・外した）・題（title と originalTitle）・
 * 説明（summary）・金額（amount）。どれでもない欄だけなら「そのほかの欄」
 */
export function itemChanges(before: UpdateItem, after: UpdateItem): string[] {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const out: string[] = [];
  if (!same([before.type, before.theme, before.importance, !!before.noise], [after.type, after.theme, after.importance, !!after.noise])) out.push('分類');
  // 段階を付けた・外しただけなら「段階」（並びは、どちらにも段階があるときだけ比べる）
  const steps = same(before.stage?.steps, after.stage?.steps);
  if (!steps && before.stage && after.stage) out.push('段階の並び');
  if (before.stage?.label !== after.stage?.label || (steps && before.stage?.index !== after.stage?.index)) out.push('段階');
  if (before.title !== after.title || before.originalTitle !== after.originalTitle) out.push('題');
  if (before.summary !== after.summary) out.push('説明');
  if (!same(before.amount, after.amount)) out.push('金額');
  return out.length || same(before, after) ? out : ['そのほかの欄'];
}

/**
 * 月ごとの保管用ファイルの項目にも、いまの規則を当て直す（reclassify コマンド。通信はしない）。
 * 一覧から外れた項目も、規則を直したあとの分類にそろえる（前の規則の誤った段階を、保管用に残さない）。
 * いまの規則では一覧に載せない項目（reclassify の removed）も、保管用からは外さず、そのまま残す。
 * write が false のときは書き出さず、変わる項目を、前と後の姿で返すだけ（コマンドは、変わった欄の名前を言う：itemChanges）。
 * ファイルの作成日時（generatedAt）は進めない。
 */
export function reclassifyArchive(dataDir: string, defs: Map<string, ClassifyDef>, write: boolean): ItemChange[] {
  const changed: ItemChange[] = [];
  for (const file of archiveFiles(dataDir)) {
    const data = readJson<UpdatesFile>(file, { generatedAt: '', items: [] });
    const r = reclassify(data.items, defs);
    if (!r.changed.length) continue;
    const was = new Map(data.items.map(i => [i.id, i] as const));
    changed.push(...r.changed.map(after => ({ before: was.get(after.id)!, after })));
    if (!write) continue;
    const next = new Map(r.changed.map(i => [i.id, i] as const));
    writeJson(file, { generatedAt: data.generatedAt, items: data.items.map(i => next.get(i.id) ?? i) } satisfies UpdatesFile);
  }
  return changed;
}

/**
 * 保管用ファイルから、一覧を作り直す。残す期間や件数の決まりを変えたあとに使う（通信はしない）。
 * いまの一覧にある項目はそのまま生かし、一覧から外れていた項目を、いまの決まりで入れ直す。
 */
export function rebuildFromArchive(latest: UpdateItem[], curated: UpdateItem[], archived: UpdateItem[], now: Date): MergeResult {
  const have = new Set(latest.map(i => i.id));
  return mergeUpdates(latest, curated, archived.filter(a => !have.has(a.id) && a.sourceId !== 'curated'), now);
}

/** 部首の字を書きかえた、保存したファイルの中の1か所 */
export interface RadicalChange {
  /** データのフォルダからの場所（updates/latest.json など） */
  file: string;
  /** ファイルの中の場所。id を持つ項目は、その id で言う（items[id=…].title） */
  where: string;
  /** 書きかえた字（'⼩→小'）。ふつうの漢字の分からない字は '⺀→?' */
  pairs: string[];
}

/** データのフォルダの JSON ファイル（名前の順。部首の字の書きかえと、それを確かめるテストが読む） */
export function dataJsonFiles(dataDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.json')) out.push(p);
    }
  };
  walk(dataDir);
  return out;
}

/** 値の中で、部首の字を持つ文字列（とオブジェクトの名前）の場所を、上から順に並べる */
export function radicalSpots(v: unknown, where = ''): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const visit = (x: unknown, at: string): void => {
    if (typeof x === 'string') {
      if (RADICALS.test(x)) out.push({ where: at, text: x });
    } else if (Array.isArray(x)) {
      x.forEach((y, i) => {
        const id = y && typeof y === 'object' && typeof (y as { id?: unknown }).id === 'string' ? `id=${(y as { id: string }).id}` : String(i);
        visit(y, `${at}[${id}]`);
      });
    } else if (x && typeof x === 'object') {
      for (const [k, y] of Object.entries(x)) {
        if (RADICALS.test(k)) out.push({ where: `${at}{名前}`, text: k });
        visit(y, at ? `${at}.${k}` : k);
      }
    }
  };
  visit(v, where);
  return out;
}

/**
 * 保存したファイルの部首の字を、ふつうの漢字にする（radicals コマンド。通信はせず、集め直しもしない）。
 * ファイルの文字だけを置きかえるので、書き方（改行・字下げ）も、ほかの字もそのまま残る。
 * 置きかえたあとを読み直して、値ごとに書きかえたものと同じになることを確かめてから書く（ちがえば、書かずにやめる）。
 * write が false のときは書き出さず、書きかえる場所を返すだけ。
 */
export function plainKanjiFiles(dataDir: string, write: boolean): { changes: RadicalChange[]; files: string[]; unknown: string[] } {
  const changes: RadicalChange[] = [];
  const files: string[] = [];
  const unknown = new Set<string>();
  for (const file of dataJsonFiles(dataDir)) {
    const text = readFileSync(file, 'utf8');
    if (!RADICALS.test(text)) continue;
    const before: unknown = JSON.parse(text);
    const name = relative(dataDir, file).split(sep).join('/');
    for (const s of radicalSpots(before)) {
      const pairs = [...new Set(s.text.match(new RegExp(RADICALS.source, 'gu')) ?? [])].map(c => `${c}→${plainRadical(c) ?? '?'}`);
      for (const c of s.text.match(new RegExp(RADICALS.source, 'gu')) ?? []) if (!plainRadical(c)) unknown.add(c);
      changes.push({ file: name, where: s.where, pairs });
    }
    const next = plainKanji(text);
    if (next === text) continue;
    if (!isDeepStrictEqual(JSON.parse(next), plainStrings(before))) throw new Error(`${name}：文字を置きかえた結果が、値ごとに書きかえたものと合いません（書き出していません）`);
    files.push(name);
    if (write) {
      const tmp = file + '.tmp';
      writeFileSync(tmp, next);
      renameSync(tmp, file);
    }
  }
  return { changes, files, unknown: [...unknown].sort() };
}
