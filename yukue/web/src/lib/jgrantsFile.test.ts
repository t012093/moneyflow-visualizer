import { describe, expect, it } from 'vitest';
import { LOAD_TEXT } from '../data/load.ts';
import { jgrantsState } from './jgrantsFile.ts';

const FILE = { generatedAt: '2026-12-03T00:00:00Z', items: [] };
const PATH = 'programs/jgrants.json';

describe('Jグランツのファイルの状態', () => {
  it('まだ届いていない・読めなかった・1件もない・受付中のものがない、を分ける', () => {
    expect(jgrantsState(FILE, { state: 'waiting' }, 0)).toEqual({ kind: 'waiting' });
    // 置かれていない（404）ときも、つながらなかったときも、中身の形がちがうときも、わけの一言を添えて、読めなかった
    for (const reason of [LOAD_TEXT.refused, LOAD_TEXT.offline]) expect(jgrantsState(FILE, { state: 'missing', file: { path: PATH, kind: 'failed', reason } }, 0)).toEqual({ kind: 'missing', reason });
    expect(jgrantsState(FILE, { state: 'missing', file: { path: PATH, kind: 'shape', reason: LOAD_TEXT.shape } }, 0)).toEqual({ kind: 'missing', reason: LOAD_TEXT.shape });
    expect(jgrantsState(FILE, { state: 'ready' }, 0).kind).toBe('empty');
    const two = { ...FILE, items: [{}, {}] } as never;
    expect(jgrantsState(two, { state: 'ready' }, 0)).toMatchObject({ kind: 'none-open', total: 2 });
    expect(jgrantsState(two, { state: 'ready' }, 1).kind).toBe('ok');
  });
});
