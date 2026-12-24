/** お金の流れの、項目のページ：使いみち・内訳・財源 */
import { useMemo } from 'react';
import { trunk } from '../../lib/flow/trunk.ts';
import { splitLead, trendOf } from '../../lib/flowDetail.ts';
import { originOf, pageItem, type FlowPage } from '../../lib/flowPage.ts';
import { choOf, sharePct } from '../../lib/format.ts';
import { amountIn, flowItem } from '../../lib/money/amounts.ts';
import { COLUMN_MAX } from '../../lib/money/links.ts';
import type { LineCount } from '../../lib/money/words.ts';
import type { FlowItem } from '../../lib/flow/lines.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { FlowUse } from '../../types.ts';
import { Trunk } from '../flow/Trunk.tsx';
import { Block, Words } from './Block.tsx';
import { ItemHead, itemHref } from './Head.tsx';
import { Links } from './Links.tsx';
import { MoneyTable } from './MoneyTable.tsx';
import { Others } from './Others.tsx';
import { Projects } from './Projects.tsx';
import { AboutNumbers, SourceList } from './Sources.tsx';
import { Springs } from './Springs.tsx';
import { TenYears } from './TenYears.tsx';
import { ThemeActs } from './Ask.tsx';
import { Watched } from './Watched.tsx';

type Of<K extends FlowPage['kind']> = Extract<FlowPage, { kind: K }>;
const NONE: readonly FlowItem[] = [];

/** 図の形と、頭の文に書く線の数（どの幅でも同じ数） */
function useParts(use: FlowUse): { parts: readonly FlowItem[]; total: number; lines: LineCount } {
  return useMemo(() => {
    const parts = (use.drill?.items ?? []).map(flowItem), total = choOf(use) * 1e4;
    const l = trunk(parts, { wide: true, total });
    return { parts, total, lines: { unit: l.unit, lines: l.n, parts: parts.length, dash: l.rows.some(r => r.dash && r.n > 0) } };
  }, [use]);
}

const useAmount = () => {
  const { fmt } = useApp().model;
  const { unit } = useUi();
  return useMemo(() => amountIn(fmt, unit), [fmt, unit]);
};

/** 使いみち（社会保障など）：何に分かれるか */
export function UsePage({ page }: { page: Of<'use'> }) {
  const { model } = useApp();
  const { use } = page, { budget } = model;
  const { parts, total, lines } = useParts(use), amount = useAmount();
  const fm = model.drill(use.id);
  const descs = new Map(use.drill?.items.map(i => [i.id, splitLead(i.desc).lead]));
  return (
    <>
      <Trunk
        parts={parts}
        total={total}
        index={budget.use.indexOf(use)}
        amount={amount}
        partHref={itemHref}
        desc={p => <span className="ja"><Words text={descs.get(p.id) ?? ''} /></span>}
        head={
          <>
            <ItemHead page={page} lines={lines} />
            {parts.length > 0 && <h2 className="sr">{`${use.name}の内訳`}</h2>}
          </>
        }
      />
      <TenYears name={use.name} trend={trendOf(budget, pageItem(budget, page))} others="そのほかの使いみち" rest={splitLead(use.desc).rest} />
      {fm ? <MoneyTable fm={fm} use={use} /> : <Origin page={page} />}
      <Projects page={page} />
      <Links theme={use.theme} name={use.name} max={COLUMN_MAX} withAid>
        <ThemeActs theme={use.theme} question={`${use.name}は何に使われているの？`} />
      </Links>
      <Watched theme={use.theme} name={use.name} />
      <Others now={use.id} />
    </>
  );
}

/** 内訳（年金など）：使いみちの中のどれだけか。線は、この内訳だけを朱に */
export function PartPage({ page }: { page: Of<'item'> }) {
  const { budget } = useApp().model;
  const { use, item } = page;
  const { parts, total, lines } = useParts(use), amount = useAmount();
  const share = (p: FlowItem): string => `${use.name}の中の${sharePct(total > 0 ? p.oku / total : 0)}`;
  return (
    <>
      <Trunk
        parts={parts}
        total={total}
        index={budget.use.indexOf(use)}
        chosen={item.id}
        chosenNote="いま見ている項目"
        amount={amount}
        partHref={id => (id === item.id ? undefined : itemHref(id))}
        desc={p => <span className="ja"><Words text={share(p)} /></span>}
        head={
          <>
            <ItemHead page={page} lines={lines} />
            <h2 className="sr">{`${use.name}の内訳`}</h2>
          </>
        }
      />
      <Projects page={page} />
      <Links theme={use.theme} name={use.name} max={2} withAid={false}>
        <ThemeActs theme={use.theme} question={`${item.name}について教えて`} />
      </Links>
      <Origin page={page} />
      <Others now={use.id} parent />
    </>
  );
}

/** 財源（消費税・国債など）：国の予算の、どれだけのもとか */
export function SourcePage({ page }: { page: Of<'src'> }) {
  const { budget } = useApp().model;
  const { source } = page, item = pageItem(budget, page), total = item.cho * 1e4;
  const amount = useAmount();
  const lines = useMemo(() => ({ unit: trunk(NONE, { wide: true, total }).unit, dash: false }), [total]);
  return (
    <>
      <Trunk parts={NONE} total={total} index={budget.src.indexOf(source)} amount={amount} head={<ItemHead page={page} lines={lines} />} />
      <Springs now={source.id} name={source.name} />
      <TenYears name={source.name} trend={trendOf(budget, item)} others="そのほかの財源" />
      <Links theme="whole" name="国の予算" max={2} withAid={false}>
        <ThemeActs theme={null} question={`${source.name}は全体のどれくらい？`} />
      </Links>
      <Origin page={page} />
      <Others />
    </>
  );
}

/** 出典：金額と増減と人口を、どの資料のどこからとったか */
function Origin({ page }: { page: FlowPage }) {
  const { budget } = useApp().model;
  const refs = originOf(budget, page);
  if (!refs.length) return null;
  return (
    <Block id="fl-origin" title="出典" note="資料の名前を押すと、その資料が開きます。下の文は、資料の中の場所です。">
      <div className="mn-in mn-shift">
        <SourceList refs={refs} />
        <AboutNumbers whole={page.kind === 'src'} />
      </div>
    </Block>
  );
}

