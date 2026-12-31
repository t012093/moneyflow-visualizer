/**
 * マイページの「記録の保存」：ファイルに保存・ファイルから読み込む・すべて消す・ウォッチをすべて消す。
 * アカウントが無いので、設定・ウォッチ・申請の準備の記録は、このブラウザーの中（localStorage）にだけある。
 * ファイルの中身は、置きかえる前に見せる。消す前は、何が消えるかを言って確かめる（Sure.tsx。もとに戻せないので）
 */
import { useRef, useState, type ChangeEvent } from 'react';
import { AI_PROFILE_SWITCH, KIND } from '../../content.ts';
import { apiBase } from '../../lib/api.ts';
import { BACKUP_MAX_BYTES, backupSummary, readBackup, type BackupData } from '../../lib/backup.ts';
import { dateTimeText } from '../../lib/dates.ts';
import { hasWatches } from '../../lib/watch.ts';
import { WIPE_NOTE, wipeSiteKeys } from '../../lib/wipe.ts';
import { useApp, useUi } from '../../state/context.ts';
import { P, Section } from '../Kit.tsx';
import { saveBackupFile } from '../saveFile.ts';
import { Sure } from '../Sure.tsx';
import { StaleLine, unsavedNames, useStale } from '../Unsaved.tsx';

type Loaded = { ok: true; data: BackupData; summary: string; savedAt: string } | { ok: false; message: string };
type Arm = 'all' | 'watch' | null;

/** 選んだファイルを読む。読めなければ、そのわけ */
async function readFile(f: File, now: Date): Promise<Loaded> {
  if (f.size > BACKUP_MAX_BYTES) return { ok: false, message: 'ファイルが大きすぎます。ゆくえで保存したファイルをえらんでください。' };
  let text = '';
  try {
    text = await f.text();
  } catch {
    return { ok: false, message: 'ファイルを読めませんでした。' };
  }
  const r = readBackup(text, now);
  return r.ok ? { ok: true, data: r.data, savedAt: r.savedAt, summary: backupSummary(r.data, k => KIND[k]) } : r;
}

/** 読み込むファイルの中身と、置きかえるかどうか */
function Preview({ loaded, aiGoesOff, onApply, onCancel }: { loaded: Extract<Loaded, { ok: true }>; aiGoesOff: boolean; onApply: () => void; onCancel: () => void }) {
  const { today } = useUi();
  const at = loaded.savedAt && dateTimeText(loaded.savedAt, today);
  return (
    <div className="k-two me-load" role="group" aria-label="読み込むファイルの中身">
      <div>
        <p className="k-text">
          <b>このファイルの中身：</b>
          {loaded.summary}
          {at && ` ・ ${at}に保存`}
        </p>
        <p className="k-text">{`置きかえると、いまの設定・ウォッチ・申請の準備の記録は、このファイルの内容になります。${aiGoesOff ? `「${AI_PROFILE_SWITCH}」は、オフになります（このブラウザーで、またオンにできます）。` : ''}`}</p>
      </div>
      <div className="k-two-b">
        <button className="btn" type="button" onClick={onApply}>
          この内容で置きかえる
        </button>
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  );
}

/** 消す前に言うこと */
const SURE = {
  all: '設定・ウォッチ・申請の準備の記録を、すべて消します。もとに戻せません。',
  watch: 'ウォッチを、すべて消します。もとに戻せません。'
} as const;
const wipeId = (k: NonNullable<Arm>): string => `me-wipe-${k}`;

/** onReset：記録を丸ごと入れかえた・消したとき（「やめる」のあとの「もどす」を、片づける） */
export function SaveSection({ onReset }: { onReset: () => void }) {
  const { store, chat } = useApp();
  const st = useUi();
  const stale = useStale();
  const fileRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const [msg, setMsg] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [arm, setArm] = useState<Arm>(null);
  /** このブラウザーに保存できていないものがあるか（あれば、ファイルに保存をすすめる） */
  const unsaved = st.unsaved.length > 0;
  /** 読み込むと「設定の要約をAIに送る」がオフになるか（このブラウザーでオンにしていて、切りかえを出す作りのときだけ言う） */
  const aiGoesOff = !!apiBase() && st.pf.sendToAi;
  const watching = hasWatches(st.watch) || st.watch.follow.length > 0;

  /** 結果を1行で言う。押したボタンが消える操作のあとは、フォーカスもその1行へ */
  const tell = (text: string): void => {
    setMsg(text);
    requestAnimationFrame(() => statusRef.current?.focus());
  };

  const save = (): void => {
    setArm(null);
    const name = saveBackupFile({ profile: st.pf, apps: st.apps, watch: st.watch }, store.now());
    setMsg(name ? `ファイルに保存しました（${name}）。` : 'ファイルに保存できませんでした。');
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    setArm(null);
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const r = await readFile(f, store.now());
    setMsg('');
    setLoaded(r);
  };

  const apply = (): void => {
    if (!loaded?.ok) return;
    // 保存して、読み込み直さずに、画面の設定・ウォッチ・申請の準備の記録を置きかえる。保存に届かなければ、何も変えない
    if (!store.restore({ pf: loaded.data.profile, apps: loaded.data.apps, watch: loaded.data.watch })) {
      setLoaded({ ok: false, message: 'このブラウザーに保存できませんでした（保存を止める設定か、空きがないのかもしれません）。何も変えていません。' });
      return;
    }
    setLoaded(null);
    onReset();
    // ファイルは「設定の要約をAIに送る」をオンにしない（lib/backup.ts）。このブラウザーでオンにしていたら、オフになったことを言う
    tell(`ファイルから読み込みました。設定・ウォッチ・申請の準備の記録を置きかえました。${aiGoesOff ? `「${AI_PROFILE_SWITCH}」は、オフになりました。` : ''}`);
  };

  /** 消す前の確かめを出す */
  const askWipe = (k: NonNullable<Arm>): void => {
    setArm(k);
    setMsg('');
  };

  const wipeAll = (): void => {
    setArm(null);
    setLoaded(null);
    // 「AIに聞く」のやりとりを先に（答えの文に設定が残っている。待っている答えが、消したあとのウォッチを書きかえることもない）
    chat.reset();
    store.wipe();
    store.clearWatch();
    // このサイトが保存したものを、残さず消す（「AIに聞く」を開いていたか、前の版が残したものも）
    wipeSiteKeys();
    onReset();
    tell('すべて消しました。「AIに聞く」のやりとりも消しました。このサイトがこのブラウザーに保存したものは、もうありません。');
  };

  const wipeWatch = (): void => {
    setArm(null);
    stale.act(() => store.clearWatch());
    if (!store.getState().stale) tell('ウォッチを、すべて消しました。');
  };

  return (
    <Section id="me-keep" title="記録の保存">
      <div className="k-two">
        <div>
          {unsaved ? (
            <p className="k-text">
              <b>{`いまは、このブラウザーに保存できていません（${unsavedNames(st.unsaved)}）。`}</b>
              このタブをとじると消えるので、ファイルに保存してください。
            </p>
          ) : (
            <P className="k-text ja">
              設定・ウォッチ・申請の準備の記録は、このブラウザーの中にだけあります。
              <br />
              ほかの端末へ移すときは、ファイルに保存して、移した先で読み込みます。
            </P>
          )}
        </div>
        <div className="k-two-b">
          <button className={unsaved ? 'btn' : 'btn btn-ghost'} type="button" onClick={save}>
            ファイルに保存
          </button>
          <button className="btn btn-ghost" type="button" ref={pickRef} onClick={() => fileRef.current?.click()}>
            ファイルから読み込む
          </button>
          <input className="me-file" type="file" accept="application/json,.json" ref={fileRef} tabIndex={-1} aria-hidden="true" onChange={e => void pick(e)} />
        </div>
      </div>
      {loaded &&
        (loaded.ok ? (
          <Preview
            loaded={loaded}
            aiGoesOff={aiGoesOff}
            onApply={apply}
            onCancel={() => {
              setLoaded(null);
              pickRef.current?.focus();
            }}
          />
        ) : (
          <p className="k-msg me-load" role="alert">
            {loaded.message}
          </p>
        ))}
      <p className="k-msg me-msg" role="status" ref={statusRef} tabIndex={-1}>
        {msg}
      </p>
      {arm ? (
        <Sure key={arm} two="me-wipe" label="消す前の確認" line={SURE[arm]} yes="すべて消す" back={wipeId(arm)} stay={arm === 'watch'} onYes={arm === 'all' ? wipeAll : wipeWatch} onNo={() => setArm(null)}>
          {arm === 'all' && <P className="k-hint ja">{`消えるもの：${WIPE_NOTE}`}</P>}
        </Sure>
      ) : (
        <div className="k-two me-wipe">
          <P className="k-hint ja" id="me-wipe-what">{`すべて消すと消えるもの：${WIPE_NOTE}`}</P>
          <div className="k-two-b">
            <button className="lnk" id={wipeId('all')} type="button" aria-describedby="me-wipe-what" onClick={() => askWipe('all')}>
              すべて消す
            </button>
            {watching && (
              <button className="lnk" id={wipeId('watch')} type="button" onClick={() => askWipe('watch')}>
                ウォッチをすべて消す
              </button>
            )}
          </div>
        </div>
      )}
      <StaleLine on={stale.line} n={stale.n} className="keep-at" />
    </Section>
  );
}
