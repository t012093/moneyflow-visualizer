/**
 * 新しい動きの行。線が右の端から入り、1本ずつ行の下の線になる（形は lib/flow2/turn.ts）。
 * 日付の大きな数はここが書き、題（リンク）と1文は、呼ぶ側が渡す。行は、中の文字のとおりに高くなってよい。
 */
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { dayText } from '../../lib/dates.ts';
import { turnArt } from '../../lib/flow2/turn.ts';
import { Art, usePour } from './Lines.tsx';
import '../../styles/drawings2.css';

export interface TurnItem {
  id: string;
  /** 日付（YYYY-MM-DD） */
  date: string;
  /** 題（リンク）。h3 の中に置く */
  name: ReactNode;
  /** 1文の説明。細い画面では出さない */
  sub?: ReactNode;
}
export interface TurnProps {
  /** 並べる動き（新しい順。5件まで。多くても10件） */
  items: readonly TurnItem[];
  today: string;
  /** 線を目立たせる動きの id */
  chosen?: string | null;
}

/** 「12月14日（月）」の数だけを大きくする。読み上げは、1つの日付のまま */
function BigDay({ ymd, today }: { ymd: string; today: string }) {
  return (
    <time dateTime={ymd}>
      {dayText(ymd, today)
        .split(/(\d+年|\d+)/)
        .filter(Boolean)
        .map((s, i) =>
          /^\d+$/.test(s) ? (
            <span key={i} className="n">
              {s}
            </span>
          ) : /年$/.test(s) ? (
            <span key={i} className="f2-year">
              {s}
            </span>
          ) : (
            s
          )
        )}
    </time>
  );
}

export function Turn({ items, today, chosen }: TurnProps) {
  const [ref, pour] = usePour<HTMLDivElement>();
  const n = items.length;
  const [wide, narrow] = useMemo(() => [turnArt(n, true), turnArt(n, false)] as const, [n]);
  if (!n) return null;
  const cls = (i: number): string => (items[i]?.id === chosen ? 'is-on' : `k${wide.lines[i]?.k ?? 1}`);
  return (
    <div ref={ref} className={`f2 f2-turn${pour}`}>
      {([wide, narrow] as const).map((a, z) => (
        <div key={z} className={`f2-in f2-enter ${z ? 'f2-n' : 'f2-w'}`}>
          <Art w={a.w} h={a.enterH} className="f2-in-art">
            {a.lines.map((l, i) => (
              <path key={i} className={cls(i)} d={l.enter} />
            ))}
          </Art>
        </div>
      ))}
      <ol style={{ '--padw': `${wide.pad}%`, '--padn': `${narrow.pad}%` } as CSSProperties}>
        {items.map((it, i) => (
          <li key={it.id} className="f2-in">
            <BigDay ymd={it.date} today={today} />
            <div>
              <h3>{it.name}</h3>
              {it.sub && <p>{it.sub}</p>}
            </div>
            {([wide, narrow] as const).map((a, z) => (
              <Art key={z} w={a.w} h={a.rowH} className={`f2-rule ${z ? 'f2-n' : 'f2-w'}`}>
                <path className={cls(i)} d={a.lines[i]?.row} />
              </Art>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}
