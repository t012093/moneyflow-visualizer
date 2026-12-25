import { describe, expect, it, vi } from 'vitest';
import { chosenConds } from './conds.ts';

const model = { themeName: () => '社会保障' };
const store = () => ({ setUpType: vi.fn(), setUpTheme: vi.fn(), clearUpQuery: vi.fn(), setUpAll: vi.fn() });
const NONE = { upType: 'all', upTheme: 'all', upQuery: '', upAll: false } as const;

describe('えらんでいる条件の札', () => {
  it('条件が無ければ、札も無い。空白だけのことばは、条件に入れない', () => {
    expect(chosenConds(NONE, model, store())).toEqual([]);
    expect(chosenConds({ ...NONE, upQuery: ' 　' }, model, store())).toEqual([]);
  });

  it('並びは、種類・分野・ことば・すべての発表。押すと、その条件だけを外す', () => {
    const s = store();
    const c = chosenConds({ upType: 'grant', upTheme: 'social', upQuery: ' 補助金 ', upAll: true }, model, s);
    expect(c.map(x => [x.text, x.label])).toEqual([
      ['補助金', '種類「補助金」の条件を外す'],
      ['社会保障', '分野「社会保障」の条件を外す'],
      ['「補助金」', 'ことば「補助金」の条件を外す'],
      ['すべての発表', '「すべての発表を表示」を外す']
    ]);
    c[2]!.clear();
    expect(s.clearUpQuery).toHaveBeenCalledOnce();
    expect(s.setUpType).not.toHaveBeenCalled();
    c[0]!.clear();
    expect(s.setUpType).toHaveBeenCalledWith('all');
    c[3]!.clear();
    expect(s.setUpAll).toHaveBeenCalledWith(false);
  });
});
