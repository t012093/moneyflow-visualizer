/** 1つの種類の結果の節：左に種類の名前・件数・ひとこと、右に行、その下に「もっと見る」と、くわしい数え方・出典 */
import type { ReactNode } from 'react';
import { fyLabel } from '../../lib/dates.ts';
import { KIND_NAMES, type SearchKind } from '../../lib/search/types.ts';
import { groupNote, groupSources, listHref, onlyNoiseSay, rowsMaxYen, totalOf } from '../../lib/search/view.ts';
import { useApp } from '../../state/context.ts';
import { SrcLink } from '../Bits.tsx';
import { FileNote } from '../FileNote.tsx';
import { Fold, Ja, P, Rows, Section } from '../Kit.tsx';
import { HitRow } from './HitRow.tsx';
import type { ResultsProps } from './SearchResults.tsx';

const num = (n: number): string => n.toLocaleString('ja-JP');

interface Props extends ResultsProps {
  kind: SearchKind;
}

export function HitGroup(props: Props) {
  const { kind, results, today, data, onMore } = props;
  const { model } = useApp();
  const r = results.kinds[kind];
  if (!r) return null;
  // 同じことばのボタンが種類ごとにあるので、どの種類のものかを、読み上げの名前で言う
  const which = <span className="sr">：{KIND_NAMES[kind]}</span>;
  // 制度と補助金で、受付中の補助金をまださがせていないとき：その1行（「もう一度読み込む」は、そのファイルだけを読み直す）。
  // 件数には「+」を付ける（人が確かめた制度だけの数を、制度と補助金のすべてとしては言わない）
  const part = kind === 'programs' && !!data.grants;
  const head = { id: `sx-s-${kind}`, headId: `sx-g-${kind}`, headClass: 'sx-gh', className: 'sx-g', title: KIND_NAMES[kind], side: part && <FileNote keys={['jgrants']} className="sx-part" /> };
  if (r.total === 0) {
    return (
      <Section {...head}>
        <NoneHere {...props} />
        <NoiseNote {...props} />
      </Section>
    );
  }
  const shown = r.hits.length;
  // 線は、画面に出ている行の中のいちばん大きい金額にそろえる（「もっと見る」で行がふえれば、また求める）
  const maxYen = rowsMaxYen(r.hits);
  const sheets = kind === 'projects' ? data.files.index : null;
  const about = groupNote(kind, sheets ? `${fyLabel(sheets.sheetYear)}の当初予算` : `${model.fy.label}の${model.fy.kind}`, r.hits.some(h => h.due?.line !== undefined), shown);
  const list = kind === 'projects' || kind === 'payees' ? kind : null;
  return (
    <Section {...head} n={part ? `${num(r.total)}+` : r.total} note={about && (about.note || about.line) ? <NoteLines note={about.note} line={about.line} /> : null}>
      <Rows ordered className="sx-rows">
        {r.hits.map(h => (
          <HitRow key={`${h.kind}:${h.id}`} hit={h} query={results.query} today={today} maxYen={maxYen} />
        ))}
      </Rows>
      {(shown < r.total || list) && (
        <div className="k-after k-acts sx-gf">
          {shown < r.total && (
            <button className="btn btn-ghost sx-more" type="button" onClick={e => onMore(kind, shown, r.total, e)}>
              もっと見る
              <span className="sx-rest">{`あと${num(r.total - shown)}件`}</span>
              {which}
            </button>
          )}
          {list && (
            <a className="lnk sx-same" href={listHref(list, results.query.text)}>
              {list === 'projects' ? '事業の一覧で、同じことばで見る' : '支出先の一覧で、同じことばで見る'}
            </a>
          )}
        </div>
      )}
      <NoiseNote {...props} />
      <div className="sx-gn">
        {about?.more && (
          <Fold label={<>数え方をくわしく{which}</>}>
            <P>{about.more}</P>
          </Fold>
        )}
        <Sources links={sourcesOf(props, groupSources(r.hits))} which={which} />
      </div>
    </Section>
  );
}

/** 見出しの下のひとことを、文ごとに1行ずつ */
function NoteLines({ note, line }: { note: string; line: string }) {
  return (
    <>
      {[note, line].filter(Boolean).map(t => (
        <span className="sx-ln" key={t}>
          <Ja text={t} />
        </span>
      ))}
    </>
  );
}

/** この種類には当たりが無いとき（出していない定例の発表だけが当たったときは、NoiseNote が言う） */
function NoneHere({ kind, results, arg, counts, onKind }: Props) {
  if ((results.kinds[kind]?.hidden ?? 0) > 0 && !arg.noise) return null;
  const others = totalOf(counts);
  return (
    <>
      <P className="k-empty sx-none">見つかりませんでした。</P>
      <div className="k-acts">
        <button className="btn btn-ghost" type="button" onClick={() => onKind(null)}>
          すべての種類で見る
          {others > 0 && <span className="sx-rest">{`${num(others)}件`}</span>}
        </button>
      </div>
    </>
  );
}

/** 政策の動きで、定例の発表（人事・入札・会見など）を出していない・出していることと、その切りかえ */
function NoiseNote({ kind, results, arg, onNoise }: Props) {
  const r = results.kinds[kind];
  if (kind !== 'updates' || !r || !(r.hidden > 0 || arg.noise)) return null;
  const said = arg.noise
    ? '人事・入札・会見などの定例の発表も出しています。'
    : r.total === 0
      ? onlyNoiseSay(r.hidden)
      : `人事・入札・会見などの定例の発表 ${num(r.hidden)}件は出していません。`;
  return (
    <div className="sx-note">
      <P>{said}</P>
      <button className="lnk" type="button" onClick={() => onNoise(!arg.noise)}>
        {arg.noise ? '定例の発表を外す' : '定例の発表も出す'}
      </button>
    </div>
  );
}

type Link = { name: string; url: string };

/** 節の出典：行政事業レビューと目録は、もとの1か所。ほかは、出ている行のもとにした公式のページ */
function sourcesOf({ kind, data }: Props, rows: Link[]): Link[] {
  const { index, catalog } = data.files;
  if ((kind === 'projects' || kind === 'payees') && index) return [{ name: index.source.name || '行政事業レビュー', url: index.source.url }];
  if (kind === 'datasets' && catalog) return [{ name: catalog.source.name || 'e-Govデータポータル', url: catalog.source.url }];
  return rows;
}

/** 出典の行に、そのまま並べる数（それより多いときは、残りをたたむ。行の多い画面で、出典の行が本文より長くならないように） */
const SOURCES_SHOWN = 3;

function Sources({ links, which }: { links: Link[]; which: ReactNode }) {
  if (!links.length) return null;
  const rest = links.slice(SOURCES_SHOWN);
  return (
    <>
      <p className="srcs">
        出典
        {links.slice(0, SOURCES_SHOWN).map(l => (
          <SrcLink key={l.url} link={l} />
        ))}
      </p>
      {rest.length > 0 && (
        <Fold label={<>{`ほかの出典 ${num(rest.length)}件`}{which}</>} className="sx-more-src">
          <p className="srcs">
            {rest.map(l => (
              <SrcLink key={l.url} link={l} />
            ))}
          </p>
        </Fold>
      )}
    </>
  );
}
