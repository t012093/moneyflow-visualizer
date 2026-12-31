/**
 * 消費税の率が、その日に何%か。予算データ（yukue/data/budget）の消費税の説明（src.desc）の、税率を言う文から読む：
 *   「税率は10%です。飲食料品などは8%で、2027年4月1日から2029年3月31日までの2年間は、飲食料品が1%に下がります。」
 * この文は、下がる前に書いたもの。始まったあと・終わったあとにそのまま出すと、前の率（8%）をいまの率のように読ませるので、画面の日に合わせて言う。
 * 率も、日付も、かかるもののことばも、どれも説明にあるものだけを使う。文の形が変わって読めなければ null（使う側は、説明をそのまま出す）。
 * 画面（消費税のページ・さがすの抜き書き・「AIに聞く」）と、AIのサーバー（予算の項目の説明）が、同じものを使う。
 * いまのデータを読めることは、web/src/lib/vatRate.test.ts が確かめる
 */

/** 期間を決めて下げる率の、始まる前・そのあいだ・終わったあと */
export type VatPhase = 'before' | 'during' | 'after';

export interface VatRates {
  /** 税率（10） */
  base: number;
  /** それより低い率（8）と、それがかかるもの（「飲食料品など」） */
  low: number;
  lowOf: string;
  /** 期間のあいだだけの率（1）と、それがかかるもの（「飲食料品」） */
  cut: number;
  cutOf: string;
  /** 期間のはじめの日・終わりの日（YYYY-MM-DD） */
  from: string;
  to: string;
  /** 期間のことば（「2027年4月1日から2029年3月31日までの2年間」） */
  span: string;
  /** 説明の中の、税率を言うところ（上の2文） */
  said: string;
}

const RATES =
  /税率は(?<base>\d+)%です。(?<lowOf>[^。、]+?)は(?<low>\d+)%で、(?<span>(?<y1>\d{4})年(?<m1>\d{1,2})月(?<d1>\d{1,2})日から(?<y2>\d{4})年(?<m2>\d{1,2})月(?<d2>\d{1,2})日までの[^。、]+?)は、(?<cutOf>[^。、]+?)が(?<cut>\d+)%に下がります。/;

const ymd = (y: string, m: string, d: string): string => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;

/** 説明の文から、率と期間を読む。読めなければ null */
export function vatRates(desc: string): VatRates | null {
  const m = RATES.exec(desc);
  const g = m?.groups;
  if (!m || !g) return null;
  const r: VatRates = {
    base: Number(g.base),
    low: Number(g.low),
    lowOf: g.lowOf!,
    cut: Number(g.cut),
    cutOf: g.cutOf!,
    from: ymd(g.y1!, g.m1!, g.d1!),
    to: ymd(g.y2!, g.m2!, g.d2!),
    span: g.span!,
    said: m[0]
  };
  return r.from <= r.to ? r : null;
}

/** その日は、期間の前・あいだ・あとのどれか */
export const vatPhase = (r: VatRates, day: string): VatPhase => (day < r.from ? 'before' : day > r.to ? 'after' : 'during');

/** 消費税の説明を、画面の日に合わせて（税率を言うところだけ。ほかの文と、ほかの財源の説明は、そのまま） */
export function vatDescOn(desc: string, today: string): string {
  const r = vatRates(desc);
  const phase = r && vatPhase(r, today);
  if (!r || phase === 'before') return desc;
  return desc.replace(
    r.said,
    phase === 'during'
      ? `税率は${r.base}%です。${r.cutOf}は、${r.span}、${r.cut}%です。ほかに${r.low}%のものもあります。`
      : `税率は${r.base}%です。${r.lowOf}は${r.low}%です。${r.cutOf}は、${r.span}、${r.cut}%でした。`
  );
}
