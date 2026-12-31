import { fileURLToPath } from 'node:url';

/** 環境変数を読む。空の文字列（CIで未設定の変数を渡したときなど）は、未設定として扱う。 */
export function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

function num(name: string, fallback: number, min: number): number {
  const raw = env(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min) throw new Error(`${name} は ${min} 以上の数で指定してください（いまの値：${raw}）`);
  return n;
}

/** 書き出し先（yukue/data）。テストや試し実行では YUKUE_DATA_DIR で差し替える。 */
export const DATA_DIR = env('YUKUE_DATA_DIR') ?? fileURLToPath(new URL('../../data/', import.meta.url));

/**
 * 相手のサーバーに名乗る名前。本番で動かすときは、連絡先のURLを入れたものを
 * YUKUE_USER_AGENT に設定する（例：yukue-collector/0.1 (+https://example.org/about)）。
 */
export const USER_AGENT = env('YUKUE_USER_AGENT') ?? 'yukue-collector/0.1 (public-data aggregator)';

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
 * 国会の法案は、別の決まりで長く残し（KEEP_DAYS_BILL）、件数にも入れない
 */
export const LATEST_LIMIT = 600;
/** 重要度50以上 */
export const KEEP_DAYS = 60;
/** 重要度40〜49 */
export const KEEP_DAYS_MID = 45;
/** 重要度40未満 */
export const KEEP_DAYS_LOW = 21;
export const KEEP_DAYS_NOISE = 7;
/**
 * 国会の法案（衆議院の議案情報から集めた項目）。日数は、項目の日付（いちばん新しい出来事の日）から数える。
 * 案件（matters.json）は一覧の法案から組み立てるので、一覧から外れると、「政策の動き」とウォッチからも消える。前の国会から引き継がれて、
 * まだ話し合っている法案の記録は、国会の始まった日の付託だけのことが多く、60日では、話し合いの途中で消えてしまう。
 * 国会は、少なくとも年に1回開き、引き継がれた法案は、そのはじめに、また付託される。1年あまり残せば、話し合っている法案も、次の国会で
 * 法律ができるまでの、前の国会の法律も、途中で消えない
 */
export const KEEP_DAYS_BILL = 400;

/** フィード1本から1回に取り込む件数の上限。 */
export const FEED_ENTRY_LIMIT = 80;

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
