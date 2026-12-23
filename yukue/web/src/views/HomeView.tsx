/**
 * ホーム。はじめての人が数秒で「何のサイトか」をつかめるように、スクロールしなくても見える所に、
 * 何のサイトかの一行、まとめてさがす欄、お金のゆくえ（8つの使いみちの帯）を出す。
 * その下に、それぞれの画面へつながる小さなまとまり：きょうの動き、ウォッチ中の動き、締切と予定、
 * 事業と支出先（収集の記録にある数。大きなファイルは読まない）・制度と補助金の数、データの新しさの一行。
 * 決まりごと（帯・締切と予定・数・新しさ）は lib/home.ts。
 */
import { useMemo, type FormEvent, type ReactNode } from 'react';
import { Chip, Dot, SrcLink } from '../components/Bits.tsx';
import { FileNote, fileWaits, LOAD_FAILED, LoadFailed, watchNeeds } from '../components/FileNote.tsx';
import { Ic } from '../components/Icons.tsx';
import { AiAfter, AiTag, KeepDates, StageMark } from '../components/UpdateBits.tsx';
import { typeInfo } from '../content.ts';
import { fileStatus, type OptionalKey } from '../data/load.ts';
import { useRunRecords, type RunRecords } from '../data/runs.ts';
import { collectionStatus, DATA_CREDITS, groupLine, JGRANTS_PORTAL } from '../lib/about.ts';
import { callProgram } from '../lib/callProgram.ts';
import { collectedText, dayCompact, dayText, parseYmd, stampJst } from '../lib/dates.ts';
import { shortSourceName } from '../lib/flowDetail.ts';
import { amountLabel, briefQuestion, briefTitle, grantCounts, homeAgenda, projectsFigure, shareText, spendingBar, type HomeAgendaRow } from '../lib/home.ts';
import { localBoxId } from '../lib/nav.ts';
import { count } from '../lib/projects.ts';
import { plainSearchArg } from '../lib/search/arg.ts';
import { aiWritten, callDetail, callState, pickByTheme, resolveBriefing, safeLinks, twinSeen, updateStage } from '../lib/updates.ts';
import { changeMeta, hasWatches } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref, textArg } from '../state/route.ts';
import type { UpdateItem } from '../types.ts';
import '../styles/home.css';

/** 「予算 ・ 国会審議 ・ 財務省」のような一行（無いものは飛ばす） */
const metaLine = (parts: (string | null | undefined)[]): string => parts.filter(Boolean).join(' ・ ');

const HOME_Q = localBoxId('home') ?? 'homeQ';

export function HomeView() {
  const { store, model } = useApp();
  const { data } = model;
  const { today } = useUi();
  // 収集の記録（政策の動きと補助金・事業と目録）。「このサイトについて」と同じものから、データの新しさを書く
  const records = useRunRecords(data, () => store.retryFile('run'));
  // 集めた日時と、その古さ（政策の動き・このサイトについて・この画面の下と同じ形：lib/dates.ts の collectedText）。
  // 何日も前のデータなら、どの幅でも最初の画面でそう分かるように、さがす欄のすぐ下に置く（320px の幅では、お金の流れの枠が最初の画面を占める）
  const collected = collectedText(data.updates.generatedAt, today);

  return (
    <section className="view home" id="v-home" data-view="home">
      <header className="home-hero">
        <h1 className="home-id">国のお金と政策の動きを、ひと目で</h1>
        <HomeSearch />
        {collected && (
          <p className="eyebrow home-asof">
            <KeepDates text={`更新 ${collected}`} />
          </p>
        )}
      </header>
      <MoneyBlock />
      <BriefBlock />
      <div className="home-low">
        <WatchBlock today={today} />
        <AgendaBlock today={today} />
      </div>
      <div className="home-figs">
        <ProjectsFigure record={records.datasets} />
        <GrantsFigure today={today} />
      </div>
      <Freshness records={records} today={today} />
    </section>
  );
}

/* ---------- まとめてさがす ---------- */

function HomeSearch() {
  const { store } = useApp();
  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem('q');
    const words = input instanceof HTMLInputElement ? input.value : '';
    store.go('search', { arg: plainSearchArg(words) });
  };
  return (
    <form className="home-sx" role="search" onSubmit={onSubmit}>
      <label className="sr" htmlFor={HOME_Q}>
        サイト全体をさがす
      </label>
      <div className="home-sx-box">
        <Ic name="search" />
        <input
          className="home-sx-inp"
          id={HOME_Q}
          name="q"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="ことばでさがす"
          aria-keyshortcuts="/"
        />
        <button className="btn btn-solid home-sx-go" type="submit">
          さがす
        </button>
      </div>
    </form>
  );
}

/* ---------- お金の流れ ---------- */

function MoneyBlock() {
  const { model } = useApp();
  const { fy, budget } = model;
  const bar = useMemo(() => spendingBar(budget), [budget]);
  const largest = bar.largest;
  const flowOf = (id: string): string => routeHref('flow', textArg(id));
  const short = (id: string, name: string): string => model.useById.get(id)?.short ?? name;
  return (
    <section className="panel home-money" aria-labelledby="homeMoneyH">
      <div className="hm-head">
        <h2 className="hm-h" id="homeMoneyH">
          <a href={routeHref('flow')}>
            お金の流れ
            <Ic name="arrow" />
          </a>
        </h2>
        <p className="hm-fy">{`${fy.label}（${fy.west}）${fy.kind}`}</p>
        {/* 金額は、お金の流れの画面と同じく公表の正確な金額から（lib/home.ts の spendingBar） */}
        <p className="hm-total">
          <b>{bar.totalAmount.num}</b>
          <small>{bar.totalAmount.unit}</small>
        </p>
        {bar.change && (
          <p className="hm-chg" data-dir={bar.change.dir}>
            <span className="hm-chg-l">前年度から</span>
            <b>{bar.change.amount}</b>
            {bar.change.rate && <span>{`（${bar.change.rate}）`}</span>}
          </p>
        )}
      </div>
      <div className="hm-chart">
        {largest && (
          <p className="hm-lead" aria-hidden="true">
            <span className="hm-lead-n">{largest.name}</span>
            <span>{`${amountLabel(largest.amount)} ・ ${shareText(largest.share)}`}</span>
          </p>
        )}
        {/* 帯は目で見るためのもの。読み上げとキーボードは、下の一覧を使う */}
        <div className="hm-bar" aria-hidden="true">
          {bar.segments.map(s => (
            <a
              key={s.id}
              className="hm-seg"
              href={flowOf(s.id)}
              tabIndex={-1}
              title={`${s.name} ${amountLabel(s.amount)}（${shareText(s.share)}）`}
              style={{ flexGrow: s.share, background: model.themeVar(s.theme) }}
            />
          ))}
        </div>
        <ul className="hm-legend" aria-label={`${fy.label}の使いみち（大きい順）`}>
          {bar.segments.map(s => (
            <li key={s.id}>
              <a href={flowOf(s.id)}>
                <Dot color={model.themeVar(s.theme)} />
                <span className="hm-ln">{short(s.id, s.name)}</span>
                <span className="hm-lv">
                  {s.amount.num}
                  <small>{s.amount.unit}</small>
                </span>
                <span className="hm-ls">{shareText(s.share)}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      {(bar.sources.total || bar.sources.change) && (
        <p className="hm-src">
          <span className="hm-src-l">出典</span>
          {bar.sources.total && <SrcLink link={{ name: fy.srcChip, url: bar.sources.total.url }} />}
          {bar.change && bar.sources.change && bar.sources.change.id !== bar.sources.total?.id && (
            <SrcLink link={{ name: `前年度との比較：${shortSourceName(bar.sources.change.name)}`, url: bar.sources.change.url }} />
          )}
        </p>
      )}
    </section>
  );
}

/* ---------- 動きのまとめ（きょうのものでなければ、その日の名前で） ---------- */

const BRIEF_FILES: readonly OptionalKey[] = ['briefing'];

/**
 * ホームの行の段階の印（政策の動きの行と同じ StageMark）。公募・意見募集は、きょうの状態の札と、締切の日付の1行
 * （同じ公募の制度の、締切より前の手順の期限がまだなら、それも。lib/updates.ts の callDetail）。段階の無い動きには出さない
 */
function RowStage({ u, today }: { u: UpdateItem; today: string }) {
  const { model } = useApp();
  // 同じ件の知らせと読み合わせた状態と締切（政策の動きのカード・さがすの行と同じ：lib/updates.ts の twinSeen）
  const seen = twinSeen(u, model.upById).item;
  const st = updateStage(seen, model.matterOf(u.id));
  if (!st) return null;
  const call = callState(seen, today, callProgram(u, model));
  return (
    <span className="home-sg">
      <StageMark st={st} call={call} />
      {call && <KeepDates text={callDetail(call, today)} />}
    </span>
  );
}

function BriefBlock() {
  const { store, chat, model } = useApp();
  const { data } = model;
  const { today } = useUi();
  const stamp = stampJst(data.updates.generatedAt);
  // まとめが届くまでは、代わりの動きも出さない（届いたときに、押せるものが入れかわらないように）。読めなかったら、代わりの動きと、そう伝える1行
  const waiting = fileStatus(data, 'briefing').state === 'waiting';
  const tops = useMemo(() => (waiting ? [] : resolveBriefing(data.briefing, model.updates).slice(0, 3)), [waiting, data.briefing, model.updates]);
  const sources = tops.reduce((n, t) => n + safeLinks(t.update.links).length, 0);
  // 見出しは、並ぶ動きの日で決める（lib/home.ts の briefTitle）。みな同じ日ならその日の言い方、いくつかの日にまたがれば「最新の動き」で、
  // 行ごとにその動きの日を出す（ほかの日の動きを「きょう」「きのう」と呼ばない）。並ぶ動きが無ければ、まとめの日（無ければ、動きを集めた日）。
  // AIに聞く質問も、同じ言い方で
  const { heading, rowDates } = briefTitle(tops.map(t => t.update.date), data.briefing?.date ?? stamp?.ymd, today);
  return (
    <section className="brief" aria-labelledby="homeBriefH">
      <div className="brief-h">
        <h2 className="sec-h" id="homeBriefH">
          {heading}
        </h2>
      </div>
      <div className="brief-list">
        {/* AIが書いた文は、文のすぐ下の1行の頭に「AI要約」の札（文は2行で切るので、札は文の中に置かない。行全体がボタンなので、札はリンクにせず、
            開いた先の政策の動きのカードに札の説明の1行：AiHelp）。
            段階は、政策の動きの行と同じ印（StageMark）。公募・意見募集は、きょうの状態の札と締切の日付
            （lib/updates.ts の callState・callDetail。同じ公募の制度の、締切より前の手順の期限も：lib/callProgram.ts）。日付は途中で折らない */}
        {tops.map(({ update: u, text, ai }) => (
          <button className="brief-item" type="button" key={u.id} id={`brief-${u.id}`} onClick={() => store.openUpdate(u.id)}>
            <Dot color={model.themeVar(u.theme)} />
            <span className="brief-t">{text}</span>
            <span className="brief-m">
              {ai && <AiTag />}
              <RowStage u={u} today={today} />
              <KeepDates text={metaLine([rowDates && parseYmd(u.date) ? dayText(u.date, today) : null, typeInfo(u.type).n, u.ministry])} />
            </span>
          </button>
        ))}
        {waiting ? <FileNote keys={BRIEF_FILES} /> : !tops.length && <p className="empty">動きのまとめは、まだありません。</p>}
      </div>
      {!waiting && <FileNote keys={BRIEF_FILES} />}
      <p className="brief-foot">
        {tops.length > 0 && <span>{`一次情報 ${sources}件にもとづく`}</span>}
        <a className="lnk" href={routeHref('updates')}>
          政策の動きをすべて見る
        </a>
        <button className="lnk" type="button" onClick={() => void chat.ask(briefQuestion(heading))}>
          このまとめについて聞く
        </button>
      </p>
    </section>
  );
}

/* ---------- ウォッチ中の動き（これまでどおり） ---------- */

function WatchBlock({ today }: { today: string }) {
  const { store, model } = useApp();
  const st = useUi();
  const sum = store.watchSummary();
  const follow = st.watch.follow;
  const followed = useMemo(() => follow.flatMap(t => pickByTheme(model.updates, t, 1, today)), [model.updates, follow, today]);
  const rowMeta = (u: UpdateItem): string => metaLine([model.themeName(u.theme), typeInfo(u.type).n]);
  // ウォッチ中の案件・待ち受け・補助金の締切は、そのファイルが届くまで（読めなかったときも）変化を言い切れない
  const needs = watchNeeds(st.watch);
  const unsure = fileWaits(model.data, needs);
  const quiet = unsure.waiting.length > 0 || unsure.failed.length > 0;
  return (
    <section className="home-watch" aria-labelledby="homeWatchH">
      {/* 見出しの名前は題だけ。補いの一言と「すべて見る」は、見出しの横に置く */}
      <div className="home-sh">
        <h2 className="sec-h" id="homeWatchH">
          ウォッチ中の動き
        </h2>
        <p className="home-sh-n">
          {sum.changes.length
            ? `前回見たときからの変化 ・ ${sum.changes.length}件`
            : hasWatches(st.watch)
              ? 'これからの節目と締切'
              : '追いかけたいことを置いておけます'}
        </p>
        <a className="lnk sec-more" href={routeHref('watch')}>
          すべて見る
        </a>
      </div>
      <div className="rows" id="homeWatchRows">
        {sum.changes.length
          ? sum.changes.slice(0, 3).map(c => (
              <button className="row" type="button" key={c.key} onClick={() => store.showWatch(c.target)}>
                <span className="row-d">{dayCompact(c.date, today)}</span>
                {/* 札は、AIが書いた題のすぐあと（1行目でも2行目でも、その題のあと。「の締切」「・ 未定」の横には付けない） */}
                <span className="row-t">
                  <AiAfter text={c.text} ai={c.ai?.first} />
                </span>
                <span className="row-s">
                  <AiAfter text={changeMeta(c.kind, c.of)} ai={c.ai?.second} />
                </span>
              </button>
            ))
          : sum.upcoming.slice(0, 3).map(r => (
              <button className="row" type="button" key={r.target + r.text} onClick={() => store.showWatch(r.target)}>
                <span className="row-d">{r.date ? dayCompact(r.date, today) : 'これから'}</span>
                <span className="row-t">
                  <AiAfter text={r.text} ai={r.ai?.first} />
                </span>
                <span className="row-s">
                  <AiAfter text={changeMeta(r.kind, r.of)} ai={r.ai?.second} />
                </span>
              </button>
            ))}
      </div>
      <FileNote keys={needs} />
      {!sum.changes.length && !sum.upcoming.length && !quiet && (
        <p className="empty">
          {hasWatches(st.watch)
            ? '前回見たときから、変化はありません。これからの締切や節目も、いまはありません。'
            : '案件・待ち受け・締切を、ウォッチに置いておくと、動きがあったときにここに出します。'}{' '}
          <a className="lnk" href={routeHref('watch')}>
            {hasWatches(st.watch) ? 'ウォッチを開く' : 'ウォッチを始める'}
          </a>
        </p>
      )}
      <div className="home-follow">
        <p className="d-sub">追っている分野の動き</p>
        {follow.length ? (
          <>
            <div className="chips follow-chips">
              {follow.map(k => (
                <Chip key={k} onClick={() => store.showUpdates('all', k)}>
                  <Dot color={model.themeVar(k)} />
                  {model.themeName(k)}
                </Chip>
              ))}
              <Chip onClick={() => store.showWatch('w-follow')}>＋ 分野を選ぶ</Chip>
            </div>
            <div className="rows">
              {followed.map(u => (
                <button className="row" type="button" key={u.id} onClick={() => store.openUpdate(u.id)}>
                  <span className="row-d">{dayCompact(u.date, today)}</span>
                  <span className="row-t">
                    {u.title}
                    {aiWritten(u) && <AiTag />}
                  </span>
                  <span className="row-s">
                    <RowStage u={u} today={today} />
                    {rowMeta(u)}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="cap">
            分野を選ぶと、その分野の新しい動きを、ここに1件ずつ出します。{' '}
            <button className="lnk" type="button" onClick={() => store.showWatch('w-follow')}>
              分野を選ぶ
            </button>
          </p>
        )}
      </div>
    </section>
  );
}

/* ---------- 締切と予定 ---------- */

/** 残りの日数の帯の長さ（30日で いっぱい） */
const DAYS_SPAN = 30;
/** これより近いものは、色を変えて目立たせる */
const NEAR_DAYS = 7;
/** 締切と予定に入るもの（起動のあとに届くことがある） */
const AGENDA_FILES: readonly OptionalKey[] = ['calendar', 'jgrants', 'matters'];

function AgendaLeft({ row }: { row: HomeAgendaRow }) {
  if (row.days == null)
    return (
      <span className="ag-left ag-fuzzy">
        <b>{row.date ? '目安' : '未定'}</b>
      </span>
    );
  return (
    <span className="ag-left" data-near={row.days < NEAR_DAYS ? 'true' : undefined}>
      {row.days === 0 ? (
        <b className="ag-today">きょう</b>
      ) : (
        <>
          <small>あと</small>
          <b>{row.days}</b>
          <small>日</small>
        </>
      )}
      <i className="ag-track" aria-hidden="true">
        <i style={{ width: `${Math.max(4, Math.min(100, ((DAYS_SPAN - Math.min(row.days, DAYS_SPAN)) / DAYS_SPAN) * 100))}%` }} />
      </i>
    </span>
  );
}

function AgendaBlock({ today }: { today: string }) {
  const { store, model } = useApp();
  const { data } = model;
  const agenda = useMemo(
    () =>
      homeAgenda(
        {
          calendar: data.calendar,
          matters: model.matters,
          programs: model.programs,
          updates: model.updates,
          jgrants: data.jgrants.items,
          index: model.watchIndex,
          hasUpdate: id => model.upById.has(id)
        },
        today,
        { max: 5 }
      ),
    [data.calendar, data.jgrants.items, model, today]
  );
  // まだ届いていない・読めなかったものがあるときは、「ありません」と言い切らない（届けば、ここに入る）
  const unsure = fileWaits(data, AGENDA_FILES);
  const quiet = unsure.waiting.length > 0 || unsure.failed.length > 0;
  return (
    <section className="home-agenda" aria-labelledby="homeAgendaH">
      <div className="home-sh">
        <h2 className="sec-h" id="homeAgendaH">
          締切と予定
        </h2>
        <p className="home-sh-n">近い順</p>
      </div>
      {agenda.rows.length ? (
        <ol className="ag-list">
          {agenda.rows.map(r => {
            const body = (
              <>
                <AgendaLeft row={r} />
                <span className="ag-main">
                  <span className="ag-t">
                    <AiAfter text={r.title} ai={r.ai?.first} />
                  </span>
                  <span className="ag-m">
                    <AiAfter text={metaLine([r.when, r.note])} ai={r.ai?.second} />
                  </span>
                </span>
              </>
            );
            return (
              <li key={r.key}>
                {r.href ? (
                  <a className="ag-row" href={r.href}>
                    {body}
                  </a>
                ) : (
                  <div className="ag-row">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        !quiet && <p className="empty">公表されている締切と予定は、いまのところありません。</p>
      )}
      <FileNote keys={AGENDA_FILES} what="締切と予定" />
      {agenda.moreGrants ? (
        <button className="lnk ag-more" type="button" onClick={() => store.setFindMode('jgrants')}>
          受付中の補助金を、締切の近い順にもっと見る
        </button>
      ) : (
        agenda.more && (
          <a className="lnk ag-more" href={routeHref('updates')}>
            ほかの締切は、政策の動きで見る
          </a>
        )
      )}
    </section>
  );
}

/* ---------- 事業と支出先、制度・補助金 ---------- */

/** 数の1行（大きな数と小さな単位）。読み込み中は「—」で場所をとり、読み上げない */
function FigLine({ n, unit, near }: { n: number | null; unit: ReactNode; near?: boolean }) {
  return (
    <span data-near={near ? 'true' : undefined} aria-hidden={n == null ? true : undefined}>
      <b>{n == null ? '—' : count(n)}</b>
      <small>{unit}</small>
    </span>
  );
}

/** 行政事業レビューの出典（データの source と同じ。lib/about.ts の DATA_CREDITS） */
const RS_CREDIT = DATA_CREDITS[0] ?? null;

/**
 * 事業と支出先の数。収集の記録（runs/datasets.json。データの新しさの一行と同じもの）にある、取り込んだ数を出す。
 * 数のために、数MBある事業と支出先のファイルは読まない（lib/home.ts の projectsFigure）
 */
function ProjectsFigure({ record }: { record: RunRecords['datasets'] }) {
  const fig = projectsFigure(record.state, record.report?.sources ?? null);
  return (
    <section className="panel fig-card" aria-labelledby="homeProjectsH" aria-busy={fig.kind === 'loading'}>
      <h2 className="fig-h" id="homeProjectsH">
        <Ic name="layers" />
        事業と支出先
      </h2>
      {fig.kind === 'failed' && record.retry ? (
        // 読めなかったときは、どの画面とも同じ1行（components/FileNote.tsx の LoadFailed）。置かれていない（404）ときも同じ
        <LoadFailed what="事業の数" size="line" className="fig-fail" onRetry={record.retry} />
      ) : fig.kind === 'failed' ? (
        <div className="fig-fail" role="status">
          <p>{`${LOAD_FAILED.head('事業の数')}。`}</p>
        </div>
      ) : fig.kind === 'none' ? (
        <div className="fig-fail" role="status">
          <p>{fig.text}</p>
        </div>
      ) : (
        <p className="fig-n">
          {fig.kind === 'loading' && <span className="sr">事業の数を読み込んでいます</span>}
          <FigLine n={fig.kind === 'counts' ? fig.projects : null} unit="の事業" />
          {(fig.kind === 'loading' || fig.payees != null) && <FigLine n={fig.kind === 'counts' ? fig.payees : null} unit="の支出先（法人）" />}
        </p>
      )}
      <p className="fig-s">国の事業ごとの予算と、お金が渡った先（行政事業レビュー）</p>
      <p className="fig-acts">
        <a className="lnk fig-go" href={routeHref('projects')}>
          事業と支出先を見る
        </a>
        {RS_CREDIT && <SrcLink link={{ name: '出典：行政事業レビュー', url: RS_CREDIT.url }} />}
      </p>
    </section>
  );
}

function GrantsFigure({ today }: { today: string }) {
  const { store, model } = useApp();
  // 補助金のファイルは、起動のあとに届くことがある（届けば数が入る）。読み直しも同じ道（store.retryFile）
  const status = fileStatus(model.data, 'jgrants');
  const waiting = status.state === 'waiting';
  const items = model.data.jgrants.items;
  const n = useMemo(() => grantCounts(items, today), [items, today]);
  // 読めなかった（置かれていないときも同じ）ときは、どの画面とも同じ1行。読めたら、受付中が0件でも0と出す
  return (
    <section className="panel fig-card" aria-labelledby="homeGrantsH" aria-busy={waiting}>
      <h2 className="fig-h" id="homeGrantsH">
        <Ic name="gift" />
        制度・補助金
      </h2>
      {status.state === 'missing' ? (
        <LoadFailed what="受付中の補助金" size="line" className="fig-fail" onRetry={() => store.retryFile('jgrants')} />
      ) : (
        <p className="fig-n">
          {waiting && <span className="sr">受付中の補助金の数を読み込んでいます</span>}
          {/* 数は「制度をさがす」の一覧と同じ（受付の始まる前のものも入る。そういうものがあれば、そう言う） */}
          {/* かっこの中（受付前の数）は、途中で折り返さない（狭い画面では、かっこごと次の行へ） */}
          <FigLine
            n={waiting ? null : n.open}
            unit={
              !waiting && n.soon ? (
                <>
                  件の補助金が受付中・受付前<span className="fig-nw">{`（受付前は${count(n.soon)}件）`}</span>
                </>
              ) : (
                '件の補助金が受付中'
              )
            }
          />
          <FigLine n={waiting ? null : n.closing} unit="件は2週間以内に締切" near={!waiting && n.closing > 0} />
        </p>
      )}
      <p className="fig-s">Jグランツに出ている補助金と、確かめた国の制度</p>
      <p className="fig-acts">
        <button className="lnk fig-go" type="button" onClick={() => store.setFindMode('jgrants')}>
          受付中の補助金を見る
        </button>
        <SrcLink link={{ name: '出典：Jグランツ', url: JGRANTS_PORTAL }} />
      </p>
    </section>
  );
}

/* ---------- データの新しさ（「このサイトについて」と同じまとめから） ---------- */

function Freshness({ records, today }: { records: RunRecords; today: string }) {
  const status = collectionStatus(records.updates, records.datasets);
  const retryOf = { updates: records.updates.retry, datasets: records.datasets.retry };
  return (
    <div className="home-fresh">
      <Ic name="clock" />
      <ul className="hf-list" aria-label="データを集めた日時">
        {status.groups.map(g => (
          <li key={g.key}>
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
      <a className="lnk" href={routeHref('about', 'about-sources')}>
        集め方と出どころ
      </a>
    </div>
  );
}
