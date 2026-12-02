import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APIUserAbortError } from '@anthropic-ai/sdk';
import type { ParsedBetaMessage } from '@anthropic-ai/sdk/lib/beta-parser';
import type { BetaMessage, BetaRawMessageStreamEvent, MessageCreateParamsBase, MessageCreateParamsNonStreaming } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { ModelClient, ModelStream } from '../src/anthropic.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { DataStore } from '../src/data.ts';
import type { ToolContext } from '../src/tools.ts';

/** テスト用のデータ（実際のデータから切り出したもの＋テスト用の数件） */
export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/data');

export const TODAY = '2026-12-02';

/** テスト用データを一時フォルダーに写す。drop に挙げたファイル・フォルダーは消す */
export function tempData(drop: string[] = []): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-server-'));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  for (const rel of drop) rmSync(join(dir, rel), { recursive: true, force: true });
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export const quietLog = (): ((m: string) => void) & { lines: string[] } => {
  const lines: string[] = [];
  const f = (m: string) => {
    lines.push(m);
  };
  return Object.assign(f, { lines });
};

export function store(dir = FIXTURE_DIR, log = quietLog()): DataStore {
  return new DataStore({ dir, checkIntervalMs: 0, log });
}

export const ctx = (data: DataStore, today = TODAY): ToolContext => ({ data, today });

/** 環境変数を空にして読んだ設定（既定の値）に、上書きを重ねる */
export function testConfig(patch: { chat?: Partial<Config['chat']>; limits?: Partial<Config['limits']>; allowedOrigins?: string[]; dataDir?: string } = {}): Config {
  const base = loadConfig({});
  return {
    ...base,
    dataDir: patch.dataDir ?? FIXTURE_DIR,
    hasKey: true,
    chat: { ...base.chat, ...patch.chat },
    limits: { ...base.limits, ...patch.limits },
    allowedOrigins: patch.allowedOrigins ?? base.allowedOrigins
  };
}

/* ---------- にせの Anthropic クライアント ---------- */

/** 1回分の返事。content は返事の中身（text・tool_use・thinking・fallback など） */
export interface FakeTurn {
  content: Record<string, unknown>[];
  stop_reason: string;
  /** usage の上書き（iterations など、数でないものも入れられる） */
  usage?: Record<string, unknown>;
  /** イベントを流している途中で、この例外を投げる（JSON が読めない・通信が切れた などのまね） */
  throwInStream?: Error;
  /** parse（下書き）で返す parsed_output */
  parsed?: unknown;
}

export const text = (t: string) => ({ type: 'text', text: t, citations: null });
export const toolUse = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input });

function toMessage(turn: FakeTurn, model: string, n: number): BetaMessage {
  return {
    id: `msg_fake_${n}`,
    type: 'message',
    role: 'assistant',
    model,
    content: turn.content,
    stop_reason: turn.stop_reason,
    stop_sequence: null,
    stop_details: turn.stop_reason === 'refusal' ? { type: 'refusal', category: null, explanation: null } : null,
    container: null,
    context_management: null,
    usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 50, cache_creation_input_tokens: 10, ...turn.usage }
  } as unknown as BetaMessage;
}

/** 返事を、本物と同じ並びのストリームのイベントにする */
function toEvents(msg: BetaMessage): BetaRawMessageStreamEvent[] {
  const ev: Record<string, unknown>[] = [{ type: 'message_start', message: { ...msg, content: [], stop_reason: null } }];
  msg.content.forEach((b, index) => {
    const block = b as unknown as Record<string, unknown>;
    if (block.type === 'text') {
      ev.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '', citations: null } });
      const s = String(block.text);
      for (let i = 0; i < s.length; i += 6) ev.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: s.slice(i, i + 6) } });
    } else if (block.type === 'tool_use') {
      ev.push({ type: 'content_block_start', index, content_block: { ...block, input: {} } });
      ev.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
    } else {
      ev.push({ type: 'content_block_start', index, content_block: block });
    }
    ev.push({ type: 'content_block_stop', index });
  });
  ev.push({ type: 'message_delta', delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: msg.usage.output_tokens } });
  ev.push({ type: 'message_stop' });
  return ev as unknown as BetaRawMessageStreamEvent[];
}

export interface FakeClient extends ModelClient {
  /** stream に渡されたもの（そのときの写し） */
  calls: MessageCreateParamsBase[];
  /** parse に渡されたもの */
  parseCalls: MessageCreateParamsNonStreaming[];
}

/** 決まった返事を順に返す、にせのクライアント */
export function fakeClient(turns: FakeTurn[] | ((params: MessageCreateParamsBase, i: number) => FakeTurn)): FakeClient {
  const calls: MessageCreateParamsBase[] = [];
  const parseCalls: MessageCreateParamsNonStreaming[] = [];
  const next = (params: MessageCreateParamsBase, i: number): FakeTurn => {
    const t = typeof turns === 'function' ? turns(params, i) : turns[i];
    if (!t) throw new Error(`にせのクライアント：${i + 1}回目の返事が用意されていません`);
    return t;
  };
  return {
    calls,
    parseCalls,
    stream(params, { signal }): ModelStream {
      calls.push(structuredClone(params));
      const i = calls.length - 1;
      const turn = next(params, i);
      const msg = toMessage(turn, params.model, i + 1);
      const events = toEvents(msg);
      return {
        async *[Symbol.asyncIterator]() {
          for (const [k, e] of events.entries()) {
            if (signal.aborted) throw new APIUserAbortError();
            if (turn.throwInStream && k === 1) throw turn.throwInStream;
            yield e;
            await new Promise(r => setImmediate(r));
          }
        },
        finalMessage: async () => {
          if (turn.throwInStream) throw turn.throwInStream;
          return msg;
        }
      };
    },
    async parse(params, { signal }): Promise<ParsedBetaMessage<unknown>> {
      parseCalls.push(params);
      if (signal.aborted) throw new APIUserAbortError();
      const turn = next(params, parseCalls.length - 1 + calls.length);
      return { ...toMessage(turn, params.model, parseCalls.length), parsed_output: turn.parsed ?? null } as ParsedBetaMessage<unknown>;
    }
  };
}
