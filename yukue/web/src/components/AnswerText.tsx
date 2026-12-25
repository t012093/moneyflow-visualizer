/**
 * 「AIに聞く」の答えの文。行ごとに、文節の切れ目で折る（Ja）。「・」の行は、本物の一覧（ul）にして、折れた行も印の右にそろえる。
 * 行と行のあいだには、もとの文と同じ改行の字を残す（要素の外の改行は、画面には出ない。コピーした文も、もとの文のまま）
 */
import { Fragment, memo, type ReactNode } from 'react';
import { answerBlocks, type AnswerLine } from '../lib/answerLines.ts';
import { PHONES, telHref } from '../lib/phones.ts';
import { HeldText } from './KeepDates.tsx';
import { Ja } from './Kit.tsx';

/** 相談先の電話番号：押すと、電話をかけられる */
const call = (n: string) => (
  <a className="bub-tel" href={telHref(n)} aria-label={`${n} に電話をかける`}>
    {n}
  </a>
);

/** 1行。少しずつ届くあいだ、変わらない行は描き直さない */
const Line = memo(function Line({ mark, text }: AnswerLine) {
  if (!mark && !text.trim())
    return (
      <div className="bub-l bub-e">
        <br />
      </div>
    );
  return (
    <div className={mark ? 'bub-l bub-h' : 'bub-l'}>
      {mark && <span className={/^\d/.test(mark) ? 'bub-m bub-n' : 'bub-m'}>{mark}</span>}
      {text.search(PHONES) < 0 ? <Ja text={text} /> : <HeldText text={text} whole={PHONES} as={call} />}
    </div>
  );
});

/** 並びのあいだに、改行の字を置く */
const lines = <T,>(all: readonly T[], one: (x: T) => ReactNode): ReactNode =>
  all.map((x, i) => (
    <Fragment key={i}>
      {i > 0 && '\n'}
      {one(x)}
    </Fragment>
  ));

export function AnswerText({ text }: { text: string }) {
  return (
    <div className="bub bub-a">
      {lines(answerBlocks(text.trimEnd()), b =>
        b.kind === 'line' ? (
          <Line {...b.line} />
        ) : (
          // 印（list-style）を消した一覧を、Safari は一覧と読まないので、役割を書いておく
          <ul role="list">
            {lines(b.items, item => (
              <li>{lines(item, l => <Line {...l} />)}</li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
