/**
 * 1つの事業（#project/予算事業ID）：行政事業レビューシートの中身を、数字と線で先に見せる。
 * 上から：帯（いまいる場所・名前・いちばん大事な数）、お金のゆくえ（予算 → 使ったお金 → 支出先）、
 * 支出先（法人ごとにまとめ、府省から直接とその先を分ける）、予算と執行の推移、目的と概要、公式のシートへのリンク。
 * シートの数字が合わない年度（使ったお金が使えたお金より多く書かれている。執行率100%超）は、執行率を事実として出さず、
 * 「合わない」と書いて公式のシートへのリンクを添える。その年度の使ったお金からは、割合を出さない。
 */
import { P, Section } from '../components/Kit.tsx';
import { LazyFailure, RsCredit, useLazyHeld } from '../components/RsBits.tsx';
import { MoneyLines } from '../components/rs/MoneyLines.tsx';
import { Out, RsWait, SubjectBand, isHttps } from '../components/rs/parts.tsx';
import { Payees } from '../components/rs/Payees.tsx';
import { ProjectHead } from '../components/rs/ProjectHead.tsx';
import { Texts } from '../components/rs/Texts.tsx';
import { Years } from '../components/rs/Years.tsx';
import { NotHere } from '../components/States.tsx';
import { loadRsIndex, loadRsProject, useLazy } from '../data/lazy.ts';
import { fyLabel } from '../lib/dates.ts';
import { keyFigures } from '../lib/keyFigures.ts';
import { flowBars, hasAnyAmount, notYetSpent, payeeYearOf, yearRows } from '../lib/project.ts';
import { ministryNames, projectIdOf } from '../lib/projects.ts';
import { tidyText } from '../lib/text.ts';
import { useUi } from '../state/context.ts';
import { routeHref, textArg } from '../state/route.ts';
import type { RsIndexFile, RsProject, RsProjectLite } from '../types.ts';
import '../styles/projects.css';

interface PageData {
  index: RsIndexFile;
  project: RsProject | null;
  lite: RsProjectLite | null;
}

async function loadPage(id: string | null): Promise<PageData> {
  // 事業を先に読む：くわしいファイルと版が合わなければ、一覧も読み直される（loadRsProject）ので、そのあとの一覧を使う
  const project = id ? await loadRsProject(id) : null;
  const index = await loadRsIndex();
  return { index, project, lite: index.projects.find(p => p.id === id) ?? null };
}

export function ProjectView() {
  const st = useUi();
  const id = projectIdOf(st.arg);
  const key = `project:${id ?? st.arg}`;
  // 読めなかったあと、読み直しているあいだも、読めなかった箱のまま待つ（フォーカスを箱に残す）
  const page = useLazyHeld(useLazy(() => loadPage(id), key), key);
  const project = page.status === 'ready' ? page.value.project : null;

  return (
    <section className="view pj" id="v-project" data-view="project">
      {page.status === 'ready' && project ? (
        // 事業が変わったら、開いた・たたんだの状態も初めから
        <ProjectPage key={project.id} data={page.value} project={project} />
      ) : (
        <>
          <SubjectBand />
          {page.status === 'loading' ? (
            <RsWait what="事業のデータ" />
          ) : page.status === 'error' ? (
            <LazyFailure state={page} what="事業のデータ">
              <a className="lnk" href={routeHref('projects')}>
                事業と支出先の一覧へ
              </a>
            </LazyFailure>
          ) : (
            <NotHere
              page
              className="pj-missing"
              title="この事業は見つかりませんでした"
              text={id ? `予算事業ID「${id}」の事業は、いまのデータにはありません。` : '予算事業IDは6けたの数字です。アドレスをお確かめください。'}
              ways={[{ href: routeHref('projects'), label: '事業と支出先の一覧へ' }]}
            />
          )}
        </>
      )}
    </section>
  );
}

function ProjectPage({ data, project: p }: { data: PageData; project: RsProject }) {
  const { index, lite } = data;
  const name = tidyText(p.name);
  const ministryId = lite?.m ?? index.ministries.find(m => m.name === p.ministry)?.id ?? '';
  const ministry = { id: ministryId, name: (ministryId && ministryNames(index).get(ministryId)) || tidyText(p.ministry) };
  const rows = yearRows(p);
  const payeeYear = payeeYearOf(index.sheetYear);
  const bars = flowBars(p, payeeYear);
  const sheet = isHttps(p.sheet) ? p.sheet : null;
  return (
    <>
      <ProjectHead project={p} name={name} ministry={ministry} figures={keyFigures(rows, index.sheetYear, lite, p.accounts)} year={fyLabel(index.sheetYear)} other={hasAnyAmount(rows, p.payees)} sheet={sheet} />

      <Section id="pjFlow" headId="pjFlowH" title="お金のゆくえ" note={bars && `${fyLabel(bars.year)}（使ったお金の記録がある、いちばん新しい年度）`}>
        {bars ? (
          <MoneyLines bars={bars} project={p} payeeYear={payeeYear} sheet={sheet} />
        ) : (
          <P className="k-text">
            {notYetSpent(rows, p.start, index.sheetYear) && p.start != null
              ? `この事業には、まだ使ったお金（執行額）の記録がありません。${fyLabel(p.start)}からの事業です。`
              : 'このシートには、使ったお金（執行額）の記録がありません。'}
          </P>
        )}
      </Section>

      <Payees project={p} rows={rows} bars={bars} payeeYear={payeeYear} sheet={sheet} />
      <Years rows={rows} sheetYear={index.sheetYear} sheet={sheet} />
      <Texts project={p} />

      <Section id="pjLink" headId="pjLinkH" title="もとの資料と検索">
        <div className="k-acts pj-links">
          {sheet && (
            <Out className="btn btn-ghost" href={sheet}>
              公式のシート
            </Out>
          )}
          {isHttps(p.url) && (
            <Out className="btn btn-ghost" href={p.url}>
              府省の事業紹介ページ
            </Out>
          )}
          <a className="btn btn-ghost" href={routeHref('search', textArg(name))}>
            この事業名でさがす
          </a>
        </div>
        <RsCredit source={index.source} />
      </Section>
    </>
  );
}
