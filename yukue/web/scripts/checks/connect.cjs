/*
 * 部分「connect」：AIとつなぐ。
 * walk は、公開しているコネクターの場所を入れずにビルドした画面で（いつものビルド）。hosted は、場所を入れて（VITE_YUKUE_MCP_URL）、
 * 一時のフォルダーにもう1つビルドした画面で見る。
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { BASE, SIZES, check } = require('../lib/kit.cjs');

const WEB = path.join(__dirname, '../..');
/** 道具の一覧の元：サーバーの道具の定義から書き出したもの */
const SERVER_TOOLS = JSON.parse(fs.readFileSync(path.join(WEB, '../server/connector-tools.json'), 'utf8')).tools;
/** 場所を入れたビルドに渡す場所（実際には無い。つなぎにも行かない） */
const PLACE = 'https://connector.example.go.jp/yukue/mcp';

const clip = page => page.evaluate(() => navigator.clipboard.readText());
/** 見出し（アプリや道具の名前）が head の、開く行 */
const foldOf = (page, section, head) => page.locator(`${section} details.fold-row`).filter({ has: page.locator('.fold-h', { hasText: new RegExp(`^${head}$`) }) });
const squeeze = s => s.replace(/\s+/g, ' ').trim();

/** 道具の一覧（名前・日本語の名前・説明・順）と、画面の中の道具の数（帯・いまの状態・節・メニュー）が、サーバーの道具と同じ */
async function toolsAreServers(where, page) {
  const shown = await page.locator('#cn-tools details.fold-row').evaluateAll(ds =>
    ds.map(d => ({ name: d.querySelector('summary code').textContent.trim(), title: d.querySelector('.fold-h').textContent.trim(), summary: d.querySelector('.fold-b').textContent.trim() }))
  );
  const wanted = SERVER_TOOLS.map(({ name, title, summary }) => ({ name, title, summary }));
  check(where, 'AIとつなぐ：道具の一覧（名前・説明・順）は、サーバーの道具と同じ', JSON.stringify(shown) === JSON.stringify(wanted), { shown: shown.length, server: wanted.length, first: shown.find((s, i) => JSON.stringify(s) !== JSON.stringify(wanted[i])) });
  const nums = await page.evaluate(() => ({
    band: document.querySelector('#v-connect .k-band .k-ans .n').textContent,
    now: [...document.querySelectorAll('#v-connect .cn-now li')].map(l => l.querySelector('b').textContent).find(t => t.endsWith('種類')) || '',
    section: document.querySelector('#cn-tools .k-cnt').textContent
  }));
  const n = SERVER_TOOLS.length;
  check(where, 'AIとつなぐ：帯・いまの状態・節の道具の数は、サーバーの道具の数', Number(nums.band) === n && nums.now === `${n}種類` && nums.section === `${n}種類`, { ...nums, server: n });
}

/** AIとつなぐ：道具の一覧・アプリごとの手順・コマンドのコピー・リンク。場所を入れていないビルド */
async function walk(v) {
  const { where, go, noOverflow, count } = v;
  const page = await v.open();
  await go('connect');
  await toolsAreServers(where, page);
  check(where, 'AIとつなぐ：アプリごとの手順は、はじめはたたんである', (await count('#v-connect details[open]')) === 0, undefined);

  // 公開のURLが無いとき：無いと言い、場所らしいものを1つも出さない。使える方法（手元）を先に置く
  const none = await page.evaluate(() => {
    const v = document.getElementById('v-connect');
    const c = v.cloneNode(true);
    for (const a of c.querySelectorAll('.srcs')) a.remove();
    return {
      hosted: document.querySelector('#cn-hosted .k-b').textContent.trim(),
      snips: document.querySelectorAll('#cn-hosted .cn-snip, #cn-hosted details').length,
      now: [...v.querySelectorAll('.cn-now li')].map(l => l.textContent),
      urls: c.textContent.match(/https?:\/\/[^\s」）]+/g) || [],
      http: /--transport http/.test(c.textContent),
      order: [...v.querySelectorAll('.k-sec')].map(s => s.id)
    };
  });
  check(where, 'AIとつなぐ：公開のURLが無ければ、いまは公開していないと言い、場所（URL）や場所でつなぐ手順を1つも出さない', none.hosted.startsWith('いまは公開していません。') && none.snips === 0 && none.urls.length === 0 && !none.http && none.now[0].startsWith('公開のURLなし'), none);
  check(where, 'AIとつなぐ：公開のURLが無ければ、使える方法（手元のパソコンで動かす）を先に置き、「つなぎ方を見る」もそこへ', none.order.indexOf('cn-local') < none.order.indexOf('cn-hosted'), none.order);
  await page.locator('#v-connect .k-band .btn', { hasText: 'つなぎ方を見る' }).click();
  await page.waitForFunction(() => document.activeElement && document.activeElement.closest('#cn-local'), undefined, { timeout: 4000 }).catch(() => undefined);
  check(where, 'AIとつなぐ：「つなぎ方を見る」で、手元の節へ（フォーカスもそこへ）', await page.evaluate(() => !!document.activeElement.closest('#cn-local')), undefined);

  // 手元で動かす手順：打った場所が、コマンドと設定に入る。コピーすると、見えている文字がそのまま入る
  const code = foldOf(page, '#cn-local', 'Claude Code');
  await code.locator('summary').click();
  const cmd = () => code.locator('.cn-snip code').textContent();
  check(where, 'AIとつなぐ：手元で動かすコマンドを出す', (await cmd()).startsWith('claude mcp add --transport stdio '), await cmd());
  const repo = '/Users/テスト/my code/moneyflow-visualizer';
  await page.fill('#cn-local .cn-repo input', repo + '/');
  check(where, 'AIとつなぐ：置いた場所を入れると、コマンドに入る（空白のある場所は、引用符で）', (await cmd()).endsWith(` -- node "${repo}/yukue/server/src/mcp-stdio.ts"`), await cmd());
  const desktop = foldOf(page, '#cn-local', 'Claude Desktop');
  await desktop.locator('summary').click();
  const config = JSON.parse(await desktop.locator('.cn-snip code').textContent());
  check(where, 'AIとつなぐ：Claude Desktop の設定は、読める JSON で、サーバーの名前と置いた場所が入る', Object.values(config.mcpServers).length === 1 && Object.values(config.mcpServers)[0].args[0] === `${repo}/yukue/server/src/mcp-stdio.ts`, config);
  const button = code.locator('.cn-snip .btn');
  await button.click();
  await page.waitForFunction(() => [...document.querySelectorAll('#cn-local .cn-snip [role="status"]')].some(s => s.textContent), undefined, { timeout: 4000 }).catch(() => undefined);
  check(where, 'AIとつなぐ：コマンドをコピー（ボタンは「コピー済み」、クリップボードは見えているコマンド）', (await button.innerText()) === 'コピー済み' && (await clip(page)) === (await cmd()), { button: await button.innerText(), clip: await clip(page) });
  // コピーできないブラウザー・設定では、「コピー済み」と言わず、選んだ状態にして、手でと書く
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('止めた'));
  });
  const other = desktop.locator('.cn-snip');
  await other.locator('.btn').click();
  await other.locator('.cn-by-hand').waitFor({ timeout: 4000 }).catch(() => undefined);
  const failed = { button: await other.locator('.btn').innerText(), say: await other.locator('[role="status"]').innerText(), picked: await page.evaluate(() => String(getSelection())), code: await other.locator('code').textContent() };
  check(where, 'AIとつなぐ：コピーできないときは、できなかったと見える文で言い、文字を選んだ状態にする（「コピー済み」と言わない）', failed.button === 'コピー' && failed.say.startsWith('コピーできませんでした。') && squeeze(failed.picked) === squeeze(failed.code), failed);

  const links = await page.locator('#v-connect a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
  check(where, 'AIとつなぐ：公式の説明へのリンクは https', links.length >= 3 && links.every(h => h.startsWith('https://')), links);
  // どの行も開いて、はみ出さない
  await page.locator('#v-connect details').evaluateAll(ds => ds.forEach(d => (d.open = true)));
  await noOverflow('connect（どの行も開いて）');
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

/** 公開のURLを入れてビルドした画面：その場所だけを出し、コピーでき、その場所でつなぐ手順を先に置く */
async function hosted(R) {
  const { browser } = R;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'yukue-connect-'));
  try {
    execFileSync(process.execPath, [path.join(WEB, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: WEB, env: { ...process.env, VITE_YUKUE_MCP_URL: PLACE }, stdio: 'pipe' });
    for (const size of SIZES) {
      const where = `公開のURLを入れたビルド/${size.name}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'] });
      // 画面のファイルは、いまビルドしたものを答える。データは、いつもの画面から
      await context.route('**/*', route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        const rel = decodeURIComponent(new URL(url).pathname.slice(new URL(BASE).pathname.length)) || 'index.html';
        const file = path.join(out, rel);
        if (!file.startsWith(out + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()));
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#connect');
      await page.waitForSelector('#cn-hosted');
      const seen = await page.evaluate(() => {
        const v = document.getElementById('v-connect');
        const c = v.cloneNode(true);
        for (const a of c.querySelectorAll('.srcs')) a.remove();
        return {
          place: document.querySelector('#cn-hosted .cn-snip code').textContent,
          urls: [...new Set(c.textContent.match(/https?:\/\/[\w.\-/:%?=&]+/g) || [])],
          now: [...v.querySelectorAll('.cn-now li')].map(l => l.textContent),
          none: v.textContent.includes('公開していません'),
          order: [...v.querySelectorAll('.k-sec')].map(s => s.id)
        };
      });
      check(where, 'AIとつなぐ：入れた場所を、そのまま出す。ほかの場所は出さず、「公開していません」とも言わない', seen.place === PLACE && seen.urls.length === 1 && seen.urls[0] === PLACE && !seen.none && seen.now[0].startsWith('公開のURLあり'), seen);
      check(where, 'AIとつなぐ：公開のURLがあれば、その場所でつなぐ手順を先に置く', seen.order.indexOf('cn-hosted') < seen.order.indexOf('cn-local'), seen.order);
      const first = page.locator('#cn-hosted .cn-snip').first();
      await first.locator('.btn').click();
      await page.waitForFunction(() => document.querySelector('#cn-hosted .cn-snip [role="status"]').textContent, undefined, { timeout: 4000 }).catch(() => undefined);
      check(where, 'AIとつなぐ：「コピー」で、その場所がクリップボードに入る', (await clip(page)) === PLACE && (await first.locator('.btn').innerText()) === 'コピー済み', { clip: await clip(page), button: await first.locator('.btn').innerText() });
      const code = foldOf(page, '#cn-hosted', 'Claude Code');
      await code.locator('summary').click();
      const cmd = await code.locator('.cn-snip code').textContent();
      check(where, 'AIとつなぐ：Claude Code のコマンドにも、その場所が入る', cmd.startsWith('claude mcp add --transport http ') && cmd.endsWith(` ${PLACE}`), cmd);
      await toolsAreServers(where, page);
      await page.locator('#v-connect details').evaluateAll(ds => ds.forEach(d => (d.open = true)));
      const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
      check(where, '横にはみ出さない：connect（どの行も開いて）', m.doc <= m.win, m);
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

module.exports = { walk, hosted };
