/*
 * 部分「load」：読み込みと、どの画面も（事業1件・支出先1つも）開いて、横にはみ出さないこと。戻る・進む、昔のアドレス・知らないアドレス。
 * どの画面にも通じる約束（everyPage・missing）：見出しの順、形の変わる幅のすべてと拡大したときの、はみ出し・切れたことば・重なり、
 * データが届かないときも画面の箱が残ること。画面を足したら、下の pagesOf に足す。
 */
const cases = require('../lib/cases.cjs');
const { BASE, VIEWS, SITE, VIEW_TITLES, check } = require('../lib/kit.cjs');
const { COL, PHONES, STEP, under, widths } = require('../lib/steps.cjs');
const { measure, headOrder } = require('./shared/measure.cjs');
/** 地と字の色（styles.css の :root。明るい設定と暗い設定） */
const GROUND = { light: { ground: '#fff', ink: '#0e2a47', bg: 'rgb(255, 255, 255)' }, dark: { ground: '#0b1b2c', ink: '#e8f1f6', bg: 'rgb(11, 27, 44)' } };
/** 読み込みと、すべての画面 */
async function walk(v) {
  const { where, scheme, isOverlay, deepViews, go, noOverflow, shot, openDock, closeDock } = v;
  const page = await v.open();
  check(where, 'データはビルドに埋め込まず、あとから読み込む', (await page.content()).includes('<div id="root">'), undefined);
  const tokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return { ground: cs.getPropertyValue('--ground').trim(), ink: cs.getPropertyValue('--ink').trim(), bg: getComputedStyle(document.body).backgroundColor };
  });
  const color = GROUND[scheme];
  check(where, '配色のトークン', tokens.ground === color.ground && tokens.ink === color.ink, tokens);
  check(where, '背景色', tokens.bg === color.bg, tokens);

  if (isOverlay) await closeDock();
  for (const v of VIEWS) {
    await go(v);
    await noOverflow(v);
    const cur = await page.evaluate(() => [...document.querySelectorAll('.view')].map(s => s.getAttribute('data-view')));
    check(where, `画面は1つだけ出す：${v}`, cur.length === 1 && cur[0] === v, cur);
    check(where, `ページの題：${v}`, (await page.title()) === VIEW_TITLES[v], await page.title());
    check(where, `事業と支出先へのリンクは、どの画面にもある：${v}`, await page.locator('.foot-go a[href="#projects"]').isVisible(), undefined);
    await shot(v);
  }
  for (const d of deepViews) {
    await page.evaluate(h => {
      window.location.hash = h;
    }, `${d.view}/${d.id}`);
    await page.waitForSelector(`section.view[data-view="${d.view}"]`);
    await page.waitForFunction(t => document.title === t, `${d.name} ・ ${d.kind} ・ ${SITE}`, { timeout: 8000 }).catch(() => undefined);
    check(where, `ページの題に名前を入れる：${d.kind}`, (await page.title()) === `${d.name} ・ ${d.kind} ・ ${SITE}`, await page.title());
    await page.waitForTimeout(200);
    await noOverflow(`${d.kind}（${d.id}）`);
    await shot(d.view);
  }
  // 「AIに聞く」を開いた状態でも、はみ出さない
  await openDock();
  for (const v of ['home', 'flow', 'find']) {
    if (isOverlay) await closeDock();
    await go(v);
    await openDock();
    await noOverflow(`${v}（AIに聞くを開く）`);
  }
  if (isOverlay) {
    const lock = await page.evaluate(() => document.body.style.overflow);
    check(where, 'かぶせて開いているあいだは、うしろをスクロールさせない', lock === 'hidden', lock);
    check(where, 'うしろを覆う幕が出る', await page.locator('.scrim').isVisible(), undefined);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#shell:not(.dock-open)');
    check(where, 'Esc で閉じる', (await page.evaluate(() => document.body.style.overflow)) === '', undefined);
  }
}

/* ---------- どの画面にも通じる約束 ---------- */

/** 見る画面のすべて（番地と、画面の名前）。画面の中の形が大きく変わるもの（えらんだ使いみち・受付中の補助金・申請の段階・検索の結果・1件）も */
function pagesOf(R) {
  const { data, today, deepViews } = R;
  const use = data.budget.use[0];
  const program = data.programs.find(p => p.status !== 'closed' && !(p.deadline && p.deadline < today)) || data.programs[0];
  const matter = data.matters && data.matters.items[0];
  return [
    ...VIEWS.map(v => ({ hash: v, view: v })),
    ...(use ? [{ hash: `flow/${use.id}`, view: 'flow' }] : []),
    { hash: 'find', view: 'find', grants: true },
    { hash: 'updates/list', view: 'updates' },
    ...(program ? ['check', 'needs', 'submit', 'draft'].map(s => ({ hash: `apply/${program.id}/${s}`, view: 'apply' })) : []),
    ...(matter ? [{ hash: `watch/${encodeURIComponent(matter.id)}`, view: 'watch' }] : []),
    ...(data.updates.items[0] ? [{ hash: `updates/${encodeURIComponent(data.updates.items[0].id)}`, view: 'updates' }] : []),
    { hash: `search/${encodeURIComponent('補助金')}`, view: 'search' },
    ...deepViews.map(d => ({ hash: `${d.view}/${d.id}`, view: d.view }))
  ].map(p => ({ ...p, name: decodeURIComponent(p.hash).slice(0, 30) + (p.grants ? '（受付中の補助金）' : '') }));
}

/** その画面へ行き、中身が出そろうまで待つ */
async function toPage(page, p) {
  await page.evaluate(h => {
    window.scrollTo(0, 0);
    window.location.hash = h;
  }, p.hash);
  await page.waitForSelector(`section.view[data-view="${p.view}"]`);
  if (p.grants) await page.locator('#v-find .fd-modes button', { hasText: '受付中の補助金' }).click();
  // 事業1件・支出先1つは、大きなファイルが届いてから名前（h1）が出る
  await page.waitForFunction(() => document.querySelector('main h1') && !document.querySelector('main [aria-busy="true"], main .file-note[data-state="waiting"]'), null, { timeout: 15000 }).catch(() => undefined);
}

/** 確かめる幅のすべて：よく使われるスマホの幅と、形の変わる段の、すぐ手前とちょうど */
const ALL_WIDTHS = widths(...PHONES, 600, under(STEP.words), STEP.words, under(COL.rows), COL.rows, under(STEP.full), STEP.full, under(COL.side), COL.side, under(STEP.dock), STEP.dock, under(COL.amount), COL.amount, STEP.loose, 1440, 1920);

/**
 * どの画面も、どの幅でも（「AIに聞く」を閉じて・開いて）、横にずれず、ことばが切れず、数が途中で折れず、字が重ならない。
 * 見出しは h1 が1つで、段をとばさない。拡大200%は、窓を半分の幅と高さにして見る（ブラウザーの拡大と同じ形になる）。
 * 幅ごとに文脈を1つだけ開き、画面を順にまわる
 */
async function everyPage(R) {
  const { browser } = R;
  const pages = pagesOf(R);
  const ZOOM = [{ width: 720, height: 450, of: 1440 }, { width: 640, height: 360, of: 1280 }, { width: 320, height: 422, of: 640 }];
  const runs = [
    ...ALL_WIDTHS.map(width => ({ width, height: width < STEP.words ? 844 : 900, name: `${width}px` })),
    ...ZOOM.map(z => ({ ...z, zoom: true, name: `${z.of}px の窓を200%に拡大` }))
  ];
  const one = async run => {
    const context = await browser.newContext({ viewport: { width: run.width, height: run.height }, deviceScaleFactor: run.zoom ? 2 : 1, locale: 'ja-JP', reducedMotion: 'reduce' });
    await context.route('**/*', cases.serve(BASE));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view');
    const bad = { wide: [], cut: [], torn: [], over: [], heads: [] };
    const note = (name, m, open) => {
      const at = `${name}${open ? '（AIに聞くを開いて）' : ''}`;
      if (m.gone) bad.wide.push({ at, why: '中身が無い' });
      if (m.wide > 0) bad.wide.push({ at, by: m.wide });
      for (const k of ['cut', 'torn', 'over']) if (m[k].length) bad[k].push({ at, n: m[k].length, first: m[k].slice(0, 3) });
      const h = headOrder(m.heads);
      if (h.length) bad.heads.push({ at, h });
    };
    const side = run.width >= STEP.dock;
    for (const p of pages) {
      await toPage(page, p);
      note(p.name, await measure(page, 'body'), false);
    }
    // 「AIに聞く」：横に並ぶ幅では、どの画面も本文が狭くなる。かぶせて開く幅では、うしろの画面の形は変わらないので、1つの画面で中を見る
    if (run.width < STEP.words) await page.click('.tabbar button');
    else await page.click('.hdr .btn-ai');
    await page.waitForSelector('#shell.dock-open');
    for (const p of side ? pages : pages.slice(-1)) {
      if (side) await toPage(page, p);
      note(p.name, await measure(page, side ? 'body' : '.dock'), true);
    }
    await context.close();
    return { run, bad, errors };
  };
  // 2つずつ並べて開く（1つずつだと、待つだけの時間が長い）
  const queue = [...runs];
  const done = [];
  await Promise.all([0, 1].map(async () => {
    while (queue.length) done.push(await one(queue.shift()));
  }));
  done.sort((a, b) => runs.indexOf(a.run) - runs.indexOf(b.run));
  const heads = done.flatMap(d => d.bad.heads.map(h => ({ w: d.run.name, ...h })));
  check('どの画面も', `h1 は1つで、見出しは段をとばさない（${pages.length} の画面、${runs.length} の幅で）`, heads.length === 0, heads.slice(0, 6));
  for (const { run, bad, errors } of done) {
    const where = `どの画面も/${run.name}`;
    check(where, '横にずれない（「AIに聞く」を閉じて・開いて）', bad.wide.length === 0, bad.wide.slice(0, 5));
    check(where, 'ことばが、窓の外へ出たり、箱に切られたりしない', bad.cut.length === 0, bad.cut.slice(0, 5));
    check(where, '日付・時刻・「あと何日」・件数・金額が、途中で折れない', bad.torn.length === 0, bad.torn.slice(0, 5));
    check(where, '字が重ならない', bad.over.length === 0, bad.over.slice(0, 5));
    check(where, 'ページのエラーがない', errors.length === 0, errors);
  }
}

/** 必須でないデータと、画面ごとに読むデータが、どれも届かなくても、どの画面にも箱（section.view）と h1 が1つある */
async function missing(R) {
  const { browser } = R;
  for (const width of [1440, 390]) {
    const where = `データが届かないとき/${width}`;
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ja-JP' });
    // 起動に要るファイル（予算・政策の動き・確かめた制度）のほかは、ぜんぶ 503
    const NEEDED = /\/data\/(budget\/|updates\/latest\.json|programs\/curated\.json)/;
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (/\/data\//.test(url) && !NEEDED.test(url)) return route.fulfill({ status: 503, body: 'busy' });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view');
    const lost = [];
    for (const p of pagesOf(R)) {
      await page.evaluate(h => (window.location.hash = h), p.hash);
      await page.waitForSelector(`section.view[data-view="${p.view}"]`, { timeout: 8000 }).catch(() => undefined);
      await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"], main .file-note[data-state="waiting"]'), null, { timeout: 15000 }).catch(() => undefined);
      const m = await page.evaluate(() => ({ views: [...document.querySelectorAll('section.view')].map(s => s.getAttribute('data-view')), h1: [...document.querySelectorAll('h1')].filter(h => h.getClientRects().length).map(h => h.textContent.trim()), len: (document.querySelector('section.view') || { innerText: '' }).innerText.trim().length, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
      if (m.views.length !== 1 || m.views[0] !== p.view || m.h1.length !== 1 || !m.h1[0] || m.len < 20 || m.wide > 0) lost.push({ at: p.name, ...m });
    }
    check(where, 'どの画面も、画面の箱（section.view）と h1 が1つ残り、中身が空にならない', lost.length === 0, lost.slice(0, 5));
    check(where, 'ページのエラーがない', errors.length === 0, errors.slice(0, 3));
    await context.close();
  }
}

/** 戻る・進む、直接のURL */
async function walkBack(v) {
  const { where, go, count } = v;
  const page = await v.open();
  await go('connect');
  await go('flow');
  await page.goBack();
  await page.waitForSelector('section.view[data-view="connect"]');
  check(where, 'ブラウザーの「戻る」で前の画面に戻る', (await count('section.view[data-view="connect"]')) === 1, undefined);
  await page.goto(BASE + '#notes');
  await page.waitForSelector('section.view');
  check(where, '昔の #notes は「このサイトについて」を出す', (await count('section.view[data-view="about"]')) === 1, undefined);
  await page.goto(BASE + '#nothing');
  await page.waitForSelector('section.view');
  check(where, '知らない # はホームを出す', (await count('section.view[data-view="home"]')) === 1, undefined);
}

module.exports = { walk, walkBack, everyPage, missing };
