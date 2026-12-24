/** 待ち受けに何も合わないときの、わけになっていることばの行（下書きと、保存した待ち受けで使う） */
import type { ReactNode } from 'react';
import { wordMissDropAllName, wordMissDropName } from '../../lib/standText.ts';
import { wordMissMoreText, wordMissText, wordMissWholeText, type WordGroupFact, type WordsOff } from '../../lib/watch.ts';

/**
 * 何にも合わない条件の、合わないわけになっていることばの組（2組まで。ほかは数で）と、その組をはずした条件に合う数
 * （lib/watch.ts の wordMisses・wordMissText。チャットと同じことば）。数を太く、途中で折り返さないように。
 * ボタンは、その組の札の「×」と同じことをする（はずしたあとの数が、行の数になる）。
 * はずすようにすすめはしない（まだデータに無いことばを待つのも、待ち受けの使い方）。ことばのほかに条件が無ければ、ボタンは出さない。
 * どの組を1つはずしても合うものが出ないとき（whole）は、最後の行で、ことばをどれもはずした条件に合う数を言う（ボタンは、ことばを全部はずす）
 */
export function WordMissRows({ shown, more, whole, onDrop }: { shown: WordGroupFact[]; more: number; whole: WordsOff | null; onDrop: (words: string[]) => void }) {
  /** 行の文。数（「94件」）は太く */
  const line = (t: string, n: string): ReactNode => {
    const at = n ? t.indexOf(n) : -1;
    if (at < 0) return t;
    return (
      <>
        {t.slice(0, at)}
        <b>{n}</b>
        {t.slice(at + n.length)}
      </>
    );
  };
  return (
    <ul className="w-miss">
      {shown.map(f => (
        <li key={f.words.join('\n')}>
          <span>{line(wordMissText(f), f.rest === null ? '' : `${f.rest}件`)}</span>
          {f.rest !== null && (
            <button className="lnk" type="button" aria-label={wordMissDropName(f.words)} onClick={() => onDrop(f.words)}>
              はずす
            </button>
          )}
        </li>
      ))}
      {more > 0 && (
        <li>
          <span>{wordMissMoreText(more)}</span>
        </li>
      )}
      {whole && (
        <li className="w-miss-all">
          <span>{line(wordMissWholeText(whole.rest), `${whole.rest}件`)}</span>
          <button className="lnk" type="button" aria-label={wordMissDropAllName(whole.words)} onClick={() => onDrop(whole.words)}>
            どれもはずす
          </button>
        </li>
      )}
    </ul>
  );
}
