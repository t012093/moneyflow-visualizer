/*
 * 部分「header」：上のメニュー（ヘッダー）と、電話の幅の下のメニュー、ページの終わりのメニュー。左右のはし、低い窓、横に流れる列。
 */
const fs = require('fs');
const path = require('path');
const { STEP, under, widths, PHONES } = require('../lib/steps.cjs');
const { BASE, SHOTS, SCHEMES, check, fontsSettled } = require('../lib/kit.cjs');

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

/** 上のメニュー：「いまここ」の印、虫めがね、リンクの名前、「本文へ」 */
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

  // 1つの字だけのキーでは、画面を動かさない（声で操作する人・押しまちがえた人が、読んでいる所を失わないように）
  const onBox = () => page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sxQ', null, { timeout: 4000 }).then(() => true, () => false);
  await go('me');
  await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  await page.keyboard.press('/');
  await page.waitForTimeout(300);
  check(where, '「/」のキーだけでは、画面もフォーカスも動かない', (await hashNow()) === '#me' && (await page.evaluate(() => document.activeElement === document.body)) && !(await page.locator('[aria-keyshortcuts]').count()), await hashNow());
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
  check(where, 'ページの終わりに、集めた日時・だれが決めるか・名前が仮であること', /集めたものです。対象かどうかは、担当の窓口が決めます。「ゆくえ」は仮の名前です。$/.test((await page.locator('.foot-p').textContent()).replace(/\s+/g, '')), await page.locator('.foot-p').textContent());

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
    // 読んでいるとちゅうで、メニューのリンクを Tab で進んでも、ページは動かない
    await page.evaluate(() => {
      window.scrollTo({ top: 900, behavior: 'instant' });
      document.querySelector('.hdr a[href="#home"]').focus({ preventScroll: true });
    });
    const ys = [];
    for (let i = 0; i < 6; i++) {
      ys.push(await page.evaluate(() => (document.activeElement.closest('.hdr') ? Math.round(scrollY) : null)));
      await page.keyboard.press('Tab');
    }
    check(where, `${view}：上のメニューの中を Tab で進んでも、ページは動かない`, ys.every(y => y !== null && y === ys[0]) && ys[0] > 300, ys);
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
      // よく使われるスマホの幅（340px 以上）では、サイトの名前「ゆくえ」を出す（入らない幅では印だけ、390px からは両方）
      const brand = await page.evaluate(() => {
        const shown = el => !!el && el.getClientRects().length > 0;
        return { name: shown(document.querySelector('.hdr .brand-name')), mark: shown(document.querySelector('.hdr .brand-mark')), says: document.querySelector('.hdr .brand').getAttribute('aria-label') };
      });
      const want = { name: width >= STEP.brandName, mark: width < STEP.brandName || width >= STEP.brandBoth, says: 'ゆくえ ホーム' };
      check(where, `${view}：${want.name ? (want.mark ? '印とサイトの名前「ゆくえ」が見える' : 'サイトの名前「ゆくえ」が見える') : 'ロゴの印が見える'}`, JSON.stringify(brand) === JSON.stringify(want), brand);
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

/* ---------- 左右のはし：ロゴと本文の左、いちばん右のことばと本文の右が、どの幅でもそろう（右に「AIに聞く」を開いた広い画面も） ---------- */
async function edges(R) {
  const { browser } = R;
  const where = 'ヘッダーの左右のはし';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  await page.goto(BASE + '#about');
  await page.waitForSelector('section.view[data-view="about"]');
  await fontsSettled(page);
  // 本文の右はし（区切りの線の右はし）と、開いた欄の左はしも測る
  const measure = () =>
    page.evaluate(() => {
      const shown = e => e.getClientRects().length > 0;
      const inner = document.querySelector('.hdr-in');
      const cs = getComputedStyle(inner);
      const box = inner.getBoundingClientRect();
      const sec = document.querySelector('#main .k-sec').firstElementChild;
      const main = sec.getBoundingClientRect();
      const m = getComputedStyle(sec);
      const dock = document.querySelector('#shell.dock-open .dock');
      const last = Math.max(...[...document.querySelectorAll('.hdr .nav a, .hdr .hdr-act > *')].filter(shown).map(e => e.getBoundingClientRect().right));
      const r = x => Math.round(x * 10) / 10;
      return { hdr: [r(box.left + parseFloat(cs.paddingLeft)), r(box.right - parseFloat(cs.paddingRight))], page: [r(main.left + parseFloat(m.paddingLeft)), r(main.right - parseFloat(m.paddingRight))], last: r(last), dock: dock ? r(dock.getBoundingClientRect().left) : null };
    });
  const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) <= 1);
  for (const width of widths(320, 390, under(600), 600, 640, under(STEP.words), STEP.words, 768, STEP.full, under(STEP.tall), STEP.tall, 1180, 1440, 1920)) {
    await page.setViewportSize({ width, height: 900 });
    const h = await measure();
    check(`${where}/${width}`, 'ロゴとメニューの列の左右のはしが、本文とそろう', near(h.hdr, h.page), h);
  }
  await page.locator('.hdr .btn-ai').click();
  await page.waitForSelector('#shell.dock-open');
  for (const width of widths(1440, 1600, 1920)) {
    await page.setViewportSize({ width, height: 900 });
    const h = await measure();
    check(`${where}/${width}/AIに聞く`, '右に「AIに聞く」を開いても、左右のはしが本文とそろい、メニューが欄の上へ出ない', h.dock !== null && near(h.hdr, h.page) && h.last <= h.dock, h);
  }
  await context.close();
}

/* ---------- 低い窓（400% に大きくした表示・横にした電話）：上も下も本文といっしょに流れ、窓に残らない ---------- */
async function low(R) {
  const { browser } = R;
  const where = '低い窓';
  console.log(`\n== ${where} ==`);
  for (const [width, height, bars] of [[320, 256, false], [667, 375, false], [844, 390, false], [390, 844, true]]) {
    const at = `${where}/${width}×${height}`;
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP', reducedMotion: 'reduce' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const view of ['find', 'about']) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await fontsSettled(page);
      const top = await page.evaluate(() => Math.round(document.querySelector('.hdr').getBoundingClientRect().top));
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => {
        const y = window.scrollY;
        // 窓の中に見えている、上と下のメニューの高さ
        const seen = ['.hdr', '.tabbar'].map(sel => {
          const el = document.querySelector(sel);
          if (!el || !el.getClientRects().length) return 0;
          const b = el.getBoundingClientRect();
          return Math.max(0, Math.round(Math.min(b.bottom, innerHeight) - Math.max(b.top, 0)));
        });
        return { y, seen, doc: document.documentElement.scrollWidth - innerWidth };
      });
      check(at, bars ? `${view}：ふつうの高さの電話では、上も下も窓に残る` : `${view}：送った先では、上も下のメニューも窓に残らない`, top === 0 && r.y > 300 && r.doc <= 0 && r.seen.every(h => (bars ? h > 40 : h === 0)), r);
      // キーボード：進んだ先の終わりが、窓の外に出たままにならない
      const out = [];
      let n = 0;
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const b = el.getBoundingClientRect();
          const cover = [...document.querySelectorAll('.hdr, .tabbar')].some(m => !m.contains(el) && m.getClientRects().length && /sticky|fixed/.test(getComputedStyle(m).position) && b.top < m.getBoundingClientRect().bottom - 1 && b.bottom > m.getBoundingClientRect().top + 1);
          return { what: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 16), top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), cover };
        });
        if (!f || !f.h) continue;
        n++;
        if (f.cover || f.bottom <= 0 || f.top >= height) out.push(f);
      }
      check(at, `${view}：キーボードで進んだ所が、メニューに隠れず、窓の中にある`, n >= 15 && out.length === 0, { n, out: out.slice(0, 3) });
    }
    // 終わりまで送ると、下のメニューがある（行けなくならない）
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
    const end = await page.evaluate(() => {
      const t = document.querySelector('.tabbar');
      if (!t || !t.getClientRects().length) return null;
      const b = t.getBoundingClientRect();
      const f = document.querySelector('.foot-p').getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), foot: Math.round(f.bottom), win: innerHeight, press: [...t.children].map(x => Math.round(x.getBoundingClientRect().height)) };
    });
    if (width < STEP.words) check(at, 'ページの終わりに、下のメニューがある（どれも高さ44px以上。ページの終わりの文を隠さない）', !!end && end.bottom <= end.win + 1 && end.top >= 0 && end.foot <= end.top + 1 && end.press.every(h => h >= 44), end);
    await context.close();
  }
}

/* ---------- 横に流れる列（帯の中のメニュー・立場の札）：続きのある側がうすくなり、キーボードで移った項目が見える ---------- */
async function rows(R) {
  const { browser } = R;
  for (const [width, hash, sel] of [[320, 'updates', '.k-local'], [390, 'updates', '.k-local'], [320, 'search/' + encodeURIComponent('補助金'), '.k-local'], [390, 'find/all', '.fd-aud']]) {
    const where = `横に流れる列/${width}/${decodeURIComponent(hash)} ${sel}`;
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: 'ja-JP', reducedMotion: 'reduce' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.goto(BASE + '#' + hash);
    const row = page.locator(`#main ${sel}`).first();
    await row.waitFor();
    await fontsSettled(page);
    await page.waitForTimeout(300);
    const state = () =>
      row.evaluate(ul => ({ over: ul.scrollWidth - ul.clientWidth, left: Math.round(ul.scrollLeft), more: ul.dataset.more || '', mask: getComputedStyle(ul).maskImage !== 'none' || getComputedStyle(ul).webkitMaskImage !== 'none' }));
    const want = s => (s.over <= 1 ? '' : s.left <= 1 ? 'end' : s.left >= s.over - 1 ? 'start' : 'both');
    const first = await state();
    check(where, '続きのある側だけを言い、その側がうすくなる（ぜんぶ入るときは、何もしない）', first.more === want(first) && first.mask === (first.over > 1), first);
    if (first.over > 1) {
      await row.evaluate(ul => (ul.scrollLeft = 0));
      await page.waitForTimeout(100);
      const items = await row.locator('a, button').count();
      await row.locator('a, button').first().focus();
      const bad = [];
      for (let i = 0; i < items; i++) {
        if (i) await page.keyboard.press('Tab');
        await page.waitForTimeout(60);
        const f = await row.evaluate(ul => {
          const el = document.activeElement;
          const b = el.getBoundingClientRect();
          const u = ul.getBoundingClientRect();
          return { what: el.textContent, inRow: ul.contains(el), left: Math.round(b.left - Math.max(0, u.left)), right: Math.round(Math.min(innerWidth, u.right) - b.right) };
        });
        if (!f.inRow || f.left < 0 || f.right < 0) bad.push(f);
      }
      check(where, 'キーボードで移った項目は、どれも、はしまで見える所に来る', items > 1 && bad.length === 0, bad);
      const last = await state();
      check(where, '終わりまで送ると、うすいのは左だけ', last.more === want(last), last);
    }
    await context.close();
  }
}

module.exports = { walk, sizes, room, focusTop, hitAreas, focusTabs, edges, low, rows };
