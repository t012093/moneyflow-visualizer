/**
 * 画面全体の受け皿。上のナビ・本文・「AIに聞く」・下のタブのどこかを描くところや、起動のときの組み立てで思わぬ問題が起きたとき
 * （このブラウザーに保存した値や、読み込んだファイルが原因のときも）、何も出ない白い画面にしない。
 * サイトの名前と1文、出口を出す：読み込み直す／保存した設定を使わずに始める（消す前に、まだ読めるなら、ファイルに保存できる）。
 * 本文だけの問題は、本文の受け皿（components/ViewBoundary.tsx）が受けて、ナビは残す。
 * 原因は、React が開発者向けの表示（コンソール）に書く。
 */
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SITE_NAME, SITE_TAG } from '../content.ts';
import { backupFromSaved, type BackupData } from '../lib/backup.ts';
import { storage } from '../lib/storage.ts';
import { wipeSiteKeys } from '../lib/wipe.ts';
import '../styles/keep.css';
import { Seal } from './Icons.tsx';
import { saveBackupFile } from './saveFile.ts';

interface Props {
  children: ReactNode;
  /** 起動のときの組み立てで止まった（data/model.ts・state/store.ts）。描く前なので、ここから受け皿を出す */
  failed?: boolean;
}

interface State {
  failed: boolean;
}

export class ShellBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed || this.props.failed ? <ShellFailed /> : this.props.children;
  }
}

/** このサイトが保存したもの（yukue.）があるか。保存を読めない環境なら false */
function hasSaved(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith('yukue.')) return true;
  } catch {
    return false;
  }
  return false;
}

/** 消す前の控え。まだ読めるときだけ（読めない・何も無いときは null） */
function savedBackup(): BackupData | null {
  try {
    const raw = (k: 'profile' | 'apps' | 'watch'): string | null => {
      const r = storage.read(k);
      return r.ok ? r.raw : null;
    };
    return backupFromSaved({ profile: raw('profile'), apps: raw('apps'), watch: raw('watch') }, new Date());
  } catch {
    return null;
  }
}

function ShellFailed() {
  const saved = useMemo(hasSaved, []);
  /** 消す前の控え。「使わずに始める」を押したときに作る（そのときに読めるなら、ファイルに保存できる） */
  const [backup, setBackup] = useState<BackupData | null>(null);
  const [arm, setArm] = useState(false);
  const [msg, setMsg] = useState('');
  const firstRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  /** 「やめる」で閉じたか（閉じたら、フォーカスを「保存した設定を使わずに始める」に戻す） */
  const back = useRef(false);

  // 「使わずに始める」を開いたら、その中の最初のボタンにフォーカスを移す。「やめる」で閉じたら、開いたボタンに戻す
  useEffect(() => {
    if (arm) firstRef.current?.focus();
    else if (back.current) {
      back.current = false;
      startRef.current?.focus();
    }
  }, [arm]);

  const save = (): void => {
    const name = backup ? saveBackupFile(backup, new Date()) : null;
    setMsg(name ? `ファイルに保存しました（${name}）。` : 'ファイルに保存できませんでした。');
  };
  const start = (): void => {
    wipeSiteKeys();
    try {
      history.replaceState(null, '', '#home');
    } catch {
      /* 変えられなければ、いまのアドレスのまま */
    }
    window.location.reload();
  };

  return (
    <>
      <header className="hdr">
        <div className="hdr-in">
          {/* サイトの名前は、どの幅でも出す（keep.css。ふだんのナビは、狭い幅で名前をしまう） */}
          <span className="brand shell-failed-brand">
            <Seal />
            <span className="brand-name">{SITE_NAME}</span>
            {SITE_TAG && <span className="brand-tag">{SITE_TAG}</span>}
          </span>
        </div>
      </header>
      <div className="shell" id="shell">
        <main className="main" id="main">
          <section className="view" id="v-broken" data-view="broken">
            <div className="state shell-failed" role="alert">
              <h1>ページを表示できませんでした</h1>
              <p>{saved ? '読み込み直しても直らないときは、このブラウザーに保存した設定を使わずに始められます。' : '少し待ってから、読み込み直してください。'}</p>
              <div className="state-act">
                <button className="btn btn-solid" type="button" onClick={() => window.location.reload()}>
                  読み込み直す
                </button>
                {saved && !arm && (
                  <button
                    className="btn btn-ghost"
                    type="button"
                    ref={startRef}
                    onClick={() => {
                      setBackup(savedBackup());
                      setArm(true);
                    }}
                  >
                    保存した設定を使わずに始める
                  </button>
                )}
              </div>
              {arm && (
                <div className="shell-failed-arm" role="group" aria-label="保存した設定を使わずに始める">
                  <p>{backup ? '設定・ウォッチ・申請の準備の記録を、このブラウザーから消して始めます。消す前に、ファイルに保存できます。' : '設定・ウォッチ・申請の準備の記録を、このブラウザーから消して始めます。'}</p>
                  <div className="state-act">
                    {backup && (
                      <button className="btn btn-ghost" type="button" ref={firstRef} onClick={save}>
                        ファイルに保存
                      </button>
                    )}
                    <button className="btn btn-ghost shell-failed-go" type="button" ref={backup ? undefined : firstRef} onClick={start}>
                      消して始める
                    </button>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      onClick={() => {
                        back.current = true;
                        setArm(false);
                      }}
                    >
                      やめる
                    </button>
                  </div>
                  <p className="shell-failed-msg" role="status">
                    {msg}
                  </p>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>
    </>
  );
}
