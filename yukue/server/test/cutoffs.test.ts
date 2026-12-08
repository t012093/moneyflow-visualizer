import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { TOOL_BY_NAME } from '../src/tools.ts';
import { ctx, quietLog, store, tempData } from './helpers.ts';

/**
 * 締切より前に済ませる手順の期限（Program.cutoffs）。持続化補助金は、事業支援計画書（様式4）の発行依頼が12月4日まで、申請の締切が12月15日。
 * AIが期限を過ぎた制度を「受付中」「あと12日」と言わないように、道具の結果に期限と状態を入れる
 */
const { dir, cleanup } = tempData();
after(cleanup);
const file = join(dir, 'programs/curated.json');
const progs = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>[];
const jizoku = progs.find(p => p.id === 'jizoku-p');
assert.ok(jizoku);
const CUT = { date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' };
const withCut = { ...jizoku, deadline: '2026-12-15', statusText: '受付中 ・ 2026年12月15日 17時まで', cutoffs: [CUT] };
const write = (list: unknown[]) => writeFileSync(file, JSON.stringify(list));

function find(today: string, input: Record<string, unknown> = { source: 'curated' }) {
  write(progs.map(p => (p.id === 'jizoku-p' ? withCut : p)));
  const t = TOOL_BY_NAME.get('find_programs');
  assert.ok(t);
  const r = t.run(input, ctx(store(dir), today));
  assert.ok(r.ok);
  return r.result as unknown as { curated: { total: number; items: Record<string, unknown>[] } };
}
const item = (today: string) => find(today).curated.items.find(p => p.id === 'jizoku-p') as Record<string, unknown>;

describe('締切より前の手順の期限（cutoffs）', () => {
  test('期限の前：受付中で、期限と残りの日数を締切より先に渡す', () => {
    const p = item('2026-12-03');
    assert.equal(p.openNow, true);
    assert.equal(p.status, '受付中 ・ 2026年12月15日 17時まで');
    assert.deepEqual(p.cutoffs, [{ ...CUT, passed: false, daysLeft: 1 }]);
    assert.equal(p.daysLeft, 12);
    // 期限の当日も、まだ間に合う
    assert.deepEqual(item('2026-12-04').cutoffs, [{ ...CUT, passed: false, daysLeft: 0 }]);
    assert.equal(item('2026-12-04').openNow, true);
  });

  test('期限を過ぎて締切の前：「受付中」と言わず、済ませた人だけが申請できると伝える', () => {
    const p = item('2026-12-05');
    assert.equal(p.openNow, false);
    assert.doesNotMatch(String(p.status), /受付中/);
    assert.equal(p.status, '事業支援計画書（様式4）の発行依頼は2026-12-04で締め切られました。すでに依頼した人だけが、2026-12-15までに申請できます。');
    assert.deepEqual(p.cutoffs, [{ ...CUT, passed: true }]);
    // 「いま受付中」の絞り込みには入れない
    assert.ok(!find('2026-12-05', { source: 'curated', openNow: true }).curated.items.some(x => x.id === 'jizoku-p'));
    assert.ok(find('2026-12-03', { source: 'curated', openNow: true }).curated.items.some(x => x.id === 'jizoku-p'));
  });

  test('締切を過ぎたら：データの「受付中…」の文は使わない', () => {
    for (const today of ['2026-12-16', '2027-01-10']) {
      const p = item(today);
      assert.equal(p.openNow, false);
      assert.doesNotMatch(String(p.status), /受付中/);
      assert.match(String(p.status), /締切（2026-12-15）を過ぎました/);
      assert.equal(p.daysLeft, undefined);
    }
    // 締切の当日：締切はまだでも、期限を過ぎているので「いま受付中」とはしない
    assert.equal(item('2026-12-15').openNow, false);
    assert.equal(item('2026-12-15').daysLeft, 0);
  });

  test('締切が近いものの絞り込みは、先に来る期限で数える', () => {
    // 12月3日から2日以内：期限（12月4日）が入るので出す。締切（12月15日）だけなら出ない
    assert.ok(find('2026-12-03', { source: 'curated', deadlineWithinDays: 2 }).curated.items.some(x => x.id === 'jizoku-p'));
    // 期限を過ぎたあとは、締切で数える
    assert.ok(!find('2026-12-05', { source: 'curated', deadlineWithinDays: 2 }).curated.items.some(x => x.id === 'jizoku-p'));
    assert.ok(find('2026-12-05', { source: 'curated', deadlineWithinDays: 10 }).curated.items.some(x => x.id === 'jizoku-p'));
  });

  test('読めない期限がある制度は出さない（ほかの制度は出す）', () => {
    const bad: unknown[] = [
      'x',
      [{ date: '2026-02-30', what: '依頼' }],
      [{ date: '2026-12-04', what: ' ' }],
      [{ date: '2026-12-16', what: '依頼' }],
      [CUT, { date: '2026/12/04', what: '依頼' }]
    ];
    for (const cutoffs of bad) {
      write(progs.map(p => (p.id === 'jizoku-p' ? { ...withCut, cutoffs } : p)));
      const log = quietLog();
      const curated = store(dir, log).curated() ?? [];
      const ids = curated.map(x => x.item.id);
      assert.ok(!ids.includes('jizoku-p'), JSON.stringify(cutoffs));
      assert.ok(ids.includes('jidou'));
      assert.ok(log.lines.some(l => l.includes('とばしました')));
    }
  });
});
