/**
 * ウォッチの画面の、帯の1文・中のメニュー・締切の行の言い方。どれも純粋な関数（「きょう」は引数で受け取る）。
 * 中身のまとめ（数・並び）は lib/watch.ts の summarizeWatch、画面は views/WatchView.tsx と components/watch/
 */
import type { Program } from '../types.ts';
import { dayText } from './dates.ts';
import { dueView, farDue, programDue, rowAmt, rowWho, shortName, type DueView } from './due.ts';
import { statusWord, withDeadline } from './find.ts';
import { listedUntil, SHUT_WORD } from './jgrants.ts';
import type { ChangeKind, DeadlineTile, WatchChange, WatchState, WatchSummary } from './watch.ts';

/* ---------- 帯 ---------- */

/** 画面の節（id）。締切・追っている案件・待ち受け・分野 */
export const PARTS = { deadline: 'w-dl', matter: 'w-m', cond: 'w-stand', follow: 'w-follow' } as const;

/**
 * 帯の答え：
 *   moved   … 前回から、N件の動きがある（ファイルが届いていないときも、いま分かっている数を言う）
 *   calm    … 動きは無い（要るファイルが、どれも読めたとき）
 *   waiting … 要るファイルを待っているので、まだ数えている
 *   failed  … 要るファイルが読めなかったので、数えきれない
 *   empty   … まだ、何も置いていない
 */
export type BandState = 'moved' | 'calm' | 'waiting' | 'failed' | 'empty';

export function bandState(changes: number, watching: boolean, unsure: { waiting: number; failed: number }): BandState {
  if (!watching) return 'empty';
  if (changes > 0) return 'moved';
  return unsure.failed ? 'failed' : unsure.waiting ? 'waiting' : 'calm';
}

/** 帯の1文（moved は数が大きいので、画面が組み立てる） */
export const BAND_ANSWER: Record<Exclude<BandState, 'moved'>, string> = {
  calm: '前回から、動きはありません。',
  waiting: '前回からの動きを、数えています。',
  failed: '前回からの動きを、数えきれません。',
  empty: 'まだ、何もウォッチしていません。'
};

const KIND_WORD: readonly (readonly [ChangeKind, string])[] = [
  ['matter', '案件'],
  ['cond', '待ち受け'],
  ['deadline', '締切']
];

/** 動きの内訳：「案件 4件、待ち受け 2件、締切 3件です。」（あるものだけ） */
export function changesByKind(changes: readonly Pick<WatchChange, 'kind'>[]): string {
  const parts = KIND_WORD.map(([k, word]) => [word, changes.filter(c => c.kind === k).length] as const).filter(([, n]) => n > 0);
  return parts.length ? `${parts.map(([word, n]) => `${word} ${n}件`).join('、')}です。` : '';
}

/** 帯が、いま何を見せているか（読み上げを決めるのに見るところ） */
export interface DigestShown {
  /** 動いたことの行 */
  rows: readonly Pick<WatchChange, 'key' | 'text' | 'of'>[];
  /** 要るファイルが届いていない・読めなかったので、言い切れない */
  unsure: boolean;
  /** 読む人が置いたもの */
  w: Pick<WatchState, 'matters' | 'conds' | 'deadlines'>;
}

/**
 * 「前回からの変化」に、読み上げることが起きたか：要るファイルが届いて、言い切れるようになった・行がふえた・同じ行の文が変わった
 * （数は同じでも、「あと1日」が「きょうが締切です」になった、など）。行が減っただけ・並びが変わっただけのときは、言わない。
 * 読む人が置いたものが変わったとき（足した・外した・もどした・ほかのタブで変えた）も、言わない（押したことの結果は、その場の行が言う）
 */
export function digestNews(was: DigestShown, now: DigestShown): boolean {
  if (now.unsure || was.w.matters !== now.w.matters || was.w.conds !== now.w.conds || was.w.deadlines !== now.w.deadlines) return false;
  if (was.unsure) return true;
  const before = new Map(was.rows.map(r => [r.key, r]));
  return now.rows.some(r => {
    const b = before.get(r.key);
    return !b || b.text !== r.text || b.of !== r.of;
  });
}

/** 動きが無いときの、帯のおもなボタン：空でないはじめの節へ（締切・案件・待ち受けの順）。どれも空なら null */
export function firstPart(sum: Pick<WatchSummary, 'deadlines' | 'matters' | 'conds'>): { id: string; label: string } | null {
  if (sum.deadlines.length) return { id: PARTS.deadline, label: '締切を見る' };
  if (sum.matters.length) return { id: PARTS.matter, label: '案件を見る' };
  if (sum.conds.length) return { id: PARTS.cond, label: '待ち受けを見る' };
  return null;
}

/* ---------- 締切の行 ---------- */

/**
 * 締切の行の、いちばん左：動く日（締切より前に済ませる手順の期限がまだなら、その期限）まで、あと何日か。
 * 手順の期限を過ぎて締切の前は、日数ではなく「依頼済みの人だけ」（ほかの人は、もう申請できない。朱にも線にもしない）。
 * 締切の日より早く受付が終わった制度は「受付終了」。前に置いた、Jグランツの遠い仮の締切は「締切の定めなし」、
 * 新しい申請を受け付けていない窓口は「新規の受付なし」と、Jグランツに載っている日
 */
export function tileDue(d: DeadlineTile, today: string): DueView {
  if (d.shut && d.left >= 0) return { word: SHUT_WORD, rest: listedUntil(d.end, today, d.time), soon: false, over: true };
  if (d.far) return farDue(d.end, today);
  const p = d.c?.prog;
  if (p && d.c?.src === 'program' && p.status === 'closed' && d.left >= 0) return programDue(p, today);
  if (p && d.stepPast && d.left >= 0) {
    return { word: statusWord(withDeadline(p, d.end), today), date: dayText(d.end, today), rest: `${d.time}まで`, soon: false, over: false };
  }
  return dueView(d.date, today, d.step ? '' : d.time, d.left < 0) ?? { word: '締切', date: d.end, soon: false, over: false };
}

/** 締切の並び：近い順（lib/watch.ts の deadlineTiles）のうち、終わったもの（締切を過ぎた・受付が終わった）は、まだ動けるもののあとに */
export function orderTiles(tiles: readonly DeadlineTile[], today: string): DeadlineTile[] {
  const over = (d: DeadlineTile): number => (tileDue(d, today).over ? 1 : 0);
  return [...tiles].sort((a, b) => over(a) - over(b));
}

export interface TileText {
  /** 行の名前（制度は短い名前） */
  name: string;
  /** だれのため・どんなものか */
  who: string;
  amount: string;
  /** 金額が無いとき、そう言えるもの（Jグランツの補助金は、上限額の欄が空いていると分かっている） */
  noAmount: string;
}

/** 締切の行のことば。ministry は、政策の動きの府省の名前。金額は、分からないことを「記載なし」とは言わない（言えるのはJグランツだけ） */
export function tileText(d: DeadlineTile, ministry = ''): TileText {
  const c = d.c ?? d.shut;
  const p: Program | null = c?.prog ?? null;
  if (p) return { name: shortName(p), who: rowWho(p), amount: rowAmt(p), noAmount: '' };
  if (c?.src === 'jgrant') return { name: d.title, who: c.area ? `対象の地域：${c.area}` : 'Jグランツの補助金', amount: c.amount ?? '', noAmount: c.amount ? '' : '上限額の記載なし' };
  if (c) return { name: d.title, who: [c.kind, ministry].filter(Boolean).join('・'), amount: c.amount ?? '', noAmount: '' };
  return { name: d.title, who: '', amount: '', noAmount: '' };
}
