/**
 * お金の流れの内訳（主要経費）に置く、その区分の大きな事業。
 * 行政事業レビューのシートで、その主要経費に入れられている事業を、今年度の当初予算（一般会計と特別会計の合計）の大きい順に数件、
 * 一般会計と特別会計の濃さを分けた太い線つきで出す。特別会計から払う事業には印を付ける（予算の資料の一般会計の金額とはくらべられないため）。
 * 並びは、事業の数 → 線つきの一覧 → 1行の断り書き（一般会計の分が予算の資料と合うか。数え方のちがいと特別会計のことはたたむ）→ 区分ごとの一覧へ → 出典。
 * 予算の資料の金額（amount）を渡すと、この区分の事業の一般会計の分の合計とくらべる（数え方がちがう資料なので、合うとはかぎらない）。
 * 読み込み中・読み込めないとき（ファイルが無いときも同じ）も、この部品の中で小さく知らせる（1行。
 * 読めなかったときは、どの画面とも同じ1行：components/FileNote.tsx の LoadFailed の line）。
 */
import type { CSSProperties, ReactNode } from 'react';
import { loadRsIndex, useLazy } from '../data/lazy.ts';
import { fyLabel } from '../lib/dates.ts';
import { accountKind, barPct, catsLine, catsNote, count, ministryNames, projectsArg, projectsOfCats, specialNote, type ProjectRow } from '../lib/projects.ts';
import { splitAmount } from '../lib/money/amounts.ts';
import { fmtYen } from '../lib/yen.ts';
import { routeHref } from '../state/route.ts';
import { Figure } from './flow/River.tsx';
import { Fold, Ja, P } from './Kit.tsx';
import { LazyFailure, RsCredit, rowsOf, useLazyHeld } from './RsBits.tsx';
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

/** 読み込み中の文字の形（文字は見せず、行ごとに薄い帯にする） */
const T = ({ children }: { children: string }) => <span className="cats-skt">{children}</span>;

/**
 * 読み込み中。届いたあとと同じ並び・同じ文字の大きさ（cats.css で、同じ決まりを使う）で形だけを出し、届いても下の内容が動かないようにする。
 * 文字は透明で、読み上げない。事業の名前・数・断り書きはまだ分からないので、同じくらいの長さの仮の文字で場所をとる。
 * 届いたあとの部品（.cats-head・.cats-list など）とは別の名前にして、読み込み中を届いたものと取りちがえないようにする
 */
function Skeleton({ limit, names }: { limit: number; names: readonly string[] }) {
  return (
    <div className="cats cats-loading" role="status" aria-label="事業の一覧を読み込んでいます">
      <div className="cats-sk-head" aria-hidden="true">
        <p className="cats-sk-count">
          <span className="n">
            <T>000</T>
          </span>
          <small>
            <T>事業</T>
          </small>
        </p>
        <p className="cats-sk-top">
          <T>{`予算（一般会計と特別会計）の大きい順に${limit}つ`}</T>
        </p>
        <p className="cats-sk-key">
          <T>一般会計　特別会計</T>
        </p>
      </div>
      <ul className="cats-sk-list" aria-hidden="true">
        {Array.from({ length: limit }, (_, i) => (
          <li key={i}>
            <span className="cats-sk-row">
              <span className="cats-n">
                <T>{i % 2 ? '事業の名前と事業' : '事業の名前と事業の名前'}</T>
              </span>
              <span className="cats-v">
                <span className="n">
                  <T>0,000</T>
                </span>
              </span>
              <span className="cats-m">
                <T>府省の名前</T>
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="cats-sk-foot" aria-hidden="true">
        <p className="cats-sk-line">
          <T>足しても、上の予算額とは合いません。</T>
        </p>
        <p className="cats-sk-fold">
          <T>数え方のちがい</T>
        </p>
        <ul className="cats-sk-links">
          {names.map(name => (
            <li key={name}>
              <T>{`${name}の事業を、予算の大きい順にすべて見る（000）`}</T>
            </li>
          ))}
        </ul>
        <p className="cats-sk-credit">
          <T>出典：行政事業レビュー見える化サイト（https://rssystem.go.jp）。ゆくえで集計し、表示のために加工しています。</T>
        </p>
      </div>
    </div>
  );
}

/** 事業1つ：名前、予算、府省と会計。行の下の太い線は、いちばん大きい事業とくらべた予算（濃いほうが一般会計、薄いほうが特別会計） */
function Project({ row, max, ministry }: { row: ProjectRow; max: number; ministry: string }) {
  const { p } = row, kind = accountKind(p);
  const line = { '--g': `${barPct(Math.max(0, p.g), max)}%`, '--s': `${barPct(Math.max(0, p.b - p.g), max)}%` } as CSSProperties;
  const words: ReactNode[] = [kind === 'special' ? <b key="k">特別会計のみ</b> : kind === 'part' ? <b key="k">一部 特別会計</b> : null, ministry, kind === 'part' ? `うち一般会計 ${fmtYen(p.g)}` : null].filter(Boolean);
  return (
    <li>
      <a className="cats-row" href={routeHref('project', p.id)}>
        <span className="cats-n">{row.name}</span>
        <span className="cats-v">
          <Figure a={splitAmount(fmtYen(p.b))} />
        </span>
        <span className="cats-m">
          {words.map((w, i) => (
            <span key={i}>{w}{i < words.length - 1 && '、'}</span>
          ))}
        </span>
        <span className="cats-bar" aria-hidden="true" style={line}>
          {p.g > 0 && <i />}
          {p.b > p.g && <i className="is-sp" />}
        </span>
      </a>
    </li>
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
      <div className="cats is-failed">
        <LazyFailure state={ix} what="事業の一覧" size="line" />
      </div>
    );

  const index = ix.value;
  const sum = projectsOfCats(rowsOf(index), names, limit);
  const ministry = ministryNames(index);
  const max = sum.top.reduce((m, r) => Math.max(m, r.p.b), 0);
  const special = specialNote(sum);

  return (
    <div className="cats">
      <div className="cats-left">
        {sum.count === 0 ? (
          <P className="cats-none">この使いみちに入れられている事業は、レビューのシートにはありません。</P>
        ) : (
          <p className="cats-head">
            <span className="n">{count(sum.count)}</span>
            <small>事業</small>
          </p>
        )}
        {sum.top.length > 0 ? (
          <>
            <P className="cats-top">{`予算（一般会計と特別会計）${sum.top.length > 1 ? `の大きい順に${sum.top.length}つ` : ''}`}</P>
            {/* 線の色の説明。一覧があればいつも出す（読み込み中の形と同じ高さにして、届いたときに下が動かないように）。使っている色だけを並べる */}
            <p className="cats-key" aria-hidden="true">
              {sum.top.some(r => r.p.g > 0) && <span>一般会計</span>}
              {sum.top.some(r => r.p.b > r.p.g) && <span className="is-sp">特別会計</span>}
            </p>
          </>
        ) : (
          sum.count > 0 && <P className="cats-none">{`ここに入る事業には、${fyLabel(index.sheetYear)}の当初予算がありません。`}</P>
        )}
      </div>
      {sum.top.length > 0 && (
        <ol className="cats-list">
          {sum.top.map(r => (
            <Project key={r.p.id} row={r} max={max} ministry={ministry.get(r.p.m) ?? ''} />
          ))}
        </ol>
      )}
      <div className="cats-foot">
        {/* 2つの資料は数え方がちがう。合うかどうかを1行で言い、合計の数字と特別会計のことはたたむ */}
        <P className="cats-line">{catsLine(sum, amount)}</P>
        <Fold className="cats-fold" label={special ? '数え方のちがいと、特別会計のこと' : '数え方のちがい'}>
          {/* 内訳の項目（例：陸上自衛隊）より主要経費（防衛関係費）のほうが広いことがあるので、区分の名前をはっきり書く */}
          <P className="cats-note">{catsNote(names, sum, amount)}</P>
          {special && <P className="cats-special">{special}</P>}
        </Fold>
        <ul className="cats-links">
          {sum.perCat.map(c => (
            <li key={c.name}>
              <a href={routeHref('projects', projectsArg({ c: c.name }))}>
                <Ja text={`${c.name}の事業を、予算の大きい順にすべて見る（${count(c.count)}）`} />
              </a>
            </li>
          ))}
        </ul>
        <RsCredit source={index.source} />
      </div>
    </div>
  );
}
