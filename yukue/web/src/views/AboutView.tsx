/**
 * このサイトについて：何のサイトか、数字と情報の出どころ（情報源ごとの記録）、出典と利用の条件、
 * 規則で作るものとAIが作るもの、できないこと、設定とプライバシー、申請を本人が行う理由。
 * 節には決まった id があり、#about/<節の id> で、その節へ移る（lib/about.ts の ABOUT_SECTIONS。移すのは App.tsx）。
 * 長い文（予算の数字の注、できないこと、プライバシー、申請を本人が行うわけ）は、一行の見出しの下にたたむ。
 * 規則で作るもの、AIが作るものも1つ1行（だれが作るかの印：規則・AI・人）にし、くわしい1文はたたむ。
 * 節へのリンクで来たときは、その節のたたんだ本文（data-deep）を開く（components/aboutSection.ts）。
 * 情報源の数と収集の日時は、ホームの「データの新しさ」と同じまとめ（lib/about.ts の collectionStatus と groupLine）から書く。
 * 出典と利用の条件の文は、リポジトリの文書とデータの source から写したもの（lib/about.ts）。
 */
import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { NewTab, SrcLink, SrcLinks } from '../components/Bits.tsx';
import { showAboutSection } from '../components/aboutSection.ts';
import { Ic } from '../components/Icons.tsx';
import { SiteOperator } from '../components/SiteOperator.tsx';
import { AiTag, KeepDates } from '../components/UpdateBits.tsx';
import { AI_PROFILE_LOCAL, AI_PROFILE_NONE, AI_PROFILE_RULE, FETCH_KIND, LAW_LINKS, LAW_NOTE, PRIVACY_LINKS, SITE_NAME, SITE_TAG, SITE_TITLE } from '../content.ts';
import { FileNote, fileNames, fileUnsure, fileWaits } from '../components/FileNote.tsx';
import { DATA_FILES, fileStatus, OPTIONAL_KEYS } from '../data/load.ts';
import { CATALOG_SOURCE_ID, heldCount, listedCount, RS_SOURCE_ID, useRunRecords, type RunRecords } from '../data/runs.ts';
import {
  ABOUT_SECTIONS,
  aboutSectionOf,
  DATA_CREDIT_RULE,
  DATA_CREDITS,
  DIET_PROCESSED,
  DIET_TERMS,
  FONT_CREDITS,
  FONT_LICENSE,
  GRANTS_PROCESSED,
  JGRANTS_PORTAL,
  collectionStatus,
  failStreak,
  groupLine,
  humanPage,
  isManual,
  latestIso,
  manualText,
  missingText,
  openFoldsOf,
  NEWS_PROCESSED,
  NEWS_TERMS,
  PUBLIC_DATA_LICENSE,
  ROUTINE_ONLY_DAYS,
  routineNote,
  routineOnlyIds,
  plainCiteName,
  sourceName,
  sourceOverview,
  sourcePage,
  sourceState,
  type AboutSectionId,
  type CollectionKey,
  type DataCredit,
  withOpenFolds
} from '../lib/about.ts';
import { AI_MARK, AI_MARKS_HEAD } from '../lib/aiMark.ts';
import { APPLY_HELPS } from '../lib/apply.ts';
import { collectedParts, collectedText, dayText, jstDayOf } from '../lib/dates.ts';
import { currentEntry, updateEntry } from '../lib/entryState.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText, routeHref } from '../state/route.ts';
import type { SourceStatus } from '../types.ts';
import '../styles/about.css';
import '../styles/updates.css';

const count = (n: number): string => n.toLocaleString('ja-JP');
/** Jグランツの情報源のID（収集システムの登録名）。受付中の補助金の数も添える */
const JGRANTS_SOURCE_ID = 'jgrants';
/** 書体のファイルを、このサイトから配っているか（VITE_YUKUE_FONTS=none で作ったときは配らない。vite.config.ts） */
const FONTS_SERVED = __YUKUE_FONTS__;

const titleOf = (id: AboutSectionId): string => ABOUT_SECTIONS.find(s => s.id === id)?.title ?? '';

/** 節。#about/<id> で移ってきたときに、フォーカスを受けられるようにしておく */
function Sec({ id, children }: { id: AboutSectionId; children: ReactNode }) {
  return (
    <section className="note-sec about-sec" id={id} tabIndex={-1} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{titleOf(id)}</h2>
      {children}
    </section>
  );
}

/** だれが作るか（規則で作るもの、AIが作るものの節の印） */
type Maker = 'rule' | 'ai' | 'human';
const MAKER_LABEL: Record<Maker, string> = { rule: '規則', ai: 'AI', human: '人' };

interface FoldItem {
  head: string;
  body?: ReactNode;
  /** 見出しの前に出す、だれが作るかの印 */
  by?: readonly Maker[];
}

/** AIの提供元に送ることについて参照した資料（「設定とプライバシー」の、AIに送ることの項目の本文の下） */
function PrivacyLinks() {
  return (
    <span className="note-links about-fd-links">
      <span className="src note-links-l">参照した資料</span>
      <SrcLinks links={PRIVACY_LINKS} />
    </span>
  );
}

/** たたんだ本文の、はじめの開き方と、開いた・たたんだことの覚え方（AboutView の useFolds） */
interface Folds {
  startsOpen: (name: string, deep: boolean) => boolean;
  note: (name: string, open: boolean) => void;
}
const FoldsContext = createContext<Folds>({ startsOpen: () => false, note: () => undefined });

/**
 * たたんだ本文1つ。name は、画面の中でひとつだけの名前（節の id から始める）。
 * deep：節へのリンク（#about/節）で来たときに開くもの（components/aboutSection.ts も data-deep を見る）
 */
function Fold({ name, deep = false, className, children }: { name: string; deep?: boolean; className: string; children: ReactNode }) {
  const folds = useContext(FoldsContext);
  const [open] = useState(() => folds.startsOpen(name, deep));
  return (
    <details className={className} data-deep={deep ? 'true' : undefined} open={open} onToggle={e => folds.note(name, e.currentTarget.open)}>
      {children}
    </details>
  );
}

/**
 * どの本文が開いているかを、履歴の項目に覚える（lib/about.ts の openFoldsOf）。「戻る」・読み込み直しで来たときは、離れたときに開いていた本文を、
 * はじめから開いて描く：同じ文が、同じ高さに見えるように（あとから開くと、読んでいた文が無くなり、下の節がそこへ来る）。
 * はじめて来たときは、アドレスが指す節（#about/節）の本文を開いて描く
 */
function useFolds(arg: string): Folds {
  const [first] = useState(() => ({ kept: openFoldsOf(currentEntry()), section: aboutSectionOf(argText(arg)) }));
  const open = useRef(new Set(first.kept ?? []));
  const write = (): void => {
    const names = [...open.current];
    const was = openFoldsOf(currentEntry()) ?? [];
    if (names.length !== was.length || names.some(n => !was.includes(n))) updateEntry(state => withOpenFolds(state, names));
  };
  // 画面の中で節から節へ移ると、履歴の項目が変わる。新しい項目にも、いま開いている本文を書く
  useEffect(write, [arg]);
  const [folds] = useState<Folds>(() => ({
    startsOpen: (name, deep) => open.current.has(name) || (!first.kept && deep && !!first.section && name.startsWith(`${first.section}/`)),
    note: (name, isOpen) => {
      if (isOpen) open.current.add(name);
      else open.current.delete(name);
      write();
    }
  }));
  return folds;
}

/** 一行の見出しと、その下にたたんだ本文の並び（section は節の id）。本文のないものは、一行だけ出す。節へのリンクで来たときは開く */
function FoldList({ section, items }: { section: AboutSectionId; items: readonly FoldItem[] }) {
  return (
    <ul className="about-folds">
      {items.map(it => (
        <li key={it.head}>
          {it.body ? (
            <Fold name={`${section}/${it.head}`} deep className="about-fd">
              <summary>
                {it.by && (
                  <span className="about-by">
                    {it.by.map(b => (
                      <span key={b} className="about-mk" data-by={b}>
                        {MAKER_LABEL[b]}
                      </span>
                    ))}
                    <span className="sr">：</span>
                  </span>
                )}
                {it.head}
              </summary>
              <div className="about-fd-b">{it.body}</div>
            </Fold>
          ) : (
            <p className="about-fd-one">{it.head}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 出典の一行。文の中の URL は、折り返さないリンクにする（「data.e- / gov.go.jp」と切れないように） */
function CreditLine({ c }: { c: DataCredit }) {
  const at = c.credit.indexOf(c.url);
  if (at < 0) return <span className="credit">{c.credit}</span>;
  return (
    <span className="credit">
      {c.credit.slice(0, at)}
      <a className="lnk credit-url" href={c.url} target="_blank" rel="noopener">
        {c.url}
        <NewTab />
      </a>
      {c.credit.slice(at + c.url.length)}
    </span>
  );
}

/**
 * 1つの情報源の、いちばん新しい記録（表の1行。狭い幅では札の形に並べる。data-label は、その見出し）。
 * routine は、定例の発表しか届いていない情報源（lib/about.ts の routineOnlyIds）。取れていても「取得できた」とは書かない
 */
function SourceRow({ s, listed, routine = false }: { s: SourceStatus; listed: ReactNode; routine?: boolean }) {
  const { today } = useUi();
  // 集めた日時は、どこでも同じ形と古さ（「12月17日（木）4:31（きょう）」。lib/dates.ts の collectedText）
  const lastOk = collectedText(s.lastOk, today);
  const checked = collectedParts(s.checkedAt, today);
  const streak = failStreak(s);
  const state = sourceState(s, routine);
  const page = sourcePage(s);
  return (
    <tr data-state={state}>
      <td data-label="情報源">
        {page ? (
          <a className="lnk" href={page} target="_blank" rel="noopener">
            {sourceName(s)}
            <NewTab />
          </a>
        ) : (
          sourceName(s)
        )}
      </td>
      <td data-label="取り方">{FETCH_KIND[s.kind]}</td>
      <td data-label="結果">
        {state === 'manual' ? (
          // 手で取り込むものは、取れた・失敗の代わりに、最後に取り込んだ日（失敗のわけは出さない）
          <span className="about-manual">{manualText(s, today)}</span>
        ) : state === 'routine' ? (
          <>
            <span className="st soon">定例の発表だけ</span>
            <span className="src about-sub">{`直近${ROUTINE_ONLY_DAYS}日の発表は、どれも会見・人事などの定例のものです`}</span>
          </>
        ) : (
          <>
            <span className={s.ok ? 'st open' : 'st fail'}>{s.ok ? '取得できた' : state === 'failing' ? 'つづけて失敗' : '失敗'}</span>
            {streak && <span className="src about-sub">{streak}</span>}
            {!s.ok && lastOk && <span className="src about-sub">{`最後に取得できたのは ${lastOk}`}</span>}
          </>
        )}
      </td>
      <td data-label="掲載中" className="about-num">
        {listed}
      </td>
      <td data-label="直近の確認">
        {/* 件数の行と「…に確認」の行は、表の形ではそれぞれ1行のまま（.about-nw）。札の形（狭い幅）では、
            ことばのまとまり（.about-pc：「取得 …件 ・」「新着 …件」、日付・時刻・「に確認」）の途中では折り返さず、そのあいだで折り返す（about.css） */}
        {!s.ok ? (
          '―'
        ) : s.unchanged ? (
          '変化なし'
        ) : (
          <span className="about-nw">
            <span className="about-pc">{`取得 ${count(s.fetched)}件 ・`}</span> <span className="about-pc">{`新着 ${count(s.added)}件`}</span>
          </span>
        )}
        {checked && (
          // 「12月17日（木）4:30（きょう）に確認」（lib/dates.ts の collectedText と同じ形）。表の形では1行のまま。
          // 札の形では、年・月日と曜日・時刻・古さと「に確認」のまとまりのあいだでだけ折り返す（あいだに空白も <wbr> も置かない。
          // <wbr> は折らない指定の中でも折れてしまうので、表の形の1行が崩れる。まとまりのあいだは、日本語の折り返しの決まりで折れる）
          <span className="src about-sub about-nw">
            {[...checked.day.split(/(?<=^\d{4}年)/), checked.time, `（${checked.age}）に確認`].map((w, i) => (
              <span key={i} className="about-pc">
                {w}
              </span>
            ))}
          </span>
        )}
      </td>
    </tr>
  );
}

/** 数の代わりに出す一言（読み込み中・まだない・読めなかった）と、読み直すボタン */
interface NoFigure {
  text: string;
  retry?: (() => void) | undefined;
}

/** 情報源のまとまり（何を・どう・いつ・いくつ・どこから）の札。sub は、2つめの数（支出先の法人の数など） */
function SourceCard(props: {
  title: string;
  n: string | null;
  none?: NoFigure | null;
  unit: string;
  sub?: { n: string; unit: string } | null;
  what: string;
  meta: (string | null | undefined | false)[];
  link?: { name: string; url: string } | null;
  inner?: { label: string; href: string } | null;
  failing?: boolean;
}) {
  const meta = props.meta.filter((m): m is string => !!m);
  return (
    <article className="src-card" data-failing={props.failing ? 'true' : undefined}>
      <h3>{props.title}</h3>
      {props.n != null ? (
        <p className="src-n">
          <b>{props.n}</b>
          <small>{props.unit}</small>
        </p>
      ) : (
        <p className="src-n src-none" role="status">
          <span>{props.none?.text ?? '読み込んでいます'}</span>
          {props.none?.retry && (
            <button className="lnk" type="button" onClick={props.none.retry}>
              もう一度読み込む
            </button>
          )}
        </p>
      )}
      {props.sub && (
        <p className="src-n2">
          <b>{props.sub.n}</b>
          <small>{props.sub.unit}</small>
        </p>
      )}
      <p className="src-what">{props.what}</p>
      {/* 日付と時刻と古さ（「12月17日（木）4:30」）は、狭い画面でも途中で折らない（ホーム・政策の動きと同じ KeepDates） */}
      {meta.length > 0 && (
        <p className="src-meta">
          <KeepDates text={meta.join(' ・ ')} />
        </p>
      )}
      {props.link && <SrcLink link={props.link} />}
      {props.inner && (
        <a className="lnk src-in" href={props.inner.href}>
          {props.inner.label}
        </a>
      )}
    </article>
  );
}

/**
 * 大きなデータの札の数。収集の記録の held（なければ、成功した回の件数）から読む（lib の heldCount）。
 * 記録を読んでいるあいだは「読み込んでいます」、記録が読めないときは、読み直すボタン。
 * 記録に数がないときは、そう書く（大きなファイルを読んで数えることはしない）
 */
function heldFigure(record: RunRecords['datasets'], n: number | null): { n: string | null; none: NoFigure | null } {
  if (n != null) return { n: count(n), none: null };
  if (record.state === 'loading') return { n: null, none: { text: '読み込んでいます' } };
  if (record.state === 'failed') return { n: null, none: { text: '数を読み込めませんでした', retry: record.retry } };
  if (record.state === 'absent') return { n: null, none: { text: 'まだ集めていません' } };
  return { n: null, none: { text: '数は、収集の記録にありません' } };
}

const lastOkOf = (s: SourceStatus | null, today: string): string | null => {
  const at = s ? collectedText(s.ok ? (s.checkedAt ?? s.lastOk) : s.lastOk, today) : null;
  return at ? `最後に取れたのは ${at}` : null;
};

/** 数字と情報の出どころ：まとめの数、情報源のまとまりの札、情報源ごとの記録（たたんだ表） */
function SourcesSection({ records, today }: { records: RunRecords; today: string }) {
  const { store, model } = useApp();
  const { fy, data, budget } = model;
  const status = collectionStatus(records.updates, records.datasets);
  const run = records.updates.report;
  // 定例の発表しか届いていない情報源（表の結果と、まとめの一言の両方を、これから書く）
  const routineIds = routineOnlyIds(run, model.updates);
  const routineSay = routineNote(routineIds.size);
  const big = records.datasets.report;
  const retryOf: Record<CollectionKey, (() => void) | undefined> = { updates: records.updates.retry, datasets: records.datasets.retry };

  /** 「制度をさがす」に出している、受付中の補助金の数 */
  const openGrants = filterJGrants(data.jgrants.items, { query: '', area: '' }, today).length;
  // 補助金のファイルは、起動のあとに届くことがある（届くまでは「読み込んでいます」）
  const jgStatus = fileStatus(data, 'jgrants');
  const jgNone = jgStatus.state === 'waiting' ? { text: '読み込んでいます' } : jgStatus.state === 'missing' ? { text: jgStatus.file.kind === 'absent' ? 'まだ集めていません' : '読み込めませんでした' } : null;
  /**
   * いま画面に載せている動きの数（情報源ごと）。政策の動き・さがすと同じく、定例の発表（人事・入札・会見など。
   * ふだんは出さないもの）を除いた数と、その定例の発表の数を分けて持つ
   */
  const listed = new Map<string, { shown: number; routine: number }>();
  for (const u of model.updates) {
    const n = listed.get(u.sourceId) ?? { shown: 0, routine: 0 };
    if (u.noise) n.routine++;
    else n.shown++;
    listed.set(u.sourceId, n);
  }
  const routine = model.updates.length - model.visibleUpdates.length;

  const updSources = (run?.sources ?? []).filter(s => s.id !== JGRANTS_SOURCE_ID);
  const upd = sourceOverview([updSources]);
  const jg = run?.sources.find(s => s.id === JGRANTS_SOURCE_ID) ?? null;
  const rs = big?.sources.find(s => s.id === RS_SOURCE_ID) ?? null;
  const cat = big?.sources.find(s => s.id === CATALOG_SOURCE_ID) ?? null;
  // いま載せている数は、収集の記録の held から（直近の収集が失敗しても、前の数のまま残っている）
  const rsFig = heldFigure(records.datasets, heldCount(rs, 'projects'));
  const rsPayees = heldCount(rs, 'payees');
  const catFig = heldFigure(records.datasets, heldCount(cat, 'datasets'));
  // 手で取り込むもの（refresh が manual）は、取れた・失敗の代わりに、最後に取り込んだ日を出す
  const rsManual = !!rs && isManual(rs);
  const rsFailing = !!rs && !rs.ok && !rsManual;

  const programDay = jstDayOf(latestIso(model.programs.map(p => (p.checkedAt ? `${p.checkedAt}T00:00:00+09:00` : null))));
  const programChecked = programDay ? dayText(programDay, today) : null;
  const budgetHome = budget.sources?.find(s => s.id === 'mof-budget-page') ?? null;
  const kinds = (Object.keys(FETCH_KIND) as SourceStatus['kind'][]).filter(k => status.kinds[k] > 0).map(k => `${FETCH_KIND[k]} ${status.kinds[k]}`);
  const unreadNote = status.unread.length ? '（読めなかった記録の分は、入っていません）' : '';
  // 収集の記録のほかに、読めなかったデータ・まだ届いていないデータ（収集の記録は、上の「直近の収集」で読み直せる）。
  // 読めなかったものは、そのファイルだけを読み直せる（まだ集めていないものには、読み直しは出さない）
  const missing = data.missing.filter(m => m.path !== DATA_FILES.run);
  const others = fileWaits(data, OPTIONAL_KEYS.filter(k => k !== 'run'));

  return (
    <Sec id="about-sources">
      <dl className="about-figs">
        {status.sources > 0 && (
          <>
            <div>
              <dt>情報源</dt>
              <dd>
                <b>{count(status.sources)}</b>
                <small>{`${kinds.join('・')}${unreadNote}`}</small>
              </dd>
            </div>
            <div data-failing={status.failing > 0 ? 'true' : undefined}>
              <dt>取れなかった情報源</dt>
              <dd>
                <b>{`${count(status.failing)}件`}</b>
                <small>
                  {status.failing > 0
                    ? `下の表に理由${routineSay ? `。ほかに${routineSay}` : ''}`
                    : status.loading
                      ? 'もう1つの記録を読み込んでいます'
                      : routineSay
                        ? `${routineSay}（下の表）`
                        : status.unread.length
                          ? '読めた記録の中では、どれも取れています'
                          : 'どれも取れています'}
                </small>
              </dd>
            </div>
          </>
        )}
        <div className="about-figs-when">
          <dt>直近の収集</dt>
          <dd>
            <ul className="about-runs">
              {status.groups.map(g => (
                <li key={g.key} data-state={g.state}>
                  <b>{g.label}</b>
                  <span>
                    <KeepDates text={groupLine(g, today)} />
                  </span>
                  {(g.state === 'failed' || g.state === 'absent') && retryOf[g.key] && (
                    <button className="lnk" type="button" onClick={retryOf[g.key]}>
                      もう一度読み込む
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>

      <div className="src-cards">
        {/* 数は、政策の動きの一覧と、さがすの「政策の動き」と同じ数え方（定例の発表を除く）。定例の発表の数は、その下に分けて言う */}
        <SourceCard
          title="政策の動き"
          n={count(model.visibleUpdates.length)}
          unit="件を掲載中"
          sub={routine > 0 ? { n: count(routine), unit: '件の定例の発表（人事・入札・会見など）は、ふだんは出しません' } : null}
          what={run ? `府省・官邸・国会など${count(updSources.length)}の情報源の、新着の発表（題・日付・発表元へのリンク）` : '府省・官邸・国会などの、新着の発表（題・日付・発表元へのリンク）'}
          meta={
            run
              ? [
                  (Object.keys(FETCH_KIND) as SourceStatus['kind'][])
                    .filter(k => upd.kinds[k] > 0)
                    .map(k => `${FETCH_KIND[k]} ${upd.kinds[k]}`)
                    .join('・'),
                  `新しく加わった動き ${count(run.totals.added)}件`,
                  upd.lastOk ? `最後に取れたのは ${collectedText(upd.lastOk, today)}` : null
                ]
              : [groupLine(status.groups[0]!, today)]
          }
          failing={upd.failing > 0}
        />
        <SourceCard
          title="受付中の補助金"
          n={jgNone ? null : count(openGrants)}
          none={jgNone}
          unit="件"
          what="Jグランツに出ている補助金の、名前・受付の期間・対象の地域・上限額"
          meta={[jg ? FETCH_KIND[jg.kind] : null, lastOkOf(jg, today), !!jg && !jg.ok && '直近の収集は失敗']}
          link={{ name: 'Jグランツ', url: JGRANTS_PORTAL }}
          failing={!!jg && !jg.ok}
        />
        <SourceCard
          title="事業と支出先"
          n={rsFig.n}
          none={rsFig.none}
          unit="の事業"
          sub={rsPayees != null ? { n: count(rsPayees), unit: 'の支出先（法人）' } : null}
          what="国の事業ごとの予算・執行と、お金が渡った先（行政事業レビュー）"
          meta={
            rsManual
              ? ['公開された表の取り込み（年に数回）', manualText(rs, today)]
              : ['公開された表の取り込み（年に数回、手で）', lastOkOf(rs, today), rsFailing && '直近の収集は失敗（前に取り込んだものを載せています）']
          }
          link={{ name: '行政事業レビュー見える化サイト', url: 'https://rssystem.go.jp' }}
          inner={{ label: '事業と支出先を見る', href: routeHref('projects') }}
          failing={rsFailing}
        />
        <SourceCard
          title="国のデータの目録"
          n={catFig.n}
          none={catFig.none}
          unit="件"
          what="府省などが公開しているデータの、名前・提供元・形式"
          meta={[cat ? FETCH_KIND[cat.kind] : null, lastOkOf(cat, today), !!cat && !cat.ok && '直近の収集は失敗（前に集めたものを載せています）']}
          link={{ name: 'e-Govデータポータル', url: 'https://data.e-gov.go.jp' }}
          failing={!!cat && !cat.ok}
        />
        <SourceCard
          title="お金の流れ"
          n={count(budget.sources?.length ?? 0)}
          unit="の資料"
          what={`${fy.label}の一般会計（総額・財源・使いみち・内訳・10年の推移）`}
          meta={['財務省などの資料から、人が写して照らし合わせています']}
          link={budgetHome ? { name: fy.srcChip, url: budgetHome.url } : null}
        />
        <SourceCard
          title="制度の一覧"
          n={count(model.programs.length)}
          unit="の制度"
          what="個人・事業者・団体向けの主な制度の、金額と条件"
          meta={['担当の府省などの公式ページで、人が確かめています', programChecked ? `${programChecked}までに確認` : null]}
          inner={{ label: '制度をさがす', href: routeHref('find') }}
        />
      </div>

      {(run || big) && status.sources > 0 && (
        <Fold name="about-sources/records" className="more about-fold">
          <summary>{`情報源ごとの記録を見る（${count(status.sources)}）`}</summary>
          <div className="tbl-wrap about-tbl">
            <table className="tbl wrap">
              <thead>
                <tr>
                  <th>情報源</th>
                  <th>取り方</th>
                  <th>結果</th>
                  <th className="about-num">掲載中</th>
                  <th>直近の確認</th>
                </tr>
              </thead>
              <tbody>
                {run?.sources.map(s => (
                  <SourceRow
                    key={s.id}
                    s={s}
                    routine={routineIds.has(s.id)}
                    listed={
                      <>
                        {`${count(listed.get(s.id)?.shown ?? 0)}件`}
                        {(listed.get(s.id)?.routine ?? 0) > 0 && <span className="src about-sub">{`ほかに、定例の発表 ${count(listed.get(s.id)?.routine ?? 0)}件`}</span>}
                        {s.id === JGRANTS_SOURCE_ID && !jgNone && <span className="src about-sub">{`ほかに、受付中の補助金 ${count(openGrants)}件`}</span>}
                      </>
                    }
                  />
                ))}
                {/* 掲載中は、上の札と同じく手元の件数（held）から。直近の取り込みが失敗しても、載せている数は出す */}
                {big?.sources.map(s => {
                  const n = listedCount(s);
                  return <SourceRow key={s.id} s={s} listed={n == null ? '―' : `${count(n)}件`} />;
                })}
              </tbody>
            </table>
          </div>
          <p className="cap">表は、情報源ごとの、いちばん新しい記録です。前回から中身が変わっていないときは「変化なし」と表示します。</p>
        </Fold>
      )}
      {missing.length > 0 && (
        <p className="cap about-miss" role="status" tabIndex={-1}>
          {`読み込めなかったデータ：${missing.map(missingText).join('、')}。`}
          {others.failed.length > 0 && (
            <button
              className="lnk"
              type="button"
              onClick={e => {
                // ボタンは読み直しているあいだ消えるので、フォーカスはこの行に残す
                e.currentTarget.parentElement?.focus();
                for (const k of others.failed) store.retryFile(k);
              }}
            >
              もう一度読み込む
            </button>
          )}
        </p>
      )}
      {others.waiting.length > 0 && <p className="cap about-miss" role="status">{`${fileNames(others.waiting)}を読み込んでいます…`}</p>}
    </Sec>
  );
}

export function AboutView() {
  const folds = useFolds(useUi().arg);
  return (
    <FoldsContext.Provider value={folds}>
      <AboutPage />
    </FoldsContext.Provider>
  );
}

function AboutPage() {
  const { store, model, chat } = useApp();
  const { fy, data, budget } = model;
  const records = useRunRecords(data, () => store.retryFile('run'));
  const { today } = useUi();
  const ai = chat.provider.kind === 'ai';
  const method = data.briefing?.method;
  // まとめのファイルが、まだ届いていない・読めなかったあいだは、どう作ったかが分からない（規則で選んだ、とは言わない）
  const briefLate = fileUnsure(data, 'briefing');

  // いまの # と同じ節を、目次でもう一度押したとき（# が変わらないので、ブラウザーも App.tsx も動かない）
  const onToc = (e: MouseEvent<HTMLAnchorElement>, id: AboutSectionId): void => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (window.location.hash !== e.currentTarget.getAttribute('href')) return;
    e.preventDefault();
    showAboutSection(id, !prefersReducedMotion());
  };

  return (
    <section className="view about" id="v-about" data-view="about">
      <header className="vh about-head">
        <p className="eyebrow">{SITE_TITLE}</p>
        <h1 className="vt">このサイトについて</h1>
        <ul className="about-lines">
          <li>国のお金（予算）のゆくえと政策の動きを、府省などが公表した資料から集めて、ひと目で分かる形にしています。</li>
          <li>予算や政策の動きを知りたい人と、使える制度や補助金をさがす人のためのサイトです。</li>
          <li>{`登録もログインもいりません。${SITE_TAG ? `「${SITE_NAME}」は仮の名前です。` : ''}`}</li>
          <li>国や府省の公式のサイトではありません。大事なことは、リンク先の公式の資料で確かめてください。</li>
        </ul>
        <SiteOperator />
      </header>

      <nav className="about-toc" aria-label="このページの中">
        <ol>
          {ABOUT_SECTIONS.map(s => (
            <li key={s.id}>
              <a href={routeHref('about', s.id)} onClick={e => onToc(e, s.id)}>
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="notes">
        <SourcesSection records={records} today={today} />

        <Sec id="about-credits">
          <p>{`府省などの発表と、事業・目録のデータは、${PUBLIC_DATA_LICENSE.name}で使っています。`}</p>
          <p className="credit-lic">
            <SrcLink link={PUBLIC_DATA_LICENSE} />
          </p>
          <Fold name="about-credits/site" className="more credit-docs">
            <summary>このサイトの画面やデータを使うとき</summary>
            <p className="credit-sub">{DATA_CREDIT_RULE}</p>
          </Fold>
          <dl className="kv">
            {DATA_CREDITS.map(c => (
              <div key={c.url}>
                <dt>{c.name}</dt>
                <dd>
                  <CreditLine c={c} />
                  <Fold name={`about-credits/${c.url}`} className="more credit-docs">
                    <summary>使う条件と、加工</summary>
                    <p className="credit-sub">{`使う条件：${c.license}`}</p>
                    <p className="credit-sub">{`${SITE_NAME}では、${c.processed}。`}</p>
                  </Fold>
                </dd>
              </div>
            ))}
            <div>
              <dt>お金の流れ（予算の数字）</dt>
              <dd>
                <span>財務省などが公表した資料から、人が写しています。</span>
                <Fold name="about-credits/budget" className="more credit-docs">
                  <summary>{budget.sources?.length ? `くわしく・使った資料（${count(budget.sources.length)}）` : 'くわしく'}</summary>
                  <p className="credit-sub">{fy.dataNote}</p>
                  {!!budget.sources?.length && (
                    <ul>
                      {budget.sources.map(s => {
                        const url = humanPage(s.url);
                        return <li key={s.id}>{url ? <SrcLink link={{ name: plainCiteName(s.name), url }} /> : <span className="credit-sub">{plainCiteName(s.name)}</span>}</li>;
                      })}
                    </ul>
                  )}
                </Fold>
              </dd>
            </div>
            <div>
              <dt>政策の動き</dt>
              <dd>
                <span>府省・機関などが公開している新着の発表です。動きごとに、発表元のページへのリンクを付けています。</span>
                <Fold name="about-credits/news" className="more credit-docs">
                  <summary>{`使う条件と、加工（${count(NEWS_TERMS.length)}のサイト）`}</summary>
                  <p className="credit-sub">{`${SITE_NAME}では、${NEWS_PROCESSED}。`}</p>
                  <p className="credit-sub">{`次のサイトは、どれも${PUBLIC_DATA_LICENSE.name}を使っています（それぞれの、利用の条件のページを開きます）。`}</p>
                  <ul className="credit-sites">
                    {NEWS_TERMS.map(t => (
                      <li key={t.url}>
                        <SrcLink link={t} />
                      </li>
                    ))}
                  </ul>
                  <p className="credit-sub">府省の別のサイト（食品安全委員会・林野庁など）の発表も入ります。使う条件は、それぞれのサイトにあります。</p>
                </Fold>
              </dd>
            </div>
            <div>
              <dt>国会の議案</dt>
              <dd>
                <span>{`${DIET_TERMS.name}から集めています。${DIET_PROCESSED}。`}</span>
                <SrcLink link={{ name: `${DIET_TERMS.name}の決まり`, url: DIET_TERMS.url }} />
              </dd>
            </div>
            <div>
              <dt>受付中の補助金</dt>
              <dd>
                <span>Jグランツ（補助金の一覧）から集めています。</span>
                <SrcLink link={{ name: 'Jグランツ', url: JGRANTS_PORTAL }} />
                <Fold name="about-credits/jgrants" className="more credit-docs">
                  <summary>使う条件と、加工</summary>
                  <p className="credit-sub">使う条件は、Jグランツのサイトで確かめてください。</p>
                  <p className="credit-sub">{`${SITE_NAME}では、${GRANTS_PROCESSED}。`}</p>
                </Fold>
              </dd>
            </div>
            <div>
              <dt>制度の一覧</dt>
              <dd>担当の府省などの公式ページです。制度ごとに、確かめたページへのリンクを付けています。</dd>
            </div>
            <div>
              <dt>書体</dt>
              <dd>
                {FONTS_SERVED ? (
                  <>
                    <span>{`${FONT_CREDITS.map(f => f.name).join('・')}。どれも ${FONT_LICENSE.name} の書体で、このサイトから配っています。`}</span>
                    <Fold name="about-credits/fonts" className="more credit-docs">
                      <summary>著作権の表示</summary>
                      <ul>
                        {FONT_CREDITS.map(f => (
                          <li key={f.name} className="credit-sub">{`${f.name}：${f.copyright}`}</li>
                        ))}
                      </ul>
                    </Fold>
                    <SrcLink link={FONT_LICENSE} />
                  </>
                ) : (
                  <span>書体のファイルは配っていません。お使いの端末にある書体で表示します。</span>
                )}
              </dd>
            </div>
          </dl>
        </Sec>

        <Sec id="about-rules">
          {/* 1つ1行（だれが作るかの印と、何か）。くわしい1文は、たたんでおく */}
          <FoldList
            section="about-rules"
            items={[
              { head: '種類・分野・段階・重要度', by: ['rule'], body: '発表の題と発表元から、決まった規則で付けています（段階・金額・重要度は、集めたときの説明の文も読みます）。段階は、題か説明に段階を言うことばがあるときと、閣議で決めた・了解した案件にだけ付け、分からないときは付けません。規則なので、取りこぼしや誤りがあります。' },
              {
                head: '動きのまとめ',
                // 待っている・読めなかったあいだは、印を付けず、本文は「読み込んでいます…」か「読み込めませんでした」と読み直し
                by: briefLate ? undefined : method === 'ai' ? ['rule', 'ai'] : method === 'curated' ? ['human'] : ['rule'],
                body: briefLate ? (
                  <FileNote keys={['briefing']} />
                ) : method === 'ai' ? (
                  `直近の動きから規則で選び、AIが短い文にまとめています（「${AI_MARK}」の札）。`
                ) : method === 'curated' ? (
                  '人が選んで、短い文にしています。'
                ) : (
                  '直近3日の動きから、重要度の高いものを規則で選んでいます。'
                )
              },
              {
                head: AI_MARKS_HEAD,
                by: ['ai'],
                // 札そのものを見せる（画面の札と同じ形。ここでは説明の中なのでリンクにしない）。札のリンクは、どの画面からもこの節へ来る
                body: (
                  <>
                    <span className="about-ai">
                      <AiTag />
                      <AiTag kind="arranged" />
                      <AiTag kind="made" />
                    </span>
                    札の付いた題・要約と、資料のポイントは、AIが発表のページと資料から作りました。札は、AIが書いた題や文と、AIがまとめた「まだ決まっていないこと」の点の、すぐあとに付けています。札のないものは、発表元の文か、人が書いた文です。
                  </>
                )
              },
              {
                head: '「AIに聞く」の答え',
                by: ai ? ['ai'] : ['rule'],
                body: ai
                  ? 'AIが、このサイトのデータを調べて、出典を付けて答えます。'
                  : 'いまは、AIではなく、決まった規則で答える「かんたん応答」です。AIのサーバーにつないだときは、AIが出典を付けて答えます。'
              },
              { head: '制度の条件', by: ['human'], body: '条件は、人が公式ページで確かめて書き、確かめた日を制度ごとに出しています。' },
              { head: '設定に合うかどうか', by: ['rule'], body: 'マイページの設定と制度の条件を、規則で見くらべています。結果は目安です。' },
              { head: 'お金の流れの数字', by: ['human'], body: '人が財務省などの資料から写し、資料の表と照らし合わせています。' }
            ]}
          />
        </Sec>

        <Sec id="about-limits">
          <FoldList
            section="about-limits"
            items={[
              { head: '集めていない府省があります', body: '経済産業省・外務省・公正取引委員会は、自動での取得を断っているため、集めていません。経済産業省の補助金は、Jグランツから一部が入ります。' },
              { head: '動きが載るまで、半日ほどかかることがあります', body: '動きは毎日2回（6:17と18:17）集める決まりですが、止まることがあります。発表から載るまで、半日ほどかかることもあります。' },
              { head: '事業と支出先は、国の予算の一部です', body: '事業と支出先は、行政事業レビューの対象の事業だけで、国の予算全体ではありません。使ったお金（執行額）は、前の年度の分です。年に数回、手で取り込みます。' },
              { head: '予算の資料と事業のシートは、足しても合いません', body: '予算の資料（財務省）と事業のシート（行政事業レビュー）は、数え方がちがうため、足しても合いません。支出先の金額は、段階が重なると二重に数えることがあります。' },
              { head: '設定に合うかどうかは、目安です', body: '公式の条件を、設定で分かる範囲に簡単にして見くらべています。申請の前に、公式の案内で確かめてください。' }
            ]}
          />
        </Sec>

        <Sec id="about-privacy">
          <FoldList
            section="about-privacy"
            items={[
              {
                head: 'アカウントはありません',
                body: 'マイページの設定、ウォッチ、追っている分野、申請の準備の記録は、このブラウザーの中にだけ保存します。ほかの端末へは、マイページの「ファイルに保存」で作ったファイルを、移した先の「ファイルから読み込む」で読み込んで移します。'
              },
              // AIの提供元に送ることについて参照した資料（個人情報保護委員会）は、この項目の下に
              ai
                ? {
                    head: '「AIに聞く」の質問は、このサイトのサーバーに送ります',
                    body: (
                      <>
                        質問すると、それまでの会話と、いま見ている画面の情報を、このサイトのサーバーに送ります。サーバーは、それを Anthropic 社のAIに送って答えを作ります。
                        <PrivacyLinks />
                      </>
                    )
                  }
                : {
                    head: '「AIに聞く」は、いまはどこにも送りません',
                    body: (
                      <>
                        いまは「かんたん応答」で、この端末の中で答えます。AIのサーバーにつないだときは、それまでの会話と、いま見ている画面の情報をサーバーに送り、サーバーが Anthropic 社のAIに送って答えを作ります。
                        <PrivacyLinks />
                      </>
                    )
                  },
              // AIのサーバーにつないでいない作りでは、出していない切りかえの名前を言わない
              ai
                ? { head: '設定の要約は、オンにしたときだけ送ります', body: `${AI_PROFILE_RULE}${AI_PROFILE_LOCAL}AIに下書きを頼むときは、下書きの問いへの答えも送ります。` }
                : { head: '設定は、このブラウザーの外に出ません', body: `${AI_PROFILE_NONE}合う制度の判定と、かんたん応答は、このブラウザーの中で設定を使います。` },
              { head: 'サーバーは、会話も設定も保存しません', body: 'サーバーは、会話・設定の要約・下書きの答えを保存しません。記録（ログ）にも、その中身と、接続元のアドレスは書きません。' },
              FONTS_SERVED
                ? { head: '書体も、このサイトから配っています', body: '見に来た人のアドレスを、書体のためにほかの会社へ送ることはありません。' }
                : { head: '書体のファイルは配っていません', body: 'お使いの端末にある書体で表示します。書体のために、ほかの会社へつなぐことはありません。' }
            ]}
          />
        </Sec>

        <Sec id="about-apply">
          <ul className="about-list">
            {/* どの制度にも言えることだけ（申請の準備の画面の頭の1文と同じことば：lib/apply.ts の APPLY_HELPS） */}
            <li>{`「申請の準備」は、${APPLY_HELPS}マイページの設定と、準備で入れた答えは、このブラウザーの中に保存します。`}</li>
            <li>このサイトから申請を送ることはしません。提出は、本人が公式の窓口で行います。</li>
          </ul>
          <FoldList section="about-apply" items={[{ head: '提出は本人が行う：そのわけ', body: LAW_NOTE }]} />
          <p className="note-links">
            <span className="src note-links-l">参照した資料</span>
            <SrcLinks links={LAW_LINKS} />
          </p>
        </Sec>
      </div>
      <p className="about-up">
        <a className="lnk" href={routeHref('home')}>
          <Ic name="home" />
          ホームへ
        </a>
      </p>
    </section>
  );
}
