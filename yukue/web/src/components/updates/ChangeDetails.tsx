/**
 * 変わることの行を開いた中。上から、段階の線（どこまで進んだか）、何が変わる・だれに関係・いつから、行ごとの項目（たとえば・守らないと など）、
 * まだ決まっていないこと、法律の名前と番号、できること、公式のページ。どれも、記録があるものだけを出す
 */
import { Fragment, type ReactNode } from 'react';
import { hasPassed, sessionOf } from '../../../../shared/session.ts';
import { fileUnsure } from '../../data/fileState.ts';
import { billTrack, draftTrack, isLawMove, lawName, linkName, type StartView, type TrackStop } from '../../lib/changes.ts';
import { nextSentence } from '../../lib/matters.ts';
import { isStopped, safeLinks, updateStage } from '../../lib/updates.ts';
import { useApp } from '../../state/context.ts';
import type { Change, ChangeFact, Matter, SourceLink, UpdateItem } from '../../types.ts';
import { SrcLinks } from '../Bits.tsx';
import { FileNote } from '../FileNote.tsx';
import { Ja, P } from '../Kit.tsx';
import { StaleRecord } from '../StaleLine.tsx';
import { LINE_CLASS, lineClass, lineVars, Phrases, StageLine, type StepForm } from '../UpdateBits.tsx';
import { OpenPoints } from '../WatchBits.tsx';
import { Acts } from './Acts.tsx';

/** 段階の線の、それぞれの止まりの形（止まった所は、いま立っている所と同じ形） */
const FORM: Readonly<Record<TrackStop['state'], StepForm>> = { done: 'done', unrec: 'nr', now: 'now', stopped: 'now', next: '' };

/**
 * 止まりの日付。年の付いた日付（「2026年10月16日」。年が明けると、前の年の日付に付く）は、せまい列の1行に入らないので、
 * 「2026年」のあとで折る。月日の途中（「10月16｜日」）では折らない。ほかのことば（「話し合いの途中」）は、文節で
 */
function StopDay({ text }: { text: string }) {
  const [, year, rest] = /^(\d{4}年)(\d{1,2}月.*)$/.exec(text) ?? [];
  if (!year || !rest) return <Ja text={text} />;
  return (
    <>
      {[year, ...rest.split(/(?<=日に|・)/)].map((x, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          <span className="tk-nb">{x}</span>
        </Fragment>
      ))}
    </>
  );
}

/** 段階の線：止まりの名前と、その日付。電話の幅では、いつも縦に並べる */
function Track({ stops }: { stops: readonly TrackStop[] }) {
  return (
    <ol className={lineClass(Math.max(stops.length, 5), 'wn up-life')} style={lineVars(stops.length)} aria-label="どこまで進んだか">
      {stops.map((s, i) => (
        <li key={i} className={LINE_CLASS[FORM[s.state]]} aria-current={s.state === 'now' || s.state === 'stopped' ? 'step' : undefined}>
          <span className="tk-l">
            <Phrases text={s.name} />
          </span>
          {s.sub && (
            <span className={s.state === 'unrec' ? 'tk-d tk-unrec' : 'tk-d'}>
              <StopDay text={s.sub} />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** 文の長さのもの（「18歳になったあとの、最初の3月31日まで」）は、額のように1行で右に寄せず、名前の横か下に、折って出す */
const LONG_FACT = 20;
/** 名前と額の並び。額の「→」は、読み上げでは「から」。額は折らない。文は、文節の切れ目で折る（かっこ書きの途中で、行を終えない） */
function FactList({ list }: { list: NonNullable<ChangeFact['list']> }) {
  const long = list.some(x => x.v.length > LONG_FACT);
  const say = (v: string): ReactNode => (long ? <Ja text={v} /> : v);
  return (
    <ul className={long ? 'chg-mm is-text' : 'chg-mm'}>
      {list.map(x => {
        const [a, b] = x.v.split(' → ');
        return (
          <li key={x.name}>
            <span>
              <Ja text={x.name} />
            </span>
            <b>
              {say(a!)}
              {b !== undefined && (
                <>
                  <span className="sr">から</span>
                  <span aria-hidden="true"> → </span>
                  {say(b)}
                </>
              )}
            </b>
          </li>
        );
      })}
    </ul>
  );
}

/** 法律（案）の正式な名前と番号、公式のページ */
export function LawFoot({ m, u, links }: { m: Matter | null; u: UpdateItem | null; links: readonly SourceLink[] }) {
  const law = lawName(m, u);
  const passed = !!m && hasPassed(m);
  return (
    <>
      {law && (
        <P className="chg-law">
          {`${law.word}：${law.name}`}
          {law.no && `（${law.no}）`}
        </P>
      )}
      <p className="srcs chg-src">
        <SrcLinks links={safeLinks(links).map(l => ({ ...l, name: linkName(l.name, passed) }))} />
      </p>
    </>
  );
}

/** 段階の線。出来事から組み立てられないとき（議案の記録が届いていない法律も）は、動きの記録の段階（政策の動きの一覧の行と同じ線） */
export function ChangeTrack({ c, u, m, start, today }: { c: Change | null; u: UpdateItem | null; m: Matter | null; start: StartView | null; today: string }) {
  const { model } = useApp();
  const { sessions } = model.data.matters;
  const session = m && (sessions?.find(s => s.no === sessionOf(m, sessions)) ?? null);
  const stops = !m ? null : m.origin === 'bill' ? billTrack(m, c, start, today, session) : u && c && !isLawMove(u) ? draftTrack(m, u, c, start, today) : null;
  const st = !stops && u?.stage ? updateStage(u, m, fileUnsure(model.data, 'matters') !== null) : null;
  if (!stops && !st) return null;
  return (
    <div className="chg-track">
      {stops ? <Track stops={stops} /> : st && <StageLine steps={u!.stage!.steps} st={st} />}
      <StaleRecord of={(m ?? u)!} className="life-asof" />
      {/* 前の段階の日付は、案件のファイルから。遅いとき・読めなかったときは、ここで言う */}
      <FileNote keys={['matters']} />
    </div>
  );
}

/** 「食料品を買う、すべての人。」と「食料品を買う、すべての人です。」は、同じことを言っている */
const plainWho = (s: string | undefined): string => (s ?? '').trim().replace(/(?:です)?。?$/, '');

/** of は、行の名前（ボタンの読み上げの名前に使う）。seen は、開くまえの行に出ている「だれに」（同じことを、開いた中でくり返さない） */
export function ChangeDetails({ c, u, m, start, today, of, seen }: { c: Change; u: UpdateItem; m: Matter | null; start: StartView | null; today: string; of: string; seen?: string | undefined }) {
  const { model } = useApp();
  const passed = !!m && hasPassed(m);
  const qa = c.qa ?? u.qa;
  const rows: [string, ReactNode][] = [];
  const say = (k: string, text: string | undefined): void => {
    if (text?.trim()) rows.push([k, <Ja text={text} />]);
  };
  // 法律にならなかった案は、このあと変わらない
  say(isStopped(u, m) ? '案の中身' : '何が変わる', qa?.what);
  if (!seen || plainWho(qa?.who) !== plainWho(seen)) say('だれに関係', qa?.who);
  say('いつから', qa?.when);
  for (const f of c.more ?? []) {
    if (f.list) rows.push([f.k, <FactList list={f.list} />]);
    else say(f.k, f.v);
  }
  // まだ決まっていない案：次の節目が分かっていれば、そのこと。無ければ、未定の点
  if (m && !passed && m.next) say('この先', nextSentence(m, today, model.upById));
  else if (m && !passed && m.open?.length) rows.push(['まだ決まっていないこと', <OpenPoints m={m} />]);
  return (
    <>
      <ChangeTrack c={c} u={u} m={m} start={start} today={today} />
      {rows.length > 0 && (
        <dl className="k-dl">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <LawFoot m={m} u={u} links={u.links} />
      <Acts u={u} matterId={model.matterIdOf(u.id)} today={today} of={of} one={u.changes!.length > 1 ? c.name : undefined} />
    </>
  );
}
