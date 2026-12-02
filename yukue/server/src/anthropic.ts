import Anthropic from '@anthropic-ai/sdk';
import type { ParsedBetaMessage } from '@anthropic-ai/sdk/lib/beta-parser';
import type {
  BetaMessage,
  BetaRawMessageStreamEvent,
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
  /** 決まった形（output_config.format）の答えを受け取る（下書き） */
  parse(params: MessageCreateParamsNonStreaming, options: { signal: AbortSignal }): Promise<ParsedBetaMessage<unknown>>;
}

/** 本物の Anthropic クライアントで作る。鍵は ANTHROPIC_API_KEY（など）から SDK が読む */
export function createAnthropicClient(opts: { timeoutMs: number }): ModelClient {
  // 再試行は SDK の既定（2回）に任せる。待ち時間の上限は、チャット全体の制限時間に合わせる
  const client = new Anthropic({ timeout: opts.timeoutMs });
  return {
    stream: (params, options) => client.beta.messages.stream(params, options),
    parse: (params, options) => client.beta.messages.parse(params, options)
  };
}

/**
 * 安全上の理由でモデルが答えを控えたとき、API側で別のモデルに引き継ぐ指定（サーバー側のフォールバック）。
 * Haiku はこの仕組みに対応していないので付けない。
 */
export function fallbackParams(model: string): { betas: ['server-side-fallback-2026-07-01']; fallbacks: 'default' } | Record<string, never> {
  return /^claude-haiku/.test(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
}

/** SDK の API のエラーか（再試行の判断と、エラーの言い分けに使う） */
export const isApiError = (e: unknown): e is InstanceType<typeof Anthropic.APIError> => e instanceof Anthropic.APIError;
