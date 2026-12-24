/**
 * さがすことばと、アドレス（#search/ことば、#search/q=ことば&k=種類）のやりとり。
 *   ・日本語の変換中（まだ決まっていない文字）は、欄にだけ出す。さがすことば・アドレス・読み上げには、決まってから使う
 *     （変換の途中の「こそだて」で「ありませんでした」と言わない。ほかの一覧の欄と同じ決まり：components/listWords.ts）
 *   ・打っている間は、少し間をおいてアドレスを書きかえる（履歴は積まない）。読み込み直しても、送っても、同じ結果になる
 *   ・Enter で送ると、そのことばを「区切り」にする。区切りのことば（何も打っていない最初の画面も区切り）から打ちかえたときだけ、
 *     履歴を1つ積む（戻るで前のことば、または最初の画面に戻れる）
 *   ・種類の絞り込みと「ことばを消す」も、履歴を1つ積む。定例の発表を出すかは、積まない
 *   ・ことばが空なら、絞り込みはアドレスに残さない
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { parseSearchArg, searchArg, type SearchArg } from '../../lib/search/arg.ts';
import type { SearchKind } from '../../lib/search/types.ts';
import { tidyText } from '../../lib/text.ts';
import { useApp, useUi } from '../../state/context.ts';

/** 打つのをやめてから、アドレスを書きかえるまで（ミリ秒） */
const WRITE_DELAY = 400;

export interface SearchWords {
  /** 欄に見える文字（変換中の文字も） */
  field: string;
  /** さがすことば（決まった文字だけ。変換中は、その前のまま） */
  text: string;
  /** 欄に打たれた文字。composing：日本語の変換中 */
  type: (text: string, composing: boolean) => void;
  /** アドレスの条件 */
  arg: SearchArg;
  /** この画面が最後にアドレスに書いた（または、最後に見た）「そのさき」。ちがうアドレスになったら、外から来た（戻る・進む・リンク） */
  ownArg: RefObject<string>;
  write: (q: string, submit: boolean) => void;
  setKind: (kind: SearchKind | null) => void;
  setNoise: (noise: boolean) => void;
  clear: () => void;
}

export function useSearchWords(): SearchWords {
  const { store } = useApp();
  const st = useUi();
  const arg = useMemo(() => parseSearchArg(st.arg), [st.arg]);
  const [text, setWords] = useState(arg.q);
  const [field, setField] = useState(arg.q);
  const type = (v: string, composing: boolean): void => {
    setField(v);
    if (!composing) setWords(v);
  };
  /** アドレスに書いた（または、アドレスから読んだ）ことば */
  const written = useRef(arg.q);
  // 外から来たアドレスも、描いたあとでここに覚える。覚えないと、戻ってから進んだとき、前に自分が書いたアドレスを
  // 「自分が書いた」と取りちがえて、履歴の項目の行数（もっと見る）を読まずに、最初の行数で上書きしてしまう
  const ownArg = useRef(st.arg);
  useEffect(() => {
    ownArg.current = st.arg;
  }, [st.arg]);
  /**
   * いまの履歴の1つが、残しておく区切りか（送ったことば、リンクで来たことば、何も打っていない最初の画面）。
   * 区切りから打ちはじめると、それを残すために履歴を1つ積む。そのあとの打ち足しは、積んだ1つを書きかえる
   */
  const committed = useRef(true);
  const latest = useRef<SearchArg>(arg);
  latest.current = arg;

  // 戻る・進む・リンクでアドレスが変わったら、欄のことばもそれに合わせる
  useEffect(() => {
    if (arg.q === written.current) return;
    written.current = arg.q;
    committed.current = true;
    type(arg.q, false);
  }, [arg.q]);

  // ことばが空なのに絞り込みなどが付いたアドレス（#search/q=&k=projects）は、何も付かない形に書きかえる
  useEffect(() => {
    if (arg.q || !st.arg) return;
    ownArg.current = '';
    store.setArg('');
  }, [arg.q, st.arg, store]);

  /**
   * ことばをアドレスに書く。いまの履歴が区切りのことばを持っているときは、それを残すために履歴を1つ積み、
   * そうでなければ（打っている途中のことばなら）書きかえる。送ったとき（submit）は、そのことばを区切りにする
   */
  const write = (q: string, submit: boolean): void => {
    if (q !== written.current) {
      const next = searchArg({ ...latest.current, q });
      written.current = q;
      ownArg.current = next;
      if (committed.current) store.go('search', { arg: next });
      else store.setArg(next);
      committed.current = false;
    }
    if (submit) committed.current = true;
  };

  // 打つのをやめて少したったら、アドレスを書きかえる（読み込み直し・共有に使えるように）
  useEffect(() => {
    const q = tidyText(text);
    if (q === written.current) return;
    const t = window.setTimeout(() => write(q, false), WRITE_DELAY);
    return () => window.clearTimeout(t);
    // write は毎回作り直すが、中で使う値は ref から読むので、text だけを見ればよい
  }, [text]);

  /** 履歴を1つ積んで、条件を書く */
  const step = (next: Partial<SearchArg>): void => {
    const q = tidyText(next.q ?? text);
    written.current = q;
    committed.current = true;
    ownArg.current = searchArg({ ...latest.current, ...next, q });
    store.go('search', { arg: ownArg.current });
  };
  return {
    field,
    text,
    type,
    arg,
    ownArg,
    write,
    setKind: kind => step({ kind }),
    setNoise: noise => {
      const q = tidyText(text);
      written.current = q;
      ownArg.current = searchArg({ ...latest.current, q, noise });
      store.setArg(ownArg.current);
    },
    clear: () => {
      type('', false);
      step({ q: '' });
    }
  };
}
