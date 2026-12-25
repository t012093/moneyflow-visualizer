/*
 * 部分「states」：スクリプトやデータが届かない・読めないとき、画面が壊れたとき、知らない画面の名前のアドレス。
 * （1つの画面だけの「読めないとき」は、その画面の部分にある：home.failed・find.failed・about.failed・watch.late など）
 */
const fs = require('fs');
const path = require('path');
const { STEP } = require('../lib/steps.cjs');
const { BASE, SHOTS, SITE, SITE_NAME, SIZES, JARGON, check } = require('../lib/kit.cjs');
const { riverOf } = require('./shared/flow.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
const { pagesOf, openAs, toPage, arrived } = require('./shared/pages.cjs');
/** お金の流れが、データの使いみちをみな出しているか（空の画面や、途中で止まった画面でない） */
const flowWhole = async (page, data) => {
  const uses = (await riverOf(page)).use.map(u => u.href);
  return uses.length > 0 && data.budget.use.every(u => uses.includes(`#flow/${u.id}`));
};
/* ---------- 画面が壊れたとき：本文の場所に知らせを出し、ナビはそのまま使える ---------- */
async function crash(R) {
  const { browser, data } = R;
  const where = '画面が壊れたとき';
  console.log(`\n== ${where} ==`);
  for (const size of SIZES) {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    // ホームの画面（id が v-home の section）を作るところで、問題を起こす
    await context.addInitScript(() => {
      const set = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        if (name === 'id' && value === 'v-home') throw new Error('確かめるために、ホームの画面を作るところで起こした問題');
        return set.call(this, name, value);
      };
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('#v-failed');
    const box = page.locator('#v-failed .state');
    check(where, `${size.name}：「この画面を表示できませんでした」と、読み込み直すボタン`, (await box.getAttribute('role')) === 'alert' && (await box.locator('h1').innerText()) === 'この画面を表示できませんでした' && (await box.locator('button:has-text("読み込み直す")').count()) === 1, undefined);
    check(where, `${size.name}：ホームにいるときは「ホームへ」を出さない`, (await box.locator('a[href="#home"]').count()) === 0, undefined);
    check(where, `${size.name}：上のナビ（狭い幅は下のタブ）は残る`, size.width >= STEP.words ? await page.locator('.hdr .nav a[href="#flow"]').isVisible() : await page.locator('.tabbar a[href="#flow"]').isVisible(), undefined);
    if (size.width >= STEP.words) await page.click('.hdr .nav a[href="#flow"]');
    else await page.click('.tabbar a[href="#flow"]');
    await page.waitForSelector('section.view[data-view="flow"]');
    check(where, `${size.name}：ナビで、ほかの画面へ移れる`, (await page.locator('#v-failed').count()) === 0 && (await flowWhole(page, data)), undefined);
    check(where, `${size.name}：ページ全体は止まらない`, pageErrors.length === 0, pageErrors);
    await context.close();
  }
}

/* ---------- 画面全体が出せないとき：サイトの名前と1文、読み込み直す・保存した設定を使わずに始める（消す前にファイルに保存できる） ---------- */
async function shell(R) {
  const { browser } = R;
  const where = '画面全体が出せないとき';
  console.log(`\n== ${where} ==`);
  for (const [size, scheme] of [
    [SIZES[0], 'light'],
    [SIZES[1], 'dark'],
    // ふだんのヘッダーが印だけになる幅（STEP.brandName より狭い）でも、サイトの名前を出す
    [{ name: '320', width: 320, height: 640 }, 'light'],
    [{ name: '320', width: 320, height: 640 }, 'dark']
  ]) {
    const at = `${size.name}・${scheme}`;
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP', acceptDownloads: true });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    // 確かめるために、日時を文字にする関数を、合図のあとだけ壊す（ナビのウォッチの数を描くところでも使う。
    // その数は、ウォッチの中身かきょうが変わったときだけ数え直すので、壊したあとにウォッチに1件足して、数え直させる）。
    // 押したとき、いつ足したかを書く1回（state/store.ts の nowIso）は通す。止めるのは、そのあとの描きなおし
    await context.addInitScript(() => {
      const iso = Date.prototype.toISOString;
      Date.prototype.toISOString = function () {
        if (window.__break && window.__break++ > 1) throw new RangeError('Invalid time value');
        return iso.call(this);
      };
    });
    const page = await context.newPage();
    await page.goto(BASE + '#me');
    await page.waitForSelector('section.view[data-view="me"]');
    await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
    await page.evaluate(() => (window.location.hash = 'watch'));
    await page.waitForSelector('section.view[data-view="watch"]');
    await page.evaluate(() => (window.__break = 1));
    await page.locator('#v-watch #w-start button[id^="wa-"]').first().click();
    await page.waitForSelector('#v-broken');
    const box = page.locator('#v-broken .shell-failed');
    check(
      where,
      `${at}：サイトの名前と、「ページを表示できませんでした」と1文、読み込み直す・保存した設定を使わずに始める`,
      (await page.locator('.hdr .brand-name').innerText()) === SITE_NAME &&
        (await page.locator('.hdr .brand-name').isVisible()) &&
        (await box.getAttribute('role')) === 'alert' &&
        (await box.locator('h1').innerText()) === 'ページを表示できませんでした' &&
        (await box.locator('p').first().innerText()) === '読み込み直しても直らないときは、このブラウザーに保存した設定を使わずに始められます。' &&
        (await box.locator('button:has-text("読み込み直す")').count()) === 1 &&
        (await box.locator('button:has-text("保存した設定を使わずに始める")').count()) === 1,
      await box.innerText()
    );
    await page.evaluate(() => (window.__break = false));
    await page.click('#v-broken button:has-text("保存した設定を使わずに始める")');
    check(where, `${at}：消す前に、ファイルに保存できる（フォーカスはそのボタンへ）`, (await page.evaluate(() => document.activeElement && document.activeElement.textContent)) === 'ファイルに保存' && (await box.locator('button:has-text("消して始める")').count()) === 1 && (await box.locator('button:has-text("やめる")').count()) === 1, undefined);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `shell-failed-${size.name}-${scheme}.png`) });
    // 「やめる」（キーボードで）：消すかどうかの欄を閉じ、フォーカスを「保存した設定を使わずに始める」に戻す（フォーカスを落とさない）
    await box.locator('button:has-text("やめる")').focus();
    await page.keyboard.press('Enter');
    check(
      where,
      `${at}：「やめる」で閉じ、フォーカスは「保存した設定を使わずに始める」へ戻る`,
      (await box.locator('button:has-text("消して始める")').count()) === 0 && (await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim())) === '保存した設定を使わずに始める',
      await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80))
    );
    await page.click('#v-broken button:has-text("保存した設定を使わずに始める")');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-broken button:has-text("ファイルに保存")')]);
    const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(where, `${at}：保存したファイルに、設定が入る`, file.app === 'yukue' && file.profile.kind === 'biz' && (await page.locator('.shell-failed-msg').innerText()).startsWith('ファイルに保存しました'), file.profile && file.profile.kind);
    await Promise.all([page.waitForEvent('load'), page.click('#v-broken button:has-text("消して始める")')]);
    await page.waitForSelector('section.view[data-view="home"]');
    const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('yukue.')));
    check(where, `${at}：消して始めると、ホームが出て、このサイトが保存したものは残らない`, keys.length === 0 && (await page.locator('#v-broken').count()) === 0, keys);
    const m = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(where, `${at}：横にはみ出さない`, m <= 0, m);
    await context.close();
  }
  // 起動のときの組み立て（データを読んだあと）で止まったときも、読み込み中のままにしない
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  await context.addInitScript(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => {
      if (window.__breakMM) throw new Error('確かめるために壊した matchMedia');
      return mm(q);
    };
    const f = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const r = await f(...args);
      if (String(args[0]).includes('/data/')) window.__breakMM = true;
      return r;
    };
  });
  const page = await context.newPage();
  await page.goto(BASE + '#home');
  await page.waitForSelector('#v-broken', { timeout: 10000 }).catch(() => undefined);
  check(where, '起動のときに止まっても、読み込み中のままにせず、受け皿を出す（保存したものが無ければ「読み込み直す」だけ）', (await page.locator('#v-broken').count()) === 1 && (await page.locator('.state[role="status"]').count()) === 0 && (await page.locator('#v-broken button').count()) === 1, await page.locator('#root').innerText());
  await context.close();
}

/* ---------- スクリプトが届かないとき：index.html だけで、サイトの名前と、読み込み直すリンクを出す。安全の決まり（CSP と referrer） ---------- */
async function boot(R) {
  const { browser } = R;
  const where = 'スクリプトが届かない';
  console.log(`\n== ${where} ==`);
  // 書体は画面のスクリプトが読むので、スクリプトが届かない人には書体も届かない。共通の準備（scripts/lib/faces.cjs）は何もしない
  const context = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'ja-JP', faces: 'first-visit' });
  let blockJs = true;
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (blockJs && /\/assets\/index-[^/]*\.js$/.test(url)) return route.abort();
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(BASE + '#flow');
  const t0 = Date.now();
  const first = (await page.locator('#root').innerText()).trim();
  check(where, 'すぐに：サイトの名前と「読み込んでいます…」', first.startsWith(SITE) && first.includes('読み込んでいます…') && !first.includes('読み込めていません'), first);
  // 遅い回線でスクリプトが届くまでの数秒は、読み込めないとは言わない（index.html：10秒）
  await page.waitForTimeout(5000);
  const mid = (await page.locator('#root').innerText()).trim();
  check(where, '5秒では、まだ「読み込んでいます…」（遅い回線を、読み込めないと言わない）', mid.includes('読み込んでいます…') && !mid.includes('読み込めていません'), mid);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.boot-late')).visibility === 'visible', null, { timeout: 15000 }).catch(() => undefined);
  const late = (await page.locator('#root').innerText()).trim();
  const link = await page.locator('.boot-late a').getAttribute('href');
  check(where, 'しばらくしても画面ができなければ：読み込めていないと伝え、読み込み直すリンク（置き場所から取り直す「?」）', late.includes('ページを読み込めていません。') && link === '?' && !late.includes('読み込んでいます…') && Date.now() - t0 >= 9000, { late, link, after: Date.now() - t0 });
  // このサイトのリンクは、色ではなく下線と太さで分かる（docs/design.md。朱は「もうすぐ・いま動いた」だけに使う）
  const look = await page.locator('.boot-late a').evaluate(a => ({ line: getComputedStyle(a).textDecorationLine, weight: Number(getComputedStyle(a).fontWeight), text: Number(getComputedStyle(a.parentElement).fontWeight) }));
  check(where, '読み込み直すリンクは、リンクと分かる形（下線と太さ）', look.line.includes('underline') && look.weight >= 700 && look.weight > look.text, look);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/boot-nojs-320-light.png` });
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
  check(where, '320px でも、はみ出さない', m.doc <= m.win, m);
  // スクリプトが届くようになってから、リンクで読み込み直すと、画面が出る。キーボードでも押せて、アドレスは # より後もそのまま（public/reload.js）
  blockJs = false;
  await page.focus('.boot-late a');
  await page.keyboard.press('Enter');
  const back = await page.waitForSelector('section.view[data-view="flow"]', { timeout: 15000 }).then(() => true, () => false);
  // 画面ができると、お金の流れは、えらんでいる項目をアドレスに足す（#flow → #flow/項目。FlowView.tsx）。「?」で取り直したときは、# が消えてホームになる
  const backUrl = page.url();
  check(where, '読み込み直すリンクで、同じアドレス（# より後も）のまま画面が出る', back && (await page.locator('.boot').count()) === 0 && (backUrl === BASE + '#flow' || backUrl.startsWith(BASE + '#flow/')), backUrl);
  await context.close();

  // public/reload.js も届かないときは、リンクの「?」のとおりに置き場所から取り直す（# より後は消えるが、画面は出る）
  {
    const c4 = await browser.newContext({ viewport: { width: 390, height: 700 }, locale: 'ja-JP' });
    let block = true;
    await c4.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (block && /\/assets\/index-[^/]*\.js$|\/reload\.js$/.test(url)) return route.abort();
      return route.continue();
    });
    const p4 = await c4.newPage();
    await p4.goto(BASE + '#flow');
    block = false;
    await p4.evaluate(() => document.querySelector('.boot-late a').click());
    const shown = await p4.waitForSelector('section.view[data-view="home"]', { timeout: 15000 }).then(() => true, () => false);
    check(where, '小さなファイルも届かないときは、「?」で置き場所から取り直して画面が出る', shown && new URL(p4.url()).search === '' && p4.url().startsWith(BASE), p4.url());
    await c4.close();
  }

  // スクリプトを止めたブラウザー：サイトの名前と、JavaScript を有効にしてほしい1行だけ（待っている・通信を確かめて、とは言わない）
  {
    const c5 = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'ja-JP', javaScriptEnabled: false });
    await c5.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const p5 = await c5.newPage();
    await p5.goto(BASE + '#flow');
    await p5.waitForTimeout(1000);
    const text = (await p5.locator('body').innerText()).replace(/\s+/g, ' ').trim();
    check(where, 'スクリプトを止めたとき：サイトの名前と JavaScript の1行だけ（「読み込んでいます」「読み込めていません」を出さない）', text === `${SITE} このページを表示するには、JavaScript を有効にしてください。`, text);
    if (SHOTS) await p5.screenshot({ path: `${SHOTS}/boot-noscript-320-light.png` });
    await c5.close();
  }

  // 画面の CSS も届かないときは、ブラウザーの色で出す（暗い色の設定なら暗く）
  const c3 = await browser.newContext({ viewport: { width: 390, height: 700 }, locale: 'ja-JP', colorScheme: 'dark' });
  await c3.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE) || /\/assets\/index-[^/]*\.(?:js|css)$/.test(url)) return route.abort();
    return route.continue();
  });
  const p3 = await c3.newPage();
  await p3.goto(BASE + '#home');
  const scheme = await p3.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  check(where, '暗い色の設定では、CSS が届かなくても暗い地で出す', scheme === 'dark', scheme);
  if (SHOTS) await p3.screenshot({ path: `${SHOTS}/boot-nocss-390-dark.png` });
  await c3.close();

  const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await c2.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  // 決まりに止められたもの（style の属性・スクリプト・つなぐ先）を数える
  await c2.addInitScript(() => {
    window.__cspHits = [];
    document.addEventListener('securitypolicyviolation', e => window.__cspHits.push(`${e.effectiveDirective} ${e.blockedURI}`));
  });
  const p2 = await c2.newPage();
  await p2.goto(BASE + '#home');
  await p2.waitForSelector('section.view[data-view="home"]');
  check(where, '画面ができたら、index.html の表示は残らない', (await p2.locator('.boot').count()) === 0, undefined);
  const meta = await p2.evaluate(() => ({
    csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? null,
    referrer: document.querySelector('meta[name="referrer"]')?.getAttribute('content') ?? null,
    cspFirst: document.head.querySelector('meta[http-equiv="Content-Security-Policy"]') === document.head.querySelectorAll('meta')[1]
  }));
  const rules = new Map((meta.csp || '').split(';').map(r => r.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
  check(where, '安全の決まり（CSP）：スクリプトはこのサイトからだけ、プラグインなし、<base> の書きかえなし', rules.get('script-src') === "'self'" && rules.get('object-src') === "'none'" && rules.get('base-uri') === "'none'" && /^'self'( https?:\/\/\S+)?$/.test(rules.get('connect-src') || '') && meta.cspFirst, meta);
  check(where, 'リンク先に、どのページから来たかを送らない（referrer）', meta.referrer === 'no-referrer', meta.referrer);
  // style の属性は許さない（画面の色や長さは要素の style に直接書くので、決まりにかからない）。どの画面でも止められるものがない
  check(where, '安全の決まり（CSP）：style の属性を許す決まりは書かない', !rules.has('style-src-attr') && !/'unsafe-inline'/.test(meta.csp || ''), meta.csp);
  const cspViews = ['home', 'flow', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about', 'projects', 'search/' + encodeURIComponent('子育て')];
  for (const v of cspViews) {
    await p2.evaluate(h => {
      window.location.hash = h;
    }, v);
    await p2.waitForSelector(`section.view[data-view="${v.split('/')[0]}"]`);
    await p2.waitForTimeout(400);
  }
  // お金の流れの表の、金額の棒（長さを React の style の変数で付ける）が、決まりの下でも出ている
  await p2.evaluate(() => {
    window.location.hash = 'flow';
  });
  await p2.waitForSelector('#v-flow .mn-tbl .mn-bar', { state: 'attached' });
  const bars = await p2.evaluate(() => [...document.querySelectorAll('#v-flow .mn-tbl .mn-bar')].filter(b => b.getClientRects().length).map(b => ({ w: b.getBoundingClientRect().width, bg: getComputedStyle(b).backgroundColor })));
  const hits = await p2.evaluate(() => window.__cspHits);
  check(where, `安全の決まりの下で、${cspViews.length}の画面に止められたものがない`, hits.length === 0, hits.slice(0, 5));
  check(where, '安全の決まりの下でも、お金の流れの表の棒の色と長さが付く', bars.length > 2 && bars.every(b => b.w > 0 && b.bg !== 'rgba(0, 0, 0, 0)') && new Set(bars.map(b => Math.round(b.w))).size > 2, bars.slice(0, 5));
  await c2.close();
}

/* ---------- データが届かないとき（サーバーが答えないまま）：時間を区切って、読み直せる形にする ---------- */
async function silent(R) {
  const { browser, NOW_MS } = R;
  const where = 'データが届かない';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let silent = true;
  let asked;
  const seen = new Promise(r => (asked = r));
  const hung = [];
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (silent && url.includes('/data/budget/')) {
      // 答えない（あとで片づける）
      hung.push(route);
      asked();
      return undefined;
    }
    return route.continue();
  });
  const page = await context.newPage();
  // 画面の時計だけを進める（実際に15秒待たない）
  await page.clock.install({ time: NOW_MS });
  await page.goto(BASE + '#home');
  await seen;
  await page.waitForSelector('.state[role="status"]');
  check(where, 'はじめは「読み込んでいます」の一言だけ', (await page.locator('.state').innerText()).trim() === 'データを読み込んでいます…', await page.locator('.state').innerText());
  await page.clock.fastForward('00:05');
  await page.waitForSelector('.state[role="status"] .wait-note', { timeout: 5000 });
  const note = await page.locator('.state .wait-note').innerText();
  check(where, '待つのが長くなったら、まだ待っていることを言葉で伝える', note.includes('まだ読み込んでいます'), note);
  await page.clock.fastForward('00:11');
  await page.waitForSelector('.state[role="alert"]', { timeout: 5000 });
  const msg = await page.locator('.state').innerText();
  check(where, '答えが無いままでも、時間を区切って「読み込めませんでした」に変わる（どのデータかを、ふつうの名前で）', msg.includes('データを読み込めませんでした') && msg.includes('予算の数字（読み込めませんでした）') && !JARGON.test(msg), msg);
  silent = false;
  for (const r of hung) await r.abort().catch(() => undefined);
  await page.click('.state button');
  await page.waitForSelector('section.view[data-view="home"]');
  check(where, '「もう一度読み込む」で読み直せる', (await page.locator('#v-home').count()) === 1, undefined);
  await context.close();
}

/* ---------- 2回続けて読めなかったあとの「もう一度読み込む」：開いているのが前の版の画面なら、ページごと読み込み直す（App.tsx の onRetry、data/siteAnswers.ts） ---------- */
async function retry(R) {
  const { browser } = R;
  const where = '前の版の画面';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
  let old = true; // 前の版の画面が読みに行くファイルは、もう無い（404）
  let dead = false; // つながっているように見えて、何も答えない
  let stuck = false; // サイトは答えるが、ページごとの読み込み直しが起きない（中身の無い答え 204）
  let stuckNav = 0;
  const asked = [];
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (dead) {
      asked.push(url.slice(BASE.length));
      return route.abort('internetdisconnected');
    }
    if (stuck && route.request().isNavigationRequest()) {
      stuckNav++;
      return route.fulfill({ status: 204, body: '' });
    }
    if (old && url.includes('/data/budget/')) return route.fulfill({ status: 404, body: '' });
    return route.continue();
  });
  const page = await context.newPage();
  const seen = () => page.evaluate(() => ({ same: window.__same === true, onLine: navigator.onLine, at: location.href, button: document.querySelectorAll('.state button').length, text: (document.querySelector('.state') || {}).innerText || '' }));
  /** ボタンを押して、いちど「読み込んでいます」になってから、また読めなかったと出るまで */
  const again = async () => {
    asked.length = 0;
    await page.click('.state button');
    await page.waitForFunction(() => !document.querySelector('.state[role="alert"]'), null, { timeout: 5000 }).catch(() => undefined);
    await page.waitForSelector('.state[role="alert"]', { timeout: 20000 }).catch(() => undefined);
    return seen();
  };
  const failed = s => s.same && s.at === BASE + '#updates' && s.button === 1 && s.text.includes('データを読み込めませんでした');
  await page.goto(BASE + '#updates');
  await page.waitForSelector('.state[role="alert"]');
  await page.evaluate(() => { window.__same = true; });
  const first = await again();
  check(where, '1回めの「もう一度読み込む」は、データだけを読み直す（ページは、そのまま）', failed(first), first);
  await context.setOffline(true);
  const off = await again();
  check(where, '電波が無いときは、ページごとは読み込み直さない（ブラウザーの知らせに変わらず、この画面のまま）', failed(off), off);
  await context.setOffline(false);
  // つながっているように見えて（navigator.onLine は true）、何も答えないとき（電波が弱い・Wi-Fi の先へ出られない）も、同じ
  dead = true;
  for (let i = 0; i < 2; i++) {
    const s = await again();
    check(where, `つながっているのに何も答えないとき（${i + 1}回め）は、この画面とボタンを残して、データを読み直す`, failed(s) && s.onLine && asked.some(u => u.includes('data/budget/')), { ...s, asked });
    if (!s.button) break;
  }
  dead = false;
  stuck = true;
  const held = await again();
  check(where, 'ページごとの読み込み直しが起きなくても、「読み込んでいます」のままにせず、ボタンをまた出す', stuckNav > 0 && failed(held), { stuckNav, ...held });
  stuck = false;
  old = false;
  await page.click('.state button');
  await page.waitForSelector('section.view[data-view="updates"]');
  const fresh = await page.evaluate(() => ({ same: window.__same === true, hash: location.hash }));
  check(where, '2回続けて読めなかったあとの「もう一度読み込む」は、ページごと読み込み直し、同じ画面を出す', !fresh.same && fresh.hash.startsWith('#updates'), fresh);
  await context.close();
}

/* ---------- 読み込み中、動きを減らす設定 ---------- */
async function loading(R) {
  const { browser } = R;
  const where = '読み込み中・動きを減らす';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  let release;
  const gate = new Promise(r => (release = r));
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (url.includes('/data/')) await gate;
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(BASE);
  await page.waitForSelector('.state[role="status"]');
  check(where, '読み込み中の表示', (await page.locator('.state').innerText()).trim() === 'データを読み込んでいます…', undefined);
  release();
  await page.waitForSelector('section.view[data-view="home"]');
  // 「一度に出す」は、かかった時間ではなく、ページがしたことで見る（混んだ機械でも同じ結果になるように）：
  // 新しい答えの吹き出しが持った文字を、変わるたびにすべて書きとめ、途中までの文字が一度も出ず、出たのは最後の文字だけかを見る
  const before = await page.locator('.dock .msg.ai').count();
  await page.evaluate(n => {
    const seen = (window.__bubbleTexts = []);
    new MutationObserver(() => {
      const msgs = document.querySelectorAll('.dock .msg.ai');
      for (let i = n; i < msgs.length; i++) {
        const b = msgs[i].querySelector('.bub:not(.thinking)');
        const t = b ? b.textContent : '';
        if (t && seen[seen.length - 1] !== t) seen.push(t);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, before);
  // 「AIに聞く」は、はじめは閉じている
  await page.click('.hdr .btn-ai');
  await page.waitForSelector('#shell.dock-open');
  await page.click('.dock .sugg button >> nth=1');
  await page.waitForSelector('.dock .msg.ai .act');
  const texts = await page.evaluate(() => window.__bubbleTexts);
  const final = await page.locator('.dock .msg.ai').last().locator('.bub:not(.thinking)').textContent();
  check(where, '動きを減らす設定では、答えを一度に出す', texts.length === 1 && texts[0] === final, { texts: texts.length, first: (texts[0] || '').slice(0, 30), final: (final || '').slice(0, 30) });
  // 図の線（えらんだときに色を変え、はじめに流れて見せる）は、変わりも動きも持たない
  const moves = await page.evaluate(() => [...document.querySelectorAll('.fl path, .fl, .f2 path, .f2')].map(e => getComputedStyle(e)).filter(cs => cs.transitionDuration !== '0s' || cs.animationName !== 'none').length);
  const paths = await page.locator('.fl path').count();
  check(where, '動きを減らす設定では、図の変化を待たせない', paths > 0 && moves === 0, { paths, moves });
  await context.close();
}

/** 知らない画面の名前（checks/shared/nothere.cjs）：ホームを出し、その上に1行 */
async function notHere(R) {
  for (const [width, scheme] of FRAMES) {
    const { where, page, arrive, fromHome, once, sayOf, done } = await openNotHere(R, [width, scheme]);
    await fromHome();
    const title = '「updatez」という画面は、このサイトにありません。';
    const r = await arrive('updatez', 'home');
    check(where, '知らない画面の名前：ホームを出し、その上に1行', r.lines === 1 && r.line.startsWith(title) && r.line.includes('ホームを出しています。'), r);
    check(where, '知らない画面の名前：行き先はサイト内をさがす。アドレスは書きかえない', JSON.stringify(r.ways) === JSON.stringify([['#search', 'サイト内をさがす']]) && r.hash === '#updatez', r);
    check(where, '知らない画面の名前：1回だけ読み上げる', once(r.said, sayOf(title, 'ホームを出しています。')), r.said);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-view-${width}-${scheme}.png`) });
    await page.evaluate(() => (window.location.hash = 'home'));
    await page.waitForFunction(() => !document.querySelector('main .nh-line'), null, { timeout: 4000 }).catch(() => undefined);
    check(where, '知らない画面の名前：ホームへ行くと、1行は消える', (await page.locator('main .nh-line').count()) === 0, undefined);
    await done();
  }
}

/** データが読めないとき（必須のファイル。無くてもよいファイルが無いときは、find.failed・about.failed） */
async function failed(R) {
  const { browser, data } = R;
  const where = '読み込みの失敗';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let fail = true;
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (fail && url.includes('/data/budget/')) return route.fulfill({ status: 503, body: 'busy' });
    if (fail && url.includes('/data/updates/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"items": [' });
    if (url.includes('/data/programs/jgrants.json')) return route.fulfill({ status: 404, body: '' });
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(BASE + '#flow');
  await page.waitForSelector('.state[role="alert"]');
  const msg = await page.locator('.state').innerText();
  check(where, '読めなかったことと、どのデータかを、ふつうの名前で伝える（ファイルの名前と応答の番号は出さない）', msg.includes('データを読み込めませんでした') && msg.includes('予算の数字（読み込めませんでした）') && msg.includes('政策の動き（読み込めませんでした）') && !msg.includes('.json') && !msg.includes('503'), msg);
  check(where, '上のナビは出ている', (await page.locator('.hdr .nav a[aria-current="page"]').textContent()) === 'お金の流れ', undefined);
  fail = false;
  await page.click('.state button');
  await page.waitForSelector('section.view[data-view="flow"]');
  check(where, '「もう一度読み込む」で読み直せる', await flowWhole(page, data), await riverOf(page).then(r => r.use.length));
  await context.close();
}

/* ---------- どの画面も：いちばん大事なファイルが、おそい・答えない・こわれているとき ---------- */

/**
 * 画面ごとの、いちばん大事なファイル（data/ の下）。それが無いと、その画面の中身が書けないもの。
 * 予算・政策の動き・制度の3つは、起動に要るファイルなので、届くまで、どの画面でも同じ1文を出す（src/data/load.ts）
 */
const MAIN_FILE = {
  ホーム: 'updates/latest.json',
  お金の流れ: 'budget/current.json',
  使いみち1つ: 'budget/current.json',
  政策の動き: 'updates/latest.json',
  制度をさがす: 'programs/curated.json',
  すべての制度: 'programs/curated.json',
  受付中の補助金: 'programs/jgrants.json',
  ウォッチ: 'matters.json',
  マイページ: 'programs/curated.json',
  申請の準備: 'programs/curated.json',
  事業と支出先: 'rs/index.json',
  事業1件: 'rs/index.json',
  支出先1件: 'rs/payees.json',
  'さがす（結果）': 'rs/index.json',
  このサイトについて: 'runs/latest.json',
  AIとつなぐ: 'budget/current.json'
};
const HOW = {
  late: { name: '4秒おくれて届く', width: 390, height: 844 },
  failing: { name: '答えない（503）', width: 1440, height: 900 },
  broken: { name: '中身がこわれている', width: 390, height: 844 }
};

/**
 * 本文の文字（空白は取る）。「きょう」の時刻のような、時計で変わるものは無い（時計は止めてある）。
 * 読み上げだけの「お知らせ」の欄（.sr の aria-live）は入れない：落ち着いてから言うので、届いた順と速さで、くらべるときの中身がちがう
 */
const mainText = page =>
  page.evaluate(() => {
    const main = document.querySelector('main');
    const said = [...main.querySelectorAll('.sr[aria-live]')];
    said.forEach(e => (e.hidden = true));
    const text = main.innerText.replace(/[\s\u200b]+/g, '');
    said.forEach(e => (e.hidden = false));
    return text;
  });
/** 待っている・読めなかったと言っている文と、もう一度読み込むボタン（見えているもの） */
const told = page =>
  page.evaluate(() => {
    const seen = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.sr');
    const main = document.querySelector('main');
    return {
      waits: /読み込んでいます/.test(main.innerText),
      fails: (main.innerText.match(/[^。\n]*読み込めませんでした[^。\n]*/g) || []).map(t => t.trim()),
      // ウォッチの、追っている案件の行（wm-）は、1件ずつ「この案件の中身を…」と言い、その行にもボタンを1つ持つ（watch.late で見る）
      retry: [...main.querySelectorAll('button')].filter(b => seen(b) && b.textContent.trim() === 'もう一度読み込む' && !b.closest('[id^="wm-"]')).length
    };
  });

/** 制度をさがすの中の、別の一覧（受付中の補助金）へ。起動に要るファイル（制度）が届いていないあいだは、えらぶボタンがまだ無い（届いたあとで toPage がえらぶ） */
async function pickMode(page, p) {
  if (!p.mode || MAIN_FILE[p.name] === 'programs/curated.json') return;
  await page.locator('#v-find .fd-modes button', { hasText: p.mode }).click();
}

/** 上（せまい幅は下）のメニューで、ほかの画面へ移れて、もどれる */
async function menusWork(page, p) {
  const narrow = page.viewportSize().width < STEP.words;
  const to = p.view === 'flow' ? 'updates' : 'flow';
  await page.locator(narrow ? `.tabbar a[href="#${to}"]` : `.hdr .nav a[href="#${to}"]`).click();
  await page.waitForFunction(to => location.hash.startsWith('#' + to) && document.querySelector('main') && [...document.querySelectorAll('.nav a, .tabbar a')].some(a => a.getClientRects().length && a.getAttribute('href') === '#' + to && a.getAttribute('aria-current') === 'page'), to, { timeout: 15000 });
  await page.evaluate(h => (window.location.hash = h), p.hash);
  await pickMode(page, p);
}

/**
 * どの画面でも：ほんとうのことを1文で言い、もう一度読み込むボタンが1つだけあり、メニューは使え、
 * ファイルが届けば、読み直さなくても、はじめから届いたときと同じ中身になる
 */
async function everyMain(R) {
  const pages = pagesOf(R).filter(p => p.who === 'used' && !p.ask);
  const queue = Object.keys(HOW).flatMap(how => pages.map(p => ({ p, how })));
  await Promise.all([0, 1].map(async () => {
    while (queue.length) {
      const { p, how } = queue.shift();
      const file = MAIN_FILE[p.name];
      const at = `届かないとき ${p.name}（${file}）：${HOW[how].name}`;
      const { width, height } = HOW[how];
      let good = false;
      let open;
      const gate = new Promise(r => (open = r));
      const { context, page, errors } = await openAs(R, 'used', { viewport: { width, height } }, async route => {
        if (good || new URL(route.request().url()).pathname !== new URL('data/' + file, BASE).pathname) return false;
        if (how === 'late') {
          await gate;
          return false;
        }
        await route.fulfill(how === 'failing' ? { status: 503, body: 'busy' } : { status: 200, contentType: 'application/json', body: '{"generatedAt": "2026' });
        return true;
      });
      try {
        await page.goto(BASE + '#' + p.hash);
        await page.evaluate(() => (window.__same = true));
        await pickMode(page, p);
        if (how === 'late') {
          await page.waitForFunction(() => document.querySelector('main') && /読み込んでいます/.test(document.querySelector('main').innerText));
          await page.clock.runFor(4000);
          const t = await told(page);
          check(at, '待っているあいだ：「読み込んでいます」と言い、読めなかったとは言わない', t.waits && t.fails.length === 0 && t.retry === 0, t);
          await menusWork(page, p);
          good = true;
          open();
        } else {
          await page.waitForFunction(() => document.querySelector('main') && /読み込めませんでした/.test(document.querySelector('main').innerText), null, { timeout: 30000 });
          const t = await told(page);
          check(at, '読めなかったとき：何が読めなかったかを、ふつうの名前の1文で言い、「もう一度読み込む」が1つだけある', t.fails.length > 0 && t.fails.every(x => !/\.json|\d{3}|undefined|null|Error/.test(x)) && t.retry === 1, t);
          await menusWork(page, p);
          await page.waitForFunction(() => /読み込めませんでした/.test(document.querySelector('main').innerText), null, { timeout: 30000 });
          good = true;
          await page.locator('main button', { hasText: 'もう一度読み込む' }).first().click();
        }
        check(at, '待つあいだも、メニューでほかの画面へ移れて、もどれる', true, undefined);
        await toPage(page, p);
        await arrived(page);
        await page.evaluate(() => window.scrollTo(0, 0));
        const [here, same] = [await mainText(page), await page.evaluate(() => window.__same === true)];
        // くらべる相手：はじめから届いたときの、同じ画面
        const plain = await openAs(R, 'used', { viewport: { width, height } });
        await toPage(plain.page, p);
        await arrived(plain.page);
        const want = await mainText(plain.page);
        await plain.context.close();
        const i = [...want].findIndex((c, k) => c !== here[k]);
        check(at, '届いたら、ページを読み直さなくても、はじめから届いたときと同じ中身になる', same && here === want, { same, n: [here.length, want.length], here: here.slice(Math.max(0, i - 10), i + 40), want: want.slice(Math.max(0, i - 10), i + 40) });
        // わざと答えなかったファイルの分は、ブラウザーがコンソールに書く
        const other = errors.filter(e => !e.includes(file));
        check(at, 'ページとコンソールのエラーがない', other.length === 0, other.slice(0, 3));
      } catch (e) {
        check(at, '途中で止まらずに、終わりまで確かめる', false, String((e && e.stack) || e).slice(0, 400));
      }
      open();
      await context.close();
    }
  }));
}

module.exports = { crash, shell, boot, silent, retry, loading, notHere, failed, everyMain };
