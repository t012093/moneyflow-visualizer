import { describe, expect, it } from 'vitest';
import { followStart, followStep, REVEAL_GAP, REVEAL_REST_FRAMES, revealTop, type Follow } from './reveal.ts';

/** スマホ（320×640）：上のメニューの下が 57px、下のメニューの上が 581px */
const PHONE = { top: 57, bottom: 581 };

describe('1件を見せる位置（revealTop）', () => {
  it('見えている高さより低い要素は、見えている高さ（上のメニューと下のメニューのあいだ）の真ん中に', () => {
    const y = revealTop({ top: 5000, height: 300, scrollY: 1000, band: PHONE, maxScroll: 100000 });
    // 動かしたあとの上の端：5000 - (y - 1000)。真ん中が (57 + 581) / 2 = 319 に来る
    expect(5000 - (y - 1000) + 150).toBe(319);
  });

  it('高い要素は、上の端を上のメニューの 16px 下に（スマホで、上が画面の外に切れないように）', () => {
    const y = revealTop({ top: 5000, height: 900, scrollY: 1000, band: PHONE, maxScroll: 100000 });
    expect(5000 - (y - 1000)).toBe(PHONE.top + REVEAL_GAP);
  });

  it('高いかどうかは、見えている高さから 24px 引いた高さでくらべる', () => {
    const room = PHONE.bottom - PHONE.top - 24;
    const low = revealTop({ top: 5000, height: room, scrollY: 0, band: PHONE, maxScroll: 100000 });
    const high = revealTop({ top: 5000, height: room + 1, scrollY: 0, band: PHONE, maxScroll: 100000 });
    expect(5000 - low).toBe((PHONE.top + PHONE.bottom) / 2 - room / 2);
    expect(5000 - high).toBe(PHONE.top + REVEAL_GAP);
  });

  it('下のメニューの無い広い画面では、上のメニューの下から画面の下までの真ん中に', () => {
    const band = { top: 57, bottom: 900 };
    const y = revealTop({ top: 3000, height: 300, scrollY: 0, band, maxScroll: 50000 });
    expect(3000 - y + 150).toBe(478.5);
  });

  it('ページの端では、端で止まる（上は 0、下はいちばん下まで）', () => {
    expect(revealTop({ top: 100, height: 200, scrollY: 0, band: PHONE, maxScroll: 5000 })).toBe(0);
    expect(revealTop({ top: 9000, height: 200, scrollY: 4000, band: PHONE, maxScroll: 5000 })).toBe(5000);
    // ページが見えている高さより短い（いちばん下までの位置が 0 より小さい）
    expect(revealTop({ top: 300, height: 100, scrollY: 0, band: PHONE, maxScroll: -40 })).toBe(0);
  });

  it('いまの位置によらず、同じ要素なら同じ行き先（なめらかに動かしている途中で測り直しても、行き先は変わらない）', () => {
    const at = (scrollY: number): number => revealTop({ top: 80000 - scrollY, height: 499, scrollY, band: PHONE, maxScroll: 100000 });
    expect(at(0)).toBe(at(12345.5));
    expect(at(79000)).toBe(at(0));
  });
});

/** 行き先 to へ、なめらかに動かしはじめた直後（まだ動いていない）。書体の決まりは 366 */
const FACES = 366;
const started = (to: number, y = 0): Follow => followStart(to, y, FACES);

/** 1コマの測った値（書体は、言わなければ落ち着いていて、決まりの数は変わらない） */
type Frame = { want: number; y: number; fontsIdle?: boolean; faces?: number };
const at = (fr: Frame): { want: number; y: number; fontsIdle: boolean; faces: number } => ({ fontsIdle: true, faces: FACES, ...fr });

/** 同じ測り方をくり返す：それぞれのコマの行き先と位置を渡し、最後の結果とそれまでの動作を返す */
function run(f: Follow, frames: readonly Frame[]): { f: Follow; acts: string[] } {
  const acts: string[] = [];
  for (const fr of frames) {
    const s = followStep(f, at(fr));
    f = s.f;
    acts.push(s.act);
    if (s.act === 'done') break;
  }
  return { f, acts };
}

const resting = (n: number, fr: Frame): Frame[] => Array.from({ length: n }, () => fr);

describe('落ち着くまで行き先を追う（followStep）', () => {
  it('すぐに着く動かし方（動きを減らす設定）では、動かしはじめたときに着いている', () => {
    expect(followStart(500, 500).arrived).toBe(true);
    expect(followStart(500, 0).arrived).toBe(false);
  });

  it('なめらかに動かしている途中は待つ。着いて決まったコマ数動かなければ、落ち着いた', () => {
    const frames = [{ want: 1000, y: 0 }, { want: 1000, y: 300 }, { want: 1000, y: 800 }, { want: 1000, y: 1000 }, ...resting(REVEAL_REST_FRAMES, { want: 1000, y: 1000 })];
    const { acts } = run(started(1000), frames);
    expect(acts.slice(0, -1).every(a => a === 'wait')).toBe(true);
    expect(acts.at(-1)).toBe('done');
    // 着いてから REVEAL_REST_FRAMES コマ動かなかったところで
    expect(acts.length).toBe(4 + REVEAL_REST_FRAMES);
  });

  it('動いている途中で上の中身が縮んで、行き先が変わった：その行き先へ動かし直す（はじめの行き先で止まらない）', () => {
    // 一覧のうしろのほうへ動かしている途中で書体が届き、上の行が合わせて 908px 縮んだ
    const s1 = followStep(started(87050, 78), at({ want: 87050, y: 30000, fontsIdle: false }));
    expect(s1.act).toBe('wait');
    const s2 = followStep(s1.f, at({ want: 86142, y: 65000, fontsIdle: false }));
    expect(s2.act).toBe('move');
    expect(s2.f.to).toBe(86142);
    expect(s2.f.arrived).toBe(false);
    // 動かし直した先に着いて、落ち着いたら終わり
    const { acts } = run(s2.f, [{ want: 86142, y: 86000 }, ...resting(REVEAL_REST_FRAMES + 1, { want: 86142, y: 86142 })]);
    expect(acts.at(-1)).toBe('done');
  });

  it('行き先の小数のちがい（1px 未満）では、動かし直さない', () => {
    const s = followStep(started(1000.2), at({ want: 1000.7, y: 500 }));
    expect(s.act).toBe('wait');
    expect(s.f.to).toBe(1000.2);
  });

  it('着いても、書体を取りに行っているあいだは待つ（届いて上の行の高さが変わったら、動かし直す）', () => {
    const { f, acts } = run(started(1000, 1000), resting(REVEAL_REST_FRAMES * 3, { want: 1000, y: 1000, fontsIdle: false }));
    expect(acts.every(a => a === 'wait')).toBe(true);
    // 届いた：上の行が縮んで、行き先が上へ 40px
    const s = followStep(f, at({ want: 960, y: 1000 }));
    expect(s.act).toBe('move');
    expect(s.f.to).toBe(960);
  });

  it('書体の決まりがあとから入った（数が変わった）：そのコマから数えなおす（取りに行きはじめる前に、落ち着いたとしない）', () => {
    // 着いて落ち着く1コマ前に、書体の決まりが入った。そのコマでは、まだ取りに行っていない（status は 'loaded'）
    const before = run(started(1000, 1000), resting(REVEAL_REST_FRAMES - 1, { want: 1000, y: 1000, faces: 0 }));
    expect(before.acts.every(a => a === 'wait')).toBe(true);
    const s = followStep(before.f, at({ want: 1000, y: 1000, faces: FACES }));
    expect(s.act).toBe('wait');
    expect(s.f.still).toBe(0);
  });

  it('着いたあとで、行き先は同じなのに位置が動いた：読む人が動かしたので、取り合わずにやめる', () => {
    const f = run(started(1000), resting(2, { want: 1000, y: 1000 })).f;
    expect(f.arrived).toBe(true);
    expect(followStep(f, at({ want: 1000, y: 700 })).act).toBe('done');
  });

  it('なめらかな動きの最後の 1px（小数の行き先の手前を通って、丸めた所まで動く）は、自分の動き：書体が届く前にやめない', () => {
    // #watch/<案件> を開いたときに測ったコマ（390×844。行き先 112.90625。112 で着いたとみなし、次のコマで 113 へ。書体の決まりはまだ無い）
    const want = 112.90625;
    const measured = [0, 3, 19, 59, 82, 95, 102, 107, 110, 112, 113].map(y => ({ want, y, fontsIdle: false, faces: 0 }));
    const { f, acts } = run(followStart(want, 0, 0), [...measured, ...resting(REVEAL_REST_FRAMES * 3, { want, y: 113, fontsIdle: false, faces: 0 })]);
    expect(acts.includes('done')).toBe(false);
    expect(acts.includes('move')).toBe(false);
    expect(f.arrived).toBe(true);
    expect(f.to).toBe(want);
    // 書体の決まりが入って取りに行き、届いた（固定を止めているので、位置も行き先も変わらない）。決まりが入ったコマから数えなおし、
    // 落ち着いてからやめる
    const fonts = run(f, [...resting(3, { want, y: 113, fontsIdle: false }), ...resting(REVEAL_REST_FRAMES, { want, y: 113 })]);
    expect(fonts.acts.at(-1)).toBe('done');
    expect(fonts.acts.length).toBe(REVEAL_REST_FRAMES + 1);
  });

  it('着いたあとで、行き先から 1px 以上離れたら、小さな動きでも読む人の動き（やめる）', () => {
    const f = run(followStart(112.90625, 113, 0), resting(2, { want: 112.90625, y: 113, faces: 0 })).f;
    expect(followStep(f, at({ want: 112.90625, y: 113.5, faces: 0 })).act).toBe('wait');
    expect(followStep(f, at({ want: 112.90625, y: 111.8, faces: 0 })).act).toBe('done');
  });

  it('画面が自分で位置を合わせた（上の中身が伸びた分だけ、位置と行き先がいっしょに動いた）：止めずに、行き先を合わせる（同じ所なので、動かない）', () => {
    const f = run(started(1000, 1000), [{ want: 1000, y: 1000 }]).f;
    const s = followStep(f, at({ want: 1040, y: 1040 }));
    expect(s.act).toBe('move');
    expect(s.f.to).toBe(1040);
    // 次のコマ：もう着いている
    expect(followStep(s.f, at({ want: 1040, y: 1040 })).f.arrived).toBe(true);
  });

  it('着く前に動きが止まった（ブラウザーが、なめらかな動きを途中でやめた）：決まったコマ数待って、同じ行き先へもう一度動かす。落ち着いたとはしない', () => {
    // 行き先 143 へ動かしている途中、122 で止まった（スマホの幅で、動かしている途中に書体の決まりが入ったとき）
    const { f, acts } = run(started(143), [{ want: 143, y: 122 }, ...resting(REVEAL_REST_FRAMES * 3, { want: 143, y: 122 })]);
    expect(acts.includes('done')).toBe(false);
    expect(acts.filter(a => a === 'move').length).toBe(3);
    expect(acts.indexOf('move')).toBe(REVEAL_REST_FRAMES);
    expect(f.to).toBe(143);
    // もう一度動かした先に着いて、落ち着いたら終わり
    const last = run(f, [{ want: 143, y: 143 }, ...resting(REVEAL_REST_FRAMES, { want: 143, y: 143 })]);
    expect(last.acts.at(-1)).toBe('done');
  });
});
