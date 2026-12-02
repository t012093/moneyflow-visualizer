import Anthropic from '@anthropic-ai/sdk';
import type {
  BetaMessage,
  BetaRawMessageStreamEvent,
  BetaUsage,
  MessageCreateParamsBase,
  MessageCreateParamsNonStreaming
} from '@anthropic-ai/sdk/resources/beta/messages/messages';

/**
 * AI（Claude の Messages API）を呼ぶところ。
 * チャットと下書きは、この ModelClient だけを通して呼ぶ。テストでは、にせの ModelClient に差し替える。
 */

/** 少しずつ届く答え。イベントを順に読み、最後に finalMessage() で全体を受け取る */
export interface ModelStream extends AsyncIterable<BetaRawMessageStreamEvent> {
  finalMessage(): Promise<BetaMessage>;
}

export interface ModelClient {
  /** 逐次表示で呼ぶ（チャット） */
  stream(params: MessageCreateParamsBase, options: { signal: AbortSignal }): ModelStream;
  /**
   * 1回で全体を受け取る（下書き）。決まった形（output_config.format）の読み取りは呼ぶ側が行う。
   * SDK の parse() は、stop_reason を見る前に読み取ろうとして、途中で切れた答えで例外を投げるため使わない。
   */
  create(params: MessageCreateParamsNonStreaming, options: { signal: AbortSignal }): Promise<BetaMessage>;
}

/** テストで、本物の SDK を、にせの通信（fetch）で動かすための指定 */
export interface ClientTestOptions {
  apiKey?: string;
  baseURL?: string;
  fetch?: (url: string | URL | Request, init?: RequestInit) => Promise<Response>;
  maxRetries?: number;
}

/** 本物の Anthropic クライアントで作る。鍵は ANTHROPIC_API_KEY（など）から SDK が読む */
export function createAnthropicClient(opts: { timeoutMs: number } & ClientTestOptions): ModelClient {
  // 再試行は SDK の既定（2回）に任せる。待ち時間の上限は、チャット全体の制限時間に合わせる
  const { timeoutMs, ...rest } = opts;
  const client = new Anthropic({ timeout: timeoutMs, ...rest });
  return {
    stream: (params, options) => client.beta.messages.stream(params, options),
    create: (params, options) => client.beta.messages.create(params, options)
  };
}

/**
 * 安全上の理由でモデルが答えを控えたとき、API側で別のモデルに引き継ぐ指定（サーバー側のフォールバック）。
 * 公式の説明（Refusals and fallback）で引き継ぎ先があるとされるモデル（下の名前の並び）にだけ付ける。
 * Haiku には引き継ぎ先がなく、古いモデルには、この仕組みの対象になる断り方がないため付けない。
 */
export function fallbackParams(model: string): { betas: ['server-side-fallback-2026-07-01']; fallbacks: 'default' } | Record<string, never> {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
}

/** 1回の呼び出しで使ったトークン数（ログと画面への報告用） */
export interface UsageCount {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** 別のモデルに引き継がれたときの、答えたモデル */
  fallbackModel?: string;
}

/**
 * 返事の usage を数にする。
 * 引き継ぎが起きた回は、いちばん上の数は答えたモデルの分だけなので、usage.iterations（断ったモデルの分も含む、試みごとの記録）を足し合わせる。
 */
export function readUsage(u: BetaUsage | null | undefined): UsageCount {
  const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  if (!u) return zero;
  const its = (u.iterations ?? []).filter(i => i.type === 'message' || i.type === 'fallback_message');
  const fb = its.find(i => i.type === 'fallback_message');
  const rows: Array<{ input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }> = fb ? its : [u];
  const sum = rows.reduce(
    (s, r) => ({
      input: s.input + (r.input_tokens ?? 0),
      output: s.output + (r.output_tokens ?? 0),
      cacheRead: s.cacheRead + (r.cache_read_input_tokens ?? 0),
      cacheWrite: s.cacheWrite + (r.cache_creation_input_tokens ?? 0)
    }),
    zero
  );
  return fb ? { ...sum, fallbackModel: String(fb.model) } : sum;
}

/** SDK の API のエラーか（再試行の判断と、エラーの言い分けに使う） */
export const isApiError = (e: unknown): e is InstanceType<typeof Anthropic.APIError> => e instanceof Anthropic.APIError;
