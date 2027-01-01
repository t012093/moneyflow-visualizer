/**
 * 「政策の動き」の行。
 *   ChangeRows … 変わること1つを、1行で：いつから ／ 何が・だれに ／ いくらから、いくらに ／ くわしく
 *   ChangeLines … 名前と、何が変わるかだけの、短い行（決まったことの、のこりと小さな法律、法律にならなかった案、中身をまだ書いていない法律と案）。
 *                 決まったことでは、いつからも（when）
 * どちらも、行のどこを押しても、その場で開く（押せるのは右はしの「くわしく」で、押せる所を行の全体に広げる：styles/changes.css）。
 */
import { fileUnsure } from '../../data/fileState.ts';
import { aiMarked } from '../../lib/aiMark.ts';
import { talkView, type ChangeLine, type ChangeRow } from '../../lib/changes.ts';
import { daysBetween } from '../../lib/dates.ts';
import { aiTitle, twinSeen, updateStage } from '../../lib/updates.ts';
import { NEAR_DAYS } from '../../lib/watch.ts';
import { useApp } from '../../state/context.ts';
import type { Matter } from '../../types.ts';
import { Ic } from '../Icons.tsx';
import { Ja, P } from '../Kit.tsx';
import { AiTag } from '../UpdateBits.tsx';
import { Acts } from './Acts.tsx';
import { ChangeDetails, ChangeTrack, LawFoot } from './ChangeDetails.tsx';
import { ChangeFace, StartDay } from './ChangeFace.tsx';
import { bodyId, rowId, useRowOpen } from './openRows.ts';
import { UpdateOpen } from './UpdateOpen.tsx';

/** 行の右はしの「くわしく」。of は、行の名前（読み上げで、どの行のものか分かるように） */
export function RowToggle({ open, controls, of, onClick }: { open: boolean; controls: string; of: string; onClick: () => void }) {
  return (
    <button className="chg-t" type="button" aria-expanded={open} aria-controls={controls} onClick={onClick}>
      {open ? 'とじる' : 'くわしく'}
      <Ic name="chev" />
      <span className="sr">：{of}</span>
    </button>
  );
}

/** 始まる日が、2週間以内か（もうすぐ：朱） */
const soonOf = (r: Pick<ChangeRow, 'start'>, today: string): boolean => {
  const n = r.start?.state && r.start.sort ? daysBetween(today, r.start.sort) : null;
  return n !== null && n >= 0 && n <= NEAR_DAYS;
};

function Item({ r, first, talk, H, today }: { r: ChangeRow; first: boolean; talk: boolean; H: 'h3' | 'h4'; today: string }) {
  const { model } = useApp();
  const { c, u, m, name, start } = r;
  const [open, toggle] = useRowOpen(r.key, first);
  const at = talk ? talkView(u, m, model.recordedAt(m ?? u), today) : start;
  return (
    <li className="chg" id={rowId(r.key)}>
      {/* 文書の順は、名前から（見出しへ移って読むと、いつから・いくらに、と続く）。見える場所は styles が決める */}
      <div className="chg-r">
        <div className="chg-n">
          <H>
            <Ja text={name} title />
          </H>
          {c.who && <P className="chg-w">{c.who}</P>}
        </div>
        {at && <StartDay at={at} soon={!talk && soonOf(r, today)} />}
        <ChangeFace c={c} start={talk ? null : start} />
        <RowToggle open={open} controls={bodyId(r.key)} of={name} onClick={toggle} />
      </div>
      <div className="chg-d" id={bodyId(r.key)} hidden={!open}>
        {open && <ChangeDetails c={c} u={u} m={m} start={start} today={today} of={name} seen={c.who} />}
      </div>
    </li>
  );
}

/** first は、はじめから開いておく行（帯の答えの行）。talk は、話し合いの続いている案（いつからの列に、いまどこで話し合っているか）。under は、上に小見出しがあるか（あれば、行の見出しを1つ下げる） */
export function ChangeRows({ rows, first, talk = false, under = false, today, label, className }: { rows: readonly ChangeRow[]; first?: string | undefined; talk?: boolean; under?: boolean; today: string; label?: string; className?: string }) {
  if (!rows.length) return null;
  return (
    <ol className={className ? `chg-rows ${className}` : 'chg-rows'} aria-label={label}>
      {rows.map(r => (
        <Item key={r.key} r={r} first={r.key === first} talk={talk} H={under ? 'h4' : 'h3'} today={today} />
      ))}
    </ol>
  );
}

/* ---------- 短い行 ---------- */

/** 動きの一覧に記録の無い法案（一覧と案件のファイルの新しさが、ずれたとき）：段階の線と、公式のページ、ウォッチ */
function MatterOpen({ m, today, of }: { m: Matter; today: string; of: string }) {
  return (
    <>
      <ChangeTrack c={null} u={null} m={m} start={null} today={today} />
      <LawFoot m={m} u={null} links={m.links} />
      <Acts u={null} matterId={m.id} today={today} of={of} />
    </>
  );
}

/** 中身の書かれているものは、変わることの行と同じ中身。書かれていないものは、動きの一覧の行を開いた中と同じ（集めたものだけ）。of は、行の名前 */
function LineOpen({ l, today, of }: { l: ChangeLine; today: string; of: string }) {
  const { model } = useApp();
  const { c, u, m, start } = l;
  if (u && c) return <ChangeDetails c={c} u={u} m={m} start={start} today={today} of={of} />;
  if (!u) return m && <MatterOpen m={m} today={today} of={of} />;
  const { twin, borrowed } = twinSeen(u, model.upById);
  return <UpdateOpen u={u} st={updateStage(u, m ?? undefined, fileUnsure(model.data, 'matters') !== null)} twin={twin} borrowed={!!borrowed} today={today} of={of} />;
}

function Line({ l, when, today }: { l: ChangeLine; when: boolean; today: string }) {
  const [open, toggle] = useRowOpen(l.key);
  // AIが書いた題は、題のあとの札と、ボタンの読み上げの名前の印で分かるように
  const ai = !l.c && !!l.u && aiTitle(l.u);
  const of = aiMarked(l.name, ai);
  // 何が変わるか・終わり方の書かれていない行は、題を横いっぱいに
  const bare = !l.to && !l.end;
  const soon = when && soonOf(l, today);
  return (
    <li className="chg-l" id={rowId(l.key)}>
      <div className={['chg-lr', bare && 'is-bare', when && 'is-when'].filter(Boolean).join(' ')}>
        <p className="chg-ln">
          <Ja text={l.name} title />
          {ai && (
            <>
              {' '}
              <AiTag link />
            </>
          )}
        </p>
        {/* 「あと◯日」は、2週間以内のものだけ（それより先と、もう始まったものは、日付と小見出しで分かる） */}
        {when && l.start && <StartDay at={soon ? l.start : { ...l.start, state: null }} soon={soon} />}
        {!bare && (
          <p className="chg-w">
            <Ja text={l.to} />
            {l.end && (
              <>
                {' '}
                <b>
                  <Ja text={l.end} />
                </b>
              </>
            )}
          </p>
        )}
        <RowToggle open={open} controls={bodyId(l.key)} of={of} onClick={toggle} />
      </div>
      <div className="chg-d" id={bodyId(l.key)} hidden={!open}>
        {open && <LineOpen l={l} today={today} of={of} />}
      </div>
    </li>
  );
}

export function ChangeLines({ lines, when = false, today }: { lines: readonly ChangeLine[]; when?: boolean; today: string }) {
  if (!lines.length) return null;
  return (
    <ul className="chg-ls">
      {lines.map(l => (
        <Line key={l.key} l={l} when={when} today={today} />
      ))}
    </ul>
  );
}
