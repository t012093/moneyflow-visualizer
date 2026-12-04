/**
 * このブラウザーに保存できていないこと（state/store.ts の unsaved：保存を止める設定・空きがない）を伝えるもの。
 * ・UnsavedMark：画面の左下の小さな印「保存できていません」。保存できていないものがあるあいだ、どの画面にも出す。押すと、何が保存できていないかと「ファイルに保存」。
 * ・SaveNote：操作したところ（設定・ウォッチ・申請の準備、「ウォッチする」などのボタンのすぐあと）に出す1行と「ファイルに保存」。
 * ・SaveFileAct：「AIに聞く」の答えの下に出す「ファイルに保存」（答えの文が、保存できなかったことを言う）。
 * どちらも「保存しました」とは言わない。作業を残す道は、ファイルに保存すること（マイページの「ファイルから読み込む」で戻せる）。
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useApp, useUi } from '../state/context.ts';
import { SAVE_KEYS, type SaveKey } from '../state/store.ts';
import '../styles/keep.css';
import { Ic } from './Icons.tsx';
import { saveBackupFile } from './saveFile.ts';

/** 保存するものの呼び名（マイページの「すべて消すと消えるもの」と同じ言い方） */
export const SAVE_NAME: Record<SaveKey, string> = { profile: '設定', watch: 'ウォッチ', apps: '申請の準備の記録' };

/** 保存できていないものの呼び名を、決まった順に「・」でつなぐ */
export const unsavedNames = (unsaved: readonly SaveKey[]): string =>
  SAVE_KEYS.filter(k => unsaved.includes(k))
    .map(k => SAVE_NAME[k])
    .join('・');

/** いまの設定・ウォッチ・申請の準備の記録を、ファイルに保存する。結果の1行（msg）も返す */
export function useSaveFile(): { save: () => void; msg: string } {
  const { store } = useApp();
  const [msg, setMsg] = useState('');
  const save = (): void => {
    const st = store.getState();
    const name = saveBackupFile({ profile: st.pf, apps: st.apps, watch: st.watch }, store.now());
    setMsg(name ? `ファイルに保存しました（${name}）。マイページの「ファイルから読み込む」で戻せます。` : 'ファイルに保存できませんでした。');
  };
  return { save, msg };
}

/**
 * 画面の左下の小さな印。保存できていないものがあるあいだだけ出す。押すと、わけと「ファイルに保存」を開く。
 * 開く中身は、文書の順では印のあと（キーボードで印から次へ進むと、すぐ「ファイルに保存」）。見た目は印の上に開く（keep.css）
 */
export function UnsavedMark() {
  const st = useUi();
  const { save, msg } = useSaveFile();
  const [open, setOpen] = useState(false);
  const id = useId();
  const markRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  /** 開いたときに、中の「ファイルに保存」へフォーカスを移すか（印を押して開いたときだけ） */
  const focusIn = useRef(false);
  const on = st.unsaved.length > 0;
  const names = unsavedNames(st.unsaved);

  // 保存に届いた・ほかのタブで消したなどで印が消えたら、開いていたのも閉じる
  useEffect(() => {
    if (!on) setOpen(false);
  }, [on]);

  // 開いたら、中の「ファイルに保存」へフォーカスを移す（わけは、そのボタンの説明として読み上げる）
  useEffect(() => {
    if (!open || !focusIn.current) return;
    focusIn.current = false;
    saveRef.current?.focus();
  }, [open]);

  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    setOpen(false);
    markRef.current?.focus();
  };

  return (
    <>
      {/* 読み上げ：保存できなくなったときに1回 */}
      <p className="sr" role="status">
        {on ? `${names}を、このブラウザーに保存できませんでした。` : ''}
      </p>
      {on && (
        <div className="keep" onKeyDown={onKey}>
          <button
            className="keep-mark"
            type="button"
            ref={markRef}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => {
              focusIn.current = !open;
              setOpen(!open);
            }}
          >
            <i className="keep-dot" aria-hidden="true" />
            保存できていません
            <Ic name="chev" />
          </button>
          <div className="keep-pane" id={id} hidden={!open}>
            <p className="keep-pane-h">{`保存できていないもの：${names}`}</p>
            <p id={id + '-why'}>このブラウザーに保存できませんでした。保存を止める設定か、空きがないのかもしれません。このタブを閉じると消えます。</p>
            <div className="keep-act">
              <button className="btn btn-solid" type="button" ref={saveRef} aria-describedby={id + '-why'} onClick={save}>
                <Ic name="note" />
                ファイルに保存
              </button>
            </div>
            <p className="keep-msg" role="status">
              {msg}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * 操作したところに出す1行。keys のどれかが保存できていないときだけ出す。
 * what は、その場所で保存するものの呼び名（「この設定」「ウォッチ」「この準備の記録」「ウォッチの変更」）。
 * 1つの場所で、いくつかのものを保存するとき（制度をさがす：設定とウォッチ）は what を渡さず、保存できていないものの呼び名を並べる。
 * id は文の要素に付ける（押したボタンの aria-describedby から指す）。inRow は、ボタンの並び（折り返す横並び）の中に置くとき：
 * 並びの最後の行に、幅いっぱいで出す（文書の順は、押したボタンのすぐあと）
 */
export function SaveNote({ keys, what, id, inRow = false }: { keys: readonly SaveKey[]; what?: string; id?: string; inRow?: boolean }) {
  const st = useUi();
  const { save, msg } = useSaveFile();
  const off = keys.filter(k => st.unsaved.includes(k));
  if (!off.length) return null;
  return (
    <div className={inRow ? 'keep-note keep-in' : 'keep-note'}>
      <p className="keep-note-t">
        <i className="keep-dot" aria-hidden="true" />
        <span id={id}>{`${what ?? unsavedNames(off)}は、このブラウザーに保存できていません。このタブを閉じると消えます。`}</span>
      </p>
      <button className="btn btn-ghost" type="button" onClick={save}>
        <Ic name="note" />
        ファイルに保存
      </button>
      <p className="keep-msg" role="status">
        {msg}
      </p>
    </div>
  );
}

/**
 * 「AIに聞く」の答えの下の「ファイルに保存」。答えでウォッチに足したのに、このブラウザーに保存できなかったとき
 * （答えの文が、そう言う：chat/watch.ts）。あとで保存に届いたら、出さない
 */
export function SaveFileAct({ keys }: { keys: readonly SaveKey[] }) {
  const st = useUi();
  const { save, msg } = useSaveFile();
  if (!keys.some(k => st.unsaved.includes(k))) return null;
  return (
    <div className="ch-acts keep-chat">
      <button className="act" type="button" onClick={save}>
        <i className="keep-dot" aria-hidden="true" />
        ファイルに保存
      </button>
      <p className="keep-msg" role="status">
        {msg}
      </p>
    </div>
  );
}
