/**
 * お金のゆくえ：使えたお金・使ったお金・支出先を、1つの目盛りの3本の線で。支出先は、大きい5つを番号で分ける。
 * 線の印は、どの画面でも同じ：塗り＝お金、しま＝使わなかった分、ふちだけ＝一覧に載っていない分、濃いしまとことば＝シートの数字が合わない
 */
import type { PointerEvent, ReactNode } from 'react';
import { fyLabel } from '../../lib/dates.ts';
import { groupPayees, onePayee, type FlowBars, type FlowSegment } from '../../lib/project.ts';
import { fmtRate, fmtShare, fmtYen } from '../../lib/yen.ts';
import type { RsProject } from '../../types.ts';
import { Ja, P } from '../Kit.tsx';
import { Yen, payeeColor } from '../RsBits.tsx';
import { hideTip, showTip } from '../tip.ts';
import { Out } from './parts.tsx';

/** 番号を線の下に書ける、いちばん短い長さ（線全体の％） */
const NO_MIN = 3;

function tip(name: string, amount: number, whole: number | null) {
  return {
    onPointerMove: (e: PointerEvent) => showTip(e, fmtYen(amount), whole ? `${name}（${fmtShare(amount, whole)}）` : name),
    onPointerLeave: hideTip
  };
}

/** 3本目の区切りの名前（番号の説明と読み上げ用の表）。beyond は、一覧（上位10件）の外にも支出先があるか */
const segName = (s: FlowSegment, beyond: boolean): string =>
  s.key === 'rest'
    ? 'そのほか（一覧に載っているほかの支出先）'
    : s.key === 'unlisted'
      ? beyond
        ? '一覧に載っていない分（上位10件の外の支出先など）'
        : '支出先の一覧に載っていない分'
      : s.name;

/** 支出先の線を引けないとき・割合の分母がちがうときの、わけ */
function payeesNote(bars: FlowBars, project: RsProject, payeeYear: number): string | null {
  const { payees, spent } = bars;
  if (payees.kind === 'exceed')
    return `このシートには、この年度に使ったお金（${fmtYen(spent)}）より大きい支払い（府省から直接の計 ${fmtYen(payees.listed)}）が載っています。何年分かの契約や、元の記載の誤りなどが考えられます。割合は描いていません。`;
  if (payees.kind === 'split') return payees.listed > spent ? `支出先の計（${fmtYen(payees.listed)}）が使ったお金をわずかに上回るため、割合はその計に対して出しています。` : null;
  if (payees.kind === 'other-year') return `支出先の記載は${fyLabel(payeeYear)}のもので、この年度とはちがうため、重ねていません。`;
  if (payees.kind !== 'none') return null;
  if (!project.payees.length) return 'このシートには、支出先の記載がありません。';
  return groupPayees(project.payees).direct.length ? 'この年度に使ったお金が0円のため、支出先ごとの割合は描いていません。' : '府省から直接の支出先の記載がないため、内訳は描いていません。';
}

/** 1本の線：名前と添えることば、金額、その下に線 */
function Line({ name, sub, yen, width, children }: { name: string; sub: string; yen: number; width: string; children: ReactNode }) {
  return (
    <div className="pj-fb">
      <span className="pj-fb-l">
        <b>{name}</b>
        <small>
          <Ja text={sub} />
        </small>
      </span>
      <span className="pj-fb-v">
        <Yen yen={yen} />
      </span>
      <span className="pj-fb-s" style={{ width }}>
        {children}
      </span>
    </div>
  );
}

export function MoneyLines({ bars, project, payeeYear, sheet }: { bars: FlowBars; project: RsProject; payeeYear: number; sheet: string | null }) {
  const { scale, available, spent, unspent, payees, unreconciled } = bars;
  const w = (v: number): string => `${Math.max(0, Math.min(100, (v / scale) * 100))}%`;
  const split = payees.kind === 'split' ? payees : null;
  const segs = split ? split.segments : [];
  const solo = onePayee(bars);
  const beyond = project.payeeCount > project.payees.length;
  const note = payeesNote(bars, project, payeeYear);
  return (
    <figure className="pj-flow">
      <div className="pj-flow-bars" aria-hidden="true">
        {available != null && (
          <Line name="使えたお金" sub="歳出予算現額" yen={available} width={w(available)}>
            <i style={{ flexGrow: 1, background: 'var(--k3)' }} {...tip('使えたお金', available, null)} />
          </Line>
        )}
        <Line name="使ったお金" sub={unreconciled ? '数字が合わない' : bars.rate != null ? `執行率 ${fmtRate(bars.rate)}` : '執行額'} yen={spent} width={w(spent + unspent)}>
          {/* 合わない年度の使ったお金は、しまで引き、使えたお金に対する割合を出さない */}
          {spent > 0 &&
            (unreconciled ? (
              <i className="pj-doubt" style={{ flexGrow: spent }} {...tip('使ったお金（シートの数字が合いません）', spent, null)} />
            ) : (
              <i style={{ flexGrow: spent, background: 'var(--k1)' }} {...tip('使ったお金', spent, available)} />
            ))}
          {unspent > 0 && <i className="pj-unspent" style={{ flexGrow: unspent }} {...tip('使わなかったお金', unspent, available)} />}
        </Line>
        {split && segs.length > 0 && (
          <Line name="支出先" sub={`府省から直接・使ったお金の${fmtShare(split.listed, spent)}`} yen={split.listed} width={w(segs.reduce((s, g) => s + g.amount, 0))}>
            {segs.map(s => (
              <i
                key={s.key}
                className={s.color < 0 ? 'pj-unlisted' : undefined}
                style={{ flexGrow: s.amount, background: s.color < 0 ? undefined : payeeColor(s.color) }}
                {...tip(segName(s, beyond), s.amount, split.base)}
              >
                {!solo && s.color > 0 && (s.amount / scale) * 100 >= NO_MIN && <span className="n">{s.color}</span>}
              </i>
            ))}
          </Line>
        )}
      </div>
      {(unspent > 0 || (segs.length > 0 && !solo)) && (
        <ul className="pj-flow-key" aria-hidden="true">
          {unspent > 0 && (
            <li>
              <i className="pj-key pj-unspent" />
              <span className="pj-flow-kn">使わなかったお金</span>
              <span className="pj-flow-ky">{fmtYen(unspent)}</span>
            </li>
          )}
          {!solo &&
            split &&
            segs.map(s => (
              <li key={s.key}>
                {s.color > 0 ? <span className="n pj-no">{s.color}</span> : <i className={s.color < 0 ? 'pj-key pj-unlisted' : 'pj-key'} style={s.color < 0 ? undefined : { background: payeeColor(0) }} />}
                <span className="pj-flow-kn">{segName(s, beyond)}</span>
                <span className="pj-flow-kv">{fmtShare(s.amount, split.base)}</span>
              </li>
            ))}
        </ul>
      )}
      {unreconciled && (
        <div className="pj-note is-doubt">
          <b>シートの数字が合いません</b>
          <P>{`使ったお金が、使えたお金より多く書かれています。記入のまちがいかもしれません。${payees.kind === 'unreconciled' ? '支出先ごとの割合は出していません。' : ''}`}</P>
          {sheet && (
            <Out className="lnk" href={sheet}>
              公式のシートで確かめる
            </Out>
          )}
        </div>
      )}
      {note && <P className="pj-note">{note}</P>}
      <MoneyTable bars={bars} beyond={beyond} />
    </figure>
  );
}

/** 3本の線と同じ中身の表（読み上げ用） */
function MoneyTable({ bars, beyond }: { bars: FlowBars; beyond: boolean }) {
  const { available, spent, unspent, rate, unreconciled, payees } = bars;
  const split = payees.kind === 'split' ? payees : null;
  // 割合の分母の名前。支出先の計が使ったお金をわずかに上回るときは、その計に対して出す
  const ofBase = split && split.base > spent ? '支出先の計の' : '使ったお金の';
  const rows: [string, string][] = [];
  if (available != null) rows.push(['使えたお金（歳出予算現額）', fmtYen(available)]);
  rows.push(['使ったお金（執行額）', `${fmtYen(spent)}${unreconciled ? '（使えたお金より多い記載で、シートの数字が合いません）' : rate != null ? `（執行率 ${fmtRate(rate)}）` : ''}`]);
  if (unspent > 0) rows.push(['使わなかったお金', fmtYen(unspent)]);
  if (split) rows.push(['支出先（府省から直接、一覧の計）', `${fmtYen(split.listed)}（使ったお金の${fmtShare(split.listed, spent)}）`]);
  for (const s of split?.segments ?? []) rows.push([`支出先：${segName(s, beyond)}`, `${fmtYen(s.amount)}（${ofBase}${fmtShare(s.amount, split?.base)}）`]);
  return (
    <div className="sr">
      <table>
        <caption>{`お金のゆくえ（${fyLabel(bars.year)}）`}</caption>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
