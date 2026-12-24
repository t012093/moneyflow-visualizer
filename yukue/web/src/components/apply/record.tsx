/**
 * 申請の準備の記録を書く操作。ほかのタブで記録が変わっていて、しなかったとき（components/Unsaved.tsx の useStale）は、
 * 押した所のすぐ下で、1行で言う。どの段階も1枚に並んでいるので、書けなくても、いまの所は動かさない
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useApp } from '../../state/context.ts';
import { applyArg, applyArgOf } from '../../state/route.ts';
import { StaleLine, useStale } from '../Unsaved.tsx';
import { focusQuietly } from '../viewFocus.ts';
import { showStep, stepId } from './place.ts';

export interface ApplyActs {
  /** 記録を書く。at は、押した所の名前（staleHere に渡すもの。無ければ、帯のすぐ下で言う）。back は、押したものが消えたときに、フォーカスを置く所の id */
  act: (fn: () => unknown, at?: string, back?: string) => void;
  /** 描いたあとで、押したものが消えていたら、ここへフォーカスを移す */
  backTo: (id: string) => void;
  /** 押した所のすぐ下の1行 */
  staleHere: (at: string) => ReactNode;
  goStep: (n: number) => void;
}

export function useApplyActs(id: string, step: number, own: RefObject<boolean>): ApplyActs {
  const { store } = useApp();
  const stale = useStale();
  const [place, setPlace] = useState('');
  const back = useRef('');
  useEffect(() => {
    const el = back.current && document.getElementById(back.current);
    back.current = '';
    const at = document.activeElement;
    if (el && (!at || at === document.body)) focusQuietly(el);
  });
  const backTo = (to: string): void => {
    back.current = to;
  };
  const act = (fn: () => unknown, at = '', to = ''): void => {
    stale.act(fn);
    setPlace(at);
    backTo(to);
  };
  /** 段階へ移る。記録に書けたら、その段階のアドレスへ（履歴に積む：「戻る」で前の所）。いまの段階なら、見せるだけ */
  const goStep = (n: number): void =>
    act(() => {
      if (!store.setStep(id, n)) return;
      if (n === step) {
        showStep(n);
        return;
      }
      // 段階の書いていないアドレスで来ていたら、先に、いまの段階を書いておく（「戻る」で来たとき、いま進めた段階だと言わないように）
      const now = store.getState();
      if (now.view === 'apply' && applyArgOf(now.arg).step === null) store.setArg(applyArg(id, step));
      own.current = true;
      store.go('apply', { arg: applyArg(id, n), applyId: id });
    }, stepId(n));
  return {
    act,
    backTo,
    staleHere: at => <StaleLine on={stale.line && place === at} n={stale.n} className={at ? 'keep-at' : undefined} />,
    goStep
  };
}
