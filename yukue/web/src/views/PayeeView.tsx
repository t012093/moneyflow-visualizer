/**
 * 1つの支出先（#payee/法人番号）：記載された支出額の合計と件数、その法人に支払った事業。
 * 支出先の索引（payees.json）は、法人ごとに支出額の大きい事業を5つまで持っている。その事業のくわしい記録を読んで、
 * 何のために、いくら支払ったかを出す（記録には事業ごとに上位10件の支出先しかないので、金額が出ない事業もある）。
 */
import { SrcLink } from '../components/Bits.tsx';
import { Go, Ja, P, Row, Rows, Section } from '../components/Kit.tsx';
import { Bar, FoldTitle, LazyFailure, RsCredit, Yen, useLazyHeld } from '../components/RsBits.tsx';
import { CRUMBS, Out, RsWait, SubjectBand, isHttps } from '../components/rs/parts.tsx';
import { NotHere } from '../components/States.tsx';
import { loadRsIndex, loadRsPayees, loadRsProjects, useLazy } from '../data/lazy.ts';
import { fyLabel } from '../lib/dates.ts';
import { pieces } from '../lib/format.ts';
import { allUnlisted, ntaUrl, paidShow, payeeProjects, payeeTotalYear, payeeYearOf, sheetNames, sheetSearchUrl, type PaidShow, type PayeeProject } from '../lib/project.ts';
import { barPct, corpIdOf, count, ministryNames, projectsArg } from '../lib/projects.ts';
import { tidyText } from '../lib/text.ts';
import { fmtYen } from '../lib/yen.ts';
import { useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import type { RsCorp, RsIndexFile, RsProject } from '../types.ts';
import '../styles/projects.css';

interface PayeePage {
  index: RsIndexFile;
  corp: RsCorp | null;
  projects: RsProject[];
}

async function loadPage(corp: string | null): Promise<PayeePage> {
  const [payees] = await Promise.all([loadRsPayees(), loadRsIndex()]);
  const hit = corp ? (payees.items.find(c => c.id === corp) ?? null) : null;
  const projects = hit ? await loadRsProjects(hit.p) : [];
  // 事業のファイルと版が合わなければ、一覧も読み直される（loadRsProject）ので、一覧は最後に受け取る
  return { index: await loadRsIndex(), corp: hit, projects };
}

const payeesHref = routeHref('projects', projectsArg({ tab: 'payees' }));

export function PayeeView() {
  const st = useUi();
  const id = corpIdOf(st.arg);
  const key = `payee:${id ?? st.arg}`;
  // 読めなかったあと、読み直しているあいだも、読めなかった箱のまま待つ（フォーカスを箱に残す）
  const page = useLazyHeld(useLazy(() => loadPage(id), key), key);
  const corp = page.status === 'ready' ? page.value.corp : null;

  return (
    <section className="view pj" id="v-payee" data-view="payee">
      {page.status === 'ready' && corp ? (
        <Payee key={corp.id} data={page.value} corp={corp} />
      ) : (
        <>
          <SubjectBand />
          {page.status === 'loading' ? (
            <RsWait what="支出先のデータ" />
          ) : page.status === 'error' ? (
            <LazyFailure state={page} what="支出先のデータ">
              <a className="lnk" href={payeesHref}>
                支出先の一覧へ
              </a>
            </LazyFailure>
          ) : (
            <NotHere
              page
              className="pj-missing"
              title="この支出先は見つかりませんでした"
              text={id ? `法人番号「${id}」の支出先は、いまのデータにはありません。` : '法人番号は13けたの数字です。アドレスをお確かめください。'}
              ways={[{ href: payeesHref, label: '支出先の一覧へ' }]}
            />
          )}
        </>
      )}
    </section>
  );
}

/** 帯：法人番号、名前、記載された支出額の合計と件数。二重に数えることがあるので、その断りは、いつも合計のすぐ下に */
function PayeeHead({ corp, year, source, search }: { corp: RsCorp; year: number | null; source: RsIndexFile['source']; search: string | null }) {
  const nta = ntaUrl(corp.id);
  return (
    <SubjectBand
      crumbs={[...CRUMBS, { href: payeesHref, label: '支出先' }]}
      side={
        <ul className="pj-meta">
          <li>
            法人番号 <span className="pj-num pj-corpno">{corp.id}</span>
          </li>
          {nta && (
            <li>
              <Out href={nta}>国税庁の法人番号公表サイト</Out>
            </li>
          )}
        </ul>
      }
      action={
        search && (
          <Out className="lnk" href={search}>
            シート検索を開く
          </Out>
        )
      }
    >
      <FoldTitle name={tidyText(corp.n)} />
      <div className="pj-keys">
        <dl className="pj-figs">
          <div className="is-main">
            <dt>{year != null ? `記載された支出額の合計（${fyLabel(year)}）` : '記載された支出額の合計'}</dt>
            {/* 事業の画面と同じ決まり：合計が0なら「0円」ではなく「金額の記載なし」 */}
            <dd>{corp.a > 0 ? <Yen yen={corp.a} /> : <span className="pj-none">金額の記載なし</span>}</dd>
          </div>
          <div>
            <dt>シートに載った回数</dt>
            <dd>
              <span className="pj-yen">
                <span className="n">{count(corp.k)}</span>
                <small>回</small>
              </span>
            </dd>
          </div>
        </dl>
        <div className="k-sup is-s">
          <P>合計には、同じお金を「府省 → 法人 → その先」と段階ごとに数え、二重になっている分が含まれることがあります。</P>
          <SrcLink link={{ name: '出典', url: source.url }} />
        </div>
      </div>
    </SubjectBand>
  );
}

function Payee({ data, corp }: { data: PayeePage; corp: RsCorp }) {
  const { index } = data;
  const names = ministryNames(index);
  const items = payeeProjects(corp.id, corp.p, data.projects);
  const max = items.reduce((m, it) => Math.max(m, it.amount ?? 0), 0);
  // 索引の事業には、どれもこの法人の記載が1件以上ある（上位10件の外で、行が読めない事業も1件と数える）
  const shownRecords = items.reduce((s, it) => s + Math.max(1, it.rows.length), 0);
  // 出しきれない記載の次の行き先：公式のサイトの「シート検索」（支出先名でさがせる。出典がそのサイトのときだけ案内する）
  const left = corp.k > shownRecords;
  const search = left && ntaUrl(corp.id) ? sheetSearchUrl(index.source.url) : null;
  const hasTotal = corp.a > 0;
  // どの行も同じわけで金額が無いなら、わけは一覧の上で1回だけ
  const once = allUnlisted(items, corp.a);
  const ministryOf = (p: RsProject | null): string => {
    const id = p && index.projects.find(x => x.id === p.id)?.m;
    return p ? (id && names.get(id)) || tidyText(p.ministry) : '';
  };
  return (
    <>
      <PayeeHead corp={corp} year={payeeTotalYear(corp.a, data.projects, payeeYearOf(index.sheetYear))} source={index.source} search={search} />
      <Section
        id="pyProj"
        headId="pyProjH"
        title="この支出先に支払った事業"
        note={
          // 金額が無いと、索引の事業の並びは「支出額の大きい順」ではない。1つだけなら、順番も線の長さも言わない
          !items.length
            ? null
            : !hasTotal
              ? `${pieces(items.length)}・金額の記載なし`
              : items.length === 1
                ? '1つの事業から支払いを受けています。'
                : `支出額の大きい順に${pieces(items.length)}${left ? 'まで' : ''}です。${max > 0 ? '線は、いちばん大きい支払いとくらべた長さです。' : ''}`
        }
      >
        {once != null && <P className="k-text pj-lead">{`どの事業のシートでも、支出額の大きい${count(once)}件に入っていないため、金額はここには出せません。`}</P>}
        {items.length ? (
          <Rows className="pj-pps">
            {items.map(it => (
              <PaidProject key={it.id} item={it} corpName={corp.n} show={paidShow(it, corp.a)} max={max} ministry={ministryOf(it.project)} told={once != null} />
            ))}
          </Rows>
        ) : (
          <P className="k-text">この支出先に支払った事業の記載がありません。</P>
        )}
        {left && (
          <p className="pj-more-note">
            <span>
              <Ja
                text={`この法人は、シートに全部で${count(corp.k)}回載っています。ここには、${hasTotal ? '支出額の大きい事業を' : '事業を'}${pieces(items.length)}まで出しています。${search ? '残りは、公式のサイトの「シート検索」で、支出先名からさがせます。' : ''}`}
              />
            </span>
            {search && (
              <Out className="lnk" href={search}>
                シート検索を開く
              </Out>
            )}
          </p>
        )}
        <RsCredit source={index.source} />
      </Section>
    </>
  );
}

/** 金額を出せないわけ（この事業のシートの上位の支出先に入っていない） */
const whyNone = (show: PaidShow, listed: number): string =>
  show === 'unlisted'
    ? `この事業のシートでは、支出額の大きい${count(listed)}件に入っていないため、金額はここには出せません。`
    : `金額の記載はありません。このデータに載っている支出先${count(listed)}件には入っていないため、契約の中身もここには出せません。`;

/**
 * 支払った事業の1行。金額の出し方は paidShow（事業の画面と同じく、0 は「0円」ではなく「金額の記載なし」、線も引かない）。
 * 行のどこを押しても事業の画面へ（公式のシートへのリンクは別）。told：金額が無いわけを、一覧の上でもう言った。
 * シートに、法人の名前 corpName とちがう名前で書かれていれば、その名前も出す（同じ法人番号の別の市・支社への分が、混ざって見えないように）
 */
function PaidProject({ item, corpName, show, max, ministry, told }: { item: PayeeProject; corpName: string; show: PaidShow; max: number; ministry: string; told: boolean }) {
  const p = item.project;
  if (!p) return <Row className="pj-pp" name={`予算事業ID ${item.id}`} sub="この事業のくわしい記録は、読み込めませんでした。" />;
  const name = tidyText(p.name);
  const [first] = item.rows;
  const what = first ? tidyText(first.what ?? first.role ?? '') : '';
  const listed = show === 'amount' || show === 'no-amount';
  const names = sheetNames(item.rows, corpName);
  return (
    <Row
      go
      className="pj-pp"
      name={
        <Go className="pj-pp-n" href={routeHref('project', p.id)}>
          {name}
        </Go>
      }
      sub={[ministry, item.rows.length > 0 ? (item.direct ? '府省から直接' : 'その先（再委託など）') : ''].filter(Boolean).join(' ・ ')}
      mid={
        <>
          {names && <P className="pj-pp-w">{`シートの名前：${names.map(x => x.name + (x.amount != null ? ` ${fmtYen(x.amount)}` : '')).join('、')}`}</P>}
          {what && <P className="pj-pp-w">{`${what}${item.rows.length > 1 ? ` ほか${count(item.rows.length - 1)}件` : ''}`}</P>}
          {!listed && !told && <P className="pj-pp-w">{whyNone(show, p.payees.length)}</P>}
          {isHttps(p.sheet) && (
            <Out className="srcl pj-pp-s" href={p.sheet} name={name}>
              {listed ? '公式のシート' : '公式のシートで見る'}
            </Out>
          )}
        </>
      }
      amount={show === 'amount' ? <Yen yen={item.amount} /> : undefined}
      noAmount={show === 'no-amount' && '金額の記載なし'}
      more={show === 'amount' && item.amount != null && <Bar className="pj-line" parts={[{ pct: barPct(item.amount, max), color: 'var(--k1)' }]} />}
    />
  );
}
