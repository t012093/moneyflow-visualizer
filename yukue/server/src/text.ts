/**
 * 日本語の文字合わせと、金額・日付の書き方。どれも純粋な関数。
 */
import { foldText, hasWay, hasWord, searchText, waysOf, waysSaid, type Way } from '../../shared/words.ts';
import { fmtYen as yenText } from '../../shared/yen.ts';

/**
 * 比べるための形にそろえる：全角・半角（NFKC）、大文字・小文字、カタカナ・ひらがな、前の字体といまの字体（画面の「さがす」と同じ shared/words.ts）。
 * 「ﾎｼﾞｮｷﾝ」「ほじょきん」「ホジョキン」は同じになる。
 */
export const norm = foldText;

/** 検索のことば1つ */
export interface Term {
  /** 比べるための形（norm） */
  text: string;
  /** 打ったままの形（人に言うとき。全角・半角だけそろえる） */
  said: string;
  /** ほかの書き方（「厚労省」の「厚生労働省」。shared/words.ts の表）。どれかで合えば、合ったとする */
  ways: readonly Way[];
}

/** 検索のことばを、空白（全角も）と読点で区切る。すべてを含むものを探す（AND） */
export function terms(query: string | undefined | null): Term[] {
  const words = (query ?? '').normalize('NFKC').split(/[\s,、，]+/).filter(Boolean);
  return once(words.map(termOf));
}
const termOf = (w: string): Term => ({ text: norm(w), said: w, ways: waysOf(w) });
const once = (ts: readonly Term[]): Term[] => ts.filter((t, i) => ts.findIndex(x => x.text === t.text) === i);

/**
 * 合うものがなかったときに外す、語の終わり。
 *   ・「防衛費」「社会保障費」のような「〇〇費」は、予算の名前では「防衛」「社会保障関係費」と書かれることが多い
 *   ・「省エネ補助金」「空き家の補助金」のような「〇〇補助金」は、題では「省エネ設備の導入を支援する補助金」のように、はなれて書かれることが多い
 */
const LOOSE_END = /費$|の?(?:補助金|助成金)$/;

/** ことば1つをゆるめたもの（「防衛費」→「防衛」、「省エネ補助金」→「省エネ」）。外したあとが1字になるもの（「旅費」）と、外す終わりの無いものは null */
export function looserTerm(t: Term): Term | null {
  const rest = t.said.replace(LOOSE_END, '');
  return rest !== t.said && rest.length >= 2 ? termOf(rest) : null;
}

/** 合うものがなかったときに、ゆるめて探し直すことば。ゆるめられることばがなければ null */
export function looserTerms(ts: readonly Term[]): Term[] | null {
  const out = ts.map(looserTerm);
  return out.some(Boolean) ? once(out.map((t, i) => t ?? ts[i]!)) : null;
}

/** 探す対象の欄。text はそろえたもの（searchText）、w はその欄の重み */
export interface Field {
  text: string;
  w: number;
}

export const field = (text: string | null | undefined, w: number): Field => ({ text: searchText(text ?? ''), w });

/**
 * どれだけ合っているか。どれかのことばがどの欄にもなければ 0。
 * ことばごとに、含んでいる欄の重みのうち大きいものを足す。欄がそのことばで始まるときは少し上げる。ほかの書き方で合ったときも、同じ点数にする。
 */
export function score(fields: readonly Field[], ts: readonly Term[]): number {
  if (!ts.length) return 1;
  let total = 0;
  for (const t of ts) {
    let best = 0;
    for (const f of fields) {
      const way = hasWord(f.text, t.text) ? t.text : t.ways.find(w => hasWay(f.text, w))?.fold;
      if (way === undefined) continue;
      const w = f.text.startsWith(way) ? f.w * 1.2 : f.w;
      if (w > best) best = w;
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/** 欄に、ことばがそのままでは無く、ほかの書き方で合っているときの、その書き方 */
export const waysIn = (fields: readonly Field[], ts: readonly Term[]): Way[] =>
  ts.flatMap(t => (t.ways.length && !fields.some(f => hasWord(f.text, t.text)) ? t.ways.filter(w => fields.some(f => hasWay(f.text, w))) : []));

/** ほかの書き方で合ったものがあるときの1文（「「厚労省」は「厚生労働省」でもさがしました。」）。無ければ ''。言う順は、ことばの順 */
export const saidWays = (query: string | undefined, ts: readonly Term[], used: ReadonlySet<Way>): string =>
  used.size ? waysSaid(query ?? '', ts.flatMap(t => t.ways.filter(w => used.has(w)))) : '';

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

/** 円の値を書く（読みやすい桁に丸める。例：3,493万円、5.9億円、1,535億円、2.54兆円。画面と同じ shared/yen.ts）。数でなければ null */
export const fmtYen = (yen: number | null | undefined): string | null => (yen == null || !Number.isFinite(yen) ? null : yenText(yen));

/** 支出先の金額。0 は、金額が書かれていないもの（画面と同じく「0円」とは書かない） */
export const paidText = (yen: number): string | null => (yen === 0 ? '金額の記載なし' : fmtYen(yen));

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
