/**
 * 使える制度をさがす：人がえらんだ制度を、3つの組に4つずつ（lib/homePrograms.ts）。左から入った線が、列ごとに下へ曲がり、1本ずつ行の下の線になる。
 * 細い画面では、えらんだ組だけを出す
 */
import { useMemo, type CSSProperties } from 'react';
import { dayText } from '../../lib/dates.ts';
import { rowAmt, rowWho, shortName } from '../../lib/due.ts';
import { deadlineTime } from '../../lib/find.ts';
import { amountPieces, checkedUntil, homePrograms, programLines, type HomeGroup, type ProgramLine } from '../../lib/homePrograms.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import type { Program } from '../../types.ts';
import { KeepDates } from '../KeepDates.tsx';
import { Ja } from '../Kit.tsx';
import { HomeHead, HomeText } from './HomeHead.tsx';
import { setHome, useHome } from './homeState.ts';

export function Programs() {
  const { store, model } = useApp();
  const { today } = useUi();
  const picked = useHome().group;
  const groups = useMemo(() => homePrograms(model.programs, today), [model.programs, today]);
  const lines = useMemo(() => programLines(groups.map(g => g.programs.length)), [groups]);
  const count = groups.reduce((n, g) => n + g.programs.length, 0);
  const now = groups.find(g => g.id === picked)?.id ?? groups[0]?.id;
  const checked = checkedUntil(groups);
  if (!model.programs.length) return null;
  return (
    <section className="hm-prg hm-sec" aria-labelledby="homeProgramsH">
      <HomeHead id="homeProgramsH" title="使える制度をさがす" className="is-top">
        <HomeText>
          {count ? `確かめた${model.programs.length}の制度から、${count}件をえらびました。` : `確かめた${model.programs.length}の制度を、あなたの設定とくらべられます。`}
          {checked && <KeepDates text={`金額と条件は、${dayText(checked, today)}までに確かめたものです。`} />}
          対象かどうかは、担当の窓口が決めます。
        </HomeText>
        <p className="hm-links">
          <button className="lnk" type="button" onClick={() => store.setFindMode('match')}>
            あなたに合う制度を見る
          </button>
        </p>
      </HomeHead>
      {groups.length > 0 && (
        <>
          <div className="hm-tabs" role="group" aria-label="だれのための制度か">
            {groups.map(g => (
              <button key={g.id} id={`hg-${g.id}`} type="button" aria-pressed={g.id === now} onClick={() => setHome({ group: g.id })}>
                {g.name}
              </button>
            ))}
          </div>
          <div className="hm-pg-w">
            <div className="hm-pgs" style={{ '--cols': groups.length } as CSSProperties}>
              {groups.map((g, i) => (
                <Group key={g.id} g={g} col={i} cols={groups.length} lines={lines[i] ?? []} others={lines.flatMap((l, c) => (c === i ? [] : l))} on={g.id === now} />
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** 列の幅を390として描く。縦の線の場所と、曲がりの丸み（px） */
const lineX = (j: number): number => 18 + j * 5;
const PITCH = 17;
const FAR = 9000;

function Group({ g, col, cols, lines, others, on }: { g: HomeGroup; col: number; cols: number; lines: readonly ProgramLine[]; others: readonly ProgramLine[]; on: boolean }) {
  return (
    <div className={on ? 'hm-pg is-now' : 'hm-pg'} role="group" aria-label={g.name}>
      <Band col={col} cols={cols} lines={lines} total={lines.length + others.length} />
      <Enter lines={lines} others={others} />
      <div className="hm-pl">
        <h3>{g.name}</h3>
        <ol>
          {g.programs.map((p, r) => (
            <Item key={p.id} p={p} line={lines[r]} last={col === cols - 1} />
          ))}
        </ol>
      </div>
    </div>
  );
}

/** 広い画面：左の端から入った束が、この列で下へ曲がる */
function Band({ col, cols, lines, total }: { col: number; cols: number; lines: readonly ProgramLine[]; total: number }) {
  // 列の幅はおよそ (1360 ÷ 列の数)px。横だけが伸び縮みする絵の中で、角が丸く見えるように、横の半径を合わせる
  const sx = 1360 / cols / 390;
  const h = Math.ceil((total - 1) * 5 * sx + PITCH);
  return (
    <svg className="hm-pband hm-w" aria-hidden="true" focusable="false" viewBox={`0 0 390 ${h}`} preserveAspectRatio="none" style={{ height: h }}>
      {lines.map(l => {
        const y = 3 + l.y * 5 * sx;
        const ry = Math.min(12 + l.j * 5 * sx, h - y);
        const rx = ry / sx;
        return <path key={l.y} className={`k${l.k}`} d={`M${-col * 390 - FAR} ${y.toFixed(1)}H${(lineX(l.j) - rx).toFixed(2)}a${rx.toFixed(2)} ${ry.toFixed(1)} 0 0 1 ${rx.toFixed(2)} ${ry.toFixed(1)}V${h + 2}`} />;
      })}
    </svg>
  );
}

/** 細い画面：えらんだ組の線だけが下り、ほかの組の線は、そのまま右へ流れていく */
function Enter({ lines, others }: { lines: readonly ProgramLine[]; others: readonly ProgramLine[] }) {
  const h = 16 + others.length * 5 + lines.length * 5;
  return (
    <svg className="hm-pband hm-n" aria-hidden="true" focusable="false" viewBox={`0 0 390 ${h}`} preserveAspectRatio="none" style={{ '--h': `${h}px` } as CSSProperties}>
      {others.map((l, i) => (
        <path key={i} className={`k${l.k}`} d={`M-10 ${1 + i * 5}H400`} />
      ))}
      {lines.map(l => {
        const r = 9 + 5 * l.j;
        return <path key={l.j} className={`k${l.k}`} d={`M-10 ${h - r}H9a${r} ${r} 0 0 1 ${r} ${r}v2`} />;
      })}
    </svg>
  );
}

function Item({ p, line, last }: { p: Program; line: ProgramLine | undefined; last: boolean }) {
  const { today } = useUi();
  const pieces = amountPieces(rowAmt(p));
  return (
    <li>
      {/* 1本の線は、列の上の端から行の下の罫まで。上へ長くのばして、列の上の端で切る */}
      <svg className="hm-prule" aria-hidden="true" focusable="false" viewBox="0 0 390 14" preserveAspectRatio="none">
        {line && <path className={`k${line.k}`} d={`M${lineX(line.j)} -${FAR}V0a13 13 0 0 0 13 13H${last ? 390 : 400}`} />}
      </svg>
      <p className={pieces.some(x => x.big) ? 'hm-am' : 'hm-am is-word'}>
        {pieces.map((x, i) =>
          x.big ? (
            <span key={i} className="n">
              {x.t}
            </span>
          ) : (
            x.t
          )
        )}
      </p>
      <h4>
        <a href={routeHref('find', textArg(p.id))}>
          <Ja text={shortName(p)} title />
        </a>
      </h4>
      <p className="hm-who">
        <Ja text={rowWho(p)} />
        {p.status === 'open' && p.deadline && (
          <>
            <span className="hm-gap"> </span>
            <span className="hm-until">{`${dayText(p.deadline, today)}${deadlineTime(p)}まで`}</span>
          </>
        )}
      </p>
    </li>
  );
}
