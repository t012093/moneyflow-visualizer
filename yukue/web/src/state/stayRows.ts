/**
 * 制度の一覧（制度をさがす・マイページ・申請の準備の記録）で、読んでいる行の場所を、時刻が変わっても動かさない。
 * 締切の時刻を過ぎるか（lib/timeUp.ts）、日付が変わると、その制度は「受付が終わった」ほうへ並び変わる。読んでいる途中の行
 * （「くわしく」が開いている行と、フォーカスのある行）は、読みはじめたときの時点のまま並べ（lib/find.ts の Stay）、とじて、
 * フォーカスも離れたら、いまの時点の場所へ移す。行に書くことば（「締切を過ぎました」）は、すぐに変わる。
 * 画面を離れて、もう一度開いたときは、はじめから、いまの時点の場所。行と一覧の側は components/stayRow.ts
 */
import type { PlacedAt, Stay } from '../lib/find.ts';

const same = (a: PlacedAt, b: PlacedAt): boolean => a.today === b.today && a.timeUp === b.timeUp;

/** 動かさない行の控え。later は、行を移すのを、少しあとにする */
export class StayRows {
  private rows = new Map<string, PlacedAt>();
  /** 離れたが、まだ移していない行 */
  private readonly left = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly later: (move: () => void) => void;

  constructor(later: (move: () => void) => void) {
    this.later = later;
  }

  /** 並べるときに渡すもの。中身が足されても同じもの（場所は変わらない）で、行を移すときにだけ、新しいものになる */
  get = (): Stay => this.rows;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** 読みはじめた行。now は、いまの時点。まだ移していない行なら、前の時点のまま */
  stay(id: string, now: PlacedAt): void {
    this.left.delete(id);
    if (!this.rows.has(id)) this.rows.set(id, now);
  }

  /** 離れた行。読んでいるあいだに時刻が変わっていたら、あとで移す（変わっていなければ、場所は同じ） */
  leave(id: string, now: PlacedAt): void {
    const at = this.rows.get(id);
    if (!at) return;
    if (same(at, now)) {
      this.rows.delete(id);
      return;
    }
    this.left.add(id);
    this.later(() => this.move());
  }

  private move(): void {
    if (!this.left.size) return;
    this.rows = new Map([...this.rows].filter(([id]) => !this.left.has(id)));
    this.left.clear();
    for (const fn of [...this.listeners]) fn();
  }
}

/** 行を移すあいだ、見ている所を保つもの（App.tsx の holdPlace で）。入れるのは App.tsx */
let keepPlace = (move: () => void): void => move();
export const moveRowsWith = (fn: (move: () => void) => void): void => {
  keepPlace = fn;
};

/** 離れてから移すまで（ミリ秒） */
const LEAVE_MS = 120;
/** 押している途中には移さない：フォーカスは押しはじめで離れるので、そこで行が動くと、押した所がずれて、押したことにならない */
const afterPress = (move: () => void): void => {
  window.setTimeout(() => (document.querySelector(':active') ? afterPress(move) : keepPlace(move)), LEAVE_MS);
};

/** 画面で使う、1つだけの控え */
export const stayRows = new StayRows(afterPress);
