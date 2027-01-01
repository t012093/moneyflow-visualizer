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
 * 質問の例は（はじめの1問までは）横に流れる1列で、キーボードで移ると全部見える。質問の例を Enter で押すと、フォーカスは「AIに聞く」の中（入力欄）に移る（1440px でも）。
 * 「AIとつなぐ」の最初の画面の、文の字数も出す。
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
const cases = require('./lib/cases.cjs');
const { pinFrom } = require('./lib/pin.cjs');
const { STEP } = require('./lib/steps.cjs');
const { setField } = require('./lib/settings.cjs');
const { progRules, stopOf, plainWord, saidDone, DIET_WORDS, staleAt, staleLineOf } = require('./lib/kit.cjs');
const { namer } = require('./checks/shared/bills.cjs');
const { openAllRows, readRows, sectionCounts, FIT, LV_WORD } = require('./checks/shared/programs.cjs');
const { wipeAll } = require('./checks/shared/records.cjs');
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
const UP_LINE = '質問は、AIの会社（Anthropic）にも送ります。設定は送りません。';
const UP_PROFILE_LINE = '質問と設定の要約を、AIの会社（Anthropic）にも送ります。';
/** ホームの聞く欄の下の1行（AIにつながり、設定を送らないとき。設定のことは、送るときだけ言う） */
const HOME_UP_LINE = '質問は、AIの会社（Anthropic）にも送ります。';
const FALLBACK_NOTE = 'AIにつながらないため、代わりに答えました。';
/** 答え（の操作）が届いたとき、ほかの画面にいたので画面を動かさなかった答えの知らせ（texts.ts の NOTE.stayed） */
const STAYED_NOTE = 'ほかの画面をご覧になっていたので、画面は動かしていません。上のボタンで開けます。';
const PAYEE = { id: '7010005013337', name: '全国健康保険協会' };
/**
 * 答えの操作で使いみちを開いたときのアドレス。サーバーの show_flow も、かんたん応答も { kind: 'flow', id: 使いみち, drill: true } を送り、
 * 画面は、その使いみちのページ（#flow/<使いみち>。内訳の図もそこにある）を開く
 */
const useHash = id => '#flow/' + id;
const PROJECT = { id: '002304', name: '保険料等交付金に必要な経費（年金特別会計健康勘定）' };
/** 「AIに聞く」の「いま見ている画面」の1行（chat/screen.ts の screenLabel）。AIにも送る（番号で、その1件を調べられるように） */
const PROJECT_AT = `事業 › ${PROJECT.name}（予算事業ID ${PROJECT.id}）`;
const PAYEE_AT = `支出先 › ${PAYEE.name}（法人番号 ${PAYEE.id}）`;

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

const HOUR_MS = 3600 * 1000;
/** 画面に出すデータ（public/data）のファイル。無ければ null */
const dataJson = p => {
  try {
    return JSON.parse(fs.readFileSync(path.join(WEB, 'public/data', p), 'utf8'));
  } catch {
    return null;
  }
};
/** 画面に出すデータ（public/data）のファイルの字。無ければ '' */
const dataText = p => {
  try {
    return fs.readFileSync(path.join(WEB, 'public/data', p), 'utf8');
  } catch {
    return '';
  }
};
/**
 * 手元の4種類（政策の動き・案件・制度と補助金・予算の項目）のどのファイルにも無く、国の事業の一覧（rs/index.json）にはある話題：かんたん応答が、事業の一覧が
 * 届くのを待ってから答えることば。記録は増えていくので、1つに決めておかず、いまのデータから選ぶ（「半導体」は、法律の「何が変わるか」に出てきて、待たずに
 * 答えるようになった）。選べなければ undefined（使う所で、確かめの失敗にする）
 */
const laterTopic = () => {
  const near = ['updates/latest.json', 'matters.json', 'programs/curated.json', 'programs/jgrants.json', 'budget/fy2026.json', 'calendar.json', 'briefing.json'].map(dataText).join('\n');
  const projects = dataText('rs/index.json');
  return ['文化財', '航空機', '国立公園', '養殖', '地熱', '再生医療', '造船', 'ロボット'].find(w => !near.includes(w) && projects.includes(w));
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
    await page.keyboard.press('Enter');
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
 * 載せている情報が古いとき（集めてから7日を過ぎた）は、動き・補助金の答えが、いつまでのものかを先に言い、「最近」「いま」と言い切らない
 * （chat/asOf.ts）。その言い方を、台本の側の決まり（lib/kit.cjs の staleAt・staleLineOf）から作る。新しければ、ふだんの言い方
 */
function agedWords(today) {
  const data = { updates: dataJson('updates/latest.json'), jgrants: dataJson('programs/jgrants.json'), matters: dataJson('matters.json') };
  const oldMoves = staleAt(data.updates.generatedAt, today);
  const oldGrants = data.jgrants && staleAt(data.jgrants.generatedAt, today);
  return {
    oldMoves,
    oldGrants,
    /** 動きを並べる答えの、はじめの1行（改行つき） */
    lead: oldMoves ? `${staleLineOf(data, today, false)}\n` : '',
    /** 受付中の補助金（Jグランツ）の数の行 */
    grantsLine: oldGrants
      ? new RegExp(`${oldGrants.day}までに集めた補助金（Jグランツ）のうち、いま受付中は([\\d,]+)件です。そのあとに始まった補助金は、入っていません。`)
      : /受付中の補助金（Jグランツ）は([\d,]+)件です。/
  };
}

async function runOne(browser, c, size, scheme, where) {
  const BASE = site(c.name) + '/';
  /** 今日（画面の時計の日。日本時間） */
  const pinDay = new Date(NOW + 9 * HOUR_MS).toISOString().slice(0, 10);
  const { oldMoves, oldGrants, lead, grantsLine } = agedWords(pinDay);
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
  /** 質問の例（はじめの1問の前）：狭い画面では横に流れる1列。キーボードで移ると、その例が全部見える。広い画面では、どれも欄の中に収まる */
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
      check(where, '端で切れて見えている質問の例を押すと、その質問を送る', (await count('.dock .msg.user')) === users + 1 && (await page.locator('.dock .msg.user .bub').last().innerText()) === q2, q2);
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
    check(where, '質問の例を Enter で押すと、その質問を送り、フォーカスは「AIに聞く」の中（入力欄）に移る', (await page.locator('.dock .msg.user .bub').last().innerText()) === q && at.inDock && at.id === 'q', { q, at });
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
      check(where, 'キーボードで質問の例に移ってから、ほかの質問の例を指やマウスで押すと、その質問を送り、フォーカスは入力欄へ（body へ落ちない）', n >= 2 && (await page.locator('.dock .msg.user .bub').last().innerText()) === q2 && at2 === 'q', { n, q2, at2 });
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
    check(where, 'AIとつなぐ：はじめに数で見せる', tiles.includes(`公開のURL${hosted ? 'あり' : 'なし'}`) && tiles.includes(`道具${tools.length}種類`) && tiles.includes(`つなぎ方${hosted ? 2 : 1}通り`), tiles);
    check(where, 'AIとつなぐ：公開していないと言うのは、公開のURLがないときだけ', (await notHosted()) === !hosted, await text('#cn-hosted'));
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
    check(where, '「くわしく」：答えられること、このブラウザーの外へは送らない', more.includes('このブラウザーの外へは送りません') && !/提供元|AIの会社|Anthropic/.test(more), more);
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
     * つらいこと・困りごとの相談先（src/chat/urgent.ts）：番号は、押すと電話をかけられるリンク（字は、文のまま）。指で押す画面では 44px 以上で、となりの番号と
     * 重ならない。画面は動かさない。ほかの答えの数や金額は、リンクにしない
     */
    {
      check(where, '相談先のほかの答えでは、文の中の数をリンクにしない', (await inLast('.bub a').count()) === 0, undefined);
      for (const q of ['いじめのことで相談したい', 'もう限界']) {
        const at = await hash();
        await ask(q);
        await idle();
        const t = await inLast('.bub').innerText();
        const tel = await inLast('.bub a').evaluateAll(as =>
          as.map(a => {
            const r = a.getBoundingClientRect();
            return { t: a.textContent, href: a.getAttribute('href'), name: a.getAttribute('aria-label') || '', rows: a.getClientRects().length, box: [r.left, r.top, r.right, r.bottom].map(Math.round) };
          })
        );
        const said = t.match(/0120-[\d-]+|11[09]番/g) || [];
        check(
          where,
          `「${q}」：書いてある番号は、どれも、押すと電話をかけられる（${said.length}件）。画面は動かさない`,
          said.length >= 3 && JSON.stringify(tel.map(x => x.t)) === JSON.stringify(said) && tel.every(x => x.href === 'tel:' + x.t.replace(/\D/g, '') && x.name.startsWith(x.t) && x.rows === 1) && (await hash()) === at,
          { said, tel }
        );
        const over = tel.flatMap((a, i) => tel.slice(i + 1).filter(b => a.box[0] < b.box[2] && b.box[0] < a.box[2] && a.box[1] < b.box[3] - 1 && b.box[1] < a.box[3] - 1).map(b => [a.t, b.t]));
        if (overlay) check(where, `「${q}」：番号の押すところは 44px 以上で、となりの番号と重ならない`, tel.every(x => x.box[3] - x.box[1] >= 43 && x.box[2] - x.box[0] >= 24) && over.length === 0, { over, tel });
        check(where, `「${q}」：答えのあとに、質問の例（お金や政策のこと）を並べない`, (await count('.dock .sugg button')) === 0, await count('.dock .sugg button'));
        await noOverflow(`相談先の答え（${q}）`);
        await shot(q === 'もう限界' ? 'chat-help-life' : 'chat-help-school');
      }
      // 読み取れない文の終わりに、相談先を1行添えただけのとき（困りごととは限らない）：番号は押せて、質問の例も並べる
      await ask('たんすの引き出しが引っかかって開かない');
      await idle();
      const aside = await inLast('.bub a').evaluateAll(as => as.map(a => a.getAttribute('href')));
      const left = await count('.dock .sugg button');
      check(where, '読み取れない文に相談先を1行添えたとき：番号は押すと電話をかけられ、質問の例も並べる', aside.length > 0 && aside.every(h => h.startsWith('tel:0120')) && left > 0, { aside, left });
    }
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
      check(where, 'ふつうの Enter は送る（改行もそのまま）', (await users()) === n0 + 1 && (await page.locator('.dock .msg.user .bub').last().innerText()) === '防衛費は\n何に使われているの？' && (await page.locator('#q').inputValue()) === '', await page.locator('.dock .msg.user .bub').last().innerText());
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
     *   規則の知らない話題と、制度・動きを聞くことば（「半導体の補助金は？」）、制度に使うお金（「児童手当の予算は？」）、支出先への支出（「電通への支出は？」）：
     *     一覧や制度の説明を答えにせず、画面は動かさない。話題のことばでさがすボタンを先に、一覧を開くボタンを2つめに。「の」「は？」には、さがすボタンを出さない。
     *     「国の支出は？」は「国 支出」で、「NTTデータへの支払いは？」は「NTTデータ」でさがす
     *   話題が、打ったままのひとつながりのことばでないとき（今週・人気・働き方改革・買い物弱者）と、制度の「いくら出る？」：
     *     いままでどおりの答え（答えられないとは言わず、さがすボタンも出さない）
     *   手元のデータに当たらない話題で、事業の一覧（rs/index.json）を待っているあいだ：「止める」で待つのをやめ、短い知らせ「止めました。」だけ
     *     （答えの文は出ていないので「ここまでの答えです」とは言わない）。届かないままなら、決まった長さで待つのをやめ、いままでどおりの答え（制度の一覧）。
     *     ただし、待ったあとの答えは画面を動かさず、一覧はボタンで開く（フォーカスは「AIに聞く」の中のまま）
     *   質問の例：事業の一覧・さがすでは出さない（線だけの空の帯も出さない）。1つの事業・支出先では、その1件のこと（名前を言わずに聞ける）。「このサイトについて」は、答えられる1つだけで、答えても画面は動かさない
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
      const rules = progRules(pinDay);
      /** 行のいちばん左（いつまで）の文と、データから、その制度の状態のことば。締切の無い制度は、行のいちばん左にあることば（「通年」「春と秋」「入学時など」）のまま */
      const wordOf = (p, when) => {
        const year = p.short?.when ?? '通年';
        return (
          /^受付終了|^締切を過ぎました/.exec(when)?.[0] ??
          (rules.isCutPastP(p) ? '依頼済みの人だけ' : p.status === 'soon' ? 'これから' : p.status !== 'always' ? '受付中' : when.startsWith(year) ? year : `（行に「${year}」が無い）`)
        );
      };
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
            return { name: p.name, lv: LV_WORD[r.lv] ?? '', word: wordOf(p, r.when), always: p.status === 'always', left, day: left ? r.when.slice(left.length) : '' };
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
      const jgLine = grantsLine.exec(calls.t);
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
      // 受付中でない制度（締切の無いものを除く）は、カードと同じ状態のことばのあとに名前。締切の無い制度は数だけ（「春と秋」などの行が混ざれば「通年など」）
      const others = all.filter(x => x.word !== '受付中' && !x.always);
      const yearly = all.filter(x => x.always);
      const yearWord = yearly.some(x => x.word !== '通年') ? '通年など' : '通年';
      check(
        where,
        'かんたん応答「いま受付中の補助金は？」：これから・依頼済みの人だけ・受付終了などは、カードと同じ状態のことばで名前を。通年は数',
        others.every(x => calls.t.split('\n').some(l => l.startsWith(`${x.word}：`) && l.includes(x.name))) && calls.t.includes(`このほか、${yearWord}で受け付ける制度が${yearly.length}件あります。`),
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
        jgL = grantsLine.exec(jgCalls.t);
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
        // えらぶと「全国と〈県〉」。地域で絞れることを見るので、「〈県〉だけ」にする
        await page.locator('#v-find .fd-area .chips button', { hasText: `${area}だけ` }).click();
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
        const said = (grantsLine.exec(again.t) || [])[1];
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
      const pressedAud = () => page.locator('#v-find .fd-aud button[aria-pressed="true"]').innerText().catch(() => '');
      /** 開いている「あなたに合う制度」の、組の見出しの名前と数（対象外の見込みを除く） */
      const headCounts = async () => {
        const n = await sectionCounts(page);
        return ['now', 'cond', 'when', 'over']
          .filter(k => n[k])
          .map(k => `${FIT[k]} ${n[k]}件`)
          .join('、');
      };
      /** 答えのはじめの行の数。設定とくらべた答えは、組ごとの数の合計 */
      const saidN = t => {
        const sum = /とくらべた結果は、(.+)です。$/.exec(t.split('\n')[0]);
        return sum ? [...sum[1].matchAll(/ (\d+)件/g)].reduce((n, m) => n + Number(m[1]), 0) : Number((/は(\d+)件です/.exec(t.split('\n')[0]) || [])[1] || NaN);
      };
      const sameAsPage = async (q, mode, aud) => {
        const a = await asked(q);
        await page
          .waitForFunction(
            ([m, au]) => {
              const pm = document.querySelector('#v-find .fd-modes button[aria-pressed="true"]');
              const pa = document.querySelector('#v-find .fd-aud button[aria-pressed="true"]');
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
          (mode !== 'あなたに合う制度' || a.t.split('\n')[0].endsWith(`とくらべた結果は、${await headCounts()}です。`));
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

      // 大きなデータ（事業の一覧 rs/index.json）を待つあいだ：手元のデータに当たらない話題（laterTopic）は、事業の一覧が届くのを待ってから答える。
      // 届かないあいだに「止める」：待つのをやめて、短い知らせ「止めました。」だけ（文は出ていない）。送信のボタンにもどる（ファイルは届いていないまま）。
      // 画面は動かさず、フォーカスは「AIに聞く」の中のまま。
      // 届かないまま聞くと、決まった長さ（local.ts の LATER_WAIT_MS）で待つのをやめ、前の回と同じ答え。ただし画面は動かさず、一覧は答えの下のボタンで開く。
      // 届いたあとは、さがすボタンを先に（止めた答えも、待ったあとの答えも、あとから変わらない）
      {
        const LATER_WORD = laterTopic();
        check(where, '手元のデータに無く、事業の一覧にはある話題が、いまのデータから選べる（次の確かめに使う）', !!LATER_WORD, LATER_WORD);
        const Q_LATER = `${LATER_WORD}に関する最近の動きは？`;
        const BIG = /\/data\/rs\/index\.json(\?|$)/;
        const held = [];
        await page.route(BIG, r => void held.push(r));
        // 読み込んだ事業の一覧は、ページが覚えている。読み直して、まだ読んでいないところから
        await page.reload();
        await page.waitForSelector('section.view');
        await visit('home', 'ホーム');
        const n = await count('.dock .msg.ai');
        const sent = page.waitForRequest(r => BIG.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
        await ask(Q_LATER);
        const waiting = await sent;
        // 待っているあいだは、何を待っているかを1行で言う（「考えています…」のままにしない。読み上げの欄にも同じ1行）
        const waitLine = page.locator('.dock .msg.ai').nth(n).locator('.ch-act');
        const waitNote = await waitLine.waitFor({ timeout: 3000 }).then(
          async () => ({ line: (await waitLine.innerText()).trim(), thinking: await page.locator('.dock .msg.ai').nth(n).locator('.bub.thinking').count(), status: ((await page.locator('.dock p.sr[role="status"]').textContent()) || '').trim() }),
          () => ({ line: '', thinking: -1, status: '' })
        );
        check(
          where,
          `かんたん応答「${Q_LATER}」：事業の一覧を待っているあいだは、「事業・支出先・国のデータを調べています」と1行で言う（「考えています…」は出さない。読み上げの欄にも同じ1行）`,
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
          `かんたん応答「${Q_LATER}」：事業の一覧が届かないあいだに「止める」を押すと、待つのをやめて、短い知らせ「止めました。」だけ（「ここまでの答えです」と言わず、調べている1行も消える）。送信のボタンにもどり（ファイルは届いていないまま）、画面は動かさず、フォーカスは「AIに聞く」の中`,
          waiting && back && held.length === 1 && stopped.note === '止めました。' && stopped.text === 0 && stopped.line === 0 && stopped.acts.length === 0 && stopped.hash === '#home' && stopped.focus,
          stopped
        );
        await shot('chat-stopped');
        // 届かないまま、もう一度聞く
        const late = await asked(Q_LATER);
        const lateMsg = page.locator('.dock .msg.ai').nth(n + 1);
        const lateFocus = await focusInDock();
        const dockOpen = (await count('#shell.dock-open')) === 1;
        check(
          where,
          `かんたん応答「${Q_LATER}」：事業の一覧が届かないままなら、決まった長さで待つのをやめ、「いま調べきれませんでした」と先に言ってから、最近の動き（ボタンは、さがすを先に、一覧を2つめに）。画面は動かさず（「AIに聞く」も開いたまま、フォーカスもその中）、答えの下に一覧を開くボタン`,
          held.length === 1 &&
            late.t.startsWith(`${lead}「${LATER_WORD}」ということばは、いま調べきれませんでした。かわりに、${lead ? 'その時点で新しい動き' : '最近の動き'}を並べます。`) &&
            /\n・(?:\d{4}年)?\d+月\d+日（.）/.test(late.t) &&
            !late.t.includes('決まった規則では答えられません') &&
            late.acts[0] === `「${LATER_WORD}」でさがす` &&
            late.acts[1] === '政策の動きを表示' &&
            late.hash === '#home' &&
            dockOpen &&
            lateFocus,
          { ...late, dockOpen, lateFocus }
        );
        await shot('chat-late');
        await noOverflow('待つ長さを過ぎた答え');
        // 一覧のボタンを押すと、「政策の動き」のすべての動き
        await lateMsg.locator('.ch-acts .act', { hasText: '政策の動きを表示' }).first().click().catch(() => undefined);
        await page.waitForSelector('section.view[data-view="updates"]', { timeout: 5000 }).catch(() => undefined);
        check(where, `かんたん応答「${Q_LATER}」（待つ長さを過ぎた答え）：「政策の動きを表示」を押すと、「政策の動き」`, (await hash()) === '#updates', await hash());
        await visit('home', 'ホーム');
        // 止めていた事業の一覧を届けてから、止める決まりをはずす（先にはずすと、止めていた通信は、もう届けられない：Route is already handled）
        const arrived = page.waitForResponse(r => BIG.test(r.url()), { timeout: 15000 }).then(
          () => true,
          () => false
        );
        for (const r of held.splice(0)) await r.continue();
        await page.unroute(BIG);
        // 事業の一覧を使う答えが出たときには、届いたファイルは読み終わっている（そのあとで、前の答えが画面を動かしていないかを見る）
        const now = await asked(Q_LATER);
        const lateAfter = { acts: await lateMsg.locator('.ch-acts .act').allInnerTexts(), t: (await lateMsg.locator('.bub').last().textContent()) || '' };
        check(
          where,
          `かんたん応答「${Q_LATER}」：事業の一覧が届いたあとは、さがすボタンを先に。止めた答えは止めたまま、待つ長さを過ぎた答えもそのまま（あとから画面を動かさない）`,
          (await arrived) &&
            now.acts[0] === `「${LATER_WORD}」でさがす` &&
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
          `かんたん応答「${q}」：答えられないと1行で言い、画面は動かさない。ボタンは「「${w}」でさがす」だけ`,
          a.t === `この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「${w}」でさがせます。` && a.hash === '#home' && JSON.stringify(a.acts) === JSON.stringify([`「${w}」でさがす`]),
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
        check(where, `「「${w}」でさがす」を押すと、さがすの画面（#search/${w}）で、当たりがある`, (await hash()) === `#search/${w}` && hits > 0, { hash: await hash(), hits });
        if (w === '半導体 事業') await shot('chat-unknown-search');
      }

      // 規則の知らない話題と、制度・動きを聞くことば：一覧を答えにせず、話題のことばでさがすボタンを先に、一覧（か、その制度）を開くボタンを2つめに。画面は動かさない
      for (const [q, w, second, text] of [
        [
          '半導体の補助金は？',
          '半導体',
          '「制度をさがす」を表示',
          `名前や説明に「半導体」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。${oldGrants ? `補助金は、${oldGrants.day}までに集めたものです。` : ''}\n下のボタンで、政策の動きや国の事業を「半導体」でさがせます。`
        ],
        ['半導体に関する最近の動きは？', '半導体', '政策の動きを表示'],
        ['児童手当の予算は？', '児童手当', 'この制度を開く'],
        ['電通への支出は？', '電通', null]
      ].map(([q, w, second, text]) => [q, w, second, text || `この質問には、決まった規則では答えられません。下のボタンで、サイトの中を「${w}」でさがせます。`])) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        const want = [`「${w}」でさがす`, ...(second ? [second] : [])];
        check(
          where,
          `かんたん応答「${q}」：一覧や制度の説明を答えにせず、画面は動かさない。ボタンは「「${w}」でさがす」${second ? `、2つめに「${second}」` : 'だけ'}`,
          a.t === text && a.hash === '#home' && JSON.stringify(a.acts) === JSON.stringify(want),
          a
        );
        if (w === '半導体' && second === '「制度をさがす」を表示') {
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
          check(where, `「「${w}」でさがす」を押すと、さがすの画面（#search/${w}）で、当たりがある`, (await hash()) === `#search/${w}` && hits > 0, { hash: await hash(), hits });
        }
      }
      // さがすことばが2字に満たないときは、さがすボタンを出さない
      for (const q of ['の', 'は？']) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        check(where, `かんたん応答「${q}」：答えられないことと、何なら答えられるかを言い、さがすボタンは出さない（1字ではさがさない）。画面は動かさない`, a.t === 'この質問には、決まった規則では答えられません。答えられるのは、国の予算と税金、政策の動き、制度と補助金のことです。' && a.acts.length === 0 && a.hash === '#home', a);
      }
      // 話題が、打ったままのひとつながりのことばでないとき（時・ようす・一覧そのものを言う語、かなで切れることば、制度の名前）は、
      // 答えられないと言わず、さがすボタンも出さない（いままでどおりの答え）。制度のお金を聞いても、使うお金（予算・支出）でなければ、制度の説明
      const newMoves = lead ? `${lead}その時点で新しい動きです。` : '最近の動きです。';
      for (const [q, head] of [
        ['今週の動きは？', newMoves],
        ['人気の補助金は？', '制度の一覧で、'],
        ['働き方改革の動きは？', newMoves],
        ['買い物弱者の補助金は？', '制度の一覧で、'],
        ['児童手当はいくら出る？', '児童手当は、'],
        ['出産育児一時金はいくら出ますか？', '出産育児一時金は、']
      ]) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        check(where, `かんたん応答「${q}」：「${head.slice(lead && head.startsWith(lead) ? lead.length : 0)}」と答え、答えられないとは言わない。さがすボタンを出さない`, a.t.startsWith(head) && !a.t.includes('決まった規則では答えられません') && !a.acts.some(x => x.endsWith('でさがす')), a);
      }

      // 聞かれたことに答えて、そのページを開く（かなの「すくない」・税率がいつ変わるか・国の予算の全体・2つをならべた質問・前の答えの続き）
      for (const [q, head, h] of [
        ['一番すくないのは？', '使いみちでいちばん小さいのは', null],
        ['消費税いつまで1%？', '', '#updates/curated:vat'],
        ['国の予算はいくら', '国の予算（', '#flow'],
        ['防衛費は教育費の何倍？', '', '#home'],
        ['全部消したい', 'マイページの「すべて消す」で、', '#home']
      ]) {
        await visit('home', 'ホーム');
        const a = await asked(q);
        const at = await hash();
        check(where, `かんたん応答「${q}」：聞かれたことに答え${h === '#home' ? '、画面は動かさない（ボタンだけ）' : 'て、そのページを開く'}`, a.t.startsWith(head) && !a.t.includes('決まった規則では答えられません') && (h ? at === h : at.startsWith('#flow/')) && a.acts.length > 0, { ...a, at });
      }
      await visit('home', 'ホーム');
      await asked('児童手当いくら');
      {
        const a = await asked('条件は？');
        check(where, 'かんたん応答「児童手当いくら」のあとの「条件は？」：開いている児童手当の、公式ページに書かれている条件。画面は動かさない', a.t.startsWith('児童手当は、') && a.t.includes('公式ページに書かれている条件') && (await hash()) === '#find/jidou', a);
        await shot('chat-followup');
      }

      // 質問の例：その画面のデータから答えない画面では出さない。「このサイトについて」は入れた情報の扱いだけ（答えられる）。
      // 1つの事業・支出先を開いているときは、その1件のこと（「いま見ている画面」の1行も、その名前と番号）
      for (const [h, name, want] of [
        [`project/${PROJECT.id}`, PROJECT_AT, ['この事業は何をしているの？', '予算はいくら？', 'どこに支払っている？']],
        [`payee/${PAYEE.id}`, PAYEE_AT, ['いくら受け取った？', '何の事業で受け取った？']],
        ['projects', '事業と支出先', []],
        [`search/${encodeURIComponent('物価高')}`, 'さがす', []],
        ['about', 'このサイトについて', ['入れた情報は何に使われるの？']]
      ]) {
        await visit(h, name);
        check(where, `「いま見ている画面」の1行：${name}`, (await page.locator('.dock .ctx b').textContent()) === name, await page.locator('.dock .ctx b').textContent());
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
          // 事業・支出先：名前を言わなくても、開いている1件のことを答える。画面は動かさない
          const one = h.startsWith('project/') ? PROJECT : h.startsWith('payee/') ? PAYEE : null;
          if (one) check(where, `質問の例「${q}」（${name}）：開いている1件のことを答え、画面は動かさない`, a.hash === `#${h}` && a.t.includes(q === 'どこに支払っている？' ? '支出先は、' : q === '何の事業で受け取った？' ? '支払った事業は、' : one.name), { hash: a.hash, t: a.t.slice(0, 200) });
        }
      }
      // 答えのボタンで支出先を開くと、続けて聞いた「いくら受け取った？」は、その支出先のこと
      {
        await visit(`project/${PROJECT.id}`, PROJECT_AT);
        const paid = await asked('支出先は？');
        const first = page.locator('.dock .msg.ai').last().locator('.ch-acts .act').first();
        const opens = /^「(.+)」を開く$/.exec(paid.acts[0] || '')?.[1] ?? '';
        await first.click().catch(() => undefined);
        await page.waitForSelector('#v-payee .pj-title', { timeout: 10000 }).catch(() => undefined);
        await openDock();
        const got = await asked('いくら受け取った？');
        check(where, 'かんたん応答「支出先は？」のボタンで支出先を開き、続けて「いくら受け取った？」と聞くと、その支出先のことを答える', !!opens && /^#payee\/\d{13}$/.test(got.hash) && got.t.includes(`「${opens}」への支出額として、`), { opens, ...got, t: got.t.slice(0, 200) });
        await shot('chat-payee');
      }

      // 制度を開いた中の「条件を「AIに聞く」で見る」：サーバーが無いので「AIに確認」とは言わない。条件の行で答え、開いている制度の画面は動かさない
      {
        await visit('find/jidou', '制度をさがす');
        const btn = page.locator('#v-find button:has-text("条件を「AIに聞く」で見る")').first();
        await btn.waitFor({ timeout: 8000 }).catch(() => undefined);
        const n = await count('.dock .msg.ai');
        const before = await hash();
        if (overlay) await closeDock();
        await btn.click({ timeout: 5000 }).catch(() => undefined);
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, n, { timeout: 8000 }).catch(() => undefined);
        await idle();
        const t = (await lastMsg().locator('.bub').last().textContent()) || '';
        check(
          where,
          '制度を開いた中の「条件を「AIに聞く」で見る」：公式ページに書かれている条件を1行ずつ答え、開いている制度の画面のまま',
          t.startsWith('児童手当は、') && t.includes('公式ページに書かれている条件：\n・') && t.includes('\n・担当：') && before === '#find/jidou' && (await hash()) === before && (await count('#v-find button:has-text("条件をAIに確認")')) === 0,
          { t: t.slice(0, 200), before, hash: await hash() }
        );
      }
      // マイページの「すべて消す」：「AIに聞く」のやりとりも消え、はじめのあいさつだけになる
      {
        await visit('me', 'マイページ');
        const had = await count('.dock .msg');
        if (overlay) await closeDock();
        await wipeAll(page);
        await page.waitForFunction(() => /すべて消しました/.test((document.querySelector('#me-keep .me-msg') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => undefined);
        const saidWiped = await text('#me-keep .me-msg');
        await openDock();
        const left = { msgs: await count('.dock .msg'), user: await count('.dock .msg.user'), said: saidWiped };
        check(where, '「すべて消す」で、「AIに聞く」のやりとりも消え、あいさつだけになる（そうも言う）', had > 1 && left.msgs === 1 && left.user === 0 && left.said.includes('「AIに聞く」のやりとりも消しました。'), { had, ...left });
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
      const cabinetReal = cases.reals(items.filter(u => !u.noise && u.sourceId === 'kakugi' && u.type === 'system' && /^\d+月\d+日の閣議で(決定|了解)されました。/.test(u.summary) && !/[「」]/.test(u.title)));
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
          const m = (oldMoves ? /までの記録では、「(.+?)」の段階です。そのあとの動きは、入っていません。/ : /いまの段階は「(.+?)」です。/).exec(a);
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
     * ウォッチのカードの「審議の状況」の欄と同じく、記録だけを言う（「…は、11月6日に衆議院で否決されました。いまの状況は「成立せず」です。」）。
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
        /** 答えの1行め：止まったことを記録した出来事とその日、いまの状況（国会だけのことばは、ふだんのことばで）。題はかぎかっこで囲む（chat/watch.ts の titleOf） */
        const firstOf = st => {
          const e = st.idx != null ? m.events[st.idx] : null;
          // 日付は、文と一覧の日の形（「12月14日（月）」。年がちがえば年から：docs/dates.md）
          const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec((e && e.date) || '');
          const day = ymd ? forms.dayText(e.date, `${year}-01-01`) : null;
          const told = e && day && e.text !== st.label ? `${day}に${saidDone(e.text)}` : null;
          // 同じ題の法案がほかにもあれば、かぎかっこのあとに議案の番号
          const name = `「${m.title}」${namer({ matters: { items }, updates: dataJson('updates/latest.json') })(m).slice(m.title.length)}`;
          return told ? `${name}は、${told}。いまの状況は「${plainWord(st.label)}」です。` : `${name}の、いまの状況は「${plainWord(st.label)}」です。`;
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
          a.includes(first) && !DIET_WORDS.test(a) && !/(?:廃案|撤回)されました|次の段階|次の節目|時期の目安|この先の段階|いま「|」の段階です。/.test(a) && (!quiet || !/未定/.test(a)),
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
    check(where, '入力欄の下の1行：質問はAIの会社（Anthropic）にも送る。設定は送らない', w.line === UP_LINE && (await count('.dock .ch-foot-l a[href="#me"]')) === 1, w.line);
    check(where, 'ホームの聞く欄の下の1行も、質問はAIの会社（Anthropic）にも送ると言う（送らない設定を、送るとは言わない）', (await homeSays()) === HOME_UP_LINE, await homeSays());
    const more = await footMore();
    check(where, '「くわしく」：サーバーとAIの会社（Anthropic）に送る、データだけから出典つきで答える、つながらないときはかんたん応答', more.includes('このサイトのサーバーとAIの会社（Anthropic）') && more.includes('出典を付けます') && more.includes('かんたん応答') && more.includes('マイページの設定は送りません'), more);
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
    // 支出先の画面で聞いた質問には、その名前と法人番号を、いま見ている画面として送る
    sent = await fakeRequests();
    lastReq = sent[sent.length - 1];
    check(where, '支出先の画面で聞いた質問には、その名前と法人番号を、いま見ている画面として送る', lastReq.screen?.label === PAYEE_AT, lastReq.screen);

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
        '答えが届く前にほかの画面へ行っていたら、画面は動かさない。答えの文が「画面に開きました」と言っても、答えの下に「ほかの画面をご覧になっていたので、画面は動かしていません。上のボタンで開けます。」と1行（知らせの種類は stayed、見た目は止めたときと同じ）。さがすボタンは残り、フォーカスは動かない',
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
    check(where, '届かない：1行は「決まった規則で答えます」（AIの会社（Anthropic）に送るとは言わない）', w.line === DOWN_LINE && (await count('.dock .ch-foot-l a')) === 0, w.line);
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
    check(where, '鍵がない：1行は「決まった規則で答えます」（AIの会社（Anthropic）に送るとは言わない）', w.line === DOWN_LINE, w.line);
    check(where, '鍵がない：ホームの聞く欄の下の1行も、同じ', (await homeSays()) === DOWN_LINE, await homeSays());
    check(where, '鍵がない：AIが答えないので、入力欄の上に切りかえを出さない', (await count('#ch-pf')) === 0, undefined);
    const more = await footMore();
    check(where, '鍵がない：「くわしく」で、AIの会社（Anthropic）には届かないこと、設定は送らないこと', more.includes('AIの会社（Anthropic）には届かず') && more.includes('設定は、つながらないあいだは送りません'), more);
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
      await ask(`${laterTopic()}に関する最近の動きは？`);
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
