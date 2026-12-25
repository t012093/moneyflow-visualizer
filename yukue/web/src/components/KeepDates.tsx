/**
 * 1行の文の中で、途中で折らないことば（日付・短いかっこ書き・年度・残りの日数）。
 * 政策の動きの小さな印（components/UpdateBits.tsx）と、制度の手順の期限の1文（components/CutLine.tsx）の両方で使うので、
 * どちらからも読み込める、この小さなファイルに置く。形（.up-nw と ja-t）は styles.css。
 */
import { createElement, Fragment, type ReactNode } from 'react';
import { heldPhrases, tie } from '../lib/phrase.ts';

/**
 * 途中で折らないことば：短いかっこ書き（「（様式4）」「（あと12日）」。中が10字まで）と、
 * 日付（「12月15日（火）」「2027年1月8日（金）」。曜日と、すぐあとの時刻「17時」「7:05」まで。書き方は lib/dates.ts の dayText）と、
 * 和暦の年・年度（「令和8年度」「令和8年度（2026年度）」）と、残りの日数（「あと12日」）
 */
const WHOLE =
  /（[^（）]{1,10}）|(?:\d{4}年)?\d{1,2}月\d{1,2}日(?:（[日月火水木金土]）)?(?:\d{1,2}(?::\d{2}|時(?:\d{1,2}分)?))?|(?:令和|平成)(?:\d+|元)年度?(?:（\d{4}年度?）)?|あと\d+日/g;

/** 1つのまとまり：ブラウザーが自分で折る記号の所（lib/phrase.ts の tie）と、tail の前の2字は、離さない（<ja-t>）。Kit.tsx の Ja も使う */
export function Piece({ text, tail }: { text: string; tail?: ReactNode }) {
  const at = tail ? Math.min(tie(text), Math.max(0, text.length - 2)) : tie(text);
  return (
    <>
      {at > 0 && text.slice(0, at)}
      {(at < text.length || tail) && createElement('ja-t', null, text.slice(at), tail)}
    </>
  );
}

/**
 * 文節で折る文（Kit.tsx の Ja と同じ切れ目）。whole に合うことばは、className の囲みに入れて途中で折らず、うしろの助詞も離さない
 * （「（7日前）に」。離すと、行が「に」で始まる）。文の字はそのまま（読み上げ・コピーも同じ）
 * tail は、終わりの字と離さずに続けるもの（外のサイトの矢印。Ja と同じ）。囲みのかわりに、ほかの要素（リンクなど）にするときは as で
 */
export function HeldText({ text, whole, className, as, tail }: { text: string; whole: RegExp; className?: string; as?: (word: string) => ReactNode; tail?: ReactNode }) {
  const all = heldPhrases(text, whole);
  return (
    <>
      {all.map((bits, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {bits.map((b, k) => {
            const end = i === all.length - 1 && k === bits.length - 1 ? tail : undefined;
            if (b.word !== undefined) {
              const held = b.text.slice(0, b.word);
              const word = as ? as(held) : <span className={className}>{held}</span>;
              return b.word < b.text.length || end ? createElement('ja-t', { key: k }, word, b.text.slice(b.word), end) : <Fragment key={k}>{word}</Fragment>;
            }
            return <Piece key={k} text={b.text} tail={end} />;
          })}
        </Fragment>
      ))}
    </>
  );
}

/** 1行の文を文節で折り、その中の短いかっこ書きと日付と年度と残りの日数は途中で折らない（狭い画面で「12月 / 15日」「（様式 / 4）」「令和 / 8年度」と分けない） */
export function KeepDates({ text, tail }: { text: string; tail?: ReactNode }) {
  return <HeldText text={text} whole={WHOLE} className="up-nw" tail={tail} />;
}
