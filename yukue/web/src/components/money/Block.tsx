import type { ReactNode } from 'react';
import { HeldText } from '../KeepDates.tsx';
import { Ja } from '../Kit.tsx';

/** 途中で折らないことば：金額・割合・日付（曜日まで）・短いかっこ書き・線の数（「約31.9万円」「2兆6,590億円」「3月31日（水）」「（+2.0%）」「線1本」「点線2本」） */
const WHOLE = /約?(?:[\d.,]+[兆億万]?)+円|[\d.,]+%|(?:\d{4}年)?\d{1,2}月\d{1,2}日(?:（[日月火水木金土]）)?|（[^（）]{1,10}）|(?:点?線)?\d+本/g;

/** 数字の多い文。文節で折り、金額や割合は途中で折らず、うしろの助詞も離さない（置く先は、字のあいだで折らない所：.ja） */
export const Words = ({ text }: { text: string }) => <HeldText text={text} whole={WHOLE} className="nb" />;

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
