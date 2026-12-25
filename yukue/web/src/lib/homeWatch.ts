/** ホームの「ウォッチ」の池に並べるもの：前回見たときからの変化、近い締切、日の決まっていない節目 */
import { isAhead, type ChangeKind, type DeadlineTile, type WatchSummary } from './watch.ts';

export const POND_CHANGES = 3;
export const POND_DEADLINES = 5;
export const POND_NEXT = 2;

export interface HomeWatch {
  /** 見出しに出す数が、何の数か。変化の数は、上のメニューの数と同じ */
  count: { kind: 'changes' | 'deadlines'; n: number } | null;
  changes: WatchSummary['changes'];
  deadlines: DeadlineTile[];
  next: WatchSummary['upcoming'];
  /** ここに出さなかった、ウォッチの中身の数 */
  more: number;
}

/** 締切の節目は、締切の行に出すので、節目からは外す */
const isDeadline = (kind: ChangeKind): boolean => kind === 'deadline';

/**
 * 池の締切の行の並び：出している締切（homeWatch の deadlines）に、いま外した行を、もとあった所へ入れたもの。
 * whole は、外したものも入れたウォッチのまとめ（lib/removed.ts の watchWith。ウォッチの画面と同じ並べ方。同じ日の締切どうしでも、
 * 外した行がほかの行の前後へ動かないように、日付だけでは並べない）
 */
export function pondDeadlines(shown: readonly DeadlineTile[], whole: readonly DeadlineTile[], gone: ReadonlySet<string>): DeadlineTile[] {
  const keys = new Set(shown.map(d => d.key));
  return whole.filter(d => keys.has(d.key) || gone.has(d.key));
}

export function homeWatch(sum: Pick<WatchSummary, 'changes' | 'upcoming' | 'deadlines'>): HomeWatch {
  const live = sum.deadlines.filter(isAhead);
  const next = sum.upcoming.filter(u => !isDeadline(u.kind) && !u.date);
  const deadlines = live.slice(0, POND_DEADLINES);
  // 締切が近づいたという知らせは、下の締切の行がそのまま言うので、行を分けない
  const shown = new Set(deadlines.map(d => 'wd-' + d.key));
  const news = sum.changes.filter(c => !(c.kind === 'deadline' && shown.has(c.target)));
  // 遠い仮の締切（締切の定めがないものとして扱う）と、新しい申請を受け付けていない窓口は、来る日ではないので、池の行にも見出しの数にもしない。
  // ウォッチの画面にはある（more。知らせの行に出ていれば、重ねて数えない）
  const told = new Set(news.map(c => c.target));
  const other = sum.deadlines.filter(d => d.left >= 0 && !isAhead(d) && !told.has('wd-' + d.key));
  const out = { changes: news.slice(0, POND_CHANGES), deadlines, next: next.slice(0, POND_NEXT) };
  const more = news.length - out.changes.length + (live.length - out.deadlines.length) + other.length + (next.length - out.next.length);
  const count = sum.changes.length ? ({ kind: 'changes', n: sum.changes.length } as const) : live.length ? ({ kind: 'deadlines', n: live.length } as const) : null;
  return { count, ...out, more };
}
