/**
 * 設定（lib/profile.ts の Profile）を、人が読むことばにする。
 *   settingItems … 項目と答えの一覧（マイページの「あなたの設定」）。答えていない項目も、項目の名前は出す（value が空）
 *   settingWords … 答えた項目だけを、短いことばで（制度をさがすの帯：「大阪府 個人事業主 小売・飲食 創業2年 従業員3人」）。
 *     チャットの答えの1行（profileSummary）と同じことばなので、profile.ts に置く
 * AIに渡す要約（lib/aiProfile.ts）とは別のもの。どちらも、このブラウザーの中で見せるだけ
 */
import { KIND } from '../content.ts';
import { fieldLabel } from './find.ts';
import { PROFILE_FIELDS, settingValue, type Profile, type ProfileField } from './profile.ts';

export { settingWords } from './profile.ts';

export interface SettingItem {
  field: 'kind' | 'pref' | ProfileField;
  label: string;
  /** 答えのことば。答えていなければ '' */
  value: string;
}

/** 都道府県の項目の名前（個人は住まい、ほかは活動の場所） */
export const prefLabel = (kind: Profile['kind']): string => (kind === 'person' ? '住んでいる都道府県' : '活動している都道府県');

/** 項目と答えの一覧。立場をえらぶ前は空 */
export function settingItems(pf: Profile): SettingItem[] {
  if (!pf.kind) return [];
  const kind = pf.kind;
  return [
    { field: 'kind', label: '立場', value: KIND[kind] },
    { field: 'pref', label: '都道府県', value: pf.pref },
    ...PROFILE_FIELDS[kind].map(field => ({ field, label: fieldLabel(field, kind), value: settingValue(pf, field) }))
  ];
}
