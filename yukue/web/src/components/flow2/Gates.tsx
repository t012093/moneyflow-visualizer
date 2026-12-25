/**
 * 法案の線が節目を通る絵（形は lib/flow2/gates.ts）。名前は押せるボタンで、押すと線が朱になり、経過が出る。
 * 広い画面は縦書きの名前と、左の下の経過。細い画面は、節目ごとの行と、えらんだ行の下の経過。
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Stroke } from '../../lib/flow2/curve.ts';
import { r1 } from '../../lib/flow2/curve.ts';
import { upright, type BillLine, type Gate } from '../../lib/flow2/bills.ts';
import type { GateBill, GatesLayout } from '../../lib/flow2/gates.ts';
import { Ja } from '../Kit.tsx';
import { Art, Lines, usePour } from './Lines.tsx';
import '../../styles/drawings2.css';

export interface GatesProps {
  layout: GatesLayout;
  /** えらんだ法案の id。無ければ null */
  chosen: string | null;
  onChoose: (id: string) => void;
  /** 法案のボタンの id（広い画面と細い画面で、ちがう id に） */
  idOf?: (id: string, wide: boolean) => string;
  /** 細い画面で、残りの行を開いている節目 */
  open: ReadonlySet<Gate>;
  /** 残りの行を開くとき。added は、足す行の法案の id（上から順） */
  onOpen: (gate: Gate, added: readonly string[]) => void;
  /** 経過のおわりに置くもの（公式のページへのリンク、くわしく見る）。広い画面と細い画面の2か所に出るので、id を付けない */
  children?: (bill: BillLine) => ReactNode;
}

const UP = 9000;
const R = 10;

/** 縦書きの文字 */
const Tate = ({ text }: { text: string }) => upright(text).map((p, i) => (p.kind ? <i key={i} className={`f2-${p.kind}`}>{p.t}</i> : p.t));

/** えらんだ法案の経過 */
function Story({ bill, children, head }: { bill: BillLine; children?: (bill: BillLine) => ReactNode; head: boolean }) {
  return (
    <>
      {head && (
        <h3>
          <Ja text={bill.name} />
        </h3>
      )}
      <ol className="f2-ev">
        {bill.events.map((e, i) => (
          <li key={i}>
            <span>{e.when}</span>
            <span>
              <Ja text={e.text} />
            </span>
          </li>
        ))}
      </ol>
      {children?.(bill)}
    </>
  );
}

function Name({ b, on, id, onChoose }: { b: GateBill; on: boolean; id?: string | undefined; onChoose: (id: string) => void }) {
  const { bill, one, small, two } = b;
  const date = (
    <span className="f2-at">
      <Tate text={bill.brief} />
    </span>
  );
  return (
    <button type="button" id={id} className="f2-bill" style={{ left: `${b.x}%`, top: b.end + 10 }} aria-pressed={on} onClick={() => onChoose(bill.id)}>
      <span className="sr">{`${bill.title}：${bill.when}`}</span>
      <span aria-hidden="true" title={one === bill.title ? undefined : bill.title}>
        <span className={`f2-one${two ? '' : ' is-only'}${small ? ' is-small' : ''}`}>
          <Tate text={one} />
          {date}
        </span>
        {two && (
          <span className="f2-two">
            {two.map((l, i) => (
              <span key={l}>
                <Tate text={l} />
                {i === two.length - 1 && date}
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  );
}

/** 幹から右へ分かれて、行の下の線になる束 */
function Branch({ bills, pitch, chosen }: { bills: readonly GateBill[]; pitch: number; chosen: string | null }) {
  const e = bills.length > 1 ? Math.min(6, pitch * 0.85) : 6;
  const y = (i: number): number => r1(R + i * pitch);
  const lines = bills.map((b, i): Stroke => ({ id: b.bill.id, k: b.k, d: `M${b.trunk} -${UP}V0a${y(i)} ${y(i)} 0 0 0 ${y(i)} ${y(i)}H374` }));
  const stops = bills.flatMap((b, i): Stroke[] => (b.bill.stop ? [{ id: b.bill.id, k: 0, d: `M373 ${r1(y(i) - e)}v${r1(e * 2)}` }] : []));
  return (
    <Art w={390} h={Math.ceil((y(bills.length - 1) + 6) / 2) * 2} className="f2-branch">
      <Lines lines={lines} chosen={chosen} />
      <Lines lines={stops} chosen={chosen} className="f2-stop" />
    </Art>
  );
}

export function Gates({ layout, chosen, onChoose, idOf, open, onOpen, children }: GatesProps) {
  const [ref, pour] = usePour<HTMLDivElement>();
  const { wide, narrow, gates, bills } = layout;
  if (!bills.length) return null;
  const now = bills.find(b => b.bill.id === chosen)?.bill;
  const row = (b: GateBill) => {
    const on = b.bill.id === chosen;
    return (
      <div key={b.bill.id} className="f2-row">
        <button type="button" id={idOf?.(b.bill.id, false)} aria-pressed={on} onClick={() => onChoose(b.bill.id)}>
          <Ja text={b.bill.name} />
          <span>
            <Ja text={b.bill.when} />
          </span>
        </button>
        {on && (
          <div className="f2-story">
            <Story bill={b.bill} head={false}>
              {children}
            </Story>
          </div>
        )}
        <Branch bills={[b]} pitch={narrow.pitch} chosen={chosen} />
      </div>
    );
  };
  return (
    <div ref={ref} className={`f2 f2-gates${pour}`}>
      <div className="f2-in f2-w f2-will" style={{ '--hh': `${wide.h}px`, '--from': `${gates[3]?.y ?? 0}px` } as CSSProperties} data-two={wide.twoFrom ?? undefined}>
        <Art w={wide.w} h={wide.h} className="f2-draw">
          <g className="f2-gate">
            {gates.map(g => (
              <path key={g.gate} d={`M40 ${g.y}H${g.x1}`} />
            ))}
          </g>
          <Lines lines={wide.lines} chosen={chosen} />
          <Lines lines={wide.stops} chosen={chosen} className="f2-stop" />
        </Art>
        {gates.map(g => (
          <p key={g.gate} className="f2-gl" style={{ top: g.y }}>
            <b>{g.name}</b>
            <span className="n">{g.n}</span>
            <small>件</small>
          </p>
        ))}
        <div role="group" aria-label="法案の名前。押すと、その法案の線と経過が分かります">
          {bills.map(b => (
            <Name key={b.bill.id} b={b} id={idOf?.(b.bill.id, true)} on={b.bill.id === chosen} onChoose={onChoose} />
          ))}
        </div>
        {now && (
          <div className="f2-story">
            <Story bill={now} head>
              {children}
            </Story>
          </div>
        )}
      </div>
      <div className="f2-n">
        <Art w={390} h={narrow.enter.h} className="f2-enter">
          <Lines lines={narrow.enter.lines} chosen={chosen} />
        </Art>
        <div className="f2-trunk">
          {gates.map(g => {
            const list = narrow.lists[g.gate] ?? [];
            // 1件だけをたたまない（「ほか1件を見る」と行は、同じ高さ）
            const keep = open.has(g.gate) || list.length <= 2 ? list.length : 1;
            const rest = list.slice(keep);
            const stopped = rest.filter(b => b.bill.stop).length;
            return (
              <div key={g.gate}>
                <p className="f2-gh">
                  <b>{g.name}</b>
                  <span className="n">{g.n}</span>
                  <small>件</small>
                </p>
                {list.slice(0, keep).map(row)}
                {rest.length > 0 && (
                  <div className="f2-row">
                    <button type="button" className="f2-restb" onClick={() => onOpen(g.gate, rest.map(b => b.bill.id))}>
                      <span className="lnk">ほか{rest.length}件を見る</span>
                      <span className="sr">：{g.name}まで進んだ法案</span>
                      {stopped > 0 && <span>{stopped}件は、否決などで止まりました</span>}
                    </button>
                    <Branch bills={rest} pitch={narrow.pitch} chosen={chosen} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
