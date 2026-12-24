/**
 * 「AIに聞く」の会話の進行。質問を provider に渡し、答えを少しずつ表示して、画面も動かす。
 * 画面（Dock）からは useSyncExternalStore で読む。
 *
 * 画面を動かす操作は、1つの答えにつき最初の1つだけを実行する（サーバーのAIなら届いたとき、かんたん応答なら答えが出たとき）。
 * ただし、読む人が、聞いたときと同じ画面（同じアドレス）にいるときだけ。待つあいだにほかの画面へ行っていれば、画面は動かさず、
 * 答えの下にそう1行で言う（答えの文が「画面に開きました」と言っていても：withStayed）。
 * 操作は、どれもあとから押せるボタンとして答えの下に残す。
 *
 * 少しずつ届く答えの文は、画面の1こま（requestAnimationFrame）に1回だけ書きかえる（届くたびに会話全体を描き直さない）。
 * サーバーのAIにつながるか（state.ai）は、probe と、答えごとに分かったこと（reply.reach）で更新する。
 */
import type { ChatTurn } from '../../../shared/chat.ts';
import { CHAT_GREETING } from '../content.ts';
import { fileStatus, type OptionalKey } from '../data/load.ts';
import type { Model } from '../data/model.ts';
import { routePath } from '../state/route.ts';
import type { AppStore } from '../state/store.ts';
import type { SourceLink } from '../types.ts';
import { applyChatEffects, retryAct, retryFileOf, retryOutcome, runViewAction } from './actions.ts';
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
  /**
   * 答えのもとにして読めなかったファイル（答えの下に「〜をもう一度読み込む」がある）と、そのあと読み直したか（tried）。
   * ファイルの今にあわせて、ボタンを出し入れし、読み直したあとは結果を答えの下に1行で出す（syncFiles）
   */
  files?: { key: OptionalKey; tried: boolean }[];
  /**
   * 読めなかったファイルを読み直したあとの、ファイルの今（「〜を読み込んでいます…」「〜を読み込めました。もう一度聞いてください。」など。syncFiles）。
   * note とは別に持つ：AIにつながらずに代わりに答えた、という知らせ（fallback）を、読み直しても消さない
   */
  fileNote?: string;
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
/** いまの画面のアドレス（# のあと。画面とそのさき） */
const addressOf = (store: AppStore): string => {
  const s = store.getState();
  return routePath(s.view, s.arg);
};

/**
 * 届いた操作で画面を動かさなかった（読む人が、聞いたときとちがう画面にいた）答えの知らせ。答えの文が「画面に開きました」と言っていても、
 * 画面は動いていないので、答えの下にそう1行で言う（NOTE.stayed。サーバーのAIでも、かんたん応答でも）。
 * 知らせの欄は1つなので、ほかの知らせ（上限・失敗・止めた・AIにつながらず代わりに答えた）があれば、その文に続ける。
 * 知らせが無ければ、この知らせだけ（kind は stayed。見た目は、止めたときと同じ控えめなもの：components/Dock.tsx）
 */
const withStayed = (note: ChatNote | undefined): ChatNote => (note ? { ...note, text: `${note.text}${NOTE.stayed}` } : { kind: 'stayed', text: NOTE.stayed });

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

/**
 * 読めなかったファイルの答えの、ファイルの今にあわせた形（変わらなければ、そのまま返す）。
 *   読み直す前（読めないまま）：答えの文がそう言っているので、何も足さない。ボタンはそのまま
 *   読み直している：「〜を読み込んでいます…」。ボタンは同じ場所に置いたまま、押せなくする（busy。押しても何も起きないので）
 *   読めた　　　　：「〜を読み込めました。もう一度聞いてください。」（ボタンは、もう出さない）
 *   また読めない　：「〜を読み込めませんでした。」と、ボタンをもう一度押せるようにする
 * ボタンの並びは変えない（キーボードで押したボタンが、読み直しのあいだに消えたり、ほかのファイルのボタンに入れかわったりしないように）。
 * 読み直しは、答えの下のボタンでも、画面の「もう一度読み込む」でもよい（どちらも同じファイルの今を読む）
 */
export function withFileState(m: ChatMessage, data: Pick<Model['data'], 'missing' | 'waiting'>): ChatMessage {
  if (!m.files?.length) return m;
  const failed = (k: OptionalKey): boolean => fileStatus(data, k).state === 'missing';
  const loading = (k: OptionalKey): boolean => fileStatus(data, k).state === 'waiting';
  // 答えが出たときは読めなかったファイルなので、読めない、のほかになっていれば、読み直した（読み直している）
  const files = m.files.map(f => (f.tried || failed(f.key) ? f : { ...f, tried: true }));
  const keys = new Set(files.map(f => f.key));
  const lines = files.filter(f => f.tried).map(f => retryOutcome(f.key, fileStatus(data, f.key)));
  // そのファイルの読み直しのボタン：読めないあいだは押せる。読み直しているあいだは押せない。読めた・置かれていなかったなら外す（null）
  const shown = new Set<OptionalKey>();
  const now = (a: ReplyAction): ReplyAction | null => {
    const k = retryFileOf(a);
    if (!k || !keys.has(k)) return a;
    const busy = loading(k);
    if (!busy && !failed(k)) return null;
    shown.add(k);
    if (!!a.busy === busy) return a;
    return busy ? { ...a, busy: true } : retryAct(k);
  };
  const action = (m.action && now(m.action)) ?? undefined;
  const rest = (m.actions ?? []).flatMap(a => now(a) ?? []);
  // 読めないのにボタンの無いファイル（置かれていないと分かったあとで、また読めなくなった など）には、終わりに足す
  for (const f of files) if (failed(f.key) && !shown.has(f.key)) rest.push(retryAct(f.key));
  const actions = rest.length ? rest : undefined;
  const fileNote = lines.length ? lines.join(' ') : undefined;
  const same =
    files.every((f, i) => f.tried === m.files?.[i]?.tried) &&
    JSON.stringify([action, actions, fileNote]) === JSON.stringify([m.action, m.actions, m.fileNote]);
  return same ? m : { ...m, files, action, actions, fileNote };
}

/** 答えの下に並べるボタン（かんたん応答の操作のあとに、サーバーのAIの操作。重なりなし） */
export function replyButtons(m: Pick<ChatMessage, 'action' | 'actions'>): ReplyAction[] {
  const out: ReplyAction[] = [];
  for (const a of [...(m.action ? [m.action] : []), ...(m.actions ?? [])]) if (!out.some(b => sameRun(a, b))) out.push(a);
  return out;
}

/** はじめのあいさつ */
const GREETING: ChatMessage = { id: 0, role: 'ai', text: CHAT_GREETING };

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
  /** 最後に見た画面のデータ（起動のあとに届いたファイルで入れかわったら、読めなかったファイルの答えを書きかえる：syncFiles） */
  private seenModel: Model;

  constructor(store: AppStore, provider: ChatProvider, reducedMotion: () => boolean = () => false, frame: FrameScheduler = nextFrame) {
    this.store = store;
    this.provider = provider;
    this.reducedMotion = reducedMotion;
    this.frame = frame;
    this.state = { messages: [GREETING], busy: false, input: '', notice: null, ai: 'unknown' };
    this.seenModel = store.model;
    store.subscribe(() => {
      if (store.model === this.seenModel) return;
      this.seenModel = store.model;
      this.syncFiles();
    });
  }

  /** 読めなかったファイルの答えを、ファイルの今にあわせる（withFileState）。変わった答えだけを書きかえる */
  private syncFiles(): void {
    const data = this.store.model.data;
    let changed = false;
    const messages = this.state.messages.map(m => {
      const next = withFileState(m, data);
      if (next !== m) changed = true;
      return next;
    });
    if (changed) this.set({ messages });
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

  /**
   * やりとりをすべて消して、はじめのあいさつだけに戻す（マイページの「すべて消す」。「この設定（…）に合う制度は」のように、設定や聞いたことが
   * 答えの文に残っているため）。答えを待っていれば止め、おくれて届いた答えは、出さず、何もしない（ask の、this.ctl をくらべる所）
   */
  reset = (): void => {
    const ctl = this.ctl;
    this.ctl = null;
    ctl?.abort();
    this.set({ messages: [GREETING], busy: false, input: '', notice: null });
  };

  /**
   * 答えに付いたボタンを押したとき。画面を動かすボタンなら、狭い画面では「AIに聞く」を閉じて、動いた画面を見せる。
   * 読み直し（retry）は、その場で結果を答えの下に出すので（syncFiles）、閉じない
   */
  runAction = (action: ViewAction): void => {
    runViewAction(this.store, action);
    if (action.kind !== 'retry' && this.store.isOverlay()) this.store.setDock(false);
  };

  /** 1回に送れる質問の長さを超えているとき、その字数（超えていなければ null） */
  overLimit = (text: string): { chars: number; max: number } | null => {
    const max = this.provider.maxQuestionChars;
    const chars = questionLength(text);
    return max && chars > max ? { chars, max } : null;
  };


  ask = async (question: string): Promise<void> => {
    const q = String(question ?? '').trim();
    if (!q) return;
    // 答えているあいだに、画面の中の「AIに聞く」を押したとき：閉じていれば開いて、いまの答えを見せる（押しても何も起きない、にしない）
    if (this.state.busy) {
      if (!this.store.getState().dock) this.store.setDock(true);
      return;
    }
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
      // 欄に打ったことばを送ったときだけ、欄を空にする（質問の例や、画面の中の「AIに聞く」を押したときは、打ちかけのことばを残す）
      input: this.state.input.trim() === q ? '' : this.state.input,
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
    // 届いた操作で画面を動かさなかったか（答えの下に、そう1行で言う：withStayed）
    let stayed = false;
    const arrived: ReplyAction[] = [];
    // 聞いたときの画面のアドレス。答え（や操作）が届いたとき、読む人がほかの画面へ行っていれば、画面を動かさない（操作はボタンとして残る）
    const askedAt = addressOf(store);
    const runOnce = (a: ReplyAction | undefined): void => {
      if (!a || ran || this.ctl !== ctl) return;
      ran = true;
      if (addressOf(store) !== askedAt) {
        // 読み直し（retry）は画面を動かさないので、動かさなかったとは言わない
        stayed = a.run.kind !== 'retry';
        return;
      }
      runViewAction(store, a.run);
    };
    try {
      // きょうは、画面と同じ1か所（state.today）から。聞いたときに日本時間の日付が変わっていれば、先に画面ごと新しい日にする
      // （0時のタイマーより先に聞かれても、画面と答えが別の日にならない）
      store.checkDay();
      // 送る前に、いま保存されている設定を読み直す（ほかのタブで「設定の要約をAIに送る」を切っていたら、知らせを取りこぼしたタブでも送らない）
      const st = store.latest();
      const reply = await this.provider.ask(
        q,
        {
          model: store.model,
          state: st,
          screen: screenLabel(store.model, st),
          today: st.today,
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
      // 待っているあいだに、やりとりを消した（reset）
      if (this.ctl !== ctl) return;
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
      // かんたん応答は、action だけを届いたときに実行する。actions は押されたときだけ（答えられない質問の「〜でさがす」は、画面を動かさない）
      runOnce(reply.action ?? (by === 'ai' ? reply.actions?.[0] : undefined));
      const note = stayed ? withStayed(reply.note) : reply.note;
      if (!streamed && text && !this.reducedMotion()) {
        // かんたん応答の答え：だれが答えたかと知らせ（AIにつながらなかった など）を、文より先に出す
        this.patchMessage(aiId, { by, note: note?.kind === 'fallback' ? note : undefined });
        for (let i = 0; i <= text.length && !ctl.signal.aborted; i += 3) {
          this.patchMessage(aiId, { text: text.slice(0, i), thinking: false });
          await sleep(12);
        }
      }
      const actions = reply.actions ?? (arrived.length ? arrived : undefined);
      // 読めなかったファイルの「もう一度読み込む」が付いた答えは、そのファイルの今を追う（答えているあいだに読み直していれば、すぐ合わせる）
      const files = [...(reply.action ? [reply.action] : []), ...(actions ?? [])].flatMap(a => {
        const k = retryFileOf(a);
        return k ? [{ key: k, tried: false }] : [];
      });
      this.patchMessage(aiId, {
        text,
        // 書きかえが保存できなかった・答えが言うウォッチがこのタブの中だけ：答えの下に「ファイルに保存」
        unsaved: stored && !reply.unsaved ? undefined : true,
        thinking: false,
        activity: null,
        figure: reply.figure,
        action: reply.action,
        actions,
        sources: reply.sources,
        source: reply.source,
        note,
        by,
        files: files.length ? files : undefined
      });
      if (files.length) this.syncFiles();
    } catch {
      dropFrame();
      // 止めたとき：届いた文があれば「ここまでの答えです」。文が1字も届いていなければ（かんたん応答は、答えを一度に出すので、いつもこちら）、止めたことだけ
      const note: ChatNote = ctl.signal.aborted ? { kind: 'stopped', text: streamed.trim() ? NOTE.stopped : NOTE.stoppedEmpty } : { kind: 'error', text: FAILED };
      // 止めたとき・失敗したときも、届いたところまでと、届いた操作は残す（届いた操作で画面を動かさなかったなら、そうも言う）
      this.patchMessage(aiId, {
        text: streamed,
        thinking: false,
        activity: null,
        actions: arrived.length ? arrived : undefined,
        note: stayed ? withStayed(note) : note,
        by: this.provider.kind ?? 'local'
      });
    } finally {
      // やりとりを消したあと（reset）に始まった、つぎの答えのじゃまをしない
      if (this.ctl === ctl) {
        this.ctl = null;
        this.set({ busy: false });
      }
    }
  };
}
