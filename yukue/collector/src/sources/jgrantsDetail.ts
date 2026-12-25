/**
 * Jグランツの公式の説明（公開APIの、1件ずつの記録の detail）を読んで、受付の終わりを見つける。
 *
 * 一覧の受付の日付だけでは、分からないことがある。採択された人の手続きや報告のために、応募の受付が終わったあとも、何か月・何年も先の日付で
 * 「受付中」のまま残る窓口があるので、説明に書いてある次の3つを、書いてあるとおりに読む。
 *   ・受付は終わった、という文（「本年度の支援申込受付は終了いたしました。」）
 *   ・採択された人だけが使う、という文（「…支給決定を受けている助成事業者が、…使用する補助金申請画面です。」）
 *   ・一覧の日付より早い、申請の締切（「交付申請は令和8年12月28日(月)締め切りです。」）
 * どれも、読みちがえると、受付中の補助金を隠してしまう。書き方がはっきりしないもの（締切がいくつもある、予算が無くなるまで、随時、延長、など）は読まない。
 * 読んだ文は、そのまま残して画面に出す（読みちがえても、読む人が気づけるように）。
 */
import { stripTags, toHalfWidth } from '../text.ts';

/**
 * 1件の記録を、頭から読む大きさの上限（バイト）。説明のあとに、添付のファイルが文字にして入っていて、1件で数十MBになることがあるので、
 * 全部は受け取らず、ここで接続を切る（説明は、頭の数KBに入っている）
 */
export const HEAD_BYTES = 300 * 1024;

/** 記録（JSON）の頭の部分から、説明を文にして取り出す。説明の欄が無いか、説明の終わりまで届いていなければ null */
export function detailOf(head: string): string | null {
  // 文字列の中の「"」は「\"」と書かれるので、欄の名前と取りちがえない
  const m = /"detail"\s*:\s*(null|"[^"\\]*(?:\\.[^"\\]*)*")/.exec(head);
  if (!m) return null;
  try {
    const v: unknown = JSON.parse(m[1]!);
    return typeof v === 'string' ? stripTags(v) : '';
  } catch {
    return null;
  }
}

/** 説明から読んだこと */
export interface DetailFacts {
  /** 新しい申請の受付は終わった・採択された人だけの窓口だ、と言う文（そのまま） */
  over?: string;
  /** 申請の締切と、その文（そのまま）。一覧の日付より早いときだけ */
  due?: { date: string; time?: string; quote: string };
}

/* ---------- 字をそろえる ---------- */

/** くらべる形：空白を除き、英数字と記号を半角にした字の並び。at は、その字が、もとの文の何文字目か */
interface Flat {
  s: string;
  at: number[];
}

const MARKS: Readonly<Record<string, string>> = { '（': '(', '）': ')', '：': ':', '～': '~', '〜': '~', '／': '/', '．': '.', '，': ',', '、': ',', '－': '-', '―': '-', '–': '-', '−': '-', '［': '[', '］': ']' };

function flatten(text: string): Flat {
  const at: number[] = [];
  let s = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (/[\s​﻿]/.test(c)) continue;
    s += MARKS[c] ?? toHalfWidth(c);
    at.push(i);
  }
  return { s, at };
}

/** もとの文の、くらべる形の from から to の手前まで（そのままの字） */
const original = (text: string, f: Flat, from: number, to: number): string => text.slice(f.at[from], f.at[to - 1]! + 1);

/* ---------- 日付と時刻 ---------- */

const DATE = String.raw`(?:(?:令和|R)(?<e>元|\d{1,2})[年./]|(?<y>20\d\d)[年./])?(?<m>\d{1,2})[月./](?<d>\d{1,2})日?(?:\([月火水木金土日](?:曜日?)?(?:[・,]?祝日?)?\))?`;
const TIME = String.raw`,?\(?(?:(?<half>午前|午後)?(?<h>\d{1,2})(?::(?<mi>\d\d)|時(?:(?<mj>\d{1,2})分|(?<han>半))?)|(?<noon>正午))\)?`;
const DATE_AT = new RegExp(DATE, 'y');
const TIME_AT = new RegExp(TIME, 'y');

interface Moment {
  /** 年（書いていなければ null） */
  y: number | null;
  m: number;
  d: number;
  time?: string;
  /** 読み終わった所 */
  to: number;
}

/** その位置から、日付（と、すぐ続く時刻）を読む */
function momentAt(s: string, at: number): Moment | null {
  DATE_AT.lastIndex = at;
  const g = DATE_AT.exec(s);
  if (!g) return null;
  const { e, y, m, d } = g.groups!;
  const [mm, dd] = [Number(m), Number(d)];
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  // 年の無い「8/17」「3.5」は、日付とは限らないので読まない
  if (!e && !y && !/月/.test(g[0])) return null;
  const year = y ? Number(y) : e ? 2018 + (e === '元' ? 1 : Number(e)) : null;
  let to = at + g[0].length;
  TIME_AT.lastIndex = to;
  const t = TIME_AT.exec(s);
  let time: string | undefined;
  if (t) {
    const { half, h, mi, mj, han, noon } = t.groups!;
    const hour = noon ? 12 : Number(h) + (half === '午後' && Number(h) < 12 ? 12 : 0);
    const min = han ? 30 : Number(mi ?? mj ?? 0);
    if (hour <= 24 && min < 60) {
      time = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      to += t[0].length;
    }
  }
  return { y: year, m: mm, d: dd, ...(time ? { time } : {}), to };
}

const iso = (y: number, m: number, d: number): string => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/* ---------- 申請の締切 ---------- */

/** 申し込みの受付の期間・期限を言う見出し（「交付申請受付期間」「申請期限」「エントリー申請受付期間」「公募期間」「受付期間」） */
const LABEL = /(?:(?:交付|支給|新規|支援|利用|エントリー)?(?:申請|申込|申し込み|応募|公募|募集|エントリー)(?:申請)?(?:書類?|手続き?)?の?(?:受付|受け付け|提出)?|受付|受け付け)の?(?:期間|期限|締切日?|締め切り|〆切)/g;
/**
 * 見出しは、行か項目の始まりにあるものだけを読む（「見学会の申込期限」「実績報告書の提出期限」のように、ほかのことばに続くものは、
 * 新しい申請の締切とは限らない）。間にあってよいのは、この窓口のことを言う「本事業の」「令和8年度」だけ
 */
const STARTS =
  /[\s■◆●▼※・★☆◎○〇□【】「『()（）[\]［］:：.．、，。①-⑳\d０-９](?:(?:本|当|この|同)?(?:補助事業|事業|補助金|助成金|奨励金|支援金|給付金|交付金|制度)の?|(?:令和\s?[\d０-９元]+\s?年度|(?:20|２０)[\d０-９]{2}\s?年度|[本今]年度)の?)?$/;
/** その見出しのある項目（いちばん近い「■…」から見出しまで）にあれば、採択のあとの手続きや、ほかの用事の期間 */
const OTHER_PART = /報告|請求|変更|中止|廃止|取下げ|取り下げ|完了|精算|概算払|研修|講座|説明会|セミナー|見学|相談|見積|入札|質問|問い?合わせ|証明書|アンケート|イベント|展示会/;
/** 受付がいくつもある（前期と後期、1次と2次、コースごと、時期ごと）と言うことば */
const ROUND = /前期|後期|上期|下期|半期|第?[\d一二三四五]+(?:回|次|期)(?!第)|初回|次回|前回|昨年度|前年度|コース|枠|区分|類型|部門|月分|年度分/;
/** 見出しと日付の間にあると、新しい申し込みの締切とは言えないことば */
const OTHER_BETWEEN = /報告|請求|変更|中止|完了|採択|選定|通知|決定|実績|研修|説明会|開始|支払|契約|起算|融資|認定|発行|更新|以前|以降|随時|通年|予定|別途/;
/**
 * 日付のすぐあとにあると、終わりの日とは言えないことば（「…頃まで」「…以降」「…から（終わりの日は書いていない）」）と、
 * 受け付け方ではないかっこ書き（「（4月〜9月実施分）」。「（必着）」「（土日祝を除く）」と、次の項目の番号「（2）」はよい）
 */
const NOT_SURE =
  /^[)\]】]*(?:頃|ごろ|予定|見込み?|以前|以降|まで(?:に(?:着工|契約|完了|実施|支払|開始|事業)|の(?:間に|費用|経費))|から|着工|契約|完了|実施|支払|(?:まで)?\((?!(?:当日)?(?:必着|消印)|厳守|締切|まで|土日|祝|日本時間|\d{1,2}(?::|時|\))|午前|午後|正午))/;
/** 説明のどこかにあれば、締切は1つに決まらない */
const UNSETTLED = /(?:締切|期限|期間|受付)[^。]{0,16}延長|延長し(?:ます|ました)|随時(?:受付|募集|受け付け|申請)|通年(?:受付|募集|申請)|間に合わない|追加(?:募集|公募|受付)|再(?:募集|公募|受付)|二次(?:募集|公募|受付)|2次(?:募集|公募|受付)|第[2-9二三四五]回(?:募集|公募|受付)/;
/** 次の見出しや文の始まり（ここまでを、日付の書いてある1か所として見る） */
const NEXT_PART = /[。■◆●▼※【〇○★☆□]|[①-⑳]/;

interface Limit {
  date: Moment;
  start: Moment | null;
  quote: string;
  /** 見出しから日付までの字数（短いものほど、締切をそのまま言っている文） */
  gap: number;
}

const sameDay = (a: Moment, b: Moment | null): boolean => !!b && a.m === b.m && a.d === b.d && (a.y === null || b.y === null || a.y === b.y);

/** s の from から to までに書いてある日付 */
function momentsIn(s: string, from: number, to: number): Moment[] {
  const out: Moment[] = [];
  for (let at = from; at < to; at++) {
    if (/\d/.test(s[at - 1] ?? '') || !/[\d令R]/.test(s[at]!)) continue;
    const m = momentAt(s, at);
    if (m) { out.push(m); at = m.to - 1; }
  }
  return out;
}

/** くらべる形の at の前の、いちばん近い項目の印（■◆●▼【）から at まで（60字まで） */
function partBefore(s: string, at: number): string {
  const near = s.slice(Math.max(0, at - 60), at);
  return near.slice(Math.max(0, ...['■', '◆', '●', '▼', '【'].map(c => near.lastIndexOf(c))));
}

/** くらべる形の at にある見出しが、この窓口の、新しい申請の受付のことか */
function isOurs(text: string, f: Flat, at: number): boolean {
  const i = f.at[at]!;
  return STARTS.test(`\n${text.slice(Math.max(0, i - 24), i)}`) && !OTHER_PART.test(partBefore(f.s, at));
}

/** 見出しに続く期間・期限の、終わりの日。日付が無ければ null、日付はあるが締切と言い切れなければ 'unsure' */
function limitAfter(text: string, f: Flat, from: number, to: number, label: string): Limit | 'unsure' | null {
  // 見出しのあと、日付まで（「】」「：」「は、」「本事業では以下の期間募集を行う。」など）
  let first: Moment | null = null;
  let at = to;
  for (; !first && at < Math.min(f.s.length, to + 26); at++) first = momentAt(f.s, at);
  if (!first) return null;
  at--;
  const between = f.s.slice(to, at);
  if (OTHER_BETWEEN.test(between) || /[。■◆●▼]/.test(between.replace(/^[^。]{0,24}(?:以下|下記|次)[^。]{0,16}。/, ''))) return null;
  if (ROUND.test(between)) return 'unsure';
  let end = first;
  let start: Moment | null = null;
  const range = /^(?:から|より|~|-),?/.exec(f.s.slice(first.to));
  if (range) {
    const second = momentAt(f.s, first.to + range[0].length);
    // 「令和8年4月27日から予算額に達するまで」のように、終わりの日が書いていない
    if (!second) return 'unsure';
    [start, end] = [first, second];
  } else if (!/期限|締切|締め切り|〆切/.test(label) && !/^[)\]】]*(?:まで|迄|必着|締切|締め切り|〆切)/.test(f.s.slice(end.to))) return 'unsure';
  const tail = f.s.slice(end.to);
  if (NOT_SURE.test(tail)) return 'unsure';
  // 同じ所に、ちがう日付がまだ続くなら、受付はいくつもある（「…～6月30日、9月1日～10月31日」「（第1回）」）
  const more = NEXT_PART.exec(tail.slice(1));
  const part = tail.slice(0, more ? more.index + 1 : 60);
  if (ROUND.test(part.slice(0, 12)) || momentsIn(f.s, end.to, end.to + part.length).some(x => !sameDay(x, end) && !sameDay(x, start))) return 'unsure';
  const till = /^[)\]】]*(?:まで|迄|必着|締切|締め切り)?(?:です|となります|とします)?。?/.exec(tail)![0];
  let head = from;
  while (head > 0 && /[【[「(]/.test(f.s[head - 1]!)) head--;
  return { date: end, start, quote: original(text, f, head, end.to + till.length), gap: at - to };
}

/** 「交付申請は令和8年12月28日(月)締め切りです」「申請の受付は12月25日17時までです」 */
const SAID = /(?:交付|支給|新規)?(?:申請|申込|申し込み|応募)(?:書類?)?(?:の(?:受付|提出))?(?:期限|締切)?は,?(?=(?:令和|R\d|20\d\d|\d{1,2}月))/g;

/** 申請の締切と読めるもの全部。1つでもはっきりしないものがあれば null */
function limitsOf(text: string): Limit[] | null {
  const f = flatten(text);
  const out: Limit[] = [];
  const round = (at: number): boolean => ROUND.test(f.s.slice(Math.max(0, at - 12), at).split(NEXT_PART).at(-1)!);
  for (const m of f.s.matchAll(LABEL)) {
    if (!isOurs(text, f, m.index)) continue;
    const got = limitAfter(text, f, m.index, m.index + m[0].length, m[0]);
    if (got === 'unsure' || (got && round(m.index))) return null;
    if (got) out.push(got);
  }
  for (const m of f.s.matchAll(SAID)) {
    if (!isOurs(text, f, m.index)) continue;
    const end = momentAt(f.s, m.index + m[0].length);
    const said = end && /^(?:まで|(?:が|で)?(?:締切|締め切り|〆切)|必着)(?!に|の)[^。]{0,4}。?/.exec(f.s.slice(end.to));
    if (!end || !said) continue;
    if (round(m.index)) return null;
    out.push({ date: end, start: null, quote: original(text, f, m.index, end.to + said[0].length), gap: 0 });
  }
  return out;
}

/** 一覧に載っている、窓口の受付の日付（日本時間、YYYY-MM-DD）と、題 */
export interface Listed {
  start: string | null;
  end: string | null;
  title?: string;
}

/** 書いていない年を、窓口の受付の期間（start〜end）から決める。決まらなければ null */
function dayOf(x: Moment, start: Moment | null, listed: Listed): string | null {
  if (x.y) return iso(x.y, x.m, x.d);
  if (start?.y) return iso(start.m * 100 + start.d <= x.m * 100 + x.d ? start.y : start.y + 1, x.m, x.d);
  if (!listed.start) return null;
  const y = Number(listed.start.slice(0, 4));
  const fit = [y, y + 1].map(n => iso(n, x.m, x.d)).filter(d => d >= listed.start! && d <= (listed.end ?? '9999'));
  return fit.length === 1 ? fit[0]! : null;
}

/**
 * いまの窓口の受付のことか（説明が、前の年度の窓口から書きかえられていないことがある）。
 * 期間なら、始まりの日が一覧の受付開始の日と合うもの（前後1週間まで）だけ。期限だけなら、受付開始から1週間よりあとのものだけ
 */
function isThisRound(l: Limit, end: string, listed: Listed): boolean {
  if (!listed.start) return false;
  const days = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 86_400_000;
  if (days(listed.start, end) <= 7) return false;
  const from = l.start?.y ? iso(l.start.y, l.start.m, l.start.d) : l.start ? dayOf(l.start, null, listed) : null;
  return !l.start || (!!from && Math.abs(days(listed.start, from)) <= 7);
}

/** 説明に書いてある申請の締切。1つに決まって、一覧の日付より早いときだけ */
function dueOf(text: string, listed: Listed): DetailFacts['due'] | null {
  if (!listed.end || UNSETTLED.test(flatten(text).s)) return null;
  const limits = limitsOf(text);
  if (!limits?.length) return null;
  const days = limits.map(l => dayOf(l.date, l.start, listed));
  if (days.some(d => !d) || new Set(days).size !== 1) return null;
  const date = days[0]!;
  if (date >= listed.end || !limits.every((l, k) => isThisRound(l, days[k]!, listed))) return null;
  const best = limits.reduce((a, b) => (b.gap < a.gap ? b : a));
  const time = limits.map(l => l.date.time).find(t => t && !/^(?:23:59|24:00|00:00)$/.test(t));
  return { date, ...(time ? { time } : {}), quote: tidy(best.quote) };
}

/* ---------- 受付は終わった、という文 ---------- */

/** 名前の付いた組（(?<y>…)）を、ただの組にする（1つの正規表現に、何度も入れるため） */
const plain = (source: string): string => source.replace(/\(\?<\w+>/g, '(?:');
/** 文の頭にあってよいもの：項目の印、「重要なお知らせ（令和8年3月2日更新）」 */
const OPENING = String.raw`[●■◆▼※・★☆◎○〇:]+|【(?:重要|お知らせ|重要なお知らせ|受付終了|募集終了|公募終了)】|(?:重要な)?お知らせ|\(${plain(DATE)}(?:更新|掲載|付け?|現在|時点)?\)`;
/** 理由（「予算の上限に達したため、」）。コースや地域ごとの話なら読まない */
const REASON = String.raw`(?:予算|予定|定員|上限|交付額|申請額|多数の|応募|申請)(?:(?!コース|枠|区分|類型|部門|会場|地域|[第\d,。]).){0,30}?(?:ため|ので|ことから|により)|ご?好評につき(?:まして)?|多数のご?(?:応募|申請|申込み?)(?:を|が)?(?:いただき|いただいた|あり|あった)(?:まして)?`;
/** この窓口のことを言うことば */
const OURS = String.raw`(?:本|今|当|この|同)(?:年度|補助事業|事業|補助金|助成金|奨励金|支援金|給付金|交付金|制度|公募|募集)分?|補助事業|補助金|助成金|奨励金|支援金|給付金|交付金`;
/** 申し込みと受付を言うことば（このどれかが、文に要る） */
const INTAKE = String.raw`新規|交付|支給|支援|エントリー|申請書?|申込み?|申し込み|応募|公募|募集|受付|受け付け`;
/** 終わったと言うことば（これから終わる・終わることがある、は入れない） */
const DONE = String.raw`(?:終了(?:(?:いた|致)?しました|となりました|(?:いた|致)?して(?:おり|い)ます)|締め?切(?:りました|りとなりました|らせていただきました|っております|っています|ました))(?:(?:ので|ため),?(?:お知らせ(?:いた|致)?します|ご了承(?:ください|願います)))?[。)】]*$`;
/**
 * 「受付は終了しました」と言う文に出てよいことば。1文を頭から順に当てて、全部の字をこのことばで読めたときだけ、この窓口の受付の終わりとする
 * （「見学会の募集は…」「Aコースの受付は…」「郵送による受付は…」のように、ここに無いことばが1つでもあれば、ほかのことかもしれないので読まない）
 */
const wordsOf = (year: number | null): RegExp =>
  new RegExp(
    [
      `(?<done>${DONE})`, `(?<intake>${INTAKE})`, OPENING,
      ...(year ? [`(?:令和${year - 2018}|R${year - 2018}|${year})年度分?`] : []),
      `${plain(DATE)}(?:${plain(TIME)})?(?:をもちまして|をもって|付け?で|で|に|まで(?:で|に)?)?`,
      REASON, OURS, 'すでに|既に|全て|すべて|本日|昨日|期間|手続き?', 'につきまして|について|に関しまして|に関して|の|は|が|を|も|,'
    ].join('|'),
    'y'
  );

/** 採択された人だけが使う窓口だと言う文（「こちらは、本助成金で1年目の支給決定を受けている助成事業者が、…使用する補助金申請画面です」） */
const AWARDED = /^(?:【重要】)?(?:こちら|本(?:申請)?(?:画面|フォーム|ページ|窓口)|この(?:申請)?(?:画面|フォーム|ページ|窓口))は[^。]{0,24}(?:支給決定|交付決定|採択)を受け(?:ている|た)[^。]{0,40}(?:使用する|利用する|専用の?)[^。]{0,12}(?:画面|フォーム|窓口|ページ)です。?$/;
/** いま受け付けていると言うことば。どこかにあれば、「終了しました」は、ほかの受付のこと */
const OPEN_NOW = /(?:受付|募集|公募)中|受け付けて(?:い|お)|受付して(?:い|お)|(?:随時|通年)(?:受付|募集|申請|受け付け)/;

/** 1文ずつに分ける（句点・改行・項目の印で）。at は、もとの文の何文字目から始まるか */
function sentences(text: string): { s: string; at: number }[] {
  const out: { s: string; at: number }[] = [];
  let at = 0;
  for (const s of text.split(/(?<=。)|(?<=\n)|(?=[■◆●▼※【])/)) {
    if (s.trim()) out.push({ s: s.trim(), at });
    at += s.length;
  }
  return out;
}

/** 見出しのあとに、きょうからあとの日付があるか（まだ受け付けている回がある） */
function stillOpen(text: string, listed: Listed, today: string): boolean {
  const f = flatten(text);
  if (OPEN_NOW.test(f.s)) return true;
  for (const m of f.s.matchAll(LABEL)) {
    if (!isOurs(text, f, m.index)) continue;
    const from = m.index + m[0].length;
    const part = f.s.slice(from, from + 90).split(/[■◆●▼【]/)[0]!;
    let start: Moment | null = null;
    for (const x of momentsIn(f.s, from, from + part.length)) {
      const d = dayOf(x, start, listed);
      if (!d || d >= today) return true;
      if (x.y) start = x;
    }
  }
  return false;
}

/** 窓口の年度：題の年度、書いていなければ、受付の始まった日の年度 */
function yearOf(listed: Listed): number | null {
  const t = /(?:令和|R)(\d+)年度|(20\d\d)年度/.exec(flatten(listed.title ?? '').s);
  if (t) return t[1] ? 2018 + Number(t[1]) : Number(t[2]);
  return listed.start ? Number(listed.start.slice(0, 4)) - (listed.start.slice(5) < '04-01' ? 1 : 0) : null;
}

function overOf(text: string, listed: Listed, today: string): string | null {
  // まだ始まっていない窓口の説明が言う「終了」は、前の回のこと
  if (listed.start && listed.start > today) return null;
  const words = wordsOf(yearOf(listed));
  for (const { s, at: from } of sentences(text)) {
    const flat = flatten(s).s;
    if (AWARDED.test(flat)) return tidy(s);
    let intake = false;
    for (let at = 0; at < flat.length; ) {
      words.lastIndex = at;
      const m = words.exec(flat);
      if (!m) break;
      if (m.groups!.done) {
        // その文のある項目（「■説明会」「■Aコース」）と、すぐあとのかっこ書き（「（第1期）」）が、ほかの受付のことを言っていないか
        const before = flatten(text.slice(Math.max(0, from - 120), from)).s;
        const note = /^\([^)]{0,30}\)/.exec(flatten(text.slice(from + s.length, from + s.length + 40)).s)?.[0] ?? '';
        const part = partBefore(before, before.length) + note;
        if (intake && !OTHER_PART.test(part) && !ROUND.test(part) && !stillOpen(text, listed, today)) return tidy(s);
        break;
      }
      intake ||= !!m.groups!.intake;
      at = words.lastIndex;
    }
  }
  return null;
}

/* ---------- 残す文 ---------- */

/** 残す文の長さの上限（文字）。説明の文は、ふつう1文で100字に届かない */
export const QUOTE_MAX = 120;
/** これより長い行のあとの改行は、文の途中で行を変えたもの（見出しは、これより短い） */
const WRAPPED = 16;
/** 残す文の形：改行や空白は1つの空白に、文の途中で行を変えただけの所は詰める。長すぎるものは切る */
function tidy(s: string): string {
  const one = s
    .trim()
    .split(/\s+/)
    .reduce((a, b) => a + (a.length - (a.lastIndexOf(' ') + 1) >= WRAPPED && /[^\x00-\x7f]$/.test(a) && /^[^\x00-\x7f]/.test(b) ? '' : ' ') + b);
  return one.length <= QUOTE_MAX ? one : `${one.slice(0, QUOTE_MAX - 1)}…`;
}

/**
 * 説明から、受付の終わりを読む。listed は、一覧に載っている受付の日付と題。
 * today は読んだ日で、「受付は終了いたしました」が、いまの受付のことかを見るのに使う（まだ来ていない締切が書いてあれば、別の受付のこと）
 */
export function factsOf(detail: string, listed: Listed, today: string): DetailFacts {
  const over = overOf(detail, listed, today);
  if (over) return { over };
  const due = dueOf(detail, listed);
  return due ? { due } : {};
}
