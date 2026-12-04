/**
 * 「AIに聞く」の会話の進行。質問を provider に渡し、答えを少しずつ表示して、画面も動かす。
 * 画面（Dock）からは useSyncExternalStore で読む。
 *
 * 画面を動かす操作は、1つの答えにつき最初の1つだけを実行する（サーバーのAIなら届いたとき、かんたん応答なら答えが出たとき）。
 * 操作は、どれもあとから押せるボタンとして答えの下に残す。
 *
 * 少しずつ届く答えの文は、画面の1こま（requestAnimationFrame）に1回だけ書きかえる（届くたびに会話全体を描き直さない）。
 * サーバーのAIにつながるか（state.ai）は、probe と、答えごとに分かったこと（reply.reach）で更新する。
 */
import type { ChatTurn } from '../../../shared/chat.ts';
import { CHAT_GREETING } from '../content.ts';
import { todayJst } from '../lib/dates.ts';
import type { AppStore } from '../state/store.ts';
import type { SourceLink } from '../types.ts';
import { applyChatEffects, runViewAction } from './actions.ts';
import { questionLength } from './request.ts';
import { screenLabel } from './screen.ts';
import { NOTE, tooLongNote } from './texts.ts';
import type { AiStatus, ChatNote, ChatProvider, ChatReply, ReplyAction, ViewAction } from './types.ts';

export interface ChatMessage {
  id: number;
  role: 'user' | 'ai';
  text: string;
  /** 答えを待っているあいだ */
  thinking?: boolean;
  /** いま調べていること（1行。答えの文が届きはじめたら消す） */
  activity?: string | null;
  figure?: ChatReply['figure'];
  /** かんたん応答の操作（1つ） */
  action?: ReplyAction;
  /** サーバーのAIの操作（届いた順） */
  actions?: ReplyAction[];
  sources?: SourceLink[];
  source?: string;
  note?: ChatNote;
  /** 答えた側（'ai'：サーバーのAI／'local'：かんたん応答） */
  by?: 'ai' | 'local';
  /** 答えでウォッチを書きかえたのに、このブラウザーに保存できなかった（答えの下に「ファイルに保存」を出す） */
  unsaved?: boolean;
}

export interface ChatState {
  messages: ChatMessage[];
  busy: boolean;
  /** 入力欄の文字 */
  input: string;
  /** 入力欄のそばに出す知らせ（質問が長すぎて送らなかった、など）。なければ null */
  notice: string | null;
  /** サーバーのAIにつながるか（provider が 'ai' のときだけ意味がある） */
  ai: AiStatus;
}

/** 次の1こまで fn を呼ぶ。返す関数で取り消す（ブラウザーの外では 16ms 後） */
export type FrameScheduler = (fn: () => void) => () => void;

const nextFrame: FrameScheduler = fn => {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(fn);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(fn, 16);
  return () => clearTimeout(id);
};

const FAILED = 'うまく答えを取得できませんでした。もう一度お試しください。';
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const sameRun = (a: ReplyAction, b: ReplyAction): boolean => JSON.stringify(a.run) === JSON.stringify(b.run);

/**
 * これまでのやりとり（古い順）。最初のあいさつは除く。
 * 答えの文がなかった質問（控えた・使いすぎで断られた・送る前に断られた・文が届く前に止めた・失敗した）は、
 * その答えといっしょに除く。残すと、次の質問といっしょにもう一度送られてしまう（サーバーは続いた質問を1つにまとめる）。
 */
export function conversation(messages: readonly ChatMessage[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role !== 'user' || !m.text.trim()) continue;
    const reply = messages[i + 1];
    if (!reply || reply.role !== 'ai' || reply.thinking || !reply.text.trim()) continue;
    out.push({ role: 'user', text: m.text }, { role: 'assistant', text: reply.text });
    i++;
  }
  return out;
}

/** 答えの下に並べるボタン（かんたん応答の操作のあとに、サーバーのAIの操作。重なりなし） */
export function replyButtons(m: Pick<ChatMessage, 'action' | 'actions'>): ReplyAction[] {
  const out: ReplyAction[] = [];
  for (const a of [...(m.action ? [m.action] : []), ...(m.actions ?? [])]) if (!out.some(b => sameRun(a, b))) out.push(a);
  return out;
}

export class ChatController {
  readonly provider: ChatProvider;
  private readonly store: AppStore;
  private readonly reducedMotion: () => boolean;
  private state: ChatState;
  private readonly listeners = new Set<() => void>();
  private nextId = 1;
  private ctl: AbortController | null = null;
  private readonly frame: FrameScheduler;
  /** probe を始めたか（1回だけ） */
  private probed = false;
  /** 答えで state.ai が決まった回数（probe の結果が古くなったかを見分ける） */
  private learned = 0;

  constructor(store: AppStore, provider: ChatProvider, reducedMotion: () => boolean = () => false, frame: FrameScheduler = nextFrame) {
    this.store = store;
    this.provider = provider;
    this.reducedMotion = reducedMotion;
    this.frame = frame;
    this.state = { messages: [{ id: 0, role: 'ai', text: CHAT_GREETING }], busy: false, input: '', notice: null, ai: 'unknown' };
  }

  /**
   * サーバーのAIにつながるかを確かめる（1回だけ。画面が「AIに聞く」を開いたときに呼ぶ）。
   * 確かめているあいだに答えが届いて分かったときは、そちらを使う
   */
  probe = async (): Promise<void> => {
    if (this.probed || !this.provider.probe || this.provider.kind !== 'ai') return;
    this.probed = true;
    const seen = this.learned;
    const r = await this.provider.probe();
    if (this.learned === seen && this.state.ai !== r) this.set({ ai: r });
  };

  getState = (): ChatState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private set(patch: Partial<ChatState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of [...this.listeners]) fn();
  }

  private patchMessage(id: number, patch: Partial<ChatMessage>): void {
    this.set({ messages: this.state.messages.map(m => (m.id === id ? { ...m, ...patch } : m)) });
  }

  setInput = (input: string): void => this.set(this.state.notice ? { input, notice: null } : { input });

  /** 答えを待つのをやめる（表示の途中なら、そこで終える） */
  stop = (): void => {
    this.ctl?.abort();
  };

  /** 答えに付いたボタンを押したとき */
  runAction = (action: ViewAction): void => {
    runViewAction(this.store, action);
    if (this.store.isOverlay()) this.store.setDock(false);
  };

  /** 1回に送れる質問の長さを超えているとき、その字数（超えていなければ null） */
  overLimit = (text: string): { chars: number; max: number } | null => {
    const max = this.provider.maxQuestionChars;
    const chars = questionLength(text);
    return max && chars > max ? { chars, max } : null;
  };


  ask = async (question: string): Promise<void> => {
    const q = String(question ?? '').trim();
    if (!q || this.state.busy) return;
    // 長すぎる質問は、削らずに、送らないでそう知らせる（入力は残す）
    const over = this.overLimit(q);
    if (over) {
      this.set({ notice: tooLongNote(over.chars, over.max) });
      return;
    }
    const store = this.store;
    if (!store.getState().dock) store.setDock(true);

    const history = conversation(this.state.messages.slice(1));
    const userId = this.nextId++;
    const aiId = this.nextId++;
    this.set({
      input: '',
      notice: null,
      busy: true,
      messages: [...this.state.messages, { id: userId, role: 'user', text: q }, { id: aiId, role: 'ai', text: '', thinking: true }]
    });

    const ctl = new AbortController();
    this.ctl = ctl;
    let streamed = '';
    // 届いた文は、1こまに1回だけ書きかえる
    let shown = '';
    let scheduled = false;
    let cancelFrame = (): void => {};
    const flush = (): void => {
      scheduled = false;
      if (streamed === shown) return;
      shown = streamed;
      this.patchMessage(aiId, { text: streamed, thinking: false, activity: null, by: 'ai' });
    };
    const dropFrame = (): void => {
      if (scheduled) cancelFrame();
      scheduled = false;
    };
    let activity: string | null = null;
    let ran = false;
    const arrived: ReplyAction[] = [];
    const runOnce = (a: ReplyAction | undefined): void => {
      if (!a || ran) return;
      ran = true;
      runViewAction(store, a.run);
    };
    try {
      // 送る前に、いま保存されている設定を読み直す（ほかのタブで「設定の要約をAIに送る」を切っていたら、知らせを取りこぼしたタブでも送らない）
      const st = store.latest();
      const reply = await this.provider.ask(
        q,
        {
          model: store.model,
          state: st,
          screen: screenLabel(store.model, st),
          today: todayJst(store.now()),
          history,
          ai: this.state.ai,
          // ウォッチが保存できていないときだけ：保存されているウォッチ（答えが「このタブの中だけ」と言い分けるため）
          storedWatch: st.unsaved.includes('watch') ? store.storedWatch() : undefined
        },
        {
          signal: ctl.signal,
          onText: text => {
            streamed = text;
            if (scheduled) return;
            scheduled = true;
            cancelFrame = this.frame(flush);
          },
          onActivity: label => {
            // 同じなら書きかえない（文が届くたびに「消す」が来る）
            if (label === activity) return;
            activity = label;
            // 文が届いて消えるときは、その文を出すときにいっしょに消す（文のない1こまを作らない）
            if (label === null && streamed !== shown) return;
            // 調べている1行が変わる前に、そこまでの文を出しておく
            if (label !== null) flush();
            this.patchMessage(aiId, { activity: label });
          },
          onAction: a => {
            if (arrived.some(b => sameRun(a, b))) return;
            arrived.push(a);
            this.patchMessage(aiId, { actions: [...arrived] });
            runOnce(a);
          }
        }
      );
      dropFrame();
      const by = reply.by ?? this.provider.kind ?? 'local';
      // この答えで分かった、AIにつながるか
      if (reply.reach) {
        this.learned++;
        if (this.state.ai !== reply.reach) this.set({ ai: reply.reach });
      }
      // ウォッチの書きかえと画面の移動は、答えを表示しはじめる前に行う。
      // 書きかえがこのブラウザーに保存できなかったら、そう言う文（unstored）にかえ、答えの下に「ファイルに保存」を出す
      const stored = reply.effects?.length ? applyChatEffects(store, reply.effects) : true;
      const text = !stored && reply.unstored ? reply.unstored : reply.text;
      runOnce(reply.action ?? reply.actions?.[0]);
      if (!streamed && text && !this.reducedMotion()) {
        // かんたん応答の答え：だれが答えたかと知らせ（AIにつながらなかった など）を、文より先に出す
        this.patchMessage(aiId, { by, note: reply.note?.kind === 'fallback' ? reply.note : undefined });
        for (let i = 0; i <= text.length && !ctl.signal.aborted; i += 3) {
          this.patchMessage(aiId, { text: text.slice(0, i), thinking: false });
          await sleep(12);
        }
      }
      this.patchMessage(aiId, {
        text,
        // 書きかえが保存できなかった・答えが言うウォッチがこのタブの中だけ：答えの下に「ファイルに保存」
        unsaved: stored && !reply.unsaved ? undefined : true,
        thinking: false,
        activity: null,
        figure: reply.figure,
        action: reply.action,
        actions: reply.actions ?? (arrived.length ? arrived : undefined),
        sources: reply.sources,
        source: reply.source,
        note: reply.note,
        by
      });
    } catch {
      dropFrame();
      // 止めたとき・失敗したときも、届いたところまでと、届いた操作は残す
      this.patchMessage(aiId, {
        text: streamed,
        thinking: false,
        activity: null,
        actions: arrived.length ? arrived : undefined,
        note: ctl.signal.aborted ? { kind: 'stopped', text: NOTE.stopped } : { kind: 'error', text: FAILED },
        by: this.provider.kind ?? 'local'
      });
    } finally {
      if (this.ctl === ctl) this.ctl = null;
      this.set({ busy: false });
    }
  };
}
