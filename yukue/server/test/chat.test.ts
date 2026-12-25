import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { APIError } from '@anthropic-ai/sdk';
import type { BetaContentBlock, BetaMessageParam, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { ChatEvent, ChatRequest } from '../../shared/chat.ts';
import { HELPLINES, helplineText } from '../../shared/helplines.ts';
import { SITE_FACTS } from '../../shared/siteFacts.ts';
import { buildMessages, callReserveUsd, charTokens, echoContent, firstCallReserveUsd, fitJson, runChat, shrinkJson, SYSTEM_PROMPT, validateChatRequest, type ChatDeps, type MeterRefusal, type UsageMeter } from '../src/chat.ts';
import type { UsageCount } from '../src/anthropic.ts';
import { fakeClient, store, testConfig, text, toolUse, type FakeTurn } from './helpers.ts';
import { TOOL_BY_NAME } from '../src/tools.ts';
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

  test('指示文：命や暴力のことで困っている人には、相談先を先に伝える。番号は、画面のかんたん応答と同じ表（yukue/shared/helplines.ts）のもの', () => {
    const part = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf('## 命や暴力のことで困っている人への答え'), SYSTEM_PROMPT.indexOf('## データの扱い'));
    assert.match(part, /道具を使う前に、まずその相談先を伝えます/);
    assert.match(part, /ここにない番号は言いません/);
    for (const t of Object.values(HELPLINES)) {
      assert.ok(part.includes(`\n- ${t.about}：${t.lead}`), t.about);
      for (const h of t.lines) assert.ok(part.includes(helplineText(h)), h.name);
      for (const p of t.pages) assert.ok(part.includes(p.name), p.name);
    }
    // 表のほかの番号は書かない
    const known = new Set(Object.values(HELPLINES).flatMap(t => [t.lead, ...t.more, ...t.lines.flatMap(h => [h.tel, h.note ?? ''])]).join(' ').match(/[0-9][0-9-]{2,}|#[0-9]+/g));
    for (const tel of part.match(/[0-9][0-9-]{2,}|#[0-9]+/g) ?? []) assert.ok(known.has(tel) || ['110', '119'].includes(tel), tel);
  });

  test('指示文：このサイトそのもののことは、画面のかんたん応答と同じ文（yukue/shared/siteFacts.ts）だけから答える。AIであることを隠さない', () => {
    const part = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf('## このサイトのことを聞かれたとき'), SYSTEM_PROMPT.indexOf('## データの扱い'));
    for (const t of Object.values(SITE_FACTS)) assert.ok(part.includes(`\n- ${t}\n`), t);
    assert.match(part, /AIだと答えます/);
    assert.match(part, /AIの会社（Anthropic）に送って/);
    // 設定の要約も送ることがある（下の「データの扱い」と、画面の切りかえと同じ呼び名）
    assert.match(part, /「設定の要約をAIに送る」をオンにしているときは、設定の要約も/);
  });

  test('道具を呼んでから答える：調べている表示、道具の結果、出典', async () => {
    const r = await chat([
      { content: [toolUse('tu1', 'search', { query: '消費税' })], stop_reason: 'tool_use' },
      { content: [text('消費税の法案は国会で審議中です。')], stop_reason: 'end_turn' }
    ]);
    assert.deepEqual(r.of('tool'), [{ type: 'tool', name: 'search', label: 'データ全体からさがしています' }]);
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

describe('1回の答えの中の守り', () => {
  test('画面を動かすのは1回の答えで1回まで：2つ目からは画面に送らず、AIには断ったと返す', async () => {
    const r = await chat([
      {
        content: [
          toolUse('a', 'show_on_screen', { kind: 'search', query: '消費税' }),
          toolUse('b', 'show_on_screen', { kind: 'update', id: 'curated:vat' }),
          toolUse('c', 'show_on_screen', { kind: 'project', id: '000001' }),
          toolUse('d', 'show_on_screen', { kind: 'search', query: '消費税' }),
          toolUse('e', 'show_flow', { id: 'defense' })
        ],
        stop_reason: 'tool_use'
      },
      { content: [toolUse('f', 'show_on_screen', { kind: 'view', view: 'about' })], stop_reason: 'tool_use' },
      { content: [text('答え')], stop_reason: 'end_turn' }
    ]);
    assert.deepEqual(r.of('action'), [{ type: 'action', label: '「消費税」でさがす', action: { kind: 'search', query: '消費税' } }]);
    const [a, b, c, d, e] = toolResults(r.client.calls[1]!.messages);
    assert.equal(JSON.parse(String(a!.content)).screen, '画面に「「消費税」でさがす」を表示しました。');
    for (const x of [b!, c!]) {
      assert.equal(x.is_error, true);
      assert.match(String(x.content), /1回の答えで1回までです。すでに「「消費税」でさがす」を表示した/);
    }
    // 同じ操作は、すでに出ているとだけ返す
    assert.match(JSON.parse(String(d!.content)).screen, /すでに/);
    // お金の流れのデータは返すが、画面は切り替えない
    const flow = JSON.parse(String(e!.content));
    assert.equal(flow.breakdown.length, 4);
    assert.match(flow.screen, /切り替えていません/);
    // 次の返事でも、もう動かさない
    assert.equal(toolResults(r.client.calls[2]!.messages)[0]!.is_error, true);
    assert.equal(r.done.stop, 'end');
  });

  test('1回の質問で道具の結果として渡すのは、合わせて決まった文字数まで。超えた分は、決まった短い文だけを返す', async () => {
    const words = ['事業', '補助', '支援', '推進', '整備', '対策', '研究', '調査'];
    const client = fakeClient((_p, i): FakeTurn =>
      i < 5 ? { content: words.map((w, k) => toolUse(`t${i}_${k}`, 'search', { query: w, limit: 10 })), stop_reason: 'tool_use' } : { content: [text('答え')], stop_reason: 'end_turn' }
    );
    const cfg = testConfig({ chat: { maxToolResultChars: 8000, maxToolResultTotalChars: 12000 } }).chat;
    await runChat({ messages: [{ role: 'user', text: 'まとめて調べて' }] }, { client, data, chat: cfg, now: NOW }, () => {}, new AbortController().signal);
    const all = client.calls.at(-1)!.messages.flatMap(m => (Array.isArray(m.content) ? m.content : [])).filter((b): b is BetaToolResultBlockParam => b.type === 'tool_result');
    assert.equal(all.length, 40);
    const FULL = 'この質問で調べられる量の上限に達しました。ここまでに調べた結果で答えてください。';
    const real = all.filter(x => !/調べられる量の上限/.test(String(x.content)));
    const total = real.reduce((n, x) => n + String(x.content).length, 0);
    assert.ok(total <= 12000, `道具の結果の合計 ${total} 字`);
    assert.ok(real.length >= 1 && real.length < 40);
    // 渡さなかった結果は、どれも決まった短い文そのもの
    for (const x of all) if (!real.includes(x)) assert.equal(x.content, FULL);
    // 最初の結果は、まだ余裕があるので渡す。残りが1つの結果の上限（8000字）より少なくなってからは、一覧を短くして
    // 入る結果だけを渡す（入らなかった結果のあとでも、短い結果は入る）。そのとき渡した結果は、途中で切れていない JSON
    assert.notEqual(all[0]!.content, FULL);
    let room = 12000;
    for (const x of real) {
      const c = String(x.content);
      if (room < 8000) {
        assert.doesNotThrow(() => JSON.parse(c), c.slice(-60));
        assert.doesNotMatch(c, /途中まで/);
      }
      room -= c.length;
      assert.ok(room >= 0, `残り ${room} 字`);
    }
  });

  test('残りの量が少ないとき：一覧を短くして入る結果だけを渡し、入らない結果は途中で切らずに決まった短い文にする', async () => {
    const FULL = 'この質問で調べられる量の上限に達しました。ここまでに調べた結果で答えてください。';
    const calls = [toolUse('a', 'list_updates', { limit: 30 }), toolUse('b', 'get_budget_item', { id: 'defense' }), toolUse('c', 'show_flow', {}), toolUse('d', 'get_calendar', {})];
    const client = fakeClient([{ content: calls, stop_reason: 'tool_use' }, { content: [text('答え')], stop_reason: 'end_turn' }]);
    const cfg = testConfig({ chat: { maxToolResultChars: 8000, maxToolResultTotalChars: 2000 } }).chat;
    const events: ChatEvent[] = [];
    await runChat({ messages: [{ role: 'user', text: 'まとめて' }] }, { client, data, chat: cfg, now: NOW }, e => events.push(e), new AbortController().signal);
    const res = toolResults(client.calls[1]!.messages);
    assert.equal(res.length, 4);
    let total = 0;
    for (const r of res) {
      const c = String(r.content);
      if (c === FULL) continue;
      total += c.length;
      // 渡した結果は、どれも JSON として読める（途中で切れていない）
      assert.doesNotThrow(() => JSON.parse(c), c.slice(-60));
      assert.doesNotMatch(c, /途中まで/);
    }
    assert.ok(total <= 2000, `${total} 字`);
    // 1つ目は一覧を短くして渡し、2つ目は入らないので決まった文にする
    assert.match(JSON.parse(String(res[0]!.content)).truncated, /省きました/);
    assert.equal(res[1]!.content, FULL);
    // 出典は、AIに渡した結果の分だけ（渡さなかった道具だけが持つ出典は出さない）
    const sources = new Set((events.find(e => e.type === 'sources') as Extract<ChatEvent, { type: 'sources' }>).sources.map(x => x.url));
    const urlsOf = (i: number) => {
      const r = TOOL_BY_NAME.get(calls[i]!.name)!.run(calls[i]!.input, { data, today: '2026-12-02' });
      return r.ok ? r.result.sources.map(x => x.url) : [];
    };
    const given = new Set(res.flatMap((r, i) => (r.content === FULL ? [] : urlsOf(i))));
    const notGiven = res.flatMap((r, i) => (r.content === FULL ? urlsOf(i) : [])).filter(u => !given.has(u));
    assert.ok(notGiven.length > 0);
    for (const u of notGiven) assert.equal(sources.has(u), false, u);
    for (const u of given) assert.equal(sources.has(u), true, u);
    // 1つの結果の上限で切るときは、これまでどおり（一覧を短くし、それでも長ければ途中で切る）
    assert.equal(shrinkJson({ a: 'x'.repeat(100) }, 50), null);
    assert.match(fitJson({ a: 'x'.repeat(100) }, 50), /途中まで/);
  });

  test('入力が合わない道具：短い入力は添えて返すが、長い入力はそのまま返さない', async () => {
    const r = await chat([
      { content: [toolUse('x', 'get_project', { id: 'x'.repeat(5000) })], stop_reason: 'tool_use' },
      { content: [text('見つかりませんでした。')], stop_reason: 'end_turn' }
    ]);
    const [a] = toolResults(r.client.calls[1]!.messages);
    assert.equal(a!.is_error, true);
    assert.match(String(a!.content), /入力の形が合いません/);
    assert.ok(String(a!.content).length < 600, String(a!.content).length + ' 字');
  });

  test('1日の額の数え：呼ぶ前に毎回（最初の1回も）額を取っておき、呼び終えたら使った量で置きかえる', async () => {
    const log: string[] = [];
    const holds: number[] = [];
    const seen: number[] = [];
    // 2回呼んだところで、きょうの額に達したことにする
    const meter: UsageMeter = {
      hold: usd => {
        log.push('hold');
        holds.push(usd);
        return holds.length <= 2 ? null : 'all';
      },
      settle: u => {
        log.push('settle');
        seen.push(u?.output ?? -1);
      }
    };
    const client = fakeClient([
      { content: [toolUse('a', 'get_calendar', {})], stop_reason: 'tool_use' },
      { content: [toolUse('b', 'get_calendar', {})], stop_reason: 'tool_use' },
      { content: [text('答え')], stop_reason: 'end_turn' }
    ]);
    const events: ChatEvent[] = [];
    const cfg = testConfig().chat;
    const deps: ChatDeps = { client, data, chat: cfg, now: NOW, meter };
    const req: ChatRequest = { messages: [{ role: 'user', text: '予定は？' }] };
    const summary = await runChat(req, deps, e => events.push(e), new AbortController().signal);
    assert.equal(client.calls.length, 2);
    assert.deepEqual(seen, [20, 20]);
    assert.deepEqual(log, ['hold', 'settle', 'hold', 'settle', 'hold']);
    // 最初の1回の額は、受け口が受け付けるときに取っておく額と同じ
    assert.equal(holds[0], firstCallReserveUsd(req, '2026-12-02', cfg));
    // 2回目は、API が数えた量（読んだ 100 + 50 + 10、書いた 20）に、足した道具の結果の字数を1字1トークンで足したもの
    const added = JSON.stringify(client.calls[1]!.messages.at(-1)).length;
    assert.equal(holds[1], callReserveUsd(180 + charTokens(added, cfg), cfg));
    // どの回も、書く量の上限の分（8,000 × 20 ÷ 1,000,000 = 0.16ドル）より多く取っておく
    for (const h of holds) assert.ok(h > 0.16, String(h));
    assert.equal(summary.estIn, Math.round((holds[0]! - 0.16) * 1e6 / 5) + 180 + added);
    const done = events.at(-1) as Extract<ChatEvent, { type: 'done' }>;
    assert.equal(done.stop, 'limit');
    assert.match(done.message ?? '', /きょうAIが答えられる量の上限/);
  });

  test('1日の額：最初の1回も、取っておけなければ呼ばない。止める理由ごとの文', async () => {
    const want: Record<MeterRefusal, RegExp> = { all: /きょうAIが答えられる量の上限/, client: /お使いの回線から、きょう使える分/, busy: /同時に答えている質問が多い/ };
    for (const reason of ['all', 'client', 'busy'] as const) {
      const client = fakeClient([{ content: [text('答え')], stop_reason: 'end_turn' }]);
      const events: ChatEvent[] = [];
      const meter: UsageMeter = { hold: () => reason, settle: () => assert.fail('呼んでいないのに置きかえた') };
      await runChat({ messages: [{ role: 'user', text: '予定は？' }] }, { client, data, chat: testConfig().chat, now: NOW, meter }, e => events.push(e), new AbortController().signal);
      assert.equal(client.calls.length, 0, reason);
      const done = events.at(-1) as Extract<ChatEvent, { type: 'done' }>;
      assert.equal(done.stop, 'limit');
      assert.match(done.message ?? '', want[reason]);
    }
  });

  test('1日の額：使った量が返ってこなかった回は、取っておいた額を使ったことにする（途中までの数があれば、それより少なくしない）', async () => {
    const settled: { used: UsageCount | null; partial: boolean }[] = [];
    const meter: UsageMeter = { hold: () => null, settle: (used, partial = false) => void settled.push({ used, partial }) };
    // 1回目：文を流したあとで失敗（message_start は届いている）
    const c1 = fakeClient([{ content: [text('途中まで')], stop_reason: 'end_turn', throwInStream: new APIError(529, { type: 'overloaded_error' }, 'Overloaded', new Headers()), throwAt: 4 }]);
    await runChat({ messages: [{ role: 'user', text: 'x' }] }, { client: c1, data, chat: testConfig().chat, now: NOW, meter }, () => {}, new AbortController().signal);
    assert.deepEqual(settled, [{ used: { started: true, input: 100, output: 20, cacheRead: 50, cacheWrite: 10 }, partial: true }]);
    // 2回目：何も届かないうちに失敗
    settled.length = 0;
    const c2 = fakeClient([{ content: [text('x')], stop_reason: 'end_turn', throwInStream: new APIError(529, { type: 'overloaded_error' }, 'Overloaded', new Headers()), throwAt: 0 }]);
    await runChat({ messages: [{ role: 'user', text: 'x' }] }, { client: c2, data, chat: testConfig().chat, now: NOW, meter }, () => {}, new AbortController().signal);
    assert.deepEqual(settled, [{ used: null, partial: true }]);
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
    // 断るときの文は、そのまま画面に出せる文（項目の名前や英字を入れない）
    for (const r of [r1, r2, r3]) assert.doesNotMatch(r.ok ? '' : r.message, /[A-Za-z]/);
  });

  test('形がちがうものは断る（400）', () => {
    for (const body of [null, [], {}, { messages: [] }, { messages: [{ role: 'system', text: 'x' }] }, { messages: [{ role: 'user', text: '  ' }] }, { messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'a' }] }, { messages: [{ role: 'user', text: 'q' }], screen: 'x' }, { messages: [{ role: 'user', text: 'q' }], profile: 1 }]) {
      const r = validateChatRequest(body, lim);
      assert.equal(r.ok, false, JSON.stringify(body));
      assert.equal(r.ok ? 0 : r.status, 400);
      // 断るときの文は、そのまま画面に出せる文（項目の名前や英字を入れず、どこが読めなかったかをふつうのことばで言う）
      assert.doesNotMatch(r.ok ? '' : r.message, /[A-Za-z]|形/, JSON.stringify(body));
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
