/**
 * HTTP サーバーを起動する（npm start）。
 * 設定は環境変数から読む（yukue/docs/server.md）。
 */
import { createAnthropicClient } from './anthropic.ts';
import { loadConfig } from './config.ts';
import { DataStore } from './data.ts';
import { createApp } from './http.ts';

const config = loadConfig();
const data = new DataStore({ dir: config.dataDir });
const client = config.hasKey ? createAnthropicClient({ timeoutMs: config.chat.timeoutMs }) : null;
const { server } = createApp({ config, data, client });

server.listen(config.port, config.host, () => {
  const addr = server.address();
  const port = addr && typeof addr === 'object' ? addr.port : config.port;
  console.log(`ゆくえのサーバーを起動しました：http://${config.host}:${port}`);
  console.log(`  データ：${config.dataDir}`);
  console.log(client ? `  AIに聞く：使えます（モデル ${config.chat.model}、effort ${config.chat.effort}）` : '  AIに聞く：AIの鍵（ANTHROPIC_API_KEY）がないため使えません（MCP とデータの道具は使えます）');
  if (!config.allowedOrigins.length) console.log('  ブラウザーから呼べる画面（YUKUE_ALLOWED_ORIGINS）が未設定です。ブラウザーからの呼び出しは断ります');
});

const stop = (): void => {
  server.close(() => process.exit(0));
  // つながったままの相手がいても、10秒で終える
  setTimeout(() => process.exit(0), 10_000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
