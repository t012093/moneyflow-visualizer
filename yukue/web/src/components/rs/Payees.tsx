/** 1つの事業の支出先：府省から直接と、その先（再委託など）に分けて、法人ごとの行に。行のつづきに、契約の中身 */
import { useId, useState } from 'react';
import { fyLabel } from '../../lib/dates.ts';
import { colorByKey, directTotal, endsAtDirect, exceedsSpent, groupPayees, methodsOf, mixedNames, onePayee, otherName, payeeLabel, payeeListKind, payeeScale, rateOver, type FlowBars, type PayeeGroup, type YearRow } from '../../lib/project.ts';
import { barPct, count } from '../../lib/projects.ts';
import { tidyText } from '../../lib/text.ts';
import { fmtShare, fmtYen } from '../../lib/yen.ts';
import { routeHref } from '../../state/route.ts';
import type { RsPayee, RsProject } from '../../types.ts';
import { Go, Ja, MoreArea, MoreButton, P, Row, Rows, Section } from '../Kit.tsx';
import { Bar, Yen, payeeColor } from '../RsBits.tsx';
import { Out } from './parts.tsx';

interface PayeesProps {
  project: RsProject;
  rows: YearRow[];
  bars: FlowBars | null;
  payeeYear: number;
  sheet: string | null;
}

export function Payees({ project: p, rows, bars, payeeYear, sheet }: PayeesProps) {
  const { direct, further } = groupPayees(p.payees);
  const kind = payeeListKind(p.payees, rows, payeeYear);
  // 支出先の年度の執行額がある事業だけ、その年度の支払いとして、使ったお金に対する割合を出す。
  // その年度のシートの数字が合わない（執行率100%超）ときは、まちがっているかもしれない執行額にくらべない（割合も「使ったお金より大きい」の印も出さない）
  const row = kind === 'year' ? rows.find(r => r.year === payeeYear) : undefined;
  const unreconciled = rateOver(row?.rate);
  const spent = row && !unreconciled ? row.spent : null;
  const { base, max } = payeeScale([...direct, ...further].map(g => g.amount), directTotal(direct), row?.spent ?? null, unreconciled);
  const more = Math.max(0, p.payeeCount - p.payees.length);
  // 数は、下に並ぶ行の数（同じ支出先への分は1行）。シートの記載の数とちがうときは、そう言う
  const entries = p.payees.length;
  const n = direct.length + further.length;
  // 線の意味：その年度に使ったお金の全部とくらべるか、いちばん大きい支払いとくらべるか（目盛りは payeeScale と同じ）
  const line = kind === 'names-only' || !(max > 0) ? '' : spent != null && spent >= max ? `線の右はしは、使ったお金の全部（${fmtYen(spent)}）です。` : n > 1 ? '線は、いちばん大きい支払いとくらべた長さです。' : '';
  // 1つだけなら、順番は言わない
  const order = n > 1 ? '支出額の大きい順' : '';
  const head = kind === 'names-only' ? '金額の記載なし' : kind === 'year' ? `${fyLabel(payeeYear)}${order ? `・${order}` : 'の支出'}` : order;
  const joined = n < entries ? `シートの${entries}件の記載を、支出先ごとに1行にまとめています。` : '';
  const note = !n ? null : joined || line ? `${head && `${head}。`}${joined}${line}` : head || null;
  const list = { colors: colorByKey(bars), numbers: !onePayee(bars), spent, base, max, amounts: kind !== 'names-only' };
  return (
    <Section id="pjPay" headId="pjPayH" title="支出先" n={n || undefined} note={note}>
      {!n && <P className="k-text">このシートには、支出先の記載がありません。</P>}
      {n > 0 && kind === 'names-only' && <P className="k-text pj-lead">このシートには、支出先の名前だけが載っています（金額の記載なし）。</P>}
      {unreconciled && <P className="k-text pj-lead">{`${fyLabel(payeeYear)}のシートの数字が合わないため、使ったお金に対する割合は出していません。`}</P>}
      {n > 0 && kind === 'no-exec' && (
        <P className="k-text pj-lead">{`この事業には${fyLabel(payeeYear)}の使ったお金（執行額）の記録がないため、支出先の年度は書いていません。金額はシートの記載のままです。`}</P>
      )}
      {direct.length > 0 && <PayeeList title="府省から直接" groups={direct} {...list} />}
      {further.length > 0 && <PayeeList title="その先（再委託など）" note="府省から受け取った先が、さらに支払った相手です。府省から直接の金額と重なります。" groups={further} {...list} />}
      {(more > 0 || endsAtDirect(p)) && (
        <p className="pj-more-note">
          {more > 0 ? (
            <span>{`シートには、このほかに${count(more)}件の記載があります。`}</span>
          ) : (
            // 大きな機構や基金が1つだけ載っている事業で、そこがお金を使いきったと読めないように。
            // 「この先の支払いは、シートに書かれていない」とは言えない（名前も金額も無い先が、シートの図にあることがある。lib/project.ts の endsAtDirect）
            <Ja text="この先に支払い（再委託など）があっても、だれにいくら支払われたかは、シートに書かれていません。" />
          )}
          {sheet && (
            <Out className="lnk" href={sheet}>
              公式のシートで見る
            </Out>
          )}
        </p>
      )}
    </Section>
  );
}

interface ListProps {
  /** 支出先のまとめ → お金のゆくえの線の番号 */
  colors: Map<string, number>;
  /** 番号を出すか（支出先が1つだけの線には、番号が無い） */
  numbers: boolean;
  /** 支出先の年度の執行額（その年度の支払いとして出せないときは null） */
  spent: number | null;
  /** 割合の分母（出さないときは null） */
  base: number | null;
  max: number;
  /** 金額を出すか（どれも0の名前だけの一覧では出さない） */
  amounts: boolean;
}

function PayeeList({ title, note, groups, colors, ...list }: ListProps & { title: string; note?: string; groups: PayeeGroup[] }) {
  const numbered = list.numbers && groups.some(g => colors.has(g.key));
  return (
    <div className="pj-pl">
      <h3 className="k-h3">{title}</h3>
      <p className="pj-pl-n">{`${count(groups.length)}件`}</p>
      {note && <P className="k-note">{note}</P>}
      <Rows label={title} className={numbered ? 'pj-pgs is-no' : 'pj-pgs'}>
        {groups.map(g => (
          <PayeeRow key={g.key} g={g} no={colors.get(g.key) ?? null} {...list} />
        ))}
      </Rows>
    </div>
  );
}

/** 支出先の1行。番号は、お金のゆくえの線と同じもの。法人番号のある支出先は、行のどこを押しても支出先の画面へ（契約の中身のボタンは別） */
function PayeeRow({ g, no, numbers, spent, base, max, amounts }: Omit<ListProps, 'colors'> & { g: PayeeGroup; no: number | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const has = amounts && g.amount > 0;
  const over = has && spent != null && exceedsSpent(g.amount, spent);
  const share = has && base != null && !over ? fmtShare(g.amount, base) : null;
  return (
    <Row
      level={4}
      go={!!g.corp}
      className="pj-pg"
      name={
        <>
          {numbers && no != null && (
            <span className="n pj-no" aria-hidden="true">
              {no}
            </span>
          )}
          {g.corp ? (
            <Go className="pj-pg-a" href={routeHref('payee', g.corp)}>
              {g.name}
            </Go>
          ) : (
            payeeLabel(g.name)
          )}
        </>
      }
      sub={[...methodsOf(g), mixedNames(g)].filter(Boolean).join(' ・ ')}
      mid={
        <>
          {over && <P className="k-state">この年度に使ったお金より大きい</P>}
          <MoreButton open={open} controls={id} onClick={() => setOpen(!open)} of={g.name}>
            {/* 1つの記載が、いくつもの契約をまとめていることがあるので、「契約 2件」とは言わない */}
            {g.rows.length > 1 ? `契約の中身（記載 ${count(g.rows.length)}件）` : '契約の中身'}
          </MoreButton>
        </>
      }
      amount={
        has ? (
          <>
            <Yen yen={g.amount} />
            {share && <small className="pj-share">{share}</small>}
          </>
        ) : undefined
      }
      // 名前だけの一覧では、記載が無いことを節の頭で1回だけ言う
      noAmount={amounts && '金額の記載なし'}
      more={
        <>
          <MoreArea id={id} open={open}>
            <Contracts rows={g.rows} name={g.name} amounts={amounts} />
          </MoreArea>
          {has && <Bar className="pj-line" parts={[{ pct: barPct(g.amount, max), color: no != null ? payeeColor(no) : 'var(--bar)' }]} />}
        </>
      }
    />
  );
}

/** 契約の中身：何のために（無ければ役割）、契約の方式、金額。シートの名前が、行の名前（name）とちがう記載には、その名前を頭に */
function Contracts({ rows, name, amounts }: { rows: readonly RsPayee[]; name: string; amounts: boolean }) {
  return (
    <ul className="pj-ct">
      {rows.map((r, i) => {
        const what = tidyText(r.what ?? '');
        const role = tidyText(r.role ?? '');
        // 役割は、概要と同じ文なら、くり返さない
        const other = otherName(r, name);
        const facts = [r.method, r.n > 1 ? `${count(r.n)}件の契約をまとめた記載` : '', what && role && role !== what ? `役割：${role}` : ''].filter(Boolean);
        return (
          <li key={i}>
            {other && <P className="pj-ct-o">{`シートの名前：${other}`}</P>}
            <P className="pj-ct-w">{what || role || '契約の概要の記載なし'}</P>
            {facts.length > 0 && <P className="pj-ct-m">{facts.join(' ・ ')}</P>}
            <p className="pj-ct-v">{amounts && r.amount > 0 ? <Yen yen={r.amount} /> : '金額の記載なし'}</p>
          </li>
        );
      })}
    </ul>
  );
}
