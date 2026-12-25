/** 何も見つからなかったとき：帯の1文（見つからなかったこと）の下に、つぎにできることと、何をさがしたか */
import { useMemo, type ReactNode } from 'react';
import { ASK_CITY } from '../../lib/about.ts';
import { namesTown } from '../../lib/place.ts';
import { plainSearchArg } from '../../lib/search/arg.ts';
import { quoteText } from '../../lib/search/engine.ts';
import { fewerWords } from '../../lib/search/fewer.ts';
import { KIND_NAMES, SEARCH_KINDS } from '../../lib/search/types.ts';
import { noHitHelp, PART_DONE, PART_NAME, SEARCHED_APART, stateWord } from '../../lib/search/view.ts';
import { routeHref } from '../../state/route.ts';
import { LOAD_FAILED } from '../FileNote.tsx';
import { P, Section } from '../Kit.tsx';
import type { ResultsProps } from './SearchResults.tsx';

export function NoHits({ results, data, onClear }: ResultsProps) {
  const { corpora, states, grants, retry } = data;
  const { text } = results.query;
  const help = noHitHelp(states, grants);
  const fewer = useMemo(() => fewerWords(text, corpora), [text, corpora]);
  // 読めていない種類があるあいだは、件数を言わない（押した先の数は、もっと多いかもしれない）
  const sure = !help.loading.length && !help.skipped.length && !help.part;
  const searched = SEARCH_KINDS.filter(k => states[k] === 'ready');
  // 受付中の補助金をまださがせていなければ、制度と補助金は「人が確かめた制度だけ」をさがした
  const names = searched.map(k => (k === 'programs' && help.part ? `${KIND_NAMES[k]}（${PART_DONE}だけ）` : KIND_NAMES[k]));
  const waits = [...help.loading.map(k => KIND_NAMES[k]), ...(help.part === 'loading' ? [PART_NAME] : [])];
  const skipped = [
    ...(help.part === 'failed' ? [{ name: PART_NAME, word: LOAD_FAILED.word as string, again: retry('programs') }] : []),
    ...help.skipped.map(k => ({ name: KIND_NAMES[k], word: stateWord(states[k]), again: retry(k) }))
  ];
  return (
    <Section id="sx-s-none" headId="sx-nh" className="sx-nohit" title="さがし方を変える">
      <dl className="k-dl">
        {fewer && (
          <Line name={fewer.drop ? 'ことばを1つ減らす' : '1つのことばでさがす'}>
            <span className="chips">
              {fewer.tries.map(t => (
                <a key={t.text} className="chip" href={routeHref('search', plainSearchArg(t.text))}>
                  {quoteText(t.text)}
                  {sure && <small>{`${t.hits.toLocaleString('ja-JP')}件`}</small>}
                </a>
              ))}
            </span>
          </Line>
        )}
        {namesTown(text) && (
          <Line name="市区町村の制度">
            <P>{`市区町村の制度は、Jグランツに出ている補助金のほかは、載せていません。${ASK_CITY}`}</P>
          </Line>
        )}
        <Line name="書き方を変える">
          <P>{`ひらがなとカタカナ、全角と半角は区別しません。漢字とかなは区別します（${SEARCHED_APART.map(w => `「${w}」`).join('と')}は別のことば）。`}</P>
        </Line>
        <Line name="さがしたもの">
          <P>{`${names.join('、')}（${searched.length}種類）`}</P>
        </Line>
        {skipped.length > 0 && (
          <Line name="さがせなかった種類">
            {skipped.map(s => (
              <p className="sx-skip" key={s.name}>
                <span>{`${s.name}（${s.word}）`}</span>
                {s.again && (
                  <button className="lnk" type="button" onClick={s.again}>
                    {LOAD_FAILED.retry}
                    <span className="sr">：{s.name}</span>
                  </button>
                )}
              </p>
            ))}
          </Line>
        )}
        {waits.length > 0 && (
          <Line name="読み込み中">
            <P>{`${waits.join('、')}は、読み終わると、ここに結果が出ます。`}</P>
          </Line>
        )}
      </dl>
      <div className="k-acts">
        <button className="btn btn-ghost" type="button" onClick={onClear}>
          ことばを消す
        </button>
      </div>
    </Section>
  );
}

function Line({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}
