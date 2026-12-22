/**
 * 日付の書き方の見回り（決まりは yukue/docs/dates.md。画面では src/lib/dates.ts）。ビルドしたものを実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-dates.cjs
 * Playwright はこのパッケージの依存には入れていない（NODE_PATH で、別に入れた node_modules を指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）
 *
 * 時計は、データを集めた日時（browser-check.cjs の pinOf と同じ決まり）に止めて始める。見るところ（幅 390・1440px、ライト）：
 *   ・どの画面も（ホーム、お金の流れ（全体・内訳・表）、政策の動き（一覧・1件）、制度をさがす（3つの一覧）、ウォッチ（案件・締切・待ち受けを置いた状態）、
 *     設定、申請の準備、AIとつなぐ、このサイトについて、事業と支出先（一覧・1つの事業・1つの支出先）、さがす（入口と結果）、AIに聞く（締切の答え））、
 *     画面の文字（見えない読み上げの文字と、読み上げの名前・title も）に、2けたの年（「25.08」「25.12.26」「27年」）や、
 *     決まりの外の形（かっこの無い曜日「12.14 月」・斜線「12/14」・ISO「2026-12-14」・「土曜」）が無い
 *   ・曜日の無い日（「12月5日」「2026年12月5日」）は、その画面が読んだデータの文（人が書いた文・集めた題と説明）にそのままあるものだけ
 *     （画面が組み立てた日付は、どれも曜日つき）
 *   ・お金の流れの段階の線は、決まりの短い形（「2025.08」「2025.12.26」「〜2026.04」「2027年」）か、ことば。
 *     10年の推移の軸は元号の年度（「平成29年度」「令和8年度」）で、見出しの年度と同じ書き方
 *   ・さがすの入口の事業の数の行と、事業と支出先の画面の札が、同じシートの年度（「令和8年度（2026年度）」）
 *   ・時計を3日・40日進めたホームで、最初の画面（スクロールしない高さ。下のタブに隠れる所は除く）に、集めた日時とその古さ（「3日前」「40日前」）が出る
 *     （40日あとは年が変わるので、集めた日は年から書く）
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
const forms = require('./date-forms.cjs');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.YUKUE_SHOTS || '';
const WIDTHS = [390, 1440];
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

const failures = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? JSON.stringify(detail) : '');
  }
}

async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

/**
 * 確かめの「いま」（browser-check.cjs の pinOf と同じ決まり）：集めたデータのいちばん新しい日時の1分あと。
 * 日本時間の23時をすぎるときは、次の日の9時
 */
function pinOf(data) {
  const stamps = [data.updates.generatedAt, data.jgrants && data.jgrants.generatedAt, data.run && data.run.finishedAt, data.datasets && data.datasets.finishedAt, data.briefing && data.briefing.generatedAt, data.matters && data.matters.generatedAt]
    .map(s => Date.parse(s || ''))
    .filter(Number.isFinite);
  const at = Math.max(...stamps) + 60 * 1000;
  if (new Date(at + 9 * HOUR_MS).getUTCHours() < 23) return at;
  const dayStart = Math.floor((at + 9 * HOUR_MS) / DAY_MS) * DAY_MS - 9 * HOUR_MS;
  return dayStart + DAY_MS + 9 * HOUR_MS;
}
const jstDay = ms => new Date(ms + 9 * HOUR_MS).toISOString().slice(0, 10);

/** JSON の中の文字をすべて（データの文の集まり。画面の文字がデータの文そのものかを見るため） */
function stringsOf(x, out) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const v of x) stringsOf(v, out);
  else if (x && typeof x === 'object') for (const v of Object.values(x)) stringsOf(v, out);
  return out;
}

async function newPage(browser, width, at, seed) {
  const context = await browser.newContext({ viewport: { width, height: width <= 600 ? 844 : 900 }, deviceScaleFactor: 1, locale: 'ja-JP', colorScheme: 'light' });
  await context.clock.install({ time: at });
  const blocked = new Set();
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) {
      blocked.add(url);
      return route.abort();
    }
    return route.continue();
  });
  // ページが読んだデータ（data/ の JSON）の文を集める
  const corpus = [];
  context.on('response', async res => {
    const url = res.url();
    if (!url.startsWith(BASE + 'data/') || !/\.json(?:$|\?)/.test(url) || !res.ok()) return;
    try {
      stringsOf(await res.json(), corpus);
    } catch {
      /* 読めない中身は、画面のほうが「読み込めない」と出す */
    }
  });
  if (seed) await context.addInitScript(seed);
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() !== 'error') return;
    if (blocked.has(m.location().url || '')) return;
    errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  return { context, page, errors, corpus };
}

/** 画面を開き、読み込み中の文がなくなり、書体がそろうまで待つ */
async function arrive(F, page, hash, view, ready) {
  await page.goto('about:blank');
  await page.goto(BASE + '#' + hash);
  await page.waitForSelector(`#v-${view}`);
  if (ready) await page.waitForSelector(ready);
  await page.waitForFunction(() => !/読み込んでいます/.test(document.querySelector('#main') ? document.querySelector('#main').innerText : ''), null, { timeout: 60000 });
  await F.settle(page);
}

/**
 * 画面の文字：本文と「AIに聞く」の欄の文字（見えない読み上げの文字も）と、読み上げの名前・title・alt・placeholder。
 * 文字の節ごとに返す（画面が組み立てた日付は、ふつう、ひとつの節）
 */
const textsOf = page =>
  page.evaluate(() => {
    const out = [];
    const roots = [document.querySelector('#main'), document.querySelector('.dock'), document.querySelector('.hdr')].filter(Boolean);
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('script, style, template, code, pre, textarea')) continue;
        const t = n.textContent.replace(/\s+/g, ' ').trim();
        if (t) out.push({ t, kind: 'text', el: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') });
      }
      for (const el of root.querySelectorAll('[aria-label], [title], [alt], [placeholder], [aria-description]')) {
        for (const a of ['aria-label', 'title', 'alt', 'placeholder', 'aria-description']) {
          const v = el.getAttribute(a);
          if (v && v.trim()) out.push({ t: v.replace(/\s+/g, ' ').trim(), kind: a, el: el.tagName.toLowerCase() });
        }
      }
      // ブロックの文字（いくつもの節に分かれた日付も、まとめて見る：「12.14」と「 月」が別の節のとき）
      for (const el of root.querySelectorAll('p, li, h1, h2, h3, h4, dt, dd, td, th, summary, figcaption, small, time, button, a, span.chip, .chip, .eyebrow, [role="note"]')) {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && t.length <= 400) out.push({ t, kind: 'block', el: el.tagName.toLowerCase() });
      }
    }
    return out;
  });

/** 決まりの外の形と、データの文に無い曜日の無い日 */
function ruleProblems(texts, corpusText) {
  const bad = new Set();
  // ひとつの節の中の文字（ブロックの文字で見つけた形が、ひとつの節の中にもあれば、そこで見た）
  const nodeTexts = texts.filter(x => x.kind !== 'block').map(x => x.t);
  const inOneNode = s => nodeTexts.some(t => t.includes(s));
  // 見つけた形と、その前か後ろの字（同じ節の中の8字まで。4字はいる）が、データの文にそのままあれば、データの文（人が書いた・集めた）。
  // データの文の名前のあとに画面が言葉を足すこと（「…（2026年11月20日公表）（新しいタブで開きます）」）があるので、前と後ろを別に見る
  const fromData = (t, i, len) => {
    const before = t.slice(Math.max(0, i - 8), i + len);
    const after = t.slice(i, i + len + 8);
    return (before.length >= len + 4 && corpusText.includes(before)) || (after.length >= len + 4 && corpusText.includes(after));
  };
  for (const { t, kind, el } of texts) {
    for (const r of forms.RULE_BREAKS) {
      const g = new RegExp(r.re.source, r.re.flags.includes('g') ? r.re.flags : r.re.flags + 'g');
      for (const m of t.matchAll(g)) {
        // ブロックの文字は、節をまたいだ形だけを見る（ひとつの節の中の形は、節のほうで見た）
        if (kind === 'block' && inOneNode(m[0])) continue;
        if (fromData(t, m.index, m[0].length)) continue;
        bad.add(`${r.name}：「${m[0]}」 in ${kind} ${el}：${t.slice(0, 120)}`);
      }
    }
    if (kind === 'block') continue;
    for (const m of t.matchAll(forms.BARE_DAY)) {
      if (fromData(t, m.index, m[0].length)) continue;
      bad.add(`曜日の無い日：「${m[0]}」 in ${kind} ${el}：${t.slice(0, 120)}`);
    }
  }
  return [...bad];
}

/** ウォッチに案件・締切・待ち受けを置く（この端末の保存。画面と同じ形） */
function watchSeed(data, today, seenIso) {
  const bill = data.matters.items.find(m => m.origin === 'bill') || data.matters.items[0];
  const curated = data.matters.items.find(m => m.origin !== 'bill' && m.id !== (bill && bill.id));
  const prog = data.programs.find(p => p.deadline && p.deadline >= today);
  const up = data.updates.items.find(u => u.deadline && u.deadline >= today);
  const grant = data.jgrants && data.jgrants.items.find(g => g.end && g.end >= today);
  const w = {
    matters: [bill, curated].filter(Boolean).map(m => ({ id: m.id, cur: Math.max(0, (m.cur || 0) - 1), title: m.title })),
    conds: [{ id: 'c1', q: '補助金', kind: [], words: ['補助金'], aud: [], theme: [], area: [] }],
    deadlines: [
      ...(prog ? [{ key: 'prog:' + prog.id, title: prog.name, date: prog.deadline }] : []),
      ...(up ? [{ key: 'up:' + up.id, title: up.title, date: up.deadline }] : []),
      ...(grant ? [{ key: 'jg:' + grant.id, title: grant.title, date: grant.end }] : [])
    ],
    follow: [],
    seen: seenIso
  };
  return `(() => { if (location.href.startsWith(${JSON.stringify(BASE)}) && !localStorage.getItem('yukue.watch')) localStorage.setItem('yukue.watch', ${JSON.stringify(JSON.stringify(w))}); })()`;
}

async function run() {
  const t0 = Date.now();
  const data = {
    updates: await getJson('updates/latest.json'),
    matters: await getJson('matters.json'),
    programs: await getJson('programs/curated.json'),
    jgrants: await getJson('programs/jgrants.json').catch(() => null),
    briefing: await getJson('briefing.json').catch(() => null),
    run: await getJson('runs/latest.json').catch(() => null),
    datasets: await getJson('runs/datasets.json').catch(() => null),
    budget: await getJson('budget/fy2026.json'),
    rs: await getJson('rs/index.json').catch(() => null),
    payees: await getJson('rs/payees.json').catch(() => null)
  };
  if (!Array.isArray(data.programs)) data.programs = data.programs.items || [];
  const pin = pinOf(data);
  const today = jstDay(pin);
  const seen = new Date(pin - 7 * DAY_MS).toISOString();
  console.log(`時計：${new Date(pin).toISOString()}（日本時間の ${today}）`);

  const top = [...data.updates.items].filter(u => !u.noise).sort((a, b) => (b.importance || 0) - (a.importance || 0))[0];
  const withDeadline = data.updates.items.find(u => u.deadline && u.deadline >= today && !u.noise);
  const prog = data.programs.find(p => p.apply) || data.programs[0];
  const drill = data.budget.use.find(u => u.drill && u.drill.items && u.drill.items.length);
  const project = data.rs && data.rs.projects && data.rs.projects[0];
  const payee = data.payees && data.payees.items && data.payees.items[0];
  /** 見回る画面：[アドレス, 画面, 待つもの] */
  const ROUTES = [
    ['home', 'home', '.hm-fy'],
    ['flow', 'flow', '#v-flow svg.fl g.nd'],
    ...(drill ? [['flow/' + drill.drill.items[0].id, 'flow', '#v-flow svg.fl g.nd']] : []),
    ['updates', 'updates', null],
    ...(top ? [['updates/' + top.id, 'updates', null]] : []),
    ...(withDeadline ? [['updates/' + withDeadline.id, 'updates', null]] : []),
    ['find', 'find', null],
    ['watch', 'watch', null],
    ['me', 'me', null],
    ...(prog ? [['apply/' + prog.id, 'apply', null]] : []),
    ['connect', 'connect', null],
    ['about', 'about', null],
    ['projects', 'projects', '#v-projects .pj-list'],
    ...(project ? [['project/' + project.id, 'project', null]] : []),
    ...(payee ? [['payee/' + payee.id, 'payee', null]] : []),
    ['search', 'search', null],
    ['search/q=' + encodeURIComponent('補助金'), 'search', null]
  ];

  const browser = await chromium.launch();
  const F = await faces.prepare(browser, { bases: [BASE], check });

  for (const width of WIDTHS) {
    const where = `${width}`;
    console.log(`== ${where} ==`);
    const { context, page, errors, corpus } = await newPage(browser, width, pin, watchSeed(data, today, seen));
    for (const [hash, view, ready] of ROUTES) {
      const w2 = `${where} #${decodeURIComponent(hash)}`;
      await arrive(F, page, hash, view, ready);
      // たたんだ説明・開閉も開いて見る（見えないままの文字も、読み上げでは読まれる）
      await page.evaluate(() => document.querySelectorAll('#main details:not([open])').forEach(d => d.setAttribute('open', '')));
      const texts = await textsOf(page);
      const problems = ruleProblems(texts, corpus.join('\n'));
      check(w2, '日付：2けたの年や、決まりの外の形が無い（曜日の無い日は、データの文にあるものだけ）', problems.length === 0, problems.slice(0, 12));
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `dates-${width}-${view}-${hash.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}.png`), fullPage: false });
      }
    }

    // お金の流れ：表で見る（10年の推移の表と、表の年度）
    await arrive(F, page, 'flow', 'flow', '#v-flow svg.fl g.nd');
    const tableBtn = page.locator('#v-flow button:has-text("表")').first();
    if (await tableBtn.count()) {
      await tableBtn.click();
      await F.settle(page);
      const problems = ruleProblems(await textsOf(page), corpus.join('\n'));
      check(`${where} #flow（表）`, '日付：表でも、決まりの外の形が無い', problems.length === 0, problems.slice(0, 12));
    }

    // お金の流れの段階の線と、推移の軸
    await arrive(F, page, 'flow', 'flow', '#v-flow svg.fl g.nd');
    const life = await page.$$eval('#v-flow ol.life li', lis => lis.map(li => li.textContent.replace(/\s+/g, ' ').trim()));
    const lifeDates = data.budget.life.map(s => s.d);
    check(where, 'お金の流れの段階の線：データの日付（決まりの短い形かことば）のとおり', life.length === lifeDates.length && lifeDates.every((d, i) => life[i].includes(d)), { life, lifeDates });
    check(where, 'お金の流れの段階の線：短い形は4けたの年（「2025.08」「〜2026.04」「2027年」）', lifeDates.every(d => /^〜?\d{4}\.\d{2}(?:\.\d{2})?$|^\d{4}年$|^[^\d]+$/.test(d)), lifeDates);
    const axis = await page.$$eval('#v-flow svg text, #v-flow .trend text, #v-flow figure text', ts => ts.map(t => t.textContent.trim()).filter(t => /年度/.test(t)));
    const years = data.budget.fy.years || [];
    if (years.length) {
      const ends = [forms.fyLabel(years[0]), forms.fyLabel(years[years.length - 1])];
      check(where, '10年の推移の軸：元号の年度（見出しの年度と同じ書き方）', ends.every(e => axis.some(a => a.replace(/\s+/g, '') === e)) && !axis.some(a => /^\d{4}年度$/.test(a)), { axis, ends });
    }

    // さがすの入口と、事業と支出先の画面のシートの年度（さがすの入口は、事業の一覧を読んだあとにシートの年度を言う。
    // 事業でさがしてから、同じページのまま入口へもどる）
    if (data.rs && data.rs.sheetYear) {
      const sheet = `${forms.fyFull(data.rs.sheetYear)}のシート`;
      await arrive(F, page, 'search/q=' + encodeURIComponent('事業'), 'search', null);
      await page.evaluate(() => (window.location.hash = 'search'));
      await page.waitForFunction(() => /のシート/.test((document.querySelector('#v-search') || {}).innerText || ''), null, { timeout: 60000 }).catch(() => undefined);
      const s1 = await page.locator('#v-search').innerText();
      await arrive(F, page, 'projects', 'projects', '#v-projects .pj-list');
      const s2 = await page.locator('#v-projects').innerText();
      check(where, `シートの年度：さがすの入口と事業と支出先の画面が、同じ「${sheet}」`, s1.includes(sheet) && s2.includes(sheet), { search: s1.includes(sheet), projects: s2.includes(sheet) });
    }

    // AIに聞く（かんたん応答）：締切の答え
    {
      await arrive(F, page, 'home', 'home', '.hm-fy');
      // 広い幅では、AIに聞くの欄がはじめから開いている
      if (!(await page.locator('#shell.dock-open').count())) {
        if (width < 760) await page.click('.tabbar button');
        else await page.click('.hdr .btn-ai');
        await page.waitForSelector('#shell.dock-open');
      }
      const before = await page.locator('.dock .msg').count();
      await page.fill('#q', '締切が近い制度は？');
      await page.keyboard.press('Enter');
      await page.waitForFunction(n => document.querySelectorAll('.dock .msg').length > n + 1, before, { timeout: 60000 });
      await F.settle(page);
      const problems = ruleProblems(await textsOf(page), corpus.join('\n'));
      check(`${where} AIに聞く`, '日付：かんたん応答の答えにも、決まりの外の形が無い', problems.length === 0, problems.slice(0, 12));
    }
    check(where, 'コンソールにエラーが無い', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 時計を3日・40日進めたホーム：最初の画面に、集めた日時の古さ
  const at = data.updates.generatedAt;
  for (const days of [3, 40]) {
    for (const width of WIDTHS) {
      const later = pin + days * DAY_MS;
      const day = jstDay(later);
      const want = forms.collectedText(at, day);
      const where = `${width} +${days}日`;
      const { context, page } = await newPage(browser, width, later, null);
      await arrive(F, page, 'home', 'home', '.hm-fy');
      // 集めた日時の文を丸ごと持つ、いちばん内側の要素（日付が折らない囲みに分かれていても1つ）。その四角が、まるごと最初の画面の中にあること。
      // 画面の下に固定した帯（狭い幅の下のタブ）に隠れる所は、最初の画面に入れない
      const seenTop = await page.evaluate(want => {
        let vh = innerHeight;
        for (const e of document.querySelectorAll('body *')) {
          const pos = getComputedStyle(e).position;
          if (pos !== 'fixed' && pos !== 'sticky') continue;
          const r = e.getBoundingClientRect();
          if (r.height && r.bottom >= innerHeight - 1 && r.top > innerHeight / 2) vh = Math.min(vh, r.top);
        }
        const w = want.replace(/\s+/g, '');
        const has = [...document.querySelectorAll('#main *')].filter(e => !e.closest('.sr') && e.textContent.replace(/\s+/g, '').includes(w));
        const hit = [];
        for (const e of has.filter(e => !has.some(o => o !== e && e.contains(o)))) {
          const r = e.getBoundingClientRect();
          if (r.height && r.top >= 0 && r.bottom <= vh) hit.push(`${e.textContent.replace(/\s+/g, '').slice(0, 80)}（上から${Math.round(r.top)}px）`);
        }
        return hit;
      }, want);
      const age = days === 1 ? 'きのう' : `${forms.daysBetween(forms.jstOf(at).ymd, day)}日前`;
      check(where, `ホームの最初の画面に、集めた日時と古さ（「${want}」）`, seenTop.length > 0 && want.includes(age), { want, seenTop: seenTop.slice(0, 3) });
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `dates-age-${days}d-${width}.png`), fullPage: false });
      }
      await context.close();
    }
  }

  F.report();
  await browser.close();
  console.log(`\n${checks} checks, ${failures.length} failures（${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
  if (failures.length) {
    console.log('\n失敗：');
    for (const f of failures) console.log('  ' + f);
    process.exit(1);
  }
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});
