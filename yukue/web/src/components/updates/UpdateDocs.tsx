/** 発表に付いていた資料（PDF・表など）と、AIが資料から作ったポイント（どのページの、どの文にもとづくか） */
import type { DocKind, DocLink, DocPoint } from '../../types.ts';
import { NewTab } from '../Bits.tsx';
import { Ext } from '../Icons.tsx';
import { Ja, P } from '../Kit.tsx';
import { AiTag } from '../UpdateBits.tsx';
import { OpenPart } from './OpenPart.tsx';

/** 資料の種類のことば */
const DOC_MARK: Record<DocKind, string> = { pdf: 'PDF', sheet: '表', csv: 'CSV', zip: 'ZIP', doc: '文書', slide: 'スライド', other: 'ファイル' };

/** PDF はそのページを開く（#page=N）。ほかの資料は、資料そのものを開く */
const pageUrl = (d: DocLink, page: number | null): string => (d.kind === 'pdf' && page ? `${d.url.replace(/#.*$/, '')}#page=${page}` : d.url);

/** ポイントの出どころ：「12ページ」。資料がいくつかあれば、資料の名前も。ページが分からなければ、資料の名前だけ */
const pageName = (d: DocLink, page: number | null, many: boolean): string => (page ? `${many ? `${d.title}・` : ''}${page}ページ` : d.title);

export function DocList({ docs }: { docs: readonly DocLink[] }) {
  if (!docs.length) return null;
  return (
    <OpenPart label="資料" className="up-docs">
      <ul className="docs">
        {docs.map((d, i) => (
          <li key={i}>
            <span className="doc-k">{DOC_MARK[d.kind]}</span>
            <a className="lnk" href={d.url} target="_blank" rel="noopener">
              <Ja text={d.title} title tail={<Ext />} />
              <NewTab />
            </a>
          </li>
        ))}
      </ul>
    </OpenPart>
  );
}

export function DocPoints({ docs, points }: { docs: readonly DocLink[]; points: readonly DocPoint[] }) {
  if (!points.length) return null;
  return (
    <OpenPart
      className="up-docs"
      label={
        <>
          資料のポイント <AiTag kind="made" link />
        </>
      }
      note="ページの元の文と照らして確かめてください"
    >
      <ul className="pts">
        {points.map((p, i) => {
          const d = docs[p.doc];
          return (
            <li key={i}>
              <p className="pt-t">
                <Ja text={p.text} />
                {d && (
                  <>
                    {' '}
                    <a className="lnk pt-p" href={pageUrl(d, p.page)} target="_blank" rel="noopener">
                      <Ja text={pageName(d, p.page, docs.length > 1)} title tail={<Ext />} />
                      <NewTab />
                    </a>
                  </>
                )}
              </p>
              <P className="pt-q">{`「${p.quote}」`}</P>
            </li>
          );
        })}
      </ul>
    </OpenPart>
  );
}
