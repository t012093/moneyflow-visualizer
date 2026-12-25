import { describe, expect, it } from 'vitest';
import { ASK_PEEK, askPeek, backAtRule, BUTTON_ROOM, endOf, leaveStep, movedByReader, moreBelow, panePlace, type Pane } from './dockScroll.ts';

/**
 * スマホ（320×568）の会話の欄：高さ 354px、上下の余白 14px、メッセージの間 16px。
 * あいさつ（14〜300）のあとに、1行の質問（316〜352）、答え（368〜）
 */
const VIEW = 354;
const GAP = 14;
const ASK = 316;
const ANSWER = 368;
const pane = (answerHeight: number, over: Partial<Pane> = {}): Pane => ({
  view: VIEW,
  total: ANSWER + answerHeight + GAP,
  gap: GAP,
  hidden: 0,
  exchange: { ask: ASK, answer: ANSWER, peek: null },
  held: null,
  result: null,
  ...over
});
/** 質問の吹き出しの上の端が、欄の上の端から GAP の所に来る位置 */
const START = ASK - GAP;

describe('会話の欄を止める位置（panePlace）', () => {
  it('やりとりが全部入るあいだは、終わりを見せる', () => {
    const p = pane(100);
    expect(panePlace(p)).toBe(p.total - VIEW);
    // 終わりを見せても、質問の吹き出しは見えている
    expect(panePlace(p)).toBeLessThan(ASK);
  });

  it('入りきらなければ、質問の吹き出しを上の端に置く', () => {
    expect(panePlace(pane(400))).toBe(START);
    expect(panePlace(pane(4000))).toBe(START);
  });

  it('ちょうど入る高さでは、終わりと始まりが同じ位置（境目で飛ばない）', () => {
    // 余白・質問・間・答え・余白で、ちょうど欄の高さ
    const fit = VIEW - GAP - (ANSWER - ASK) - GAP;
    expect(panePlace(pane(fit))).toBe(START);
    expect(panePlace(pane(fit - 1))).toBe(START - 1);
    expect(panePlace(pane(fit + 1))).toBe(START);
  });

  it('答えが伸びるあいだ：下がるのは入りきらなくなるまで。そこから先は1px も動かない（ボタンや出典があとから届いても）', () => {
    let last = 0;
    for (let h = 20; h <= 1200; h += 7) {
      const at = panePlace(pane(h));
      expect(at).toBeGreaterThanOrEqual(last);
      expect(at).toBeLessThanOrEqual(START);
      last = at;
    }
    expect(last).toBe(START);
  });

  it('欄の高さが変わっても（入力欄が伸びる・質問の例が消えて、また出る・キーボード）、長い答えの位置は変わらない', () => {
    for (const view of [354, 300, 180, 410, 354]) expect(panePlace(pane(900, { view }))).toBe(START);
  });

  it('短い答えは、欄が低くなっても終わりが見えたまま。質問が上へ出てしまうほど低くなったら、質問を上の端に', () => {
    const p = pane(100, { view: 250 });
    expect(panePlace(p)).toBe(p.total - 250);
    expect(panePlace(pane(100, { view: 150 }))).toBe(START);
  });

  it('長い質問（peek がある）では、答えの最初の行を上に。その上に、質問の終わりを peek だけ残す', () => {
    const x = { ask: 316, answer: 1000, peek: ASK_PEEK };
    expect(panePlace(pane(0, { total: 1900, exchange: x }))).toBe(1000 - ASK_PEEK);
    // 答えがまだ短いうちは、終わり（答えの下の端が、欄の下の端に来る）
    expect(panePlace(pane(0, { total: 1050, exchange: x }))).toBe(1050 - VIEW);
  });

  it('画面が上へずれて、欄の上のほうが見えていないとき（スマホのキーボード）は、見えている所の上の端にそろえる', () => {
    expect(panePlace(pane(900, { hidden: 150 }))).toBe(START - 150);
    // 短い答えの終わりは、欄の下の端のまま
    const p = pane(60, { hidden: 100 });
    expect(panePlace(p)).toBe(p.total - VIEW);
    // 上には、動ける所までしか動かない
    expect(panePlace(pane(900, { hidden: 5000 }))).toBe(0);
  });

  it('読む人が動かした位置は、上でも下でも、答えが伸びても、そのまま', () => {
    for (const held of [0, 120, START + 200]) for (const h of [600, 900, 2000]) expect(panePlace(pane(h, { held }))).toBe(held);
  });

  it('読む人の位置まで動けなくなったら、端まで。また動けるようになれば、もとの位置', () => {
    const p = pane(400);
    const held = endOf(p);
    expect(panePlace({ ...p, held, view: VIEW + 60 })).toBe(held - 60);
    expect(panePlace({ ...p, held })).toBe(held);
  });

  it('質問がまだ無い（はじめのあいさつだけ）なら、終わり。中身が欄より低ければ 0', () => {
    expect(panePlace(pane(0, { total: 200, exchange: null }))).toBe(0);
    expect(panePlace(pane(0, { total: 500, exchange: null }))).toBe(500 - VIEW);
    expect(panePlace(pane(0, { view: 900 }))).toBe(0);
  });
});

/**
 * 答えの下に「…をもう一度読み込む」（高さ 44px）があって、押すと、答えのいちばん下に結果の1行（32px。上のあき 8px）が増える。
 * answerHeight は、押す前の答えの高さ
 */
describe('押したボタンの結果の1行（panePlace の result）', () => {
  const LINE = 32;
  const pressed = (answerHeight: number, over: Partial<Pane> = {}): { before: Pane; after: Pane; line: { top: number; bottom: number; button: number } } => {
    const bottom = ANSWER + answerHeight;
    const line = { top: bottom + 8, bottom: bottom + 8 + LINE, button: bottom - 44 };
    return { before: pane(answerHeight, over), after: pane(answerHeight + 8 + LINE, { ...over, result: line }), line };
  };
  const seen = (p: Pane, at: number, line: { top: number; bottom: number }): boolean => line.top >= at + p.hidden && line.bottom <= at + p.view;

  it('やりとりが全部入っていて、1行が増えると入りきらないとき：1行が見えるところまで動かす（質問を上の端に、の決まりより先に）', () => {
    // 押す前は、あと 20px で入りきらなくなる
    const { before, after, line } = pressed(VIEW - GAP - (ANSWER - ASK) - GAP - 20);
    expect(panePlace(before)).toBe(endOf(before));
    // 決まりだけなら、1行の下の端が隠れる
    expect(seen(after, panePlace({ ...after, result: null }), line)).toBe(false);
    expect(seen(after, panePlace(after), line)).toBe(true);
    expect(panePlace(after)).toBe(endOf(after));
  });

  it('入りきらない答えを、読む人が動かして押したとき：動かすのは、1行が見えるところまで。押したボタンも見えたまま', () => {
    const { after, line } = pressed(900);
    // ボタンが、欄のまんなかより下に見えている
    const held = line.button - 280;
    expect(seen(after, held, line)).toBe(false);
    const at = panePlace({ ...after, held });
    expect(at).toBe(line.bottom + GAP - VIEW);
    expect(at).toBeGreaterThan(held);
    expect(line.button).toBeGreaterThanOrEqual(at);
  });

  it('1行が、もう見えているなら、動かさない', () => {
    const { after, line } = pressed(900);
    for (const held of [line.bottom - VIEW, line.button - 100, line.button - 20]) expect(panePlace({ ...after, total: after.total + 400, held })).toBe(held);
  });

  it('ボタンと1行の間に出典があって離れているとき：1行の下のあきより、ボタンが見えていることを先に', () => {
    const line = { top: 1000, bottom: 1032, button: 1032 - VIEW + BUTTON_ROOM + 5 };
    const p = pane(1200, { held: 500, result: line });
    expect(panePlace(p)).toBe(line.button - BUTTON_ROOM);
    expect(seen(p, panePlace(p), line)).toBe(true);
  });

  it('ボタンと1行の両方は入らないほど低い欄では、1行のほう。ボタンが無くなったとき（読み込めた）も、1行', () => {
    const line = { top: 1000, bottom: 1032, button: 900 };
    const low = pane(1200, { view: 100, held: 860, result: line });
    expect(panePlace(low)).toBe(line.bottom - 100);
    expect(panePlace({ ...low, result: { ...line, button: null } })).toBe(line.bottom + GAP - 100);
  });

  it('1行が、見えている所より上なら、上へ。画面のキーボードで上のほうが見えないときは、その下に', () => {
    const line = { top: 600, bottom: 632, button: 540 };
    expect(panePlace(pane(1200, { held: 900, result: line }))).toBe(600 - GAP);
    expect(panePlace(pane(1200, { held: 900, hidden: 120, result: line }))).toBe(600 - GAP - 120);
  });

  it('1行を見せたあとに、文が短くなったりボタンが消えたりしても、動ける所の中にとどまる', () => {
    const { after, line } = pressed(400);
    // ボタンの並び（44px と、下のあき 8px）が無くなった
    const loaded = pane(400 + 8 + LINE - 52, { result: { top: line.top - 52, bottom: line.bottom - 52, button: null } });
    expect(panePlace(after)).toBe(endOf(after));
    expect(panePlace(loaded)).toBeLessThanOrEqual(endOf(loaded));
    expect(seen(loaded, panePlace(loaded), { top: line.top - 52, bottom: line.bottom - 52 })).toBe(true);
  });
});

describe('答えの上に残す質問の高さ（askPeek）', () => {
  it('欄の5分の2までの質問は、全部見せる', () => {
    expect(askPeek(36, VIEW)).toBeNull();
    expect(askPeek((VIEW * 2) / 5, VIEW)).toBeNull();
    // 横にした電話（844×390）の欄（203px）でも、2行の質問（70px）は全部
    expect(askPeek(70, 203)).toBeNull();
  });

  it('それより長い質問は、終わりの1行半ほどだけ', () => {
    expect(askPeek((VIEW * 2) / 5 + 1, VIEW)).toBe(ASK_PEEK);
    expect(askPeek(2000, 700)).toBe(ASK_PEEK);
  });

  it('とても低い欄では、残すのも欄の5分の2まで（答えの場所を残す）', () => {
    expect(askPeek(200, 90)).toBe(36);
  });
});

describe('読む人が動かしたか（movedByReader）', () => {
  it('置いた位置のまま（端数のずれだけ）なら、動かしていない', () => {
    expect(movedByReader(300, 300, 900)).toBe(false);
    expect(movedByReader(300.6, 300, 900)).toBe(false);
  });

  it('上でも下でも、位置が変わっていれば、動かした', () => {
    expect(movedByReader(280, 300, 900)).toBe(true);
    expect(movedByReader(320, 300, 900)).toBe(true);
    expect(movedByReader(900, 300, 900)).toBe(true);
    // いちばん下から、少し上へ
    expect(movedByReader(897, 900, 900)).toBe(true);
  });

  it('動ける範囲がせまくなって、ブラウザーがいちばん下へ寄せただけなら、動かしていない', () => {
    expect(movedByReader(840, 900, 840)).toBe(false);
    // 寄せたあとで、読む人がさらに上へ
    expect(movedByReader(700, 900, 840)).toBe(true);
  });
});

/** 欄の代わり（位置だけ）。Dock.tsx の note と put が、答えが1切れ届くたびにすることを、同じ順で、同じ関数で */
describe('答えが届いているあいだの、ゆっくりした動き（leaveStep）', () => {
  const box = (p: Pane, fraction = 0) => {
    const b = { scroll: 0, known: 0, aim: NaN, held: null as number | null };
    const note = (now: Pane): void => {
      if (!movedByReader(b.scroll, b.known, endOf(now))) return;
      b.known = b.scroll;
      b.aim = b.scroll;
      b.held = b.scroll;
    };
    /** 読む人が動かした（そのたびに、動いた知らせ（scroll）が来る） */
    const move = (px: number): void => {
      b.scroll += px;
      note(p);
    };
    /** 答えが1切れ届いた */
    const piece = (now: Pane = p): void => {
      note(now);
      const to = panePlace({ ...now, held: b.held });
      if (leaveStep(b.scroll, b.known, to, b.aim)) return;
      // 位置に端数が付く画面では、置いた位置と、読み取れる位置が、少しちがう
      if (Math.abs(b.scroll - to) >= 1) b.scroll = to + fraction;
      b.known = b.scroll;
      b.aim = to;
    };
    piece();
    return { b, move, piece };
  };

  it('1px ずつ動かすあいだに届いても、動かした分だけ動く（上へも下へも。位置に端数が付いても。届くのが、1歩ごとでも、何歩かに1度でも）', () => {
    for (const fraction of [0, 0.4, -0.4])
      for (const every of [1, 2, 3, 5])
        for (const px of [1, -1]) {
          const { b, move, piece } = box(pane(900), fraction);
          const from = b.scroll;
          for (let i = 1; i <= 40; i++) {
            move(px);
            if (i % every === 0) piece();
          }
          expect(b.scroll - from).toBeCloseTo(40 * px, 6);
        }
  });

  it('読む人が動かしていなければ、届いても動かない。止める位置が変わったら、置き直す', () => {
    const { b, piece } = box(pane(100));
    const at = b.scroll;
    for (let i = 0; i < 5; i++) piece();
    expect(b.scroll).toBe(at);
    // 答えが1行伸びて、終わりが下がった
    piece(pane(124));
    expect(b.scroll).toBe(at + 24);
  });

  it('止める位置が変わったとき・大きくずれているとき（開いたときなど）は、残さずに置き直す', () => {
    expect(leaveStep(301, 300, 300, 300)).toBe(true);
    expect(leaveStep(301, 300, 323, 300)).toBe(false);
    expect(leaveStep(0, 300, 300, 300)).toBe(false);
    // はじめて置くとき（前に置いた位置が無い）
    expect(leaveStep(0, 0, 0, NaN)).toBe(false);
  });
});

describe('決まりにもどす・下に続きがある印', () => {
  it('決まりの位置に自分でもどしたら、また決まりにまかせる', () => {
    expect(backAtRule(302, 302)).toBe(true);
    expect(backAtRule(302.5, 302)).toBe(true);
    expect(backAtRule(310, 302)).toBe(false);
  });

  it('下の余白だけが隠れているときは、続きは無い', () => {
    const p = { view: VIEW, total: 1000 };
    const end = endOf(p);
    expect(moreBelow(p, end, GAP)).toBe(false);
    expect(moreBelow(p, end - GAP, GAP)).toBe(false);
    expect(moreBelow(p, end - GAP - 1, GAP)).toBe(true);
    expect(moreBelow({ view: 900, total: 400 }, 0, GAP)).toBe(false);
  });
});
