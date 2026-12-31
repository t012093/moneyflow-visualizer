/**
 * 「AIに聞く」。はじめは閉じていて、上のメニューか下のメニューの「AIに聞く」で開く。広い画面では右はしの列（本文の幅がその分せまくなる）、
 * 狭い画面では上にかぶせて開く。閉じたら、どちらでも、開いた所へフォーカスがもどる（中のボタンやリンクで画面を開いて閉じたときは、開いた画面へ）。
 * かぶせて開いているあいだは、対話の窓（dialog）としてふるまう：うしろの画面（メニュー・本文・ページの終わり・左下の印）には、
 * キーボードでも読み上げでも触れない。フォーカスは中にとどまる。
 * Esc で閉じる。本文のとなりに開いているときは、フォーカスが中にあるときだけ（本文を読んでいる人の Esc では閉じない）。
 * 窓の幅が変わって、となり⇔かぶせる に変わっても、書きかけの欄のフォーカスはそのまま。
 * 答えるのは chat（ChatController）で、ここは表示と入力だけを受け持つ。
 * だれが答えるか（AI か、決まった規則の「かんたん応答」か）は、見出しの札・入力欄の下の1行・答えのいちばん上の印で、いつも本当のことを言う。
 * 答えの下には、画面を動かすボタン、出典のリンク（新しいタブで開く）、知らせ（上限・止めた・待ち時間 など）を出す。
 */
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as KeyEvent, type ReactNode, type UIEvent as ScrollEvent } from 'react';
import { replyButtons, type ChatMessage } from '../chat/controller.ts';
import { profileForAi } from '../chat/request.ts';
import { openedRs } from '../chat/rsPage.ts';
import { exampleParts, screenAi, screenLabel, suggestions } from '../chat/screen.ts';
import { BY_LABEL, givesHelp, whoAnswers } from '../chat/texts.ts';
import { AI_PROFILE_LOCAL, AI_PROFILE_SWITCH } from '../content.ts';
import { loadRsIndex, loadRsPayees, useLazy } from '../data/lazy.ts';
import { aiProfileSummary } from '../lib/aiProfile.ts';
import { entryValueOf } from '../lib/entryState.ts';
import { askedAt, followAfter, followTo, type Follow, type Pane } from '../lib/follow.ts';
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
import { AnswerText } from './AnswerText.tsx';
import { Ic } from './Icons.tsx';
import { Ja } from './Kit.tsx';
import { SaveFileAct, StaleLine, useStale } from './Unsaved.tsx';
import { AiTag } from './UpdateBits.tsx';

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

/** とても低い窓（400% に大きくした表示、横にした電話）。「AIに聞く」の中身は、題も入力欄もいっしょに動く（styles/chat.css の同じ高さの節） */
const LOW_QUERY = '(max-height:400px)';
/** 質問の例が、はじめの1問のあと、会話の終わりへ移る大きさ（電話の幅と低い窓。答えに場所をゆずる）。もっと低い窓では、はじめから */
const TALK_QUERY = '(max-width:719.98px),(max-height:760px)';
const TALK_FIRST_QUERY = '(max-height:560px)';

/** 会話を読むときに動く要素：会話の欄（.msgs）。とても低い窓では、窓ごと（.dock） */
const boxOf = (msgs: HTMLElement): HTMLElement => (getComputedStyle(msgs).overflowY === 'visible' && msgs.parentElement) || msgs;

/** 答えのはじめの2行ぶんの高さ（px） */
const TWO_LINES = 64;

/**
 * 動く要素のいまの形（lib/follow.ts）。いちばん上に出すもの（質問か答え）の上には、欄の内側の余白ぶんの間をあける。
 * 位置は、画面の上での位置の差で測る（offsetTop は使わない：横に並べて開く列は、うしろの画面を送った分だけ offsetTop が変わる）
 */
const paneOf = (msgs: HTMLElement): Pane => {
  const box = boxOf(msgs);
  const { scrollTop, scrollHeight, clientHeight } = box;
  const from = box.getBoundingClientRect().top - scrollTop + (parseFloat(getComputedStyle(msgs).paddingTop) || 0);
  const at = (el: Element): number => Math.round(el.getBoundingClientRect().top - from);
  const asked = msgs.querySelectorAll('.msg.user');
  const q = asked[asked.length - 1];
  const a = q?.nextElementSibling;
  const head = a?.querySelector('.bub') ?? a;
  const answer = a && head ? { top: at(a), first: at(head) + Math.min(Math.round(head.getBoundingClientRect().height), TWO_LINES) } : null;
  return { scrollTop, scrollHeight, clientHeight, question: q ? askedAt(at(q), answer, clientHeight) : null };
};

/** 動く要素の上の端に見えている行（終わりより下にいれば、いちばん下のもの）と、上の端からの位置 */
const topLine = (msgs: HTMLElement): { el: Element; at: number } | null => {
  const top = boxOf(msgs).getBoundingClientRect().top;
  const under = (el: Element): boolean => el.getBoundingClientRect().bottom > top + 1;
  const m = [...msgs.children].find(under) ?? msgs.lastElementChild;
  const el = m && ([...m.querySelectorAll('.bub-l,.fig,.act,.ch-chip')].find(under) ?? m);
  return el ? { el, at: el.getBoundingClientRect().top - top } : null;
};

/** 窓の中で、Tab で移れるもの */
const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** はじめに見せる出典の数。ほかは「ほか N件」で開く */
const SOURCES_SHOWN = 3;

/** 出典：小さなリンク（名前 → 公式ページ。新しいタブで開く） */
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
          <span className="ch-chip-n">
            <Ja text={l.name} title tail={<Ic name="ext" />} />
          </span>
          <span className="sr">（新しいタブで開きます）</span>
        </a>
      ))}
      {rest > 0 && (
        <button type="button" className="ch-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? (
            <>
              とじる<span className="sr">（出典の残り）</span>
            </>
          ) : (
            `ほか${rest}件`
          )}
        </button>
      )}
    </div>
  );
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
              <Ja text={fallback.text} />
            </span>
          )}
        </p>
      )}
      {m.thinking && !activity && <div className="bub thinking">考えています…</div>}
      {showText && <AnswerText text={m.text} />}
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
          <Ja text={note.text} />
        </p>
      )}
      {/* 読めなかったファイルを読み直したあとの、ファイルの今（ほかの知らせとは別の1行。「AIにつながりません」の知らせは、上に残る） */}
      {m.fileNote && (
        <p className="ch-note" data-kind="file">
          <Ja text={m.fileNote} />
        </p>
      )}
    </div>
  );
});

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
  /** 会話の欄の、届いた答えへのついていき方（lib/follow.ts） */
  const follow = useRef<Follow>('bottom');
  /** 直前に見た位置（上へ戻したのが利用者かどうかを見分ける） */
  const lastTop = useRef(0);
  const count = useRef(cs.messages.length);
  /** 送ったばかりの質問へ、まだ送っていない */
  const asked = useRef(false);
  /** 上の端に見えている行（topLine） */
  const reading = useRef<ReturnType<typeof topLine>>(null);
  const low = useMediaQuery(LOW_QUERY);

  // 会話が進んだら、新しい質問を欄のいちばん上に出すところまで送る（長い答えも、はじめの文から読めるように）。あいさつだけのときは、動かさない
  useLayoutEffect(() => {
    const el = msgsRef.current;
    if (cs.messages.length !== count.current) {
      count.current = cs.messages.length;
      follow.current = 'question';
      asked.current = true;
    }
    // 閉じているあいだは、測れない（開いたときに送る）
    if (!el || !st.dock) return;
    const pane = paneOf(el);
    const to = pane.question === null ? null : followTo(follow.current, pane, asked.current);
    asked.current = false;
    if (to !== null) boxOf(el).scrollTop = to;
  }, [cs.messages, st.dock]);

  /**
   * 読む人（か、上の送り）が動かした：ついていき方と、いま見えている所を覚える。
   * 電話を回した直後は、動く要素が変わったこと（下の effect）より先に、ブラウザーが前の位置にもどした知らせが届くことがある：
   * 読む人が動かしたのではないので、覚えた行を書きかえない
   */
  const onScroll = (e: ScrollEvent<HTMLElement>): void => {
    const el = msgsRef.current;
    if (!el || boxOf(el) !== e.currentTarget || (e.currentTarget !== el) !== low) return;
    follow.current = followAfter(follow.current, paneOf(el), lastTop.current);
    lastTop.current = e.currentTarget.scrollTop;
    reading.current = topLine(el);
  };

  // 電話を横にした・大きく表示したなどで、動く要素が変わったら（boxOf）、読んでいた行を、窓の同じ所に出す。打ちかけの人には、その欄を見せる
  useLayoutEffect(() => {
    const el = msgsRef.current;
    const line = reading.current;
    if (!el || !line?.el.isConnected) return;
    const box = boxOf(el);
    box.scrollTop += line.el.getBoundingClientRect().top - box.getBoundingClientRect().top - line.at;
    lastTop.current = box.scrollTop;
    const t = inputRef.current;
    if (t?.value && t === document.activeElement) t.form?.scrollIntoView({ block: 'nearest' });
  }, [low]);

  // ボタンで開いたときは、入力欄にフォーカスを移す。とても低い窓では、欄のふちまで見せる（ブラウザーが見える所へ動かすのは、カーソルの行だけ）
  useEffect(() => {
    const el = msgsRef.current;
    if (st.focusAsk <= 0 || !el) return;
    inputRef.current?.focus();
    if (boxOf(el) !== el) inputRef.current?.form?.scrollIntoView({ block: 'nearest' });
  }, [st.focusAsk]);

  // かぶせて開いているあいだは、うしろの画面に触れないようにする（左下の印は、印の側で：components/Unsaved.tsx）。
  // 開いたときにフォーカスのあった所を覚えておく（入力欄へ移す前に。layout effect は、ふつうの effect より先に動く）
  useLayoutEffect(() => {
    if (!st.dock) return;
    const from = document.activeElement;
    if (from instanceof HTMLElement && from !== document.body && !dockRef.current?.contains(from)) opener.current = from;
  }, [st.dock]);
  useLayoutEffect(() => {
    if (!modal) return;
    const behind = [...document.querySelectorAll<HTMLElement>('.hdr, #main, .foot, .tabbar')];
    for (const el of behind) el.inert = true;
    return () => {
      for (const el of behind) el.inert = false;
    };
  }, [modal]);

  // かぶせて開いたのに、フォーカスが外にあれば（本文のボタンから質問したときなど）、窓へ移す。
  // 閉じたら、開いた所へもどす（フォーカスが窓の中か、どこにもないときだけ。閉じた窓の中にフォーカスを残さない）。
  // 開いた所がもう無い・見えないときは、開くボタン（上のメニューか、下のメニュー）へ。
  // 中のボタンやリンクで画面を開いて閉じたとき（dockLeft）は、もどさない：App.tsx の useViewArrival が、開いた所へ移す
  const left = useRef(st.dockLeft);
  useEffect(() => {
    if (st.dock) {
      wasOpen.current = true;
      const dock = dockRef.current;
      if (modal && dock && !dock.contains(document.activeElement)) dock.focus({ preventScroll: true });
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const at = document.activeElement;
    const from = opener.current;
    opener.current = null;
    const opened = left.current !== st.dockLeft;
    left.current = st.dockLeft;
    if (at && at !== document.body && !dockRef.current?.contains(at)) return;
    if (opened) {
      if (at instanceof HTMLElement) at.blur();
      return;
    }
    const shown = (el: HTMLElement | null): el is HTMLElement => !!el && el.isConnected && el.getClientRects().length > 0;
    const to = shown(from) ? from : [...document.querySelectorAll<HTMLElement>('.btn-ai, .tabbar button')].find(shown);
    to?.focus({ preventScroll: true });
  }, [modal, st.dock, st.dockLeft]);

  /** かぶせて開いているあいだ、Tab は窓の中をめぐる（最後の次は最初、最初の前は最後） */
  const onKeyDown = (e: KeyEvent<HTMLElement>): void => {
    if (!modal) return;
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

  // 入力欄の高さを、中身に合わせる（120px まで）。何か入力するまでは、1行ぶんの自然な高さのまま
  const typed = useRef(false);
  useLayoutEffect(() => {
    const t = inputRef.current;
    if (cs.input) typed.current = true;
    if (!t || !typed.current) return;
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 120) + 'px';
  }, [cs.input, st.dock]);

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
  // AIにつながると分かっているときだけ、AIの会社に送ると言う（設定の要約も、そのときだけ送る）
  const up = ai && cs.ai === 'up';
  const sendsProfile = up && profileForAi(st.pf) !== undefined;
  // 設定の要約を送るかの切りかえは、AIが答えて、送る要約があるとき（立場をえらんでいるとき）だけ、入力欄の上に出す
  const offerProfile = up && aiProfileSummary(st.pf) !== '';
  // いま見ている画面：画面の名前（「政策の動き 」まで）は切らず、「›」からあとは、文節の切れ目で折る
  // （事業・支出先の名前は、画面が読む一覧の中：読み終わったら、この1行も書き直す）
  const rs = openedRs(st);
  useLazy<unknown>(() => (rs?.kind === 'payee' ? loadRsPayees() : loadRsIndex()), rs?.kind ?? '', rs !== null);
  const place = screenLabel(model, st);
  const named = place.includes('›') ? place.indexOf('›') : place.length;
  // 質問の例：入力欄の上に置く（答えているあいだは出さない）。電話の幅と低い窓では、はじめの1問のあとは、会話の終わりに続ける
  // （答えているあいだは、見えない形で場所だけを取っておく：答え終わったときに、読んでいる文が動かないように）
  const stepBack = useMediaQuery(TALK_QUERY);
  const fromStart = useMediaQuery(TALK_FIRST_QUERY);
  const inTalk = fromStart || (stepBack && cs.messages.some(m => m.role === 'user'));
  // 相談先の電話番号を答えたとき（つらいこと・暴力など）は、ほかの質問をすすめない
  const help = last?.role === 'ai' && givesHelp(last.text);
  const sugg = help || (cs.busy && !inTalk) ? [] : suggestions(model, st, st.today);
  const meLink = (
    <a className="ch-hit" href="#me" onClick={store.leaveDock} aria-label="設定（マイページで、送るかどうかを決められます）">
      設定
    </a>
  );

  // 質問の例が無いとき（答えているあいだと、事業・支出先・事業の一覧・さがすの画面）は、列ごと出さない（線だけの空の帯を残さない）。
  // 会話の終わりに続けるときも、答えの読み上げには混ぜない（aria-live）
  const examples = sugg.length > 0 && (
    <div className="sugg" role="group" aria-label="質問の例" aria-live="off" data-wait={cs.busy ? '' : undefined}>
      {inTalk && (
        <p className="sugg-h" aria-hidden="true">
          質問の例
        </p>
      )}
      {sugg.map(q => {
        const [name, rest] = exampleParts(q);
        return (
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
            {/* 電話の幅では、長い名前だけを1行に縮め、何を聞くのかは全部見せる（字は全部ある：聞く文も、読み上げの名前も、もとのまま）。折れるのは、文節の切れ目 */}
            {name && (
              <span className="sugg-n">
                <Ja text={name} title />
              </span>
            )}
            <span className="sugg-q">
              <Ja text={rest} />
            </span>
          </button>
        );
      })}
    </div>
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
      onScroll={onScroll}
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
        <button className="icon-btn" type="button" aria-label="とじる" onClick={() => store.setDock(false)}>
          <Ic name="x" />
        </button>
      </header>
      {/*
       * 画面の名前の終わりが、AIが書いた動きの題なら、そのすぐあとに札（題と同じ行に続ける。電話の幅では、2行までの題の右下）。リンクやボタンの外なので、札そのものが
       * 札の説明（「このサイトについて」）へのリンク。押したら、設定へのリンクと同じく、本文にかぶせて開いていれば閉じる（store の leaveDock）
       */}
      <p className="ctx">
        <span className="ctx-t">
          いま見ている画面：
          <b>
            {place.slice(0, named)}
            <Ja text={place.slice(named)} title />
          </b>
        </span>
        {screenAi(model, st) && <AiTag link onClick={store.leaveDock} />}
      </p>
      <div
        className="msgs"
        ref={msgsRef}
        role="log"
        aria-live="polite"
        aria-busy={cs.busy}
        onScroll={onScroll}
      >
        {cs.messages.map(m =>
          m.role === 'user' ? (
            <div className="msg user" key={m.id}>
              <span className="sr">あなたの質問：</span>
              <div className="bub">{m.text}</div>
            </div>
          ) : (
            <AiMessage key={m.id} m={m} />
          )
        )}
        {inTalk && examples}
      </div>
      {/* 調べていることは、読み上げでも1行ずつ伝える（答えの欄は、答え終わるまで読み上げを待つ） */}
      <p className="sr" role="status">
        {activity}
      </p>
      {!inTalk && examples}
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
            <>質問と{meLink}の要約を、AIの会社（Anthropic）にも送ります。</>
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
                  <a href="#me" onClick={store.leaveDock}>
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
