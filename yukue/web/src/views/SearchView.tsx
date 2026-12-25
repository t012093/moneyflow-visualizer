/**
 * さがす（#search、#search/ことば、#search/q=ことば&k=種類）：
 * 各府省の動き・法案と予算の案件・制度と補助金・予算の項目・事業・支出先・国のデータを、1つの欄でまとめてさがす。
 * さがす中身は lib/search（React に依らない）、アドレスとのやりとりは components/search/useSearchWords.ts、読み込みは useSearchData.ts。
 * 画面は、帯（欄・答え・種類の切りかえ）と、その下の節：何も打っていないときは さがせるものの一覧（SearchLanding）、ことばがあれば結果（SearchResults）。
 * 「もっと見る」を押したあとは、足した行の最初へフォーカスを移し、足した件数を読み上げる（components/viewFocus.ts の focusAdded）
 */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { SearchBand } from '../components/search/SearchBand.tsx';
import { SearchLanding } from '../components/search/SearchLanding.tsx';
import { SearchResults } from '../components/search/SearchResults.tsx';
import { useMoreRows } from '../components/search/useMoreRows.ts';
import { useSearchData } from '../components/search/useSearchData.ts';
import { useSearchWords } from '../components/search/useSearchWords.ts';
import { focusAdded, focusQuietly } from '../components/viewFocus.ts';
import { officeSay, QUERY_MAX, quoteText, searchAll, type SearchResults as Results } from '../lib/search/engine.ts';
import type { SearchKind } from '../lib/search/types.ts';
import { announce, hiddenOf, nextRows, shortSay, tallies } from '../lib/search/view.ts';
import { tidyText } from '../lib/text.ts';
import { useUi } from '../state/context.ts';
import '../styles/search.css';

/** 打つのをやめてから、件数を読み上げるまで（ミリ秒） */
const SAY_DELAY = 900;

/** ことばが長すぎて、はじめの QUERY_MAX 文字だけでさがしたときの1行（帯に出し、読み上げにも付ける） */
const CLIPPED_NOTE = `ことばが長すぎるため、はじめの${QUERY_MAX}文字でさがしました。`;

/** 打ち終わって少したってから、件数を読み上げる文 */
function useSaid(message: string): string {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setSaid(message), SAY_DELAY);
    return () => window.clearTimeout(t);
  }, [message]);
  return said;
}

/** 「もっと見る」：行がふえたら、足した行の最初へフォーカスを移す */
function useAddedRows(results: Results | null): (kind: SearchKind, from: number, byKey: boolean) => void {
  const added = useRef<{ kind: SearchKind; from: number; byKey: boolean } | null>(null);
  useLayoutEffect(() => {
    const a = added.current;
    const now = a ? (results?.kinds[a.kind]?.hits.length ?? 0) : 0;
    if (!a || now <= a.from) return;
    added.current = null;
    const rows = document.getElementById(`sx-g-${a.kind}`)?.closest('section')?.querySelectorAll('.sx-rows > li');
    focusAdded(rows?.[a.from], now - a.from, a.byKey);
  }, [results]);
  return (kind, from, byKey) => {
    added.current = { kind, from, byKey };
  };
}

export function SearchView() {
  const { today } = useUi();
  const words = useSearchWords();
  const { text, arg } = words;
  const data = useSearchData(text !== '' || arg.q !== '');
  const { limits, widen } = useMoreRows(words);

  // 打つたびに全部をさがしても数ミリ秒だが、念のため入力を先に反映する（さがすのは、そのあと）
  const query = useDeferredValue(text);
  const results = useMemo<Results | null>(
    () => (tidyText(query) ? searchAll(data.corpora, query, { limits, noise: arg.noise }) : null),
    [data.corpora, query, limits, arg.noise]
  );
  const found = results && results.query.terms.length > 0 ? results : null;
  const counts = tallies(results, data.states, data.grants);
  const hidden = arg.noise ? 0 : hiddenOf(results);
  const note = found?.query.clipped ? CLIPPED_NOTE : '';
  const short = found ? shortSay(found, counts, arg.kind) : '';
  const offices = found ? officeSay(found.query) : '';
  // 読み上げに引くことばは、はじめの QUOTE_MAX 文字まで（さがしたことばの全部は、欄にだけ残す）
  const said = useSaid(found ? announce({ ...found.query, text: quoteText(found.query.text) }, counts, arg.kind, hidden) + offices + short + note : '');

  const markAdded = useAddedRows(results);
  // 「ことばを1つ減らす」の札と「ためしに」の例は、押すと消える。行き場を失ったフォーカスは、出た結果の最初の見出しへ（つぎの Tab で、1件めに着く）
  const linked = useRef(false);
  useEffect(() => {
    if (!linked.current || !found) return;
    linked.current = false;
    const head = document.activeElement === document.body ? document.querySelector<HTMLElement>('#v-search .k-sec h2') : null;
    if (head) focusQuietly(head);
  }, [found]);
  // 押したら、打ったことばをすぐアドレスに書く（行数を、そのことばの履歴の項目に書くため）
  const showMore = (kind: SearchKind, shown: number, total: number, e: MouseEvent<HTMLButtonElement>): void => {
    words.write(tidyText(text), false);
    markAdded(kind, shown, e.detail === 0);
    widen(kind, nextRows(shown, total));
  };
  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    words.write(tidyText(text), true);
    // 指で操作する画面では、キーボードを閉じて結果を見せる
    if (window.matchMedia('(pointer: coarse)').matches) (document.activeElement as HTMLElement | null)?.blur();
  };
  // 「ことばを消す」は消えるので、フォーカスは、つぎに打つ欄へ
  const clear = (): void => {
    words.clear();
    document.getElementById('sxQ')?.focus();
  };

  return (
    <section
      className="view"
      id="v-search"
      data-view="search"
      onClick={e => {
        linked.current = !!(e.target as Element).closest('a[href^="#search/"]');
      }}
    >
      <SearchBand words={words} data={data} found={found} counts={counts} hidden={hidden} note={note} offices={offices} short={short} onSubmit={onSubmit} onClear={clear} />
      <p className="sr" role="status" aria-live="polite">
        {found ? said : ''}
      </p>
      {found ? (
        <SearchResults results={found} counts={counts} hidden={hidden} data={data} arg={arg} today={today} onKind={words.setKind} onNoise={words.setNoise} onMore={showMore} onClear={clear} />
      ) : (
        <SearchLanding data={data} today={today} />
      )}
    </section>
  );
}
