/**
 * 「AIとつなぐ」（views/ConnectView.tsx）で出す、コネクター（MCP サーバー）の中身と、つなぎ方の文字列。
 *
 * 道具の一覧は、サーバーの道具の定義から書き出した yukue/server/connector-tools.json をそのまま読む
 * （サーバーのテストが、定義と食いちがっていないかを確かめている）。
 * 公開しているコネクターのURLは、ビルドのときの VITE_YUKUE_MCP_URL。入れていなければ、公開していないものとして扱う。
 * 手元で動かす手順は yukue/docs/server.md の「Claude から使う」と同じ。
 */
import file from '../../../server/connector-tools.json';

export interface ConnectorTool {
  /** 道具の名前（AIのアプリに出る英語の名前） */
  name: string;
  /** 日本語の名前 */
  title: string;
  /** 何をするか（1行） */
  summary: string;
}

/** コネクターの名前（MCP サーバーの名前。設定に書く名前と同じにしておく） */
export const CONNECTOR_NAME: string = file.server;

/** コネクターの道具（サーバーの定義の順） */
export const CONNECTOR_TOOLS: readonly ConnectorTool[] = file.tools;

/**
 * 公開しているコネクターのURL。https の URL だけを受け付ける（手元で試すときの localhost だけは http でもよい）。
 * 入れていない・URL として読めないときは null。
 */
export function mcpUrl(raw: string | undefined = import.meta.env.VITE_YUKUE_MCP_URL as string | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.hash) return null;
  return url.href;
}

/** リポジトリの場所がまだ入っていないときに、パスの中に出す言い方 */
export const REPO_PLACEHOLDER = '/（リポジトリを置いた場所）';

/**
 * 手元のサーバーの入口（mcp-stdio.ts）の絶対パス。repo はリポジトリを置いたフォルダー（空なら REPO_PLACEHOLDER）。
 * Windows の形（C:\… や \ を含む）なら、区切りを \ にそろえる。
 */
export function stdioScript(repo: string): string {
  const base = repo.trim().replace(/[\\/]+$/, '') || REPO_PLACEHOLDER;
  const win = /^[A-Za-z]:[\\/]/.test(base) || base.includes('\\');
  const rest = ['yukue', 'server', 'src', 'mcp-stdio.ts'];
  return win ? [base, ...rest].join('\\') : [base, ...rest].join('/');
}

/** シェルに渡す引数（空白などを含むときだけ引用符でくくる） */
const shellArg = (s: string): string => (/^[\w@%+=:,./\\-]+$/.test(s) ? s : `"${s.replace(/(["\\$`])/g, '\\$1')}"`);

/** 依存関係を入れるコマンド（リポジトリのフォルダーで） */
export function installCommand(repo: string): string {
  const base = repo.trim().replace(/[\\/]+$/, '');
  return base ? `cd ${shellArg(base)}/yukue/server\nnpm ci` : 'cd yukue/server\nnpm ci';
}

/** Claude Desktop の設定ファイル（claude_desktop_config.json）に書く中身 */
export function desktopConfig(repo: string): string {
  return JSON.stringify({ mcpServers: { [CONNECTOR_NAME]: { command: 'node', args: [stdioScript(repo)] } } }, null, 2);
}

/** Claude Code に手元のサーバーを足すコマンド */
export function codeStdioCommand(repo: string): string {
  return `claude mcp add --transport stdio ${CONNECTOR_NAME} -- node ${shellArg(stdioScript(repo))}`;
}

/** Claude Code に公開しているコネクターを足すコマンド */
export function codeHttpCommand(url: string): string {
  return `claude mcp add --transport http ${CONNECTOR_NAME} ${shellArg(url)}`;
}

/** 手順を確かめた公式の説明（2026年12月3日に確かめた）。checked は日付（YYYY-MM-DD）で持ち、画面では lib/dates.ts の dayText で書く */
export const CONNECT_DOCS = {
  checked: '2026-12-03',
  desktopLocal: { name: 'Model Context Protocol「Connect to local MCP servers」', url: 'https://modelcontextprotocol.io/docs/develop/connect-local-servers' },
  customConnector: {
    name: 'Claude ヘルプセンター（カスタムコネクターの始め方）',
    url: 'https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp'
  },
  claudeCode: { name: 'Claude Code のドキュメント（MCP）', url: 'https://code.claude.com/docs/en/mcp' }
} as const;
