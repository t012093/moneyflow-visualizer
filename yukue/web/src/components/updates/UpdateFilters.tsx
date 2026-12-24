/** 政策の動きの絞り込みの欄（帯の「絞り込む」で開く）：分野、ことば、すべての発表。えらぶと、すぐ一覧に効く */
import { useMemo, type ChangeEvent, type CompositionEvent } from 'react';
import { isThemeId } from '../../content.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { ThemeId } from '../../types.ts';
import { Chip } from '../Bits.tsx';
import { Section } from '../Kit.tsx';

/** さがす欄の文字と、その受け取り（components/listWords.ts の useTypedWords） */
interface Typed {
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onCompositionEnd: (e: CompositionEvent<HTMLInputElement>) => void;
}

function Themes() {
  const { store, model } = useApp();
  const st = useUi();
  /** 出す分野：いまの一覧（人事などを含めるかどうかで変わる）に出てくるものだけ。えらんでいるものは、いつも */
  const themes = useMemo(() => {
    const present = new Set<string>((st.upAll ? model.updates : model.visibleUpdates).map(u => u.theme));
    if (st.upTheme !== 'all') present.add(st.upTheme);
    return Object.keys(model.budget.themes).filter((k): k is ThemeId => isThemeId(k) && present.has(k));
  }, [model, st.upAll, st.upTheme]);
  return (
    <div className="k-field">
      <p className="k-label">分野</p>
      <div className="k-opts chips" role="group" aria-label="分野">
        <Chip pressed={st.upTheme === 'all'} onClick={() => store.setUpTheme('all')}>
          全分野
        </Chip>
        {themes.map(k => (
          <Chip key={k} pressed={st.upTheme === k} onClick={() => store.setUpTheme(k)}>
            {model.themeName(k)}
          </Chip>
        ))}
      </div>
    </div>
  );
}

export function UpdateFilters({ typed }: { typed: Typed }) {
  const { store, model } = useApp();
  const st = useUi();
  const routine = model.updates.some(u => u.noise);
  return (
    <Section id="upFP" title="絞り込み" note="発表元がちがっても、種類といまの段階をそろえて並べます。">
      <Themes />
      <div className="k-field">
        <label className="k-label" htmlFor="upQ">
          ことば
        </label>
        <div className="k-opts">
          <input className="inp" id="upQ" type="search" placeholder="題・要約・発表元からさがす" autoComplete="off" value={typed.value} onChange={typed.onChange} onCompositionEnd={typed.onCompositionEnd} />
        </div>
      </div>
      <div className="k-field">
        <p className="k-label">人事・入札・会見など</p>
        <div className="k-opts">
          <label className="up-all" htmlFor="upAll">
            <input type="checkbox" id="upAll" checked={st.upAll} aria-describedby="upAllN" onChange={e => store.setUpAll(e.target.checked)} />
            <span>すべての発表を表示</span>
          </label>
          <span className="k-hint" id="upAllN">
            {routine ? 'ふだんの一覧には出していません。' : 'いまの一覧には、ありません。'}
          </span>
        </div>
      </div>
    </Section>
  );
}
