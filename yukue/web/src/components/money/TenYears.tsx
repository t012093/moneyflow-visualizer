/** 年ごとの当初予算：線の重なりの図と、その出典、年度ごとの金額の表（たたむ） */
import { useMemo } from 'react';
import { trendPoints } from '../../lib/flowDetail.ts';
import { yearWords } from '../../lib/money/words.ts';

import { fyLabel } from '../../lib/dates.ts';
import { useApp } from '../../state/context.ts';
import { Years, yearsUnit } from '../flow/Years.tsx';
import { Fold, P } from '../Kit.tsx';
import { Block } from './Block.tsx';
import { Cite } from './Sources.tsx';

interface TenYearsProps {
  /** 項目の名前（「社会保障」「国の予算」） */
  name: string;
  /** 年度ごとの金額（兆円）。無い項目では、このまとまりごと出さない */
  trend: readonly number[] | null;
  /** 青い線のこと（「そのほかの使いみち」）。無ければ、この項目だけを描く（全体のページ） */
  others?: string;
  /** 説明の文のつづき（長い説明の、頭に入らなかった分） */
  rest?: string;
}

export function TenYears({ name, trend, others, rest }: TenYearsProps) {
  const { fy } = useApp().model;
  const whole = others ? fy.trend : undefined;
  const years = useMemo(() => fy.years.map(fyLabel), [fy.years]);
  const unit = useMemo(() => (trend ? yearsUnit(trend, whole ?? null) : 0), [trend, whole]);
  if (!trend) return null;
  return (
    <Block id="fl-years" title={`${name}の${trend.length}年`} note={yearWords({ name, unit, whole: !!whole, others: others ?? '' })}>
      <Years years={years} values={trend} name={name} {...(whole ? { whole, wholeName: '予算の全体' } : { now: 'ink' as const })} />
      <div className="mn-in mn-after">
        <p className="mn-cite">
          <Cite text={fy.srcShort} />
        </p>
        {rest && <P className="mn-text">{rest}</P>}
        <Fold label="年度ごとの金額">
          <table className="tbl mn-years">
            <thead>
              <tr>
                <th scope="col">年度</th>
                <th scope="col">金額（当初予算）</th>
              </tr>
            </thead>
            <tbody>
              {trendPoints(trend, fy.years, '兆円').map((p, i) => (
                <tr key={i}>
                  <th scope="row">{p.full}</th>
                  <td>{p.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Fold>
      </div>
    </Block>
  );
}
