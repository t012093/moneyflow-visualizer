/*
 * 部分「place」：「戻る」「進む」・読み込み直し・いま出しているアドレスへのリンクのあとの、場所とフォーカス
 * （src/lib/scrollMemory.ts、src/App.tsx の useScrollPlace・useViewArrival、src/components/viewFocus.ts）。
 * 「見えている所」は、上のメニューの下から、下のメニューの上まで（components/viewFocus.ts の readingBand と同じ）。
 * 幅ごとに2回見る：動きのあるほうは指・マウスで、動きを減らすほうはキーボードで押す（配色も1つずつ替える）
 */
const cases = require('../lib/cases.cjs');
const { BASE, check, skip, spyLive, liveLog, settleSay, fontsSettled } = require('../lib/kit.cjs');

const FRAMES = [
  { width: 320, height: 640, scheme: 'light', byKey: false },
  { width: 320, height: 640, scheme: 'dark', byKey: true },
  { width: 390, height: 844, scheme: 'dark', byKey: false },
  { width: 390, height: 844, scheme: 'light', byKey: true },
  { width: 1440, height: 900, scheme: 'light', byKey: false },
  { width: 1440, height: 900, scheme: 'dark', byKey: true }
];
/** 1回ずつでよいもの（読み込み直しなど、押し方に関わらないもの）を見る組 */
const ONCE = FRAMES.filter(f => f.width !== 320 && !f.byKey);

/** 追っている案件3つ・受付中の補助金の締切2つ・分野2つ。seen は、最後に見た日時 */
function watchOf(R, seen) {
  const { data, today } = R;
  const matters = ((data.matters && data.matters.items) || []).filter(m => m.title && m.steps && m.steps.length).slice(0, 3);
  const soon = data.jgrants.items.filter(g => !g.procedure && g.title && g.end && g.end.slice(0, 10) > today).sort((a, b) => (a.end < b.end ? -1 : 1)).slice(0, 2);
  return {
    matters: matters.map(m => ({ id: m.id, cur: m.cur, title: m.title })),
    conds: [],
    deadlines: soon.map(g => ({ key: 'jg:' + g.id, title: g.title, date: g.end.slice(0, 10) })),
    follow: ['social', 'edu'],
    seen
  };
}

/** 組 f の新しい文脈と、測る道具。saved は、はじめから保存しておくもの（localStorage の名前 → 中身）。plain なら、ブラウザーのスクロールの固定を使わない */
async function openPlace(R, name, f, { saved = {}, plain = false } = {}) {
  const { browser } = R;
  const where = `場所とフォーカス：${name} ${f.width}/${f.scheme}/${f.byKey ? '動きを減らす' : '動きあり'}${plain ? '/固定なし' : ''}`;
  console.log(`\n== ${where} ==`);
  const kept = Object.entries(saved).map(([k, v]) => ({ name: k, value: JSON.stringify(v) }));
  const context = await browser.newContext({
    viewport: { width: f.width, height: f.height },
    colorScheme: f.scheme,
    reducedMotion: f.byKey ? 'reduce' : 'no-preference',
    deviceScaleFactor: 1,
    locale: 'ja-JP',
    ...(kept.length ? { storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: kept }] } } : {})
  });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  // ブラウザーのスクロールの固定（overflow-anchor）が無いブラウザー（Safari など）のまね
  if (plain) {
    await context.addInitScript(() => {
      const s = new CSSStyleSheet();
      s.replaceSync('*{overflow-anchor:none!important}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && (m.location().url || BASE).startsWith(BASE)) errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));

  /** ページが止まるまで（なめらかに動かしている途中なら、着くまで）：続けて8コマ、位置が変わらない */
  const still = () => page.evaluate(() => new Promise(ok => { let last = scrollY; let n = 0; const t = () => { if (Math.abs(scrollY - last) < 0.01) { if (++n >= 8) return ok(); } else { n = 0; last = scrollY; } requestAnimationFrame(t); }; requestAnimationFrame(t); }));
  /** 書体も、あとから届くファイルもそろって、ページが止まるまで（位置を覚えるのは、止まって 0.4 秒のあと：App.tsx の PIN_AFTER_SCROLL_MS） */
  const settled = async () => {
    await page.waitForLoadState('networkidle');
    await fontsSettled(page);
    await still();
    await page.waitForTimeout(600);
    await still();
  };
  /** 要素の上の端・下の端と、見えている所（sel を省くと、フォーカスしている要素） */
  const box = sel =>
    page.evaluate(s => {
      const el = s ? document.querySelector(s) : document.activeElement;
      const hdr = document.querySelector('.hdr').getBoundingClientRect();
      const tab = document.querySelector('.tabbar');
      const tr = tab ? tab.getBoundingClientRect() : null;
      const band = { top: Math.round(hdr.height ? Math.max(0, hdr.bottom) : 0), bottom: Math.round(tr && tr.height ? Math.min(innerHeight, tr.top) : innerHeight) };
      const y = Math.round(scrollY);
      if (!el || el === document.body) return { el: el ? 'BODY' : null, band, y };
      const r = el.getBoundingClientRect();
      return {
        el: `${el.tagName}${el.id ? '#' + el.id : ''}`,
        text: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        band,
        y,
        inBand: r.height > 0 && r.top >= band.top - 1 && r.top < band.bottom
      };
    }, sel || null);
  const y = () => page.evaluate(() => Math.round(scrollY));
  /** 要素を、見えている高さの中の frac の所に置く */
  const placeAt = async (sel, frac) => {
    await page.evaluate(
      ([s, frac]) => {
        const hdr = document.querySelector('.hdr').getBoundingClientRect().bottom;
        const tab = document.querySelector('.tabbar');
        const bottom = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
        window.scrollBy({ top: document.querySelector(s).getBoundingClientRect().top - (hdr + (bottom - hdr) * frac), behavior: 'instant' });
      },
      [sel, frac]
    );
    await still();
  };
  const press = async loc => {
    if (f.byKey) {
      await loc.focus();
      await page.keyboard.press('Enter');
    } else await loc.click();
  };
  /** 画面をひらく（読み込み直しではなく、新しい文書で） */
  const open = async route => {
    await page.goto('about:blank');
    await page.goto(BASE + '#' + route);
    await page.waitForSelector(`section.view[data-view="${route.split('/')[0]}"]`);
    await settled();
    if (await page.locator('#shell.dock-open').count()) await page.locator('.dock .icon-btn').first().click();
    await still();
  };
  /** アドレスだけを変える（1件や節を指して来たときと同じ） */
  const go = async (route, sel) => {
    await page.evaluate(h => { window.location.hash = h; }, route);
    await page.waitForSelector(sel || `section.view[data-view="${route.split('/')[0]}"]`);
    await settled();
  };
  /** 上のメニュー・下のメニューの項目で、別の画面へ（押した要素にはフォーカスを置かない） */
  const menu = async view => {
    await page.locator(`.hdr a[href="#${view}"]:visible, .tabbar a[href="#${view}"]:visible`).first().dispatchEvent('click');
    await page.waitForSelector(`section.view[data-view="${view}"]`);
    await still();
  };
  const back = async sel => {
    await page.goBack();
    await page.waitForSelector(sel);
    await settled();
  };
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { where, page, context, still, settled, box, y, placeAt, press, open, go, menu, back, done };
}

/**
 * ほかの画面へ移る行・ボタンから「戻る」：フォーカスは押したもの、それは離れたときと同じ高さに見えていて、次の Tab は、そこから続く。
 * リンクは行き先（href）で、ボタンは id で、同じものと見分ける（App.tsx の focusMark。ほかの画面へ移るボタンには id が要る）
 */
async function rows(R) {
  const { data } = R;
  const flowItem = data.budget.use.flatMap(u => (u.drill ? u.drill.items : [])).find(d => d.cats && d.cats.length) || null;
  const saved = { 'yukue.watch': watchOf(R, '2020-01-01T00:00:00.000Z') };
  const TRIPS = [
    ['ホームの「新しい動き」の行', 'home', '#v-home .hm-news a.brief-item'],
    ['ホームのウォッチ中の行（ボタン）', 'home', '#homeWatchRows .hm-pr.is-go h3 button'],
    ['ホームの追っている分野の名前（ボタン）', 'home', '#v-home .hm-fol li button.lnk'],
    ['ホームの締切と予定の行', 'home', '#homeAgenda h3 a'],
    ['ホームの「受付中の補助金を見る」（ボタン）', 'home', '#homeGrantsGo'],
    ['ホームの「あなたに合う制度を見る」（ボタン）', 'home', '#homeProgramsGo'],
    ['ウォッチの締切の名前（ボタン）', 'watch', '#w-dl .wd h3 button'],
    flowItem && ['お金の流れの事業の行', 'flow/' + flowItem.id, '#v-flow .cats-list a.cats-row'],
    ['事業の一覧の行', 'projects', '#v-projects a.pj-row']
  ].filter(Boolean);
  for (const f of FRAMES) {
    const P = await openPlace(R, '開いた行へ「戻る」', f, { saved });
    const { where, page } = P;
    for (const [what, from, sel] of TRIPS) {
      await P.open(from);
      if (!(await page.locator(sel).filter({ visible: true }).count())) {
        skip(where, what, 'その行が、いまのデータに無い');
        continue;
      }
      // 目印：同じものか（描き直されても分かるもの）と、押す前の高さ
      await page.evaluate(s => { [...document.querySelectorAll(s)].find(e => e.getClientRects().length).setAttribute('data-yk-press', ''); }, sel);
      await P.placeAt('[data-yk-press]', 0.5);
      await page.waitForTimeout(500);
      const same = () => page.evaluate(() => { const e = document.activeElement; return `${e.tagName}|${e.getAttribute('href') || e.id}|${e.textContent.trim()}`; });
      const was = await P.box('[data-yk-press]');
      const mark = await page.evaluate(() => { const e = document.querySelector('[data-yk-press]'); return `${e.tagName}|${e.getAttribute('href') || e.id}|${e.textContent.trim()}`; });
      const hash = await page.evaluate(() => location.hash);
      await P.press(page.locator('[data-yk-press]'));
      await page.waitForFunction(h => location.hash !== h, hash);
      await P.settled();
      await P.back(sel);
      const now = await P.box();
      check(where, `${what}から「戻る」：フォーカスは押したもので、離れたときと同じ高さに見えている`, (await same()) === mark && now.inBand && Math.abs(now.top - was.top) <= 1 && Math.abs(now.y - was.y) <= 1, { mark, was, now });
      await page.keyboard.press('Tab');
      await P.still();
      const next = await P.box();
      check(where, `${what}から「戻る」：次の Tab は、そこから続く（ページは、いちばん上へ跳ばない）`, !!next.el && next.el !== 'BODY' && Math.abs(next.y - was.y) < f.height, { was, next });
    }
    await P.done();
  }
}

/** 政策の動きで1件を開き、ウォッチして、メニューでほかの画面へ移ってから「戻る」：フォーカスは、開いていた1件の中（押したボタンは、もう別のことば） */
async function card(R) {
  for (const f of FRAMES) {
    const P = await openPlace(R, '開いた動きへ「戻る」', f);
    const { where, page } = P;
    await P.open('updates');
    const id = await page.locator('#v-updates article[id^="up-"]').first().getAttribute('id');
    const row = `[id="${id}"]`;
    await P.placeAt(row, 0.3);
    await P.press(page.locator(`${row} .up-h`));
    await page.waitForFunction(s => document.querySelector(`${s} .up-h`).getAttribute('aria-expanded') === 'true', row);
    await P.still();
    const add = page.locator(`${row} button`, { hasText: 'ウォッチする' });
    if (await add.count()) await P.press(add.first());
    await page.waitForTimeout(600);
    const was = await P.box(row);
    await P.menu('watch');
    await P.back(row);
    const now = await P.box();
    const inside = await page.evaluate(s => !!document.activeElement.closest(s), row);
    const at = await P.box(row);
    check(where, 'フォーカスは、開いていた動きの中で、見えている所。その動きは、離れたときと同じ高さ', inside && now.inBand && Math.abs(at.top - was.top) <= 1, { was, at, now });
    await P.done();
  }
}

/** お金の流れの1項目：下まで読んで「戻る」「進む」・読み込み直しを2回ずつしても、離れた位置のまま。いちばん上で離れたら、いちばん上のまま */
async function flow(R) {
  const item = R.data.budget.use.flatMap(u => (u.drill ? u.drill.items : [])).find(d => d.cats && d.cats.length);
  if (!item) return skip('場所とフォーカス：お金の流れ', '項目のページの位置', '事業の一覧のある内訳が無い');
  const ROW = '#v-flow .cats-list a.cats-row';
  for (const f of FRAMES) {
    const P = await openPlace(R, 'お金の流れの1項目', f);
    const { where, page } = P;
    await P.open('home');
    await P.go('flow/' + item.id, ROW);
    await P.placeAt(ROW, 0.6);
    await page.waitForTimeout(600);
    const left = await P.y();
    const ys = [];
    const note = async how => {
      await page.waitForSelector(ROW);
      await P.settled();
      ys.push(`${how} ${await P.y()}`);
    };
    for (let i = 0; i < 2; i++) {
      await P.menu('updates');
      await page.goBack();
      await note('戻る');
    }
    for (let i = 0; i < 2; i++) {
      await page.goBack();
      await page.waitForSelector('#v-home');
      await P.still();
      await page.goForward();
      await note('進む');
    }
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await note('読み込み直し');
    }
    check(where, '「戻る」「進む」・読み込み直しを2回ずつ：どれも離れたときの位置のまま', left > 0 && ys.every(t => Math.abs(Number(t.split(' ')[1]) - left) <= 1), { left, ys });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(600);
    await P.menu('updates');
    await P.back(ROW);
    const top = await P.box();
    check(where, 'いちばん上まで読み返して離れたら、「戻る」でも、いちばん上のまま。フォーカスは見出し', top.y === 0 && /^H1/.test(top.el || ''), top);
    await P.done();
  }
}

/**
 * いま出しているアドレスそのものへのリンク（いまの画面の、メニューの項目・ページの終わりのリンク）：その画面のいちばん上へ戻り、フォーカスは見出し。
 * 画面の名前は読み上げず、履歴の項目も、覚えた値（一覧の範囲など）も、そのまま
 */
async function here(R) {
  for (const f of FRAMES) {
    const P = await openPlace(R, 'いまのアドレスへのリンク', f);
    const { where, page } = P;
    const now = () => page.evaluate(() => ({ y: Math.round(scrollY), len: history.length, key: (history.state && history.state.ykPos) || null, hash: location.hash }));
    const pressLink = async href => {
      const a = page.locator(`a[href="${href}"]:visible`).first();
      if (f.byKey) {
        await a.evaluate(el => el.focus({ preventScroll: true }));
        await page.keyboard.press('Enter');
      } else await a.dispatchEvent('click');
      await P.still();
      await page.waitForTimeout(300);
    };
    for (const view of ['updates', 'flow', 'find', 'watch']) {
      await P.open(view);
      await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' }));
      await page.waitForTimeout(600);
      const was = await now();
      await spyLive(page);
      await pressLink('#' + view);
      const is = await now();
      const at = await P.box();
      const said = await liveLog(page);
      check(where, `メニューの、いまの画面の項目（${view}）：いちばん上へ戻り、フォーカスは見出し。画面の名前は読み上げない`, was.y > 0 && is.y === 0 && /^H1/.test(at.el || '') && at.inBand && said.length === 0, { was, is, at, said });
      check(where, `メニューの、いまの画面の項目（${view}）：履歴の項目は、そのまま`, !!was.key && is.key === was.key && is.len === was.len && is.hash === was.hash, { was, is });
    }
    // 深くした一覧：いちばん上へ戻っても、一覧の範囲はそのまま。離れて「戻る」と、同じ範囲
    await P.open('projects');
    const list = () => page.locator('#v-projects a.pj-row').count();
    const n0 = await list();
    await page.locator('#v-projects button', { hasText: 'もっと見る' }).last().click();
    await page.waitForFunction(n => document.querySelectorAll('#v-projects a.pj-row').length > n, n0);
    await page.evaluate(() => { const rs = document.querySelectorAll('#v-projects a.pj-row'); rs[rs.length - 1].scrollIntoView({ block: 'center', behavior: 'instant' }); });
    await page.waitForTimeout(600);
    const was = { ...(await now()), rows: await list() };
    await pressLink('#projects');
    const is = { ...(await now()), rows: await list() };
    await P.menu('flow');
    await P.back('#v-projects a.pj-row');
    const again = await list();
    check(where, '深くした一覧（事業と支出先）：いちばん上へ戻り、範囲はそのまま。離れて「戻る」と、同じ範囲', was.y > 0 && is.y === 0 && was.rows > n0 && is.rows === was.rows && again === was.rows && is.key === was.key, { n0, was, is, again });
    await P.done();
  }
}

/** 1件や節を指すアドレスで開き、いちばん上まで読み返して離れたら、「戻る」でも、いちばん上のまま（もう一度見せには行かない）。そのあと押したものは、見せる */
async function top(R) {
  const { data, visible } = R;
  const watch = watchOf(R, '2020-01-01T00:00:00.000Z');
  const q = s => s.replace(/["\\]/g, '\\$&');
  const up = visible[Math.min(60, visible.length - 1)];
  const prog = data.programs[Math.min(9, data.programs.length - 1)];
  const matter = watch.matters[watch.matters.length - 1];
  for (const f of FRAMES) {
    const P = await openPlace(R, 'いちばん上で離れて「戻る」', f, { saved: { 'yukue.watch': watch } });
    const { where, page } = P;
    for (const [name, route, sel] of [
      matter && ['ウォッチの案件', 'watch/' + encodeURIComponent(matter.id), `[id="wm-${q(matter.id)}"]`],
      up && ['政策の動きの1件', 'updates/' + encodeURIComponent(up.id), `[id="up-${q(up.id)}"]`],
      prog && ['制度をさがすの1件', 'find/' + encodeURIComponent(prog.id), `[id="prog-${q(prog.id)}"]`],
      ['「このサイトについて」の節', 'about/about-rules', '#about-rules']
    ].filter(Boolean)) {
      await P.open('home');
      await P.go(route, sel);
      const came = await P.y();
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(600);
      await P.go('connect');
      await P.back(sel);
      await page.waitForTimeout(600);
      const at = await P.box();
      check(where, `${name}（来たときの位置 ${came}）：「戻る」でも、いちばん上のまま。フォーカスは見えている所`, at.y === 0 && !!at.el && at.el !== 'BODY' && at.inBand, { route, came, at });
    }
    // 来たときは動かさなくても、そのあと同じ画面の中で押したもの（「前回からの動き」の行）は、いつもどおり見せて、フォーカスを移す
    await P.open('watch');
    if (await page.locator('#w-moved button.k-go').count()) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(600);
      await P.menu('updates');
      await P.back('#w-moved button.k-go');
      const y0 = await P.y();
      await P.press(page.locator('#w-moved button.k-go').filter({ visible: true }).last());
      await page.waitForFunction(() => !!document.activeElement && !!document.activeElement.closest('#w-m, #w-dl, #w-stand, #w-t'), null, { timeout: 5000 }).catch(() => undefined);
      await P.settled();
      const at = await P.box();
      check(where, 'いちばん上へ「戻る」で来たあと、「前回からの動き」の行を押すと、その行を見せてフォーカスを移す', y0 === 0 && at.y > 0 && at.inBand, { y0, at });
    } else skip(where, '「前回からの動き」の行', '前回からの動きが、いまのデータに無い');
    // 足した案件も、同じ（1件を指すアドレスで来て、いちばん上へ「戻る」で来たあとでも）
    if (matter && (await page.locator('button[aria-controls="w-others"]').count())) {
      await P.open('home');
      await P.go('watch/' + encodeURIComponent(matter.id), `[id="wm-${q(matter.id)}"]`);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(600);
      await P.menu('updates');
      await P.back('button[aria-controls="w-others"]');
      const y0 = await P.y();
      await P.press(page.locator('button[aria-controls="w-others"]'));
      const add = page.locator('#w-others button[id^="wa-"]').last();
      await add.waitFor();
      const id = (await add.getAttribute('id')).slice(3);
      await P.press(add);
      await page.waitForSelector(`[id="wm-${q(id)}"]`);
      await P.settled();
      const at = await P.box();
      const inRow = await page.evaluate(i => !!document.activeElement.closest('#' + CSS.escape('wm-' + i)), id);
      check(where, 'いちばん上へ「戻る」で来たあと、「ほかに動いている案件」から足すと、足した案件を見せてフォーカスを移す', y0 === 0 && inRow && at.inBand, { y0, id, at });
    } else skip(where, '「ほかに動いている案件」から足す', 'ほかに動いている案件が、いまのデータに無い');
    await P.done();
  }
}

/**
 * 「このサイトについて」：開いた説明は、「戻る」でも読み込み直しでも、離れたときのまま。同じ文が、同じ高さに見え、フォーカスは見えている所
 * （たたんだ所の中のリンクは、フォーカスを受けないので選ばない）。次の Tab で、ページがいちばん上へ跳ばない
 */
async function about(R) {
  const opened = page => page.evaluate(() => [...document.querySelectorAll('#v-about details')].flatMap((d, i) => (d.open ? [i] : [])).join());
  const tops = page => page.evaluate(() => ['about-rules', 'about-limits', 'about-privacy'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top)));
  const near = (a, b) => a.every((t, i) => Math.abs(t - b[i]) <= 1);
  for (const f of FRAMES) {
    const P = await openPlace(R, '「このサイトについて」', f);
    const { where, page } = P;
    for (const [section, by] of [['about-rules', 0], ['about-rules', 500], ['about-sources', 500], ['', 500]]) {
      await P.open('home');
      await P.go(section ? 'about/' + section : 'about', '#about-rules');
      if (!section) await P.placeAt('#about-rules', 0);
      if (by) await page.evaluate(d => window.scrollBy({ top: d, behavior: 'instant' }), by);
      await page.waitForTimeout(600);
      const was = { y: await P.y(), open: await opened(page), tops: await tops(page) };
      await P.go('search', '#sxQ');
      await P.back('#v-about h1');
      const now = { y: await P.y(), open: await opened(page), tops: await tops(page), at: await P.box() };
      await page.keyboard.press('Tab');
      await P.still();
      const next = await P.box();
      const tag = `${section || '節を指さずに開いた'}${by ? `、${by}px 読み進めた` : ''}、さがすから「戻る」`;
      check(where, `${tag}：開いている説明も、文の高さも、離れたときのまま`, was.y > 0 && now.open === was.open && near(now.tops, was.tops), { was, now });
      check(where, `${tag}：フォーカスは見えている所で、次の Tab は、そこから続く`, !!now.at.el && now.at.el !== 'BODY' && now.at.inBand && !!next.el && next.el !== 'BODY' && Math.abs(next.y - was.y) < f.height, { was, at: now.at, next });
    }
    for (const how of ['「戻る」', '読み込み直し']) {
      await P.open('home');
      await P.go('about/about-rules', '#about-rules');
      await P.go('about/about-limits', '#about-limits');
      await page.evaluate(() => {
        document.querySelectorAll('#about-rules details > summary')[1].click();
        document.querySelector('#about-credits details > summary').click();
      });
      await P.still();
      await P.placeAt('#about-limits', 0);
      await page.evaluate(() => window.scrollBy({ top: 120, behavior: 'instant' }));
      await page.waitForTimeout(600);
      const was = { open: await opened(page), tops: await tops(page) };
      if (how === '「戻る」') {
        await P.go('updates');
        await P.back('#v-about h1');
      } else {
        await page.reload();
        await page.waitForSelector('#v-about h1');
        await P.settled();
      }
      const now = { open: await opened(page), tops: await tops(page) };
      check(where, `節から節へ移り、説明を1つたたみ、1つ開いてから${how}：どれも離れたときのまま。同じ文が、同じ高さに見える`, was.open.split(',').length > 4 && now.open === was.open && near(now.tops, was.tops), { was, now });
    }
    await P.done();
  }
}

/**
 * 読んでいる途中で、続けて3回読み込み直す：同じ文が、同じ高さに見える（ずれも、積もらない）。
 * 読み込み直すと、代わりの書体で描いたあとに、サイトの書体が何回かに分けて届き、上の高さが変わる（390px の幅では 100px ほど）。
 * ブラウザーのスクロールの固定は 1px 単位で直し、固定の無いブラウザー（Safari など）では何も直さないので、画面が、覚えた目印に合わせ直す
 */
async function reload(R) {
  const saved = { 'yukue.watch': watchOf(R, new Date(R.NOW_MS).toISOString()) };
  for (const f of ONCE) for (const plain of [false, true]) {
    const P = await openPlace(R, '読み込み直し', f, { saved, plain });
    const { where, page } = P;
    for (const [route, sel, by] of [['about/about-rules', '#about-rules', 0], ['about/about-rules', '#about-rules', 503], ['updates', '#v-updates', 2003], ['home', '#v-home', 1303], ['home', '#v-home', 3003], ['flow', '#v-flow', 1503], ['watch', '#v-watch', 603]]) {
      await P.open('connect');
      await P.go(route, sel);
      if (by) await page.evaluate(d => window.scrollBy({ top: d, behavior: 'instant' }), by);
      await page.waitForTimeout(700);
      // 見えている高さの上から3分の1あたりの文を、道のり（何番目の子か）で覚える
      const mark = await page.evaluate(() => {
        const main = document.getElementById('main');
        const r = main.getBoundingClientRect();
        for (let dy = 0; dy < innerHeight / 2; dy += 7) for (const fx of [0.3, 0.5, 0.7]) {
          const el = document.elementFromPoint(r.left + r.width * fx, innerHeight / 3 + dy);
          if (!el || el === main || !main.contains(el) || el.getBoundingClientRect().height > innerHeight / 3 || !el.textContent.trim()) continue;
          const path = [];
          for (let e = el; e !== main; e = e.parentElement) path.unshift(`:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`);
          return { sel: '#main > ' + path.join(' > '), text: el.textContent.trim().slice(0, 20) };
        }
        return null;
      });
      const at = () => page.evaluate(s => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top * 10) / 10 : null; }, mark.sel);
      const tops = [await at()];
      for (let i = 0; i < 3; i++) {
        await page.reload();
        await page.waitForSelector(sel);
        await P.settled();
        tops.push(await at());
      }
      check(where, `${route}${by ? `（${by}px 読み進めた）` : ''}で、続けて3回読み込み直す：「${mark.text}」が、同じ高さに見える`, tops.every(t => t != null && Math.abs(t - tops[0]) <= 1), { tops });
    }
    await P.done();
  }
}

/** Enter で開いた直後（ページが止まる前）に Tab を押しても、フォーカスは新しい画面の見えている所にあり、続きへ進む */
async function keys(R) {
  for (const f of FRAMES.filter(x => x.byKey)) {
    const P = await openPlace(R, '開いてすぐのキー', f);
    const { where, page } = P;
    for (const key of ['Tab', 'Control']) for (const [what, sel] of [['新しい動きの行', '#v-home .hm-news a.brief-item'], ['お金の流れへのリンク', '#v-home a[href^="#flow/"]']]) {
      await P.open('home');
      const a = page.locator(sel).filter({ visible: true }).first();
      if (!(await a.count())) {
        skip(where, what, 'その行が、いまのデータに無い');
        continue;
      }
      await a.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press(key);
      await P.settled();
      const at = await P.box();
      const inMain = await page.evaluate(() => !!document.activeElement.closest('#main') && document.activeElement.id !== 'main');
      check(where, `${what}を Enter で開いて、すぐ ${key}：フォーカスは、新しい画面の見えている所`, inMain && at.inBand, at);
      await page.keyboard.press('Tab');
      await P.settled();
      const next = await P.box();
      check(where, `${what}を Enter で開いて、すぐ ${key}：次の Tab は、そこから続く（ページは、いちばん上へ跳ばない）`, !!next.el && next.el !== 'BODY' && next.inBand && next.y >= at.y - 1 && next.y - at.y < f.height, { at, next });
    }
    await P.done();
  }
}

/** ホームのウォッチの池・ウォッチの一覧の上のほうで「外す」：「もどす」の行は、上のメニューに隠れない。読み上げは、フォーカスした「もどす」の説明だけ */
async function undoLine(R) {
  // 見たのは、ずっと前：外すと、上の「前回からの動き」の行も減って、下がずれる
  const watch = watchOf(R, '2020-01-01T00:00:00.000Z');
  if (watch.matters.length < 3) return skip('場所とフォーカス：「もどす」の行', '見えている所', '案件が3つ無い');
  if (!watch.deadlines.length) return skip('場所とフォーカス：「もどす」の行', '見えている所', '受付中の補助金の締切が無い');
  const row = { route: 'watch', rowSel: `[id="wm-${watch.matters[1].id}"]`, name: `matter:${watch.matters[1].id}`, gone: '#w-m li.w-gone' };
  const stand = { id: 'yk-say', q: '研究の補助金', kind: ['補助金・助成金'], words: ['研究'], aud: [], theme: [], area: [] };
  watch.conds = [stand];
  const due = { route: 'watch', rowSel: `[id="wd-${watch.deadlines[0].key}"]`, name: `deadline:${watch.deadlines[0].key}`, gone: '#w-dl li.w-gone' };
  const cond = { route: 'watch', rowSel: `[id="ws-${stand.id}"]`, name: `cond:${stand.id}`, gone: '#w-stand li.w-gone' };
  const pond = { route: 'home', rowSel: `#v-home li:has([data-drop="deadline:${watch.deadlines[0].key}"])`, name: `deadline:${watch.deadlines[0].key}`, gone: '#v-home li:has(.k-undo)' };
  for (const f of FRAMES) for (const plain of f.byKey ? [false] : [false, true]) {
    const P = await openPlace(R, '「もどす」の行', f, { saved: { 'yukue.watch': watch }, plain });
    const { where, page } = P;
    for (const [what, { route, rowSel, name, gone }, frac, opened] of [
      ['開いた案件の、上のほう', row, 0.02, true],
      ['閉じた案件の、中ほど', row, 0.6, false],
      ['ウォッチの締切の、中ほど', due, 0.5, false],
      ['待ち受けの、中ほど', cond, 0.5, false],
      ['ホームの締切の、上のほう', pond, 0.02, false]
    ]) {
      const drop = `[data-drop="${name}"]`;
      await P.open(route);
      if (opened) {
        await page.locator(`${rowSel} button[aria-controls^="wlog-"]`).click();
        await P.still();
      }
      await P.placeAt(drop, frac);
      const row0 = await P.box(rowSel);
      await spyLive(page);
      await P.press(page.locator(drop));
      await page.waitForSelector(gone);
      await P.settled();
      await settleSay(page);
      const at = await P.box();
      const line = await P.box(gone);
      const named = await page.evaluate(() => (document.activeElement.getAttribute('aria-describedby') || '').split(' ').map(i => (document.getElementById(i) || {}).textContent || '').join(''));
      const live = await liveLog(page);
      check(where, `${what}で「外す」：「もどす」の行は、まるごと見えている所。フォーカスは「もどす」で、何を外したかを、その説明で言う`, at.text === 'もどす' && line.top >= line.band.top && line.bottom <= line.band.bottom && /を外しました。$/.test(named), { row0, line, at, named });
      // 行の上の端が見えていたら、同じ高さ。上へ外れた所から始まっていたら、その行の見えていた所の中（ブラウザーが、下の行を動かさずに上を詰めることもある）
      const same = row0.top >= row0.band.top ? Math.abs(line.top - row0.top) <= 1 : line.bottom <= Math.max(row0.bottom, line.band.top + 24 + (line.bottom - line.top)) + 1;
      check(where, `${what}で「外す」：「もどす」の行は、外した行の見えていた所に出る（上の行が減っても、ずれない）`, same, { row0, line });
      check(where, `${what}で「外す」：ほかの所（件数・帯・お知らせの欄）は、読み上げない`, live.length === 0, live);
      await page.keyboard.press('Enter');
      await page.waitForFunction(s => !document.querySelector(s), gone);
      await P.settled();
      const b = await P.box();
      const row1 = await P.box(rowSel);
      // 見えている高さに入りきらない行（320px の、題の長い案件）では、行の上の端より、フォーカスのあるボタンを見せる
      const tall = b.bottom - row1.top > row1.band.bottom - row1.band.top;
      check(where, `${what}で「もどす」：フォーカスは、もどった行の「外す」で、見えている所。行の上の端も見えている（入りきらない行では、フォーカスを見せる）`, b.inBand && (tall || row1.top >= row1.band.top) && row1.top <= line.top + 1 && (await page.evaluate(() => document.activeElement.getAttribute('data-drop'))) === name, { line, row1, b, tall });
    }
    await P.done();
  }
}

module.exports = { rows, card, flow, here, top, about, reload, keys, undoLine };
