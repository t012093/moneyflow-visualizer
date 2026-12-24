/*
 * 部分「load」：読み込みと、どの画面も（事業1件・支出先1つも）開いて、横にはみ出さないこと。戻る・進む、昔のアドレス・知らないアドレス。
 */
const { BASE, VIEWS, SITE, VIEW_TITLES, check } = require('../lib/kit.cjs');
/** 読み込みと、すべての画面 */
async function walk(v) {
  const { where, scheme, isOverlay, deepViews, go, noOverflow, shot, openDock, closeDock } = v;
  const page = await v.open();
  check(where, 'データはビルドに埋め込まず、あとから読み込む', (await page.content()).includes('<div id="root">'), undefined);
  const tokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return { plane: cs.getPropertyValue('--plane').trim(), bg: getComputedStyle(document.body).backgroundColor };
  });
  check(where, '配色のトークン', tokens.plane === (scheme === 'dark' ? '#0c1018' : '#f2f4f8'), tokens);
  check(where, '背景色', tokens.bg === (scheme === 'dark' ? 'rgb(12, 16, 24)' : 'rgb(242, 244, 248)'), tokens);

  if (isOverlay) await closeDock();
  for (const v of VIEWS) {
    await go(v);
    await noOverflow(v);
    const cur = await page.evaluate(() => [...document.querySelectorAll('.view')].map(s => s.getAttribute('data-view')));
    check(where, `画面は1つだけ出す：${v}`, cur.length === 1 && cur[0] === v, cur);
    check(where, `ページの題：${v}`, (await page.title()) === VIEW_TITLES[v], await page.title());
    check(where, `事業と支出先へのリンクは、どの画面にもある：${v}`, await page.locator('.hdr a.hdr-pj[href="#projects"]').isVisible(), undefined);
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

module.exports = { walk, walkBack };
