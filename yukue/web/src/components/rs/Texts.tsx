/** 1つの事業の、区分（主要経費・事業区分・期間・進め方）と、目的・概要 */
import { useId, useState } from 'react';
import { projectsArg, yearsRun } from '../../lib/projects.ts';
import { routeHref } from '../../state/route.ts';
import type { RsProject } from '../../types.ts';
import { Ja, P, Section } from '../Kit.tsx';
import { Term, useOverflow } from '../RsBits.tsx';

export function Texts({ project: p }: { project: RsProject }) {
  const run = yearsRun(p.start, p.end);
  const text = !!(p.purpose || p.overview);
  if (!text && !p.cats.length && !p.kind && !run && !p.methods.length) return null;
  return (
    <Section id="pjText" headId="pjTextH" title={text ? '目的と概要' : '事業の区分'} className="pj-texts">
      {p.purpose && <Clamp title="目的" text={p.purpose} />}
      {p.overview && <Clamp title="概要" text={p.overview} />}
      {text && <P className="k-note">長い文は、シートの途中までです。全文は公式のシートにあります。</P>}
      <Kinds project={p} run={run} />
    </Section>
  );
}

/** 公式の区分。ことば（主要経費・事業区分・進め方）を押すと、短い説明が出る（components/RsBits.tsx の Term） */
function Kinds({ project: p, run }: { project: RsProject; run: string | null }) {
  const [first] = p.cats;
  return (
    <dl className="k-dl pj-tags">
      {first && (
        <div>
          <dt>
            <Term term="mainCost" />
          </dt>
          <dd>
            <ul className="pj-cats">
              {p.cats.map(c => (
                <li key={c}>
                  <a className="lnk pj-cat" href={routeHref('projects', projectsArg({ c }))}>
                    {c}
                  </a>
                </li>
              ))}
            </ul>
            {/* 2つめからの区分の一覧には、この事業は出ない（一覧と合計は先頭の区分で数える）ことを、そこで言っておく */}
            {p.cats.length > 1 && <P className="k-note">{`一覧と合計では、先頭の「${first}」で数えています。ほかの区分の一覧には出ません。`}</P>}
          </dd>
        </div>
      )}
      {p.kind && (
        <div>
          <dt>
            <Term term="kind" values={[p.kind]} />
          </dt>
          <dd>{p.kind}</dd>
        </div>
      )}
      {run && (
        <div>
          <dt>期間</dt>
          <dd>{run}</dd>
        </div>
      )}
      {p.methods.length > 0 && (
        <div>
          <dt>
            <Term term="methods" values={p.methods} />
          </dt>
          <dd className="pj-kind">{p.methods.join('・')}</dd>
        </div>
      )}
    </dl>
  );
}

/** 目的・概要。3行でたたみ、描いた高さがあふれるときだけ「続きを読む」を出す（文字数では決めない） */
function Clamp({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const body = text.trim();
  const [ref, over] = useOverflow<HTMLParagraphElement>(!open, body);
  return (
    <div className="pj-clamp-w">
      <h3 className="k-h3">{title}</h3>
      <p className={open ? 'pj-text' : 'pj-text is-fold'} id={id} ref={ref}>
        <Ja text={body} />
      </p>
      {(over || open) && (
        <button className="lnk" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? 'とじる' : '続きを読む'}
          <span className="sr">：{title}</span>
        </button>
      )}
    </div>
  );
}
