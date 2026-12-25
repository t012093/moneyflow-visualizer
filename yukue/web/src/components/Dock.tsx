/**
 * 「AIに聞く」。はじめは閉じていて、上のメニューか下のメニューの「AIに聞く」で開く。広い画面では右はしの列（本文の幅がその分せまくなる）、
 * 狭い画面では上にかぶせて開く。閉じたら、どちらでも、開いた所へフォーカスがもどる。
 * かぶせて開いているあいだは、対話の窓（dialog）としてふるまう：うしろの画面（メニュー・本文・ページの終わり・左下の印）には、
 * キーボードでも読み上げでも触れない。フォーカスは中にとどまる。
 * Esc で閉じる。本文のとなりに開いているときは、フォーカスが中にあるときだけ（本文を読んでいる人の Esc では閉じない）。
 * 窓の幅が変わって、となり⇔かぶせる に変わっても、書きかけの欄のフォーカスはそのまま。
 * 答えるのは chat（ChatController）で、ここは表示と入力だけを受け持つ。
 * だれが答えるか（AI か、決まった規則の「かんたん応答」か）は、見出しの札・入力欄の下の1行・答えのいちばん上の印で、いつも本当のことを言う。
 * 答えの下には、画面を動かすボタン、出典のリンク（新しいタブで開く）、知らせ（上限・止めた・待ち時間 など）を出す。
 */
import { Fragment, memo, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as KeyEvent, type ReactNode, type RefObject } from 'react';
import { replyButtons, type ChatMessage } from '../chat/controller.ts';
import { profileForAi } from '../chat/request.ts';
import { screenAi, screenLabel, suggestions } from '../chat/screen.ts';
import { BY_LABEL, whoAnswers } from '../chat/texts.ts';
import { AI_PROFILE_LOCAL, AI_PROFILE_SWITCH } from '../content.ts';
import { aiProfileSummary } from '../lib/aiProfile.ts';
import { entryValueOf } from '../lib/entryState.ts';
import { fmtCho } from '../lib/format.ts';
import { useMediaQuery } from '../lib/hooks.ts';
import { imeWatch } from '../lib/ime.ts';
import { ENTRY_KEY } from '../lib/scrollMemory.ts';
import { isHttps } from '../lib/updates.ts';
import { useApp, useChatState, useUi } from '../state/context.ts';
import { OVERLAY_QUERY } from '../state/store.ts';
import '../styles/chat.css';
import type { SourceLink } from '../types.ts';
import { AiSwitch } from './AiSwitch.tsx';
import { askPeek, backAtRule, endOf, leaveStep, movedByReader, moreBelow, panePlace, type Pane, type Result } from './dockScroll.ts';
import { Ic } from './Icons.tsx';
import { KeepDates } from './KeepDates.tsx';
import { SaveFileAct, StaleLine, useStale } from './Unsaved.tsx';
import { AiTag } from './UpdateBits.tsx';
import { canTakeFocus } from './viewFocus.ts';

function Figure({ figure }: { figure: NonNullable<ChatMessage['figure']> }) {
  const max = Math.max(...figure.items.map(i => i.v), 0) || 1;
  return (
    <div className="fig">
      <p className="fig-t">{figure.title}</p>
      {figure.items.map((i, k) => (
        <div className="hb" key={k}>
          <span className="hb-n">{i.name}</span>
          <span className="hb-t">
            <span className="hb-b" style={{ width: ((i.v / max) * 100).toFixed(1) + '%' }} />
          </span>
          <span className="hb-v">{fmtCho(i.v)}</span>
        </div>
      ))}
    </div>
  );
}

/** 窓の中で、Tab で移れるもの */
const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** はじめに見せる出典の数。ほかは「ほか N件」で開く */
const SOURCES_SHOWN = 3;

/** 出典：小さなリンク（名前 → 公式のページ。新しいタブで開く） */
function Sources({ links }: { links: readonly SourceLink[] }) {
  const [open, setOpen] = useState(false);
  const ok = links.filter(l => isHttps(l.url));
  if (!ok.length) return null;
  const shown = open ? ok : ok.slice(0, SOURCES_SHOWN);
  const rest = ok.length - SOURCES_SHOWN;
  return (
    <div className="ch-src">
      <span className="ch-src-h">出典</span>
      {shown.map((l, i) => (
        <a key={`${i}:${l.url}`} className="srcl ch-chip" href={l.url} target="_blank" rel="noopener">
          <span className="ch-chip-n">{l.name}</span>
          <Ic name="ext" />
          <span className="sr">（新しいタブで開きます）</span>
        </a>
      ))}
      {rest > 0 && (
        <button type="button" className="ch-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '出典をたたむ' : `ほか${rest}件`}
        </button>
      )}
    </div>
  );
}

/** 答えの1行。変わらない行は描き直さない（少しずつ届くあいだに描き直すのは、いま書いている行だけ） */
const Line = memo(KeepDates);

/** 答えの文。行ごとに、文節の切れ目で折る。日付は、曜日の前で行を分けない（「12月8日 / （火）」） */
function Said({ text }: { text: string }) {
  return text.split('\n').map((line, i) => (
    <Fragment key={i}>
      {i > 0 && '\n'}
      <Line text={line} />
    </Fragment>
  ));
}

/** 1つの答え。中身が変わらない答えは描き直さない（少しずつ届くあいだに、前の答えまで描き直さないため） */
const AiMessage = memo(function AiMessage({ m }: { m: ChatMessage }) {
  const { chat } = useApp();
  const buttons = replyButtons(m);
  const activity = m.activity ?? null;
  const showText = !m.thinking && m.text !== '';
  const fallback = m.note?.kind === 'fallback' ? m.note : null;
  const note = m.note && !fallback ? m.note : null;
  // 答えの中身があるときだけ、だれが答えたかを、いちばん上に出す（あいさつ・断りの知らせだけのときは出さない）
  const answered = showText || !!m.figure || buttons.length > 0 || !!m.sources?.length || !!m.source;
  return (
    <div className="msg ai">
      {m.by && (answered || fallback) && (
        <p className="ch-by" data-by={m.by}>
          <span className="ch-by-l">{BY_LABEL[m.by]}</span>
          {fallback && (
            <span className="ch-by-n" data-kind="fallback">
              {fallback.text}
            </span>
          )}
        </p>
      )}
      {m.thinking && !activity && <div className="bub thinking">考えています…</div>}
      {showText && (
        <div className="bub">
          <Said text={m.text} />
        </div>
      )}
      {activity && (
        <p className="ch-act" aria-hidden="true">
          <span className="ch-dot" />
          {activity}
        </p>
      )}
      {m.figure && <Figure figure={m.figure} />}
      {buttons.length > 0 && (
        <div className="ch-acts">
          {/* 鍵は操作の中身（並びの番号にしない：ボタンが1つ外れても、残ったボタンは同じ要素のまま。フォーカスが、ほかのボタンに移らない） */}
          {buttons.map(a => (
            <button
              key={JSON.stringify(a.run)}
              className="act"
              // 押すと、下に結果の1行（fileNote）が出る：その1行が見えるように、欄が動く（paneKeeper の pressed）
              data-retry={a.run.kind === 'retry' ? '' : undefined}
              type="button"
              // 読み直しているあいだ：ボタンは置いたまま（フォーカスを残す）、押せないことだけを伝える。下の1行が「読み込んでいます…」と言う
              aria-disabled={a.busy ? true : undefined}
              onClick={() => {
                if (!a.busy) chat.runAction(a.run);
              }}
            >
              <Ic name="arrow" />
              {a.label}
            </button>
          ))}
        </div>
      )}
      {/* 答えでウォッチに足したのに、このブラウザーに保存できなかったとき（答えの文も、そう言う） */}
      {m.unsaved && <SaveFileAct keys={['watch']} />}
      {m.sources?.length ? <Sources links={m.sources} /> : m.source ? <p className="msrc">{m.source}</p> : null}
      {/* 知らせの見た目は、種類（data-kind）で分ける。失敗・断り・待ち（error・refusal・wait）は太い字、止めた（stopped）と
          画面を動かさなかった（stayed）は、ほかと同じ控えめな形（styles/chat.css） */}
      {note && (
        <p className="ch-note" data-kind={note.kind}>
          {note.text}
        </p>
      )}
      {/* 読めなかったファイルを読み直したあとの、ファイルの今（ほかの知らせとは別の1行。「AIにつながりません」の知らせは、上に残る） */}
      {m.fileNote && (
        <p className="ch-note" data-kind="file">
          {m.fileNote}
        </p>
      )}
    </div>
  );
});

/** 会話の欄の中身のいちばん上から数えた、要素の上の端（scrollTop と同じ数え方） */
const topIn = (box: HTMLElement, el: Element): number => el.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientTop + box.scrollTop;

/** 読む人が動かした所：上の端に来ている部分（答えの文・図・ボタンの並びなど）と、その深さ。部分が消えたときのために、そのメッセージからの深さも */
interface Held {
  part: Element;
  inPart: number;
  msg: Element;
  inMsg: number;
}

/** 読む人が押した、結果が1行で出るボタン。line は、同じ答え（msg）の中の、その1行の選び方 */
interface Pressed {
  msg: Element;
  button: Element;
  line: string;
}

/** 押すと、結果が1行で出るボタンと、その1行：ファイルの読み直しと、「ファイルに保存」（components/Unsaved.tsx の SaveFileAct） */
const RESULT_LINES: readonly (readonly [button: string, line: string])[] = [
  ['.act[data-retry]', '.ch-note[data-kind="file"]'],
  ['.keep-chat .act', '.keep-chat .keep-msg']
];

function heldAt(box: HTMLElement, now: number): Held | null {
  const under = (el: Element): boolean => topIn(box, el) + el.getBoundingClientRect().height > now;
  const msg = [...box.children].find(under) ?? box.lastElementChild;
  if (!msg) return null;
  const part = [...msg.children].find(under) ?? msg;
  return { part, inPart: now - topIn(box, part), msg, inMsg: now - topIn(box, msg) };
}

/**
 * 会話の欄を、決まった所（dockScroll.ts）に置きつづける。ここは測って動かすだけ。
 * 読む人が動かしたかは、操作の種類（ホイール・指・キー・読み上げ・Tab で画面の外のボタンへ、など）ではなく、ここで置いた位置からずれたかで見分ける。
 * 読む人の位置は、上の端に来ている部分からの深さで覚える：上の答えの高さが変わっても（読み直しの1行が付くなど）、見ている行は動かない
 * （ブラウザーの、位置を保つしくみ（overflow-anchor）は、あるものとないものがあるので、欄では使わない：styles/chat.css の .msgs）
 */
function paneKeeper(ref: RefObject<HTMLDivElement | null>) {
  /** ここで最後に置いた（見た）位置 */
  let known = 0;
  /** そのとき、置こうとした位置（端数のせいで、known とは少しちがうことがある）。読む人が動かしたら、その所 */
  let aim = NaN;
  let held: Held | null = null;
  /**
   * 結果の1行を見せたいボタン。読む人が動かすか、次の質問を送るか、出典を開くまで（1行の文は、あとから変わる：
   * 「…を読み込んでいます…」→「…を読み込めませんでした。」）
   */
  let press: Pressed | null = null;
  /** 答えの上に残す質問の高さ（質問を送ったときに決める） */
  let peek: number | null = null;
  let ro: ResizeObserver | null = null;

  /** 開いているときの欄（閉じているあいだは、測れないので null） */
  const shown = (): HTMLDivElement | null => (ref.current?.clientHeight ? ref.current : null);

  /**
   * 押したボタンの結果の1行がある所（まだ出ていなければ null）。押したあとに新しいやりとりが始まっていて、読む人がそれを見ているなら
   * （自分で動かしていない）、前の答えの1行のために引きもどさない
   */
  const resultAt = (box: HTMLElement): Result | null => {
    if (!press || (!held && press.msg !== box.lastElementChild)) return null;
    const line = press.msg.querySelector(press.line);
    if (!line?.getClientRects().length) return null;
    const top = topIn(box, line);
    return { top, bottom: top + line.getBoundingClientRect().height, button: press.button.isConnected ? topIn(box, press.button) : null };
  };

  const measure = (box: HTMLElement): Pane => {
    const ask = [...box.querySelectorAll('.msg.user')].at(-1);
    const answer = ask?.nextElementSibling;
    // スマホで入力欄を押すと、画面のキーボードが出て、見えている範囲が下へずれ、欄の上のほうが見えなくなる（欄の高さは変わらない）。
    // 質問を打って送ったときは、たいていキーボードが出たままなので、見えている所の上の端にそろえる。指で広げて見ているとき（scale）は、ずれを数えない
    const vv = window.visualViewport;
    const hidden = vv && vv.scale < 1.01 ? Math.max(0, vv.offsetTop - box.getBoundingClientRect().top) : 0;
    return {
      view: box.clientHeight,
      total: box.scrollHeight,
      gap: parseFloat(getComputedStyle(box).paddingTop) || 0,
      hidden,
      exchange: ask && answer ? { ask: topIn(box, ask), answer: topIn(box, answer), peek } : null,
      held: held && (held.part.isConnected ? topIn(box, held.part) + held.inPart : topIn(box, held.msg) + held.inMsg),
      result: resultAt(box)
    };
  };

  /** 端をこえて引っぱられているあいだ（iPhone など）は、端にいるものとする */
  const at = (box: HTMLElement, p: Pane): number => Math.max(0, Math.min(endOf(p), box.scrollTop));

  /** 読む人が動かしていたら、そこを覚える */
  const note = (box: HTMLElement): void => {
    const p = measure(box);
    const now = at(box, p);
    if (!movedByReader(now, known, endOf(p))) return;
    const rule = panePlace({ ...p, held: null, result: null });
    const back = backAtRule(now, rule);
    known = now;
    aim = back ? rule : now;
    press = null;
    held = back ? null : heldAt(box, now);
  };

  /** 下に続きがあるときの印（欄の下の線が濃くなる：styles/chat.css） */
  const mark = (box: HTMLElement, p: Pane): void => {
    box.toggleAttribute('data-more', moreBelow(p, at(box, p), parseFloat(getComputedStyle(box).paddingBottom) || 0));
  };

  const put = (box: HTMLElement): void => {
    const p = measure(box);
    const to = panePlace(p);
    if (!leaveStep(at(box, p), known, to, aim)) {
      if (Math.abs(box.scrollTop - to) >= 1) box.scrollTop = to;
      known = at(box, p);
      aim = to;
    }
    mark(box, p);
  };

  const settle = (): void => {
    const box = shown();
    if (!box) return;
    note(box);
    put(box);
  };

  /** 質問を送ったときと、開いたとき：質問をどれだけ見せるかを決める（見えている高さで。いちばん新しい質問の高さから） */
  const decide = (box: HTMLElement): void => {
    const p = measure(box);
    const ask = [...box.querySelectorAll('.msg.user')].at(-1);
    peek = ask ? askPeek(ask.getBoundingClientRect().height, p.view - p.hidden) : null;
  };

  return {
    /** 新しい質問を送った：読む人がどこにいても、新しいやりとりを見せる */
    asked: (): void => {
      held = null;
      press = null;
      const box = shown();
      if (!box) return;
      decide(box);
      put(box);
      for (const m of box.children) ro?.observe(m);
    },
    /** 開いた：読む人が動かしていたなら、その所。動かしていなければ、いちばん新しいやりとり（閉じると、位置を忘れるブラウザーがある） */
    opened: (): void => {
      const box = shown();
      if (!box) return;
      if (!held) decide(box);
      put(box);
    },
    /** 答えや、欄の高さが変わった */
    settle,
    scrolled: (): void => {
      const box = shown();
      if (!box) return;
      note(box);
      mark(box, measure(box));
    },
    /**
     * 答えの中のボタンを押した。
     *   出典を開く・たたむ（「ほか3件」）　：いまの所に置く（増えた出典を、押した所から読める）
     *   結果が1行で出るボタン（RESULT_LINES）：出たら、その1行が見えるところまで動かす（出たときの settle が置く）
     *   ほかのボタン（画面を動かす操作）　　：欄は何も変えない。押しただけで「読む人が動かした」にすると、届いている途中の答えを追わなくなる
     */
    pressed: (button: Element): void => {
      const box = shown();
      if (!box) return;
      // 押すために動いた分（Tab や読み上げで、離れた所のボタンへ移った）を、先に数えておく。動いた知らせ（scroll）は押したあとに届くので、
      // あとで数えると、押したあとに読む人が動かしたことになって、結果の1行を見せなくなる
      note(box);
      if (button.hasAttribute('aria-expanded')) {
        press = null;
        held = heldAt(box, at(box, measure(box)));
        return;
      }
      const line = RESULT_LINES.find(([b]) => button.matches(b))?.[1];
      const msg = [...box.children].find(m => m.contains(button));
      if (line && msg) press = { msg, button, line };
    },
    /** 欄の高さ（入力欄が伸びた・質問の例が消えた）と、答えの高さ（書体が届いた・出典を開いた）、画面のキーボードを見張る。返す関数でやめる */
    watch: (): (() => void) => {
      const box = ref.current;
      if (typeof ResizeObserver !== 'undefined' && box) {
        ro = new ResizeObserver(settle);
        for (const el of [box, ...box.children]) ro.observe(el);
      }
      const vv = window.visualViewport;
      vv?.addEventListener('resize', settle);
      vv?.addEventListener('scroll', settle);
      return () => {
        ro?.disconnect();
        ro = null;
        vv?.removeEventListener('resize', settle);
        vv?.removeEventListener('scroll', settle);
      };
    }
  };
}

/** 「AIに聞く」を開くボタン（上のメニューか、下のメニュー。いま見えているほう） */
const dockButton = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.hdr .btn-ai, .tabbar button')].find(canTakeFocus);

export function Dock() {
  const { store, chat, model } = useApp();
  const st = useUi();
  const cs = useChatState();
  const overlay = useMediaQuery(OVERLAY_QUERY);
  /** 本文にかぶさって開いている（対話の窓としてふるまう） */
  const modal = st.dock && overlay;
  const dockRef = useRef<HTMLElement>(null);
  /** 開いたときにフォーカスのあった所（閉じたら、そこへもどす） */
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(st.dock);
  const msgsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** 入力欄の上の「設定の要約をAIに送る」：ほかのタブで設定が変わっていて、切りかえなかったときの1行 */
  const pfStale = useStale();
  const [pane] = useState(() => paneKeeper(msgsRef));

  // 入力欄の高さを、中身に合わせる（120px まで）。何か入力するまでは、1行ぶんの自然な高さのまま
  // （会話の欄を置くより先に：長い質問を送ると入力欄が縮み、会話の欄が高くなる。高くなったあとの高さで置く）
  const typed = useRef(false);
  useLayoutEffect(() => {
    const t = inputRef.current;
    if (cs.input) typed.current = true;
    if (!t || !typed.current) return;
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 120) + 'px';
  }, [cs.input, st.dock]);

  // 会話の欄を置く所（決まりは dockScroll.ts）：開いたとき・新しい質問を送ったとき・答えが進んだとき・欄や答えの高さが変わったとき
  useLayoutEffect(() => {
    if (st.dock) pane.opened();
  }, [st.dock, pane]);
  useLayoutEffect(() => pane.asked(), [cs.messages.length, pane]);
  useLayoutEffect(() => pane.settle(), [cs.messages, pane]);
  useEffect(() => pane.watch(), [pane]);

  // ボタンで開いたときは、入力欄にフォーカスを移す
  useEffect(() => {
    if (st.focusAsk > 0) inputRef.current?.focus();
  }, [st.focusAsk]);

  // 開いたときにフォーカスのあった所を覚えておく（入力欄へ移す前・うしろの画面に触れないようにする前に。layout effect は、ふつうの effect より
  // 先に、書いた順に動く）。となりに開いていて、幅が狭くなって本文にかぶさったとき（modal）も、うしろにあったフォーカスを覚える
  useLayoutEffect(() => {
    if (!st.dock) return;
    const from = document.activeElement;
    if (from instanceof HTMLElement && from !== document.body && !dockRef.current?.contains(from)) opener.current = from;
  }, [st.dock, modal]);

  // かぶせて開いているあいだは、うしろの画面に触れないようにする（左下の印は、印の側で：components/Unsaved.tsx）
  useLayoutEffect(() => {
    if (!modal) return;
    const behind = [...document.querySelectorAll<HTMLElement>('.hdr, #main, .foot, .tabbar')];
    for (const el of behind) el.inert = true;
    return () => {
      for (const el of behind) el.inert = false;
    };
  }, [modal]);

  // かぶせて開いたのに、フォーカスが外にあれば（本文のボタンから質問したときなど）、窓へ移す。
  // 閉じたら、どの幅でも、開いた所へもどす（フォーカスが「AIに聞く」の中か、どこにもないときだけ。閉じた中に残すと、次の Tab がページの
  // いちばん上から始まる）。開いた所がもう無い・たたまれた・見えないときは、開くボタン（上のメニューか、下のメニュー）へ。
  // フォーカスが本文にあるまま閉じたとき（マウスで閉じたとき：閉じるボタンの onMouseDown）は、動かさない
  useEffect(() => {
    if (st.dock) {
      wasOpen.current = true;
      const dock = dockRef.current;
      if (modal && dock && !dock.contains(document.activeElement)) dock.focus({ preventScroll: true });
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const from = opener.current;
    opener.current = null;
    const at = document.activeElement;
    if (at && at !== document.body && !dockRef.current?.contains(at)) return;
    const to = from && canTakeFocus(from) ? from : dockButton();
    to?.focus({ preventScroll: true });
  }, [modal, st.dock]);

  /** かぶせて開いているあいだ、Tab は窓の中をめぐる（最後の次は最初、最初の前は最後）。「/」で、うしろの画面の検索へ行かない */
  const onKeyDown = (e: KeyEvent<HTMLElement>): void => {
    if (!modal) return;
    if (e.key === '/') {
      e.stopPropagation();
      return;
    }
    const dock = dockRef.current;
    if (e.key !== 'Tab' || !dock) return;
    const items = [...dock.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.getClientRects().length > 0);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === dock)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // 開いたら、サーバーのAIにつながるかを確かめる（1回だけ。だれが答えるかを、最初から正しく示すため）
  useEffect(() => {
    if (st.dock) void chat.probe();
  }, [st.dock, chat]);

  // 本文にかぶさっているあいだは、うしろの画面をスクロールさせない
  useEffect(() => {
    document.body.style.overflow = st.dock && overlay ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [st.dock, overlay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // 変換中の Esc は、変換をやめるためのもの
      if (e.key !== 'Escape' || e.isComposing || !store.getState().dock) return;
      if (store.isOverlay() || dockRef.current?.contains(document.activeElement)) store.setDock(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  // かぶせて開いているあいだに、ブラウザーの「戻る」「進む」を押したら、閉じて、もどった画面を見せる（開いたままだと、うしろの画面だけが
  // 変わって、何も起きなかったように見える。答えが画面を動かしたあとの「戻る」は、聞いた所へもどる）。質問と答えは残る。
  // popstate は、答えが画面を動かしたとき（新しい項目を積んだとき）にも来るので、前に見た項目（位置の名前がある項目）に来たときだけ
  useEffect(() => {
    const onPop = (e: PopStateEvent): void => {
      if (entryValueOf(e.state, ENTRY_KEY) !== undefined && store.getState().dock && store.isOverlay()) store.setDock(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [store]);

  const send = (): void => {
    void chat.ask(cs.input);
  };
  // 変換を確定する Enter は、送信に使わない（届き方はブラウザーでちがう。lib/ime.ts）
  const [ime] = useState(() => imeWatch());

  const ai = chat.provider.kind === 'ai';
  const last = cs.messages[cs.messages.length - 1];
  const activity = cs.busy && last?.role === 'ai' ? (last.activity ?? '') : '';
  const over = chat.overLimit(cs.input);
  const max = chat.provider.maxQuestionChars;
  const notice = cs.notice ?? (over ? `${over.chars.toLocaleString('ja-JP')}字です。${over.max.toLocaleString('ja-JP')}字までにしてから送ってください。` : null);
  const who = whoAnswers(ai ? 'ai' : 'local', cs.ai);
  // AIにつながると分かっているときだけ、AIの提供元に送ると言う（設定の要約も、そのときだけ送る）
  const up = ai && cs.ai === 'up';
  const sendsProfile = up && profileForAi(st.pf) !== undefined;
  // 設定の要約を送るかの切りかえは、AIが答えて、送る要約があるとき（立場をえらんでいるとき）だけ、入力欄の上に出す
  const offerProfile = up && aiProfileSummary(st.pf) !== '';
  // 入力欄の上の質問の例（答えているあいだは出さない）
  const sugg = cs.busy ? [] : suggestions(model, st, st.today);
  const toMe = (): void => {
    if (store.isOverlay()) store.setDock(false);
  };
  const meLink = (
    <a className="ch-hit" href="#me" onClick={toMe} aria-label="設定（マイページで、送るかどうかを決められます）">
      設定
    </a>
  );

  return (
    // section なのは、aside には dialog の役割を付けられないから（ARIA in HTML）。となりに並ぶときの役割は、aside と同じ complementary
    <section
      className="dock"
      id="dock"
      aria-label="AIに聞く"
      ref={dockRef}
      role={modal ? 'dialog' : 'complementary'}
      aria-modal={modal ? true : undefined}
      // いつも同じ値にする（となり⇔かぶせる が変わったときに外すと、窓そのものにあるフォーカスが body へ落ちる）
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="dock-h">
        <div className="dock-t">
          <strong>AIに聞く</strong>
          <span className="ch-who" data-state={ai ? cs.ai : 'local'} title={who.title}>
            {who.tag}
            <span className="sr">（{who.title}）</span>
          </span>
          {who.state && (
            <span className="ch-state" aria-hidden="true">
              {who.state}
            </span>
          )}
        </div>
        {/* マウスで押しても、フォーカスを動かさない（本文で打っていた・読んでいた所に残す。キーボードなら、閉じたあと、開いた所へもどる） */}
        <button className="icon-btn" type="button" aria-label="閉じる" onMouseDown={e => e.preventDefault()} onClick={() => store.setDock(false)}>
          <Ic name="x" />
        </button>
      </header>
      {/*
       * 画面の名前の終わりが、AIが書いた動きの題なら、そのすぐあとに札（題と同じ行に続ける）。リンクやボタンの外なので、札そのものが
       * 札の説明（「このサイトについて」）へのリンク。押したら、設定へのリンクと同じく、本文にかぶせて開いていれば閉じる（toMe）
       */}
      <p className="ctx">
        いま見ている画面：
        <b>
          {screenLabel(model, st)}
          {screenAi(model, st) && <AiTag link onClick={toMe} />}
        </b>
      </p>
      <div
        className="msgs"
        ref={msgsRef}
        role="log"
        aria-live="polite"
        aria-busy={cs.busy}
        onScroll={pane.scrolled}
        onClick={e => {
          const button = e.target instanceof Element && e.target.closest('button');
          if (button) pane.pressed(button);
        }}
      >
        {cs.messages.map(m =>
          m.role === 'user' ? (
            <div className="msg user" key={m.id}>
              <div className="bub">{m.text}</div>
            </div>
          ) : (
            <AiMessage key={m.id} m={m} />
          )
        )}
      </div>
      {/* 調べていることは、読み上げでも1行ずつ伝える（答えの欄は、答え終わるまで読み上げを待つ） */}
      <p className="sr" role="status">
        {activity}
      </p>
      {/* 質問の例が無いとき（答えているあいだと、事業・支出先・事業の一覧・さがすの画面）は、列ごと出さない（線だけの空の帯を残さない） */}
      {sugg.length > 0 && (
        <div className="sugg">
          {sugg.map(q => (
            <button
              key={q}
              type="button"
              // 押すと、答えているあいだは列ごと消える。キーボード（と読み上げ）で押したときと、フォーカスがこの列の中（キーボードで移った
              // ほかの質問例）にあるときは、消える前にフォーカスを入力欄へ移す（送信と同じ所。消える列に残すと、フォーカスは body へ落ち、
              // キーボードでも読み上げでも居場所を見失う）。
              // フォーカスが列の外にあれば、指やマウスで押してもフォーカスを動かさない（もとの所に残す。入力欄へ移すと、スマホでは画面のキーボードが出て、答えを隠してしまう）
              onMouseDown={e => e.preventDefault()}
              onClick={e => {
                if (e.detail === 0 || e.currentTarget.parentElement?.contains(document.activeElement)) inputRef.current?.focus({ preventScroll: true });
                void chat.ask(q);
              }}
              // 狭い画面では横に流れる1列なので、キーボードで移ったら、その質問例を左の端にそろえて全部見せる
              // （列は質問例の左の端にぴたりと止まる作り（scroll-snap）なので、端にそろえないと、もとの位置に戻ってしまう）。
              // 指やマウスで押したときは動かさない（押しているあいだに動くと、押したことにならない）
              onFocus={e => {
                if (e.currentTarget.matches(':focus-visible')) e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'start' });
              }}
            >
              {q}
            </button>
          ))}
        </div>
      )}
      <p className="ch-notice" id="q-notice" role="status" hidden={!notice}>
        {notice}
      </p>
      {offerProfile && (
        <div className="ch-pf" {...pfStale.area}>
          <AiSwitch id="ch-pf" compact />
          <StaleLine on={pfStale.line} n={pfStale.n} />
        </div>
      )}
      <form
        className="composer"
        onSubmit={e => {
          e.preventDefault();
          send();
        }}
      >
        <label className="sr" htmlFor="q">
          質問を入力{max ? `（${max.toLocaleString('ja-JP')}字まで）` : ''}
        </label>
        <textarea
          id="q"
          ref={inputRef}
          rows={1}
          placeholder="例：防衛費は？"
          value={cs.input}
          aria-invalid={over ? true : undefined}
          aria-describedby={notice ? 'q-notice' : undefined}
          onChange={e => chat.setInput(e.target.value)}
          onCompositionEnd={() => ime.end()}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !ime.owns(e.nativeEvent)) {
              e.preventDefault();
              send();
            }
          }}
        />
        {cs.busy ? (
          <button className="send" type="button" aria-label="止める" onClick={chat.stop}>
            止める
          </button>
        ) : (
          <button className="send" type="submit" aria-label="送信">
            送信
          </button>
        )}
      </form>
      <Foot
        line={
          !ai ? (
            <Sentences text={chat.provider.footnote || who.line} />
          ) : !up ? (
            <Sentences text={who.line} />
          ) : sendsProfile ? (
            <>質問と{meLink}の要約を、AIの提供元にも送ります。</>
          ) : (
            <>
              <Sentences text={who.line} />
              <span className="ch-s">{meLink}は送りません。</span>
            </>
          )
        }
        more={
          <>
            {who.more}
            {up &&
              (offerProfile ? (
                <>
                  {sendsProfile
                    ? `マイページの設定の要約（立場・都道府県など）も、質問といっしょに送ります。送りたくないときは、入力欄の上の「${AI_PROFILE_SWITCH}」を切ります。`
                    : `マイページの設定は送りません。送るときは、入力欄の上の「${AI_PROFILE_SWITCH}」をオンにします（はじめはオフです）。`}
                  {AI_PROFILE_LOCAL}
                </>
              ) : (
                <>
                  {'マイページの設定は送りません。送る・送らないは、'}
                  <a href="#me" onClick={toMe}>
                    マイページ
                  </a>
                  {'で決められます（はじめはオフです）。'}
                </>
              ))}
          </>
        }
      />
    </section>
  );
}

/** 文を「。」ごとにまとめて、折り返すときは文の切れ目で折り返す（文の途中で行が変わらないように） */
function Sentences({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(?<=。)/)
        .filter(Boolean)
        .map((s, i) => (
          <span className="ch-s" key={i}>
            {s}
          </span>
        ))}
    </>
  );
}

/** 入力欄の下の説明：1行と、「くわしく」で開く残り */
function Foot({ line, more }: { line: ReactNode; more: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="dock-foot">
      <div className="ch-foot">
        <p className="ch-foot-l">{line}</p>
        <button type="button" className="ch-foot-b ch-hit" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? 'とじる' : 'くわしく'}
          <Ic name="chev" />
        </button>
      </div>
      <p className="ch-foot-m" id={id} hidden={!open}>
        {more}
      </p>
    </div>
  );
}

/** 狭い画面で「AIに聞く」を開いているあいだ、うしろの画面をうすく覆う。押すと閉じる */
export function Scrim() {
  const { store } = useApp();
  const st = useUi();
  const overlay = useMediaQuery(OVERLAY_QUERY);
  return <div className="scrim" hidden={!(st.dock && overlay)} onClick={() => store.setDock(false)} />;
}
