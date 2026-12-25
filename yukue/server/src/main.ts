/**
 * HTTP サーバーを起動する（npm start）。
 * 設定は環境変数から読む（yukue/docs/server.md）。
 */
import { SITE_NAME } from '../../shared/site.ts';
import { createAnthropicClient } from './anthropic.ts';
import { loadConfig, type Config } from './config.ts';
import { DataStore } from './data.ts';
import { createApp } from './http.ts';

/** 設定（環境変数）を使えないときは、わけを1行で言って終える（公開の作業をしている人に、止まった行の長い記録ではなく、直す所を見せる） */
function settings(): Config {
  try {
    return loadConfig();
  } catch (e) {
    console.error(`設定を使えないので、起動しません：${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}

const config = settings();
const data = new DataStore({ dir: config.dataDir });
const client = config.hasKey ? createAnthropicClient({ timeoutMs: config.chat.timeoutMs }) : null;
const app = createApp({ config, data, client });
const { server } = app;

server.listen(config.port, config.host, () => {
  const addr = server.address();
  const port = addr && typeof addr === 'object' ? addr.port : config.port;
  console.log(`${SITE_NAME}のサーバーを起動しました：http://${config.host}:${port}`);
  console.log(`  データ：${config.dataDir}`);
  console.log(client ? `  AIに聞く：使えます（モデル ${config.chat.model}、effort ${config.chat.effort}）` : '  AIに聞く：AIの鍵（ANTHROPIC_API_KEY）がないため使えません（MCP とデータの道具は使えます）');
  if (!config.allowedOrigins.length) console.log('  ブラウザーから呼べる画面（YUKUE_ALLOWED_ORIGINS）が未設定です。ブラウザーからの呼び出しは断ります');
});

// 止めるとき（SIGTERM・SIGINT）：新しく受け付けるのをやめ、答えている途中のものは答え終えるまで待ってから終える。
// 待つのは10秒まで（それでも終わらない答えは、そこで切る。http.ts の stop）。
// 合図が何度届いても、最初に始めた止め方の終わりを待つ（npm start のときに Ctrl+C を押すと、SIGINT は端末と npm から2回届く）
let stopping = false;
const stop = (): void => {
  if (stopping) return;
  stopping = true;
  void app.stop(10_000).then(() => {
    console.log(`${SITE_NAME}のサーバーを止めました`);
    process.exit(0);
  });
  console.log(`${SITE_NAME}のサーバーを止めます。新しく受け付けるのをやめ、答えている途中のものを答え終えるまで待ちます（多くて10秒）`);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
