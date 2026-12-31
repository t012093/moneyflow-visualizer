/**
 * 事業の一覧と支出先の一覧の、「もっと見る」（60件ずつ）と、出している範囲。
 * 範囲の決まり（何件目から何件目までを置くか・履歴の項目への書き方）は lib/projects.ts
 */
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { PAGE_SIZE } from '../../content.ts';
import { currentEntry, updateEntry } from '../../lib/entryState.ts';
import { arrivalLimit, count, earlierLimit, listMarkStale, listWindow, windowLabel, withListMark } from '../../lib/projects.ts';
import { focusAdded, focusQuietly, say } from '../viewFocus.ts';

/** 一覧の節と、その見出しの id。事業と支出先のどちらの一覧も、この節に出す */
export const LIST_ID = 'pjList';
export const LIST_HEAD_ID = 'pjListH';

/** 一覧の節の頭へ（動かすのは一度に。見出しにフォーカスを移す）。描き直したあとに動くように、次の描画を待つ */
export function toListHead(): void {
  requestAnimationFrame(() => {
    const head = document.getElementById(LIST_HEAD_ID);
    if (!head) return;
    document.getElementById(LIST_ID)?.scrollIntoView({ block: 'start' });
    focusQuietly(head);
  });
}

/**
 * 出す件数（60件ずつふやす）。履歴の項目（history.state）が、いま出している範囲を覚える（lib/projects.ts の ListMark）：
 *   ・来たとき（画面を出したとき・条件 arg が変わったとき）は、その項目の印を読む。同じ条件ならその件数、ちがえば60件から。
 *     項目が位置を覚えていなければ（前の版が書いた項目など）、範囲も60件から（arrivalLimit。範囲と位置をそろえる）。
 *     「戻る」「進む」で来た項目は、離れたときの範囲で出る（行を開いたときも、ナビやパンくずで別の画面へ行ったときも同じ）。
 *     リンク・パンくず・ナビで新しく来た項目は、state が空なので60件から（上の全体の姿から見せる）
 *   ・出す範囲が変わったら（もっと見る・前の60件・1件目から・条件が変わって60件に戻った）、いまの項目の印を書き直す（要るときだけ）。
 *     だから、同じ項目の中で打ったり選んだりして同じ条件にまた戻ってきても、前の深さ（181〜420件目など）からは始まらない
 * スクロール位置は、どの画面とも同じく lib/scrollMemory.ts が戻す（一覧は自分では戻さない。範囲が先にそろうので、離れたときの位置に届く）。
 * 画面に置く行は、多くても LIST_WINDOW 件（lib/projects.ts の listWindow）。「もっと見る」で上から外した行は、「前の60件を見る」でまた出す。
 * どちらを押したときも、押す前に見ていた所（いちばん下の行・一覧の上の端）が画面の同じ高さに残るように、スクロールを合わせる。
 * 「もっと見る」のあとは、足した行の最初にフォーカスを移し（Tab で次の行へ進める。スクロールは動かさない）、足した件数を読み上げる。
 * 「前の60件を見る」は、ボタンが同じ所に残り、すぐ下に足した行が来るので、フォーカスはそのまま（いちばん上に着いてボタンが消えたら、1件目へ）
 */
export function useListPaging(arg: string, total: number) {
  const [paging, setPaging] = useState(() => ({ key: arg, limit: arrivalLimit(currentEntry(), arg) ?? PAGE_SIZE }));
  // 条件が変わったら（打った・選んだ・「戻る」で同じ画面の別の項目に来た）、その場で、いまの項目の印を読み直す。
  // 前の条件で出していた件数は捨てる（同じ項目の中では印も書き直すので、同じ条件にまた戻ってきても60件から）
  const arrived = paging.key === arg ? null : { key: arg, limit: arrivalLimit(currentEntry(), arg) ?? PAGE_SIZE };
  if (arrived) setPaging(arrived);
  const limit = (arrived ?? paging).limit;
  const { from, to } = listWindow(total, limit);
  const listRef = useRef<HTMLOListElement>(null);
  /** 押す前に見ていた要素と、その画面の中の高さ。描き直したあと、同じ高さに戻す */
  const anchor = useRef<{ el: Element; top: number } | null>(null);
  /** 描き直したあとにフォーカスを移す行（何件目か。0始まり）と、足した件数・キーボードで押したか（「もっと見る」のときだけ） */
  const focusAt = useRef<{ at: number; added: number; byKey: boolean } | null>(null);
  const keep = (el: Element | null | undefined): void => {
    anchor.current = el ? { el, top: el.getBoundingClientRect().top } : null;
  };

  // 出す範囲が変わったら、いまの項目の印を、いま出している範囲に書き直す（要るときだけ）
  useEffect(() => {
    if (listMarkStale(currentEntry(), arg, limit, PAGE_SIZE)) updateEntry(state => withListMark(state, { arg, limit }));
  }, [arg, limit]);

  // 置く範囲が変わったら、描いたあと、絵が出る前に、見ていた所を同じ高さに戻す（上の行を外しても、読んでいた所が動かない）
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (a && a.el.isConnected) {
      const d = a.el.getBoundingClientRect().top - a.top;
      if (Math.abs(d) >= 1) window.scrollBy(0, d);
    }
    const f = focusAt.current;
    focusAt.current = null;
    if (!f) return;
    const row = listRef.current?.children[f.at - from];
    if (f.added > 0) focusAdded(row, f.added, f.byKey);
    else row?.querySelector('a')?.focus({ preventScroll: true });
  }, [from, to]);

  return {
    from,
    to,
    listRef,
    /** 下に60件を足す（置く行が多すぎるときは、上から同じだけ外す）。足した行の最初へフォーカスを移す */
    more: (e: MouseEvent): void => {
      keep(listRef.current?.lastElementChild);
      focusAt.current = { at: to, added: Math.min(total, limit + PAGE_SIZE) - to, byKey: e.detail === 0 };
      setPaging({ key: arg, limit: limit + PAGE_SIZE });
    },
    /** 上に外していた行を、60件までまた出す（下から同じだけ外す） */
    earlier: (): void => {
      keep(listRef.current);
      const next = earlierLimit(total, limit, PAGE_SIZE);
      const top = listWindow(total, next).from;
      if (top === 0) focusAt.current = { at: 0, added: 0, byKey: false };
      say(`前の${count(from - top)}件を追加しました`);
      setPaging({ key: arg, limit: next });
    },
    /** 1件目から出しなおし、一覧の見出しへ */
    fromStart: (): void => {
      setPaging({ key: arg, limit: PAGE_SIZE });
      toListHead();
    }
  };
}

export type Paging = ReturnType<typeof useListPaging>;

/** 一覧と、その上と下のボタン。行（children）は、置く範囲（paging.from〜paging.to）のもの */
export function PagedRows({ paging, total, children }: { paging: Paging; total: number; children: ReactNode }) {
  const label = windowLabel(total, paging.from, paging.to);
  return (
    <>
      {paging.from > 0 && (
        <div className="feed-more pj-pager is-top" id="pjEarlier">
          <button className="btn btn-ghost" type="button" onClick={paging.earlier}>
            {`前の${count(Math.min(PAGE_SIZE, paging.from))}件を見る`}
          </button>
          <button className="lnk" type="button" onClick={paging.fromStart}>
            1件目から見る
          </button>
          <p className="cap pj-pager-n">{label}</p>
        </div>
      )}
      <ol className="k-rows pj-list" ref={paging.listRef} start={paging.from + 1}>
        {children}
      </ol>
      {(total > paging.to || paging.from > 0) && (
        <div className="feed-more pj-pager">
          {total > paging.to && (
            <button className="btn btn-ghost" type="button" onClick={paging.more}>
              もっと見る
            </button>
          )}
          <p className="cap pj-pager-n">{label}</p>
        </div>
      )}
    </>
  );
}
