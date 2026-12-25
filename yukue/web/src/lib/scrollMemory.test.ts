import { describe, expect, it } from 'vitest';
import { ENTRY_KEY, PLACE_KEY, SAVED_MAX, ScrollMemory, entryKeyOf, placeOf, withEntryKey, withPlace, type Anchor, type ScrollEnv } from './scrollMemory.ts';
import { listMarkOf, withListMark } from './projects.ts';
import { moreMarkOf, withMoreMark } from './search/more.ts';

/**
 * 履歴とスクロールのまね。go は新しい項目（state は空）、back・forward は前の項目へ、replace は同じ項目の中（state はそのまま）。
 * 読み込み直しは、同じ項目の state を残したまま、新しい ScrollMemory を作る（メモリの中の位置は消える）
 */
function fakeBrowser(height = 5000) {
  const entries: { state: unknown }[] = [{ state: null }];
  let at = 0;
  let y = 0;
  let n = 0;
  let max = height;
  let writes = 0;
  const env: ScrollEnv = {
    readState: () => entries[at]?.state ?? null,
    writeState: s => {
      writes++;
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
    state: () => entries[at]?.state,
    stateAt: (i: number) => entries[i]?.state,
    setState: (st: unknown) => {
      const e = entries[at];
      if (e) e.state = st;
    },
    writes: () => writes
  };
}

describe('entryKeyOf・withEntryKey', () => {
  it('名前を書き足しても、一覧の位置（pjList）は消えない。逆も同じ', () => {
    const withMark = withListMark(null, { arg: 'q=a', limit: 120 });
    const both = withEntryKey(withMark, 'k1');
    expect(entryKeyOf(both)).toBe('k1');
    expect(listMarkOf(both, 'q=a')).toBe(120);
    const again = withListMark(both, { arg: 'q=a', limit: 180 });
    expect(entryKeyOf(again)).toBe('k1');
    expect(listMarkOf(again, 'q=a')).toBe(180);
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

  it('描いたあと、はじめのコマまでに位置がずれても（上で図が伸びて、ブラウザーがページを動かした）、はじめのコマで覚えた位置に決める。くり返しても、ずれが積もらない', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(838);
    m.record();
    for (let i = 0; i < 3; i++) {
      b.go();
      m.arrive(true);
      b.back();
      m.arrive(true);
      expect(b.y()).toBe(838);
      b.scroll(1238); // 図の高さ（400px）が、描いたあとで入った
      m.record(); // スクロールの知らせ：戻している途中なので、覚えない
      expect(m.step()).toBe(true);
      expect(b.y()).toBe(838);
      expect(m.restoring).toBe(false);
    }
  });

  it('はじめのコマまでに読む人が動かしたら（stop）、その位置のまま', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(838);
    m.record();
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    b.scroll(300);
    m.stop();
    expect(m.step()).toBe(true);
    expect(b.y()).toBe(300);
  });

  it('前に離れたときの位置（leftAt）は、項目の state に書いたあとで動かしてすぐ離れても、離れたときのもの。新しく来た画面では null', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    expect(m.leftAt).toBeNull();
    b.scroll(980);
    m.record();
    m.pin(); // 止まったので、state に書いた
    b.scroll(0); // いちばん上まで読み返して、止まったことにする前に離れた
    m.record();
    b.go();
    m.pin();
    m.arrive(true);
    expect(m.leftAt).toBeNull();
    b.back();
    m.arrive(true);
    expect(placeOf(b.state())?.y).toBe(980);
    expect(m.leftAt).toBe(0);
    expect(b.y()).toBe(0);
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

describe('ScrollMemory：同じページの中の「戻る」「進む」', () => {
  it('一覧で条件を選んで（新しい項目）結果を読み、「戻る」：選ぶ前の項目の位置へ。「進む」でも、その項目の位置', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true); // 一覧（全体の姿）
    b.scroll(1500); // 府省の横棒まで読み進めた
    m.record();
    b.go(); // 府省の横棒を押した（同じページの、新しい項目）
    m.arrive(false);
    expect(b.y()).toBe(1500); // 新しい項目では動かさない（画面が自分で結果へ動かす）
    expect(m.traversed).toBe(false);
    b.scroll(2600); // 結果へ動き、読み進めた
    m.record();
    b.scroll(4100);
    m.record();
    b.back();
    m.arrive(false);
    expect(m.traversed).toBe(true);
    expect(b.y()).toBe(1500);
    expect(m.restored).toBe(true);
    b.forward();
    m.arrive(false);
    expect(b.y()).toBe(4100);
  });

  it('打っている間（同じ項目の中で条件が変わる）は、動かさない', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(800);
    m.record();
    // 同じ項目のまま（replaceState）条件だけが変わる
    m.arrive(false);
    expect(b.y()).toBe(800);
    expect(m.traversed).toBe(false);
    b.scroll(300); // 打ったあと、画面が短くなった
    m.arrive(false);
    expect(b.y()).toBe(300);
    expect(m.restored).toBe(false);
  });

  it('来ただけでスクロールしなかった項目にも、戻る位置がある（そのときの位置）', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true); // 一覧のいちばん上。スクロールしない
    b.go(); // 並べ方を変えた（新しい項目）
    m.arrive(false);
    b.scroll(2000);
    m.record();
    b.back();
    m.arrive(false);
    expect(m.traversed).toBe(true);
    expect(b.y()).toBe(0);
  });

  it('読む人のいた所へ戻ったか（returned）：いちばん上で離れた項目へ「戻る」ときも。新しく来た画面・同じ項目の中の変化では、ちがう', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true); // お金の流れの項目へ、リンクで来た（画面が、図へ動かす）
    expect(m.returned).toBe(false);
    b.scroll(340);
    m.record();
    b.scroll(0); // いちばん上まで読み返した
    m.record();
    b.go(); // ほかの画面へ
    m.arrive(true);
    expect(m.returned).toBe(false);
    b.scroll(700);
    m.record();
    b.back();
    m.arrive(true);
    expect([b.y(), m.restored, m.returned]).toEqual([0, false, true]);
    m.arrive(false); // 来てから、同じ項目の中で条件だけが変わった
    expect(m.returned).toBe(false);
    b.forward();
    m.arrive(true);
    expect([b.y(), m.restored, m.returned]).toEqual([700, true, true]);
  });

  it('読み込み直しで来た項目は、いちばん上なら「戻った」とは数えない（まだ何も見せていないうちに、読み込み直したのかもしれない）', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    m.pin(); // いちばん上のまま、読み込み直す
    const again = new ScrollMemory(b.env);
    again.arrive(true);
    expect([again.traversed, again.restored, again.returned]).toEqual([true, false, false]);
    b.scroll(900);
    again.record();
    again.pin();
    const third = new ScrollMemory(b.env);
    third.arrive(true);
    expect([b.y(), third.restored, third.returned]).toEqual([900, true, true]);
  });

  it('はじめての名前を付けた項目（state が空）は、「戻る」で来たものとは扱わない', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(900);
    m.record();
    b.go();
    m.arrive(false);
    expect(m.traversed).toBe(false);
    expect(b.y()).toBe(900);
  });
});

describe('ScrollMemory：読み込み直し・前に開いていた項目（項目の state に書いた位置）', () => {
  it('離れるとき（pin）に項目の state に書いた位置を、読み込み直したあとの同じ項目で使う', () => {
    const b = fakeBrowser(30000);
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(15365);
    m.record();
    m.pin(); // ページを離れる（読み込み直す）とき
    expect(placeOf(b.state())).toEqual({ y: 15365 });
    // 読み込み直し：履歴の項目（state）は残り、メモリの中の位置は消える
    b.scroll(0);
    const again = new ScrollMemory(b.env);
    again.arrive(true);
    expect(b.y()).toBe(15365);
    expect(again.restored).toBe(true);
    expect(again.traversed).toBe(true);
  });

  it('スクロールが止まったときに書いた位置は、読み込み直したあと「戻る」で来た項目でも使う', () => {
    const b = fakeBrowser(30000);
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(1800);
    m.record();
    m.pin(); // スクロールが止まった
    b.go(); // ナビで別の画面へ
    m.arrive(true);
    b.scroll(300);
    m.record();
    m.pin();
    b.scroll(0);
    const again = new ScrollMemory(b.env); // 読み込み直す
    again.arrive(true);
    expect(b.y()).toBe(300);
    b.back();
    again.arrive(true);
    expect(b.y()).toBe(1800);
    expect(again.traversed).toBe(true);
  });

  it('「戻る」「進む」のあと（もう別の項目）には書かない。書くときも、ほかの値（一覧の範囲など）は消さない', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.setState(withListMark(b.state(), { arg: 'sort=rate', limit: 420 }));
    b.setState(withMoreMark(b.state(), { key: '年金||0', rows: { projects: 33 } }));
    b.scroll(900);
    m.pin();
    expect(listMarkOf(b.state(), 'sort=rate')).toBe(420);
    expect(moreMarkOf(b.state(), '年金||0')).toEqual({ projects: 33 });
    expect(placeOf(b.state())).toEqual({ y: 900 });
    const first = b.state();
    b.go();
    m.arrive(true);
    b.scroll(700);
    m.record();
    b.back(); // 「戻る」：ブラウザーはもう前の項目にいる。離れる前の位置（700）は、前の項目には書かない
    m.pin();
    expect(b.state()).toBe(first);
    expect(placeOf(b.stateAt(1))).toBeNull();
  });

  it('同じ位置と目印なら、書き直さない（書きかえの回数を増やさない）', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory({ ...b.env, anchor: () => ({ mark: 'a[href="#project/000001"]', off: -4 }) });
    m.arrive(true);
    b.scroll(500);
    m.pin();
    const n = b.writes();
    m.pin();
    m.pin();
    expect(b.writes()).toBe(n);
    expect(placeOf(b.state())).toEqual({ y: 500, anchor: { mark: 'a[href="#project/000001"]', off: -4 } });
    b.scroll(800);
    m.pin();
    expect(b.writes()).toBe(n + 1);
  });

  it('前の版が書いた項目（名前だけで位置が無い）・形のちがう位置は、位置なしとして扱う（いちばん上から）', () => {
    for (const bad of [undefined, null, 3, 'x', [1, 2], { y: -5 }, { y: 'x' }, { y: Number.NaN }, { mark: 'a', off: 2 }]) {
      const b = fakeBrowser();
      b.setState({ [ENTRY_KEY]: 'old', ...(bad === undefined ? {} : { [PLACE_KEY]: bad }), pjList: { arg: '', limit: 420 } });
      b.scroll(0);
      const m = new ScrollMemory(b.env);
      m.arrive(true);
      expect(b.y()).toBe(0);
      expect(m.restored).toBe(false);
      expect(m.traversed).toBe(false);
    }
  });

  it('位置の値：書いて読める。目印の形がちがえば、位置だけ。ほかの値は残す', () => {
    const st = withPlace({ [ENTRY_KEY]: 'k1', pjList: { arg: 'q=a', limit: 120 } }, { y: 10, anchor: { mark: 'a[href="#project/000001"]', off: -12 } });
    expect(placeOf(st)).toEqual({ y: 10, anchor: { mark: 'a[href="#project/000001"]', off: -12 } });
    expect(entryKeyOf(st)).toBe('k1');
    expect(listMarkOf(st, 'q=a')).toBe(120);
    expect(placeOf(withPlace(null, { y: 20 }))).toEqual({ y: 20 });
    expect(placeOf({ [PLACE_KEY]: { y: 30, mark: '', off: 4 } })).toEqual({ y: 30 });
    expect(placeOf({ [PLACE_KEY]: { y: 40, mark: 'm', off: 'x' } })).toEqual({ y: 40 });
    expect(placeOf({ [PLACE_KEY]: { y: 0 } })).toEqual({ y: 0 });
  });

  it('履歴に書けない環境でも止まらず、いまのページの中では覚える', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    const blocked = new ScrollMemory({
      ...b.env,
      writeState: () => {
        throw new Error('blocked');
      }
    });
    b.setState({ [ENTRY_KEY]: 'k9' });
    blocked.arrive(true);
    b.scroll(1200);
    blocked.record();
    expect(() => blocked.pin()).not.toThrow();
    expect(placeOf(b.state())).toBeNull();
    b.go();
    b.setState({ [ENTRY_KEY]: 'k10' });
    blocked.arrive(true);
    b.back();
    blocked.arrive(true);
    expect(b.y()).toBe(1200);
  });

  it('メモリの中で覚える項目は決まった数まで（古いものから捨てる）。項目の state に書いたものは残る', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    b.scroll(50);
    m.pin(); // 最初の項目だけ、state にも書く
    for (let i = 0; i < SAVED_MAX + 5; i++) {
      b.go();
      m.arrive(true);
      b.scroll(100 + i);
      m.record(); // メモリの中だけ
    }
    // 2つ目の項目（メモリから捨てた・state には書いていない）：上から
    for (let i = 0; i < SAVED_MAX + 4; i++) b.back();
    m.arrive(true);
    expect(b.y()).toBe(0);
    // 最初の項目（メモリから捨てたが、state に書いた）：書いた位置
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(50);
    // いちばん新しい項目は、メモリに残っている
    for (let i = 0; i < SAVED_MAX + 5; i++) b.forward();
    m.arrive(true);
    expect(b.y()).toBe(100 + SAVED_MAX + 4);
  });
});

describe('ScrollMemory：項目ごとのフォーカスの目印', () => {
  it('項目ごとに覚え、「戻る」で来た項目の目印を返す', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    m.noteFocus('a[href="#project/000025"]');
    b.go();
    m.arrive(true);
    expect(m.focusOf()).toBeNull();
    m.noteFocus('#x');
    m.noteFocus(null); // 目印にできない要素にフォーカスした：前の目印は使わない
    expect(m.focusOf()).toBeNull();
    b.back();
    m.arrive(true);
    expect(m.focusOf()).toBe('a[href="#project/000025"]');
  });

  it('来た画面が、描いたとたんに自分の欄へフォーカスを置いても（さがすの箱。arrive より先）、前の項目の目印は消えない', () => {
    const b = fakeBrowser();
    const m = new ScrollMemory(b.env);
    m.arrive(true);
    m.noteFocus('#about-rules'); // 「このサイトについて」の節
    b.go(); // さがすへ：履歴はもう新しい項目
    m.noteFocus('#sxQ');
    m.arrive(true);
    m.noteFocus('#sxQ');
    expect(m.focusOf()).toBe('#sxQ');
    b.back();
    m.noteFocus(null); // 「戻る」でも、描いたとたんのフォーカスは、まだ別の項目（さがす）のものにしない
    m.arrive(true);
    expect(m.focusOf()).toBe('#about-rules');
    b.forward();
    m.arrive(true);
    expect(m.focusOf()).toBe('#sxQ');
  });
});

describe('ScrollMemory：離れたときに上に見えていた要素（目印）', () => {
  /** 目印のまね：mark の要素は、ページの中の top の高さにある（帯の下からのずれ off は、y + off = top のとき 0） */
  function withAnchors(b: ReturnType<typeof fakeBrowser>, tops: Map<string, number>) {
    const env: ScrollEnv = {
      ...b.env,
      anchor: () => {
        let best: Anchor | null = null;
        for (const [mark, top] of tops) if (top <= b.y() + 40 && (!best || top > b.y() + best.off)) best = { mark, off: top - b.y() };
        return best;
      },
      toAnchor: (a, near) => {
        const top = tops.get(a.mark);
        return top == null ? null : top - a.off || near;
      }
    };
    return env;
  }

  it('戻すとき、位置に着いたら、目印の要素を離れたときと同じずれに合わせる（ページの中の高さが変わっていても、同じ行を上に）', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([
      ['r150', 15350],
      ['r151', 15440]
    ]);
    const m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(15365);
    m.record();
    m.pin(); // 離れる
    b.go();
    m.arrive(true);
    // 戻るまでに、上の行の高さが変わった（書体が届く前のページなど）：同じ行は 374px 下にある
    tops.set('r150', 15724);
    tops.set('r151', 15814);
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(15724 + 15);
    // 動かしたが、はじめのコマで合わせ直すまでは、まだ戻している途中
    expect(m.restoring).toBe(true);
    expect(m.step()).toBe(true);
    expect(b.y()).toBe(15724 + 15);
    expect(m.restoring).toBe(false);
  });

  it('描いた直後とはじめのコマで、目印の要素の高さが変わっても（図の幅を測ってから描き直した、など）、はじめのコマで合わせ直す', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 990]]);
    const m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    b.go();
    m.arrive(true);
    tops.set('r1', 590); // 描いた直後：上の図がまだ描かれていない
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(600);
    tops.set('r1', 990); // 図が入って、離れたときと同じ高さになった
    expect(m.step()).toBe(true);
    expect(b.y()).toBe(1000);
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    expect(m.step()).toBe(true);
    expect(b.y()).toBe(1000); // もう一度行き来しても、同じ位置
  });

  it('読み込み直すたびに、書体が届いてブラウザーが位置を 1px ずらしても、ずれは積もらない（1px のちがいでは、目印を覚え直さない）', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 990]]);
    let m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    for (let i = 0; i < 4; i++) {
      tops.set('r1', 926.6); // 書体が届く前：63.4px 低い
      m = new ScrollMemory(withAnchors(b, tops));
      m.arrive(true);
      expect(m.step()).toBe(true);
      tops.set('r1', 990); // 書体が届いて伸びた。ブラウザーは、見えている行を保つように動かす（64px。1px 多い）
      b.scroll(Math.round(b.y()) + 64);
      m.record();
      m.pin();
      expect(Math.abs(b.y() - 1000)).toBeLessThanOrEqual(1);
    }
    // 読む人が動かしたときは、覚え直す
    b.scroll(b.y() + 3);
    const y = b.y();
    m.record();
    m.pin();
    m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    m.step();
    expect(b.y()).toBe(y);
  });

  it('読み込み直すたびに 1px ずれて、上の帯のすぐ下の要素が別のものに替わっても、前に合わせた目印のまま（ずれは積もらない）', () => {
    const b = fakeBrowser(30000);
    // r2 は、1000 では目印にならず、1px 下へずれると、いちばん近い目印になる
    const tops = new Map([
      ['r1', 990],
      ['r2', 1040.5]
    ]);
    let m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    for (let i = 0; i < 4; i++) {
      tops.set('r1', 926.6).set('r2', 977.1);
      m = new ScrollMemory(withAnchors(b, tops));
      m.arrive(true);
      expect(m.step()).toBe(true);
      m.record();
      tops.set('r1', 990).set('r2', 1040.5);
      b.scroll(Math.round(b.y()) + 64);
      m.record();
      m.pin();
      expect(Math.abs(b.y() - 1000)).toBeLessThanOrEqual(1);
    }
  });

  it('戻し終えたあと（hold）：中身や書体が何回かに分けて届き、上の高さが変わっても、目印を同じ高さに保つ。覚えた目印は変わらない（読み込み直しても、ずれは積もらない）', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 990]]);
    let m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    const left = placeOf(b.state());
    for (let i = 0; i < 4; i++) {
      tops.set('r1', 926.6); // 書体が届く前
      m = new ScrollMemory(withAnchors(b, tops));
      m.arrive(true);
      expect(m.step()).toBe(true);
      expect(m.hold()).toBe(true);
      tops.set('r1', 960.3); // 1回目が届いた。ブラウザーは、1px 多く動かした
      b.scroll(b.y() + 35);
      m.record();
      m.pin(); // 途中で位置を書いても、目印は前のまま
      expect(m.hold()).toBe(true);
      expect(b.y()).toBeCloseTo(970.3, 5);
      tops.set('r1', 990); // 2回目が届いた。このブラウザーは、自分では直さない
      expect(m.hold()).toBe(true);
      expect(b.y()).toBe(1000);
      m.pin();
      m.letGo();
      expect(placeOf(b.state())).toEqual(left);
    }
  });

  it('戻し終えたあと（hold）：目印の場所は変わらないのに位置が動いたら、読む人が動かしたので、やめる（引きもどさない）', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([
      ['r1', 990],
      ['r2', 1500]
    ]);
    const m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    m.step();
    expect(m.hold()).toBe(true);
    b.scroll(1480); // スクロールバーで動かした
    m.record();
    expect(m.hold()).toBe(false);
    expect(b.y()).toBe(1480);
    m.pin();
    expect(placeOf(b.state())).toEqual({ y: 1480, anchor: { mark: 'r2', off: 20 } });
  });

  it('戻し終えたあと（hold）：目印が無いときは、保たない。目印の要素が、いまは無いとき（入れかわっている途中）は、待つ', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 990]]);
    const m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    expect(m.hold()).toBe(false); // いちばん上から始まった画面：目印は無い
    b.scroll(1000);
    m.pin();
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    m.step();
    tops.delete('r1');
    expect(m.hold()).toBe(true);
    expect(b.y()).toBe(1000);
    tops.set('r1', 1190);
    expect(m.hold()).toBe(true);
    expect(b.y()).toBe(1200);
  });

  it('覚えた位置とのちがいが 1px に足りなくても、目印に合わせる（合わせずにおくと、読み込み直すたびのずれに足されて、積もっていく）', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 990]]);
    const m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    b.go();
    m.arrive(true);
    tops.set('r1', 990.6);
    b.back();
    m.arrive(true);
    expect(m.step()).toBe(true);
    expect(b.y()).toBeCloseTo(1000.6, 5);
  });

  it('目印の要素が無いとき・合わせる必要がないときは、覚えた位置のまま', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 990]]);
    const m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(1000);
    b.go();
    m.arrive(true);
    tops.delete('r1');
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(1000);
  });

  it('目印を覚えたあとにスクロールしたら、その目印は使わない（ずれは覚えたときの位置でのもの）', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 990]]);
    const env = withAnchors(b, tops);
    const m = new ScrollMemory(env);
    m.arrive(true);
    b.scroll(1000);
    m.pin();
    b.scroll(4000);
    m.record();
    b.go();
    m.arrive(true);
    tops.set('r1', 1500); // 目印の要素が動いていても、位置で戻す
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(4000);
  });

  it('ページが短いうちは届くところまで動かし、伸びて位置に着いてから目印に合わせる。戻している途中は目印を覚えない', () => {
    const b = fakeBrowser(30000);
    const tops = new Map([['r1', 9990]]);
    const m = new ScrollMemory(withAnchors(b, tops));
    m.arrive(true);
    b.scroll(10000);
    m.pin();
    b.go();
    m.arrive(true);
    b.setMax(3000);
    tops.set('r1', 10190);
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(3000);
    m.pin(); // 戻している途中（ページを離れるなど）：覚えない
    expect(m.step()).toBe(false);
    b.setMax(30000);
    expect(m.step()).toBe(true);
    expect(b.y()).toBe(10200);
  });

  it('目印を読めない・合わせられない環境（例外）でも、位置で戻す', () => {
    const b = fakeBrowser(30000);
    const env: ScrollEnv = {
      ...b.env,
      anchor: () => ({ mark: 'x', off: 0 }),
      toAnchor: () => {
        throw new Error('no');
      }
    };
    const m = new ScrollMemory(env);
    m.arrive(true);
    b.scroll(2000);
    m.pin();
    b.go();
    m.arrive(true);
    b.back();
    m.arrive(true);
    expect(b.y()).toBe(2000);
    const broken = new ScrollMemory({
      ...b.env,
      anchor: () => {
        throw new Error('no');
      }
    });
    broken.arrive(true);
    expect(() => broken.pin()).not.toThrow();
  });
});
