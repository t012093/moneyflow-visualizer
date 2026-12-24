/** お金の出どころ：財源の束が池（国の予算）に集まるところ。いま見ている財源だけを朱に。どの使いみちに回るかは公表されていないので、朱は池で終わる */
import { useMemo, type CSSProperties } from 'react';
import { useColumn } from '../flow/useColumn.ts';
import { Figure, Pool } from '../flow/River.tsx';
import { Strokes } from '../flow/Strokes.tsx';
import { lineUnit, unitText } from '../../lib/flow/lines.ts';
import { POOL, riverOf, stepOf, W } from '../../lib/flow/river.ts';
import { okuParts, totalOf } from '../../lib/format.ts';
import { flowItem } from '../../lib/money/amounts.ts';
import { useApp } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { Ja } from '../Kit.tsx';
import { Block } from './Block.tsx';
import { itemHref } from './Head.tsx';

export function Springs({ now, name }: { now: string; name: string }) {
  const { budget, fy } = useApp().model;
  const [ref, width] = useColumn<HTMLDivElement>();
  const total = totalOf(fy) * 1e4;
  const sources = useMemo(() => budget.src.map(s => flowItem({ ...s, short: s.name })), [budget.src]);
  const l = useMemo(() => riverOf(sources, budget.use.map(flowItem), { width: stepOf(Math.max(1024, width)), total, asideH: 0, amount: i => okuParts(i.oku) }), [sources, budget.use, total, width]);
  const h = l ? Math.ceil(l.cy + POOL.ry + 8) : 0;
  return (
    <Block
      id="fl-springs"
      title="お金の出どころ"
      note={
        <p>
          <Ja text={`赤が${name}です。線1本が、およそ${unitText(lineUnit(total))}です。どの財源がどの使いみちに回ったかは、公表されていないので、線は国の予算までです。`} />
          <wbr />
          <a href={routeHref('flow')}>国の予算の全体を見る</a>
        </p>
      }
    >
      <div ref={ref} className="fl mn-springs" style={{ '--h': `${h}px`, '--cy': `${l?.cy ?? 0}px` } as CSSProperties}>
        <div className="mn-spr">
          {l && (
            <svg aria-hidden="true" viewBox={`0 0 ${W * 0.66} ${h}`} preserveAspectRatio="none">
              {l.up.map(s => <Strokes key={s.item.id} id={s.item.id} of={s.strokes} on={s.item.id === now} />)}
              <Pool cx={POOL.cx} cy={l.cy} rx={POOL.rx} ry={POOL.ry} />
            </svg>
          )}
          <p className="fl-total">
            <a href={routeHref('flow')}>
              <span className="sr">国の予算 </span>
              <Figure a={okuParts(total)} />
            </a>
          </p>
        </div>
        <ul aria-label="お金の出どころ">
          {sources.map(s => (
            <li key={s.id} className={s.id === now ? 'is-now' : undefined}>
              <a href={itemHref(s.id)} aria-current={s.id === now ? 'page' : undefined}>
                <b>
                  <Ja text={s.name} title />
                </b>
                <span className="mn-oa">
                  <Figure a={okuParts(s.oku)} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Block>
  );
}
