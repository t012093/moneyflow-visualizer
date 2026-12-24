/*
 * 部分「keep」：保存。保存できないとき・同じブラウザーのほかのタブ・扱えない日時が保存されているとき。
 */
const fs = require('fs');
const path = require('path');
const cases = require('../lib/cases.cjs');
const { STEP } = require('../lib/steps.cjs');
const { BASE, SHOTS, SIZES, check, skip, upFill } = require('../lib/kit.cjs');
/* ---------- 保存できないとき（保存を止める設定・空きがない）：変えたところでそう言い、「保存しました」と言わない。左下の印から、何が残っていないかと「ファイルに保存」 ---------- */
async function saving(R) {
  const { browser, data, today } = R;
  const where = '保存できないとき';
  console.log(`\n== ${where} ==`);
  const blockers = {
    // 保存を止める設定：localStorage にふれるだけで断られる
    blocked: () => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        }
      });
    },
    // 空きがない：読めるが、書くと断られる
    full: () => {
      Storage.prototype.setItem = function () {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      };
    }
  };
  const target = data.programs.find(p => p.apply && p.apply.draft && p.status !== 'closed' && !(p.deadline && p.deadline < today));
  for (const [mode, size, scheme] of [
    ['blocked', SIZES[0], 'light'],
    ['blocked', SIZES[1], 'dark'],
    ['full', SIZES[0], 'dark'],
    ['full', SIZES[1], 'light']
  ]) {
    const at = `${mode === 'blocked' ? '保存を止める設定' : '空きがない'}・${size.name}・${scheme}`;
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP', acceptDownloads: true });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    await context.addInitScript(blockers[mode]);
    // 作った場合で確かめるあいだは、そのページになる（申請の準備）
    let page = await context.newPage();
    const mainPage = page;
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    const go = async view => {
      await page.evaluate(v => (window.location.hash = v), view);
      await page.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
    };
    await page.goto(BASE + '#me');
    await page.waitForSelector('section.view[data-view="me"]');
    check(where, `${at}：何も変えないうちは、印を出さない`, (await page.locator('.keep-mark').count()) === 0 && (await page.locator('.keep-note').count()) === 0, undefined);
    await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
    await page.waitForSelector('.keep-mark');
    const me = await page.locator('#v-me').innerText();
    check(
      where,
      `${at}：マイページ：設定のところで、保存できていないと言い、「保存しました」と言わない`,
      (await page.locator('#v-me .keep-note').innerText()).includes('この設定は、このブラウザーに保存できていません。このタブを閉じると消えます。') && !me.includes('保存しました') && (await page.locator('#v-me .keep-note button:has-text("ファイルに保存")').count()) === 1,
      me.slice(0, 300)
    );
    check(where, `${at}：保存する場所の欄も、いまは保存できていないと言う`, (await page.locator('#v-me .fd-store-p').innerText()).includes('いまは、このブラウザーに保存できていません（設定）'), await page.locator('#v-me .fd-store-p').innerText());
    // 左下の小さな印：押すと、何が残っていないかと「ファイルに保存」
    const mark = page.locator('.keep-mark');
    check(where, `${at}：左下の印「保存できていません」（はじめは閉じている）`, (await mark.innerText()).includes('保存できていません') && (await mark.getAttribute('aria-expanded')) === 'false' && (await page.locator('.keep-pane').isHidden()), undefined);
    const box = await mark.boundingBox();
    const tabTop = size.width < STEP.words ? await page.locator('.tabbar').evaluate(e => e.getBoundingClientRect().top) : size.height;
    check(where, `${at}：印は画面の中で、下のタブにかからない`, !!box && box.x >= 0 && box.y + box.height <= tabTop + 0.5, { box, tabTop });
    await mark.click();
    const pane = await page.locator('.keep-pane').innerText();
    check(where, `${at}：印を押すと、何が残っていないかと「ファイルに保存」`, (await mark.getAttribute('aria-expanded')) === 'true' && pane.includes('保存できていないもの：設定') && (await page.locator('.keep-pane button:has-text("ファイルに保存")').count()) === 1, pane);
    /** フォーカスのある所：印か、開いた中の「ファイルに保存」か */
    const focusAt = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        if (!a) return '';
        if (a.classList.contains('keep-mark')) return 'mark';
        return a.closest('.keep-pane') && a.textContent.trim() === 'ファイルに保存' ? 'save' : a.tagName + ':' + a.textContent.trim().slice(0, 20);
      });
    check(where, `${at}：印を押して開くと、フォーカスは中の「ファイルに保存」へ`, (await focusAt()) === 'save', await focusAt());
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `unsaved-${mode}-${size.name}-${scheme}.png`) });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.keep-pane button:has-text("ファイルに保存")')]);
    const saved = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(where, `${at}：印からファイルに保存すると、このタブの中身が入る`, saved.app === 'yukue' && saved.profile.kind === 'biz' && /^yukue-settings-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    check(where, `${at}：保存したことを、印の中で言う`, (await page.locator('.keep-pane .keep-msg').innerText()).startsWith('ファイルに保存しました'), await page.locator('.keep-pane .keep-msg').innerText());
    await page.keyboard.press('Escape');
    check(where, `${at}：Esc で閉じ、印にフォーカスを戻す`, (await page.locator('.keep-pane').isHidden()) && (await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('keep-mark'))), undefined);
    // キーボードだけで：Enter で開くと中へ。印と「ファイルに保存」は、Tab で隣どうし（開いた中身は、文書の順で印のすぐあと）
    await page.keyboard.press('Enter');
    const kOpen = await focusAt();
    await page.keyboard.press('Shift+Tab');
    const kBack = await focusAt();
    await page.keyboard.press('Tab');
    const kNext = await focusAt();
    check(where, `${at}：キーボード：Enter で開くと「ファイルに保存」へ。Shift+Tab で印、Tab でまた「ファイルに保存」`, kOpen === 'save' && kBack === 'mark' && kNext === 'save', { kOpen, kBack, kNext });
    await page.keyboard.press('Escape');
    // 開いたまま、キーボードでページの部品へもどると閉じる（開いた中身が、フォーカスした所を隠さない）
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    const left = await page.evaluate(() => ({
      out: !!document.activeElement && document.activeElement !== document.body && !document.activeElement.closest('.keep'),
      hidden: document.querySelector('.keep-pane').hidden,
      expanded: document.querySelector('.keep-mark').getAttribute('aria-expanded')
    }));
    check(where, `${at}：開いたまま、キーボードでページの部品へ移ると閉じる（開いた中身が、フォーカスした所を隠さない）`, left.out && left.hidden && left.expanded === 'false', left);
    // ウォッチ：足したところで言う
    await go('watch');
    const watchedId = ((await page.locator('#v-watch .w-start button[id^="wa-"]').first().getAttribute('id')) || '').slice(3);
    await page.locator('#v-watch .w-start button[id^="wa-"]').first().click();
    await page.waitForSelector('#v-watch .keep-note');
    check(where, `${at}：ウォッチ：保存できていないと言う`, (await page.locator('#v-watch .keep-note').innerText()).includes('ウォッチは、このブラウザーに保存できていません。') && !(await page.locator('#v-watch').innerText()).includes('保存しました'), undefined);
    await mark.click();
    check(where, `${at}：印の中は、設定・ウォッチ`, (await page.locator('.keep-pane').innerText()).includes('保存できていないもの：設定・ウォッチ'), await page.locator('.keep-pane').innerText());
    await mark.click();
    // 政策の動き：押した「ウォッチする」が「ウォッチ中（このタブだけ）」になり、すぐあとに1行と「ファイルに保存」（ボタンの説明として読み上げる）
    {
      await go('updates');
      // まだウォッチしていない項目（押すと「ウォッチ中」の印が付くので、id で押さえておく）
      const rowId = await page.locator('#v-updates article.up:not(:has(.w-on))').first().getAttribute('id');
      const row = page.locator(`[id="${rowId}"]`);
      await row.locator('.up-h').click();
      const wb = row.locator('.up-acts button[aria-pressed="false"]:has-text("ウォッチする")').first();
      await wb.click();
      const wbNow = row.locator('.up-acts button[aria-pressed="true"]').first();
      const label = ((await wbNow.innerText().catch(() => '')) || '').trim();
      const desc = await wbNow.getAttribute('aria-describedby').catch(() => null);
      const descText = desc ? await page.locator(`[id="${desc}"]`).innerText().catch(() => '') : '';
      const note = row.locator('.up-acts .keep-note.keep-in');
      check(
        where,
        `${at}：政策の動き：押したボタンは「ウォッチ中（このタブだけ）」。すぐあとに、保存できていないと1行と「ファイルに保存」`,
        label === 'ウォッチ中（このタブだけ）' && descText === 'ウォッチの変更は、このブラウザーに保存できていません。このタブを閉じると消えます。' && (await note.locator('button:has-text("ファイルに保存")').count()) === 1,
        { label, descText }
      );
      // 同じ並びのほかのボタン（お金の流れで見る など）より後ろ、並びの最後の行に、幅いっぱいで出す
      const order = await row.locator('.up-acts').evaluate(el => {
        const kids = [...el.children].filter(c => c.getClientRects().length);
        const n = el.querySelector('.keep-note');
        const nb = n.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return { last: kids.every(c => c === n || c.getBoundingClientRect().bottom <= nb.top + 1), full: Math.abs(nb.width - inner) <= 2, w: nb.width, inner };
      });
      check(where, `${at}：政策の動き：その1行は、ボタンの並びの最後の行に幅いっぱいで出る`, order.last && order.full, order);
      if (SHOTS) await row.screenshot({ path: path.join(SHOTS, `unsaved-watch-button-${mode}-${size.name}-${scheme}.png`) });
    }
    // 政策の動き：同じ並びの2つのボタン（「ウォッチする」「締切をウォッチ」）を押しても、知らせと「ファイルに保存」は並びの最後に1つだけ。
    // 「（このタブだけ）」は、押したかどうかではなく、保存されている中身とのちがいで決まる（閉じて開き直しても、画面を離れてもどっても同じ）
    {
      // データの日より先に締切のある動きが無ければ、締切のある実際の動きを写して締切を10日あとにしたもの（cases.cjs の deadlineUpdate）を答える、
      // 同じ保存の止め方の、作った場合の文脈で見る
      const twoReal = cases.real(data.updates.items.find(u => !u.noise && u.deadline && u.deadline >= today));
      const twoC = twoReal ? null : cases.deadlineUpdate(data, today, 10);
      const two = twoReal || (twoC && twoC.item);
      cases.ran(where, `${at}：政策の動き：2つのボタン（ウォッチする・締切をウォッチ）を押しても、1行は1つ`, two, `${today} より先に締切のある動きが、データに無い`, twoC && twoC.from);
      const twoOwn = twoC ? await cases.open(browser, BASE, { files: twoC.files, init: blockers[mode], options: { viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' } }) : null;
      if (twoOwn) {
        page = twoOwn.page;
        page.on('pageerror', e => pageErrors.push(String(e)));
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
      }
      if (!two) check(where, `${at}：政策の動き：2つのボタン（作った場合）：データから、作るもとの動きが見つかる`, false, undefined);
      if (two) {
        await go('updates');
        await upFill(page, two.title);
        const row = page.locator(`[id="up-${two.id}"]`);
        const openRow = async () => {
          if (!(await row.locator('.up-body').count())) await row.locator('.up-h').click();
        };
        await openRow();
        for (const name of ['ウォッチする', '締切をウォッチ']) {
          const b = row.locator(`.up-acts button[aria-pressed="false"]:has-text("${name}")`);
          if (await b.count()) await b.first().click();
        }
        const look = async () => ({
          labels: (await row.locator('.up-acts button[aria-pressed="true"]').allInnerTexts()).map(t => t.trim()),
          notes: await row.locator('.up-acts .keep-note').count(),
          saves: await row.locator('.up-acts button:has-text("ファイルに保存")').count()
        });
        const want = v => v.labels.length === 2 && v.labels.every(l => l === 'ウォッチ中（このタブだけ）') && v.notes === 1 && v.saves === 1;
        const v1 = await look();
        check(where, `${at}：政策の動き：同じ並びの2つを押しても、保存できていない1行と「ファイルに保存」は1つだけ`, want(v1), v1);
        await row.locator('.up-h').click();
        // たたんだ行の印も、開いた中のボタンと同じく「（このタブだけ）」と朱の点
        const badge = { text: (await row.locator('.up-hw .w-on').innerText()).trim(), dot: await row.locator('.up-hw .w-on .keep-dot').count() };
        check(where, `${at}：政策の動き：たたんだ行の印も「ウォッチ中（このタブだけ）」`, badge.text === 'ウォッチ中（このタブだけ）' && badge.dot === 1, badge);
        await openRow();
        const v2 = await look();
        check(where, `${at}：政策の動き：項目を閉じて開き直しても「ウォッチ中（このタブだけ）」と1行のまま`, want(v2), v2);
        await go('home');
        await go('updates');
        await upFill(page, two.title);
        await openRow();
        const v3 = await look();
        check(where, `${at}：政策の動き：ほかの画面へ行ってもどっても同じ`, want(v3), v3);
        if (SHOTS) await row.screenshot({ path: path.join(SHOTS, `unsaved-watch-two-${mode}-${size.name}-${scheme}.png`) });
        await upFill(page, '');
      }
      if (twoOwn) {
        await twoOwn.context.close();
        page = mainPage;
      }
    }
    // お金の流れ：「この分野の補助金を待ち受ける」を押すと、チェックの印のかわりに朱の点と「（このタブだけ）」。すぐあとに1行と「ファイルに保存」
    {
      await go('flow/social');
      await page.click('.detail button.qbtn:has-text("この分野の補助金を待ち受ける")');
      await page.waitForSelector('.detail .chk li');
      const li = page.locator('.detail .chk li').first();
      const line = (await li.innerText()).replace(/\s+/g, '');
      const link = page.locator('.detail .chk li button.lnk');
      const desc = await link.getAttribute('aria-describedby');
      check(
        where,
        `${at}：お金の流れ：待ち受けは「（このタブだけ）」と言い、チェックの印を出さない。すぐあとに1行と「ファイルに保存」。フォーカスは「ウォッチで見る」`,
        line === '「社会保障の補助金」を待ち受けています（このタブだけ）。ウォッチで見る' &&
          !(await li.getAttribute('class')) &&
          (await li.locator('.keep-dot').count()) === 1 &&
          !!desc &&
          (await page.locator(`[id="${desc}"]`).innerText()) === 'この待ち受けは、このブラウザーに保存できていません。このタブを閉じると消えます。' &&
          (await page.locator('.detail .keep-note button:has-text("ファイルに保存")').count()) === 1 &&
          (await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim())) === 'ウォッチで見る',
        line
      );
      if (SHOTS) await page.locator('.detail').screenshot({ path: path.join(SHOTS, `unsaved-flow-stand-${mode}-${size.name}-${scheme}.png`) });
      await go('updates');
      await go('flow/social');
      await page.waitForSelector('.detail .chk li');
      const back = (await page.locator('.detail .chk li').first().innerText()).replace(/\s+/g, '');
      check(
        where,
        `${at}：お金の流れ：ほかの画面へ行ってもどっても「（このタブだけ）」と1行・「ファイルに保存」のまま`,
        back === '「社会保障の補助金」を待ち受けています（このタブだけ）。ウォッチで見る' && (await page.locator('.detail .keep-note').count()) === 1 && (await page.locator('.detail .keep-note button:has-text("ファイルに保存")').count()) === 1,
        back
      );
    }
    // チャット：答えで足したのに保存できないときは、知らせる約束をせず、保存できなかったと言い、答えの下に「ファイルに保存」
    {
      const dockOpen = async () => {
        if (await page.locator('#shell.dock-open').count()) return;
        if (size.width < STEP.words) await page.click('.tabbar button');
        else await page.click('.hdr .btn-ai');
        await page.waitForSelector('#shell.dock-open');
      };
      const askDock = async q => {
        await dockOpen();
        const before = await page.locator('.dock .msg.ai').count();
        await page.fill('#q', q);
        await page.keyboard.press('Enter');
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelector('.dock .msgs[aria-busy="false"]'), before, { timeout: 15000 });
        const last = page.locator('.dock .msg.ai').last();
        return { text: await last.locator('.bub').last().innerText(), save: await last.locator('.keep-chat button:has-text("ファイルに保存")').count() };
      };
      const NOT_STORED = 'ただし、このブラウザーに保存できませんでした。このタブを閉じると消えます。';
      // かぶさって開いているあいだは、左下の印にも触れない（うしろの画面と同じ）
      if (size.width < STEP.dock) {
        await dockOpen();
        const k = await page.evaluate(() => [...document.querySelectorAll('.keep, .keep-float')].map(el => el.inert));
        check(where, `${at}：チャット：かぶさって開いているあいだ、左下の印にも触れない（inert）`, k.length === 2 && k.every(Boolean), k);
      }
      const mt = data.matters && data.matters.items.find(x => x.id !== watchedId && x.title);
      if (mt) {
        const a = await askDock(`「${mt.title}」が決まったら教えて`);
        check(
          where,
          `${at}：チャット：案件を足したのに保存できないときは「ウォッチとホームに出します」と言わず、保存できなかったと言い、答えの下に「ファイルに保存」`,
          a.text.startsWith(`ウォッチに足しました：「${mt.title}」`) && a.text.endsWith(NOT_STORED) && !a.text.includes('ウォッチとホームに出します') && a.save === 1,
          a
        );
        if (SHOTS) await page.locator('.dock').screenshot({ path: path.join(SHOTS, `unsaved-chat-${mode}-${size.name}-${scheme}.png`) });
        // もう一度頼む：すでにウォッチしているが、このタブの中だけ。知らせる約束は言わない
        const a2 = await askDock(`「${mt.title}」が決まったら教えて`);
        check(
          where,
          `${at}：チャット：もう一度頼んでも（すでにウォッチしている）、このタブの中だけなら約束を言わず、保存できなかったと言い、「ファイルに保存」`,
          a2.text.startsWith(`「${mt.title}」は、すでにウォッチしています。`) && a2.text.endsWith(NOT_STORED) && !a2.text.includes('ウォッチとホームに出します') && a2.save === 1,
          a2
        );
      } else skip(where, `${at}：チャット：案件を足したのに保存できないとき`, 'データに、ウォッチしていない案件が無い');
      const b = await askDock('省エネの補助金が出たら教えて');
      check(where, `${at}：チャット：待ち受けも同じ`, b.text.startsWith('待ち受けに足しました：「省エネの補助金」') && b.text.endsWith(NOT_STORED) && !b.text.includes('ウォッチとホームに出します') && b.save === 1, b);
      const b2 = await askDock('省エネの補助金を待ち受けたい');
      check(
        where,
        `${at}：チャット：近い条件で待ち受けているときも、このタブの中だけなら同じ`,
        b2.text.startsWith('すでに、近い条件で待ち受けています：「省エネの補助金」') && b2.text.endsWith(NOT_STORED) && !b2.text.includes('ウォッチとホームに出します') && b2.save === 1,
        b2
      );
      await page.click('.dock .icon-btn');
      await page.waitForSelector('#shell:not(.dock-open)');
    }
    // 制度をさがす：「例でためす」と「締切をウォッチ」の画面でも言う（保存できていないものの呼び名を並べる）
    await go('find');
    check(where, `${at}：制度をさがす：設定・ウォッチは保存できていないと言う`, (await page.locator('#v-find .keep-note').innerText()).includes('設定・ウォッチは、このブラウザーに保存できていません。このタブを閉じると消えます。'), await page.locator('#v-find .keep-note').innerText().catch(() => ''));
    // 申請の準備：段階を進めたところで言う。データの日に受付中で下書きのある制度が無ければ、作った制度を答える、
    // 同じ保存の止め方の、作った場合の文脈で（scripts/lib/cases.cjs）
    const applyC = cases.real(target) ? null : cases.openDraftProgram(data, today);
    const applyT = applyC ? applyC.item : target;
    cases.ran(where, `${at}：申請の準備：保存できていないと言う`, applyT, `${today} に受付中で下書きのある制度が、データに無い`, applyC && applyC.from);
    const own = applyC ? await cases.open(browser, BASE, { files: applyC.files, init: blockers[mode], options: { viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' } }) : null;
    if (own) {
      page = own.page;
      page.on('pageerror', e => pageErrors.push(String(e)));
      await page.goto(BASE + '#me');
      await page.waitForSelector('section.view[data-view="me"]');
    }
    {
      await go('apply/' + applyT.id);
      await page.click('#v-apply .life button >> nth=1');
      await page.waitForSelector('#v-apply .keep-note');
      check(where, `${at}：申請の準備：この準備の記録は保存できていないと言う`, (await page.locator('#v-apply .keep-note').innerText()).includes('この準備の記録は、このブラウザーに保存できていません。'), undefined);
    }
    if (own) {
      await own.context.close();
      page = mainPage;
    }
    // キーボードで進んだ先が、左下の印に隠れない（ページの下は印の分あけ、それでも重なったら見える所まで動かす）
    {
      await go('updates');
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      const under = [];
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        const r = await page.evaluate(async () => {
          await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
          const el = document.activeElement;
          const mk = document.querySelector('.keep-mark');
          if (!el || el === document.body || !mk || el.closest('.keep, .keep-float, .hdr, .tabbar, .dock')) return null;
          const a = el.getBoundingClientRect();
          const b = mk.getBoundingClientRect();
          return a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right ? (el.textContent || el.tagName).trim().slice(0, 24) : null;
        });
        if (r) under.push(r);
      }
      check(where, `${at}：キーボードで進んだ先（60か所）が、左下の印に隠れない`, under.length === 0, under);
    }
    const m = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(where, `${at}：横にはみ出さない`, m <= 0, m);
    check(where, `${at}：ページは止まらない`, pageErrors.length === 0, pageErrors);
    await context.close();
  }
}

/* ---------- 同じブラウザーのタブ：書きかえはほかのタブにも出る。知らせが届いていないタブは、保存されている中身が見ていたものと
   ちがえば、まず画面をそれにして、押した操作はしない（前の画面に向けた操作を、いまの中身にしない）。足すだけの操作は、読み直して重ねる。
   「すべて消す」はほかのタブに届き、知らせが届いていないタブで押しても、消したものは戻らない ---------- */
async function tabs(R) {
  const { browser, data, today } = R;
  const where = 'ほかのタブ';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  // 申請の準備のタブ（G）の、受付中で下書きのある制度。データの日に無ければ、作った制度を、この文脈の制度のファイルに足して答える
  // （scripts/lib/cases.cjs。タブどうしが同じ保存を使うので、G だけを別の文脈にはできない。ほかのタブの確かめは、制度の一覧によらない）
  const gReal = cases.real(data.programs.find(p => p.apply && p.apply.draft && p.status !== 'closed' && !(p.deadline && p.deadline < today)));
  const gCase = gReal ? null : cases.openDraftProgram(data, today);
  await context.route('**/*', cases.serve(BASE, gCase ? gCase.files : {}));
  const open = async (view, deaf = false) => {
    const p = await context.newPage();
    // deaf：ほかのタブからの知らせ（storage）が、まだ届いていないタブ
    if (deaf) await p.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
    await p.goto(BASE + '#' + view);
    await p.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
    return p;
  };
  const go = async (p, view) => {
    await p.evaluate(v => (window.location.hash = v), view);
    await p.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
  };
  const stored = (p, key) => p.evaluate(k => JSON.parse(localStorage.getItem('yukue.' + k) || 'null'), key);
  /** しなかった操作の1行（components/Unsaved.tsx の STALE_LINE） */
  const STALE = 'ほかのタブで内容が変わったので、いまの内容を表示しました。もう一度操作してください。';
  /** 画面の左下の1行（その場所に1行がない操作のとき） */
  const floatSaid = p => p.locator('.keep-float .keep-stale-t').allInnerTexts();
  const kindOf = p => p.evaluate(() => {
    const b = document.querySelector('#v-me .chips[aria-labelledby="l-kind"] button[aria-pressed="true"]');
    return b ? b.textContent : '';
  });
  const a = await open('me');
  const b = await open('me');
  const c = await open('me', true);
  const errors = [];
  const watchErrors = p => p.on('pageerror', e => errors.push(String(e)));
  for (const p of [a, b, c]) watchErrors(p);
  // サーバーにつないでいない作りでは、AIに送る切りかえは出さない（送る先がない）。出していない切りかえの名前も言わない
  {
    const me = await a.locator('#v-me').innerText();
    check(where, 'サーバーなし：マイページに「設定の要約をAIに送る」を出さず、外に出ないと言う（出していない切りかえの名前は言わない）', (await a.locator('#pf-ai').count()) === 0 && me.includes('このサイトはAIのサーバーにつないでいないので、設定がこのブラウザーの外に出ることはありません。') && !me.includes('設定の要約をAIに送る'), undefined);
  }
  await a.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
  await b.waitForFunction(() => !!document.querySelector('#v-me .chips[aria-labelledby="l-kind"] button[aria-pressed="true"]'), null, { timeout: 5000 }).catch(() => undefined);
  check(where, '1つのタブで変えた設定は、ほかのタブにも出る', (await kindOf(b)) === '事業者', await kindOf(b));
  await b.selectOption('#pf-pref', '北海道');
  await a.waitForFunction(() => document.querySelector('#pf-pref') && document.querySelector('#pf-pref').value === '北海道', null, { timeout: 5000 }).catch(() => undefined);
  check(where, 'もう1つのタブで変えた項目も、もとのタブに出る（立場はそのまま）', (await a.locator('#pf-pref').inputValue()) === '北海道' && (await kindOf(a)) === '事業者', await a.locator('#pf-pref').inputValue());
  // 知らせが届いていないタブ（C）：はじめに押すと、保存されている中身を出すだけ（書かない）。それを見てから押すと、その中身に重ねて書く
  check(where, '（確かめの前提）知らせが届いていないタブは、まだ前のまま', (await kindOf(c)) === '', await kindOf(c));
  const pf0 = await stored(c, 'profile');
  await c.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("個人")');
  check(
    where,
    '知らせが届いていないタブで押すと、まず保存されている中身を出し（事業者・北海道）、押した操作はしない',
    JSON.stringify(await stored(c, 'profile')) === JSON.stringify(pf0) && (await kindOf(c)) === '事業者' && (await c.locator('#pf-pref').inputValue()) === '北海道',
    { kind: await kindOf(c), stored: await stored(c, 'profile') }
  );
  /** 設定の欄のいちばん下の1行（「保存しました」と、操作した項目が画面から消えたときの「しなかった」の1行） */
  const pfSaid = p => p.locator('#v-me section[aria-labelledby="fd-pf-h"] p.f-save').innerText();
  /** 設定の欄の「しなかった」の1行と、その場所（操作した項目の data-stale-at。欄のいちばん下なら bottom） */
  const pfLine = p =>
    p.evaluate(() =>
      [...document.querySelectorAll('#v-me section[aria-labelledby="fd-pf-h"] .keep-stale-t')].map(t => {
        const box = t.parentElement;
        const prev = box.previousElementSibling;
        const own = box.closest('[data-stale-at]');
        const at = box.classList.contains('f-save') ? 'bottom' : prev && prev.hasAttribute('data-stale-at') ? prev.getAttribute('data-stale-at') : own ? own.getAttribute('data-stale-at') : '?';
        return `${at}:${t.textContent}`;
      })
    );
  {
    const said = await pfLine(c);
    check(
      where,
      'しなかったことを、押した項目（立場）のすぐ下で1行で言う（「保存しました」とは言わない）',
      JSON.stringify(said) === JSON.stringify([`kind:${STALE}`]) && (await pfSaid(c)) === '' && (await c.locator('.keep-float .keep-stale-t').count()) === 0,
      said
    );
    if (SHOTS) await c.locator('#v-me section[aria-labelledby="fd-pf-h"]').screenshot({ path: path.join(SHOTS, 'tabs-stale-me-1440.png') });
  }
  await c.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("個人")');
  const pf1 = await stored(c, 'profile');
  check(where, 'それを見てから押すと書く。ほかのタブの値（都道府県）は消さない', pf1 && pf1.kind === 'person' && pf1.pref === '北海道', pf1);
  check(where, '書いたら、その1行は消え、「保存しました」', (await pfSaid(c)) === 'このブラウザーに保存しました' && (await c.locator('#v-me .keep-stale-t').count()) === 0, await pfSaid(c));
  // ウォッチ：A で足すと B に出る。C の「追う分野」は、はじめは中身を出すだけ。足すだけの操作（案件を足す）は、読み直して重ねる
  await go(a, 'watch');
  await go(b, 'watch');
  await go(c, 'watch');
  const mid = (await a.locator('#v-watch .w-start button[id^="wa-"]').first().getAttribute('id')).slice(3);
  await a.click(`[id="wa-${mid}"]`);
  await b.waitForFunction(() => !document.querySelector('#v-watch .w-start'), null, { timeout: 5000 }).catch(() => undefined);
  check(where, 'ウォッチ：1つのタブで足した案件は、ほかのタブにも出る', (await b.locator('#v-watch .w-start').count()) === 0, undefined);
  const follow = name => c.locator(`#w-follow .chips[aria-label="追う分野"] button:has-text("${name}")`);
  await follow('社会保障').click();
  const w0 = await stored(c, 'watch');
  check(where, 'ウォッチ：知らせが届いていないタブで押すと、まず足された案件を出し、追う分野は変えない', w0 && w0.matters.map(x => x.id).join() === mid && w0.follow.length === 0 && (await c.locator('#v-watch .w-start').count()) === 0, w0);
  check(where, 'ウォッチ：しなかったことを、画面の左下に1行で言う（その場所に1行がない操作）', JSON.stringify(await floatSaid(c)) === JSON.stringify([STALE]), await floatSaid(c));
  if (SHOTS) await c.screenshot({ path: path.join(SHOTS, 'tabs-stale-float-1440.png') });
  await follow('社会保障').click();
  const w1 = await stored(c, 'watch');
  check(where, 'ウォッチ：それを見てから押すと書く。ほかのタブの案件は消さない', w1 && w1.matters.map(x => x.id).join() === mid && w1.follow.length === 1, w1);
  check(where, 'ウォッチ：書いたら、左下の1行は消える', (await floatSaid(c)).length === 0, await floatSaid(c));

  // 「すべて消す」の前に、知らせが届かないタブを3つ開いておく（それぞれ、消す前の画面のまま押す）：
  // E：マイページで「個人」をえらんだまま／F：政策の動きで「ウォッチ中」を出したまま／G：申請の準備で答えを書いたまま
  const e = await open('me', true);
  const f = await open('updates', true);
  const target = gReal || gCase.item;
  cases.ran(where, '申請の準備（G）：知らせが届いていないタブで書いた答え', target, `${today} に受付中で下書きのある制度が、データに無い`, gCase && gCase.from);
  const g = await open('apply/' + target.id, true);
  for (const p of [e, f, g]) if (p) watchErrors(p);
  check(where, '（確かめの前提）E は「個人」をえらんでいる', (await kindOf(e)) === '個人', await kindOf(e));
  const fRow = f.locator('#v-updates article.up').first();
  await fRow.locator('.up-h').click();
  const fBtn = fRow.locator('.up-acts button[aria-pressed]').first();
  if ((await fBtn.getAttribute('aria-pressed')) !== 'true') await fBtn.click();
  check(where, '（確かめの前提）F は「ウォッチ中」を出している', (await fBtn.getAttribute('aria-pressed')) === 'true' && (await fBtn.innerText()).trim() === 'ウォッチ中', await fBtn.innerText());
  const ANS = '自家焙煎のコーヒー豆を、店頭とオンラインで販売しています。';
  if (g) {
    await g.click('#v-apply .life button:has-text("下書き")');
    await g.fill('#aq1', ANS);
    check(where, '（確かめの前提）G は答えを書いた（保存もした）', (await g.locator('#aq1').inputValue()) === ANS && JSON.stringify(await stored(g, 'apps')).includes(ANS), undefined);
    // A でもう1つの答えを変えると、G は知らせが届いていないまま。G でひな形の下書きを押すと、書かずに、押したところ（下書きの知らせの行）で1行。
    // それを見てから押すと、全部の欄を1回で書く
    const rec = async () => ((await stored(g, 'apps')) || {})[target.id] || null;
    const Q2 = ['常連のお客さまが増え、焙煎の量が足りません。', '焙煎機を入れかえ、量を2倍にします。', '通販の注文に、すぐ応えられるようにします。'];
    await go(a, 'apply/' + target.id);
    await a.fill('#aq2', Q2[0]);
    await g.evaluate(() => {
      const set = Storage.prototype.setItem;
      window.__writes = [];
      Storage.prototype.setItem = function (k, v) {
        window.__writes.push(k);
        return set.call(this, k, v);
      };
    });
    const gStatus = () => g.locator('#v-apply .apply-card [role="status"]').first().innerText();
    await g.click('#v-apply button:has-text("ひな形で下書きを作る")');
    const r0 = await rec();
    check(
      where,
      '下書き：知らせが届いていないタブでひな形を押すと、書かずに、いまの答えを出し、押したところで1行（「作りました」と言わない）',
      (await gStatus()) === STALE && r0 && Object.values(r0.draft || {}).every(v => !v) && (await g.locator('#aq2').inputValue()) === Q2[0] && (await floatSaid(g)).length === 0,
      { said: await gStatus(), draft: r0 && r0.draft }
    );
    if (SHOTS) await g.locator('#v-apply .apply-card').screenshot({ path: path.join(SHOTS, 'tabs-stale-draft-1440.png') });
    await g.evaluate(() => (window.__writes = []));
    await g.click('#v-apply button:has-text("ひな形で下書きを作る")');
    const r1 = await rec();
    const writes = await g.evaluate(() => window.__writes.filter(k => k === 'yukue.apps').length);
    check(
      where,
      '下書き：それを見てから押すと、全部の欄を1回で書く（1行は消える）',
      (await gStatus()).startsWith('ひな形で下書きを作りました') && r1 && target.apply.draft.parts.every(x => (r1.draft || {})[x.id]) && r1.q2 === Q2[0] && writes === 1 && (await g.locator('#v-apply .keep-stale-t').count()) === 0,
      { said: await gStatus(), writes, draft: r1 && Object.keys(r1.draft || {}) }
    );
    // 打った1字：A でまた変える。G で1字打つと、保存されている記録にその欄だけ重ねる（A の答えも、下書きも残る。1行は出さない）
    await a.fill('#aq2', Q2[1]);
    await g.locator('#aq1').press('End');
    await g.keyboard.type('x');
    const r2 = await rec();
    check(
      where,
      '打った1字は落とさない：知らせが届いていないタブで打っても、その欄だけを、いまの記録に重ねる（ほかのタブの答えも下書きも残る）',
      r2 && r2.q1 === ANS + 'x' && r2.q2 === Q2[1] && target.apply.draft.parts.every(x => (r2.draft || {})[x.id]) && (await g.locator('#aq1').inputValue()) === ANS + 'x' && (await g.locator('#aq2').inputValue()) === Q2[1] && (await g.locator('#v-apply .keep-stale-t').count()) === 0,
      r2 && { q1: r2.q1, q2: r2.q2 }
    );
    // 貼りつけた文も同じ
    await a.fill('#aq2', Q2[2]);
    await g.locator('#aq1').selectText();
    await g.keyboard.insertText(ANS);
    const r3 = await rec();
    check(where, '貼りつけた文も落とさない（ほかのタブの答えは残る）', r3 && r3.q1 === ANS && r3.q2 === Q2[2] && (await g.locator('#aq1').inputValue()) === ANS, r3 && { q1: r3.q1, q2: r3.q2 });
    // 段階：A が「提出」まで進めた。G は知らせが届いていないまま、答えを打ちつづける。打っている欄は消えず（段階は G のまま）、どの字も落ちない
    await a.click('#v-apply .life button:has-text("提出")');
    check(where, '（確かめの前提）A は「提出」の段階にした', ((await rec()) || {}).step === 3, (await rec()) && (await rec()).step);
    await g.locator('#aq1').press('End');
    await g.keyboard.type('こんにちは');
    const r4 = await rec();
    const gNow = await g.evaluate(() => ({
      focus: document.activeElement ? document.activeElement.id : '',
      cur: (document.querySelector('#v-apply .life [aria-current="step"]') || {}).textContent || '',
      lines: document.querySelectorAll('#v-apply .keep-stale-t').length + document.querySelectorAll('.keep-float .keep-stale-t').length
    }));
    check(
      where,
      'ほかのタブが段階を進めていても、打っている欄は消えず、続けて打った字も落ちない（段階は打っているタブのまま。1行は出さない）',
      r4 && r4.q1 === ANS + 'こんにちは' && r4.step === 2 && r4.q2 === Q2[2] && (await g.locator('#aq1').inputValue()) === ANS + 'こんにちは' && gNow.focus === 'aq1' && gNow.cur === '下書き' && gNow.lines === 0,
      { q1: r4 && r4.q1, step: r4 && r4.step, gNow }
    );
  }

  // A で「すべて消す」
  await go(a, 'me');
  await a.click('#v-me .fd-store button:has-text("すべて消す")');
  await a.click('#v-me .fd-store button:has-text("もう一度押すと、すべて消えます")');
  await b.waitForFunction(() => !!document.querySelector('#v-watch .w-start'), null, { timeout: 5000 }).catch(() => undefined);
  check(where, '「すべて消す」は、ほかのタブの画面からも消える', (await b.locator('#v-watch .w-start').count()) === 1 && (await b.locator('#w-follow button[aria-pressed="true"]').count()) === 0, undefined);
  /** 保存されている、設定・申請の準備・ウォッチ（「AIに聞く」の開け閉めは、ここでは見ない） */
  const nothing = p => p.evaluate(() => ['yukue.profile', 'yukue.apps', 'yukue.watch'].filter(k => localStorage.getItem(k) !== null));

  // E：消したことを知らないまま、えらんである「個人」を押す。何も書かず、消したあとの画面（何もえらんでいない）になる
  check(where, '（確かめの前提）E は、まだ消す前の画面', (await kindOf(e)) === '個人' && (await e.locator('#pf-pref').inputValue()) === '北海道', await kindOf(e));
  await e.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("個人")');
  check(
    where,
    '「すべて消す」のあと、知らせが届いていないタブで、えらんである立場を押しても、何も書かない。画面は消したあとの中身になる',
    (await nothing(e)).length === 0 && (await kindOf(e)) === '' && ((await e.locator('#pf-pref').count()) === 0 || (await e.locator('#pf-pref').inputValue()) === ''),
    { keys: await nothing(e), kind: await kindOf(e) }
  );
  check(where, '（E）しなかったことを、押した項目（立場）のすぐ下で1行で言う', JSON.stringify(await pfLine(e)) === JSON.stringify([`kind:${STALE}`]), await pfLine(e));
  // F：「ウォッチ中」を押す（はずす）。何も書かず、ボタンは「ウォッチする」に戻る
  check(where, '（確かめの前提）F は、まだ「ウォッチ中」', (await fBtn.getAttribute('aria-pressed')) === 'true', undefined);
  await fBtn.click();
  const fBtnNow = fRow.locator('.up-acts button[aria-pressed]').first();
  check(
    where,
    '「すべて消す」のあと、知らせが届いていないタブで「ウォッチ中」を押しても、残りのウォッチを書き戻さない。ボタンは「ウォッチする」',
    (await nothing(f)).length === 0 && (await fBtnNow.getAttribute('aria-pressed')) === 'false' && (await fBtnNow.innerText()).trim() === 'ウォッチする',
    { keys: await nothing(f), label: await fBtnNow.innerText() }
  );
  {
    const said = await fRow.locator('.up-acts .keep-stale-t').allInnerTexts();
    check(where, '（F）しなかったことを、押したボタンの並びの最後に1行で言う', JSON.stringify(said) === JSON.stringify([STALE]) && (await floatSaid(f)).length === 0, said);
    if (SHOTS) await fRow.screenshot({ path: path.join(SHOTS, 'tabs-stale-row-1440.png') });
  }
  // G：書いてある答えに1文字足す。何も書かず、申請の準備の記録は消えたまま（画面も、消したあとの中身）
  if (g) {
    await g.locator('#aq1').press('End');
    await g.keyboard.type('x');
    const aq = (await g.locator('#aq1').count()) ? await g.locator('#aq1').inputValue() : '';
    check(where, '「すべて消す」のあと、知らせが届いていないタブで答えを書き足しても、消した答えを書き戻さない。欄は空', (await nothing(g)).length === 0 && aq === '', { keys: await nothing(g), aq });
    const gTop = await g.locator('#v-apply .keep-stale-t').allInnerTexts();
    const gFocus = await g.evaluate(() => {
      const el = document.activeElement;
      return el ? { cur: el.getAttribute('aria-current'), inLife: !!el.closest('#v-apply .life') } : null;
    });
    check(where, '（G）しなかったことを、段階の線のすぐ下で1行で言い、フォーカスをいまの段階へ移す（打っていた欄は消えた）', JSON.stringify(gTop) === JSON.stringify([STALE]) && !!gFocus && gFocus.inLife && !!gFocus.cur, { gTop, gFocus });
    if (SHOTS) await g.screenshot({ path: path.join(SHOTS, 'tabs-stale-apply-1440.png') });
  }

  // C：消したことを知らないまま、追う分野を押す。はじめは消したあとの中身を出すだけ。それを見てから押すと、その分野だけを書く
  check(where, '（確かめの前提）C は、まだ消す前の中身', (await c.locator('#v-watch .w-start').count()) === 0, undefined);
  await follow('産業・エネルギー').click();
  check(where, '「すべて消す」のあと、知らせが届いていないタブで押しても、まず消したあとの中身を出し、何も書かない', (await nothing(c)).length === 0 && (await c.locator('#v-watch .w-start').count()) === 1, await nothing(c));
  check(where, '（C）しなかったことを、画面の左下に1行で言う', JSON.stringify(await floatSaid(c)) === JSON.stringify([STALE]), await floatSaid(c));
  await follow('産業・エネルギー').click();
  const w2 = await stored(c, 'watch');
  check(where, 'それを見てから押すと、その分野だけを書く（消した案件と分野は戻らない）', w2 && w2.matters.length === 0 && w2.follow.length === 1 && w1.follow[0] !== w2.follow[0], w2);
  await go(c, 'me');
  await c.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("団体")');
  const pf2 = await stored(c, 'profile');
  check(where, '「すべて消す」のあと、設定を書いても、消した都道府県は戻らない', pf2 && pf2.kind === 'npo' && pf2.pref === '', pf2);
  check(where, '申請の準備の記録も戻らない', (await c.evaluate(() => localStorage.getItem('yukue.apps'))) === null, undefined);
  const d = await open('watch');
  check(where, '新しいタブで開いても、消した案件は出ない', (await d.locator('#v-watch .w-start').count()) === 1, undefined);
  check(where, 'どのタブも止まらない', errors.length === 0, errors);
  await context.close();

  // 電話の幅（390px）：しなかったことの1行は、操作した項目のすぐ下で、画面の中に見える（欄のいちばん下の、画面の外ではなく）。
  // 打っていた欄が消えたとき（ほかのタブで、すべて消した）は、欄のいちばん下で言い、フォーカスもそこへ移す（ページの先頭に落とさない）
  {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', colorScheme: 'dark' });
    // 下書きのある制度を作ったときは、この文脈でも、それを足した制度のファイルで答える（上と同じ）
    await phone.route('**/*', cases.serve(BASE, gCase ? gCase.files : {}));
    const openP = async (view, deaf = false) => {
      const p = await phone.newPage();
      if (deaf) await p.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
      await p.goto(BASE + '#' + view);
      await p.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
      p.on('pageerror', e => errors.push(String(e)));
      return p;
    };
    const pa = await openP('me');
    await pa.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
    const pb = await openP('me', true);
    await pa.selectOption('#pf-pref', '秋田県');
    // 選ぶ欄が、画面の下のほう（下のタブのすぐ上）にあるところで選ぶ
    await pb.evaluate(() => {
      const sel = document.getElementById('pf-pref');
      const tab = document.querySelector('.tabbar');
      const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
      window.scrollBy(0, sel.getBoundingClientRect().bottom - room + 8);
    });
    await pb.selectOption('#pf-pref', '青森県');
    await pb.waitForTimeout(500);
    const seen = await pb.evaluate(() => {
      const t = document.querySelector('#v-me section[aria-labelledby="fd-pf-h"] .keep-stale-t');
      const tab = document.querySelector('.tabbar');
      const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
      const r = t ? t.parentElement.getBoundingClientRect() : null;
      return { in: !!r && r.top >= 0 && r.bottom <= room + 0.5, sel: document.getElementById('pf-pref').value };
    });
    check(
      where,
      '390px：知らせが届いていないタブで都道府県を選ぶと、選ばずに、いまの中身を出し、選ぶ欄のすぐ下の1行が画面の中に見える',
      (await stored(pb, 'profile')).pref === '秋田県' && seen.sel === '秋田県' && seen.in && JSON.stringify(await pfLine(pb)) === JSON.stringify([`pref:${STALE}`]) && !(await pb.locator('#v-me').innerText()).includes('保存しました'),
      { seen, line: await pfLine(pb) }
    );
    if (SHOTS) await pb.screenshot({ path: path.join(SHOTS, 'tabs-stale-me-390-dark.png') });
    // 申請の準備（そろえるもの）：画面の下の端にある印を、知らせが届いていないタブで押す。しなかったことの1行は、押した印のすぐ下に出て、
    // 上に貼りつくヘッダーの下に入らない。押した印も画面の中に残る（段階の線まで、画面を動かさない）
    if (target && (target.apply.needs || []).length >= 2) {
      const qa = await openP('apply/' + target.id);
      await qa.click('#v-apply .life button:has-text("そろえるもの")');
      await qa.waitForSelector('#v-apply input[id^="need-"]');
      const qb = await openP('apply/' + target.id, true);
      await qb.waitForSelector('#v-apply input[id^="need-"]');
      await qa.locator('#v-apply input[id^="need-"]').first().check();
      const lastNeed = qb.locator('#v-apply input[id^="need-"]').last();
      await lastNeed.evaluate(el => {
        const tab = document.querySelector('.tabbar');
        const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
        window.scrollBy(0, el.closest('li').getBoundingClientRect().bottom - room + 8);
      });
      await lastNeed.focus({ preventScroll: true });
      await qb.keyboard.press('Space');
      await qb.waitForTimeout(900);
      const low = await qb.evaluate(() => {
        const lines = [...document.querySelectorAll('#v-apply .keep-stale-t')];
        const t = lines[0];
        const hdr = document.querySelector('.hdr');
        const tab = document.querySelector('.tabbar');
        const top = hdr ? hdr.getBoundingClientRect().bottom : 0;
        const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
        const r = t ? t.parentElement.getBoundingClientRect() : null;
        const box = document.activeElement;
        const b = box ? box.getBoundingClientRect() : null;
        return {
          lines: lines.length,
          said: t ? t.innerText : '',
          underRow: !!t && !!box && t.closest('li') === box.closest('li'),
          lineIn: !!r && r.top >= top - 0.5 && r.bottom <= room + 0.5,
          boxIn: !!b && b.top >= top - 0.5 && b.bottom <= room + 0.5,
          box: box ? box.id : '',
          checked: !!box && box.checked === true
        };
      });
      const rec = ((await stored(qb, 'apps')) || {})[target.id] || null;
      const firstId = target.apply.needs[0].id;
      const lastId = target.apply.needs[target.apply.needs.length - 1].id;
      check(
        where,
        '390px：申請の準備で、下の端の印を知らせが届いていないタブで押すと、印は付けずに、押した印のすぐ下で1行。1行はヘッダーの下に入らず、押した印も画面の中に残る',
        low.lines === 1 && low.said === STALE && low.underRow && low.lineIn && low.boxIn && low.box === 'need-' + lastId && !low.checked && !!rec && rec.checks[firstId] === true && !rec.checks[lastId],
        { low, checks: rec && rec.checks }
      );
      if (SHOTS) await qb.screenshot({ path: path.join(SHOTS, 'tabs-stale-apply-need-390-dark.png') });
      // 「次へ」も同じ：押したボタンのすぐ下で言い、段階はそのまま
      await qa.locator('#v-apply input[id^="need-"]').nth(1).check();
      const nextBtn = qb.locator('#v-apply .apply-card .d-act button.btn-solid').last();
      await nextBtn.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await nextBtn.click();
      await qb.waitForTimeout(900);
      const nav = await qb.evaluate(() => {
        const lines = [...document.querySelectorAll('#v-apply .keep-stale-t')];
        const t = lines[0];
        const hdr = document.querySelector('.hdr');
        const tab = document.querySelector('.tabbar');
        const top = hdr ? hdr.getBoundingClientRect().bottom : 0;
        const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
        const r = t ? t.parentElement.getBoundingClientRect() : null;
        const act = document.querySelector('#v-apply .apply-card .d-act');
        return {
          lines: lines.length,
          afterNav: !!t && !!act && t.parentElement.previousElementSibling === act,
          lineIn: !!r && r.top >= top - 0.5 && r.bottom <= room + 0.5,
          needs: document.querySelectorAll('#v-apply input[id^="need-"]').length > 0
        };
      });
      check(where, '390px：「次へ」も、押したボタンのすぐ下で1行（画面の中）。段階は進めない', nav.lines === 1 && nav.afterNav && nav.lineIn && nav.needs, nav);
      await qa.close();
      await qb.close();
    } else skip(where, '申請の準備（そろえるもの）：知らせが届いていないタブで押した印', `${today} に受付中の、そろえるものが2つ以上ある制度が無い`);
    // ほかのタブで、すべて消す。知らせが届いていないタブで、従業員の数に打つ
    await pa.click('#v-me .fd-store button:has-text("すべて消す")');
    await pa.click('#v-me .fd-store button:has-text("もう一度押すと、すべて消えます")');
    await pb.locator('#pf-staff').focus();
    await pb.keyboard.type('5');
    await pb.waitForTimeout(300);
    const gone = await pb.evaluate(() => {
      const el = document.activeElement;
      const r = el ? el.getBoundingClientRect() : null;
      return { field: !!document.getElementById('pf-staff'), focus: el && el.classList.contains('f-save') ? 'f-save' : el ? el.tagName : '', in: !!r && r.top >= 0 && r.bottom <= window.innerHeight };
    });
    check(
      where,
      '390px：打っていた欄が消えたら（ほかのタブで、すべて消した）、何も書かず、欄のいちばん下で1行。フォーカスはその1行（画面の中）',
      (await stored(pb, 'profile')) === null && !gone.field && gone.focus === 'f-save' && gone.in && JSON.stringify(await pfLine(pb)) === JSON.stringify([`bottom:${STALE}`]),
      { gone, line: await pfLine(pb) }
    );
    if (SHOTS) await pb.screenshot({ path: path.join(SHOTS, 'tabs-stale-me-gone-390-dark.png') });
    check(where, '390px：どのタブも止まらない', errors.length === 0, errors);
    await phone.close();
  }
}

/* ---------- 日付の関数で扱えない日時（とても遠い年）：保存されていても画面は出る。ファイルからは、どこが読めないかを言って断る ---------- */
async function farDates(R) {
  const { browser } = R;
  const where = '扱えない日時';
  console.log(`\n== ${where} ==`);
  const FAR = '+275760-09-13T00:00:00.000Z';
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP', acceptDownloads: true });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  await page.goto(BASE + '#watch');
  await page.waitForSelector('section.view[data-view="watch"]');
  await page.locator('#v-watch .w-start button[id^="wa-"]').first().click();
  // 保存されている「確認した日時」を、とても遠い年にして読み込み直す
  await page.evaluate(far => {
    const w = JSON.parse(localStorage.getItem('yukue.watch'));
    localStorage.setItem('yukue.watch', JSON.stringify({ ...w, seen: far }));
  }, FAR);
  await page.reload();
  await page.waitForSelector('section.view[data-view="watch"]');
  check(where, '保存された日時がとても遠い年でも、ウォッチの画面とナビが出る', (await page.locator('#v-broken').count()) === 0 && (await page.locator('#v-failed').count()) === 0 && (await page.locator('#v-watch .w-start').count()) === 0 && (await page.locator('header.hdr .nav').count()) === 1, undefined);
  await page.evaluate(() => (window.location.hash = 'home'));
  await page.waitForSelector('section.view[data-view="home"]');
  check(where, 'ホームも出る', (await page.locator('#v-broken').count()) === 0 && (await page.locator('#v-failed').count()) === 0, undefined);
  // ファイル：保存したファイルの「確認した日時」を、とても遠い年にして読み込む
  await page.evaluate(() => (window.location.hash = 'me'));
  await page.waitForSelector('section.view[data-view="me"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-me .fd-store button:has-text("ファイルに保存")')]);
  const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check(where, '（確かめの前提）保存したファイルの日時は、ふつうの日時に直っている', /^\d{4}-\d{2}-\d{2}T/.test(file.watch.seen), file.watch.seen);
  const before = await page.evaluate(() => localStorage.getItem('yukue.watch'));
  await page.setInputFiles('#v-me .fd-file', { name: 'far.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, watch: { ...file.watch, seen: FAR } })) });
  await page.waitForSelector('#v-me .fd-load.bad');
  check(where, 'とても遠い年の日時を持つファイルは、どこが読めないかを言って断り、何も変えない', (await page.locator('#v-me .fd-load.bad').innerText()).includes('ファイルの「ウォッチ」の、確認した日時が読めませんでした。何も変えていません。') && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === before, await page.locator('#v-me .fd-load.bad').innerText());
  check(where, 'ページは止まらない', pageErrors.length === 0, pageErrors);
  await context.close();
}

module.exports = { saving, tabs, farDates };
