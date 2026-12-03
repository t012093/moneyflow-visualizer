import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ChatEvent, HealthResponse } from '../../shared/chat.ts';
import type { ModelClient } from '../src/anthropic.ts';
import type { Config } from '../src/config.ts';
import { createApp, sseFrame, waitPhrase } from '../src/http.ts';
import { fakeClient, store, testConfig, text, toolUse, type FakeTurn } from './helpers.ts';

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
  return { app, base, lines, close: () => new Promise<void>(r => app.server.close(() => r())) };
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
