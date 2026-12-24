/** 国会に出た法案。線1本が1件で、いまの段階まで延びる（components/flow2/Gates.tsx）。はじめは、いちばん新しく動いた法案を選んでおく */
import { useMemo } from 'react';
import { fileStatus } from '../../data/load.ts';
import { billLines, type BillLine, type Gate } from '../../lib/flow2/bills.ts';
import { gatesLayout, latestBill } from '../../lib/flow2/gates.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { SrcLink } from '../Bits.tsx';
import { FileNote } from '../FileNote.tsx';
import { Gates } from '../flow2/Gates.tsx';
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
  const bills = useMemo(() => billLines(model.matters, today), [model.matters, today]);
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
          {`国会に出た法案のうち、この${layout.total}件を載せています。線1本が1件で、いまの段階まで延びています。`}
          {layout.stopped > 0 && `太い棒で終わる${layout.stopped}件は、否決などで止まった法案です。`}
          名前を押すと、その法案の経過が出ます。
        </HomeText>
        {layout.rest.length > 0 && (
          <p className="hm-links">
            <a className="lnk" href={routeHref('updates')}>
              {`ほか${layout.rest.length}件は、政策の動きで見る`}
            </a>
          </p>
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

function BillEnd({ bill }: { bill: BillLine }) {
  const { model } = useApp();
  return (
    <div className="hm-bill-a">
      <WatchButton id={bill.id} />
      <a className="lnk" href={routeHref(model.upById.has(bill.id) ? 'updates' : 'watch', textArg(bill.id))}>
        くわしく見る
      </a>
      {bill.link && <SrcLink link={{ name: bill.link.url.includes('shugiin') ? '衆議院のページで経過を見る' : bill.link.name, url: bill.link.url }} />}
    </div>
  );
}
