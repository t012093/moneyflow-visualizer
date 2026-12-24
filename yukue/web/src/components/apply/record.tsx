/**
 * 申請の準備の記録を書く操作。ほかのタブで記録が変わっていて、しなかったとき（components/Unsaved.tsx の useStale）は、
 * 押した所のすぐ下で、1行で言う。記録がほかのタブで消されていたら、段階の最初へ戻る（消えた記録の続きを見せない）
 */
import { useState, type ReactNode, type RefObject } from 'react';
import { useApp, useUi } from '../../state/context.ts';
import { applyArg, applyArgOf } from '../../state/route.ts';
import { StaleLine, useStale } from '../Unsaved.tsx';
import { showStep } from './place.ts';

export interface ApplyActs {
  /** 記録を書く。at は、押した所の名前（staleHere に渡すもの）。無ければ、帯のすぐ下で言う */
  act: (fn: () => unknown, at?: string) => void;
  /** 押した所のすぐ下の1行 */
  staleHere: (at: string) => ReactNode;
  /** 書けなかったあとに、記録が消えていたら、最初の段階へ戻って true */
  lost: () => boolean;
  /** しなかったことを、帯のすぐ下で言う */
  claim: () => void;
  goStep: (n: number) => void;
}

export function useApplyActs(id: string, step: number, own: RefObject<boolean>): ApplyActs {
  const { store } = useApp();
  const had = !!useUi().apps[id];
  const stale = useStale();
  const [place, setPlace] = useState('');
  const lost = (): boolean => {
    if (!had || store.getState().apps[id]) return false;
    store.setArg(applyArg(id, 0));
    showStep(0);
    return true;
  };
  const act = (fn: () => unknown, at = ''): void => {
    stale.act(fn);
    setPlace(lost() ? '' : at);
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
    });
  return {
    act,
    staleHere: at => <StaleLine on={stale.line && place === at} n={stale.n} className={at ? 'keep-at' : undefined} />,
    lost,
    claim: () => {
      setPlace('');
      stale.claim();
    },
    goStep
  };
}
