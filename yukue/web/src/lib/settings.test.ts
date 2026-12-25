import { describe, expect, it } from 'vitest';
import { applyPreset, cleanProfile, PF0 } from './profile.ts';
import { settingItems, settingWords } from './settings.ts';

describe('設定をことばにする（settingItems・settingWords）', () => {
  it('立場をえらぶ前は、どちらも空', () => {
    expect(settingItems(PF0)).toEqual([]);
    expect(settingWords(PF0)).toEqual([]);
    expect(settingWords(cleanProfile({ pref: '大阪府' }))).toEqual([]);
  });

  it('事業者：項目は画面に出る順。数には単位を付ける', () => {
    const pf = applyPreset('biz', PF0);
    expect(settingItems(pf).map(x => [x.label, x.value])).toEqual([
      ['立場', '事業者'],
      ['都道府県', '大阪府'],
      ['事業の形', '個人事業主'],
      ['業種', '小売・飲食'],
      ['創業からの年数', '2年'],
      ['従業員の数', '3人'],
      ['取り組みたいこと', '販路を広げる、賃上げ']
    ]);
    expect(settingWords(pf)).toEqual(['大阪府', '個人事業主', '小売・飲食', '創業2年', '従業員3人']);
  });

  it('答えていない項目は、一覧では名前だけ（value は空）、短いことばでは出さない。0年・0人は、答えた項目', () => {
    const pf = cleanProfile({ kind: 'biz', years: '0', staff: '0' });
    expect(settingItems(pf).filter(x => !x.value).map(x => x.label)).toEqual(['都道府県', '事業の形', '業種', '取り組みたいこと']);
    expect(settingWords(pf)).toEqual(['事業者', '創業0年', '従業員0人']);
  });

  it('NPO・団体は職員の数。個人は子どもと働き方。自治体は立場だけ', () => {
    const npo = cleanProfile({ kind: 'npo', oform: 'npo', staff: '4', pref: '福岡県' });
    expect(settingItems(npo).map(x => x.label)).toEqual(['立場', '都道府県', '団体の形', '職員の数', '取り組みたいこと']);
    expect(settingWords(npo)).toEqual(['福岡県', 'NPO法人', '職員4人']);
    expect(settingWords(applyPreset('person', PF0))).toEqual(['東京都', '個人', '子ども：小・中学生', '会社員・公務員']);
    expect(settingWords(cleanProfile({ kind: 'person', kids: ['none'] }))).toEqual(['個人', '子どもはいない']);
    expect(settingWords(cleanProfile({ kind: 'local', pref: '北海道' }))).toEqual(['北海道', '自治体']);
  });
});
