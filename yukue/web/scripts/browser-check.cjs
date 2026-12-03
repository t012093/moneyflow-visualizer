/**
 * ビルドした画面を、実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   npm run browser-check
 *
 * Playwright はこのパッケージの依存には入れていない。別に用意する
 * （npm install --no-save playwright && npx playwright install chromium。ほかの場所にあるなら NODE_PATH で指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める。止めたことで出るエラーは別に数える）
 *   ・どの画面でも、ページが横にはみ出さない
 *   ・流れ図：2段の内訳（分野と内訳）に進める／説明の欄の順と出典のリンク／事業の一覧（主要経費のある内訳だけ）／えらんだ項目とアドレス・戻る／単位と表の切り替え／強調
 *   ・「例でためす」で、あなたに合う制度の一覧が変わる
 *   ・申請の準備の4つの段階が進む
 *   ・チャットが質問の例に答え、画面を動かす
 *   ・政策の動き（キーワード、すべての発表、もっと見る、締切、正式な名前、リンク、資料と資料のポイント）と、Jグランツの一覧
 *   ・ウォッチ：はじめの一歩（候補の案件・待ち受けの例）→ 案件を足して中身を開く → 待ち受けを保存する
 *     → 制度をさがすで締切をウォッチする → 変化の数がナビ・ホーム・ウォッチでそろう → 「確認しました」で0件
 *     → 読み込み直しても残る → マイページで、すべて消す。案件のファイル（matters.json）が無いときも
 *   ・ウォッチは、ほかの幅（320・600・760・919・920・1100・1125・1150・1180・1240px）でも、はみ出さず、ヘッダーが重ならず、ナビのことばが途中で折れない
 *   ・ウォッチの締切（時計を動かして。締切より前に済ませる手順の期限のある制度のデータから、期限の前日・当日・翌日、締切の当日・翌日）：
 *     期限の前は、期限まであと何日かを大きく、何がいつまでかの札と締切。期限を過ぎたら「あと何日」と言わず、受付中の札のあとに並べ、
 *     制度のカードと同じ注意の文。前回からの変化・ホームの行・チャットの答え・待ち受けに合った行も、同じ日とことば。札の題から制度のカードを開く
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.YUKUE_SHOTS || '';
const VIEWS = ['home', 'flow', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about'];
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 }
];
const SCHEMES = ['light', 'dark'];

const failures = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}

/** 画面と同じ決まり：その分野の、直近14日で重要度の高い動き（同じなら新しい順）。足りなければ前のものを足す */
function pickByTheme(items, theme, count, today, days = 14) {
  const pool = items.filter(u => !u.noise && u.theme === theme);
  const byWeight = (a, b) => b.importance - a.importance || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const age = u => Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(u.date + 'T00:00:00Z')) / 86400000);
  const recent = pool.filter(u => age(u) <= days).sort(byWeight);
  if (recent.length >= count) return recent.slice(0, count);
  return [...recent, ...pool.filter(u => age(u) > days).sort(byWeight)].slice(0, count);
}

/** 画面と同じ決まり：動いている（最後の段階の前で、撤回・廃案になっていない）案件か */
const STOPPED = /撤回|廃案/;
const isMovingMatter = m => m.cur < m.steps.length - 1 && !m.events.some(e => STOPPED.test(e.text || ''));

/** matters.json の、はじめの一歩に出す候補（top の付いた、動いている案件。6件まで） */
function fileTopIds(file) {
  return file.items.filter(m => m.top && isMovingMatter(m)).slice(0, 6).map(m => m.id);
}

/**
 * matters.json が無いときの候補：段階の付いた議案と、人が書いた動きのうち、
 * 中身が決まっていく途中（公布の前）で、重要度が70以上のもの。新しい順に6件まで
 */
function derivedTopIds(items) {
  const isBill = u => u.sourceId === 'shugiin' || u.id.startsWith('gian:');
  const out = [];
  for (const u of items) {
    if (!u || u.noise || !u.stage || !u.stage.steps || !u.stage.steps.length) continue;
    const curated = u.sourceId === 'curated' || u.enriched === 'curated';
    if (!isBill(u) && !(curated && u.type !== 'news')) continue;
    const steps = u.stage.steps;
    const cur = Math.min(steps.length - 1, Math.max(0, Math.round(u.stage.index)));
    const label = (u.stage.label || '').trim();
    const first = (/^.+?。/.exec(u.summary || '') || [u.summary || ''])[0];
    const text = isBill(u) && label ? label : first.trim() || u.title;
    const moving = cur < steps.length - 1 && !STOPPED.test(text);
    const pub = steps.indexOf('公布');
    if (moving && (pub < 0 || cur < pub) && u.importance >= 70 && !STOPPED.test(label)) out.push(u);
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1));
  return out.slice(0, 6).map(u => u.id);
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
const daysUntil = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);

const jst = iso => {
  const d = new Date(Date.parse(iso) + 9 * 3600 * 1000);
  const ymd = d.toISOString().slice(0, 10);
  return { ymd, date: ymd.replace(/-/g, '.'), dow: '日月火水木金土'[d.getUTCDay()], time: d.toISOString().slice(11, 16) };
};
const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

async function run() {
  const data = {
    budget: await getJson('budget/fy2026.json'),
    updates: await getJson('updates/latest.json'),
    programs: await getJson('programs/curated.json'),
    briefing: await getJson('briefing.json').catch(() => null),
    jgrants: await getJson('programs/jgrants.json').catch(() => ({ items: [] })),
    run: await getJson('runs/latest.json').catch(() => null),
    matters: await getJson('matters.json').catch(() => null)
  };
  const today = todayJst();
  const visible = data.updates.items.filter(u => !u.noise);
  const noise = data.updates.items.length - visible.length;
  console.log(
    `data: updates ${data.updates.items.length}（noise ${noise}）, jgrants ${data.jgrants.items.length}, sources ${data.run ? data.run.sources.length : '-'}, today(JST) ${today}`
  );

  const browser = await chromium.launch();
  const summary = [];

  for (const size of SIZES) {
    for (const scheme of SCHEMES) {
      const where = `${size.name}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        colorScheme: scheme,
        deviceScaleFactor: 1,
        locale: 'ja-JP',
        permissions: ['clipboard-read', 'clipboard-write']
      });
      const blocked = new Set();
      await context.route('**/*', route => {
        const url = route.request().url();
        if (url.startsWith(BASE)) return route.continue();
        blocked.add(url);
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      const blockedErrors = [];
      page.on('console', m => {
        if (m.type() !== 'error' && m.type() !== 'warning') return;
        const url = m.location().url || '';
        if (m.type() === 'error' && blocked.has(url)) blockedErrors.push(url);
        else errors.push(`${m.type()}: ${m.text()} ${url}`);
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));

      const shot = async name => {
        if (!SHOTS) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `${name}-${size.name}-${scheme}.png`), fullPage: true });
      };
      const go = async view => {
        await page.evaluate(v => {
          window.location.hash = v;
        }, view);
        await page.waitForSelector(`section.view[data-view="${view}"]`);
        await page.waitForTimeout(120);
      };
      /** ページ全体が横にはみ出していないか */
      const noOverflow = async label => {
        const m = await page.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
          win: window.innerWidth
        }));
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
      };
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      const isOverlay = size.width < 1180;
      const openDock = async () => {
        if (await page.locator('#shell.dock-open').count()) return;
        if (size.width < 760) await page.click('.tabbar button');
        else await page.click('.hdr .btn-ai');
        await page.waitForSelector('#shell.dock-open');
      };
      const closeDock = async () => {
        if (!(await page.locator('#shell.dock-open').count())) return;
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      };
      /** ヘッダーが伝える、ウォッチの変化の数（920px からはナビの数字、狭い画面は目のアイコンの点と読み上げの名前）。食い違えば -1 */
      const headerCount = async () => {
        if (size.width >= 920) {
          const pill = page.locator('.hdr .nav a[href="#watch"] .nav-n');
          return (await pill.count()) ? parseInt(await pill.innerText(), 10) : 0;
        }
        const eye = page.locator('.hdr a.hdr-link[href="#watch"]');
        const m = /（(\d+)件の変化）/.exec((await eye.getAttribute('aria-label')) || '');
        const dot = await eye.locator('.nav-dot').count();
        return m && dot ? Number(m[1]) : m || dot ? -1 : 0;
      };

      /* ---------- 読み込みと、すべての画面 ---------- */
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      check(where, 'データはビルドに埋め込まず、あとから読み込む', (await page.content()).includes('<div id="root">'), undefined);
      const tokens = await page.evaluate(() => {
        const cs = getComputedStyle(document.documentElement);
        return { plane: cs.getPropertyValue('--plane').trim(), bg: getComputedStyle(document.body).backgroundColor };
      });
      check(where, '配色のトークン', tokens.plane === (scheme === 'dark' ? '#0c1018' : '#f2f4f8'), tokens);
      check(where, '背景色', tokens.bg === (scheme === 'dark' ? 'rgb(12, 16, 24)' : 'rgb(242, 244, 248)'), tokens);

      if (isOverlay) await closeDock();
      for (const v of VIEWS) {
        await go(v);
        await noOverflow(v);
        const cur = await page.evaluate(() => [...document.querySelectorAll('.view')].map(s => s.getAttribute('data-view')));
        check(where, `画面は1つだけ出す：${v}`, cur.length === 1 && cur[0] === v, cur);
        await shot(v);
      }
      // 「AIに聞く」を開いた状態でも、はみ出さない
      await openDock();
      for (const v of ['home', 'flow', 'find']) {
        if (isOverlay) await closeDock();
        await go(v);
        await openDock();
        await noOverflow(`${v}（AIに聞くを開く）`);
      }
      if (isOverlay) {
        const lock = await page.evaluate(() => document.body.style.overflow);
        check(where, 'かぶせて開いているあいだは、うしろをスクロールさせない', lock === 'hidden', lock);
        check(where, 'うしろを覆う幕が出る', await page.locator('.scrim').isVisible(), undefined);
        await page.keyboard.press('Escape');
        await page.waitForSelector('#shell:not(.dock-open)');
        check(where, 'Esc で閉じる', (await page.evaluate(() => document.body.style.overflow)) === '', undefined);
      }

      /* ---------- ホーム ---------- */
      await go('home');
      const stamp = jst(data.updates.generatedAt);
      const eyebrow = await text('.brief .eyebrow');
      check(where, '更新の日時は日本時間', eyebrow === `${stamp.date} ${stamp.dow} ・ ${stamp.time} 更新`, { eyebrow, stamp });
      const ids = new Set(data.updates.items.map(u => u.id));
      const briefExpected = data.briefing ? [...new Set(data.briefing.items.map(i => i.id).filter(id => ids.has(id)))].slice(0, 5).length : 0;
      const briefShown = await count('.brief-item');
      check(where, 'きょうの動きは briefing.json から', briefExpected ? briefShown === briefExpected : briefShown <= 3, { briefShown, briefExpected });
      const aiTag = await count('.brief-foot .tag');
      check(where, '「AI要約」の印は、AIがまとめたときだけ', aiTag === (data.briefing && data.briefing.method === 'ai' && briefShown ? 1 : 0), aiTag);
      // はじめての人は、何もウォッチしていない（あらかじめ置いたものはない）
      const watchHome = page.locator('.home-low section').nth(0);
      check(where, 'ホーム：「ウォッチ中の動き」', (await watchHome.locator('.sec-h').innerText()).startsWith('ウォッチ中の動き'), await watchHome.locator('.sec-h').innerText());
      check(where, 'ホーム：はじめての人には、ウォッチの始め方を出す', (await watchHome.locator('.row').count()) === 0 && (await watchHome.locator('.empty a[href="#watch"]').innerText()) === 'ウォッチを始める', undefined);
      check(where, 'ホーム：追っている分野は、まだない', (await watchHome.locator('.home-follow .chip').count()) === 0, undefined);
      const agenda = await page.locator('.home-low section').nth(1).locator('.row').count();
      check(where, 'これからの予定は6件まで', agenda >= 1 && agenda <= 6, agenda);
      const whens = await page.locator('.home-low section').nth(1).locator('.row .row-d').allInnerTexts();
      check(where, 'これからの予定に日付がある', whens.every(w => w.trim().length > 0), whens);
      check(where, 'ホームの図', (await count('#v-home svg.fl g.nd')) === data.budget.src.length + 1 + data.budget.use.length, undefined);
      check(where, '「試作版」の帯や題名がない', (await count('.sample-note')) === 0 && !(await page.title()).includes('試作') && !(await page.locator('#main').innerText()).includes('試作版'), await page.title());

      /* ---------- お金の流れ ---------- */
      await go('flow');
      const fyb = data.budget.fy;
      const sourceById = new Map((data.budget.sources || []).map(s => [s.id, s]));
      const hashNow = () => page.evaluate(() => location.hash);
      const pctText = v => ((v / fyb.total) * 100).toFixed(1) + '%';
      const choText = v => (v >= 1 ? (Math.round(v * 10) / 10).toFixed(1) + '兆円' : Math.round(v * 10000).toLocaleString('ja-JP') + '億円');
      /** 画面と同じ決まり：説明の見出し（名前に正式な名前を添える。名前に説明を足しただけの正式名は、それを見出しにする） */
      const titleOf = u => (u.long && u.long.startsWith(u.name + '（') ? u.long : u.long && u.long !== u.name ? `${u.name}（${u.long}）` : u.name);
      const rootNodes = data.budget.src.length + 1 + data.budget.use.length;
      check(where, '全体の図：項目の数', (await count('#v-flow svg.fl g.nd')) === rootNodes, await count('#v-flow svg.fl g.nd'));
      check(where, '全体の図：帯の数', (await count('#v-flow svg.fl path.rib')) === data.budget.src.length + data.budget.use.length, undefined);
      const fills = await page.evaluate(() =>
        [...document.querySelectorAll('#v-flow svg.fl path.rib')].map(p => getComputedStyle(p).fill).filter(f => !f || f === 'rgb(0, 0, 0)' || f === 'none')
      );
      check(where, '帯の色は CSS の変数から決まる（黒や無色にならない）', fills.length === 0, fills);
      const first = data.budget.use[0];
      check(where, '最初は、いちばん上の使いみちをえらんでいる', (await text('.sel-bar b')) === first.name, await text('.sel-bar b'));
      await page.waitForFunction(id => location.hash === '#flow/' + id, first.id);
      check(where, 'アドレス：#flow だけで来ても、えらんでいる項目がアドレスに付く', (await hashNow()) === `#flow/${first.id}`, await hashNow());
      check(where, 'えらんだ項目と帯の印', (await count('#v-flow g.nd.sel')) === 1 && (await count('#v-flow path.rib.sel')) === 1, undefined);
      const relTitles = (await page.locator('.detail .d-sub:has-text("関連する動き") ~ button .d-link-t').allInnerTexts()).map(t => t.trim());
      const relWant = pickByTheme(data.updates.items, first.theme, 2, today).map(u => u.title.trim());
      check(where, '関連する動き：直近14日で重要度の高い動きを出す', JSON.stringify(relTitles) === JSON.stringify(relWant), { relTitles, relWant });
      // 説明の欄の順：名前 → 金額 → 推移 → 説明 → 出典 → 関連する動き
      const panelOrder = await page.evaluate(() => {
        const d = document.querySelector('#v-flow .detail');
        const at = sel => {
          const el = d.querySelector(sel);
          return el ? [...d.querySelectorAll('*')].indexOf(el) : -1;
        };
        const rel = [...d.querySelectorAll('.d-sub')].find(e => e.textContent.startsWith('関連する動き'));
        return [at('.d-h1'), at('.fv-amt'), at('svg.trend'), at('.d-desc'), at('.fv-src'), rel ? [...d.querySelectorAll('*')].indexOf(rel) : -1];
      });
      check(where, '説明の欄の順（名前・金額・推移・説明・出典・関連する動き）', panelOrder.every(i => i >= 0) && panelOrder.every((v, i) => i === 0 || v > panelOrder[i - 1]), panelOrder);
      check(where, '分野の説明の見出しに、正式な名前を添える', (await text('.detail .d-h1')) === titleOf(first), await text('.detail .d-h1'));
      check(where, '金額を大きく、全体の割合と1人あたりを添える', (await text('.detail .fv-amt')).replace(/\s+/g, '') === choText(first.v) && (await text('.detail .fv-amt-sub')).includes(pctText(first.v)) && (await text('.detail .fv-amt-sub')).includes('1人あたり'), await text('.detail .fv-amt-sub'));
      const firstSrc = sourceById.get(first.src);
      const srcLink = page.locator('.detail .fv-src a').first();
      check(where, '出典：資料の名前のリンク（新しいタブ）と、資料の中の場所', !!firstSrc && (await srcLink.getAttribute('href')) === firstSrc.url && (await srcLink.getAttribute('target')) === '_blank' && (await srcLink.innerText()).includes(firstSrc.name.slice(0, 12)) && (await text('.detail .fv-where')).length > 4, firstSrc && firstSrc.id);
      check(where, '「サンプル」ということばを出さない', !/サンプル|sample/i.test(await page.locator('#v-flow').innerText()), undefined);
      check(where, '数字の扱いの説明はたたんである', (await count('#v-flow .flow-card details.fv-fold')) === 1 && (await count('#v-flow .flow-card details.fv-fold[open]')) === 0, undefined);

      // 内訳に進む（ボタン）。いちばん大きい内訳をえらび、アドレスはその内訳
      await page.click('.sel-bar .btn');
      await page.waitForSelector('.crumb button');
      const drill = first.drill.items;
      const largest = drill.reduce((a, b) => (b.v > a.v ? b : a));
      check(where, '内訳の図：2段だけ（分野と内訳）', (await count('#v-flow svg.fl g.nd')) === 1 + drill.length, await count('#v-flow svg.fl g.nd'));
      const colh = await page.locator('#v-flow svg.fl text.colh').evaluateAll(els => els.map(e => e.textContent));
      // 内訳の列の割合は、分野の中の割合（狭い画面では分野の短い名前）
      const colhWant = [first.name, first.short || first.name].map(n => `分野,内訳（${n}の中の割合）`);
      check(where, '内訳の図：列の見出しは「分野」と「内訳（分野の中の割合）」', colhWant.includes(colh.join()), colh);
      // 広い画面では分野の柱にもラベルがある（先頭）。狭い画面では分野の名前と金額は図の上の見出しにある
      const lns = await page.locator('#v-flow g.nd text.lab .ln').evaluateAll(els => els.map(e => e.textContent));
      const itemNames = lns.length === drill.length + 1 ? lns.slice(1) : lns;
      check(where, '内訳の図：内訳の名前を省かずに出す', itemNames.join('|') === drill.map(i => i.name).join('|'), itemNames);
      const shares = await page.locator('#v-flow g.nd text.lab .ls').evaluateAll(els => els.map(e => e.textContent));
      check(where, '内訳の図：内訳の金額の横に、分野の中の割合', shares.length === drill.length && shares.every(s => /^\d+\.\d%$/.test(s)), shares);
      check(where, '内訳の図：階層の表示', (await text('.crumb .cur')) === first.name, await text('.crumb .cur'));
      const scaleText = (await text('#v-flow .fv-scale')).replace(/\s+/g, ' ');
      check(where, '内訳の見出し：分野が全体の中でどれくらいか（金額と割合）', scaleText.includes(first.name) && scaleText.includes(choText(first.v)) && scaleText.includes(pctText(first.v)), scaleText);
      check(where, 'アドレス：内訳を開くと、いちばん大きい内訳', (await hashNow()) === `#flow/${largest.id}` && (await text('.sel-bar b')) === largest.name, await hashNow());
      const scroll = await page.evaluate(() => {
        const el = document.querySelector('#v-flow .flow-scroll');
        return { sw: el.scrollWidth, cw: el.clientWidth };
      });
      check(where, '内訳の図は、横スクロールなしで入る', scroll.sw <= scroll.cw + 1 && (await count('.crumb-hint')) === 0, scroll);
      await noOverflow('flow（内訳）');
      await shot('flowdrill');
      // 内訳の項目をえらぶ → 説明が変わる・アドレスが変わる・事業の一覧が出る
      const withCats = drill.find(i => i.cats && i.cats.length);
      await page.locator(`#v-flow g.nd[aria-label^="${withCats.name} "]`).click();
      check(where, '内訳の項目をえらぶと、説明が変わる', (await text('.detail .d-h1')).startsWith(withCats.name), await text('.detail .d-h1'));
      check(where, 'アドレス：えらんだ内訳', (await hashNow()) === `#flow/${withCats.id}`, await hashNow());
      await page.waitForSelector('.detail .pjc .pjc-head, .detail .pjc .pj-fail', { timeout: 20000 });
      // 主要経費の名前は、たたんだ説明（数え方のちがい）の中にある
      const pjcNote = await page.locator('.detail .pjc-note').first().evaluate(el => el.textContent);
      check(where, '主要経費のある内訳には、その区分の事業の一覧', (await count('.detail .pjc-list a.pjc-row')) >= 1 && pjcNote.includes(`「${withCats.cats[0]}」`), undefined);
      check(where, '内訳には推移の図を出さない', (await count('.detail svg.trend')) === 0, undefined);
      const itemSrc = sourceById.get(withCats.src);
      check(where, '内訳の出典：資料のリンク', !!itemSrc && (await page.locator('.detail .fv-src a').first().getAttribute('href')) === itemSrc.url, undefined);
      // ブラウザーの「戻る」：内訳を開く前（全体の図で分野をえらんだところ）に戻る
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.crumb button'));
      check(where, '「戻る」で内訳から全体の図に戻る', (await hashNow()) === `#flow/${first.id}` && (await text('.sel-bar b')) === first.name, await hashNow());
      await page.goForward();
      await page.waitForSelector('.crumb button');
      check(where, '「進む」でまた内訳を開く（最後にえらんだ内訳）', (await text('.sel-bar b')) === withCats.name, await text('.sel-bar b'));
      // 全体に戻る
      await page.click('.crumb button');
      await page.waitForFunction(() => !document.querySelector('.crumb button'));
      check(where, '全体に戻る（開いていた分野をえらぶ）', (await text('.sel-bar b')) === first.name && (await hashNow()) === `#flow/${first.id}`, await text('.sel-bar b'));

      // 図の項目を2回押して内訳に進む（内訳のある2つめの使いみち）
      const second = data.budget.use.filter(u => u.drill && u.drill.items.length)[1];
      const node = page.locator(`#v-flow g.nd[aria-label^="${second.name} "]`);
      await node.click();
      check(where, '図の項目を押すとえらべる', (await text('.sel-bar b')) === second.name, await text('.sel-bar b'));
      check(where, 'アドレス：えらんだ項目', (await hashNow()) === `#flow/${second.id}`, await hashNow());
      check(where, '説明の見出し', (await text('.detail .d-h1')) === titleOf(second), await text('.detail .d-h1'));
      check(where, '推移の図', (await count('.detail svg.trend')) === (second.trend ? 1 : 0), undefined);
      await node.click();
      await page.waitForSelector('.crumb button');
      check(where, 'もう一度押すと内訳に進む', (await text('.crumb .cur')) === second.name, await text('.crumb .cur'));
      // 主要経費のない内訳（国債費）には、事業の一覧を出さない
      const noCats = second.drill.items.filter(i => !i.cats || !i.cats.length);
      for (const it of noCats.slice(0, 2)) {
        await page.locator(`#v-flow g.nd[aria-label^="${it.name} "]`).click();
        check(where, `主要経費のない内訳（${it.name}）には事業の一覧を出さない`, (await text('.detail .d-h1')).startsWith(it.name) && (await count('.detail .pjc, .detail .fv-pj')) === 0, undefined);
      }
      await page.click('.crumb button');
      await page.waitForFunction(() => !document.querySelector('.crumb button'));

      // 強調：ポインターとフォーカス
      await page.locator('#v-flow g.nd').first().hover();
      check(where, 'ポインターを合わせると強調する', (await count('#v-flow svg.fl.has-hi')) === 1 && (await count('#v-flow path.rib.hi')) === 1, undefined);
      check(where, '吹き出しを出す', await page.locator('.tip').isVisible(), undefined);
      await page.mouse.move(2, 2);
      check(where, 'ポインターを外すと戻る', (await count('#v-flow svg.fl.has-hi')) === 0 && !(await page.locator('.tip').isVisible()), undefined);
      await page.locator('#v-flow g.nd').nth(2).focus();
      check(where, 'フォーカスでも強調する', (await count('#v-flow svg.fl.has-hi')) === 1 && (await count('#v-flow g.nd.hi')) === 2, await count('#v-flow g.nd.hi'));
      await page.keyboard.press('Enter');
      check(where, 'Enter でえらべる', (await text('.sel-bar b')) === data.budget.src[2].name, await text('.sel-bar b'));
      check(where, 'アドレス：キーボードでえらんでも変わる', (await hashNow()) === `#flow/${data.budget.src[2].id}`, await hashNow());
      await page.evaluate(() => document.activeElement && document.activeElement.blur());

      // 単位と表
      const labelOf = () => page.locator('#v-flow g.nd text.lab .lv').first().innerHTML();
      const choLabel = await labelOf();
      await page.click('#v-flow .seg button:has-text("1人あたり")');
      const pcLabel = await labelOf();
      check(where, '単位：1人あたり', /^約[\d.,]+万円$/.test(pcLabel) || /^約[\d.,]+万$/.test(pcLabel), pcLabel);
      check(where, '単位の説明が図の下に出る', (await text('.flow-card .cap')).includes('1人あたり＝'), undefined);
      await noOverflow('flow（1人あたり）');
      await page.click('#v-flow .seg button:has-text("1万円のうち")');
      check(where, '単位：1万円のうち', /^[\d.,]+円$/.test(await labelOf()), await labelOf());
      await noOverflow('flow（1万円のうち）');
      await page.click('#v-flow .seg button:has-text("兆円")');
      check(where, '単位：兆円に戻る', (await labelOf()) === choLabel, await labelOf());
      await page.click('#v-flow .seg button:has-text("表")');
      check(where, '表：行の数（1項目1行と、まとまりの見出し）', (await count('#v-flow table.tbl tbody tr')) === rootNodes + 3, await count('#v-flow table.tbl tbody tr'));
      const fnHrefs = await page.locator('#v-flow table.tbl .fv-fn a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
      const known = new Set([...sourceById.values()].map(s => s.url));
      check(where, '表：どの行にも出典の番号（新しいタブで資料を開く）', (await count('#v-flow table.tbl tbody tr:not(.grp)')) <= fnHrefs.length && fnHrefs.every(([h, t]) => known.has(h) && t === '_blank'), fnHrefs.slice(0, 3));
      await page.locator(`#v-flow table.tbl .fv-row:has-text("${second.name}")`).click();
      check(where, '表：行の名前を押すとえらべる（アドレスも）', (await text('.sel-bar b')) === second.name && (await hashNow()) === `#flow/${second.id}`, await hashNow());
      await noOverflow('flow（表）');
      await page.click('#v-flow .seg button:has-text("流れ")');
      check(where, '流れに戻る', (await count('#v-flow svg.fl')) === 1, undefined);

      // 項目を指すアドレスで来たとき：その内訳の図を開き、えらんだ項目が画面に見える
      const deep = data.budget.use.find(u => u.id === 'infra') || second;
      const deepItem = deep.drill.items[0];
      await page.evaluate(h => {
        location.hash = h;
      }, 'flow/' + deepItem.id);
      await page.waitForSelector('#v-flow .crumb button');
      await page.waitForTimeout(900);
      check(where, '直接のアドレス：その内訳の図で、その項目をえらぶ', (await text('.crumb .cur')) === deep.name && (await text('.sel-bar b')) === deepItem.name, await text('.sel-bar b'));
      const seen = await page.locator('#v-flow g.nd.sel').evaluate(el => {
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, h: innerHeight };
      });
      check(where, '直接のアドレス：えらんだ項目が画面の中に見える', seen.top >= 0 && seen.bottom <= seen.h, seen);
      // 読み込み直して、知らない項目のアドレスで開く
      await page.goto('about:blank');
      await page.goto(BASE + '#flow/zzz-unknown');
      await page.waitForSelector('#v-flow');
      await page.waitForFunction(id => location.hash === '#flow/' + id, first.id);
      check(where, '知らない項目のアドレスは、最初の分野にそろえる', (await text('.sel-bar b')) === first.name, undefined);
      if (isOverlay) await closeDock();

      /* ---------- 政策の動き ---------- */
      await go('updates');
      check(where, '見出しの上の言葉（集めていない官報は書かない）', (await text('#v-updates .eyebrow')) === '毎日更新 ・ 各府省・国会・Jグランツから', await text('#v-updates .eyebrow'));
      const shownAtFirst = await count('.up');
      check(where, '最初に出すのは60件まで', shownAtFirst === Math.min(60, visible.length), { shownAtFirst, visible: visible.length });
      check(where, '「もっと見る」', (await count('.feed-more button')) === (visible.length > 60 ? 1 : 0), undefined);
      // 同じ日のなかは、重要度の高い順
      const byId = new Map(data.updates.items.map(u => [u.id, u]));
      const order = await page.evaluate(() => [...document.querySelectorAll('.up')].map(a => a.id.slice(3)));
      let sorted = true;
      for (let i = 1; i < order.length; i++) {
        const a = byId.get(order[i - 1]);
        const b = byId.get(order[i]);
        if (!a || !b || a.date < b.date || (a.date === b.date && a.importance < b.importance)) sorted = false;
      }
      check(where, '新しい日付が先、同じ日は重要度の高い順', sorted, order.slice(0, 5));
      check(where, 'ふだんは人事・入札・会見などを出さない', order.every(id => !byId.get(id).noise), undefined);
      const dayHeads = await page.locator('.day-h').allInnerTexts();
      const hasToday = visible.some(u => u.date === today);
      check(where, 'きょうの日付に「きょう」を付ける', dayHeads.some(h => h.startsWith('きょう')) === hasToday, dayHeads.slice(0, 3));
      if (visible.length > 60) {
        await page.click('.feed-more button');
        check(where, 'もっと見る：60件ずつふえる', (await count('.up')) === Math.min(120, visible.length), await count('.up'));
      }
      // すべての発表
      await page.locator('#upAll').check();
      const allShown = await count('.up');
      check(where, 'すべての発表を表示', allShown === Math.min(60, data.updates.items.length), allShown);
      if (noise > 0) {
        const all = await page.evaluate(() => [...document.querySelectorAll('.up')].map(a => a.id.slice(3)));
        check(where, 'すべての発表：人事などが混ざる（最初の60件のうち）', data.updates.items.length <= 60 ? all.some(id => byId.get(id).noise) : true, undefined);
      }
      await page.locator('#upAll').uncheck();
      // キーワード
      const sample = visible.find(u => u.ministry && u.ministry.length >= 3) || visible[0];
      const kw = sample.ministry || sample.title.slice(0, 4);
      await page.fill('#upQ', kw);
      const norm = s => s.normalize('NFKC').toLowerCase();
      const expected = visible.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm(kw))).length;
      check(where, `キーワード「${kw}」で絞る`, (await count('.up')) === Math.min(60, expected), { got: await count('.up'), expected });
      await page.fill('#upQ', 'このことばはどこにもないはず');
      check(where, '合うものがないときの表示', (await text('.feed')).includes('この条件に合う動きは、いまのところありません。'), undefined);
      await page.fill('#upQ', '');
      // 種類と分野
      for (const [chip, type] of [['法律', 'law'], ['発表', 'news']]) {
        await page.click(`#v-updates .chips[aria-label="種類"] button:has-text("${chip}")`);
        const n = visible.filter(u => u.type === type).length;
        check(where, `種類「${chip}」で絞る`, (await count('.up')) === Math.min(60, n), { got: await count('.up'), n });
      }
      await page.click('#v-updates .chips[aria-label="種類"] button:has-text("すべて")');
      await noOverflow('updates（絞り込みのあと）');

      // 開く：要点（qa）のある項目
      const withQa = visible.find(u => u.qa);
      if (withQa) {
        await page.fill('#upQ', withQa.title);
        await page.locator(`[id="up-${withQa.id}"] .up-h`).click();
        const body = page.locator(`[id="up-${withQa.id}"] .up-body`);
        check(where, '要点のある項目：何が変わる／だれに関係／いつから', (await body.locator('.qa div').count()) === 3, undefined);
        const qaBtns = (await body.locator('.up-acts .btn').allInnerTexts()).map(t => t.trim());
        check(where, '要点のある項目：ウォッチする と AIに聞く のボタン', qaBtns[0] === 'ウォッチする' && qaBtns.includes('AIに聞く'), qaBtns);
        const hrefs = await body.locator('a.srcl').evaluateAll(as => as.map(a => a.getAttribute('href')));
        const want = withQa.links.filter(l => l.url.startsWith('https://')).map(l => l.url);
        check(where, '一次情報のリンク', JSON.stringify(hrefs) === JSON.stringify(want), { hrefs, want });
        await page.fill('#upQ', '');
      }
      // 開く：要点のない項目（集めたままの発表）
      const noQa = visible.find(u => !u.qa && u.links.some(l => l.url.startsWith('https://')));
      if (noQa) {
        await page.fill('#upQ', noQa.title);
        await page.locator(`[id="up-${noQa.id}"] .up-h`).click();
        const body = page.locator(`[id="up-${noQa.id}"] .up-body`);
        // 要点のない項目にも「ウォッチする」（締切があれば「締切をウォッチ」）だけは出す
        const noQaBtns = (await body.locator('.up-acts .btn').allInnerTexts()).map(t => t.trim());
        const noQaWant = ['ウォッチする', ...(noQa.deadline && noQa.deadline >= today ? ['締切をウォッチ'] : [])];
        check(where, '要点のない項目：要点の枠は出さず、ボタンはウォッチだけ', (await body.locator('.qa').count()) === 0 && JSON.stringify(noQaBtns) === JSON.stringify(noQaWant), noQaBtns);
        check(where, '要点のない項目：一次情報を出す', (await body.locator('a.srcl').count()) === noQa.links.filter(l => l.url.startsWith('https://')).length, undefined);
        check(where, '要点のない項目：段階は、あるときだけ', (await body.locator('.src:has-text("段階：")').count()) === (noQa.stage ? 1 : 0), undefined);
        check(where, '要約は見出しの下に出ている', !noQa.summary || (await text(`[id="up-${noQa.id}"] .up-sum`)) === noQa.summary.trim(), undefined);
        await page.fill('#upQ', '');
      }
      // #:~:text= の付いたリンクは、そのまま
      const frag = visible.find(u => u.links.some(l => l.url.startsWith('https://') && l.url.includes('#:~:text=')));
      if (frag) {
        await page.fill('#upQ', frag.title);
        await page.locator(`[id="up-${frag.id}"] .up-h`).click();
        const hrefs = await page.locator(`[id="up-${frag.id}"] a.srcl`).evaluateAll(as => as.map(a => a.getAttribute('href')));
        const want = frag.links.filter(l => l.url.startsWith('https://')).map(l => l.url);
        check(where, '#:~:text= の付いたリンクは、書きかえずに出す', JSON.stringify(hrefs) === JSON.stringify(want), { hrefs, want });
        const attrs = await page.locator(`[id="up-${frag.id}"] a.srcl`).first().evaluate(a => [a.target, a.rel]);
        check(where, 'リンクは別のタブで開く', attrs[0] === '_blank' && attrs[1].includes('noopener'), attrs);
        await page.fill('#upQ', '');
      }
      // 正式な名前
      const formal = visible.find(u => u.originalTitle && u.originalTitle !== u.title);
      if (formal) {
        await page.fill('#upQ', formal.title);
        await page.locator(`[id="up-${formal.id}"] .up-h`).click();
        const body = await page.locator(`[id="up-${formal.id}"] .up-body`).innerText();
        check(where, '「正式な名前」を出す', body.includes(`正式な名前：${formal.originalTitle}`), body.slice(0, 120));
        check(where, '見出しは短い題のまま', (await text(`[id="up-${formal.id}"] .up-title`)) === formal.title, undefined);
        await page.fill('#upQ', '');
      }
      // 締切
      const due = visible.find(u => u.deadline && u.deadline >= today);
      if (due) {
        await page.fill('#upQ', due.title);
        const meta = await text(`[id="up-${due.id}"] .up-meta`);
        check(where, '締切を「あとN日」で出す', /締切 (\d+年)?\d+月\d+日（(あと\d+日|きょうまで)）/.test(meta), meta);
        await page.fill('#upQ', '');
      }
      const past = visible.find(u => u.deadline && u.deadline < today);
      if (past) {
        await page.fill('#upQ', past.title);
        const meta = await text(`[id="up-${past.id}"] .up-meta`);
        check(where, '過ぎた締切は出さない', !meta.includes('締切 '), meta);
        await page.fill('#upQ', '');
      }
      // AI要約の印
      const ai = visible.find(u => u.enriched === 'ai');
      const notAi = visible.find(u => u.enriched !== 'ai');
      for (const [u, want] of [[ai, 1], [notAi, 0]]) {
        if (!u) continue;
        await page.fill('#upQ', u.title);
        check(where, `「AI要約」の印（${u.enriched}）`, (await page.locator(`[id="up-${u.id}"] .up-meta .tag`).count()) === want, undefined);
        await page.fill('#upQ', '');
      }
      // ほかの画面から1件を開く（ホームの「きょうの動き」）
      await go('home');
      if (await count('.brief-item')) {
        await page.locator('.brief-item').first().click();
        await page.waitForSelector('section.view[data-view="updates"]');
        await page.waitForTimeout(700);
        const open = await page.evaluate(() => {
          const b = document.querySelector('.up-h[aria-expanded="true"]');
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, h: window.innerHeight };
        });
        check(where, 'ホームから1件を開くと、その件を開いて見える位置まで動く', !!open && open.bottom > 0 && open.top < open.h, open);
      }

      /* ---------- ウォッチ ---------- */
      {
        if (isOverlay) await closeDock();
        await go('watch');
        const W = '#v-watch';
        const firstText = await text(W);
        check(where, 'ウォッチ：はじめては「はじめに」を出し、変化の欄と数は出さない', (await count(`${W} .w-start`)) === 1 && (await count(`${W} .w-digest`)) === 0 && (await headerCount()) === 0, await headerCount());
        check(where, 'ウォッチ：何のための画面かを1文で', (await text(`${W} .w-start-p`)).includes('前回から動いたことを上にまとめて出します'), await text(`${W} .w-start-p`));
        check(where, 'ウォッチ：「サンプル」と書かない', !firstText.includes('サンプル'), undefined);
        check(
          where,
          'ウォッチ：あらかじめ置いたものはない',
          (await count(`${W} .wm`)) + (await count(`${W} .ws`)) + (await count(`${W} .wd`)) === 0 && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null,
          undefined
        );
        // 候補の案件：matters.json の top（無ければ、動きから組み立てた案件の top）
        const suggIds = await page.locator(`${W} .w-start button[id^="wa-"]`).evaluateAll(bs => bs.map(b => b.id.slice(3)));
        const topWant = data.matters ? fileTopIds(data.matters) : derivedTopIds(data.updates.items);
        check(where, 'ウォッチ：候補は、top の付いた動いている案件', suggIds.length > 0 && sameSet(suggIds, topWant), { suggIds, topWant });
        // 待ち受けの例：いまのデータで合うものがある2〜3件。合う数の多い順
        const examples = await page.locator(`${W} .w-start button.w-addc:not([id^="wa-"])`).evaluateAll(bs =>
          bs.map(b => [b.querySelector('span').textContent, Number((/^いま(\d+)件$/.exec(b.querySelector('small').textContent) || [0, 0])[1])])
        );
        check(
          where,
          'ウォッチ：待ち受けの例は2〜3件、いまのデータで合うものがある',
          examples.length >= 2 && examples.length <= 3 && examples.every(([p, n], i) => /^.+の補助金が出たら$/.test(p) && n > 0 && (i === 0 || examples[i - 1][1] >= n)),
          examples
        );
        await noOverflow('watch（はじめて）');
        await shot('watch-start');

        // 1. 候補の案件を足す → その案件まで動いて、フォーカスが移る
        const mid = suggIds[0];
        const mfile = data.matters ? data.matters.items.find(m => m.id === mid) : null;
        await page.click(`[id="wa-${mid}"]`);
        await page.waitForSelector(`[id="wm-${mid}"]`);
        await page.waitForTimeout(900);
        const card = `[id="wm-${mid}"]`;
        const pos = await page.evaluate(id => {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), h: innerHeight, focus: document.activeElement === el };
        }, `wm-${mid}`);
        check(where, 'ウォッチ：候補を押すと、足した案件まで動いて、フォーカスを移す', pos.top >= 0 && pos.top < pos.h * 0.7 && pos.focus, pos);
        check(where, 'ウォッチ：足すと「はじめに」は消え、前回からの変化の欄になる', (await count(`${W} .w-start`)) === 0 && (await count('#w-digest[aria-live="polite"]')) === 1, undefined);
        const trackSteps = await count(`${card} ol.life > li`);
        check(where, 'ウォッチ：案件の段階の線と「いま」', (mfile ? trackSteps === mfile.steps.length : trackSteps >= 1) && (await count(`${card} ol.life > li[aria-current="step"]`)) === 1, trackSteps);
        if (mfile && mfile.open && mfile.open.length) {
          const qchips = await page.locator(`${card} .tk-q .qchip`).evaluateAll(bs => bs.map(b => b.className.replace('qchip', '').trim()));
          check(where, 'ウォッチ：まだ決まっていないことを、段階の下に札で（塗り＝未定と発表、点線＝書かれていない）', JSON.stringify(qchips) === JSON.stringify(mfile.open.map(o => o.basis)), qchips);
        }
        // 2. 中身を開く
        const openBtn = page.locator(`${card} .wm-open`);
        check(where, 'ウォッチ：中身は、はじめは閉じている', (await openBtn.getAttribute('aria-expanded')) === 'false' && !(await page.locator(`[id="wlog-${mid}"]`).isVisible()), undefined);
        await openBtn.click();
        const more = await page.locator(`[id="wlog-${mid}"]`).innerText();
        check(
          where,
          'ウォッチ：開くと、内容・まだ決まっていないこと・次の節目・これまでの経過・ウォッチをやめる',
          (await openBtn.getAttribute('aria-expanded')) === 'true' && ['内容', 'まだ決まっていないこと', '次の節目', 'これまでの経過', 'ウォッチをやめる'].every(w => more.includes(w)),
          more.slice(0, 200)
        );
        if (mfile) check(where, 'ウォッチ：これまでの経過は、出来事の数だけ', (await count(`${card} .wm-ev > li`)) === mfile.events.length, await count(`${card} .wm-ev > li`));
        await noOverflow('watch（案件を開く）');

        // 3. 書いた言葉から、待ち受けを保存する（下書きの札を1つはずしてから）
        const [exPhrase, exHits] = examples[0] || ['GXの補助金が出たら', 0];
        await page.fill('#standInput', exPhrase);
        await page.press('#standInput', 'Enter');
        await page.waitForSelector(`${W} .w-draft`);
        const draftChips = page.locator(`${W} .w-draft .chips button`);
        const nChips = await draftChips.count();
        check(where, '待ち受け：書いた言葉を、条件の札にする', nChips >= 2, await page.locator(`${W} .w-draft`).innerText());
        check(where, '待ち受け：いま合うものの数（例の数と同じ）', (await text(`${W} .w-draft .cap`)) === `いまのデータで、この条件に合うものは${exHits}件です。`, await text(`${W} .w-draft .cap`));
        check(where, '待ち受け：下書きができたら「保存する」にフォーカス', (await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim())) === '保存する', undefined);
        const lastChip = await draftChips.last().getAttribute('aria-label');
        await draftChips.last().click();
        check(
          where,
          '待ち受け：札を押すと、その条件をはずす',
          (await draftChips.count()) === nChips - 1 && /をはずす$/.test(lastChip) && (await page.evaluate(() => !!document.activeElement.closest('.w-draft'))),
          lastChip
        );
        await page.click(`${W} .w-draft button:has-text("保存する")`);
        await page.waitForSelector(`${W} .ws`);
        await page.waitForTimeout(900);
        const ws = await page.evaluate(() => {
          const el = document.querySelector('#v-watch .ws');
          const r = el.getBoundingClientRect();
          return { id: el.id, top: Math.round(r.top), h: innerHeight, focus: document.activeElement === el, text: el.innerText };
        });
        check(where, '待ち受け：保存すると、その待ち受けまで動いて、フォーカスを移す', ws.focus && ws.top >= 0 && ws.top < ws.h * 0.7, { top: ws.top, h: ws.h, focus: ws.focus });
        const whys = await page.locator(`[id="${ws.id}"] .whit .w-why`).allInnerTexts();
        check(where, '待ち受け：いま合うものと、合った理由', /いま合うもの \d+件/.test(ws.text) && whys.length >= 1 && whys.every(w => w.trim().length > 0), whys.slice(0, 2));
        const savedW = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
        check(where, '待ち受け：この端末に保存する（yukue.watch）', !!savedW && savedW.conds.length === 1 && savedW.matters.length === 1 && savedW.matters[0].id === mid, savedW && savedW.conds);

        // 4. 制度をさがす（Jグランツ）で、締切をウォッチする
        await go('find');
        await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
        const jg = await page.evaluate(() => {
          const b = [...document.querySelectorAll('#v-find .prog .prog-act button')].find(x => x.textContent.includes('締切をウォッチ'));
          const art = b && b.closest('.prog');
          return art ? { id: art.id, title: art.querySelector('.prog-name').textContent } : null;
        });
        let jgLeft = null;
        if (jg) {
          const g = data.jgrants.items.find(x => 'jg-' + x.id === jg.id);
          jgLeft = g ? daysUntil(today, g.end) : null;
          const btn = page.locator(`[id="${jg.id}"] .prog-act button`);
          await btn.click();
          check(where, '制度をさがす：締切をウォッチ（押した状態を伝える）', (await btn.getAttribute('aria-pressed')) === 'true' && (await btn.innerText()).trim() === 'ウォッチ中', await btn.innerText());
        } else {
          check(where, '制度をさがす：締切のある受付中の補助金', false, 'Jグランツに締切のある受付中の補助金がない');
        }
        await page.click('#v-find .seg button:has-text("すべての制度")');
        await go('watch');
        if (jg) {
          const tile = await page.evaluate(() => {
            const t = document.querySelector('#v-watch .wd');
            const shown = el => [...el.childNodes].filter(n => !(n.classList && n.classList.contains('sr'))).map(n => n.textContent).join('');
            return t && { title: t.querySelector('.w-row-t').textContent, left: shown(t.querySelector('.wd-left')), bar: !!t.querySelector('.wd-bar i'), links: [...t.querySelectorAll('a')].map(a => a.getAttribute('href')) };
          });
          // 締切より前に済ませる手順の期限のある制度と同じ補助金なら、大きな数はその期限まで。期限を過ぎていれば「依頼済みの人だけ」
          const same = data.programs.find(p => (p.cutoffs || []).length && p.status !== 'closed' && [p.link, ...(p.sources || [])].some(l => l && (l.url || '').includes('/subsidy/' + jg.id.slice(3))));
          const cuts = same ? [...same.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1)) : [];
          const nextCut = cuts.find(c => c.date >= today);
          const passedCut = cuts.filter(c => c.date < today).pop();
          const cutLeft = nextCut ? daysUntil(today, nextCut.date) : null;
          const leftWant = nextCut ? (cutLeft > 0 ? `あと${cutLeft}日` : 'きょうまで') : passedCut ? '依頼済みの人だけ' : jgLeft > 0 ? `あと${jgLeft}日` : 'きょうまで';
          check(where, '締切：残りの日数を大きく、棒と、リンク', !!tile && tile.title === jg.title && tile.left === leftWant && tile.bar && tile.links.every(h => h.startsWith('https://')), { tile, leftWant });
        }

        // 5. 分野をまとめて追う → ホームにその分野の動き
        for (const name of ['社会保障', '産業・エネルギー']) await page.click(`#w-follow .chips[aria-label="追う分野"] button:has-text("${name}")`);
        check(where, '分野をまとめて追う：押した状態を伝える', (await count('#w-follow .chips[aria-label="追う分野"] button[aria-pressed="true"]')) === 2, undefined);
        check(where, 'お知らせの方法は、まだ押せない', (await count('#w-follow .w-notify button:disabled')) === 2, undefined);
        await go('home');
        const followTitles = (await page.locator('.home-follow .rows .row .row-t').allInnerTexts()).map(t => t.trim());
        const followWant = ['social', 'industry'].flatMap(t => pickByTheme(data.updates.items, t, 1, today)).map(u => u.title.trim());
        check(where, 'ホーム：追っている分野の、直近14日で重要度の高い動き', JSON.stringify(followTitles) === JSON.stringify(followWant), { followTitles, followWant });

        // 6. 前回見たのを60日前にして読み込み直す → 変化の数が、ウォッチ・ナビ・ホームでそろう
        const back = new Date(Date.now() - 60 * 86400000).toISOString();
        await page.evaluate(iso => {
          const w = JSON.parse(localStorage.getItem('yukue.watch'));
          w.seen = iso;
          localStorage.setItem('yukue.watch', JSON.stringify(w));
        }, back);
        await page.evaluate(() => {
          window.location.hash = 'watch';
        });
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
        if (isOverlay) await closeDock();
        const n = Number(await text('#w-digest .wg-n b'));
        check(where, 'ウォッチ：前回見たときからの変化を数える', n >= 1, n);
        const parts = await page.evaluate(() => [...document.querySelectorAll('#w-digest .wg-n, #w-digest .rows, #w-digest .d-act')].map(e => e.className));
        check(where, 'ウォッチ：数 → 変化の一覧 → 「確認しました」の順', JSON.stringify(parts) === JSON.stringify(['wg-n', 'rows', 'd-act']) && (await count('#w-digest .rows .row')) === n, parts);
        check(where, 'ウォッチ：数は読み上げでも伝わる', (await text('#w-digest p.sr')).includes(`${n}件の変化があります`), undefined);
        check(where, 'ウォッチ：変化の数は、ナビ（狭い画面は目のアイコンの点）と同じ', (await headerCount()) === n, { header: await headerCount(), n });
        const seenDay = jst(back).ymd;
        if (mfile && mfile.events.some(e => e.date > seenDay)) check(where, 'ウォッチ：前回からの出来事に「新」の印', (await count(`${card} .pill-n`)) >= 1, undefined);
        await noOverflow('watch（変化あり）');
        await shot('watch-changes');
        await go('home');
        const homeSmall = await page.locator('.home-low section').nth(0).locator('.sec-h small').innerText();
        check(where, 'ホーム：ウォッチ中の動きの数も同じ', homeSmall === `前回見たときからの変化 ・ ${n}件` && (await page.locator('#homeWatchRows .row').count()) === Math.min(3, n), homeSmall);
        // チャット：「締切が近いものは？」
        if (jg) {
          await openDock();
          const before = await count('.dock .msg.ai');
          await page.fill('#q', '締切が近いものは？');
          await page.keyboard.press('Enter');
          await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelectorAll('.dock .msg.ai .act').length > 0, before, { timeout: 15000 });
          await page.waitForTimeout(300);
          const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
          check(where, 'チャット：ウォッチしている締切を、近い順に答える', ans.includes('ウォッチしている締切は1件です') && ans.includes(jg.title), ans.slice(0, 120));
          if (isOverlay) await closeDock();
        }

        // 7. 「確認しました」で0件に。読み込み直しても残る
        await go('watch');
        await page.click('#w-digest button:has-text("確認しました")');
        check(
          where,
          'ウォッチ：「確認しました」で、変化の数を0にする',
          (await text('#w-digest .wg-n b')) === '0' && (await count('#w-digest .wg-calm')) === 1 && (await headerCount()) === 0 && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'w-digest',
          await text('#w-digest')
        );
        const seenNow = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).seen);
        check(where, 'ウォッチ：見た時刻を保存する', seenNow > back, seenNow);
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
        if (isOverlay) await closeDock();
        check(
          where,
          'ウォッチ：読み込み直しても残る（案件・待ち受け・締切・0件）',
          (await count(card)) === 1 && (await count(`[id="${ws.id}"]`)) === 1 && (await count('#v-watch .wd')) === (jg ? 1 : 0) && (await text('#w-digest .wg-n b')) === '0' && (await headerCount()) === 0,
          undefined
        );
        // 政策の動きにも「ウォッチ中」の印
        const watchedUp = (mfile ? [...(mfile.updateIds || []), ...mfile.events.map(e => e.updateId)] : [mid]).find(id => id && data.updates.items.some(u => u.id === id && !u.noise));
        if (watchedUp) {
          await go('updates');
          await page.fill('#upQ', data.updates.items.find(u => u.id === watchedUp).title);
          check(where, '政策の動き：ウォッチしている案件に「ウォッチ中」の印', (await page.locator(`[id="up-${watchedUp}"] .up-meta .w-on`).count()) === 1, watchedUp);
          await page.fill('#upQ', '');
        }

        // 8. マイページで、ウォッチをすべて消す（2回押す）
        await go('me');
        await page.click('#v-me button:has-text("ウォッチをすべて消す")');
        check(where, 'ウォッチを消す前に、もう一度たしかめる', (await count('#v-me button:has-text("もう一度押すと、ウォッチが消えます")')) === 1 && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) !== null, undefined);
        await page.click('#v-me button:has-text("もう一度押すと、ウォッチが消えます")');
        check(
          where,
          'ウォッチをすべて消す',
          (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null && (await text('#v-me .f-save:has-text("ウォッチ")')) === 'ウォッチを、すべて消しました' && (await count('#v-me button:has-text("ウォッチをすべて消す"):disabled')) === 1,
          undefined
        );
        await go('watch');
        check(where, 'ウォッチ：消したあとは「はじめに」に戻る', (await count(`${W} .w-start`)) === 1 && (await headerCount()) === 0, undefined);

        // 9. まだウォッチしていない案件を、アドレスで指して開く（さがした結果などから来たとき）
        if (data.matters && data.matters.items.length) {
          // 候補のボタンに並ばない案件でも開けること（一覧のいちばん後ろの案件でためす）
          const pm = data.matters.items[data.matters.items.length - 1];
          const openAt = async id => {
            await page.evaluate(h => {
              window.location.hash = h;
            }, 'watch/' + encodeURIComponent(id));
            await page.waitForSelector(`article[id="wa-${id}"]`);
            await page.waitForTimeout(150);
          };
          await openAt(pm.id);
          const pv = `article[id="wa-${pm.id}"]`;
          check(
            where,
            'ウォッチ：まだウォッチしていない案件をアドレスで開くと、その中身をいちばん上に出す',
            (await count(`[id="wa-${pm.id}"]`)) === 1 &&
              (await text(`${pv} .wm-title`)) === pm.title &&
              (await count(`${pv} ol.life > li`)) === pm.steps.length &&
              (await count(`${pv} .wm-more:not([hidden])`)) === 1 &&
              (await count(`${pv} button:has-text("ウォッチする")`)) >= 1 &&
              (await page.evaluate(id => document.activeElement && document.activeElement.id === 'wa-' + id, pm.id)) &&
              (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null,
            { title: await text(`${pv} .wm-title`), focus: await page.evaluate(() => document.activeElement && document.activeElement.id) }
          );
          await noOverflow('watch（まだウォッチしていない案件）');
          await shot('watch-preview');
          await page.click(`${pv} .up-acts button:has-text("閉じる")`);
          await page.waitForSelector(pv, { state: 'detached' });
          check(where, 'ウォッチ：「閉じる」で、いつものウォッチに戻る', (await page.evaluate(() => location.hash)) === '#watch' && (await count(`${W} .w-start`)) === 1, await page.evaluate(() => location.hash));
          await openAt(pm.id);
          await page.click(`${pv} .wm-acts button:has-text("ウォッチする")`);
          await page.waitForSelector(`article[id="wm-${pm.id}"]`);
          check(
            where,
            'ウォッチ：そのカードの「ウォッチする」で、追っている案件に入る',
            (await count(pv)) === 0 &&
              (await page.evaluate(() => location.hash)) === '#watch' &&
              (await page.evaluate(id => JSON.parse(localStorage.getItem('yukue.watch')).matters.some(m => m.id === id), pm.id)),
            await page.evaluate(() => location.hash)
          );
          // ウォッチしている案件を指したときは、追っている案件のカードまで動かす（上には出さない）
          await go('home');
          await page.evaluate(h => {
            window.location.hash = h;
          }, 'watch/' + encodeURIComponent(pm.id));
          await page.waitForSelector(`article[id="wm-${pm.id}"]`);
          await page.waitForTimeout(150);
          check(
            where,
            'ウォッチ：ウォッチしている案件をアドレスで開くと、そのカードまで動かす',
            (await count(`[id="wa-${pm.id}"]`)) === 0 && (await page.evaluate(id => document.activeElement && document.activeElement.id === 'wm-' + id, pm.id)),
            await page.evaluate(() => document.activeElement && document.activeElement.id)
          );
          // もとに戻す
          await page.evaluate(() => {
            localStorage.removeItem('yukue.watch');
            window.location.hash = 'home';
          });
          await page.reload();
          await page.waitForSelector('section.view[data-view="home"]');
          if (isOverlay) await closeDock();
        }
      }

      /* ---------- 制度をさがす ---------- */
      await go('find');
      const names = () => page.locator('#v-find .prog-name').allInnerTexts();
      const allNames = await names();
      check(where, 'すべての制度', allNames.length === data.programs.length, allNames.length);
      check(where, '設定がないときは「あなたに合う制度」を出さない', (await count('#v-find .seg button:has-text("あなたに合う制度")')) === 0, undefined);
      check(where, '設定がないときは、段階の印を出さない', (await count('#v-find .fd-lv')) === 0, undefined);
      await page.click('#v-find .chips[aria-label="立場"] button:has-text("NPO・団体")');
      check(where, '立場で絞る', (await names()).length === data.programs.filter(p => p.aud.includes('npo')).length, await names());
      await page.click('#v-find .chips[aria-label="立場"] button:has-text("すべて")');
      check(where, '制度をさがす：「サンプル」と書かない', !(await text('#v-find')).includes('サンプル'), undefined);
      // 例でためす：子育て中の会社員
      await page.click('#v-find button:has-text("例でためす：子育て中の会社員")');
      await page.waitForSelector('#v-find .seg button[aria-pressed="true"]:has-text("あなたに合う制度")');
      const person = await names();
      check(where, '例（会社員）：あなたに合う制度が上に並ぶ', person[0] === '児童手当' && person.length === data.programs.length, person.slice(0, 4));
      // 並べ方：段階 → 動くべき日の近い順（先に済ませる手順の期限がまだなら、その日。なければ締切）
      //   → 締切のないもの → 先の手順の期限を過ぎたもの → 受付が終わったもの・締切を過ぎたもの → データの順。数や条件は年ごとに変わるので、画面のなかのつじつまを見る
      const LVS = ['high', 'when', 'later', 'maybe', 'no'];
      const progOf = id => data.programs.find(p => p.id === id);
      const isOverP = p => p.status === 'closed' || (!!p.deadline && p.deadline < today);
      const cutsOf = p => (isOverP(p) ? [] : (p.cutoffs || []).map(c => c.date).sort());
      const isCutPastP = p => cutsOf(p).some(d => d < today);
      const actByP = p => cutsOf(p).find(d => d >= today) || p.deadline;
      const dueRank = p => (isOverP(p) ? 3 : isCutPastP(p) ? 2 : p.deadline ? 0 : 1);
      const cardOrder = () =>
        page.evaluate(lvs => [...document.querySelectorAll('#v-find .fd-card')].map(a => ({ id: a.id.slice(5), lv: lvs.find(l => a.classList.contains(l)) || '', over: a.classList.contains('over') })), LVS);
      const inOrder = list =>
        list.every((x, i) => {
          if (!i) return true;
          const a = list[i - 1];
          const pa = progOf(a.id);
          const pb = progOf(x.id);
          if (a.lv !== x.lv) return LVS.indexOf(a.lv) < LVS.indexOf(x.lv);
          if (dueRank(pa) !== dueRank(pb)) return dueRank(pa) < dueRank(pb);
          if (dueRank(pa) === 0 && actByP(pa) !== actByP(pb)) return actByP(pa) < actByP(pb);
          return data.programs.indexOf(pa) < data.programs.indexOf(pb);
        });
      const pOrder = await cardOrder();
      check(where, '例（会社員）：並べ方（段階 → 締切の近い順 → データの順）', pOrder.length === data.programs.length && inOrder(pOrder), pOrder.map(x => `${x.lv}:${x.id}`));
      check(where, '受付が終わった制度・締切を過ぎた制度だけに「終わった」印', pOrder.every(x => x.over === isOverP(progOf(x.id))), pOrder.filter(x => x.over).map(x => x.id));
      // 段階ごとの数（絞りこみの札）
      const chipCount = async lv => Number(await page.locator(`#v-find .fd-chips button:has(.fd-mk.${lv}) b`).innerText());
      const pCounts = {};
      for (const lv of LVS) pCounts[lv] = await chipCount(lv);
      check(
        where,
        '段階ごとの数：合計は制度の数、カードの印と同じ',
        LVS.reduce((n, lv) => n + pCounts[lv], 0) === data.programs.length && LVS.every(lv => pCounts[lv] === pOrder.filter(x => x.lv === lv).length) && Number(await text('#v-find .fd-chips button.all b')) === data.programs.length,
        pCounts
      );
      const pick = LVS.find(lv => lv !== 'high' && lv !== 'no' && pCounts[lv] > 0) || 'high';
      await page.click(`#v-find .fd-chips button:has(.fd-mk.${pick})`);
      check(
        where,
        `段階で絞る（${pick}）：押した状態を伝え、その段階のカードだけ`,
        (await page.locator(`#v-find .fd-chips button:has(.fd-mk.${pick})`).getAttribute('aria-pressed')) === 'true' && (await count('#v-find .fd-card')) === pCounts[pick] && (await count(`#v-find .fd-card.${pick}`)) === pCounts[pick],
        await count('#v-find .fd-card')
      );
      await page.click('#v-find .fd-chips button.all');
      check(where, '例（会社員）：対象外は折りたたむ', (await text('#v-find details.more summary')) === `対象外の見込みの制度（${pCounts.no}件）` && pCounts.no >= 1, await text('#v-find details.more summary'));
      check(where, 'めやすであることを、一覧の上に1回だけ', (await count('#v-find .fd-note')) === 1 && (await text('#v-find .fd-note')).includes('担当の窓口が決めます'), undefined);
      const highNames = () => page.locator('#v-find .fd-card.high .prog-name').allInnerTexts();
      const audOf = name => (data.programs.find(p => p.name === name) || { aud: [] }).aud;
      check(where, '例（会社員）：判定の段階が付く', (await count('#v-find .fd-lv')) === data.programs.length && pCounts.high >= 1, pCounts.high);
      check(where, '例（会社員）：対象の可能性が高いのは、個人・子育て世帯向けの制度だけ', (await highNames()).every(n => audOf(n).some(a => a === 'person' || a === 'family')), await highNames());
      check(where, '設定の要約', (await text('#v-find .pf-bar')).includes('個人 ・ 東京都 ・ 子ども：小・中学生 ・ 会社員・公務員'), await text('#v-find .pf-bar'));
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.profile')));
      check(where, '設定はこのブラウザーに保存する（yukue.profile）', saved && saved.kind === 'person' && saved.pref === '東京都', saved);
      // カード：理由は3つまで。くわしい条件・自分で確かめること・公式ページ（確かめた日）・申請のしかたは、1回押すと開く
      const fullDate = ymd => ymd.split('-').map(Number).reduce((s, n, i) => s + n + '年月日'[i], '');
      const cards = await page.evaluate(() => [...document.querySelectorAll('#v-find .fd-card')].map(a => ({ id: a.id.slice(5), ticks: a.querySelectorAll('.fd-ticks li').length, more: !!a.querySelector('.fd-tmore') })));
      check(where, 'カード：理由は3つまで見せる', cards.every(c => c.ticks <= 3), cards.filter(c => c.ticks > 3));
      const cp = data.programs.find(p => p.id === pOrder[0].id);
      const card = `[id="prog-${cp.id}"]`;
      check(where, 'カード：金額を大きく、締切か受付の状態', (await text(`${card} .fd-amt`)).startsWith(cp.amt) && (await count(`${card} .prog-top .fd-due, ${card} .prog-top .st`)) === 1, await text(`${card} .prog-top`));
      const tab = name => page.locator(`${card} .fd-tabs button:has-text("${name}")`);
      await tab('くわしい条件').click();
      check(
        where,
        'カード：くわしい条件（公式ページに書かれている条件）',
        (await tab('くわしい条件').getAttribute('aria-expanded')) === 'true' && (await count(`${card} .fd-pane ul li`)) === (cp.criteria || []).length && (await text(`${card} .fd-pane`)).includes(cp.who),
        await count(`${card} .fd-pane ul li`)
      );
      await noOverflow('find（カードを開く）');
      await shot('find-card');
      if ((cp.confirm || []).length) {
        await tab('自分で確かめること').click();
        check(where, 'カード：自分で確かめること', (await count(`${card} .fd-pane li`)) === new Set(cp.confirm).size && (await tab('くわしい条件').getAttribute('aria-expanded')) === 'false', undefined);
      }
      await tab('公式ページ').click();
      const srcLinks = await page.locator(`${card} .fd-pane a.srcl`).evaluateAll(as => as.map(a => ({ href: a.getAttribute('href'), target: a.getAttribute('target') })));
      const wantSrc = new Set([...(cp.sources || []), cp.link].map(l => l.url).filter(u => u.startsWith('https://'))).size;
      check(
        where,
        'カード：公式ページ（新しいタブ）と、確かめた日',
        srcLinks.length === wantSrc && srcLinks.every(l => l.href.startsWith('https://') && l.target === '_blank') && (await text(`${card} .fd-checked`)) === `公式ページで確かめた日：${fullDate(cp.checkedAt)}`,
        { srcLinks, checked: await text(`${card} .fd-checked`) }
      );
      await tab('申請のしかた').click();
      check(where, 'カード：申請のしかた', (await text(`${card} .fd-pane`)).includes(cp.apply ? cp.apply.where : '公式ページで確かめてください'), undefined);
      await tab('申請のしかた').click();
      check(where, 'カード：もう一度押すと閉じる', (await count(`${card} .fd-pane`)) === 0, undefined);
      await noOverflow('find（あなたに合う制度）');
      await shot('find-match');
      // 設定を消して、もう1つの例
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
      // 答えると分かること：設定がまだの項目を、マイページのその項目へのリンクで
      await page.fill('#pf-staff', '');
      await go('find');
      const askHrefs = await page.locator('#v-find .fd-asks a').evaluateAll(as => as.map(a => a.getAttribute('href')));
      check(where, '答えると分かること：設定がまだの項目へのリンク', askHrefs.includes('#me/staff') && askHrefs.every(h => /^#me\/(kids|work|koyo|income|bform|industry|years|staff|aims|oform)$/.test(h)) && new Set(askHrefs).size === askHrefs.length, askHrefs);
      await page.click('#v-find .fd-asks a[href="#me/staff"]');
      await page.waitForSelector('section.view[data-view="me"]');
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'pf-staff', null, { timeout: 3000 }).catch(() => {});
      check(where, '答えると分かること：押すと、マイページのその項目にフォーカスを移す', await page.evaluate(() => document.activeElement && document.activeElement.id === 'pf-staff'), await page.evaluate(() => document.activeElement && document.activeElement.id));
      await page.fill('#pf-staff', '3');
      await page.click('#v-me button:has-text("合う制度を見る")');
      await page.waitForSelector('section.view[data-view="find"]');
      const biz = await names();
      check(where, '例（事業主）：一覧が入れ替わる', audOf(biz[0]).includes('biz') && JSON.stringify(biz) !== JSON.stringify(person), biz.slice(0, 4));
      check(where, '例（事業主）：対象の可能性が高いのは、事業者向けの制度だけ', (await count('#v-find .fd-card.high')) >= 1 && (await highNames()).every(n => audOf(n).includes('biz')), await highNames());
      const bOrder = await cardOrder();
      check(where, '例（事業主）：並べ方（段階 → 締切の近い順 → データの順）', bOrder.length === data.programs.length && inOrder(bOrder), bOrder.map(x => `${x.lv}:${x.id}`));
      const overCards = bOrder.filter(x => x.over);
      // 受付が終わった札は、日によっては折りたたんだ「対象外の見込みの制度」の中にある（描かれていないので innerText は空）。中身の文字で見る
      const rawText = async sel => ((await page.locator(sel).first().textContent()) || '').trim();
      for (const x of overCards.slice(0, 2)) {
        const sel = `[id="prog-${x.id}"]`;
        check(
          where,
          `受付が終わった制度（${x.id}）：「受付終了」か「締切を過ぎました」と書き、申請の準備・締切のウォッチを出さない`,
          /^(受付終了|締切を過ぎました)$/.test(await rawText(`${sel} .fd-due`)) && (await count(`${sel} .prog-act button:has-text("申請の準備をする")`)) === 0 && (await count(`${sel} .prog-act button:has-text("締切をウォッチ")`)) === 0 && !(await rawText(`${sel} .prog-top`)).includes('受付中'),
          await rawText(`${sel} .prog-top`)
        );
      }
      const many = (await page.evaluate(() => [...document.querySelectorAll('#v-find .fd-card')].filter(a => a.querySelector('.fd-tmore')).map(a => a.id)))[0];
      if (many) {
        const before = await count(`[id="${many}"] .fd-ticks li`);
        await page.click(`[id="${many}"] .fd-tmore`);
        check(where, 'カード：「理由をすべて見る」で残りの理由を出す', (await count(`[id="${many}"] .fd-ticks li`)) > before && (await page.locator(`[id="${many}"] .fd-tmore`).getAttribute('aria-expanded')) === 'true', before);
      }
      await noOverflow('find（事業者）');
      await shot('find-biz');
      // マイページ：項目を変えると、判定が変わる（従業員の数に上限のある制度が、対象外に回る）
      const bizHigh = await highNames();
      const staffCap = data.programs.filter(p => bizHigh.includes(p.name) && (p.rules || []).some(r => r.field === 'staff' && typeof r.max === 'number' && r.max < 30 && (r.otherwise || 'no') === 'no'));
      await go('me');
      await page.fill('#pf-staff', '30');
      await go('find');
      const afterHigh = await highNames();
      check(where, '従業員を30名にすると、従業員の数に上限のある制度は「対象の可能性が高い」から外れる', staffCap.length >= 1 && staffCap.every(p => !afterHigh.includes(p.name)) && afterHigh.length < bizHigh.length, { before: bizHigh, after: afterHigh });
      await go('me');
      await page.fill('#pf-staff', '3');
      check(where, 'ヘッダーは「マイページ」', (await page.locator('.hdr a[href="#me"]').innerText()).trim() === (size.width < 760 ? '' : 'マイページ'), undefined);
      await noOverflow('me（事業者）');
      await shot('me');
      // ファイルに保存 → すべて消す → 読み込む → 設定とウォッチがもどる
      await go('find');
      const dlBtn = page.locator('#v-find .fd-card .prog-act button:has-text("締切をウォッチ")').first();
      if (await dlBtn.count()) await dlBtn.click();
      await go('me');
      const stored = () => page.evaluate(() => ({ profile: JSON.parse(localStorage.getItem('yukue.profile')), watch: JSON.parse(localStorage.getItem('yukue.watch')) }));
      const before = await stored();
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#v-me .fd-store button:has-text("ファイルに保存")')]);
      const backupPath = await download.path();
      const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      check(
        where,
        'ファイルに保存：名前と中身（設定とウォッチ）',
        /^yukue-settings-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()) && backup.app === 'yukue' && backup.kind === 'settings' && backup.profile.kind === 'biz' && !!before.watch && backup.watch.deadlines.length === before.watch.deadlines.length && before.watch.deadlines.length >= 1,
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
        JSON.stringify(back.profile) === JSON.stringify(before.profile) && JSON.stringify(back.watch.deadlines) === JSON.stringify(before.watch.deadlines) && (await text('#v-me .fd-store .f-save')).startsWith('ファイルから読み込みました') && (await page.locator('#pf-staff').inputValue()) === '3' && (await page.evaluate(() => window.__noReload === true)),
        { back, status: await text('#v-me .fd-store .f-save') }
      );
      if (isOverlay) await closeDock();

      // Jグランツ
      await go('find');
      await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
      const open = data.jgrants.items.filter(g => !g.end || g.end >= today);
      if (!open.length) {
        // 1件も集まっていないのか、集めたが受付中のものがないのかを分けて言う
        const none = await text('#v-find .fd-jg-none .empty');
        const want = data.jgrants.items.length ? `補助金${data.jgrants.items.length.toLocaleString('ja-JP')}件のうち、いま受付中のものはありません` : '補助金は、0件でした';
        check(where, 'Jグランツ：受付中のものが無いときの表示', none.includes(want) && (await count('#v-find .fd-jg-none a.srcl[href="https://www.jgrants-portal.go.jp/"]')) === 1, none);
      } else {
        check(where, 'Jグランツ：60件まで出す', (await count('#v-find .prog')) === Math.min(60, open.length), { got: await count('#v-find .prog'), open: open.length });
        check(where, 'Jグランツ：件数', (await text('#v-find .ctrl [role="status"]')) === `${open.length.toLocaleString('ja-JP')}件`, await text('#v-find .ctrl [role="status"]'));
        const links = await page.locator('#v-find .prog a.srcl').evaluateAll(as => as.map(a => a.getAttribute('href')));
        check(where, 'Jグランツ：リンクは https だけ', links.length > 0 && links.every(h => h.startsWith('https://')), links.slice(0, 2));
        const card = await page.locator('#v-find .prog').first().innerText();
        check(where, 'Jグランツ：上限額と締切', /上限 [\d,.]+(万|億)|上限額の記載なし/.test(card) && /締切\s*((\d+年)?\d+月\d+日（(あと\d+日|きょうまで)）|記載なし)/.test(card), card.slice(0, 200));
        const areas = await page.locator('#jgArea option').allInnerTexts();
        check(where, 'Jグランツ：地域の選択肢はデータから作る', areas.length >= 2 && areas[0] === 'すべての地域', areas.slice(0, 5));
        const area = areas.find(a => a !== 'すべての地域' && a !== '全国') || areas[1];
        await page.selectOption('#jgArea', area);
        const parts = g => (g.area || '').split(/[/／、,，]/).map(s => s.trim());
        const inArea = open.filter(g => parts(g).includes(area)).length;
        check(where, `Jグランツ：地域「${area}」で絞る`, (await count('#v-find .prog')) === Math.min(60, inArea), { got: await count('#v-find .prog'), inArea });
        await page.selectOption('#jgArea', '');
        const word = open[0].title.replace(/[【】「」（）()\[\]［］]/g, ' ').split(/\s+/).filter(w => w.length >= 3)[0] || open[0].title.slice(0, 3);
        await page.fill('#jgQ', word);
        const hit = open.filter(g => norm(`${g.title}\n${g.area}`).includes(norm(word))).length;
        check(where, `Jグランツ：キーワード「${word}」で絞る`, (await count('#v-find .prog')) === Math.min(60, hit), { got: await count('#v-find .prog'), hit });
        await page.fill('#jgQ', 'このことばはどこにもないはず');
        check(where, 'Jグランツ：合うものがないとき', (await text('#v-find .empty')) === 'この条件に合う補助金は、いまのところありません。', undefined);
        await page.fill('#jgQ', '');
        if (open.length > 60) {
          await page.click('#v-find .feed-more button');
          check(where, 'Jグランツ：もっと見る', (await count('#v-find .prog')) === Math.min(120, open.length), await count('#v-find .prog'));
        }
        await noOverflow('find（Jグランツ）');
        await shot('find-jgrants');
      }
      await page.click('#v-find .seg button:has-text("すべての制度")');

      /* ---------- 申請の準備 ---------- */
      const target = data.programs.find(p => p.apply && p.apply.draft && !isOverP(p));
      if (target) {
        await page.locator(`[id="prog-${target.id}"] button:has-text("申請の準備をする")`).click();
        await page.waitForSelector('section.view[data-view="apply"]');
        const stepNow = () => page.locator('#v-apply .life [aria-current="step"]').innerText();
        const status = () => text('#v-apply .apply-card [role="status"]');
        check(where, '申請の準備：制度の名前', (await text('#v-apply .vt')) === target.name, undefined);
        check(where, '申請の準備：1 対象の確認', (await stepNow()) === '対象の確認' && (await text('#v-apply .apply-card h2')) === '対象になりそうか', await stepNow());
        check(where, '申請の準備：判定の段階と理由', (await count('#v-apply .apply-card .fd-lv')) === 1 && (await count('#v-apply .apply-card .fd-ticks li')) >= 1, undefined);
        // 対象外の見込みのときは、たしかめることを出さない（判定の結果に合わせる）
        const wantConfirm = (await count('#v-apply .apply-card .fd-lv.no')) ? 0 : new Set(target.confirm || []).size;
        check(where, '申請の準備：ご自身で確かめること', (await count('#v-apply .apply-card .fd-crit li')) === wantConfirm, await count('#v-apply .apply-card .fd-crit li'));
        if ((target.criteria || []).length) {
          const crit = page.locator('#v-apply .apply-card button:has-text("くわしい条件")');
          await crit.click();
          check(
            where,
            '申請の準備：公式ページに書かれている条件と、確かめた日',
            (await crit.getAttribute('aria-expanded')) === 'true' && (await count('#v-apply .apply-card .fd-pane ul li')) === target.criteria.length && (await count('#v-apply .apply-card .fd-pane .fd-checked')) === (target.checkedAt ? 1 : 0),
            await count('#v-apply .apply-card .fd-pane ul li')
          );
        }
        await noOverflow('apply（対象の確認）');
        await shot('apply-check');
        await page.click('#v-apply .apply-card button:has-text("次へ：そろえるもの")');
        check(where, '申請の準備：2 そろえるもの', (await stepNow()) === 'そろえるもの' && (await count('#v-apply .needs li')) === target.apply.needs.length, await stepNow());
        check(where, '段階を切り替えたら、いまの段階にフォーカスを移す', await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-current') === 'step'), undefined);
        const got0 = await text('#v-apply .fd-cnt .big-n');
        await page.locator('#v-apply .needs input').first().check();
        const got1 = await text('#v-apply .fd-cnt .big-n');
        check(where, 'そろえるもの：そろった数', got0.startsWith('0') && got1.startsWith('1') && got1.replace(/\s+/g, '').endsWith(`/${target.apply.needs.length}そろった`), { got0, got1 });
        await page.click('#v-apply .apply-card button:has-text("次へ：下書き")');
        check(where, '申請の準備：3 下書き', (await stepNow()) === '下書き' && (await text('#v-apply .apply-card h2')) === '下書きをつくる', await stepNow());
        check(where, '下書き：ご自身の申請の手助けで、提出はご本人だと書く', (await text('#v-apply .apply-card .fd-law')).includes('提出は、ご本人が行います') && (await page.locator('#v-apply .apply-card .fd-law a').getAttribute('href')) === '#about', undefined);
        check(where, '下書き：AIに頼むボタンは、サーバーがあるときだけ（送るものも、そのときだけ書く）', (await count('#v-apply button:has-text("AIに下書きを頼む")')) === (await count('#v-apply .fd-send')), await count('#v-apply .fd-send'));
        await page.click('#v-apply .apply-card button:has-text("ひな形で下書きを作る")');
        check(where, '下書き：答えがないと作らない', (await status()) === '2つの質問に答えてから押してください。' && (await count('#v-apply textarea[id^="ad-"]')) === 0, await status());
        await page.fill('#aq1', '自家焙煎のコーヒー豆を、店頭とオンラインで販売しています。');
        await page.fill('#aq2', 'オンラインショップを作り直して、定期便を案内するチラシを配りたい。');
        await page.click('#v-apply .apply-card button:has-text("ひな形で下書きを作る")');
        const parts = target.apply.draft.parts;
        check(where, '下書き：項目ごとのひな形ができる', (await count('#v-apply textarea[id^="ad-"]')) === parts.length, await count('#v-apply textarea[id^="ad-"]'));
        const values = () => page.locator('#v-apply textarea[id^="ad-"]').evaluateAll(ts => ts.map(t => ({ id: t.id, v: t.value })));
        const holes = list => list.reduce((n, x) => n + (x.v.match(/【要記入：[^】\n]*】/g) || []).length, 0);
        const v0 = await values();
        check(where, '下書き：本人の答えと【要記入】が入る', v0.some(x => x.v.includes('自家焙煎のコーヒー豆')) && holes(v0) >= 1, v0[0] && v0[0].v.slice(0, 120));
        check(where, '下書き：できたことを伝える', (await status()).startsWith('ひな形で下書きを作りました。'), await status());
        check(
          where,
          '下書き：【要記入】に色をつけ、残りの数を出す',
          (await count('#v-apply .fd-hl-back mark')) === holes(v0) && (await text('#v-apply p.fd-fill')).replace(/\s+/g, '') === `書き足すところあと${holes(v0)}か所`,
          { marks: await count('#v-apply .fd-hl-back mark'), holes: holes(v0), line: await text('#v-apply p.fd-fill') }
        );
        check(where, '下書き：ボタンが「作り直す」に変わる', (await count('#v-apply button:has-text("ひな形で作り直す")')) === 1, undefined);
        // 書き足すと、残りの数が減る
        const one = v0.find(x => /【要記入：/.test(x.v));
        const filled = one.v.replace(/【要記入：[^】\n]*】/, '店頭とオンライン');
        await page.fill(`#${one.id}`, filled);
        check(where, '下書き：書き足すと、残りの数が減る', (await count('#v-apply .fd-hl-back mark')) === holes(v0) - 1, await count('#v-apply .fd-hl-back mark'));
        // 作り直すときは、もう一度押してもらう
        await page.click('#v-apply .apply-card button:has-text("ひな形で作り直す")');
        check(
          where,
          '下書き：作り直す前に、もう一度たしかめる（まだ置きかえない）',
          (await status()) === 'もう一度押すと、いまの下書きを置きかえます。' && (await page.locator(`#${one.id}`).inputValue()) === filled,
          await status()
        );
        await page.click('#v-apply .apply-card button:has-text("もう一度押すと置きかえます")');
        check(where, '下書き：もう一度押すと、ひな形にもどる', (await page.locator(`#${one.id}`).inputValue()) === one.v && (await count('#v-apply .fd-hl-back mark')) === holes(v0), undefined);
        await noOverflow('apply（下書き）');
        await shot('apply-draft');
        await page.click('#v-apply .apply-card button:has-text("次へ：提出")');
        check(where, '申請の準備：4 提出', (await stepNow()) === '提出' && (await text('#v-apply .apply-card h2')) === '提出する', await stepNow());
        check(where, '提出：書き足すところが残っていると伝える', (await text('#v-apply .apply-card .fd-why')).includes(`${holes(v0)}か所あります`) && (await count('#v-apply .apply-card button:has-text("下書きにもどる")')) === 1, await text('#v-apply .apply-card .fd-why'));
        // 窓口を開くボタンは、先に済ませる手順の期限を過ぎていれば、依頼した人のために出すが目立たせない（強さの印ではさがさない）
        const extLink = page.locator('#v-apply .apply-card a.btn[target="_blank"]');
        const href = await extLink.getAttribute('href');
        check(where, '提出：公式の窓口へのリンク', href === target.apply.url && href.startsWith('https://'), href);
        const extCls = (await extLink.getAttribute('class')) || '';
        check(where, `提出：窓口を開くボタンは、手順の期限を${isCutPastP(target) ? '過ぎたので目立たせない' : '過ぎていなければ目立たせる'}`, extCls.split(/\s+/).includes(isCutPastP(target) ? 'btn-ghost' : 'btn-solid'), extCls);
        await page.click('#v-apply .apply-card button:has-text("下書きをコピー")');
        await page.waitForTimeout(150);
        const copied = await text('#v-apply .apply-card button:has(svg use[href="#i-copy"]) span');
        check(where, '提出：下書きをコピー', copied === 'コピーしました' || copied === 'コピーできませんでした', copied);
        await page.locator('#adone').check();
        check(where, '提出：記録する', (await text('#v-apply .sw small')).endsWith('に提出ずみとして記録しました。'), await text('#v-apply .sw small'));
        const apps = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.apps')));
        check(where, '申請の記録はこのブラウザーに保存する（yukue.apps）', apps && apps[target.id] && apps[target.id].step === 3 && !!apps[target.id].done, apps && apps[target.id]);
        await noOverflow('apply（提出）');
        await shot('apply-submit');
        await page.click('#v-apply .apply-card button:has-text("戻る")');
        check(where, '申請の準備：戻る', (await stepNow()) === '下書き', await stepNow());
        await page.click('#v-apply .life button:has-text("提出")');
        check(where, '申請の準備：上の段階から直接うつれる', (await stepNow()) === '提出', await stepNow());
        await go('me');
        check(where, 'マイページに記録が残る', (await text('#me-apps')).includes('に提出ずみ'), undefined);
        // 読み込み直しても残る
        await page.reload();
        await page.waitForSelector('section.view[data-view="me"]');
        check(where, '読み込み直しても、設定と記録が残る', (await text('#me-apps')).includes('に提出ずみ') && (await count('#pf-staff')) === 1, undefined);
      }

      /* ---------- AIに聞く ---------- */
      if (isOverlay) await closeDock();
      await go('home');
      await openDock();
      // サーバーの場所を入れずにビルドした画面：決まった規則で答える「かんたん応答」が答え、AIではないと名乗る
      // 札の文字（読み上げ用の説明は除く）
      const tagText = await page.locator('.dock .dock-t .tag').first().evaluate(el => el.firstChild.textContent);
      check(where, 'AIに聞く：答え方の表示', tagText === 'かんたん応答', tagText);
      check(where, 'AIに聞く：AIではなく決まった規則で答え、何も送らないと説明する', /AIではなく/.test(await text('.dock .dock-foot')) && /何も送りません/.test(await text('.dock .dock-foot')), await text('.dock .dock-foot'));
      const ctxLine = (await text('.dock .ctx')).replace(/\s+/g, '');
      check(where, 'AIに聞く：いま見ている画面', ctxLine === 'いま見ている画面：ホーム', ctxLine);
      const debt = data.budget.use.find(u => u.id === 'debt');
      await page.click('.dock .sugg button:has-text("国の借金の返済にいくら使っている？")');
      await page.waitForSelector('.dock .msg.ai .act', { timeout: 15000 });
      const answer = await page.locator('.dock .msg.ai .bub').last().innerText();
      check(where, 'チャット：質問の例に答える', debt ? answer.includes(`${debt.long || debt.name}は`) && answer.includes('兆円') : answer.length > 20, answer.slice(0, 80));
      const srcHrefs = await page.locator('.dock .msg.ai .ch-src a.srcl').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
      check(where, 'チャット：答えに図と出典（公式のページへのリンク、新しいタブ）が付く', (await count('.dock .msg.ai .fig .hb')) >= 2 && srcHrefs.length >= 1 && srcHrefs.every(([h, t]) => h.startsWith('https://') && t === '_blank'), srcHrefs);
      // 内訳を開く答えは、図の上で内訳を開いたときと同じ：いちばん大きい内訳をえらび、アドレスはその内訳（src/lib/flowNav.ts の breakdownPatch）
      const debtTop = debt && debt.drill ? debt.drill.items.reduce((a, b) => (b.v > a.v ? b : a)) : null;
      const debtHash = debtTop ? `#flow/${debtTop.id}` : '#flow/debt';
      check(where, 'チャット：画面を動かす（アドレスは、内訳の図でえらんだ内訳）', (await page.evaluate(() => location.hash)) === debtHash && (await count('section.view[data-view="flow"]')) === 1, await page.evaluate(() => location.hash));
      if (debt) check(where, 'チャット：流れ図でその分野の内訳を開く', (await text('.crumb .cur')) === debt.name && (!debtTop || (await text('.sel-bar b')) === debtTop.name), [await text('.crumb .cur'), await text('.sel-bar b')]);
      // 「戻る」で、もとの画面（ホーム）へ。「進む」で、同じ内訳の図へ
      await page.goBack();
      await page.waitForSelector('section.view[data-view="home"]', { state: 'attached' });
      check(where, 'チャット：「戻る」で、もとの画面へ', (await page.evaluate(() => location.hash)) === '#home', await page.evaluate(() => location.hash));
      await page.goForward();
      await page.waitForSelector('section.view[data-view="flow"]', { state: 'attached' });
      check(where, 'チャット：「進む」で、同じ内訳の図へ', (await page.evaluate(() => location.hash)) === debtHash && (!debt || (await text('.crumb .cur')) === debt.name), await page.evaluate(() => location.hash));
      // 内訳の図で内訳をえらんでいるときの質問の例は、開いている分野について（ホームの例とは変わる）
      {
        const sugg = await page.locator('.dock .sugg button').allInnerTexts();
        const want = debt ? [`${debt.name}は何に使われているの？`, `${debt.name}に関係する最近の動きは？`] : ['いちばん大きい支出は？'];
        check(where, 'チャット：質問の例が画面に合わせて変わる（開いている分野の名前で聞く）', want.every((q, i) => sugg[i] === q), sugg);
      }
      if (isOverlay) {
        await page.click('.dock .msg.ai .act');
        await page.waitForSelector('#shell:not(.dock-open)');
        check(where, 'チャット：答えのボタンで、かぶせた画面を閉じて見せる', (await count('section.view[data-view="flow"]')) === 1, undefined);
        await openDock();
      }
      // 入力して聞く
      await page.fill('#q', 'きょうの動きをまとめて教えて');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelectorAll('.dock .msg.ai .act').length >= 2, null, { timeout: 15000 });
      check(where, 'チャット：入力して聞くと、政策の動きを開く', (await page.evaluate(() => location.hash)) === '#updates', await page.evaluate(() => location.hash));
      check(where, 'チャット：入力欄は空に戻る', (await page.locator('#q').inputValue()) === '', undefined);
      check(where, 'チャット：会話が積み重なる', (await count('.dock .msg.user')) === 2 && (await count('.dock .msg.ai')) === 3, undefined);
      // 設定を使った答え
      await page.fill('#q', '私に合う制度は？');
      await page.click('.dock .send');
      await page.waitForFunction(() => document.querySelectorAll('.dock .msg.ai .act').length >= 3, null, { timeout: 15000 });
      check(where, 'チャット：設定に合う制度を答えて、一覧を開く', (await page.evaluate(() => location.hash)) === '#find' && (await page.locator('.dock .msg.ai .bub').last().innerText()).includes('いまの設定（'), undefined);
      await noOverflow('find（チャットのあと）');
      await shot('chat');
      if (isOverlay) await closeDock();

      /* ---------- このサイトについて ---------- */
      await go('about');
      const aboutText = await text('#v-about');
      check(where, 'このサイトについて：数字の出どころの説明', aboutText.includes(data.budget.fy.sampleNote) && aboutText.includes('数字と情報の出どころ') && !aboutText.includes('サンプル'), undefined);
      if (data.run && data.run.sources.length) {
        const rowTexts = (await page.locator('#v-about table.tbl tbody tr').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
        check(where, 'このサイトについて：収集元の表', rowTexts.length === data.run.sources.length, rowTexts.length);
        const ng = data.run.sources.filter(s => !s.ok).length;
        check(where, 'このサイトについて：失敗した収集元の印', (await count('#v-about .st.fail')) === ng && (await count('#v-about .st.open')) === data.run.sources.length - ng, undefined);
        const listed = {};
        for (const u of data.updates.items) listed[u.sourceId] = (listed[u.sourceId] || 0) + 1;
        const wrong = [];
        data.run.sources.forEach((src, i) => {
          const row = rowTexts[i] || '';
          const n = (listed[src.id] || 0).toLocaleString('ja-JP');
          if (!row.includes(` ${n}件`)) wrong.push(`${src.id}: 掲載中 ${n}件 がない → ${row}`);
          if (src.ok && src.unchanged && (!row.includes('変化なし') || row.includes('取得 0件'))) wrong.push(`${src.id}: 変化なし → ${row}`);
          if (src.ok && !src.unchanged && !row.includes(`取得 ${src.fetched.toLocaleString('ja-JP')}件 ・ 新着 ${src.added.toLocaleString('ja-JP')}件`)) wrong.push(`${src.id}: 件数 → ${row}`);
          if (src.checkedAt) {
            const c = jst(src.checkedAt);
            if (!row.includes(`${Number(c.ymd.slice(5, 7))}月${Number(c.ymd.slice(8, 10))}日 ${c.time} に確認`)) wrong.push(`${src.id}: 確認の日時 → ${row}`);
          }
        });
        check(where, 'このサイトについて：情報源ごとの掲載中の件数、変化なし、確認の日時', wrong.length === 0, wrong.slice(0, 4));
        const sum = (await text('#v-about .run-sum')).replace(/\s+/g, ' ');
        const f = jst(data.run.finishedAt);
        check(where, 'このサイトについて：直近の収集の日時（日本時間）', sum.includes(`直近の収集 ${f.ymd.slice(0, 4)}年${Number(f.ymd.slice(5, 7))}月${Number(f.ymd.slice(8, 10))}日 ${f.time}`), sum);
        check(where, 'このサイトについて：掲載中の動きは、読み込んだ一覧から数える', sum.includes(`掲載中の動き ${data.updates.items.length.toLocaleString('ja-JP')}件`) && sum.includes(`新しく加わった動き ${data.run.totals.added.toLocaleString('ja-JP')}件`) && !sum.includes('取得'), sum);
      } else {
        check(where, 'このサイトについて：収集の記録がないときの表示', aboutText.includes('収集の記録は、まだありません。') || aboutText.includes('収集の記録を読み込めませんでした。'), undefined);
      }
      check(where, 'このサイトについて：ログイン・プロフィール・AIでの申請', aboutText.includes('ログイン・プロフィール・AIでの申請') && aboutText.includes('提出は本人が行う'), undefined);
      const aboutLinks = await page.locator('#v-about a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
      check(where, 'このサイトについて：外へのリンクは https だけ', aboutLinks.every(h => h.startsWith('https://')), aboutLinks.filter(h => !h.startsWith('https://')));
      await noOverflow('about');

      /* ---------- AIとつなぐ ---------- */
      await go('connect');
      // 道具の一覧は、サーバーの道具の定義から書き出したもの（yukue/server/connector-tools.json）と同じ
      const connectorTools = JSON.parse(fs.readFileSync(path.join(__dirname, '../../server/connector-tools.json'), 'utf8')).tools.map(t => t.name);
      const shownTools = await page.locator('#v-connect .cn-tool code').allInnerTexts();
      check(where, 'AIとつなぐ：道具の一覧（サーバーの定義と同じ）', JSON.stringify(shownTools) === JSON.stringify(connectorTools), shownTools);
      // この確かめは、公開しているコネクターの場所を入れずにビルドした画面で行う
      // アプリごとの手順は、名前のついた開閉にたたんである。手元で動かす方法の「Claude Code」を開いて確かめる
      check(where, 'AIとつなぐ：アプリごとの手順は、はじめはたたんである', (await count('#v-connect details[open]')) === 0, undefined);
      const codeSteps = page.locator('#v-connect details.cn-app', { has: page.locator('summary span', { hasText: /^Claude Code$/ }) }).last();
      await codeSteps.locator('summary').click();
      check(where, 'AIとつなぐ：公開していないと言い、手元で動かす手順を出す', (await count('#v-connect .cn-none')) === 1 && (await text('#v-connect')).includes('claude mcp add --transport stdio'), undefined);
      await codeSteps.locator('.cn-copy').click();
      await page.waitForTimeout(100);
      check(where, 'AIとつなぐ：コマンドをコピー', (await codeSteps.locator('.cn-copy span').first().innerText()) === 'コピー済み', await codeSteps.locator('.cn-copy span').first().innerText());
      const connectLinks = await page.locator('#v-connect a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
      check(where, 'AIとつなぐ：公式の説明へのリンクは https', connectLinks.length >= 3 && connectLinks.every(h => h.startsWith('https://')), connectLinks);
      await noOverflow('connect');
      await go('flow');

      /* ---------- 戻る・進む、直接のURL ---------- */
      await page.goBack();
      await page.waitForSelector('section.view[data-view="connect"]');
      check(where, 'ブラウザーの「戻る」で前の画面に戻る', (await count('section.view[data-view="connect"]')) === 1, undefined);
      await page.goto(BASE + '#notes');
      await page.waitForSelector('section.view');
      check(where, '昔の #notes は「このサイトについて」を出す', (await count('section.view[data-view="about"]')) === 1, undefined);
      await page.goto(BASE + '#nothing');
      await page.waitForSelector('section.view');
      check(where, '知らない # はホームを出す', (await count('section.view[data-view="home"]')) === 1, undefined);

      // あと片づけ（次の組み合わせに持ちこさない）
      await page.evaluate(() => localStorage.clear());

      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      summary.push({ where, errors: errors.length, blockedExternal: [...new Set(blockedErrors.map(u => new URL(u).host))] });
      await context.close();
    }
  }

  /* ---------- 作ったデータで確かめる（いまのデータに無い形も、型のとおりに出るか） ---------- */
  for (const size of SIZES) {
    const where = `作ったデータ/${size.name}`;
    console.log(`\n== ${where} ==`);
    const day = n => new Date(Date.now() + 9 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);
    const base = { sourceId: 'syn', firstSeen: '2026-11-24T00:00:00.000Z', importance: 50, enriched: 'rules', links: [], summary: '', ministry: '' };
    const fragment = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm#:~:text=%E6%B3%95%E5%BE%8B%E6%A1%88';
    const long = 'https://www.example.go.jp/' + 'a'.repeat(260);
    const synUpdates = {
      generatedAt: '2026-12-31T15:30:00.000Z',
      items: [
        {
          ...base,
          id: 'syn:ai',
          date: today,
          type: 'law',
          theme: 'social',
          importance: 90,
          enriched: 'ai',
          title: '給付金の請求期限を延ばす法案',
          originalTitle: '特定の給付金の支給に関する特別措置法の一部を改正する法律案',
          summary: 'AIが整えた要約です。',
          ministry: '内閣提出の法案',
          amount: '約10億円',
          deadline: day(10),
          stage: { steps: ['提出', '審議', '成立'], index: 1, label: '審議中' },
          qa: { what: '請求できる期限が延びる。', who: '対象の人。', when: '成立すれば来年から。' },
          links: [
            { name: '衆議院 議案経過', url: fragment },
            { name: 'http のリンク', url: 'http://example.go.jp/' },
            { name: 'あぶないリンク', url: 'javascript:alert(1)' }
          ],
          // 資料：http の資料は捨て、知らない種類は「ファイル」、名前が無ければURLの最後から
          docs: [
            { title: '法律案の概要', url: 'https://www.example.go.jp/gaiyo.pdf', kind: 'pdf' },
            { title: 'http の資料', url: 'http://example.go.jp/a.pdf', kind: 'pdf' },
            { title: '新旧対照表', url: 'https://www.example.go.jp/taisho.xlsx', kind: 'sheet' },
            { title: '', url: 'https://www.example.go.jp/x.bin', kind: 'mystery' }
          ],
          // ポイント：捨てた資料を指すものと、文の無いものは出さない。資料の番号は、残った資料に合わせて付け直す
          points: [
            { text: '請求の期限を2年延ばします。', doc: 0, page: 3, quote: '請求期限を二年延長する' },
            { text: '対照表の点です。', doc: 2, page: null, quote: '対照表の文' },
            { text: 'http の資料の点', doc: 1, page: 2, quote: 'x' },
            { text: '', doc: 0, page: 1, quote: 'y' }
          ]
        },
        { ...base, id: 'syn:min', date: today, type: 'news', theme: 'other', importance: 10, title: 'いちばん少ない項目' },
        { ...base, id: 'syn:odd', date: today, type: 'mystery', theme: 'unknown', title: '知らない種類と分野の発表', summary: '要約。', ministry: 'どこかの省', links: [{ name: '発表', url: 'https://example.go.jp/a' }] },
        { ...base, id: 'syn:noise', date: today, type: 'news', theme: 'other', importance: 99, noise: true, title: '人事異動のお知らせ' },
        { ...base, id: 'syn:long', date: day(-1), type: 'news', theme: 'other', title: long, summary: 'X'.repeat(300), ministry: 'M'.repeat(90), amount: '9'.repeat(60) },
        { ...base, id: 'syn:today', date: day(-1), type: 'grant', theme: 'industry', title: 'きょうが締切の補助金', deadline: today, ministry: 'Jグランツ掲載' },
        { ...base, id: 'syn:past', date: day(-2), type: 'grant', theme: 'industry', title: '締切を過ぎた補助金', deadline: day(-1) },
        { ...base, id: 'syn:same', date: day(-2), type: 'law', theme: 'edu', title: '題と同じ正式な名前', originalTitle: '題と同じ正式な名前' },
        { title: 'IDのない、こわれた項目' },
        { ...base, id: 'syn:baddate', date: 'きのう', type: 'news', theme: 'other', title: '日付の読めない項目' },
        'もじれつ',
        null
      ]
    };
    const synBriefing = { date: today, generatedAt: synUpdates.generatedAt, method: 'ai', items: [{ id: 'syn:ai', text: 'AIがまとめた、きょうの動き。' }, { id: 'もう無い', text: '消えた動き' }] };
    const synRun = {
      startedAt: '2026-12-31T15:00:00.000Z',
      finishedAt: '2026-12-31T15:30:00.000Z',
      sources: [
        { id: 'syn', name: 'うまくいった収集元', kind: 'rss', url: 'https://example.go.jp/news.rdf', ok: true, fetched: 1234, added: 5, ms: 800, checkedAt: '2026-12-31T15:29:00.000Z', failures: 0, lastOk: '2026-12-31T15:29:00.000Z' },
        { id: 'ng', name: '失敗した収集元', kind: 'html', url: 'http://example.go.jp/', ok: false, fetched: 0, added: 0, error: 'HTTP 503 ' + 'e'.repeat(120), ms: 30000, checkedAt: '2026-12-31T15:29:30.000Z', failures: 3, lastOk: '2026-12-30T00:00:00.000Z' },
        { id: 'once', name: '1回だけ失敗した収集元', kind: 'html', url: '', ok: false, fetched: 0, added: 0, error: '時間切れ', ms: 30000, failures: 1 },
        { id: 'same', name: '変わっていない収集元', kind: 'rss', url: '', ok: true, fetched: 0, added: 0, unchanged: true, ms: 300, checkedAt: '2026-12-25T03:00:00.000Z' },
        { id: 'jgrants', name: 'APIの収集元', kind: 'api', url: '', ok: true, fetched: 10, added: 0, ms: 5 }
      ],
      totals: { fetched: 1244, added: 5, items: 6 }
    };
    const prefs = '北海道 / 青森県 / 岩手県 / 宮城県 / 秋田県 / 山形県 / 福島県 / 茨城県 / 栃木県 / 群馬県 / 埼玉県 / 千葉県 / 東京都';
    const synJ = {
      generatedAt: synUpdates.generatedAt,
      items: [
        { id: 'j1', title: '上限が億円の補助金', area: '全国', maxAmount: 25000000000, start: day(-10), end: day(40), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j1' },
        { id: 'j2', title: '地域がたくさんある補助金', area: prefs, maxAmount: 2000000, start: null, end: day(0), employees: '20名以下', url: 'http://example.go.jp/j2' },
        { id: 'j3', title: 'L'.repeat(200), area: 'A'.repeat(120), maxAmount: null, start: null, end: null, employees: null, url: '' },
        { id: 'j4', title: '受付が終わった補助金', area: '東京都', maxAmount: 100, start: null, end: day(-1), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j4' },
        { id: 'j5', title: 'これから受付の補助金', area: '東京都', maxAmount: 123456789, start: day(5), end: day(400), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j5' },
        { title: 'IDのない補助金' }
      ]
    };
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
    const json = body => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/updates/latest.json')) return route.fulfill(json(synUpdates));
      if (url.endsWith('/data/briefing.json')) return route.fulfill(json(synBriefing));
      if (url.endsWith('/data/runs/latest.json')) return route.fulfill(json(synRun));
      if (url.endsWith('/data/programs/jgrants.json')) return route.fulfill(json(synJ));
      if (url.endsWith('/data/calendar.json')) return route.fulfill(json([{ date: day(3), when: '', title: 'when のない予定', note: '', updateId: 'syn:ai' }, { title: '日付のない予定' }]));
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    const noOverflow = async label => {
      const m = await page.evaluate(() => {
        const win = window.innerWidth;
        const wide = [];
        if (document.documentElement.scrollWidth > win) {
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.right > win + 1 && r.width > 0 && !el.closest('.flow-scroll, .tbl-wrap, .dock, .url')) wide.push(`${el.tagName.toLowerCase()}.${el.className && el.className.baseVal === undefined ? el.className : ''} ${Math.round(r.right)}`);
          }
        }
        return { doc: document.documentElement.scrollWidth, win, wide: wide.slice(0, 6) };
      });
      check(where, `横にはみ出さない：${label}`, m.doc <= m.win, m);
    };
    const go = async view => {
      await page.evaluate(v => {
        window.location.hash = v;
      }, view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await page.waitForTimeout(100);
    };
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    if (await page.locator('#shell.dock-open').count()) await page.click('.dock .icon-btn');

    // ホーム：日付は日本時間（UTC の 12月31日 15:30 は、日本では 1月1日 0:30）
    const eyebrow = await page.locator('.brief .eyebrow').innerText();
    check(where, '年をまたぐ更新日時も、日本時間で出す', eyebrow === '2027.01.01 金 ・ 00:30 更新', eyebrow);
    check(where, 'きょうの動き：見つからない id は飛ばす', (await page.locator('.brief-item').count()) === 1, await page.locator('.brief-item').count());
    check(where, 'きょうの動き：AIがまとめたときは「AI要約」', (await page.locator('.brief-foot .tag').innerText()) === 'AI要約', undefined);
    check(where, 'きょうの動き：一次情報は https のリンクだけを数える', (await page.locator('.brief-foot').innerText()).includes('一次情報 1件にもとづく'), await page.locator('.brief-foot').innerText());
    const rows = await page.locator('.home-low section').nth(1).locator('.row').allInnerTexts();
    check(where, 'これからの予定：過ぎた締切は出さず、同じ動きは重ねない', rows.length === 2 && rows[0].includes('きょうが締切の補助金') && rows[1].includes('when のない予定'), rows);
    check(where, 'これからの予定：when が無ければ日付から作る', /^\d\d\.\d\d [日月火水木金土]/.test(rows[1].trim()), rows[1]);
    await noOverflow('home');

    // 政策の動き
    await go('updates');
    const idsShown = await page.evaluate(() => [...document.querySelectorAll('.up')].map(a => a.id));
    check(where, 'こわれた項目は捨て、ふだん外す発表は出さない', JSON.stringify(idsShown) === JSON.stringify(['up-syn:ai', 'up-syn:odd', 'up-syn:min', 'up-syn:long', 'up-syn:today', 'up-syn:past', 'up-syn:same']), idsShown);
    await noOverflow('updates（長い文字列）');
    const meta = await page.locator('[id="up-syn:ai"] .up-meta').innerText();
    check(where, 'AIが整えた項目：「AI要約」の印、金額、締切', meta.includes('AI要約') && meta.includes('約10億円') && /締切 (\d+年)?\d+月\d+日（あと10日）/.test(meta), meta);
    check(where, 'AIが整えた項目：段階', (await page.locator('[id="up-syn:ai"] .up-stage').innerText()).trim() === '審議中' && (await page.locator('[id="up-syn:ai"] .steps i').count()) === 3, undefined);
    await page.locator('[id="up-syn:ai"] .up-h').click();
    const aiBody = page.locator('[id="up-syn:ai"] .up-body');
    check(where, '正式な名前を出す', (await aiBody.innerText()).includes('正式な名前：特定の給付金の支給に関する特別措置法の一部を改正する法律案'), undefined);
    const hrefs = await aiBody.locator('.srcs a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'リンクは https だけ。#:~:text= はそのまま', JSON.stringify(hrefs) === JSON.stringify([fragment]), hrefs);
    // 資料と、資料のポイント
    const docRows = await aiBody.locator('ul.docs li').evaluateAll(lis =>
      lis.map(li => {
        const a = li.querySelector('a');
        return [li.querySelector('.doc-k').textContent, a.textContent.trim(), a.getAttribute('href'), a.target, a.rel];
      })
    );
    const docWant = [
      ['PDF', '法律案の概要', 'https://www.example.go.jp/gaiyo.pdf', '_blank', 'noopener'],
      ['表', '新旧対照表', 'https://www.example.go.jp/taisho.xlsx', '_blank', 'noopener'],
      ['ファイル', 'x.bin', 'https://www.example.go.jp/x.bin', '_blank', 'noopener']
    ];
    check(where, '資料：https だけ、種類の印、別のタブで開く', JSON.stringify(docRows) === JSON.stringify(docWant), docRows);
    const ptHead = await aiBody.locator('.up-docs').nth(1).locator('.d-sub').innerText();
    check(where, '資料のポイント：「AIが作成」と、確かめてほしいこと', ptHead.includes('資料のポイント') && ptHead.includes('AIが作成') && ptHead.includes('元の文と照らして'), ptHead);
    const pts = await aiBody.locator('ul.pts li').evaluateAll(lis =>
      lis.map(li => {
        const a = li.querySelector('.pt-p');
        return [li.querySelector('.pt-t').firstChild.textContent.trim(), a && a.textContent.trim(), a && a.getAttribute('href'), a && a.target, li.querySelector('.pt-q').textContent];
      })
    );
    const ptWant = [
      ['請求の期限を2年延ばします。', '法律案の概要・3ページ', 'https://www.example.go.jp/gaiyo.pdf#page=3', '_blank', '「請求期限を二年延長する」'],
      ['対照表の点です。', '新旧対照表', 'https://www.example.go.jp/taisho.xlsx', '_blank', '「対照表の文」']
    ];
    check(where, '資料のポイント：ページへのリンク（#page=N）と、元の文', JSON.stringify(pts) === JSON.stringify(ptWant), pts);
    check(where, '段階の並び', (await aiBody.innerText()).includes('段階：提出 → 【審議】 → 成立'), undefined);
    const odd = await page.locator('[id="up-syn:odd"]').innerText();
    check(where, '知らない種類は「発表」、知らない分野は「その他」', odd.includes('発表') && odd.includes('その他'), odd);
    check(where, '段階のない項目には、段階の目盛りを出さない', (await page.locator('[id="up-syn:odd"] .up-stage').count()) === 0, undefined);
    await page.locator('[id="up-syn:min"] .up-h').click();
    // 何もない項目でも「ウォッチする」は出す。要点・資料の枠は出さない
    const minBody = page.locator('[id="up-syn:min"] .up-body');
    const minBtns = (await minBody.locator('.btn').allInnerTexts()).map(t => t.trim());
    check(
      where,
      '何もない項目を開いたとき',
      JSON.stringify(minBtns) === JSON.stringify(['ウォッチする']) &&
        (await minBody.innerText()).trim().endsWith('この発表には、一次情報のリンクがありません。') &&
        (await minBody.locator('.qa, .up-docs').count()) === 0,
      await minBody.innerText()
    );
    check(where, 'きょうが締切', (await page.locator('[id="up-syn:today"] .up-meta').innerText()).includes('（きょうまで）'), undefined);
    check(where, '過ぎた締切は出さない', !(await page.locator('[id="up-syn:past"] .up-meta').innerText()).includes('締切'), undefined);
    await page.locator('[id="up-syn:same"] .up-h').click();
    check(where, '題と同じ「正式な名前」は出さない', !(await page.locator('[id="up-syn:same"]').innerText()).includes('正式な名前：'), undefined);
    await page.locator('#upAll').check();
    check(where, 'すべての発表を表示：人事なども出る（同じ日は重要度の高い順で先頭）', (await page.locator('.up').first().getAttribute('id')) === 'up-syn:noise', await page.locator('.up').first().getAttribute('id'));
    await page.locator('#upAll').uncheck();
    await page.fill('#upQ', 'どこかの省');
    check(where, 'キーワード：発表元でも見つかる', (await page.locator('.up').count()) === 1, undefined);
    await page.fill('#upQ', '');
    await noOverflow('updates（開いたあと）');
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, `synthetic-updates-${size.name}.png`) : undefined, fullPage: true });

    // Jグランツ
    await go('find');
    await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
    const cards = await page.locator('#v-find .prog').allInnerTexts();
    check(where, 'Jグランツ：受付が終わったものと、こわれた項目は出さない', cards.length === 4, cards.length);
    check(where, 'Jグランツ：締切の近い順（締切のないものは最後）', cards[0].includes('地域がたくさんある補助金') && cards[3].includes('LLLL'), cards.map(c => c.slice(0, 30)));
    check(where, 'Jグランツ：万円と、きょうまで', cards[0].includes('上限 200万円') && cards[0].includes('（きょうまで）') && cards[0].includes('北海道、青森県、ほか11地域') && cards[0].includes('20名以下'), cards[0]);
    check(where, 'Jグランツ：億円と、あとN日', cards[1].includes('上限 250億円') && cards[1].includes('（あと40日）'), cards[1]);
    check(where, 'Jグランツ：これから受付', cards[2].includes('受付前') && cards[2].includes('上限 1億2,346万円'), cards[2]);
    check(where, 'Jグランツ：上限額や締切が分からないとき', cards[3].includes('上限額の記載なし') && cards[3].includes('受付中'), cards[3].slice(0, 80));
    const jHrefs = await page.locator('#v-find .prog a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'Jグランツ：https でないリンクは出さない', JSON.stringify(jHrefs) === JSON.stringify(['https://www.jgrants-portal.go.jp/subsidy/j1', 'https://www.jgrants-portal.go.jp/subsidy/j5']), jHrefs);
    const opts = await page.locator('#jgArea option').allInnerTexts();
    check(where, 'Jグランツ：地域の選択肢', opts[1] === '全国' && opts.includes('東京都') && opts.includes('宮城県') && opts.length === 16, opts);
    await page.selectOption('#jgArea', '宮城県');
    check(where, 'Jグランツ：並んだ地域の1つでも絞れる', (await page.locator('#v-find .prog').count()) === 1, undefined);
    await page.selectOption('#jgArea', '');
    await noOverflow('find（Jグランツ、長い文字列）');
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, `synthetic-jgrants-${size.name}.png`) : undefined, fullPage: true });

    // このサイトについて
    await go('about');
    const about = await page.locator('#v-about').innerText();
    const aboutRows = (await page.locator('#v-about table.tbl tbody tr').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    check(where, '収集元：行の数と、失敗の印', aboutRows.length === 5 && (await page.locator('#v-about .st.fail').count()) === 2, aboutRows.length);
    check(where, '収集元：失敗の理由、続けて失敗した回数、最後に取得できた日時', aboutRows[1].includes('失敗') && aboutRows[1].includes('3回つづけて失敗 ・ HTTP 503') && aboutRows[1].includes('最後に取得できたのは 2026年12月30日 09:00'), aboutRows[1].slice(0, 160));
    check(where, '収集元：1回だけの失敗には、回数を出さない', aboutRows[2].includes('時間切れ') && !aboutRows[2].includes('つづけて') && !aboutRows[2].includes('最後に取得'), aboutRows[2]);
    check(where, '収集元：変わっていないときは「変化なし」', aboutRows[3].includes('変化なし') && !aboutRows[3].includes('取得 0件') && aboutRows[3].includes('2026年12月25日 12:00 に確認'), aboutRows[3]);
    check(where, '収集元：取り方の呼び名', about.includes('RSS') && about.includes('ページの巡回') && about.includes('API'), undefined);
    check(where, '収集元：件数は桁区切り', aboutRows[0].includes('取得 1,234件 ・ 新着 5件') && aboutRows[0].includes('2027年1月1日 00:29 に確認'), aboutRows[0]);
    check(where, '収集元：掲載中の件数は、読み込んだ動きから数える', aboutRows[0].includes(' 8件 ') && aboutRows[1].includes(' 0件 ') && aboutRows[4].includes('ほかに、受付中の補助金 4件'), [aboutRows[0], aboutRows[4]]);
    const runSum = (await page.locator('#v-about .run-sum').innerText()).replace(/\s+/g, ' ');
    check(where, '収集元：まとめの行（日本時間、掲載中は読み込んだ一覧から）', runSum.includes('直近の収集 2027年1月1日 00:30') && runSum.includes('新しく加わった動き 5件') && runSum.includes('掲載中の動き 8件') && runSum.includes('失敗している情報源 2件') && !runSum.includes('1,244'), runSum);
    const srcLinks = await page.locator('#v-about table a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, '収集元：https のURLだけリンクにする', JSON.stringify(srcLinks) === JSON.stringify(['https://example.go.jp/news.rdf']), srcLinks);
    await noOverflow('about（長い理由）');

    // チャット：作ったデータでも答える
    if (size.width < 760) await page.click('.tabbar button');
    else await page.click('.hdr .btn-ai');
    await page.fill('#q', '「給付金の請求期限を延ばす法案」をわかりやすく説明して');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dock .msg.ai .act');
    const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
    check(where, 'チャット：1件の動きを説明して開く', ans.includes('AIが整えた要約です。') && ans.includes('いまの段階は「審議中」です。') && (await page.evaluate(() => location.hash)).startsWith('#updates/'), ans + ' ／ ' + (await page.evaluate(() => location.hash)));
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /* ---------- 案件のファイル（matters.json）が無いとき・こわれているとき ---------- */
  for (const [label, reply] of [
    ['無い（404）', { status: 404, body: '' }],
    ['HTMLが返る', { status: 200, contentType: 'text/html', body: '<!doctype html><html><body>見つかりません</body></html>' }],
    ['こわれている', { status: 200, contentType: 'application/json', body: '{"items": [' }]
  ]) {
    const where = `案件のファイルが${label}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.includes('/data/matters.json')) return route.fulfill(reply);
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      const url = m.location().url || '';
      // 404 のときにブラウザー自身が出す「読み込めなかった」は、画面の作りとは関係がないので数えない
      if ((m.type() === 'error' || m.type() === 'warning') && !url.startsWith('https://fonts.') && !url.endsWith('/data/matters.json')) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#watch');
    await page.waitForSelector('section.view[data-view="watch"]');
    const sugg = await page.locator('#v-watch .w-start button[id^="wa-"]').evaluateAll(bs => bs.map(b => b.id.slice(3)));
    const want = derivedTopIds(data.updates.items);
    check(where, '段階の付いた動きから案件を組み立て、候補を出す', sugg.length > 0 && sameSet(sugg, want), { sugg, want });
    if (sugg.length) {
      await page.click(`[id="wa-${sugg[0]}"]`);
      await page.waitForSelector(`[id="wm-${sugg[0]}"]`);
      const u = data.updates.items.find(x => x.id === sugg[0]);
      check(where, '組み立てた案件にも、段階の線', (await page.locator(`[id="wm-${sugg[0]}"] ol.life > li`).count()) === u.stage.steps.length, undefined);
    }
    await page.evaluate(() => {
      window.location.hash = 'about';
    });
    await page.waitForSelector('section.view[data-view="about"]');
    const about = await page.locator('#v-about').innerText();
    if (label === 'こわれている') check(where, 'こわれているときは「このサイトについて」で伝える', about.includes('読み込めなかったデータ：') && about.includes('matters.json'), undefined);
    else check(where, '無いときは、知らせずに動きから組み立てる', !about.includes('matters.json'), undefined);
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /* ---------- ウォッチ：いろいろな幅で、はみ出さない・ヘッダーが重ならない ---------- */
  for (const width of [320, 600, 760, 919, 920, 1100, 1125, 1150, 1180, 1240]) {
    for (const scheme of SCHEMES) {
      const where = `ウォッチ/${width}/${scheme}`;
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const go = async view => {
        await page.evaluate(v => {
          window.location.hash = v;
        }, view);
        await page.waitForSelector(`section.view[data-view="${view}"]`);
        await page.waitForTimeout(100);
      };
      const closeDock = async () => {
        if (await page.locator('#shell.dock-open').count()) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
      };
      const noOverflow = async label => {
        const m = await page.evaluate(() => {
          const win = window.innerWidth;
          const wide = [];
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.right > win + 1 && r.width > 0 && getComputedStyle(el).position !== 'fixed' && !el.closest('.flow-scroll, .tbl-wrap, .dock, .url')) wide.push(`${el.tagName.toLowerCase()}.${typeof el.className === 'string' ? el.className : ''} ${Math.round(r.right)}`);
            if (wide.length > 5) break;
          }
          return { doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win, wide };
        });
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
      };
      const header = async label => {
        const h = await page.evaluate(() => {
          const shown = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
          const nav = document.querySelector('.hdr .nav');
          const act = document.querySelector('.hdr .hdr-act');
          const brand = document.querySelector('.hdr .brand');
          const navShown = shown(nav);
          const left = Math.min(...[...act.children].filter(shown).map(x => x.getBoundingClientRect().left));
          const right = navShown ? Math.max(...[...nav.querySelectorAll('a')].map(a => a.getBoundingClientRect().right)) : brand.getBoundingClientRect().right;
          // ナビとリンクの文字が、ことばの途中で2行に折れていないか（読み上げ用の文字は見ない）
          const wrapped = [...nav.querySelectorAll('a'), ...act.children].filter(shown).filter(el => {
            const tops = new Set();
            const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = tw.nextNode(); n; n = tw.nextNode()) {
              if (n.parentElement.closest('.sr') || !n.textContent.trim()) continue;
              const r = document.createRange();
              r.selectNodeContents(n);
              for (const x of r.getClientRects()) if (x.width > 2) tops.add(Math.round(x.top / 4));
            }
            return tops.size > 1;
          }).map(el => el.textContent.trim().slice(0, 10));
          return { navShown, eyeShown: shown(document.querySelector('.hdr a.hdr-link[href="#watch"]')), right: Math.round(right), left: Math.round(left), end: Math.round(act.getBoundingClientRect().right), win: innerWidth, navOver: navShown ? nav.scrollWidth - nav.clientWidth : 0, wrapped };
        });
        check(where, `ヘッダーが重ならない：${label}`, h.right <= h.left && h.end <= h.win, h);
        check(where, `ヘッダーのナビが枠からはみ出さず、ことばの途中で折れない：${label}`, h.navOver <= 0 && h.wrapped.length === 0, h);
        check(where, `ヘッダー：920px からは文字のナビ、それより狭いと目のアイコン：${label}`, width >= 920 ? h.navShown && !h.eyeShown : !h.navShown && h.eyeShown, h);
      };
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      await noOverflow('watch（はじめて）');
      await header('変化なし');
      // 案件・待ち受け・締切を置き、案件の中身を開く
      const first = page.locator('#v-watch .w-start button[id^="wa-"]').first();
      if (await first.count()) await first.click();
      const ex = page.locator('#w-stand button.w-addc').first();
      if (await ex.count()) await ex.click();
      await go('find');
      await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
      const dl = page.locator('#v-find .prog .prog-act button:has-text("締切をウォッチ")');
      for (let i = 0; i < Math.min(2, await dl.count()); i++) await dl.first().click();
      await noOverflow('find（Jグランツ、締切をウォッチ）');
      await page.click('#v-find .seg button:has-text("すべての制度")');
      // 前回見たのを60日前にして読み込み直す（変化の数が出る）
      await page.evaluate(iso => {
        const w = JSON.parse(localStorage.getItem('yukue.watch'));
        w.seen = iso;
        w.follow = ['social', 'industry'];
        localStorage.setItem('yukue.watch', JSON.stringify(w));
        window.location.hash = 'watch';
      }, new Date(Date.now() - 60 * 86400000).toISOString());
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      const opener = page.locator('#v-watch .wm-open').first();
      if (await opener.count()) await opener.click();
      const more = page.locator('#v-watch .ws .w-row-a .mini').first();
      if (await more.count()) await more.click();
      await page.waitForTimeout(150);
      await noOverflow('watch（変化あり、中身を開く）');
      await header('変化あり');
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `watch-filled-${width}-${scheme}.png`), fullPage: true });
      }
      await go('home');
      await noOverflow('home（ウォッチ中の動き）');
      await go('updates');
      const h = page.locator('#v-updates .up .up-h').first();
      await h.click();
      await noOverflow('updates（ウォッチのボタン）');
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- ウォッチ：締切より前に済ませる手順の期限（時計を動かして） ---------- */
  // 期限（cutoffs）のある制度のデータから、日を決める：期限の前日・当日・翌日、締切の当日・翌日（日本時間の正午）。
  // その制度の締切をウォッチした札・前回からの変化・ホームの行・チャットの答えが、同じ日（動く日）とことばになっているか
  {
    const cutProgs = data.programs.filter(p => (p.cutoffs || []).length && p.deadline && p.status !== 'closed');
    const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const md = ymd => `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;
    const mdw = ymd => `${md(ymd)}（${'日月火水木金土'[new Date(ymd + 'T00:00:00Z').getUTCDay()]}）`;
    const flat = t => t.replace(/\s+/g, '');
    if (cutProgs.length) {
      const p0 = cutProgs[0];
      const cut0 = [...p0.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
      const days = [addDays(cut0.date, -1), cut0.date, addDays(cut0.date, 1), p0.deadline, addDays(p0.deadline, 1)];
      // 前回見たのは、期限の20日前（期限が14日以内に入ったことも、期限を過ぎたことも、前回のあと）
      const seenDay = addDays(cut0.date, -20);
      const seen = `${seenDay}T03:00:00.000Z`;
      // 並びを見るために、期限と締切の間に締切のある、手順の期限の無い補助金（Jグランツ）を1つ足す（データにあれば）
      const cutKeys = new Set(cutProgs.flatMap(p => [p.link, ...(p.sources || [])].map(l => (/\/subsidy\/([A-Za-z0-9]+)/.exec((l && l.url) || '') || [])[1]).filter(Boolean)));
      const mid = data.jgrants.items.find(g => g.end && g.end > cut0.date && g.end < p0.deadline && (!g.start || g.start <= days[0]) && !cutKeys.has(g.id));
      const keys = [...cutProgs.map(p => 'prog:' + p.id), ...(mid ? ['jg:' + mid.id] : [])];
      // 待ち受けに合った行：制度の名前のかっこの前（「小規模事業者持続化補助金」）を、ことばの条件にする。
      // Jグランツの補助金と同じものとしてまとめた制度は、その補助金の題で出る
      const condWords = [...new Set(cutProgs.map(p => p.name.split(/[（(＜<【\s]/)[0]).filter(w => w.length >= 2))];
      const jgOf = p =>
        [p.link, ...(p.sources || [])]
          .map(l => (/\/subsidy\/([A-Za-z0-9]+)/.exec((l && l.url) || '') || [])[1])
          .filter(Boolean)
          .map(id => data.jgrants.items.find(g => g.id === id))
          .find(Boolean);
      const hitTitle = p => (jgOf(p) || { title: p.name }).title;
      const runs = [];
      for (const size of SIZES) {
        for (const day of days) runs.push({ size, scheme: 'light', day });
        for (const day of [days[0], days[2], days[4]]) runs.push({ size, scheme: 'dark', day });
      }
      // いちばん狭い幅（320px）でも、期限の前・過ぎたあと・締切の当日に、日付が途中で折れないか
      for (const day of [days[0], days[2], days[3]]) runs.push({ size: { name: '320', width: 320, height: 700 }, scheme: 'light', day });
      for (const { size, scheme, day } of runs) {
        const where = `ウォッチ/時計 ${day}/${size.name}/${scheme}`;
        console.log(`\n== ${where} ==`);
        const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' });
        await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
        const page = await context.newPage();
        const errors = [];
        page.on('console', m => {
          if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
        });
        page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
        await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
        await page.addInitScript(
          ([keys, seen]) => {
            if (sessionStorage.getItem('seeded')) return;
            sessionStorage.setItem('seeded', '1');
            localStorage.setItem('yukue.watch', JSON.stringify({ matters: [], conds: [], follow: [], seen, deadlines: keys.map(key => ({ key, title: '', date: '2000-01-01' })) }));
          },
          [keys, seen]
        );
        const text = sel => page.locator(sel).first().innerText();
        const count = sel => page.locator(sel).count();
        const isOverlay = size.width < 1180;
        await page.goto(BASE + '#watch');
        await page.waitForSelector('#w-dl .wd');
        if (isOverlay && (await count('#shell.dock-open'))) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
        const tiles = await page.$$eval('#w-dl .wd', ts =>
          ts.map(t => ({
            id: t.id,
            cls: t.className,
            left: [...t.querySelector('.wd-left').childNodes].filter(n => !(n.classList && n.classList.contains('sr'))).map(n => n.textContent).join(''),
            sr: (t.querySelector('.wd-left .sr') || { textContent: '' }).textContent,
            title: t.querySelector('.w-row-t').textContent,
            step: (t.querySelector('.wd-step') || { textContent: '' }).textContent,
            cutpast: (t.querySelector('.fd-cutpast') || { textContent: '' }).textContent,
            meta: t.querySelector('.w-row-m').textContent,
            apply: !!t.querySelector('.w-row-a button')
          }))
        );
        // 変化の文（読み上げだけの「締切：」は見ない）
        const digest = await page.$$eval('#w-digest .rows .row .row-t', rs => rs.map(r => [...r.childNodes].filter(n => !(n.classList && n.classList.contains('sr'))).map(n => n.textContent).join('').trim()));
        const wants = [];
        /** 前回からの変化として出るはずの文（同じ期限の制度がいくつあれば、その数だけ） */
        const changes = [];
        for (const p of cutProgs) {
          const tile = tiles.find(t => t.id === 'wd-prog:' + p.id);
          const cuts = [...p.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1));
          const over = p.deadline < day;
          const next = over ? null : cuts.find(c => c.date >= day);
          const passed = over ? null : cuts.filter(c => c.date < day).pop();
          const left = next ? daysUntil(day, next.date) : daysUntil(day, p.deadline);
          wants.push({ p, tile, next, passed, over, left });
          if (!tile) {
            check(where, `${p.id}：締切の札がある`, false, tiles.map(t => t.id));
            continue;
          }
          check(where, `${p.id}：札の締切は、制度の締切`, flat(tile.meta).startsWith(flat(`締切 ${mdw(p.deadline)}`)), tile.meta);
          if (over) {
            check(where, `${p.id}：締切を過ぎたら、手順の期限のことは言わず「締切を過ぎました」`, tile.left === '締切を過ぎました' && tile.cls.includes('past') && !tile.step && !tile.cutpast && !tile.apply, tile);
            check(where, `${p.id}：締切を過ぎたら、変化として知らせない`, !digest.some(t => cuts.some(c => t.startsWith(c.what))), digest);
          } else if (next) {
            const want = left === 0 ? 'きょうまで' : `あと${left}日`;
            check(
              where,
              `${p.id}：期限（${next.date}）の前は、大きな数は期限まで（${want}）。何がいつまでかの札と、締切`,
              tile.left === want && tile.sr === `（${next.what}の期限）` && flat(tile.step) === flat(`${next.what}${mdw(next.date)}まで`) && !tile.cutpast && tile.cls.includes('near') === left <= 7 && tile.apply === !!p.apply,
              tile
            );
            // 前回見たときは、まだ14日より先で、いま14日以内なら、変化
            if (daysUntil(seenDay, next.date) > 14 && left <= 14) changes.push(left === 0 ? `${next.what}は、きょうが期限です` : `${next.what}の期限が近づいています（あと${left}日）`);
            else check(where, `${p.id}：手順の期限が前回から14日以内のままなら、変化として知らせない`, !digest.some(t => t.startsWith(next.what)), digest);
          } else if (passed) {
            check(
              where,
              `${p.id}：期限（${passed.date}）を過ぎたら「あと何日」ではなく、ひとことと、制度のカードと同じ注意の文`,
              tile.left === '依頼済みの人だけ' && tile.cls.includes('wd-cutpast') && !tile.cls.includes('near') && !tile.step && flat(tile.cutpast) === flat(`${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`) && tile.apply === !!p.apply,
              tile
            );
            if (passed.date >= seenDay) changes.push(`${passed.what}は${md(passed.date)}で締め切られました`);
          }
        }
        for (const c of new Set(changes)) {
          const n = changes.filter(x => x === c).length;
          check(where, `前回からの変化：「${c}」を、制度ごとに1件（${n}件）`, digest.filter(t => t === c).length === n, digest);
        }
        // 並び：受付中（動く日の近い順）→ 手順の期限を過ぎたもの → 締切を過ぎたもの
        const rank = t => (t.cls.includes('past') && !t.cls.includes('wd-cutpast') ? 2 : t.cls.includes('wd-cutpast') ? 1 : 0);
        const ranks = tiles.map(rank);
        check(where, '締切の札の並び：受付中 → 手順の期限を過ぎたもの → 締切を過ぎたもの', ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), tiles.map(t => `${rank(t)}:${t.id}`));
        if (mid) {
          const at = tiles.findIndex(t => t.id === 'wd-jg:' + mid.id);
          const w0 = wants.find(x => x.tile);
          const j = w0 ? tiles.indexOf(w0.tile) : -1;
          if (at >= 0 && j >= 0 && mid.end >= day) {
            const before = w0.next ? true : w0.passed ? false : null;
            if (before !== null) check(where, `並び：手順の期限の前は期限の日で並べ、過ぎたら受付中の補助金（${mid.end}締切）のあと`, before ? j < at : j > at, tiles.map(t => t.id));
          }
        }
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator('#w-dl').screenshot({ path: path.join(SHOTS, `watch-cutoff-${day}-${size.name}-${scheme}.png`) });
        }
        // 横にはみ出さない
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
        check(where, '横にはみ出さない：ウォッチ（時計を動かす）', m.doc <= m.win && m.body <= m.win, m);

        if (size.name === '1440' && scheme === 'light') {
          // チャット：「締切が近いものは？」も、同じ日とことば
          if (!(await count('#shell.dock-open'))) {
            await page.click('.hdr .btn-ai');
            await page.waitForSelector('#shell.dock-open');
          }
          const k = await count('.dock .msg.ai');
          await page.fill('#q', '締切が近いものは？');
          await page.keyboard.press('Enter');
          await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelectorAll('.dock .msg.ai .act').length > 0, k, { timeout: 15000 });
          await page.waitForTimeout(200);
          const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
          for (const w of wants) {
            if (!w.tile) continue;
            const line = (ans.split('\n').find(l => l.startsWith(`・${w.tile.title}：`)) || '').trim();
            if (w.over) check(where, `チャット：${w.p.id} の締切を過ぎたら「締切を過ぎました」`, line.endsWith('（締切を過ぎました）'), line);
            else if (w.next)
              check(
                where,
                `チャット：${w.p.id} は、手順の期限を先に言う`,
                line.includes(w.left === 0 ? `${w.next.what}は、きょう（${md(w.next.date)}）まで。申請の締切は${md(w.p.deadline)}` : `${w.next.what}は${md(w.next.date)}まで（あと${w.left}日）。申請の締切は${md(w.p.deadline)}`),
                line
              );
            else if (w.passed) check(where, `チャット：${w.p.id} は、期限を過ぎたことを言い、「あと何日」と言わない`, line.includes(`${w.passed.what}は${md(w.passed.date)}で締め切られました。すでに依頼した人だけが、${md(w.p.deadline)}`) && !line.includes('あと'), line);
          }
          // 「確認しました」のあと、ホームの「これからの節目と締切」も同じ日とことば（ホームに出る3行の中のもの）
          if (await count('#w-digest button:has-text("確認しました")')) await page.click('#w-digest button:has-text("確認しました")');
          await page.evaluate(() => {
            window.location.hash = 'home';
          });
          await page.waitForSelector('section.view[data-view="home"]');
          const rows = await page.$$eval('#homeWatchRows .row', rs => rs.map(r => ({ d: r.querySelector('.row-d').textContent, t: r.querySelector('.row-t').textContent, s: r.querySelector('.row-s').textContent })));
          for (const w of wants) {
            if (!w.tile || w.over || tiles.indexOf(w.tile) >= 3) continue;
            const dot = ymd => `${ymd.slice(5, 7)}.${ymd.slice(8, 10)}`;
            if (w.next) check(where, `ホーム：${w.p.id} の行は、期限の日と名前`, rows.some(r => r.d === dot(w.next.date) && r.t === `${w.next.what}の期限` && r.s.includes(w.tile.title)), rows);
            else if (w.passed) check(where, `ホーム：${w.p.id} の行は、締切の日と、期限を過ぎたこと`, rows.some(r => r.d === dot(w.p.deadline) && r.t === `${w.tile.title}の締切` && r.s.includes(`${w.passed.what}は${md(w.passed.date)}で締め切られました`)), rows);
          }
          // 札の題から、制度のカード（手順の期限の札と説明がある）を開く
          await page.evaluate(() => {
            window.location.hash = 'watch';
          });
          await page.waitForSelector('#w-dl .wd');
          const w0 = wants.find(x => x.tile && !x.over);
          if (w0) {
            await page.click(`[id="wd-prog:${w0.p.id}"] .w-row-t button`);
            await page.waitForSelector(`[id="prog-${w0.p.id}"]`);
            const hash = await page.evaluate(() => location.hash);
            const card = `[id="prog-${w0.p.id}"]`;
            check(where, `札の題から、制度のカード（#find/${w0.p.id}）を開き、同じ期限の札か注意の文がある`, hash === `#find/${w0.p.id}` && (await count(w0.next ? `${card} .fd-cut` : `${card} .fd-cutpast`)) === 1, hash);
          }
        }

        // 待ち受けに合った行も、同じ補助金の制度の手順の期限で読む：期限の前は何がいつまでかの札（制度のカードと同じことば）と締切、
        // 過ぎたら「依頼済みの人だけ」と制度のカードと同じ注意の文（受付中のようには見せない）。締切を過ぎたら、どちらも出さない
        if (condWords.length) {
          await page.evaluate(words => {
            const w = JSON.parse(localStorage.getItem('yukue.watch'));
            w.conds = words.map((word, i) => ({ id: `bc-cut-${i}`, q: `${word}が出たら`, kind: [], words: [word], aud: [], theme: [], area: [] }));
            localStorage.setItem('yukue.watch', JSON.stringify(w));
          }, condWords);
          await page.goto(BASE + '#watch');
          await page.reload();
          await page.waitForSelector('[id="ws-bc-cut-0"]');
          if (isOverlay && (await count('#shell.dock-open'))) {
            await page.click('.dock .icon-btn');
            await page.waitForSelector('#shell:not(.dock-open)');
          }
          for (const b of await page.locator('[id^="ws-bc-cut-"] button[aria-controls^="wsl-"][aria-expanded="false"]').all()) await b.click();
          const hits = await page.$$eval('[id^="ws-bc-cut-"] .whit', rs =>
            rs.map(r => ({
              title: r.querySelector('.w-row-t .w-lk').textContent,
              meta: r.querySelector('.w-row-m').textContent,
              st: (r.querySelector('.w-row-m .st') || { textContent: '' }).textContent,
              step: (r.querySelector('.wd-step') || { textContent: '' }).textContent,
              cutpast: (r.querySelector('.fd-cutpast') || { textContent: '' }).textContent,
              watchBtn: !!r.querySelector('.w-row-a button')
            }))
          );
          for (const w of wants) {
            const title = hitTitle(w.p);
            const h = hits.find(x => x.title === title);
            if (w.over) {
              check(where, `待ち受けの行：${w.p.id} は締切を過ぎたら、手順の期限のことも締切も出さない`, !h || (!h.st && !h.step && !h.cutpast && !h.meta.includes('締切') && !h.watchBtn), h || hits.map(x => x.title));
            } else if (!h) {
              check(where, `待ち受けの行：${w.p.id}（「${title}」）が条件に合う`, false, hits.map(x => x.title));
            } else if (w.next) {
              check(
                where,
                `待ち受けの行：${w.p.id} は期限（${w.next.date}）の前、何がいつまでかの札（制度のカードと同じことば）と締切`,
                flat(h.step) === flat(`${w.next.what}${w.left === 0 ? 'きょうまで' : `あと${w.left}日`}（${md(w.next.date)}まで）`) && !h.st && !h.cutpast && flat(h.meta).includes('締切') && h.watchBtn,
                h
              );
            } else if (w.passed) {
              check(
                where,
                `待ち受けの行：${w.p.id} は期限（${w.passed.date}）を過ぎたら「依頼済みの人だけ」と注意の文。何がいつまでかの札は出さない`,
                h.st === '依頼済みの人だけ' && !h.step && flat(h.cutpast) === flat(`${w.passed.what}は${md(w.passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`) && flat(h.meta).includes('締切'),
                h
              );
            }
          }
          // 日付・時刻・「あと何日」は、途中で折り返さない（「12」と「月4日」、「17」と「時」に分かれない）
          const torn = await page.$$eval('#w-dl .w-nw, #w-stand .w-nw', es => es.filter(e => e.getClientRects().length > 1).map(e => e.textContent));
          check(where, '締切の札と待ち受けの行：日付・時刻・「あと何日」は途中で折り返さない', (await count('#w-dl .w-nw')) > 0 && torn.length === 0, torn);
          if (SHOTS) await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-cutoff-hits-${day}-${size.name}-${scheme}.png`) });
          const m2 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
          check(where, '横にはみ出さない：待ち受けに合った行（時計を動かす）', m2.doc <= m2.win && m2.body <= m2.win, m2);
        }
        check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    } else {
      console.log('\n（先に済ませる手順の期限のある制度がないので、ウォッチの締切で時計を動かす確かめはしない）');
    }
  }

  /* ---------- データが読めないとき ---------- */
  {
    const where = '読み込みの失敗';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    let fail = true;
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (fail && url.includes('/data/budget/')) return route.fulfill({ status: 503, body: 'busy' });
      if (fail && url.includes('/data/updates/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"items": [' });
      if (url.includes('/data/programs/jgrants.json')) return route.fulfill({ status: 404, body: '' });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE + '#flow');
    await page.waitForSelector('.state[role="alert"]');
    const msg = await page.locator('.state').innerText();
    check(where, '読めなかったことと、理由を伝える', msg.includes('データを読み込めませんでした') && msg.includes('data/budget/fy2026.json') && msg.includes('503') && msg.includes('JSON として読めませんでした'), msg);
    check(where, '上のナビは出ている', (await page.locator('.hdr .nav a[aria-current="page"]').innerText()) === 'お金の流れ', undefined);
    fail = false;
    await page.click('.state button');
    await page.waitForSelector('section.view[data-view="flow"]');
    check(where, '「もう一度読み込む」で読み直せる', (await page.locator('svg.fl g.nd').count()) > 5, undefined);
    // 必須でないファイル（Jグランツ）が無くても、画面は出る
    await page.evaluate(() => {
      window.location.hash = 'find';
    });
    await page.waitForSelector('section.view[data-view="find"]');
    await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
    check(
      where,
      'Jグランツが読めなくても、ほかは動く（まだ集めていないと伝え、読み直せる）',
      (await page.locator('#v-find .fd-jg-state h2').innerText()) === 'Jグランツの補助金は、まだ集めていません' && (await page.locator('#v-find .fd-jg-state button:has-text("もう一度読み込む")').count()) === 1,
      await page.locator('#v-find .fd-jg-state').innerText()
    );
    await page.evaluate(() => {
      window.location.hash = 'about';
    });
    await page.waitForSelector('section.view[data-view="about"]');
    check(where, '読めなかったファイルを「このサイトについて」に出す', (await page.locator('#v-about').innerText()).includes('読み込めなかったデータ：programs/jgrants.json'), undefined);
    await context.close();
  }

  /* ---------- 読み込み中、動きを減らす設定 ---------- */
  {
    const where = '読み込み中・動きを減らす';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    let release;
    const gate = new Promise(r => (release = r));
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.includes('/data/')) await gate;
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE);
    await page.waitForSelector('.state[role="status"]');
    check(where, '読み込み中の表示', (await page.locator('.state').innerText()).trim() === 'データを読み込んでいます…', undefined);
    release();
    await page.waitForSelector('section.view[data-view="home"]');
    const t0 = Date.now();
    await page.click('.dock .sugg button >> nth=1');
    await page.waitForSelector('.dock .msg.ai .act');
    check(where, '動きを減らす設定では、答えを一度に出す', Date.now() - t0 < 1500, Date.now() - t0);
    const dur = await page.evaluate(() => getComputedStyle(document.querySelector('.fl .rib')).transitionDuration);
    check(where, '動きを減らす設定では、図の変化を待たせない', dur === '0s', dur);
    await context.close();
  }

  await browser.close();

  console.log('\n---- まとめ ----');
  for (const s of summary) {
    console.log(`${s.where}: コンソールのエラー・警告 ${s.errors} 件 ／ 止めた外へのリクエスト ${s.blockedExternal.join(', ') || 'なし'}`);
  }
  console.log(`確認 ${checks} 件、うち失敗 ${failures.length} 件`);
  if (failures.length) {
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
  }
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});
