import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { APIError } from '@anthropic-ai/sdk';
import type { BetaContentBlock, BetaMessageParam, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { ChatEvent, ChatRequest } from '../../shared/chat.ts';
import { buildMessages, echoContent, fitJson, runChat, SYSTEM_PROMPT, validateChatRequest, type ChatDeps } from '../src/chat.ts';
import { fakeClient, store, testConfig, text, toolUse, type FakeTurn } from './helpers.ts';
import { fallbackParams, readUsage } from '../src/anthropic.ts';

const data = store();
const NOW = () => new Date('2026-12-02T03:00:00Z');

async function chat(turns: FakeTurn[] | ((p: never, i: number) => FakeTurn), req?: Partial<ChatRequest>, opts: { maxTurns?: number; signal?: AbortSignal } = {}) {
  const client = fakeClient(turns as FakeTurn[]);
  const events: ChatEvent[] = [];
  const deps: ChatDeps = { client, data, chat: testConfig({ chat: { maxTurns: opts.maxTurns ?? 6 } }).chat, now: NOW };
  const request: ChatRequest = { messages: [{ role: 'user', text: '防衛費はいくら？' }], ...req };
  const summary = await runChat(request, deps, ev => events.push(ev), opts.signal ?? new AbortController().signal);
  const of = <K extends ChatEvent['type']>(k: K) => events.filter((e): e is Extract<ChatEvent, { type: K }> => e.type === k);
  return { client, events, summary, of, text: of('text').map(e => e.text).join(''), done: of('done')[0]! };
}

/** n 回目の呼び出しで、AIに返した道具の結果 */
function toolResults(messages: BetaMessageParam[]): BetaToolResultBlockParam[] {
  const last = messages.at(-1);
  assert.equal(last?.role, 'user');
  return (last!.content as BetaToolResultBlockParam[]).filter(b => b.type === 'tool_result');
}

describe('会話の進行（にせのクライアント）', () => {
  test('文だけの答え：少しずつ流し、最後に sources と done', async () => {
    const r = await chat([{ content: [text('防衛は9.0兆円です。出典：財務省')], stop_reason: 'end_turn' }], {
      screen: { view: 'flow', label: 'お金の流れ › 防衛' },
      profile: '事業者（中小企業）'
    });
    assert.equal(r.text, '防衛は9.0兆円です。出典：財務省');
    assert.ok(r.of('text').length > 1, '何回かに分けて流す');
    assert.deepEqual(r.events.slice(-2).map(e => e.type), ['sources', 'done']);
    assert.equal(r.done.stop, 'end');
    assert.equal(r.done.message, undefined);
    assert.deepEqual(r.done.usage, { input: 100, output: 20, cacheRead: 50, cacheWrite: 10, turns: 1 });

    // AIへの渡し方：モデル・effort・キャッシュ・フォールバック・道具の定義
    const p = r.client.calls[0]!;
    assert.equal(p.model, 'claude-opus-5-5');
    assert.deepEqual(p.output_config, { effort: 'low' });
    assert.equal('thinking' in p, false, '考える設定は既定のまま');
    assert.deepEqual(p.cache_control, { type: 'ephemeral' });
    const sys = p.system as { text: string; cache_control: unknown }[];
    assert.equal(sys[0]!.text, SYSTEM_PROMPT);
    assert.deepEqual(sys[0]!.cache_control, { type: 'ephemeral' });
    assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(p.fallbacks, 'default');
    assert.equal(p.tool_choice, undefined);
    assert.equal(p.tools?.length, 14);
    for (const t of p.tools as { eager_input_streaming?: boolean; input_schema: { type: string } }[]) {
      assert.equal(t.eager_input_streaming, true);
      assert.equal(t.input_schema.type, 'object');
    }
    // 画面から送られた情報は、質問に添える（指示文には入れない）
    const last = p.messages.at(-1)!;
    const blocks = last.content as { type: string; text: string }[];
    assert.match(blocks[0]!.text, /きょう：2026-12-02/);
    assert.match(blocks[0]!.text, /いま見ている画面：お金の流れ › 防衛/);
    assert.match(blocks[0]!.text, /事業者（中小企業）/);
    assert.equal(blocks[1]!.text, '防衛費はいくら？');
    assert.doesNotMatch(SYSTEM_PROMPT, /2026/);
    // 画面を動かせる行き先（支出先を含む）を、指示文でも伝える
    assert.match(SYSTEM_PROMPT, /支出先（法人）/);
    // データはどれも本物：「サンプル」の注意を伝えさせる文は、もう入れない。注意書きは、道具の結果にある名前で伝える
    assert.doesNotMatch(SYSTEM_PROMPT, /サンプル|試作/);
    assert.match(SYSTEM_PROMPT, /dataNote・notes・caveats/);
  });

  test('道具を呼んでから答える：調べている表示、道具の結果、出典', async () => {
    const r = await chat([
      { content: [toolUse('tu1', 'search', { query: '消費税' })], stop_reason: 'tool_use' },
      { content: [text('消費税の法案は国会で審議中です。')], stop_reason: 'end_turn' }
    ]);
    assert.deepEqual(r.of('tool'), [{ type: 'tool', name: 'search', label: 'データ全体から探しています' }]);
    assert.equal(r.done.stop, 'end');
    assert.equal(r.done.usage.turns, 2);
    assert.equal(r.client.calls.length, 2);
    const second = r.client.calls[1]!.messages;
    assert.equal(second.length, 3);
    assert.equal(second[1]!.role, 'assistant');
    const [res] = toolResults(second);
    assert.equal(res!.tool_use_id, 'tu1');
    assert.equal(res!.is_error, undefined);
    const body = JSON.parse(res!.content as string);
    assert.ok(body.groups.updates.items.some((u: { id: string }) => u.id === 'curated:vat'));
    const sources = r.of('sources')[0]!.sources;
    assert.ok(sources.some(s => s.url === 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm'));
    assert.deepEqual(r.summary.tools, ['search']);
  });

  test('画面を動かす：action を流し、AIには短く「表示しました」と返す（同じ操作は1回だけ）', async () => {
    const r = await chat([
      { content: [toolUse('a', 'show_flow', { id: 'defense' }), toolUse('b', 'show_flow', { id: 'defense' })], stop_reason: 'tool_use' },
      { content: [text('防衛の内訳を画面に出しました。')], stop_reason: 'end_turn' }
    ]);
    assert.deepEqual(r.of('action'), [{ type: 'action', label: 'お金の流れ › 防衛 を表示', action: { kind: 'flow', id: 'defense', drill: true } }]);
    const results = toolResults(r.client.calls[1]!.messages);
    assert.equal(results.length, 2, '2つの道具の結果を1つのメッセージで返す');
    const body = JSON.parse(results[0]!.content as string);
    assert.equal(body.screen, '画面に「お金の流れ › 防衛 を表示」を表示しました。');
    assert.equal(body.breakdown.length, 4, 'データも返す');
  });

  test('支出先を開く操作も流す', async () => {
    const r = await chat([
      { content: [toolUse('a', 'show_on_screen', { kind: 'payee', id: '5010001080795' })], stop_reason: 'tool_use' },
      { content: [text('この法人の支出を表示しました。')], stop_reason: 'end_turn' }
    ]);
    assert.deepEqual(r.of('action'), [{ type: 'action', label: 'この支出先を開く', action: { kind: 'payee', id: '5010001080795' } }]);
  });

  test('出典は重なりを除く', async () => {
    const r = await chat([
      { content: [toolUse('a', 'get_update', { id: 'curated:vat' }), toolUse('b', 'list_updates', { type: 'tax' }), toolUse('c', 'get_matter', { id: 'm:vat' })], stop_reason: 'tool_use' },
      { content: [text('答え')], stop_reason: 'end_turn' }
    ]);
    const urls = r.of('sources')[0]!.sources.map(s => s.url);
    assert.equal(urls.length, new Set(urls).size);
    assert.equal(urls.filter(u => u.endsWith('1DE342E.htm')).length, 1);
  });

  test('答えを控えた（refusal）：done.stop は refusal、画面に出す文を添える', async () => {
    const r = await chat([{ content: [text('途中まで')], stop_reason: 'refusal' }]);
    assert.equal(r.done.stop, 'refusal');
    assert.match(r.done.message ?? '', /お答えできませんでした/);
    assert.equal(r.client.calls.length, 1);
  });

  test('調べる回数の上限：最後の1回は道具を使わせず、それでも道具を呼んだら limit で止める', async () => {
    const always: FakeTurn = { content: [toolUse('t', 'get_calendar', {})], stop_reason: 'tool_use' };
    const r = await chat(() => always, {}, { maxTurns: 3 });
    assert.equal(r.client.calls.length, 3);
    assert.equal(r.client.calls[0]!.tool_choice, undefined);
    assert.deepEqual(r.client.calls[2]!.tool_choice, { type: 'none' });
    assert.equal(r.done.stop, 'limit');
    assert.match(r.done.message ?? '', /上限/);
    assert.equal(r.done.usage.turns, 3);
  });

  test('最後の1回で答えれば、ふつうに終わる', async () => {
    const r = await chat([
      { content: [toolUse('t', 'get_calendar', {})], stop_reason: 'tool_use' },
      { content: [text('予定は4件です。')], stop_reason: 'end_turn' }
    ], {}, { maxTurns: 2 });
    assert.equal(r.done.stop, 'end');
    assert.deepEqual(r.client.calls[1]!.tool_choice, { type: 'none' });
  });

  test('答えが長すぎた（max_tokens）・一時停止（pause_turn）', async () => {
    const long = await chat([{ content: [text('とちゅう')], stop_reason: 'max_tokens' }]);
    assert.equal(long.done.stop, 'limit');
    const paused = await chat([
      { content: [text('調べています')], stop_reason: 'pause_turn' },
      { content: [text('。答えです')], stop_reason: 'end_turn' }
    ]);
    assert.equal(paused.done.stop, 'end');
    assert.equal(paused.client.calls[1]!.messages.at(-1)!.role, 'assistant', '止まった返事をそのまま送り直す');
  });

  test('道具の入力が合わない・道具がないときは、エラーの結果を返して続ける', async () => {
    const r = await chat([
      { content: [toolUse('x', 'get_project', { id: 'abc' }), toolUse('y', 'no_such_tool', {})], stop_reason: 'tool_use' },
      { content: [text('見つかりませんでした。')], stop_reason: 'end_turn' }
    ]);
    const [a, b] = toolResults(r.client.calls[1]!.messages);
    assert.equal(a!.is_error, true);
    assert.match(String(a!.content), /入力の形が合いません/);
    assert.match(String(a!.content), /"received":\{"id":"abc"\}/);
    assert.equal(b!.is_error, true);
    assert.equal(r.done.stop, 'end');
  });

  test('道具の入力の JSON が読めなかったときは、同じ回をやり直す', async () => {
    const r = await chat([
      { content: [toolUse('t', 'search', {})], stop_reason: 'tool_use', throwInStream: new SyntaxError('Unexpected end of JSON input') },
      { content: [text('答え')], stop_reason: 'end_turn' }
    ]);
    assert.equal(r.client.calls.length, 2);
    assert.equal(r.done.stop, 'end');
    // やり直した回も料金がかかるので、呼んだ回と使った量に入れる
    assert.equal(r.done.usage.turns, 2);
    assert.equal(r.done.usage.input, 200);
  });

  test('やり直しは上限の回数に数え、同じ道具の表示はくり返さない', async () => {
    const broken: FakeTurn = { content: [toolUse('t', 'search', { query: 'x' })], stop_reason: 'tool_use', throwInStream: new SyntaxError('Bad JSON'), throwAt: 3 };
    const r = await chat([broken, broken, broken], {}, { maxTurns: 2 });
    assert.equal(r.client.calls.length, 2, '上限（2回）までしか呼ばない');
    assert.equal(r.of('tool').length, 1, '「調べています」は1回だけ');
    assert.equal(r.done.stop, 'error');
    assert.equal(r.done.usage.turns, 2);
  });

  test('API のエラー：error を流してから done（error）', async () => {
    const r = await chat([{ content: [], stop_reason: 'end_turn', throwInStream: new APIError(529, { type: 'overloaded_error' }, 'Overloaded', new Headers()) }]);
    assert.deepEqual(r.of('error').map(e => e.code), ['upstream']);
    assert.equal(r.done.stop, 'error');
    assert.equal(r.client.calls.length, 1, 'API のエラーはやり直さない');
    assert.match(r.summary.error ?? '', /API 529/);
  });

  test('時間切れ：timeout として知らせる', async () => {
    const ctl = new AbortController();
    ctl.abort('timeout');
    const r = await chat([{ content: [text('x')], stop_reason: 'end_turn' }], {}, { signal: ctl.signal });
    assert.deepEqual(r.of('error').map(e => e.code), ['timeout']);
    assert.equal(r.done.stop, 'error');
  });

  test('途中で別のモデルに引き継がれたとき：区切りより前の道具の呼び出しは送り返さず、実行もしない', async () => {
    const r = await chat([
      {
        content: [
          { type: 'thinking', thinking: '', signature: 's1' },
          text('前半'),
          toolUse('before', 'get_calendar', {}),
          { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-5' }, trigger: { type: 'refusal' } },
          text('後半'),
          toolUse('after', 'search', { query: '予算' })
        ],
        stop_reason: 'tool_use',
        // いちばん上の数は答えたモデルの分だけ。試みごとの記録（iterations）には断ったモデルの分もある
        usage: {
          input_tokens: 300,
          output_tokens: 40,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
          iterations: [
            { type: 'message', model: 'claude-opus-5-5', input_tokens: 200, output_tokens: 15, cache_read_input_tokens: 70, cache_creation_input_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-5', input_tokens: 300, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
          ]
        }
      },
      { content: [text('答え')], stop_reason: 'end_turn' }
    ]);
    const second = r.client.calls[1]!.messages;
    const echoed = second[1]!.content as { type: string; id?: string }[];
    assert.deepEqual(echoed.map(b => b.type), ['text', 'fallback', 'text', 'tool_use']);
    assert.deepEqual(toolResults(second).map(t => t.tool_use_id), ['after']);
    assert.deepEqual(r.summary.tools, ['search']);
    // 使った量は、断ったモデルの分も足す（2回目は引き継ぎなし：100・20・50・10）
    assert.deepEqual(r.done.usage, { input: 600, output: 75, cacheRead: 120, cacheWrite: 10, turns: 2 });
    assert.deepEqual(r.summary.fallbackModels, ['claude-opus-5']);
  });
});

describe('受け取ったものの確かめ', () => {
  const lim = testConfig().limits;
  test('長すぎる・多すぎるものは断る（413）', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'あ' }));
    many.push({ role: 'user', text: '質問' });
    const r1 = validateChatRequest({ messages: many }, lim);
    assert.equal(r1.ok, false);
    assert.equal(r1.ok ? 0 : r1.status, 413);
    const r2 = validateChatRequest({ messages: [{ role: 'user', text: 'あ'.repeat(2001) }] }, lim);
    assert.equal(r2.ok ? 0 : r2.code, 'too_large');
    assert.equal(validateChatRequest({ messages: [{ role: 'user', text: 'あ'.repeat(2000) }] }, lim).ok, true);
    const r3 = validateChatRequest({ messages: [{ role: 'user', text: '質問' }], profile: 'あ'.repeat(601) }, lim);
    assert.equal(r3.ok ? 0 : r3.status, 413);
  });

  test('形がちがうものは断る（400）', () => {
    for (const body of [null, [], {}, { messages: [] }, { messages: [{ role: 'system', text: 'x' }] }, { messages: [{ role: 'user', text: '  ' }] }, { messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'a' }] }, { messages: [{ role: 'user', text: 'q' }], screen: 'x' }]) {
      const r = validateChatRequest(body, lim);
      assert.equal(r.ok, false, JSON.stringify(body));
      assert.equal(r.ok ? 0 : r.status, 400);
    }
  });

  test('空の返事（assistant）は飛ばし、前後の空白を落とす', () => {
    const r = validateChatRequest({ messages: [{ role: 'user', text: ' q1 ' }, { role: 'assistant', text: '' }, { role: 'user', text: 'q2' }], profile: '  ' }, lim);
    assert.ok(r.ok);
    assert.deepEqual(r.value, { messages: [{ role: 'user', text: 'q1' }, { role: 'user', text: 'q2' }] });
  });
});

describe('部品', () => {
  test('やりとりの組み立て：最初の返事（あいさつ）を外し、同じ側の続きは1つにまとめる', () => {
    const m = buildMessages({ messages: [{ role: 'assistant', text: 'こんにちは' }, { role: 'user', text: 'a' }, { role: 'user', text: 'b' }, { role: 'assistant', text: 'c' }, { role: 'user', text: 'd' }] }, '2026-12-02');
    assert.deepEqual(m.map(x => x.role), ['user', 'assistant', 'user']);
    assert.equal(m[0]!.content, 'a\n\nb');
    assert.equal((m[2]!.content as { text: string }[])[1]!.text, 'd');
  });

  test('引き継ぎの区切りがないときは、そのまま送り返す', () => {
    const c = [{ type: 'thinking', thinking: '', signature: 'x' }, text('a'), toolUse('t', 'search', {})] as unknown as BetaContentBlock[];
    assert.equal(echoContent(c).length, 3);
  });

  test('道具の結果を上限の文字数におさめる', () => {
    const big = { items: Array.from({ length: 200 }, (_, i) => ({ id: i, text: 'あいうえお'.repeat(10) })), sources: [] };
    const s = fitJson(big, 2000);
    assert.ok(s.length <= 2000);
    const parsed = JSON.parse(s);
    assert.ok(parsed.items.length < 200);
    assert.match(parsed.truncated, /省きました/);
    const small = { a: 1 };
    assert.equal(fitJson(small, 2000), '{"a":1}');
  });
});

describe('AIの呼び出しの設定', () => {
  test('引き継ぎ（フォールバック）の指定は、引き継ぎ先があるモデルにだけ付ける', () => {
    for (const m of ['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-2']) {
      assert.deepEqual(fallbackParams(m), { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, m);
    }
    for (const m of ['claude-haiku-5-5', 'claude-haiku-4-5', 'claude-sonnet-4-6', 'claude-opus-4-8']) assert.deepEqual(fallbackParams(m), {}, m);
  });

  test('使った量：引き継ぎがなければいちばん上の数、あれば試みごとの合計', () => {
    const top = { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 };
    assert.deepEqual(readUsage(top as never), { input: 10, output: 2, cacheRead: 3, cacheWrite: 4 });
    assert.deepEqual(readUsage({ ...top, iterations: [{ type: 'message', model: 'claude-opus-5-5', ...top }] } as never), { input: 10, output: 2, cacheRead: 3, cacheWrite: 4 });
    assert.deepEqual(readUsage(null), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });
});
