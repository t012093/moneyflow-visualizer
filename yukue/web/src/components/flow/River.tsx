import { Fragment, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ownAmount } from '../../lib/money/amounts.ts';
import { shortAmount } from '../../lib/flow/lines.ts';
import type { AmountOf, AmountParts, FlowItem } from '../../lib/flow/lines.ts';
import { ASIDE, oval, POOL, RINGS, riverOf, stepOf, W } from '../../lib/flow/river.ts';
import type { RiverLayout } from '../../lib/flow/river.ts';
import { partsNarrow, POOL_N, riverNarrow, WN } from '../../lib/flow/riverNarrow.ts';
import type { NarrowLayout } from '../../lib/flow/riverNarrow.ts';
import { BranchRow } from './Branches.tsx';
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
  /** 使いみちのボタンの id（ページを離れてもどったときに、押した所へフォーカスを返すため） */
  idOf?: (id: string) => string;
  /** 使いみちの行き先（リンクになる。onPick があるときは使わない） */
  hrefOf?: (id: string) => string;
  /** 金額の書き方。無ければ、項目の金額のことば（「39.1」「兆円」、「3,778」「億円」） */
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
  /** えらんでいる使いみちの内訳（細い画面だけ。その使いみちの行の下に、行ごとに線が分かれる） */
  parts?: readonly FlowItem[];
  /** 内訳の見出し（読み上げにだけ出す。内訳の名前は h3 なので、その上の h2 がいる） */
  partsTitle?: string;
  /** 内訳の行き先（無ければ、ただの文字） */
  partHref?: (id: string) => string | undefined;
  /** 内訳の終わりに置くもの（「社会保障をくわしく見る」のリンクなど。細い画面だけ）。内訳が無くても、えらんだ使いみちの下に出す */
  partsEnd?: ReactNode;
}

const pc = (v: number): string => `${Math.round((v / W) * 1e4) / 100}%`;
const narrowStep = (w: number): number => Math.max(300, Math.floor(w / 30) * 30);
export const defaultAmount: AmountOf = ownAmount;
/** 池の中の合計（金額の見かたは、ほかの金額と同じ） */
const totalItem = ({ total, uses }: RiverProps): FlowItem => ({ id: 'total', name: '', oku: total ?? uses.reduce((s, u) => s + u.oku, 0) });

/**
 * 国の予算の川。出どころの束が池に集まり、使いみちの束に分かれる。
 * 見出しと文（children）は、広い形でも細い形でも、部品の同じ場所に置く（場所は CSS で決まる）：「AIに聞く」をとなりに開いた・
 * タブレットを回したなどで形が変わっても作り直されず、ホームの質問の欄に打ちかけた文字も、フォーカスも残る
 */
export function River(props: RiverProps) {
  const { sources, uses, total, asideH, amount = defaultAmount } = props;
  const [ref, width] = useColumn<HTMLDivElement>(), big = width >= 1024, step = big ? stepOf(width) : width >= 600 ? 600 : narrowStep(width);
  const wide = useMemo(() => (big ? riverOf(sources, uses, { width: step, total, asideH, amount }) : null), [sources, uses, total, asideH, amount, step, big]);
  const slim = useMemo(() => (wide ? null : riverNarrow(sources, uses, { width: step, total, amount })), [sources, uses, total, amount, step, wide]);
  const all = amount(totalItem(props));
  return (
    <div ref={ref} className="fl fl-river">
      <div className={wide ? 'fl-wide' : 'fl-narrow'} style={wide ? wideVars(wide, Math.min(W, width)) : slim ? narrowVars(slim) : undefined}>
        <div className={wide ? 'fl-flow' : 'fl-nflow'}>
          {/* 見出しと文は、読む順でいちばん先に */}
          <div className={wide ? 'fl-aside' : 'fl-nsay'} style={wide ? { left: pc(ASIDE) } : undefined}>{props.children}</div>
          {wide && <WideFlow {...props} amount={amount} l={wide} all={all} />}
          {slim && <NarrowFlow amount={amount} chosen={props.chosen} l={slim} all={all} />}
        </div>
        {wide && <WideUses {...props} amount={amount} l={wide} />}
        {slim && <NarrowUses {...props} amount={amount} l={slim} />}
      </div>
    </div>
  );
}

/** 大きな数字と、その前後の小さなことば（「約」「兆円」） */
export const Figure = ({ a }: { a: AmountParts }) => (
  <>
    {a.pre && <small className="fl-pre">{a.pre}</small>}
    <span className="n">{a.num}</span>
    <small>{a.unit}</small>
  </>
);

/** 使いみち1つの、名前と金額 */
function Use({ item, amount, note, chosen, onPick, idOf, hrefOf }: RiverProps & { item: FlowItem; amount: AmountOf }) {
  const a = amount(item);
  const body = (
    <>
      <b>
        {/* 折るのは「・」のあとだけ（「産業・／エネルギー」） */}
        {item.name.split(/(?<=・)/).map((s, i) => (
          <Fragment key={i}>
            {i > 0 && <wbr />}
            {s}
          </Fragment>
        ))}
      </b>
      <span className="fl-amt">
        <Figure a={a} />
      </span>
      {note && <em>{note(item)}</em>}
    </>
  );
  const on = chosen === item.id;
  if (onPick)
    return (
      <button type="button" id={idOf?.(item.id)} className="fl-use" aria-pressed={on} onClick={() => onPick(item.id)}>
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

/** 出どころの金額 */
function Source({ item, amount }: { item: FlowItem; amount: AmountOf }) {
  const a = amount(item), short = shortAmount(a);
  return (
    <>
      <b>{item.name}</b>
      <span className="fl-src-n">
        {a.pre && <span className="fl-src-u">{a.pre}</span>}
        <span className="n">{a.num}</span>
        <span className={short.unit ? 'fl-src-u' : 'sr'}>{a.unit}</span>
      </span>
    </>
  );
}

/** 池と、ふちの線。thin は細い画面（線を6本に、細く） */
export function Pool({ cx, cy, rx, ry, thin }: { cx: number; cy: number; rx: number; ry: number; thin?: boolean }) {
  return (
    <>
      <path className="fl-deep" d={oval(cx, cy, rx, ry)} />
      {(thin ? RINGS.slice(0, 6) : RINGS).map(r => (
        <path key={r.q} className={`k${r.k}`} d={oval(cx, cy + r.dy * (thin ? 0.75 : 1), rx * r.q, ry * r.q)} style={{ strokeWidth: r.w * (thin ? 0.68 : 1) }} strokeOpacity={r.o} />
      ))}
    </>
  );
}

const wideVars = (l: RiverLayout, width: number) =>
  ({ '--fl-h': `${l.h}px`, '--fl-sw': `${Math.max(1.35, (l.sw * width) / W)}px`, '--fl-num': `${l.numPx}px`, '--fl-cy': `${l.cy}px`, '--fl-y0': `${l.y0}px` }) as CSSProperties;

/** 広い画面の、池までの絵と、出どころ・合計・説明 */
function WideFlow({ l, amount, chosen, totalNote, caption, all }: RiverProps & { amount: AmountOf; l: RiverLayout; all: AmountParts }) {
  return (
    <>
      <svg className="fl-pour" aria-hidden="true" viewBox={`0 0 ${W} ${l.h}`} preserveAspectRatio="none">
        {l.up.map(s => <Strokes key={s.item.id} id={s.item.id} of={s.strokes} />)}
        {l.down.map(s => <Strokes key={s.item.id} id={s.item.id} of={s.strokes} on={s.item.id === chosen} />)}
        <Pool cx={POOL.cx} cy={l.cy} rx={POOL.rx} ry={POOL.ry} />
      </svg>
      <ul className={`fl-src is-${l.labels}${l.fold ? ' is-fold' : ''}`} aria-label="お金の出どころ">
        {l.up.map((s, i) => (
          <li key={s.item.id} style={l.labels === 'list' ? undefined : ({ '--x': pc(s.x + (l.labels === 'side' ? s.w + 8 : 0)), '--bx': `${Math.round(((s.w + 6) / W) * 1e4) / 100}cqw`, '--w': pc(l.labelW[i] ?? 0) } as CSSProperties)}>
            <Source item={s.item} amount={amount} />
          </li>
        ))}
      </ul>
      <p className="fl-total">
        <Figure a={all} />
        {totalNote && <span className="fl-total-note">{totalNote}</span>}
      </p>
      {caption && <div className="fl-cap">{caption}</div>}
    </>
  );
}

/** 広い画面の、使いみち */
function WideUses(props: RiverProps & { amount: AmountOf; l: RiverLayout }) {
  const { l } = props;
  return (
    <ul className="fl-uses" style={{ gridTemplateColumns: l.cols.map(c => `minmax(0,${Math.round(c * 10) / 10}fr)`).join(' ') }} aria-label="お金の使いみち">
      {l.down.map(s => (
        <li key={s.item.id}>
          <Use {...props} item={s.item} />
        </li>
      ))}
    </ul>
  );
}

const pn = (v: number): string => `${Math.round((v / WN) * 1e4) / 100}%`;

const narrowVars = (l: NarrowLayout) =>
  ({ '--z': l.z, '--fl-sw': `${l.sw}px`, '--fl-head': `${l.h}px`, '--fl-pool': `${l.poolEnd}px`, '--fl-cy': `${l.cy}px`, '--fl-txt': pn(l.text), '--fl-slim': pn(74) }) as CSSProperties;

/** 細い画面の、池までの絵と、出どころ・合計。池から出た線が左の幹になり、使いみちの行（NarrowUses）のたびに右へ分かれる */
function NarrowFlow({ l, amount, chosen, all }: { l: NarrowLayout; amount: AmountOf; chosen: RiverProps['chosen']; all: AmountParts }) {
  return (
    <>
      {l.labels === 'list' && (
        <ul className="fl-srclist" aria-label="お金の出どころ">
          {l.up.map(s => (
            <li key={s.item.id}>
              <Source item={s.item} amount={amount} />
            </li>
          ))}
        </ul>
      )}
      <div className="fl-nhead">
        <svg className="fl-ntop" aria-hidden="true" viewBox={`0 0 ${WN} ${l.h}`} preserveAspectRatio="none">
          <path className="fl-ground" d={`M0 -9H${WN}V${l.h + 9}H0z`} />
          <g className="fl-pour">
            {l.up.map(s => <Strokes key={s.item.id} id={s.item.id} of={s.strokes} />)}
            {l.down.map(s => <Strokes key={s.item.id} id={s.item.id} of={s.strokes} on={s.item.id === chosen} />)}
            <Pool cx={POOL_N.cx} cy={l.cy} rx={POOL_N.rx} ry={POOL_N.ry} thin />
          </g>
        </svg>
        {l.labels === 'stand' && (
          <ul className="fl-src is-narrow" aria-label="お金の出どころ">
            {l.up.map(s => (
              <li key={s.item.id} style={{ '--x': pn(s.x), '--b': pn(s.nameX) } as CSSProperties}>
                <Source item={s.item} amount={amount} />
              </li>
            ))}
          </ul>
        )}
        <p className="fl-total">
          <Figure a={all} />
        </p>
      </div>
    </>
  );
}

/** 細い画面の、使いみちの行と、えらんだ使いみちの内訳 */
function NarrowUses(props: RiverProps & { amount: AmountOf; l: NarrowLayout }) {
  const { l, amount, chosen, parts, partsTitle, partHref, partsEnd } = props;
  const row = (id: string): number => l.down.findIndex(d => d.item.id === id), open = chosen ? row(chosen) : -1;
  const split = open >= 0 && parts?.length ? partsNarrow(l, open, parts) : [];
  return (
    <ul className="fl-nuses" aria-label="お金の使いみち">
      {l.down.map((d, i) => {
        const on = i === open, use = <Use {...props} item={d.item} />, pad = { '--pad': d.slim ? 'var(--fl-slim)' : 'var(--fl-txt)' } as CSSProperties, cls = d.slim ? 'is-slim' : '';
        if (!on || !split.length)
          return (
            <li key={d.item.id} style={pad}>
              <BranchRow id={d.item.id} vb={WN} h={d.h} bend={d.bend} on={on} className={cls}>{use}</BranchRow>
              {on && partsEnd && <div className="fl-pend">{partsEnd}</div>}
            </li>
          );
        const part = (b: (typeof split)[number]) => {
          const a = amount(b.item), href = partHref?.(b.item.id);
          return (
            <BranchRow key={b.item.id} id={b.item.id} vb={WN} h={b.h} bend={b.bend} lead={b.lead} on className={`fl-part ${cls}`}>
              <h3>{href ? <a href={href}>{b.item.name}</a> : b.item.name}</h3>
              <p className="fl-amt"><Figure a={a} /></p>
            </BranchRow>
          );
        };
        // 線の数に入らない小さなものの点線は、最後の束が曲がるところから始める
        const cut = split.findIndex(b => b.n > 0 && !b.inTrunk), main = cut < 0 ? split : split.slice(0, cut), rest = cut < 0 ? [] : split.slice(cut);
        return (
          <li key={d.item.id} style={pad}>
            <div className={`fl-row is-open ${cls}`}><div className="fl-text">{use}</div></div>
            {partsTitle && <h2 className="sr">{partsTitle}</h2>}
            {main.map(part)}
            {rest.length > 0 && <div className="fl-rest" style={{ '--h': `${main.at(-1)?.h ?? 0}px` } as CSSProperties}>{rest.map(part)}</div>}
            {partsEnd && <div className="fl-pend">{partsEnd}</div>}
          </li>
        );
      })}
    </ul>
  );
}
