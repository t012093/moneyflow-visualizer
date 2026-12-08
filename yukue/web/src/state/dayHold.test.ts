import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeStorage, makeModel } from '../test/fixtures.ts';
import { holdOnDayChange } from './dayHold.ts';
import { AppStore, type Env } from './store.ts';

describe('日付が変わったときも、フォーカスと見ている所を保つ（holdOnDayChange）', () => {
  beforeEach(() => vi.stubGlobal('localStorage', fakeStorage()));
  afterEach(() => vi.unstubAllGlobals());

  /** 日本時間の 12月4日 23:59:30 のタブ */
  function tab() {
    const t = { now: new Date('2026-12-04T14:59:30.000Z') };
    const env: Env = { readHash: () => 'watch', writeHash: () => undefined, isOverlay: () => false, now: () => t.now };
    const store = new AppStore(makeModel(), env);
    const log: string[] = [];
    const hold = vi.fn(() => {
      // 測るのは、ストアが新しい日付を入れて知らせた時点（画面はまだ前の日のまま）
      log.push(`hold:${store.getState().today}`);
      return () => log.push('restore');
    });
    const h = holdOnDayChange(store, hold);
    return { store, t, h, hold, log };
  }

  it('日付が変わった知らせで1回だけ測り、描き直したあと（flush）で1回だけもどす', () => {
    const { store, t, h, hold, log } = tab();
    t.now = new Date('2026-12-04T15:00:00.050Z');
    store.checkDay();
    expect(hold).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['hold:2026-12-05']);
    h.flush();
    h.flush();
    expect(log).toEqual(['hold:2026-12-05', 'restore']);
  });

  it('日付の変わらない知らせ（打った文字・開いたもの・同じ日のままの checkDay）では測らない', () => {
    const { store, h, hold, log } = tab();
    store.setDock(true);
    store.checkDay();
    h.flush();
    expect(hold).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });

  it('もどす前に、もう一度知らせが来ても、最初に測った所へもどす（測り直さない）', () => {
    const { store, t, h, hold, log } = tab();
    t.now = new Date('2026-12-04T15:00:00.050Z');
    store.checkDay();
    store.setDock(true);
    t.now = new Date('2026-12-05T15:00:00.050Z');
    store.checkDay();
    expect(hold).toHaveBeenCalledTimes(1);
    h.flush();
    expect(log).toEqual(['hold:2026-12-05', 'restore']);
  });

  it('やめたあとは、測らず、もどさない', () => {
    const { store, t, h, hold, log } = tab();
    t.now = new Date('2026-12-04T15:00:00.050Z');
    store.checkDay();
    h.stop();
    h.flush();
    t.now = new Date('2026-12-05T15:00:00.050Z');
    store.checkDay();
    expect(hold).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['hold:2026-12-05']);
  });
});
