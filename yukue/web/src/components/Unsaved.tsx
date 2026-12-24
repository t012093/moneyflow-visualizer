/**
 * このブラウザーに保存できていないこと（state/store.ts の unsaved：保存を止める設定・空きがない）を伝えるもの。
 * ・UnsavedMark：画面の左下の小さな印「保存できていません」。保存できていないものがあるあいだ、どの画面にも出す。押すと、何が保存できていないかと
 *   「ファイルに保存」「もう一度保存する」（空きができたあと・保存を止める設定を外したあとに、このタブの中身をこのブラウザーに残す）。
 * ・SaveNote：操作したところ（設定・ウォッチ・申請の準備、「ウォッチする」などのボタンのすぐあと）に出す1行と「ファイルに保存」。
 * ・SaveFileAct：「AIに聞く」の答えの下に出す「ファイルに保存」（答えの文が、保存できなかったことを言う）。
 * どちらも「保存しました」とは言わない。作業を残す道は、ファイルに保存すること（マイページの「ファイルから読み込む」で戻せる）。
 *
 * もう1つ、ほかのタブで中身が変わっていたので、押した操作をしなかったとき（state/store.ts の stale）の1行も、ここで作る：
 * ・useStale：操作したところで、それを見分ける。StaleLine・StaleText：その1行（読み上げは1回）。
 * 操作したところが言わなかった（その場所に1行を置いていない）ときは、UnsavedMark が、画面の左下に代わりに出す。
 */
import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { prefersReducedMotion, useMediaQuery } from '../lib/hooks.ts';
import { useApp, useUi } from '../state/context.ts';
import { OVERLAY_QUERY, SAVE_KEYS, type SaveKey } from '../state/store.ts';
import '../styles/keep.css';
import { Ic } from './Icons.tsx';
import { saveBackupFile } from './saveFile.ts';

/** ほかのタブで中身が変わっていたので、押した操作をしなかったときの1行（操作したところに出す） */
export const STALE_LINE = 'ほかのタブで内容が変わったので、いまの内容を表示しました。もう一度操作してください。';

/** いちばん新しい「しなかった操作」の番号のうち、どこかの場所が言ったもの（言っていなければ、UnsavedMark が代わりに言う） */
let claimedStale = 0;
/** その番号の1行を、ある場所が言う（SaveNote は言わない） */
export const claimStale = (n: number): void => {
  if (n > claimedStale) claimedStale = n;
};

/** 場所の要素に付けるもの：押す・選ぶ・打つの前と後（React は、場所の …Capture を中の部品より先に、場所の onClick・onChange を後に呼ぶ） */
export interface StaleArea {
  onClickCapture: (e: { target: EventTarget | null }) => void;
  onClick: () => void;
  onChangeCapture: (e: { target: EventTarget | null }) => void;
  onChange: () => void;
}

/** 操作した要素がある、場所の中の小さなまとまり（data-stale-at を付けた要素。その値）。なければ空文字 */
const placeOf = (t: EventTarget | null): string => (t instanceof Element ? (t.closest('[data-stale-at]')?.getAttribute('data-stale-at') ?? '') : '');

/**
 * 操作したところで、その操作を store がしなかった（ほかのタブで中身が変わっていた：UiState の stale）かを見分ける。
 * act(fn) で操作を包むか、area を場所の要素に付ける（中のボタン・選ぶ欄・入力欄の操作を見る。中の部品が自分で store を呼ぶとき）。
 * claim() は、いまの番号を、この場所のものにする（操作のあとで、場所を決めるとき）。
 * line は、その1行を出すあいだ true（次に何かを書いたら、消える）。n はその番号（同じ文でも、もう一度読み上げるため）。
 * at は、area で見た操作が、場所の中のどのまとまり（data-stale-at）で起きたか（1行を、そのまとまりのすぐ下に出すため）
 */
export function useStale(): { line: boolean; n: number; at: string; act: (fn: () => unknown) => void; area: StaleArea; claim: () => void } {
  const { store } = useApp();
  const st = useUi();
  const [mine, setMine] = useState<{ n: number; at: string }>({ n: 0, at: '' });
  const before = useRef(0);
  const place = useRef('');
  const snap = (): void => {
    before.current = store.getState().stale;
  };
  const claim = (): void => {
    const n = store.getState().stale;
    if (!n) return;
    claimStale(n);
    setMine({ n, at: place.current });
  };
  const check = (): void => {
    if (store.getState().stale !== before.current) claim();
  };
  const snapAt = (e: { target: EventTarget | null }): void => {
    place.current = placeOf(e.target);
    snap();
  };
  return {
    line: mine.n > 0 && st.stale === mine.n,
    n: mine.n,
    at: mine.at,
    act: fn => {
      place.current = '';
      snap();
      fn();
      check();
    },
    area: { onClickCapture: snapAt, onClick: check, onChangeCapture: snapAt, onChange: check },
    claim
  };
}

/**
 * その1行の中身。n が変わると、同じ文でも書きなおす（読み上げが、もう一度言う）。
 * 出たときに、1行が見える所になければ（電話の幅で、操作した所が画面の下の端だったなど）、見える所まで少しだけ動かす
 * （見える所は、上に貼りつくヘッダーの下から、下のタブの上まで。ヘッダーの分は1行の scroll-margin-top が、下のタブの分は
 * ページの scroll-padding-bottom がよける。画面の左下に置く1行と「AIに聞く」の中の1行は、いつも見えているので動かさない）
 */
export function StaleText({ n }: { n: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el || el.closest('.keep-float, .dock')) return;
    const r = el.getBoundingClientRect();
    const bar = document.querySelector('.tabbar');
    const bottom = window.innerHeight - (bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().height : 0);
    // 上のヘッダーは貼りついているので、その下に入った1行は、見えていない
    const hdr = document.querySelector('.hdr');
    const top = hdr ? Math.max(0, hdr.getBoundingClientRect().bottom) : 0;
    if (r.height === 0 || (r.top >= top && r.bottom <= bottom)) return;
    el.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, []);
  return (
    <span className="keep-stale-t" data-n={n} ref={ref}>
      <Ic name="layers" />
      {STALE_LINE}
    </span>
  );
}

/** その1行。いつも置いておき（読み上げの場所は、先にあるほうが確か）、出すときだけ中身を入れる */
export function StaleLine({ on, n, className }: { on: boolean; n: number; className?: string }) {
  return (
    <p className={className ? `keep-stale ${className}` : 'keep-stale'} role="status">
      {on && <StaleText key={n} n={n} />}
    </p>
  );
}

/** 最後に押した・選んだ・打った部品（UnsavedMark が覚える） */
let lastActed: EventTarget | null = null;
const ACTS = ['click', 'change', 'input'] as const;

/** 保存するものの呼び名（マイページの「すべて消すと消えるもの」と同じ言い方） */
export const SAVE_NAME: Record<SaveKey, string> = { profile: '設定', watch: 'ウォッチ', apps: '申請の準備の記録' };

/** 保存できていないものの呼び名を、決まった順に「・」でつなぐ */
export const unsavedNames = (unsaved: readonly SaveKey[]): string =>
  SAVE_KEYS.filter(k => unsaved.includes(k))
    .map(k => SAVE_NAME[k])
    .join('・');

/** いまの設定・ウォッチ・申請の準備の記録を、ファイルに保存する。結果の1行（msg）も返す */
export function useSaveFile(): { save: () => void; msg: string } {
  const { store } = useApp();
  const [msg, setMsg] = useState('');
  const save = (): void => {
    const st = store.getState();
    const name = saveBackupFile({ profile: st.pf, apps: st.apps, watch: st.watch }, store.now());
    setMsg(name ? `ファイルに保存しました（${name}）。マイページの「ファイルから読み込む」で戻せます。` : 'ファイルに保存できませんでした。');
  };
  return { save, msg };
}

/**
 * 画面の左下の小さな印。保存できていないものがあるあいだだけ出す。押すと、わけと「ファイルに保存」を開く。
 * 開く中身は、文書の順では印のあと（キーボードで印から次へ進むと、すぐ「ファイルに保存」）。見た目は印の上に開く（keep.css）。
 * 「AIに聞く」が本文にかぶさって開いているあいだは、うしろの画面と同じく、キーボードでも読み上げでも触れない（inert）。
 * 印が出ているあいだは、フォーカスした所が印の下に隠れないようにする（ページの下の余白は keep.css の scroll-padding-bottom。
 * それでも重なったときは、見える所まで動かす）。
 * ほかのタブで中身が変わっていて操作をしなかったのに、操作したところが言わなかったときは、その1行も、印の上に出す
 * （次に何かを書くか、画面を切り替えるまで）
 */
export function UnsavedMark() {
  const { store } = useApp();
  const st = useUi();
  const { save, msg } = useSaveFile();
  const [open, setOpen] = useState(false);
  const id = useId();
  const overlay = useMediaQuery(OVERLAY_QUERY);
  const boxRef = useRef<HTMLDivElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  /** 開いたときに、中の「ファイルに保存」へフォーカスを移すか（印を押して開いたときだけ） */
  const focusIn = useRef(false);
  const on = st.unsaved.length > 0;
  const names = unsavedNames(st.unsaved);
  /** 「もう一度保存する」の結果。届いたら（印ごと消えるので）kept を画面の左下の1行で言い、届かなければ again を、開いた中で言う */
  const keptRef = useRef<HTMLParagraphElement>(null);
  const [kept, setKept] = useState('');
  const [again, setAgain] = useState('');
  const saveFile = (): void => {
    setAgain('');
    save();
  };
  const saveAgain = (): void => {
    setAgain('');
    if (!store.saveAgain()) {
      setAgain('まだ、このブラウザーに保存できません。');
      return;
    }
    setKept(`${names}を、このブラウザーに保存しました。`);
  };
  // 押したボタンは印といっしょに消えるので、フォーカスはその1行へ。1行は、フォーカスが離れるか、画面を切り替えるまで
  useEffect(() => {
    if (kept) keptRef.current?.focus({ preventScroll: true });
  }, [kept]);
  useEffect(() => setKept(''), [st.view]);
  /** 画面を切り替えたときの「しなかった操作」の番号（その画面の操作ではないので、もう言わない） */
  const [left, setLeft] = useState(0);
  useEffect(() => {
    setLeft(store.getState().stale);
  }, [st.view, store]);
  const stale = st.stale > claimedStale && st.stale !== left;

  // 保存に届いた・ほかのタブで消したなどで印が消えたら、開いていたのも閉じる
  useEffect(() => {
    if (!on) {
      setOpen(false);
      setAgain('');
    } else setKept('');
  }, [on]);

  // 最後に押した・選んだ・打った部品（左下の1行を出すときに、それが画面から消えたかを見る）
  useEffect(() => {
    const note = (e: Event): void => {
      lastActed = e.target;
    };
    for (const t of ACTS) document.addEventListener(t, note, true);
    return () => {
      for (const t of ACTS) document.removeEventListener(t, note, true);
    };
  }, []);

  // 左下に1行を出したとき、押した部品が画面から消えて、フォーカスが行き場をなくしていたら（「例でためす」の案内が消えた など）、
  // いまの画面の見出しへ移す（キーボードで、ページの先頭からやり直さなくてよいように。1行は、読み上げが1回言う）
  useEffect(() => {
    if (!stale) return;
    const id = requestAnimationFrame(() => {
      const el = document.activeElement;
      if (!(lastActed instanceof Element) || lastActed.isConnected || (el && el !== document.body)) return;
      const h = document.querySelector<HTMLElement>('section.view h1');
      if (!h) return;
      if (!h.hasAttribute('tabindex')) h.tabIndex = -1;
      h.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [stale, st.stale]);

  // 開いたら、中の「ファイルに保存」へフォーカスを移す（わけは、そのボタンの説明として読み上げる）
  useEffect(() => {
    if (!open || !focusIn.current) return;
    focusIn.current = false;
    saveRef.current?.focus();
  }, [open]);

  // フォーカスした所（印や1行が出たときに、フォーカスのあった所も）が、印か1行に重なったら、見える所まで動かす
  const shown = on || stale;
  useEffect(() => {
    if (!shown) return;
    let frame = 0;
    const clear = (): void => {
      cancelAnimationFrame(frame);
      // ブラウザーがフォーカスした所まで動かしたあとで見る
      frame = requestAnimationFrame(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement) || el === document.body || boxRef.current?.contains(el)) return;
        const a = el.getBoundingClientRect();
        const tops = [markRef.current, floatRef.current?.firstElementChild].flatMap(m => {
          const b = m?.getBoundingClientRect();
          return b && b.height > 0 && a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right ? [b.top] : [];
        });
        // 重なった分だけ、ページを上へ送る（ページの下には、keep.css で余白をあけてある）
        if (tops.length) window.scrollBy({ top: a.bottom - Math.min(...tops) + 12 });
      });
    };
    clear();
    document.addEventListener('focusin', clear);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', clear);
    };
  }, [shown]);

  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    setOpen(false);
    markRef.current?.focus();
  };
  // フォーカスが印と開いた中身の外（ページの部品）へ移ったら閉じる（開いたままだと、キーボードで進んだ先を、開いた中身が隠すことがある）
  const onBlur = (e: FocusEvent): void => {
    const to = e.relatedTarget;
    if (open && to instanceof Node && !boxRef.current?.contains(to)) setOpen(false);
  };

  return (
    <>
      {/* 読み上げ：保存できなくなったときに1回 */}
      <p className="sr" role="status">
        {on ? `${names}を、このブラウザーに保存できませんでした。` : ''}
      </p>
      {/* 操作したところが言わなかった「しなかった操作」の1行（ふだんは空で、見えない） */}
      <div className="keep-float" ref={floatRef} inert={st.dock && overlay}>
        <StaleLine on={stale} n={st.stale} />
        {kept && !stale && (
          <p className="keep-stale" role="status" tabIndex={-1} ref={keptRef} onBlur={() => setKept('')}>
            <span className="keep-stale-t">
              <Ic name="check" />
              {kept}
            </span>
          </p>
        )}
      </div>
      {on && (
        <div className="keep" ref={boxRef} onKeyDown={onKey} onBlur={onBlur} inert={st.dock && overlay}>
          <button
            className="keep-mark"
            type="button"
            ref={markRef}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => {
              focusIn.current = !open;
              setOpen(!open);
            }}
          >
            <i className="keep-dot" aria-hidden="true" />
            保存できていません
            <Ic name="chev" />
          </button>
          <div className="keep-pane" id={id} hidden={!open}>
            <p className="keep-pane-h">{`保存できていないもの：${names}`}</p>
            <p id={id + '-why'}>このブラウザーに保存できませんでした。保存を止める設定か、空きがないのかもしれません。このタブをとじると消えます。</p>
            <div className="keep-act">
              <button className="btn" type="button" ref={saveRef} aria-describedby={id + '-why'} onClick={saveFile}>
                ファイルに保存
              </button>
              <button className="btn btn-ghost" type="button" onClick={saveAgain}>
                もう一度保存する
              </button>
            </div>
            <p className="keep-msg" role="status">
              {again || msg}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * 操作したところに出す1行。keys のどれかが保存できていないときだけ出す。
 * what は、その場所で保存するものの呼び名（「この設定」「ウォッチ」「この準備の記録」「ウォッチの変更」）。
 * 1つの場所で、いくつかのものを保存するとき（制度をさがす：設定とウォッチ）は what を渡さず、保存できていないものの呼び名を並べる。
 * id は文の要素に付ける（押したボタンの aria-describedby から指す）。inRow は、ボタンの並び（折り返す横並び）の中に置くとき：
 * 並びの最後の行に、幅いっぱいで出す（文書の順は、押したボタンのすぐあと）
 */
export function SaveNote({ keys, what, id, inRow = false }: { keys: readonly SaveKey[]; what?: string; id?: string; inRow?: boolean }) {
  const st = useUi();
  const { save, msg } = useSaveFile();
  const off = keys.filter(k => st.unsaved.includes(k));
  if (!off.length) return null;
  return (
    <div className={inRow ? 'keep-note keep-in' : 'keep-note'}>
      <p className="keep-note-t">
        <i className="keep-dot" aria-hidden="true" />
        <span id={id}>{`${what ?? unsavedNames(off)}は、このブラウザーに保存できていません。このタブをとじると消えます。`}</span>
      </p>
      <button className="btn btn-ghost" type="button" onClick={save}>
        ファイルに保存
      </button>
      <p className="keep-msg" role="status">
        {msg}
      </p>
    </div>
  );
}

/**
 * 「AIに聞く」の答えの下の「ファイルに保存」。答えでウォッチに足したのに、このブラウザーに保存できなかったとき
 * （答えの文が、そう言う：chat/watch.ts）。あとで保存に届いたら、出さない
 */
export function SaveFileAct({ keys }: { keys: readonly SaveKey[] }) {
  const st = useUi();
  const { save, msg } = useSaveFile();
  if (!keys.some(k => st.unsaved.includes(k))) return null;
  return (
    <div className="ch-acts keep-chat">
      <button className="act" type="button" onClick={save}>
        <i className="keep-dot" aria-hidden="true" />
        ファイルに保存
      </button>
      <p className="keep-msg" role="status">
        {msg}
      </p>
    </div>
  );
}
