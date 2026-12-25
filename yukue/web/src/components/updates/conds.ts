/** 政策の動きで、いまえらんでいる条件（帯の札と、0件のときの文） */
import { TYPES } from '../../content.ts';
import type { Model } from '../../data/model.ts';
import type { AppStore, UiState } from '../../state/store.ts';

export interface UpdateCond {
  key: 'type' | 'theme' | 'q' | 'all';
  /** 条件のことば（0件のときの文は、これを「」でくくる） */
  word: string;
  /** 札の文字と、読み上げの名前 */
  text: string;
  label: string;
  clear: () => void;
}

/** いまえらんでいる条件。並びは、帯の種類、絞り込みの欄（分野・ことば・すべての発表）と同じ順 */
export function chosenConds(st: Pick<UiState, 'upType' | 'upTheme' | 'upQuery' | 'upAll'>, model: Pick<Model, 'themeName'>, store: Pick<AppStore, 'setUpType' | 'setUpTheme' | 'clearUpQuery' | 'setUpAll'>): UpdateCond[] {
  const out: UpdateCond[] = [];
  if (st.upType !== 'all') {
    const word = TYPES[st.upType].n;
    out.push({ key: 'type', word, text: word, label: `種類「${word}」の条件を外す`, clear: () => store.setUpType('all') });
  }
  if (st.upTheme !== 'all') {
    const word = model.themeName(st.upTheme);
    out.push({ key: 'theme', word, text: word, label: `分野「${word}」の条件を外す`, clear: () => store.setUpTheme('all') });
  }
  const q = st.upQuery.trim();
  if (q) out.push({ key: 'q', word: q, text: `「${q}」`, label: `ことば「${q}」の条件を外す`, clear: () => store.clearUpQuery() });
  if (st.upAll) out.push({ key: 'all', word: 'すべての発表', text: 'すべての発表', label: '「すべての発表を表示」を外す', clear: () => store.setUpAll(false) });
  return out;
}
