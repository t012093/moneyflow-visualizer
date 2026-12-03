import { describe, expect, it } from 'vitest';
import { programs } from '../test/fixtures.ts';
import { cleanPrograms } from './load.ts';

/** 締切より前の手順の期限（Program.cutoffs）の読み込み。読めない期限が1つでもある制度は出さない */
const base = { ...programs[0], deadline: '2026-12-15' };
const read = (cutoffs: unknown) => cleanPrograms([{ ...base, cutoffs }]) ?? [];

describe('締切より前の手順の期限（cutoffs）', () => {
  it('公式の日付と、何をするかを、そのまま読む（前後の空白は落とす）', () => {
    const out = read([{ date: '2026-12-04', what: '  事業支援計画書（様式4）の発行依頼 ' }]);
    expect(out).toHaveLength(1);
    expect(out[0]?.cutoffs).toEqual([{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }]);
  });

  it('書いていない制度は、期限なし。締切の日と同じ日は読める', () => {
    expect(cleanPrograms([base])?.[0]?.cutoffs).toBeUndefined();
    expect(read([{ date: '2026-12-15', what: '依頼' }])[0]?.cutoffs).toEqual([{ date: '2026-12-15', what: '依頼' }]);
    expect(read([])[0]?.cutoffs).toEqual([]);
  });

  it.each([
    ['並びでない', { date: '2026-12-04', what: '依頼' }],
    ['日付がない', [{ what: '依頼' }]],
    ['実在しない日付', [{ date: '2026-02-30', what: '依頼' }]],
    ['形のちがう日付', [{ date: '2026/12/04', what: '依頼' }]],
    ['何をするかが空', [{ date: '2026-12-04', what: '  ' }]],
    ['何をするかが文字でない', [{ date: '2026-12-04', what: 1 }]],
    ['締切より後', [{ date: '2026-12-16', what: '依頼' }]],
    ['1つだけ読めない', [{ date: '2026-12-04', what: '依頼' }, { date: 'x', what: '依頼' }]],
    ['null', null]
  ])('%s：その制度を出さない（ほかの制度は出す）', (_name, cutoffs) => {
    const other = { ...programs[1] };
    const out = cleanPrograms([{ ...base, cutoffs }, other]) ?? [];
    expect(out.map(p => p.id)).toEqual([other.id]);
  });
});
