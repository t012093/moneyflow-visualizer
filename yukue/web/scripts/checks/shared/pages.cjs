/*
 * どの画面にも同じ約束（読める字・押せる大きさ・紙・書体・待っているとき・日付）を見る確かめが使う、画面の一覧。
 * forced（色・大きさ）・print・fonts・states と、scripts/browser-check-dates.cjs が使う。画面を足したら、pagesOf に足す。
 *
 * 何も置いていないと中身の無い画面（ウォッチ・マイページ・申請の準備）は、使っている人の設定と記録（savedOf）で見る。
 * はじめての人の形（設定も記録も無い）も、形が大きくちがう画面は、もう1つの画面として見る（who: 'new'）。
 */
const { BASE, daysUntil } = require('../../lib/kit.cjs');
const { SAVED } = require('../../lib/visit.cjs');
const { STEP } = require('../../lib/steps.cjs');

const stillOpen = today => p => p.status !== 'closed' && !(p.deadline && p.deadline < today);

/**
 * 使っている人の保存の中身（localStorage の名前 → 中身）：事業者の設定、準備中と提出ずみの申請、段階の進んだ案件・分野・締切・待ち受け。
 * どれも、いまのデータから選ぶ。締切は、近いものと、いちばん先のもの（「あと何日」と、日付そのものの両方の形）
 */
function savedOf({ data, today, NOW_MS }) {
  const open = stillOpen(today);
  const canApply = data.programs.filter(p => p.apply && open(p));
  const [going = data.programs[0], sent = going] = canApply;
  const matters = (data.matters && data.matters.items) || [];
  const bills = matters.filter(m => m.origin === 'bill' && m.cur > 0);
  const byHand = matters.filter(m => m.origin !== 'bill' && m.title);
  const dated = data.programs.filter(p => p.deadline && open(p)).sort((a, b) => (a.deadline < b.deadline ? -1 : 1));
  const deadlines = [...new Set([dated[0], dated.at(-1)].filter(Boolean))].map(p => ({ key: `prog:${p.id}`, title: p.name, date: p.deadline }));
  const grant = ((data.jgrants && data.jgrants.items) || []).filter(g => !g.procedure && g.end && daysUntil(today, g.end) >= 0).sort((a, b) => (a.end < b.end ? -1 : 1))[0];
  if (grant) deadlines.push({ key: `jg:${grant.id}`, title: grant.title, date: grant.end });
  return {
    'yukue.profile': SAVED.biz,
    'yukue.apps': {
      [going.id]: { step: 1, checks: {}, q1: '', q2: '', draft: {}, done: '' },
      ...(sent !== going ? { [sent.id]: { step: 3, checks: {}, q1: '', q2: '', draft: {}, done: today } } : {})
    },
    'yukue.watch': {
      matters: [...bills.slice(0, 1), ...byHand.slice(0, 1)].map(m => ({ id: m.id, cur: Math.max(0, m.cur - 1), title: m.title })),
      conds: [{ id: 'c1', q: '補助金', kind: [], words: ['補助金'], aud: [], theme: [], area: [] }],
      deadlines,
      follow: Object.keys(data.budget.themes).slice(0, 2),
      seen: new Date(NOW_MS - 7 * 86400000).toISOString()
    }
  };
}

/**
 * 見る画面のすべて：name（確かめの場所の名前）、hash（番地）、view（section.view の data-view）、who（'used' 使っている人・'new' はじめての人）、
 * ready（届いてから描くものがある画面で、待つもの）、mode（制度をさがすの、上のメニューで押すもの）、ask（「AIに聞く」を開いて、1つ答えてもらう）
 */
function pagesOf(R) {
  const { data, deepViews } = R;
  const use = data.budget.use.find(u => u.drill && u.drill.items && u.drill.items.length) || data.budget.use[0];
  const going = Object.keys(savedOf(R)['yukue.apps'])[0];
  const deep = view => deepViews.filter(d => d.view === view).map(d => ({ name: d.kind + '1件', hash: `${view}/${d.id}`, view, ready: `#v-${view} h1` }));
  return [
    { name: 'ホーム', hash: 'home', view: 'home' },
    { name: 'お金の流れ', hash: 'flow', view: 'flow', ready: '#v-flow .fl-river' },
    { name: '使いみち1つ', hash: `flow/${use.id}`, view: 'flow', ready: '#v-flow .fl-trunk' },
    { name: '政策の動き', hash: 'updates', view: 'updates', ready: '#v-updates .chg-rows' },
    { name: '動きの一覧', hash: 'updates/list', view: 'updates', ready: '#v-updates .feed' },
    { name: '制度をさがす', hash: 'find', view: 'find', mode: '合う制度' },
    { name: 'すべての制度', hash: 'find', view: 'find', mode: 'すべての制度' },
    { name: '受付中の補助金', hash: 'find', view: 'find', mode: '受付中の補助金' },
    { name: 'ウォッチ', hash: 'watch', view: 'watch' },
    { name: 'マイページ', hash: 'me', view: 'me' },
    { name: '申請の準備', hash: `apply/${encodeURIComponent(going)}`, view: 'apply' },
    { name: '事業と支出先', hash: 'projects', view: 'projects', ready: '#v-projects .pj-list > li' },
    ...deep('project'),
    ...deep('payee'),
    { name: 'さがす（結果）', hash: `search/${encodeURIComponent('補助金')}`, view: 'search', ready: '#v-search .sx-row' },
    { name: 'このサイトについて', hash: 'about', view: 'about' },
    { name: 'AIとつなぐ', hash: 'connect', view: 'connect' },
    { name: 'AIに聞く', hash: 'home', view: 'home', ask: true },
    { name: '制度をさがす（はじめて）', hash: 'find', view: 'find', who: 'new' },
    { name: 'ウォッチ（はじめて）', hash: 'watch', view: 'watch', who: 'new' },
    { name: 'マイページ（はじめて）', hash: 'me', view: 'me', who: 'new' }
  ].map(p => ({ who: 'used', ...p }));
}

const storageOf = saved => ({
  cookies: [],
  origins: [{ origin: new URL(BASE).origin, localStorage: Object.entries(saved).map(([name, v]) => ({ name, value: JSON.stringify(v) })) }]
});

/** 新しい文脈とページ（外には出ない）。who の人の設定と記録を入れておく。options は browser.newContext に足すもの、route は通信を差しかえる関数（答えたら true） */
async function openAs(R, who, options = {}, route = null) {
  const context = await R.browser.newContext({ locale: 'ja-JP', deviceScaleFactor: 1, ...(who === 'used' ? { storageState: storageOf(savedOf(R)) } : {}), ...options });
  await context.route('**/*', async r => {
    if (!r.request().url().startsWith(BASE)) return r.abort();
    if (route && (await route(r))) return undefined;
    return r.continue().catch(() => undefined);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  // コンソールのエラーと警告も（止めた外へのリクエストの分は数えない）
  page.on('console', m => {
    const from = m.location().url || '';
    if (/^(?:error|warning)$/.test(m.type()) && (!from || from.startsWith(BASE))) errors.push(`${m.type()}: ${m.text()} ${from}`);
  });
  return { context, page, errors };
}

/** 待っているもの（「読み込んでいます」の箱・1行）が無くなるまで */
const calm = page => page.waitForFunction(() => document.querySelector('main h1') && !document.querySelector('main [aria-busy="true"], main .file-note[data-state="waiting"], main .state[role="status"] .wait-note'), null, { timeout: 30000 });
/** 本文のどこにも「読み込んでいます」「読み込み中です」が無くなるまで（さがすの数は、届いた種類から順に増える） */
const arrived = page => page.waitForFunction(() => !/読み込(?:んでいます|み中)/.test(document.querySelector('main').innerText), null, { timeout: 30000 });
/** 動き（色の変わり・はじめに流れて見せる線）が終わるまで。終わりの無い動き（待っている印）は数えない */
const still = page => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity), null, { timeout: 15000 });

const dockIsOpen = async page => (await page.locator('#shell.dock-open').count()) > 0;
async function openDock(page) {
  if (await dockIsOpen(page)) return;
  await page.click(page.viewportSize().width < STEP.words ? '.tabbar button' : '.hdr .btn-ai');
  await page.waitForSelector('#shell.dock-open');
}
async function closeDock(page) {
  if (!(await dockIsOpen(page))) return;
  await page.click('.dock .icon-btn');
  await page.waitForSelector('#shell:not(.dock-open)');
}

/** 画面 p へ行き、中身が出そろい、動きが終わるまで待つ */
async function toPage(page, p) {
  if (!page.url().startsWith(BASE)) await page.goto(BASE + '#' + p.hash);
  else {
    await page.waitForSelector('#shell, #v-broken');
    if (page.viewportSize().width < STEP.dock) await closeDock(page);
    await page.evaluate(h => {
      window.location.hash = h;
      window.scrollTo(0, 0);
    }, p.hash);
  }
  await page.waitForSelector(`section.view[data-view="${p.view}"]`);
  if (p.mode) await page.locator('#v-find .fd-modes button', { hasText: p.mode }).click();
  await calm(page);
  if (p.ready) await page.waitForSelector(p.ready, { timeout: 30000 });
  if (p.ask) {
    await openDock(page);
    if (!(await page.locator('.dock .msg.ai .act').count())) {
      await page.locator('.dock .sugg button').first().click();
      await page.waitForSelector('.dock .msg.ai .act');
    }
  } else await closeDock(page);
  await still(page);
}

/**
 * 閉じてあるもの（「くわしく」・絞り込み・たたんだ説明）を、形（class）ごとに1つずつ開く。開いた中にまた閉じたものがあれば、それも（3回まで）。
 * 画面を変えるもの・下のメニュー・「AIに聞く」は押さない
 */
async function openFolds(page) {
  for (let i = 0; i < 3; i++) {
    const n = await page.evaluate(() => {
      const done = (window.__folds ||= new Set());
      let n = 0;
      const key = el => `${location.hash}|${el.tagName}|${el.className}|${el.parentElement.className}`;
      for (const el of document.querySelectorAll('main button[aria-expanded="false"], main details:not([open]) > summary')) {
        if (!el.getClientRects().length || el.disabled || done.has(key(el))) continue;
        done.add(key(el));
        el.click();
        n++;
      }
      return n;
    });
    if (!n) break;
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await calm(page);
  }
  await page.evaluate(() => delete window.__folds);
  await still(page);
}

module.exports = { pagesOf, savedOf, storageOf, openAs, toPage, openFolds, openDock, closeDock, calm, arrived, still };
