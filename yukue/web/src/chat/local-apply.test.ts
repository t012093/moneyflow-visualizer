import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cleanPrograms } from '../data/load.ts';
import files from '../data/files.json';
import { applySteps, DRAFT_HELP } from '../lib/apply.ts';
import { isOver, statusLine } from '../lib/find.ts';
import { AppStore, type Env } from '../state/store.ts';
import { addDays } from '../test/days.ts';
import { makeModel } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext } from './types.ts';

/**
 * かんたん応答の「申請で気をつけることは？」（申請の準備の提出の段階のボタン「気をつけることをAIに聞く」が聞く文）を、
 * 実際の制度のデータ（yukue/data/programs/curated.json）で確かめる。答えは、申請の準備の画面の段階（lib/apply.ts の applySteps）と同じ：
 * そろえるものの一覧がない制度に「そろえるものは次のとおりです」と言わず、下書きのひな形がない制度・受付が終わった回に下書きを言わない。
 * 受付が終わった回には、終わったことと、前の回の提出先だけ（「余裕をもって申請してください」などの案内は言わない）
 */
const file = fileURLToPath(new URL(`../../../data/${files.programs}`, import.meta.url));
const programs = cleanPrograms(JSON.parse(readFileSync(file, 'utf8')) as Program[]) ?? [];
const byId = new Map(programs.map(p => [p.id, p]));
const TODAY = '2026-12-05';

/** list は答えに使う制度の一覧（はじめは実際のデータ。1件だけ差しかえて確かめるときは swap） */
function ask(p: Program, list: readonly Program[] = programs, today = TODAY, what = 'の申請で気をつけることは？'): string {
  const env: Env = { readHash: () => 'apply', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${today}T03:00:00Z`) };
  const model = makeModel({ programs: [...list] });
  const store = new AppStore(model, env);
  const ctx: ChatContext = { model, state: store.getState(), screen: screenLabel(model, store.getState()), today };
  return localAnswer(`「${p.name}」${what}`, ctx).text;
}
/** 実際のデータの1件だけを p に差しかえた一覧（ほかの制度はそのまま） */
const swap = (p: Program): Program[] => programs.map(x => (x.id === p.id ? p : x));

const real = (id: string): Program & { apply: NonNullable<Program['apply']> } => {
  const p = byId.get(id);
  if (!p?.apply) throw new Error(`申請の準備ができる制度がデータにない：${id}`);
  return p as Program & { apply: NonNullable<Program['apply']> };
};

describe('かんたん応答：申請で気をつけること（実際の制度のデータ）', () => {
  it('そろえるものの一覧がない制度は、提出先のあと、すぐ「提出はご本人が行います」', () => {
    for (const id of ['kihon', 'jukyo']) {
      const p = real(id);
      expect(p.apply.needs, id).toHaveLength(0);
      const a = ask(p);
      expect(a, id).not.toContain('そろえるもの');
      expect(a, id).not.toContain('下書き');
      expect(a, id).toContain(`${p.name}の提出先は、${p.apply.where}です。${p.apply.whereNote}\n提出はご本人が行います。`);
    }
  });

  it('一覧がある制度は、その一覧を並べる（下書きのひな形がなければ、下書きは言わない）', () => {
    const p = real('shinmono');
    expect(p.apply.needs.length).toBeGreaterThan(0);
    expect(p.apply.draft).toBeFalsy();
    const a = ask(p);
    expect(a).toContain(`\nそろえるものは次のとおりです。\n${p.apply.needs.map(n => `・${n.name}`).join('\n')}\n提出はご本人が行います。`);
    expect(a).not.toContain('下書き');
  });

  it('下書きのひな形がある制度だけ、受付中の回に、申請の準備で下書きまで手伝うことを言う（受付が終わった回には言わない）', () => {
    const p = real('jizoku-p');
    expect(p.apply.draft).toBeTruthy();
    const list = `${p.apply.needs.map(n => `・${n.name}`).join('\n')}`;
    // 受付中の回は、データの日によって無いことがある（2026年12月15日に第4回が締め切られた）。決まりそのものは毎回見たいので、
    // 実際の1件を、第4回の受付中の形（締切 2026年12月15日・発行依頼の期限 12月4日。公募要領 第9版）にして確かめる
    const open: Program = { ...p, status: 'open', statusText: '受付中 ・ 2026年12月15日 17時まで', deadline: '2026-12-15', cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] };
    expect(isOver(open, TODAY)).toBe(false);
    expect(ask(open, swap(open))).toContain(`${list}\n申請の準備では、${DRAFT_HELP}\n提出はご本人が行います。`);
    // 受付が終わった回（締切を過ぎた・データの状態が「受付終了」）は、下書きのことも、そろえるものも言わない
    const ended: Program = { ...p, status: 'closed', statusText: '第4回の受付は2026年12月15日 17時に終わりました（次の回は未発表）', deadline: undefined, cutoffs: undefined };
    const cases: [Program, string][] = [
      [open, '2026-12-16'],
      [ended, '2026-12-17']
    ];
    for (const [q, day] of cases) {
      const where = `${q.status} ${day}`;
      expect(isOver(q, day), where).toBe(true);
      const a = ask(q, swap(q), day);
      expect(a, where).not.toContain(list);
      expect(a, where).not.toContain(DRAFT_HELP);
      expect(a, where).not.toContain('下書き');
    }
  });

  it('受付が終わった回：終わったことと、前の回の提出先だけ。出し方の案内・そろえるもの・「提出はご本人が行います」は言わない', () => {
    const all = programs.filter(p => p.apply);
    // いま受付が終わっている制度と、締切のある制度の、締切を過ぎたあと
    const cases = all.flatMap((p): [Program, string][] => (p.status === 'closed' ? [[p, TODAY]] : p.deadline ? [[p, addDays(p.deadline, 1)], [p, addDays(p.deadline, 50)]] : []));
    expect(cases.length).toBeGreaterThan(0);
    for (const [p, day] of cases) {
      const a = ask(p, programs, day);
      expect(a, `${p.id} ${day}`).toBe(`${statusLine(p, day).replace(/。?$/, '。')}\n前の回の提出先は、${p.apply!.where}でした。次の回では変わることがあります。`);
      // 書類を聞かれたら、前の回のものだと言って並べる
      const papers = ask(p, programs, day, 'の申請に必要な書類は？');
      const list = p.apply!.needs.map(n => `・${n.name}`).join('\n');
      expect(papers, p.id).toBe(
        list
          ? `${statusLine(p, day).replace(/。?$/, '。')}\n前の回の提出先は、${p.apply!.where}でした。\n前の回で必要だったものは、次のとおりです。\n${list}\n次の回では変わることがあります。`
          : a
      );
    }
  });

  it('どの制度でも、答えの「そろえるもの」と「下書き」は、申請の準備の画面の段階と同じ（受付が終わった回は、上のとおり）', () => {
    const ready = programs.filter(p => p.apply && !isOver(p, TODAY));
    expect(ready.length).toBeGreaterThan(0);
    for (const p of ready) {
      if (!p.apply) continue;
      const steps = applySteps(p.apply, false);
      const a = ask(p);
      expect(a.includes('そろえるものは次のとおりです。'), p.id).toBe(steps.includes(1));
      expect(a.includes(DRAFT_HELP), p.id).toBe(steps.includes(2));
      // 一覧の見出しのあとに、何も並べない答えはない
      expect(a, p.id).not.toMatch(/次のとおりです。\n(?!・)/);
    }
  });
});
