import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Matter, UpdateItem } from '../../shared/types.ts';
import { TOOL_BY_NAME } from '../src/tools.ts';
import { ctx, store } from './helpers.ts';

/**
 * 実際のデータ（yukue/data）のどの案件でも、「何が変わる・だれに関係・いつから」と、次に起きることが、画面（web/src/lib/matters.ts）と同じ。
 * 画面のほうが実際のデータのとおりであることは、web/src/lib/matters.real.test.ts が見る
 */
type Up = ReadonlyMap<string, UpdateItem>;
interface Web {
  matterQa(m: Matter, upById?: Up): { qa: { what: string; who: string; when: string }; from: UpdateItem | null } | null;
  nextWord(
    m: Matter,
    today: string,
    upById?: Up
  ): { kind: 'next'; what: string; when: string } | { kind: 'step'; what: string; note: string; dated?: true } | { kind: 'start'; when: string; ahead: boolean } | null;
}
// 型は、画面の設定（JSX など）で確かめるもの。ここでは、動かすだけ
const { matterQa, nextWord } = (await import(new URL('../../web/src/lib/matters.ts', import.meta.url).href)) as Web;

const data = store(join(dirname(fileURLToPath(import.meta.url)), '../../data'));
const matters: readonly Matter[] = data.matters()!.list.map(x => x.item);
const upById = data.updates()!.byId as Up;
const run = (name: string, input: Record<string, unknown>, today: string): Record<string, unknown> => {
  const r = TOOL_BY_NAME.get(name)!.run(input, ctx(data, today));
  assert.ok(r.ok);
  return { ...r.result };
};

describe('案件の3つの答えと次の段階は、画面と同じ（実際のデータ）', () => {
  // いま、書いてある日の来た日（期間の途中）、ずっと先（どの日も過ぎたあと）
  for (const today of ['2026-12-24', '2027-04-01', '2040-01-01'])
    test(today, () => {
      assert.ok(matters.length > 0);
      const rows = run('list_matters', { limit: 50 }, today).items as { id: string; next?: { when: string } }[];
      for (const m of matters) {
        const one = run('get_matter', { id: m.id }, today);
        const got = matterQa(m, upById);
        assert.deepEqual([one.whatChanges, one.whoIsAffected, one.when], [got?.qa.what, got?.qa.who, got?.qa.when], m.id);
        assert.equal((one.answersFrom as { id: string } | undefined)?.id, got?.from?.id, m.id);
        const w = nextWord(m, today, upById);
        // 時期の記録が無い次の段階は、サーバーは返さない（人が書いた動きに先の日があるときだけ）。公布された法律の「いつから」も、先の日があるときだけ
        const want =
          w?.kind === 'next'
            ? { what: w.what, when: w.when }
            : w?.kind === 'start'
              ? w.ahead
                ? { what: '変わる時期', when: w.when }
                : null
              : w?.dated
                ? { what: w.what, when: w.note }
                : null;
        const next = one.next as { what: string; when: string } | undefined;
        assert.deepEqual(next ? { what: next.what, when: next.when } : null, want, m.id);
        const row = rows.find(x => x.id === m.id);
        if (row) assert.equal(row.next?.when, next?.when, m.id);
      }
    });
});
