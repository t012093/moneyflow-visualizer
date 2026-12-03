import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import lazyFiles from './lazy-files.json';
import { LazyLoadError } from './lazy.ts';
import { DATA_FILES } from './load.ts';
import { DATASETS_RUN_PATH, loadDatasetsRun, reloadLatestRun, resetDatasetsRun } from './runs.ts';

const run = {
  startedAt: '2026-12-02T20:33:08.090Z',
  finishedAt: '2026-12-02T20:33:40.822Z',
  sources: [
    { id: 'rs', name: '行政事業レビュー', kind: 'file', url: 'https://rssystem.go.jp/download-csv', ok: true, fetched: 5826, added: 0, ms: 1, lastOk: '2026-12-02T20:33:08.090Z' },
    { name: 42 }
  ],
  totals: { fetched: 5826, added: 0, items: 5826 }
};

function serve(res: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(async () => res());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => resetDatasetsRun());
afterEach(() => vi.unstubAllGlobals());

describe('大きなデータを集めた記録（runs/datasets.json）', () => {
  it('配る一覧（lazy-files.json）に入っている', () => {
    expect(lazyFiles.files).toContain(DATASETS_RUN_PATH);
  });

  it('形の合う情報源だけを残して読み、2回目は通信しない', async () => {
    const f = serve(() => new Response(JSON.stringify(run), { status: 200, headers: { 'content-type': 'application/json' } }));
    const a = await loadDatasetsRun();
    expect(a.sources.map(s => s.id)).toEqual(['rs']);
    expect(a.sources[0]?.kind).toBe('file');
    expect(a.finishedAt).toBe(run.finishedAt);
    await loadDatasetsRun();
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0])).toContain('data/runs/datasets.json');
  });

  it('ファイルがない（404、または HTML が返る）ときは absent', async () => {
    serve(() => new Response('nf', { status: 404 }));
    await expect(loadDatasetsRun()).rejects.toMatchObject({ kind: 'absent' });
    serve(() => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    await expect(loadDatasetsRun()).rejects.toMatchObject({ kind: 'absent' });
  });

  it('通信の失敗は failed、形のちがうものは shape。失敗は覚えず、次はもう一度読む', async () => {
    serve(() => Promise.reject(new TypeError('offline')));
    const e = await loadDatasetsRun().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LazyLoadError);
    expect((e as LazyLoadError).kind).toBe('failed');
    serve(() => new Response('{"sources":1}', { status: 200, headers: { 'content-type': 'application/json' } }));
    await expect(loadDatasetsRun()).rejects.toMatchObject({ kind: 'shape' });
    serve(() => new Response('{', { status: 200, headers: { 'content-type': 'application/json' } }));
    await expect(loadDatasetsRun()).rejects.toMatchObject({ kind: 'shape' });
    serve(() => new Response('x', { status: 500 }));
    await expect(loadDatasetsRun()).rejects.toMatchObject({ kind: 'failed' });
    serve(() => new Response(JSON.stringify(run), { status: 200, headers: { 'content-type': 'application/json' } }));
    await expect(loadDatasetsRun()).resolves.toMatchObject({ totals: { fetched: 5826 } });
  });
});

describe('政策の動きと補助金を集めた記録の読み直し（runs/latest.json）', () => {
  it('起動のときと同じファイルを読み直し、読めたものは覚える', async () => {
    const f = serve(() => new Response(JSON.stringify(run), { status: 200, headers: { 'content-type': 'application/json' } }));
    const a = await reloadLatestRun();
    expect(a.sources.map(s => s.id)).toEqual(['rs']);
    await reloadLatestRun();
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0])).toContain(`data/${DATA_FILES.run}`);
  });

  it('ないときは absent、つながらないときは failed で、失敗は覚えない', async () => {
    serve(() => new Response('nf', { status: 404 }));
    await expect(reloadLatestRun()).rejects.toMatchObject({ kind: 'absent' });
    serve(() => Promise.reject(new TypeError('offline')));
    await expect(reloadLatestRun()).rejects.toMatchObject({ kind: 'failed' });
    serve(() => new Response(JSON.stringify(run), { status: 200, headers: { 'content-type': 'application/json' } }));
    await expect(reloadLatestRun()).resolves.toMatchObject({ totals: { items: 5826 } });
  });
});
