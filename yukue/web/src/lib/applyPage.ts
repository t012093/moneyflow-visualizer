/**
 * 申請の準備の画面（views/ApplyView.tsx）に出すことを、データと記録から決める。どれも純粋な関数。
 * 項目そのもの（対象を確かめる・書類をそろえる）と、次にすることは prep.ts。段階の並びと記録の形は apply.ts
 */
import { BFORM, KIND, OFORM } from '../content.ts';
import type { Program } from '../types.ts';
import { byDoneDay, doneAnswer, type AppRecord, type AppRecords } from './apply.ts';
import { dayText } from './dates.ts';
import { COUNT_DAYS, programDue, rowAmt } from './due.ts';
import { byActDay, cutoffOf, dueOf, isOver, statusLine, type Dated, type Stay } from './find.ts';
import { prepNextText, tsu, type Prep, type PrepItem } from './prep.ts';
import type { Profile } from './profile.ts';
import { NEAR_DAYS } from './watch.ts';

/* ---------- 帯 ---------- */

type Shown = Dated & Pick<Program, 'statusText' | 'short' | 'amt'>;

/** 受付が終わった回の答え（開いているあいだに終わったときは、読み上げと、下書きの所でも言う） */
export const OVER_LINE = 'この回の受付は、終わりました。';

/** 帯の答え：残りの日数（大きな数で出す）か、1文 */
type ApplyAnswer = { left: number } | { text: string };

/**
 * 帯の答え。提出した・受付が終わった・締切まであと何日・締切が無い、の順に見る。
 * 締切の無い制度に「締切は、決まっていません」とは言わない（「生まれて15日以内」のように、人ごとの期限がある制度が多い）。
 * 受付がいつかを言い、期限は applySupport で、データの文のまま出す
 */
export function applyAnswer(p: Shown, rec: AppRecord | undefined, today: string): ApplyAnswer {
  if (rec?.done) return { text: doneAnswer(rec.done, today) };
  if (isOver(p, today)) return { text: OVER_LINE };
  const left = dueOf(p, today)?.left;
  if (left == null) {
    const word = programDue(p, today).word ?? '通年';
    return { text: word === '受付中' ? 'いま、受付中です。' : `受付は、${word}です。` };
  }
  if (left > COUNT_DAYS) return { text: `締切は、${dayText(p.deadline ?? '', today)}です。` };
  return left < 2 ? { text: `締切は、${left ? 'あした' : 'きょう'}です。` } : { left };
}

/** 受付の文のうち、受付の時期（「通年」）のほかに言っていること。「通年（審査あり）」は「審査あり」、かっこの無い文は、そのまま */
export function limitText(p: Pick<Program, 'statusText'>): string {
  const t = p.statusText.trim();
  if (t === '通年') return '';
  return /^[^（）、。]{1,6}（(.+)）$/.exec(t)?.[1] ?? t;
}

/** 答えの下の1行：日付（太い字）と、そのほか（金額か、期限の説明） */
export function applySupport(p: Shown, rec: AppRecord | undefined, today: string): { day?: string; text: string } {
  if (rec?.done) return { text: '結果は、申請先からの知らせを待ってください。' };
  if (isOver(p, today)) return { text: statusLine(p, today) };
  const due = programDue(p, today);
  if (dueOf(p, today) === null) return { text: limitText(p) };
  // 100日より先は、答えが日付を言うので、時刻があるときだけ添える
  const day = due.date ? `${due.date}${due.rest ?? ''}` : due.rest && due.rest !== 'まで' ? due.rest : '';
  return { ...(day ? { day } : {}), text: rowAmt(p) };
}

/** 先に済ませる手順の期限を、帯でも言うか：もうすぐ・過ぎた（依頼を済ませた人だけが申請できる） */
export function cutInBand(p: Dated, today: string): boolean {
  const c = cutoffOf(p, today);
  return !!c.passed || (!!c.next && c.next.left <= NEAR_DAYS);
}

/* ---------- 次にすること ---------- */

export interface Todo {
  at: 'check' | 'need' | 'draft' | 'submit';
  item?: PrepItem;
  text: string;
  /** 帯のボタンのことば */
  label: string;
}

/**
 * 次にすることの1文と、帯のボタン。下書きに書き足すところが残っているあいだは、「ぜんぶ終わりました」と言わない（prep.ts の prepOf）。
 * 提出した・受付が終わったときは null
 */
export function todoOf(prep: Prep, drafted: boolean): Todo | null {
  const next = prep.next;
  if (!next) return null;
  if (next.at !== 'submit') return { at: next.at, ...('item' in next ? { item: next.item } : {}), text: prepNextText(next), label: '次の項目へ' };
  const label = '提出へ進む';
  if (prep.some.some(x => !x.on)) return { at: 'submit', text: 'あとは、あてはまる人だけのものを確かめて、提出します。', label };
  if (!prep.checks.length && !prep.needs.length && !drafted) return { at: 'submit', text: '次は、提出です。', label };
  return { at: 'submit', text: prepNextText(next), label };
}

/**
 * マイページの「準備している申請」の行に添える、次にすること。帯（todoOf）と同じ文なので、2つの画面で言うことが食いちがわない。
 * 書類は、行の数（prepProgress）が言うので ''
 */
export function rowTodo(prep: Prep, drafted: boolean): string {
  const todo = todoOf(prep, drafted);
  return todo && todo.at !== 'need' ? todo.text : '';
}

/* ---------- 縦の線 ---------- */

export interface Line {
  /** 線に色をつける印（はじめから続けて済んだもの）の、記録の名前 */
  on: ReadonlySet<string>;
  /** その段階の前までが、ぜんぶ済んでいるか（段階の番号は ASTEPS） */
  reached: (step: number) => boolean;
}

/** 縦の線に色をつけるのは、はじめから続けて済んだ所まで。draft は、下書きの段階がある制度で、書き終えたか（段階が無ければ null） */
export function lineOf(prep: Pick<Prep, 'checks' | 'needs'>, draft: boolean | null): Line {
  const all = [
    ...prep.checks.map(x => ({ step: 0, key: x.key, on: x.on })),
    ...prep.needs.map(x => ({ step: 1, key: x.key, on: x.on })),
    ...(draft === null ? [] : [{ step: 2, key: 'draft', on: draft }])
  ];
  const gap = all.findIndex(x => !x.on);
  const done = gap < 0 ? all : all.slice(0, gap);
  const stop = gap < 0 ? null : (all[gap]?.step ?? null);
  return { on: new Set(done.map(x => x.key)), reached: step => stop === null || step <= stop };
}

/* ---------- 書類 ---------- */

/** 出していない書類のこと：「設定が「個人事業主」なので、法人だけの書類2つは出していません。」 */
export function otherText(prep: Pick<Prep, 'form' | 'other'>, pf: Pick<Profile, 'kind' | 'bform' | 'oform'>): string {
  if (!prep.form || !prep.other.length) return '';
  const mine = (pf.kind === 'npo' ? pf.oform && OFORM[pf.oform] : pf.bform && BFORM[pf.bform]) || (pf.kind ? KIND[pf.kind] : '');
  return `設定が「${mine}」なので、${prep.form === 'sole' ? '法人' : '個人事業主'}だけの書類${tsu(prep.other.length)}は出していません。`;
}

/* ---------- 始めた申請 ---------- */

/** 帯のメニューに並べる数 */
const MENU_MAX = 4;

type Started = Dated & Pick<Program, 'id' | 'apply'>;

/** 始めた申請（申請の準備ができる制度だけ）を、マイページと同じ順に（find.ts の byActDay）。提出したものは、そのあと（これも同じ順：apply.ts の byDoneDay） */
export function startedPrograms<P extends Started>(programs: readonly P[], apps: AppRecords, today: string, stay?: Stay): P[] {
  const mine = byActDay(programs.filter(p => p.apply && apps[p.id]), today, p => p, stay);
  return [...mine.filter(p => !apps[p.id]?.done), ...mine.filter(p => apps[p.id]?.done).sort((a, b) => byDoneDay(apps[a.id]!, apps[b.id]!))];
}

/** 帯のメニュー：始めた申請の近いものから MENU_MAX 件（いま開いている制度は、いつも入れる）と、残りの数 */
export function applyMenu<P extends Started>(programs: readonly P[], apps: AppRecords, current: P, today: string): { items: P[]; rest: number } {
  const mine = startedPrograms(programs, apps, today);
  const all = mine.some(p => p.id === current.id) ? mine : [current, ...mine];
  const top = all.slice(0, MENU_MAX);
  const items = top.some(p => p.id === current.id) ? top : [...top.slice(0, MENU_MAX - 1), current];
  return { items, rest: all.length - items.length };
}
