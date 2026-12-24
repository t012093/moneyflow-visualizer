/*
 * 部分「home」：ホーム。
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const { PHONES } = require('../lib/steps.cjs');
const { BASE, SHOTS, SITE, SIZES, DAY_MS, JARGON, check, skip, listedGrants, daysUntil, jst, heldOf, groupAt, agoAt } = require('../lib/kit.cjs');
const { callFacts, openCalls } = require('./shared/calls.cjs');
const { holdReading, holdStill } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
const { HOWS, openMidnight } = require('./shared/midnight.cjs');
const { STOP_FRAMES, stageFacts, openStopped } = require('./shared/stages.cjs');
/** 公表の金額（億円）を、画面の決まりどおりに書いたもの（1兆円からは兆円の小数1桁）。lib/budgetAmounts.real.test.ts と同じ書き方 */
const officialText = oku => {
  const r = Math.round(oku);
  return r >= 1e4 ? `${(Math.round(r / 1000) / 10).toFixed(1)}兆円` : `${r.toLocaleString('ja-JP')}億円`;
};
/** 項目の公表の金額（億円）。無ければ v（兆円）から */
const okuOfItem = x => (x.exact ? x.exact.oku : x.v * 1e4);

/** ホーム（はじめての人が開いた形）：ひとこと・さがす欄・お金の帯・動きのまとめ・ウォッチ・締切と予定・数・データの新しさ・出典 */
async function walk(v) {
  const { where, data, today, visible, go, text, count, hashNow } = v;
  const page = await v.open();
  await go('home');
  await page.evaluate(() => window.scrollTo(0, 0));
  // 最初の画面：何のサイトかの一行、さがす欄、お金の帯。文の段落より先に、形と数を出す
  check(where, 'ホーム：何のサイトかの一行', (await text('#v-home h1.home-id')) === '国のお金と政策の動きを、ひと目で', await text('#v-home h1.home-id'));
  const firstView = await page.evaluate(() => {
    const tab = document.querySelector('.tabbar');
    const tabTop = tab && tab.getClientRects().length ? tab.getBoundingClientRect().top : window.innerHeight;
    const q = document.getElementById('homeQ').getBoundingClientRect();
    const bar = document.querySelector('#v-home .hm-bar').getBoundingClientRect();
    // 帯より上にある、文（「。」で終わる文）の数
    const walker = document.createTreeWalker(document.getElementById('v-home'), NodeFilter.SHOW_TEXT);
    const above = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.includes('。')) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      const b = r.getBoundingClientRect();
      if (b.width > 0 && b.top < bar.bottom) above.push(n.textContent.trim().slice(0, 30));
    }
    return { tabTop, qBottom: q.bottom, barBottom: bar.bottom, above };
  });
  check(where, 'ホーム：さがす欄とお金の帯が、スクロールしないで見える', firstView.qBottom <= firstView.tabTop && firstView.barBottom <= firstView.tabTop, firstView);
  check(where, 'ホーム：帯より上に、文の段落を置かない', firstView.above.length === 0, firstView.above);
  // お金の帯：使いみちの大きい順、長さは割合のとおり。読み上げは下の一覧で
  // 並び順・長さ・金額は、公表の正確な金額から（0.01兆円に丸めた v からではない）
  const uses = data.budget.use.filter(u => okuOfItem(u) > 0).sort((a, b) => okuOfItem(b) - okuOfItem(a));
  check(where, 'ホーム：帯は読み上げない（一覧で読む）', (await page.locator('#v-home .hm-bar').getAttribute('aria-hidden')) === 'true' && (await page.locator('#v-home .hm-seg[tabindex="-1"]').count()) === uses.length, undefined);
  const segW = await page.locator('#v-home .hm-seg').evaluateAll(es => es.map(e => e.getBoundingClientRect().width));
  const segSum = segW.reduce((s, w) => s + w, 0);
  const useSum = uses.reduce((s, u) => s + okuOfItem(u), 0);
  check(where, 'ホーム：帯の長さは公表の金額に比例する', segW.length === uses.length && segW.every((w, i) => Math.abs(w / segSum - okuOfItem(uses[i]) / useSum) < 0.012), segW.map(w => Math.round(w)));
  const legend = await page.locator('#v-home .hm-legend a').evaluateAll(as => as.map(a => a.getAttribute('href')));
  check(where, 'ホーム：使いみちの一覧は、お金の流れのその項目へ', JSON.stringify(legend) === JSON.stringify(uses.map(u => '#flow/' + encodeURIComponent(u.id))), legend);
  const fyOku = data.budget.fy.exact ? data.budget.fy.exact.oku : data.budget.fy.total * 1e4;
  const homeTotal = (await text('#v-home .hm-total')).replace(/\s+/g, '');
  check(where, 'ホーム：総額は公表の金額から（お金の流れの画面と同じ書き方）', homeTotal === officialText(fyOku), { homeTotal, want: officialText(fyOku) });
  const homeAmounts = (await page.locator('#v-home .hm-legend .hm-lv').allInnerTexts()).map(t => t.replace(/\s+/g, ''));
  check(where, 'ホーム：使いみちの金額は公表の金額から', JSON.stringify(homeAmounts) === JSON.stringify(uses.map(u => officialText(okuOfItem(u)))), { homeAmounts, want: uses.map(u => officialText(okuOfItem(u))) });
  check(where, 'ホーム：いちばん大きい使いみちの名前', (await text('#v-home .hm-lead-n')) === uses[0].name, await text('#v-home .hm-lead-n'));
  const lead = (await page.locator('#v-home .hm-lead span').nth(1).innerText()).trim();
  check(where, 'ホーム：いちばん大きい使いみちの金額', lead.startsWith(officialText(okuOfItem(uses[0])) + ' ・ '), lead);
  const ex = data.budget.fy.exact;
  const chg = (await count('#v-home .hm-chg')) ? (await text('#v-home .hm-chg')).replace(/\s+/g, '') : null;
  if (ex) {
    const up = ex.oku > ex.okuPrev;
    const rate = (((ex.oku - ex.okuPrev) / ex.okuPrev) * 100).toFixed(1);
    check(where, 'ホーム：前年度からの増減は、正確な金額から', !!chg && chg.startsWith('前年度から' + (up ? '+' : '−')) && chg.endsWith(`（${up ? '+' : '−'}${rate.replace('-', '')}%）`), chg);
  } else check(where, 'ホーム：正確な金額がなければ、増減を出さない', chg === null, chg);
  const stamp = jst(data.updates.generatedAt);
  const eyebrow = await text('.brief .eyebrow');
  // 集めた日時は、ほかの画面と同じ形で、古さつき（「更新 12月5日（土）7:05（きょう）」：docs/dates.md）
  check(where, '更新の日時は日本時間', eyebrow === `更新 ${agoAt(data.updates.generatedAt, today)}`, { eyebrow, stamp });
  const ids = new Set(data.updates.items.map(u => u.id));
  const briefExpected = data.briefing ? [...new Set(data.briefing.items.map(i => i.id).filter(id => ids.has(id)))].slice(0, 3).length : 0;
  const briefShown = await count('.brief-item');
  check(where, '動きのまとめは briefing.json から（3件まで）', briefExpected ? briefShown === briefExpected : briefShown <= 3, { briefShown, briefExpected });
  // 見出しは、まとめの日で（きょうのものでなければ「きょうの動き」とは言わない）
  {
    const bd = (data.briefing && data.briefing.date) || stamp.ymd;
    const n = daysUntil(bd, today);
    const want = n <= 0 ? 'きょうの動き' : n === 1 ? 'きのうの動き' : `${forms.dayText(bd, today)}の動き`;
    check(where, 'ホーム：動きのまとめの見出しは、まとめの日で', (await text('#homeBriefH')) === want, { got: await text('#homeBriefH'), want });
  }
  // 「AI要約」の札は、AIが書いた行ごとに（行の下の1行）。動きの題・要約をそのまま使った行は、その動きをAIが書いたか。
  // まとめが自分で書いた文は、まとめをAIが作ったか（lib/updates.ts の resolveBriefing と同じ決まり）
  {
    const upOf = new Map(data.updates.items.map(u => [u.id, u]));
    const rows = [];
    for (const it of (data.briefing && data.briefing.items) || []) {
      const u = upOf.get(it.id);
      if (!u || rows.some(r => r.u === u)) continue;
      const t = it.text || u.title;
      rows.push({ u, ai: t === u.title || t === u.summary ? u.enriched === 'ai' : data.briefing.method === 'ai' });
    }
    const aiTags = await count('#v-home .brief-item .brief-m .up-ai');
    const want = rows.length ? rows.slice(0, 3).filter(r => r.ai).length : null;
    if (want != null) check(where, '「AI要約」の札は、AIが書いた行にだけ', aiTags === want && (await count('.brief-foot .tag')) === 0, { aiTags, want });
    else check(where, '「AI要約」の札は、AIが書いた行にだけ（まとめが無いときの動きは、AIが書いた動きか）', visible.some(u => u.enriched === 'ai') || aiTags === 0, aiTags);
  }
  // はじめての人は、何もウォッチしていない（あらかじめ置いたものはない）
  const watchHome = page.locator('.home-low section').nth(0);
  check(where, 'ホーム：「ウォッチ中の動き」', (await watchHome.locator('.sec-h').innerText()).startsWith('ウォッチ中の動き'), await watchHome.locator('.sec-h').innerText());
  // 見出しの名前は題だけ（読み上げソフトの見出しの一覧に、補いの一言や「すべて見る」が混ざらない）。補いの一言とリンクは見出しの横に
  const homeH2 = await page.locator('#v-home').getByRole('heading', { level: 2 }).evaluateAll(hs => hs.map(h => ({ id: h.id, text: h.textContent.trim(), inner: h.querySelectorAll('small, .sec-more').length })));
  const h2Of = id => homeH2.find(h => h.id === id) || {};
  check(
    where,
    'ホーム：見出しの名前は題だけ（補いの一言・「すべて見る」は見出しの横に）',
    h2Of('homeWatchH').text === 'ウォッチ中の動き' &&
      h2Of('homeAgendaH').text === '締切と予定' &&
      homeH2.every(h => h.inner === 0) &&
      (await page.locator('#v-home').getByRole('heading', { level: 2, name: 'ウォッチ中の動き', exact: true }).count()) === 1 &&
      (await page.locator('#v-home').getByRole('heading', { level: 2, name: '締切と予定', exact: true }).count()) === 1 &&
      (await watchHome.locator('.home-sh > a.sec-more[href="#watch"]').count()) === 1 &&
      (await watchHome.locator('.home-sh > .home-sh-n').innerText()).length > 0,
    homeH2
  );
  check(where, 'ホーム：はじめての人には、ウォッチの始め方を出す', (await watchHome.locator('.row').count()) === 0 && (await watchHome.locator('.empty a[href="#watch"]').innerText()) === 'ウォッチを始める', undefined);
  check(where, 'ホーム：追っている分野は、まだない', (await watchHome.locator('.home-follow .chip').count()) === 0, undefined);
  // 締切と予定：近い順に5件まで。残りの日数を大きく（日付の決まっていないものは「目安」「未定」）
  const agendaBox = page.locator('.home-low section').nth(1);
  check(where, 'ホーム：「締切と予定」', (await agendaBox.locator('.sec-h').innerText()).startsWith('締切と予定') && (await agendaBox.locator('.home-sh-n').innerText()) === '近い順', undefined);
  const lefts = (await agendaBox.locator('.ag-left').allInnerTexts()).map(t => t.replace(/\s+/g, ''));
  check(where, '締切と予定は、日付のあるもの5件と、日程の決まっていない節目1件まで', lefts.length >= 1 && lefts.length <= 6 && lefts.filter(t => t === '未定').length <= 1, lefts);
  check(where, '締切と予定：残りの日数（きょう・あとN日・目安・未定）', lefts.every(t => /^(きょう|あと\d+日|目安|未定)$/.test(t)), lefts);
  const dayNums = lefts.filter(t => t === 'きょう' || /^あと/.test(t)).map(t => (t === 'きょう' ? 0 : parseInt(t.slice(2), 10)));
  check(where, '締切と予定：近い順', dayNums.every((d, i) => i === 0 || d >= dayNums[i - 1]), dayNums);
  check(where, '締切と予定：日付や時期の一行がある', (await agendaBox.locator('.ag-m').allInnerTexts()).every(t => t.trim().length > 0), undefined);
  // 事業と支出先の数（収集の記録の held から）と、受付中の補助金の数
  await page.locator('#v-home .home-figs').scrollIntoViewIfNeeded();
  const held = heldOf(data.datasets);
  if (held && held.projects != null) {
    const want = [held.projects, held.payees].filter(n => n != null).map(n => n.toLocaleString('ja-JP'));
    await page.waitForFunction(w => (document.querySelector('#v-home .fig-card .fig-n') || {}).textContent?.includes(w), want[0], { timeout: 8000 }).catch(() => undefined);
    const nums = await page.locator('#v-home .fig-card').nth(0).locator('.fig-n b').allInnerTexts();
    check(where, 'ホーム：事業の数と支出先（法人）の数は、収集の記録の取り込んだ数', JSON.stringify(nums) === JSON.stringify(want), { nums, want });
  } else skip(where, 'ホーム：事業の数と支出先（法人）の数は、収集の記録の取り込んだ数', '収集の記録（datasets.json）に、事業の取り込んだ数が無い');
  // 受付中の補助金は「制度をさがす」の一覧と同じ数え方：新しく申し込む公募で、締切を過ぎていないもの（受付前も入る）。
  // 採択のあとの手続き・練習用の窓口（procedure）は数えない（AIのサーバーの jgrantIsCall・jgrantNotClosed と同じ）
  const openGrants = listedGrants(data, today);
  const closing = openGrants.filter(g => g.end && daysUntil(today, g.end) <= 14).length;
  const soonGrants = openGrants.filter(g => g.start && g.start > today).length;
  const gnums = await page.locator('#v-home .fig-card').nth(1).locator('.fig-n b').allInnerTexts();
  check(where, 'ホーム：受付中の補助金の数（採択のあとの手続きは数えない）と、2週間以内に締切の数', JSON.stringify(gnums) === JSON.stringify([openGrants.length, closing].map(n => n.toLocaleString('ja-JP'))), { gnums, procedures: data.jgrants.items.filter(g => g.procedure).length });
  const gunit = await page.locator('#v-home .fig-card').nth(1).locator('.fig-n small').first().innerText();
  check(where, 'ホーム：受付前のものがあれば、そう言う', gunit === (soonGrants ? `件の補助金が受付中・受付前（受付前は${soonGrants.toLocaleString('ja-JP')}件）` : '件の補助金が受付中'), gunit);
  // データの新しさ：収集の記録ごとに、最後に取れた日時と情報源の数（大きなデータの記録は、あとから読む）
  await page.waitForFunction(() => !(document.querySelector('#v-home .home-fresh') || {}).textContent?.includes('読み込んでいます'), null, { timeout: 8000 }).catch(() => undefined);
  const fresh = (await text('#v-home .home-fresh')).replace(/\s+/g, ' ');
  for (const [label, rec] of [['政策の動き・補助金', data.run], ['事業・データの目録', data.datasets]]) {
    if (!rec) continue;
    const at = groupAt(rec.sources, today);
    const ng = rec.sources.filter(s => !s.ok).length;
    check(where, `ホーム：データの新しさ（${label}：日本時間・何日前・情報源の数）`, fresh.includes(`${label} ${at} ・ ${rec.sources.length}の情報源${ng ? `（${ng}つは取れませんでした）` : ''}`), fresh);
  }
  check(where, 'ホーム：データの新しさに、ファイルの名前や英語の略語を出さない', !JARGON.test(fresh), fresh);
  // 出典は1回で：お金の帯は財務省の資料、事業と支出先は行政事業レビュー、補助金はJグランツ
  const moneySrc = await page.locator('#v-home .hm-src a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.target]));
  const srcUrl = id => ((data.budget.sources || []).find(x => x.id === id) || {}).url;
  const wantMoney = [srcUrl('mof-fy2026')];
  if (ex && ex.src && ex.src !== 'mof-fy2026' && srcUrl(ex.src)) wantMoney.push(srcUrl(ex.src));
  check(where, 'ホーム：お金の帯の出典（財務省の資料、新しいタブで）', JSON.stringify(moneySrc.map(x => x[0])) === JSON.stringify(wantMoney) && moneySrc.every(x => x[1] === '_blank'), { moneySrc, wantMoney });
  const figSrc = await page.locator('#v-home .fig-card .fig-acts a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
  check(where, 'ホーム：事業の数と補助金の数の出典', JSON.stringify(figSrc) === JSON.stringify(['https://rssystem.go.jp', 'https://www.jgrants-portal.go.jp/']), figSrc);
  // 新しいタブで開くリンクは、そのことを読み上げの名前で伝える（お金の流れ・さがす・AIとつなぐと同じことば）
  const homeTabs = page.locator('#v-home a[target="_blank"]:visible');
  const homeTabNames = await homeTabs.evaluateAll(as => as.map(a => a.getAttribute('aria-label') || a.textContent.trim()));
  const homeTabSaid = await page.locator('#v-home').getByRole('link', { name: /（新しいタブで開きます）/ }).count();
  check(where, 'ホーム：新しいタブで開くリンクは、どれもそう伝える', homeTabNames.length >= 3 && homeTabSaid === homeTabNames.length, { homeTabSaid, homeTabNames });
  check(where, 'ホーム：集め方と出どころへのリンク', (await count('#v-home .home-fresh a[href="#about/about-sources"]')) === 1, undefined);
  check(where, '「試作版」の帯や題名がない', (await count('.sample-note')) === 0 && !(await page.title()).includes('試作') && !(await page.locator('#main').innerText()).includes('試作版'), await page.title());
  check(where, '「サンプル」と書かない', !(await page.locator('#main').innerText()).includes('サンプル'), undefined);
  // ホームのさがす欄 → さがす画面（ことばを持っていく）
  await page.fill('#homeQ', ' 子育て　支援 ');
  await page.press('#homeQ', 'Enter');
  await page.waitForSelector('section.view[data-view="search"]');
  check(where, 'ホームのさがす欄：さがす画面へ、ことばを持っていく', (await hashNow()) === '#search/' + encodeURIComponent('子育て 支援') && (await page.inputValue('#sxQ')) === '子育て 支援', [await hashNow(), await page.inputValue('#sxQ')]);
  check(where, 'さがす画面の題に、ことばを入れる', (await page.title()) === `子育て 支援 ・ さがす ・ ${SITE}`, await page.title());
}

/*
 * ---------- ホーム：受付前の補助金があるとき、狭い幅でも「（受付前はN件）」を途中で折らない ----------
 * 実際のデータに受付前のものが無い日もあるので、受付の始まりが5日あとの補助金を1件足して確かめる（ほかの補助金は、実際のデータのまま）
 */
async function grantsSoon(R) {
  const { browser, data, today } = R;
  for (const width of PHONES) {
    const where = `ホームの補助金の数/${width}px`;
    console.log(`\n== ${where} ==`);
    const dayAfter = n => new Date(Date.parse(today + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
    const soon = { id: 'syn-soon', title: '受付前テストの補助金', area: '全国', maxAmount: 1000000, start: dayAfter(5), end: dayAfter(60), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/syn-soon' };
    const synJ = { ...data.jgrants, items: [...data.jgrants.items, soon] };
    const listed = listedGrants({ jgrants: synJ }, today);
    const nSoon = listed.filter(g => g.start && g.start > today).length;
    const context = await browser.newContext({ viewport: { width, height: 700 }, locale: 'ja-JP' });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/programs/jgrants.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(synJ) });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#home');
    await page.waitForFunction(() => /\d/.test((document.querySelectorAll('#v-home .fig-card')[1] || {}).querySelector?.('.fig-n b')?.textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
    const card = page.locator('#v-home .fig-card').nth(1);
    await card.scrollIntoViewIfNeeded();
    const unit = (await card.locator('.fig-n small').first().innerText()).replace(/\n/g, '');
    check(where, 'ホーム：受付前のものの数を言う', unit === `件の補助金が受付中・受付前（受付前は${nSoon.toLocaleString('ja-JP')}件）`, { unit, listed: listed.length, nSoon });
    const m = await card.evaluate(el => {
      const nw = el.querySelector('.fig-n small .fig-nw');
      if (!nw) return null;
      const lines = new Set([...nw.getClientRects()].map(r => Math.round(r.top)));
      const r = nw.getBoundingClientRect();
      const c = el.getBoundingClientRect();
      return { lines: lines.size, right: Math.round(r.right), cardRight: Math.round(c.right), scroll: document.documentElement.scrollWidth, win: window.innerWidth };
    });
    check(where, '「（受付前はN件）」は途中で折れない（1行に収まる）', !!m && m.lines === 1, m);
    check(where, '「（受付前はN件）」はカードからはみ出さず、ページも横にずれない', !!m && m.right <= m.cardRight && m.scroll <= m.win, m);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/* ---------- ホーム：事業と支出先の数は、収集の記録（runs/datasets.json）から。数MBの事業のファイルは読まない。記録が無いとき・読めないとき ---------- */
async function figures(R) {
  const { browser, data } = R;
  const real = data.datasets;
  const realRs = real && real.sources.find(s => s.id === 'rs');
  /** held の無い古い記録（取れた数を事業の数に） */
  const oldRecord = real && realRs ? { ...real, sources: real.sources.map(s => (s.id === 'rs' ? (({ held, refresh, ...rest }) => ({ ...rest, ok: true, fetched: 4321 }))(s) : s)) } : null;
  /** 行政事業レビューの無い記録 */
  const noRs = real ? { ...real, sources: real.sources.filter(s => s.id !== 'rs') } : null;
  for (const [label, reply] of [
    ['ふつう', null],
    ['記録が無い（404）', { status: 404, body: '' }],
    ['記録が読めない（503）', { status: 503, body: 'busy' }],
    ['held の無い古い記録', oldRecord && { status: 200, contentType: 'application/json', body: JSON.stringify(oldRecord) }],
    ['記録に事業が無い', noRs && { status: 200, contentType: 'application/json', body: JSON.stringify(noRs) }]
  ]) {
    if (label !== 'ふつう' && !reply) continue;
    const where = `ホームの数/${label}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
    let fail = !!reply;
    const asked = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.includes('/data/rs/')) asked.push(url.replace(BASE, ''));
      if (fail && url.includes('/data/runs/datasets.json')) return route.fulfill(reply);
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    const card = page.locator('#v-home .fig-card').first();
    await card.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => !document.querySelector('#v-home .fig-card[aria-busy="true"]'), null, { timeout: 8000 }).catch(() => undefined);
    const go = await card.locator('a.fig-go').getAttribute('href');
    check(where, '事業と支出先の画面へのリンクは、いつも出す', go === '#projects', go);
    if (!reply) {
      const nums = await card.locator('.fig-n b').allInnerTexts();
      const held = heldOf(real);
      const want = held ? [held.projects, held.payees].filter(n => n != null).map(n => n.toLocaleString('ja-JP')) : [];
      check(where, '数は、収集の記録の取り込んだ数（事業・支出先）', held != null && JSON.stringify(nums) === JSON.stringify(want), { nums, want });
    } else if (reply.status === 404 || reply.status === 503) {
      // 記録が無い（404）ときも、読めない（503）ときも、見に来た人には同じ「読み込めませんでした」の1行と「もう一度読み込む」
      // （運営の言い方「まだ収集の記録にありません」は出さない。0 とも「—」とも書かない）
      await card.locator('.fig-fail').waitFor();
      const said = await card.locator('.fig-fail').innerText();
      check(
        where,
        '読めなかったと、どの画面とも同じ1行で伝え、もう一度読み込める（0 とも「—」とも書かない）',
        said.includes('事業の数を読み込めませんでした。') && !said.includes('まだ収集の記録にありません') && (await card.locator('.fig-fail[data-lf="line"]').getAttribute('role')) === 'status' && (await card.locator('.fig-n').count()) === 0,
        await card.innerText()
      );
      fail = false;
      await card.locator('.fig-fail button:has-text("もう一度読み込む")').click();
      await page.waitForFunction(() => /\d/.test((document.querySelector('#v-home .fig-card .fig-n b') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
      check(where, '「もう一度読み込む」で数が出る', (await card.locator('.fig-n b').allInnerTexts()).every(t => /^[\d,]+$/.test(t)), await card.locator('.fig-n b').allInnerTexts());
    } else if (label === 'held の無い古い記録') {
      const nums = await card.locator('.fig-n b').allInnerTexts();
      check(where, '古い記録でも読める（取れた数を事業の数にし、支出先の数は出さない）', JSON.stringify(nums) === JSON.stringify(['4,321']), nums);
    } else {
      await card.locator('.fig-fail').waitFor();
      check(where, '記録に数が無いと伝える', (await card.locator('.fig-fail').innerText()).includes('事業の数は、収集の記録にありません。') && (await card.locator('.fig-n').count()) === 0, await card.innerText());
    }
    check(where, 'ホームでは、事業と支出先のファイル（数MB）を読み込まない', asked.length === 0, asked);
    check(where, 'ほかの数は、記録が無くても出る', /\d/.test(await page.locator('#v-home .fig-card').nth(1).locator('.fig-n').innerText()), undefined);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/* ---------- ホーム：「このまとめについて聞く」は、見出しと同じ日の言い方で聞く（何日も前のまとめを「きょう」と呼ばない） ---------- */
async function askBrief(R) {
  const { browser, data, NOW_MS } = R;
  for (const [label, ago] of [
    ['8日前のまとめ', 8],
    ['きょうのまとめ', 0]
  ]) {
    const where = `ホームのまとめを聞く/${label}`;
    console.log(`\n== ${where} ==`);
    const date = new Date(NOW_MS + 9 * 3600 * 1000 - ago * 86400000).toISOString().slice(0, 10);
    const brief = { ...(data.briefing || { method: 'rules', items: [] }), date };
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/briefing.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(brief) });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    const want = ago === 0 ? 'きょうの動き' : `${forms.dayText(date, jst(new Date(NOW_MS).toISOString()).ymd)}の動き`;
    const heading = await page.locator('#homeBriefH').innerText();
    check(where, '見出しは、まとめの日で', heading === want, { heading, want });
    await page.click('#v-home .brief-foot button:has-text("このまとめについて聞く")');
    await page.waitForSelector('.dock .msg.user .bub');
    const asked = (await page.locator('.dock .msg.user .bub').last().innerText()).trim();
    check(where, '「このまとめについて聞く」の質問は、見出しと同じ日の言い方', asked === `${want}をまとめて教えて` && (ago === 0 || !asked.includes('きょう')), asked);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/** 作ったデータ（checks/shared/made.cjs）で：日付、きょうの動き、締切と予定 */
async function made(R) {
  const { today } = R;
  for (const size of SIZES) {
    const { where, page, day, noOverflow, done } = await openMade(R, size);
    // ホーム：日付は日本時間（UTC の 12月31日 15:30 は、日本では 1月1日 0:30）
    const eyebrow = await page.locator('.brief .eyebrow').innerText();
    check(where, '年をまたぐ更新日時も、日本時間で出す', eyebrow === `更新 ${agoAt('2026-12-31T15:30:00.000Z', today)}` && eyebrow.includes('2027年1月1日（金）0:30'), eyebrow);
    check(where, 'きょうの動き：見つからない id は飛ばす', (await page.locator('.brief-item').count()) === 1, await page.locator('.brief-item').count());
    check(where, 'きょうの動き：AIがまとめた行に「AI要約」（行の下の1行。まとめの下には出さない）', (await page.locator('.brief-item .brief-m .up-ai').allInnerTexts()).join() === 'AI要約' && (await page.locator('.brief-foot .tag').count()) === 0, undefined);
    check(where, 'きょうの動き：一次情報は https のリンクだけを数える', (await page.locator('.brief-foot').innerText()).includes('一次情報 1件にもとづく'), await page.locator('.brief-foot').innerText());
    // 締切と予定：過ぎた締切・地域の補助金・日付の無い予定は出さず、同じ動き（予定と動きの締切）は1行に
    const agRows = await page.locator('.home-low section').nth(1).locator('.ag-row').evaluateAll(rs =>
      rs.map(r => ({ left: r.querySelector('.ag-left').innerText.replace(/\s+/g, ''), t: r.querySelector('.ag-t').innerText, m: r.querySelector('.ag-m').innerText, href: r.getAttribute('href') }))
    );
    const agT = agRows.map(r => r.t);
    // 同じ日に、実データの制度の期限（次に動く期限）が重なることがある。きょうのものが先頭にまとまり、その中にあればよい
    const todayAt = agRows.findIndex(r => r.t === 'きょうが締切の補助金');
    check(where, '締切と予定：きょうが締切のものは「きょう」で先頭に', todayAt >= 0 && agRows[todayAt].left === 'きょう' && agRows[todayAt].href === '#updates/' + encodeURIComponent('syn:today') && agRows.slice(0, todayAt + 1).every(r => r.left === 'きょう'), agRows.slice(0, todayAt + 1));
    const calRow = agRows.filter(r => r.t === 'when のない予定');
    check(where, '締切と予定：同じ動きは重ねず、when が無ければ日付から作る', calRow.length === 1 && calRow[0].left === 'あと3日' && calRow[0].m.startsWith(forms.dayText(day(3), today)) && !agT.includes('給付金の請求期限を延ばす法案'), calRow);
    check(where, '締切と予定：全国が対象の補助金だけ（Jグランツ）', agT.includes('上限が億円の補助金の締切') && !agT.some(t => t.includes('地域がたくさんある補助金')), agT);
    check(where, '締切と予定：過ぎた締切と、日付の無い予定は出さない', !agT.some(t => t.includes('締切を過ぎた補助金') || t.includes('受付が終わった補助金') || t === '日付のない予定'), agT);
    await noOverflow('home');
    await done();
  }
}

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：ウォッチ中の動きの行、動きのまとめの行 */
async function calls(R) {
  for (const size of SIZES) {
    const { where, page, go, dayAt, dl, AI_T, CLOSED_T, tagRows, afterTitle, tour, watchCall, standFor, seenBack, vanish, done } = await openCalls(R, size);
    for (const id of ['syn:ai-call', 'syn:closed-call']) await watchCall(id);
    await standFor('AI題テスト');
    await tour('home', '#homeWatchRows .row');
    // ホーム：ウォッチ中の動き（前回からの変化、無ければこれからの締切と節目）。AIの題が入る行に札
    await go('home');
    const upRows = await tagRows('#homeWatchRows .row');
    check(
      where,
      'ホーム：ウォッチ中の動きの行に、AIの題が入るなら「AI要約」（人の題の行には付けない）',
      upRows.some(r => (r.t + r.s).includes(AI_T) && r.ai) && upRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
      upRows
    );
    check(where, 'ホーム：ウォッチ中の動きの行の札は、AIが書いた題のすぐあと（1行目でも2行目でも。サイトが書いた文の横ではない）', afterTitle(upRows), upRows);
    // ホーム：動きのまとめの行
    // AIの札は、文のすぐ下の行の頭。公募・意見募集は、政策の動きのカードと同じ状態の札と、締切の日付
    const brows = await page.locator('#v-home .brief-item').evaluateAll(bs =>
      bs.map(b => {
        const m = b.querySelector('.brief-m');
        return { t: b.querySelector('.brief-t').textContent, m: m.textContent, ai: !!m.querySelector('.up-ai'), head: !!m.firstElementChild && m.firstElementChild.matches('.up-ai'), st: (m.querySelector('.sg .up-st, .sg .sg-w') || {}).textContent || '' };
      })
    );
    check(
      where,
      'ホーム：動きのまとめの行に、AIの札（行の頭）と、きょうの状態の札と日付',
      brows.length === 2 &&
        brows[0].t === AI_T &&
        brows[0].ai &&
        brows[0].head &&
        brows[0].st === '意見募集中' &&
        brows[0].m.includes(`締切 ${dl(dayAt(3))}・あと3日`) &&
        brows[1].t === CLOSED_T &&
        !brows[1].ai &&
        brows[1].st === '公募は終了' &&
        brows[1].m.includes(`${dl(dayAt(-3))}で締め切られました`) &&
        (await page.locator('#v-home .brief-foot .tag').count()) === 0,
      brows
    );
    await seenBack();
    await go('home');
    const chRows = await tagRows('#homeWatchRows .row');
    check(where, 'ホーム：ウォッチ中の変化の行も、AIの題が入るなら「AI要約」', chRows.some(r => r.t.includes(AI_T) && r.ai) && chRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))), chRows);
    check(where, 'ホーム：ウォッチ中の変化の行の札は、AIが書いた題のすぐあと', afterTitle(chRows), chRows);
    // 「確認しました」のあとは、これからの締切と節目の行（締切の札の題、追っている案件の題）
    await go('watch');
    await page.click('#w-digest button:has-text("確認しました")');
    await go('home');
    const nextRows = await tagRows('#homeWatchRows .row');
    check(
      where,
      'ホーム：これからの締切と節目の行も、AIの題が入るなら「AI要約」（締切の行と、次の節目の行）',
      nextRows.some(r => r.t.startsWith(`${AI_T}の締切`) && r.ai) && nextRows.some(r => r.s.includes(AI_T) && r.ai) && nextRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
      nextRows
    );
    check(where, 'ホーム：これからの締切と節目の行の札は、AIが書いた題のすぐあと（「の締切」や「追っている案件 ・」の横ではない）', afterTitle(nextRows), nextRows);
    await vanish();
    await go('home');
    const goneRows = await tagRows('#homeWatchRows .row');
    check(
      where,
      'ホーム（データから消えた）：控えの題の締切の行にも、題のすぐあとに「AI要約」',
      goneRows.some(r => r.t.startsWith(`${AI_T}の締切`) && r.ai) && goneRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))) && afterTitle(goneRows),
      goneRows
    );
    await done();
  }
}

// ホーム：締切と予定の行も、AIが書いた題には札。自動で集めた締切は近い2行までなので、実データの近い締切に押し出されないように、
// 動きは足したものだけ、補助金は無しにして見る（人が書いた予定・制度の行は、実データのまま）
async function callsAgenda(R) {
  const { browser } = R;
  const { syn, AI_T, CLOSED_T } = callFacts(R);
  const where = '受付の状態とAIの札/締切と予定';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    const only = url.endsWith('/data/updates/latest.json') ? syn : url.endsWith('/data/programs/jgrants.json') ? [] : null;
    if (!only) return route.continue();
    const res = await route.fetch();
    return route.fulfill({ response: res, json: { ...(await res.json()), items: only } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  await page.goto(BASE + '#home');
  await page.waitForSelector('#v-home .ag-row');
  // 札は1行目（.ag-t）にも2行目（.ag-m）にも入りうる。札ごとに、その行の始めから札までの文
  const arows = await page.locator('#v-home .ag-row').evaluateAll(rs =>
    rs.map(r => ({
      t: r.querySelector('.ag-t').firstChild.textContent,
      ai: !!r.querySelector('.up-ai'),
      m: r.querySelector('.ag-m').textContent,
      before: [...r.querySelectorAll('.up-ai')].map(tag => {
        const g = document.createRange();
        g.setStart(tag.closest('.ag-t, .ag-m') || r, 0);
        g.setEndBefore(tag);
        return g.toString();
      })
    }))
  );
  const aAi = arows.find(r => r.t === AI_T);
  check(where, 'ホーム：締切と予定の、AIが書いた題の行に「AI要約」（人が書いた予定・制度の行には付けない）', !!aAi && aAi.ai && arows.filter(r => r.ai).length === 1, arows);
  check(where, 'ホーム：締切と予定の札は、AIが書いた題のすぐあと', arows.every(r => r.before.every(b => b.endsWith(AI_T))), arows.filter(r => r.ai));
  check(where, 'ホーム：締切と予定に、締切を過ぎた公募・意見募集は出さない', !arows.some(r => r.t === CLOSED_T || r.t.startsWith('テストの告示案')), arows.map(r => r.t));
  check(where, 'ページは止まらない', errors.length === 0, errors);
  await context.close();
}

/** 開いたままのタブで、日付が変わる（checks/shared/midnight.cjs）：締切と予定、まとめの行、データの新しさ。0時は、ほかの画面にいるあいだにまたぐ */
async function midnight(R) {
  for (const how of HOWS) {
    const { where, page, D, D1, dl, dl0, freshWant, cross, done } = await openMidnight(R, how);
    const agenda = () =>
      page.locator('#v-home .home-low section').nth(1).locator('.ag-row').evaluateAll(rs => rs.map(r => ({ left: r.querySelector('.ag-left').innerText.replace(/\s+/g, ''), t: r.querySelector('.ag-t').innerText })));
    // まとめの行の、札と日付の1行（札・点・日付は折り返せる並びの1つずつなので、読んだ文字の改行と空白を除いて比べる）
    const briefM = async () => (await page.locator('#v-home .brief-item .brief-m').allInnerTexts()).map(m => m.replace(/\s+/g, ''));
    // データの新しさ（収集の記録は、最初の画面のあとに届くことがある）
    const freshText = async () => {
      await page.waitForFunction(() => /情報源/.test((document.querySelector('#v-home .home-fresh') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
      return page.locator('#v-home .home-fresh').innerText();
    };
    // ホーム（0時の前）
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    await page.waitForTimeout(300);
    const ag0 = await agenda();
    const b0 = await briefM();
    const f0 = (await freshText()).replace(/\s+/g, ' ');
    check(
      where,
      'ホーム（23時59分）：きょうが締切は「きょう」、あすが締切は「あと1日」。まとめの行は「意見募集中」の札と「締切 …・きょうまで」',
      ag0.some(r => r.t.startsWith('日付テスト：きょうが締切') && r.left === 'きょう') &&
        ag0.some(r => r.t.startsWith('日付テスト：あすが締切') && r.left === 'あと1日') &&
        b0.some(m => m.includes('意見募集中') && m.includes(`締切${dl0(D)}・きょうまで`)),
      { ag0: ag0.slice(0, 4), b0 }
    );
    check(where, 'ホーム（23時59分）：データの新しさは、その日から数える', freshWant(D).every(l => f0.includes(l)), { f0, want: freshWant(D) });
    await page.evaluate(() => {
      window.location.hash = 'about';
    });
    await page.waitForSelector('section.view[data-view="about"]');
    await cross();
    // ホームも、同じ新しい日で（どの画面も、同じ「きょう」）
    await page.evaluate(() => {
      window.location.hash = 'home';
    });
    await page.waitForSelector('section.view[data-view="home"]');
    await page.waitForTimeout(200);
    const ag1 = await agenda();
    const b1 = await briefM();
    const f1 = (await freshText()).replace(/\s+/g, ' ');
    check(
      where,
      'ホーム（0時を過ぎて）：締め切られたものは締切と予定から消え、あすが締切だったものは「きょう」。まとめの行は「…は終了」の札と締め切られた日',
      !ag1.some(r => r.t.startsWith('日付テスト：きょうが締切')) &&
        ag1.some(r => r.t.startsWith('日付テスト：あすが締切') && r.left === 'きょう') &&
        b1.some(m => m.includes('意見募集は終了') && m.includes(`${dl(D)}で締め切られました`)) &&
        b1.some(m => m.includes('公募中') && m.includes(`締切${dl(D1)}・きょうまで`)),
      { ag1: ag1.slice(0, 4), b1 }
    );
    check(where, 'ホーム（0時を過ぎて）：データの新しさも、新しい日から数える', freshWant(D1).every(l => f1.includes(l)), { f1, want: freshWant(D1) });
    await done();
  }
}

/** 審議が止まった法案をウォッチしても（checks/shared/stages.cjs）、ホームの「これからの節目と締切」に「次は…」を出さない */
async function stopped(R) {
  const { NOW_MS } = R;
  const { stopped } = stageFacts(R);
  for (const [width, scheme] of STOP_FRAMES) {
    const where = `止まった法案・議員の法案/${width}/${scheme}`;
    console.log(`\n== ${where} ==`);
    if (!stopped) {
      skip(where, '審議が止まった法案の、審議の状況の欄・段階のことば・候補・ホームの「次は…」', '実データ（matters.json）に、否決・審議未了・本院議了・参議院議了・議決不要などで止まったことを記録した法案が無い');
      continue;
    }
    const { page, closeDock, done } = await openStopped(R, where, [width, scheme]);
    await page.goto(BASE + '#home');
    await page.evaluate(([matters, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen })), [
      [{ id: stopped.id, cur: stopped.cur, title: stopped.title }],
      new Date(NOW_MS).toISOString()
    ]);
    // 保存したウォッチは、読み込み直したときに読む
    await page.reload();
    await page.waitForSelector('section.view[data-view="home"]');
    await closeDock();
    await page.waitForFunction(() => document.querySelector('#homeWatchRows button.row') || document.querySelector('.home-watch p.empty'), undefined, { timeout: 15000 }).catch(() => undefined);
    const rows = await page.locator('#homeWatchRows button.row').allTextContents();
    const empty = await page.locator('.home-watch p.empty').count();
    check(where, 'ウォッチした止まった法案は、ホームに「次は…」の行を出さない（これからの節目は無い）', empty === 1 && !rows.some(r => /次は/.test(r) || r.includes(stopped.title)), { rows, empty });
    await done();
  }
}

// ホーム：締切と予定・動きのまとめ・補助金のファイルが失敗したら、黙って落とさず、そう書いて読み直せる
async function failed(R) {
  const { browser } = R;
  const where = 'データが届かない';
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let fail = true;
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (fail && /\/data\/(calendar|briefing)\.json|\/data\/programs\/jgrants\.json/.test(url)) return route.fulfill({ status: 503, body: 'busy' });
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(BASE + '#home');
  await page.waitForSelector('section.view[data-view="home"]');
  await page.waitForSelector('.home-agenda .file-note[data-state="failed"]', { timeout: 5000 }).catch(() => undefined);
  const agenda = await page.locator('.home-agenda').innerText();
  const brief = await page.locator('.brief .file-note').innerText().catch(() => '');
  const grants = await page.locator('#homeGrantsH').locator('xpath=..').innerText();
  check(where, 'ホーム：締切と予定が読めなければ、そう書き（「ありません」とは言わない）、読み直せる', agenda.includes('締切と予定・受付中の補助金を読み込めませんでした。') && !agenda.includes('いまのところありません') && (await page.locator('.home-agenda .file-note button:has-text("もう一度読み込む")').count()) === 1 && !JARGON.test(agenda), agenda);
  check(where, 'ホーム：動きのまとめが読めなければ、そう書いて読み直せる', brief.includes('動きのまとめを読み込めませんでした。') && brief.includes('もう一度読み込む'), brief);
  check(where, 'ホーム：補助金の札も、読めなかったと書く（0 とも「—」とも書かない）', grants.includes('読み込めませんでした') && !/—|\b0件/.test(grants), grants);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'late-home-failed-1440-light.png'), fullPage: true });
  fail = false;
  await page.locator('.home-agenda .file-note button').click();
  await page.waitForFunction(() => !document.querySelector('.home-agenda .file-note'), null, { timeout: 8000 }).catch(() => undefined);
  check(where, '「もう一度読み込む」で、そのファイルだけを読み直して入れる（フォーカスは、その節に残る）', (await page.locator('.home-agenda .file-note').count()) === 0 && (await page.locator('.home-agenda .ag-row').count()) > 0 && (await page.evaluate(() => !!(document.activeElement && document.activeElement.closest('.home-agenda')))), await page.locator('.home-agenda').innerText());
  check(where, '読み直した補助金は、ホームの札にも入る', (await page.locator('#homeGrantsH').locator('xpath=..').locator('.fig-n').count()) === 1, undefined);
  await page.locator('.brief .file-note button').click();
  await page.waitForFunction(() => !document.querySelector('.brief .file-note'), null, { timeout: 8000 }).catch(() => undefined);
  check(where, '動きのまとめも、読み直して入る', (await page.locator('.brief .file-note').count()) === 0 && (await page.locator('.brief .brief-item').count()) > 0, undefined);
  await context.close();
}

/** おくれて届いたファイルで、読んでいる所が動かない（checks/shared/late.cjs）：ホーム */
async function hold(R) {
  await holdReading(R, [
    // ホームのさがす欄を押してから、下の札まで読み進める（4つともおくれる）
    { name: 'さがす欄を押してから読み進める', late: 'all', sel: '.home-figs', off: 200, prepare: async page => page.locator('.home-sx-inp').click() },
    // 下のタブ（狭い画面）か上のナビの「ホーム」を押してから、下の札まで読み進める
    { name: '「ホーム」を押してから読み進める', late: 'all', sel: '.home-figs', off: 200, prepare: async page => page.locator('a:visible', { hasText: /^ホーム$/ }).first().click() }
  ]);
  await holdStill(R, 'home', [
    // ホイールで締切と予定まで読み進める（ポインターは右の段の上。動きのまとめのファイルがおくれる）
    { name: '広い画面のホームで、右の段の締切と予定を読んでいる（ポインターは右の段）', late: /\/data\/briefing\.json/, sizes: [{ width: 1440, height: 900 }], sel: '#homeAgendaH', prepare: async page => {
      const r = await page.locator('#homeAgendaH').evaluate(el => {
        const b = el.getBoundingClientRect();
        return { x: b.left + b.width / 2, top: b.top };
      });
      await page.mouse.move(Math.round(r.x), 400);
      await page.mouse.wheel(0, Math.max(0, r.top - 120));
      await page.waitForTimeout(400);
    } },
    // キーボードやスクロールバーで締切と予定まで来た（ポインターを使っていない）。どちらの段を読んでいるか分からないので、動かさない
    { name: '広い画面のホームで、右の段の締切と予定を読んでいる（ポインターなし）', late: /\/data\/briefing\.json/, sizes: [{ width: 1440, height: 900 }], sel: '#homeAgendaH', prepare: async page => {
      await page.locator('#homeAgendaH').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
      await page.waitForTimeout(400);
    } }
  ]);
}

module.exports = { walk, grantsSoon, figures, askBrief, made, calls, callsAgenda, midnight, stopped, failed, hold };
