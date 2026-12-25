/**
 * 円で持っている金額（事業や支出先の、1件ごとの細かい金額）の書き方と、その割合。金額の書き方は、AIの道具と同じ shared/yen.ts。
 * 予算の全体図は「兆円」で持っているので lib/format.ts を使う。
 */
export { fmtYen, yenParts, type YenParts } from '../../../shared/yen.ts';

const fixed = (x: number, digits: number): string => x.toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });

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
