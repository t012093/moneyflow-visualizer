/** 事業の一覧と、支出先（法人）の一覧の行。行のどこを押しても、その事業・支出先の画面へ */
import { barPct, count, orderLine, projectWords, rateBar, type CorpRow, type ProjectRow, type ProjectsSort } from '../../lib/projects.ts';
import { markQuery, type MarkQuery } from '../../lib/search/engine.ts';
import { routeHref } from '../../state/route.ts';
import { Go, Ja, P, Row } from '../Kit.tsx';
import { ACCOUNT_COLOR, Bar, Yen } from '../RsBits.tsx';

/** 名前。さがしたことばに当たった部分には印を付ける（当たり方は「さがす」と同じ：lib/search/engine.ts） */
function Name({ text, words }: { text: string; words: MarkQuery }) {
  if (!words.terms.length) return <Ja text={text} title />;
  return (
    <>
      {markQuery(text, words).map((part, i) =>
        part.hit ? (
          <mark key={i} className="pj-hit">
            {part.text}
          </mark>
        ) : (
          <Ja key={i} text={part.text} title />
        )
      )}
    </>
  );
}

/** 事業の1行：名前（2行まで）、府省・主要経費・短いことば、当初予算、並べている数を測る線 */
export function ProjectItem(props: { row: ProjectRow; max: number; sort: ProjectsSort; sheetYear: number; ministry: string; words: MarkQuery }) {
  const { row: r, max, sort, sheetYear, ministry, words } = props;
  const { p } = r;
  const order = orderLine(p, sort, sheetYear);
  return (
    <Row
      go
      className="pj-item"
      name={
        <Go className="pj-row" href={routeHref('project', p.id)}>
          <span className="pj-row-n">
            <Name text={r.name} words={words} />
          </span>
        </Go>
      }
      sub={[ministry, p.c, ...projectWords(p, sort, sheetYear)].filter(Boolean).join(' ・ ')}
      mid={order && <P className="k-state pj-row-x">{order}</P>}
      amount={p.b > 0 ? <Yen yen={p.b} /> : undefined}
      noAmount="当初予算なし"
      more={
        // 執行率の順では、並べている数（執行率）を線にする。予算の線は、大きな予算がばらばらに並んで、目盛りが合わない
        sort === 'rate' ? (
          <RateLine rate={p.r} />
        ) : (
          <Bar
            className="pj-line"
            parts={[
              { pct: barPct(p.g, max), color: ACCOUNT_COLOR.general },
              { pct: barPct(Math.max(0, p.b - p.g), max), color: ACCOUNT_COLOR.special }
            ]}
          />
        )
      }
    />
  );
}

/**
 * 執行率の順の線：前年度の執行率を、0〜100%の決まった目盛りで（塗りは使ったお金、しまは使わなかったお金。事業の画面と同じ描き方）。
 * 100%を超える（シートの数字が合わない）ときは、合わない印のしまだけ。記載が無ければ引かない
 */
function RateLine({ rate }: { rate: number | null }) {
  const bar = rateBar(rate);
  if (!bar) return null;
  return (
    <span className="pj-bar pj-line pj-rate" aria-hidden="true">
      {bar === 'over' ? (
        <i className="pj-doubt" style={{ width: '100%' }} />
      ) : (
        <>
          {bar.used > 0 && <i style={{ width: `${bar.used}%`, background: 'var(--k1)' }} />}
          {bar.unused > 0 && <i className="pj-unspent" style={{ width: `${bar.unused}%` }} />}
        </>
      )}
    </span>
  );
}

/** 支出先（法人）の1行。記載の合計が0の法人は、支出先の画面と同じく「0円」ではなく「金額の記載なし」 */
export function CorpItem({ row: r, max, words }: { row: CorpRow; max: number; words: MarkQuery }) {
  return (
    <Row
      go
      className="pj-item"
      name={
        <Go className="pj-row" href={routeHref('payee', r.c.id)}>
          <span className="pj-row-n">
            <Name text={r.name} words={words} />
          </span>
        </Go>
      }
      sub={`法人番号 ${r.c.id} ・ シートに ${count(r.c.k)}回`}
      amount={r.c.a > 0 ? <Yen yen={r.c.a} /> : undefined}
      noAmount="金額の記載なし"
      more={r.c.a > 0 && <Bar className="pj-line" parts={[{ pct: barPct(r.c.a, max), color: 'var(--k1)' }]} />}
    />
  );
}
