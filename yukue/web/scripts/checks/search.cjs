/*
 * 部分「search」：さがす。（くわしい確かめは browser-check-search.cjs。ここは、ほかの画面とそろっているかと、「戻る」）
 */
const { BASE, SIZES, check, skip, fontsSettled } = require('../lib/kit.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { STAGE_FRAMES, stageFacts, ranOnce, openStages } = require('./shared/stages.cjs');
/* ---------- さがす：「もっと見る」で広げてから1件を開き、「戻る」で戻ると、広げた行と位置のまま ---------- */
async function back(R) {
  const { browser } = R;
  for (const [width, height] of [
    [1440, 900],
    [390, 844]
  ]) {
    const where = `さがすの「戻る」/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#search/' + encodeURIComponent('医療'));
    await page.waitForSelector('section.view[data-view="search"]');
    const grp = page.locator('#v-search .sx-g:has(#sx-g-projects)');
    await grp.locator('.sx-more').waitFor({ timeout: 10000 }).catch(() => undefined);
    if (!(await grp.locator('.sx-more').count())) {
      check(where, '事業のまとまりに「もっと見る」がある', false, undefined);
    } else {
      for (let i = 0; i < 2 && (await grp.locator('.sx-more').count()); i++) {
        const n = await grp.locator('.sx-rows > li').count();
        await grp.locator('.sx-more').click();
        await page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length > k, ['#v-search .sx-g:has(#sx-g-projects) .sx-rows > li', n]);
      }
      const rowsBefore = await grp.locator('.sx-rows > li').count();
      const link = grp.locator('.sx-rows > li a[href^="#project/"]').last();
      // 書体はデータのあとに届き、届くと行の高さが変わる。位置を測る前に、書体がそろうのを待つ
      await fontsSettled(page);
      await link.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, -120));
      await page.waitForTimeout(300);
      const yBefore = await page.evaluate(() => Math.round(scrollY));
      await link.click();
      await page.waitForSelector('section.view[data-view="project"]');
      await page.goBack();
      await page.waitForSelector('section.view[data-view="search"]');
      await page.waitForFunction(k => document.querySelectorAll('#v-search .sx-g:has(#sx-g-projects) .sx-rows > li').length >= k, rowsBefore, { timeout: 10000 }).catch(() => undefined);
      await page.waitForFunction(y => Math.abs(scrollY - y) <= 3, yBefore, { timeout: 4000 }).catch(() => undefined);
      const after = { rows: await grp.locator('.sx-rows > li').count(), y: await page.evaluate(() => Math.round(scrollY)) };
      check(where, '「戻る」で、広げた行の数のまま', after.rows === rowsBefore, { rowsBefore, after });
      check(where, '「戻る」で、離れたときの位置へ', Math.abs(after.y - yBefore) <= 3, { yBefore, after });
      // 新しく同じことばで来たとき（リンク）は、最初の行の数から
      await page.evaluate(() => {
        window.location.hash = 'home';
      });
      await page.waitForSelector('section.view[data-view="home"]');
      await page.evaluate(() => {
        window.location.hash = 'search/' + encodeURIComponent('医療');
      });
      await page.waitForSelector('section.view[data-view="search"]');
      await grp.locator('.sx-more').waitFor({ timeout: 10000 }).catch(() => undefined);
      check(where, '新しく来たときは、最初の行の数から', (await grp.locator('.sx-rows > li').count()) < rowsBefore, await grp.locator('.sx-rows > li').count());
    }
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：行の札と状態、読み上げの名前 */
async function calls(R) {
  for (const size of SIZES) {
    const { where, page, go, dayAt, dl, AI_T, CLOSED_T, COMMENT_T, tour, done } = await openCalls(R, size);
    // 行き先で見分ける：政策の動きは #updates/…、追える案件は #watch/…
    const rowOf = async (word, t, kind = 'updates') => {
      await go('search/' + encodeURIComponent(word));
      await page.waitForSelector('#v-search a.sx-row', { timeout: 8000 }).catch(() => undefined);
      // 追える案件のファイルは、最初の画面のあとに届くことがある
      if (kind === 'watch') await page.waitForSelector('#v-search a.sx-row[href^="#watch/"]', { timeout: 8000 }).catch(() => undefined);
      // st：段階の印の札のことば（公募・意見募集の状態の札か、いまの段階のことばの札）、dots：段階の点の数
      const rows = await page.locator('#v-search a.sx-row').evaluateAll(as =>
        as.map(a => ({
          t: a.querySelector('.sx-t').textContent,
          ai: !!a.querySelector('.sx-t .up-ai'),
          c: (a.querySelector('.sx-c') || {}).textContent || '',
          st: (a.querySelector('.sx-c .sg .up-st, .sx-c .sg .sg-w') || {}).textContent || '',
          dots: a.querySelectorAll('.sx-c .sg-d i').length,
          href: a.getAttribute('href')
        }))
      );
      return rows.find(r => r.t.startsWith(t) && r.href.startsWith(`#${kind}/`)) || null;
    };
    const rAi = await rowOf('AI題テスト', AI_T);
    const rClosed = await rowOf('テストの補助金', CLOSED_T);
    // 公募・意見募集の状態は、政策の動きのカードと同じ札（「意見募集中」「公募は終了」）と、締切の日付の1行。段階の点も並べる
    check(where, 'さがす：AIが書いた題の行に「AI要約」、受付中なら状態の札と締切の日', !!rAi && rAi.ai && rAi.st === '意見募集中' && rAi.dots >= 2 && rAi.c.includes(`締切 ${dl(dayAt(3))}・あと3日`), rAi);
    check(where, 'さがす：締切を過ぎた公募の行は「公募は終了」の札と締め切られた日（受付中とは言わない）', !!rClosed && !rClosed.ai && rClosed.st === '公募は終了' && rClosed.c.includes(`${dl(dayAt(-3))}で締め切られました`) && !NOW_WORDS.test(rClosed.c), rClosed);
    // 追える案件の行：題を写した動きがAIの題なら札。いまの段階が意見募集なら、ウォッチの案件の札と同じく、きょうの状態と日付（「いま：意見募集」と言わない）
    const mAi = await rowOf('AI題テスト', AI_T, 'watch');
    const mClosed = await rowOf('テストの告示案', COMMENT_T, 'watch');
    check(where, 'さがす：AIが書いた動きから題を写した案件の行に「AI要約」と、意見募集中の札・締切の日', !!mAi && mAi.ai && mAi.st === '意見募集中' && mAi.c.includes(`締切 ${dl(dayAt(3))}・あと3日`) && !mAi.c.includes('いま：'), mAi);
    check(where, 'さがす：締切を過ぎた意見募集の段階にある案件の行は「意見募集は終了」の札と締め切られた日（「いま：意見募集」と言わない）', !!mClosed && !mClosed.ai && mClosed.st === '意見募集は終了' && mClosed.c.includes(`${dl(dayAt(-1))}で締め切られました`) && !mClosed.c.includes('いま：') && !NOW_WORDS.test(mClosed.c), mClosed);
    await tour('search/' + encodeURIComponent('AI題テスト'), '#v-search a.sx-row');
    await done();
  }
}

/** 進めている段階のある案件の行と、その案件の動きの行の、段階のことばと点（checks/shared/stages.cjs） */
async function stages(R) {
  const { dotsOf, newestOf, goingC, goingW } = stageFacts(R);
  for (const frame of STAGE_FRAMES) {
    const s = await openStages(R, frame);
    if (!s) continue;
    const { where, useCase, closeDock, markOf, done } = s;
    let page = s.page;
    s.onPage(p => (page = p));
    ranOnce(where, '進めている段階の案件の段階の線・かんたん応答・さがすの行・政策の動きの行', goingW, '実データに、着いた段階より先に出来事のある案件が無い', goingC && goingC.from);
    if (!goingW) check(where, '進めている段階の案件（作った場合）：データから、作るもとの案件と動きが見つかる', false, undefined);
    else {
      const going = goingW;
      if (goingC) await useCase(goingC.files, [goingC.item], 'search');
      // さがすの行：案件の行も、その案件の動きの行も、同じことばと、進めている段階の点
      await page.goto(BASE + '#search/' + encodeURIComponent(going.title));
      await page.waitForSelector('section.view[data-view="search"]');
      await closeDock();
      await page.waitForSelector('#v-search a.sx-row', { timeout: 15000 });
      const rows = await page.locator('#v-search a.sx-row').evaluateAll(as => as.map(a => ({ href: decodeURIComponent(a.getAttribute('href') || ''), t: (a.querySelector('.sx-t') || {}).textContent || '' })));
      const mRow = rows.findIndex(r => r.href === `#watch/${going.id}`);
      if (mRow >= 0) {
        const [mk] = await markOf(`#v-search a.sx-row >> nth=${mRow} >> .sg`);
        check(where, `さがすの行：「${going.title}」の案件の行は、段階の線と同じことばと点`, !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join() && /進めている/.test(mk.sr), mk);
      } else check(where, `さがすの行：「${going.title}」でさがすと、案件の行が出る`, false, rows.slice(0, 5));
      const { top } = newestOf(going);
      if (top) {
        const uRow = rows.findIndex(r => r.href === `#updates/${top.id}`);
        if (uRow >= 0) {
          const [mk] = await markOf(`#v-search a.sx-row >> nth=${uRow} >> .sg`);
          check(where, 'さがすの行：案件のいちばん新しい動きの行も、段階の線と同じことばと点', !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join(), mk);
        } else skip(where, 'さがすの行：案件のいちばん新しい動きの行も、段階の線と同じことばと点', `「${going.title}」でさがした結果に、${top.id} の行が無い`);
      }
    }
    await done();
  }
}

module.exports = { back, calls, stages };
