/**
 * お金の流れの内訳（主要経費）に置く、その区分の大きな事業。
 * 行政事業レビューのシートで、その主要経費に入れられている事業を、今年度の当初予算（一般会計と特別会計の合計）の大きい順に数件、
 * 一般会計と特別会計に色を分けた横棒つきで出す。特別会計から払う事業には印を付ける（予算の資料の一般会計の金額とはくらべられないため）。
 * 並びは、事業の数 → 横棒つきの一覧 → 1行の断り書き（一般会計の分が予算の資料と合うか。数え方のちがいと特別会計のことはたたむ）→ 区分ごとの一覧へ → 出典。
 * 予算の資料の金額（amount）を渡すと、この区分の事業の一般会計の分の合計とくらべる（数え方がちがう資料なので、合うとはかぎらない）。
 * 読み込み中・読み込めないとき（ファイルが無いときも同じ）も、この部品の中で小さく知らせる（幅 320〜560px ほどの枠に入る大きさ。
 * 読めなかったときは、どの画面とも同じ1行：components/FileNote.tsx の LoadFailed の line）。
 */
import { SITE_NAME } from '../content.ts';
import { loadRsIndex, useLazy } from '../data/lazy.ts';
import { accountKind, barPct, catsLine, catsNote, count, ministryNames, projectsArg, projectsOfCats, specialNote } from '../lib/projects.ts';
import { fmtYen } from '../lib/yen.ts';
import { routeHref } from '../state/route.ts';
import { Ic } from './Icons.tsx';
import { ACCOUNT_COLOR, Bar, LazyFailure, RsCredit, Yen, rowsOf, useLazyHeld } from './RsBits.tsx';
import '../styles/cats.css';

export interface ProjectsOfCatsProps {
  cats: readonly string[];
  limit?: number;
  /**
   * 予算の資料の、この項目の金額（兆円、一般会計）。渡すと、事業の一般会計の分の合計とくらべる。
   * 正確な金額（lib/format.ts の choOf。お金の流れの図の項目の金額）を渡す。0.01兆円に丸めた値では、文の金額が画面の金額とずれる
   */
  amount?: number;
}

/** 読み込み中の文字の形（文字は見せず、行ごとに灰色の帯にする） */
const T = ({ children }: { children: string }) => <span className="pjc-skt">{children}</span>;

/**
 * 読み込み中。届いたあとと同じ並び・同じ文字の大きさ（cats.css の .pjc-sk-*）で形だけを出し、届いても下の内容が動かないようにする
 * （幅がせまくて折り返すところも同じに折り返す）。文字は透明で、読み上げない。
 * 色の凡例の行と、名前が2行の事業の行の高さは、届いたあともいつも同じにとってある（cats.css）ので、ここでもとる。
 * 事業の名前・数・断り書きはまだ分からないので、同じくらいの長さの仮の文字で場所をとる。
 * 届いたあとの部品（.pjc-head・.pjc-list など）とは別の名前にして、読み込み中を届いたものと取りちがえないようにする
 */
function Skeleton({ limit, names }: { limit: number; names: readonly string[] }) {
  return (
    <div className="pjc pjc-loading" role="status" aria-label="この区分の事業を読み込んでいます">
      <div className="pjc-sk" aria-hidden="true">
        <p className="pjc-sk-head">
          <b>
            <T>000</T>
          </b>
          <span>
            <T>事業</T>
          </span>
          <small>
            <T>{`予算（一般会計と特別会計）の大きい順に${limit}つ`}</T>
          </small>
        </p>
        {/* 色の凡例の行（届いたあとも、一覧があればいつも出す） */}
        <p className="pjc-sk-legend">
          <span>
            <i className="pjc-sk-key" />
            <T>一般会計</T>
          </span>
          <span>
            <i className="pjc-sk-key" />
            <T>特別会計</T>
          </span>
        </p>
        <ul className="pjc-sk-list">
          {Array.from({ length: limit }, (_, i) => (
            <li key={i}>
              <span className="pjc-sk-n">
                <T>{i % 2 ? '事業の名前と事業' : '事業の名前と事業の名前'}</T>
              </span>
              <span className="pjc-sk-v">
                <T>0,000億円</T>
              </span>
              <span className="pjc-sk-m">
                <T>府省の名前</T>
              </span>
              <i className="pjc-sk-bar" />
            </li>
          ))}
        </ul>
        <p className="pjc-sk-line">
          <T>一般会計の分は、予算の資料と合いません。</T>
        </p>
        <p className="pjc-sk-fold">
          <T>数え方のちがい</T>
        </p>
        <ul className="pjc-sk-links">
          {names.map(c => (
            <li key={c}>
              {/* li は flex なので、もう1つ包んで行ごとの帯にする */}
              <span>
                <T>{`${c}の事業を、予算の大きい順にすべて見る（000）`}</T>
              </span>
            </li>
          ))}
        </ul>
        <p className="pjc-sk-credit">
          <T>{`出典：行政事業レビュー見える化サイト（https://rssystem.go.jp）。${SITE_NAME}で集計し、表示のために加工しています。`}</T>
        </p>
      </div>
    </div>
  );
}

export function ProjectsOfCats({ cats, limit = 5, amount }: ProjectsOfCatsProps) {
  // 読めなかったあと、読み直しているあいだも、読めなかった1行のまま待つ（フォーカスを行に残す）
  const ix = useLazyHeld(useLazy(loadRsIndex, 'rs/index'), 'rs/index');
  const names = [...new Set(cats.filter(Boolean))];
  if (!names.length) return null;

  if (ix.status === 'loading') return <Skeleton limit={limit} names={names} />;
  if (ix.status === 'error')
    return (
      <div className="pjc">
        <LazyFailure state={ix} what="この区分の事業" size="line" />
      </div>
    );

  const index = ix.value;
  const sum = projectsOfCats(rowsOf(index), names, limit);
  const ministry = ministryNames(index);
  const max = sum.top.reduce((m, r) => Math.max(m, r.p.b), 0);
  const kinds = sum.top.map(r => accountKind(r.p));
  const anySpecial = kinds.some(k => k === 'special' || k === 'part');
  const anyGeneral = sum.top.some(r => r.p.g > 0);
  const special = specialNote(sum);

  return (
    <div className="pjc">
      {sum.count === 0 ? (
        <p className="pjc-none">この区分に入れられている事業は、レビューのシートにはありません。</p>
      ) : (
        <>
          <p className="pjc-head">
            <b>{count(sum.count)}</b>
            <span>事業</span>
            {sum.top.length > 0 && <small>{`予算（一般会計と特別会計）の大きい順に${sum.top.length}つ`}</small>}
          </p>
          {/* 横棒の色の凡例。一覧があればいつも出し（読み込み中の形と同じ高さにして、届いたときに下が動かないように）、使っている色だけを並べる */}
          {sum.top.length > 0 && (
            <p className="pj-legend pjc-legend" aria-hidden="true">
              {anyGeneral && (
                <span>
                  <i className="pj-key" style={{ background: ACCOUNT_COLOR.general }} />
                  一般会計
                </span>
              )}
              {anySpecial && (
                <span>
                  <i className="pj-key" style={{ background: ACCOUNT_COLOR.special }} />
                  特別会計
                </span>
              )}
            </p>
          )}
          {sum.top.length > 0 ? (
            <ol className="pjc-list">
              {sum.top.map((r, i) => {
                const kind = kinds[i];
                const sp = r.p.b - r.p.g;
                return (
                  <li key={r.p.id}>
                    <a className="pjc-row" href={routeHref('project', r.p.id)}>
                      <span className="pjc-n">{r.name}</span>
                      <Yen yen={r.p.b} className="pjc-v" />
                      <span className="pjc-m">
                        {kind === 'special' && <span className="pj-mk">特別会計のみ</span>}
                        {kind === 'part' && <span className="pj-mk">一部 特別会計</span>}
                        {/* 印と府省の名前が、読み上げでつながらないように */}
                        {(kind === 'special' || kind === 'part') && <span className="sr">、</span>}
                        <span>{[ministry.get(r.p.m) ?? '', kind === 'part' ? `うち一般会計 ${fmtYen(r.p.g)}` : ''].filter(Boolean).join(' ・ ')}</span>
                      </span>
                      <Bar
                        parts={[
                          { pct: barPct(Math.max(0, r.p.g), max), color: ACCOUNT_COLOR.general },
                          { pct: barPct(Math.max(0, sp), max), color: ACCOUNT_COLOR.special }
                        ]}
                      />
                    </a>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="pjc-none">この区分の事業には、今年度の当初予算がありません。</p>
          )}
        </>
      )}
      {/* 2つの資料は数え方がちがう。合うかどうかを1行で言い、合計の数字と特別会計のことはたたむ */}
      <p className="pjc-line">{catsLine(sum, amount)}</p>
      <details className="pjc-fold">
        <summary>
          <Ic name="chev" />
          {special ? '数え方のちがいと、特別会計のこと' : '数え方のちがい'}
        </summary>
        {/* 内訳の項目（例：陸上自衛隊）より主要経費（防衛関係費）のほうが広いことがあるので、区分の名前をはっきり書く */}
        <p className="pjc-note">{catsNote(names, sum, amount)}</p>
        {special && <p className="pjc-special">{special}</p>}
      </details>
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
      <RsCredit source={index.source} />
    </div>
  );
}
