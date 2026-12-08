/**
 * 円で持っている金額の書き方（事業や支出先の金額）。
 * 予算の全体図は「兆円」で持っているので lib/format.ts を使う。こちらは、1件ごとの細かい金額のためのもの。
 *
 *   10兆円以上        28.9兆円
 *   1兆〜10兆円       2.54兆円
 *   100億円以上       1,234億円
 *   1億〜100億円      12.3億円
 *   1万〜1億円        3,493万円
 *   1万円未満         8,000円
 */

const group = (n: number): string => n.toLocaleString('ja-JP');
const fixed = (x: number, digits: number): string => x.toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const roundTo = (x: number, digits: number): number => {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
};

export interface YenParts {
  /** 数字の部分（例：「12.3」「1,234」） */
  num: string;
  /** 単位（例：「億円」） */
  unit: string;
}

/** 数字と単位に分けて返す（数字を大きく、単位を小さく見せるときに使う）。数でないときは「—」 */
export function yenParts(yen: number | null | undefined): YenParts {
  if (yen == null || !Number.isFinite(yen)) return { num: '—', unit: '' };
  const sign = yen < 0 ? '−' : '';
  const a = Math.abs(yen);
  // 四捨五入で次の単位に届くときは、次の単位で書く（9,999.6億円 → 1.00兆円）
  if (a >= 1e12 || Math.round(a / 1e8) >= 10000) {
    const x = a / 1e12;
    return { num: sign + (roundTo(x, 2) >= 10 ? fixed(x, 1) : fixed(x, 2)), unit: '兆円' };
  }
  if (a >= 1e8 || Math.round(a / 1e4) >= 10000) {
    const x = a / 1e8;
    return { num: sign + (roundTo(x, 1) >= 100 ? group(Math.round(x)) : fixed(x, 1)), unit: '億円' };
  }
  if (a >= 1e4 || Math.round(a) >= 10000) return { num: sign + group(Math.round(a / 1e4)), unit: '万円' };
  return { num: sign + group(Math.round(a)), unit: '円' };
}

/** 例：「12.3億円」。数でないときは「—」 */
export function fmtYen(yen: number | null | undefined): string {
  const p = yenParts(yen);
  return p.num + p.unit;
}

/** 割合（0〜1 ではなく、％の数）を「93.2%」の形に。数でないときは「—」 */
export function fmtRate(percent: number | null | undefined): string {
  if (percent == null || !Number.isFinite(percent)) return '—';
  return fixed(percent, 1) + '%';
}

/** 全体に対する割合を「12.3%」の形に。全体が0以下、または数でないときは「—」。小さすぎるときは「0.1%未満」 */
export function fmtShare(part: number | null | undefined, whole: number | null | undefined): string {
  if (part == null || whole == null || !Number.isFinite(part) || !Number.isFinite(whole) || !(whole > 0)) return '—';
  const p = (part / whole) * 100;
  if (p > 0 && p < 0.05) return '0.1%未満';
  return fixed(p, 1) + '%';
}
