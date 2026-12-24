import type { CSSProperties, ReactNode } from 'react';
import type { Stroke } from '../../lib/flow/lines.ts';
import { Strokes } from './Strokes.tsx';

/** 曲がりの絵1枚。行の下の端に置き、線は上へ長くのびる（上の端は、外の枠で切れる） */
const Bend = ({ vb, h, of, on }: { vb: number; h: number; of: readonly Stroke[]; on?: boolean }) => (
  <svg className="fl-bend" aria-hidden="true" viewBox={`0 0 ${vb} ${h}`} preserveAspectRatio="none" style={{ '--h': `${h}px` } as CSSProperties}>
    <Strokes of={of} on={on} />
  </svg>
);

/**
 * 1つの行と、その分の線の分かれ道。children（文字）の下に、曲がりの高さだけ場所を空ける。
 * lead があるとき（幹の中の、線1本に満たないもの）は、行の上の端までが実線、そこから点線になる。
 */
export function BranchRow({ id, vb, h, bend, lead, on, up = 0, className = '', style, children }: {
  /** どの項目の行か（data-of） */
  id?: string;
  vb: number;
  h: number;
  bend: readonly Stroke[];
  lead?: readonly Stroke[];
  on?: boolean;
  /** 文字を、曲がりの高さに重ねる分（曲がりの内側があいているとき） */
  up?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const art = h > 0 && <Bend vb={vb} h={h} of={bend} on={on} />;
  return (
    <div className={`fl-row ${className}`} data-of={id} style={{ ...style, '--h': `${h}px`, '--up': `${up}px` } as CSSProperties}>
      {lead?.length ? (
        <>
          <svg className="fl-lead" aria-hidden="true" viewBox={`0 0 ${vb} 1`} preserveAspectRatio="none">
            <Strokes of={lead} on={on} />
          </svg>
          <div className="fl-cut">{art}</div>
        </>
      ) : (
        art
      )}
      <div className="fl-text">{children}</div>
    </div>
  );
}
