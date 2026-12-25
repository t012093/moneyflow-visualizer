/** 金額の書き方。金額の単位は、fmtOku（億円）と fmtYen（円）のほかは「兆円」で受け取る。 */

export type Unit = 'cho' | 'pc' | 'man';

/** 小数1桁（四捨五入） */
export const n1 = (v: number): string => (Math.round(v * 10) / 10).toFixed(1);

const group = (n: number): string => n.toLocaleString('ja-JP');

/** 「7つ」「12個」：ものの数え方（9つまでは「つ」）。内訳・使いみち・書類の数は、どれもこれで書く */
export const pieces = (n: number): string => (n < 10 ? `${n}つ` : `${n}個`);

/** 金額を、数字と単位に分けたもの（数字を大きく、単位を小さく見せるとき） */
export interface AmountParts {
  /** 数字の部分（「456」「13.9」） */
  num: string;
  /** 単位（「億円」「兆円」。1億円に満たないときは「億円未満」） */
  unit: string;
}

/** fmtOku を、数字と単位に分けて返す（さがす画面の行が使う。決まりは fmtOku と同じ） */
export function okuParts(oku: number): AmountParts {
  const r = Math.round(oku);
  if (Math.abs(r) >= 1e4) return { num: n1(r / 1e4), unit: '兆円' };
  if (r === 0 && oku > 0) return { num: '1', unit: '億円未満' };
  return { num: group(r), unit: '億円' };
}

/**
 * 予算の金額の書き方（この1つだけを使う。お金の流れ・事業の一覧のくらべの文・かんたん応答・さがす画面の予算の項目。サーバーの道具も同じ決まり：server/src/text.ts の fmtOku）。
 * 受け取るのは公表の正確な金額（億円。データの exact.oku）。億円に四捨五入し、1兆円からは兆円（小数1桁）、それより小さければ億円で書く。
 * 1億円に満たないときは「1億円未満」（0億円とは書かない）
 */
export function fmtOku(oku: number): string {
  const p = okuParts(oku);
  return p.num + p.unit;
}

/**
 * 兆円の値を書く（fmtOku と同じ決まり）。1兆円に満たないときは億円にする。
 * v は正確な金額を兆円にしたもの（choOf）を渡す。データの v（0.01兆円に丸めた値）から億円を出すと、
 * 公表の金額とずれる（雇用・労災 0.05兆円 → 500億円。公表は456億円）
 */
export const fmtCho = (v: number): string => fmtOku(v * 1e4);

/** 正確な金額（億円）を持ちうる予算の項目（財源・使いみち・内訳） */
export interface Amountish {
  /** 兆円（0.01兆円に丸めた値） */
  v: number;
  /** 公表の正確な金額（oku：億円） */
  exact?: { oku: number } | null;
}

/** 項目の金額（兆円）。正確な金額（exact.oku）があればそれを兆円にした値、なければ v。画面に出す金額・割合・1人あたりは、これから出す */
export const choOf = (x: Amountish): number => (x.exact ? x.exact.oku / 1e4 : x.v);

/** 一般会計の総額（兆円）。正確な金額があればそれ */
export const totalOf = (fy: { total: number; exact?: { oku: number } | null }): number => (fy.exact ? fy.exact.oku / 1e4 : fy.total);

/**
 * 項目の金額を、数字と単位に分けたもの（「456」「億円」、「13.9」「兆円」）。正確な金額があればそれから（okuParts）。
 * なければ v（0.01兆円に丸めた値）を兆円のまま書く（1兆円に満たなくても億円にはしない：「0.05兆円」）
 */
export const amountParts = (x: Amountish): AmountParts => (x.exact ? okuParts(x.exact.oku) : { num: x.v >= 1 ? n1(x.v) : x.v.toFixed(2), unit: '兆円' });

/** 項目の金額の文字（「456億円」「13.9兆円」）。amountParts をつなげたもの */
export const amountText = (x: Amountish): string => {
  const p = amountParts(x);
  return p.num + p.unit;
};

export interface Formatters {
  /** 兆円（または億円） */
  cho: (v: number) => string;
  /** 国民1人あたり */
  pc: (v: number) => string;
  /** 総額を1万円としたときの金額 */
  man: (v: number) => string;
  /** 総額に占める割合 */
  pct: (v: number) => string;
  /** 画面でえらんだ単位で書く */
  by: (unit: Unit) => (v: number) => string;
}

/** total：一般会計の総額（兆円）、pop：人口（人） */
export function makeFormatters(total: number, pop: number): Formatters {
  const pc = (v: number): string => {
    const yen = (v * 1e12) / pop;
    return yen >= 1e4 ? '約' + n1(yen / 1e4) + '万円' : '約' + group(Math.round(yen / 100) * 100) + '円';
  };
  const man = (v: number): string => {
    const y = (v / total) * 1e4;
    return group(y >= 10 ? Math.round(y) : Math.round(y * 10) / 10) + '円';
  };
  const pct = (v: number): string => ((v / total) * 100).toFixed(1) + '%';
  return { cho: fmtCho, pc, man, pct, by: unit => (unit === 'pc' ? pc : unit === 'man' ? man : fmtCho) };
}

/** 割合（0〜1）を「35.6%」の形に */
export const sharePct = (share: number): string => (Number.isFinite(share) ? (share * 100).toFixed(1) : '0.0') + '%';

/**
 * 円の金額を「万円」「億円」で書く（Jグランツの補助上限額など）。分からないときは null。
 * 上限の額なので丸めない（切り上げると、上限が記録より大きく見える）。万円より下は、千円の位までなら万円の小数1桁
 * （2,725,000円 → 272.5万円、2,212,849,000円 → 22億1,284.9万円）、それより細かければ円まで（443,200円 → 44万3,200円）
 */
export function fmtYen(yen: number | null | undefined): string | null {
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
