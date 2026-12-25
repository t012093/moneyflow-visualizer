/*
 * 部分「across」：どの画面でも同じでなければならないこと。画面をまわって、くらべる。
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { BASE, check, skip, listedGrants, getJson } = require('../lib/kit.cjs');
/*
 * ---------- 受付中の補助金の数は、どの画面でも1つ（AIのサーバーの決まりと同じ） ----------
 * ホームの数・「制度をさがす」の帯と一覧の件数・さがすの「制度・補助金」の行・「このサイトについて」の行が、同じ数で、
 * それが、新しく申し込む公募（新しい申請を受け付けていない窓口の印 procedure が無い）で締切を過ぎていないものの数
 * （yukue/server/src/tools.ts の jgrantIsCall かつ jgrantNotClosed）。除いたものは「制度をさがす」で、サーバーと同じことばで数を言う
 */
async function grantCounts(R) {
  const { browser, data, today } = R;
  const where = '受付中の補助金の数';
  console.log(`\n== ${where} ==`);
  // 新しい申請を受け付けていない窓口が、データの日に無ければ、印を付けた補助金を作り（cases.cjs の procedureGrant）、
  // この文脈のJグランツのファイルに足して答える（数は、足したファイルで数える）
  const procReal = cases.reals(data.jgrants.items.filter(g => g.procedure && (!g.end || g.end >= today)));
  // そのうち、題ではなく、公式の説明の文で分かったもの（told）は、名前と文も並べる。無ければ、文を付けて作る
  const toldReal = cases.reals(procReal.filter(g => g.told && !g.told.listed));
  const procC = toldReal.length ? null : cases.procedureGrant(data, today);
  if (procC) procC.item.told = { quote: '本年度の申込受付は終了いたしました。', read: cases.addDays(today, -1) };
  const jgData = procC ? { ...data, jgrants: procC.files['programs/jgrants.json'] } : data;
  cases.ran(where, '制度をさがす：除いたものの数を、AIのサーバーと同じことばで言う', procC ? procC.item : toldReal[0], '新しい申請を受け付けていない窓口のうち、公式の説明の文で分かったものが、データに無い', procC && procC.from);
  const told = procC ? [procC.item] : toldReal;
  const want = listedGrants(jgData, today).length;
  const procs = jgData.jgrants.items.filter(g => g.procedure && (!g.end || g.end >= today)).length;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', cases.serve(BASE, procC ? procC.files : {}));
  const page = await context.newPage();
  const num = s => (/([\d,]+)/.exec(s || '') || [])[1] || null;
  const go = async hash => {
    await page.evaluate(h => (window.location.hash = h), hash);
    await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
  };
  await page.goto(BASE + '#home');
  await page.waitForFunction(() => /\d/.test((document.querySelector('#homeGrantsH .hm-big') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
  const home = num(await page.locator('#homeGrantsH .hm-big').innerText());
  await go('find');
  await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
  await page.waitForFunction(() => /補助金は、[\d,]+件/.test((document.querySelector('#v-find .k-band .k-ans') || {}).textContent?.replace(/\s+/g, '') || ''), null, { timeout: 8000 }).catch(() => undefined);
  const find = num(await page.locator('#v-find .k-band .k-ans').innerText());
  // 帯の答えの下の、一覧の見出しの数
  const list = num(await page.locator('#v-find .k-sec .k-cnt').first().innerText());
  const procNote = (await page.locator('#v-find .fd-jg-proc').count()) ? (await page.locator('#v-find .fd-jg-proc').textContent()).replace(/\s+/g, '') : '';
  // 除いたものを開くと、公式の説明の文で分かった窓口の、名前（公式のページへのリンク）と文
  if (procNote) await page.locator('#v-find .fd-jg-proc button').first().click();
  const toldRows = await page.locator('#v-find .fd-jg-proc li').evaluateAll(ls => ls.map(li => ({ href: (li.querySelector('a') || { getAttribute: () => '' }).getAttribute('href'), t: li.innerText.replace(/\s+/g, '') })));
  await go('search');
  await page.waitForFunction(() => /受付中の補助金 ?[\d,]+件/.test(document.querySelector('#sx-t-programs')?.textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
  const search = num((/受付中の補助金 ?([\d,]+)件/.exec((await page.locator('#sx-t-programs').textContent()) || '') || [])[1]);
  await go('about');
  const about = num(await page.locator('#about-sources .k-row', { has: page.locator('h3', { hasText: /^受付中の補助金$/ }) }).locator('.k-days .n').textContent());
  const got = { home, find, list, search, about };
  check(where, `ホーム・制度をさがす・さがす・このサイトについての数が同じで、AIのサーバーの決まりの数（${want.toLocaleString('ja-JP')}件。新しい申請を受け付けていない窓口 ${procs}件は数えない）`, Object.values(got).every(v => v === want.toLocaleString('ja-JP')), got);
  check(
    where,
    '制度をさがす：除いたものの数を、AIのサーバーと同じことばで言う',
    procs > 0 && procNote.includes(`Jグランツには、このほかに、新しい申請を受け付けていない窓口（採択されたあとの手続き・公募が終わった補助金・練習用など）が${procs.toLocaleString('ja-JP')}件載っています。受付中の補助金ではないので、除いています。`),
    procNote
  );
  const flat = s => s.replace(/\s+/g, '');
  const toldOdd = told.filter(g => !toldRows.some(r => r.href === g.url && r.t.startsWith(flat(g.title)) && r.t.includes(flat(`Jグランツの説明の文に「${g.told.quote}」とあります（${forms.dayText(g.told.read, today)}に確認）。`))));
  check(where, `制度をさがす：除いたもののうち、公式の説明の文で分かった窓口（${told.length}件）は、名前（公式のページへのリンク）と、その文と、読んだ日を並べる`, toldRows.length === told.length && toldOdd.length === 0 && procNote.includes(`次の${told.length}件は、題ではなく、Jグランツの説明の文で分かったものです。`), { toldRows, odd: toldOdd.map(g => g.id) });
  await context.close();
}

/* ---------- 新しいタブで開くリンクは、どの画面でも、読み上げの名前でそう1回だけ伝える（390px） ---------- */
async function newTab(R) {
  const { browser, data, today } = R;
  const where = '新しいタブのひと言/390';
  console.log(`\n== ${where} ==`);
  const HINT = '（新しいタブで開きます）';
  // 政策の動きは、資料と出典の付いた1件を開いた形で見る（開いた中の資料のリンクも数える）
  const withDocs = data.updates.items.find(u => !u.noise && (u.docs || []).some(d => /^https:\/\//.test(d.url || '')) && (u.links || []).some(l => /^https:\/\//.test(l.url || '')));
  const rsIndex = await getJson('rs/index.json').catch(() => null);
  const rsPayees = await getJson('rs/payees.json').catch(() => null);
  const program = data.programs.find(p => p.link && /^https:/.test(p.link.url || '') && p.status !== 'closed' && !(p.deadline && p.deadline < today)) || data.programs[0];
  const matter = ((data.matters && data.matters.items) || []).find(m => m.links.some(l => /^https:/.test(l.url || '')));
  const pj = rsIndex && rsIndex.projects && rsIndex.projects[0];
  const py = rsPayees && rsPayees.items && rsPayees.items[0];
  // [画面の番地, 出そろったと分かる要素（無ければ、画面が出たことだけを待つ）]
  const stops = [
    ['home', '#v-home .hm-pj a[href="#projects"]'],
    withDocs ? [`updates/${encodeURIComponent(withDocs.id)}`, '#v-updates a.srcl'] : null,
    ['find', '#v-find a[target="_blank"]'],
    // 申請の準備は、公式のページへのリンクのある段階で。ウォッチは、案件を1つ開いた形で（何もウォッチしていない画面には、外へのリンクが無い）
    ...(program ? [[`apply/${program.id}/check`, '#v-apply h1'], [`apply/${program.id}/submit`, '#v-apply h1']] : []),
    ...(matter ? [[`watch/${encodeURIComponent(matter.id)}`, '#v-watch a[target="_blank"]']] : []),
    ['watch', null],
    ['connect', '#v-connect h1'],
    ['flow', '#v-flow a[target="_blank"]'],
    ['projects', '#v-projects .pj-over .pj-figs'],
    pj ? [`project/${pj.id}`, '#v-project .pj-title'] : null,
    py ? [`payee/${py.id}`, '#v-payee .pj-title'] : null,
    ['search', '#v-search #sx-what'],
    ['about', '#v-about a[target="_blank"]'],
    ['me', null]
  ];
  if (!withDocs) skip(where, '開いた政策の動きの中の資料と出典のリンク', '資料と出典の付いた動きがデータに無い');
  if (!pj || !py) skip(where, '事業と支出先の画面のリンク', '事業・支出先のデータが読めない');
  let all = 0;
  const lacking = [];
  const doubled = [];
  for (const stop of stops.filter(Boolean)) {
    const [hash, ready] = stop;
    const view = hash.split('/')[0];
    // 画面ごとに新しい文書で開く（前の画面のリンクが残らないように）
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.goto(BASE + '#' + hash);
    await page.waitForSelector(`section.view[data-view="${view}"]`);
    if (ready) await page.waitForSelector(ready, { state: 'attached', timeout: 15000 }).catch(() => undefined);
    await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'), null, { timeout: 15000 }).catch(() => undefined);
    // たたんだ所（details）も開いて、その中のリンクも見る（開けば読み上げで届くリンク）
    await page.evaluate(() => document.querySelectorAll('main details:not([open])').forEach(d => (d.open = true)));
    // 読み上げの名前は、ブラウザーの読み上げ用の木（アクセシビリティ・ツリー）から読む（見えない一言 .sr や aria-label を含めた、実際に聞こえる名前）
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('Accessibility.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'a[target="_blank"]' });
    let here = 0;
    for (const nodeId of nodeIds) {
      const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
      const ax = nodes.find(n => n.role && n.role.value === 'link') || nodes[0];
      // 読み上げに届かないリンク（閉じた答えの欄など、描かれていないもの）は数えない
      if (!ax || ax.ignored) continue;
      const name = ax.name ? String(ax.name.value) : '';
      const { attributes } = await cdp.send('DOM.getAttributes', { nodeId });
      const at = k => (attributes.indexOf(k) % 2 === 0 ? attributes[attributes.indexOf(k) + 1] : '');
      const href = at('href') || '';
      const times = name.split(HINT).length - 1;
      here++;
      if (times === 0) lacking.push({ view: hash, name: name.slice(0, 40), href: href.slice(0, 60) });
      if (times > 1) doubled.push({ view: hash, name: name.slice(0, 60) });
    }
    await cdp.detach();
    all += here;
    console.log(`  #${hash}：新しいタブで開くリンク ${here} 件`);
    await context.close();
  }
  check(where, `新しいタブで開くリンクは、どれも名前に「${HINT}」がある（${all} 件）`, all > 0 && lacking.length === 0, { lacking: lacking.length, first: lacking.slice(0, 5) });
  check(where, '「（新しいタブで開きます）」を2回言うリンクは無い', doubled.length === 0, doubled.slice(0, 5));
}

/*
 * ---------- 締切の時刻をまたぐ（開いたままのタブで、時計を動かして） ----------
 * 締切の日に「15時まで」とある制度と、その公募は、どの画面でも、15時までは「きょう…15時まで」、15時を過ぎると、読み込み直さなくても
 * 終わった状態になる（docs/dates.md）。読む人が打っている所・開いたもの・見ている所は、そのまま。タイマーが動かなかったタブも、
 * また見えたときに直る。読み込み直しても、同じことばになる
 */
async function hour(R) {
  const { browser, data, today, NOW_MS } = R;
  const where = '締切の時刻をまたぐ';
  console.log(`\n== ${where} ==`);
  const HOUR = 15;
  const jst = (ymd, hms) => new Date(Date.parse(`${ymd}T${hms}+09:00`));
  // 締切は、データの日（データが午後に集めたものなら、次の日）の15時
  const D = NOW_MS < jst(today, `${HOUR - 1}:50:00`).getTime() ? today : cases.addDays(today, 1);
  const { item, call, from, files } = cases.timedProgram(data, D, HOUR);
  cases.ran(where, '締切の日に時刻のある制度と、その公募', item, 'データの日が締切で、時刻のある制度が無い', from);
  const day = forms.dayText(D, D);
  const until = `${day}${HOUR}時まで`;
  const names = [item.name, call.title];
  const saved = {
    'yukue.profile': SAVED.biz,
    'yukue.apps': { [item.id]: { step: 0, checks: {}, q1: '', q2: '', draft: {}, done: '' } },
    'yukue.watch': { v: 1, matters: [], conds: [], deadlines: [{ key: `prog:${item.id}`, title: item.name, date: D }, { key: `up:${call.id}`, title: call.title, date: D }], seen: `${cases.addDays(D, -1)}T00:00:00.000Z` }
  };
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'ja-JP',
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: Object.entries(saved).map(([name, v]) => ({ name, value: JSON.stringify(v) })) }] }
  });
  await context.route('**/*', cases.serve(BASE, files));
  await context.clock.install({ time: jst(D, `${HOUR - 1}:59:00`) });
  const errors = [];
  const tab = async hash => {
    const page = await context.newPage();
    page.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !/ERR_FAILED/.test(m.text())) errors.push(`${hash}：${m.text()}`);
    });
    page.on('pageerror', e => errors.push(`${hash}：${e}`));
    await page.goto(BASE + '#' + hash);
    await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
    await page.waitForLoadState('networkidle');
    return page;
  };
  /** その名前のある行（中の行は、いちばん内側だけ）の、いる所（id のある、いちばん近い入れ物）と文（すき間は除く） */
  const rowsOf = (page, name) =>
    page.evaluate(n => {
      const has = el => el.textContent.includes(n);
      return [...document.querySelectorAll('main li')].filter(li => has(li) && ![...li.querySelectorAll('li')].some(has)).map(li => ({ at: (li.parentElement.closest('[id]') || {}).id || '', t: li.innerText.replace(/\s+/g, '') }));
    }, name);
  const flat = async (page, sel) => ((await page.locator(sel).first().innerText({ timeout: 5000 }).catch(() => '')) || '').replace(/\s+/g, '');
  const card = `[id="up-${call.id}"]`;

  const at = {
    home: await tab('home'),
    find: await tab('find'),
    watch: await tab('watch'),
    apply: await tab(`apply/${item.id}`),
    me: await tab('me'),
    updates: await tab(`updates/${call.id}`),
    search: await tab(`search/${encodeURIComponent(cases.MARK.replace('：', ''))}`),
    flow: await tab(`flow/${item.theme}`)
  };
  /** どの画面の、その制度と公募の行も、残らず読む */
  const readAll = async pages => {
    const out = {};
    for (const [k, page] of Object.entries(pages)) out[k] = { prog: await rowsOf(page, names[0]), call: await rowsOf(page, names[1]) };
    // 政策の動きは、公募を1件だけ開いた形（一覧の行ではない）
    out.updates.call = [{ at: '', t: await flat(pages.updates, card) }];
    out.band = await flat(pages.apply, '#v-apply .k-band');
    out.pond = await flat(pages.home, '#homeWatch, .hm-pond');
    out.group = await pages.find.evaluate(id => ((document.getElementById(id) || document.body).closest('.k-sec') || { querySelector: () => null }).querySelector('h2')?.textContent || '', `prog-${item.id}`);
    return out;
  };
  const texts = o => ['home', 'find', 'watch', 'me', 'updates', 'search', 'flow'].flatMap(k => [...o[k].prog, ...o[k].call].map(r => ({ view: k, ...r })));

  /* ---- 読む人が、打っている・開いている ---- */
  const typed = '書きかけの文';
  const area = at.apply.locator('#v-apply textarea').first();
  await area.fill(typed);
  await area.evaluate(el => {
    el.setSelectionRange(3, 3);
    window.ykArea = el;
  });
  const placeOf = page => page.evaluate(() => Math.round(document.activeElement.getBoundingClientRect().top));
  await at.search.fill('#v-search .k-ask .inp', `${cases.MARK.replace('：', '')} ${HOUR}`);
  const more = at.find.locator(`[id="prog-${item.id}"] .k-more-b`);
  await more.click();

  await context.clock.pauseAt(jst(D, `${HOUR - 1}:59:50`));
  const before = await readAll(at);
  const top = await placeOf(at.apply);
  const b = texts(before);
  check(where, `${HOUR}時の前：制度も公募も、どの画面にもある（ホーム・制度をさがす・ウォッチ・マイページ・政策の動き・さがす・お金の流れ）`, ['home', 'find', 'watch', 'me', 'updates', 'search', 'flow'].every(k => before[k].prog.length + before[k].call.length > 0) && before.home.prog.length >= 3 && before.home.call.length >= 2 && before.watch.prog.length && before.watch.call.length && before.search.prog.length && before.search.call.length, Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v.prog ? [v.prog.length, v.call.length] : v])));
  check(where, `${HOUR}時の前：どの行も、締切を「${day}」の「${HOUR}時」と、時刻まで言う`, b.every(r => r.t.includes(`${day}${HOUR}時`)), b.filter(r => !r.t.includes(`${day}${HOUR}時`)));
  check(where, `${HOUR}時の前：申請の準備の帯は「締切は、きょうです。${until}」`, before.band.includes(`締切は、きょうです。${until}`), before.band);

  /* ---- 15時を過ぎる ---- */
  await context.clock.fastForward('00:15');
  await at.home.waitForFunction(n => ![...document.querySelectorAll('#homeAgenda li')].some(li => li.textContent.includes(n)), names[0], { timeout: 5000, polling: 100 }).catch(() => undefined);
  const after = await readAll(at);
  const a = texts(after);
  const said = k => [...after[k].prog, ...after[k].call].map(r => r.t);
  check(where, `${HOUR}時を過ぎると、読み込み直さなくても、「きょう」「${HOUR}時まで（あと…）」と言う行が、どの画面にも無い`, a.every(r => !/きょうまで|^きょう|あと\d+日/.test(r.t) && !r.t.includes('公募中')), a.filter(r => /きょうまで|^きょう|あと\d+日|公募中/.test(r.t)));
  check(where, 'ホーム：これからの締切・使える制度・ウォッチ中の締切から、無くなる', after.home.prog.length === 0 && after.home.call.length === 0 && names.every(n => !after.pond.includes(n)), { rows: after.home, pond: after.pond });
  check(where, '制度をさがす：受付が終わった節へ移り、「締切を過ぎました」と言う', after.group === '受付が終わった' && said('find').length === 1 && said('find')[0].startsWith('締切を過ぎました'), { group: after.group, rows: said('find') });
  check(where, 'ウォッチ：制度も公募も「締切を過ぎました」', said('watch').length === before.watch.prog.length + before.watch.call.length && said('watch').every(t => t.includes('締切を過ぎました')), said('watch'));
  check(where, `申請の準備の帯は、受付が終わったことと「締切の${day}${HOUR}時を過ぎました。」、「次の回を待つ」`, after.band.includes('この回の受付は、終わりました。') && after.band.includes(`締切の${day}${HOUR}時を過ぎました。`) && after.band.includes('次の回を待つ'), after.band);
  check(where, 'マイページ：準備している申請に「受付が終わっています」と「記録を見る」', (await flat(at.me, 'main')).includes('受付が終わっています') && said('me').some(t => t.includes('記録を見る')), said('me'));
  check(where, '政策の動き・さがす・お金の流れ：公募は「公募は終了」と、締め切られた日', ['updates', 'search', 'flow'].every(k => after[k].call.length > 0 && after[k].call.every(r => r.t.includes('公募は終了') && r.t.includes(`${day}で締め切られました`))), { updates: after.updates.call, search: after.search.call, flow: after.flow.call });
  check(where, '政策の動き：締切をウォッチするボタンは、もう出さない', (await at.updates.locator(`${card} .up-watch, ${card} button[aria-pressed]`).filter({ hasText: '締切' }).count()) === 0, await flat(at.updates, card));

  /* ---- 読む人の場所・フォーカス・打った文・開いたもの ---- */
  const kept = await at.apply.evaluate(() => ({ same: document.activeElement === window.ykArea, there: window.ykArea.isConnected, v: window.ykArea.value, caret: window.ykArea.selectionStart }));
  check(where, '申請の準備：打っている欄は消えず、フォーカス・打った文・カーソルの場所がそのまま', kept.same && kept.there && kept.v === typed && kept.caret === 3, kept);
  check(where, '申請の準備：打っている欄は、画面の同じ高さにある', Math.abs((await placeOf(at.apply)) - top) <= 1, { before: top, after: await placeOf(at.apply) });
  const step = await flat(at.apply, '#ap-draft');
  check(where, '申請の準備：下書きの所に、終わったことと、書いた文がどうなるかを言い、作るボタンは無くなる', step.includes('この回の受付は、終わりました。書いた文は、このブラウザーに残っています。この欄は、この画面を離れると出なくなります。いるものは、写しておいてください。') && (await at.apply.locator('#ap-make').count()) === 0, step);
  check(where, '申請の準備：終わったことを、1回だけ読み上げる', (await flat(at.apply, '#ykSay')) === 'この回の受付は、終わりました。', await flat(at.apply, '#ykSay'));
  check(where, `申請の準備：${HOUR}時の前に出していた人のために、その日のうちは「提出していたら、記録する」`, (await at.apply.locator('#ap-done-b').textContent()) === '提出していたら、記録する', undefined);
  check(where, '制度をさがす：開いた「くわしく」は、開いたまま', (await more.getAttribute('aria-expanded')) === 'true' && (await at.find.locator(`[id="prog-${item.id}"] .fd-dl`).count()) === 1, undefined);
  check(where, 'さがす：打っていることばは、そのまま', (await at.search.inputValue('#v-search .k-ask .inp')) === `${cases.MARK.replace('：', '')} ${HOUR}`, await at.search.inputValue('#v-search .k-ask .inp'));

  /* ---- 読み込み直しても、同じことば ---- */
  await at.search.fill('#v-search .k-ask .inp', cases.MARK.replace('：', ''));
  await more.click();
  const live = await readAll(at);
  for (const page of Object.values(at)) await page.reload({ waitUntil: 'networkidle' });
  const again = await readAll(at);
  check(where, '読み込み直しても、どの画面も同じことば（開いたままのタブと同じ）', JSON.stringify(again) === JSON.stringify(live), Object.keys(live).filter(k => JSON.stringify(again[k]) !== JSON.stringify(live[k])).map(k => ({ view: k, tab: live[k], reloaded: again[k] })));
  check(where, '申請の準備：開き直すと、下書きの段階は出さない（書いた文は、記録に残っている）', (await at.apply.locator('#v-apply textarea').count()) === 0 && (await at.apply.evaluate(id => JSON.parse(localStorage.getItem('yukue.apps'))[id].q1, item.id)) === typed, undefined);
  check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
  await context.close();

  /* ---- タイマーが動かないまま過ぎたタブは、また見えたときに直る。AIに聞くの答えも、その時刻で変わる ---- */
  const late = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await late.route('**/*', cases.serve(BASE, files));
  await late.clock.install({ time: jst(D, `${HOUR - 1}:59:00`) });
  const page = await late.newPage();
  await page.goto(BASE + '#search/' + encodeURIComponent(cases.MARK.replace('：', '')));
  await page.waitForFunction(n => [...document.querySelectorAll('main li')].some(li => li.textContent.includes(n)), names[0], { timeout: 15000 });
  await page.click('.hdr .btn-ai');
  await page.waitForSelector('#shell.dock-open');
  const ask = async q => {
    const n = await page.locator('.dock .msg.ai').count();
    await page.fill('#q', q);
    await page.keyboard.press('Enter');
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, n, { timeout: 15000 });
    await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
    return (await page.locator('.dock .msg.ai .bub').last().innerText()).replace(/\s+/g, '');
  };
  const Q = `「${item.name}」の締切は？`;
  const first = await ask(Q);
  check(where, `AIに聞く（${HOUR}時の前）：締切を、時刻まで答える`, first.includes(`${cases.md(D)}${HOUR}時まで`) && !/過ぎ|終わ/.test(first), first);
  await page.clock.setSystemTime(jst(D, `${HOUR}:20:00`));
  await page.waitForTimeout(200);
  const still = (await rowsOf(page, names[0])).map(r => r.t);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(300);
  const now = (await rowsOf(page, names[0])).map(r => r.t);
  check(where, 'タイマーが遅れたタブも、また見えたときに「締切を過ぎました」になる', still.length === 1 && still[0].startsWith('きょう') && now.length === 1 && now[0].startsWith('締切を過ぎました'), { still, now });
  const second = await ask(Q);
  check(where, `AIに聞く（${HOUR}時のあと）：締切を過ぎたと答える`, /過ぎ/.test(second) && second.includes(`${day}${HOUR}時`), second);
  await late.close();
}

/*
 * ---------- 締切の時刻をまたぐ：人が確かめた制度の無い、Jグランツの補助金 ----------
 * 時刻は、Jグランツの記録（endTime・deadlineTime）から。15時までは、どの画面でも「きょう…15時まで」で受付中と数え、15時を過ぎると、
 * 読み込み直さなくても、数と一覧から外れ、ウォッチは「締切を過ぎました」、その公募は「公募は終了」になる。
 * 同じ日が締切でも、時刻の無い補助金は、その日の終わりまで受付中のまま。読み込み直しても、同じことばになる
 */
async function grantHour(R) {
  const { browser, data, today, NOW_MS } = R;
  const where = '締切の時刻をまたぐ/Jグランツの補助金';
  console.log(`\n== ${where} ==`);
  const HOUR = 15;
  const jst = (ymd, hms) => new Date(Date.parse(`${ymd}T${hms}+09:00`));
  const D = NOW_MS < jst(today, `${HOUR - 1}:50:00`).getTime() ? today : cases.addDays(today, 1);
  const { item, allDay, call, from, files } = cases.timedGrant(data, D, HOUR);
  cases.ran(where, '締切の日に時刻のある、Jグランツの補助金と、その公募', item, 'データの日が締切で、時刻のある補助金が無い', from);
  const day = forms.dayText(D, D);
  const WORD = cases.MARK.replace('：', '');
  const watch = {
    v: 1,
    matters: [],
    conds: [],
    deadlines: [{ key: `jg:${item.id}`, title: item.title, date: D }, { key: `jg:${allDay.id}`, title: allDay.title, date: D }],
    seen: `${cases.addDays(D, -1)}T00:00:00.000Z`
  };
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'ja-JP',
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'yukue.watch', value: JSON.stringify(watch) }] }] }
  });
  await context.route('**/*', cases.serve(BASE, files));
  await context.clock.install({ time: jst(D, `${HOUR - 1}:59:00`) });
  const errors = [];
  const tab = async hash => {
    const page = await context.newPage();
    page.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !/ERR_FAILED/.test(m.text())) errors.push(`${hash}：${m.text()}`);
    });
    page.on('pageerror', e => errors.push(`${hash}：${e}`));
    await page.goto(BASE + '#' + hash);
    await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
    await page.waitForLoadState('networkidle');
    return page;
  };
  /** 見えている文（すき間は除く）。無ければ '' */
  const flat = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).replace(/\s+/g, '') : '');
  const at = { home: await tab('home'), find: await tab('find'), watch: await tab('watch'), updates: await tab(`updates/${call.id}`), search: await tab(`search/${encodeURIComponent(WORD)}`) };
  // 一覧は、作った2件だけに絞る。ホームは、いちばん近い締切の列を全部開く
  await at.find.click('#v-find .fd-modes button:has-text("受付中の補助金")');
  await at.find.fill('#jgQ', WORD);
  const openColumn = async () => {
    const more = at.home.locator('#v-home .hm-due .f2-col').first().locator('button', { hasText: /^ほか\d+件/ });
    if (await more.count()) await more.first().click();
  };
  await openColumn();
  const filtered = () => at.find.waitForFunction(() => (document.querySelector('#fd-grants h2') || {}).textContent === '見つかった補助金', null, { timeout: 5000 }).catch(() => undefined);
  await filtered();
  const readAll = async () => ({
    // ホーム：受付中の補助金の数と、いちばん近い締切の列の、作った2件の行
    total: Number((await flat(at.home, '#homeGrantsH .hm-big')).replace(/\D/g, '')),
    home: await at.home.evaluate(ids => Object.fromEntries(ids.map(id => [id, ((document.getElementById(`hj-${id}`) || { closest: () => null }).closest('li') || { innerText: '' }).innerText.replace(/\s+/g, '')])), [item.id, allDay.id]),
    find: { n: await flat(at.find, '#fd-grants .k-cnt'), rows: await at.find.locator('#fd-grants .k-rows > .fd-jg').evaluateAll(ls => ls.map(li => [li.id.slice(3), li.querySelector('.k-when').textContent.replace(/\s+/g, '')])) },
    watch: { hour: await flat(at.watch, `[id="wd-jg:${item.id}"]`), day: await flat(at.watch, `[id="wd-jg:${allDay.id}"]`) },
    call: await flat(at.updates, `[id="up-${call.id}"]`),
    search: await at.search.evaluate(
      names => names.map(n => [...document.querySelectorAll('#v-search li')].filter(li => li.textContent.replace(/\s+/g, '').includes(n) && !li.querySelector('li')).map(li => li.innerText.replace(/\s+/g, ''))),
      [item.title, allDay.title].map(x => x.replace(/\s+/g, ''))
    )
  });
  await context.clock.pauseAt(jst(D, `${HOUR - 1}:59:50`));
  const b = await readAll();
  const until = `${day}${HOUR}時まで`;
  check(where, `${HOUR}時の前：制度をさがすの一覧に2件。いつまでに時刻が付き、同じ日のものは、時刻のあるほうが先`, b.find.n === '2件' && JSON.stringify(b.find.rows) === JSON.stringify([[item.id, `きょう${until}`], [allDay.id, `きょう${day}まで`]]), b.find);
  check(where, `${HOUR}時の前：ホームの列の行は「${HOUR}時まで」、時刻の無いものは、時刻を言わない`, b.total > 1 && b.home[item.id].includes(`${HOUR}時まで`) && !!b.home[allDay.id] && !/\d時/.test(b.home[allDay.id].replace(allDay.title, '')), { total: b.total, home: b.home });
  check(where, `${HOUR}時の前：ウォッチは「きょう ${until}」`, b.watch.hour.startsWith('きょう') && b.watch.hour.includes(until) && b.watch.day.startsWith('きょう') && b.watch.day.includes(`${day}まで`), b.watch);
  check(where, `${HOUR}時の前：公募の動きは「公募中」と、締切の時刻`, b.call.includes('公募中') && b.call.includes(`締切${day}${HOUR}時`), b.call);
  check(where, `${HOUR}時の前：さがすの、補助金の行も公募の行も、時刻まで言う`, b.search[0].length === 2 && b.search[0].every(t => t.includes(until)) && b.search[1].length === 1 && b.search[1][0].includes(`${day}まで`), b.search);

  /* ---- 15時を過ぎる ---- */
  await context.clock.fastForward('00:15');
  await at.home.waitForFunction(id => !document.getElementById(id), `hj-${item.id}`, { timeout: 5000, polling: 100 }).catch(() => undefined);
  const a = await readAll();
  check(where, `${HOUR}時を過ぎると、読み込み直さなくても、制度をさがすの一覧と数から外れる。時刻の無いものは、受付中のまま`, a.find.n === '1件' && JSON.stringify(a.find.rows) === JSON.stringify([[allDay.id, `きょう${day}まで`]]), a.find);
  check(where, 'ホーム：受付中の補助金の数が1つ減り、列からも無くなる', a.total === b.total - 1 && a.home[item.id] === '' && a.home[allDay.id] === b.home[allDay.id], { before: b.total, after: a.total, home: a.home });
  check(where, 'ウォッチ：「締切を過ぎました」。時刻の無いものは、そのまま', a.watch.hour.startsWith('締切を過ぎました') && a.watch.hour.includes(`${day}${HOUR}時`) && a.watch.day === b.watch.day, a.watch);
  check(where, '政策の動き：「公募は終了」と、締め切られた日', a.call.includes('公募は終了') && a.call.includes(`${day}で締め切られました`) && !a.call.includes('公募中'), a.call);
  check(where, 'さがす：補助金の行は無くなり、公募の行は「公募は終了」', a.search[0].length === 1 && a.search[0][0].includes('公募は終了') && JSON.stringify(a.search[1]) === JSON.stringify(b.search[1]), a.search);

  /* ---- その補助金を指すアドレス・読み込み直し ---- */
  const link = await tab(`find/${item.id}`);
  const said = await flat(link, '#v-find');
  check(where, 'その補助金を指すアドレスは、受付が終わった日と時刻を言う', said.includes(`受付は${day}${HOUR}時で終わりました。`), said.slice(0, 200));
  await link.close();
  for (const page of Object.values(at)) await page.reload({ waitUntil: 'networkidle' });
  if ((await at.find.locator('#jgQ').count()) === 0) await at.find.click('#v-find .fd-modes button:has-text("受付中の補助金")');
  await at.find.fill('#jgQ', WORD);
  await filtered();
  await openColumn();
  const again = await readAll();
  check(where, '読み込み直しても、どの画面も同じことば（開いたままのタブと同じ）', JSON.stringify(again) === JSON.stringify(a), Object.keys(a).filter(k => JSON.stringify(again[k]) !== JSON.stringify(a[k])).map(k => ({ view: k, tab: a[k], reloaded: again[k] })));
  check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
  await context.close();
}

module.exports = { grantCounts, newTab, hour, grantHour };
