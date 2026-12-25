/**
 * ホームのはじまり：国の予算の川（出どころ → 使いみち）と、えらんだ使いみちの内訳・3つの数・10年。
 * 図は読み上げに出ないので、同じ数を、一覧とボタンで読める（components/flow/River.tsx）
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRunRecords } from '../../data/runs.ts';
import { DATA_CREDITS } from '../../lib/about.ts';
import { collectedText, collectedWhat } from '../../lib/dates.ts';
import { fileStatus } from '../../data/load.ts';
import { changeOf, changeText, citedSources, popSource } from '../../lib/flowDetail.ts';
import type { FlowItem } from '../../lib/flow/lines.ts';
import { CHO, lineUnit, unitText } from '../../lib/flow/lines.ts';
import { POOL_ID } from '../../lib/flowModel.ts';
import { amountText, pieces, totalOf } from '../../lib/format.ts';
import { projectsFigure } from '../../lib/home.ts';
import { detailOf, moneyModel, splitHeading, type UseDetail } from '../../lib/homeMoney.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { SrcLink } from '../Bits.tsx';
import { LOAD_FAILED, LoadFailed } from '../FileNote.tsx';
import { River } from '../flow/River.tsx';
import { Split } from '../flow/Split.tsx';
import { Years, yearsUnit } from '../flow/Years.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Ja, Num } from '../Kit.tsx';
import { AskForm } from './AskForm.tsx';
import { setHome, useHome } from './homeState.ts';
import { keepAt } from './keepAt.ts';

export function Money() {
  const { model } = useApp();
  const { budget, fy } = model;
  const m = useMemo(() => moneyModel(budget), [budget]);
  const picked = useHome().use;
  const chosen = picked && m.uses.some(u => u.id === picked) ? picked : m.largest;
  const detail = useMemo(() => detailOf(budget, chosen), [budget, chosen]);
  const changes = useMemo(
    () =>
      new Map(
        budget.use.map(u => {
          const c = changeOf(budget, { id: u.id, kind: 'use' });
          return [u.id, c && changeText(c).amount];
        })
      ),
    [budget]
  );
  const pool = changeOf(budget, { id: POOL_ID, kind: 'pool' });
  const poolText = pool && changeText(pool);
  const total = citedSources(fy.srcChip, budget.sources ?? [])[0] ?? null;
  const [say, asideH] = useAsideHeight();
  const note = (i: FlowItem): ReactNode => {
    const c = changes.get(i.id);
    return c ? (
      <>
        <span className="hm-from">前年度から</span>
        <span className="nb">{c}</span>
      </>
    ) : null;
  };
  const caption = (
    <>
      <p className="hm-fy">
        <span className="nb">{fy.label}</span>
        <wbr />
        <span className="nb">{`（${fy.west}）`}</span>
        <wbr />
        {fy.kind}
      </p>
      <p>単位は兆円</p>
      {total && (
        <p>
          <SrcLink link={{ name: `出典：${ministry(fy.srcChip)}`, url: total.url }} />
        </p>
      )}
      {pool?.source && pool.source.id !== total?.id && (
        <p>
          <SrcLink link={{ name: '前年度の出典', url: pool.source.url }} />
        </p>
      )}
    </>
  );
  const flow = { sources: m.sources, uses: m.uses, total: m.total, asideH, amount: m.amount };
  return (
    <>
      <River
        {...flow}
        chosen={chosen}
        onPick={use => keepAt(`hu-${use}`, () => setHome({ use }))}
        idOf={id => `hu-${id}`}
        note={note}
        totalNote={poolText && `前年度から${poolText.amount}${poolText.rate ? `（${poolText.rate}）` : ''}`}
        caption={caption}
        parts={detail?.parts}
        partsTitle={detail ? splitHeading(detail) : undefined}
        partsEnd={
          detail && (
            <>
              {/* 内訳のデータが無い使いみち：線と行の代わりに、見出しと3つの数 */}
              {!detail.parts.length && (
                <>
                  <h2 className="hm-solo">{splitHeading(detail)}</h2>
                  <Facts d={detail} />
                </>
              )}
              <DetailLink d={detail} />
            </>
          )
        }
      >
        <div className="hm-say" ref={say}>
          <h1>
            国のお金の、
            <br />
            ゆくえ。
          </h1>
          {/* 細い画面では見出しのすぐ下（小さい電話の最初の画面にも入る所）、広い画面では聞く欄のあと（styles/home.css の order） */}
          <Collected />
          <p className="hm-lead">
            <Line text={`国の予算は${amountText({ v: fy.total, exact: fy.exact })}。`} />
            <Line text={`${m.from}を集め、${pieces(m.uses.length)}に分けて使います。`} />
            <Line text={`線1本が、約${unitText(lineUnit(m.total))}です。`} />
          </p>
          <div className="hm-cap">
            {poolText && <p>{`前年度から${poolText.amount}`}</p>}
            {caption}
          </div>
          <AskForm />
        </div>
      </River>
      {detail && (
        <Split {...flow} chosen={detail.id} parts={detail.parts} desc={i => detail.desc.get(i.id)} head={<SplitHead d={detail} />}>
          <Facts d={detail} />
          {/* ふだんは10年の図のそばにある */}
          {!detail.years && <DetailLink d={detail} />}
        </Split>
      )}
      <Ten d={detail} />
    </>
  );
}

/** 1つの文。行が足りないときは、文の切れ目で折る */
const Line = ({ text }: { text: string }) => (
  <span className="sn">
    <Ja text={text} />
  </span>
);

/** 「財務省「令和8年度予算」」から、出したところの名前だけ */
const ministry = (chip: string): string => /^[^「」（(]+/.exec(chip)?.[0].trim() ?? chip;

/**
 * 前に測った高さ。「戻る」で来たとき、はじめから同じ形で描かないと、もとの位置に戻せない。
 * はじめの値は、広い画面（1400px から）でのいつもの高さ：当たっていれば、いちばん計算の重い図を1度だけで描ける（ちがえば、測ってから描きなおす）
 */
let lastAside = 510;

/** 見出しと文の高さを測って、図がその下を通るようにする（欄の下の1行は、つながり方で行数が変わる） */
function useAsideHeight(): [(el: HTMLDivElement | null) => void, number] {
  const [h, setH] = useState(lastAside);
  const ro = useRef<ResizeObserver | null>(null);
  useEffect(() => () => ro.current?.disconnect(), []);
  const [ref] = useState(() => (el: HTMLDivElement | null): void => {
    ro.current?.disconnect();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = (): void => {
      if (!el.offsetHeight || Math.abs(lastAside - el.offsetHeight) <= 1) return;
      lastAside = el.offsetHeight;
      setH(lastAside);
    };
    ro.current = new ResizeObserver(read);
    ro.current.observe(el);
    read();
  });
  return [ref, h];
}

/** いつ集めた内容か（最初の画面で分かるように）。動きと補助金の日時がちがえば、動きだけを言う（補助金は、その節で言う） */
function Collected() {
  const { model } = useApp();
  const { today } = useUi();
  const { updates, jgrants } = model.data;
  const at = collectedText(updates.generatedAt, today);
  if (!at) return null;
  const grantsAt = fileStatus(model.data, 'jgrants').state === 'missing' ? null : jgrants.generatedAt;
  return (
    <p className="hm-got">
      <KeepDates text={`${collectedWhat(updates.generatedAt, grantsAt, today)}は、${at}に集めました。`} />
    </p>
  );
}

/* ---------- えらんだ使いみち ---------- */

const DetailLink = ({ d }: { d: UseDetail }) => (
  <a className="lnk" href={routeHref('flow', textArg(d.id))}>
    {`${d.name}をくわしく見る`}
  </a>
);

function SplitHead({ d }: { d: UseDetail }) {
  const { fy } = useApp().model;
  const unit = lineUnit(totalOf(fy) * CHO);
  const small = d.parts.some(p => p.oku < unit);
  return (
    <>
      <h2>{splitHeading(d)}</h2>
      {d.parts.length > 0 && <p>{`線1本が、およそ${unitText(unit)}。${small ? `${unitText(unit)}に満たないものは点線1本です。` : ''}`}</p>}
    </>
  );
}

function Facts({ d }: { d: UseDetail }) {
  const { model } = useApp();
  const pop = popSource(model.budget);
  return (
    <dl className="hm-facts">
      <div>
        <dt>{`${d.name}は、国の予算1万円のうち`}</dt>
        <dd>
          <Money1 text={d.man} />
          <small className="hm-q">{`（全体の${d.share}）`}</small>
        </dd>
      </div>
      {d.perCapita && (
        <div>
          <dt>国民1人あたりにすると</dt>
          <dd>
            <Money1 text={d.perCapita} /> {pop && <SrcLink link={{ name: '人口の出典', url: pop.url }} />}
          </dd>
        </div>
      )}
      {d.change && (
        <div>
          <dt>前年度から</dt>
          <dd>
            <Money1 text={d.change.amount} />
            {d.change.rate && <small className="hm-q">{`（${d.change.rate}）`}</small>}
          </dd>
        </div>
      )}
    </dl>
  );
}

/** 「約31.9万円」の数だけを大きく */
const Money1 = ({ text }: { text: string }) => (
  <span className="nb">
    {text.split(/([+−-]?\d[\d,.]*)/).map((t, i) =>
      i % 2 ? (
        <span key={i} className="n">
          {t}
        </span>
      ) : (
        t && <small key={i}>{t}</small>
      )
    )}
  </span>
);

/* ---------- 10年と、事業・支出先 ---------- */

function Ten({ d }: { d: UseDetail | null }) {
  return (
    <section className="hm-ten" aria-label={d ? `${d.name}の移り変わりと、事業ごとのお金` : undefined}>
      {d?.years && (
        <div className="hm-ten-y">
          <div className="hm-ten-h">
            <h2>{`${d.name}の${d.years.names.length}年`}</h2>
            <p>{`線1本が、およそ${unitText(yearsUnit(d.years.values))}。各年度の当初予算です。単位は兆円。`}</p>
            <DetailLink d={d} />
          </div>
          <Years years={d.years.names} values={d.years.values} name={d.name} />
        </div>
      )}
      <Projects />
    </section>
  );
}

const RS = DATA_CREDITS[0];

/** 事業と支出先の数。収集の記録にある数だけを読む（大きな事業のファイルは、画面を開いたときに） */
function Projects() {
  const { store, model } = useApp();
  const { state, report, retry } = useRunRecords(model.data, () => store.retryFile('run')).datasets;
  const fig = projectsFigure(state, report?.sources ?? null);
  return (
    <div className="hm-pj" aria-busy={fig.kind === 'loading'}>
      <h2 id="homeProjectsH">事業と支出先</h2>
      {fig.kind === 'failed' ? (
        retry ? (
          <LoadFailed what="事業の数" size="line" onRetry={retry} />
        ) : (
          <p role="status">{`${LOAD_FAILED.head('事業の数')}。`}</p>
        )
      ) : fig.kind === 'none' ? (
        <p role="status">{fig.text}</p>
      ) : fig.kind === 'loading' ? (
        <p>事業の数を読み込んでいます…</p>
      ) : (
        <p>
          <Num n={fig.projects} after="の事業" />
          {fig.payees != null && (
            <>
              と、
              <Num n={fig.payees} after="の支出先（法人）" />
            </>
          )}
        </p>
      )}
      {RS && <SrcLink link={{ name: '出典：行政事業レビュー', url: RS.url }} />}
      <p className="hm-pj-a">
        <a className="lnk" href={routeHref('projects')}>
          事業と支出先を見る
        </a>
        <a className="lnk" href={routeHref('flow')}>
          お金の流れをくわしく見る
        </a>
      </p>
    </div>
  );
}
