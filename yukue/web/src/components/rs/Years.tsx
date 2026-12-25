/** 予算と執行の推移：1つの年度に、使えたお金と使ったお金の2本の線（どの年度も同じ目盛り）。内訳の表は、たたんでおく */
import { fyLabel, fyWest } from '../../lib/dates.ts';
import { noSpentWord, rateOver, yearBars, type YearBar, type YearRow } from '../../lib/project.ts';
import { fmtRate, fmtYen } from '../../lib/yen.ts';
import { Fold, P, Section } from '../Kit.tsx';
import { Yen } from '../RsBits.tsx';
import { hideTip, showTip } from '../tip.ts';
import { Out } from './parts.tsx';

export function Years({ rows, sheetYear, sheet }: { rows: YearRow[]; sheetYear: number; sheet: string | null }) {
  const { bars, max } = yearBars(rows);
  if (!bars.length) return null;
  const doubt = bars.filter(b => b.doubt).map(b => fyLabel(b.year));
  // 合わない年度の使ったお金が目盛りをこえて、右はしで止めた年度があるときだけ、そう書く（ふつうは実際の長さで引いている）
  const capped = bars.some(b => b.capped);
  return (
    <Section
      id="pjYear"
      headId="pjYearH"
      title="予算と執行の推移"
      note={max > 0 && `線の右はしは ${fmtYen(max)}です。`}
      side={
        doubt.length > 0 && (
          <ul className="pj-legend">
            <li>
              <i className="pj-key pj-doubt" />
              {capped ? '数字が合わない年度（右はしで止めています）' : '数字が合わない年度'}
            </li>
          </ul>
        )
      }
    >
      {/* 金額は、どの年度も文字で書いてあるので、一覧として読む（線だけを読み上げから外す） */}
      <ul className="pj-years" aria-label="年度ごとの、使えたお金と使ったお金">
        {bars.map(b => (
          <Year key={b.year} b={b} none={noSpentWord(b.year, sheetYear)} />
        ))}
      </ul>
      <Fold label="内訳の表" className="pj-tbl">
        <YearTable rows={rows} doubt={doubt} sheet={sheet} />
      </Fold>
    </Section>
  );
}

/** none：使ったお金が書かれていないときのことば（まだなし・記録なし） */
function Year({ b, none }: { b: YearBar; none: string }) {
  const year = fyLabel(b.year);
  const rate = b.doubt ? '（シートの数字が合いません）' : b.rate != null ? `（執行率 ${fmtRate(b.rate)}）` : '';
  return (
    <li className="pj-yr">
      <p className="pj-yr-l">{year}</p>
      <div className="pj-yr-b">
        <span>使えたお金</span>
        <span className="pj-yr-t" aria-hidden="true">
          <i style={{ width: `${b.availPct}%`, background: 'var(--k3)' }} onPointerMove={e => showTip(e, fmtYen(b.available), `${year} 使えたお金`)} onPointerLeave={hideTip} />
        </span>
        <Yen yen={b.available} />
        <span>使ったお金</span>
        <span className="pj-yr-t" aria-hidden="true">
          <i
            className={b.doubt ? 'pj-doubt' : undefined}
            style={{ width: `${b.spentPct}%`, background: b.doubt ? undefined : 'var(--k1)' }}
            onPointerMove={e => showTip(e, b.spent != null ? fmtYen(b.spent) : none, `${year} 使ったお金${rate}`)}
            onPointerLeave={hideTip}
          />
        </span>
        {b.spent != null ? <Yen yen={b.spent} /> : <span className="pj-yet">{none}</span>}
        {b.doubt && <span className="sr">シートの数字が合いません</span>}
      </div>
    </li>
  );
}

/** 年度ごとの表。図と同じ3つ（使えたお金・使ったお金・執行率）を先に、内訳の列は右に続く（せまい画面では横にずらして見る） */
function YearTable({ rows, doubt, sheet }: { rows: YearRow[]; doubt: readonly string[]; sheet: string | null }) {
  return (
    <>
      <P className="pj-tbl-cue">右へずらすと、当初予算・補正・繰越しなどの内訳も見られます。</P>
      <div className="tbl-wrap" role="group" aria-label="年度ごとの内訳の表" tabIndex={0}>
        <table className="tbl">
          <thead>
            <tr>
              {['年度', '使えたお金', '使ったお金', '執行率', '当初予算', '補正予算', '前年度から繰越し', '予備費など', '翌年度の要求'].map(h => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.year}>
                <th scope="row">
                  {fyLabel(r.year)}
                  <small>{fyWest(r.year)}</small>
                </th>
                <td>{fmtYen(r.available)}</td>
                <td>{fmtYen(r.spent)}</td>
                <td>{rateOver(r.rate) ? <b>合わない</b> : fmtRate(r.rate)}</td>
                <td>{fmtYen(r.initial)}</td>
                <td>{fmtYen(r.supplementary)}</td>
                <td>{fmtYen(r.carried)}</td>
                <td>{fmtYen(r.reserve)}</td>
                <td>{fmtYen(r.request)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {doubt.length > 0 && (
        <p className="pj-more-note">
          <span>{`「合わない」の年度（${doubt.join('・')}）は、使ったお金が使えたお金より多く書かれていて、シートの数字が合いません。`}</span>
          {sheet && (
            <Out className="lnk" href={sheet}>
              公式のシートで確かめる
            </Out>
          )}
        </p>
      )}
    </>
  );
}
