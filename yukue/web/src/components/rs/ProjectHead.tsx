/** 1つの事業の帯：いまいる場所、府省と局と番号、名前、大きな数、公式のシート */
import { type KeyFigure } from '../../lib/keyFigures.ts';
import { projectsArg } from '../../lib/projects.ts';
import { tidyText } from '../../lib/text.ts';
import { routeHref, textArg } from '../../state/route.ts';
import type { RsProject } from '../../types.ts';
import { Ja } from '../Kit.tsx';
import { FoldTitle, Term, Yen } from '../RsBits.tsx';
import { CRUMBS, Out, SubjectBand } from './parts.tsx';

interface ProjectHeadProps {
  project: RsProject;
  name: string;
  ministry: { id: string; name: string };
  figures: readonly KeyFigure[];
  /** ここに出す数のほかに、シートに金額があるか（支出先の金額、前の年度の予算など） */
  other: boolean;
  /** シートの年度（「令和8年度」） */
  year: string;
  sheet: string | null;
}

export function ProjectHead({ project: p, name, ministry, figures, other, year, sheet }: ProjectHeadProps) {
  return (
    <SubjectBand
      crumbs={ministry.id ? [...CRUMBS, { href: routeHref('projects', projectsArg({ m: ministry.id })), label: ministry.name }] : CRUMBS}
      side={
        <ul className="pj-meta">
          <li>{ministry.name}</li>
          {p.bureau && <li>{tidyText(p.bureau)}</li>}
          <li>
            <Term term="projectId" /> <span className="pj-num">{p.id}</span>
          </li>
        </ul>
      }
      action={
        <>
          {sheet && (
            <Out className="btn" href={sheet}>
              公式のシート
            </Out>
          )}
          <a className="lnk" href={routeHref('search', textArg(name))}>
            この事業名でさがす
          </a>
        </>
      }
    >
      <FoldTitle name={name} />
      <Figures figures={figures} other={other} year={year} />
    </SubjectBand>
  );
}

/** いちばん大事な数を大きく、のこりを下にそろえて。1つも無ければ、記載が無いことを言う（下に出す金額があるときは、無いものの名前だけを言う） */
function Figures({ figures, other, year }: { figures: readonly KeyFigure[]; other: boolean; year: string }) {
  const [main, ...rest] = figures;
  if (!main)
    return (
      <p className="k-top pj-none">
        <Ja text={other ? `このシートには、${year}の予算と、使ったお金の記載がありません。` : 'このシートには、金額の記載がありません。'} />
      </p>
    );
  return (
    <div className="pj-keys">
      <dl className="pj-figs">
        <div className="is-main">
          <dt>
            <Ja text={main.label} />
          </dt>
          <dd>
            <Yen yen={main.yen} />
          </dd>
          <FigNotes f={main} />
        </div>
        {rest.map(f => (
          <div key={f.key}>
            <dt>
              <Ja text={f.label} />
            </dt>
            <dd>
              <Yen yen={f.yen} />
            </dd>
            <FigNotes f={f} />
          </div>
        ))}
      </dl>
    </div>
  );
}

function FigNotes({ f }: { f: KeyFigure }) {
  if (!f.notes.length) return null;
  return (
    <dd className={f.doubt ? 'pj-fig-s is-doubt' : 'pj-fig-s'}>
      {f.notes.map(n => (
        <span key={n}>{n}</span>
      ))}
    </dd>
  );
}
