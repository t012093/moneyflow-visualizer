import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { ChatErrorBody, ChatErrorCode, ChatEvent, HealthResponse } from '../../shared/chat.ts';
import type { ModelClient } from './anthropic.ts';
import { callReserveUsd, firstCallReserveUsd, runChat, validateChatRequest, type UsageMeter } from './chat.ts';
import type { Config } from './config.ts';
import type { DataStore } from './data.ts';
import { draftProblem, draftReserveUsd, runDraft, validateDraftRequest } from './draft.ts';
import { clientKey, costUsd, DayAllowance, parseIp, RateLimiter, type DayRefusal, type Hold } from './limits.ts';
import { buildMcpServer } from './mcp.ts';
import { todayJst } from './text.ts';

/**
 * HTTP の受け口。
 *   GET  /healthz    データの新しさと、任意のデータが読めるか、「AIに聞く」が使えるか（許可した画面からも読める）
 *   POST /mcp        MCP（Streamable HTTP、セッションを持たない）
 *   POST /api/chat   「AIに聞く」（SSE）
 *   POST /api/draft  申請の下書き（JSON）
 * ログには、会話の中身もIPアドレスも書かない（道・状態・時間・トークン数だけ）。
 * 使いすぎの数え（1人あたりの回数、1日の回数と額）は、受け付けると決めたときにだけ減らす。
 * 受け付ける前に断ったもの（形がちがう・大きすぎる・許可していない画面から・制度がない）は、だれの分も減らさない。
 * 1日の額は、AIを呼ぶ前に毎回、その1回にかかりうる額を取っておき、呼び終えたら実際に使った額に置きかえて数える
 * （同時にたくさん届いても、取っておいた額と使った額の合計が、その人の分と全体の額を超えないように）。
 * 止めるときは stop()（main.ts が SIGTERM・SIGINT で呼ぶ。テストも同じものを呼ぶ）。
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
  /** 1日の分（全体と1人ごとの、回数と額） */
  daily: DayAllowance;
  /**
   * 止める。新しいつながりは受け付けない。やりとりの途中でないつながり（つないだだけで何も送っていないもの・答え終えて開いたままのもの）は、すぐに閉じる。
   * やりとりの途中のつながりは、そのやりとりを終えたところで閉じる（答えている途中の相手には、答えが最後まで届く）。
   * graceMs たっても閉じていないつながりは、そこで切る。すべてのつながりが閉じたら終わる。何度呼んでも、最初に始めた止め方の終わりを待つ
   */
  stop(graceMs: number): Promise<void>;
}

const NOT_CONFIGURED = 'AIの鍵がサーバーに設定されていないため、いまは使えません。手元の規則で答える「かんたん応答」をお使いください。';
const DAY_ALL = 'きょうAIが答えられる上限に達しました。日付が変わってから、もう一度お試しください。';
const DAY_CLIENT = 'お使いの回線から、きょう使える分に達しました。日付が変わってから、もう一度お試しください。';
/** 使い切ってはいないが、いま答えている質問のために取っておいた額と合わせると入らない（待てば入る） */
const BUSY_CLIENT = (wait: string) => `お使いの回線からの質問に、いま答えているところです。${wait}待ってから、もう一度お試しください。`;
const BUSY_ALL = (wait: string) => `いまAIへの質問が混み合っています。${wait}待ってから、もう一度お試しください。`;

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
    return { ok: false, status: 400, code: 'invalid_request', message: '送られた内容を読み取れませんでした。' };
  }
}

/**
 * 呼んだ人のIPアドレス。手前に中継がいる設定（YUKUE_TRUST_PROXY が1以上）のときだけ、X-Forwarded-For の後ろから数えて取る。
 * その位置がIPアドレスとして読めないときは、つないできた相手のアドレスを使う
 */
export function clientIp(req: IncomingMessage, trustProxy: number): string {
  if (trustProxy > 0) {
    const xff = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const ip = parseIp(xff[xff.length - trustProxy] ?? '');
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
  const daily = new DayAllowance({
    requests: config.limits.daily,
    budgetUsd: config.limits.dailyBudgetUsd,
    clientShare: config.limits.clientSharePct / 100,
    // 取っておいた額は、多くても1回の質問の制限時間のうちに、実際の額に置きかわる
    busyRetrySec: Math.ceil(config.chat.timeoutMs / 1000),
    now: clock
  });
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

  /**
   * 1人あたりの短い時間の回数を見る。だめなら 429 を返して false。
   * count が true のときは1つ数える（同じ同期の処理の中で、1日の分を受け付けたあとに呼ぶ）
   */
  function rateOk(key: string, res: ServerResponse, lim: RateLimiter, count: boolean): boolean {
    const r = count ? lim.take(key) : lim.peek(key);
    if (r.ok) return true;
    sendJson(res, 429, errorBody('rate_limited', `短い時間に多く使われています。${waitPhrase(r.retryAfterSec)}待ってから、もう一度お試しください。`), { 'Retry-After': String(r.retryAfterSec) });
    return false;
  }

  /** 1日の分で断る（429）。使い切ったときは0時まで、いま混んでいるだけのときは少し待ってもらう */
  function refuseDay(res: ServerResponse, d: DayRefusal): void {
    const wait = waitPhrase(d.retryAfterSec);
    const body = d.busy
      ? errorBody('rate_limited', d.scope === 'all' ? BUSY_ALL(wait) : BUSY_CLIENT(wait))
      : d.scope === 'all'
        ? errorBody('daily_limit', DAY_ALL)
        : errorBody('rate_limited', DAY_CLIENT);
    sendJson(res, 429, body, { 'Retry-After': String(d.retryAfterSec) });
  }

  /** どの呼び出しも、少なくともこの額（書く量の上限の分）は取っておく。これも入らない人は、本文を読む前に断る */
  const minCallUsd = callReserveUsd(0, config.chat);

  /** 本文を読む前に、すでに上限の人を早く断る（見るだけで、数えない） */
  function early(key: string, res: ServerResponse): boolean {
    if (!rateOk(key, res, limiter, false)) return false;
    const d = daily.check(key, minCallUsd);
    if (d.ok) return true;
    refuseDay(res, d);
    return false;
  }

  /**
   * 受け付ける：1人あたりの回数と、1日の回数を1つずつ数え、最初の呼び出しの分の額 usd を取っておく。
   * どれかがだめなら、どれも数えずに 429 を返して null（見る・数えるを1つの同期の処理で行うので、同時に届いても数えまちがえない）
   */
  function admit(key: string, res: ServerResponse, usd: number): Hold | null {
    if (!rateOk(key, res, limiter, false)) return null;
    const d = daily.admit(key, usd);
    if (!d.ok) {
      refuseDay(res, d);
      return null;
    }
    limiter.take(key);
    return d.hold;
  }

  /**
   * 受け付けた質問で、AIを呼ぶたびに額を取っておき、呼び終えたら実際に使った額に置きかえる（その人と全体の両方）。
   * first は受け付けたときに、最初の呼び出しの分として取っておいた額
   */
  function meterFor(key: string, first: Hold): UsageMeter & { close(): void } {
    let pending: Hold | null = first;
    let current: Hold | null = null;
    return {
      hold(usd) {
        if (pending) {
          const h = pending;
          pending = null;
          if (usd <= h.usd) {
            current = h;
            return null;
          }
          daily.settle(h, 0);
        }
        const r = daily.hold(key, usd);
        if (!r.ok) return r.busy ? 'busy' : r.scope;
        current = r.hold;
        return null;
      },
      settle(used, partial = false) {
        const h = current;
        if (!h) return;
        current = null;
        if (!used) return daily.settle(h, null);
        const usd = costUsd(used, config.chat.prices);
        daily.settle(h, partial ? Math.max(h.usd, usd) : usd);
      },
      /** 質問を終えたとき：使わなかった最初の分は取り消し、置きかえていない分は使ったことにする */
      close() {
        if (pending) daily.settle(pending, 0);
        if (current) daily.settle(current, null);
        pending = current = null;
      }
    };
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
    const key = clientKey(clientIp(req, config.trustProxy));
    if (!rateOk(key, res, mcpLimiter, false)) return;
    const body = await readJson(req, config.limits.maxBodyBytes);
    if (!body.ok) return sendJson(res, body.status, { jsonrpc: '2.0', error: { code: body.status === 400 ? -32700 : -32600, message: body.message }, id: null });
    // まとめて送る形（バッチ）は受けない。1回の POST で道具を何十回も呼べると、回数の制限が効かなくなるため。
    // いまの MCP の決まり（2025-06-18 版）には、バッチはない
    if (Array.isArray(body.value)) return sendJson(res, 400, { jsonrpc: '2.0', error: { code: -32600, message: 'まとめて送る形（バッチ）には対応していません。1回に1つずつ送ってください。' }, id: null });
    if (!rateOk(key, res, mcpLimiter, true)) return;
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
    const key = clientKey(clientIp(req, config.trustProxy));
    if (!early(key, res)) return;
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
    // ここまで来たものだけを、受け付けたものとして数える（最初の呼び出しの分の額も、ここで取っておく）
    const hold = admit(key, res, firstCallReserveUsd(v.value, todayJst(new Date(clock())), config.chat));
    if (!hold) return;
    const meter = meterFor(key, hold);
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
        { client, data, chat: config.chat, now: () => new Date(clock()), meter },
        ev => {
          if (!res.writableEnded && !res.destroyed) res.write(sseFrame(ev));
        },
        ctl.signal
      );
      Object.assign(meta, { stop: summary.stop, turns: summary.usage.turns, in: summary.usage.input, out: summary.usage.output, cacheRead: summary.usage.cacheRead, cacheWrite: summary.usage.cacheWrite, estIn: summary.estIn, tools: summary.tools.join(','), ...(summary.fallbackModels ? { fallback: summary.fallbackModels.join(',') } : {}), ...(summary.error ? { error: summary.error } : {}) });
    } finally {
      meter.close();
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
    const key = clientKey(clientIp(req, config.trustProxy));
    if (!early(key, res)) return;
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
    // 制度がない・下書きの項目がないときも、AIを呼ばずに断る（数えない）
    const problem = draftProblem(data, v.value.programId);
    if (problem) {
      Object.assign(meta, { stop: problem.log.stop });
      sendJson(res, problem.status, problem.body);
      return;
    }
    // 下書きはAIを1回だけ呼ぶ。その分の額を、受け付けるときに取っておく
    const hold = admit(key, res, draftReserveUsd(data.program(v.value.programId)!, v.value, config.chat));
    if (!hold) return;
    const meter = meterFor(key, hold);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort('timeout'), config.chat.timeoutMs);
    res.on('close', () => {
      if (!res.writableEnded) ctl.abort('closed');
    });
    try {
      meter.hold(hold.usd);
      const out = await runDraft(v.value, { client, data, chat: config.chat }, ctl.signal);
      // 使った量が返ってこなかったとき（時間切れ・通信の失敗・中断）は、取っておいた額を使ったことにする
      meter.settle(out.log.usage ?? null);
      Object.assign(meta, {
        stop: out.log.stop,
        ...(out.log.usage ? { in: out.log.usage.input, out: out.log.usage.output, cacheRead: out.log.usage.cacheRead, cacheWrite: out.log.usage.cacheWrite } : {}),
        ...(out.log.fallbackModel ? { fallback: out.log.fallbackModel } : {}),
        ...(out.log.error ? { error: out.log.error } : {})
      });
      sendJson(res, out.status, out.body);
    } finally {
      meter.close();
      clearTimeout(timer);
    }
  }

  /*
   * 止めるために、つながりごとに、その上のやりとりの途中の数を持つ。やりとりは、質問が届いてから、答え終え、かつ質問の本文を最後まで受け取るまで。
   * 本文まで待つのは、読み残しがあるまま閉じると、まだ相手に送りきっていない答えが消えることがあるため
   * （本文を読む前に断った答えのあと、Node は残りの本文を読み捨てる。読み終えてから閉じる）
   */
  const busy = new Map<Socket, number>();
  let stopped: Promise<void> | null = null;

  /** つながりを閉じる。書きかけの分を送り終えてから閉じる（Node が Connection: close の答えのあとに閉じるのと同じ閉じ方） */
  const hangUp = (socket: Socket): void => {
    if (!socket.destroyed) socket.destroySoon();
  };

  /** やりとりを1つ数え、終わったら外す。止めているときは、そのつながりのやりとりがなくなったところで閉じる */
  function track(req: IncomingMessage, res: ServerResponse): void {
    const socket = req.socket;
    const n = busy.get(socket);
    if (n === undefined) return;
    busy.set(socket, n + 1);
    let open = 2;
    const end = (): void => {
      const m = busy.get(socket);
      if (--open > 0 || m === undefined) return;
      busy.set(socket, m - 1);
      if (stopped && m === 1) hangUp(socket);
    };
    req.once('close', end);
    res.once('close', end);
  }

  const server = createServer((req, res) => {
    const t0 = Date.now();
    // 「//」「//a:b」のように URL として読めない道は、どこにも当たらない道（''）として、下の 404 で答える。
    // ここで例外が外へ出ると、サーバーのプロセスごと落ちる（メモリにある1日の数えも0に戻る）
    let path = '';
    try {
      path = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      path = '';
    }
    const extra: Record<string, unknown> = {};
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.on('finish', () => {
      if (path !== '/healthz') log(JSON.stringify({ t: new Date().toISOString(), method: req.method, path, status: res.statusCode, ms: Date.now() - t0, ...extra }));
    });
    track(req, res);
    // 止めはじめたあとに届いた質問は受け付けない。届くのは、答えている途中のつながりで、前の答えを待たずに続けて送られたものだけ
    // （ほかのつながりは、止めはじめたときに閉じている）。Node が1つのつながりで受ける回数を超えたときと同じく、本文なしの 503 で断り、
    // 「このつながりは閉じる」（Connection: close）と伝える。Node は、その答えを送り終えたところでつながりを閉じる。
    // 断るのは、本文を受け取り終えてから（読み残しがあるまま閉じると、送った答えが相手に届かないことがある）。
    // 閉じはじめたつながり（こちらから送るのは終えた）に届いたものには答えない
    if (stopped) {
      const refuse = (): void => {
        if (!req.socket.writable || res.headersSent) return;
        res.setHeader('Connection', 'close');
        res.writeHead(503);
        res.end();
      };
      if (req.complete) refuse();
      else req.once('end', refuse).resume();
      return;
    }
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

  server.on('connection', (socket: Socket) => {
    busy.set(socket, 0);
    socket.once('close', () => busy.delete(socket));
  });

  function stop(graceMs: number): Promise<void> {
    if (stopped) return stopped;
    let done!: () => void;
    stopped = new Promise<void>(r => (done = r));
    // 猶予を過ぎても閉じていないつながりは、答えの途中でも切る
    const cut = setTimeout(() => {
      for (const socket of busy.keys()) socket.destroy();
    }, graceMs);
    // 受け付けをやめる。すべてのつながりが閉じたところで、close() の知らせが来る。
    // Node の close() は、やりとりを終えたように見えるつながりを、その場で切る。答えを書き終えた（end() を呼んだ）が、
    // まだ相手に送りきっていないつながりも切ってしまう（遅い相手には、答えが途中で切れる）。つながりは下で自分で閉じるので、close() のあいだだけ、その切り方を止める
    const closeIdle = server.closeIdleConnections;
    server.closeIdleConnections = () => {};
    server.close(() => {
      clearTimeout(cut);
      done();
    });
    server.closeIdleConnections = closeIdle;
    // やりとりの途中でないつながり（つないだだけで何も送っていない・答え終えて開いたまま・質問の頭を送っている途中）は、すぐに閉じる
    for (const [socket, n] of busy) if (n === 0) hangUp(socket);
    return stopped;
  }

  return { server, limiter, mcpLimiter, daily, stop };
}
