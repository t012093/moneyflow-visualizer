/** ウォッチの行で使う小さな部品：外すボタン、外した行、「新」、待ち受けに合うものの数、よその画面で開くこと */
import type { ReactNode } from 'react';
import { GRANTS_UNSURE } from '../../lib/standText.ts';
import { removedKey, type Removed } from '../../lib/removed.ts';
import type { Candidate } from '../../lib/watch.ts';
import type { AppStore } from '../../state/store.ts';
import { UndoLine, type Undo } from '../Undo.tsx';
import type { GrantsUnsure } from './types.ts';

/**
 * 前回から新しく出たものの印（朱の1字）。読み上げでは「、新しい」：見えない字を1字に続けると、「新」と「しい」に分かれて読まれるので、
 * ことばごと別に置く。前の日付とくっつかないように、読点から
 */
export function NewMark() {
  return (
    <span className="w-new">
      <span aria-hidden="true">新</span>
      <span className="sr">、新しい</span>
    </span>
  );
}

/**
 * 行の「外す」。what は、読み上げで添える、何をやめるのか（「：「…」のウォッチをやめる」）。
 * 待ち受けの行は、ことばを1つだけ外すボタンも並ぶので、全部をやめるこのボタンは「待ち受けを外す」
 */
export function DropButton({ undo, kind, id, what }: { undo: Undo; kind: 'matter' | 'cond' | 'deadline'; id: string; what: string }) {
  return (
    <button className="lnk" type="button" data-drop={`${kind}:${id}`} onClick={() => undo.take(kind, id)}>
      {kind === 'cond' ? '待ち受けを外す' : '外す'}
      <span className="sr">：{what}</span>
    </button>
  );
}

/** 外したもの（この画面で外して、まだもどしていないもの）を、行の種類と id で引く */
export const goneOf = (undo: Undo, kind: Removed['kind'], id: string): Removed | undefined => undo.gone.find(r => removedKey(r) === `${kind}:${id}`);

/** 外した行のあったところの1行 */
export function GoneRow({ r, undo, name }: { r: Removed; undo: Undo; name: ReactNode }) {
  return (
    <li className="k-row w-gone">
      <UndoLine name={name} onBack={() => undo.back(r)} />
    </li>
  );
}

/**
 * 待ち受けに合うものの数（「いま5件」）。受付中の補助金を待っている・読めなかったときは、読めたものだけの数なので、
 * 「+」を付け（「22+件」）、わけは読み上げで言う
 */
export function HitCount({ n, grants, pre = '' }: { n: number; grants: GrantsUnsure; pre?: string }) {
  return (
    <>
      {`${pre}${n}`}
      {grants && (
        <>
          <span aria-hidden="true">+</span>
          <span className="sr">{`（${GRANTS_UNSURE[grants]}）`}</span>
        </>
      )}
      件
    </>
  );
}

/** 補助金・制度・動きを、それぞれの画面で開く */
export function openCandidate(store: AppStore, c: Candidate): void {
  if (c.src === 'jgrant') store.showJGrant(c.id);
  else if (c.src === 'program') store.showProgram(c.id);
  else store.openUpdate(c.id);
}
