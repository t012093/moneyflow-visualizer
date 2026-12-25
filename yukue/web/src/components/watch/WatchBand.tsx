/**
 * ウォッチの帯：前回（「確認ずみにする」を押した時。まだなら、はじめに何かを置いた日）から、いくつ動いたか。動いていなければそのこと、まだ数えきれなければそのわけ、
 * 何も置いていなければ、ここに何を置くと何が起きるか。右のボタンは、その答えの次に見る所へ（lib/watchRow.ts）
 */
import { fileNames } from '../../data/fileState.ts';
import type { OptionalKey } from '../../data/load.ts';
import { dayText } from '../../lib/dates.ts';
import type { WatchSummary } from '../../lib/watch.ts';
import { BAND_ANSWER, changesByKind, firstPart, hasNewer, PARTS, unreadText, type BandState } from '../../lib/watchRow.ts';
import { useApp, useUi } from '../../state/context.ts';
import { FileNote, fileWaits } from '../FileNote.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Band, jumpTo, Local, Num, P } from '../Kit.tsx';
import { StaleLine } from '../StaleLine.tsx';

interface Props {
  sum: WatchSummary;
  state: BandState;
  /** 変化を言い切るのに要るファイルが、まだ届いていない・読めなかった（「確認ずみにする」を出さない） */
  unsure: boolean;
  /** そのうち、ここで「読み込んでいます」「読み込めませんでした」を言うもの */
  notes: OptionalKey[];
  /** 下の「この案件」が、読めなかった1行と「もう一度読み込む」を出しているもの（ここでは、わけだけを言う） */
  saidBelow: OptionalKey[];
  /** 動いたもの（前回からの動き）を、全部開いて見せる */
  onMoved: () => void;
  /** 何も置いていないとき：はじめに見せる所 */
  onStart: () => void;
  startLabel: string;
}

/** 数を言い切れないわけ */
function Why({ notes, saidBelow }: { notes: OptionalKey[]; saidBelow: OptionalKey[] }) {
  const { model } = useApp();
  const said = fileWaits(model.data, saidBelow).failed;
  return (
    <div className="k-sup is-s w-why">
      <FileNote keys={notes} />
      {said.length > 0 && (
        <p className="file-note" data-state="failed">
          {`${fileNames(said)}を読み込めなかったので、前回からの変化を言い切れません。下の「もう一度読み込む」で、読み直せます。`}
        </p>
      )}
    </div>
  );
}

function Support({ sum, state, unsure, notes, saidBelow }: Pick<Props, 'sum' | 'state' | 'unsure' | 'notes' | 'saidBelow'>) {
  const { model } = useApp();
  const { today, watch } = useUi();
  // 数えはじめる日。最後にこの画面を見た日ではない（見ただけでは動かず、「確認ずみにする」を押すと動く）
  const from = sum.seenDay === today ? 'きょう' : dayText(sum.seenDay, today);
  if (state === 'empty')
    return <P className="k-sup">追いかけたい案件、待っている補助金や制度、申し込みの締切をウォッチに入れておくと、次に開いたとき、動いたことをここにまとめて出します。</P>;
  const { checkedAt } = model.watchIndex;
  // 前回よりあとに集めた情報が無ければ、いつの情報までを見たか（日付だけで決まる、締切が近づいたことがあるときも）。あれば、数えはじめた日
  const seen =
    !unsure && !hasNewer(checkedAt, watch.seen) ? (
      <P className="k-sup is-s">
        <KeepDates text={unreadText(checkedAt, today)} />
      </P>
    ) : (
      <P className="k-sup is-s">
        <span className="nb">{from}</span>からあとの動きを、数えています。
      </P>
    );
  return (
    <>
      {state === 'moved' && <p className="sr">{`${from}からあとに、${sum.changes.length}件の変化があります`}</p>}
      {unsure ? <Why notes={notes} saidBelow={saidBelow} /> : state === 'moved' && <P className="k-sup">{changesByKind(sum.changes)}</P>}
      {seen}
    </>
  );
}

export function WatchBand(props: Props) {
  const { sum, state, unsure } = props;
  const { store } = useApp();
  const follow = useUi().watch.follow.length;
  const some = (n: number): number | undefined => n || undefined;
  const local = (
    <Local
      label="ウォッチの中"
      items={[
        { label: '締切', n: some(sum.deadlines.length), to: PARTS.deadline },
        { label: '追っている案件', short: '案件', n: some(sum.matters.length), to: PARTS.matter },
        { label: '待ち受け', n: some(sum.conds.length), to: PARTS.cond },
        { label: '分野', n: some(follow), unit: 'つ', to: PARTS.follow }
      ]}
    />
  );
  const first = firstPart(sum);
  const action =
    state === 'empty' ? (
      <>
        <button className="btn" type="button" onClick={props.onStart}>
          {props.startLabel}
        </button>
        <a className="lnk" href="#find">
          制度をさがす
        </a>
      </>
    ) : state === 'moved' ? (
      <>
        <button className="btn" type="button" onClick={props.onMoved}>
          動いたものを見る
        </button>
        {/* まだ届いていない変化まで見たことにしないように、届くまでは出さない */}
        {!unsure && (
          <button
            className="lnk"
            type="button"
            onClick={() => {
              store.markSeen();
              document.getElementById('w-digest')?.focus();
            }}
          >
            確認ずみにする
          </button>
        )}
      </>
    ) : (
      first && (
        <button className="btn" type="button" onClick={() => jumpTo(first.id)}>
          {first.label}
        </button>
      )
    );
  return (
    <Band
      title="ウォッチ"
      local={local}
      answer={
        state === 'moved' ? (
          <>
            前回から、
            <Num n={sum.changes.length} after="件の" />
            動きがあります。
          </>
        ) : (
          BAND_ANSWER[state]
        )
      }
      support={
        <>
          <Support {...props} />
          <StaleLine />
        </>
      }
      action={action}
      {...(state === 'empty' ? {} : { block: { id: 'w-digest', tabIndex: -1, role: 'region', 'aria-live': 'polite' as const, 'aria-label': '前回からの変化' } })}
    />
  );
}
