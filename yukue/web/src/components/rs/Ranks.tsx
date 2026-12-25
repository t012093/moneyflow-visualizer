/** 国の事業の全体の姿：府省ごと・主要経費ごとの、当初予算の大きい順。行を押すと、その府省・区分の事業を並べる */
import { useMemo, useState, type ReactNode } from 'react';
import { barPct, count, rankCategories, rankMinistries } from '../../lib/projects.ts';
import { fmtYen } from '../../lib/yen.ts';
import type { RsIndexFile } from '../../types.ts';
import { Ja, Row, Section } from '../Kit.tsx';
import { ACCOUNT_COLOR, Bar, Term, Yen } from '../RsBits.tsx';

/** はじめに出す数 */
const RANK_TOP = 8;

interface RankItem {
  key: string;
  name: string;
  total: number;
  general: number;
  special: number;
  projects: number;
}

export function Ranks(props: { index: RsIndexFile; names: Map<string, string>; onMinistry: (id: string) => void; onCategory: (name: string) => void }) {
  const { index, names } = props;
  const t = index.totals;
  const ministries = useMemo<RankItem[]>(
    () => rankMinistries(index.ministries).map(({ m, total }) => ({ key: m.id, name: names.get(m.id) ?? m.name, total, general: m.general, special: m.special, projects: m.projects })),
    [index, names]
  );
  const cats = useMemo<RankItem[]>(
    () => rankCategories(index.categories).map(c => ({ key: c.name, name: c.name, total: c.budget, general: c.budget, special: 0, projects: c.projects })),
    [index]
  );
  // 2つの順位は見くらべるので、線は1つの目盛り（両方の最大）で引く。同じ金額は同じ長さになる
  const max = [...ministries, ...cats].reduce((m, it) => Math.max(m, it.total), 0);
  return (
    <>
      <Rank
        id="pjRankM"
        title="府省ごと"
        what="府省ごとの一覧"
        note="当初予算（一般会計と特別会計）です。府省の名前を押すと、その府省の事業を並べます。"
        side={
          <dl className="pj-figs pj-legend">
            <div>
              <dt>
                <i className="pj-key" style={{ background: ACCOUNT_COLOR.general }} />
                一般会計
              </dt>
              <dd>
                <Yen yen={t.general} />
              </dd>
            </div>
            <div>
              <dt>
                <i className="pj-key" style={{ background: ACCOUNT_COLOR.special }} />
                特別会計
              </dt>
              <dd>
                <Yen yen={t.special} />
              </dd>
            </div>
          </dl>
        }
        items={ministries}
        max={max}
        onPick={props.onMinistry}
        className="pj-over"
      />
      <Rank
        id="pjRankC"
        title={
          <>
            <Term term="mainCost" />
            ごと
          </>
        }
        what="主要経費ごとの一覧"
        note="一般会計の当初予算です。線は、府省ごとと同じ目盛りです。区分の名前を押すと、その区分の事業を並べます。"
        items={cats}
        max={max}
        onPick={props.onCategory}
      />
    </>
  );
}

/** what は、読み上げの名前で、どちらの一覧のボタンかを言うことば */
function Rank(props: { id: string; title: ReactNode; what: string; note: string; side?: ReactNode; items: readonly RankItem[]; max: number; onPick: (key: string) => void; className?: string }) {
  const [all, setAll] = useState(false);
  const { id, items, max } = props;
  const shown = all ? items : items.slice(0, RANK_TOP);
  return (
    <Section id={`${id}S`} headId={`${id}H`} title={props.title} note={props.note} side={props.side} className={props.className ? `pj-rank ${props.className}` : 'pj-rank'}>
      <ol className="k-rows" id={id}>
        {shown.map(it => (
          <Row
            key={it.key}
            go
            name={
              <button className="k-go pj-rank-row" type="button" onClick={() => props.onPick(it.key)}>
                <span className="pj-rank-n">
                  <Ja text={it.name} title />
                </span>
              </button>
            }
            sub={`${count(it.projects)}事業`}
            amount={it.total > 0 ? <Yen yen={it.total} className="pj-rank-v" /> : <span className="pj-rank-v">0円</span>}
            more={
              <>
                {it.general > 0 && it.special > 0 && <span className="sr">{`（一般会計 ${fmtYen(it.general)}、特別会計 ${fmtYen(it.special)}）`}</span>}
                <Bar
                  className="pj-line"
                  parts={[
                    { pct: barPct(it.general, max), color: ACCOUNT_COLOR.general },
                    { pct: barPct(it.special, max), color: ACCOUNT_COLOR.special }
                  ]}
                />
              </>
            }
          />
        ))}
      </ol>
      {items.length > RANK_TOP && (
        <p className="k-rest">
          <button className="btn btn-ghost pj-all" type="button" aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
            {all ? '上位だけにする' : `すべて見る（${count(items.length)}）`}
            <span className="sr">：{props.what}</span>
          </button>
        </p>
      )}
    </Section>
  );
}
