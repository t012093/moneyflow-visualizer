import type { CSSProperties, ReactNode } from 'react';
import { pondLine, pondSpread, RIM, rimGround, rimLines } from '../../lib/flow/pond.ts';
import '../../styles/drawings.css';

const Edge = ({ side }: { side: 'up' | 'down' }) => (
  <svg className={`fl-edge is-${side}`} aria-hidden="true" viewBox={`0 0 ${RIM.w} ${RIM.h}`} preserveAspectRatio="none">
    <path className="fl-ground" d={rimGround} />
    {rimLines.map(r => <path key={r.d} className={`k${r.k}`} d={r.d} style={{ strokeWidth: r.w }} strokeOpacity={r.o} />)}
  </svg>
);

/** 池の帯。上と下のふちが丸い、藍の面。中身は呼ぶ側（幅 1440 まで、まんなかに） */
export const Pond = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`fl fl-pond ${className}`}>
    <Edge side="up" />
    <div className="fl-pond-in">{children}</div>
    <Edge side="down" />
  </div>
);

/** 池の中の1行の線。上のふちから下りて、行の下で右へ曲がる。index は近い順（0 から）、soon は14日以内（朱） */
export const pondRow = (index: number, count: number, soon: boolean): { className: string; style: CSSProperties } => ({
  className: `fl-pond-row${soon ? ' is-soon' : ''}${index % 2 ? ' is-odd' : ''}`,
  style: { '--at': pondLine(index, count), '--wide': `${pondSpread(count, true)}px`, '--slim': `${pondSpread(count, false)}px` } as CSSProperties,
});
