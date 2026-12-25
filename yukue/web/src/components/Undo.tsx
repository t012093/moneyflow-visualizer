/**
 * 「外す」「やめる」を押したあと、その場所に残す1行：「…を外しました。もどす」（lib/removed.ts）。
 * 行は、その場で1行に変わる（ほかの行は動かない）。もどすと、外す前の中身のまま、同じ場所にもどる。画面を移ると、1行は片づく。
 * フォーカスは、外したら「もどす」へ、もどしたら、その行の「外す」（data-drop に行の名前を書いたボタン）へ移す（押したボタンが消えて、行き場をなくさないように）。
 * どちらも、見えている所に入れてから移す（focusInRow）。何が起きたかは、フォーカスの移った「もどす」の説明（「…を外しました。」）が言うので、お知らせの欄には書かない
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { planBack, removedKey, type Removed } from '../lib/removed.ts';
import { useApp, useUi } from '../state/context.ts';
import { AiTag } from './UpdateBits.tsx';
import { focusKept, readingBand } from './viewFocus.ts';

/** ボタンのある行 */
const rowOf = (el: HTMLElement): HTMLElement => el.closest('li') ?? el;

/** 押したときの、行の上の端の高さ（画面の上から）。描き直したあと、同じ高さに置くのに、1回だけ使う */
let pressedTop: number | null = null;

/**
 * 行の中のボタンへフォーカスを移す。行の上の端が見えていたなら、押したときと同じ高さに置く：案件や締切を外すと、上の「前回からの動き」の行も
 * 減って、下がずれる（ずれを自分で直すブラウザーと、直さないブラウザーがある）。
 * 開いた行の下のほうにある「外す」を押すと、行は、その場で上のほうの1行に縮むので、1行が見えている所の外（上のメニューの下・画面の上）に出ることが
 * ある。そのときは、行の上の端からボタンまでが見える所に置く（見えている所に入っていれば、動かさない）
 */
function focusInRow(el: HTMLElement): void {
  const row = rowOf(el);
  focusKept(row, pressedTop != null && pressedTop >= readingBand().top ? pressedTop : row.getBoundingClientRect().top, el);
  pressedTop = null;
}

export interface Undo {
  /** この画面で外したもの（外した順）。また足されたものは、もう入らない */
  gone: readonly Removed[];
  /** 外す（store.takeOut）。ほかのタブが変えていて、しなかったときは false */
  take: (kind: Removed['kind'], id: string) => boolean;
  /** もどす */
  back: (r: Removed) => void;
}

export function useUndo(): Undo {
  const { store } = useApp();
  const st = useUi();
  const [all, setAll] = useState<readonly Removed[]>([]);
  // もどした行の「外す」へフォーカスを移すための、行の名前（番号は、同じ行をもう一度もどしたときのため）
  const [to, setTo] = useState<{ key: string; n: number } | null>(null);
  useEffect(() => {
    const el = to && document.querySelector<HTMLElement>(`[data-drop="${CSS.escape(to.key)}"]`);
    if (el) focusInRow(el);
  }, [to]);
  // ほかの入口（AIに聞く・ほかのタブ）からまた足されたものは、1行を出さない（同じものが2行にならないように）
  const gone = useMemo(() => all.filter(r => !store.isIn(r)), [all, st.watch, st.apps, store]);
  return {
    gone,
    take: (kind, id) => {
      const pressed = document.querySelector<HTMLElement>(`[data-drop="${CSS.escape(`${kind}:${id}`)}"]`);
      const top = pressed && rowOf(pressed).getBoundingClientRect().top;
      const r = store.takeOut(kind, id);
      if (!r) return false;
      pressedTop = top;
      setAll([...gone, r]);
      return true;
    },
    back: r => {
      const plan = planBack(store.getState().watch, gone, r);
      store.putBack(plan.back);
      setAll(plan.rest);
      setTo(t => ({ key: removedKey(r), n: (t?.n ?? 0) + 1 }));
    }
  };
}

/** 外した行の1行（一覧の li の中身）。name は外したものの名前（ai は、それがAIが書いた題か：札を付ける）、children はそのあとのことば（はじめは「を外しました。」） */
export function UndoLine({ name, ai = false, onBack, children = 'を外しました。' }: { name: ReactNode; ai?: boolean; onBack: () => void; children?: ReactNode }) {
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ref.current) focusInRow(ref.current);
  }, []);
  return (
    <p className="k-undo">
      <span id={id}>
        <b>{name}</b>
        {ai && <AiTag link />}
        {children}
      </span>
      <button
        className="lnk"
        type="button"
        ref={ref}
        aria-describedby={id}
        onClick={e => {
          pressedTop = rowOf(e.currentTarget).getBoundingClientRect().top;
          onBack();
        }}
      >
        もどす
      </button>
    </p>
  );
}
