/**
 * ウォッチ：あとで知りたいことを置いておく場所。上から
 *   帯            … 前回見たときから、いくつ動いたか（まだ何も置いていなければ、ここが何をするか）
 *   この案件      … アドレスが、まだウォッチしていない案件を指しているとき（#watch/案件）だけ
 *   前回からの動き／はじめに … 動いたことの一覧。何も置いていないときは、1回押すだけで足せる候補と例
 *   締切 → 追っている案件 → 待ち受け → 分野をまとめて追う
 * 中身はこのブラウザーにだけ保存する（state/store.ts の watch）。規則は lib/watch.ts、画面のことばは lib/watchRow.ts・lib/standText.ts、
 * 節ごとの部品は components/watch/。
 * 案件のファイル（data/matters.json）は、起動のあとに届くことがある。届くまで・読めなかったときは、追っている案件を
 * 「見当たりません」とは言わず、読み込んでいる・読めなかったと書く（「見当たりません」は、読めたファイルに無いときだけ）。
 */
import { useEffect, useMemo, useState } from 'react';
import { Chip } from '../components/Bits.tsx';
import { FileNote, fileUnsure, fileWaits, watchNeeds } from '../components/FileNote.tsx';
import { jumpTo, P, Rows, Section } from '../components/Kit.tsx';
import { revealElement } from '../components/reveal.ts';
import { NotHereLine } from '../components/States.tsx';
import { useUndo, type Undo } from '../components/Undo.tsx';
import { SaveNote } from '../components/Unsaved.tsx';
import { Deadlines } from '../components/watch/Deadlines.tsx';
import { MatterRow } from '../components/watch/MatterRow.tsx';
import { Matters } from '../components/watch/Matters.tsx';
import { Moved, MOVED_ID } from '../components/watch/Moved.tsx';
import { Stands } from '../components/watch/Stands.tsx';
import { Start } from '../components/watch/Start.tsx';
import { WatchBand } from '../components/watch/WatchBand.tsx';
import { isThemeId } from '../content.ts';
import { fileStatus, type OptionalKey } from '../data/load.ts';
import { allBegun } from '../lib/changes.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { isDeciding, isMoving } from '../lib/matters.ts';
import { watchWith } from '../lib/removed.ts';
import { exampleConditions, hasWatches, summarizeWatch, watchedMatter, type Condition, type WatchSummary } from '../lib/watch.ts';
import { bandState } from '../lib/watchRow.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText } from '../state/route.ts';
import { watchTarget } from '../state/target.ts';
import type { Matter, ThemeId } from '../types.ts';
import '../styles/watch.css';

/** 「はじめに」に出す候補の数 */
const START_LIMIT = 6;

/** 画面の中の要素まで動かして、フォーカスを移す（このあと描かれる要素は、描き終えてから） */
function useFocusLater(): (id: string) => void {
  const [pending, setPending] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (!pending) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(pending.id);
      if (el) revealElement(el, { smooth: !prefersReducedMotion(), focus: true, mark: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pending]);
  return id => setPending(p => ({ id, n: (p?.n ?? 0) + 1 }));
}

/** 行の並び：いまのウォッチに、この画面で外したものも、もとの場所に入れたもの（外した行が、その場で「もどす」の1行に変わるように） */
function useRows(sum: WatchSummary, undo: Undo): WatchSummary {
  const { model } = useApp();
  const { watch, today } = useUi();
  return useMemo(
    () => (undo.gone.length ? summarizeWatch(watchWith(watch, undo.gone), model.watchIndex, model, today) : sum),
    [sum, undo.gone, watch, model, today]
  );
}

/** ほかに動いている案件：top の付いたもの、中身が決まっていく途中のもの、そのほか動いているものの順。skip は、除くもの（出してある案件と、もう全部始まった法律） */
function movingMatters(list: readonly Matter[], skip: (m: Matter) => boolean): Matter[] {
  const passed = (m: Matter) => m.steps.includes('成立') && m.cur >= m.steps.indexOf('成立');
  const rank = (m: Matter): number => (m.top ? (passed(m) ? 1 : 0) : isDeciding(m) ? 2 : 3);
  return list.filter(m => isMoving(m) && !skip(m)).sort((a, b) => rank(a) - rank(b));
}

export function WatchView() {
  const { store, model } = useApp();
  const st = useUi();
  const { watch: w, today } = st;
  const sum = store.watchSummary();
  const undo = useUndo();
  const rows = useRows(sum, undo);
  const focusLater = useFocusLater();
  const [allMoved, setAllMoved] = useState(false);
  const watching = hasWatches(w);
  // 最後の1つを外したばかりのときも、「もどす」の行が動かないように、まだ「はじめに」を出さない
  const starting = !watching && !undo.gone.length;

  const watchedIds = useMemo(() => new Set(w.matters.map(m => m.id)), [w.matters]);
  /** アドレスが指している案件（#watch/案件）。まだウォッチしていなければ、中身を帯の下に出す */
  const pointed = st.arg ? model.matterOf(argText(st.arg)) : null;
  const preview = pointed && !watchedIds.has(pointed.id) ? pointed : null;
  const mattersState = fileStatus(model.data, 'matters').state;
  /** アドレスが指している案件が、まだ届いていない・読めなかったファイルの中にあるかもしれないとき（「見つからない」とは言わない） */
  const pointedLater = !!st.arg && !pointed && mattersState !== 'ready';
  // 読めなかった1行は、画面に1つ：「この案件」の節が案件のファイルの「読み込めませんでした」を出しているときは、
  // ほかの所（帯・はじめに・ほかに動いている案件）では、同じ1行と「もう一度読み込む」を重ねて出さない
  const mattersSaid = pointedLater && fileUnsure(model.data, 'matters') === 'failed';
  const notSaid = (keys: OptionalKey[]): OptionalKey[] => (mattersSaid ? keys.filter(k => k !== 'matters') : keys);
  const target = watchTarget(model, st.view === 'watch' ? st.arg : '');
  // 前回からの変化を言い切るのに要るファイルが、まだ届いていない・読めなかった
  const needs = watchNeeds(w);
  const waits = fileWaits(model.data, needs);
  const unsure = waits.waiting.length + waits.failed.length > 0;
  const state = bandState(sum.changes.length, watching, { waiting: waits.waiting.length, failed: waits.failed.length }, { seen: w.seen, checkedAt: model.watchIndex.checkedAt });

  const previewId = preview?.id;
  const moving = useMemo(
    () => movingMatters(model.matters, m => watchedIds.has(m.id) || m.id === previewId || allBegun(m, model.upById, today)),
    [model, watchedIds, previewId, today]
  );
  /**
   * はじめに出す候補：top の付いた案件から。足りなければ、中身が決まっていく途中の案件も（法案がつぎつぎに公布された週は、
   * top の付いた案件が1つか2つになる）。どちらも無ければ、いま動いている案件から
   */
  const suggested = useMemo(() => {
    const first = moving.filter(m => m.top || isDeciding(m));
    return (first.length ? first : moving).slice(0, START_LIMIT);
  }, [moving]);
  const examples = useMemo(() => exampleConditions(model.watchIndex, today, model.themeName, st.pf, w.conds), [model, today, st.pf, w.conds]);

  const addMatter = (id: string): void => {
    store.watchMatter(id);
    store.showWatch('wm-' + id);
  };
  const addExample = (c: Condition): void => {
    const saved = store.addCondition(c);
    if (saved) store.showWatch('ws-' + saved.id);
  };
  const canPick = starting && suggested.length > 0;

  return (
    <section className="view" id="v-watch" data-view="watch">
      <WatchBand
        sum={sum}
        state={state}
        unsure={unsure}
        notes={notSaid(needs)}
        saidBelow={mattersSaid ? needs.filter(k => k === 'matters') : []}
        onMoved={() => {
          setAllMoved(true);
          jumpTo(MOVED_ID);
        }}
        startLabel={canPick ? '案件からえらぶ' : '待ち受けを足す'}
        onStart={() => (canPick ? jumpTo('w-start') : focusLater('standInput'))}
      />
      {/* このブラウザーに保存できていないとき（「ウォッチ中」は、このタブの中だけのことになる）と、アドレスの指す案件が無いとき */}
      {(st.unsaved.includes('watch') || target.kind === 'missing') && (
        <div className="k-strip">
          <SaveNote keys={['watch']} what="ウォッチ" />
          <NotHereLine target={target} />
        </div>
      )}
      {pointedLater && (
        <Section id="w-this" headId="w-ph" title="この案件">
          <div className="w-wait" aria-busy={mattersState === 'waiting'}>
            <FileNote keys={['matters']} what="この案件" />
          </div>
        </Section>
      )}
      {preview && (
        <Section id="w-this" headId="w-ph" title="この案件" note="まだウォッチしていません">
          <Rows>
            <MatterRow
              key={preview.id}
              v={{ w: watchedMatter(preview.id, preview, model.watchIndex, w.seen), m: preview }}
              seen={w.seen}
              undo={undo}
              focusLater={focusLater}
              preview={{ onWatch: () => addMatter(preview.id), onClose: () => store.showWatch('w-mh') }}
            />
          </Rows>
        </Section>
      )}
      {sum.changes.length > 0 && <Moved changes={sum.changes} all={allMoved} setAll={setAllMoved} />}
      {starting && <Start suggested={suggested} examples={examples} notes={notSaid(['matters'])} onMatter={addMatter} onExample={addExample} />}
      <Deadlines tiles={rows.deadlines} n={sum.deadlines.length} undo={undo} />
      <Matters
        views={rows.matters}
        n={sum.matters.length}
        seen={w.seen}
        file={mattersState}
        // 追っている案件があれば、帯が案件のファイルのことを言う。何も置いていなければ「はじめに」が言う
        notes={starting || w.matters.length ? [] : notSaid(['matters'])}
        others={canPick ? null : moving}
        onAdd={addMatter}
        undo={undo}
        focusLater={focusLater}
      />
      <Stands views={rows.conds} n={sum.conds.length} examples={examples} showExamples={!starting} undo={undo} focusLater={focusLater} />
      <Section id="w-follow" headId="w-fh" title="分野をまとめて追う" n={w.follow.length || undefined} unit="つ" live note="ホームに、分野ごとの動きを出します。">
        <div className="chips" role="group" aria-label="追う分野">
          {Object.keys(model.budget.themes)
            .filter((k): k is ThemeId => isThemeId(k))
            .map(k => (
              <Chip key={k} value={k} pressed={w.follow.includes(k)} onClick={() => store.toggleFollow(k)}>
                {model.themeName(k)}
              </Chip>
            ))}
        </div>
        <P className="k-text w-notify">前回からの変化は、このサイトを開いたときに出します。メールやアプリへのお知らせはありません。</P>
      </Section>
    </section>
  );
}
