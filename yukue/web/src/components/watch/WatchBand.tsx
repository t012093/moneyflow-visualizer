/**
 * ウォッチの帯：前回見たときから、いくつ動いたか。動いていなければそのこと、まだ数えきれなければそのわけ、
 * 何も置いていなければ、ここに何を置くと何が起きるか。右のボタンは、その答えのつぎに見る所へ（lib/watchRow.ts）。
 * 帯そのものは読み上げの欄（aria-live）にしない：数や文の1か所が変わるたびに、帯の文をぜんぶ読んでしまうので、1文だけを言う（useDigestSay）
 */
import { useEffect, useRef } from 'react';
import { fileNames } from '../../data/fileState.ts';
import type { OptionalKey } from '../../data/load.ts';
import { dayText } from '../../lib/dates.ts';
import type { WatchChange, WatchSummary } from '../../lib/watch.ts';
import { BAND_ANSWER, changesByKind, digestNews, firstPart, PARTS, type BandState, type DigestShown } from '../../lib/watchRow.ts';
import { useApp, useUi } from '../../state/context.ts';
import { FileNote, fileWaits } from '../FileNote.tsx';
import { Band, jumpTo, Local, Num, P } from '../Kit.tsx';
import { say } from '../viewFocus.ts';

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

/** 動きがあるときの1文（読み上げと、読み上げソフトで帯を読む人に。見た目は、帯の大きな1文） */
const movedText = (day: string, n: number): string => `前回${day}に見たときから、${n}件の変化があります`;

/**
 * 「前回からの変化」を、画面に1つのお知らせの欄で、1文だけ、1回だけ言う：
 * 要るファイルが届いて言い切れるようになったとき・行がふえたか文が変わったとき（digestNews）・「確認ずみにする」を押したとき（返した関数を、押したときに呼ぶ）
 */
function useDigestSay(rows: readonly WatchChange[], unsure: boolean, sentence: string): () => void {
  const { watch: w } = useUi();
  const before = useRef<DigestShown>({ rows, unsure, w });
  const asked = useRef(false);
  useEffect(() => {
    const was = before.current;
    const now = { rows, unsure, w };
    before.current = now;
    if (unsure) return;
    if (sentence && (asked.current || digestNews(was, now))) say(sentence);
    asked.current = false;
  }, [rows, unsure, sentence, w]);
  return () => {
    asked.current = true;
  };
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
          {`${fileNames(said)}を読み込めなかったので、前回見たときからの変化を言い切れません。下の「もう一度読み込む」で、読み直せます。`}
        </p>
      )}
    </div>
  );
}

function Support({ sum, state, unsure, notes, saidBelow }: Pick<Props, 'sum' | 'state' | 'unsure' | 'notes' | 'saidBelow'>) {
  const { today } = useUi();
  const day = dayText(sum.seenDay, today);
  if (state === 'empty')
    return <P className="k-sup">追いかけたい案件、待っている補助金や制度、申し込みの締切をここに置くと、次に開いたとき、前回から動いたことを上にまとめて出します。</P>;
  const seen = (
    <P className="k-sup is-s">
      前回は、<span className="nb">{sum.seenDay === today ? 'きょう' : `${day}に`}</span>見ました。
    </P>
  );
  return (
    <>
      {state === 'moved' && <p className="sr">{movedText(day, sum.changes.length)}</p>}
      {unsure ? <Why notes={notes} saidBelow={saidBelow} /> : state === 'moved' && <P className="k-sup">{changesByKind(sum.changes)}</P>}
      {seen}
    </>
  );
}

export function WatchBand(props: Props) {
  const { sum, state, unsure } = props;
  const { store } = useApp();
  const { watch, today } = useUi();
  const follow = watch.follow.length;
  const sayNext = useDigestSay(sum.changes, unsure, state === 'moved' ? movedText(dayText(sum.seenDay, today), sum.changes.length) : state === 'calm' ? BAND_ANSWER.calm : '');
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
              sayNext();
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
      support={<Support {...props} />}
      action={action}
      {...(state === 'empty' ? {} : { block: { id: 'w-digest', tabIndex: -1, role: 'region', 'aria-label': '前回からの変化' } })}
    />
  );
}
