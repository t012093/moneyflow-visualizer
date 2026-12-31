/** 国会に出た法案。線1本が1件で、いまの段階まで延びる（components/flow2/Gates.tsx）。はじめは、いちばん新しく動いた法案を選んでおく */
import { useMemo } from 'react';
import { fileStatus } from '../../data/load.ts';
import { currentBills } from '../../lib/changes.ts';
import { billLines, type BillLine, type Gate } from '../../lib/flow2/bills.ts';
import { drawnText, gatesLayout, latestBill } from '../../lib/flow2/gates.ts';
import type { Model } from '../../data/model.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { updatesPageOf } from '../../state/updatesPage.ts';
import { SrcLink } from '../Bits.tsx';
import { FileNote } from '../FileNote.tsx';
import { Gates } from '../flow2/Gates.tsx';
import { Fold, Ja } from '../Kit.tsx';
import { focusAdded } from '../viewFocus.ts';
import { WatchButton } from '../WatchBits.tsx';
import { Big, HomeHead, HomeText } from './HomeHead.tsx';
import { readHome, setHome, useHome } from './homeState.ts';
import { keepAt } from './keepAt.ts';

/** 細い画面で、残りの法案を開く。フォーカスは、足した1つめの行へ（1行は、はじめから出ている） */
function openGate(g: Gate, added: readonly string[]): void {
  setHome({ gates: new Set([...readHome().gates, g]) });
  requestAnimationFrame(() => focusAdded(document.getElementById(`hbn-${added[0]}`), added.length, false));
}

export function Bills() {
  const { model } = useApp();
  const { today } = useUi();
  const home = useHome();
  const state = fileStatus(model.data, 'matters').state;
  // 前の国会で終わった法案は、記録に残っていても、数えない・描かない（「政策の動き」のページと同じ範囲）
  const bills = useMemo(() => billLines(currentBills(model.matters, model.data.matters.sessions), today, model.twinNo), [model, today]);
  const layout = useMemo(() => gatesLayout(bills, latestBill(bills)?.id ?? null), [bills]);
  if (state === 'waiting' || (state === 'missing' && !bills.length))
    return (
      <section className={`hm-bills hm-sec${state === 'waiting' ? ' is-wait' : ''}`} aria-labelledby="homeBillsH" aria-busy={state === 'waiting'}>
        <HomeHead id="homeBillsH" title="法案のゆくえ" className="is-plain">
          <FileNote keys={['matters']} what="法案" />
        </HomeHead>
      </section>
    );
  if (!bills.length) return null;
  const chosen = home.bill && layout.bills.some(b => b.bill.id === home.bill) ? home.bill : (latestBill(bills)?.id ?? null);
  return (
    <section className="hm-bills hm-sec" aria-labelledby="homeBillsH">
      <HomeHead
        id="homeBillsH"
        title={
          <>
            <Big n={layout.total} />
            の法案の、
            <br />
            ゆくえ。
          </>
        }
      >
        <HomeText>
          {drawnText(layout)}
          {layout.stopped > 0 && `太い棒で終わる${layout.stopped}件は、法律にならなかった法案です。`}
          名前を押すと、その法案の経過が出ます。
        </HomeText>
        {layout.rest.length > 0 && (
          <Fold label={`図にしていない${layout.rest.length}件`} className="hm-b-rest">
            <ul>
              {layout.rest.map(b => (
                <li key={b.id}>
                  <a className="lnk" href={billHref(model, b.id, today)}>
                    <Ja text={b.name} title />
                  </a>
                  <span className="hm-q">{b.when}</span>
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </HomeHead>
      <Gates
        layout={layout}
        chosen={chosen}
        onChoose={bill => keepAt(`hbn-${bill}`, () => setHome({ bill }))}
        idOf={(id, wide) => `${wide ? 'hb' : 'hbn'}-${id}`}
        open={home.gates}
        onOpen={openGate}
      >
        {bill => <BillEnd bill={bill} />}
      </Gates>
    </section>
  );
}

/** 法案のページ：政策の動きにあればそこ（何が変わるかの行か、一覧の1件）、無ければウォッチの案件（ウォッチの画面の一覧は、法案を全部は並べない） */
function billHref(model: Model, id: string, today: string): string {
  const arg = textArg(id);
  const at = updatesPageOf(model, arg, today);
  return routeHref(at.kind === 'list' || at.key ? 'updates' : 'watch', arg);
}

function BillEnd({ bill }: { bill: BillLine }) {
  const { model } = useApp();
  const { today } = useUi();
  return (
    <div className="hm-bill-a">
      <WatchButton id={bill.id} />
      <a className="lnk" href={billHref(model, bill.id, today)}>
        くわしく見る
      </a>
      {bill.link && <SrcLink link={{ name: bill.link.url.includes('shugiin') ? '衆議院のページで経過を見る' : bill.link.name, url: bill.link.url }} />}
    </div>
  );
}
