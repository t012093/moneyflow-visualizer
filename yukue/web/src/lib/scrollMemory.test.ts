import { describe, expect, it } from 'vitest';
import { ENTRY_KEY, ScrollMemory, entryKeyOf, withEntryKey, type ScrollEnv } from './scrollMemory.ts';
import { listMarkOf, withListMark } from './projects.ts';

/** 履歴とスクロールのまね。go は新しい項目（state は空）、back・forward は前の項目へ */
function fakeBrowser(height = 5000) {
  const entries: { state: unknown }[] = [{ state: null }];
  let at = 0;
  let y = 0;
  let n = 0;
  let max = height;
  const env: ScrollEnv = {
    readState: () => entries[at]?.state ?? null,
    writeState: s => {
      const e = entries[at];
      if (e) e.state = s;
    },
    scrollY: () => y,
    maxScroll: () => max,
    scrollTo: to => {
      y = Math.max(0, Math.min(to, max));
    },
    newKey: () => `k${++n}`
  };
  return {
    env,
    go: () => {
      entries.splice(at + 1);
      entries.push({ state: null });
      at = entries.length - 1;
    },
    back: () => {
      at -= 1;
    },
    forward: () => {
      at += 1;
    },
    scroll: (to: number) => {
      y = Math.max(0, Math.min(to, max));
    },
    setMax: (m: number) => {
      max = m;
    },
    y: () => y,
    state: () => entries[at]?.state
  };
}

describe('entryKeyOf・withEntryKey', () => {
  it('名前を書き足しても、一覧の位置（pjList）は消えない。逆も同じ', () => {
    const withMark = withListMark(null, { arg: 'q=a', y: 900, limit: 120 });
    const both = withEntryKey(withMark, 'k1');
    expect(entryKeyOf(both)).toBe('k1');
    expect(listMarkOf(both, 'q=a')).toEqual({ y: 900, limit: 120 });
    const again = withListMark(both, { arg: 'q=a', y: 1200, limit: 180 });
    expect(entryKeyOf(again)).toBe('k1');
  });

  it('形のちがう state は、名前なしとして扱う', () => {
    expect(entryKeyOf(null)).toBeNull();
    expect(entryKeyOf('k1')).toBeNull();
    expect(entryKeyOf([1])).toBeNull();
    expect(entryKeyOf({ [ENTRY_KEY]: 3 })).toBeNull();
    expect(entryKeyOf({ [ENTRY_KEY]: '' })).toBeNull();
    expect(withEntryKey([1], 'k')).toEqual({ [ENTRY_KEY]: 'k' });
  });
});

describe('ScrollMemory', () => {
  it('新しいアドレスは上から。「戻る」では離れたときの位置、「進む」でもその項目の位置', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true); // 一覧
    b.scroll(1800);
    m.record();
    b.go(); // 1件を開く
    m.arrive(true);
    expect(b.y()).toBe(0);
    expect(m.restored).toBe(false);
    b.scroll(600);
    m.record();
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(1800);
    expect(m.restored).toBe(true);
    b.forward();
    m.arrive(true);
    expect(b.y()).toBe(600);
  });

  it('同じページの中で条件だけが変わったときは動かさないが、覚える先は新しい項目にする', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(300);
    m.record();
    b.go(); // 条件を変えた（同じページ）
    m.arrive(false);
    expect(b.y()).toBe(300);
    b.scroll(700);
    m.record();
    b.go(); // 別のページへ
    m.arrive(true);
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(700);
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(300);
  });

  it('ページが短いうちは届くところまで動かし、伸びたら覚えた位置まで行く', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(2400);
    m.record();
    b.go();
    m.arrive(true);
    b.back();
    b.setMax(800); // まだ読み込み中
    m.arrive(true);
    expect(m.restoring).toBe(true);
    expect(b.y()).toBe(800);
    m.record(); // 戻している途中は覚えない
    b.setMax(5000);
    expect(m.step()).toBe(true);
    expect(b.y()).toBe(2400);
    expect(m.restoring).toBe(false);
  });

  it('やめたら、そのときの位置を覚える', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(2400);
    m.record();
    b.go();
    m.arrive(true);
    b.back();
    b.setMax(500);
    m.arrive(true);
    b.scroll(120); // 読む人が自分で動かした
    m.stop();
    expect(m.restoring).toBe(false);
    b.go();
    m.arrive(true);
    b.back();
    b.setMax(5000);
    m.arrive(true);
    expect(b.y()).toBe(120);
  });

  it('同じページの中の切り替えでは「戻した」の印を消す（画面の「見せたい所へ動かす」を止めない）', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(900);
    m.record();
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    expect(m.restored).toBe(true);
    b.go();
    m.arrive(false);
    expect(m.restored).toBe(false);
  });

  it('別のアドレスへ移るときにやめたら、位置は覚えない', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(2400);
    m.record();
    b.go();
    m.arrive(true);
    b.back();
    b.setMax(300);
    m.arrive(true);
    m.cancel();
    expect(m.restoring).toBe(false);
    b.go();
    m.arrive(true);
    b.back();
    b.setMax(5000);
    m.arrive(true);
    expect(b.y()).toBe(2400);
  });

  it('履歴に書けない環境では、いつも上から', () => {
    const b = fakeBrowser();
    const env: ScrollEnv = {
      ...b.env,
      writeState: () => {
        throw new Error('blocked');
      }
    };
    const m = new ScrollMemory(env);
    m.arrive(true);
    b.scroll(900);
    m.record();
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(0);
  });
});
