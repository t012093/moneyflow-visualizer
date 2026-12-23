/**
 * ウォッチ：あとで知りたいことを置いておく場所。
 *   上：前回からの動き（前回「確認しました」を押してからの変化の数と、その中身）。何も置いていないときは、はじめの一歩
 *   アドレスが、まだウォッチしていない案件を指しているとき（#watch/案件）は、いちばん上に、その案件の中身を出す
 *   左：追っている案件（段階の線が主役。くわしい中身はたたむ）と、ほかに動いている案件
 *   右：待ち受け（ことばを条件にして、合うものを待つ）と、締切
 *   下：分野をまとめて追う、知らせ方
 * 中身はこの端末にだけ保存する（state/store.ts の watch）。規則は lib/watch.ts。
 * 案件のファイル（data/matters.json）は、起動のあとに届くことがある。届くまで・読めなかったときは、追っている案件を
 * 「見当たりません」とは言わず、読み込んでいる・読めなかったと書く（「見当たりません」は、読めたファイルに無いときと、ファイルがまだ無いときだけ）。
 */
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Chip, Dot, SrcLink, SrcLinks } from '../components/Bits.tsx';
import { FileNote, fileNames, fileUnsure, fileWaits, LoadFailed, watchNeeds } from '../components/FileNote.tsx';
import { CutPast } from '../components/FindBits.tsx';
import { Ic, type IconName } from '../components/Icons.tsx';
import { revealElement } from '../components/reveal.ts';
import { NotHereLine } from '../components/States.tsx';
import { SaveNote } from '../components/Unsaved.tsx';
import { AiAfter, AiTag, CallChip, CallCut, KeepDates, LINE_CLASS, phraseParts, Phrases, StageMark, stepForm, stoppedStep, UNDATED_MARK, UNRECORDED_MARK } from '../components/UpdateBits.tsx';
import { focusKept, say } from '../components/viewFocus.ts';
import { DeadlineButton, OpenPoints, THEME_SCOPE_NOTE } from '../components/WatchBits.tsx';
import { isThemeId, typeInfo } from '../content.ts';
import { fileStatus, type OptionalKey } from '../data/load.ts';
import { AI_ARRANGED_TEXT, AI_MARK_TEXT } from '../lib/aiMark.ts';
import { callProgram } from '../lib/callProgram.ts';
import { collectedText, dayCompact, dayText, deadlineLabel, eventDateLabel, farDeadline, leftText, trackDate } from '../lib/dates.ts';
import { cutoffOf, statusWord } from '../lib/find.ts';
import { hasStages, isDeciding, isMoving, nextWord } from '../lib/matters.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { grantUntil } from '../lib/jgrants.ts';
import {
  BASIS,
  CHANGE_LABEL,
  COND_FIELDS,
  COND_LABELS,
  deadlineRank,
  endLabel,
  dropFromCond,
  dropWords,
  exampleConditions,
  gapNote,
  hasWatches,
  hitsOf,
  isFreshEvent,
  isSavable,
  noAudNote,
  readCond,
  standPhrase,
  stoppedState,
  type ChangeKind,
  type Candidate,
  type Condition,
  type CondField,
  type CondView,
  type DeadlineTile,
  type Hit,
  type WatchChange,
  type WatchState,
  type WatchSummary,
  type WordGroupFact,
  type WordsOff,
  wordMissMoreText,
  wordMissesOf,
  wordMissText,
  wordMissWholeText,
  wordLines,
  wordSets
} from '../lib/watch.ts';
import { aiWritten, callDetail, matterAi, matterCall, matterStage, noStageText, safeLinks, stepLabel } from '../lib/updates.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText } from '../state/route.ts';
import type { AppStore } from '../state/store.ts';
import { watchTarget } from '../state/target.ts';
import type { Matter, MatterNext, ThemeId } from '../types.ts';
// 締切の札で、制度のカードと同じ手順の期限の札（.fd-cut・.fd-cutpast）を使う
import '../styles/find.css';
import '../styles/watch.css';

const KICON: Record<ChangeKind, IconName> = { matter: 'eye', cond: 'bell', deadline: 'clock' };
/** 待ち受けに合ったものを、はじめに出す数 */
const HIT_LIMIT = 4;
/** 「ほかに動いている案件」に出す数 */
const MORE_LIMIT = 8;
/** はじめの一歩の候補を、はじめに並べる数（残りは「ほかのN件も見る」で開く） */
const SUGGEST_LIMIT = 6;

/**
 * はじめの一歩の候補の順：次の節目の記録（Matter.next：何が、いつごろ起きるか）がある案件を先に、ないものをそのあとに（それぞれの中は、
 * 渡された順）。成立したあと公布・施行の時期の記録が無い法律ばかりを先に並べて、これから政府案が決まる予算のように、次に起きることの
 * 記録がある案件を隠さない。時期の目安（「例年は12月下旬」）はことばなので、日付として比べて並べることはしない
 */
export function suggestOrder<T extends Pick<Matter, 'next'>>(list: readonly T[]): T[] {
  return [...list.filter(m => !!m.next), ...list.filter(m => !m.next)];
}

/** 数の小さな丸（画面の読み上げでは「N件」） */
function Count({ n }: { n: number }) {
  return n > 0 ? (
    <span className="w-cnt">
      {n}
      <span className="sr">件</span>
    </span>
  ) : null;
}

/** 1文目だけ（カードの「ひとことで」） */
const firstSentence = (s: string | undefined): string => (s ? (/^.+?。/.exec(s)?.[0] ?? s) : '');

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

/** 案件の種類の呼び名。段階のない発表から作った案件は、もとの動きの種類（発表）を出す */
function useTypeOf(): (m: Matter) => { n: string; i: IconName } {
  const { model } = useApp();
  return m => typeInfo(model.upById.get(m.id)?.type ?? m.type);
}

export function WatchView() {
  const { store, model } = useApp();
  const st = useUi();
  const sum = store.watchSummary();
  const w = st.watch;
  const today = st.today;
  const focusLater = useFocusLater();
  const has = hasWatches(w);

  const watchedIds = useMemo(() => new Set(w.matters.map(m => m.id)), [w.matters]);
  /** アドレスが指している案件（#watch/案件）。まだウォッチしていなければ、中身をいちばん上に出す */
  const pointed = st.arg ? model.matterOf(argText(st.arg)) : null;
  const preview = pointed && !watchedIds.has(pointed.id) ? pointed : null;
  // 案件のファイルが届いているか（置かれていない・読めなかったときは、読めなかったと出す。data/load.ts）
  const mattersState = fileStatus(model.data, 'matters').state;
  const settled = mattersState === 'ready';
  /** アドレスが指している案件が、まだ届いていない・読めなかったファイルの中にあるかもしれないとき（「見つからない」とは言わない） */
  const pointedLater = !!st.arg && !pointed && !settled;
  // 読めなかった1行は、画面に1つ：「この案件」の節が案件のファイルの「読み込めませんでした」を出しているときは、
  // ほかの所（はじめに・前回からの変化・ほかに動いている案件）では、同じ1行と「もう一度読み込む」を重ねて出さない
  const mattersSaidAbove = pointedLater && fileUnsure(model.data, 'matters') === 'failed';
  const notSaid = (keys: OptionalKey[]): OptionalKey[] => (mattersSaidAbove ? keys.filter(k => k !== 'matters') : keys);
  /** そのうち、上の節がもう言っているもの（「前回からの変化」は、数を言い切れないわけだけを言う。ボタンは重ねない） */
  const saidAbove = (keys: OptionalKey[]): OptionalKey[] => (mattersSaidAbove ? keys.filter(k => k === 'matters') : []);
  /** アドレスが指している案件が、読めたファイルにも無いとき：いちばん上に1行（ウォッチの一覧は、いつもどおり下に） */
  const target = watchTarget(model, st.view === 'watch' ? st.arg : '');
  // 前回からの変化を言い切るのに要るファイルが、まだ届いていない・読めなかった
  const unsure = fileWaits(model.data, watchNeeds(w));
  const digestUnsure = unsure.waiting.length > 0 || unsure.failed.length > 0;
  const previewId = preview?.id;
  /** ほかに動いている案件：top の付いたもの、中身が決まっていく途中のもの、そのほか動いているものの順 */
  const moving = useMemo(() => {
    // 上に中身を出している案件は、候補には並べない
    const list = model.matters.filter(m => isMoving(m) && !watchedIds.has(m.id) && m.id !== previewId);
    const rank = (m: Matter): number => (m.top ? 0 : isDeciding(m) ? 1 : 2);
    return list.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map(x => x.m);
  }, [model.matters, watchedIds, previewId]);
  /**
   * はじめの一歩に出す候補：top の付いた案件（無ければ、いま動いている案件から）。次の節目の記録がある案件を先に（suggestOrder）、
   * はじめは SUGGEST_LIMIT 件まで並べ、残りの数を「ほかのN件も見る」で言って開く
   */
  const suggested = useMemo(() => {
    const top = moving.filter(m => m.top);
    return suggestOrder(top.length ? top : moving);
  }, [moving]);
  const [allSuggested, setAllSuggested] = useState(false);
  const shownSuggested = allSuggested ? suggested : suggested.slice(0, SUGGEST_LIMIT);
  const examples = useMemo(
    () => exampleConditions(model.watchIndex, today, model.themeName, st.pf, w.conds),
    [model, today, st.pf, w.conds]
  );

  const addMatter = (id: string): void => {
    store.watchMatter(id);
    store.showWatch('wm-' + id);
  };
  const addExample = (c: Condition): void => {
    const saved = store.addCondition(c);
    store.showWatch('ws-' + saved.id);
  };

  return (
    <section className="view" id="v-watch" data-view="watch">
      <header className="vh">
        <p className="eyebrow">あとで知りたいことを、ここに置いておく</p>
        <h1 className="vt">ウォッチ</h1>
      </header>
      {/* このブラウザーに保存できていないときだけ出る（「ウォッチ中」の印は、このタブの中だけのことになる） */}
      <SaveNote keys={['watch']} what="ウォッチ" />
      <div className="watch">
        <NotHereLine target={target} />
        {pointedLater && (
          <section className="w-sec" aria-labelledby="w-ph">
            <h2 className="sec-h w-h" id="w-ph">
              <Ic name="eye" />
              この案件
            </h2>
            <div className="panel wm wm-wait" aria-busy={mattersState === 'waiting'}>
              <FileNote keys={['matters']} what="この案件" />
            </div>
          </section>
        )}
        {preview && (
          <section className="w-sec" aria-labelledby="w-ph">
            <h2 className="sec-h w-h" id="w-ph">
              <Ic name="eye" />
              この案件
              <small>まだウォッチしていません</small>
            </h2>
            <MatterCard
              key={preview.id}
              m={preview}
              seen={w.seen}
              focusLater={focusLater}
              preview={{ onWatch: () => addMatter(preview.id), onClose: () => store.showWatch('w-mh') }}
            />
          </section>
        )}
        {has ? (
          <Digest sum={sum} unsure={digestUnsure} notes={notSaid(watchNeeds(w))} said={saidAbove(watchNeeds(w))} />
        ) : (
          <section className="panel w-start" aria-labelledby="w-start-h">
            <h2 className="sec-h" id="w-start-h">
              はじめに
            </h2>
            <p className="w-start-p">
              追いかけたい案件、待っている補助金や制度、申し込みの締切をここに置くと、次に開いたとき、前回から動いたことを上にまとめて出します。
            </p>
            {/* 案件のファイルが届くまで・読めなかったときは、候補を動きから作らず、そう書く（届けば、ここに候補が入る） */}
            <FileNote keys={notSaid(['matters'])} what="いま動いている案件" />
            {suggested.length > 0 && (
              <div className="w-start-g">
                <p className="d-sub">いま動いている案件から選ぶ</p>
                <div className="chips" id="w-sugg">
                  {shownSuggested.map(m => (
                    <AddMatterChip key={m.id} m={m} onAdd={addMatter} />
                  ))}
                </div>
                {suggested.length > SUGGEST_LIMIT && (
                  <div className="w-row-a">
                    <button className="mini" type="button" aria-expanded={allSuggested} aria-controls="w-sugg" onClick={() => setAllSuggested(!allSuggested)}>
                      {allSuggested ? `はじめの${SUGGEST_LIMIT}件だけにする` : `ほかの${suggested.length - SUGGEST_LIMIT}件も見る`}
                      <Ic name="chev" />
                    </button>
                  </div>
                )}
              </div>
            )}
            {examples.length > 0 && (
              <div className="w-start-g">
                <p className="d-sub">
                  待ち受けの例<small>押すと、その条件で待ち受けます</small>
                </p>
                <div className="chips">
                  {examples.map(x => (
                    <button className="chip wc w-addc" type="button" key={x.phrase} onClick={() => addExample(x.cond)}>
                      <Ic name="bell" />
                      <span>{`${x.phrase}が出たら`}</span>
                      <small>
                        <HitCount n={x.hits} grants={fileUnsure(model.data, 'jgrants')} pre="いま" />
                      </small>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="cap">締切は、「制度をさがす」と「政策の動き」の「締切をウォッチ」から置けます。</p>
          </section>
        )}

        <div className="w-grid">
          <section className="w-sec" aria-labelledby="w-mh">
            <h2 className="sec-h w-h" id="w-mh" tabIndex={-1}>
              <Ic name="eye" />
              追っている案件
              <Count n={sum.matters.length} />
              {sum.matters.some(v => v.m?.open?.length) && (
                <span className="w-legend" aria-hidden="true">
                  <span className="qchip said">未定</span>発表で「未定」
                  <span className="qchip silent">未定</span>発表に書かれていない
                </span>
              )}
            </h2>
            <div className="w-list">
              {sum.matters.map(v =>
                v.m ? (
                  <MatterCard key={v.w.id} m={v.m} seen={w.seen} focusLater={focusLater} />
                ) : settled ? (
                  <GoneMatter key={v.w.id} id={v.w.id} title={v.w.title} />
                ) : (
                  <LaterMatter key={v.w.id} id={v.w.id} title={v.w.title} failed={mattersState === 'missing'} />
                )
              )}
            </div>
            <div className="w-more-list">
              {/* 追っている案件があれば、上の「前回からの変化」が案件のファイルのことを言う */}
              {has && !w.matters.length && <FileNote keys={notSaid(['matters'])} what="ほかに動いている案件" />}
              {!sum.matters.length && (
                <p className="d-empty">
                  {has || !suggested.length
                    ? 'いま追っている案件はありません。「政策の動き」で項目を開き、「ウォッチする」を押すと、ここに並びます。'
                    : 'いま追っている案件はありません。上の候補から選ぶか、「政策の動き」で「ウォッチする」を押してください。'}
                </p>
              )}
              {(has || !suggested.length) && moving.length > 0 && (
                <>
                  <p className="d-sub">ほかに動いている案件</p>
                  <div className="chips">
                    {moving.slice(0, MORE_LIMIT).map(m => (
                      <AddMatterChip key={m.id} m={m} onAdd={addMatter} />
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>
          <div className="w-side">
            <Stands sum={sum} examples={has ? examples : []} focusLater={focusLater} />
            <Deadlines tiles={sum.deadlines} today={today} />
          </div>
        </div>

        <section className="w-sec w-how" id="w-follow" tabIndex={-1} aria-labelledby="w-fh">
          <h2 className="sec-h" id="w-fh">
            分野をまとめて追う<small>ホームに、分野ごとの動きを出します</small>
          </h2>
          <div className="chips" role="group" aria-label="追う分野">
            {Object.keys(model.budget.themes)
              .filter((k): k is ThemeId => isThemeId(k))
              .map(k => (
                <Chip key={k} pressed={w.follow.includes(k)} onClick={() => store.toggleFollow(k)}>
                  <Dot color={model.themeVar(k)} />
                  {model.themeName(k)}
                </Chip>
              ))}
          </div>
          <p className="cap w-notify-t">前回からの変化は、このサイトを開いたときに出します。メールやアプリへのお知らせはありません。</p>
        </section>
      </div>
    </section>
  );
}

/* ---------- 前回からの動き ---------- */

/** 「前回からの変化」の欄に、いま出しているもの（前に描いたときと、くらべる） */
export interface DigestShown {
  /** 変化の行 */
  rows: readonly Pick<WatchChange, 'key' | 'text' | 'of'>[];
  /** 要るファイルが届いていない・読めなかったので、言い切れない */
  unsure: boolean;
  /** 読む人が置いたもの */
  w: Pick<WatchState, 'matters' | 'conds' | 'deadlines'>;
}

/**
 * 「前回からの変化」に、読み上げることが起きたか：要るファイルが届いて言い切れるようになった・新しい行がふえた・同じ行の文が変わった
 * （日付が変わって「あと1日」が「きょうが締切です」になった、など。1つ消えて1つふえ、数が同じときも）。行が減っただけなら false。
 * 読む人が置いたもの（案件・待ち受け・締切）が変わっていれば、行が変わったのは、そのせいなので false（ほかのタブで変えたときも）
 */
export function digestNews(was: DigestShown, now: DigestShown): boolean {
  if (now.unsure || was.w.matters !== now.w.matters || was.w.conds !== now.w.conds || was.w.deadlines !== now.w.deadlines) return false;
  if (was.unsure) return true;
  const before = new Map(was.rows.map(r => [r.key, r]));
  return now.rows.some(r => {
    const b = before.get(r.key);
    return !b || b.text !== r.text || b.of !== r.of;
  });
}

/**
 * 「前回からの変化」の欄の読み上げ：いくつあるかの1文（sentence）だけを、お知らせの欄（components/viewFocus.ts の say）で言う。言うのは、
 * 要るファイルが届いて言い切れるようになったとき・行がふえたか文が変わったとき（digestNews）・「確認しました」を押したとき
 * （返す関数で知らせる）。読む人がウォッチを足した・やめたときは、件数や行が変わっても言わない：押したことの知らせ（「…のウォッチを
 * やめました」「待ち受け「…」をやめました」）が、同じ欄で言う（stopHere・stopAndSay）。欄そのものは読み上げの欄にしない
 * （行が1つ変わるだけで、欄の行をどれも読み上げてしまう）
 */
function useDigestSay(rows: readonly WatchChange[], unsure: boolean, sentence: string): () => void {
  const { watch: w } = useUi();
  const before = useRef<DigestShown>({ rows, unsure, w });
  const asked = useRef(false);
  useEffect(() => {
    const was = before.current;
    const now = { rows, unsure, w };
    before.current = now;
    if (unsure) return;
    if (asked.current || digestNews(was, now)) say(sentence);
    asked.current = false;
  }, [rows, unsure, sentence, w]);
  return () => {
    asked.current = true;
  };
}

/**
 * unsure：変化を言い切るのに要るファイルが、まだ届いていない・読めなかった（「変化はありません」とも、「確認しました」とも言わない）。
 * notes：そのうち、ここで「読み込んでいます」「読み込めませんでした」を言うファイル（上の節がもう言っているものは除いてある）。
 * said：上の節が、読めなかった1行と「もう一度読み込む」をもう出しているファイル。ここでは、それで変化を言い切れないことだけを言う
 * （「—」や、「確認しました」が無いわけを、この欄の中でも分かるように。同じ1行とボタンは重ねない）
 */
function Digest({ sum, unsure, notes, said }: { sum: WatchSummary; unsure: boolean; notes: OptionalKey[]; said: OptionalKey[] }) {
  const { store, model } = useApp();
  const { today } = useUi();
  const ref = useRef<HTMLElement>(null);
  const n = sum.changes.length;
  const md = dayText(sum.seenDay, today);
  const own = fileWaits(model.data, notes);
  const saidFailed = fileWaits(model.data, said).failed;
  const some = `前回${md}に見たときから、${n}件の変化があります`;
  const none = '前回見たときから、変化はありません';
  const sayNext = useDigestSay(sum.changes, unsure, n ? some : none);
  // 言い切れないわけ（ひとまとまりにして、数の横か「確認しました」の所に置く）
  const why =
    own.waiting.length + own.failed.length + saidFailed.length > 0 ? (
      <div className="wg-why">
        <FileNote keys={notes} />
        {saidFailed.length > 0 && (
          <p className="file-note" data-state="failed">
            {`${fileNames(saidFailed)}を読み込めなかったので、前回見たときからの変化を言い切れません。上の「もう一度読み込む」で、読み直せます。`}
          </p>
        )}
      </div>
    ) : null;
  return (
    <section className="panel w-digest" id="w-digest" ref={ref} tabIndex={-1} aria-label="前回からの変化">
      <div className={n ? 'wg-n' : 'wg-n z'} aria-hidden="true">
        {/* 要るファイルが届くまでは、0件とは言い切らない（読み込み中の数と同じく「—」） */}
        <b>{unsure && !n ? '—' : n}</b>
        <span>件の動き</span>
        <small>{`${md}に見てから`}</small>
      </div>
      {n > 0 ? (
        <>
          <p className="sr">{some}</p>
          <div className="rows">
            {sum.changes.map(c => (
              <ChangeRow key={c.key} c={c} />
            ))}
          </div>
          {/* まだ届いていない変化まで見たことにしないように、届くまでは「確認しました」を出さない */}
          {unsure ? (
            why
          ) : (
            <div className="d-act">
              <button
                className="btn btn-solid"
                type="button"
                onClick={() => {
                  sayNext();
                  store.markSeen();
                  ref.current?.focus();
                }}
              >
                確認しました
              </button>
            </div>
          )}
        </>
      ) : unsure ? (
        why
      ) : (
        <p className="wg-calm">
          <Ic name="check" />
          {none}
        </p>
      )}
    </section>
  );
}

function ChangeRow({ c }: { c: WatchChange }) {
  const { store } = useApp();
  const { today } = useUi();
  return (
    <button className="row" type="button" onClick={() => store.showWatch(c.target)}>
      <span className="wk on">
        <Ic name={KICON[c.kind]} />
      </span>
      <span className="row-t">
        <span className="sr">{`${CHANGE_LABEL[c.kind]}：`}</span>
        <AiAfter text={c.text} ai={c.ai?.first} />
      </span>
      {/* 札は、AIが書いた題のすぐあと（1行目でも2行目でも、その題のあと） */}
      <span className="row-s">
        <time dateTime={c.date}>{dayCompact(c.date, today)}</time>
        <AiAfter text={c.of} ai={c.ai?.second} />
      </span>
    </button>
  );
}

/* ---------- 追っている案件 ---------- */

function AddMatterChip({ m, onAdd }: { m: Matter; onAdd: (id: string) => void }) {
  const { model } = useApp();
  const { today } = useUi();
  // 公募・意見募集の段階なら、きょうの状態と日付（締切を過ぎたら「…で終了」）。
  // 同じ公募の制度に、締切より前の手順の期限があれば、そのことも（政策の動きのカードと同じ。lib/callProgram.ts）
  const call = matterCall(m, model.upById, today, u => callProgram(u, model));
  const st = matterStage(m, model.upById);
  return (
    // 手順の期限を言い足すと長くなるので、入らなければ状態を題の下の行に（日付と短いかっこ書きは折らない）。
    // 目の印と題（と札）は1つのかたまり（.w-addc-h）にして、題が長くて折り返しても、印は題の横に残す（となりの札と同じ形）
    <button className={call?.cut ? 'chip wc w-addc w-addm w-addc-cut' : 'chip wc w-addc w-addm'} type="button" id={`wa-${m.id}`} onClick={() => onAdd(m.id)}>
      <span className="w-addc-h">
        <Ic name="eye" />
        <span className="sr">ウォッチに足す：</span>
        <span>{m.title}</span>
        {matterAi(m, model.upById) && <AiTag />}
      </span>
      {/* いまの段階の印（政策の動きの行・さがすの行と同じ形とことば）。公募・意見募集は、状態の札と締切の日付 */}
      {st && (
        <span className="w-addc-s">
          <StageMark st={st} call={call} />
          {call && (
            <small>
              <KeepDates text={callDetail(call, today)} />
            </small>
          )}
        </span>
      )}
    </button>
  );
}

/**
 * 追っている案件のうち、案件のファイルが届くのを待っているもの・ファイルが読めなかったもの。
 * 「見当たりません」とは言わず、ウォッチもやめさせない。読めなかったときは、そのファイルだけを読み直せる
 * （届くと、同じ id の案件のカードに入れかわる。フォーカスは App.tsx が、同じ id のカードに移す）。
 * 名前はウォッチの控えの題。控えに、AIが書いた題の印（lib/watch.ts の WatchedMatter の ai）があれば、札を付ける（GoneMatter と同じ）
 */
function LaterMatter({ id, title, failed }: { id: string; title: string; failed: boolean }) {
  const { store } = useApp();
  const ai = !!title && !!useUi().watch.matters.find(x => x.id === id)?.ai;
  return (
    <div className="panel wm wm-wait" id={`wm-${id}`} tabIndex={-1} aria-busy={!failed}>
      <h3 className="wm-title">
        {title || id}
        {ai && <AiTag link />}
      </h3>
      {/* 読めなかったときは、どの画面とも同じ1行（components/FileNote.tsx の LoadFailed）。読み直しているあいだは、同じ行のまま待つ */}
      <LoadFailed
        what="この案件の中身"
        size="line"
        onRetry={() => {
          // フォーカスは、行ではなくカードに置く（届くと同じ id のカードに入れかわり、App.tsx がフォーカスをそこへ移す）
          document.getElementById(`wm-${id}`)?.focus();
          store.retryFile('matters');
        }}
        waiting={failed ? null : <span>この案件の中身を読み込んでいます…</span>}
      />
    </div>
  );
}

/**
 * 読めた案件のファイルに無い（か、ファイルがまだ無く、動きからも作れない）案件。名前は、ウォッチの控えの題。
 * 控えに、AIが書いた題の印（lib/watch.ts の WatchedMatter の ai）があれば、札を付ける
 */
function GoneMatter({ id, title }: { id: string; title: string }) {
  const { store } = useApp();
  const ai = !!title && !!useUi().watch.matters.find(x => x.id === id)?.ai;
  return (
    <div className="panel wm" id={`wm-${id}`} tabIndex={-1}>
      <h3 className="wm-title">
        {title || id}
        {ai && <AiTag link />}
      </h3>
      <p className="d-empty">いまのデータには見当たりません。一覧から外れたか、名前が変わったのかもしれません。</p>
      <div className="up-acts">
        <button className="qbtn" type="button" onClick={e => stopHere(e.currentTarget, store, id, `${ai ? AI_MARK_TEXT : ''}「${title || id}」`)}>
          ウォッチをやめる
        </button>
      </div>
    </div>
  );
}

/**
 * 「ウォッチをやめる」（案件のカード）：やめたあとも、ページは跳ばさない。フォーカスは、カードのあった所の近くへ
 * （次のカードの題。最後のカードなら、前のカードの題。1つも残らなければ「追っている案件」の見出し）。次のカードは、やめたカードの
 * 上の端があった高さに、前のカードと見出しは、いまの高さのまま置く（上に「はじめに」がもどって、下へずれたときも。
 * カードの上の端が上の帯に隠れるなら、帯の下へ、下へ外れるなら、題までが見える所へ：components/viewFocus.ts の focusKept）。
 * やめたことは、お知らせの欄で1回だけ言う（「前回からの変化」の数が変わっても、そちらは言わない：useDigestSay）。
 * ほかのタブで中身が変わっていて、やめなかったとき（押した所に、そう1行出る）は、何も動かさない
 */
function stopHere(btn: HTMLElement, store: AppStore, id: string, name: string): void {
  const card = btn.closest('.wm');
  const near = (el: Element | null | undefined): HTMLElement | null => (el instanceof HTMLElement && el.matches('.wm[id]') ? el : null);
  const next = near(card?.nextElementSibling);
  const prev = next ? null : near(card?.previousElementSibling);
  const to = (next ?? prev)?.id ?? 'w-mh';
  const was = (next ? card : (prev ?? document.getElementById('w-mh')))?.getBoundingClientRect().top ?? 0;
  const stale = store.getState().stale;
  store.unwatchMatter(id);
  if (store.getState().stale > stale || store.isWatching(id)) return;
  say(`${name}のウォッチをやめました`);
  requestAnimationFrame(() => {
    const box = document.getElementById(to);
    if (box) focusKept(box, was, box.querySelector<HTMLElement>('.wm-title') ?? box);
  });
}

/**
 * 待ち受け・締切の「やめる」：やめたことを、お知らせの欄で1回だけ言う（案件のカードの stopHere と同じ欄・同じことば）。
 * ほかのタブで中身が変わっていて、やめなかったときは言わない（そのことは、押した所に1行出る）
 */
function stopAndSay(store: AppStore, stop: () => void, text: string): void {
  const stale = store.getState().stale;
  stop();
  if (store.getState().stale <= stale) say(text);
}

/**
 * 案件のカード。preview を渡すと、まだウォッチしていない案件を見せる形になる
 * （id は「足す」ボタンと同じ wa-…、中身は開いておき、「ウォッチする」と「閉じる」を出す）
 */
function MatterCard(props: {
  m: Matter;
  seen: string;
  focusLater: (id: string) => void;
  preview?: { onWatch: () => void; onClose: () => void };
}) {
  const { m, seen, focusLater, preview } = props;
  const { store, chat, model } = useApp();
  const typeOf = useTypeOf();
  const [open, setOpen] = useState(!!preview);
  const { today } = useUi();
  const type = typeOf(m);
  const logId = `wlog-${m.id}`;
  const gist = firstSentence(m.qa?.what || m.summary);
  const links = safeLinks(m.links);
  const u = m.updateIds.map(id => model.upById.get(id)).find(x => x != null);
  const qa = m.qa ? ([['何が変わる', m.qa.what], ['だれに関係', m.qa.who], ['いつから', m.qa.when]] as const).filter(x => x[1]) : [];
  // 次の節目・次の段階の言い方は、かんたん応答・ウォッチの「これからのこと」と同じ（lib/matters.ts の nextWord）
  const nw = nextWord(m, today);
  // 審議が止まった案件は、次の節目の欄の代わりに「審議の状況」の欄で、その記録だけを形で出す（次の段階も、次の節目も言わない。
  // 要約が同じことを文で言うので、文はくり返さない：lib/watch.ts の stoppedState。段階の無い案件は、かんたん応答と同じく、止まったとは読まない）
  const stopped = hasStages(m) ? stoppedState(m, today) : null;
  // 公募・意見募集の段階にある案件は、きょうの状態と日付（締切を過ぎたら「…は終了」と、その日）。
  // 同じ公募の、人が確かめた制度に、締切より前の手順の期限があれば、政策の動きのカードと同じく、印の横と題の下でそのことも言う（lib/callProgram.ts）
  const call = matterCall(m, model.upById, today, x => callProgram(x, model));
  const cutProg = call?.cut ? model.programs.find(p => p.id === call.cut?.prog) : undefined;
  // 題・要約・「何が変わる」などを、AIが書いた動きから写した案件には、政策の動きと同じ札
  const ai = matterAi(m, model.upById);
  /** 詳しい中身を開いて、その中の1か所まで動かす */
  const showIn = (id: string): void => {
    setOpen(true);
    focusLater(id);
  };

  return (
    <article className="panel wm" id={`${preview ? 'wa' : 'wm'}-${m.id}`} tabIndex={-1} aria-labelledby={`wmt-${m.id}`}>
      {/* 上の段：左に種類・分野・公募の状態（狭い画面では左の中で折り返す）、右に「その後は？」（どの幅でも、どの案件でも右上の同じ所） */}
      <header className="wm-top">
        <span className="wm-meta">
          <span className="up-type">
            <Ic name={type.i} />
            {type.n}
          </span>
          <span className="wm-th">
            <Dot color={model.themeVar(m.theme)} />
            {model.themeName(m.theme)}
          </span>
          {call && (
            <span className="wm-call">
              <CallChip s={call} />
              <small>{call.line}</small>
            </span>
          )}
        </span>
        <span className="wm-acts">
          <button
            className="mini"
            type="button"
            onClick={() => {
              // AIが書いた題は、聞いた文（自分の吹き出し）に引かない（札を付けられない）。人が書いた題の答えが動かすのと同じく、
              // この案件を指してウォッチの画面を開き（store.showMatter。#watch/案件 を履歴に積むので、「戻る」で押す前の場所と、
              // 上に出していたほかの案件の中身に戻る）、「この件」で聞く（かんたん応答は、アドレスの案件として答える。
              // AIのサーバーには、画面の1行で、この案件の題が届く）。答えを待っているあいだは、人の題と同じく何もしない
              if (!ai) return void chat.ask(`「${m.title}」は、その後どうなった？`);
              if (chat.getState().busy) return;
              store.showMatter(m.id);
              void chat.ask('この件は、その後どうなった？');
            }}
          >
            <Ic name="spark" />
            <span>
              その後は？<span className="sr">（AIに聞く）</span>
            </span>
          </button>
          {preview && (
            <button className="mini wm-add" type="button" onClick={preview.onWatch}>
              <Ic name="eye" />
              ウォッチする
            </button>
          )}
        </span>
        <h3 className="wm-title" id={`wmt-${m.id}`}>
          {m.title}
          {ai && <AiTag link />}
        </h3>
        {(gist || m.amount) && (
          <p className="wm-gist">
            {m.amount && <b>{m.amount}</b>}
            {gist}
          </p>
        )}
        {/* 同じ公募の制度の、締切より前の手順の期限と、その制度を「制度をさがす」で開くリンク（政策の動きのカードと同じ1行） */}
        {cutProg && <CallCut p={cutProg} today={today} />}
      </header>
      {/* 段階の無い案件（段階の情報の無い発表1件）は、段階の線を描かず、発表であることと、その日を1行で */}
      {hasStages(m) ? (
        <StageTrack m={m} seen={seen} today={today} onEvent={i => showIn(`wev-${m.id}-${i}`)} onOpen={() => showIn(`wo-${m.id}`)} />
      ) : (
        <p className="wm-ann">{noStageText(m, today)}</p>
      )}
      <div className="wm-foot">
        <button className="mini wm-open" type="button" aria-expanded={open} aria-controls={logId} onClick={() => setOpen(!open)}>
          内容と経過を見る
          <Ic name="chev" />
        </button>
        {links.length > 0 && (
          <span className="wm-src">
            <small>一次情報</small>
            <SrcLinks links={links.slice(0, 3)} />
          </span>
        )}
      </div>
      <div className="wm-more" id={logId} hidden={!open}>
        <div className="wm-body">
          <p className="d-sub">内容{ai && <AiTag link />}</p>
          {m.summary ? <p className="wm-sum">{m.summary}</p> : !qa.length && <p className="d-empty">この案件の要約は、まだありません。</p>}
          {qa.length > 0 && (
            <dl className="qa">
              {qa.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {(u || model.useById.has(m.theme)) && (
            <div className="up-acts">
              {u && (
                <button className="btn btn-ghost" type="button" onClick={() => store.openUpdate(u.id)}>
                  <Ic name={typeInfo(u.type).i} />
                  政策の動きで読む
                </button>
              )}
              {model.useById.has(m.theme) && (
                <button className="btn btn-ghost" type="button" onClick={() => store.selectFlow(m.theme)}>
                  <Ic name="flow" />
                  お金の流れで見る
                </button>
              )}
            </div>
          )}
        </div>
        <div className="wm-cols">
          {/* 審議が止まった案件は、未定の点が1つも無ければ、この欄を出さない（これから決まることとしては読ませない。人が書いた未定の点があれば、そのまま出す） */}
          {!(stopped && !m.open?.length) && (
            <div id={`wo-${m.id}`} tabIndex={-1}>
              <p className="d-sub">まだ決まっていないこと</p>
              <OpenPoints m={m} />
            </div>
          )}
          <div className="wm-side">
            {/* 段階の無い案件には、次の節目も最後の段階も言わない（上の1行で、段階の情報が無いと言う） */}
            {hasStages(m) && (
              <div>
                {/* 審議が止まった案件は、次の節目ではなく、記録にある審議の状況：止まったことを記録した日、一覧の審議状況のことば（「参議院議了」）、
                    その出来事（「参議院で否決」）。この先のことは言わず、先の段階の記録が無いことだけを言う */}
                <p className="d-sub">{stopped ? '審議の状況' : '次の節目'}</p>
                <p className="w-next">
                  {stopped ? (
                    <>
                      {stopped.date && stopped.day && (
                        <span>
                          <time dateTime={stopped.date}>{stopped.day}</time>
                        </span>
                      )}
                      <b>{stopped.label}</b>
                      <small>{`${stopped.event ? `${stopped.event}。` : ''}この先の段階の記録はありません`}</small>
                    </>
                  ) : nw?.kind === 'next' ? (
                    <>
                      <span>{nw.when}</span>
                      <b>{nw.what}</b>
                      {nw.note && <small>{nw.note}</small>}
                    </>
                  ) : nw ? (
                    <>
                      {/* 時期は、記録から言えることだけ（記録に無いこと。成立して公布を待つ法律は、公布の日の記録が無いことと、閣議で公布を決めた日） */}
                      <b>{nw.what}</b>
                      <small>{`次の段階です。${nw.note}`}</small>
                    </>
                  ) : (
                    <small>最後の段階まで進んでいます</small>
                  )}
                </p>
              </div>
            )}
            <div>
              <p className="d-sub">これまでの経過</p>
              <ul className="wm-ev">
                {m.events
                  .map((e, i) => ({ e, i }))
                  .reverse()
                  .map(({ e, i }) => {
                    const fresh = isFreshEvent(e, model.watchIndex, seen);
                    return (
                      <li key={i} id={`wev-${m.id}-${i}`} tabIndex={-1}>
                        <time dateTime={e.date}>{eventDateLabel(e.date, today)}</time>
                        {fresh && <NewPill />}
                        {fresh ? <b>{e.text}</b> : <span>{e.text}</span>}
                        {/* 動きの要約から作った出来事の文は、その動きをAIが書いたなら、文のすぐあとに札（札の説明へのリンク） */}
                        {aiWritten(e.updateId ? model.upById.get(e.updateId) : null) && <AiTag link />}
                        <SrcLinks links={safeLinks(e.links)} />
                      </li>
                    );
                  })}
              </ul>
            </div>
          </div>
        </div>
        <div className="up-acts">
          {preview ? (
            <>
              <button className="btn btn-solid" type="button" onClick={preview.onWatch}>
                <Ic name="eye" />
                ウォッチする
              </button>
              <button className="qbtn" type="button" onClick={preview.onClose}>
                閉じる
              </button>
            </>
          ) : (
            <button className="qbtn" type="button" onClick={e => stopHere(e.currentTarget, store, m.id, `${ai ? AI_MARK_TEXT : ''}「${m.title}」`)}>
              ウォッチをやめる
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function NewPill() {
  return (
    <span className="pill-n">
      新<span className="sr">しい</span>
    </span>
  );
}

/**
 * 次の節目の段階に載せる、分かる時期の短い言い方。
 * 短い名前（s）が段階の名前と同じこと（「政府案」）しか言っていなければ、時期（「例年は12月下旬」）を、かっこの前まで出す
 */
function nextMark(next: MatterNext, step: string): string {
  const s = next.s?.trim();
  if (s && !step.includes(s) && !s.includes(step)) return s;
  return next.when.replace(/[（(].*$/, '').trim() || next.when;
}

// 段階の線の上の短い言い方を句の切れ目でだけ折る決まり（phraseParts・Phrases）は、政策の動きの段階の線（components/UpdateBits.tsx の
// StageLine）でも使うので、components/UpdateBits.tsx に置く。ここからも、これまでどおり読み込めるようにする
export { phraseParts };

/**
 * 段階の線。着いた段階（lib/updates.ts の matterStage の reached まで）のうち、日付のある記録（その段階に置いた出来事）のある段階は塗りの点で、
 * その段階に進んだ日（その段階に置いた出来事のうち、いちばん古いものの日。押すと、その出来事を開く）。記録の無い段階は、済みの形にせず、
 * 点線の輪と「記録なし」（components/UpdateBits.tsx の stepForm）。進んだ日のほかの日付は、段階の下に出さない。進んだ日の上の名前は、いつも段階そのものの名前。
 * いま立っている段階には、どの画面とも同じ、いまの段階のことば（「政府案を編成中」「参議院で審議中」）。ことばが段階の名前とちがい、
 * その段階に進んだ日があるとき（matterStage の apart：「国会審議」に進んだのは衆議院に提出した日で、「参議院で審議中」になった日ではない）は、
 * 段階の名前と進んだ日の下に、区切りの線を置いて、ことばを分けて出す。着いた段階の先で動きのある段階
 * （進めている段階）は、半分の塗りの点と点線でつなぎ、着いた段階とは分けて描く。いま立っている段階のいちばん新しい動きは「最新」と書き添える。
 * 次の節目の段階には分かる時期、まだ決まっていないことは、それが決まる段階の下に小さな札で出す
 * （塗りつぶし＝発表で「未定」とされている、点線＝発表に書かれていない）。
 * 審議が止まった案件（matterStage の stopped）は、止まった段階より先の段階を、これから進む道としては描かない
 * （前の段階とつなぐ線を引かず、点は着いていない段階と同じ、ふつうの輪。読み上げでは、その段階に進んでいないことを言う。
 * 政策の動きの段階の線・行の段階の点と同じ形：components/UpdateBits.tsx の stoppedStep）。
 */
/**
 * 段階の線の、段階に進んだ日のボタンの読み上げ（「「国会に提出」の段階に進んだ日（6月3日（水））の内容を見る」）。
 * 段階の名前は、かぎかっこに入れて「…の段階」と言う（名前が「国会に提出」のような句でも、「概算要求」のような名詞でも、同じ形で読める）
 */
const reachLabel = (step: string, day: string): string => `「${step}」の段階に進んだ日（${day}）の内容を見る`;

function StageTrack(props: { m: Matter; seen: string; today: string; onEvent: (i: number) => void; onOpen: () => void }) {
  const { m, seen, today } = props;
  const { model } = useApp();
  const st = matterStage(m, model.upById);
  if (!st) return null;
  // 審議が止まった案件には、次の節目の印を付けない（次の節目の欄の代わりの「審議の状況」の欄も、止まった記録だけを言う）
  const nextAt = m.next && !st.stopped ? m.next.at : -1;
  const open = m.open ?? [];
  /** 出来事の日付のボタン（押す前に出る文は出来事の文。AIが書いた動きから作った文なら、これまでの経過の行の札と同じく、前に［AI要約］） */
  const dateButton = (idx: number, name: string, latest: boolean) => {
    const e = m.events[idx];
    if (!e) return null;
    return (
      <button
        className={latest ? 'tk-d tk-b tk-new' : 'tk-d tk-b'}
        type="button"
        title={`${aiWritten(e.updateId ? model.upById.get(e.updateId) : null) ? AI_MARK_TEXT : ''}${e.text}`}
        aria-label={latest ? `いちばん新しい動き（${eventDateLabel(e.date, today)}）の内容を見る` : reachLabel(name, eventDateLabel(e.date, today))}
        onClick={() => props.onEvent(idx)}
      >
        {latest && <span className="tk-lt">最新</span>}
        <time dateTime={e.date}>{trackDate(e.date, today)}</time>
        {isFreshEvent(e, model.watchIndex, seen) && <NewPill />}
      </button>
    );
  };
  return (
    <ol className="life wn" style={{ '--n': st.n } as CSSProperties} aria-label="この案件の段階">
      {m.steps.map((x, i) => {
        const qs = open.filter(o => o.at === i);
        const here = i === st.at;
        const going = here && st.toward != null;
        // いま立っている段階の名前は、いまの段階のことば（ことばを分けて出すときは、段階の名前）。ほかは、状態を言わない呼び名（「公募中」→「公募」）
        const step = stepLabel(x);
        const name = here && !st.apart ? st.word : step;
        const reached = st.reachedOn[i];
        // 審議が止まった案件の、止まった段階より先の段階：これから進む道としては描かない（前の段階とつなぐ線を引かず、点は着いていない段階と同じ、ふつうの輪。
        // 政策の動きの段階の線・行の段階の点と同じ形：components/UpdateBits.tsx の stoppedStep。styles.css の .life）
        const past = stoppedStep(st, i);
        // 段階の形（済み・記録なし・いまの段階・進めている段階・止まった先）は、政策の動きの段階の線・行の段階の点と同じ決まり（components/UpdateBits.tsx の stepForm）。
        // いまの段階より前でも、日付のある記録（その段階に置いた出来事）の無い段階は、済みの形にせず、記録なしの形と「記録なし」のことば
        const form = stepForm(st, i);
        return (
          <li key={i} className={LINE_CLASS[form]} aria-current={here ? 'step' : undefined}>
            {/* 受付の、きょうの状態は、案件の上の印。折れるのは句の切れ目だけ（Phrases）。読み上げの一言は、名前の外に置く（名前の折れ方に入れない） */}
            <span className="tk-l">
              <Phrases text={name} />
            </span>
            {going && <span className="sr">（まだ着いていません。進めているところです）</span>}
            {past && <span className="sr">{past.sr}</span>}
            {/* 進んだ日は、段階そのものの名前で言う（いまの段階のことばの日ではない） */}
            {reached && dateButton(reached.idx, step, false)}
            {form === 'nr' && <span className="tk-d tk-unrec">{UNRECORDED_MARK}</span>}
            {here && st.apart && (
              <>
                {/* 審議が止まった案件のことばは、止まったことを記録した出来事（「衆議院で否決」）。この段階で起きたこととして読む */}
                <span className="sr">{st.stopped ? 'この段階で' : 'いまは'}</span>
                <span className="tk-w">
                  <Phrases text={st.word} />
                </span>
              </>
            )}
            {/* いまの段階の日付が記録に無いとき（成立させた議決の日が記録に無い法案。lib/updates.ts の undated）は、政策の動きの行の段階の印・
                さがすの行と同じことば（components/UpdateBits.tsx の UNDATED_MARK）。そのあとの「最新」の日付は、いちばん新しい記録の日で、この段階の日ではない */}
            {here && st.undated && <span className="tk-d tk-unrec">{UNDATED_MARK}</span>}
            {here && st.latest && dateButton(st.latest.idx, step, true)}
            {here && !reached && !st.latest && <span className="tk-d">いまここ</span>}
            {i === nextAt && m.next && (
              <span className="tk-x" title={m.next.when}>
                <Phrases text={nextMark(m.next, x)} />
              </span>
            )}
            {qs.length > 0 && (
              <span className="tk-q">
                <small>未定</small>
                {/*
                 * AIが整理した点（by が 'ai'）は、札のすぐあとに、一覧と同じ「AIが整理」の札。押す前に出る文と読み上げの名前にも、チャットの行と同じく添える。
                 * 札と「AIが整理」の札は1つに包む（並びが折り返しても、「AIが整理」だけが次の行に離れない）
                 */}
                {qs.map((o, k) => {
                  const ai = o.by === 'ai';
                  const chip = (
                    <button
                      className={`qchip ${o.basis}`}
                      type="button"
                      title={`${o.q}：${BASIS[o.basis]}${ai ? AI_ARRANGED_TEXT : ''}`}
                      aria-label={`まだ決まっていないこと：${o.q}（${BASIS[o.basis]}）${ai ? AI_ARRANGED_TEXT : ''}`}
                      onClick={props.onOpen}
                    >
                      {o.s || o.q}
                    </button>
                  );
                  return ai ? (
                    <span key={k} className="tk-qa">
                      {chip}
                      <AiTag arranged link />
                    </span>
                  ) : (
                    <Fragment key={k}>{chip}</Fragment>
                  );
                })}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- 待ち受け ---------- */

/** 受付中の補助金（待ち受けに合うものの一部）が、待っている・読めなかったとき、その一言（数はまだ言い切れない） */
const GRANTS_UNSURE = { waiting: '受付中の補助金は、読み込んでいます…', failed: '受付中の補助金は、読み込めませんでした' } as const;

/**
 * 待ち受けに合うものの数（「いま3件」「いま合うもの 22件」）。受付中の補助金が、待っている・読めなかったときは、
 * 読めたものだけの数なので、さがすと同じく「+」を付け（「22+件」）、わけは読み上げで言う
 */
function HitCount({ n, grants, pre }: { n: number; grants: 'waiting' | 'failed' | null; pre: string }) {
  return (
    <>
      {`${pre}${n}`}
      {grants && (
        <>
          <span aria-hidden="true">+</span>
          <span className="sr">{`（${GRANTS_UNSURE[grants]}）`}</span>
        </>
      )}
      件
    </>
  );
}

/**
 * 下書きの条件に、いまのデータで合うものの数の一言。受付中の補助金を待っている・読めなかったときは、「ありません」と言い切らない。
 * 対象を条件にしていて、だれ向けかがデータに書かれていないもの（noAud）が合うものにあれば、その数も言う
 */
export function draftCapText(hits: number, withoutArea: number, grants: 'waiting' | 'failed' | null, noAud = 0): string {
  const aud = noAudNote(noAud, hits, false) ?? '';
  if (!grants) {
    if (hits) return `いまのデータで、この条件に合うものは${hits}件です。${aud}`;
    return withoutArea
      ? `いまのデータには、この条件に合うものはありません（地域の条件をはずすと、${withoutArea}件あります）。出てきたら知らせます。`
      : 'いまのデータには、この条件に合うものはありません。出てきたら知らせます。';
  }
  const late = grants === 'waiting' ? '受付中の補助金は、読み込んでいるところなので、まだ数えていません。' : '受付中の補助金は、読み込めなかったので、数えていません。';
  if (hits) return `読み込めたデータで、この条件に合うものは${hits}件です。${aud}${late}`;
  return withoutArea
    ? `読み込めたデータには、この条件に合うものはありません（地域の条件をはずすと、${withoutArea}件あります）。${late}`
    : `読み込めたデータには、この条件に合うものはありません。${late}`;
}

function condValue(k: CondField, v: string, themeName: (t: ThemeId) => string): string {
  return k === 'theme' && isThemeId(v) ? themeName(v) : v;
}

/** ことば i が、ひとつ前のことばと同じ組（どれか1つ）か */
function orWithPrev(c: Condition, i: number): boolean {
  if (i === 0) return false;
  const sets = wordSets(c);
  const prev = c.words[i - 1];
  const cur = c.words[i];
  return sets.some(g => g.includes(prev!) && g.includes(cur!));
}

/**
 * 下書きの札の、読み上げる名前（押すと、その条件をはずす）。value は札に見せる値。
 * ことばは、ほかのことばとのつながりも言う：同じ組のことば（「か」：どれか1つ）と、別の組のことば（どれも題にあるものだけ）。
 * 見た目の「か」と「ことば」の札の分け方を、読み上げでも分かるように
 */
export function chipName(c: Pick<Condition, 'words' | 'group'>, k: CondField, i: number, value: string): string {
  if (k !== 'words') return `${COND_LABELS[k]}「${value}」をはずす`;
  const sets = wordSets(c);
  const at = sets.findIndex(g => g.includes(c.words[i] ?? ''));
  const own = sets[at] ?? [value];
  const quote = (g: readonly string[]): string => g.map(w => `「${w}」`).join('か');
  const head = own.length > 1 ? `ことば${quote(own)}のうち、「${value}」` : `ことば「${value}」`;
  const others = sets.filter((_, j) => j !== at);
  return `${head}${others.length ? `（題に${others.map(quote).join('と')}もあるものだけ）` : ''}をはずす`;
}

/** ことばの組が2つ以上あるときの一言（チャットの「どれも題にあるものだけ」と同じ）。組の中を「か」でつないでいれば、それも言う */
export function wordRelNote(c: Pick<Condition, 'words' | 'group'>): string | null {
  const sets = wordSets(c);
  if (sets.length < 2) return null;
  return `ことばは、どれも題にあるものだけ${sets.some(g => g.length > 1) ? '（「か」でつないだものは、どれか1つ）' : ''}`;
}

/** 合わないわけになっていることばの組をはずすボタンの、読み上げる名前（何をはずすか） */
export const wordMissDropName = (words: readonly string[]): string => `ことば${words.map(w => `「${w}」`).join('と')}をはずす`;

/** ことばをどれもはずすボタンの、読み上げる名前（何をはずすか。見えている文字「どれもはずす」を含む） */
export const wordMissDropAllName = (words: readonly string[]): string => `ことば${words.map(w => `「${w}」`).join('と')}を、どれもはずす`;

/**
 * 何にも合わない条件の、合わないわけになっていることばの組（2組まで。ほかは数で）と、その組をはずした条件に合う数
 * （lib/watch.ts の wordMisses・wordMissText。チャットと同じことば）。数を太く、途中で折り返さないように。
 * ボタンは、その組の札の「×」と同じことをする（はずしたあとの数が、行の数になる）。
 * はずすようにすすめはしない（まだデータに無いことばを待つのも、待ち受けの使い方）。ことばのほかに条件が無ければ、ボタンは出さない。
 * どの組を1つはずしても合うものが出ないとき（whole）は、最後の行で、ことばをどれもはずした条件に合う数を言う（ボタンは、ことばを全部はずす）
 */
function WordMissRows({ shown, more, whole, onDrop }: { shown: WordGroupFact[]; more: number; whole: WordsOff | null; onDrop: (words: string[]) => void }) {
  /** 行の文。数（「94件」）は太く */
  const line = (t: string, n: string): ReactNode => {
    const at = n ? t.indexOf(n) : -1;
    if (at < 0) return t;
    return (
      <>
        {t.slice(0, at)}
        <b>{n}</b>
        {t.slice(at + n.length)}
      </>
    );
  };
  return (
    <ul className="w-miss">
      {shown.map(f => (
        <li key={f.words.join('\n')}>
          <span>{line(wordMissText(f), f.rest === null ? '' : `${f.rest}件`)}</span>
          {f.rest !== null && (
            <button className="mini" type="button" aria-label={wordMissDropName(f.words)} onClick={() => onDrop(f.words)}>
              <Ic name="x" />
              はずす
            </button>
          )}
        </li>
      ))}
      {more > 0 && (
        <li>
          <span>{wordMissMoreText(more)}</span>
        </li>
      )}
      {whole && (
        <li className="w-miss-all">
          <span>{line(wordMissWholeText(whole.rest), `${whole.rest}件`)}</span>
          <button className="mini" type="button" aria-label={wordMissDropAllName(whole.words)} onClick={() => onDrop(whole.words)}>
            <Ic name="x" />
            どれもはずす
          </button>
        </li>
      )}
    </ul>
  );
}

function Stands(props: { sum: WatchSummary; examples: { phrase: string; cond: Condition; hits: number }[]; focusLater: (id: string) => void }) {
  const { store, model } = useApp();
  const st = useUi();
  const today = st.today;
  const [input, setInput] = useState('');
  const [draft, setDraft] = useState<Condition | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const draftRef = useRef<HTMLDivElement>(null);
  /** 下書きを描いたあとで、どこにフォーカスを移すか */
  const [draftFocus, setDraftFocus] = useState<{ to: 'save' | 'chip'; n: number } | null>(null);
  const conds = props.sum.conds;
  const draftHitList = useMemo(() => (draft ? hitsOf(draft, model.watchIndex, today, model.themeName) : []), [draft, model, today]);
  const draftHits = draftHitList.length;
  const draftNoAud = useMemo(() => draftHitList.filter(h => h.noAud).length, [draftHitList]);
  /** 地域の条件をはずしたら合うものの数（地域だけで外れているときに、そう伝える） */
  const withoutArea = useMemo(
    () => (draft && !draftHits && draft.area.length ? hitsOf({ ...draft, area: [] }, model.watchIndex, today, model.themeName).length : 0),
    [draft, draftHits, model, today]
  );
  // 受付中の補助金（待ち受けに合うものの一部）を、待っている・読めなかった：数は言い切らず、「まだ出ていません」とも言わない
  const grants = fileUnsure(model.data, 'jgrants');
  /**
   * 何にも合わないときの、合わないわけになっていることばの組と、はずしたときの数（決まりの外の言い方が、ことばとして残ったとき、どのことばのせいかを見せる）。
   * 受付中の補助金を待っている・読めなかったときは、「題にない」と言い切れないので出さない
   */
  const miss = useMemo(
    () => (draft && draft.words.length && isSavable(draft) && !draftHits && !grants ? wordMissesOf(draft, model.watchIndex, today, model.themeName) : null),
    [draft, draftHits, grants, model, today]
  );
  const placeholder = props.examples[0]?.phrase ?? exampleConditions(model.watchIndex, today, model.themeName, undefined, [], 1)[0]?.phrase ?? 'AIの補助金';
  // 集めた日時と、その古さ（どの画面でも同じ形：lib/dates.ts の collectedText）
  const checked = collectedText(model.watchIndex.checkedAt, today);

  // 下書きができたら「保存する」へ、条件をはずしたら残りの条件（無ければ「やめる」）へ、フォーカスを移す
  useEffect(() => {
    if (!draftFocus) return;
    const box = draftRef.current;
    const save = saveRef.current;
    if (draftFocus.to === 'save' && save && !save.disabled) save.focus();
    else (box?.querySelector<HTMLButtonElement>('.chips button') ?? box?.querySelector<HTMLButtonElement>('.d-act .btn-ghost'))?.focus();
  }, [draftFocus]);
  const focusDraftOn = (to: 'save' | 'chip'): void => setDraftFocus(p => ({ to, n: (p?.n ?? 0) + 1 }));

  // 入れたことばから読んだものをはずしたら、名前も残った条件から作り直す（名前が、条件より多くを約束しないように）
  const removeFromDraft = (k: CondField, i: number): void => {
    if (!draft) return;
    setDraft(dropFromCond(draft, k, i));
    focusDraftOn('chip');
  };
  // 合わないわけになっていることばの組を、行のボタンからはずす（その組の札を押したのと同じ）
  const dropWordsFromDraft = (words: readonly string[]): void => {
    if (!draft) return;
    setDraft(dropWords(draft, words));
    focusDraftOn('chip');
  };

  return (
    <section className="w-sec" id="w-stand" tabIndex={-1} aria-labelledby="w-sh">
      <h2 className="sec-h w-h" id="w-sh">
        <Ic name="bell" />
        待ち受け
        <Count n={conds.length} />
        <small>まだ出ていないものを、条件で待つ</small>
      </h2>
      <FileNote keys={['jgrants']} />
      <form
        className="w-add"
        onSubmit={e => {
          e.preventDefault();
          const v = input.trim();
          const q = standPhrase(v) || v;
          if (!q) {
            inputRef.current?.focus();
            return;
          }
          setDraft(readCond(q, st.pf));
          focusDraftOn('save');
        }}
      >
        <label className="sr" htmlFor="standInput">
          待ち受けたい条件
        </label>
        <input
          className="inp"
          id="standInput"
          ref={inputRef}
          type="text"
          maxLength={60}
          autoComplete="off"
          placeholder={`例：${placeholder}`}
          value={input}
          onChange={e => setInput(e.target.value)}
        />
        <button className="btn btn-solid" type="submit">
          条件にする
        </button>
      </form>
      <div aria-live="polite" ref={draftRef}>
        {draft && (
          <div className="w-draft">
            {/* 地域のほかに何も残っていなければ、名前も数も出さず、条件が要ることを言う（保存はできない） */}
            <p className="d-sub">
              {isSavable(draft) ? `「${draft.q}」を、この条件で待ち受けます` : '待ち受ける条件がありません'}
              {isSavable(draft) && <small>いらない条件は、押すとはずせます</small>}
            </p>
            <div className="chips">
              {COND_FIELDS.flatMap(k =>
                draft[k].map((v, i) => (
                  <button
                    className="chip wc"
                    type="button"
                    key={`${k}:${i}`}
                    aria-label={chipName(draft, k, i, condValue(k, v, model.themeName))}
                    onClick={() => removeFromDraft(k, i)}
                  >
                    {/* ことばの組の中の2つ目からは「か」（どれか1つ）。組がちがえば、別の「ことば」（どれも題に要る） */}
                    <small>{k === 'words' && orWithPrev(draft, i) ? 'か' : COND_LABELS[k]}</small>
                    {condValue(k, v, model.themeName)}
                    <Ic name="x" />
                  </button>
                ))
              )}
            </div>
            {/* ことばの札が2枚以上なら、どれも題に要ることを一言で（数の一言の .cap とは分ける） */}
            {wordRelNote(draft) && (
              <p className="d-sub">
                <small>{wordRelNote(draft)}</small>
              </p>
            )}
            <p className="cap">
              {isSavable(draft) ? draftCapText(draftHits, withoutArea, grants, draftNoAud) : '地域のほかに、種類・ことば・対象のどれか1つが要ります。上の欄に入れ直してください。'}
            </p>
            {/* 何にも合わなければ、合わないわけになっていることばと、はずしたときの数（数の一言の下に） */}
            {miss && (miss.shown.length > 0 || miss.whole) && <WordMissRows shown={miss.shown} more={miss.more} whole={miss.whole} onDrop={dropWordsFromDraft} />}
            <div className="d-act">
              <button
                className="btn btn-solid"
                type="button"
                ref={saveRef}
                disabled={!isSavable(draft)}
                onClick={() => {
                  const saved = store.addCondition(draft);
                  setDraft(null);
                  setInput('');
                  props.focusLater('ws-' + saved.id);
                }}
              >
                保存する
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  setDraft(null);
                  inputRef.current?.focus();
                }}
              >
                やめる
              </button>
            </div>
          </div>
        )}
      </div>
      {props.examples.length > 0 && !conds.length && (
        <div className="chips">
          {props.examples.map(x => (
            <button
              className="chip wc w-addc"
              type="button"
              key={x.phrase}
              onClick={() => {
                const saved = store.addCondition(x.cond);
                props.focusLater('ws-' + saved.id);
              }}
            >
              <Ic name="bell" />
              <span>{`${x.phrase}が出たら`}</span>
              <small>
                <HitCount n={x.hits} grants={grants} pre="いま" />
              </small>
            </button>
          ))}
        </div>
      )}
      <div className="w-list">
        {conds.map(cv => (
          <StandCard key={cv.cond.id} cv={cv} checked={checked} grants={grants} onRemoved={() => inputRef.current?.focus()} onReplaced={props.focusLater} />
        ))}
      </div>
      {!conds.length && <p className="d-empty">待ち受けは、まだありません。上の欄に、待ちたいものを入れてください。</p>}
    </section>
  );
}

function StandCard(props: { cv: CondView; checked: string | null; grants: 'waiting' | 'failed' | null; onRemoved: () => void; onReplaced: (id: string) => void }) {
  const { cv, checked, grants, onRemoved } = props;
  const { store, model } = useApp();
  const st = useUi();
  const [all, setAll] = useState(false);
  const { cond, hits, fresh } = cv;
  // 何にも合わない待ち受けの、合わないわけになっていることばと、はずしたときの数（下書きと同じ行。チャットで足した待ち受けは、ここではずせる）。
  // ことばのほかに条件が無いもの（はずせないもの）は、「まだ出ていません」と同じことなので出さない
  const miss = useMemo(
    () => (cond.words.length && !hits.length && !grants ? wordMissesOf(cond, model.watchIndex, st.today, model.themeName, true) : null),
    [cond, hits.length, grants, model, st.today]
  );
  // 行のボタン：その組のことばをはずした条件に置きかえる（ほかのタブが変えていたら、いまの中身を出して終える）。置きかえた待ち受けへ動く
  const dropSaved = (words: readonly string[]): void => {
    const next = dropWords(cond, words);
    if (!isSavable(next) || !store.isCurrent('watch')) return;
    store.removeCondition(cond.id);
    props.onReplaced('ws-' + store.addCondition(next).id);
  };
  // 前の読み方で保存した条件は、入れたことばより広い（せまい）ことがある。書きかえずに、ちがいを言う
  // （入れ直すと合うものが無くなるときは、入れ直すようには言わない）
  const today = st.today;
  const gap = gapNote(cond, x => hitsOf(x, model.watchIndex, today, model.themeName).length, st.pf);
  // 対象を条件にしていて、だれ向けかがデータに書かれていないものが合っていれば、その数（対象が合うものの後ろに並ぶ）
  const noAud = noAudNote(hits.filter(h => h.noAud).length, hits.length, true);
  const shown = all ? hits : hits.slice(0, HIT_LIMIT);
  const listId = `wsl-${cond.id}`;
  return (
    <article className="panel ws" id={`ws-${cond.id}`} tabIndex={-1} aria-labelledby={`wst-${cond.id}`}>
      <header className="ws-top">
        <span className={hits.length ? 'wk on' : 'wk'}>
          <Ic name="bell" />
        </span>
        <h3 className="wm-title" id={`wst-${cond.id}`}>
          {`「${cond.q}」`}
          {fresh.size > 0 && <NewPill />}
        </h3>
        <button
          className="icon-btn w-x"
          type="button"
          aria-label={`待ち受け「${cond.q}」をやめる`}
          title="やめる"
          onClick={() => {
            stopAndSay(store, () => store.removeCondition(cond.id), `待ち受け「${cond.q}」をやめました`);
            onRemoved();
          }}
        >
          <Ic name="x" />
        </button>
      </header>
      <div className="chips">
        {/* ことばは組ごとに1枚（どれも題に要る）。組の中は「か」でつなぐ（どれか1つ） */}
        {COND_FIELDS.filter(k => cond[k].length).flatMap(k =>
          (k === 'words' ? wordLines(cond) : [cond[k].map(v => condValue(k, v, model.themeName)).join('・')]).map((line, i) => (
            <span className="chip wc" key={`${k}:${i}`}>
              <small>{COND_LABELS[k]}</small>
              {line}
            </span>
          ))
        )}
      </div>
      {wordRelNote(cond) && <p className="cap">{wordRelNote(cond)}</p>}
      {cond.theme.length > 0 && <p className="cap">{THEME_SCOPE_NOTE}</p>}
      {gap && <p className="cap">{gap}</p>}
      {hits.length ? (
        <>
          <p className="w-row-m">
            <span>
              <HitCount n={hits.length} grants={grants} pre="いま合うもの " />
              {fresh.size ? `（うち前回から ${fresh.size}件）` : ''}
            </span>
          </p>
          {noAud && <p className="cap">{noAud}</p>}
          <div className="w-hits" id={listId}>
            {shown.map(h => (
              <HitRow key={h.c.key} h={h} fresh={fresh.has(h.c.key)} />
            ))}
          </div>
          {hits.length > HIT_LIMIT && (
            <div className="w-row-a">
              <button className="mini" type="button" aria-expanded={all} aria-controls={listId} onClick={() => setAll(!all)}>
                {all ? 'はじめの4件だけにする' : `ほかの${hits.length - HIT_LIMIT}件も見る`}
                <Ic name="chev" />
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="ws-none">
          {grants ? (
            // 受付中の補助金をまだ確かめていないので、「まだ出ていません」とも、確かめた時刻とも言わない（条件にするときの文とそろえる）
            <>
              <span>読み込めたデータには、合うものはありません</span>
              <small>{GRANTS_UNSURE[grants]}</small>
            </>
          ) : (
            <>
              <span>まだ出ていません</span>
              {checked && <small>{`最後に確かめた：${checked}`}</small>}
            </>
          )}
        </p>
      )}
      {miss && (miss.shown.length > 0 || miss.whole) && <WordMissRows shown={miss.shown} more={miss.more} whole={miss.whole} onDrop={dropSaved} />}
    </article>
  );
}

/**
 * 待ち受けに合った1件。題を押すと、画面の中のその件へ。
 * 同じ補助金の制度に、締切より前に済ませる手順の期限があれば、締切の札と同じに読む（この行の締切で）：
 * 期限の前は何がいつまでかの札、過ぎたら「依頼済みの人だけ」と制度のカードと同じ注意の文（受付中のようには見せない）
 */
function HitRow({ h, fresh }: { h: Hit; fresh: boolean }) {
  const { store } = useApp();
  const { today } = useUi();
  const c = h.c;
  const facts = c.prog && c.end ? { status: c.prog.status, deadline: c.end, cutoffs: c.prog.cutoffs } : null;
  const cut = facts ? cutoffOf(facts, today) : null;
  // 締切は、ほかの画面の締切と同じ形（「締切 2027年1月22日（金）・あと36日」。lib/dates.ts の deadlineLabel）。
  // Jグランツの遠い仮の締切（farDeadline）は「締切 定めなし（…）」で、あと何日かは数えず、締切のウォッチも置かない（制度をさがすのカードと同じ）
  const far = c.src === 'jgrant' && farDeadline(c.end, today);
  const due = far ? `締切 ${grantUntil(c.end, today)}` : deadlineLabel(c.end, today);
  const watchable = !!c.end && c.end >= today && !far;
  return (
    <div className="whit">
      <p className="w-row-t">
        {/* AIが書いた題なら、札はボタンの中（読み上げのボタンの名前にも「AI要約」が入る。ほかの行の題のボタンと同じ） */}
        <button className="w-lk" type="button" onClick={() => openCandidate(store, c)}>
          {c.title}
          {c.ai && <AiTag />}
        </button>
        {fresh && <NewPill />}
      </p>
      <p className="w-row-m">
        <span>{c.src === 'jgrant' ? 'Jグランツ' : c.kind}</span>
        {facts && cut?.passed && <span className="st">{statusWord(facts, today)}</span>}
        {due && (
          <span>
            <KeepDates text={due} />
          </span>
        )}
        {c.amount && <span>{c.amount}</span>}
      </p>
      {cut?.next && (
        <p className="wd-step">
          <StepChip step={cut.next} today={today} near={cut.next.left <= 7} withLeft />
        </p>
      )}
      {facts && cut?.passed && <CutPast p={facts} today={today} />}
      <p className="w-why">{h.why}</p>
      {watchable || c.url ? (
        <div className="w-row-a">
          {watchable && <DeadlineButton dkey={c.key} />}
          {c.url && <SrcLink link={{ name: c.urlName || '公式のページ', url: c.url }} />}
        </div>
      ) : null}
    </div>
  );
}

function openCandidate(store: ReturnType<typeof useApp>['store'], c: Candidate): void {
  if (c.src === 'jgrant') store.showJGrant(c.id);
  else if (c.src === 'program') store.showProgram(c.id);
  else store.openUpdate(c.id);
}

/* ---------- 締切 ---------- */

function Deadlines({ tiles, today }: { tiles: DeadlineTile[]; today: string }) {
  return (
    <section className="w-sec" id="w-dl" tabIndex={-1} aria-labelledby="w-dh">
      <h2 className="sec-h w-h" id="w-dh">
        <Ic name="clock" />
        締切
        <Count n={tiles.length} />
      </h2>
      <div className="w-list">
        {tiles.map(d => (
          <DeadlineRow key={d.key} d={d} today={today} />
        ))}
      </div>
      {!tiles.length && (
        <p className="d-empty">
          締切をウォッチしているものはありません。「制度をさがす」の「受付中の補助金（Jグランツ）」などで「締切をウォッチ」を押すと、ここに並びます。
        </p>
      )}
    </section>
  );
}

/**
 * 締切より前に済ませる手順の期限の札（制度のカードの .fd-cut と同じ形）。日付と「あと何日」は、途中で折り返さない。
 * 締切の札では大きな数があと何日かを言うので、日だけ（「…の発行依頼 12月4日（金）まで」）。
 * 待ち受けの行では、制度のカードの札と同じことば（「…の発行依頼 あと1日・12月4日（金）まで」。日付は lib/dates.ts の dayText）
 */
function StepChip({ step, today, near, withLeft = false }: { step: { what: string; date: string; left: number }; today: string; near: boolean; withLeft?: boolean }) {
  return (
    <span className={`fd-cut${near ? ' near' : ''}`}>
      <Ic name="clock" />
      <span>
        {`${step.what} `}
        {withLeft ? (
          <>
            <b className="w-nw">{step.left === 0 ? 'きょうまで' : `あと${step.left}日`}</b>
            <span className="w-nw">{`・${dayText(step.date, today)}まで`}</span>
          </>
        ) : (
          <span className="w-nw">
            <b>{eventDateLabel(step.date, today)}</b>まで
          </span>
        )}
      </span>
    </span>
  );
}

/**
 * 締切の札。大きな数は、動く日（締切より前に済ませる手順の期限がまだなら、その期限）まであと何日か。
 * 手順の期限の前は、何がいつまでかを札（制度のカードと同じ色）で添え、締切はその下に。
 * 手順の期限を過ぎて締切の前は、「あと何日」ではなく、ひとこと（「依頼済みの人だけ」）と、制度のカードと同じ注意の文。
 * Jグランツの遠い仮の締切（lib/watch.ts の far）は、大きな数の代わりに「定めなし」、締切は制度をさがすのカードと同じ文で、近さの棒は出さない
 */
function DeadlineRow({ d, today }: { d: DeadlineTile; today: string }) {
  const { store } = useApp();
  const c = d.c;
  const p = c?.prog ?? null;
  const rank = deadlineRank(d);
  const near = rank === 0 && d.left <= 7;
  const bar = Math.max(4, Math.min(100, Math.round((1 - d.left / 60) * 100)));
  /** 受付の事実。手順の期限は、この札の締切で読む（lib/watch.ts の deadlineTiles と同じ） */
  const facts = p ? { status: p.status, deadline: d.end, cutoffs: p.cutoffs } : null;
  // 人が整えた制度があれば、そのカード（手順の期限の札と説明がある）を開く。
  // 受付の終わったJグランツの補助金は「制度をさがす」の一覧に出ないので、画面の中へは開かない（公式のページだけ）
  const open = p ? () => store.showProgram(p.id) : c && !(c.src === 'jgrant' && d.left < 0) ? () => openCandidate(store, c) : null;
  return (
    <div className={`panel w-row wd${near ? ' near' : ''}${rank === 1 ? ' wd-cutpast' : ''}${rank === 2 ? ' past' : ''}`} id={`wd-${d.key}`} tabIndex={-1}>
      <span className="wd-left">
        {rank === 1 && facts ? (
          <b className="wd-t">{statusWord(facts, today)}</b>
        ) : d.far ? (
          <b className="wd-t">定めなし</b>
        ) : d.left > 0 ? (
          <>
            <small>あと</small>
            <b>{d.left}</b>
            <small>日</small>
          </>
        ) : (
          <b className="wd-t">{leftText(d.left)}</b>
        )}
        {rank === 0 && d.step && <span className="sr">{`（${d.step.what}の期限）`}</span>}
      </span>
      <div className="w-row-b">
        <p className="w-row-t">
          {/* AIが書いた題なら、札は題のボタンの中（読み上げのボタンの名前にも「AI要約」が入る） */}
          {open ? (
            <button className="w-lk" type="button" onClick={open}>
              {d.title}
              {d.ai && <AiTag />}
            </button>
          ) : (
            <>
              {d.title}
              {d.ai && <AiTag link />}
            </>
          )}
        </p>
        {/* 過ぎた手順の期限を先に、まだの手順の期限はそのあとに（札の組、制度の受付の文、チャットのことばと同じ順） */}
        {d.stepPast && facts && <CutPast p={facts} today={today} />}
        {d.step && (
          <p className="wd-step">
            <StepChip step={d.step} today={today} near={near} />
          </p>
        )}
        <p className="w-row-m">
          <span className={d.far ? 'wd-far' : undefined}>
            {'締切 '}
            {/* 日付と時刻は、間をあけずに（「12月15日（火）17時」。lib/watch.ts の endLabel と同じ形） */}
            {d.far ? <KeepDates text={grantUntil(d.end, today) ?? ''} /> : <span className="w-nw">{endLabel(d, today)}</span>}
          </span>
          {c?.amount && <span>{c.amount}</span>}
          {c?.url && <SrcLink link={{ name: c.urlName || '公式のページ', url: c.url }} />}
        </p>
      </div>
      {/* 読み上げの名前も題を引くので、AIが書いた題なら、チャットの文と同じ［AI要約］を前に（札は見えるところだけなので） */}
      <button
        className="icon-btn w-x"
        type="button"
        aria-label={`${d.ai ? AI_MARK_TEXT : ''}「${d.title}」の締切のウォッチをやめる`}
        title="やめる"
        onClick={() => {
          stopAndSay(store, () => store.toggleDeadline(d.key), `${d.ai ? AI_MARK_TEXT : ''}「${d.title}」の締切のウォッチをやめました`);
          document.getElementById('w-dl')?.focus();
        }}
      >
        <Ic name="x" />
      </button>
      {!d.far && (
        <span className="wd-bar" aria-hidden="true">
          <i style={{ width: `${bar}%` }} />
        </span>
      )}
      {p?.apply && rank < 2 && (
        <div className="w-row-a">
          <button className="mini" type="button" onClick={() => store.startApply(p.id)}>
            申請の準備へ
            <Ic name="chev" />
          </button>
        </div>
      )}
    </div>
  );
}
