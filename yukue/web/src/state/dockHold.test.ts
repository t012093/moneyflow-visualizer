import { describe, expect, it } from 'vitest';
import { holdOnDock, type PageAt } from './dockHold.ts';

/** 開く前の位置と高さ。開くと本文がせまくなって行がふえ、押したボタン（at）は 465px の高さから下へ動く */
const BEFORE: PageAt = { y: 4131, height: 6160 };

/**
 * 「AIに聞く」のとなりのページ。開くと高さが 6160 → 6600（描き直してすぐ）→ 6766（図が2こま遅れて描き直す）になり、
 * 押したボタンの位置も、その分だけ下へ動く。もどす関数（hold）は、ボタンが測ったときの高さに来るまで、位置を足し引きする
 */
function tab(over: { overlay?: boolean; dock?: boolean } = {}) {
  const state = { dock: over.dock ?? false, view: 'flow', arg: 'social', reveal: null as unknown };
  const overlay = over.overlay ?? false;
  const page: PageAt = { ...BEFORE, height: state.dock ? 6766 : BEFORE.height };
  /** ボタンの、ページの上からの位置（上の行がふえた分だけ下がる） */
  const button = (): number => 4596 + (page.height - BEFORE.height);
  const log: string[] = [];
  const subs = new Set<() => void>();
  const frames: (() => void)[] = [];
  const inputs = new Set<() => void>();
  const set = (patch: Partial<typeof state>): void => {
    Object.assign(state, patch);
    for (const fn of [...subs]) fn();
  };
  const h = holdOnDock(
    {
      getState: () => state,
      subscribe: fn => {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      isOverlay: () => overlay
    },
    {
      hold: () => {
        const top = button() - page.y;
        log.push('測る');
        return () => {
          page.y = button() - top;
          log.push('保つ');
        };
      },
      at: () => ({ ...page }),
      to: y => {
        page.y = y;
        log.push(`位置:${y}`);
      },
      frame: fn => {
        frames.push(fn);
        return () => {
          const i = frames.indexOf(fn);
          if (i >= 0) frames.splice(i, 1);
        };
      },
      input: fn => {
        inputs.add(fn);
        return () => inputs.delete(fn);
      }
    }
  );
  /** n こま進める（残っているこまの数を返す） */
  const run = (n: number): number => {
    for (let i = 0; i < n; i++) frames.splice(0).forEach(fn => fn());
    return frames.length;
  };
  /** 開く・閉じる：知らせ → 描き直し → flush → 2こま遅れて、図も描き直す → 落ち着くまで */
  const toggle = (dock: boolean): void => {
    set({ dock });
    if (!overlay) page.height += dock ? 440 : -440;
    h.flush();
    run(1);
    if (!overlay) page.height += dock ? 166 : -166;
    run(20);
  };
  return { state, page, log, h, set, toggle, run, button, input: () => [...inputs].forEach(fn => fn()), inputs };
}

describe('「AIに聞く」をとなりに開く・閉じるときも、見ている所を保つ（holdOnDock）', () => {
  it('開くときは、押したボタンが画面の同じ高さに残る（図が遅れて描き直しても）。動かさずに閉じたら、開く前とちょうど同じ位置に', () => {
    const t = tab();
    for (let i = 0; i < 2; i++) {
      t.toggle(true);
      expect(t.page.height).toBe(6766);
      expect(t.button() - t.page.y).toBe(465);
      t.toggle(false);
      expect(t.page).toEqual(BEFORE);
    }
    expect(t.log.filter(l => l === '測る')).toHaveLength(4);
    expect(t.log.filter(l => l.startsWith('位置'))).toEqual(['位置:4131', '位置:4131']);
  });

  it('落ち着いたら、見届けるのをやめる（こまも、読む人の操作も、もう見ない）', () => {
    const t = tab();
    t.toggle(true);
    expect(t.run(0)).toBe(0);
    expect(t.inputs.size).toBe(0);
  });

  it('開いているあいだに画面を送っていたら、もとの位置へはもどさず、いま見ている所を保つ', () => {
    const t = tab();
    t.toggle(true);
    t.page.y += 300;
    const top = t.button() - t.page.y;
    t.toggle(false);
    expect(t.log.some(l => l.startsWith('位置'))).toBe(false);
    expect(t.button() - t.page.y).toBe(top);
  });

  it('別の画面へ移っていたら・中身が変わってページの高さがちがえば、もとの位置へはもどさない', () => {
    const moved = tab();
    moved.toggle(true);
    moved.set({ view: 'updates', arg: '' });
    moved.toggle(false);
    expect(moved.log.some(l => l.startsWith('位置'))).toBe(false);

    const grown = tab();
    grown.toggle(true);
    grown.page.height += 80;
    grown.toggle(false);
    expect(grown.log.some(l => l.startsWith('位置'))).toBe(false);
  });

  it('答えが別の画面や1件を見せたら、そこでやめる（取り合わない）。閉じるときも、もとの位置へはもどさない', () => {
    for (const patch of [{ arg: 'debt' }, { reveal: { kind: 'up', id: 'a' } }]) {
      // 描き直す前に開いたとき：何もしない
      const early = tab();
      early.set({ dock: true });
      early.set(patch);
      early.page.height += 606;
      early.h.flush();
      expect(early.log).toEqual(['測る']);
      expect(early.run(1)).toBe(0);
      early.toggle(false);
      expect(early.log.some(l => l.startsWith('位置'))).toBe(false);

      // 見届けているあいだに開いたとき：その先は、その動きにまかせる
      const late = tab();
      late.set({ dock: true });
      late.page.height += 440;
      late.h.flush();
      late.set(patch);
      late.page.height += 166;
      late.page.y = 900;
      expect(late.run(1)).toBe(0);
      expect(late.page.y).toBe(900);
      expect(late.inputs.size).toBe(0);
    }
  });

  it('見届けているあいだに、読む人が操作したら・スクロールバーで動かしたら、やめる', () => {
    const typed = tab();
    typed.set({ dock: true });
    typed.page.height += 606;
    typed.h.flush();
    typed.input();
    expect(typed.run(1)).toBe(0);
    // 打っただけなら、位置は動いていないので、閉じたらもとの位置に
    typed.toggle(false);
    expect(typed.page).toEqual(BEFORE);

    const dragged = tab();
    dragged.set({ dock: true });
    dragged.page.height += 606;
    dragged.h.flush();
    dragged.page.y += 500;
    expect(dragged.run(1)).toBe(0);
    dragged.toggle(false);
    expect(dragged.log.some(l => l.startsWith('位置'))).toBe(false);
  });

  it('落ち着く前に、すぐ閉じても、開く前とちょうど同じ位置に。描き直しの前に閉じたら、古い所を持ち込まない', () => {
    const t = tab();
    t.set({ dock: true });
    t.page.height += 440;
    t.h.flush();
    t.set({ dock: false });
    t.page.height -= 440;
    t.h.flush();
    t.run(20);
    expect(t.page).toEqual(BEFORE);

    const none = tab();
    none.set({ dock: true });
    none.set({ dock: false });
    none.h.flush();
    none.run(20);
    expect(none.page).toEqual(BEFORE);
    expect(none.log.some(l => l.startsWith('位置'))).toBe(false);
  });

  it('はじめから開いていたとき（前に開いたままにしたとき）は、開く前の位置が無いので、いま見ている所を保つ', () => {
    const t = tab({ dock: true });
    const top = t.button() - t.page.y;
    t.toggle(false);
    expect(t.button() - t.page.y).toBe(top);
    expect(t.log.some(l => l.startsWith('位置'))).toBe(false);
  });

  it('かぶせて開くとき（せまい画面）と、開け閉めの無い知らせでは、測らない', () => {
    const t = tab({ overlay: true });
    t.toggle(true);
    t.toggle(false);
    t.set({ arg: 'debt' });
    t.h.flush();
    expect(t.log).toEqual([]);
    expect(t.page).toEqual(BEFORE);
  });

  it('やめたあとは、測らず、もどさない', () => {
    const t = tab();
    t.set({ dock: true });
    t.h.stop();
    t.h.flush();
    t.set({ dock: false });
    expect(t.log).toEqual(['測る']);
    expect(t.run(1)).toBe(0);
  });
});
