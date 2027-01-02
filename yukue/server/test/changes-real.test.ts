import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rowKey } from '../../shared/changeWords.ts';
import { hasPassed } from '../../shared/session.ts';
import type { Matter, UpdateItem } from '../../shared/types.ts';
import { loadConfig } from '../src/config.ts';
import { TOOL_BY_NAME } from '../src/tools.ts';
import { ctx, store } from './helpers.ts';

/**
 * 実際のデータ（yukue/data）の「変わること」（動きの changes）が、どれも、名前でも、ほかの呼び方でも見つかり、
 * 決まったことか、案か、成立しなかった案かが、画面（web/src/lib/updates.ts の isStopped・updateStage）の読み方と同じ。
 * 数は、データが変わるたびに変わるので、見ない
 */
interface Web {
  isStopped(u: UpdateItem, m: Matter | null): boolean;
  updateStage(u: UpdateItem, owner?: Matter | null): { word: string } | null;
}
// 型は、画面の設定（JSX など）で確かめるもの。ここでは、動かすだけ
const { isStopped, updateStage } = (await import(new URL('../../web/src/lib/updates.ts', import.meta.url).href)) as Web;

const data = store(join(dirname(fileURLToPath(import.meta.url)), '../../data'));
const updates: readonly UpdateItem[] = data.updates()!.list.map(x => x.item);
const matters: readonly Matter[] = data.matters()!.list.map(x => x.item);
const ownerOf = (u: UpdateItem): Matter | null => matters.find(m => m.id === u.id || m.updateIds.includes(u.id)) ?? null;
const written = updates.filter(u => u.changes?.length);
const run = (name: string, input: Record<string, unknown>, today: string) => {
  const r = TOOL_BY_NAME.get(name)!.run(input, ctx(data, today));
  assert.ok(r.ok, `${name} ${JSON.stringify(input)}`);
  return r.result as Record<string, unknown>;
};
const TODAY = updates[0]!.date;

describe('変わること（実際のデータ）', () => {
  test('名前でも、ほかの呼び方でも、その動きが見つかる', () => {
    assert.ok(written.length > 0);
    for (const u of written)
      for (const c of u.changes!)
        for (const query of [c.name, ...(c.aka ?? [])]) {
          const g = (run('search', { query, limit: 10 }, TODAY).groups as { updates: { items: { id: string }[] } }).updates;
          assert.ok(g.items.some(x => x.id === u.id), `${query} → ${u.id}`);
        }
  });

  test('決まったことか、案か、成立しなかった案かと、段階のことばは、画面と同じ。成立しなかった案には、いつからを付けない', () => {
    for (const u of written) {
      const m = ownerOf(u);
      const one = run('get_update', { id: u.id }, TODAY) as { changesStatus: string; changes: { id: string; name: string; start?: string }[]; stage?: { now: string } };
      const stopped = isStopped(u, m);
      const want = stopped ? '成立しなかった案の中身。' : hasPassed(m ?? { steps: u.stage?.steps ?? [], cur: u.stage?.index ?? 0 }) ? '決まったこと。' : '案の中身。';
      assert.ok(one.changesStatus.startsWith(want), `${u.id}：${one.changesStatus}`);
      assert.deepEqual(one.changes.map(c => [c.id, c.name]), u.changes!.map((c, i) => [i ? `${u.id}~${i + 1}` : u.id, c.name]), u.id);
      if (stopped) assert.ok(one.changes.every(c => c.start === undefined), u.id);
      // 公募・意見募集は、サーバーは状態を言わない段階の名前にする
      if (u.stage && !/公募|意見募集/.test(u.stage.label)) assert.equal(one.stage?.now, updateStage(u, m)?.word, u.id);
      if (m?.origin === 'bill') assert.deepEqual(run('get_matter', { id: m.id }, TODAY).changes, one.changes, m.id);
    }
  });

  test('変わることが多くても、道具の結果の上限をこえず（こえると、一覧の半分が省かれる）、どの行も残る。くわしい説明は、その行のIDで聞けば返る', () => {
    const max = loadConfig({}).chat.maxToolResultChars;
    type One = { changes: { id: string; name: string; change?: string; whatChanges?: string }[]; changesNote?: string };
    for (const u of written) {
      const m = ownerOf(u);
      for (const [name, id] of [['get_update', u.id], ...(m ? [['get_matter', m.id]] : [])] as [string, string][]) {
        const one = run(name, { id }, TODAY) as unknown as One;
        assert.ok(JSON.stringify(one).length <= max, `${name} ${id}：${JSON.stringify(one).length}字`);
        if (name === 'get_update') assert.ok(one.changes.every(c => c.name && c.change), id);
      }
      u.changes!.forEach((c, i) => {
        const one = run('get_update', { id: rowKey(u, i) }, TODAY) as unknown as One;
        assert.equal(one.changes[i]!.whatChanges, c.qa?.what, rowKey(u, i));
        assert.equal(one.changes.length, u.changes!.length);
        if (one.changesNote) assert.equal(one.changes.filter(x => x.whatChanges).length, c.qa ? 1 : 0, rowKey(u, i));
      });
    }
  });

  test('国会の記録だけのことばを、そのまま返さない（もとのことばの欄と、かっこの中で説明しているところのほかは）', () => {
    const RAW = /(?<![（「])(?:(?:本院|衆議院|参議院)議了|審議未了|未了|議決不要|閉会中審査)/;
    const check = (at: string, v: unknown): void => {
      if (typeof v === 'string') assert.doesNotMatch(v, RAW, at);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'officialWord' && k !== 'quote' && k !== 'originalTitle') check(`${at}.${k}`, x);
    };
    for (const m of matters) {
      const one = run('get_matter', { id: m.id }, TODAY);
      check(m.id, one);
      for (const u of one.relatedUpdates as { id: string }[]) check(u.id, run('get_update', { id: u.id }, TODAY));
    }
    for (const type of ['law', 'tax', 'budget']) check(type, run('list_updates', { type, limit: 30 }, TODAY));
  });
});
