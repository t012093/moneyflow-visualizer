/*
 * 部分「home」：ホーム。国の予算の川（出どころ → 池 → 使いみち）と、えらんだ使いみちの内訳、受付中の補助金、締切と予定、
 * ウォッチの池、法案のゆくえ、使える制度、新しい動き、終わりの出どころと情報源の波。
 *
 * 図の線・数・名前は、どれも、ここでデータのファイルから計算し直した数とくらべる（画面の関数は読み込まない）
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { PHONES, STEP, COL } = require('../lib/steps.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { BASE, SHOTS, SITE, SIZES, DAY_MS, JARGON, check, skip, listedGrants, daysUntil, jst, heldOf, groupAt, agoAt, staleAt, newestAt, stopOf } = require('../lib/kit.cjs');
const { callFacts, openCalls } = require('./shared/calls.cjs');
const { holdReading, holdStill } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
const { HOWS, openMidnight } = require('./shared/midnight.cjs');
const { STOP_FRAMES, stageFacts, openStopped } = require('./shared/stages.cjs');

const ja = n => n.toLocaleString('ja-JP');
/** 文字のあいだの空白を除く（題は、句の切れ目ごとに分けて描かれる） */
const flat = s => (s || '').replace(/\s+/g, '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);

/** 「締切と予定」から、意見募集の締切の一覧へ行くアドレス */
const CALLS_AT = '#updates/' + new URLSearchParams({ q: '意見募集 締切' }).toString();

/* ---------- 予算のファイルから ---------- */

/** 公表の金額（億円）を、画面の決まりどおりに書いたもの（1兆円からは兆円の小数1桁）。lib/budgetAmounts.real.test.ts と同じ書き方 */
const officialText = oku => {
  const r = Math.round(oku);
  return r >= 1e4 ? `${(Math.round(r / 1000) / 10).toFixed(1)}兆円` : `${r.toLocaleString('ja-JP')}億円`;
};
/** 項目の公表の金額（億円）。無ければ v（兆円）から */
const okuOfItem = x => (x.exact ? x.exact.oku : x.v * 1e4);
/** 総額（億円） */
const totalOku = b => (b.fy.exact ? b.fy.exact.oku : b.fy.total * 1e4);
/** 前年度からの増減（公表の正確な金額から。億円に四捨五入した額と、小数1桁の率）。正確な金額が無ければ null */
const changeOfItem = x => {
  if (!x.exact) return null;
  const d = Math.round((x.exact.oku - x.exact.okuPrev) * 1e5) / 1e5;
  if (d === 0) return { amount: '増減なし', rate: '' };
  const sign = d > 0 ? '+' : '−';
  const r = Math.round(Math.abs(d));
  const cho = Math.floor(r / 1e4);
  const rest = r - cho * 1e4;
  const amount = !r ? '1億円未満' : cho ? `${cho}兆${rest ? `${ja(rest)}億` : ''}円` : `${ja(r)}億円`;
  const rate = x.exact.okuPrev > 0 ? Math.abs((x.exact.oku - x.exact.okuPrev) / x.exact.okuPrev) * 100 : null;
  return { amount: sign + amount, rate: rate == null ? '' : rate < 0.05 ? '0.1%未満' : `${sign}${rate.toFixed(1)}%` };
};
/** 図に出すもの（金額が0のものは出さない。ファイルの順） */
const shown = xs => xs.filter(x => okuOfItem(x) > 0);

/** 川の、いまの幅の形に出ている数字・名前と、束ごとの線の数（図は読み上げに出ない。数は一覧とボタンで読む） */
const readRiver = page =>
  page.evaluate(() => {
    const root = document.querySelector('#v-home .fl-wide, #v-home .fl-narrow');
    const t = el => (el ? el.textContent.replace(/\s+/g, '') : '');
    const strokes = g => [...g.querySelectorAll('path')].reduce((n, p) => n + (p.getAttribute('d').match(/M/g) || []).length, 0);
    const bundles = [...root.querySelectorAll('svg.fl-pour > g, svg.fl-ntop g.fl-pour > g')].map(g => ({ n: strokes(g), on: g.classList.contains('is-on') }));
    const li = [...root.querySelectorAll('.fl-src li, .fl-srclist li')];
    return {
      total: [...root.querySelectorAll('.fl-total .n, .fl-total small')].map(t).join(''),
      hidden: [...root.querySelectorAll('svg')].every(s => s.getAttribute('aria-hidden') === 'true' || s.closest('[aria-hidden="true"]')),
      src: li.map(x => ({ name: t(x.querySelector('b')), amt: t(x.querySelector('.fl-src-n')) })),
      use: [...root.querySelectorAll('.fl-use')].map(b => ({ id: b.id, tag: b.tagName, name: t(b.querySelector('b')), amt: t(b.querySelector('.fl-amt')), note: t(b.querySelector('em')), on: b.getAttribute('aria-pressed') })),
      bundles
    };
  });

/** えらんだ使いみちの内訳・3つの数・10年（広い画面は川の下、細い画面はその行の下） */
const readUse = page =>
  page.evaluate(() => {
    const t = el => (el ? el.textContent.replace(/\s+/g, '') : '');
    const vis = el => !!el && el.getClientRects().length > 0;
    const wide = document.querySelector('#v-home .fl-split');
    const row = document.querySelector('#v-home .fl-narrow .fl-use[aria-pressed="true"]');
    const box = wide || (row && row.closest('li'));
    if (!box) return null;
    const years = document.querySelector('#v-home .hm-ten-y');
    return {
      head: t(box.querySelector('h2')),
      parts: [...box.querySelectorAll(wide ? '.fl-split-rows > li' : '.fl-part')].map(li => ({ name: t(li.querySelector('h3')), amt: t(li.querySelector('.fl-amt')) })),
      facts: [...box.querySelectorAll('.hm-facts > div')].map(d => { const dd = d.querySelector('dd').cloneNode(true); for (const x of dd.querySelectorAll('a')) x.remove(); return { dt: t(d.querySelector('dt')), dd: t(dd) }; }),
      links: [...document.querySelectorAll('#v-home a[href^="#flow/"]')].filter(vis).map(a => ({ href: a.getAttribute('href'), text: t(a) })),
      years: vis(years) ? { head: t(years.querySelector('h2')), rows: [...years.querySelectorAll('.fl-yv')].map(t) } : null
    };
  });

/** ものの数え方：9つまでは「つ」、10からは「個」 */
const countWord = n => (n < 10 ? `${n}つ` : `${n}個`);
/** 使いみちの内訳の見出し（「社会保障の39.1兆円は、7つに分かれます。」） */
const headOf = (u, parts) => (parts.length > 1 ? `${u.name}の${officialText(okuOfItem(u))}は、${countWord(parts.length)}に分かれます。` : `${u.name}は、${officialText(okuOfItem(u))}です。`);

/* ---------- 「新しい動き」に並ぶはずのもの ---------- */

/**
 * 動きのまとめ（briefing.json）の3件まで → 人が書いた60日以内の大事な動き（重さ55から。締切のあるものは「締切と予定」に出るので除く）→
 * 人が書いた残りと、要約のある動き、の順に（2つめと3つめは、重い順。同じなら新しい順）、同じ動き（id か、公式のページが同じ）は1回だけ、
 * 10件までえらび、新しい順に（lib/homeNews.ts と同じ決まり）
 */
function wantedNews(data, visible, today) {
  const out = [];
  const seen = new Set();
  const page = u => ((u.links || []).find(l => /^https:\/\//.test(l.url || '')) || {}).url;
  const add = (u, text, ai) => {
    if (out.length >= 10 || seen.has(u.id) || (page(u) && seen.has(page(u)))) return;
    seen.add(u.id);
    if (page(u)) seen.add(page(u));
    out.push({ u, text, ai });
  };
  const upOf = new Map(data.updates.items.map(u => [u.id, u]));
  const brief = [];
  for (const it of (data.briefing && data.briefing.items) || []) {
    const u = upOf.get(it.id);
    if (!u || brief.some(r => r.u === u)) continue;
    const text = it.text || u.title;
    // 動きの題・要約をそのまま使った行は、その動きをAIが書いたか。まとめが自分で書いた文は、まとめをAIが作ったか
    brief.push({ u, text, ai: text === u.title || text === u.summary ? u.enriched === 'ai' : data.briefing.method === 'ai' });
  }
  for (const r of brief.slice(0, 3)) add(r.u, r.text, r.ai);
  const newer = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const weightier = (a, b) => b.importance - a.importance || newer(a, b);
  const byHand = u => u.sourceId === 'curated' || u.enriched === 'curated';
  const hand = new Set(visible.filter(u => byHand(u) && !u.deadline && daysUntil(u.date, today) <= 60));
  for (const u of [...hand].filter(u => u.importance >= 55).sort(weightier)) add(u, u.title, u.enriched === 'ai');
  for (const u of visible.filter(u => hand.has(u) || (u.summary && !(u.deadline && u.deadline < today))).sort(weightier)) add(u, u.title, u.enriched === 'ai');
  return out.map((r, i) => ({ ...r, i })).sort((a, b) => newer(a.u, b.u) || a.i - b.i);
}

/** ホームの「締切と予定」の行 */
const readAgenda = page =>
  page.locator('#homeAgenda .k-row').evaluateAll(rs =>
    rs.map(r => {
      const plain = el => {
        const c = el.cloneNode(true);
        for (const x of c.querySelectorAll('.up-ai')) x.remove();
        return c.textContent.replace(/\s+/g, '');
      };
      const a = r.querySelector('h3 a');
      return { when: r.querySelector('.k-days').textContent.replace(/\s+/g, ''), at: r.querySelector('.k-when').textContent.replace(/\s+/g, ''), t: plain(r.querySelector('h3')), s: r.querySelector('.k-sub') ? r.querySelector('.k-sub').textContent.replace(/\s+/g, '') : '', ai: !!r.querySelector('.up-ai'), href: a ? a.getAttribute('href') : null };
    })
  );
/** 行の大きなことばの日数：「きょう」0、「あした」1、「あと16日」16。日付そのもの（100日より先・目安）は null */
const leftOf = when => (when === 'きょう' ? 0 : when === 'あした' ? 1 : /^あと\d+日/.test(when) ? parseInt(when.slice(2), 10) : null);

/** ホーム（はじめての人が開いた形）：ひとこと・聞く欄・川・新しい動き・ウォッチ・締切と予定・数・データの新しさ・出典 */
async function walk(v) {
  const { where, data, today, visible, go, text, count, hashNow, noOverflow, size } = v;
  const wide = size.width >= COL.side;
  const page = await v.open();
  await go('home');
  await page.evaluate(() => window.scrollTo(0, 0));
  const { budget } = data;
  // 最初の画面：何のサイトかの一行と、国の予算の大きな数。文の段落より先に、形と数を出す
  check(where, 'ホーム：何のサイトかの一行', flat(await text('#v-home h1')) === '国のお金の、ゆくえ。' && (await count('h1')) === 1, await text('#v-home h1'));
  const lead = flat(await text('#v-home .hm-lead'));
  check(where, 'ホーム：はじめの文は、国の予算の総額と、いくつに分けて使うか（予算のファイルから）', lead.startsWith(`国の予算は${officialText(totalOku(budget))}。`) && lead.includes(`${countWord(shown(budget.use).length)}に分けて使います。`), lead);
  const firstView = await page.evaluate(() => {
    const box = el => (el && el.getClientRects().length ? el.getBoundingClientRect() : null);
    const vis = sel => [...document.querySelectorAll(sel)].map(box).find(Boolean) || null;
    const tab = vis('.tabbar');
    const top = vis('.hdr');
    const pool = vis('#v-home .fl-total');
    // 大きな数より上に始まる、または図（川の束）に重なる、文（「。」で終わる文）
    const walker = document.createTreeWalker(document.getElementById('v-home'), NodeFilter.SHOW_TEXT);
    const above = [];
    const strip = vis('#v-home .fl-src');
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.includes('。') || n.parentElement.closest('h1, .sr')) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      const b = r.getBoundingClientRect();
      if (b.width > 0 && b.bottom < pool.top && b.left < strip.right) above.push(n.textContent.trim().slice(0, 30));
    }
    const b = x => (x ? Math.round(x.bottom) : null);
    return { limit: tab ? tab.top : window.innerHeight, top: top.bottom, pool: b(pool), h1: b(vis('#v-home h1')), fy: b(vis('#v-home .hm-fy')), got: b(vis('#v-home .hm-got')), ask: b(vis('#homeAsk')), uses: b(vis('#v-home .fl-uses')), mag: b(vis('.hdr .hdr-mag')), ai: b(vis('.tabbar button') || vis('.hdr .btn-ai')), above };
  });
  const inView = y => y != null && y <= firstView.limit;
  check(where, 'ホーム：国の予算の大きな数・何のサイトか・何年度の数か・いつ集めた内容かが、スクロールしないで見える', [firstView.pool, firstView.h1, firstView.fy, firstView.got].every(inView), firstView);
  if (wide) check(where, 'ホーム：聞く欄と、使いみちの名前と金額が、スクロールしないで見える', inView(firstView.ask) && inView(firstView.uses), firstView);
  else check(where, 'ホーム：聞く所（下の「AIに聞く」）と、さがす所（上の虫めがね）が、スクロールしないで見える', firstView.mag != null && firstView.ai != null, firstView);
  check(where, 'ホーム：大きな数より上に、文の段落を置かない', firstView.above.length === 0, firstView.above);
  // 川：出どころ6つと使いみち8つの名前と金額は、公表の正確な金額から（0.01兆円に丸めた v からではない）。線の数は金額に比例する
  const uses = shown(budget.use);
  const srcs = shown(budget.src);
  const river = await readRiver(page);
  check(where, 'ホーム：図は読み上げない（数は一覧とボタンで読む）', river.hidden && river.use.every(u => u.tag === 'BUTTON'), river.use.length);
  const unit = totalOku(budget) >= 15e4 ? 1e4 : 1e3;
  const near = (n, x) => Math.abs(n - okuOfItem(x) / unit) < 1 || (n === 1 && okuOfItem(x) < unit);
  const up = river.bundles.slice(0, srcs.length);
  const down = river.bundles.slice(srcs.length);
  check(where, 'ホーム：線の数は公表の金額に比例する（出どころも使いみちも。線1本が約1兆円）', up.length === srcs.length && down.length === uses.length && up.every((b, i) => near(b.n, srcs[i])) && down.every((b, i) => near(b.n, uses[i])), { up: up.map(b => b.n), down: down.map(b => b.n) });
  check(where, 'ホーム：総額は公表の金額から（お金の流れの画面と同じ書き方）', river.total === officialText(totalOku(budget)), { got: river.total, want: officialText(totalOku(budget)) });
  const wantSrc = srcs.map(s => ({ name: flat(s.short || s.name), amt: officialText(okuOfItem(s)) }));
  check(where, 'ホーム：出どころの名前と金額は公表の金額から', same(river.src, wantSrc), { got: river.src, wantSrc });
  const wantUse = uses.map(u => ({ id: `hu-${u.id}`, name: flat(u.name), amt: officialText(okuOfItem(u)) }));
  check(where, 'ホーム：使いみちの名前と金額は公表の金額から', same(river.use.map(({ id, name, amt }) => ({ id, name, amt })), wantUse), { got: river.use, wantUse });
  const wantNote = uses.map(u => (changeOfItem(u) ? `前年度から${changeOfItem(u).amount}` : ''));
  check(where, 'ホーム：使いみちごとの前年度からの増減は、正確な金額から（無ければ出さない）', same(river.use.map(u => u.note), wantNote), { got: river.use.map(u => u.note), wantNote });
  const biggest = [...uses].sort((a, b) => okuOfItem(b) - okuOfItem(a))[0];
  check(where, 'ホーム：はじめは、いちばん大きい使いみちを選んである（押した形は1つだけ・朱い束もそれだけ）', same(river.use.filter(u => u.on === 'true').map(u => u.id), [`hu-${biggest.id}`]) && same(down.map(b => b.on), uses.map(u => u === biggest)), river.use.map(u => u.on));
  const ex = budget.fy.exact;
  const chg = flat((await page.locator('#v-home .fl-total-note:visible, #v-home .hm-cap:visible').allInnerTexts()).join('\n'));
  if (ex) {
    const c = changeOfItem(budget.fy);
    const want = `前年度から${c.amount}${wide && c.rate ? `（${c.rate}）` : ''}`;
    check(where, 'ホーム：総額の前年度からの増減は、正確な金額から', chg.startsWith(want), { chg, want });
  } else check(where, 'ホーム：正確な金額がなければ、増減を出さない', !chg.includes('前年度から'), chg);
  // 集めた日時は、ほかの画面と同じ形で、古さつき（docs/dates.md）。動きと補助金で日時がちがえば、最初の画面では動きだけを言う
  const got = flat(await text('#v-home .hm-got'));
  const both = agoAt(data.updates.generatedAt, today) === agoAt(data.jgrants.generatedAt, today);
  check(where, '更新の日時は日本時間（1週間より前に集めたものなら、「集めました」と言わない）', got === flat(`動き${both ? 'と補助金' : ''}は、${agoAt(data.updates.generatedAt, today)}${staleAt(data.updates.generatedAt, today) ? 'のものです' : 'に集めました'}。`), got);
  // 新しい動き
  const news = wantedNews(data, visible, today);
  const first = wide ? 5 : 4;
  const readNews = () =>
    page.locator('#v-home .hm-news .f2-turn ol > li').evaluateAll(ls =>
      ls.map(li => {
        const a = li.querySelector('a.brief-item');
        const c = a.cloneNode(true);
        for (const x of c.querySelectorAll('.up-ai')) x.remove();
        return { href: a.getAttribute('href'), t: c.textContent, ai: a.querySelectorAll('.up-ai').length };
      })
    );
  const wantRows = news.map(r => ({ href: `#updates/${encodeURIComponent(r.u.id)}`, t: r.text, ai: r.ai ? 1 : 0 }));
  const n0 = news.length <= first + 1 ? news.length : first;
  const rows0 = await readNews();
  check(where, '新しい動き：動きのまとめ（briefing.json）の3件までと、人が書いた動き、大事な動きから、新しい順に', rows0.length === n0 && same(rows0.map(r => r.href), wantRows.slice(0, n0).map(r => r.href)), { got: rows0, want: wantRows.slice(0, n0) });
  const moreNews = page.locator('#v-home .hm-news-b button', { hasText: /ほかの\d+件を見る/ });
  if (news.length > n0) {
    const said = flat(await moreNews.innerText());
    check(where, '新しい動き：「ほかのN件を見る」のNは、まだ出していない数', said === `ほかの${news.length - n0}件を見る`, said);
    await moreNews.click();
    await page.waitForFunction(n => document.querySelectorAll('#v-home .hm-news .f2-turn ol > li').length === n, news.length, { timeout: 8000 }).catch(() => undefined);
    const at = await page.evaluate(() => [...document.querySelectorAll('#v-home .hm-news .f2-turn ol > li')].findIndex(li => li.contains(document.activeElement)));
    check(where, '新しい動き：押すと、その数だけ増え、フォーカスは増えた1件めへ', (await readNews()).length === news.length && at === n0 && (await moreNews.count()) === 0, { n: (await readNews()).length, at });
  }
  const rows = await readNews();
  check(where, '新しい動き：名前は、まとめの文か動きの題。開くと、その動きへ', same(rows.map(r => [r.href, flat(r.t)]), wantRows.map(r => [r.href, flat(r.t)])), rows.filter((r, i) => !wantRows[i] || flat(r.t) !== flat(wantRows[i].t)).slice(0, 3));
  // 「AI要約」の札は、AIが書いた行ごとに（題のすぐあと）。人が書いた行と、公式の題のままの行には付けない
  check(where, '「AI要約」の札は、AIが書いた行にだけ', same(rows.map(r => r.ai), wantRows.map(r => r.ai)) && (await count('.brief-foot .up-ai')) === 0, rows.map(r => r.ai));
  const said = flat(await text('#v-home .hm-news .hm-hd-p'));
  check(where, '新しい動き：載せている数と、えらんだ数を言う', !news.length || said.includes(`載せている${ja(visible.length)}件から、${news.length}件をえらびました。`), said);
  // 見出しは日を言わない（きょうのものでないまとめを「きょうの動き」とは呼ばない）
  check(where, 'ホーム：動きのまとめの見出しは、きょうとは言わない（いつの動きかは、行ごとの日付で）', (await text('#homeBriefH')) === '新しい動き', await text('#homeBriefH'));
  // はじめての人は、何もウォッチしていない（あらかじめ置いたものはない）
  const pond = page.locator('#v-home .hm-pond');
  // 見出しの名前は題だけ（読み上げソフトの見出しの一覧に、補いの一言や「すべて見る」が混ざらない）。補いの一言とリンクは見出しの横に
  const homeH2 = await page.locator('#v-home').getByRole('heading', { level: 2 }).evaluateAll(hs => hs.map(h => ({ id: h.id, text: h.textContent.trim(), inner: h.querySelectorAll('a, button, p').length })));
  const h2Of = id => homeH2.find(h => h.id === id) || {};
  check(
    where,
    'ホーム：見出しの名前は題だけ（補いの一言・リンクは見出しの横に）',
    h2Of('homeWatchH').text === 'ウォッチ中の動き' &&
      h2Of('homeAgendaH').text === '締切と予定' &&
      homeH2.every(h => h.inner === 0) &&
      (await page.locator('#v-home').getByRole('heading', { level: 2, name: 'ウォッチ中の動き', exact: true }).count()) === 1 &&
      (await page.locator('#v-home').getByRole('heading', { level: 2, name: '締切と予定', exact: true }).count()) === 1 &&
      flat(await pond.locator('.hm-p').innerText()).length > 0,
    homeH2
  );
  check(where, 'ホーム：はじめての人には、ウォッチの始め方を出す（変化の数や行は出さない）', (await count('#homeWatchRows li')) === 0 && flat(await pond.locator('.hm-p').innerText()).startsWith('気になる法案や補助金をウォッチに入れておくと、') && same(await pond.locator('a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.textContent])), [['#watch', 'ウォッチを始める']]) && (await v.headerCount()) === 0, await pond.innerText());
  check(where, 'ホーム：追っている分野は、まだない（えらび方を言う）', (await count('#v-home .home-follow li')) === 0 && (await page.locator('#v-home .home-follow > button').innerText()) === '分野をえらぶ', undefined);
  // 締切と予定：近い順。残りの日数を大きく（日付の決まっていないものは、データのことばのまま）
  const ag = await readAgenda(page);
  const lefts = ag.map(r => leftOf(r.when));
  const lastDated = lefts.reduce((a, d, i) => (d != null ? i : a), -1);
  check(where, '締切と予定は、日付のあるもの5件と、日程の決まっていない節目1件まで', ag.length >= 1 && ag.length <= 6, ag.map(r => r.when));
  check(where, '締切と予定：残りの日数（きょう・あした・あとN日）か、日付や時期のことば', ag.every((r, i) => (lefts[i] != null ? lefts[i] < 100 : r.when.length > 1)) && ag.every(r => !/^(目安|未定)$/.test(r.when)), ag.map(r => r.when));
  const dayNums = lefts.filter(d => d != null);
  check(where, '締切と予定：近い順', dayNums.every((d, i) => i === 0 || d >= dayNums[i - 1]), dayNums);
  check(where, '締切と予定：日数の下に、その日付（日数と合う）', ag.slice(0, lastDated + 1).every((r, i) => lefts[i] == null || r.at.includes(forms.dayText(addDays(today, lefts[i]), today))), ag.map(r => r.at));
  // 出さなかった締切：数と、見られる所（画面の名前は「」の中。どれも意見募集なら、絞った一覧へ）。そのほかの行は、その制度・案件へ
  const more = await page.locator('#homeAgenda .k-after a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.textContent]));
  check(where, '締切と予定：出さなかったものは、数と、見られる所を言う', more.every(([href, t]) => (/^#updates(\/q=.+)?$/.test(href) ? /^「政策の動き」にある、(意見募集の|ほかの)締切[1-9]\d*件$/ : /^.+（.+）$/).test(t) && (t.includes('意見募集の') ? href === CALLS_AT : /^#(updates$|find\/|watch\/)/.test(href))), more);
  const band = new Set(listedGrants(data, today).map(g => g.title).map(flat));
  check(where, '締切と予定：上の補助金の帯に出ているものを、くり返さない', ag.every(r => !band.has(r.t)), ag.map(r => r.t));
  // 事業と支出先の数（収集の記録の held から）と、受付中の補助金の数
  const held = heldOf(data.datasets);
  if (held && held.projects != null) {
    const want = [held.projects, held.payees].filter(n => n != null).map(ja);
    await page.waitForFunction(w => (document.querySelector('#v-home .hm-pj') || {}).textContent?.includes(w), want[0], { timeout: 8000 }).catch(() => undefined);
    const nums = await page.locator('#v-home .hm-pj .n').allInnerTexts();
    check(where, 'ホーム：事業の数と支出先（法人）の数は、収集の記録の取り込んだ数', same(nums, want), { nums, want });
  } else skip(where, 'ホーム：事業の数と支出先（法人）の数は、収集の記録の取り込んだ数', '収集の記録（datasets.json）に、事業の取り込んだ数が無い');
  // 受付中の補助金は「制度をさがす」の一覧と同じ数え方：新しく申し込む公募で、締切を過ぎていないもの（受付前も入る）。
  // 採択のあとの手続き・練習用の窓口（procedure）は数えない（AIのサーバーの jgrantIsCall・jgrantNotClosed と同じ）
  const openGrants = listedGrants(data, today);
  const closing = openGrants.filter(g => g.end && daysUntil(today, g.end) <= 14).length;
  const notYet = openGrants.filter(g => g.start && g.start > today).length;
  const gSay = flat(await page.locator('#v-home .hm-due .hm-hd-p').innerText());
  check(where, 'ホーム：受付中の補助金の数（採択のあとの手続きは数えない）と、2週間以内に締切の数', flat(await text('#homeGrantsH')) === `受付中の補助金は${ja(openGrants.length)}件。` && (closing ? gSay.includes(`${closing}件は、2週間以内に締切です。`) : !gSay.includes('2週間以内')), { h: await text('#homeGrantsH'), gSay, closing });
  check(where, 'ホーム：受付前のものがあれば、そう言う', notYet ? gSay.includes(`受付が始まる前のものが、${notYet}件入っています。`) : !gSay.includes('受付が始まる前'), gSay);
  // 使える制度：数は、確かめた制度の数と、いま並べている数
  const prg = flat(await page.locator('#v-home .hm-prg .hm-hd-p').innerText());
  const items = await page.locator('#v-home .hm-prg .hm-pl li h4 a').evaluateAll(as => as.map(a => decodeURIComponent(a.getAttribute('href').replace('#find/', ''))));
  check(where, '使える制度：確かめた制度の数と、えらんだ数を言い、並ぶ制度の数と同じ', prg.includes(`確かめた${data.programs.length}の制度から、${items.length}件をえらびました。`), { prg, n: items.length });
  const notOpen = items.map(id => data.programs.find(p => p.id === id)).filter(p => !p || p.status === 'closed' || (p.deadline && p.deadline < today));
  check(where, '使える制度：受付が終わった制度は並べない。同じ制度を2回出さない', notOpen.length === 0 && new Set(items).size === items.length, notOpen);
  // データの新しさ：収集の記録ごとに、最後に取れた日時と情報源の数（大きなデータの記録は、あとから読む）
  await page.waitForFunction(() => !(document.querySelector('.home-fresh') || {}).textContent?.includes('読み込んでいます'), null, { timeout: 8000 }).catch(() => undefined);
  const fresh = flat(await text('.home-fresh'));
  for (const [label, rec] of [['政策の動き・補助金', data.run], ['事業と、国のデータの目録', data.datasets]]) {
    if (!rec) continue;
    const at = groupAt(rec.sources, today);
    const ng = rec.sources.filter(s => !s.ok).length;
    check(where, `ホーム：データの新しさ（${label}：日本時間・何日前・情報源の数）`, fresh.includes(flat(`${label}${at} ・ ${rec.sources.length}の情報源${ng ? `（${ng}つは集められませんでした）` : ''}`)), fresh);
  }
  check(where, 'ホーム：データの新しさに、ファイルの名前や英語の略語を出さない', !JARGON.test(fresh), fresh);
  // 出典：川は財務省の資料、事業と支出先は行政事業レビュー、補助金はJグランツ
  const srcUrl = id => ((budget.sources || []).find(x => x.id === id) || {}).url;
  const hrefs = sel => page.locator(sel).evaluateAll(as => as.filter(a => a.getClientRects().length).map(a => [a.getAttribute('href'), a.target]));
  const moneySrc = await hrefs('#v-home .fl-cap a, #v-home .hm-cap a');
  const wantMoney = [srcUrl('mof-fy2026')];
  if (ex && ex.src && ex.src !== 'mof-fy2026' && srcUrl(ex.src)) wantMoney.push(srcUrl(ex.src));
  check(where, 'ホーム：国の予算の数の出典（財務省の資料、新しいタブで）', same(moneySrc.map(x => x[0]), wantMoney) && moneySrc.every(x => x[1] === '_blank'), { moneySrc, wantMoney });
  const figSrc = [...(await hrefs('#v-home .hm-pj a[target="_blank"]')), ...(await hrefs('#v-home .hm-due .hm-hd a[target="_blank"]'))].map(x => x[0]);
  check(where, 'ホーム：事業の数と補助金の数の出典', same(figSrc, ['https://rssystem.go.jp', 'https://www.jgrants-portal.go.jp/']), figSrc);
  // 新しいタブで開くリンクは、そのことを読み上げの名前で伝える（お金の流れ・さがす・AIとつなぐと同じことば）
  const homeTabs = page.locator('#main a[target="_blank"]:visible');
  const homeTabNames = await homeTabs.evaluateAll(as => as.map(a => a.getAttribute('aria-label') || a.textContent.trim()));
  check(where, 'ホーム：新しいタブで開くリンクは、どれもそう伝える', homeTabNames.length >= 3 && homeTabNames.every(n => n.includes('（新しいタブで開きます）')), homeTabNames.filter(n => !n.includes('（新しいタブで開きます）')));
  // 新しいタブの印だけが、リンクのことばから離れて次の行に落ちない
  const lone = await page.locator('main svg.ext').evaluateAll(xs =>
    xs.flatMap(x => {
      const a = x.closest('a');
      if (!a || !x.getClientRects().length) return [];
      const r = document.createRange();
      r.setStart(a, 0);
      r.setEndBefore(x);
      const words = [...r.getClientRects()].filter(b => b.width > 0);
      const i = x.getBoundingClientRect();
      return words.length && !words.some(b => b.bottom > i.top && b.top < i.bottom) ? [a.textContent] : [];
    })
  );
  check(where, 'ホーム：新しいタブの印が、ことばから離れて1つだけ次の行に落ちない', lone.length === 0, lone);
  check(where, 'ホーム：集め方と出どころへのリンク', (await count('.home-fresh a[href="#about/about-sources"]')) === 1, undefined);
  check(where, '「試作版」の帯や題名がない', (await count('.sample-note')) === 0 && !(await page.title()).includes('試作') && !(await page.locator('#main').innerText()).includes('試作版'), await page.title());
  check(where, '「サンプル」と書かない', !(await page.locator('#main').innerText()).includes('サンプル') && !(await page.locator('#main').innerText()).includes('見本です'), undefined);
  await noOverflow('home（全部開いて）');
  // ホームの欄 → さがす画面（ことばを持っていく）
  await page.fill('#homeAsk', ' 子育て　支援 ');
  await page.click('.hm-ask button:has-text("ことばでさがす")');
  await page.waitForSelector('section.view[data-view="search"]');
  check(where, 'ホームの欄：「ことばでさがす」で、さがす画面へ、ことばを持っていく', (await hashNow()) === '#search/' + encodeURIComponent('子育て 支援') && (await page.inputValue('#sxQ')) === '子育て 支援', [await hashNow(), await page.inputValue('#sxQ')]);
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
    await page.waitForFunction(() => /\d/.test((document.querySelector('#homeGrantsH') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
    const head = page.locator('#v-home .hm-due .hm-hd');
    await head.scrollIntoViewIfNeeded();
    const said = flat(await head.innerText());
    check(where, 'ホーム：受付前のものの数を言う', said.includes(`受付中の補助金は${ja(listed.length)}件。`) && said.includes(`受付が始まる前のものが、${ja(nSoon)}件入っています。`), { said, listed: listed.length, nSoon });
    // 大きな数と「件。」、文の中の「N件」が、行の終わりで分かれない
    const m = await head.evaluate(el => {
      const lines = xs => new Set(xs.filter(r => r.width > 0).map(r => Math.round(r.bottom / 12))).size;
      const big = el.querySelector('h2 .nb');
      const cut = [];
      const walker = document.createTreeWalker(el.querySelector('.hm-p'), NodeFilter.SHOW_TEXT);
      const chars = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) for (let i = 0; i < n.data.length; i++) chars.push([n, i, n.data[i]]);
      const all = chars.map(c => c[2]).join('');
      for (const hit of all.matchAll(/\d+件/g)) {
        const tops = chars.slice(hit.index, hit.index + hit[0].length).map(([n, i]) => {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          return Math.round(r.getBoundingClientRect().top);
        });
        if (new Set(tops).size > 1) cut.push(hit[0]);
      }
      const b = big.getBoundingClientRect();
      return { big: lines([...big.children].map(x => x.getBoundingClientRect())), right: Math.round(b.right), cut, scroll: document.documentElement.scrollWidth, win: window.innerWidth };
    });
    check(where, '大きな数と「件。」、文の中の「N件」は、途中で折れない', m.big <= 1 && m.cut.length === 0, m);
    check(where, '数の見出しは画面からはみ出さず、ページも横にずれない', m.right <= m.win && m.scroll <= m.win, m);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/** 「締切と予定」の「意見募集の締切N件」：開いた一覧の件数と同じで、並ぶのは、締切のある意見募集だけ（結果の公表は入らない） */
async function agendaLink(R) {
  const { browser, data } = R;
  const where = 'ホームの締切と予定/意見募集の一覧へ';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  await page.goto(BASE + '#home');
  await page.waitForSelector('#homeAgenda .k-row');
  const link = page.locator(`#homeAgenda .k-after a[href="${CALLS_AT}"]`);
  if (!(await link.count())) skip(where, '件数は、開いた一覧の件数と同じ', '出さなかった締切が、意見募集だけではない日');
  else {
    const said = Number(/締切(\d+)件$/.exec(flat(await link.textContent()))[1]);
    await link.click();
    await page.waitForSelector('#v-updates .up-cnt');
    const n = Number((await page.locator('#v-updates .up-cnt').textContent()).replace(/[^\d]/g, ''));
    while (await page.locator('#v-updates .feed-more button').count()) await page.locator('#v-updates .feed-more button').click();
    const ids = await page.locator('#v-updates .feed article.up').evaluateAll(as => as.map(a => a.getAttribute('data-id') || a.id));
    const dated = data.updates.items.filter(u => !u.noise && u.deadline && /意見募集/.test(`${u.title}${u.summary}`)).length;
    check(where, '件数は、開いた一覧の件数と同じ。並ぶのは、締切のある意見募集だけ', said === n && ids.length === n && n === dated, { said, n, rows: ids.length, dated });
  }
  await context.close();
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
    const card = page.locator('#v-home .hm-pj');
    await card.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('#v-home .hm-pj[aria-busy="false"]'), null, { timeout: 8000 }).catch(() => undefined);
    const go = await card.locator('a:has-text("事業と支出先を見る")').getAttribute('href');
    check(where, '事業と支出先の画面へのリンクは、いつも出す', go === '#projects', go);
    if (!reply) {
      const nums = await card.locator('.n').allInnerTexts();
      const held = heldOf(real);
      const want = held ? [held.projects, held.payees].filter(n => n != null).map(n => n.toLocaleString('ja-JP')) : [];
      check(where, '数は、収集の記録の取り込んだ数（事業・支出先）', held != null && JSON.stringify(nums) === JSON.stringify(want), { nums, want });
    } else if (reply.status === 404 || reply.status === 503) {
      // 記録が無い（404）ときも、読めない（503）ときも、見に来た人には同じ「読み込めませんでした」の1行と「もう一度読み込む」
      // （運営の言い方「まだ収集の記録にありません」は出さない。0 とも「—」とも書かない）
      await card.locator('[role="status"]').first().waitFor();
      const said = await card.locator('[role="status"]').first().innerText();
      check(
        where,
        '読めなかったと、どの画面とも同じ1行で伝え、もう一度読み込める（0 とも「—」とも書かない）',
        said.includes('事業の数を読み込めませんでした。') && !said.includes('まだ収集の記録にありません') && (await card.locator('[data-lf="line"]').getAttribute('role')) === 'status' && (await card.locator('.n').count()) === 0,
        await card.innerText()
      );
      fail = false;
      await card.locator('[data-lf="line"] button:has-text("もう一度読み込む")').click();
      await page.waitForFunction(() => /\d/.test((document.querySelector('#v-home .hm-pj .n') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
      check(where, '「もう一度読み込む」で数が出る', (await card.locator('.n').count()) > 0 && (await card.locator('.n').allInnerTexts()).every(t => /^[\d,]+$/.test(t)), await card.locator('.n').allInnerTexts());
    } else if (label === 'held の無い古い記録') {
      const nums = await card.locator('.n').allInnerTexts();
      check(where, '古い記録でも読める（取れた数を事業の数にし、支出先の数は出さない）', JSON.stringify(nums) === JSON.stringify(['4,321']), nums);
    } else {
      await card.locator('[role="status"]').first().waitFor();
      check(where, '記録に数が無いと伝える', (await card.locator('[role="status"]').first().innerText()).includes('事業の数は、収集の記録にありません。') && (await card.locator('.n').count()) === 0, await card.innerText());
    }
    check(where, 'ホームでは、事業と支出先のファイル（数MB）を読み込まない', asked.length === 0, asked);
    check(where, 'ほかの数は、記録が無くても出る', /\d/.test(await page.locator('#homeGrantsH').innerText()), undefined);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/*
 * ---------- ホーム：「新しい動きについてAIに聞く」は、まとめの日の言い方で聞く（何日も前のまとめを「きょう」と呼ばない）。見出しは日を言わない ----------
 * 動きを集めたのが前で、そのあとに法律や予算のおもな動きが入っているときは、まとめの日ではなく、「最近の大きな動き」を聞く（まとめは、そのあとの分を知らない）
 */
async function askBrief(R) {
  const { browser, data, today, NOW_MS } = R;
  const isoAgo = days => new Date(NOW_MS - days * 86400000).toISOString();
  for (const [label, ago, later] of [
    ['8日前のまとめ', 8, false],
    ['きょうのまとめ', 0, false],
    ['8日前のまとめと、きょうの法律', 8, true]
  ]) {
    const where = `ホームのまとめを聞く/${label}`;
    console.log(`\n== ${where} ==`);
    const date = new Date(NOW_MS + 9 * 3600 * 1000 - ago * 86400000).toISOString().slice(0, 10);
    const brief = { ...(data.briefing || { method: 'rules', items: [] }), date };
    const law = data.updates.items.find(u => u.sourceId === 'curated' && u.importance >= 60 && !u.deadline);
    const updates = { ...data.updates, generatedAt: isoAgo(later ? ago : 0), items: data.updates.items.map(u => (later && u === law ? { ...u, date: today } : u)) };
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/briefing.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(brief) });
      if (url.endsWith('/data/updates/latest.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updates) });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    const want = later ? '最近の大きな動き' : ago === 0 ? 'きょうの動き' : `${forms.dayText(date, jst(new Date(NOW_MS).toISOString()).ymd)}の動き`;
    const heading = await page.locator('#homeBriefH').innerText();
    check(where, '見出しは、いつのまとめでも、日を言わない（行ごとに日付がある）', heading === '新しい動き' && (await page.locator('#v-home .hm-news .f2-turn ol > li').count()) > 0, heading);
    await page.click('#v-home .brief-foot button:has-text("新しい動きについてAIに聞く")');
    await page.waitForSelector('.dock .msg.user .bub');
    const asked = (await page.locator('.dock .msg.user .bub').last().innerText()).trim();
    check(where, later ? '「新しい動きについてAIに聞く」の質問は、まとめの日ではなく「最近の大きな動き」' : '「新しい動きについてAIに聞く」の質問は、まとめの日の言い方', asked === `${want}をまとめて教えて` && (ago === 0 || !asked.includes('きょう')), asked);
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
    const eyebrow = flat(await page.locator('#v-home .hm-got').innerText());
    check(where, '年をまたぐ更新日時も、日本時間で出す', eyebrow === flat(`動きと補助金は、${agoAt('2026-12-31T15:30:00.000Z', today)}に集めました。`) && eyebrow.includes('2027年1月1日（金）0:30'), eyebrow);
    const nrows = await page.locator('#v-home .hm-news .f2-turn ol > li').evaluateAll(ls => ls.map(li => ({ t: li.querySelector('a.brief-item').textContent, ai: li.querySelectorAll('.up-ai').length })));
    check(where, '新しい動き：見つからない id は飛ばす（まとめの文は、1つの動きに1回）', nrows.filter(r => flat(r.t).includes('AIがまとめた、きょうの動き。')).length === 1 && !nrows.some(r => r.t.includes('消えた動き')) && new Set(nrows.map(r => r.t)).size === nrows.length, nrows);
    check(where, '新しい動き：AIがまとめた行に「AI要約」（題のすぐあと。まとめの下には出さない）', nrows.every(r => r.ai === (flat(r.t).includes('AIがまとめた') ? 1 : 0)) && (await page.locator('.brief-foot .up-ai').count()) === 0, nrows);
    check(where, '新しい動き：もとにした公式ページは、https のリンクだけを数える', flat(await page.locator('.brief-foot').innerText()).includes('府省などの公式ページ2件をもとにしています。'), await page.locator('.brief-foot').innerText());
    // 締切と予定：過ぎた締切・日付の無い予定は出さず、同じ動き（予定と動きの締切）は1行に
    const agRows = await readAgenda(page);
    const agT = agRows.map(r => r.t);
    // 同じ日に、実データの制度の期限（次に動く期限）が重なることがある。きょうのものが先頭にまとまり、その中にあればよい
    const todayAt = agRows.findIndex(r => r.t === 'きょうが締切の補助金');
    check(where, '締切と予定：きょうが締切のものは「きょう」で先頭に', todayAt >= 0 && agRows[todayAt].when === 'きょう' && agRows[todayAt].href === '#updates/' + encodeURIComponent('syn:today') && agRows.slice(0, todayAt + 1).every(r => r.when === 'きょう'), agRows.slice(0, todayAt + 1));
    const calRow = agRows.filter(r => r.t === 'whenのない予定');
    check(where, '締切と予定：同じ動きは重ねず、when が無ければ日付から作る（予定は「まで」と言わない）', calRow.length === 1 && calRow[0].when === 'あと3日' && calRow[0].at.includes(forms.dayText(day(3), today)) && !calRow[0].at.includes('まで') && !agT.includes('給付金の請求期限を延ばす法案'), calRow);
    // Jグランツの補助金は、すぐ上の帯が、地域のものも全部を出す：締切と予定では、くり返さない
    const due = flat(await page.locator('#v-home .hm-due').innerText());
    check(where, 'Jグランツの補助金は、受付中の補助金の節にだけ（地域のものも。締切と予定ではくり返さない）', due.includes('受付中の補助金は4件。') && due.includes('地域がたくさんある補助金') && !agT.some(t => t.includes('上限が億円の補助金') || t.includes('地域がたくさんある補助金')), { due: due.slice(0, 300), agT });
    check(where, '締切と予定：過ぎた締切と、日付の無い予定は出さない', !agT.some(t => t.includes('締切を過ぎた補助金') || t.includes('受付が終わった補助金') || t === '日付のない予定') && !due.includes('受付が終わった補助金'), agT);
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
    await tour('home', '#homeWatchRows li');
    // ホーム：ウォッチ中の動き（前回からの変化、無ければこれからの締切と節目）。AIの題が入る行に札
    await go('home');
    const upRows = await tagRows('#homeWatchRows li');
    check(
      where,
      'ホーム：ウォッチ中の動きの行に、AIの題が入るなら「AI要約」（人の題の行には付けない）',
      upRows.some(r => (r.t + r.s).includes(AI_T) && r.ai) && upRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
      upRows
    );
    check(where, 'ホーム：ウォッチ中の動きの行の札は、AIが書いた題のすぐあと（1行目でも2行目でも。サイトが書いた文の横ではない）', afterTitle(upRows), upRows);
    // ホーム：新しい動きの行（動きのまとめの2件が、いちばん新しいので先頭に並ぶ）
    // AIの札は、題のすぐあと。公募・意見募集は、政策の動きの行と同じ状態のことばと、締切の日付
    const brows = await page.locator('#v-home .hm-news .f2-turn ol > li').evaluateAll(ls =>
      ls.map(li => {
        const a = li.querySelector('a.brief-item');
        const plain = a.cloneNode(true);
        for (const x of plain.querySelectorAll('.up-ai')) x.remove();
        const st = li.querySelector('.hm-meta .up-st, .hm-meta .sg-w, .hm-meta .st');
        return { t: plain.textContent, m: li.textContent, ai: !!li.querySelector('.up-ai'), after: !!a.querySelector('.up-ai') && a.textContent.trim().endsWith(a.querySelector('.up-ai').textContent.trim()), st: st ? st.textContent : '' };
      })
    );
    const bAi = brows.find(b => b.t === AI_T);
    const bClosed = brows.find(b => b.t === CLOSED_T);
    check(
      where,
      'ホーム：新しい動きの行に、AIの札（題のすぐあと）と、きょうの状態のことばと日付',
      !!bAi &&
        !!bClosed &&
        bAi.ai &&
        bAi.after &&
        bAi.st.includes('意見募集中') &&
        flat(bAi.m).includes(flat(`締切 ${dl(dayAt(3))}・あと3日`)) &&
        !bClosed.ai &&
        bClosed.st.includes('公募は終了') &&
        flat(bClosed.m).includes(flat(`${dl(dayAt(-3))}で締め切られました`)) &&
        (await page.locator('#v-home .brief-foot .up-ai').count()) === 0,
      { bAi, bClosed }
    );
    await seenBack();
    await go('home');
    const chRows = await tagRows('#homeWatchRows li');
    check(where, 'ホーム：ウォッチ中の変化の行も、AIの題が入るなら「AI要約」', chRows.some(r => r.t.includes(AI_T) && r.ai) && chRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))), chRows);
    check(where, 'ホーム：ウォッチ中の変化の行の札は、AIが書いた題のすぐあと', afterTitle(chRows), chRows);
    // 「確認ずみにする」のあとは、これからの締切と節目の行（締切の行の題、追っている案件の題）
    await go('watch');
    await page.click('#v-watch .k-band-b button:has-text("確認ずみにする")');
    await go('home');
    const nextRows = await tagRows('#homeWatchRows li');
    check(
      where,
      'ホーム：これからの締切と節目の行も、AIの題が入るなら「AI要約」（締切の行と、次の節目の行）',
      nextRows.some(r => r.t === AI_T && r.ai) && nextRows.some(r => r.s.includes(AI_T) && r.ai) && nextRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
      nextRows
    );
    check(where, 'ホーム：これからの締切と節目の行の札は、AIが書いた題のすぐあと（時期のことばの横ではない）', afterTitle(nextRows), nextRows);
    await vanish();
    await go('home');
    const goneRows = await tagRows('#homeWatchRows li');
    check(
      where,
      'ホーム（データから消えた）：控えの題の締切の行にも、題のすぐあとに「AI要約」',
      goneRows.some(r => r.t === AI_T && r.ai) && goneRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))) && afterTitle(goneRows),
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
  await page.waitForSelector('#homeAgenda .k-row');
  // 札は名前（h3）にも2行目（.k-sub）にも入りうる。札ごとに、その行の始めから札までの文
  const arows = await page.locator('#homeAgenda .k-row').evaluateAll(rs =>
    rs.map(r => {
      const plain = r.querySelector('h3').cloneNode(true);
      for (const x of plain.querySelectorAll('.up-ai')) x.remove();
      return {
        t: plain.textContent,
        ai: !!r.querySelector('.up-ai'),
        m: r.textContent,
        before: [...r.querySelectorAll('.up-ai')].map(tag => {
          const g = document.createRange();
          g.setStart(tag.closest('h3, .k-sub') || r, 0);
          g.setEndBefore(tag);
          return g.toString();
        })
      };
    })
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
    const agenda = () => readAgenda(page);
    // 新しい動きの行の、状態と日付（読んだ文字の改行と空白を除いて比べる）
    const briefM = async () => (await page.locator('#v-home .hm-news .f2-turn ol > li').allTextContents()).map(flat);
    // データの新しさ（収集の記録は、最初の画面のあとに届くことがある）
    const freshText = async () => {
      await page.waitForFunction(() => /情報源/.test((document.querySelector('.home-fresh') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
      return page.locator('.home-fresh').innerText();
    };
    // ホーム（0時の前）
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    await page.waitForSelector('#v-home .hm-news .f2-turn li');
    await page.waitForSelector('#homeAgenda .k-row');
    const ag0 = await agenda();
    const b0 = await briefM();
    const f0 = flat(await freshText());
    check(
      where,
      'ホーム（23時59分）：きょうが締切は「きょう」、あすが締切は「あした」。新しい動きの行は「意見募集中」と「締切 …・きょうまで」',
      ag0.some(r => r.t.startsWith('日付テスト：きょうが締切') && r.when === 'きょう') &&
        ag0.some(r => r.t.startsWith('日付テスト：あすが締切') && r.when === 'あした') &&
        b0.some(m => m.includes('意見募集中') && m.includes(flat(`締切${dl0(D)}・きょうまで`))),
      { ag0: ag0.slice(0, 4), b0 }
    );
    check(where, 'ホーム（23時59分）：データの新しさは、その日から数える', freshWant(D).every(l => f0.includes(flat(l))), { f0, want: freshWant(D) });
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
    await page.waitForSelector('#homeAgenda .k-row');
    const ag1 = await agenda();
    const b1 = await briefM();
    const f1 = flat(await freshText());
    check(
      where,
      'ホーム（0時を過ぎて）：締め切られたものは締切と予定から消え、あすが締切だったものは「きょう」。新しい動きの行は「…は終了」と締め切られた日',
      !ag1.some(r => r.t.startsWith('日付テスト：きょうが締切')) &&
        ag1.some(r => r.t.startsWith('日付テスト：あすが締切') && r.when === 'きょう') &&
        b1.some(m => m.includes('意見募集は終了') && m.includes(flat(`${dl(D)}で締め切られました`))) &&
        b1.some(m => m.includes('公募中') && m.includes(flat(`締切${dl(D1)}・きょうまで`))),
      { ag1: ag1.slice(0, 4), b1 }
    );
    check(where, 'ホーム（0時を過ぎて）：データの新しさも、新しい日から数える', freshWant(D1).every(l => f1.includes(flat(l))), { f1, want: freshWant(D1) });
    await done();
  }
}

/** 審議が止まった法案をウォッチしても（checks/shared/stages.cjs）、ホームの「これからの節目と締切」に「次は…」を出さない */
async function stopped(R) {
  const { NOW_MS, data, today } = R;
  const { stopped } = stageFacts(R);
  // 数えはじめたのは、集めたあと：動きが無いとは言わず、いつ集めた情報までかを言う（watch.unread と同じ）
  const news = forms.unread(newestAt(data), today);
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
    await page.waitForFunction(() => /これからの締切や節目は、いまはありません/.test((document.querySelector('.hm-pond') || {}).textContent || '') || document.querySelector('#homeWatchRows li'), undefined, { timeout: 15000 }).catch(() => undefined);
    const rows = (await page.locator('#homeWatchRows li').allTextContents()).map(flat);
    const said = flat(await page.locator('#v-home .hm-pond .hm-p').innerText().catch(() => ''));
    check(where, 'ウォッチした止まった法案は、ホームに「次は…」の行を出さない（これからの節目は無い、と言う）', said === `${news.answer}${news.body}これからの締切や節目は、いまはありません。` && !rows.some(r => /次は/.test(r) || r.includes(flat(stopped.title))), { rows, said });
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
  await page.waitForSelector('#homeAgenda .file-note[data-state="failed"]', { timeout: 5000 }).catch(() => undefined);
  const agenda = await page.locator('#homeAgenda').innerText();
  const brief = await page.locator('.hm-news .file-note').innerText().catch(() => '');
  const grants = await page.locator('#v-home .hm-due').innerText();
  check(where, 'ホーム：締切と予定が読めなければ、そう書き（「ありません」とは言わない）、読み直せる', /締切と予定(・[^。]+)?を読み込めませんでした。/.test(flat(agenda)) && !agenda.includes('いまのところありません') && (await page.locator('#homeAgenda .file-note button:has-text("もう一度読み込む")').count()) === 1 && !JARGON.test(agenda), agenda);
  check(where, 'ホーム：新しい動きのまとめが読めなければ、そう書いて読み直せる（代わりに出す動きの下に）', flat(brief).includes('新しい動きを読み込めませんでした。') && brief.includes('もう一度読み込む'), brief);
  check(where, 'ホーム：補助金の節も、読めなかったと書く（0 とも「—」とも、「ありません」とも書かない）', grants.includes('読み込めませんでした') && !/—|(^|\D)0件|ありません/.test(grants), grants);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'late-home-failed-1440-light.png'), fullPage: true });
  fail = false;
  await page.locator('#homeAgenda .file-note button').click();
  await page.waitForFunction(() => !document.querySelector('#homeAgenda .file-note'), null, { timeout: 8000 }).catch(() => undefined);
  check(where, '「もう一度読み込む」で、そのファイルだけを読み直して入れる（フォーカスは、その節に残る）', (await page.locator('#homeAgenda .file-note').count()) === 0 && (await page.locator('#homeAgenda .k-row').count()) > 0 && (await page.evaluate(() => !!(document.activeElement && document.activeElement.closest('#homeAgenda')))), await page.locator('#homeAgenda').innerText());
  check(where, '読み直した補助金は、上の補助金の節にも入る', /\d/.test(await page.locator('#homeGrantsH').innerText()), await page.locator('#homeGrantsH').innerText());
  await page.locator('.hm-news .file-note button').click();
  await page.waitForFunction(() => !document.querySelector('.hm-news .file-note'), null, { timeout: 8000 }).catch(() => undefined);
  check(where, '動きのまとめも、読み直して入る', (await page.locator('.hm-news .file-note').count()) === 0 && (await page.locator('.hm-news .brief-item').count()) > 0, undefined);
  await context.close();
}

/** おくれて届いたファイルで、読んでいる所が動かない（checks/shared/late.cjs）：ホーム */
async function hold(R) {
  await holdReading(R, [
    // ホームの聞く欄を押してから、下のほうの「使える制度」まで読み進める（4つともおくれる。補助金・締切・池・法案の節が、上で入れかわる）
    { name: '聞く欄を押してから読み進める', late: 'all', sel: '#homeProgramsH', off: 200, prepare: async page => page.locator('#homeAsk').click() },
    // 下のタブ（狭い画面）か上の名前の「ホーム」を押してから、下のほうまで読み進める
    { name: '「ホーム」を押してから読み進める', late: 'all', sel: '#homeProgramsH', off: 200, prepare: async page => page.locator('.tabbar a[href="#home"]:visible, .hdr a[href="#home"]:visible').first().click() }
  ]);
  await holdStill(R, 'home', [
    // ホイールで法案の節まで読み進める（上の補助金・締切と予定・池に入るファイルがおくれる）
    { name: 'ホームで、法案の節を読んでいる（ホイールで来た）', late: /\/data\/calendar\.json|\/data\/programs\/jgrants\.json/, sizes: SIZES, sel: '#homeBillsH', prepare: async page => {
      const r = await page.locator('#homeBillsH').evaluate(el => {
        const b = el.getBoundingClientRect();
        return { x: b.left + b.width / 2, top: b.top };
      });
      await page.mouse.move(Math.round(r.x), 400);
      await page.mouse.wheel(0, Math.max(0, r.top - 120));
      await page.waitForTimeout(400);
    } },
    // キーボードやスクロールバーで来た（ポインターを使っていない）
    { name: 'ホームで、法案の節を読んでいる（ポインターなし）', late: /\/data\/calendar\.json|\/data\/programs\/jgrants\.json/, sizes: [SIZES[0]], sel: '#homeBillsH', prepare: async page => {
      await page.locator('#homeBillsH').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
      await page.waitForTimeout(400);
    } },
    // 新しい動きだけがおくれる：上の節を読んでいる人の所は動かない
    { name: 'ホームで、締切と予定を読んでいる（下の、新しい動きがおくれる）', late: /\/data\/briefing\.json/, sizes: [SIZES[0]], sel: '#homeAgendaH', prepare: async page => {
      await page.locator('#homeAgendaH').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
      await page.waitForTimeout(400);
    } }
  ]);
}

/*
 * ---------- ホーム：使いみちを押すと、その内訳が同じ画面に開く。内訳・3つの数・10年は、えらんだ使いみちのもの。
 * えらんだことは、ほかの画面へ行って戻っても残る ----------
 */
async function walkUses(v) {
  const { where, data, go, noOverflow, size } = v;
  const wide = size.width >= COL.side;
  const page = await v.open();
  await go('home');
  const { budget } = data;
  const uses = shown(budget.use);
  const total = totalOku(budget);
  const press = async u => {
    const b = page.locator(`#hu-${u.id}`);
    await b.scrollIntoViewIfNeeded();
    await b.click();
    await page.waitForSelector(`#hu-${u.id}[aria-pressed="true"]`);
  };
  const bad = { parts: [], head: [], facts: [], years: [], pressed: [], link: [] };
  for (const u of uses) {
    await press(u);
    const got = await readUse(page);
    const parts = shown((u.drill && u.drill.items) || []);
    const wantParts = parts.map(p => ({ name: flat(p.name), amt: officialText(okuOfItem(p)) }));
    // 1つにしか分かれない使いみちは、細い画面では、金額をくり返さない（すぐ上に出ている）
    const partsOk = same(got.parts, wantParts) || (!wide && parts.length <= 1 && got.parts.every((p, i) => p.name === (wantParts[i] || {}).name));
    if (!partsOk) bad.parts.push({ u: u.id, got: got.parts, wantParts });
    if (got.head !== flat(headOf(u, parts)) && wide) bad.head.push({ u: u.id, got: got.head, want: headOf(u, parts) });
    const river = await readRiver(page);
    const pressed = river.use.filter(x => x.on === 'true').map(x => x.id);
    const red = river.bundles.slice(-uses.length).map(b => b.on);
    if (!same(pressed, [`hu-${u.id}`]) || river.use.some(x => x.on !== 'true' && x.on !== 'false') || !same(red, uses.map(x => x === u))) bad.pressed.push({ u: u.id, pressed, red });
    if (!got.links.some(l => l.href === `#flow/${u.id}` && l.text.includes(flat(u.name))) || got.links.some(l => uses.some(x => x !== u && l.href === `#flow/${x.id}`))) bad.link.push({ u: u.id, got: got.links });
    if (wide) {
      // 国の予算1万円のうち・国民1人あたり・前年度から。どれも、この使いみちの公表の金額から
      const oku = okuOfItem(u);
      const man = (oku / total) * 1e4;
      const share = (oku / total) * 100;
      const per = (oku * 1e8) / budget.fy.pop / 1e4;
      const c = changeOfItem(u);
      const wantFacts = [
        { has: '1万円', dd: `${man >= 10 ? ja(Math.round(man)) : Math.round(man * 10) / 10}円（全体の${share < 0.5 ? '1%未満' : `${Math.round(share)}%`}）` },
        { has: '国民1人あたり', dd: per >= 1 ? `約${(Math.round(per * 10) / 10).toFixed(1)}万円` : `約${ja(Math.round(per * 100) * 100)}円` },
        ...(c ? [{ has: '前年度から', dd: `${c.amount}${c.rate ? `（${c.rate}）` : ''}` }] : [])
      ];
      if (got.facts.length !== wantFacts.length || !wantFacts.every((w, i) => flat(got.facts[i].dt + got.facts[i].dd).includes(w.has) && got.facts[i].dd === flat(w.dd))) bad.facts.push({ u: u.id, got: got.facts, wantFacts });
      const n = Math.min(u.trend.length, budget.fy.years.length);
      const wantYears = u.trend.slice(-n).map((t, i) => ({ y: forms.fyLabel(budget.fy.years.slice(-n)[i]), t: `${t.toFixed(1)}兆円` }));
      const yr = got.years;
      if (!yr || !yr.head.startsWith(flat(u.name)) || yr.rows.length !== n || !wantYears.every((w, i) => yr.rows[i].includes(flat(w.y)) && yr.rows[i].includes(flat(u.name)) && yr.rows[i].endsWith(w.t))) bad.years.push({ u: u.id, yr, wantYears });
    }
  }
  check(where, `使いみち${uses.length}つ：押すと、内訳の名前と金額が、その使いみちのもの（公表の金額から）`, bad.parts.length === 0, bad.parts.slice(0, 2));
  if (wide) check(where, '使いみち：内訳の見出しは、その名前と金額と、いくつに分かれるか', bad.head.length === 0, bad.head.slice(0, 2));
  check(where, '使いみち：押したものだけが「押した」と伝わり（aria-pressed）、朱い束もそれだけ', bad.pressed.length === 0, bad.pressed.slice(0, 2));
  check(where, '使いみち：くわしく見るリンクは、その使いみちへ', bad.link.length === 0, bad.link.slice(0, 2));
  if (wide) {
    check(where, '使いみち：1万円のうち・国民1人あたり・前年度からの3つの数は、その使いみちのもの', bad.facts.length === 0, bad.facts.slice(0, 2));
    check(where, '使いみち：10年の数は、その使いみちのもの（年度の名前といっしょに読める）', bad.years.length === 0, bad.years.slice(0, 2));
  }
  // ほかの画面へ行って戻っても、キーボードで選んでも
  const keep = uses[uses.length - 2];
  await page.locator(`#hu-${keep.id}`).focus();
  await page.keyboard.press('Enter');
  const byKey = await page.waitForSelector(`#hu-${keep.id}[aria-pressed="true"]`, { timeout: 5000 }).then(() => true, () => false);
  check(where, '使いみち：キーボードでも選べ、フォーカスはそのボタンに残る', byKey && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === `hu-${keep.id}`, keep.id);
  await go('watch');
  await page.goBack();
  await page.waitForSelector('section.view[data-view="home"] .fl-use');
  const back = (await readRiver(page)).use.filter(x => x.on === 'true').map(x => x.id);
  check(where, '使いみち：ほかの画面へ行って「戻る」と、えらんだものがそのまま', same(back, [`hu-${keep.id}`]), back);
  await go('about');
  await go('home');
  const again = (await readRiver(page)).use.filter(x => x.on === 'true').map(x => x.id);
  check(where, '使いみち：ほかの画面から「ホーム」へ来ても、えらんだものがそのまま', same(again, [`hu-${keep.id}`]), again);
  await noOverflow('home（使いみちをえらんで）');
}

/*
 * ---------- ホーム：受付中の補助金。線と数は、締切の日ごとの件数で、足すと全部になる。赤い線は2週間以内に締切のもの。
 * 「ほかN件を見る」は、ちょうどその数を足す ----------
 */
async function walkGrants(v) {
  const { where, data, today, go, count, hashNow, noOverflow, size } = v;
  const wide = size.width >= COL.rows;
  const page = await v.open();
  await go('home');
  const listed = listedGrants(data, today);
  if (!listed.length) {
    skip(where, 'ホーム：受付中の補助金の図と列', 'データの日に、受付中の補助金が無い');
    return;
  }
  const soon = listed.filter(g => g.end && daysUntil(today, g.end) <= 14);
  const perDay = new Map();
  for (const g of listed) if (g.end) perDay.set(g.end, (perDay.get(g.end) || 0) + 1);
  await page.locator('#homeGrantsH').scrollIntoViewIfNeeded();
  const pic = await page.evaluate(w => {
    const vis = e => e.getClientRects().length > 0;
    const num = e => Number(e.textContent.replace(/\D/g, ''));
    const svg = [...document.querySelectorAll('#v-home .hm-due .f2-box > svg')].find(vis);
    const strokes = els => [...els].reduce((n, p) => n + (p.getAttribute('d').match(/M/g) || []).length, 0);
    const marks = [...document.querySelectorAll('#v-home .hm-due .f2-marks')].find(vis);
    return {
      w,
      all: svg ? strokes(svg.querySelectorAll('path')) : null,
      hot: svg ? strokes(svg.querySelectorAll('.f2-hot path')) : null,
      // 日付は、幅の段ごとに書き方が1つ（見えている b）。box は、札どうしの重なりを見るため
      drops: marks
        ? [...marks.querySelectorAll('.f2-drop')].filter(vis).map(e => {
            const bs = [...e.querySelectorAll('b')].filter(vis);
            const r = e.getBoundingClientRect();
            return { n: num(e.querySelector('.n')), d: bs.map(b => b.textContent.trim()).join('/'), l: Math.round(r.left), r: Math.round(r.right) };
          })
        : [],
      far: marks && marks.querySelector('.f2-far') ? num(marks.querySelector('.f2-far .n')) : 0,
      later: [...document.querySelectorAll('#v-home .hm-due ul.sr[aria-label="先の締切と件数"] li')].map(e => e.textContent),
      cols: [...document.querySelectorAll('#v-home .hm-due .f2-col')].map(c => ({ n: num(c.querySelector('h3 .n')), dates: [...c.querySelectorAll('.f2-date')].map(e => e.textContent.replace(/\s+/g, '')), vis: vis(c) })),
      // 線の数え方を言う文（集めたのが前なら、その前に、いつまでに集めたかの文がある）
      say: [...document.querySelectorAll('#v-home .hm-due .hm-p')].map(e => e.textContent.replace(/\s+/g, '')).find(t => t.startsWith('線1本')) || ''
    };
  }, wide);
  const per = (pic.say.match(/^線1本は(\d+)件/) || [])[1];
  if (pic.all != null && !per) check(where, 'ホーム：補助金の線は、受付中の補助金1件に1本（赤い線は、2週間以内に締切のもの）', pic.say.startsWith('線1本が1件です。') && pic.all === listed.length && pic.hot === soon.length, { ...pic, listed: listed.length, soon: soon.length, cols: undefined });
  else if (pic.all != null) check(where, 'ホーム：補助金の線は、言ったとおりの件数に1本', Math.abs(pic.all - listed.length / Number(per)) <= perDay.size + 1, pic);
  const nearSum = pic.cols.reduce((n, c) => n + c.n, 0);
  check(where, 'ホーム：近い締切の列の数を足すと、2週間以内に締切の数（赤い線の数）', nearSum === soon.length, { cols: pic.cols, soon: soon.length });
  const nearDates = [...new Set(soon.map(g => g.end))].sort().map(d => forms.dayText(d, today));
  const heads = pic.cols.map(c => c.dates.join('')).join('');
  check(where, 'ホーム：近い締切の列の日付は、締切のあるその日', nearDates.length === 0 || (heads.includes(flat(nearDates[0]).replace(/\d+年/, '')) && pic.cols.every(c => c.n > 0 && c.dates.length > 0)), { heads, nearDates });
  const laterSum = pic.later.reduce((n, t) => n + Number(t.match(/(\d[\d,]*)件$/)[1].replace(/,/g, '')), 0);
  check(where, 'ホーム：列の数と、読み上げの一覧の「先の締切と件数」を足すと、受付中の補助金の数', nearSum + laterSum === listed.length, { nearSum, laterSum, listed: listed.length });
  const wantLater = [...perDay].filter(([d]) => daysUntil(today, d) > 14).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const farN = Number(((pic.later.find(t => t.startsWith('それ以降')) || '').match(/(\d+)件$/) || [0, 0])[1]);
  const dated = pic.later.filter(t => !t.startsWith('それ以降'));
  check(where, 'ホーム：「先の締切と件数」は、締切の日ごとの件数（図のあとの日と、締切の日の無いものは「それ以降」）', same(dated, wantLater.slice(0, dated.length).map(([d, n]) => `${forms.dayText(d, today)} ${n}件`)) && farN === listed.length - soon.length - wantLater.slice(0, dated.length).reduce((n, x) => n + x[1], 0), { dated: dated.slice(0, 4), farN });
  check(where, 'ホーム：図の札の件数は、その日が締切の補助金の数。「それ以降」も', pic.drops.length > 0 && pic.drops.every(l => [...perDay].some(([d, n]) => n === l.n && (forms.dayCompact(d, today) === l.d || d.replace(/-/g, '.') === l.d || forms.dayText(d, today) === l.d || forms.dayText(d, d) === l.d))) && pic.far === farN, { drops: pic.drops, far: pic.far, farN });
  // 長い形の年は、はじめの1つと、年が変わる所にだけ付ける。年の無い日付が、前の札とも、きょうともちがう年を指すことは無い
  const yearOf = l => ([...perDay].map(([d]) => d).find(d => [forms.dayCompact(d, today), forms.dayText(d, today), forms.dayText(d, d)].includes(l.d)) || '').slice(0, 4);
  check(where, 'ホーム：図の札の日付は、年をまたいでも、いつの年か分かる', pic.drops.every((l, i) => /\d{4}[年.]/.test(l.d) || yearOf(l) === (i ? yearOf(pic.drops[i - 1]) : today.slice(0, 4))), pic.drops);
  check(where, 'ホーム：図の札は、となりの札と重ならず、画面の中にある', pic.drops.every((l, i) => l.l >= (i ? pic.drops[i - 1].r + 2 : 0) && l.r <= size.width), pic.drops);
  // 細い画面：3つめからの列は「…からのN件を見る」で開く
  const ids = sel => page.locator(sel).evaluateAll(es => es.filter(e => e.getClientRects().length).map(e => e.id.replace(/^hj-/, '')));
  const ITEM = '#v-home .hm-due .hm-gr li h4';
  const moreCols = page.locator('#v-home .hm-due .f2-more button:visible');
  if (await moreCols.count()) {
    const said = flat(await moreCols.innerText());
    const hidden = pic.cols.filter(c => !c.vis);
    check(where, 'ホーム：「…からのN件を見る」のNは、まだ出していない列の数を足したもの', said.endsWith(`からの${hidden.reduce((n, c) => n + c.n, 0)}件を見る`) && said.startsWith(hidden[0].dates[0].replace(/[〜、・]$/, '')), { said, hidden });
    await moreCols.click();
    await page.waitForFunction(() => [...document.querySelectorAll('#v-home .hm-due .f2-col')].every(c => c.getClientRects().length > 0));
    await page.waitForFunction(() => !!(document.activeElement && document.activeElement.closest('.hm-due .is-rest .hm-gr')), null, { timeout: 5000 }).catch(() => undefined);
    check(where, 'ホーム：開いたら、フォーカスは、足した1つめの補助金へ', await page.evaluate(() => { const li = document.querySelector('#v-home .hm-due .is-rest .hm-gr > li'); return !!li && li.contains(document.activeElement); }), await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 120)));
  }
  // 列ごとの「ほかN件を見る」
  const odd = [];
  let toList = 0;
  for (let i = 0; i < pic.cols.length; i++) {
    const col = page.locator('#v-home .hm-due .f2-col').nth(i);
    const before = await col.locator('.hm-gr li').count();
    const b = col.locator('button', { hasText: /^ほか\d+件/ });
    if (!(await b.count())) {
      if (before !== pic.cols[i].n) odd.push({ i, before, n: pic.cols[i].n, why: '残りがあるのに、見る道が無い' });
      continue;
    }
    const said = Number((await b.innerText()).match(/\d+/)[0]);
    if (before + said !== pic.cols[i].n) odd.push({ i, before, said, n: pic.cols[i].n });
    if (/一覧で見る/.test(await b.innerText())) {
      toList++;
      continue;
    }
    await b.click();
    await page.waitForFunction(([k, n]) => document.querySelectorAll('#v-home .hm-due .f2-col')[k].querySelectorAll('.hm-gr li').length === n, [i, before + said], { timeout: 5000 }).catch(() => undefined);
    const after = await col.locator('.hm-gr li').count();
    const at = await col.evaluate(c => [...c.querySelectorAll('.hm-gr li')].findIndex(li => li.contains(document.activeElement)));
    if (after !== before + said || at !== before || (await b.count())) odd.push({ i, before, said, after, at });
  }
  check(where, 'ホーム：列の「ほかN件を見る」は、ちょうどN件を足し、フォーカスは足した1件めへ', odd.length === 0, odd);
  const out = await ids(ITEM);
  const bySoon = new Set(soon.map(g => g.id));
  if (!toList) check(where, 'ホーム：全部開くと、2週間以内に締切の補助金が、1回ずつ、全部ある', out.length === soon.length && new Set(out).size === out.length && out.every(id => bySoon.has(id)), { out: out.length, soon: soon.length });
  else check(where, 'ホーム：列に出ているのは、2週間以内に締切の補助金だけ', out.every(id => bySoon.has(id)) && new Set(out).size === out.length, out.filter(id => !bySoon.has(id)));
  await noOverflow('home（補助金を全部開いて）');
  // 一覧へ：同じ数え方の、同じ数
  await page.locator('#v-home .hm-due .hm-links button', { hasText: '受付中の補助金を見る' }).click();
  await page.waitForSelector('section.view[data-view="find"] .fd-modes button[aria-pressed="true"]:has-text("受付中の補助金")');
  const band = flat(await page.locator('#v-find .k-ans').innerText());
  check(where, 'ホーム：「受付中の補助金を見る」は、制度をさがすの受付中の補助金へ。同じ数が出る', (await hashNow()).startsWith('#find') && band.includes(`${ja(listed.length)}件`), band);
  void count;
}

/*
 * ---------- ホーム：法案のゆくえ。線1本が1件で、いまの段階まで延びる。数・線の終わり・経過は、案件のファイル（matters.json）から ----------
 */
/** どの節目まで着いたか（0 提出・1 一方の院で可決・2 成立・3 公布）：出来事の文と、段階の並びから */
const gateOf = m => {
  const at = step => m.steps.indexOf(step) >= 0 && m.cur >= m.steps.indexOf(step);
  if (m.events.some(e => e.text.startsWith('公布')) || at('公布')) return 3;
  if (m.events.some(e => e.text.endsWith('し、成立') || e.text.startsWith('成立')) || at('成立')) return 2;
  return m.events.some(e => /^(衆議院|参議院)で(再)?可決$/.test(e.text)) ? 1 : 0;
};
const billsOf = data => ((data.matters && data.matters.items) || []).filter(m => m.origin === 'bill' && m.id.startsWith('gian:'));

async function walkBills(v) {
  const { where, data, today, go, hashNow, noOverflow, size } = v;
  const page = await v.open();
  await go('home');
  const bills = billsOf(data);
  if (!bills.length) {
    skip(where, 'ホーム：法案のゆくえ', 'データの日に、国会の法案が無い');
    return;
  }
  const byId = new Map(bills.map(m => [m.id, m]));
  const stops = bills.filter(m => stopOf(m));
  const sec = page.locator('#v-home .hm-bills');
  await sec.scrollIntoViewIfNeeded();
  const say = flat(await sec.locator('.hm-hd').innerText());
  check(where, '法案：数は、案件のファイルの国会の法案の数', flat(await page.locator('#homeBillsH').innerText()) === `${bills.length}の法案の、ゆくえ。` && new RegExp(`${bills.length > 30 ? '、' : 'この'}${bills.length}件を載せています。`).test(say), say);
  const drawn = Math.min(30, bills.length);
  // 太い棒の数は、図にした法案のうちの、止まったものの数（全部を描けないときは、下で、図の線・行と突き合わせる）
  const stopSaid = Number((say.match(/太い棒で終わる(\d+)件は、法律にならなかった法案です。/) || [0, 0])[1]);
  check(where, '法案：止まった法案の数を言う（無ければ言わない）', (bills.length > drawn ? stopSaid <= stops.length : stopSaid === stops.length) && say.includes('太い棒') === stopSaid > 0, { stopSaid, stops: stops.length, say });
  /** 図にした法案（広い画面は線の名前、細い画面は行から） */
  let drawnIds = [];
  /** 止まった法案の、いつ・どうなったかのことば（国会の記録のことば「未了」「議了」「議決不要」は、ふだんのことばに） */
  const plainEnd = t => /否決|採決しないことに|取り下げ|話し合いが終わらず/.test(t) && !/未了|議了|議決不要/.test(t);
  check(where, '法案：全部を描けないときだけ、図にした数と、残りの数を言う', bills.length > drawn ? say.includes(`図にしたのは${drawn}件です。`) && say.includes(`図にしていない${bills.length - drawn}件`) : !say.includes('図にし'), say);
  const isWide = await sec.locator('.f2-gates > .f2-w').isVisible();
  // 節目ごとの数は、そこまで着いた法案の数（先へ進んだものも入る）
  const gates = await sec.locator(isWide ? '.f2-gl' : '.f2-gh').evaluateAll(ps => ps.map(p => ({ name: p.querySelector('b').textContent.replace(/\s+/g, ''), n: Number(p.querySelector('.n').textContent.replace(/,/g, '')), y: parseFloat(p.style.top) })));
  const wantGates = [0, 1, 2, 3].map(g => bills.filter(m => gateOf(m) >= g).length);
  check(where, '法案：節目（提出・可決・成立・公布）ごとの数は、そこまで着いた法案の数', gates.length === 4 && gates[0].name === '提出' && /可決$/.test(gates[1].name) && gates[2].name === '成立' && gates[3].name === '公布' && same(gates.map(g => g.n), wantGates), { gates, wantGates });
  const latest = [...bills].map(m => m.updatedAt).sort().pop();
  if (isWide) {
    const lines = await sec.locator('.f2-gates > .f2-w').evaluate(box => {
      const svg = box.querySelector('.f2-draw');
      const w = svg.viewBox.baseVal.width;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      svg.append(p);
      const ends = els => [...els].flatMap(e => (e.getAttribute('d').match(/M[^M]+/g) || []).map(d => {
        p.setAttribute('d', d);
        const q = p.getPointAtLength(p.getTotalLength());
        const s = p.getPointAtLength(0);
        return { x: q.x, y: q.y, from: { x: s.x, y: s.y }, on: e.classList.contains('is-on') };
      }));
      const out = {
        lines: ends(svg.querySelectorAll('g:not(.f2-gate):not(.f2-stop) > path')),
        stops: ends(svg.querySelectorAll('.f2-stop path')),
        names: [...box.querySelectorAll('.f2-bill')].map(b => ({ id: b.id.replace(/^hb-/, ''), x: (parseFloat(b.style.left) / 100) * w, y: parseFloat(b.style.top), on: b.getAttribute('aria-pressed') === 'true', said: b.querySelector('.sr').textContent }))
      };
      p.remove();
      return out;
    });
    const byX = lines.names.map(n => ({ n, line: lines.lines.filter(l => Math.abs(l.x - n.x) < 1.2), bar: lines.stops.filter(l => Math.abs((l.x + l.from.x) / 2 - n.x) < 1.2) }));
    const wrong = byX.filter(({ n, line }) => {
      const g = gateOf(byId.get(n.id));
      const next = g < 3 ? gates[g + 1].y : Infinity;
      return line.length !== 1 || line[0].y <= gates[g].y || line[0].y >= next || n.y <= line[0].y;
    });
    check(where, '法案：線は1件に1本で、着いた節目を通り、次の節目の手前で終わる（名前はその先に）', lines.names.length === drawn && lines.lines.length === drawn && new Set(lines.names.map(n => n.id)).size === drawn && lines.names.every(n => byId.has(n.id)) && wrong.length === 0, wrong.slice(0, 3));
    drawnIds = lines.names.map(n => n.id);
    const drawnStops = drawnIds.filter(id => stopOf(byId.get(id)));
    const barWrong = byX.filter(({ n, line, bar }) => bar.length !== (stopOf(byId.get(n.id)) ? 1 : 0) || (bar.length && Math.abs(bar[0].y - line[0].y) > 1.5));
    check(where, '法案：止まった法案だけが、止まった所で太い棒に終わる', lines.stops.length === drawnStops.length && stopSaid === drawnStops.length && barWrong.length === 0, { stopSaid, stops: lines.stops.length, barWrong: barWrong.slice(0, 2) });
    check(where, '法案：線の名前は、読み上げでは、法案の名前の全部と、いつ・どうなったか', lines.names.every(n => n.said.startsWith(`${byId.get(n.id).title}：`) && (stopOf(byId.get(n.id)) ? plainEnd(n.said.slice(byId.get(n.id).title.length)) : true) && /\d+日|日付/.test(n.said)), lines.names.filter(n => !n.said.startsWith(byId.get(n.id).title) || (stopOf(byId.get(n.id)) && !plainEnd(n.said.slice(byId.get(n.id).title.length)))).slice(0, 2));
    const on = lines.names.filter(n => n.on);
    check(where, '法案：はじめは、いちばん新しく動いた法案をえらんである。朱い線も、それだけ', on.length === 1 && byId.get(on[0].id).updatedAt === latest && lines.lines.filter(l => l.on).length === 1 && Math.abs(lines.lines.find(l => l.on).x - on[0].x) < 1.2, { on, red: lines.lines.filter(l => l.on) });
  } else {
    // 細い画面：節目ごとの残りを「ほかN件を見る」で開くと、その節目で止まっている法案が全部並ぶ
    const boxes = sec.locator('.f2-trunk > div');
    const odd = [];
    for (let i = 0; i < 4; i++) {
      const g = boxes.nth(i);
      const before = await g.locator('button[id][aria-pressed]').count();
      const b = g.locator('.f2-restb');
      if (await b.count()) {
        const t = flat(await b.innerText());
        const n = Number(t.match(/^ほか(\d+)件を見る/)[1]);
        const st = Number((t.match(/(\d+)件は、否決などで止まりました/) || [0, 0])[1]);
        await b.click();
        await page.waitForFunction(([k, m]) => document.querySelectorAll('#v-home .hm-bills .f2-trunk > div')[k].querySelectorAll('button[id][aria-pressed]').length === m, [i, before + n], { timeout: 5000 }).catch(() => undefined);
        const rows = await g.locator('button[id][aria-pressed]').evaluateAll(bs => bs.map(x => ({ id: x.id.replace(/^hbn-/, ''), at: x === document.activeElement })));
        const added = rows.slice(before);
        if (rows.length !== before + n || added.filter(r => stopOf(byId.get(r.id))).length !== st || !added[0].at) odd.push({ i, t, rows: rows.length, before, first: added[0] });
      }
      const ids = await g.locator('button[id][aria-pressed]').evaluateAll(bs => bs.map(x => x.id.replace(/^hbn-/, '')));
      const want = bills.filter(m => gateOf(m) === i).map(m => m.id);
      if (bills.length <= drawn && !same([...ids].sort(), [...want].sort())) odd.push({ i, ids, want });
    }
    drawnIds = await sec.locator('.f2-trunk button[id][aria-pressed]').evaluateAll(bs => bs.map(x => x.id.replace(/^hbn-/, '')));
    const stopRows = drawnIds.filter(id => stopOf(byId.get(id))).length;
    check(where, '法案：節目ごとに、そこまで着いた法案が並ぶ（「ほかN件を見る」はちょうどN件で、止まった数も合い、フォーカスは足した1件めへ）', odd.length === 0 && stopRows === stopSaid && drawnIds.length === drawn, { odd, stopRows, stopSaid, drawn: drawnIds.length });
    const on = await sec.locator('.f2-trunk button[id][aria-pressed="true"]').evaluateAll(bs => bs.map(b => b.id.replace(/^hbn-/, '')));
    check(where, '法案：はじめは、いちばん新しく動いた法案をえらんである', on.length === 1 && byId.get(on[0]).updatedAt === latest, on);
  }
  // えらんだ法案の経過：動いているものと止まったものを1つずつ、その法案の日付と文で
  const pickable = isWide ? 'hb' : 'hbn';
  const onMap = bills.filter(m => drawnIds.includes(m.id));
  const stopped = onMap.find(m => stopOf(m));
  const picks = [onMap.find(m => !stopOf(m) && gateOf(m) >= 2 && m.events.length > 2), stopped, onMap.find(m => gateOf(m) === 0 && !stopOf(m))].filter(Boolean);
  const storyBad = [];
  for (const m of picks) {
    const b = page.locator(`[id="${pickable}-${m.id}"]`);
    await b.scrollIntoViewIfNeeded();
    await b.click();
    await page.waitForFunction(id => (document.getElementById(id) || { getAttribute: () => '' }).getAttribute('aria-pressed') === 'true', `${pickable}-${m.id}`, { timeout: 5000 }).catch(() => undefined);
    const got = await sec.locator('.f2-story').evaluateAll(ss => ss.filter(s => s.getClientRects().length).map(s => ({ h: s.querySelector('h3') ? s.querySelector('h3').textContent : '', ev: [...s.querySelectorAll('.f2-ev li')].map(li => ({ d: li.querySelector('span').textContent, t: li.textContent.slice(li.querySelector('span').textContent.length) })), more: (s.querySelector('.hm-bill-a a.lnk') || { getAttribute: () => '' }).getAttribute('href'), src: (s.querySelector('.hm-bill-a a.srcl') || { getAttribute: () => '' }).getAttribute('href') })));
    // 同じ日の「閣議で法律案を決定」と「提出」は、1つの文にする。提出は、どこに出たかを言う
    const want = m.events
      .filter((e, i) => !(e.text === '閣議で法律案を決定' && m.events[i + 1] && m.events[i + 1].text === '提出' && m.events[i + 1].date === e.date))
      .map(e => ({ d: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? forms.dayText(e.date, today) : null, t: e.text === '提出' ? '提出' : e.text }));
    const one = got[0] || { ev: [] };
    if (got.length !== 1 || one.ev.length !== want.length || !want.every((w, i) => (w.d == null || w.d === one.ev[i].d) && flat(one.ev[i].t).endsWith(flat(w.t))) || !new RegExp(`^#(updates|watch)/${encodeURIComponent(m.id)}$`).test(one.more) || (m.links[0] && one.src !== m.links[0].url)) storyBad.push({ id: m.id, got, want });
  }
  check(where, `法案：えらんだ法案の経過は、その法案の日付と文で、くわしくと公式のページも、その法案（${picks.length}件で）`, picks.length > 0 && storyBad.length === 0, storyBad.slice(0, 1));
  const ends = await sec.locator(`button[id^="${pickable}-"]`).evaluateAll(bs => bs.map(b => ({ id: b.id.replace(/^hbn?-/, ''), t: b.textContent })));
  const odd = ends.filter(e => drawnIds.includes(e.id) && stopOf(byId.get(e.id)) && (!plainEnd(e.t.replace(byId.get(e.id).title, '')) || !/\d+月\d+日/.test(e.t)));
  if (stopSaid) check(where, '法案：止まった法案は、止まったことを、日付と、ふだんのことばで言う（「未了」「議決不要」とは言わない）', odd.length === 0, odd.slice(0, 3));
  await noOverflow('home（法案を開いて）');
  // えらんだ法案と、開いた残りは、ほかの画面へ行って戻っても残る
  const last = picks[picks.length - 1];
  const nRows = await sec.locator('button[id][aria-pressed]:visible').count();
  await page.evaluate(() => { window.location.hash = 'connect'; });
  await page.waitForSelector('section.view[data-view="connect"]');
  await page.goBack();
  await page.waitForSelector('#v-home .hm-bills .f2-gates');
  const kept = await page.locator('#v-home .hm-bills button[id][aria-pressed="true"]:visible').evaluateAll(bs => bs.map(b => b.id));
  check(where, '法案：えらんだものと開いた行は、ほかの画面へ行って戻っても、そのまま', same(kept, [`${pickable}-${last.id}`]) && (await page.locator('#v-home .hm-bills button[id][aria-pressed]:visible').count()) === nRows, { kept, nRows });
  await page.locator(`#v-home .hm-bills .f2-story:visible .hm-bill-a a.lnk`).click();
  await page.waitForFunction(() => !document.querySelector('section.view[data-view="home"]'));
  check(where, '法案：「くわしく見る」で、その法案のページへ', (await hashNow()).endsWith(encodeURIComponent(last.id)), await hashNow());
}

/* ---------- ホーム：使える制度。組ごとの制度は、確かめた制度のファイルの組（home.g）と順（home.o）のとおり。細い画面では、組を1つずつ見る ---------- */
async function walkPrograms(v) {
  const { where, data, today, go, noOverflow, size } = v;
  const page = await v.open();
  await go('home');
  await page.locator('#homeProgramsH').scrollIntoViewIfNeeded();
  const read = () =>
    page.locator('#v-home .hm-prg .hm-pg').evaluateAll(gs =>
      gs.map(g => ({ name: g.getAttribute('aria-label'), vis: g.getClientRects().length > 0 && getComputedStyle(g).visibility !== 'hidden' && g.querySelector('ol').getClientRects().length > 0, items: [...g.querySelectorAll('ol > li')].map(li => ({ id: decodeURIComponent(li.querySelector('h4 a').getAttribute('href').replace('#find/', '')), amt: li.querySelector('.hm-am').textContent.replace(/\s+/g, ''), until: li.querySelector('.hm-until') ? li.querySelector('.hm-until').textContent : '' })) }))
    );
  const tabs = page.locator('#v-home .hm-prg .hm-tabs button');
  const names = await tabs.allInnerTexts();
  const groups = await read();
  const byId = new Map(data.programs.map(p => [p.id, p]));
  const odd = groups.flatMap(g => {
    const ps = g.items.map(x => byId.get(x.id));
    const key = ps[0] && ps[0].home && ps[0].home.g;
    const order = ps.map(p => (p.home && p.home.o) || 0);
    // 1つの組は、同じ組の印のある制度だけ。順は、ファイルに書いた順
    return ps.every(p => p && p.home && p.home.g === key) && order.every((o, i) => !i || o >= order[i - 1]) ? [] : [g];
  });
  check(where, '使える制度：組ごとの制度は、確かめた制度のファイルの組と順のとおり', groups.length > 0 && odd.length === 0 && new Set(groups.map(g => g.name)).size === groups.length, odd);
  const until = groups.flatMap(g => g.items).filter(x => { const p = byId.get(x.id); return x.until !== (p.status === 'open' && p.deadline ? `${forms.dayText(p.deadline, today)}${forms.timeOf(p.statusText)}まで` : ''); });
  check(where, '使える制度：締切のある制度には、その日（と、分かれば時刻）を添える（通年の制度には、書かない）', until.length === 0, until);
  // 金額：ファイルに無い数を書かない
  const amounts = groups.flatMap(g => g.items).filter(x => { const from = flat(JSON.stringify(byId.get(x.id))); return (x.amt.match(/\d[\d,.]*/g) || []).some(n => !from.includes(n)); });
  check(where, '使える制度：金額の数は、その制度のファイルにある数', amounts.length === 0, amounts);
  if (size.width < COL.side && (await tabs.first().isVisible())) {
    const seen = [];
    for (let i = 0; i < names.length; i++) {
      await tabs.nth(i).click();
      const now = (await read()).filter(g => g.vis).map(g => g.name);
      const on = await tabs.evaluateAll(bs => bs.map(b => b.getAttribute('aria-pressed')));
      seen.push({ tab: names[i], now, on });
    }
    check(where, '使える制度：組の札を押すと、その組だけが出て、押した形も1つだけ', seen.every((s, i) => same(s.now, [s.tab]) && s.on.every((o, k) => o === String(k === i))), seen);
    await go('about');
    await go('home');
    check(where, '使える制度：えらんだ組は、ほかの画面へ行って戻っても、そのまま', same((await read()).filter(g => g.vis).map(g => g.name), [names[names.length - 1]]), names);
    await noOverflow('home（制度の組をえらんで）');
  } else check(where, '使える制度：広い画面では、組が全部ならぶ', groups.every(g => g.vis), groups.map(g => [g.name, g.vis]));
}

/* ---------- ホーム：聞く欄。Enter で、打ったことばのまま「AIに聞く」へ。空なら文で断る。だれが答えるかは、本当のことを言う ---------- */
async function walkAsk(v) {
  const { where, go, hashNow } = v;
  const page = await v.open();
  await go('home');
  const note = page.locator('#homeAskNote');
  const who = flat(await note.innerText());
  check(where, '聞く欄：だれが答えるか（AIではなく、決まった規則で。何も送らない）を、いつも言う', who.includes('AIではなく、決まった規則で答えます。') && who.includes('何も送りません。'), who);
  check(where, '聞く欄：欄の名前と、だれが答えるかの1行が、欄に結びついている', (await page.locator('label[for="homeAsk"]').innerText()).trim().length > 0 && (await page.locator('#homeAsk').getAttribute('aria-describedby')) === 'homeAskNote' && (await note.getAttribute('role')) === 'status', undefined);
  for (const [how, words, act] of [['空のまま Enter', '', () => page.press('#homeAsk', 'Enter')], ['空白だけで「聞く」', ' 　 ', () => page.locator('.hm-ask button[type="submit"]').click()]]) {
    await page.fill('#homeAsk', words);
    await act();
    await page.waitForFunction(() => /聞きたいことを入れてください。/.test(document.getElementById('homeAskNote').textContent), null, { timeout: 5000 }).catch(() => undefined);
    const st = await page.evaluate(() => ({ note: document.getElementById('homeAskNote').textContent, focus: document.activeElement && document.activeElement.id, dock: !!document.querySelector('#shell.dock-open'), mine: document.querySelectorAll('.dock .msg.me').length }));
    check(where, `聞く欄：${how}では送らず、文で断って、欄に戻す`, st.note === '聞きたいことを入れてください。' && st.focus === 'homeAsk' && !st.dock && st.mine === 0, st);
  }
  const Q = '防衛費は、去年とくらべて いくら増えた？';
  await page.fill('#homeAsk', Q);
  check(where, '聞く欄：打ちはじめると、断りの文は消え、だれが答えるかに戻る', flat(await note.innerText()) === who, await note.innerText());
  await page.press('#homeAsk', 'Enter');
  await page.waitForSelector('#shell.dock-open .dock .msg.ai .bub', { timeout: 15000 });
  await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
  const asked = await page.locator('.dock .msg').evaluateAll(ms => ms.filter(m => !m.classList.contains('ai')).map(m => m.innerText.trim()));
  const foot = flat(await page.locator('.dock .ch-foot-l').innerText());
  check(where, '聞く欄：Enter で「AIに聞く」が開き、打ったことばのまま、1回だけ聞く', asked.length === 1 && asked[0].includes(Q) && (await page.locator('.dock .msg.ai .bub').last().innerText()).trim().length > 5, asked);
  check(where, '聞く欄：だれが答えるかは、「AIに聞く」の入力欄の下の1行と同じことを言う', foot === who, { foot, who });
  await v.closeDock();
  // 答えが、その画面を開くことがある（「防衛費」なら、お金の流れ）
  if (!(await page.locator('#homeAsk').count())) await go('home');
  check(where, '聞く欄：送ったあとの欄は、空に', (await page.inputValue('#homeAsk')) === '', await page.inputValue('#homeAsk'));
  // 空のまま「ことばでさがす」は、さがす画面へ
  await page.fill('#homeAsk', '');
  await page.click('.hm-ask button:has-text("ことばでさがす")');
  await page.waitForSelector('section.view[data-view="search"]');
  check(where, '聞く欄：空のまま「ことばでさがす」は、さがす画面のはじめへ', (await hashNow()) === '#search', await hashNow());
}

/*
 * ---------- ホームのウォッチの池：数は、上のナビの数・ウォッチの画面の数と同じ。何も無いときは、何も無いと本当のことを言う ----------
 */
async function pond(R) {
  const { browser, data, today, NOW_MS } = R;
  const now = new Date(NOW_MS).toISOString();
  const long = '2026-10-01T03:00:00.000Z';
  const moving = ((data.matters && data.matters.items) || []).filter(m => m.events.length >= 2 && m.cur > 0 && !stopOf(m)).slice(0, 2);
  // 案件の名前：人が書いた短い題（いちばん新しい動きの題）があれば、それ（ウォッチの行の、題の下の文と同じ）。無ければ、正式な名前
  const nameOf = m => {
    const own = data.updates.items.filter(u => m.origin === 'bill' && u.enriched === 'curated' && (u.id === m.id || m.updateIds.includes(u.id)));
    const u = own.reduce((a, x) => (a && a.date >= x.date ? a : x), null);
    return (u && u.title) || m.title;
  };
  const dl = listedGrants(data, today).filter(g => g.end).sort((a, b) => (a.end < b.end ? -1 : 1)).slice(0, 7);
  const dead = dl.map(g => ({ key: `jg:${g.id}`, title: g.title, date: g.end }));
  const none = { matters: [], conds: [], deadlines: [], follow: [], seen: now };
  const gone = { key: 'jg:syn-gone', title: '終わった補助金', date: addDays(today, -3) };
  const fresh = forms.unread(newestAt(data), today);
  const CASES = [
    { name: '何も置いていない（はじめて）', watch: null, h: 'ウォッチ中の動き', want: { kind: null, link: 'ウォッチを始める' } },
    { name: '前回から動いた案件がある', watch: { ...none, matters: moving.map(m => ({ id: m.id, cur: m.cur - 1, step: m.steps[m.cur - 1], title: m.title })), seen: long }, h: '変化', want: { kind: 'changes' } },
    { name: '締切だけ（変化はない）', watch: { ...none, deadlines: dead.slice(0, 3) }, h: '締切', want: { kind: 'deadlines', n: 3, link: 'ウォッチを見る' } },
    { name: '締切がたくさん', watch: { ...none, deadlines: dead }, h: '締切', want: { kind: 'deadlines', n: dead.length, rows: 5, link: `ほか${dead.length - 5}件も、ウォッチで見る` } },
    // 数えはじめた時（いま）よりあとに集めた情報は、まだ無い
    { name: '終わった締切だけ', watch: { ...none, deadlines: [gone] }, want: { kind: null, link: 'ウォッチを見る', lead: `${fresh.answer}${fresh.body}これからの締切や節目は、いまはありません。` } },
    { name: '終わった締切だけ（前回よりあとの情報を見た）', watch: { ...none, deadlines: [gone], seen: long }, want: { kind: null, link: 'ウォッチを見る', lead: '前回から、変化はありません。これからの締切や節目も、いまはありません。' } }
  ];
  for (const size of SIZES) {
    for (const c of CASES) {
      const where = `ウォッチの池/${c.name}/${size.name}`;
      if (c.want.kind === 'changes' && !moving.length) {
        skip(where, 'ホーム：池の数', 'データに、動きのある案件が無い');
        continue;
      }
      if (c.want.kind === 'deadlines' && dead.length < 7) {
        skip(where, 'ホーム：池の数', '締切のある受付中の補助金が7件無い');
        continue;
      }
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP', ...(c.watch ? { storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'yukue.watch', value: JSON.stringify(c.watch) }] }] } } : {}) });
      await context.route('**/*', cases.serve(BASE));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => m.type() === 'error' && !(m.location().url || '').startsWith('https://fonts.') && errors.push(m.text()));
      await page.goto(BASE + '#home');
      await page.waitForSelector('#homeWatchH');
      await page.waitForFunction(() => !document.querySelector('.hm-pond .file-note'), null, { timeout: 15000 }).catch(() => undefined);
      const read = () =>
        page.evaluate(() => {
          const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
          const num = e => (e ? Number(e.textContent.replace(/[^\d]/g, '')) : 0);
          const p = document.querySelector('.hm-pond');
          return {
            h: p.querySelector('h2').textContent.replace(/\s+/g, ''),
            n: num(p.querySelector('h2 .hm-big')),
            lead: p.querySelector('.hm-p') ? p.querySelector('.hm-p').textContent.replace(/\s+/g, '') : '',
            link: [...p.querySelectorAll('.hm-links a')].map(a => [a.getAttribute('href'), a.textContent.replace(/\s+/g, '')]),
            rows: [...p.querySelectorAll('#homeWatchRows li')].map(li => li.textContent.replace(/\s+/g, '')),
            // 押すと動く行（変化と、これからの節目）：2行目と、それが「…」で切れているか、ボタンの読み上げに足した名前
            go: [...p.querySelectorAll('#homeWatchRows .hm-pr.is-go')].map(r => {
              const s = r.querySelector('h3+p');
              const t = e => e.textContent.replace(/[\s\u200b]+/g, '');
              return { when: t(r.querySelector('.hm-pd')), sub: t(s), cut: s.scrollHeight > s.clientHeight + 1, said: t(r.querySelector('button .sr')) };
            }),
            nav: [...document.querySelectorAll('.hdr a[href="#watch"] .nav-n, .tabbar a[href="#watch"] .nav-n')].filter(vis).map(num)
          };
        });
      const p0 = await read();
      if (c.want.kind === 'deadlines' && !c.want.rows) {
        // 外すと、その場に「もどす」の1行が残り、数はすぐ減る。もどすと、もとの所へ
        const first = page.locator('#homeWatchRows li').first();
        const name = flat(await first.locator('h3').innerText());
        await first.locator('.hm-drop').click();
        await page.waitForSelector('#homeWatchRows .k-undo');
        const off = await read();
        const focus = await page.evaluate(() => !!(document.activeElement && document.activeElement.closest('#homeWatchRows .k-undo')));
        const left = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).deadlines.length);
        check(where, 'ホーム：池の締切を「外す」と、数が減り、その場に「もどす」が残る（フォーカスもそこへ）', off.n === p0.n - 1 && left === p0.n - 1 && off.rows.length === p0.rows.length && off.rows[0].includes(name) && off.rows[0].includes('を外しました。') && focus, { off, left, focus });
        await page.locator('#homeWatchRows .k-undo button').click();
        await page.waitForFunction(() => !document.querySelector('#homeWatchRows .k-undo'));
        const on = await read();
        check(where, 'ホーム：「もどす」で、もとの数と順に戻る', same(on.rows, p0.rows) && on.h === p0.h && (await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).deadlines.length)) === p0.n, on);
      }
      await page.evaluate(() => { window.location.hash = 'watch'; });
      await page.waitForSelector('section.view[data-view="watch"]');
      await page.waitForFunction(() => !document.querySelector('#v-watch .file-note[data-state="waiting"]'), null, { timeout: 15000 }).catch(() => undefined);
      const w = await page.evaluate(() => {
        const num = e => (e ? Number(e.textContent.replace(/[^\d]/g, '')) : 0);
        return { band: num(document.querySelector('#w-digest .k-ans .n')), dl: document.querySelectorAll('#w-dl .wd').length, start: !!document.getElementById('w-start') };
      });
      if (c.want.kind === 'changes') {
        check(where, 'ウォッチ中の変化の数は、ホームの池・上のナビ・ウォッチの画面で同じ', p0.h.startsWith('ウォッチ中の変化は') && p0.n > 0 && p0.nav.length > 0 && p0.nav.every(n => n === p0.n) && w.band === p0.n, { p0, w });
        check(where, 'ホーム：池のはじめの1文は、締切の行があるときだけ、締切のことを言う', p0.lead === ((c.watch.deadlines || []).length ? '前回から変わったことと、近い締切です。' : '前回から変わったことです。'), p0.lead);
        const changes = p0.go.filter(r => r.when !== 'これから').length;
        check(where, 'ホーム：池の変化の行は3件までで、残りの数を言う', changes === Math.min(3, p0.n) && (p0.n > 3 ? new RegExp(`^ほか\\d+件も、ウォッチで見る$`).test(p0.link[0][1]) : true), p0);
        // 池の行は、どれもウォッチしているもの。「追っている案件」と言うと、そのぶん名前の終わりが切れる
        const names = moving.map(m => ({ name: flat(nameOf(m)), short: nameOf(m) !== m.title }));
        const named = p0.go.map(r => ({ ...r, is: names.find(x => r.said.endsWith(x.name) && (r.when === 'これから' ? r.sub.includes(x.name) : r.sub.startsWith(x.name))) }));
        check(where, 'ホーム：池の案件の行は、種類を言わず、名前を言う（人が書いた短い題があれば、それ。読み上げの名前も同じ）', named.length > 0 && named.every(r => r.is) && !p0.rows.some(t => t.includes('追っている案件')), { names, named });
        check(where, 'ホーム：池の変化の行の短い題は、最後まで見える', named.filter(r => r.is && r.is.short && r.when !== 'これから').every(r => !r.cut), named);
      } else if (c.want.kind === 'deadlines') {
        check(where, 'ウォッチ中の締切の数は、ウォッチの画面の締切の数と同じで、変化があるとは言わない（ナビにも数を出さない）', p0.h === `ウォッチ中の締切は${c.want.n}件。` && w.dl === c.want.n && w.band === 0 && p0.nav.length === 0, { p0, w });
        const near = [...c.watch.deadlines].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, c.want.rows || c.want.n);
        check(where, 'ホーム：池の締切は、近い順に5件まで', p0.rows.length === near.length && near.every((d, i) => p0.rows[i].includes(flat(d.title)) || near.some(o => o.date === d.date && p0.rows[i].includes(flat(o.title)))), { rows: p0.rows.map(r => r.slice(0, 40)), near: near.map(d => d.title.slice(0, 20)) });
        check(where, 'ホーム：池に出していない締切の数を言う', same(p0.link, [['#watch', c.want.link]]), p0.link);
      } else {
        check(where, 'ホーム：数えるものが無い池は、数も行も出さない（0件と大きく言わない）', p0.h === 'ウォッチ中の動き' && p0.n === 0 && p0.rows.length === 0 && p0.nav.length === 0 && same(p0.link, [['#watch', c.want.link]]), p0);
        check(where, 'ホーム：何も置いていない人には何ができるかを、置いてある人には変化がないこと（か、新しい情報がまだ無いこと）を言う', c.watch ? p0.lead === c.want.lead && !w.start : p0.lead.startsWith('気になる法案や補助金をウォッチに入れておくと') && w.start, { p0, w });
      }
      check(where, 'ページのエラーがない', errors.length === 0, errors);
      await context.close();
    }
  }
}

/*
 * ---------- ウォッチ中の締切の行：いつまでか（年・日・曜日・時刻）を、どの幅でも切らず、「外す」に重ねず、日付の途中で折らない。
 * お金の流れの池も、同じことを言う（手順の期限が無い・過ぎた・まだ・過ぎたものとまだのもの）。時計は年の終わり（締切に年が付く、いちばん長い形）と、年の初め ----------
 */
async function duePonds(R) {
  const { browser, data, today } = R;
  const y = Number(today.slice(0, 4));
  const use = data.budget.use.find(u => u.theme);
  const src = data.programs.find(p => p.deadline) || data.programs[0];
  const id = `${cases.SYN}due`;
  const ask = '事業支援計画書（様式4）の発行依頼';
  const end = `${y + 1}-01-07`;
  const RUNS = [
    { name: '手順の期限は無い', day: `${y}-12-25`, cutoffs: [], left: 'あと13日', steps: [], near: true },
    { name: '手順の期限を過ぎた', day: `${y}-12-25`, cutoffs: [{ what: ask, date: `${y}-12-18` }], left: '依頼済みの人だけ', steps: [d => `${ask}は${d(`${y}-12-18`)}で締め切られました。`], near: false },
    { name: '手順の期限がまだ', day: `${y}-12-25`, cutoffs: [{ what: ask, date: `${y}-12-30` }], left: 'あと5日', steps: [d => `${ask}は${d(`${y}-12-30`)}まで（あと5日）。`], ahead: true, near: true },
    { name: '過ぎた期限と、まだの期限', day: `${y}-12-25`, cutoffs: [{ what: '申し込み', date: `${y}-12-18` }, { what: ask, date: `${y}-12-30` }], left: '依頼済みの人だけ', steps: [d => `申し込みは${d(`${y}-12-18`)}で締め切られました。`, d => `${ask}は${d(`${y}-12-30`)}まで（あと5日）。`], ahead: true, near: false },
    { name: '年の初め', day: `${y + 1}-01-05`, cutoffs: [], left: 'あと2日', steps: [], near: true }
  ];
  for (const r of RUNS) {
    const item = { ...src, id, name: '作った補助金（通常枠）', status: 'open', theme: use.theme, deadline: end, statusText: `受付中 ・ ${y + 1}年1月7日 17時まで`, link: { name: 'ページ', url: 'https://example.go.jp/due' }, cutoffs: r.cutoffs };
    delete item.sources;
    delete item.apply;
    const watch = { matters: [], conds: [], deadlines: [{ key: `prog:${id}`, title: item.name, date: end }], follow: [], seen: `${r.day}T00:00:00.000Z` };
    const { context, page } = await cases.open(browser, BASE, {
      options: { viewport: { width: 390, height: 844 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'yukue.watch', value: JSON.stringify(watch) }] }] } },
      files: { 'programs/curated.json': [...data.programs, item] }
    });
    await page.clock.setFixedTime(new Date(`${r.day}T03:00:00Z`));
    const d = ymd => forms.dayText(ymd, r.day);
    const want = flat(`${r.steps.map(f => f(d)).join('')}${r.ahead ? '申請は' : ''}${d(end)}17時まで`);
    for (const [name, hash, sel, leftSel] of [['ホーム', '#home', '#homeWatchRows li', '.hm-pd'], ['お金の流れ', `#flow/${use.id}`, '#fl-watched li', '.mn-left']]) {
      const where = `ウォッチ中の締切の行/${r.name}/${name}`;
      await page.goto(BASE + hash);
      await page.waitForSelector(`${sel} [data-drop]`);
      await page.evaluate(() => document.fonts.ready);
      const bad = [];
      let said = null;
      for (const width of [320, 340, 360, 390, 430, 720, 1024, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(80);
        const v = await page.locator(sel).first().evaluate((li, leftSel) => {
          const p = li.querySelector('h3 + p');
          const drop = li.querySelector('[data-drop]').getBoundingClientRect();
          const dates = [...p.querySelectorAll('.up-nw')].filter(e => /日/.test(e.textContent)).map(e => {
            const g = document.createRange();
            g.selectNodeContents(e);
            const rs = [...g.getClientRects()].filter(q => q.width > 1);
            const [left, right, top, bottom] = [Math.min(...rs.map(q => q.left)), Math.max(...rs.map(q => q.right)), Math.min(...rs.map(q => q.top)), Math.max(...rs.map(q => q.bottom))];
            let cut = right > innerWidth;
            for (let a = e.parentElement; a && a !== li.parentElement; a = a.parentElement) {
              const q = a.getBoundingClientRect();
              if (/hidden|clip/.test(getComputedStyle(a).overflow) && (right > q.right + 1 || bottom > q.bottom + 1)) cut = true;
            }
            const hit = right > drop.left + 1 && left < drop.right - 1 && bottom > drop.top + 1 && top < drop.bottom - 1;
            return { text: e.textContent, lines: new Set(rs.map(q => Math.round(q.bottom))).size, cut, hit };
          });
          return { left: li.querySelector(leftSel).textContent.replace(/\s+/g, ''), text: p.textContent.replace(/\s+/g, ''), near: li.classList.contains('is-soon'), dates };
        }, leftSel);
        said = v;
        const no = v.dates.filter(x => x.cut || x.hit || x.lines > 1);
        if (!v.dates.length || no.length) bad.push({ width, no });
      }
      check(where, '残りの日数（期限を過ぎたら「依頼済みの人だけ」で、知らせの色にしない）と、手順の期限と、時刻までの締切を言う', said.left === r.left && said.near === r.near && said.text.startsWith(want), { said, want });
      check(where, '日付と時刻は、320〜1440px のどの幅でも、切れず、途中で折れず、「外す」に重ならない', bad.length === 0, bad);
    }
    await context.close();
  }
}

/* ---------- 使いみち：内訳のデータが無くても、押すと、見出しと3つの数と、くわしく見るリンクが出る。内訳が10からは「10個」 ---------- */
async function oddUses(R) {
  const { browser, data } = R;
  const { budget } = data;
  const [bare, ten] = [...shown(budget.use)].sort((a, b) => okuOfItem(b) - okuOfItem(a)).slice(1, 3);
  const part = bare.drill.items[0];
  const use = budget.use.map(u => {
    if (u.id === bare.id) return { ...u, drill: undefined };
    if (u.id === ten.id) return { ...u, drill: { ...u.drill, items: Array.from({ length: 10 }, (_, i) => ({ ...part, id: `syn-part-${i}`, name: `費目${i + 1}` })) } };
    return u;
  });
  for (const size of SIZES) {
    const where = `内訳の数がいつもとちがう使いみち/${size.name}`;
    const { context, page } = await cases.open(browser, BASE, { options: { viewport: { width: size.width, height: size.height }, locale: 'ja-JP' }, files: { 'budget/fy2026.json': { ...budget, use } } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(BASE + '#home');
    await page.locator(`#hu-${bare.id}`).click();
    await page.waitForSelector(`#hu-${bare.id}[aria-pressed="true"]`);
    const got = (await readUse(page)) || { head: '', parts: [], facts: [], links: [] };
    const c = changeOfItem(bare);
    const seen = await page.evaluate(id => {
      const box = document.querySelector('#v-home .fl-split') || document.querySelector(`#hu-${id}`).closest('li'); // どちらも無ければ null
      const h = box && box.querySelector('h2') && box.querySelector('h2').getBoundingClientRect();
      return !!h && { h: h.width > 40 && h.height > 20, right: Math.max(...[...box.querySelectorAll('h2, .hm-facts dd')].map(e => e.getBoundingClientRect().right)) <= innerWidth };
    }, bare.id);
    check(where, '内訳のデータが無い使いみちを押すと、見出しと、1万円のうち・1人あたり・前年度からの3つの数が見える', got.head === flat(headOf(bare, [])) && got.parts.length === 0 && got.facts.length === (c ? 3 : 2) && seen.h && seen.right, { head: got.head, facts: got.facts, seen });
    check(where, '内訳のデータが無い使いみちにも、くわしく見るリンクがある', got.links.some(l => l.href === `#flow/${bare.id}` && l.text.includes(flat(bare.name))), got.links);
    await page.locator(`#hu-${ten.id}`).click();
    await page.waitForSelector(`#hu-${ten.id}[aria-pressed="true"]`);
    check(where, '内訳が10なら「10個に分かれます」', (await readUse(page)).head.endsWith('は、10個に分かれます。'), (await readUse(page)).head);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/* ---------- ホーム：中身の無い節は、出さないか、本当のことを言う（予定が無い・補助金が無い・法案が無い・まとめが無い） ---------- */
async function empty(R) {
  const { browser, data } = R;
  const files = { 'calendar.json': [], 'matters.json': { ...data.matters, items: [] }, 'programs/jgrants.json': { ...data.jgrants, items: [] }, 'programs/curated.json': [], 'briefing.json': { date: R.today, generatedAt: data.updates.generatedAt, method: 'rules', items: [] }, 'updates/latest.json': { ...data.updates, items: data.updates.items.filter(u => !u.deadline && u.enriched !== 'curated' && u.sourceId !== 'curated').slice(0, 1).map(u => ({ ...u, summary: '' })) } };
  for (const size of SIZES) {
    const where = `中身が無いとき/${size.name}`;
    const { context, page } = await cases.open(browser, BASE, { options: { viewport: { width: size.width, height: size.height }, locale: 'ja-JP' }, files });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => m.type() === 'error' && !(m.location().url || '').startsWith('https://fonts.') && errors.push(m.text()));
    await page.goto(BASE + '#home');
    await page.waitForSelector('#homeGrantsH');
    await page.waitForFunction(() => !document.querySelector('#v-home .file-note[data-state="waiting"], #v-home [aria-busy="true"]'), null, { timeout: 15000 }).catch(() => undefined);
    const t = flat(await page.locator('#v-home').innerText());
    check(where, '締切と予定が無ければ、節ごと出さない', (await page.locator('#homeAgenda').count()) === 0 && !t.includes('締切と予定'), undefined);
    check(where, '法案が無ければ、節ごと出さない', (await page.locator('.hm-bills').count()) === 0 && !t.includes('の法案の、'), undefined);
    const due = flat(await page.locator('#v-home .hm-due').innerText());
    check(where, '受付中の補助金が無ければ、図も数も出さず、無いと言う（一覧と出典への道は残す）', flat(await page.locator('#homeGrantsH').innerText()) === '受付中の補助金' && due.includes('いま受付中のものは、ありません。') && (await page.locator('.hm-due svg.f2-art').count()) === 0 && !/\d件/.test(due) && due.includes('受付中の補助金を見る'), due);
    check(where, '使える制度が無ければ、0の制度と言わない', !/確かめた0|0件/.test(t), t.match(/.{12}(確かめた0|0件).{12}/) || undefined);
    const heads = await page.locator('#v-home h2').evaluateAll(hs => hs.filter(h => h.getClientRects().length).map(h => ({ t: h.textContent, body: (h.closest('section') || h.parentElement).innerText.replace(h.innerText, '').trim().length })));
    check(where, '見出しだけの節がない（どの節にも、文か中身がある）', heads.every(h => h.body > 5), heads.filter(h => h.body <= 5));
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }
}

/* ---------- 法案が30件より多い日（作った34件）：図にした数と載せている数を分けて言い、図にしていない法案は、1件ずつ、その法案のページへ ---------- */
async function manyBills(R) {
  const { browser, data } = R;
  const real = billsOf(data);
  if (!real.length) return skip('法案が多い日', '法案：図にしていない法案', 'データの日に、国会の法案が無い');
  const rest = data.matters.items.filter(m => !real.includes(m));
  const made = Array.from({ length: 34 }, (_, i) => ({ ...real[i % real.length], id: `gian:shu-900-${i + 1}` }));
  for (const size of SIZES) {
    const where = `法案が多い日/${size.name}`;
    const { context, page } = await cases.open(browser, BASE, { options: { viewport: { width: size.width, height: size.height }, locale: 'ja-JP' }, files: { 'matters.json': { ...data.matters, items: [...rest, ...made] } } });
    await page.goto(BASE + '#home');
    await page.waitForSelector('#v-home .hm-bills .f2-gates');
    const head = page.locator('#v-home .hm-bills .hm-hd');
    const say = flat(await head.innerText());
    check(where, '法案：載せている34件と、図にした30件を分けて言う', say.includes('34の法案の、ゆくえ。') && say.includes('34件を載せています。図にしたのは30件です。') && say.includes('図にしていない4件'), say);
    await head.locator('.k-fold-t').click();
    const links = await head.locator('.k-fold-b li a:visible').evaluateAll(as => as.map(a => ({ href: decodeURIComponent(a.getAttribute('href')), t: a.textContent, right: a.getBoundingClientRect().right <= innerWidth })));
    const drawn = await page.locator('#v-home .hm-bills button[id]').evaluateAll(bs => bs.map(b => b.id.replace(/^hbn?-/, '')));
    check(where, '法案：図にしていない4件は、開くと名前があり、図の法案とは別のもの', links.length === 4 && links.every(l => l.t && l.right && /^#(?:updates|watch)\/gian:/.test(l.href) && !drawn.includes(l.href.replace(/^#\w+\//, ''))), links);
    const first = links[0] || { href: '', t: '' };
    await head.locator('.k-fold-b li a').first().click();
    // 政策の動きに行があれば、そこ（その行が開いている）。無ければ、ウォッチの案件
    const at = first.href.startsWith('#updates/') ? 'updates' : 'watch';
    await page.waitForSelector(`section.view[data-view="${at}"]`);
    const shown = at === 'watch' ? page.locator('#v-watch', { hasText: 'をウォッチ' }) : page.locator('#v-updates .chg-t[aria-expanded="true"]');
    await shown.first().waitFor({ timeout: 8000 }).catch(() => undefined);
    check(where, '法案：その名前を押すと、その法案のページが開く', decodeURIComponent(await page.evaluate(() => location.hash)) === first.href && (await shown.count()) > 0 && (await page.locator('.nh-line').count()) === 0, first);
    await context.close();
  }
}

/* ---------- 終わりの波：線1本が情報源1つで、取れなかったものは点線。すぐ上の文の数とも同じ ---------- */
async function waves(R) {
  const { browser, data } = R;
  const run = data.run;
  if (!run || run.sources.length < 3) {
    skip('情報源の波', '波の数は、情報源の数', '収集の記録に、情報源が3つ無い');
    return;
  }
  const all = { ...run, sources: run.sources.map(s => ({ ...s, ok: true })) };
  const three = { ...run, sources: run.sources.map((s, i) => ({ ...s, ok: i >= 3 })) };
  const CASES = [
    { name: 'いまの記録', run, files: {} },
    { name: '全部取れた', run: all, files: { 'runs/latest.json': all } },
    { name: '3つ取れなかった', run: three, files: { 'runs/latest.json': three } }
  ];
  for (const c of CASES) {
    const where = `情報源の波/${c.name}`;
    const { context, page } = await cases.open(browser, BASE, { options: { viewport: { width: 1440, height: 900 }, locale: 'ja-JP' }, files: c.files });
    for (const view of ['home', 'flow']) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await page.waitForSelector('.f2-waves path', { state: 'attached', timeout: 15000 }).catch(() => undefined);
      const got = await page.evaluate(() => {
        const ps = [...document.querySelectorAll('.f2-waves path')];
        const dash = e => getComputedStyle(e).strokeDasharray;
        return { n: ps.length, off: ps.filter(p => dash(p) !== 'none').length, marked: ps.filter(p => p.classList.contains('is-off')).length, hidden: !!document.querySelector('.f2-waves svg[aria-hidden="true"]'), say: [...document.querySelectorAll('.home-fresh p')].map(p => p.textContent).find(t => t.startsWith('下の波は')) || '' };
      });
      const ng = c.run.sources.filter(s => !s.ok).length;
      check(where, `波の線は、情報源の数だけあり、取れなかった数だけ点線（${view}）`, got.n === c.run.sources.length && got.off === ng && got.marked === ng && got.hidden, { got, want: [c.run.sources.length, ng] });
      check(where, `すぐ上の文も、同じ数を言う（${view}）`, ng ? got.say.includes(`集められなかった${ng}つは点線です`) : got.say.startsWith('下の波は') && !got.say.includes('点線'), got.say);
    }
    await context.close();
  }
}

/*
 * ---------- そろい方と折れ方：並ぶ大きな数は同じ高さ、日付と金額は途中で折れない、ボタンは同じ列、ウォッチ中のものはどこでも同じことば ----------
 */
async function even(R) {
  const { browser, data, today, NOW_MS } = R;
  const moving = ((data.matters && data.matters.items) || []).filter(m => m.events.length >= 2 && m.cur > 0 && !stopOf(m)).slice(0, 2);
  const grant = listedGrants(data, today).filter(g => g.end).sort((a, b) => (a.end < b.end ? -1 : 1))[0];
  const progs = data.programs.filter(p => p.status === 'open' && p.deadline && p.deadline > today);
  const watch = {
    matters: moving.map(m => ({ id: m.id, cur: m.cur - 1, step: m.steps[m.cur - 1], title: m.title })),
    conds: [],
    deadlines: [...progs.map(p => ({ key: `prog:${p.id}`, title: p.name, date: p.deadline })), ...(grant ? [{ key: `jg:${grant.id}`, title: grant.title, date: grant.end }] : [])],
    follow: [],
    seen: '2026-10-01T03:00:00.000Z'
  };
  const { context, page } = await cases.open(browser, BASE, { options: { viewport: { width: 1440, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'yukue.watch', value: JSON.stringify(watch) }] }] } }, files: {} });
  await page.clock.setFixedTime(new Date(NOW_MS));
  await page.goto(BASE + '#home');
  await page.waitForSelector('#homeWatchRows li');
  await page.waitForSelector('.hm-gr li');
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 1180, 1024, 768, 680, 390, 320]) {
    const where = `ホームのそろい方/${width}`;
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(250);
    const got = await page.evaluate(() => {
      const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
      const all = sel => [...document.querySelectorAll(`#v-home ${sel}`)].filter(vis);
      const box = e => e.getBoundingClientRect();
      const uniq = xs => [...new Set(xs.map(Math.round))];
      /** 文字の行の数 */
      const lines = e => {
        const g = document.createRange();
        g.selectNodeContents(e);
        const ys = [];
        for (const q of g.getClientRects()) if (q.width > 1 && !ys.some(y => Math.abs(y - q.bottom) < 9)) ys.push(q.bottom);
        return ys.length;
      };
      /** 中の行の、いちばん左 */
      const starts = e => {
        const g = document.createRange();
        g.selectNodeContents(e);
        const rows = [];
        for (const q of g.getClientRects()) {
          if (q.width < 2) continue;
          const r = rows.find(x => Math.abs(x.b - q.bottom) < 9);
          if (r) r.l = Math.min(r.l, q.left);
          else rows.push({ b: q.bottom, l: q.left });
        }
        return uniq(rows.map(r => r.l));
      };
      const wide = all('.fl-uses .fl-use');
      return {
        uses: uniq(wide.map(e => box(e.querySelector('.n')).bottom)),
        useNotes: uniq(wide.filter(e => e.querySelector('em')).map(e => box(e.querySelector('em')).bottom)),
        facts: wide.length ? uniq(all('.fl-split .hm-facts dd .n').map(e => box(e).bottom)) : [],
        names: all('.fl-use b').filter(e => [...e.childNodes].some(t => t.nodeType === 3 && (() => { const g = document.createRange(); g.selectNode(t); return new Set([...g.getClientRects()].map(q => Math.round(q.bottom))).size > 1; })())).map(e => e.textContent),
        cap: all('.hm-cap .nb').filter(e => lines(e) > 1).map(e => e.textContent),
        days: all('.hm-pd.is-day').filter(e => lines(e) > (/年/.test(e.textContent) ? 2 : 1) || box(e).right < Math.max(...[...e.querySelectorAll('.nb')].map(x => box(x).right), 0) - 1).map(e => e.textContent),
        indent: [...all('.hm-pr:not(.is-go) h3+p'), ...all('.hm-who')].filter(e => starts(e).length > 1).map(e => e.textContent),
        grants: all('.hm-gr li').map(li => { const m = li.querySelector('.hm-gm'); const b = li.querySelector('.tog'); const next = li.nextElementSibling; return { own: !b || box(b).top >= box(m).bottom, gap: next && vis(next) ? Math.round(box(next).top - box(li).bottom) : null, inner: b ? Math.round(box(b).top - box(m).bottom) : 0 }; }),
        on: all('.hm-due .tog[aria-pressed="true"], .hm-ag .tog[aria-pressed="true"]').map(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderTopWidth, c.color].join(); }),
        bill: all('.hm-bills .tog').slice(0, 1).map(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderTopWidth, c.color].join(); }),
        acts: uniq(all('.hm-ag .tog').map(e => box(e.closest('.k-row')).right - box(e).right)),
        tabs: all('.hm-tabs button').filter(e => lines(e) > 1 || box(e).right > innerWidth).map(e => e.textContent)
      };
    });
    if (width >= 1024) {
      check(where, '使いみちの金額と、前年度からの差は、名前が2行でも、同じ高さに並ぶ', got.uses.length === 1 && got.useNotes.length === 1, got);
      check(where, 'えらんだ使いみちの3つの大きな数は、同じ高さに並ぶ', got.facts.length === 1, got.facts);
    }
    check(where, '使いみちの名前は、「・」のあとでだけ折れる。前年度からの差は、折れない', got.names.length === 0 && got.cap.length === 0, { names: got.names, cap: got.cap });
    check(where, '池の行のはじめの日付は、年のあとのほかでは折れず、列からはみ出さない', got.days.length === 0, got.days);
    check(where, '折れた2行めのはじめに、字下げを残さない（池の締切と金額、使える制度の「…まで」）', got.indent.length === 0, got.indent);
    check(where, '補助金の「締切をウォッチ」は、ことばの下の1行に。補助金どうしのあきは、中のあきより広い', got.grants.length > 0 && got.grants.every(g => g.own && (g.gap === null || g.gap > g.inner + 10)), got.grants);
    if (got.on.length) check(where, '「ウォッチ中」は、法案の「ウォッチ中」と同じ、地もふちも無いことば', new Set(got.on).size === 1 && got.on[0].startsWith('rgba(0, 0, 0, 0),0px') && got.bill.every(b => b === got.on[0]), { on: got.on, bill: got.bill });
    else skip(where, '「ウォッチ中」の見た目', '見えている列と「締切と予定」に、ウォッチ中のものが無い');
    check(where, '「締切と予定」のボタンの右の端は、行の右の端にそろう', got.acts.length === 0 || (got.acts.length === 1 && got.acts[0] === 0), got.acts);
    if (width < 1024) check(where, '使える制度の組のボタンは、どれも1行', got.tabs.length === 0, got.tabs);
  }
  // キーボードで聞く欄に来たとき：ほかの欄と同じ輪（色を強制する表示でも残る、outline で）
  for (const forcedColors of ['none', 'active']) {
    await page.emulateMedia({ forcedColors });
    await page.focus('#homeAsk');
    const ring = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.hm-ask-l'), '::after'); return `${c.outlineStyle} ${c.outlineWidth}`; });
    check(`ホームのそろい方/聞く欄/${forcedColors === 'active' ? '色を強制する表示' : 'ふつうの色'}`, '聞く欄のフォーカスは、太さ3pxの輪で分かる', ring === 'solid 3px', ring);
    await page.evaluate(() => document.activeElement.blur());
  }
  await context.close();
}

module.exports = { agendaLink, walk, walkUses, walkGrants, walkBills, walkPrograms, walkAsk, pond, duePonds, oddUses, empty, manyBills, waves, grantsSoon, figures, askBrief, made, calls, callsAgenda, midnight, stopped, failed, hold, even };
