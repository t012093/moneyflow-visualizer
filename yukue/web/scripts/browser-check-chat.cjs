/**
 * 「AIに聞く」と「AIとつなぐ」を、3つの作り方の画面で、実際のブラウザーで確かめる（Playwright）。
 *
 *   1. local（VITE_YUKUE_API を入れない）：かんたん応答が答え、AIではないと名乗る。どこにも送らない。
 *      動きの段階は、データに段階があるときだけ言う（段階の無い制度の発表には言わない。閣議で決めた案件は、データの呼び名）
 *   2. ai（にせのサーバー scripts/fake-chat-server.cjs を使う。本物のサーバーのコードから記録した答えを、そのままの SSE で少しずつ返す）：
 *      見出しの札は「AIが回答」、答えのいちばん上に「AIの回答」。少しずつ表示される、調べている1行が出て消える、
 *      画面を動かす操作（支出先・事業・さがす・事業の一覧。1回の答えに1つまで）で、本物の画面がその名前やことばの結果を出す、
 *      前の答えのボタンでも、その画面へ戻れる、
 *      答えを控えたら文が消える（画面を動かしたあとならボタンは残る）、答えのなかった質問は次に送り直さない、
 *      使いすぎなら待ち時間（分）、止めるボタン、長すぎる質問は送らない、設定を送るかどうか。
 *      サーバーに届かないとき（通信を止めてまねる）は、質問する前から「AIにつながりません」、答えには「かんたん応答」と、代わりに答えたことを出す。
 *      届くようになれば「AIが回答」に戻る。「AIとつなぐ」は、公開の場所（VITE_YUKUE_MCP_URL）を入れた形
 *   3. nokey（本物のサーバー yukue/server を、AIの鍵なしで起動）：開いた時点で「AIにつながりません」。質問は 503 で断られ、
 *      かんたん応答が答え、そのことを答えのいちばん上に出す。設定の要約は送らない
 * どれも 1440px と 390px、ライトとダークで、コンソールのエラーがなく、横にはみ出さないこと。390px では、押すところが 44px 以上、
 * 質問の例は横に流れる1列で、キーボードで移ると全部見える。「AIとつなぐ」の最初の画面の、文の字数も出す。
 * 390px（本文にかぶさって開く）では、「AIに聞く」は対話の窓：role=dialog・aria-modal、うしろ（ヘッダー・本文・下のタブ）は触れない（inert）、
 * Tab・Shift+Tab は窓の中をめぐる、Esc で閉じて開いたボタンへフォーカスを戻す。1440px（横に並べて開く）では窓にしない。
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、はみ出しをもう一度見る（サーバーなしの画面：答えを1つ出した「AIに聞く」と「AIとつなぐ」）。
 *
 * 使い方（yukue/web で。先に yukue/web と yukue/server で npm ci）：node scripts/browser-check-chat.cjs（npm run browser-check-chat）
 *   このスクリプトが、public/data が無ければ写し（sync-data）、3つの画面をビルドし（vite build）、
 *   2つのサーバーを起動して、終わったら止める。使うポートは2つだけ：
 *     P（既定 4351）…… にせのサーバー。3つの画面も、http://local.localhost:P/ ・ http://ai.localhost:P/ ・ http://nokey.localhost:P/ として出す
 *                       （ブラウザーは *.localhost を、この機械として扱う。名前ごとに別の場所（オリジン）になる）
 *     P+1 ………………… 本物のサーバー（AIの鍵なし）。「AIとつなぐ」に出す公開の場所（P+1/mcp）も、このサーバー
 *   P か P+1 をほかのもの（前に残ったサーバーなど）が使っていれば、はじめに止める（ほかのサーバーの答えを確かめないように）。
 *   待つのは、自分で起こした2つのサーバーが、待ち受けを始めたと書くまで。途中で止まったときも、ブラウザーとサーバーを止めて終わる。
 * 環境変数：
 *   YUKUE_CHAT_PORT …… P（既定 4351）
 *   YUKUE_CHAT_OUT …… ビルドを置くフォルダー（既定は OS の一時フォルダーの中。ポートごとに別なので、同じ機械で同時に2つ走らせても互いのビルドを上書きしない）
 *   YUKUE_SHOTS …… スクリーンショットの保存先（無ければ撮らない）
 *   YUKUE_CHAT_SKIP_BUILD=1 …… ビルドがあれば、ビルドし直さない
 *   YUKUE_CHAT_ONLY=local,ai,nokey …… 確かめる作り方をしぼる（直すあいだだけ）
 * Playwright はこのパッケージの依存には入れていない（browser-check.cjs と同じ）。
 */
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const faces = require('./lib/faces.cjs');

const WEB = path.join(__dirname, '..');
const SERVER = path.join(WEB, '../server');
const P0 = Number(process.env.YUKUE_CHAT_PORT || 4351);
const FAKE = `http://127.0.0.1:${P0}`;
const REAL = `http://127.0.0.1:${P0 + 1}`;
const site = name => `http://${name}.localhost:${P0}`;
const OUT = process.env.YUKUE_CHAT_OUT || path.join(os.tmpdir(), `yukue-chat-check-${P0}`);
const SHOTS = process.env.YUKUE_SHOTS || '';

const rec = JSON.parse(fs.readFileSync(path.join(WEB, 'src/test/chat-streams.json'), 'utf8'));
const tools = JSON.parse(fs.readFileSync(path.join(SERVER, 'connector-tools.json'), 'utf8')).tools.map(t => t.name);
const Q = Object.fromEntries(Object.entries(rec.streams).map(([k, v]) => [k, v.question]));
const HOSTED_MCP = REAL + '/mcp';

/* 画面の文言（src/content.ts・src/chat/texts.ts と同じ） */
const LOCAL_LINE = 'AIではなく、決まった規則で答えます。何も送りません。';
const DOWN_LINE = 'AIにつながらないため、決まった規則で答えます。';
const UP_LINE = '質問は、AIの提供元にも送ります。設定は送りません。';
const UP_PROFILE_LINE = '質問と設定の要約を、AIの提供元にも送ります。';
const FALLBACK_NOTE = 'AIにつながらないため、代わりに答えました。';
const PAYEE = { id: '7010005013337', name: '全国健康保険協会' };
/**
 * 答えの操作で分野の内訳を開いたときのアドレス。図の上で内訳を開いたときと同じで、いちばん大きい内訳（src/lib/flowNav.ts の breakdownPatch）。
 * サーバーの show_flow も、かんたん応答も { kind: 'flow', id: 分野, drill: true } を送り、画面はこのアドレスにする
 */
const BUDGET = JSON.parse(fs.readFileSync(path.join(WEB, '../data/budget/fy2026.json'), 'utf8'));
const breakdownHash = id => {
  const items = BUDGET.use.find(u => u.id === id).drill.items;
  return '#flow/' + items.reduce((a, b) => (b.v > a.v ? b : a)).id;
};
const PROJECT = { id: '002304', name: '保険料等交付金に必要な経費（年金特別会計健康勘定）' };

/** 3つの作り方（ビルドのときの環境変数） */
const CONFIGS = [
  { name: 'local', env: {} },
  { name: 'ai', env: { VITE_YUKUE_API: FAKE, VITE_YUKUE_MCP_URL: HOSTED_MCP } },
  { name: 'nokey', env: { VITE_YUKUE_API: REAL } }
];
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 }
];
const SCHEMES = ['light', 'dark'];

const failures = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}
/** データが足りずに見られない確かめ（失敗には数えないが、最後にまとめて言う。browser-check.cjs と同じ） */
const skipped = [];
function skip(where, label, why) {
  skipped.push(`[${where}] ${label}（${why}）`);
  console.log(`  見ない  ${label}（${why}）`);
}

const children = [];
function start(cmd, args, opts) {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  let log = '';
  child.stdout.on('data', d => (log += d));
  child.stderr.on('data', d => (log += d));
  child.log = () => log;
  children.push(child);
  return child;
}
/**
 * ポートが空いているかを、使う前に確かめる。ほかのもの（前に残ったサーバーなど）が使っていれば、すぐに止める
 * （そのまま進むと、ほかのサーバーの答えを、自分が起こしたサーバーのものとして確かめてしまう）。
 * 画面は *.localhost で開くので、IPv6（::1）も見る（::1 が使えない機械では見ない）
 */
async function assertFree(port, label) {
  for (const host of ['127.0.0.1', '::1']) {
    const err = await new Promise(resolve => {
      const srv = net.createServer();
      srv.once('error', resolve);
      srv.listen(port, host, () => srv.close(() => resolve(null)));
    });
    if (err && err.code === 'EADDRINUSE') throw new Error(`${label}のポート ${port}（${host}）は、ほかのものが使っています。そのサーバーを止めるか、YUKUE_CHAT_PORT でほかのポートをえらんでください`);
  }
}
/**
 * 自分で起こしたサーバーが待ち受けを始めるまで待つ。そのサーバー自身が待ち受けを始めた行（ready）を書き、まだ動いていて、url が答えるまで。
 * 答えたのがほかのものでも、自分のサーバーが止まっていれば失敗にする（すぐに止める）
 */
async function waitOwn(child, ready, url, label) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    if (ready.test(child.log())) {
      try {
        const r = await fetch(url);
        if (r.status < 500 && child.exitCode === null) return;
      } catch {
        // まだ答えない
      }
    }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`${label} が起動しませんでした（${url}）\n${child.log()}`);
}
const vite = path.join(WEB, 'node_modules/vite/bin/vite.js');

async function setup() {
  // ビルドの前に見る（ポートがふさがっていれば、待たずに止める）
  await assertFree(P0, 'にせのサーバー');
  await assertFree(P0 + 1, '本物のサーバー');
  if (!fs.existsSync(path.join(WEB, 'public/data/budget/fy2026.json'))) {
    console.log('public/data がないので、yukue/data から写します（npm run sync-data と同じ）');
    execFileSync(process.execPath, [path.join(__dirname, 'sync-data.mjs')], { cwd: WEB, stdio: 'inherit' });
  }
  if (!fs.existsSync(path.join(SERVER, 'node_modules'))) throw new Error('yukue/server の node_modules がありません。先に yukue/server で npm ci を実行してください');
  for (const c of CONFIGS) {
    c.dir = path.join(OUT, 'dist-' + c.name);
    if (process.env.YUKUE_CHAT_SKIP_BUILD && fs.existsSync(path.join(c.dir, 'index.html'))) continue;
    const env = { ...process.env, VITE_YUKUE_API: '', VITE_YUKUE_MCP_URL: '', ...c.env };
    execFileSync(process.execPath, [vite, 'build', '--outDir', c.dir, '--emptyOutDir', '--logLevel', 'warn'], { cwd: WEB, env, stdio: 'inherit' });
  }
  const fake = start(process.execPath, [path.join(__dirname, 'fake-chat-server.cjs'), String(P0), ...CONFIGS.map(c => `${c.name}=${c.dir}`)], { cwd: WEB });
  // 本物のサーバー。AIの鍵は渡さない。3つの画面の場所から呼べるようにする
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(P0 + 1), YUKUE_ALLOWED_ORIGINS: CONFIGS.map(c => site(c.name)).join(',') };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  const real = start(process.execPath, ['src/main.ts'], { cwd: SERVER, env });
  // どちらも、待ち受けを始めたときに場所を書く（にせのサーバー：…／ゆくえのサーバーを起動しました：…）
  await waitOwn(fake, new RegExp(`にせのサーバー：http://127\\.0\\.0\\.1:${P0}[^0-9]`), FAKE + '/__requests', 'にせのサーバー');
  await waitOwn(real, new RegExp(`ゆくえのサーバーを起動しました：http://127\\.0\\.0\\.1:${P0 + 1}(?![0-9])`), REAL + '/healthz', '本物のサーバー');
  const health = await (await fetch(REAL + '/healthz')).json();
  if (health.chat !== false) throw new Error('本物のサーバーにAIの鍵が入っています（この確かめは鍵なしで行います）');
}

const fakeRequests = async () => (await fetch(FAKE + '/__requests')).json();
const fakeReset = () => fetch(FAKE + '/__reset', { method: 'POST' });

async function run() {
  const t0 = Date.now();
  await setup();
  const tReady = Date.now();
  const browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  const F = await faces.prepare(browser, { bases: CONFIGS.map(c => site(c.name) + '/'), check });
  const summary = [];
  try {
    const only = (process.env.YUKUE_CHAT_ONLY || '').split(',').filter(Boolean);
    for (const c of CONFIGS) {
      if (only.length && !only.includes(c.name)) continue;
      for (const size of SIZES) {
        for (const scheme of SCHEMES) {
          const where = `${c.name}/${size.name}/${scheme}`;
          console.log(`\n== ${where} ==`);
          summary.push(await runOne(browser, c, size, scheme, where));
        }
      }
    }
    if (!only.length || only.includes('local')) await fallbackPass(browser, F);
  } finally {
    await browser.close();
  }
  F.report();
  console.log('\n---- まとめ ----');
  for (const s of summary)
    console.log(
      `${s.where}: コンソールのエラー・警告 ${s.errors} 件 ／ 予定どおりの断り・止めた通信 ${s.expected.join('、') || 'なし'} ／ /api/chat ${s.sent} 回・/healthz ${s.health} 回` +
        (s.connectChars != null ? ` ／ AIとつなぐの最初の画面の文 ${s.connectChars} 字` : '')
    );
  if (skipped.length) {
    console.log(`\n！！ データが足りずに見られなかった確かめ ${skipped.length} 件（失敗には数えない）：`);
    for (const s of skipped) console.log('  - ' + s);
  }
  console.log(`確認 ${checks} 件、うち失敗 ${failures.length} 件${skipped.length ? `、見られなかった確かめ ${skipped.length} 件` : ''}（準備 ${((tReady - t0) / 1000).toFixed(1)} 秒、全体 ${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
  if (failures.length) {
    console.log(failures.join('\n'));
    process.exitCode = 1;
  }
}

/**
 * 代わりの書体：書体のスタイルシートを空で答え（書体は1つも届かない）、320px と 1440px で、はみ出しの見回りをもう一度。
 * サーバーなしの画面（local）で、「AIに聞く」で答えを1つ出したところと、「AIとつなぐ」
 */
async function fallbackPass(browser, F) {
  const BASE = site('local') + '/';
  for (const width of [320, 1440]) {
    const where = `代わりの書体/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, locale: 'ja-JP', faces: 'fallback' });
    const blocked = new Set();
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(BASE)) return route.continue();
      blocked.add(url);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if (m.type() !== 'error' && m.type() !== 'warning') return;
      const url = m.location().url || '';
      if (m.type() === 'error' && blocked.has(url)) return;
      errors.push(`${m.type()}: ${m.text()} ${url}`);
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    const sweep = async label => {
      const m = await page.evaluate(() => {
        const el = document.querySelector('#dock .msgs');
        return { doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth, dock: el && el.offsetParent ? { scroll: el.scrollWidth, client: el.clientWidth } : null };
      });
      check(where, `横にはみ出さない（AIに聞くの中も）：${label}`, m.doc <= m.win && m.body <= m.win && (!m.dock || m.dock.scroll <= m.dock.client + 1), m);
    };
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    // 広い画面では、はじめから開いている
    if (!(await page.locator('#shell.dock-open').count())) {
      await page.click(width < 760 ? '.tabbar button:has-text("AIに聞く")' : '.hdr .btn-ai');
      await page.waitForSelector('#shell.dock-open');
    }
    await page.fill('#q', '防衛費は何に使われているの？');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dock .msg.ai');
    await page.waitForSelector('.dock .send[aria-label="送信"]', { timeout: 20000 });
    await sweep('かんたん応答');
    if (width < 920) {
      await page.click('.dock .dock-h .icon-btn');
      await page.waitForSelector('#shell:not(.dock-open)');
    }
    await page.evaluate(() => {
      window.location.hash = 'connect';
    });
    await page.waitForSelector('section.view[data-view="connect"]');
    await sweep('AIとつなぐ');
    await F.fallbackProof(page, where);
    check(where, 'コンソールのエラー・警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

async function runOne(browser, c, size, scheme, where) {
  const BASE = site(c.name) + '/';
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    colorScheme: scheme,
    deviceScaleFactor: 1,
    locale: 'ja-JP',
    permissions: ['clipboard-read', 'clipboard-write']
  });
  // 外へのリクエスト（フォントなど）は止める。このスクリプトが起動したサーバーだけ通す
  const allowed = [BASE, FAKE + '/', REAL + '/'];
  const blocked = new Set();
  /** サーバーに届かないことをまねているあいだ（その通信の失敗は、予定どおり） */
  let cutOff = false;
  await context.route('**/*', route => {
    const url = route.request().url();
    if (cutOff && url.startsWith(FAKE + '/')) {
      blocked.add(url);
      return route.abort('connectionrefused');
    }
    if (allowed.some(a => url.startsWith(a))) return route.continue();
    blocked.add(url);
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  const expected = [];
  const chatCalls = [];
  const healthCalls = [];
  page.on('request', r => {
    if (r.url().endsWith('/api/chat') && r.method() === 'POST') chatCalls.push(r.url());
    if (r.url().endsWith('/healthz')) healthCalls.push(r.url());
  });
  page.on('console', m => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const url = m.location().url || '';
    if (m.type() === 'error' && blocked.has(url)) {
      if (url.startsWith(FAKE + '/')) expected.push('届かない');
      return;
    }
    // サーバーがわざと断った応答（503・429）は、ブラウザーが自分でコンソールに書く。画面のエラーではないので、別に数える
    const st = /status of (\d{3})/.exec(m.text());
    if (m.type() === 'error' && url.endsWith('/api/chat') && st && ['503', '429'].includes(st[1])) {
      expected.push(st[1]);
      return;
    }
    errors.push(`${m.type()}: ${m.text()} ${url}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));

  const overlay = size.width < 920;
  const shot = async (name, full = false) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.name}-${scheme}.png`), fullPage: full });
  };
  const text = sel => page.locator(sel).first().innerText();
  const count = sel => page.locator(sel).count();
  const hash = () => page.evaluate(() => decodeURIComponent(location.hash));
  const go = async view => {
    await page.evaluate(v => {
      window.location.hash = v;
    }, view);
    await page.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
    await page.waitForTimeout(100);
  };
  const noOverflow = async label => {
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
    check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
    // 「AIに聞く」の中も、横にはみ出さない
    const d = await page.evaluate(() => {
      const el = document.querySelector('#dock .msgs');
      return el && el.offsetParent ? { scroll: el.scrollWidth, client: el.clientWidth } : null;
    });
    if (d) check(where, `AIに聞くの中が横にはみ出さない：${label}`, d.scroll <= d.client + 1, d);
  };
  const openDock = async () => {
    if (await count('#shell.dock-open')) return;
    if (size.width < 760) await page.click('.tabbar button:has-text("AIに聞く")');
    else await page.click('.hdr .btn-ai');
    await page.waitForSelector('#shell.dock-open');
  };
  const closeDock = async () => {
    if (!(await count('#shell.dock-open'))) return;
    await page.click('.dock .dock-h .icon-btn');
    await page.waitForSelector('#shell:not(.dock-open)');
  };
  /** 答え終わるまで待つ（送信のボタンに戻る） */
  const idle = () => page.waitForSelector('.dock .send[aria-label="送信"]', { timeout: 20000 });
  /** いちばん新しい答え */
  const lastMsg = () => page.locator('.dock .msg.ai').last();
  const inLast = sel => lastMsg().locator(sel);
  const ask = async q => {
    await openDock();
    await page.fill('#q', q);
    await page.keyboard.press('Enter');
  };
  /** 入力欄が画面の中に見えているか（長い答えで下へ押し出されていないか） */
  const composerVisible = async () => {
    const box = await page.locator('.dock .composer').boundingBox();
    return !!box && box.y >= 0 && box.y + box.height <= size.height + 1;
  };
  /** だれが答えるか：見出しの札・札の横の状態・入力欄の下の1行 */
  const who = () =>
    page.evaluate(() => {
      const t = document.querySelector('.dock .ch-who');
      const s = document.querySelector('.dock .ch-state');
      const l = document.querySelector('.dock .ch-foot-l');
      return { tag: t ? t.firstChild.textContent : '', state: t ? t.dataset.state : '', side: s ? s.textContent : '', line: l ? l.textContent : '' };
    });
  /** 「くわしく」を開いて、残りの説明を読み、閉じる */
  const footMore = async () => {
    const b = page.locator('.dock .ch-foot-b');
    check(where, '「くわしく」ははじめ閉じている', (await b.getAttribute('aria-expanded')) === 'false' && (await page.locator('.dock .ch-foot-m').isHidden()), undefined);
    await b.click();
    const t = await text('.dock .ch-foot-m');
    check(where, '「くわしく」で開く', (await b.getAttribute('aria-expanded')) === 'true' && (await b.innerText()).includes('とじる'), undefined);
    await shot(`foot-${c.name}`);
    await b.click();
    return t;
  };
  /** 答えのいちばん上の印 */
  const byMark = () =>
    lastMsg().evaluate(el => {
      const b = el.querySelector('.ch-by');
      if (!b) return null;
      const n = b.querySelector('.ch-by-n[data-kind="fallback"]');
      return { by: b.dataset.by, label: b.querySelector('.ch-by-l').textContent, fallback: n ? n.textContent : '', first: el.firstElementChild === b };
    });
  /** 押すところの高さ（文の中のリンクと「くわしく」は、押せる範囲を ::after で広げてある） */
  const smallTargets = () =>
    page.evaluate(() => {
      const sels = ['.dock .icon-btn', '.dock .send', '.dock .sugg button', '.dock .ch-acts .act', '.dock .ch-chip', '.dock .ch-more', '.dock .ch-foot-b', '.dock .ch-foot-l a', '.dock .ai-sw-c'];
      const bad = [];
      for (const sel of sels)
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          let h = r.height;
          const a = getComputedStyle(el, '::after');
          if (a.content !== 'none' && a.position === 'absolute') {
            // ::after の top・bottom は負の値（外へ広げる）
            const top = r.top + (parseFloat(a.top) || 0);
            const bottom = r.bottom - (parseFloat(a.bottom) || 0);
            h = bottom - top;
            // 広げた範囲が、入力欄や「AIに聞く」の外にかからない
            const q = document.querySelector('#q').getBoundingClientRect();
            const d = document.querySelector('.dock').getBoundingClientRect();
            if (top < q.bottom || bottom > d.bottom + 0.5) bad.push({ sel, over: { top, qBottom: q.bottom, bottom, dockBottom: d.bottom } });
          }
          if (h < 43.5) bad.push({ sel, h: Math.round(h * 10) / 10, t: el.textContent.trim().slice(0, 16) });
        }
      return bad;
    });
  /** 質問の例：狭い画面では横に流れる1列。キーボードで移ると、その例が全部見える。広い画面では、どれも欄の中に収まる */
  const checkSuggestions = async () => {
    const n = await count('.dock .sugg button');
    check(where, '質問の例が出ている', n >= 1, n);
    const shape = await page.evaluate(() => {
      const box = document.querySelector('.dock .sugg');
      const tops = [...box.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().top));
      return { rows: new Set(tops).size, wrap: getComputedStyle(box).flexWrap };
    });
    if (overlay) check(where, '質問の例：狭い画面では横に流れる1列', shape.rows === 1 && shape.wrap === 'nowrap', shape);
    // キーボード（Tab）で、質問の例を1つずつ移る
    await page.locator('.dock .sugg button').first().focus();
    for (let i = 0; i < n; i++) {
      if (i > 0) await page.keyboard.press('Tab');
      await page.waitForTimeout(250);
      check(where, `質問の例 ${i + 1}：Tab で移れる`, await page.evaluate(k => document.activeElement === document.querySelectorAll('.dock .sugg button')[k], i), undefined);
      const seen = await page.evaluate(k => {
        const box = document.querySelector('.dock .sugg');
        const b = box.querySelectorAll('button')[k];
        const o = box.getBoundingClientRect();
        const r = b.getBoundingClientRect();
        const d = document.querySelector('.dock').getBoundingClientRect();
        return { inBox: r.left >= o.left - 1 && r.right <= o.right + 1, inDock: r.left >= d.left - 1 && r.right <= d.right + 1, w: Math.round(r.width), box: Math.round(o.width) };
      }, i);
      check(where, `質問の例 ${i + 1}：キーボードで移ると、全部見える`, seen.inBox && seen.inDock, seen);
    }
    await page.locator('#q').focus();
    if (overlay && n >= 2) {
      // 端で切れて見えている質問の例を押しても、その質問を送る（押したときに列が動いて、押したことにならない、ということがない）
      await page.evaluate(() => (document.querySelector('.dock .sugg').scrollLeft = 0));
      const q2 = await page.locator('.dock .sugg button').nth(1).innerText();
      const users = await count('.dock .msg.user');
      await page.locator('.dock .sugg button').nth(1).click();
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.user').length > k, users, { timeout: 5000 }).catch(() => undefined);
      check(where, '端で切れて見えている質問の例を押すと、その質問を送る', (await count('.dock .msg.user')) === users + 1 && (await page.locator('.dock .msg.user').last().innerText()) === q2, q2);
      await idle();
    }
  };
  /** 「AIとつなぐ」：数で見せる札、道具の一覧、開閉、コピー、はみ出し。最初の画面の文の字数を返す */
  const checkConnect = async hosted => {
    if (overlay) await closeDock();
    await go('connect');
    await page.evaluate(() => window.scrollTo(0, 0));
    const tiles = (await text('#v-connect .cn-tiles')).replace(/\s+/g, '');
    check(where, 'AIとつなぐ：はじめに数で見せる', tiles.includes(`公開の場所${hosted ? 'あり' : 'なし'}`) && tiles.includes(`道具${tools.length}種類`) && tiles.includes(`つなぎ方${hosted ? 2 : 1}通り`), tiles);
    check(where, 'AIとつなぐ：公開していないと言うのは、公開の場所がないときだけ', (await count('#v-connect .cn-none')) === (hosted ? 0 : 1), undefined);
    check(where, 'AIとつなぐ：道具はサーバーの定義と同じ', JSON.stringify(await page.locator('#v-connect .cn-tool code').allInnerTexts()) === JSON.stringify(tools), undefined);
    check(where, 'AIとつなぐ：開閉は、はじめはどれも閉じている', (await count('#v-connect details[open]')) === 0, undefined);
    // 最初の画面の文（見えている文だけ）の字数
    const chars = await page.evaluate(() => {
      const main = document.querySelector('section.view');
      let n = 0;
      const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const t = w.currentNode;
        const s = t.textContent.trim();
        if (!s || t.parentElement.closest('.sr')) continue;
        if (!t.parentElement.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })) continue;
        const r = document.createRange();
        r.selectNodeContents(t);
        const b = r.getBoundingClientRect();
        if (b.top < innerHeight && b.bottom > 0 && b.width > 0) n += s.length;
      }
      return n;
    });
    await shot(`connect-${hosted ? 'hosted' : 'nohost'}`);
    // 道具の説明は、名前の行を押すと開く
    const tool = page.locator('#v-connect .cn-tool details').first();
    await tool.locator('summary').click();
    check(where, 'AIとつなぐ：道具の説明が開く', (await tool.locator('p').isVisible()) && (await tool.locator('p').innerText()).length > 4, undefined);
    // 「Claude Code」の手順を開いて、コマンドをコピーする（公開の場所があれば、その場所を足すコマンド）
    const code = page.locator('#v-connect details.cn-app', { has: page.locator('summary span', { hasText: /^Claude Code$/ }) }).first();
    await code.locator('summary').click();
    const want = hosted ? `claude mcp add --transport http yukue ${HOSTED_MCP}` : 'claude mcp add --transport stdio yukue -- node';
    check(where, 'AIとつなぐ：開くと、手順とコマンドが出る', (await code.innerText()).includes(want), undefined);
    await code.locator('.cn-copy').click();
    await page.waitForTimeout(100);
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(e => 'readText: ' + e);
    check(where, 'AIとつなぐ：コマンドをコピーする', (hosted ? copied === want : copied.startsWith(want)) && (await code.locator('.cn-copy span').first().innerText()) === 'コピー済み', copied);
    if (hosted) {
      const pro = page.locator('#v-connect details.cn-app').first();
      await pro.locator('summary').click();
      check(where, 'AIとつなぐ：Pro・Max の手順', (await pro.innerText()).includes('Add custom connector'), undefined);
      check(where, 'AIとつなぐ：公開の場所を出す', (await text('#v-connect')).includes(HOSTED_MCP), undefined);
    }
    if (overlay) {
      const copyH = await code.locator('.cn-copy').evaluate(b => b.getBoundingClientRect().height);
      check(where, 'AIとつなぐ：コピーのボタンは 44px 以上', copyH >= 43.5, copyH);
    }
    await noOverflow(`AIとつなぐ（公開の場所${hosted ? 'あり' : 'なし'}・開いたところ）`);
    await shot(`connect-${hosted ? 'hosted' : 'nohost'}-open`, true);
    return chars;
  };
  /** マイページで「例でためす」を押して、設定を入れる。入ったら true */
  const setPreset = async () => {
    if (overlay) await closeDock();
    await go('me');
    await page.locator('#v-me button:has-text("例でためす")').first().click().catch(() => undefined);
    return page.evaluate(() => {
      try {
        return !!JSON.parse(localStorage.getItem('yukue.profile') || '{}').kind;
      } catch {
        return false;
      }
    });
  };

  await page.goto(BASE + '#home');
  await page.waitForSelector('section.view[data-view="home"]');
  let connectChars = null;

  if (c.name === 'local') {
    /* ---------- 1. サーバーなし：かんたん応答 ---------- */
    await openDock();
    {
      const dlg = () =>
        page.evaluate(() => {
          const dock = document.querySelector('#dock');
          const a = document.activeElement;
          return {
            role: dock.getAttribute('role'),
            modal: dock.getAttribute('aria-modal'),
            inert: ['.hdr', '#main', '.tabbar'].map(s => [...document.querySelectorAll(s)].some(el => el.inert)),
            inside: !!a && dock.contains(a),
            at: a ? a.textContent.trim().slice(0, 20) : '',
            inTab: !!a && !!a.closest('.tabbar')
          };
        });
      const d = await dlg();
      if (overlay) {
        check(where, 'かぶさって開いた「AIに聞く」は対話の窓（role=dialog・aria-modal）。うしろ（ヘッダー・本文・下のタブ）は触れず、フォーカスは窓の中', d.role === 'dialog' && d.modal === 'true' && d.inert.every(Boolean) && d.inside, d);
        // Tab・Shift+Tab は、窓の中をめぐる（最後の次は最初、最初の前は最後）
        const out = [];
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press(i < 25 ? 'Tab' : 'Shift+Tab');
          if (!(await page.evaluate(() => document.querySelector('#dock').contains(document.activeElement)))) out.push(i);
        }
        check(where, 'Tab・Shift+Tab で、窓の外へ出ない（40回）', out.length === 0, out);
        await page.keyboard.press('Escape');
        await page.waitForSelector('#shell:not(.dock-open)');
        const back = await dlg();
        check(where, 'Esc で閉じ、開いたボタン（下のタブの「AIに聞く」）へフォーカスを戻す。うしろにまた触れる', back.inTab && back.at.includes('AIに聞く') && back.inert.every(x => !x) && back.role === null, back);
        await openDock();
      } else {
        check(where, '横に並べて開いた「AIに聞く」は窓にしない（うしろの画面にも触れる）', d.role === null && d.modal === null && d.inert.every(x => !x), d);
      }
    }
    let w = await who();
    check(where, '見出しの札：かんたん応答', w.tag === 'かんたん応答' && w.state === 'local' && w.side === '', w);
    check(where, '入力欄の下の1行：AIではなく、決まった規則で答える。何も送らない', w.line === LOCAL_LINE, w.line);
    const more = await footMore();
    check(where, '「くわしく」：答えられること、この端末の外へは送らない', more.includes('この端末の外へは送りません') && !/提供元|Anthropic/.test(more), more);
    check(where, '「試作」「公開版」「サンプル」と言わない', !/試作|公開版|サンプル/.test(await text('.dock')), undefined);
    if (overlay) await checkSuggestions();
    await ask('防衛費は何に使われているの？');
    await idle();
    const ans = await lastMsg().innerText();
    // 前年度からの増減は正確な金額の差（歳入歳出概算 3ページの 3,153億円・3.6%）。推移は2つの値を並べるだけで、差は出さない
    check(
      where,
      'データのとおりに答える',
      ans.includes('防衛関係費は9.0兆円') && ans.includes('前年度の当初予算と比べると、3,153億円の増（+3.6%）です。') && ans.includes('当初予算の推移では、2017年度が5.1兆円、2026年度が9.0兆円です。') && !/年で/.test(ans),
      ans.slice(0, 200)
    );
    const by = await byMark();
    check(where, '答えのいちばん上に「かんたん応答」（代わりに答えた、とは言わない）', by && by.by === 'local' && by.label === 'かんたん応答' && by.fallback === '' && by.first, by);
    check(where, '画面を動かす（防衛の内訳の図で、いちばん大きい内訳）', (await hash()) === breakdownHash('defense'), await hash());
    const links = await inLast('.ch-src a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
    check(where, '出典は公式のページへのリンク（新しいタブ）', links.length >= 1 && links.every(([h, t]) => h.startsWith('https://') && t === '_blank'), links);
    check(where, 'ボタンが残る', (await inLast('.ch-acts .act').count()) === 1, undefined);
    w = await who();
    check(where, '答えたあとも札と1行は同じ', w.tag === 'かんたん応答' && w.line === LOCAL_LINE, w);
    check(where, 'どこにも送らない（質問も、つながるかの確かめも）', chatCalls.length === 0 && healthCalls.length === 0, { chatCalls, healthCalls });
    if (overlay) check(where, '押すところは 44px 以上', (await smallTargets()).length === 0, await smallTargets());
    await noOverflow('かんたん応答');
    await shot('chat-local');
    /*
     * 動きの段階：データに段階があるときだけ言う（収集の規則は、題か説明に段階を言うことばがあるときと、閣議で決めた案件にだけ段階を付ける：
     * collector/src/classify.ts。前は、分からない制度の発表にも「検討」を付け、かんたん応答も「（制度・検討）」「いまの段階は「検討」です。」と言っていた）。
     * 段階の無い制度の発表は「いまの段階は…」の文も、空のかっこも出さない。閣議で決めた・了解した制度の案件（説明が「…の閣議で決定されました。」）は、
     * データの段階の呼び名で言い、決める前の段階（検討・意見募集）は言わない（どの案件も見るのは 1440px・ライトだけ。ほかは1件）
     */
    {
      const items = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/updates/latest.json'), 'utf8')).items;
      const bare = items.find(u => !u.noise && u.type === 'system' && !u.stage && !u.qa);
      // かんたん応答は、聞かれた「」の中（はじめの」まで）を題として引くので、題に「」がある案件は、この聞き方では引けない（段階とは別のこと）
      const cabinet = items.filter(u => !u.noise && u.sourceId === 'kakugi' && u.type === 'system' && /^\d+月\d+日の閣議で(決定|了解)されました。/.test(u.summary) && !/[「」]/.test(u.title));
      if (!bare) skip(where, 'かんたん応答：段階の無い制度の発表', 'データに、段階の無い制度の発表（ふだん外す発表を除く）が無い');
      else {
        await ask(`「${bare.title}」をわかりやすく説明して`);
        await idle();
        const a = await lastMsg().innerText();
        check(where, 'かんたん応答：段階の無い制度の発表には、段階を言わない（「いまの段階は」も空のかっこも無い）', a.includes(bare.summary || bare.title) && !a.includes('段階') && !/（）|「」/.test(a), a.slice(0, 200));
      }
      if (!cabinet.length) skip(where, 'かんたん応答：閣議で決めた制度の案件の段階', 'データに、閣議で決めた・了解した制度の案件（ふだん外す発表を除く）が無い');
      else {
        const said = [];
        for (const u of size.name === '1440' && scheme === 'light' ? cabinet : cabinet.slice(0, 1)) {
          await ask(`「${u.title}」をわかりやすく説明して`);
          await idle();
          const a = await lastMsg().innerText();
          const m = /いまの段階は「(.+?)」です。/.exec(a);
          said.push({ id: u.id, data: u.stage ? u.stage.label : null, said: m ? m[1] : null });
        }
        const wrong = said.filter(s => !s.said || s.said !== s.data || /^(検討|意見募集)/.test(s.said));
        check(where, `かんたん応答：閣議で決めた制度の案件の段階は、データの呼び名で、決める前の段階ではない（${said.length}件）`, wrong.length === 0, wrong);
      }
      await noOverflow('かんたん応答（動きの段階）');
    }
    connectChars = await checkConnect(false);
  }

  if (c.name === 'ai') {
    /* ---------- 2. にせのサーバー：サーバーのAIが答える形 ---------- */
    await fakeReset();
    await openDock();
    await page.waitForFunction(() => document.querySelector('.dock .ch-who')?.dataset.state === 'up', null, { timeout: 8000 }).catch(() => undefined);
    let w = await who();
    check(where, '開いたら、AIにつながるか確かめて「AIが回答」', w.tag === 'AIが回答' && w.state === 'up' && w.side === '' && healthCalls.length === 1, { w, healthCalls });
    check(where, '入力欄の下の1行：質問はAIの提供元にも送る。設定は送らない', w.line === UP_LINE && (await count('.dock .ch-foot-l a[href="#me"]')) === 1, w.line);
    const more = await footMore();
    check(where, '「くわしく」：サーバーとAIの提供元に送る、データだけから出典つきで答える、つながらないときはかんたん応答', more.includes('このサイトのサーバーとAIの提供元（Anthropic）') && more.includes('出典を付けます') && more.includes('かんたん応答') && more.includes('マイページの設定は送りません'), more);
    if (overlay) {
      await checkSuggestions();
      // 質問の例を1つ送ったので、読み込み直して、会話をはじめからにする
      await page.reload();
      await page.waitForSelector('section.view');
      await openDock();
      await page.waitForFunction(() => document.querySelector('.dock .ch-who')?.dataset.state === 'up', null, { timeout: 8000 }).catch(() => undefined);
      await fakeReset();
    }

    // 少しずつ表示される・調べている1行（文 → 道具 → 文）
    await ask(Q.mixed);
    await page.waitForSelector('.dock .send[aria-label="止める"]');
    const lens = new Set();
    let sawActivity = false;
    let shotTaken = false;
    for (let i = 0; i < 300; i++) {
      const busy = await count('.dock .send[aria-label="止める"]');
      const t = await inLast('.bub').evaluateAll(bs => bs.map(b => b.textContent).join(''));
      lens.add(t.length);
      if (await inLast('.ch-act').count()) {
        sawActivity = true;
        if (!shotTaken && t.length > 0) {
          await shot('chat-streaming');
          shotTaken = true;
        }
      }
      if (!busy) break;
      await page.waitForTimeout(40);
    }
    await idle();
    check(where, '答えが少しずつ表示される', lens.size >= 4, [...lens]);
    check(where, '調べている1行が出る', sawActivity, undefined);
    check(where, '調べている1行は、答え終わると消える', (await inLast('.ch-act').count()) === 0, undefined);
    // サーバーの show_flow の操作（社会保障の内訳）も、図の上で内訳を開いたときと同じアドレス
    check(where, '画面が動く（届いた操作）', (await hash()) === breakdownHash('social'), await hash());
    let by = await byMark();
    check(where, '答えのいちばん上に「AIの回答」', by && by.by === 'ai' && by.label === 'AIの回答' && by.fallback === '' && by.first, by);
    const srcs = await inLast('.ch-src a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
    check(where, '出典は外へのリンク（新しいタブ）', srcs.length === 2 && srcs.every(([h, t]) => h.startsWith('https://www.mof.go.jp/') && t === '_blank'), srcs);

    // 画面の操作は、1回の答えに1つまで（AIがいくつ頼んでも、サーバーが送るのは最初の1つ）。届いたら動き、ボタンで残る
    await ask(Q.actions);
    await idle();
    check(where, '届いた操作で、支出先の画面が開く', (await hash()) === `#payee/${PAYEE.id}`, await hash());
    await page.waitForSelector('#v-payee .pj-title', { timeout: 10000 }).catch(() => undefined);
    check(where, '支出先の画面に、その法人の名前', (await count('#v-payee .pj-title')) === 1 && (await text('#v-payee .pj-title')).includes(PAYEE.name), await page.locator('#v-payee .pj-title').allInnerTexts());
    const acts = await inLast('.ch-acts .act').allInnerTexts();
    check(where, 'AIが操作を3つ頼んでも、届くのは1つ。ボタンで残る', acts.length === 1 && acts[0].includes('この支出先を開く'), acts);
    let sent = await fakeRequests();
    let lastReq = sent[sent.length - 1];
    check(where, 'それまでのやりとりを添えて送る', lastReq.messages.length === 3 && lastReq.messages[0].text === Q.mixed && lastReq.messages[1].role === 'assistant' && lastReq.messages[2].text === Q.actions, lastReq.messages.map(m => m.role));
    check(where, '設定がないときは、設定を送らない', !('profile' in lastReq), Object.keys(lastReq));
    await shot('chat-answer');
    if (overlay) check(where, '押すところは 44px 以上（ボタン・出典のある答え）', (await smallTargets()).length === 0, await smallTargets());

    // 次の答えで、事業の画面を開く
    await ask(Q.actionProject);
    await idle();
    await page.waitForFunction(id => location.hash === '#project/' + id, PROJECT.id, { timeout: 5000 }).catch(() => undefined);
    await page.waitForSelector('#v-project .pj-title', { timeout: 10000 }).catch(() => undefined);
    check(where, '届いた操作で、事業の画面が開く。その事業の名前が出る', (await hash()) === `#project/${PROJECT.id}` && (await count('#v-project .pj-title')) === 1 && (await text('#v-project .pj-title')).includes(PROJECT.name), await hash());
    check(where, '事業を開くボタンが残る', (await inLast('.ch-acts .act').allInnerTexts()).join() === 'この事業を開く', await inLast('.ch-acts .act').allInnerTexts());

    // その次の答えで、さがす画面を開く
    await ask(Q.actionSearch);
    await idle();
    await page.waitForSelector('#v-search .sx-g', { timeout: 15000 }).catch(() => undefined);
    const marks = await page.locator('#v-search .sx-t mark').allInnerTexts();
    check(where, '届いた操作で、さがす画面が開く。そのことばの結果が出る', (await hash()) === `#search/${PAYEE.name}` && (await page.inputValue('#sxQ')) === PAYEE.name && (await count('#v-search .sx-g')) >= 1 && marks.some(m => PAYEE.name.includes(m)), { hash: await hash(), marks: marks.slice(0, 3) });
    const sa = await inLast('.ch-acts .act').allInnerTexts();
    check(where, 'さがすボタンが残る', sa.length === 1 && sa[0].includes(PAYEE.name), sa);

    // 前の答えのボタンでも、その画面へ戻れる
    await page.locator('.dock .msg.ai .ch-acts .act', { hasText: 'この支出先を開く' }).first().click();
    await page.waitForFunction(id => location.hash === '#payee/' + id, PAYEE.id, { timeout: 5000 }).catch(() => undefined);
    await page.waitForSelector('#v-payee .pj-title', { timeout: 10000 }).catch(() => undefined);
    check(where, '前の答えのボタンで、支出先の画面へ戻る', (await hash()) === `#payee/${PAYEE.id}` && (await text('#v-payee .pj-title')).includes(PAYEE.name), await hash());
    if (overlay) check(where, '狭い画面では、ボタンを押すと「AIに聞く」を閉じて画面を見せる', (await count('#shell.dock-open')) === 0, undefined);
    await openDock();
    check(where, '長い答えでも、入力欄が見えている', await composerVisible(), undefined);

    // 一覧の画面を開くだけの操作：事業と支出先の一覧が開く
    await ask(Q.view);
    await idle();
    await page.waitForSelector('#v-projects .pj-over .pj-figs', { timeout: 10000 }).catch(() => undefined);
    check(where, '事業の一覧が開く', (await hash()) === '#projects' && (await count('#v-projects .pj-over .pj-figs')) === 1 && (await text('#v-projects h1')) === '事業と支出先', await hash());
    check(where, '一覧を開くボタンが残る', (await inLast('.ch-acts .act').allInnerTexts()).join() === '事業と支出先を開く', await inLast('.ch-acts .act').allInnerTexts());

    // 画面を動かしてから控えた：画面は動いたまま、ボタンが残り、文は消える
    await ask(Q.refusalAfterAction);
    await idle();
    check(where, '控えるまえに届いた操作で、支出先の画面が開く', (await hash()) === `#payee/${PAYEE.id}` && (await text('#v-payee .pj-title')).includes(PAYEE.name), await hash());
    const ra = lastMsg();
    check(where, '控えても、画面を動かしたボタンは残る', (await ra.locator('.ch-acts .act').allInnerTexts()).join() === 'この支出先を開く', await ra.locator('.ch-acts .act').allInnerTexts());
    check(where, '控えたら、届いた文は消え、そのことを知らせる', (await ra.locator('.bub').count()) === 0 && (await ra.locator('.ch-note[data-kind="refusal"]').innerText()).includes('お答えできませんでした'), await ra.innerText());
    by = await byMark();
    check(where, '控えた答えにも、いちばん上に「AIの回答」', by && by.by === 'ai' && by.first, by);
    await shot('chat-refusal-action');

    // 答えを控えた：届いていた文が消える
    await ask(Q.refusal);
    await page.waitForFunction(q => [...document.querySelectorAll('.dock .msg.ai .bub')].some(b => b.textContent === q), '途中まで書いた答えです。', { timeout: 10000 }).catch(() => undefined);
    await idle();
    const refusal = lastMsg();
    check(where, '控えたら、届いた文は消える', (await refusal.locator('.bub').count()) === 0 && !(await refusal.innerText()).includes('途中まで書いた答えです。'), await refusal.innerText());
    check(where, '控えたら、そのことを知らせる', (await refusal.locator('.ch-note[data-kind="refusal"]').innerText()).includes('お答えできませんでした'), undefined);

    // 答えのなかった質問は、次の質問といっしょに送り直さない
    await ask(Q.text);
    await idle();
    sent = await fakeRequests();
    lastReq = sent[sent.length - 1];
    const roles = lastReq.messages.map(m => m.role);
    const qs = lastReq.messages.filter(m => m.role === 'user').map(m => m.text);
    check(
      where,
      '答えのなかった質問は、送り直さない（利用者の質問が2つ続かない）',
      !roles.some((r, i) => r === 'user' && roles[i + 1] === 'user') && !qs.includes(Q.refusal) && !qs.includes(Q.refusalAfterAction) && JSON.stringify(qs) === JSON.stringify([Q.mixed, Q.actions, Q.actionProject, Q.actionSearch, Q.view, Q.text]),
      { roles, qs }
    );

    // 途中で失敗：届いた分は残す
    await ask(Q.error);
    await idle();
    check(where, '途中で失敗しても、届いた分は残す', (await inLast('.bub').innerText()).startsWith('令和8年度') && (await inLast('.ch-note[data-kind="error"]').count()) === 1, undefined);

    // 使いすぎ：待ち時間（分。かんたん応答には切りかえない。AIにはつながっている）
    await ask('refusal:rate_limited');
    await idle();
    const busyNote = await inLast('.ch-note[data-kind="wait"]').innerText();
    check(where, '使いすぎ：約10分待つように言う（秒では言わない）', busyNote.includes('約10分待って') && !busyNote.includes('秒'), busyNote);
    w = await who();
    check(where, '使いすぎでも、見出しは「AIが回答」のまま', w.tag === 'AIが回答' && w.side === '', w);
    await ask('refusal:daily_limit');
    await idle();
    const daily = await inLast('.ch-note[data-kind="wait"]').innerText();
    check(where, 'きょうの上限：待ち時間を添える', daily.includes('（あと約') && daily.includes('時間）'), daily);
    check(where, '使いすぎのときは、かんたん応答で答えない', (await inLast('.bub').count()) === 0 && (await inLast('.ch-by').count()) === 0, undefined);

    // 止める
    await ask(Q.long);
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('.dock .msg.ai .bub')].pop();
      return b && b.textContent.length > 20;
    }, null, { timeout: 15000 });
    await page.click('.dock .send[aria-label="止める"]');
    await idle();
    const stopped = await inLast('.bub').innerText();
    check(where, '止めたら、そこまでの文を残す', stopped.length > 20 && stopped.length < 500, stopped.length);
    check(where, '止めたことを知らせる', (await inLast('.ch-note[data-kind="stopped"]').count()) === 1, undefined);

    // 長すぎる質問は送らない
    const before = (await fakeRequests()).length;
    await page.fill('#q', 'あ'.repeat(2001));
    check(where, '長すぎる質問：送る前に知らせる', (await text('.dock .ch-notice')).includes('2,000字まで'), await text('.dock .ch-notice'));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    check(where, '長すぎる質問：送らない・入力は残る', (await fakeRequests()).length === before && (await page.locator('#q').inputValue()).length === 2001, undefined);
    await page.fill('#q', '');

    // 設定を送るかどうか（はじめはオフ。AIが答えて、立場をえらんでいるときは、入力欄の上に切りかえを出す）
    check(where, '立場をえらぶまでは、入力欄の上に切りかえを出さない', (await count('#ch-pf')) === 0, undefined);
    if (await setPreset()) {
      check(where, '例でためしても、マイページの「設定の要約をAIに送る」はオフのまま', !(await page.locator('#pf-ai').isChecked()), undefined);
      await openDock();
      w = await who();
      const sw = await text('.dock label[for="ch-pf"]').catch(() => '');
      // 送る要約は、切らずに全部読める（スマホの幅でも。長ければ折り返す）
      const one = await page
        .locator('.dock .ai-sw-c .ai-sw-what')
        .evaluate(e => {
          const cs = getComputedStyle(e);
          const r = e.getBoundingClientRect();
          return { h: r.height, cut: e.scrollWidth > e.clientWidth + 1 || cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap', text: e.textContent };
        })
        .catch(() => null);
      check(
        where,
        'はじめはオフ：1行は設定を送らないと言い、入力欄の上に切りかえ（オフ）と、オンにすると送る要約を、切らずに全部出す',
        w.line === UP_LINE &&
          (await count('#ch-pf')) === 1 &&
          !(await page.locator('#ch-pf').isChecked()) &&
          sw.startsWith('設定の要約をAIに送る') &&
          !!one &&
          /^オンにすると送る要約：「立場：[^」]+」$/.test(one.text) &&
          sw.endsWith(one.text) &&
          !one.cut &&
          one.h > 0,
        { line: w.line, sw, one }
      );
      if (overlay) check(where, '押すところは 44px 以上（切りかえ）', (await smallTargets()).length === 0, await smallTargets());
      await shot('chat-profile-off');
      await ask(Q.text);
      await idle();
      const offPf = (await fakeRequests()).pop();
      check(where, 'はじめはオフ：設定の要約を送らない', !('profile' in offPf) && !JSON.stringify(offPf).includes('立場'), Object.keys(offPf));
      await page.locator('#ch-pf').check();
      w = await who();
      check(where, '入力欄の上でオンにすると、入力欄の下の1行：設定の要約も送ると言う', w.line === UP_PROFILE_LINE && (await count('.dock .ch-foot-l a[href="#me"]')) === 1 && /送る要約：「立場：/.test(await text('.dock label[for="ch-pf"]')), w.line);
      const morePf = await footMore();
      check(
        where,
        '「くわしく」：入力欄の上の切りかえで切れること、オフでもかんたん応答と合う制度の判定には使うこと',
        morePf.includes('入力欄の上の「設定の要約をAIに送る」を切ります') && morePf.includes('オフでも、かんたん応答と、合う制度の判定には、このブラウザーの中で設定を使います。そのときは、どこにも送りません。'),
        morePf
      );
      await ask(Q.text);
      await idle();
      const withPf = (await fakeRequests()).pop();
      check(where, '設定を使う：要約を送る', typeof withPf.profile === 'string' && withPf.profile.startsWith('立場：'), withPf.profile);
      await shot('chat-profile-on');
      if (overlay) await closeDock();
      await go('me');
      check(where, 'マイページの切りかえも、同じ設定（オン）', await page.locator('#pf-ai').isChecked(), undefined);
      await page.uncheck('#pf-ai');
      await openDock();
      check(where, '入力欄の下の1行：設定は送らないと言う', (await who()).line === UP_LINE, (await who()).line);
      check(where, '入力欄の上の切りかえも、オフ', !(await page.locator('#ch-pf').isChecked()), undefined);
      await ask(Q.text);
      await idle();
      const noPf = (await fakeRequests()).pop();
      check(where, '設定を使わない：何も送らない', !('profile' in noPf) && !JSON.stringify(noPf).includes('立場'), Object.keys(noPf));
    } else {
      check(where, '例でためすのボタンで設定を入れられる', false, undefined);
    }
    await noOverflow('サーバーのAI');

    // サーバーに届かない（通信を止めてまねる）：開いた時点で「AIにつながりません」。かんたん応答が代わりに答える
    cutOff = true;
    const calls = chatCalls.length;
    await page.reload();
    await page.waitForSelector('section.view');
    await openDock();
    await page.waitForSelector('.dock .ch-state', { timeout: 10000 }).catch(() => undefined);
    w = await who();
    check(where, '届かない：質問する前から、札は「かんたん応答」、横に「AIにつながりません」', w.tag === 'かんたん応答' && w.state === 'down' && w.side === 'AIにつながりません' && chatCalls.length === calls, w);
    check(where, '届かない：1行は「決まった規則で答えます」（AIの提供元に送るとは言わない）', w.line === DOWN_LINE && (await count('.dock .ch-foot-l a')) === 0, w.line);
    await ask('防衛費は何に使われているの？');
    await idle();
    by = await byMark();
    check(where, '届かない：答えのいちばん上に「かんたん応答」と、代わりに答えたこと', by && by.by === 'local' && by.label === 'かんたん応答' && by.fallback === FALLBACK_NOTE && by.first, by);
    check(where, '届かない：かんたん応答の答え', (await inLast('.bub').innerText()).includes('防衛関係費は9.0兆円'), undefined);
    await shot('chat-unreachable');
    // 届くようになれば、AIが答え、札も戻る
    cutOff = false;
    await ask(Q.text);
    await idle();
    w = await who();
    by = await byMark();
    check(where, '届くようになれば「AIが回答」に戻る', w.tag === 'AIが回答' && w.side === '' && by && by.by === 'ai', { w, by });
    await noOverflow('届かない → 戻った');
    connectChars = await checkConnect(true);
  }

  if (c.name === 'nokey') {
    /* ---------- 3. 本物のサーバー（AIの鍵なし）：かんたん応答に切りかえる ---------- */
    const preset = await setPreset();
    // 送ってよいことにしても、AIにつながらないあいだは送らないことを確かめる
    await page.locator('#pf-ai').check();
    await go('home');
    await openDock();
    await page.waitForSelector('.dock .ch-state', { timeout: 10000 }).catch(() => undefined);
    let w = await who();
    check(where, '鍵がない：質問する前から、札は「かんたん応答」、横に「AIにつながりません」', w.tag === 'かんたん応答' && w.state === 'down' && w.side === 'AIにつながりません' && chatCalls.length === 0 && healthCalls.length >= 1, { w, chatCalls, healthCalls });
    check(where, '鍵がない：1行は「決まった規則で答えます」（AIの提供元に送るとは言わない）', w.line === DOWN_LINE, w.line);
    check(where, '鍵がない：AIが答えないので、入力欄の上に切りかえを出さない', (await count('#ch-pf')) === 0, undefined);
    const more = await footMore();
    check(where, '鍵がない：「くわしく」で、AIの提供元には届かないこと、設定は送らないこと', more.includes('AIの提供元には届かず') && more.includes('設定は、つながらないあいだは送りません'), more);
    if (overlay) check(where, '押すところは 44px 以上（AIにつながらないとき）', (await smallTargets()).length === 0, await smallTargets());
    const res = page.waitForResponse(r => r.url().endsWith('/api/chat') && r.request().method() === 'POST', { timeout: 15000 });
    await ask('防衛費は何に使われているの？');
    const r = await res;
    const body = r.request().postDataJSON();
    check(where, '本物のサーバーは 503 not_configured で断る', r.status() === 503 && (await r.json()).error.code === 'not_configured', r.status());
    check(where, 'AIにつながらないあいだは、設定の要約を送らない', preset && !('profile' in body) && !JSON.stringify(body).includes('立場'), { preset, keys: Object.keys(body) });
    await idle();
    const ans = lastMsg();
    check(where, 'かんたん応答が答える', (await ans.locator('.bub').innerText()).includes('防衛関係費は9.0兆円'), undefined);
    const by = await byMark();
    check(where, '答えのいちばん上に「かんたん応答」と、代わりに答えたこと', by && by.by === 'local' && by.label === 'かんたん応答' && by.fallback === FALLBACK_NOTE && by.first, by);
    check(where, '答えの下に、同じ知らせをくり返さない', (await ans.locator('.ch-note').count()) === 0, undefined);
    w = await who();
    check(where, '答えたあとも、札は「かんたん応答」、横に「AIにつながりません」', w.tag === 'かんたん応答' && w.side === 'AIにつながりません' && w.line === DOWN_LINE, w);
    check(where, 'かんたん応答の答えでも、画面が動く', (await hash()) === breakdownHash('defense'), await hash());
    await noOverflow('かんたん応答に切りかえ');
    await shot('chat-fallback');
    if (overlay) await closeDock();
    await go('connect');
    check(where, 'AIとつなぐ：公開していないと言う', (await count('#v-connect .cn-none')) === 1, undefined);
    await noOverflow('AIとつなぐ');
  }

  check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
  await context.close();
  return { where, errors: errors.length, expected, sent: chatCalls.length, health: healthCalls.length, connectChars };
}

run()
  .catch(e => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const ch of children) {
      try {
        ch.kill('SIGTERM');
      } catch {
        // もう止まっている
      }
    }
    // それでも何かが残って終わらないときは、少し待ってから終える（CI で時間切れまで待たないように）
    setTimeout(() => process.exit(process.exitCode ?? 0), 10000).unref();
  });
