/**
 * コネクター（MCP）に出す道具の一覧を、画面（yukue/web の「AIとつなぐ」）に渡すための小さな JSON にする。
 * 道具の定義（tools.ts）が、ただ1つのもと。書き出すのは npm run tools-json（write-connector-tools.ts）。
 * 書き出したファイルが定義とずれていると、テスト（test/connector-tools.test.ts）が失敗する。
 */
import { MCP_SERVER_NAME } from './mcp.ts';
import { MCP_TOOLS } from './tools.ts';

export interface ConnectorToolsFile {
  /** このファイルの作り方（手で書きかえない） */
  about: string;
  /** MCP サーバーの名前（mcp.ts の McpServer の name と同じ） */
  server: string;
  tools: { name: string; title: string; summary: string }[];
}

/** 書き出す先（yukue/server/connector-tools.json） */
export const CONNECTOR_TOOLS_FILE = new URL('../connector-tools.json', import.meta.url);

export function connectorTools(): ConnectorToolsFile {
  return {
    about: 'yukue/server/src/tools.ts の道具の定義から npm run tools-json で書き出したもの。手で書きかえないでください。',
    server: MCP_SERVER_NAME,
    tools: MCP_TOOLS.map(t => ({ name: t.name, title: t.title, summary: t.summary }))
  };
}

/** ファイルに書く文字列（2文字の字下げ、最後に改行） */
export const connectorToolsJson = (): string => JSON.stringify(connectorTools(), null, 2) + '\n';
