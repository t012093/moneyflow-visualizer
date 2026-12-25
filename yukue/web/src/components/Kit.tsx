/**
 * 画面の骨組み。どの画面も、同じ順・同じ形にする（形は styles/kit.css、決まりは docs/design.md）：
 *   Band    … いちばん上の帯。その画面の答えを、大きな数の入った1文で。左に画面の名前と中のメニュー（Local）、右にいちばんの操作
 *   Section … 節。左の列に見出しと数、右の列に中身
 *   Row     … 一覧の行。いつまで（When）／名前とだれのため／金額／ボタン、の順。ボタンは、どの画面でも右はしの同じ列
 *   Num     … 大きな数と、離さない単位
 *   Prog    … いくつのうち、いくつ
 *   Nums    … ならんだ大きな数（くらべた結果など）
 *   Fold    … 1行のことばを押すと開く、くわしい中身
 *   P・Ja   … 文節の切れ目でだけ折る段落・文（帯の答え・見出し・行の名前などは、渡した文字を、ここが同じように折る）
 * 中身（何を数えるか・何を行にするか）は、それぞれの画面が決める。ここは形だけ
 */
import { Children, createElement, Fragment, isValidElement, useId, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import type { DueView } from '../lib/due.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { folds, phrases, tie } from '../lib/phrase.ts';
import { Ic } from './Icons.tsx';
import { sideRow } from './sideRow.ts';
import { focusQuietly } from './viewFocus.ts';

/** 1より小さい・大きい割合を、線の長さ（0〜100%）に収める */
const pct = (share: number): string => `${Math.round(Math.min(1, Math.max(0, Number.isFinite(share) ? share : 0)) * 1000) / 10}%`;

/**
 * 文節の切れ目に折れ目（<wbr>）を置いた文。切れ目は lib/phrase.ts が決めるので、どのブラウザーでも同じ所で折れる
 * （Safari と Firefox には、文節で折る CSS が無い）。ブラウザーが自分で折る記号の所は、離さない（<ja-t>。lib/phrase.ts の tie）。
 * <span> にしないのは、それぞれの部品の span への決まり（字の大きさ・行を分ける）に当たらないように。
 * 字はそのまま（読み上げ・コピー・検索も同じ）。
 * 置いた先は、字のあいだで折らない所になる（styles/kit.css の :has(>wbr) の決まり）。title は、制度や発表の題（漢字の長い並びがあるもの）。
 * 長めのかっこ書き（「（出生時両立支援コースほか）」）は、ひとまとまりの箱（<ja-b>）に入れる：箱ごと次の行へ送り、列がその箱より細いときだけ、中の切れ目で折れる。
 * tail は、終わりの字と離さずに続けるもの（外のサイトの矢印。離れると、矢印だけの行ができる）
 */
export function Ja({ text, title = false, tail }: { text: string; title?: boolean; tail?: ReactNode }) {
  const ps = phrases(text, title);
  return (
    <>
      {ps.map((p, i) => {
        const end = i === ps.length - 1 ? tail : undefined;
        const parts = folds(p);
        return (
          <Fragment key={i}>
            {i > 0 && <wbr />}
            {parts.length > 1
              ? createElement('ja-b', null, ...parts.flatMap((q, k) => [k > 0 && <wbr key={k} />, <Piece key={`p${k}`} text={q} tail={k === parts.length - 1 ? end : undefined} />]))
              : <Piece text={p} tail={end} />}
          </Fragment>
        );
      })}
    </>
  );
}

/** 1つのまとまり：ブラウザーが自分で折る記号の所と、tail の前の2字は、離さない */
function Piece({ text, tail }: { text: string; tail: ReactNode }) {
  const at = tail ? Math.min(tie(text), Math.max(0, text.length - 2)) : tie(text);
  return (
    <>
      {at > 0 && text.slice(0, at)}
      {(at < text.length || tail) && createElement('ja-t', null, text.slice(at), tail)}
    </>
  );
}

/** 文字のところを、文節で折る（Ja）。まとまり（<>…</>）の中の文字も。要素（数・太い字・リンク）は、そのまま */
function phrased(node: ReactNode, title = false): ReactNode {
  if (typeof node === 'string') return <Ja text={node} title={title} />;
  if (Array.isArray(node)) return Children.map(node, c => phrased(c, title));
  if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment) return Children.map(node.props.children, c => phrased(c, title));
  return node;
}

/** 文節で折る段落（帯の支える文 k-sup、何も無いときの k-empty、名前の下の1行 k-state など） */
export function P({ children, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return <p {...rest}>{phrased(children)}</p>;
}

/**
 * 大きな数（Outfit）と、離さない前後のことば：「あと」8「日。」。数は3けたごとに「,」を入れる。
 * あとのことばが長いとき（「27の制度とくらべます。」）は、数につづく文節（「の」）だけを離さず、そのあとは文節の切れ目で折る
 */
export function Num({ n, before, after = '' }: { n: number | string; before?: string; after?: string }) {
  const shown = typeof n === 'number' ? n.toLocaleString('ja-JP') : n;
  const first = after && (phrases(shown + after)[0] ?? '').slice(shown.length);
  const held = first || after;
  const rest = after.slice(held.length);
  return (
    <>
      <span className="nb">
        {before}
        <span className="n">{shown}</span>
        {held}
      </span>
      {rest && (
        <>
          <wbr />
          <Ja text={rest} />
        </>
      )}
    </>
  );
}

/** この画面の節へ移る：節の見出しへフォーカスを移し、節が見える所まで動かす（アドレスの # は画面の切り替えに使うので、変えない） */
export function jumpTo(id: string): void {
  const sec = document.getElementById(id);
  if (!sec) return;
  const head = sec.querySelector<HTMLElement>('h2, h3') ?? sec;
  focusQuietly(head);
  sec.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

/* ---------- 帯 ---------- */

/** 帯の下のふち：細い弧の [線の色の番号, 太さ, 濃さ]（上から） */
const RIM: readonly (readonly [number, number, number])[] = [
  [3, 2.2, 1],
  [4, 1.4, 1],
  [2, 2, 1],
  [5, 1.3, 0.8],
  [2, 1.9, 0.9],
  [4, 1.3, 0.6],
  [2, 1.6, 0.8],
  [3, 1.2, 0.5]
];
/** 弧：左右のはしの高さ edge と、まん中の高さ mid */
const arc = (edge: number, mid: number): string => `0 ${+edge.toFixed(1)}Q720 ${+(2 * mid - edge).toFixed(1)} 1440 ${+edge.toFixed(1)}`;

/** 帯の下のふち。この画面で、何も測らない線は、ここだけ */
export function Rim() {
  return (
    <svg className="k-rim" viewBox="0 0 1440 96" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path className="is-ground" d={`M1440 105H0V${arc(50, 92).slice(2)}z`} />
      {RIM.map(([k, w, o], i) => (
        <path key={i} className={`k${k}`} strokeWidth={w} strokeOpacity={o} d={`M${arc(50 - i * 6.4, 92 - i * 4.2)}`} />
      ))}
    </svg>
  );
}

/** 帯の中のメニューの1つ */
export interface LocalItem {
  /** この項目の id（「戻る」で、押した所へフォーカスをもどすため。lib のどれかの名前と重ならないもの） */
  id?: string;
  /** 名前と、電話の幅での短い名前 */
  label: string;
  short?: string;
  /** 横に出す数と、読み上げで添える単位（はじめは「件」） */
  n?: number | string;
  unit?: string;
  /** この画面の節（id）へ移る */
  to?: string;
  /** ほかのアドレスへ */
  href?: string;
  /** 切りかえ：いまえらんでいるか。押したときにすること */
  on?: boolean;
  go?: () => void;
}

/** えらんでいるもののとなりに見せておく幅（まだ続きがあると分かるように） */
const LOCAL_EDGE = 40;

/**
 * 帯の中のメニュー。この画面の節へ移る（to）、ほかのアドレスへ（href）、画面の中の切りかえ（on と go）のどれか。
 * 切りかえだけのものは、案内（nav）ではなく、まとまり（group）として名前を付ける。電話の幅では、横に流れる1列になる
 * （続きのある側をうすくすることと、キーボードで移った項目を見せることは、sideRow.ts）
 */
export function Local({ items, label, className }: { items: readonly LocalItem[]; label: string; className?: string }) {
  const row = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => (row.current ? sideRow(row.current) : undefined), [items.length]);
  const on = items.findIndex(x => x.on);
  // 横に流れる幅で、いまえらんでいるものが列の外に隠れないようにする（列の中だけを動かす）。
  // 件数や書体があとから届いて、項目の幅が変わったときも
  useLayoutEffect(() => {
    const ul = row.current;
    const li = ul?.children[on];
    if (!ul || !li) return;
    const show = (): void => {
      if (ul.scrollWidth <= ul.clientWidth) return;
      const [b, r] = [li.getBoundingClientRect(), ul.getBoundingClientRect()];
      const by = b.right > r.right - LOCAL_EDGE ? b.right - r.right + LOCAL_EDGE : b.left < r.left + LOCAL_EDGE ? b.left - r.left - LOCAL_EDGE : 0;
      if (by) ul.scrollTo({ left: ul.scrollLeft + by, behavior: 'instant' });
    };
    show();
    const sizes = new ResizeObserver(show);
    for (const el of [ul, ...ul.children]) sizes.observe(el);
    return () => sizes.disconnect();
  }, [on, items.length]);
  const inner = (x: LocalItem): ReactNode => (
    <>
      {x.short ? (
        <>
          <span className="k-long">{x.label}</span>
          <span className="k-local-s">{x.short}</span>
        </>
      ) : (
        x.label
      )}
      {x.n !== undefined && (
        <span className="n">
          {typeof x.n === 'number' ? x.n.toLocaleString('ja-JP') : x.n}
          <span className="sr">{x.unit ?? '件'}</span>
        </span>
      )}
    </>
  );
  const list = (
    <ul className="k-local" ref={row}>
      {items.map(x => (
        <li key={x.label}>
          {x.href ? (
            <a id={x.id} href={x.href} aria-current={x.on ? 'page' : undefined}>
              {inner(x)}
            </a>
          ) : (
            <button id={x.id} type="button" aria-pressed={x.on} onClick={x.go ?? (() => x.to && jumpTo(x.to))}>
              {inner(x)}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
  return items.every(x => x.go && x.on !== undefined) ? (
    <div className={className} role="group" aria-label={label}>
      {list}
    </div>
  ) : (
    <nav className={className} aria-label={label}>
      {list}
    </nav>
  );
}

interface BandProps {
  /** 画面の名前（この画面に1つの h1） */
  title: ReactNode;
  /** 画面の名前の下のメニュー（Local） */
  local?: ReactNode;
  /** 答えの上の題（申請の準備の、制度の名前など）。文字なら p.k-top に入れ、要素なら、そのまま置く（見出しにするとき：h2.k-top） */
  top?: ReactNode;
  /** 答え：大きな数の入った1文 */
  answer?: ReactNode;
  /** 答えの下の、支える文（p.k-sup。2行まで） */
  support?: ReactNode;
  /** 右の列：いちばんの操作（.btn を1つ、ことばのボタン .lnk を1つまで） */
  action?: ReactNode;
  /** 支える文の下に置くもの（さがす欄など） */
  children?: ReactNode;
  className?: string;
  /** 答えと支える文の入れ物に付けるもの（id・tabIndex・aria-live・aria-label など） */
  block?: HTMLAttributes<HTMLDivElement> & Partial<Record<`data-${string}`, string>>;
}

export function Band({ title, local, top, answer, support, action, children, className, block }: BandProps) {
  return (
    <header className={className ? `k-band ${className}` : 'k-band'}>
      <div className="k-g">
        <div className="k-band-h">
          <h1>{phrased(title)}</h1>
          {local}
        </div>
        <div className={action ? 'k-band-a' : 'k-band-a is-wide'}>
          <div {...block}>
            {typeof top === 'string' ? <P className="k-top">{top}</P> : top}
            {answer && <P className="k-ans">{answer}</P>}
            {support}
            {children}
          </div>
          {action && <div className="k-band-b">{action}</div>}
        </div>
      </div>
      <Rim />
    </header>
  );
}

/* ---------- 節 ---------- */

interface SectionProps {
  /** 節の id（帯のメニューの行き先）。見出しの id は「id-h」（headId で変えられる） */
  id: string;
  title: ReactNode;
  headId?: string;
  headClass?: string;
  /** 見出しの下の大きな数と、その単位（はじめは「件」）。live は、操作で変わる数（変わったら読み上げる） */
  n?: number | string | undefined;
  unit?: string;
  live?: boolean;
  /** 見出しの下の、1〜2行の説明（線が何を測っているか・いつの数か） */
  note?: ReactNode;
  /** 見出しの列の、説明の下に置くもの */
  side?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** 節の数の大きさ：左の列（248px。せまい段では200px）に、単位まで入るように、字の数で決める（「5,826」は5字、「19,632」は6字） */
const countClass = (n: number | string): string => {
  const len = (typeof n === 'number' ? n.toLocaleString('ja-JP') : n).length;
  return len > 5 ? 'k-cnt is-xl' : len > 4 ? 'k-cnt is-l' : 'k-cnt';
};

export function Section({ id, title, headId = `${id}-h`, headClass, n, unit = '件', live, note, side, children, className }: SectionProps) {
  return (
    <section className={className ? `k-sec ${className}` : 'k-sec'} id={id} aria-labelledby={headId}>
      <div className="k-g">
        <div className="k-side">
          <h2 id={headId} className={headClass}>
            {phrased(title, true)}
          </h2>
          {n !== undefined && (
            <p className={countClass(n)} role={live ? 'status' : undefined}>
              <Num n={n} after={unit} />
            </p>
          )}
          {note && <P className="k-note">{note}</P>}
          {side}
        </div>
        <div className="k-b">{children}</div>
      </div>
    </section>
  );
}

/* ---------- 行 ---------- */

/** 行の並び。順番に意味があるもの（締切の近い順など）は ol（ordered） */
export function Rows({ children, ordered = false, label, className }: { children: ReactNode; ordered?: boolean; label?: string; className?: string }) {
  const cls = className ? `k-rows ${className}` : 'k-rows';
  return ordered ? (
    <ol className={cls} aria-label={label}>
      {children}
    </ol>
  ) : (
    <ul className={cls} aria-label={label}>
      {children}
    </ul>
  );
}

interface WhenProps {
  /** ことばで言うとき（「成立」「受付終了」「きょう」）。無ければ、数（n）か、日付そのもの（day。ずっと先の締切・日ごとの節の日） */
  word?: ReactNode;
  n?: number | string | undefined;
  day?: string | undefined;
  before?: string;
  after?: string;
  /** 日付（太い字）と、そのあとのことば（「15時まで」） */
  date?: ReactNode;
  rest?: ReactNode;
  /** 日付の下にもう1行（締切より前の、手順の期限など） */
  children?: ReactNode;
  className?: string;
}

/**
 * 列に置く日付：折ってよいのは「2027年」のあとだけ（月・日・曜日は、いつも1つのまとまり。docs/dates.md）。
 * 今年の日付（年が付かない）は、1行のまま
 */
export function DayInColumn({ text }: { text: string }) {
  const m = /^(\d{4}年)(.+)$/.exec(text);
  return m ? (
    <>
      <span className="nb">{m[1]}</span>
      <wbr />
      <span className="nb">{m[2]}</span>
    </>
  ) : (
    <span className="nb">{text}</span>
  );
}

/** いちばん左の列（広い画面で174px）の1行に入る、「1月17日（日）17時まで」の字数。これより長いものを箱にすると、3行に分かれる */
const DAY_REST_FITS = 13;

/**
 * 列に置く日付（太い字）と、そのあとのことば（「まで」「17時まで」）。月・日・曜日とそのあとは、ひとまとまりにして、
 * 「2027年」だけを前の行に残してよい（日付のあとの「まで」だけの行を作らない）。ほかのことばは、列が細いときだけ、その前で折れる
 */
export function DayAndRest({ date, rest }: { date: string; rest: string }) {
  const [, year = '', day = date] = /^(\d{4}年)?(.+)$/.exec(date) ?? [];
  const d = <b className="nb">{day}</b>;
  return (
    <>
      {year && (
        <>
          <b className="nb">{year}</b>
          <wbr />
        </>
      )}
      {rest === 'まで' ? (
        <span className="nb">
          {d}
          {rest}
        </span>
      ) : day.length + rest.length > DAY_REST_FITS ? (
        <>
          {d}
          <wbr />
          <span className="nb">{rest}</span>
        </>
      ) : (
        createElement('ja-b', null, d, <wbr />, <span className="nb">{rest}</span>)
      )}
    </>
  );
}

/** 行のいちばん左：いつまで。大きな数（「あと2日」。3けたからは、列に入る大きさに）か、ことばか、日付そのもの。その下に日付 */
export function When({ word, n, day, before = 'あと', after = '日', date, rest, children, className }: WhenProps) {
  return (
    <div className={className ? `k-when ${className}` : 'k-when'}>
      {word !== undefined ? (
        <p className="k-days is-word">{typeof word === 'string' ? <Ja text={word} /> : word}</p>
      ) : day !== undefined ? (
        <p className="k-days is-word is-day">
          <DayInColumn text={day} />
        </p>
      ) : (
        <p className={String(n ?? '').length > 2 ? 'k-days is-long' : 'k-days'}>{n !== undefined && <Num n={n} before={before} after={after} />}</p>
      )}
      {(date || rest) && (
        <p className="k-date">
          {typeof date === 'string' && typeof rest === 'string' ? (
            <DayAndRest date={date} rest={rest} />
          ) : (
            <>
              {date && <b>{typeof date === 'string' ? <DayInColumn text={date} /> : date}</b>}
              {rest && (date ? <span className="nb">{rest}</span> : rest)}
            </>
          )}
        </p>
      )}
      {children}
    </div>
  );
}

/** 締切の見せ方（lib/due.ts）を、行の「いつまで」・朱・残りの日数の線に：<Row {...dueRow(programDue(p, today))} name=… /> */
export const dueRow = (d: DueView): Pick<RowProps, 'when' | 'soon' | 'line'> => ({
  when: <When word={d.word} n={d.n} day={d.day} date={d.date} rest={d.rest} />,
  soon: d.soon,
  line: d.line
});

interface RowProps extends Omit<HTMLAttributes<HTMLLIElement>, 'id'> {
  id?: string | undefined;
  /** いつまで（When）。渡さなければ、列ごと無い（null は、列だけ空ける） */
  when?: ReactNode;
  /** 名前（見出しの中身）。nameId は見出しの id で、行の読み上げの名前になる。level は見出しの段（小見出し h3 の下の行は 4） */
  name: ReactNode;
  nameId?: string;
  level?: 3 | 4;
  /** だれのため・どんなものか */
  sub?: ReactNode;
  /** 金額。公表されていないときは、noAmount にその言い方（「上限額は公募要領で」） */
  amount?: ReactNode;
  noAmount?: ReactNode;
  /** 名前の下に置くもの（進みぐあい・くわしくのボタン） */
  mid?: ReactNode;
  /** 右はしの列：ボタン1つと、その下のことばのボタン。渡さなければ、列ごと無い（null は、列だけ空ける） */
  act?: ReactNode;
  /** 行のつづき（くわしく・経過）：名前の列から右はしまで */
  more?: ReactNode;
  /** 下の区切りの上に引く、測る線の長さ（0〜1）。測らない行では付けない */
  line?: number | undefined;
  /** もうすぐ（朱） */
  soon?: boolean;
  /** 金額の列を使わず、名前の列を広く取る（法案・予算） */
  wide?: boolean;
  /** 行のどこを押しても、名前のリンクかボタン（Go）が動く。ほかの押せるものは、その上に重なる */
  go?: boolean;
}

export function Row({ when, name, nameId, level = 3, sub, amount, noAmount, mid, act, more, line, soon, wide, go, className, style, ...rest }: RowProps) {
  const H = level === 4 ? 'h4' : 'h3';
  const cls = ['k-row', soon && 'is-soon', wide && 'is-law', when === undefined && 'no-when', act === undefined && 'no-act', go && 'is-go', className].filter(Boolean).join(' ');
  return (
    <li className={cls} style={line === undefined ? style : ({ ...style, '--l': pct(line) } as CSSProperties)} aria-labelledby={nameId} {...rest}>
      {when === null ? <div className="k-when" /> : when}
      <div className="k-name">
        <H id={nameId}>{phrased(name, true)}</H>
        {sub && <P className="k-sub">{sub}</P>}
        {mid}
      </div>
      {!wide && <p className={amount ? 'k-amt' : 'k-amt is-none'}>{phrased(amount || noAmount, true)}</p>}
      {act !== undefined && <div className="k-act">{act}</div>}
      {more}
      {line !== undefined && <i className="k-line" aria-hidden="true" />}
    </li>
  );
}

type GoProps = { children: ReactNode; className?: string; id?: string } & ({ href: string; onClick?: () => void } | { onClick: () => void; open: boolean; controls: string; href?: undefined });

/** 行の名前：行全体（<Row go>）を押せるようにする、リンクか、行を開くボタン */
export function Go({ children, className, id, ...to }: GoProps) {
  const cls = className ? `k-go ${className}` : 'k-go';
  const name = phrased(children, true);
  return to.href !== undefined ? (
    <a className={cls} id={id} href={to.href} onClick={to.onClick}>
      {name}
    </a>
  ) : (
    <button className={cls} id={id} type="button" aria-expanded={to.open} aria-controls={to.controls} onClick={to.onClick}>
      {name}
    </button>
  );
}

interface MoreButtonProps {
  open: boolean;
  /** 開いた中身（MoreArea）の id */
  controls: string;
  onClick: () => void;
  /** 行の名前（読み上げで、どの行のものかも言う） */
  of?: string;
  /** 閉じているときのことば（はじめは「くわしく」）と、開いているときのことば */
  children?: ReactNode;
  close?: ReactNode;
  id?: string;
}

/** 行の「くわしく」：名前の下のことばのボタン。開いた中身は、行のつづき（MoreArea）に出す */
export function MoreButton({ open, controls, onClick, of, children = 'くわしく', close = 'とじる', id }: MoreButtonProps) {
  return (
    <button className="lnk k-more-b" id={id} type="button" aria-expanded={open} aria-controls={controls} onClick={onClick}>
      {open ? close : children}
      {of && <span className="sr">：{of}</span>}
    </button>
  );
}

/** 行のつづき：「くわしく」で開いた中身（閉じているあいだも、行き先として文書に置く） */
export function MoreArea({ id, open, label, children }: { id: string; open: boolean; label?: string; children: ReactNode }) {
  return (
    <div className="k-more" id={id} hidden={!open} role={label ? 'region' : undefined} aria-label={label}>
      {open && children}
    </div>
  );
}

/**
 * 押すと開く、くわしい中身：下線のことばのボタンと、開いた中身（閉じているあいだも文書に残す）。
 * rest は、一覧ののこりをたたむとき：ボタンを、ほかの一覧ののこりと同じ、ふちのボタンに（styles/kit.css の .k-rest）
 */
export function Fold({ label, children, className, rest = false }: { label: ReactNode; children: ReactNode; className?: string; rest?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={['k-fold', rest && 'k-rest', className].filter(Boolean).join(' ')}>
      <button className={rest ? 'btn btn-ghost k-fold-t' : 'k-fold-t'} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {label}
        <Ic name="chev" />
      </button>
      <div className="k-fold-b" id={id} hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/** ならんだ大きな数：ことばの下に、大きな数と単位（はじめは「件」）。href があれば、ことばがその行き先へのリンク */
export function Nums({ items, label }: { items: readonly { label: string; n: number | string; unit?: string; href?: string }[]; label?: string }) {
  return (
    <ul className="k-nums" aria-label={label}>
      {items.map(x => (
        <li key={x.label}>
          {x.href ? (
            <a href={x.href}>
              <Ja text={x.label} />
            </a>
          ) : (
            <Ja text={x.label} />
          )}
          <Num n={x.n} after={x.unit ?? '件'} />
        </li>
      ))}
    </ul>
  );
}

/** いくつのうち、いくつ（横にならんだ短い線）と、その読み（「書類は、4つのうち2つ」） */
export function Prog({ done, all, children }: { done: number; all: number; children: ReactNode }) {
  return (
    <p className="k-prog">
      <span className="k-seg" aria-hidden="true">
        {Array.from({ length: all }, (_, i) => (
          <i key={i} className={i < done ? 'is-on' : undefined} />
        ))}
      </span>
      <span>{children}</span>
    </p>
  );
}
