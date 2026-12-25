/*
 * 部分「header」：上のメニュー（ヘッダー）と、電話の幅の下のメニュー、ページの終わりのメニュー。
 */
const fs = require('fs');
const path = require('path');
const { STEP, under, widths, PHONES } = require('../lib/steps.cjs');
const { BASE, SHOTS, SITE_NAME, SITE_TAG, SCHEMES, check, fontsSettled } = require('../lib/kit.cjs');

/**
 * ヘッダーの押せるところ（ロゴと右側のリンク）の四角。ことばのメニューがない幅（680px 未満）では、どれも 44px 四方以上で、隣どうしが重ならないこと
 */
async function headerHitAreas(page) {
  return page.evaluate(() => {
    const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const areas = [...document.querySelectorAll('.hdr .brand, .hdr .hdr-act > a, .hdr .hdr-act > button')].filter(vis).map(el => {
      const r = el.getBoundingClientRect();
      return { name: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 14), l: r.left, r: r.right, t: r.top, b: r.bottom };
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

/** 上のメニュー：「いまここ」の印、虫めがねと「/」のキー、リンクの名前、「本文へ」 */
async function walk(v) {
  const { where, size, deepViews, go, count, hashNow } = v;
  const page = await v.open();
  const wide = size.width >= STEP.words;
  // 「いまここ」の印：その画面は page、その下の画面にいるときは親にも true（申請の準備はマイページの下、事業と支出先はお金の流れの下）
  const marks = () =>
    page.evaluate(() => {
      const at = sel => {
        const el = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length > 0);
        return el ? el.getAttribute('aria-current') : 'none';
      };
      return { flow: at('.hdr .nav a[href="#flow"], .tabbar a[href="#flow"]'), find: at('.hdr .nav a[href="#find"], .tabbar a[href="#find"]'), me: at('.hdr a[href="#me"]'), foot: at('.foot-go a[href="#projects"]') };
    });
  const markCases = [
    ['flow', { flow: 'page', foot: null }],
    ['projects', { flow: 'true', foot: 'page' }],
    ['search', { flow: null, find: null, me: null, foot: null }],
    ['apply', { me: 'true', find: null, flow: null }],
    ['me', { me: 'page' }]
  ];
  if (deepViews.length) markCases.push([`${deepViews[0].view}/${deepViews[0].id}`, { flow: 'true', foot: 'true' }]);
  for (const [h, want] of markCases) {
    await page.evaluate(x => {
      window.location.hash = x;
    }, h);
    await page.waitForSelector(`section.view[data-view="${h.split('/')[0]}"]`);
    const got = await marks();
    check(where, `「いまここ」の印：#${h}`, Object.keys(want).every(k => got[k] === want[k]), got);
  }

  // 「/」のキー：さがす画面はその画面の欄へ。ほかの画面は、さがす画面を開いて欄へ
  const onBox = () => page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sxQ', null, { timeout: 4000 }).then(() => true, () => false);
  const slash = async () => {
    await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
    await page.keyboard.press('/');
    return onBox();
  };
  for (const from of ['home', 'flow', 'search']) {
    await go(from);
    if (from === 'flow') await page.waitForFunction(() => location.hash.startsWith('#flow'));
    const there = await slash();
    check(where, `「/」：${from === 'search' ? 'さがす画面では、その画面の欄へ' : `${from} からは、さがす画面を開いて欄へ`}（欄に「/」は打たない）`, there && (await hashNow()) === '#search' && (await page.inputValue('#sxQ')) === '', [await hashNow()]);
  }
  // 虫めがね：さがす画面を開くリンク。さがす画面では、その欄へ移るボタン
  await go('updates');
  const mag = page.locator('.hdr .hdr-mag');
  check(where, '虫めがねは、どの幅でも1つ。名前は「さがす」', (await mag.count()) === 1 && (await mag.isVisible()) && (await mag.getAttribute('aria-label')) === 'さがす' && (await mag.getAttribute('href')) === '#search', undefined);
  await mag.click();
  await page.waitForSelector('section.view[data-view="search"]');
  check(where, '虫めがねから、さがす画面へ（すぐ打てる）', (await hashNow()) === '#search' && (await onBox()), await hashNow());
  await page.evaluate(() => document.activeElement.blur());
  const inSearch = await page.locator('.hdr .hdr-mag').evaluate(b => ({ tag: b.tagName, label: b.getAttribute('aria-label') }));
  await page.locator('.hdr .hdr-mag').click();
  check(where, 'さがす画面の虫めがねは、その画面の欄へ移るボタン', inSearch.tag === 'BUTTON' && !!inSearch.label && (await onBox()), inSearch);

  // メニューのことば：900px から全部、それより狭いと短く。読み上げの名前は、いつも全部
  await go('about');
  const NAMES = ['お金の流れ', '政策の動き', '制度をさがす', 'ウォッチ', 'マイページ'];
  const nav = await page.locator('.hdr .nav a').evaluateAll(as => as.map(a => ({ name: a.textContent, shown: a.getClientRects().length > 0, long: [...a.querySelectorAll('.nav-long')].some(s => s.getBoundingClientRect().width > 2) })));
  if (wide)
    check(where, `上のメニューは5つ。名前は${size.width >= STEP.full ? '全部見える' : '短く見せて、読み上げは全部'}`, JSON.stringify(nav.map(a => a.name)) === JSON.stringify(NAMES) && nav.every(a => a.shown) && nav.slice(0, 3).every(a => a.long === size.width >= STEP.full), nav);
  else {
    const act = await page.locator('.hdr .hdr-act a.hdr-watch:visible').evaluateAll(as => as.map(a => a.textContent));
    const tabs = await page.locator('.tabbar a, .tabbar button').evaluateAll(as => as.map(a => a.textContent));
    check(where, '電話の幅では、上にウォッチとマイページ、下にホーム・流れ・動き・制度・AIに聞く', nav.every(a => !a.shown) && JSON.stringify(act) === JSON.stringify(['ウォッチ', 'マイページ']) && JSON.stringify(tabs) === JSON.stringify(['ホーム', '流れ', '動き', '制度', 'AIに聞く']), { act, tabs });
  }
  const foot = await page.locator('.foot-go a').evaluateAll(as => as.map(a => `${a.textContent} ${a.getAttribute('href')}`));
  check(where, 'ページの終わりのメニューに、上に無い画面がそろっている', JSON.stringify(foot) === JSON.stringify(['事業と支出先 #projects', 'さがす #search', 'AIとつなぐ #connect', 'このサイトについて #about']), foot);
  check(where, 'ページの終わりに、集めた日時・だれが決めるか・名前が仮であること', (await page.locator('.foot-p').textContent()).replace(/\s+/g, '').endsWith(`集めたものです。対象かどうかは、担当の窓口が決めます。${SITE_TAG ? `「${SITE_NAME}」は仮の名前です。` : ''}`), await page.locator('.foot-p').textContent());

  // 「本文へ」：Tab で最初に止まる。押すと、画面の見出しへフォーカスを移し、アドレスは変えない
  await go('connect');
  await page.evaluate(() => {
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
    window.getSelection().removeAllRanges();
  });
  await page.locator('.skip').focus();
  const skip = await page.evaluate(() => {
    const a = document.activeElement;
    const r = a.getBoundingClientRect();
    return { text: a.textContent.trim(), first: [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex="0"]')].filter(e => e.getClientRects().length > 0)[0] === a, w: Math.round(r.width), h: Math.round(r.height), inView: r.left >= 0 && r.top >= 0 };
  });
  check(where, '「本文へ」は、いちばん最初に止まるリンクで、フォーカスすると見える', skip.text === '本文へ' && skip.first && skip.w > 40 && skip.h >= 30 && skip.inView, skip);
  await page.keyboard.press('Enter');
  const after = await page.evaluate(() => ({ tag: document.activeElement.tagName, inMain: !!document.activeElement.closest('#main'), hash: location.hash }));
  check(where, '「本文へ」を押すと、画面の見出しへ（アドレスは変えない）', after.tag === 'H1' && after.inMain && after.hash === '#connect', after);
  check(where, '「本文へ」は、フォーカスが外れると見えない', (await page.locator('.skip').evaluate(a => a.getBoundingClientRect().width)) <= 1.5, undefined);
  check(where, 'ヘッダーに、さがす欄は置かない（どの画面でも虫めがね1つ）', (await count('.hdr input')) === 0, undefined);
}

/* ---------- いろいろな幅で重ならない（「AIに聞く」の開け閉め、変化の数 0・9・99+） ---------- */
async function sizes(R) {
  const { browser } = R;
  for (const width of widths(...PHONES, under(STEP.words), STEP.words, under(STEP.full), STEP.full, under(STEP.tall), STEP.tall, under(STEP.dock), STEP.dock, STEP.loose, 1440, 1920)) {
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
      for (const view of ['flow', 'about']) {
        await page.goto(BASE + '#' + view);
        await page.waitForSelector(`section.view[data-view="${view}"]`);
        await fontsSettled(page);
        for (const dock of [false, true]) {
          await setDock(dock);
          if (width >= STEP.words) check(where, `「AIに聞く」の開け閉めを伝える：${view}`, (await page.locator('.hdr .btn-ai').getAttribute('aria-expanded')) === String(dock), undefined);
          for (const c of ['', '9', '99+']) {
            // 変化の数（上のメニューの「ウォッチ」の右）。数を作って、いちばん長い形まで測る
            const r = await page.evaluate(c => {
              document.querySelectorAll('.nav-n.fake').forEach(e => e.remove());
              if (c)
                for (const a of document.querySelectorAll('.hdr a[href="#watch"]')) {
                  if (a.querySelector('.nav-n')) continue;
                  const s = document.createElement('span');
                  s.className = 'nav-n fake';
                  s.textContent = c;
                  a.append(s);
                }
              const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
              const box = el => el.getBoundingClientRect();
              const label = el => (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 12);
              const parts = [...document.querySelectorAll('.hdr .brand, .hdr .nav a, .hdr .hdr-act > *')].filter(vis);
              const bad = [];
              for (let i = 0; i < parts.length; i++) {
                const a = box(parts[i]);
                if (a.left < -0.5 || a.right > innerWidth + 0.5) bad.push(`はみ出し：${label(parts[i])}（${Math.round(a.left)}〜${Math.round(a.right)}）`);
                if (a.height > 52) bad.push(`2行：${label(parts[i])}（${Math.round(a.height)}px）`);
                for (let j = i + 1; j < parts.length; j++) {
                  const b = box(parts[j]);
                  if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom) bad.push(`重なり：${label(parts[i])}／${label(parts[j])}`);
                }
              }
              const inner = document.querySelector('.hdr-in');
              if (inner.scrollWidth > inner.clientWidth + 1) bad.push(`ヘッダーの中が横にあふれる ${inner.scrollWidth}>${inner.clientWidth}`);
              if (document.documentElement.scrollWidth > innerWidth) bad.push(`ページが横にはみ出す ${document.documentElement.scrollWidth}`);
              const hdr = document.querySelector('.hdr').getBoundingClientRect();
              return { bad, h: Math.round(hdr.height), bottom: Math.ceil(hdr.bottom) };
            }, c);
            check(where, `ヘッダーが重ならない：${view}・AIに聞く${dock ? 'を開く' : 'は閉じる'}・変化 ${c || '0'}`, r.bad.length === 0, r.bad);
            if (c === '' && !dock) check(where, `ヘッダーの高さは${width >= STEP.tall ? '72' : '52'}px：${view}`, r.h === (width >= STEP.tall ? 72 : 52), r.h);
            if (width < STEP.words && !dock && c === '99+') {
              const h = await headerHitAreas(page);
              check(where, `ヘッダーの押せる範囲は 44px 四方以上で、重ならない：${view}`, h.n === 4 && h.bad.length === 0, h);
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

/* ---------- ヘッダーの余裕：ウォッチの数字がいちばん長い「99+」でも、サイトの名前とメニューのあいだに、すき間のほか 16px 以上 ---------- */
// 字の幅は機械によって少しちがう（CI の Chromium は字の位置を整数の px にそろえて描く。手元で同じ描き方で見るには
// YUKUE_CHROMIUM_ARGS=--font-render-hinting=full）ので、重ならないかだけでなく、余りを測る。
// 数字は、その日のデータにかかわらず「99+」にする：案件のファイルに確かめ用の案件（出来事100件）を1つ足して答え、それだけをウォッチして、
// 前回見た日時を出来事より前にしておく。画面がふだんどおりに変化を数え（100件）、数字を書く（lib/nav.ts の countLabel。3けたからは「99+」）。
// 数字が「99+」でないときは、測る前提がくずれたとして失敗に数える（黙って別の形で測らない）
async function room(R) {
  const { browser, data } = R;
  const ROOM = 16;
  // 形の変わるところ（それぞれの形の、いちばん狭い幅）と、そのあいだ
  const WIDTHS = widths(320, STEP.brandName, STEP.brandBoth, STEP.words, 768, STEP.full, 960, STEP.tall, 1100, STEP.dock, STEP.loose, 1440, 1920);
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 800 }, colorScheme: scheme, locale: 'ja-JP' });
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
    await page.goto(BASE + '#about');
    await page.waitForSelector('section.view[data-view="about"]');
    // 案件のファイルは、起動のあとに届く（必須でないファイル）。数字が出るまで待つ（出なければ、下の「測る前提」で失敗に数える）
    await page
      .waitForFunction(() => {
        const b = document.querySelector('.hdr .nav a[href="#watch"] .nav-n');
        return !!b && !!b.firstChild && b.firstChild.nodeValue === '99+';
      }, null, { timeout: 30000 })
      .catch(() => undefined);
    await fontsSettled(page);
    for (const view of ['about', 'watch', 'me']) {
      await page.evaluate(v => {
        window.location.hash = v;
      }, view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        const h = await page.evaluate(() => {
          const shown = el => !!el && el.getClientRects().length > 0;
          const brand = document.querySelector('.hdr .brand');
          const nav = document.querySelector('.hdr .nav');
          const act = document.querySelector('.hdr .hdr-act');
          const badge = [...document.querySelectorAll('.hdr a[href="#watch"] .nav-n')].find(shown);
          // 数字の、見える文字（読み上げ用の「件の変化」は除く）
          const label = badge ? [...badge.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.nodeValue).join('').trim() : '';
          const ends = [...brand.children].filter(shown).map(e => e.getBoundingClientRect().right);
          const next = [...(shown(nav) ? nav : act).children].filter(shown).map(e => e.getBoundingClientRect().left);
          const gap = parseFloat(getComputedStyle(document.querySelector('.hdr .hdr-in')).columnGap) || 0;
          // リンクの箱で測る（押せる所を広げた分は、枠の外へ少し出ていてよい）
          const right = els => Math.max(...[...els].filter(shown).map(e => e.getBoundingClientRect().right), 0);
          return { words: shown(nav), label, free: Math.round((Math.min(...next) - Math.max(...ends) - gap) * 10) / 10, gap, over: Math.round((right(nav.children) - nav.getBoundingClientRect().right) * 10) / 10, doc: document.documentElement.scrollWidth - innerWidth };
        });
        const at = `${where}/${width}/${view}`;
        check(at, 'ヘッダーの余裕：測る前提（ウォッチの数字は「99+」。ことばのメニューは680pxから）', h.label === '99+' && h.words === width >= STEP.words, h);
        // 電話の幅（ことばのメニューが無い）では、すき間があればよい。ことばのメニューが出る幅では、字の幅のちがいの分の余りを残す
        check(at, `ヘッダーの余裕：サイトの名前と、その右のあいだに、すき間のほか ${width >= STEP.words ? ROOM : 0}px 以上（枠からはみ出さない）`, h.free >= (width >= STEP.words ? ROOM : 0) && h.over <= 0 && h.doc <= 0, h);
      }
      if (SHOTS && view === 'watch') {
        fs.mkdirSync(path.join(SHOTS, 'header-room'), { recursive: true });
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          await page.screenshot({ path: path.join(SHOTS, 'header-room', `${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 80 } });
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
    check(where, `${view}：上へ戻っても、フォーカスした所がヘッダーの下に隠れない`, seen >= 30 && under.length === 0, { seen, under: under.slice(0, 3) });
  }
  await context.close();
}

/* ---------- 電話の幅：ヘッダーの押せる範囲（ロゴの印・名前を出す・しまう境目のまわり）と、サイトの名前 ---------- */
async function hitAreas(R) {
  const { browser } = R;
  for (const width of widths(320, under(STEP.brandName), STEP.brandName, 375, under(STEP.brandBoth), STEP.brandBoth, 414, 480, under(STEP.words))) {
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
      check(where, `${view}：44px 四方以上で、重ならず、はみ出さない`, h.n === 4 && h.bad.length === 0 && over.inner <= 1 && over.doc <= 0, { ...h, over });
      // よく使われるスマホの幅（340px 以上）では、サイトの名前を出す（入らない幅では印だけ、390px からは両方）
      const brand = await page.evaluate(() => {
        const shown = el => !!el && el.getClientRects().length > 0;
        return { name: shown(document.querySelector('.hdr .brand-name')), mark: shown(document.querySelector('.hdr .brand-mark')), says: document.querySelector('.hdr .brand').getAttribute('aria-label') };
      });
      const want = { name: width >= STEP.brandName, mark: width < STEP.brandName || width >= STEP.brandBoth, says: `${SITE_NAME} ホーム` };
      check(where, `${view}：${want.name ? (want.mark ? '印とサイトの名前が見える' : 'サイトの名前が見える') : 'ロゴの印が見える'}`, JSON.stringify(brand) === JSON.stringify(want), brand);
    }
    await context.close();
  }
}

/* ---------- キーボード：進んだ先が、下のメニューに隠れない（390px） ---------- */
async function focusTabs(R) {
  const { browser } = R;
  const where = 'キーボードと下のメニュー';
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
    check(where, `${view}：フォーカスした所が、下のメニューに隠れない`, seen >= 10 && hidden.length === 0, { seen, hidden: hidden.slice(0, 3) });
  }
  await context.close();
}

/* ---------- キーボード：上のメニュー・下のメニュー・横に並べて開いた「AIに聞く」にフォーカスが来ても、読んでいたページは動かない（どれも、いつも見えているので） ---------- */
async function bars(R) {
  const { browser } = R;
  // 「AIに聞く」は、横に並ぶ幅（1180px から）で開いて見る。かぶさって開くときは、うしろのページに触れない（chat.inPlace）
  for (const [width, height, unsaved] of [[320, 568, false], [390, 844, false], [1000, 800, false], [1440, 900, false], [1440, 900, true]]) {
    const beside = width >= STEP.dock;
    const where = `貼りついたメニューとフォーカス/${width}${beside ? '/「AIに聞く」を開いて' : ''}${unsaved ? '/保存できないとき' : ''}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    // 保存できないときは、左下に「保存できていません」の印が出て、ページの下にその分のあき（scroll-padding-bottom）が付く
    if (unsaved)
      await context.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
      });
    const page = await context.newPage();
    if (unsaved) {
      await page.goto(BASE + '#me');
      await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
      await page.waitForSelector('.keep');
      await page.evaluate(() => {
        window.location.hash = 'home';
      });
    } else await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    await fontsSettled(page);
    await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 350);
    // 画面を移ったときは、ページが止まると、画面がフォーカスを本文の始まりへ移す（App.tsx の useViewArrival）。それが済んでから始める
    if (unsaved) await page.waitForFunction(() => !!document.activeElement && !!document.activeElement.closest('section.view[data-view="home"]'));
    if (beside) {
      await page.click('.hdr .btn-ai');
      await page.waitForSelector('#shell.dock-open');
      await page.waitForFunction(() => document.activeElement && document.activeElement.matches('.dock textarea'));
    }
    // 1つずつフォーカスを置く。動くなら、置いたその場で動く（なめらかには動かない）ので、待たずに測る。
    // はじめから全部は見えていないもの（ページの終わりで、横の欄の上の端が上のメニューの下に入ったときの「閉じる」など）は、数えない
    const got = await page.evaluate(() => {
      const moved = [];
      const seen = { hdr: 0, tabbar: 0, dock: 0 };
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const hdr = document.querySelector('.hdr');
      for (const bar of Object.keys(seen))
        for (const el of document.querySelectorAll(`.${bar} :is(a[href], button:not([disabled]), input, textarea, summary)`)) {
          for (const y of [260, Math.round(end / 2), end]) {
            if (document.activeElement) document.activeElement.blur();
            window.scrollTo(0, y);
            const r = el.getBoundingClientRect();
            const top = bar === 'dock' ? hdr.getBoundingClientRect().bottom : 0;
            if (!r.width || r.top < top || r.bottom > window.innerHeight) continue;
            const from = window.scrollY;
            el.focus();
            if (document.activeElement !== el) continue;
            seen[bar]++;
            if (Math.abs(window.scrollY - from) > 0.5) moved.push({ bar, what: (el.getAttribute('aria-label') || el.textContent || el.id).trim().slice(0, 16), from, by: window.scrollY - from });
          }
        }
      return { seen, moved, open: !!document.querySelector('#shell.dock-open') };
    });
    const enough = got.seen.hdr >= 9 && (width >= STEP.words || got.seen.tabbar >= 9) && (!beside || (got.open && got.seen.dock >= 9));
    check(where, '見えているメニューの中のどれにフォーカスを置いても、ページは動かない', enough && got.moved.length === 0, { seen: got.seen, count: got.moved.length, moved: got.moved.slice(0, 3) });

    // Tab と Shift+Tab で：上のメニューのいちばん後ろから前へ、前から後ろへ。メニューの中にいるあいだ、ページは動かない。
    // メニューを出て本文に入ったら、その所は、上のメニューの下に隠れない
    const now = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        const r = a.getBoundingClientRect();
        return { bar: !!a.closest('.hdr'), main: !!a.closest('#main'), what: (a.getAttribute('aria-label') || a.textContent || a.id).trim().slice(0, 16), y: window.scrollY, top: Math.round(r.top), hdr: Math.round(document.querySelector('.hdr').getBoundingClientRect().bottom) };
      });
    const start = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.hdr :is(a[href], button:not([disabled]), input)')].filter(e => e.getClientRects().length > 0);
      window.scrollTo(0, 300);
      all[all.length - 1].focus({ preventScroll: true });
      return window.scrollY;
    });
    const off = [];
    let back = 0;
    for (; back < 40; back++) {
      await page.keyboard.press('Shift+Tab');
      const n = await now();
      if (!n.bar) break;
      if (Math.abs(n.y - start) > 0.5) off.push({ key: 'Shift+Tab', ...n });
      // いちばん前（「本文へ」）まで来たら、そこから先はブラウザーの外
      if (await page.evaluate(() => document.activeElement === [...document.querySelectorAll('.hdr :is(a[href], button, input)')].find(e => e.getClientRects().length > 0))) break;
    }
    let forth = 0;
    let into = null;
    for (; forth < 60; forth++) {
      await page.keyboard.press('Tab');
      const n = await now();
      if (!n.bar) {
        into = n;
        break;
      }
      if (Math.abs(n.y - start) > 0.5) off.push({ key: 'Tab', ...n });
    }
    check(where, 'Tab と Shift+Tab で上のメニューの中を行き来しても、ページは動かない', back >= 2 && forth >= 2 && off.length === 0, { back, forth, count: off.length, off: off.slice(0, 2) });
    check(where, '上のメニューから本文に入ると、フォーカスした所は、上のメニューの下に隠れない', !!into && into.main && into.top >= into.hdr - 1, into);
    // 本文のものは、下から上へ順に置いても、上のメニューの下に隠れない（メニューの中だけの決まりが、本文にまで効いていない）
    const inMain = await page.evaluate(() => {
      const hdr = document.querySelector('.hdr').getBoundingClientRect().bottom;
      const all = [...document.querySelectorAll('#main :is(a[href], button:not([disabled]), summary)')].filter(e => !e.closest('.dock') && e.getClientRects().length > 0);
      window.scrollTo(0, document.documentElement.scrollHeight);
      const under = [];
      for (const el of all.reverse()) {
        el.focus();
        const r = el.getBoundingClientRect();
        if (document.activeElement === el && r.top < hdr - 1) under.push({ what: (el.textContent || '').trim().slice(0, 16), top: Math.round(r.top), hdr: Math.round(hdr) });
      }
      return { n: all.length, under };
    });
    check(where, '本文のものは、下から順にフォーカスを置いても、上のメニューの下に隠れない', inMain.n >= 10 && inMain.under.length === 0, { n: inMain.n, count: inMain.under.length, under: inMain.under.slice(0, 3) });
    await context.close();
  }
}

module.exports = { walk, sizes, room, focusTop, bars, hitAreas, focusTabs };
