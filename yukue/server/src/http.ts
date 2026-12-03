import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { ChatErrorBody, ChatErrorCode, ChatEvent, HealthResponse } from '../../shared/chat.ts';
import type { ModelClient } from './anthropic.ts';
import { runChat, validateChatRequest } from './chat.ts';
import type { Config } from './config.ts';
import type { DataStore } from './data.ts';
import { runDraft, validateDraftRequest } from './draft.ts';
import { DailyCap, RateLimiter } from './limits.ts';
import { buildMcpServer } from './mcp.ts';

/**
 * HTTP の受け口。
 *   GET  /healthz    データの新しさと、任意のデータが読めるか、「AIに聞く」が使えるか（許可した画面からも読める）
 *   POST /mcp        MCP（Streamable HTTP、セッションを持たない）
 *   POST /api/chat   「AIに聞く」（SSE）
 *   POST /api/draft  申請の下書き（JSON）
 * ログには、会話の中身もIPアドレスも書かない（道・状態・時間・トークン数だけ）。
 */

export interface AppDeps {
  config: Config;
  data: DataStore;
  /** AIのクライアント。鍵がないときは null（chat と draft は 503 を返す） */
  client: ModelClient | null;
  /** 時計（日付と、使いすぎの判定に使う）。テストで差し替える */
  now?: () => number;
  log?: (line: string) => void;
}

export interface App {
  server: Server;
  limiter: RateLimiter;
  mcpLimiter: RateLimiter;
  daily: DailyCap;
}

const NOT_CONFIGURED = 'AIの鍵がサーバーに設定されていないため、いまは使えません。手元の規則で答える「かんたん応答」をお使いください。';

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(text), ...headers });
  res.end(text);
}

const errorBody = (code: ChatErrorCode, message: string): ChatErrorBody => ({ error: { code, message } });

/** 待ち時間（秒）を、画面にそのまま出せる言い方にする（「約10分」「約3時間」。秒では言わない） */
export function waitPhrase(sec: number): string {
  if (sec < 3600) return `約${Math.max(1, Math.ceil(sec / 60))}分`;
  return `約${Math.round(sec / 3600)}時間`;
}

/** SSE の1件。event の行と data の行（JSON は改行を含まない） */
export const sseFrame = (ev: ChatEvent): string => `event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`;

type Body = { ok: true; value: unknown } | { ok: false; status: number; code: ChatErrorCode; message: string };

/** 本文を読む。大きさの上限を超えたら、そこで読むのをやめる */
async function readJson(req: IncomingMessage, max: number): Promise<Body> {
  const type = String(req.headers['content-type'] ?? '');
  if (!/^application\/json\b/i.test(type)) return { ok: false, status: 415, code: 'invalid_request', message: 'Content-Type は application/json にしてください。' };
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > max) return { ok: false, status: 413, code: 'too_large', message: '送られた内容が大きすぎます。' };
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) return { ok: false, status: 413, code: 'too_large', message: '送られた内容が大きすぎます。' };
    chunks.push(chunk as Buffer);
  }
  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { ok: false, status: 400, code: 'invalid_request', message: '送られた内容が JSON として読めません。' };
  }
}

/** 呼んだ人のIPアドレス。手前に中継がいる設定なら、X-Forwarded-For の後ろから数えて取る */
export function clientIp(req: IncomingMessage, trustProxy: number): string {
  if (trustProxy > 0) {
    const xff = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const ip = xff[xff.length - trustProxy];
    if (ip) return ip;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export function createApp(deps: AppDeps): App {
  const { config, data } = deps;
  const clock = deps.now ?? Date.now;
  const log = deps.log ?? (line => console.log(line));
  const limiter = new RateLimiter({ capacity: config.limits.rate, windowMs: config.limits.rateWindowSec * 1000, now: clock });
  const mcpLimiter = new RateLimiter({ capacity: config.limits.mcpRate, windowMs: config.limits.mcpRateWindowSec * 1000, now: clock });
  const daily = new DailyCap({ limit: config.limits.daily, now: clock });
  const allowed = new Set(config.allowedOrigins);

  /** Origin が許可されているか。ブラウザー以外（Origin なし）はそのまま通す */
  function checkOrigin(req: IncomingMessage, res: ServerResponse, expose: string): boolean {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (!allowed.has(origin)) return false;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    if (expose) res.setHeader('Access-Control-Expose-Headers', expose);
    return true;
  }

  function preflight(req: IncomingMessage, res: ServerResponse, headers: string, expose: string): void {
    if (!req.headers.origin || !checkOrigin(req, res, expose)) {
      sendJson(res, 403, errorBody('forbidden_origin', 'この場所からは呼べません。'));
      return;
    }
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': headers,
      'Access-Control-Max-Age': '600'
    });
    res.end();
  }

  /** 使いすぎの判定。だめなら 429 を返して false */
  function admit(req: IncomingMessage, res: ServerResponse, lim: RateLimiter, withDaily: boolean): boolean {
    const r = lim.take(clientIp(req, config.trustProxy));
    if (!r.ok) {
      sendJson(res, 429, errorBody('rate_limited', `短い時間に多く使われています。${waitPhrase(r.retryAfterSec)}待ってから、もう一度お試しください。`), { 'Retry-After': String(r.retryAfterSec) });
      return false;
    }
    if (withDaily) {
      const d = daily.take();
      if (!d.ok) {
        sendJson(res, 429, errorBody('daily_limit', 'きょう受け付けられる回数の上限に達しました。日付が変わってから、もう一度お試しください。'), { 'Retry-After': String(d.retryAfterSec) });
        return false;
      }
    }
    return true;
  }

  /**
   * 動いているかの確認。許可した画面（YUKUE_ALLOWED_ORIGINS）からも読めるようにする：
   * 「AIに聞く」は、chat を見て「いまAIが答えるか」を最初から正しく示す
   */
  function health(req: IncomingMessage, res: ServerResponse): void {
    checkOrigin(req, res, '');
    const budget = data.budget();
    const updates = data.updates();
    const body: HealthResponse = {
      ok: !!budget && !!updates,
      generatedAt: {
        updates: updates?.generatedAt || null,
        jgrants: data.jgrants()?.generatedAt || null,
        briefing: data.briefing()?.generatedAt || null,
        runs: data.runs()?.finishedAt || null,
        matters: data.matters()?.generatedAt || null,
        rs: data.rsIndex()?.generatedAt || null,
        catalog: data.catalog()?.generatedAt || null
      },
      budget: budget?.fy.label ?? null,
      datasets: { matters: !!data.matters(), rs: !!data.rsIndex(), rsPayees: data.has('payees'), catalog: !!data.catalog() },
      chat: !!deps.client
    };
    sendJson(res, body.ok ? 200 : 503, body);
  }

  async function mcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const expose = 'Mcp-Session-Id';
    if (req.method === 'OPTIONS') return preflight(req, res, 'Content-Type, Accept, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID', expose);
    // ブラウザーから呼ばれたときは、許可した画面からだけ受ける（DNS リバインディング対策）
    if (!checkOrigin(req, res, expose)) return sendJson(res, 403, { jsonrpc: '2.0', error: { code: -32000, message: 'この場所からは呼べません。' }, id: null });
    if (req.method !== 'POST') return sendJson(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'POST で呼んでください。' }, id: null }, { Allow: 'POST, OPTIONS' });
    if (!admit(req, res, mcpLimiter, false)) return;
    const body = await readJson(req, config.limits.maxBodyBytes);
    if (!body.ok) return sendJson(res, body.status, { jsonrpc: '2.0', error: { code: body.status === 400 ? -32700 : -32600, message: body.message }, id: null });
    // まとめて送る形（バッチ）は受けない。1回の POST で道具を何十回も呼べると、回数の制限が効かなくなるため。
    // いまの MCP の決まり（2025-06-18 版）には、バッチはない
    if (Array.isArray(body.value)) return sendJson(res, 400, { jsonrpc: '2.0', error: { code: -32600, message: 'まとめて送る形（バッチ）には対応していません。1回に1つずつ送ってください。' }, id: null });
    // セッションを持たないので、リクエストごとにサーバーと受け口を作って捨てる
    const server = buildMcpServer(data, () => new Date(clock()));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body.value);
  }

  async function chat(req: IncomingMessage, res: ServerResponse, meta: Record<string, unknown>): Promise<void> {
    const client = deps.client;
    if (!client) {
      sendJson(res, 503, errorBody('not_configured', NOT_CONFIGURED));
      return;
    }
    if (!admit(req, res, limiter, true)) return;
    const body = await readJson(req, config.limits.maxBodyBytes);
    if (!body.ok) {
      sendJson(res, body.status, errorBody(body.code, body.message));
      return;
    }
    const v = validateChatRequest(body.value, config.limits);
    if (!v.ok) {
      sendJson(res, v.status, errorBody(v.code, v.message));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort('timeout'), config.chat.timeoutMs);
    // 中継が無通信で切らないよう、ときどきコメント行を送る
    const ping = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 15000);
    res.on('close', () => {
      if (!res.writableEnded) ctl.abort('closed');
    });
    try {
      const summary = await runChat(
        v.value,
        { client, data, chat: config.chat, now: () => new Date(clock()) },
        ev => {
          if (!res.writableEnded && !res.destroyed) res.write(sseFrame(ev));
        },
        ctl.signal
      );
      Object.assign(meta, { stop: summary.stop, turns: summary.usage.turns, in: summary.usage.input, out: summary.usage.output, cacheRead: summary.usage.cacheRead, cacheWrite: summary.usage.cacheWrite, tools: summary.tools.join(','), ...(summary.fallbackModels ? { fallback: summary.fallbackModels.join(',') } : {}), ...(summary.error ? { error: summary.error } : {}) });
    } finally {
      clearTimeout(timer);
      clearInterval(ping);
      if (!res.writableEnded) res.end();
    }
  }

  async function draft(req: IncomingMessage, res: ServerResponse, meta: Record<string, unknown>): Promise<void> {
    const client = deps.client;
    if (!client) {
      sendJson(res, 503, errorBody('not_configured', NOT_CONFIGURED));
      return;
    }
    if (!admit(req, res, limiter, true)) return;
    const body = await readJson(req, config.limits.maxBodyBytes);
    if (!body.ok) {
      sendJson(res, body.status, errorBody(body.code, body.message));
      return;
    }
    const v = validateDraftRequest(body.value, config.limits);
    if (!v.ok) {
      sendJson(res, v.status, errorBody(v.code, v.message));
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort('timeout'), config.chat.timeoutMs);
    res.on('close', () => {
      if (!res.writableEnded) ctl.abort('closed');
    });
    try {
      const out = await runDraft(v.value, { client, data, chat: config.chat }, ctl.signal);
      Object.assign(meta, {
        stop: out.log.stop,
        ...(out.log.usage ? { in: out.log.usage.input, out: out.log.usage.output, cacheRead: out.log.usage.cacheRead, cacheWrite: out.log.usage.cacheWrite } : {}),
        ...(out.log.fallbackModel ? { fallback: out.log.fallbackModel } : {}),
        ...(out.log.error ? { error: out.log.error } : {})
      });
      sendJson(res, out.status, out.body);
    } finally {
      clearTimeout(timer);
    }
  }

  const server = createServer((req, res) => {
    const t0 = Date.now();
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const extra: Record<string, unknown> = {};
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.on('finish', () => {
      if (path !== '/healthz') log(JSON.stringify({ t: new Date().toISOString(), method: req.method, path, status: res.statusCode, ms: Date.now() - t0, ...extra }));
    });
    const handle = async (): Promise<void> => {
      if (path === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) return health(req, res);
      if (path === '/mcp') return mcp(req, res);
      if (path === '/api/chat' || path === '/api/draft') {
        const expose = 'Retry-After';
        if (req.method === 'OPTIONS') return preflight(req, res, 'Content-Type', expose);
        if (!checkOrigin(req, res, expose)) return sendJson(res, 403, errorBody('forbidden_origin', 'この場所からは呼べません。'));
        if (req.method !== 'POST') return sendJson(res, 405, errorBody('invalid_request', 'POST で呼んでください。'), { Allow: 'POST, OPTIONS' });
        return path === '/api/chat' ? chat(req, res, extra) : draft(req, res, extra);
      }
      sendJson(res, 404, errorBody('not_found', '見つかりません。'));
    };
    handle().catch(e => {
      extra.error = e instanceof Error ? e.name : 'unknown';
      if (!res.headersSent) sendJson(res, 500, errorBody('internal', 'サーバーでうまく処理できませんでした。'));
      else res.end();
    });
  });
  // 遅い相手に居座られないための時間の上限
  server.headersTimeout = 20_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  return { server, limiter, mcpLimiter, daily };
}
