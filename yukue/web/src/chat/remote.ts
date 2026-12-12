/**
 * サーバーのAIが答える provider。質問を POST /api/chat に送り、答えを Server-Sent Events で少しずつ受け取る
 * （約束は yukue/shared/chat.ts、サーバーの説明は yukue/docs/server.md）。
 *
 * 受け付ける前に断られたとき：
 *   ・not_configured（AIの鍵がない）と、つながらない・約束の形でない答えが返ったときは、その質問だけ手元の規則（かんたん応答）で答え、
 *     そのことを1行で添える
 *   ・rate_limited・daily_limit は、サーバーの文と待ち時間を出す（かんたん応答には黙って切りかえない）
 *   ・forbidden_origin・invalid_request・too_large は、ふつうの言い方の文を出す
 * 答えの終わり方（done.stop）：limit は答えを残して知らせを添える、refusal は届いた文と出典を捨てて知らせを出す
 * （画面を動かした操作は、届いたときにもう動かしているので、なぜ動いたかが分かるようボタンとして残す）、
 * error は届いた分を残して失敗の文を出す。done が来ないまま切れたときも、届いた分を残す。
 * AIにつながるかは probe で確かめる（GET /healthz の chat。画面の見出しと説明に使う）。
 * 利用者が止めたときは、中断（AbortError）で終える。届いた分は、画面（controller）が残す。
 */
import type { ChatStop } from '../../../shared/chat.ts';
import { apiUrl, readErrorBody, retryAfter } from '../lib/api.ts';
import { isHttps } from '../lib/updates.ts';
import type { SourceLink } from '../types.ts';
import { readReplyAction } from './actions.ts';
import { buildChatRequest, CHAT_LIMITS, profileForAi } from './request.ts';
import { readSse, type SseMessage } from './sse.ts';
import { AI_FOOTNOTE, AI_MODE_LABEL, FALLBACK_NOTE, NOTE, tooLongNote, waitText } from './texts.ts';
import type { AskOptions, ChatContext, ChatNote, ChatProvider, ChatReply, ReplyAction } from './types.ts';

export interface RemoteOptions {
  /** サーバーの場所（apiBase() の値） */
  base: string;
  /** AIにつながらないときに、代わりに答える provider（かんたん応答） */
  fallback: ChatProvider;
  fetchImpl?: typeof fetch;
  /** これより長くかかったら、あきらめる（ミリ秒）。サーバーの上限（既定90秒）より少し長くしてある */
  timeoutMs?: number;
}

/** 届いたイベントのうち、使うもの（形を確かめたもの） */
type Incoming =
  | { type: 'text'; text: string }
  | { type: 'tool'; label: string }
  | { type: 'action'; action: ReplyAction }
  | { type: 'sources'; sources: SourceLink[] }
  | { type: 'error'; message: string }
  | { type: 'done'; stop: ChatStop; message: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const STOPS: ReadonlySet<string> = new Set<ChatStop>(['end', 'limit', 'refusal', 'error']);

/** 出典：https のリンクだけ、名前のあるものだけ、重なりなしで12件まで */
function readSources(v: unknown): SourceLink[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: SourceLink[] = [];
  for (const s of v) {
    if (!isObj(s) || !isHttps(str(s.url))) continue;
    const name = str(s.name).replace(/\s+/g, ' ').trim();
    const url = str(s.url);
    if (!name || seen.has(url)) continue;
    seen.add(url);
    out.push({ name: name.length > 120 ? name.slice(0, 119) + '…' : name, url });
    if (out.length >= 12) break;
  }
  return out;
}

/** SSE の1件を読む。JSON でない・知らない種類・形の合わないものは null（読み飛ばす） */
export function readChatEvent(m: SseMessage): Incoming | null {
  let v: unknown;
  try {
    v = JSON.parse(m.data);
  } catch {
    return null;
  }
  if (!isObj(v) || typeof v.type !== 'string') return null;
  switch (v.type) {
    case 'text':
      return typeof v.text === 'string' ? { type: 'text', text: v.text } : null;
    case 'tool':
      return { type: 'tool', label: str(v.label).replace(/\s+/g, ' ').trim().slice(0, 60) || 'データを調べています' };
    case 'action': {
      const action = readReplyAction(v.label, v.action);
      return action ? { type: 'action', action } : null;
    }
    case 'sources':
      return { type: 'sources', sources: readSources(v.sources) };
    case 'error':
      return { type: 'error', message: str(v.message).trim() };
    case 'done':
      return typeof v.stop === 'string' && STOPS.has(v.stop) ? { type: 'done', stop: v.stop as ChatStop, message: str(v.message).trim() } : null;
    default:
      return null;
  }
}

const sameAction = (a: ReplyAction, b: ReplyAction): boolean => JSON.stringify(a.run) === JSON.stringify(b.run);

const abortError = (): Error => new DOMException('止めました', 'AbortError');

/**
 * 使いすぎで断られたときの文。サーバーの文に、待ち時間（Retry-After）を添える。
 * サーバーの文がすでに数で待ち時間を言っているとき（「約10分待ってから」）は、くり返さない。
 */
export function waitNote(message: string, sec: number | undefined): string {
  const base = message.trim() || NOTE.busy;
  const wait = waitText(sec);
  return wait && !/\d/.test(base) ? `${base}（あと${wait}）` : base;
}

export function createRemoteProvider(opt: RemoteOptions): ChatProvider {
  const doFetch = opt.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const timeoutMs = opt.timeoutMs ?? 100_000;

  /**
   * その質問だけ、かんたん応答で答える。止める合図（signal）と、いま調べていること（onActivity）は、そのまま渡す
   * （かんたん応答が大きなデータを待つあいだの1行も、AIに聞いた画面に出る）
   */
  const fallback = async (question: string, ctx: ChatContext, options: AskOptions): Promise<ChatReply> => {
    const r = await opt.fallback.ask(question, ctx, { signal: options.signal, onActivity: options.onActivity });
    return { ...r, by: 'local', note: { kind: 'fallback', text: FALLBACK_NOTE }, reach: 'down' };
  };

  const note = (n: ChatNote, reach?: 'up'): ChatReply => ({ text: '', by: 'ai', note: n, ...(reach ? { reach } : {}) });

  /** AIにつながるか（GET /healthz の chat）。読めない・時間がかかりすぎる（5秒）ときは 'down' */
  async function probe(signal?: AbortSignal): Promise<'up' | 'down'> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    const onAbort = (): void => ctl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await doFetch(apiUrl(opt.base, '/healthz'), { method: 'GET', signal: ctl.signal, credentials: 'omit', cache: 'no-store' });
      const body: unknown = await res.json();
      return isObj(body) && body.chat === true ? 'up' : 'down';
    } catch {
      return 'down';
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async function ask(question: string, ctx: ChatContext, options: AskOptions = {}): Promise<ChatReply> {
    const user = options.signal;
    if (user?.aborted) throw abortError();
    const built = buildChatRequest({
      question,
      history: ctx.history ?? [],
      screen: { view: ctx.state.view, label: ctx.screen },
      // 利用者が「設定の要約をAIに送る」を切っているときは、設定を送らない。
      // AIにつながると分かるまで（確かめているあいだ・つながらないあいだ）も送らない（質問は、つながるか確かめるために送るだけ）
      profile: ctx.ai === 'down' || ctx.ai === 'unknown' ? undefined : profileForAi(ctx.state.pf)
    });
    if (!built.ok) return note({ kind: 'error', text: tooLongNote(built.chars, built.max) });

    // 利用者が止めた・時間がかかりすぎた、のどちらでも通信を切る
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, timeoutMs);
    const onAbort = (): void => ctl.abort();
    user?.addEventListener('abort', onAbort, { once: true });

    let text = '';
    const actions: ReplyAction[] = [];
    let sources: SourceLink[] = [];
    let stop: ChatStop | null = null;
    let doneMessage = '';
    let errorMessage = '';
    try {
      let res: Response;
      try {
        res = await doFetch(apiUrl(opt.base, '/api/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify(built.request),
          signal: ctl.signal,
          credentials: 'omit',
          cache: 'no-store'
        });
      } catch {
        if (user?.aborted) throw abortError();
        if (timedOut) return note({ kind: 'error', text: NOTE.timeout });
        // つながらない：この質問は、かんたん応答で答える
        return await fallback(question, ctx, options);
      }

      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !/^text\/event-stream\b/i.test(type) || !res.body) {
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        const err = readErrorBody(body);
        const wait = retryAfter(res.headers);
        if (!err) {
          if (res.status === 429) return note({ kind: 'wait', text: waitNote('', wait) });
          // 約束の形でない答え（中継の失敗のページなど）：AIは使えないものとして、かんたん応答で答える
          return await fallback(question, ctx, options);
        }
        switch (err.code) {
          case 'not_configured':
            return await fallback(question, ctx, options);
          // ここから下は、サーバーがAIの鍵を持ったうえで断ったもの（AIにはつながる）
          case 'rate_limited':
          case 'daily_limit':
            return note({ kind: 'wait', text: waitNote(err.message, wait) }, 'up');
          case 'forbidden_origin':
            // ブラウザーでこれを読めるのは、画面とサーバーが同じ場所（オリジン）のときだけ。
            // 別の場所のときは、サーバーが許可を出さないので fetch そのものが失敗し、上の「つながらない」になる（docs/server.md）
            return note({ kind: 'error', text: NOTE.forbidden });
          case 'invalid_request':
            return note({ kind: 'error', text: NOTE.invalid }, 'up');
          case 'too_large':
            return note({ kind: 'error', text: NOTE.tooLarge }, 'up');
          case 'timeout':
            return note({ kind: 'error', text: NOTE.timeout }, 'up');
          default:
            return note({ kind: 'error', text: err.message || NOTE.error });
        }
      }

      try {
        for await (const m of readSse(res.body)) {
          const ev = readChatEvent(m);
          if (!ev) continue;
          if (ev.type === 'text') {
            if (!ev.text) continue;
            text += ev.text;
            // 文が届いたら、調べている1行は消す（画面は、文を出すときにいっしょに消す）
            options.onText?.(text);
            options.onActivity?.(null);
          } else if (ev.type === 'tool') {
            options.onActivity?.(ev.label);
          } else if (ev.type === 'action') {
            if (actions.some(a => sameAction(a, ev.action))) continue;
            actions.push(ev.action);
            options.onAction?.(ev.action);
          } else if (ev.type === 'sources') {
            sources = ev.sources;
          } else if (ev.type === 'error') {
            errorMessage = ev.message;
          } else {
            stop = ev.stop;
            doneMessage = ev.message;
            break;
          }
        }
      } catch {
        if (user?.aborted) throw abortError();
        options.onActivity?.(null);
        return { text, by: 'ai', reach: 'up', actions, sources, note: { kind: 'error', text: timedOut ? NOTE.timeout : text.trim() ? NOTE.lost : NOTE.lostEmpty } };
      }
      options.onActivity?.(null);
      if (user?.aborted) throw abortError();

      // ここから下は、サーバーが答えを流しはじめたもの（AIにつながった）
      const ai = { by: 'ai', reach: 'up' } as const;
      if (stop === null) return { ...ai, text, actions, sources, note: { kind: 'error', text: NOTE.cut } };
      // 控えた：文と出典は捨てる。画面はもう動いているので、動かした操作はボタンとして残す
      if (stop === 'refusal') return { ...ai, text: '', actions, sources: [], note: { kind: 'refusal', text: doneMessage || NOTE.refusal } };
      if (stop === 'error') return { ...ai, text, actions, sources, note: { kind: 'error', text: errorMessage || doneMessage || NOTE.error } };
      if (stop === 'limit') return { ...ai, text, actions, sources, note: { kind: 'limit', text: doneMessage || NOTE.limit } };
      if (!text.trim() && !actions.length) return { ...ai, text, sources, note: { kind: 'error', text: NOTE.empty } };
      return { ...ai, text, actions, sources };
    } finally {
      clearTimeout(timer);
      user?.removeEventListener('abort', onAbort);
    }
  }

  return {
    kind: 'ai',
    modeLabel: AI_MODE_LABEL,
    footnote: AI_FOOTNOTE,
    maxQuestionChars: CHAT_LIMITS.maxMessageChars,
    probe,
    ask
  };
}
