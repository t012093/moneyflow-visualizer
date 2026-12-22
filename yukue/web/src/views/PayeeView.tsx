/**
 * 1つの支出先（#payee/法人番号）：記載された支出額の合計と件数、その法人に支払った事業。
 * 支出先の索引（payees.json）は、法人ごとに支出額の大きい事業を5つまで持っている。その事業のくわしい記録を読んで、
 * 何のために、いくら支払ったかを出す（記録には事業ごとに上位10件の支出先しかないので、金額が出ない事業もある）。
 */
import { Ic } from '../components/Icons.tsx';
import { LongWaitNote, bigDataWait } from '../components/LongWait.tsx';
import { Bar, FoldTitle, LazyFailure, NEW_TAB, NewTab, RsCredit, SecHead, Yen, useLazyHeld } from '../components/RsBits.tsx';
import { NotHere } from '../components/States.tsx';
import { loadRsIndex, loadRsPayees, loadRsProjects, useLazy } from '../data/lazy.ts';
import { ntaUrl, paidShow, payeeProjects, payeeTotalYear, payeeYearOf, sheetSearchUrl, type PaidShow, type PayeeProject } from '../lib/project.ts';
import { fyLabel } from '../lib/dates.ts';
import { barPct, corpIdOf, count, ministryNames, projectsArg } from '../lib/projects.ts';
import { tidyText } from '../lib/text.ts';
import { useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import type { RsCorp, RsIndexFile, RsProject } from '../types.ts';

interface PayeePage {
  index: RsIndexFile;
  corp: RsCorp | null;
  projects: RsProject[];
}

async function loadPage(corp: string | null): Promise<PayeePage> {
  const [index, payees] = await Promise.all([loadRsIndex(), loadRsPayees()]);
  const hit = corp ? (payees.items.find(c => c.id === corp) ?? null) : null;
  const projects = hit ? await loadRsProjects(hit.p) : [];
  return { index, corp: hit, projects };
}

const payeesHref = routeHref('projects', projectsArg({ tab: 'payees' }));
const isHttps = (url: string | null): url is string => !!url && /^https:\/\//.test(url);

export function PayeeView() {
  const st = useUi();
  const corp = corpIdOf(st.arg);
  const key = `payee:${corp ?? st.arg}`;
  // 読めなかったあと、読み直しているあいだも、読めなかった箱のまま待つ（フォーカスを箱に残す）
  const page = useLazyHeld(useLazy(() => loadPage(corp), key), key);

  return (
    <section className="view pj pj-one" id="v-payee" data-view="payee">
      {page.status === 'loading' ? (
        <div className="pj-sk-wrap" role="status" aria-label="支出先のデータを読み込んでいます">
          <LongWaitNote text={bigDataWait('支出先のデータ')} />
          <div aria-hidden="true" className="pj-sk-page">
            <i className="pj-sk short" />
            <i className="pj-sk title" />
            <div className="pj-figs pj-sk-figs">
              <i className="pj-sk" />
              <i className="pj-sk" />
            </div>
            <i className="pj-sk bar" />
            <i className="pj-sk bar" />
          </div>
        </div>
      ) : page.status === 'error' ? (
        <LazyFailure state={page} what="支出先のデータ">
          <a className="lnk" href={payeesHref}>
            支出先の一覧へ
          </a>
        </LazyFailure>
      ) : page.value.corp ? (
        <Payee data={page.value} corp={page.value.corp} />
      ) : (
        <NotHere
          page
          className="pj-missing"
          title="この支出先は見つかりませんでした"
          text={corp ? `法人番号「${corp}」の支出先は、いまのデータにはありません。` : '法人番号は13けたの数字です。アドレスをお確かめください。'}
          ways={[{ href: payeesHref, label: '支出先の一覧へ' }]}
        />
      )}
    </section>
  );
}

function Payee({ data, corp }: { data: PayeePage; corp: RsCorp }) {
  const { index } = data;
  const names = ministryNames(index);
  const name = tidyText(corp.n);
  const items = payeeProjects(corp.id, corp.p, data.projects);
  const max = items.reduce((m, it) => Math.max(m, it.amount ?? 0), 0);
  // 索引の事業には、どれもこの法人の記載が1件以上ある（上位10件の外で、行が読めない事業も1件と数える）
  const shownRecords = items.reduce((s, it) => s + Math.max(1, it.rows.length), 0);
  const nta = ntaUrl(corp.id);
  // 法人番号のある支出先は、公式のサイトで支出先名からシートをさがせる（出典がそのサイトのときだけ案内する）
  const search = nta ? sheetSearchUrl(index.source.url) : null;
  // 事業の画面と同じ決まり：合計が0なら「金額の記載なし」、年度は付けられるときだけ
  const hasTotal = corp.a > 0;
  const year = payeeTotalYear(corp.a, data.projects, payeeYearOf(index.sheetYear));
  // 金額が無いと、索引の事業の並びは「支出額の大きい順」ではない
  const order = hasTotal ? `支出額の大きい順に${count(items.length)}つまで` : `${count(items.length)}つ・金額の記載なし`;
  const ministryOf = (p: RsProject): { id: string; name: string } => {
    const id = index.projects.find(x => x.id === p.id)?.m ?? '';
    return { id, name: (id && names.get(id)) || tidyText(p.ministry) };
  };

  return (
    <>
      <header className="vh pj-head">
        <nav className="pj-crumb" aria-label="現在地">
          <a href={routeHref('flow')}>お金の流れ</a>
          <Ic name="chev" />
          <a href={routeHref('projects')}>事業と支出先</a>
          <Ic name="chev" />
          <a href={payeesHref}>支出先</a>
        </nav>
        <FoldTitle name={name} />
        <p className="pj-meta">
          <span>
            法人番号 <span className="pj-corpno">{corp.id}</span>
          </span>
          {nta && (
            <a className="srcl" href={nta} target="_blank" rel="noopener">
              国税庁の法人番号公表サイト
              <Ic name="ext" />
              <NewTab />
            </a>
          )}
        </p>
      </header>

      <div className="pj-keys">
        <dl className="pj-figs">
          <div>
            <dt>{year != null ? `記載された支出額の合計（${fyLabel(year)}）` : '記載された支出額の合計'}</dt>
            <dd>{hasTotal ? <Yen yen={corp.a} /> : <span className="pj-fig-none">金額の記載なし</span>}</dd>
          </div>
          <div>
            <dt>記載の数</dt>
            <dd>
              <span className="pj-yen">
                {count(corp.k)}
                <small>件</small>
              </span>
            </dd>
          </div>
        </dl>
        <p className="cap pj-keys-cap">
          合計には、同じお金を「府省 → 法人 → その先」と段階ごとに数え、二重になっている分が含まれることがあります。
          {isHttps(index.source.url) && (
            <a className="srcl" href={index.source.url} target="_blank" rel="noopener">
              出典
              <Ic name="ext" />
              <NewTab />
            </a>
          )}
        </p>
      </div>

      <section className="pj-sec" aria-labelledby="pyProjH">
        <SecHead id="pyProjH" title="支払った事業" note={order} />
        {items.length ? (
          <ul className="pj-pps">
            {items.map(it => (
              <PaidProject key={it.id} item={it} show={paidShow(it, corp.a)} max={max} ministry={it.project ? ministryOf(it.project) : null} />
            ))}
          </ul>
        ) : (
          <p className="pj-note">支払った事業の記載がありません。</p>
        )}
        {/* 出しきれない記載の次の行き先：公式のサイトの「シート検索」（支出先名でさがせる。lib/project.ts の sheetSearchUrl） */}
        {corp.k > shownRecords && (
          <p className="pj-more-note">
            <span>
              {`この法人の記載は全部で${count(corp.k)}件あります。ここには、${hasTotal ? '支出額の大きい事業を' : '事業を'}${count(items.length)}つまで出しています。`}
              {search && '残りは、公式のサイトの「シート検索」で、支出先名からさがせます。'}
            </span>
            {search && (
              <a className="lnk" href={search} target="_blank" rel="noopener">
                シート検索を開く
                <Ic name="ext" />
                <NewTab />
              </a>
            )}
          </p>
        )}
      </section>
      <RsCredit source={index.source} />
    </>
  );
}

/**
 * 支払った事業の1行。金額の出し方は paidShow（事業の画面と同じく、0 は「0円」ではなく「金額の記載なし」、横棒も付けない）。
 * 行のどこを押しても事業の画面へ（公式のシートへのリンクは別）。
 */
function PaidProject({ item, show, max, ministry }: { item: PayeeProject; show: PaidShow; max: number; ministry: { id: string; name: string } | null }) {
  const p = item.project;
  if (!p)
    return (
      <li className="pj-pp">
        <span className="pj-pp-n">{`予算事業ID ${item.id}`}</span>
        <span className="pj-pp-m">この事業は、いまのデータにはありません。</span>
      </li>
    );
  const first = item.rows[0];
  const what = first ? tidyText(first.what ?? first.role ?? '') : '';
  const sheet = isHttps(p.sheet) ? p.sheet : null;
  const listed = count(p.payees.length);
  return (
    <li className="pj-pp">
      <a className="pj-pp-n" href={routeHref('project', p.id)}>
        {tidyText(p.name)}
      </a>
      <span className="pj-pp-m">
        {ministry && <span>{ministry.name}</span>}
        {item.rows.length > 0 && <span>{item.direct ? '府省から直接' : 'その先（再委託など）'}</span>}
      </span>
      {show === 'amount' || show === 'no-amount' ? (
        <>
          {what && (
            <span className="pj-pp-w">
              {what}
              {item.rows.length > 1 && <small>{` ほか${count(item.rows.length - 1)}件`}</small>}
            </span>
          )}
          <span className="pj-pp-v">
            {show === 'amount' && item.amount != null ? (
              <>
                <Yen yen={item.amount} />
                <Bar parts={[{ pct: barPct(item.amount, max), color: 'var(--accent-solid)' }]} />
              </>
            ) : (
              <span className="pj-none">金額の記載なし</span>
            )}
            {sheet && (
              <a className="srcl pj-pp-s" href={sheet} target="_blank" rel="noopener" aria-label={`公式のシート（${tidyText(p.name)}）${NEW_TAB}`}>
                公式のシート
                <Ic name="ext" />
              </a>
            )}
          </span>
        </>
      ) : (
        <span className="pj-pp-w pj-pp-na">
          {show === 'unlisted'
            ? `この事業のシートでは、支出額の大きい${listed}件に入っていないため、金額はここには出せません。`
            : `金額の記載はありません。このデータに載っている支出先${listed}件には入っていないため、契約の中身もここには出せません。`}
          {sheet && (
            <a className="lnk" href={sheet} target="_blank" rel="noopener">
              公式のシートで見る
              <NewTab />
            </a>
          )}
        </span>
      )}
    </li>
  );
}
