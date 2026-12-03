import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewId } from '../content.ts';
import { newAppRecord } from '../lib/apply.ts';
import { cleanProfile, PRESETS } from '../lib/profile.ts';
import type { WatchState } from '../lib/watch.ts';
import { fakeStorage, makeModel } from '../test/fixtures.ts';
import { AppStore, type Env } from './store.ts';

const env: Env = {
  readHash: () => 'me',
  writeHash: (_v: ViewId) => undefined,
  isOverlay: () => false,
  now: () => new Date('2026-12-03T01:00:00.000Z')
};

describe('ファイルから読み込んだ中身で置きかえる（restore）', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('保存して、画面の状態もすぐ変わる（読み込み直さない）', () => {
    const store = new AppStore(makeModel(), env);
    let changes = 0;
    store.subscribe(() => changes++);
    const pf = cleanProfile(PRESETS.biz);
    const apps = { 'jizoku-p': { ...newAppRecord(), step: 2, q1: '豆を売る' } };
    const watch: WatchState = { matters: [], conds: [], deadlines: [{ key: 'prog:jizoku-p', title: '持続化', date: '2026-12-15' }], follow: ['social'], seen: '2026-12-01T00:00:00.000Z' };
    store.restore({ pf, apps, watch });
    const st = store.getState();
    expect(st.pf).toEqual(pf);
    expect(st.apps).toEqual(apps);
    expect(st.watch).toEqual(watch);
    expect(changes).toBeGreaterThan(0);
    expect(JSON.parse(ls.getItem('yukue.profile') ?? 'null')).toEqual(pf);
    expect(JSON.parse(ls.getItem('yukue.apps') ?? 'null')).toEqual(apps);
    expect(JSON.parse(ls.getItem('yukue.watch') ?? 'null')).toEqual(watch);
    // 読み込み直しても、同じ中身
    const again = new AppStore(makeModel(), env).getState();
    expect(again.pf).toEqual(pf);
    expect(again.apps).toEqual(apps);
    expect(again.watch.deadlines).toEqual(watch.deadlines);
  });
});
