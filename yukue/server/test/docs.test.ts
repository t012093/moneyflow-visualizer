import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHAT_TOOL_DEFS, FIXED_CHARS, firstCallReserveUsd, SYSTEM_PROMPT } from '../src/chat.ts';
import { loadConfig } from '../src/config.ts';

/**
 * docs/server.md の「費用」に書いた字数と額は、指示文と道具の定義の長さで決まる。
 * 道具の説明を書きかえると変わるので、文書の数字がいまのコードから数えたものと同じかを確かめる。
 * ずれたら、文書の数字を直す（この確かめのほうを合わせない）。直すところは、1回で全部言う。
 */
const DOC = readFileSync(new URL('../../docs/server.md', import.meta.url), 'utf8');
const n = (v: number) => v.toLocaleString('en-US');
const has = (...parts: string[]) => {
  const missing = parts.filter(p => !DOC.includes(p));
  assert.ok(!missing.length, `docs/server.md に、次の文がありません（いまのコードから数えた数字です）：${missing.map(p => `「${p}」`).join('、')}`);
};

test('docs/server.md：指示文と道具の定義の字数は、いまのコードのもの', () => {
  const tools = JSON.stringify(CHAT_TOOL_DEFS).length;
  assert.equal(FIXED_CHARS, SYSTEM_PROMPT.length + tools);
  // 1回の質問で読む量の上限（送られた会話 40,914字、道具の結果 32,000字＋決まった文 1,600字は、既定の上限から）
  const perCall = 6 * (FIXED_CHARS + 40914);
  has(
    `（${n(FIXED_CHARS)}字：指示文${n(SYSTEM_PROMPT.length)}字と、道具の定義${n(tools)}字）`,
    `指示文と道具の定義：${n(FIXED_CHARS)}字`,
    `6回 × (${n(FIXED_CHARS)} + 40,914) + 5回 × (32,000 + 1,600) = ${n(perCall)} + 168,000 = **${n(perCall + 168000)}字**`
  );
});

test('docs/server.md：最初の1回に取っておく額の例と、同時に答えられる数は、既定の設定で数えたもの', () => {
  const chat = loadConfig({}).chat;
  const limits = loadConfig({}).limits;
  const r1 = firstCallReserveUsd({ messages: [{ role: 'user', text: '防衛費はいくら？' }] }, '2026-12-02', chat);
  const write = (chat.maxTokens * chat.prices.output) / 1e6;
  assert.equal(write, 0.16);
  const chars = Math.round(((r1 - write) * 1e6) / Math.max(chat.prices.input, chat.prices.cacheWrite));
  const shown = r1.toFixed(3);
  const share = (limits.dailyBudgetUsd * limits.clientSharePct) / 100;
  const perClient = Math.floor(share / r1);
  const all = Math.floor(limits.dailyBudgetUsd / r1);
  has(
    `${n(chars)}字（指示文と道具の定義 ${n(FIXED_CHARS)}字、送る会話 ${n(chars - FIXED_CHARS)}字）× 5ドル ÷ 1,000,000 + 0.16ドル = 約**${shown}ドル**`,
    `同時に答えるのは${perClient}問まで（${shown} × ${perClient} = ${(Number(shown) * perClient).toFixed(3)} で、${share}ドルに入るのは${perClient}つ）`,
    `全体では${all}問まで（${limits.dailyBudgetUsd} ÷ ${shown} = ${(limits.dailyBudgetUsd / Number(shown)).toFixed(1)}）`,
    `同時に答えるのは、既定では1人${perClient}問までです`
  );
});
