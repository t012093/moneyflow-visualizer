/** 国の予算の、すべての使いみち：線が左から入って、使いみちごとに下りる。どのページからも、ほかの使いみちへ移れる */
import { useMemo, type CSSProperties } from 'react';
import { okuParts, totalOf } from '../../lib/format.ts';
import { unitText } from '../../lib/flow/lines.ts';
import { flowItem } from '../../lib/money/amounts.ts';
import { FAN_MAX, FAN_W, fanOf, TUFT_W, type FanItem } from '../../lib/money/fan.ts';
import { useApp } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { Figure } from '../flow/River.tsx';
import { Strokes } from '../flow/Strokes.tsx';
import { Ja } from '../Kit.tsx';
import { Block } from './Block.tsx';
import { itemHref } from './Head.tsx';

/** now：いま見ている使いみち（内訳のページでは、その親）。parent なら、いまのページではなく、その上 */
export function Others({ now, parent = false }: { now?: string; parent?: boolean }) {
  const { budget, fy } = useApp().model;
  const fan = useMemo(() => fanOf(budget.use.map(u => flowItem({ ...u, short: u.name })), totalOf(fy) * 1e4), [budget.use, fy]);
  const on = (f: FanItem): boolean => f.item.id === now;
  return (
    <Block
      id="fl-others"
      title={now ? 'ほかの使いみち' : '使いみち'}
      note={
        <p>
          <Ja text={`国の予算が、使いみちごとに分かれます。線1本が、およそ${unitText(fan.unit)}です。`} />
          <wbr />
          <a href={routeHref('flow')}>国の予算の全体を見る</a>
        </p>
      }
    >
      <div className={`fl mn-fan${fan.items.length > FAN_MAX ? ' is-list' : ''}`} style={{ '--cols': fan.items.length } as CSSProperties}>
        <svg className="mn-fall" aria-hidden="true" viewBox={`0 0 ${FAN_W} ${fan.h}`} preserveAspectRatio="none" style={{ height: `${fan.h}px` }}>
          {fan.items.map(f => <Strokes key={f.item.id} id={f.item.id} of={f.fall} on={on(f)} />)}
        </svg>
        <ul aria-label="使いみち">
          {fan.items.map(f => (
            <li key={f.item.id} className={on(f) ? 'is-now' : undefined}>
              <a href={itemHref(f.item.id)} aria-current={on(f) ? (parent ? 'true' : 'page') : undefined}>
                <svg className="mn-tuft" aria-hidden="true" viewBox={`0 0 ${TUFT_W} ${f.tuftH}`} preserveAspectRatio="none" style={{ height: `${f.tuftH}px` }}>
                  <Strokes id={f.item.id} of={f.tuft} on={on(f)} />
                </svg>
                <span>
                  <b>
                    <Ja text={f.item.name} title />
                  </b>
                  <span className="mn-oa">
                    <Figure a={okuParts(f.item.oku)} />
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Block>
  );
}
