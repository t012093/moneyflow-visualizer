/** 小さな図：10年の推移（折れ線）。 */
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { trendPoints } from '../lib/flowDetail.ts';
import { n1 } from '../lib/format.ts';
import { Ic } from './Icons.tsx';
import { hideTip, showTip } from './tip.ts';

interface TrendProps {
  values: readonly number[];
  years: readonly number[];
  /** CSS の色（var(--t1) など） */
  color: string;
  unit: string;
  /** 図の下にたたんで置く表の名前（読み上げ。「社会保障の10年の推移」など） */
  name: string;
}

/** 幅をはからないうちの図の幅（説明の欄のいちばん狭い幅に近い） */
const W0 = 288;

/**
 * 図の幅（px）。図の座標を画面の px とそろえるため、入れ物の幅をはかる（はかれないときは W0）。
 * 3px を超えて変わったときだけ描き直す
 */
function useWidth(ref: { current: Element | null }): number {
  const [width, setWidth] = useState(W0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    // はじめの1回は、はかった幅そのもの（座標を画面の px にそろえる）。そのあとは 3px を超えて変わったときだけ
    let first = true;
    const measure = (): void => {
      const w = Math.round(el.getBoundingClientRect().width);
      const exact = first;
      first = false;
      if (w > 0) setWidth(old => (exact || Math.abs(w - old) > 3 ? w : old));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref]);
  return width;
}

/**
 * 推移の折れ線。ポインターを合わせると、その年度の値を出す。
 * 金額の推移なので、縦軸は 0 から（0 からでないと、小さな増減が何倍もの差に見える）。はじめと最後の値に加え、
 * いちばん大きい値がそのどちらでもなければ、その値にも数字を付ける。
 * 図の座標は画面の px と同じ（幅をはかって viewBox にする）。図が広がっても文字は大きくならず、まわりのラベルと同じ大きさのまま
 * （高さは幅の3分の1。96〜140px）。
 * すべての年度の金額は、図の下にたたんだ表で読める（ポインターがなくても、キーボードや読み上げでも）。
 * ポインターの数字・図の名前・表は、どれも trendPoints で書く
 */
export function TrendChart({ values, years, color, unit, name }: TrendProps) {
  const [at, setAt] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const W = useWidth(svgRef);
  const n = values.length;
  const first = values[0];
  const last = values[n - 1];
  const pts = trendPoints(values, years, unit);
  const p0 = pts[0];
  const pz = pts[n - 1];
  if (n < 2 || first == null || last == null || !p0 || !pz) return null;
  const H = Math.round(Math.min(140, Math.max(96, W / 3)));
  const l = 5;
  const r = 5;
  const t = 22;
  const b = 18;
  const max = Math.max(...values, 0);
  const lo = Math.min(0, ...values);
  const hi = max > lo ? max + (max - lo) * 0.04 : lo + 1;
  const peak = values.indexOf(Math.max(...values));
  const peakV = values[peak];
  const X = (i: number): number => l + ((W - l - r) * i) / (n - 1);
  const Y = (v: number): number => t + (H - t - b) * (1 - (v - lo) / (hi - lo));
  const d = values.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join('');
  const cur = at ?? n - 1;
  const curV = values[cur] ?? last;

  const move = (e: PointerEvent<SVGRectElement>): void => {
    const svg = e.currentTarget.ownerSVGElement;
    if (!svg) return;
    const bb = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((((e.clientX - bb.left) / bb.width) * W - l) / (W - l - r)) * (n - 1))));
    const p = pts[i] ?? pz;
    setAt(i);
    showTip(e, p.value, `${p.year}（当初予算）`);
  };
  const leave = (): void => {
    setAt(null);
    hideTip();
  };

  return (
    <>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="trend"
        role="img"
        aria-label={`${p0.year} ${p0.value} から ${pz.year} ${pz.value} への推移（縦軸は0から）。年度ごとの金額は、すぐ下の表にあります`}
      >
        <line x1={l} x2={W - r} y1={H - b} y2={H - b} style={{ stroke: 'var(--line-2)' }} strokeWidth={1} />
        <path d={`${d}L${X(n - 1).toFixed(1)},${H - b}L${X(0).toFixed(1)},${H - b}Z`} style={{ fill: color }} fillOpacity={0.1} />
        <path d={d} fill="none" style={{ stroke: color }} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <line
          x1={X(cur)}
          x2={X(cur)}
          y1={t - 4}
          y2={H - b}
          style={{ stroke: 'var(--ink-3)' }}
          strokeWidth={1}
          visibility={at == null ? 'hidden' : 'visible'}
        />
        <text x={l} y={Y(first) - 8} textAnchor="start">
          {n1(first)}
        </text>
        {peak > 0 && peak < n - 1 && peakV != null && peakV > first && peakV > last && (
          <text x={X(peak)} y={Y(peakV) - 7} textAnchor="middle">
            {n1(peakV)}
          </text>
        )}
        <text className="tv" x={W - r} y={Y(last) - 10} textAnchor="end">
          {pz.value}
        </text>
        <text x={l} y={H - 4} textAnchor="start">
          {p0.year}
        </text>
        <text x={W - r} y={H - 4} textAnchor="end">
          {pz.year}
        </text>
        <circle r={4} style={{ fill: color, stroke: 'var(--surface)' }} strokeWidth={2} cx={X(cur)} cy={Y(curV)} />
        <rect x={0} y={0} width={W} height={H} fill="transparent" onPointerMove={move} onPointerDown={move} onPointerLeave={leave} />
      </svg>
      {/* すべての年度の金額（ポインターの数字と同じもの）。はじめはたたんで、画面の文字を増やさない */}
      <details className="fv-fold trend-fold">
        <summary>
          年度ごとの金額
          <Ic name="chev" />
        </summary>
        <table className="trend-tbl">
          <caption className="sr">{`${name}（当初予算）`}</caption>
          <thead>
            <tr>
              <th scope="col">年度</th>
              <th scope="col">金額（当初予算）</th>
            </tr>
          </thead>
          <tbody>
            {pts.map((p, i) => (
              <tr key={i}>
                <th scope="row">{p.year || '—'}</th>
                <td>{p.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
