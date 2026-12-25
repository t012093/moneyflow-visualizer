/**
 * ページの終わりの「数字と情報の出どころ」と、情報源の波（ホームとお金の流れで、共通の終わりの前とあとに置く）。
 * 集めた日時・情報源の数・取れなかった数は、「このサイトについて」と同じまとめから（lib/about.ts の collectionStatus・groupLine）
 */
import { NAME_NOTE } from '../../content.ts';
import { useRunRecords } from '../../data/runs.ts';
import { collectionStatus, groupLine, JGRANTS_PORTAL } from '../../lib/about.ts';
import { citedSources, shortSourceName } from '../../lib/flowDetail.ts';
import { pieces } from '../../lib/format.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { SrcLinks } from '../Bits.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { P } from '../Kit.tsx';
import { Waves } from '../flow2/Waves.tsx';
import '../../styles/home.css';

const SHUGIIN = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';

/** 予算の資料の説明（「出典：財務省「…」（…）と「…」（…）。2026年4月7日に…」）を、出典の行と、そのあとの文に分ける */
const capRest = (cap: string): string => cap.slice(cap.indexOf('。') + 1);

function useRecords() {
  const { store, model } = useApp();
  return useRunRecords(model.data, () => store.retryFile('run'));
}

export function HomeFootBefore() {
  const { model } = useApp();
  const { today } = useUi();
  const records = useRecords();
  const status = collectionStatus(records.updates, records.datasets);
  const { fy, budget } = model;
  const cited = citedSources(fy.capRoot, budget.sources ?? []);
  const rest = capRest(fy.capRoot);
  const retryOf = { updates: records.updates.retry, datasets: records.datasets.retry };
  const lines = records.updates.report?.sources ?? [];
  const failed = lines.filter(s => !s.ok).length;
  return (
    <section className="hm-src home-fresh" aria-labelledby="homeSourcesH">
      <h2 id="homeSourcesH">数字と情報の出どころ</h2>
      <div>
        <h3>お金の流れ</h3>
        <p className="hm-src-l">
          <SrcLinks links={cited.map(s => ({ name: shortSourceName(s.name), url: s.url }))} />
        </p>
        {rest && <P>{rest}</P>}
      </div>
      <div>
        <h3>政策の動き・法案・補助金</h3>
        <P>府省や国会などの発表と、つぎの2つの一覧から、自動で集めています。</P>
        <p className="hm-src-l">
          <SrcLinks
            links={[
              { name: '衆議院「議案の一覧」', url: SHUGIIN },
              { name: 'Jグランツ', url: JGRANTS_PORTAL }
            ]}
          />
        </p>
        <ul className="hf-list" aria-label="データを集めた日時">
          {status.groups.map(g => (
            <li key={g.key}>
              <b>{g.label}</b>
              <span>
                <KeepDates text={groupLine(g, today)} />
              </span>
              {(g.state === 'failed' || g.state === 'absent') && retryOf[g.key] && (
                <button className="lnk" type="button" onClick={retryOf[g.key]}>
                  もう一度読み込む
                </button>
              )}
            </li>
          ))}
        </ul>
        {lines.length > 0 && <P className="hm-q">{`下の波は、動きと補助金の情報源です。線1本が1つ${failed ? `で、取れなかった${pieces(failed)}は点線です` : 'です'}。`}</P>}
        <a className="lnk" href={routeHref('about', 'about-sources')}>
          集め方と出どころ
        </a>
      </div>
      <div>
        <h3>使える制度</h3>
        <P>担当の府省などの公式ページで、人が確かめています。対象かどうかは、担当の窓口が決めます。申請は、本人が公式の窓口で行います。</P>
        <P className="hm-q">{`登録もログインもいりません。${NAME_NOTE}`}</P>
      </div>
    </section>
  );
}

export function HomeFootAfter() {
  const sources = useRecords().updates.report?.sources;
  return sources?.length ? <Waves sources={sources} /> : null;
}
