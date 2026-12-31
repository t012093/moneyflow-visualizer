/** 開いた中の、できること：ウォッチ、締切をウォッチ、お金の流れで見る、AIに聞く。動きの一覧の行と、変わることの行の、どちらも使う */
import { callProgram } from '../../lib/callProgram.ts';
import { aiWritten, deadlineAhead } from '../../lib/updates.ts';
import { updateKey } from '../../lib/watch.ts';
import { useApp } from '../../state/context.ts';
import type { UpdateItem } from '../../types.ts';
import { DeadlineButton, WatchActs, WatchButton } from '../WatchBits.tsx';

/**
 * 締切を追うボタンは、締切を自分で記録している動きだけ（同じ件の知らせから借りた締切は、相手の動きで追う）。
 * u が null のとき（動きの記録が一覧の上限で落ちた法案）は、ウォッチだけ。
 * of は、行の名前。いくつもの行を同時に開けるページ（政策の動き）では、どのボタンも、読み上げで行の名前まで言う。
 * one は、いくつもの中身がある動き（予算案・税制改正の大綱）の、その行の変わることの名前：動きの題ではなく、これで聞く
 */
export function Acts({ u, matterId, today, of, one }: { u: UpdateItem | null; matterId: string; today: string; of?: string | undefined; one?: string | undefined }) {
  const { store, chat, model } = useApp();
  const dkey = u && deadlineAhead(u, today, callProgram(u, model)) ? updateKey(u.id) : undefined;
  const which = of && <span className="sr">：{of}</span>;
  return (
    <WatchActs className="up-acts" matter={matterId} deadline={dkey}>
      <WatchButton id={matterId} of={of} />
      {dkey && <DeadlineButton dkey={dkey} of={of} />}
      {u?.qa && model.useById.has(u.theme) && (
        <button className="lnk" type="button" onClick={() => store.selectFlow(u.theme)}>
          お金の流れで見る{which}
        </button>
      )}
      {u?.qa && (
        // AIが書いた題は、聞いた文（自分の吹き出し）に引かない（札を付けられない）。開いているこの動きを「この件」で聞く
        // （かんたん応答は、開いている動きとして答える。AIのサーバーには、画面の1行で、この動きの題が届く）
        <button className="lnk" type="button" onClick={() => void chat.ask(aiWritten(u) ? 'この件をわかりやすく説明して' : `「${one ?? u.title}」をわかりやすく説明して`)}>
          AIに聞く{which}
        </button>
      )}
    </WatchActs>
  );
}
