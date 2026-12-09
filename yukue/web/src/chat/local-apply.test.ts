import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cleanPrograms } from '../data/load.ts';
import files from '../data/files.json';
import { applySteps, DRAFT_HELP } from '../lib/apply.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel } from '../test/fixtures.ts';
import type { Program } from '../types.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext } from './types.ts';

/**
 * かんたん応答の「申請で気をつけることは？」（申請の準備の提出の段階のボタン「気をつけることをAIに聞く」が聞く文）を、
 * 実際の制度のデータ（yukue/data/programs/curated.json）で確かめる。答えは、申請の準備の画面の段階（lib/apply.ts の applySteps）と同じ：
 * そろえるものの一覧がない制度に「そろえるものは次のとおりです」と言わず、下書きのひな形がない制度に下書きを言わない
 */
const file = fileURLToPath(new URL(`../../../data/${files.programs}`, import.meta.url));
const programs = cleanPrograms(JSON.parse(readFileSync(file, 'utf8')) as Program[]) ?? [];
const byId = new Map(programs.map(p => [p.id, p]));
const TODAY = '2026-12-05';

function ask(p: Program): string {
  const env: Env = { readHash: () => 'apply', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${TODAY}T03:00:00Z`) };
  const model = makeModel({ programs });
  const store = new AppStore(model, env);
  const ctx: ChatContext = { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: TODAY };
  return localAnswer(`「${p.name}」の申請で気をつけることは？`, ctx).text;
}

const real = (id: string): Program & { apply: NonNullable<Program['apply']> } => {
  const p = byId.get(id);
  if (!p?.apply) throw new Error(`申請の準備ができる制度がデータにない：${id}`);
  return p as Program & { apply: NonNullable<Program['apply']> };
};

describe('かんたん応答：申請で気をつけること（実際の制度のデータ）', () => {
  it('そろえるものの一覧がない制度は、提出先のあと、すぐ「提出はご本人が行います」', () => {
    for (const id of ['kihon', 'gx-p', 'jukyo']) {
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

  it('下書きのひな形がある制度だけ、申請の準備で下書きまで手伝うことを言う', () => {
    const p = real('jizoku-p');
    expect(p.apply.draft).toBeTruthy();
    const a = ask(p);
    expect(a).toContain(`${p.apply.needs.map(n => `・${n.name}`).join('\n')}\n申請の準備では、${DRAFT_HELP}\n提出はご本人が行います。`);
  });

  it('どの制度でも、答えの「そろえるもの」と「下書き」は、申請の準備の画面の段階と同じ', () => {
    const ready = programs.filter(p => p.apply);
    expect(ready.length).toBeGreaterThan(0);
    for (const p of ready) {
      if (!p.apply) continue;
      const steps = applySteps(p.apply);
      const a = ask(p);
      expect(a.includes('そろえるものは次のとおりです。'), p.id).toBe(steps.includes(1));
      expect(a.includes(DRAFT_HELP), p.id).toBe(steps.includes(2));
      // 一覧の見出しのあとに、何も並べない答えはない
      expect(a, p.id).not.toMatch(/次のとおりです。\n(?!・)/);
    }
  });
});
