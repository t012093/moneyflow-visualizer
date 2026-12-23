import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LazyLoadError,
  cleanCatalog,
  cleanRsDetail,
  cleanRsIndex,
  cleanRsPayees,
  loadCatalog,
  loadRsIndex,
  loadRsProject,
  loadRsProjects,
  resetLazyCache,
  shardName
} from './lazy.ts';

const lite = (id: string, n = '事業' + id) => ({ id, n, m: 'm01', c: 'その他の事項経費', b: 100, g: 100, e: 90, r: 90, q: 110 });
/** 読める形の一覧（シートの年度と合計のあるもの） */
const ix = (projects: unknown[], more: Record<string, unknown> = {}) => ({ sheetYear: 2026, shardSize: 2, totals: { projects: projects.length, general: 300, special: 0, exec: 270 }, projects, ...more });
const project = (id: string) => ({ id, name: '事業' + id, ministry: '内閣官房', cats: ['その他の事項経費'], years: [], payees: [] });

/** data/ 以下のパスごとに、返す中身を決める。無いパスは 404 */
function serve(files: Record<string, unknown>) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (url: string) => {
    const path = String(url).replace(/^.*\/data\//, '');
    calls.push(path);
    if (!(path in files)) return new Response('not found', { status: 404 });
    const body = files[path];
    if (typeof body === 'string') return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

beforeEach(() => resetLazyCache());
afterEach(() => vi.unstubAllGlobals());

describe('事業の一覧（index.json）の形の確認', () => {
  it('並び順が場所を決めるので、形のおかしい項目も場所は空けておく', () => {
    const got = cleanRsIndex(ix([lite('000001'), { id: 3 }, lite('000003')]));
    expect(got?.projects.map(p => p.id)).toEqual(['000001', '', '000003']);
    expect(got?.totals.projects).toBe(3);
    expect(got?.sheetYear).toBe(2026);
  });

  it('shardSize がない・0 のときは、読めないものとして扱う', () => {
    expect(cleanRsIndex({ projects: [] })).toBeNull();
    expect(cleanRsIndex({ shardSize: 0, projects: [] })).toBeNull();
    expect(cleanRsIndex([])).toBeNull();
  });

  it('府省と分野は、形の合うものだけを残す', () => {
    const got = cleanRsIndex(
      ix([lite('000001')], {
        shardSize: 100,
        ministries: [{ id: 'm01', name: '内閣官房', projects: 52, general: 1, special: 2, exec: 3 }, { id: 'm02' }],
        categories: [{ name: '医療給付費', budget: 10, projects: 2, by: { m24: 9, m09: 'x' } }, { budget: 1 }]
      })
    );
    expect(got?.ministries).toHaveLength(1);
    expect(got?.categories).toEqual([{ name: '医療給付費', budget: 10, projects: 2, by: { m24: 9 } }]);
  });

  it('事業が1件も読めない・シートの年度がない・合計がないものは、読めないもの（0年度・0円とは出さない）', () => {
    expect(cleanRsIndex({ projects: [], shardSize: 100 })).toBeNull();
    expect(cleanRsIndex(ix([]))).toBeNull();
    expect(cleanRsIndex(ix([{ id: 3 }, { n: 'x' }]))).toBeNull();
    expect(cleanRsIndex(ix([lite('000001')], { sheetYear: undefined }))).toBeNull();
    expect(cleanRsIndex(ix([lite('000001')], { sheetYear: 0 }))).toBeNull();
    expect(cleanRsIndex(ix([lite('000001')], { sheetYear: '2026' }))).toBeNull();
    expect(cleanRsIndex(ix([lite('000001')], { sheetYear: 2026.5 }))).toBeNull();
    expect(cleanRsIndex(ix([lite('000001')], { totals: undefined }))).toBeNull();
    expect(cleanRsIndex(ix([lite('000001')], { totals: {} }))).toBeNull();
    expect(cleanRsIndex(ix([lite('000001')], { totals: { general: 1, special: 2 } }))).toBeNull();
    // 合計の事業の数だけは、なければ一覧の数
    expect(cleanRsIndex(ix([lite('000001')], { totals: { general: 1, special: 2, exec: 3 } }))?.totals).toEqual({ projects: 1, general: 1, special: 2, exec: 3 });
  });

  it('読めない一覧は「形がちがう」として返す（もう一度読み込む、の出る失敗）', async () => {
    serve({ 'rs/index.json': { projects: [], shardSize: 100 } });
    await expect(loadRsIndex()).rejects.toMatchObject({ kind: 'shape' });
  });
});

describe('くわしい中身・支出先・目録の形の確認', () => {
  it('事業：年度ごとの数字と支出先は、形の合うものだけを残す', () => {
    const d = cleanRsDetail({
      items: [
        {
          ...project('000001'),
          years: [[2025, 1, 0, 0, 0, 1, 1, 100, 2], [2026, 1], 'x'],
          payees: [{ name: '株式会社A', corp: '7010001029989', amount: 10, n: 1, direct: false }, { name: 'B' }]
        },
        { name: 'IDなし' }
      ]
    });
    expect(d?.items).toHaveLength(1);
    expect(d?.items[0]?.years).toEqual([[2025, 1, 0, 0, 0, 1, 1, 100, 2]]);
    expect(d?.items[0]?.payees).toEqual([
      { name: '株式会社A', corp: '7010001029989', amount: 10, n: 1, method: null, what: null, role: null, direct: false }
    ]);
  });

  it('支出先と目録', () => {
    expect(cleanRsPayees({ items: [{ id: '7010005013337', n: '全国健康保険協会', a: 5, k: 2, p: ['002304', 7] }, { n: 'IDなし' }] })?.items).toEqual([
      { id: '7010005013337', n: '全国健康保険協会', a: 5, k: 2, p: ['002304'] }
    ]);
    const c = cleanCatalog({ total: 2, orgs: [{ id: 'mhlw', name: '厚生労働省', count: 2 }], items: [{ id: 'a', t: '題', o: 'mhlw', f: ['PDF'], m: '2026-10-01', n: 1 }, {}] });
    expect(c?.items).toHaveLength(1);
    expect(c?.orgs[0]?.name).toBe('厚生労働省');
    expect(cleanRsPayees({})).toBeNull();
    expect(cleanCatalog(null)).toBeNull();
  });
});

describe('読み込み', () => {
  it('同じものは、何度呼んでも通信は1回', async () => {
    const calls = serve({ 'rs/index.json': ix([lite('000001')]) });
    const [a, b] = await Promise.all([loadRsIndex(), loadRsIndex()]);
    expect(a).toBe(b);
    await loadRsIndex();
    expect(calls).toEqual(['rs/index.json']);
  });

  it('事業のくわしい中身は、一覧の並びから場所を決めて読む', async () => {
    const calls = serve({
      'rs/index.json': ix([lite('000001'), lite('000002'), lite('000003')]),
      'rs/detail/000.json': { items: [project('000001'), project('000002')] },
      'rs/detail/001.json': { items: [project('000003')] }
    });
    expect((await loadRsProject('000003'))?.name).toBe('事業000003');
    expect(await loadRsProject('999999')).toBeNull();
    const many = await loadRsProjects(['000001', '000002', '999999']);
    expect(many.map(p => p.id)).toEqual(['000001', '000002']);
    expect(calls).toEqual(['rs/index.json', 'rs/detail/001.json', 'rs/detail/000.json']);
    expect(shardName(7)).toBe('007');
  });

  it('ファイルがないときも、読めなかった（failed。もう一度読み込める）として返す', async () => {
    serve({});
    await expect(loadCatalog()).rejects.toMatchObject({ kind: 'failed' });
    await expect(loadCatalog()).rejects.toBeInstanceOf(LazyLoadError);
  });

  it('ファイルの代わりに HTML が返ってきたときも、読めなかった（failed）として扱う', async () => {
    serve({ 'catalog/datasets.json': '<!doctype html><title>最初のページ</title>' });
    await expect(loadCatalog()).rejects.toMatchObject({ kind: 'failed' });
  });

  it('形がちがうときと、通信の失敗は、別の理由で返す', async () => {
    serve({ 'rs/index.json': { projects: 'x' } });
    await expect(loadRsIndex()).rejects.toMatchObject({ kind: 'shape' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network');
      })
    );
    await expect(loadRsIndex()).rejects.toMatchObject({ kind: 'failed' });
  });

  it('失敗は覚えない（あとで読めるようになったら、読める）', async () => {
    serve({});
    await expect(loadRsIndex()).rejects.toMatchObject({ kind: 'failed' });
    serve({ 'rs/index.json': ix([lite('000001')]) });
    expect((await loadRsIndex()).projects).toHaveLength(1);
  });
});
