import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CONNECTOR_TOOLS_FILE, connectorTools, connectorToolsJson } from '../src/connector-tools.ts';
import { buildMcpServer } from '../src/mcp.ts';
import { store } from './helpers.ts';

test('connector-tools.json は、道具の定義から書き出したものと同じ（ずれていたら npm run tools-json）', () => {
  const onDisk = readFileSync(CONNECTOR_TOOLS_FILE, 'utf8');
  assert.equal(onDisk, connectorToolsJson(), 'connector-tools.json が古くなっています。yukue/server で npm run tools-json を動かしてください');
});

test('一覧は、MCP サーバーが実際に出す道具と、名前・題・並びが同じ', async () => {
  const server = buildMcpServer(store());
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'yukue-test', version: '0.0.0' });
  await Promise.all([server.connect(b), client.connect(a)]);
  try {
    const { tools } = await client.listTools();
    const file = connectorTools();
    assert.equal(client.getServerVersion()?.name, file.server);
    assert.deepEqual(file.tools.map(t => [t.name, t.title]), tools.map(t => [t.name, t.title]));
    assert.ok(!file.tools.some(t => t.name === 'show_on_screen'), '画面を動かす道具は、コネクターには出さない');
  } finally {
    await client.close();
    await server.close();
  }
});

test('1行の説明は、短い日本語の1文', () => {
  for (const t of connectorTools().tools) {
    assert.match(t.summary, /[ぁ-ん]/, t.name);
    assert.doesNotMatch(t.summary, /[\n。]/, t.name);
    assert.ok(t.summary.length <= 50, `${t.name}：${t.summary.length}字`);
  }
});
