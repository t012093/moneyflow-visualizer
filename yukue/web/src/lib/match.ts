/**
 * 設定と制度の照合。
 * 判定はAIの推測ではなく、制度のデータに付いている条件（Program.rules）で行う。条件は、公式ページの対象の条件を、
 * 設定の項目で見られる範囲に簡単にしたもの（もとの文は criteria と sources。読み方は yukue/docs/programs-sources.md）。
 * 設定では分からない決め手の条件がある制度は「条件しだい」までにとどめる。正式な条件は、公式の案内で確かめてもらう。
 */
import { AUD, LV, MISFIT, type MatchLevel } from '../content.ts';
import type { Program, ProgramRule } from '../types.ts';
import { PROFILE_FIELDS, type Profile } from './profile.ts';

/**
 * 条件1つの結果。
 * ok：設定が合う／ng：設定が合わない／ask：設定がまだ入っていない／cap：設定では分からない条件（どの設定でも合ったことにしない）
 */
export type CheckState = 'ok' | 'ng' | 'ask' | 'cap';

export interface RuleCheck {
  field: ProgramRule['field'];
  state: CheckState;
  /** 画面に出す文（ok は合った理由、ng・cap は条件の説明、ask はたしかめたい設定の項目） */
  text: string;
  /** ng・cap のとき、この条件だけで決まる段階 */
  lv?: 'no' | 'later' | 'maybe';
}

export interface Match {
  lv: MatchLevel;
  /** そう判定した理由 */
  why: string[];
  /** 設定に入れると、判定がはっきりする項目（「従業員の数」） */
  ask: string[];
  /** 設定では分からないので、本人がたしかめること（対象外の見込みのときは空。confirmFor のとおり、この設定の人に出すものだけ） */
  confirm: string[];
  /** 条件ごとの結果（データに書かれた順。同じ結果で同じ文のものは1つにまとめる） */
  checks: RuleCheck[];
}

export interface ProgramMatch {
  p: Program;
  m: Match;
}

/** 入力欄の文字を数として読む。空・数でないもの・マイナスは、未入力として扱う */
const num = (v: string): number | null => {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** 設定の従業員（職員）の数。その立場に項目が無い・まだ・読めなければ null */
export const staffOf = (pf: Profile): number | null => (pf.kind && PROFILE_FIELDS[pf.kind].includes('staff') ? num(pf.staff) : null);

const uniq = (list: string[]): string[] => [...new Set(list.filter(t => t !== ''))];

/** 設定では決められない条件か（anyOf が空。見くらべるものが何もない条件も、合ったことにしない） */
const isCap = (r: ProgramRule): boolean => (r.anyOf !== undefined ? r.anyOf.length === 0 : r.min === undefined && r.max === undefined);

function checkRule(r: ProgramRule, pf: Profile): RuleCheck {
  const fail = (state: 'ng' | 'cap'): RuleCheck => ({
    field: r.field,
    state,
    text: r.no,
    lv: r.otherwise ?? 'no'
  });
  if (isCap(r)) return fail('cap');
  const ask: RuleCheck = { field: r.field, state: 'ask', text: r.ask };
  const ok: RuleCheck = { field: r.field, state: 'ok', text: r.yes };
  if (r.field === 'staff' || r.field === 'years') {
    const n = num(pf[r.field]);
    if (n === null) return ask;
    return (r.min === undefined || n >= r.min) && (r.max === undefined || n <= r.max) ? ok : fail('ng');
  }
  const list = r.anyOf ?? [];
  if (r.field === 'kids' || r.field === 'aims') {
    const chosen: readonly string[] = pf[r.field];
    if (!chosen.length) return ask;
    return chosen.some(x => list.includes(x)) ? ok : fail('ng');
  }
  const v: string = pf[r.field];
  if (v === '') return ask;
  return list.includes(v) ? ok : fail('ng');
}

/** 「NPO法人なら、」「NPO法人などの団体は、」「NPO法人・一般社団法人などは、」で始まる文：団体の人に向けたもの */
const FOR_NPO = /^NPO法人[^、]*?(?:なら|は)、/;
/** 「商業・サービス業（宿泊業・娯楽業を除く）なら、」で始まる文：その業種の人に向けたもの */
const FOR_TRADE = /^商業・サービス業[^、]*なら、/;
/** 従業員の数だけを聞く文（「常勤の従業員が1人以上いるか」「商業・サービス業（…）なら、常時使用する従業員が5人以下か」） */
const STAFF_ONLY = /^(?:[^、]+なら、)?(?:常勤の|常時使用する)?従業員が(\d+)人(以上|以下)(?:いる)?か$/;

/**
 * 「自分で確かめること」（Program.confirm）のうち、この設定の人に出すもの。設定がまだ（立場が未設定）なら、すべて。
 * 除くのは、文の形で決まる2つだけ：
 *   ・ほかの立場の人に向けたもの：「NPO法人なら」「NPO法人などは」などで始まる文は、団体の人だけに出す。
 *     「商業・サービス業（…）なら」で始まる文は、業種が製造の事業者には出さない（データの条件の文のとおり、製造業は「製造業その他」）
 *   ・設定で答えが出ているもの：従業員の数だけを聞く文で、設定の従業員の数が合っているもの
 *     （合っていないときは残す。「商業・サービス業なら」のように、業種で決まることもあるので）
 */
export function confirmFor(p: Pick<Program, 'confirm'>, pf: Profile): string[] {
  const all = uniq(p.confirm ?? []);
  const k = pf.kind;
  if (!k) return all;
  const staff = staffOf(pf);
  return all.filter(c => {
    if (FOR_NPO.test(c) && k !== 'npo') return false;
    if (FOR_TRADE.test(c) && k === 'biz' && pf.industry === 'make') return false;
    const m = STAFF_ONLY.exec(c);
    if (m && staff !== null) {
      const n = Number(m[1]);
      if (m[2] === '以上' ? staff >= n : staff <= n) return false;
    }
    return true;
  });
}

/** 設定がまだ（立場が未設定）なら null */
export function matchProgram(p: Program, pf: Profile): Match | null {
  const k = pf.kind;
  if (!k) return null;
  const audName = p.aud.map(a => AUD[a]).join('・');
  const audOk = k === 'person' ? p.aud.includes('person') || p.aud.includes('family') : p.aud.includes(k);
  if (!audOk)
    return {
      lv: 'no',
      why: audName ? [`${audName}が対象`] : [],
      ask: [],
      confirm: [],
      checks: []
    };

  // 自分で確かめることは、この設定の人に出すものだけ（ほかの立場の人に向けたもの・設定で答えが出ているものは除く）
  const confirm = confirmFor(p, pf);
  // 条件が書かれていない制度は、立場が合っていても判定しない（条件が空の並びなら、立場だけで決まる制度）
  if (!p.rules) return { lv: 'maybe', why: [], ask: [], confirm, checks: [] };

  const fields = PROFILE_FIELDS[k];
  const checks: RuleCheck[] = [];
  for (const r of p.rules) {
    // その立場の設定の画面にない項目の条件は、使わない
    if (!fields.includes(r.field)) continue;
    const c = checkRule(r, pf);
    // 同じ項目に条件を2つ置いた制度では、同じ結果が2つ並ぶことがある
    if (!checks.some(x => x.state === c.state && x.lv === c.lv && x.text === c.text)) checks.push(c);
  }

  const failed = checks.filter(c => c.state === 'ng' || c.state === 'cap');
  const fits = uniq(checks.filter(c => c.state === 'ok').map(c => c.text));
  const ask = uniq(checks.filter(c => c.state === 'ask').map(c => c.text));

  if (failed.length) {
    // 合わない条件が2つ以上あるときは、いちばん厳しいもの（対象外 ＞ 条件しだい ＞ これから）
    const lv = failed.reduce<'no' | 'later' | 'maybe'>((worst, c) => (c.lv && LV[c.lv].o > LV[worst].o ? c.lv : worst), 'later');
    const why = uniq(failed.filter(c => c.lv === lv).map(c => c.text));
    return lv === 'no' ? { lv, why, ask: [], confirm: [], checks } : { lv, why, ask, confirm, checks };
  }
  if (ask.length) return { lv: 'maybe', why: fits, ask, confirm, checks };
  if (p.whenNote)
    return {
      lv: 'when',
      why: uniq([p.whenNote, ...fits]),
      ask,
      confirm,
      checks
    };
  return {
    lv: 'high',
    why: fits.length ? fits : audName ? [`${audName}が対象`] : [],
    ask,
    confirm,
    checks
  };
}

/**
 * 条件しだいの制度のうち、設定で見られる条件が1つも合わず、答えていない項目も無いもの（会社員にとっての、求職者支援制度）の、はじめの理由。ほかは null。
 * 設定では分からない条件（cap）は、数えない。いつ使うかの書かれた制度（whenNote）も null：起きてみないと分からないことなので、いまの設定から
 * 「合わない見込み」とは言わない
 */
export function misfitOf(p: Pick<Program, 'whenNote'>, m: Match): string | null {
  if (m.lv !== 'maybe' || p.whenNote) return null;
  const seen = m.checks.filter(c => c.state !== 'cap');
  return seen[0] && seen.every(c => c.state === 'ng') ? seen[0].text : null;
}

/** 合うかどうかの段階の、画面とかんたん応答のことば */
export const levelText = (p: Pick<Program, 'whenNote'>, m: Match): string => (misfitOf(p, m) ? MISFIT : LV[m.lv].n);

/** すべての制度を照合して、合いそうな順に並べる（同じ段階のなかでは、もとの並び）。設定がまだなら空 */
export function matchPrograms(programs: readonly Program[], pf: Profile): ProgramMatch[] {
  if (!pf.kind) return [];
  const out: ProgramMatch[] = [];
  for (const p of programs) {
    const m = matchProgram(p, pf);
    if (m) out.push({ p, m });
  }
  return out.sort((a, b) => LV[a.m.lv].o - LV[b.m.lv].o);
}
