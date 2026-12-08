/**
 * コネクターの道具の一覧（connector-tools.json）を書き出す（npm run tools-json）。
 * 道具の名前・題・1行の説明を tools.ts で変えたら、これを動かしてから画面をビルドする。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONNECTOR_TOOLS_FILE, connectorTools, connectorToolsJson } from './connector-tools.ts';

writeFileSync(CONNECTOR_TOOLS_FILE, connectorToolsJson());
console.log(`${fileURLToPath(CONNECTOR_TOOLS_FILE)} に ${connectorTools().tools.length} 件の道具を書きました`);
