import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 設定（環境変数）。どれも任意で、ないときは既定の値を使う。
 * 一覧と意味は yukue/docs/server.md にある。
 */

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

export interface Config {
  host: string;
  port: number;
  /** yukue/data の場所 */
  dataDir: string;
  /** AIの鍵が設定されているか（ANTHROPIC_API_KEY か ANTHROPIC_AUTH_TOKEN） */
  hasKey: boolean;
  chat: {
    model: string;
    effort: Effort;
    /** 1回の質問でAIを呼ぶ回数の上限 */
    maxTurns: number;
    /** AIを1回呼ぶときの出力の上限（考える分を含む） */
    maxTokens: number;
    /** 道具の結果をAIに渡すときの上限（文字数） */
    maxToolResultChars: number;
    /** 1回の質問にかけてよい時間（ミリ秒） */
    timeoutMs: number;
  };
  limits: {
    /** 送ってよいやりとりの件数・1件の文字数・設定の要約の文字数 */
    maxMessages: number;
    maxMessageChars: number;
    maxProfileChars: number;
    /** 受け取る本文の大きさ（バイト） */
    maxBodyBytes: number;
    /** 1人（IPアドレス）あたり：window 秒のあいだに rate 回まで（chat と draft の合計） */
    rate: number;
    rateWindowSec: number;
    /** 全体で1日（日本時間）に受け付ける chat と draft の回数 */
    daily: number;
    /** MCP の受け口：1人あたり window 秒のあいだに rate 回まで */
    mcpRate: number;
    mcpRateWindowSec: number;
  };
  /** 画面のある場所（Origin）。ここに並べたものだけがブラウザーから呼べる */
  allowedOrigins: string[];
  /** 手前にいる中継（ロードバランサーなど）の数。0 なら X-Forwarded-For を見ない */
  trustProxy: number;
}

const here = dirname(fileURLToPath(import.meta.url));
/** 既定の yukue/data（このパッケージから見て ../data） */
export const DEFAULT_DATA_DIR = resolve(here, '../../data');

function int(env: NodeJS.ProcessEnv, name: string, def: number, min: number, max: number): number {
  const raw = env[name];
  if (raw == null || raw.trim() === '') return def;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} は数で指定してください（いまの値：${raw}）`);
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const effortRaw = (env.YUKUE_CHAT_EFFORT ?? 'low').trim() as Effort;
  if (!EFFORTS.includes(effortRaw)) throw new Error(`YUKUE_CHAT_EFFORT は ${EFFORTS.join('・')} のどれかにしてください（いまの値：${effortRaw}）`);
  return {
    host: env.HOST?.trim() || '127.0.0.1',
    port: int(env, 'PORT', 8787, 0, 65535),
    dataDir: env.YUKUE_DATA_DIR?.trim() ? resolve(env.YUKUE_DATA_DIR.trim()) : DEFAULT_DATA_DIR,
    hasKey: !!(env.ANTHROPIC_API_KEY?.trim() || env.ANTHROPIC_AUTH_TOKEN?.trim()),
    chat: {
      model: env.YUKUE_CHAT_MODEL?.trim() || 'claude-opus-5-5',
      effort: effortRaw,
      maxTurns: int(env, 'YUKUE_CHAT_MAX_TURNS', 6, 1, 12),
      maxTokens: int(env, 'YUKUE_CHAT_MAX_TOKENS', 8000, 1000, 64000),
      maxToolResultChars: int(env, 'YUKUE_CHAT_TOOL_RESULT_CHARS', 8000, 1000, 50000),
      timeoutMs: int(env, 'YUKUE_CHAT_TIMEOUT_MS', 90000, 5000, 600000)
    },
    limits: {
      maxMessages: 20,
      maxMessageChars: 2000,
      maxProfileChars: 600,
      maxBodyBytes: int(env, 'YUKUE_MAX_BODY_BYTES', 64 * 1024, 4096, 1024 * 1024),
      rate: int(env, 'YUKUE_RATE_LIMIT', 20, 1, 100000),
      rateWindowSec: int(env, 'YUKUE_RATE_WINDOW_SEC', 600, 1, 86400),
      daily: int(env, 'YUKUE_DAILY_LIMIT', 2000, 1, 10000000),
      mcpRate: int(env, 'YUKUE_MCP_RATE_LIMIT', 120, 1, 100000),
      mcpRateWindowSec: int(env, 'YUKUE_MCP_RATE_WINDOW_SEC', 60, 1, 86400)
    },
    allowedOrigins: (env.YUKUE_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map(s => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    trustProxy: int(env, 'YUKUE_TRUST_PROXY', 0, 0, 10)
  };
}
