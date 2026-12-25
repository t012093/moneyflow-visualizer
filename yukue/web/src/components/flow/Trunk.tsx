import { useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { guessWidth, smallOf } from '../../lib/flow/lines.ts';
import type { AmountOf, FlowItem } from '../../lib/flow/lines.ts';
import { NO_PARTS, trunk } from '../../lib/flow/trunk.ts';
import { Ja } from '../Kit.tsx';
import { BranchRow } from './Branches.tsx';
import { defaultAmount, Figure } from './River.tsx';
import { useColumn } from './useColumn.ts';
import '../../styles/drawings.css';

export interface TrunkProps {
  /** 内訳。ファイルの順 */
  parts: readonly FlowItem[];
  /** 全体の金額（億円） */
  total: number;
  /** 線1本の金額（億円）。無ければ trunkUnit(total) */
  unit?: number;
  /** 使いみちの番号（川と同じ濃さの並びにする） */
  index?: number;
  /** 内訳の1つのページ：その線だけを朱に、ほかは青にする。無ければ、ぜんぶ朱 */
  chosen?: string | null;
  /** chosen の行の、名前の下に書くことば（色が見えなくても分かるように） */
  chosenNote?: ReactNode;
  /** 幹の右の上に置くもの（いまいる場所・見出し・大きな金額・文） */
  head: ReactNode;
  desc?: (item: FlowItem) => ReactNode;
  partHref?: (id: string) => string | undefined;
  amount?: AmountOf;
}

/** 使いみちのページの幹。内訳の行ごとに、その分の線が右へ分かれる */
export function Trunk({ parts, total, unit, index, chosen, chosenNote, head, desc, partHref, amount = defaultAmount }: TrunkProps) {
  const [ref, width] = useColumn<HTMLDivElement>(), wide = width >= 1024, z = wide || width < 600 ? 1 : 1.5;
  const l = useMemo(() => trunk(parts, { wide, total, unit, index }), [parts, wide, total, unit, index]);
  const k = wide ? (width > 1240 ? 1 : 0.83) : z > 1 ? 1 : 0.64, at = Math.min(1440, width), pc = (v: number): string => `${Math.round((v / l.vb) * 1e4) / 100}%`;
  /** 金額が列に入る大きさ（「1万円のうち」など、けたの多い書き方もある） */
  const size = (p: FlowItem, fs: number): number => {
    const a = amount(p), room = wide ? at * 0.229 - 18 : at * (1 - l.pad / l.vb) - 20;
    return Math.max(26, Math.min(fs * k, Math.floor((room - guessWidth(smallOf(a), 17, 'name') - 4) / guessWidth(a.num, 1, 'num'))));
  };
  const row = (b: (typeof l.rows)[number], i: number): ReactNode => {
    const p = b.item, a = amount(p), href = partHref?.(p.id), on = !chosen || chosen === p.id;
    if (p.id === NO_PARTS) return <BranchRow key="all" id={NO_PARTS} vb={l.vb} h={b.h} bend={b.bend} on={!chosen}>{null}</BranchRow>;
    return (
      <BranchRow key={p.id} id={p.id} vb={l.vb} h={b.h} bend={b.bend} lead={b.lead} on={on} up={wide ? b.r - 20 : 0} className={`fl-branch${i ? '' : ' is-first'}`} style={{ '--pad': pc(b.pad) } as CSSProperties}>
        <p className={`fl-amt${chosen && on ? ' is-on' : ''}`} style={{ '--fs': `${size(p, b.fs)}px` } as CSSProperties}><Figure a={a} /></p>
        <div>
          <h3>{href ? <a href={href}><Ja text={p.name} title /></a> : <Ja text={p.name} title />}</h3>
          {chosen === p.id && chosenNote && <p className="fl-here">{chosenNote}</p>}
          {desc && <p>{desc(p)}</p>}
        </div>
      </BranchRow>
    );
  };
  return (
    <div ref={ref} className={`fl fl-trunk${wide ? ' is-wide' : ''}`} style={{ '--z': z, '--fl-sw': `${wide ? Math.max(1.2, (l.sw * at) / 1440) : l.sw * (z > 1 ? 1.72 : 1)}px`, '--pad': pc(l.pad) } as CSSProperties}>
      <div className="fl-trunk-in">
        <div className="fl-trunk-head">{head}</div>
        {l.rows.map(row)}
      </div>
    </div>
  );
}
