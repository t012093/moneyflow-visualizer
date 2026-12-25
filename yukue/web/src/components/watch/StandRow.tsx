/**
 * 待ち受けの1行：いま合うものの数、名前と条件、いちばん新しく合ったもの。押すと、合うものを行の中に開く（20件ずつ）。
 * 何も合わなければ「まだ出ていません」と、最後に確かめた時、わけになっていることば（はずせる）
 */
import { useMemo, useRef, useState } from 'react';
import { collectedText, dayText, farDeadline } from '../../lib/dates.ts';
import { grantUntil } from '../../lib/jgrants.ts';
import { condParts, GRANTS_UNSURE, wordRelNote } from '../../lib/standText.ts';
import { dropWords, endTime, gapNote, hitsOf, isSavable, noAudNote, wordMissesOf, type CondView } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { KeepDates } from '../KeepDates.tsx';
import { MoreArea, P, Row, When } from '../Kit.tsx';
import { THEME_SCOPE_NOTE } from '../WatchBits.tsx';
import { focusAdded } from '../viewFocus.ts';
import { DropButton } from './bits.tsx';
import { HitRow } from './HitRow.tsx';
import type { GrantsUnsure, WatchPart } from './types.ts';
import { WordMissRows } from './WordMissRows.tsx';

/** 開いた中に、1度に出す数 */
const PAGE = 20;

/** 行の左：数と、うち前回から出たもの。まだ無ければ、そのことば。補助金のファイルが読めていないのに0件のときは、何も言い切らない */
function StandWhen({ cv, grants }: { cv: CondView; grants: GrantsUnsure }) {
  const n = cv.hits.length;
  if (!n) return grants ? <div className="k-when" /> : <When word={<>まだ<wbr />出ていません</>} />;
  return (
    <When
      n={grants ? `${n}+` : n}
      before=""
      after="件"
      rest={
        <>
          いま合うもの
          {grants && <span className="sr">{`（${GRANTS_UNSURE[grants]}）`}</span>}
        </>
      }
    >
      {cv.fresh.size > 0 && <p className="k-date"><span className="is-moved">{`前回から ${cv.fresh.size}件`}</span></p>}
    </When>
  );
}

function Hits({ cv, page, more }: { cv: CondView; page: number; more: () => void }) {
  const box = useRef<HTMLUListElement>(null);
  const { cond, hits, fresh } = cv;
  const rest = hits.length - page;
  return (
    <>
      <ul className="w-hits" ref={box}>
        {hits.slice(0, page).map(h => (
          <HitRow key={h.c.key} h={h} fresh={fresh.has(h.c.key)} of={cond.id} />
        ))}
      </ul>
      {rest > 0 && (
        <button
          className="lnk"
          type="button"
          onClick={e => {
            const byKey = e.detail === 0;
            more();
            requestAnimationFrame(() => focusAdded(box.current?.children[page], Math.min(rest, PAGE), byKey));
          }}
        >
          {rest > PAGE ? `つぎの${PAGE}件も見る（のこり${rest}件）` : `ほかの${rest}件も見る`}
        </button>
      )}
    </>
  );
}

export function StandRow({ cv, grants, undo, focusLater }: { cv: CondView; grants: GrantsUnsure } & WatchPart) {
  const { store, model } = useApp();
  const st = useUi();
  const { today } = st;
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(PAGE);
  const { cond, hits, fresh } = cv;
  // 何にも合わない待ち受けの、わけになっていることばと、はずしたときの数（下書きと同じ行）。
  // ことばのほかに条件が無いもの（はずせないもの）は、「まだ出ていません」と同じことなので出さない
  const miss = useMemo(
    () => (cond.words.length && !hits.length && !grants ? wordMissesOf(cond, model.watchIndex, today, model.themeName, true) : null),
    [cond, hits.length, grants, model, today]
  );
  // その組のことばをはずした条件に置きかえる（ほかのタブが変えていたら、いまの中身を出して終える）。置きかえた待ち受けへ動く
  const dropSaved = (words: readonly string[]): void => {
    const next = dropWords(cond, words);
    if (!isSavable(next) || !store.isCurrent('watch')) return;
    store.removeCondition(cond.id);
    const saved = store.addCondition(next);
    if (saved) focusLater('ws-' + saved.id);
  };
  // 条件の限り：ことばのつながり、分野で待つときにさがす所、対象の分からないもの。
  // 前の読み方で保存した条件は、入れたことばより広い（せまい）ことがある。書きかえずに、ちがいを言う（gapNote）
  const notes = [
    wordRelNote(cond),
    cond.theme.length ? THEME_SCOPE_NOTE : null,
    gapNote(cond, x => hitsOf(x, model.watchIndex, today, model.themeName).length, st.pf),
    noAudNote(hits.filter(h => h.noAud).length, hits.length, true)
  ].filter(x => x !== null);
  const limits = notes.length > 0 && (
    <div className="w-limits">
      {notes.map(t => (
        <P className="k-hint" key={t}>
          {t}
        </P>
      ))}
    </div>
  );
  const top = (hits.find(h => fresh.has(h.c.key)) ?? hits[0])?.c;
  const checked = collectedText(model.watchIndex.checkedAt, today);
  const listId = `wsl-${cond.id}`;
  return (
    <Row
      wide
      className="ws"
      soon={fresh.size > 0}
      id={`ws-${cond.id}`}
      tabIndex={-1}
      nameId={`wst-${cond.id}`}
      when={<StandWhen cv={cv} grants={grants} />}
      name={`「${cond.q}」`}
      sub={
        top ? (
          <>
            {top.title}
            {top.end && <KeepDates text={`　${top.src === 'jgrant' && farDeadline(top.end, today) ? `締切の${grantUntil(top.end, today)}` : `${dayText(top.end, today)}${endTime(top, top.end)}まで`}`} />}
            {hits.length > 1 && <span className="nb">{`　ほか${hits.length - 1}件`}</span>}
          </>
        ) : grants ? (
          `読み込めたデータには、合うものはありません。${GRANTS_UNSURE[grants].replace(/[^…]$/, '$&。')}`
        ) : (
          checked && `最後に確かめた：${checked}`
        )
      }
      mid={
        <div className="w-mid">
          <p className="w-conds">
            {condParts(cond, model.themeName).map(([k, v], i) => (
              <span key={i}>
                <small>{k}</small>
                {v}
              </span>
            ))}
          </p>
          {!hits.length && limits}
          {miss && (miss.shown.length > 0 || miss.whole) && <WordMissRows shown={miss.shown} more={miss.more} whole={miss.whole} onDrop={dropSaved} />}
        </div>
      }
      act={
        <>
          {hits.length > 0 && (
            <button className="btn btn-ghost" type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
              {open ? 'とじる' : `${hits.length}件を見る`}
              <span className="sr">：待ち受け「{cond.q}」</span>
            </button>
          )}
          <DropButton undo={undo} kind="cond" id={cond.id} what={`待ち受け「${cond.q}」をやめる`} />
        </>
      }
      more={
        hits.length > 0 && (
          <MoreArea id={listId} open={open}>
            {limits}
            <Hits cv={cv} page={page} more={() => setPage(page + PAGE)} />
          </MoreArea>
        )
      }
    />
  );
}
