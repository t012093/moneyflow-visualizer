/**
 * 読み込めなかったときの、ひとつの形（LoadFailed）と、起動のあとに届くファイルの1行（FileNote）。
 *
 * LoadFailed は、どの画面でも同じ文と同じ「もう一度読み込む」を、3つの大きさで出す：
 *   line   ：カードや節の中の1行（「〜を読み込めませんでした。」と、文字のボタン）
 *   section：画面の中の1つの節がまるごと読めないとき（見出し h2・ひとこと・ボタン）
 *   view   ：画面がまるごと読めないとき（見出し h1・ひとこと・ボタン。本文の受け皿 ViewBoundary と同じ箱の形）
 * 置かれていないファイル（404・ページが返ってきた）も、見に来た人には同じ「読み込めませんでした」（data/load.ts）。
 * 読み直しているあいだは、同じ箱のまま「〜を読み込んでいます…」に言いかえる（waiting。ボタンは消えるので、フォーカスは箱に残す）。
 * 届いて、箱がフォーカスを持ったまま中身に入れかわったら、フォーカスは、箱のあった所に入った中身のうち、いま見えている範囲の最初の見出しへ移す（useHandOver）。
 *
 * FileNote は、起動のあとに届くファイル（data/load.ts の waiting。必須でないもの）を、その部品が待っているあいだと、読めなかったときの1行：
 *   待っているあいだ：「〜を読み込んでいます…」（静かに。届けば消え、中身が入る。what があれば、その部品の名前で言う）
 *   読めなかった　　：LoadFailed の line と同じ文と「もう一度読み込む」（そのファイルだけを読み直す：store.retryFile）
 * 読めたものには何も出さない。届いても読めなくても、画面のほかの所（スクロール・開いているもの・打った文字）は変えない。
 */
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { fileNames, fileWaits } from '../data/fileState.ts';
import type { OptionalKey } from '../data/load.ts';
import { useApp } from '../state/context.ts';
import '../styles/states.css';
import { focusQuietly, inBand, readingBand } from './viewFocus.ts';

// 待っている・読めなかったの決まりは data/fileState.ts（チャットの答えも、同じものを読む）。画面の部品は、これまでどおりここから読める
export { fileNames, fileUnsure, fileWaits, watchNeeds } from '../data/fileState.ts';

/** 読み込めなかったときの文（どの大きさでも同じ。テストと確認スクリプトも、この文で見る） */
export const LOAD_FAILED = {
  head: (what: string): string => `${what}を読み込めませんでした`,
  /** 何が、を言わずにすむ所（さがす画面の種類のタイルなど、名前がすぐ横にあるとき） */
  word: '読み込めませんでした',
  hint: '通信の状態を確かめて、もう一度お試しください。',
  retry: 'もう一度読み込む'
} as const;

export type LoadFailedSize = 'line' | 'section' | 'view';

const join = (...cls: (string | undefined | false)[]): string => cls.filter(Boolean).join(' ');

/** 「もう一度読み込む」：ボタンは読み直しているあいだ消えるので、フォーカスは箱（data-lf）に残してから読み直す */
function retryFrom(e: MouseEvent<HTMLButtonElement>, retry: () => void): void {
  e.currentTarget.closest<HTMLElement>('[data-lf]')?.focus();
  retry();
}

/** 入れかわった中身の見出し */
const HEADS = 'h1, h2, h3';
const shown = (el: Element): el is HTMLElement => el instanceof HTMLElement && el.getClientRects().length > 0;

/**
 * 箱のあった所（before のつぎから after の前まで）に入った要素のうち、いま見えている高さの範囲（band。上の帯の下から下のタブの上まで）に
 * かかる最初の見出し。範囲の中に見出しが無ければ（狭い画面で、見出しが下の見えない所にあるとき）、入った最初の要素
 * （箱のあった所から始まるので、ふつうは見えている。つぎの Tab は、その中の最初の欄やボタンへ進み、読む順を飛ばさない）。
 * before・after が parent の中に無い（いっしょに消えた）ときは、parent のはじめから・おわりまで。見えていない要素は数えない
 */
export function placedHead(parent: Element, before: Element | null, after: Element | null, band = readingBand()): HTMLElement | null {
  const stop = after && after.parentElement === parent ? after : null;
  let first: HTMLElement | null = null;
  for (let n = before && before.parentElement === parent ? before.nextElementSibling : parent.firstElementChild; n && n !== stop; n = n.nextElementSibling) {
    if (!shown(n)) continue;
    first ??= n;
    const head = [n, ...n.querySelectorAll(HEADS)].find((h): h is HTMLElement => h.matches(HEADS) && shown(h) && inBand(h, band));
    if (head) return head;
  }
  return first;
}

/**
 * 箱が、フォーカスを持ったまま消えたとき（読み直して届き、中身に入れかわった）：フォーカスを、箱のあった所に入った中身の
 * 見えている最初の見出し（無ければ、入った最初の要素）へ移す（placedHead。スクロールは動かさない）。フォーカスが本文の外（body）へ落ちたときだけ動かす
 * （画面全体のファイルが届いたときは、App.tsx が先に、同じ id の要素か、いちばん近い入れ物へ移している）。
 * 画面ごと消えたとき（箱の入れ物も消えた）は、何もしない（新しい画面の見出しへは App.tsx が移す）
 */
function useHandOver(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    return () => {
      // 消える直前（箱はまだ文書の中）に、フォーカスと、箱の前後を控える。入れかわった中身は、描き終えてから見る
      if (!box.contains(document.activeElement)) return;
      const parent = box.parentElement;
      const before = box.previousElementSibling;
      const after = box.nextElementSibling;
      queueMicrotask(() => {
        const at = document.activeElement;
        if (!parent || !parent.isConnected || (at && at !== document.body && at.isConnected)) return;
        const to = placedHead(parent, before, after);
        if (to) focusQuietly(to);
      });
    };
  }, [ref]);
}

/** 1行の大きさの中身（FileNote も、これを使う） */
function LineFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <>
      <span>{`${LOAD_FAILED.head(what)}。`}</span>
      <button className="lnk" type="button" onClick={e => retryFrom(e, onRetry)}>
        {LOAD_FAILED.retry}
      </button>
    </>
  );
}

/**
 * 読み込めなかったときの知らせ（3つの大きさ）。what は、読めなかったものの、ふつうの名前（「事業のデータ」「受付中の補助金」）。
 * note は、ひとことのあとに足す文（ほかの道があるとき）。children は、ボタンの横に並べるもの（公式のページへのリンクなど）。
 * waiting を渡すと、同じ箱のまま、その中身（「〜を読み込んでいます…」）を出す（読み直しているあいだ）
 */
export function LoadFailed({
  what,
  size,
  onRetry,
  note,
  waiting,
  className,
  children
}: {
  what: string;
  size: LoadFailedSize;
  onRetry: () => void;
  note?: string;
  waiting?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const busy = waiting != null && waiting !== false;
  const line = useRef<HTMLParagraphElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useHandOver(size === 'line' ? line : box);
  if (size === 'line') {
    return (
      <p ref={line} className={join('file-note', className)} role="status" tabIndex={-1} data-lf="line" data-state={busy ? 'waiting' : 'failed'} aria-busy={busy}>
        {busy ? waiting : <LineFailed what={what} onRetry={onRetry} />}
        {!busy && children}
      </p>
    );
  }
  const H = size === 'view' ? 'h1' : 'h2';
  return (
    <div ref={box} className={join('state lf', className)} role="status" tabIndex={-1} data-lf={size} aria-busy={busy}>
      {busy ? (
        waiting
      ) : (
        <>
          <H className="lf-h">{LOAD_FAILED.head(what)}</H>
          <p>{note ? `${LOAD_FAILED.hint}${note}` : LOAD_FAILED.hint}</p>
          <div className="state-act">
            <button className={size === 'view' ? 'btn btn-solid' : 'btn btn-ghost'} type="button" onClick={e => retryFrom(e, onRetry)}>
              {LOAD_FAILED.retry}
            </button>
            {children}
          </div>
        </>
      )}
    </div>
  );
}

export function FileNote({ keys, what, className }: { keys: readonly OptionalKey[]; what?: string; className?: string }) {
  const { store, model } = useApp();
  const { waiting, failed } = fileWaits(model.data, keys);
  if (!waiting.length && !failed.length) return null;
  return (
    <p className={join('file-note', className)} role="status" tabIndex={-1} data-lf="line" data-state={failed.length ? 'failed' : 'waiting'}>
      {failed.length > 0 && (
        <LineFailed
          what={fileNames(failed)}
          onRetry={() => {
            for (const k of failed) store.retryFile(k);
          }}
        />
      )}
      {waiting.length > 0 && <span>{`${what ?? fileNames(waiting)}を読み込んでいます…`}</span>}
    </p>
  );
}
