/*
 * 部分「search」：さがす。（くわしい確かめは browser-check-search.cjs。ここは、ほかの画面とそろっているかと、「戻る」）
 */
const { BASE, SIZES, check, skip, fontsSettled } = require('../lib/kit.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { STAGE_FRAMES, stageFacts, ranOnce, openStages } = require('./shared/stages.cjs');
/**
 * さがす：「もっと見る」で広げてから1件を開き、「戻る」で戻ると、ことば・えらんだ種類・広げた行・位置・フォーカスのまま。
 * すべての種類を見ているときと、種類を1つえらんでいるときの、どちらでも
 */
async function back(R) {
  const { browser } = R;
  const WORD = '医療';
  for (const [width, height] of [
    [1440, 900],
    [390, 844]
  ]) {
    for (const kind of ['', 'projects']) {
      const where = `さがすの「戻る」/${width}${kind ? '・事業だけ' : ''}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#search/' + encodeURIComponent(WORD));
      await page.waitForSelector('section.view[data-view="search"]');
      const grp = page.locator('#sx-s-projects');
      const ROWS = '#sx-s-projects .sx-rows > li';
      /** いまの画面の、打ったことば・えらんだ種類・節の数・アドレス */
      const state = () =>
        page.evaluate(() => ({
          q: document.getElementById('sxQ').value,
          kind: [...document.querySelectorAll('#v-search .sx-kinds button[aria-pressed="true"]')].map(b => b.id).join(),
          secs: document.querySelectorAll('#v-search .k-sec').length,
          hash: location.hash
        }));
      await grp.locator('.sx-more').waitFor({ timeout: 10000 }).catch(() => undefined);
      if (!(await grp.locator('.sx-more').count())) {
        check(where, '事業のまとまりに「もっと見る」がある', false, undefined);
      } else {
        if (kind) {
          await page.click(`#sx-k-${kind}`);
          await page.waitForFunction(k => document.querySelectorAll('#v-search .k-sec').length === 1 && document.getElementById(`sx-k-${k}`).getAttribute('aria-pressed') === 'true', kind);
        }
        for (let i = 0; i < 2 && (await grp.locator('.sx-more').count()); i++) {
          const n = await grp.locator('.sx-rows > li').count();
          await grp.locator('.sx-more').click();
          await page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length > k, [ROWS, n]);
        }
        const rowsBefore = await grp.locator('.sx-rows > li').count();
        const link = grp.locator('.sx-rows > li a[href^="#project/"]').last();
        const href = await link.getAttribute('href');
        // 書体はデータのあとに届き、届くと行の高さが変わる。位置を測る前に、書体がそろうのを待つ
        await fontsSettled(page);
        await link.scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, -120));
        // 位置が止まるまで（続く2つのコマで同じ所）
        const yBefore = await page.evaluate(
          () =>
            new Promise(done => {
              let last = -1;
              const look = () => {
                if (scrollY === last) return done(Math.round(scrollY));
                last = scrollY;
                requestAnimationFrame(look);
              };
              look();
            })
        );
        const before = await state();
        await link.click();
        await page.waitForSelector('section.view[data-view="project"]');
        await page.goBack();
        await page.waitForSelector('section.view[data-view="search"]');
        await page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length >= k, [ROWS, rowsBefore], { timeout: 10000 }).catch(() => undefined);
        await page.waitForFunction(y => Math.abs(scrollY - y) <= 3, yBefore, { timeout: 4000 }).catch(() => undefined);
        const after = { rows: await grp.locator('.sx-rows > li').count(), y: await page.evaluate(() => Math.round(scrollY)) };
        check(where, '「戻る」で、打ったことばと、えらんだ種類のまま', JSON.stringify(await state()) === JSON.stringify(before) && before.q === WORD && before.kind === `sx-k-${kind || 'all'}`, { before, after: await state() });
        check(where, '「戻る」で、広げた行の数のまま', after.rows === rowsBefore, { rowsBefore, after });
        check(where, '「戻る」で、離れたときの位置へ', Math.abs(after.y - yBefore) <= 3, { yBefore, after });
        // フォーカスは、位置を戻し終えて、ページが止まってから置く
        await page.waitForFunction(h => document.activeElement.getAttribute('href') === h, href, { timeout: 4000 }).catch(() => undefined);
        const focus = await page.evaluate(() => document.activeElement.getAttribute('href'));
        check(where, '「戻る」で、開いた行にフォーカスがある', focus === href, { focus, href });
        // 新しく同じことばで来たとき（リンク）は、最初の行の数から
        await page.evaluate(() => {
          window.location.hash = 'home';
        });
        await page.waitForSelector('section.view[data-view="home"]');
        await page.evaluate(w => {
          window.location.hash = 'search/' + encodeURIComponent(w);
        }, WORD);
        await page.waitForSelector('section.view[data-view="search"]');
        await grp.locator('.sx-more').waitFor({ timeout: 10000 }).catch(() => undefined);
        check(where, '新しく来たときは、最初の行の数から', (await grp.locator('.sx-rows > li').count()) < rowsBefore, await grp.locator('.sx-rows > li').count());
      }
      check(where, 'ページのエラーがない', errors.length === 0, errors);
      await context.close();
    }
  }
}

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：行の札と状態、読み上げの名前 */
async function calls(R) {
  for (const size of SIZES) {
    const { where, page, go, dayAt, dl, AI_T, CLOSED_T, COMMENT_T, tour, done } = await openCalls(R, size);
    // 行き先で見分ける：政策の動きは #updates/…、法案と予算の案件は #watch/…
    const rowOf = async (word, t, kind = 'updates') => {
      await go('search/' + encodeURIComponent(word));
      await page.waitForSelector('#v-search a.k-go', { timeout: 8000 }).catch(() => undefined);
      // 法案と予算の案件のファイルは、最初の画面のあとに届くことがある
      if (kind === 'watch') await page.waitForSelector('#v-search a.k-go[href^="#watch/"]', { timeout: 8000 }).catch(() => undefined);
      // left：行の左（いつまで・段階・日付）、st：段階の印のことば（公募・意見募集のきょうの状態か、いまの段階）、dots：段階の点の数、c：題の下の1行
      const rows = await page.locator('#v-search .sx-rows > li').evaluateAll(ls =>
        ls.map(li => {
          const seen = sel => {
            const el = li.querySelector(sel);
            if (!el) return '';
            const c = el.cloneNode(true);
            for (const x of c.querySelectorAll('.sr')) x.remove();
            return c.textContent;
          };
          return {
            t: li.querySelector('.sx-t').textContent,
            ai: !!li.querySelector('.sx-t + .up-ai'),
            left: seen('.sx-when'),
            due: seen('.sx-when .k-days'),
            c: seen('.sx-c'),
            st: seen('.sx-when .sg .up-st, .sx-when .sg .sg-w'),
            dots: li.querySelectorAll('.sx-when .sg-d i').length,
            href: li.querySelector('a.k-go').getAttribute('href')
          };
        })
      );
      return rows.find(r => r.t.startsWith(t) && r.href.startsWith(`#${kind}/`)) || null;
    };
    const rAi = await rowOf('AI題テスト', AI_T);
    const rClosed = await rowOf('テストの補助金', CLOSED_T);
    // 公募・意見募集の状態は、政策の動きのカードと同じ札（「意見募集中」「公募は終了」）と、締切の日付の1行。段階の点も並べる
    check(where, 'さがす：AIが書いた題の行に「AI要約」、受付中なら状態の札と締切の日', !!rAi && rAi.ai && rAi.st === '意見募集中' && rAi.dots >= 2 && rAi.due === 'あと3日' && rAi.left.includes(`${dl(dayAt(3))}まで`), rAi);
    check(where, 'さがす：締切を過ぎた公募の行は「公募は終了」の札と締め切られた日（受付中とは言わない）', !!rClosed && !rClosed.ai && rClosed.st === '公募は終了' && rClosed.c.includes(`${dl(dayAt(-3))}で締め切られました`) && rClosed.due === '' && !NOW_WORDS.test(rClosed.left + rClosed.c), rClosed);
    // 法案と予算の案件の行：題を写した動きがAIの題なら札。いまの段階が意見募集なら、ウォッチの案件の札と同じく、きょうの状態と日付（「いま：意見募集」と言わない）
    const mAi = await rowOf('AI題テスト', AI_T, 'watch');
    const mClosed = await rowOf('テストの告示案', COMMENT_T, 'watch');
    check(where, 'さがす：AIが書いた動きから題を写した案件の行に「AI要約」と、意見募集中の札・締切の日', !!mAi && mAi.ai && mAi.st === '意見募集中' && mAi.due === 'あと3日' && mAi.left.includes(`${dl(dayAt(3))}まで`) && !(mAi.left + mAi.c).includes('いま：'), mAi);
    check(where, 'さがす：締切を過ぎた意見募集の段階にある案件の行は「意見募集は終了」の札と締め切られた日（「いま：意見募集」と言わない）', !!mClosed && !mClosed.ai && mClosed.st === '意見募集は終了' && mClosed.c.includes(`${dl(dayAt(-1))}で締め切られました`) && mClosed.due === '' && !(mClosed.left + mClosed.c).includes('いま：') && !NOW_WORDS.test(mClosed.left + mClosed.c), mClosed);
    await tour('search/' + encodeURIComponent('AI題テスト'), '#v-search a.k-go');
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
      await page.waitForSelector('#v-search a.k-go', { timeout: 15000 });
      const rows = await page.locator('#v-search .sx-rows > li').evaluateAll(ls => ls.map(li => ({ href: decodeURIComponent(li.querySelector('a.k-go').getAttribute('href') || ''), t: li.querySelector('.sx-t').textContent })));
      const mRow = rows.findIndex(r => r.href === `#watch/${going.id}`);
      if (mRow >= 0) {
        const [mk] = await markOf(`#v-search .sx-rows > li >> nth=${mRow} >> .sg`);
        check(where, `さがすの行：「${going.title}」の案件の行は、段階の線と同じことばと点`, !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join() && /進めている/.test(mk.sr), mk);
      } else check(where, `さがすの行：「${going.title}」でさがすと、案件の行が出る`, false, rows.slice(0, 5));
      const { top } = newestOf(going);
      if (top) {
        const uRow = rows.findIndex(r => r.href === `#updates/${top.id}`);
        if (uRow >= 0) {
          const [mk] = await markOf(`#v-search .sx-rows > li >> nth=${uRow} >> .sg`);
          check(where, 'さがすの行：案件のいちばん新しい動きの行も、段階の線と同じことばと点', !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join(), mk);
        } else skip(where, 'さがすの行：案件のいちばん新しい動きの行も、段階の線と同じことばと点', `「${going.title}」でさがした結果に、${top.id} の行が無い`);
      }
    }
    await done();
  }
}

/** 「AI要約」の札：AIが書いた題は題のすぐあと。題が発表元のままなら、題には付けず、抜き出した要約（AIが書いた文）のあとに、札の説明へのリンクで */
async function marks(R) {
  const { browser, data, today } = R;
  const base = { sourceId: 'syn', firstSeen: `${today}T00:00:00.000Z`, date: today, theme: data.budget.use[0].theme, ministry: '確認省', importance: 60, type: 'system' };
  const make = (id, x) => ({ ...base, id, links: [{ name: '発表', url: `https://www.example.go.jp/${id}` }], ...x });
  const WORD = 'ぬりえ';
  const items = [
    make('syn:s-ai', { title: `${WORD}の題をAIが書いた動き`, originalTitle: '正式な名前', summary: 'AIが書いた要約。', enriched: 'ai' }),
    make('syn:s-own', { title: '発表元の題のままの動き', originalTitle: '発表元の題のままの動き', summary: `${WORD}のことを、AIが書いた要約。`, enriched: 'ai' }),
    make('syn:s-rule', { title: '人と規則だけの動き', summary: `${WORD}のことを、発表元が書いた文。`, enriched: 'rules' })
  ];
  for (const size of SIZES) {
    const where = `さがすのAIの札/${size.name}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (!url.endsWith('/data/updates/latest.json')) return route.continue();
      const res = await route.fetch();
      const j = await res.json();
      return route.fulfill({ response: res, json: { ...j, items: [...items, ...j.items] } });
    });
    const page = await context.newPage();
    await page.goto(BASE + '#search/' + encodeURIComponent(WORD));
    await page.waitForSelector('#sx-s-updates .sx-rows > li');
    const rows = await page.locator('#sx-s-updates .sx-rows > li').evaluateAll(ls =>
      Object.fromEntries(
        ls.map(li => [
          decodeURIComponent(li.querySelector('a.k-go').getAttribute('href')).slice('#updates/'.length),
          { title: li.querySelectorAll('.k-go .up-ai').length, text: [...li.querySelectorAll('.sx-x .up-ai')].map(a => a.getAttribute('href')), all: li.querySelectorAll('.up-ai').length }
        ])
      )
    );
    const [ai, own, rule] = items.map(u => rows[u.id] || {});
    check(where, 'AIが書いた題には、題のすぐあとに札', ai.title === 1 && ai.all === 1, ai);
    check(where, '題が発表元のままなら、題に札を付けず、抜き出したAIの要約のあとに、札の説明へのリンクで付ける', own.title === 0 && own.all === 1 && own.text.join() === '#about/about-rules', own);
    check(where, 'AIが書いていない文には、札を付けない', rule.all === 0, rule);
    await context.close();
  }
}

/**
 * ことばの欄と日本語入力（Chromium の IME の命令 Input.imeSetComposition・insertText で、入力方法を動かす）：
 * 変換しているあいだは、欄に字を出すだけ（さがさない・アドレスを書かない・「ありませんでした」と言わない・読み上げない）。
 * 確定したら、1回でさがし、件数を1回だけ読み上げる
 */
async function ime(R) {
  const { browser } = R;
  for (const [width, height] of [
    [1440, 900],
    [390, 844]
  ]) {
    const where = `さがすの日本語入力/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.goto(BASE + '#search');
    await page.waitForSelector('#sx-land');
    await page.locator('#sxQ').focus();
    await page.evaluate(() => {
      window.__said = [];
      const el = document.querySelector('#v-search > [role="status"]');
      new MutationObserver(() => el.textContent.trim() && window.__said.push(el.textContent.trim())).observe(el, { childList: true, characterData: true, subtree: true });
    });
    const now = () =>
      page.evaluate(() => ({
        shown: document.getElementById('sxQ').value,
        hash: location.hash,
        band: document.querySelector('.sx-band .k-ans').textContent.replace(/[\s\u200b]+/g, ''),
        land: !!document.getElementById('sx-land'),
        said: window.__said.length
      }));
    const first = await now();
    const cdp = await context.newCDPSession(page);
    const seen = [];
    for (const t of ['こ', 'こそ', 'こそだて', '子育て']) {
      await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
      await page.waitForFunction(v => document.getElementById('sxQ').value === v, t);
      // アドレスを書くまで（0.4秒）と、読み上げるまで（0.9秒）より長く待つ
      if (t === 'こそだて') await page.waitForTimeout(1300);
      seen.push(await now());
    }
    check(
      where,
      '変換しているあいだは、欄に字を出すだけで、さがさない・アドレスを書かない・「ありませんでした」と言わない・読み上げない',
      seen.map(x => x.shown).join() === 'こ,こそ,こそだて,子育て' && seen.every(x => x.hash === first.hash && x.band === first.band && x.land && x.said === 0),
      { first, seen }
    );
    await cdp.send('Input.insertText', { text: '子育て' });
    await page.waitForFunction(() => location.hash === '#search/' + encodeURIComponent('子育て'), null, { timeout: 8000 }).catch(() => undefined);
    await page.waitForFunction(() => window.__said.some(t => t.includes('件見つかりました')), null, { timeout: 15000 }).catch(() => undefined);
    const done = await now();
    const said = await page.evaluate(() => window.__said);
    check(where, '確定したら、そのことばでさがす（アドレスと帯の1文も）', done.shown === '子育て' && done.hash === '#search/' + encodeURIComponent('子育て') && done.band.startsWith('「子育て」に合うものは、') && !done.land, done);
    check(where, '読み上げるのは、確定したことばだけ', said.length > 0 && said.every(t => t.startsWith('子育て：')), said);
    await context.close();
  }
}

/** 受付中の補助金をまださがせていないとき、「制度・補助金」の1文は、人が確かめた制度のうちの数だと、はじめに言う */
async function held(R) {
  const { browser } = R;
  for (const width of [1440, 390]) {
    const where = `さがす：補助金を読み込めない/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) && !/jgrants[^/]*\.json/.test(route.request().url()) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const [word, end] of [
      ['介護', '件。'],
      ['防衛', 'ありませんでした。']
    ]) {
      await page.goto(BASE + '#search/q=' + encodeURIComponent(word) + '&k=programs');
      const want = `人が確かめた制度のうち、「${word}」に合うものは、`;
      const read = () => page.evaluate(() => (document.querySelector('.sx-band .k-ans')?.textContent ?? '').replace(/[\s\u200b]+/g, ''));
      await page.waitForFunction(w => (document.querySelector('.sx-band .k-ans')?.textContent ?? '').replace(/[\s\u200b]+/g, '').startsWith(w), want, { timeout: 15000 }).catch(() => undefined);
      const got = await read();
      check(where, `「${word}」：人が確かめた制度のうち、と言う（「${word}に合う人」とは読ませない）`, got.startsWith(want) && got.endsWith(end), got);
    }
    await context.close();
  }
}

module.exports = { back, calls, stages, marks, ime, held };
