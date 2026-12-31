/*
 * 部分「across」：どの画面でも同じでなければならないこと。画面をまわって、くらべる。
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { COL, PHONES, STEP, widths } = require('../lib/steps.cjs');
const { BASE, check, skip, listedGrants, getJson, fontsSettled, UP_LIST, listOnly, viewSel } = require('../lib/kit.cjs');
const { sameNames } = require('./shared/names.cjs');
const { pagesOf, storageOf, savedOf, toPage, calm, still } = require('./shared/pages.cjs');
const { openSaved, people } = require('./shared/records.cjs');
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
  /** 制度をさがすの、その制度の行がある節の名前と、画面の上での高さ */
  const rowAt = id => at.find.evaluate(i => ({ sec: document.getElementById(i)?.closest('.k-sec')?.querySelector('h2')?.textContent ?? '', top: Math.round(document.getElementById(i)?.getBoundingClientRect().top ?? NaN) }), `prog-${id}`);
  /** 帯が言う、その節（組）の数：「条件を確かめれば使える制度は、ほかに6件です。」 */
  const bandCount = async sec => Number((await flat(at.find, '#v-find .k-band')).match(new RegExp(`${sec.slice(0, 8)}[^0-9。]*制度は、(?:ほかに)?(\\d+)件`))?.[1]);
  await at.find.evaluate(() => {
    window.ykSaid = [];
    new MutationObserver(() => window.ykSaid.push(document.getElementById('ykSay').textContent.trim())).observe(document.getElementById('ykSay'), { childList: true, characterData: true, subtree: true });
  });

  await context.clock.pauseAt(jst(D, `${HOUR - 1}:59:50`));
  const before = await readAll(at);
  const standBefore = await flat(at.watch, '[id="ws-syn"] .k-txt, [id="ws-syn"]');
  const top = await placeOf(at.apply);
  // 受付中にだけ言うこと：締切までに出せるかを確かめる文と、出し方の案内
  const inTime = item.confirm[item.confirm.length - 1];
  const onlyOpen = async () => {
    const find = await at.find.locator(`[id="prog-${item.id}"] .fd-dl`).innerText();
    const apply = await at.apply.locator('#v-apply').innerText();
    return [find, apply].map(t => t.replace(/\s+/g, '')).map(t => ({ asks: t.includes(inTime), note: t.includes(item.apply.whereNote), others: item.confirm.slice(0, -1).filter(c => t.includes(c)).length }));
  };
  const said0 = await onlyOpen();
  const row0 = { open: await rowAt(item.id), shut: await rowAt(joined.id) };
  row0.n = await bandCount(row0.open.sec);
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
  const row1 = { open: await rowAt(item.id), shut: await rowAt(joined.id), n: await bandCount(row0.open.sec) };
  const OVER = '受付が終わった';
  check(where, '制度をさがす：開いている行は、「締切を過ぎました」になっても、同じ節の、画面の同じ高さにある', row0.open.sec !== OVER && row1.open.sec === row0.open.sec && Math.abs(row1.open.top - row0.open.top) <= 1 && said('find').length === 1 && said('find')[0].startsWith('締切を過ぎました'), { before: row0.open, after: row1.open, rows: said('find') });
  check(where, '制度をさがす：閉じている行は、受付が終わった節へ移る。帯の数は、どちらも、もう数えない', row0.shut.sec === row0.open.sec && row1.shut.sec === OVER && row1.n === row0.n - 2, { before: row0, after: row1 });
  const told = await at.find.evaluate(() => window.ykSaid);
  check(where, '制度をさがす：開いている行の受付が終わったことを、1回だけ読み上げる', JSON.stringify(told) === JSON.stringify(['この制度の受付は、終わりました。']), told);
  const said1 = await onlyOpen();
  check(where, `制度をさがす・申請の準備：${HOUR}時を過ぎると、「…までに出せるか」とは聞かず、「余裕をもって申請してください」とも言わない（ほかの確かめることは、そのまま）`, said0.every(x => x.asks && x.note && x.others > 0) && said1.every((x, i) => !x.asks && !x.note && x.others === said0[i].others), { before: said0, after: said1 });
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

  /* ---- 読み終えた行は、とじて、フォーカスも離れたら、いまの場所へ ---- */
  await more.click();
  await context.clock.runFor(500);
  check(where, '制度をさがす：とじても、フォーカスがあるあいだは、行は動かない', JSON.stringify(await rowAt(item.id)) === JSON.stringify(row1.open), await rowAt(item.id));
  // ほかの行のボタンを、ゆっくり押す（フォーカスは押しはじめに離れる。押しているあいだに行が動いて、押した所がずれないこと）
  const other = at.find.locator('#v-find .fd-row:not([id^="prog-syn"]) .k-more-b').first();
  await other.scrollIntoViewIfNeeded();
  const box = await other.boundingBox();
  await at.find.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await at.find.mouse.down();
  await context.clock.runFor(600);
  const pressing = await rowAt(item.id);
  await at.find.mouse.up();
  await context.clock.runFor(600);
  const moved = { row: await rowAt(item.id), open: await other.getAttribute('aria-expanded'), was: Math.round(box.y), now: Math.round((await other.boundingBox()).y) };
  check(where, '制度をさがす：フォーカスが離れたら、受付が終わった節へ移る。押したボタンは動かず、押したことになる', pressing.sec === row0.open.sec && moved.row.sec === OVER && moved.open === 'true' && Math.abs(moved.now - moved.was) <= 1, { pressing, ...moved });
  await other.click();

  /* ---- 読み込み直しても、同じことば ---- */
  await at.search.fill('#v-search .k-ask .inp', cases.MARK.replace('：', ''));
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
 * ---------- 読み上げの名前：行き先のちがうボタン（押すと開く <summary> も）が、同じ名前にならない（1440px・390px。閉じたままと、ぜんぶ開いて） ----------
 * 重なりやすい形で見る：同じ題の2つの法案（同じ法律の改正案。議案の番号で見分ける）を追っていて、同じ日に同じことが起き（ウォッチとホームに、同じ文の行が2つ並ぶ）、
 * 同じ題の意見募集を2つの府省が出している（政策の動き）
 */
async function names(R) {
  const { browser, data, today } = R;
  const EVENT = '確かめ用の同じ日の決定';
  const open = ((data.matters && data.matters.items) || []).filter(m => m.origin === 'bill' && !m.stop);
  const twins = open.map(m => open.filter(x => x.title === m.title)).find(xs => xs.length > 1);
  // 同じ題の法案が無ければ、2つめの題を、1つめと同じにする
  const bills = (twins || open).slice(0, 2);
  const moved = bills.map(m => ({ ...m, title: bills[0].title, cur: m.steps.length - 1, events: [...m.events, { date: today, at: m.steps.length - 1, text: EVENT, links: m.links }], updatedAt: today }));
  // 同じ題の動きが2つ（出したところだけがちがう）：動きの一覧の、いちばん上に。変わることを書いた動きは写さない（「政策の動き」に、同じ行が2つ出てしまう）
  const first = { ...data.updates.items.find(u => !u.noise && listOnly(data, u)), date: today };
  const twin = { ...first, id: `${cases.SYN}same-title`, ministry: '環境省', links: [{ name: '発表', url: 'https://www.example.go.jp/same' }] };
  const files = {
    'matters.json': { ...data.matters, items: [...moved, ...data.matters.items.filter(m => !bills.includes(m))] },
    'updates/latest.json': { ...data.updates, items: [first, twin, ...data.updates.items.filter(u => u.id !== first.id)] }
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
 * ---------- 制度の行の形：どの一覧でも同じ（制度をさがす・マイページ・ウォッチの締切・申請の準備の記録） ----------
 * どれも同じ部品（Kit.tsx の Row）の行。画面ごとの決まりで形が変わっていないか、幅ごとにくらべる：
 *   ・1行の名前の高さ（名前が押せるウォッチの締切でも、押せない一覧と同じ。広げるのは、押せる範囲だけ）
 *   ・見出しが行の上にある幅では、節の数は、見出しのとなり。となりどうしに並ぶ数（マイページの「この設定でくらべた制度」）は、同じ高さ
 *   ・金額が自分の列に無い幅（720〜1240px）では、金額は、だれのためかのすぐ下。状態・進みぐあい・リンクは、そのあと
 *   ・どの幅でも、押すものは、目で見た順（上から下、同じ高さなら左から右。列に分かれる幅では、左の列から）に、Tab で進む
 *   ・ボタンのことばは1行（「（依頼済みの人）」の付くものは2行まで）。右に「ウォッチする」があっても、保存できていなくて、それが長くなっても
 */
const LISTS = [
  { name: '制度をさがす', hash: 'find', row: '#v-find .fd-row' },
  { name: 'マイページ', hash: 'me', row: '#v-me .k-row[data-app]' },
  { name: 'ウォッチの締切', hash: 'watch', row: '#v-watch .k-row.wd' },
  { name: '申請の準備の記録', hash: 'apply', row: '#ap-mine .k-row' },
  { name: '受付中の補助金', hash: 'find', mode: '受付中の補助金', row: '#v-find .fd-jg' }
];
/** いまの画面の行（sel）の形。columns は、行が列に分かれる幅か */
const shapeOf = (page, sel, columns) =>
  page.evaluate(
    ([sel, columns]) => {
      const box = e => e.getBoundingClientRect();
      const seen = q => [...document.querySelectorAll(q)].filter(e => box(e).height);
      const text = e => e.textContent.trim();
      // 書いてあることばそのものの大きさ（箱が広げてあっても）
      const ink = e => {
        const g = document.createRange();
        g.selectNodeContents(e);
        return box(g);
      };
      const bad = { below: [], uneven: [], back: [], late: [], tall: [] };
      // 数のまん中が、見出しのことばの高さの中にある（となりに入る幅があるときだけ見る）
      for (const n of seen('#main .k-cnt')) {
        const h2 = n.parentElement.querySelector('h2');
        if (!h2) continue;
        const [h, c] = [ink(h2), ink(n)];
        const mid = (c.top + c.bottom) / 2;
        if (h.width + c.width + 24 < box(n.parentElement).width && (mid < h.top || mid > h.bottom)) bad.below.push(`${text(h2)}：${text(n)}`);
      }
      // 同じ段の数（箱の下がそろっているもの）は、数の上もそろう
      const steps = new Map();
      for (const li of seen('#main .k-nums > li')) steps.set(Math.round(box(li).bottom), [...(steps.get(Math.round(box(li).bottom)) || []), Math.round(box(li.querySelector('.n')).top)]);
      bad.uneven = [...steps.values()].filter(tops => Math.max(...tops) - Math.min(...tops) > 1);
      for (const li of seen(sel)) {
        const parts = q => [...li.querySelectorAll(q)].filter(e => box(e).height > 1);
        const say = e => `${text(li.querySelector('h3')).slice(0, 14)}：${text(e).slice(0, 12)}`;
        // 文書の順（Tab の順）で次のものが、上か、同じ高さの左にもどる。列に分かれる幅では、右の列へ移って、その上から読むのはよい
        parts('a[href], button').forEach((b, i, all) => {
          if (!i) return;
          const [x, y] = [box(all[i - 1]), box(b)];
          const level = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > Math.min(x.height, y.height) / 2;
          if (level ? y.left < x.right - 1 : y.top < x.top && !(columns && y.left >= x.right - 1)) bad.back.push(`${say(all[i - 1])} → ${text(b).slice(0, 12)}`);
        });
        const [who, amt] = [parts('.k-sub')[0], parts('.k-amt')[0]];
        if (who && amt) for (const e of parts('.k-prog, .k-state, .w-mid, .fd-why, .fd-same, .fd-cut, .fd-cutpast, .k-more-b')) if (box(e).top < box(amt).bottom - 1 || box(amt).top < box(who).bottom - 1) bad.late.push(say(e));
        // ボタンの、見えていることば（読み上げだけの名前 .sr より前）の行の数
        for (const b of parts('.k-act > .btn')) {
          const word = [...b.childNodes].find(n => n.nodeType === Node.TEXT_NODE);
          if (word && Math.round(ink(word).height / parseFloat(getComputedStyle(b).lineHeight)) > (word.data.includes('（') ? 2 : 1)) bad.tall.push(say(b));
        }
      }
      return { rows: seen(sel).length, name: Math.min(...seen(`${sel} h3`).map(h => Math.round(box(h).height))), bad };
    },
    [sel, columns]
  );
async function rows(R) {
  const all = savedOf(R);
  // 制度の締切は、1つだけウォッチする（「ウォッチ中」と「ウォッチする」の、両方の行がある）
  const kept = all['yukue.watch'].deadlines.filter((d, i, ds) => ds.findIndex(x => x.key.startsWith('prog:')) === i || !d.key.startsWith('prog:'));
  const saved = { ...all, 'yukue.watch': { ...all['yukue.watch'], deadlines: kept }, 'yukue.apps': people(R.data, R.today).apps };
  for (const width of widths(...PHONES, 768, COL.side, STEP.dock, COL.widest)) {
    const where = `制度の行の形/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, done } = await openSaved(R, where, { width, saved });
    const high = {};
    const judge = ({ rows: n, bad }, name) => {
      if (width < COL.side) check(where, `${name}：節の数は、見出しのとなり`, bad.below.length === 0, bad.below);
      check(where, `${name}：となりどうしの数は、同じ高さ`, bad.uneven.length === 0, bad.uneven);
      if (width >= COL.rows && width < COL.amount) check(where, `${name}：金額は、だれのためかのすぐ下（状態・リンクより先）`, bad.late.length === 0, { rows: n, late: bad.late.slice(0, 4) });
      check(where, `${name}：押すものは、目で見た順に Tab で進む`, n > 0 && bad.back.length === 0, { rows: n, back: bad.back.slice(0, 4), n: bad.back.length });
      check(where, `${name}：ボタンのことばは1行`, bad.tall.length === 0, bad.tall.slice(0, 4));
    };
    for (const { name, hash, mode, row } of LISTS) {
      await go(hash);
      if (mode) await page.locator('#v-find .fd-modes button', { hasText: mode }).click();
      await page.waitForSelector(row);
      await calm(page);
      await fontsSettled(page);
      const shape = await shapeOf(page, row, width >= COL.rows);
      high[name] = shape.name;
      judge(shape, name);
    }
    check(where, '1行の名前の高さが、どの一覧でも同じ', new Set(Object.values(high)).size === 1, high);
    // 保存できていないとき：「ウォッチ中（このタブだけ）」と、その下の知らせ
    await page.locator('#v-find .fd-modes button', { hasText: '合う制度' }).click();
    const add = page.locator('#v-find .fd-row .tog[aria-pressed="false"]').first();
    // 締切のある受付中の制度が1つだけの日は、もうウォッチ中（上の kept）なので、保存できるうちに外しておく
    if (!(await add.count())) await page.locator('#v-find .fd-row .tog[aria-pressed="true"]').first().click();
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('いっぱい', 'QuotaExceededError');
      };
    });
    await add.click();
    await page.waitForSelector('#v-find .fd-row .keep-note');
    judge(await shapeOf(page, '#v-find .fd-row', width >= COL.rows), '制度をさがす（保存できていないとき）');
    await done();
  }
}

/*
 * ---------- 文節のまとまり：外のサイトの矢印は終わりの字のとなり。まとまり（<ja-t>・<ja-b>）が、ます目（grid・flex）の1つずつにならない ----------
 * リンクの名前が2行になると、矢印だけが離れたり、次の行に落ちたりしていた。まとまりを grid・flex にじかに置くと、文がばらばらのます目になる。
 * 長いまとまり（<ja-b>）の中にも、囲むリンクの下線が引かれていること。
 * どの行も、ことば（HELD：読み手が見つけた、途中で切れていたことばと、12字までのかっこ書き）の途中で終わらないこと。
 * ことばと、それに続けて1つに書いてあるもの（「フュージョンエネルギー」、離さない「です。」「に対して」）が入らない細い列は、数えない（日ごとに変わる題で、落ちないように）
 */
const HELD =
  /パブリック・コメント|集められませんでした|に(?:関する|関して|ついて|おける|おいて|よって|係る|伴う|向けた)|どおり|両立支援|点線|半日ほど|下書き|切り詰め|エネルギー|[0-9.]+%(?:以上|以下)|（[^（）「」。\s]{1,12}）/.source;
function cutInside(held) {
  const out = { n: 0, bad: [] };
  const g = document.createRange();
  const kind = c => (/[ァ-ヶー]/.test(c) ? 1 : /[一-龥々]/.test(c) ? 2 : 0);
  const blockOf = e => {
    while (/^(?:inline|contents)$/.test(getComputedStyle(e).display) || /^JA-|^B$/.test(e.tagName) || e.matches('.nb, .up-nw')) e = e.parentElement;
    return e;
  };
  const blocks = new Map();
  const walk = document.createTreeWalker(document.querySelector('#main'), NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const e = t.parentElement;
    if (e.closest('.sr, svg, script, style') || !e.getClientRects().length) continue;
    const b = blockOf(e);
    if (!blocks.has(b)) blocks.set(b, []);
    for (let i = 0; i < t.length; i++) blocks.get(b).push([t, i]);
  }
  for (const [b, chars] of blocks) {
    const room = b.clientWidth - parseFloat(getComputedStyle(b).paddingLeft) - parseFloat(getComputedStyle(b).paddingRight);
    if (room < 20) continue;
    const text = chars.map(([t, i]) => t.data[i]).join('');
    for (const m of text.matchAll(new RegExp(held, 'g'))) {
      const end = m.index + m[0].length;
      const after = /^(?:に[関対係伴基向][ぁ-ん]{0,3}|[ぁ-ん]{0,4})[、。]?/.exec(text.slice(end))[0].length;
      let from = m.index;
      while (from > 0 && kind(text[from]) && kind(text[from - 1]) === kind(text[from])) from--;
      const all = chars.slice(from, end + after).map(([t, i]) => (g.setStart(t, i), g.setEnd(t, i + 1), g.getBoundingClientRect()));
      if (all.reduce((s, r) => s + r.width, 0) > room) continue;
      out.n++;
      const boxes = all.slice(m.index - from, end - from);
      const at = boxes.findIndex((r, i) => i && r.top > boxes[i - 1].bottom - 2 && r.left < boxes[i - 1].left);
      if (at > 0) out.bad.push(`${m[0].slice(0, at)}｜${m[0].slice(at)}`);
    }
  }
  return out;
}

async function phrases(R) {
  const { browser, deepViews } = R;
  const views = ['home', 'flow', 'flow/social', 'flow/defense', 'updates', UP_LIST, 'find/all', 'projects', ...deepViews.map(d => `${d.view}/${d.id}`), 'about', 'connect'];
  for (const width of [1440, 1024, 390, 320]) {
    const where = `文節のまとまり/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ja-JP', reducedMotion: 'reduce' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const view of views) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(viewSel(view));
      await calm(page);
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
      const cut = await page.evaluate(cutInside, HELD);
      check(where, `${view}：行が、ことばの途中で終わらない`, cut.bad.length === 0, { n: cut.n, bad: [...new Set(cut.bad)].slice(0, 8) });
    }
    await context.close();
  }
}

/*
 * ---------- せまい所に押しこまれた文：字が前の字に重ならない・進みぐあいの文と帯の答えが、語の途中で折れない ----------
 * 1行めを左に出した一覧（申請の準備の、くわしい条件）では、長いまとまり（<ja-b>）がその字下げを引きついで、頭の字が前の字に重なっていた。
 * 書類の多い制度（7つ）では、進みぐあいの線が場所を取って、となりの文が1字ずつの列になっていた
 */
/** 前の字に3pxより多く重なっている字（同じ行の、となりどうし） */
const lettersOver = sel =>
  [...document.querySelectorAll(sel)].flatMap(li => {
    const g = document.createRange();
    const walk = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
    const bad = [];
    let was = null;
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (t.parentElement.closest('.sr') || !t.parentElement.getClientRects().length) continue;
      for (let i = 0; i < t.length; i++) {
        if (/\s/.test(t.data[i])) continue;
        g.setStart(t, i);
        g.setEnd(t, i + 1);
        const r = g.getBoundingClientRect();
        if (was && Math.abs(was.r.top - r.top) < 3 && r.left < was.r.right - 3) bad.push(`${was.c}${t.data[i]}：${li.textContent.trim().slice(0, 24)}`);
        was = { r, c: t.data[i] };
      }
    }
    return bad;
  });
/** 文の行の数と、語の途中で折れた所（<wbr> で分けた1つが、2行にまたがる） */
const linesOf = sel =>
  [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => {
    const g = document.createRange();
    const tops = new Set();
    const cut = [];
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (t.parentElement.closest('.sr') || !t.data.trim()) continue;
      const own = new Set();
      for (let i = 0; i < t.length; i++) {
        g.setStart(t, i);
        g.setEnd(t, i + 1);
        const r = g.getBoundingClientRect();
        // 大きな数と、となりの字は、同じ行でも上の位置がちがうので、下の位置で見る
        if (r.width) own.add(Math.round(r.bottom / 12));
      }
      own.forEach(x => tops.add(x));
      if (Math.max(...own) - Math.min(...own) > 1) cut.push(t.data);
    }
    return { text: e.textContent.trim(), rows: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), cut };
  });
async function squeezed(R) {
  const { data } = R;
  const long = data.programs.filter(p => p.criteria && p.criteria.length);
  const needs = data.programs.filter(p => p.apply && p.apply.needs.length > 1);
  const half = p => Object.fromEntries(p.apply.needs.slice(0, Math.ceil(p.apply.needs.length / 2)).map(n => [n.id, true]));
  const saved = { 'yukue.profile': SAVED.biz, 'yukue.apps': Object.fromEntries(needs.map(p => [p.id, { step: 1, checks: half(p), q1: '', q2: '', draft: {}, done: '' }])) };
  for (const width of widths(320, 390, COL.rows, 768, COL.side, COL.amount, 1280, COL.widest)) {
    const where = `せまい所の文/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, done } = await openSaved(R, where, { width, saved });
    await go('me');
    await calm(page);
    await fontsSettled(page);
    const prog = await page.evaluate(linesOf, '#v-me .k-prog > :not(.k-seg)');
    check(where, 'マイページ：進みぐあいの文は、3行までで、語の途中で折れない', prog.length > 0 && prog.every(x => x.rows <= 3 && x.cut.length === 0), prog.filter(x => x.rows > 3 || x.cut.length).slice(0, 4));
    if (![320, 390, 768, COL.widest].includes(width)) {
      await done();
      continue;
    }
    const over = [];
    let n = 0;
    for (const p of long) {
      await go(`apply/${encodeURIComponent(p.id)}/check`);
      const open = page.locator('#v-apply details:not([open]) > summary, #v-apply [aria-expanded="false"]', { hasText: 'くわしい条件' });
      if (await open.count()) await open.first().click();
      await fontsSettled(page);
      n += await page.locator('#v-apply .ap-list li').count();
      over.push(...(await page.evaluate(lettersOver, '#v-apply .ap-list li')).map(t => `${p.id} ${t}`));
    }
    check(where, '申請の準備：くわしい条件の字が、前の字に重ならない', n >= long.length && over.length === 0, { n, over: over.slice(0, 5), all: over.length });
    await done();
  }
  // はじめて来た人の、帯の答え。いちばんせまい電話でも、語の途中で折れない
  const where = 'せまい所の文/はじめての人/320';
  const { page, go, done } = await openSaved(R, where, { width: 320 });
  for (const view of ['watch', 'me', 'find', 'apply', 'updates', UP_LIST, 'projects', 'search']) {
    await go(view);
    await fontsSettled(page);
    const ans = await page.evaluate(linesOf, `#v-${view.split('/')[0]} .k-ans`);
    check(where, `${view}：帯の答えは、語の途中で折れない`, ans.every(x => x.cut.length === 0), ans);
  }
  await done();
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

/**
 * 1件や条件を指すアドレスを開いて下まで読んだあと、メニューで同じ画面を押したとき：どの画面も、いちばん上（見出し）から。
 * 「戻る」と、離れたときの所。フォーカスも、見えている所に（見出しに残ると、次の Tab でページがいちばん上へ動いてしまう）。
 * 制度をさがすは find.lists が、くわしく見る。お金の流れは、項目ごとに別のページ
 */
async function menus(R) {
  const { data } = R;
  const move = data.updates.items.filter(u => !u.noise)[12];
  const item = data.matters.items.find(m => m.updateIds.length > 1) || data.matters.items[0];
  const OPEN = [
    ['政策の動き', 'updates', `updates/${encodeURIComponent(move.id)}`],
    ['政策の動き（しぼり込み）', 'updates', 'updates/type=law'],
    ['動きの一覧', 'updates', UP_LIST],
    ['ウォッチ', 'watch', `watch/${encodeURIComponent(item.id)}`],
    ['マイページ', 'me', 'me/staff'],
    ['事業と支出先', 'projects', 'projects/m=m24'],
    ['制度をさがす', 'find', `find/${encodeURIComponent(data.programs[data.programs.length - 1].id)}`],
    ['お金の流れ', 'flow', 'flow/social']
  ];
  const saved = savedOf(R);
  for (const [width, phone] of [[390, true], [1440, false]]) {
    const where = `メニューで同じ画面へ/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, done } = await openSaved(R, where, { width, height: phone ? 844 : 900, phone, saved });
    /** ページが止まってからの、いまのようす */
    const now = async () => {
      await page.evaluate(() => {
        window.ykSame = 0;
        window.ykLast = null;
      });
      await page.waitForFunction(() => {
        const w = window;
        w.ykSame = w.ykLast === scrollY ? (w.ykSame || 0) + 1 : 0;
        w.ykLast = scrollY;
        return w.ykSame > 20;
      });
      return page.evaluate(() => {
        const el = document.activeElement;
        const r = el && el !== document.body ? el.getBoundingClientRect() : null;
        const fixed = s => [...document.querySelectorAll(s)].filter(e => /^(?:sticky|fixed)$/.test(getComputedStyle(e).position) && e.getClientRects().length).map(e => e.getBoundingClientRect())[0];
        const [hdr, tab] = [fixed('.hdr'), fixed('.tabbar')];
        const seen = !!r && r.bottom > (hdr ? hdr.bottom : 0) && r.top < (tab ? tab.top : innerHeight);
        return { hash: decodeURIComponent(location.hash.slice(1)), y: Math.round(scrollY), focus: el ? el.tagName : '', seen, h1: document.querySelector('#main h1')?.getBoundingClientRect().top > 0 };
      });
    };
    let pressed = 0;
    for (const [name, view, hash] of OPEN) {
      await go(hash);
      await now();
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      const left = await now();
      const link = page.locator(`:is(.hdr, .tabbar) a[href="#${view}"]:visible`);
      // 電話の幅のメニューに無い画面は、「メニュー」の中のリンクや、ほかの画面から来る
      if (!(await link.count())) await page.evaluate(v => (location.hash = v), view);
      else {
        pressed++;
        await link.first().click();
      }
      await page.waitForFunction(v => location.hash === `#${v}`, view);
      const top = await now();
      check(where, `${name}：下まで読んだあとメニューで押すと、いちばん上から。フォーカスは見出し`, left.y > 200 && top.y === 0 && top.focus === 'H1' && top.h1, { left, top });
      await page.goBack();
      await page.waitForFunction(h => decodeURIComponent(location.hash.slice(1)) === decodeURIComponent(h), hash);
      const back = await now();
      check(where, `${name}：そこで「戻る」と、離れたときの所`, Math.abs(back.y - left.y) <= 2, { left, back });
      check(where, `${name}：「戻る」のあとのフォーカスは、見えている所に`, back.seen, back);
    }
    check(where, '確かめの前提：メニューから押せた画面がある', pressed >= 4, pressed);
    await done();
  }
}

/**
 * id も行き先も無いボタン（「受付中の補助金を見る」「合う制度を見る」）でほかの画面へ行き、「戻る」と、そのボタンにフォーカスがもどる
 * （手前の要素に置くと、次の Tab で、もう通った所をもう一度通る）
 */
async function pressed(R) {
  const saved = { ...savedOf(R), 'yukue.profile': SAVED.person };
  for (const [width, phone] of [[1440, false], [390, true]]) {
    const where = `ボタンから行って「戻る」/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, done } = await openSaved(R, where, { width, height: phone ? 844 : 900, phone, saved });
    /** 名前の無いボタンのうち、ほかの画面へ行くことばのもの（「…を見る」「…を開く」） */
    const plain = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('#main button')]
          .map((b, i) => ({ i, b }))
          .filter(({ b }) => !b.id && !b.closest('[data-act], a[href]') && !b.hasAttribute('aria-expanded') && !b.disabled && b.getClientRects().length && /(?:見る|開く)$/.test(b.textContent))
          .map(({ i, b }) => ({ i, text: b.textContent }))
      );
    const bad = [];
    let went = 0;
    for (const view of ['home', 'me', 'watch', 'updates', UP_LIST]) {
      await go(view);
      for (const { i, text } of await plain()) {
        const btn = page.locator('#main button').nth(i);
        await btn.evaluate(b => b.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await btn.focus();
        await page.keyboard.press('Enter');
        const moved = await page.waitForFunction(v => (location.hash.slice(1).split('/')[0] || 'home') !== v, view.split('/')[0], { timeout: 700 }).then(() => true, () => false);
        if (!moved) continue;
        went++;
        await page.goBack();
        await page.waitForFunction(v => (location.hash.slice(1).split('/')[0] || 'home') === v, view.split('/')[0]);
        const back = await page
          .waitForFunction(n => document.activeElement === document.querySelectorAll('#main button')[n], i, { timeout: 3000 })
          .then(() => null, () => page.evaluate(() => (document.activeElement || document.body).outerHTML.slice(0, 160)));
        if (back) bad.push({ view, text, at: back });
      }
    }
    check(where, 'id も行き先も無いボタンで行って「戻る」と、押したボタンにフォーカスがもどる', went >= 2 && bad.length === 0, { went, bad: bad.slice(0, 4) });
    await done();
  }
}

module.exports = { grantCounts, newTab, hour, names, rows, phrases, rests, menus, pressed, squeezed };
