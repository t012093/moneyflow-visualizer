import { describe, expect, it, vi } from 'vitest';
import type { ChatRequest } from '../../../shared/chat.ts';
import { AppStore, type Env } from '../state/store.ts';
import recorded from '../test/chat-streams.json';
import { fakeStorage, makeModel } from '../test/fixtures.ts';
import { ChatController, conversation, replyButtons, type ChatMessage, type FrameScheduler } from './controller.ts';
import { createLocalProvider, LATER_NOTE, LATER_NOTE_MS, LATER_WAIT_MS } from './local.ts';
import { createRemoteProvider } from './remote.ts';
import { FALLBACK_NOTE, NOTE, whoAnswers } from './texts.ts';
import type { ChatProvider, ChatReply, ReplyAction } from './types.ts';

/** 1こまを待たずに、すぐ書きかえる（届くたびの表示を確かめるため） */
const now: FrameScheduler = fn => {
  fn();
  return () => {};
};

type Recorded = { status: number; headers: Record<string, string>; body: string };
const STREAMS = recorded.streams as Record<string, Recorded>;
const REFUSALS = recorded.refusals as Record<string, Recorded>;
const enc = new TextEncoder();

/** 記録した答えを、少しずつ（1イベントごとに間をあけて）返すにせの fetch。GET /healthz には health を返す */
function replay(answers: Recorded[], sent: ChatRequest[] = [], gapMs = 0, health: () => Promise<Response> = async () => Response.json({ ok: true, chat: true })): typeof fetch {
  let n = 0;
  return (async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).endsWith('/healthz')) return health();
    sent.push(JSON.parse(String(init?.body)) as ChatRequest);
    const a = answers[Math.min(n++, answers.length - 1)]!;
    const frames = a.body.split(/(?<=\n\n)/);
    const signal = init?.signal;
    let i = 0;
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        signal?.addEventListener('abort', () => {
          try {
            c.error(new DOMException('aborted', 'AbortError'));
          } catch {
            // 閉じたあと
          }
        });
      },
      async pull(c) {
        if (gapMs) await new Promise(r => setTimeout(r, gapMs));
        if (i < frames.length) c.enqueue(enc.encode(frames[i++]!));
        else c.close();
      }
    });
    return new Response(stream, { status: a.status, headers: a.headers });
  }) as typeof fetch;
}

function setup(answers: Recorded[], gapMs = 0, opt: { frame?: FrameScheduler; health?: () => Promise<Response> } = {}) {
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
  const model = makeModel();
  const store = new AppStore(model, env);
  const sent: ChatRequest[] = [];
  const provider = createRemoteProvider({ base: 'http://127.0.0.1:4352', fallback: createLocalProvider(), fetchImpl: replay(answers, sent, gapMs, opt.health) });
  const chat = new ChatController(store, provider, () => true, opt.frame ?? now);
  return { store, chat, sent, hash: () => hash };
}

/** にせの SSE の答え */
const sse = (body: string): Recorded => ({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });

describe('会話の進行（サーバーのAI）', () => {
  it('画面の操作は、届いたときに実行してボタンとして残す。前の答えのボタンも、あとから押せる（記録した答え）', async () => {
    const { store, chat, hash } = setup([STREAMS.actions!, STREAMS.actionProject!, STREAMS.actionSearch!]);
    const go = vi.spyOn(store, 'go');
    await chat.ask('全国健康保険協会には、いくら出ている？');
    const m = chat.getState().messages[2]!;
    expect(m.by).toBe('ai');
    expect(m.text).toContain('13.5兆円');
    // AIは操作を3つ頼んだが、サーバーが送るのは最初の1つ（支出先）だけ
    expect(m.actions?.map(a => a.run.kind)).toEqual(['payee']);
    expect(replyButtons(m)).toHaveLength(1);
    expect(go).toHaveBeenCalledTimes(1);
    expect(store.getState().view).toBe('payee');
    expect(hash()).toBe('payee/7010005013337');
    expect(m.sources?.length).toBe(2);
    expect(m.activity).toBeNull();
    // 次の質問で事業を開き、その次でさがす画面を開く
    await chat.ask('保険料等交付金の事業を開いて');
    expect(chat.getState().messages[4]!.actions?.map(a => a.run.kind)).toEqual(['project']);
    expect(store.getState().view).toBe('project');
    await chat.ask('全国健康保険協会が出てくるものを探して');
    expect(chat.getState().messages[6]!.actions?.map(a => a.run.kind)).toEqual(['search']);
    expect(hash()).toBe('search/' + encodeURIComponent('全国健康保険協会'));
    expect(go).toHaveBeenCalledTimes(3);
    // 前の答えのボタンを押すと、その画面へ戻る
    chat.runAction(m.actions![0]!.run);
    expect(hash()).toBe('payee/7010005013337');
  });

  it('画面の操作がいくつも届いても（手で足した答え）、実行するのは最初の1つだけ。どれもボタンとして残す', async () => {
    // いまのサーバーは1回の答えに1つまでしか送らない。記録した答えの操作のすぐあとに、2つ手で足す
    const b = STREAMS.actions!.body;
    const end = b.indexOf('\n\n', b.indexOf('event: action')) + 2;
    const extra =
      'event: action\ndata: {"type":"action","label":"この事業を開く","action":{"kind":"project","id":"002304"}}\n\n' +
      'event: action\ndata: {"type":"action","label":"「全国健康保険協会」でさがす","action":{"kind":"search","query":"全国健康保険協会"}}\n\n';
    const { store, chat, hash } = setup([sse(b.slice(0, end) + extra + b.slice(end))]);
    const go = vi.spyOn(store, 'go');
    await chat.ask('全国健康保険協会には、いくら出ている？');
    const m = chat.getState().messages[2]!;
    expect(m.actions?.map(a => a.run.kind)).toEqual(['payee', 'project', 'search']);
    expect(replyButtons(m)).toHaveLength(3);
    // 実行したのは最初の1つ（支出先）だけ
    expect(go).toHaveBeenCalledTimes(1);
    expect(hash()).toBe('payee/7010005013337');
    // ボタンを押すと、その画面へ
    chat.runAction(m.actions![1]!.run);
    expect(store.getState().view).toBe('project');
  });

  it('調べている1行は、答えの文が届くと消える', async () => {
    const { chat } = setup([STREAMS.tools!], 2);
    const seen: (string | null | undefined)[] = [];
    chat.subscribe(() => seen.push(chat.getState().messages[2]?.activity));
    await chat.ask('防衛費の内訳は？');
    expect(seen).toContain('お金の流れを調べています');
    expect(chat.getState().messages[2]!.activity).toBeNull();
  });

  it('2問目からは、それまでのやりとりを添えて送る（最初のあいさつは送らない）', async () => {
    const { chat, sent } = setup([STREAMS.text!, STREAMS.tools!]);
    await chat.ask('防衛費はいくら？');
    await chat.ask('内訳は？');
    expect(sent[0]!.messages).toEqual([{ role: 'user', text: '防衛費はいくら？' }]);
    expect(sent[1]!.messages).toEqual([
      { role: 'user', text: '防衛費はいくら？' },
      { role: 'assistant', text: '令和8年度の当初予算で、防衛関係費は9.0兆円です。一般会計の7.3%にあたります。' },
      { role: 'user', text: '内訳は？' }
    ]);
  });

  it('質問の例や画面の中のボタンで聞いても、打ちかけのことばは残る。打ったことばを送ったときは、欄を空にする', async () => {
    const { chat } = setup([STREAMS.text!, STREAMS.text!]);
    chat.setInput('打ちかけのことば');
    await chat.ask('防衛費は？');
    expect(chat.getState().input).toBe('打ちかけのことば');
    chat.setInput(' 消費税は？ ');
    await chat.ask(chat.getState().input);
    expect(chat.getState().input).toBe('');
  });

  it('答えているあいだに、ほかの所から聞かれたら、重ねて聞かずに、閉じていれば開いて見せる', async () => {
    const { store, chat, sent } = setup([STREAMS.text!]);
    const first = chat.ask('防衛費は？');
    store.setDock(false);
    await chat.ask('消費税は？');
    expect(store.getState().dock).toBe(true);
    await first;
    expect(sent).toHaveLength(1);
  });

  it('答えを控えた（refusal）：届いていた文を消して、知らせだけを残す', async () => {
    const { chat } = setup([STREAMS.refusal!], 1);
    const texts: string[] = [];
    chat.subscribe(() => texts.push(chat.getState().messages[2]?.text ?? ''));
    await chat.ask('この答えは控えられる');
    expect(texts).toContain('途中まで書いた答えです。');
    expect(chat.getState().messages[2]).toMatchObject({ text: '', note: { kind: 'refusal' } });
  });

  it('画面を動かしてから控えた（refusal）：画面は動いたまま、なぜ動いたかが分かるようボタンを残す（文と出典は消す）', async () => {
    const body =
      'event: text\ndata: {"type":"text","text":"書きかけ"}\n\n' +
      'event: action\ndata: {"type":"action","label":"このサイトについてを開く","action":{"kind":"view","view":"about"}}\n\n' +
      'event: sources\ndata: {"type":"sources","sources":[{"name":"財務省","url":"https://www.mof.go.jp/"}]}\n\n' +
      'event: done\ndata: {"type":"done","stop":"refusal","message":"控えます。","usage":{}}\n\n';
    const { chat, store } = setup([sse(body)]);
    await chat.ask('なにか');
    const m = chat.getState().messages[2]!;
    expect(store.getState().view).toBe('about');
    expect(m).toMatchObject({ text: '', note: { kind: 'refusal', text: '控えます。' }, sources: [] });
    expect(replyButtons(m).map(b => b.run)).toEqual([{ kind: 'view', view: 'about' }]);
  });

  it('答えの文がなかった質問（控えた・使いすぎ・止めた）は、次の質問といっしょに送り直さない', async () => {
    const { chat, sent } = setup([STREAMS.refusal!, REFUSALS.rate_limited!, STREAMS.text!, STREAMS.text!]);
    await chat.ask('控えられる質問');
    await chat.ask('使いすぎの質問');
    await chat.ask('防衛費はいくら？');
    await chat.ask('次の質問');
    expect(sent[1]!.messages).toEqual([{ role: 'user', text: '使いすぎの質問' }]);
    expect(sent[2]!.messages).toEqual([{ role: 'user', text: '防衛費はいくら？' }]);
    expect(sent[3]!.messages).toEqual([
      { role: 'user', text: '防衛費はいくら？' },
      { role: 'assistant', text: '令和8年度の当初予算で、防衛関係費は9.0兆円です。一般会計の7.3%にあたります。' },
      { role: 'user', text: '次の質問' }
    ]);
    // どの送り方でも、利用者の質問が続けて並ばない
    for (const r of sent) for (let i = 1; i < r.messages.length; i++) expect(r.messages[i]!.role).not.toBe(r.messages[i - 1]!.role);
  });

  it('答えの文が届く前に止めた質問も、送り直さない。届いた文があれば（止めた・途中で失敗）、そこまでを残して送る', () => {
    const msg = (id: number, role: 'user' | 'ai', text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, role, text, ...extra });
    expect(
      conversation([
        msg(1, 'user', '止めた質問'),
        msg(2, 'ai', '', { note: { kind: 'stopped', text: '止めました。' } }),
        msg(3, 'user', '途中まで答えた質問'),
        msg(4, 'ai', '途中まで', { note: { kind: 'error', text: '失敗' } }),
        msg(5, 'user', '答えを待っている質問'),
        msg(6, 'ai', '', { thinking: true })
      ])
    ).toEqual([
      { role: 'user', text: '途中まで答えた質問' },
      { role: 'assistant', text: '途中まで' }
    ]);
    expect(conversation([])).toEqual([]);
  });

  it('AIの鍵がない：かんたん応答が答え、そのことを1行で添える', async () => {
    const { chat, store } = setup([REFUSALS.not_configured!]);
    await chat.ask('防衛費は何に使われているの？');
    const m = chat.getState().messages[2]!;
    expect(m.by).toBe('local');
    expect(m.note).toEqual({ kind: 'fallback', text: FALLBACK_NOTE });
    expect(m.text).toContain('防衛関係費は9.0兆円');
    expect(store.getState().view).toBe('flow');
  });

  it('だれが答えるか：確かめる前は unknown。鍵がないと分かったら down、AIが答えたら up に戻る', async () => {
    const { chat } = setup([REFUSALS.not_configured!, STREAMS.text!]);
    expect(chat.getState().ai).toBe('unknown');
    await chat.ask('防衛費は何に使われているの？');
    expect(chat.getState().ai).toBe('down');
    expect(whoAnswers('ai', chat.getState().ai)).toMatchObject({ tag: 'かんたん応答', state: 'AIにつながりません' });
    await chat.ask('防衛費はいくら？');
    expect(chat.getState().ai).toBe('up');
    expect(chat.getState().messages[4]!.by).toBe('ai');
  });

  it('使いすぎで断られても、AIにはつながっている（up）', async () => {
    const { chat } = setup([REFUSALS.rate_limited!]);
    await chat.ask('なにか');
    expect(chat.getState().ai).toBe('up');
  });

  it('送る前に、いま保存されている設定を読み直す：ほかのタブで「設定の要約をAIに送る」を切っていたら、知らせを取りこぼしたタブでも送らない', async () => {
    vi.stubGlobal('localStorage', fakeStorage());
    try {
      const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
      // もう1つのタブ（同じ保存を使う）
      const other = new AppStore(makeModel(), env);
      other.usePreset('person');
      other.setSendToAi(true);
      const { store, chat, sent } = setup([STREAMS.text!, STREAMS.text!]);
      await chat.probe();
      expect(chat.getState().ai).toBe('up');
      await chat.ask('防衛費はいくら？');
      expect(sent[0]!.profile).toMatch(/^立場：個人／/);
      // ほかのタブで切った。このタブには知らせが届いていない
      other.setSendToAi(false);
      expect(store.getState().pf.sendToAi).toBe(true);
      await chat.ask('内訳は？');
      expect(sent[1]!.profile).toBeUndefined();
      expect(store.getState().pf.sendToAi).toBe(false);
      // しなかった操作ではない（「もう一度操作してください」とは言わない）
      expect(store.getState().stale).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('probe：開いたときに1回だけ確かめる。答えのほうが新しければ、答えで分かったことを使う', async () => {
    let calls = 0;
    let release: (r: Response) => void = () => {};
    const health = () => {
      calls++;
      return new Promise<Response>(r => (release = r));
    };
    const { chat } = setup([STREAMS.text!], 0, { health });
    const p = chat.probe();
    void chat.probe();
    expect(calls).toBe(1);
    // 確かめているあいだに、AIが答えた
    await chat.ask('防衛費はいくら？');
    expect(chat.getState().ai).toBe('up');
    release(Response.json({ ok: true, chat: false }));
    await p;
    expect(chat.getState().ai).toBe('up');
    await chat.probe();
    expect(calls).toBe(1);
  });

  it('probe：鍵のないサーバーなら、質問する前から down（見出しは「かんたん応答」）', async () => {
    const { chat } = setup([], 0, { health: async () => Response.json({ ok: true, chat: false }) });
    await chat.probe();
    expect(chat.getState().ai).toBe('down');
    const reach = setup([], 0, { health: () => Promise.reject(new TypeError('Failed to fetch')) });
    await reach.chat.probe();
    expect(reach.chat.getState().ai).toBe('down');
  });

  it('少しずつ届く文は、1こまに1回だけ書きかえる（届くたびに会話全体を描き直さない）', async () => {
    const frames: (() => void)[] = [];
    let asked = 0;
    const frame: FrameScheduler = fn => {
      asked++;
      frames.push(fn);
      return () => {
        const i = frames.indexOf(fn);
        if (i >= 0) frames.splice(i, 1);
      };
    };
    const n = 400;
    let events = '';
    for (let i = 0; i < n; i++) events += `event: text\ndata: {"type":"text","text":"あいう"}\n\n`;
    events += 'event: done\ndata: {"type":"done","stop":"end","usage":{}}\n\n';
    const { chat } = setup([sse(events)], 0, { frame });
    let renders = 0;
    chat.subscribe(() => renders++);
    await chat.ask('長い答え');
    const m = chat.getState().messages[2]!;
    expect(m.text).toBe('あいう'.repeat(n));
    // 1こまのあいだに400件届いても、1こまを頼むのは1回だけ。書きかえは数回（質問・答え終わり・busy の解除）
    expect(asked).toBe(1);
    expect(renders).toBeLessThan(6);
    // 答え終わったら、まだ来ていない1こまは取り消してある
    expect(frames).toHaveLength(0);
  });

  it('長すぎる質問は送らず、入力を残してそう知らせる。直すと知らせは消える', async () => {
    const { chat, sent } = setup([STREAMS.text!]);
    const long = 'あ'.repeat(2001);
    chat.setInput(long);
    await chat.ask(long);
    expect(sent).toHaveLength(0);
    expect(chat.getState().messages).toHaveLength(1);
    expect(chat.getState().input).toBe(long);
    expect(chat.getState().notice).toContain('2,000字まで');
    expect(chat.overLimit(long)).toEqual({ chars: 2001, max: 2000 });
    chat.setInput('短く');
    expect(chat.getState().notice).toBeNull();
  });

  it('止める：届いたところまでの文と操作を残し、止めたことを添える', async () => {
    const { chat } = setup([STREAMS.long!], 5);
    const done = chat.ask('防衛費の内訳と、これまでの推移をくわしく教えて');
    await vi.waitFor(() => expect(chat.getState().messages[2]?.text.length).toBeGreaterThan(10));
    chat.stop();
    await done;
    const m = chat.getState().messages[2]!;
    expect(m.text.length).toBeGreaterThan(10);
    expect(m.text.length).toBeLessThan(200);
    expect(m.note?.kind).toBe('stopped');
    expect(m.actions?.[0]?.run).toEqual({ kind: 'flow', id: 'defense', drill: true });
    expect(chat.getState().busy).toBe(false);
  });
});

describe('会話の進行（かんたん応答）', () => {
  it('答えの操作は1回だけ実行し、ボタンとして残す', async () => {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(makeModel(), env);
    const go = vi.spyOn(store, 'go');
    const chat = new ChatController(store, createLocalProvider(), () => true);
    await chat.ask('いちばん大きい支出は？');
    const m = chat.getState().messages[2]!;
    expect(m.by).toBe('local');
    expect(replyButtons(m)).toHaveLength(1);
    expect(go.mock.calls.length).toBeLessThanOrEqual(1);
    expect(store.getState().view).toBe('flow');
  });

  it('かんたん応答のボタン（actions）は、届いても実行しない。押したときだけ、その画面へ（答えられない質問の「〜で探す」が画面を動かさない）', async () => {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(makeModel(), env);
    const go = vi.spyOn(store, 'go');
    const p: ChatProvider = { kind: 'local', modeLabel: '', footnote: '', ask: async () => ({ text: 'さがせます。', actions: [{ label: '「物価高」でさがす', run: { kind: 'search', query: '物価高' } }] }) };
    const chat = new ChatController(store, p, () => true);
    await chat.ask('物価高');
    const m = chat.getState().messages[2]!;
    expect(m.by).toBe('local');
    expect(go).not.toHaveBeenCalled();
    expect(store.getState().view).toBe('home');
    expect(replyButtons(m).map(b => b.label)).toEqual(['「物価高」でさがす']);
    chat.runAction(m.actions![0]!.run);
    expect(store.getState().view).toBe('search');
    expect(hash).toBe('search/' + encodeURIComponent('物価高'));
  });

  it('ボタンの並び：かんたん応答の操作のあとにサーバーの操作、重なりは1つ', () => {
    const a = { label: 'A', run: { kind: 'view', view: 'me' } } as const;
    const b = { label: 'B', run: { kind: 'search', query: 'x' } } as const;
    expect(replyButtons({ action: a, actions: [b, { ...a, label: 'A2' }] })).toEqual([a, b]);
    expect(replyButtons({})).toEqual([]);
  });

  it('答えの「きょう」は、画面と同じ（state.today）。0時の知らせより先に聞かれたら、先に画面ごと新しい日にする', async () => {
    let hash = 'home';
    // 日本時間 12月3日 23時59分50秒から始める
    let t = Date.parse('2026-12-03T14:59:50Z');
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date(t) };
    const store = new AppStore(makeModel(), env);
    const seen: string[] = [];
    const p: ChatProvider = { modeLabel: '', footnote: '', ask: async (_q, ctx) => (seen.push(ctx.today), { text: 'はい' }) };
    const chat = new ChatController(store, p, () => true);
    await chat.ask('なにか');
    expect(seen).toEqual(['2026-12-03']);
    // 0時を過ぎたが、まだ知らせ（0時のタイマー・タブが見えたとき）が来ていない。聞いたときに、画面と答えが同じ新しい日になる
    t = Date.parse('2026-12-03T15:00:05Z');
    expect(store.getState().today).toBe('2026-12-03');
    await chat.ask('なにか');
    expect(seen).toEqual(['2026-12-03', '2026-12-04']);
    expect(store.getState().today).toBe('2026-12-04');
  });

  describe('答えが届いたときの画面の動き：聞いたときと同じ画面（同じアドレス）にいるときだけ。待つ長さを過ぎた答えは、ボタンだけ', () => {
    const Q = '半導体の補助金は？';
    /** 届かない大きなファイル（止まった通信） */
    const stalled = () => new Promise<never>(() => undefined);
    const make = (provider: ChatProvider) => {
      let hash = 'home';
      const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
      // 手元の4種類に「半導体」が当たらないデータ（大きなファイルを待つことになる）
      const store = new AppStore(makeModel({ updates: { generatedAt: '2026-12-03T00:00:00.000Z', items: [] } }), env);
      const chat = new ChatController(store, provider, () => true, now);
      return { store, chat, hash: () => hash };
    };
    const LIST = { kind: 'programs', aud: 'all' } as const;
    /** 政策の動きや国の事業に当たるかを調べきれなかった話題は、さがすボタンも出す（chat/local.ts の ansTopic） */
    const FIND = { kind: 'search', query: '半導体' } as const;

    it('かんたん応答：大きなファイルが届かないまま、読む人がほかの画面へ行った。待つ長さを過ぎても画面は動かず、答えの下に一覧のボタン', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const { store, chat, hash } = make(createLocalProvider([stalled]));
        const go = vi.spyOn(store, 'go');
        const done = chat.ask(Q);
        await vi.advanceTimersByTimeAsync(300);
        store.go('updates');
        await vi.advanceTimersByTimeAsync(LATER_WAIT_MS);
        await done;
        expect(go).toHaveBeenCalledTimes(1);
        expect(store.getState().view).toBe('updates');
        expect(hash()).toBe('updates');
        const m = chat.getState().messages[2]!;
        expect(m.action).toBeUndefined();
        expect(m.text).toContain('名前や説明に「半導体」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。');
        expect(replyButtons(m).map(b => b.run)).toEqual([FIND, LIST]);
        expect(m.text).not.toContain('決まった規則では答えられません');
        expect(chat.getState().busy).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('かんたん応答：同じ画面で待っていても、待つ長さを過ぎて出た答えは、ひとりでに画面を動かさない（一覧はボタンで開く）', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const { store, chat, hash } = make(createLocalProvider([stalled]));
        const done = chat.ask(Q);
        // 待っているあいだは、何を待っているかを、いま調べていることの1行で言う（「考えています…」のままにしない）
        await vi.advanceTimersByTimeAsync(LATER_NOTE_MS);
        expect(chat.getState().messages[2]).toMatchObject({ thinking: true, activity: LATER_NOTE, text: '' });
        await vi.advanceTimersByTimeAsync(LATER_WAIT_MS);
        await done;
        expect(store.getState().view).toBe('home');
        expect(hash()).toBe('home');
        const m = chat.getState().messages[2]!;
        expect(m.activity).toBeNull();
        expect(m.action).toBeUndefined();
        expect(m.text).toContain('名前や説明に「半導体」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。');
        expect(replyButtons(m).map(b => b.run)).toEqual([FIND, LIST]);
        chat.runAction(replyButtons(m)[1]!.run);
        expect(store.getState().view).toBe('find');
      } finally {
        vi.useRealTimers();
      }
    });

    it('かんたん応答：待たずに出た答えは、これまでどおり画面を動かす（同じ画面にいるとき）', async () => {
      const { store, chat } = make(createLocalProvider([stalled]));
      await chat.ask('いま受付中の補助金は？');
      expect(store.getState().view).toBe('find');
      expect(chat.getState().messages[2]!.action?.run).toEqual(LIST);
    });

    it('サーバーのAI：答え（操作）が届く前に読む人がほかの画面へ行ったら、画面は動かさず、操作はボタンとして残す。同じ画面にいれば動かす', async () => {
      for (const moved of [true, false]) {
        let release = (): void => {};
        const gate = new Promise<void>(r => (release = r));
        const act = { label: '制度の一覧を開く', run: LIST };
        const ai: ChatProvider = {
          kind: 'ai',
          modeLabel: '',
          footnote: '',
          ask: async (_q, _c, o) => {
            await gate;
            o?.onText?.('制度の一覧です。');
            o?.onAction?.(act);
            return { text: '制度の一覧です。', by: 'ai', actions: [act] };
          }
        };
        const { store, chat, hash } = make(ai);
        const done = chat.ask('補助金の一覧を開いて');
        await Promise.resolve();
        if (moved) store.go('flow');
        release();
        await done;
        expect(store.getState().view, String(moved)).toBe(moved ? 'flow' : 'find');
        expect(hash(), String(moved)).toBe(moved ? 'flow' : 'find');
        expect(replyButtons(chat.getState().messages[2]!).map(b => b.run), String(moved)).toEqual([LIST]);
      }
    });

    it('サーバーのAI（記録した答え）：文が「画面に開きました」と言っても、ほかの画面へ行っていて動かさなかったなら、答えの下にそう1行で言う。同じ画面にいれば言わない', async () => {
      const rec = STREAMS.actionSearch!;
      const SEARCH = { kind: 'search', query: '全国健康保険協会' } as const;
      for (const moved of [true, false]) {
        let release = (): void => {};
        const gate = new Promise<void>(r => (release = r));
        // 答えは、release のあとに一度に届く
        const fetchImpl = (async (url: RequestInfo | URL) => {
          if (String(url).endsWith('/healthz')) return Response.json({ ok: true, chat: true });
          await gate;
          return new Response(rec.body, { status: rec.status, headers: rec.headers });
        }) as typeof fetch;
        const { store, chat, hash } = make(createRemoteProvider({ base: 'http://127.0.0.1:4352', fallback: createLocalProvider(), fetchImpl }));
        const done = chat.ask('全国健康保険協会が出てくるものを探して');
        if (moved) store.go('flow');
        release();
        await done;
        const m = chat.getState().messages[2]!;
        expect(m.by, String(moved)).toBe('ai');
        expect(m.text, String(moved)).toContain('画面に開きました');
        expect(replyButtons(m).map(b => b.run), String(moved)).toEqual([SEARCH]);
        if (moved) {
          expect(hash()).toBe('flow');
          expect(m.note).toEqual({ kind: 'stayed', text: NOTE.stayed });
        } else {
          expect(store.getState().view).toBe('search');
          expect(m.note).toBeUndefined();
        }
      }
      expect(NOTE.stayed).toBe('ほかの画面をご覧になっていたので、画面は動かしていません。上のボタンで開けます。');
    });

    it('かんたん応答：待つ長さのうちに読めずに終わった答えも、画面は動かさず、一覧はボタンで開く（動かさなかったという1行は要らない）。AIにつながらず代わりに答えたときは、その知らせに続ける', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        for (const moved of [true, false]) {
          let release = (): void => {};
          const gate = new Promise<void>(r => (release = r));
          // 大きなファイルは、release のあとに読めずに終わる（調べきれないので、一覧はボタンだけ。待つ長さは過ぎていない）
          const { store, chat, hash } = make(createLocalProvider([() => gate.then(() => Promise.reject(new Error('読めません')))]));
          const done = chat.ask(Q);
          if (moved) store.go('updates');
          release();
          await done;
          const m = chat.getState().messages[2]!;
          expect(m.action, String(moved)).toBeUndefined();
          expect(replyButtons(m).map(b => b.run), String(moved)).toEqual([FIND, LIST]);
          expect(hash(), String(moved)).toBe(moved ? 'updates' : 'home');
          expect(m.note, String(moved)).toBeUndefined();
        }
        // AIにつながらず、かんたん応答が代わりに答えた（知らせの欄は1つなので、AIにつながらなかった知らせに続ける）
        let release = (): void => {};
        const gate = new Promise<void>(r => (release = r));
        const down = (async (url: RequestInfo | URL) => {
          await gate;
          throw new TypeError(`つながりません：${String(url)}`);
        }) as typeof fetch;
        const { store, chat, hash } = make(createRemoteProvider({ base: 'http://127.0.0.1:4352', fallback: createLocalProvider(), fetchImpl: down }));
        const done = chat.ask('いま受付中の補助金は？');
        store.go('updates');
        release();
        await done;
        const m = chat.getState().messages[2]!;
        expect(hash()).toBe('updates');
        expect(m.by).toBe('local');
        expect(m.action?.run).toEqual(LIST);
        expect(m.note).toEqual({ kind: 'fallback', text: `${FALLBACK_NOTE}${NOTE.stayed}` });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('止めたときの知らせ：答えの文が届いていれば「ここまでの答えです」、1字も届いていなければ「止めました。」だけ（どちらの答え方でも）', () => {
    const make = (provider: ChatProvider) => {
      const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
      const store = new AppStore(makeModel({ updates: { generatedAt: '2026-12-03T00:00:00.000Z', items: [] } }), env);
      return new ChatController(store, provider, () => true, now);
    };
    /** 止められるまで答えないAI。first があれば、はじめにその文を届ける */
    const ai = (first: string): ChatProvider => ({
      kind: 'ai',
      modeLabel: '',
      footnote: '',
      ask: (_q, _c, o) =>
        new Promise((_, reject) => {
          if (first) o?.onText?.(first);
          o?.signal?.addEventListener('abort', () => reject(new DOMException('止めました', 'AbortError')));
        })
    });

    it('かんたん応答（大きなファイルを待っているあいだに止めた）：「止めました。」だけ', async () => {
      const chat = make(createLocalProvider([() => new Promise<never>(() => undefined)]));
      const done = chat.ask('半導体の補助金は？');
      await Promise.resolve();
      chat.stop();
      await done;
      expect(chat.getState().messages[2]).toMatchObject({ text: '', thinking: false, note: { kind: 'stopped', text: '止めました。' } });
      expect(NOTE.stoppedEmpty).toBe('止めました。');
    });

    it('サーバーのAI：文が届く前に止めたら「止めました。」だけ。届いたあとなら、その文と「止めました。ここまでの答えです。」', async () => {
      const none = make(ai(''));
      const d1 = none.ask('防衛費は？');
      await Promise.resolve();
      none.stop();
      await d1;
      expect(none.getState().messages[2]).toMatchObject({ text: '', note: { kind: 'stopped', text: NOTE.stoppedEmpty } });
      const part = make(ai('防衛費は、'));
      const d2 = part.ask('防衛費は？');
      await Promise.resolve();
      part.stop();
      await d2;
      expect(part.getState().messages[2]).toMatchObject({ text: '防衛費は、', note: { kind: 'stopped', text: NOTE.stopped } });
      expect(NOTE.stopped).toBe('止めました。ここまでの答えです。');
    });

    it('サーバーのAI：ほかの画面へ行ったあとに操作が届き（画面は動かさない）、そのあと止めたら、止めた知らせに、画面を動かしていないことを続ける', async () => {
      const act = { label: '「防衛」でさがす', run: { kind: 'search', query: '防衛' } } as const;
      let send = (): void => {};
      const p: ChatProvider = {
        kind: 'ai',
        modeLabel: '',
        footnote: '',
        ask: (_q, _c, o) =>
          new Promise((_, reject) => {
            send = () => {
              o?.onText?.('「防衛」でさがした結果を、画面に開きました。');
              o?.onAction?.(act);
            };
            o?.signal?.addEventListener('abort', () => reject(new DOMException('止めました', 'AbortError')));
          })
      };
      const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
      const store = new AppStore(makeModel(), env);
      const chat = new ChatController(store, p, () => true, now);
      const done = chat.ask('防衛のものを探して');
      store.go('flow');
      send();
      chat.stop();
      await done;
      expect(store.getState().view).toBe('flow');
      const m = chat.getState().messages[2]!;
      expect(replyButtons(m).map(b => b.run)).toEqual([act.run]);
      expect(m.note).toEqual({ kind: 'stopped', text: `${NOTE.stopped}${NOTE.stayed}` });
    });
  });

  it('やりとりを消す（reset）：あいさつだけに戻る。待っていた答えがおくれて届いても、出さず、画面もウォッチも動かさない。すぐ次を聞ける', async () => {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(makeModel(), env);
    const waits: ((r: ChatReply) => void)[] = [];
    let send: ((a: ReplyAction) => void) | undefined;
    // 止めても返事をする provider（止まらない通信）
    const p: ChatProvider = {
      kind: 'ai', modeLabel: '', footnote: '',
      ask: (_q, _c, o) => {
        send ??= o?.onAction;
        return new Promise(r => waits.push(r));
      }
    };
    const chat = new ChatController(store, p, () => true, now);
    const first = chat.getState().messages;
    const flow = { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } } as const;
    const late = chat.ask('いまの設定に合う制度は？');
    chat.setInput('打ちかけ');
    chat.reset();
    expect(chat.getState()).toMatchObject({ messages: first, busy: false, input: '', notice: null });
    // つぎの質問を待っているあいだに、前の答えが届く
    const next = chat.ask('防衛費は？');
    send!(flow);
    waits[0]!({ text: '設定に合う制度は…', by: 'ai', action: flow, effects: [{ kind: 'watch-matter', id: 'shuseian' }] });
    await late;
    expect(chat.getState().busy).toBe(true);
    expect(store.getState().view).toBe('home');
    expect(store.getState().watch.matters).toEqual([]);
    expect(chat.getState().messages.map(m => m.text)).toEqual([first[0]!.text, '防衛費は？', '']);
    waits[1]!({ text: '9.0兆円です。', by: 'ai' });
    await next;
    expect(chat.getState().busy).toBe(false);
    expect(chat.getState().messages.at(-1)!.text).toBe('9.0兆円です。');
    chat.reset();
    expect(chat.getState().messages).toEqual(first);
  });

  it('provider が kind を持たないときは、かんたん応答として扱う', async () => {
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const p: ChatProvider = { modeLabel: '', footnote: '', ask: async () => ({ text: 'はい' }) };
    const chat = new ChatController(new AppStore(makeModel(), env), p, () => true);
    await chat.ask('なにか');
    expect(chat.getState().messages[2]).toMatchObject({ text: 'はい', by: 'local' });
  });
});
