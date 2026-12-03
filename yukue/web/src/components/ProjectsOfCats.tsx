/**
 * お金の流れの内訳（主要経費）に置く、その区分の大きな事業。
 * 行政事業レビューのシートで、その主要経費に入れられている事業を、一般会計の当初予算の大きい順に数件、横棒つきで出す。
 * 読み込み中・まだ取り込まれていない・読み込めないときも、この部品の中で小さく知らせる（幅 320〜560px ほどの枠に入る大きさ）。
 */
import { loadRsIndex, useLazy } from '../data/lazy.ts';
import { barPct, count, ministryNames, projectsArg, projectsOfCats } from '../lib/projects.ts';
import { routeHref } from '../state/route.ts';
import { Ic } from './Icons.tsx';
import { fmtYen } from '../lib/yen.ts';
import { ACCOUNT_COLOR, Bar, LazyFailure, Yen, rowsOf } from './RsBits.tsx';

export function ProjectsOfCats({ cats, limit = 5 }: { cats: readonly string[]; limit?: number }) {
  const ix = useLazy(loadRsIndex, 'rs/index');
  const names = [...new Set(cats.filter(Boolean))];
  if (!names.length) return null;

  if (ix.status === 'loading')
    return (
      <div className="pjc" role="status" aria-label="この区分の事業を読み込んでいます">
        <ul className="pjc-list" aria-hidden="true">
          {Array.from({ length: Math.min(3, limit) }, (_, i) => (
            <li key={i} className="pj-sk-row">
              <i className="pj-sk" />
              <i className="pj-sk short" />
            </li>
          ))}
        </ul>
      </div>
    );
  if (ix.status === 'error')
    return (
      <div className="pjc">
        <LazyFailure state={ix} what="この区分の事業" compact />
      </div>
    );

  const index = ix.value;
  const sum = projectsOfCats(rowsOf(index), names, limit);
  const ministry = ministryNames(index);
  const max = sum.top.reduce((m, r) => Math.max(m, r.p.g), 0);

  return (
    <div className="pjc">
      {/* 内訳の項目（例：陸上自衛隊）より主要経費（防衛関係費）のほうが広いことがあるので、区分の名前をはっきり書く */}
      <p className="pjc-note">{`行政事業レビューのシートで、主要経費${names.map(c => `「${c}」`).join('')}に入れられている事業です。予算の資料とは数え方がちがうので、合計は合いません。`}</p>
      {sum.count === 0 ? (
        <p className="pjc-none">この区分に入れられている事業は、レビューのシートにはありません。</p>
      ) : (
        <>
          <p className="pjc-head">
            <b>{count(sum.count)}</b>
            <span>事業</span>
            {sum.top.length > 0 && <small>{`一般会計の当初予算の大きい順に${sum.top.length}つ`}</small>}
          </p>
          {sum.top.length > 0 ? (
            <ol className="pjc-list">
              {sum.top.map(r => (
                <li key={r.p.id}>
                  <a className="pjc-row" href={routeHref('project', r.p.id)}>
                    <span className="pjc-n">{r.name}</span>
                    <Yen yen={r.p.g} className="pjc-v" />
                    <span className="pjc-m">{ministry.get(r.p.m) ?? ''}</span>
                    <Bar parts={[{ pct: barPct(r.p.g, max), color: ACCOUNT_COLOR.general }]} />
                  </a>
                </li>
              ))}
            </ol>
          ) : sum.specialOnly.count === 0 ? (
            <p className="pjc-none">この区分の事業には、今年度の一般会計の当初予算がありません。</p>
          ) : null}
          {/* 一般会計が0の事業（年金の給付など、いちばん大きな事業のこともある）は上の順に入らないので、数と額をここで言う */}
          {sum.specialOnly.count > 0 && (
            <p className="pjc-special">{`このうち${count(sum.specialOnly.count)}事業（当初予算 計 ${fmtYen(sum.specialOnly.budget)}）は特別会計だけでまかなうため、一般会計の順には入っていません。`}</p>
          )}
        </>
      )}
      <ul className="pjc-links">
        {sum.perCat.map(c => (
          <li key={c.name}>
            <a className="lnk" href={routeHref('projects', projectsArg({ c: c.name }))}>
              {`${c.name}の事業を、予算の大きい順にすべて見る（${count(c.count)}）`}
            </a>
            <Ic name="chev" />
          </li>
        ))}
      </ul>
    </div>
  );
}
