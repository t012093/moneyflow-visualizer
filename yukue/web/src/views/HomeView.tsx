/**
 * ホーム。はじめての人が数秒で「何のサイトか」をつかめるように、スクロールしなくても見える所に、
 * 何のサイトかの一行、まとめてさがす欄、お金のゆくえ（8つの使いみちの帯）を出す。
 * その下に、それぞれの画面へつながる小さなまとまり：きょうの動き、ウォッチ中の動き、締切と予定、
 * 事業と支出先・制度と補助金の数、データの新しさの一行。
 * 決まりごと（帯・締切と予定・数・新しさ）は lib/home.ts。
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Chip, Dot, SrcLink } from '../components/Bits.tsx';
import { Ic } from '../components/Icons.tsx';
import { typeInfo } from '../content.ts';
import { loadRsIndex, loadRsPayees, useLazy } from '../data/lazy.ts';
import { DATA_FILES } from '../data/load.ts';
import { useRunRecords, type RunRecords } from '../data/runs.ts';
import { collectionStatus, DATA_CREDITS, groupLine, JGRANTS_PORTAL } from '../lib/about.ts';
import { shortDate, stampJst, todayJst } from '../lib/dates.ts';
import { shortSourceName } from '../lib/flowDetail.ts';
import { briefHeading, briefQuestion, grantCounts, homeAgenda, shareText, spendingBar, type HomeAgendaRow } from '../lib/home.ts';
import { fetchJGrants, isAbsentReason } from '../lib/jgrantsFile.ts';
import { localBoxId } from '../lib/nav.ts';
import { count } from '../lib/projects.ts';
import { plainSearchArg } from '../lib/search/arg.ts';
import { pickByTheme, resolveBriefing, safeLinks, stageName } from '../lib/updates.ts';
import { changeMeta, hasWatches } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref, textArg } from '../state/route.ts';
import type { JGrantsFile, UpdateItem } from '../types.ts';
import '../styles/home.css';

/** 「予算 ・ 国会審議 ・ 財務省」のような一行（無いものは飛ばす） */
const metaLine = (parts: (string | null | undefined)[]): string => parts.filter(Boolean).join(' ・ ');

const HOME_Q = localBoxId('home') ?? 'homeQ';

export function HomeView() {
  const { store, model } = useApp();
  const { data } = model;
  const today = todayJst(store.now());
  // 収集の記録（政策の動きと補助金・事業と目録）。「このサイトについて」と同じものから、データの新しさを書く
  const records = useRunRecords(data.run, data.missing);

  return (
    <section className="view home" id="v-home" data-view="home">
      <header className="home-hero">
        <h1 className="home-id">国のお金と政策の動きを、ひと目で</h1>
        <HomeSearch />
      </header>
      <MoneyBlock />
      <BriefBlock />
      <div className="home-low">
        <WatchBlock today={today} />
        <AgendaBlock today={today} />
      </div>
      <div className="home-figs">
        <ProjectsFigure />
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
        <p className="hm-fy">{`${fy.label} ${fy.kind}`}</p>
        <p className="hm-total">
          <b>{fy.total.toFixed(2)}</b>
          <small>兆円</small>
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
            <span>{`${largest.cho.toFixed(2)}兆円 ・ ${shareText(largest.share)}`}</span>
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
              title={`${s.name} ${s.cho.toFixed(2)}兆円（${shareText(s.share)}）`}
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
                  {s.cho.toFixed(2)}
                  <small>兆円</small>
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

function BriefBlock() {
  const { store, chat, model } = useApp();
  const { data } = model;
  const today = todayJst(store.now());
  const stamp = stampJst(data.updates.generatedAt);
  const tops = useMemo(() => resolveBriefing(data.briefing, model.updates).slice(0, 3), [data.briefing, model.updates]);
  const sources = tops.reduce((n, t) => n + safeLinks(t.update.links).length, 0);
  // まとめの日（無ければ、動きを集めた日）。きょうのものでなければ「きょうの動き」とは言わない（AIに聞く質問も、同じ言い方で）
  const heading = briefHeading(data.briefing?.date ?? stamp?.ymd, today);
  return (
    <section className="brief" aria-labelledby="homeBriefH">
      <div className="brief-h">
        <h2 className="sec-h" id="homeBriefH">
          {heading}
        </h2>
        <p className="eyebrow">{stamp ? `${stamp.date} ${stamp.dow} ・ ${stamp.time} 更新` : ''}</p>
      </div>
      <div className="brief-list">
        {tops.map(({ update: u, text }) => (
          <button className="brief-item" type="button" key={u.id} onClick={() => store.openUpdate(u.id)}>
            <Dot color={model.themeVar(u.theme)} />
            <span className="brief-t">{text}</span>
            <span className="brief-m">{metaLine([typeInfo(u.type).n, stageName(u), u.ministry])}</span>
          </button>
        ))}
        {!tops.length && <p className="empty">動きのまとめは、まだありません。</p>}
      </div>
      <p className="brief-foot">
        {data.briefing?.method === 'ai' && tops.length > 0 && <span className="tag">AI要約</span>}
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
  const rowMeta = (u: UpdateItem): string => metaLine([model.themeName(u.theme), typeInfo(u.type).n, stageName(u)]);
  return (
    <section className="home-watch" aria-labelledby="homeWatchH">
      <h2 className="sec-h" id="homeWatchH">
        ウォッチ中の動き
        <small>
          {sum.changes.length
            ? `前回見たときからの変化 ・ ${sum.changes.length}件`
            : hasWatches(st.watch)
              ? 'これからの節目と締切'
              : '追いかけたいことを置いておけます'}
        </small>
        <a className="lnk sec-more" href={routeHref('watch')}>
          すべて見る
        </a>
      </h2>
      <div className="rows" id="homeWatchRows">
        {sum.changes.length
          ? sum.changes.slice(0, 3).map(c => (
              <button className="row" type="button" key={c.key} onClick={() => store.showWatch(c.target)}>
                <span className="row-d">{shortDate(c.date)}</span>
                <span className="row-t">{c.text}</span>
                <span className="row-s">{changeMeta(c.kind, c.of)}</span>
              </button>
            ))
          : sum.upcoming.slice(0, 3).map(r => (
              <button className="row" type="button" key={r.target + r.text} onClick={() => store.showWatch(r.target)}>
                <span className="row-d">{r.date ? shortDate(r.date) : 'これから'}</span>
                <span className="row-t">{r.text}</span>
                <span className="row-s">{changeMeta(r.kind, r.of)}</span>
              </button>
            ))}
      </div>
      {!sum.changes.length && !sum.upcoming.length && (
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
                  <span className="row-d">{shortDate(u.date)}</span>
                  <span className="row-t">{u.title}</span>
                  <span className="row-s">{rowMeta(u)}</span>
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
  return (
    <section className="home-agenda" aria-labelledby="homeAgendaH">
      <h2 className="sec-h" id="homeAgendaH">
        締切と予定
        <small>近い順</small>
      </h2>
      {agenda.rows.length ? (
        <ol className="ag-list">
          {agenda.rows.map(r => {
            const body = (
              <>
                <AgendaLeft row={r} />
                <span className="ag-main">
                  <span className="ag-t">{r.title}</span>
                  <span className="ag-m">{metaLine([r.when, r.note])}</span>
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
        <p className="empty">公表されている締切と予定は、いまのところありません。</p>
      )}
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

/**
 * 画面に入ってきたら true（見えない所の大きなファイルは、読まない）。
 * 広い画面でも、最初に見える所の少し下にある数のために3MBを読まないよう、余白は小さめにする
 */
function useNear(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(es => {
      if (es.some(e => e.isIntersecting)) setNear(true);
    }, { rootMargin: '120px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, near]);
  return near;
}

const loadProjectCounts = async (): Promise<{ projects: number; corps: number }> => {
  const [index, payees] = await Promise.all([loadRsIndex(), loadRsPayees()]);
  return { projects: index.totals.projects, corps: payees.items.length };
};
const waitForView = (): Promise<never> => new Promise<never>(() => undefined);

/** 数の1行（大きな数と小さな単位）。読み込み中は「—」で場所をとり、読み上げない */
function FigLine({ n, unit, near }: { n: number | null; unit: string; near?: boolean }) {
  return (
    <span data-near={near ? 'true' : undefined} aria-hidden={n == null ? true : undefined}>
      <b>{n == null ? '—' : count(n)}</b>
      <small>{unit}</small>
    </span>
  );
}

/** 行政事業レビューの出典（データの source と同じ。lib/about.ts の DATA_CREDITS） */
const RS_CREDIT = DATA_CREDITS[0] ?? null;

function ProjectsFigure() {
  const ref = useRef<HTMLElement>(null);
  const near = useNear(ref);
  const counts = useLazy(near ? loadProjectCounts : waitForView, near ? 'home-rs' : 'home-rs-wait');
  const ready = counts.status === 'ready' ? counts.value : null;
  return (
    <section className="panel fig-card" ref={ref} aria-labelledby="homeProjectsH" aria-busy={counts.status === 'loading'}>
      <h2 className="fig-h" id="homeProjectsH">
        <Ic name="layers" />
        事業と支出先
      </h2>
      {counts.status === 'error' ? (
        <div className="fig-fail" role={counts.kind === 'absent' ? 'status' : 'alert'}>
          <p>{counts.kind === 'absent' ? '事業のデータは、まだ取り込まれていません。' : '事業の数を読み込めませんでした。'}</p>
          {counts.kind !== 'absent' && (
            <button className="lnk" type="button" onClick={counts.retry}>
              もう一度読み込む
            </button>
          )}
        </div>
      ) : (
        <p className="fig-n">
          {counts.status === 'loading' && <span className="sr">事業の数を読み込んでいます</span>}
          <FigLine n={ready?.projects ?? null} unit="の事業" />
          <FigLine n={ready?.corps ?? null} unit="の支出先（法人）" />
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

/** 「もう一度読み込む」で読めた補助金のファイル（このタブを開いているあいだ使う） */
let grantsReloaded: JGrantsFile | null = null;

function GrantsFigure({ today }: { today: string }) {
  const { store, model } = useApp();
  const [again, setAgain] = useState<{ busy: boolean; reason: string; file: JGrantsFile | null }>({ busy: false, reason: '', file: grantsReloaded });
  const file = again.file ?? model.data.jgrants;
  const missing = again.file ? undefined : model.data.missing.find(m => m.path === DATA_FILES.jgrants);
  const items = file.items;
  const n = useMemo(() => grantCounts(items, today), [items, today]);
  const retry = async (): Promise<void> => {
    setAgain({ busy: true, reason: '', file: null });
    try {
      const f = await fetchJGrants();
      grantsReloaded = f;
      setAgain({ busy: false, reason: '', file: f });
    } catch (e) {
      setAgain({ busy: false, reason: e instanceof Error ? e.message : String(e), file: null });
    }
  };
  // まだ集めていない（ファイルが置かれていない）・読めなかった・読めた（受付中が0件でも、0と出す）
  const reason = again.reason || missing?.reason || '';
  const absent = !!missing && isAbsentReason(reason);
  return (
    <section className="panel fig-card" aria-labelledby="homeGrantsH">
      <h2 className="fig-h" id="homeGrantsH">
        <Ic name="gift" />
        制度・補助金
      </h2>
      {missing ? (
        <div className="fig-fail" role="status">
          <p>{absent ? '受付中の補助金は、まだ集めていません。' : '受付中の補助金のデータを、読み込めませんでした。'}</p>
          <button className="lnk" type="button" disabled={again.busy} onClick={() => void retry()}>
            {again.busy ? '読み込んでいます…' : 'もう一度読み込む'}
          </button>
        </div>
      ) : (
        <p className="fig-n">
          <FigLine n={n.open} unit="件の補助金が受付中" />
          <FigLine n={n.closing} unit="件は2週間以内に締切" near={n.closing > 0} />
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
            <span>{groupLine(g, today)}</span>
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
