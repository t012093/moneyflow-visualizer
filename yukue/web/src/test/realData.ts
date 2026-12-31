/**
 * 実際のデータ（yukue/data）を、画面と同じ読み方で読んだもの。テストだけが使う（画面は、くらべる府省の名前なども、ここからは読まない）。
 * データは集め直すと変わるので、使う側のテストに、件数や題そのものは書かない
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { localAnswer } from '../chat/local.ts';
import { openedRs, type RsPageData } from '../chat/rsPage.ts';
import { screenLabel } from '../chat/screen.ts';
import type { ChatContext, ChatReply, ReplyAction } from '../chat/types.ts';
import files from '../data/files.json';
import { cleanRsDetail, cleanRsIndex, cleanRsPayees, shardName } from '../data/lazy.ts';
import { fyLabel, jstDayOf } from '../lib/dates.ts';
import { cleanCalendar, cleanJGrants, cleanMatters, cleanPrograms, cleanUpdates, isBudget, type AppData } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { AppStore, type Env } from '../state/store.ts';
import type { RsCorp, RsProject } from '../types.ts';

export const readData = (p: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${p}`, import.meta.url)), 'utf8'));

const budget = readData(files.budget);
if (!isBudget(budget)) throw new Error('予算のファイルが読めません');
export const data: AppData = {
  budget,
  updates: cleanUpdates(readData(files.updates)) ?? { generatedAt: '', items: [] },
  programs: cleanPrograms(readData(files.programs)) ?? [],
  briefing: null,
  calendar: cleanCalendar(readData(files.calendar)) ?? [],
  jgrants: cleanJGrants(readData(files.jgrants)) ?? { generatedAt: '', items: [] },
  run: null,
  matters: cleanMatters(readData(files.matters)) ?? { generatedAt: '', items: [] },
  missing: [],
  waiting: []
};
export const model = buildModel(data);
/** 事業と支出先の一覧（府省の事業の数と予算を答えるときに読む） */
const index = cleanRsIndex(readData('rs/index.json'));
if (!index) throw new Error('事業の一覧が読めません');
export const rsIndex = index;

/** 1つの事業のくわしい記録（data/lazy.ts の loadRsProject と同じ場所から） */
export function rsProject(id: string): RsProject | null {
  const at = rsIndex.projects.findIndex(p => p.id === id);
  return at < 0 ? null : (cleanRsDetail(readData(`rs/detail/${shardName(Math.floor(at / rsIndex.shardSize))}.json`))?.items.find(p => p.id === id) ?? null);
}
let corps: readonly RsCorp[] | null = null;
export const rsCorps = (): readonly RsCorp[] => (corps ??= cleanRsPayees(readData('rs/payees.json'))?.items ?? []);
/** 「事業と支出先」で1件を開いているときの、その画面のデータ */
function rsPage(store: AppStore): RsPageData | undefined {
  const at = openedRs(store.getState());
  if (!at) return undefined;
  if (at.kind === 'project') return { kind: 'project', index: rsIndex, project: rsProject(at.id) };
  const corp = rsCorps().find(c => c.id === at.id) ?? null;
  return { kind: 'payee', index: rsIndex, corp, projects: (corp?.p ?? []).map(rsProject).filter(p => p !== null) };
}

/** 確かめの「いま」：集めた動きの日時の1分あと。「きょう」は、その日本時間の日 */
export const now = new Date(Date.parse(data.updates.generatedAt) + 60 * 1000);
export const today = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
/** いちばん新しい記録の日。法案の記録と、人が書いた動きは、動きを集めた日より、後のことがある（shared/recorded.ts） */
export const lastDay = [...data.updates.items, ...data.matters.items].map(x => jstDayOf(model.recordedAt(x)) ?? today).reduce((a, b) => (a > b ? a : b), today);

const envAt = (hash: string): Env => ({ readHash: () => hash, writeHash: () => undefined, isOverlay: () => false, now: () => now });
/** hash の画面を開いた所。preset は、マイページの設定の例 */
export const open = (hash = 'home', preset?: 'person' | 'biz'): AppStore => {
  const store = new AppStore(model, envAt(hash));
  if (preset) {
    store.usePreset(preset);
    if (hash.startsWith('find/')) store.showProgram(hash.slice(5));
  }
  return store;
};
export const ctxOf = (store: AppStore, on = today): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: on });
export const ask = (q: string, store = open(), on = today): ChatReply => localAnswer(q, ctxOf(store, on), undefined, { index: () => rsIndex, page: () => rsPage(store) });
export const prog = (id: string) => model.programs.find(p => p.id === id)!;
/**
 * まだ予算データに無い年度（name は「来年度（令和9年度）」、fy はその年度）の額を聞かれた答えの、はじめの行。
 * その年度の予算の案が決まっていれば、その額（言い方は chat/draftBudget.test.ts）。記録が無ければ、まだ入っていないこと
 */
export function nextBudgetLine(name: string, fy: number): RegExp {
  const drafted = data.matters.items.some(m => m.title.normalize('NFKC') === `${fyLabel(fy)}予算` && /^総額/.test(m.amount ?? ''));
  return new RegExp(`^${name}の予算${drafted ? 'の政府案(?:は、総額|では、)[^\\n]*' : 'は、まだこのサイトに入っていません。'}下の額は、${model.fy.label}の当初予算です。$`);
}
/** 答えのボタン（1つめから） */
export const acts = (a: ChatReply): ReplyAction[] => [...(a.action ? [a.action] : []), ...(a.actions ?? [])];
