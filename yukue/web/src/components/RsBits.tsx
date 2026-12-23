/**
 * 行政事業レビューの画面（事業と支出先・1つの事業・1つの支出先）と、お金の流れに置く部品で使う小さな部品。
 * 金額の出し方、横棒、読み込めないときの知らせ方、出典の書き方をそろえる。
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { SITE_NAME } from '../content.ts';
import type { Lazy } from '../data/lazy.ts';
import { corpRows, projectRows, type CorpRow, type ProjectRow } from '../lib/projects.ts';
import { yenParts } from '../lib/yen.ts';
import type { RsIndexFile, RsPayeesFile } from '../types.ts';
import { NEW_TAB, NewTab } from './Bits.tsx';
import { LoadFailed, type LoadFailedSize } from './FileNote.tsx';
import { Ic } from './Icons.tsx';
import { bigDataWait, LongWaitNote } from './LongWait.tsx';
import { hideTip, showTip } from './tip.ts';
import '../styles/projects.css';

/* ---------- 一度だけ作る、さがしやすい形 ---------- */

const rowsCache = new WeakMap<RsIndexFile, ProjectRow[]>();
const corpsCache = new WeakMap<RsPayeesFile, CorpRow[]>();

/** 索引の事業を、さがしやすい形にしたもの（同じ索引なら、どの画面でも同じものを使い回す） */
export function rowsOf(index: RsIndexFile): ProjectRow[] {
  let rows = rowsCache.get(index);
  if (!rows) {
    rows = projectRows(index.projects);
    rowsCache.set(index, rows);
  }
  return rows;
}

/** 法人の一覧を、記載された支出額の大きい順に、さがしやすい形にしたもの */
export function corpsOf(file: RsPayeesFile): CorpRow[] {
  let rows = corpsCache.get(file);
  if (!rows) {
    rows = corpRows(file.items);
    corpsCache.set(file, rows);
  }
  return rows;
}

/* ---------- 金額 ---------- */

/** 数字を大きく、単位を小さく（「12.3億円」）。数でないときは「—」 */
export function Yen({ yen, className }: { yen: number | null | undefined; className?: string }) {
  const p = yenParts(yen);
  return (
    <span className={className ? `pj-yen ${className}` : 'pj-yen'}>
      {p.num}
      {p.unit && <small>{p.unit}</small>}
    </span>
  );
}

/* ---------- 横棒 ---------- */

export interface BarPart {
  /** 横棒全体（目盛りの最大）に対する長さ（％） */
  pct: number;
  /** CSS の色（var(--accent-solid) など） */
  color: string;
}

/** 行に添える細い横棒。いくつかに分けて描ける（一般会計と特別会計など）。数字の飾りなので、読み上げない */
export function Bar({ parts, className }: { parts: readonly BarPart[]; className?: string }) {
  const live = parts.filter(p => p.pct > 0);
  return (
    <span className={className ? `pj-bar ${className}` : 'pj-bar'} aria-hidden="true">
      {live.map((p, i) => (
        <i key={i} style={{ width: `${p.pct}%`, background: p.color }} />
      ))}
    </span>
  );
}

/** 一般会計と特別会計の色（府省の横棒、事業の行、事業の予算の内訳でそろえる。分野の色は使わない：styles.css の --acct-sp） */
export const ACCOUNT_COLOR = { general: 'var(--accent-solid)', special: 'var(--acct-sp)' } as const;

/** 支出先の色（色の番号 1〜5。0 は「そのほか」。分野の色とは別の組：styles.css の --pr1〜--pr5・--pr0） */
export const payeeColor = (n: number): string => (n >= 1 && n <= 5 ? `var(--pr${n})` : 'var(--pr0)');

/* ---------- たたんだ文 ---------- */

/**
 * たたんだ要素の文が、本当に切れているか。描いた高さ（scrollHeight）が見えている高さ（clientHeight）を、
 * 行の高さの半分より多くこえるときだけ、切れているとする。サイトの明朝体は字の形が行の箱から2pxほどはみ出し、
 * 1行の名前でも描いた高さが見えている高さより少し大きくなる（切れた行があれば、こえる分は1行の高さになる）。
 * 行の高さが読めないときは、1px より多くこえれば切れているとする
 */
export function isCut(scrollHeight: number, clientHeight: number, lineHeight: number): boolean {
  const slack = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight / 2 : 1;
  return scrollHeight - clientHeight > slack;
}

/** 要素の1行の高さ（px）。line-height が normal のときは、字の大きさの1.2倍とみる */
function lineHeightOf(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  return parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
}

/**
 * CSS の行数の制限（-webkit-line-clamp）でたたんだ要素が、本当にあふれているか（isCut）。文字数ではなく、描いた高さで決める。
 * たたんでいる間（folded）だけ測り、幅が変わったとき（ResizeObserver）と、書体が届いたとき（document.fonts の loadingdone）に測り直す。
 * 書体は最初の画面が出たあとで読むので、たたんだ箱の高さが変わらなくても（3行のまま、4行目が切れるようになる）測り直す。
 * 開いている間は、最後に測った値のまま（「たたむ」を出し続ける）。
 */
export function useOverflow<T extends HTMLElement>(folded: boolean, key: string): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !folded) return;
    const check = (): void => setOver(isCut(el.scrollHeight, el.clientHeight, lineHeightOf(el)));
    check();
    let live = true;
    const fonts: FontFaceSet | undefined = document.fonts;
    void fonts?.ready.then(() => {
      if (live) check();
    });
    fonts?.addEventListener('loadingdone', check);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    ro?.observe(el);
    return () => {
      live = false;
      fonts?.removeEventListener('loadingdone', check);
      ro?.disconnect();
    };
  }, [folded, key]);
  return [ref, over];
}

/**
 * 画面の名前（h1）。とても長い名前（200字ほどの事業名もある）は3行でたたみ、「名前をすべて見る」で開く。
 * ボタンは、名前が3行に入りきらず、本当に切れているときだけ出す（useOverflow。3行までの名前には出さない）。
 * たたんでも見出しの文字はすべて残るので、読み上げでは全文が読まれる。
 */
export function FoldTitle({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const [ref, over] = useOverflow<HTMLHeadingElement>(!open, name);
  const cls = ['vt', 'pj-title', name.length > 40 ? 'long' : '', open ? '' : 'pj-fold-t'].filter(Boolean).join(' ');
  return (
    <>
      <h1 className={cls} id={id} ref={ref}>
        {name}
      </h1>
      {(over || open) && (
        <button className="mini pj-title-more" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? '名前をたたむ' : '名前をすべて見る'}
          <Ic name="chev" />
        </button>
      )}
    </>
  );
}

/* ---------- 読み込めないとき ---------- */

/**
 * 読み込みに失敗したとき（通信の失敗／置かれていない／形がちがう）の知らせ。どの画面でも同じ形（components/FileNote.tsx の LoadFailed）。
 * size は、画面がまるごと（view。既定）・画面の中の節（section）・カードの中の1行（line）。children は、ボタンの横に並べる行き先
 */
export function LazyFailure({ state, what, size = 'view', children }: { state: LazyFailed; what: string; size?: LoadFailedSize; children?: ReactNode }) {
  // 読み直しているあいだは、同じ箱のまま「〜を読み込んでいます…」（押したボタンは消えるが、フォーカスは箱に残る）
  const waiting = !state.retrying ? null : size === 'line' ? (
    <span>{`${what}を読み込んでいます…`}</span>
  ) : (
    <>
      <p>{`${what}を読み込んでいます…`}</p>
      <LongWaitNote text={bigDataWait(what)} />
    </>
  );
  return (
    <LoadFailed what={what} size={size} onRetry={state.retry} className="pj-fail" waiting={waiting}>
      {children}
    </LoadFailed>
  );
}

/** 読めなかったときの、読み込みの結果（useLazy）。retrying：「もう一度読み込む」を押して、届くのを待っているあいだ */
export type LazyFailed = Extract<Lazy<unknown>, { status: 'error' }> & { retrying?: boolean };
/** useLazyHeld が返すもの：useLazy の結果と同じ形で、読み直しているあいだも 'error'（retrying） */
export type LazyHeld<T> = Exclude<Lazy<T>, { status: 'error' }> | LazyFailed;
/** 覚えている、さいごの「読めなかった」（どの読み込みのものか：useLazy に渡した key） */
export interface HeldFailure {
  key: string;
  failed: Extract<Lazy<unknown>, { status: 'error' }>;
}

/**
 * 読み直しているあいだも、読めなかった箱のままにするための決まり（React に依らない）。
 * 読めなかった：覚える／読めた：忘れる／読み込み中：同じ key なら覚えたまま（「もう一度読み込む」を押したあと）、
 * ちがう key なら忘れる（ほかのもの（別の事業・支出先）の読み込み）。覚えたものが変わらなければ、同じものを返す
 */
export function heldFailure(last: HeldFailure | null, state: Lazy<unknown>, key: string): HeldFailure | null {
  if (state.status === 'error') return last && last.key === key && last.failed === state ? last : { key, failed: state };
  if (state.status === 'ready') return null;
  return last && last.key === key ? last : null;
}

/**
 * useLazy の結果を、読めなかったあと「もう一度読み込む」を押してから届くまで（useLazy は 'loading' にもどる）も、
 * 'error'（retrying）にして返す。読み込み中の形（灰色の形）に入れかえると、押したボタンのフォーカスが本文の外（body）へ落ちるので、
 * 同じ箱（LazyFailure）のまま待つ。届いたら、フォーカスは中身の見出しへ（components/FileNote.tsx の LoadFailed）。key は useLazy に渡したもの
 */
export function useLazyHeld<T>(state: Lazy<T>, key: string): LazyHeld<T> {
  const [held, setHeld] = useState<HeldFailure | null>(null);
  const next = heldFailure(held, state, key);
  if (next !== held) setHeld(next);
  return state.status === 'loading' && next ? { ...next.failed, retrying: true } : state;
}

/* ---------- 公式のことばの説明 ---------- */

/**
 * レビューシートのことばの、短い説明。どれも公式の説明から書いている（出どころは docs/datasets.md の
 * 「画面が案内している、公式のサイトの説明」）。公式の説明が無いことば（「その他の事項経費」の中身など）は、ここに足さない
 */
export const TERMS = {
  mainCost: { word: '主要経費', text: '国の当初予算を、使いみちで分けた区分（主要経費別分類）です。レビューシートには、事業にあてはまる区分がすべて書かれています。' },
  projectId: { word: '予算事業ID', text: '行政事業レビューで、事業ごとに付けた番号です。年度をまたいで同じ事業をつなぐために使われています。' },
  kind: { word: '事業区分', text: 'レビューシートの「事業区分」の欄です。' },
  methods: { word: '進め方', text: 'レビューシートの「実施方法」の欄です。' },
} as const;
export type TermKey = keyof typeof TERMS;

/** 事業区分の値ごとの説明（レビューシートの記入の説明から） */
const KIND_TEXT: Readonly<Record<string, string>> = {
  前年度事業: '前年度からの事業（前年度で終わった事業を含みます）で、これまで続けて行われている事業です。',
  新規開始事業: '今年度に新しく予算がついた事業（補正予算を含みます）と、予備費を使うと決めて今年度に新しく始めた事業です。',
  新規要求事業: '翌年度の予算の概算要求で、新しく要求する事業です。',
};

/** 実施方法の値ごとの説明（レビューシートの記入の説明から） */
const METHOD_TEXT: Readonly<Record<string, string>> = {
  直接実施: '府省が自ら行う事業です（直轄の事業や調査・研究など。委託や請負の契約で行うものも含みます）。',
  補助: '補助金や交付金を出す事業です。',
  負担: '法令などにもとづく負担金です。',
  交付: '独立行政法人に出す運営費交付金です。',
  '分担金・拠出金': '国際機関などへの分担金や拠出金です。',
  その他: 'ほかの方法（出資金や貸付金など）です。',
};

/**
 * ことばの説明の文。事業区分と実施方法は、この事業にあてはまる値の説明を続ける（説明の無い値は、値の名前も出さない）
 */
export function termText(key: TermKey, values: readonly string[] = []): string {
  const table = key === 'kind' ? KIND_TEXT : key === 'methods' ? METHOD_TEXT : null;
  if (!table) return TERMS[key].text;
  const parts = values.filter(v => table[v]).map(v => `${v}：${table[v]}`);
  return [TERMS[key].text, ...parts].join('');
}

/**
 * 公式のことばに添える、短い説明。ことばを押す・フォーカスする・ポインターを合わせると、吹き出し（components/Tip.tsx）に出す。
 * Esc・フォーカスが外れる・スクロールで消える。読み上げでは、ことばの説明として読む（aria-describedby）
 */
export function Term({ term, values, children }: { term: TermKey; values?: readonly string[]; children?: ReactNode }) {
  const id = useId();
  const text = termText(term, values);
  const word = TERMS[term].word;
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // フォーカスや押したときは、ことばのすぐ下に出す（画面の下のほうで入らなければ、ことばの上に。ことばは隠さない）。
  // 画面の外のことばにフォーカスが来るとページが動き、その知らせ（scroll）は次の描画で届いて吹き出しを消すので、知らせが済んでから出す
  const near = (el: HTMLElement): void => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      showTip({ clientX: r.left, clientY: r.bottom, anchorTop: r.top }, word, text);
    });
  };
  const away = (): void => {
    cancelAnimationFrame(frame.current);
    hideTip();
  };
  return (
    <>
      <button
        type="button"
        className="pj-term"
        aria-describedby={id}
        onPointerMove={e => e.pointerType === 'mouse' && showTip(e, word, text)}
        onPointerLeave={e => e.pointerType === 'mouse' && away()}
        onFocus={e => near(e.currentTarget)}
        onBlur={away}
        onClick={e => near(e.currentTarget)}
        onKeyDown={e => e.key === 'Escape' && away()}
      >
        {children ?? word}
      </button>
      <span id={id} hidden>
        {text}
      </span>
    </>
  );
}

/* ---------- 節の見出し ---------- */

/**
 * 節の見出し。見出し（h2）の名前は題だけにし、補いの一言（年度・並べ方・件数など）は見出しの横に小さく置く。
 * 読み上げソフトの見出しの一覧には、題だけが並ぶ。headRef を渡すと、見出しにフォーカスを移せる（結果が変わったとき）
 */
export function SecHead({ id, title, note, headRef }: { id?: string; title: ReactNode; note?: ReactNode; headRef?: Ref<HTMLHeadingElement> }) {
  return (
    <div className="pj-sh">
      <h2 className="sec-h" id={id} ref={headRef} tabIndex={headRef ? -1 : undefined}>
        {title}
      </h2>
      {note ? <p className="pj-sh-n">{note}</p> : null}
    </div>
  );
}

/* ---------- 出典 ---------- */

/**
 * 新しいタブで開くリンクに添える一言は、出典のリンク（components/Bits.tsx の SrcLink）と同じ1つのもの。
 * 事業・支出先の画面は、これまでどおりここから読み込める
 */
export { NEW_TAB, NewTab };

/** 出典の1行（見える化サイトの利用の条件にしたがって、出典と、加工していることを示す） */
export function RsCredit({ source }: { source: RsIndexFile['source'] }) {
  const url = /^https:\/\//.test(source.url) ? source.url : null;
  return (
    <p className="src pj-credit">
      出典：{source.name || '行政事業レビュー見える化サイト'}
      {url && (
        <>
          （
          <a className="lnk" href={url} target="_blank" rel="noopener">
            {url}
            <NewTab />
          </a>
          ）
        </>
      )}
      {`。${SITE_NAME}で集計し、表示のために加工しています。`}
    </p>
  );
}
