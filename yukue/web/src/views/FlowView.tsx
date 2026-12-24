/**
 * お金の流れ。財務省が公表した数字だけで描く。
 *   #flow            … 国の予算の全体：財源 → 一般会計 → 使いみちの川、予算のいま、年ごとの金額、表
 *   #flow/使いみち   … その使いみちが、何に分かれるか
 *   #flow/内訳       … 使いみちの中の1つ。その線だけを朱にして、同じ使いみちのほかの内訳も並べる
 *   #flow/財源       … お金の出どころの1つ
 * 内訳より先の、受け取り手ごとの公表値はないので描かない（代わりに、その区分の事業を出す）。
 * どのページかはアドレスだけで決まる（lib/flowPage.ts）。項目のページは、1つずつ別のページ（App.tsx の PAGE_PER_ARG）
 */
import { NotHereLine } from '../components/States.tsx';
import { PartPage, SourcePage, UsePage } from '../components/money/ItemPages.tsx';
import { WholePage } from '../components/money/WholePage.tsx';
import type { FlowPage } from '../lib/flowPage.ts';
import { useApp, useUi } from '../state/context.ts';
import { currentFlow } from '../state/store.ts';
import { flowTarget } from '../state/target.ts';
import '../styles/flow.css';

/** key：項目ごとに作り直す（たたんだ所の開いた状態を、次の項目に持ちこさない） */
function Page({ page }: { page: FlowPage }) {
  switch (page.kind) {
    case 'whole':
      return <WholePage />;
    case 'use':
      return <UsePage key={page.use.id} page={page} />;
    case 'item':
      return <PartPage key={page.item.id} page={page} />;
    case 'src':
      return <SourcePage key={page.source.id} page={page} />;
  }
}

export function FlowView() {
  const { model } = useApp();
  const st = useUi();
  const target = flowTarget(model, st.view === 'flow' ? st.arg : '');
  return (
    <section className="view" id="v-flow" data-view="flow">
      {target.kind === 'missing' && (
        <div className="k-strip mn-in">
          <NotHereLine target={target} />
        </div>
      )}
      <Page page={currentFlow(model, st)} />
    </section>
  );
}
