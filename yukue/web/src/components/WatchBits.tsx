/**
 * ほかの画面に置く、ウォッチの入口（「ウォッチする」「締切をウォッチ」「この分野の補助金を待ち受ける」）と、
 * 政策の動きとウォッチの両方で使う「まだ決まっていないこと」の一覧。
 * 押したのに、ウォッチがこのブラウザーに保存できなかったとき（state/store.ts の unsaved）は、押したボタンそのものがそう言う
 * （「ウォッチ中（このタブだけ）」と、すぐあとの1行・「ファイルに保存」）。「ウォッチ中」とだけ言って、閉じたら消えることを隠さない。
 */
import { useEffect, useId, useRef, useState } from 'react';
import { BASIS, nearCondition, type Condition } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import type { Matter, ThemeId } from '../types.ts';
import { Ic } from './Icons.tsx';
import { SaveNote } from './Unsaved.tsx';

/**
 * 押したあと、ウォッチがこのブラウザーに保存できていないか。押したボタンだけが言う（同じ画面のほかのボタンは、ふだんどおり）。
 * 保存に届けば（もう一度書けた・ほかのタブで消した）、言わなくなる
 */
function useWatchKept(): { off: boolean; acted: () => void; noteId: string } {
  const st = useUi();
  const [pressed, setPressed] = useState(false);
  const noteId = useId();
  return { off: pressed && st.unsaved.includes('watch'), acted: () => setPressed(true), noteId };
}

/** 「ウォッチ中」の言い方。このブラウザーに保存できていなければ、このタブの中だけのことだと言う */
export const watchingLabel = (off: boolean): string => (off ? 'ウォッチ中（このタブだけ）' : 'ウォッチ中');

/** 「ウォッチする／ウォッチ中」。id は案件のID（動きのIDなら、それが属する案件に読みかえてから渡す） */
export function WatchButton({ id }: { id: string }) {
  const { store } = useApp();
  const st = useUi();
  const { off, acted, noteId } = useWatchKept();
  const on = st.watch.matters.some(m => m.id === id);
  return (
    <>
      <button
        className="btn btn-ghost"
        type="button"
        aria-pressed={on}
        aria-describedby={off ? noteId : undefined}
        onClick={() => {
          store.toggleMatter(id);
          acted();
        }}
      >
        <Ic name={on ? 'check' : 'eye'} />
        {on ? watchingLabel(off) : 'ウォッチする'}
      </button>
      {off && <SaveNote keys={['watch']} what="ウォッチの変更" id={noteId} inRow />}
    </>
  );
}

/** 「締切をウォッチ／ウォッチ中」。dkey は jg:… / up:… / prog:… */
export function DeadlineButton({ dkey }: { dkey: string }) {
  const { store } = useApp();
  const st = useUi();
  const { off, acted, noteId } = useWatchKept();
  // st を読むのは、ウォッチが変わったときに描き直すため
  const on = st.watch.deadlines.length > 0 && store.isDeadlineWatched(dkey);
  return (
    <>
      <button
        className="btn btn-ghost"
        type="button"
        aria-pressed={on}
        aria-describedby={off ? noteId : undefined}
        onClick={() => {
          store.toggleDeadline(dkey);
          acted();
        }}
      >
        <Ic name={on ? 'check' : 'clock'} />
        {on ? watchingLabel(off) : '締切をウォッチ'}
      </button>
      {off && <SaveNote keys={['watch']} what="ウォッチの変更" id={noteId} inRow />}
    </>
  );
}

/** 分野で待ち受けるときの但し書き（Jグランツの補助金には分野が無い） */
export const THEME_SCOPE_NOTE = '分野の分かる制度と政策の動きからさがします。Jグランツの補助金は分野が分からないため、ふくみません。';

/** お金の流れの説明の欄：「この分野の補助金を待ち受ける」 */
export function StandThemeButton({ theme }: { theme: ThemeId }) {
  const { store, model } = useApp();
  const st = useUi();
  const id = 'th-' + theme;
  const name = model.themeName(theme);
  const linkRef = useRef<HTMLButtonElement>(null);
  const [focusLink, setFocusLink] = useState(false);
  const { off, acted, noteId } = useWatchKept();
  const cond: Condition = { id, q: `${name}の補助金`, kind: ['補助金・助成金'], words: [], aud: [], theme: [theme], area: [] };
  const saved = nearCondition(st.watch.conds, cond);
  // 押したボタンは確認の文にかわるので、フォーカスを「ウォッチで見る」に移す
  useEffect(() => {
    if (!focusLink || !saved) return;
    linkRef.current?.focus();
    setFocusLink(false);
  }, [focusLink, saved]);
  if (saved) {
    return (
      <>
        <ul className="chk">
          {/* 保存できていなければ、チェックのかわりに朱の点。このタブの中だけのことだと言う */}
          <li className={off ? undefined : 'ok'}>
            {off ? <i className="keep-dot" aria-hidden="true" /> : <Ic name="check" />}
            <span>
              {off ? `「${saved.q}」を待ち受けています（このタブだけ）。` : `「${saved.q}」を待ち受けています。`}
              <button className="lnk" type="button" ref={linkRef} aria-describedby={off ? noteId : undefined} onClick={() => store.showWatch('ws-' + saved.id)}>
                ウォッチで見る
              </button>
            </span>
          </li>
        </ul>
        {off && <SaveNote keys={['watch']} what="この待ち受け" id={noteId} />}
      </>
    );
  }
  return (
    <div>
      <button
        className="qbtn"
        type="button"
        aria-describedby={`thn-${theme}`}
        onClick={() => {
          store.addCondition(cond);
          acted();
          setFocusLink(true);
        }}
      >
        <Ic name="bell" />
        この分野の補助金を待ち受ける
      </button>
      <p className="cap" id={`thn-${theme}`}>
        {THEME_SCOPE_NOTE}
      </p>
    </div>
  );
}

/** まだ決まっていないこと（根拠と、発表の中の元の言葉） */
export function OpenPoints({ m }: { m: Matter }) {
  if (!m.open) return <p className="d-empty">この案件の未定の点は、まだ整理されていません</p>;
  if (!m.open.length) return <p className="d-empty">この案件で、未定とされている点はありません</p>;
  return (
    <ul className="wo">
      {m.open.map((o, i) => (
        <li key={i}>
          <b>{o.q}</b>
          <span className="wo-b">
            <span className={`basis ${o.basis}`}>{BASIS[o.basis]}</span>
            {o.quote && <span>{`「${o.quote}」`}</span>}
            {o.by === 'ai' && <span className="tag">AIが整理</span>}
          </span>
          <small>{`分かる時期の目安：${o.due || 'まだ示されていません'}`}</small>
        </li>
      ))}
    </ul>
  );
}
