import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { n1 } from '../../lib/format.ts';
import { CHO, guessWidth, lineUnit } from '../../lib/flow/lines.ts';
import { labelledYears, layers, layerWidth, RISE, YW, yearLines } from '../../lib/flow/years.ts';
import { Strokes } from './Strokes.tsx';
import { useColumn } from './useColumn.ts';
import '../../styles/drawings.css';

export interface YearsProps {
  /** 年の名前（「平成29年度」）。values と同じ数、古い順 */
  years: readonly string[];
  /** 金額（兆円）、古い順。whole があるときは、その中の一部 */
  values: readonly number[];
  /** 全体の金額（兆円）。あれば、上に「そのほか」（青）、下に values（朱）を重ねる */
  whole?: readonly number[] | null;
  /** 線1本の金額（億円）。無ければ、いちばん新しい年の金額から（15兆円以上は1兆円） */
  unit?: number;
  /** いちばん新しい年の線の数（川の束と同じ数にする） */
  lines?: number;
  /** 読み上げで、数字の前に付けることば（values と whole） */
  name: string;
  wholeName?: string;
  /** whole がないときの、いちばん新しい年の色。on：えらんだ流れの朱／ink：ほかの年と同じ青 */
  now?: 'on' | 'ink';
}

/** 使う線の単位（呼ぶ側の説明の文が、同じ単位を書けるように） */
export const yearsUnit = (values: readonly number[], whole?: readonly number[] | null): number => lineUnit(((whole ?? values).at(-1) ?? 0) * CHO);

/**
 * 年ごとの金額を、幅いっぱいに流れる線の重なりで。2年ぶんより少ないときは、何も出さない。
 * せまい画面の年の名前は、書いてあるはじめの数字と、いちばん新しい年だけ（名前は、いつも、すぐそばの数字の年）
 */
export function Years(p: YearsProps) {
  const [ref, width] = useColumn<HTMLDivElement>(), wide = width >= 1024;
  const count = Math.min(p.years.length, p.values.length, p.whole?.length ?? Infinity), two = !!p.whole;
  const l = useMemo(() => {
    const vals = p.values.slice(-count), all = p.whole?.slice(-count) ?? null, unit = p.unit ?? yearsUnit(vals, all);
    const mine = yearLines(vals, unit, p.lines), rest = all ? yearLines(all.map((t, i) => Math.max(0, t - (vals[i] ?? 0))), unit) : [];
    const max = Math.max(1, ...mine), maxR = Math.max(1, ...rest), k = width >= 1024 ? 1 : width >= 600 ? 0.9 : 0.65;
    const pitch = Math.round(k * (all ? Math.min(3, 300 / maxR, 300 / max) : Math.min(5, 200 / max)) * 100) / 100, rise = wide ? RISE : 2;
    const axis = all ? rise + (maxR - 1) * pitch + 2 : 0, y = all ? axis + 34 : rise + (max - 1) * pitch + 1;
    return {
      pitch, mine, rest, unit, axis, y,
      h: all ? y + (max - 1) * pitch + rise : y + 2,
      own: layers(mine, { pitch, dir: all ? 1 : -1, y, curves: wide, apart: !all && p.now !== 'ink', seed: all ? 11 : 41 }),
      other: all ? layers(rest, { pitch, dir: -1, y: axis - 2, curves: wide, apart: false, seed: 41 }) : null,
    };
  }, [p.values, p.whole, p.unit, p.lines, p.now, count, wide, width >= 600]);
  if (count < 2) return <div ref={ref} />;
  const years = p.years.slice(-count), vals = p.values.slice(-count), all = p.whole?.slice(-count) ?? null;
  const col = (Math.min(1440, width) - (width >= 1024 ? 80 : width * 0.082)) / count, size = wide ? 27 : width >= 600 ? 21 : 15.5;
  const label = Math.max(...[...vals, ...(all ?? [])].map(v => guessWidth(n1(v), size, 'num'))) * 0.92, seen = labelledYears(count, col, label, vals.indexOf(Math.max(...vals)));
  // 数字が、となりの年まではみ出すときは、そこの線の外に置く（はみ出した先の線が高いと、数字に線がかかる）
  const reach = Math.max(1, Math.ceil((label + 3) / Math.max(1, col))), edge = (n: readonly number[], i: number): number => Math.max(0, Math.max(...n.slice(i, i + reach)) - 1) * l.pitch;
  const text = (i: number): string => (seen[i] ? 'n' : 'sr');
  return (
    <div ref={ref} className={`fl fl-years${two ? ' is-two' : ''}${wide ? '' : ' is-slim'}`} style={{ '--h': `${l.h}px`, '--fl-sw': `${layerWidth(l.pitch)}px`, '--axis': `${l.axis}px` } as CSSProperties}>
      <div className="fl-years-in">
        <svg className="fl-flowin" aria-hidden="true" viewBox={`0 0 ${YW} ${l.h}`} preserveAspectRatio="none">
          {l.other && <Strokes of={l.other.flow} />}
          <Strokes of={l.own.flow} on={two} />
          <Strokes of={l.own.now} on />
        </svg>
        <ol style={{ gridTemplateColumns: `repeat(${count},minmax(0,1fr))` }}>
          {years.map((year, i) => {
            const top = l.y - edge(l.mine, i), on = i === count - 1 && p.now !== 'ink';
            const outer = two ? l.axis - 2 - edge(l.rest, i) : top;
            return (
              <li key={year} className={!two && on ? 'is-on' : undefined}>
                <span className={`fl-yv ${text(i)}`} style={{ '--at': `${outer}px` } as CSSProperties}>
                  <span className="sr">{year}、{two ? p.wholeName : p.name} </span>
                  {n1((two ? all?.[i] : vals[i]) ?? 0)}
                  <span className="sr">兆円</span>
                </span>
                {two && (
                  <span className={`fl-yo ${text(i)}`} style={{ '--at': `${l.y + edge(l.mine, i)}px` } as CSSProperties}>
                    <span className="sr">{p.name} </span>
                    {n1(vals[i] ?? 0)}
                    <span className="sr">兆円</span>
                  </span>
                )}
                {(wide || i === seen.indexOf(true) || i === count - 1) && <span className="fl-yn" aria-hidden="true">{year}</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
