/**
 * 1つの事業（#project/予算事業ID）：行政事業レビューシートの中身を、数字と横棒で先に見せる。
 * 上から：いまどこか（パンくず・名前・区分）、大きく出す数字、お金のゆくえ（予算 → 使ったお金 → 支払った先）、
 * 支出先（法人ごとにまとめ、府省から直接とその先を分ける）、予算と執行の推移、目的と概要、公式のシートへのリンク。
 * シートの数字が合わない年度（使ったお金が使えたお金より多く書かれている。執行率100%超）は、執行率を事実として出さず、
 * 「合わない」と書いて公式のシートへのリンクを添える。その年度の使ったお金からは、割合を出さない。
 */
import { useId, useState, type PointerEvent } from 'react';
import { Ic } from '../components/Icons.tsx';
import { LongWaitNote, bigDataWait } from '../components/LongWait.tsx';
import { ACCOUNT_COLOR, Bar, FoldTitle, LazyFailure, NewTab, RsCredit, SecHead, Term, Yen, payeeColor, useLazyHeld, useOverflow } from '../components/RsBits.tsx';
import { NotHere } from '../components/States.tsx';
import { hideTip, showTip } from '../components/tip.ts';
import { loadRsIndex, loadRsProject, useLazy } from '../data/lazy.ts';
import {
  budgetFigure,
  colorByKey,
  directTotal,
  exceedsSpent,
  flowBars,
  groupPayees,
  latestSpent,
  methodsOf,
  payeeListKind,
  payeeScale,
  payeeYearOf,
  rateOver,
  requestFigure,
  yearBars,
  yearRows,
  type FlowBars,
  type FlowSegment,
  type PayeeGroup,
  type YearRow
} from '../lib/project.ts';
import { fyLabel, fyWest } from '../lib/dates.ts';
import { barPct, count, fmtChange, ministryNames, projectIdOf, projectsArg, yearsRun } from '../lib/projects.ts';
import { tidyText } from '../lib/text.ts';
import { fmtRate, fmtShare, fmtYen } from '../lib/yen.ts';
import { useUi } from '../state/context.ts';
import { routeHref, textArg } from '../state/route.ts';
import type { RsIndexFile, RsProject, RsProjectLite } from '../types.ts';

interface PageData {
  index: RsIndexFile;
  project: RsProject | null;
  lite: RsProjectLite | null;
}

async function loadPage(id: string | null): Promise<PageData> {
  const index = await loadRsIndex();
  if (!id) return { index, project: null, lite: null };
  const project = await loadRsProject(id);
  return { index, project, lite: index.projects.find(p => p.id === id) ?? null };
}

const isHttps = (url: string | null): url is string => !!url && /^https:\/\//.test(url);

export function ProjectView() {
  const st = useUi();
  const id = projectIdOf(st.arg);
  const key = `project:${id ?? st.arg}`;
  // 読めなかったあと、読み直しているあいだも、読めなかった箱のまま待つ（フォーカスを箱に残す）
  const page = useLazyHeld(useLazy(() => loadPage(id), key), key);

  return (
    <section className="view pj pj-one" id="v-project" data-view="project">
      {page.status === 'loading' ? (
        <ProjectSkeleton />
      ) : page.status === 'error' ? (
        <LazyFailure state={page} what="事業のデータ">
          <a className="lnk" href={routeHref('projects')}>
            事業と支出先の一覧へ
          </a>
        </LazyFailure>
      ) : page.value.project ? (
        // 事業が変わったら、開いた・たたんだの状態も初めから
        <ProjectPage key={page.value.project.id} data={page.value} project={page.value.project} />
      ) : (
        <NotHere
          page
          className="pj-missing"
          title="この事業は見つかりませんでした"
          text={id ? `予算事業ID「${id}」の事業は、いまのデータにはありません。` : '予算事業IDは6けたの数字です。アドレスをお確かめください。'}
          ways={[{ href: routeHref('projects'), label: '事業と支出先の一覧へ' }]}
        />
      )}
    </section>
  );
}

function ProjectPage({ data, project: p }: { data: PageData; project: RsProject }) {
  const { index, lite } = data;
  const names = ministryNames(index);
  const name = tidyText(p.name);
  const ministryId = lite?.m ?? index.ministries.find(m => m.name === p.ministry)?.id ?? '';
  const ministry = (ministryId && names.get(ministryId)) || tidyText(p.ministry);
  const rows = yearRows(p);
  const payeeYear = payeeYearOf(index.sheetYear);
  const bars = flowBars(p, payeeYear);
  const sheet = isHttps(p.sheet) ? p.sheet : null;
  const run = yearsRun(p.start, p.end);
  const firstCat = p.cats[0];

  return (
    <>
      <header className="vh pj-head">
        <nav className="pj-crumb" aria-label="現在地">
          <a href={routeHref('flow')}>お金の流れ</a>
          <Ic name="chev" />
          <a href={routeHref('projects')}>事業と支出先</a>
          {ministryId && (
            <>
              <Ic name="chev" />
              <a href={routeHref('projects', projectsArg({ m: ministryId }))}>{ministry}</a>
            </>
          )}
        </nav>
        <FoldTitle name={name} />
        <p className="pj-meta">
          <span>{ministry}</span>
          {p.bureau && <span>{tidyText(p.bureau)}</span>}
          <span className="pj-num">
            <Term term="projectId" /> {p.id}
          </span>
        </p>
        {/* 公式のことば（主要経費・事業区分・実施方法）は、押すと短い説明が出る（RsBits の Term。説明は公式の説明から） */}
        <div className="pj-tags">
          {p.cats.length > 0 && (
            <span className="pj-kind">
              <Term term="mainCost" />
            </span>
          )}
          {p.cats.map(c => (
            <a key={c} className="chip pj-cat" href={routeHref('projects', projectsArg({ c }))}>
              {c}
            </a>
          ))}
          {(p.kind || run) && (
            <span className="pj-kind">
              {p.kind && <Term term="kind" values={[p.kind]}>{p.kind}</Term>}
              {p.kind && run ? ' ・ ' : ''}
              {run}
            </span>
          )}
          {p.methods.length > 0 && (
            <span className="pj-kind">
              <Term term="methods" values={p.methods} />
              {`：${p.methods.join('・')}`}
            </span>
          )}
        </div>
        {/* 2つめからの区分の一覧には、この事業は出ない（一覧と合計は先頭の区分で数える）ことを、そこで言っておく */}
        {p.cats.length > 1 && firstCat && <p className="cap">{`一覧と合計では、先頭の「${firstCat}」で数えています。ほかの区分の一覧には出ません。`}</p>}
      </header>

      <KeyFigures project={p} rows={rows} lite={lite} sheetYear={index.sheetYear} sheet={sheet} />

      <section className="pj-sec" aria-labelledby="pjFlowH">
        <SecHead id="pjFlowH" title="お金のゆくえ" note={bars && `${fyLabel(bars.year)}（使ったお金の記録がある、いちばん新しい年度）`} />
        {bars ? (
          <FlowFigure bars={bars} project={p} payeeYear={payeeYear} sheet={sheet} />
        ) : (
          <p className="pj-note">
            この事業には、まだ使ったお金（執行額）の記録がありません。
            {p.start != null && p.start >= index.sheetYear ? `${fyLabel(p.start)}からの事業です。` : ''}
          </p>
        )}
      </section>

      <Payees project={p} rows={rows} bars={bars} payeeYear={payeeYear} sheet={sheet} />

      <YearsChart rows={rows} sheet={sheet} />

      {(p.purpose || p.overview) && (
        <section className="pj-sec pj-texts" aria-labelledby="pjTextH">
          <h2 className="sec-h sr" id="pjTextH">
            目的と概要
          </h2>
          {p.purpose && <Clamp title="目的" text={p.purpose} />}
          {p.overview && <Clamp title="概要" text={p.overview} />}
          <p className="cap">長い文は、シートの途中までです。全文は公式のシートにあります。</p>
        </section>
      )}

      <section className="pj-sec" aria-labelledby="pjLinkH">
        <h2 className="sec-h" id="pjLinkH">
          もとの資料と、さがす
        </h2>
        <div className="pj-links">
          {sheet && (
            <a className="btn btn-ghost" href={sheet} target="_blank" rel="noopener">
              公式のレビューシート
              <Ic name="ext" />
              <NewTab />
            </a>
          )}
          {isHttps(p.url) && (
            <a className="btn btn-ghost" href={p.url} target="_blank" rel="noopener">
              府省の事業紹介ページ
              <Ic name="ext" />
              <NewTab />
            </a>
          )}
          <a className="btn btn-ghost" href={routeHref('search', textArg(name))}>
            <Ic name="search" />
            この事業名でさがす
          </a>
        </div>
      </section>
      <RsCredit source={index.source} />
    </>
  );
}

/* ---------- 大きく出す数字 ---------- */

function KeyFigures({ project: p, rows, lite, sheetYear, sheet }: { project: RsProject; rows: YearRow[]; lite: RsProjectLite | null; sheetYear: number; sheet: string | null }) {
  const budget = budgetFigure(rows, sheetYear, lite, p.accounts);
  const spent = latestSpent(rows);
  const request = requestFigure(rows, sheetYear);
  if (!budget && !spent && !request)
    return (
      <p className="pj-note">
        このシートには、金額の記載がありません。
        {sheet && (
          <a className="lnk" href={sheet} target="_blank" rel="noopener">
            公式のシートを見る
            <NewTab />
          </a>
        )}
      </p>
    );
  return (
    <div className="pj-keys">
      <dl className="pj-figs">
        {budget && (
          <div>
            <dt>{budget.kind === 'initial' ? `${fyLabel(budget.year)}の当初予算` : `${fyLabel(budget.year)}に使えるお金（補正・繰越しなど）`}</dt>
            <dd>
              <Yen yen={budget.value} />
            </dd>
            {budget.split ? (
              <dd className="pj-fig-s">
                <span>
                  <i className="pj-key" style={{ background: ACCOUNT_COLOR.general }} />
                  {`一般会計 ${fmtYen(budget.split.general)}`}
                </span>
                <span>
                  <i className="pj-key" style={{ background: ACCOUNT_COLOR.special }} />
                  {`特別会計 ${fmtYen(budget.split.special)}`}
                </span>
              </dd>
            ) : budget.specialOnly ? (
              <dd className="pj-fig-s">{`特別会計${budget.specialOnly.length ? `（${budget.specialOnly.join('・')}）` : ''}だけでまかなう`}</dd>
            ) : budget.kind === 'available' ? (
              <dd className="pj-fig-s">当初予算はありません</dd>
            ) : null}
          </div>
        )}
        {spent && spent.spent != null && (
          <div>
            <dt>{`${fyLabel(spent.year)}に使ったお金`}</dt>
            <dd>
              <Yen yen={spent.spent} />
            </dd>
            {rateOver(spent.rate) ? (
              // 執行率の代わりに。くわしいこと（使えたお金より多く書かれている）は、すぐ下の「お金のゆくえ」に書く
              <dd className="pj-fig-s pj-fig-warn">シートの数字が合いません</dd>
            ) : (
              <dd className="pj-fig-s">{spent.rate != null ? `執行率 ${fmtRate(spent.rate)}` : '執行率の記載なし'}</dd>
            )}
          </div>
        )}
        {request && (
          <div>
            <dt>{`${fyLabel(request.year)}の要求`}</dt>
            <dd>
              <Yen yen={request.value} />
            </dd>
            <dd className="pj-fig-s">
              {request.pct != null ? `今年度より ${fmtChange(request.pct)}` : request.value > 0 ? '今年度の当初予算はなし' : '要求なし'}
            </dd>
          </div>
        )}
      </dl>
      {sheet && (
        <p className="pj-from">
          <a className="srcl" href={sheet} target="_blank" rel="noopener">
            公式のシート
            <Ic name="ext" />
            <NewTab />
          </a>
        </p>
      )}
    </div>
  );
}

/* ---------- お金のゆくえ ---------- */

function tip(name: string, amount: number, whole: number | null) {
  return {
    onPointerMove: (e: PointerEvent) => showTip(e, fmtYen(amount), whole ? `${name}（${fmtShare(amount, whole)}）` : name),
    onPointerLeave: hideTip
  };
}

/** 3本目の区切りの名前（色の説明と読み上げ用の表）。beyond は、一覧（上位10件）の外にも支出先があるか */
const segName = (s: FlowSegment, beyond: boolean): string =>
  s.key === 'rest'
    ? 'そのほか（一覧に載っているほかの支出先）'
    : s.key === 'unlisted'
      ? beyond
        ? '一覧に載っていない分（上位10件の外の支出先など）'
        : '支出先の一覧に載っていない分'
      : s.name;

/** 3本目の区切りの色（「一覧に載っていない分」は枠だけ） */
const segClass = (s: FlowSegment): string | undefined => (s.color < 0 ? 'pj-unlisted' : undefined);
const segColor = (s: FlowSegment): string | undefined => (s.color < 0 ? undefined : payeeColor(s.color));

/**
 * シートの数字が合わない年度の知らせ（使ったお金が、使えたお金より多く書かれている）。公式のシートへのリンクを添える。
 * skipped：支出先の割合を出していないことも言う
 */
function Unreconciled({ sheet, skipped }: { sheet: string | null; skipped: boolean }) {
  return (
    <p className="pj-note warn">
      <b>シートの数字が合いません</b>
      {`使ったお金が、使えたお金より多く書かれています。記入のまちがいかもしれません。${skipped ? '支払った先の割合は出していません。' : ''}`}
      {sheet && (
        <a className="lnk" href={sheet} target="_blank" rel="noopener">
          公式のシートで確かめる
          <Ic name="ext" />
          <NewTab />
        </a>
      )}
    </p>
  );
}

function FlowFigure({ bars, project, payeeYear, sheet }: { bars: FlowBars; project: RsProject; payeeYear: number; sheet: string | null }) {
  const { scale, available, spent, unspent, payees, unreconciled } = bars;
  const w = (v: number): string => `${Math.max(0, Math.min(100, (v / scale) * 100))}%`;
  const directCount = groupPayees(project.payees).direct.length;
  const split = payees.kind === 'split' ? payees : null;
  const segs = split ? split.segments : [];
  const beyond = project.payeeCount > project.payees.length;
  // 割合の分母の名前。支払った先の計が使ったお金をわずかに上回るときは、その計に対して出す
  const ofBase = split && split.base > spent ? '支払った先の計の' : '使ったお金の';

  let note: string | null = null;
  if (payees.kind === 'exceed')
    note = `このシートには、この年度に使ったお金（${fmtYen(spent)}）より大きい支払い（府省から直接の計 ${fmtYen(payees.listed)}）が載っています。何年分かの契約や、元の記載の誤りなどが考えられます。割合は描いていません。`;
  else if (split && split.listed > spent)
    note = `支払った先の計（${fmtYen(split.listed)}）が使ったお金をわずかに上回るため、割合はその計に対して出しています。`;
  else if (payees.kind === 'other-year') note = `支出先の記載は${fyLabel(payeeYear)}のもので、この年度とはちがうため、重ねていません。`;
  else if (payees.kind === 'none')
    note = !project.payees.length
      ? 'このシートには、支出先の記載がありません。'
      : !directCount
        ? '府省から直接の支出先の記載がないため、支払った先の内訳は描いていません。'
        : 'この年度に使ったお金が0円のため、支払った先の割合は描いていません。';

  return (
    <figure className="pj-flow">
      <div className="pj-flow-bars" aria-hidden="true">
        {available != null && (
          <div className="pj-fb">
            <span className="pj-fb-l">
              使えたお金
              <small>歳出予算現額</small>
            </span>
            <span className="pj-fb-t">
              <span className="pj-fb-s" style={{ width: w(available) }}>
                <i style={{ flexGrow: 1, background: 'var(--flow-neutral)' }} {...tip('使えたお金', available, null)} />
              </span>
            </span>
            <span className="pj-fb-v">
              <Yen yen={available} />
            </span>
          </div>
        )}
        <div className="pj-fb">
          <span className="pj-fb-l">
            使ったお金
            <small className={unreconciled ? 'pj-warn-t' : undefined}>{unreconciled ? '数字が合わない' : bars.rate != null ? `執行率 ${fmtRate(bars.rate)}` : '執行額'}</small>
          </span>
          <span className="pj-fb-t">
            <span className="pj-fb-s" style={{ width: w(spent + unspent) }}>
              {/* 合わない年度の使ったお金は、しまの模様で描き、使えたお金に対する割合を出さない */}
              {spent > 0 &&
                (unreconciled ? (
                  <i className="pj-doubt" style={{ flexGrow: spent }} {...tip('使ったお金（シートの数字が合いません）', spent, null)} />
                ) : (
                  <i style={{ flexGrow: spent, background: 'var(--accent-solid)' }} {...tip('使ったお金', spent, available)} />
                ))}
              {unspent > 0 && <i className="pj-unspent" style={{ flexGrow: unspent }} {...tip('使わなかったお金', unspent, available)} />}
            </span>
          </span>
          <span className="pj-fb-v">
            <Yen yen={spent} />
          </span>
        </div>
        {split && segs.length > 0 && (
          <div className="pj-fb">
            <span className="pj-fb-l">
              支払った先
              <small>{`府省から直接・使ったお金の${fmtShare(split.listed, spent)}`}</small>
            </span>
            <span className="pj-fb-t">
              <span className="pj-fb-s" style={{ width: w(segs.reduce((s, g) => s + g.amount, 0)) }}>
                {segs.map(s => (
                  <i key={s.key} className={segClass(s)} style={{ flexGrow: s.amount, background: segColor(s) }} {...tip(segName(s, beyond), s.amount, split.base)} />
                ))}
              </span>
            </span>
            <span className="pj-fb-v">
              <Yen yen={split.listed} />
            </span>
          </div>
        )}
      </div>

      {(unspent > 0 || segs.length > 0) && (
        <ul className="pj-flow-key" aria-hidden="true">
          {unspent > 0 && (
            <li>
              <i className="pj-key pj-unspent" />
              {`使わなかったお金 ${fmtYen(unspent)}`}
            </li>
          )}
          {split &&
            segs.map(s => (
              <li key={s.key}>
                <i className={s.color < 0 ? 'pj-key pj-unlisted' : 'pj-key'} style={{ background: segColor(s) }} />
                <span className="pj-flow-kn">{segName(s, beyond)}</span>
                <span className="pj-flow-kv">{fmtShare(s.amount, split.base)}</span>
              </li>
            ))}
        </ul>
      )}
      {unreconciled && <Unreconciled sheet={sheet} skipped={payees.kind === 'unreconciled'} />}
      {note && <p className="pj-note">{note}</p>}

      <div className="sr">
        <table>
          <caption>{`お金のゆくえ（${fyLabel(bars.year)}）`}</caption>
          <tbody>
            {available != null && (
              <tr>
                <th scope="row">使えたお金（歳出予算現額）</th>
                <td>{fmtYen(available)}</td>
              </tr>
            )}
            <tr>
              <th scope="row">使ったお金（執行額）</th>
              <td>
                {`${fmtYen(spent)}${unreconciled ? '（使えたお金より多い記載で、シートの数字が合いません）' : bars.rate != null ? `（執行率 ${fmtRate(bars.rate)}）` : ''}`}
              </td>
            </tr>
            {unspent > 0 && (
              <tr>
                <th scope="row">使わなかったお金</th>
                <td>{fmtYen(unspent)}</td>
              </tr>
            )}
            {split && (
              <tr>
                <th scope="row">支払った先（府省から直接、一覧の計）</th>
                <td>{`${fmtYen(split.listed)}（使ったお金の${fmtShare(split.listed, spent)}）`}</td>
              </tr>
            )}
            {split &&
              segs.map(s => (
                <tr key={s.key}>
                  <th scope="row">{`支払った先：${segName(s, beyond)}`}</th>
                  <td>{`${fmtYen(s.amount)}（${ofBase}${fmtShare(s.amount, split.base)}）`}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

/* ---------- 支出先 ---------- */

function Payees({ project: p, rows, bars, payeeYear, sheet }: { project: RsProject; rows: YearRow[]; bars: FlowBars | null; payeeYear: number; sheet: string | null }) {
  const { direct, further } = groupPayees(p.payees);
  const colors = colorByKey(bars);
  const kind = payeeListKind(p.payees, rows, payeeYear);
  // 支出先の年度の執行額がある事業だけ、その年度の支払いとして、使ったお金に対する割合を出す。
  // その年度のシートの数字が合わない（執行率100%超）ときは、まちがっているかもしれない執行額にくらべない（割合も「使ったお金より大きい」の印も出さない）
  const row = kind === 'year' ? rows.find(r => r.year === payeeYear) : undefined;
  const unreconciled = rateOver(row?.rate);
  const spent = row && !unreconciled ? row.spent : null;
  const { base, max } = payeeScale(p.payees.map(x => x.amount), directTotal(direct), row?.spent ?? null, unreconciled);
  const more = Math.max(0, p.payeeCount - p.payees.length);
  const n = p.payees.length;
  const sub = kind === 'year' ? `${fyLabel(payeeYear)}・支出額の大きい順に${n}件` : kind === 'no-exec' ? `支出額の大きい順に${n}件` : `${n}件・金額の記載なし`;
  const list = { colors, spent, base, max, amounts: kind !== 'names-only' };
  return (
    <section className="pj-sec" aria-labelledby="pjPayH">
      <SecHead id="pjPayH" title="支出先" note={n > 0 && sub} />
      {!n ? (
        <p className="pj-note">このシートには、支出先の記載がありません。</p>
      ) : (
        <>
          {kind === 'names-only' && <p className="pj-note">このシートには、支出先の名前だけが載っています（金額の記載なし）。</p>}
          {unreconciled && <p className="pj-note">{`${fyLabel(payeeYear)}のシートの数字が合わないため、使ったお金に対する割合は出していません。`}</p>}
          {kind === 'no-exec' && (
            <p className="pj-note">{`この事業には${fyLabel(payeeYear)}の使ったお金（執行額）の記録がないため、支出先の年度は書いていません。金額はシートの記載のままです。`}</p>
          )}
          {direct.length > 0 && <PayeeList title="府省から直接" groups={direct} {...list} />}
          {further.length > 0 && (
            <PayeeList title="その先（再委託など）" note="府省から受け取った先が、さらに支払った先です。府省から直接の金額と重なります。" groups={further} {...list} />
          )}
        </>
      )}
      {more > 0 && (
        <p className="pj-more-note">
          {`このほかに${count(more)}件の支出先があります。`}
          {sheet && (
            <a className="lnk" href={sheet} target="_blank" rel="noopener">
              公式のシートで見る
              <NewTab />
            </a>
          )}
        </p>
      )}
    </section>
  );
}

interface ListProps {
  colors: Map<string, number>;
  /** 支出先の年度の執行額（その年度の支払いとして出せないときは null） */
  spent: number | null;
  /** 割合の分母（出さないときは null） */
  base: number | null;
  max: number;
  /** 金額を出すか（どれも0の名前だけの一覧では出さない） */
  amounts: boolean;
}

function PayeeList({ title, note, groups, ...list }: ListProps & { title: string; note?: string; groups: PayeeGroup[] }) {
  return (
    <div className="pj-pl">
      {/* 見出し（h3）の名前は題だけ。何先かは、見出しの横に小さく（節の見出しの SecHead と同じ決まり） */}
      <div className="pj-pl-hw">
        <h3 className="pj-pl-h">{title}</h3>
        <span className="pj-pl-n">{`${count(groups.length)}先`}</span>
      </div>
      {note && <p className="cap">{note}</p>}
      <ul className="pj-pgs">
        {groups.map(g => (
          <PayeeRow key={g.key} g={g} color={list.colors.get(g.key) ?? null} {...list} />
        ))}
      </ul>
    </div>
  );
}

/**
 * 支出先の1行。形はいつも同じ：左に色の印、まん中に名前・契約の方式と注意・横棒、右に金額と割合・契約の中身を開くボタン。
 * 法人番号のある支出先は、行のどこを押しても支出先の画面へ（ボタンは別）。
 */
function PayeeRow({ g, color, spent, base, max, amounts }: Omit<ListProps, 'colors'> & { g: PayeeGroup; color: number | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const methods = methodsOf(g);
  const has = amounts && g.amount > 0;
  const over = has && spent != null && exceedsSpent(g.amount, spent);
  const share = has && base != null && !over ? fmtShare(g.amount, base) : null;
  return (
    <li className="pj-pg">
      <div className="pj-pg-h">
        <i className={color != null ? 'pj-key' : 'pj-key none'} style={color != null ? { background: payeeColor(color) } : undefined} />
        <span className="pj-pg-l">
          <span className="pj-pg-n">
            {g.corp ? (
              <a className="pj-pg-a" href={routeHref('payee', g.corp)}>
                {g.name}
              </a>
            ) : (
              g.name
            )}
          </span>
          {(methods.length > 0 || over) && (
            <span className="pj-pg-m">
              {methods.map(m => (
                <span key={m} className="pj-mk">
                  {m}
                </span>
              ))}
              {over && <span className="pj-mk warn">この年度に使ったお金より大きい</span>}
            </span>
          )}
          {has && <Bar parts={[{ pct: barPct(g.amount, max), color: color != null ? payeeColor(color) : 'var(--flow-neutral)' }]} />}
        </span>
        <span className="pj-pg-r">
          <span className="pj-pg-v">
            {has ? <Yen yen={g.amount} /> : <span className="pj-none">金額の記載なし</span>}
            {share && <small>{share}</small>}
          </span>
          <button className="mini pj-pg-b" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            {g.rows.length > 1 ? `契約 ${g.rows.length}件` : '契約の中身'}
            <Ic name="chev" />
          </button>
        </span>
      </div>
      <ul className="pj-ct" id={id} hidden={!open}>
        {g.rows.map((r, i) => (
          <li key={i}>
            <span className="pj-ct-w">{r.what ? tidyText(r.what) : r.role ? tidyText(r.role) : '契約の概要の記載なし'}</span>
            <span className="pj-ct-m">
              {r.method && <span>{r.method}</span>}
              {r.n > 1 && <span>{`${count(r.n)}件の契約をまとめた記載`}</span>}
              {r.role && r.what && <span>{`役割：${tidyText(r.role)}`}</span>}
            </span>
            {amounts && r.amount > 0 ? <Yen yen={r.amount} className="pj-ct-v" /> : <span className="pj-none pj-ct-v">金額の記載なし</span>}
          </li>
        ))}
      </ul>
    </li>
  );
}

/* ---------- 予算と執行の推移 ---------- */

/**
 * 図の下の年度（「令和3年度」）。棒が細い狭い画面では「令和3」と「年度」の間だけで2行に折る
 * （年度の書き方は yukue/docs/dates.md。「令和3」と年度を落とした形にはしない）
 */
function FyAxis({ year }: { year: number }) {
  const t = fyLabel(year);
  return t.endsWith('年度') ? (
    <>
      {t.slice(0, -2)}
      <wbr />
      年度
    </>
  ) : (
    <>{t}</>
  );
}

function YearsChart({ rows, sheet }: { rows: YearRow[]; sheet: string | null }) {
  const { bars, max } = yearBars(rows);
  if (!bars.length) return null;
  const first = bars[0];
  const last = bars[bars.length - 1];
  const doubt = bars.filter(b => b.doubt).map(b => fyLabel(b.year));
  // 合わない年度の使ったお金が目盛りをこえて、いちばん上で止めた年度があるときだけ、凡例にそう書く（ふつうは実際の高さで描いている）
  const capped = bars.some(b => b.capped);
  const summary =
    first && last
      ? `${fyLabel(first.year)}から${fyLabel(last.year)}までの、使えたお金と使ったお金。${fyLabel(last.year)}は使えたお金 ${fmtYen(last.available)}、使ったお金 ${last.spent != null ? fmtYen(last.spent) : 'まだなし'}。` +
        (doubt.length ? `${doubt.join('・')}は、使ったお金が使えたお金より多く書かれていて、シートの数字が合いません。` : '')
      : '';
  return (
    <section className="pj-sec" aria-labelledby="pjYearH">
      <SecHead id="pjYearH" title="予算と執行の推移" note={`いちばん上は ${fmtYen(max)}`} />
      <p className="pj-legend" aria-hidden="true">
        <span>
          <i className="pj-key" style={{ background: 'var(--flow-neutral)' }} />
          使えたお金
        </span>
        <span>
          <i className="pj-key" style={{ background: 'var(--accent-solid)' }} />
          使ったお金
        </span>
        {doubt.length > 0 && (
          <span>
            <i className="pj-key pj-doubt" />
            {capped ? '数字が合わない年度（いちばん上で止めています）' : '数字が合わない年度'}
          </span>
        )}
      </p>
      <div className="pj-years" role="img" aria-label={summary}>
        {bars.map(b => (
          <div className="pj-yr" key={b.year}>
            <span className="pj-yr-b">
              <i
                style={{ height: `${b.availPct}%`, background: 'var(--flow-neutral)' }}
                onPointerMove={e => showTip(e, fmtYen(b.available), `${fyLabel(b.year)} 使えたお金`)}
                onPointerLeave={hideTip}
              />
              <i
                className={b.doubt ? 'pj-doubt' : undefined}
                style={{ height: `${b.spentPct}%`, background: b.doubt ? undefined : 'var(--accent-solid)' }}
                onPointerMove={e =>
                  showTip(
                    e,
                    b.spent != null ? fmtYen(b.spent) : 'まだなし',
                    `${fyLabel(b.year)} 使ったお金${b.doubt ? '（シートの数字が合いません）' : b.rate != null ? `（執行率 ${fmtRate(b.rate)}）` : ''}`
                  )
                }
                onPointerLeave={hideTip}
              />
            </span>
            <span className="pj-yr-l">
              <FyAxis year={b.year} />
            </span>
          </div>
        ))}
      </div>
      <details className="pj-tbl">
        <summary className="mini">
          表で見る
          <Ic name="chev" />
        </summary>
        {/* 図と同じ3つ（使えたお金・使ったお金・執行率）を先に。内訳の列は右に続く（狭い画面では横にずらして見る） */}
        <p className="cap pj-tbl-cue">右へずらすと、当初予算・補正・繰越しなどの内訳も見られます。</p>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">年度</th>
                <th scope="col">使えたお金</th>
                <th scope="col">使ったお金</th>
                <th scope="col">執行率</th>
                <th scope="col">当初予算</th>
                <th scope="col">補正予算</th>
                <th scope="col">前年度から繰越し</th>
                <th scope="col">予備費など</th>
                <th scope="col">翌年度の要求</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.year}>
                  <th scope="row">
                    {fyLabel(r.year)}
                    <small>{fyWest(r.year)}</small>
                  </th>
                  <td>{fmtYen(r.available)}</td>
                  <td>{r.spent != null ? fmtYen(r.spent) : '—'}</td>
                  <td>{rateOver(r.rate) ? <span className="pj-mk warn">合わない</span> : fmtRate(r.rate)}</td>
                  <td>{fmtYen(r.initial)}</td>
                  <td>{fmtYen(r.supplementary)}</td>
                  <td>{fmtYen(r.carried)}</td>
                  <td>{fmtYen(r.reserve)}</td>
                  <td>{r.request != null ? fmtYen(r.request) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {doubt.length > 0 && (
          <p className="cap">
            {`「合わない」の年度（${doubt.join('・')}）は、使ったお金が使えたお金より多く書かれていて、シートの数字が合いません。`}
            {sheet && (
              <a className="lnk" href={sheet} target="_blank" rel="noopener">
                公式のシートで確かめる
                <NewTab />
              </a>
            )}
          </p>
        )}
      </details>
    </section>
  );
}

/* ---------- 長い文 ---------- */

/** 目的・概要。3行でたたみ、描いた高さがあふれるときだけ「続きを読む」を出す（文字数では決めない） */
function Clamp({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const body = text.trim();
  const [ref, over] = useOverflow<HTMLParagraphElement>(!open, body);
  return (
    <div className="pj-clamp-w">
      <h3 className="pj-pl-h">{title}</h3>
      <p className={open ? 'pj-text' : 'pj-text pj-clamp'} id={id} ref={ref}>
        {body}
      </p>
      {(over || open) && (
        <button className="mini" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? 'たたむ' : '続きを読む'}
          <Ic name="chev" />
        </button>
      )}
    </div>
  );
}

/* ---------- 読み込み中 ---------- */

function ProjectSkeleton() {
  return (
    <div className="pj-sk-wrap" role="status" aria-label="事業のデータを読み込んでいます">
      <LongWaitNote text={bigDataWait('事業のデータ')} />
      <div aria-hidden="true" className="pj-sk-page">
        <i className="pj-sk short" />
        <i className="pj-sk title" />
        <i className="pj-sk short" />
        <div className="pj-figs pj-sk-figs">
          <i className="pj-sk" />
          <i className="pj-sk" />
          <i className="pj-sk" />
        </div>
        <i className="pj-sk bar" />
        <i className="pj-sk bar" />
        <i className="pj-sk bar" />
      </div>
    </div>
  );
}
