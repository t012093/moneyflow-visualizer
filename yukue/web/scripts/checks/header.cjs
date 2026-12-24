/*
 * 部分「header」：ヘッダーと、狭い幅の下のタブ。
 */
const fs = require('fs');
const path = require('path');
const { STEP, under, widths, PHONES } = require('../lib/steps.cjs');
const { BASE, SHOTS, SCHEMES, check, fontsSettled } = require('../lib/kit.cjs');
/**
 * ヘッダーの押せるところ（ロゴと右側のアイコン）の、押せる範囲（::after で広げた分を足した四角）。
 * 文字のナビがない幅（920px 未満）では、どれも 44px 四方以上で、隣どうしが重ならないこと
 */
async function headerHitAreas(page) {
  return page.evaluate(() => {
    const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const px = v => Math.min(0, parseFloat(v) || 0);
    const els = [...document.querySelectorAll('.hdr .brand, .hdr .hdr-act > a, .hdr .hdr-act > button.hdr-sx-to')].filter(vis);
    const areas = els.map(el => {
      const r = el.getBoundingClientRect();
      const a = getComputedStyle(el, '::after');
      const on = a.content && a.content !== 'none' && a.position === 'absolute';
      const box = on ? { l: r.left + px(a.left), r: r.right - px(a.right), t: r.top + px(a.top), b: r.bottom - px(a.bottom) } : { l: r.left, r: r.right, t: r.top, b: r.bottom };
      return { name: (el.getAttribute('aria-label') || el.className).slice(0, 14), ...Object.fromEntries(Object.entries(box).map(([k, v]) => [k, Math.round(v * 10) / 10])) };
    });
    const bad = [];
    for (const a of areas) {
      if (a.r - a.l < 43.5 || a.b - a.t < 43.5) bad.push(`小さい：${a.name} ${Math.round(a.r - a.l)}×${Math.round(a.b - a.t)}`);
      if (a.l < -0.5 || a.r > innerWidth + 0.5) bad.push(`画面の外：${a.name}`);
    }
    for (let i = 0; i < areas.length; i++)
      for (let j = i + 1; j < areas.length; j++) {
        const a = areas[i];
        const b = areas[j];
        if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) bad.push(`重なり：${a.name}／${b.name}`);
      }
    return { n: areas.length, bad };
  });
}

/** ヘッダー：「いまここ」の印、「/」のキー、さがす欄と虫めがね、リンクの名前 */
async function walk(v) {
  const { where, size, isOverlay, deepViews, go, count, hashNow, closeDock } = v;
  const page = await v.open();
  const homePh = await page.getAttribute('#homeQ', 'placeholder');
  if (isOverlay) await closeDock();
  // 「いまここ」の印：その画面は page、その下の画面にいるときは親にも true
  const marks = async () =>
    page.evaluate(() => {
      const at = sel => {
        const el = document.querySelector(sel);
        return el ? el.getAttribute('aria-current') : 'none';
      };
      return { flow: at('.hdr .nav a[href="#flow"]'), find: at('.hdr .nav a[href="#find"]'), pj: at('.hdr a.hdr-pj'), tabFlow: at('.tabbar a[href="#flow"]') };
    });
  const markCases = [
    ['flow', { flow: 'page', pj: null, tabFlow: 'page' }],
    ['projects', { flow: 'true', pj: 'page', tabFlow: 'true' }],
    ['search', { flow: null, find: null, pj: null }],
    ['apply', { find: 'true', flow: null }]
  ];
  if (deepViews.length) markCases.push([`${deepViews[0].view}/${deepViews[0].id}`, { flow: 'true', pj: 'true', tabFlow: 'true' }]);
  for (const [h, want] of markCases) {
    await page.evaluate(x => {
      window.location.hash = x;
    }, h);
    await page.waitForSelector(`section.view[data-view="${h.split('/')[0]}"]`);
    const got = await marks();
    check(where, `「いまここ」の印：#${h}`, Object.keys(want).every(k => got[k] === want[k]), got);
  }
  // 「/」のキー：ホームとさがす画面は、その画面の欄へ。ほかの画面は、ヘッダーの欄（狭い幅は、さがす画面を開く）
  const slash = async () => {
    await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
    await page.keyboard.press('/');
    await page.waitForTimeout(150);
    return page.evaluate(() => [location.hash, document.activeElement ? document.activeElement.id : '']);
  };
  await go('home');
  check(where, '「/」：ホームでは、ホームのさがす欄へ', (await slash())[1] === 'homeQ', undefined);
  check(where, '「/」は、欄に打たない', (await page.inputValue('#homeQ')) === '', await page.inputValue('#homeQ'));
  await go('search');
  check(where, '「/」：さがす画面では、その画面の欄へ', (await slash())[1] === 'sxQ', undefined);
  await go('flow');
  await page.waitForFunction(() => location.hash.startsWith('#flow/'));
  const wide = await page.locator('#hdrQ').isVisible();
  check(where, `ヘッダーのさがす欄は、${size.width >= STEP.field ? '入る幅で出す' : '狭い幅では虫めがねにする'}`, wide === size.width >= STEP.field && (await page.locator('.hdr a.hdr-sx-ico').isVisible()) === !wide, wide);
  check(where, 'さがす欄の案内は、ヘッダーとホームで同じことば', (await page.getAttribute('#hdrQ', 'placeholder')) === homePh && homePh === 'ことばでさがす', [await page.getAttribute('#hdrQ', 'placeholder'), homePh]);
  const sl = await slash();
  if (wide) check(where, '「/」：ほかの画面では、ヘッダーの欄へ', sl[1] === 'hdrQ' && sl[0].startsWith('#flow/'), sl);
  else {
    await page.waitForSelector('section.view[data-view="search"]');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sxQ', null, { timeout: 3000 }).catch(() => undefined);
    check(where, '「/」：欄の無い幅では、さがす画面を開いて欄へ', (await hashNow()) === '#search' && (await page.evaluate(() => document.activeElement.id)) === 'sxQ', sl);
  }
  // ヘッダーからさがす（広い幅は欄に打つ、狭い幅は虫めがねから）
  await go('updates');
  if (wide) {
    await page.fill('#hdrQ', '防災');
    await page.press('#hdrQ', 'Enter');
    await page.waitForSelector('section.view[data-view="search"]');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sxQ', null, { timeout: 3000 }).catch(() => undefined);
    check(where, 'ヘッダーの欄から、さがす画面へ（欄は空に戻す）', (await hashNow()) === '#search/' + encodeURIComponent('防災') && (await page.inputValue('#sxQ')) === '防災' && (await page.evaluate(() => document.activeElement.id)) === 'sxQ', await hashNow());
    check(where, 'さがす画面では、ヘッダーに欄を重ねて出さない', (await count('#hdrQ')) === 0 && (await page.locator('.hdr .hdr-sx-to').isVisible()), undefined);
    const toBox = await page.locator('.hdr .hdr-sx-to').evaluate(b => ({ w: Math.round(b.getBoundingClientRect().width), text: b.innerText.trim(), label: b.getAttribute('aria-label') }));
    check(where, 'さがす画面のヘッダーは、虫めがねだけ（欄の形にしない）', toBox.w <= 40 && toBox.text === '' && !!toBox.label, toBox);
  } else {
    await page.click('.hdr a.hdr-sx-ico');
    await page.waitForSelector('section.view[data-view="search"]');
    check(where, '虫めがねから、さがす画面へ', (await hashNow()) === '#search', await hashNow());
  }
  await go('home');
  const homeTo = await page.locator('.hdr .hdr-sx-to').evaluate(b => ({ w: Math.round(b.getBoundingClientRect().width), text: b.innerText.trim() }));
  check(where, 'ホームのヘッダーは、虫めがねだけ（さがす欄を2つ見せない）', homeTo.w <= 40 && homeTo.text === '' && (await count('#hdrQ')) === 0, homeTo);
  await page.click('.hdr .hdr-sx-to');
  check(where, 'ホームでは、ヘッダーのボタンでホームの欄へ', (await page.evaluate(() => document.activeElement.id)) === 'homeQ', undefined);
  // 右側のリンクは、名前を読み上げる（アイコンだけの幅でも）
  const hdrNames = await page.locator('.hdr .hdr-act a.hdr-link:visible').evaluateAll(as => as.map(a => a.getAttribute('aria-label')));
  check(where, 'ヘッダーのリンクには、どれも名前がある', hdrNames.length >= 3 && hdrNames.every(n => n && n.trim()), hdrNames);
  await go('me');
  // ことばは入りきる幅（1560px 以上）でだけ出す。どの幅でも、読み上げる名前は「マイページ」
  const meLink = page.locator('.hdr a[href="#me"]');
  check(where, 'ヘッダーは「マイページ」', (await meLink.getAttribute('aria-label')) === 'マイページ' && (await meLink.getAttribute('title')) === 'マイページ' && (await meLink.innerText()).trim() === (size.width >= STEP.names ? 'マイページ' : ''), undefined);
}

/* ---------- ヘッダー：いろいろな幅で重ならない（「AIに聞く」の開け閉め、変化の数 0・9・99+） ---------- */
async function sizes(R) {
  const { browser } = R;
  for (const width of widths(...PHONES, STEP.table, STEP.phone, under(STEP.words), STEP.words, 1024, STEP.dock, 1440, 1920)) {
    for (const scheme of SCHEMES) {
      const where = `ヘッダー/${width}/${scheme}`;
      const context = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const setDock = async open => {
        if ((await page.locator('#shell.dock-open').count()) === (open ? 1 : 0)) return;
        if (open) await page.click(width < STEP.words ? '.tabbar button' : '.hdr .btn-ai');
        else await page.click('.dock .icon-btn');
        await page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)');
      };
      for (const view of ['flow', 'home']) {
        await page.goto(BASE + '#' + view);
        await page.waitForSelector(`section.view[data-view="${view}"]`);
        await fontsSettled(page);
        for (const dock of [false, true]) {
          await setDock(dock);
          if (width >= STEP.words) check(where, `「AIに聞く」の開け閉めを伝える：${view}`, (await page.locator('.hdr .btn-ai').getAttribute('aria-expanded')) === String(dock), undefined);
          for (const c of ['', '9', '99+']) {
            // 変化の数は、ナビの数字（920px から）と目のアイコンの点（それより狭い幅）。数を作って、いちばん長い形で測る
            const r = await page.evaluate(c => {
              document.querySelectorAll('.nav-n.fake,.nav-dot.fake').forEach(e => e.remove());
              if (c) {
                const a = document.querySelector('.hdr .nav a[href="#watch"]');
                if (a && !a.querySelector('.nav-n')) {
                  const s = document.createElement('span');
                  s.className = 'nav-n fake';
                  s.textContent = c;
                  a.append(s);
                }
                const eye = document.querySelector('.hdr .hdr-act a[href="#watch"]');
                if (eye && !eye.querySelector('.nav-dot')) {
                  const d = document.createElement('i');
                  d.className = 'nav-dot fake';
                  eye.append(d);
                }
              }
              const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
              const box = el => el.getBoundingClientRect();
              const label = el => (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 12);
              const parts = [...document.querySelectorAll('.hdr .brand, .hdr .nav a, .hdr .hdr-act > *')].filter(vis);
              const bad = [];
              for (let i = 0; i < parts.length; i++) {
                const a = box(parts[i]);
                if (a.left < -0.5 || a.right > innerWidth + 0.5) bad.push(`はみ出し：${label(parts[i])}（${Math.round(a.left)}〜${Math.round(a.right)}）`);
                if (a.height > 58) bad.push(`2行：${label(parts[i])}（${Math.round(a.height)}px）`);
                for (let j = i + 1; j < parts.length; j++) {
                  const b = box(parts[j]);
                  if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom) bad.push(`重なり：${label(parts[i])}／${label(parts[j])}`);
                }
              }
              const inner = document.querySelector('.hdr-in');
              if (inner.scrollWidth > inner.clientWidth + 1) bad.push(`ヘッダーの中が横にあふれる ${inner.scrollWidth}>${inner.clientWidth}`);
              if (document.documentElement.scrollWidth > innerWidth) bad.push(`ページが横にはみ出す ${document.documentElement.scrollWidth}`);
              return { bad, bottom: Math.ceil(document.querySelector('.hdr').getBoundingClientRect().bottom) };
            }, c);
            check(where, `ヘッダーが重ならない：${view}・AIに聞く${dock ? 'を開く' : 'は閉じる'}・変化 ${c || '0'}`, r.bad.length === 0, r.bad);
            if (width < STEP.words && !dock && c === '99+') {
              const h = await headerHitAreas(page);
              check(where, `ヘッダーの押せる範囲は 44px 四方以上で、重ならない：${view}`, h.n >= 4 && h.bad.length === 0, h);
            }
            if (SHOTS && view === 'flow') {
              fs.mkdirSync(path.join(SHOTS, 'header'), { recursive: true });
              await page.screenshot({ path: path.join(SHOTS, 'header', `${width}-${scheme}-${dock ? 'dock' : 'nodock'}-${c === '99+' ? '99plus' : c || '0'}.png`), clip: { x: 0, y: 0, width, height: r.bottom + 8 } });
            }
          }
        }
        await setDock(false);
      }
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

/* ---------- ヘッダーの余裕：ウォッチの数字がいちばん長い「99+」でも、ナビと右側のあいだに、すき間のほか 16px 以上 ---------- */
// 文字のナビが出る幅（920px から）で、ナビの最後のリンクの右端と右側の操作の左端のあいだから、列のすき間（.hdr-in の column-gap）を
// 引いた余裕を測る。重ならないかだけでなく余裕を見るのは、字の幅が機械によって少しちがうため（CI の Chromium は字の位置を整数の px に
// そろえて描く。ナビの字が 13.5px だったときは、そこで1字 14px になり、ナビ全体で約 14px 広かった。いまのナビは 13px なので同じ幅。
// CI と同じ描き方で手元で見るには YUKUE_CHROMIUM_ARGS=--font-render-hinting=full）。
// 数字は、その日のデータにかかわらず「99+」にする：案件のファイルに確かめ用の案件（出来事100件）を1つ足して答え、それだけをウォッチして、
// 前回見た日時を出来事より前にしておく。画面がふだんどおりに変化を数え（100件）、ナビの数字を書く（lib/nav.ts の countLabel。3けたからは「99+」）。
// 数字が「99+」でないとき・思った項目が太字でないときは、測る前提がくずれたとして失敗に数える（黙って別の形で測らない）。
// どの画面も開き、太字の項目を順に変える（「いまここ」の印。事業と支出先は「お金の流れ」と右側のリンク、このサイトについて・マイページは
// 右側のリンクが太字。ホーム・さがすは、右側のさがすが虫めがねのボタン）。
// 幅は、幅の区切り（styles.css の media）ごとに余裕がいちばん小さくなるところ：920・1120・1240・1400・1560px と、ヘッダーの中の幅が止まる
// 1560px より広い 1920px（広い画面で伸びるものがあれば、ここで減る）。ほかの確かめの幅（1000・1024・1100・1180・1440px）も見る
async function room(R) {
  const { browser, data } = R;
  const ROOM = 16;
  const WIDTHS = widths(STEP.words, 1000, 1024, STEP.navLoose - 20, STEP.navLoose, STEP.dock, STEP.field, STEP.pjName, 1440, STEP.names, 1920);
  /** 開く画面と、太字になる項目（ナビのリンクの href、右側のリンクの href） */
  const ROOM_VIEWS = [
    { view: 'home', nav: ['#home'], act: [] },
    { view: 'flow', nav: ['#flow'], act: [] },
    { view: 'updates', nav: ['#updates'], act: [] },
    { view: 'find', nav: ['#find'], act: [] },
    { view: 'watch', nav: ['#watch'], act: [] },
    { view: 'connect', nav: ['#connect'], act: [] },
    { view: 'projects', nav: ['#flow'], act: ['#projects'] },
    { view: 'search', nav: [], act: [] },
    { view: 'about', nav: [], act: ['#about'] },
    { view: 'me', nav: [], act: ['#me'] }
  ];
  const fixture = {
    id: 'm:check-header-room',
    title: '確かめ用の案件（ヘッダーの数字）',
    type: 'system',
    theme: 'other',
    steps: ['検討', '決定'],
    cur: 0,
    events: Array.from({ length: 100 }, (_, i) => ({ date: '2001-01-01', text: `確かめ用の出来事 ${i + 1}` })),
    links: [],
    updateIds: [],
    origin: 'curated',
    updatedAt: '2001-01-01'
  };
  const mattersFile = JSON.stringify({ generatedAt: data.matters ? data.matters.generatedAt : '', items: [...(data.matters ? data.matters.items : []), fixture] });
  const watchState = { matters: [{ id: fixture.id, cur: 0, title: fixture.title }], conds: [], deadlines: [], follow: [], seen: '2000-01-01T00:00:00.000Z' };
  for (const scheme of SCHEMES) {
    const where = `ヘッダーの余裕/${scheme}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: WIDTHS[0], height: 800 }, colorScheme: scheme, locale: 'ja-JP' });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (new URL(url).pathname.endsWith('/data/matters.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: mattersFile });
      return route.continue();
    });
    // ページを開く前に、ウォッチを置く（画面は、読み込むときに読む）
    await context.addInitScript(w => {
      try {
        localStorage.setItem('yukue.watch', JSON.stringify(w));
      } catch {}
    }, watchState);
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    // 案件のファイルは、起動のあとに届く（必須でないファイル）。ナビの数字が出るまで待つ（出なければ、下の「測る前提」で失敗に数える）
    await page
      .waitForFunction(() => {
        const b = document.querySelector('.hdr .nav a[href="#watch"] .nav-n');
        return !!b && !!b.firstChild && b.firstChild.nodeValue === '99+';
      }, null, { timeout: 30000 })
      .catch(() => undefined);
    for (const v of ROOM_VIEWS) {
      await page.evaluate(view => {
        window.location.hash = view;
      }, v.view);
      await page.waitForSelector(`section.view[data-view="${v.view}"]`);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        const h = await page.evaluate(() => {
          const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
          const nav = document.querySelector('.hdr .nav');
          const act = document.querySelector('.hdr .hdr-act');
          const links = [...nav.querySelectorAll('a')];
          const badge = nav.querySelector('a[href="#watch"] .nav-n');
          // 数字の札の、見える文字（読み上げ用の「件の変化」は除く）
          const label = badge ? [...badge.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.nodeValue).join('').trim() : '';
          const parts = [...act.children].filter(shown);
          const left = Math.min(...parts.map(x => x.getBoundingClientRect().left));
          const right = Math.max(...links.map(a => a.getBoundingClientRect().right));
          const gap = parseFloat(getComputedStyle(document.querySelector('.hdr .hdr-in')).columnGap) || 0;
          return {
            navShown: shown(nav),
            label,
            free: Math.round((left - right - gap) * 10) / 10,
            gap,
            navOver: nav.scrollWidth - nav.clientWidth,
            navBold: links.filter(a => a.hasAttribute('aria-current')).map(a => a.getAttribute('href')),
            actBold: parts.filter(x => x.hasAttribute('aria-current')).map(x => x.getAttribute('href'))
          };
        });
        const at = `${where}/${width}/${v.view}`;
        const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
        check(at, 'ヘッダーの余裕：測る前提（文字のナビが出ていて、ウォッチの数字は「99+」、太字はこの画面の項目）', h.navShown && h.label === '99+' && same(h.navBold, v.nav) && same(h.actBold, v.act), h);
        check(at, `ヘッダーの余裕：ナビと右側のあいだに、すき間のほか ${ROOM}px 以上（数字「99+」、ナビは枠からはみ出さない）`, h.free >= ROOM && h.navOver <= 0, h);
      }
      if (SHOTS && v.view === 'watch') {
        fs.mkdirSync(path.join(SHOTS, 'header-room'), { recursive: true });
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          await page.screenshot({ path: path.join(SHOTS, 'header-room', `${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 64 } });
        }
      }
    }
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

/* ---------- キーボード：上へ戻っても、フォーカスした所がヘッダーの下に隠れない（1440px） ---------- */
async function focusTop(R) {
  const { browser } = R;
  const where = 'キーボードとヘッダー';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  for (const view of ['home', 'about']) {
    await page.goto(BASE + '#' + view);
    await page.waitForSelector(`section.view[data-view="${view}"]`);
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
    });
    const under = [];
    let seen = 0;
    const look = async () => {
      const r = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el.closest('.hdr, .tabbar, .dock')) return null;
        const b = el.getBoundingClientRect();
        const hdr = document.querySelector('.hdr').getBoundingClientRect();
        return { what: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 16), top: Math.round(b.top), hdr: Math.round(hdr.bottom), h: Math.round(b.height) };
      });
      if (!r || r.h === 0) return;
      seen++;
      if (r.top < r.hdr - 1) under.push(r);
    };
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press('Tab');
      await look();
    }
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press('Shift+Tab');
      await look();
    }
    check(where, `${view}：上へ戻っても、フォーカスした所がヘッダーの下に隠れない`, seen >= 40 && under.length === 0, { seen, under: under.slice(0, 3) });
  }
  await context.close();
}

/* ---------- 電話の幅：ヘッダーの押せる範囲（ロゴの印・名前を出す・しまう境目のまわり）と、サイトの名前 ---------- */
async function hitAreas(R) {
  const { browser } = R;
  for (const width of widths(320, under(STEP.brandName), STEP.brandName, 375, under(STEP.brandSeal), STEP.brandSeal, under(STEP.roomy), STEP.roomy, 414, 420, under(STEP.tag), STEP.tag, 480)) {
    const where = `ヘッダーの押せる範囲/${width}`;
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP', hasTouch: true });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const view of ['home', 'flow']) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await fontsSettled(page);
      const h = await headerHitAreas(page);
      const over = await page.evaluate(() => {
        const inner = document.querySelector('.hdr-in');
        return { inner: inner.scrollWidth - inner.clientWidth, doc: document.documentElement.scrollWidth - innerWidth };
      });
      check(where, `${view}：44px 四方以上で、重ならず、はみ出さない`, h.n >= 6 && h.bad.length === 0 && over.inner <= 1 && over.doc <= 0, { ...h, over });
      // よく使われるスマホの幅（360px 以上）では、サイトの名前「ゆくえ」を出す（入らない幅では印だけ）
      const brand = await page.evaluate(() => {
        const shown = el => !!el && el.getClientRects().length > 0;
        return { name: shown(document.querySelector('.hdr .brand-name')) ? document.querySelector('.hdr .brand-name').textContent : null, seal: shown(document.querySelector('.hdr .brand-seal')) };
      });
      check(where, `${view}：${width >= STEP.brandName ? 'サイトの名前「ゆくえ」が見える' : 'ロゴの印が見える'}`, width >= STEP.brandName ? brand.name === 'ゆくえ' : brand.seal, brand);
    }
    await context.close();
  }
}

/* ---------- キーボード：進んだ先が、下のタブに隠れない（390px） ---------- */
async function focusTabs(R) {
  const { browser } = R;
  const where = 'キーボードとタブの帯';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  for (const view of ['home', 'find', 'about']) {
    await page.goto(BASE + '#' + view);
    await page.waitForSelector(`section.view[data-view="${view}"]`);
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
    });
    const hidden = [];
    let seen = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el.closest('.hdr, .tabbar, .dock')) return null;
        const b = el.getBoundingClientRect();
        const tab = document.querySelector('.tabbar').getBoundingClientRect();
        return { what: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 16), bottom: Math.round(b.bottom), top: Math.round(b.top), tab: Math.round(tab.top), h: Math.round(b.height) };
      });
      if (!r || r.h === 0) continue;
      seen++;
      if (r.bottom > r.tab + 1) hidden.push(r);
    }
    check(where, `${view}：フォーカスした所が、下のタブの帯に隠れない`, seen >= 10 && hidden.length === 0, { seen, hidden: hidden.slice(0, 3) });
  }
  await context.close();
}

module.exports = { walk, sizes, room, focusTop, hitAreas, focusTabs };
