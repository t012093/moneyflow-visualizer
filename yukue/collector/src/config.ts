import { fileURLToPath } from 'node:url';

/** 環境変数を読む。空の文字列（CIで未設定の変数を渡したときなど）は、未設定として扱う。 */
export function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

/** 設定（環境変数）のまちがい。プログラムの不具合ではないので、cli.ts は、どこで止まったかの跡を出さずに、わけだけを言って止める */
export class SettingError extends Error {}

/** 数として使えない設定のわけ。ここ（読み込んだとき）では止めず、取りに行くとき（userAgent）に言って止める */
const badNumbers: string[] = [];

function num(name: string, fallback: number, min: number): number {
  const raw = env(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= min) return n;
  badNumbers.push(`${name} は、${min} 以上の数を半角で指定してください（いまの値：${raw.replace(/\s+/g, ' ').slice(0, 20)}）`);
  return fallback;
}

/** 書き出し先（yukue/data）。テストや試し実行では YUKUE_DATA_DIR で差し替える。 */
export const DATA_DIR = env('YUKUE_DATA_DIR') ?? fileURLToPath(new URL('../../data/', import.meta.url));

/**
 * 相手のサーバーに名乗る名前。本番で動かすときは、連絡先のページの URL を YUKUE_CONTACT_URL に入れる
 * （「yukue-collector/0.1 (+https://example.org/contact)」と名乗る。画面の「このサイトについて」の連絡先と同じ設定）。
 * 名乗りの全体を決めたいときは YUKUE_USER_AGENT に入れる（そのまま使う）。
 * 連絡先が https の URL でなければ、そのまま名乗らずに止める（値は出さない）。
 */
export function userAgentOf(custom?: string, contact?: string): string {
  if (custom) return custom;
  if (!contact) return 'yukue-collector/0.1 (public-data aggregator)';
  let url: URL | null = null;
  try { url = new URL(contact); } catch { /* URL として読めない */ }
  if (!url || url.protocol !== 'https:' || url.username || url.password) throw new SettingError('YUKUE_CONTACT_URL は、連絡先のページの https の URL で指定してください');
  return `yukue-collector/0.1 (+${url.href})`;
}
/** 名乗る名前。取りに行くときに読む。使えない設定（連絡先・数）があれば、ここで止める（取りに行かないコマンドは止めない） */
export function userAgent(): string {
  if (badNumbers.length) throw new SettingError(badNumbers.join('。'));
  return userAgentOf(env('YUKUE_USER_AGENT'), env('YUKUE_CONTACT_URL'));
}

/**
 * 同じホストへの取得の間隔（ミリ秒）。robots.txt の Crawl-delay のほうが長ければ、そちらに従う。
 * 設定のまちがいで相手に負担をかけないよう、0.5秒より短くはできない。
 */
export const MIN_INTERVAL_MS = num('YUKUE_MIN_INTERVAL_MS', 1500, 500);
export const TIMEOUT_MS = num('YUKUE_TIMEOUT_MS', 30_000, 1000);
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

/**
 * updates/latest.json に残す件数と日数。古いものは月ごとの archive に残る。
 * 重要なものほど長く残す。定型の発表（人事、入札、会議資料の掲載など）は数が多いので、1週間で一覧から外す。
 */
export const LATEST_LIMIT = 600;
/** 重要度50以上 */
export const KEEP_DAYS = 60;
/** 重要度40〜49 */
export const KEEP_DAYS_MID = 45;
/** 重要度40未満 */
export const KEEP_DAYS_LOW = 21;
export const KEEP_DAYS_NOISE = 7;

/** フィード1本から1回に取り込む件数の上限。 */
export const FEED_ENTRY_LIMIT = 80;

/**
 * Jグランツの公式の説明（公開APIの、1件ずつの記録）を読む段。1回の実行で読む件数の上限（0で止める）。
 * 続けて100件ほど取りに行くと断られる（429）ので、1日に何回か、少しずつ読む
 */
export const GRANT_READ_LIMIT = num('YUKUE_GRANT_READ_LIMIT', 10, 0);

/** AIによる整形（任意）。1回の実行で整える件数の上限と、使うモデル。 */
export const ENRICH_LIMIT = num('YUKUE_ENRICH_LIMIT', 25, 0);
export const ENRICH_MODEL = env('YUKUE_MODEL') ?? 'claude-opus-5-5';

/**
 * 発表ページに付いた資料（PDF・Excel など）を集める段。1回の実行で読む発表ページの数の上限（0で止める）。
 * 対象は、定型でなく、重要度が ATTACH_MIN_IMPORTANCE 以上の、フィードと新着ページから集めた項目。
 */
export const ATTACH_LIMIT = num('YUKUE_ATTACH_LIMIT', 30, 0);
export const ATTACH_MIN_IMPORTANCE = 45;
/** 1つの発表から残す資料の数 */
export const DOCS_PER_ITEM = 12;

/**
 * 資料からポイントを作る段（AI、ANTHROPIC_API_KEY があるときだけ）。1回の実行で読む資料の数の上限（0で止める）。
 * 対象は、資料があり、重要度が POINTS_MIN_IMPORTANCE 以上の項目。
 */
export const POINTS_LIMIT = num('YUKUE_POINTS_LIMIT', 5, 0);
export const POINTS_MIN_IMPORTANCE = 60;
/** 読み込むPDFの大きさの上限（バイト） */
export const PDF_MAX_BYTES = 20 * 1024 * 1024;

/** 案件の「まだ決まっていないこと」をAIに尋ねる、1回の実行あたりの案件の数の上限 */
export const OPEN_POINTS_LIMIT = 5;
