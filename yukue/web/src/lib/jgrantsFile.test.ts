import { describe, expect, it } from 'vitest';
import { fetchJGrants, isAbsentReason, jgrantsState } from './jgrantsFile.ts';

const FILE = { generatedAt: '2026-12-03T00:00:00Z', items: [] };
const res = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' }, ...init });

describe('Jグランツのファイルの状態', () => {
  it('まだ置かれていない・読めなかった・1件もない・受付中のものがない、を分ける', () => {
    expect(jgrantsState(FILE, { path: 'programs/jgrants.json', reason: 'サーバーの応答が 404 でした' }, 0)).toEqual({ kind: 'missing', absent: true, reason: 'サーバーの応答が 404 でした' });
    expect(jgrantsState(FILE, { path: 'programs/jgrants.json', reason: 'サーバーにつながりませんでした' }, 0)).toMatchObject({ kind: 'missing', absent: false });
    expect(jgrantsState(FILE, undefined, 0).kind).toBe('empty');
    const two = { ...FILE, items: [{}, {}] } as never;
    expect(jgrantsState(two, undefined, 0)).toMatchObject({ kind: 'none-open', total: 2 });
    expect(jgrantsState(two, undefined, 1).kind).toBe('ok');
    expect(isAbsentReason('ファイルが見つかりませんでした')).toBe(true);
    expect(isAbsentReason('JSON として読めませんでした')).toBe(false);
  });

  it('もう一度読む：読めたら中身、読めなければ理由', async () => {
    const ok = await fetchJGrants(async () => res(JSON.stringify(FILE)));
    expect(ok.items).toEqual([]);
    await expect(fetchJGrants(async () => res('', { status: 404 }))).rejects.toThrow('サーバーの応答が 404 でした');
    await expect(fetchJGrants(async () => res('', { status: 503 }))).rejects.toThrow('サーバーの応答が 503 でした');
    await expect(fetchJGrants(async () => res('<html>', { headers: { 'content-type': 'text/html' } }))).rejects.toThrow('ファイルが見つかりませんでした');
    await expect(fetchJGrants(async () => res('{'))).rejects.toThrow('JSON として読めませんでした');
    await expect(fetchJGrants(async () => res('[]'))).rejects.toThrow('中身の形が、想定とちがいます');
    await expect(
      fetchJGrants(async () => {
        throw new TypeError('offline');
      })
    ).rejects.toThrow('サーバーにつながりませんでした');
  });
});
