/**
 * さがした結果の1行。どの画面の行とも同じ並びで、行のどこを押しても、その1件が開く（ボタンは置かない）：
 *   左     … いつまで（制度と補助金、受け付けている公募）、または段階と日付（法案など）、更新の日。金額の種類には無い
 *   まん中 … 題（さがしたことばに印）、状態・府省など、題に無いことばが当たった所
 *   右     … 金額。下の区切りの上の線は、締切までの日数か、出ている行の中での額の長さ
 */
import type { ReactNode } from 'react';
import type { MarkQuery } from '../../lib/search/engine.ts';
import { aiExcerpt, hitCall, hitContext, markedParts, rowAmount, rowDate, rowDue, yenLine } from '../../lib/search/view.ts';
import type { DueView } from '../../lib/due.ts';
import type { SearchHit } from '../../lib/search/types.ts';
import { NewTab } from '../Bits.tsx';
import { Ext } from '../Icons.tsx';
import { DayInColumn, Ja, Num, Row } from '../Kit.tsx';
import { AiTag, StageMark } from '../UpdateBits.tsx';

/** くらべる金額のある種類（日付は無い） */
const YEN_KINDS: ReadonlySet<SearchHit['kind']> = new Set(['budget', 'projects', 'payees']);

export function HitRow({ hit, query, today, maxYen }: { hit: SearchHit; query: MarkQuery; today: string; maxYen: number }) {
  const yen = rowAmount(hit);
  const due = rowDue(hit, today);
  const money = YEN_KINDS.has(hit.kind);
  const ext = hit.external ? { target: '_blank', rel: 'noopener' } : {};
  return (
    <Row
      go
      className="sx-row"
      wide={!money && hit.kind !== 'programs'}
      soon={!!due?.soon}
      line={yen ? yenLine(hit.yen, maxYen) : hit.kind === 'programs' ? due?.line : undefined}
      when={money ? undefined : <HitWhen hit={hit} due={due} today={today} />}
      name={
        // 札はリンクの中に：リンクの名前を聞くだけでも、AIが書いた題だと分かる
        <a className="k-go" href={hit.href} {...ext}>
          <span className="sx-t">
            <Marked text={hit.title} query={query} title tail={hit.external && <Ext />} />
          </span>
          {hit.external && <NewTab />}
          {hit.ai && <AiTag />}
        </a>
      }
      amount={
        yen ? (
          // 「事業と支出先」の行と同じ形：数は細く、けたがそろうように右よせ
          <span className="sx-yen">
            <span className="n">{yen.num}</span>
            <small>{yen.unit}</small>
          </span>
        ) : (
          hit.amt || undefined
        )
      }
      noAmount={hit.noYen ?? (hit.amt === '' ? '上限額の記載なし' : null)}
      mid={<HitText hit={hit} due={due} query={query} today={today} />}
    />
  );
}

/** あと何日か、段階（受け付けている公募は、きょうの状態）、日付 */
function HitWhen({ hit, due, today }: { hit: SearchHit; due: DueView | null; today: string }) {
  const date = rowDate(hit, today);
  const word = due?.word ?? (!due && hit.kind === 'programs' ? hit.badge?.text : undefined);
  return (
    <div className="k-when sx-when">
      {word ? (
        <p className="k-days is-word">{word}</p>
      ) : due?.day ? (
        <p className="k-days is-word is-day">
          <DayInColumn text={due.day} />
        </p>
      ) : (
        due?.n !== undefined && (
          <p className="k-days">
            <Num n={due.n} before="あと" after="日" />
          </p>
        )
      )}
      {due && <Until date={due.date} rest={due.rest} />}
      {hit.stage && (
        <p className="sx-stage">
          <StageMark st={hit.stage} call={hitCall(hit, today)} />
        </p>
      )}
      {date && !due && (
        <p className="k-date sx-date">
          <time dateTime={hit.date}>
            <DayInColumn text={date.day} />
          </time>
          {date.label && <span className="nb">{date.label}</span>}
        </p>
      )}
    </div>
  );
}

/** 締切の日付と、そのあとのことば（「17時まで」「審査あり」）。折ってよいのは「2027年」のあとと時刻の前だけ（「まで」だけの行を作らない） */
function Until({ date, rest }: { date?: string | undefined; rest?: string | undefined }) {
  if (!date) return rest ? <p className="k-date"><Ja text={rest} /></p> : null;
  const [, year = '', day = date] = /^(\d{4}年)?(.+)$/.exec(date) ?? [];
  return (
    <p className="k-date">
      {year && <b className="nb">{year}</b>}
      <wbr />
      <span className="nb">
        <b>{day}</b>
        {rest === 'まで' && rest}
      </span>
      {rest && rest !== 'まで' && (
        <>
          <wbr />
          <span className="nb">{rest}</span>
        </>
      )}
    </p>
  );
}

/** 題の下：制度の状態や動きの種類・府省・地域など（1行）と、題に無いことばが当たった所の前後 */
function HitText({ hit, due, query, today }: { hit: SearchHit; due: DueView | null; query: MarkQuery; today: string }) {
  const context = hitContext(hit, today);
  // 左に大きく出したことば（「通年」「受付終了」）は、くり返さない
  const date = due && hit.kind !== 'programs' ? rowDate(hit, today) : null;
  const state = hit.badge && (hit.kind !== 'programs' || (due && due.word !== hit.badge.text)) ? hit.badge.text : '';
  return (
    <>
      {(state || context || date) && (
        <p className="k-sub sx-c">
          {state && (hit.badge?.tone ? <b>{state}</b> : <span>{state}</span>)}
          {context && (
            <span>
              <Ja text={context} />
            </span>
          )}
          {/* 左に締切を出した公募は、発表の日をここに */}
          {date && (
            <span className="sx-date">
              <time dateTime={hit.date}>
                <Ja text={date.day} />
              </time>
              {date.label ? ` ${date.label}` : 'に発表'}
            </span>
          )}
        </p>
      )}
      {hit.excerpt && (
        <p className="sx-x">
          <Marked text={hit.excerpt} query={query} />
          {aiExcerpt(hit) && <AiTag link />}
        </p>
      )}
    </>
  );
}

/** さがしたことばに当たった所に印（<mark>）を付け、文節の切れ目に折れ目を置いた文。tail は、終わりの字と離さずに続けるもの（外のサイトの矢印） */
function Marked({ text, query, title = false, tail }: { text: string; query: MarkQuery; title?: boolean; tail?: ReactNode }) {
  const parts = markedParts(text, query, title);
  return parts.map((p, i) => {
    const last = i === parts.length - 1;
    const inner = p.pieces.map((t, k) => [k > 0 && <wbr key={k} />, last && k === p.pieces.length - 1 ? <Tail key="t" text={t} tail={tail} /> : t]);
    return [p.brk && <wbr key={`b${i}`} />, p.hit ? <mark key={i}>{inner}</mark> : <span key={i}>{inner}</span>];
  });
}

/** 終わりの2字と、そのあとに続けるものを、離さない（長い社名の終わりの1字や、矢印だけが、次の行に残らないように） */
function Tail({ text, tail }: { text: string; tail: ReactNode }) {
  const at = Math.max(0, text.length - 2);
  return (
    <>
      {text.slice(0, at)}
      <span className="nb">
        {text.slice(at)}
        {tail}
      </span>
    </>
  );
}
