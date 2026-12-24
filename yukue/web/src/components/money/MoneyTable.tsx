/**
 * お金の流れの表（1つの項目に1行）。図の金額に、前年度からの増減、割合、1人あたり、出典の番号を足したもの。
 * 行の下の太い線は、表の中でいちばん大きい項目とくらべた金額。狭い幅では、行ごとに「名前と金額」と、見出しの付いた数字に組みかえる（flow.css）
 */
import { Fragment, type CSSProperties } from 'react';
import { changeText, flowRows, groupRefs, popSource, sourceNotes, type Change, type FlowRow } from '../../lib/flowDetail.ts';
import type { FlowModel } from '../../lib/flowModel.ts';
import { sharePct, totalOf, type Unit } from '../../lib/format.ts';
import { amountBy, amountWords, UNIT_HEAD } from '../../lib/money/amounts.ts';
import { fmtShare } from '../../lib/yen.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { BudgetSource, FlowUse } from '../../types.ts';
import { NEW_TAB, SrcLink } from '../Bits.tsx';
import { Figure } from '../flow/River.tsx';
import { Fold, Ja } from '../Kit.tsx';
import { Block, Say } from './Block.tsx';
import { itemHref } from './Head.tsx';
import { AboutNumbers, SourceList } from './Sources.tsx';

/** 前年度の当初予算からの増減（金額と率）。増えたか減ったかは、符号と読み上げのことばで。色は付けない（増えるのが良いとも悪いとも言えないため） */
function ChangeMark({ c }: { c: Change }) {
  const t = changeText(c);
  return (
    <>
      <span className="nb">{t.amount}</span>
      {t.rate && (
        <>
          <wbr />
          <span className="nb mn-rate">{`（${t.rate}）`}</span>
        </>
      )}
      {t.dir !== 'flat' && <span className="sr">{t.word}</span>}
    </>
  );
}

/** 出典の番号（その資料を、新しいタブで開く） */
const Refs = ({ docs, numberOf }: { docs: readonly BudgetSource[]; numberOf: (id: string) => number }) => (
  <span className="mn-refs">
    {docs.map(s => (
      <a key={s.id} href={s.url} target="_blank" rel="noopener" aria-label={`出典${numberOf(s.id)}：${s.name}${NEW_TAB}`}>
        {numberOf(s.id)}
      </a>
    ))}
  </span>
);

/** 表の組。使いみちのページでは、内訳のあとに合計（使いみちそのもの）を置く。全体では、財源・一般会計・使いみち */
function groupsOf(rows: readonly FlowRow[], use: FlowUse | null): { name: string | null; rows: FlowRow[]; sum: boolean }[] {
  if (use) return [{ name: null, rows: rows.filter(r => r.node.kind === 'item'), sum: false }, { name: null, rows: rows.filter(r => r.node.kind === 'use'), sum: true }];
  return [...new Set(rows.map(r => r.group))].map(name => ({ name, rows: rows.filter(r => r.group === name), sum: false }));
}

export function MoneyTable({ fm, use }: { fm: FlowModel; use: FlowUse | null }) {
  const { model } = useApp();
  const { unit } = useUi();
  const { fmt, budget } = model;
  const rows = flowRows(budget, fm), total = totalOf(budget.fy), pop = popSource(budget);
  // 行の出典のあとに、1人あたりの金額に使った人口の資料を足す
  const { notes, numberOf } = sourceNotes(rows, pop ? [pop] : []);
  // 前年度からの増減の列は、どれかの行に正確な金額があるときだけ
  const hasChange = rows.some(r => r.change);
  // 1人あたりの金額を大きく出しているときは、終わりの列は兆円・億円
  const last: Unit = unit === 'pc' ? 'cho' : 'pc';
  // 電話の幅の見出しは、数の前に続けて読む（「国の予算の 31.9%」）。広い幅の列の見出しは、何の割合かまで言う
  const ofUse = use ? `${use.name}の` : '';
  const popRef = pop && <Refs docs={[pop]} numberOf={numberOf} />;
  const cols = 4 + (hasChange ? 1 : 0) + (use ? 1 : 0);
  const refs = rows.flatMap(r => r.sources);

  const amount = (by: Unit, { node }: FlowRow) => amountBy(fmt, by, { words: node.words, cho: node.v });
  const row = (r: FlowRow, sum: boolean) => {
    const pool = r.node.kind === 'pool';
    return (
      <tr key={r.node.id} role="row" className={sum || pool ? 'is-sum' : undefined} style={{ '--bar-w': `${(Math.min(1, r.bar) * 100).toFixed(1)}%` } as CSSProperties}>
        <th scope="row" role="rowheader">
          {sum || pool ? <b>{sum ? '合計' : <Ja text={r.node.name} title />}</b> : <a href={itemHref(r.node.id)}><Ja text={r.node.name} title /></a>}
          <Refs docs={groupRefs(r.sources).map(x => x.source)} numberOf={numberOf} />
          {!sum && !pool && <i className="mn-bar" aria-hidden="true" />}
        </th>
        <td role="cell" className="mn-v">
          <Figure a={amount(unit, r)} />
        </td>
        {hasChange && (
          <td role="cell" className="mn-dc" data-l="前年度の当初予算から">
            <span>{r.change ? <ChangeMark c={r.change} /> : '—'}</span>
          </td>
        )}
        <td role="cell" data-l="国の予算の">{fmtShare(r.node.v, total)}</td>
        {use && <td role="cell" data-l={ofUse}>{r.inGroup != null ? sharePct(r.inGroup) : '—'}</td>}
        <td role="cell" data-l={UNIT_HEAD[last]}>{amountWords(amount(last, r))}</td>
      </tr>
    );
  };

  return (
    <Block
      id="fl-table"
      title={use ? '内訳の表' : '財源と使いみちの表'}
      note={
        <Say>{`行の下の太い線の長さは、${use ? `${use.name}の合計` : '国の予算'}とくらべた金額です。${hasChange ? '前年度からの増減は、当初予算どうしでくらべています。' : ''}四捨五入しているので、足した数が合計と少しちがうことがあります。`}</Say>
      }
    >
      <div className="mn-in">
        <table className="mn-tbl" role="table">
          <caption className="sr">{use ? `${use.name}の内訳の表` : `${model.fy.label}の国の予算の財源と使いみちの表`}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                <Ja text="項目（番号は出典）" />
              </th>
              <th scope="col" role="columnheader">
                {UNIT_HEAD[unit]}
                {unit === 'pc' && popRef}
              </th>
              {hasChange && (
                <th scope="col" role="columnheader" className="mn-dc">
                  前年度から
                </th>
              )}
              <th scope="col" role="columnheader">
                <Ja text="国の予算に占める割合" />
              </th>
              {use && (
                <th scope="col" role="columnheader">
                  <Ja text={`${use.name}に占める割合`} title />
                </th>
              )}
              <th scope="col" role="columnheader">
                {UNIT_HEAD[last]}
                {last === 'pc' && popRef}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {groupsOf(rows, use).map((g, i) => (
              <Fragment key={g.name ?? i}>
                {g.name && (
                  <tr className="mn-grp" role="row">
                    <th scope="rowgroup" role="rowheader" colSpan={cols}>
                      {g.name}
                    </th>
                  </tr>
                )}
                {g.rows.map(r => row(r, g.sum))}
              </Fragment>
            ))}
          </tbody>
        </table>
        {/* 番号は、表の中の番号と同じ順。資料の中の場所は、行の数だけあって長いので、たたんでおく */}
        {notes.length > 0 && (
          <>
            <ol className="mn-notes" aria-label="表の出典">
              {notes.map((n, i) => (
                <li key={n.id}>
                  <span className="n">{i + 1}</span>
                  <span>
                    <SrcLink link={n} />
                  </span>
                </li>
              ))}
            </ol>
            <Fold label="資料の中の場所">
              <SourceList refs={[...refs, ...(pop ? [{ source: pop, where: pop.where ?? null }] : [])]} />
            </Fold>
          </>
        )}
        <AboutNumbers whole={!use} />
      </div>
    </Block>
  );
}
