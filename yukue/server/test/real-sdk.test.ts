import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ChatEvent, DraftResponse } from '../../shared/chat.ts';
import { createAnthropicClient } from '../src/anthropic.ts';
import { runChat } from '../src/chat.ts';
import { runDraft } from '../src/draft.ts';
import { store, testConfig } from './helpers.ts';

/**
 * 本物の @anthropic-ai/sdk を、にせの通信（fetch）で動かす。
 * にせのクライアントでは見えない、SDK 自身の振る舞い（答えの読み取り、ストリームの組み立て）を確かめる。
 */

const data = store();
const chatCfg = testConfig().chat;
const sig = () => new AbortController().signal;

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function realClient(respond: (body: Record<string, unknown>, n: number) => Response) {
  const sent: Sent[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    const headers: Record<string, string> = {};
    new Headers(init?.headers as HeadersInit).forEach((v, k) => (headers[k] = v));
    sent.push({ url: String(url), headers, body });
    return respond(body, sent.length);
  };
  const client = createAnthropicClient({ timeoutMs: 5000, apiKey: 'sk-test', baseURL: 'https://fake.invalid', fetch, maxRetries: 0 });
  return { client, sent };
}

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const message = (content: unknown[], stop_reason: string | null) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content,
  stop_reason,
  stop_sequence: null,
  stop_details: stop_reason === 'refusal' ? { type: 'refusal', category: null, explanation: null } : null,
  usage
});
const json = (obj: unknown) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });
const sse = (events: Record<string, unknown>[]) =>
  new Response(events.map(e => `event: ${String(e.type)}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });

async function draftWith(content: unknown[], stop: string) {
  const { client, sent } = realClient(() => json(message(content, stop)));
  const out = await runDraft({ programId: 'jizoku-p', answers: { q1: 'コーヒー豆を売っています。' } }, { client, data, chat: chatCfg }, sig());
  return { out, body: out.body as DraftResponse & { error?: { code: string } }, sent };
}

describe('本物の SDK（にせの通信）：下書き', () => {
  test('途中で切れた（max_tokens）答えは、500 ではなく limit', async () => {
    const r = await draftWith([{ type: 'text', text: '{"sections":[{"id":"gaiyo","name":"事業の概要","text":"自家焙煎の' }], 'max_tokens');
    assert.equal(r.out.status, 200);
    assert.equal(r.body.stop, 'limit');
    assert.equal(r.out.log.stop, 'limit');
  });

  test('書きかけてから控えた（refusal）答えは refusal', async () => {
    const r = await draftWith([{ type: 'text', text: '{"sections":[' }], 'refusal');
    assert.equal(r.out.status, 200);
    assert.equal(r.body.stop, 'refusal');
  });

  test('ふつうの答え：決まった形とフォールバックの指定を送り、節をそろえて返す', async () => {
    const r = await draftWith([{ type: 'text', text: JSON.stringify({ sections: [{ id: 'gaiyo', name: '事業の概要', text: 'テスト' }] }) }], 'end_turn');
    assert.equal(r.out.status, 200);
    assert.equal(r.body.stop, 'end');
    if (r.body.stop !== 'end') return;
    assert.equal(r.body.sections[0]!.text, 'テスト');
    const req = r.sent[0]!;
    assert.match(req.url, /\/v1\/messages/);
    assert.match(req.headers['anthropic-beta'] ?? '', /server-side-fallback-2026-07-01/);
    assert.equal(req.body.fallbacks, 'default');
    assert.equal(req.body.stream, undefined);
    const oc = req.body.output_config as { effort: string; format: { type: string; schema: { type: string } } };
    assert.equal(oc.effort, 'low');
    assert.equal(oc.format.type, 'json_schema');
    assert.equal(oc.format.schema.type, 'object');
  });

  test('決まった形でない答えは 502', async () => {
    const r = await draftWith([{ type: 'text', text: 'ごめんなさい' }], 'end_turn');
    assert.equal(r.out.status, 502);
    assert.equal(r.body.error?.code, 'upstream');
  });
});

describe('本物の SDK（にせの通信）：会話', () => {
  const start = (n: number) => ({ type: 'message_start', message: { ...message([], null), usage: { ...usage, input_tokens: n } } });
  const toolTurn = (json: string) => [
    start(10),
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'search_projects', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: json } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } },
    { type: 'message_stop' }
  ];
  const answerTurn = (t: string) => [
    start(30),
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } },
    { type: 'message_stop' }
  ];

  async function chatWith(turns: Record<string, unknown>[][], maxTurns = 6) {
    const { client, sent } = realClient((_, n) => sse(turns[n - 1] ?? turns.at(-1)!));
    const events: ChatEvent[] = [];
    const summary = await runChat({ messages: [{ role: 'user', text: '事業は？' }] }, { client, data, chat: { ...chatCfg, maxTurns } }, e => events.push(e), sig());
    return { summary, events, sent };
  }

  test('道具を呼んでから答える：送る指定と、道具の結果の受け渡し', async () => {
    const r = await chatWith([toolTurn('{"query":"半導体","limit":2}'), answerTurn('答えです。')]);
    assert.equal(r.summary.stop, 'end');
    assert.equal(r.sent.length, 2);
    const b = r.sent[0]!.body;
    assert.equal(b.stream, true);
    assert.equal(b.fallbacks, 'default');
    assert.deepEqual(b.cache_control, { type: 'ephemeral' });
    assert.equal('thinking' in b, false);
    const second = r.sent[1]!.body.messages as { role: string; content: { type: string }[] }[];
    assert.equal(second.at(-1)!.content[0]!.type, 'tool_result');
    assert.deepEqual(r.summary.usage, { input: 40, output: 27, cacheRead: 0, cacheWrite: 0, turns: 2 });
  });

  test('道具の入力の JSON が壊れていたとき：やり直しも呼んだ回に数え、表示は1回だけ', async () => {
    const r = await chatWith([toolTurn('{"query": "半導体" "limit": }}')], 3);
    assert.equal(r.sent.length, 3, '上限の回数（3）までしか呼ばない');
    assert.equal(r.summary.stop, 'error');
    assert.equal(r.events.filter(e => e.type === 'tool').length, 1, '「調べています」は1回だけ');
    // 失敗した回も、届いていた分の使った量を数える
    assert.equal(r.summary.usage.turns, 3);
    assert.equal(r.summary.usage.input, 30);
  });
});
