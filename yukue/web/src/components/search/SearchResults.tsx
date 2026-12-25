/** さがした結果：種類ごとの節（当たり方の強い順）、まだ読めていない種類、何も見つからなかったときの次の手 */
import type { MouseEvent } from 'react';
import type { SearchArg } from '../../lib/search/arg.ts';
import type { SearchResults as Results } from '../../lib/search/engine.ts';
import { KIND_NAMES, type SearchKind } from '../../lib/search/types.ts';
import { groupPlan, totalOf, unsureOf, waitBlocks, type KindTally, type WaitBlock } from '../../lib/search/view.ts';
import { LOAD_FAILED } from '../FileNote.tsx';
import { P, Section } from '../Kit.tsx';
import { LongWaitNote, bigDataWait } from '../LongWait.tsx';
import { HitGroup } from './HitGroup.tsx';
import { NoHits } from './NoHits.tsx';
import type { SearchData } from './useSearchData.ts';

export interface ResultsProps {
  results: Results;
  counts: KindTally[];
  /** 出していない定例の発表の件数（出しているときは 0） */
  hidden: number;
  data: SearchData;
  arg: SearchArg;
  today: string;
  onKind: (kind: SearchKind | null) => void;
  onNoise: (noise: boolean) => void;
  onMore: (kind: SearchKind, shown: number, total: number, e: MouseEvent<HTMLButtonElement>) => void;
  onClear: () => void;
}

export function SearchResults(props: ResultsProps) {
  const { results, counts, hidden, data, arg } = props;
  // 当たったのが出していない定例の発表だけなら、「見つからなかった」とは言わず、政策の動きの節で「出す」を押せるようにする
  // 種類をえらんでいても、どの種類にも無いと分かっているなら、同じ次の手を出す（「すべての種類で見る」を押しても、何も出ないため）
  if (totalOf(counts) === 0 && hidden === 0 && (!arg.kind || !unsureOf(counts))) return <NoHits {...props} />;
  const plan = groupPlan(results, data.states, arg.kind, data.grants);
  return (
    <>
      {plan.map(g => (g.state === 'ready' ? <HitGroup key={g.kind} kind={g.kind} {...props} /> : null))}
      {waitBlocks(plan).map(b => (
        <WaitGroup key={b.state} block={b} retry={data.retry} />
      ))}
    </>
  );
}

/** さがす気になったときに読む、大きなデータの種類（data/lazy.ts） */
const BIG_KINDS: readonly SearchKind[] = ['projects', 'payees', 'datasets'];

/**
 * まだ読めていないデータ（読み込み中・読み込めなかった）。同じ状態の種類は1つの節にまとめる。
 * 見出しの id（sx-w-状態）は、「もう一度読み込む」のあとにフォーカスを置く先
 */
function WaitGroup({ block, retry }: { block: WaitBlock; retry: SearchData['retry'] }) {
  const { state, kinds } = block;
  const many = kinds.length > 1;
  const big = kinds.filter(k => BIG_KINDS.includes(k));
  return (
    <Section id={`sx-s-${state}`} headId={`sx-w-${state}`} className={`sx-wait is-${state}`} title={kinds.map(k => KIND_NAMES[k]).join('、')}>
      {state === 'loading' ? (
        <>
          <P className="k-text">読み込み中です。読み終わると、ここに結果が出ます。</P>
          {/* 待つのが長くなったら、止まったのではなく大きいデータを待っていると言う（事業・支出先の画面と同じ文。大きいデータの種類だけを言う） */}
          {big.length > 0 && <LongWaitNote text={bigDataWait(big.map(k => KIND_NAMES[k]).join('・'))} />}
        </>
      ) : (
        <>
          <P className="k-text">{`${LOAD_FAILED.head(many ? 'これらのデータ' : 'このデータ')}。ほかの種類だけをさがしました。`}</P>
          <div className="k-acts">
            {kinds.map(k => {
              const again = retry(k);
              return again ? (
                <button key={k} className="btn btn-ghost sx-retry" type="button" onClick={again}>
                  {many ? `${KIND_NAMES[k]}を${LOAD_FAILED.retry}` : LOAD_FAILED.retry}
                </button>
              ) : null;
            })}
          </div>
        </>
      )}
    </Section>
  );
}
