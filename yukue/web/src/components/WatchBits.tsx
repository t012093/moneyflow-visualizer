/**
 * ほかの画面に置く、ウォッチの入口（「ウォッチする」「締切をウォッチ」「この分野の補助金を待ち受ける」）と、
 * 政策の動きとウォッチの両方で使う「まだ決まっていないこと」の一覧。
 */
import { BASIS } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import type { Matter, ThemeId } from '../types.ts';
import { Ic } from './Icons.tsx';

/** 「ウォッチする／ウォッチ中」。id は案件のID（動きのIDなら、それが属する案件に読みかえてから渡す） */
export function WatchButton({ id }: { id: string }) {
  const { store } = useApp();
  const st = useUi();
  const on = st.watch.matters.some(m => m.id === id);
  return (
    <button className="btn btn-ghost" type="button" aria-pressed={on} onClick={() => store.toggleMatter(id)}>
      <Ic name={on ? 'check' : 'eye'} />
      {on ? 'ウォッチ中' : 'ウォッチする'}
    </button>
  );
}

/** 「締切をウォッチ／ウォッチ中」。dkey は jg:… / up:… / prog:… */
export function DeadlineButton({ dkey }: { dkey: string }) {
  const { store } = useApp();
  const st = useUi();
  const on = st.watch.deadlines.some(d => d.key === dkey);
  return (
    <button className="btn btn-ghost" type="button" aria-pressed={on} onClick={() => store.toggleDeadline(dkey)}>
      <Ic name={on ? 'check' : 'clock'} />
      {on ? 'ウォッチ中' : '締切をウォッチ'}
    </button>
  );
}

/** お金の流れの説明の欄：「この分野の補助金を待ち受ける」 */
export function StandThemeButton({ theme }: { theme: ThemeId }) {
  const { store, model } = useApp();
  const st = useUi();
  const id = 'th-' + theme;
  const name = model.themeName(theme);
  if (st.watch.conds.some(c => c.id === id)) {
    return (
      <ul className="chk">
        <li className="ok">
          <Ic name="check" />
          <span>
            {`「${name}の補助金」を待ち受けています。`}
            <button className="lnk" type="button" onClick={() => store.showWatch('ws-' + id)}>
              ウォッチで見る
            </button>
          </span>
        </li>
      </ul>
    );
  }
  return (
    <div>
      <button
        className="qbtn"
        type="button"
        onClick={() => store.addCondition({ id, q: `${name}の補助金`, kind: ['補助金・助成金'], words: [], aud: [], theme: [theme], area: [] })}
      >
        <Ic name="bell" />
        この分野の補助金を待ち受ける
      </button>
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
