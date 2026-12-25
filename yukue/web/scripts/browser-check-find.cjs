/**
 * 「制度をさがす」（#find）・「申請の準備」（#apply）・「マイページ」（#me）を、ビルドしたものを実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（yukue/web で）：npm run browser-check-find（node scripts/browser-check-find.cjs）
 *   YUKUE_URL が無いときは、このスクリプトが自分で用意して、終わったら止める（browser-check-chat.cjs と同じやり方）：
 *     public/data が無ければ写し（sync-data）、2つの画面をビルドする（vite build。AIのサーバーの場所なし／あり）。
 *     ビルドした画面は、にせのサーバー（scripts/fake-chat-server.cjs）から http://plain.localhost:P/ と http://ai.localhost:P/ として出す。
 *     AIのサーバーの場所は http://127.0.0.1:P+1 としてビルドするが、そこへの通信はブラウザーの中で差しかえるので、何も起動しない。
 *     使うポートは P（既定 4341）と、ビルドに書くだけの P+1。P をほかのもの（前に残ったサーバーなど）が使っていれば、はじめに止める
 *     （ほかのサーバーの画面を確かめないように。待つのは、自分で起こしたサーバーが待ち受けを始めたと書くまで）。
 *     途中で止まったときも、ブラウザーを閉じ、起こしたサーバーを止めて終わる。
 *   YUKUE_URL があるときは、その画面を見る（前と同じ。例：npm run build && npx vite preview --port 4173 --strictPort & のあとで
 *     YUKUE_URL=http://127.0.0.1:4173/ node scripts/browser-check-find.cjs）。「AIに下書きを頼む」も見るなら、
 *     サーバーの場所を入れてビルドした画面を YUKUE_URL_AI に、その場所を YUKUE_API に入れる。
 * Playwright はこのパッケージの依存には入れていない（NODE_PATH で、別に入れた node_modules を指す）。
 * 環境変数： YUKUE_FIND_PORT（P。既定 4341）、YUKUE_FIND_OUT（ビルドを置くフォルダー。既定は OS の一時フォルダーの中で、ポートごとに別）、
 *           YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）、YUKUE_URL・YUKUE_URL_AI・YUKUE_API（上のとおり）、
 *           YUKUE_FIND_ONLY=main,ai,clock,jg,jgdeep,jghere,ax,steps,first,more …… 確かめるところをしぼる（直すあいだだけ）
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める）。ページが横にはみ出さず、要素が本文の外にはみ出さない
 *   ・設定がないとき：段階のことばも、合うかどうかの理由も出さず、すべての制度。「サンプル」と書かない。設定の案内（自分の設定を入れる・
 *     例でためす2つ）は、たたまずに帯の中
 *   ・例でためす（会社員）：段階と受付のようすで分かれる組（いま申請できそう → 条件を確かめれば使える → 必要なとき・これから → 受付が終わった →
 *     対象外の見込み）と、組の中の並べ方（動くべき日の近い順）、組の見出しの数（行の数と同じ。足すと、制度の数）と、帯の答えの数（いちばん上の組の
 *     行の数）、対象外の見込みはたたんである（キーボードで開け閉め）、いつまで（あとN日・14日以内は目立たせる・過ぎたら「締切を過ぎました」）、
 *     受付が終わった制度に申請の準備・締切のウォッチを出さない、締切のウォッチ（押した状態・保存）、
 *     「くわしく」（合っている点・合わない点・条件をみな出す。aria-controls の先がある・もう一度押すと閉じる）
 *   ・例でためす（事業主）・従業員の数を消す：「設定を足すと、分かること」はまだの項目だけ。押すと、この画面に設定の欄が開き、その項目にフォーカス
 *   ・マイページ：ファイルに保存 → すべて消す → 読み込む（申請の記録も戻る）、ちがうファイル・新しい版のファイルは断る、
 *     読み込みを「やめる」と何も変わらない、AIのサーバーがないときは「外に出ない」と書く
 *   ・申請の準備：段階はみな1枚に並び、制度にある段階だけ（下書きのひな形がない制度に「下書きをつくる」の段は無く、頭の1文も下書きを言わない。
 *     いまの段階の見出しは aria-current、押すとその見出しへ動いてフォーカス）、条件の開閉、そろった数、
 *     下書き（【要記入】の印は入力欄の文字と重なる：書式と大きさがそろう、長く書いても欄の中に隠れない）、提出の前の知らせ、
 *     受付が終わった制度は帯で知らせる、下書きのない制度
 *   ・390px（ライト）：合う制度の一覧の、はじめの1画面の文字の数（うち説明の文）と、ページの長さ（報告用）
 * YUKUE_URL_AI があるとき（1440px・390px のライト）：AIに下書きを頼む（うまくいく・断られる・つながらない・読めない答え・
 *   AIが控えた・やめる）、送るもの（設定の要約は「設定の要約をAIに送る」がオンのときだけ）、置きかえる前にもう一度押す。
 *   切りかえのそばの1行（送る要約）は切らずに全部出す。設定のファイルは切りかえを持ち運ばない（オンと書いたファイルも、オフで読み込む）
 * 時計を動かして（先に済ませる手順の期限のある制度の、期限の前日・当日・翌日と、締切の当日・翌日。2026年12月17日に集めたデータでは、持続化補助金の、
 *   事業支援計画書（様式4）の発行依頼の期限（12月4日）と締切（12月15日）。そのうち申請の準備のある制度がデータに無ければ作る：cases.cjs の
 *   cutoffProgram。作った制度の受付の文は、作った締切から書く）：
 *   期限の前はその日までの文（あとN日・きょうが最後の日）、過ぎたら「受付中」と書かず注意の文、締切を過ぎたら、過ぎたことだけ。並べ方・ボタン・
 *   申請の準備の帯も。同じ公募のJグランツの補助金の行も、制度の行と同じ文（データのJグランツに無ければ作る：cases.cjs の grantForProgram）
 * Jグランツのファイルがない・読めない・0件・受付中がない、「もう一度読み込む」
 * 申請の準備：知らない制度・申請の準備ができない制度・制度の指定なし（記録を作らない）
 * 390px：押すところの高さ（44px 以上）、文字と背景のコントラスト（小さな文字）、文節で折り返す、選択欄の文字が切れない
 * 時計をデータの日時に合わせて（steps・first・jghere の一部）：
 *   ・申請の準備の段階は、1つずつ履歴の項目（#apply/制度/段階）。「戻る」「進む」・読み込み直し・ほかのタブで開いても同じ段階。
 *     「戻る」「進む」では、段階が変わったことを知らせ（#ykSay）で1回だけ言い、フォーカスは段階の見出しにあったときだけ、いまの段階の見出しへ
 *     （スクロールは動かさない）。320・360px で段階の名前が語の途中で折れない。「自分で確かめること」は、設定の種類（個人・事業）に
 *     関係するものだけ。マイページの行の進みぐあいは、その行を押して開いた画面の数と同じ（前の版の記録が、制度に無い段階を指していても）
 *   ・設定なし・会社員・事業主で、はじめの画面に、帯の答えといちばん上の節の見出し（390x844 では、最初の制度の行の名前と状態まで）が見える。
 *     表示の切りかえ・立場の行は1行ずつ（横に送る）。すべての制度は、受付のようすで4つの組。320・360px で、設定の行の要約は
 *     項目の途中で折り返さない
 *   ・「この補助金」の「制度のくわしい内容を見る」→ 制度の行 →「戻る」で、フォーカスがページの本体に落ちない。
 *     320・390px・設定ありで、読み込み直したとき・アドレスで来たとき、押してある表示の札は、横に送る行の中に見えている
 * そのほか：ほかの幅（scripts/lib/steps.cjs の MORE_WIDTHS：いちばん狭い幅と、形の変わるところ）でのはみ出し、動きを減らす設定。
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、はみ出しと選択欄の文字をもう一度見る。
 */
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { dayGuard } = require('./day-guard.cjs');
const faces = require('./lib/faces.cjs');
const cases = require('./lib/cases.cjs');
// 日付と年度の書き方の決まり（docs/dates.md）を、画面の関数とは別に書いたもの
const forms = require('./date-forms.cjs');
const { pinFrom } = require('./lib/pin.cjs');
const { MORE_WIDTHS } = require('./lib/steps.cjs');
const { openSettings, readField, setField } = require('./lib/settings.cjs');
const { SITE_NAME } = require('./lib/site.cjs');
const { ALL, LV_WORD: LV_NAME, FIT, dueWords, groupRules, openAllRows, readRows, sectionCounts } = require('./checks/shared/programs.cjs');
const { focusIs, headCount, shortOf, tsu } = require('./checks/shared/records.cjs');

const WEB = path.join(__dirname, '..');
/** YUKUE_URL が無ければ、ビルドして出すところから自分でする */
const SELF = !process.env.YUKUE_URL;
const P0 = Number(process.env.YUKUE_FIND_PORT || 4341);
const OUT = process.env.YUKUE_FIND_OUT || path.join(os.tmpdir(), `yukue-find-check-${P0}`);
const BASE = process.env.YUKUE_URL || `http://plain.localhost:${P0}/`;
const AI_BASE = process.env.YUKUE_URL_AI || (SELF ? `http://ai.localhost:${P0}/` : '');
const API = (process.env.YUKUE_API || (SELF ? `http://127.0.0.1:${P0 + 1}` : '')).replace(/\/+$/, '');
const SHOTS = process.env.YUKUE_SHOTS || '';
const ONLY = (process.env.YUKUE_FIND_ONLY || '').split(',').filter(Boolean);
const want = part => !ONLY.length || ONLY.includes(part);
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 }
];
const SCHEMES = ['light', 'dark'];
const FIELDS = { person: ['kids', 'work', 'koyo', 'income'], biz: ['bform', 'industry', 'years', 'staff', 'aims'], npo: ['oform', 'staff', 'aims'], local: [] };
const Q1 = '自家焙煎のコーヒー豆を、店頭とオンラインで販売しています。';
const Q2 = 'オンラインショップを作り直して、定期便を案内するチラシを配りたい。';

const failures = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}

const children = [];
/** 確かめに使うブラウザー（途中で止まっても、終わりに閉じる） */
let browser = null;

/**
 * ポートが空いているかを、使う前に確かめる。ほかのもの（前に残ったサーバーなど）が使っていれば、すぐに止める
 * （そのまま進むと、ほかのサーバーが出す画面を、自分がビルドしたものとして確かめてしまう）。
 * 画面は *.localhost で開くので、IPv6（::1）も見る（::1 が使えない機械では見ない）
 */
async function assertFree(port, label) {
  for (const host of ['127.0.0.1', '::1']) {
    const err = await new Promise(resolve => {
      const srv = net.createServer();
      srv.once('error', resolve);
      srv.listen(port, host, () => srv.close(() => resolve(null)));
    });
    if (err && err.code === 'EADDRINUSE') throw new Error(`${label}のポート ${port}（${host}）は、ほかのものが使っています。そのサーバーを止めるか、YUKUE_FIND_PORT でほかのポートをえらんでください`);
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

/** 2つの画面をビルドし（AIのサーバーの場所なし／あり）、にせのサーバーから出す */
async function setup() {
  if (!SELF) return;
  // ビルドの前に見る（ポートがふさがっていれば、待たずに止める）
  await assertFree(P0, '画面を出すサーバー');
  if (!fs.existsSync(path.join(WEB, 'public/data/programs/curated.json'))) {
    console.log('public/data がないので、yukue/data から写します（npm run sync-data と同じ）');
    execFileSync(process.execPath, [path.join(__dirname, 'sync-data.mjs')], { cwd: WEB, stdio: 'inherit' });
  }
  const vite = path.join(WEB, 'node_modules/vite/bin/vite.js');
  const sites = [];
  for (const [name, api] of [['plain', ''], ['ai', API]]) {
    const dir = path.join(OUT, 'dist-' + name);
    execFileSync(process.execPath, [vite, 'build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'warn'], { cwd: WEB, env: { ...process.env, VITE_YUKUE_API: api, VITE_YUKUE_MCP_URL: '' }, stdio: 'inherit' });
    sites.push(`${name}=${dir}`);
  }
  const child = spawn(process.execPath, [path.join(__dirname, 'fake-chat-server.cjs'), String(P0), ...sites], { cwd: WEB, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', d => (log += d));
  child.stderr.on('data', d => (log += d));
  child.log = () => log;
  children.push(child);
  // にせのサーバーは、待ち受けを始めたときに「にせのサーバー：http://127.0.0.1:<ポート>」と書く
  await waitOwn(child, new RegExp(`にせのサーバー：http://127\\.0\\.0\\.1:${P0}[^0-9]`), `http://127.0.0.1:${P0}/healthz`, '画面を出すサーバー');
}

async function getJson(file) {
  // 自分でビルドしたときは、ビルドしたフォルダーから読む（*.localhost の名前を、この中の fetch が引けるとは限らないため）
  if (SELF) return JSON.parse(fs.readFileSync(path.join(OUT, 'dist-plain/data', file), 'utf8'));
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/**
 * 画面の日付：「12月4日（金）」、時計の日と年がちがえば「2027年1月15日（金）」（docs/dates.md。時計を動かす確かめでは、その回の日）。
 * dataDate は、人が書いたデータの文の中の日付の形（「2026年12月15日」。受付の文 statusText と見くらべるとき）
 */
let clockDay = todayJst();
const md = ymd => forms.dayText(ymd, clockDay);
const fullDate = md;
const dataDate = ymd => `${Number(ymd.slice(0, 4))}年${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;
/** 制度のデータが書いている、Jグランツの補助金のID（画面の lib/watch.ts の jgrantIdOfUrl と programGrantId と同じ決まり） */
const JG_ID = /^https:\/\/(?:(?:www\.)?jgrants-portal\.go\.jp\/subsidy|api\.jgrants-portal\.go\.jp\/exp\/v\d+\/public\/subsidies\/id)\/([A-Za-z0-9]+)(?:[/?#]|$)/;
const jgIdsOf = p => {
  const own = (JG_ID.exec((p.link && p.link.url) || '') || [])[1];
  if (own) return [own];
  return [...new Set((p.sources || []).map(s => (JG_ID.exec(s.url || '') || [])[1]).filter(Boolean))];
};

/** 横にはみ出さないか、本文の外にはみ出さないか */
async function noOverflow(page, check, where, label, sel) {
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
  check(where, `横にはみ出さない：${label}`, m.doc <= m.win, m);
  const out = await outside(page, sel);
  check(where, `本文の外にはみ出さない：${label}`, out.length === 0, out);
}

/**
 * 本文の中のものが、本文の外（左右）にはみ出していないか。はみ出したものを最大5つ返す。
 * 行の中で横に送る入れ物（overflow-x が auto・scroll。狭い画面の、表示の切りかえ・立場・段階の札の行）の中のものは見ない
 * （入れ物の外の分は切られて見えず、ページもはみ出さない。入れ物そのものは、ほかと同じに見る）
 */
const outside = (page, sel) =>
  page.evaluate(sel => {
    const main = document.querySelector('#main');
    const box = main.getBoundingClientRect();
    const out = [];
    const scroller = el => {
      for (let a = el.parentElement; a && a !== main; a = a.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(a).overflowX)) return true;
      return false;
    };
    for (const el of document.querySelectorAll(`${sel} *`)) {
      if (el.closest('.me-file,.sr') || scroller(el)) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right > box.right + 1 || r.left < box.left - 1) out.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.left)}-${Math.round(r.right)} / ${Math.round(box.left)}-${Math.round(box.right)}`);
      if (out.length >= 5) break;
    }
    return out;
  }, sel);

/**
 * どの文脈も、時計はデータの日時（NOW。run のはじめに決める）から進める。データの日に無い種類の項目を作ったときは（cases.cjs）、
 * そのデータのファイル（data/ からの道 → 中身。FILES）を、どの文脈でも作ったもので答える
 */
let NOW = null;
let FILES = {};

async function newPage(browser, opts, base, apiRoute, files = {}) {
  // スクリーンショットを撮るときは、固定した上下の帯を隠すために、その場で style を足す。ビルドの安全の決まり（CSP）は
  // その場の style を止めるので、撮るときだけ決まりを外す（撮らないふだんの確かめは、決まりのまま見る）
  const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'ja-JP', acceptDownloads: true, ...(SHOTS ? { bypassCSP: true } : {}), ...opts });
  const blocked = new Set();
  const own = { ...FILES, ...files };
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(base)) {
      const file = cases.fileOf(base, url);
      if (file != null && Object.prototype.hasOwnProperty.call(own, file)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(own[file]) });
      return route.continue();
    }
    if (API && apiRoute && url.startsWith(API + '/')) return apiRoute(route, url);
    blocked.add(url);
    return route.abort();
  });
  const page = await context.newPage();
  if (NOW != null) await page.clock.install({ time: NOW });
  const errors = [];
  page.on('console', m => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const url = m.location().url || '';
    if (m.type() === 'error' && blocked.has(url)) return;
    errors.push(`${m.type()}: ${m.text()} ${url}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  return { context, page, errors };
}

/** マイページの選択欄のうち、いちばん長い選択肢の文字が欄に入りきらないもの */
const selectsCut = page =>
  page.evaluate(async () => {
    const g = document.createElement('canvas').getContext('2d');
    const out = [];
    for (const e of document.querySelectorAll('#v-me select')) {
      if (!e.getBoundingClientRect().width) continue;
      const st = getComputedStyle(e);
      g.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      // 選んでいない選択肢の文字は、まだ画面に出ていないので、その文字の書体を読んでから測る（キャンバスは、読めていない書体を待たない）
      await document.fonts.load(g.font, [...e.options].map(o => o.text).join(''));
      const longest = Math.max(...[...e.options].map(o => g.measureText(o.text).width));
      const need = Math.ceil(longest + parseFloat(st.paddingLeft) + parseFloat(st.paddingRight));
      if (e.clientWidth < need) out.push({ id: e.id, width: e.clientWidth, need });
    }
    return out;
  });

async function closeDock(page) {
  if (!(await page.locator('#shell.dock-open').count())) return;
  await page.click('.dock .icon-btn');
  await page.waitForSelector('#shell:not(.dock-open)');
}

/** 制度をさがすの「例でためす」を押す（設定がまだの人の、帯の中） */
const presetOnFind = (page, label) => page.click(`#v-find .fd-try button:has-text("${label}")`);

/** マイページの「記録の保存」の、結果の1行 */
const MSG = '#me-keep .me-msg';

/** フォーカスが sel の中（それ自身もふくむ）に来るまで待つ */
const focusWithin = (page, sel) => page.waitForFunction(s => !!document.activeElement && !!document.activeElement.closest(s), sel, { timeout: 4000 }).then(() => true).catch(() => false);
/** いまフォーカスのある要素（落ちたときの知らせ用） */
const focusAt = page => page.evaluate(() => (document.activeElement ? document.activeElement.outerHTML.slice(0, 120) : ''));
/** その要素が画面の中に来て、ほかのもの（上の帯・下のタブ）に隠れなくなるまで待つ。まん中の点で見る */
const seenAt = (page, sel) =>
  page
    .waitForFunction(
      s => {
        const el = document.querySelector(s);
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!at && (at === el || el.contains(at));
      },
      sel,
      { timeout: 4000 }
    )
    .then(() => true)
    .catch(() => false);

/** ページのスクロールが止まるまで待つ（続けて4回描いても、位置が変わらない） */
const still = page =>
  page.waitForFunction(
    () =>
      new Promise(done => {
        const y = scrollY;
        let n = 0;
        const next = () => (scrollY !== y ? done(false) : ++n >= 4 ? done(true) : requestAnimationFrame(next));
        requestAnimationFrame(next);
      }),
    null,
    { timeout: 5000 }
  );

/** 申請の準備の段階の名前（見出しの数を除く）：並んでいるもの・いまの段階 */
const stepNames = page => page.locator('#v-apply .k-steps .ap-h').evaluateAll(bs => bs.map(b => b.lastChild.textContent));
const stepOn = page => page.locator('#v-apply .k-steps .ap-h[aria-current="step"]').evaluateAll(bs => bs.map(b => b.lastChild.textContent).join('／'));
/** 段階の見出しを押す（key は check・needs・draft・submit）。その段階がいまの段階になり、見出しが見えるまで待つ */
async function pressStep(page, key) {
  await page.click(`#ap-${key}-b`);
  await page.waitForSelector(`#ap-${key}-b[aria-current="step"]`, { timeout: 5000 }).catch(() => {});
  await seenAt(page, `#ap-${key}-b`);
}

async function go(page, hash) {
  await page.evaluate(v => {
    window.location.hash = v;
  }, hash);
  await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
  await still(page);
}

async function start(page, base, hash) {
  await page.goto(base + '#' + hash);
  await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
  await closeDock(page);
}

const stored = page =>
  page.evaluate(() => {
    const get = k => JSON.parse(localStorage.getItem('yukue.' + k));
    return { profile: get('profile'), apps: get('apps'), watch: get('watch') };
  });

async function wipeAll(page) {
  await go(page, 'me');
  await page.click('#me-keep button:has-text("すべて消す")');
  await page.click('#me-keep button:has-text("もう一度押すと、すべて消えます")');
}

async function run() {
  const t0 = Date.now();
  await setup();
  const tReady = Date.now();
  /* ---------- データの日時 ---------- */
  // 確かめの「いま」は、集めたデータのいちばん新しい日時（lib/pin.cjs）。どの文脈の時計も、ここから進める（newPage）。締切が先にあることを
  // 前提にする確かめ（受付中の制度が先に並ぶ・申請の準備ができる）が、実際の日付で結果を変えないように。データに日時が無ければ、実際の時計のまま
  const PIN = await pinFrom(getJson);
  NOW = PIN;
  const today = PIN == null ? todayJst() : new Date(PIN + 9 * 3600 * 1000).toISOString().slice(0, 10);
  clockDay = today;
  console.log(PIN == null ? '！！ データに日時が無いので、画面の時計は実際の時計のままです' : `画面の時計は、データの日時に合わせます：${new Date(PIN).toISOString()}（日本時間 ${today}。実際の日付は ${todayJst()}）`);
  const isOverOn = (p, day) => p.status === 'closed' || (!!p.deadline && p.deadline < day);
  const isOver = p => isOverOn(p, today);
  // 受付中で下書きのある制度（申請の準備の4つの段階・ファイルに保存して読み込む・AIに下書きを頼む）がデータの日に無ければ、
  // 下書きのある実際の制度を写して作り（cases.cjs の openDraftProgram）、どの文脈でも、制度のファイルに足して答える
  // （この確かめは、1つの文脈の中で、申請の記録を作ってから保存・読み込み・マイページへと続くので、その制度だけの文脈に分けられない）
  const programs0 = await getJson('programs/curated.json');
  const jgrants0 = await getJson('programs/jgrants.json').catch(() => ({ items: [] }));
  const updates0 = await getJson('updates/latest.json').catch(() => ({ items: [] }));
  const draftBuilt = cases.reals(programs0.filter(p => p.apply && p.apply.draft && !isOver(p))).length ? null : cases.openDraftProgram({ programs: programs0, jgrants: jgrants0, updates: updates0 }, today);
  let list = draftBuilt ? draftBuilt.files['programs/curated.json'] : programs0;
  // 申請の準備のある、受付が終わった制度・下書きのない制度も、無ければ同じように作る（applyProgram。受付が終わったものは、状態だけ「終わり」に）
  const overBuilt = cases.reals(list.filter(p => p.apply && isOver(p))).length ? null : cases.applyProgram({ programs: list, jgrants: jgrants0, updates: updates0 }, today, { tag: 'over' });
  if (overBuilt) {
    // 受付を終えた制度は、実際のデータと同じ形にする（状態を「終わり」にし、締切は持たない。いまの回の締切は、受付を終えると外し、
    // 受付の状態の文に、終わったことを書く）
    overBuilt.item.status = 'closed';
    overBuilt.item.statusText = `${cases.MARK}この回の受付は終わりました（次の受付は未発表）`;
    delete overBuilt.item.deadline;
    list = [...list, overBuilt.item];
  }
  const noDraftBuilt = cases.reals(list.filter(p => p.apply && !p.apply.draft && !isOver(p))).length ? null : cases.applyProgram({ programs: list, jgrants: jgrants0, updates: updates0 }, today, { draft: false, tag: 'nodraft' });
  if (noDraftBuilt) list = [...list, noDraftBuilt.item];
  // 先に済ませる手順の期限のある制度（時計を動かす確かめ）も、無ければ同じように作る（cutoffProgram。公募の回が終わると、制度のデータから期限が外れる）。
  // 時計では申請の準備も見るので、期限のある実際の制度に申請の準備のあるものが無ければ作り、作るものには申請の準備を持たせる
  const cutReal = cases.reals(list.filter(p => (p.cutoffs || []).length && p.deadline));
  const cutBuilt = cutReal.some(p => p.apply) ? null : cases.cutoffProgram({ programs: list, jgrants: jgrants0, updates: updates0 }, today, { apply: true });
  if (cutBuilt) list = [...list, cutBuilt.item];
  if (list !== programs0) FILES = { 'programs/curated.json': list };
  const programs = list;
  const byId = new Map(programs.map(p => [p.id, p]));
  const cutsOn = (p, day) => (isOverOn(p, day) ? [] : (p.cutoffs || []).map(c => c.date).sort());
  const isCutPastOn = (p, day) => cutsOn(p, day).some(d => d < day);
  /** 動くべき日：まだの、先に済ませる手順の期限。なければ締切 */
  const actByOn = (p, day) => cutsOn(p, day).find(d => d >= day) || p.deadline;
  const dueRankOn = (p, day) => (isOverOn(p, day) ? 3 : isCutPastOn(p, day) ? 2 : p.deadline ? 0 : 1);
  const draftTarget = draftBuilt ? draftBuilt.item : programs.find(p => p.apply && p.apply.draft && !isOver(p));
  const overApply = overBuilt ? overBuilt.item : programs.find(p => p.apply && isOver(p));
  const noDraft = noDraftBuilt ? noDraftBuilt.item : programs.find(p => p.apply && !p.apply.draft && !isOver(p));
  console.log(`data: programs ${programs.length}, today(JST) ${today}, 下書きを見る制度 ${draftTarget ? draftTarget.id : '-'}`);
  cases.ran('find', '受付中で下書きのある制度（申請の準備の4つの段階・ファイルに保存して読み込む・AIに下書きを頼む）', draftTarget, `${today} に受付中で下書きのある制度が、データに無い`, draftBuilt && draftBuilt.from);
  cases.ran('find', '申請の準備のある、受付が終わった制度（申請の準備の上で知らせる）', overApply, `${today} に、申請の準備のある制度で受付が終わったものが、データに無い`, overBuilt && overBuilt.from);
  cases.ran('find', '下書きのない制度（「下書き」を指すアドレス・記録）', noDraft, `${today} に受付中で下書きのない制度が、データに無い`, noDraftBuilt && noDraftBuilt.from);
  cases.ran('find', '先に済ませる手順の期限のある制度（時計を動かす確かめ。申請の準備も）', cutBuilt ? cutBuilt.item : cutReal.find(p => p.apply), '先に済ませる手順の期限があって、申請の準備のある制度が、データに無い', cutBuilt && cutBuilt.from);

  browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  const F = await faces.prepare(browser, { bases: [BASE, AI_BASE], check });
  const summary = [];
  const metrics = [];

  for (const size of want('main') ? SIZES : []) {
    for (const scheme of SCHEMES) {
      const where = `${size.name}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme }, BASE);
      const shot = async (name, opt = {}) => {
        if (!SHOTS) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        const file = path.join(SHOTS, `${name}-${size.name}-${scheme}.png`);
        if (opt.el) {
          // 要素だけを、ページ全体の画像から切り出す（固定した上下の帯は、そのあいだだけ隠す）
          const box = await page.locator(opt.el).evaluate(e => {
            const st = document.createElement('style');
            st.id = 'shot-hide';
            st.textContent = '.hdr,.tabbar{visibility:hidden !important}';
            document.head.append(st);
            const r = e.getBoundingClientRect();
            return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
          });
          await page.screenshot({ path: file, fullPage: true, clip: box });
          await page.evaluate(() => document.getElementById('shot-hide').remove());
        }
        else await page.screenshot({ path: file, fullPage: !opt.first });
      };
      const noOverflow = async (label, sel) => {
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win, m);
        const out = await outside(page, sel);
        check(where, `本文の外にはみ出さない：${label}`, out.length === 0, out);
      };
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      const rowsNow = async () => (await openAllRows(page), readRows(page));
      const mode = name => `#v-find .fd-modes button:has-text("${name}")`;
      const total = programs.length;

      /* ---------- 設定がないとき ---------- */
      await start(page, BASE, 'find');
      const bare = await rowsNow();
      check(where, '設定がないとき：すべての制度を出す', bare.length === total && bare.every(r => r.name === byId.get(r.id).name), bare.length);
      await page.locator('#v-find .fd-row .k-more-b').first().click();
      const bareDts = await page.locator('#v-find .fd-dl dt').allInnerTexts();
      check(where, '設定がないとき：段階のことば・合うかどうかの理由・対象外の節・「設定を足すと、分かること」を出さない', (await count('#v-find .fd-lv, #fd-no, #fd-asks')) === 0 && bareDts.length > 0 && !bareDts.some(t => /^(合っている点|合わない点|条件|設定に入れると)/.test(t)), bareDts);
      // 設定がまだの人への案内は、帯の中に、たたまずに出す（自分の設定を入れる・例でためす2つ）。どこに保存するかは、広い画面では帯に、
      // 狭い画面では開いた設定の欄の頭に書く（狭い画面の帯は、最初の画面に1件目の行が入る長さまでにしてある）
      const tries = await page.locator('#v-find .fd-try button').evaluateAll(bs => bs.map(b => ({ name: b.textContent, h: b.getBoundingClientRect().height })));
      check(where, '設定がないとき：設定を入れるボタンと、例でためす（2つ）が、たたまずに帯に出ている', (await text('#v-find .k-band [data-open="settings"]')) === '自分の設定を入れる' && tries.length === 2 && tries.every(t => t.h > 0 && t.name.startsWith('例でためす：')), tries);
      const openB = page.locator('#v-find .k-band [data-open="settings"]');
      await openB.click();
      await page.waitForSelector('#fd-settings');
      check(where, '設定がないとき：「自分の設定を入れる」で、この画面に設定の欄が開き、設定はこのブラウザーの中にだけ保存すると書く（開いたことも伝え、フォーカスは欄の見出しへ）', (await text('#fd-settings')).includes('このブラウザーの中にだけ保存します') && (await openB.getAttribute('aria-expanded')) === 'true' && (await openB.getAttribute('aria-controls')) === 'fd-settings' && (await focusWithin(page, '#fd-settings')), undefined);
      if (size.width >= 760) check(where, '設定がないとき：広い画面では、帯にも、設定はこのブラウザーの中にだけ保存すると書く', (await text('#v-find .k-band')).includes('このブラウザーの中にだけ保存します'), await text('#v-find .k-band'));
      await openB.click();
      check(where, '設定がないとき：もう一度押すと、設定の欄をたためる（フォーカスは、押したボタンに残る）', (await count('#fd-settings')) === 0 && (await openB.getAttribute('aria-expanded')) === 'false' && (await openB.evaluate(b => b === document.activeElement)), undefined);
      const ends = await page.locator('#v-find .fd-end').allInnerTexts();
      check(where, '設定がないとき：公式ページで確かめた日の内容だと1回だけ書く', ends.length === 1 && ends[0].includes('公式ページで確かめた日の内容です'), ends);
      check(where, '「サンプル」と書かない（制度をさがす）', !/サンプル|見本/.test(await text('#main')), undefined);
      await noOverflow('制度をさがす（設定なし）', '#v-find');
      await shot('find-all');
      // 申請の準備を、制度を指定せずに開く（まだどれも準備していない）：えらぶように言い、記録は作らない
      await go(page, 'apply');
      check(
        where,
        '申請の準備（#apply）：まだ何も準備していなければ「準備する制度を、えらんでください」。記録は作らない',
        (await text('#v-apply .ap-none-t')) === '準備する制度を、えらんでください' && (await stored(page)).apps === null,
        await text('#v-apply')
      );
      await go(page, 'find');

      /* ---------- 例でためす：子育て中の会社員 ---------- */
      await presetOnFind(page, '子育て中の会社員');
      await page.waitForSelector(mode('合う制度') + '[aria-pressed="true"]');
      // 案内は消えて、設定の要約になる。押したボタンといっしょにフォーカスを失わず、帯の「設定を変える」へ
      check(where, '例でためすを押したあと、フォーカスはページの本体に落ちず、帯の「設定を変える」', await focusIs(page, '#v-find .k-band [data-open="settings"]'), await focusAt(page));
      const counts = await sectionCounts(page);
      const titles = await page.locator('#v-find .k-sec[id^="fd-"]').evaluateAll(ss => Object.fromEntries(ss.map(s => [s.id.slice(3), s.querySelector('h2').textContent])));
      const order = await rowsNow();
      const { fitOf, inOrder } = groupRules(today);
      check(where, '会社員：並べ方（することの組 → 段階 → 締切の近い順 → データの順）', order.length === total && order.every(r => r.group === fitOf(byId.get(r.id), r.lv)) && inOrder(order, programs), order.map(x => `${x.group}/${x.lv}:${x.id}`));
      check(where, '会社員：受付が終わった制度・締切を過ぎた制度だけを、終わったと言う', order.every(x => /^(受付終了|締切を過ぎました)/.test(x.when) === isOver(byId.get(x.id))), order.filter(x => isOver(byId.get(x.id))).map(x => `${x.id}：${x.when}`));
      check(where, '会社員：組の名前と数（合計と、組ごとの行の数）', Object.keys(FIT).every(g => (counts[g] || 0) === order.filter(x => x.group === g).length && (!counts[g] || titles[g] === FIT[g])) && Object.values(counts).reduce((a, n) => a + n, 0) === total, { counts, titles });
      check(where, '会社員：0件の組は出さない（大きな0を出さない）', Object.values(counts).every(n => n > 0), counts);
      const fitEnds = (await page.locator('#v-find .fd-end').allInnerTexts()).filter(t => t.includes('担当の窓口が決めます'));
      check(where, 'めやすの1行は、一覧の終わりに1回だけ（たたまずに出す）', fitEnds.length === 1 && (await page.locator('#v-find .fd-end').first().isVisible()), fitEnds);
      // いつまで（対象外の見込みの制度も見るので、たたんだ一覧も開いてある）
      const soon = await page.locator('#v-find .fd-row').evaluateAll(ls => Object.fromEntries(ls.map(l => [l.id.slice(5), l.classList.contains('is-soon')])));
      const dueBad = order.filter(x => {
        const p = byId.get(x.id);
        const left = p.deadline && !isOver(p) ? daysBetween(today, p.deadline) : null;
        return x.when !== dueWords(p, today) || soon[x.id] !== (left !== null && left <= 14);
      });
      check(where, 'いつまで（あとN日・14日以内は目立たせる・過ぎたら「締切を過ぎました」・締切がなければ受付の時期）', dueBad.length === 0, dueBad.map(x => ({ id: x.id, when: x.when, want: dueWords(byId.get(x.id), today), soon: soon[x.id] })));
      const overBad = order.filter(o => isOver(byId.get(o.id)) && (/申請の準備をする|条件を確かめる|ウォッチする/.test(o.act) || o.when.includes('受付中'))).map(o => o.id);
      check(where, '受付が終わった制度に、申請の準備・締切のウォッチ・「受付中」を出さない', overBad.length === 0, overBad);
      // 締切のウォッチ
      const watchBtn = page.locator('#v-find .fd-row .k-act button:has-text("ウォッチする")').first();
      if (await watchBtn.count()) {
        const wid = await watchBtn.evaluate(b => b.closest('.fd-row').id.slice(5));
        await watchBtn.click();
        const w = (await stored(page)).watch;
        const btn = page.locator(`[id="prog-${wid}"] .k-act button.tog`);
        // 同じ締切のJグランツの案件があれば、そちらの印で保存する（lib/watch.ts）。ここでは数を見る
        check(where, '締切をウォッチする（押した状態・保存）', (await btn.getAttribute('aria-pressed')) === 'true' && (await btn.innerText()).includes('ウォッチ中') && !!w && w.deadlines.length === 1, w);
        await btn.click();
        check(where, 'もう一度押すと、ウォッチをやめる', (await btn.getAttribute('aria-pressed')) === 'false' && (await stored(page)).watch.deadlines.length === 0, undefined);
      }
      // くわしく：開いた中身が、押したボタンの行き先（aria-controls）で、どの制度のものかを言う。どの行も、1つのボタンでみな読める
      const first = `[id="prog-${order[0].id}"]`;
      const moreB = page.locator(`${first} .k-more-b`);
      await moreB.click();
      const pane = await moreB.evaluate(b => {
        const el = document.getElementById(b.getAttribute('aria-controls'));
        return { role: el && el.getAttribute('role'), label: el && el.getAttribute('aria-label'), seen: !!el && el.getClientRects().length > 0, open: b.getAttribute('aria-expanded'), focus: document.activeElement === b };
      });
      check(where, '行の「くわしく」：1つのボタンで開き、aria-controls の先に、その制度の名前の付いた中身がある（フォーカスはボタンに残る）', pane.role === 'region' && pane.label === `${byId.get(order[0].id).name}のくわしい中身` && pane.seen && pane.open === 'true' && pane.focus, pane);
      await shot('find-card', { el: first });
      await moreB.click();
      check(where, '行の「くわしく」：もう一度押すと閉じる', (await count(`${first} .fd-dl`)) === 0 && (await moreB.getAttribute('aria-expanded')) === 'false', undefined);
      await noOverflow('制度をさがす（会社員）', '#v-find');
      // 対象外の見込みの一覧を、はじめと同じくたたんでから撮り、長さをはかる
      if (counts.no) await page.click('#fd-no [aria-controls="fd-no-list"]');
      check(where, '対象外の見込みの一覧を、たためる', !counts.no || ((await count('#fd-no-list .fd-row')) === 0 && (await text('#fd-no [aria-controls="fd-no-list"]')).startsWith(`${counts.no}件を見る`)), undefined);
      await shot('find-match');
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot('find-match-first', { first: true });
      // 390px：はじめの1画面に入る文の量と、ページの長さ（報告用）
      if (size.width < 500 && scheme === 'light') {
        const m = await page.evaluate(() => {
          const vh = window.innerHeight;
          const inView = el => {
            const r = el.getBoundingClientRect();
            return r.bottom > 0 && r.top < vh && r.width > 0;
          };
          const textOf = sel => [...document.querySelectorAll(sel)].filter(inView).map(e => e.innerText.replace(/\s+/g, '')).join('');
          const all = [...document.querySelectorAll('#main *')].filter(e => e.children.length === 0 && inView(e) && !e.closest('.sr')).map(e => e.textContent.replace(/\s+/g, '')).join('');
          // 説明の文：帯の答えの下の行、節の説明、めやすの1行
          const running = textOf('#v-find .k-sup, #v-find .k-note, #v-find .fd-end');
          return { all: all.length, running: running.length, height: document.documentElement.scrollHeight, vh, cards: [...document.querySelectorAll('#v-find .fd-row')].filter(inView).length };
        });
        metrics.push({ where, ...m, viewports: +(m.height / m.vh).toFixed(1) });
      }
      // すべての制度（設定あり）：段階のことばは付く
      await page.click(mode('すべての制度'));
      const allRows = await rowsNow();
      const lvOf = Object.fromEntries(order.map(r => [r.id, r.lv]));
      check(where, 'すべての制度（設定あり）：どの行にも、合う制度の一覧と同じ段階のことば', allRows.length === total && allRows.every(r => r.lv && r.lv === lvOf[r.id]), allRows.filter(r => r.lv !== lvOf[r.id]).map(r => r.id));
      await shot('find-all-profile');
      await page.click(mode('合う制度'));

      /* ---------- マイページ ---------- */
      await go(page, 'me');
      const tally = await page.locator('#v-me .me-cmp .k-nums > li').evaluateAll(ls => ls.map(l => Number((l.textContent.match(/([\d,]+)件/) || [])[1].replace(/,/g, ''))));
      check(where, 'マイページ：組ごとの数（制度をさがすと同じ）', JSON.stringify(tally) === JSON.stringify(Object.keys(FIT).map(g => counts[g] || 0)), tally);
      check(where, 'マイページ：アカウントはないと書く', (await text('#me-settings')).includes('アカウントはありません'), undefined);
      check(where, 'マイページ：AIのサーバーがないので、設定は外に出ないと書く', (await text('#me-info')).includes('設定がこのブラウザーの外に出ることはありません'), undefined);
      check(where, '「サンプル」と書かない（マイページ）', !/サンプル|見本/.test(await text('#main')), undefined);
      const fieldsNow = async () => (await openSettings(page), page.evaluate(() => [...document.querySelectorAll('#v-me [id^="pf-"]')].map(e => e.id)));
      const fieldIds = await fieldsNow();
      check(where, 'マイページ：会社員の項目（子ども・働き方・雇用保険・年収）', ['pf-kids', 'pf-work', 'pf-koyo', 'pf-income'].every(id => fieldIds.includes(id)) && !fieldIds.includes('pf-staff'), fieldIds);
      // 例でためす：事業主（すべて消してから）。「すべて消す」は、このサイトが保存したもの（yukue. で始まるキー）を残さない
      const wipeB = page.locator('#me-keep button:has-text("すべて消す")').first();
      check(where, 'すべて消す：消えるものを、ボタンのそばに書く（読み上げでも、ボタンの説明になる）', (await text('#me-wipe-what')).startsWith('すべて消すと消えるもの：設定・ウォッチ・申請の準備の記録') && (await wipeB.getAttribute('aria-describedby')) === 'me-wipe-what', await text('#me-wipe-what'));
      await page.evaluate(() => {
        localStorage.setItem('yukue.login', '{"old":1}');
        localStorage.setItem('yukue.dock', '1');
        localStorage.setItem('other.keep', '1');
      });
      await wipeB.click();
      const armed = page.locator('#v-me button:has-text("もう一度押すと、すべて消えます")');
      check(where, 'すべて消す：もう一度押す前は、大事なことが形で分かる（ことばのボタンが、色のついたボタンになる）・フォーカスはそのまま', (await armed.getAttribute('class')) === 'btn' && (await armed.evaluate(b => b === document.activeElement)) && (await stored(page)).profile.kind === 'person', await armed.getAttribute('class'));
      if (size.width < 500 && scheme === 'light') await shot('me-wipe-armed', { el: '#me-keep' });
      await armed.click();
      const left = await page.evaluate(() => Object.keys(localStorage));
      check(
        where,
        'すべて消す：yukue. で始まるキーは1つも残らない（ほかのサイトのキーは残る）・何を消したか書く',
        left.every(k => !k.startsWith('yukue.')) && left.includes('other.keep') && (await text(MSG)) === 'すべて消しました。このサイトがこのブラウザーに保存したものは、もうありません。',
        { left, say: await text(MSG) }
      );
      await page.evaluate(() => localStorage.removeItem('other.keep'));
      await page.click('#v-me button:has-text("創業2年の個人事業主")');
      const bizIds = await fieldsNow();
      check(where, 'マイページ：事業者の項目（事業の形・業種・従業員の数・年数・取り組みたいこと）', ['pf-bform', 'pf-industry', 'pf-staff', 'pf-years', 'pf-aims'].every(id => bizIds.includes(id)) && !bizIds.includes('pf-kids'), bizIds);
      await setField(page, 'staff', '');
      await go(page, 'find');
      const asks = await page.locator('#fd-asks .k-row').evaluateAll(ls => ls.map(l => ({ field: l.querySelector('h3').id.replace('fd-ask-', ''), n: (l.querySelector('.k-sub').textContent.match(/^(\d+)[つ個]の制度に関係します/) || [])[1], said: l.querySelector('button').textContent })));
      const pf = (await stored(page)).profile;
      const empty = f => (Array.isArray(pf[f]) ? pf[f].length === 0 : !pf[f]);
      check(where, '設定を足すと、分かること：まだの項目だけを、関係する制度の数といっしょに', asks.some(a => a.field === 'staff') && asks.every(a => FIELDS.biz.includes(a.field) && empty(a.field) && Number(a.n) > 0 && a.said.startsWith('設定で答える：')), { asks, pf });
      await page.locator('#fd-asks .k-row:has(#fd-ask-staff) button').click();
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'pf-staff', null, { timeout: 3000 }).catch(() => {});
      // なめらかに動かすので、止まるまで待つ。下のタブの帯などに隠れていないかは、まん中の点で見る
      await seenAt(page, '#pf-staff');
      const fx = await page.evaluate(() => {
        const el = document.getElementById('pf-staff');
        const r = el.getBoundingClientRect();
        return { focus: document.activeElement === el, inView: r.top >= 0 && r.bottom <= window.innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el, flash: !!el.closest('.k-field.k-flash'), hash: location.hash };
      });
      check(where, '設定で答える：押すと、この画面の設定の欄の、その項目が見える所に来て、フォーカスが移る（ほかの画面へは行かない）', fx.focus && fx.inView && fx.flash && fx.hash === '#find', fx);
      await page.keyboard.type('3');
      check(where, 'そのまま数字を打てる', (await page.locator('#pf-staff').inputValue()) === '3' && String((await stored(page)).profile.staff) === '3', (await stored(page)).profile);
      await go(page, 'me');
      await openSettings(page);
      await noOverflow('マイページ（事業者）', '#v-me');
      await shot('me');
      // 申請の記録を1つ作って、ファイルに保存 → すべて消す → 読み込む
      if (draftTarget) {
        await go(page, 'apply/' + draftTarget.id);
        await page.locator('#ap-needs .k-ck label').first().click();
      }
      await go(page, 'me');
      const before = await stored(page);
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#me-keep button:has-text("ファイルに保存")')]);
      const file = await download.path();
      check(where, 'ファイルに保存：名前と、保存したことを伝える', /^yukue-settings-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()) && (await text(MSG)) === `ファイルに保存しました（${download.suggestedFilename()}）。`, download.suggestedFilename());
      await wipeAll(page);
      const bad = async (name, body, word) => {
        await page.setInputFiles('#me-keep input[type="file"]', { name, mimeType: 'application/json', buffer: Buffer.from(body) });
        await page.waitForFunction(w => ((document.querySelector('#me-keep p.me-load') || {}).textContent || '').includes(w), word, { timeout: 5000 }).catch(() => {});
        const msg = await text('#me-keep p.me-load');
        check(where, `ちがうファイルは断り、何も変えない（${name}）`, msg.includes(word) && !msg.includes('JSON') && Object.values(await stored(page)).every(v => v === null) && (await page.locator('#me-keep p.me-load').getAttribute('role')) === 'alert', msg);
      };
      // 文字として読めないファイルも、見に来た人のことばで（形式の名前は言わない：bad の中で、JSON の語が無いことも確かめる）
      await bad('broken.json', '{"app":', `${SITE_NAME}で保存した設定のファイルではありません`);
      await bad('other.json', '{"hello":1}', `${SITE_NAME}で保存した設定のファイルではありません`);
      await bad('newer.json', JSON.stringify({ app: 'yukue', kind: 'settings', version: 99, savedAt: '2026-01-01T00:00:00Z', profile: {}, apps: {}, watch: {} }), 'このサイトより新しい版');
      const LOADED = '#me-keep div.me-load';
      await page.setInputFiles('#me-keep input[type="file"]', file);
      await page.waitForSelector(LOADED);
      await page.click(`${LOADED} button:has-text("やめる")`);
      check(where, '読み込みを「やめる」と、何も変わらない（フォーカスは「ファイルから読み込む」へ）', (await count('#me-keep .me-load')) === 0 && Object.values(await stored(page)).every(v => v === null) && (await focusIs(page, '#me-keep button:not(.lnk)')) && (await page.evaluate(() => document.activeElement.textContent)) === 'ファイルから読み込む', await focusAt(page));
      await page.setInputFiles('#me-keep input[type="file"]', file);
      await page.waitForSelector(LOADED);
      const preview = await text(LOADED);
      check(where, '読み込む前に、中身を見せる（設定・申請の準備）', preview.includes('設定：事業者') && (!draftTarget || preview.includes('申請の準備 1件')), preview);
      // 読み込みは、ページを読み直さずに画面へ反映する（読み直すと、この目印が消える）
      await page.evaluate(() => {
        window.__noReload = true;
      });
      await page.click('#me-keep button:has-text("この内容で置きかえる")');
      await page.waitForFunction(s => (document.querySelector(s) || {}).textContent?.startsWith('ファイルから読み込みました'), MSG, { timeout: 5000 }).catch(() => {});
      const back = await stored(page);
      // 下書きを見る制度が無い日（下書きのある制度が、どれも締切を過ぎた）は申請の記録を作らないので、保存の前は記録が無く（null）、読み込むと空の記録（{}）。どちらも「記録なし」
      const appsOf = v => JSON.stringify(v || {});
      check(
        where,
        '読み込むと、設定・申請の記録・ウォッチがもどる（ページは読み直さない）',
        JSON.stringify(back.profile) === JSON.stringify(before.profile) &&
          appsOf(back.apps) === appsOf(before.apps) &&
          (await text(MSG)) === 'ファイルから読み込みました。設定・ウォッチ・申請の記録を置きかえました。' &&
          (await page.evaluate(() => window.__noReload === true)) &&
          (await openSettings(page), (await readField(page, 'staff')) === String(before.profile.staff)),
        { back, before }
      );
      if (draftTarget) {
        const mine = page.locator(`#me-apps [data-app="${draftTarget.id}"]`);
        const nMain = await (async () => {
          await go(page, 'apply/' + draftTarget.id);
          const n = await count('#ap-needs .k-ck:not(.ap-some) li');
          await go(page, 'me');
          return n;
        })();
        check(where, '読み込んだ申請の記録が、マイページに出る（そろえた書類の数も）', (await mine.count()) === 1 && (await mine.locator('h3').textContent()) === shortOf(draftTarget) && (await mine.locator('.k-prog').textContent()).startsWith(nMain > 1 ? `書類は、${tsu(nMain)}のうち1つ` : '書類は、そろいました'), await text('#me-apps'));
      }

      /* ---------- 申請の準備 ---------- */
      if (draftTarget) {
        const stepNow = () => stepOn(page);
        await page.click(`#me-apps [data-app="${draftTarget.id}"] button[data-act]`);
        await page.waitForSelector('section.view[data-view="apply"]');
        check(where, '記録から、続きの段階を開く', (await text('#ap-name')) === draftTarget.name && (await stepNow()) === '書類をそろえる', await stepNow());
        await pressStep(page, 'check');
        check(where, '段階の見出しで移り、フォーカスがいまの段階に', (await stepNow()) === '対象を確かめる' && (await focusIs(page, '#v-apply .ap-h[aria-current="step"]')), await focusAt(page));
        const why = page.locator('#ap-check .ap-why .k-fold-t');
        await why.click();
        const whyBody = page.locator(`[id="${await why.getAttribute('aria-controls')}"]`);
        check(where, '対象の確認：段階のことばと理由', (await count('#ap-check .k-state')) === 1 && Object.values(LV_NAME).includes(await text('#ap-check .k-state')) && (await whyBody.locator('.ap-reasons li').count()) >= 1, undefined);
        check(where, '対象の確認：公式の条件を開く（aria-expanded・aria-controls）', (await why.getAttribute('aria-expanded')) === 'true' && (await whyBody.isVisible()) && (await whyBody.locator('.ap-list li').count()) === (draftTarget.criteria || []).length, undefined);
        await noOverflow('申請の準備（対象の確認）', '#v-apply');
        await shot('apply-1');
        await pressStep(page, 'needs');
        const nMain = await count('#ap-needs .k-ck:not(.ap-some) li');
        check(where, 'そろえるもの：そろった数（読み上げる）', (await text('#ap-needs .k-cn')) === headCount(1, nMain) && (await page.locator('#ap-needs .k-cn').getAttribute('role')) === 'status', await text('#ap-needs .k-cn'));
        await noOverflow('申請の準備（そろえるもの）', '#v-apply');
        await shot('apply-2');
        await pressStep(page, 'draft');
        check(where, '下書き：AIのサーバーがないときは、ひな形だけ', (await count('#v-apply button:has-text("AIに下書きを頼む")')) === 0 && (await count('#v-apply .ap-send')) === 0, undefined);
        await page.fill('#aq1', Q1);
        await page.fill('#aq2', Q2);
        await page.click('#ap-make');
        const tas = page.locator('#v-apply textarea[id^="ad-"]');
        check(where, '下書き：項目ごとに欄ができる', (await tas.count()) === draftTarget.apply.draft.parts.length, await tas.count());
        // 【要記入】の印は、入力欄の文字と重なる（書式と大きさがそろう）
        const align = await page.evaluate(() =>
          [...document.querySelectorAll('#v-apply .ap-hl')].map(h => {
            const b = h.querySelector('.ap-hl-b');
            const t = h.querySelector('textarea');
            const keys = ['fontSize', 'fontFamily', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'whiteSpace', 'wordBreak', 'overflowWrap'];
            const cb = getComputedStyle(b);
            const ct = getComputedStyle(t);
            const diff = keys.filter(k => cb[k] !== ct[k] && !(k === 'whiteSpace' && /pre-wrap|break-spaces/.test(cb[k]) && /pre-wrap|break-spaces/.test(ct[k]))).map(k => `${k}:${cb[k]}/${ct[k]}`);
            const rb = b.getBoundingClientRect();
            const rt = t.getBoundingClientRect();
            return { diff, w: Math.abs(rb.width - rt.width), x: Math.abs(rb.left - rt.left), y: Math.abs(rb.top - rt.top), marks: b.querySelectorAll('mark').length };
          })
        );
        check(where, '下書き：【要記入】の印は入力欄の文字と重なる（書式・幅・位置）', align.length > 0 && align.every(a => a.diff.length === 0 && a.w < 1 && a.x < 1 && a.y < 1), align);
        check(where, '下書き：【要記入】に印', align.reduce((n, a) => n + a.marks, 0) >= 1, align.map(a => a.marks));
        await noOverflow('申請の準備（下書き）', '#v-apply');
        await shot('apply-3');
        await shot('apply-draft', { el: '#ap-draft' });
        // 長く書いても、欄の中に隠れない
        const firstTa = tas.first();
        await firstTa.fill((await firstTa.inputValue()) + '\n' + Array.from({ length: 12 }, (_, i) => `${i + 1}行目の書き足し。`).join('\n'));
        const fit = await firstTa.evaluate(t => ({ sh: t.scrollHeight, ch: t.clientHeight, bh: t.previousElementSibling.getBoundingClientRect().height, th: t.getBoundingClientRect().height }));
        check(where, '下書き：長く書いても、欄の中に隠れない（印の層と同じ高さ）', fit.sh <= fit.ch + 1 && Math.abs(fit.bh - fit.th) < 1, fit);
        await pressStep(page, 'submit');
        check(where, '提出：書き足すところが残っていると伝え、下書きにもどれる', (await text('#ap-end')).includes('まだ書き足すところ') && (await count('#ap-end button:has-text("下書きにもどる")')) === 1, undefined);
        check(where, '提出：ご本人が提出すると書き、「このサイトについて」へ', (await text('#ap-end')).includes('提出は、ご本人が行います') && (await page.locator('#ap-end a[href="#about/about-apply"]').count()) === 1, undefined);
        // 窓口を開くボタンは、先に済ませる手順の期限を過ぎていれば目立たせない（強さの印ではさがさない。日によって変わる）
        const ext = await page.locator('#ap-end a.btn[target="_blank"]').evaluate(a => ({ href: a.getAttribute('href'), target: a.target, rel: a.rel, cls: a.className }));
        check(where, '提出：公式の窓口は新しいタブ', ext.href === draftTarget.apply.url && ext.target === '_blank' && ext.rel.includes('noopener'), ext);
        const quiet = isCutPastOn(draftTarget, today);
        check(where, `提出：窓口を開くボタンは、手順の期限を${quiet ? '過ぎたので目立たせない' : '過ぎていなければ目立たせる'}`, ext.cls.split(/\s+/).includes('btn-ghost') === quiet, ext);
        await noOverflow('申請の準備（提出）', '#v-apply');
        await shot('apply-4');
        await page.click('#ap-end button:has-text("下書きにもどる")');
        await focusIs(page, '#ap-draft-b');
        check(where, '「下書きにもどる」で下書きの段階へ', (await stepNow()) === '下書きをつくる' && (await focusAt(page)).includes('ap-draft-b'), await stepNow());
      }
      if (overApply) {
        await go(page, 'apply/' + overApply.id);
        check(where, `受付が終わった制度（${overApply.id}）：申請の準備の、帯の答えで知らせる`, (await text('#v-apply .k-band .k-ans')) === 'この回の受付は、終わりました。', await text('#v-apply .k-band'));
      }
      // 下書きのひな形がない制度：段階に「下書きをつくる」を出さず、手伝うことの説明も下書きを約束しない（この制度で手伝えることだけ）。
      // 提出の段階に、提出先と、公式ページ（新しいタブ）、申請のしかた（データの説明）。窓口で相談する制度（生活保護）・
      // 求職の申込みから始まる制度（基本手当）もあるので、様式に記入するとは言わない。下書きが要らないとも言わない
      for (const nd0 of [noDraft, ...programs.filter(p => ['kihon', 'seiho'].includes(p.id) && p.apply && !p.apply.draft && !isOver(p))].filter((p, i, a) => p && a.indexOf(p) === i)) {
        await go(page, 'apply/' + nd0.id);
        await page.waitForFunction(n => (document.getElementById('ap-name') || {}).textContent === n, nd0.name);
        const names = await stepNames(page);
        const want = ['対象を確かめる', ...(nd0.apply.needs.length ? ['書類をそろえる'] : []), '提出する'];
        check(where, `下書きのない制度（${nd0.id}）：段階は、データにあるものだけ（${want.join('・')}）。「下書き」の段階は出さない`, JSON.stringify(names) === JSON.stringify(want), names);
        await page.click('#ap-about .k-fold-t');
        const lead = await page.locator('#ap-about .k-dl > div').evaluateAll(ds => (ds.find(d => d.querySelector('dt').textContent === 'この画面で手伝うこと') || { lastChild: { textContent: '' } }).lastChild.textContent);
        check(
          where,
          `下書きのない制度（${nd0.id}）：「この画面で手伝うこと」は、手伝えることだけ（下書きと言わない）`,
          !lead.includes('下書き') && lead.startsWith(nd0.apply.needs.length ? '対象の確認と、そろえるものの一覧を手伝い、' : '対象の確認を手伝い、') && lead.includes('提出は、ご本人が行います。'),
          lead
        );
        await pressStep(page, 'submit');
        const nd = await text('#v-apply');
        check(where, `下書きのない制度（${nd0.id}）：提出の段階に提出先。様式に記入するとも、下書きが要らないとも言わない`, (await page.locator('#ap-end h3').textContent()) === `提出先：${nd0.apply.where}` && !nd.replace(nd0.apply.whereNote || '', '').includes('様式') && !/下書きは(要り|いり)ません/.test(nd) && !nd.includes('下書き'), nd.slice(0, 200));
        if (/^https:/.test(nd0.apply.url)) {
          const lk = await page.locator('#ap-end a.btn[target="_blank"]').evaluate(a => ({ href: a.getAttribute('href'), target: a.target, rel: a.rel }));
          check(where, `下書きのない制度（${nd0.id}）：提出先の公式ページは、新しいタブで`, lk.href === nd0.apply.url && lk.target === '_blank' && lk.rel.includes('noopener'), lk);
        }
        check(where, `下書きのない制度（${nd0.id}）：申請で気をつけることをAIに聞ける（前の「下書き」の段階にあったもの）`, (await count('#ap-end button:has-text("気をつけることをAIに聞く")')) === 1, undefined);
        if (nd0.apply.whereNote) {
          check(where, `下書きのない制度（${nd0.id}）：申請のしかた（データの説明）を、提出先の下に出す`, (await page.locator('#ap-end').evaluate(e => e.textContent)).includes(nd0.apply.whereNote) && (await page.locator('#ap-end h3 + p').isVisible()), undefined);
          if (nd0.id === 'kihon') await shot('apply-nodraft-kihon');
        }
        await noOverflow(`申請の準備（下書きのない制度 ${nd0.id}）`, '#v-apply');
      }
      // 前の版の記録・アドレスが、この制度にない「下書き」を指していたら、その前の段階（書類をそろえる。なければ対象を確かめる）を開く
      if (noDraft) {
        const before = noDraft.apply.needs.length ? '書類をそろえる' : '対象を確かめる';
        await go(page, `apply/${encodeURIComponent(noDraft.id)}/draft`);
        const cur = await stepOn(page);
        check(where, `下書きのない制度（${noDraft.id}）：「下書き」を指すアドレスは、その前の段階（${before}）を開く`, cur === before, cur);
        const apps1 = await page.evaluate(id => {
          const v = JSON.parse(localStorage.getItem('yukue.apps') || '{}');
          v[id] = { step: 2, checks: {}, q1: '', q2: '', draft: {}, done: '' };
          localStorage.setItem('yukue.apps', JSON.stringify(v));
          return v;
        }, noDraft.id);
        // 保存を書きかえたので、読み込み直して開く
        await page.goto('about:blank');
        await start(page, BASE, 'apply/' + encodeURIComponent(noDraft.id));
        const cur2 = await stepOn(page);
        check(where, `下書きのない制度（${noDraft.id}）：「下書き」の段階のままの記録は、その前の段階（${before}）を開く`, cur2 === before && !!apps1[noDraft.id], cur2);
        // 記録は、開いただけでは書きかえない
        const rec = await page.evaluate(id => (JSON.parse(localStorage.getItem('yukue.apps') || '{}')[id] || {}).step, noDraft.id);
        check(where, `下書きのない制度（${noDraft.id}）：開いただけでは、記録を書きかえない`, rec === 2, rec);
        await page.evaluate(id => {
          const v = JSON.parse(localStorage.getItem('yukue.apps') || '{}');
          delete v[id];
          localStorage.setItem('yukue.apps', JSON.stringify(v));
        }, noDraft.id);
        await page.goto('about:blank');
        await start(page, BASE, 'find');
      }

      /* ---------- 申請の準備：制度の指定がない・知らない制度・申請の準備ができない制度 ---------- */
      {
        const apps0 = JSON.stringify((await stored(page)).apps);
        const plain = programs.find(p => !p.apply);
        const cases = [
          ['apply/no-such-program', '指定された制度が見つかりませんでした'],
          ...(plain ? [['apply/' + plain.id, `「${plain.name}」は、ここでは申請の準備ができません`]] : [])
        ];
        for (const [hash, want] of cases) {
          await go(page, hash);
          await page.waitForFunction(w => (document.querySelector('#v-apply .ap-none-t') || {}).textContent === w, want, { timeout: 4000 }).catch(() => {});
          check(
            where,
            `申請の準備（#${hash}）：「${want}」と書き、制度をさがすへ。記録は作らない`,
            (await page.locator('#v-apply .ap-none-t').textContent()) === want && (await count('#v-apply .k-band a.btn[href^="#find"]')) === 1 && (await count('#v-apply .k-steps')) === 0 && JSON.stringify((await stored(page)).apps) === apps0,
            { h2: await text('#v-apply .ap-none-t'), apps: (await stored(page)).apps }
          );
        }
        await noOverflow('申請の準備（制度の指定なし）', '#v-apply');
      }

      /* ---------- 390px：押すところの高さ・小さな文字のコントラスト・文節で折り返す・選択欄 ---------- */
      if (size.width < 760) {
        const small = [];
        const short = [];
        for (const [hash, sel] of [
          ['find', '#v-find'],
          ['me', '#v-me'],
          ...(draftTarget ? [['apply/' + draftTarget.id, '#v-apply']] : [])
        ]) {
          await go(page, hash);
          // 開けるもの（くわしく・たたんだ説明・設定の欄）を開いてから測る（中の押すところと小さな文字も見る）
          await page.evaluate(sel => document.querySelectorAll(`${sel} :is(.k-more-b, .k-fold-t, [data-open="settings"])[aria-expanded="false"]`).forEach((b, i) => i < 8 && b.click()), sel);
          const r = await page.evaluate(sel => {
            const TARGETS = '.chip, .btn, .tog, .srcl, button.lnk, .k-fold-t, .k-local button, .k-local a, select, input:not([type="checkbox"], [type="file"])';
            const out = [];
            for (const el of document.querySelectorAll(`${sel} :is(${TARGETS})`)) {
              const b = el.getBoundingClientRect();
              if (!b.width || !b.height || el.closest('[hidden],.sr')) continue;
              if (b.height < 43.5) out.push(`${el.tagName.toLowerCase()}.${el.className}「${el.textContent.trim().slice(0, 16)}」${Math.round(b.height)}px`);
            }
            return out;
          }, sel);
          small.push(...r);
          // 文字の、背景との明るさの比（24px から、または太い 19px からは 3、ほかは 4.5 以上）。色は、キャンバスで sRGB にして比べる
          const c = await page.evaluate(sel => {
            const cv = document.createElement('canvas');
            cv.width = cv.height = 1;
            const g = cv.getContext('2d', { willReadFrequently: true });
            const rgb = col => {
              g.clearRect(0, 0, 1, 1);
              g.fillStyle = '#000';
              g.fillStyle = col;
              g.fillRect(0, 0, 1, 1);
              return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
            };
            const lum = ([r, gg, b]) => {
              const f = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
              return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b);
            };
            const bgOf = el => {
              for (let e = el; e; e = e.parentElement) {
                const b = getComputedStyle(e).backgroundColor;
                if (b && b !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(b)) return b;
              }
              return getComputedStyle(document.body).backgroundColor;
            };
            const out = new Set();
            for (const el of document.querySelectorAll(`${sel} *`)) {
              if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.closest('.sr, option, .ap-hl, svg')) continue;
              const st = getComputedStyle(el);
              if (!el.getBoundingClientRect().width || el.disabled) continue;
              const px = parseFloat(st.fontSize);
              const a = lum(rgb(st.color));
              const b = lum(rgb(bgOf(el)));
              const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
              if (ratio < (px >= 24 || (px >= 18.66 && Number(st.fontWeight) >= 700) ? 3 : 4.5)) out.add(`${el.tagName.toLowerCase()}.${el.className}「${el.textContent.trim().slice(0, 12)}」 ${ratio.toFixed(2)}`);
            }
            return [...out];
          }, sel);
          short.push(...c);
        }
        check(where, '390px：押すところ（札・ボタン・ことばのボタン・たたんだ1行・帯のメニュー・入力欄）は高さ44px以上', small.length === 0, small.slice(0, 8));
        check(where, '390px：どの文字も、背景との明るさの比は4.5以上（大きな字は3以上）', short.length === 0, short.slice(0, 8));
        await go(page, 'find');
        // 語の途中で切らない：文節ごとのまとまり（<wbr> と、折らないまとまり）で折り返す。帯の答えと、行の名前で見る
        const wb = await page.evaluate(() => {
          const out = [];
          for (const el of document.querySelectorAll('#v-find .k-ans, #v-find .k-sup, #v-find .fd-row h3')) if (el.getClientRects().length && !['keep-all', 'auto-phrase'].includes(getComputedStyle(el).wordBreak)) out.push(`${el.className || el.tagName}：${getComputedStyle(el).wordBreak}`);
          return [...new Set(out)];
        });
        check(where, '390px：帯の答え・その下の行・行の名前は、文節で折り返す（語の途中で切らない）', wb.length === 0, wb);
        await go(page, 'me');
        await openSettings(page);
        const cut = await selectsCut(page);
        check(where, '390px：マイページの選択欄は、いちばん長い選択肢が切れない幅', cut.length === 0 && (await count('#v-me select')) > 0, cut);
      }

      await context.close();
      check(where, 'コンソールのエラー・警告がない', errors.length === 0, errors);
      summary.push({ where, errors: errors.length });
    }
  }

  /* ---------- AIに下書きを頼む（サーバーの場所を入れたビルド） ---------- */
  if (!want('ai')) {
    // しぼったので見ない
  } else if (AI_BASE && API && draftTarget) {
    for (const size of SIZES) {
      const where = `AI/${size.name}`;
      console.log(`\n== ${where} ==`);
      const sent = [];
      let reply = null;
      let hold = null;
      const apiRoute = async (route, url) => {
        const req = route.request();
        // 本物のサーバーと同じく、待ち時間（Retry-After）を画面から読めるようにする
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Accept', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Expose-Headers': 'Retry-After' };
        try {
          if (req.method() === 'OPTIONS') return await route.fulfill({ status: 204, headers: cors });
          if (!url.endsWith('/api/draft')) return await route.abort();
          sent.push(JSON.parse(req.postData() || 'null'));
          if (hold) await hold;
          const r = reply;
          if (r === 'network') return await route.abort('connectionrefused');
          return await route.fulfill({ status: r.status, headers: { ...cors, 'Content-Type': 'application/json', ...(r.headers || {}) }, body: typeof r.body === 'string' ? r.body : JSON.stringify(r.body) });
        } catch {
          // 画面の側でやめたあとは、答えを返せない（それでよい）
        }
      };
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: 'light' }, AI_BASE, apiRoute);
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      const status = () => text('#ap-draft .ap-msg[role="status"]');
      /** 押したあと、AIの下書きができたと言うまで待つ（頼んだとたんに「書いています…」に変わるので、前の知らせとは取りちがえない） */
      const made = p => p.waitForFunction(() => document.querySelector('#ap-draft .ap-msg[role="status"]').textContent.startsWith('AIが下書きを作りました。'), null, { timeout: 8000 });
      const parts = draftTarget.apply.draft.parts;
      /** AIに頼む。下書きがあって、置きかえの確認を求められたら、もう一度押す */
      const askAi = async () => {
        const armed = page.locator('#v-apply button:has-text("もう一度押すと置きかえます")');
        if (!(await armed.count())) await page.click('#v-apply button:has-text("AIに下書きを頼む")');
        if (await armed.count()) await armed.click();
      };
      const usage = { inputTokens: 1, outputTokens: 1 };
      const ok = { status: 200, body: { stop: 'end', programId: draftTarget.id, sections: parts.map(x => ({ id: x.id, name: x.name, text: `AIの下書き：${x.name}。${Q1}\n【要記入：数字】` })), note: 'これは下書きです。事実を確かめてください。', usage } };

      /** マイページの「情報の扱い」だけを撮る（固定した上下の帯は、そのあいだだけ隠す） */
      const shotAiSec = async name => {
        if (!SHOTS) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.addStyleTag({ content: '.hdr,.tabbar{visibility:hidden !important}' }).then(h => h.evaluate(e => (e.id = 'shot-hide')));
        await page.locator('#me-info').screenshot({ path: path.join(SHOTS, `${name}-${size.name}-light.png`) });
        await page.evaluate(() => document.getElementById('shot-hide').remove());
      };

      await start(page, AI_BASE, 'me');
      await page.click('#v-me button:has-text("創業2年の個人事業主")');
      {
        // 「設定の要約をAIに送る」は、はじめはオフ（例でためしても、オンにはしない）。切りかえのそばに、送る要約を全部書く（切らない）。
        // 手元の規則とのちがいは、すぐ下のたたんだ説明（「AIに送るものと、送ったあと」）で言う（長い文は、たたむ）
        const sw = await text('#v-me label[for="pf-ai"]');
        const what = await page.locator('#v-me label[for="pf-ai"] .ai-sw-what').evaluate(e => ({ cut: e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis', vis: e.getBoundingClientRect().height > 0 }));
        check(
          where,
          'マイページ：「設定の要約をAIに送る」は、はじめはオフ。オンにすると送る要約を、切らずに全部書く。説明の長い文は切りかえに並べない',
          !(await page.locator('#pf-ai').isChecked()) &&
            sw.startsWith('設定の要約をAIに送る') &&
            /オンにすると送る要約：「立場：事業者／.+」$/.test(sw) &&
            !what.cut &&
            what.vis &&
            !sw.includes('オフでも') &&
            (await text('#v-me')).includes('AIには設定を渡しません。'),
          { sw, what }
        );
      }
      await page.locator('#pf-ai').check();
      check(where, 'マイページ：オンにすると、送る要約を1行で書く', /^設定の要約をAIに送る\s*送る要約：「立場：事業者／.+」/.test(await text('#v-me label[for="pf-ai"]')), await text('#v-me label[for="pf-ai"]'));
      check(where, 'マイページ：サーバーがあり、設定を使うときは、いつ設定の要約を送るかを1行で書く', (await text('#v-me')).includes('AIに聞くときと、AIに下書きを頼むときに、設定の要約を送ります。'), undefined);
      const meFold = page.locator('#me-info .k-fold-t:has-text("AIに送るものと、送ったあと")');
      await meFold.click();
      const meSent = await page.locator(`[id="${await meFold.getAttribute('aria-controls')}"]`).evaluate(e => (e.hidden ? '(閉じている)' : e.innerText));
      check(
        where,
        'マイページ：開くと、送る要約・ほかに送るもの（やりとり・画面の名前・下書きの答え）・送るとき・送り先を書く',
        (await meFold.getAttribute('aria-expanded')) === 'true' &&
          /送る設定の要約：「立場：事業者／.+」/.test(meSent) &&
          meSent.includes('AIに聞く：質問と、それまでのやりとり（AIの答えもふくむ）、見ている画面の名前（開いている項目や制度の名前もふくむ）を送ります。') &&
          meSent.includes('設定の要約は、AIにつながると分かっているときだけ添えます') &&
          meSent.includes('「AIに下書きを頼む」を押したときに、どの制度の下書きか、下書きの問いへの答え、設定の要約を送ります。') &&
          meSent.includes('AIの会社（Anthropic）') &&
          meSent.includes('この切りかえは、はじめはオフです。設定のファイルから読み込んだときも、オフになります。オフでも、かんたん応答と、合う制度の判定には、このブラウザーの中で設定を使います。そのときは、どこにも送りません。'),
        meSent
      );
      await shotAiSec('me-ai-on');
      await page.locator('#pf-ai').uncheck();
      {
        // 設定を使わないとき：設定は渡さないが、質問・やりとり・画面の名前・下書きの答えは送ると書く（「それだけ」とは言わない）
        const all = await text('#v-me');
        check(where, 'マイページ：設定を使わないときは、設定を渡さないと書く（「送るのはそれだけ」とは言わない）', all.includes('AIには設定を渡しません。') && !all.includes('送るのは、質問や下書きの答えだけです') && (await meFold.count()) === 1, all.slice(0, 200));
        // 送るものの一覧は、開いたまま中身だけが変わる
        const offSent = await page.locator(`[id="${await meFold.getAttribute('aria-controls')}"]`).evaluate(e => (e.hidden ? '(閉じている)' : e.innerText));
        check(
          where,
          'マイページ：設定を使わないときも、やりとり・見ている画面の名前・下書きの答えを送ると書き、設定の要約は送ると言わない',
          (await meFold.getAttribute('aria-expanded')) === 'true' && offSent.includes('それまでのやりとり（AIの答えもふくむ）') && offSent.includes('見ている画面の名前（開いている項目や制度の名前もふくむ）') && offSent.includes('どの制度の下書きか、下書きの問いへの答えを送ります。') && !offSent.includes('設定の要約') && offSent.includes('AIの会社（Anthropic）'),
          offSent
        );
        await shotAiSec('me-ai-off');
      }
      {
        // 設定のファイルは「設定の要約をAIに送る」を持ち運ばない。オンと書いてあるファイルも、オフで読み込む（オンにするのは、この端末で本人が切りかえたとき）
        await page.locator('#pf-ai').check();
        const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#me-keep button:has-text("ファイルに保存")')]);
        const saved = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
        check(where, 'ファイル：「設定の要約をAIに送る」は入れない（オンにしていても）', saved.profile && saved.profile.kind === 'biz' && !('sendToAi' in saved.profile), saved.profile);
        await page.setInputFiles('#me-keep input[type="file"]', { name: 'on.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...saved, profile: { ...saved.profile, sendToAi: true } })) });
        await page.waitForSelector('#me-keep div.me-load');
        const pre = await text('#me-keep div.me-load');
        check(where, 'ファイル：オンと書いてあるファイルも受け取り、置きかえる前に、オフになると言う', pre.includes('「設定の要約をAIに送る」は、オフになります（この端末で、またオンにできます）。'), pre);
        await page.click('#v-me button:has-text("この内容で置きかえる")');
        await page.waitForFunction(s => (document.querySelector(s) || {}).textContent?.startsWith('ファイルから読み込みました'), MSG, { timeout: 5000 }).catch(() => {});
        const res = await text(MSG);
        check(
          where,
          'ファイル：読み込むと、オフ（保存もオフ）。結果の1行も、オフになったと言う',
          !(await page.locator('#pf-ai').isChecked()) && (await stored(page)).profile.sendToAi === false && res === 'ファイルから読み込みました。設定・ウォッチ・申請の記録を置きかえました。「設定の要約をAIに送る」は、オフになりました。',
          res
        );
        // オフのときに読み込んでも、切りかえのことは言わない（変わらないので）
        await page.setInputFiles('#me-keep input[type="file"]', { name: 'on.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...saved, profile: { ...saved.profile, sendToAi: true } })) });
        await page.waitForSelector('#me-keep div.me-load');
        check(where, 'ファイル：オフのときは、切りかえのことを言わない', !(await text('#me-keep div.me-load')).includes('設定の要約をAIに送る'), await text('#me-keep div.me-load'));
        await page.click('#me-keep div.me-load button:has-text("やめる")');
      }
      await page.locator('#pf-ai').check();
      await go(page, 'apply/' + draftTarget.id);
      await pressStep(page, 'draft');
      check(where, '「AIに下書きを頼む」を出す', (await count('#v-apply button:has-text("AIに下書きを頼む")')) === 1, undefined);
      // 申請の準備にも、同じ切りかえを出す（マイページでオンにしたので、オン）
      check(where, '申請の準備：「設定の要約をAIに送る」を出し、マイページと同じ（オン）。送る要約を1行で書く', (await page.locator('#ad-ai').isChecked()) && /送る要約：「立場：事業者／.+」/.test(await text('#v-apply label[for="ad-ai"]')), await text('#v-apply .ap-send'));
      check(where, '送るもの：1行（2つの答えと、設定の要約）', (await text('#v-apply .ap-send p')).includes('2つの答えと、設定の要約') && !(await page.locator('#v-apply .ap-send .k-fold-b').isVisible()), await text('#v-apply .ap-send'));
      await page.click('#v-apply .ap-send .k-fold-t');
      check(where, '送るもの：開くと、要約そのものと送り先', (await page.locator('#v-apply .ap-send .k-fold-b').isVisible()) && /設定の要約：「立場：事業者／.+」/.test(await text('#v-apply .ap-send .k-fold-b')) && (await text('#v-apply .ap-send')).includes('AIの会社（Anthropic）'), await text('#v-apply .ap-send'));
      {
        // 手元の規則とのちがい（オフでも、このブラウザーの中で設定を使う）は、切りかえのそばに並べず、開いた説明で言う
        const apSent = await text('#v-apply .ap-send');
        check(
          where,
          '送るもの：開くと、ファイルから読み込んでもオフになることと、オフでも手元で設定を使うことを書く。切りかえのそばには並べない',
          apSent.includes('設定のファイルから読み込んだときも、オフになります。') && apSent.includes('オフでも、かんたん応答と、合う制度の判定には、このブラウザーの中で設定を使います。そのときは、どこにも送りません。') && !(await text('#v-apply label[for="ad-ai"]')).includes('オフでも'),
          apSent
        );
      }
      await page.click('#v-apply button:has-text("AIに下書きを頼む")');
      check(where, '答えがないと送らない', sent.length === 0 && (await status()) === '2つの質問に答えてから押してください。', sent.length);
      await page.fill('#aq1', Q1);
      await page.fill('#aq2', Q2);
      // 下書きがまだ無いときに断られる：ひな形で作り、サーバーが言った待ち時間を添える
      reply = { status: 429, body: { error: { code: 'rate_limited', message: '短い時間に多く使われています。しばらくしてから、もう一度お試しください。' } }, headers: { 'Retry-After': '120' } };
      await page.click('#v-apply button:has-text("AIに下書きを頼む")');
      await page.waitForFunction(() => /^AIの下書きを使え/.test(document.querySelector('#ap-draft .ap-msg[role="status"]').textContent));
      const tpl = await page.locator('#v-apply textarea[id^="ad-"]').first().inputValue();
      check(
        where,
        '下書きがまだ無いときに断られる：ひな形で作り、待ち時間（Retry-After：約2分）を添える',
        (await status()) === 'AIの下書きを使えなかったので、ひな形で作りました。短い時間に多く使われています。しばらくしてから、もう一度お試しください。（約2分待ってから、もう一度お試しください）' && tpl.includes(Q1),
        await status()
      );
      // うまくいく（いまの下書きを置きかえるので、もう一度押す）
      reply = ok;
      await askAi();
      await made(page);
      const body0 = sent[sent.length - 1] || {};
      check(where, 'うまくいく：送ったのは制度・2つの答え・設定の要約だけ', body0.programId === draftTarget.id && body0.answers && body0.answers.q1 === Q1 && body0.answers.q2 === Q2 && /^立場：事業者/.test(body0.profile || '') && Object.keys(body0).sort().join() === 'answers,profile,programId', body0);
      const v0 = await page.locator('#v-apply textarea[id^="ad-"]').first().inputValue();
      check(where, 'うまくいく：AIの下書きが入り、【要記入】に印', v0.startsWith('AIの下書き：') && (await count('#v-apply .ap-hl-b mark')) === parts.length && (await status()).startsWith('AIが下書きを作りました。'), v0);
      check(where, 'うまくいく：AIの注意を添える', (await text('#ap-draft')).includes('これは下書きです。事実を確かめてください。'), undefined);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `apply-ai-${size.name}-light.png`), fullPage: true });
      // 置きかえる前に、もう一度押す（その間は送らない）
      const n0 = sent.length;
      await page.click('#v-apply button:has-text("AIに下書きを頼む")');
      check(where, '下書きがあるときは、置きかえる前にもう一度押す（まだ送らない）', sent.length === n0 && (await status()) === 'もう一度押すと、いまの下書きを置きかえます。', sent.length);
      // 失敗のしかたごと：ひな形に切りかえて、理由を1行
      const fails = [
        ['断られる（429）', { status: 429, body: { error: { code: 'rate_limited', message: '短い時間に多く使われています。しばらくしてから、もう一度お試しください。' } }, headers: { 'Retry-After': '30' } }, '（約1分待ってから、もう一度お試しください）'],
        ['AIの設定がない（503）', { status: 503, body: { error: { code: 'not_configured', message: '' } } }, 'AIのサーバーに、AIを使うための設定がありません。'],
        ['つながらない', 'network', 'AIのサーバーにつながりませんでした'],
        ['読めない答え', { status: 200, body: '<html>' }, 'AIのサーバーから、読めない答えが返ってきました。'],
        ['AIが控えた', { status: 200, body: { stop: 'refusal', programId: draftTarget.id, message: 'この内容の下書きは書けません。', usage } }, 'この内容の下書きは書けません。'],
        ['ちがう制度の答え', { status: 200, body: { ...ok.body, programId: 'other' } }, 'AIのサーバーから、読めない答えが返ってきました。']
      ];
      // いまの下書き（AIの下書き）があるときに失敗したら、下書きはそのまま。ひな形で上書きしない
      for (const [label, r, word] of fails) {
        reply = r;
        const n = sent.length;
        const keep0 = await page.locator('#v-apply textarea[id^="ad-"]').evaluateAll(ts => ts.map(t => t.value));
        await askAi();
        await page.waitForFunction(() => /^AIの下書きを使え/.test(document.querySelector('#ap-draft .ap-msg[role="status"]').textContent));
        const msg = await status();
        const now = await page.locator('#v-apply textarea[id^="ad-"]').evaluateAll(ts => ts.map(t => t.value));
        check(
          where,
          `${label}：いまの下書きはそのままにして、理由を1行`,
          sent.length === n + 1 && msg.startsWith('AIの下書きを使えませんでした。いまの下書きはそのままです。') && msg.includes(word) && JSON.stringify(now) === JSON.stringify(keep0) && now[0].startsWith('AIの下書き：'),
          { msg, v: now[0].slice(0, 60) }
        );
      }
      // やめる：下書きは変えない
      let release;
      hold = new Promise(r => (release = r));
      reply = ok;
      const keep = await page.locator('#v-apply textarea[id^="ad-"]').first().inputValue();
      await askAi();
      await page.waitForSelector('#ap-draft button:has-text("やめる")');
      check(where, '書いている間は、知らせて、やめられる', (await status()) === 'AIが下書きを書いています…', await status());
      await page.click('#ap-draft button:has-text("やめる")');
      await page.waitForFunction(() => /取り消しました/.test(document.querySelector('#ap-draft .ap-msg[role="status"]').textContent));
      release();
      hold = null;
      check(where, 'やめると、下書きは変えない', (await page.locator('#v-apply textarea[id^="ad-"]').first().inputValue()) === keep && (await status()) === '取り消しました。下書きは変えていません。', await status());
      // 設定を使わないときは、要約を送らない
      await go(page, 'me');
      await page.locator('#pf-ai').uncheck();
      await go(page, 'apply/' + draftTarget.id);
      check(where, '設定を使わないときは「設定は送りません」と書く', (await text('#v-apply .ap-send')).includes('（設定は送りません）') && !(await page.locator('#v-apply .ap-send').evaluate(e => e.textContent)).includes('設定の要約：'), await text('#v-apply .ap-send'));
      // 申請の準備の切りかえは、マイページと同じ設定を変える（ここでオンにすると、マイページでもオン。切ると、また送らない）
      check(where, '申請の準備の切りかえも、マイページで切ったのでオフ', !(await page.locator('#ad-ai').isChecked()) && (await text('#v-apply label[for="ad-ai"]')).includes('オンにすると送る要約：「立場：事業者／'), await text('#v-apply label[for="ad-ai"]'));
      await page.locator('#ad-ai').check();
      check(where, '申請の準備でオンにすると、送るものに設定の要約が入る', (await text('#v-apply .ap-send p')).includes('2つの答えと、設定の要約'), await text('#v-apply .ap-send p'));
      await page.locator('#ad-ai').uncheck();
      check(where, '申請の準備で切ると、また「設定は送りません」', (await text('#v-apply .ap-send')).includes('（設定は送りません）'), await text('#v-apply .ap-send'));
      reply = ok;
      const n1 = sent.length;
      await askAi();
      await made(page);
      check(where, '設定を使わないときは、要約を送らない', sent.length === n1 + 1 && !('profile' in sent[n1]), sent[n1]);
      {
        // ほかのタブ（B。知らせが届いていない）：A で「設定の要約をAIに送る」をオンにしてから B を開き、A で切る。
        // B で頼むと、送らずに、いまの設定（オフ）を出して、押したところで1行。押し直すと、設定の要約なしで送る
        const STALE = 'ほかのタブで内容が変わったので、いまの内容を表示しました。もう一度操作してください。';
        await page.locator('#ad-ai').check();
        const b = await context.newPage();
        b.on('pageerror', e => errors.push('pageerror(B): ' + String(e)));
        await b.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
        await b.goto(AI_BASE + '#apply/' + draftTarget.id);
        await b.waitForSelector('#v-apply .ap-send');
        await closeDock(b);
        check(where, '（確かめの前提）B は「設定の要約をAIに送る」がオン', await b.locator('#ad-ai').isChecked(), undefined);
        await page.locator('#ad-ai').uncheck();
        const bStatus = () => b.locator('#ap-draft .ap-msg[role="status"]').first().innerText();
        const n2 = sent.length;
        reply = ok;
        await b.click('#v-apply button:has-text("AIに下書きを頼む")');
        check(
          where,
          'ほかのタブで「設定の要約をAIに送る」を切ったあと、知らせが届いていないタブで頼むと、送らずに、いまの設定（オフ）を出して1行',
          sent.length === n2 && !(await b.locator('#ad-ai').isChecked()) && (await bStatus()) === STALE && (await b.locator('#v-apply .ap-send p').first().innerText()).includes('（設定は送りません）'),
          { sent: sent.length - n2, said: await bStatus() }
        );
        const bArmed = b.locator('#v-apply button:has-text("もう一度押すと置きかえます")');
        await b.click('#v-apply button:has-text("AIに下書きを頼む")');
        if (await bArmed.count()) await bArmed.click();
        await made(b);
        check(where, 'それを見てから押し直すと、設定の要約なしで送る', sent.length === n2 + 1 && !('profile' in sent[n2]), sent[n2]);
        // 待つあいだに、ほかのタブ（B）が記録を変えた：届いた下書きは書かずに残す。入れると、フォーカスは入れた下書きの最初の欄へ
        let release2;
        hold = new Promise(r => (release2 = r));
        reply = ok;
        await askAi();
        await page.waitForSelector('#ap-draft button:has-text("やめる")');
        const Q2B = Q2 + '（B が書き足した）';
        await b.fill('#aq2', Q2B);
        await page.waitForFunction(v => document.querySelector('#aq2').value === v, Q2B);
        release2();
        hold = null;
        await page.waitForSelector('#v-apply .fd-kept');
        check(where, '待つあいだに、ほかのタブが答えを変えた：届いた下書きは書かずに残し、押したところで1行', (await status()) === STALE && (await count('#v-apply .fd-kept button:has-text("この下書きを入れる")')) === 1, await status());
        await page.locator('#v-apply .fd-kept button:has-text("この下書きを入れる")').focus();
        await page.keyboard.press('Enter');
        // いまの下書きがあるので、もう一度押す（ボタンは同じ所のまま）
        if (await count('#v-apply .fd-kept button:has-text("もう一度押すと置きかえます")')) await page.keyboard.press('Enter');
        await page.waitForSelector('#v-apply .fd-kept', { state: 'detached' });
        await page.waitForFunction(() => document.activeElement && document.activeElement !== document.body, null, { timeout: 4000 }).catch(() => {});
        const put = await page.evaluate(() => ({ focus: document.activeElement ? document.activeElement.id : '', body: document.activeElement === document.body }));
        const rec = ((await stored(page)).apps || {})[draftTarget.id] || {};
        check(
          where,
          '残した下書きを入れると、全部の欄が入り（B の答えは残る）、フォーカスは入れた下書きの最初の欄へ（ページの先頭に落とさない）',
          put.focus === 'ad-' + parts[0].id && !put.body && rec.q2 === Q2B && parts.every(x => (rec.draft || {})[x.id] && rec.draft[x.id].startsWith('AIの下書き：')),
          put
        );
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `apply-ai-kept-put-${size.name}-light.png`) });
        await b.close();
      }
      const m = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(where, '横にはみ出さない（AIの下書き）', m <= 0, m);
      await context.close();
      // サーバーが断った・つながらない、をわざと起こしたときの「読み込めなかった」は除く
      const unexpected = errors.filter(e => !/ERR_CONNECTION_REFUSED|Failed to load resource/.test(e));
      check(where, 'コンソールのエラー・警告がない（わざと起こした失敗を除く）', unexpected.length === 0, errors);
      summary.push({ where, errors: unexpected.length });
    }
  } else {
    console.log('\n（YUKUE_URL_AI・YUKUE_API がないので、「AIに下書きを頼む」は見ない）');
  }

  /* ---------- 時計を動かす：先に済ませる手順の期限と、締切 ---------- */
  // 期限（cutoffs）のある制度のデータから、日を決める：期限の前日・当日・翌日、締切の当日・翌日（日本時間の正午）
  // 作ったときは、期限のある実際の制度（申請の準備の無いもの）も、作った制度とともに見る（YUKUE_CASES=built では、作った制度だけ）
  const cutProgs = cutBuilt ? [...cutReal, cutBuilt.item] : cutReal;
  if (!want('clock')) {
    // しぼったので見ない
  } else if (cutProgs.length) {
    const p0 = cutProgs[0];
    const cut0 = [...p0.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    // p0 と同じ公募の、Jグランツの補助金（画面の lib/callProgram.ts の grantProgram と同じ決まり：制度のデータが、その補助金のページを
    // 書いていて、締切が同じ日）。題が似ているだけのものは選ばない
    // その補助金がデータの日のJグランツに無ければ（公募の回が終わると、Jグランツの一覧から外れる）、作る（cases.cjs の grantForProgram）。
    // 作った補助金と、それを指すように写した p0 は、この時計の文脈の中だけで答える（ほかの確かめの補助金の数は変えない）
    const jgFile = await getJson('programs/jgrants.json').catch(() => ({ items: [] }));
    const tieReal = cases.real(jgFile.items.find(g => !g.procedure && g.end === p0.deadline && jgIdsOf(p0).includes(g.id)) || null);
    const tieBuilt = tieReal ? null : cases.grantForProgram({ programs, jgrants: jgFile }, p0, addDays(cut0.date, -30));
    const jgAll = tieBuilt ? tieBuilt.files['programs/jgrants.json'].items : jgFile.items;
    const jgTied = tieReal || tieBuilt.item;
    const tieFiles = tieBuilt ? tieBuilt.files : {};
    cases.ran('時計', 'Jグランツの同じ補助金の行（時計を動かす：期限の前・期限を過ぎたあと・締切を過ぎたあと）', jgTied, `先に済ませる手順の期限のある制度（${p0.id}）と同じ公募の補助金が、データのJグランツに無い`, tieBuilt && tieBuilt.from);
    const nfkc = t => t.normalize('NFKC').toLowerCase();
    /**
     * 受付中の一覧に、題で絞って並ぶ数（その補助金の題で絞る。締切を過ぎたもの・新しい申請を受け付けていない窓口は入れない。手順の期限を過ぎたものは、
     * Jグランツの締切までは入れる：ホーム・さがす・このサイトについて・AIのサーバーと同じ数え方）
     */
    const listedByTitle = (g, day) => {
      const terms = nfkc(g.title).split(/\s+/).filter(Boolean);
      return jgAll.filter(x => !x.procedure && !(x.end && forms.closedAt(x.end, x.endTime, Date.parse(`${day}T03:00:00Z`))) && terms.every(t => nfkc(`${x.title}\n${x.area}`).includes(t))).length;
    };
    const days = [addDays(cut0.date, -1), cut0.date, addDays(cut0.date, 1), p0.deadline, addDays(p0.deadline, 1)];
    const runs = [];
    for (const size of SIZES) {
      for (const day of days) runs.push({ size, scheme: 'light', day });
      for (const day of [days[0], days[2], days[4]]) runs.push({ size, scheme: 'dark', day });
    }
    for (const { size, scheme, day } of runs) {
      clockDay = day;
      const where = `時計 ${day}/${size.name}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme }, BASE, undefined, tieFiles);
      await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      const flat = t => t.replace(/\s+/g, '');
      const shotEl = async (name, el) => {
        if (!SHOTS) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        // 固定した上下の帯は、撮るあいだだけ隠す（行の上に重なるため）
        await page.addStyleTag({ content: '.hdr,.tabbar{visibility:hidden !important}' }).then(h => h.evaluate(e => (e.id = 'shot-hide')));
        await page.locator(el).scrollIntoViewIfNeeded();
        await page.locator(el).screenshot({ path: path.join(SHOTS, `${name}-${size.name}-${scheme}.png`) });
        await page.evaluate(() => document.getElementById('shot-hide').remove());
      };
      await start(page, BASE, 'me');
      await page.click('#v-me button:has-text("創業2年の個人事業主")');
      await go(page, 'find');
      const said = await text('#v-find .k-band .k-ans');
      const counts = await sectionCounts(page);
      await openAllRows(page);
      const order = await readRows(page);
      const G = groupRules(day);
      check(where, '並べ方（することの組 → 段階 → 動くべき日の近い順 → 締切なし → 期限を過ぎたもの → 受付が終わったもの）', order.length === programs.length && order.every(r => r.group === G.fitOf(byId.get(r.id), r.lv)) && G.inOrder(order, programs), order.map(x => `${x.group}/${x.lv}:${x.id}`));
      check(where, 'いつまでのことばは、その日の時計のとおり（受付が終わったと言うのは、その制度だけ）', order.every(x => x.when === dueWords(byId.get(x.id), day)), order.filter(x => x.when !== dueWords(byId.get(x.id), day)).map(x => `${x.id}：${x.when} ≠ ${dueWords(byId.get(x.id), day)}`));
      const cutRows = await page.locator('#v-find .fd-row:has(.fd-cutpast)').evaluateAll(ls => ls.map(l => l.id.slice(5)).sort());
      check(where, '手順の期限を過ぎたことの文は、その制度だけ', JSON.stringify(cutRows) === JSON.stringify(order.map(x => x.id).filter(id => isCutPastOn(byId.get(id), day)).sort()), cutRows);
      // 期限・締切を過ぎた制度は、「いま申請できそう」の数に入れない（帯の答えも、その日の数）
      const lead = ['now', 'cond', 'when'].find(g => counts[g]);
      check(where, '帯の答えの数は、いちばん上の組の行の数（期限・締切を過ぎた制度を「いま申請できそう」に数えない）', !!lead && said.includes(`${order.filter(r => r.group === lead).length}件`) && order.filter(r => r.group === 'now').every(r => !isOverOn(byId.get(r.id), day) && !isCutPastOn(byId.get(r.id), day)), { said, counts });
      for (const p of cutProgs) {
        const card = `[id="prog-${p.id}"]`;
        const cut = [...p.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
        const t = forms.timeOf(p.statusText);
        const over = isOverOn(p, day);
        const past = !over && cut.date < day;
        const cutLeft = daysBetween(day, cut.date);
        const row = order.find(r => r.id === p.id);
        // 行の「くわしく」も開いて、行全体の文を見る
        await page.locator(`${card} .k-more-b`).click();
        const all = await text(card);
        const how = flat(await page.locator(`${card} .fd-dl > div`).evaluateAll(ds => ds.find(d => d.querySelector('dt').textContent === '受付').querySelector('dd').textContent));
        const due = row.when;
        const act = await page.locator(`${card} .k-act [data-act], ${card} .k-act button:not(.tog), ${card} .k-act a.btn`).evaluateAll(bs => [...new Set(bs)].map(b => ({ t: b.firstChild.textContent, ghost: b.classList.contains('btn-ghost') })));
        const can = act.filter(b => /^(申請の準備をする|条件を確かめる)/.test(b.t));
        if (over) {
          check(
            where,
            `${p.id}：締切を過ぎたら、過ぎたことだけを言う。「受付中」・申請の準備・締切のウォッチを出さない`,
            due.startsWith('締切を過ぎました') && row.group === (row.lv === 'no' ? 'no' : 'over') && (await count(`${card} .fd-cut, ${card} .fd-cutpast`)) === 0 && !all.includes('受付中') && can.length === 0 && act.length === 1 && act[0].t === '次の回を待つ' && (await count(`${card} .k-act button:has-text("ウォッチする")`)) === 0 && how === flat(`締切の${fullDate(p.deadline)}${t}を過ぎました。次の受付は、公式ページで確かめてください。`),
            { due, how, act }
          );
          if (p === p0 && scheme === 'light') await shotEl('clock-over', card);
        } else if (past) {
          const cp = flat(await page.locator(`${card} .fd-cutpast`).evaluate(e => e.textContent));
          check(
            where,
            `${p.id}：期限（${cut.date}）を過ぎたら、残りの日数ではなく注意の文。「受付中」と書かず、依頼した人だけが申請できると書く`,
            (await count(`${card} .fd-cut`)) === 0 &&
              cp === flat(`${cut.what}は${md(cut.date)}で締め切られました。すでに依頼した人だけが申請できます。`) &&
              !all.includes('受付中') &&
              row.group === (row.lv === 'no' ? 'no' : row.lv === 'when' || row.lv === 'later' ? 'when' : 'cond') &&
              how === flat(`${cut.what}は${md(cut.date)}で締め切られました。すでに依頼した人だけが、${fullDate(p.deadline)}${t}まで申請できます。`) &&
              (!p.apply || (can.length === 1 && can[0].t === '申請の準備をする（依頼済みの人）' && can[0].ghost)),
            { cp, due, how, act }
          );
          if (p === p0) await shotEl('clock-cutpast', card);
        } else {
          const chip = await page.locator(`${card} .k-name .fd-cut`).evaluateAll(es => es.map(e => ({ t: e.textContent.replace(/\s+/g, ''), near: e.classList.contains('near') })));
          check(
            where,
            `${p.id}：期限（${cut.date}）の前は、締切のほかに、期限の文（${cutLeft === 0 ? 'きょうが最後の日' : `あと${cutLeft}日`}）`,
            chip.length === 1 &&
              chip[0].t === flat(`${cut.what}は、${md(cut.date)}まで。${cutLeft === 0 ? 'きょうが最後の日です。' : `あと${cutLeft}日です。`}`) &&
              chip[0].near === cutLeft <= 14 &&
              (await count(`${card} .fd-cutpast`)) === 0 &&
              (!t || due.includes(t)) &&
              (!p.apply || (can.length === 1 && (row.lv === 'high' ? can[0].t === '申請の準備をする' && !can[0].ghost : can[0].t === '条件を確かめる'))),
            { chip, due, act }
          );
          // 作った制度：受付の文（くわしくの「受付」）は、作った締切の日を言う。写したもとの制度の、ほかの回の締切や
          // 受付の終わりを言わない（行の締切と食い違わない）
          if (cases.isSyn(p)) {
            const told = (flat(p.statusText).match(/\d{4}年\d{1,2}月\d{1,2}日/) || [])[0];
            check(where, `${p.id}（作った制度）：受付の文は、行の締切と同じ日（${dataDate(p.deadline)}）を言う`, how === flat(p.statusText) && told === dataDate(p.deadline) && !/終わり|締め切られ|過ぎ/.test(p.statusText), { how, statusText: p.statusText });
          }
          if (p === p0) await shotEl(cutLeft === 0 ? 'clock-cut-today' : 'clock-cut', card);
        }
      }
      await noOverflow(page, check, where, '制度をさがす（時計を動かす）', '#v-find');
      // Jグランツの同じ補助金の行：制度の行と同じことば（期限の文・締め切られたことの文）と、制度の行へのリンク。
      // 期限を過ぎても、Jグランツの締切までは一覧と数に入れたまま（ほかの画面・AIのサーバーと同じ数）、文が「依頼した人だけ」になる
      if (jgTied) {
        const pcard = `[id="prog-${p0.id}"]`;
        const textIn = async sel => ((await count(sel)) ? flat(await page.locator(sel).first().evaluate(e => e.textContent)) : '');
        const progCut = await textIn(`${pcard} .fd-cut`);
        const progPast = await textIn(`${pcard} .fd-cutpast`);
        const over = isOverOn(p0, day);
        const past = !over && isCutPastOn(p0, day);
        const n = listedByTitle(jgTied, day);
        await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
        await page.waitForSelector('#jgQ');
        await page.fill('#jgQ', jgTied.title);
        // 絞ったあとの画面にだけあるもの（見出しと件数）を待つ
        await page.waitForFunction(want => (document.querySelector('#fd-grants h2') || {}).textContent === '見つかった補助金' && document.querySelector('#fd-grants .k-cnt').textContent === want, `${n}件`, { timeout: 5000 }).catch(() => {});
        const card = `#fd-grants [id="jg-${jgTied.id}"]`;
        const got = { status: await page.locator('#fd-grants .k-cnt').textContent(), inList: await count(card) };
        const jc = got.inList
          ? { when: await textIn(`${card} .k-when`), cut: await textIn(`${card} .fd-cut`), past: await textIn(`${card} .fd-cutpast`), all: await text(card), link: await page.locator(`${card} a.fd-same[href="#find/${encodeURIComponent(p0.id)}"]`).count() }
          : null;
        // 締切の時刻は、同じ公募の制度の文から（無ければ、Jグランツの記録の時刻）
        const wantWhen = dueWords({ status: 'open', statusText: p0.statusText, deadline: jgTied.end }, day, forms.timeOf(p0.statusText) || forms.hourText(jgTied.endTime));
        if (over) {
          check(where, `Jグランツの同じ補助金（${jgTied.id}）：締切を過ぎたら、一覧に出さない`, got.status === `${n}件` && !jc, { got, jc });
        } else if (past) {
          check(
            where,
            `Jグランツの同じ補助金（${jgTied.id}）：期限を過ぎても一覧と数に入れたまま（ほかの画面と同じ数）、文は制度の行と同じ「すでに依頼した人だけ」`,
            got.status === `${n}件` && got.inList === 1 && jc.when === wantWhen && !jc.all.includes('受付中') && jc.past === progPast && jc.past === flat(`${cut0.what}は${md(cut0.date)}で締め切られました。すでに依頼した人だけが申請できます。`) && jc.cut === '' && jc.link === 1,
            { got, jc, progPast }
          );
          if (scheme === 'light' && SHOTS) await shotEl('clock-jg-cutpast', card);
        } else {
          check(
            where,
            `Jグランツの同じ補助金（${jgTied.id}）：期限の前は受付中の一覧に入り、制度の行と同じ期限の文と、制度の行へのリンク`,
            got.status === `${n}件` && got.inList === 1 && jc.when === wantWhen && jc.cut === progCut && jc.cut !== '' && jc.past === '' && jc.link === 1,
            { got, jc, progCut, wantWhen }
          );
          if (scheme === 'light' && SHOTS) await shotEl('clock-jg-cut', card);
        }
        await noOverflow(page, check, where, 'Jグランツ（時計を動かす）', '#v-find');
        await page.fill('#jgQ', '');
        await page.click('#v-find .fd-modes button:has-text("合う制度")');
      }
      // 申請の準備
      const pa = cutProgs.find(p => p.apply);
      if (pa) {
        const cut = [...pa.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
        const over = isOverOn(pa, day);
        const past = !over && cut.date < day;
        const near = !over && !past && daysBetween(day, cut.date) <= 14;
        await go(page, 'apply/' + pa.id);
        await page.waitForSelector('#ap-name');
        const top = await text('#v-apply');
        const BAND = '#v-apply .k-band';
        const ans = flat(await text(`${BAND} .k-ans`));
        const sup = flat(await page.locator(`${BAND} .k-sup`).evaluateAll(es => es.map(e => e.textContent).join('')));
        const left = daysBetween(day, pa.deadline);
        const wantAns = left > 99 ? `締切は、${md(pa.deadline)}です。` : left === 0 ? '締切は、きょうです。' : left === 1 ? '締切は、あしたです。' : `締切まで、あと${left}日。`;
        const head = { cut: await count(`${BAND} .fd-cut`), cutpast: await count(`${BAND} .fd-cutpast`), stepCut: await count('#v-apply .k-steps .fd-cut'), stepPast: await count('#v-apply .k-steps .fd-cutpast'), atEnd: await count('#ap-end .fd-cutpast') };
        // 受付が終わった・期限を過ぎたことは、帯で言う（受付の終わりは1回だけ。期限を過ぎたことは、窓口を開くボタンのそばでも、もう1回だけ）。
        // 受付の終わりの文の締切の日は、文と一覧の日の形（docs/dates.md）
        const told = top.split(`${cut.what}は${md(cut.date)}で締め切られました`).length - 1;
        if (over) {
          check(where, '申請の準備：締切を過ぎたら、帯で受付の終わりを言う。期限と残りの日数は出さず、「受付中」と書かない', ans === 'この回の受付は、終わりました。' && head.cut + head.cutpast + head.stepCut + head.stepPast === 0 && !top.includes('受付中') && sup.startsWith(flat(`締切の${fullDate(pa.deadline)}${forms.timeOf(pa.statusText)}を過ぎました。`)), { ...head, ans, sup });
        } else if (past) check(where, '申請の準備：期限を過ぎたら、帯と、窓口を開くボタンのそばに注意の文（1回ずつ。締切は残す）。「受付中」と書かない', ans === wantAns && head.cutpast === 1 && head.atEnd === 1 && head.stepPast === 1 && head.cut + head.stepCut === 0 && told === 2 && !top.includes('受付中'), { ...head, ans, told });
        else check(where, '申請の準備：帯に締切まで、段階の見出しの下に期限の文（もうすぐなら、帯にも）', ans === wantAns && head.stepCut === 1 && head.cut === (near ? 1 : 0) && head.cutpast + head.stepPast === 0 && (left > 99 || sup.startsWith(flat(`${md(pa.deadline)}${forms.timeOf(pa.statusText)}まで`))), { ...head, near, ans, wantAns, sup });
        if (scheme === 'light' || past) {
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `clock-apply-${over ? 'over' : past ? 'cutpast' : 'cut'}-${size.name}-${scheme}.png`) });
        }
        const st = await stored(page);
        check(where, '申請の準備を開いただけでは、記録を作らない', !st.apps || !st.apps[pa.id], st.apps);
        await pressStep(page, 'submit');
        const sub = await text('#ap-submit');
        const ext = await page.locator('#ap-end a.btn[target="_blank"]').evaluateAll(as => as.map(a => a.className));
        const done = await count('#ap-done-b');
        if (over) check(where, '提出：締切を過ぎたら、窓口を開くボタンと「提出したら、記録する」を出さない', ext.length === 0 && done === 0 && !sub.includes('受付中'), { ext, done });
        else if (past) check(where, '提出：期限を過ぎたら、窓口を開くボタンは目立たせない（依頼した人のため）。「受付中」と書かない', ext.length === 1 && ext[0].split(/\s+/).includes('btn-ghost') && done === 1 && !sub.includes('受付中'), { ext, done });
        else check(where, '提出：期限の前は、窓口を開くボタンと「提出したら、記録する」', ext.length === 1 && !ext[0].split(/\s+/).includes('btn-ghost') && done === 1, { ext, done });
      } else check(where, '申請の準備（時計を動かす）：先に済ませる手順の期限のある制度に、申請の準備のあるものがある（無ければ作る：cases.cjs の cutoffProgram）', false, cutProgs.map(p => p.id));
      await context.close();
      check(where, 'コンソールのエラー・警告がない', errors.length === 0, errors);
    }
  } else check('時計', '時計を動かす確かめ（作った場合）：データから、作るもとの制度が見つかる', false, undefined);

  /* ---------- Jグランツ：ファイルがない・読めない・0件・受付中がない・読み直す ---------- */
  if (want('jg')) {
    const real = await getJson('programs/jgrants.json');
    const bodies = {
      ok: real,
      empty: { ...real, items: [] },
      closed: { ...real, items: real.items.map(g => ({ ...g, start: '2019-12-01', end: '2020-01-01' })) },
      // 締切を公式の説明の日にした補助金（JGrant.told）。日々のデータに無い日もあるので、受付中の1件にもとの文を付けて作る
      told: { ...real, items: [{ ...real.items.find(g => !g.procedure), id: 'yukueCheckTold', title: '締切を公式の説明の日にした補助金', start: addDays(today, -30), end: addDays(today, 30), endTime: '17:00', told: { quote: '交付申請の受付は、令和の、ある月の、ある日の17時で締め切ります。', read: addDays(today, -1), listed: addDays(today, 90), listedTime: '16:30' } }] }
    };
    for (const size of SIZES) {
      const where = `Jグランツ/${size.name}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: 'light' }, BASE);
      let mode = 404;
      await context.route('**/data/programs/jgrants.json', route => {
        if (mode === 404) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
        if (mode === 503) return route.fulfill({ status: 503, contentType: 'text/plain', body: 'busy' });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bodies[mode]) });
      });
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      // 画面には、ファイルの名前・応答の番号・開発のことば（API など）を出さない
      const plain = t => !/\.json|API|応答/.test(t);
      const openJg = async () => {
        await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
        await page.waitForSelector('#v-find .fd-modes button[aria-pressed="true"]:has-text("受付中の補助金")');
      };
      await start(page, BASE, 'find');
      await openJg();
      check(where, 'ファイルがない（404）：帯は、いま表示できないとだけ言い、数を言わない（0件とも言わない）', !/\d/.test(await text('#v-find .k-band .k-ans')) && (await count('#jgQ')) === 0, await text('#v-find .k-band .k-ans'));
      // 置かれていない（404）ときも、見に来た人には「読み込めなかった」（どの画面とも同じ形：components/FileNote.tsx の LoadFailed）
      check(
        where,
        'ファイルがない（404）：読み込めなかったと書き（「まだ集めていない」とは言わない）、読み直すボタンとJグランツへのリンク',
        (await text('#v-find .fd-jg-state h2')) === 'Jグランツの補助金を読み込めませんでした' &&
          (await page.locator('#v-find .fd-jg-state').getAttribute('role')) === 'status' &&
          (await page.locator('#v-find .fd-jg-state').getAttribute('data-lf')) === 'section' &&
          (await text('#v-find .fd-jg-state p')).includes('通信の状態を確かめて、もう一度お試しください。') &&
          !(await text('#v-find .fd-jg-state')).includes('まだ集めていません') &&
          plain(await text('#v-find .fd-jg-state')) &&
          (await count('#v-find .fd-jg-state a.srcl[href="https://www.jgrants-portal.go.jp/"]')) === 1,
        await text('#v-find .fd-jg-state')
      );
      await noOverflow(page, check, where, 'Jグランツ（ファイルがない）', '#v-find');
      if (SHOTS) await page.locator('#v-find .fd-jg-state').screenshot({ path: path.join(SHOTS, `jg-missing-${size.name}-light.png`) });
      mode = 503;
      await page.click('#v-find .fd-jg-state button:has-text("もう一度読み込む")');
      await page.waitForFunction(() => /読み込めませんでした/.test((document.querySelector('#v-find .fd-jg-state h2') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
      check(where, '読み直して読めない（503）：読み込めなかったと、ふつうのことばで書く（応答の番号は出さない。404 と同じ文）', (await text('#v-find .fd-jg-state h2')) === 'Jグランツの補助金を読み込めませんでした' && (await text('#v-find .fd-jg-state p')).includes('通信の状態を確かめて、もう一度お試しください。') && plain(await text('#v-find .fd-jg-state')) && !(await text('#v-find .fd-jg-state')).includes('503'), await text('#v-find .fd-jg-state'));
      mode = 'empty';
      await page.click('#v-find .fd-jg-state button:has-text("もう一度読み込む")');
      await page.waitForSelector('#v-find .fd-jg-none', { timeout: 5000 }).catch(() => {});
      check(where, '読み直して0件：集めた補助金は0件だったと書く', (await count('#v-find .fd-jg-state')) === 0 && /^Jグランツから集めた補助金は、0件でした/.test(await text('#v-find .fd-jg-none .k-text')) && plain(await text('#v-find .fd-jg-none')), await text('#v-find'));
      // 受付中のものがない（はじめから読める）。# だけがちがう移動では読み直さないので、いったん空のページへ
      mode = 'closed';
      await page.goto('about:blank');
      await start(page, BASE, 'find');
      await openJg();
      check(where, '受付中がない：集めた件数のうち、いま受付中のものはないと書く', /^Jグランツから集めた補助金[\d,]+件のうち、いま受付中のものはありません/.test(await text('#v-find .fd-jg-none .k-text')) && plain(await text('#v-find .fd-jg-none')), await text('#v-find .fd-jg-none'));
      if (SHOTS) await page.locator('#v-find .fd-jg-none').screenshot({ path: path.join(SHOTS, `jg-none-open-${size.name}-light.png`) });
      // ない → 読み直して読める。ほかの画面に移ってもどっても、読めたものを使う
      mode = 404;
      await page.goto('about:blank');
      await start(page, BASE, 'find');
      await openJg();
      mode = 'ok';
      await page.click('#v-find .fd-jg-state button:has-text("もう一度読み込む")');
      await page.waitForFunction(() => !document.querySelector('#v-find .fd-jg-state'), null, { timeout: 5000 }).catch(() => {});
      const shown = async () => (await count('#fd-grants .fd-jg')) > 0 || (await count('#v-find .fd-jg-none')) === 1;
      check(where, '読み直して読めたら、一覧（か、受付中がないこと）を出す', (await count('#v-find .fd-jg-state')) === 0 && (await shown()), await text('#v-find'));
      // ふだんの一覧の終わりの説明も、ふつうのことばで（「公開API」などの開発のことばを出さない）
      if ((await count('#fd-grants .fd-jg')) > 0) {
        const intro = (await count('#fd-grants .fd-end')) ? await text('#fd-grants .fd-end') : '';
        check(where, 'ふだんの一覧の終わり：「Jグランツ」から集めた、受付中の補助金（開発のことばを出さない）', intro.includes('「Jグランツ」から集めた、受付中の補助金です') && plain(intro), intro);
      }
      mode = 404;
      await go(page, 'me');
      await go(page, 'find');
      await openJg();
      check(where, 'ほかの画面からもどっても、読めたものを使う', (await count('#v-find .fd-jg-state')) === 0 && (await shown()), undefined);
      // 締切を公式の説明の日にした補助金：もとの文は行の中にたたみ、押すと、名前の列の幅いっぱいに読める
      mode = 'told';
      await page.goto('about:blank');
      await start(page, BASE, 'find');
      await openJg();
      const fold = page.locator('#fd-grants .fd-jg .fd-told button:has-text("公式の説明にある締切")');
      const before = { n: await fold.count(), open: await fold.first().getAttribute('aria-expanded').catch(() => null) };
      await fold.first().click({ timeout: 3000 }).catch(() => {});
      const told = await page.evaluate(() => {
        const p = document.querySelector('#fd-grants .fd-jg .fd-told p');
        return p && { text: p.textContent, wide: p.getBoundingClientRect().width / p.closest('.k-row').querySelector('h3').getBoundingClientRect().width, seen: !p.closest('[hidden]') };
      });
      const quote = bodies.told.items[0].told.quote;
      check(
        where,
        '締切を公式の説明の日にした補助金：もとの文とJグランツに載っている日を、行の中にたたんで持ち、押すと、名前の列の幅いっぱいに出る',
        before.n === 1 && before.open === 'false' && !!told && told.seen && told.wide > 0.8 && told.text.startsWith(`Jグランツの説明の文に「${quote}」とあります（`) && /受付の終わりとして載っているのは、.+16時30分です。$/.test(told.text),
        { before, told }
      );
      await noOverflow(page, check, where, 'Jグランツ（公式の説明にある締切をひらく）', '#v-find');
      await context.close();
      // わざと返した 404・503 の「読み込めなかった」は除く
      const unexpected = errors.filter(e => !/Failed to load resource/.test(e));
      check(where, 'コンソールのエラー・警告がない（わざと返した 404・503 を除く）', unexpected.length === 0, errors);
    }

    // 読み直しが答えないまま：時間を区切って「読み込めませんでした」にもどる（「読み込んでいます」のまま固まらない）
    {
      const where = 'Jグランツ/読み直しが答えない';
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 900 }, colorScheme: 'light' }, BASE);
      let silent = false;
      const hung = [];
      await context.route('**/data/programs/jgrants.json', route => {
        if (!silent) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
        hung.push(route);
        return undefined;
      });
      // 画面の時計だけを進める（実際に15秒待たない）
      await page.clock.install();
      await start(page, BASE, 'find');
      await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
      await page.waitForSelector('#v-find .fd-jg-state h2');
      silent = true;
      await page.click('#v-find .fd-jg-state button:has-text("もう一度読み込む")');
      await page.waitForSelector('#v-find .fd-jg-state[aria-busy="true"]', { timeout: 5000 }).catch(() => {});
      const busy = await page.locator('#v-find .fd-jg-state').innerText();
      check(
        where,
        '読み直しているあいだは「読み込んでいます」（フォーカスは箱に残る）',
        busy.includes('受付中の補助金の一覧を読み込んでいます…') && (await focusIs(page, '#v-find .fd-jg-state')),
        busy
      );
      await page.clock.fastForward('00:16');
      await page.waitForFunction(() => /読み込めませんでした/.test((document.querySelector('#v-find .fd-jg-state h2') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
      check(
        where,
        '答えないままなら、時間を区切って「読み込めませんでした」にもどり、もう一度押せる',
        (await page.locator('#v-find .fd-jg-state h2').innerText().catch(() => '')) === 'Jグランツの補助金を読み込めませんでした' &&
          (await page.locator('#v-find .fd-jg-state button:has-text("もう一度読み込む")').count()) === 1 &&
          (await page.locator('#v-find .fd-jg-state').getAttribute('aria-busy')) === 'false',
        await page.locator('#v-find .fd-jg-state').innerText().catch(() => '')
      );
      for (const r of hung) await r.abort().catch(() => undefined);
      await context.close();
      const unexpected = errors.filter(e => !/Failed to load resource/.test(e));
      check(where, 'コンソールのエラー・警告がない（わざと返した 404 を除く）', unexpected.length === 0, errors);
    }
  }

  /* ---------- Jグランツ：アドレスが1件の補助金を指している（#find/補助金）のに、一覧がまだ届かない・読めない ---------- */
  // 「すべての制度」を黙って出さず、見出しの下に「受付中の補助金を読み込んでいます…」か「読み込めませんでした」と「もう一度読み込む」。
  // 何もしていなければ、届いたときにその補助金を見せる。もう何かしていたら動かさず、同じ所に「この補助金を見る」を出す
  if (want('jg') || want('jgdeep')) {
    const real = await getJson('programs/jgrants.json');
    // 一覧に並ぶ補助金（新しい申請を受け付けていない窓口は、一覧に並ばないので選ばない）
    const grant = real.items.find(g => !g.procedure && g.start && g.end && g.start <= today && g.end >= addDays(today, 7));
    if (grant) {
      const deep = 'find/' + encodeURIComponent(grant.id);
      const arg = '#v-find .fd-arg';
      const inView = page =>
        page
          .locator(`[id="jg-${grant.id}"]`)
          .evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.top < innerHeight && r.bottom > 0;
          })
          .catch(() => false);
      /** 見せる所まで動きおわるのを待つ：その補助金の行が画面の中にあり、続けて2回描いても、同じ高さにある */
      const settled = page =>
        page
          .waitForFunction(
            id =>
              new Promise(done => {
                const top = () => (document.getElementById(id) || document.body).getBoundingClientRect().top;
                const a = top();
                requestAnimationFrame(() => requestAnimationFrame(() => done(!!document.getElementById(id) && a === top() && a >= 0 && a < innerHeight)));
              }),
            `jg-${grant.id}`,
            { timeout: 8000 }
          )
          .catch(() => {});
      const segOn = page => page.locator('#v-find .fd-modes button[aria-pressed="true"]').innerText().catch(() => '');
      for (const size of SIZES) {
        const where = `Jグランツ/アドレスの補助金/${size.name}`;
        console.log(`\n== ${where} ==`);
        // 読めない（503）→ 上の1行の「もう一度読み込む」で読み直す → 押したあとなので動かさず、「この補助金を見る」
        {
          const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: 'light' }, BASE);
          let fail = true;
          await context.route('**/data/programs/jgrants.json', route => (fail ? route.fulfill({ status: 503, contentType: 'text/plain', body: 'busy' }) : route.continue()));
          await start(page, BASE, deep);
          await page.waitForSelector(`${arg}[data-state="failed"]`, { timeout: 8000 }).catch(() => {});
          const note = await page.locator(arg).innerText().catch(() => '');
          check(
            where,
            '一覧が読めない（503）：見出しの下に「読み込めませんでした」と「もう一度読み込む」（黙って「すべての制度」だけを出さない）',
            note.includes('受付中の補助金を読み込めませんでした。') && note.includes('もう一度読み込む') && !/\.json|API|503/.test(note),
            note
          );
          await noOverflow(page, check, where, 'アドレスの補助金（読めない）', '#v-find');
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `jg-deep-failed-${size.name}-light.png`) });
          fail = false;
          await page.locator(`${arg} button:has-text("もう一度読み込む")`).click();
          await page.waitForSelector(`${arg}[data-state="ready"]`, { timeout: 8000 }).catch(() => {});
          const landed = await page.locator(arg).innerText().catch(() => '');
          check(
            where,
            '読み直して届いたら：押したあとなので画面は変えず、同じ所に、その補助金を開くボタン',
            landed.includes(`開いたリンクの補助金：${grant.title}`) && (await segOn(page)) === 'すべての制度' && (await page.locator(`${arg} button:has-text("この補助金を見る")`).count()) === 1,
            { landed, seg: await segOn(page) }
          );
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `jg-deep-landed-${size.name}-light.png`) });
          await page.locator(`${arg} button:has-text("この補助金を見る")`).click();
          await settled(page);
          check(where, '「この補助金を見る」で、受付中の補助金の一覧の、その補助金を見せる（上の1行は消える）', (await segOn(page)) === '受付中の補助金' && (await inView(page)) && (await page.locator(arg).count()) === 0, await segOn(page));
          await context.close();
          const unexpected = errors.filter(e => !/Failed to load resource/.test(e));
          check(where, 'コンソールのエラー・警告がない（わざと返した 503 を除く）', unexpected.length === 0, errors);
        }
        // 3秒おくれて届く：届くまでは「読み込んでいます…」。何もしていなければ、届いたときにその補助金を見せる
        {
          const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: 'light' }, BASE);
          await context.route('**/data/programs/jgrants.json', async route => {
            await new Promise(r => setTimeout(r, 3000));
            return route.continue().catch(() => {});
          });
          await page.goto(BASE + '#' + deep);
          await page.waitForSelector('section.view[data-view="find"]');
          const note = await page.locator(arg).innerText().catch(() => '');
          check(where, 'おくれて届く：届くまでは、見出しの下に「受付中の補助金を読み込んでいます…」', note.includes('受付中の補助金を読み込んでいます…') && (await page.locator(arg).getAttribute('data-state')) === 'waiting', note);
          await page.waitForSelector(`[id="jg-${grant.id}"]`, { timeout: 10000 }).catch(() => {});
          await settled(page);
          check(where, 'おくれて届く：何もしていなければ、届いたときに、その補助金を見せる（上の1行は消える）', (await segOn(page)) === '受付中の補助金' && (await inView(page)) && (await page.locator(arg).count()) === 0, await segOn(page));
          await context.close();
          check(where, 'コンソールのエラー・警告がない（おくれて届く）', errors.length === 0, errors);
        }
        // 3秒おくれて届く・届く前に読み進めた：画面は動かさず、「読み込んでいます…」が、その補助金を開くボタンに入れかわる
        {
          // 届く前と後で行の位置をくらべる。初めて開いた人には、どちらのときも書体はまだ無いので、書体を空で答えてそろえる
          const { context, page } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: 'light', faces: 'fallback' }, BASE);
          let release;
          const gate = new Promise(r => (release = r));
          await context.route('**/data/programs/jgrants.json', async route => {
            await gate;
            return route.continue().catch(() => {});
          });
          await start(page, BASE, deep);
          await page.mouse.move(Math.round(size.width / 2), 500);
          await page.mouse.wheel(0, 700);
          await page.waitForFunction(() => scrollY > 300, null, { timeout: 4000 }).catch(() => {});
          await still(page);
          // 読んでいる所：画面のまんなかにある制度の行
          const reading = () =>
            page.evaluate(() => {
              const main = document.querySelector('#v-find').getBoundingClientRect();
              let card = null;
              for (let y = innerHeight / 2; !card && y < innerHeight - 20; y += 20) card = (document.elementFromPoint(main.left + main.width / 2, y) || document.body).closest('.fd-row');
              return card ? { id: card.id, top: Math.round(card.getBoundingClientRect().top) } : null;
            });
          const at0 = await reading();
          release();
          await page.waitForSelector(`${arg}[data-state="ready"]`, { timeout: 10000 }).catch(() => {});
          await still(page);
          const at1 = at0 ? await page.locator(`[id="${at0.id}"]`).evaluate(el => Math.round(el.getBoundingClientRect().top)) : null;
          check(
            where,
            '届く前に読み進めていたら、届いても画面は変えず（読んでいる行は動かない）、「この補助金を見る」を出す',
            (await segOn(page)) === 'すべての制度' && (await page.locator(`${arg} button:has-text("この補助金を見る")`).count()) === 1 && !!at0 && Math.abs(at1 - at0.top) <= 4,
            { seg: await segOn(page), at0, at1 }
          );
          await F.fallbackProof(page, where);
          await context.close();
        }
      }
      // 答えないまま：時間を区切って「読み込めませんでした」にする（「読み込んでいます」のまま固まらない）
      {
        const where = 'Jグランツ/アドレスの補助金/答えない';
        console.log(`\n== ${where} ==`);
        const { context, page } = await newPage(browser, { viewport: { width: 1280, height: 900 }, colorScheme: 'light' }, BASE);
        const hung = [];
        await context.route('**/data/programs/jgrants.json', route => {
          hung.push(route);
          return undefined;
        });
        await page.clock.install();
        await page.goto(BASE + '#' + deep);
        await page.clock.fastForward('00:02');
        await page.waitForSelector('section.view[data-view="find"]', { timeout: 8000 });
        check(where, '答えないあいだは「読み込んでいます…」', (await page.locator(arg).innerText().catch(() => '')).includes('受付中の補助金を読み込んでいます…'), await page.locator('#v-find').innerText().catch(() => ''));
        await page.clock.fastForward('00:16');
        await page.waitForSelector(`${arg}[data-state="failed"]`, { timeout: 5000 }).catch(() => {});
        check(where, '答えないままなら、時間を区切って「読み込めませんでした」と「もう一度読み込む」', (await page.locator(`${arg} button:has-text("もう一度読み込む")`).count()) === 1, await page.locator(arg).innerText().catch(() => ''));
        for (const r of hung) await r.abort().catch(() => undefined);
        await context.close();
      }
    }
  }

  /* ---------- 読み上げ：Jグランツの行の名前・ボタン・リンクと、新しいタブで開くリンク（制度をさがす・申請の準備） ---------- */
  // 読み上げの木（CDP の Accessibility）で見る：行は補助金の名前が名前、「ウォッチする」はその名前が説明、「公式ページを開く」は名前にその補助金の名前が続く
  // （同じことばのボタン・リンクが60ずつ並んでも、どの補助金のものかが分かる。制度の行と同じ）。新しいタブで開くリンクは
  // お金の流れ・さがす・AIとつなぐと同じ「（新しいタブで開きます）」を名前の終わりに持つ
  if (want('ax')) {
    const where = '読み上げ/390';
    console.log(`\n== ${where} ==`);
    const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, colorScheme: 'light' }, BASE);
    const cdp = await context.newCDPSession(page);
    /** sel に合う要素ごとの、読み上げの役割・名前・説明（DOM の順） */
    const axOf = async sel => {
      const { result } = await cdp.send('Runtime.evaluate', { expression: `[...document.querySelectorAll(${JSON.stringify(sel)})]` });
      const { result: props } = await cdp.send('Runtime.getProperties', { objectId: result.objectId, ownProperties: true });
      const out = [];
      for (const p of props.filter(x => /^\d+$/.test(x.name)).sort((a, b) => Number(a.name) - Number(b.name))) {
        const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { objectId: p.value.objectId, fetchRelatives: false });
        const n = nodes[0] || {};
        // 名前は、空白をつめて見る（Chromium は、リンクの文字と中の要素の文字のあいだに空白を入れる）。たたんだ中のものは木に出ない（ignored）
        out.push({ role: n.role ? n.role.value : '', name: n.name ? n.name.value.replace(/\s+/g, '') : '', desc: n.description ? n.description.value : '', ignored: !!n.ignored });
      }
      await cdp.send('Runtime.releaseObject', { objectId: result.objectId });
      return out;
    };
    const HINT = '（新しいタブで開きます）';
    /** 新しいタブで開くリンクのうち、名前の終わりにその知らせが無いもの */
    const noHint = async scope => (await axOf(`${scope} a[target="_blank"]`)).filter(x => !x.ignored && !x.name.endsWith(HINT)).map(x => x.name);
    // 説明の文は、名前を文節ごとのまとまりに分けてあるので、読み上げの木では空白が入る。つめてくらべる
    const cut = t => t.replace(/\s+/g, '');
    await start(page, BASE, 'find');
    await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
    const JG = '#fd-grants .fd-jg';
    await page.waitForSelector(JG, { timeout: 8000 }).catch(() => {});
    const titles = await page.locator(`${JG} h3`).evaluateAll(hs => hs.map(h => h.textContent));
    if (titles.length) {
      const rows = await axOf(JG);
      check(where, 'Jグランツの行：補助金の名前が、行の名前（aria-labelledby）', rows.length === titles.length && rows.every((a, i) => a.role === 'listitem' && a.name === cut(titles[i])), rows.slice(0, 2));
      // 読み上げの木の全体で数える（レビューと同じ測り方：同じ名前のボタンの、説明の種類の数）
      const { nodes } = await cdp.send('Accessibility.getFullAXTree');
      const named = (role, ok) => nodes.filter(x => !x.ignored && x.role && x.role.value === role && x.name && ok(cut(x.name.value)));
      const btns = named('button', n => n === 'ウォッチする');
      const links = named('link', n => n.startsWith('公式ページを開く：') && n.endsWith(HINT));
      const descs = xs => new Set(xs.map(x => (x.description ? x.description.value : '')).filter(Boolean));
      const nBtn = await page.locator(`${JG} .k-act button:has-text("ウォッチする")`).count();
      const nLink = await page.locator(`${JG} .k-act a.btn`).count();
      // 同じ題の補助金が2つあることもあるので、種類の数は、題の種類の数とくらべる
      const kinds = new Set(titles.map(cut)).size;
      check(
        where,
        `Jグランツの行：「ウォッチする」${nBtn}こと「公式ページを開く」${nLink}こに、どの補助金のものか（ボタンは説明、リンクは名前に、その補助金の名前）`,
        nBtn > 0 && nLink === titles.length && btns.length === nBtn && (nBtn < titles.length || descs(btns).size === kinds) && [...descs(btns)].every(d => titles.some(t => cut(t) === cut(d))) && links.length === nLink && new Set(links.map(l => cut(l.name.value))).size === kinds,
        { buttons: btns.length, buttonDescs: descs(btns).size, links: links.length, titles: titles.length, kinds }
      );
      const each = { btn: await axOf(`${JG}:first-child .k-act button`), link: await axOf(`${JG}:first-child .k-act a.btn`) };
      check(where, 'Jグランツの行：1つ目のボタンの説明とリンクの名前は、1つ目の補助金の名前', !!each.link[0] && each.link[0].name === `公式ページを開く：${cut(titles[0])}${HINT}` && !!each.btn[0] && cut(each.btn[0].desc).startsWith(cut(titles[0])), { first: titles[0], btn: each.btn[0], link: each.link[0] });
      check(where, 'Jグランツ：新しいタブで開くリンクは、そう読み上げる', (await noHint('#v-find')).length === 0, (await noHint('#v-find')).slice(0, 3));
    } else {
      check(where, 'Jグランツ：受付中の補助金がないときは、行を見ない（そう書いてある）', (await page.locator('#v-find .fd-jg-none').count()) === 1, undefined);
    }
    // すべての制度：制度の行のボタン・公式ページのリンク・「ウォッチする」・「くわしく」にも、どの制度のものかと、新しいタブで開く知らせ
    await page.click('#v-find .fd-modes button:has-text("すべての制度")');
    await openAllRows(page);
    const who = await page.locator('#v-find .fd-row[id^="prog-"]').evaluateAll(ls => ls.map(l => l.id.slice(5)));
    const acts = await axOf('#v-find .fd-row .k-act :is([data-act], button:not(.tog), a.btn)');
    check(where, '制度の行：右のボタン（公式ページのリンクも）の名前に、その制度の名前', acts.length === who.length && acts.every((a, i) => a.name.includes(`：${cut(shortOf(byId.get(who[i])))}`)), acts.slice(0, 2));
    const pw = await axOf('#v-find .fd-row .k-act button.tog');
    check(where, '制度の行：「ウォッチする」の説明は、制度の名前', pw.length > 0 && pw.every(b => programs.some(p => cut(b.desc).startsWith(cut(p.name)))), pw.slice(0, 2));
    const mores = await axOf('#v-find .fd-row .k-more-b');
    check(where, '制度の行：「くわしく」の名前に、その制度の名前', mores.length === who.length && mores.every((b, i) => b.name === `くわしく：${cut(byId.get(who[i]).name)}`), mores.slice(0, 2));
    // どの行の「くわしく」の中のリンク（公式ページ・提出先）も
    await page.evaluate(() => document.querySelectorAll('#v-find .fd-row .k-more-b').forEach(b => b.click()));
    await page.waitForFunction(n => document.querySelectorAll('#v-find .fd-srcs').length === n, who.length);
    const srcs = await axOf('#v-find .fd-srcs a');
    check(where, '制度の行：くわしくの中の公式ページのリンクも、新しいタブで開くと読み上げ、説明は制度の名前', srcs.length >= who.length && srcs.every(l => l.name.endsWith(HINT) && programs.some(p => cut(l.desc).startsWith(cut(p.name)))) && (await noHint('#v-find')).length === 0, (await noHint('#v-find')).slice(0, 3));
    // 申請の準備：どの段階も1枚に並ぶ。たたんだ中身（理由と条件・制度のくわしい内容）も開いて見る
    const ap = programs.find(p => p.apply && !isOver(p) && p.criteria && p.criteria.length);
    if (ap) {
      await go(page, 'apply/' + encodeURIComponent(ap.id));
      await page.waitForSelector('#v-apply .k-steps');
      await page.evaluate(() => document.querySelectorAll('#v-apply .k-fold-t[aria-expanded="false"]').forEach(b => b.click()));
      await page.waitForFunction(() => !document.querySelector('#v-apply .k-fold-t[aria-expanded="false"]'));
      for (const [name, sel] of [['対象の確認', '#ap-check'], ['提出', '#ap-submit'], ['この制度について', '#ap-about']])
        check(where, `申請の準備（${ap.id}）・${name}：新しいタブで開くリンクは、そう読み上げる`, (await page.locator(`${sel} a[target="_blank"]`).count()) > 0 && (await noHint(sel)).length === 0, await noHint(sel));
      check(where, `申請の準備（${ap.id}）・ほかの所も：新しいタブで開くリンクは、そう読み上げる`, (await noHint('#v-apply')).length === 0, await noHint('#v-apply'));
      const ticks = await axOf('#v-apply .k-ck input');
      check(where, `申請の準備（${ap.id}）：印を付けるものの名前は、その項目の名前`, ticks.length > 0 && ticks.every(t => t.role === 'checkbox' && t.name.length > 1), ticks.slice(0, 3));
    }
    await context.close();
    check(where, 'コンソールのエラー・警告がない（読み上げ）', errors.length === 0, errors);
  }

  /* ---------- Jグランツ：1件の補助金を指して来た（#find/補助金）：一覧の上の「この補助金」に、その1枚だけ ---------- */
  // ほかの画面から来ても、アドレスを開いても：一覧の上に「この補助金」の節（見出し・印の付いた行）があり、フォーカスはその行。
  // 一覧はその下に、いつもどおり上から、いつもの数（60件）まで（何百枚も並べて、そこまで長く動かさない）。「戻る」で、来た画面へ。
  // 一覧の深いところにある補助金（1ページ目に出ないもの）と、1ページ目にある補助金（同じ id は1つだけ：一覧の側は id を持たない）で見る
  if (want('jg') || want('jghere')) {
    const real = await getJson('programs/jgrants.json');
    const LISTED = '#fd-grants .fd-jg';
    for (const size of SIZES) {
      const where = `Jグランツ/この補助金/${size.name}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: 'light' }, BASE);
      await start(page, BASE, 'find');
      await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
      await page.waitForSelector(LISTED, { timeout: 8000 }).catch(() => {});
      const page1 = await page.locator(LISTED).evaluateAll(els => els.map(e => e.id));
      const top = await page.locator(`${LISTED} h3`).first().textContent().catch(() => '');
      // 一覧に並ぶ受付中の補助金で、1ページ目に出ないもの
      const deep = real.items.find(g => !g.procedure && g.start && g.end && g.start <= today && g.end >= today && !page1.includes('jg-' + g.id));
      const targets = [deep ? { g: deep, name: '一覧の深いところ' } : null, page1.length ? { g: real.items.find(g => 'jg-' + g.id === page1[0]), name: '1ページ目' } : null].filter(Boolean);
      if (!targets.length) check(where, 'Jグランツ：受付中の補助金がないときは、見ない（そう書いてある）', (await page.locator('#v-find .fd-jg-none').count()) === 1, undefined);
      /** 「この補助金」の節と、一覧のようす */
      const stateOf = id =>
        page.evaluate(id => {
          const sel = `[id="jg-${id}"]`;
          const sec = document.getElementById('fd-here');
          const card = sec && sec.querySelector(sel);
          const list = document.getElementById('fd-grants');
          const hdr = document.querySelector('.hdr');
          const r = card ? card.getBoundingClientRect() : null;
          const at = document.activeElement;
          return {
            head: sec ? (sec.querySelector('h2') || {}).textContent || '' : '',
            named: sec ? (document.getElementById(sec.getAttribute('aria-labelledby') || '') || {}).textContent || '' : '',
            above: !!(sec && list && sec.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
            cards: sec ? sec.querySelectorAll('.fd-row').length : 0,
            same: document.querySelectorAll(sel).length,
            marked: !!card && card.classList.contains('w-hi') && getComputedStyle(card).outlineStyle !== 'none',
            focus: !!card && at === card,
            focusAt: at ? `${at.tagName.toLowerCase()}#${at.id}.${at.className}` : '',
            inView: !!r && r.top >= (hdr ? hdr.getBoundingClientRect().bottom : 0) - 1 && r.top < innerHeight,
            y: Math.round(scrollY),
            listed: document.querySelectorAll('#fd-grants .fd-jg').length,
            // 一覧の1行目（「この補助金」と同じ補助金なら、一覧の側は id を持たないので、名前で見る）
            first: (document.querySelector('#fd-grants .fd-jg h3') || {}).textContent || ''
          };
        }, id);
      /** その行にフォーカスが来るまで待つ（来なければ、そのまま確かめて落とす） */
      const settle = id =>
        page.waitForFunction(id => !!document.activeElement && document.activeElement.id === `jg-${id}` && !!document.activeElement.closest('#fd-here'), id, { timeout: 8000 }).catch(() => {});
      const judge = (how, t, s) => {
        check(where, `${t.name}・${how}：一覧の上に「この補助金」の節（見出しがその名前）と、その1枚。同じ補助金の id は1つだけ`, s.head === 'この補助金' && s.named === 'この補助金' && s.above && s.cards === 1 && s.same === 1, s);
        check(where, `${t.name}・${how}：行に印（しばらくのあいだの枠）があり、フォーカスはその行。見えている所にある`, s.marked && s.focus && s.inView, s);
        check(where, `${t.name}・${how}：一覧は、いつもどおり上から60件まで（そこまで並べて、長く動かさない）`, s.listed <= 60 && !!top && s.first === top && s.y < size.height, { listed: s.listed, first: s.first, want: top, y: s.y });
      };
      for (const t of targets) {
        const id = t.g.id;
        // ほかの画面（政策の動き）から、リンクのように来る → 「戻る」で、来た画面へ
        await page.evaluate(() => (location.hash = '#updates'));
        await page.waitForSelector('section.view[data-view="updates"]');
        await page.evaluate(h => (location.hash = h), '#find/' + encodeURIComponent(id));
        await page.waitForSelector(`#fd-here [id="jg-${id}"]`, { timeout: 8000 }).catch(() => {});
        await settle(id);
        judge('ほかの画面から', t, await stateOf(id));
        if (SHOTS && t === targets[0]) await page.screenshot({ path: path.join(SHOTS, `jg-here-${size.name}-light.png`) });
        await page.goBack();
        await page.waitForSelector('section.view[data-view="updates"]', { timeout: 8000 }).catch(() => {});
        check(where, `${t.name}：「戻る」で、来た画面（政策の動き）へ`, (await page.evaluate(() => location.hash)) === '#updates' && (await page.locator('section.view[data-view="updates"]').count()) === 1, await page.evaluate(() => location.hash));
        // アドレスを開く（はじめての画面）
        await page.goto('about:blank');
        await page.goto(BASE + '#find/' + encodeURIComponent(id));
        await page.waitForSelector(`#fd-here [id="jg-${id}"]`, { timeout: 8000 }).catch(() => {});
        await settle(id);
        judge('アドレスを開く', t, await stateOf(id));
      }
      await context.close();
      check(where, 'コンソールのエラー・警告がない（この補助金）', errors.length === 0, errors);
    }
  }

  /* ---------- データの日の時計（steps・first・この補助金のフォーカスと札） ---------- */
  // 時計はデータの日時に止める（PIN。run のはじめに決めたもの）
  const PINNED = want('steps') || want('first') || want('jg') || want('jghere');
  const pinDay = today;
  if (PINNED && PIN != null) console.log(`\nsteps・first・この補助金のフォーカスと札の時計は、データの日時に止めます：${new Date(PIN).toISOString()}（日本時間 ${pinDay}）`);
  /**
   * 時計をデータの日時に合わせたページ（ほかは newPage と同じ）。pf を渡せば、その設定を保存した状態で始める。
   * files を渡せば、そのデータのファイルを、その中身で答える（作った場合の文脈）
   */
  const pinnedPage = async (opts, pf, files) => {
    const made = await newPage(browser, opts, BASE, undefined, files);
    if (PIN != null) await made.page.clock.setFixedTime(new Date(PIN));
    if (pf) await made.context.addInitScript(v => {
      try {
        if (!localStorage.getItem('yukue.profile')) localStorage.setItem('yukue.profile', v);
      } catch {
        /* 保存できない文脈では、設定なしのまま */
      }
    }, JSON.stringify(pf));
    return made;
  };
  const PF_BASE = { kind: '', pref: '', kids: [], work: '', koyo: '', income: '', bform: '', staff: '', years: '', industry: '', aims: [], oform: '', sendToAi: false };
  /** マイページの「例でためす」と同じ2つの設定（lib/profile.ts の PRESETS） */
  const PF_PERSON = { ...PF_BASE, kind: 'person', pref: '東京都', kids: ['school'], work: 'emp', koyo: 'yes', income: 'b' };
  const PF_BIZ = { ...PF_BASE, kind: 'biz', pref: '大阪府', bform: 'sole', staff: '3', years: '2', industry: 'shop', aims: ['sales', 'wage'] };

  /* ---------- Jグランツ：「この補助金」→「制度のくわしい内容を見る」→「戻る」のフォーカス。押してある表示の札は、横に送る行の中に ---------- */
  // この画面の中でアドレスが変わる（押したリンクは一覧ごと消える）：フォーカスはページの本体に落ちず、行った先ではアドレスが指す制度の行、
  // 「戻る」では押したリンク（なければ「この補助金」の行）。
  // 狭い画面（320・390px）・設定あり（表示の札が3つ。320px では、行が横に送られる）で、ホームの「受付中の補助金を見る」から来たとき・
  // アドレス（#find/補助金）で来たとき、押してある「受付中の補助金（Jグランツ）」の札は、行の中で見えている（ページは横に動かない）
  if (want('jg') || want('jghere')) {
    const real = await getJson('programs/jgrants.json');
    // 制度と結べる補助金（制度の公式のページ・もとにしたページが、その補助金のJグランツのページ）。結べたものだけ、行にリンクが出る
    const tied = [...new Set(programs.flatMap(p => [...JSON.stringify(p).matchAll(/jgrants-portal\.go\.jp\/subsidy\/([A-Za-z0-9]+)/g)].map(m => m[1])))].filter(id => real.items.some(g => g.id === id));
    for (const size of SIZES) {
      const where = `Jグランツ/この補助金から制度へ/${size.name}`;
      console.log(`\n== ${where} ==`);
      const opts = { viewport: { width: size.width, height: size.height }, colorScheme: 'light' };
      let { context, page, errors } = await pinnedPage(opts);
      const linkIn = id => `#fd-here [id="jg-${id}"] a.fd-same`;
      let id = '';
      for (const c of tied) {
        await page.goto('about:blank');
        await page.goto(BASE + '#find/' + encodeURIComponent(c));
        await page.waitForSelector(`#fd-here [id="jg-${c}"]`, { timeout: 8000 }).catch(() => {});
        if (await page.locator(linkIn(c)).count()) {
          id = c;
          break;
        }
      }
      // データの日に無ければ、補助金と、それと結んだ制度を作り（cases.cjs の tiedGrant）、その文脈で見る
      id = cases.real(id) || '';
      const tc = id ? null : cases.tiedGrant({ programs, jgrants: real, updates: updates0 }, pinDay);
      cases.ran(where, '「この補助金」の「制度のくわしい内容を見る」→ 制度の行 →「戻る」のフォーカス', id ? { id } : tc.item, 'データの日の「この補助金」に、制度と結んだ補助金がない', tc && tc.from);
      if (tc) {
        const seenErrors = errors;
        await context.close();
        ({ context, page, errors } = await pinnedPage(opts, undefined, tc.files));
        errors.push(...seenErrors);
        await page.goto(BASE + '#find/' + encodeURIComponent(tc.item.id));
        await page.waitForSelector(linkIn(tc.item.id), { timeout: 8000 }).catch(() => {});
        id = tc.item.id;
      }
      const hasLink = (await page.locator(linkIn(id)).count()) === 1;
      check(where, `「この補助金」（${id}）に、結んだ制度のくわしい内容へのリンクがある`, hasLink, id);
      if (hasLink) {
        const link = page.locator(linkIn(id));
        const href = await link.getAttribute('href');
        const progId = decodeURIComponent(href.replace(/^#find\//, ''));
        // 来たときのフォーカス（「この補助金」の行）が落ち着いてから、キーボードでリンクを押す
        await page.waitForFunction(id => !!document.activeElement && document.activeElement.id === `jg-${id}`, id, { timeout: 8000 }).catch(() => {});
        await link.focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(h => location.hash === h, href, { timeout: 8000 }).catch(() => {});
        await page.waitForSelector(`[id="prog-${progId}"]`, { timeout: 8000 }).catch(() => {});
        await page.waitForFunction(() => !!document.activeElement && document.activeElement !== document.body, null, { timeout: 4000 }).catch(() => {});
        const there = await page.evaluate(progId => {
          const a = document.activeElement;
          return { hash: location.hash, focus: a ? `${a.tagName.toLowerCase()}#${a.id}` : '', onCard: !!a && a.id === `prog-${progId}`, lost: !a || a === document.body || !a.isConnected };
        }, progId);
        check(where, `「制度のくわしい内容を見る」（${id} → ${progId}）：フォーカスはページの本体に落ちず、アドレスが指す制度の行`, there.hash === href && there.onCard && !there.lost, there);
        await page.goBack();
        await page.waitForFunction(h => location.hash === h, '#find/' + encodeURIComponent(id), { timeout: 8000 }).catch(() => {});
        await page.waitForSelector(`#fd-here [id="jg-${id}"]`, { timeout: 8000 }).catch(() => {});
        await page.waitForFunction(() => !!document.activeElement && document.activeElement !== document.body, null, { timeout: 4000 }).catch(() => {});
        const back = await page.evaluate(
          ({ id, href }) => {
            const a = document.activeElement;
            const card = document.querySelector(`#fd-here [id="jg-${id}"]`);
            return {
              hash: location.hash,
              focus: a ? `${a.tagName.toLowerCase()}#${a.id}.${a.className}「${(a.textContent || '').trim().slice(0, 16)}」` : '',
              onLink: !!a && !!card && card.contains(a) && a.getAttribute('href') === href,
              onCard: !!a && a === card,
              lost: !a || a === document.body || !a.isConnected
            };
          },
          { id, href }
        );
        check(where, '「戻る」で「この補助金」へ：フォーカスはページの本体に落ちず、押したリンク（なければ、その行）', back.hash === '#find/' + encodeURIComponent(id) && (back.onLink || back.onCard) && !back.lost, back);
      }
      await context.close();
      check(where, 'コンソールのエラー・警告がない（この補助金から制度へ）', errors.length === 0, errors);
    }
    // データの日に受付中の補助金が無ければ、補助金を作り（cases.cjs の openGrant）、その文脈で見る
    const openReal = cases.real(real.items.find(g => !g.procedure && g.start && g.end && g.start.slice(0, 10) <= pinDay && g.end.slice(0, 10) >= pinDay));
    const og = openReal ? null : cases.openGrant({ programs, jgrants: real, updates: updates0 }, pinDay);
    const open = openReal || og.item;
    for (const [w, h] of [[320, 568], [390, 844]]) {
      const where = `Jグランツ/押してある表示の札/${w}/事業者の例`;
      console.log(`\n== ${where} ==`);
      cases.ran(where, 'ホームから・アドレスで来たときの、押してある「受付中の補助金」の札', open, 'データの日に受付中の補助金がない', og && og.from);
      const { context, page, errors } = await pinnedPage({ viewport: { width: w, height: h }, colorScheme: 'light' }, PF_BIZ, og ? og.files : undefined);
      const ROW = '#v-find .fd-modes .k-local';
      /** 押してある札が、行の中に見えているか（行の端から1px まで） */
      const seen = () =>
        page.evaluate(ROW => {
          const row = document.querySelector(ROW);
          const on = row && row.querySelector('[aria-pressed="true"]');
          if (!on) return { ok: false, on: '' };
          const a = on.getBoundingClientRect();
          const r = row.getBoundingClientRect();
          return { on: on.textContent, ok: a.left >= r.left - 1 && a.right <= r.right + 1, onL: Math.round(a.left), onR: Math.round(a.right), rowL: Math.round(r.left), rowR: Math.round(r.right), sl: Math.round(row.scrollLeft), sw: row.scrollWidth, cw: row.clientWidth, x: scrollX, ov: document.documentElement.scrollWidth - innerWidth };
        }, ROW);
      /** 書体が届いて、札が見える所に来るまで待つ（来なければ、そのまま確かめて落とす） */
      const settle = async () => {
        await page.waitForSelector(`${ROW} [aria-pressed="true"]`, { timeout: 8000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        await page
          .waitForFunction(
            ROW => {
              const row = document.querySelector(ROW);
              const on = row && row.querySelector('[aria-pressed="true"]');
              if (!on) return false;
              const a = on.getBoundingClientRect();
              const r = row.getBoundingClientRect();
              return a.left >= r.left - 1 && a.right <= r.right + 1;
            },
            ROW,
            { timeout: 4000 }
          )
          .catch(() => {});
      };
      // 1. ほかの画面（ホーム）のボタンで、受付中の補助金の表示を開いて来る
      await page.goto(BASE + '#home');
      const homeGo = page.locator('#v-home button').filter({ hasText: '受付中の補助金を見る' }).first();
      await homeGo.waitFor({ timeout: 8000 }).catch(() => {});
      await homeGo.click();
      await page.waitForSelector('#fd-grants .fd-jg', { timeout: 8000 }).catch(() => {});
      await settle();
      const s1 = await seen();
      check(where, 'ホームの「受付中の補助金を見る」から来たとき：押してある「受付中の補助金」の札は、横に送る行の中に見えている（ページは横に動かない）', s1.ok && s1.on === '受付中の補助金' && (w > 360 || s1.sw > s1.cw) && s1.x === 0 && s1.ov <= 0, s1);
      // 2. アドレスで来る（#find/補助金）
      {
        await page.goto('about:blank');
        await page.goto(BASE + '#find/' + encodeURIComponent(open.id));
        await settle();
        const s2 = await seen();
        check(where, `アドレス（#find/${open.id}）で来たとき：押してある「受付中の補助金」の札は、横に送る行の中に見えている（ページは横に動かない）`, s2.ok && s2.on === '受付中の補助金' && s2.x === 0 && s2.ov <= 0, s2);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `jg-tab-${w}-biz.png`) });
      await context.close();
      check(where, 'コンソールのエラー・警告がない（押してある表示の札）', errors.length === 0, errors);
    }
  }

  /* ---------- 申請の準備：段階は履歴の項目。「戻る」で前の段階、「進む」で次の段階、読み込み直しても同じ段階 ---------- */
  // 段階の名前は、320・360px でも、ことばの途中で折れない（折れてよいのは、手で書いた句の切れ目だけ）。
  // どの段階も1枚に並んでいるので、段階を開くことは、その節を見せて、見出しへフォーカスを移すこと。
  // 「自分で確かめること」は、設定の人に出すものだけ（ほかの立場の人に向けたもの・設定で答えが出ているものは出さない。設定がなければ、すべて）
  if (want('steps')) {
    const STEP_NAMES = ['対象を確かめる', '書類をそろえる', '下書きをつくる', '提出する'];
    const STEP_KEYS = ['check', 'needs', 'draft', 'submit'];
    const stepsOf = p => [0, ...(p.apply.needs.length ? [1] : []), ...(p.apply.draft ? [2] : []), 3];
    const ready = programs.filter(p => p.apply && !isOverOn(p, pinDay));
    // 段階のいちばん多い制度（下書きのひな形があれば4つ）と、下書きのない制度
    const walk = [...ready].sort((a, b) => stepsOf(b).length - stepsOf(a).length)[0];
    const withoutDraft = ready.find(p => !p.apply.draft && p.apply.needs.length);
    {
      const where = '申請の準備/段階と履歴/390';
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await pinnedPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
      if (!walk) check(where, '申請の準備ができる制度がある（データの日）', false, pinDay);
      else {
        const steps = stepsOf(walk);
        const enc = encodeURIComponent(walk.id);
        /** いまのアドレスと、「いまの段階」の見出しが、その段階になるまで待って、ようすを返す */
        const at = async (hash, name) => {
          await page.waitForFunction(([h, n]) => location.hash === h && ((document.querySelector('#v-apply .ap-h[aria-current="step"]') || {}).textContent || '').endsWith(n), [hash, name], { timeout: 8000 }).catch(() => {});
          return page.evaluate(() => {
            const a = document.activeElement;
            const on = [...document.querySelectorAll('#v-apply .ap-h[aria-current="step"]')];
            const r = on.length === 1 ? on[0].getBoundingClientRect() : null;
            return {
              hash: location.hash,
              cur: on.map(b => b.lastChild.textContent).join('／'),
              hist: history.length,
              focus: a ? `${a.tagName.toLowerCase()}#${a.id}.${a.className}` : '',
              lost: !a || a === document.body || !a.isConnected,
              onCur: !!a && a === on[0],
              // 見出しが、上の帯の下・下のタブの上に見えている
              seen: !!r && r.top >= document.querySelector('.hdr').getBoundingClientRect().bottom - 1 && r.bottom <= document.querySelector('.tabbar').getBoundingClientRect().top,
              y: Math.round(scrollY)
            };
          });
        };
        await start(page, BASE, 'find');
        await go(page, 'apply/' + enc);
        const s0 = await at('#apply/' + enc, STEP_NAMES[steps[0]]);
        check(where, `段階の書いていないアドレス（#apply/${walk.id}）は、記録がなければ「${STEP_NAMES[steps[0]]}」から`, s0.cur === STEP_NAMES[steps[0]], s0);
        // 読み上げの知らせ（#ykSay）に書かれた文を、書かれた順に残す（MutationObserver。空にしたものは数えない）。
        // 段階の見出しを押したときのスクロールの位置も、そのときの段階ごとに残す（「戻る」で、その段階をその位置で出す）
        await page.evaluate(() => {
          window.__said = [];
          window.__leftAt = {};
          const el = document.getElementById('ykSay');
          if (el)
            new MutationObserver(() => {
              const t = el.textContent.trim();
              if (t) window.__said.push(t);
            }).observe(el, { childList: true, characterData: true, subtree: true });
          document.addEventListener('click', () => (window.__leftAt[((document.querySelector('#v-apply .ap-h[aria-current="step"]') || { lastChild: {} }).lastChild || {}).textContent || ''] = Math.round(scrollY)), true);
        });
        /** 前に読んでから、知らせに書かれた文 */
        const said = () => page.evaluate(() => window.__said.splice(0));
        // 見出しを押して、最後の段階まで。1つ進むたびに、段階を書いたアドレスの項目が1つふえる
        let s = s0;
        for (let i = 1; i < steps.length; i++) {
          await page.click(`#ap-${STEP_KEYS[steps[i]]}-b`);
          await focusIs(page, `#ap-${STEP_KEYS[steps[i]]}-b`);
          // なめらかに動いて、その段階が決まった所（上の帯の下。いちばん下まで来たら、そこ）に着くまで待つ
          await page
            .waitForFunction(
              id => {
                const el = document.getElementById(id);
                const root = document.documentElement;
                const px = v => parseFloat(v) || 0;
                const to = el.getBoundingClientRect().top + scrollY - px(getComputedStyle(el).scrollMarginTop) - px(getComputedStyle(root).scrollPaddingTop);
                return Math.abs(scrollY - Math.min(to, root.scrollHeight - root.clientHeight)) <= 1.5;
              },
              `ap-${STEP_KEYS[steps[i]]}`,
              { timeout: 5000 }
            )
            .catch(() => {});
          await still(page);
          s = await at(`#apply/${enc}/${STEP_KEYS[steps[i]]}`, STEP_NAMES[steps[i]]);
          check(where, `見出しを押して「${STEP_NAMES[steps[i]]}」：アドレスに段階（/${STEP_KEYS[steps[i]]}）、履歴の項目が1つふえる、その見出しが見えて、フォーカスもそこ`, s.hash === `#apply/${enc}/${STEP_KEYS[steps[i]]}` && s.cur === STEP_NAMES[steps[i]] && s.hist === s0.hist + i && s.onCur && s.seen, s);
        }
        await said();
        // 「戻る」で前の段階へ（最初の項目は、アドレスに段階が書き足されている）。段階が変わったことを、知らせで1回だけ言う
        // （「申請の準備：段階の名前」）。段階の見出しにあったフォーカスは、いまの段階の見出しへ。スクロールは、その段階を離れたときの位置のまま
        for (let i = steps.length - 2; i >= 0; i--) {
          await page.goBack();
          const name = STEP_NAMES[steps[i]];
          await page.waitForFunction(
            ([h, n]) => location.hash === h && ((document.querySelector('#v-apply .ap-h[aria-current="step"]') || {}).textContent || '').endsWith(n) && window.__said.length > 0 && !!document.activeElement && document.activeElement.matches('#v-apply .ap-h[aria-current="step"]'),
            [`#apply/${enc}/${STEP_KEYS[steps[i]]}`, name],
            { timeout: 6000 }
          ).catch(() => {});
          const left = await page.evaluate(n => window.__leftAt[n], name);
          await page.waitForFunction(y => Math.abs(scrollY - y) <= 2, left, { timeout: 4000 }).catch(() => {});
          const b = await at(`#apply/${enc}/${STEP_KEYS[steps[i]]}`, name);
          check(where, `「戻る」で前の段階「${name}」（アドレスもその段階）。フォーカスはページの本体に落ちない`, b.hash === `#apply/${enc}/${STEP_KEYS[steps[i]]}` && b.cur === name && !b.lost, b);
          const heard = await said();
          check(where, `「戻る」で「${name}」：知らせで1回だけ「申請の準備：${name}」と言う`, JSON.stringify(heard) === JSON.stringify([`申請の準備：${name}`]), heard);
          check(where, `「戻る」で「${name}」：段階の見出しにあったフォーカスは、いまの段階の見出しへ。スクロールは、その段階を離れたときの位置（${left}）のまま`, b.onCur && left != null && Math.abs(b.y - left) <= 2, { ...b, left });
        }
        // 「進む」：フォーカスが段階の見出しの外（帯のメニューの「制度をさがす」へのリンク）にあれば、そこから動かさない。
        // 段階が変わったことは知らせで言う
        const away = page.locator('#v-apply .k-local a[href="#find"]').first();
        await away.focus();
        await page.goForward();
        await page.waitForFunction(() => window.__said.length > 0, null, { timeout: 6000 }).catch(() => {});
        const f = await at(`#apply/${enc}/${STEP_KEYS[steps[1]]}`, STEP_NAMES[steps[1]]);
        check(where, `「進む」で次の段階「${STEP_NAMES[steps[1]]}」`, f.cur === STEP_NAMES[steps[1]], f);
        const heardF = await said();
        const stay = await away.evaluate(e => e === document.activeElement);
        check(where, `「進む」で「${STEP_NAMES[steps[1]]}」：知らせで1回だけ言い、段階の見出しの外にあったフォーカスは動かさない`, JSON.stringify(heardF) === JSON.stringify([`申請の準備：${STEP_NAMES[steps[1]]}`]) && stay, { heardF, stay, focus: f.focus });
        await page.reload();
        await page.waitForSelector('#v-apply .k-steps', { timeout: 8000 }).catch(() => {});
        const r = await at(`#apply/${enc}/${STEP_KEYS[steps[1]]}`, STEP_NAMES[steps[1]]);
        check(where, '読み込み直しても、同じ段階', r.cur === STEP_NAMES[steps[1]] && r.hash === `#apply/${enc}/${STEP_KEYS[steps[1]]}`, r);
        await page.goBack();
        const r0 = await at(`#apply/${enc}/${STEP_KEYS[steps[0]]}`, STEP_NAMES[steps[0]]);
        check(where, `読み込み直したあとも「戻る」で前の段階「${STEP_NAMES[steps[0]]}」`, r0.cur === STEP_NAMES[steps[0]], r0);
        await page.goBack();
        await page.waitForSelector('section.view[data-view="find"]', { timeout: 6000 }).catch(() => {});
        check(where, 'もう一度「戻る」で、来た画面（制度をさがす）へ', (await page.evaluate(() => location.hash)) === '#find', await page.evaluate(() => location.hash));
        // 段階を書いたアドレスを、別の文脈（ほかの人）で開く：その段階から
        const other = await pinnedPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
        const last = steps[steps.length - 1];
        await other.page.goto(`${BASE}#apply/${enc}/${STEP_KEYS[last]}`);
        await other.page.waitForSelector('#v-apply .ap-h[aria-current="step"]', { timeout: 8000 }).catch(() => {});
        const seenLast = await seenAt(other.page, `#ap-${STEP_KEYS[last]}-b`);
        check(where, `段階を書いたアドレス（/${STEP_KEYS[last]}）を開くと、その段階が見えている`, (await stepOn(other.page)) === STEP_NAMES[last] && seenLast, await stepOn(other.page));
        await other.page.goto(`${BASE}#apply/${enc}`);
        await other.page.waitForSelector('#v-apply .ap-h[aria-current="step"]', { timeout: 8000 }).catch(() => {});
        check(where, '段階の書いていないアドレスは、その人の記録がなければ最初の段階から', (await other.page.waitForFunction(() => /^#apply\/[^/]+$/.test(location.hash)).then(() => stepOn(other.page))) === STEP_NAMES[steps[0]], await stepOn(other.page));
        await other.context.close();
        check(where, 'コンソールのエラー・警告がない（ほかの人の文脈）', other.errors.length === 0, other.errors);
      }
      await context.close();
      check(where, 'コンソールのエラー・警告がない（段階と履歴）', errors.length === 0, errors);
    }

    // 段階の名前：ことばの途中で折れない。折れてよいのは、文節の切れ目（「対象を｜確かめる」「書類を｜そろえる」）だけ
    const PHRASES = { 対象を確かめる: ['対象を', '確かめる'], 書類をそろえる: ['書類を', 'そろえる'], 下書きをつくる: ['下書きを', 'つくる'], 提出する: ['提出する'] };
    const twoSteps = ready.find(p => stepsOf(p).length === 2);
    for (const width of [320, 360]) {
      const where = `申請の準備/段階の名前/${width}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await pinnedPage({ viewport: { width, height: 740 }, colorScheme: 'light' });
      for (const p of [walk, withoutDraft, twoSteps].filter((x, i, a) => x && a.indexOf(x) === i)) {
        await page.goto(`${BASE}#apply/${encodeURIComponent(p.id)}`);
        await page.waitForSelector('#v-apply .ap-h', { timeout: 8000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        const res = await page.evaluate(PHRASES => {
          return [...document.querySelectorAll('#v-apply .ap-h')].map(b => {
            const cs = [];
            const tw = document.createTreeWalker(b.lastChild, NodeFilter.SHOW_TEXT);
            for (let n = tw.nextNode(); n; n = tw.nextNode())
              for (let i = 0; i < n.length; i++) {
                const r = document.createRange();
                r.setStart(n, i);
                r.setEnd(n, i + 1);
                const x = [...r.getClientRects()].find(y => y.width > 0);
                if (x) cs.push({ c: n.data[i], top: x.top, mid: (x.top + x.bottom) / 2, left: x.left, right: x.right });
              }
            const text = cs.map(x => x.c).join('');
            const parts = PHRASES[text] || [text];
            const cuts = [];
            parts.reduce((n, q) => (cuts.push(n + q.length), n + q.length), 0);
            const breaks = cs.map((x, i) => (i > 0 && x.top > cs[i - 1].mid ? i : -1)).filter(i => i > 0);
            const box = b.getBoundingClientRect();
            return { text, breaks, bad: breaks.filter(i => !cuts.includes(i)), out: cs.some(x => x.left < box.left - 1 || x.right > box.right + 1) };
          });
        }, PHRASES);
        check(where, `${p.id}：段階の名前（${res.map(x => x.text).join('・')}）は、ことばの途中で折れず、ボタンからはみ出さない`, res.length === stepsOf(p).length && res.every(x => !x.bad.length && !x.out), res.filter(x => x.bad.length || x.out || x.breaks.length));
        const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        check(where, `${p.id}：横にはみ出さない`, ov <= 0, ov);
        if (SHOTS && p === walk) await page.screenshot({ path: path.join(SHOTS, `apply-steps-${width}-light.png`) });
      }
      await context.close();
      check(where, 'コンソールのエラー・警告がない（段階の名前）', errors.length === 0, errors);
    }

    // マイページの「準備している申請」の行：進みぐあい（書類か、対象の確認の数）は、押して開く画面の、見出しの下の数と同じ。前の版の記録が、
    // その制度に無い段階（下書きのひな形がない制度の「下書き」、書類のない制度の「書類をそろえる」）を指していても、行は出て、ある段階が開く
    {
      const where = '申請の準備/マイページの行/390';
      console.log(`\n== ${where} ==`);
      // データの日に、下書きのない制度・そろえるもののない制度（2つ）が無ければ、申請の準備のある実際の制度を写して作る
      // （cases.cjs の applyProgram）。作ったものは、制度のファイルに足して答える
      let rows = programs;
      const made = [];
      const build = (opt, why) => {
        const b = cases.applyProgram({ programs: rows, jgrants: jgrants0, updates: updates0 }, pinDay, opt);
        // 同じ実際の制度から2つ以上作ると、名前が同じになる（画面で見分けられない）。作り方のしるし（tag）を名前に足して分ける。
        // tag は、どの文脈でも足す作った制度（noDraftBuilt など）と重ならないものにする（id が同じになると、画面は先のものを使う）
        b.item.name += `（${opt.tag}）`;
        made.push([b, why]);
        rows = [...rows, b.item];
        return b.item;
      };
      const noDraft = cases.real(ready.find(p => !p.apply.draft && p.apply.needs.length)) || build({ draft: false, needs: true, tag: 'me-nodraft' }, '下書きのない制度');
      const bare = cases.reals(ready.filter(p => !p.apply.draft && !p.apply.needs.length));
      while (bare.length < 2) bare.push(build({ draft: false, needs: false, tag: 'bare' + bare.length }, 'そろえるもののない制度'));
      const recs = [[noDraft, 2], [bare[0], 1], [bare[1], 2]].filter(([p], i, a) => p && a.findIndex(([q]) => q === p) === i);
      for (const [p] of recs) {
        const m = made.find(([b]) => b.item === p);
        cases.ran(where, `マイページの「準備している申請」の行（${m ? m[1] : p.id}）`, p, `データの日に、申請の準備ができる${m ? m[1] : ''}が足りない`, m && m[0].from);
      }
      const rec = step => ({ step, checks: {}, q1: '', q2: '', draft: {}, done: '' });
      const { context, page, errors } = await pinnedPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' }, undefined, made.length ? { 'programs/curated.json': rows } : undefined);
      await context.addInitScript(v => {
        try {
          if (!localStorage.getItem('yukue.apps')) localStorage.setItem('yukue.apps', v);
        } catch {
          /* 保存できない文脈では、記録なしのまま */
        }
      }, JSON.stringify(Object.fromEntries(recs.map(([p, n]) => [p.id, rec(n)]))));
      for (const [p, n] of recs) {
        const want = STEP_NAMES[stepsOf(p).filter(x => x <= n).pop()];
        await page.goto(BASE + '#me');
        const row = page.locator(`#me-apps [data-app="${p.id}"]`);
        await row.waitFor({ timeout: 8000 }).catch(() => {});
        const named = (await row.count()) === 1 && (await row.locator('h3').textContent()) === shortOf(p);
        const shown = (await row.locator('.k-prog').count()) ? await row.locator('.k-prog').textContent() : '';
        if (named) await row.locator('button[data-act]').click();
        await page.waitForSelector('#v-apply .ap-h[aria-current="step"]', { timeout: 8000 }).catch(() => {});
        const cur = await stepOn(page);
        const counted = await page.evaluate(() => (['ap-needs', 'ap-check'].map(id => [id, document.querySelector(`#${id} .k-cn`)]).find(([, e]) => e) || ['', { textContent: '' }]).map(x => x.textContent ?? x));
        const say = counted[1] ? `${counted[0] === 'ap-needs' ? '書類' : '対象の確認'}は、${counted[1]}` : '';
        check(where, `${p.id}（前の版の記録の段階 ${STEP_KEYS[n]}）：マイページの行が出て、押すと「${want}」の段階が開く。行の進みぐあいは、開いた画面の数と同じ`, named && shown.startsWith(say) && !!shown === !!say && cur === want, { named, shown, say, cur, want });
      }
      await context.close();
      check(where, 'コンソールのエラー・警告がない（マイページの行）', errors.length === 0, errors);
    }

    // 自分で確かめること：設定の人に出すものだけ。データの文の形で決める（画面の lib/match.ts の confirmFor と同じ決まり）：
    // 「NPO法人なら、」「NPO法人などは、」で始まる文は団体の人だけ、従業員の数だけを聞く文は、設定の数が合っていれば出さない
    {
      const where = '申請の準備/自分で確かめること/390';
      console.log(`\n== ${where} ==`);
      const FOR_NPO = /^NPO法人[^、]*?(?:なら|は)、/;
      const FOR_TRADE = /^商業・サービス業[^、]*なら、/;
      const STAFF_ONLY = /^(?:[^、]+なら、)?(?:常勤の|常時使用する)?従業員が(\d+)人(以上|以下)(?:いる)?か$/;
      const wantFor = (p, pf) =>
        [...new Set(p.confirm || [])].filter(c => {
          if (!pf.kind) return true;
          if (FOR_NPO.test(c) && pf.kind !== 'npo') return false;
          if (FOR_TRADE.test(c) && pf.kind === 'biz' && pf.industry === 'make') return false;
          const m = STAFF_ONLY.exec(c);
          if (m && pf.staff !== '' && ['biz', 'npo'].includes(pf.kind)) return !(m[2] === '以上' ? Number(pf.staff) >= Number(m[1]) : Number(pf.staff) <= Number(m[1]));
          return true;
        });
      // 事業者の設定で、ほかの立場に向けた文か、答えの出ている文を持つ制度（申請の準備ができるもの）。「自分で確かめること」は、
      // 対象外の見込みのときも出すので、段階ではえらばない
      let target = null;
      /** 事業者の設定で除く文を持つ制度のうち、最初のもの */
      const pick = list => list.find(p => p.aud.includes('biz') && wantFor(p, PF_BIZ).length < [...new Set(p.confirm || [])].length) || null;
      target = pick(cases.reals(ready));
      // データの日に無ければ、事業者が申請できる実際の制度（申請の準備ができるもの）を写し、事業者の設定で除く実際の文（データのほかの制度の
      // 「自分で確かめること」から。団体の人だけに向けた文・従業員の数だけを聞く文）を1つ足して作る（cases.cjs の applyProgram）
      let confirmFiles;
      let confirmFrom = '';
      if (!target) {
        const out = [...new Set(programs.flatMap(p => p.confirm || []))].find(c => !wantFor({ confirm: [c] }, PF_BIZ).length);
        let list = programs;
        const tries = [];
        for (const base of out ? ready.filter(p => p.aud.includes('biz')) : []) {
          const b = cases.applyProgram({ programs: list, jgrants: jgrants0, updates: updates0 }, pinDay, { base, tag: 'confirm' });
          b.item.confirm = [...(b.item.confirm || []), out];
          tries.push(b);
          list = [...list, b.item];
        }
        if (tries.length) {
          confirmFiles = { 'programs/curated.json': list };
          target = pick(tries.map(b => b.item));
          const b = tries.find(b => b.item === target);
          if (b) confirmFrom = b.from;
        }
      }
      cases.ran(where, '「自分で確かめること」は、設定の人に出すものだけ', target || { id: '-' }, 'データの日に、事業者の設定で除く「自分で確かめること」を持つ制度が無い', confirmFrom);
      check(where, '事業者の設定で除く「自分で確かめること」を持つ制度がある（無ければ作る）', !!target, pinDay);
      if (target) {
        for (const [label, pf] of [['事業者（例の設定）', PF_BIZ], ['設定なし', null]]) {
          const { context, page, errors } = await pinnedPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' }, pf, confirmFiles);
          const exp = wantFor(target, pf || PF_BASE);
          await page.goto(`${BASE}#apply/${encodeURIComponent(target.id)}`);
          await page.waitForSelector('#ap-check', { timeout: 8000 }).catch(() => {});
          const onApply = await page.locator('#ap-check .k-ck li b').evaluateAll(bs => bs.map(b => b.textContent));
          check(where, `${label}：申請の準備（${target.id}）の「自分で確かめること」は ${exp.length} 件（データ ${[...new Set(target.confirm || [])].length} 件のうち）`, JSON.stringify(onApply.map(t => t.trim())) === JSON.stringify(exp), { onApply, exp });
          await page.goto(`${BASE}#find/${encodeURIComponent(target.id)}`);
          // アドレスで指された制度は、くわしくが開いている
          const card = page.locator(`[id="prog-${target.id}"]`);
          await card.locator('.fd-dl').waitFor({ timeout: 6000 }).catch(() => {});
          const onCard = await card.locator('.fd-dl > div').evaluateAll(ds => {
            const d = ds.find(x => x.querySelector('dt').textContent === '自分で確かめること');
            return d ? [...d.querySelectorAll('dd li, dd > p')].map(x => x.textContent) : [];
          });
          check(where, exp.length ? `${label}：制度の行の「くわしく」の「自分で確かめること」も同じ` : `${label}：制度の行の「くわしく」に「自分で確かめること」を出さない（0件）`, (await card.locator('.fd-dl').count()) === 1 && JSON.stringify(onCard.map(x => x.trim())) === JSON.stringify(exp), { onCard, exp });
          await context.close();
          check(where, `コンソールのエラー・警告がない（${label}）`, errors.length === 0, errors);
        }
      }
    }
  }

  /* ---------- 制度をさがす：最初の画面（スマホ）に、最初の制度の行。すべての制度の並べ方 ---------- */
  // 390×844 と 360×740、設定なし・会社員の例・事業者の例で：帯の答えといちばん上の節の見出しが、最初の画面（下のタブの上）に見える。
  // 390×844 では、最初の行の、名前と受付の状態まで見える。表示の切りかえ・立場の札は1行ずつ（入りきらない分は行の中で横に送る）。
  // ページは横にはみ出さない。設定への入口（設定なしなら、例の2つも）と、いまの設定も、最初の画面にある。
  // 320px と 360px で、設定の行の要約は、項目（「創業2年」など）の途中で折り返さない（折り返すのは項目のあいだだけ。文字の位置で見る）。
  // すべての制度は、受付のようすで4つの組に分かれる（締切がある → 通年・これから → 依頼済みの人だけ → 受付が終わった。組の中は、動くべき日の
  // 近い順、同じならデータの順）。受付中の制度があれば、1行目はそのうちの1つ（データの日の時計で、データから決める）。立場で絞っても同じ

  if (want('first')) {
    for (const [w, h] of [[390, 844], [360, 740]]) {
      for (const [label, pf] of [['設定なし', null], ['会社員の例', PF_PERSON], ['事業者の例', PF_BIZ]]) {
        const where = `制度をさがす/最初の画面/${w}x${h}/${label}`;
        console.log(`\n== ${where} ==`);
        const { context, page, errors } = await pinnedPage({ viewport: { width: w, height: h }, colorScheme: 'light' }, pf);
        await page.goto(BASE + '#find');
        await page.waitForSelector('#v-find .fd-row', { timeout: 8000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        const m = await page.evaluate(() => {
          const row = document.querySelector('#v-find .k-rows .fd-row');
          const box = el => (el && el.getClientRects().length ? el.getBoundingClientRect() : null);
          const bottom = el => (box(el) ? Math.round(box(el).bottom) : null);
          const tab = box(document.querySelector('.tabbar'));
          const lines = sel => {
            const el = document.querySelector(sel);
            if (!el) return null;
            return new Set([...el.children].filter(c => c.getClientRects().length).map(c => Math.round(c.getBoundingClientRect().top))).size;
          };
          return {
            id: row.id,
            top: Math.round(row.getBoundingClientRect().top),
            answer: bottom(document.querySelector('#v-find .k-band .k-ans')),
            head: bottom(row.closest('.k-sec').querySelector('h2')),
            nameBottom: bottom(row.querySelector('h3')),
            // 受付の状態：いつまで（あとN日と日付か、「通年」などのことば）
            stateBottom: bottom(row.querySelector('.k-when')),
            tabTop: Math.round(tab ? tab.top : innerHeight),
            seg: lines('#v-find .fd-modes .k-local'),
            aud: lines('#v-find .fd-aud'),
            // 設定への入口（まだの人は、例の2つも）と、いまの設定
            open: bottom(document.querySelector('#v-find .k-band [data-open="settings"]')),
            tries: [...document.querySelectorAll('#v-find .k-band .fd-try button')].map(bottom),
            facts: bottom(document.querySelector('#v-find .k-band .fd-facts')),
            ov: document.documentElement.scrollWidth - innerWidth
          };
        });
        const inFirst = y => y != null && y <= m.tabTop;
        // 帯の答えと、いちばん上の節の見出し（ことばと数）は、小さいスマホ（360x740）でも。行の名前と受付の状態までは、390x844 で
        // （設計で決めたこと。帯だけで、360x740 の画面の半分より大きい）
        check(where, '帯の答えと、いちばん上の節の見出しが、最初の画面（下のタブの上）に見える', inFirst(m.answer) && inFirst(m.head), m);
        if (h === 844) {
          check(where, `最初の行（${m.id}）の上の端が、最初の画面（下のタブの上）に入る`, m.top < m.tabTop, m);
          check(where, '最初の行の名前と受付の状態が、最初の画面に見える', inFirst(m.nameBottom) && inFirst(m.stateBottom), m);
        }
        check(where, '表示の切りかえ・立場の札は、それぞれ1行（立場は、設定がまだのときだけ）', m.seg === 1 && (pf ? m.aud == null : m.aud === 1), m);
        if (!pf) check(where, '設定の案内（自分の設定を入れる・例の2つ）が、最初の画面に見える', inFirst(m.open) && m.tries.length === 2 && m.tries.every(inFirst), m);
        else check(where, 'いまの設定と「設定を変える」が、最初の画面に見える', inFirst(m.facts) && inFirst(m.open) && m.tries.length === 0, m);
        check(where, 'ページは横にはみ出さない', m.ov <= 0, m);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `find-first-${w}-${pf ? pf.kind : 'none'}.png`) });
        // 横に送る行：キーボードで、隠れている札まで行ける（フォーカスした札は、行の中で見える所へ送られる）
        if (w === 390 && !pf) {
          const lastChip = page.locator('#v-find .fd-aud button').last();
          await lastChip.focus();
          const seen = await lastChip.evaluate(b => {
            const row = b.parentElement.getBoundingClientRect();
            const r = b.getBoundingClientRect();
            return r.left >= row.left - 1 && r.right <= row.right + 1;
          });
          check(where, '立場の行の最後の札にフォーカスすると、行の中で見える所に来る', seen, undefined);
        }
        await context.close();
        check(where, 'コンソールのエラー・警告がない（最初の画面）', errors.length === 0, errors);
      }
    }

    // 設定の行の要約：項目（「創業2年」「子ども：小・中学生」など）の途中では
    // 折り返さない。行が変わる文字は、どれも項目の最初の文字（文字ごとの位置で見る）。項目をつなぐと、要約の全体になる
    for (const w of [320, 360]) {
      for (const [label, pf] of [['会社員の例', PF_PERSON], ['事業者の例', PF_BIZ]]) {
        const where = `制度をさがす/設定の行/${w}/${label}`;
        console.log(`\n== ${where} ==`);
        const { context, page, errors } = await pinnedPage({ viewport: { width: w, height: 740 }, colorScheme: 'light' }, pf);
        await page.goto(BASE + '#find');
        await page.waitForSelector('#v-find .fd-facts', { timeout: 8000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        const res = await page.evaluate(() => {
          const items = [...document.querySelectorAll('#v-find .fd-facts b')];
          const cs = [];
          items.forEach((it, k) => {
            let first = true;
            const tw = document.createTreeWalker(it, NodeFilter.SHOW_TEXT);
            for (let n = tw.nextNode(); n; n = tw.nextNode())
              for (let i = 0; i < n.length; i++) {
                const r = document.createRange();
                r.setStart(n, i);
                r.setEnd(n, i + 1);
                const x = [...r.getClientRects()].find(y => y.width > 0);
                if (!x) continue;
                cs.push({ c: n.data[i], k, first, top: x.top, mid: (x.top + x.bottom) / 2 });
                first = false;
              }
          });
          const breaks = cs.map((x, i) => (i > 0 && x.top > cs[i - 1].mid ? i : -1)).filter(i => i > 0);
          // 見えない「あなたの設定：」を除いた、行の全体
          const all = [...document.querySelector('#v-find .fd-facts').childNodes].filter(n => !(n.classList && n.classList.contains('sr')));
          return {
            items: items.map(e => e.textContent),
            whole: all.map(n => n.textContent).join(''),
            breaks: breaks.map(i => `${cs[i - 1].c}｜${cs[i].c}`),
            bad: breaks.filter(i => !cs[i].first).map(i => `${items[cs[i].k].textContent}（${cs[i - 1].c}｜${cs[i].c}）`),
            ov: document.documentElement.scrollWidth - innerWidth
          };
        });
        check(where, `要約は項目ごとのまとまり（${res.items.length}項目）で、項目をつなぐと要約の全体`, res.items.length >= 2 && res.items.every(t => t.length > 1) && res.items.join('') === res.whole, res);
        check(where, '要約は、項目の途中で折り返さない（行が変わるのは項目のあいだだけ）', res.items.length >= 2 && res.bad.length === 0, res);
        check(where, 'ページは横にはみ出さない（設定の行）', res.ov <= 0, res.ov);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `find-pf-${w}-${pf.kind}.png`) });
        await context.close();
        check(where, 'コンソールのエラー・警告がない（設定の行）', errors.length === 0, errors);
      }
    }

    // すべての制度の並べ方（設定なし。立場で絞っても同じ決まり）
    {
      const where = '制度をさがす/すべての制度の並べ方';
      console.log(`\n== ${where} ==`);
      const AUD_IDS = ['all', 'family', 'person', 'biz', 'npo', 'local'];
      const G = groupRules(pinDay);
      const ORDER = Object.keys(ALL);
      // 1行目の確かめ：データの日に受付中の制度が無い立場には、その立場の実際の制度を写して受付中の制度を作り（cases.cjs の openProgramFor）、
      // 作ったものを足した制度のファイルで答える文脈で見る（並べ方は、足したものを含めて同じ決まり）
      const openOf = (list, aud) => list.filter(p => (aud === 'all' || p.aud.includes(aud)) && dueRankOn(p, pinDay) === 0);
      let progs = programs;
      const madeFor = {};
      // 「すべて」は最後に見る（ほかの立場のために作ったもので足りれば、作らない）
      for (const aud of [...AUD_IDS.slice(1), 'all']) {
        if (cases.reals(openOf(progs, aud)).length) continue;
        const b = cases.openProgramFor({ programs: progs, jgrants: jgrants0, updates: updates0 }, pinDay, aud);
        if (!b) continue;
        madeFor[aud] = b;
        progs = [...progs, b.item];
      }
      const progById = new Map(progs.map(p => [p.id, p]));
      const { context, page, errors } = await pinnedPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' }, undefined, progs === programs ? undefined : { 'programs/curated.json': progs });
      await page.goto(BASE + '#find');
      await page.waitForSelector('#v-find .fd-row', { timeout: 8000 }).catch(() => {});
      const auds = await page.locator('#v-find .fd-aud button').allInnerTexts();
      for (let i = 0; i < auds.length; i++) {
        await page.locator('#v-find .fd-aud button').nth(i).click();
        await page.waitForSelector(`#v-find .fd-aud button:nth-child(${i + 1})[aria-pressed="true"]`, { timeout: 8000 }).catch(() => {});
        await openAllRows(page);
        const rows = await readRows(page);
        const ids = rows.map(r => r.id);
        const aud = AUD_IDS[i];
        const inData = progs.filter(p => aud === 'all' || p.aud.includes(aud));
        check(where, `${auds[i]}：データのその立場の制度が、受付のようすの組（締切がある → 通年・これから → 依頼済みの人だけ → 受付が終わった）に分かれ、組の中は動くべき日の近い順（${ids.length}件）`, ids.length === inData.length && inData.every(p => ids.includes(p.id)) && rows.every((r, k) => r.group === G.allOf(progById.get(r.id)) && (!k || ORDER.indexOf(rows[k - 1].group) <= ORDER.indexOf(r.group))) && G.inOrder(rows, progs), rows.map(r => `${r.group}:${r.id}`));
        const open = openOf(progs, aud);
        const soonest = open.map(p => actByOn(p, pinDay)).sort()[0];
        cases.ran(where, `${auds[i]}：1行目は、受付中の制度のうち動くべき日のいちばん近いもの`, madeFor[aud] ? madeFor[aud].item : { id: open.map(p => p.id).join('・') || '-' }, `データの日に、${auds[i]}の受付中の制度がない`, madeFor[aud] && madeFor[aud].from);
        const first = progById.get(ids[0]);
        check(where, `${auds[i]}：受付中の制度（${open.length}件）があるので、1行目はそのうち、動くべき日のいちばん近いもの（${soonest}）`, open.length > 0 && !!first && dueRankOn(first, pinDay) === 0 && actByOn(first, pinDay) === soonest, { first: ids[0], open: open.map(p => p.id) });
      }
      await context.close();
      check(where, 'コンソールのエラー・警告がない（並べ方）', errors.length === 0, errors);
    }
  }

  /* ---------- ほかの幅 ---------- */
  for (const width of want('more') ? MORE_WIDTHS : []) {
    const where = `幅 ${width}`;
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: 800 } }, BASE);
    await start(page, BASE, 'find');
    await presetOnFind(page, '例でためす：子育て中の会社員');
    await page.waitForSelector('#v-find .fd-lv');
    await page.locator('#v-find .k-rows .fd-row .k-more-b').first().click();
    await page.waitForSelector('#v-find .fd-dl');
    const views = [
      ['制度をさがす', '', '#v-find'],
      ['マイページ', 'me', '#v-me'],
      ...(draftTarget ? [['申請の準備', 'apply/' + draftTarget.id, '#v-apply']] : [])
    ];
    for (const [label, hash, sel] of views) {
      if (hash) await go(page, hash);
      if (hash === 'me') await openSettings(page);
      const m = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(where, `横にはみ出さない：${label}`, m <= 0, m);
      const out = await outside(page, sel);
      check(where, `本文の外にはみ出さない：${label}`, out.length === 0, out);
      if (hash === 'me') {
        // 会社員の例：雇用保険の選択欄も入る
        const cut = await selectsCut(page);
        check(where, 'マイページの選択欄は、いちばん長い選択肢が切れない幅（雇用保険など）', (await page.locator('#pf-koyo').count()) === 1 && cut.length === 0, cut);
      }
    }
    if (draftTarget) {
      await pressStep(page, 'draft');
      await page.fill('#aq1', Q1);
      await page.fill('#aq2', Q2);
      await page.click('#ap-draft button:has-text("ひな形で下書きを作る")');
      await page.waitForSelector('#ap-draft textarea:not(#aq1):not(#aq2)');
      const m = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const out = await outside(page, '#v-apply');
      check(where, '横にはみ出さない：下書き', m <= 0 && out.length === 0, { m, out });
    }
    await context.close();
    check(where, 'コンソールのエラー・警告がない', errors.length === 0, errors);
  }

  /* ---------- 代わりの書体：書体のスタイルシートを空で答え（書体は1つも届かない）、320px と 1440px で、はみ出しと選択欄をもう一度 ---------- */
  for (const width of want('more') ? [320, 1440] : []) {
    const where = `代わりの書体/${width}`;
    console.log(`\n== ${where} ==`);
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: 800 }, faces: 'fallback' }, BASE);
    await start(page, BASE, 'find');
    await presetOnFind(page, '例でためす：子育て中の会社員');
    await page.waitForSelector('#v-find .fd-lv');
    const views = [
      ['制度をさがす', '', '#v-find'],
      ['マイページ', 'me', '#v-me'],
      ...(draftTarget ? [['申請の準備', 'apply/' + draftTarget.id, '#v-apply']] : [])
    ];
    for (const [label, hash, sel] of views) {
      if (hash) await go(page, hash);
      if (hash === 'me') await openSettings(page);
      await noOverflow(page, check, where, label, sel);
      if (hash === 'me') {
        const cut = await selectsCut(page);
        check(where, 'マイページの選択欄は、いちばん長い選択肢が切れない幅', (await page.locator('#pf-koyo').count()) === 1 && cut.length === 0, cut);
      }
    }
    await F.fallbackProof(page, where);
    await context.close();
    check(where, 'コンソールのエラー・警告がない', errors.length === 0, errors);
  }

  /* ---------- 動きを減らす ---------- */
  if (want('more')) {
    const where = '動きを減らす';
    const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }, BASE);
    await start(page, BASE, 'me');
    await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
    await setField(page, 'staff', '');
    await go(page, 'find');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.click('#fd-asks .k-row:has(#fd-ask-staff) button');
    await page.waitForSelector('#fd-settings #pf-staff');
    // 押してすぐの描画（2回）で、もう着いている
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const fx = await page.evaluate(() => {
      const el = document.getElementById('pf-staff');
      const r = el.getBoundingClientRect();
      return { focus: document.activeElement === el, inView: r.top >= 0 && r.bottom <= window.innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el };
    });
    check(where, '項目へは、すぐに動く（なめらかに動かさない）', fx.focus && fx.inView, fx);
    await context.close();
    check(where, 'コンソールのエラー・警告がない', errors.length === 0, errors);
  }

  await browser.close();
  F.report();
  cases.report();

  console.log('\n---- まとめ ----');
  for (const s of summary) console.log(`${s.where}: コンソールのエラー・警告 ${s.errors} 件`);
  for (const m of metrics)
    console.log(`${m.where}：あなたに合う制度（例：子育て中の会社員）、はじめの1画面の文字 ${m.all}字（うち説明の文 ${m.running}字）、制度の行が ${m.cards}つ見える、ページの長さ ${m.height}px = 画面 ${m.viewports} 枚分`);
  console.log(
    `確認 ${checks} 件、うち失敗 ${failures.length} 件（${SELF ? `自分で用意：画面 ${BASE}・${AI_BASE}、AIのサーバーの場所 ${API}（通信は差しかえ）、準備 ${((tReady - t0) / 1000).toFixed(1)} 秒、` : ''}全体 ${((Date.now() - t0) / 1000).toFixed(1)} 秒）`
  );
  if (failures.length) {
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
  }
}

// 確かめのあいだに日本時間の日付が変わって失敗したときだけ、はじめからやり直す（scripts/day-guard.cjs）
const day = dayGuard(__filename);
run()
  .catch(e => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    // 途中で止まったときも、ブラウザーを閉じ、起こしたサーバーを止める（閉じないと、確かめが終わらないまま残る）
    if (browser) await browser.close().catch(() => undefined);
    for (const ch of children) {
      try {
        ch.kill('SIGTERM');
      } catch {
        // もう止まっている
      }
    }
    if (day.crossed(process.exitCode ? 1 : 0)) {
      // 起こしたサーバーが終わってから（ポートが空いてから）やり直す
      await Promise.all(children.map(ch => (ch.exitCode !== null || ch.signalCode !== null ? null : new Promise(r => ch.once('exit', r)))));
      process.exitCode = day.rerun();
    }
    // それでも何かが残って終わらないときは、少し待ってから終える（CI で時間切れまで待たないように）
    setTimeout(() => process.exit(process.exitCode ?? 0), 10000).unref();
  });
