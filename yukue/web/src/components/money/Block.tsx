import type { ReactNode } from 'react';
import { Ja } from '../Kit.tsx';

/** 途中で折らないことば：金額・割合・短いかっこ書き・線の数（「約31.9万円」「2兆6,590億円」「（+2.0%）」「線1本」） */
const WHOLE = /(約?(?:[\d.,]+[兆億万]?)+円|[\d.,]+%|（[^（）]{1,12}）|線?\d+本)/;

/** 数字の多い文。文節で折り、金額や割合は途中で折らない（置く先は、字のあいだで折らない所：.ja） */
export const Words = ({ text }: { text: string }) => (
  <>
    {text.split(WHOLE).map((s, i) =>
      i % 2 ? (
        <span className="nb" key={i}>
          {s}
        </span>
      ) : (
        <Ja key={i} text={s} />
      )
    )}
  </>
);

/** 数字の多い文の段落 */
export const Say = ({ children, className }: { children: string; className?: string }) => (
  <p className={className ? `ja ${className}` : 'ja'}>
    <Words text={children} />
  </p>
);

/** お金の流れの1つのまとまり：左に大きな見出し、右に1つの説明。中身は、その下に幅いっぱい */
export function Block({ id, title, note, children, className }: { id: string; title: string; note?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={className ? `mn-b ${className}` : 'mn-b'} id={id} aria-labelledby={`${id}-h`}>
      <div className="mn-bh">
        <h2 id={`${id}-h`} tabIndex={-1}>
          <Ja text={title} title />
        </h2>
        {note && <div className="mn-note">{typeof note === 'string' ? <Say>{note}</Say> : note}</div>}
      </div>
      {children}
    </section>
  );
}
