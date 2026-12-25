/**
 * 最初の画面の欄。「聞く」（Enter）で、右の「AIに聞く」に質問を送る。同じことばで、サイトの中をさがすこともできる。
 * だれが答えるか（決まった規則か、AIか）は、欄のすぐ下で、いつも本当のことを言う（chat/texts.ts の whoAnswers）
 */
import { useRef, useState, type FormEvent } from 'react';
import { tooLongNote, whoAnswers } from '../../chat/texts.ts';
import { profileForAi } from '../../lib/aiProfile.ts';
import { useMediaQuery } from '../../lib/hooks.ts';
import { plainSearchArg } from '../../lib/search/arg.ts';
import { useApp, useChatState, useUi } from '../../state/context.ts';

const EMPTY = '聞きたいことを入れてください。';
const BUSY = 'いまの質問に答えています。終わってから、もう一度押してください。';

export function AskForm() {
  const { store, chat } = useApp();
  const { ai, busy } = useChatState();
  const { pf } = useUi();
  const input = useRef<HTMLInputElement>(null);
  // 幅360pxなどの電話では、欄が図のとなりでせまい。例は、終わりまで見える長さにする
  const small = useMediaQuery('(max-width:374.98px)');
  const [note, setNote] = useState<string | null>(null);
  const words = (): string => input.current?.value.trim() ?? '';
  const refuse = (text: string): void => {
    setNote(text);
    input.current?.focus();
  };
  const onSubmit = (e: FormEvent): void => {
    e.preventDefault();
    const q = words();
    if (!q) return refuse(EMPTY);
    const over = chat.overLimit(q);
    if (over) return refuse(tooLongNote(over.chars, over.max));
    if (busy) return refuse(BUSY);
    setNote(null);
    if (input.current) input.current.value = '';
    void chat.ask(q);
  };
  return (
    <form className="hm-ask" onSubmit={onSubmit}>
      <label htmlFor="homeAsk">予算や制度のことを聞く</label>
      <div className="hm-ask-l">
        <input
          ref={input}
          id="homeAsk"
          name="q"
          type="text"
          enterKeyHint="send"
          autoComplete="off"
          placeholder={small ? '例：防衛費' : '例：防衛費は？'}
          aria-describedby="homeAskNote"
          onInput={() => note && setNote(null)}
        />
        <button type="submit">聞く</button>
      </div>
      <p className={note ? 'hm-ask-n is-note' : 'hm-ask-n'} id="homeAskNote" role="status">
        {note ?? whoAnswers(chat.provider.kind === 'ai' ? 'ai' : 'local', ai, profileForAi(pf) !== undefined).line}
      </p>
      <button className="lnk" type="button" onClick={() => store.go('search', { arg: plainSearchArg(words()) })}>
        ことばでさがす
      </button>
    </form>
  );
}
