/**
 * 制度をさがす：合う制度とすべての制度の並べ方、段階ごとの数、「答えると分かること」、開いた行に出す条件の並べ方、締切。
 * どれも純粋な関数（「きょう」は引数で受け取る）。判定そのものは match.ts（制度のデータの rules）が行う。
 */
import { GROUPS, LV, type AudId, type MatchLevel } from '../content.ts';
import type { Program, SourceLink } from '../types.ts';
import { dayText, daysBetween } from './dates.ts';
import { confirmFor, misfitOf, type Match, type ProgramMatch, type RuleCheck } from './match.ts';
import { PROFILE_FIELDS, type KindId, type Profile, type ProfileField } from './profile.ts';
import { isHttps } from './updates.ts';

/** 設定の項目の名前（マイページの見出しと同じ言い方）。従業員の数は、NPO・団体では「職員の数」 */
export const FIELD_LABEL: Record<ProfileField, string> = {
  kids: '子ども',
  work: '働き方',
  koyo: '雇用保険',
  income: '世帯の年収の目安',
  bform: '事業の形',
  industry: '業種',
  staff: '従業員の数',
  years: '創業からの年数',
  aims: '取り組みたいこと',
  oform: '団体の形'
};

export const fieldLabel = (field: ProfileField, kind: KindId | ''): string => (field === 'staff' && kind === 'npo' ? '職員の数' : FIELD_LABEL[field]);

/* ---------- 締切と受付 ---------- */

/** 受付の状態と締切を決めるのに要るところ */
export type Dated = Pick<Program, 'status' | 'deadline' | 'cutoffs' | 'timeUp'>;

export interface Due {
  /** 締切（YYYY-MM-DD） */
  date: string;
  /** あと何日か（きょうが締切なら 0）。過ぎていれば null */
  left: number | null;
  past: boolean;
}

/** 締切の日のうちに、締切の時刻を過ぎたか（印は lib/timeUp.ts が付ける。日付の無い締切・ほかの日には、印があっても見ない） */
export const isTimeUp = (p: Pick<Program, 'deadline' | 'timeUp'>, today: string): boolean => p.timeUp === true && p.deadline === today;

/**
 * 締切を、ほかの所が言う日（end：ウォッチの控え、同じ補助金のJグランツの締切）にした制度。
 * 時刻を過ぎた印は、この制度の締切の日の印なので、同じ日のときだけ引き継ぐ
 */
export const withDeadline = <T extends Dated>(p: T, end: string): T => ({ ...p, deadline: end, timeUp: p.deadline === end ? p.timeUp : undefined });

/**
 * 締切までの日数。締切のない制度・読めない日付は null。
 * 締切は、時刻が書かれていればその時刻まで（isTimeUp）、書かれていなければその日の終わりまで
 */
export function dueOf(p: Pick<Program, 'deadline' | 'timeUp'>, today: string): Due | null {
  if (!p.deadline) return null;
  const n = daysBetween(today, p.deadline);
  if (n === null) return null;
  const past = n < 0 || isTimeUp(p, today);
  return { date: p.deadline, left: past ? null : n, past };
}

/** 受付が終わっている：この回の受付が終わった（closed）か、締切を過ぎた。受付中とは言わない */
export function isOver(p: Pick<Program, 'status' | 'deadline' | 'timeUp'>, today: string): boolean {
  if (p.status === 'closed') return true;
  const d = dueOf(p, today);
  return !!d && d.past;
}

/**
 * 受付の文の中の、締切の時刻（全角は半角にそろえてから読む）。「17時まで」「17時30分まで」のほか、「17:00まで」「17時必着」「正午まで」「午後5時まで」も読む。
 * 「夕方5時まで」「PM5:00まで」のように、何時か決められない書き方は読まない（早く閉じてしまわないように、その日の終わりまで受付中とする）。
 * データに書くときの形は docs/programs-sources.md の1つだけ。AIのサーバー（server/src/tools.ts の DEADLINE_TIME）と同じ形
 */
const DEADLINE_TIME = /(?:(?<![\d:])(?<!(?:午[前後]|夕方?|[夜朝晩]|[AP]\.?M\.?)\s*)|(午[前後])\s*)(?:(\d{1,2})(?:時(?:(\d{1,2})分|(半))?|:(\d{2}))|正午)\s*\(?(?:まで|必着)/giu;

/**
 * 締切の時刻（受付の文の「12月15日 17時まで」から「17時」）。書かれていない・読めなければ ''。日付のすぐあとに、間をあけずに置く（「12月15日（火）17時まで」）。
 * いくつもあれば、いちばん遅い時刻（ことばより早く閉じない）
 */
export function deadlineTime(p: Partial<Pick<Program, 'statusText'>>): string {
  const times = [...(p.statusText ?? '').normalize('NFKC').matchAll(DEADLINE_TIME)].map(([, half, hh, mm, thirty, colon]) => {
    const n = hh == null ? 12 : Number(hh);
    // 「午後12時」は、昼とも夜とも読めるので、遅いほうの24時
    const h = half === '午後' && hh != null && n < 12 ? n + 12 : half === '午後' && n === 12 ? 24 : n;
    const min = thirty ? 30 : Number(mm ?? colon ?? 0);
    return min > 59 || (half === '午前' && n > 12) ? NaN : h * 60 + min;
  });
  const t = Math.max(...times);
  return t >= 0 && t <= 1440 ? `${Math.floor(t / 60)}時${t % 60 ? `${t % 60}分` : ''}` : '';
}

export interface CutoffState {
  /** これから来る期限のうち、いちばん近いもの（left はあと何日か。きょうなら 0） */
  next: { what: string; date: string; left: number } | null;
  /** 過ぎた期限のうち、いちばん遅いもの */
  passed: { what: string; date: string } | null;
}

/**
 * 締切より前に済ませる手順の期限（持続化補助金の「事業支援計画書（様式4）の発行依頼」など）。
 * 期限の日まで間に合う（その日のうちは next）。受付が終わった制度・締切を過ぎた制度は、どちらも null（締切のほうを伝える）
 */
export function cutoffOf(p: Dated, today: string): CutoffState {
  const none: CutoffState = { next: null, passed: null };
  if (!p.cutoffs?.length || isOver(p, today)) return none;
  const list = [...p.cutoffs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let next: CutoffState['next'] = null;
  let passed: CutoffState['passed'] = null;
  for (const c of list) {
    const n = daysBetween(today, c.date);
    if (n === null) continue;
    if (n < 0) passed = { what: c.what, date: c.date };
    else if (!next) next = { what: c.what, date: c.date, left: n };
  }
  return { next, passed };
}

/** 締切は過ぎていないが、先に済ませる手順の期限を過ぎた（その手順を済ませた人だけが申請できる）。「受付中」とは言わない */
export const isCutPast = (p: Dated, today: string): boolean => !!cutoffOf(p, today).passed;

/** 期限を過ぎたことの1行目（「事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました」。日付は lib/dates.ts の dayText） */
export const cutPastText = (c: { what: string; date: string }, today: string): string => `${c.what}は${dayText(c.date, today)}で締め切られました`;

/** 期限を過ぎたあとの2行目 */
export const CUT_PAST_NOTE = 'すでに依頼した人だけが申請できます。';

/**
 * まだの期限を、文の中で言うとき（「事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）」、当日は「…は、きょう12月4日（金）まで」）。
 * 日付は lib/dates.ts の dayText（曜日のかっこの中に、かっこを重ねない）。
 * チャットの答え、さがすの行、ウォッチの締切で同じことばを使う
 */
export const cutNextText = (c: { what: string; date: string; left: number }, today: string): string =>
  c.left === 0 ? `${c.what}は、きょう${dayText(c.date, today)}まで` : `${c.what}は${dayText(c.date, today)}まで（あと${c.left}日）`;

/**
 * 文が、その日（YYYY-MM-DD）を「12月4日」「2026年12月4日」の形で言っているか。
 * 「12月14日」「2月4日」（「12月4日」の一部）や、年のちがう日とは取りちがえない。読めない日付は false
 */
export function namesDate(text: string, ymd: string): boolean {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!d) return false;
  for (const m of text.normalize('NFKC').matchAll(/(?:(\d{4})年)?(?<!\d)(\d{1,2})月(\d{1,2})日/g)) {
    if (Number(m[2]) === Number(d[2]) && Number(m[3]) === Number(d[3]) && (!m[1] || m[1] === d[1])) return true;
  }
  return false;
}

/**
 * いま出す「自分で確かめること」：その設定の人に出すもの（match.ts の confirmFor）のうち、もう過ぎた日までにできるかを聞く文を除く
 * （「2027年1月7日17時までに交付申請を出せるか」は、締切を過ぎたら出さない。先に済ませる手順の期限の日も同じ）。
 * その日を言うだけで「まで」と言わない文（「開業日が2025年12月15日〜2026年12月15日の間か」）は残す
 */
export function confirmNow(p: Dated & Pick<Program, 'confirm'>, pf: Profile, today: string): string[] {
  const gone = [...(p.deadline && isOver(p, today) ? [p.deadline] : []), ...(p.cutoffs ?? []).map(c => c.date).filter(d => d < today)];
  return confirmFor(p, pf).filter(c => !(/日[^、。]{0,6}まで/.test(c) && gone.some(d => namesDate(c, d))));
}

/**
 * 受付の文。データの文（「受付中 ・ 2026年12月15日 17時まで…」）は、締切や先の手順の期限を過ぎたら使わない。
 * 受付が終わった制度（closed）は、データの文のまま（「2026年度の受付は終わりました…」）
 */
export function statusLine(p: Dated & Pick<Program, 'statusText'>, today: string): string {
  if (p.status === 'closed') return p.statusText;
  const due = dueOf(p, today);
  if (due?.past) {
    const t = deadlineTime(p);
    return `締切の${dayText(due.date, today)}${t}を過ぎました。次の受付は、公式ページで確かめてください。`;
  }
  const { passed } = cutoffOf(p, today);
  if (passed && p.deadline) {
    const t = deadlineTime(p);
    return `${cutPastText(passed, today)}。すでに依頼した人だけが、${dayText(p.deadline, today)}${t}まで申請できます。`;
  }
  return p.statusText;
}

/** 受付の状態をひとことで（「受付中」「これから」「通年」「受付終了」「締切を過ぎました」「依頼済みの人だけ」） */
export function statusWord(p: Dated, today: string): string {
  if (p.status === 'closed') return '受付終了';
  if (dueOf(p, today)?.past) return '締切を過ぎました';
  if (isCutPast(p, today)) return '依頼済みの人だけ';
  return p.status === 'open' ? '受付中' : p.status === 'soon' ? 'これから' : '通年';
}

/* ---------- 並べ方 ---------- */

/** 行の場所を決めた時点：その日と、締切の時刻を過ぎていたか（lib/timeUp.ts の印） */
export interface PlacedAt {
  today: string;
  timeUp: boolean;
}

/**
 * 場所を動かさない行（制度の id → その時点）。読んでいる行は、締切の時刻を過ぎても・日付が変わっても、その時点の並べ方のまま置く
 * （どの行か、いつまでかは state/stayRows.ts）。ここに無い制度は、いまの時点で並べる
 */
export type Stay = ReadonlyMap<string, PlacedAt>;

type Placeable = Dated & Pick<Program, 'id'>;

/** 並べるときに見る、その制度の受付のようすと「きょう」 */
function placedAs<P extends Placeable>(p: P, today: string, stay: Stay | undefined): [P, string] {
  const at = stay?.get(p.id);
  return at ? [{ ...p, timeUp: at.timeUp || undefined }, at.today] : [p, today];
}

/**
 * 同じ段階のなかの順：締切のあるもの（近い順）→ 締切のないもの → 先に済ませる手順の期限を過ぎたもの → 受付が終わったもの。
 * 期限を過ぎたものは、まだ申請できる人もいるが、受付中のものと同じ並びには入れない
 */
const dueRank = (p: Dated, today: string): number => (isOver(p, today) ? 3 : isCutPast(p, today) ? 2 : dueOf(p, today) ? 0 : 1);

/** 近いほうの、動くべき日（まだの手順の期限か、締切） */
const actBy = (p: Dated, today: string): string => cutoffOf(p, today).next?.date ?? p.deadline ?? '';

/**
 * 制度の並べ方の決まり（ここだけ）：group の順（合う制度の一覧では段階。すべての制度の一覧では、どれも同じ）、
 * 同じ group のなかでは締切の近い順（受付が終わったもの・締切を過ぎたものは、そのいちばん後ろ。dueRank）、そのあとはデータの順。
 * 同じものどうしは、渡した順のまま。stay は、場所を動かさない行
 */
function byDue<T>(list: readonly T[], today: string, prog: (x: T) => Program, group: (x: T) => number, stay?: Stay): T[] {
  return list
    .map((x, i) => {
      const [p, day] = placedAs(prog(x), today, stay);
      return { x, i, g: group(x), r: dueRank(p, day), by: actBy(p, day) };
    })
    .sort((a, b) => {
      if (a.g !== b.g) return a.g - b.g;
      if (a.r !== b.r) return a.r - b.r;
      if (a.r === 0 && a.by !== b.by) return a.by < b.by ? -1 : 1;
      return a.i - b.i;
    })
    .map(y => y.x);
}

/**
 * 準備を始めた申請の並べ方（マイページの一覧と、申請の準備のメニュー）：動くべき日の近い順 → 日の決まっていないもの → 受付が終わったもの。
 * 先に済ませる手順の期限を過ぎた制度も、うしろへ回さない：依頼を済ませた人には、その締切が次に来る。同じ日のものは、渡した順のまま。
 * stay は、場所を動かさない行
 */
export function byActDay<T>(list: readonly T[], today: string, prog: (x: T) => Placeable, stay?: Stay): T[] {
  // 日付（YYYY-MM-DD）より後ろに並ぶ印：日が無い '~'、受付が終わった '~~'
  const key = (p: Dated, day: string): string => (isOver(p, day) ? '~~' : dueOf(p, day) || cutoffOf(p, day).next ? actBy(p, day) : '~');
  return list
    .map(x => ({ x, k: key(...placedAs(prog(x), today, stay)) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .map(y => y.x);
}

/**
 * 合う制度の並べ方：段階の順（対象の可能性が高い → … → 対象外の見込み）、
 * 同じ段階のなかでは締切の近い順（受付が終わったもの・締切を過ぎたものは、その段階のいちばん後ろ）、そのあとはデータの順。
 * 画面とかんたん応答は、組に分けてから並べる（groupPrograms・fitList）。これは、その前の並べ方：同じ決まり byDue のテストと、
 * 前の答えとくらべるテスト（chat/local.round1.ts）が使う
 */
export function orderMatches(list: readonly ProgramMatch[], today: string): ProgramMatch[] {
  return byDue(list, today, x => x.p, x => LV[x.m.lv].o);
}

/**
 * 立場でえらんだ「すべての制度」の一覧（'all' はすべて）。並べ方は、合う制度の一覧の1つの段階のなかと同じ
 * （締切の近い順 → 締切のないもの → 先の手順の期限を過ぎたもの → 受付が終わったもの。そのあとはデータの順）。
 * 「制度をさがす」の一覧と、チャットの「〜が使える制度は？」の答え（chat/local.ts）は、どちらもこれを使う
 * （答えの件数とはじめの5件が、答えのボタンで開く一覧と同じになるように）。stay は、画面の一覧で、場所を動かさない行
 */
export function programsFor<P extends Program>(programs: readonly P[], aud: AudId, today: string, stay?: Stay): P[] {
  return byDue(
    programs.filter(p => aud === 'all' || p.aud.includes(aud)),
    today,
    p => p,
    () => 0,
    stay
  );
}

/** 設定とくらべた制度の、5つの組（名前と見出しの下の文は content.ts の GROUPS） */
export type GroupId = keyof typeof GROUPS;
export type ProgramGroups = Record<GroupId, ProgramMatch[]>;

/**
 * 組のなかの段階の順：条件しだいより先に、対象の可能性が高いもの。必要なときに使えるもの → 受付を待つもの → 条件しだい → これから対象になるもの。
 * いまの設定では合わない見込みのもの（misfitOf）は、そのあと
 */
const IN_GROUP: Record<MatchLevel, number> = { when: 0, high: 1, maybe: 2, later: 3, no: 4 };
const rankIn = (x: ProgramMatch): number => (misfitOf(x.p, x.m) ? 5 : IN_GROUP[x.m.lv]);

/**
 * どの組か：
 *   対象外の見込み（no）→ 受付が終わった（over）→ 必要なとき・これから（when：必要になったときに使う制度（whenNote があるもの。条件しだいでも）・
 *   これから対象になる・受付がこれから・いまの設定では合わない見込み（misfitOf））
 *   → いま申請できそう（now：対象の可能性が高く、受付中か通年）→ 条件を確かめれば使える（cond：条件しだいと、依頼済みの人だけが申請できるもの）
 */
function groupOf(x: ProgramMatch, today: string): GroupId {
  const { lv } = x.m;
  if (lv === 'no') return 'no';
  if (isOver(x.p, today)) return 'over';
  if (x.p.whenNote || lv === 'when' || lv === 'later' || x.p.status === 'soon' || misfitOf(x.p, x.m)) return 'when';
  return lv === 'high' && !isCutPast(x.p, today) ? 'now' : 'cond';
}

/**
 * 設定とくらべた制度を、することで5つに分ける。どの制度も、どれか1つに入る（数の合計は、制度の数）。
 * 組のなかは、段階の順（条件を確かめれば使える・必要なとき／これから、の2つだけ：rankIn）→ 締切の近い順 → データの順（byDue）。
 * 受付が終わった組は、渡した順のまま（matchPrograms の、合いそうな順）。
 * 制度をさがす・マイページ・チャットの「私に合う制度は？」は、どれもこれを使う（同じ数になるように）。
 * stay は、画面の一覧で、場所を動かさない行（数を言うときは渡さない）
 */
export function groupPrograms(list: readonly ProgramMatch[], today: string, stay?: Stay): ProgramGroups {
  const out: ProgramGroups = { now: [], cond: [], when: [], over: [], no: [] };
  for (const x of list) {
    const [p, day] = placedAs(x.p, today, stay);
    out[groupOf({ p, m: x.m }, day)].push(x);
  }
  const sort = (xs: readonly ProgramMatch[], by: (x: ProgramMatch) => number = () => 0): ProgramMatch[] => byDue(xs, today, x => x.p, by, stay);
  return { now: sort(out.now), cond: sort(out.cond, rankIn), when: sort(out.when, rankIn), over: sort(out.over), no: sort(out.no) };
}

/** すべての制度の一覧の、4つの組（受付のようすで分ける。画面に並ぶ順） */
export const ALL_GROUPS = [
  { id: 'dated', name: '締切がある' },
  { id: 'always', name: '通年・これから' },
  { id: 'held', name: '依頼済みの人だけ' },
  { id: 'over', name: '受付が終わった' }
] as const;
export type AllGroupId = (typeof ALL_GROUPS)[number]['id'];

/** 立場でえらんだすべての制度を、受付のようすで分ける。つなげると programsFor と同じ並び（チャットの答えのはじめの5件が、画面と同じになるように） */
export function groupAll<P extends Program>(programs: readonly P[], aud: AudId, today: string, stay?: Stay): Record<AllGroupId, P[]> {
  const out: Record<AllGroupId, P[]> = { dated: [], always: [], held: [], over: [] };
  for (const p of programsFor(programs, aud, today, stay)) out[ALL_GROUPS[dueRank(...placedAs(p, today, stay))]!.id].push(p);
  return out;
}

/** 対象外の見込みを除いた制度を、画面に並ぶ順で。受付が終わったものと、いまの設定では合わない見込みのものも入るので、この数を「合いそう」とは言わない（言うのは fitAnswer） */
export const fitList = (g: ProgramGroups): ProgramMatch[] => [...g.now, ...g.cond, ...g.when, ...g.over];

/** いま受付中として数えるもの（受付が終わった・締切を過ぎた・先の手順の期限を過ぎた、のどれでもない） */
export const isOpenNow = (p: Program, today: string): boolean => !isOver(p, today) && !isCutPast(p, today);

/** 設定とくらべた結果の答え：ことばと、大きな数（0のときは無い）と、支える文 */
export interface FitAnswer {
  /** 「いま申請できそうな制度は、」。n が無いときは、これだけで1つの文 */
  text: string;
  n?: number;
  /** ほかにもあること（「条件を確かめれば使える制度は、ほかに4件です。」）と、せまい幅での短い言い方 */
  rest?: string;
  restShort?: string;
}

/**
 * 「必要なとき・これから」の組の言い方：必要なときに使えるものだけか、受付や対象がこれからのものだけか、両方か。
 * いまの設定では合わない見込みのものがあれば、使えるとは言わず、組の名前で言う
 */
function whenName(list: readonly ProgramMatch[]): string {
  if (list.some(x => misfitOf(x.p, x.m))) return `「${GROUPS.when.n}」の制度は、`;
  const need = list.filter(x => (x.p.whenNote || x.m.lv === 'when') && x.p.status !== 'soon').length;
  return need === list.length ? '必要なときに使える制度は、' : need ? '必要なときや、これから使える制度は、' : 'これから受付や対象になる制度は、';
}

/**
 * 帯の答え（制度をさがす・マイページ）。いま申請できそうな制度の数。0件なら、次に言えること（条件を確かめれば使える → 必要なとき・これから → 受付が終わった → 無い）。
 * 大きな数で「0件」とは言わない
 */
export function fitAnswer(g: ProgramGroups): FitAnswer {
  const more = (list: readonly ProgramMatch[], lead: string, short: string): Pick<FitAnswer, 'rest' | 'restShort'> =>
    list.length ? { rest: `${lead}ほかに${list.length}件です。`, restShort: `${short}、ほかに${list.length}件。` } : {};
  if (g.now.length) {
    const rest = g.cond.length ? more(g.cond, '条件を確かめれば使える制度は、', '条件を確かめれば') : more(g.when, whenName(g.when), '必要なとき・これから');
    return { text: 'いま申請できそうな制度は、', n: g.now.length, ...rest };
  }
  if (g.cond.length) return { text: '条件を確かめれば使える制度は、', n: g.cond.length, ...more(g.when, whenName(g.when), '必要なとき・これから') };
  if (g.when.length) return { text: whenName(g.when), n: g.when.length };
  if (g.over.length) return { text: 'いまの設定で合いそうな制度は、どれも受付が終わりました。' };
  return { text: 'いまの設定で合いそうな制度は、ありません。' };
}

/* ---------- 答えると分かること ---------- */

export interface AskField {
  field: ProfileField;
  /** 設定の項目の名前 */
  label: string;
  /** 答えると判定がはっきりする制度の名前（並びはデータの順） */
  programs: string[];
}

/**
 * 設定がまだの項目のうち、答えると判定が変わりうるもの。対象外の見込みの制度は、答えても変わらないので数えない。
 * 項目ごとに1つ。関係する制度の多い順（同じなら、マイページの項目の順）
 */
export function askFields(list: readonly ProgramMatch[], kind: KindId | ''): AskField[] {
  if (!kind) return [];
  const by = new Map<ProfileField, string[]>();
  for (const x of list) {
    if (x.m.lv === 'no') continue;
    for (const c of x.m.checks) {
      if (c.state !== 'ask') continue;
      const names = by.get(c.field) ?? [];
      if (!names.includes(x.p.name)) names.push(x.p.name);
      by.set(c.field, names);
    }
  }
  const order = PROFILE_FIELDS[kind];
  return [...by.entries()]
    .map(([field, programs]) => ({ field, label: fieldLabel(field, kind), programs }))
    .sort((a, b) => b.programs.length - a.programs.length || order.indexOf(a.field) - order.indexOf(b.field));
}

/* ---------- 開いた行の条件 ---------- */

export interface CardCheck {
  state: RuleCheck['state'];
  text: string;
  /** 設定の項目（ask のとき、マイページのどこで答えるか）。立場だけで決まったものにはない */
  field?: ProfileField;
  /** 合わなかったときの段階（ng のとき）。「対象外の見込み」でないもの（条件しだい・これから）は、×ではなく、その段階の印で出す */
  lv?: RuleCheck['lv'];
}

/**
 * 開いた行に出す条件の並び。段階を決めた条件（合わない・設定では分からない）を先に、
 * そのあとにほかの合わない条件、設定で答える項目、合った条件。同じ組のなかはデータの順。
 * 条件の無い制度（立場だけで決まったもの）は、判定の理由（why）を出す。「必要なときに使える」の説明（whenNote）は別に出すので入れない。
 * いまの設定では合わない見込みの制度（misfitOf）では、合わない条件を「条件しだい」とは言わず、合わないと言う（lv を付けない）。
 */
export function cardChecks(m: Match, p: Pick<Program, 'whenNote'>): CardCheck[] {
  if (!m.checks.length) {
    return m.why.filter(w => w !== p.whenNote).map(text => ({ state: m.lv === 'no' ? 'ng' : 'ok', text }));
  }
  const misfit = !!misfitOf(p, m);
  const group = (c: RuleCheck): number => {
    if (c.state === 'ng' || c.state === 'cap') return c.lv === m.lv ? 0 : 1;
    return c.state === 'ask' ? 2 : 3;
  };
  return m.checks
    .map((c, i) => ({ c, i, g: group(c) }))
    .sort((a, b) => a.g - b.g || a.i - b.i)
    .map(({ c }) => ({ state: c.state, text: c.text, field: c.field, ...(c.state === 'ng' && c.lv && !misfit ? { lv: c.lv } : {}) }));
}

/** 条件の印の段階：合わなかった条件のうち「対象外の見込み」でないものは、その段階（条件しだい・これから）。ほかは null */
export const tickLevel = (c: CardCheck): 'maybe' | 'later' | null => (c.state === 'ng' && (c.lv === 'maybe' || c.lv === 'later') ? c.lv : null);

/** 条件の印の読み上げ（画面では形と色で示す） */
export const CHECK_WORD: Record<RuleCheck['state'], string> = {
  ok: '合う',
  ng: '合わない',
  ask: '設定で答える',
  cap: '設定では分からない'
};

/** 設定とくらべた理由（行の「くわしく」）：合っている点・合わない点・条件（設定では決まらないこと）・設定に入れるとはっきりすること */
export interface Reasons {
  ok: string[];
  no: string[];
  cond: string[];
  asks: { field: ProfileField; text: string }[];
}

export function reasonsOf(p: Pick<Program, 'whenNote'>, m: Match | null): Reasons {
  const out: Reasons = { ok: [], no: [], cond: [], asks: [] };
  // いつ使えるか（「出産したときに使えます」）は、設定がまだの人にも、条件として言う
  if (p.whenNote && m?.lv !== 'no') out.cond.push(p.whenNote);
  if (!m) return out;
  for (const c of cardChecks(m, p)) {
    if (c.state === 'ok') out.ok.push(c.text);
    else if (c.state === 'ask' && c.field) out.asks.push({ field: c.field, text: c.text });
    else (c.state === 'ng' && !tickLevel(c) ? out.no : out.cond).push(c.text);
  }
  return out;
}

/**
 * 「名前について」の文：前の名前・似た名前のちがう制度などの説明（nameNote）と、ほかの呼び方（aka）。
 * 説明が、どの呼び方ももう言っていれば（「「IT導入補助金」から、名前が変わりました」）、呼び方はくり返さない
 */
export function nameLines(p: Pick<Program, 'aka' | 'nameNote'>): string[] {
  const aka = p.aka ?? [];
  const more = aka.some(a => !p.nameNote?.includes(`「${a}」`));
  return [...(p.nameNote ? [p.nameNote] : []), ...(more ? [`ほかの呼び方：${aka.join('、')}`] : [])];
}

/** 公式ページのリンク：もとにしたページと、案内のページ。https だけ・同じページは1つ */
export function sourcesOf(p: Pick<Program, 'sources' | 'link'>): SourceLink[] {
  const seen = new Set<string>();
  return [...(p.sources ?? []), p.link].filter(l => isHttps(l.url) && !seen.has(l.url) && !!seen.add(l.url));
}
