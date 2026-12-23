import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildModel } from './model.ts';
import {
  BOOT_LIMITS,
  cleanRun,
  DATA_FILES,
  DataLoadError,
  fetchJsonWithin,
  fetchOptional,
  fileStatus,
  landFile,
  LARGE_LIMITS,
  LOAD_TEXT,
  loadData,
  LoadError,
  OPTIONAL_GRACE_MS,
  QUIET_MS,
  readOptional,
  tracked,
  waitFile,
  whenDataQuiet,
  type Landing
} from './load.ts';

/**
 * 読み込みは、決まった時間のうちに終わる（止まった通信で、画面が「読み込んでいます」のまま固まらない）。
 * 時計は vitest のにせの時計で進める
 */

const repo = (p: string): string => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const real = (path: string): string => readFileSync(repo(`data/${path}`), 'utf8');

const enc = new TextEncoder();
const json = (body: string): Response => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });

/** 答えないサーバー（止められたら、本物の fetch と同じく AbortError で終わる） */
const silent = (init?: RequestInit): Promise<Response> =>
  new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });

/** 中身を少しずつ返す。chunks を gap ミリ秒おきに送り、then が stall なら、そのあと何も送らない */
function trickle(chunks: string[], gap: number, then: 'end' | 'stall' = 'end'): Response {
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(ctl) {
      if (i >= chunks.length) {
        if (then === 'end') ctl.close();
        else await new Promise(() => undefined);
        return;
      }
      if (i > 0) await new Promise(r => setTimeout(r, gap));
      ctl.enqueue(enc.encode(chunks[i++]));
    }
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
}

/** 結果が出るまで時計を進める（出なければ、そのことが分かるように undefined） */
async function settle<T>(p: Promise<T>, ms: number): Promise<{ value?: T; error?: unknown; done: boolean }> {
  const out: { value?: T; error?: unknown; done: boolean } = { done: false };
  p.then(
    v => Object.assign(out, { value: v, done: true }),
    e => Object.assign(out, { error: e, done: true })
  );
  await vi.advanceTimersByTimeAsync(ms);
  return out;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('1つのファイルを、決まった時間のうちに読む（fetchJsonWithin）', () => {
  it('待つ長さ：起動のときは45秒まで、大きなファイルは120秒まで。止まった通信は、どちらも15秒で切る', () => {
    expect(BOOT_LIMITS).toEqual({ answer: 15_000, silence: 15_000, total: 45_000 });
    expect(LARGE_LIMITS).toEqual({ answer: 15_000, silence: 15_000, total: 120_000 });
  });

  it('答えないサーバーは、answer の長さで「時間内に届きませんでした」', async () => {
    const r = await settle(fetchJsonWithin('calendar.json', BOOT_LIMITS, undefined, (_u, init) => silent(init)), 14_999);
    expect(r.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(r.done).toBe(true));
    expect(r.error).toBeInstanceOf(LoadError);
    expect(r.error).toMatchObject({ kind: 'failed', message: LOAD_TEXT.slow });
  });

  it('途中で止まった中身は、何も届かなくなってから silence の長さで切る', async () => {
    const f = vi.fn(async () => trickle(['{"a":', '1'], 1000, 'stall'));
    const r = await settle(fetchJsonWithin('rs/payees.json', LARGE_LIMITS, undefined, f), 1000 + 14_999);
    expect(r.done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await vi.waitFor(() => expect(r.done).toBe(true));
    expect(r.error).toMatchObject({ kind: 'failed', message: LOAD_TEXT.slow });
  });

  it('遅くても少しずつ届いていれば、切らずに読み切る', async () => {
    const f = vi.fn(async () => trickle(['{"items":', '[1,', '2,', '3]}'], 10_000));
    const r = await settle(fetchJsonWithin('rs/payees.json', LARGE_LIMITS, undefined, f), 40_000);
    expect(r).toMatchObject({ done: true, value: { items: [1, 2, 3] } });
  });

  it('届き続けても、total を過ぎたら切る', async () => {
    const chunks = ['['].concat(Array.from({ length: 20 }, (_, i) => `${i},`));
    const f = vi.fn(async () => trickle(chunks, 10_000, 'stall'));
    const r = await settle(fetchJsonWithin('updates/latest.json', BOOT_LIMITS, undefined, f), 45_001);
    expect(r).toMatchObject({ done: true, error: { kind: 'failed', message: LOAD_TEXT.slow } });
  });

  it('外から止めたときは、止めたこと（AbortError）をそのまま返す（失敗とは言わない）', async () => {
    const ctl = new AbortController();
    const p = fetchJsonWithin('budget/current.json', BOOT_LIMITS, ctl.signal, (_u, init) => silent(init));
    const r = settle(p, 10);
    ctl.abort();
    const out = await r;
    expect(out.done).toBe(true);
    expect(out.error).not.toBeInstanceOf(LoadError);
    expect((out.error as Error).name).toBe('AbortError');
  });

  it('読めなかったもの（置かれていない・ページが返った・断られた・つながらない）と、こわれたものを分け、わけの文には応答の番号や機械の言葉を入れない', async () => {
    // 置かれていない（404）・データの代わりにページが返った、も、見に来た人には「読み込めなかった」（もう一度読み込める）
    const cases: [Response | Error, string][] = [
      [new Response('nf', { status: 404 }), 'failed'],
      [new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }), 'failed'],
      [new Response('busy', { status: 503 }), 'failed'],
      [new TypeError('Failed to fetch'), 'failed'],
      [json('{"a":'), 'shape']
    ];
    for (const [res, kind] of cases) {
      const f = vi.fn(async () => {
        if (res instanceof Error) throw res;
        return res;
      });
      const e = await fetchJsonWithin('briefing.json', BOOT_LIMITS, undefined, f).catch((x: unknown) => x);
      expect(e, kind).toBeInstanceOf(LoadError);
      expect((e as LoadError).kind).toBe(kind);
      expect((e as LoadError).message).not.toMatch(/\d|JSON|HTTP|json/);
    }
  });
});

describe('起動のときの読み込み（loadData）', () => {
  const required: Record<string, string> = {
    [DATA_FILES.budget]: real(DATA_FILES.budget),
    [DATA_FILES.updates]: real(DATA_FILES.updates),
    [DATA_FILES.programs]: real(DATA_FILES.programs)
  };
  /** path ごとの返し方。書いていないものは、本物のファイル（必須のもの）か 404。{ after, res } は after ミリ秒たってから答える */
  const server =
    (special: Record<string, 'silent' | Response | { after: number; res: Response }>) =>
    (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const path = String(url).replace(/^.*\/data\//, '');
      const s = special[path];
      if (s === 'silent') return silent(init);
      if (s instanceof Response) return Promise.resolve(s.clone());
      if (s) {
        const late = s;
        return new Promise((ok, ng) => {
          const t = setTimeout(() => ok(late.res.clone()), late.after);
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(t);
            ng(new DOMException('aborted', 'AbortError'));
          });
        });
      }
      const body = required[path];
      return Promise.resolve(body ? json(body) : new Response('nf', { status: 404 }));
    };
  /** テストのあいだに始めた読み込みを、終わりに止める（ほかのテストの「読んでいる途中」に数えないように） */
  let stop = new AbortController();
  beforeEach(() => (stop = new AbortController()));
  afterEach(() => stop.abort());

  it('任意のファイル（締切と予定）が答えなくても、必須の3つがそろったら、少し待って画面を出す。答えないものは「まだ届いていない」', async () => {
    const r = await settle(loadData(stop.signal, { fetcher: server({ [DATA_FILES.calendar]: 'silent' }) }), OPTIONAL_GRACE_MS + 50);
    expect(r.done).toBe(true);
    expect(r.error).toBeUndefined();
    const data = r.value!;
    expect(data.budget.use.length).toBeGreaterThan(0);
    expect(data.calendar).toEqual([]);
    // 読めなかったとは言わない（まだ待っている）
    expect(data.waiting).toEqual([DATA_FILES.calendar]);
    expect(data.missing.find(m => m.path === DATA_FILES.calendar)).toBeUndefined();
    expect(fileStatus(data, 'calendar')).toEqual({ state: 'waiting' });
    // 置かれていないもの（404）も、読めなかったもの（failed）。案件のファイルも同じ（「まだ無い」と黙って、動きから組み立てない）
    expect(data.missing.find(m => m.path === DATA_FILES.briefing)).toEqual({ path: DATA_FILES.briefing, kind: 'failed', reason: LOAD_TEXT.refused });
    expect(data.missing.find(m => m.path === DATA_FILES.matters)).toEqual({ path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.refused });
    expect(fileStatus(data, 'matters').state).toBe('missing');
    expect(buildModel(data).matters).toEqual([]);
  });

  it('3秒おくれて届いたファイルは、画面を出したあとで onLate で届き、データに入る（それまでは「まだ届いていない」）', async () => {
    const matters = real(DATA_FILES.matters);
    const late: Landing[] = [];
    const r = await settle(
      loadData(stop.signal, { fetcher: server({ [DATA_FILES.matters]: { after: 3000, res: json(matters) } }), onLate: l => late.push(l) }),
      OPTIONAL_GRACE_MS + 50
    );
    const data = r.value!;
    expect(data.waiting).toEqual([DATA_FILES.matters]);
    // 待っているあいだは、動きから案件を組み立てない（代わりの、名前のちがう案件を見せない）
    const before = buildModel(data);
    expect(before.matters).toEqual([]);
    expect(late).toEqual([]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(late.map(l => [l.key, l.ok])).toEqual([['matters', true]]);
    const after = landFile(data, late[0]!);
    expect(after.waiting).toEqual([]);
    expect(after.missing.some(m => m.path === DATA_FILES.matters)).toBe(false);
    expect(after.matters.items.length).toBeGreaterThan(0);
    const model = buildModel(after, before);
    expect(model.matters.length).toBe(after.matters.items.length);
    expect(model.mattersFromFile).toBe(true);
    // 予算と動きから作った部品は、前のものをそのまま使う（図や一覧を、同じ中身で描き直させない）
    expect(model.root).toBe(before.root);
    expect(model.updates).toBe(before.updates);
  });

  it('答えないままのファイルは、その長さ（answer）で「読めなかった」として届く。読み直して読めれば入る', async () => {
    const late: Landing[] = [];
    const r = await settle(loadData(stop.signal, { fetcher: server({ [DATA_FILES.matters]: 'silent' }), onLate: l => late.push(l) }), OPTIONAL_GRACE_MS + 50);
    const data = r.value!;
    await vi.advanceTimersByTimeAsync(BOOT_LIMITS.answer - OPTIONAL_GRACE_MS - 100);
    expect(late).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(late).toEqual([{ key: 'matters', ok: false, kind: 'failed', reason: LOAD_TEXT.slow }]);
    const failed = landFile(data, late[0]!);
    expect(fileStatus(failed, 'matters')).toEqual({ state: 'missing', file: { path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.slow } });
    // 読めなかったときも、動きから案件を組み立てない（「いまのデータには見当たりません」と言わないように）
    expect(buildModel(failed).matters).toEqual([]);
    // 「もう一度読み込む」：そのファイルだけを、待っている状態にもどして読み直す
    const again = waitFile(failed, 'matters');
    expect(fileStatus(again, 'matters')).toEqual({ state: 'waiting' });
    const l = await readOptional('matters', stop.signal, server({}) as typeof fetch);
    // 置かれていない（404）ときも、読めなかったとして出す（動きから組み立てた案件を、代わりに見せない。もう一度読み込める）
    expect(l).toEqual({ key: 'matters', ok: false, kind: 'failed', reason: LOAD_TEXT.refused });
    const absent = landFile(again, l);
    expect(fileStatus(absent, 'matters')).toEqual({ state: 'missing', file: { path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.refused } });
    expect(buildModel(absent).matters).toEqual([]);
  });

  it('おくれて失敗したファイル（サーバーの断り）は、失敗として届く。ほかの読めたものは、そのまま', async () => {
    const late: Landing[] = [];
    const r = await settle(
      loadData(stop.signal, {
        fetcher: server({
          [DATA_FILES.calendar]: { after: 2500, res: new Response('busy', { status: 503 }) },
          [DATA_FILES.briefing]: json(real(DATA_FILES.briefing))
        }),
        onLate: l => late.push(l)
      }),
      OPTIONAL_GRACE_MS + 50
    );
    const data = r.value!;
    expect(data.briefing).not.toBeNull();
    expect(data.waiting).toEqual([DATA_FILES.calendar]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(late).toEqual([{ key: 'calendar', ok: false, kind: 'failed', reason: LOAD_TEXT.refused }]);
    const after = landFile(data, late[0]!);
    expect(after.briefing).toBe(data.briefing);
    expect(after.missing.find(m => m.path === DATA_FILES.calendar)).toEqual({ path: DATA_FILES.calendar, kind: 'failed', reason: LOAD_TEXT.refused });
  });

  it('外から止めたら、まだ届いていないものも止まり、onLate は呼ばない', async () => {
    const late: Landing[] = [];
    const ctl = new AbortController();
    const r = await settle(loadData(ctl.signal, { fetcher: server({ [DATA_FILES.jgrants]: 'silent' }), onLate: l => late.push(l) }), OPTIONAL_GRACE_MS + 50);
    expect(r.value!.waiting).toEqual([DATA_FILES.jgrants]);
    ctl.abort();
    await vi.advanceTimersByTimeAsync(BOOT_LIMITS.total);
    expect(late).toEqual([]);
  });

  it('必須のファイルが答えないときは、answer の長さで「読み込めませんでした」になる（もう一度読み込む、が出る）', async () => {
    const r = await settle(loadData(undefined, { fetcher: server({ [DATA_FILES.updates]: 'silent' }) }), BOOT_LIMITS.answer + 10);
    expect(r.done).toBe(true);
    expect(r.error).toBeInstanceOf(DataLoadError);
    expect((r.error as DataLoadError).failures).toEqual([{ path: DATA_FILES.updates, kind: 'failed', reason: LOAD_TEXT.slow }]);
  });

  it('必須のファイルがないときは failed、こわれているときは shape で、読めなかったものをすべて知らせる', async () => {
    const r = await settle(
      loadData(undefined, { fetcher: server({ [DATA_FILES.budget]: new Response('nf', { status: 404 }), [DATA_FILES.programs]: json('{"items": [') }) }),
      10
    );
    expect((r.error as DataLoadError).failures.map(f => [f.path, f.kind])).toEqual([
      [DATA_FILES.budget, 'failed'],
      [DATA_FILES.programs, 'shape']
    ]);
  });
});

describe('データの読み込みが落ち着くのを待つ（書体を、データのあとに読むため）', () => {
  it('読んでいる途中のものがなくなって QUIET_MS たってから解決する。途中で次の読み込みが始まれば、待ち直す', async () => {
    let finish1 = (): void => undefined;
    let finish2 = (): void => undefined;
    const a = tracked(() => new Promise<void>(r => (finish1 = r)));
    let quiet = false;
    void whenDataQuiet().then(() => (quiet = true));
    await vi.advanceTimersByTimeAsync(QUIET_MS * 3);
    expect(quiet).toBe(false);
    finish1();
    await a;
    await vi.advanceTimersByTimeAsync(QUIET_MS - 100);
    // すき間のあいだに、次の読み込みが始まった
    const b = tracked(() => new Promise<void>(r => (finish2 = r)));
    await vi.advanceTimersByTimeAsync(QUIET_MS * 2);
    expect(quiet).toBe(false);
    finish2();
    await b;
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
    expect(quiet).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(quiet).toBe(true);
  });

  it('失敗した読み込みも、終われば数から外す', async () => {
    await expect(tracked(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    let quiet = false;
    void whenDataQuiet().then(() => (quiet = true));
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(quiet).toBe(true);
  });
});

describe('大きなデータの記録の、手で取り込むことと、手元の件数', () => {
  it('refresh（manual）と held（件数として読めるものだけ）を残す。古い記録（どちらもない）も読める', () => {
    const run = cleanRun({
      sources: [
        { id: 'rs', name: '行政事業レビュー', kind: 'file', ok: true, fetched: 5826, refresh: 'manual', held: { projects: 5826, payees: 19632 } },
        { id: 'catalog', name: '目録', kind: 'api', ok: true, fetched: 18832, held: { datasets: 18832, projects: -1, payees: 1.5 } },
        { id: 'old', name: '古い記録', kind: 'file', ok: false, refresh: 'auto', held: { projects: '5826' } }
      ]
    });
    expect(run?.sources.map(s => [s.id, s.refresh, s.held])).toEqual([
      ['rs', 'manual', { projects: 5826, payees: 19632 }],
      ['catalog', undefined, { datasets: 18832 }],
      ['old', undefined, undefined]
    ]);
  });

  it('実際の記録（runs/datasets.json）：行政事業レビューは手で取り込み、事業と支出先の法人の数を持つ。目録はデータセットの数を持つ', () => {
    const run = cleanRun(JSON.parse(real('runs/datasets.json')));
    const rs = run?.sources.find(s => s.id === 'rs');
    const cat = run?.sources.find(s => s.id === 'catalog');
    expect(rs?.refresh).toBe('manual');
    expect(rs?.held?.projects).toBeGreaterThan(0);
    expect(rs?.held?.payees).toBeGreaterThan(0);
    expect(cat?.held?.datasets).toBeGreaterThan(0);
  });
});

describe('必須でないファイルを1つ読む（fetchOptional。「もう一度読み込む」も同じ）', () => {
  const FILE = { generatedAt: '2026-12-03T00:00:00Z', items: [] };
  const res = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' }, ...init });

  it('Jグランツの一覧：読めたら中身。読めなければ、わけ（kind）と、番号や機械の言葉のない一言', async () => {
    const ok = await fetchOptional('jgrants', undefined, async () => res(JSON.stringify(FILE)));
    expect(ok.items).toEqual([]);
    const cases: [() => Promise<Response>, string, string][] = [
      [async () => res('', { status: 404 }), 'failed', LOAD_TEXT.refused],
      [async () => res('', { status: 503 }), 'failed', LOAD_TEXT.refused],
      [async () => res('<html>', { headers: { 'content-type': 'text/html' } }), 'failed', LOAD_TEXT.refused],
      [async () => res('{'), 'shape', LOAD_TEXT.broken],
      [async () => res('[]'), 'shape', LOAD_TEXT.shape],
      [
        async () => {
          throw new TypeError('offline');
        },
        'failed',
        LOAD_TEXT.offline
      ]
    ];
    for (const [f, kind, message] of cases) {
      const e = await fetchOptional('jgrants', undefined, f).catch((x: unknown) => x);
      expect(e, kind).toBeInstanceOf(LoadError);
      expect(e).toMatchObject({ kind, message });
      expect((e as Error).message).not.toMatch(/\d|JSON|HTTP|API/);
    }
  });

  it('読み直しも、答えないサーバーでは answer の長さで「時間内に届きませんでした」（ボタンが「読み込んでいます」のまま固まらない）', async () => {
    const r = await settle(readOptional('jgrants', undefined, (_u, init) => silent(init)), BOOT_LIMITS.answer - 1);
    expect(r.done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await vi.waitFor(() => expect(r.done).toBe(true));
    expect(r.value).toEqual({ key: 'jgrants', ok: false, kind: 'failed', reason: LOAD_TEXT.slow });
  });

  it('政策の動きと補助金を集めた記録（runs/latest.json）も同じ決まりで読む', async () => {
    const run = await fetchOptional('run', undefined, async () => res(real(DATA_FILES.run)));
    expect(run.sources.length).toBeGreaterThan(0);
    await expect(fetchOptional('run', undefined, async () => res('', { status: 404 }))).rejects.toMatchObject({ kind: 'failed', message: LOAD_TEXT.refused });
    await expect(fetchOptional('run', undefined, async () => res('{"sources": 1}'))).rejects.toMatchObject({ kind: 'shape' });
  });
});
