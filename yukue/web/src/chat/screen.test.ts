/** 質問の例（chat/screen.ts）を、実際のデータの、どの画面・どの1件についても作って確かめる（data は集め直すと変わるので、件数や題は書かない） */
import { describe, expect, it } from 'vitest';
import { model, open, today } from '../test/realData.ts';
import { exampleParts, suggestions } from './screen.ts';

/** どの画面・どの1件でも出る例（例 → どこで） */
const all = new Map<string, string>();
const add = (at: string, store = open()): void => suggestions(model, store.getState(), today).forEach(q => all.set(q, at));
for (const view of ['home', 'flow', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about'] as const) for (const preset of [undefined, 'person', 'biz'] as const) add(`${view}（${preset ?? '設定なし'}）`, open(view, preset));
for (const s of [...model.budget.src, ...model.budget.use]) {
  const store = open();
  store.selectFlow(s.id);
  add(`flow/${s.id}`, store);
}
for (const u of model.updates) {
  const store = open();
  store.openUpdate(u.id);
  add(`updates/${u.id}`, store);
}
for (const m of model.matters) {
  const store = open();
  store.watchMatter(m.id);
  store.go('watch');
  add(`watch（${m.id}）`, store);
}
for (const p of model.programs.filter(x => x.apply)) {
  const store = open();
  store.openApply(p.id);
  add(`apply/${p.id}`, store);
}

describe('質問の例の、名前と聞き方（長い名前は、電話の幅では縮めて出す：components/Dock.tsx）', () => {
  it('つなげると、もとの文のまま。長い例には名前があり、聞き方は1行（13字まで）に入る', () => {
    expect(all.size).toBeGreaterThan(20);
    for (const [q, at] of all) {
      const [name, rest] = exampleParts(q);
      expect(name + rest, at).toBe(q);
      // 320px の幅の2行（13字ずつ）に入らない文は、名前の所で縮められる
      if (q.length > 26) expect(name, `${at}：${q}`).not.toBe('');
      if (name) expect(rest.length, `${at}：${q}`).toBeLessThanOrEqual(13);
    }
  });

  it('名前のあとの「は、」「の」「が」「に」までが名前。名前の無い例は、分けない', () => {
    expect(exampleParts('「租税及び社会保険料による負担の軽減に関する法律」は、その後どうなった？')).toEqual(['「租税及び社会保険料による負担の軽減に関する法律」は、', 'その後どうなった？']);
    expect(exampleParts('「児童手当」の申請で気をつけることは？')).toEqual(['「児童手当」の', '申請で気をつけることは？']);
    expect(exampleParts('地方交付税交付金等に関係する最近の動きは？')).toEqual(['地方交付税交付金等に', '関係する最近の動きは？']);
    expect(exampleParts('省エネの補助金が出たら教えて')).toEqual(['省エネの補助金が', '出たら教えて']);
    expect(exampleParts('最近の大きな動きをまとめて教えて')).toEqual(['', '最近の大きな動きをまとめて教えて']);
    expect(exampleParts('締切が近いものは？')).toEqual(['', '締切が近いものは？']);
  });
});
