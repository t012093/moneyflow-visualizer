/**
 * 「ここには無い」と「条件に合うものが0件」の、ひとつの形（どの画面でも同じ出し方。読み込めなかったときは FileNote.tsx の LoadFailed）。
 *
 * NotHere：アドレスが指しているもの（記事・補助金・案件・項目・事業・支出先・制度・画面の名前）が、いまのデータに無いとき。
 *   ・page：画面がまるごと、そのものを見せる画面のとき（事業・支出先・申請の準備）。見出しとひとことと、行き先のボタン
 *   ・line：一覧の上の1行（政策の動き・制度をさがす・ウォッチ・お金の流れ・知らない画面の名前）。下の一覧は、いつもどおり使える
 *   どちらも、出たときに1回だけ、見えない「お知らせ」の欄で静かに読み上げる（components/viewFocus.ts の say）。
 *   読み込んでいるあいだと、読み込めなかったときは出さない（それぞれの画面が、待つ・LoadFailed を出す）。
 *   アドレスは、読む人がこの1行を見る前に書きかえない（それぞれの画面）。
 *
 * NoResults：絞り込み・さがす語に合うものが0件のとき。何で絞ったかを言い、いつも「条件を外す」を出す。
 *   読み上げの欄（role="status"）にはしない（打つたびに文が変わり、そのたびに同じ文を読み上げてしまう）。
 *   0件になったとき（0件のまま画面に来たときも）と、押してえらぶ条件が変わったときに1回だけ、打つ手が止まってから、
 *   見えない「お知らせ」の欄で文を読み上げる（say。打っていることばが変わっただけでは読み直さない：noResultsKey）。
 */
import { useEffect, useRef, type ReactNode } from 'react';
import type { AddressTarget, Way } from '../state/target.ts';
import { KeepDates } from './KeepDates.tsx';
import { P } from './Kit.tsx';
import { say } from './viewFocus.ts';

export type { Way } from '../state/target.ts';

const join = (...cls: (string | undefined | false)[]): string => cls.filter(Boolean).join(' ');

/** 読み上げる文：見出しの終わりに「。」を付けて、ひとことをつなぐ */
export const notHereSaid = (title: string, text?: string): string => `${title.replace(/。$/, '')}。${text ?? ''}`;

/**
 * 出たときに1回だけ読み上げる。画面が切り替わったときの読み上げ（App.tsx の useViewArrival。画面の名前）のあとに読むように、
 * いまの描き終わりのあとへ回す。同じ文のまま描き直しても、もう一度は読まない（文が変われば読む）
 */
function useSayOnce(text: string): void {
  useEffect(() => {
    const t = setTimeout(() => say(text), 0);
    return () => clearTimeout(t);
  }, [text]);
}

/**
 * level は、page のときの見出しの大きさ（画面の見出しが別にあるとき（申請の準備）は 2。既定は、画面の見出しになる 1）
 */
export function NotHere({
  title,
  text,
  ways,
  page,
  level = 1,
  className
}: {
  title: string;
  text?: string;
  ways: readonly Way[];
  page?: boolean;
  level?: 1 | 2;
  className?: string;
}) {
  useSayOnce(notHereSaid(title, text));
  if (page) {
    const H = level === 2 ? 'h2' : 'h1';
    return (
      <div className={join('state nh', className)} data-nh="page">
        <H>{title}</H>
        {text && <P>{text}</P>}
        <div className="state-act">
          {ways.map(w => (
            <a key={w.href} className="btn btn-ghost" href={w.href}>
              {w.label}
            </a>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className={join('nh nh-line', className)} data-nh="line">
      <p>
        <b>{title}</b>
        {text && (
          <span>
            <KeepDates text={text} />
          </span>
        )}
      </p>
      {ways.length > 0 && (
        <p className="nh-ways">
          {ways.map(w => (
            <a key={w.href} className="lnk" href={w.href}>
              {w.label}
            </a>
          ))}
        </p>
      )}
    </div>
  );
}

/** アドレスの1件が無いとき（state/target.ts の missing）の1行。ほかのときは何も出さない */
export function NotHereLine({ target, className }: { target: AddressTarget; className?: string }) {
  if (target.kind !== 'missing') return null;
  return <NotHere title={target.title} text={target.text} ways={target.ways} className={className} />;
}

/**
 * 0件のときの文：「」でくくった条件と、さがしたもの（「「税制」「閣議決定」に合う動きは、ありません。」）。
 * 条件が無いとき（はじめから0件）は、さがしたものだけを言う
 */
export function noResultsText(conds: readonly string[], what: string): string {
  const asked = conds.filter(Boolean).map(c => `「${c}」`).join('');
  return asked ? `${asked}に合う${what}は、ありません。` : `${what}は、ありません。`;
}

/** 打つ手が止まってから、0件を読み上げるまで（さがす画面・事業と支出先の件数の読み上げと同じ長さ） */
export const NO_RESULTS_SAY_DELAY = 900;

/**
 * 0件を読み直すかどうかを決める印：打っていることば（typed。conds の1つ）を除いた条件。
 * 印が変わったとき（押してえらぶ種類・分野・府省などが変わった）だけ読み直し、打っていることばが変わっても読み直さない
 */
export function noResultsKey(conds: readonly string[], typed?: string): string {
  const rest = conds.filter(Boolean);
  const i = typed ? rest.indexOf(typed) : -1;
  if (i >= 0) rest.splice(i, 1);
  return rest.join('\n');
}

/**
 * 0件の文を、出たとき（0件になったとき・0件で画面に来たとき）と、印（noResultsKey）が変わったときに1回だけ読み上げる。
 * どちらも、打つ手が止まってから（NO_RESULTS_SAY_DELAY）、そのときの文で読む。消えたら（条件をはずした・合うものが出た）読まない
 */
function useSayNoResults(text: string, key: string): void {
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (said.current === key) return;
    const t = setTimeout(() => {
      said.current = key;
      say(text);
    }, NO_RESULTS_SAY_DELAY);
    return () => clearTimeout(t);
  }, [text, key]);
}

/**
 * 0件の知らせ。conds は、いま効いている条件のことば（絞り込みの名前・さがす語）。onClear は、条件をすべてはずす。
 * typed は、conds のうち、欄に打っていることば（打つたびには読み上げない。useSayNoResults）。
 * 条件があるときは、いつも「条件を外す」を出す（はずすものが何も無いときだけ、押しても変わらないボタンは出さない）。
 * children は、文のあとに足すもの（ほかにさがせる所など）
 */
export function NoResults({
  conds,
  typed,
  what,
  onClear,
  clearLabel = '条件を外す',
  className,
  children
}: {
  conds: readonly string[];
  typed?: string;
  what: string;
  onClear: () => void;
  clearLabel?: string;
  className?: string;
  children?: ReactNode;
}) {
  const text = noResultsText(conds, what);
  useSayNoResults(text, noResultsKey(conds, typed));
  return (
    <div className={join('nr', className)}>
      <P className="nr-text">{text}</P>
      {children}
      {conds.some(Boolean) && (
        <button className="btn btn-ghost nr-clear" type="button" onClick={onClear}>
          {clearLabel}
        </button>
      )}
    </div>
  );
}
