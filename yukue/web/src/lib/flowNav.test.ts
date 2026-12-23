import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readChatAction, runViewAction } from '../chat/actions.ts';
import { argText } from '../state/route.ts';
import { AppStore, currentFlow, type Env } from '../state/store.ts';
import { budget as fixtureBudget, makeModel } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { drillModel, largestItem, POOL_ID, rootModel } from './flowModel.ts';
import { breakdownPatch, needsReveal, pickAction, pickNote, revealDelta, selectionArg, wholePatch } from './flowNav.ts';

const file = fileURLToPath(new URL('../../../data/budget/current.json', import.meta.url));
const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

/** ブラウザの履歴をまねる：writeHash は積む、replaceHash は今の位置を書きかえる、back は1つ戻って hashchange を起こす */
function browser(budget: BudgetFile, hash = '') {
  const stack = [hash];
  const env = {
    readHash: () => stack[stack.length - 1] ?? '',
    writeHash: (path: string) => {
      stack.push(path);
    },
    replaceHash: (path: string) => {
      stack[stack.length - 1] = path;
    },
    isOverlay: () => false,
    now: () => new Date('2026-12-03T00:00:00Z')
  } satisfies Env;
  const model = makeModel({ budget });
  const store = new AppStore(model, env);
  const back = (): void => {
    stack.pop();
    store.show('#' + env.readHash());
  };
  /** 画面がすること：同じ図の中でえらぶときはアドレスを書きかえる（FlowView の nav.select と同じ） */
  const select = (id: string): void => {
    store.selectNode(id);
    store.setArg(selectionArg(id));
  };
  const open = (id: string): void => {
    const p = breakdownPatch(budget, id);
    if (p) store.go('flow', { ...p, mode: store.getState().mode });
  };
  const toWhole = (): void => {
    const o = store.getState().path[0];
    if (o) store.go('flow', { ...wholePatch(o), mode: store.getState().mode });
  };
  const cur = () => currentFlow(model, store.getState());
  /** 図の項目を押す（FlowView の pick と同じ：pickAction で、えらぶ・内訳を開く・全体に戻るを決める） */
  const pick = (id: string): void => {
    const c = cur();
    const nd = c.model.cols.flatMap(col => col.nodes).find(n => n.id === id);
    if (!nd) throw new Error(`図にない項目: ${id}`);
    const act = pickAction(c.isRoot, nd, c.node?.id ?? null);
    if (act === 'open') open(id);
    else if (act === 'whole') toWhole();
    else select(id);
  };
  return { env, store, model, stack, back, select, open, toWhole, pick, cur };
}

describe('内訳を開く・全体に戻る', () => {
  it('内訳を開くと、いちばん大きい内訳をえらび、アドレスはその内訳', () => {
    expect(breakdownPatch(fixtureBudget, 'social')).toEqual({ path: ['social'], sel: 's-pension', arg: 's-pension' });
    expect(breakdownPatch(fixtureBudget, 'debt')).toBeNull();
    expect(breakdownPatch(fixtureBudget, 'nothing')).toBeNull();
    expect(wholePatch('defense')).toEqual({ path: [], sel: 'defense', arg: 'defense' });
    // ID に記号があっても、アドレスでこわれない
    expect(argText(selectionArg('a/b c'))).toBe('a/b c');
  });

  it('「戻る」：内訳から全体へ、全体から前の画面へ。同じ図の中でえらび直しても履歴は積まない', () => {
    const b = browser(fixtureBudget, 'flow/social');
    expect(b.cur()).toMatchObject({ isRoot: true, node: { id: 'social' } });
    b.select('defense');
    expect(b.stack).toEqual(['flow/defense']);
    b.open('defense');
    expect(b.stack).toEqual(['flow/defense', 'flow/f-equip']);
    expect(b.cur()).toMatchObject({ isRoot: false, node: { id: 'f-equip' } });
    b.select('f-base');
    b.select('f-staff');
    expect(b.stack).toEqual(['flow/defense', 'flow/f-staff']);
    b.back();
    expect(b.cur()).toMatchObject({ isRoot: true, node: { id: 'defense' } });
    expect(b.store.getState().arg).toBe('defense');
  });

  it('「全体」に戻るのも1つの移動（戻ると内訳に戻る）。表のまま開いた内訳は表のまま', () => {
    const b = browser(fixtureBudget, 'flow/social');
    b.store.setMode('table');
    b.open('social');
    expect(b.store.getState()).toMatchObject({ mode: 'table', path: ['social'], sel: 's-pension' });
    b.select('s-care');
    b.toWhole();
    expect(b.stack).toEqual(['flow/social', 'flow/s-care', 'flow/social']);
    expect(b.cur()).toMatchObject({ isRoot: true, node: { id: 'social' } });
    expect(b.store.getState().mode).toBe('table');
    b.back();
    expect(b.cur()).toMatchObject({ isRoot: false, node: { id: 's-care' } });
  });
});

describe.skipIf(!real)('アドレス ⇔ えらんだ項目（実際のデータ）', () => {
  const budget = real!;

  it('全体の図のどの項目も、えらんだアドレスで開き直すと、同じ図で同じ項目をえらんでいる', () => {
    for (const n of rootModel(budget).cols.flatMap(c => c.nodes)) {
      const a = browser(budget, 'flow');
      a.select(n.id);
      const hash = a.env.readHash();
      expect(hash).toBe(`flow/${n.id}`);
      const b = browser(budget, hash);
      expect(b.cur(), n.id).toMatchObject({ isRoot: true, node: { id: n.id } });
    }
  });

  it('どの内訳も、えらんだアドレスで開き直すと、その分野の内訳の図でその内訳をえらんでいる', () => {
    for (const u of budget.use) {
      const items = drillModel(budget, u.id)!.cols[1]!.nodes;
      for (const it of items) {
        const a = browser(budget, 'flow');
        a.open(u.id);
        a.select(it.id);
        const hash = a.env.readHash();
        expect(hash).toBe(`flow/${it.id}`);
        const b = browser(budget, hash);
        expect(b.cur(), it.id).toMatchObject({ isRoot: false, node: { id: it.id } });
        expect(b.cur().model.key).toBe(u.id);
      }
    }
  });

  it('内訳を開いた直後のアドレスは、いちばん大きい内訳', () => {
    for (const u of budget.use) {
      const a = browser(budget, `flow/${u.id}`);
      a.open(u.id);
      expect(a.env.readHash()).toBe(`flow/${largestItem(u)!.id}`);
    }
  });

  it('内訳の図で分野の柱を押す（「防衛の事業を見る」も同じ）と、全体の図に戻って分野をえらぶ。アドレスと見えている図が合い、「戻る」で内訳に戻る', () => {
    // ホーム → お金の流れ → 防衛 → 内訳 → 海上自衛隊 → 分野（防衛）
    const a = browser(budget, 'home');
    a.store.go('flow');
    a.select(budget.use[0]!.id);
    a.pick('defense');
    a.pick('defense');
    expect(a.cur()).toMatchObject({ isRoot: false, node: { id: 'f-gsdf' } });
    a.pick('f-msdf');
    a.pick('defense');
    expect(a.cur()).toMatchObject({ isRoot: true, node: { id: 'defense' } });
    expect(a.stack).toEqual(['home', 'flow/defense', 'flow/f-msdf', 'flow/defense']);
    // そのアドレスで開き直しても、同じ図で同じ項目
    expect(browser(budget, a.env.readHash()).cur()).toMatchObject({ isRoot: true, node: { id: 'defense' } });
    // 戻る：内訳（海上自衛隊）→ 全体（防衛）→ ホーム。どの「戻る」でも画面が変わる
    a.back();
    expect(a.cur()).toMatchObject({ isRoot: false, node: { id: 'f-msdf' } });
    a.back();
    expect(a.cur()).toMatchObject({ isRoot: true, node: { id: 'defense' } });
    a.back();
    expect(a.store.getState().view).toBe('home');
  });

  it('チャットやほかの画面から内訳を開いても（store.selectFlow(分野, { drill: true })）、図の上で開いたときと同じ：いちばん大きい内訳、アドレスはその内訳', () => {
    for (const u of budget.use) {
      const it = largestItem(u)!.id;
      // 図の上で開いたとき（お金の流れ → 分野をえらぶ → 内訳を開く）の状態とアドレス
      const onFig = browser(budget, `flow/${u.id}`);
      onFig.open(u.id);
      const a = browser(budget, 'home');
      a.store.selectFlow(u.id, { drill: true });
      expect(a.store.getState(), u.id).toMatchObject({ view: 'flow', path: onFig.store.getState().path, sel: onFig.store.getState().sel, arg: onFig.store.getState().arg });
      expect(a.cur(), u.id).toMatchObject({ isRoot: false, node: { id: it } });
      expect(a.stack).toEqual(['home', `flow/${it}`]);
      // そのアドレスで開き直しても、同じ内訳の図で同じ内訳
      const again = browser(budget, a.env.readHash());
      expect(again.cur(), u.id).toMatchObject({ isRoot: false, node: { id: it } });
      expect(again.cur().model.key).toBe(u.id);
      // 分野の柱を押すと、全体の図でその分野（#flow/分野）。「戻る」で内訳へ、もう一度「戻る」で、もとの画面へ
      a.pick(u.id);
      expect(a.cur()).toMatchObject({ isRoot: true, node: { id: u.id } });
      expect(a.stack).toEqual(['home', `flow/${it}`, `flow/${u.id}`]);
      a.back();
      expect(a.cur(), u.id).toMatchObject({ isRoot: false, node: { id: it } });
      expect(a.cur().model.key).toBe(u.id);
      a.back();
      expect(a.store.getState().view).toBe('home');
    }
  });

  it('サーバーのAIの操作（show_flow の { kind: flow, id, drill }）も、読んで動かすと図の上で開いたときと同じ状態とアドレス', () => {
    for (const u of budget.use) {
      // 分野（内訳まで開く）：サーバーは drill: true を送る（yukue/server/test/tools.test.ts）
      const onFig = browser(budget, `flow/${u.id}`);
      onFig.open(u.id);
      const a = browser(budget, 'home');
      runViewAction(a.store, readChatAction({ kind: 'flow', id: u.id, drill: true })!);
      expect(a.store.getState(), u.id).toMatchObject({ view: 'flow', path: onFig.store.getState().path, sel: onFig.store.getState().sel, arg: onFig.store.getState().arg });
      expect(a.env.readHash()).toBe(onFig.env.readHash());
      // 内訳の項目：その内訳の図でその項目
      for (const it of u.drill?.items ?? []) {
        const b = browser(budget, 'home');
        runViewAction(b.store, readChatAction({ kind: 'flow', id: it.id, drill: true })!);
        expect(b.cur(), it.id).toMatchObject({ isRoot: false, node: { id: it.id } });
        expect(b.env.readHash()).toBe(`flow/${it.id}`);
      }
      // 内訳まで開かない（drill: false）：全体の図でその分野
      const c = browser(budget, 'home');
      runViewAction(c.store, readChatAction({ kind: 'flow', id: u.id, drill: false })!);
      expect(c.cur()).toMatchObject({ isRoot: true, node: { id: u.id } });
      expect(c.env.readHash()).toBe(`flow/${u.id}`);
    }
  });

  it('「戻る」：チャットから内訳を開いてすぐ「戻る」と、もとの画面（内訳の図や、分野だけの図には止まらない）', () => {
    for (const u of budget.use) {
      const a = browser(budget, 'updates');
      a.store.go('updates');
      a.store.selectFlow(u.id, { drill: true });
      expect(a.stack).toEqual(['updates', `flow/${largestItem(u)!.id}`]);
      a.back();
      expect(a.store.getState().view, u.id).toBe('updates');
    }
  });

  it('知らない項目のアドレスは、最初の分野をえらんだ全体の図', () => {
    const b = browser(budget, 'flow/zzz');
    expect(b.cur()).toMatchObject({ isRoot: true, node: { id: budget.use[0]!.id } });
    expect(browser(budget, `flow/${POOL_ID}`).cur()).toMatchObject({ isRoot: true, node: { id: POOL_ID } });
  });
});

describe('外から来たとき、図まで動かすか', () => {
  const view = { top: 60, bottom: 900 };
  it('図の上端が見えていて、図の大部分が見えていれば動かさない', () => {
    expect(needsReveal({ top: 120, bottom: 700 }, view)).toBe(false);
    // 図が見える高さより高くても、上端から6割が見えていればよい
    expect(needsReveal({ top: 100, bottom: 1600 }, view)).toBe(false);
  });
  it('上端が上に切れている・画面より下にある・大部分が下に切れているときは動かす', () => {
    expect(needsReveal({ top: 20, bottom: 600 }, view)).toBe(true);
    expect(needsReveal({ top: 950, bottom: 1400 }, view)).toBe(true);
    expect(needsReveal({ top: 700, bottom: 1300 }, view)).toBe(true);
    // スマホ：図は見出しの下にあって、上端だけ見えている
    expect(needsReveal({ top: 760, bottom: 1500 }, { top: 56, bottom: 780 })).toBe(true);
  });
  it('ちょうど全部見えている低い図は動かさない', () => {
    expect(needsReveal({ top: 60, bottom: 300 }, view)).toBe(false);
    expect(needsReveal({ top: 600, bottom: 900 }, view)).toBe(false);
  });
});

describe('図とえらんだ項目を見せるために動かす量', () => {
  const view = { top: 60, bottom: 900 };
  it('図の上端と大部分、えらんだ項目が見えていれば動かさない', () => {
    expect(revealDelta({ top: 120, bottom: 700 }, { top: 300, bottom: 330 }, view)).toBe(0);
    expect(revealDelta({ top: 120, bottom: 700 }, null, view)).toBe(0);
  });
  it('広い画面：図の上端は見えているが、下のほうの細い内訳が画面の下に切れている → 図の上端をナビの下に', () => {
    // 1440×900 で、内訳の図の下のほうの項目のアドレスで来たとき
    expect(revealDelta({ top: 300, bottom: 1000 }, { top: 879, bottom: 905 }, view)).toBe(300 - 60 - 8);
  });
  it('電話：図の上端が上に切れている（下までスクロールしたあとで内訳を開いた）→ 上へ戻して、図の上端をナビの下に', () => {
    expect(revealDelta({ top: -800, bottom: -100 }, { top: -700, bottom: -640 }, { top: 56, bottom: 786 })).toBe(-800 - 56 - 8);
  });
  it('図が見える高さより高く、項目が下のほうにあるときは、項目が画面の下端に入るところまで', () => {
    const d = revealDelta({ top: 800, bottom: 2000 }, { top: 1800, bottom: 1844 }, { top: 56, bottom: 786 });
    expect(d).toBe(1844 - 786 + 8);
    // 項目の上端は切らない
    expect(revealDelta({ top: 800, bottom: 3000 }, { top: 1800, bottom: 2900 }, { top: 56, bottom: 786 })).toBe(1800 - 56 - 8);
  });
});

describe('図の項目を押したときにすること', () => {
  const use = { id: 'social', kind: 'use' as const, drill: true };
  it('全体の図：えらんである分野をもう一度押すと内訳を開く。ほかはえらぶ', () => {
    expect(pickAction(true, use, 'social')).toBe('open');
    expect(pickAction(true, use, 'debt')).toBe('select');
    expect(pickAction(true, { id: 'debt', kind: 'use', drill: false }, 'debt')).toBe('select');
    expect(pickAction(true, { id: 'bond', kind: 'src' }, 'bond')).toBe('select');
  });
  it('内訳の図：分野の柱は全体の図に戻る。内訳はえらぶ', () => {
    expect(pickAction(false, use, 's-pension')).toBe('whole');
    expect(pickAction(false, use, 'social')).toBe('whole');
    expect(pickAction(false, { id: 's-care', kind: 'item' }, 's-pension')).toBe('select');
  });
  it('読み上げに足す説明：全体の図に戻る項目（内訳の図の分野）にだけ。図の柱・表の行・分野の色のボタンで同じことば', () => {
    expect(pickNote(false, use)).toBe('押すと全体の図に戻ります');
    expect(pickNote(true, use)).toBeNull();
    expect(pickNote(false, { id: 's-care', kind: 'item' })).toBeNull();
    expect(pickNote(true, { id: 'bond', kind: 'src' })).toBeNull();
    expect(pickNote(true, { id: POOL_ID, kind: 'pool' })).toBeNull();
    // 説明があるのは、押すと全体に戻る項目だけ（pickAction と食いちがわない）
    for (const isRoot of [true, false])
      for (const nd of [use, { id: 'debt', kind: 'use' as const, drill: false }, { id: 's-care', kind: 'item' as const }, { id: 'bond', kind: 'src' as const }])
        expect(pickNote(isRoot, nd) !== null, `${isRoot} ${nd.id}`).toBe(pickAction(isRoot, nd, null) === 'whole');
  });
});
