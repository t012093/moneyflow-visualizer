/**
 * 政策の動き：法律・予算・税・制度・補助金・そのほかの発表を、種類と段階をそろえて、日ごとに並べる。
 * 上から、帯（何件あるか・種類の切りかえ・集めた日時）、絞り込みの欄（開いたとき）、「この動き」（1件を指すアドレスで来たとき）、日ごとの一覧。
 * 公募・意見募集は、きょうの日付で状態を決める（締切を過ぎたら「…は終了」と、その日。lib/updates.ts の callState）。
 * 題は発表元の言葉のまま。AIが書いた題・要約には「AI要約」の札。
 * 絞り込み（種類・分野・ことば・定例の発表）と、一覧の中で開いている動きは、アドレスに残る（state/route.ts の updatesArg。
 * 読み直し・共有・「戻る」「進む」で、同じ条件と同じ動きに戻る）。1件を指すアドレス（#updates/動き）では、その動きだけを
 * 「この動き」の節に開いて出し、一覧は上から、いつもの条件で出す（一覧のうしろのほうまで描かない）
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { P, Section } from '../components/Kit.tsx';
import { NoResults, NotHereLine } from '../components/States.tsx';
import { useSayCount, useTypedWords } from '../components/listWords.ts';
import { chosenConds } from '../components/updates/conds.ts';
import { UpdateDays } from '../components/updates/UpdateDays.tsx';
import { UpdateFilters } from '../components/updates/UpdateFilters.tsx';
import { UpdateRow } from '../components/updates/UpdateRow.tsx';
import { UpdatesBand } from '../components/updates/UpdatesBand.tsx';
import { focusAdded } from '../components/viewFocus.ts';
import { PAGE_SIZE } from '../content.ts';
import { dayText } from '../lib/dates.ts';
import { currentEntry, updateEntry } from '../lib/entryState.ts';
import { listMarkStale, withListMark } from '../lib/projects.ts';
import { filterUpdates, pageByDay, routineLeft } from '../lib/updates.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref, textArg, updatesArg, updatesCondsOf } from '../state/route.ts';
import { pointedUpdateId, updatesListKey } from '../state/store.ts';
import { updatesTarget } from '../state/target.ts';
import type { UpdateItem } from '../types.ts';
import '../styles/updates.css';

/** 件数の書き方（「1,234件」の数字の部分） */
const num = (n: number): string => n.toLocaleString('ja-JP');

/**
 * 「この動き」の節が消えるとき（1件を指す形から、一覧の行を開いた）に、押した行が画面の同じ高さに残るように、スクロールを合わせる。
 * 返す関数を、行を押したときに、その行の要素で呼ぶ
 */
function useKeepPlace(pointedId: string | null): (el: Element | null) => void {
  const keepAt = useRef<{ el: Element; top: number } | null>(null);
  useLayoutEffect(() => {
    const k = keepAt.current;
    keepAt.current = null;
    if (!k || !k.el.isConnected) return;
    const d = k.el.getBoundingClientRect().top - k.top;
    if (Math.abs(d) >= 1) window.scrollBy(0, d);
  }, [pointedId]);
  return el => {
    keepAt.current = pointedId && el ? { el, top: el.getBoundingClientRect().top } : null;
  };
}

/** 1件を指すアドレスの動き。その動きだけを、開いて、一覧の上に出す（id は節に付ける：来たときに見せる所。フォーカスは、節の中の題へ：App.tsx） */
function PointedUpdate({ u, open, today, watched }: { u: UpdateItem; open: boolean; today: string; watched: boolean }) {
  const { store } = useApp();
  return (
    <Section id={`up-${u.id}`} headId="upPtH" className="up-pt" title="この動き" note={`${dayText(u.date, today)}の発表です。`}>
      <UpdateRow u={u} open={open} today={today} watched={watched} anchor={false} onToggle={() => store.toggleHere(u.id)} />
      <p className="up-pt-go">
        <a className="lnk" href={routeHref('updates', updatesArg({ all: !!u.noise, open: u.id }))}>
          一覧の中で、この動きの場所を見る
        </a>
      </p>
    </Section>
  );
}

export function UpdatesView() {
  const { store, model } = useApp();
  const st = useUi();
  const today = st.today;

  const pointedId = pointedUpdateId(model, st);
  const pointed = pointedId ? (model.upById.get(pointedId) ?? null) : null;

  const list = useMemo(
    () => filterUpdates(model.updates, { type: st.upType, theme: st.upTheme, query: st.upQuery, showAll: st.upAll }),
    [model.updates, st.upType, st.upTheme, st.upQuery, st.upAll]
  );
  /** 0件のとき：同じ条件に合う、出していない定例の発表があるか（あるときだけ、並べ方を言う） */
  const routine = !list.length && routineLeft(model.updates, { type: st.upType, theme: st.upTheme, query: st.upQuery, showAll: st.upAll }) > 0;
  const days = pageByDay(list, st.upLimit);
  const shown = Math.min(list.length, st.upLimit);
  /** 一覧を決める条件（開いている動きは入れない）。一覧の深さの印と、件数の読み上げの区切りに使う */
  const listKey = updatesListKey(st);

  // 出している深さ（「もっと見る」）を、いまの履歴の項目に書く（「戻る」「進む」・読み直しで、同じ深さから出す。読むのは
  // state/store.ts の updatesArrival）。書く決まりは、事業と支出先の一覧と同じ（lib/projects.ts の listMarkStale。要るときだけ書く）
  useEffect(() => {
    if (listMarkStale(currentEntry(), listKey, st.upLimit, PAGE_SIZE)) updateEntry(state => withListMark(state, { arg: listKey, limit: st.upLimit }));
  }, [listKey, st.upLimit]);

  const keep = useKeepPlace(pointedId);

  // 「もっと見る」：足した動きの最初へフォーカスを移し、足した件数を読み上げる（一覧の決まりは、事業と支出先・さがすと同じ。components/viewFocus.ts）。
  // 足した行は、一覧の中の何件目かでさがす（「この動き」の節に同じ動きがあっても、一覧の中の行へ）
  const feed = useRef<HTMLDivElement>(null);
  const added = useRef<{ from: number; byKey: boolean } | null>(null);
  const more = (e: MouseEvent<HTMLButtonElement>): void => {
    added.current = list.length > shown ? { from: shown, byKey: e.detail === 0 } : null;
    store.moreUpdates();
  };
  useLayoutEffect(() => {
    const a = added.current;
    if (!a || shown <= a.from) return;
    added.current = null;
    focusAdded(feed.current?.querySelectorAll('article.up')[a.from] ?? null, shown - a.from, a.byKey);
  }, [shown]);

  const watched = useMemo(() => new Set(st.watch.matters.map(m => m.id)), [st.watch.matters]);
  const isWatched = (id: string): boolean => watched.has(model.matterIdOf(id));

  // アドレスが指している動き（#updates/動き。条件の形なら、開いている動き open=）が、いまの一覧に無いとき：一覧の上に1行（一覧は、いつもどおり下に）
  const arg = st.view === 'updates' ? st.arg : '';
  const inArg = arg ? updatesCondsOf(arg) : null;
  const target = updatesTarget(model, inArg ? (inArg.open ? textArg(inArg.open) : '') : arg, today);

  // 絞り込みの欄は、ボタンで開く（電話の最初の画面に、動きの題が見えるように）。
  // 開いたかどうかは、この画面にいるあいだ覚えておく（条件を変えても、「戻る」「進む」でも閉じない）
  const [panel, setPanel] = useState(false);
  // 日本語の変換中は、絞り込まない（決まった文字だけをアドレスに書く。履歴は積まない）
  const typed = useTypedWords(st.upQuery, q => store.setUpQuery(q));
  // 条件が変わって落ち着いたら、件数だけを短く読み上げる（打っている間は待つ。0件は、0件の知らせが言う）
  useSayCount(listKey, list.length ? `${num(list.length)}件` : null);

  const conds = chosenConds(st, model, store);
  const clear = (): void => {
    // はずすと、0件の知らせ（とボタン）は消えるので、フォーカスは、ことばの欄（絞り込みの欄を閉じていれば、絞り込みのボタン）へ
    document.getElementById(panel ? 'upQ' : 'upF')?.focus({ preventScroll: true });
    store.clearUpConds();
  };

  return (
    <section className="view" id="v-updates" data-view="updates">
      <UpdatesBand n={list.length} conds={conds} open={panel} onOpen={() => setPanel(!panel)} />
      {target.kind === 'missing' && (
        <div className="k-strip">
          <NotHereLine target={target} />
        </div>
      )}
      {panel && <UpdateFilters typed={typed} />}
      {pointed && <PointedUpdate u={pointed} open={st.openUp === pointed.id} today={today} watched={isWatched(pointed.id)} />}

      <div className="feed" ref={feed}>
        <UpdateDays
          days={days}
          today={today}
          // 1件を指す形では、一覧の行は開かない（その動きは、上の節に開いている）
          openId={pointed ? null : st.openUp}
          pointedId={pointedId}
          isWatched={isWatched}
          onToggle={(u, el) => {
            keep(el);
            store.toggleUp(u.id);
          }}
        />
        {!list.length && (
          <div className="up-end">
            <NoResults conds={conds.filter(c => c.key !== 'all').map(c => c.word)} typed={st.upQuery.trim()} what="動き" onClear={clear}>
              {routine && <P className="nr-note">定例の発表（人事・入札・会見など）は、「定例の発表も出す」で並べます。</P>}
            </NoResults>
          </div>
        )}
        {list.length > shown && (
          <div className="up-end feed-more">
            <button className="btn btn-ghost" type="button" onClick={more}>
              もっと見る
            </button>
            <span className="cap">
              {num(list.length)}件のうち、{num(shown)}件を表示しています
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
