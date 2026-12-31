/**
 * 外したもの（「外す」「やめる」）と、「もどす」。どれも純粋な関数。保存と書きかえは state/store.ts（takeOut・putBack）、画面は components/Undo.tsx。
 * 外したものは、もどせるように、その場所に1行（「…を外しました。もどす」）で残す。持っているのは外した画面だけで、保存しない（画面を移ると片づく）。
 */
import type { AppRecord, AppRecords } from './apply.ts';
import type { Condition, WatchedDeadline, WatchedMatter, WatchState } from './watch.ts';

/**
 * 外したもの：外す前とまったく同じ中身（前回見たときの段階の控え・申請の答えと下書きも）を、同じ場所へもどすための控え。
 * at は、外したときに、並びの何番目だったか。
 * 締切の twins は、同じ補助金を、ちがう入口（Jグランツ・制度・動き）から二度置いていたときの、残りの控え（画面では1行なので、いっしょに外して、いっしょにもどす。前から順）
 */
export type Removed =
  | { kind: 'matter'; item: WatchedMatter; at: number }
  | { kind: 'cond'; item: Condition; at: number }
  | { kind: 'deadline'; item: WatchedDeadline; at: number; twins?: readonly { item: WatchedDeadline; at: number }[] }
  | { kind: 'app'; id: string; item: AppRecord };

/** 外したものの名前（画面の中で、1つに決まる） */
export const removedKey = (r: Removed): string => (r.kind === 'app' ? `app:${r.id}` : r.kind === 'deadline' ? `deadline:${r.item.key}` : `${r.kind}:${r.item.id}`);

const into = <T>(list: readonly T[], item: T, at: number): T[] => [...list.slice(0, at), item, ...list.slice(at)];

/** ウォッチに、外したものを1つ、外した場所へもどした形 */
export function putInto(w: WatchState, r: Removed): WatchState {
  if (r.kind === 'matter') return { ...w, matters: into(w.matters, r.item, r.at) };
  if (r.kind === 'cond') return { ...w, conds: into(w.conds, r.item, r.at) };
  if (r.kind === 'deadline') return { ...w, deadlines: [r, ...(r.twins ?? [])].reduce((list, x) => into(list, x.item, x.at), w.deadlines) };
  return w;
}

/**
 * 画面に並べる形：いまのウォッチに、外したもの（外した順）も、もとの場所に入れたもの。外した行が、その場で1行に変わるように（ほかの行は動かない）。
 * あとに外したものから順にもどす（場所の番号は、外したときの並びのものなので）
 */
export const watchWith = (w: WatchState, gone: readonly Removed[]): WatchState => [...gone].reverse().reduce(putInto, w);

/** 申請の記録も、同じく */
export const appsWith = (apps: AppRecords, gone: readonly Removed[]): AppRecords => gone.reduce<AppRecords>((a, r) => (r.kind === 'app' ? { ...a, [r.id]: r.item } : a), apps);

type InWatch = Exclude<Removed, { kind: 'app' }>;
const listOf = (w: WatchState, kind: InWatch['kind']): readonly InWatch['item'][] => (kind === 'matter' ? w.matters : kind === 'cond' ? w.conds : w.deadlines);
/** 控えの場所を、並び list での場所に付け直す */
function reseat(r: InWatch, list: readonly InWatch['item'][]): InWatch {
  const at = list.indexOf(r.item);
  return r.kind === 'deadline' && r.twins ? { ...r, at, twins: r.twins.map(t => ({ ...t, at: list.indexOf(t.item) })) } : { ...r, at };
}

/**
 * back をもどすときの、いまの並びでの場所と、残りの外したものの新しい場所。控えの at は、外したときの並びでの番号なので、
 * 外した順と違う順にもどすときは、そのまま使えない。画面の並び（watchWith）が変わらないように、残りを外した順にもう一度外して、番号を付け直す
 */
export function planBack(w: WatchState, gone: readonly Removed[], back: Removed): { back: Removed; rest: Removed[] } {
  const rest = gone.filter(r => r !== back);
  if (back.kind === 'app') return { back, rest };
  let list = listOf(watchWith(w, gone), back.kind);
  const moved = rest.map(r => {
    if (r.kind !== back.kind) return r;
    const seat = reseat(r as InWatch, list);
    const off: readonly InWatch['item'][] = [r.item, ...(r.kind === 'deadline' ? (r.twins ?? []).map(t => t.item) : [])];
    list = list.filter(x => !off.includes(x));
    return seat;
  });
  return { back: reseat(back, list), rest: moved };
}
