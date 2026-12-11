import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import lazyFiles from './lazy-files.json';
import { LazyLoadError } from './lazy.ts';
import { DATA_FILES, landFile, readOptional, waitFile } from './load.ts';
import { DATASETS_RUN_PATH, latestRecord, listedCount, loadDatasetsRun, resetDatasetsRun } from './runs.ts';
import { appData } from '../test/fixtures.ts';
import type { SourceStatus } from '../types.ts';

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

  it('ファイルがない（404、または HTML が返る）ときも、読めなかった（failed。もう一度ためせる）', async () => {
    serve(() => new Response('nf', { status: 404 }));
    await expect(loadDatasetsRun()).rejects.toMatchObject({ kind: 'failed' });
    serve(() => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    await expect(loadDatasetsRun()).rejects.toMatchObject({ kind: 'failed' });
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
  it('起動のときと同じファイルを、ほかの必須でないファイルと同じ道で読み直し、読めたものは記録に入る', async () => {
    const f = serve(() => new Response(JSON.stringify(run), { status: 200, headers: { 'content-type': 'application/json' } }));
    const retry = vi.fn();
    const failed = landFile(appData(), { key: 'run', ok: false, kind: 'failed', reason: '' });
    expect(latestRecord(failed, retry)).toMatchObject({ state: 'failed', report: null, retry });
    // 「もう一度読み込む」のあいだは、読み込み中（読めなかったことは、いったん外す）
    expect(latestRecord(waitFile(failed, 'run'), retry)).toMatchObject({ state: 'loading', report: null });
    const l = await readOptional('run');
    expect(String(f.mock.calls[0])).toContain(`data/${DATA_FILES.run}`);
    const rec = latestRecord(landFile(waitFile(failed, 'run'), l), retry);
    expect(rec.state).toBe('ready');
    expect(rec.report?.sources.map(s => s.id)).toEqual(['rs']);
  });

  it('ないときも、つながらないときも failed（どちらも、もう一度ためせる）', async () => {
    const retry = vi.fn();
    serve(() => new Response('nf', { status: 404 }));
    const absent = await readOptional('run');
    expect(absent).toMatchObject({ ok: false, kind: 'failed' });
    expect(latestRecord(landFile(appData(), absent), retry)).toMatchObject({ state: 'failed', retry });
    serve(() => Promise.reject(new TypeError('offline')));
    const failed = await readOptional('run');
    expect(failed).toMatchObject({ ok: false, kind: 'failed' });
    expect(latestRecord(landFile(appData(), failed), retry)).toMatchObject({ state: 'failed', retry });
    serve(() => new Response(JSON.stringify(run), { status: 200, headers: { 'content-type': 'application/json' } }));
    await expect(readOptional('run')).resolves.toMatchObject({ ok: true, value: { totals: { items: 5826 } } });
  });
});

describe('大きなデータの記録の表の「掲載中」（listedCount）', () => {
  const base: SourceStatus = { id: 'rs', name: '行政事業レビュー', kind: 'file', url: '', ok: true, fetched: 5826, added: 0, ms: 1 };
  it('手元の件数（held）があれば、直近の取り込みが失敗していても、その数（札と同じ数）', () => {
    const failed = { ...base, ok: false, fetched: 0, error: 'x', failures: 3, refresh: 'manual' as const, held: { projects: 5826, payees: 19632 } };
    expect(listedCount(failed)).toBe(5826);
    expect(listedCount({ ...base, held: { projects: 100 } })).toBe(100);
    expect(listedCount({ ...base, id: 'catalog', ok: false, fetched: 0, held: { datasets: 18832 } })).toBe(18832);
  });
  it('held の無い古い記録は、取れた回の件数。失敗した回は分からない（null）', () => {
    expect(listedCount(base)).toBe(5826);
    expect(listedCount({ ...base, id: 'other', fetched: 12 })).toBe(12);
    expect(listedCount({ ...base, ok: false })).toBeNull();
  });
  it('held はあるが、数として読める件数が無ければ、取れた数をあてにしない（null）', () => {
    expect(listedCount({ ...base, held: { payees: 3 } })).toBeNull();
  });
});
