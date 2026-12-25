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
 *   ・締切の書き方は、ひとつの形（幅 320・390・1440px）：制度のカードの札は、大きな「あとN日」の横に「締切 12月25日（金）15時」、
 *     Jグランツのカードの締切の欄・ウォッチの待ち受けに合ったものの行は「締切 12月21日（月）・あと16日」、ホームの締切の行は、大きな「あとN日」の横に
 *     「締切 12月21日（月）」。きょうから10年より先の仮の締切は「定めなし（Jグランツの記載は2124年3月31日（金））」で、あと何日かを数えず、締切のウォッチも置かない。
 *     Jグランツのカードの受付の札は状態だけで（「受付中」。受付前だけは始まる日）、1枚のカードに締切を2つの形で書かない。
 *     さがすの行も、カードと同じ締切と、同じ上限額（切り上げない）。前にウォッチに置いた遠い仮の締切も「定めなし」で、あと何日かを数えない
 *   ・日付（「12月17日（木）4:30」）と古さ（「（きょう）」）は、途中で折れない（このサイトについての情報源の札と直近の収集、ホームのデータの新しさと
 *     更新の日時、制度のカードの締切の札、Jグランツのカードの締切、ウォッチの待ち受けに合ったものの行）
 *   ・時計を3日・40日進めたホームで、最初の画面（スクロールしない高さ。下のタブに隠れる所は除く）に、集めた日時とその古さ（「3日前」「40日前」）が出る
 *     （40日あとは年が変わるので、集めた日は年から書く。幅 320・390・1440px）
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
/** 締切の書き方・日付の折れ目・データの古さを見る幅（いちばん狭いスマホの320pxも） */
const NARROW_WIDTHS = [320, 390, 1440];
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

/** ウォッチに案件・締切・待ち受けを置く（この端末の保存。画面と同じ形）。more は、ほかに置く締切（Jグランツの補助金の並び） */
function watchSeed(data, today, seenIso, more = []) {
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
      ...(grant ? [{ key: 'jg:' + grant.id, title: grant.title, date: grant.end }] : []),
      ...more.filter(g => !grant || g.id !== grant.id).map(g => ({ key: 'jg:' + g.id, title: g.title, date: g.end }))
    ],
    follow: [],
    seen: seenIso
  };
  return `(() => { if (location.href.startsWith(${JSON.stringify(BASE)}) && !localStorage.getItem('yukue.watch')) localStorage.setItem('yukue.watch', ${JSON.stringify(JSON.stringify(w))}); })()`;
}

/**
 * 日付の途中の折れ目：選んだ要素の文字の中の、日付と時刻（「2026年12月17日（木）4:30」）と古さ（「（きょう）」「（3日前）」）が、
 * 2行に分かれていないか（その文字の四角の上の位置が、1つでないもの）。日付をどう囲んでいるかに関わらず、文字の位置で見る
 */
const splitDates = (page, selector) =>
  page.evaluate(selector => {
    const UNITS = /(?:\d{4}年)?\d{1,2}月\d{1,2}日（[日月火水木金土]）(?:\d{1,2}:\d{2})?|（(?:きょう|きのう|\d+日前)）/g;
    const out = [];
    for (const el of document.querySelectorAll(selector)) {
      if (!el.getClientRects().length) continue;
      // 文字の節と、その中の位置
      const nodes = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let text = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        nodes.push({ n, from: text.length });
        text += n.textContent;
      }
      const at = i => {
        let k = nodes.length - 1;
        while (k > 0 && nodes[k].from > i) k--;
        return { node: nodes[k].n, offset: i - nodes[k].from };
      };
      for (const m of text.matchAll(UNITS)) {
        const a = at(m.index);
        const b = at(m.index + m[0].length - 1);
        const r = document.createRange();
        r.setStart(a.node, a.offset);
        r.setEnd(b.node, b.offset + 1);
        const tops = [...r.getClientRects()].filter(x => x.width > 0.5 && x.height > 0.5).map(x => x.top);
        const lines = tops.filter((t, i) => tops.findIndex(u => Math.abs(u - t) < 3) === i);
        if (lines.length > 1) out.push(`${m[0]}（${el.className || el.tagName}：${text.replace(/\s+/g, ' ').trim().slice(0, 80)}）`);
      }
    }
    return out;
  }, selector);

/** 「上限 22億1,284.9万円」「44万3,200円」「9,800円」を、円の数に読みもどす（読めなければ null）。上限額が記録の額どおりかを見る */
const yenOf = text => {
  const m = /上限 (?:([\d,]+)億)?(?:([\d,.]+)万)?([\d,]+)?円/.exec(String(text || ''));
  const n = x => Number(String(x || '0').replace(/,/g, ''));
  return m ? Math.round(n(m[1]) * 1e8 + n(m[2]) * 1e4 + n(m[3])) : null;
};

/** 受付の文の「12月15日 17時まで」の時刻（「17時」「17時30分」）。書かれていなければ ''（制度のカードの札が、日付のすぐあとに置く） */
const timeOf = statusText => {
  const m = /(\d{1,2})時(?:(\d{1,2})分)?\s*まで/.exec(String(statusText || ''));
  if (!m || Number(m[1]) > 24) return '';
  return m[2] && Number(m[2]) ? `${Number(m[1])}時${Number(m[2])}分` : `${Number(m[1])}時`;
};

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
    budget: await getJson('budget/current.json'),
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

  // 締切の書き方（ひとつの形）と、日付の途中の折れ目
  {
    const grants = (data.jgrants && data.jgrants.items) || [];
    const calls = grants.filter(g => !g.procedure && g.end && g.end >= today);
    // Jグランツのカード：近い締切の補助金を1つと、10年より先の仮の締切の補助金（実データに無ければ、近い補助金を写して締切を100年先にしたものを作る）
    const near = calls.find(g => !forms.farDeadline(g.end, today));
    const farReal = calls.filter(g => forms.farDeadline(g.end, today));
    const farBuilt = farReal.length || !near ? null : { ...near, id: 'syn-far', title: `${near.title}（締切の遠い例）`, end: `${Number(today.slice(0, 4)) + 100}-03-31`, maxAmount: 2798000 };
    const farGrants = farReal.length ? farReal : farBuilt ? [farBuilt] : [];
    // 上限額が、100万円以上で、万円ちょうどでない補助金（四捨五入すると、記録の額とちがってしまうもの）を1つ
    const oddCap = calls.find(g => g.maxAmount >= 1e6 && g.maxAmount % 10000 !== 0 && !forms.farDeadline(g.end, today));
    console.log(`遠い仮の締切：${farReal.length ? `実データの ${farReal.map(g => `${g.id}（${g.end}）`).join('、')}` : farBuilt ? '実データに無いので、作った補助金（syn-far）' : 'なし'}`);
    /** 待ち受けに合ったものの題から、締切（Jグランツは終わりの日、制度は締切、動きは締切）。同じ題がいくつもあれば、どれか */
    const endsOf = new Map();
    const addEnd = (title, end, grant) => {
      if (!title) return;
      if (!endsOf.has(title)) endsOf.set(title, []);
      endsOf.get(title).push({ end: end || null, grant });
    };
    for (const g of [...grants, ...(farBuilt ? [farBuilt] : [])]) addEnd(g.title, g.end, true);
    for (const p of data.programs) addEnd(p.name, p.deadline, false);
    for (const u of data.updates.items) addEnd(u.title, u.deadline, false);
    // 遠い仮の締切の言い方は、Jグランツの補助金だけ（記載のもとを名指す）
    const wantDue = ({ end, grant }) => (!end ? null : grant && forms.farDeadline(end, today) ? `締切 定めなし（Jグランツの記載は${forms.dayText(end, today)}）` : forms.deadlineLabel(end, today));
    const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);

    for (const width of NARROW_WIDTHS) {
      const where = `${width} 締切の書き方`;
      console.log(`== ${where} ==`);
      const { context, page, errors } = await newPage(browser, width, pin, watchSeed(data, today, seen, farGrants));
      if (farBuilt)
        await context.route('**/data/programs/jgrants.json', async route => {
          const res = await route.fetch();
          const j = await res.json();
          j.items = [...j.items, farBuilt];
          return route.fulfill({ response: res, json: j });
        });

      // 制度をさがす：制度のカードの締切の札（たたんだ一覧も開く）
      await arrive(F, page, 'find', 'find', null);
      await page.evaluate(() => document.querySelectorAll('#main details:not([open])').forEach(d => d.setAttribute('open', '')));
      const chips = await page.$$eval('#v-find .fd-card', as =>
        as
          .map(a => {
            const d = a.querySelector('.prog-top .fd-due');
            return d && !d.classList.contains('closed') && !d.classList.contains('past') ? { id: a.id.slice(5), t: d.textContent.replace(/\s+/g, ' ').trim() } : null;
          })
          .filter(Boolean)
      );
      const byProg = new Map(data.programs.map(p => [p.id, p]));
      const chipBad = chips.filter(c => {
        const p = byProg.get(c.id);
        if (!p || !p.deadline) return true;
        const n = forms.daysBetween(today, p.deadline);
        return c.t.replace(/ /g, '') !== `${forms.leftText(n)}${forms.deadlineDayLabel(p.deadline, today, timeOf(p.statusText))}`.replace(/ /g, '');
      });
      check(where, `制度のカードの締切の札は、大きな「あとN日」の横に「締切 12月25日（金）」（時刻があれば、そのあとに）。「…まで」とは書かない（${chips.length}枚）`, chips.length > 0 && chipBad.length === 0, { chipBad: chipBad.slice(0, 4), sample: chips.slice(0, 2) });
      const chipSplit = await splitDates(page, '#v-find .fd-card .prog-top .fd-due');
      check(where, '制度のカードの締切の札：日付が途中で折れない', chipSplit.length === 0, chipSplit.slice(0, 4));

      // Jグランツのカード（1枚を開く番地）：締切の欄
      /** カードの上限額（さがすの行とくらべる）：補助金の id → 「上限 279.8万円」（記載がなければ ''） */
      const cardCap = new Map();
      const probed = [...(near ? [near] : []), ...farGrants, ...(oddCap && oddCap !== near ? [oddCap] : [])];
      for (const g of probed) {
        const far = forms.farDeadline(g.end, today);
        await arrive(F, page, 'find/' + encodeURIComponent(g.id), 'find', `[id="jg-${g.id}"]`);
        const card = await page.$eval(`[id="jg-${g.id}"]`, a => {
          const row = [...a.querySelectorAll('.prog-dl > div')].find(d => (d.querySelector('dt') || {}).textContent === '締切');
          // 締切そのもの（公式の説明の日にした補助金の、下にたたんだもとの文は除く）
          const dd = row ? row.querySelector('dd').cloneNode(true) : null;
          if (dd) for (const x of dd.querySelectorAll('.fd-fold, .fd-pane')) x.remove();
          return {
            due: dd ? dd.textContent.replace(/\s+/g, ' ').trim() : null,
            st: ((a.querySelector('.prog-top .st') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
            amt: ((a.querySelector('.prog-amt') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
            // 締切のウォッチのボタン（押したかどうかで名前が変わる。待ち受けの種にした補助金は「ウォッチ中」）
            watch: !!a.querySelector('.prog-act button[aria-pressed]')
          };
        });
        const want = far ? `定めなし（Jグランツの記載は${forms.dayText(g.end, today)}）` : forms.deadlineLabel(g.end, today).replace(/^締切 /, '');
        check(
          where,
          far
            ? `Jグランツのカード（${g.id}、${g.end}）：10年より先の仮の締切は「定めなし」と記載の日付。あと何日かを数えず、締切のウォッチを置かない`
            : `Jグランツのカード（${g.id}）：締切の欄は「締切」と「12月21日（月）・あと16日」`,
          card.due === want && (far ? !card.watch : card.watch),
          { card, want }
        );
        // 受付の札は状態だけ（受付前だけは、始まる日）。締切は「締切」の欄だけが言う（1枚のカードに、締切を2つの形で書かない）
        const wantSt = g.start && g.start > today ? `受付前 ・ ${forms.dayText(g.start, today)}から` : null;
        check(where, `Jグランツのカード（${g.id}）：受付の札は状態だけで、締切の日付を書かない`, wantSt ? card.st === wantSt : ['受付中', '依頼済みの人だけ', '受付終了'].includes(card.st), { st: card.st, wantSt });
        const capYen = yenOf(card.amt);
        cardCap.set(g.id, capYen === null ? '' : /上限 [\d,.億万]+円/.exec(card.amt)[0]);
        check(where, `Jグランツのカード（${g.id}）：上限額は、記録の額どおり（切り上げない）`, capYen === (g.maxAmount > 0 ? g.maxAmount : null), { amt: card.amt, maxAmount: g.maxAmount });
        const split = await splitDates(page, `[id="jg-${g.id}"] .prog-dl dd`);
        check(where, `Jグランツのカード（${g.id}）：締切の日付が途中で折れない`, split.length === 0, split);
      }

      // さがす：同じ補助金の行（題でさがす）。締切と上限額は、カードと同じ文字
      for (const g of probed) {
        const far = forms.farDeadline(g.end, today);
        await arrive(F, page, 'search/q=' + encodeURIComponent(g.title.slice(0, 40)), 'search', null);
        const sel = `#v-search a.sx-row[href="#find/${encodeURIComponent(g.id)}"]`;
        // 題の書き出しが同じ補助金がいくつもあるときは、残りの行も開く
        for (let i = 0; i < 10 && !(await page.locator(sel).count()); i++) {
          const more = page.locator('#v-search section:has(a.sx-row[href^="#find/"]) button.sx-more').first();
          if (!(await more.count())) break;
          await more.click();
          await F.settle(page);
        }
        const row = (await page.locator(sel).count())
          ? await page.$eval(sel, a => {
              const t = a.querySelector('.sx-date');
              const shown = t ? [...t.childNodes].filter(n => !(n.classList && n.classList.contains('sr'))).map(n => n.textContent).join(' ') : '';
              const r = t ? t.getBoundingClientRect() : null;
              const main = a.querySelector('.sx-t').getBoundingClientRect();
              return {
                due: shown.replace(/\s+/g, ' ').trim(),
                c: (a.querySelector('.sx-c') || {}).textContent || '',
                inside: !r || (r.left >= a.getBoundingClientRect().left - 0.5 && r.right <= a.getBoundingClientRect().right + 0.5),
                titleW: Math.round(main.width)
              };
            })
          : null;
        const want = far ? `締切 定めなし（Jグランツの記載は${forms.dayText(g.end, today)}）` : forms.deadlineLabel(g.end, today);
        check(
          where,
          far ? `さがすの行（${g.id}、${g.end}）：10年より先の仮の締切は、カードと同じ「定めなし」と記載の日付。あと何日かを数えない` : `さがすの行（${g.id}）：締切は、カードと同じ「締切 12月21日（月）・あと16日」`,
          !!row && row.due === want && row.inside,
          { row, want }
        );
        check(where, `さがすの行（${g.id}）：上限額は、カードと同じ文字で、記録の額どおり（切り上げない）`, !!row && (cardCap.get(g.id) ? row.c.includes(cardCap.get(g.id)) : !row.c.includes('上限')) && yenOf(row.c) === (g.maxAmount > 0 ? g.maxAmount : null), {
          row,
          card: cardCap.get(g.id),
          maxAmount: g.maxAmount
        });
        const split = await splitDates(page, `${sel} .sx-date`);
        check(where, `さがすの行（${g.id}）：締切の日付が途中で折れない`, split.length === 0, split);
        if (SHOTS && far) {
          fs.mkdirSync(SHOTS, { recursive: true });
          if (row) await page.locator(sel).screenshot({ path: path.join(SHOTS, `dates-forms-${width}-search-far-${g.id}.png`) });
        }
      }

      // ウォッチ：前に置いた、遠い仮の締切（いまは新しく置けない。この端末に残っていることがある）
      if (farGrants.length) {
        await arrive(F, page, 'watch', 'watch', `[id="wd-jg:${farGrants[0].id}"]`);
        for (const g of farGrants) {
          const sel = `[id="wd-jg:${g.id}"]`;
          const row = await page.$eval(sel, d => ({
            left: d.querySelector('.wd-left').textContent.replace(/\s+/g, ''),
            m: d.querySelector('.w-row-m').textContent.replace(/\s+/g, ' ').trim(),
            bar: !!d.querySelector('.wd-bar')
          }));
          const want = `締切 定めなし（Jグランツの記載は${forms.dayText(g.end, today)}）`;
          check(where, `ウォッチの締切（${g.id}、${g.end}）：前に置いた、10年より先の仮の締切は「定めなし」と記載の日付。あと何日かと、近さの棒を出さない`, row.left === '定めなし' && row.m.startsWith(want) && !/あと\d/.test(row.left + row.m) && !row.bar, { row, want });
          const split = await splitDates(page, `${sel} .w-row-m`);
          check(where, `ウォッチの締切（${g.id}）：日付が途中で折れない`, split.length === 0, split);
          if (SHOTS) {
            fs.mkdirSync(SHOTS, { recursive: true });
            await page.locator(sel).screenshot({ path: path.join(SHOTS, `dates-forms-${width}-watch-far-${g.id}.png`) });
          }
        }
      }

      // ウォッチ：待ち受け（「補助金」）に合ったものの行（「ほかのN件も見る」を開いて、どの行も）
      await arrive(F, page, 'watch', 'watch', '#v-watch .whit');
      for (const b of await page.locator('#v-watch .w-row-a button[aria-expanded="false"]').all()) if (/ほかの\d+件も見る/.test((await b.textContent()) || '')) await b.click();
      await F.settle(page);
      const hits = await page.$$eval('#v-watch .whit', rows =>
        rows.map(r => {
          const lk = r.querySelector('.w-row-t .w-lk').cloneNode(true);
          for (const x of lk.querySelectorAll('.up-ai, .sr')) x.remove();
          const due = [...r.querySelectorAll('.w-row-m > span')].map(s => s.textContent.replace(/\s+/g, ' ').trim()).filter(t => t.startsWith('締切'));
          return { title: lk.textContent.replace(/\s+/g, ' ').trim(), due, watch: !!r.querySelector('button[aria-pressed]') };
        })
      );
      const hitBad = hits.filter(h => {
        const ends = endsOf.get(h.title);
        if (h.due.length > 1) return true;
        if (!ends) return !(h.due.length === 0 || /^締切 (?:\d{4}年)?\d{1,2}月\d{1,2}日（[日月火水木金土]）・(?:あと\d+日|きょうまで)$/.test(h.due[0]));
        return !ends.some(e => (wantDue(e) || null) === (h.due[0] || null));
      });
      check(where, `ウォッチの待ち受けに合ったものの行：締切は「締切 12月21日（月）・あと16日」（遠い仮の締切は「定めなし」で、あと何日かを数えない）（${hits.length}行）`, hits.length > 0 && hitBad.length === 0, { hitBad: hitBad.slice(0, 4), sample: hits.slice(0, 2) });
      const hitFar = hits.filter(h => h.due[0] && h.due[0].includes('定めなし'));
      check(where, 'ウォッチの待ち受けに合ったものの行：遠い仮の締切には、締切のウォッチを置かない', hitFar.every(h => !h.watch), hitFar);
      const hitSplit = await splitDates(page, '#v-watch .whit .w-row-m');
      check(where, 'ウォッチの待ち受けに合ったものの行：日付が途中で折れない', hitSplit.length === 0, hitSplit.slice(0, 4));

      // ホーム：締切と予定の締切の行（大きな「あとN日」の横は「締切 12月21日（月）」）。データの新しさと更新の日時は、日付の途中で折れない
      await arrive(F, page, 'home', 'home', '.hm-fy');
      const ag = await page.$$eval('#v-home .ag-row', rows =>
        rows.map(r => ({ left: r.querySelector('.ag-left').textContent.replace(/\s+/g, ''), m: r.querySelector('.ag-m').textContent.replace(/\s+/g, ' ').trim() }))
      );
      const agDue = ag.filter(r => r.m.startsWith('締切'));
      const agBad = agDue.filter(r => {
        const n = r.left === 'きょう' ? 0 : Number((/^あと(\d+)日$/.exec(r.left) || [])[1]);
        if (!Number.isInteger(n)) return true;
        const want = forms.deadlineDayLabel(addDays(today, n), today);
        return !(r.m === want || r.m.startsWith(want + ' ・ '));
      });
      check(where, `ホームの締切と予定：締切の行は、大きな「あとN日」の横に「締切 12月21日（月）」（${agDue.length}行）`, agBad.length === 0, { agBad, ag: ag.slice(0, 3) });
      const homeSplit = await splitDates(page, '#v-home .home-asof, #v-home .home-fresh li, #v-home .ag-m');
      check(where, 'ホーム：更新の日時・データの新しさ・締切と予定の日付が、途中で折れない', homeSplit.length === 0, homeSplit.slice(0, 4));

      // このサイトについて：情報源の札と直近の収集（たたんだ説明も開く）
      await arrive(F, page, 'about', 'about', null);
      await page.evaluate(() => document.querySelectorAll('#main details:not([open])').forEach(d => d.setAttribute('open', '')));
      await F.settle(page);
      const aboutDates = await page.$$eval('#v-about .src-meta, #v-about .about-runs li', es => es.filter(e => /\d{1,2}月\d{1,2}日/.test(e.textContent)).length);
      const aboutSplit = await splitDates(page, '#v-about .src-meta, #v-about .about-runs li');
      check(where, `このサイトについて：情報源の札と直近の収集の日付が、途中で折れない（日付のある行 ${aboutDates}）`, aboutDates > 0 && aboutSplit.length === 0, aboutSplit.slice(0, 6));
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `dates-forms-${width}-about.png`), fullPage: false });
      }
      check(where, 'コンソールにエラーが無い', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 時計を3日・40日進めたホーム：最初の画面に、集めた日時の古さ
  const at = data.updates.generatedAt;
  for (const days of [3, 40]) {
    for (const width of NARROW_WIDTHS) {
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
