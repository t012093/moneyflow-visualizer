/*
 * 設定を入れて、一時のフォルダーにもう1つビルドした画面（AIとつなぐの公開の場所、このサイトについての運営と連絡先）。
 * いつものビルドには、どの設定も入れない。設定はどれも別の画面に出るので、1回の確かめの中で、ビルドは1回だけにして、みなで使う。
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { BASE } = require('../../lib/kit.cjs');

const WEB = path.join(__dirname, '../../..');
/** 入れる設定（どの場所も、実際には無い。つなぎにも行かない） */
const SET = {
  VITE_YUKUE_MCP_URL: 'https://connector.example.go.jp/yukue/mcp',
  VITE_YUKUE_OPERATOR: 'お金の流れ編集室（確かめのための名前）',
  VITE_YUKUE_CONTACT_URL: 'https://contact.example.go.jp/yukue'
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

let out = '';
function built() {
  if (out) return out;
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'yukue-built-'));
  process.on('exit', () => fs.rmSync(out, { recursive: true, force: true }));
  execFileSync(process.execPath, [path.join(WEB, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: WEB, env: { ...process.env, ...SET }, stdio: 'pipe' });
  return out;
}

/** 設定を入れたビルドを開くための、文脈とページ。画面のファイルもデータも、いまビルドしたものを答える（住所は、いつもの画面と同じ） */
async function openBuilt(browser, options) {
  const dir = built();
  const context = await browser.newContext({ locale: 'ja-JP', ...options });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    const rel = decodeURIComponent(new URL(url).pathname.slice(new URL(BASE).pathname.length)) || 'index.html';
    const file = path.join(dir, rel);
    if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()));
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  return { context, page, errors };
}

module.exports = { SET, openBuilt };
