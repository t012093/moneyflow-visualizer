/**
 * 申請の準備の、段階の場所。どの段階も1枚のページに並んでいるので、段階へ行くことは、その節を見せて、見出しへフォーカスを移すこと。
 * 段階はアドレス（#apply/制度/段階）にも書くので、「戻る」「進む」と、ほかの画面から段階を指すリンクも、ここで受ける
 */
import { useEffect, useRef, type RefObject } from 'react';
import { ASTEPS } from '../../content.ts';
import { prefersReducedMotion } from '../../lib/hooks.ts';
import { placeOf } from '../../lib/scrollMemory.ts';
import { APPLY_STEP_KEYS } from '../../state/route.ts';
import { focusQuietly, say } from '../viewFocus.ts';

/** 段階の節の id（見出しのボタンは「id-b」） */
export const stepId = (n: number): string => `ap-${APPLY_STEP_KEYS[n] ?? APPLY_STEP_KEYS[0]}`;
/** 帯の、制度の名前（h2）の id。この画面では、画面の名前の h1 ではなく、ここが読みはじめ */
export const NAME_ID = 'ap-name';

const head = (n: number): HTMLElement | null => document.getElementById(`${stepId(n)}-b`);

/** 段階の節を見せて、その見出しへフォーカスを移す */
export function showStep(n: number, smooth = true): void {
  head(n)?.focus({ preventScroll: true });
  document.getElementById(stepId(n))?.scrollIntoView({ block: 'start', behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
}

/** 帯の「次の項目へ」：その項目を、画面の上から3分の1の所に見せて、フォーカスを移す */
export function showItem(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  const y = el.getBoundingClientRect().top + window.scrollY - window.innerHeight / 3;
  focusQuietly(el);
  window.scrollTo({ top: Math.max(0, y), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

/** フォーカスが行き場を失った（消えた要素にあって、ページの本体に落ちた）か、いまの段階でなくなった見出しにある */
function adrift(step: number): boolean {
  const at = document.activeElement;
  return !at || at === document.body || !at.isConnected || (!!at.closest('.ap-h') && at !== head(step));
}

/** 段階へ移る操作をした（own を立てた）ときと、アドレスが変わったときに、見せる所とフォーカスを決める */
export function useStepPlace(id: string, name: string, asked: number | null, step: number): RefObject<boolean> {
  const own = useRef(false);
  const last = useRef<{ id: string; asked: number | null } | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = { id, asked };
    if (own.current) {
      own.current = false;
      showStep(step);
      return undefined;
    }
    // この履歴の項目で前に見ていた位置があるか（「戻る」「進む」・読み込み直し）。App.tsx は、来た項目にすぐ位置を書くので、その前（中の部品の effect は先に動く）に読む
    const kept = placeOf(window.history.state);
    let ran = false;
    // 画面を切り替えたときの「いちばん上から見せる」（App.tsx）のあとに動かす
    const frame = requestAnimationFrame(() => {
      ran = true;
      // 前に見ていた位置へは、App.tsx が戻すので、動かさない
      if (kept) {
        if (!was) return;
        say(`申請の準備：${was.id === id ? (ASTEPS[step] ?? '') : name}`);
        if (adrift(step)) (was.id === id ? head(step) : document.getElementById(NAME_ID))?.focus({ preventScroll: true });
      } else if (asked !== null) showStep(step, !!was);
      else if (was) {
        window.scrollTo(0, 0);
        const h = document.getElementById(NAME_ID);
        // 「AIに聞く」の欄で聞いて、制度が替わったときは、フォーカスは欄に残す（続けて聞けるように。App.tsx の「見せる」と同じ）
        if (h && !document.activeElement?.closest('.dock')) focusQuietly(h);
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      if (!ran) last.current = was;
    };
    // name と step は、アドレスが変わったときの値を使う
  }, [id, asked]);
  return own;
}
