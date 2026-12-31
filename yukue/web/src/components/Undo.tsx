/**
 * 「外す」「やめる」を押したあと、その場所に残す1行：「…を外しました。もどす」（lib/removed.ts）。
 * 行は、その場で1行に変わる（ほかの行は動かない）。もどすと、外す前の中身のまま、同じ場所にもどる。画面を移ると、1行は片づく。
 * フォーカスは、外したら「もどす」へ、もどしたら、その行の「外す」（data-drop に行の名前を書いたボタン）へ移す（押したボタンが消えて、行き場をなくさないように）。
 * 行の長さが変わって、行き先が画面の外になったら、見える所まで動かす（電話では、1件の行が画面より高い）
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { planBack, removedKey, type Removed } from '../lib/removed.ts';
import { useApp, useUi } from '../state/context.ts';
import { focusInView } from './viewFocus.ts';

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
    if (el) focusInView(el);
  }, [to]);
  // ほかの入口（AIに聞く・ほかのタブ）からまた足されたものは、1行を出さない（同じものが2行にならないように）
  const gone = useMemo(() => all.filter(r => !store.isIn(r)), [all, st.watch, st.apps, store]);
  return {
    gone,
    take: (kind, id) => {
      const r = store.takeOut(kind, id);
      if (!r) return false;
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

/** 外した行の1行（一覧の li の中身）。name は外したものの名前、children はそのあとのことば（はじめは「を外しました。」） */
export function UndoLine({ name, onBack, children = 'を外しました。' }: { name: ReactNode; onBack: () => void; children?: ReactNode }) {
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ref.current) focusInView(ref.current, ref.current.closest('p') ?? undefined);
  }, []);
  return (
    <p className="k-undo">
      <span id={id}>
        <b>{name}</b>
        {children}
      </span>
      <button className="lnk" type="button" ref={ref} aria-describedby={id} onClick={onBack}>
        もどす
      </button>
    </p>
  );
}
