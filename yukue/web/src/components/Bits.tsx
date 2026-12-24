/** あちこちで使う小さな部品。 */
import type { ReactNode } from 'react';
import { isHttps } from '../lib/updates.ts';
import type { SourceLink } from '../types.ts';
import { Ext } from './Icons.tsx';
import { Ja } from './Kit.tsx';

/**
 * 新しいタブで開くリンクに添える一言。読み上げだけで聞こえる（見た目は、リンクの横の外向きの矢印）。
 * 出典のリンク（SrcLink）が自分で言うので、ほかの所で同じ形のリンクを作るときも、これを使う（お金の流れ・さがす・つなぐの画面と同じことば）
 */
export const NEW_TAB = '（新しいタブで開きます）';
export function NewTab() {
  return <span className="sr">{NEW_TAB}</span>;
}

/** リンクの名前。文節で折る。.srcl は横に並べる箱（inline-flex）なので、1つにまとめる（分けたままだと、文節ごとの列になる） */
const Name = ({ text }: { text: string }) => (
  <span>
    <Ja text={text} title />
  </span>
);

/**
 * 外のページへのリンク（新しいタブで開く。読み上げでは、名前のあとに「（新しいタブで開きます）」）。
 * https:// で始まるものだけを出す（#:~:text= の付いたURLも、そのまま使う）。どの画面の出典のリンクも、これを使う
 */
export function SrcLink({ link }: { link: { name: string; url: string | null | undefined } }) {
  if (!isHttps(link.url)) return null;
  return (
    <a className="srcl" href={link.url} target="_blank" rel="noopener">
      <Name text={link.name} />
      <Ext />
      <NewTab />
    </a>
  );
}

/**
 * 公式のページへのリンク。形は SrcLink と同じ。name は、行の名前の要素のID（読み上げで、どの補助金・制度のリンクかが分かるように、説明に添える）
 */
export function OfficialLink({ link, name }: { link: SourceLink; name?: string }) {
  if (!isHttps(link.url)) return null;
  return (
    <a className="srcl" href={link.url} target="_blank" rel="noopener" aria-describedby={name}>
      <Name text={link.name} />
      <Ext />
      <NewTab />
    </a>
  );
}

/** 一次情報などのリンクの並び。出せるリンクが無ければ何も出さない */
export function SrcLinks({ links }: { links: readonly SourceLink[] }) {
  const ok = links.filter(l => isHttps(l.url));
  if (!ok.length) return null;
  return (
    <>
      {ok.map((l, i) => (
        <SrcLink key={`${i}:${l.url}`} link={l} />
      ))}
    </>
  );
}

/** 押すと切り替わる丸い札（絞り込み・選択肢）。えらんだものは塗り。value は、選択肢の値（data-v。画面の確かめが、ことばではなく値で押せるように） */
export function Chip(props: { pressed?: boolean; onClick: () => void; children: ReactNode; value?: string }) {
  return (
    <button className="chip" type="button" data-v={props.value} aria-pressed={props.pressed} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

/** 横に並んだ切り替え（単位、表示、制度の一覧）。どれか1つをえらぶ */
export function Seg<T extends string>(props: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  labelledBy?: string;
  label?: string;
  /** 狭い画面で入りきらないときに、折り返してよいか */
  wrap?: boolean;
}) {
  return (
    <div className={props.wrap ? 'seg wrap' : 'seg'} role="group" aria-labelledby={props.labelledBy} aria-label={props.label}>
      {props.options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={props.value === v} onClick={() => props.onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}
