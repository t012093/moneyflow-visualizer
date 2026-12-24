/*
 * 部分「fonts」：書体。（ほかの部分は、サイトの書体が入った状態で測る：scripts/lib/faces.cjs）
 */
const fs = require('fs');
const path = require('path');
const { STEP } = require('../lib/steps.cjs');
const { BASE, VIEWS, SITE, VIEW_TITLES, check, skip } = require('../lib/kit.cjs');
/** このサイトが配る書体と太さ（「Zen Kaku Gothic New 500」）。読む所は src/fonts.ts の1か所だけなので、そこから読む */
const SHIPPED = [...fs.readFileSync(path.join(__dirname, '../../src/fonts.ts'), 'utf8').matchAll(/^import '@fontsource\/([a-z-]+)\/(\d+)\.css';/gm)]
  .map(([, name, weight]) => `${name.replace(/(^|-)([a-z])/g, (_, dash, c) => (dash ? ' ' : '') + c.toUpperCase())} ${weight}`)
  .sort();
/* ---------- 代わりの書体：書体のスタイルシートを空で答え（書体は1つも届かない）、320px と 1440px で、どの画面もはみ出しの見回りをもう一度 ---------- */
// 書体が届く前の画面と、書体を読めない人の画面も、はみ出さず、ヘッダーが重ならない
async function fallback(R) {
  const { browser, F, deepViews } = R;
  for (const width of [320, 1440]) {
    const where = `代わりの書体/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP', faces: 'fallback' });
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
      if (!(m.type() === 'error' && blocked.has(url))) errors.push(`${m.type()}: ${m.text()} ${url}`);
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    const overlay = width < STEP.dock;
    const dock = async open => {
      if ((await page.locator('#shell.dock-open').count()) === (open ? 1 : 0)) return;
      await page.click(open ? (width < STEP.words ? '.tabbar button' : '.hdr .btn-ai') : '.dock .icon-btn');
      await page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)');
    };
    const go = async (hash, title) => {
      await page.evaluate(h => {
        window.location.hash = h;
      }, hash);
      await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
      await page.waitForFunction(t => document.title === t, title, { timeout: 8000 }).catch(() => undefined);
    };
    /** ページが横にはみ出さず、ヘッダーの部品がはみ出したり重なったりしない */
    const sweep = async label => {
      const r = await page.evaluate(() => {
        const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const name = el => (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 12);
        const parts = [...document.querySelectorAll('.hdr .brand, .hdr .nav a, .hdr .hdr-act > *')].filter(vis).map(el => [el, el.getBoundingClientRect()]);
        const bad = [];
        for (let i = 0; i < parts.length; i++) {
          const [ea, a] = parts[i];
          if (a.left < -0.5 || a.right > innerWidth + 0.5) bad.push(`ヘッダーのはみ出し：${name(ea)}`);
          for (let j = i + 1; j < parts.length; j++) {
            const [eb, b] = parts[j];
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom) bad.push(`ヘッダーの重なり：${name(ea)}／${name(eb)}`);
          }
        }
        return { doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: innerWidth, bad };
      });
      check(where, `横にはみ出さず、ヘッダーが重ならない：${label}`, r.doc <= r.win && r.body <= r.win && r.bad.length === 0, r);
    };
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    if (overlay) await dock(false);
    for (const v of VIEWS) {
      await go(v, VIEW_TITLES[v]);
      await sweep(v);
    }
    for (const d of deepViews) {
      await go(`${d.view}/${d.id}`, `${d.name} ・ ${d.kind} ・ ${SITE}`);
      await sweep(`${d.kind}（${d.id}）`);
    }
    for (const v of ['home', 'flow', 'find']) {
      if (overlay) await dock(false);
      await go(v, VIEW_TITLES[v]);
      await dock(true);
      await sweep(`${v}（AIに聞くを開く）`);
    }
    await F.fallbackProof(page, where);
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

/* ---------- 書体：データの読み込みが落ち着いてから読む（データと通信を取り合わない）。CSS は小さく、使う太さだけ ---------- */
async function afterData(R) {
  const { browser, F } = R;
  const where = '書体はデータのあと';
  console.log(`\n== ${where} ==`);
  // 書体を取りに行く時期と CSS の大きさを確かめるので、共通の準備（scripts/lib/faces.cjs）は書体を入れない（初めて開いたときのまま）
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', faces: 'first-visit' });
  const log = [];
  let hold = true;
  let release;
  const gate = new Promise(r => (release = r));
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    const path = url.slice(BASE.length);
    if (/^data\//.test(path) || /fonts-[^/]*\.css$|\.woff2$/.test(path)) log.push({ path, at: Date.now(), held: hold });
    // 事業の一覧（数MB）を、しばらく届かないようにする
    if (path.startsWith('data/rs/index.json') && hold) await gate;
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-sk-wrap');
  await page.waitForTimeout(2500);
  const early = log.filter(x => /fonts-|\.woff2$/.test(x.path));
  check(where, '事業のデータを待っているあいだは、書体を取りに行かない', early.length === 0 && log.some(x => x.path.startsWith('data/rs/index.json')), early.map(x => x.path).slice(0, 5));
  hold = false;
  release();
  await page.waitForSelector('#v-projects .pj-list > li', { timeout: 20000 });
  // 書体を配らないビルド（VITE_YUKUE_FONTS=none）には、読む書体が無い（src/main.tsx）。読む時期と CSS の中身は見られない
  const served = F.served(BASE);
  if (served) await page.waitForFunction(() => document.fonts.size > 0, null, { timeout: 10000 }).catch(() => undefined);
  const fontsCss = log.find(x => /fonts-[^/]*\.css$/.test(x.path));
  const lastData = Math.max(...log.filter(x => x.path.startsWith('data/')).map(x => x.at));
  if (served) check(where, 'データが届いて落ち着いたら、書体を読む', !!fontsCss && fontsCss.at >= lastData, { fontsCss: fontsCss && fontsCss.path, after: fontsCss ? fontsCss.at - lastData : null });
  else skip(where, 'データが届いて落ち着いたら、書体を読む・書体の CSS の中身', '書体を配らないビルド（VITE_YUKUE_FONTS=none）なので、読む書体が無い');
  if (fontsCss) {
    const css = await (await fetch(BASE + fontsCss.path)).text();
    const faces = css.match(/@font-face\s*\{[^}]*\}/g) || [];
    const kinds = [...new Set(faces.map(f => `${(/font-family:\s*["']?([^;"'}]+)/.exec(f) || [])[1]} ${(/font-weight:\s*(\d+)/.exec(f) || [])[1]}`))].sort();
    check(where, '書体の CSS に、書体のファイルを埋めこまない（使う文字の範囲の分だけ、あとから取りに行く）', faces.length > 0 && !/url\(\s*["']?data:/.test(css), css.slice(0, 200));
    check(where, '書体の CSS は、使う書体と太さだけ', JSON.stringify(kinds) === JSON.stringify(SHIPPED), kinds);
    const gz = require('zlib').gzipSync(Buffer.from(css)).length;
    check(where, '書体の CSS は、gzip で 64KB より小さい', gz < 64 * 1024, gz);
  }
  const shown = await page.evaluate(() => getComputedStyle(document.querySelector('#v-projects h1')).fontFamily);
  check(where, '画面の書体の指定はそのまま（書体が届くまでは代わりの書体）', /^"?Zen Kaku Gothic New/.test(shown), shown);
  await context.close();
}

module.exports = { fallback, afterData };
