/**
 * 日本語の文字合わせと、金額・日付の書き方。どれも純粋な関数。
 */
import { SHORT_NAMES } from '../../shared/offices.ts';
import type { LaterRecords } from '../../shared/recorded.ts';
import { holdsWord, otherSpellings, wordAt } from '../../shared/spellings.ts';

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

/** 府省や団体の略した名前（「国交省」「JICA」）→ 正式な名前。どちらも norm() した形（表は画面と共通：yukue/shared/offices.ts） */
const OFFICES: ReadonlyMap<string, string> = new Map(Object.entries(SHORT_NAMES).map(([short, name]) => [norm(short), norm(name)]));

/** ことば（norm したもの）の、読みかえ：略した名前なら正式な名前でも、ほかの書き方（「子供」「子ども」。yukue/shared/spellings.ts）でも、合うとみなす。はじめは、ことばそのもの */
export const wordForms = (t: string): string[] => {
  const name = OFFICES.get(t);
  return [t, ...(name ? [name] : []), ...otherSpellings(t)];
};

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
 * ことばごとに、含んでいる欄（shared/spellings.ts の holdsWord）の重みのうち大きいものを足す。欄がそのことばで始まるときは少し上げる。
 */
export function score(fields: readonly Field[], ts: readonly string[]): number {
  if (!ts.length) return 1;
  let total = 0;
  for (const t of ts) {
    let best = 0;
    const forms = wordForms(t);
    for (const f of fields) {
      if (!forms.some(x => holdsWord(f.text, x))) continue;
      const w = forms.some(x => wordAt(f.text, x) === 0) ? f.w * 1.2 : f.w;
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

/**
 * 予算の金額の書き方。受け取るのは公表の正確な金額（億円。データの exact.oku）。
 * 億円に四捨五入し、1兆円からは兆円（小数1桁）、それより小さければ億円で書く。1億円に満たないときは「1億円未満」。
 * 画面（web の src/lib/format.ts の fmtOku）と同じ決まりなので、画面と道具の答えで金額の文字が食いちがわない
 */
export function fmtOku(oku: number): string {
  const r = Math.round(oku);
  if (Math.abs(r) >= 1e4) return n1(r / 1e4) + '兆円';
  if (r === 0 && oku > 0) return '1億円未満';
  return group(r) + '億円';
}

/**
 * 兆円の値を書く（fmtOku と同じ決まり。例：39.1兆円、6,519億円）。
 * v は正確な金額を兆円にしたもの（choOf）を渡す。データの v（0.01兆円に丸めた値）から億円を出すと、公表の金額とずれる
 */
export function fmtCho(v: number): string {
  return fmtOku(v * 1e4);
}

/** 正確な金額（億円）を持ちうる予算の項目 */
export interface Amountish {
  /** 兆円（0.01兆円に丸めた値） */
  v: number;
  /** 公表の正確な金額（oku：億円） */
  exact?: { oku: number } | null;
}

/**
 * 正確な金額（oku）が v と合うか：億円に四捨五入して、兆円の小数第2位に四捨五入すると v になる（yukue/docs/budget-sources.md の決まり。
 * web の読み込み（src/data/load.ts）と同じ確かめ方）
 */
const exactFits = (x: Amountish): x is Amountish & { exact: { oku: number } } =>
  !!x.exact && Number.isFinite(x.exact.oku) && Math.round(Math.round(x.exact.oku) / 100) === Math.round(x.v * 100);

/** 項目の金額（兆円）。v と合う正確な金額があればそれを兆円にした値、なければ v。割合と1人あたりは、これから出す */
export const choOf = (x: Amountish): number => (exactFits(x) ? x.exact.oku / 1e4 : x.v);

/**
 * 項目の金額の文字（「456億円」「13.9兆円」）。v と合う正確な金額があればそれから。
 * なければ v を兆円のまま書く（1兆円に満たなくても億円にはしない：「0.05兆円」。丸めた値から億円を出すと、公表の金額とずれるため）
 */
export const amountText = (x: Amountish): string => (exactFits(x) ? fmtOku(x.exact.oku) : (x.v >= 1 ? n1(x.v) : x.v.toFixed(2)) + '兆円');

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

/** 兆円の値を、人口1人あたりの円にして書く（例：約31.9万円） */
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

const DOW = '日月火水木金土';

/**
 * 文の中の日付：「12月5日（土）」。きょう（today）と年がちがえば「2027年2月1日（月）」と、4けたの年から書く。
 * 画面（web/src/lib/dates.ts の dayText）と同じ形（決まりは docs/dates.md。そろっていることは画面のテストで確かめる）。読めない日付はそのまま返す
 */
export function dayText(ymd: string, today: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return ymd;
  const md = `${mo}月${d}日（${DOW[new Date(Date.UTC(Number(m[1]), mo - 1, d)).getUTCDay()]}）`;
  return YMD_RE.test(today) && today.slice(0, 4) === m[1] ? md : `${Number(m[1])}年${md}`;
}

/**
 * 載せている情報が古いことの1文（集めてから7日を過ぎたら。古くない・日時が読めないなら null）。道具の結果の note に入れて、
 * 「いま」のことばが、集めた日までのことだと AI に分かるようにする。画面（web/src/lib/stale.ts の staleText）と同じ文（そろっていることは画面のテストで確かめる）
 * later は、そのあとの分として入っているもの（shared/recorded.ts。人が公式の資料で確かめて足した、法律・予算など）
 */
export function staleNote(iso: string | null | undefined, today: string, later: LaterRecords | null = null): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t) || !YMD_RE.test(today)) return null;
  const day = todayJst(new Date(t));
  const age = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
  if (age <= 7) return null;
  const till = later && Date.parse(later.at);
  return `載せている情報は、${dayText(day, today)}までのものです（${age}日前）。${later && till ? `そのあとの分は、${later.what}だけが入っています（${dayText(todayJst(new Date(till)), today)}まで）。` : 'そのあとの動きや補助金は、入っていません。'}`;
}

/**
 * 予定の日付のことば。when が空か、date と同じ日を指す形（「12.14 月」「12/14」）なら、date から書く（dayText）。
 * 日の決まっていない予定（「12月下旬」）は、データのことばのまま（画面の web/src/lib/dates.ts の calendarWhen と同じ）
 */
export function calendarWhenText(date: string, when: string, today: string): string {
  const w = when.trim();
  const m = /^(\d{1,2})[./](\d{1,2})(?:\s*[（(]?[日月火水木金土][)）]?)?$/.exec(w);
  const same = !!m && YMD_RE.test(date) && Number(m[1]) === Number(date.slice(5, 7)) && Number(m[2]) === Number(date.slice(8, 10));
  return !w || same ? (YMD_RE.test(date) ? dayText(date, today) : w) : w;
}

const WHEN_MONTH = /(?:(\d{4})年)?(\d{1,2})月(?:(上旬|初旬|中旬)|(\d{1,2})日(?!ごろ|頃|前後))?/g;

/**
 * 予定が、いつまで「これから」か（この日を過ぎたら、これからの予定ではない）。日の決まった予定は、その日。日の決まっていない予定は、
 * ことばの時期の終わりまで（「12月下旬」なら12月31日）。画面の web/src/lib/dates.ts の calendarEnd と同じ（そろっていることは画面のテストで確かめる）
 */
export function calendarEndDate(date: string, when: string): string {
  const w = when.trim();
  if (!YMD_RE.test(date) || calendarWhenText(date, w, date) !== w) return date;
  const [dy, dm] = [Number(date.slice(0, 4)), Number(date.slice(5, 7))];
  const last = [...w.normalize('NFKC').matchAll(WHEN_MONTH)].at(-1);
  const m = last ? Number(last[2]) : dm;
  const y = last?.[1] ? Number(last[1]) : dy + (m - dm > 6 ? -1 : dm - m > 6 ? 1 : 0);
  const part = last?.[3];
  const day = part ? (part === '中旬' ? 20 : 10) : last?.[4] ? Number(last[4]) : new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return m >= 1 && m <= 12 && day >= 1 && day <= 31 && end > date ? end : date;
}

/** 期間の終わりの日（「2027年4月1日から2029年3月31日まで」の2つめ） */
const SPAN_END = /(\d{4}年\d{1,2}月(?:\d{1,2}日)?から)\d{4}年\d{1,2}月(?:\d{1,2}日)?(?=まで)/g;

/**
 * 文が、きょうより先の日か月（「2027年4月1日」「2027年1月末」）を言っているか。年の無い日付は数えない。期間は、始まりの日だけを見る。
 * 画面の web/src/lib/dates.ts の namesLaterDay と同じ（そろっていることは画面のテストで確かめる）
 */
export function namesLaterDay(text: string, today: string): boolean {
  return [...text.replace(SPAN_END, '$1').matchAll(/(\d{4})年(\d{1,2})月(?:(\d{1,2})日)?/g)].some(([, y, m, d]) => {
    const ymd = [y, m!.padStart(2, '0'), ...(d ? [d.padStart(2, '0')] : [])].join('-');
    return ymd > today.slice(0, ymd.length);
  });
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
