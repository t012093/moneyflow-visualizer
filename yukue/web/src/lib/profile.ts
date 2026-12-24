/** プロフィール（自分の設定）。この端末にだけ保存する。 */
import { AIMS, BFORM, INCOME, INDUSTRY, KIDS, KIND, KOYO, OFORM, PREFS, WORK } from '../content.ts';
import { plainCount } from './ime.ts';

export type KindId = keyof typeof KIND;
export type KidsId = keyof typeof KIDS;
export type AimId = keyof typeof AIMS;

/** 制度の条件と見くらべる設定の項目（都道府県と「AIに送るか」を除いたもの） */
export type ProfileField = 'kids' | 'work' | 'koyo' | 'income' | 'bform' | 'industry' | 'years' | 'staff' | 'aims' | 'oform';

/**
 * 立場ごとに、設定の欄（components/ProfileForm.tsx。マイページと制度をさがす）に出る項目。
 * 制度の条件のうち、その立場の画面にない項目のものは、その人には使わない（たずねもしない）。
 */
export const PROFILE_FIELDS: Record<KindId, readonly ProfileField[]> = {
  person: ['kids', 'work', 'koyo', 'income'],
  biz: ['bform', 'industry', 'years', 'staff', 'aims'],
  npo: ['oform', 'staff', 'aims'],
  local: []
};

export interface Profile {
  /** 立場。'' は未設定 */
  kind: KindId | '';
  pref: string;
  kids: KidsId[];
  work: keyof typeof WORK | '';
  koyo: keyof typeof KOYO | '';
  income: keyof typeof INCOME | '';
  bform: keyof typeof BFORM | '';
  /** 入力欄の文字のまま持つ（'' は未入力） */
  staff: string;
  years: string;
  industry: keyof typeof INDUSTRY | '';
  aims: AimId[];
  oform: keyof typeof OFORM | '';
  /**
   * 設定の要約を、AIにも送るか（「設定の要約をAIに送る」）。はじめはオフで、本人がオンにしたときだけ true。
   * かんたん応答（このブラウザーの中で答える）と合う制度の判定は、これにかかわらず、この端末の中で設定を使う。
   * 前の版は「useInAi」という名前で、はじめからオンになっていた。その値は読まない（本人がオンにしたのかが分からないので、オフから始める）
   */
  sendToAi: boolean;
}

export const PF0: Profile = {
  kind: '',
  pref: '',
  kids: [],
  work: '',
  koyo: '',
  income: '',
  bform: '',
  staff: '',
  years: '',
  industry: '',
  aims: [],
  oform: '',
  sendToAi: false
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const pick = <T extends string>(map: Record<T, string>, v: unknown): T | '' =>
  typeof v === 'string' && Object.hasOwn(map, v) ? (v as T) : '';
const pickMany = <T extends string>(map: Record<T, string>, v: unknown): T[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === 'string' && Object.hasOwn(map, x)))] : [];
/** 数の欄の値：欄が書くもの（6けたまでの数字）だけ。ほかの字があれば、当て推量で読まずに捨てる */
const count = (v: unknown): string => {
  const s = typeof v === 'string' || typeof v === 'number' ? plainCount(String(v)) : '';
  return /^\d{1,6}$/.test(s) ? s : '';
};

/** 保存されていた値を、いまの型に合わせて読み直す（知らない値・設定の欄が書かない値は捨てる） */
export function cleanProfile(saved: unknown): Profile {
  if (!isObj(saved)) return { ...PF0, kids: [], aims: [] };
  return {
    kind: pick(KIND, saved.kind),
    pref: typeof saved.pref === 'string' && PREFS.includes(saved.pref) ? saved.pref : '',
    kids: pickMany(KIDS, saved.kids),
    work: pick(WORK, saved.work),
    koyo: pick(KOYO, saved.koyo),
    income: pick(INCOME, saved.income),
    bform: pick(BFORM, saved.bform),
    staff: count(saved.staff),
    years: count(saved.years),
    industry: pick(INDUSTRY, saved.industry),
    aims: pickMany(AIMS, saved.aims),
    oform: pick(OFORM, saved.oform),
    sendToAi: saved.sendToAi === true
  };
}

export type PresetId = 'person' | 'biz';

/** 「例でためす」の設定 */
export const PRESETS: Record<PresetId, Partial<Profile>> = {
  person: { kind: 'person', pref: '東京都', kids: ['school'], work: 'emp', koyo: 'yes', income: 'b' },
  biz: { kind: 'biz', pref: '大阪府', bform: 'sole', staff: '3', years: '2', industry: 'shop', aims: ['sales', 'wage'] }
};

/** 例の名前（「例でためす：…」） */
export const PRESET_NAMES: readonly (readonly [PresetId, string])[] = [
  ['person', '子育て中の会社員'],
  ['biz', '創業2年の個人事業主']
];

export const applyPreset = (id: PresetId, current: Profile): Profile => cleanProfile({ ...PRESETS[id], sendToAi: current.sendToAi });

/** 設定をひとことで（「個人 ・ 東京都 ・ 子ども：小・中学生 ・ 会社員・公務員」） */
export function profileSummary(pf: Profile): string {
  if (!pf.kind) return '';
  const a: string[] = [KIND[pf.kind]];
  if (pf.pref) a.push(pf.pref);
  if (pf.kind === 'person') {
    if (pf.kids.length) a.push('子ども：' + pf.kids.map(k => KIDS[k]).join('・'));
    if (pf.work) a.push(WORK[pf.work]);
  } else if (pf.kind === 'biz') {
    if (pf.bform) a.push(BFORM[pf.bform]);
    if (pf.industry) a.push(INDUSTRY[pf.industry]);
    if (pf.staff !== '') a.push(`従業員${pf.staff}名`);
    if (pf.years !== '') a.push(`創業${pf.years}年`);
  } else if (pf.kind === 'npo') {
    if (pf.oform) a.push(OFORM[pf.oform]);
    if (pf.staff !== '') a.push(`職員${pf.staff}名`);
  }
  return a.join(' ・ ');
}

/** 子どもの選択：「いない」と年齢は、どちらかだけ */
export function toggleKid(kids: readonly KidsId[], v: KidsId): KidsId[] {
  const on = kids.includes(v);
  if (v === 'none') return on ? [] : ['none'];
  return on ? kids.filter(x => x !== v) : [...kids.filter(x => x !== 'none'), v];
}

export const toggleAim = (aims: readonly AimId[], v: AimId): AimId[] => (aims.includes(v) ? aims.filter(x => x !== v) : [...aims, v]);
