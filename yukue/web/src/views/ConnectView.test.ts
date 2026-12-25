import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_NAME } from '../content.ts';
import { CONNECTOR_NAME, CONNECTOR_TOOLS, codeHttpCommand, codeStdioCommand, desktopConfig, installCommand, mcpUrl, REPO_PLACEHOLDER, stdioScript } from '../lib/connector.ts';
import { ConnectView } from './ConnectView.tsx';

/** サーバーが書き出した道具の一覧（yukue/server/connector-tools.json） */
const serverFile = JSON.parse(readFileSync(new URL('../../../server/connector-tools.json', import.meta.url), 'utf8')) as {
  server: string;
  tools: { name: string; title: string; summary: string }[];
};

const render = (): string => renderToStaticMarkup(createElement(ConnectView));
/** HTML の中の文字（タグを外し、&amp; などを戻す） */
const textOf = (html: string): string =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** 押すと開く行の見出し（上から） */
const heads = (html: string): string[] => [...html.matchAll(/<details class="fold-row"><summary><span class="fold-h ja">(.*?)<\/span>/g)].map(m => textOf(m[1]!));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('AIとつなぐ：はじめに見せるもの', () => {
  it('道具の数と「読むだけ」を、数で見せる。答えの1文にも、その数', () => {
    const text = textOf(render());
    expect(text).toContain(`道具${serverFile.tools.length}種類読むだけ`);
    expect(text).toContain(`${serverFile.tools.length}の道具で、ほかのAIから${SITE_NAME}のデータを調べられます。`);
  });

  it('使える方法を先に置く（公開の場所が無ければ、手元 → 公開の場所）', () => {
    const order = (): string[] => [...render().matchAll(/<section class="k-sec" id="(cn-[a-z]+)"/g)].map(m => m[1]!);
    vi.stubEnv('VITE_YUKUE_MCP_URL', '');
    expect(order()).toEqual(['cn-can', 'cn-local', 'cn-hosted', 'cn-tools']);
    vi.stubEnv('VITE_YUKUE_MCP_URL', 'https://yukue-connector.invalid/mcp');
    expect(order()).toEqual(['cn-can', 'cn-hosted', 'cn-local', 'cn-tools']);
  });

  it('アプリごとの手順は、アプリの名前のついた開閉にたたむ（開いた状態では出さない）', () => {
    vi.stubEnv('VITE_YUKUE_MCP_URL', 'https://yukue-connector.invalid/mcp');
    const html = render();
    const apps = heads(html).slice(0, 8);
    expect(apps).toEqual(['Claude（ウェブ・デスクトップ）の Pro・Max', 'Claude の Team・Enterprise', 'Claude Code', 'そのほかのアプリ', 'はじめに：要るものを入れる', 'Claude Desktop', 'Claude Code', 'そのほかのアプリ']);
    expect(html).not.toMatch(/<details[^>]* open/);
  });
});

describe('AIとつなぐ：道具の一覧', () => {
  it('サーバーの道具の定義から書き出したものと、名前・日本語の名前・説明がそのまま同じ', () => {
    expect(CONNECTOR_NAME).toBe(serverFile.server);
    expect(CONNECTOR_TOOLS).toEqual(serverFile.tools);
  });

  it('画面には、その道具がちょうど全部、同じ順で出る（ほかの道具は出ない）', () => {
    const html = render();
    // 1行に名前（日本語の名前と道具の名前）、説明は開閉の中
    const names = [...html.matchAll(/<summary><span class="fold-h ja">((?:(?!<\/span>).)*)<\/span><code class="cn-code">([^<]*)<\/code><\/summary><div class="fold-b"><p>((?:(?!<\/p>).)*)<\/p>/g)].map(m => ({
      title: textOf(m[1]!),
      name: m[2],
      summary: textOf(m[3]!)
    }));
    expect(names).toEqual(serverFile.tools.map(t => ({ title: t.title, name: t.name, summary: t.summary })));
    expect(textOf(html)).toContain(`コネクターの道具${serverFile.tools.length}種類どれも読むだけです。`);
  });
});

describe('AIとつなぐ：公開しているコネクター', () => {
  it('場所を入れずにビルドしたときは、公開していないと言い、手元で動かす方法を出す', () => {
    vi.stubEnv('VITE_YUKUE_MCP_URL', '');
    const t = textOf(render());
    expect(t).toContain('いまは公開していません。');
    // 手元の方法には、ソースコードが要ることも言う（「いまでも使えます」とだけは言わない）
    expect(t).toContain(`${SITE_NAME}のソースコードがあれば使えます`);
    expect(t).toMatch(/公開の場所なし/);
    expect(t).toMatch(/つなぎ方1通り/);
    expect(t).not.toContain('Add custom connector');
    expect(t).not.toContain('--transport http');
    expect(t).toContain('手元のパソコンで動かす');
    expect(t).toContain('--transport stdio');
  });

  it('場所を入れてビルドしたときは、その場所と、足す手順を出す', () => {
    vi.stubEnv('VITE_YUKUE_MCP_URL', 'https://yukue-connector.invalid/mcp');
    const t = textOf(render());
    expect(t).not.toContain('いまは公開していません');
    expect(t).toMatch(/公開の場所あり/);
    expect(t).toMatch(/つなぎ方2通り/);
    expect(t).toContain('https://yukue-connector.invalid/mcp');
    expect(t).toContain('「Customize」→「Connectors」を開き、「+ Add」→「Add custom connector」');
    expect(t).toContain('「Authentication」では「No sign in」を選び、「Add」を押します。');
    expect(t).toContain('claude mcp add --transport http yukue https://yukue-connector.invalid/mcp');
  });

  it('ログインの話や、見本の場所（example）は出さない。できること・渡らないもの・できないことの3行', () => {
    for (const env of ['', 'https://yukue-connector.invalid/mcp']) {
      vi.stubEnv('VITE_YUKUE_MCP_URL', env);
      const t = textOf(render());
      expect(t).not.toMatch(/ログイン|サインイン|example\.|見本|サンプル|MCP Apps/);
      expect(t).toContain('できること');
      expect(t).toContain('渡らないもの');
      expect(t).toContain('できないこと');
    }
  });

  it('場所の読み方：https だけ（手元の localhost は http でもよい）', () => {
    expect(mcpUrl('https://yukue-connector.invalid/mcp')).toBe('https://yukue-connector.invalid/mcp');
    expect(mcpUrl(' http://127.0.0.1:4353/mcp ')).toBe('http://127.0.0.1:4353/mcp');
    expect(mcpUrl('http://yukue-connector.invalid/mcp')).toBeNull();
    expect(mcpUrl('javascript:alert(1)')).toBeNull();
    expect(mcpUrl('https://user:pw@yukue-connector.invalid/mcp')).toBeNull();
    expect(mcpUrl('なにか')).toBeNull();
    expect(mcpUrl('')).toBeNull();
    expect(mcpUrl(undefined)).toBeNull();
  });
});

describe('AIとつなぐ：手元で動かすコマンドと設定（yukue/docs/server.md と同じ形）', () => {
  it('リポジトリの場所を入れていなければ、そこを言葉で示す', () => {
    expect(stdioScript('')).toBe(`${REPO_PLACEHOLDER}/yukue/server/src/mcp-stdio.ts`);
    expect(installCommand('')).toBe('cd yukue/server\nnpm ci');
  });

  it('Claude Desktop の設定：mcpServers の yukue に、node と入口の絶対パス', () => {
    expect(JSON.parse(desktopConfig('/Users/me/moneyflow-visualizer/'))).toEqual({
      mcpServers: { yukue: { command: 'node', args: ['/Users/me/moneyflow-visualizer/yukue/server/src/mcp-stdio.ts'] } }
    });
    // Windows のパスは \ でつなぎ、JSON の中では \\ になる
    const win = desktopConfig('C:\\Users\\me\\yukue-repo');
    expect(JSON.parse(win).mcpServers.yukue.args).toEqual(['C:\\Users\\me\\yukue-repo\\yukue\\server\\src\\mcp-stdio.ts']);
    expect(win).toContain('C:\\\\Users\\\\me');
  });

  it('Claude Code のコマンド。空白を含むパスは引用符でくくる', () => {
    expect(codeStdioCommand('/Users/me/moneyflow-visualizer')).toBe('claude mcp add --transport stdio yukue -- node /Users/me/moneyflow-visualizer/yukue/server/src/mcp-stdio.ts');
    expect(codeStdioCommand('/Users/me/My Code')).toBe('claude mcp add --transport stdio yukue -- node "/Users/me/My Code/yukue/server/src/mcp-stdio.ts"');
    expect(installCommand('/Users/me/My Code')).toBe('cd "/Users/me/My Code"/yukue/server\nnpm ci');
    expect(codeHttpCommand('https://yukue-connector.invalid/mcp')).toBe('claude mcp add --transport http yukue https://yukue-connector.invalid/mcp');
  });

  it('docs/server.md に書いてあるコマンドと同じ形', () => {
    const doc = readFileSync(new URL('../../../docs/server.md', import.meta.url), 'utf8');
    expect(doc).toContain('claude mcp add --transport stdio yukue -- node /Users/username/moneyflow-visualizer/yukue/server/src/mcp-stdio.ts');
    expect(codeStdioCommand('/Users/username/moneyflow-visualizer')).toBe('claude mcp add --transport stdio yukue -- node /Users/username/moneyflow-visualizer/yukue/server/src/mcp-stdio.ts');
    expect(doc).toContain('"mcpServers"');
  });
});

describe('AIとつなぐ：手順を確かめた日', () => {
  it('日付の決まり（docs/dates.md）の形で書く。今年なら年を書かず、年が変われば年も書く（曜日つき）', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // データを集めた時刻（日本時間 2026年12月5日 7:05）
    vi.setSystemTime(new Date('2026-12-04T22:05:00.000Z'));
    expect(textOf(render())).toContain('手順は12月3日（木）に、次の公式の説明で確かめました');
    // 40日あと（日本時間 2027年1月14日）
    vi.setSystemTime(new Date('2027-01-14T03:00:00.000Z'));
    expect(textOf(render())).toContain('手順は2026年12月3日（木）に、次の公式の説明で確かめました');
  });
});
