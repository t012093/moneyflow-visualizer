/**
 * 政策の動き：法律・予算・税・制度・補助金・そのほかの発表を、種類と段階をそろえて並べる。
 * どの項目も「ウォッチする」ことができ、ウォッチ中の項目には、たたんだ行にも印を付ける。
 * 公募・意見募集は、きょうの日付で状態を決めて印にする（締切を過ぎたら「…は終了」と、その日。lib/updates.ts の callState）。
 * 題は発表元の言葉のまま。AIが書いた題・要約には「AI要約」の札。見出しの上には、この一覧を集めた日時（毎日とは言わない）。
 */
import { useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import { Chip, Dot, SrcLinks } from '../components/Bits.tsx';
import { Ic } from '../components/Icons.tsx';
import { NoResults, NotHereLine } from '../components/States.tsx';
import { focusAdded } from '../components/viewFocus.ts';
import { AiHelp, AiTag, CallCut, StageLine, StageMark } from '../components/UpdateBits.tsx';
import { DeadlineButton, OpenPoints, useWatchKept, WatchActs, watchingLabel, WatchButton } from '../components/WatchBits.tsx';
import { TYPES, TYPE_IDS, isThemeId, typeInfo } from '../content.ts';
import { agoText } from '../lib/about.ts';
import { callProgram } from '../lib/callProgram.ts';
import { dateLabel, deadlineLabel } from '../lib/dates.ts';
import { aiWritten, callState, filterUpdates, groupByDay, safeLinks, stepLabel, updateStage } from '../lib/updates.ts';
import { updateKey } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import { updatesTarget } from '../state/target.ts';
import '../styles/find.css';
import type { DocKind, DocLink, DocPoint, ThemeId, UpdateItem } from '../types.ts';

export function UpdatesView() {
  const { store, model } = useApp();
  const st = useUi();
  const today = st.today;

  const list = useMemo(
    () => filterUpdates(model.updates, { type: st.upType, theme: st.upTheme, query: st.upQuery, showAll: st.upAll }),
    [model.updates, st.upType, st.upTheme, st.upQuery, st.upAll]
  );
  const shown = list.slice(0, st.upLimit);
  const days = groupByDay(shown);

  // 「もっと見る」：足した動きの最初へフォーカスを移し、足した件数を読み上げる（一覧の決まりは、事業と支出先・さがすと同じ。components/viewFocus.ts）
  const added = useRef<{ id: string; from: number; byKey: boolean } | null>(null);
  const more = (e: MouseEvent<HTMLButtonElement>): void => {
    const next = list[shown.length];
    added.current = next ? { id: next.id, from: shown.length, byKey: e.detail === 0 } : null;
    store.moreUpdates();
  };
  useLayoutEffect(() => {
    const a = added.current;
    if (!a || shown.length <= a.from) return;
    added.current = null;
    focusAdded(document.getElementById(`up-${a.id}`), shown.length - a.from, a.byKey);
  }, [shown.length]);
  const watched = useMemo(() => new Set(st.watch.matters.map(m => m.id)), [st.watch.matters]);

  /** 絞り込みに出す分野：いまの一覧（人事などを含めるかどうかで変わる）に出てくるものだけ */
  const themes = useMemo(() => {
    const present = new Set<string>((st.upAll ? model.updates : model.visibleUpdates).map(u => u.theme));
    if (st.upTheme !== 'all') present.add(st.upTheme);
    return Object.keys(model.budget.themes).filter((k): k is ThemeId => isThemeId(k) && present.has(k));
  }, [model, st.upAll, st.upTheme]);

  // この一覧を集めた日時（ホームと「このサイトについて」の「データを集めた日時」と同じ言い方。読めなければ出さない）
  const collected = agoText(model.data.updates.generatedAt, today);

  // アドレスが指している動き（#updates/動き）が、いまの一覧に無いとき：一覧の上に1行（一覧は、いつもどおり下に）
  const target = updatesTarget(model, st.view === 'updates' ? st.arg : '');
  // 0件のとき：いま効いている絞り込み（種類・分野・ことば）を言い、まとめてはずせるようにする
  const conds = [st.upType !== 'all' ? TYPES[st.upType].n : '', st.upTheme !== 'all' ? model.themeName(st.upTheme) : '', st.upQuery.trim()].filter(Boolean);
  const clear = (): void => {
    // はずすと、この知らせ（とボタン）は消えるので、フォーカスは、ことばの欄へ
    document.getElementById('upQ')?.focus();
    store.setUpType('all');
    store.setUpTheme('all');
    store.setUpQuery('');
  };

  return (
    <section className="view" id="v-updates" data-view="updates">
      <header className="vh">
        <p className="eyebrow">
          {collected && (
            <>
              <span className="up-at">{`集めた日時 ${collected}`}</span>
              {' ・ '}
            </>
          )}
          各府省・国会・Jグランツから
        </p>
        <h1 className="vt">政策の動き</h1>
        <p className="lead">
          法律、予算、税、制度、補助金。発表元がちがっても、「種類」と「いまの段階」をそろえて1か所に並べます。
        </p>
      </header>
      <NotHereLine target={target} />

      <div className="ctrl">
        <div className="chips" role="group" aria-label="種類">
          <Chip pressed={st.upType === 'all'} onClick={() => store.setUpType('all')}>
            すべて
          </Chip>
          {TYPE_IDS.map(k => (
            <Chip key={k} pressed={st.upType === k} onClick={() => store.setUpType(k)}>
              <Ic name={TYPES[k].i} />
              {TYPES[k].n}
            </Chip>
          ))}
        </div>
      </div>
      <div className="ctrl">
        <div className="chips" role="group" aria-label="分野">
          <Chip pressed={st.upTheme === 'all'} onClick={() => store.setUpTheme('all')}>
            全分野
          </Chip>
          {themes.map(k => (
            <Chip key={k} pressed={st.upTheme === k} onClick={() => store.setUpTheme(k)}>
              <Dot color={model.themeVar(k)} />
              {model.themeName(k)}
            </Chip>
          ))}
        </div>
      </div>
      <div className="ctrl">
        <div className="kw">
          <label className="sr" htmlFor="upQ">
            キーワードでさがす
          </label>
          <input
            className="inp"
            id="upQ"
            type="search"
            placeholder="キーワードでさがす（題・要約・発表元）"
            autoComplete="off"
            value={st.upQuery}
            onChange={e => store.setUpQuery(e.target.value)}
          />
        </div>
        <label className="sw" htmlFor="upAll">
          <input type="checkbox" id="upAll" checked={st.upAll} onChange={e => store.setUpAll(e.target.checked)} />
          <span>
            すべての発表を表示<small>人事・入札・会見なども並べます</small>
          </span>
        </label>
      </div>

      <div className="feed">
        {days.length ? (
          days.map(g => (
            <section key={g.date}>
              <h2 className="day-h">
                {g.date === today ? 'きょう ・ ' : ''}
                {dateLabel(g.date)}
              </h2>
              {g.items.map(u => (
                <UpdateCard key={u.id} u={u} open={st.openUp === u.id} today={today} watched={watched.has(model.matterIdOf(u.id))} />
              ))}
            </section>
          ))
        ) : (
          <NoResults conds={conds} typed={st.upQuery.trim()} what="動き" onClear={clear}>
            {!st.upAll && <p className="nr-note">人事・入札・会見などは、「すべての発表を表示」で並べます。</p>}
          </NoResults>
        )}
        {list.length > shown.length && (
          <div className="feed-more">
            <button className="btn btn-ghost" type="button" onClick={more}>
              もっと見る
            </button>
            <span className="cap">
              {list.length.toLocaleString('ja-JP')}件のうち、{shown.length.toLocaleString('ja-JP')}件を表示しています
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

/** 資料の種類の印 */
const DOC_MARK: Record<DocKind, string> = { pdf: 'PDF', sheet: '表', csv: 'CSV', zip: 'ZIP', doc: '文書', slide: 'スライド', other: 'ファイル' };

/** PDF はそのページを開く（#page=N）。ほかの資料は、資料そのものを開く */
const pageUrl = (d: DocLink, page: number | null): string => (d.kind === 'pdf' && page ? `${d.url.replace(/#.*$/, '')}#page=${page}` : d.url);

/** 発表に付いていた資料（PDF・表など）と、AIが資料から作ったポイント（どのページの、どの文にもとづくか） */
function Docs({ docs, points }: { docs: DocLink[]; points: DocPoint[] }) {
  return (
    <>
      {docs.length > 0 && (
        <div className="up-docs">
          <p className="d-sub">資料</p>
          <ul className="docs">
            {docs.map((d, i) => (
              <li key={i}>
                <span className="doc-k">{DOC_MARK[d.kind]}</span>
                <a className="lnk" href={d.url} target="_blank" rel="noopener">
                  {d.title}
                  <Ic name="ext" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {points.length > 0 && (
        <div className="up-docs">
          <p className="d-sub">
            <span>
              資料のポイント <AiTag kind="made" link />
            </span>
            <small>ページの元の文と照らして確かめてください</small>
          </p>
          <ul className="pts">
            {points.map((p, i) => {
              const d = docs[p.doc];
              return (
                <li key={i}>
                  <p className="pt-t">
                    {p.text}
                    {d && (
                      <>
                        {' '}
                        <a className="pt-p" href={pageUrl(d, p.page)} target="_blank" rel="noopener">
                          {p.page ? `${docs.length > 1 ? d.title + '・' : ''}${p.page}ページ` : d.title}
                          <Ic name="ext" />
                        </a>
                      </>
                    )}
                  </p>
                  <p className="pt-q">{`「${p.quote}」`}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

function UpdateCard({ u, open, today, watched }: { u: UpdateItem; open: boolean; today: string; watched: boolean }) {
  const { store, chat, model } = useApp();
  const type = typeInfo(u.type);
  const stage = u.stage;
  // 公募・意見募集は、きょうの状態（締切を過ぎたら「…は終了」と、その日）。ほかの段階は、データの呼び名。
  // 同じ公募の、人が確かめた制度に、締切より前の手順の期限があれば、印の横と題の下でそのことも言う（lib/callProgram.ts）
  const prog = callProgram(u, model);
  const call = callState(u, today, prog);
  // 段階の印と、開いた中の段階の線は、同じことば（lib/updates.ts の updateStage。いまの段階に「閣議決定」「政府案を編成中」）。
  // 属する案件がその段階にまだ着いていなければ、ウォッチの段階の線と同じく、進めているところの形
  const st = updateStage(u, model.matterOf(u.id));
  const deadline = deadlineLabel(u.deadline, today);
  const bodyId = `upb-${u.id}`;
  const links = safeLinks(u.links);
  const formal = u.originalTitle && u.originalTitle !== u.title ? u.originalTitle : null;
  const matterId = model.matterIdOf(u.id);
  /** ウォッチが保存できていないあいだ、この案件のウォッチがこのタブの中だけか（たたんだ行の印も、開いた中のボタンと同じ言い方にする） */
  const kept = useWatchKept().matter(matterId);
  /** この項目の案件に、まだ決まっていないことがあれば、開いた中に出す */
  const matter = open ? model.matterOf(matterId) : null;
  const docs = u.docs ?? [];
  const points = u.points ?? [];
  return (
    <article className="up" id={`up-${u.id}`}>
      <button className="up-h" type="button" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={() => store.toggleUp(u.id)}>
        <span className="up-type">
          <Ic name={type.i} />
          {type.n}
        </span>
        {/* AIが書いた題なら、題のすぐあとに札（行全体がボタンなので札はリンクにせず、開いた中に札の説明の1行：AiHelp） */}
        <span className="up-title">
          {u.title}
          {aiWritten(u) && <AiTag />}
        </span>
        {stage && st && (
          <span className="up-stage" title={stage.steps.map(stepLabel).join(' → ')}>
            <StageMark st={st} call={call} />
          </span>
        )}
        {u.summary && <span className="up-sum">{u.summary}</span>}
        <span className="up-meta">
          <span>
            <Dot color={model.themeVar(u.theme)} />
            {model.themeName(u.theme)}
          </span>
          {u.ministry && <span>{u.ministry}</span>}
          {u.amount && <span>{u.amount}</span>}
          {call ? <span className={call.phase === 'closed' ? 'up-closed' : undefined}>{call.line}</span> : deadline && <span>{deadline}</span>}
          {watched && (
            <span className="w-on">
              {kept ? <i className="keep-dot" aria-hidden="true" /> : <Ic name="eye" />}
              {watchingLabel(kept)}
            </span>
          )}
        </span>
      </button>
      {call?.cut && prog && <CallCut p={prog} today={today} />}
      {open && (
        <div className="up-body" id={bodyId}>
          {aiWritten(u) && <AiHelp />}
          {/* 「何が変わる／だれに関係／いつから」は、人かAIが書いたときだけ。無ければ、ウォッチと一次情報と段階だけを出す */}
          {u.qa && (
            <dl className="qa">
              <div>
                <dt>何が変わる</dt>
                <dd>{u.qa.what}</dd>
              </div>
              <div>
                <dt>だれに関係</dt>
                <dd>{u.qa.who}</dd>
              </div>
              <div>
                <dt>いつから</dt>
                <dd>{u.qa.when}</dd>
              </div>
            </dl>
          )}
          {matter?.open && matter.open.length > 0 && (
            <div>
              <p className="d-sub">まだ決まっていないこと</p>
              <OpenPoints m={matter} />
            </div>
          )}
          {/* ウォッチの知らせ（保存できていない・ほかのタブで変わっていた）は、並びの最後に1つだけ */}
          <WatchActs className="up-acts" matter={matterId} deadline={deadline ? updateKey(u.id) : undefined}>
            <WatchButton id={matterId} />
            {deadline && <DeadlineButton dkey={updateKey(u.id)} />}
            {u.qa && model.useById.has(u.theme) && (
              <button className="btn btn-ghost" type="button" onClick={() => store.selectFlow(u.theme)}>
                <Ic name="flow" />
                お金の流れで見る
              </button>
            )}
            {u.qa && (
              // AIが書いた題は、聞いた文（自分の吹き出し）に引かない（札を付けられない）。開いているこの項目を「この件」で聞く
              // （かんたん応答は、開いている項目として答える。AIのサーバーには、画面の1行で、この項目の題が届く）
              <button className="btn btn-ghost" type="button" onClick={() => void chat.ask(aiWritten(u) ? 'この件をわかりやすく説明して' : `「${u.title}」をわかりやすく説明して`)}>
                <Ic name="spark" />
                AIに聞く
              </button>
            )}
          </WatchActs>
          <Docs docs={docs} points={points} />
          {formal && <p className="src">{`正式な名前：${formal}`}</p>}
          {links.length > 0 && (
            <p className="srcs">
              一次情報
              <SrcLinks links={links} />
            </p>
          )}
          {stage && st && (
            // 段階の線（ウォッチの案件と同じ形）。いまの段階には、行の印と同じことば。ほかの段階は、状態を言わない呼び名（「公募中」→「公募」）。
            // 締切を過ぎたかどうかは、上の印と日付で言う
            <div className="up-lifew">
              <p className="d-sub">段階</p>
              <StageLine steps={stage.steps} st={st} />
            </div>
          )}
          {!u.qa && !formal && !links.length && !stage && !docs.length && <p className="src">この発表には、一次情報のリンクがありません。</p>}
        </div>
      )}
    </article>
  );
}
