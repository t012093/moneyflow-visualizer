/*
 * 部分「me」：マイページ。
 */
const fs = require('fs');
const cases = require('../lib/cases.cjs');
const { BASE, check, skip, progRules } = require('../lib/kit.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { FIT, openAllRows, sectionCounts } = require('./shared/programs.cjs');
const { storageOf } = require('./shared/pages.cjs');
const { RECORD, focusIs, openSaved, people, shortOf, sureYes, wipeAll } = require('./shared/records.cjs');
/** 「記録の保存」の節の、したことを言う1行 */
const MSG = '#me-keep .me-msg';
/** マイページ：設定とくらべた数 → 設定の一覧と欄 → すべて消す → もう1つの例 → 数の欄と日本語入力 → ファイルに保存・読み込み */
async function walk(v) {
  const { where, size, data, today, isOverlay, go, noOverflow, text, count, shot, openDock, closeDock, caseOf } = v;
  // 会社員の設定がある所から（制度をさがすの「例でためす：子育て中の会社員」を押したあとと同じ）
  let page = await v.open({ 'yukue.profile': SAVED.person });
  v.onPage(p => (page = p));
  // 「すべて消す」で消えるもの：設定と、パネルの開け閉め（開けて閉じると、保存される）
  if (isOverlay) {
    await openDock();
    await closeDock();
  } else {
    await closeDock();
    await openDock();
  }
  // 設定とくらべた数（制度をさがすの、節の見出しの数。無い節は 0）
  await go('find');
  const counts = await sectionCounts(page);
  await go('me');
  /** 「この設定でくらべた、Nの制度」の、5つの組の名前と数 */
  const tallyOf = () => page.locator('#v-me .me-cmp .k-nums > li').evaluateAll(ls => ls.map(li => [li.textContent.replace(/[\d,]+件.*$/, '').trim(), parseInt(li.textContent.match(/([\d,]+)件/)[1].replace(/,/g, ''), 10)]));
  const tally = await tallyOf();
  check(where, 'マイページ：設定とくらべた5つの組の名前と数が、制度をさがすと同じ', JSON.stringify(tally) === JSON.stringify(Object.keys(FIT).map(g => [FIT[g], counts[g] || 0])), { tally, counts });
  check(where, 'マイページ：くらべた数の合計は、載せている制度の数（見出しの数とも同じ）', tally.reduce((n, [, k]) => n + k, 0) === data.programs.length && (await text('#v-me .me-cmp h3')).replace(/\s/g, '') === `この設定でくらべた、${data.programs.length}の制度`, await text('#v-me .me-cmp h3'));
  check(where, 'マイページ：準備している申請もウォッチも無いときの帯の数は、「いま申請できそう」の数', !counts.now || (await text('#v-me .k-band .k-ans')) === `いま申請できそうな制度は、${counts.now}件。`, await text('#v-me .k-band .k-ans'));
  // 帯の答えは、制度をさがすと同じ文と数（2つの例・NPO法人・合う制度の無い自治体）
  const pfWas = await page.evaluate(() => localStorage.getItem('yukue.profile'));
  const WHO = { 会社員: SAVED.person, 事業主: SAVED.biz, NPO法人: { kind: 'npo', oform: 'npo', staff: '4' }, 自治体: { kind: 'local' } };
  for (const [name, pf] of Object.entries(WHO)) {
    await page.evaluate(v => localStorage.setItem('yukue.profile', JSON.stringify(v)), pf);
    await page.reload();
    const bands = {};
    for (const view of ['find', 'me']) {
      await go(view);
      if (view === 'find') await page.click('#v-find .fd-modes button:has-text("合う制度")');
      // ほかの組の数の文。せまい画面の制度をさがすでは、前に設定の要約が付く
      bands[view] = [await text(`#v-${view} .k-band .k-ans`), (await page.locator(`#v-${view} .k-band`).innerText()).replace(/\s+/g, '').match(/(?:条件を確かめれば|必要なとき|これから)[^。]*ほかに\d+件(?:です)?。/)?.[0] ?? ''];
    }
    check(where, `マイページ：帯の答えは、制度をさがすと同じ文と数（${name}）`, !!bands.me[0] && JSON.stringify(bands.me) === JSON.stringify(bands.find), bands);
  }
  await page.evaluate(v => localStorage.setItem('yukue.profile', v), pfWas);
  await page.reload();
  // 「条件を確かめる」で見ただけ・段階を見ただけでは、準備している申請に数えない。はじめの印で数える
  await go('find');
  await page.click('#v-find .fd-modes button:has-text("合う制度")');
  await page.locator('#v-find button[data-act]:has-text("条件を確かめる")').first().click();
  await page.waitForSelector('section.view[data-view="apply"] #ap-check');
  const appsNow = () => page.evaluate(() => localStorage.getItem('yukue.apps'));
  const looked = [await appsNow()];
  await page.click('#ap-submit-b');
  await page.click('#ap-check-b');
  looked.push(await appsNow());
  const at = await page.evaluate(() => location.hash);
  await go('me');
  looked.push(await appsNow(), await count('#me-apps [data-app]'));
  check(where, '「条件を確かめる」で見ただけでは、記録を作らず、マイページの「準備している申請」に出さない', looked.slice(0, 3).every(x => !x || x === '{}') && looked[3] === 0, looked);
  await page.evaluate(h => (location.hash = h), at);
  await page.locator('#ap-check .k-ck label').first().click();
  await go('me');
  check(where, 'はじめの印を付けると、「準備している申請」に出る', (await count('#me-apps [data-app]')) === 1, await appsNow());
  await page.evaluate(() => localStorage.removeItem('yukue.apps'));
  await page.reload();
  await go('me');
  await page.click('#v-me .k-band button:has-text("合う制度を見る")');
  await page.waitForSelector('#v-find .fd-modes button[aria-pressed="true"]:has-text("合う制度")');
  check(where, 'マイページ：帯の「合う制度を見る」で、合う制度の一覧へ', (await count('#fd-now, #fd-cond, #fd-when')) > 0, undefined);
  await go('me');
  check(where, 'マイページ：設定はこのブラウザーの中にだけあると書く', (await text('#me-keep')).includes('このブラウザーの中にだけあります'), undefined);
  check(where, 'マイページ：「サンプル」「見本」と書かない', !/サンプル|見本/.test(await text('#v-me')), undefined);
  // 設定の一覧：答えた項目はそのことば、答えていない項目は「（空いています）」。「設定を変える」で欄が開き、とじると一覧にもどる
  const listed = () => page.locator('#me-form dl > div').evaluateAll(ds => ds.map(d => [d.querySelector('dt').textContent, d.querySelector('dd').textContent]));
  const answers = await listed();
  check(where, 'マイページ：いまの設定を、項目と答えで見せる（答えていない項目も、空いていると言う）', JSON.stringify(answers.slice(0, 2)) === JSON.stringify([['立場', '個人'], ['都道府県', '東京都']]) && answers.length === 6 && answers.every(([, a]) => a), answers);
  await page.click('#v-me [data-open="settings"]');
  await page.waitForSelector('#pf-kind');
  check(where, 'マイページ：「設定を変える」で欄が開き、フォーカスは欄へ', (await page.locator('#v-me [data-open="settings"]').getAttribute('aria-expanded')) === 'true' && (await page.waitForFunction(() => document.getElementById('me-form').contains(document.activeElement), null, { timeout: 3000 }).then(() => true).catch(() => false)), undefined);
  await page.click('#v-me [data-open="settings"]');
  await page.waitForSelector('#me-form dl');
  check(where, 'マイページ：「設定をとじる」で一覧にもどり、フォーカスはボタンに残る', JSON.stringify(await listed()) === JSON.stringify(answers) && (await page.waitForFunction(() => document.activeElement && document.activeElement.matches('[data-open="settings"]'), null, { timeout: 3000 }).then(() => true).catch(() => false)), undefined);
  await page.click('#me-keep button:has-text("すべて消す")');
  check(where, '消す前に、たしかめる', (await text('#me-keep .k-sure .k-text')) === '設定・ウォッチ・申請の準備の記録を、すべて消します。もとに戻せません。' && (await page.evaluate(() => localStorage.getItem('yukue.profile'))) !== null, undefined);
  await sureYes(page, '#me-keep');
  check(
    where,
    'すべて消す（このサイトが保存したもの：設定・申請の記録・ウォッチ・パネルの開け閉めなど）',
    (await page.evaluate(() => Object.keys(localStorage).every(k => !k.startsWith('yukue.')))) && (await text(MSG)).startsWith('すべて消しました。') && (await focusIs(page, '#me-keep .me-msg')),
    { said: await text(MSG), kept: await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('yukue.'))), focus: await page.evaluate(() => document.activeElement.outerHTML.slice(0, 100)) }
  );
  check(where, 'マイページ：立場をえらぶ前は、帯のボタンが「立場をえらぶ」で、立場の項目にフォーカスを移す', (await text('#v-me .k-band .btn')) === '立場をえらぶ' && (await page.click('#v-me .k-band .btn'), await page.waitForFunction(() => document.activeElement && !!document.activeElement.closest('#pf-kind'), null, { timeout: 3000 }).then(() => true).catch(() => false)), await text('#v-me .k-band .btn'));
  await page.click('#me-form button:has-text("創業2年の個人事業主")');
  check(where, 'マイページ：「例でためす」を押すと、押したボタンは消えるので、えらばれた立場のボタンへフォーカスを移す', await page.waitForFunction(() => document.activeElement?.matches('#pf-kind button[aria-pressed="true"]'), null, { timeout: 3000 }).then(() => true).catch(() => false), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));
  check(where, 'マイページ：保存したことを伝える', (await text('#me-form .k-fields > .k-msg[role="status"]')) === 'このブラウザーに保存しました。', await text('#me-form .k-fields > .k-msg[role="status"]'));
  check(where, 'マイページ：事業者の項目が出る', (await page.locator('#pf-staff').inputValue()) === '3' && (await page.locator('#pf-years').inputValue()) === '2', undefined);
  /*
   * 数の欄と日本語入力（Chromium の IME の命令 Input.imeSetComposition・insertText で、入力方法を動かす）：
   * 変換しているあいだは、入力方法が組み立てている字をそのまま見せ、設定にも「この設定でくらべた制度」の数にも入れない。
   * 確定したら全角の数字を半角にして数として保存し（１２ → 12）、合う制度の数は 12 で数える（入力方法を使わずに 12 と打ったときと同じ数）。
   * 前は、変換中に欄の値を書きかえて「１」「１２」が「112」と出て、確定で 11212 が入っていた。
   * 読めない字は黙って落とさない：数字でない字（「12人」の「人」、「十二」）は、確定したとき・欄を離れたときに、欄のすぐ下の1行（role=status）で言う。
   * 打っているあいだは言わない
   */
  {
    const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const field = () =>
      page.evaluate(() => ({
        shown: document.getElementById('pf-staff').value,
        stored: JSON.parse(localStorage.getItem('yukue.profile') || '{}').staff,
        tally: [...document.querySelectorAll('#v-me .me-cmp .k-nums > li')].map(b => b.textContent).join(','),
        note: document.getElementById('n-staff') ? document.getElementById('n-staff').textContent : null,
        role: document.getElementById('n-staff') ? document.getElementById('n-staff').getAttribute('role') : null
      }));
    await page.fill('#pf-staff', '12');
    const want = (await field()).tally;
    // 従業員が0人だと対象にならない制度は、いつでも申請できるものにもあるので、受付が終わる日が来ても、空のときと数がちがう
    await page.fill('#pf-staff', '0');
    const none = (await field()).tally;
    await page.fill('#pf-staff', '');
    const empty = (await field()).tally;
    const cdp = await page.context().newCDPSession(page);
    await page.locator('#pf-staff').focus();
    const seen = [];
    for (const s of ['１', '１２']) {
      await cdp.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
      await settle();
      seen.push({ composing: s, ...(await field()) });
    }
    check(where, 'マイページ：数の欄で変換しているあいだは、組み立てている字をそのまま見せ、設定にも合う制度の数にも入れない', seen.every(x => x.shown === x.composing && x.stored === '' && x.tally === empty && x.note === ''), seen);
    await cdp.send('Input.insertText', { text: '１２' });
    await settle();
    const done = await field();
    check(where, 'マイページ：変換を確定すると 12 を保存し、「いまの設定で合う制度」は 12 で数える（入力方法を使わずに 12 と打ったときと同じ）', done.shown === '12' && done.stored === '12' && done.tally === want && done.note === '', { done, want });
    await page.fill('#pf-staff', '');
    await page.locator('#pf-staff').focus();
    await cdp.send('Input.imeSetComposition', { text: '０', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.insertText', { text: '０' });
    await settle();
    const zero = await field();
    check(where, 'マイページ：確定した数は、「いまの設定で合う制度」の数にすぐ入る（変換で 0 を確定すると、空のときの数から、0 と打ったときの数に変わる）', zero.shown === '0' && zero.stored === '0' && zero.tally === none && none !== empty, { zero, none, empty });
    // 入力方法を使わずに「12人」：打っているあいだは打ったまま見せて 12 を保存し、何も言わない。離れたら 12 にそろえて、「人」を読まなかったと言う
    await page.fill('#pf-staff', '');
    await page.locator('#pf-staff').pressSequentially('12人');
    const typing = await field();
    await page.locator('#pf-staff').blur();
    await settle();
    const left = await field();
    check(
      where,
      'マイページ：数の欄の読めない字（12人）は、離れたときに欄の下の1行で言う（打っているあいだは言わない）',
      typing.shown === '12人' && typing.stored === '12' && typing.note === '' && left.shown === '12' && left.stored === '12' && left.role === 'status' && left.note.includes('「人」') && left.note.includes('12'),
      { typing, left }
    );
    // 変換で「十二」：数として読めないので、何も保存せず、そう言う
    await page.fill('#pf-staff', '');
    await page.locator('#pf-staff').focus();
    for (const s of ['じゅうに', '十二']) await cdp.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
    await cdp.send('Input.insertText', { text: '十二' });
    await settle();
    const kanji = await field();
    check(where, 'マイページ：変換で「十二」と入れると、保存せず、数字で入れてほしいと欄の下の1行で言う', kanji.shown === '' && kanji.stored === '' && kanji.note !== null && kanji.note.includes('「十二」') && kanji.note.includes('数字'), kanji);
    /*
     * その1行の置き場所：欄の枠（.k-field）の中ではなく、そのすぐ下に、欄の並び（.k-fields）の幅いっぱいに出す。
     * 欄の説明（h-staff）とその1行（n-staff）を、欄の aria-describedby で読む。前は枠の中にあって、1440px では1つの欄の幅（約200px）に押しこまれていた
     */
    const place = await page.evaluate(() => {
      const n = document.getElementById('n-staff');
      const f = document.getElementById('pf-staff').closest('.k-field');
      const row = f.closest('.k-fields');
      const w = el => (el ? Math.round(el.getBoundingClientRect().width) : 0);
      const next = f.nextElementSibling === n;
      return { next, inField: !!n && !!n.closest('.k-field'), note: w(n), row: w(row), below: !!n && Math.round(n.getBoundingClientRect().top) >= Math.round(f.getBoundingClientRect().bottom), cut: n.scrollWidth > n.clientWidth + 1, describedby: document.getElementById('pf-staff').getAttribute('aria-describedby') };
    });
    check(
      where,
      `マイページ：数の欄の1行は、欄の枠の外のすぐ下で、欄の並びの幅いっぱい（${size.name}px）。欄の説明として読む`,
      place.next && !place.inField && place.row > 0 && Math.abs(place.note - place.row) <= 1 && place.below && !place.cut && place.describedby === 'h-staff n-staff',
      place
    );
    /*
     * 小数・マイナス・けた区切り（入力方法を使わずに打つ）：数にするのは、はじめの数字のまとまりだけ。けた区切りのカンマは黙って飛ばす。
     * 前は数字を全部つないで、1.5 を 15、-3 を 3 にし、1,200 には「「,」は数字ではない」と言っていた
     */
    for (const [id, typed, keep, note] of [
      ['years', '1.5', '1', '小数点から先は読みませんでした。1 を保存しました。'],
      ['staff', '-3', '', 'マイナスの数は入れられません。従業員の数は、いまは空です。数字（例：12）で入れてください。'],
      ['staff', 'abc', '', '「abc」は数字ではないので、読めませんでした。従業員の数は、いまは空です。数字（例：12）で入れてください。'],
      ['staff', '1,200', '1200', '']
    ]) {
      const one = () =>
        page.evaluate(id => ({ shown: document.getElementById('pf-' + id).value, stored: JSON.parse(localStorage.getItem('yukue.profile') || '{}')[id], note: (document.getElementById('n-' + id) || { textContent: '' }).textContent.trim(), saved: document.querySelector('#me-form .k-fields > .k-msg[role="status"]').textContent, bad: document.getElementById('pf-' + id).getAttribute('aria-invalid') }), id);
      // 前の数がある所から打つ（読めない字なら、前の数は残らない）
      await page.fill(`#pf-${id}`, '3');
      await page.locator(`#pf-${id}`).selectText();
      await page.locator(`#pf-${id}`).pressSequentially(typed);
      const typing = await one();
      await page.locator(`#pf-${id}`).blur();
      await settle();
      const left = await one();
      check(
        where,
        `マイページ：数の欄（${id === 'years' ? '年数' : '従業員の数'}）に「${typed}」と打つと、打ったまま見せて${keep ? ` ${keep} を保存` : '何も保存せず'}、離れたら${note ? `「${note}」と言う` : '何も言わない'}`,
        typing.shown === typed && typing.stored === keep && typing.note === '' && left.shown === keep && left.stored === keep && left.note === note,
        { typing, left }
      );
      check(
        where,
        `マイページ：数の欄に「${typed}」と打つと、${keep ? '保存したと言い、まちがいの印は無い' : '「保存しました」とは言わず、欄に、まちがいの印を付ける'}`,
        keep ? left.saved === 'このブラウザーに保存しました。' && left.bad === null : typing.saved === '' && left.saved === '' && left.bad === 'true',
        { typing, left }
      );
    }
    await page.fill('#pf-years', '2');
    await page.fill('#pf-staff', '十二');
    await page.locator('#pf-staff').blur();
    await settle();
    await shot('me-number-note');
    await cdp.detach();
    await page.fill('#pf-staff', '3');
  }
  await noOverflow('me（事業者）');
  await shot('me');
  // ファイルに保存 → すべて消す → 読み込む → 設定とウォッチがもどる
  await go('find');
  // 締切をウォッチできる、あなたに合う制度の行。データの日に無ければ、事業者の受付中の制度を作り（cases.cjs の openProgramFor）、
  // 設定とウォッチをこの文脈から写した、作った場合の文脈で、保存から読み込みまでを見る（この文脈の設定とウォッチは、そのまま）
  await openAllRows(page);
  const DL = '#v-find .fd-row:not(#fd-no .fd-row) .k-act button.tog';
  const dlFirst = () => page.evaluate(sel => (document.querySelector(sel) ? { id: document.querySelector(sel).closest('.fd-row').id.replace(/^prog-/, '') } : null), DL);
  const dlC = await caseOf(
    'ファイルに保存・読み込み：ウォッチした締切も保存して戻す',
    await dlFirst(),
    () => {
      const b = cases.openProgramFor(data, today, 'biz');
      return b && { ...b, files: { 'programs/curated.json': [...data.programs, b.item] } };
    },
    `${today} より先に締切のある、事業者に合う制度が、データに無い`,
    '#find'
  );
  await openAllRows(page);
  const dlBtn = page.locator(DL).first();
  const hasDl = (await dlBtn.count()) > 0 && (await dlBtn.evaluate(b => b.firstChild.textContent + b.getAttribute('aria-pressed'))).includes('false');
  if (hasDl) await dlBtn.click();
  check(where, 'ファイルに保存・読み込み：あなたに合う制度の行に「ウォッチする」があり、押すと「ウォッチ中」になる（データに無ければ作る）', hasDl && (await dlBtn.getAttribute('aria-pressed')) === 'true' && (await dlBtn.textContent()).includes('ウォッチ中'), dlC.item);
  await go('me');
  // ウォッチしている締切があるときは、帯がその数を言い、「ウォッチを見る」がある
  if (hasDl) check(where, 'マイページ：ウォッチした締切の数を、帯が言う（「ウォッチを見る」もある）', (await text('#v-me .k-band .k-ans')) === 'ウォッチ中の締切は、1件。' && (await count('#v-me .k-band a[href="#watch"]')) === 1, await text('#v-me .k-band .k-ans'));
  const stored = () => page.evaluate(() => ({ profile: JSON.parse(localStorage.getItem('yukue.profile')), watch: JSON.parse(localStorage.getItem('yukue.watch')) }));
  const before = await stored();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#me-keep button:has-text("ファイルに保存")')]);
  const backupPath = await download.path();
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  check(
    where,
    'ファイルに保存：名前と中身（設定とウォッチ）',
    download.suggestedFilename() === `yukue-settings-${today}.json` &&
      backup.app === 'yukue' &&
      backup.kind === 'settings' &&
      backup.profile.kind === 'biz' &&
      (!hasDl || (!!before.watch && !!backup.watch && backup.watch.deadlines.length === before.watch.deadlines.length && before.watch.deadlines.length >= 1)),
    { name: download.suggestedFilename(), deadlines: backup.watch && backup.watch.deadlines }
  );
  check(where, 'ファイルに保存したことを、名前といっしょに言う', (await text(MSG)) === `ファイルに保存しました（yukue-settings-${today}.json）。`, await text(MSG));
  await wipeAll(page);
  const wiped = await stored();
  check(where, 'すべて消したあとは、設定もウォッチもない', wiped.profile === null && wiped.watch === null, wiped);
  await page.setInputFiles('#me-keep input.me-file', { name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await page.waitForSelector('#me-keep .me-load[role="alert"]');
  check(where, 'ちがうファイルは断り、何も変えない', (await text('#me-keep .me-load[role="alert"]')).includes('ゆくえで保存した設定のファイルではありません') && (await stored()).profile === null, await text('#me-keep .me-load[role="alert"]'));
  await page.setInputFiles('#me-keep input.me-file', backupPath);
  await page.waitForSelector('#me-keep .me-load[role="group"]');
  check(where, '読み込む前に、ファイルの中身を見せる', (await text('#me-keep .me-load')).includes('設定：事業者') && (await stored()).profile === null, await text('#me-keep .me-load'));
  // 読み込みは、ページを読み直さずに画面へ反映する（読み直すと、目印が消える）
  await page.evaluate(() => {
    window.__noReload = true;
  });
  await page.click('#v-me button:has-text("この内容で置きかえる")');
  await page.waitForFunction(() => (document.querySelector('#me-keep .me-msg') || {}).textContent?.startsWith('ファイルから読み込みました'), null, { timeout: 5000 }).catch(() => {});
  const back = await stored();
  check(
    where,
    '読み込むと、設定とウォッチがもどる（ページは読み直さない）',
    JSON.stringify(back.profile) === JSON.stringify(before.profile) &&
      (!hasDl || JSON.stringify(back.watch && back.watch.deadlines) === JSON.stringify(before.watch.deadlines)) &&
      (await text(MSG)).startsWith('ファイルから読み込みました') && (await page.locator('#pf-staff').inputValue()) === '3' && (await page.evaluate(() => window.__noReload === true)),
    { back, status: await text(MSG) }
  );
  if (isOverlay) await closeDock();
  if (dlC.files) {
    await dlC.done();
    await go('me');
  }
}

/** やめる → もどす：マイページの「準備している申請」。記録は、印・答え・下書きまで元のまま、同じ場所にもどる。画面を移ると、1行は片づく */
async function undo(R) {
  const { data, today } = R;
  const who = people(data, today);
  const ids = [who.begun, who.late].filter(Boolean).map(p => p.id);
  // 答えと下書きもある記録（もどしたとき、どれも欠けないように）と、いまの一覧に無い制度の記録
  const rich = { ...RECORD, step: 2, checks: { a: true, 'c:確かめた文': true }, q1: '答え1', q2: '答え2', draft: { x: '書いた下書き' } };
  const apps = { ...who.apps, [who.begun.id]: { ...rich, checks: { ...rich.checks, ...who.apps[who.begun.id].checks } } };
  for (const [width, scheme] of [[1440, 'dark'], [390, 'light']]) {
    const where = `やめる・もどす/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, apps: stored, focusOn, done } = await openSaved(R, where, { width, scheme, saved: { 'yukue.profile': SAVED.person, 'yukue.apps': apps } });
    const order = () => page.locator('#me-apps [data-app]').evaluateAll(ls => ls.map(l => l.dataset.app));
    const count = () => page.locator('#me-apps .k-cnt').innerText();
    const before = await order();
    check(where, '準備している申請：提出していない記録だけが並び、提出した申請は別の節', JSON.stringify([...before].sort()) === JSON.stringify([...ids].sort()) && (await page.locator('#me-done [data-app]').evaluateAll(ls => ls.map(l => l.dataset.app))).join() === (who.sent ? who.sent.id : '') && (await count()) === `${ids.length}件`, before);
    for (const id of ids) {
      const p = data.programs.find(x => x.id === id);
      await page.click(`[data-drop="app:${id}"]`);
      const line = page.locator('#me-apps .k-undo');
      check(where, `やめる（${id}）：その場所に「…の準備の記録を消しました。もどす」が残り、フォーカスは「もどす」へ`, (await line.count()) === 1 && (await line.innerText()).replace(/\s+/g, '') === `${shortOf(p)}の準備の記録を消しました。もどす`.replace(/\s+/g, '') && (await focusOn('#me-apps .k-undo button')), await line.allInnerTexts());
      check(where, `やめる（${id}）：記録は消え、数も1つ減る（ほかの申請の記録は、そのまま）`, !(await stored())[id] && Object.keys(await stored()).length === Object.keys(apps).length - 1 && (ids.length === 1 ? (await page.locator('#me-apps .k-cnt').count()) === 0 : (await count()) === `${ids.length - 1}件`), await stored());
      await line.locator('button').click();
      check(where, `もどす（${id}）：記録は元の中身のまま、同じ場所にもどり、フォーカスは「やめる」へ`, JSON.stringify((await stored())[id]) === JSON.stringify(apps[id]) && JSON.stringify(await order()) === JSON.stringify(before) && (await count()) === `${ids.length}件` && (await focusOn(`[data-drop="app:${id}"]`)), { stored: (await stored())[id], order: await order() });
    }
    // やめたまま、ほかの画面へ行って戻ると、1行は無く、記録も無い
    await page.click(`[data-drop="app:${ids[0]}"]`);
    await page.waitForSelector('#me-apps .k-undo');
    await go('find');
    await go('me');
    check(where, 'やめたまま、ほかの画面へ行って戻ると、1行は片づき、記録は消えたまま', (await page.locator('#me-apps .k-undo').count()) === 0 && !(await stored())[ids[0]] && !(await order()).includes(ids[0]), await order());
    await done();
  }
}

/**
 * すべて消す前の確かめ：ダブルクリックや、押したままの Enter では消えない。Esc と「やめる」で、もとのボタンにもどる。
 * 何が消えるかは、フォーカスの行く「やめる」の説明として読まれる
 */
async function wipe(R) {
  const saved = { 'yukue.profile': SAVED.biz, 'yukue.apps': { 'it-dx': { ...RECORD, checks: { a: true } } }, 'yukue.watch': { matters: [], conds: [], deadlines: [], follow: ['social'], seen: '2026-12-10T03:00:00.000Z' } };
  for (const width of [1440, 390]) {
    const where = `消す前の確かめ/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, focusOn, done } = await openSaved(R, where, { width, saved });
    await go('me');
    const keys = () => page.evaluate(() => ['profile', 'apps', 'watch'].filter(k => localStorage.getItem(`yukue.${k}`)).join());
    const sure = page.locator('#me-keep .k-sure');
    const NO = '#me-keep .k-sure button.btn-ghost';
    for (const [id, line] of [['me-wipe-all', '設定・ウォッチ・申請の準備の記録を、すべて消します。もとに戻せません。'], ['me-wipe-watch', 'ウォッチを、すべて消します。もとに戻せません。']]) {
      const b = page.locator(`#${id}`);
      const name = await b.innerText();
      await b.dblclick();
      const said = await page.evaluate(() => [...document.querySelectorAll('#me-keep .k-sure button')].map(x => `${x.textContent}：${document.getElementById(x.getAttribute('aria-describedby')).textContent}`));
      check(where, `${name}：ダブルクリックでは、何も消えず、確かめが出たまま`, (await keys()) === 'profile,apps,watch' && JSON.stringify(said) === JSON.stringify([`すべて消す：${line}`, `やめる：${line}`]) && (await focusOn(NO)), { keys: await keys(), said });
      await page.keyboard.press('Escape');
      check(where, `${name}：Esc で、もとのボタンにもどる（フォーカスも）`, (await sure.count()) === 0 && (await focusOn(`#${id}`)) && (await keys()) === 'profile,apps,watch', undefined);
      for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
      await page.waitForTimeout(700);
      for (let i = 0; i < 3; i++) await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      check(where, `${name}：Enter を押したままでも、何も消えず、確かめが出たまま`, (await sure.count()) === 1 && (await focusOn(NO)) && (await keys()) === 'profile,apps,watch', await keys());
      await page.keyboard.press('Enter');
      check(where, `${name}：「やめる」で、何も消えず、もとのボタンにもどる`, (await sure.count()) === 0 && (await focusOn(`#${id}`)) && (await keys()) === 'profile,apps,watch', await keys());
    }
    await page.click('#me-wipe-watch');
    await sureYes(page, '#me-keep');
    check(where, 'ウォッチをすべて消す：確かめて押すと、ウォッチだけが消える', (await keys()) === 'profile,apps' && (await focusOn('#me-keep .me-msg')), await keys());
    await done();
  }
}

/** 何も保存していない人・いまの一覧に無い記録・たくさん提出した人のマイページ */
async function states(R) {
  const { data, today } = R;
  const { isOverP } = progRules(today);
  const where = 'マイページのようす';
  console.log(`\n== ${where} ==`);
  const ans = page => page.locator('#v-me .k-band .k-ans').innerText();
  {
    const { page, done } = await openSaved(R, where, { width: 1440 });
    const heads = await page.locator('#v-me .k-sec').evaluateAll(ss => ss.map(s => s.id));
    check(where, '何も無いとき：設定が先に並び、帯は、立場をえらぶことをすすめる（0件とは言わない）', heads[0] === 'me-settings' && (await ans(page)) === `立場をえらぶと、${data.programs.length}の制度とくらべます。` && (await page.locator('#v-me .k-band .btn').innerText()) === '立場をえらぶ', { heads, ans: await ans(page) });
    check(where, '何も無いとき：どこにも大きな0が無く、「準備している申請」は、まだ無いことと、始め方を言う', !(await page.locator('#v-me .k-cnt, #v-me .k-ans .n').allInnerTexts()).some(t => /^0/.test(t)) && (await page.locator('#me-apps').innerText()).includes('まだありません。') && (await page.locator('#me-apps a[href="#find"]').count()) === 1, await page.locator('#me-apps').innerText());
    check(where, '何も無いとき：「提出した申請」の節と、「ウォッチをすべて消す」は無い', (await page.locator('#me-done').count()) === 0 && (await page.locator('#me-keep button:has-text("ウォッチをすべて消す")').count()) === 0, undefined);
    await done();
  }
  {
    // いまの一覧に無い制度の記録は、名前を言えないが、残っていることを言い、消せて、もどせる
    const lost = { 'zz-gone': { ...RECORD, checks: { a: true } } };
    const { page, apps, focusOn, done } = await openSaved(R, where, { width: 390, saved: { 'yukue.profile': SAVED.person, 'yukue.apps': lost } });
    const row = page.locator('#me-apps [data-app="zz-gone"]');
    check(where, 'いまの一覧に無い制度の記録：残っていることを言う', (await row.count()) === 1 && (await row.innerText()).includes('前に準備した制度が、いまの一覧にありません。') && !(await page.locator('#me-apps').innerText()).includes('まだありません。'), await page.locator('#me-apps').innerText());
    await page.click('[data-drop="app:zz-gone"]');
    const gone = !(await apps())['zz-gone'];
    await page.click('#me-apps .k-undo button');
    check(where, 'いまの一覧に無い制度の記録：消せて、もどせる', gone && JSON.stringify(await apps()) === JSON.stringify(lost) && (await focusOn('[data-drop="app:zz-gone"]')), await apps());
    await done();
  }
  {
    // 提出した申請がたくさん：新しい順に5件、残りは数を言ってたたむ
    const can = data.programs.filter(p => p.apply);
    const day = n => new Date(Date.parse(today + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10);
    const apps = Object.fromEntries(can.map((p, i) => [p.id, { ...RECORD, step: 3, done: day((i * 7) % can.length) }]));
    const { page, done } = await openSaved(R, where, { width: 390, saved: { 'yukue.profile': SAVED.person, 'yukue.apps': apps } });
    const want = [...can].sort((a, b) => (apps[a.id].done < apps[b.id].done ? 1 : -1)).map(p => p.id);
    const seen = () => page.locator('#me-done [data-app]').evaluateAll(ls => ls.filter(l => l.getClientRects().length).map(l => l.dataset.app));
    const first = await seen();
    check(where, '提出した申請がたくさんあるとき：新しい順に5件を出し、残りは数を言ってたたむ', JSON.stringify(first) === JSON.stringify(want.slice(0, 5)) && (await page.locator('#me-done .k-cnt').innerText()) === `${can.length}件` && (await page.locator('#me-done .k-fold-t').innerText()) === `前に提出したもの（${can.length - 5}件）`, first);
    await page.click('#me-done .k-fold-t');
    check(where, '提出した申請：開くと、残りも新しい順に並ぶ', JSON.stringify(await seen()) === JSON.stringify(want), (await seen()).length);
    // 準備している申請が無いとき、帯は、次に言えることと、提出した数
    check(where, '提出した申請だけのとき：帯は「準備している申請は0件」と言わず、提出した数も言う', !/0件/.test(await page.locator('#v-me .k-band').innerText()) && (await page.locator('#v-me .k-band').innerText()).replace(/\s/g, '').includes(`提出した申請は、${can.length}件です。`), await page.locator('#v-me .k-band').innerText());
    await done();
  }
  {
    // 準備している申請が、どれも受付の終わったもの
    const over = data.programs.filter(p => p.apply && isOverP(p));
    if (!over.length) return skip(where, 'どれも受付が終わった申請', '申請の準備があり、受付が終わった制度が、データに無い');
    const { page, done } = await openSaved(R, where, { width: 1440, saved: { 'yukue.profile': SAVED.biz, 'yukue.apps': Object.fromEntries(over.map(p => [p.id, RECORD])) } });
    check(where, '準備している申請が、どれも受付の終わったものなら、そう言い、ボタンは「記録を見る」', (await page.locator('#v-me .k-band').innerText()).replace(/\s/g, '').includes('どれも、受付が終わっています。') && (await page.locator('#v-me .k-band .btn').textContent()).startsWith('記録を見る：') && (await page.locator('#me-apps [data-app] [data-act]').allTextContents()).every(t => t.startsWith('記録を見る')), await page.locator('#v-me .k-band').innerText());
    await done();
  }
}

/**
 * 読んでいる行は、時刻が変わっても動かさない（src/state/stayRows.ts）。「準備している申請」で、フォーカスのある行は、締切の時刻を過ぎても
 * もとの所に残り、フォーカスが離れたら、うしろへ移る。同じ時刻に締め切られる、ほかの行は、すぐに移る。制度をさがすの行は across.hour が見る
 */
async function stay(R) {
  const { browser, data, today, NOW_MS } = R;
  const where = '締切の時刻と、準備している申請の行';
  console.log(`\n== ${where} ==`);
  const HOUR = 15;
  const jst = (ymd, hms) => new Date(Date.parse(`${ymd}T${hms}+09:00`));
  const D = NOW_MS < jst(today, `${HOUR - 1}:50:00`).getTime() ? today : cases.addDays(today, 1);
  const { item } = cases.timedProgram(data, D, HOUR);
  const twin = { ...item, id: `${item.id}-2`, name: `${item.name}（2）` };
  const always = data.programs.find(p => p.apply && p.status === 'always');
  const files = { 'programs/curated.json': [item, twin, ...data.programs] };
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP', storageState: storageOf({ 'yukue.profile': SAVED.biz, 'yukue.apps': Object.fromEntries([item, twin, always].map(p => [p.id, RECORD])) }) });
  await context.route('**/*', cases.serve(BASE, files));
  await context.clock.install({ time: jst(D, `${HOUR - 1}:59:00`) });
  const page = await context.newPage();
  await page.goto(BASE + '#me');
  await page.waitForSelector(`#me-apps [data-app="${item.id}"]`);
  await page.waitForLoadState('networkidle');
  await page.locator(`#me-apps [data-app="${item.id}"] .k-act .btn`).focus();
  await context.clock.pauseAt(jst(D, `${HOUR - 1}:59:50`));
  const look = () => page.evaluate(() => ({ order: [...document.querySelectorAll('#me-apps [data-app]')].map(li => li.dataset.app).join(), at: document.activeElement.closest('[data-app]')?.dataset.app ?? '', act: document.activeElement.textContent, said: document.getElementById('ykSay').textContent.trim() }));
  const a = await look();
  await context.clock.fastForward('00:15');
  const b = await look();
  await page.keyboard.press('Shift+Tab');
  await context.clock.runFor(600);
  const c = await look();
  check(where, `${HOUR}時の前は、締切の近い順`, a.order === [item.id, twin.id, always.id].join() && a.at === item.id && a.said === '', a);
  check(where, `${HOUR}時を過ぎても、フォーカスのある行は、もとの所。フォーカスは、その行のボタンに残り、受付が終わったことを読み上げる。ほかの行は、うしろへ`, b.order === [item.id, always.id, twin.id].join() && b.at === item.id && b.act.startsWith('記録を見る') && b.said === 'この制度の受付は、終わりました。', b);
  check(where, 'フォーカスが離れたら、その行も、うしろへ移る', c.order === [always.id, item.id, twin.id].join() && c.at !== item.id, c);
  await context.close();
}

/**
 * 準備している申請の行と、申請の準備の帯：次にすることを、同じ文で言う。「あてはまる人だけ、いるもの」に印の無いものがあるあいだは、
 * どちらも「ぜんぶ終わりました」と言わない
 */
async function nextStep(R) {
  const { data, today } = R;
  const { isOverP } = progRules(today);
  const where = 'マイページ・次にすること';
  console.log(`\n== ${where} ==`);
  const { page, go, done } = await openSaved(R, where, { width: 390, saved: { 'yukue.profile': SAVED.person } });
  const flat = t => t.replace(/\s+/g, '');
  const tick = async sel => {
    const boxes = page.locator(sel);
    for (let i = 0; i < (await boxes.count()); i++) {
      if (await boxes.nth(i).isChecked()) continue;
      await boxes.nth(i).focus();
      await page.keyboard.press('Space');
    }
  };
  let seen = 0;
  for (const p of data.programs.filter(x => x.apply && !x.apply.draft && !isOverP(x))) {
    if (seen >= 2) break;
    const open = async () => {
      await go(`apply/${encodeURIComponent(p.id)}`);
      await page.waitForFunction(n => document.getElementById('ap-name')?.textContent === n, p.name);
    };
    const band = async () => (await page.locator('#v-apply .k-band .k-sup').allInnerTexts()).map(flat);
    const row = async () => {
      await go('me');
      return flat(await page.locator(`#me-apps [data-app="${p.id}"] .k-prog`).innerText());
    };
    await open();
    if (!(await page.locator('#ap-needs .k-ck.ap-some input').count())) continue;
    seen++;
    await tick('#ap-check .k-ck input, #ap-needs .k-ck:not(.ap-some) input');
    const [most, mine] = [await band(), await row()];
    check(where, `${p.id}：あてはまる人だけの書類が残っているとき、行も帯も「ぜんぶ終わりました」と言わず、同じ文`, !/ぜんぶ終わりました/.test(mine) && most.some(t => /あてはまる人だけ/.test(t) && mine.endsWith(t)), { most, mine });
    await open();
    await tick('#ap-needs .k-ck.ap-some input');
    const [all, end] = [await band(), await row()];
    check(where, `${p.id}：残りにも印を付けると、行も帯も「ぜんぶ終わりました」`, all.some(t => /^ぜんぶ終わりました/.test(t) && end.endsWith(t)), { all, end });
  }
  if (!seen) skip(where, '次にすること', 'あてはまる人だけの書類がある、受付中の制度が、データに無い');
  await done();
}

module.exports = { walk, undo, wipe, states, stay, nextStep };
