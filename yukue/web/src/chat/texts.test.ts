import { describe, expect, it } from 'vitest';
import { CHAT_FOOTNOTE, CHAT_MODE_LABEL } from '../content.ts';
import { AI_FOOTNOTE, AI_MODE_LABEL, AI_PROFILE_FOOTNOTE, BY_LABEL, condAskLabel, FALLBACK_NOTE, waitText, whoAnswers } from './texts.ts';

describe('条件を聞くボタン', () => {
  it('サーバーがあれば「条件をAIに確認」。無い作りでは、AIに確認するとは言わない', () => {
    expect(condAskLabel('https://api.example.org')).toBe('条件をAIに確認');
    expect(condAskLabel(null)).toBe('条件を「AIに聞く」で見る');
  });
});

describe('だれが答えるかの言い方', () => {
  it('サーバーなし：かんたん応答。AIではなく、何も送らない', () => {
    const w = whoAnswers('local', 'up');
    expect(w.tag).toBe(CHAT_MODE_LABEL);
    expect(w.line).toBe(CHAT_FOOTNOTE);
    expect(w.state).toBe('');
    expect(w.more).toMatch(/このブラウザーの外へは送りません/);
    expect(w.line + w.more).not.toMatch(/提供元|AIの会社|Anthropic|試作|サンプル/);
  });

  it('AIにつながる：AIが回答。質問はAIの会社（Anthropic）にも送ると1行で言い、くわしくはサーバーと会社の名前', () => {
    const w = whoAnswers('ai', 'up');
    expect(w.tag).toBe(AI_MODE_LABEL);
    expect(w.line).toMatch(/AIの会社（Anthropic）にも送ります/);
    expect(w.more).toMatch(/このサイトのサーバーとAIの会社（Anthropic）/);
    expect(w.more).toMatch(/かんたん応答/);
  });

  it('設定の要約も送るとき：AIにつながると分かっているあいだだけ、そう言う（ホームの聞く欄の1行）', () => {
    expect(whoAnswers('ai', 'up', true).line).toBe(AI_PROFILE_FOOTNOTE);
    expect(whoAnswers('ai', 'up').line).toBe(AI_FOOTNOTE);
    expect(whoAnswers('local', 'up', true)).toEqual(whoAnswers('local', 'up'));
    for (const st of ['down', 'unknown'] as const) expect(whoAnswers('ai', st, true)).toEqual(whoAnswers('ai', st));
  });

  it('AIにつながらない（鍵がない・届かない）：札は「かんたん応答」、横に「AIにつながりません」。AIが答えるとも、AIの会社に送るとも言わない', () => {
    const w = whoAnswers('ai', 'down');
    expect(w.tag).toBe(CHAT_MODE_LABEL);
    expect(w.state).toBe('AIにつながりません');
    expect(w.line).toMatch(/決まった規則で答えます/);
    expect(w.tag + w.title + w.line).not.toMatch(/AIが回答|AIが答えます|提供元|AIの会社/);
    expect(w.more).toMatch(/AIの会社（Anthropic）には届かず/);
    expect(w.more).toMatch(/設定は、つながらないあいだは送りません/);
  });

  it('確かめているあいだ：AIが答えるとは言わない', () => {
    const w = whoAnswers('ai', 'unknown');
    expect(w.tag).not.toBe(AI_MODE_LABEL);
    expect(w.title).toMatch(/確かめて/);
    expect(w.line).toMatch(/確かめて/);
    expect(w.tag + w.title + w.line).not.toMatch(/AIが回答|AIが答えます|提供元|AIの会社|送ります/);
  });

  it('答えの印と、代わりに答えたときの1行', () => {
    expect(BY_LABEL).toEqual({ ai: 'AIの回答', local: CHAT_MODE_LABEL });
    expect(FALLBACK_NOTE).toMatch(/AIにつながらない/);
    for (const s of ['local', 'ai'] as const) for (const st of ['unknown', 'up', 'down'] as const) expect(JSON.stringify(whoAnswers(s, st))).not.toMatch(/試作|サンプル|公開版/);
  });
});

describe('待ち時間の言い方', () => {
  it('分か時間で言う（秒では言わない）。分からなければ空', () => {
    expect(waitText(1)).toBe('約1分');
    expect(waitText(59)).toBe('約1分');
    expect(waitText(90)).toBe('約2分');
    expect(waitText(600)).toBe('約10分');
    expect(waitText(3600)).toBe('約1時間');
    expect(waitText(12 * 3600)).toBe('約12時間');
    for (const v of [undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(waitText(v)).toBe('');
  });
});
