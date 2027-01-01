/**
 * 「政策の動き」のページの中身：何が、いつから、いくらから、いくらに変わるか。
 *
 * もとは、人が公式の本文や資料で確かめて書いた「変わること」（動きの changes。data/updates/curated.json）と、国会の議案の記録（matters.json）。
 * どこに出すかは、いまの段階で決める（動きの文からは決めない）：
 *   決まったこと       … 国会で成立した法律。いちばん新しい国会の全部と、それより前の国会の、これから始まるもの・始まったばかりのもの
 *   政府の案           … 閣議で決めた予算・税の案と、内閣が出して、国会で話し合っている法律案。まだ決まりではない
 *   決まっていないこと … 議員が出した案で、法律になっていないもの。成立しなかった案は、どの党の案も、同じ形で全部
 *   意見を出せること   … 受付中の意見募集
 *   そのほかの発表     … 上のどれにも出していないもの。中身（何が変わる・だれに・いつから）の書かれた大事なものを先に、のこりは日ごと
 * 「変わること」がまだ書かれていない法律と案は、題だけを1行で並べる（抜かない）。
 * 「あと何日」「始まっています」「この国会で」は、きょう（画面の日）と記録から出す。データには書かない。
 * 「AIに聞く」も、どこに出すものか（placeOf）と、行の名前・まとめ方（ChangesPage）を、ここから読む。
 */
import * as words from '../../../shared/changeWords.ts';
import { billNo } from '../../../shared/billNo.ts';
import { billSession, hasPassed, latestSession, sessionOf, type SessionLaws } from '../../../shared/session.ts';
import type { Model } from '../data/model.ts';
import type { Change, ChangeStart, DietSession, Matter, UpdateItem } from '../types.ts';
import { aiMarked } from './aiMark.ts';
import { dayParts, dayPlain, dayText, daysBetween, fyOf, jstDayOf } from './dates.ts';
import { COUNT_DAYS } from './due.ts';
import { NEWS_DAYS } from './homeNews.ts';
import { staleOf } from './stale.ts';
import { aiTitle, callState, endWord, groupByDay, isPassedLaw, matterStop, safeLinks, STOPPED, twinSeen, type CallState, type DayGroup } from './updates.ts';

/* ---------- いつから ---------- */

/** これから／日が分からない／始まっている／終わった */
export type Phase = 'ahead' | 'unknown' | 'begun' | 'ended';

export interface StartView {
  /** 上の小さな行：「2027年」「始まる日は」。無ければ '' */
  top: string;
  /** 大きな字：「4月1日」「2027年度」「6月まで」「未定」 */
  main: string;
  /** 下の小さな行：「（木）から」「に始まります」「1年間」。無ければ '' */
  sub: string;
  /** きょうから見て：「あと91日」「始まっています」。言えなければ null（決まったことだけに言う） */
  state: string | null;
  phase: Phase;
  /** 並べるときの日。日の分からないものは null */
  sort: string | null;
}

const NONE: Pick<StartView, 'state' | 'sort'> = { state: null, sort: null };

/** その日まで、あと何日か（「あと91日」）。100日より先は、日付のほうが分かりやすいので言わない（lib/due.ts の COUNT_DAYS） */
const countText = (n: number, tail: string): string | null => (n === 0 ? `きょう${tail}` : n === 1 ? `あした${tail}` : n <= COUNT_DAYS ? `あと${n}日` : null);

/**
 * いつからの列。この列では、きょうと同じ年でも、年を書く（始まる年は、いちばん知りたいことの1つ。docs/dates.md）。
 * decided は、決まったこと（成立した法律）か：案には「あと何日」「始まっています」を言わず、始まったものとしても数えない（書いてある日が来ても、
 * 決まるまでは始まらない）。once は、その日だけのこと（投票日。「から」を付けない）
 */
export function startView(s: ChangeStart | undefined, today: string, opt: { decided: boolean; once?: boolean }): StartView | null {
  const v = startOn(s, today, !!opt.once);
  if (!v || opt.decided) return v;
  return { ...v, state: null, phase: v.phase === 'ended' ? 'ended' : v.sort ? 'ahead' : 'unknown' };
}

function startOn(s: ChangeStart | undefined, today: string, one: boolean): StartView | null {
  if (!s) return null;
  const over = !!s.until && today > s.until;
  const note = s.note ?? '';
  const day = dayParts(s.on);
  if (s.on && day) {
    const next = dayParts(s.and);
    const once = one || !!next;
    const second = next ? `と${next.m === day.m ? `${next.d}日` : next.md}（${next.dow}）` : '';
    const at = { top: `${day.y}年`, main: day.md, sub: once ? `（${day.dow}）${second}` : `（${day.dow}）から` };
    if (once) {
      const to = today <= s.on ? s.on : s.and && today <= s.and ? s.and : null;
      if (!to) return { ...at, state: '終わりました', phase: 'ended', sort: s.on };
      const left = countText(daysBetween(today, to) ?? 0, 'です');
      return { ...at, state: left && to !== s.on ? `${next!.d}日は、${left}` : left, phase: 'ahead', sort: to };
    }
    const n = daysBetween(today, s.on) ?? 0;
    if (n > 0) return { ...at, state: countText(n, 'から'), phase: 'ahead', sort: s.on };
    return { ...at, state: over ? '終わりました' : n === 0 ? 'きょうから' : '始まっています', phase: over ? 'ended' : 'begun', sort: s.on };
  }
  const month = /^(\d{4})-(\d{2})$/.exec(s.month ?? '');
  if (month) {
    const at = { top: `${month[1]}年`, main: `${Number(month[2])}月から`, sub: note, sort: `${s.month}-01` };
    if (today < at.sort) return { ...at, state: null, phase: 'ahead' };
    // その月のあいだは、もう始まったかが分からない（日は決まっていない）ので、何も言わない
    return { ...at, state: over ? '終わりました' : today.slice(0, 7) > s.month! ? '始まっています' : null, phase: over ? 'ended' : 'begun' };
  }
  if (s.fy !== undefined) {
    const from = `${s.fy}-04-01`;
    const at = { top: '', main: `${s.fy}年度`, state: null, sort: from };
    if (today < from) return { ...at, sub: note || 'から', phase: 'ahead' };
    // その年度のうちは、もう始まったかが分からない。終わる日が決まっていれば、いつまでかを言う
    const end = dayParts(s.until);
    if (over) return { ...at, sub: note, state: '終わりました', phase: 'ended' };
    return { ...at, sub: note || (end ? `${end.m}月まで` : 'から'), phase: today < `${s.fy + 1}-04-01` ? 'unknown' : 'begun' };
  }
  const by = dayParts(s.by);
  if (s.by && by) {
    const at = { top: `${by.y}年`, sort: s.by };
    return today <= s.by
      ? { ...at, main: `${by.m}月まで`, sub: 'に始まります', state: null, phase: 'ahead' }
      : { ...at, main: `${by.m}月までに`, sub: '', state: over ? '終わりました' : '始まっています', phase: over ? 'ended' : 'begun' };
  }
  return s.none ? { ...NONE, top: '始まる日は', main: s.none, sub: note, phase: 'unknown' } : null;
}

/** 段階の線の、いちばん右（はじまる日）：「2027年4月1日」「2028年6月までに」「2027年度」「日は未定」 */
export function startPlain(s: ChangeStart, today: string): string {
  const day = dayParts(s.on);
  if (s.on && day) {
    const next = dayParts(s.and);
    return dayPlain(s.on, today) + (next ? `・${next.m === day.m ? `${next.d}日` : next.md}` : '');
  }
  const ym = /^(\d{4})-(\d{2})/.exec(s.month ?? s.by ?? '');
  if (ym) return `${ym[1]}年${Number(ym[2])}月${s.by ? 'までに' : ''}`;
  if (s.fy !== undefined) return `${s.fy}年度`;
  return `日は${s.none ?? '未定'}`;
}

/** 文の中で言う、始まる日（shared/changeWords.ts の startWords）。日が決まっていなければ '' */
export const startWords = (c: Pick<Change, 'label' | 'start'>, today: string): string => words.startWords(c, d => dayText(d, today), today);
/** 始まる日。決まっていない・書かれていないなら、そのこと（shared/changeWords.ts の startSay） */
export const startSay = (c: Pick<Change, 'label' | 'start'>, today: string): string => words.startSay(c, d => dayText(d, today), today);

/**
 * 始まる日が、from から to のあいだに入るか。1か月より短いあいだを聞かれたときは、その月に始まると書いてあるものだけ
 * （「2027年度」「2027年6月までに」は、その月に始まるとは決まっていない）
 */
export function startsIn(s: ChangeStart | undefined, from: string, to: string): boolean {
  if (!s) return false;
  const within = (d: string | undefined): boolean => !!d && from <= d && d <= to;
  if (within(s.on) || within(s.and)) return true;
  if (s.month) return from.slice(0, 7) <= s.month && s.month <= to.slice(0, 7);
  return from.slice(0, 7) !== to.slice(0, 7) && (within(s.fy === undefined ? undefined : `${s.fy}-04-01`) || within(s.by));
}

/* ---------- いくらから、いくらに ---------- */

/** 変わったあとの見せ方：num は数を大きく、word は短いことばを大きく（「無料」）、text は句（「国の許可が要る区域をつくる」） */
export interface ToFace {
  kind: 'num' | 'word' | 'text';
  parts: { t: string; big: boolean }[];
}

/** 数のほかの字が、この長さまでなら、数を大きく見せる（「月18.2万円」「年3,000円から9,400円」）。それより長いものは、句として読ませる */
const NUM_REST = 9;
const NUMBER = /(\d[\d,]*(?:\.\d+)?)/;

export function toFace(to: string): ToFace {
  // 日付では、年だけを大きく（「2032年3月31日」）
  const date = /^(\d{4})(年\d{1,2}月\d{1,2}日.*)$/.exec(to);
  if (date && to.length <= 12) return { kind: 'num', parts: [{ t: date[1]!, big: true }, { t: date[2]!, big: false }] };
  if (/\d/.test(to) && to.replace(/[\d,.]/g, '').length <= NUM_REST) {
    return { kind: 'num', parts: to.split(NUMBER).filter(Boolean).map(t => ({ t, big: /^\d/.test(t) })) };
  }
  return { kind: to.length < 5 ? 'word' : 'text', parts: [{ t: to, big: false }] };
}

/** 変わる前の額の上に付けることば：始まるまでは「いま」、始まったあとは「前は」 */
export const fromWord = (start: StartView | null): string => (start && (start.phase === 'begun' || start.phase === 'ended') ? '前は' : 'いま');

/** 新しくつくるものの札 */
export const toLabel = (c: Pick<Change, 'label'>): string => c.label ?? '新しく';

/** 1行の文で言う、いくらから、いくらに：「8%から1%に」「年3,000円から9,400円を上乗せ」（shared/changeWords.ts） */
export const changeSay = words.changeSay;

/* ---------- 並べるもの ---------- */

/** 1件ずつの行（変わること1つ） */
export interface ChangeRow {
  /** 行の名前（画面の id に使う）：動きのID。1つの動きの2つめからは「…~2」 */
  key: string;
  /** 画面に出す名前（変わることの名前）。話し合っている案に、同じ名前のものがほかにもあれば、見分けることばを添えたもの（apart） */
  name: string;
  u: UpdateItem;
  c: Change;
  /** 属する案件（法律・予算）。無ければ、その動きだけの案件 */
  m: Matter | null;
  start: StartView | null;
}

/** 1行だけで並べるもの：小さな法律、中身をまだ書いていない法律と案、成立しなかった案 */
export interface ChangeLine {
  key: string;
  name: string;
  /** 何が変わるか（「給料の額を変える」）。書かれていなければ '' */
  to: string;
  /** どうなったか（「参議院で否決」）。成立しなかった案だけ */
  end: string;
  u: UpdateItem | null;
  c: Change | null;
  m: Matter | null;
  start: StartView | null;
}

export interface LineGroup {
  title: string;
  lines: ChangeLine[];
}

/** 動き1件の、変わることの行の名前と、行の名前から動き（か案件）のID（shared/changeWords.ts。AIのサーバーも、行をこの名前で言う） */
export const { rowKey, idOfKey } = words;
/** 中身がいくつもある動き（予算案・税制改正の大綱）の、行の名前が指す1つ。中身が1つだけの動きや、ほかの動きの行なら null */
export function changeOfKey(u: UpdateItem, key: string | null): Change | null {
  if (!key || idOfKey(key) !== u.id || (u.changes?.length ?? 0) < 2) return null;
  return u.changes![Number(/~(\d+)$/.exec(key)?.[1] ?? 1) - 1] ?? null;
}

const PHASE_ORDER: Readonly<Record<Phase, number>> = { ahead: 0, unknown: 1, begun: 2, ended: 3 };
const phaseOf = (r: ChangeRow): Phase => r.start?.phase ?? 'unknown';
/** 大事な順。同じなら新しい順、それも同じなら、動きに書いてある順（sort は、同じものの順を変えない） */
const weightier = (a: ChangeRow, b: ChangeRow): number => b.u.importance - a.u.importance || (a.u.date < b.u.date ? 1 : a.u.date > b.u.date ? -1 : 0);
const sooner = (a: ChangeRow, b: ChangeRow): number => {
  const x = a.start?.sort ?? '9999';
  const y = b.start?.sort ?? '9999';
  return x < y ? -1 : x > y ? 1 : 0;
};
/** 始まっているか（終わったものも） */
const hasBegun = (r: { start: StartView | null }): boolean => r.start?.phase === 'begun' || r.start?.phase === 'ended';
/** 新しく始まったものから。始まった日の分からないものは、そのあと */
const newer = (a: Pick<ChangeRow, 'start'>, b: Pick<ChangeRow, 'start'>): number => {
  const x = a.start?.sort ?? '';
  const y = b.start?.sort ?? '';
  return x > y ? -1 : x < y ? 1 : 0;
};
/** 決まったこと：始まる日が近い順。日の分からないものは、そのあと。もう始まっているものは、いちばん下（新しく始まったものから） */
const byStart = (a: ChangeRow, b: ChangeRow): number =>
  PHASE_ORDER[phaseOf(a)] - PHASE_ORDER[phaseOf(b)] || (phaseOf(a) === 'ahead' ? sooner(a, b) : phaseOf(a) === 'begun' ? newer(a, b) : 0) || weightier(a, b);

/** 暮らしに広くかかわる順の段（動きの大事さ）。はじめから出す行は、上の段のものから選ぶ */
const TIERS = [80, 70, 60, 0];
/**
 * 出す順に並んだもの（list）から、暮らしに広くかかわるものを max 件まで選ぶ（順は変えない）。上の段から、先にあるものを。同じ日のものは、半分まで
 * （4月1日のように、いくつも重なる日だけで埋まらないように）。足りなければ、残りを先にあるものから
 */
export function widest<T>(list: readonly T[], max: number, of: (x: T) => { weight: number; day: string }): T[] {
  const got = new Set<T>();
  const onDay = new Map<string, number>();
  for (const tier of TIERS) {
    for (const x of list) {
      const { weight, day } = of(x);
      const n = onDay.get(day) ?? 0;
      if (got.size >= max || got.has(x) || weight < tier || n >= Math.ceil(max / 2)) continue;
      got.add(x);
      onDay.set(day, n + 1);
    }
  }
  for (const x of list) if (got.size < max) got.add(x);
  return list.filter(x => got.has(x));
}
/** 変わることを、決まったことと同じ順（これから始まるものを、近い順に。日の分からないもの、もう始まっているものは、あと）に並べるときの、くらべることば */
export const startOrder = (s: ChangeStart | undefined, today: string): string => {
  const v = startView(s, today, { decided: true });
  return `${PHASE_ORDER[v?.phase ?? 'unknown']}${v?.phase === 'ahead' ? v.sort : ''}`;
};
/** 政府の案：始まる日が近い順（日の書かれていないものは、いちばん下） */
const byPlan = (a: ChangeRow, b: ChangeRow): number => sooner(a, b) || weightier(a, b);

/** 法案の順（出した所と番号）：内閣、衆議院、参議院の順で、番号の小さいものから */
const HOUSE = ['kaku', 'shu', 'san'];
function billOrder(id: string): number {
  const m = /^gian:([a-z]+)-(\d+)-(\d+)$/.exec(id);
  const house = m ? HOUSE.indexOf(m[1]!) : -1;
  return m ? Number(m[2]) * 1e6 + (house < 0 ? HOUSE.length : house) * 1e5 + Number(m[3]) : Number.MAX_SAFE_INTEGER;
}
/** 国会に出た日。記録が無ければ '' */
const submittedOn = (m: Matter): string => m.events.find(e => e.text === '提出')?.date ?? '';
/** 内閣が出した法案か */
export const isCabinetBill = (id: string): boolean => /^gian:kaku-/.test(id);

/** 中身をまだ書いていない法律と、まとまりの見出しの無いものの、まとまり */
const REST_GROUP = 'そのほか';

/** 案件に属する動きのうち、変わることの書かれたもの。無ければ、いちばん先のもの（議案そのものか、人が書いた動き） */
function ownUpdate(m: Matter, upById: ReadonlyMap<string, UpdateItem>): UpdateItem | null {
  const own = [m.id, ...m.updateIds].map(id => upById.get(id)).filter((u): u is UpdateItem => !!u);
  return own.find(u => u.changes?.length) ?? own.find(u => u.sourceId === 'curated') ?? own.find(u => u.id === m.id) ?? own[0] ?? null;
}

/** 法律・法案の、ふだんの呼び方（「選挙運動をしてよい年齢」）：人が書いた「変わること」の名前。書かれていなければ '' */
export function everydayName(m: Matter, upById: ReadonlyMap<string, UpdateItem>): string {
  const names = (ownUpdate(m, upById)?.changes ?? []).map(c => c.name);
  return names.length > 2 ? `${names.slice(0, 2).join('と、')}など` : names.join('と、');
}

const rowsOf = (u: UpdateItem, m: Matter | null, today: string, decided: boolean): ChangeRow[] =>
  (u.changes ?? []).map((c, i) => ({ key: rowKey(u, i), name: c.name, u, c, m, start: startView(c.start, today, { decided, once: words.isOnce(c) }) }));

/**
 * できた法律の、人が書いた「変わること」が、どれも、もう始まっているか（終わったものも）。始まる日の決まっていないもの・書かれていないものが
 * 1つでもあれば、まだ。中身の書かれていない法律は、分からないので false
 */
export function allBegun(m: Matter, upById: ReadonlyMap<string, UpdateItem>, today: string): boolean {
  const own = hasPassed(m) ? ownUpdate(m, upById) : null;
  const rows = own ? rowsOf(own, m, today, true) : [];
  return rows.length > 0 && rows.every(hasBegun);
}

/**
 * 1つの国会でできた法律：本数と、変わること1件ずつの行（大事な順）、中身をまだ書いていないものの題（「AIに聞く」の「国会で何が決まった？」。AIが書いた題には、印を付ける）。
 * 1行だけで並べる小さな法律（給料の額など）は、ほかに行が無いときだけ
 */
export function lawsOf(model: Model, no: number, today: string): { n: number; rows: ChangeRow[]; plain: string[] } {
  const { sessions } = model.data.matters;
  const passed = model.matters
    .filter(m => m.origin === 'bill' && hasPassed(m) && sessionOf(m, sessions) === no)
    .sort((a, b) => billOrder(a.id) - billOrder(b.id))
    .map(m => ({ m, u: ownUpdate(m, model.upById) }));
  const all = passed.flatMap(({ m, u }) => (u ? rowsOf(u, m, today, true) : [])).sort(weightier);
  const big = all.filter(r => !r.c.group);
  return { n: passed.length, rows: big.length ? big : all, plain: passed.flatMap(({ m, u }) => (u?.changes?.length ? [] : [u ? aiMarked(u.title, aiTitle(u)) : m.title])) };
}

/** 「変わること」がまだ書かれていない法律・案を、題だけで1行に。u が無いのは、動きの一覧に記録の無い法案（一覧と案件のファイルの新しさが、ずれたとき） */
const plainLine = (u: UpdateItem | null, m: Matter): ChangeLine => ({ key: u?.id ?? m.id, name: u?.title ?? m.title, to: '', end: '', u, c: null, m, start: null });
/** 変わること1つを、1行に */
const lineOf = (r: ChangeRow, end = ''): ChangeLine => ({ key: r.key, name: r.c.name, to: r.c.to, end, u: r.u, c: r.c, m: r.m, start: r.start });

/** 名前を見分けるときに見るもの（1件ずつの行も、1行だけのものも） */
type Named = Pick<ChangeLine, 'name' | 'u' | 'm'>;
/**
 * 同じ名前の行を見分けられるように、国会に出た日を添える：「障害のある子どもの手当（11月18日に出た案）」。出た日が同じか、記録に無ければ、議案の番号を：
 * 「政治資金規正法の一部を改正する法律案（第221回国会・衆議院1号）」。議案の記録が無ければ、名前の代わりに、動きの題（人が、見分けられるように書いたもの）。
 * list は、名前を見分けるもの。taken は、それとは別に、もう使われている名前（そちらは、名前だけのまま出す）
 */
function apart(list: readonly Named[], taken: ReadonlySet<string>, today: string): <T extends Named>(l: T) => T {
  const same = new Map<string, Named[]>();
  for (const l of list) same.set(l.name, [...(same.get(l.name) ?? []), l]);
  return l => {
    const all = same.get(l.name) ?? [];
    if (all.length < 2 && !taken.has(l.name)) return l;
    if (l.m?.origin !== 'bill') return { ...l, name: l.u?.title ?? l.name };
    const days = all.map(x => (x.m?.origin === 'bill' ? submittedOn(x.m) : ''));
    const byDay = days.every(Boolean) && new Set(days).size === days.length;
    return { ...l, name: `${l.name}（${byDay ? `${dayPlain(submittedOn(l.m), today)}に出た案` : billNo(l.m.id)}）` };
  };
}

/* ---------- 成立しなかった案・話し合っている案 ---------- */

/**
 * 話し合っている案の、いつからの列の代わり：いまどこで話し合っているか。人が書いた動き（u）より、議案の記録（m）のほうが新しければ、
 * 記録の、いちばん新しい院。記録が古ければ（recordedAt）、いつの記録かを添える
 */
export function talkView(u: Pick<UpdateItem, 'stage' | 'date'>, m: Pick<Matter, 'events' | 'updatedAt'> | null, recordedAt: string, today: string): Omit<StartView, 'phase' | 'sort'> {
  const newer = !!m && m.updatedAt > u.date;
  const label = newer ? (m.events.map(e => /^(?:衆議院|参議院)/.exec(e.text)?.[0]).filter(Boolean).at(-1) ?? '') : (u.stage?.label ?? '');
  const old = staleOf(recordedAt, today);
  const state = old && `${old.day}の記録`;
  // 国会が閉じたあとも委員会で審議を続けることになった案（閉会中審査）は、次の国会に引き継がれる
  if (label.includes('閉会中')) return { top: '', main: '次の国会', sub: 'でも話し合います', state };
  const house = /衆議院|参議院/.exec(label)?.[0];
  return { top: 'いまは', main: '話し合い中', sub: house ? `${house}で` : '国会で', state };
}

/* ---------- 意見募集 ---------- */

export interface CallRow {
  u: UpdateItem;
  /** ふだんのことばの名前（人が書いたもの）。無ければ題 */
  name: string;
  /** 出した府省。分からなければ '' */
  ministry: string;
  state: CallState;
  /** 募集のページ */
  url: string | null;
}

/** 意見募集そのもの（e-Gov の一覧）の、収集元の名前 */
const CALL_SOURCE = 'pubcomment';
const CALL_TAIL = /への意見募集$/;
/** 府省の名前ではない出し手（e-Gov の一覧に府省の書かれていない募集） */
const NO_MINISTRY = /^e-Gov/;

/** 受付中の意見募集。picked は、人がふだんのことばで名前を書いたもの（暮らしに近いもの）。どちらも、締切の近い順 */
function openCalls(model: Model, today: string): { picked: CallRow[]; rest: CallRow[] } {
  const rows = model.visibleUpdates.flatMap(u => {
    const state = callState(u, today);
    if (!state || state.kind !== 'comment' || state.phase !== 'open') return [];
    // 同じ件の知らせが2つあるとき（募集そのものと、府省の知らせ）は、1つだけ：締切が自分の記録にあるもの。どちらにもあれば、募集そのもの
    const twin = twinSeen(u, model.upById).twin?.item;
    if (twin && callState(twin, today) && (twin.sourceId === CALL_SOURCE || twin.id < u.id) && u.sourceId !== CALL_SOURCE) return [];
    const name = u.sourceId === 'curated' ? u.title.replace(CALL_TAIL, '') : u.title;
    return [{ u, name, ministry: NO_MINISTRY.test(u.ministry) ? '' : u.ministry, state, url: safeLinks(u.links)[0]?.url ?? null }];
  });
  rows.sort((a, b) => a.state.left - b.state.left || (a.name < b.name ? -1 : 1));
  return { picked: rows.filter(r => r.u.sourceId === 'curated'), rest: rows.filter(r => r.u.sourceId !== 'curated') };
}

/* ---------- そのほかの発表のうち、おもなもの ---------- */

/** 法律でも案でもない発表（予備費の支援、組織の発足など）のうち、先に並べる大事さと、数。日数は、ホームの「新しい動き」と同じ */
const MAIN_WEIGHT = 60;
const MAIN_MAX = 6;

/** 中身（何が変わる・だれに・いつから）の書かれた、大事で新しいもの。大事な順。受付のあるもの（募集）は、締切のある所で見せる */
function mainNews(others: readonly UpdateItem[], model: Model, today: string): ChangeLine[] {
  return others
    .filter(u => u.qa && !u.deadline && u.importance >= MAIN_WEIGHT && (daysBetween(u.date, today) ?? Infinity) <= NEWS_DAYS)
    .sort((a, b) => b.importance - a.importance || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, MAIN_MAX)
    .map(u => ({ key: u.id, name: u.title, to: [dayText(u.date, today), u.ministry].filter(Boolean).join('・'), end: '', u, c: null, m: model.matterOf(u.id) ?? null, start: null }));
}

/* ---------- いちばん上の答え ---------- */

export interface Lead {
  row: ChangeRow;
  /** 大きな1文。big の所を、数として大きく見せる */
  parts: { t: string; big: boolean }[];
  /** その下の文。strong は、いつから・あと何日（太字）。below は、すぐ下の行にもある添え書き（電話では出さない。最初の画面に、1行目の名前まで入れるため） */
  support: { t: string; strong: boolean; below?: true }[];
}

/** 期間：ちょうど何年かなら「2年間」。そうでなければ「2029年3月30日（金）まで」 */
function spanText(on: string, until: string, today: string): string {
  const a = dayParts(on);
  const end = new Date(Date.parse(`${until}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const b = dayParts(end);
  return a && b && a.m === b.m && a.d === b.d && b.y > a.y ? `${b.y - a.y}年間` : `${dayText(until, today)}まで`;
}

/** 大きな1文の「2027年4月」は、次に来る4月のことなら（1年より先でなければ）、「4月」とだけ言う。年と日は、すぐ下の文にある */
function nextMonth(text: string, on: string, today: string): string {
  const d = dayParts(on);
  const t = dayParts(today);
  return d && t && (d.y - t.y) * 12 + d.m - t.m < 12 ? text.replace(`${d.y}年${d.m}月`, `${d.m}月`) : text;
}

/** 決まったことのうち、これからいちばん近く始まる、暮らしに広くかかわるもの（changes の lead が書かれたもの） */
function leadOf(rows: readonly ChangeRow[], today: string): Lead | null {
  const row = rows.find(r => r.c.lead && r.start?.phase === 'ahead');
  if (!row?.c.lead) return null;
  const { c, start } = row;
  const on = c.start?.on;
  const dated = !!c.from && !!on && !words.isOnce(c);
  const text = dated ? nextMonth(row.c.lead, on, today) : row.c.lead;
  const at = toFace(c.to).kind === 'num' ? text.lastIndexOf(c.to) : -1;
  const parts = at < 0 ? [{ t: text, big: false }] : [{ t: text.slice(0, at), big: false }, { t: c.to, big: true }, { t: text.slice(at + c.to.length), big: false }].filter(p => p.t);
  const support: Lead['support'] = [];
  const say = (t: string, strong = false): unknown => t && support.push({ t, strong });
  if (dated && words.isClause(c)) {
    // 文の形のもの（「薬代の4分の1を、別に払う」）は、「…です」「…になります」につながらない。大きな1文で言っているので、いつからと、添えることばだけ
    say(`${dayText(on, today)}から`, true);
    say(`${c.start?.until ? spanText(on, c.start.until, today) : ''}です。`);
    if (c.note) support.push({ t: `${c.note}。`, strong: false, below: true });
  } else if (dated) {
    say(`いまは${c.from}です。`);
    say(`${dayText(on, today)}から`, true);
    say(`${c.start?.until ? spanText(on, c.start.until, today) : ''}、${c.to}になります。`);
  } else say(c.qa?.when ?? row.u.qa?.when ?? '');
  if (start?.state) say(`${start.state}${/(?:です|ます|ました)$/.test(start.state) ? '' : 'です'}。`, true);
  return { row, parts, support };
}

/** いまの国会（閉じていれば、いちばん新しい国会）で、できた法律の数。recordedAt は、議案の記録を読んだ日時（会期の途中の記録なら、いつまでの数かを言う） */
export function sessionText(s: SessionLaws, recordedAt: string, today: string): string {
  const seen = jstDayOf(recordedAt) ?? today;
  if (s.closed && seen >= s.session.to) {
    const day = dayText(s.session.to, today);
    return s.laws ? `${day}に閉じた国会で、${s.laws}本の法律ができました。` : `${day}に閉じた国会で、できた法律はありません。`;
  }
  const from = `${dayText(s.session.from, today)}に始まった国会で`;
  return s.laws ? `${from}、${dayText(seen, today)}までに、${s.laws}本の法律ができました。` : `${from}、${dayText(seen, today)}までに、できた法律はありません。`;
}

/* ---------- ページの中身 ---------- */

export interface ChangesPage {
  /** いちばん上の答え。これから始まる、広くかかわるものが無ければ null */
  lead: Lead | null;
  /** いちばん新しい国会で、何本の法律ができたか（文）。会期が書かれていない・法案の記録が無いときは null */
  session: string | null;
  /** その文が言っている国会の回次 */
  sessionNo: number | null;
  /** いちばん新しい国会の法案の記録が、いつまでのものか（日時。いちばん古いもの）。法案の記録が無ければ '' */
  seen: string;
  laws: {
    /** 法律の数（1本の法律で2つ変わるものは、行は2つでも1本） */
    n: number;
    rows: ChangeRow[];
    groups: LineGroup[];
    /** どの国会の法律か。前の国会の法律も入っていれば null */
    only: DietSession | null;
    /** 載せている法律の、いちばん前の国会が始まった日。会期の記録が無ければ null */
    from: string | null;
  };
  drafts: {
    n: number;
    rows: ChangeRow[];
    /** 内閣が出して、国会で話し合っている法律案のうち、中身をまだ書いていないもの */
    lines: ChangeLine[];
    /** 閣議で決めた日。いくつかの日に分かれているか、国会に出した法律案も入っていれば null */
    day: string | null;
  };
  undecided: {
    n: number;
    /** 話し合いが続いている案 */
    rows: ChangeRow[];
    lines: ChangeLine[];
    /** 成立しなかった案 */
    stopped: ChangeLine[];
    /** 成立しなかった案の国会 */
    session: DietSession | null;
    /** 話し合いが続いている案も、どれもその国会のものか（次の国会に出た案が入っていれば false） */
    same: boolean;
  };
  calls: { n: number; picked: CallRow[]; rest: CallRow[] };
  /** そのほかの発表のうち、中身の書かれた大事なもの */
  main: ChangeLine[];
  /** そのほかの発表ののこり。新しい日から */
  days: DayGroup[];
  /** 中身を公式の資料で確かめた日（いちばん古い日と、新しい日） */
  checked: { from: string; to: string } | null;
}

/** 国会の議案の、経過のページ（法案の動きは、1つめのリンクがこれ） */
const BILL_PAGE = /\/itdb_gian\.nsf\/html\/gian\/keika\//;
/** 動きの種類が、国会で決める法律（案）か（税の法律も。税制改正の大綱は、ちがう）。案件の記録が無いときだけ、これで分ける */
const lawKind = (u: UpdateItem): boolean => u.type === 'law' || (u.type === 'tax' && (STOPPED.test(u.stage?.label ?? '') || BILL_PAGE.test(u.links[0]?.url ?? '')));
/** 法律（案）そのものの動きか。予算の案・税制改正の大綱なら false */
export const isLawMove = (u: UpdateItem): boolean => isPassedLaw(u) || lawKind(u);

/**
 * 政府の案を、まだ案として出してよいか。案の始まる日（いくつかあれば、いちばん早い日）が来たのに、記録がその前の日のままなら、
 * もう決まったかどうかが分からないので、その動きの案は出さない（集めるしくみが止まっているとき）
 */
function stillPlan(rows: readonly ChangeRow[], recordedAt: string, today: string): boolean {
  const first = rows.flatMap(r => r.start?.sort ?? []).sort()[0];
  return !first || first > today || (jstDayOf(recordedAt) ?? today) >= first;
}

/**
 * 変わることの書かれた動きが、どこまで決まったものか：
 *   law 成立した法律 ／ done 成立した予算 ／ stopped 法律にならなかった案 ／ bill 国会に出ている法律案 ／ plan 政府の案（予算・税）
 *   unsure 政府の案だったもの。記録が古いか、案件の記録が無く、もう決まったかどうかが分からない（ページには出さない）
 */
export type Place = 'law' | 'done' | 'stopped' | 'bill' | 'plan' | 'unsure';

export function placeOf(model: Model, u: UpdateItem, today: string): Place {
  const m = model.matterOf(u.id);
  const fresh = (): boolean => stillPlan(rowsOf(u, m, today, false), model.recordedAt(u), today);
  if (m?.origin === 'bill') return hasPassed(m) ? 'law' : matterStop(m) ? 'stopped' : isCabinetBill(m.id) && !fresh() ? 'unsure' : 'bill';
  if (isPassedLaw(u)) return 'law';
  if (STOPPED.test(u.stage?.label ?? '') || (m && matterStop(m))) return 'stopped';
  if (lawKind(u)) return 'bill';
  if (m && hasPassed(m)) return 'done';
  // 案件の無いもの（税制改正の大綱）は、法律案が国会に出て決まる年度の終わりまで。案件があれば、成立するまで
  const fy = fyOf(u.date);
  const over = !(m && model.matters.includes(m)) && fy !== null && today > `${fy + 1}-03-31`;
  return over || !fresh() ? 'unsure' : 'plan';
}

/** 前の国会の法律を、始まってからも載せておく日数（およそ1年。「去年の4月から、何が変わった」も、このページで分かるように） */
const BEGUN_DAYS = 366;
/** 前の国会の法律の、まだ載せておく行か：これから始まるもの、始まる日の決まっていないもの、始まって1年たたないもの */
const stillShown = (s: StartView | null, today: string): boolean =>
  !!s && (s.phase === 'ahead' || s.phase === 'unknown' || (s.phase === 'begun' && !!s.sort && (daysBetween(s.sort, today) ?? Infinity) <= BEGUN_DAYS));

/**
 * いまの法案：話し合いが続いているものと、いちばん新しい国会で決まったもの（できた法律と、法律にならなかった案）。法案の記録は1年あまり残る
 * （収集の決まり：KEEP_DAYS_BILL）ので、それより前の国会で終わったものは入れない。ホームの「法案のゆくえ」が数えて描く範囲で、
 * 下のページに並ぶ法案と同じ（ページには、このほかに、前の国会の法律のうち、これから始まるものも並ぶ）
 */
export function currentBills(matters: readonly Matter[], sessions: readonly DietSession[] | undefined): Matter[] {
  const bills = matters.filter(m => m.origin === 'bill').map(m => ({ m, no: sessionOf(m, sessions) ?? 0, end: hasPassed(m) ? 'law' : matterStop(m) ? 'stop' : null }));
  const last = (end: 'law' | 'stop'): number => Math.max(0, ...bills.filter(b => b.end === end).map(b => b.no));
  const newest = { law: last('law'), stop: last('stop') };
  return bills.filter(b => b.end === null || b.no === newest[b.end as 'law' | 'stop']).map(b => b.m);
}

export function changesPage(model: Model, today: string): ChangesPage {
  const { upById } = model;
  const { sessions } = model.data.matters;
  const bills = model.matters.filter(m => m.origin === 'bill');
  const noOf = (m: Matter): number => sessionOf(m, sessions) ?? 0;
  const newest = (list: readonly Matter[]): number => Math.max(0, ...list.map(noOf));
  const inOrder = (list: Matter[]): Matter[] => list.sort((a, b) => billOrder(a.id) - billOrder(b.id));

  /* 決まったこと：いちばん新しい国会の法律と、それより前の国会の、これから始まる法律・始まって1年たたない法律 */
  const passed = inOrder(bills.filter(hasPassed));
  const lawSession = newest(passed);
  const lawRows: ChangeRow[] = [];
  const lawLines: { title: string; line: ChangeLine }[] = [];
  let laws = 0;
  let older = false;
  const lawNos = new Set<number>();
  /** 1本の法律を入れる。all は、前に始まったものも入れるか */
  const addLaw = (u: UpdateItem | null, m: Matter | null, all: boolean): void => {
    const own = u ? rowsOf(u, m, today, true) : [];
    const shown = all ? own : own.filter(r => stillShown(r.start, today));
    if (!own.length ? !all : !shown.length) return;
    laws += 1;
    if (!all) older = true;
    if (m) lawNos.add(noOf(m));
    if (!own.length && m) lawLines.push({ title: REST_GROUP, line: plainLine(u, m) });
    for (const r of shown) {
      if (r.c.group) lawLines.push({ title: r.c.group, line: lineOf(r) });
      else lawRows.push(r);
    }
  };
  for (const m of passed) addLaw(ownUpdate(m, upById), m, noOf(m) === lawSession);

  /* 案と、法律にならなかったもの */
  const draftRows: ChangeRow[] = [];
  const draftLines: ChangeLine[] = [];
  const talkRows: ChangeRow[] = [];
  const talkLines: ChangeLine[] = [];
  const addPlan = (u: UpdateItem, m: Matter | null): unknown => draftRows.push(...rowsOf(u, m, today, false).filter(r => r.start?.phase !== 'ended'));
  const open = inOrder(bills.filter(m => !hasPassed(m) && !matterStop(m)));
  for (const m of open) {
    const u = ownUpdate(m, upById);
    const cabinet = isCabinetBill(m.id);
    if (!u?.changes?.length) (cabinet ? draftLines : talkLines).push(plainLine(u, m));
    else if (!cabinet) talkRows.push(...rowsOf(u, m, today, false));
    else if (placeOf(model, u, today) === 'bill') addPlan(u, m);
  }
  const stoppedAll = bills.filter(m => !hasPassed(m) && matterStop(m));
  const stopSession = newest(stoppedAll);
  /** 国会に出た日。記録が無ければ、いちばん新しい出来事の日 */
  const submitted = (m: Matter): string => submittedOn(m) || m.updatedAt;
  const stoppedLines = inOrder(stoppedAll.filter(m => noOf(m) === stopSession))
    .sort((a, b) => (submitted(a) < submitted(b) ? -1 : submitted(a) > submitted(b) ? 1 : 0))
    .map((m): ChangeLine => {
      const u = ownUpdate(m, upById);
      const first = u ? rowsOf(u, m, today, false)[0] : undefined;
      return first ? lineOf(first, endWord(m)) : { ...plainLine(u, m), end: endWord(m) };
    })
    // 何をする案かを書いたものを先に（題だけのものは、あとに）
    .sort((a, b) => Number(!a.c) - Number(!b.c));

  /* 議案の案件に属さない動き（予算、税制改正の大綱）。議案の記録が届いていないときは、法律も、ここで分ける */
  for (const u of model.updates) {
    if (!u.changes?.length) continue;
    const m = model.matterOf(u.id);
    if (m?.origin === 'bill') continue;
    const at = placeOf(model, u, today);
    if (at === 'law') addLaw(u, m, true);
    else if (at === 'stopped') stoppedLines.push(lineOf(rowsOf(u, m, today, false)[0]!, m ? endWord(m) : ''));
    else if (at === 'bill') talkRows.push(...rowsOf(u, m, today, false));
    else if (at === 'plan') addPlan(u, m);
  }
  lawRows.sort(byStart);
  const plans = draftRows.sort(byPlan);
  talkRows.sort(weightier);

  /* 名前：同じ名前のものが2つ以上あるときは、見分けられることばを添える（どの節のものでも）。1件ずつの行は、名前だけのまま。ただし、行どうしが同じ名前なら（よく似た法律が2本、よく似た案が2本）、行にも添える */
  const kept = [...lawRows, ...plans].map(r => r.name);
  const twice = (r: ChangeRow): boolean => r.m?.origin === 'bill' && kept.indexOf(r.name) !== kept.lastIndexOf(r.name);
  const [same, sole] = [true, false].map(want => talkRows.filter(r => (kept.includes(r.name) || talkRows.some(x => x !== r && x.name === r.name)) === want)) as [ChangeRow[], ChangeRow[]];
  const named = apart([...lawLines.map(x => x.line), ...draftLines, ...talkLines, ...stoppedLines, ...same, ...[...lawRows, ...plans].filter(twice)], new Set([...kept, ...sole.map(r => r.name)]), today);
  const [lawList, planList] = [lawRows, plans].map(rows => rows.map(r => (twice(r) ? named(r) : r))) as [ChangeRow[], ChangeRow[]];
  const talks = talkRows.map(r => (same.includes(r) ? named(r) : r));
  const [draftList, talkList, stopped] = [draftLines.map(named), talkLines.map(named), stoppedLines.map(named)];

  /* まとまり：本数の多いものから。「そのほか」は、いちばん下 */
  const byTitle = new Map<string, ChangeLine[]>();
  for (const { title, line } of lawLines) byTitle.set(title, [...(byTitle.get(title) ?? []), named(line)]);
  const latest = (g: LineGroup): string => g.lines.reduce((d, l) => ((l.u?.date ?? '') > d ? l.u!.date : d), '');
  const groups = [...byTitle]
    .map(([title, lines]): LineGroup => ({ title, lines }))
    .sort((a, b) => Number(a.title === REST_GROUP) - Number(b.title === REST_GROUP) || b.lines.length - a.lines.length || (latest(a) < latest(b) ? 1 : -1));

  const { picked, rest } = openCalls(model, today);

  /* そのほかの発表：上に出したものと、同じ案件の知らせのほか */
  const shown = new Set<string>();
  const addShown = (u: UpdateItem | null, m: Matter | null): void => {
    if (u) shown.add(u.id);
    for (const id of m ? [m.id, ...m.updateIds] : []) shown.add(id);
  };
  for (const r of [...lawList, ...planList, ...talks]) addShown(r.u, r.m);
  const lines = [...groups.flatMap(g => g.lines), ...draftList, ...talkList, ...stopped];
  for (const l of lines) addShown(l.u, l.m);
  for (const c of [...picked, ...rest]) addShown(c.u, null);
  const others = model.visibleUpdates.filter(u => !shown.has(u.id) && !shown.has(twinSeen(u, upById).twin?.item.id ?? ''));
  const main = mainNews(others, model, today);
  const mainIds = new Set(main.map(l => l.key));

  const days = [...lawList, ...planList, ...talks, ...lines].flatMap(r => r.c?.checked ?? []).sort();
  /** 案の日：閣議で決めた日。国会に出した法律案は、ほかの日に決めたもの（日は、段階の線にある） */
  const planDays = new Set([...planList, ...draftList].map(r => (r.m?.origin === 'bill' ? '' : (r.u?.date ?? ''))));
  const sessionNo = (no: number): DietSession | null => sessions?.find(s => s.no === no) ?? null;
  const newestSession = latestSession(sessions, bills, today);
  // いつまでの記録か：いちばん新しい国会の法案のうち、いちばん古いもの（人が一部だけを新しくしたときに、残りも新しいように言わない）
  const lastSession = newest(bills);
  const seen = bills.reduce((at, m) => {
    if (noOf(m) !== lastSession) return at;
    const own = model.recordedAt(m);
    return !at || Date.parse(own) < Date.parse(at) ? own : at;
  }, '');
  return {
    lead: leadOf(lawList, today),
    session: newestSession && sessionText(newestSession, seen, today),
    sessionNo: newestSession?.session.no ?? null,
    seen,
    laws: { n: laws, rows: lawList, groups, only: older ? null : sessionNo(lawSession), from: (lawNos.size && sessionNo(Math.min(...lawNos))?.from) || null },
    drafts: { n: planList.length + draftList.length, rows: planList, lines: draftList, day: (planDays.size === 1 && [...planDays][0]) || null },
    undecided: {
      n: talks.length + talkList.length + stopped.length,
      rows: talks,
      lines: talkList,
      stopped,
      session: sessionNo(stopSession),
      same: [...talks, ...talkList].every(x => x.m && noOf(x.m) === stopSession)
    },
    calls: { n: picked.length + rest.length, picked, rest },
    main,
    days: groupByDay(others.filter(u => !mainIds.has(u.id))),
    checked: days.length ? { from: days[0]!, to: days[days.length - 1]! } : null
  };
}

/* ---------- 決まったことの、2つの分け ---------- */

/**
 * 決まったことを、これから始まることと、もう始まったことに分けたもの。groups は、1行だけのもの（まとまりの中は、行と同じ順）。
 * bare は、中身をまだ書いていない法律：もう始まったかどうかが分からないので、どちらにも入れない
 */
export interface LawPart {
  rows: ChangeRow[];
  groups: LineGroup[];
}
export function lawParts({ rows, groups }: Pick<ChangesPage['laws'], 'rows' | 'groups'>): { ahead: LawPart; begun: LawPart; bare: ChangeLine[] } {
  const part = (begun: boolean): LawPart => ({
    rows: rows.filter(r => hasBegun(r) === begun),
    groups: groups.flatMap(g => {
      const lines = g.lines.filter(l => l.c && hasBegun(l) === begun);
      // 同じ日のものは、もとの順（法案の番号の順）のまま
      const day = (l: ChangeLine): string => l.start?.sort ?? '9999';
      return lines.length ? [{ title: g.title, lines: lines.sort(begun ? newer : (a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0)) }] : [];
    })
  });
  return { ahead: part(false), begun: part(true), bare: groups.flatMap(g => g.lines.filter(l => !l.c)) };
}
/** 変わること1つを、短い行に：いくらから、いくらに も、1つの文で（「35万円から38万円に」） */
export const shortLine = (r: ChangeRow): ChangeLine => ({ ...lineOf(r), name: r.name, to: changeSay(r.c) });
/** はじめから出す行：暮らしに広くかかわるものから max 行。left は、のこりの数（1行だけのものも）。のこりが1つだけなら、たたまずに全部を出す（left は 0） */
export function cutPart({ rows, groups }: LawPart, max: number): { shown: ChangeRow[]; rest: ChangeRow[]; left: number } {
  const n = rows.length + groups.reduce((k, g) => k + g.lines.length, 0);
  if (n <= max + 1) return { shown: rows, rest: [], left: 0 };
  const shown = widest(rows, max, r => ({ weight: r.u.importance, day: r.start?.sort ?? '' }));
  return { shown, rest: rows.filter(r => !shown.includes(r)), left: n - shown.length };
}

/* ---------- アドレスの1件が、どの行か ---------- */

/**
 * アドレスの1件（行の名前か、法案のID（gian:…）か、法案の案件に属する動き）が指す、ページの行の名前（1行だけのものも）。ページに無ければ null。
 * 変わることの書かれた動きの行が、ページから外れているとき（始まって外れた、案でなくなった）は、同じ動きのほかの行を、代わりに開かない
 */
export function keyFor(page: ChangesPage, model: Pick<Model, 'matterIdOf' | 'upById'>, id: string): string | null {
  const all: readonly { key: string; m: Matter | null }[] = [
    ...page.laws.rows,
    ...page.drafts.rows,
    ...page.undecided.rows,
    ...page.laws.groups.flatMap(g => g.lines),
    ...page.drafts.lines,
    ...page.undecided.lines,
    ...page.undecided.stopped,
    ...page.main
  ];
  if (all.some(x => x.key === id)) return id;
  if (model.upById.get(id)?.changes?.length) return null;
  const matter = model.matterIdOf(id);
  const own = all.filter(x => x.m?.id === matter && x.m.origin === 'bill').map(x => x.key);
  // 1本の法律に行がいくつもあれば、1つめの中身の行
  return own.find(k => idOfKey(k) === k) ?? own[0] ?? null;
}

/** ページに行の無い1件が、どの動きのことか（動きの一覧の「この動き」に出す）：動きのID、行の名前（…~2）なら元の動き、法案のIDならその中身の動き。いまのデータに無ければ null */
export function moveOf(model: Pick<Model, 'upById' | 'matterOf'>, id: string): string | null {
  const own = idOfKey(id);
  if (model.upById.has(own)) return own;
  const m = billSession(id) === null ? null : model.matterOf(id);
  return (m && ownUpdate(m, model.upById)?.id) ?? null;
}

/* ---------- 開いた中：段階の線 ---------- */

export interface TrackStop {
  name: string;
  /** 名前の下：日付（「12月14日」「2027年4月1日」）か、短いことば（「話し合いの途中」「日付は未記録」）。無ければ '' */
  sub: string;
  /** 済み／日付の記録が無い済み／いま／止まった所／これから */
  state: 'done' | 'unrec' | 'now' | 'stopped' | 'next';
}

const VOTE = /^(衆議院|参議院)で(.+)$/;
const REFER = /^(衆議院|参議院)の.*に付託$/;
const other = (house: string): string => (house === '衆議院' ? '参議院' : '衆議院');

/** いま立っている所（着いたもののうち、いちばん先）に、印を付ける */
function markNow(stops: TrackStop[]): TrackStop[] {
  if (stops.some(s => s.state === 'now' || s.state === 'stopped')) return stops;
  const at = stops.map(s => s.state === 'done' || s.state === 'unrec').lastIndexOf(true);
  return stops.map((s, i) => (i === at ? { ...s, state: 'now' } : s));
}

/** 段階の線の、いちばん右の止まり：はじまる日 */
function startStop(c: Change | null, start: StartView | null, today: string, decided: boolean): TrackStop[] {
  if (!c?.start) return [];
  const begun = decided && !!start && (start.phase === 'begun' || start.phase === 'ended');
  // まだ決まっていない案の、分からない始まる日には、添えたことば（「公布から3か月後」）を出す
  const sub = !decided && c.start.none && c.start.note ? c.start.note : startPlain(c.start, today);
  return [{ name: words.isOnce(c) ? '当日' : 'はじまる', sub, state: begun ? 'done' : 'next' }];
}

/**
 * 法案の、段階の線：提出 → 先の院 → あとの院 → 公布 → はじまる。日付は、国会の議案の記録の出来事から。
 * 案件の段階（steps）は、「国会審議」が1つで、どちらの院まで進んだかが分からないため、出来事から組み立てる。
 * 出来事が読めないとき（提出の記録が無い、成立させた議決の記録が無い）は null（画面は、案件の段階の線 StageLine を出す）
 */
export function billTrack(m: Matter, c: Change | null, start: StartView | null, today: string, session: DietSession | null = null): TrackStop[] | null {
  const submit = m.events.find(e => e.text === '提出');
  if (!submit) return null;
  const day = (ymd: string): string => dayPlain(ymd, today);
  const stops: TrackStop[] = [{ name: isCabinetBill(m.id) ? '内閣が提出' : '国会に提出', sub: day(submit.date), state: 'done' }];
  const votes = m.events.flatMap(e => {
    const v = VOTE.exec(e.text);
    return v ? [{ house: v[1]!, what: v[2]!, date: e.date }] : [];
  });
  const firstHouse = votes[0]?.house ?? m.events.map(e => REFER.exec(e.text)?.[1]).find(Boolean) ?? (/^gian:san-/.test(m.id) ? '参議院' : '衆議院');
  const stop = matterStop(m);
  const won = votes.filter(v => !/否決|議決不要/.test(v.what));
  for (const v of won) stops.push({ name: `${v.house}で${v.what.replace('し、成立', '、成立')}`, sub: day(v.date), state: 'done' });
  if (hasPassed(m)) {
    if (!won.some(v => /成立$/.test(v.what))) return null;
    const law = m.events.find(e => /^公布（/.test(e.text));
    const began = start?.phase === 'begun' || start?.phase === 'ended';
    stops.push(law ? { name: '公布', sub: day(law.date), state: 'done' } : { name: '公布', sub: began ? '日付は未記録' : 'まだ記録なし', state: began ? 'unrec' : 'next' });
    return markNow([...stops, ...startStop(c, start, today, true)]);
  }
  if (stop) {
    const e = stop.idx != null ? m.events[stop.idx] : null;
    const closed = !e && session && today > session.to ? `${day(session.to)}に閉会` : '';
    return [...stops, { name: endWord(m), sub: e ? day(e.date) : closed, state: 'stopped' }];
  }
  const houses = [firstHouse, other(firstHouse)].slice(won.length);
  if (!houses.length) return null;
  const referred = m.events.some(e => REFER.exec(e.text)?.[1] === houses[0]);
  houses.forEach((house, i) => stops.push({ name: house, sub: i === 0 && referred ? '話し合いの途中' : '', state: i === 0 && referred ? 'now' : 'next' }));
  return markNow([...stops, { name: '公布', sub: '', state: 'next' }, ...startStop(c, start, today, false)]);
}

/**
 * 政府の案（予算、税制改正の大綱）の、段階の線：政府の案 → 国会 → 成立 → はじまる。いまの所は、案件の段階から。
 * 段階の並びに「成立」と、その前の国会の段階が無ければ null
 */
export function draftTrack(m: Matter, u: Pick<UpdateItem, 'date'>, c: Change, start: StartView | null, today: string): TrackStop[] | null {
  const law = m.steps.indexOf('成立');
  if (law < 2) return null;
  const date = (at: number): string => {
    const e = m.events.filter(x => x.at === at).at(-1);
    return e ? dayPlain(e.date, today) : '';
  };
  const state = (at: number): TrackStop['state'] => (m.cur >= at ? 'done' : 'next');
  return markNow([
    // 動きの日付は、閣議で決めた日。案件が先へ進んでいたら、その日とは限らない
    { name: '政府の案', sub: date(law - 2) || (m.cur <= law - 2 ? dayPlain(u.date, today) : ''), state: 'done' },
    { name: '国会で話し合い', sub: m.cur >= law - 1 ? date(law - 1) : '', state: state(law - 1) },
    { name: '成立', sub: m.cur >= law ? date(law) : '', state: state(law) },
    ...startStop(c, start, today, m.cur >= law)
  ]);
}

/* ---------- 開いた中：法律の名前と、公式のページ ---------- */

/** 和暦の年（法律の番号に使う）：「令和8年」 */
const eraYear = (ymd: string): string => {
  const p = dayParts(ymd);
  if (!p) return '';
  const n = p.y - 2018;
  return n >= 1 ? `令和${n === 1 ? '元' : n}年` : `${p.y}年`;
};

/** 法律（案）の正式な名前と、番号（「令和8年法律第102号」。公布の記録から）。法案の案件でなければ null */
export function lawName(m: Matter | null, u: Pick<UpdateItem, 'originalTitle' | 'title'> | null): { word: string; name: string; no: string } | null {
  if (m?.origin !== 'bill') return null;
  const e = m.events.find(x => /^公布（法律第\d+号）/.test(x.text));
  const no = e ? `${eraYear(e.date)}${/法律第\d+号/.exec(e.text)![0]}` : '';
  return { word: hasPassed(m) ? '法律の名前' : '法律案の名前', name: u?.originalTitle ?? m.title, no };
}

/** 公式のページの名前を、押すと何が読めるかで言う（データの名前は、「AIに聞く」の答えも使うので、変えない） */
export function linkName(name: string, passed: boolean): string {
  if (name === '衆議院 議案経過') return '国会での審議の記録（衆議院）';
  if (name === '衆議院 法律案の本文' || name === '法案の本文') return passed ? '法律の本文（国会に出たときのもの）' : '法律案の本文（衆議院）';
  return name;
}
