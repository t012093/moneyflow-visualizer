import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import type { ServerResponse } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ChatEvent, HealthResponse } from '../../shared/chat.ts';
import type { ModelClient } from '../src/anthropic.ts';
import { FIXED_CHARS } from '../src/chat.ts';
import type { Config } from '../src/config.ts';
import { createApp, sseFrame, waitPhrase } from '../src/http.ts';
import { FIXTURE_DIR, fakeClient, store, testConfig, text, toolUse, type FakeClient, type FakeTurn } from './helpers.ts';

const ORIGIN = 'https://yukue.example';

async function start(opts: { client?: ModelClient | null; config?: Config; now?: () => number } = {}) {
  const lines: string[] = [];
  const app = createApp({
    config: opts.config ?? testConfig({ allowedOrigins: [ORIGIN] }),
    data: store(),
    client: opts.client === undefined ? fakeClient(() => ({ content: [text('答えです。')], stop_reason: 'end_turn' })) : opts.client,
    now: opts.now ?? (() => Date.parse('2026-12-02T03:00:00Z')),
    log: l => lines.push(l)
  });
  await new Promise<void>(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  // 閉じるのは、本番（main.ts）と同じ止め方で。待つのも本番と同じ10秒まで
  return { app, base, lines, close: () => app.stop(10_000) };
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

/** SSE の本文を、イベントの並びにする（event の行と data の行が合っていることも確かめる） */
function parseSse(body: string): ChatEvent[] {
  return body
    .split('\n\n')
    .filter(f => f.trim() && !f.startsWith(':'))
    .map(f => {
      const lines = f.split('\n');
      assert.equal(lines.length, 2, `1件は2行：${f}`);
      const name = lines[0]!.replace(/^event: /, '');
      const ev = JSON.parse(lines[1]!.replace(/^data: /, '')) as ChatEvent;
      assert.equal(ev.type, name);
      return ev;
    });
}

const QUESTION = { messages: [{ role: 'user', text: '防衛費はいくら？' }] };

describe('HTTP', () => {
  let s: Awaited<ReturnType<typeof start>>;
  before(async () => {
    s = await start({
      client: fakeClient((_p, i) =>
        i % 2 === 0
          ? ({ content: [toolUse('t' + i, 'show_flow', { id: 'defense' })], stop_reason: 'tool_use' } as FakeTurn)
          : { content: [text('防衛は9.0兆円です。\n出典：財務省')], stop_reason: 'end_turn' }
      )
    });
  });
  after(() => s.close());

  test('GET /healthz：データの新しさと、任意のデータが読めるか', async () => {
    const res = await fetch(s.base + '/healthz');
    assert.equal(res.status, 200);
    const h = (await res.json()) as HealthResponse;
    assert.equal(h.ok, true);
    assert.equal(h.generatedAt.updates, '2026-11-24T22:38:54.219Z');
    assert.equal(h.generatedAt.rs, '2026-11-25T00:00:00.000Z');
    assert.deepEqual(h.datasets, { matters: true, rs: true, rsPayees: true, catalog: true });
    assert.equal(h.budget, '令和8年度');
    assert.equal(h.chat, true);
  });

  test('GET /healthz：許可した画面からは読める（「AIに聞く」が、AIが答えるかを最初から示すため）。ほかの画面には許可を出さない', async () => {
    const ok = await fetch(s.base + '/healthz', { headers: { origin: ORIGIN } });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(ok.headers.get('access-control-expose-headers'), null);
    assert.equal(((await ok.json()) as HealthResponse).chat, true);
    const other = await fetch(s.base + '/healthz', { headers: { origin: 'https://other.invalid' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
  });

  test('POST /api/chat：SSE で、text・tool・action・sources・done の順に届く', async () => {
    const res = await post(s.base + '/api/chat', QUESTION, { origin: ORIGIN });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^text\/event-stream/);
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const events = parseSse(await res.text());
    assert.deepEqual([...new Set(events.map(e => e.type))], ['tool', 'action', 'text', 'sources', 'done']);
    assert.equal(events.filter(e => e.type === 'text').map(e => (e as { text: string }).text).join(''), '防衛は9.0兆円です。\n出典：財務省');
    const done = events.at(-1) as Extract<ChatEvent, { type: 'done' }>;
    assert.equal(done.stop, 'end');
    assert.equal(done.usage.turns, 2);
    // ログには会話の中身もIPアドレスも書かない
    const log = s.lines.find(l => l.includes('/api/chat'));
    assert.ok(log);
    assert.doesNotMatch(s.lines.join('\n'), /防衛|127\.0\.0\.1/);
    assert.match(log, /"stop":"end"/);
    assert.match(log, /"tools":"show_flow"/);
  });

  test('SSE の1件の書き方', () => {
    assert.equal(sseFrame({ type: 'text', text: 'a\nb' }), 'event: text\ndata: {"type":"text","text":"a\\nb"}\n\n');
  });

  test('CORS：許可した画面からの事前確認には 204、それ以外は 403', async () => {
    const ok = await fetch(s.base + '/api/chat', { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST' } });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(ok.headers.get('access-control-allow-methods') ?? '', /POST/);
    assert.match(ok.headers.get('access-control-allow-headers') ?? '', /Content-Type/);
    const ng = await fetch(s.base + '/api/chat', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    assert.equal(ng.status, 403);
    // 許可していない画面には、読んでよいという見出しを付けない（ブラウザーは事前確認で止め、画面には通信の失敗として見える。docs/server.md）
    assert.equal(ng.headers.get('access-control-allow-origin'), null);
    const post403 = await post(s.base + '/api/chat', QUESTION, { origin: 'https://evil.example' });
    assert.equal(post403.status, 403);
    assert.equal(post403.headers.get('access-control-allow-origin'), null);
    assert.equal(((await post403.json()) as { error: { code: string } }).error.code, 'forbidden_origin');
  });

  test('本文の形・大きさ・種類がちがうときは、SSE を始めずに断る', async () => {
    const bad = await post(s.base + '/api/chat', { messages: [] });
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as { error: { code: string } }).error.code, 'invalid_request');
    const notJson = await post(s.base + '/api/chat', '{"messages":', {});
    assert.equal(notJson.status, 400);
    // 読めない本文を断る文も、そのまま画面に出せる文（形式の名前を入れない）
    const notJsonErr = ((await notJson.json()) as { error: { code: string; message: string } }).error;
    assert.equal(notJsonErr.code, 'invalid_request');
    assert.doesNotMatch(notJsonErr.message, /[A-Za-z]|形/);
    const type = await fetch(s.base + '/api/chat', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(type.status, 415);
    const big = await post(s.base + '/api/chat', { messages: [{ role: 'user', text: 'あ'.repeat(30000) }] });
    assert.equal(big.status, 413);
    const long = await post(s.base + '/api/chat', { messages: [{ role: 'user', text: 'あ'.repeat(2001) }] });
    assert.equal(long.status, 413);
    assert.equal((await fetch(s.base + '/api/chat')).status, 405);
    assert.equal((await fetch(s.base + '/nope')).status, 404);
  });

  test('POST /api/draft：節ごとの下書きを JSON で返す', async () => {
    const d = await start({
      client: fakeClient([{ content: [text(JSON.stringify({ sections: [{ id: 'gaiyo', name: '事業の概要', text: 'コーヒー豆を販売しています。' }] }))], stop_reason: 'end_turn' }])
    });
    try {
      const res = await post(d.base + '/api/draft', { programId: 'jizoku-p', answers: { q1: 'コーヒー豆を販売' } }, { origin: ORIGIN });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { stop: string; sections: { id: string; text: string }[] };
      assert.equal(body.stop, 'end');
      assert.deepEqual(body.sections.map(x => x.id), ['gaiyo', 'torikumi', 'kouka']);
      assert.equal(body.sections[2]!.text, '【要記入：期待できる効果】');
      const nf = await post(d.base + '/api/draft', { programId: 'nope', answers: {} });
      assert.equal(nf.status, 404);
    } finally {
      await d.close();
    }
  });

  test('POST /mcp：SDK のクライアントから、Streamable HTTP で道具を一覧して呼べる', async () => {
    const client = new Client({ name: 'yukue-http-test', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(s.base + '/mcp')));
    try {
      const { tools } = await client.listTools();
      assert.equal(tools.length, 13);
      const r = await client.callTool({ name: 'get_calendar', arguments: { limit: 2 } });
      assert.equal((r.structuredContent as { items: unknown[] }).items.length, 2);
    } finally {
      await client.close();
    }
    const get = await fetch(s.base + '/mcp');
    assert.equal(get.status, 405);
    assert.match(((await get.json()) as { error: { message: string } }).error.message, /POST で呼んでください/);
    // まとめて送る形（バッチ）は受けない（回数の制限をすり抜けられないように）
    const call = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'search', arguments: { query: '予算' } } });
    const batch = await post(s.base + '/mcp', [call(1), call(2)], { accept: 'application/json, text/event-stream' });
    assert.equal(batch.status, 400);
    const bb = (await batch.json()) as { error: { code: number; message: string } };
    assert.equal(bb.error.code, -32600);
    assert.match(bb.error.message, /バッチ/);
    const evil = await post(s.base + '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { origin: 'https://evil.example', accept: 'application/json, text/event-stream' });
    assert.equal(evil.status, 403);
  });

  test('URL として読めない道（//、//a:b など）にも 404 で答える。サーバーは落ちず、そのあとも答えられる', async () => {
    for (const [method, path] of [['GET', '//'], ['GET', '///'], ['GET', '//a:b'], ['GET', '//['], ['HEAD', '//healthz'], ['POST', '//api/chat']] as const) {
      const c = await raw(s.base);
      c.socket.write(`${method} ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
      await until(() => c.ended, `${method} ${path} に答えて閉じる`);
      const [r, ...more] = responses(c.bytes());
      assert.equal(more.length, 0);
      assert.equal(r!.status, 404, `${method} ${path}`);
      if (method !== 'HEAD') assert.equal((JSON.parse(r!.body) as { error: { code: string } }).error.code, 'not_found');
    }
    const h = await fetch(s.base + '/healthz');
    assert.equal(h.status, 200);
  });
});

describe('HTTP：鍵がないとき・使いすぎ', () => {
  test('待ち時間の言い方：分か時間（秒では言わない）', () => {
    assert.equal(waitPhrase(1), '約1分');
    assert.equal(waitPhrase(30), '約1分');
    assert.equal(waitPhrase(61), '約2分');
    assert.equal(waitPhrase(600), '約10分');
    assert.equal(waitPhrase(3599), '約60分');
    assert.equal(waitPhrase(3600), '約1時間');
    assert.equal(waitPhrase(12 * 3600 + 100), '約12時間');
  });

  test('AIの鍵がないときは 503（MCP とデータの道具は使える）', async () => {
    const s = await start({ client: null });
    try {
      const res = await post(s.base + '/api/chat', QUESTION);
      assert.equal(res.status, 503);
      const body = (await res.json()) as { error: { code: string; message: string } };
      assert.equal(body.error.code, 'not_configured');
      assert.match(body.error.message, /鍵/);
      assert.equal((await post(s.base + '/api/draft', { programId: 'jizoku-p', answers: {} })).status, 503);
      const h = (await (await fetch(s.base + '/healthz')).json()) as HealthResponse;
      assert.equal(h.chat, false);
      // 許可した画面からも、鍵がないことが読める
      const fromPage = await fetch(s.base + '/healthz', { headers: { origin: ORIGIN } });
      assert.equal(fromPage.headers.get('access-control-allow-origin'), ORIGIN);
      assert.equal(((await fromPage.json()) as HealthResponse).chat, false);
      const mcp = await post(s.base + '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_calendar', arguments: {} } }, { accept: 'application/json, text/event-stream' });
      assert.equal(mcp.status, 200);
    } finally {
      await s.close();
    }
  });

  test('1人あたりの上限を超えたら 429 と Retry-After', async () => {
    const s = await start({ config: testConfig({ limits: { rate: 2, rateWindowSec: 600 } }) });
    try {
      assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 200);
      assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 200);
      const res = await post(s.base + '/api/chat', QUESTION);
      assert.equal(res.status, 429);
      assert.equal(res.headers.get('retry-after'), '300');
      const err = ((await res.json()) as { error: { code: string; message: string } }).error;
      assert.equal(err.code, 'rate_limited');
      // 待ち時間は分で言う（秒では言わない）
      assert.match(err.message, /約5分待ってから/);
      assert.doesNotMatch(err.message, /秒/);
    } finally {
      await s.close();
    }
  });

  test('全体の1日の上限を超えたら 429（daily_limit）', async () => {
    const s = await start({ config: testConfig({ limits: { daily: 1 } }) });
    try {
      assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 200);
      const res = await post(s.base + '/api/chat', QUESTION);
      assert.equal(res.status, 429);
      assert.ok(Number(res.headers.get('retry-after')) > 0);
      assert.equal(((await res.json()) as { error: { code: string } }).error.code, 'daily_limit');
    } finally {
      await s.close();
    }
  });
});

describe('HTTP：使いすぎの数えは、受け付けたものだけ', () => {
  const answer = () => fakeClient(() => ({ content: [text('答え')], stop_reason: 'end_turn' }));
  const json = (r: Response) => r.json() as Promise<{ error: { code: string; message: string } }>;

  test('AIを呼ぶ前に断ったもの（形・大きさ・種類・画面・制度）は、全体の1日の分も1人あたりの回数も減らさない', async () => {
    const client = answer();
    const s = await start({ client, config: testConfig({ allowedOrigins: [ORIGIN], limits: { daily: 3, rate: 2, clientSharePct: 100 } }) });
    try {
      const refused = [
        await fetch(s.base + '/api/chat', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' }),
        await post(s.base + '/api/chat', '{'),
        await post(s.base + '/api/chat', { messages: [] }),
        await post(s.base + '/api/chat', '[]'),
        await post(s.base + '/api/chat', { messages: [{ role: 'user', text: 'あ'.repeat(2001) }] }),
        await post(s.base + '/api/chat', QUESTION, { origin: 'https://evil.example' }),
        await post(s.base + '/api/draft', { programId: 'nope', answers: {} }),
        await post(s.base + '/api/draft', { programId: '../x' }),
        await post(s.base + '/mcp', '{', { accept: 'application/json, text/event-stream' })
      ];
      assert.deepEqual(refused.map(r => r.status), [415, 400, 400, 400, 413, 403, 404, 400, 400]);
      assert.equal(client.calls.length + client.createCalls.length, 0, 'AIは呼んでいない');
      assert.equal(s.app.daily.used, 0, '1日の分は減っていない');
      assert.equal(s.app.daily.spentUsd, 0);
      // 1人あたりの回数（2回）も、そのまま残っている
      assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 200);
      assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 200);
      assert.equal(s.app.daily.used, 2);
      assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 429);
    } finally {
      await s.close();
    }
  });

  test('すでに上限の人は、本文を読む前に断る（そのときも数えない）', async () => {
    const s = await start({ client: answer(), config: testConfig({ limits: { rate: 1 } }) });
    try {
      assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 200);
      for (let i = 0; i < 3; i++) assert.equal((await post(s.base + '/api/chat', '{')).status, 429);
      assert.equal(s.app.daily.used, 1);
    } finally {
      await s.close();
    }
  });

  test('IPv6 は /64 で1人と数える：同じ /64 のアドレスを変えても、1人あたりの上限は増えない', async () => {
    const client = answer();
    const s = await start({ client, config: { ...testConfig({ limits: { rate: 2, daily: 1000 } }), trustProxy: 1 } });
    try {
      const codes: number[] = [];
      for (let i = 1; i <= 30; i++) {
        const r = await post(s.base + '/api/chat', QUESTION, { 'x-forwarded-for': '2001:db8:0:1::' + i.toString(16) });
        await r.text();
        codes.push(r.status);
      }
      assert.equal(codes.filter(c => c === 200).length, 2);
      assert.equal(client.calls.length, 2);
      assert.equal(s.app.limiter.size, 1);
      // となりの /64 は別の人
      assert.equal((await post(s.base + '/api/chat', QUESTION, { 'x-forwarded-for': '2001:db8:0:2::1' })).status, 200);
    } finally {
      await s.close();
    }
  });

  test('X-Forwarded-For は、中継の数（YUKUE_TRUST_PROXY）を入れたときだけ見る（既定では見ない）', async () => {
    const s = await start({ client: answer(), config: testConfig({ limits: { rate: 1 } }) });
    try {
      assert.equal((await post(s.base + '/api/chat', QUESTION, { 'x-forwarded-for': '198.51.100.1' })).status, 200);
      assert.equal((await post(s.base + '/api/chat', QUESTION, { 'x-forwarded-for': '198.51.100.2' })).status, 429, '書きかえても逃れられない');
    } finally {
      await s.close();
    }
  });

  test('1人が1日に使えるのは全体の一部まで：使い切ると、その人だけ 429 と0時までの秒数', async () => {
    const s = await start({ client: answer(), config: { ...testConfig({ limits: { daily: 100, clientSharePct: 5, rate: 1000 } }), trustProxy: 1 } });
    try {
      // 1つずつ、答えを読み終えてから次を送る（答えている途中の分の額は、終わるまで取っておかれるため）
      const from = async (ip: string) => {
        const r = await post(s.base + '/api/chat', QUESTION, { 'x-forwarded-for': ip });
        return { status: r.status, retry: r.headers.get('retry-after'), body: r.status === 200 ? void (await r.text()) : await json(r) };
      };
      for (let i = 0; i < 5; i++) assert.equal((await from('203.0.113.9')).status, 200, `${i + 1}回目`);
      const over = await from('203.0.113.9');
      assert.equal(over.status, 429);
      assert.equal(over.body?.error.code, 'rate_limited');
      assert.match(over.body?.error.message ?? '', /きょう使える分/);
      // 2026-12-02 12:00（日本時間）から0時まで
      assert.equal(over.retry, String(12 * 3600));
      assert.equal(s.app.daily.used, 5);
      assert.equal((await from('203.0.113.10')).status, 200, 'ほかの人は使える');
    } finally {
      await s.close();
    }
  });

  test('1日の額：AIが返した使った量から数え、全体の額に達したら daily_limit。質問の途中でも、次に呼ぶ前に止める', async () => {
    // 1回目の呼び出しで input 30,000・cacheWrite 10・cacheRead 50・output 20
    // ＝ (30,000×4 + 10×5 + 50×0.2 + 20×20) ÷ 1,000,000 ＝ 0.12046ドル（既定の料金）。
    // 2回目に取っておく額は、読む量 30,080 トークン＋道具の結果で 0.16 + 30,080 × 5 ÷ 1,000,000 ＝ 0.3104ドルより多く、
    // 0.12046 と合わせると、全体の額 0.28ドルに入らない（最初の1回の分 約0.22ドルは入る）
    let i = 0;
    const client: FakeClient = fakeClient(() =>
      i++ === 0 ? { content: [toolUse('a', 'get_calendar', {})], stop_reason: 'tool_use', usage: { input_tokens: 30000 } } : { content: [text('答え')], stop_reason: 'end_turn' }
    );
    const s = await start({ client, config: testConfig({ limits: { dailyBudgetUsd: 0.28, clientSharePct: 100 } }) });
    try {
      const res = await post(s.base + '/api/chat', QUESTION);
      const events = parseSse(await res.text());
      const done = events.at(-1) as Extract<ChatEvent, { type: 'done' }>;
      assert.equal(client.calls.length, 1, '2回目の分が入らないので、2回目は呼ばない');
      assert.equal(done.stop, 'limit');
      assert.match(done.message ?? '', /きょうAIが答えられる量の上限/);
      assert.equal(s.app.daily.spentUsd.toFixed(5), '0.12046');
      assert.equal(s.app.daily.heldUsd, 0, '取っておいた額は残っていない');
      const next = await post(s.base + '/api/chat', QUESTION);
      assert.equal(next.status, 429);
      assert.equal((await json(next)).error.code, 'daily_limit');
      assert.equal(client.calls.length, 1);
      // 下書きも同じ額から数える
      assert.equal((await post(s.base + '/api/draft', { programId: 'jizoku-p', answers: {} })).status, 429);
    } finally {
      await s.close();
    }
  });

  test('鍵がないときは、これまでどおり 503（数えない）', async () => {
    const s = await start({ client: null, config: testConfig({ limits: { daily: 1, rate: 1 } }) });
    try {
      for (let k = 0; k < 3; k++) assert.equal((await post(s.base + '/api/chat', QUESTION)).status, 503);
      assert.equal(s.app.daily.used, 0);
    } finally {
      await s.close();
    }
  });
});

/** にせのクライアントを包み、release() まで答えを流さない（AIが答えているあいだに、ほかの質問が届くまね） */
function held(inner: FakeClient) {
  let release!: () => void;
  const open = new Promise<void>(r => (release = r));
  /** AIを呼んだときに渡された「中断の合図」（呼んだ順）。サーバーがAIを呼んだか・その呼び出しを止めたかを、ここで見る */
  const signals: AbortSignal[] = [];
  const client: ModelClient = {
    stream(p, o) {
      signals.push(o.signal);
      const st = inner.stream(p, o);
      return {
        async *[Symbol.asyncIterator]() {
          await open;
          yield* st;
        },
        finalMessage: () => st.finalMessage()
      };
    },
    async create(p, o) {
      signals.push(o.signal);
      await open;
      return inner.create(p, o);
    }
  };
  return { client, release, inner, signals };
}

/**
 * cond() が真になるまで待つ。「50ミリ秒だけ待つ」のように決まった時間で待たない：
 * 機械が遅いと、その時間のうちに質問が届き切らず、確かめが外れる（CIで実際に起きた）。10秒たってもならなければ、何を待っていたかを言って失敗する
 */
async function until(cond: () => boolean, what: string): Promise<void> {
  const end = Date.now() + 10_000;
  while (!cond()) {
    if (Date.now() > end) assert.fail(`10秒待っても、ならなかった：${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

describe('HTTP：同時にたくさん届いたとき（額を取っておく）', () => {
  /**
   * 最初の呼び出しで取っておく額（既定の料金と、1字1トークンの見込み）：
   * 書く量の上限 8,000トークン × 20ドル ＝ 0.16ドルと、読む量の見込み（指示文と道具の定義の字数 ＋ この質問の JSON 134字）× 5ドル（キャッシュに書く料金）。
   * 道具の説明を書きかえると指示文と道具の定義の字数が変わるので、字数だけはコードから取り、額の計算はここで別に書く
   */
  const R1 = 0.16 + ((FIXED_CHARS + 134) * 5) / 1e6;
  /** 既定の上限で、全体（10ドル）に同時に入る数。1人の分（0.5ドル）に入るのは2件（docs/server.md にも同じ数を書いている） */
  const AT_ONCE_ALL = Math.floor(10 / R1);

  test('1人から同時に20件：取っておいた額がその人の分（0.5ドル）に入る2件だけを受け付け、ほかは少し待つよう 429。使った額は分を超えない', async () => {
    // 1回の呼び出しで読む 8,000（キャッシュなし）・書く 2,000 トークン ＝ 0.032 + 0.04 ＝ 0.072ドル（見込みの中）
    const h = held(fakeClient(() => ({ content: [text('答え')], stop_reason: 'end_turn', usage: { input_tokens: 8000, output_tokens: 2000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } })));
    const s = await start({ client: h.client, config: testConfig({ limits: { rate: 1000 } }) });
    try {
      assert.ok(2 * R1 <= 0.5 && 0.5 < 3 * R1, '指示文や道具の説明の長さが変わって、1人が同時に聞ける数が2件でなくなった（docs/server.md の説明も直す）');
      // 20件すべての返事の頭が届くまで待つ：受け付けた2件は 200 の頭だけが先に届き（中身は release() まで流れない）、断った18件は 429。
      // 決まった時間だけ待つのではなく、届いたことで待つ（遅い機械でも、20件すべてが決まってから確かめる）
      const res = await Promise.all(Array.from({ length: 20 }, () => post(s.base + '/api/chat', QUESTION)));
      // どれも答えを返していないうちに、受け付けたのは2件だけ（2 × R1 ≦ 0.5 < 3 × R1）
      assert.equal(s.app.daily.used, 2);
      assert.equal(s.app.daily.heldUsd.toFixed(6), (2 * R1).toFixed(6));
      assert.equal(s.app.daily.spentUsd, 0);
      h.release();
      const ok = res.filter(r => r.status === 200);
      const busy = res.filter(r => r.status === 429);
      assert.equal(ok.length, 2);
      assert.equal(busy.length, 18);
      for (const r of ok) assert.equal((parseSse(await r.text()).at(-1) as Extract<ChatEvent, { type: 'done' }>).stop, 'end');
      for (const r of busy) {
        const b = (await r.json()) as { error: { code: string; message: string } };
        assert.equal(b.error.code, 'rate_limited');
        assert.equal(b.error.message, 'お使いの回線からの質問に、いま答えているところです。約2分待ってから、もう一度お試しください。');
        // 待つのは、1回の質問の制限時間（90秒）まで
        assert.equal(r.headers.get('retry-after'), '90');
      }
      assert.equal(h.inner.calls.length, 2);
      assert.equal(s.app.daily.spentUsd.toFixed(3), '0.144');
      assert.equal(s.app.daily.heldUsd, 0);
      // 答え終えたら、また受け付ける
      const again = await post(s.base + '/api/chat', QUESTION);
      assert.equal(again.status, 200);
      await again.text();
    } finally {
      // 途中の確かめに失敗しても、止めていた答えを流してから閉じる（流さないと、閉じるのを待ったまま終わらない）
      h.release();
      await s.close();
    }
  });

  test('100人（/64）から3件ずつ同時に：取っておいた額が全体の額（10ドル）に入る分だけを受け付ける。使った額は全体の額を超えない', async () => {
    const h = held(fakeClient(() => ({ content: [text('答え')], stop_reason: 'end_turn', usage: { input_tokens: 8000, output_tokens: 2000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } })));
    const s = await start({ client: h.client, config: { ...testConfig({ limits: { rate: 1000 } }), trustProxy: 1 } });
    try {
      const all: Promise<Response>[] = [];
      for (let a = 0; a < 100; a++) for (let k = 0; k < 3; k++) all.push(post(s.base + '/api/chat', QUESTION, { 'x-forwarded-for': `2001:db8:${a.toString(16)}:1::${k + 1}` }));
      // 300件すべての返事の頭が届くまで待つ（受け付けたものは 200 の頭だけが先に届き、中身は release() まで流れない。断ったものは 429）
      const res = await Promise.all(all);
      // 10 ÷ R1 を切り捨てた数
      assert.equal(s.app.daily.used, AT_ONCE_ALL);
      assert.ok(s.app.daily.heldUsd <= 10);
      assert.equal(s.app.daily.spentUsd, 0);
      h.release();
      const codes = res.map(r => r.status);
      assert.equal(codes.filter(c => c === 200).length, AT_ONCE_ALL);
      assert.equal(codes.filter(c => c === 429).length, 300 - AT_ONCE_ALL);
      await Promise.all(res.map(r => r.text()));
      assert.equal(h.inner.calls.length, AT_ONCE_ALL);
      assert.ok(s.app.daily.spentUsd <= 10, String(s.app.daily.spentUsd));
      assert.equal(s.app.daily.spentUsd.toFixed(3), (AT_ONCE_ALL * 0.072).toFixed(3));
    } finally {
      // 途中の確かめに失敗しても、止めていた答えを流してから閉じる（流さないと、閉じるのを待ったまま終わらない）
      h.release();
      await s.close();
    }
  });

  test('見込みより多く読んだときに超えるのは、同時に動いていた呼び出しの、見込みとの差の分だけ', async () => {
    // 読む量が見込み（1字1トークン：約11,300）より多い 40,000 トークン、書く 8,000 トークン ＝ 0.16 + 0.16 ＝ 0.32ドル
    const usage = { input_tokens: 40000, output_tokens: 8000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const h = held(fakeClient((_p, i) => ({ content: [toolUse('t' + i, 'get_calendar', {})], stop_reason: 'tool_use', usage })));
    const s = await start({ client: h.client, config: testConfig({ limits: { rate: 1000 } }) });
    try {
      // 20件すべての返事の頭が届くまで待つ（受け付けた2件は 200 の頭だけ。中身は release() まで流れない）
      const res = await Promise.all(Array.from({ length: 20 }, () => post(s.base + '/api/chat', QUESTION)));
      assert.equal(s.app.daily.used, 2);
      assert.equal(s.app.daily.spentUsd, 0);
      h.release();
      await Promise.all(res.map(r => r.text()));
      // 呼んだのは2回だけ（2回目の呼び出しの分は入らない）。超えたのは 2 × (0.32 − R1) ドル（約0.2ドル）
      assert.equal(h.inner.calls.length, 2);
      assert.equal(s.app.daily.spentUsd.toFixed(2), '0.64');
      assert.ok(s.app.daily.spentUsd - 0.5 <= 2 * (0.32 - R1) + 1e-9);
    } finally {
      // 途中の確かめに失敗しても、止めていた答えを流してから閉じる（流さないと、閉じるのを待ったまま終わらない）
      h.release();
      await s.close();
    }
  });

  test('答えの途中で切られて使った量が返ってこなかったときは、取っておいた額を使ったことにする', async () => {
    const h = held(fakeClient(() => ({ content: [text('答え')], stop_reason: 'end_turn' })));
    const s = await start({ client: h.client });
    try {
      const ctl = new AbortController();
      const first = await post(s.base + '/api/chat', QUESTION);
      assert.equal(first.status, 200);
      // 2件目：返事の頭（200）が届く＝受け付けられた。サーバーがその質問でAIを呼ぶところまで待つ（答えは release() まで流れない）
      const second = await fetch(s.base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(QUESTION), signal: ctl.signal });
      assert.equal(second.status, 200);
      await until(() => h.signals.length === 2, '2件目の質問でAIを呼ぶ');
      // 答えの途中で回線を切る。サーバーが切れたことに気づいて、AIへの呼び出しを止めるまで待ってから、答えを流す
      ctl.abort();
      await until(() => h.signals[1]!.aborted, '切られた質問の、AIへの呼び出しを止める');
      h.release();
      await first.text();
      // 2件とも数え終える（取っておいた額がなくなる）まで待つ
      await until(() => s.app.daily.heldUsd === 0, '取っておいた額を、使った額に置きかえる');
      // 1件目は答えて、使った量で数えた（0.00086）。2件目は数が返る前に切られたので、取っておいた額のまま
      assert.equal(s.app.daily.spentUsd.toFixed(6), (0.00086 + R1).toFixed(6));
      assert.equal(s.app.daily.heldUsd, 0);
    } finally {
      // 途中の確かめに失敗しても、止めていた答えを流してから閉じる（流さないと、閉じるのを待ったまま終わらない）
      h.release();
      await s.close();
    }
  });

  test('下書き：取っておいた額を、使った量で置きかえる。時間切れで使った量が返ってこなかったときは、取っておいた額のまま', async () => {
    const ok = await start();
    try {
      const r = await post(ok.base + '/api/draft', { programId: 'jizoku-p', answers: {} });
      await r.text();
      assert.equal(ok.app.daily.spentUsd.toFixed(5), '0.00086');
      assert.equal(ok.app.daily.heldUsd, 0);
    } finally {
      await ok.close();
    }
    const never: ModelClient = {
      stream: () => {
        throw new Error('使わない');
      },
      create: (_p, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    };
    const s = await start({ client: never, config: testConfig({ chat: { timeoutMs: 50 } }) });
    try {
      const r = await post(s.base + '/api/draft', { programId: 'jizoku-p', answers: {} });
      assert.equal(r.status, 504);
      await r.text();
      assert.equal(s.app.daily.spentUsd.toFixed(5), '0.16558');
      assert.equal(s.app.daily.heldUsd, 0);
    } finally {
      await s.close();
    }
  });
});

/* ---------- 止めるとき ---------- */

/**
 * 生のつながり（HTTP の決まりどおりの文を、自分で書いて送る相手）。fetch とちがい、自分では時間がたっても閉じない。
 * そのため、このつながりが閉じた（ended）なら、サーバーが閉じたということ
 */
async function raw(base: string) {
  const url = new URL(base);
  const socket = connect(Number(url.port), url.hostname);
  await once(socket, 'connect');
  const chunks: Buffer[] = [];
  const c = { socket, ended: false, closed: false, bytes: () => Buffer.concat(chunks), text: () => Buffer.concat(chunks).toString('utf8') };
  socket.on('data', (d: Buffer) => chunks.push(d));
  socket.on('end', () => (c.ended = true));
  socket.on('close', () => (c.closed = true));
  return c;
}

/** 本文つきの POST の文（頭と本文） */
const postText = (path: string, body: string) => `POST ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;

/**
 * 1つのつながりに届いたものを、答えごとに分ける（Content-Length と chunked の両方を読む。100 Continue は飛ばす）。
 * complete は、その答えが最後まで届いたか
 */
function responses(buf: Buffer): { status: number; head: string; body: string; complete: boolean }[] {
  const out: { status: number; head: string; body: string; complete: boolean }[] = [];
  let at = 0;
  while (at < buf.length) {
    const headEnd = buf.indexOf('\r\n\r\n', at);
    if (headEnd < 0) {
      out.push({ status: 0, head: buf.subarray(at).toString('latin1'), body: '', complete: false });
      break;
    }
    const head = buf.subarray(at, headEnd).toString('latin1');
    const status = Number(/^HTTP\/1\.1 (\d{3}) /.exec(head)?.[1] ?? 0);
    let p = headEnd + 4;
    if (status === 100) {
      at = p;
      continue;
    }
    const length = /\r\ncontent-length: *(\d+)/i.exec(head);
    if (length || !/\r\ntransfer-encoding: *chunked/i.test(head)) {
      const n = Number(length?.[1] ?? 0);
      out.push({ status, head, body: buf.subarray(p, p + n).toString('utf8'), complete: p + n <= buf.length });
      at = p + n;
      continue;
    }
    const parts: Buffer[] = [];
    let complete = false;
    for (;;) {
      const lineEnd = buf.indexOf('\r\n', p);
      if (lineEnd < 0) break;
      const size = parseInt(buf.subarray(p, lineEnd).toString('latin1'), 16);
      if (!Number.isFinite(size) || lineEnd + 2 + size + 2 > buf.length) break;
      parts.push(buf.subarray(lineEnd + 2, lineEnd + 2 + size));
      p = lineEnd + 2 + size + 2;
      if (size === 0) {
        complete = true;
        break;
      }
    }
    out.push({ status, head, body: Buffer.concat(parts).toString('utf8'), complete });
    if (!complete) break;
    at = p;
  }
  return out;
}

const doneOf = (body: string) => parseSse(body).at(-1) as Extract<ChatEvent, { type: 'done' }>;

describe('HTTP：止めるとき（stop。main.ts が SIGTERM・SIGINT で呼ぶものと同じ）', () => {
  /**
   * 止め方を確かめるためのサーバー。開いたままのつながりをサーバーが閉じる時計（keepAliveTimeout、本番は5秒）を、このテストのあいだだけ長くする。
   * 止めるときも猶予を長く（60秒）する。そのうえで止め終えるのが until の10秒より早ければ、時計や猶予で閉じたのではなく、
   * 止め方がつながりを閉じたということ（生のつながりは、自分では閉じない）
   */
  async function startForStop(opts: Parameters<typeof start>[0] = {}) {
    const s = await start(opts);
    s.app.server.keepAliveTimeout = 60_000;
    /*
     * このテストが開いた生のつながり。テストの終わり（確かめに失敗したときも）に、こちらから閉じてから、止め終えるのを待つ。
     * 閉じないと、止め方が壊れたときに、猶予の60秒を待ち切ってからでないと失敗が出ない（生のつながりは、自分では閉じない）
     */
    const mine: Socket[] = [];
    const own = (socket: Socket): Socket => {
      mine.push(socket);
      return socket;
    };
    return {
      ...s,
      own,
      raw: async () => {
        const c = await raw(s.base);
        own(c.socket);
        return c;
      },
      close: async () => {
        for (const socket of mine) socket.destroy();
        await s.close();
      }
    };
  }

  test('答えている途中に止めても、その答えは最後まで届く。届け終えたら、相手を待たずにそのつながりを閉じる。止めはじめたら、新しいつながりは受け付けない', async () => {
    const h = held(fakeClient(() => ({ content: [text('止める前に届いた質問への答えです。')], stop_reason: 'end_turn' })));
    const s = await startForStop({ client: h.client });
    try {
      const c = await s.raw();
      c.socket.write(postText('/api/chat', JSON.stringify(QUESTION)));
      // 返事の頭（200）が届き、サーバーがAIを呼ぶまで待つ（答えは release() まで流れない）
      await until(() => responses(c.bytes())[0]?.status === 200, '返事の頭が届く');
      await until(() => h.signals.length === 1, 'AIを呼ぶ');
      let stopped = false;
      void s.app.stop(60_000).then(() => (stopped = true));
      const refused = await fetch(s.base + '/healthz').then(
        () => null,
        (e: Error) => e.cause as { code?: string }
      );
      assert.equal(refused?.code, 'ECONNREFUSED', '新しいつながりは受け付けない');
      assert.equal(stopped, false, '答えている途中のつながりがあるうちは、止め終えない');
      assert.equal(c.ended, false, '答えている途中のつながりは閉じない');
      h.release();
      await until(() => stopped && c.ended, '答えを届け終えたところで、サーバーがつながりを閉じて、止め終える');
      const [r, ...more] = responses(c.bytes());
      assert.equal(more.length, 0);
      assert.equal(r!.status, 200);
      assert.ok(r!.complete, '答えは最後まで届いた');
      const events = parseSse(r!.body);
      assert.equal(events.filter(e => e.type === 'text').map(e => (e as { text: string }).text).join(''), '止める前に届いた質問への答えです。');
      assert.equal(doneOf(r!.body).stop, 'end');
      // 1件ごとのログは、これまでどおり
      assert.deepEqual(s.lines.map(l => (JSON.parse(l) as { path: string; status: number }).status), [200]);
    } finally {
      h.release();
      await s.close();
    }
  });

  test('つないだだけで何も送っていないつながりと、答え終えて開いたままのつながりは、止めるとすぐに閉じる（相手が閉じるのを待たない）', async () => {
    const s = await startForStop();
    try {
      let accepted = 0;
      s.app.server.on('connection', () => accepted++);
      // ブラウザーが前もって開いておくつながりや、切られたあとに開き直したつながりのように、何も送らない
      const quiet = await s.raw();
      const idle = await s.raw();
      idle.socket.write('GET /healthz HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
      await until(() => responses(idle.bytes())[0]?.complete === true, 'healthz の答えが届く');
      await until(() => accepted === 2, 'サーバーが2つのつながりを受け取る');
      let stopped = false;
      const stopping = s.app.stop(60_000);
      void stopping.then(() => (stopped = true));
      assert.equal(s.app.stop(0), stopping, '何度呼んでも、最初に始めた止め方の終わりを待つ');
      await until(() => stopped && quiet.ended && idle.ended, 'サーバーが2つとも閉じて、止め終える');
      assert.equal(quiet.bytes().length, 0);
      assert.equal(responses(idle.bytes()).length, 1);
    } finally {
      await s.close();
    }
  });

  test('猶予を過ぎても終わらない答えは、そこで切って閉じる（AIへの呼び出しも止める）', async () => {
    const h = held(fakeClient(() => ({ content: [text('答え')], stop_reason: 'end_turn' })));
    const s = await startForStop({ client: h.client });
    try {
      const res = await post(s.base + '/api/chat', QUESTION);
      assert.equal(res.status, 200);
      await until(() => h.signals.length === 1, 'AIを呼ぶ');
      let stopped = false;
      void s.app.stop(50).then(() => (stopped = true));
      await until(() => stopped, '猶予（50ミリ秒）のあとで切って、止め終える');
      // 答えは途中で切れた（終わりの done までは届かない）
      await assert.rejects(res.text());
      await until(() => h.signals[0]!.aborted, '切れたことに気づいて、AIへの呼び出しを止める');
    } finally {
      h.release();
      await s.close();
    }
  });

  test('止めはじめたあとに、答えている途中のつながりで続けて届いた質問は、受け付けずに 503 で断る。前の答えは最後まで届く', async () => {
    const h = held(fakeClient(() => ({ content: [text('答え')], stop_reason: 'end_turn' })));
    const s = await startForStop({ client: h.client });
    let requests = 0;
    s.app.server.on('request', () => requests++);
    try {
      const c = await s.raw();
      c.socket.write(postText('/api/chat', JSON.stringify(QUESTION)));
      await until(() => responses(c.bytes())[0]?.status === 200, '返事の頭が届く');
      await until(() => h.signals.length === 1, 'AIを呼ぶ');
      let stopped = false;
      void s.app.stop(60_000).then(() => (stopped = true));
      // 前の答えを待たずに、同じつながりで次の質問を送る
      c.socket.write(postText('/api/chat', JSON.stringify(QUESTION)));
      await until(() => requests === 2, 'サーバーが2つ目の質問を受け取る');
      h.release();
      await until(() => stopped && c.ended, '2つの答えを送り終えたところで、サーバーがつながりを閉じて、止め終える');
      const [first, second, ...more] = responses(c.bytes());
      assert.equal(more.length, 0);
      assert.equal(first!.status, 200);
      assert.ok(first!.complete);
      assert.equal(doneOf(first!.body).stop, 'end');
      assert.equal(second!.status, 503);
      assert.ok(second!.complete);
      // 断るときは、このつながりを閉じると伝える（開いたままにすると言っておいて閉じない）
      assert.match(second!.head, /\r\nConnection: close(\r\n|$)/i);
      // 2つ目は受け付けていない（数えていない・AIを呼んでいない）
      assert.equal(s.app.daily.used, 1);
      assert.equal(h.signals.length, 1);
      assert.deepEqual(s.lines.map(l => (JSON.parse(l) as { status: number }).status), [200, 503]);
    } finally {
      h.release();
      await s.close();
    }
  });

  test('本文を読む前に断った質問のつながりは、止めても、残りの本文を受け取り終えてから閉じる（読み残したまま閉じると、送った答えが消えることがある）', async () => {
    // 鍵がないので、chat は本文を読まずに 503 で断る
    const s = await startForStop({ client: null });
    try {
      let accepted = 0;
      s.app.server.on('connection', () => accepted++);
      const c = await s.raw();
      const body = JSON.stringify({ messages: [{ role: 'user', text: 'あ'.repeat(300) }] });
      const head = `POST /api/chat HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n`;
      // 頭と本文の始めだけを送る
      c.socket.write(head + body.slice(0, 10));
      await until(() => responses(c.bytes())[0]?.complete === true, '本文を読まずに断った答えが届く');
      // 何も送っていないつながりを1つ並べて、止めたときにすぐ閉じるものが閉じ終えたことを知る
      const quiet = await s.raw();
      await until(() => accepted === 2, 'サーバーが2つのつながりを受け取る');
      let stopped = false;
      void s.app.stop(60_000).then(() => (stopped = true));
      await until(() => quiet.ended, '何も送っていないつながりは、すぐ閉じる');
      assert.equal(c.ended, false, '本文を受け取っている途中のつながりは、まだ閉じない');
      assert.equal(stopped, false);
      c.socket.write(body.slice(10));
      await until(() => stopped && c.ended, '本文を受け取り終えたところで、サーバーがつながりを閉じて、止め終える');
      const [r, ...more] = responses(c.bytes());
      assert.equal(more.length, 0);
      assert.equal(r!.status, 503);
      assert.equal((JSON.parse(r!.body) as { error: { code: string } }).error.code, 'not_configured');
    } finally {
      await s.close();
    }
  });

  test('書き終えたが、まだ相手に送りきっていない答えも、止めるときに切らない（読むのが遅い相手のまね）', async () => {
    const s = await startForStop();
    try {
      let peer: Socket | undefined;
      let res: ServerResponse | undefined;
      s.app.server.once('connection', (sk: Socket) => (peer = sk));
      s.app.server.on('request', (_q, r: ServerResponse) => (res = r));
      const url = new URL(s.base);
      const c = s.own(connect(Number(url.port), url.hostname));
      // 読まない
      c.pause();
      await once(c, 'connect');
      await until(() => !!peer, 'サーバーがつながりを受け取る');
      // 相手が読まないうちに、送る分を、つながりの受け皿（OS が持つ分）からあふれるまでためる。読むのが遅い回線で、答えが送りきれずに残っているまね
      const JUNK = 32 * 1024 * 1024;
      peer!.write(Buffer.alloc(JUNK, 0x20));
      assert.ok(peer!.writableLength > 0, 'サーバーの側に、送りきれない分が残っている');
      c.write('GET /healthz HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
      await until(() => !!res?.writableEnded, 'healthz の答えを書き終える');
      assert.equal(res!.writableFinished, false, 'その答えは、まだ送りきっていない');
      let stopped = false;
      void s.app.stop(60_000).then(() => (stopped = true));
      const got: Buffer[] = [];
      let ended = false;
      c.on('data', (d: Buffer) => got.push(d));
      c.on('end', () => (ended = true));
      c.resume();
      await until(() => stopped && ended, '答えを送り終えたところで、サーバーがつながりを閉じて、止め終える');
      const all = Buffer.concat(got);
      assert.ok(all.length > JUNK, `届いたのは ${all.length} バイト`);
      const [r, ...more] = responses(all.subarray(JUNK));
      assert.equal(more.length, 0);
      assert.equal(r!.status, 200);
      assert.ok(r!.complete, '答えは最後まで届いた');
      assert.equal((JSON.parse(r!.body) as HealthResponse).ok, true);
    } finally {
      await s.close();
    }
  });
});

describe('サーバーを起動して止める（main.ts）', () => {
  const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

  test('設定をまちがえたとき：起動せず、直す所を1行で言う（終了コード 1）', () => {
    const r = spawnSync(process.execPath, ['src/main.ts'], {
      cwd: SERVER_DIR,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', YUKUE_DATA_DIR: FIXTURE_DIR, YUKUE_ALLOWED_ORIGINS: 'yukue.example' }
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^設定を使えないので、起動しません：YUKUE_ALLOWED_ORIGINS は、[^\n]*いまの値：yukue\.example）\n$/);
  });

  test('SIGTERM：新しく受け付けるのをやめ、答えている途中の質問に最後まで答えてから、そのつながりを閉じて終える（終了コード 0）', async () => {
    // AIの鍵は渡さない（外にはつながない）。テスト用のデータで、空いているポートに起動する
    const env: NodeJS.ProcessEnv = { ...process.env, HOST: '127.0.0.1', PORT: '0', YUKUE_DATA_DIR: FIXTURE_DIR };
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    const child = spawn(process.execPath, ['src/main.ts'], { cwd: SERVER_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (out += d));
    let exit: number | null | undefined;
    child.on('exit', code => (exit = code));
    try {
      await until(() => /起動しました：http:\/\/127\.0\.0\.1:\d+/.test(out), `サーバーが起動する\n${out}`);
      const port = /起動しました：http:\/\/127\.0\.0\.1:(\d+)/.exec(out)![1];
      const c = await raw(`http://127.0.0.1:${port}`);
      // 質問の頭だけを送る。100 Continue が返る＝サーバーが質問を受け取った（本文は、止めはじめてから送る）。
      // 起動したサーバーは本物の時計で動くので、答えが日付で変わらない道具で聞く（予定の道具だと、テスト用の予定の日が過ぎたら落ちる）
      const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'show_flow', arguments: {} } });
      c.socket.write(`POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: ${Buffer.byteLength(body)}\r\nExpect: 100-continue\r\n\r\n`);
      await until(() => /^HTTP\/1\.1 100 /.test(c.text()), '100 Continue が届く');
      child.kill('SIGTERM');
      await until(() => /止めます/.test(out), `止めはじめる\n${out}`);
      c.socket.write(body);
      await until(() => exit !== undefined, `サーバーが終わる\n${out}`);
      assert.equal(exit, 0);
      assert.match(out, /止めました/);
      assert.ok(c.ended, 'サーバーがつながりを閉じた');
      const [r, ...more] = responses(c.bytes());
      assert.equal(more.length, 0);
      assert.equal(r!.status, 200);
      assert.ok(r!.complete, '答えは最後まで届いた');
      const rpc = JSON.parse(r!.body) as { result: { structuredContent: { total: { text: string } } } };
      assert.equal(rpc.result.structuredContent.total.text, '122.3兆円');
    } finally {
      if (exit === undefined) child.kill('SIGKILL');
    }
  });
});
