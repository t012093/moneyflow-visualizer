/**
 * マイページ：アカウントはない。設定・ウォッチ・申請の準備の記録は、このブラウザーの中（localStorage）にだけある。
 * 上から：帯（いまの答えと、次にすること。lib/me.ts の meHead）、準備している申請、提出した申請、あなたの設定、記録の保存、情報の扱い。
 * まだ何も無い人には、設定を先に出す（立場をえらぶことが、次にすることなので）。
 * #me/<項目>（「設定で答える」から来たとき）は、その項目まで動かしてフォーカスを移す。#me/settings は、設定の欄を開く。
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Band, Local, Num, P, type LocalItem } from '../components/Kit.tsx';
import { InfoSection } from '../components/me/InfoSection.tsx';
import { DoneApps, LiveApps } from '../components/me/MyApps.tsx';
import { goKind, MySettings } from '../components/me/MySettings.tsx';
import { SaveSection } from '../components/me/SaveSection.tsx';
import { StaleLine } from '../components/StaleLine.tsx';
import { unsavedNames, useSaveFile } from '../components/Unsaved.tsx';
import { fitAnswer, fitList, groupPrograms } from '../lib/find.ts';
import { shortName } from '../lib/due.ts';
import { matchPrograms } from '../lib/match.ts';
import { aheadOf, meHead, myApps, type HeadAct, type Line } from '../lib/me.ts';
import { deadlineTiles } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import '../styles/me.css';

function SupLine({ line }: { line: Line }) {
  const strong = line.strong && <b className="nb">{line.strong}</b>;
  if (!line.short)
    return (
      <P className="k-sup">
        {line.before}
        {strong}
        {line.after}
      </P>
    );
  return (
    <>
      <P className="k-sup k-long">
        {line.before}
        {strong}
        {line.after}
      </P>
      <P className="k-sup me-short">
        {line.short.before}
        {strong}
        {line.short.after}
      </P>
    </>
  );
}

/** 帯の、いちばんのボタン */
function HeadButton({ act }: { act: HeadAct }) {
  const { store } = useApp();
  if (act.do === 'find')
    return (
      <a className="btn" href={routeHref('find')}>
        {act.label}
      </a>
    );
  const go = act.do === 'apply' ? () => store.startApply(act.entry.p.id) : act.do === 'match' ? () => store.setFindMode('match') : goKind;
  return (
    <button className="btn" type="button" onClick={go}>
      {act.label}
      {act.do === 'apply' && <span className="sr">：{shortName(act.entry.p)}</span>}
    </button>
  );
}

export function MeView() {
  const { model } = useApp();
  const st = useUi();
  const { today, pf } = st;
  const { save, msg } = useSaveFile();
  /** 記録を丸ごと入れかえた・消した回数（「やめる」のあとの「もどす」を片づけるため、一覧を作り直す） */
  const [reset, setReset] = useState(0);
  const apps = useMemo(() => myApps(model.programs, st.apps, today), [model.programs, st.apps, today]);
  const groups = useMemo(() => groupPrograms(matchPrograms(model.programs, pf), today), [model.programs, pf, today]);
  const tiles = useMemo(() => deadlineTiles(st.watch, model.watchIndex, today), [st.watch, model.watchIndex, today]);
  const head = meHead({ apps, tiles, kind: pf.kind, fit: fitAnswer(groups), listed: fitList(groups).length > 0, programs: model.programs.length, today });
  // 並びは、開いたときに決める（立場をえらんだとたんに、節が入れかわらないように）
  const [settingsFirst] = useState(!pf.kind && !apps.live.length && !apps.done.length);

  const local: LocalItem[] = [
    { label: '準備している申請', short: '準備中', to: 'me-apps', ...(apps.live.length ? { n: apps.live.length } : {}) },
    ...(apps.done.length ? [{ label: '提出した申請', short: '提出ずみ', to: 'me-done', n: apps.done.length }] : []),
    { label: 'あなたの設定', short: '設定', to: 'me-settings' },
    { label: '記録の保存', short: '保存', to: 'me-keep' }
  ];
  const parts: [string, ReactNode][] = [
    ['apps', <LiveApps key={reset} />],
    ['done', <DoneApps list={apps.done} />],
    ['settings', <MySettings groups={groups} />]
  ];
  if (settingsFirst) parts.unshift(parts.pop()!);

  const off = st.unsaved.length > 0;
  return (
    <section className="view" id="v-me" data-view="me">
      <Band
        title="マイページ"
        local={<Local items={local} label="このページの中" />}
        answer={
          head.answer.n === undefined ? (
            head.answer.before
          ) : (
            <>
              {head.answer.before}
              <Num n={head.answer.n} after={head.answer.after ?? ''} />
            </>
          )
        }
        support={
          <>
            {off && <P className="k-sup">{`いまは、このブラウザーに保存できていません（${unsavedNames(st.unsaved)}）。`}</P>}
            {head.lines.slice(0, off ? 1 : 2).map(l => (
              <SupLine key={l.before} line={l} />
            ))}
            <StaleLine />
            <p className="k-sup me-saved" role="status">
              {msg}
            </p>
          </>
        }
        action={
          <>
            <HeadButton act={head.act} />
            {off ? (
              <button className="lnk" type="button" onClick={save}>
                ファイルに保存
              </button>
            ) : aheadOf(tiles).length > 0 ? (
              <a className="lnk" href={routeHref('watch')}>
                ウォッチを見る
              </a>
            ) : (
              head.act.do === 'kind' && (
                <a className="lnk" href={routeHref('find')}>
                  制度をさがす
                </a>
              )
            )}
          </>
        }
      />
      {parts.map(([k, part]) => (
        <Fragment key={k}>{part}</Fragment>
      ))}
      <SaveSection onReset={() => setReset(n => n + 1)} />
      <InfoSection />
    </section>
  );
}
