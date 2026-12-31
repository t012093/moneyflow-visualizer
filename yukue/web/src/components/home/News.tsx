/**
 * 新しい動き（lib/homeNews.ts）。はじめは5件（細い画面は4件）、押すと10件まで。その下に、追っている分野のいちばん新しい動きを1件ずつ。
 * 動きのまとめが届くまでは、代わりの動きも出さない（届いたときに、押せるものが入れかわらないように）
 */
import { useMemo, useRef } from 'react';
import { BRIEF_QUESTION } from '../../chat/screen.ts';
import { typeInfo } from '../../content.ts';
import { fileUnsure } from '../../data/fileState.ts';
import { fileStatus } from '../../data/load.ts';
import { callProgram } from '../../lib/callProgram.ts';
import { collectedText, dayText, jstDayOf } from '../../lib/dates.ts';
import { sentences } from '../../lib/flowDetail.ts';
import { briefHeading, briefQuestion } from '../../lib/home.ts';
import { homeNews, type NewsRow } from '../../lib/homeNews.ts';
import { aiTitle, callDetail, callState, pickByTheme, twinSeen, updateStage } from '../../lib/updates.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import type { ThemeId, UpdateItem } from '../../types.ts';
import { FileNote } from '../FileNote.tsx';
import { useColumn } from '../flow/useColumn.ts';
import { Turn, type TurnItem } from '../flow2/Turn.tsx';
import { Ja, P } from '../Kit.tsx';
import { AiAfter, KeepDates, StageMark } from '../UpdateBits.tsx';
import { focusAdded } from '../viewFocus.ts';
import { HomeHead, HomeText } from './HomeHead.tsx';
import { setHome, useHome } from './homeState.ts';

export function News() {
  const { store, chat, model } = useApp();
  const { today, watch } = useUi();
  const [ref, width] = useColumn<HTMLElement>();
  const list = useRef<HTMLDivElement>(null);
  const open = useHome().news;
  const { data } = model;
  const waiting = fileStatus(data, 'briefing').state === 'waiting';
  const { rows, sources } = useMemo(() => (waiting ? { rows: [], sources: 0 } : homeNews(data.briefing, model.updates, today)), [waiting, data.briefing, model.updates, today]);
  const first = width >= 1024 ? 5 : 4;
  const shown = open || rows.length <= first + 1 ? rows : rows.slice(0, first);
  const rest = rows.length - shown.length;
  const all = model.updates.filter(u => !u.noise).length;
  const at = collectedText(data.updates.generatedAt, today);
  const { later } = model;
  const till = later && jstDayOf(later.at);
  const items = shown.map((r): TurnItem => ({ id: r.update.id, date: r.update.date, name: <NewsName r={r} />, sub: <NewsSub u={r.update} today={today} /> }));
  const showAll = (): void => {
    setHome({ news: true });
    requestAnimationFrame(() => focusAdded(list.current?.querySelectorAll('ol > li')[shown.length], rest, false));
  };
  return (
    <section className="hm-news hm-sec" aria-labelledby="homeBriefH" ref={ref}>
      <HomeHead id="homeBriefH" title="新しい動き" className="is-top">
        <HomeText>
          {at && `府省や国会などの発表を、${at}に集めました。`}
          {at && till && `${later.what}は、${dayText(till, today)}までの分が入っています。`}
          {rows.length > 0 && `載せている${all.toLocaleString('ja-JP')}件から、${rows.length}件をえらびました。`}
        </HomeText>
      </HomeHead>
      <div ref={list} className={waiting ? 'hm-news-l is-wait' : 'hm-news-l'}>
        <Turn items={items} today={today} />
      </div>
      <div className="hm-news-b">
        <FileNote keys={['briefing']} />
        {!waiting && !rows.length && <p>載せている動きは、まだありません。</p>}
        {rest > 0 && (
          <button className="lnk" type="button" onClick={showAll}>
            {`ほかの${rest}件を見る`}
          </button>
        )}
        <p className="hm-links brief-foot">
          <a className="lnk" href={routeHref('updates')}>
            政策の動きをすべて見る
          </a>
          {rows.length > 0 && (
            <button className="lnk" type="button" onClick={() => void chat.ask(later ? BRIEF_QUESTION : briefQuestion(briefHeading(data.briefing?.date, today)))}>
              新しい動きについてAIに聞く
            </button>
          )}
          {sources > 0 && <span className="hm-q">{`府省などの公式ページ${sources}件をもとにしています。`}</span>}
        </p>
      </div>
      <Followed follow={watch.follow} today={today} onPick={() => store.showWatch('w-follow')} />
    </section>
  );
}

const NewsName = ({ r }: { r: NewsRow }) => (
  <a className="brief-item" href={routeHref('updates', textArg(r.update.id))}>
    <AiAfter text={r.text} ai={r.ai ? r.text : null} />
  </a>
);

function NewsSub({ u, today }: { u: UpdateItem; today: string }) {
  return (
    <>
      {u.summary && (
        <span className="hm-sum">
          <Ja text={sentences(u.summary)[0] ?? ''} />
        </span>
      )}
      <Meta u={u} today={today} />
    </>
  );
}

/** 段階（公募・意見募集は、きょうの状態と締切）と、種類・出したところ */
function Meta({ u, today }: { u: UpdateItem; today: string }) {
  const { model } = useApp();
  // 同じ件の知らせと読み合わせた状態（政策の動きの行と同じ：lib/updates.ts の twinSeen）
  const seen = twinSeen(u, model.upById).item;
  const st = updateStage(seen, model.matterOf(u.id), fileUnsure(model.data, 'matters') !== null);
  const call = st && callState(seen, today, callProgram(seen, model));
  return (
    <span className="hm-meta">
      {st && <StageMark st={st} call={call} />}
      {call && (
        <span>
          <KeepDates text={callDetail(call, today)} />
        </span>
      )}
      <span>
        <KeepDates text={[typeInfo(u.type).n, u.ministry, model.twinNo(u.id)].filter(Boolean).join('・')} />
      </span>
    </span>
  );
}

/* ---------- 追っている分野 ---------- */

function Followed({ follow, today, onPick }: { follow: readonly ThemeId[]; today: string; onPick: () => void }) {
  const { store, model } = useApp();
  const rows = useMemo(() => follow.map(t => ({ theme: t, update: pickByTheme(model.updates, t, 1, today)[0] ?? null })), [follow, model.updates, today]);
  return (
    <div className="hm-fol home-follow">
      <h3>追っている分野の動き</h3>
      {rows.length ? (
        <ul>
          {rows.map(({ theme, update }) => (
            <li key={theme}>
              <button className="lnk" type="button" onClick={() => store.showUpdates('all', theme)}>
                {model.themeName(theme)}
              </button>
              <div>
                {update ? (
                  <>
                    <a href={routeHref('updates', textArg(update.id))}>
                      <span className="hm-cl">
                        <AiAfter text={update.title} ai={aiTitle(update) ? update.title : null} />
                      </span>
                    </a>
                    <span className="hm-meta">
                      <span>{dayText(update.date, today)}</span>
                      <Meta u={update} today={today} />
                    </span>
                  </>
                ) : (
                  <span className="hm-q">いま載せている動きはありません。</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <P>分野をえらぶと、その分野の新しい動きを、ここに1件ずつ出します。</P>
      )}
      <button className="lnk" type="button" onClick={onPick}>
        {rows.length ? '分野をえらびなおす' : '分野をえらぶ'}
      </button>
    </div>
  );
}
