/**
 * マイページの帯（いちばん上の答え）と、申請の記録の並べ方。どれも純粋な関数（「きょう」は引数で受け取る）。
 * 帯は、その人にいま言えることのうち、はじめに当てはまるものを1文で言う：
 *   準備している申請 → ウォッチ中の締切 → 設定に合う制度 → 立場をえらんでもらう
 * 0件を大きな数で言わない（次に言えることを言う）
 */
import type { Program } from '../types.ts';
import { byDoneDay, type AppRecord, type AppRecords } from './apply.ts';
import { dayText, daysBetween } from './dates.ts';
import { COUNT_DAYS } from './due.ts';
import { byActDay, cutoffOf, deadlineTime, isOver, type FitAnswer, type Stay } from './find.ts';
import type { KindId } from './profile.ts';
import type { DeadlineTile } from './watch.ts';

export interface AppEntry {
  p: Program;
  rec: AppRecord;
}

export interface MyApps {
  /** 準備している申請：動くべき日の近い順（日の無いもの、受付が終わったものは、そのあと。find.ts の byActDay） */
  live: AppEntry[];
  /** 提出した申請：提出した日の新しい順（日を記録していないものは、そのあと。apply.ts の byDoneDay） */
  done: AppEntry[];
  /** 記録はあるが、制度がいまの一覧に無いもの（制度の ID） */
  lost: string[];
}

/** 申請の記録を、準備している・提出した・いまの一覧に無い、に分ける */
export function myApps(programs: readonly Program[], apps: AppRecords, today: string, stay?: Stay): MyApps {
  const has = (id: string): boolean => Object.prototype.hasOwnProperty.call(apps, id);
  const all = programs.filter(p => has(p.id)).map(p => ({ p, rec: apps[p.id]! }));
  const ids = new Set(programs.map(p => p.id));
  return {
    live: byActDay(all.filter(x => !x.rec.done), today, x => x.p, stay),
    done: all.filter(x => x.rec.done).sort((a, b) => byDoneDay(a.rec, b.rec)),
    lost: Object.keys(apps).filter(id => !ids.has(id))
  };
}

/** 文の中で太くする所（日付）をはさんだ1文 */
export interface Line {
  before: string;
  strong?: string;
  after?: string;
  /** 電話の幅で、この文の代わりに言う短い文（strong は、同じところに入る）。無ければ、同じ文 */
  short?: { before: string; after: string };
}

/** 残りの日数のことば：「きょう」「あした」「あと15日」。100日から先は ''（日付だけで言う） */
const leftWord = (n: number): string => (n < 0 || n > COUNT_DAYS ? '' : n === 0 ? 'きょう' : n === 1 ? 'あした' : `あと${n}日`);
const leftSentence = (n: number): string => {
  const w = leftWord(n);
  return w ? `。${w}です。` : '。';
};

/** 準備している申請のうち、次に来る日：締切か、締切より前に済ませる手順の期限。どれにも日が無ければ null */
export function nextDayLine(live: readonly AppEntry[], today: string): Line | null {
  for (const { p } of live) {
    if (isOver(p, today)) continue;
    const cut = cutoffOf(p, today).next;
    if (cut) return { before: `${cut.what}は、`, strong: dayText(cut.date, today), after: `まで${leftSentence(cut.left)}` };
    const left = p.deadline ? daysBetween(today, p.deadline) : null;
    if (p.deadline && left !== null) return { before: '次の締切は、', strong: `${dayText(p.deadline, today)}${deadlineTime(p)}`, after: leftSentence(left), short: { before: '次の締切は、', after: '。' } };
  }
  return null;
}

/** ウォッチ中の締切のうち、まだ来ていないもの（近い順のまま） */
export const aheadOf = (tiles: readonly DeadlineTile[]): DeadlineTile[] => tiles.filter(t => t.left >= 0);

/** いちばん近い締切までのことば：「あと2日」「きょう」。100日から先は、日付 */
const nearWord = (t: DeadlineTile, today: string): string => leftWord(t.left) || dayText(t.date, today);

/** ウォッチ中の締切の1文。1つも無ければ null */
export function watchLine(tiles: readonly DeadlineTile[], today: string): Line | null {
  const [first, ...rest] = aheadOf(tiles);
  if (!first) return null;
  const near = nearWord(first, today);
  const n = rest.length + 1;
  return rest.length
    ? { before: `ウォッチ中の締切は${n}件で、いちばん近いのは${near}です。`, short: { before: `ウォッチ中の締切は${n}件、近いのは${near}。`, after: '' } }
    : { before: `ウォッチ中の締切は1件で、${near}です。` };
}

/** 帯の、いちばんのボタン。apply は、その制度の申請の準備を開く。kind は、設定の「立場」へ。match・find は、制度をさがすへ */
export type HeadAct = { do: 'apply'; entry: AppEntry; label: string } | { do: 'kind' | 'match' | 'find'; label: string };

export interface MeHead {
  /** 答え。n があれば、大きな数 */
  answer: { before: string; n?: number; after?: string };
  /** 答えの下の文（2行まで） */
  lines: Line[];
  act: HeadAct;
}

export function meHead(x: {
  apps: MyApps;
  tiles: readonly DeadlineTile[];
  kind: KindId | '';
  /** 設定とくらべた答え（制度をさがすの帯と同じ：find.ts の fitAnswer）と、合う制度の一覧に、並ぶものがあるか（対象外の見込みのほか） */
  fit: FitAnswer;
  listed: boolean;
  programs: number;
  today: string;
}): MeHead {
  const { live, done, lost } = x.apps;
  const lines: Line[] = [];
  const add = (l: Line | string | null): void => {
    if (l) lines.push(typeof l === 'string' ? { before: l } : l);
  };
  const first = live[0];
  if (first) {
    const open = live.some(e => !isOver(e.p, x.today));
    add(open ? nextDayLine(live, x.today) : 'どれも、受付が終わっています。');
    add(watchLine(x.tiles, x.today));
    return { answer: { before: '準備している申請は、', n: live.length, after: '件。' }, lines, act: { do: 'apply', entry: first, label: open ? '準備を続ける' : '記録を見る' } };
  }
  // いまの一覧に無い制度の記録だけがある人に、「まだありません」とは言わない
  const none = done.length ? `提出した申請は、${done.length}件です。` : lost.length ? `いまの一覧に無い制度の記録が、${lost.length}件あります。` : '準備している申請は、まだありません。';
  const find: HeadAct = x.kind ? { do: 'match', label: '合う制度を見る' } : { do: 'find', label: '制度をさがす' };
  const ahead = aheadOf(x.tiles);
  if (ahead[0]) {
    const near = ahead[0];
    const word = leftWord(near.left);
    add({ before: ahead.length > 1 ? 'いちばん近いのは、' : '', strong: `${dayText(near.date, x.today)}${near.step ? '' : near.time}`, after: word ? `で、${word}です。` : 'です。' });
    add(none);
    return { answer: { before: 'ウォッチ中の締切は、', n: ahead.length, after: '件。' }, lines, act: find };
  }
  if (x.kind) {
    const { text, n, rest, restShort } = x.fit;
    if (rest) add({ before: rest, ...(restShort ? { short: { before: restShort, after: '' } } : {}) });
    add(none);
    const answer = n === undefined ? { before: text } : { before: text, n, after: '件。' };
    return { answer, lines, act: x.listed ? find : { do: 'find', label: '制度をさがす' } };
  }
  add(done.length ? none : '合いそうな制度をさがすための設定です。');
  return { answer: { before: '立場をえらぶと、', n: x.programs, after: 'の制度とくらべます。' }, lines, act: { do: 'kind', label: '立場をえらぶ' } };
}
