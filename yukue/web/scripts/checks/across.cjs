/*
 * 部分「across」：どの画面でも同じでなければならないこと。画面をまわって、くらべる。
 */
const cases = require('../lib/cases.cjs');
const { BASE, check, skip, listedGrants, getJson } = require('../lib/kit.cjs');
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
    procs > 0 && procNote.includes(`Jグランツには、このほかに、採択されたあとの手続き（交付申請・実績報告など）や練習用の窓口が${procs.toLocaleString('ja-JP')}件載っています。新しい申請の受付ではないので、除いています。`),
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

module.exports = { grantCounts, newTab };
