/**
 * 締切の日を言って聞かれた質問を読む（「明日締切の補助金は？」「12月中に締め切るものは？」「来年1月に締め切る東京都の補助金は？」）。
 * いつからいつまでに締め切るものを聞いているかと、日のことばを外した残りの質問を返す（答えは grantTopic.ts の dueAnswer）。
 *
 *   ・読むのは、日のことばが「締切」「までの」とつながっているときだけ。「年内に申請できる補助金」は、いま受付中のもののことなので、読まない
 *   ・「12月25日に締め切る」は、その日だけ。「12月25日までに締め切る」は、きょうからその日まで。「1月以降に締め切る」は、そこから先
 *   ・「今週」は、きょうから日曜日まで。「来週」は、次の月曜日から日曜日まで。「今月」「12月」は、その月の終わりまで（きょうより前は入れない）
 *   ・「1月から3月に」「12月20日から25日に」は、はじめの日から終わりの日まで
 *   ・「来月も申し込める」は、来月になっても受け付けているもの（来月の1日以降に締め切るもの）
 *   ・「1月でいちばん早く締め切る」の「いちばん早く」は、外して読む（答えの一覧は、締切の近い順）
 *   ・年を言わない月日と月は、これから来るほう。12月17日に聞かれた「3月10日締切」は、次の3月。ただし、過ぎたばかりの日と月
 *     （「12月10日締切」、1月に聞かれた「12月締切」）は、次の回のこととは読まない（null）
 */
import { dayText, daysBetween, parseYmd } from '../lib/dates.ts';

export interface Due {
  /** 締め切る日の、はじめと終わり（'YYYY-MM-DD'。どちらも入れる）。「以降」なら、終わりは OPEN_END */
  from: string;
  to: string;
  /** 日のことばを外した質問（「今月締切の省エネの補助金は？」→「省エネの補助金は？」。「今月締切のものは？」なら、「補助金」を補って「補助金は？」） */
  rest: string;
  /** 補助金と言っていないので、補ったか */
  guessed?: true;
}

/** 「1月以降に締め切る」の、終わりの日の代わり */
const OPEN_END = '9999-12-31';

type Span = readonly [from: string, to: string];
interface Now {
  today: string;
  y: number;
  m: number;
  d: number;
  /** 今週の日曜日 */
  sunday: string;
}

const add = (ymd: string, days: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const ymdOf = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
/** y年m月の終わりの日（m が12を超えたら、次の年） */
const monthEnd = (y: number, m: number): string => ymdOf(y, m + 1, 0);
const one = (day: string): Span => [day, day];
/** きょうより前の日を外す（ぜんぶ過ぎていれば null） */
const ahead = ([from, to]: Span, { today }: Now): Span | null => (to < today ? null : [from < today ? today : from, to]);

/** 年の言い方（「2027年」「令和9年」「来年の」）。言わなければ undefined */
const YEAR = '((?:\\d{4}|(?:令和|R)(?:\\d{1,2}|元))年の?|(?:再来年|来年|今年|ことし)の?)?';
function yearOf(said: string | undefined, { y }: Now): number | undefined {
  if (!said) return undefined;
  const [, ad, era] = /^(?:(\d{4})|(?:令和|R)(\d{1,2}|元))/.exec(said) ?? [];
  if (ad) return Number(ad);
  if (era) return 2018 + (era === '元' ? 1 : Number(era));
  return y + (said.startsWith('再来年') ? 2 : said.startsWith('来年') ? 1 : 0);
}

/** 過ぎたばかりの月日とみる、いちばん長い日数（およそ3か月）。これより前に過ぎていれば、次に来るほうのこと */
const JUST_PAST = 92;
/** 月日や月（at。年ごとの、その終わりの日）が、どの年のことか。年を言わなければ（year が無ければ）これから来る年で、過ぎたばかりなら null。無い日も null */
function whichYear(year: number | undefined, at: (y: number) => string | null, { today, y }: Now): number | null {
  if (year) return (at(year) ?? '') >= today ? year : null;
  const past = [y - 1, y].filter(yy => (at(yy) ?? today) < today).at(-1);
  if (past && (daysBetween(at(past)!, today) ?? 0) <= JUST_PAST) return null;
  return [y, y + 1].find(yy => (at(yy) ?? '') >= today) ?? null;
}

/** 月日。無い日（2月30日）は null */
function dayOf(said: string | undefined, month: string, day: string, now: Now): Span | null {
  const at = (y: number): string | null => {
    const ymd = `${y}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    return ymdOf(y, Number(month), Number(day)) === ymd ? ymd : null;
  };
  const y = whichYear(yearOf(said, now), at, now);
  return y ? one(at(y)!) : null;
}
/** 月と、その中の言い方（part：「末」「上旬」「中旬」「下旬」「前半」「後半」。月の全体なら無い） */
function monthOf(said: string | undefined, month: string, part: string | undefined, now: Now): Span | null {
  const m = Number(month);
  const y = m < 1 || m > 12 ? null : whichYear(yearOf(said, now), yy => partOf(yy, m, part)[1], now);
  return y ? ahead(partOf(y, m, part), now) : null;
}
function partOf(y: number, m: number, part: string | undefined): Span {
  const last = monthEnd(y, m);
  const day = (d: number): string => ymdOf(y, m, d);
  switch (part) {
    case '末':
    case '末日':
      return one(last);
    case '上旬':
      return [day(1), day(10)];
    case '中旬':
      return [day(11), day(20)];
    case '下旬':
      return [day(21), last];
    case '前半':
      return [day(1), day(15)];
    case '後半':
      return [day(16), last];
    default:
      return [day(1), last];
  }
}
const PART = '(?:の?(末日?|上旬|中旬|下旬|前半|後半))?(?:中|いっぱい)?';

/** 数字か、99までの漢数字（「三」「十」「二十」）の数 */
function numberOf(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  const digit = (c: string): number => '一二三四五六七八九'.indexOf(c) + 1;
  const [tens = '', ones = ''] = s.includes('十') ? s.split('十') : [undefined, s];
  return (s.includes('十') ? (tens ? digit(tens) : 1) * 10 : 0) + (ones ? digit(ones) : 0);
}
/** きょうから、n 日・n 週間・n か月のあいだ */
function within(n: number, unit: string, { today, y, m, d }: Now): Span {
  if (unit === '日') return [today, add(today, n)];
  if (unit === '週間') return [today, add(today, n * 7)];
  const end = monthEnd(y, m + (unit === '年' ? n * 12 : n));
  return [today, `${end.slice(0, 8)}${String(Math.min(d, Number(end.slice(8)))).padStart(2, '0')}`];
}

/** 週のことばの、今週からのずれ */
const WEEKS: Record<string, number> = { 今週: 0, 来週: 1, 再来週: 2, さ来週: 2 };
const WEEK = '(今週|来週|[再さ]来週)';
/** 曜日。「来週の金曜」はその週の、週を言わなければ（「金曜締切」）、きょうからあとのはじめのもの */
function weekday(week: string | undefined, day: string, { today, sunday }: Now): Span | null {
  const nth = '月火水木金土日'.indexOf(day);
  const at = add(sunday, nth - 6 + 7 * (WEEKS[week ?? ''] ?? 0));
  if (at >= today) return one(at);
  return week ? null : one(add(at, 7));
}
/** 年度（4月から3月まで）。終わりだけを言ったら（「年度末」）、その日 */
const fiscal = (y: number, end: boolean, now: Now): Span | null => (end ? ahead(one(`${y + 1}-03-31`), now) : ahead([`${y}-04-01`, `${y + 1}-03-31`], now));

/** 日のことばと、それが言うはじめと終わりの日。上から順に見る */
const DAYS: readonly (readonly [string, (m: readonly (string | undefined)[], now: Now) => Span | null])[] = [
  ['(?:今日|きょう|本日)中?', (_, { today }) => one(today)],
  ['(?:明後日|あさって)', (_, { today }) => one(add(today, 2))],
  ['(?:明日中?|あした|あす)', (_, { today }) => one(add(today, 1))],
  [
    `(?:${WEEK}の?)?週末|(今|来|[再さ]来)週末`,
    ([, week, w], now) => {
      const sun = add(now.sunday, 7 * (WEEKS[week ?? `${w ?? '今'}週`] ?? 0));
      return ahead([add(sun, -1), sun], now);
    }
  ],
  [`(?:${WEEK}の?)?([月火水木金土日])曜日?`, ([, week, day = ''], now) => weekday(week, day, now)],
  [`${WEEK}(?:中|いっぱい)?`, ([, week = ''], now) => ahead([add(now.sunday, 7 * WEEKS[week]! - 6), add(now.sunday, 7 * WEEKS[week]!)], now)],
  [`(今月|来月|[再さ]来月)${PART}`, ([, which, part], now) => ahead(monthSpan(which === '今月' ? 0 : which === '来月' ? 1 : 2, part, now), now)],
  ['(?<![\\d来先])月末日?', (_, { y, m }) => one(monthEnd(y, m))],
  [`(?:(\\d{4})|(?:令和|R)(\\d{1,2})|(今|来))?年度(末|内|中)?`, ([, ad, era, which, part], now) => fiscal(ad ? Number(ad) : era ? 2018 + Number(era) : (now.m < 4 ? now.y - 1 : now.y) + (which === '来' ? 1 : 0), part === '末', now)],
  [`${YEAR}(\\d{1,2})月(\\d{1,2})日(?:\\([月火水木金土日]曜?日?\\))?`, ([, y, m = '', d = ''], now) => dayOf(y, m, d, now)],
  ['(?:(\\d{4})/)?(\\d{1,2})/(\\d{1,2})(?:\\([月火水木金土日]曜?日?\\))?', ([, y, m = '', d = ''], now) => dayOf(y && `${y}年`, m, d, now)],
  [`${YEAR}(\\d{1,2})月${PART}`, ([, y, m = '', part], now) => monthOf(y, m, part, now)],
  [`${YEAR}(?:大晦日|大みそか|おおみそか)`, ([, y], now) => dayOf(y, '12', '31', now)],
  ['年明け|年始', (_, now) => monthOf(undefined, '1', undefined, now)],
  ['年末', (_, { y }) => one(`${y}-12-31`)],
  ['年内|(?:今年|ことし)中?', (_, { today, y }) => [today, `${y}-12-31`]],
  ['来年中?', (_, { y }) => [`${y + 1}-01-01`, `${y + 1}-12-31`]],
  ['(\\d{1,3}|[一二三四五六七八九十]{1,3})(日|週間|(?:か|カ|ヶ|ヵ|ケ|箇)月|年)以内', ([, n = '', unit = ''], now) => within(numberOf(n), unit, now)],
  ['(?:あと|これから|この先|向こう)(\\d{1,3}|[一二三四五六七八九十]{1,3})(日|週間|(?:か|カ|ヶ|ヵ|ケ|箇)月|年)', ([, n = '', unit = ''], now) => within(numberOf(n), unit, now)],
  ['(?:あと|これから|この先|向こう)半年|半年以内', (_, now) => within(6, 'か月', now)]
];
const monthSpan = (ahead: number, part: string | undefined, { y, m }: Now): Span => (m + ahead > 12 ? partOf(y + 1, m + ahead - 12, part) : partOf(y, m + ahead, part));
const DAY = DAYS.map(([re]) => re).join('|');
/** はじめの日と終わりの日のあいだ（「12月20日から25日」「1月〜3月」） */
const FROM_TO = '(?:から|[~〜～])';
const SPANS = DAYS.map(([re, span]) => ({ re: new RegExp(`^(?:${re})$`), span }));

const NOUN = '(?:補助金|助成金|奨励金|支援金|補助|助成|公募)';
const CLOSE = '(?:(?:申請|応募|受付|募集|公募|提出)の?)?(?:締め?切り?|しめきり|〆切り?|期限(?!切れ|付き|内|な[しい]|無[しい]|の?定め))';
/** 締め切ること（「締切」「締め切られる」「受付が終わる」） */
const CLOSES = `(?:受付が|募集が)?[、\\s]*(?:${CLOSE}(?:になる|となる|を迎える|が来る|がくる|られる|る|だ|日)?|(?:受付|募集|公募)?(?:終わる|終了する|終了))`;
/** 日のあとの、締め切ること（「明日締切の」「今月で締め切られる」「12月25日が締切の」「今日までの」「今月の補助金の締切」「今月末までに締め切る」「1月以降に締め切る」） */
const AFTER_DAY = `(?:(?:(?<until>まで(?:に|で)?)|(?<since>以降|以後)(?:に|の|が)?|(?:に|で|が|は|の(?:${NOUN}の)?)?)${CLOSES}|まで(?=の|$|[?、\\s]))`;
/**
 * 日と締切を言う所。前に名詞があれば（「補助金で今週締切のものは？」「補助金のうち、今月締め切るのは？」）、つなぐことばも、
 * あとの「の」「もの」も入れて、外せば「補助金は？」になるように
 */
const PHRASE = new RegExp(
  `(?:(?<=${NOUN})(?:の(?:中|なか|うち)?)?(?:で|に|は|が)?[、\\s]*)?(?:${CLOSE}日?(?:が|は|の)[、\\s]*(?:(?<laterFrom>${DAY})${FROM_TO})?(?<later>${DAY}|(?<=${FROM_TO})\\d{1,2}日)(?!${FROM_TO})(?:(?<by>まで)|(?<onward>以降|以後)|中)?|(?:(?<start>${DAY})${FROM_TO})?(?<first>${DAY}|(?<=${FROM_TO})\\d{1,2}日)${AFTER_DAY})(?:なの(?=は|が|を|って|$|[?])|の?(?:もの|やつ|制度)|の)?`,
  'u'
);
/** 日のことばの前に、読み取れなかった日のことばが残っているか（「去年の12月締切の」） */
const DAY_LEFT = /(?:去年|昨年|先月|先週|前の?年|[年月日週曜末]|ごろ|頃)の?$/;
/** 「今週締切のものは？」「東京都の今月の締切は？」のように、補助金と言っていないとき：前と後ろに、ほかの主語（「ふるさと納税は」「意見募集は」）が無いか */
const NO_SUBJECT = [/(?:^|[のでに])[、\s]*$/, /^(?:[ぁ-ん、。?!\s]|何|教|一覧|件)*$/] as const;

const APPLY = '(?:申し?込|申請|応募|出せ|間に合)';
/** 「今月申請できる」「年内に申し込める」：いま受け付けているもののこと */
const FROM_NOW = new RegExp(`(?:今日|きょう|本日|今週|今月|今年度?|ことし|年度?内)中?(?:に|で|も)?(?=${APPLY})`, 'gu');
const PAST_DAY = '昨日|きのう|おととい|先週|先月|去年|昨年';
const SAYS_DAY = new RegExp(
  `(?:${DAY}|${PAST_DAY}|[月日])(?:ごろ|頃|まで)?(?:まで|に|で|の|が|は|以降|以後)*(?:${CLOSES}|${APPLY})|${CLOSE}日?(?:が|は|の)[、\\s]*(?:${DAY}|${PAST_DAY})`,
  'u'
);
/**
 * 締切や申請の日を言っているか（読めたかどうかは見ない）。readDue が読めなかったとき（「12月20日ごろ締切の」「昨日締切だった」「12月25日までに申し込める」
 * 「令和8年3月締切の」：過ぎた日）に、一覧がその日では絞っていないと言うため
 */
export const saysDay = (question: string): boolean => SAYS_DAY.test(question.normalize('NFKC').replace(FROM_NOW, ''));

/** 締め切る日の言い方：「12月18日（金）に」「12月31日（木）までに」（きょうから）「2027年1月1日（金）から1月31日（日）までに」「2027年1月1日（金）以降に」 */
export function dueText({ from, to }: Pick<Due, 'from' | 'to'>, today: string): string {
  if (from === to) return `${dayText(to, today)}に`;
  if (to === OPEN_END) return `${dayText(from, today)}以降に`;
  // 終わりの日の年は、はじめの日と同じなら書かない
  return from <= today ? `${dayText(to, today)}までに` : `${dayText(from, today)}から${dayText(to, from)}までに`;
}

/** いちばん早いもの、という言い方（「1月でいちばん早い締切の」「2月で最初に締め切る」） */
const FIRST = /(?:(?:いちばん|一番|最も|もっとも)(?:早く|早い|はやく|はやい|先に|近い|近く)|最初に|真っ先に)[、\s]*/g;
/** 「来月も申し込める」「1月になってもまだ間に合う」：その日になっても、受け付けているもの */
const STILL = new RegExp(`(?<day>${DAY})(?:に(?:入って|なって)?)?(?:も|でも)[、\\s]*(?:まだ)?[、\\s]*${APPLY}[ぁ-ん]*`, 'u');

/** 質問が、締め切る日を言っているか。日のことばが無い・読めない・過ぎた日なら null */
export function readDue(question: string, today: string): Due | null {
  const q = question.normalize('NFKC').trim().replace(FIRST, '');
  const hit = PHRASE.exec(q);
  const ymd = parseYmd(today);
  if (!ymd) return null;
  const now: Now = { today, ...ymd, sunday: add(today, (7 - new Date(`${today}T00:00:00Z`).getUTCDay()) % 7) };
  const still = hit ? null : STILL.exec(q);
  if (still) {
    const said = still.groups!.day!;
    const read = SPANS.find(s => s.re.test(said));
    const from = read?.span(read.re.exec(said) ?? [], now)?.[0];
    const rest = q.slice(0, still.index) + q.slice(still.index + still[0].length);
    // きょうも入る日（「今月も申し込める」）は、いま受け付けているもののこと
    return from && from > today && !DAY_LEFT.test(q.slice(0, still.index)) && new RegExp(NOUN).test(rest) ? { from, to: OPEN_END, rest } : null;
  }
  if (!hit || DAY_LEFT.test(q.slice(0, hit.index))) return null;
  const { later, laterFrom, first, until, by, since, onward } = hit.groups ?? {};
  const start = laterFrom ?? hit.groups?.start;
  const spanOf = (said: string): Span | null => {
    const read = SPANS.find(s => s.re.test(said));
    return read ? read.span(read.re.exec(said) ?? [], now) : null;
  };
  const begin = start ? spanOf(start) : null;
  // 「12月20日から25日」の「25日」は、はじめの日と同じ月
  const last = later ?? first ?? '';
  const day = start && /^\d{1,2}日$/.test(last) ? parseInt(last, 10) : 0;
  const span = day && begin ? one(`${begin[0].slice(0, 8)}${String(day).padStart(2, '0')}`) : spanOf(last);
  if (!span || (start && (!begin || begin[0] > span[1]))) return null;
  const [head, tail] = [q.slice(0, hit.index), q.slice(hit.index + hit[0].length)];
  const guessed = !new RegExp(NOUN).test(head + tail);
  if (guessed && !(NO_SUBJECT[0].test(head) && NO_SUBJECT[1].test(tail))) return null;
  // 「3月までの」も、きょうからその終わりまで。「12月25日までの」は、締切がその日のもの（一覧の「12月25日まで」と同じ言い方）
  const till = until || by || (span[0] !== span[1] && /まで/.test(hit[0]));
  return {
    // 「…までに締め切る」は、きょうから。「…以降に」は、そこから先
    from: begin ? begin[0] : till ? today : span[0],
    to: since || onward ? OPEN_END : span[1],
    // 何の締切かを言わなければ（「今週締切のものは？」「今月の締切は？」）、補助金のこと
    rest: guessed ? `${head}補助金${tail}` : head + tail,
    ...(guessed ? { guessed: true as const } : {})
  };
}
