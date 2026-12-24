/**
 * 前回からの動き：前回「確認ずみにする」を押してから変わったことの一覧。行のどこを押しても、その案件・待ち受け・締切へ動く。
 * はじめは3件。残りは「ほかのN件も見る」で（紙には全部）。並びは lib/watch.ts の orderChanges
 */
import { useRef } from 'react';
import { aiMarked } from '../../lib/aiMark.ts';
import { eventDateLabel } from '../../lib/dates.ts';
import { CHANGE_LABEL, type WatchChange } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { Ic } from '../Icons.tsx';
import { DayInColumn, Ja, jumpTo, Row, Rows, Section } from '../Kit.tsx';
import { AiAfter } from '../UpdateBits.tsx';
import { focusAdded } from '../viewFocus.ts';

/** はじめに出す動きの数 */
const MOVED_FIRST = 3;
export const MOVED_ID = 'w-moved';

function ChangeRow({ c, rest }: { c: WatchChange; rest: boolean }) {
  const { store } = useApp();
  const { today } = useUi();
  return (
    <Row
      go
      wide
      className={rest ? 'w-mv is-rest' : 'w-mv'}
      when={
        <div className="k-when">
          <p className="k-date">
            {c.undated ? (
              <Ja text="日付は未記録" />
            ) : (
              <time dateTime={c.date}>
                <DayInColumn text={eventDateLabel(c.date, today)} />
              </time>
            )}
          </p>
        </div>
      }
      name={
        <button className="k-go" type="button" onClick={() => store.showWatch(c.target)}>
          <span className="sr">{`${CHANGE_LABEL[c.kind]}：`}</span>
          {c.ai?.first ? <AiAfter text={c.text} ai={c.ai.first} /> : <Ja text={c.text} title />}
          {/* 同じ日に同じことが起きた案件が2つあっても、ボタンの名前だけで分かるように */}
          <span className="sr">{`、${aiMarked(c.of, c.ai?.second)}`}</span>
          <Ic name="chev" />
        </button>
      }
      sub={c.ai?.second ? <AiAfter text={c.of} ai={c.ai.second} /> : <Ja text={c.of} title />}
    />
  );
}

export function Moved({ changes, all, setAll }: { changes: readonly WatchChange[]; all: boolean; setAll: (all: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const rest = changes.length - MOVED_FIRST;
  return (
    <Section id={MOVED_ID} title="前回からの動き" note="押すと、その行へ動きます。">
      <div id="w-moved-list" ref={box}>
        <Rows ordered label="前回からの動き">
          {changes.map((c, i) => (
            <ChangeRow key={c.key} c={c} rest={!all && i >= MOVED_FIRST} />
          ))}
        </Rows>
      </div>
      {rest > 0 && (
        <p className="k-after w-screen">
          <button
            className="btn btn-ghost"
            type="button"
            aria-expanded={all}
            aria-controls="w-moved-list"
            onClick={e => {
              const byKey = e.detail === 0;
              setAll(!all);
              requestAnimationFrame(() => (all ? jumpTo(MOVED_ID) : focusAdded(box.current?.querySelectorAll('.w-mv')[MOVED_FIRST], rest, byKey)));
            }}
          >
            {all ? 'はじめの3件だけにする' : `ほかの${rest}件も見る`}
          </button>
        </p>
      )}
    </Section>
  );
}
