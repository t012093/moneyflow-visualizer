/**
 * 設定（lib/profile.ts の Profile）を、人が読むことばにする。
 *   settingItems … 項目と答えの一覧（マイページの「あなたの設定」）。答えていない項目も、項目の名前は出す（value が空）
 *   settingWords … 答えた項目だけを、短いことばで（制度をさがすの帯：「大阪府 個人事業主 小売・飲食 創業2年 従業員3人」）
 * AIに渡す要約（lib/aiProfile.ts）とは別のもの。どちらも、このブラウザーの中で見せるだけ
 */
import { AIMS, BFORM, INCOME, INDUSTRY, KIDS, KIND, KOYO, OFORM, WORK } from '../content.ts';
import { fieldLabel } from './find.ts';
import { PROFILE_FIELDS, type Profile, type ProfileField } from './profile.ts';

export interface SettingItem {
  field: 'kind' | 'pref' | ProfileField;
  label: string;
  /** 答えのことば。答えていなければ '' */
  value: string;
}

/** 都道府県の項目の名前（個人は住まい、ほかは活動の場所） */
export const prefLabel = (kind: Profile['kind']): string => (kind === 'person' ? '住んでいる都道府県' : '活動している都道府県');

/** 1つの項目の答えのことば。数の項目は単位つき（「3人」「2年」） */
export function settingValue(pf: Profile, field: ProfileField): string {
  switch (field) {
    case 'kids':
      return pf.kids.map(k => KIDS[k]).join('、');
    case 'work':
      return pf.work ? WORK[pf.work] : '';
    case 'koyo':
      return pf.koyo ? KOYO[pf.koyo] : '';
    case 'income':
      return pf.income ? INCOME[pf.income] : '';
    case 'bform':
      return pf.bform ? BFORM[pf.bform] : '';
    case 'industry':
      return pf.industry ? INDUSTRY[pf.industry] : '';
    case 'years':
      return pf.years === '' ? '' : `${pf.years}年`;
    case 'staff':
      return pf.staff === '' ? '' : `${pf.staff}人`;
    case 'aims':
      return pf.aims.map(a => AIMS[a]).join('、');
    case 'oform':
      return pf.oform ? OFORM[pf.oform] : '';
  }
}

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

/** 答えた項目だけを、短いことばで。立場をえらぶ前は空。1つめは、立場か、立場がはっきり分かる答え（「個人事業主」） */
export function settingWords(pf: Profile): string[] {
  const words: string[] = [];
  const add = (w: string): void => {
    if (w) words.push(w);
  };
  if (!pf.kind) return words;
  add(pf.pref);
  if (pf.kind === 'biz') {
    add(settingValue(pf, 'bform') || KIND.biz);
    add(settingValue(pf, 'industry'));
    if (pf.years !== '') add(`創業${pf.years}年`);
    if (pf.staff !== '') add(`従業員${pf.staff}人`);
  } else if (pf.kind === 'npo') {
    add(settingValue(pf, 'oform') || KIND.npo);
    if (pf.staff !== '') add(`職員${pf.staff}人`);
  } else if (pf.kind === 'person') {
    add(KIND.person);
    if (pf.kids.length) add(pf.kids.includes('none') ? '子どもはいない' : `子ども：${pf.kids.map(k => KIDS[k]).join('・')}`);
    add(settingValue(pf, 'work'));
  } else {
    add(KIND.local);
  }
  return words;
}
