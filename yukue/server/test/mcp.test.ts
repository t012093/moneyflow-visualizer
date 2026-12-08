import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildMcpServer } from '../src/mcp.ts';
import { MCP_TOOLS } from '../src/tools.ts';
import { store, tempData } from './helpers.ts';

async function connect(dir?: string) {
  const server = buildMcpServer(store(dir), () => new Date('2026-12-02T03:00:00Z'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'yukue-test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

test('MCP：道具の一覧（日本語の名前、読み取り専用の印、画面を動かす道具は出さない）', async () => {
  const { client, close } = await connect();
  try {
    assert.equal(client.getServerVersion()?.name, 'yukue');
    assert.match(client.getInstructions() ?? '', /出典/);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name), MCP_TOOLS.map(t => t.name));
    assert.ok(!tools.some(t => t.name === 'show_on_screen'));
    for (const t of tools) {
      assert.match(t.title ?? '', /[ぁ-んァ-ン一-龠]/);
      assert.equal(t.annotations?.readOnlyHint, true);
      assert.equal(t.annotations?.destructiveHint, false);
      assert.equal(t.inputSchema.type, 'object');
    }
    const lu = tools.find(t => t.name === 'list_updates');
    assert.ok(lu?.inputSchema.properties && 'type' in lu.inputSchema.properties);
  } finally {
    await close();
  }
});

test('MCP：道具を呼ぶと、JSON の文と構造化した結果の両方を返す', async () => {
  const { client, close } = await connect();
  try {
    const r = await client.callTool({ name: 'search', arguments: { query: '消費税' } });
    assert.notEqual(r.isError, true);
    const sc = r.structuredContent as { groups: { updates: { items: { id: string }[] } }; sources: unknown[] };
    assert.ok(sc.groups.updates.items.some(u => u.id === 'curated:vat'));
    const content = r.content as { type: string; text: string }[];
    assert.equal(content[0]?.type, 'text');
    assert.deepEqual(JSON.parse(content[0]!.text), sc);

    // きょうの日付はサーバーの時計から（日本時間）
    const cal = await client.callTool({ name: 'get_calendar', arguments: {} });
    assert.equal((cal.structuredContent as { today: string }).today, '2026-12-02');

    // show_flow は、画面の操作もデータとして返す
    const flow = await client.callTool({ name: 'show_flow', arguments: { id: 'defense' } });
    assert.deepEqual((flow.structuredContent as { screen: { action: unknown } }).screen.action, { kind: 'flow', id: 'defense', drill: true });
  } finally {
    await close();
  }
});

test('MCP：入力の形が合わないときは isError、任意のデータがないときはそう返す', async () => {
  const { client, close } = await connect();
  try {
    const bad = await client.callTool({ name: 'get_project', arguments: { id: 'abc' } });
    assert.equal(bad.isError, true);
  } finally {
    await close();
  }
  const { dir, cleanup } = tempData(['rs']);
  const c2 = await connect(dir);
  try {
    const r = await c2.client.callTool({ name: 'search_projects', arguments: { query: '研修' } });
    assert.notEqual(r.isError, true);
    assert.match((r.structuredContent as { note: string }).note, /このデータはまだ取り込まれていません/);
  } finally {
    await c2.close();
    cleanup();
  }
});

test('MCP：長すぎる入力・範囲の外の数は、受け取った値を返さずに短く断る', async () => {
  const { client, close } = await connect();
  try {
    const cases: [string, Record<string, unknown>][] = [
      ['show_flow', { id: 'x'.repeat(100000) }],
      ['search', { query: 'あ'.repeat(200000) }],
      ['list_updates', { days: 1e308 }]
    ];
    for (const [name, args] of cases) {
      const r = await client.callTool({ name, arguments: args });
      assert.equal(r.isError, true, name);
      const text = JSON.stringify(r.content);
      assert.ok(text.length < 400, `${name}：${text.length}字`);
      assert.doesNotMatch(text, /xxxxx|あああ|Invalid time value/, name);
    }
  } finally {
    await close();
  }
});
