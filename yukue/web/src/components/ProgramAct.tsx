/**
 * 制度の行の、いちばん右のボタン。制度をさがす・マイページ・ウォッチで、同じ制度には、いつも同じボタン（決まりは lib/prep.ts の progAct）。
 *   申請の準備をする／準備を続ける（塗り）、記録を見る・条件を確かめる・公式ページを開く・次の回を待つ（ふち）
 * data-act は、申請の準備から「戻る」でもどったときに、押したボタンへフォーカスを返すための目印（App.tsx の focusMark）
 */
import type { MatchLevel } from '../content.ts';
import { shortName } from '../lib/due.ts';
import { progAct, waitWords } from '../lib/prep.ts';
import { nearCondition, readCond } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import type { Program } from '../types.ts';
import { NewTab } from './Bits.tsx';
import { Ext, Ic } from './Icons.tsx';
import { isHttps } from '../lib/updates.ts';

export function ProgramAct({ p, lv, chosen }: { p: Program; lv?: MatchLevel | null; chosen?: boolean }) {
  const { store } = useApp();
  const st = useUi();
  const act = progAct(p, st.apps[p.id], st.today, { ...(lv ? { lv } : {}), ...(chosen ? { chosen } : {}) });
  // 読み上げでは、どの制度のボタンかも言う（同じことばのボタンが、行の数だけ並ぶので）
  const of = <span className="sr">：{shortName(p)}</span>;
  if (act.do === 'wait') return <WaitButton p={p} />;
  if (act.do === 'site')
    return isHttps(p.link.url) ? (
      <a className="btn btn-ghost" href={p.link.url} target="_blank" rel="noopener">
        {act.label}
        <Ext />
        {of}
        <NewTab />
      </a>
    ) : null;
  return (
    <button className={act.fill ? 'btn' : 'btn btn-ghost'} type="button" data-act={p.id} onClick={() => store.startApply(p.id)}>
      {act.label}
      {of}
    </button>
  );
}

/** 「次の回を待つ／待ち受け中」：受付が終わった制度の名前を、ウォッチの待ち受けに入れる（もう一度押すと外す） */
export function WaitButton({ p }: { p: Program }) {
  const { store } = useApp();
  const st = useUi();
  const cond = readCond(waitWords(p), st.pf);
  const on = nearCondition(st.watch.conds, cond);
  return (
    <button className="btn btn-ghost" type="button" aria-pressed={!!on} onClick={() => (on ? store.removeCondition(on.id) : store.addCondition(cond))}>
      {on && <Ic name="check" />}
      {on ? '待ち受け中' : '次の回を待つ'}
      <span className="sr">：{shortName(p)}</span>
    </button>
  );
}
