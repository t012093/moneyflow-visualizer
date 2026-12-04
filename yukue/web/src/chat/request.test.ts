import { describe, expect, it } from 'vitest';
import type { ChatTurn } from '../../../shared/chat.ts';
import { applyPreset, cleanProfile, PF0, type Profile } from '../lib/profile.ts';
import { aiProfileSummary, buildChatRequest, CHAT_LIMITS, clipChars, profileForAi } from './request.ts';

const pf = (over: Partial<Profile>): Profile => cleanProfile({ ...PF0, ...over });
const turns = (n: number, text = (i: number) => `やりとり${i}`): ChatTurn[] =>
  Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: text(i) }));
const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

describe('設定の要約', () => {
  it('マイページの項目の名前と、えらんだものの言い方で書く', () => {
    expect(aiProfileSummary(applyPreset('person', PF0))).toBe('立場：個人／住んでいる都道府県：東京都／子ども：小・中学生／働き方：会社員・公務員／雇用保険：入っている・入っていた／世帯の年収のめやす：300〜600万円');
    expect(aiProfileSummary(applyPreset('biz', PF0))).toBe('立場：事業者／活動している都道府県：大阪府／事業の形：個人事業主／業種：小売・飲食／創業からの年数：2年／従業員の数：3人／取り組みたいこと：販路を広げる・賃上げ');
    expect(aiProfileSummary(pf({ kind: 'npo', oform: 'npo', staff: '05', aims: ['gx'] }))).toBe('立場：NPO・団体／団体の形：NPO法人／職員の数：5人／取り組みたいこと：脱炭素（GX）');
    expect(aiProfileSummary(pf({ kind: 'local', pref: '長野県' }))).toBe('立場：自治体／活動している都道府県：長野県');
  });

  it('立場がなければ空。その立場の画面にない項目、数でない人数は入れない', () => {
    expect(aiProfileSummary(PF0)).toBe('');
    expect(aiProfileSummary(pf({ pref: '東京都', work: 'emp' }))).toBe('');
    const s = aiProfileSummary(pf({ kind: 'person', bform: 'sme', staff: '40', aims: ['wage'] }));
    expect(s).toBe('立場：個人');
    expect(aiProfileSummary(pf({ kind: 'biz', staff: '三人', years: '-1' }))).toBe('立場：事業者');
  });

  it('600字を超えない', () => {
    const long = pf({ kind: 'person', pref: 'あ'.repeat(2000) });
    expect(aiProfileSummary(long).length).toBeLessThanOrEqual(CHAT_LIMITS.maxProfileChars);
  });

  it('「設定の要約をAIに送る」を切っているときは、何も送らない', () => {
    // はじめはオフ：設定を入れただけでは送らない
    expect(profileForAi(applyPreset('person', PF0))).toBeUndefined();
    const on = { ...applyPreset('person', PF0), sendToAi: true };
    expect(profileForAi(on)).toContain('立場：個人');
    const off = { ...on, sendToAi: false };
    expect(profileForAi(off)).toBeUndefined();
    const built = buildChatRequest({ question: '私に合う制度は？', history: [], screen: { view: 'find', label: '制度をさがす' }, profile: profileForAi(off) });
    expect(built.ok && built.request).toEqual({ messages: [{ role: 'user', text: '私に合う制度は？' }], screen: { view: 'find', label: '制度をさがす' } });
    expect(built.ok && JSON.stringify(built.request)).not.toMatch(/profile|立場|東京都/);
    // 何も入れていなければ、オンでも送らない
    expect(profileForAi(PF0)).toBeUndefined();
  });
});

describe('送るものを組み立てる', () => {
  it('これまでのやりとりに、いまの質問を足す。画面と設定の要約を添える', () => {
    const built = buildChatRequest({
      question: '  防衛費は？ ',
      history: [{ role: 'user', text: 'こんにちは' }, { role: 'assistant', text: 'はい' }],
      screen: { view: 'flow', label: 'お金の流れ › 防衛' },
      profile: '立場：個人'
    });
    expect(built).toEqual({
      ok: true,
      dropped: 0,
      request: {
        messages: [
          { role: 'user', text: 'こんにちは' },
          { role: 'assistant', text: 'はい' },
          { role: 'user', text: '防衛費は？' }
        ],
        screen: { view: 'flow', label: 'お金の流れ › 防衛' },
        profile: '立場：個人'
      }
    });
  });

  it('20件を超えるときは、古いものから外す。最初は質問から始める。空の答えは送らない', () => {
    const built = buildChatRequest({ question: '最後の質問', history: [{ role: 'assistant', text: '' }, ...turns(30)] });
    if (!built.ok) throw new Error('ok のはず');
    const m = built.request.messages;
    expect(m.length).toBeLessThanOrEqual(CHAT_LIMITS.maxMessages);
    expect(m[0]?.role).toBe('user');
    expect(m.at(-1)).toEqual({ role: 'user', text: '最後の質問' });
    expect(m.at(-2)?.text).toBe('やりとり29');
    expect(built.dropped).toBe(30 - (m.length - 1));
    // 19件残すと先頭が答え（assistant）になるので、それも外して18件
    expect(m).toHaveLength(19);
  });

  it('過去のやりとりは2,000字まで。いまの質問は削らずに、長すぎると知らせる', () => {
    const built = buildChatRequest({ question: 'q', history: [{ role: 'user', text: 'あ'.repeat(2500) }, { role: 'assistant', text: '答え' }] });
    expect(built.ok && built.request.messages[0]?.text.length).toBe(2000);
    expect(built.ok && built.request.messages[0]?.text.endsWith('…')).toBe(true);
    expect(buildChatRequest({ question: 'あ'.repeat(2000), history: [] }).ok).toBe(true);
    expect(buildChatRequest({ question: 'あ'.repeat(2001), history: turns(4) })).toEqual({ ok: false, reason: 'too_long', chars: 2001, max: 2000 });
  });

  it('本文の大きさの上限に入るまで、古いやりとりを外す（日本語は1字3バイト）', () => {
    const big = turns(19, i => String(i % 10).repeat(1) + 'あ'.repeat(1999));
    const built = buildChatRequest({ question: 'い'.repeat(2000), history: big, screen: { view: 'home', label: 'ホーム' }, profile: 'う'.repeat(600) });
    if (!built.ok) throw new Error('ok のはず');
    expect(bytes(built.request)).toBeLessThanOrEqual(CHAT_LIMITS.maxBodyBytes);
    expect(built.request.messages.at(-1)?.text).toBe('い'.repeat(2000));
    expect(built.request.messages[0]?.role).toBe('user');
    expect(built.dropped).toBeGreaterThan(0);
  });

  it('画面の言い方は200字まで、画面のIDは40字まで', () => {
    const built = buildChatRequest({ question: 'q', history: [], screen: { view: 'v'.repeat(50), label: 'ら'.repeat(300) } });
    expect(built.ok && built.request.screen?.label.length).toBe(200);
    expect(built.ok && built.request.screen?.view.length).toBe(40);
  });

  it('切るときは、2つで1文字のもの（絵文字など）を途中で切らない', () => {
    expect(clipChars('abc', 3)).toBe('abc');
    expect(clipChars('abcd', 3)).toBe('ab…');
    const s = 'a😀b';
    expect(clipChars(s, 3)).toBe('a…');
    expect(clipChars(s, 3).length).toBeLessThanOrEqual(3);
  });
});

describe('設定の要約は、下書き・マイページと同じ1つの関数', () => {
  it('chat/request.ts の要約は lib/aiProfile.ts のもの（送る文と、マイページに出す文が同じ）', async () => {
    const lib = await import('../lib/aiProfile.ts');
    const draft = await import('../lib/draft.ts');
    expect(aiProfileSummary).toBe(lib.aiProfileSummary);
    expect(profileForAi).toBe(lib.profileForAi);
    expect(lib.MAX_PROFILE_CHARS).toBe(CHAT_LIMITS.maxProfileChars);
    const biz = { ...applyPreset('biz', PF0), sendToAi: true };
    expect(draft.draftProfile(biz)).toBe(profileForAi(biz));
    expect(draft.draftProfile(biz)).toBeTruthy();
    expect(draft.draftProfile({ ...biz, sendToAi: false })).toBeUndefined();
  });
});
