/**
 * MCP サーバーを標準入出力で動かす（npm run mcp、または node yukue/server/src/mcp-stdio.ts）。
 * Claude Desktop や Claude Code から、手元のサーバーとして登録して使う。
 * 標準出力は MCP のやりとりに使うので、お知らせは標準エラー出力に書く。
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SITE_NAME } from '../../shared/site.ts';
import { loadConfig } from './config.ts';
import { DataStore } from './data.ts';
import { buildMcpServer } from './mcp.ts';

const config = loadConfig();
const data = new DataStore({ dir: config.dataDir, log: m => console.error(m) });
const server = buildMcpServer(data);
await server.connect(new StdioServerTransport());
console.error(`${SITE_NAME}の MCP サーバーを標準入出力で起動しました（データ：${config.dataDir}）`);
