import { describe, expect, it } from 'vitest';
import { rowKey } from '../lib/changes.ts';
import { ask, lastDay, model, open } from '../test/realData.ts';
import type { Change, UpdateItem } from '../types.ts';
import { changeSaid } from './changeSaid.ts';

/** 人が書いた「変わること」（yukue/data/updates/curated.json の changes）を、名前やふだんの呼び方で聞いたとき（実際のデータ。作ったデータでの確かめは changeSaid.test.ts） */
interface Row {
  u: UpdateItem;
  i: number;
  c: Change;
}
const ROWS: Row[] = model.visibleUpdates.flatMap(u => (u.changes ?? []).map((c, i) => ({ u, i, c })));
/** 予算の総額は、専用の規則が答える（chat/draftBudget.ts） */
const NAMED = ROWS.filter(({ c }) => !c.name.includes('予算'));
/** 1行で並べるもの（group）は、短い名前だけでは当てない */
const saidOf = ({ c }: Row): string[] => [...(c.group ? [] : [c.name]), ...(c.aka ?? [])];
/** その行を開くボタンか（同じ名前の案が、ほかにもあれば、そのどれか） */
const opens = (run: ReturnType<typeof ask>['action'], { c }: Row): boolean => run?.run.kind === 'update' && NAMED.some(r => r.c.name === c.name && rowKey(r.u, r.i) === (run.run as { id: string }).id);

describe('「変わること」の呼び方（実際のデータ）', () => {
  it('どの呼び方も、その変更のこと。ほかの変更や、ほかの話に取られない', () => {
    for (const r of NAMED)
      for (const said of saidOf(r)) {
        const hit = changeSaid(`${said}はどうなった？`, model.visibleUpdates);
        expect(hit && [hit.u.changes![hit.i]!.name, hit.only, hit.turn], said).toEqual([r.c.name, true, true]);
      }
  });

  it('「変わる？」「いつから？」「法律は？」と聞けば、その説明と、その行を開くボタン', () => {
    for (const r of NAMED)
      for (const said of saidOf(r))
        for (const tail of ['は変わる？', 'はどうなった？', 'はいつから？', 'の法律は？']) {
          const a = ask(said + tail, undefined, lastDay);
          expect(opens(a.action, r), `${said + tail}：${JSON.stringify(a.action?.run)} ${a.text}`).toBe(true);
        }
  });

  it('いくつもの中身がある動きの、行の「AIに聞く」（名前を、かぎかっこで引く）', () => {
    for (const r of NAMED.filter(({ u }) => u.changes!.length > 1)) {
      const a = ask(`「${r.c.name}」をわかりやすく説明して`, undefined, lastDay);
      expect(opens(a.action, r), r.c.name).toBe(true);
      expect(a.text, r.c.name).toContain((r.c.qa ?? r.u.qa)!.what);
    }
  });

  it('いくつもの中身がある動きの、1つの行を読んでいるときの「いつから？」「だれに関係する？」は、その行のこと。動きの名前だけで開いていれば、全体のこと', () => {
    const many = model.visibleUpdates.filter(u => (u.changes?.length ?? 0) > 1);
    for (const u of many) {
      for (const [i, c] of u.changes!.entries()) {
        const store = open('updates');
        store.readChange(rowKey(u, i), true);
        const qa = (c.qa ?? u.qa)!;
        expect(ask('いつから？', store, lastDay).text, c.name).toContain(`・いつから：${qa.when}`);
        expect(ask('だれに関係する？', store, lastDay).text, c.name).toContain(`・だれに関係：${qa.who ?? c.who}`);
      }
      expect(ask('何が変わるの？', open(`updates/${u.id}`), lastDay).text, u.id).toContain(u.qa!.what);
    }
  });
});
