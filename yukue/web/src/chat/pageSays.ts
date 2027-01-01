/**
 * かんたん応答：「政策の動き」のページの節を、見出しのことばで聞かれたときの答え。
 *   ・「国会で何が決まった？」「臨時国会で成立した法律は何本？」「成立した法律は？」 … 決まったこと
 *   ・「政府の案は？」                                                         … 政府の案
 *   ・「まだ決まっていないことは？」「法律にならなかった案は？」                … 決まっていないこと
 * 何が・いくらから、いくらに・いつからも、本数も、ページと同じもの（state/updatesPage.ts の changesOf）から出す。中身の記録が無ければ null
 * （local.ts の、動きを並べる答え）。聞いているかどうかは basics.ts、時期や段階のことばの質問（「11月に成立した法律は？」「否決された法案は？」）は bills.ts
 */
import { hasPassed, sessionKindName, sessionName, sessionOf } from '../../../shared/session.ts';
import { aiMarked } from '../lib/aiMark.ts';
import { changeSay, lawsOf, startSay, startWords, type ChangeLine, type ChangeRow } from '../lib/changes.ts';
import { dayText } from '../lib/dates.ts';
import { aiTitle } from '../lib/updates.ts';
import { changesOf } from '../state/updatesPage.ts';
import { oldRecord } from './asOf.ts';
import type { DietSaid } from './basics.ts';
import { oldBills } from './bills.ts';
import { firstLinks } from './links.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

/** 「政策の動き」のページ（条件なし） */
export const ALL_MOVES: ReplyAction = { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } };

const LAW_ROWS = 5;
const PLAN_ROWS = 8;
const GONE_ROWS = 6;
/** はじめの n 個。残りが1つだけなら、それも（1つだけを「ほかに1件」とは言わない） */
const cut = <T>(xs: readonly T[], n: number): readonly T[] => (xs.length <= n + 1 ? xs : xs.slice(0, n));
const inParen = (text: string): string => (text ? `（${text}）` : '');

/** 変わること1つの行：「飲食料品の消費税：8%から1%に（2027年4月1日（木）から…）」 */
const rowSay = ({ name, c }: ChangeRow, start: string): string => `・${name}：${changeSay(c)}${inParen(start)}`;
const planSay = (r: ChangeRow, today: string): string => rowSay(r, startWords(r.c, today));
/** 1行だけのものの行。中身をまだ書いていない法律案は、題だけ（AIが書いた題には、印） */
const lineSay = (l: ChangeLine): string => `・${aiMarked(l.name, !l.c && !!l.u && aiTitle(l.u))}${l.to && `：${l.to}`}${inParen(l.end)}`;

/** はじめの2つの行を開くボタンと、ページ */
const acts = (rows: readonly ChangeRow[]): ReplyAction[] => [...rows.slice(0, 2).map((r): ReplyAction => ({ label: `「${r.name}」を開く`, run: { kind: 'update', id: r.key } })), ALL_MOVES];

/** 決まったことの答えの、法律のところ */
export interface LawsSay {
  /** 記録が古ければ、いつまでのものか */
  old: string[];
  /** どの国会で何本できたかと、おもなもの */
  lines: string[];
  /** 並べた行 */
  rows: ChangeRow[];
  /** 並べた国会の法律のうち、並べていない数。page は、その残りも「政策の動き」のページに並んでいるか（いちばん新しい国会の法律は、全部ある） */
  left: { n: number; page: boolean };
}

/** おもなものに並べる、1本の法律からの行の数（1本の法律だけで埋まらないように） */
const PER_LAW = 2;
/** おもなもの：暮らしに広くかかわるものから max 行。1本の法律からは PER_LAW 行まで（それで足りなければ、残りからも） */
function mainRows(rows: readonly ChangeRow[], max: number): ChangeRow[] {
  const of = new Map<string, number>();
  const few = rows.filter(r => {
    const n = (of.get(r.u.id) ?? 0) + 1;
    of.set(r.u.id, n);
    return n <= PER_LAW;
  });
  const got = new Set(few.slice(0, max));
  for (const r of rows) if (got.size < max) got.add(r);
  return rows.filter(r => got.has(r));
}

/**
 * 決まったこと：いちばん新しい国会でできた法律を、暮らしに広くかかわるものから max 件。said は、言われた国会（「臨時国会で」「第221回国会で」「前の国会で」）。
 * 新しい国会が始まっていて、まだ1本もできていなければ、そのことと、その前の国会のもの。中身を書いた法律が1つも無ければ null
 */
export function lawsSay(ctx: ChatContext, max: number, said?: DietSaid): LawsSay | null {
  const { model, today } = ctx;
  const bills = model.matters.filter(m => m.origin === 'bill');
  // 法律のできた国会（新しい順）
  const having = [...new Set(bills.filter(hasPassed).map(m => sessionOf(m, model.data.matters.sessions) ?? 0))].filter(Boolean).sort((a, b) => b - a);
  const written = having.filter(no => lawsOf(model, no, today).rows.length);
  if (!written.length) return null;
  const sessions = (model.data.matters.sessions ?? []).filter(s => s.from <= today);
  const name = (no: number): string => {
    const s = sessions.find(x => x.no === no);
    return s ? sessionName(s) : `第${no}回国会`;
  };
  const asked = said && (said.no ?? (said.prev ? sessions[1] : sessions.find(s => s.kind === said.of))?.no);
  const own = asked !== undefined && having.includes(asked) ? asked : null;
  const lines: string[] = [];
  if (said && !own) lines.push(`${said.no ? `第${said.no}回国会` : said.prev ? 'その前の国会' : sessionKindName(said.of!)}でできた法律は、記録にありません。載せているのは、${name(having[0]!)}のものです。`);
  // いちばん新しい国会の1文（「…に閉じた国会で、27本の法律ができました。」）は、ページと同じもの
  const { session, sessionNo } = changesOf(model, today);
  const latest = sessionNo ?? 0;
  // 「前の国会」は、閉じたばかりの国会のことかもしれないので、そちらの本数も
  if (said?.prev ? own : !said && latest && latest !== having[0]) lines.push(session!);
  const rows: ChangeRow[] = [];
  // 1つの法律で2つ以上のことが変わるなら、2つめからは、そう言う（並べた行を数えても、法律の数と合うように）
  const told = new Map<string, string>();
  const lawSay = (r: ChangeRow): string => {
    const first = told.get(r.u.id);
    if (!first) told.set(r.u.id, r.name);
    return rowSay(r, [startSay(r.c, today), first ? `「${first}」と同じ法律` : ''].filter(Boolean).join('。'));
  };
  let left = { n: 0, page: false };
  // 中身をまだ書いていない国会だけなら、その題と、書いてある国会のものも
  const show = own ? [own] : [...new Set([having[0]!, written[0]!])];
  for (const no of show) {
    const laws = lawsOf(model, no, today);
    const shown = laws.rows.length > max + 1 ? mainRows(laws.rows, max) : cut(laws.rows, max);
    const plain = laws.plain.slice(0, Math.max(0, max - shown.length));
    // 新しい国会のことを、先に言っていれば「その前の」
    const before = (!said || said.prev) && lines.length ? 'その前の' : '';
    lines.push(no === latest ? session! : `${before}${name(no)}でできた法律は、${laws.n}本です。`);
    left = { n: laws.n - new Set(shown.map(r => r.u.id)).size - plain.length, page: no === having[0] };
    if (left.n) lines.push('おもなものは、次のとおりです。');
    lines.push(...shown.map(lawSay), ...plain.map(t => `・${t}`));
    rows.push(...shown);
  }
  return { old: oldBills(ctx), lines, rows, left };
}

/** 「国会で何が決まった？」「臨時国会で成立した法律は何本？」「成立した法律は？」 */
export function ansLaws(ctx: ChatContext, said?: DietSaid): ChatReply | null {
  const s = lawsSay(ctx, LAW_ROWS, said);
  if (!s) return null;
  const { n, page } = s.left;
  return {
    text: [...s.old, ...s.lines, ...(n ? [page ? `ほかの${n}本も、「政策の動き」のページで見られます。` : `ほかに${n}本あります。`] : [])].join('\n'),
    actions: acts(s.rows),
    sources: firstLinks(s.rows.map(r => r.u))
  };
}

const PASS = '国会で可決されると、決まります。';

/** 「政府の案は？」 */
export function ansDrafts(ctx: ChatContext): ChatReply {
  const { model, today } = ctx;
  const { drafts } = changesOf(model, today);
  if (!drafts.n) return { text: '政府が決めて、国会でまだ決まっていない案は、記録にありません。', actions: [ALL_MOVES] };
  const all = [...drafts.rows.map(r => planSay(r, today)), ...drafts.lines.map(lineSay)];
  const shown = cut(all, PLAN_ROWS);
  const us = drafts.rows.slice(0, shown.length).map(r => r.u);
  return {
    text: [
      ...oldRecord(ctx, us[0]),
      `政府の案は、${drafts.n}件です。${drafts.day ? `${dayText(drafts.day, today)}に、閣議で決めたものです。` : ''}まだ決まりではありません。${PASS}`,
      ...shown,
      ...(all.length > shown.length ? [`ほかに${all.length - shown.length}件あります。`] : [])
    ].join('\n'),
    actions: acts(drafts.rows),
    sources: firstLinks(us)
  };
}

/** 成立しなかった案の数と行。どの党の案も、国会に出た日の順 */
function goneLines(ctx: ChatContext, n: number): string[] {
  const { model, today } = ctx;
  const { stopped, session } = changesOf(model, today).undecided;
  if (!stopped.length) return [];
  const shown = cut(stopped, n);
  const at = !session ? '' : today > session.to ? `${dayText(session.to, today)}に閉じた国会で、` : 'いまの国会で、';
  return [`${at}法律にならなかった案は、${stopped.length}件です。`, ...shown.map(lineSay), ...(stopped.length > shown.length ? [`ほかに${stopped.length - shown.length}件あります。`] : [])];
}

/** 「法律にならなかった案は？」「成立しなかった法案は？」。何をする案かを書いた記録が1つも無ければ null（止まった日の並び：bills.ts） */
export function ansGone(ctx: ChatContext): ChatReply | null {
  if (!changesOf(ctx.model, ctx.today).undecided.stopped.some(l => l.c)) return null;
  return { text: [...oldBills(ctx), ...goneLines(ctx, PLAN_ROWS)].join('\n'), actions: [ALL_MOVES] };
}

/** 「まだ決まっていないことは？」：国会で話し合いが続いている案、政府の案、法律にならなかった案。ahead（「これから決まることは？」）なら、政府の案から、これから決まるものだけ */
export function ansUndecided(ctx: ChatContext, ahead: boolean): ChatReply {
  const { model, today } = ctx;
  const { undecided, drafts } = changesOf(model, today);
  const talk = [...undecided.rows.map(r => planSay(r, today)), ...undecided.lines.map(lineSay)];
  const shown = cut(talk, PLAN_ROWS);
  const talks = [
    talk.length ? `国会で話し合いが続いている、議員の案は、${talk.length}件です。` : '国会で話し合いが続いている、議員の案は、記録にありません。',
    ...shown,
    ...(talk.length > shown.length ? [`ほかに${talk.length - shown.length}件あります。`] : [])
  ];
  if (ahead && drafts.n) {
    const plans = ansDrafts(ctx);
    return { ...plans, text: ['この先の見通しは、載せていません。', plans.text, ...(talk.length ? talks : [])].join('\n') };
  }
  const lines = [
    ...talks,
    ...(drafts.n ? [`政府の案（${drafts.n}件）も、まだ決まりではありません。「政府の案は？」と聞くと見られます。`] : []),
    ...(ahead ? [] : goneLines(ctx, GONE_ROWS))
  ];
  return { text: [...oldBills(ctx), ...lines].join('\n'), actions: acts(undecided.rows), ...(undecided.rows.length ? { sources: firstLinks(undecided.rows.map(r => r.u)) } : {}) };
}
