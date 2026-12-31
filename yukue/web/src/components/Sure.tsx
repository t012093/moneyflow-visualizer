/**
 * もとに戻せないこと（記録を消す・下書きを置きかえる）の前の確かめ。押したボタンの場所が、何が起きるかの1行と、
 * 「する」「やめる」の2つのボタンに変わる。フォーカスは「やめる」へ（1行は、そのボタンの説明として1回だけ読まれる）。
 * 「やめる」と Esc で、もとのボタンにもどる。
 *   ・1回めの続きの押し（ダブルクリック・押したままの Enter・ふるえる指の2度押し）では、「する」も「やめる」も動かさない
 */
import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Ja, P } from './Kit.tsx';

/** 出してから、押しても動かさない時間（ミリ秒） */
export const SURE_WAIT = 600;

/** この押しを受けるか。detail は、つづけて押した何回めか（キーボードなら 0）、ms は、出してからの時間 */
export const surePress = (detail: number, ms: number): boolean => detail < 2 && ms >= SURE_WAIT;

export interface SureProps {
  /** 何が起きるか（1行）と、もとに戻せないこと */
  line: string;
  /** 「する」のほうのことば */
  yes: string;
  /** 確かめの名前（読み上げ） */
  label: string;
  onYes: () => void;
  onNo: () => void;
  /** もとのボタンの id：やめたとき（stay なら「する」のあとも）フォーカスをもどす */
  back: string;
  stay?: boolean;
  /** 左に1行、右はしにボタンの列（kit.css の .k-two）で置く。無ければ、1行の下にボタンを並べる */
  two?: string;
  children?: ReactNode;
}

export function Sure({ line, yes, label, onYes, onNo, back, stay = false, two, children }: SureProps) {
  const id = useId();
  const no = useRef<HTMLButtonElement>(null);
  const since = useRef(0);
  const to = useRef('');
  useEffect(() => {
    since.current = performance.now();
    no.current?.focus();
    // 続きの押しは、形の変わったあとの、ちがう所に落ちる。そこで「やめる」のフォーカスを取られたり、字がえらばれたりしないように
    const hold = (e: globalThis.MouseEvent): void => {
      if (!surePress(0, performance.now() - since.current)) e.preventDefault();
    };
    window.addEventListener('mousedown', hold, true);
    return () => {
      window.removeEventListener('mousedown', hold, true);
      // もとのボタンは、もう描いてある
      if (document.activeElement === document.body) document.getElementById(to.current)?.focus();
    };
  }, []);
  const press = (fn: () => void, home: string) => (e: MouseEvent) => {
    if (!surePress(e.detail, performance.now() - since.current)) return;
    to.current = home;
    fn();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      to.current = back;
      onNo();
    } else if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  };
  return (
    <div className={two === undefined ? 'k-sure' : `k-sure k-two ${two}`} role="group" aria-label={label} onKeyDown={onKeyDown}>
      <div>
        <P className="k-text ja" id={id}>
          <b>
            <Ja text={line} />
          </b>
        </P>
        {children}
      </div>
      <div className={two === undefined ? 'k-acts' : 'k-two-b'}>
        <button className="btn" type="button" aria-describedby={id} onClick={press(onYes, stay ? back : '')}>
          {yes}
        </button>
        <button className="btn btn-ghost" type="button" aria-describedby={id} ref={no} onClick={press(onNo, back)}>
          やめる
        </button>
      </div>
    </div>
  );
}
