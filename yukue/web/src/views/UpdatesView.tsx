/**
 * 政策の動き：法律・予算・税・制度・補助金・そのほかの発表を、種類と段階をそろえて並べる。
 * どの項目も「ウォッチする」ことができ、ウォッチ中の項目には、たたんだ行にも印を付ける。
 * 公募・意見募集は、きょうの日付で状態を決めて印にする（締切を過ぎたら「…は終了」と、その日。lib/updates.ts の callState）。
 * 題は発表元の言葉のまま。AIが書いた題・要約には「AI要約」の札。見出しの上には、この一覧を集めた日時（毎日とは言わない）。
 * 絞り込み（種類・分野・ことば・すべての発表）と、一覧の中で開いている動きは、アドレスに残る（state/route.ts の updatesArg。
 * 読み直し・共有・「戻る」「進む」で、同じ条件と同じ動きに戻る）。1件を指すアドレス（#updates/動き）では、その動きだけを
 * 一覧の上の「この動き」の節に開いて出し、一覧は上から、いつもの条件で出す（一覧のうしろのほうまで描かない）
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Chip, Dot, NewTab, SrcLinks } from '../components/Bits.tsx';
import { Ic } from '../components/Icons.tsx';
import { useSayCount, useTypedWords } from '../components/listWords.ts';
import { NoResults, NotHereLine } from '../components/States.tsx';
import { focusAdded } from '../components/viewFocus.ts';
import { KeepDates } from '../components/KeepDates.tsx';
import { AiHelp, AiTag, CallCut, StageLine, StageMark, TwinLine } from '../components/UpdateBits.tsx';
import { DeadlineButton, OpenPoints, useWatchKept, WatchActs, watchingLabel, WatchButton } from '../components/WatchBits.tsx';
import { PAGE_SIZE, TYPES, TYPE_IDS, isThemeId, typeInfo } from '../content.ts';
import { callProgram } from '../lib/callProgram.ts';
import { collectedText, dayText, deadlineLabel } from '../lib/dates.ts';
import { currentEntry, updateEntry } from '../lib/entryState.ts';
import { listMarkStale, withListMark } from '../lib/projects.ts';
import { aiWritten, callState, filterUpdates, groupByDay, safeLinks, stepLabel, twinSeen, updateStage } from '../lib/updates.ts';
import { updateKey } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref, textArg, updatesArg, updatesCondsOf } from '../state/route.ts';
import { pointedUpdateId, updatesListKey } from '../state/store.ts';
import { updatesTarget } from '../state/target.ts';
import '../styles/updates.css';
import type { DocKind, DocLink, DocPoint, ThemeId, UpdateItem } from '../types.ts';

/** 件数の書き方（「1,234件」の数字の部分） */
const num = (n: number): string => n.toLocaleString('ja-JP');

export function UpdatesView() {
  const { store, model } = useApp();
  const st = useUi();
  const today = st.today;

  // アドレスが1件を指す形（#updates/動き）なら、その動き。一覧の上の「この動き」の節に、それだけを出す（一覧のカードは開かない）
  const pointedId = pointedUpdateId(model, st);
  const pointed = pointedId ? (model.upById.get(pointedId) ?? null) : null;

  const list = useMemo(
    () => filterUpdates(model.updates, { type: st.upType, theme: st.upTheme, query: st.upQuery, showAll: st.upAll }),
    [model.updates, st.upType, st.upTheme, st.upQuery, st.upAll]
  );
  const shown = list.slice(0, st.upLimit);
  const days = groupByDay(shown);
  /** 一覧を決める条件（開いている動きは入れない）。一覧の深さの印と、件数の読み上げの区切りに使う */
  const listKey = updatesListKey(st);

  // 出している深さ（「もっと見る」）を、いまの履歴の項目に書く（「戻る」「進む」・読み直しで、同じ深さから出す。読むのは
  // state/store.ts の updatesArrival）。書く決まりは、事業と支出先の一覧と同じ（lib/projects.ts の listMarkStale。要るときだけ書く）
  useEffect(() => {
    if (listMarkStale(currentEntry(), listKey, st.upLimit, PAGE_SIZE)) updateEntry(state => withListMark(state, { arg: listKey, limit: st.upLimit }));
  }, [listKey, st.upLimit]);

  // 「この動き」の節が消えるとき（1件を指す形から、条件をえらんだ・打った・一覧のカードを開いた）は、押した所（絞り込みの行・
  // 押したカード）が画面の同じ高さに残るように、スクロールを合わせる（上の節の分だけ、ページが上へずれないように）
  const keepAt = useRef<{ el: Element; top: number } | null>(null);
  const keep = (el: Element | null | undefined): void => {
    keepAt.current = pointedId && el ? { el, top: el.getBoundingClientRect().top } : null;
  };
  const bar = useRef<HTMLDivElement>(null);
  const keepBar = (): void => keep(bar.current);
  /** 絞り込みの欄の札を押した：絞り込みの行を同じ高さに残してから、条件を変える */
  const pick =
    (f: () => void) =>
    (): void => {
      keepBar();
      f();
    };
  useLayoutEffect(() => {
    const k = keepAt.current;
    keepAt.current = null;
    if (!k || !k.el.isConnected) return;
    const d = k.el.getBoundingClientRect().top - k.top;
    if (Math.abs(d) >= 1) window.scrollBy(0, d);
  }, [pointedId]);

  // 「もっと見る」：足した動きの最初へフォーカスを移し、足した件数を読み上げる（一覧の決まりは、事業と支出先・さがすと同じ。components/viewFocus.ts）。
  // 足したカードは、一覧の中の何件目かでさがす（「この動き」の節に同じ動きがあっても、一覧の中のカードへ）
  const feed = useRef<HTMLDivElement>(null);
  const added = useRef<{ from: number; byKey: boolean } | null>(null);
  const more = (e: MouseEvent<HTMLButtonElement>): void => {
    added.current = list.length > shown.length ? { from: shown.length, byKey: e.detail === 0 } : null;
    store.moreUpdates();
  };
  useLayoutEffect(() => {
    const a = added.current;
    if (!a || shown.length <= a.from) return;
    added.current = null;
    focusAdded(feed.current?.querySelectorAll('article.up')[a.from] ?? null, shown.length - a.from, a.byKey);
  }, [shown.length]);
  const watched = useMemo(() => new Set(st.watch.matters.map(m => m.id)), [st.watch.matters]);

  /** 絞り込みに出す分野：いまの一覧（人事などを含めるかどうかで変わる）に出てくるものだけ */
  const themes = useMemo(() => {
    const present = new Set<string>((st.upAll ? model.updates : model.visibleUpdates).map(u => u.theme));
    if (st.upTheme !== 'all') present.add(st.upTheme);
    return Object.keys(model.budget.themes).filter((k): k is ThemeId => isThemeId(k) && present.has(k));
  }, [model, st.upAll, st.upTheme]);

  // この一覧を集めた日時（ホームと「このサイトについて」の「データを集めた日時」と同じ言い方。読めなければ出さない）
  // 集めた日時と、その古さ（ホームの上と下・このサイトについてと同じ形：lib/dates.ts の collectedText）
  const collected = collectedText(model.data.updates.generatedAt, today);

  // アドレスが指している動き（#updates/動き。条件の形なら、開いている動き open=）が、いまの一覧に無いとき：一覧の上に1行（一覧は、いつもどおり下に）
  const arg = st.view === 'updates' ? st.arg : '';
  const conds = arg ? updatesCondsOf(arg) : null;
  const target = updatesTarget(model, conds ? (conds.open ? textArg(conds.open) : '') : arg);

  // 絞り込みの欄（種類・分野・ことば・すべての発表）は、ボタンで開く（スマホの最初の画面に、動きの題が見えるように）。
  // 開いたかどうかは、この画面にいるあいだ覚えておく（条件を変えても、「戻る」「進む」でも閉じない）
  const [panel, setPanel] = useState(false);
  // 日本語の変換中は、絞り込まない（決まった文字だけをアドレスに書く。履歴は積まない）
  const typed = useTypedWords(st.upQuery, q => {
    keepBar();
    store.setUpQuery(q);
  });
  // 条件が変わって落ち着いたら、件数だけを短く読み上げる（打っている間は待つ。0件は、0件の知らせが言う）
  useSayCount(listKey, list.length ? `${num(list.length)}件` : null);

  /** えらんでいる条件の札（押すと、その条件を外す）。並びは、絞り込みの欄と同じ順 */
  const chosen: { key: string; text: ReactNode; label: string; clear: () => void }[] = [];
  if (st.upType !== 'all')
    chosen.push({
      key: 'type',
      text: (
        <>
          <Ic name={TYPES[st.upType].i} />
          {TYPES[st.upType].n}
        </>
      ),
      label: `種類「${TYPES[st.upType].n}」の条件を外す`,
      clear: () => store.setUpType('all')
    });
  if (st.upTheme !== 'all')
    chosen.push({
      key: 'theme',
      text: (
        <>
          <Dot color={model.themeVar(st.upTheme)} />
          {model.themeName(st.upTheme)}
        </>
      ),
      label: `分野「${model.themeName(st.upTheme)}」の条件を外す`,
      clear: () => store.setUpTheme('all')
    });
  if (st.upQuery.trim())
    chosen.push({ key: 'q', text: `「${st.upQuery.trim()}」`, label: `ことば「${st.upQuery.trim()}」の条件を外す`, clear: store.clearUpQuery });
  if (st.upAll) chosen.push({ key: 'all', text: 'すべての発表', label: '「すべての発表を表示」を外す', clear: () => store.setUpAll(false) });
  /** 条件の札を押した：その条件を外し、札は消えるので、フォーカスは絞り込みのボタンへ */
  const unchoose = (clear: () => void): void => {
    keepBar();
    document.getElementById('upF')?.focus({ preventScroll: true });
    clear();
  };

  // 0件のとき：いま効いている絞り込み（種類・分野・ことば）を言い、まとめてはずせるようにする
  const noneConds = [st.upType !== 'all' ? TYPES[st.upType].n : '', st.upTheme !== 'all' ? model.themeName(st.upTheme) : '', st.upQuery.trim()].filter(Boolean);
  const clear = (): void => {
    // はずすと、この知らせ（とボタン）は消えるので、フォーカスは、ことばの欄（絞り込みの欄を閉じていれば、絞り込みのボタン）へ
    keepBar();
    document.getElementById(panel ? 'upQ' : 'upF')?.focus({ preventScroll: true });
    store.clearUpConds();
  };

  return (
    <section className="view up-v" id="v-updates" data-view="updates">
      <header className="vh">
        <p className="eyebrow">
          {/* ことばのまとまり（「集めた日時」「12月17日（木）4:31」「（きょう）」「各府省・」「国会・」「Jグランツから」）の途中では折り返さない（KeepDates） */}
          {collected && (
            <>
              <span className="up-at">
                <span className="up-nw">集めた日時</span> <KeepDates text={collected} />
              </span>
              {' ・ '}
            </>
          )}
          <span className="up-nw">各府省・</span>
          <span className="up-nw">国会・</span>
          <span className="up-nw">Jグランツから</span>
        </p>
        <h1 className="vt">政策の動き</h1>
        <p className="lead">
          法律、予算、税、制度、補助金。発表元がちがっても、種類といまの段階をそろえて並べます。
        </p>
      </header>
      <NotHereLine target={target} />

      {pointed && (
        // 1件を指すアドレスで来た：その動きだけを、開いて、上に出す。一覧の中の場所へは、たずねたときだけ動かす（下のリンク）。
        // 指した動きの id（up-動き）は、この節に付ける（来たときに見せる所。フォーカスは、節の中の最初のボタン＝カードの題へ：App.tsx）
        <section className="up-pt" id={`up-${pointed.id}`} aria-labelledby="upPtH">
          <h2 className="up-pt-h" id="upPtH">
            この動き
          </h2>
          <UpdateCard
            u={pointed}
            open={st.openUp === pointed.id}
            today={today}
            watched={watched.has(model.matterIdOf(pointed.id))}
            anchor={false}
            onToggle={() => store.toggleHere(pointed.id)}
          />
          <p className="up-pt-go">
            <a className="lnk" href={routeHref('updates', updatesArg({ all: !!pointed.noise, open: pointed.id }))}>
              一覧の中で、この動きの場所を見る
            </a>
          </p>
        </section>
      )}

      {/* 件数・えらんでいる条件の札・絞り込みのボタンを、1行に。件数は読み上げの欄ではない（変わったときの読み上げは useSayCount） */}
      <div className="up-bar" ref={bar}>
        <p className="up-cnt">
          <b>{num(list.length)}</b>
          <span>件</span>
        </p>
        {chosen.length > 0 && (
          <div className="chips up-conds" role="group" aria-label="えらんでいる条件">
            {chosen.map(c => (
              <button key={c.key} className="chip up-cond" type="button" aria-label={c.label} onClick={() => unchoose(c.clear)}>
                {c.text}
                <Ic name="x" />
              </button>
            ))}
          </div>
        )}
        <button className="btn btn-ghost up-fb" id="upF" type="button" aria-expanded={panel} aria-controls="upFP" onClick={() => setPanel(!panel)}>
          絞り込み
          <Ic name="chev" />
        </button>
      </div>

      <div className="up-fp" id="upFP" hidden={!panel}>
        <div className="ctrl">
          <div className="chips" role="group" aria-label="種類">
            <Chip pressed={st.upType === 'all'} onClick={pick(() => store.setUpType('all'))}>
              すべて
            </Chip>
            {TYPE_IDS.map(k => (
              <Chip key={k} pressed={st.upType === k} onClick={pick(() => store.setUpType(k))}>
                <Ic name={TYPES[k].i} />
                {TYPES[k].n}
              </Chip>
            ))}
          </div>
        </div>
        <div className="ctrl">
          <div className="chips" role="group" aria-label="分野">
            <Chip pressed={st.upTheme === 'all'} onClick={pick(() => store.setUpTheme('all'))}>
              全分野
            </Chip>
            {themes.map(k => (
              <Chip key={k} pressed={st.upTheme === k} onClick={pick(() => store.setUpTheme(k))}>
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
              value={typed.value}
              onChange={typed.onChange}
              onCompositionEnd={typed.onCompositionEnd}
            />
          </div>
          <label className="sw" htmlFor="upAll">
            <input
              type="checkbox"
              id="upAll"
              checked={st.upAll}
              onChange={e => {
                keepBar();
                store.setUpAll(e.target.checked);
              }}
            />
            <span>
              すべての発表を表示<small>人事・入札・会見なども並べます</small>
            </span>
          </label>
        </div>
      </div>

      <div className="feed" ref={feed}>
        {days.length ? (
          days.map(g => (
            <section key={g.date}>
              <h2 className="day-h">
                {g.date === today ? 'きょう ・ ' : ''}
                {dayText(g.date, today)}
              </h2>
              {g.items.map(u => (
                <UpdateCard
                  key={u.id}
                  u={u}
                  // 1件を指す形では、一覧のカードは開かない（その動きは上の節に開いている）。その動きの id は、上の節に付ける
                  open={!pointed && st.openUp === u.id}
                  anchor={u.id !== pointedId}
                  today={today}
                  watched={watched.has(model.matterIdOf(u.id))}
                  onToggle={el => {
                    keep(el);
                    store.toggleUp(u.id);
                  }}
                />
              ))}
            </section>
          ))
        ) : (
          <NoResults conds={noneConds} typed={st.upQuery.trim()} what="動き" onClear={clear}>
            {!st.upAll && <p className="nr-note">人事・入札・会見などは、「すべての発表を表示」で並べます。</p>}
          </NoResults>
        )}
        {list.length > shown.length && (
          <div className="feed-more">
            <button className="btn btn-ghost" type="button" onClick={more}>
              もっと見る
            </button>
            <span className="cap">
              {num(list.length)}件のうち、{num(shown.length)}件を表示しています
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
                  <NewTab />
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
                          <NewTab />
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

/**
 * 動きのカード。onToggle は、題のボタンを押したとき（押したカードの要素を渡す）。
 * anchor が false なら、id（up-動き）を付けない（1件を指す形の「この動き」の節の中と、一覧の中の同じ動き。id は節に付ける）
 */
function UpdateCard(props: { u: UpdateItem; open: boolean; today: string; watched: boolean; anchor?: boolean; onToggle: (el: HTMLElement | null) => void }) {
  const { u, open, today, watched, anchor = true, onToggle } = props;
  const { store, chat, model } = useApp();
  const type = typeInfo(u.type);
  const stage = u.stage;
  // 公募・意見募集は、きょうの状態（締切を過ぎたら「…は終了」と、その日）。ほかの段階は、データの呼び名。
  // 同じ公募の、人が確かめた制度に、締切より前の手順の期限があれば、印の横と題の下でそのことも言う（lib/callProgram.ts）
  const prog = callProgram(u, model);
  // 同じ件の知らせ（別の情報源が出した同じ件の動き：lib/updates.ts の twinOf）。締切を記録していなければ、相手が記録している締切で、印と日付を言う
  // （どの知らせの記録かは、開いた中の1行で言う：TwinLine。締切を追うボタンは、締切を記録している相手のカードに出す）。
  // 段階のことばも、相手がくわしく言っていれば、相手のことばにそろえる（「決定」→「政令を決定」）。さがすの行・ウォッチ・ホームと同じ読み方（lib/updates.ts の twinSeen）
  const { item: seen, twin, borrowed } = twinSeen(u, model.upById);
  const call = callState(seen, today, prog);
  // 段階の印と、開いた中の段階の線は、同じことば（lib/updates.ts の updateStage。いまの段階に「閣議決定」「政府案を編成中」）。
  // 属する案件がその段階にまだ着いていなければ、ウォッチの段階の線と同じく、進めているところの形
  const st = updateStage(seen, model.matterOf(u.id));
  const deadline = deadlineLabel(u.deadline, today);
  const shownDeadline = deadlineLabel(borrowed ?? u.deadline, today);
  const bodyId = `upb-${u.id}`;
  // 相手の一次情報のリンクも、一次情報の並びに出す（名前の終わりの「（同じ件の知らせ）」で、相手の発表元のページと分かる）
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
    <article className="up" id={anchor ? `up-${u.id}` : undefined}>
      {/*
       * 見出しの行。題は見出し（h3。日付の見出し h2 の下）で、その中のボタンが開く・たたむ（ボタンの名前は題だけ）。
       * 種類・段階・要約・府省などは見出しの外に置き、ボタンの押せる所は行の全体に広げる（styles/updates.css の .up-hw）
       */}
      <div className="up-hw">
        <span className="up-type">
          <Ic name={type.i} />
          {type.n}
        </span>
        <h3 className="up-hd">
          <button className="up-h" type="button" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={e => onToggle(e.currentTarget.closest('article'))}>
            {/* AIが書いた題なら、題のすぐあとに札（行全体が押せるので札はリンクにせず、開いた中に札の説明の1行：AiHelp） */}
            <span className="up-title">
              {u.title}
              {aiWritten(u) && <AiTag />}
            </span>
          </button>
        </h3>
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
          {call ? <span className={call.phase === 'closed' ? 'up-closed' : undefined}>{call.line}</span> : shownDeadline && <span>{shownDeadline}</span>}
          {watched && (
            <span className="w-on">
              {kept ? <i className="keep-dot" aria-hidden="true" /> : <Ic name="eye" />}
              {watchingLabel(kept)}
            </span>
          )}
        </span>
      </div>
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
          {twin && <TwinLine twin={twin} borrowed={!!borrowed} />}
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
