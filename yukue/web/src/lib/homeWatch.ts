/** ホームの「ウォッチ」の池に並べるもの：前回からの変化、近い締切、日の決まっていない節目 */
import type { Matter, UpdateItem } from '../types.ts';
import { plainTitle } from './matters.ts';
import { changeMeta, type ChangeKind, type DeadlineTile, type UpcomingRow, type WatchChange, type WatchSummary } from './watch.ts';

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

/**
 * 池の、押すと動く行の2行目（text）と、その行が何のことか（name。ボタンの読み上げに足す）。
 * 案件の行は、種類を言わない（池の行は、どれもウォッチしているもの。言うと、名前の終わりが「…」で切れる）。待ち受け・締切の行は言う（changeMeta）。
 * 案件の名前は、人が書いた短い題があれば、それ（ウォッチの行の、題の下の文と同じ：lib/matters.ts の plainTitle）。
 * 時期のことば（「日付は未記録」）と名前は、短いほうを先に：行が切れるのは、いつも長いほう（たいていは、法律の正式な名前）の終わり
 */
export function pondMeta(r: Pick<WatchChange | UpcomingRow, 'kind' | 'of'> & Pick<UpcomingRow, 'note'>, m: Matter | null, upById: ReadonlyMap<string, UpdateItem>): { name: string; text: string } {
  if (r.kind !== 'matter') return { name: r.of, text: changeMeta(r.kind, r.of) };
  const name = (m && plainTitle(m, upById)) ?? r.of;
  if (!r.note) return { name, text: name };
  return { name, text: ([...name].length < [...r.note].length ? [name, r.note] : [r.note, name]).join(' ・ ') };
}

export function homeWatch(sum: Pick<WatchSummary, 'changes' | 'upcoming' | 'deadlines'>): HomeWatch {
  const live = sum.deadlines.filter(d => d.left >= 0);
  const next = sum.upcoming.filter(u => !isDeadline(u.kind) && !u.date);
  const deadlines = live.slice(0, POND_DEADLINES);
  // 締切が近づいたという知らせは、下の締切の行がそのまま言うので、行を分けない
  const shown = new Set(deadlines.map(d => 'wd-' + d.key));
  const news = sum.changes.filter(c => !(c.kind === 'deadline' && shown.has(c.target)));
  const out = { changes: news.slice(0, POND_CHANGES), deadlines, next: next.slice(0, POND_NEXT) };
  const more = news.length - out.changes.length + (live.length - out.deadlines.length) + (next.length - out.next.length);
  const count = sum.changes.length ? ({ kind: 'changes', n: sum.changes.length } as const) : live.length ? ({ kind: 'deadlines', n: live.length } as const) : null;
  return { count, ...out, more };
}
