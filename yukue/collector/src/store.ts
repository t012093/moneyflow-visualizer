import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { jsonTrouble } from '../../shared/jsonTrouble.ts';
import type { Briefing, JGrant, RunReport, SourceStatus, Stage, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { themeOf } from './classify.ts';
import { KEEP_DAYS, KEEP_DAYS_LOW, KEEP_DAYS_MID, KEEP_DAYS_NOISE, LATEST_LIMIT } from './config.ts';
import { STOPPED } from './derive/matters.ts';
import { rederiveGrantItem, shutGrantItem } from './sources/jgrants.ts';
import { rederiveKakugiItem } from './sources/kakugi.ts';
import { rederiveCaseItem } from './sources/pubcomment.ts';
import { billEventsAgain, billStageAgain, billStepsOf, billSummaryAgain } from './sources/shugiin.ts';
import { siteOf } from './sources/official.ts';
import { classifyFor, type ClassifyDef, type KnownFailure } from './sources/rss.ts';
import type { CollectorState, GrantsRead } from './sources/types.ts';
import { JA_DAY } from './sources/wording.ts';
import { addDays, jstDate, lawName, plainKanji, plainRadical, plainStrings, RADICALS } from './text.ts';

/** 人が書いたファイルが読めないとき。わけは message に（コマンドは、これだけを言って、終了コード1で終わる：cli.ts） */
export class HandFileError extends Error {}

/** 収集システムが読む、人が書いたファイル：動き（updates/curated.json）と、案件の定義（matters/curated.json） */
const HAND_FILE = /(?:^|[\\/])(?:updates|matters)[\\/]curated\.json$/;

/**
 * JSON のファイルを読む。無いとき・読めないときは fallback。
 * 人が書いたファイル（HAND_FILE）だけは、あるのに読めなければ止める。「無いもの」として続けると、書きまちがい1つで、
 * 人が書いた動きや案件が、だれも気づかないまま一覧から消える
 */
export function readJson<T>(file: string, fallback: T): T {
  const hand = HAND_FILE.test(file);
  const say = (why: string) => new HandFileError(`人が書いたファイル ${file} を読めません（${why}）。書きまちがいを直してから、もう一度実行してください。`);
  let text = '';
  let value: T;
  try {
    text = readFileSync(file, 'utf8');
    value = JSON.parse(text) as T;
  } catch (e) {
    if (hand && (e as NodeJS.ErrnoException).code !== 'ENOENT') throw say(e instanceof SyntaxError ? `JSON になっていません：${jsonTrouble(text)}` : String(e));
    return fallback;
  }
  if (hand && !Array.isArray((value as { items?: unknown } | null)?.items)) throw say('items の並びがありません');
  return value;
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
    gian: readJson(join(dataDir, 'state/gian.json'), {}),
    grants: loadGrantsRead(dataDir)
  };
}

/** Jグランツの公式の説明から読んだこと（state/grants.json）。ファイルが無い・形がちがうときは、まだ何も読んでいないことにする */
export function loadGrantsRead(dataDir: string): GrantsRead {
  const v = readJson<Partial<GrantsRead> | null>(join(dataDir, 'state/grants.json'), null);
  const windows = v?.windows;
  return { ...(typeof v?.refusedAt === 'string' ? { refusedAt: v.refusedAt } : {}), windows: windows && typeof windows === 'object' && !Array.isArray(windows) ? windows : {} };
}

export function saveState(dataDir: string, state: CollectorState, now: Date): void {
  // 目印は400日で忘れる（ファイルが増え続けないように）
  const limit = new Date(now.getTime() - 400 * 86_400_000).toISOString();
  const seen = Object.fromEntries(Object.entries(state.seen).filter(([, at]) => at >= limit).sort(([a], [b]) => a.localeCompare(b)));
  const sortKeys = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  writeJson(join(dataDir, 'state/http.json'), sortKeys(state.http));
  writeJson(join(dataDir, 'state/seen.json'), seen);
  writeJson(join(dataDir, 'state/gian.json'), sortKeys(state.gian));
  if (state.grants) writeJson(join(dataDir, 'state/grants.json'), { ...state.grants, windows: sortKeys(state.grants.windows) } satisfies GrantsRead);
}

export const byNewest = (a: UpdateItem, b: UpdateItem) => b.date.localeCompare(a.date) || b.importance - a.importance || a.id.localeCompare(b.id);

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

/**
 * 国会の議案の項目の、経過のページ（最初のリンク）が別のURLに移ったか。題も段階も日付も同じままでも、集め直した項目に入れかえる
 * （AIが整えた項目も。前のURLのままだと、人が書いた動きが前のURLを指しつづけて、法案を陰にしつづけ、新しいURLに書き直すと、法案を見つけられない）
 */
function billPageMoved(old: UpdateItem, next: UpdateItem): boolean {
  return next.sourceId === 'shugiin' && !!next.links[0] && next.links[0].url !== old.links[0]?.url;
}

function withoutEnrichChecked(item: UpdateItem): UpdateItem {
  const out = { ...item };
  delete out.enrichChecked;
  return out;
}

export interface MergeResult {
  items: UpdateItem[];
  /**
   * 今回はじめて加わったもの、または段階が進んで出し直したもの（題が変わったもの、国会の議案で日付が変わったものも）。
   * 前回の分（prev）として渡された陰の法案が、一覧へ戻っただけのものは、ここにも addedIds にも入らない（前回の一覧に無かったかを、ここでは知らない）
   */
  touched: UpdateItem[];
  addedIds: string[];
  /**
   * 人が書いた動きが法案そのもの（最初のリンクがその法案の経過のページ：billPageOf）なので一覧には出さない、国会の議案の項目と、
   * その人が書いた動きのID（そのページを最初のリンクにした動きのうち、curated.json で最初のもの。段階を合わせる相手は、これでは決めない：billOfHand）。
   * 2つ目以降のリンクで経過のページに触れているだけの動きでは、法案を隠さない（ここに入らず、ほかの法案と同じに、残す期間と件数の上限（LATEST_LIMIT）のうちは
   * 一覧に並び、その行から法案の案件も開ける。過ぎれば、一覧から外れる）。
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
 * （成立した法案は、成立させた議決と公布を記録するまで（45日まで）、経過を読み直しつづける：sources/shugiin.ts の followUpBills）。
 * 議案が自分で持つリンク（経過と本文）は、どれも最初のリンクと同じサイト（衆議院：shugiin.go.jp。ホストが www. から変わっても同じサイト）にあるので、
 * ほかのサイトを指すリンクだけを引き継ぐ（経過のページが別のホストに移っても、前の経過のページのリンクを引き継がないように）
 */
function carryMergedLinks(old: UpdateItem, next: UpdateItem): UpdateItem {
  if (next.sourceId !== 'shugiin') return next;
  const site = (url: string | undefined): string => (url && URL.canParse(url) ? siteOf(new URL(url).hostname) : '');
  const own = site(next.links[0]?.url);
  const merged = old.links.filter(l => site(l.url) !== own && !next.links.some(n => n.url === l.url));
  return merged.length ? { ...next, links: [...next.links, ...merged] } : next;
}

/**
 * 前回までの一覧に、今回集めたものを重ねる。
 * - 人が整えた項目（curated）は常に残し、同じ一次情報を指す収集分は一覧に出さない（どのリンクで指していても）。
 *   ただし国会の議案は、人が書いた動きの最初のリンクがその経過のページのとき（人が書いた動きが法案そのもの：billPageOf）だけ一覧に出さず、
 *   残す期間を過ぎていても shadowed として返す。2つ目以降のリンクで触れているだけなら、ほかの法案と同じに、残す期間と件数の上限のうちは一覧に並べ、過ぎれば外す
 *   （その動きは、法案の写しにも、法案の案件の動きにもならないので、隠すと、法案の行が無く、さがすの動きの項目にも出ず、一覧のどの行からも
 *   法案の案件を開けなくなる。前の回に、そうして隠した法案（議案の記録に残した項目を、前回の分として渡される）も同じで、shadowed には
 *   入らないので、議案の記録の項目は消える：derive/run.ts の rememberBills）。
 *   人が書いた動きの最初のリンクが議案の経過のページなら、人が書いた文はそのままに、段階だけをその議案の実際の経過に合わせる。
 *   人が書いた段階が実際の経過より前のままなら、文も法案の集めたものにし、先に進んでいれば、段階も人が書いたままにする（liveHand）
 * - 同じIDは上書きするが、最初に見つけた日時と、付けた資料・ポイントは保つ。題と段階が変わらなければ、日付は前のものを保ち、AIが整えた項目は
 *   書き戻さない。国会の議案は、日付か経過のページのURLが変わったときも、題や段階が変わったときと同じに扱う（billDateChanged・billPageMoved。AIが整えた項目も、集め直した項目に入れかえる）
 * - AIによる整形を試した印（enrichChecked）は、題と段階（議案は日付も）が変わらないあいだだけ保つ（変わったら、待たずにもう一度試す。変わらなくても、印は日数で切れる：enrich.ts の ENRICH_RETRY_DAYS）
 * - 同じリンクを指す項目は、重要度の高いほうだけ残す
 * - 閣議で公布などを決めた法律は、国会の議案の項目にまとめる（閣議の案件のリンクを議案に足し、閣議の案件は外す）。足したリンクは、
 *   議案を集め直しても残す（carryMergedLinks）。公布の決定は成立した議案に、ほかの閣議の案件はまだ成立していない（審議も止まっていない）閣法にまとめ、
 *   どれか1本に決まらなければ、まとめない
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
    } else if (titleOrStageChanged(old, it) || billDateChanged(old, it) || billPageMoved(old, it)) {
      const next = carryDerived(old, carryMergedLinks(old, { ...it, firstSeen: old.firstSeen }));
      byId.set(it.id, next);
      touched.push(next);
    } else if (old.enriched !== 'ai') {
      // 日付のないフィードの項目が、取りに行くたびに「きょう」へ動かないよう、日付は前のものを保つ
      const kept = carryDerived(old, carryMergedLinks(old, { ...it, firstSeen: old.firstSeen, date: old.date }));
      byId.set(it.id, old.enrichChecked ? { ...kept, enrichChecked: old.enrichChecked } : kept);
    }
  }
  // 同じ法律が「閣議での公布決定」と「国会の議案」の両方から来るので、経過の詳しい議案のほうにまとめる。
  // 同じ題の議案はいくつもあり得る（議員が出した「公職選挙法の一部を改正する法律案」が3本など）ので、題ごとにすべての議案を持つ。
  // 閣議で公布を決めた案件（段階の呼び名が「公布」）は、成立か公布まで進んだ議案に、ほかの案件（国会への提出を決めた法律案など）は、
  // まだ成立していない内閣提出の議案（閣法）で、審議が止まっていないもの（撤回・審議未了・否決など：STOPPED でないもの）にまとめる。
  // 前の国会で審議未了になった法案を出し直す決定を、止まった前の議案に付けないように。当てはまる議案がちょうど1本でなければ、まとめない（閣議の案件は、そのまま一覧に残す。
  // ほかの議案に、その法律の閣議のリンクを付けないように）。同じ題の議案が一覧に1本しか残っていないときも同じ（ほかの同じ題の議案は、
  // 日がたって一覧から外れただけのことがある）。
  // 法律・税でない項目（前にAIがほかの種類にした議案、制度などの閣議の案件）は、題で結ぶ鍵が無い（空）ので、まとめない
  const lawKey = (i: UpdateItem) => (i.type === 'law' || i.type === 'tax' ? lawName(i.originalTitle ?? i.title).replace(/\s/g, '') : '');
  const bills = new Map<string, string[]>();
  for (const it of byId.values()) {
    const key = lawKey(it);
    if (it.sourceId === 'shugiin' && key) bills.set(key, [...(bills.get(key) ?? []), it.id]);
  }
  const enacted = (bill: UpdateItem) => bill.stage?.label === '成立' || bill.stage?.label === '公布';
  const pending = (bill: UpdateItem) => !enacted(bill) && !STOPPED.test(bill.stage?.label ?? '') && bill.id.startsWith('gian:kaku-');
  for (const it of [...byId.values()]) {
    if (it.sourceId !== 'kakugi') continue;
    const same = (bills.get(lawKey(it)) ?? []).map(id => byId.get(id)!);
    const link = it.links[0];
    // もう議案にまとめてある案件（そのリンクを持つ、同じ題の議案がある）は、議案がそのあとどの段階に進んでいても外す。保管用ファイルから
    // 作り直すとき（rebuildFromArchive）に、「閣議決定」のままの案件が、成立した法案などとは別の項目として戻らないように
    if (link && same.some(b => b.links.some(l => l.url === link.url))) {
      byId.delete(it.id);
      continue;
    }
    const fit = same.filter(b => (it.stage?.label === '公布' ? enacted(b) : pending(b)));
    if (fit.length !== 1) continue;
    const bill = fit[0]!;
    if (link) byId.set(bill.id, { ...bill, links: [...bill.links, link] });
    byId.delete(it.id);
  }
  // 人が整えた項目が指しているリンク（同じリンクを指す収集分は、一覧に出さない。国会の議案は、下の handOfBillPage で決める）
  const curatedUrls = new Set(curated.flatMap(c => c.links.map(l => l.url)));
  // 国会の議案の経過のページ → そのページを最初のリンクにした、人が書いた動き（curated.json で最初のもの）。議案を一覧に出さないのは、
  // これに当たるときだけ（写しを合わせる法案：billOfHand、法案の案件に加える動き：derive/matters.ts の buildMatters と同じ選び方：billPageOf。
  // 選び方がちがうと、隠した法案が、どの写しにも案件の動きにも結ばれず、一覧のどの行からもたどれなくなる）
  const handOfBillPage = new Map<string, UpdateItem>();
  for (const c of curated) {
    const page = billPageOf(c);
    if (page && !handOfBillPage.has(page)) handOfBillPage.set(page, c);
  }
  const shadowed: MergeResult['shadowed'] = [];
  const today = jstDate(now);
  // 重要なものほど長く残す（月ごとの保管用ファイルには、どれも残る）
  const keepFrom = (it: UpdateItem) => addDays(today, -(it.noise ? KEEP_DAYS_NOISE : it.importance >= 50 ? KEEP_DAYS : it.importance >= 40 ? KEEP_DAYS_MID : KEEP_DAYS_LOW));
  // 別々の情報源が同じページを指しているときは、重要度の高いほうだけ残す
  const seenUrl = new Map<string, string>();
  const rest: UpdateItem[] = [];
  for (const it of [...byId.values()].sort((a, b) => b.importance - a.importance || byNewest(a, b))) {
    const url = it.links[0]?.url ?? it.id;
    if (it.sourceId === 'shugiin') {
      // 陰にした法案は、残す期間を過ぎていても渡す（人が書いた動きの写しは、これに合わせる）。2つ目以降のリンクで触れているだけの動きは、
      // 写しを法案に合わせないので、法案を残す理由にならない（その法案は、下で、ほかの法案と同じに残す期間と件数の上限で決める）
      const hand = handOfBillPage.get(url);
      if (hand) {
        shadowed.push({ bill: it, curatedId: hand.id });
        continue;
      }
    } else if (curatedUrls.has(url)) continue;
    const owner = seenUrl.get(url);
    if (it.date < keepFrom(it) || (owner !== undefined && owner !== it.sourceId)) continue;
    seenUrl.set(url, it.sourceId);
    rest.push(it);
  }
  // 件数の上限を超えるときは、定型の発表の古いものから先に外す
  rest.sort((a, b) => Number(!!a.noise) - Number(!!b.noise) || byNewest(a, b));
  // 人が書いた動きが法案そのもの（最初のリンクが、その法案の経過のページ）なら、段階は実際の経過に合わせる。法案は、人が書いた動きごとに、
  // 最初のリンクで選ぶ（billOfHand。syncCurated・handsBehind と同じ選び方なので、reclassify で当て直しても同じ写しになる）。
  // 同じページを最初のリンクにした動きが2つあれば、どちらも合わせる（shadowed の curatedId は、curated.json で先に並ぶほうだけ）。
  // 2つ目以降のリンクで触れているだけの動きは、合わせない（その動きのためには、法案を陰にしない。同じページを最初のリンクにした動きが無ければ、
  // 法案は、ほかの法案と同じに一覧に並ぶ）
  const hiddenByUrl = billsByUrl(shadowed.map(s => s.bill));
  const hands = curated.map(c => liveHand(c, billOfHand(c, hiddenByUrl)));
  // 同じ件の知らせ（別々の情報源が出した、同じ件の項目）には、たがいの一次情報のリンクを加える（linkTwins。どちらも一覧に残す）
  const items = [...hands, ...linkTwins(rest.slice(0, LATEST_LIMIT)).items].sort(byNewest);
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
 * 同じ知らせを、相手や様式を変えて出したものか：同じ発表元が同じ日に出した、題がほとんど同じ発表か、
 * 題が終わりのかっこの中だけちがう発表（「決算に関する情報（年金特別会計）」と「決算に関する情報（労働保険特別会計）」。
 * かっこの外が短いと、2文字の組の重なりでは似ていると見えない）。
 * 種類は見ない（題の1語のちがいで種類が分かれることがある：「…予算使用の状況を…報告」と「…国庫の状況を…報告」）。
 * 法律と税は見ない（「…法の一部を改正する法律」のように、別々の法律でも題がよく似る）
 */
export function sameNotice(a: UpdateItem, b: UpdateItem): boolean {
  if (a.sourceId !== b.sourceId || a.date !== b.date) return false;
  if ([a, b].some(i => i.type === 'law' || i.type === 'tax')) return false;
  const [x, y] = [official(a), official(b)];
  if (alike(x, y)) return true;
  const [bx, by] = [beforeLastBracket(x), beforeLastBracket(y)];
  return bx !== null && bx === by;
}

/**
 * 題の、終わりのかっこ（「（年金特別会計）」「（第6回）」）より前（全角と半角、空白のちがいは見ない）。
 * 題がかっこで終わらないとき、かっこの前に何もないときは null
 */
function beforeLastBracket(title: string): string | null {
  const m = /^(.*\S)\s*\([^()]*\)$/.exec(title.normalize('NFKC').trim());
  return m ? m[1]!.replace(/\s+/g, ' ') : null;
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
  return share(small, big) > 0.75;
}

/** small の2文字の組のうち、big に入っているものの割合。small が短すぎる（組が6つに満たない）ときは 0 */
function share(small: string, big: string): number {
  const x = pairs(small);
  const y = pairs(big);
  let n = 0;
  let both = 0;
  for (const [k, c] of x) { n += c; both += Math.min(c, y.get(k) ?? 0); }
  return n >= 6 ? both / n : 0;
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
 * 同じ件の知らせ（twin）：別々の情報源が、同じ件を別々の項目として出したもの。どちらの項目も一覧に残し（どちらの番地も開ける）、
 * それぞれのリンクの終わりに、相手の一次情報のリンクを、この印を名前の終わりに付けて加える（linkTwins）。画面は、この印のリンクから、
 * 相手の項目のカードへつなぎ、相手が記録している締切を見せる
 */
export const TWIN_MARK = '（同じ件の知らせ）';

/** 同じ件の知らせとして組にしてよい、日付の離れ（日）。府省が自分のページに出した翌日に、e-Gov やJグランツに載ることがある */
const TWIN_DAYS = 3;

/** 項目のいまの段階の名前（段階の並びの中の名前）。段階が無ければ null */
const stepOf = (i: UpdateItem): string | null => i.stage?.steps[i.stage.index] ?? null;

/** 2つの日付（YYYY-MM-DD）の離れ（日） */
const daysApart = (a: string, b: string): number => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/** 府省の名前の、省・庁を除いた部分（閣議の案件の担当は「…・農林水産・国土交通省」のように並べて書く） */
const ministryBase = (m: string): string => m.trim().replace(/[省庁]$/, '');

/** 公募の回（「三次公募」「4次公募」「第5次公募」）。書いていなければ null */
function roundOf(title: string): number | null {
  const m = /(?:第)?([0-9０-９]+|[一二三四五六七八九十]+)次(?:公募|募集)/.exec(title);
  if (!m) return null;
  const k = m[1]!.normalize('NFKC');
  if (/^\d+$/.test(k)) return Number(k);
  const n = '一二三四五六七八九'.indexOf(k) + 1;
  return k === '十' ? 10 : n > 0 && k.length === 1 ? n : null;
}

/** 同じ件の知らせの組の種類と、組にしてよいか */
type TwinKind = 'pubcomment' | 'jgrants' | 'kakugi';

/** 集めた先の一覧（e-Gov・Jグランツ・閣議案件）。府省の発表とだけ組にする（同じ一覧どうしは組にしない） */
const LISTS = new Set<string>(['pubcomment', 'jgrants', 'kakugi']);

/**
 * a（集めた先の一覧の項目）と b（府省が自分のページで出した項目）が、同じ件の知らせか。どれも、段階があれば同じ段階の名前であること
 * （ちがう段階の知らせ：意見募集と、その結果の公表は、別の件）と、法律・税でないこと（題がよく似た別々の法律がある）。
 * - e-Gov の意見募集：同じ府省（担当の名前が同じ）、日付の離れが3日まで、どちらも意見募集の段階、題がほとんど同じか、一方の題の
 *   2文字の組の9割より多くが、もう一方の題に入っている
 * - Jグランツの公募：どちらも公募の段階の補助金、日付の離れが3日まで、Jグランツの題（【】・＜＞の中を除く）の2文字の組の4分の3より多くが、
 *   府省の題に入っている。どちらにも公募の回（「三次公募」）が書いてあれば、同じ回（Jグランツの項目には担当の府省が無いので、府省は比べない）
 * - 閣議の案件：同じ日、府省が閣議の案件の担当に入っている、一方の題（かっこの中を除く）の2文字の組の4分の3より多くが、もう一方の題に入っている
 */
function twinKind(a: UpdateItem, b: UpdateItem): TwinKind | null {
  if (!LISTS.has(a.sourceId) || LISTS.has(b.sourceId) || b.sourceId === 'curated' || b.sourceId === 'shugiin') return null;
  if ([a, b].some(i => i.noise || i.type === 'law' || i.type === 'tax')) return null;
  if (stepOf(a) !== stepOf(b)) return null;
  const [ta, tb] = [official(a), official(b)];
  const bare = (t: string) => t.normalize('NFKC').replace(/\([^()]*\)/g, '');
  if (a.sourceId === 'pubcomment') {
    if (a.ministry !== b.ministry || stepOf(a) !== '意見募集' || daysApart(a.date, b.date) > TWIN_DAYS) return null;
    return alike(ta, tb) || share(ta, tb) > 0.9 || share(tb, ta) > 0.9 ? 'pubcomment' : null;
  }
  if (a.sourceId === 'jgrants') {
    if (a.type !== 'grant' || b.type !== 'grant' || stepOf(a) !== '公募中' || daysApart(a.date, b.date) > TWIN_DAYS) return null;
    const [ra, rb] = [roundOf(ta), roundOf(tb)];
    if (ra !== null && rb !== null && ra !== rb) return null;
    return within(ta.replace(/【[^】]*】|＜[^＞]*＞|<[^>]*>/g, ''), tb) ? 'jgrants' : null;
  }
  if (a.date !== b.date || !a.ministry.split('・').map(ministryBase).includes(ministryBase(b.ministry))) return null;
  return within(bare(tb), ta) || within(bare(ta), tb) ? 'kakugi' : null;
}

/**
 * 一覧の中の、同じ件の知らせの組（twinKind）。どちらの項目も、組になりうる相手が1つだけのときに限る
 * （同じ題の意見募集を2つの府省が別々に出したときなど、相手が2つ以上あれば、どれとも組にしない。ちがう件を組にするよりは、組にしない）
 */
export function twinPairs(items: readonly UpdateItem[]): [UpdateItem, UpdateItem][] {
  const lists = items.filter(i => LISTS.has(i.sourceId));
  const others = items.filter(i => !LISTS.has(i.sourceId));
  const found: [UpdateItem, UpdateItem][] = [];
  const count = new Map<string, number>();
  for (const a of lists) {
    for (const b of others) {
      if (!twinKind(a, b)) continue;
      found.push([a, b]);
      count.set(a.id, (count.get(a.id) ?? 0) + 1);
      count.set(b.id, (count.get(b.id) ?? 0) + 1);
    }
  }
  return found.filter(([a, b]) => count.get(a.id) === 1 && count.get(b.id) === 1);
}

/**
 * 同じ件の知らせの組（twinPairs）の、それぞれの項目のリンクの終わりに、相手の一次情報のリンク（相手の最初のリンク。名前の終わりに TWIN_MARK）を加える。
 * 前に加えた印のリンクのうち、いまの組に無いものは外す（決まりを直して組でなくなったもの）。changed は、リンクが変わった項目
 */
export function linkTwins(items: readonly UpdateItem[]): { items: UpdateItem[]; changed: UpdateItem[] } {
  const twin = new Map<string, UpdateItem>();
  for (const [a, b] of twinPairs(items)) {
    twin.set(a.id, b);
    twin.set(b.id, a);
  }
  const changed: UpdateItem[] = [];
  const out = items.map(i => {
    const own = i.links.filter(l => !l.name.endsWith(TWIN_MARK));
    const t = twin.get(i.id)?.links[0];
    const links = t && !own.some(l => l.url === t.url) ? [...own, { name: `${t.name}${TWIN_MARK}`, url: t.url }] : own;
    if (JSON.stringify(links) === JSON.stringify(i.links)) return i;
    const next = { ...i, links };
    changed.push(next);
    return next;
  });
  return { items: out, changed };
}

/** 2つの項目が、同じ件の知らせとして、たがいにリンクを持っているか（linkTwins） */
const twins = (a: UpdateItem, b: UpdateItem): boolean =>
  a.links.some(l => l.name.endsWith(TWIN_MARK) && l.url === b.links[0]?.url) || b.links.some(l => l.name.endsWith(TWIN_MARK) && l.url === a.links[0]?.url);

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
  // 同じ知らせの、相手や様式だけがちがうもの（題がほとんど同じか、終わりのかっこの中だけちがう）と、閣議の案件と同じ件の府省の発表と、同じ件の知らせ（linkTwins）は、1つだけにする。
  // 3件は、別々のことにする。外したものと同じ件のものも外す（閣議の2つの報告のうち外したほうの、府省の発表など）
  const covered: UpdateItem[] = [];
  for (const i of ranked) {
    if (top.length === 3) break;
    if (!covered.some(t => sameNotice(t, i) || sameDecision(t, i) || twins(t, i))) top.push(i);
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

/** 補助金の一覧（programs/jgrants.json）の窓口を、「動き」の項目の ID（jgrants:…）で引くもの */
export type GrantsById = ReadonlyMap<string, JGrant>;
export const grantsById = (grants: readonly JGrant[]): GrantsById => new Map(grants.map(g => [`jgrants:${g.id}`, g]));

/**
 * 専用の読み方で作る項目のうち、項目に残っている値（補助金は、補助金の一覧のいまの姿も）だけから、いまの決まりで作り直せるもの。
 * null を返したものは、いまの決まりでは一覧に載せない（Jグランツの採択のあとの手続きなど）。
 */
const REDERIVE: Record<string, (item: UpdateItem, grants?: GrantsById) => UpdateItem | null> = {
  jgrants: (item, grants) => rederiveGrantItem(item, grants?.get(item.id)),
  kakugi: rederiveKakugiItem,
  pubcomment: rederiveCaseItem,
  shugiin: rederiveBillItem
};

/**
 * 国会の議案の項目。段階は、提出した者の種類の並びに置き直す（議員が提出した法案は、閣議決定のない、提出から始まる並び：billStageAgain。
 * 段階の名前と呼び名はそのまま。集めたときと同じ並び。前の並びのまま保存した項目も、これでそろう）。
 * 説明は、いまの書き方（です・ますと、年と曜日のある日付）にする（billSummaryAgain。出来事といまの状態は、説明の文のまま。成立した法案で、
 * 成立させた議決の日が出来事に無いものには、そのことを言う1文を付ける）。分野は、集めたときと同じ決まり（題を themeOf に）で決め直す。
 * 成立・公布したものは、題を法律の名前にする（集めたときと同じ決まり。
 * 経過を読み直すのは、成立したあと、成立させた議決と公布を記録するまで（45日まで。sources/shugiin.ts の followUpBills）なので、そのあとは、前の決まりで付けた題を
 * ここで直す）。AIや人が整えた題と説明には触らない
 * （段階の並びは、AIが整えた項目も同じ決まり）
 */
function rederiveBillItem(given: UpdateItem): UpdateItem {
  const stage = billStageAgain(given);
  const item = stage === given.stage ? given : { ...given, stage };
  if (item.enriched !== 'rules') return item;
  const done = item.stage?.label === '成立' || item.stage?.label === '公布';
  const original = item.originalTitle ?? item.title;
  // 成立した法案で、成立させた議決の日が説明の出来事に無いものには、そのことを言う1文を付ける（sources/shugiin.ts の UNDATED）
  const said: UpdateItem = { ...item, theme: themeOf(original, ''), summary: billSummaryAgain(item.summary, item.date, done) };
  if (!done) return said;
  const title = lawName(original);
  if (title === item.title) return said;
  return { ...said, title, ...(title !== original ? { originalTitle: original } : {}) };
}

/**
 * 手元の項目に、いまの分類の規則を当て直す。通信はしない。収集のたびに前回までの一覧へ当てるほか、
 * 規則を直したあとに reclassify コマンドで当てる。
 * 対象は、規則で分類した項目（フィードや新着ページから集めたもの）と、Jグランツ・パブリック・コメントの項目。
 * 閣議案件は、一般案件などの種類と段階を（公布・法律案・政令の欄は、欄で段階が決まるので触らない）。
 * 国会の議案は、分野を決め直し、説明をいまの書き方にし、成立・公布したものの題を直す。人やAIが整えたものは触らない。
 * grants は、補助金の一覧のいまの姿（渡せば、Jグランツの項目の締切・金額・題を、それにそろえる）。
 * changed は作り直して中身が変わったもの、removed は一覧から外したもの。
 */
export function reclassify(items: UpdateItem[], defs: Map<string, ClassifyDef>, opts: { twins?: boolean; grants?: GrantsById } = {}): { items: UpdateItem[]; changed: UpdateItem[]; removed: UpdateItem[] } {
  // 変わった項目は、id ではなく一覧の中の位置で覚える（同じ id の項目が2つ渡されても、変わったほうだけを返す）
  const changedAt = new Set<number>();
  const removed: UpdateItem[] = [];
  const out: UpdateItem[] = [];
  for (const item of items) {
    const made = again(item, defs, opts.grants);
    if (!made) { removed.push(item); continue; }
    if (made === item || JSON.stringify(made) === JSON.stringify(item)) { out.push(item); continue; }
    // 題か段階が変わったら、AIによる整形を試した印は外す（集め直したときと同じ。mergeUpdates）
    const next = made.enrichChecked && titleOrStageChanged(item, made) ? withoutEnrichChecked(made) : made;
    changedAt.add(out.length);
    out.push(next);
  }
  // 同じ件の知らせのリンクも、いまの決まりで付け直す（linkTwins。一覧の全体を見て決めるので、月ごとの保管用ファイルでは付け直さない：reclassifyArchive）
  if (opts.twins === false) return { items: out, changed: out.filter((_, k) => changedAt.has(k)), removed };
  // linkTwins は一覧の順と長さを保ち、リンクを付け直さなかった項目はそのまま返す
  const linked = linkTwins(out);
  return { items: linked.items, changed: linked.items.filter((i, k) => changedAt.has(k) || i !== out[k]), removed };
}

function again(item: UpdateItem, defs: Map<string, ClassifyDef>, grants?: GrantsById): UpdateItem | null {
  const rederive = REDERIVE[item.sourceId];
  if (rederive) return rederive(item, grants);
  const def = defs.get(item.sourceId);
  if (!def || item.enriched !== 'rules') return item;
  const c = classifyFor(def, item.title, item.summary);
  const next: UpdateItem = { ...item, type: c.type, theme: c.theme, importance: c.importance };
  if (c.stage) next.stage = c.stage; else delete next.stage;
  if (c.amount) next.amount = c.amount; else delete next.amount;
  if (c.noise) next.noise = true; else delete next.noise;
  return next;
}

/**
 * 国会の議案の経過のページ。人が書いた動きの最初のリンクがこれなら、その動きは法案そのものを書いたものとして、法案を一覧から隠し（mergeUpdates）、
 * 法案の実際の経過と比べる（billOfHand・liveHand）
 */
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
 * 「…で審議」のすぐあとに続いて、その院の審議が終わったと言うことば：「審議を終え」「審議は終わり」「審議終了」「審議済み」「審議を経て」「審議完了」
 * 「審議未了」「審議し（て）可決」「審議され（た）」「審議・可決」「審議、可決」「審議の末」「審議を通じ」「審議を通過」「審議を尽くし」「審議を重ね」「審議後」
 * 「審議を踏まえ」「審議の結果」「審議の過程」「審議で修正」「審議中だった」と、いまある院を言わない「審議時間」。
 * 終わるのがまだ先・まだ終わっていないと言うことば（「審議を終える見通し」「審議終了へ」「審議終了は来週」「審議が終わらない」「審議を終えていない」
 * 「審議未了の恐れ」「審議されず」「審議される見通し」「審議しきれず」「審議・採決へ」「審議を尽くすべき」「審議を経ずに」）と、審議の終わりごろ（「審議終盤」）、
 * 続いている審議（「審議している」「審議されている」）、「審議経過」は、まだその院にあると言っている
 */
const DONE_AFTER = [
  '[をがはも]?(?:終(?!盤|了へ|了せず|了[はの]|える(?:見通し|見込み|方針|予定)|わる(?:見通し|見込み|予定)|わらな|わらず|えられず|えてい|わってい)|経(?!過|ず)|完了(?!へ|は)|済|尽く(?!す|せ)|通過)',
  '未了(?!の(?:恐れ|おそれ|見通し))',
  'し(?!てい|ない|きれ|ておらず)',
  'され(?!てい|ず|ない|る)',
  '・(?!採決へ|可決へ)',
  '[、,](?:可決|修正|通過)',
  'の末',
  'を通じ',
  'を重ね',
  '後(?!半)',
  'を踏まえ',
  'の結果',
  'の過程',
  'で(?:修正|可決)',
  '中だった',
  '時間'
].join('|');

/** 院の名前のあとの、本会議か委員会の名前（「衆院本会議」「衆院厚生労働委員会」「衆院厚労委」）。院の名前・助詞・「選」「審議」「可決」「通過」は入らない */
const COMMITTEE = '(?:本会議|(?:(?!衆議院|参議院|衆院|参院|審議|可決|通過)[^、。\\s・でをがはしのもと選]){0,14}委(?:員会)?)';
/** 「で」と「審議」のあいだの、いつ（「衆院で来週審議入り」「衆院で18日審議入り」）と、審議の種類（「継続審議」「実質審議」「本格審議」「集中審議」） */
const WHEN = '(?:来週|今週|週明け|週内にも|あす|明日|きょう|今日|[0-9０-９]{1,2}日)?';
const KIND = '(?:継続|実質|本格|集中)?';
/** 見出しの形（「衆院審議入り」「衆院の審議日程」）で、その院の審議がいま続いていると言うことば（このあとに続くときだけ読む。「衆院審議で修正」のような、振り返る見出しは読まない） */
const CURRENT = '(?:入り|中(?!だった)|が?(?:続|始ま|紛糾|難航|本格化)|大詰め|日程|再開|終盤)';

/**
 * 法案がいまどちらの院にあるかを言うことば：議案の一覧の審議状況「衆議院で審議中」「参議院で審議中」「衆議院で閉会中審査」と、
 * 人が題に書く「参議院で審議入り」「衆院で審議入り」「衆議院での審議」「衆院本会議で審議入り」「衆院厚生労働委員会で審議」「衆院厚労委で審議入り」
 * 「衆院では審議が続く」「衆院で来週審議入り」「衆議院で継続審議に」「衆院で継続審査に」と、見出しの形「衆院審議入り」「衆院の審議日程」「衆院審議大詰め」
 * （院の名前は、略した「衆院」「参院」も読む）。
 * 院の名前が出てくるだけのことば（「衆議院を通過」「衆院で可決」「衆院選」「衆院解散で」）と、その院の審議が終わったと言うことば（DONE_AFTER）、
 * 振り返る見出し（「衆院審議で修正」「衆院の審議後」）は、いまある院を言っていないので、合わない
 */
const IN_HOUSE = new RegExp(
  `(衆議院|参議院|衆院|参院)(?:` +
    `(?:の?${COMMITTEE})?(?:での|では|でも|で)${WHEN}${KIND}審議(?!${DONE_AFTER})` +
    `|の?${COMMITTEE}?${KIND}審議(?=${CURRENT})` +
    `|での?(?:閉会中|継続)審査` +
    `)`,
  'g'
);
/** 略した院の名前と、その院 */
const SHORT_HOUSE: ReadonlyMap<string, string> = new Map([['衆院', '衆議院'], ['参院', '参議院']]);

/** 文が、法案がいまあると言っている院（IN_HOUSE。略した名前は「衆議院」「参議院」にする。言っていなければ空） */
function housesIn(text: string): string[] {
  return [...new Set([...text.matchAll(IN_HOUSE)].map(m => SHORT_HOUSE.get(m[1]!) ?? m[1]!))];
}

/** 法案の説明の文の、日付のある院の出来事（「11月6日（金）に衆議院で可決」「12月14日（月）に参議院で議決不要」と、曜日の無い前の書き方） */
const HOUSE_EVENT = new RegExp(`${JA_DAY}に(衆議院|参議院)で`, 'g');

/**
 * 法案が、もう出た院（議決した院）。収集システムが書いた説明（書き手の印 rules。sources/shugiin.ts の billSummary）の、日付のある院の出来事の院
 * （「内閣提出の法案です。2026年10月13日（火）に提出、11月6日（金）に衆議院で可決されました。いまは参議院で審議中です。」なら衆議院）。
 * AIが書き直した説明は、出来事を同じ形で書くとは限らないので読まない。
 * 経過のページは一覧より遅れて書かれることがある（一覧は「参議院で審議中」なのに、衆議院の議決がまだ説明に無い）ので、法案の段階の呼び名が、
 * 最初の院でないほうの院にあると言うなら、最初の院も、もう出た院に入れる。最初の院は、説明の最初の議決の院、それが無ければ法案の種類から
 * （参法は参議院、ほかは衆議院。参議院に先に出した閣法で、議決がまだ説明に無いものは、見分けられない）
 */
export function votedHouses(bill: UpdateItem): string[] {
  const voted = bill.enriched === 'rules' ? [...new Set([...bill.summary.matchAll(HOUSE_EVENT)].map(m => m[1]!))] : [];
  const first = voted[0] ?? (/^gian:san-/.test(bill.id) ? '参議院' : '衆議院');
  const [now, ...more] = bill.stage ? housesIn(bill.stage.label) : [];
  if (now !== undefined && !more.length && now !== first && !voted.includes(first)) voted.push(first);
  return voted;
}

/** 人が書いた動きの段階と、指している法案の実際の経過との関係（handGap）：前のまま（behind）・並んでいる（level）・先に進んでいる（ahead） */
export type HandGap = 'behind' | 'level' | 'ahead';

/**
 * 人が書いた動き（updates/curated.json）に書いた段階と、指している法案の実際の経過（live）との関係。段階は、並びによらない位置で比べる（stagePosition）。
 * voted は、法案がもう出た院（votedHouses。分からなければ渡さない）。
 * - 前のまま（behind）：
 *   法案の審議が止まった（撤回・否決など：derive/matters.ts の STOPPED）のに、人が書いた段階はそう言っていない（これを最初に見る）。
 *   人が書いた段階の位置が、法案の段階より手前。ただし、人が「成立」と書いた法案が公布されただけなら、並んでいるとする
 *   （成立したと言う題は、公布されても、まちがいにならない。人が書いた文と「何が変わる／だれに／いつから」を残す）。
 *   どちらも国会審議で、法案の段階の呼び名がいまある院を言い（「参議院で審議中」「衆議院で閉会中審査」）、人が書いた動きは、もう一方の院にあると言い、
 *   法案はもうその院を出た（votedHouses）。出た院が分からない（voted を渡さない）ときも、前のままとする。
 *   人が書いた動きの言う院は、段階の呼び名から読み、呼び名が院を言っていなければ、題から読む（「衆議院で審議」「参院で審議」「衆議院での審議」
 *   「…で閉会中審査」の形だけ：IN_HOUSE。「衆議院を通過」のように院の名前が出てくるだけの題は、数えない。両方の院を言う題も、
 *   法案のいまある院を言っているので、前のままとしない）
 * - 先に進んでいる（ahead）：人が書いた段階の位置が、法案の段階より後ろ（収集が遅れている。人が「施行」と書いた：収集システムは、施行を記録しない）。
 *   人が、審議が止まった（撤回など）と書いたのに、法案の集めた経過はまだ止まらずに国会審議にある（止まったことを、収集がまだ読んでいない。
 *   法案がもう成立・公布していれば、止まったと書いたのは前のことなので、段階の位置で比べる）。
 *   どちらも国会審議で、人が書いた動きの言う院（法案のいまある院でないほう）を、法案がまだ出ていない（最初の院の議決のすぐあと、
 *   集める前に、人が次の院のことを書いた。参議院で審議中の参法に、人が「衆議院で審議入り」と書いたのも、参議院の議決のあとのこと）
 * - 並んでいる（level）：ほか。同じ段階の中でことばだけがちがう（「国会審議」と「参議院で審議中」）のも、ここ
 */
export function handGap(hand: UpdateItem, live: Stage, voted?: readonly string[]): HandGap {
  return handRelation(hand, live, voted).gap;
}

/**
 * handGap の関係と、それを院で決め、人が書いた動きの言う院を題から読んだときの、その院（house。知らせの文で、段階の呼び名に添えて言う：handsBehind）
 */
function handRelation(hand: UpdateItem, live: Stage, voted: readonly string[] | undefined): { gap: HandGap; house?: string } {
  const label = hand.stage?.label ?? '';
  if (STOPPED.test(live.label) && !STOPPED.test(label)) return { gap: 'behind' };
  const handAt = stagePosition(hand.stage);
  const liveAt = stagePosition(live);
  // 人が、審議が止まったと書いた法案が、まだ国会で審議されている：止まったことを、収集がまだ読んでいない（先に進んでいる）。
  // 法案がもう成立・公布したなら、止まったと書いたのは前のこと（否決のあとに再可決された、など）なので、ふつうに段階の位置で比べる
  if (STOPPED.test(label) && !STOPPED.test(live.label) && liveAt <= 1) return { gap: 'ahead' };
  if (handAt > liveAt) return { gap: 'ahead' };
  if (handAt < liveAt) return { gap: handAt === 2 && liveAt === 3 ? 'level' : 'behind' };
  if (handAt !== 1) return { gap: 'level' };
  const [house, ...more] = housesIn(live.label);
  if (house === undefined || more.length) return { gap: 'level' };
  const inLabel = housesIn(label);
  const said = inLabel.length ? inLabel : housesIn(hand.title);
  if (!said.length || said.includes(house)) return { gap: 'level' };
  // 人が書いた動きの言う院（法案のいまある院でないほう）を、法案がもう出たか（その院で議決した）で、前のままか先に進んでいるかを決める
  const other = said[0]!;
  const gap: HandGap = !voted || voted.includes(other) ? 'behind' : 'ahead';
  return inLabel.length ? { gap } : { gap, house: other };
}

/** 人が書いた動きに書いた段階が、指している法案の実際の経過（live）より前のままか（handGap が behind） */
export function handBehind(hand: UpdateItem, live: Stage, voted?: readonly string[]): boolean {
  return handGap(hand, live, voted) === 'behind';
}

/** 前のままの写し（liveHand）から外す欄：人が、前の状態を前提に書いた・付けたもの（何が変わる／だれに／いつから、金額、締切、資料とそのポイント） */
const EARLIER_STATE_FIELDS = ['qa', 'amount', 'deadline', 'points', 'pointsChecked', 'docs', 'docsChecked'] as const;

/**
 * 法案の経過のページを指す人が書いた動きの写し（一覧に入れるもの。mergeUpdates と syncCurated）。人が書いた段階と、法案の実際の経過との関係
 * （handGap。法案がもう議決した院は、法案の説明から読む：votedHouses）で決める。
 * - 並んでいる：人が書いた文のまま、段階だけを法案の実際の経過に合わせる
 * - 先に進んでいる：人が書いたまま。段階も合わせない（法案の手前の段階を付けると、こんどは人が書いた題より段階が前になる。
 *   人が「撤回」と書いたのに「衆議院で審議中」を付ける、人が「参議院で審議入り」と書いたのに「衆議院で審議中」を付ける、なども同じ。
 *   収集が追いつけば、並ぶ。「施行」は収集システムが記録しないので、人が書いたままが正しい）
 * - 前のまま：人が書いた題・説明はその前の状態のことなので（「参議院で審議中」のまま成立した、など）、法案の集めた題・日付・説明・段階と、
 *   その書き手の印（enriched）を出す。ID・リンク・種類・分野・重要度は、人が書いたまま。前の状態を前提に書いた欄（EARLIER_STATE_FIELDS：
 *   「何が変わる／だれに／いつから」・金額・締切・資料・ポイント）は出さない。書き手の印が rules でも、この写しはAIで整えない（enrich.ts の enrichItems）。
 *   人が curated.json を書き直して追いつけば、人が書いた文に戻る
 * 法案の項目が無い・法案に段階が無いときは、人が書いたまま
 */
export function liveHand(hand: UpdateItem, bill: UpdateItem | undefined): UpdateItem {
  if (!bill?.stage) return hand;
  const gap = handGap(hand, bill.stage, votedHouses(bill));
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
  /**
   * 人が書いた段階の呼び名。前のままとしたのが、題の言う院（法案が、もう出た院）のためなら、その院を添える（「国会審議・衆議院」）。
   * 段階の呼び名は、法案の経過より前ではないので、そう言わないと、書き直すのが題だと分からない
   */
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
    if (!bill?.stage) return [];
    const r = handRelation(c, bill.stage, votedHouses(bill));
    if (r.gap !== 'behind') return [];
    const own = c.stage?.label ?? '（段階なし）';
    return [{ id: c.id, title: c.title, own: r.house ? `${own}・${r.house}` : own, live: bill.stage.label, bill: bill.id }];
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
  const url = billPageOf(hand);
  return url ? byUrl.get(url) : undefined;
}

/**
 * 人が書いた動きが法案そのものを書いたものなら、その法案の経過のページ（最初のリンクが議案の経過のページ：BILL_PAGE_RE）。ほかは undefined。
 * 一覧から隠す法案（mergeUpdates の shadowed）も、写しを合わせる法案（billOfHand）も、案件の一覧で法案の案件に加える動き（derive/matters.ts の
 * buildMatters）も、これで選ぶ（選び方がちがうと、隠した法案が、どの写しにも案件の動きにも結ばれず、一覧のどの行からもたどれなくなる）
 */
export function billPageOf(hand: UpdateItem): string | undefined {
  const url = hand.links[0]?.url;
  return url && BILL_PAGE_RE.test(url) ? url : undefined;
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
    const next: UpdateItem = bill?.stage ? liveHand(c, bill) : old?.stage && billPageOf(c) ? { ...c, stage: old.stage } : c;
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
 * 出来事の段階の番号も、法案のいまの段階の並び（提出した者の種類と、法律か税か：billStepsOf）の上に、文から置き直す（案件 matters.json と同じ番号にする。
 * 前の並び（閣議決定のある並び）のまま記録した議員の法案の出来事は、国会審議が3番めから1番めになる）。法律か税かは、記録に残した項目、
 * 一覧（updates/latest.json）、月ごとの保管用ファイルの、同じ id の項目から読む（どれにも無い法案は、番号を置き直さない）。
 * 記録のほかの欄（いまの状態・項目）には触らない。write が false のときは書き出さず、変わる議案の id を返すだけ
 */
export function reclassifyBillEvents(dataDir: string, write: boolean): string[] {
  const file = join(dataDir, 'state/gian.json');
  const gian = readJson<CollectorState['gian']>(file, {});
  const types = new Map<string, string>();
  for (const i of [...readArchive(dataDir), ...readJson<UpdatesFile>(join(dataDir, 'updates/latest.json'), { generatedAt: '', items: [] }).items]) if (i.sourceId === 'shugiin') types.set(i.id, i.type);
  const changed: string[] = [];
  const next = Object.fromEntries(Object.entries(gian).map(([id, g]) => {
    const type = g.item?.type ?? types.get(id);
    const events = g.events ? billEventsAgain(g.events, g.status, (type && billStepsOf(id, type)) || undefined) : undefined;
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

/** いまの規則では一覧に載せない項目（REDERIVE が null を返したもの）を、保管用に残す姿。情報源ごと。ここに無い情報源の項目は、そのまま残す */
const KEPT: Record<string, (item: UpdateItem) => UpdateItem> = { jgrants: shutGrantItem };

/**
 * 月ごとの保管用ファイルの項目にも、いまの規則を当て直す（reclassify コマンド。通信はしない）。
 * 一覧から外れた項目も、規則を直したあとの分類にそろえる（前の規則の誤った段階を、保管用に残さない）。
 * いまの規則では一覧に載せない項目（reclassify の removed）も、保管用からは外さず、KEPT の姿にして残す（前の決まりの「公募中」を残さない）。
 * grants は、補助金の一覧のいまの姿。一覧に残っている窓口の項目は、締切などをそれにそろえる（一覧から消えた窓口の項目は、最後の姿のまま）。
 * 公式の説明は毎日少しずつ読むので、集めたとき（collect）にも、only: 'jgrants' で、補助金の項目だけに当てる。
 * write が false のときは書き出さず、変わる項目を、前と後の姿で返すだけ（コマンドは、変わった欄の名前を言う：itemChanges）。
 * ファイルの作成日時（generatedAt）は進めない。
 */
export function reclassifyArchive(dataDir: string, defs: Map<string, ClassifyDef>, write: boolean, opts: { grants?: GrantsById; only?: string } = {}): ItemChange[] {
  const changed: ItemChange[] = [];
  for (const file of archiveFiles(dataDir)) {
    const data = readJson<UpdatesFile>(file, { generatedAt: '', items: [] });
    // 同じ件の知らせのリンクは、一覧（latest.json）の全体で決めたものを、書き出した姿のまま残す（月の中だけでは、相手が別の月にいることがある）
    const r = reclassify(opts.only ? data.items.filter(i => i.sourceId === opts.only) : data.items, defs, { twins: false, grants: opts.grants });
    const kept = r.removed.flatMap(i => {
      const k = KEPT[i.sourceId]?.(i) ?? i;
      return JSON.stringify(k) === JSON.stringify(i) ? [] : [k];
    });
    const next = new Map([...r.changed, ...kept].map(i => [i.id, i] as const));
    if (!next.size) continue;
    changed.push(...data.items.flatMap(before => (next.has(before.id) ? [{ before, after: next.get(before.id)! }] : [])));
    if (!write) continue;
    writeJson(file, { generatedAt: data.generatedAt, items: data.items.map(i => next.get(i.id) ?? i) } satisfies UpdatesFile);
  }
  return changed;
}

/**
 * 保管用ファイルから、一覧を作り直す。残す期間や件数の決まりを変えたあとに使う（通信はしない）。
 * いまの一覧にある項目はそのまま生かし、一覧から外れていた項目を、いまの決まりで入れ直す。
 * latest には、人が書いた動きの陰の法案（議案の記録 state/gian.json の項目。保管用ファイルには無い）も入れる（collect と同じ。
 * 入れないと、人が書いた動きの写しが法案を見失う：cli.ts の rebuildLatest）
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
