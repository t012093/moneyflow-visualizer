/*
 * アドレスの1件が、いまのデータに無いとき（ここにはありません）。updates.notHere・find.notHere・watch.notHere・flow.notHere・
 * apply.notHere・states.notHere（知らない画面の名前）が使う。
 *
 * 一覧の上に1行（何が無いか・なぜか・どこへ行けるか）。下の一覧はいつもどおり。出たときに1回だけ、静かに読み上げる。
 * アドレスは、読む人がこの1行を見る前に書きかえない（お金の流れは、これまで黙って #flow/social に書きかえていた）。
 * 知らない画面の名前は、ホームを出し、その上に1行。申請の準備の知らない段階は、ふだんの段階を出し、その上に1行
 */
const cases = require('../../lib/cases.cjs');
const { BASE, DAY_MS, check, listedGrants } = require('../../lib/kit.cjs');
/** 見る大きさと色 */
const FRAMES = [[390, 'light'], [1440, 'dark']];

/**
 * 新しい文脈とページ（まだ何も開いていない）。受付を終えた補助金（ended）と、申請の準備のある制度（prog）が、データにある。
 * 終わりは done()（コンソールの確かめをして、文脈を閉じる）
 */
async function openNotHere(R, [width, scheme]) {
  const { browser, data, today } = R;
  const where = `ここにはありません/${width}/${scheme}`;
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
  // 受付を終えた補助金（集めた記録の締切が、きのう）。ほかは実データのまま
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
  // 受付中の補助金の1つを、きのう受付を終えたことにする。データの日に受付中の補助金が無ければ、実際の補助金を写して作った
  // 受付中の補助金（cases.cjs の openGrant）を足して、それをきのう終えたことにする
  const endedReal = cases.real(listedGrants(data, today)[0] || null);
  const endedC = endedReal ? null : cases.openGrant(data, today);
  const ended = endedReal || endedC.item;
  const jgBase = endedC ? endedC.files['programs/jgrants.json'] : data.jgrants;
  const jgFake = { ...jgBase, items: jgBase.items.map(g => (g === ended ? { ...g, start: g.start && g.start < yesterday ? g.start : null, end: yesterday } : g)) };
  // 作った場合に足したデータのファイル（下の、申請の準備のある制度）。画面は制度のファイルを最初に1回だけ読むので、開く前に足しておく
  const extra = {};
  // 申請の準備のある制度。データに無ければ、作った制度（cases.cjs の applyProgram）を、この文脈の制度のファイルに足して答える
  const progReal = cases.real(data.programs.find(p => p.apply));
  const progC = progReal ? null : cases.applyProgram(data, today);
  if (progC) extra['programs/curated.json'] = [...data.programs, progC.item];
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (jgFake && url.includes('/data/programs/jgrants.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(jgFake) });
    const file = cases.fileOf(BASE, url);
    if (file && Object.prototype.hasOwnProperty.call(extra, file)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(extra[file]) });
    return route.continue();
  });
  // 見えない「お知らせ」の欄（#ykSay）に書かれた文を、順に控える（同じ文が何回読まれたかを数える）
  await context.addInitScript(() => {
    window.__said = [];
    new MutationObserver(records => {
      for (const r of records) if (r.target && r.target.id === 'ykSay') for (const n of r.addedNodes) window.__said.push((n.textContent || '').trim());
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  /**
   * そのアドレスを新しく開き、1行が出るまで待って、1行・アドレス・読み上げを返す。
   * 1行を出さないはずのときは、かわりに、出るはずのもの（shown のセレクター）を待つ（1行を、出ないまま待ち切らない）
   */
  const arrive = async (hash, view, shown = '') => {
    await page.goto(BASE + '#' + hash);
    await page.waitForSelector(`section.view[data-view="${view}"]`);
    if (shown) {
      await page.waitForSelector(shown, { timeout: 8000 }).catch(() => undefined);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    } else {
      await page.waitForSelector('main .nh-line', { timeout: 8000 }).catch(() => undefined);
      // 1行の読み上げ（描き終わりのあと）を待つ
      await page.waitForFunction(() => window.__said.some(t => /ありません。/.test(t)), null, { timeout: 4000 }).catch(() => undefined);
    }
    return {
      // 1行が無いときに、待たないように
      line: (await page.locator('main .nh-line').allInnerTexts()).join(''),
      lines: await page.locator('main .nh-line').count(),
      ways: await page.locator('main .nh-line .nh-ways a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.textContent])),
      hash: await page.evaluate(() => decodeURIComponent(location.hash)),
      said: await page.evaluate(() => window.__said.slice()),
      first: await page.evaluate(() => {
        // 1行は、その画面の見出しのすぐあと（一覧より上）にある
        const nh = document.querySelector('main .nh-line');
        const list = document.querySelector('main .feed, main .chg-rows, main .progs, main .watch > section, main svg.fl, main .home-agenda, main ol.life');
        return !!nh && !!list && !!(nh.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING);
      })
    };
  };
  const count = sel => page.locator(sel).count();
  const once = (said, text) => said.filter(t => t === text).length === 1;
  const sayOf = (title, text) => `${title.replace(/。$/, '')}。${text}`;
  /** 開いたままのページで、アドレスだけが変わるとき（ほかの画面から来たとき）を見るために、先にホームを開いておく */
  const fromHome = async () => {
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
  };
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { where, page, yesterday, ended, endedC, progReal, progC, arrive, fromHome, count, once, sayOf, done };
}

module.exports = { FRAMES, openNotHere };
