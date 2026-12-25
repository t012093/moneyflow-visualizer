/**
 * 円で持っている金額の書き方。画面（web）・AIの道具（server）・収集システム（collector）が、同じものを使う。どれも純粋な関数。
 *
 *   fmtYen  ：事業・支出先などの、1件ごとの金額。読みやすい桁に四捨五入する
 *   capText ：補助金の上限額。丸めない（切り上げると、上限が記録より大きく見える）
 * 予算の全体図の金額（兆円・億円で持っている）は、web の src/lib/format.ts と server の src/text.ts の fmtOku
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

/**
 * 数字と単位に分けて返す（数字を大きく、単位を小さく見せるときに使う）。数でないときは「—」
 *
 *   10兆円以上        28.9兆円
 *   1兆〜10兆円       2.54兆円
 *   100億円以上       1,234億円
 *   1億〜100億円      12.3億円
 *   1万〜1億円        3,493万円
 *   1万円未満         8,000円
 */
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

/**
 * 補助金の上限額を「万円」「億円」で書く。分からないとき（0も）は null。
 * 上限の額なので丸めない。万円より下は、千円の位までなら万円の小数1桁
 * （2,725,000円 → 272.5万円、2,212,849,000円 → 22億1,284.9万円）、それより細かければ円まで（443,200円 → 44万3,200円）
 */
export function capText(yen: number | null | undefined): string | null {
  if (yen == null || !Number.isFinite(yen) || yen <= 0) return null;
  // 1円より細かい額は、記録にない（小数は切り捨てる。切り上げない）
  const whole = Math.floor(yen);
  if (whole < 1e4) return group(whole) + '円';
  const oku = Math.floor(whole / 1e8);
  const man = Math.floor((whole % 1e8) / 1e4);
  const yenPart = whole % 1e4;
  const head = oku > 0 ? group(oku) + '億' : '';
  if (yenPart === 0) return head + (man > 0 ? group(man) + '万' : '') + '円';
  if (yenPart % 1000 === 0 && man > 0) return `${head}${group(man)}.${yenPart / 1000}万円`;
  return head + (man > 0 ? group(man) + '万' : '') + group(yenPart) + '円';
}
