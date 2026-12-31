/** お金の流れの、出典の書き方：文の中の資料の名前のリンク、人口の説明、資料と場所の一覧、数字の扱いの説明 */
import { Fragment } from 'react';
import { citeParts, groupRefs, popSource, sentences, shortSourceName, type SourceRef } from '../../lib/flowDetail.ts';
import type { Unit } from '../../lib/format.ts';
import { useApp } from '../../state/context.ts';
import type { BudgetSource } from '../../types.ts';
import { NewTab, SrcLink } from '../Bits.tsx';
import { Fold, Ja, P } from '../Kit.tsx';

/** 文の中の資料へのリンク（新しいタブで開く） */
const Doc = ({ url, children, note }: { url: string; children: string; note?: string }) => (
  <a className="mn-doc" href={url} target="_blank" rel="noopener">
    <Ja text={children} title />
    {note ? <span className="sr">{note}</span> : <NewTab />}
  </a>
);

/** 文の中の資料の名前（「…」）を、その資料へのリンクにする。区切りの「・」は前のことばに付けて、行の頭に来ないようにする。名前の前では折ってよい */
export function Cite({ text }: { text: string }) {
  const { model } = useApp();
  return (
    <>
      {citeParts(text.replaceAll(' ・ ', '\u00a0・ '), model.budget.sources ?? []).map((p, i) => (
        <Fragment key={i}>
          {p.source && i > 0 && <wbr />}
          {p.source ? <Doc url={p.source.url}>{p.text}</Doc> : <Ja text={p.text} />}
        </Fragment>
      ))}
    </>
  );
}

/** 資料の名前を「・」でならべたもの */
export const DocList = ({ sources }: { sources: readonly BudgetSource[] }) => (
  <>
    {sources.map((s, i) => (
      <Fragment key={s.id}>
        {i > 0 && '・'}
        <Doc url={s.url}>{shortSourceName(s.name)}</Doc>
      </Fragment>
    ))}
  </>
);

/** 金額の見かたの説明。人口の数字は、統計局の資料へのリンク。兆円は、全体のページだけ（出どころの金額を、数字だけで書くため：lib/flow/lines.ts の shortAmount） */
export function UnitNote({ unit }: { unit: Unit }) {
  const { model } = useApp();
  if (unit === 'man') return <span className="mn-unit"><Ja text="「1万円のうち」は、国の予算の総額を1万円としたときの金額です。" /></span>;
  if (unit === 'cho') return <span className="mn-unit"><Ja text="単位は兆円です。" /></span>;
  const pop = popSource(model.budget);
  return (
    <span className="mn-unit">
      「1人あたり」は、金額を
      {pop ? <Doc url={pop.url} note={`（出典：${shortSourceName(pop.name)}。新しいタブで開きます）`}>{model.fy.popNote}</Doc> : model.fy.popNote}
      で割った値です。
    </span>
  );
}

/** 出典の一覧（資料の名前と、資料の中の場所）。同じ資料は1つにまとめ、場所を並べる */
export function SourceList({ refs }: { refs: readonly SourceRef[] }) {
  if (!refs.length) return null;
  return (
    <ul className="mn-srcs">
      {groupRefs(refs).map(r => (
        <li key={r.source.id}>
          <SrcLink link={r.source} />
          {r.wheres.map(w => (
            <P key={w}>{w}</P>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** 数字がどう作られたか（四捨五入、足した数のずれ、記録に無いこと）。長いので、たたんでおく */
export function AboutNumbers({ whole }: { whole: boolean }) {
  const { fy } = useApp().model;
  const text = [...(whole ? sentences(fy.capRoot).slice(1) : sentences(fy.capDrill)), ...sentences(fy.dataNote)].join('');
  if (!text) return null;
  return (
    <Fold label="数字について">
      <P>{text}</P>
    </Fold>
  );
}
