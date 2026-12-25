/*
 * 必須でないファイルが、おくれて届く・答えない・失敗するとき。watch.late・watch.lateStand・watch.hold・home.failed・home.hold・about.late・
 * chat.late と、受付中の補助金のファイルが無い find.failed・about.failed が使う。
 *
 * 画面は必須のファイルで出し、あとから届いたものを入れる。届くまでは「読み込んでいます」、読めなければ「読み込めませんでした」と
 * 「もう一度読み込む」（そのファイルだけを読み直す）。届いても、打った文字・フォーカス・見ている所は動かさない。
 * 案件のファイルが届くまで・読めないあいだは、追っている案件を「いまのデータには見当たりません」とは言わない
 */
const path = require('path');
const { BASE, SHOTS, check } = require('../../lib/kit.cjs');
/** 追う案件：手で書いた案件（m:）の、はじめの1件。無ければ undefined か null */
const lateMatterOf = data => (data.matters ? data.matters.items.find(m => m.id.startsWith('m:') && m.title) : null);
/** その案件だけをウォッチした、保存の中身 */
const lateWatch = m => JSON.stringify({ matters: [{ id: m.id, cur: 0, title: m.title }], conds: [], deadlines: [], follow: [], seen: '2026-01-01T00:00:00.000Z' });

/** 受付中の補助金のファイル（必須ではない）が無い（404）ときに、その画面を開く。読めなかったと分かるまで待つ（ファイルは、画面のあとに届く） */
async function openNoGrants(R, view) {
  const { browser } = R;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (url.includes('/data/programs/jgrants.json')) return route.fulfill({ status: 404, body: '' });
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(BASE + '#' + view);
  await page.waitForSelector(`section.view[data-view="${view}"]`);
  await page.waitForLoadState('networkidle');
  return { context, page };
}

/**
 * 案件・動きのまとめ・受付中の補助金のファイルが、止まったまま（mode が waiting）か、503 で失敗する（failed）ときの、新しい文脈とページ（まだ
 * 何も開いていない）。lateMatter があれば、それだけをウォッチしてある。land() で、止めていたファイルを届ける（failed なら、このあとの読み直しから、
 * ふつうに届ける）
 */
async function openLate(R, mode, lateMatter) {
  const { browser } = R;
  const LATE_FILES = /\/data\/(matters|briefing)\.json|\/data\/programs\/jgrants\.json/;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  if (lateMatter) {
    await context.addInitScript(w => {
      if (!sessionStorage.getItem('yk-seeded')) {
        localStorage.setItem('yukue.watch', w);
        sessionStorage.setItem('yk-seeded', '1');
      }
    }, lateWatch(lateMatter));
  }
  // waiting：止めておき、あとで届ける／failed：503 で答え、読み直しからはふつうに届ける
  let release;
  const gate = new Promise(r => (release = r));
  let fail = mode === 'failed';
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (LATE_FILES.test(url)) {
      if (mode === 'waiting') {
        await gate;
        return route.continue().catch(() => undefined);
      }
      if (fail) return route.fulfill({ status: 503, body: 'busy' });
    }
    return route.continue().catch(() => undefined);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  const land = () => {
    if (mode === 'waiting') release();
    else fail = false;
  };
  return { context, page, errors, land };
}

// おくれて届いたファイルで、読んでいる所が動かない。上の帯・下のタブのリンクやさがす欄を押したあと（フォーカスはそこに残る）、
// ホイールで下へ読み進めていても、届いたときに、読んでいる所を動かさない（フォーカスの残った所ではなく、読む位置を目印にする：App.tsx の holdPlace）
// 見る所（places）は、画面の部分がそれぞれ渡す（watch.hold・home.hold）：name、late（おくれるファイル：matters か all）、
// sel（読んでいる所）、off（読み進めたあとの、画面の上からの高さ）、prepare（読み進める前にすること）
async function holdReading(R, places) {
  const { browser, data } = R;
  const lateMatter = lateMatterOf(data);
  const where = 'データが届かない';
  const LATE = { matters: /\/data\/matters\.json/, all: /\/data\/(matters|calendar|briefing)\.json|\/data\/programs\/jgrants\.json/ };
  const holdWatch = lateMatter ? lateWatch(lateMatter) : null;
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    for (const c of places) {
      // 書体は、この確かめが自分で止める（.woff2 を止める）。共通の準備（scripts/lib/faces.cjs）は何もしない
      const context = await browser.newContext({ viewport: size, faces: 'first-visit' });
      if (holdWatch) {
        await context.addInitScript(w => {
          if (!sessionStorage.getItem('yk-seeded')) {
            localStorage.setItem('yukue.watch', w);
            sessionStorage.setItem('yk-seeded', '1');
          }
        }, holdWatch);
      }
      // おくれるファイルは、読み進めるまで止めておき、それから届ける（届く時刻を、機械の速さに左右させない）。
      // 書体は、データが落ち着いてから読むので、届いた直後に入れかわって行の高さが変わる。ここでは書体を止めて、届いたファイルだけを見る
      let release;
      const gate = new Promise(r => (release = r));
      let waiting = 0;
      let landed = 0;
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE) || /\.woff2(\?|$)/.test(url)) return route.abort();
        if (LATE[c.late].test(url)) {
          waiting++;
          await gate;
          await route.continue().catch(() => undefined);
          landed++;
          return undefined;
        }
        return route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      await c.prepare(page);
      const focus0 = await page.evaluate(() => (document.activeElement && document.activeElement !== document.body ? document.activeElement.tagName : 'BODY'));
      const top = await page.locator(c.sel).evaluate(el => el.getBoundingClientRect().top);
      await page.mouse.move(Math.round(size.width / 2), 400);
      await page.mouse.wheel(0, Math.max(0, top - c.off));
      await page.waitForTimeout(400);
      const before = await page.locator(c.sel).evaluate(el => el.getBoundingClientRect().top);
      release();
      for (let i = 0; i < 100 && landed < waiting; i++) await page.waitForTimeout(50);
      await page.waitForTimeout(900);
      const after = await page.locator(c.sel).evaluate(el => el.getBoundingClientRect().top);
      check(
        where,
        `${c.name}：届いても、読んでいる所は動かない（${size.width}px。フォーカスは${focus0}に残ったまま）`,
        landed > 0 && landed === waiting && Math.abs(after - before) <= 6,
        { before: Math.round(before), after: Math.round(after), landed, waiting }
      );
      await context.close();
    }
  }
}

// ページのいちばん上で、題と件数を見ているあいだ（ウォッチを開いたまま、スクロールしていない）は、届いても、ページを動かさない。
// 広い画面のホームで、右の段（締切と予定）を読んでいるときに、左の段（動きのまとめ）だけが伸びても、右の段を動かさない
// 見る所（places）は、画面の部分がそれぞれ渡す（watch.hold・home.hold）：name、late（おくれるファイル）、sizes、sel（見ている見出し）、
// y（はじめから動かしてある高さ）、prepare（見る形にすること）。view は、スクリーンショットの名前に使う
async function holdStill(R, view, places) {
  const { browser, data } = R;
  const where = 'データが届かない';
  const lateMatter = lateMatterOf(data);
  const holdWatch = lateMatter ? lateWatch(lateMatter) : null;
  for (const c of places) {
    for (const size of c.sizes) {
      // 書体は、この確かめが自分で止める（.woff2 を止める）。共通の準備（scripts/lib/faces.cjs）は何もしない
      const context = await browser.newContext({ viewport: size, faces: 'first-visit' });
      if (holdWatch) {
        await context.addInitScript(w => {
          if (!sessionStorage.getItem('yk-seeded')) {
            localStorage.setItem('yukue.watch', w);
            sessionStorage.setItem('yk-seeded', '1');
          }
        }, holdWatch);
      }
      let release;
      const gate = new Promise(r => (release = r));
      let waiting = 0;
      let landed = 0;
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE) || /\.woff2(\?|$)/.test(url)) return route.abort();
        if (c.late.test(url)) {
          waiting++;
          await gate;
          await route.continue().catch(() => undefined);
          landed++;
          return undefined;
        }
        return route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      await c.prepare(page);
      const at = () => page.evaluate(sel => ({ y: Math.round(window.scrollY), top: Math.round(document.querySelector(sel).getBoundingClientRect().top) }), c.sel);
      const before = await at();
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-hold-still-${view}-${places.indexOf(c)}-${size.width}-before.png`) });
      release();
      for (let i = 0; i < 100 && landed < waiting; i++) await page.waitForTimeout(50);
      await page.waitForTimeout(900);
      const after = await at();
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-hold-still-${view}-${places.indexOf(c)}-${size.width}-after.png`) });
      const top = c.sel === '#v-watch h1';
      const y0 = c.y ?? 0;
      check(
        where,
        `${c.name}：届いても、${top ? 'ページは動かない（題と件数が見えたまま）' : '読んでいる見出しは動かない'}（${size.width}px）`,
        landed > 0 && landed === waiting && (top ? before.y === y0 && after.y === y0 && Math.abs(after.top - before.top) <= 1 : Math.abs(after.top - before.top) <= 6),
        { before, after, landed, waiting }
      );
      await context.close();
    }
  }
}

module.exports = { lateMatterOf, lateWatch, openNoGrants, openLate, holdReading, holdStill };
