/**
 * ほかの画面に置く、ウォッチの入口（「ウォッチする」「締切をウォッチ」「この分野の補助金を待ち受ける」）と、
 * 政策の動きとウォッチの両方で使う「まだ決まっていないこと」の一覧。
 * ウォッチがこのブラウザーに保存できていない（state/store.ts の unsaved）あいだ、保存されている中身とちがうもの（このタブの中だけのもの）は、
 * 入口そのものがそう言う（「ウォッチ中（このタブだけ）」と、並びの最後の1行・「ファイルに保存」）。どれも store から決める
 * （押したかどうかではないので、閉じて開き直しても、画面を離れてもどっても同じ）。「ウォッチ中」とだけ言って、閉じたら消えることを隠さない。
 * ほかのタブで中身が変わっていて、押した操作をしなかったときも、並びの最後に1行（components/Unsaved.tsx の StaleLine）。
 */
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BASIS, canonicalKey, nearCondition, type Condition } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import type { Matter, ThemeId } from '../types.ts';
import { Ic } from './Icons.tsx';
import { Ja, P } from './Kit.tsx';
import { SaveNote, StaleLine, useStale } from './Unsaved.tsx';
import { AiTag } from './UpdateBits.tsx';

/**
 * ウォッチが保存できていないあいだ、案件・締切・待ち受けの「している・していない」が、このブラウザーに保存されている中身とちがうか
 * （ちがえば、このタブの中だけのこと。タブを閉じると、保存されている中身にもどる）。保存できていれば、どれも false。
 * cond の same は、同じ待ち受けの見分け方（lib/watch.ts の nearCondition・namedCondition）
 */
export function useWatchKept(): { matter: (id: string) => boolean; deadline: (key: string) => boolean; cond: (c: Condition, same?: typeof nearCondition) => boolean } {
  const { store, model } = useApp();
  const st = useUi();
  const stored = st.unsaved.includes('watch') ? store.storedWatch() : null;
  const index = model.watchIndex;
  return {
    matter: id => !!stored && st.watch.matters.some(m => m.id === id) !== stored.matters.some(m => m.id === id),
    deadline: key => {
      if (!stored) return false;
      const k = canonicalKey(index, key);
      return store.isDeadlineWatched(key) !== stored.deadlines.some(d => canonicalKey(index, d.key) === k);
    },
    cond: (c, same = nearCondition) => !!stored && !!same(st.watch.conds, c) !== !!same(stored.conds, c)
  };
}

/** 「ウォッチ中」の言い方。このブラウザーに保存できていなければ、このタブの中だけのことだと言う（せまい列でも、かっこの中では折れない） */
export const watchingLabel = (off: boolean, word = 'ウォッチ中'): ReactNode =>
  off ? (
    <span>
      {word}
      <span className="nb">（このタブだけ）</span>
    </span>
  ) : (
    word
  );

/** ボタンの並び（WatchActs）の中にあるとき：知らせの1行の id と、操作を包む関数（しなかった操作を、並びで見分ける） */
const RowCtx = createContext<{ noteId: string; act: (fn: () => unknown) => void } | null>(null);

/**
 * ウォッチの入口が並ぶボタンの並び（政策の動きの「ウォッチする」「締切をウォッチ」など）。
 * いくつ押しても、知らせは並びの最後に1つだけ：保存できていない1行と「ファイルに保存」、しなかった操作の1行。
 * matter・deadline は、並びの中の入口が指すもの（このタブの中だけのものがあるかを、ここで見る）
 */
export function WatchActs({ className, matter, deadline, children }: { className: string; matter?: string; deadline?: string; children: ReactNode }) {
  const kept = useWatchKept();
  const stale = useStale();
  const noteId = useId();
  const off = (matter !== undefined && kept.matter(matter)) || (deadline !== undefined && kept.deadline(deadline));
  return (
    <div className={className}>
      <RowCtx.Provider value={{ noteId, act: stale.act }}>{children}</RowCtx.Provider>
      {off && <SaveNote keys={['watch']} what="ウォッチの変更" id={noteId} inRow />}
      <StaleLine on={stale.line} n={stale.n} className="keep-in" />
    </div>
  );
}

/**
 * 1つの入口の、知らせの出し方。並び（WatchActs）の中なら、並びが出す。並びの外なら、入口のすぐあとに出す（ボタンの並びの最後の行に、幅いっぱい）。
 * 制度の「次の回を待つ」（components/ProgramAct.tsx）も使う
 */
export function useEntry(kept: boolean): { act: (fn: () => unknown) => void; describedBy: string | undefined; notes: ReactNode } {
  const row = useContext(RowCtx);
  const own = useStale();
  const ownId = useId();
  if (row) return { act: row.act, describedBy: kept ? row.noteId : undefined, notes: null };
  return {
    act: own.act,
    describedBy: kept ? ownId : undefined,
    notes: (
      <>
        {kept && <SaveNote keys={['watch']} what="ウォッチの変更" id={ownId} inRow />}
        <StaleLine on={own.line} n={own.n} className="keep-in" />
      </>
    )
  };
}

/**
 * 「ウォッチする／ウォッチ中」。id は案件のID（動きのIDなら、それが属する案件に読みかえてから渡す）。
 * of は、行の名前（いくつもの行を同時に開ける所で、読み上げで、どの行のボタンかが分かるように）
 */
export function WatchButton({ id, of }: { id: string; of?: string | undefined }) {
  const { store } = useApp();
  const st = useUi();
  const kept = useWatchKept().matter(id);
  const { act, describedBy, notes } = useEntry(kept);
  const on = st.watch.matters.some(m => m.id === id);
  return (
    <>
      <button className="tog" type="button" aria-pressed={on} aria-describedby={describedBy} onClick={() => act(() => store.toggleMatter(id))}>
        <Ic name={on ? 'check' : 'plus'} />
        {on ? watchingLabel(kept) : 'ウォッチする'}
        {of && <span className="sr">：{of}</span>}
      </button>
      {notes}
    </>
  );
}

/**
 * 「締切をウォッチ／ウォッチ中」。dkey は jg:… / up:… / prog:…。
 * name は、行の名前の要素のID（読み上げで、どの補助金・制度のボタンかが分かるように、説明に添える）。of は、行の名前そのもの。
 * word は、していないときの言い方（ウォッチできるものが締切だけの、制度をさがすの行では「ウォッチする」）
 */
export function DeadlineButton({ dkey, name, of, word = '締切をウォッチ' }: { dkey: string; name?: string; of?: string | undefined; word?: string }) {
  const { store } = useApp();
  const st = useUi();
  const kept = useWatchKept().deadline(dkey);
  const { act, describedBy, notes } = useEntry(kept);
  // st を読むのは、ウォッチが変わったときに描き直すため
  const on = st.watch.deadlines.length > 0 && store.isDeadlineWatched(dkey);
  const desc = [name, describedBy].filter(Boolean).join(' ') || undefined;
  return (
    <>
      <button className="tog" type="button" aria-pressed={on} aria-describedby={desc} onClick={() => act(() => store.toggleDeadline(dkey))}>
        <Ic name={on ? 'check' : 'plus'} />
        {on ? watchingLabel(kept) : word}
        {of && <span className="sr">：{of}</span>}
      </button>
      {notes}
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
  const noteId = useId();
  const cond: Condition = { id, q: `${name}の補助金`, kind: ['補助金・助成金'], words: [], aud: [], theme: [theme], area: [] };
  const saved = nearCondition(st.watch.conds, cond);
  // 保存できていないあいだ、この待ち受けの「している・していない」が、保存されている中身とちがう（このタブの中だけ）
  const off = useWatchKept().cond(cond);
  // 押したボタンは確認の文にかわるので、フォーカスを「ウォッチで見る」に移す
  useEffect(() => {
    if (!focusLink || !saved) return;
    linkRef.current?.focus();
    setFocusLink(false);
  }, [focusLink, saved]);
  if (saved) {
    return (
      <>
        {/* 保存できていなければ、確かめた印のかわりに点（「保存できていません」の印と同じ）。このタブの中だけのことだと言う */}
        <p className="w-stand">
          {off ? <i className="keep-dot" aria-hidden="true" /> : <Ic name="check" />}
          <span>
            {off ? `「${saved.q}」を待ち受けています（このタブだけ）。` : `「${saved.q}」を待ち受けています。`}
            <button className="lnk" type="button" ref={linkRef} aria-describedby={off ? noteId : undefined} onClick={() => store.showWatch('ws-' + saved.id)}>
              ウォッチで見る
            </button>
          </span>
        </p>
        {off && <SaveNote keys={['watch']} what="この待ち受け" id={noteId} />}
      </>
    );
  }
  return (
    <div>
      <button
        className="tog"
        type="button"
        aria-describedby={off ? `thn-${theme} ${noteId}` : `thn-${theme}`}
        onClick={() => {
          store.addCondition(cond);
          setFocusLink(true);
        }}
      >
        <Ic name="plus" />
        この分野の補助金を待ち受ける
      </button>
      <P className="k-hint" id={`thn-${theme}`}>
        {THEME_SCOPE_NOTE}
      </P>
      {/* ほかの画面で外したのに、保存できていない（タブを閉じると、待ち受けにもどる） */}
      {off && <SaveNote keys={['watch']} what="この待ち受けの変更" id={noteId} />}
    </div>
  );
}

/**
 * まだ決まっていないこと（根拠と、発表の中の元の言葉）。AIが整理した点には、段階の線の札と同じ「AIが整理」の札（AiTag）を、点の名前のすぐあとに。
 * 札は、札の説明（「このサイトについて」）へのリンク
 */
export function OpenPoints({ m }: { m: Matter }) {
  if (!m.open) return <P className="k-hint">この案件の未定の点は、まだ整理されていません。</P>;
  if (!m.open.length) return <P className="k-hint">この案件で、未定とされている点はありません。</P>;
  return (
    <ul className="wo">
      {m.open.map((o, i) => (
        <li key={i}>
          <span className="wo-q">
            <b>
              <Ja text={o.q} />
            </b>
            {o.by === 'ai' && <AiTag arranged link />}
          </span>
          <span className="wo-b">
            <span className={`basis ${o.basis}`}>{BASIS[o.basis]}</span>
            {o.quote && (
              <span>
                <Ja text={`「${o.quote}」`} />
              </span>
            )}
          </span>
          <span className="wo-d">
            <Ja text={`分かる時期の目安：${o.due || 'まだ示されていません'}`} />
          </span>
        </li>
      ))}
    </ul>
  );
}
