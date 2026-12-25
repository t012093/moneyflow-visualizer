/**
 * 「このサイトについて」の決まりごと（画面を持たない部分）。
 *   ・節の id（#about/<節の id> で、その節へ移る。ほかの画面からも、この id でリンクする）
 *   ・情報源の記録のまとめ（数・取れなかったもの・定例の発表しか届いていないもの・最後に取れた日時）。ホームの「データの新しさ」も、同じまとめ（collectionStatus）から書く
 *   ・出典と利用の条件の文（リポジトリの文書とデータの source から写したもの。思い出して書かない）
 */
import files from '../data/files.json';
import type { MissingFile } from '../data/load.ts';
import type { RunReport, SourceStatus, UpdateItem } from '../types.ts';
import { collectedText, daysBetween, jstDayOf } from './dates.ts';
import { entryValueOf, withEntryValue } from './entryState.ts';
import { pieces } from './format.ts';

/* ---------- 節 ---------- */

export const ABOUT_SECTIONS = [
  { id: 'about-sources', title: '数字と情報の出どころ' },
  { id: 'about-credits', title: '出典と利用の条件' },
  { id: 'about-rules', title: '規則で作るもの、AIが作るもの' },
  { id: 'about-limits', title: 'できないこと' },
  { id: 'about-privacy', title: '設定とプライバシー' },
  { id: 'about-apply', title: '申請は、本人が行います' }
] as const;

export type AboutSectionId = (typeof ABOUT_SECTIONS)[number]['id'];

/** 申請を本人が行う理由（LAW_NOTE）の節。申請の準備の画面は #about/about-apply でここへリンクする */
export const LAW_SECTION_ID: AboutSectionId = 'about-apply';

/** #about/<arg> の arg が、この画面の節を指していれば、その id。ほかは null */
export function aboutSectionOf(arg: string): AboutSectionId | null {
  const id = arg.trim();
  return ABOUT_SECTIONS.find(s => s.id === id)?.id ?? null;
}

/**
 * 開いている本文（たたんだ説明）の名前を、履歴の項目（history.state）に書いておく名前。
 * 「戻る」・読み込み直しで、離れたときと同じ文が同じ高さに見えるように（components/Folds.tsx の useFoldMemory）。state のほかの値は消さない
 */
const OPEN_FOLDS = 'abOpen';

/** 履歴の項目の state に、開いている本文の名前を書き足したもの */
export const withOpenFolds = (state: unknown, names: readonly string[]): Record<string, unknown> => withEntryValue(state, OPEN_FOLDS, [...names]);

/** 書いてある本文の名前。書いていない（はじめて来た）・形がちがうときは null */
export function openFoldsOf(state: unknown): string[] | null {
  const names = entryValueOf(state, OPEN_FOLDS);
  return Array.isArray(names) && names.every((n): n is string => typeof n === 'string') ? names : null;
}

/* ---------- 情報源の記録 ---------- */

/** 続けて失敗している回数の書き方。2回以上のときだけ（1回だけの失敗には、回数を出さない） */
export const failStreak = (s: Pick<SourceStatus, 'failures'>): string | null =>
  s.failures != null && s.failures > 1 ? `${s.failures.toLocaleString('ja-JP')}回つづけて失敗` : null;

/**
 * 集められなかったわけを、ふつうのことばで。記録の error（応答の番号、英語のエラー、住所の入った文）は、そのまま見せない。
 * 分からないものは、分からないと言う
 */
export function failReason(s: Pick<SourceStatus, 'error'>): string {
  const e = s.error ?? '';
  const code = Number(/^HTTP (\d{3})/.exec(e)?.[1] ?? 0);
  if ([401, 403, 429].includes(code)) return '相手のサイトが、自動での取得を受け付けませんでした';
  if (code === 404 || code === 410) return 'いつものページが見つかりませんでした';
  if (code >= 500) return '相手のサイトが、応えられない状態でした';
  if (/作りが変わった|形が変わった|読み取れませんでした|として読めま/.test(e)) return '相手のページの作りが変わったらしく、読み取れませんでした';
  if (/時間切れ|timeout|timed out/i.test(e)) return '時間までに、返事がありませんでした';
  if (e.startsWith('取得できませんでした')) return '相手のサイトにつながりませんでした';
  return 'わけは、収集の記録からは分かりません';
}

/** 人が手で取り込む情報源か（収集の記録の refresh が manual。毎週の自動実行では取りに行かない） */
export const isManual = (s: Pick<SourceStatus, 'refresh'>): boolean => s.refresh === 'manual';

/**
 * 情報源のいま。ok：取れた／failed：直近の1回だけ失敗／failing：続けて失敗している／
 * manual：人が手で取り込むもの（取れた・失敗の代わりに、最後に取り込んだ日を出す。失敗とは数えない）／
 * routine：取れてはいるが、定例の発表しか届いていない（routineOnlyIds に入っている。取れたとは言わない。失敗とも数えない）
 */
export function sourceState(s: Pick<SourceStatus, 'ok' | 'failures' | 'refresh'>, routineOnly = false): 'ok' | 'failed' | 'failing' | 'manual' | 'routine' {
  if (isManual(s)) return 'manual';
  if (s.ok) return routineOnly ? 'routine' : 'ok';
  return s.failures != null && s.failures > 1 ? 'failing' : 'failed';
}

/** 定例の発表しか届いていないかを見る日数（収集のまとめの注意と同じ。collector/src/store.ts の ROUTINE_ONLY_DAYS） */
export const ROUTINE_ONLY_DAYS = 14;

/**
 * 定例の発表しか届いていない情報源の id。収集の記録（runs/latest.json）で取れた（手で取り込むものでない）情報源のうち、
 * 一覧（updates/latest.json）の項目で、日付が記録の開始の日（日本時間）までの直近14日のものが1件以上あり、
 * そのどれもが定例の発表（人事・入札・会見など）であるもの。人が書いた動きは数えない。
 * 定例の発表だけを届けると登録した情報源（収集の記録の routine。大臣会見のフィードなど）は、そのとおりなので入れない。
 * 収集のまとめの注意（collector/src/store.ts の routineOnlyStatuses）と同じ一覧から、同じ決まりで決める。
 * 情報源ごとの表の結果（sourceState）と、まとめの一言は、どちらもこれから書く
 */
export function routineOnlyIds(
  report: Pick<RunReport, 'startedAt' | 'sources'> | null | undefined,
  items: readonly Pick<UpdateItem, 'sourceId' | 'date' | 'noise'>[]
): Set<string> {
  const day = jstDayOf(report?.startedAt);
  if (!report || !day) return new Set();
  const allRoutine = new Map<string, boolean>();
  for (const i of items) {
    const n = daysBetween(i.date, day);
    if (n == null || n > ROUTINE_ONLY_DAYS - 1 || i.sourceId === 'curated') continue;
    allRoutine.set(i.sourceId, (allRoutine.get(i.sourceId) ?? true) && !!i.noise);
  }
  return new Set(report.sources.filter(s => s.ok && !isManual(s) && !s.routine && allRoutine.get(s.id)).map(s => s.id));
}

/** まとめの一言：「1つは、定例の発表しか届いていません」。なければ null */
export const routineNote = (n: number): string | null => (n > 0 ? `${pieces(n)}は、定例の発表しか届いていません` : null);

/**
 * 手で取り込む情報源の一言：「手で更新 ・ 最後に取り込んだのは 12月3日（木）5:33（15日前）」（日時は、集めた日時と同じ形：lib/dates.ts の collectedText）。
 * 日時が分からなければ「手で更新」
 */
export function manualText(s: Pick<SourceStatus, 'lastOk' | 'checkedAt' | 'ok'>, today: string): string {
  const at = collectedText(s.lastOk ?? (s.ok ? s.checkedAt : undefined), today);
  return at ? `手で更新 ・ 最後に取り込んだのは ${at}` : '手で更新';
}

/** いちばん新しい日時（ISO の文字列どうしをくらべる）。なければ null */
export function latestIso(values: readonly (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const v of values) {
    const ms = v ? Date.parse(v) : NaN;
    if (Number.isFinite(ms) && ms > bestMs) {
      best = v ?? null;
      bestMs = ms;
    }
  }
  return best;
}

export interface SourceOverview {
  /** 情報源の数 */
  sources: number;
  /** 直近の記録で取れなかった情報源の数（手で取り込む情報源は、数えない） */
  failing: number;
  /** 取り方ごとの数 */
  kinds: Record<SourceStatus['kind'], number>;
  /** 最後に取れた日時（どの情報源でも、いちばん新しいもの） */
  lastOk: string | null;
}

/** いくつかの収集の記録（runs/latest.json と runs/datasets.json）の情報源を、まとめて数える。同じ id は1つに数える */
export function sourceOverview(lists: readonly (readonly SourceStatus[] | null | undefined)[]): SourceOverview {
  const seen = new Map<string, SourceStatus>();
  for (const list of lists) for (const s of list ?? []) if (!seen.has(s.id)) seen.set(s.id, s);
  const all = [...seen.values()];
  const kinds: Record<SourceStatus['kind'], number> = { rss: 0, html: 0, api: 0, file: 0 };
  for (const s of all) kinds[s.kind]++;
  return {
    sources: all.length,
    failing: all.filter(s => !s.ok && !isManual(s)).length,
    kinds,
    lastOk: latestIso(all.map(s => (s.ok ? (s.checkedAt ?? s.lastOk) : s.lastOk)))
  };
}

/* ---------- 収集の記録：情報源の数と、いつ集めたか（ホームの一行と、このページで同じものを使う） ---------- */

/** 記録の読み込みの状態。absent：ファイルは読めたが、記録がまだ無い／failed：読めなかった */
export type RecordState = 'loading' | 'ready' | 'absent' | 'failed';

export interface RunRecord {
  state: RecordState;
  /** 読めた記録（state が ready のときだけ） */
  report: RunReport | null;
}

/** 収集の記録は2つ：政策の動きと補助金（runs/latest.json。毎日）と、大きなデータ（runs/datasets.json。毎週と手で） */
export const COLLECTION_GROUPS = [
  { key: 'updates', label: '政策の動き・補助金' },
  { key: 'datasets', label: '事業・データの目録' }
] as const;

export type CollectionKey = (typeof COLLECTION_GROUPS)[number]['key'];

export interface CollectionGroup {
  key: CollectionKey;
  label: string;
  state: RecordState;
  /** この記録の情報源の数（読めていなければ 0） */
  sources: number;
  /** 直近の記録で取れなかった情報源の数 */
  failing: number;
  /**
   * この記録のデータを、いつまでに集めたと言える日時（ISO。groupAsOf）：直近の記録で取れた情報源（と、手で取り込む情報源）の、
   * 取れた日時のうち、いちばん古いもの。どれからも取れていなければ null
   */
  lastOk: string | null;
}

/**
 * 記録の一行に書く日時（ISO）：直近の記録で取れた情報源の、取れた日時（手で取り込む情報源は、取れた・失敗にかかわらず、最後に取り込んだ日時）の
 * うち、いちばん古いもの。
 * 1つの記録に、取り込んだ日のちがう情報源があっても（事業と支出先は手で12月3日、データの目録は12月14日）、新しいほうの日で記録の全体を
 * 新しく見せない。取れなかった情報源は、一行の「（Nつは取れませんでした）」で言う（その最後に取れた日時は、情報源ごとの表）。
 * 取れた情報源が無ければ、取れなかった情報源の最後に取れた日時のうち、いちばん新しいもの。どれも無ければ null
 */
export function groupAsOf(sources: readonly SourceStatus[]): string | null {
  // 手で取り込む情報源は、取れた・失敗にかかわらず、最後に取り込んだ日時（manualText と同じ）のデータを載せている
  const read = sources.filter(s => s.ok || isManual(s)).map(s => (isManual(s) ? (s.lastOk ?? (s.ok ? s.checkedAt : undefined)) : (s.checkedAt ?? s.lastOk)));
  return oldestIso(read) ?? latestIso(sources.map(s => s.lastOk));
}

/** いちばん古い日時（ISO の文字列どうしをくらべる。読めない日時は数えない）。なければ null */
export function oldestIso(values: readonly (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = Infinity;
  for (const v of values) {
    const ms = v ? Date.parse(v) : NaN;
    if (Number.isFinite(ms) && ms < bestMs) {
      best = v ?? null;
      bestMs = ms;
    }
  }
  return best;
}

export interface CollectionStatus {
  groups: CollectionGroup[];
  /** 読めた記録の情報源の数（同じ id は1つ）。読めていない記録の分は入っていない（unread を見る） */
  sources: number;
  failing: number;
  kinds: Record<SourceStatus['kind'], number>;
  /** 読み込み中の記録がある（数は、まだ決まっていない） */
  loading: boolean;
  /** 読めなかった・まだない記録 */
  unread: CollectionGroup[];
}

/** 2つの収集の記録から、情報源の数・取れなかった数・記録ごとの最後に取れた日時を出す */
export function collectionStatus(updates: RunRecord, datasets: RunRecord): CollectionStatus {
  const records: Record<CollectionKey, RunRecord> = { updates, datasets };
  const groups = COLLECTION_GROUPS.map(({ key, label }): CollectionGroup => {
    const r = records[key];
    const list = r.state === 'ready' ? (r.report?.sources ?? []) : [];
    const o = sourceOverview([list]);
    return { key, label, state: r.state === 'ready' && !r.report ? 'failed' : r.state, sources: o.sources, failing: o.failing, lastOk: groupAsOf(list) };
  });
  const all = sourceOverview(COLLECTION_GROUPS.map(({ key }) => (records[key].state === 'ready' ? records[key].report?.sources : null)));
  return {
    groups,
    sources: all.sources,
    failing: all.failing,
    kinds: all.kinds,
    loading: groups.some(g => g.state === 'loading'),
    unread: groups.filter(g => g.state === 'absent' || g.state === 'failed')
  };
}

/**
 * 記録ごとの一行（ホームの「データの新しさ」と、このページのまとめ）。
 * 「11月25日（水）7:38（8日前） ・ 21の情報源」（日時は lib/dates.ts の collectedText）。取れなかった情報源があれば「（2つは取れませんでした）」。
 * 読めなかった記録は、読めなかったと言う（数は出さない。0 とは言わない）
 */
export function groupLine(g: CollectionGroup, today: string): string {
  if (g.state === 'loading') return '読み込んでいます';
  if (g.state === 'absent') return '収集の記録は、まだありません';
  if (g.state === 'failed') return '収集の記録を読み込めませんでした';
  if (!g.sources) return '収集の記録は、まだありません';
  const at = collectedText(g.lastOk, today);
  const fail = g.failing ? `（${pieces(g.failing)}は取れませんでした）` : '';
  return at ? `${at} ・ ${g.sources}の情報源${fail}` : `${g.sources}の情報源から、まだ取れていません`;
}

/** Jグランツの、人が読むページ（情報源の URL は機械が読む窓口なので、人には こちらを案内する） */
export const JGRANTS_PORTAL = 'https://www.jgrants-portal.go.jp/';

/** 情報源の名前。機械向けの言い方（「公開API」）を含む名前だけ、ふつうのことばにする */
export function sourceName(s: Pick<SourceStatus, 'id' | 'name'>): string {
  if (s.id === 'jgrants') return 'Jグランツ（補助金の一覧）';
  return s.name;
}

/** 新着の配信のファイル（.rss .rdf .xml .atom）か、機械が読む窓口（/api/ の下）の URL か */
const MACHINE_URL = /\.(rss|rdf|xml|atom)$|\/api\//i;

/**
 * 人が開いて読めるページ。新着の配信のファイルや、機械が読む窓口の URL は、そのサイトのトップページにする
 * （開いても読める形ではないため）。https でなければ null
 */
export function humanPage(url: string, machine = false): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  return machine || MACHINE_URL.test(u.pathname) ? `${u.origin}/` : url;
}

/** 情報源の、人が読むページ。新着の配信（RSS）と機械が読む窓口は、そのサイトのトップページにする */
export function sourcePage(s: Pick<SourceStatus, 'id' | 'kind' | 'url'>): string | null {
  if (s.id === 'jgrants') return JGRANTS_PORTAL;
  return humanPage(s.url, s.kind === 'rss' || s.kind === 'api');
}

/** 資料の名前の中の「（ＲＳＳ）」を、ふつうのことばにする（予算のデータの出典の名前に入っている） */
export const plainCiteName = (name: string): string => name.replace(/[（(]\s*(ＲＳＳ|RSS)\s*[）)]/g, '（新着の配信）');

/* ---------- 起動のときに読むデータの、ふつうの名前（ファイルの名前と応答の番号は、見に来た人には出さない） ---------- */

type DataKey = keyof typeof files;

/** データ（src/data/files.json の1つずつ）の、画面での呼び名 */
export const DATA_NAMES: Readonly<Record<DataKey, string>> = {
  budget: '予算の数字',
  updates: '政策の動き',
  programs: '制度の一覧',
  briefing: '動きのまとめ',
  calendar: '締切と予定',
  jgrants: '受付中の補助金',
  run: '収集の記録',
  matters: '法案と予算の案件'
};

/** ファイルの置き場所（data/ の下の path）から、画面での呼び名 */
export function dataName(path: string): string {
  const key = (Object.keys(files) as DataKey[]).find(k => files[k] === path);
  return key ? DATA_NAMES[key] : 'データの一部';
}

/**
 * 読めなかったデータの一言：「収集の記録（読み込めませんでした）」。置かれていないものも、見に来た人には同じ
 */
export function missingText(m: Pick<MissingFile, 'path'>): string {
  return `${dataName(m.path)}（読み込めませんでした）`;
}

/* ---------- 出典と利用の条件 ---------- */

export interface DataCredit {
  /** データの source.name と同じ */
  name: string;
  /** データの source.url と同じ */
  url: string;
  /** データの source.license と同じ */
  license: string;
  /** 出典の書き方（yukue/docs/datasets.md の「出典と利用の条件」から写したもの） */
  credit: string;
  /** このサイトで、どう加工しているか（同じところから写したもの。「CSV」だけは、ふつうのことば「ダウンロードした表」にしている。ちがいがそれだけかは、about.test.ts が見る） */
  processed: string;
  /** 文の出どころ（報告と点検のため） */
  origin: string;
}

/**
 * 公共データ利用規約で使っているデータの出典。文は yukue/docs/datasets.md の「出典と利用の条件」、
 * 名前・URL・規約の名前は、それぞれのデータの source（rs/index.json、catalog/datasets.json）と同じ（テストで確かめる）。
 */
export const DATA_CREDITS: readonly DataCredit[] = [
  {
    name: '行政事業レビュー見える化サイト',
    url: 'https://rssystem.go.jp',
    license: '公共データ利用規約（第1.0版）',
    credit: '出典：行政事業レビュー見える化サイト（https://rssystem.go.jp）',
    processed: 'ダウンロードした表の数字を事業ごと・府省庁ごと・主要経費ごと・法人ごとに集計し、文を切り詰めるなど、加工しています',
    origin: 'yukue/docs/datasets.md:128,130; yukue/data/rs/index.json source'
  },
  {
    name: 'e-Govデータポータル',
    url: 'https://data.e-gov.go.jp',
    license: '公共データ利用規約（第1.0版）',
    credit: '出典：e-Govデータポータル（https://data.e-gov.go.jp）',
    processed: 'データセットの情報から一部の項目を抜き出し、形式の書き方をそろえるなど、加工しています',
    origin: 'yukue/docs/datasets.md:128,131; yukue/data/catalog/datasets.json source'
  }
];

/** 2つのデータを使うときの決まり（yukue/docs/datasets.md:128） */
export const DATA_CREDIT_RULE = '画面やデータを使うときは、出典と、加工していることを示してください。';

/* ---------- 政策の動きを集めているサイトの、利用の条件 ---------- */

/** 公共データ利用規約（第1.0版）の本文のページ（デジタル庁）。名前は DATA_CREDITS の license と同じ */
export const PUBLIC_DATA_LICENSE = { name: '公共データ利用規約（第1.0版）', url: 'https://www.digital.go.jp/resources/open_data/public_data_license_v1.0' } as const;

export interface SiteTerms {
  /** 収集システムの情報源のID（runs/latest.json の sources）。1つのサイトから、いくつかの情報源を集めていることがある */
  ids: readonly string[];
  /** 画面に出す名前（サイトの持ち主） */
  name: string;
  /** そのサイトが、利用の条件を書いているページ */
  url: string;
}

/**
 * 公共データ利用規約（第1.0版）を使っている、政策の動きの集め先。名前とページは yukue/docs/data-terms.md の表と同じ
 * （それぞれのサイトのページを読んで確かめたもの。思い出して書かない。情報源を足したら、ここと文書に足す：どちらも、テストで確かめる）
 */
export const NEWS_TERMS: readonly SiteTerms[] = [
  { ids: ['kantei', 'kakugi'], name: '首相官邸', url: 'https://www.kantei.go.jp/jp/terms.html' },
  { ids: ['cao'], name: '内閣府', url: 'https://www.cao.go.jp/notice/rule.html' },
  { ids: ['digital'], name: 'デジタル庁', url: 'https://www.digital.go.jp/copyright-policy' },
  { ids: ['soumu'], name: '総務省', url: 'https://www.soumu.go.jp/menu_kyotsuu/policy/tyosaku.html' },
  { ids: ['moj'], name: '法務省', url: 'https://www.moj.go.jp/hisho06_00280.html' },
  { ids: ['mof'], name: '財務省', url: 'https://www.mof.go.jp/about_mof/notice/index.html' },
  { ids: ['nta'], name: '国税庁', url: 'https://www.nta.go.jp/chuijiko/copy.htm' },
  { ids: ['mext'], name: '文部科学省', url: 'https://www.mext.go.jp/b_menu/1351168.htm' },
  { ids: ['mhlw'], name: '厚生労働省', url: 'https://www.mhlw.go.jp/chosakuken/index.html' },
  { ids: ['maff'], name: '農林水産省', url: 'https://www.maff.go.jp/j/use/link.html' },
  { ids: ['mlit', 'mlitpress'], name: '国土交通省', url: 'https://www.mlit.go.jp/link.html' },
  { ids: ['env'], name: '環境省', url: 'https://www.env.go.jp/mail.html' },
  { ids: ['mod'], name: '防衛省', url: 'https://www.mod.go.jp/j/info/contents.html' },
  { ids: ['fsa'], name: '金融庁', url: 'https://www.fsa.go.jp/rules/index.html' },
  { ids: ['caa'], name: '消費者庁', url: 'https://www.caa.go.jp/terms_of_use/' },
  { ids: ['cfa'], name: 'こども家庭庁', url: 'https://www.cfa.go.jp/copyright-policy' },
  { ids: ['jbaudit'], name: '会計検査院', url: 'https://www.jbaudit.go.jp/general/term.html' },
  { ids: ['pubcomment'], name: 'e-Govパブリック・コメント', url: 'https://public-comment.e-gov.go.jp/contents/terms' }
];

/** 国会の議案の集め先（衆議院ホームページ）。公共データ利用規約ではなく、自分の決まりを持つ */
export const DIET_TERMS: SiteTerms = { ids: ['shugiin'], name: '衆議院ホームページ', url: 'https://www.shugiin.go.jp/internet/itdb_annai.nsf/html/statics/link.html' };

/**
 * 集めたものを、このサイトでどう加工しているか。どれも yukue/docs/data-terms.md と同じ文（テストで確かめる）。
 * 公共データ利用規約は、編集・加工したことと、だれがしたかを書くように求めている
 */
export const NEWS_PROCESSED = '発表の題・日付・リンクを取り込み、種類・分野・段階・要約を付けるなど、加工しています';
export const DIET_PROCESSED = '法案の名前と審議の経過を読み取り、説明の文は、このサイトで書いています';
export const GRANTS_PROCESSED = '補助金の名前・上限額・締切などを取り込み、書き方をそろえるなど、加工しています';

/* ---------- 書体 ---------- */

export interface FontCredit {
  name: string;
  /** 書体の LICENSE の1行目の著作権の表示 */
  copyright: string;
  /** npm のパッケージの名前（package-lock.json に、使う条件が OFL-1.1 と記録されている） */
  pkg: string;
}

/**
 * このサイトから配っている書体（src/fonts.ts）。名前・著作権の表示・パッケージは、yukue/web/README.md の「書体」の表と同じ
 * （表は、各パッケージの LICENSE の1行目と package-lock.json から写したもの。テストで、表と package-lock.json の両方と照らし合わせる）。
 */
export const FONT_CREDITS: readonly FontCredit[] = [
  { name: 'Zen Kaku Gothic New', copyright: 'Copyright 2022 The Zen Project Authors', pkg: '@fontsource/zen-kaku-gothic-new' },
  { name: 'Outfit', copyright: 'Copyright 2021 The Outfit Project Authors', pkg: '@fontsource/outfit' }
];

/** 使う条件。リンク先は、各 LICENSE に書かれた案内の場所（http://scripts.sil.org/OFL）の https（README の「書体」） */
export const FONT_LICENSE = { name: 'SIL Open Font License 1.1', url: 'https://scripts.sil.org/OFL' } as const;

/**
 * 文を文節の切れ目で折るための表（src/lib/phrase/model.json）。名前・著作権の表示・使う条件は、src/lib/phrase/README.md と
 * LICENSE-budoux.txt と同じ（条件の全文は、サイトといっしょに配る：components/about/Credits.tsx）
 */
export const PHRASE_CREDIT = { name: 'BudouX', copyright: 'Copyright 2021 Google LLC', license: 'Apache License 2.0', url: 'https://github.com/google/budoux' } as const;
