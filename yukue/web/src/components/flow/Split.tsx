import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { countLines } from '../../lib/flow/lines.ts';
import type { FlowItem } from '../../lib/flow/lines.ts';
import { riverOf, stepOf, W } from '../../lib/flow/river.ts';
import { split, splitRows, splitTop } from '../../lib/flow/split.ts';
import { defaultAmount, Figure } from './River.tsx';
import type { RiverProps } from './River.tsx';
import { Strokes } from './Strokes.tsx';
import { useColumn } from './useColumn.ts';
import '../../styles/drawings.css';

export interface SplitProps extends Pick<RiverProps, 'sources' | 'uses' | 'total' | 'asideH' | 'amount' | 'partHref'> {
  /** えらんでいる使いみちの id（川と同じもの） */
  chosen: string;
  /** その内訳 */
  parts: readonly FlowItem[];
  /** 内訳1つの説明 */
  desc?: (item: FlowItem) => ReactNode;
  /** 右の上の見出しと、線の説明 */
  head: ReactNode;
  /** 行の下に置くもの（1人あたりの金額など） */
  children?: ReactNode;
}

const same = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * えらんだ使いみちの線が、川の自分の列の下からつづいて、内訳の行に分かれる。川のすぐ下に、すき間なしで置く。
 * 広い画面だけ（細い画面では、川の中の行として出る。そのときは何も描かない）。内訳のデータが無い使いみちは、線と行だけを出さない。
 */
export function Split(props: SplitProps) {
  const { sources, uses, total, asideH, amount = defaultAmount } = props;
  const [ref, width] = useColumn<HTMLDivElement>(), index = uses.findIndex(u => u.id === props.chosen);
  const l = width >= 1024 ? riverOf(sources, uses, { width: stepOf(width), total, asideH, amount }) : null, me = l?.down[index];
  return <div ref={ref} className="fl fl-split-box">{l && me && me.n > 0 && <Wide key={props.chosen} {...props} x={me.x} n={me.n} s={l.s} unit={l.unit} index={index} sw={Math.max(1.35, (l.sw * Math.min(W, width)) / W)} />}</div>;
}

function Wide({ parts, amount = defaultAmount, partHref, desc, head, children, x, n, s, unit, index, sw }: SplitProps & { x: number; n: number; s: number; unit: number; index: number; sw: number }) {
  const list = useRef<HTMLOListElement>(null), base = useMemo(() => splitRows(countLines(parts, unit, n), s), [parts, unit, n, s]), top0 = splitTop(x, n, s);
  // 文字が長くて行が高くなったら、線もその高さに合わせる。描く前に測るので、線がずれて見えることはない
  const [at, setAt] = useState<{ top: number; rows: readonly number[] }>({ top: top0.rows, rows: base });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const read = (): void => {
      const rows = [...el.children].map(li => (li instanceof HTMLElement ? li.offsetHeight : 0)), top = el.offsetTop;
      setAt(old => (old.top === top && same(old.rows, rows) ? old : { top, rows }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    for (const li of el.children) ro.observe(li);
    return () => ro.disconnect();
  }, [parts, base]);
  const l = useMemo(() => split(parts, { index, n, s, unit, x, top: at.top, rows: at.rows }), [parts, index, n, s, unit, x, at]);
  const any = parts.length > 0;
  return (
    <div className="fl-split" style={{ '--fl-sw': `${sw}px` } as CSSProperties}>
      {any && (
        <svg className="fl-pour" aria-hidden="true" viewBox={`0 0 ${W} ${l.h}`} preserveAspectRatio="none" style={{ height: l.h }}>
          <Strokes of={l.solid} on />
          <Strokes of={l.dashed} on />
        </svg>
      )}
      <div className="fl-split-head" style={any ? { minHeight: top0.rows, paddingTop: top0.head } : { paddingTop: top0.head }}>{head}</div>
      {any && <ol className="fl-split-rows" ref={list}>
        {parts.map((p, i) => {
          const a = amount(p), href = partHref?.(p.id);
          return (
            <li key={p.id} style={{ minHeight: base[i] }}>
              <p className={`fl-amt${(l.parts[i]?.dash ?? false) ? ' is-small' : ''}`}><Figure a={a} /></p>
              <div>
                <h3>{href ? <a href={href}>{p.name}</a> : p.name}</h3>
                {desc && <p>{desc(p)}</p>}
              </div>
            </li>
          );
        })}
      </ol>}
      {children && <div className="fl-split-foot">{children}</div>}
    </div>
  );
}
