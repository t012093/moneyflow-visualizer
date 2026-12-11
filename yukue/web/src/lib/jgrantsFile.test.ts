import { describe, expect, it } from 'vitest';
import { LOAD_TEXT } from '../data/load.ts';
import { jgrantsState } from './jgrantsFile.ts';

const FILE = { generatedAt: '2026-12-03T00:00:00Z', items: [] };
const PATH = 'programs/jgrants.json';

describe('Jグランツのファイルの状態', () => {
  it('まだ届いていない・まだ置かれていない・読めなかった・1件もない・受付中のものがない、を分ける', () => {
    expect(jgrantsState(FILE, { state: 'waiting' }, 0)).toEqual({ kind: 'waiting' });
    expect(jgrantsState(FILE, { state: 'missing', file: { path: PATH, kind: 'absent', reason: LOAD_TEXT.refused } }, 0)).toEqual({ kind: 'missing', absent: true, reason: LOAD_TEXT.refused });
    expect(jgrantsState(FILE, { state: 'missing', file: { path: PATH, kind: 'failed', reason: LOAD_TEXT.offline } }, 0)).toMatchObject({ kind: 'missing', absent: false });
    expect(jgrantsState(FILE, { state: 'missing', file: { path: PATH, kind: 'shape', reason: LOAD_TEXT.shape } }, 0)).toMatchObject({ kind: 'missing', absent: false });
    expect(jgrantsState(FILE, { state: 'ready' }, 0).kind).toBe('empty');
    const two = { ...FILE, items: [{}, {}] } as never;
    expect(jgrantsState(two, { state: 'ready' }, 0)).toMatchObject({ kind: 'none-open', total: 2 });
    expect(jgrantsState(two, { state: 'ready' }, 1).kind).toBe('ok');
  });

  it('まだ無いのか、読めなかったのかは、わけ（kind）で分ける。わけの一言の言い回しには、よらない', () => {
    // 一言が「見つかりませんでした」でも、kind が failed なら読めなかった。一言が何であれ、absent なら、まだ無い
    expect(jgrantsState(FILE, { state: 'missing', file: { path: PATH, kind: 'failed', reason: 'データが見つかりませんでした' } }, 0)).toMatchObject({ absent: false });
    expect(jgrantsState(FILE, { state: 'missing', file: { path: PATH, kind: 'absent', reason: 'サーバーにつながりませんでした' } }, 0)).toMatchObject({ absent: true });
  });
});
