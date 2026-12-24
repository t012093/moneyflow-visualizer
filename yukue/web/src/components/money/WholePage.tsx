/** 国の予算の全体：出どころから使いみちへの川、予算のいま、年ごとの金額、表 */
import { useMemo } from 'react';
import { changeOf, changeText, sentences, splitLead } from '../../lib/flowDetail.ts';
import { originOf } from '../../lib/flowPage.ts';
import { POOL_ID } from '../../lib/flowModel.ts';
import { okuParts, totalOf } from '../../lib/format.ts';
import type { AmountOf, FlowItem } from '../../lib/flow/lines.ts';
import { lineUnit } from '../../lib/flow/lines.ts';
import { amountIn, flowItem } from '../../lib/money/amounts.ts';
import { fmtShare } from '../../lib/yen.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { River } from '../flow/River.tsx';
import { P } from '../Kit.tsx';
import { AskButton } from './Ask.tsx';
import { Block } from './Block.tsx';
import { BudgetNow } from './Budget.tsx';
import { Caption, itemHref, Units } from './Head.tsx';
import { Links } from './Links.tsx';
import { MoneyTable } from './MoneyTable.tsx';
import { Cite, SourceList } from './Sources.tsx';
import { TenYears } from './TenYears.tsx';

export function WholePage() {
  const { model } = useApp();
  const { unit } = useUi();
  const { budget, fy, fmt } = model;
  const total = totalOf(fy);
  const sources = useMemo(() => budget.src.map(flowItem), [budget.src]);
  const uses = useMemo(() => budget.use.map(u => flowItem({ ...u, short: u.name })), [budget.use]);
  const amount: AmountOf = useMemo(() => (unit === 'cho' ? i => okuParts(i.oku) : amountIn(fmt, unit)), [fmt, unit]);
  const change = changeOf(budget, { id: POOL_ID, kind: 'pool' }), all = change && changeText(change);
  const dash = [...sources, ...uses].some(i => i.oku > 0 && i.oku < lineUnit(total * 1e4));
  /** 名前の下の1行：前年度からの増減（金額だけ）。割合は、読み上げで言う */
  const note = (i: FlowItem) => {
    const c = changeOf(budget, { id: i.id, kind: 'use' });
    return (
      <>
        <span className="sr">{`全体の${fmtShare(i.oku / 1e4, total)}${c ? '、前年度から' : ''}`}</span>
        {c && changeText(c).amount}
      </>
    );
  };
  const text = splitLead(fy.poolDesc);
  return (
    <>
      <River
        sources={sources}
        uses={uses}
        total={total * 1e4}
        hrefOf={itemHref}
        amount={amount}
        note={note}
        caption={<P>{`${fy.label}（${fy.west}）の${fy.kind}。財源と使いみちの合計です。`}</P>}
        {...(all ? { totalNote: `前年度から${all.amount}${all.rate ? `（${all.rate}）` : ''}` } : {})}
      >
        <div className="mn-whole">
          <h1>お金の流れ</h1>
          <P>国に入るお金と、その使いみちです。使いみちの名前を押すと、説明と内訳が開きます。</P>
          <Units />
          <Caption whole lines={{ unit: lineUnit(total * 1e4), dash }}>
            <Cite text={sentences(fy.capRoot)[0] ?? ''} />
          </Caption>
        </div>
      </River>
      <BudgetNow />
      <TenYears name="国の予算" trend={fy.trend.length > 1 ? fy.trend : null} rest={text.rest} />
      <MoneyTable fm={model.root} use={null} />
      <Links theme="whole" name="国の予算" max={2} withAid={false} />
      <Block id="fl-about" title="この予算について" note={text.lead}>
        <div className="mn-in mn-shift">
          <div className="mn-acts">
            <a className="btn btn-ghost" href={routeHref('projects')}>
              事業と支出先を見る
            </a>
            <AskButton question="一般会計について教えて" />
          </div>
          <SourceList refs={originOf(budget, { kind: 'whole' })} />
        </div>
      </Block>
    </>
  );
}

