/**
 * 「AIに聞く」と「AIとつなぐ」を、3つの作り方の画面で、実際のブラウザーで確かめる（Playwright）。
 *
 *   1. local（VITE_YUKUE_API を入れない）：かんたん応答が答え、AIではないと名乗る。どこにも送らない。
 *      動きの段階は、データに段階があるときだけ言う（段階の無い制度の発表には言わない。閣議で決めた案件は、データの呼び名）。
 *      手続きのことばだけ（「見直しが決まったら教えて」）は、案件を決めずに、そのことばで待ち受ける
 *   2. ai（にせのサーバー scripts/fake-chat-server.cjs を使う。本物のサーバーのコードから記録した答えを、そのままの SSE で少しずつ返す）：
 *      見出しの札は「AIが回答」、答えのいちばん上に「AIの回答」。少しずつ表示される、調べている1行が出て消える、
 *      画面を動かす操作（支出先・事業・さがす・事業の一覧。1回の答えに1つまで）で、本物の画面がその名前やことばの結果を出す、
 *      前の答えのボタンでも、その画面へ戻れる、
 *      答えを控えたら文が消える（画面を動かしたあとならボタンは残る）、答えのなかった質問は次に送り直さない、
 *      使いすぎなら待ち時間（分）、止めるボタン、長すぎる質問は送らない、設定を送るかどうか。
 *      サーバーに届かないとき（通信を止めてまねる）は、質問する前から「AIにつながりません」、答えには「かんたん応答」と、代わりに答えたことを出す。
 *      届くようになれば「AIが回答」に戻る。「AIとつなぐ」は、公開の場所（VITE_YUKUE_MCP_URL）を入れた形
 *   3. nokey（本物のサーバー yukue/server を、AIの鍵なしで起動）：開いた時点で「AIにつながりません」。質問は 503 で断られ、
 *      かんたん応答が答え、そのことを答えのいちばん上に出す。設定の要約は送らない。
 *      かんたん応答が大きなデータを待つあいだは、ここでも、何を待っているかを1行で言う
 * どれも 1440px と 390px、ライトとダークで、コンソールのエラーがなく、横にはみ出さないこと。390px では、押すところが 44px 以上、
 * 質問の例は横に流れる1列で、キーボードで移ると全部見える。質問の例を Enter で押すと、フォーカスは「AIに聞く」の中（入力欄）に移る（1440px でも）。
 * 「AIとつなぐ」の最初の画面の、文の字数も出す。
 * 390px（本文にかぶさって開く）では、「AIに聞く」は対話の窓：role=dialog・aria-modal、うしろ（ヘッダー・本文・下のタブ）は触れない（inert）、
 * Tab・Shift+Tab は窓の中をめぐる、Esc で閉じて開いたボタンへフォーカスを戻す。1440px（横に並べて開く）では窓にしない。
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、はみ出しをもう一度見る（サーバーなしの画面：答えを1つ出した「AIに聞く」と「AIとつなぐ」）。
 * 会話の欄が止まる所（長い答えは、質問と最初の行から見せる。答えが伸びても、読む人が動かしても）と、閉じたあとのフォーカスは、
 * 320px・390px・1440px で、サーバーなしの画面と、答えを1切れずつ手で渡す画面で見る（placePass）。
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
 *   YUKUE_CHAT_ONLY=local,ai,nokey …… 確かめる作り方をしぼる（直すあいだだけ）。place なら、会話の欄の位置と、閉じたあとのフォーカスだけ
 * Playwright はこのパッケージの依存には入れていない（browser-check.cjs と同じ）。
 */
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const faces = require('./lib/faces.cjs');
const cases = require('./lib/cases.cjs');
const { pinFrom } = require('./lib/pin.cjs');
const { STEP } = require('./lib/steps.cjs');
const { setField } = require('./lib/settings.cjs');
const { SITE_NAME, progRules, stopOf } = require('./lib/kit.cjs');
const { openAllRows, readRows, sectionCounts, FIT, LV_WORD } = require('./checks/shared/programs.cjs');
// 日付と年度の書き方の決まり（docs/dates.md）を、画面の関数とは別に書いたもの
const forms = require('./date-forms.cjs');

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
/** ホームの聞く欄の下の1行（AIにつながり、設定を送らないとき。設定のことは、送るときだけ言う） */
const HOME_UP_LINE = '質問は、AIの提供元にも送ります。';
const FALLBACK_NOTE = 'AIにつながらないため、代わりに答えました。';
/** 答え（の操作）が届いたとき、ほかの画面にいたので画面を動かさなかった答えの知らせ（texts.ts の NOTE.stayed） */
const STAYED_NOTE = 'ほかの画面をご覧になっていたので、画面は動かしていません。下のボタンで開けます。';
const PAYEE = { id: '7010005013337', name: '全国健康保険協会' };
/**
 * 答えの操作で使いみちを開いたときのアドレス。サーバーの show_flow も、かんたん応答も { kind: 'flow', id: 使いみち, drill: true } を送り、
 * 画面は、その使いみちのページ（#flow/<使いみち>。内訳の図もそこにある）を開く
 */
const useHash = id => '#flow/' + id;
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
  if (!fs.existsSync(path.join(WEB, 'public/data/budget/current.json'))) {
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
  // どちらも、待ち受けを始めたときに場所を書く（にせのサーバー：…／〈サイトの名前〉のサーバーを起動しました：…）
  await waitOwn(fake, new RegExp(`にせのサーバー：http://127\\.0\\.0\\.1:${P0}[^0-9]`), FAKE + '/__requests', 'にせのサーバー');
  await waitOwn(real, new RegExp(`${SITE_NAME}のサーバーを起動しました：http://127\\.0\\.0\\.1:${P0 + 1}(?![0-9])`), REAL + '/healthz', '本物のサーバー');
  const health = await (await fetch(REAL + '/healthz')).json();
  if (health.chat !== false) throw new Error('本物のサーバーにAIの鍵が入っています（この確かめは鍵なしで行います）');
}

const HOUR_MS = 3600 * 1000;
/** 画面に出すデータ（public/data）のファイル。無ければ null */
const dataJson = p => {
  try {
    return JSON.parse(fs.readFileSync(path.join(WEB, 'public/data', p), 'utf8'));
  } catch {
    return null;
  }
};
/** 確かめの「いま」（ミリ秒。lib/pin.cjs）。どのブラウザーの文脈の時計もここから始める。run のはじめに決める。データに日時が無ければ、実際の時計 */
let NOW = Date.now();

const fakeRequests = async () => (await fetch(FAKE + '/__requests')).json();
const fakeReset = () => fetch(FAKE + '/__reset', { method: 'POST' });

async function run() {
  const t0 = Date.now();
  await setup();
  const tReady = Date.now();
  const browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  const F = await faces.prepare(browser, { bases: CONFIGS.map(c => site(c.name) + '/'), check });
  // どの文脈も、時計をデータの日時から始める（時間は、そこから実際の速さで進む）。書体の準備より後に置く（browser-check.cjs と同じ）
  const pinned = await pinFrom(dataJson);
  if (pinned != null) {
    NOW = pinned;
    console.log(`画面の時計は、データの日時に合わせます：${new Date(pinned).toISOString()}`);
    const plainContext = browser.newContext.bind(browser);
    browser.newContext = async (...args) => {
      const ctx = await plainContext(...args);
      await ctx.clock.install({ time: pinned });
      return ctx;
    };
  } else console.log('！！ データに日時が無いので、画面の時計は実際の時計のままです');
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
    await placePass(browser, only);
  } finally {
    await browser.close();
  }
  F.report();
  cases.report();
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
    await page.click(width < STEP.words ? '.tabbar button:has-text("AIに聞く")' : '.hdr .btn-ai');
    await page.waitForSelector('#shell.dock-open');
    await page.fill('#q', '防衛費は何に使われているの？');
    await page.press('#q', 'Enter');
    await page.waitForSelector('.dock .msg.ai');
    await page.waitForSelector('.dock .send[aria-label="送信"]', { timeout: 20000 });
    await sweep('かんたん応答');
    if (width < STEP.dock) {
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

/**
 * 「AIに聞く」の会話の欄が止まる所と、閉じたあとのフォーカス（src/components/dockScroll.ts・Dock.tsx）。
 *   ・やりとり（質問と答えの全部）が欄に入るあいだは終わり、入らなければ質問の吹き出しを上の端に。貼り付けた長い質問なら、答えの最初の行
 *   ・答えが伸びても・ボタンや出典や知らせがあとから付いても・欄の高さが変わっても、動かない。読む人が動かしたら、次の質問まで、そこ
 *   ・答えの下のボタンを押しただけでは、動かしたことにしない（届いている途中で押しても、同じ決まり）。押した結果が1行で出るボタン
 *     （読み直し・ファイルに保存）なら、その1行が見えるところまでだけ動く
 *   ・閉じて開いても、同じ決まり。下に続きがあるときは、欄の下の線が濃い
 *   ・閉じたら、どの幅でも、フォーカスは開いた所へ。マウスで閉じて、フォーカスが本文にあったなら、そのまま。どれでもページは動かない
 * サーバーのAIの答えは、確かめる側が1切れずつ渡す（ページの fetch を差しかえ、/api/chat だけを、手で流す本文で答える。読み方は本物の画面のまま）。
 * 1切れごとに、画面に出たのを見て、描き終わってから（painted）測るので、答えの速さにも待ち時間にも左右されない
 */
const PLACE_SIZES = [
  { width: 320, height: 568, scheme: 'dark' },
  { width: 390, height: 844, scheme: 'light' },
  { width: 1440, height: 900, scheme: 'light' }
];
/** 欄の5分の2をこえる、貼り付けた長い質問（どの幅でも） */
const PASTED = '次の文について教えてください。\n' + '国の当初予算の、社会保障・地方交付税・国債の費用・防衛・公共事業・教育と科学に、それぞれどれだけのお金が使われることになっているのかを知りたいです。'.repeat(6) + '\n防衛費は何に使われているの？';

async function placePass(browser, only) {
  for (const size of PLACE_SIZES)
    for (const name of ['local', 'ai'].filter(n => !only.length || only.includes('place') || only.includes(n))) {
      const where = `会話の欄の位置/${name}/${size.width}/${size.scheme}`;
      console.log(`\n== ${where} ==`);
      await placeOne(browser, name, size, where);
    }
}

async function placeOne(browser, name, size, where) {
  const BASE = site(name) + '/';
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: size.scheme, deviceScaleFactor: 1, locale: 'ja-JP' });
  const blocked = new Set();
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(BASE) || url.startsWith(FAKE + '/')) return route.continue();
    blocked.add(url);
    return route.abort();
  });
  await context.addInitScript(() => {
    const plain = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = String(input && input.url ? input.url : input);
      if (!url.endsWith('/api/chat')) return plain(input, init);
      const enc = new TextEncoder();
      let out;
      const body = new ReadableStream({ start: c => (out = c) });
      window.__push = ev => out.enqueue(enc.encode(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`));
      window.__end = () => out.close();
      return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }));
    };
    // 画面が本当に1回描かれるまで（配置が決まり、大きさの見張りが呼ばれるところまで）。確かめの時計（run の clock.install）は
    // requestAnimationFrame も、描くことと関わりのないにせものにかえるので使わない。大きさの見張り（ResizeObserver）はかえられない。
    // 見張りは作られた順に呼ばれるので、これが呼ばれたときには、画面の見張り（Dock.tsx）は、もう欄を置き直している
    window.__frame = () =>
      new Promise(r => {
        const ro = new ResizeObserver(() => {
          ro.disconnect();
          r();
        });
        ro.observe(document.documentElement);
      });
    // フォーカスを移す呼び出しが、ページを動かした量。横に並べて開いているときは、閉じると本文の幅が変わり、読んでいた所が同じ高さに
    // 残るように、位置の数だけが変わる。位置の数をくらべずに、フォーカスで動いた分だけを見る
    window.__byFocus = 0;
    const plainFocus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (...a) {
      const y = scrollY;
      plainFocus.apply(this, a);
      window.__byFocus += Math.abs(scrollY - y);
    };
    // うしろのページが動いているところか（なめらかに動いているあいだ）
    window.__moving = false;
    document.addEventListener('scroll', () => (window.__moving = true));
    document.addEventListener('scrollend', () => (window.__moving = false));
    // スマホで画面のキーボードが開くと、見えている範囲（visualViewport）が下へずれる。この機械のブラウザーではキーボードが出ないので、ずれをまねる
    window.__vvTop = 0;
    Object.defineProperty(window.visualViewport, 'offsetTop', { get: () => window.__vvTop });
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
  const shot = async label => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `place-${name}-${label}-${size.width}-${size.scheme}.png`) });
  };
  const wide = size.width >= STEP.dock;
  const opener = size.width < STEP.words ? '.tabbar button' : '.hdr .btn-ai';
  const isOpen = () => page.locator('#shell.dock-open').count();
  const open = async () => {
    if (await isOpen()) return;
    await page.click(opener);
    await page.waitForSelector('#shell.dock-open');
  };
  const close = async () => {
    await page.click('.dock .dock-h .icon-btn');
    await page.waitForSelector('#shell:not(.dock-open)');
  };
  const idle = () => page.waitForSelector('.dock .send[aria-label="送信"]', { timeout: 20000 });
  /** 画面が2回描かれるまで（欄や答えの高さが変わったあと、欄を置き直すのは描くときなので。2回目で、置き直した位置が描かれる） */
  const painted = () =>
    page.evaluate(async () => {
      await window.__frame();
      await window.__frame();
    });
  /** うしろのページの動きが止まるまで：動き終わっていて（scrollend）、続けて5回描いても同じ位置 */
  const still = () =>
    page.evaluate(async () => {
      let last = NaN;
      for (let same = 0, n = 0; same < 5; n++) {
        if (n > 3000) throw new Error('うしろのページの動きが止まらない');
        await window.__frame();
        same = scrollY === last && !window.__moving ? same + 1 : 0;
        last = scrollY;
      }
    });
  /** 欄の中の、いちばん新しいやりとり。どれも欄の上の端からの高さ */
  const look = () =>
    page.evaluate(() => {
      const box = document.querySelector('.dock .msgs');
      const r = box.getBoundingClientRect();
      const top = r.top + box.clientTop;
      const ask = [...box.querySelectorAll('.msg.user')].pop();
      const ans = ask.nextElementSibling;
      const text = ans.querySelector('.bub') || ans;
      const line = parseFloat(getComputedStyle(text).lineHeight) || 20;
      const gap = parseFloat(getComputedStyle(box).paddingTop);
      const at = el => el.getBoundingClientRect().top - top;
      const need = gap + (ans.getBoundingClientRect().bottom - ask.getBoundingClientRect().top) + parseFloat(getComputedStyle(box).paddingBottom);
      return {
        view: box.clientHeight,
        top: Math.round(box.scrollTop),
        below: Math.round(box.scrollHeight - box.clientHeight - box.scrollTop),
        gap,
        ask: Math.round(at(ask)),
        askEnd: Math.round(ask.getBoundingClientRect().bottom - top),
        text: Math.round(at(text)),
        firstLine: at(text) >= -1 && at(text) + line <= box.clientHeight + 1,
        fits: need <= box.clientHeight,
        // 下の線が、ふだんの線（閉じたときの色：.sugg などの線と同じ --rule-2）より濃いか
        more: getComputedStyle(box).borderBottomColor !== getComputedStyle(document.querySelector('.dock .ctx')).borderBottomColor
      };
    });
  /** 決まりの位置か：入るなら終わりと質問が見え、入らないなら質問の吹き出しが上の端。どちらでも、答えの最初の行が見えている */
  const atRule = g => g.firstLine && (g.fits ? g.below <= 1 && g.ask >= 0 : Math.abs(g.ask - g.gap) <= 2);
  /** 下の線が濃いのは、下に続きがあるときだけ（下の余白だけが隠れているときは、濃くしない） */
  const moreOk = g => g.more === g.below > g.gap + 1 || Math.abs(g.below - g.gap) <= 1;
  const ask = async q => {
    const n = await page.locator('.dock .msg.user').count();
    await page.fill('#q', q);
    await page.press('#q', 'Enter');
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.user').length > k, n);
  };
  /** 欄の中で、マウスのホイールを回す。位置が変わって、動き終わる（scrollend）まで待って、止まった位置を返す（変わらなければ null） */
  const wheel = async dy => {
    const box = await page.locator('.dock .msgs').boundingBox();
    // 前の動きの終わりの知らせが残っていれば、先に済ませる
    await painted();
    const from = await page.evaluate(() => {
      const el = document.querySelector('.dock .msgs');
      window.__ended = false;
      el.addEventListener('scrollend', () => (window.__ended = true), { once: true });
      return el.scrollTop;
    });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, dy);
    const moved = await page
      .waitForFunction(y => window.__ended && Math.abs(document.querySelector('.dock .msgs').scrollTop - y) >= 0.9, from, { timeout: 10000 })
      .then(() => true, () => false);
    if (!moved) return null;
    await painted();
    return topNow();
  };
  const topNow = () => page.evaluate(() => Math.round(document.querySelector('.dock .msgs').scrollTop));
  const near = (a, b) => a != null && b != null && Math.abs(a - b) <= 2;

  await page.goto(BASE + '#home');
  await page.waitForSelector('section.view[data-view="home"]');
  await open();

  if (name === 'local') {
    /* ---------- かんたん応答：短い答え・長い答え・貼り付けた長い質問 ---------- */
    const seen = [];
    for (const q of ['の', '予算は成立した？', '防衛予算は成立した？', '成立した法律は？', '防衛費は何に使われているの？', '子育て世帯が使える制度は？']) {
      await ask(q);
      await idle();
      const g = await look();
      seen.push(g.fits);
      check(where, `「${q}」：答えの最初の行が見えている。${g.fits ? '全部入るので、終わりまで見せる' : '入りきらないので、質問の吹き出しが欄の上の端'}`, atRule(g), g);
      check(where, `「${q}」：下に続きがあるときだけ、欄の下の線が濃い`, moreOk(g), g);
      await shot(`q${seen.length}`);
    }
    // 320px と 390px では、欄に入る答えも、入らない答えもある（どちらの決まりも見た）
    check(where, '欄に入る答えと、入りきらない答えの、どちらも確かめた', wide ? seen.some(Boolean) : seen.some(Boolean) && seen.some(x => !x), seen);
    await ask(PASTED);
    await idle();
    let g = await look();
    check(
      where,
      '欄の5分の2をこえる長い質問：答えの最初の行が、欄の上のほうに見えている。その上に、質問の終わりが少し残る',
      g.firstLine && g.askEnd > 8 && (g.fits ? g.below <= 1 : g.below <= 1 || (g.text <= g.view * 0.45 && g.askEnd <= 60)),
      g
    );
    await shot('pasted');

    /* ---------- 閉じて、開く：動かしていなければ同じ決まり、動かしていればその所 ---------- */
    await ask('防衛費は何に使われているの？');
    await idle();
    await close();
    await open();
    await painted();
    g = await look();
    check(where, '閉じて開いても、いちばん新しいやりとりが同じ決まりの位置', atRule(g), g);
    const read = await wheel(-140);
    await close();
    await open();
    await painted();
    check(where, '読む人が上へ動かしてから、閉じて開くと、その所にもどる', near(await topNow(), read), { read, now: await topNow() });
    await ask('予算は成立した？');
    await idle();
    g = await look();
    check(where, '読む人がどこを読んでいても、新しい質問を送れば、そのやりとりを見せる', atRule(g), g);
    await focusBack();
    await results();
  } else {
    /* ---------- サーバーのAI：答えが少しずつ伸びる ---------- */
    const push = ev => page.evaluate(e => window.__push(e), ev);
    let said = '';
    /** 1切れ渡して、画面に出るまで待つ */
    const say = async t => {
      said += t;
      await push({ type: 'text', text: t });
      await page.waitForFunction(s => {
        const b = [...document.querySelectorAll('.dock .msg.ai .bub:not(.thinking)')].pop();
        return !!b && b.textContent === s;
      }, said);
    };
    const begin = async q => {
      said = '';
      await ask(q);
      await page.waitForFunction(() => typeof window.__push === 'function' && !!document.querySelector('.dock .msgs[aria-busy="true"]'));
    };
    const finish = async (sources, stop = 'end', message) => {
      await push({ type: 'sources', sources });
      await push({ type: 'done', stop, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, turns: 1 }, ...(message ? { message } : {}) });
      await page.evaluate(() => {
        try {
          window.__end();
        } catch {
          // 画面が、終わり（done）を読んで、先に閉じていた
        }
        window.__push = undefined;
      });
      await idle();
      await painted();
    };
    const LINE = i => `${i}行目：欄に入りきらない長さの答えが、少しずつ届くところです。\n`;
    // 出典は、データの出典のページ（財務省の予算のページ）をかりる
    const SRC = Array.from({ length: 6 }, (_, i) => ({ name: `財務省の予算のページ（${i + 1}）`, url: `https://www.mof.go.jp/policy/budget/?n=${i + 1}` }));

    await begin('短い答えの質問');
    await say('短い答えです。');
    await finish([]);
    let g = await look();
    check(where, '短い答え：終わりまで見えていて、質問も見えている', g.fits && atRule(g), g);
    await page.fill('#q', '次の質問\nを\n何行も\n書きはじめた\nところ');
    await painted();
    const beside = await look();
    check(where, '短い答えのあとに入力欄が伸びても（欄が低くなっても）、答えの終わりまで見えている', beside.view < g.view - 20 && beside.fits && atRule(beside), { was: g, beside });
    await page.fill('#q', '');
    await painted();

    await begin('長い答えの質問');
    await page.evaluate(() => ([...document.querySelectorAll('.dock .msg.ai')].pop().__same = 1));
    let off = null;
    let start = null;
    let steps = 0;
    for (let i = 1; i <= 34; i++) {
      await say(LINE(i));
      g = await look();
      if (!g.fits) {
        steps++;
        if (start === null) start = g.top;
        else if (!near(g.top, start) && !off) off = { i, start, g };
      }
      if (!atRule(g) && !off) off = { i, g };
    }
    check(where, '答えが1行ずつ伸びるあいだ：入るうちは終わり、入りきらなくなったら質問の吹き出しが上の端に止まり、そこから動かない', off === null && steps >= 3, off || { steps });
    await shot('grow');
    g = await look();
    check(where, '下に続きがあるので、欄の下の線が濃い', g.more && g.below > 40, g);
    // 入力欄に次の質問を書きはじめる（欄が低くなる）・消す（もどる）・画面が低くなる・もどる
    await page.fill('#q', '次の質問\nを\n何行も\n書きはじめた\nところ');
    await painted();
    const shorter = await look();
    check(where, '答えが届いているあいだに入力欄が伸びても（欄が低くなっても）、止まった所のまま', shorter.view < g.view - 20 && near(shorter.top, start), { was: g, shorter });
    await page.fill('#q', '');
    await painted();
    await page.setViewportSize({ width: size.width, height: size.height - 160 });
    await painted();
    const low = await look();
    await page.setViewportSize({ width: size.width, height: size.height });
    await painted();
    check(where, '画面が低くなって、もどっても、止まった所のまま', low.view < g.view && near(low.top, start) && near(await topNow(), start), { low, now: await topNow(), start });
    // 画面のキーボードで、見えている範囲が下へずれる（欄の上のほうが見えない）：質問は、見えている所の上の端に。もどれば、もとの所
    const slid = await page.evaluate(() => {
      const r = document.querySelector('.dock .msgs').getBoundingClientRect();
      window.__vvTop = Math.round(r.top + 120);
      window.visualViewport.dispatchEvent(new Event('scroll'));
      return window.__vvTop - r.top;
    });
    await painted();
    const slidAt = await look();
    await page.evaluate(() => {
      window.__vvTop = 0;
      window.visualViewport.dispatchEvent(new Event('scroll'));
    });
    await painted();
    check(where, '画面のキーボードで見えている範囲が下へずれると、質問は見えている所の上の端に。もどると、もとの所', near(slidAt.ask, slidAt.gap + slid) && near(await topNow(), start), { slid, slidAt, now: await topNow(), start });
    await push({ type: 'action', label: 'お金の流れ › 防衛 を表示', action: { kind: 'flow', id: 'defense', drill: true } });
    await page.waitForFunction(() => !!([...document.querySelectorAll('.dock .msg.ai')].pop().querySelector('.ch-acts .act')));
    await finish(SRC, 'limit', '答えが長くなりすぎたため、途中で止まりました。質問をしぼって、もう一度お試しください。');
    g = await look();
    const parts = await page.evaluate(() => {
      const m = [...document.querySelectorAll('.dock .msg.ai')].pop();
      return { same: m.__same === 1, acts: m.querySelectorAll('.ch-acts .act').length, chips: m.querySelectorAll('.ch-chip').length, note: !!m.querySelector('.ch-note'), sugg: !!document.querySelector('.dock .sugg'), at: document.activeElement && document.activeElement.id };
    });
    check(where, 'ボタン・出典・知らせがあとから付き、質問の例の列がもどっても、止まった所のまま。答えの要素は作り直さず、フォーカスも入力欄のまま', near(g.top, start) && parts.same && parts.acts === 1 && parts.chips === 3 && parts.note && parts.at === 'q', { start, g, parts });
    // 届いた操作でうしろの画面がなめらかに動いているあいだに撮ると、欄がずれて写るので、止まってから
    await still();
    await shot('grown');

    // 「ほか3件」を押す：押したボタンの所は動かない
    const more = page.locator('.dock .msg.ai').last().locator('.ch-more');
    await more.scrollIntoViewIfNeeded();
    await painted();
    const y0 = (await more.boundingBox()).y;
    const t0 = await topNow();
    await more.click();
    await page.waitForFunction(() => [...document.querySelectorAll('.dock .msg.ai')].pop().querySelectorAll('.ch-chip').length === 6);
    await painted();
    check(where, '「ほか3件」を押して出典が増えても、欄は動かない（押したものが、押した所に残る）', near(await topNow(), t0) && y0 > 0, { t0, now: await topNow() });

    // 読む人が動かす：答えが届いているあいだに、下へも、上へも。次の質問まで、そこ
    await begin('読んでいるあいだに伸びる答えの質問');
    for (let i = 1; i <= 40; i++) await say(LINE(i));
    const down = await wheel(180);
    for (let i = 41; i <= 46; i++) await say(LINE(i));
    check(where, '答えが届いているあいだに読む人が下へ動かすと、答えが伸びても、そこのまま（終わりへ流されない・始まりへもどされない）', down != null && near(await topNow(), down), { down, now: await topNow() });
    const up = await wheel(-420);
    for (let i = 47; i <= 52; i++) await say(LINE(i));
    check(where, '答えが届いているあいだに読む人が上へ動かすと、答えが伸びても、そこのまま', up != null && up < down && near(await topNow(), up), { up, now: await topNow() });
    // 上にある前の答えの高さが変わっても（読み直しの1行が付くなど）、見ている行は動かない
    const line = await page.evaluate(async () => {
      const box = document.querySelector('.dock .msgs');
      const r = box.getBoundingClientRect();
      const now = [...box.querySelectorAll('.msg')].filter(m => m.getBoundingClientRect().bottom > r.top + 1)[0];
      const y = now.getBoundingClientRect().top;
      const first = box.firstElementChild;
      first.style.minHeight = first.getBoundingClientRect().height + 90 + 'px';
      await window.__frame();
      await window.__frame();
      const y2 = now.getBoundingClientRect().top;
      first.style.minHeight = '';
      await window.__frame();
      await window.__frame();
      return { above: now !== first, grown: Math.round(y2 - y), back: Math.round(now.getBoundingClientRect().top - y) };
    });
    check(where, '上にある前の答えの高さが変わっても、見ている行は動かない', line.above && Math.abs(line.grown) <= 2 && Math.abs(line.back) <= 2, line);
    // いちばん下まで動かしても、そこから先は流されない
    const end = await wheel(20000);
    for (let i = 53; i <= 56; i++) await say(LINE(i));
    check(where, 'いちばん下まで動かしたあとも、伸びた分だけ下へ流されることはない', end != null && near(await topNow(), end), { end, now: await topNow() });
    const short = await wheel(-30);
    for (let i = 57; i <= 60; i++) await say(LINE(i));
    check(where, 'いちばん下の少し手前まで動かしたときも、終わりへ引きもどされない', short != null && near(await topNow(), short), { short, now: await topNow() });
    await finish(SRC);
    check(where, '答え終わって、出典と質問の例が出ても、読む人の所のまま', near(await topNow(), short), { short, now: await topNow() });
    // 前の答えの、いま見えている出典のリンクへ、キーボードで移る：欄は動かない（上のメニューの分まで、上をあけない）
    const chips = await page.evaluate(async () => {
      const box = document.querySelector('.dock .msgs');
      const out = [];
      const was = [...box.querySelectorAll('.msg.ai')].find(m => m.querySelector('.ch-chip'));
      for (const chip of was.querySelectorAll('.ch-chip'))
        for (const room of [10, 40]) {
          document.querySelector('#q').focus();
          const at = () => chip.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientTop;
          box.scrollTop += at() - room;
          await window.__frame();
          await window.__frame();
          const before = { top: box.scrollTop, at: Math.round(at()) };
          chip.focus({ focusVisible: true });
          await window.__frame();
          out.push({ room, at: before.at, by: Math.round(box.scrollTop - before.top) });
        }
      return out;
    });
    check(where, '見えている出典のリンクにキーボードで移っても、欄は動かない', chips.length >= 6 && chips.every(c => Math.abs(c.at - c.room) <= 2 && c.by === 0), chips);
    await begin('その次の質問');
    await say('次の答えです。');
    g = await look();
    check(where, '次の質問を送れば、新しいやりとりを見せる', atRule(g), g);
    await finish([]);

    // とてもゆっくり動かす：1px ずつ。1歩ごとに届いても、3歩に1度届いても、動かした分だけ動く（届くたびに、もとの所へもどされない）。
    // はじめは、質問が上の端に止まっている所から上へ
    await begin('ゆっくり読んでいるあいだに伸びる答えの質問');
    for (let i = 1; i <= 40; i++) await say(LINE(i));
    await painted();
    for (const [dy, every, name] of [[-1, 1, '1歩ごとに届くあいだに、質問が上の端に止まっている所から上'], [1, 1, '1歩ごとに届くあいだに、下'], [-1, 3, '3歩に1度届くあいだに、上']]) {
      const from = await topNow();
      let lost = 0;
      for (let i = 1; i <= 9; i++) {
        if ((await wheel(dy)) === null) lost++;
        if (i % every) continue;
        await say('あ');
        await painted();
      }
      const to = await topNow();
      check(where, `答えが${name}へ 1px ずつ9回動かすと、9px 動く`, lost === 0 && Math.abs(to - from - 9 * dy) <= 1, { from, to, lost });
    }
    await finish([]);

    // 答えの途中で届いたボタンを押す：押しただけでは、動かしたことにしない。狭い画面では「AIに聞く」が閉じるので、続きが届いてから開く
    await begin('途中でボタンを押す質問');
    await say(LINE(1));
    await push({ type: 'action', label: 'お金の流れ › 防衛 を表示', action: { kind: 'flow', id: 'defense', drill: true } });
    const act = page.locator('.dock .msg.ai').last().locator('.ch-acts .act');
    await act.waitFor();
    await painted();
    g = await look();
    check(where, '答えの途中で届いたボタンを押す前：1行の答えとボタンが、終わりまで見えている', g.fits && atRule(g), g);
    await act.click();
    if (!wide) await page.waitForSelector('#shell:not(.dock-open)');
    /** 押したあと、答えが1行ずつ伸びるあいだの、決まりから外れた所（無ければ null）と、入る・入らないの、どちらを何回見たか */
    const after = { off: null, fits: 0, over: 0 };
    for (let i = 2; i <= 36 && after.over < 6; i++) {
      await say(LINE(i));
      if (!wide) {
        // 閉じているあいだに届いた分も、開けば、同じ決まりの所。1行ずつ開いて見るのは、入るうちと、入りきらなくなってから、少しだけ
        if (i > 3 && i % 4) continue;
        await page.click(opener);
        await page.waitForSelector('#shell.dock-open');
      }
      await painted();
      g = await look();
      after[g.fits ? 'fits' : 'over']++;
      if (!atRule(g) && !after.off) after.off = { i, g };
      if (!wide) await close();
    }
    check(where, `答えの途中で届いたボタンを押したあとも、答えを追う：入るうちは終わりまで、入りきらなくなったら質問の吹き出しが上の端${wide ? '' : '（閉じて、続きが届いてから開いたとき）'}`, after.off === null && after.fits >= 1 && after.over >= 1, after);
    await open();
    await finish(SRC);
    g = await look();
    check(where, '答えの途中でボタンを押しても、答え終わったとき、質問と答えの最初の行から見えている', atRule(g), g);
    await shot('pressed');
  }

  /* ---------- 閉じたあとのフォーカス（キーボードだけで。マウスで閉じたときは最後に） ---------- */
  async function focusBack() {
    const at = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        return { what: !a || a === document.body ? 'body' : a.closest('.dock') ? 'dock' : a.closest('.hdr') ? 'hdr' : a.closest('.tabbar') ? 'tabbar' : 'page', text: (a.textContent || '').trim().slice(0, 20), y: Math.round(scrollY), byFocus: window.__byFocus };
      });
    const bar = wide ? 'hdr' : 'tabbar';
    const onButton = f => f.what === bar && f.text === 'AIに聞く';
    /** ページは動いていないか（y は前の位置。横に並べて開くと本文の幅が変わるので、そのときは、フォーカスで動いた分だけを見る） */
    const stayed = (f, y) => f.byFocus === 0 && (wide || f.y === y);
    /** 「AIに聞く」の中のフォーカスを、閉じるボタンまで Tab で動かして、Enter で閉じる */
    const closeByKey = async () => {
      await page.locator('#q').focus();
      for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => document.activeElement.matches('.dock .dock-h .icon-btn'))) break;
        await page.keyboard.press('Shift+Tab');
      }
      await page.evaluate(() => (window.__byFocus = 0));
      await page.keyboard.press('Enter');
      await page.waitForSelector('#shell:not(.dock-open)');
      await painted();
    };
    for (const addr of ['home', 'project/' + PROJECT.id]) {
      // 前の画面から開いたままにせず、開き直してから（広い画面では、開いたまま離れると、次もはじめから開いている：開いたボタンが無い）
      await page.goto(BASE + '#' + addr);
      await page.reload();
      await page.waitForSelector(`section.view[data-view="${addr.split('/')[0]}"]`);
      await page.waitForFunction(() => document.documentElement.scrollHeight > innerHeight + 400);
      if (await isOpen()) {
        await closeByKey();
        const f = await at();
        check(where, `#${addr}：はじめから開いていた「AIに聞く」を、キーボードで閉じると、フォーカスは「AIに聞く」のボタンへ`, onButton(f), f);
      }
      await page.evaluate(() => scrollTo({ top: 260, behavior: 'instant' }));
      await page.locator(opener).focus();
      const y = (await at()).y;
      await page.keyboard.press('Enter');
      await page.waitForSelector('#shell.dock-open');
      await closeByKey();
      const f = await at();
      check(where, `#${addr}：キーボードで開いて閉じると、フォーカスは開いたボタンへ。ページは動かない`, onButton(f) && stayed(f, y), { y, f });
    }
    // 本文のボタンから聞いて開いたとき：閉じると、そのボタンへ（制度をさがすの「条件をAIに確認」。答えたあとも、同じ画面のまま）。
    // 答えで画面が移って、そのボタンが無くなっていれば（申請の準備の「条件をAIに確認」は、制度をさがすへ移る）、「AIに聞く」のボタンへ
    const prog = dataJson('programs/curated.json').find(x => x.status !== 'closed');
    for (const [addr, stays] of [['find', true], ['apply/' + encodeURIComponent(prog.id), false]]) {
      if (await isOpen()) await closeByKey();
      await page.goto(BASE + '#' + addr);
      const view = addr.split('/')[0];
      // 制度をさがすは行の「くわしく」、申請の準備は「…くわしい条件」を開くと出る
      const door = page.locator(view === 'find' ? '#v-find .k-more-b' : '#v-apply .ap-why .k-fold-t').first();
      await door.waitFor({ timeout: 15000 }).then(() => door.click(), () => undefined);
      const button = page.locator(`section.view[data-view="${view}"] button:visible`, { hasText: '条件をAIに確認' }).first();
      const has = await button.waitFor({ timeout: 15000 }).then(() => true, () => false);
      check(where, `#${view}：「条件をAIに確認」のボタンが見つかる`, has, addr);
      if (!has) continue;
      const handle = await button.elementHandle();
      await button.focus();
      const n = await page.locator('.dock .msg.ai').count();
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, n);
      await idle();
      const left = await handle.evaluate(e => e.isConnected && e.getClientRects().length > 0);
      // 答えの操作で本文がなめらかに動いているあいだは、位置をくらべられないので、止まってから
      await still();
      const y = (await at()).y;
      await closeByKey();
      const f = await at();
      const same = left && (await handle.evaluate(e => e === document.activeElement));
      if (stays) check(where, `#${view}：本文のボタンから聞いて、キーボードで閉じると、フォーカスはそのボタンへ。ページは動かない`, left && same && stayed(f, y), { left, y, f });
      else check(where, `#${view}：開いたボタンが無くなっていれば、フォーカスは「AIに聞く」のボタンへ。ページは動かない`, !left && onButton(f) && stayed(f, y), { left, y, f });
    }
    if (wide) {
      // 横に並べて開いているとき：本文にフォーカスを置いたまま、マウスで閉じると、フォーカスは本文のまま
      await page.click(opener);
      await page.waitForSelector('#shell.dock-open');
      const link = page.locator('section.view a[href]').first();
      await link.focus();
      const before = await at();
      await page.evaluate(() => (window.__byFocus = 0));
      await close();
      await painted();
      const f = await at();
      check(where, '本文にフォーカスを置いたまま、マウスで閉じると、フォーカスは本文のまま。ページは動かない', before.what === 'page' && f.what === 'page' && f.text === before.text && f.byFocus === 0, { before, f });
      // 横に並べて開き、本文にフォーカスを置いてから、窓を狭くする（本文にかぶさって、フォーカスは窓へ移る）。Esc で閉じると、本文の、もとの所へ
      await page.click(opener);
      await page.waitForSelector('#shell.dock-open');
      await link.focus();
      await page.setViewportSize({ width: STEP.dock - 180, height: size.height });
      await page.waitForFunction(() => document.activeElement && document.activeElement.closest('.dock'));
      await page.keyboard.press('Escape');
      await page.waitForSelector('#shell:not(.dock-open)');
      await painted();
      const back = await at();
      check(where, '横に並べて開いたあと、窓を狭くして本文にかぶさってから Esc で閉じると、フォーカスは本文の、もとの所へ', back.what === 'page' && back.text === before.text, { before, back });
      await page.setViewportSize({ width: size.width, height: size.height });
    }
  }

  /* ---------- 押した結果が1行で出るボタン（読み直し・ファイルに保存）：押したら、その1行が見える ---------- */
  async function results() {
    // 動きのまとめ（briefing.json）が読めなかったことにして、「…をもう一度読み込む」の付いた答えを出す。
    // 読み直しの返事は、手で返す（返すまでは「読み込んでいます…」のまま）
    const file = { hold: false, waiting: [] };
    await context.route('**/briefing.json*', route => {
      blocked.add(route.request().url());
      if (file.hold) file.waiting.push(route);
      else return route.abort();
    });
    /** 待たせている読み直しに返事をする（届くまで待つ）。ok なら中身を返し、でなければ失敗にする */
    const reply = async ok => {
      for (let i = 0; !file.waiting.length; i++) {
        if (i > 3000) throw new Error('読み直しの通信が来ない');
        await page.evaluate(() => window.__frame());
      }
      for (const route of file.waiting.splice(0)) await (ok ? route.continue() : route.abort());
    };
    await page.goto(BASE + '#home');
    await page.reload();
    await page.waitForSelector('section.view[data-view="home"]');
    await open();
    await idle();
    /** いちばん新しい答えの、文字に name のあるボタンと、その結果の1行（line）が、欄の見えている所に入っているか。どれも欄の上の端からの高さ */
    const see = (name, line) =>
      page.evaluate(
        ([name, line]) => {
          const box = document.querySelector('.dock .msgs');
          const top = box.getBoundingClientRect().top + box.clientTop;
          const m = [...box.querySelectorAll('.msg.ai')].pop();
          const at = el => {
            const r = el && el.getClientRects().length ? el.getBoundingClientRect() : null;
            return r && [Math.round((r.top - top) * 10) / 10, Math.round((r.bottom - top) * 10) / 10];
          };
          const inView = r => !!r && r[0] >= -0.5 && r[1] <= box.clientHeight + 0.5;
          const b = at([...m.querySelectorAll('.act')].find(a => a.textContent.includes(name)));
          const l = at(m.querySelector(line));
          return { view: box.clientHeight, gap: parseFloat(getComputedStyle(box).paddingBottom), button: b, line: l, buttonSeen: inView(b), lineSeen: inView(l), text: l ? m.querySelector(line).textContent : '' };
        },
        [name, line]
      );
    /** 1行の文が words になるまで待ち、描き終わってから測る */
    const said = async (name, line, words) => {
      await page.waitForFunction(([sel, t]) => {
        const el = [...document.querySelectorAll('.dock .msg.ai')].pop().querySelector(sel);
        return !!el && el.textContent.includes(t);
      }, [line, words], { timeout: 20000 });
      await painted();
      return see(name, line);
    };
    /**
     * 画面の高さをかえて、いまのやりとりに対する欄の高さを決める：room は、全部入れてあまる高さ（負なら、足りない高さ）。
     * データの中身や幅で答えの長さが変わっても、同じ場面（入るか・入らないか）を見るため
     */
    const fitTo = async room => {
      // 低い窓（760px まで）では質問の例が出ないので、そこをまたぐと、欄の高さが質問の例の分だけ飛ぶ。落ち着くまでくり返す
      for (let i = 0; i < 6; i++) {
        const need = await page.evaluate(() => {
          const box = document.querySelector('.dock .msgs');
          const ask = [...box.querySelectorAll('.msg.user')].pop();
          const cs = getComputedStyle(box);
          return ask.nextElementSibling.getBoundingClientRect().bottom - ask.getBoundingClientRect().top + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) - box.clientHeight;
        });
        const by = Math.ceil(need + room);
        if (by === 0) break;
        await page.setViewportSize({ width: size.width, height: page.viewportSize().height + by });
        await painted();
      }
      return look();
    };
    const RETRY = ['もう一度読み込む', '.ch-note[data-kind="file"]'];
    /** いちばん新しい答えの、文字に name のあるボタン */
    const act = name => page.locator('.dock .msg.ai').last().locator('.act', { hasText: name });
    // room が無いものは、質問を上の端に置くと、ボタンが欄の下の端より下に隠れる高さ
    const cases = [
      { name: '全部入っているとき（1行増えると、入りきらない）', room: 8, how: 'マウス' },
      { name: 'わずかに入りきらないとき', room: -12, how: 'キー' },
      { name: '入りきらず、読む人がボタンの所まで動かしたとき', how: 'マウス' },
      // 読み上げの操作などでは、離れた所のボタンへ移るのと押すのが、描き直すひまもなく続く
      { name: '入りきらず、離れた所のボタンへ移って、すぐに押したとき', how: '続けて' }
    ];
    for (const [k, c] of cases.entries()) {
      file.hold = false;
      await ask('最近の大きな動きをまとめて教えて');
      await idle();
      const label = `読み直しのボタン：${c.name}`;
      const button = act(RETRY[0]);
      const room =
        c.room ??
        -10 -
          (await button.evaluate(el => {
            const box = el.closest('.msgs');
            return Math.ceil(box.lastElementChild.getBoundingClientRect().bottom - el.getBoundingClientRect().top + parseFloat(getComputedStyle(box).paddingBottom));
          }));
      const g = await fitTo(room);
      const far = await see(...RETRY);
      check(where, `${label}：押す前は、いつもの決まりの所（${room > 0 ? '終わりまで見えている' : '質問の吹き出しが上の端'}）。結果の1行はまだ無い`, g.fits === room > 0 && atRule(g) && far.buttonSeen === (c.room !== undefined) && far.line === null, { g, far });
      if (c.how === 'マウス') {
        await button.scrollIntoViewIfNeeded();
        await painted();
      }
      const before = await see(...RETRY);
      file.hold = true;
      if (c.how === '続けて')
        await button.evaluate(el => {
          el.focus();
          el.click();
        });
      else if (c.how === 'キー') {
        await button.focus();
        await page.keyboard.press('Enter');
      } else await button.click();
      const loading = await said(...RETRY, 'を読み込んでいます…');
      await reply(false);
      const failed = await said(...RETRY, 'を読み込めませんでした。');
      await shot(`retry${k + 1}`);
      // 動かすのは要る分だけ：動いたなら、1行の下の端は、欄の下の余白のすぐ上
      const least = v => v.lineSeen && v.buttonSeen && (v.button[0] === before.button[0] || v.view - v.line[1] <= v.gap + 1.5);
      check(where, `${label}：押すと「読み込んでいます…」の1行が全部見える。押したボタンも見えたまま。動くのは要る分だけ`, least(loading), { before, loading });
      check(where, `${label}：「読み込めませんでした。」にかわっても、全部見えている`, least(failed), { before, failed });
    }
    // もう一度押すと、こんどは読める：ボタンが無くなり、結果の1行は見えたまま
    await act(RETRY[0]).click();
    await reply(true);
    const loaded = await said(...RETRY, 'を読み込めました。もう一度聞いてください。');
    check(where, '読み直しのボタン：読めたときも、ボタンが無くなって、「読み込めました。もう一度聞いてください。」の1行が見えている', loaded.lineSeen && loaded.button === null, loaded);

    // 「ファイルに保存」：ウォッチに足したのに、このブラウザーに保存できなかった答えの下。結果の1行は、答えの中のボタンのすぐ下
    const matter = (dataJson('matters.json') || { items: [] }).items.find(m => m.title);
    if (!matter) skip(where, '「ファイルに保存」の結果の1行', 'データに案件が無い');
    else {
      await page.evaluate(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
      });
      const SAVE = ['ファイルに保存', '.keep-chat .keep-msg'];
      await ask(`「${matter.title}」が決まったら教えて`);
      await idle();
      const g = await fitTo(8);
      check(where, '「ファイルに保存」：押す前は、答えが終わりまで見えている', g.fits && atRule(g) && (await see(...SAVE)).buttonSeen, g);
      const [download] = await Promise.all([page.waitForEvent('download'), act(SAVE[0]).click()]);
      const saved = await said(...SAVE, 'ファイルに保存しました');
      await download.delete();
      check(where, '「ファイルに保存」：押すと、「ファイルに保存しました」の1行が全部見える。押したボタンも見えたまま', saved.lineSeen && saved.buttonSeen, saved);
      await shot('saved');
    }
  }

  check(where, 'コンソールのエラー・警告がない', errors.length === 0, errors.slice(0, 5));
  await context.close();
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
  let page = await context.newPage();
  const mainPage = page;
  const errors = [];
  const expected = [];
  const chatCalls = [];
  const healthCalls = [];
  const onRequest = r => {
    if (r.url().endsWith('/api/chat') && r.method() === 'POST') chatCalls.push(r.url());
    if (r.url().endsWith('/healthz')) healthCalls.push(r.url());
  };
  const onConsole = m => {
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
  };
  const onError = e => errors.push('pageerror: ' + String(e));
  const listen = p => {
    p.on('request', onRequest);
    p.on('console', onConsole);
    p.on('pageerror', onError);
  };
  listen(page);
  /**
   * 作った場合（scripts/lib/cases.cjs）：files（data/ からの道 → 中身）を、その中身で答える文脈を開き、page をそのページにする
   * （大きさ・色・通す場所・保存した中身は、この文脈と同じ）。ホームを開いたところから始める。返す関数で閉じて、もとのページに戻す
   */
  const useCase = async files => {
    const ctx = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      colorScheme: scheme,
      deviceScaleFactor: 1,
      locale: 'ja-JP',
      permissions: ['clipboard-read', 'clipboard-write'],
      storageState: await context.storageState()
    });
    await ctx.route('**/*', route => {
      const url = route.request().url();
      const file = url.startsWith(BASE) ? cases.fileOf(BASE, url) : null;
      if (file != null && Object.prototype.hasOwnProperty.call(files, file)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(files[file]) });
      if (allowed.some(a => url.startsWith(a))) return route.continue();
      blocked.add(url);
      return route.abort();
    });
    page = await ctx.newPage();
    listen(page);
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    return async () => {
      await ctx.close();
      page = mainPage;
    };
  };

  const overlay = size.width < STEP.dock;
  const shot = async (name, full = false) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.name}-${scheme}.png`), fullPage: full });
  };
  const text = sel => page.locator(sel).first().innerText();
  const count = sel => page.locator(sel).count();
  const hash = () => page.evaluate(() => decodeURIComponent(location.hash));
  /** ホームの聞く欄の下の1行（だれが答えるか）。ほかの画面にいたら、ホームへ行って読む */
  const homeSays = async () => {
    if (!(await count('section.view[data-view="home"]'))) await go('home');
    return page.evaluate(() => document.getElementById('homeAskNote')?.textContent.trim() ?? null);
  };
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
    if (size.width < STEP.words) await page.click('.tabbar button:has-text("AIに聞く")');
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
    await page.press('#q', 'Enter');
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
      // 指やマウスで押しても、フォーカスは押す前の所（入力欄）に残る（消えた列といっしょに、ページの外へ落ちない）
      const at = await page.evaluate(() => (document.activeElement ? document.activeElement.id || document.activeElement.tagName : ''));
      check(where, '質問の例を指やマウスで押しても、フォーカスは押す前の入力欄に残る', at === 'q', at);
    }
  };
  /** 質問の例をキーボード（Enter）で押す：その質問を送り、列は答えているあいだ消えるが、フォーカスは「AIに聞く」の中（入力欄）に移っている */
  const checkSuggestionEnter = async () => {
    const b = page.locator('.dock .sugg button').first();
    const q = await b.innerText();
    const users = await count('.dock .msg.user');
    await b.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.user').length > k, users, { timeout: 5000 }).catch(() => undefined);
    await idle();
    const at = await page.evaluate(() => {
      const a = document.activeElement;
      return { inDock: !!a && !!a.closest('.dock'), id: a ? a.id || a.tagName : '' };
    });
    check(where, '質問の例を Enter で押すと、その質問を送り、フォーカスは「AIに聞く」の中（入力欄）に移る', (await page.locator('.dock .msg.user').last().innerText()) === q && at.inDock && at.id === 'q', { q, at });
    await shot('chat-sugg-enter');
    // 狭い画面：キーボードで質問の例に移ってから、ほかの質問の例を指やマウスで押しても、その質問を送り、フォーカスは入力欄へ
    // （押した例にはフォーカスが移らないので、キーボードで移った例に残すと、列が消えたときに body へ落ちる）
    if (overlay) {
      const row = page.locator('.dock .sugg button');
      const n = await row.count();
      const q2 = n >= 2 ? await row.nth(1).innerText() : '';
      const users2 = await count('.dock .msg.user');
      if (n >= 2) {
        await row.first().focus();
        await row.nth(1).click();
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.user').length > k, users2, { timeout: 5000 }).catch(() => undefined);
        await idle();
      }
      const at2 = await page.evaluate(() => (document.activeElement ? document.activeElement.id || document.activeElement.tagName : ''));
      check(where, 'キーボードで質問の例に移ってから、ほかの質問の例を指やマウスで押すと、その質問を送り、フォーカスは入力欄へ（body へ落ちない）', n >= 2 && (await page.locator('.dock .msg.user').last().innerText()) === q2 && at2 === 'q', { n, q2, at2 });
    }
  };
  /** 公開の場所の節が、「いまは公開していません」と言っているか */
  const notHosted = async () => (await text('#cn-hosted')).includes('いまは公開していません。');
  /** 「AIとつなぐ」：いまの状態の数、道具の一覧、開閉、コピー、はみ出し。最初の画面の文の字数を返す */
  const checkConnect = async hosted => {
    if (overlay) await closeDock();
    await go('connect');
    await page.evaluate(() => window.scrollTo(0, 0));
    const tiles = (await text('#v-connect .cn-now')).replace(/\s+/g, '');
    check(where, 'AIとつなぐ：はじめに数で見せる', tiles.includes(`公開の場所${hosted ? 'あり' : 'なし'}`) && tiles.includes(`道具${tools.length}種類`) && tiles.includes(`つなぎ方${hosted ? 2 : 1}通り`), tiles);
    check(where, 'AIとつなぐ：公開していないと言うのは、公開の場所がないときだけ', (await notHosted()) === !hosted, await text('#cn-hosted'));
    check(where, 'AIとつなぐ：道具はサーバーの定義と同じ', JSON.stringify(await page.locator('#cn-tools .cn-code').allInnerTexts()) === JSON.stringify(tools), undefined);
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
    const tool = page.locator('#cn-tools details').first();
    await tool.locator('summary').click();
    check(where, 'AIとつなぐ：道具の説明が開く', (await tool.locator('p').isVisible()) && (await tool.locator('p').innerText()).length > 4, undefined);
    // 「Claude Code」の手順を開いて、コマンドをコピーする（公開の場所があれば、その場所を足すコマンド）
    const code = page.locator('#v-connect details', { has: page.locator('summary .fold-h', { hasText: /^Claude Code$/ }) }).first();
    await code.locator('summary').click();
    const want = hosted ? `claude mcp add --transport http yukue ${HOSTED_MCP}` : 'claude mcp add --transport stdio yukue -- node';
    check(where, 'AIとつなぐ：開くと、手順とコマンドが出る', (await code.innerText()).includes(want), undefined);
    await code.locator('.cn-snip button').click();
    await page.waitForTimeout(100);
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(e => 'readText: ' + e);
    check(where, 'AIとつなぐ：コマンドをコピーする', (hosted ? copied === want : copied.startsWith(want)) && (await code.locator('.cn-snip button').innerText()) === 'コピー済み', copied);
    if (hosted) {
      const pro = page.locator('#cn-hosted details').first();
      await pro.locator('summary').click();
      check(where, 'AIとつなぐ：Pro・Max の手順', (await pro.innerText()).includes('Add custom connector'), undefined);
      check(where, 'AIとつなぐ：公開の場所を出す', (await text('#v-connect')).includes(HOSTED_MCP), undefined);
    }
    if (overlay) {
      const copyH = await code.locator('.cn-snip button').evaluate(b => b.getBoundingClientRect().height);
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
        check(where, 'Esc で閉じ、開いたボタン（下のタブの「AIに聞く」）へフォーカスを戻す。うしろにまた触れる', back.inTab && back.at.includes('AIに聞く') && back.inert.every(x => !x) && back.role === 'complementary', back);
        await openDock();
      } else {
        check(where, '横に並べて開いた「AIに聞く」は窓にしない（うしろの画面にも触れる）', d.role === 'complementary' && d.modal === null && d.inert.every(x => !x), d);
      }
    }
    let w = await who();
    check(where, '見出しの札：かんたん応答', w.tag === 'かんたん応答' && w.state === 'local' && w.side === '', w);
    check(where, '入力欄の下の1行：AIではなく、決まった規則で答える。何も送らない', w.line === LOCAL_LINE, w.line);
    check(where, 'ホームの聞く欄の下の1行も、同じことを言う（決まった規則で答える。何も送らない）', (await homeSays()) === LOCAL_LINE, await homeSays());
    const more = await footMore();
    check(where, '「くわしく」：答えられること、この端末の外へは送らない', more.includes('この端末の外へは送りません') && !/提供元|Anthropic/.test(more), more);
    check(where, '「試作」「公開版」「サンプル」と言わない', !/試作|公開版|サンプル/.test(await text('.dock')), undefined);
    if (overlay) await checkSuggestions();
    await checkSuggestionEnter();
    await ask('防衛費は何に使われているの？');
    await idle();
    const ans = await lastMsg().innerText();
    // 前年度からの増減は正確な金額の差（歳入歳出概算 3ページの 3,153億円・3.6%）。推移は2つの値を並べるだけで、差は出さない。
    // 推移の年度は、推移の図の軸と同じ元号の年度（docs/dates.md）
    check(
      where,
      'データのとおりに答える',
      ans.includes('防衛関係費は9.0兆円') && ans.includes('前年度の当初予算と比べると、3,153億円の増（+3.6%）です。') && ans.includes(`当初予算の推移では、${forms.fyLabel(2017)}が5.1兆円、${forms.fyLabel(2026)}が9.0兆円です。`) && !/年で/.test(ans),
      ans.slice(0, 200)
    );
    const by = await byMark();
    check(where, '答えのいちばん上に「かんたん応答」（代わりに答えた、とは言わない）', by && by.by === 'local' && by.label === 'かんたん応答' && by.fallback === '' && by.first, by);
    check(where, '画面を動かす（防衛のページ）', (await hash()) === useHash('defense'), await hash());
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
     * 題に「」の入った動き（閣議の案件には、題が「」で始まるものがある）：「<題>」をわかりやすく説明して、と聞くと、対になる閉じかっこまでを
     * 題として読み、その動きを答えて開く（前は、はじめの」までを題として読み、決まった説明の文を返していた）。
     * 閣議の案件のうち、題に「」のあるもの（いまのデータでは3件）を、1440px・ライトではどれも、ほかでは1件だけ聞く
     */
    {
      const updates = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/updates/latest.json'), 'utf8'));
      const items = updates.items;
      const quotedReal = cases.reals(items.filter(u => !u.noise && u.sourceId === 'kakugi' && /「[^」]*」/.test(u.title)));
      // データに無ければ、閣議の実際の案件を写して、題に「」のある形にしたもので聞く（cases.cjs の quotedKakugi。作った場合の文脈）
      const quotedC = quotedReal.length ? null : cases.quotedKakugi({ updates });
      const quotedCabinet = quotedC ? [quotedC.item] : quotedReal;
      cases.ran(where, 'かんたん応答：題に「」の入った閣議の案件', quotedCabinet[0], 'データに、題に「」の入った閣議の案件（ふだん外す発表を除く）が無い', quotedC && quotedC.from);
      const quotedBack = quotedC ? await useCase(quotedC.files) : null;
      for (const u of size.name === '1440' && scheme === 'light' ? quotedCabinet : quotedCabinet.slice(0, 1)) {
        await ask(`「${u.title}」をわかりやすく説明して`);
        await idle();
        await page.waitForFunction(id => decodeURIComponent(location.hash) === '#updates/' + id, u.id, { timeout: 5000 }).catch(() => undefined);
        const a = await lastMsg().innerText();
        const acts = await inLast('.ch-acts .act').allInnerTexts();
        check(where, `かんたん応答：題に「」の入った閣議の案件を、題で聞くと答えて開く（${u.id}）`, a.includes(u.summary || u.title) && !a.includes('かんたん応答は、決まった規則で') && acts.includes('この動きを開く') && (await hash()) === '#updates/' + u.id, { a: a.slice(0, 120), acts, hash: await hash() });
      }
      if (quotedBack) await quotedBack();
    }
    /*
     * 日本語入力で、変換を確定する Enter は送らない（届き方はブラウザーでちがう。src/lib/ime.ts）。入力方法は Chromium の IME の命令
     * （Input.imeSetComposition・insertText）で動かし、確定の Enter は、ブラウザーごとの届き方の keydown を入力欄に送ってまねる：
     *   Chrome・Firefox の順：変換中に isComposing の keydown（keyCode 229）→ 確定（compositionend）
     *   Safari の順：確定（compositionend）→ isComposing が false で keyCode 229 の keydown
     *   確定と同じタスクで keyCode 13 の Enter
     * どれも送らない（前は Safari の順と、同じタスクの Enter で送っていた）。ふつうの Enter は送り、Shift+Enter は改行
     */
    {
      const cdp = await context.newCDPSession(page);
      const users = () => count('.dock .msg.user');
      /** 入力欄に keydown を送り、画面が描き直されるのを待つ（2コマ）。送信したか（既定の動きを止めたか）を返す */
      const keydown = (init, endFirst) =>
        page.evaluate(
          ([init, endFirst]) => {
            const t = document.getElementById('q');
            if (endFirst) t.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }));
            const ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, ...init });
            t.dispatchEvent(ev);
            return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(ev.defaultPrevented))));
          },
          [init, endFirst]
        );
      const n0 = await users();
      await page.fill('#q', '');
      await page.locator('#q').focus();
      await cdp.send('Input.imeSetComposition', { text: 'ぼうえいひ', selectionStart: 5, selectionEnd: 5 });
      const shown = await page.locator('#q').inputValue();
      const chromeOrder = await keydown({ isComposing: true, keyCode: 229 }, false);
      await cdp.send('Input.insertText', { text: '防衛費' });
      check(where, '変換中の Enter（Chrome・Firefox の順：isComposing の keydown のあとに確定）は送らない', !chromeOrder && (await users()) === n0 && shown === 'ぼうえいひ' && (await page.locator('#q').inputValue()) === '防衛費', { chromeOrder, shown });
      await cdp.send('Input.imeSetComposition', { text: 'は', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.insertText', { text: 'は' });
      const safariOrder = await keydown({ isComposing: false, keyCode: 229 }, false);
      check(where, '確定の Enter（Safari の順：確定のあとに、keyCode 229 の keydown）は送らない', !safariOrder && (await users()) === n0 && (await page.locator('#q').inputValue()) === '防衛費は', safariOrder);
      const sameTask = await keydown({ isComposing: false, keyCode: 13 }, true);
      check(where, '確定と同じタスクの Enter（keyCode 13）は送らない', !sameTask && (await users()) === n0 && (await page.locator('#q').inputValue()) === '防衛費は', sameTask);
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.insertText('何に使われているの？');
      check(where, 'Shift+Enter は改行（送らない）', (await users()) === n0 && (await page.locator('#q').inputValue()) === '防衛費は\n何に使われているの？', await page.locator('#q').inputValue());
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.user').length > k, n0);
      await idle();
      check(where, 'ふつうの Enter は送る（改行もそのまま）', (await users()) === n0 + 1 && (await page.locator('.dock .msg.user').last().innerText()) === '防衛費は\n何に使われているの？' && (await page.locator('#q').inputValue()) === '', await page.locator('.dock .msg.user').last().innerText());
      await cdp.detach();
    }
    /*
     * 入力欄のフォーカスの輪：ほかの入力の部品（.inp・.sel・.ta）と同じ輪（字と同じ色の 3px）を、入力欄の箱に付ける。
     * 輪は「AIに聞く」の中に収まって、切れずに見える。送信のボタンにフォーカスを移すと、箱の輪は消える（ボタンの輪だけ）
     */
    {
      await page.locator('#q').focus();
      const ring = await page.evaluate(() => {
        const box = document.querySelector('.dock .composer');
        const s = getComputedStyle(box);
        // ほかの入力の部品の輪（同じ画面に、フォーカスした .inp を一時に置いて読む）
        const inp = document.createElement('input');
        inp.className = 'inp';
        document.querySelector('#dock').append(inp);
        inp.focus();
        const o = getComputedStyle(inp);
        const site = `${o.outlineStyle} ${o.outlineWidth} ${o.outlineColor}`;
        inp.remove();
        document.getElementById('q').focus();
        const r = box.getBoundingClientRect();
        const d = document.querySelector('#dock').getBoundingClientRect();
        const out = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
        return { ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`, site, inside: r.left - out >= d.left && r.right + out <= d.right && r.top - out >= d.top && r.bottom + out <= d.bottom };
      });
      check(where, '入力欄にフォーカスがあると、入力欄の箱に、ほかの入力の部品と同じ 3px の輪。「AIに聞く」の中で切れない', ring.ring === ring.site && ring.site.startsWith('solid 3px') && ring.inside, ring);
      await shot('chat-composer-focus');
      await page.locator('.dock .send').focus();
      const off = await page.evaluate(() => getComputedStyle(document.querySelector('.dock .composer')).outlineStyle);
      check(where, '送信のボタンにフォーカスを移すと、入力欄の箱の輪は消える', off === 'none', off);
    }
    /*
     * かんたん応答の、制度の受付・答えられない質問・質問の例（全体レビューの質問。時計はデータの日：lib/pin.cjs）。
     *   「いま受付中の補助金は？」：受付中の制度を締切の近い順に締切と。ほかの状態は、カードと同じことばで名前。Jグランツは数と、一覧へのボタン。
     *     答えのあとは「制度をさがす」（すべての制度）。受付中の答えの行は、受付中のカードと同じ制度・同じ締切。ボタンで Jグランツの一覧（同じ数）
     *   「持続化補助金はまだ申し込める？」：その制度のカードの「受付」と同じ文
     *   立場で聞く質問（中小企業・個人・子育て世帯）：答えの数とはじめの5件は、ボタンで開く「制度をさがす」の一覧と同じ数・同じ並び・同じ状態。
     *     設定がまだなら「すべての制度」でその立場を押した一覧。設定の立場が同じなら（子育て世帯は「個人」）「あなたに合う制度」（段階も同じ）。
     *     設定の立場がちがえば、立場を押した一覧で、カードに「対象外の見込み」と出ることを言う（「立場だけで見ています」とは言わない）
     *   答えられない質問（半導体・三菱重工業・物価高・令和9年度予算）：画面は動かさず、そう1行と、さがすボタン。押すと #search/<ことば> で、当たりがある
     *   規則の知らない話題と、制度・動きを聞くことば（「半導体の支援は？」）、制度に使うお金（「児童手当の予算は？」）、支出先への支出（「電通への支出は？」）：
     *     一覧や制度の説明を答えにせず、画面は動かさない。話題のことばでさがすボタンを先に、一覧を開くボタンを2つめに。「の」「は？」には、さがすボタンを出さない。
     *     「国の支出は？」は「国 支出」で、「NTTデータへの支払いは？」は「NTTデータ」でさがす
     *   話題や地域で補助金を聞く（「省エネの補助金は？」「大阪府の補助金は？」）：答えの数と行は、開いた「受付中の補助金（Jグランツ）」の一覧
     *     （同じことば・同じ地域で絞ったもの）と同じ数・同じ並び。1件も無い話題では、無いと言い、画面は動かさず、話題を外した一覧を答えにしない
     *   前の名前（「IT導入補助金」）で聞くと、いまの名前を先に言い、その制度で答える
     *   話題のことばでないもの（今週・人気）と、制度の「いくら出る？」：答えられないとは言わず、さがすボタンも出さない。
     *     時やようすで一覧を絞っていなければ、先に「絞っていない一覧です」と言う
     *   手元のデータに当たらない話題で、事業の一覧（rs/index.json）を待っているあいだ：「止める」で待つのをやめ、短い知らせ「止めました。」だけ
     *     （答えの文は出ていないので「ここまでの答えです」とは言わない）。届かないままなら、決まった長さで待つのをやめ、いままでどおりの答え（制度の一覧）。
     *     ただし、待ったあとの答えは画面を動かさず、一覧はボタンで開く（フォーカスは「AIに聞く」の中のまま）
     *   質問の例：事業・支出先・事業の一覧・さがすでは出さない（線だけの空の帯も出さない）。「このサイトについて」は、答えられる1つだけで、答えても画面は動かさない
     */
    {
      const progs = dataJson('programs/curated.json') || [];
      const answerText = async () => (await inLast('.bub').last().textContent()) || '';
      const acts = () => inLast('.ch-acts .act').allInnerTexts();
      const lineOf = (t, name) => t.split('\n').find(l => l.startsWith(`・${name}：`)) || '';
      /** 答えの「・名前：…」の行の名前 */
      const listed = t => t.split('\n').filter(l => l.startsWith('・')).map(l => l.slice(1, l.indexOf('：')));
      /** 画面を、そのアドレスへ。その画面と、「AIに聞く」の「いま見ている画面」が、その名前になるまで待つ */
      const visit = async (h, name) => {
        if (overlay) await closeDock();
        await page.evaluate(v => (window.location.hash = v), h);
        await page.waitForSelector(`section.view[data-view="${h.split('/')[0]}"]`);
        await openDock();
        await page.waitForFunction(n => (document.querySelector('.dock .ctx b') || {}).textContent === n, name, { timeout: 5000 }).catch(() => undefined);
      };
      /** 質問して答え終わるまで待つ。答えの文・ボタン・答えたあとのアドレス */
      const asked = async q => {
        const n = await count('.dock .msg.ai');
        await ask(q);
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, n);
        await idle();
        return { t: await answerText(), acts: await acts(), hash: await hash() };
      };
      /** 今日（画面の時計の日。日本時間） */
      const pinDay = new Date(NOW + 9 * HOUR_MS).toISOString().slice(0, 10);
      const rules = progRules(pinDay);
      /** 行のいちばん左（いつまで）の文と、データから、その制度の状態のことば */
      const wordOf = (p, when) =>
        /^受付終了|^締切を過ぎました/.exec(when)?.[0] ?? (rules.isCutPastP(p) ? '依頼済みの人だけ' : p.status === 'soon' ? 'これから' : p.status === 'always' ? '通年' : '受付中');
      /** 「制度をさがす」の一覧の制度の行（対象外の見込みを除く。「ほかN件を見る」は開いてから）：名前・段階・状態のことば・残りの日数・締切の日 */
      const cards = async () => {
        // 狭い画面では「AIに聞く」が本文にかぶさって、うしろは押せない。閉じてから読む
        if (overlay) await closeDock();
        await openAllRows(page);
        return (await readRows(page))
          .filter(r => r.group !== 'no')
          .map(r => {
            const p = progs.find(x => x.id === r.id);
            const left = /^(?:きょう|あした|あと\d+日)/.exec(r.when)?.[0] ?? '';
            return { name: p.name, lv: LV_WORD[r.lv] ?? '', word: wordOf(p, r.when), left, day: left ? r.when.slice(left.length) : '' };
          });
      };
      /** 答えの行が、そのカードと同じ（状態のことば。段階のあるカードは段階も。受付中で締切の札があれば、その日付と「あとN日」も） */
      const likeCard = (t, c) => {
        const l = lineOf(t, c.name);
        return !!l && l.includes(c.word) && (!c.lv || l.includes(`：${c.lv}`)) && (c.word !== '受付中' || !c.left.startsWith('あと') || (l.includes(c.day) && l.includes(`（${c.left}）`)));
      };
      /** 受付中の制度の行が、カードの締切の札と同じ日付と「あとN日」を言う（「いま受付中の補助金は？」の行は「受付中」の札を省く） */
      const sameDue = (t, c) => {
        const l = lineOf(t, c.name);
        return !!l && (!c.left.startsWith('あと') || (l.includes(c.day) && l.includes(`（${c.left}）`)));
      };
      /** 帯のメニューで押してあるもの（電話の幅の短い名前は、長い名前になおす） */
      const MODE = { 合う制度: 'あなたに合う制度' };
      const pressedMode = () =>
        page
          .locator('#v-find .fd-modes button[aria-pressed="true"]')
          .innerText()
          .then(t => MODE[t.trim()] ?? t.trim())
          .catch(() => '');
      /** 帯のメニューで、その一覧が押してあるようになるまで待つ */
      const modeOn = m => page.waitForFunction(w => [...document.querySelectorAll('#v-find .fd-modes button[aria-pressed="true"]')].some(b => b.textContent.startsWith(w)), m, { timeout: 5000 }).catch(() => undefined);
      /** 受付中の補助金（Jグランツ）の一覧の数（見出しの下の大きな数） */
      const jgCount = async () => Number(((await page.locator('#fd-grants .k-cnt').textContent({ timeout: 5000 }).catch(() => '')) || '').replace(/[^\d]/g, ''));

      // いま受付中の補助金は？
      await visit('home', 'ホーム');
      const calls = await asked('いま受付中の補助金は？');
      await page.waitForSelector('#v-find .fd-row').catch(() => undefined);
      const all = await cards();
      // 受付中のカードを、画面に並んだ順に（並べ方の決まり（lib/find.ts の byDue：まだの手順の期限か締切の、近いほう）は、ここで作り直さない。
      // 答えの並びは、開いた画面の並びとくらべる）
      const openCards = all.filter(x => x.word === '受付中');
      const openNames = listed(calls.t);
      const jgLine = /受付中の補助金（Jグランツ）は([\d,]+)件です。/.exec(calls.t);
      check(
        where,
        'かんたん応答「いま受付中の補助金は？」：受付中の制度を、開いた「すべての制度」の受付中のカードと同じ並び（締切の近い順）・同じ締切で。答えのあとは「制度をさがす」のすべての制度',
        /^制度の一覧で、期間を決めて受け付けている制度は\d+件で、いま受付中は\d+件です/.test(calls.t) &&
          openCards.length > 0 &&
          JSON.stringify(openNames) === JSON.stringify(openCards.map(x => x.name)) &&
          openCards.every(x => sameDue(calls.t, x)) &&
          calls.hash === '#find' &&
          (await pressedMode()) === 'すべての制度',
        { t: calls.t, openCards, hash: calls.hash }
      );
      // 受付中でない制度（通年を除く）は、カードと同じ状態のことばのあとに名前。通年は数だけ
      const others = all.filter(x => x.word !== '受付中' && x.word !== '通年');
      check(
        where,
        'かんたん応答「いま受付中の補助金は？」：これから・依頼済みの人だけ・受付終了などは、カードと同じ状態のことばで名前を。通年は数',
        others.every(x => calls.t.split('\n').some(l => l.startsWith(`${x.word}：`) && l.includes(x.name))) && calls.t.includes(`通年で受け付ける制度が${all.filter(x => x.word === '通年').length}件あります。`),
        { others, t: calls.t }
      );
      // 受付中の補助金（Jグランツ）が無ければ、実際の補助金を2つ写して受付中にし（cases.cjs の openGrant。地域とことばで絞れるように2つ）、
      // 作ったものを足したJグランツのファイルで答える文脈で、もう一度聞く
      let jgCalls = calls;
      let jgL = jgLine;
      let jgBack = null;
      let jgMade = null;
      if (!cases.real(jgLine)) {
        const jgrants = dataJson('programs/jgrants.json') || { items: [] };
        const g0 = cases.openGrant({ jgrants, programs: progs }, pinDay);
        const g1 = cases.openGrant({ jgrants: g0.files['programs/jgrants.json'], programs: progs }, pinDay, 1);
        jgMade = { item: g0.item, from: `${g0.from}・${g1.from}`, files: g1.files };
        jgBack = await useCase(jgMade.files);
        await visit('home', 'ホーム');
        jgCalls = await asked('いま受付中の補助金は？');
        jgL = /受付中の補助金（Jグランツ）は([\d,]+)件です。/.exec(jgCalls.t);
      }
      cases.ran(where, 'かんたん応答：受付中の補助金（Jグランツ）の数とボタン', jgMade ? jgMade.item : { id: jgLine ? `${jgLine[1]}件` : '-' }, '受付中の補助金（Jグランツ）が0件', jgMade && jgMade.from);
      check(where, 'かんたん応答「いま受付中の補助金は？」：受付中の補助金（Jグランツ）の数を言う（無ければ作る）', !!jgL, jgCalls.t.slice(0, 200));
      if (jgL) {
        const calls = jgCalls;
        const jgLine = jgL;
        check(where, 'かんたん応答：受付中の補助金（Jグランツ）は、数と、その一覧を開くボタン', calls.acts.includes('受付中の補助金を表示'), calls.acts);
        await openDock();
        await lastMsg().locator('.ch-acts .act', { hasText: '受付中の補助金を表示' }).click().catch(() => undefined);
        await modeOn('受付中の補助金');
        const jg = await jgCount();
        check(where, 'かんたん応答：Jグランツのボタンで「受付中の補助金」の一覧。答えの数と同じ数', (await pressedMode()) === '受付中の補助金' && jg === Number(jgLine[1].replace(/,/g, '')), { jg, said: jgLine[1] });
        await shot('chat-calls');
        // 読む人が一覧の上で、地域をえらび、ことば（はじめのカードの名前）を打つ：一覧が絞れ、ほかの画面へ行って戻っても、そのまま
        if (overlay) await closeDock();
        const area = await page.$$eval('#jgArea option', os => (os.find(o => o.value) || { value: '' }).value);
        await page.selectOption('#jgArea', area);
        const word = await page.locator('#fd-grants .k-rows > .fd-jg h3').first().textContent();
        await page.fill('#jgQ', word);
        const narrowed = await jgCount();
        await go('home');
        await go('find');
        const kept = { q: await page.inputValue('#jgQ').catch(() => null), area: await page.inputValue('#jgArea').catch(() => null), n: await jgCount() };
        check(
          where,
          'Jグランツの一覧で、読む人が地域とことばを入れると絞れる。ほかの画面へ行って戻っても、そのまま',
          !!area && narrowed < Number(jgLine[1].replace(/,/g, '')) && kept.q === word && kept.area === area && kept.n === narrowed,
          { area, word, narrowed, kept }
        );
        // そのあとで聞いて、答えのボタンを押す：ことばと地域を外した一覧（答えの数と同じ数）
        await visit('home', 'ホーム');
        const again = await asked('いま受付中の補助金は？');
        await lastMsg().locator('.ch-acts .act', { hasText: '受付中の補助金を表示' }).click();
        await modeOn('受付中の補助金');
        const said = (/受付中の補助金（Jグランツ）は([\d,]+)件です。/.exec(again.t) || [])[1];
        const opened = { q: await page.inputValue('#jgQ').catch(() => null), area: await page.inputValue('#jgArea').catch(() => null), n: await jgCount() };
        check(
          where,
          'かんたん応答（Jグランツの一覧で地域とことばを入れたあと）：Jグランツのボタンで開く一覧は、地域とことばを外す。答えの数と同じ数',
          !!said && opened.q === '' && opened.area === '' && opened.n === Number(said.replace(/,/g, '')),
          { said, opened }
        );
        await shot('chat-calls-jg-unfiltered');
      }
      if (jgBack) await jgBack();

      // 持続化補助金はまだ申し込める？：その制度のカードの「受付」と同じ文
      const jz = await asked('持続化補助金はまだ申し込める？');
      const jzNames = listed(jz.t);
      const jzRows = [];
      // 狭い画面では「AIに聞く」が本文にかぶさるので、閉じてからカードを開く
      if (overlay) await closeDock();
      for (const n of jzNames) {
        const card = page.locator(`#v-find [id="prog-${progs.find(p => p.name === n)?.id}"]`);
        await card.locator('.k-more-b[aria-expanded="false"]').click({ timeout: 5000 }).catch(() => undefined);
        const status = await card.locator('.fd-dl div', { has: page.locator('dt', { hasText: '受付' }) }).locator('dd').innerText({ timeout: 5000 }).catch(() => '');
        jzRows.push({ n, status, line: lineOf(jz.t, n) });
      }
      check(
        where,
        'かんたん応答「持続化補助金はまだ申し込める？」：その制度（同じ名前の型も）の、カードの「受付」と同じ文',
        jzRows.length > 0 && jzRows.every(r => r.n.includes('持続化補助金') && r.status && r.line.startsWith(`・${r.n}：${r.status.replace(/。$/, '')}`)) && jz.hash === '#find',
        { jzRows, hash: jz.hash }
      );

      /**
       * 立場で聞いた答えと、そのボタンで開いた「制度をさがす」の一覧をくらべる。開いた画面の表示（mode）と押された立場（aud。
       * 「あなたに合う制度」では null）が、そのボタンの指すものになるまで待ってから、見えているカードを読む（前の一覧のカードで決めない）。
       * 答えのはじめの行の数がカードの数と、答えの5件がはじめの5行と、同じ並び・同じ状態（設定で照合したカードは段階も）
       */
      const pressedAud = () => page.locator('#v-find .chips[aria-label="立場"] button[aria-pressed="true"]').innerText().catch(() => '');
      /** 開いている「あなたに合う制度」の、組の見出しの名前と数（対象外の見込みを除く） */
      const headCounts = async () => {
        const n = await sectionCounts(page);
        return ['now', 'cond', 'when', 'over']
          .filter(k => n[k])
          .map(k => `${FIT[k]} ${n[k]}件`)
          .join('、');
      };
      const saidN = t => Number((/は(\d+)件です/.exec(t.split('\n')[0]) || [])[1] || NaN);
      const sameAsPage = async (q, mode, aud) => {
        const a = await asked(q);
        await page
          .waitForFunction(
            ([m, au]) => {
              const pm = document.querySelector('#v-find .fd-modes button[aria-pressed="true"]');
              const pa = document.querySelector('#v-find .chips[aria-label="立場"] button[aria-pressed="true"]');
              return !!pm && pm.textContent.startsWith(m) && (au === null ? !pa : !!pa && pa.textContent.trim() === au) && !!document.querySelector('#v-find .fd-row');
            },
            [mode, aud],
            { timeout: 5000 }
          )
          .catch(() => undefined);
        const all = await cards();
        const first = all.slice(0, 5);
        const ok =
          a.hash === '#find' &&
          (await pressedMode()) === mode &&
          (aud === null || (await pressedAud()) === aud) &&
          all.length > 0 &&
          saidN(a.t) === all.length &&
          JSON.stringify(listed(a.t)) === JSON.stringify(first.map(x => x.name)) &&
          first.every(x => likeCard(a.t, mode === 'あなたに合う制度' ? x : { ...x, lv: '' })) &&
          // 組ごとの数（いま申請できそう 3件、…）は、開いた画面の見出しの数と同じ
          (mode !== 'あなたに合う制度' || a.t.split('\n')[0].endsWith(`（${await headCounts()}）。`));
        return { ...a, all, first, ok };
      };

      // 中小企業が申請できる補助金は？：設定がまだ → 立場だけ → 例でためす（事業者）
      const Q_BIZ = '中小企業が申請できる補助金は？';
      await page.evaluate(() => localStorage.removeItem('yukue.profile'));
      await page.reload();
      await page.waitForSelector('section.view');
      // 立場で聞く質問（設定がまだ）：開く画面は「すべての制度」でその立場を押した一覧
      for (const [q, aud] of [
        [Q_BIZ, '事業者・中小企業'],
        ['個人が使える給付は？', '個人'],
        ['子育て世帯が使える制度は？', '子育て世帯']
      ]) {
        await visit('home', 'ホーム');
        const r = await sameAsPage(q, 'すべての制度', aud);
        check(
          where,
          `かんたん応答「${q}」（設定がまだ）：答えの数とはじめの5件が、開いた「すべての制度 › ${aud}」の数・はじめの5行と同じ（並び・状態も）。立場だけで見ていると言う`,
          r.ok && r.t.includes('立場だけで見ています。'),
          { t: r.t, said: saidN(r.t), cards: r.all.length, first: r.first.map(x => x.name), hash: r.hash }
        );
      }
      // 立場だけ（マイページで「事業者」だけ）
      await visit('me', 'マイページ');
      if (overlay) await closeDock();
      await setField(page, 'kind', 'biz');
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('yukue.profile') || '{}').kind === 'biz');
      const stance = await sameAsPage(Q_BIZ, 'あなたに合う制度', null);
      check(
        where,
        'かんたん応答「中小企業が申請できる補助金は？」（立場だけ）：答えの数とはじめの5件が、開いた「あなたに合う制度」の数・はじめの5行と同じ（並び・段階・状態も）',
        stance.ok,
        { stance: stance.t, said: saidN(stance.t), cards: stance.all.length, first: stance.first }
      );
      // 例でためす（創業2年の個人事業主）
      await page.evaluate(() => localStorage.removeItem('yukue.profile'));
      await page.reload();
      await page.waitForSelector('section.view');
      await visit('me', 'マイページ');
      if (overlay) await closeDock();
      await page.locator('#v-me button', { hasText: '例でためす：創業2年の個人事業主' }).first().click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('yukue.profile') || '{}').kind === 'biz');
      const preset = await sameAsPage(Q_BIZ, 'あなたに合う制度', null);
      // 並びは、開いた画面のはじめの5行とくらべる（sameAsPage。段階ごとに並べるので、受付中のものが先とは限らない：lib/find.ts の orderMatches）
      check(
        where,
        'かんたん応答「中小企業が申請できる補助金は？」（例でためす：事業者）：その設定の「あなたに合う制度」と同じ数、はじめの5行と同じ並び・段階・状態（受付中のものは、カードと同じ締切）',
        preset.ok,
        { preset: preset.t, said: saidN(preset.t), cards: preset.all.length, presetCards: preset.first }
      );
      if (size.name === '1440' && scheme === 'light') console.log('  例でためす（事業者）の答えのはじめ：\n    ' + preset.t.split('\n').slice(0, 3).join('\n    '));
      await shot('chat-biz-preset');
      // 読む人が「すべての制度」で立場を押す（いちばん少ない立場）：その立場の制度だけになり、ほかの画面へ行って戻っても、そのまま
      if (overlay) await closeDock();
      await go('find');
      await page.locator('#v-find .fd-modes button', { hasText: 'すべての制度' }).click();
      await page.waitForSelector('#v-find .fd-aud');
      const auds = await page.$$eval('#v-find .fd-aud button', bs => bs.map(b => ({ v: b.dataset.v, t: b.textContent.trim() })).filter(x => x.v !== 'all'));
      const sizes = auds.map(a => ({ ...a, n: progs.filter(p => p.aud.includes(a.v)).length })).filter(a => a.n > 0 && a.v !== 'biz');
      const fewest = sizes.reduce((a, b) => (b.n < a.n ? b : a), sizes[0] || { v: '', t: '', n: 0 });
      if (fewest.v) await page.locator(`#v-find .fd-aud button[data-v="${fewest.v}"]`).click();
      const narrowed = (await cards()).length;
      await go('home');
      await go('find');
      const keptAud = { mode: await pressedMode(), aud: await pressedAud(), n: (await cards()).length };
      check(
        where,
        '「すべての制度」で、読む人が立場を押すと、その立場の制度だけ。ほかの画面へ行って戻っても、押した立場のまま',
        !!fewest.v && fewest.n < progs.length && narrowed === fewest.n && keptAud.mode === 'すべての制度' && keptAud.aud === fewest.t && keptAud.n === fewest.n,
        { fewest, narrowed, keptAud }
      );
      // そのあとで聞く：答えのボタンで開く「あなたに合う制度」は、立場で絞らない（答えと同じ数・はじめの5行）。「すべての制度」にもどすと、聞いた立場の一覧
      await visit('home', 'ホーム');
      const unAud = await sameAsPage(Q_BIZ, 'あなたに合う制度', null);
      if (overlay) await closeDock();
      await page.locator('#v-find .fd-modes button', { hasText: 'すべての制度' }).click();
      await page.waitForSelector('#v-find .fd-aud');
      const after = { aud: await pressedAud(), n: (await cards()).length, want: progs.filter(p => p.aud.includes('biz')).length };
      check(
        where,
        'かんたん応答「中小企業が申請できる補助金は？」（ほかの立場を押したあと）：開いた「あなたに合う制度」は立場で絞らず、答えの数とはじめの5件が同じ。「すべての制度」に切りかえると、聞いた立場（事業者・中小企業）の一覧',
        unAud.ok && after.aud === '事業者・中小企業' && after.n === after.want,
        { t: unAud.t, said: saidN(unAud.t), cards: unAud.all.length, first: unAud.first.map(x => x.name), after }
      );

      // 例でためす（子育て中の会社員）：個人・子育て世帯で聞けば「あなたに合う制度」、中小企業で聞けば「すべての制度 › 事業者・中小企業」で、カードは対象外の見込み
      await page.evaluate(() => localStorage.removeItem('yukue.profile'));
      await page.reload();
      await page.waitForSelector('section.view');
      await visit('me', 'マイページ');
      if (overlay) await closeDock();
      await page.locator('#v-me button', { hasText: '例でためす：子育て中の会社員' }).first().click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('yukue.profile') || '{}').kind === 'person');
      for (const q of ['個人が使える給付は？', '子育て世帯が使える制度は？']) {
        await visit('home', 'ホーム');
        const r = await sameAsPage(q, 'あなたに合う制度', null);
        check(
          where,
          `かんたん応答「${q}」（例でためす：子育て中の会社員）：答えの数とはじめの5件が、開いた「あなたに合う制度」の数・はじめの5行と同じ（並び・段階・状態も）`,
          r.ok && !r.t.includes('立場だけで見ています'),
          { t: r.t, said: saidN(r.t), cards: r.all.length, first: r.first.map(x => x.name) }
        );
      }
      await visit('home', 'ホーム');
      const other = await sameAsPage(Q_BIZ, 'すべての制度', '事業者・中小企業');
      const noCards = other.all.filter(x => x.lv === '対象外の見込み').length;
      check(
        where,
        'かんたん応答「中小企業が申請できる補助金は？」（例でためす：子育て中の会社員）：数とはじめの5件が「すべての制度 › 事業者・中小企業」と同じ。カードに「対象外の見込み」と出る数を言い、「立場だけで見ています」とは言わない',
        other.ok &&
          noCards > 0 &&
          other.t.split('\n')[1] === `マイページの立場は「個人」なので、画面では、${noCards === other.all.length ? 'どれも' : `このうち${noCards}件が`}「対象外の見込み」と出ます。` &&
          !other.t.includes('立場だけで見ています'),
        { t: other.t, noCards, cards: other.all.length }
      );
      await page.evaluate(() => localStorage.removeItem('yukue.profile'));
      await page.reload();
      await page.waitForSelector('section.view');

      // 最近の動き・意見募集・法案の答え：数は、ここで別の決まりで数えたものと同じ。開く「政策の動き」の件数と、えらんである条件・はじめの行も、答えと同じ
      {
        const ups = (dataJson('updates/latest.json') || { items: [] }).items;
        const num = s => Number(String(s).replace(/[^\d]/g, ''));
        /** 「政策の動き」の帯の件数・えらんでいる条件の札・一覧のはじめの5つの題 */
        const updatesShown = async () => {
          await page.waitForSelector('#v-updates .up-cnt', { timeout: 5000 }).catch(() => undefined);
          return page.evaluate(() => ({
            n: (document.querySelector('#v-updates .up-cnt') || { textContent: '' }).textContent,
            conds: [...document.querySelectorAll('#v-updates .up-conds .chip')].map(x => x.textContent.trim()),
            titles: [...document.querySelectorAll('#v-updates .feed article.up h3')].slice(0, 5).map(h => h.textContent.trim())
          }));
        };
        const flat = s => s.replace(/[\s\u200b]+/g, '');
        const rowsOf = t => t.split('\n').filter(l => l.startsWith('・'));

        // 話題：いまのデータで、いちばん多くの動きの題に入っていることば
        const [word] = ['年金', '介護', '食品', '電波', '住宅', '地震', '漁業', '鉄道', '外国人'].map(w => ({ w, n: ups.filter(u => u.title.includes(w)).length })).filter(x => x.n > 1).sort((a, b) => b.n - a.n);
        const newsLabel = 'かんたん応答「<話題>の最近のニュースは？」：題や説明にそのことばが入っている動きの数と、新しい行。答えのあとは、そのことばで絞った「政策の動き」で、件数・はじめの行が答えと同じ';
        if (!word) skip(where, newsLabel, '例のことばが2件以上の動きの題に入っていない');
        else {
          await visit('home', 'ホーム');
          const a = await asked(`${word.w}の最近のニュースは？`);
          const said = new RegExp(`^「${word.w}」が題や説明に入っている動きは([\\d,]+)件です（新しい順）。`).exec(a.t);
          const seen = await updatesShown();
          const lines = rowsOf(a.t);
          check(
            where,
            newsLabel,
            !!said && num(said[1]) >= word.n && num(seen.n) === num(said[1]) && seen.conds.some(c => c.includes(word.w)) && lines.length === Math.min(4, num(said[1])) && lines.every((l, i) => flat(l).includes(flat(seen.titles[i] || '？'))) && a.hash.startsWith('#updates/'),
            { word, t: a.t, seen, hash: a.hash }
          );
          await shot('chat-news');
          await noOverflow('かんたん応答（話題の最近の動き）');
        }

        // 意見募集：段階が意見募集で、締切がきょうより前でないもの
        const open = ups.filter(u => u.stage && u.stage.steps[u.stage.index] === '意見募集' && u.deadline && u.deadline >= pinDay).sort((a, b) => (a.deadline < b.deadline ? -1 : 1));
        await visit('home', 'ホーム');
        const op = await asked('いま意見を出せるものは？');
        check(
          where,
          'かんたん応答「いま意見を出せるものは？」：締切をまだ過ぎていない意見募集の数と、締切の近い順の行。画面は動かさず、「政策の動き」を「意見募集」で絞って開くボタン',
          (open.length ? op.t.startsWith(`いま意見を出せる意見募集（パブリック・コメント）は${open.length}件です（締切の近い順）。`) : op.t.startsWith('いま意見を出せる意見募集（パブリック・コメント）は、このサイトのデータにありません。')) &&
            rowsOf(op.t).length === Math.min(5, open.length) &&
            op.hash === '#home' &&
            op.acts[0] === '政策の動きを、「意見募集」で絞って表示',
          { t: op.t, open: open.length, acts: op.acts, hash: op.hash }
        );
        await openDock();
        await lastMsg().locator('.ch-acts .act', { hasText: '「意見募集」で絞って表示' }).first().click().catch(() => undefined);
        const calls2 = await updatesShown();
        check(where, 'かんたん応答：意見募集のボタンで、「意見募集」で絞った「政策の動き」（答えの数より少なくない。終わった募集と結果も並ぶ）', calls2.conds.some(c => c.includes('意見募集')) && num(calls2.n) >= open.length, calls2);

        // 法案：審議の途中のもの（止まったもの・成立したものを除く）
        const bills = ((dataJson('matters.json') || { items: [] }).items || []).filter(m => m.origin === 'bill' && m.id.startsWith('gian:'));
        const going = bills.filter(m => !m.stop && m.cur < m.steps.indexOf('成立'));
        await visit('home', 'ホーム');
        const bl = await asked('審議中の法案は？');
        check(
          where,
          'かんたん応答「審議中の法案は？」：審議の途中の法案の数を、このサイトに載せている法案の数の中で言う。画面は動かさない（成立した法律の一覧は出さない）',
          (going.length ? bl.t.startsWith(`いま審議中の法案は${going.length}件です（このサイトに載せている${bills.length}件の中`) && rowsOf(bl.t).length === Math.min(5, going.length) : /ありません/.test(bl.t)) && bl.hash === '#home',
          { t: bl.t, going: going.length, bills: bills.length, hash: bl.hash }
        );
        // 答えの文は、文節の切れ目でだけ折り、日付は曜日の前で行を分けない（「12月8日 / （火）」）
        const said = await lastMsg().evaluate(m => ({ dates: [...m.querySelectorAll('.bub .up-nw')].map(e => ({ t: e.textContent, lines: e.getClientRects().length })), cuts: m.querySelectorAll('.bub wbr').length }));
        check(
          where,
          'かんたん応答：答えの中の日付は、曜日の前で行を分けない（文節の切れ目に折れ目がある）',
          said.cuts > 0 && (!going.length || said.dates.some(d => /月\d+日（.）/.test(d.t))) && said.dates.every(d => d.lines === 1),
          { cuts: said.cuts, dates: said.dates.filter(d => d.lines !== 1).concat(said.dates.slice(0, 2)) }
        );
        await shot('chat-bills');
        await noOverflow('かんたん応答（法案のゆくえ）');

        // 大きさ：額の大きい順
        await visit('home', 'ホーム');
        const big = await asked('一番大きい補助金は？');
        const sized = (dataJson('programs/jgrants.json') || { items: [] }).items.filter(g => g.maxAmount);
        const top = /受付中の補助金・助成金は([\d,]+)件です。/.exec(big.t);
        check(
          where,
          'かんたん応答「一番大きい補助金は？」：受付中の補助金・助成金の数と、上限額の記録があるものを額の大きい順に。1件の申請の上限ではないことがあると言う',
          sized.length === 0 || (!!top && /（額の大きい順）/.test(big.t) && rowsOf(big.t).length > 1 && rowsOf(big.t).every(l => l.includes('上限 ')) && big.t.includes('1件の申請の上限ではなく')),
          { t: big.t }
        );
      }

      // 大きなデータ（事業の一覧 rs/index.json）を待つあいだ：手元のデータに当たらない話題（半導体）は、事業の一覧が届くのを待ってから答える。
      // 届かないあいだに「止める」：待つのをやめて、短い知らせ「止めました。」だけ（文は出ていない）。送信のボタンにもどる（ファイルは届いていないまま）。
      // 画面は動かさず、フォーカスは「AIに聞く」の中のまま。
      // 届かないまま聞くと、決まった長さ（local.ts の LATER_WAIT_MS）で待つのをやめ、「半導体」では絞っていないと言ってから、制度の一覧で答える。
      // ただし画面は動かさず、一覧は答えの下のボタンで開く。
      // 届いたあとは、さがすボタンを先に（止めた答えも、待ったあとの答えも、あとから変わらない）
      {
        const BIG = /\/data\/rs\/index\.json(\?|$)/;
        const held = [];
        await page.route(BIG, r => void held.push(r));
        // 読み込んだ事業の一覧は、ページが覚えている。読み直して、まだ読んでいないところから
        await page.reload();
        await page.waitForSelector('section.view');
        await visit('home', 'ホーム');
        const n = await count('.dock .msg.ai');
        const sent = page.waitForRequest(r => BIG.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
        await ask('半導体の支援は？');
        const waiting = await sent;
        // 待っているあいだは、何を待っているかを1行で言う（「考えています…」のままにしない。読み上げの欄にも同じ1行）
        const waitLine = page.locator('.dock .msg.ai').nth(n).locator('.ch-act');
        const waitNote = await waitLine.waitFor({ timeout: 3000 }).then(
          async () => ({ line: (await waitLine.innerText()).trim(), thinking: await page.locator('.dock .msg.ai').nth(n).locator('.bub.thinking').count(), status: ((await page.locator('.dock p.sr[role="status"]').textContent()) || '').trim() }),
          () => ({ line: '', thinking: -1, status: '' })
        );
        check(
          where,
          'かんたん応答「半導体の支援は？」：事業の一覧を待っているあいだは、「事業・支出先・国のデータを調べています」と1行で言う（「考えています…」は出さない。読み上げの欄にも同じ1行）',
          waitNote.line === '事業・支出先・国のデータを調べています' && waitNote.thinking === 0 && waitNote.status === waitNote.line,
          waitNote
        );
        await page.click('.dock .send[aria-label="止める"]', { timeout: 5000 }).catch(() => undefined);
        const back = await page.waitForSelector('.dock .send[aria-label="送信"]', { timeout: 5000 }).then(
          () => true,
          () => false
        );
        /** フォーカスが「AIに聞く」の中にあるか */
        const focusInDock = () => page.evaluate(() => !!document.querySelector('#dock') && document.querySelector('#dock').contains(document.activeElement));
        const stopMsg = page.locator('.dock .msg.ai').nth(n);
        const stopped = { waiting, back, held: held.length, note: await stopMsg.locator('.ch-note[data-kind="stopped"]').innerText().catch(() => ''), text: await stopMsg.locator('.bub').count(), line: await stopMsg.locator('.ch-act').count(), acts: await stopMsg.locator('.ch-acts .act').allInnerTexts(), hash: await hash(), focus: await focusInDock() };
        check(
          where,
          'かんたん応答「半導体の支援は？」：事業の一覧が届かないあいだに「止める」を押すと、待つのをやめて、短い知らせ「止めました。」だけ（「ここまでの答えです」と言わず、調べている1行も消える）。送信のボタンにもどり（ファイルは届いていないまま）、画面は動かさず、フォーカスは「AIに聞く」の中',
          waiting && back && held.length === 1 && stopped.note === '止めました。' && stopped.text === 0 && stopped.line === 0 && stopped.acts.length === 0 && stopped.hash === '#home' && stopped.focus,
          stopped
        );
        await shot('chat-stopped');
        // 届かないまま、もう一度聞く
        const late = await asked('半導体の支援は？');
        const lateMsg = page.locator('.dock .msg.ai').nth(n + 1);
        const lateFocus = await focusInDock();
        const dockOpen = (await count('#shell.dock-open')) === 1;
        check(
          where,
          'かんたん応答「半導体の支援は？」：事業の一覧が届かないままなら、決まった長さで待つのをやめ、「半導体」では絞っていないと言ってから、制度の一覧で答える（さがすボタンは出さない）。画面は動かさず（「AIに聞く」も開いたまま、フォーカスもその中）、答えの下に一覧を開くボタン',
          held.length === 1 &&
            /^「半導体」では、絞っていない一覧です。\s*制度の一覧で、/.test(late.t) &&
            !late.t.includes('決まった規則では答えられません') &&
            !late.acts.some(x => x.endsWith('で探す')) &&
            late.acts[0] === '制度をさがす を表示' &&
            late.hash === '#home' &&
            dockOpen &&
            lateFocus,
          { ...late, dockOpen, lateFocus }
        );
        await shot('chat-late');
        await noOverflow('待つ長さを過ぎた答え');
        // 一覧のボタンを押すと、「制度をさがす」のすべての制度
        await lateMsg.locator('.ch-acts .act', { hasText: '制度をさがす を表示' }).first().click().catch(() => undefined);
        await page.waitForSelector('section.view[data-view="find"]', { timeout: 5000 }).catch(() => undefined);
        check(where, 'かんたん応答「半導体の支援は？」（待つ長さを過ぎた答え）：「制度をさがす を表示」を押すと、「制度をさがす」のすべての制度', (await hash()) === '#find' && (await pressedMode()) === 'すべての制度', await hash());
        await visit('home', 'ホーム');
        // 止めていた事業の一覧を届けてから、止める決まりをはずす（先にはずすと、止めていた通信は、もう届けられない：Route is already handled）
        const arrived = page.waitForResponse(r => BIG.test(r.url()), { timeout: 15000 }).then(
          () => true,
          () => false
        );
        for (const r of held.splice(0)) await r.continue();
        await page.unroute(BIG);
        // 事業の一覧を使う答えが出たときには、届いたファイルは読み終わっている（そのあとで、前の答えが画面を動かしていないかを見る）
        const now = await asked('半導体の支援は？');
        const lateAfter = { acts: await lateMsg.locator('.ch-acts .act').allInnerTexts(), t: (await lateMsg.locator('.bub').last().textContent()) || '' };
        check(
          where,
          'かんたん応答「半導体の支援は？」：事業の一覧が届いたあとは、さがすボタンを先に。止めた答えは止めたまま、待つ長さを過ぎた答えもそのまま（あとから画面を動かさない）',
          (await arrived) &&
            now.acts[0] === '「半導体」で探す' &&
            now.hash === '#home' &&
            (await stopMsg.locator('.ch-note[data-kind="stopped"]').count()) === 1 &&
            (await stopMsg.locator('.ch-acts .act').count()) === 0 &&
            JSON.stringify(lateAfter.acts) === JSON.stringify(late.acts) &&
            lateAfter.t === late.t,
          { now, lateAfter }
        );
      }

      // 答えられない質問：画面は動かさず、そう1行と、打ったことばでさがすボタン。押すと #search/<ことば> で、当たりがある
      for (const [q, w] of [
        ['半導体の事業は？', '半導体 事業'],
        ['三菱重工業にいくら払った？', '三菱重工業'],
        ['物価高', '物価高'],
        ['令和9年度予算はいまどの段階？', '令和9年度予算'],
        // 終わりの「の支出」をのぞくと1字しか残らないときは、のぞかないことばで。「への支払い」は「への支出」と同じくのぞく
        ['国の支出は？', '国 支出'],
        ['NTTデータへの支払いは？', 'NTTデータ']
      ]) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        check(
          where,
          `かんたん応答「${q}」：答えられないと1行で言い、画面は動かさない。ボタンは「「${w}」で探す」だけ`,
          a.t === `この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「${w}」でさがせます。` && a.hash === '#home' && JSON.stringify(a.acts) === JSON.stringify([`「${w}」で探す`]),
          a
        );
        // ボタンが無ければ押さない（そのときは、下の確かめが失敗する）
        if (a.acts.length) {
          await inLast('.ch-acts .act').first().click();
          await page.waitForSelector('section.view[data-view="search"]', { timeout: 5000 }).catch(() => undefined);
          // さがした結果がそろうまで（欄がそのことばになり、「すべて」の数から、読み込み中の印の + が無くなるまで）
          await page
            .waitForFunction(w => (document.querySelector('#sxQ') || {}).value === w && /^[\d,]+件$/.test((document.querySelector('#sx-k-all .n') || {}).textContent || ''), w, { timeout: 15000 })
            .catch(() => undefined);
        }
        const hits = await page.evaluate(() => Number(((document.querySelector('#sx-k-all .n') || {}).textContent || '').replace(/[^\d]/g, '')) || 0);
        check(where, `「「${w}」で探す」を押すと、さがすの画面（#search/${w}）で、当たりがある`, (await hash()) === `#search/${w}` && hits > 0, { hash: await hash(), hits });
        if (w === '半導体 事業') await shot('chat-unknown-search');
      }

      // 規則の知らない話題と、制度・動きを聞くことば：一覧を答えにせず、話題のことばでさがすボタンを先に、一覧を開くボタンを2つめに。画面は動かさない
      for (const [q, w, second] of [
        ['半導体の支援は？', '半導体', '制度をさがす を表示'],
        ['半導体に関する最近の動きは？', '半導体', '政策の動きを表示'],
        ['児童手当の予算は？', '児童手当', '制度をさがす を表示'],
        // かなをまじえた話題も、動きを聞けば読む
        ['働き方改革の動きは？', '働き方改革', '政策の動きを表示'],
        ['電通への支出は？', '電通', null]
      ]) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        const want = [`「${w}」で探す`, ...(second ? [second] : [])];
        check(
          where,
          `かんたん応答「${q}」：一覧や制度の説明を答えにせず、画面は動かさない。ボタンは「「${w}」で探す」${second ? `、2つめに「${second}」` : 'だけ'}`,
          a.t === `この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「${w}」でさがせます。` && a.hash === '#home' && JSON.stringify(a.acts) === JSON.stringify(want),
          a
        );
        if (w === '半導体' && second === '制度をさがす を表示') {
          await shot('chat-handoff');
          // 2つめのボタンで、制度の一覧が開く
          await lastMsg().locator('.ch-acts .act', { hasText: second }).click().catch(() => undefined);
          await page.waitForSelector('section.view[data-view="find"]', { timeout: 5000 }).catch(() => undefined);
          check(where, `「${second}」を押すと、「制度をさがす」のすべての制度`, (await hash()) === '#find' && (await pressedMode()) === 'すべての制度', await hash());
        }
        if (w === '児童手当' || w === '電通') {
          await visit('home', 'ホーム');
          const again = await asked(q);
          if (again.acts.length) await inLast('.ch-acts .act').first().click();
          await page.waitForSelector('section.view[data-view="search"]', { timeout: 5000 }).catch(() => undefined);
          await page
            .waitForFunction(w => (document.querySelector('#sxQ') || {}).value === w && /^[\d,]+件$/.test((document.querySelector('#sx-k-all .n') || {}).textContent || ''), w, { timeout: 15000 })
            .catch(() => undefined);
          const hits = await page.evaluate(() => Number(((document.querySelector('#sx-k-all .n') || {}).textContent || '').replace(/[^\d]/g, '')) || 0);
          check(where, `「「${w}」で探す」を押すと、さがすの画面（#search/${w}）で、当たりがある`, (await hash()) === `#search/${w}` && hits > 0, { hash: await hash(), hits });
        }
      }
      // 話題や地域で補助金を聞く（chat/grantTopic.ts）：答えの数と行は、答えといっしょに開いた「受付中の補助金（Jグランツ）」の一覧
      // （同じことば・同じ地域で絞ったもの）と同じ。ことばと地域は、いまのデータにあるものから
      {
        const rowsIn = t => t.split('\n').filter(l => l.startsWith('・'));
        const jgList = async () => ({
          mode: await pressedMode(),
          q: await page.inputValue('#jgQ').catch(() => null),
          area: await page.inputValue('#jgArea').catch(() => null),
          n: await jgCount(),
          names: await page.$$eval('#fd-grants .k-rows > .fd-jg h3', es => es.map(e => e.textContent.trim()))
        });
        const byArea = {};
        for (const g of (dataJson('programs/jgrants.json') || { items: [] }).items) if (/^(?:北海道|東京都|京都府|大阪府|.{2,3}県)$/.test(g.area) && !g.procedure) byArea[g.area] = (byArea[g.area] || 0) + 1;
        const pref = Object.keys(byArea).sort((a, b) => byArea[b] - byArea[a] || (a < b ? -1 : 1))[0];
        let topics = 0;
        for (const [w, area] of [['省エネ', ''], ['設備', ''], ['観光', ''], ['導入', ''], ...(pref ? [[pref, pref]] : [])]) {
          if (!area && topics === 2) continue;
          await visit('home', 'ホーム');
          const a = await asked(`${w}の補助金は？`);
          // 1件も無いとき・答えの数えたものだけが並ぶ絞り方が無いときは、一覧を開かない
          if (!area && a.hash !== '#find') continue;
          if (!area) topics++;
          await page.waitForSelector('#fd-grants .k-rows > .fd-jg', { timeout: 5000 }).catch(() => undefined);
          const l = await jgList();
          const said = Number(((/(?:は|が)([\d,]+)件です（/.exec(a.t.split('\n')[0]) || [])[1] || '').replace(/,/g, '')) || 0;
          const rows = rowsIn(a.t);
          // 一覧に並ばない「このサイトで確かめた制度」もあれば、その内わけを言う。行にも、締切の順で入る
          const [, inList = '', ownN = '0'] = /このうち([\d,]+)件は受付中の補助金（Jグランツ）、([\d,]+)件はこのサイトで確かめた制度です。/.exec(a.t) || [];
          let k = 0;
          for (const r of rows) if (r.startsWith(`・${l.names[k]}`)) k++;
          check(
            where,
            `かんたん応答「${w}の補助金は？」：数と行は、開いた「受付中の補助金（Jグランツ）」の一覧（${area ? '同じ地域' : '同じことば'}で絞ったもの）と同じ数・同じ並び。ほかの一覧を答えにしない`,
            a.hash === '#find' && l.mode === '受付中の補助金' && l.q === (area ? '' : w) && l.area === area && said > 0 && (inList ? Number(inList.replace(/,/g, '')) : said) === l.n && said === l.n + Number(ownN) && rows.length === Math.min(5, said) && rows.length - k <= Number(ownN) && !a.t.includes('制度の一覧で'),
            { t: a.t.slice(0, 400), hash: a.hash, said, inList, ownN, k, mode: l.mode, q: l.q, area: l.area, n: l.n, names: l.names.slice(0, 5) }
          );
          await noOverflow(`話題の答え（${w}）`);
          if (topics === 1 && !area) await shot('chat-topic');
        }
        if (!topics) skip(where, 'かんたん応答：話題で補助金を聞いたときの数と一覧', '受付中の補助金（Jグランツ）に、題に「省エネ」「設備」「観光」「導入」のどれかが入ったものだけの答えが無い');
        if (!pref) skip(where, 'かんたん応答：地域で補助金を聞いたときの数と一覧', '1つの都道府県だけが対象の、受付中の補助金（Jグランツ）が無い');
        // 1件も無い話題：無いと言い、画面は動かさず、話題を外した一覧を答えにしない。サイトのほかの所に当たれば、さがすボタンを先に
        let none = 0;
        for (const w of ['買い物弱者', '半導体', '宇宙']) {
          await visit('home', 'ホーム');
          const a = await asked(`${w}の補助金は？`);
          if (!a.t.split('\n')[0].includes('このサイトのデータにありません')) continue;
          none++;
          const find = a.acts[0] === `「${w}」で探す`;
          check(
            where,
            `かんたん応答「${w}の補助金は？」（題や対象に「${w}」の入った補助金が無い）：無いと言い、画面は動かさない。話題を外した一覧は、押したときだけ`,
            a.hash === '#home' && !rowsIn(a.t).length && !a.t.includes('制度の一覧で') && a.acts.length === (find ? 2 : 1) && a.acts[a.acts.length - 1] === '制度をさがす を表示' && a.t.includes('の出てくるものは、下のボタンで、サイトの中をさがせます。') === find,
            a
          );
          if (!find) continue;
          await inLast('.ch-acts .act').first().click();
          await page.waitForSelector('section.view[data-view="search"]', { timeout: 5000 }).catch(() => undefined);
          await page
            .waitForFunction(w => (document.querySelector('#sxQ') || {}).value === w && /^[\d,]+件$/.test((document.querySelector('#sx-k-all .n') || {}).textContent || ''), w, { timeout: 15000 })
            .catch(() => undefined);
          const hits = await page.evaluate(() => Number(((document.querySelector('#sx-k-all .n') || {}).textContent || '').replace(/[^\d]/g, '')) || 0);
          check(where, `「「${w}」で探す」を押すと、さがすの画面（#search/${w}）で、当たりがある`, (await hash()) === `#search/${w}` && hits > 0, { hash: await hash(), hits });
        }
        if (!none) skip(where, 'かんたん応答：1件も無い話題で補助金を聞いたとき', '「買い物弱者」「半導体」「宇宙」のどれも、題や対象に入った補助金がある');
        // 前の名前で聞く：いまの名前を先に言い、その制度で答える。名前が変わったことを書いた公式のページも、出典に
        const old = progs.find(x => (x.aka || []).length);
        if (!old) skip(where, 'かんたん応答：前の名前で制度を聞いたとき', '前の名前（aka）のある制度がデータに無い');
        else {
          const k = old.aka[0];
          await visit('home', 'ホーム');
          const a = await asked(`${k.name}はいくら？`);
          const srcs = await inLast('.ch-src a').evaluateAll(as => as.map(x => x.getAttribute('href')));
          check(
            where,
            `かんたん応答「${k.name}はいくら？」：いまの名前（${k.now}）を先に言い、その制度で答える。名前が変わったことを書いた公式のページを、出典に出す`,
            a.t.startsWith(`「${k.name}」は、いまは「${k.now}」という名前です。\n${old.name}は、`) && srcs.includes(k.src.url),
            { t: a.t.slice(0, 200), srcs }
          );
        }
      }
      // さがすことばが2字に満たないときは、さがすボタンを出さない
      for (const q of ['の', 'は？']) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        check(where, `かんたん応答「${q}」：答えられないと1行で言い、さがすボタンは出さない（1字ではさがさない）。画面は動かさない`, a.t === 'この質問には、決まった規則では答えられません。' && a.acts.length === 0 && a.hash === '#home', a);
      }
      // 話題のことばでないもの（時・ようす・一覧そのものを言う語、制度の名前）を聞いたときは、答えられないと言わず、さがすボタンも出さない。
      // 時やようすで一覧を絞っていなければ、先にそう言う。制度のお金を聞いても、使うお金（予算・支出）でなければ、制度の説明
      for (const [q, head] of [
        ['今週の動きは？', '聞かれた話題や条件では、絞っていない一覧です。\n最近の動きです。'],
        ['人気の補助金は？', '聞かれた話題や条件では、絞っていない一覧です。\n制度の一覧で、'],
        ['児童手当はいくら出る？', '児童手当は、'],
        ['出産育児一時金はいくら出ますか？', '出産育児一時金は、']
      ]) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        check(where, `かんたん応答「${q}」：「${head.replace('\n', ' ')}」と答え、答えられないとは言わない。さがすボタンを出さない`, a.t.startsWith(head) && !a.t.includes('決まった規則では答えられません') && !a.acts.some(x => x.endsWith('で探す')), a);
      }

      // 質問の例：その画面のデータから答えない画面では出さない。「このサイトについて」は入れた情報の扱いだけ（答えられる）
      for (const [h, name, want] of [
        [`project/${PROJECT.id}`, '事業', []],
        [`payee/${PAYEE.id}`, '支出先', []],
        ['projects', '事業と支出先', []],
        [`search/${encodeURIComponent('物価高')}`, 'さがす', []],
        ['about', 'このサイトについて', ['入れた情報は何に使われるの？']]
      ]) {
        await visit(h, name);
        const sugg = await page.locator('.dock .sugg button').allInnerTexts();
        check(where, `質問の例：「${name}」の画面では${want.length ? `「${want.join('」「')}」` : '出さない'}`, JSON.stringify(sugg) === JSON.stringify(want), sugg);
        // 質問の例が無い画面では、列そのものを出さない（入力欄の上に、線だけの空の帯を残さない）
        const band = await page.evaluate(() => [...document.querySelectorAll('.dock .sugg')].map(e => Math.round(e.getBoundingClientRect().height)));
        check(where, `質問の例の列：「${name}」の画面では${want.length ? '1列' : '空の帯も出さない'}`, want.length ? band.length === 1 && band[0] > 0 : band.length === 0, band);
        for (const q of want) {
          const a = await asked(q);
          check(where, `質問の例「${q}」に、決まった規則で答える（答えられない、と言わない）`, a.t.length > 0 && !a.t.startsWith('この質問には、決まった規則では答えられません。'), a.t.slice(0, 80));
          // 「このサイトについて」の質問の例は、その画面の「設定とプライバシー」と同じことなので、画面を動かさずに答える（マイページへ連れて行かない）
          if (h === 'about') check(where, `質問の例「${q}」（このサイトについて）：画面は動かさず、マイページへのボタンも出さない`, a.hash === '#about' && a.acts.length === 0, { hash: a.hash, acts: a.acts });
        }
      }
    }
    /*
     * 動きの段階：データに段階があるときだけ言う（収集の規則は、題か説明に段階を言うことばがあるときと、閣議で決めた案件にだけ段階を付ける：
     * collector/src/classify.ts。前は、分からない制度の発表にも「検討」を付け、かんたん応答も「（制度・検討）」「いまの段階は「検討」です。」と言っていた）。
     * 段階の無い制度の発表は「いまの段階は…」の文も、空のかっこも出さない。閣議で決めた・了解した制度の案件（説明が「…の閣議で決定されました。」）は、
     * データの段階の呼び名で言い、決める前の段階（検討・意見募集）は言わない（どの案件も見るのは 1440px・ライトだけ。ほかは1件）
     */
    {
      const updates = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/updates/latest.json'), 'utf8'));
      const items = updates.items;
      const bareReal = cases.real(items.find(u => !u.noise && u.type === 'system' && !u.stage && !u.qa));
      // 題に「」がある閣議の案件は、上の確かめ（題に「」の入った閣議の案件）で聞いているので、ここでは除く
      const cabinetReal = cases.reals(items.filter(u => !u.noise && u.sourceId === 'kakugi' && u.type === 'system' && cases.CABINET_DECIDED.test(u.summary) && !/[「」]/.test(u.title)));
      // データに無い種類は、実際の動きを写して作り（cases.cjs の bareSystem・decidedKakugi）、作ったものを足した動きのファイルで答える文脈で聞く
      let upd = updates;
      const made = [];
      const build = fn => {
        const b = fn({ updates: upd });
        upd = b.files['updates/latest.json'];
        made.push(b);
        return b;
      };
      const bareC = bareReal ? null : build(d => cases.bareSystem(d));
      const cabinetC = cabinetReal.length ? null : build(d => cases.decidedKakugi(d));
      const bare = bareC ? bareC.item : bareReal;
      const cabinet = cabinetC ? [cabinetC.item] : cabinetReal;
      cases.ran(where, 'かんたん応答：段階の無い制度の発表', bare, 'データに、段階の無い制度の発表（ふだん外す発表を除く）が無い', bareC && bareC.from);
      cases.ran(where, 'かんたん応答：閣議で決めた制度の案件の段階', cabinet[0], 'データに、閣議で決めた・了解した制度の案件（ふだん外す発表を除く）が無い', cabinetC && cabinetC.from);
      const stageBack = made.length ? await useCase({ 'updates/latest.json': upd }) : null;
      {
        await ask(`「${bare.title}」をわかりやすく説明して`);
        await idle();
        const a = await lastMsg().innerText();
        check(where, 'かんたん応答：段階の無い制度の発表には、段階を言わない（「いまの段階は」も空のかっこも無い）', a.includes(bare.summary || bare.title) && !a.includes('段階') && !/（）|「」/.test(a), a.slice(0, 200));
      }
      {
        const said = [];
        for (const u of size.name === '1440' && scheme === 'light' ? cabinet : cabinet.slice(0, 1)) {
          await ask(`「${u.title}」をわかりやすく説明して`);
          await idle();
          const a = await lastMsg().innerText();
          const m = /いまの段階は「(.+?)」です。/.exec(a);
          said.push({ id: u.id, data: u.stage ? u.stage.label : null, said: m ? m[1] : null });
        }
        // 属する案件がその段階にまだ着いていなければ「…に向けて進行中」（lib/updates.ts の updateStage。政策の動きの行と同じことば）
        const wrong = said.filter(s => !s.said || (s.said !== s.data && s.said !== `${s.data}に向けて進行中`) || /^(検討|意見募集)/.test(s.said));
        check(where, `かんたん応答：閣議で決めた制度の案件の段階は、データの呼び名で、決める前の段階ではない（${said.length}件）`, said.length > 0 && wrong.length === 0, wrong);
      }
      await noOverflow('かんたん応答（動きの段階）');
      if (stageBack) await stageBack();
    }
    /*
     * 手続きのことばだけ（「見直し」）で「…が決まったら教えて」と聞くと、どの案件の名前でもないので、案件は決めずに、そのことばで待ち受ける
     * （chat/watch.ts の processOnly と PROCESS_ONLY_LINE。前は、題に「見直し」のある法律案の1件をウォッチに足していた）。
     * 足したものは、保存したウォッチでも待ち受けで、案件は増えない
     */
    {
      const before = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch') || '{}').matters || []);
      await ask('見直しが決まったら教えて');
      await idle();
      const lines = (await lastMsg().innerText()).split('\n').map(x => x.trim()).filter(Boolean);
      const head = lines.findIndex(x => x.endsWith('：「見直し」'));
      check(
        where,
        'かんたん応答「見直しが決まったら教えて」：手続きのことばだけなので、案件は決めずに「見直し」で待ち受け、そう言う',
        head >= 0 && /^(待ち受けに足しました|すでに、近い条件で待ち受けています)：「見直し」$/.test(lines[head]) && lines[head + 1] === '手続きや段階のことばだけで、どの案件の名前でもないので、案件は決めずに、このことばで待ち受けます。' && !lines.some(x => x.startsWith('ウォッチに足しました')),
        lines.slice(0, 4)
      );
      // 保存は少しあとになることがあるので、待ち受けに入るまで待ってから読む
      await page.waitForFunction(() => (JSON.parse(localStorage.getItem('yukue.watch') || '{}').conds || []).some(c => c.q === '見直し'), null, { timeout: 5000 }).catch(() => undefined);
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch') || '{}'));
      check(
        where,
        'かんたん応答「見直しが決まったら教えて」：保存したウォッチに「見直し」の待ち受けが入り、案件は増えない',
        (saved.conds || []).some(c => c.q === '見直し') && (saved.matters || []).length === before.length,
        { conds: (saved.conds || []).map(c => c.q), matters: (saved.matters || []).map(m => m.id), before: before.map(m => m.id) }
      );
      await noOverflow('かんたん応答（手続きのことばだけの待ち受け）');
    }
    /*
     * 審議が止まった法案（否決・審議未了・本院議了・参議院議了・議決不要など：docs/derive.md）をウォッチして、カードの「その後は？」で聞くと、
     * ウォッチのカードの「審議の状況」の欄と同じく、記録だけを言う（「…は、11月6日に衆議院で否決されました。いまの状況は「本院議了」です。」）。
     * 次の段階も、次の節目も、いまの段階も言わない。未定の点が1つも無ければ、未定の点のことも言わない（chat/watch.ts。lib/watch.ts の stoppedRecord）。
     * 見る法案は、決まった番号ではなく、そのときのデータから選ぶ（止まった印 stop のあるものを先に。いまの状況は、そのことばで言う）
     */
    {
      const items = (dataJson('matters.json') || { items: [] }).items;
      const recorded = x => {
        const st = stopOf(x);
        return !!st && st.idx != null && !/撤回|廃案/.test(st.label);
      };
      const candidates = items.filter(x => /^gian:/.test(x.id) && recorded(x));
      const m = candidates.find(x => (x.stop || '').trim()) || candidates[0];
      const label = 'かんたん応答：ウォッチした、審議が止まった法案の「その後は？」は、記録だけを言い、次の段階も次の節目も（未定の点が無ければ、未定の点のことも）言わない';
      if (!m) skip(where, label, '実データ（matters.json）に、否決・審議未了・本院議了・参議院議了・議決不要などで止まったことを記録した法案が無い');
      else {
        const year = new Date(NOW + 9 * HOUR_MS).toISOString().slice(0, 4);
        const DONE_BY = /(?:提出|付託|可決|否決|修正|議決|公布)$/;
        /** 答えの1行め：止まったことを記録した出来事とその日、審議状況のことば。題はかぎかっこで囲む（chat/watch.ts の titleOf） */
        const firstOf = st => {
          const e = st.idx != null ? m.events[st.idx] : null;
          // 日付は、文と一覧の日の形（「12月14日（月）」。年がちがえば年から：docs/dates.md）
          const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec((e && e.date) || '');
          const day = ymd ? forms.dayText(e.date, `${year}-01-01`) : null;
          const told = e && day && e.text !== st.label ? `${day}に${e.text}${DONE_BY.test(e.text) ? 'されました' : 'となりました'}` : null;
          return told ? `「${m.title}」は、${told}。いまの状況は「${st.label}」です。` : `「${m.title}」の、いまの状況は「${st.label}」です。`;
        };
        const first = firstOf(stopOf(m));
        // 保存したウォッチに足し（ほかのものはそのまま）、読み込み直す
        await page.evaluate(entry => {
          const w = JSON.parse(localStorage.getItem('yukue.watch') || '{}');
          const ms = (w.matters || []).filter(x => x.id !== entry.id);
          localStorage.setItem('yukue.watch', JSON.stringify({ conds: [], deadlines: [], follow: [], ...w, matters: [...ms, entry] }));
        }, { id: m.id, cur: m.cur, title: m.title });
        await page.reload();
        await go('watch');
        await closeDock();
        // 「その後は？」は、行を開いた中にある
        const card = `li[id="wm-${m.id}"]`;
        await page.waitForSelector(card, { timeout: 15000 });
        await page.locator(`${card} .k-act button[aria-expanded="false"]`).click();
        const before = await count('.dock .msg.ai');
        await page.locator(`${card} button:has-text("その後は")`).click();
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
        await idle();
        const a = await lastMsg().innerText();
        const quiet = !(m.open && m.open.length);
        check(
          where,
          `${label}（#watch/${m.id}：「${first}」）`,
          a.includes(first) && !/(?:不要|議了|未了|廃案|撤回)されました|次の段階|次の節目|時期の目安|この先の段階|いま「|」の段階です。/.test(a) && (!quiet || !/未定/.test(a)),
          { first, stop: m.stop, open: m.open, a: a.slice(0, 400) }
        );
        await noOverflow('かんたん応答（審議が止まった法案のその後）');
      }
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
    check(where, 'ホームの聞く欄の下の1行も、質問はAIの提供元にも送ると言う（送らない設定を、送るとは言わない）', (await homeSays()) === HOME_UP_LINE, await homeSays());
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
    check(where, '画面が動く（届いた操作）', (await hash()) === useHash('social'), await hash());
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
    check(where, '同じ画面で待っていて画面が動いた答えには、動かしていないという知らせを出さない', (await inLast('.ch-note').count()) === 0, await inLast('.ch-note').allInnerTexts());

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
    // 文が届いてから止めたときは、「ここまでの答えです」まで（文が1字も無いときの短い知らせは、かんたん応答の「止める」で見る）
    const stopNote = await inLast('.ch-note[data-kind="stopped"]').allInnerTexts();
    check(where, '止めたことを知らせる（届いた文があるので「止めました。ここまでの答えです。」）', stopNote.length === 1 && stopNote[0] === '止めました。ここまでの答えです。', stopNote);

    // 答え（と操作）が届く前に、読む人がほかの画面へ行っていた：画面は動かさない。答えの文が「画面に開きました」と言っても、
    // 答えの下に、動かしていないことを1行で言う（知らせの欄）。フォーカスは動かさず、ボタンで開ける
    {
      const CHAT = /\/api\/chat$/;
      const held = [];
      let heldNow = () => {};
      const isHeld = new Promise(r => (heldNow = r));
      await page.route(CHAT, r => {
        held.push(r);
        heldNow();
      });
      await ask(Q.actionSearch);
      await isHeld;
      // 読む人は、ほかの画面へ（狭い画面では「AIに聞く」を閉じてから。そのあと開いて、答えを待つ）
      if (overlay) await closeDock();
      await go('updates');
      await openDock();
      const focusOf = () => page.evaluate(() => {
        const a = document.activeElement;
        return a ? `${a.tagName}#${a.id}.${a.className}` : '';
      });
      const focusBefore = await focusOf();
      // 待っているあいだの「考えています…」も .bub なので、文の .bub だけを数える（届いた文で1つふえる）
      const answers = await count('.dock .msg.ai .bub:not(.thinking)');
      for (const r of held.splice(0)) await r.continue();
      await page.unroute(CHAT);
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai .bub:not(.thinking)').length > k, answers, { timeout: 20000 });
      await idle();
      const stayed = {
        hash: await hash(),
        text: await inLast('.bub').innerText().catch(() => ''),
        // 知らせの種類は、画面を動かさなかったこと（stayed。止めたこと stopped とは別の種類で、見た目は同じ控えめなもの）
        note: await inLast('.ch-note[data-kind="stayed"]').allInnerTexts(),
        // 見た目は、止めたときの知らせと同じ（同じ所に stopped の知らせを並べて、色をくらべる）
        quiet: await inLast('.ch-note[data-kind="stayed"]')
          .evaluate(e => {
            const t = e.cloneNode(true);
            t.dataset.kind = 'stopped';
            e.after(t);
            const a = getComputedStyle(e);
            const b = getComputedStyle(t);
            const same = a.borderLeftColor === b.borderLeftColor && a.backgroundColor === b.backgroundColor && a.color === b.color;
            t.remove();
            return same;
          })
          .catch(() => false),
        acts: await inLast('.ch-acts .act').allInnerTexts(),
        focusBefore,
        focus: await focusOf()
      };
      check(
        where,
        '答えが届く前にほかの画面へ行っていたら、画面は動かさない。答えの文が「画面に開きました」と言っても、答えの下に「ほかの画面をご覧になっていたので、画面は動かしていません。下のボタンで開けます。」と1行（知らせの種類は stayed、見た目は止めたときと同じ）。さがすボタンは残り、フォーカスは動かない',
        stayed.hash === '#updates' &&
          stayed.text.includes('画面に開きました') &&
          stayed.note.length === 1 &&
          stayed.note[0] === STAYED_NOTE &&
          stayed.quiet &&
          stayed.acts.length === 1 &&
          stayed.acts[0].includes(PAYEE.name) &&
          stayed.focus === stayed.focusBefore,
        stayed
      );
      await shot('chat-stayed');
      await noOverflow('画面を動かさなかった答え');
      await lastMsg().locator('.ch-acts .act').first().click();
      await page.waitForFunction(w => decodeURIComponent(location.hash) === '#search/' + w, PAYEE.name, { timeout: 5000 }).catch(() => undefined);
      check(where, '画面を動かさなかった答えの、さがすボタンで、さがす画面が開く', (await hash()) === `#search/${PAYEE.name}`, await hash());
      await openDock();
    }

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
      check(where, 'ホームの聞く欄の下の1行も、設定の要約も送ると言う', (await homeSays()) === UP_PROFILE_LINE, await homeSays());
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
      // 切りかえも、保存できないときはそう言い、保存できるようになったら「もう一度保存する」で残る（ほかの保存するものは checks/keep.cjs の again）
      if (overlay) await closeDock();
      await go('me');
      await page.evaluate(() => {
        window.__put = Storage.prototype.setItem;
        Storage.prototype.setItem = () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
      });
      await page.check('#pf-ai');
      const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.profile')).sendToAi === true);
      const lost = { on: await page.locator('#pf-ai').isChecked(), mark: await count('.keep-mark'), says: (await text('#me-keep .k-text')).includes('保存できていません（設定）'), stored: await stored() };
      await page.evaluate(() => (Storage.prototype.setItem = window.__put));
      await page.click('.keep-mark');
      await page.click('.keep-pane button:has-text("もう一度保存する")');
      await page.waitForSelector('.keep-mark', { state: 'detached' });
      check(where, '切りかえを保存できないと、そう言う（画面ではオンのまま）。「もう一度保存する」で残る', lost.on && lost.mark === 1 && lost.says && !lost.stored && (await stored()) && (await page.locator('#pf-ai').isChecked()), lost);
      await page.uncheck('#pf-ai');
      await openDock();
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
    check(where, '届かない：ホームの聞く欄の下の1行も、同じ', (await homeSays()) === DOWN_LINE, await homeSays());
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
    check(where, '鍵がない：ホームの聞く欄の下の1行も、同じ', (await homeSays()) === DOWN_LINE, await homeSays());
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
    check(where, 'かんたん応答の答えでも、画面が動く', (await hash()) === useHash('defense'), await hash());
    await noOverflow('かんたん応答に切りかえ');
    await shot('chat-fallback');
    // かんたん応答に切りかわった質問でも、大きなデータ（事業の一覧 rs/index.json）を待つあいだは、何を待っているかを1行で言う
    // （「考えています…」のままにしない）。届いたら1行は消え、答えは、かんたん応答が代わりに答えたもの
    {
      const BIG = /\/data\/rs\/index\.json(\?|$)/;
      const held = [];
      await page.route(BIG, r => void held.push(r));
      // 読み込んだ事業の一覧は、ページが覚えている。それを使わない画面（ホーム）で読み直して、まだ読んでいないところから
      await go('home');
      await page.reload();
      await page.waitForSelector('section.view[data-view="home"]');
      await openDock();
      await page.waitForSelector('.dock .ch-state', { timeout: 10000 }).catch(() => undefined);
      const n = await count('.dock .msg.ai');
      const sent = page.waitForRequest(r => BIG.test(r.url()), { timeout: 15000 }).then(() => true, () => false);
      await ask('半導体の補助金は？');
      const waiting = await sent;
      const waitLine = page.locator('.dock .msg.ai').nth(n).locator('.ch-act');
      const waitNote = await waitLine.waitFor({ timeout: 3000 }).then(
        async () => ({ line: (await waitLine.innerText()).trim(), thinking: await page.locator('.dock .msg.ai').nth(n).locator('.bub.thinking').count() }),
        () => ({ line: '', thinking: -1 })
      );
      check(
        where,
        '鍵がない：かんたん応答に切りかわった質問でも、事業の一覧を待っているあいだは、「事業・支出先・国のデータを調べています」と1行で言う（「考えています…」は出さない）',
        waiting && waitNote.line === '事業・支出先・国のデータを調べています' && waitNote.thinking === 0,
        { waiting, ...waitNote }
      );
      await shot('chat-fallback-waiting');
      // 止めていた事業の一覧を届けてから、止める決まりをはずす（先にはずすと、止めていた通信は、もう届けられない）
      const arrived = page.waitForResponse(r => BIG.test(r.url()), { timeout: 15000 }).then(() => true, () => false);
      for (const r of held.splice(0)) await r.continue();
      await page.unroute(BIG);
      await idle();
      const after = { arrived: await arrived, line: await page.locator('.dock .msg.ai').nth(n).locator('.ch-act').count(), by: await byMark() };
      check(
        where,
        '鍵がない：事業の一覧が届いたら、調べている1行は消え、答えのいちばん上に「かんたん応答」と、代わりに答えたこと',
        after.arrived && after.line === 0 && !!after.by && after.by.by === 'local' && after.by.fallback === FALLBACK_NOTE,
        after
      );
    }
    if (overlay) await closeDock();
    await go('connect');
    check(where, 'AIとつなぐ：公開していないと言う', await notHosted(), await text('#cn-hosted'));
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
