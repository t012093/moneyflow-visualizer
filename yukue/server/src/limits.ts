import { isIPv4, isIPv6 } from 'node:net';
import type { UsageCount } from './anthropic.ts';
import { todayJst } from './text.ts';

/**
 * 使いすぎを防ぐしくみ。時計は外から渡せる（テストで時間を進めるため）。
 * どれも「受け付けられるか」を見る（数えない）ことと、「受け付けた」ときに数えることを分けてある。
 * 受け付ける前に断ったもの（形がちがう・大きすぎる・許可していない画面から）は、だれの分も減らさないため。
 */

export type Take = { ok: true; remaining: number } | { ok: false; retryAfterSec: number };

/**
 * 1人（キー＝clientKey）ごとのトークンバケツ。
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

  /** いまの残り（戻った分を足したもの） */
  private level(key: string, t: number): number {
    const b = this.buckets.get(key);
    return b ? Math.min(this.capacity, b.tokens + (t - b.at) * this.rate) : this.capacity;
  }

  private refusal(tokens: number): Take {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((1 - tokens) / this.rate / 1000)) };
  }

  /** 1回分があるかだけを見る（数えない） */
  peek(key: string): Take {
    const tokens = this.level(key, this.now());
    return tokens < 1 ? this.refusal(tokens) : { ok: true, remaining: Math.floor(tokens - 1) };
  }

  /** 1回分を使う。なければ使わずに断る */
  take(key: string): Take {
    const t = this.now();
    const tokens = this.level(key, t);
    if (tokens < 1) return this.refusal(tokens);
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

/* ---------- 呼んだ人の数え方 ---------- */

/** IPv6 のアドレスを8つの16ビットの数にする。読めなければ null */
function v6Groups(addr: string): number[] | null {
  if (!isIPv6(addr)) return null;
  let s = addr;
  // 末尾が IPv4 の書き方（::ffff:192.0.2.1 など）なら、16ビット2つに直す
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    s = s.slice(0, v4.index) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16);
  }
  const cut = s.indexOf('::');
  const head = (cut < 0 ? s : s.slice(0, cut)).split(':').filter(Boolean);
  const tail = cut < 0 ? [] : s.slice(cut + 2).split(':').filter(Boolean);
  const groups = [...head, ...Array<string>(cut < 0 ? 0 : 8 - head.length - tail.length).fill('0'), ...tail].map(g => parseInt(g, 16));
  return groups.length === 8 && groups.every(g => g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * 書かれたアドレスから、IPアドレスだけを取り出す（[2001:db8::1]:443・192.0.2.1:8080・fe80::1%eth0 の形も読む）。
 * IPアドレスとして読めなければ null
 */
export function parseIp(raw: string): string | null {
  let s = raw.trim();
  const bracket = /^\[([^\]]+)\](?::\d+)?$/.exec(s);
  if (bracket) s = bracket[1]!;
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(s)) s = s.slice(0, s.lastIndexOf(':'));
  s = s.replace(/%.*$/, '');
  return isIPv4(s) || isIPv6(s) ? s : null;
}

/**
 * 使いすぎの数えに使う、呼んだ人のキー。
 * IPv4 はアドレスそのもの。IPv6 は前半の64ビット（/64）でまとめる：アドレスの後半を変えるだけで別の人として数えられ、
 * 上限を逃れられることがないようにするため。IPv4 を IPv6 の形で書いたもの（::ffff:192.0.2.1）は IPv4 として数える。
 * IPアドレスとして読めないものは、そのままキーにする。
 */
export function clientKey(addr: string): string {
  const ip = parseIp(addr);
  if (!ip) return addr;
  if (isIPv4(ip)) return ip;
  const g = v6Groups(ip);
  if (!g) return ip;
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return [g[6]! >> 8, g[6]! & 255, g[7]! >> 8, g[7]! & 255].join('.');
  return g.slice(0, 4).map(x => x.toString(16)).join(':') + '::/64';
}

/* ---------- 1日の分 ---------- */

/** 日本時間の次の0時までの秒数 */
export function secondsToJstMidnight(t: number): number {
  const nextMidnightUtc = Date.parse(todayJst(new Date(t)) + 'T00:00:00+09:00') + 86400e3;
  return Math.max(1, Math.ceil((nextMidnightUtc - t) / 1000));
}

/** 全体で1日（日本時間）に受け付ける回数。日付が変わると0に戻る（DayAllowance の中で、全体の回数を数える） */
export class DailyCap {
  private day = '';
  private count = 0;
  private readonly limit: number;
  private readonly now: () => number;

  constructor(opts: { limit: number; now?: () => number }) {
    this.limit = opts.limit;
    this.now = opts.now ?? Date.now;
  }

  /** 1回分があるかだけを見る（数えない） */
  peek(): Take {
    const t = this.now();
    const day = todayJst(new Date(t));
    if (day !== this.day) {
      this.day = day;
      this.count = 0;
    }
    return this.count >= this.limit ? { ok: false, retryAfterSec: secondsToJstMidnight(t) } : { ok: true, remaining: this.limit - this.count - 1 };
  }

  take(): Take {
    const r = this.peek();
    if (r.ok) this.count++;
    return r;
  }

  get used(): number {
    this.peek();
    return this.count;
  }
}

/** 100万トークンあたりの料金（ドル）。docs/server.md の「費用」の表 */
export interface Prices {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/** 使った量を、料金の表でドルにする */
export function costUsd(u: Pick<UsageCount, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>, p: Prices): number {
  return (u.input * p.input + u.cacheWrite * p.cacheWrite + u.cacheRead * p.cacheRead + u.output * p.output) / 1e6;
}

export interface DayAllowanceOptions {
  /** 全体で1日に受け付ける回数（「AIに聞く」と下書きの合計） */
  requests: number;
  /** 全体で1日に使ってよい額（ドル）。AIを呼ぶたびに、API が返した使った量から数える */
  budgetUsd: number;
  /** 1人（clientKey）が1日に使える分。全体の回数と額に対する割合（0.05 なら5%） */
  clientShare: number;
  /** 取っておいた額が多くて入らないときに、待ってもらう秒数（動いている呼び出しが終わるまでの時間の上限） */
  busyRetrySec?: number;
  now?: () => number;
  /** 覚えておく人数の上限 */
  maxKeys?: number;
}

/**
 * だめなときの理由。all：全体の1日の分／client：その人の1日の分。
 * busy：使い切ってはいないが、いま動いている呼び出しのために取っておいた額と合わせると入らない（それが終われば入る）
 */
export type DayRefusal = { ok: false; scope: 'all' | 'client'; retryAfterSec: number; busy?: true };
export type DayCheck = { ok: true } | DayRefusal;

/** AIを1回呼ぶために取っておいた額。呼び終えたら settle で、実際に使った額に置きかえる */
export interface Hold {
  readonly key: string;
  readonly usd: number;
  /** 取った日（日付が変わったあとで置きかえるときは、取っておいた分を引かない。0時に0に戻っているため） */
  readonly day: string;
  settled: boolean;
}

/** 小数の足し引きの誤差を見ないための幅（ドル） */
const EPS = 1e-9;

/**
 * 1日（日本時間）の分。全体の回数と額、1人ごとの回数と額を数え、日付が変わると0に戻す。
 * 回数は受け付けたときに1つ数える。額は、AIを呼ぶ前に、その1回にかかりうる額を取っておき（hold）、
 * 使った額と取っておいた額の合計が上限を超えるときは呼ばせない。呼び終えたら、実際に使った額に置きかえる（settle）。
 * こうしておくと、同時にたくさん届いても、まだ数が返ってきていない呼び出しの分まで数えたうえで止められる。
 */
export class DayAllowance {
  private day = '';
  private spent = 0;
  /** 動いている呼び出しのために取っておいた額（全体） */
  private held = 0;
  /** 全体の回数 */
  private readonly total: DailyCap;
  private readonly clients = new Map<string, { count: number; spent: number; held: number }>();
  readonly requests: number;
  readonly budgetUsd: number;
  /** 1人が1日に受け付けてもらえる回数と、使える額 */
  readonly clientRequests: number;
  readonly clientBudgetUsd: number;
  private readonly busyRetrySec: number;
  private readonly now: () => number;
  private readonly maxKeys: number;

  constructor(opts: DayAllowanceOptions) {
    this.requests = Math.max(1, opts.requests);
    this.budgetUsd = Math.max(0, opts.budgetUsd);
    const share = Math.min(1, Math.max(0, opts.clientShare));
    this.clientRequests = Math.max(1, Math.floor(this.requests * share));
    this.clientBudgetUsd = this.budgetUsd * share;
    this.busyRetrySec = Math.max(1, Math.ceil(opts.busyRetrySec ?? 60));
    this.now = opts.now ?? Date.now;
    this.maxKeys = opts.maxKeys ?? 50000;
    this.total = new DailyCap({ limit: this.requests, now: this.now });
  }

  /** 日付が変わっていたら0に戻す。いまの時刻を返す */
  private roll(): number {
    const t = this.now();
    const day = todayJst(new Date(t));
    if (day !== this.day) {
      this.day = day;
      this.spent = 0;
      this.held = 0;
      this.clients.clear();
    }
    return t;
  }

  private client(key: string): { count: number; spent: number; held: number } {
    let c = this.clients.get(key);
    if (c) {
      // 使った順に並べ直す（あふれたときに、長く使っていない人から忘れる）
      this.clients.delete(key);
    } else c = { count: 0, spent: 0, held: 0 };
    this.clients.set(key, c);
    if (this.clients.size > this.maxKeys) {
      // 呼び出しが動いている人は忘れない（取っておいた額を、あとで正しく戻すため）
      for (const [k, v] of this.clients) {
        if (this.clients.size <= this.maxKeys) break;
        if (v.held <= EPS && k !== key) this.clients.delete(k);
      }
    }
    return c;
  }

  /**
   * 額 usd を取っておけるか。spent：使った額、held：取っておいた額、budget：上限。
   * 使った額だけで入らない → 使い切った。取っておいた額と合わせると入らない → いまは混んでいる
   */
  private static fit(spent: number, held: number, usd: number, budget: number): 'ok' | 'spent' | 'busy' {
    if (spent >= budget - EPS || spent + usd > budget + EPS) return 'spent';
    if (spent + held + usd > budget + EPS) return 'busy';
    return 'ok';
  }

  /** 額 usd を取っておけるか（回数は見ない） */
  private money(key: string, usd: number, t: number): DayCheck {
    const c = this.clients.get(key) ?? { count: 0, spent: 0, held: 0 };
    const all = DayAllowance.fit(this.spent, this.held, usd, this.budgetUsd);
    if (all === 'spent') return { ok: false, scope: 'all', retryAfterSec: secondsToJstMidnight(t) };
    const mine = DayAllowance.fit(c.spent, c.held, usd, this.clientBudgetUsd);
    if (mine === 'spent') return { ok: false, scope: 'client', retryAfterSec: secondsToJstMidnight(t) };
    if (mine === 'busy') return { ok: false, scope: 'client', retryAfterSec: this.busyRetrySec, busy: true };
    if (all === 'busy') return { ok: false, scope: 'all', retryAfterSec: this.busyRetrySec, busy: true };
    return { ok: true };
  }

  private place(key: string, usd: number): Hold {
    const amount = Math.max(0, usd);
    this.held += amount;
    this.client(key).held += amount;
    return { key, usd: amount, day: this.day, settled: false };
  }

  /** 新しく受け付けられるか（数えない）。usd：最初の呼び出しのために取っておく額 */
  check(key: string, usd = 0): DayCheck {
    const t = this.roll();
    const c = this.clients.get(key);
    if (!this.total.peek().ok) return { ok: false, scope: 'all', retryAfterSec: secondsToJstMidnight(t) };
    if ((c?.count ?? 0) >= this.clientRequests) return { ok: false, scope: 'client', retryAfterSec: secondsToJstMidnight(t) };
    return this.money(key, usd, t);
  }

  /** 受け付ける。受け付けられるときだけ、全体とその人の回数を1つ数え、最初の呼び出しの分の額 usd を取っておく */
  admit(key: string, usd = 0): { ok: true; hold: Hold } | DayRefusal {
    const r = this.check(key, usd);
    if (!r.ok) return r;
    this.total.take();
    this.client(key).count++;
    return { ok: true, hold: this.place(key, usd) };
  }

  /** 受け付けた質問の途中で、次の呼び出しの分の額 usd を取っておく（回数は受け付けたときに数えてある） */
  hold(key: string, usd: number): { ok: true; hold: Hold } | DayRefusal {
    const r = this.money(key, usd, this.roll());
    if (!r.ok) return r;
    return { ok: true, hold: this.place(key, usd) };
  }

  /**
   * 取っておいた額を、実際に使った額 usd に置きかえる。
   * usd が null（使った量が返ってこなかった：失敗・中断・時間切れ）のときは、取っておいた額をそのまま使ったことにする。
   * 0 なら、呼ばなかった（取り消し）
   */
  settle(h: Hold, usd: number | null): void {
    if (h.settled) return;
    h.settled = true;
    this.roll();
    const c = this.client(h.key);
    if (h.day === this.day) {
      this.held = Math.max(0, this.held - h.usd);
      c.held = Math.max(0, c.held - h.usd);
    }
    const used = usd == null ? h.usd : Math.max(0, usd);
    this.spent += used;
    c.spent += used;
  }

  /** 取っておかずに、使った額を足す */
  spend(key: string, usd: number): void {
    if (!(usd > 0)) return;
    this.roll();
    this.spent += usd;
    this.client(key).spent += usd;
  }

  /** 額 usd の呼び出しを、いま始めてよいか（見るだけ。取っておかない） */
  allows(key: string, usd = 0): boolean {
    return this.money(key, usd, this.roll()).ok;
  }

  /** きょう受け付けた回数（全体） */
  get used(): number {
    return this.total.used;
  }

  /** きょう使った額（全体、ドル） */
  get spentUsd(): number {
    this.roll();
    return this.spent;
  }

  /** いま動いている呼び出しのために取っておいた額（全体、ドル） */
  get heldUsd(): number {
    this.roll();
    return this.held;
  }

  /** 覚えている人数 */
  get size(): number {
    return this.clients.size;
  }
}
