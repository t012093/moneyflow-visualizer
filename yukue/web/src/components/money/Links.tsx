/**
 * 同じ分野の動きと制度。1件に1本の線が左から入って下り、その行の下の線になる（線の数は、出している件数）。
 * 名前は、このサイトの中のページを開く。締切が先にあるものは、ここで締切をウォッチできる
 */
import type { CSSProperties, ReactNode } from 'react';
import { typeInfo } from '../../content.ts';
import { fileUnsure } from '../../data/fileState.ts';
import { callProgram } from '../../lib/callProgram.ts';
import { dayText } from '../../lib/dates.ts';
import { rowAmt, rowWho, shortName } from '../../lib/due.ts';
import { isOver } from '../../lib/find.ts';
import { isOpen, movesOf, programsOf, programState } from '../../lib/money/links.ts';
import { aiTitle, callDetail, callState, deadlineAhead, twinSeen, updateStage } from '../../lib/updates.ts';
import { NEAR_DAYS, programKey, updateKey } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg, updatesArg } from '../../state/route.ts';
import type { Program, ThemeId, UpdateItem } from '../../types.ts';
import { Ja } from '../Kit.tsx';
import { AiTag, CallChip, KeepDates, StageMark } from '../UpdateBits.tsx';
import { DeadlineButton, WatchActs } from '../WatchBits.tsx';
import { Block } from './Block.tsx';

/** 数字だけを大きく（「12月15日（火）」「月1万〜3万円」。どの行も同じ決まり） */
const Digits = ({ text }: { text: string }) => (
  <>
    {text.split(/([\d.,]*\d)/).map((s, i) =>
      i % 2 ? (
        <span className="n" key={i}>
          {s}
        </span>
      ) : (
        <Ja key={i} text={s} />
      )
    )}
  </>
);

/** 線の濃さの並び（隣どうしが同じにならないように） */
const SHADE = [0, 2, 3, 1, 2, 4];

/** 1つの列。i 番目の行の線は、上のほうの行ほど右を下りるので、交わらない。under は、下をくぐる左の列の線の数 */
function Column({ title, rows, over = 0, alone = false, className }: { title: string; alone?: boolean; rows: readonly { key: string; node: ReactNode }[]; over?: number; className: string }) {
  const n = rows.length;
  const line = (i: number): CSSProperties => ({ '--j': n - 1 - i, '--i': i + over, '--c': `var(--k${SHADE[(i + (over ? 0 : 1)) % SHADE.length] ?? 0})` }) as CSSProperties;
  return (
    <div className={`mn-col ${className}`} style={{ '--n': n } as CSSProperties}>
      <div className="mn-into" aria-hidden="true">
        {rows.map((r, i) => (
          <i key={r.key} style={line(i)} />
        ))}
      </div>
      <div className="mn-rows">
        <h3 className={alone ? 'sr' : undefined}>{title}</h3>
        <ol>
          {rows.map((r, i) => (
            <li key={r.key} style={line(i)}>
              {r.node}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** 動き1件：日付、題、段階か締切 */
function Move({ u }: { u: UpdateItem }) {
  const { model } = useApp();
  const { today } = useUi();
  // 同じ件の知らせと読み合わせた状態と締切（政策の動きの行と同じ）
  const seen = twinSeen(u, model.upById).item;
  const prog = callProgram(seen, model);
  const st = updateStage(seen, model.matterOf(u.id), fileUnsure(model.data, 'matters') !== null), call = st && callState(seen, today, prog);
  // 締切をウォッチできるのは、この動きが自分で記録している締切だけ（政策の動きの行と同じ）
  const open = deadlineAhead(u, today, prog), key = updateKey(u.id), nameId = `fm-${u.id}`;
  return (
    <>
      <p className="mn-day">
        <Digits text={dayText(u.date, today)} />
        <small>{typeInfo(u.type).n}</small>
      </p>
      <h4 id={nameId}>
        <a href={routeHref('updates', textArg(u.id))}>
          <Ja text={model.nameOf(u)} title />
          {aiTitle(u) && <AiTag />}
        </a>
      </h4>
      {call ? (
        <p className={call.phase === 'open' && call.left <= NEAR_DAYS ? 'mn-st is-soon' : 'mn-st'}>
          <CallChip s={call} />
          <KeepDates text={callDetail(call, today)} />
        </p>
      ) : (
        st && (
          <p className="mn-st">
            <StageMark st={st} />
          </p>
        )
      )}
      {open && (
        <WatchActs className="mn-w" deadline={key}>
          <DeadlineButton dkey={key} name={nameId} />
        </WatchActs>
      )}
    </>
  );
}

/** 金額の行の形：長いものは少し小さく、数字の無いもの（「月ごとの上限」）は、ことばを大きく */
const amtClass = (amt: string): string => (!/\d/.test(amt) ? 'mn-day is-word' : [...amt].length > 18 ? 'mn-day is-long' : 'mn-day');

/** 制度1件：金額、名前、だれのため、受付の状態 */
function Aid({ p }: { p: Program }) {
  const { today } = useUi();
  const state = programState(p, today), key = programKey(p.id), nameId = `fa-${p.id}`, amt = rowAmt(p);
  return (
    <>
      <p className={amtClass(amt)}>
        <Digits text={amt} />
      </p>
      <h4 id={nameId}>
        <a href={routeHref('find', textArg(p.id))}>
          <Ja text={shortName(p)} title />
        </a>
      </h4>
      <p className="mn-who">
        <Ja text={rowWho(p)} />
      </p>
      {state && (
        <p className={state.soon ? 'mn-st is-soon' : 'mn-st'}>
          <KeepDates text={state.text} />
        </p>
      )}
      {!!p.deadline && !isOver(p, today) && (
        <WatchActs className="mn-w" deadline={key}>
          <DeadlineButton dkey={key} name={nameId} />
        </WatchActs>
      )}
    </>
  );
}

/** theme の動きを max 件までと、withAid なら制度も。どちらも無ければ何も出さない。children は、下に置く操作 */
export function Links({ theme, name, max, withAid, children }: { theme: ThemeId; name: string; max: number; withAid: boolean; children?: ReactNode }) {
  const { model } = useApp();
  const { today } = useUi();
  const moves = movesOf(model.updates, theme, max, today), aids = withAid ? programsOf(model.programs, theme, today) : [];
  const aidWord = aids.some(p => isOpen(p, today)) ? '使える制度' : '関連する制度';
  const link = theme === 'whole' ? '政策の動きを見る' : `${name}の動きをすべて見る`;
  const counts = [moves.length ? `動きを${moves.length}件` : '', aids.length ? `制度を${aids.length}件` : ''].filter(Boolean).join('と、');
  if (!counts) return children ? <div className="mn-in mn-foot">{children}</div> : null;
  return (
    <Block
      id="fl-links"
      title={!aids.length ? '関連する動き' : moves.length ? `動きと、${aidWord}` : aidWord}
      note={
        <p>
          <Ja text={`${name}に関係する${counts}、載せています。線1本が1件です。名前を押すと、くわしい中身が開きます。`} />
          <wbr />
          <a href={routeHref('updates', theme === 'whole' ? '' : updatesArg({ theme }))}>{link}</a>
        </p>
      }
    >
      <div className={moves.length && aids.length ? 'mn-cols' : 'mn-cols is-one'} style={{ '--all': moves.length + aids.length } as CSSProperties}>
        {moves.length > 0 && <Column className="is-moves" alone={!aids.length} title="新しい動き" over={aids.length} rows={moves.map(u => ({ key: u.id, node: <Move u={u} /> }))} />}
        {aids.length > 0 && <Column className="is-aids" alone={!moves.length} title={aidWord} rows={aids.map(p => ({ key: p.id, node: <Aid p={p} /> }))} />}
      </div>
      {children && <div className="mn-in mn-foot">{children}</div>}
    </Block>
  );
}
