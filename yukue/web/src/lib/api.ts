/**
 * AIのサーバー（yukue/server）とのやりとりの入口。
 *
 * サーバーの場所は、ビルドのときの環境変数 VITE_YUKUE_API で決まる（https の URL。手元で試すときだけ、localhost・127.0.0.1 の http も使える）。
 * 入れていなければ、「AIに聞く」は端末の中の決まった規則（かんたん応答）で答え、何も送らない。
 * 画面がサーバーを使うのは2か所：「AIに聞く」（chat/remote.ts）と、申請の準備の画面（views/ApplyView.tsx）。
 * 申請の準備では、本人が「AIに下書きを頼む」を押したときだけ requestDraft を呼び、制度のID、下書きの問いへの本人の答え（q1・q2、1つ2,000字まで）、
 * 設定の要約（「AIの回答に、この設定を使う」がオンのときだけ。lib/draft.ts の draftRequest）を送る。
 * 送るもの・受け取るものの約束は yukue/shared/chat.ts、サーバーの説明は yukue/docs/server.md。
 */
import type { ChatErrorCode, DraftRequest, DraftResponse, DraftSection } from '../../../shared/chat.ts';

/**
 * サーバーの場所（末尾の / は付けない）。設定されていない・URL として読めないときは null。
 * http は、手元で試すとき（localhost）だけ受け付ける。
 */
export function apiBase(raw: string | undefined = import.meta.env.VITE_YUKUE_API as string | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return url.origin + url.pathname.replace(/\/+$/, '');
}

/** サーバーの中の1つの入口のURL（path は「/api/chat」の形） */
export const apiUrl = (base: string, path: string): string => base + path;

/**
 * うまくいかなかった理由。サーバーが返すもの（ChatErrorCode）に、画面の側で分かるものを足している。
 * no_server：サーバーの場所が設定されていない／network：つながらなかった／aborted：利用者がやめた／
 * bad_response：サーバーの答えが約束の形でなかった
 */
export type ApiFailureCode = ChatErrorCode | 'no_server' | 'network' | 'aborted' | 'bad_response';

export interface ApiFailure {
  ok: false;
  code: ApiFailureCode;
  /** そのまま画面に出せる文 */
  message: string;
  /** 待てばよいとき、その秒数（サーバーの Retry-After） */
  retryAfterSec?: number;
}

export type DraftResult = { ok: true; response: DraftResponse } | ApiFailure;

/** 理由ごとの、画面に出す文（サーバーが文を返さなかったときに使う） */
const FAILURE_TEXT: Record<ApiFailureCode, string> = {
  no_server: 'AIのサーバーが設定されていません。',
  network: 'AIのサーバーにつながりませんでした。通信の状態を確かめて、もう一度お試しください。',
  aborted: '取り消しました。',
  bad_response: 'AIのサーバーから、読めない答えが返ってきました。',
  invalid_request: '送った内容を受け付けてもらえませんでした。',
  too_large: '送った内容が長すぎます。短くして、もう一度お試しください。',
  forbidden_origin: 'このサイトからは、AIのサーバーを使えない設定になっています。',
  rate_limited: '短い時間に多く使われています。しばらくしてから、もう一度お試しください。',
  daily_limit: 'きょうの受付の上限に達しました。あしたまた使えます。',
  not_configured: 'AIのサーバーに、AIを使うための設定がありません。',
  not_found: '指定したものが見つかりませんでした。',
  upstream: 'AIの側で失敗しました。しばらくしてから、もう一度お試しください。',
  timeout: '時間がかかりすぎたので、止めました。もう一度お試しください。',
  internal: 'サーバーの中で失敗しました。しばらくしてから、もう一度お試しください。'
};

export const failureText = (code: ApiFailureCode): string => FAILURE_TEXT[code];

/** 画面の側で足した理由。サーバーが返すことはない */
const LOCAL_CODES: ReadonlySet<string> = new Set<ApiFailureCode>(['no_server', 'network', 'aborted', 'bad_response']);
/** サーバーが返す理由（ChatErrorCode） */
const SERVER_CODES: ReadonlySet<string> = new Set(Object.keys(FAILURE_TEXT).filter(c => !LOCAL_CODES.has(c)));

const fail = (code: ApiFailureCode, message?: string, retryAfterSec?: number): ApiFailure => ({
  ok: false,
  code,
  message: message?.trim() || FAILURE_TEXT[code],
  ...(retryAfterSec !== undefined ? { retryAfterSec } : {})
});

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 断ったときの本文（ChatErrorBody）から、理由と文を読む。形がちがえば null */
export function readErrorBody(body: unknown): { code: ChatErrorCode; message: string } | null {
  if (!isRecord(body) || !isRecord(body.error)) return null;
  const { code, message } = body.error as { code?: unknown; message?: unknown };
  if (typeof code !== 'string' || !SERVER_CODES.has(code)) return null;
  return { code: code as ChatErrorCode, message: typeof message === 'string' ? message : '' };
}

/** Retry-After（秒）を読む。数字でなければ undefined */
export function retryAfter(headers: Pick<Headers, 'get'>): number | undefined {
  const raw = headers.get('retry-after');
  if (!raw || !/^\d+$/.test(raw.trim())) return undefined;
  return Number(raw.trim());
}

const isSection = (v: unknown): v is DraftSection =>
  isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string' && typeof v.text === 'string';

/** 下書きの答えが、約束の形か（使う量 usage は画面では使わないので、確かめない） */
export function isDraftResponse(body: unknown): body is DraftResponse {
  if (!isRecord(body) || typeof body.programId !== 'string') return false;
  if (body.stop === 'end') return Array.isArray(body.sections) && body.sections.every(isSection) && typeof body.note === 'string';
  if (body.stop === 'refusal' || body.stop === 'limit') return typeof body.message === 'string';
  return false;
}

export interface RequestOptions {
  /** サーバーの場所。省くと apiBase() */
  base?: string | null;
  /** 利用者がやめたときに止めるための合図 */
  signal?: AbortSignal;
  /** これより長くかかったら、あきらめる（ミリ秒）。サーバーの上限（既定90秒）より少し長くしてある */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * 申請の下書きを、サーバーに頼む。
 * 送るのは、制度のID、下書きの問いへの本人の答え、設定の要約（AIに渡さない設定のときは、呼ぶ側が付けない）だけ。
 * 失敗しても例外にはせず、理由と、画面に出す文を返す（呼ぶ側は、端末の中のひな形に切りかえる）。
 */
export async function requestDraft(req: DraftRequest, opt: RequestOptions = {}): Promise<DraftResult> {
  const base = opt.base === undefined ? apiBase() : opt.base;
  if (!base) return fail('no_server');
  const doFetch = opt.fetchImpl ?? fetch;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), opt.timeoutMs ?? 100_000);
  const onAbort = (): void => timeout.abort();
  opt.signal?.addEventListener('abort', onAbort, { once: true });
  if (opt.signal?.aborted) timeout.abort();
  try {
    const res = await doFetch(apiUrl(base, '/api/draft'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(req),
      signal: timeout.signal,
      credentials: 'omit'
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok) {
      const err = readErrorBody(body);
      const wait = retryAfter(res.headers);
      if (err) return fail(err.code, err.message, wait);
      return fail(res.status === 429 ? 'rate_limited' : res.status >= 500 ? 'upstream' : 'bad_response', undefined, wait);
    }
    if (!isDraftResponse(body)) return fail('bad_response');
    return { ok: true, response: body };
  } catch {
    if (opt.signal?.aborted) return fail('aborted');
    if (timeout.signal.aborted) return fail('timeout');
    return fail('network');
  } finally {
    clearTimeout(timer);
    opt.signal?.removeEventListener('abort', onAbort);
  }
}
