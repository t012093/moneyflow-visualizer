import { promises as dns } from 'node:dns';
import { isIP } from 'node:net';
import { MAX_BODY_BYTES } from './config.ts';
import { isAllowed, parseRobots, type RobotsRules } from './robots.ts';
import { sha1 } from './text.ts';

/** URL ごとの前回の状態。条件付き取得（304）と、中身が変わったかの判定に使う。 */
export interface HttpState {
  [url: string]: { etag?: string; lastModified?: string; hash?: string; fetchedAt?: string };
}

export interface Page {
  /** 転送（リダイレクト）をたどったあとの、実際に本文を受け取ったURL */
  url: string;
  status: number;
  text: string;
  /** サーバーが「変更なし」（304）と答えた */
  notModified: boolean;
  /** 前回と中身がちがう（初回は true） */
  changed: boolean;
  /** 中身そのもの（binary を指定したときだけ。ZIP や PDF 用。このとき text は空） */
  bytes?: Uint8Array;
  /** サーバーが返した更新日時（Last-Modified ヘッダーのまま） */
  lastModified?: string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, url: string) {
    super(`HTTP ${status} ${url}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

export class RobotsDisallowed extends Error {
  constructor(url: string, why: string) {
    super(`robots.txt により取得しません（${why}）: ${url}`);
    this.name = 'RobotsDisallowed';
  }
}

/** 取りに行かない場所（https でない、手元やネットワークの内側を指す、転送が多すぎる、など）。 */
export class RefusedUrl extends Error {
  constructor(url: string, why: string) {
    super(`取りに行かない場所です（${why}）: ${url}`);
    this.name = 'RefusedUrl';
  }
}

/** 転送（リダイレクト）をたどる回数の上限。 */
export const MAX_REDIRECTS = 5;
/** robots.txt を読む大きさの上限。RFC 9309 は、少なくとも 500KiB までは読むことを求めている。それを超える分は読まない */
export const ROBOTS_MAX_BYTES = 512 * 1024;

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export interface ClientOptions {
  userAgent: string;
  minIntervalMs: number;
  timeoutMs: number;
  state: HttpState;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  respectRobots?: boolean;
  retries?: number;
  /**
   * ホスト名から、そのアドレスを引く。手元やネットワークの内側のアドレスなら取りに行かない。
   * 省くと、ふつうの名前の解決を使う。ただし通信相手（fetchImpl）を差し替えたときは、名前も引かない（テスト用）
   */
  resolve?: ((host: string) => Promise<string[]>) | null;
}

/** 文字コードは、HTTPヘッダー → XML宣言 → meta の順に見る。日本の官公庁サイトには Shift_JIS が残っている。 */
export function decodeBody(buf: Uint8Array, contentType: string | null): string {
  let charset = /charset\s*=\s*"?([\w-]+)/i.exec(contentType ?? '')?.[1];
  if (!charset) {
    const head = new TextDecoder('latin1').decode(buf.subarray(0, 2048));
    charset = /<\?xml[^>]*encoding\s*=\s*["']([\w-]+)["']/i.exec(head)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder((charset ?? 'utf-8').toLowerCase()).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

/** IPv4 のアドレスを数にする。 */
function v4(ip: string): number {
  return ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
}

/** IPv4 で、インターネットの上の相手ではないもの（手元、ネットワークの内側、リンクローカル、マルチキャストなど）。[先頭, ビット数] */
const V4_INSIDE: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]
];

/** IPv6 のアドレス（isIP が 6 と答えたもの）を、16ビットずつの8つの数にする。末尾に IPv4 を書いた形も読む。 */
function v6(a: string): number[] {
  let s = a;
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)?.[1];
  if (tail) {
    const n = v4(tail);
    s = `${s.slice(0, -tail.length)}${Math.floor(n / 65536).toString(16)}:${(n % 65536).toString(16)}`;
  }
  const [head = '', rest] = s.split('::');
  const h = head ? head.split(':') : [];
  if (rest === undefined) return h.map(p => parseInt(p, 16));
  const r = rest ? rest.split(':') : [];
  return [...h, ...Array<string>(8 - h.length - r.length).fill('0'), ...r].map(p => parseInt(p, 16));
}

/** 手元やネットワークの内側を指すアドレスか（IPv4・IPv6）。 */
export function isInsideAddress(ip: string): boolean {
  const a = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (isIP(a) === 4) {
    const n = v4(a);
    return V4_INSIDE.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits)));
  }
  if (isIP(a) !== 6) return true;
  const w = v6(a);
  const zero = (from: number, to: number) => w.slice(from, to).every(x => x === 0);
  // IPv4 を中に入れた形は、中の IPv4 で決める。::ffff:127.0.0.1 と ::ffff:7f00:1（同じもの）、::127.0.0.1、
  // ::ffff:0:127.0.0.1、64:ff9b::127.0.0.1（NAT64）。:: と ::1 も、この形として内側になる（0.0.0.0/8）
  const embedded =
    (zero(0, 5) && (w[5] === 0xffff || w[5] === 0)) || (zero(0, 4) && w[4] === 0xffff && w[5] === 0) || (w[0] === 0x64 && w[1] === 0xff9b && zero(2, 6));
  if (embedded) return isInsideAddress(`${w[6]! >> 8}.${w[6]! & 255}.${w[7]! >> 8}.${w[7]! & 255}`);
  // 6to4（2002::/16）は、2つ目と3つ目の数に IPv4 を入れている
  if (w[0] === 0x2002) return isInsideAddress(`${w[1]! >> 8}.${w[1]! & 255}.${w[2]! >> 8}.${w[2]! & 255}`);
  // fc00::/7（内側）、fe80::/10（リンクローカル）、fec0::/10（以前の内側）、ff00::/8（マルチキャスト）
  return (w[0]! & 0xfe00) === 0xfc00 || (w[0]! & 0xffc0) === 0xfe80 || (w[0]! & 0xffc0) === 0xfec0 || (w[0]! & 0xff00) === 0xff00;
}

/** 内側のネットワークで使われる名前（手元、ドットのない名前、.local など）。 */
const INSIDE_NAME = /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa)$/;

/**
 * そのURLを取りに行かない理由。よければ null。
 * 最初に頼んだURLにも、転送の先にも同じ決まりを当てる：https だけ、利用者名やパスワードを含まない、
 * 名前で書かれていて（番号で書かれたアドレスは使わない）、手元やネットワークの内側の名前ではない。
 */
export function refuseReason(u: URL): string | null {
  if (u.protocol !== 'https:') return 'https ではありません';
  if (u.username || u.password) return '利用者名やパスワードが入っています';
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (isIP(host)) return '名前ではなく、アドレスで書かれています';
  if (!host.includes('.') || INSIDE_NAME.test(host)) return '手元やネットワークの内側の名前です';
  return null;
}

async function lookupAll(host: string): Promise<string[]> {
  return (await dns.lookup(host, { all: true })).map(r => r.address);
}

/**
 * 本文を、上限の大きさまでしか読まない。Content-Length が上限を超えていれば読み始めず、
 * 送られてくる途中で上限を超えたら、そこで読むのをやめて接続を切る。
 * cut が true なら、上限で切った頭の部分を返す（robots.txt と、頭だけを読む大きな記録に）。false なら失敗にする。
 */
async function readLimited(res: Response, max: number, url: string, cut = false): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'));
  if (!cut && Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`大きすぎるため読み込みません（${declared}バイト）: ${url}`);
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.byteLength > max) {
      await reader.cancel().catch(() => {});
      if (!cut) throw new Error(`大きすぎるため読み込みません（${max}バイトを超えました）: ${url}`);
      chunks.push(value.subarray(0, max - total));
      total = max;
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

/** 読まない本文を捨てて、接続を空ける。 */
async function discard(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => {});
}

/**
 * 相手に負担をかけない取得。
 * - robots.txt を確かめる
 * - 同じホストには間隔をあけて、1本ずつ取りに行く
 * - 前回から変わっていなければ本文を受け取らない（ETag / Last-Modified）
 * - 一時的な失敗（429・5xx・通信エラー）だけ、待ってからやり直す
 * - 転送（リダイレクト）は自分でたどる。転送の先も、最初のURLと同じく、https か・内側の場所でないか・
 *   そのホストの robots.txt・そのホストへの間隔を確かめる。たどるのは MAX_REDIRECTS 回まで
 * - 本文は上限の大きさまでしか読まない（robots.txt も）。頭だけが要るときは、そこで切って受け取る（get の cut）
 */
export class PoliteClient {
  requests = 0;
  private readonly o: ClientOptions;
  private readonly lastAt = new Map<string, number>();
  private readonly robots = new Map<string, Promise<RobotsRules | 'blocked' | null>>();
  private readonly hosts = new Map<string, Promise<string | null>>();
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly resolve: ((host: string) => Promise<string[]>) | null;

  constructor(options: ClientOptions) {
    this.o = options;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
    this.now = options.now ?? Date.now;
    this.resolve = options.resolve !== undefined ? options.resolve : options.fetchImpl ? null : lookupAll;
  }

  private agentToken(): string {
    return this.o.userAgent.split(/[/\s]/)[0];
  }

  private async waitTurn(host: string, extraMs: number): Promise<void> {
    const due = (this.lastAt.get(host) ?? -Infinity) + Math.max(this.o.minIntervalMs, extraMs);
    const t = this.now();
    if (due > t) await this.sleep(due - t);
    this.lastAt.set(host, this.now());
  }

  /**
   * そのURLを取りに行ってよいかを確かめる。よくなければ RefusedUrl を投げる。
   * 名前を引けたときは、引いたアドレスが内側を指していないかも見る（引けないときは、取得そのものに任せる）。
   */
  private async check(u: URL): Promise<void> {
    const why = refuseReason(u);
    if (why) throw new RefusedUrl(u.toString(), why);
    if (!this.resolve) return;
    const host = u.hostname.toLowerCase();
    let p = this.hosts.get(host);
    if (!p) {
      const resolve = this.resolve;
      p = (async () => {
        let addresses: string[];
        try {
          addresses = await resolve(host);
        } catch {
          return null;
        }
        return addresses.some(isInsideAddress) ? '手元やネットワークの内側のアドレスを指しています' : null;
      })();
      this.hosts.set(host, p);
    }
    const inside = await p;
    if (inside) throw new RefusedUrl(u.toString(), inside);
  }

  /** robots.txt を読む。転送は、同じ決まりで MAX_REDIRECTS 回までたどる。読めないとき（5xx・通信の失敗・転送が多すぎる）は 'blocked' */
  private rulesFor(u: URL): Promise<RobotsRules | 'blocked' | null> {
    let p = this.robots.get(u.origin);
    if (!p) {
      p = (async () => {
        let at = new URL('/robots.txt', u.origin);
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
          try {
            await this.check(at);
          } catch {
            return 'blocked';
          }
          await this.waitTurn(at.host, 0);
          let res: Response;
          try {
            res = await this.fetchImpl(at.toString(), { headers: { 'user-agent': this.o.userAgent }, redirect: 'manual', signal: AbortSignal.timeout(this.o.timeoutMs) });
            this.requests++;
          } catch {
            return 'blocked';
          }
          const location = res.headers.get('location');
          if (REDIRECTS.has(res.status) && location) {
            await discard(res);
            try {
              at = new URL(location, at);
            } catch {
              return 'blocked';
            }
            continue;
          }
          if (res.status >= 500) { await discard(res); return 'blocked'; }
          if (!res.ok) { await discard(res); return null; }
          try {
            return parseRobots(new TextDecoder().decode(await readLimited(res, ROBOTS_MAX_BYTES, at.toString(), true)), this.agentToken());
          } catch {
            return 'blocked';
          }
        }
        return 'blocked';
      })();
      this.robots.set(u.origin, p);
    }
    return p;
  }

  /** robots.txt で、そのURLを取ってよいか。よければ、そのホストの Crawl-delay（ミリ秒）を返す */
  private async allowedBy(u: URL): Promise<number> {
    if (this.o.respectRobots === false) return 0;
    const rules = await this.rulesFor(u);
    if (rules === 'blocked') throw new RobotsDisallowed(u.toString(), 'robots.txt を確認できない');
    if (!rules) return 0;
    if (!isAllowed(rules, u.pathname + u.search)) throw new RobotsDisallowed(u.toString(), 'Disallow');
    return Math.min((rules.crawlDelay ?? 0) * 1000, 20_000);
  }

  /**
   * 1つのURLを取る。cut は、本文を maxBytes までで切って、頭の部分だけを受け取る（全部は要らない、大きな記録に。変化を見る記録には残さない）。
   * retries は、一時的な失敗のときにやり直す回数（省くと、この取得係の決まり。0 なら、断られたら、すぐ HttpError にする）
   */
  async get(url: string, opts: { conditional?: boolean; accept?: string; binary?: boolean; maxBytes?: number; cut?: boolean; retries?: number } = {}): Promise<Page> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new Error(`対応していないURLです: ${url}`);
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error(`対応していないURLです: ${url}`);
    const prev = this.o.state[url];
    const headers: Record<string, string> = { 'user-agent': this.o.userAgent, accept: opts.accept ?? '*/*', 'accept-language': 'ja' };
    if (opts.conditional !== false && prev) {
      if (prev.etag) headers['if-none-match'] = prev.etag;
      if (prev.lastModified) headers['if-modified-since'] = prev.lastModified;
    }
    const retries = opts.retries ?? this.o.retries ?? 2;
    for (let hop = 0; ; hop++) {
      await this.check(u);
      const crawlDelayMs = await this.allowedBy(u);
      const at = u.toString();
      let res: Response;
      for (let attempt = 0; ; attempt++) {
        await this.waitTurn(u.host, crawlDelayMs);
        try {
          res = await this.fetchImpl(at, { headers, redirect: 'manual', signal: AbortSignal.timeout(this.o.timeoutMs) });
          this.requests++;
        } catch (e) {
          if (attempt < retries) { await this.sleep(1000 * 3 ** attempt); continue; }
          throw new Error(`取得できませんでした: ${at}（${e instanceof Error ? e.message : String(e)}）`);
        }
        if (res.status === 429 || res.status >= 500) {
          await discard(res);
          if (attempt < retries) {
            const after = Number(res.headers.get('retry-after'));
            await this.sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 30_000) : 1000 * 3 ** attempt);
            continue;
          }
          throw new HttpError(res.status, at);
        }
        break;
      }
      const location = res.headers.get('location');
      if (REDIRECTS.has(res.status) && location) {
        await discard(res);
        if (hop >= MAX_REDIRECTS) throw new RefusedUrl(url, `転送が${MAX_REDIRECTS}回を超えました`);
        try {
          u = new URL(location, u);
        } catch {
          throw new RefusedUrl(url, '転送の先が読めません');
        }
        continue;
      }
      if (res.status === 304) { await discard(res); return { url: at, status: 304, text: '', notModified: true, changed: false }; }
      if (!res.ok) { await discard(res); throw new HttpError(res.status, at); }
      const buf = await readLimited(res, opts.maxBytes ?? MAX_BODY_BYTES, at, opts.cut);
      const lastModified = res.headers.get('last-modified') ?? undefined;
      if (opts.cut) return { url: at, status: res.status, text: decodeBody(buf, res.headers.get('content-type')), notModified: false, changed: true, lastModified };
      const hash = sha1(buf);
      const changed = !prev || prev.hash !== hash;
      this.o.state[url] = {
        etag: res.headers.get('etag') ?? undefined,
        lastModified,
        hash,
        fetchedAt: new Date(this.now()).toISOString()
      };
      if (opts.binary) return { url: at, status: res.status, text: '', bytes: buf, notModified: false, changed, lastModified };
      return { url: at, status: res.status, text: decodeBody(buf, res.headers.get('content-type')), notModified: false, changed, lastModified };
    }
  }
}
