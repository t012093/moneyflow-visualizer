import { describe, expect, it, vi } from 'vitest';
import type { ChatRequest, ChatTurn } from '../../../shared/chat.ts';
import { applyPreset, PF0 } from '../lib/profile.ts';
import { AppStore, type Env } from '../state/store.ts';
import recorded from '../test/chat-streams.json';
import { makeModel } from '../test/fixtures.ts';
import { createRemoteProvider, readChatEvent, waitNote } from './remote.ts';
import { screenLabel } from './screen.ts';
import { FALLBACK_NOTE, NOTE } from './texts.ts';
import type { AskOptions, ChatContext, ChatProvider, ChatReply } from './types.ts';

/* サーバーの答えは、scripts/record-chat-streams.mjs で本物のサーバーのコードから記録したもの（src/test/chat-streams.json） */
type Recorded = { status: number; headers: Record<string, string>; body: string };
const STREAMS = recorded.streams as Record<
  'text' | 'tools' | 'actions' | 'actionProject' | 'actionSearch' | 'long' | 'limit' | 'refusal' | 'refusalAfterAction' | 'view' | 'error',
  Recorded & { question: string }
>;
const REFUSALS = recorded.refusals as Record<'not_configured' | 'rate_limited' | 'daily_limit' | 'forbidden_origin' | 'invalid_request' | 'too_large', Recorded>;

/**
 * 手で足した答え（記録ではない）：いまのサーバーは、1回の答えで画面の操作を1つまでしか送らない。
 * 画面の側は、いくつ届いても受け取れるようにしておくので、記録した答えの操作のすぐあとに、操作を2つ手で足して確かめる
 */
const EXTRA_ACTIONS =
  'event: action\ndata: {"type":"action","label":"この事業を開く","action":{"kind":"project","id":"002304"}}\n\n' +
  'event: action\ndata: {"type":"action","label":"「全国健康保険協会」でさがす","action":{"kind":"search","query":"全国健康保険協会"}}\n\n';
const MANY_ACTIONS = (() => {
  const b = STREAMS.actions.body;
  const end = b.indexOf('\n\n', b.indexOf('event: action')) + 2;
  return { ...STREAMS.actions, body: b.slice(0, end) + EXTRA_ACTIONS + b.slice(end) };
})();

const enc = new TextEncoder();
const BASE = 'http://127.0.0.1:4352';

/** 本文を n バイトずつに分けて流す（日本語の1文字の途中でも切る）。signal で止めたら、本文の流れも失敗させる */
function body(text: string, n = 64, signal?: AbortSignal | null, hold = false): ReadableStream<Uint8Array> {
  const all = enc.encode(text);
  let i = 0;
  return new ReadableStream({
    start(c) {
      signal?.addEventListener('abort', () => {
        try {
          c.error(new DOMException('The operation was aborted.', 'AbortError'));
        } catch {
          // すでに閉じている
        }
      });
    },
    async pull(c) {
      if (i >= all.length) {
        // hold：最後まで送ったあと、閉じずに待ち続ける（止める・時間切れを試す）
        if (!hold) c.close();
        else await new Promise(() => undefined);
        return;
      }
      c.enqueue(all.slice(i, i + n));
      i += n;
    }
  });
}

interface Sent {
  url: string;
  init: RequestInit;
  json: ChatRequest;
}

/** にせの fetch。記録した答え（または作った答え）を返し、送ったものを残す */
function fakeFetch(answer: Recorded | ((signal: AbortSignal | null | undefined) => Response | Promise<Response>), chunk = 64) {
  const sent: Sent[] = [];
  const impl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    sent.push({ url: String(url), init: init ?? {}, json: JSON.parse(String(init?.body)) as ChatRequest });
    if (typeof answer === 'function') return answer(init?.signal);
    return new Response(body(answer.body, chunk, init?.signal), { status: answer.status, headers: answer.headers });
  });
  return { impl: impl as unknown as typeof fetch, sent, calls: impl };
}

/** 代わりに答える provider（かんたん応答のかわり）。呼ばれた回数を数える */
function stubFallback() {
  const ask = vi.fn(async (): Promise<ChatReply> => ({ text: 'かんたん応答の答えです。', source: '出典：財務省' }));
  const p: ChatProvider = { kind: 'local', modeLabel: 'かんたん応答', footnote: '', ask };
  return { p, ask };
}

function setup(over: { sendToAi?: boolean; preset?: boolean; history?: ChatTurn[] } = {}) {
  let hash = 'flow/defense';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
  const model = makeModel();
  const store = new AppStore(model, env);
  const state = store.getState();
  const pf = over.preset ? applyPreset('person', { ...PF0, sendToAi: over.sendToAi ?? true }) : { ...PF0, sendToAi: over.sendToAi ?? true };
  const ctx: ChatContext = { model, state: { ...state, pf }, screen: screenLabel(model, state), today: '2026-12-03', history: over.history };
  return { ctx };
}

/** 1つの質問を、記録した答えで答えさせ、途中の知らせも集める */
async function run(answer: Parameters<typeof fakeFetch>[0], opts: { chunk?: number; ctx?: ChatContext; question?: string; signal?: AbortSignal; timeoutMs?: number } = {}) {
  const f = fakeFetch(answer, opts.chunk);
  const fb = stubFallback();
  const provider = createRemoteProvider({ base: BASE, fallback: fb.p, fetchImpl: f.impl, timeoutMs: opts.timeoutMs });
  const texts: string[] = [];
  const activity: (string | null)[] = [];
  const actions: unknown[] = [];
  const o: AskOptions = { signal: opts.signal, onText: t => texts.push(t), onActivity: a => activity.push(a), onAction: a => actions.push(a) };
  const ctx = opts.ctx ?? setup().ctx;
  const reply = await provider.ask(opts.question ?? '防衛費はいくら？', ctx, o);
  return { reply, texts, activity, actions, sent: f.sent, fetchCalls: f.calls, fallback: fb.ask };
}

describe('サーバーのAIが答える：記録した答えを読む', () => {
  it('文だけの答え：少しずつ届いた文をつなぎ、全文で知らせる', async () => {
    const r = await run(STREAMS.text);
    expect(r.reply).toEqual({ text: '令和8年度の当初予算で、防衛関係費は9.0兆円です。一般会計の7.3%にあたります。', by: 'ai', reach: 'up', actions: [], sources: [] });
    expect(r.texts.length).toBeGreaterThan(3);
    // 届くたびに、それまでの全文で知らせる（短くならない）
    for (let i = 1; i < r.texts.length; i++) expect(r.texts[i]!.startsWith(r.texts[i - 1]!)).toBe(true);
    expect(r.texts.at(-1)).toBe(r.reply.text);
    expect(r.fallback).not.toHaveBeenCalled();
  });

  it('道具を使ってから答える：調べている1行を出し、文が届いたら消す。画面の操作と出典', async () => {
    const r = await run(STREAMS.tools);
    expect(r.activity[0]).toBe('お金の流れを調べています');
    expect(r.activity.at(-1)).toBeNull();
    expect(r.reply.text).toContain('内訳で大きいのは、陸上自衛隊（2.5兆円）');
    expect(r.reply.actions).toEqual([{ label: 'お金の流れ › 防衛 を表示', run: { kind: 'flow', id: 'defense', drill: true } }]);
    expect(r.actions).toEqual(r.reply.actions);
    expect(r.reply.sources?.length).toBeGreaterThan(0);
    for (const s of r.reply.sources ?? []) expect(s.url).toMatch(/^https:\/\/www\.mof\.go\.jp\//);
    expect(r.reply.note).toBeUndefined();
  });

  it('AIが画面の操作を3つ頼んでも、サーバーが送るのは最初の1つだけ（記録した答え）', async () => {
    const r = await run(STREAMS.actions);
    expect(r.reply.actions).toEqual([{ label: 'この支出先を開く', run: { kind: 'payee', id: '7010005013337' } }]);
    expect(r.actions).toEqual(r.reply.actions);
    // 調べている1行は、新しいものに置きかわる（頼まれた道具の数だけ出る）
    expect(r.activity.filter(a => a)).toEqual(['支出先を調べています', '事業の予算と支出先を調べています', '画面を切り替えています', '画面を切り替えています', '画面を切り替えています']);
    expect(r.reply.text).toContain('全国健康保険協会への支出の記録は13件あり、合わせて13.5兆円です。');
    // 事業を開く・さがす画面を開くも、それぞれ1つの答えで1つずつ届く
    const p = await run(STREAMS.actionProject);
    expect(p.actions).toEqual([{ label: 'この事業を開く', run: { kind: 'project', id: '002304' } }]);
    expect(p.reply.actions).toEqual(p.actions);
    expect(p.reply.text).toContain('令和8年度の予算は13.1兆円です。');
    const q = await run(STREAMS.actionSearch);
    expect(q.actions).toEqual([{ label: '「全国健康保険協会」でさがす', run: { kind: 'search', query: '全国健康保険協会' } }]);
    expect(q.reply.actions).toEqual(q.actions);
    expect(q.reply.sources).toEqual([]);
  });

  it('画面の操作がいくつも届いても（手で足した答え）：届いた順に、どれも残す（画面には、届くたびに知らせる）', async () => {
    const r = await run(MANY_ACTIONS);
    expect(r.reply.actions).toEqual([
      { label: 'この支出先を開く', run: { kind: 'payee', id: '7010005013337' } },
      { label: 'この事業を開く', run: { kind: 'project', id: '002304' } },
      { label: '「全国健康保険協会」でさがす', run: { kind: 'search', query: '全国健康保険協会' } }
    ]);
    expect(r.actions).toEqual(r.reply.actions);
    expect(r.reply.text).toBe((await run(STREAMS.actions)).reply.text);
  });

  it('出典：名前と https のリンク。重なりは除く', async () => {
    const r = await run(STREAMS.actions);
    expect(r.reply.sources).toEqual([
      { name: '行政事業レビュー見える化サイト', url: 'https://rssystem.go.jp' },
      { name: 'レビューシート：保険料等交付金に必要な経費（年金特別会計健康勘定）', url: 'https://rssystem.go.jp/project/77403a0c-a00c-403c-9c01-8e9c1234c37a' }
    ]);
  });

  it('上限で止まった（limit）：届いた文は残し、サーバーの知らせを添える', async () => {
    const r = await run(STREAMS.limit);
    expect(r.reply.text).toBe('令和8年度の当初予算で、防衛関係費は9.0兆円です。内訳で大きいのは');
    expect(r.reply.note).toEqual({ kind: 'limit', text: '答えが長くなりすぎたため、途中で止まりました。質問を絞って、もう一度お試しください。' });
  });

  it('答えを控えた（refusal）：届いた文と出典は捨てて知らせを出す。画面はもう動いているので、動かした操作はボタンとして残す', async () => {
    const r = await run(STREAMS.refusal);
    expect(r.texts.at(-1)).toBe('途中まで書いた答えです。');
    expect(r.reply).toEqual({ text: '', by: 'ai', reach: 'up', actions: [], sources: [], note: { kind: 'refusal', text: 'この質問には、お答えできませんでした。聞き方を変えて、もう一度お試しください。' } });
    // 操作が届いてから控えたとき：画面は届いたときに動いているので、ボタンを残す（文と出典は捨てる）
    const moved =
      'event: text\ndata: {"type":"text","text":"書きかけ"}\n\n' +
      'event: action\ndata: {"type":"action","label":"この事業を開く","action":{"kind":"project","id":"000001"}}\n\n' +
      'event: sources\ndata: {"type":"sources","sources":[{"name":"財務省","url":"https://www.mof.go.jp/"}]}\n\n' +
      'event: done\ndata: {"type":"done","stop":"refusal","message":"控えます。","usage":{}}\n\n';
    const m = await run({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: moved });
    expect(m.actions).toHaveLength(1);
    expect(m.reply).toEqual({ text: '', by: 'ai', reach: 'up', actions: [{ label: 'この事業を開く', run: { kind: 'project', id: '000001' } }], sources: [], note: { kind: 'refusal', text: '控えます。' } });
    // 本物のサーバーのコードの記録でも同じ（画面を動かす道具のあとで控えた）
    const rec = await run(STREAMS.refusalAfterAction);
    expect(rec.actions).toEqual([{ label: 'この支出先を開く', run: { kind: 'payee', id: '7010005013337' } }]);
    expect(rec.reply).toMatchObject({ text: '', actions: [{ label: 'この支出先を開く', run: { kind: 'payee', id: '7010005013337' } }], note: { kind: 'refusal' } });
  });

  it('画面を切り替えるだけの操作（kind: view）も、そのまま届く', async () => {
    const r = await run(STREAMS.view);
    expect(r.actions).toEqual([{ label: '事業と支出先を開く', run: { kind: 'view', view: 'projects' } }]);
    expect(r.reply.text).toBe('行政事業レビューの事業の一覧を開きました。');
  });

  it('途中で失敗した（error）：届いた分は残し、失敗の文を出す', async () => {
    const r = await run(STREAMS.error);
    expect(r.reply.text).toBe(r.texts.at(-1));
    expect(r.reply.text.length).toBeGreaterThan(0);
    expect('令和8年度の当初予算で、防衛関係費は9.0兆円です。2017年度は'.startsWith(r.reply.text)).toBe(true);
    expect(r.reply.note).toEqual({ kind: 'error', text: 'AIの応答を受け取れませんでした。少し時間をおいて、もう一度お試しください。' });
  });

  it('done が来ないまま終わった：届いた分は残し、途中で切れたと知らせる', async () => {
    const cut = { ...STREAMS.tools, body: STREAMS.tools.body.slice(0, STREAMS.tools.body.indexOf('event: sources')) };
    const r = await run(cut);
    expect(r.reply.text).toContain('2017年度の当初予算は5.1兆円でした。');
    expect(r.reply.actions).toHaveLength(1);
    expect(r.reply.note).toEqual({ kind: 'error', text: NOTE.cut });
    // 最後のイベントの途中で切れても同じ
    const mid = { ...STREAMS.text, body: STREAMS.text.body.slice(0, STREAMS.text.body.indexOf('"stop"')) };
    expect((await run(mid)).reply.note?.text).toBe(NOTE.cut);
  });

  it('通信が切れた：文が届いたあとなら「ここまでの答えです」、文が1字も届かないうちなら、そうは言わない', async () => {
    /** 記録した答えを、at（本文の文字の位置）まで送ってから、通信が切れたことにする */
    const broken = (answer: Recorded, at: number) => (): Response => {
      const head = enc.encode(answer.body.slice(0, at));
      let sent = false;
      return new Response(
        new ReadableStream<Uint8Array>({
          // 1回目に届いた分を渡し、2回目で切れる（同じ回で切ると、渡した分も読まれずに捨てられる）
          pull(c) {
            if (!sent && head.length) {
              sent = true;
              c.enqueue(head);
            } else c.error(new TypeError('network error'));
          }
        }),
        { status: answer.status, headers: answer.headers }
      );
    };
    const firstText = STREAMS.tools.body.indexOf('event: text');
    expect(firstText).toBeGreaterThan(0);
    // 道具の知らせだけが届いて、文の前で切れた：答えの文は空
    const before = await run(broken(STREAMS.tools, firstText));
    expect(before.reply.text).toBe('');
    expect(before.reply.note).toEqual({ kind: 'error', text: NOTE.lostEmpty });
    expect(NOTE.lostEmpty).not.toContain('ここまでの答え');
    // 何も届かないうちに切れた
    expect((await run(broken(STREAMS.text, 0))).reply.note).toEqual({ kind: 'error', text: NOTE.lostEmpty });
    // 文が1つ届いてから切れた：届いた文は残し、「ここまでの答えです」
    const afterText = STREAMS.tools.body.indexOf('\n\n', firstText) + 2;
    const after = await run(broken(STREAMS.tools, afterText));
    expect(after.reply.text.length).toBeGreaterThan(0);
    expect(after.reply.note).toEqual({ kind: 'error', text: NOTE.lost });
    expect(NOTE.lost).toContain('ここまでの答えです');
  });

  it('どこで切れて届いても、同じ答えになる（1・2・3・7バイトずつ）', async () => {
    for (const answer of [STREAMS.actions, MANY_ACTIONS]) {
      const whole = await run(answer, { chunk: 100000 });
      for (const n of [1, 2, 3, 7]) {
        const r = await run(answer, { chunk: n });
        expect(r.reply, `${n}バイトずつ`).toEqual(whole.reply);
      }
    }
  });

  it('読めないイベント・知らない種類・https でない出典は読み飛ばす', async () => {
    const odd =
      ': ping\n\n' +
      'event: text\ndata: {"type":"text","text":"一"}\n\n' +
      'event: text\ndata: {not json\n\n' +
      'event: thinking\ndata: {"type":"thinking","text":"x"}\n\n' +
      'event: action\ndata: {"type":"action","label":"あやしい","action":{"kind":"eval","code":"x"}}\n\n' +
      'event: action\ndata: {"type":"action","label":"防衛を表示","action":{"kind":"flow","id":"defense","drill":true}}\n\n' +
      'event: action\ndata: {"type":"action","label":"もう一度","action":{"kind":"flow","id":"defense","drill":true}}\n\n' +
      'event: text\ndata: {"type":"text","text":"二"}\n\n' +
      'event: sources\ndata: {"type":"sources","sources":[{"name":"a","url":"javascript:alert(1)"},{"name":"b","url":"http://example.invalid/"},{"name":"財務省","url":"https://www.mof.go.jp/"},{"name":"財務省（再）","url":"https://www.mof.go.jp/"}]}\n\n' +
      'event: done\ndata: {"type":"done","stop":"end","usage":{}}\n\n';
    const r = await run({ status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' }, body: odd }, { chunk: 5 });
    expect(r.reply).toEqual({
      text: '一二',
      by: 'ai',
      reach: 'up',
      actions: [{ label: '防衛を表示', run: { kind: 'flow', id: 'defense', drill: true } }],
      sources: [{ name: '財務省', url: 'https://www.mof.go.jp/' }]
    });
  });

  it('readChatEvent：形の合わない done・text は使わない', () => {
    expect(readChatEvent({ event: 'done', data: '{"type":"done","stop":"later"}' })).toBeNull();
    expect(readChatEvent({ event: 'text', data: '{"type":"text","text":1}' })).toBeNull();
    expect(readChatEvent({ event: 'tool', data: '{"type":"tool","name":"x"}' })).toEqual({ type: 'tool', label: 'データを調べています' });
    expect(readChatEvent({ event: 'done', data: '{"type":"done","stop":"limit","usage":{}}' })).toEqual({ type: 'done', stop: 'limit', message: '' });
  });

  it('答えが空のまま終わったら、そう知らせる', async () => {
    const empty = 'event: sources\ndata: {"type":"sources","sources":[]}\n\nevent: done\ndata: {"type":"done","stop":"end","usage":{}}\n\n';
    const r = await run({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: empty });
    expect(r.reply.note).toEqual({ kind: 'error', text: NOTE.empty });
  });
});

describe('サーバーのAIが答える：受け付ける前に断られたとき', () => {
  it('AIの鍵がない（503 not_configured）：その質問は、かんたん応答で答え、そのことを1行で添える', async () => {
    const r = await run(REFUSALS.not_configured);
    expect(r.fallback).toHaveBeenCalledTimes(1);
    expect(r.reply).toEqual({ text: 'かんたん応答の答えです。', source: '出典：財務省', by: 'local', reach: 'down', note: { kind: 'fallback', text: FALLBACK_NOTE } });
  });

  it('つながらない（fetch が失敗）：かんたん応答で答える', async () => {
    const r = await run(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(r.fallback).toHaveBeenCalledTimes(1);
    expect(r.reply.by).toBe('local');
    expect(r.reply.reach).toBe('down');
    expect(r.reply.note).toEqual({ kind: 'fallback', text: FALLBACK_NOTE });
  });

  it('約束の形でない答え（中継のエラーのページ）：かんたん応答で答える', async () => {
    const r = await run({ status: 502, headers: { 'content-type': 'text/html' }, body: '<html>Bad Gateway</html>' });
    expect(r.fallback).toHaveBeenCalledTimes(1);
    expect(r.reply.by).toBe('local');
  });

  it('かんたん応答に切りかわったときも、かんたん応答の「いま調べていること」（大きなデータを待つあいだの1行）と、止める合図が、そのまま伝わる', async () => {
    const answers: Parameters<typeof fakeFetch>[0][] = [
      () => Promise.reject(new TypeError('Failed to fetch')),
      REFUSALS.not_configured,
      { status: 502, headers: { 'content-type': 'text/html' }, body: '<html>Bad Gateway</html>' }
    ];
    for (const answer of answers) {
      const got: AskOptions[] = [];
      const waiting: ChatProvider = {
        kind: 'local',
        modeLabel: 'かんたん応答',
        footnote: '',
        ask: async (_q, _c, o) => {
          got.push(o ?? {});
          o?.onActivity?.('事業・支出先・国のデータを調べています');
          o?.onActivity?.(null);
          return { text: 'かんたん応答の答えです。' };
        }
      };
      const provider = createRemoteProvider({ base: BASE, fallback: waiting, fetchImpl: fakeFetch(answer).impl });
      const activity: (string | null)[] = [];
      const ctl = new AbortController();
      const reply = await provider.ask('半導体の補助金は？', setup().ctx, { signal: ctl.signal, onActivity: a => activity.push(a) });
      expect(activity).toEqual(['事業・支出先・国のデータを調べています', null]);
      expect(got).toHaveLength(1);
      expect(got[0]?.signal).toBe(ctl.signal);
      expect(reply).toMatchObject({ text: 'かんたん応答の答えです。', by: 'local', reach: 'down' });
    }
  });

  it('使いすぎ（429 rate_limited・daily_limit）：サーバーの文と待ち時間を出す。かんたん応答には切りかえない', async () => {
    const rate = await run(REFUSALS.rate_limited);
    expect(rate.fallback).not.toHaveBeenCalled();
    // サーバーは鍵を持ったうえで断っている（AIにはつながる）。待ち時間は分で言う
    expect(rate.reply).toEqual({ text: '', by: 'ai', reach: 'up', note: { kind: 'wait', text: '短い時間に多く使われています。約10分待ってから、もう一度お試しください。' } });
    const daily = await run(REFUSALS.daily_limit);
    expect(daily.fallback).not.toHaveBeenCalled();
    expect(daily.reply.note).toEqual({ kind: 'wait', text: 'きょうAIが答えられる上限に達しました。日付が変わってから、もう一度お試しください。（あと約12時間）' });
    // 文のない 429 でも、待ち時間を出す
    const bare = await run({ status: 429, headers: { 'retry-after': '90' }, body: '' });
    expect(bare.reply.note).toEqual({ kind: 'wait', text: NOTE.busy + '（あと約2分）' });
  });

  it('待ち時間の言い方：分か時間（秒では言わない）。サーバーの文がもう言っていれば、くり返さない', () => {
    expect(waitNote('上限です。', 30)).toBe('上限です。（あと約1分）');
    expect(waitNote('上限です。', 600)).toBe('上限です。（あと約10分）');
    expect(waitNote('上限です。', 3600 * 5)).toBe('上限です。（あと約5時間）');
    expect(waitNote('約10分待ってください。', 600)).toBe('約10分待ってください。');
    expect(waitNote('', undefined)).toBe(NOTE.busy);
  });

  it('許可されていない場所・形がちがう・大きすぎる：ふつうの言い方の文を出す', async () => {
    // 許可されていない：AIにつながるかは分からないので、reach は付けない
    expect((await run(REFUSALS.forbidden_origin)).reply).toEqual({ text: '', by: 'ai', note: { kind: 'error', text: NOTE.forbidden } });
    expect((await run(REFUSALS.invalid_request)).reply.reach).toBe('up');
    expect((await run(REFUSALS.invalid_request)).reply.note).toEqual({ kind: 'error', text: NOTE.invalid });
    expect((await run(REFUSALS.too_large)).reply.note).toEqual({ kind: 'error', text: NOTE.tooLarge });
    for (const k of ['forbidden_origin', 'invalid_request', 'too_large'] as const) expect((await run(REFUSALS[k])).fallback).not.toHaveBeenCalled();
  });

  it('いまの質問が長すぎるときは、送らずにそう知らせる（削って送らない）', async () => {
    const r = await run(STREAMS.text, { question: 'あ'.repeat(2001) });
    expect(r.fetchCalls).not.toHaveBeenCalled();
    expect(r.reply.note?.kind).toBe('error');
    expect(r.reply.note?.text).toContain('2,000字まで');
    expect(r.reply.note?.text).toContain('2,001字');
  });
});

describe('サーバーのAIが答える：止める・時間切れ', () => {
  it('利用者が止めた：通信を切り、中断として終える（届いた分は、画面が残す）', async () => {
    const ctl = new AbortController();
    const first = 'event: text\ndata: {"type":"text","text":"途中まで"}\n\n';
    let fetchSignal: AbortSignal | null | undefined;
    const p = run(
      signal => {
        fetchSignal = signal;
        return new Response(body(first, 64, signal, true), { status: 200, headers: { 'content-type': 'text/event-stream' } });
      },
      { signal: ctl.signal }
    );
    await vi.waitFor(() => expect(fetchSignal).toBeDefined());
    await new Promise(r => setTimeout(r, 20));
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchSignal?.aborted).toBe(true);
  });

  it('送る前に止めてあれば、送らない', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const f = fakeFetch(STREAMS.text);
    const provider = createRemoteProvider({ base: BASE, fallback: stubFallback().p, fetchImpl: f.impl });
    await expect(provider.ask('防衛費は？', setup().ctx, { signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.calls).not.toHaveBeenCalled();
  });

  it('時間がかかりすぎたら、届いた分を残して、そう知らせる', async () => {
    const first = 'event: text\ndata: {"type":"text","text":"途中まで"}\n\n';
    const r = await run(signal => new Response(body(first, 64, signal, true), { status: 200, headers: { 'content-type': 'text/event-stream' } }), { timeoutMs: 50 });
    expect(r.reply.text).toBe('途中まで');
    expect(r.reply.note).toEqual({ kind: 'error', text: NOTE.timeout });
  });
});

describe('サーバーのAIが答える：送るもの', () => {
  it('POST /api/chat に JSON で送る。クッキーは送らない。いま見ている画面を添える', async () => {
    const r = await run(STREAMS.text);
    expect(r.sent).toHaveLength(1);
    const s = r.sent[0]!;
    expect(s.url).toBe(BASE + '/api/chat');
    expect(s.init.method).toBe('POST');
    expect(s.init.credentials).toBe('omit');
    expect(s.init.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'text/event-stream' });
    expect(s.json.messages).toEqual([{ role: 'user', text: '防衛費はいくら？' }]);
    expect(s.json.screen?.view).toBe('flow');
    expect(s.json.screen?.label).toContain('お金の流れ');
  });

  it('これまでのやりとりを添える。上限（20件）を超えたら古いものから外し、いまの質問は必ず最後に入れる', async () => {
    const history: ChatTurn[] = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `やりとり${i}` }));
    const r = await run(STREAMS.text, { ctx: setup({ history }).ctx, question: 'いまの質問' });
    const m = r.sent[0]!.json.messages;
    // 新しい19件（やりとり11〜29）のうち、最初の返事（やりとり11）は外す：はじめは利用者の質問から
    expect(m).toHaveLength(19);
    expect(m.at(-1)).toEqual({ role: 'user', text: 'いまの質問' });
    expect(m[0]).toEqual({ role: 'user', text: 'やりとり12' });
    expect(m.at(-2)).toEqual({ role: 'assistant', text: 'やりとり29' });
  });

  it('設定の要約は「設定の要約をAIに送る」が入っているときだけ送る', async () => {
    const on = await run(STREAMS.text, { ctx: setup({ preset: true, sendToAi: true }).ctx });
    expect(on.sent[0]!.json.profile).toMatch(/^立場：個人／住んでいる都道府県：東京都/);
    const off = await run(STREAMS.text, { ctx: setup({ preset: true, sendToAi: false }).ctx });
    expect(off.sent[0]!.json.profile).toBeUndefined();
    expect(String(off.sent[0]!.init.body)).not.toMatch(/profile|立場|東京都/);
  });

  it('AIにつながらないあいだと、確かめているあいだは、使ってよい設定でも、設定の要約を送らない（質問は、つながるか確かめるために送る）', async () => {
    for (const ai of ['down', 'unknown'] as const) {
      const ctx = { ...setup({ preset: true, sendToAi: true }).ctx, ai };
      const r = await run(STREAMS.text, { ctx });
      expect(r.sent).toHaveLength(1);
      expect(r.sent[0]!.json.profile).toBeUndefined();
      expect(String(r.sent[0]!.init.body)).not.toMatch(/立場|東京都/);
    }
    // つながると分かれば（up）、また送る
    const up = { ...setup({ preset: true, sendToAi: true }).ctx, ai: 'up' as const };
    expect((await run(STREAMS.text, { ctx: up })).sent[0]!.json.profile).toMatch(/^立場：/);
  });

  it('答え手としての名乗り', () => {
    const p = createRemoteProvider({ base: BASE, fallback: stubFallback().p });
    expect(p.kind).toBe('ai');
    expect(p.maxQuestionChars).toBe(2000);
    expect(p.footnote).toContain('AIの会社（Anthropic）');
  });

  it('AIにつながるか（probe）：GET /healthz の chat を読む。読めない・形がちがう・時間切れは down', async () => {
    const probeWith = async (impl: (url: string, init?: RequestInit) => Promise<Response>) => {
      const calls: { url: string; init?: RequestInit }[] = [];
      const fetchImpl = (async (u: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(u), init });
        return impl(String(u), init);
      }) as typeof fetch;
      const p = createRemoteProvider({ base: BASE, fallback: stubFallback().p, fetchImpl });
      return { r: await p.probe!(), calls };
    };
    const json = (v: unknown, status = 200) => async () => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    const up = await probeWith(json({ ok: true, chat: true }));
    expect(up.r).toBe('up');
    expect(up.calls[0]!.url).toBe(BASE + '/healthz');
    expect(up.calls[0]!.init).toMatchObject({ method: 'GET', credentials: 'omit' });
    expect(up.calls[0]!.init?.body).toBeUndefined();
    expect((await probeWith(json({ ok: true, chat: false }))).r).toBe('down');
    // データが読めないサーバー（503）でも、chat を見る
    expect((await probeWith(json({ ok: false, chat: true }, 503))).r).toBe('up');
    expect((await probeWith(json({ ok: true }))).r).toBe('down');
    expect((await probeWith(async () => new Response('<html></html>', { status: 502 }))).r).toBe('down');
    expect((await probeWith(() => Promise.reject(new TypeError('Failed to fetch')))).r).toBe('down');
  });
});
