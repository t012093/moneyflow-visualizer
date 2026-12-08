import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_PROFILE_LOCAL, AI_PROFILE_RULE, AI_PROFILE_SWITCH } from '../content.ts';
import { aiProfileSummary, profileForAi } from '../lib/aiProfile.ts';
import { cleanProfile, PRESETS } from '../lib/profile.ts';
import { aiSwitchLine } from './AiSwitch.tsx';

describe('「設定の要約をAIに送る」', () => {
  it('はじめはオフ。オンにするまで送らない', () => {
    const pf = cleanProfile(PRESETS.biz);
    expect(pf.sendToAi).toBe(false);
    expect(profileForAi(pf)).toBeUndefined();
    expect(profileForAi({ ...pf, sendToAi: true })).toBe(aiProfileSummary(pf));
  });

  it('切りかえのそばの1行は、送る要約そのもの（送るのと同じ関数で作る）。立場をえらぶまでは、送るものが無いと言う', () => {
    const pf = cleanProfile(PRESETS.biz);
    const summary = aiProfileSummary(pf);
    expect(summary).toMatch(/^立場：事業者／/);
    expect(aiSwitchLine(summary, false)).toBe(`オンにすると送る要約：「${summary}」`);
    expect(aiSwitchLine(summary, true)).toBe(`送る要約：「${summary}」`);
    expect(aiSwitchLine(aiProfileSummary(cleanProfile(null)), true)).toBe('立場をえらぶまでは、オンにしても送りません。');
  });

  it('約束の文は、切りかえの名前を使い、はじめはオフと言う。手元の規則とのちがいも言う', () => {
    expect(AI_PROFILE_RULE).toContain(`「${AI_PROFILE_SWITCH}」をオンにしたときだけ送ります。はじめはオフです。`);
    expect(AI_PROFILE_LOCAL).toContain('かんたん応答');
  });

  it('yukue/docs/server.md と web/README.md は、「このサイトについて」と同じ文で約束を書く', () => {
    for (const rel of ['../../../docs/server.md', '../../README.md']) {
      const doc = readFileSync(new URL(rel, import.meta.url), 'utf8');
      expect(doc, rel).toContain(AI_PROFILE_RULE + AI_PROFILE_LOCAL);
      // 前の名前（はじめからオンだったころ）は残さない
      expect(doc, rel).not.toContain('AIの回答に、この設定を使う');
    }
  });
});
