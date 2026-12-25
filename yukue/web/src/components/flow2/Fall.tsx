/**
 * 受付中の補助金の帯（形は lib/flow2/fall.ts）。きょうから右へ流れる線から、締切の日に、その日の件数だけ線が落ち、
 * 2週間以内の線は、近い締切の列へ入る。列の見出し（いつ・何件）はここが書き、列の中の名前は、呼ぶ側が渡す。
 * 帯の数と日付の札は絵の一部なので、読み上げには出さない（呼ぶ側が fallList で、同じ数を文にする）。
 */
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { FallArt, FallGroup, FallLayout } from '../../lib/flow2/fall.ts';
import { clamp, r1, type Stroke } from '../../lib/flow2/curve.ts';
import { Art, Lines, usePour } from './Lines.tsx';
import '../../styles/drawings2.css';

export interface FallProps {
  /** fallLayout の結果（データごとに1度だけ作って、渡す） */
  layout: FallLayout;
  /** 列の中身（名前・地域・ボタン）。列ごとに呼ぶ */
  children: (group: FallGroup) => ReactNode;
  /** 線を目立たせる補助金の id（線1本が1件のときだけ） */
  chosen?: string | null;
  /** 細い画面で、3つめからの列を開いているか */
  open: boolean;
  /** 「…からの N件を見る」を押した */
  onOpen: () => void;
}

/** 細い画面で、はじめから出す列の数 */
const KEEP = 2;
const R = 11;
/** 上の幹までつなぐ、とても長い線（はみ出した分は .f2-near で切る） */
const UP = 9000;

/** 右の幹から左へ分かれて、行の下の線になる束 */
function Peel({ trunk, pitch, chosen, className }: { trunk: readonly { id: string; k: number; x: number }[]; pitch: number; chosen?: string | null; className: string }) {
  const h = Math.ceil((R + (trunk.length - 1) * pitch + 2) / 2) * 2;
  const lines = trunk.map(({ id, k, x }, j): Stroke => {
    const r = r1(R + j * pitch);
    return { id, k, d: `M${x} -${UP}V0a${r} ${r} 0 0 1 -${r} ${r}H-10` };
  });
  return (
    <Art w={390} h={h} className={`f2-n f2-hot ${className}`}>
      <Lines lines={lines} chosen={chosen} />
    </Art>
  );
}

/** 札と日付を、出さない幅の段（CSS の .no0〜.no3） */
const noSteps = (steps: readonly number[]): string => [0, 1, 2, 3].map(s => (steps.includes(s) ? '' : ` no${s}`)).join('');

/** 目盛り・件数の札・それ以降 */
function Marks({ art, later, cls }: { art: FallArt; later: number; cls: string }) {
  const wide = cls === 'f2-w';
  return (
    <div className={`f2-marks ${cls}`} aria-hidden="true">
      <p className="f2-tick is-soon" style={{ left: `${wide ? r1((64 / 1440) * 1000) / 10 : r1((16 / 390) * 1000) / 10}%` }}>
        きょう
      </p>
      {art.ticks.map(t => (
        <p key={t.text} className="f2-tick" style={{ left: `${t.x}%` }}>
          {t.text}
        </p>
      ))}
      {art.labels.map(l => (
        <p key={l.end} data-day={l.end} className={`f2-drop${noSteps(l.steps)}`} style={{ '--x': `${l.x}%`, '--y': `${art.ground}px` } as CSSProperties}>
          <span className="n">{l.count}</span>件
          {l.dates.map(d => (
            <b key={d.text} className={noSteps(d.steps).trim() || undefined}>
              {d.text}
            </b>
          ))}
        </p>
      ))}
      {later > 0 && (
        <p className="f2-far" style={{ '--y': `${art.under}px` } as CSSProperties}>
          <span className="n">{later}</span>件<b>それ以降</b>
        </p>
      )}
    </div>
  );
}

export function Fall({ layout, children, chosen, open, onOpen }: FallProps) {
  const [ref, pour] = usePour<HTMLDivElement>();
  const { wide, narrow, near } = layout;
  const pick = layout.per === 1 ? chosen : null;
  // 細い画面の、列ごとの幹の線（線を間引いているときは、列の件数の割合で分ける）
  const trunks = useMemo(() => {
    const t = narrow?.trunk ?? [];
    let j = 0;
    return near.map(g => {
      const ids = new Set(g.ids);
      const from = j;
      while (j < t.length && ids.has(t[j]?.id ?? '')) j++;
      return t.slice(from, j);
    });
  }, [narrow, near]);
  const keep = near.length > KEEP + 1 ? KEEP : near.length;
  const rest = near.slice(keep);
  const restCount = rest.reduce((s, g) => s + g.ids.length, 0);
  if (!wide && !near.length) return null;
  return (
    <div className={`f2 f2-fall${open ? ' is-open' : ''}`} style={{ '--hotk': narrow?.hot ?? 1 } as CSSProperties}>
      {wide && narrow && (
        <div ref={ref} className={`f2-in f2-box${pour}`}>
          <Art w={wide.w} h={wide.h} className="f2-w" style={{ '--sw': `${wide.sw}px` } as CSSProperties}>
            <Lines lines={wide.rest} chosen={pick} />
            <Lines lines={wide.soon} chosen={pick} className="f2-hot" />
          </Art>
          <Marks art={wide} later={layout.later} cls="f2-w" />
          <Art w={narrow.w} h={narrow.h} className="f2-n" style={{ '--sw': `${narrow.sw}px` } as CSSProperties}>
            <Lines lines={narrow.rest} chosen={pick} />
            <Lines lines={narrow.soon} chosen={pick} className="f2-hot" />
          </Art>
          <Marks art={narrow} later={layout.later} cls="f2-n" />
        </div>
      )}
      {near.length > 0 && (
        <div className="f2-near" style={{ '--cols': clamp(near.length, 3, 5), '--pad': narrow ? `${narrow.pad}%` : 'var(--m)' } as CSSProperties}>
          {near.map((g, i) => (
            <div key={g.key} className={`f2-col${i >= keep ? ' is-rest' : ''}`}>
              <div className="f2-colh">
                <h3>
                  {g.head}
                  <span className="n">
                    {g.ids.length}
                    <small>件</small>
                  </span>
                </h3>
                <p>
                  {g.dates.map((d, q) => (
                    <span key={d} className="f2-date">
                      {d.split(/(?<=年)/).map((s, z) => (
                        <span key={z} className="nb">
                          {s}
                        </span>
                      ))}
                      {q < g.dates.length - 1 && g.joint}
                    </span>
                  ))}
                </p>
              </div>
              <div className="f2-colb">{children(g)}</div>
              {narrow && <Peel trunk={trunks[i] ?? []} pitch={narrow.pitch} chosen={pick} className="f2-peel" />}
            </div>
          ))}
          {rest.length > 0 && (
            <div className="f2-more f2-n">
              <button type="button" className="lnk" onClick={onOpen}>
                {rest[0]?.dates[0]}からの{restCount}件を見る
              </button>
              {narrow && <Peel trunk={trunks.slice(keep).flat()} pitch={narrow.pitch} chosen={pick} className="f2-peel" />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
