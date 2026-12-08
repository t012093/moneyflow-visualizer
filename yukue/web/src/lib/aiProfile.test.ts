import { describe, expect, it } from 'vitest';
import { buildChatRequest } from '../chat/request.ts';
import { AI_SEND_AFTER, AI_SENDS, aiSendNotes, profileForAi } from './aiProfile.ts';
import { draftRequest } from './draft.ts';
import { applyPreset, cleanProfile, PF0, type Profile } from './profile.ts';

const pf = (over: Partial<Profile>): Profile => cleanProfile({ ...PF0, ...over });

describe('マイページの「AIに送るもの」は、送る中身と同じ', () => {
  it('「AIに聞く」で送る中身の項目は、どれも一覧にある（設定を切っていても、質問・やりとり・画面の名前は送る）', () => {
    const off = pf({ ...applyPreset('person', PF0), sendToAi: false });
    const built = buildChatRequest({
      question: 'いま締切が近い制度は？',
      history: [
        { role: 'user', text: '基本手当について' },
        { role: 'assistant', text: 'ハローワークで…' }
      ],
      screen: { view: 'apply', label: '申請の準備 › 雇用保険の基本手当（失業給付）' },
      profile: profileForAi(off)
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const keys = Object.keys(built.request);
    expect(keys.sort()).toEqual(['messages', 'screen']);
    for (const key of keys) expect(Object.keys(AI_SENDS.chat)).toContain(key);
    // 設定を切っているときの文も、送る項目（やりとり・画面の名前）を言う
    const note = aiSendNotes(false).chat;
    expect(note).toContain(AI_SENDS.chat.messages);
    expect(note).toContain(AI_SENDS.chat.screen);
    expect(note).not.toContain('設定の要約');
    expect(note).toContain('AIの答えもふくむ');
    expect(note).toContain('制度の名前');
  });

  it('設定を使うときは、設定の要約も送ると言う（AIにつながると分かっているときだけ）', () => {
    const on = pf({ ...applyPreset('person', PF0), sendToAi: true });
    const summary = profileForAi(on);
    expect(summary).toBeTruthy();
    const built = buildChatRequest({ question: 'こんにちは', history: [], screen: { view: 'me', label: 'マイページ' }, profile: summary });
    expect(built.ok && Object.keys(built.request).sort()).toEqual(['messages', 'profile', 'screen']);
    const note = aiSendNotes(true);
    expect(note.chat).toContain('設定の要約は、AIにつながると分かっているときだけ添えます');
    expect(note.draft).toContain(AI_SENDS.draft.profile);
  });

  it('下書きで送る中身の項目も、どれも一覧にあり、設定を切っていれば設定の要約は言わない', () => {
    const off = pf({ ...applyPreset('biz', PF0), sendToAi: false });
    const reqOff = draftRequest('jizoku-p', '答え1', '答え2', off);
    expect(Object.keys(reqOff).sort()).toEqual(['answers', 'programId']);
    for (const key of Object.keys(reqOff)) expect(Object.keys(AI_SENDS.draft)).toContain(key);
    expect(aiSendNotes(false).draft).toBe('下書き：「AIに下書きを頼む」を押したときに、どの制度の下書きか、下書きの問いへの答えを送ります。');

    const on = pf({ ...applyPreset('biz', PF0), sendToAi: true });
    const reqOn = draftRequest('jizoku-p', '答え1', '', on);
    expect(Object.keys(reqOn).sort()).toEqual(['answers', 'profile', 'programId']);
    for (const key of Object.keys(reqOn)) expect(Object.keys(AI_SENDS.draft)).toContain(key);
    expect(aiSendNotes(true).draft).toBe('下書き：「AIに下書きを頼む」を押したときに、どの制度の下書きか、下書きの問いへの答え、設定の要約を送ります。');
  });

  it('送り先は、サーバーとAIの会社。サーバーは保存しない', () => {
    expect(AI_SEND_AFTER).toContain('Anthropic');
    expect(AI_SEND_AFTER).toContain('保存しません');
  });
});
