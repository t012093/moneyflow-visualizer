/**
 * 日本語の文字合わせと、金額・日付の書き方。どれも純粋な関数。
 */

/**
 * 比べるための形にそろえる：全角・半角（NFKC）、大文字・小文字、カタカナ・ひらがな。
 * 「ﾎｼﾞｮｷﾝ」「ほじょきん」「ホジョキン」は同じになる。
 */
export function norm(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** 検索のことばを、空白（全角も）と読点で区切る。すべてを含むものを探す（AND） */
export function terms(query: string | undefined | null): string[] {
  if (!query) return [];
  return [...new Set(norm(query).split(/[\s,、，]+/).filter(Boolean))];
}

/**
 * 合うものがなかったときに、ゆるめて探し直すことば。
 * 「防衛費」「社会保障費」のような「〇〇費」は、予算の名前では「防衛」「社会保障関係費」と書かれることが多いので、
 * 終わりの「費」を外す（外したあとが2字以上のときだけ）。ゆるめられることばがなければ null。
 */
export function looserTerms(ts: readonly string[]): string[] | null {
  let changed = false;
  const out = ts.map(t => {
    if (t.length >= 3 && t.endsWith('費')) {
      changed = true;
      return t.slice(0, -1);
    }
    return t;
  });
  return changed ? [...new Set(out)] : null;
}

/** 探す対象の欄。text は norm() したもの、w はその欄の重み */
export interface Field {
  text: string;
  w: number;
}

export const field = (text: string | null | undefined, w: number): Field => ({ text: norm(text ?? ''), w });

/**
 * どれだけ合っているか。どれかのことばがどの欄にもなければ 0。
 * ことばごとに、含んでいる欄の重みのうち大きいものを足す。欄がそのことばで始まるときは少し上げる。
 */
export function score(fields: readonly Field[], ts: readonly string[]): number {
  if (!ts.length) return 1;
  let total = 0;
  for (const t of ts) {
    let best = 0;
    for (const f of fields) {
      if (!f.text.includes(t)) continue;
      const w = f.text.startsWith(t) ? f.w * 1.2 : f.w;
      if (w > best) best = w;
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/** 件数の上限：既定10件、最大30件 */
export function capLimit(limit: number | undefined, def = 10, max = 30): number {
  if (limit == null || !Number.isFinite(limit)) return def;
  return Math.min(max, Math.max(1, Math.round(limit)));
}

/** 長い文を途中まで（「…」を付ける） */
export function clip(s: string | null | undefined, max: number): string {
  const t = (s ?? '').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/* ---------- 金額 ---------- */

const group = (n: number): string => n.toLocaleString('ja-JP');
const n1 = (v: number): string => (Math.round(v * 10) / 10).toFixed(1);

/** 兆円の値を書く。1兆円に満たないときは億円にする（例：39.1兆円、6,519億円） */
export function fmtCho(v: number): string {
  return v >= 1 ? n1(v) + '兆円' : group(Math.round(v * 10000)) + '億円';
}

/** 円の値を書く（表示用に丸める。例：3,493万円、5.9億円、1,535億円、14.7兆円） */
export function fmtYen(yen: number | null | undefined): string | null {
  if (yen == null || !Number.isFinite(yen)) return null;
  const sign = yen < 0 ? '−' : '';
  const a = Math.abs(yen);
  if (a < 1e4) return sign + group(Math.round(a)) + '円';
  if (a < 1e8) return sign + group(Math.round(a / 1e4)) + '万円';
  if (a < 1e12) {
    const oku = a / 1e8;
    return sign + (oku >= 100 ? group(Math.round(oku)) : n1(oku).replace(/\.0$/, '')) + '億円';
  }
  return sign + n1(a / 1e12) + '兆円';
}

/** 兆円の値を、国民1人あたりの円にして書く（例：約31.9万円） */
export function perPerson(v: number, pop: number): string | null {
  if (!pop || !Number.isFinite(v)) return null;
  const yen = (v * 1e12) / pop;
  return yen >= 1e4 ? '約' + n1(yen / 1e4) + '万円' : '約' + group(Math.round(yen / 100) * 100) + '円';
}

/** 割合（％、小数1桁） */
export function pct(part: number, whole: number): string | null {
  if (!whole || !Number.isFinite(part)) return null;
  return ((part / whole) * 100).toFixed(1) + '%';
}

/* ---------- 日付 ---------- */

export const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 日本時間の日付（YYYY-MM-DD） */
export function todayJst(now: Date): string {
  return new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
}

/** YYYY-MM-DD に日数を足す */
export function addDays(ymd: string, days: number): string {
  const t = Date.parse(ymd + 'T00:00:00Z');
  return new Date(t + days * 86400e3).toISOString().slice(0, 10);
}

/** https:// で始まるリンクか */
export const isHttps = (url: unknown): url is string => typeof url === 'string' && /^https:\/\/[^\s]+$/.test(url);

/** 出典の並びから、同じURLのものを除く（先に出たものを残す） */
export function dedupeSources<T extends { name: string; url: string }>(list: readonly T[]): { name: string; url: string }[] {
  const seen = new Set<string>();
  const out: { name: string; url: string }[] = [];
  for (const s of list) {
    if (!s || !isHttps(s.url) || seen.has(s.url)) continue;
    seen.add(s.url);
    out.push({ name: s.name || s.url, url: s.url });
  }
  return out;
}
