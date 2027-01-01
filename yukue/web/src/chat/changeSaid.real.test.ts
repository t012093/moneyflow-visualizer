import { describe, expect, it } from 'vitest';
import { placeOf, rowKey } from '../lib/changes.ts';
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

/** 主題だけの質問（「企業献金はどうなった？」）で、その主題の、中身のちがう案が、ほかにも国会に出ているか。どの案も、同じ形で1件ずつ答える */
const manyBills = (q: string): boolean => {
  const hit = changeSaid(q, model.visibleUpdates);
  const open = (u: UpdateItem): boolean => placeOf(model, u, lastDay) === 'bill';
  return !!hit && open(hit.u) && hit.about.length === hit.words.length && hit.near.some(r => open(r.u));
};

describe('「変わること」の呼び方（実際のデータ）', () => {
  it('どの呼び方も、その変更のこと。ほかの変更や、ほかの話に取られない', () => {
    for (const r of NAMED)
      for (const said of saidOf(r)) {
        const hit = changeSaid(`${said}はどうなった？`, model.visibleUpdates);
        expect(hit && [hit.u.changes![hit.i]!.name, hit.only, hit.turn], said).toEqual([r.c.name, true, true]);
      }
  });

  it('「変わる？」「いつから？」「法律は？」と聞けば、その説明と、その行を開くボタン。中身のちがう案がいくつも国会に出ている主題なら、どの案も同じ形で', () => {
    for (const r of NAMED)
      for (const said of saidOf(r))
        for (const tail of ['は変わる？', 'はどうなった？', 'はいつから？', 'の法律は？']) {
          const a = ask(said + tail, undefined, lastDay);
          if (manyBills(said + tail)) expect(a.text, said + tail).toMatch(new RegExp(`のことで国会に出ている法案は、[^]*\\n・${r.c.name}[^]*\\n　${tail === 'はいつから？' ? 'いつから' : '何が変わる'}：`));
          // 制度の名前そのもの（「出産育児一時金」）の「いつから？」は、いまの制度のこと
          else if (tail === 'はいつから？' && model.programs.some(p => p.name === said)) expect(a.action?.run.kind, said + tail).toBe('program');
          else expect(opens(a.action, r), `${said + tail}：${JSON.stringify(a.action?.run)} ${a.text}`).toBe(true);
        }
  });

  it('企業献金の案（制限する・禁止する・検討する）：どれが国会に出ていても、主題だけの質問には、ぜんぶを同じ形で', () => {
    const bills = NAMED.filter(({ u, c }) => c.aka?.some(a => a.startsWith('企業献金')) && placeOf(model, u, lastDay) === 'bill');
    if (new Set(bills.map(r => r.c.name)).size < 2) return;
    for (const q of ['企業献金はどうなった？', '企業献金の法案は？', '政治とカネの問題はどうなった？']) {
      const rows = ask(q, undefined, lastDay).text.split('\n');
      for (const { c } of bills) expect(rows.filter(l => l.startsWith(`・${c.name}`)), `${q} ${c.name}`).toHaveLength(bills.filter(r => r.c.name === c.name).length);
      expect(rows.filter(l => l.startsWith('　何が変わる：')).length, q).toBe(rows.filter(l => l.startsWith('・')).length);
    }
  });

  it('もののことで聞いた税（「車の税金」「マンションの税金」）：そのものと税が、名前か呼び方に出てくる変わることだけを並べる', () => {
    for (const [asked, thing] of [['車', /車/], ['自動車', /車/], ['マンション', /家|住宅|マンション/], ['家', /家|住宅|マンション/]] as const) {
      const names = ROWS.filter(({ c }) => [c.name, ...(c.aka ?? [])].some(s => s.includes('税') && thing.test(s))).map(({ c }) => c.name);
      const rows = ask(`${asked}の税金は変わる？`, undefined, lastDay).text.split('\n').filter(l => l.startsWith('・'));
      expect(rows.length > 0, asked).toBe(names.length > 0);
      for (const l of rows) expect(names.some(n => l.startsWith(`・${n}`)), `${asked}：${l}`).toBe(true);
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
