/*
 * 部分「fonts」：書体。（ほかの部分は、サイトの書体が入った状態で測る：scripts/lib/faces.cjs）
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { STEP } = require('../lib/steps.cjs');
const { BASE, VIEWS, SITE, VIEW_TITLES, check, skip } = require('../lib/kit.cjs');
const { pagesOf, openAs, toPage, openFolds, arrived } = require('./shared/pages.cjs');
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
    const gz = zlib.gzipSync(Buffer.from(css)).length;
    check(where, '書体の CSS は、gzip で 64KB より小さい', gz < 64 * 1024, gz);
  }
  const shown = await page.evaluate(() => getComputedStyle(document.querySelector('#v-projects h1')).fontFamily);
  check(where, '画面の書体の指定はそのまま（書体が届くまでは代わりの書体）', /^"?Zen Kaku Gothic New/.test(shown), shown);
  await context.close();
}

/* ---------- どの画面も：見えている字の太さは、配っている太さだけ ---------- */

/**
 * 見えている字のうち、書体の太さが、配っていない太さになっているもの（配っていない太さは、ブラウザーが近い太さで代わりに出すので、
 * 決めた形とちがって見え、強めたつもりの所が強くならない）。page.evaluate に渡す。
 * このサイトの書体の名前で出す字だけを見る（端末の等幅の書体で出す所は見ない）。数字の書体に無い字（日本語）は、並びの次の、文の書体の太さで出る
 */
function oddWeights(shipped) {
  const names = [...new Set(shipped.map(s => s.replace(/ \d+$/, '')))];
  const latin = /[\u0020-\u024f\u2013\u2014\u2018-\u201d\u2212]/;
  const bad = {};
  let n = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const text = t.nodeValue.replace(/\s+/g, '');
    const el = t.parentElement;
    if (!text || !el.checkVisibility({ visibilityProperty: true }) || el.closest('script,style,.sr')) continue;
    const cs = getComputedStyle(el);
    const stack = cs.fontFamily.split(',').map(f => f.trim().replace(/^["']|["']$/g, ''));
    if (!names.includes(stack[0])) continue;
    n++;
    const mine = stack.filter(f => names.includes(f));
    for (const c of new Set(text)) {
      const f = mine.find(f => f !== 'Outfit' || latin.test(c));
      if (f && !shipped.includes(`${f} ${cs.fontWeight}`)) {
        bad[`${f} ${cs.fontWeight} ${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '')}`] ??= text.slice(0, 20);
        break;
      }
    }
  }
  return { n, bad: Object.entries(bad).map(([k, v]) => `${k}「${v}」`) };
}

async function weights(R) {
  console.log('\n== 書体の太さ ==');
  await Promise.all([1440, 390].map(async width => {
    for (const who of ['used', 'new']) {
      const { context, page } = await openAs(R, who, { viewport: { width, height: 900 } });
      for (const p of pagesOf(R).filter(x => x.who === who)) {
        await toPage(page, p);
        await openFolds(page);
        const r = await page.evaluate(oddWeights, SHIPPED);
        check(`書体の太さ ${width} ${p.name}`, '見えている字の太さは、配っている太さだけ', r.n > 20 && r.bad.length === 0, { n: r.n, bad: r.bad.slice(0, 8) });
      }
      await context.close();
    }
  }));
}

/* ---------- どの画面も：はじめて開いたときに取りに行く書体は 1MB 未満で、データのあと。書体がおくれて届いても、読んでいる所が動かない ---------- */

/** 画面の上から3分の1の高さにいちばん近い、字のある行。見ている人が読んでいる所のかわり */
function readingLine() {
  const at = innerHeight / 3;
  let best = null;
  const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.nodeValue.trim() || !t.parentElement.checkVisibility({ visibilityProperty: true }) || t.parentElement.closest('svg,.sr')) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const [r] = range.getClientRects();
    if (!r || r.width < 8) continue;
    const far = Math.abs(r.top + r.height / 2 - at);
    if (!best || far < best.far) best = { far, node: t };
  }
  window.__reading = best && best.node;
  return !!best;
}
const readingAt = () => {
  const range = document.createRange();
  range.selectNodeContents(window.__reading);
  const [r] = range.getClientRects();
  // 1行の高さ：書体が替わると、上の文が1行ふえたり減ったりする。その行の高さは、この画面の文と行の名前（20px まで）の、いちばん高い行まで
  const line = Math.max(...[...document.querySelectorAll('main :is(p,h3)')].filter(e => e.getClientRects().length && !e.closest('.sr')).map(e => getComputedStyle(e)).filter(cs => parseFloat(cs.fontSize) <= 20).map(cs => parseFloat(cs.lineHeight) || 0));
  // 帯の答えの行の数と、1行の高さ（大きな数字の入る行は、書体で高さがすこし変わるので、その分も）。答えが1行ふえるかへったときだけ、その1行まで動いてよい
  const ans = document.querySelector('main .k-ans');
  const answer = { rows: 0, line: 0 };
  if (ans && ans.getClientRects().length) {
    const high = parseFloat(getComputedStyle(ans).lineHeight);
    const tops = [];
    const words = document.createTreeWalker(ans, NodeFilter.SHOW_TEXT);
    for (let t = words.nextNode(); t; t = words.nextNode()) {
      if (t.parentElement.closest('.n, .sr')) continue;
      const part = document.createRange();
      part.selectNodeContents(t);
      tops.push(...[...part.getClientRects()].filter(b => b.width > 1).map(b => b.top));
    }
    tops.sort((a, b) => a - b);
    answer.rows = tops.filter((y, i) => !i || y - tops[i - 1] > high / 2).length;
    answer.line = high * 1.1;
  }
  // 字の四角の高さは書体ごとにちがうので、まん中でくらべる
  return { answer, top: (r.top + r.bottom) / 2, line, text: window.__reading.nodeValue.trim().slice(0, 24), h: document.documentElement.scrollHeight };
};

async function firstVisit(R) {
  if (!R.F.served(BASE)) return skip('はじめて開いたとき', '書体の量・時期・動き', '書体を配らないビルド（VITE_YUKUE_FONTS=none）なので、読む書体が無い');
  console.log('\n== はじめて開いたときの書体 ==');
  const pages = pagesOf(R).filter(p => !p.ask);
  // はじめ（いちばん上）と、下まで読みすすんだ所（まん中）で
  const queue = [1440, 390].flatMap(width => ['上', 'まん中'].flatMap(spot => pages.map(p => ({ width, spot, p }))));
  await Promise.all([0, 1].map(async () => {
    while (queue.length) {
      const { width, spot, p } = queue.shift();
      const at = `はじめて開いたとき ${width} ${p.name}`;
      let open;
      const gate = new Promise(r => (open = r));
      const log = [];
      // 書体の量と時期と、届いたときの動きを見るので、書体は入れておかない（first-visit）。書体は、合図をするまで届かない
      const { context, page } = await openAs(R, p.who, { viewport: { width, height: width <= 600 ? 844 : 900 }, faces: 'first-visit' }, async route => {
        const path = route.request().url().slice(BASE.length);
        const face = /fonts-[^/]*\.css$|\.woff2$/.test(path);
        if (face || path.startsWith('data/')) log.push({ path, face });
        if (face) await gate;
        return false;
      });
      const bodies = [];
      // 量は「上」のときだけ数える。閉じたあとに読めなかったものは null（数えた形の中に null があれば、量の確かめは落ちる）
      if (spot === '上') page.on('response', res => {
        const path = res.url().slice(BASE.length);
        if (/fonts-[^/]*\.css$|\.woff2$/.test(path)) bodies.push(res.body().then(b => ({ path, n: /\.css$/.test(path) ? zlib.gzipSync(b).length : b.length }), () => null));
      });
      try {
        await page.goto(BASE + '#' + p.hash);
        await page.waitForSelector(`section.view[data-view="${p.view}"]`);
        if (p.mode) await page.locator('#v-find .fd-modes button', { hasText: p.mode }).click();
        if (p.ready) await page.waitForSelector(p.ready, { timeout: 30000 });
        for (let i = 0; i < 100 && !log.some(x => x.face); i++) await page.waitForTimeout(100);
        await arrived(page);
        const first = log.findIndex(x => x.face);
        if (spot === 'まん中') await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2));
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const found = await page.evaluate(readingLine);
        const before = await page.evaluate(readingAt);
        open();
        await page.waitForFunction(() => document.fonts.size > 0 && document.fonts.status === 'loaded' && [...document.fonts].some(f => f.status === 'loaded'), null, { timeout: 30000 });
        // 書体が届いたあとの描き直しで、足りない書体がまた読まれる。続けて10コマ、読み込み中でなくなるまで
        await page.evaluate(() => new Promise(done => {
          let calm = 0;
          const tick = () => {
            calm = document.fonts.status === 'loaded' ? calm + 1 : 0;
            if (calm >= 10) done();
            else requestAnimationFrame(tick);
          };
          tick();
        }));
        const after = await page.evaluate(readingAt);
        const moved = Math.abs(after.top - before.top);
        const line = Math.abs(after.answer.rows - before.answer.rows) === 1 ? Math.max(before.line, before.answer.line) : before.line;
        check(at, `書体がおくれて届いても、読んでいる所は1行より動かない（${spot}）`, found && moved <= line + 1, { text: before.text, moved: Math.round(moved * 10) / 10, line: Math.round(line * 10) / 10, answer: [before.answer.rows, after.answer.rows], page: [before.h, after.h] });
        if (spot === '上') {
          const got = await Promise.all(bodies);
          const size = got.reduce((a, b) => a + (b ? b.n : NaN), 0);
          check(at, '取りに行く書体は、合わせて 1MB 未満（CSS は gzip の量）', size > 100000 && size < 1000000, { KB: Math.round(size / 1000), files: bodies.length });
          const late = log.slice(first).filter(x => x.path.startsWith('data/')).map(x => x.path);
          check(at, '書体は、画面に要るデータをみな取りに行ったあとで読む', first >= 0 && late.length === 0, late);
        }
      } catch (e) {
        check(at, '途中で止まらずに、終わりまで確かめる', false, String((e && e.stack) || e).slice(0, 400));
      }
      open();
      await context.close();
    }
  }));
}

module.exports = { fallback, afterData, weights, firstVisit };
