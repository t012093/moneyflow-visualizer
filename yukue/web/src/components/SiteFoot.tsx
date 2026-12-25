/**
 * ページの終わり。どの画面にも同じもの：上のメニューに無い画面へのリンク、いつ集めた内容か、だれが決めるか、名前が仮であること。
 * ホームでは、この前に「数字と情報の出どころ」、このあとに波を置く（before・after。文は、出どころの節が同じことを言うので出さない）
 */
import type { ReactNode } from 'react';
import { NAV_FOOT, type ViewId } from '../content.ts';
import { collectedText, dateTimeText } from '../lib/dates.ts';
import { navCurrent } from '../lib/nav.ts';
import { staleOf } from '../lib/stale.ts';
import { routeHref } from '../state/route.ts';
import { KeepDates } from './KeepDates.tsx';

interface Props {
  view: ViewId;
  /** 動きと補助金を集めた日時（ISO。データを読み込む前は無し）と、きょう。制度は、1つずつ公式ページで確かめた日が別にある（くわしくに出る） */
  collectedAt?: string | null | undefined;
  today?: string | undefined;
  before?: ReactNode;
  after?: ReactNode;
}

export function SiteFoot({ view, collectedAt, today, before, after }: Props) {
  // 集めてから1週間を過ぎたら、何日前かも（lib/stale.ts）
  const at = today ? (staleOf(collectedAt, today) ? collectedText : dateTimeText)(collectedAt, today) : null;
  return (
    <footer className="foot">
      {before}
      <div className="foot-in">
        <nav className="foot-go" aria-label="ページの終わりのメニュー">
          {NAV_FOOT.map(n => (
            <a key={n.view} href={routeHref(n.view)} aria-current={navCurrent(view, n.view)}>
              {n.label}
            </a>
          ))}
        </nav>
        {!before && (
          <p className="foot-p">
            {at && (
              <span className="sn">
                <KeepDates text={`動きと補助金は、${at}に集めたものです。`} />
              </span>
            )}
            <span className="sn">対象かどうかは、担当の窓口が決めます。</span>
            <span className="sn">「ゆくえ」は仮の名前です。</span>
          </p>
        )}
      </div>
      {after}
    </footer>
  );
}
