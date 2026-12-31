/**
 * 条件つきの一覧の、さがす欄と件数の読み上げ（事業と支出先・政策の動きで同じ決まり）。
 * さがす欄：日本語の変換中の文字では絞り込まない。件数：打ち終わって落ち着いてから、1回だけ短く読み上げる
 */
import { useEffect, useRef, useState, type ChangeEvent, type CompositionEvent } from 'react';
import { say } from './viewFocus.ts';

/**
 * さがす欄の文字。日本語の変換中（まだ決まっていない文字）は欄にだけ出し、絞り込み・アドレス・読み上げには使わない
 * （変換の途中の「こそだて」で0件にならない）。決まった文字（変換を終えた・ふつうに打った）は、すぐアドレスに書く（write。履歴は積まない）。
 * アドレスがほかの所から変わったら（「戻る」・条件を消す・タブ）、欄もそれに合わせる（さがす画面の箱と同じ）
 */
export function useTypedWords(q: string, write: (q: string) => void) {
  const [text, setText] = useState(q);
  /** アドレスに書いた（または、アドレスから読んだ）ことば */
  const written = useRef(q);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setText(q);
  }, [q]);
  const commit = (v: string): void => {
    if (v === written.current) return;
    written.current = v;
    write(v);
  };
  return {
    value: text,
    onChange: (e: ChangeEvent<HTMLInputElement>): void => {
      setText(e.target.value);
      if (!(e.nativeEvent as InputEvent).isComposing) commit(e.target.value);
    },
    onCompositionEnd: (e: CompositionEvent<HTMLInputElement>): void => commit(e.currentTarget.value)
  };
}

/** 打ち終わってから、読み上げるまで（さがす画面と同じ長さ） */
const SAY_DELAY = 900;

/**
 * 条件が変わって一覧が落ち着いたら、件数だけを短く読み上げる（「12事業」）。打っている間は待ち、打ち終わってから1回。
 * 画面を出したとき（読み込めて最初に件数が出たとき）は読まない（画面の名前を読み上げるので）。text が空のあいだは読み込み中。
 * null は0件：0件の知らせ（components/States.tsx の NoResults）が、何で絞ったかを言う文で読むので、ここでは読まない（2回言わない）
 */
export function useSayCount(arg: string, text: string | null): void {
  /** 前に見た条件と件数。同じものでは読まない：開発用の StrictMode（src/main.tsx）は、画面を出したときの effect を2回動かすので、2回目を「条件が変わった」と読みちがえない */
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (text === '') return;
    const now = `${arg}\n${text}`;
    const before = seen.current;
    seen.current = now;
    if (before === null || before === now || text === null) return;
    const t = window.setTimeout(() => say(text), SAY_DELAY);
    return () => window.clearTimeout(t);
  }, [arg, text]);
}
