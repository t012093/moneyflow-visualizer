/**
 * さがすの帯：ことばの欄、答えの1文（何件あったか。lib/search/view.ts の bandSay）、種類の切りかえ（件数つき）。
 * 文書では 欄 → 答え → 種類 の順（欄から Tab 2回で、種類の最初に着く）。
 * 種類は8つあるので、左の列に縦に並べず、どの幅でも、答えの下に横に並べる（帯が高くならず、最初の結果がすぐ見えるように）。
 * 答えの1文は読み上げの領域にしない（件数は、画面の読み上げの文が、打ち終わってから1回だけ言う）
 */
import { useMemo, type FormEvent, type ReactNode } from 'react';
import { candidateWords, exampleWords } from '../../lib/search/examples.ts';
import { plainSearchArg } from '../../lib/search/arg.ts';
import type { SearchResults } from '../../lib/search/engine.ts';
import { KIND_NAMES, SEARCH_KINDS, type SearchKind } from '../../lib/search/types.ts';
import { bandSay, SO_FAR, tallyMark, totalOf, unsureOf, type KindTally } from '../../lib/search/view.ts';
import { useApp } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { Band, Local, Num, P, type LocalItem } from '../Kit.tsx';
import { StaleLine } from '../StaleLine.tsx';
import type { SearchData } from './useSearchData.ts';
import type { SearchWords } from './useSearchWords.ts';

interface Props {
  words: SearchWords;
  data: SearchData;
  /** さがした結果（ことばが無ければ null） */
  found: SearchResults | null;
  counts: KindTally[];
  hidden: number;
  /** 長すぎることばを切ったこと */
  note: string;
  /** 略した名前（「国交省」）を、正式な名前でもさがしていること（lib/search/engine.ts の officeSay） */
  offices: string;
  /** 短いことばが、長いことばの一部に当たっただけのとき（lib/search/view.ts の shortSay） */
  short: string;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClear: () => void;
}

export function SearchBand({ words, data, found, counts, hidden, note, offices, short, onSubmit, onClear }: Props) {
  const say = found && bandSay(found.query.text, counts, words.arg.kind, hidden);
  return (
    <Band
      className={say?.lead.startsWith('「') ? 'sx-band is-quoted' : 'sx-band'}
      title="さがす"
      top={<Ask words={words} onSubmit={onSubmit} />}
      answer={
        say ? (
          <>
            {leadOf(say.lead)}
            {say.n !== undefined && <Num n={say.n} after="件。" />}
          </>
        ) : (
          <>
            国の情報を
            <Num n={SEARCH_KINDS.length} after="種類、" />
            <span className="sx-unit">
              まとめて
              <wbr />
              さがせます。
            </span>
          </>
        )
      }
      support={
        <>
          {say ? (
          <>
            {say.sup.map(t => (
              <P className={t.startsWith('「') ? 'k-sup sx-quote' : 'k-sup'} key={t}>
                {t}
              </P>
            ))}
            {offices && <P className="k-sup sx-office">{offices}</P>}
            {short && (
              <P className="k-sup sx-short">{short}</P>
            )}
            {note && (
              <P className="k-sup" id="sx-clip">
                {note}
              </P>
            )}
          </>
        ) : (
          <Examples data={data} />
        )}
          <StaleLine />
        </>
      }
      action={
        found && (
          <button className="lnk" type="button" onClick={onClear}>
            ことばを消す
          </button>
        )
      }
    >
      {found && <Kinds counts={counts} kind={words.arg.kind} onKind={words.setKind} />}
    </Band>
  );
}

/** 答えの1文のはじめ。「いまのところ」は、途中で折らない */
function leadOf(text: string): ReactNode {
  const [before = '', after] = text.split(SO_FAR);
  if (after === undefined) return text;
  return (
    <>
      {before}
      <wbr />
      <span className="nb">{SO_FAR}</span>
      <wbr />
      {after}
    </>
  );
}

/** ことばの欄 */
function Ask({ words, onSubmit }: { words: SearchWords; onSubmit: Props['onSubmit'] }) {
  return (
    <form className="k-ask" role="search" onSubmit={onSubmit}>
      <label className="sr" htmlFor="sxQ">
        さがすことば
      </label>
      <input
        className="inp"
        id="sxQ"
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        // 320px でも終わりまで入る長さ（来たときにフォーカスがある欄では、入りきらない見本の文に「…」が付かず、字の途中で切れる）
        placeholder="ことばや法人番号"
        // ことばが空で来たときだけ、欄にすぐ打てるようにする
        autoFocus={!words.arg.q}
        value={words.field}
        onChange={e => words.type(e.target.value, (e.nativeEvent as InputEvent).isComposing)}
        onCompositionEnd={e => words.type(e.currentTarget.value, false)}
      />
      <button className="btn" type="submit">
        さがす
      </button>
    </form>
  );
}

/** ことばの例：すぐにさがせる4種類のうち、3種類以上に当たる予算の項目の名前（データが変われば例も変わる） */
function Examples({ data }: { data: SearchData }) {
  const { model } = useApp();
  const { updates, matters, programs, budget } = data.corpora;
  const examples = useMemo(() => {
    const small = [updates, matters, programs, budget].filter((c): c is NonNullable<typeof c> => !!c);
    return exampleWords(small, candidateWords(model.budget), 6, 3);
  }, [updates, matters, programs, budget, model.budget]);
  if (!examples.length) return null;
  return (
    <div className="k-sup sx-ex">
      <p id="sx-ex-l">ためしに</p>
      <ul aria-labelledby="sx-ex-l">
        {examples.map(e => (
          <li key={e.word}>
            <a className="lnk" href={routeHref('search', plainSearchArg(e.word))}>
              {e.word}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 種類の切りかえ：1つ押すとその種類だけ、もう一度押すか「すべて」で全部にもどる。0件の種類も、件数つきで並べる */
function Kinds({ counts, kind, onKind }: { counts: KindTally[]; kind: SearchKind | null; onKind: (kind: SearchKind | null) => void }) {
  const all: LocalItem = { id: 'sx-k-all', label: 'すべて', n: `${totalOf(counts).toLocaleString('ja-JP')}${unsureOf(counts) ? '+' : ''}`, on: !kind, go: () => onKind(null) };
  return (
    <Local
      className="sx-kinds"
      label="種類で絞る"
      items={[all, ...counts.map((t): LocalItem => ({ id: `sx-k-${t.kind}`, label: KIND_NAMES[t.kind], ...tallyMark(t), on: kind === t.kind, go: () => onKind(kind === t.kind ? null : t.kind) }))]}
    />
  );
}
