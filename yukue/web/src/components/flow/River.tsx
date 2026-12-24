import { useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { okuParts } from '../../lib/format.ts';
import type { FlowItem } from '../../lib/flow/lines.ts';
import { ASIDE, oval, POOL, RINGS, riverWide, W } from '../../lib/flow/river.ts';
import type { AmountOf, RiverLayout } from '../../lib/flow/river.ts';
import { Strokes } from './Strokes.tsx';
import { useColumn } from './useColumn.ts';
import '../../styles/drawings.css';

export interface RiverProps {
  /** 出どころ（財源）。ファイルの順 */
  sources: readonly FlowItem[];
  /** 使いみち。ファイルの順 */
  uses: readonly FlowItem[];
  /** 全体の金額（億円）。無ければ、使いみちの合計 */
  total?: number;
  /** えらんでいる使いみちの id。池から先の線が朱になる */
  chosen?: string | null;
  /** 使いみちを押したとき（ボタンになる） */
  onPick?: (id: string) => void;
  /** 使いみちの行き先（リンクになる。onPick があるときは使わない） */
  hrefOf?: (id: string) => string;
  /** 金額の書き方。無ければ「39.1」「兆円」「3,778」「億円」 */
  amount?: AmountOf;
  /** 使いみちの金額の下の1行（前の年度からの増減など） */
  note?: (item: FlowItem) => ReactNode;
  /** 池の中の大きな数字の下の1行（広い画面だけ） */
  totalNote?: ReactNode;
  /** 池の右の説明（広い画面だけ。細い画面では children の中に書く） */
  caption?: ReactNode;
  /** 見出しと文。広い画面では右上、細い画面では池の下の右に入る */
  children?: ReactNode;
  /** 広い画面で、見出しと文のために空けておく高さ（px） */
  asideH?: number;
}

const pc = (v: number): string => `${Math.round((v / W) * 1e4) / 100}%`;
/** 計算する幅のきざみ（いつもせまいほうに合わせる）。幅が1px変わるたびに、線を計算しなおさない */
const STEPS = [1440, 1360, 1240, 1130, 1024];
const stepOf = (w: number): number => STEPS.find(s => s <= w) ?? 1024;

/** 国の予算の川。出どころの束が池に集まり、使いみちの束に分かれる */
export function River(props: RiverProps) {
  const { sources, uses, total, asideH, amount = i => okuParts(i.oku) } = props;
  const [ref, width] = useColumn<HTMLDivElement>(), step = stepOf(width);
  const wide = useMemo(() => (width >= 1024 ? riverWide(sources, uses, { width: step, total, asideH, amount }) : null), [sources, uses, total, asideH, amount, step, width >= 1024]);
  return (
    <div ref={ref} className="fl fl-river">
      {wide && <Wide {...props} amount={amount} l={wide} width={Math.min(W, width)} />}
    </div>
  );
}

/** 使いみち1つの、名前と金額 */
function Use({ item, amount, note, chosen, onPick, hrefOf }: RiverProps & { item: FlowItem; amount: AmountOf }) {
  const a = amount(item);
  const body = (
    <>
      <b>{item.name}</b>
      <span className="fl-amt">
        <span className="n">{a.num}</span>
        <small>{a.unit}</small>
      </span>
      {note && <em>{note(item)}</em>}
    </>
  );
  const on = chosen === item.id;
  if (onPick)
    return (
      <button type="button" className="fl-use" aria-pressed={on} onClick={() => onPick(item.id)}>
        {body}
      </button>
    );
  if (hrefOf)
    return (
      <a className={`fl-use${on ? ' is-on' : ''}`} href={hrefOf(item.id)}>
        {body}
      </a>
    );
  return <div className={`fl-use${on ? ' is-on' : ''}`}>{body}</div>;
}

function Pool({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) {
  return (
    <>
      <path className="fl-deep" d={oval(cx, cy, rx, ry)} />
      {RINGS.map(r => (
        <path key={r.q} className={`k${r.k}`} d={oval(cx, cy + r.dy, rx * r.q, ry * r.q)} style={{ strokeWidth: r.w }} strokeOpacity={r.o} />
      ))}
    </>
  );
}

function Wide(props: RiverProps & { amount: AmountOf; l: RiverLayout; width: number }) {
  const { l, amount, total, uses, chosen, totalNote, caption, children, width } = props;
  const all = okuParts(total ?? uses.reduce((s, u) => s + u.oku, 0));
  const vars = { '--fl-h': `${l.h}px`, '--fl-sw': `${Math.max(1.35, (l.sw * width) / W)}px`, '--fl-num': `${l.numPx}px`, '--fl-cy': `${l.cy}px`, '--fl-y0': `${l.y0}px` } as CSSProperties;
  return (
    <div className="fl-wide" style={vars}>
      <div className="fl-flow">
        <svg className="fl-pour" aria-hidden="true" viewBox={`0 0 ${W} ${l.h}`} preserveAspectRatio="none">
          {l.up.map(s => <Strokes key={s.item.id} of={s.strokes} />)}
          {l.down.map(s => <Strokes key={s.item.id} of={s.strokes} on={s.item.id === chosen} />)}
          <Pool cx={POOL.cx} cy={l.cy} rx={POOL.rx} ry={POOL.ry} />
        </svg>
        <ul className={`fl-src is-${l.labels}`} aria-label="お金の出どころ">
          {l.up.map((s, i) => (
            <li key={s.item.id} style={l.labels === 'list' ? undefined : ({ '--x': pc(s.x + (l.labels === 'side' ? s.w + 8 : 0)), '--b': pc(s.x + s.w + 6), '--w': pc(l.labelW[i] ?? 0) } as CSSProperties)}>
              <b>{s.item.name}</b>
              <span className="n">{amount(s.item).num}</span>
              <span className="sr">{amount(s.item).unit}</span>
            </li>
          ))}
        </ul>
        <p className="fl-total">
          <span className="n">{all.num}</span>
          <small>{all.unit}</small>
          {totalNote && <span className="fl-total-note">{totalNote}</span>}
        </p>
        {caption && <div className="fl-cap">{caption}</div>}
        <div className="fl-aside" style={{ left: pc(ASIDE) }}>{children}</div>
      </div>
      <ul className="fl-uses" style={{ gridTemplateColumns: l.cols.map(c => `minmax(0,${Math.round(c * 10) / 10}fr)`).join(' ') }} aria-label="お金の使いみち">
        {l.down.map(s => (
          <li key={s.item.id}>
            <Use {...props} item={s.item} />
          </li>
        ))}
      </ul>
    </div>
  );
}
