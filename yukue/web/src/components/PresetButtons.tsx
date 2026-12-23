/** 「例でためす」のボタン：設定がまだのときに、決まった例を設定に入れて、合う制度を見てもらう（制度をさがす・マイページ） */
import type { PresetId } from '../lib/profile.ts';
import { useApp } from '../state/context.ts';

export function PresetButtons({ onUse }: { onUse?: () => void }) {
  const { store } = useApp();
  const use = (id: PresetId): void => {
    store.usePreset(id);
    onUse?.();
  };
  return (
    <>
      <button className="btn btn-ghost" type="button" onClick={() => use('person')}>
        例でためす：子育て中の会社員
      </button>
      <button className="btn btn-ghost" type="button" onClick={() => use('biz')}>
        例でためす：創業2年の個人事業主
      </button>
    </>
  );
}
