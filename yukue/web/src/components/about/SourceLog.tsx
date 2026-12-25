/**
 * 情報源ごとの、いちばん新しい収集の記録（たたんだ表）。広い幅では表、せまい幅では1つずつ縦に並べる（styles/about.css。
 * data-label は、せまい幅で値の前に出す見出し）。結果はことばで言う（集められました・集められませんでした・定例の発表だけ・手で更新）
 */
import type { ReactNode } from 'react';
import { FETCH_KIND } from '../../content.ts';
import { failReason, failStreak, manualText, ROUTINE_ONLY_DAYS, sourceName, sourcePage, sourceState } from '../../lib/about.ts';
import { collectedParts, collectedText } from '../../lib/dates.ts';
import { useUi } from '../../state/context.ts';
import type { SourceStatus } from '../../types.ts';
import { NewTab } from '../Bits.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Ja, P } from '../Kit.tsx';
import { LOG_LABEL } from './words.ts';

export const LOG_ID = 'about-log';
const count = (n: number): string => n.toLocaleString('ja-JP');

export interface LogRow {
  s: SourceStatus;
  /** 掲載中の数と、その下に添えることば */
  listed: string;
  more: readonly string[];
  /** 定例の発表しか届いていない情報源（lib/about.ts の routineOnlyIds） */
  routine: boolean;
}

/** 日時を、まとまりごとに：折り返すのは、日付・時刻・「（7日前）に確認」のあいだだけ */
function Checked({ iso }: { iso: string | null | undefined }) {
  const { today } = useUi();
  const at = collectedParts(iso, today);
  if (!at) return null;
  return (
    <span className="ab-sub">
      {[...at.day.split(/(?<=^\d{4}年)/), at.time, `${at.age ? `（${at.age}）` : ''}に確認`].map((w, i) => (
        <span key={i} className="ab-pc">
          {w}
        </span>
      ))}
    </span>
  );
}

function Result({ s, state }: { s: SourceStatus; state: ReturnType<typeof sourceState> }) {
  const { today } = useUi();
  // 手で取り込むものは、集められた・られなかったの代わりに、最後に取り込んだ日
  if (state === 'manual') return <KeepDates text={manualText(s, today)} />;
  if (state === 'routine')
    return (
      <>
        <b>定例の発表だけ</b>
        <span className="ab-sub">{`直近${ROUTINE_ONLY_DAYS}日の発表は、どれも会見・人事などの定例のものです`}</span>
      </>
    );
  if (s.ok) return <>集められました</>;
  const lastOk = collectedText(s.lastOk, today);
  const streak = failStreak(s);
  return (
    <>
      <b className="st fail">集められませんでした</b>
      <span className="ab-sub">{failReason(s)}</span>
      {streak && <span className="ab-sub">{streak}</span>}
      {lastOk && <span className="ab-sub"><KeepDates text={`最後に集められたのは ${lastOk}`} /></span>}
    </>
  );
}

const cell = (label: string, body: ReactNode, className?: string) => (
  <td data-label={label} className={className}>
    <div>{body}</div>
  </td>
);

function SourceRow({ s, listed, more, routine }: LogRow) {
  const state = sourceState(s, routine);
  const page = sourcePage(s);
  return (
    <tr data-state={state}>
      <th scope="row">
        {page ? (
          <a className="lnk" href={page} target="_blank" rel="noopener">
            <Ja text={sourceName(s)} title />
            <NewTab />
          </a>
        ) : (
          <Ja text={sourceName(s)} title />
        )}
      </th>
      {cell('集め方', FETCH_KIND[s.kind])}
      {cell('結果', <Result s={s} state={state} />)}
      {cell(
        '掲載中',
        <>
          {listed}
          {more.map(m => (
            <span key={m} className="ab-sub">
              <Ja text={m} />
            </span>
          ))}
        </>
      )}
      {cell(
        '直近の確認',
        <>
          {!s.ok ? '―' : s.unchanged ? '変化なし' : `取得 ${count(s.fetched)}件 ・ 新着 ${count(s.added)}件`}
          <Checked iso={s.checkedAt} />
        </>
      )}
    </tr>
  );
}

/** 表。いつでも同じ見出しの1行（summary）の下に、たたんで出す */
export function SourceLog({ rows, n }: { rows: readonly LogRow[]; n: number }) {
  return (
    <details className="k-det ab-log" id={LOG_ID}>
      <summary>{`${LOG_LABEL}（${count(n)}）`}</summary>
      <table className="ab-tbl">
        <thead>
          <tr>
            {['情報源', '集め方', '結果', '掲載中', '直近の確認'].map(h => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <SourceRow key={r.s.id} {...r} />
          ))}
        </tbody>
      </table>
      <P className="k-hint">表は、情報源ごとの、いちばん新しい記録です。前回から中身が変わっていないときは「変化なし」と表示します。</P>
    </details>
  );
}
