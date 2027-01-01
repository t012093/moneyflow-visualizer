/**
 * 「政策の動き」の帯。答えは、これからいちばん近く始まる、暮らしに広くかかわる変わること（人が書いた1文。lib/changes.ts の leadOf）。
 * 無いときは、載せている法律の数。左に、このページの節へ移るメニュー（節のあるものだけ）と、動きの一覧。
 */
import { MOVES_LIST } from '../../content.ts';
import type { ChangesPage, Lead } from '../../lib/changes.ts';
import { useStackedOnScreen } from '../../lib/hooks.ts';
import { staleOf } from '../../lib/stale.ts';
import { useApp } from '../../state/context.ts';
import { routeHref, updatesArg } from '../../state/route.ts';
import { Band, Ja, Local, Num, P, type LocalItem } from '../Kit.tsx';
import { StaleLine } from '../StaleLine.tsx';
import { focusQuietly } from '../viewFocus.ts';
import { rowId } from './openRows.ts';

/** 節の id（styles/changes.css・browser-check が見る） */
export const SEC = { done: 'chg-done', gov: 'chg-gov', yet: 'chg-yet', say: 'chg-say', day: 'chg-day' } as const;

/** 大きな1文：「…は、」のあとの、数の入った所（「4月から1%です。」）は、ひとまとまりで次の行へ送る */
function Answer({ parts }: { parts: Lead['parts'] }) {
  const at = parts.findIndex(p => p.big);
  if (at < 0) return <Ja text={parts.map(p => p.t).join('')} />;
  const before = parts.slice(0, at).map(p => p.t).join('');
  const cut = before.lastIndexOf('、') + 1;
  return (
    <>
      <Ja text={before.slice(0, cut)} />
      <wbr />
      <span className="chg-hold">
        <Ja text={before.slice(cut)} />
        {parts.slice(at).map((p, i) => (p.big ? <span key={i} className="n">{p.t}</span> : p.t))}
      </span>
    </>
  );
}

export function ChangesBand({ page, today }: { page: ChangesPage; today: string }) {
  const { store, model } = useApp();
  const { lead, session } = page;
  const stacked = useStackedOnScreen();
  const local: LocalItem[] = [
    ...(page.laws.n ? [{ label: '決まったこと', short: '決定', n: page.laws.n, unit: '本', to: SEC.done }] : []),
    ...(page.drafts.n ? [{ label: '政府の案', n: page.drafts.n, to: SEC.gov }] : []),
    ...(page.undecided.n ? [{ label: '決まっていないこと', short: '未定', n: page.undecided.n, unit: '本', to: SEC.yet }] : []),
    ...(page.calls.n ? [{ label: '意見を出せること', short: '意見', n: page.calls.n, to: SEC.say }] : []),
    ...(page.main.length + page.days.length ? [{ label: 'そのほかの発表', short: '発表', to: SEC.day }] : []),
    { label: MOVES_LIST, short: '一覧', href: routeHref('updates', updatesArg()) }
  ];
  /** 答えの行を開いて見せる（動かすのは App.tsx の reveal。フォーカスは、その行の見出しへ） */
  const show = (l: Lead): void => {
    store.showChange(l.row.key);
    requestAnimationFrame(() => {
      const head = document.getElementById(rowId(l.row.key))?.querySelector<HTMLElement>('.chg-n :is(h3, h4)');
      if (head) focusQuietly(head);
    });
  };
  return (
    <Band
      title="政策の動き"
      local={<Local items={local} label="このページの中" />}
      answer={
        lead ? (
          <Answer parts={lead.parts} />
        ) : page.laws.n ? (
          <>
            載せている法律は、
            <wbr />
            <Num n={page.laws.n} after="本です。" />
          </>
        ) : (
          <>
            載せている動きは、
            <wbr />
            <Num n={model.visibleUpdates.length} after="件です。" />
          </>
        )
      }
      support={
        <>
          {lead && (
            <p className="k-sup">
              {lead.support.map((s, i) => (s.below && stacked ? null : s.strong ? <b key={i}><Ja text={s.t} /></b> : <Ja key={i} text={s.t} />))}
            </p>
          )}
          {session && <P className="k-sup">{session}</P>}
          {/* 意見の募集とそのほかの発表の古さは、その節で言う。ここで言うのは、法律と法案の記録も古いときだけ */}
          {staleOf(page.seen || model.data.updates.generatedAt, today) && <StaleLine {...(page.seen && { bills: page.seen })} />}
        </>
      }
      action={
        lead && (
          <button className="btn" type="button" onClick={() => show(lead)}>
            くわしく見る
          </button>
        )
      }
    />
  );
}
