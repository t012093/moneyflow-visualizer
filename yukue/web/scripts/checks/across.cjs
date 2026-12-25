/*
 * 部分「across」：どの画面でも同じでなければならないこと。画面をまわって、くらべる。
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { BASE, check, skip, listedGrants, getJson, fontsSettled } = require('../lib/kit.cjs');
const { sameNames } = require('./shared/names.cjs');
const { pagesOf, storageOf, savedOf, toPage, calm, still } = require('./shared/pages.cjs');
/*
 * ---------- 受付中の補助金の数は、どの画面でも1つ（AIのサーバーの決まりと同じ） ----------
 * ホームの数・「制度をさがす」の帯と一覧の件数・さがすの「制度・補助金」の行・「このサイトについて」の行が、同じ数で、
 * それが、新しく申し込む公募（採択のあとの手続き・練習用の窓口の印 procedure が無い）で締切を過ぎていないものの数
 * （yukue/server/src/tools.ts の jgrantIsCall かつ jgrantNotClosed）。除いたものは「制度をさがす」で、サーバーと同じことばで数を言う
 */
async function grantCounts(R) {
  const { browser, data, today } = R;
  const where = '受付中の補助金の数';
  console.log(`\n== ${where} ==`);
  // 採択のあとの手続き・練習用の窓口が、データの日に無ければ、印を付けた補助金を作り（cases.cjs の procedureGrant）、
  // この文脈のJグランツのファイルに足して答える（数は、足したファイルで数える）
  const procReal = cases.reals(data.jgrants.items.filter(g => g.procedure && (!g.end || g.end >= today)));
  const procC = procReal.length ? null : cases.procedureGrant(data, today);
  const jgData = procC ? { ...data, jgrants: procC.files['programs/jgrants.json'] } : data;
  cases.ran(where, '制度をさがす：除いたものの数を、AIのサーバーと同じことばで言う', procC ? procC.item : procReal[0], '採択のあとの手続き・練習用の窓口が、データに無い', procC && procC.from);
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
  await go('search');
  await page.waitForFunction(() => /受付中の補助金 ?[\d,]+件/.test(document.querySelector('#sx-t-programs')?.textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
  const search = num((/受付中の補助金 ?([\d,]+)件/.exec((await page.locator('#sx-t-programs').textContent()) || '') || [])[1]);
  await go('about');
  const about = num(await page.locator('#about-sources .k-row', { has: page.locator('h3', { hasText: /^受付中の補助金$/ }) }).locator('.k-days .n').textContent());
  const got = { home, find, list, search, about };
  check(where, `ホーム・制度をさがす・さがす・このサイトについての数が同じで、AIのサーバーの決まりの数（${want.toLocaleString('ja-JP')}件。採択のあとの手続き・練習用の窓口 ${procs}件は数えない）`, Object.values(got).every(v => v === want.toLocaleString('ja-JP')), got);
  check(
    where,
    '制度をさがす：除いたものの数を、AIのサーバーと同じことばで言う',
    procs > 0 && procNote.includes(`Jグランツには、このほかに、新しく申し込めない窓口が${procs.toLocaleString('ja-JP')}件載っています。採択されたあとの手続き（交付申請・実績報告など）と、受付の終わった補助金と、練習用の窓口です。受付中の補助金には数えていません。`),
    procNote
  );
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
  // ホームの列のための、別の制度と、同じ公募のJグランツの補助金（全国のもの。一覧の先頭に置いて、ホームの列に見えるようにする）
  const grant = { ...data.jgrants.items[0], id: 'synhourgrant', title: `${cases.MARK}列に出る補助金`, area: '全国', start: cases.addDays(D, -7), end: D, url: `https://www.jgrants-portal.go.jp/subsidy/synhourgrant` };
  delete grant.procedure;
  const joined = { ...item, id: `${cases.SYN}hour-joined`, name: `${cases.MARK}列に出る補助金の制度`, link: { name: 'Jグランツ', url: grant.url } };
  files['programs/curated.json'] = [...files['programs/curated.json'], joined];
  files['programs/jgrants.json'] = { ...data.jgrants, items: [grant, ...data.jgrants.items] };
  cases.ran(where, '締切の日に時刻のある制度と、その公募', item, 'データの日が締切で、時刻のある制度が無い', from);
  const day = forms.dayText(D, D);
  const until = `${day}${HOUR}時まで`;
  const names = [item.name, call.title];
  const saved = {
    'yukue.profile': SAVED.biz,
    'yukue.apps': { [item.id]: { step: 0, checks: {}, q1: '', q2: '', draft: {}, done: '' } },
    'yukue.watch': { v: 1, matters: [], conds: [{ id: 'syn', q: `${HOUR}時までの補助金`, words: [`${HOUR}時までの`], kind: ['補助金・助成金'], aud: [], theme: [], area: [] }], deadlines: [{ key: `prog:${item.id}`, title: item.name, date: D }, { key: `up:${call.id}`, title: call.title, date: D }], seen: `${cases.addDays(D, -1)}T00:00:00.000Z` }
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
    out.column = await pages.home.evaluate(n => ([...document.querySelectorAll('.hm-gr li')].find(li => li.textContent.includes(n))?.innerText || '').replace(/\s+/g, ''), grant.title);
    out.group = await pages.find.evaluate(id => ((document.getElementById(id) || document.body).closest('.k-sec') || { querySelector: () => null }).querySelector('h2')?.textContent || '', `prog-${item.id}`);
    return out;
  };
  const texts = o => ['home', 'find', 'watch', 'me', 'updates', 'search', 'flow'].flatMap(k => [...o[k].prog, ...o[k].call].map(r => ({ view: k, ...r })));

  // ウォッチの行：締切の札と、待ち受けの行・合ったもの（開いておく）
  const inStand = r => /^ws/.test(r.at);
  const tiles = o => [...o.watch.prog, ...o.watch.call].filter(r => !inStand(r));
  const hits = o => [...o.watch.prog, ...o.watch.call].filter(inStand);
  await at.watch.locator('[id="ws-syn"] .k-act button[aria-expanded]').first().click();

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
  const standBefore = await flat(at.watch, '[id="ws-syn"] .k-txt, [id="ws-syn"]');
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
  check(where, `ホームの、締切の日の列：その回の「締切は、きょう${HOUR}時まで」。過ぎると、過ぎたことを言い、ウォッチのボタンは出さない`, before.column.includes(`締切は、きょう${HOUR}時まで`) && before.column.includes('締切をウォッチ') && after.column.includes(`締切の${HOUR}時を過ぎました`) && !after.column.includes('ウォッチ'), { before: before.column, after: after.column });
  check(where, '制度をさがす：受付が終わった節へ移り、「締切を過ぎました」と言う', after.group === '受付が終わった' && said('find').length === 1 && said('find')[0].startsWith('締切を過ぎました'), { group: after.group, rows: said('find') });
  check(where, 'ウォッチ：制度も公募も「締切を過ぎました」', [after, before].every(o => tiles(o).length === 2) && tiles(after).every(r => r.t.includes('締切を過ぎました')), { after: after.watch, before: before.watch });
  check(where, `ウォッチ：待ち受けに合う制度と公募も、${HOUR}時まで（時刻も言う）。過ぎると、もう合わない`, hits(before).length === 2 && standBefore.includes(`${until}ほか1件`) && hits(before).every(r => r.t.includes(`${day}${HOUR}時`)) && hits(after).length === 0, { row: standBefore, before: hits(before), after: hits(after) });
  check(where, `申請の準備の帯は、受付が終わったことと「締切の${day}${HOUR}時を過ぎました。」、「次の回を待つ」`, after.band.includes('この回の受付は、終わりました。') && after.band.includes(`締切の${day}${HOUR}時を過ぎました。`) && after.band.includes('次の回を待つ'), after.band);
  check(where, 'マイページ：準備している申請に「受付が終わっています」と「記録を見る」', (await flat(at.me, 'main')).includes('受付が終わっています') && said('me').some(t => t.includes('記録を見る')), said('me'));
  check(where, '政策の動き・さがす・お金の流れ：公募は「公募は終了」と、締め切られた日と時刻', ['updates', 'search', 'flow'].every(k => after[k].call.length > 0 && after[k].call.every(r => r.t.includes('公募は終了') && r.t.includes(`${day}${HOUR}時で締め切られました`))), { updates: after.updates.call, search: after.search.call, flow: after.flow.call });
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
 * ---------- 読み上げの名前：行き先のちがうボタンが、同じ名前にならない（1440px・390px。閉じたままと、ぜんぶ開いて） ----------
 * 重なりやすい形で見る：同じ日に同じことが起きた2つの法案を追っていて（ウォッチとホームに、同じ文の行が2つ並ぶ）、
 * 同じ題の意見募集を2つの府省が出している（政策の動き）
 */
async function names(R) {
  const { browser, data, today } = R;
  const EVENT = '確かめ用の同じ日の決定';
  const bills = ((data.matters && data.matters.items) || []).filter(m => m.origin === 'bill' && !m.stop).slice(0, 2);
  const moved = bills.map(m => ({ ...m, cur: m.steps.length - 1, events: [...m.events, { date: today, at: m.steps.length - 1, text: EVENT, links: m.links }], updatedAt: today }));
  const [first] = data.updates.items.filter(u => !u.noise);
  const twin = { ...first, id: `${cases.SYN}same-title`, ministry: '環境省', links: [{ name: '発表', url: 'https://www.example.go.jp/same' }] };
  const files = {
    'matters.json': { ...data.matters, items: [...moved, ...data.matters.items.filter(m => !bills.includes(m))] },
    'updates/latest.json': { ...data.updates, items: [first, twin, ...data.updates.items.filter(u => u !== first)] }
  };
  const saved = savedOf(R);
  saved['yukue.watch'] = { ...saved['yukue.watch'], matters: moved.map(m => ({ id: m.id, cur: m.cur - 1, title: m.title })) };
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const where = `読み上げの名前/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 700, locale: 'ja-JP', storageState: storageOf(saved) });
    await context.route('**/*', cases.serve(BASE, files));
    const page = await context.newPage();
    const pages = [...pagesOf(R).filter(p => p.who === 'used' && !p.ask), { name: 'さがす（省エネ）', hash: `search/${encodeURIComponent('省エネ')}`, view: 'search', ready: '#v-search .sx-row' }];
    for (const p of pages) {
      const at = `${decodeURIComponent(p.hash)}${p.mode ? `（${p.mode}）` : ''}`;
      await toPage(page, p);
      // 作った2つの形が、ほんとうに並んでいる
      if (p.view === 'watch') check(where, `ウォッチ：前回からの動きに「${EVENT}」が2つ`, (await page.locator('#w-moved .w-mv', { hasText: EVENT }).count()) === 2);
      if (p.view === 'home') check(where, `ホーム：ウォッチ中の変化に「${EVENT}」が2つ`, (await page.locator('#homeWatchRows li', { hasText: EVENT }).count()) === 2);
      await sameNames(page, where, at);
      for (let i = 0; i < 3; i++) {
        const n = await page.evaluate(() => {
          const shut = [...document.querySelectorAll('main button[aria-expanded="false"], main details:not([open]) > summary')].filter(e => e.getClientRects().length && !e.disabled);
          shut.forEach(e => e.click());
          return shut.length;
        });
        if (!n) break;
        await calm(page);
        await still(page);
      }
      await sameNames(page, where, `${at}（ぜんぶ開いて）`);
    }
    await context.close();
  }
}

/*
 * ---------- 文節のまとまり：外のサイトの矢印は終わりの字のとなり。まとまり（<ja-t>・<ja-b>）が、ます目（grid・flex）の1つずつにならない ----------
 * リンクの名前が2行になると、矢印だけが離れたり、次の行に落ちたりしていた。まとまりを grid・flex にじかに置くと、文がばらばらのます目になる。
 * 長いまとまり（<ja-b>）の中にも、囲むリンクの下線が引かれていること
 */
async function phrases(R) {
  const { browser } = R;
  for (const width of [1440, 1024, 390, 320]) {
    const where = `文節のまとまり/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ja-JP', reducedMotion: 'reduce' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const view of ['home', 'flow/social', 'updates', 'find/all', 'projects', 'about']) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
      await fontsSettled(page);
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const say = e => (e.closest('a, button, p, li, h1, h2, h3') || e).textContent.trim().slice(0, 30);
        const bad = { away: [], cells: [], line: [] };
        let arrows = 0;
        const g = document.createRange();
        for (const svg of document.querySelectorAll('ja-t > .ext')) {
          const t = svg.previousSibling;
          if (!svg.getClientRects().length || !t || t.nodeType !== Node.TEXT_NODE) continue;
          arrows++;
          g.setStart(t, t.length - 1);
          g.setEnd(t, t.length);
          const [a, z] = [g.getBoundingClientRect(), svg.getBoundingClientRect()];
          if (Math.abs((a.top + a.bottom - z.top - z.bottom) / 2) > a.height / 2 || Math.abs(z.left - a.right) > 14) bad.away.push(say(svg));
        }
        for (const e of document.querySelectorAll('ja-t, ja-b')) if (/grid|flex/.test(getComputedStyle(e.parentElement).display)) bad.cells.push(say(e));
        for (const e of document.querySelectorAll('a ja-b')) {
          // 名前に下線のあるリンクで、箱の中にだけ下線が無い
          const beside = e.parentElement.querySelector(':scope > ja-t');
          const drawn = x => {
            for (let n = x; n && n.tagName !== 'JA-B'; n = n.parentElement) {
              if (getComputedStyle(n).textDecorationLine.includes('underline')) return true;
              if (n.tagName === 'A') return false;
            }
            return false;
          };
          if (drawn(beside || e.parentElement) && !getComputedStyle(e).textDecorationLine.includes('underline')) bad.line.push(say(e));
        }
        return { arrows, bad };
      });
      check(where, `${view}：矢印は、名前の終わりの字のとなり`, r.bad.away.length === 0, { n: r.arrows, bad: r.bad.away.slice(0, 3) });
      check(where, `${view}：まとまりが、ます目に分かれない`, r.bad.cells.length === 0, r.bad.cells.slice(0, 3));
      check(where, `${view}：長いまとまりにも、リンクの下線が続く`, r.bad.line.length === 0, r.bad.line.slice(0, 3));
    }
    await context.close();
  }
}

/*
 * ---------- 一覧ののこりを出すボタン（「次の8件も見る」「もっと見る」など）は、使うページと順位の一覧のどこでも、同じ形（docs/design.md のボタン） ----------
 * ふちのボタンを、最後の行の線から 24px の所に。1列の幅では、列の幅いっぱい（420px まで）、広い幅では、ことばの幅。
 * 前は、ウォッチの1つの画面だけで、丸いボタンが2つの幅と、下線のことばの、3つの形があった
 */
async function rests(R) {
  const { browser, data, NOW_MS } = R;
  const saved = savedOf(R);
  const [sent] = Object.values(saved['yukue.apps']).filter(a => a.done);
  const done = data.programs.filter(p => p.apply).slice(0, 7);
  saved['yukue.apps'] = Object.fromEntries(done.map(p => [p.id, { step: 3, checks: {}, q1: '', q2: '', draft: {}, done: '2026-01-05', ...sent }]));
  saved['yukue.watch'] = {
    ...saved['yukue.watch'],
    conds: [{ id: 'yk-all', q: '補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: [] }],
    seen: new Date(NOW_MS - 60 * 86400000).toISOString()
  };
  const pages = Object.fromEntries(pagesOf(R).filter(p => p.who === 'used').map(p => [p.name, p]));
  // [どの一覧か, 画面, 先に押すもの, ボタンの入れもの]
  const LISTS = [
    ['ウォッチの、前回からの動き', 'ウォッチ', null, '#w-moved .k-rest'],
    ['ウォッチの、ほかに動いている案件', 'ウォッチ', null, '#w-m .w-others'],
    ['ウォッチの、開いた、ほかに動いている案件', 'ウォッチ', '.w-others > .btn', '#w-others > .k-rest'],
    ['ウォッチの、待ち受けに合うもの', 'ウォッチ', '#w-stand .ws .k-act .btn', '.w-hits + .k-rest'],
    ['制度をさがすの、制度', 'すべての制度', null, '#v-find .k-sec .k-rest:not(.fd-more)'],
    ['制度をさがすの、受付中の補助金', '受付中の補助金', null, '#v-find .fd-more'],
    ['マイページの、提出した申請', 'マイページ', null, '#me-done .k-rest'],
    ['事業と支出先の、府省ごと', '事業と支出先', null, '#pjRankMS .k-rest'],
    ['事業と支出先の、主要経費ごと', '事業と支出先', null, '#pjRankCS .k-rest']
  ];
  for (const width of [1440, 768, 390, 320]) {
    const where = `一覧ののこりを出すボタン/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 700, locale: 'ja-JP', reducedMotion: 'reduce', storageState: storageOf(saved) });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    const got = [];
    for (const [name, on, press, sel] of LISTS) {
      await toPage(page, pages[on]);
      if (press) await page.locator(press).first().click();
      await fontsSettled(page);
      const x = await page.evaluate(s => {
        const box = [...document.querySelectorAll(s)].find(e => e.getClientRects().length);
        const btn = box && box.querySelector(':scope > button');
        if (!btn) return null;
        const [b, line, col, cs] = [btn.getBoundingClientRect(), box.previousElementSibling.getBoundingClientRect(), box.getBoundingClientRect(), getComputedStyle(btn)];
        return { t: btn.innerText.trim(), gap: Math.round((b.top - line.bottom) * 10) / 10, w: Math.round(b.width), col: Math.round(col.width), one: document.querySelector('#main').clientWidth < 720, look: [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor, cs.backgroundColor, cs.color, cs.fontSize, cs.fontWeight, cs.textDecorationLine, cs.borderTopLeftRadius].join(' '), h: Math.round(b.height) };
      }, sel);
      if (x) got.push({ name, ...x });
      else skip(where, `${name}：のこりを出すボタン`, 'のこりが無い（はじめに出す数で全部）');
    }
    await context.close();
    check(where, '同じ形（ふち・地・字・丸み）で、44px より低くない', got.length > 6 && new Set(got.map(x => x.look)).size === 1 && /^2px solid .* none 2[56]px$/.test(got[0].look) && got.every(x => x.h >= 44), got.map(x => [x.name, x.h, x.look]));
    check(where, '最後の行の線から 24px', got.length > 6 && got.every(x => Math.abs(x.gap - 24) <= 1), got.map(x => [x.name, x.gap]));
    check(where, '1列の幅では、列の幅いっぱい（420px まで）。広い幅では、ことばの幅', got.length > 6 && got.every(x => (x.one ? Math.abs(x.w - Math.min(420, x.col)) <= 1 : x.w < x.col - 100)), got.map(x => [x.name, x.w, x.col]));
  }
}

module.exports = { grantCounts, newTab, hour, names, phrases, rests };
