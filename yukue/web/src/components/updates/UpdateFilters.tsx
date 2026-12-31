/** 政策の動きの絞り込みの欄（帯の「絞り込む」で開く）：分野、ことば、定例の発表。えらぶと、すぐ一覧に効く */
import { useMemo, type ChangeEvent, type CompositionEvent } from 'react';
import { isThemeId } from '../../content.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { ThemeId } from '../../types.ts';
import { Chip } from '../Bits.tsx';
import { Ja, Section } from '../Kit.tsx';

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
    <Section id="upFP" title="絞り込み" note="分野やことばで、一覧の動きを絞れます。">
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
        <p className="k-label">
          <Ja text="定例の発表（人事・入札・会見など）" />
        </p>
        <div className="k-opts">
          <label className="up-all" htmlFor="upAll">
            <input type="checkbox" id="upAll" checked={st.upAll} aria-describedby="upAllN" onChange={e => store.setUpAll(e.target.checked)} />
            <span>定例の発表も出す</span>
          </label>
          <span className="k-hint" id="upAllN">
            {routine ? 'ふだんの一覧には出していません。' : 'いまの一覧には、ありません。'}
          </span>
        </div>
      </div>
    </Section>
  );
}
