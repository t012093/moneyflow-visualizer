/**
 * 行政事業レビューの画面（事業と支出先・1つの事業・1つの支出先）と、お金の流れに置く部品で使う小さな部品。
 * 金額の出し方、横棒、読み込めないときの知らせ方、出典の書き方をそろえる。
 */
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Lazy } from '../data/lazy.ts';
import { corpRows, projectRows, type CorpRow, type ProjectRow } from '../lib/projects.ts';
import { yenParts } from '../lib/yen.ts';
import type { RsIndexFile, RsPayeesFile } from '../types.ts';
import { Ic } from './Icons.tsx';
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

/** 一般会計と特別会計の色（府省の横棒、事業の行、事業の予算の内訳でそろえる） */
export const ACCOUNT_COLOR = { general: 'var(--accent-solid)', special: 'var(--t4)' } as const;

/** 支出先の色（色の番号 1〜5。0 は「そのほか」） */
export const payeeColor = (n: number): string => (n >= 1 && n <= 5 ? `var(--t${n})` : 'var(--t0)');

/* ---------- たたんだ文 ---------- */

/**
 * CSS の行数の制限（-webkit-line-clamp）でたたんだ要素が、本当にあふれているか。文字数ではなく、描いた高さで決める。
 * たたんでいる間（folded）だけ測り、幅や書体が変わったら測り直す。開いている間は、最後に測った値のまま（「たたむ」を出し続ける）。
 */
export function useOverflow<T extends HTMLElement>(folded: boolean, key: string): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !folded) return;
    const check = (): void => setOver(el.scrollHeight > el.clientHeight + 1);
    check();
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) check();
    });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    ro?.observe(el);
    return () => {
      live = false;
      ro?.disconnect();
    };
  }, [folded, key]);
  return [ref, over];
}

/**
 * 画面の名前（h1）。とても長い名前（200字ほどの事業名もある）は3行でたたみ、「名前をすべて見る」で開く。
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

/** 読み込みに失敗したとき（まだ取り込まれていない／通信の失敗／形がちがう）の知らせ。compact は、ほかの画面の中に置く小さな形 */
export function LazyFailure({ state, what, compact, children }: { state: Extract<Lazy<unknown>, { status: 'error' }>; what: string; compact?: boolean; children?: ReactNode }) {
  const absent = state.kind === 'absent';
  const cls = compact ? 'pj-fail compact' : 'state pj-fail';
  return (
    <div className={cls} role={absent ? 'status' : 'alert'}>
      {compact ? (
        <p>
          <b>{absent ? `${what}は、まだ取り込まれていません。` : `${what}を読み込めませんでした。`}</b>
          {!absent && <span>{` ${state.message}`}</span>}
        </p>
      ) : (
        <>
          <h1>{absent ? `${what}は、まだ取り込まれていません` : `${what}を読み込めませんでした`}</h1>
          <p>
            {absent
              ? '行政事業レビューのデータを取り込むと、ここに出ます。ほかの画面は、そのまま使えます。'
              : `${state.message}。通信の状態を確かめて、もう一度お試しください。`}
          </p>
        </>
      )}
      {!absent && (
        <button className="btn btn-ghost" type="button" onClick={state.retry}>
          もう一度読み込む
        </button>
      )}
      {children}
    </div>
  );
}

/* ---------- 出典 ---------- */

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
          </a>
          ）
        </>
      )}
      。ゆくえで集計し、表示のために加工しています。
    </p>
  );
}
