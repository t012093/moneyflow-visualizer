import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Prices } from './limits.ts';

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
    /** 道具の結果をAIに渡すときの上限（文字数、1つの結果あたり） */
    maxToolResultChars: number;
    /** 1回の質問で、道具の結果としてAIに渡す文字数の合計の上限 */
    maxToolResultTotalChars: number;
    /** 1回の質問にかけてよい時間（ミリ秒） */
    timeoutMs: number;
    /** 使った量を額にするときの料金（100万トークンあたりのドル）。既定は docs/server.md の「費用」の表の値 */
    prices: Prices;
    /** AIを呼ぶ前に額を取っておくとき、まだ API に数えられていない文を、1字あたり何トークンと見込むか */
    tokensPerChar: number;
  };
  limits: {
    /** 送ってよいやりとりの件数・1件の文字数・設定の要約の文字数 */
    maxMessages: number;
    maxMessageChars: number;
    maxProfileChars: number;
    /** 受け取る本文の大きさ（バイト） */
    maxBodyBytes: number;
    /** 1人（IPv4 はアドレス、IPv6 は /64）あたり：window 秒のあいだに rate 回まで（chat と draft の合計） */
    rate: number;
    rateWindowSec: number;
    /** 全体で1日（日本時間）に受け付ける chat と draft の回数 */
    daily: number;
    /** 全体で1日（日本時間）に使ってよい額（ドル）。AIを呼ぶたびに、API が返した使った量から数える */
    dailyBudgetUsd: number;
    /** 1人が1日に使える分：全体の回数と額に対する割合（%） */
    clientSharePct: number;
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

/** 小数も受ける数の設定（料金・額） */
function num(env: NodeJS.ProcessEnv, name: string, def: number, min: number, max: number): number {
  const raw = env[name];
  if (raw == null || raw.trim() === '') return def;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} は数で指定してください（いまの値：${raw}）`);
  return Math.min(max, Math.max(min, n));
}

/**
 * 画面のある場所の一覧。ブラウザーが送ってくる Origin は「https://名前.github.io」のように、最初の / の前までなので、
 * アドレス欄のものをそのまま入れても（リポジトリの名前や、最後の / が付いていても）合うように、そこまでにする。
 * 場所として読めないものは、起動のときに言って止める（だれも呼べないまま動いているのに気づけないことがないように）
 */
function origins(raw: string | undefined): string[] {
  const out = new Set<string>();
  for (const s of (raw ?? '').split(',').map(x => x.trim()).filter(Boolean)) {
    const url = URL.canParse(s) ? new URL(s) : null;
    if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`YUKUE_ALLOWED_ORIGINS は、画面の場所を https:// から書いてください（例：https://yukue.example.jp。いまの値：${s}）`);
    out.add(url.origin);
  }
  return [...out];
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
      maxToolResultTotalChars: int(env, 'YUKUE_CHAT_TOOL_RESULTS_TOTAL_CHARS', 32000, 1000, 400000),
      timeoutMs: int(env, 'YUKUE_CHAT_TIMEOUT_MS', 90000, 5000, 600000),
      prices: {
        input: num(env, 'YUKUE_PRICE_INPUT', 4, 0, 1000),
        cacheWrite: num(env, 'YUKUE_PRICE_CACHE_WRITE', 5, 0, 1000),
        cacheRead: num(env, 'YUKUE_PRICE_CACHE_READ', 0.2, 0, 1000),
        output: num(env, 'YUKUE_PRICE_OUTPUT', 20, 0, 1000)
      },
      tokensPerChar: num(env, 'YUKUE_TOKENS_PER_CHAR', 1, 0.1, 10)
    },
    limits: {
      maxMessages: 20,
      maxMessageChars: 2000,
      maxProfileChars: 600,
      maxBodyBytes: int(env, 'YUKUE_MAX_BODY_BYTES', 64 * 1024, 4096, 1024 * 1024),
      rate: int(env, 'YUKUE_RATE_LIMIT', 20, 1, 100000),
      rateWindowSec: int(env, 'YUKUE_RATE_WINDOW_SEC', 600, 1, 86400),
      daily: int(env, 'YUKUE_DAILY_LIMIT', 2000, 1, 10000000),
      dailyBudgetUsd: num(env, 'YUKUE_DAILY_BUDGET_USD', 10, 0.01, 1000000),
      clientSharePct: num(env, 'YUKUE_CLIENT_DAILY_SHARE_PCT', 5, 0.1, 100),
      mcpRate: int(env, 'YUKUE_MCP_RATE_LIMIT', 120, 1, 100000),
      mcpRateWindowSec: int(env, 'YUKUE_MCP_RATE_WINDOW_SEC', 60, 1, 86400)
    },
    allowedOrigins: origins(env.YUKUE_ALLOWED_ORIGINS),
    trustProxy: int(env, 'YUKUE_TRUST_PROXY', 0, 0, 10)
  };
}
