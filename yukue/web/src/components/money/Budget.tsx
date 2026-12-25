/** 予算のいま：どの段階まで来たか（線）と、いちばん新しい知らせ。のこりの文と出典は、1つのボタンでたたむ */
import { spokenDay } from '../../lib/dates.ts';
import { citedSources, lifeLine, lifeSources } from '../../lib/flowDetail.ts';
import { budgetLife } from '../../lib/money/life.ts';
import { useApp, useUi } from '../../state/context.ts';
import { Fold, P } from '../Kit.tsx';
import { LINE_CLASS, lineClass, lineVars } from '../UpdateBits.tsx';
import { Block } from './Block.tsx';
import { Cite, DocList } from './Sources.tsx';

export function BudgetNow() {
  const { fy, budget } = useApp().model;
  const { today } = useUi();
  const { steps, ended } = budgetLife(budget.life, fy, today);
  if (!steps.length) return null;
  const { lead, rest } = lifeLine(fy.lifeNote), sources = lifeSources(budget), title = `${fy.label}予算のいま`;
  const cited = sources.length > 0 || citedSources(fy.srcChip, budget.sources ?? []).length > 0;
  return (
    <Block id="fl-now" title={title} note={lead + ended}>
      <div className="mn-in">
        <ol className={lineClass(steps.length, 'mn-life')} style={lineVars(steps.length)} aria-label={`${title}の段階`}>
          {steps.map(s => (
            <li key={s.k} className={s.s ? LINE_CLASS[s.s] : undefined} aria-current={s.s === 'now' ? 'step' : undefined}>
              <span className="tk-l">{s.k}</span>
              {/* 「2025.08」は小数に聞こえるので、読み上げは「2025年8月」 */}
              <span className="tk-d" aria-hidden="true">{s.d}</span>
              <span className="sr">{`、${spokenDay(s.d, today)}`}</span>
            </li>
          ))}
        </ol>
        {(rest || cited) && (
          <Fold label={rest ? '続きと出典' : '出典'}>
            {rest && <P>{rest}</P>}
            <p>
              出典：
              {sources.length ? <DocList sources={sources} /> : <Cite text={fy.srcChip} />}
            </p>
          </Fold>
        )}
      </div>
    </Block>
  );
}
