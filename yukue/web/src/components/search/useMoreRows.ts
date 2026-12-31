/**
 * 「もっと見る」で広げた行数。ほかの一覧と同じ決まり（lib/search/more.ts）：条件が変わったら最初の行数から。履歴の項目に書き、
 * その項目に来たときだけ読む（離れたときのスクロール位置に届くように）。打ち戻しても、前に広げた行数は使わない
 */
import { useEffect, useMemo, useState } from 'react';
import { currentEntry, updateEntry } from '../../lib/entryState.ts';
import type { SearchArg } from '../../lib/search/arg.ts';
import { arrivalMore, moreKeyOf, moreMarkStale, withMoreMark, type MoreMark, type MoreRows } from '../../lib/search/more.ts';
import { SEARCH_KINDS, type SearchKind } from '../../lib/search/types.ts';
import { firstRows } from '../../lib/search/view.ts';
import { tidyText } from '../../lib/text.ts';
import { useUi } from '../../state/context.ts';
import type { SearchWords } from './useSearchWords.ts';

/** 「もっと見る」を押していないとき */
const NO_MORE: MoreRows = {};

/** いまの履歴の項目に書いた、広げた行数（その項目が位置も覚えているときだけ。読めない環境では無し） */
const readMark = (key: string): MoreMark => ({ key, rows: arrivalMore(currentEntry(), key) ?? NO_MORE });

/** 条件の名前（行数を数える条件） */
const keyOf = (q: string, a: SearchArg): string => moreKeyOf(tidyText(q), a.kind, !!a.noise);

export function useMoreRows(words: SearchWords): { limits: Partial<Record<SearchKind, number>>; widen: (kind: SearchKind, rows: number) => void } {
  const { text, type, arg, ownArg } = words;
  const st = useUi();
  const typedKey = keyOf(text, arg);
  const [more, setMore] = useState<MoreMark>(() => readMark(typedKey));
  const [seenArg, setSeenArg] = useState(st.arg);
  let shown = more;
  if (seenArg !== st.arg) {
    setSeenArg(st.arg);
    if (st.arg !== ownArg.current) {
      // 外から来た：ことばも、この描画からアドレスのものにする（行数を、そのことばの条件で読むため）
      if (text !== arg.q) type(arg.q, false);
      shown = readMark(keyOf(arg.q, arg));
      setMore(shown);
    }
  }
  if (shown === more && more.key !== typedKey) {
    shown = { key: typedKey, rows: NO_MORE };
    setMore(shown);
  }
  const { key, rows } = shown;
  // 履歴の項目には、そのアドレスの条件で、いま広げている行数を書く（打っている途中で、アドレスがまだ前の条件のときは書かない）
  const addrKey = keyOf(arg.q, arg);
  useEffect(() => {
    if (key !== addrKey || !moreMarkStale(currentEntry(), addrKey, rows)) return;
    updateEntry(state => withMoreMark(state, { key: addrKey, rows }));
  }, [key, addrKey, rows]);
  const limits = useMemo(() => {
    const out: Partial<Record<SearchKind, number>> = {};
    for (const k of SEARCH_KINDS) out[k] = rows[k] ?? firstRows(arg.kind === k);
    return out;
  }, [rows, arg.kind]);
  return { limits, widen: (kind, n) => setMore({ key, rows: { ...rows, [kind]: n } }) };
}
