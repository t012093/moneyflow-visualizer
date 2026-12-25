/**
 * 制度をさがすの一覧の部品：
 *   ProgramRow … 制度の行（いつまで／名前・だれのため・合うかどうかの段階／金額／ボタン）と、「くわしく」で開く中身（ProgramDetail.tsx）
 *   PagedRows  … 長い一覧を、はじめの何件かだけ出して「ほかN件を見る」で残りを出す
 *   useKept    … 開いたもの・出した残りを、このタブを開いているあいだ覚えておく
 * どの制度がどの組に入るか・どの順に並ぶかは lib/find.ts、締切の言い方は lib/due.ts、ボタンの決まりは lib/prep.ts が決める。
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { programDue, rowAmt, rowWho } from '../lib/due.ts';
import { isOver } from '../lib/find.ts';
import { levelText, misfitOf, type Match } from '../lib/match.ts';
import type { ProfileField } from '../lib/profile.ts';
import { programKey } from '../lib/watch.ts';
import { useUi } from '../state/context.ts';
import type { Program } from '../types.ts';
import { CutChip, CutPast } from './CutLine.tsx';
import { dueRow, Ja, MoreArea, MoreButton, P, Row, Rows } from './Kit.tsx';
import { ProgramAct } from './ProgramAct.tsx';
import { ProgramDetail } from './ProgramDetail.tsx';
import { useStayRow } from './stayRow.ts';
import { focusAdded } from './viewFocus.ts';
import { DeadlineButton } from './WatchBits.tsx';

/** 広い幅のことばと、電話の幅の短いことば（どちらか1つだけを見せ、読み上げる） */
export const Either = ({ long, short }: { long: string; short: string }) => (
  <>
    <span className="k-long">
      <Ja text={long} />
    </span>
    <span className="k-local-s">
      <Ja text={short} />
    </span>
  </>
);

/** 開いているもの（「くわしく」・「ほかN件」・対象外の一覧）の名前。ほかの画面へ行って戻っても、同じ高さ・同じ所で読めるように */
const kept = new Map<string, boolean>();

export function useKept(key: string): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => kept.get(key) ?? false);
  const set = (v: boolean): void => {
    kept.set(key, v);
    setOn(v);
  };
  return [on, set];
}

/**
 * 行の「くわしく」が開いているか。アドレス・チャットの答え・ほかの画面のリンクがこの制度を指して来たら（store の reveal）、開いて見せる。
 * 同じ「指した」のあいだに読む人が閉じたら、閉じたまま（n は、何回めに指されたか）
 */
const shut = new Map<string, number>();
function useDetail(id: string): [boolean, () => void] {
  const { reveal } = useUi();
  const n = reveal?.kind === 'prog' && reveal.id === id ? reveal.n : 0;
  const [on, setOn] = useKept(`more:${id}`);
  const [seen, setSeen] = useState(() => shut.get(id) ?? 0);
  const pointed = n > 0 && seen !== n;
  const toggle = (): void => {
    if (n) {
      shut.set(id, n);
      setSeen(n);
    }
    setOn(!(pointed || on));
  };
  return [pointed || on, toggle];
}

/**
 * 制度の行。m は設定とくらべた結果（設定がまだなら null。段階のことばと、くわしくの中の理由が無い）。
 * why は、対象外の見込みの制度の、いちばんの理由（名前の下に出す）。いまの設定では合わない見込みの制度には、いつもその理由を出す
 */
export function ProgramRow({ p, m, today, why, onSetting }: { p: Program; m: Match | null; today: string; why?: string; onSetting: (f: ProfileField) => void }) {
  const [open, toggle] = useDetail(p.id);
  const stay = useStayRow(p, today, open);
  const uid = useId();
  const nameId = `${uid}-n`;
  const more = `${uid}-m`;
  const reason = why ?? (m && misfitOf(p, m));
  return (
    <Row
      {...dueRow(programDue(p, today))}
      {...stay}
      id={`prog-${p.id}`}
      className="fd-row"
      tabIndex={-1}
      nameId={nameId}
      name={p.name}
      sub={rowWho(p)}
      amount={rowAmt(p)}
      mid={
        <>
          {m && <P className="k-state fd-lv">{levelText(p, m)}</P>}
          {reason && <P className="fd-why">{reason}</P>}
          <CutChip p={p} today={today} />
          <CutPast p={p} today={today} />
          <MoreButton open={open} controls={more} of={p.name} onClick={toggle} />
        </>
      }
      act={
        <>
          <ProgramAct p={p} lv={m?.lv ?? null} />
          {p.deadline && !isOver(p, today) && <DeadlineButton dkey={programKey(p.id)} name={nameId} word="ウォッチする" />}
        </>
      }
      more={
        <MoreArea id={more} open={open} label={`${p.name}のくわしい中身`}>
          <ProgramDetail p={p} m={m} today={today} nameId={nameId} onSetting={onSetting} />
        </MoreArea>
      }
    />
  );
}

/**
 * はじめの limit 件と、「ほかN件を見る」。押すと残りを全部出し、足した最初の行へフォーカスを移す。
 * must は、かならず出しておく行（アドレスが指している制度）：隠れる所にあれば、はじめから全部出す
 */
export function PagedRows<T>({ id, list, limit, keyOf, row, must }: { id: string; list: readonly T[]; limit: number; keyOf: (x: T) => string; row: (x: T) => ReactNode; must?: string }) {
  const [all, setAll] = useKept(`all:${id}`);
  const box = useRef<HTMLDivElement>(null);
  const added = useRef<{ byKey: boolean } | null>(null);
  const forced = !!must && list.findIndex(x => keyOf(x) === must) >= limit;
  // 1件だけを隠さない（押すボタンより、行のほうが早く読める）
  const rest = all || forced || list.length <= limit + 1 ? 0 : list.length - limit;
  useEffect(() => {
    if (!added.current) return;
    const { byKey } = added.current;
    added.current = null;
    focusAdded(box.current?.querySelectorAll('.k-rows > li')[limit], list.length - limit, byKey);
  });
  return (
    <div ref={box}>
      <Rows ordered>{(rest ? list.slice(0, limit) : list).map(row)}</Rows>
      {rest > 0 && (
        <p className="k-after">
          <button
            className="btn btn-ghost"
            type="button"
            onClick={e => {
              added.current = { byKey: e.detail === 0 };
              setAll(true);
            }}
          >
            {`ほか${rest}件を見る`}
          </button>
        </p>
      )}
    </div>
  );
}
