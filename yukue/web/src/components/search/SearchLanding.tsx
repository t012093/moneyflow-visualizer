/** さがす画面で、何も打っていないとき：まとめてさがせるもの（種類ごとの、いまの件数）と、その出典 */
import { useMemo, type ReactNode } from 'react';
import { DATA_CREDITS } from '../../lib/about.ts';
import { fyFull } from '../../lib/dates.ts';
import { filterJGrants } from '../../lib/jgrants.ts';
import { KIND_NAMES, SEARCH_KINDS, type SearchKind } from '../../lib/search/types.ts';
import { listHref, programsWhat, stateWord, type SourceState } from '../../lib/search/view.ts';
import { isHttps } from '../../lib/updates.ts';
import { useApp } from '../../state/context.ts';
import { routeHref, updatesArg } from '../../state/route.ts';
import { SrcLink } from '../Bits.tsx';
import { LOAD_FAILED } from '../FileNote.tsx';
import { Go, Row, Rows, Section, When } from '../Kit.tsx';
import type { SearchData } from './useSearchData.ts';

/** 節の題。左の列では「ここでまとめて／さがせるもの」と折る */
const LAND_TITLE = (
  <>
    <span className="nb">ここでまとめて</span>
    <wbr />
    <span className="nb">さがせるもの</span>
  </>
);

export function SearchLanding({ data, today }: { data: SearchData; today: string }) {
  const { model } = useApp();
  const { corpora, states, grants, files, held } = data;
  // 受付中の補助金は「制度をさがす」の補助金の一覧と同じ数え方（受付の終わったものを外す）
  const openGrants = useMemo(() => filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today).length, [model.data.jgrants.items, today]);
  const count: Record<SearchKind, number | null> = {
    updates: model.visibleUpdates.length,
    matters: model.matters.length,
    // 受付中の補助金がまだ読めていなければ、制度と補助金の件数は出さない（人が確かめた制度の件数は、説明に書く）
    programs: grants ? null : (corpora.programs?.docs.length ?? null),
    budget: corpora.budget?.docs.length ?? null,
    projects: corpora.projects?.docs.length ?? held?.projects.n ?? null,
    payees: corpora.payees?.docs.length ?? held?.payees.n ?? null,
    datasets: corpora.datasets?.docs.length ?? held?.datasets.n ?? null
  };
  const what: Record<SearchKind, string> = {
    updates: '各府省・国会・Jグランツの発表',
    matters: '国会の議案と、予算などの節目',
    programs: programsWhat(model.programs.length, openGrants, count.programs ?? model.programs.length + openGrants, grants),
    budget: `${model.fy.label}の${model.fy.kind}の、財源・使いみち・内訳`,
    // シートの年度は、事業と支出先の画面と同じ形（「令和8年度（2026年度）のシート」：lib/dates.ts の fyFull）
    projects: files.index ? `行政事業レビューの${fyFull(files.index.sheetYear)}のシート` : '行政事業レビューの事業',
    payees: '事業のお金を受け取った法人',
    datasets: 'e-Govデータポータルに載っている、府省などのデータ'
  };
  const href: Record<SearchKind, string | null> = {
    updates: routeHref('updates', updatesArg()),
    matters: routeHref('watch'),
    programs: routeHref('find'),
    budget: routeHref('flow'),
    projects: listHref('projects', ''),
    payees: listHref('payees', ''),
    datasets: null
  };
  return (
    <>
      <Section id="sx-land" headId="sx-what" title={LAND_TITLE} note="いまの件数">
        <Rows className="sx-list">
          {SEARCH_KINDS.map(k => (
            <KindRow key={k} kind={k} n={count[k]} state={states[k]} what={what[k]} href={states[k] === 'ready' ? href[k] : null} retry={data.retry(k)} />
          ))}
        </Rows>
      </Section>
      <Sources files={files} />
    </>
  );
}

/**
 * 種類の1行。行のどこを押しても、その種類の一覧が開く。id は「もう一度読み込む」のあとにフォーカスを戻す先。
 * 件数がまだ分からないときは、件数の所を空ける（制度と補助金で、受付中の補助金がまだ読めていないときは、わけを説明に書く）。
 * 「もう一度読み込む」があるときは、行をリンクにしない（ボタンをリンクに重ねない）
 */
function KindRow({ kind, n, state, what, href, retry }: { kind: SearchKind; n: number | null; state: SourceState; what: string; href: string | null; retry: (() => void) | null }) {
  const name = KIND_NAMES[kind];
  const to = retry ? null : href;
  let act: ReactNode = null;
  if (to) {
    act = (
      <span className="sx-see" aria-hidden="true">
        一覧を見る
      </span>
    );
  } else if (retry) {
    act = (
      <button className="btn btn-ghost sx-retry" type="button" onClick={retry}>
        {LOAD_FAILED.retry}
        <span className="sr">：{name}</span>
      </button>
    );
  }
  return (
    <Row
      wide
      go={!!to}
      id={`sx-t-${kind}`}
      className={`is-${state}`}
      when={<CountWhen n={n} state={state} />}
      name={to ? <Go href={to}>{name}</Go> : name}
      sub={what}
      act={act}
    />
  );
}

function CountWhen({ n, state }: { n: number | null; state: SourceState }) {
  if (state !== 'ready') return <When className="sx-n is-wait" word={stateWord(state)} />;
  if (n === null) return <When className="sx-n is-none" />;
  return <When className="sx-n" n={n} before="" after="件" />;
}

/** 大きなデータを読む前の出典（名前・URL は、それぞれのデータの source と同じ：lib/about.ts の DATA_CREDITS） */
const creditOf = (url: string): { name: string; url: string } | null => DATA_CREDITS.find(c => c.url === url) ?? null;
const RS_CREDIT = creditOf('https://rssystem.go.jp');
const CATALOG_CREDIT = creditOf('https://data.e-gov.go.jp');

/** 公式のページへのリンク。開けるアドレスが無ければ、名前だけ */
function SrcOr({ link, text }: { link: { name: string; url: string } | null | undefined; text: string }) {
  return link && isHttps(link.url) ? <SrcLink link={{ name: link.name || text, url: link.url }} /> : <span>{text}</span>;
}

/** どの種類も、どこから来たかを言う（公式のページは新しいタブで。各府省などの一覧は、このサイトについての画面に） */
function Sources({ files }: { files: SearchData['files'] }) {
  const { model } = useApp();
  const budget = model.budget.sources?.find(s => isHttps(s.url));
  const collected = model.data.run?.sources.length ?? 0;
  const rows: [string, ReactNode][] = [
    ['政策の動き・法案と予算の案件・補助金', <a className="srcl" href={routeHref('about', 'about-sources')}>{collected ? `各府省・国会・Jグランツなど ${collected.toLocaleString('ja-JP')}か所の一覧` : '各府省・国会・Jグランツなど（一覧）'}</a>],
    ['制度', '各府省などの公式ページ（「制度をさがす」で1件ずつ開けます）'],
    ['予算の項目', <SrcOr link={budget && { name: '財務省', url: budget.url }} text="財務省" />],
    ['事業・支出先', <SrcOr link={files.index?.source ?? RS_CREDIT} text="行政事業レビュー" />],
    ['国のデータの目録', <SrcOr link={files.catalog?.source ?? CATALOG_CREDIT} text="e-Govデータポータル" />]
  ];
  return (
    <Section id="sx-src" title="出典">
      <dl className="k-dl sx-srcs">
        {rows.map(([name, from]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{from}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
