/**
 * このサイトについての「数字と情報の出どころ」：情報源の数、収集がいつ・うまくいったか、載せているもの6つの数と出どころ、情報源ごとの記録。
 * 数と日時は、ホームの「データの新しさ」と同じまとめ（lib/about.ts の collectionStatus と groupLine）から書く。
 * まだ届いていない・読めなかった数は、数の代わりに、そう書く（0 とは言わない）
 */
import type { ReactNode } from 'react';
import { FETCH_KIND } from '../../content.ts';
import { fileStatus, OPTIONAL_KEYS, DATA_FILES } from '../../data/load.ts';
import { CATALOG_SOURCE_ID, heldCount, listedCount, RS_SOURCE_ID, type RunRecords } from '../../data/runs.ts';
import {
  groupLine,
  isManual,
  JGRANTS_PORTAL,
  latestIso,
  manualText,
  missingText,
  routineNote,
  routineOnlyIds,
  sourceOverview,
  type CollectionKey,
  type CollectionStatus
} from '../../lib/about.ts';
import { collectedText, dayText, jstDayOf } from '../../lib/dates.ts';
import { filterJGrants } from '../../lib/jgrants.ts';
import { useApp } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import type { SourceStatus } from '../../types.ts';
import { SrcLink } from '../Bits.tsx';
import { fileNames, fileWaits } from '../FileNote.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { P, Row, Rows, Section, When } from '../Kit.tsx';
import { SourceLog, type LogRow } from './SourceLog.tsx';

const count = (n: number): string => n.toLocaleString('ja-JP');
/** Jグランツの情報源の ID（収集システムの登録名）。受付中の補助金の数も添える */
const JGRANTS_SOURCE_ID = 'jgrants';
const KINDS = Object.keys(FETCH_KIND) as SourceStatus['kind'][];
const kindsText = (kinds: Record<SourceStatus['kind'], number>): string =>
  KINDS.filter(k => kinds[k] > 0)
    .map(k => `${FETCH_KIND[k]} ${kinds[k]}`)
    .join('・');

/** 数の代わりに出す一言（読み込み中・まだない・読めなかった）と、読み直すボタン */
interface NoFigure {
  text: string;
  retry?: (() => void) | undefined;
}
interface Figure {
  n: number | null;
  none: NoFigure | null;
}

/**
 * 大きなデータの数。収集の記録の held（なければ、成功した回の件数）から読む（data/runs.ts の heldCount）。
 * 記録に数がないときは、そう書く（大きなファイルを読んで数えることはしない）
 */
function heldFigure(record: RunRecords['datasets'], n: number | null): Figure {
  if (n != null) return { n, none: null };
  if (record.state === 'loading') return { n: null, none: { text: '数を読み込んでいます…' } };
  if (record.state === 'failed') return { n: null, none: { text: '数を読み込めませんでした。', retry: record.retry } };
  if (record.state === 'absent') return { n: null, none: { text: 'まだ集めていません。' } };
  return { n: null, none: { text: '数は、収集の記録にありません。' } };
}

const lastOkOf = (s: SourceStatus | null, today: string): string | null => {
  const at = s ? collectedText(s.ok ? (s.checkedAt ?? s.lastOk) : s.lastOk, today) : null;
  return at ? `最後に集めたのは ${at}` : null;
};

interface SubjectProps {
  name: string;
  fig: Figure;
  unit: string;
  what: ReactNode;
  /** 取り方・いつ集めたか・ほかの数（「 ・ 」でつなぐ） */
  meta: (string | null | undefined | false)[];
  /** このサイトの中の、それを見る画面 */
  go?: { label: string; href: string };
  link?: { name: string; url: string } | null;
  /** 直近の収集が失敗した（ことばで言う） */
  failed?: string | false;
}

/** 載せているもの1つ：数／名前・何か・いつ・どこから */
function Subject({ name, fig, unit, what, meta, go, link, failed }: SubjectProps) {
  return (
    <Row
      wide
      data-failing={failed ? 'true' : undefined}
      when={fig.n === null ? null : <When n={count(fig.n)} before="" after={unit} />}
      name={name}
      sub={what}
      mid={
        <>
          {fig.none && (
            <p className="k-state" role="status">
              {fig.none.text}
              {fig.none.retry && (
                <button className="lnk ab-again" type="button" onClick={fig.none.retry}>
                  もう一度読み込む
                </button>
              )}
            </p>
          )}
          {failed && <P className="k-state">{failed}</P>}
          <p className="k-sub">
            <KeepDates text={meta.filter(Boolean).join(' ・ ')} />
          </p>
          {(go || link) && (
            <p className="srcs ab-go">
              {go && (
                <a className="srcl" href={go.href}>
                  {go.label}
                </a>
              )}
              {link && <SrcLink link={link} />}
            </p>
          )}
        </>
      }
    />
  );
}

/** 集められなかった情報源があるか、の1文 */
function failText(status: CollectionStatus, routineSay: string | null): string {
  if (status.failing > 0) return `${count(status.failing)}件。わけは、下の表にあります。${routineSay ? `ほかに${routineSay}。` : ''}`;
  if (status.loading) return 'もう1つの記録を読み込んでいます…';
  if (routineSay) return `${routineSay}（下の表）。`;
  return status.unread.length ? '読めた記録の中では、どれも集められています。' : 'どれも集められています。';
}

export function Sources({ records, status, today }: { records: RunRecords; status: CollectionStatus; today: string }) {
  const { store, model } = useApp();
  const { fy, data, budget } = model;
  const run = records.updates.report;
  const big = records.datasets.report;
  // 定例の発表しか届いていない情報源（表の結果と、まとめの一言の両方を、これから書く）
  const routineIds = routineOnlyIds(run, model.updates);
  const retryOf: Record<CollectionKey, (() => void) | undefined> = { updates: records.updates.retry, datasets: records.datasets.retry };

  /** 「制度をさがす」に出している、受付中の補助金の数。補助金のファイルは、起動のあとに届くことがある */
  const openGrants = filterJGrants(data.jgrants.items, { query: '', area: '' }, today).length;
  const jgFile = fileStatus(data, 'jgrants');
  const jgFig: Figure =
    jgFile.state === 'waiting'
      ? { n: null, none: { text: '数を読み込んでいます…' } }
      : jgFile.state === 'missing'
        ? { n: null, none: { text: jgFile.file.kind === 'absent' ? 'まだ集めていません。' : '数を読み込めませんでした。' } }
        : { n: openGrants, none: null };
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
  const rsPayees = heldCount(rs, 'payees');
  // 手で取り込むもの（refresh が manual）は、集められた・られなかったの代わりに、最後に取り込んだ日を出す
  const rsManual = !!rs && isManual(rs);

  const programDay = jstDayOf(latestIso(model.programs.map(p => (p.checkedAt ? `${p.checkedAt}T00:00:00+09:00` : null))));
  const budgetHome = budget.sources?.find(s => s.id === 'mof-fy2026') ?? null;
  // 収集の記録のほかに、読めなかったデータ・まだ届いていないデータ（収集の記録は、上の行で読み直せる）。
  // 読めなかったものは、そのファイルだけを読み直せる（まだ集めていないものには、読み直しは出さない）
  const missing = data.missing.filter(m => m.path !== DATA_FILES.run);
  const others = fileWaits(data, OPTIONAL_KEYS.filter(k => k !== 'run'));

  const log: LogRow[] = [
    ...(run?.sources ?? []).map((s): LogRow => {
      const n = listed.get(s.id) ?? { shown: 0, routine: 0 };
      return {
        s,
        routine: routineIds.has(s.id),
        listed: `${count(n.shown)}件`,
        more: [n.routine > 0 && `ほかに、定例の発表 ${count(n.routine)}件`, s.id === JGRANTS_SOURCE_ID && jgFig.n !== null && `ほかに、受付中の補助金 ${count(openGrants)}件`].filter((m): m is string => !!m)
      };
    }),
    // 掲載中は、上の行と同じく手元の件数（held）から。直近の取り込みが失敗しても、載せている数は出す
    ...(big?.sources ?? []).map((s): LogRow => {
      const n = listedCount(s);
      return { s, routine: false, listed: n == null ? '―' : `${count(n)}件`, more: [] };
    })
  ];

  return (
    <Section
      id="about-sources"
      title="数字と情報の出どころ"
      n={status.sources || undefined}
      unit="の情報源"
      note={status.sources > 0 && `${kindsText(status.kinds)}${status.unread.length ? '（読めなかった記録の分は、入っていません）' : ''}`}
    >
      <P className="k-text ja">国のお金（予算）のゆくえと政策の動きを、府省などが公表した資料から集めて、ひと目で分かる形にしています。</P>
      <dl className="k-dl ab-when">
        {status.sources > 0 && (
          <div data-failing={status.failing > 0 ? 'true' : undefined}>
            <dt>集められなかった情報源</dt>
            <dd className={status.failing > 0 ? 'is-b' : undefined}>{failText(status, routineNote(routineIds.size))}</dd>
          </div>
        )}
        {status.groups.map(g => (
          <div key={g.key} data-state={g.state}>
            <dt>{`${g.label}の収集`}</dt>
            <dd>
              <KeepDates text={groupLine(g, today)} />
              {(g.state === 'failed' || g.state === 'absent') && retryOf[g.key] && (
                <button className="lnk ab-again" type="button" onClick={retryOf[g.key]}>
                  もう一度読み込む
                </button>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {missing.length > 0 && (
        <p className="k-state ab-miss" role="status" tabIndex={-1}>
          {`読み込めなかったデータ：${missing.map(missingText).join('、')}。`}
          {others.failed.length > 0 && (
            <button
              className="lnk ab-again"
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
      {others.waiting.length > 0 && <p className="k-hint ab-miss" role="status">{`${fileNames(others.waiting)}を読み込んでいます…`}</p>}

      <h3 className="k-h3 ab-h3">載せているもの</h3>
      <Rows>
        {/* 数は、政策の動きの一覧と、さがすの「政策の動き」と同じ数え方（定例の発表を除く）。定例の発表の数は、分けて言う */}
        <Subject
          name="政策の動き"
          fig={{ n: model.visibleUpdates.length, none: null }}
          unit="件"
          what={run ? `府省・官邸・国会など${count(updSources.length)}の情報源の、新着の発表（題・日付・発表元へのリンク）` : '府省・官邸・国会などの、新着の発表（題・日付・発表元へのリンク）'}
          meta={[
            ...(run ? [kindsText(upd.kinds), `新しく加わった動き ${count(run.totals.added)}件`, upd.lastOk && `最後に集めたのは ${collectedText(upd.lastOk, today)}`] : [groupLine(status.groups[0]!, today)]),
            routine > 0 && `ほかに${count(routine)}件の定例の発表（人事・入札・会見など）は、ふだんは出しません`
          ]}
          go={{ label: '政策の動きを見る', href: routeHref('updates') }}
          failed={upd.failing > 0 && `${count(upd.failing)}つの情報源は、集められませんでした。`}
        />
        <Subject
          name="受付中の補助金"
          fig={jgFig}
          unit="件"
          what="Jグランツに出ている補助金の、名前・受付の期間・対象の地域・上限額"
          meta={[jg ? FETCH_KIND[jg.kind] : null, lastOkOf(jg, today)]}
          link={{ name: 'Jグランツ', url: JGRANTS_PORTAL }}
          failed={!!jg && !jg.ok && '直近の収集は失敗しました。'}
        />
        <Subject
          name="事業と支出先"
          fig={heldFigure(records.datasets, heldCount(rs, 'projects'))}
          unit="事業"
          what="国の事業ごとの予算・執行と、お金が渡った先（行政事業レビュー）"
          meta={[rsPayees != null && `支出先（法人）は ${count(rsPayees)}`, ...(rsManual ? ['公開された表の取り込み（年に数回）', manualText(rs, today)] : ['公開された表の取り込み（年に数回、手で）', lastOkOf(rs, today)])]}
          go={{ label: '事業と支出先を見る', href: routeHref('projects') }}
          link={{ name: '行政事業レビュー見える化サイト', url: 'https://rssystem.go.jp' }}
          failed={!!rs && !rs.ok && !rsManual && '直近の収集は失敗しました（前に取り込んだものを載せています）。'}
        />
        <Subject
          name="国のデータの目録"
          fig={heldFigure(records.datasets, heldCount(cat, 'datasets'))}
          unit="件"
          what="府省などが公開しているデータの、名前・提供元・形式"
          meta={[cat ? FETCH_KIND[cat.kind] : null, lastOkOf(cat, today)]}
          link={{ name: 'e-Govデータポータル', url: 'https://data.e-gov.go.jp' }}
          failed={!!cat && !cat.ok && '直近の収集は失敗しました（前に集めたものを載せています）。'}
        />
        <Subject
          name="お金の流れ"
          fig={{ n: budget.sources?.length ?? 0, none: null }}
          unit="の資料"
          what={`${fy.label}の一般会計（総額・財源・使いみち・内訳・10年の推移）`}
          meta={['財務省などの資料から、人が写して照らし合わせています']}
          go={{ label: 'お金の流れを見る', href: routeHref('flow') }}
          link={budgetHome ? { name: fy.srcChip, url: budgetHome.url } : null}
        />
        <Subject
          name="制度の一覧"
          fig={{ n: model.programs.length, none: null }}
          unit="の制度"
          what="個人・事業者・団体向けの主な制度の、金額と条件"
          meta={['担当の府省などの公式ページで、人が確かめています', programDay && `${dayText(programDay, today)}までに確認`]}
          go={{ label: '制度をさがす', href: routeHref('find') }}
        />
      </Rows>
      {log.length > 0 && <SourceLog rows={log} n={status.sources} />}
    </Section>
  );
}
