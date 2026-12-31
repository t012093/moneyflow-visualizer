import type { ThemeId } from '../../types.ts';
import { useApp } from '../../state/context.ts';
import { StandThemeButton } from '../WatchBits.tsx';

/** 「AIに聞く」：この項目のことを、右の欄で聞く */
export function AskButton({ question }: { question: string }) {
  const { chat } = useApp();
  return (
    <button className="btn btn-ghost" type="button" onClick={() => void chat.ask(question)}>
      AIに聞く
    </button>
  );
}

/** 動きと制度の下の操作：この分野の補助金を待ち受ける（国債費には補助金がないので出さない）と、AIに聞く */
export function ThemeActs({ theme, question }: { theme: ThemeId | null; question: string }) {
  return (
    <div className="mn-acts">
      {theme && theme !== 'debt' && <StandThemeButton theme={theme} />}
      <AskButton question={question} />
    </div>
  );
}
