import { todayJst } from './text.ts';

/**
 * 使いすぎを防ぐしくみ。時計は外から渡せる（テストで時間を進めるため）。
 */

export type Take = { ok: true; remaining: number } | { ok: false; retryAfterSec: number };

/**
 * 1人（キー＝IPアドレス）ごとのトークンバケツ。
 * window ミリ秒のあいだに capacity 回まで。使った分は少しずつ（window / capacity ごとに1回分）戻る。
 */
export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  private readonly capacity: number;
  /** 1ミリ秒あたりに戻る量 */
  private readonly rate: number;
  private readonly now: () => number;
  private readonly maxKeys: number;

  constructor(opts: { capacity: number; windowMs: number; now?: () => number; maxKeys?: number }) {
    this.capacity = Math.max(1, opts.capacity);
    this.rate = this.capacity / Math.max(1, opts.windowMs);
    this.now = opts.now ?? Date.now;
    this.maxKeys = opts.maxKeys ?? 50000;
  }

  take(key: string): Take {
    const t = this.now();
    const b = this.buckets.get(key);
    const tokens = b ? Math.min(this.capacity, b.tokens + (t - b.at) * this.rate) : this.capacity;
    if (tokens < 1) {
      this.buckets.set(key, { tokens, at: t });
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((1 - tokens) / this.rate / 1000)) };
    }
    // 使った順に並べ直す（あふれたときに、古いものから捨てる）
    this.buckets.delete(key);
    this.buckets.set(key, { tokens: tokens - 1, at: t });
    if (this.buckets.size > this.maxKeys) this.prune(t);
    return { ok: true, remaining: Math.floor(tokens - 1) };
  }

  /** いっぱいまで戻ったバケツを捨てる。それでも多すぎるときは、長く使っていないものから捨てる */
  private prune(t: number): void {
    for (const [k, b] of this.buckets) {
      if (b.tokens + (t - b.at) * this.rate >= this.capacity) this.buckets.delete(k);
    }
    for (const k of this.buckets.keys()) {
      if (this.buckets.size <= this.maxKeys) break;
      this.buckets.delete(k);
    }
  }

  get size(): number {
    return this.buckets.size;
  }
}

/** 全体で1日（日本時間）に受け付ける回数。日付が変わると0に戻る */
export class DailyCap {
  private day = '';
  private count = 0;
  private readonly limit: number;
  private readonly now: () => number;

  constructor(opts: { limit: number; now?: () => number }) {
    this.limit = opts.limit;
    this.now = opts.now ?? Date.now;
  }

  take(): Take {
    const t = this.now();
    const day = todayJst(new Date(t));
    if (day !== this.day) {
      this.day = day;
      this.count = 0;
    }
    if (this.count >= this.limit) {
      // 日本時間の次の0時まで
      const nextMidnightUtc = Date.parse(day + 'T00:00:00+09:00') + 86400e3;
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((nextMidnightUtc - t) / 1000)) };
    }
    this.count++;
    return { ok: true, remaining: this.limit - this.count };
  }

  get used(): number {
    return this.count;
  }
}
