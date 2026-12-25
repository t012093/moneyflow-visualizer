/** 「例でためす」のボタン：設定がまだのときに、決まった例を設定に入れて、合う制度を見てもらう（制度をさがす・マイページ） */
import { PRESET_NAMES } from '../lib/profile.ts';
import { useApp } from '../state/context.ts';

export function PresetButtons({ onUse }: { onUse?: () => void }) {
  const { store } = useApp();
  return (
    <>
      {PRESET_NAMES.map(([id, name]) => (
        <button
          key={id}
          className="btn btn-ghost"
          type="button"
          onClick={() => {
            store.usePreset(id);
            onUse?.();
          }}
        >
          {`例でためす：${name}`}
        </button>
      ))}
    </>
  );
}
