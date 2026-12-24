/*
 * 部分「print」：印刷。
 */
const { STEP } = require('../lib/steps.cjs');
const { BASE, SCHEMES, check, skip, fontsSettled } = require('../lib/kit.cjs');
/* ---------- 印刷 ---------- */
// 紙に刷るのは本文だけ。AIに聞く・下のタブ・ウォッチの浮いた知らせ・ヘッダーの操作は刷らず、どれもページごとに重ならない（固定・追従を残さない）。
// 本文は紙の幅いっぱいに、暗い配色の画面からでも明るい色で刷り、カードや図はページの境で切らない。外へのリンクは、紙でも行き先の番地が読める。
// 広い幅は AIに聞くを開いたまま（ふだんの初めの姿）、スマホの幅は開いて上に重ねた形から刷る
async function paper(R) {
  const { browser, data } = R;
  const projectId = data.rs && data.rs.projects && data.rs.projects[0] ? data.rs.projects[0].id : null;
  const printRoutes = ['home', 'flow', 'updates', 'projects', ...(projectId ? [`project/${projectId}`] : [])];
  if (!projectId) skip('印刷', '事業の詳細を刷る形', '事業のデータがない');
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const scheme of SCHEMES) {
      const where = `印刷 ${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      for (const route of printRoutes) {
        const at = `${where} #${route}`;
        await page.goto('about:blank');
        await page.goto(BASE + '#' + route);
        await page.waitForSelector(route.startsWith('project/') ? '.pj-pgs' : `#main section.view[data-view="${route}"]`);
        await fontsSettled(page);
        if (width < STEP.words && !(await page.locator('#shell.dock-open').count())) {
          await page.click('.tabbar button');
          await page.waitForSelector('#shell.dock-open');
        }
        const dockOpen = (await page.locator('#shell.dock-open').count()) > 0;
        await page.emulateMedia({ media: 'print' });
        const m = await page.evaluate(() => {
          const shown = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
          const parts = ['.dock', '.scrim', '.tabbar', '.keep', '.keep-float', '.hdr-act', '.nav', '.tip'];
          const left = parts.filter(s => [...document.querySelectorAll(s)].some(shown));
          const pinned = [...document.querySelectorAll('body *')].filter(e => ['fixed', 'sticky'].includes(getComputedStyle(e).position) && shown(e)).map(e => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`);
          const main = document.getElementById('main').getBoundingClientRect();
          const root = document.documentElement;
          const body = getComputedStyle(document.body);
          const cards = [...document.querySelectorAll('#main .flow-box, #main .up, #main .pj-flow, #main .pj-pg, #main .pj-list > li, #main .home-money')].filter(shown);
          const split = cards.filter(e => !/avoid/.test(getComputedStyle(e).breakInside)).map(e => String(e.className).split(' ')[0]);
          const outLinks = [...document.querySelectorAll('#main a[target="_blank"][href^="http"]')].filter(shown);
          const noAddress = outLinks.filter(a => {
            if (a.textContent.includes(a.getAttribute('href'))) return false;
            const after = getComputedStyle(a, '::after');
            return after.display === 'none' || !after.content.includes(a.getAttribute('href'));
          }).map(a => a.textContent.trim().slice(0, 20));
          return {
            left,
            pinned: [...new Set(pinned)],
            mainWidth: Math.round(main.width),
            mainLeft: Math.round(main.left),
            pageWidth: root.clientWidth,
            bg: body.backgroundColor,
            ink: body.color,
            surface: getComputedStyle(root).getPropertyValue('--surface').trim(),
            cards: cards.length,
            split: [...new Set(split)],
            outLinks: outLinks.length,
            noAddress
          };
        });
        check(at, '印刷：AIに聞く・重ねた幕・下のタブ・ウォッチの知らせ・ヘッダーの操作は刷らない', m.left.length === 0, { left: m.left, dockOpen });
        check(at, '印刷：ページごとに重なる固定・追従の要素がない（ヘッダーもくり返さない）', m.pinned.length === 0, m.pinned);
        // 本文の左右に余白は残してよい。AIに聞くの欄の分を空けたまま刷らないこと
        check(at, '印刷：本文は紙の幅いっぱい（AIに聞くの欄を空けない）', m.mainWidth >= m.pageWidth - 2 && m.mainLeft <= 1, { main: m.mainWidth, left: m.mainLeft, page: m.pageWidth });
        check(at, '印刷：暗い配色の画面からでも、白地に濃い字で刷る', m.surface === '#fff' && m.bg === 'rgb(255, 255, 255)' && m.ink === 'rgb(16, 23, 42)', { surface: m.surface, bg: m.bg, ink: m.ink });
        check(at, '印刷：カードと図はページの境で切らない', m.cards > 0 && m.split.length === 0, { cards: m.cards, split: m.split });
        if (m.outLinks) check(at, '印刷：外へのリンクは、紙でも行き先の番地が読める', m.noAddress.length === 0, { outLinks: m.outLinks, noAddress: m.noAddress.slice(0, 5) });
        await page.emulateMedia({ media: null });
        // 実際の紙（A4）にも刷れて、1枚目から中身がある
        if (route === 'flow' || route.startsWith('project/')) {
          const pdf = await page.pdf({ format: 'A4' });
          const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
          check(at, '印刷：A4 に刷れる', pages >= 1, { pages, bytes: pdf.length });
        }
      }
      check(where, 'コンソールにエラーがない（印刷）', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

module.exports = { paper };
