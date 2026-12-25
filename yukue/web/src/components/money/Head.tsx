/** お金の流れの、ページの頭：いまいる場所、項目の名前、大きな金額、説明、金額の見かたの切りかえ、図の線の数え方と出典 */
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { changeOf, laterOnItem, splitLead } from '../../lib/flowDetail.ts';
import { pageItem, pageTerm, type FlowPage } from '../../lib/flowPage.ts';
import { amountText, choOf, fmtCho, sharePct, totalOf } from '../../lib/format.ts';
import { amountBy, amountWords, figureWidth, UNITS } from '../../lib/money/amounts.ts';
import { folds, phrases } from '../../lib/phrase.ts';
import { changeWords, lineWords, shareWords, type LineCount } from '../../lib/money/words.ts';
import { fmtShare } from '../../lib/yen.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { Figure } from '../flow/River.tsx';
import { Ja } from '../Kit.tsx';
import { Say } from './Block.tsx';
import { Cite, DocList, UnitNote } from './Sources.tsx';

/** 項目のページのアドレス */
export const itemHref = (id: string): string => routeHref('flow', textArg(id));

/** 金額の見かた：大きな数字、図の金額、表の金額の列が変わる */
export function Units() {
  const { store } = useApp();
  const { unit } = useUi();
  return (
    <div className="mn-units" role="group" aria-label="金額の見かた">
      {UNITS.map(([v, text]) => (
        <button key={v} type="button" data-v={v} aria-pressed={unit === v} onClick={() => store.setUnit(v)}>
          {/* はじめの2字（「国民」「予算」）は、1行に入らない幅では見せない（flow.css） */}
          {v === 'cho' ? text : [<span key="p">{text.slice(0, 2)}</span>, text.slice(2)]}
        </button>
      ))}
    </div>
  );
}

/** いまいる場所：国の予算 〜 使いみち 〜 内訳 */
function Crumbs({ page }: { page: Exclude<FlowPage, { kind: 'whole' }> }) {
  const { fy, budget } = useApp().model;
  const up = [{ href: routeHref('flow'), text: `国の予算 ${fmtCho(totalOf(fy))}` }, ...(page.kind === 'item' ? [{ href: itemHref(page.use.id), text: `${page.use.name} ${amountText(page.use)}` }] : [])];
  return (
    <nav className="mn-crumbs" aria-label="いまいる場所">
      {up.map(x => (
        <Fragment key={x.href}>
          <a href={x.href}>{x.text}</a>
          <svg aria-hidden="true" width="26" height="12" viewBox="0 0 26 12">
            <path d="M1 8C5 8 6 3 10 3S15 8 19 8 22 6 25 5" />
          </svg>
        </Fragment>
      ))}
      <span aria-current="page">{pageItem(budget, page).name}</span>
    </nav>
  );
}

/** 図の説明：線の数え方、どの年のどの予算か、出典、見かたの説明。全体のページでは増減が何とのちがいか、項目のページではそのあとに決まったこと（補正予算） */
export function Caption({ lines, whole = false, children }: { lines: LineCount; whole?: boolean; children?: ReactNode }) {
  const { fy } = useApp().model;
  const { unit } = useUi();
  // 全体のページでは、すぐ下の「予算のいま」が言う
  const later = whole ? '' : laterOnItem(fy.lifeNote);
  return (
    <div className="mn-cap">
      <Say>{lineWords(lines).join('')}</Say>
      <p>
        <Ja text={`${fy.label}（${fy.west}）${fy.kind}　`} />
        {children}
      </p>
      {(unit !== 'cho' || whole) && (
        <p>
          <UnitNote unit={unit} />
        </p>
      )}
      {whole && (
        <p className="ja">
          名前の下の
          <wbr />
          <span className="nb">+ と − は、</span>
          <wbr />
          前年度の
          <wbr />
          当初予算との
          <wbr />
          ちがいです。
        </p>
      )}
      {later && <Say>{later}</Say>}
    </div>
  );
}

/** 項目のページの頭 */
export function ItemHead({ page, lines }: { page: Exclude<FlowPage, { kind: 'whole' }>; lines: LineCount }) {
  const { model } = useApp();
  const { unit } = useUi();
  const { budget, fmt, fy } = model;
  const item = pageItem(budget, page), term = pageTerm(budget, page), change = changeOf(budget, item), total = totalOf(fy);
  const big = amountBy(fmt, unit, item);
  // 使いみちが法律で決まっている財源（消費税）は、その決まりも言い、法律へのリンクを出典の行に付ける
  const rule = page.kind === 'src' ? page.source.rule : undefined;
  const law = budget.sources?.filter(s => s.id === rule?.src) ?? [];
  const desc = page.kind === 'use' ? splitLead(page.use.desc).lead : page.kind === 'item' ? page.item.desc : page.source.desc + (rule?.text ?? '');
  const words = shareWords({
    ...(unit === 'cho' ? {} : { amount: `金額は${amountWords(item.words)}` }),
    ...(page.kind === 'item' && choOf(page.use) > 0 ? { inUse: `${page.use.name}の中の${sharePct(item.cho / choOf(page.use))}` } : {}),
    whole: fmtShare(item.cho, total),
    perHead: fmt.pc(item.cho)
  });
  return (
    <div className="mn-head">
      <Crumbs page={page} />
      <h1 style={{ '--len': [...item.name].length, '--word': Math.max(...phrases(item.name, true).flatMap(folds).map(w => [...w].length)) } as CSSProperties}>
        <Ja text={item.name} title />
        {term && <small>{`（${term}）`}</small>}
      </h1>
      <p className="mn-big" role="status" style={{ '--fw': figureWidth(big.num), '--uw': [...((big.pre ?? '') + big.unit)].length } as CSSProperties}>
        <Figure a={big} />
      </p>
      <div className="mn-lead">
        {desc && <Say>{desc}</Say>}
        <Say className="mn-facts">{words + (change ? changeWords(change) : '')}</Say>
        <Units />
        <Caption lines={lines}>
          <Cite text={fy.srcDrill} />
          {law.length > 0 && (
            <>
              <Ja text="　使いみちの決まり：" />
              <DocList sources={law} />
            </>
          )}
        </Caption>
      </div>
    </div>
  );
}
