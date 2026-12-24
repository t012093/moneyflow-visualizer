/*
 * 部分「me」：マイページ。
 */
const fs = require('fs');
const cases = require('../lib/cases.cjs');
const { check } = require('../lib/kit.cjs');
const { SAVED } = require('../lib/visit.cjs');
/** マイページ：段階ごとの数 → すべて消す → もう1つの例 → 数の欄と日本語入力 → ファイルに保存・読み込み */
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
  // 段階ごとの数（制度をさがすの、絞りこみの札）
  await go('find');
  const LVS = ['high', 'when', 'later', 'maybe', 'no'];
  const chipCount = async lv => Number(await page.locator(`#v-find .fd-chips button:has(.fd-mk.${lv}) b`).innerText());
  const pCounts = {};
  for (const lv of LVS) pCounts[lv] = await chipCount(lv);
  await go('me');
  const tally = (await page.locator('#v-me .fd-tally li b').allInnerTexts()).map(Number);
  check(where, 'マイページ：段階ごとの数（制度をさがすと同じ）', JSON.stringify(tally) === JSON.stringify(LVS.map(lv => pCounts[lv])), tally);
  check(where, 'マイページ：設定はこのブラウザーの中にだけあると書く', (await text('#v-me .fd-store')).includes('このブラウザーの中にだけあります'), undefined);
  check(where, 'マイページ：「サンプル」と書かない', !(await text('#v-me')).includes('サンプル'), undefined);
  await page.click('#v-me .fd-store button:has-text("すべて消す")');
  check(where, '消す前に、もう一度たしかめる', (await count('#v-me button:has-text("もう一度押すと、すべて消えます")')) === 1 && (await page.evaluate(() => localStorage.getItem('yukue.profile'))) !== null, undefined);
  await page.click('#v-me button:has-text("もう一度押すと、すべて消えます")');
  check(
    where,
    'すべて消す（このサイトが保存したもの：設定・申請の記録・ウォッチ・パネルの開け閉めなど）',
    (await page.evaluate(() => Object.keys(localStorage).every(k => !k.startsWith('yukue.')))) && (await text('#v-me .fd-store .f-save')).startsWith('すべて消しました。'),
    await text('#v-me .fd-store .f-save')
  );
  await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
  check(where, 'マイページ：保存したことを伝える', (await text('#v-me .me-card .f-save')) === 'このブラウザーに保存しました', await text('#v-me .me-card .f-save'));
  check(where, 'マイページ：事業者の項目が出る', (await page.locator('#pf-staff').inputValue()) === '3' && (await page.locator('#pf-years').inputValue()) === '2', undefined);
  /*
   * 数の欄と日本語入力（Chromium の IME の命令 Input.imeSetComposition・insertText で、入力方法を動かす）：
   * 変換しているあいだは、入力方法が組み立てている字をそのまま見せ、設定にも「いまの設定で合う制度」の数にも入れない。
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
        tally: [...document.querySelectorAll('#v-me .fd-tally li b')].map(b => b.textContent).join(','),
        note: document.getElementById('n-staff') ? document.getElementById('n-staff').textContent : null,
        role: document.getElementById('n-staff') ? document.getElementById('n-staff').getAttribute('role') : null
      }));
    await page.fill('#pf-staff', '12');
    const want = (await field()).tally;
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
    check(where, 'マイページ：変換を確定すると 12 を保存し、「いまの設定で合う制度」は 12 で数える（入力方法を使わずに 12 と打ったときと同じ）', done.shown === '12' && done.stored === '12' && done.tally === want && done.note === '' && want !== empty, { done, want, empty });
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
     * その1行の置き場所：欄の枠（.field）の中ではなく、横に並んだ項目（.f-row）の直下に置き、並びの幅いっぱいに出す（keep.css の .f-row > .keep-stale）。
     * 欄の説明（h-staff）とその1行（n-staff）を、欄の aria-describedby で読む。前は枠の中にあって、1440px では1つの欄の幅（約200px）に押しこまれていた
     */
    const place = await page.evaluate(() => {
      const n = document.getElementById('n-staff');
      const row = n && n.closest('.f-row');
      const f = document.getElementById('pf-staff').closest('.field');
      const w = el => (el ? Math.round(el.getBoundingClientRect().width) : 0);
      return { parentIsRow: !!n && !!n.parentElement && n.parentElement.classList.contains('f-row'), inField: !!n && !!n.closest('.field'), cols: row ? getComputedStyle(row).gridTemplateColumns.split(' ').length : 0, note: w(n), row: w(row), field: w(f), below: !!n && Math.round(n.getBoundingClientRect().top) >= Math.round(f.getBoundingClientRect().bottom), describedby: document.getElementById('pf-staff').getAttribute('aria-describedby') };
    });
    check(
      where,
      `マイページ：数の欄の1行は、欄の枠の外で、横に並んだ項目の幅いっぱい（${size.name}px）。欄の下に出て、欄の説明として読む`,
      place.parentIsRow && !place.inField && place.row > 0 && Math.abs(place.note - place.row) <= 1 && place.below && place.describedby === 'h-staff n-staff' && (place.cols === 1 || place.note > place.field) && (size.width < 1440 || place.cols > 1),
      place
    );
    /*
     * 小数・マイナス・けた区切り（入力方法を使わずに打つ）：数にするのは、はじめの数字のまとまりだけ。けた区切りのカンマは黙って飛ばす。
     * 前は数字を全部つないで、1.5 を 15、-3 を 3 にし、1,200 には「「,」は数字ではない」と言っていた
     */
    for (const [id, typed, keep, note] of [
      ['years', '1.5', '1', '小数点から先は読みませんでした。1 を保存しました。'],
      ['staff', '-3', '', 'マイナスの数は入れられません。数字（例：12）で入れてください。'],
      ['staff', '1,200', '1200', '']
    ]) {
      const one = () =>
        page.evaluate(id => ({ shown: document.getElementById('pf-' + id).value, stored: JSON.parse(localStorage.getItem('yukue.profile') || '{}')[id], note: (document.getElementById('n-' + id) || { textContent: '' }).textContent.trim() }), id);
      await page.fill(`#pf-${id}`, '');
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
  // 締切をウォッチできる、あなたに合う制度のカード。データの日に無ければ、事業者の受付中の制度を作り（cases.cjs の openProgramFor）、
  // 設定とウォッチをこの文脈から写した、作った場合の文脈で、保存から読み込みまでを見る（この文脈の設定とウォッチは、そのまま）
  const dlFirst = () =>
    page.evaluate(() => {
      const b = [...document.querySelectorAll('#v-find .fd-card .prog-act button')].find(x => x.textContent.includes('締切をウォッチ'));
      const art = b && b.closest('.prog');
      return art ? { id: art.id.replace(/^prog-/, '') } : null;
    });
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
  const dlBtn = page.locator('#v-find .fd-card .prog-act button:has-text("締切をウォッチ")').first();
  const hasDl = (await dlBtn.count()) > 0;
  if (hasDl) await dlBtn.click();
  check(where, 'ファイルに保存・読み込み：あなたに合う制度のカードに「締切をウォッチ」がある（データに無ければ作る）', hasDl, dlC.item);
  await go('me');
  const stored = () => page.evaluate(() => ({ profile: JSON.parse(localStorage.getItem('yukue.profile')), watch: JSON.parse(localStorage.getItem('yukue.watch')) }));
  const before = await stored();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#v-me .fd-store button:has-text("ファイルに保存")')]);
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
  await page.click('#v-me .fd-store button:has-text("すべて消す")');
  await page.click('#v-me button:has-text("もう一度押すと、すべて消えます")');
  const wiped = await stored();
  check(where, 'すべて消したあとは、設定もウォッチもない', wiped.profile === null && wiped.watch === null, wiped);
  await page.setInputFiles('#v-me .fd-store input[type="file"]', { name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await page.waitForSelector('#v-me .fd-load.bad');
  check(where, 'ちがうファイルは断り、何も変えない', (await text('#v-me .fd-load.bad')).includes('ゆくえで保存した設定のファイルではありません') && (await stored()).profile === null, await text('#v-me .fd-load.bad'));
  await page.setInputFiles('#v-me .fd-store input[type="file"]', backupPath);
  await page.waitForSelector('#v-me .fd-load:not(.bad)');
  check(where, '読み込む前に、ファイルの中身を見せる', (await text('#v-me .fd-load')).includes('設定：事業者') && (await stored()).profile === null, await text('#v-me .fd-load'));
  // 読み込みは、ページを読み直さずに画面へ反映する（読み直すと、目印が消える）
  await page.evaluate(() => {
    window.__noReload = true;
  });
  await page.click('#v-me button:has-text("この内容で置きかえる")');
  await page.waitForFunction(() => (document.querySelector('#v-me .fd-store .f-save') || {}).textContent?.startsWith('ファイルから読み込みました'), null, { timeout: 5000 }).catch(() => {});
  const back = await stored();
  check(
    where,
    '読み込むと、設定とウォッチがもどる（ページは読み直さない）',
    JSON.stringify(back.profile) === JSON.stringify(before.profile) &&
      (!hasDl || JSON.stringify(back.watch && back.watch.deadlines) === JSON.stringify(before.watch.deadlines)) &&
      (await text('#v-me .fd-store .f-save')).startsWith('ファイルから読み込みました') && (await page.locator('#pf-staff').inputValue()) === '3' && (await page.evaluate(() => window.__noReload === true)),
    { back, status: await text('#v-me .fd-store .f-save') }
  );
  if (isOverlay) await closeDock();
  if (dlC.files) {
    await dlC.done();
    await go('me');
  }
}

module.exports = { walk };
