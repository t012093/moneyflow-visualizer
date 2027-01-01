/*
 * 部分「watch」：ウォッチ。
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { STEP, COL, under, widths, PHONES } = require('../lib/steps.cjs');
const {
  BASE, SHOTS, SIZES, SCHEMES, DAY_MS, JARGON, check, skip, upFill, listedGrants, pickByTheme, STOPPED, stopOf, plainWord, plainSaid, saidDone, DIET_WORDS, isMovingMatter,
  daysUntil, jst, fontsSettled, newestAt, UP_LIST, upAt, viewSel
} = require('../lib/kit.cjs');
const { lookedAt } = require('../lib/visit.cjs');
const { namer } = require('./shared/bills.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { cutoffCase, cutoffOn, openCutoff } = require('./shared/cutoffs.cjs');
const { lateMatterOf, lateWatch, holdReading, holdStill } = require('./shared/late.cjs');
const { midnightFacts } = require('./shared/midnight.cjs');
const { REPLIES, openNoFile } = require('./shared/nofile.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
const { addDays } = cases;
const { revealStops } = require('./shared/reveal.cjs');
const { sureYes } = require('./shared/records.cjs');
const { STAGE_FRAMES, STOP_FRAMES, stageFacts, ranOnce, openStages, openStopped } = require('./shared/stages.cjs');
/**
 * はじめの一歩に出す候補の並び：動いている案件を、top の付いたもの（成立の前のもの、成立したものの順）、公布の前のもの、公布されたものの順に。
 * それぞれの中では、案件の一覧の並びのまま。6件まで
 */
function startOrder(moving) {
  const before = (m, step) => {
    const at = m.steps.indexOf(step);
    return at < 0 || m.cur < at;
  };
  const groups = [m => m.top && before(m, '成立'), m => m.top && !before(m, '成立'), m => !m.top && before(m, '公布'), m => !m.top && !before(m, '公布')];
  return groups.flatMap(g => moving.filter(g)).slice(0, 6).map(m => m.id);
}
/** matters.json の、はじめの一歩に出す候補 */
const fileStartIds = file => startOrder(file.items.filter(isMovingMatter));

/**
 * matters.json が無いときの候補：段階の付いた議案と、人が書いた動きを、新しい順に。
 * top の印は、中身が決まっていく途中（公布の前）で、重要度が70以上のもの
 */
function derivedStartIds(items) {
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
    // 出来事の文から止まったと読むのは、国会の議案だけ（画面の matterFromUpdate と matterStop：人が書いた動きの案件は、止まった印を持たない）
    const moving = cur < steps.length - 1 && !(isBill(u) && STOPPED.test(text));
    const pub = steps.indexOf('公布');
    if (moving) out.push({ id: u.id, date: u.date, steps, cur, top: (pub < 0 || cur < pub) && u.importance >= 70 && !STOPPED.test(label) });
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1));
  return startOrder(out);
}

/** 目に見える文（読み上げだけの文 .sr を除く） */
const SEEN = `el => { const c = el.cloneNode(true); c.querySelectorAll('.sr').forEach(x => x.remove()); return c.textContent.trim(); }`;

/**
 * 締切の行のいちばん左の、大きなことば（docs/dates.md）：きょう・あした・あと2〜99日、100日より先は日付そのもの（折れるのは「2027年」のあとだけ）
 */
const bigLeft = (today, date) => {
  const n = daysUntil(today, date);
  return n === 0 ? 'きょう' : n === 1 ? 'あした' : n > 99 ? forms.dayText(date, today) : `あと${n}日`;
};

/** sel のボタンの、読み上げの名前（Chromium の読み上げの木から。見えない文と aria-hidden も入れた、ほんとうに聞こえる名前） */
async function axNames(page, sel) {
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: sel });
  const out = [];
  for (const nodeId of nodeIds) {
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    const b = nodes.find(x => !x.ignored && x.role && x.role.value === 'button');
    if (b) out.push(b.name.value);
  }
  await cdp.detach();
  return out;
}

/**
 * 「前回からの動き」の数が、出ているところのどれでも同じか：上のメニューの数、帯の1文の数（動きが無いとき・新しい情報がまだ無いときは、数を書かない）、
 * 行の数（はじめは3件まで見せて、残りは「ほかのN件も見る」）。同じ数を、見えない文でもう一度は言わない（変わるたびに読まれる所）。帯のメニューの数（締切・案件・待ち受け・分野）も、
 * 節の数と、外した行を除いた行の数と同じ。返すのは、読んだもの全部（ok のほかは、失敗したときに見る）
 */
async function sameCount(page) {
  return page.evaluate(() => {
    const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const num = el => (el ? Number(el.textContent.replace(/[^0-9]/g, '')) : 0);
    const heads = [...document.querySelectorAll('.hdr a[href="#watch"] .nav-n')].filter(vis);
    const band = num(document.querySelector('#w-digest .k-ans .n'));
    const again = [...document.querySelectorAll('#w-digest .sr')].map(e => e.textContent).filter(t => /\d件/.test(t));
    const rows = [...document.querySelectorAll('#w-moved .w-mv')];
    const shown = rows.filter(vis).length;
    const more = [...document.querySelectorAll('#w-moved .k-rest button')].filter(vis).map(b => b.textContent)[0] ?? '';
    const parts = ['w-dl', 'w-m', 'w-stand', 'w-follow'].map((id, i) => {
      const item = document.querySelectorAll('#v-watch .k-local li')[i];
      return { id, menu: num([...(item?.querySelectorAll('.n') ?? [])].filter(vis)[0]), side: num(document.querySelector(`#${id} .k-cnt .n`)), rows: id === 'w-follow' ? document.querySelectorAll('#w-follow [aria-pressed="true"]').length : document.querySelectorAll(`#${id} .wd, #${id} .wm, #${id} .ws`).length };
    });
    const out = { header: heads.length > 1 ? -1 : num(heads[0]), band, again, rows: rows.length, shown, more, parts, answer: document.querySelector('#v-watch .k-ans')?.textContent ?? '' };
    const rest = Number((/^ほかの(\d+)件も見る$/.exec(more) ?? [0, 0])[1]);
    out.ok = out.header === band && band === rows.length && again.length === 0 && shown + rest === rows.length &&
      (band > 0 || !document.querySelector('#w-moved')) && parts.every(p => p.menu === p.side && p.side === p.rows);
    return out;
  });
}

/**
 * 日付（「12月25日（金）」）・時刻（「17時」）・「あと何日」・件数と金額（「24件」「50万円」）が、行の途中で折れていないか。sel の中の、目に見える文を
 * 1文字ずつの矩形で見る（年のある日付が折れてよいのは「2027年」のあとだけ：docs/dates.md）。返すのは、見つけた数と、折れたもの
 */
const tornWords = (page, sel) =>
  page.evaluate(sel => {
    const WORD = /\d{1,2}月\d{1,2}日(?:（[日月火水木金土]）)?|\d{1,2}時(?:\d{1,2}分)?|あと[\d,]+日|[\d,.]+(?:万|億|兆)?(?:円|件)/g;
    const out = { n: 0, torn: [] };
    const blocks = new Set();
    for (const root of document.querySelectorAll(sel)) {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (n.parentElement.closest('.sr') || !n.parentElement.getClientRects().length) continue;
        let b = n.parentElement;
        while (['inline', 'contents'].includes(getComputedStyle(b).display)) b = b.parentElement;
        blocks.add(b);
      }
    }
    for (const b of blocks) {
      const cs = [];
      const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (n.parentElement.closest('.sr')) continue;
        for (let i = 0; i < n.length; i++) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const x = [...r.getClientRects()].find(y => y.width > 0);
          if (x) cs.push({ c: n.data[i], top: x.top, bottom: x.bottom, left: x.left });
        }
      }
      const text = cs.map(x => x.c).join('');
      for (const m of text.matchAll(WORD)) {
        out.n++;
        const part = cs.slice(m.index, m.index + m[0].length);
        // 次の行に落ちると、左へもどり、上の端が前の字の下の端より下になる（字の大きさがちがう「あと」「12」「日」は、同じ行でも上の端がずれる）
        if (part.some((x, i) => i > 0 && x.left < part[i - 1].left && x.top >= part[i - 1].bottom - 4)) out.torn.push(`「${m[0]}」 ${text.slice(Math.max(0, m.index - 12), m.index + 16)}`);
      }
    }
    return out;
  }, sel);

/** 「その後は？」の位置（開いた中身の左上から）。追っている案件の行を、どれも開いて測り、また閉じる */
const askPlaces = page =>
  page.evaluate(async () => {
    const drawn = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const rows = [...document.querySelectorAll('#v-watch li.wm')].filter(a => a.querySelector('.k-act button[aria-expanded]'));
    for (const a of rows) a.querySelector('.k-act button[aria-expanded="false"]')?.click();
    await drawn();
    const out = rows.map(a => {
      const wlog = a.querySelector('[id^="wlog-"]');
      const box = wlog.getBoundingClientRect();
      // 載せている記録が古い案件だけは、段階の線のすぐ下に、いつの記録かの1行がある（components/StaleLine.tsx の StaleRecord）。その分は除いて測る
      const old = wlog.firstElementChild && wlog.firstElementChild.matches('.life-asof') ? wlog.firstElementChild.getBoundingClientRect().bottom - box.top : 0;
      const r = [...a.querySelectorAll('[id^="wlog-"] button')].find(x => x.textContent.includes('その後は'))?.getBoundingClientRect();
      const px = v => Math.round(v * 10) / 10;
      return { id: a.id, left: r ? px(r.left - box.left) : null, top: r ? px(r.top - box.top - old) : null, seen: !!r && r.height > 0 };
    });
    for (const a of rows) a.querySelector('.k-act button[aria-expanded="true"]')?.click();
    await drawn();
    return out;
  });

/** ことばだけ：読み上げだけの文（.sr）と札「AI要約」、空白を除いた文字（evaluateAll に渡す） */
const readPlain = els =>
  els.map(a => {
    const c = a.cloneNode(true);
    for (const x of c.querySelectorAll('.up-ai, .sr')) x.remove();
    return c.textContent.replace(/\s+/g, '');
  });

const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

/**
 * ウォッチを、はじめから終わりまで続けて使う：はじめに → 案件を足す → 中身を開く → 待ち受けを保存する → 制度をさがすで締切をウォッチする →
 * 分野を追う（ホームにその分野の動き）→ 前回からの動き（ナビ・ホームと同じ数）→ 確認ずみにする → 読み込み直しても残る →
 * 政策の動きの「ウォッチ中」の印 → マイページで、ウォッチをすべて消す → まだウォッチしていない案件を、アドレスで指して開く
 */
async function walk(v) {
  const { where, data, today, NOW_MS, isOverlay, go, noOverflow, text, count, shot, openDock, closeDock, headerCount, caseOf } = v;
  let page = await v.open();
  v.onPage(p => (page = p));
  if (isOverlay) await closeDock();
  await go('watch');
  const W = '#v-watch';
  const GRANT_MODE = '#v-find .fd-modes button:has-text("受付中の補助金")';
  const firstText = await text(W);
  check(where, 'ウォッチ：はじめては「はじめに」を出し、変化の欄と数は出さない', (await count(`${W} #w-start`)) === 1 && (await count(`${W} #w-digest, ${W} #w-moved`)) === 0 && (await headerCount()) === 0, await headerCount());
  check(where, 'ウォッチ：何のための画面かを1文で', (await text(`${W} .k-band .k-sup`)).includes('動いたことをここにまとめて出します'), await text(`${W} .k-band .k-sup`));
  check(where, 'ウォッチ：「サンプル」と書かない', !firstText.includes('サンプル'), undefined);
  check(
    where,
    'ウォッチ：あらかじめ置いたものはない',
    (await count(`${W} .wm`)) + (await count(`${W} .ws`)) + (await count(`${W} .wd`)) === 0 && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null,
    undefined
  );
  // 候補の案件：matters.json の、動いている案件（無ければ、動きから組み立てた案件）
  const suggIds = await page.locator(`${W} #w-start button[id^="wa-"]`).evaluateAll(bs => bs.map(b => b.id.slice(3)));
  const startWant = data.matters ? fileStartIds(data.matters) : derivedStartIds(data.updates.items);
  check(where, 'ウォッチ：候補は、動いている案件（top の付いたものが先で、成立したものはそのあと。つぎに公布の前のもの、公布されたもの。6件まで）', suggIds.length > 0 && suggIds.join() === startWant.join(), { suggIds, startWant });
  // 待ち受けの例：いまのデータで合うものがある2〜3件。合う数の多い順
  const examples = await page.locator(`${W} #w-start .w-ex button`).evaluateAll(bs =>
    bs.map(b => [b.firstChild.textContent, Number((/^いま(\d+)件$/.exec(b.querySelector('small').textContent) || [0, 0])[1])])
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
  check(where, 'ウォッチ：足すと「はじめに」は消え、前回からの変化の欄になる', (await count(`${W} #w-start`)) === 0 && (await count('#w-digest[aria-live="polite"]')) === 1, undefined);
  const trackSteps = await count(`${card} ol.life > li`);
  check(where, 'ウォッチ：案件の段階の線と「いま」', (mfile ? trackSteps === mfile.steps.length : trackSteps >= 1) && (await count(`${card} ol.life > li[aria-current="step"]`)) === 1, trackSteps);
  if (mfile && mfile.open && mfile.open.length) {
    const qchips = await page.locator(`${card} .tk-q .qchip`).evaluateAll(bs => bs.map(b => b.className.replace('qchip', '').trim()));
    check(where, 'ウォッチ：まだ決まっていないことを、段階の下に札で（塗り＝未定と発表、点線＝書かれていない）', JSON.stringify(qchips) === JSON.stringify(mfile.open.map(o => o.basis)), qchips);
  } else {
    // 候補の1つめの案件に無ければ、まだ決まっていないことのある実際の動いている案件（無ければ、動いている案件に、次の段階で決まる点を
    // 2つ足したもの）を写して候補のいちばん前に置いた、作った場合の文脈で見る（cases.cjs の openMatter）。ウォッチを空にして、その候補を押す
    const omC = await caseOf('ウォッチ：まだ決まっていないことを、段階の下に札で', null, () => cases.openMatter(data), `候補の1つめの案件（${mid}）に、まだ決まっていないことが無い`, '#watch', async () => {
      await page.evaluate(() => localStorage.removeItem('yukue.watch'));
      await page.reload();
      await page.waitForSelector(`${W} #w-start`);
      if (isOverlay) await closeDock();
    });
    const om = omC.item;
    if (om) {
      await page.click(`[id="wa-${om.id}"]`);
      await page.waitForSelector(`[id="wm-${om.id}"]`);
      const qchips = await page.locator(`[id="wm-${om.id}"] .tk-q .qchip`).evaluateAll(bs => bs.map(b => b.className.replace('qchip', '').trim()));
      check(where, 'ウォッチ：まだ決まっていないことを、段階の下に札で（塗り＝未定と発表、点線＝書かれていない）', JSON.stringify(qchips) === JSON.stringify(om.open.map(o => o.basis)), qchips);
    }
    await omC.done();
  }
  // 2. 中身を開く
  const openBtn = page.locator(`${card} .k-act button[aria-expanded]`);
  check(where, 'ウォッチ：中身は、はじめは閉じている', (await openBtn.getAttribute('aria-expanded')) === 'false' && !(await page.locator(`[id="wlog-${mid}"]`).isVisible()), undefined);
  await openBtn.click();
  const more = await page.locator(`[id="wlog-${mid}"]`).innerText();
  check(
    where,
    'ウォッチ：開くと、内容・まだ決まっていないこと・次の節目・これまでの経過・公式ページ、「その後は？」',
    (await openBtn.getAttribute('aria-expanded')) === 'true' && ['内容', 'まだ決まっていないこと', '次の節目', 'これまでの経過', 'その後は？'].every(w => more.includes(w)) && (!mfile || !(mfile.links || []).length || more.includes('公式ページ')),
    more.slice(0, 200)
  );
  const dropName = await page.locator(`[data-drop="matter:${mid}"]`).evaluate(b => b.textContent);
  check(where, 'ウォッチ：行の「外す」は、何のウォッチをやめるのかも、読み上げで言う', /^外す：.*「.+」のウォッチをやめる$/.test(dropName) && (!mfile || dropName.includes(mfile.title)), dropName);
  if (mfile) check(where, 'ウォッチ：これまでの経過は、出来事の数だけ', (await count(`${card} .w-ev > li`)) === mfile.events.length, await count(`${card} .w-ev > li`));
  await noOverflow('watch（案件を開く）');

  // 3. 書いた言葉から、待ち受けを保存する（下書きの条件の札を1つ外してから）
  const [exPhrase, exHits] = examples[0] || ['GXの補助金が出たら', 0];
  await page.fill('#standInput', exPhrase);
  await page.press('#standInput', 'Enter');
  await page.waitForSelector(`${W} .w-draft`);
  const draftChips = page.locator(`${W} .w-draft .chips button`);
  const nChips = await draftChips.count();
  check(where, '待ち受け：書いた言葉を、条件の札にする', nChips >= 2, await page.locator(`${W} .w-draft`).innerText());
  check(where, '待ち受け：いま合うものの数（例の数と同じ）', (await text(`${W} .w-draft-n`)) === `いまのデータで、この条件に合うものは${exHits}件です。`, await text(`${W} .w-draft-n`));
  check(where, '待ち受け：下書きができたら「保存する」にフォーカス', (await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim())) === '保存する', undefined);
  const lastChip = await draftChips.last().getAttribute('aria-label');
  await draftChips.last().click();
  check(
    where,
    '待ち受け：札を押すと、その条件を外す',
    (await draftChips.count()) === nChips - 1 && /を外す$/.test(lastChip) && (await page.evaluate(() => !!document.activeElement.closest('.w-draft'))),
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
  // 左の数・開くボタンの数・開いた一覧の数は同じ（21件からは20件ずつ：watch.hits）。どの行にも、合った理由
  const wsN = Number(await page.locator(`[id="${ws.id}"] .k-when .n`).innerText());
  await page.click(`[id="${ws.id}"] .k-act button[aria-expanded]`);
  const whys = await page.locator(`[id="${ws.id}"] .w-hit > .k-hint`).allInnerTexts();
  check(where, '待ち受け：いま合うものと、合った理由', /いま合うもの/.test(ws.text) && ws.text.includes(`${wsN}件を見る`) && whys.length === Math.min(20, wsN) && whys.length >= 1 && whys.every(w => w.trim().length > 0), { wsN, whys: whys.slice(0, 2) });
  await page.click(`[id="${ws.id}"] .k-act button[aria-expanded]`);
  const savedW = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
  check(where, '待ち受け：この端末に保存する（yukue.watch）', !!savedW && savedW.conds.length === 1 && savedW.matters.length === 1 && savedW.matters[0].id === mid, savedW && savedW.conds);

  // 4. 制度をさがす（Jグランツ）で、締切をウォッチする
  // 締切をウォッチしたものの、ウォッチの締切の行（jgTile）と、チャットの「締切が近いものは？」の答え（jgChat）。実データでも作った場合でも同じ確かめ
  const jgTile = async (jg, jgEnd) => {
    const tile = await page.evaluate(seen => {
      const t = document.querySelector('#v-watch .wd');
      const shown = new Function('el', `return (${seen})(el)`);
      return t && { title: shown(t.querySelector('h3')), left: shown(t.querySelector('.k-when .k-days')), bar: t.style.getPropertyValue('--l'), line: !!t.querySelector('.k-line'), links: [...t.querySelectorAll('a')].map(a => a.getAttribute('href')) };
    }, SEEN);
    // 締切より前に済ませる手順の期限のある制度と同じ補助金なら、大きな数はその期限まで。期限を過ぎていれば「依頼済みの人だけ」
    const same = data.programs.find(p => (p.cutoffs || []).length && p.status !== 'closed' && [p.link, ...(p.sources || [])].some(l => l && (l.url || '').includes('/subsidy/' + jg.id.slice(3))));
    const cuts = same ? [...same.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1)) : [];
    const nextCut = cuts.find(c => c.date >= today);
    const passedCut = cuts.filter(c => c.date < today).pop();
    // 期限を過ぎて「依頼済みの人だけ」のものには、残りの日数の線を引かない（ほかの人は、もう申請できない）
    const act = nextCut ? nextCut.date : jgEnd;
    const passed = !nextCut && !!passedCut;
    const leftWant = passed ? '依頼済みの人だけ' : bigLeft(today, act);
    const lineWant = Math.min(1, Math.max(0.015, daysUntil(today, act) / 30)) * 100;
    // 人が確かめた制度と同じ補助金なら、行の名前は、どの画面とも同じその制度の短い名前
    const titleWant = same ? (same.short && same.short.name) || same.name : jg.title;
    check(where, '締切：残りの日数を大きく、線（右はしで30日）と、リンク', !!tile && tile.title === titleWant && tile.left === leftWant && tile.line === !passed && (passed || Math.abs(parseFloat(tile.bar) - lineWant) < 0.6) && tile.links.every(h => h.startsWith('https://') || h.startsWith('#')), { tile, leftWant, lineWant, titleWant });
  };
  const jgChat = async jg => {
    await openDock();
    const before = await count('.dock .msg.ai');
    await page.fill('#q', '締切が近いものは？');
    await page.keyboard.press('Enter');
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelectorAll('.dock .msg.ai .act').length > 0, before, { timeout: 15000 });
    await page.waitForTimeout(300);
    const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
    check(where, 'チャット：ウォッチしている締切を、近い順に答える', ans.includes('ウォッチしている締切は1件です') && ans.includes(jg.title), ans.slice(0, 120));
    if (isOverlay) await closeDock();
  };
  /** 受付中の補助金（Jグランツ）の一覧で、締切をウォッチできる行の1つめ（{ id: 'jg-…', title }） */
  const jgFirst = () =>
    page.evaluate(() => {
      const b = document.querySelector('#v-find .fd-jg .tog[aria-pressed="false"]');
      const row = b && b.closest('.fd-jg');
      return row ? { id: row.id, title: row.querySelector('h3').textContent.trim() } : null;
    });
  /** その行の「ウォッチする」を押して、押した状態を伝えるかを見る。返すのは、締切の日 */
  const jgWatch = async (jg, items) => {
    const g = items.find(x => 'jg-' + x.id === jg.id);
    const btn = page.locator(`[id="${jg.id}"] .tog`);
    await btn.click();
    check(where, '制度をさがす：締切をウォッチ（押した状態を伝える）', (await btn.getAttribute('aria-pressed')) === 'true' && (await btn.innerText()).trim() === 'ウォッチ中', await btn.innerText());
    return g ? g.end : null;
  };
  await go('find');
  await page.click(GRANT_MODE);
  const jg = cases.real(await jgFirst());
  let jgEnd = null;
  if (jg) {
    cases.ran(where, '制度をさがす：Jグランツの締切をウォッチ（と、ウォッチの締切の行・チャットの締切の答え）', { id: jg.id.slice(3) });
    jgEnd = await jgWatch(jg, data.jgrants.items);
  } else {
    // データの日に受付中の補助金が無ければ、作った補助金（cases.cjs の openGrant）を答える文脈で、締切をウォッチし、
    // ウォッチの締切の行とチャットの答えまでを、続けて見る（この文脈のウォッチには、締切を足さない）
    const jgC = await caseOf(
      '制度をさがす：Jグランツの締切をウォッチ（と、ウォッチの締切の行・チャットの締切の答え）',
      null,
      () => cases.openGrant(data, today),
      `${today} に受付中で締切のある補助金が、データに無い`,
      '#find',
      () => page.click(GRANT_MODE)
    );
    if (jgC.files) {
      const jgB = { id: 'jg-' + jgC.item.id, title: jgC.item.title };
      await page.fill('#jgQ', jgC.item.title);
      await page.waitForSelector(`[id="${jgB.id}"] .tog`, { timeout: 8000 }).catch(() => undefined);
      const end = await jgWatch(jgB, jgC.files['programs/jgrants.json'].items);
      await page.fill('#jgQ', '');
      await go('watch');
      if (isOverlay) await closeDock();
      await jgTile(jgB, end);
      await jgChat(jgB);
    }
    await jgC.done();
  }
  await page.click('#v-find .fd-modes button:has-text("すべての制度")');
  await go('watch');
  if (jg) await jgTile(jg, jgEnd);

  // 5. 分野をまとめて追う → ホームにその分野の動き
  for (const name of ['社会保障', '産業・エネルギー']) await page.click(`#w-follow .chips[aria-label="追う分野"] button:has-text("${name}")`);
  check(where, '分野をまとめて追う：押した状態を伝える', (await count('#w-follow .chips[aria-label="追う分野"] button[aria-pressed="true"]')) === 2, undefined);
  // メールやアプリへのお知らせはない（押せないボタンは置かず、1行で言う）
  const notify = await text('#w-follow .w-notify');
  check(where, 'お知らせは、サイトを開いたときだけ（メール・アプリは無いと言う）', notify.includes('このサイトを開いたときに出します') && notify.includes('メールやアプリへのお知らせはありません') && (await count('#w-follow button:disabled')) === 0, notify);
  await go('home');
  await page.waitForSelector('.home-follow li');
  // 題は、札「AI要約」と読み上げだけの文を除いて読む
  const followTitles = await page.locator('.home-follow li .hm-cl').evaluateAll(readPlain);
  const followWant = ['social', 'industry'].flatMap(t => pickByTheme(data.updates.items, t, 1, today)).map(u => u.title.replace(/\s+/g, ''));
  check(where, 'ホーム：追っている分野の、直近14日で重要度の高い動き', JSON.stringify(followTitles) === JSON.stringify(followWant), { followTitles, followWant });

  // 6. 前回見たのを60日前にして読み込み直す → 変化の数が、ウォッチ・ナビ・ホームでそろう
  const back = new Date(NOW_MS - 60 * 86400000).toISOString();
  await lookedAt(page, back);
  await page.reload();
  await page.waitForSelector('section.view[data-view="watch"]');
  if (isOverlay) await closeDock();
  const same = await sameCount(page);
  const n = same.band;
  check(where, 'ウォッチ：前回からの変化を数える', n >= 1, n);
  check(where, 'ウォッチ：帯の数・上のメニューの数・「前回からの動き」の行の数・節ごとの数が、みな同じ', same.ok, same);
  const parts = await page.evaluate(() => [...document.querySelectorAll('#w-digest .k-ans, #v-watch .k-band-b .btn, #v-watch .k-band-b .lnk, #w-moved .k-rows')].map(e => (e.matches('.k-rows') ? '一覧' : e.matches('.k-ans') ? '数' : e.textContent)));
  check(where, 'ウォッチ：数 → 動いたものを見る・確認ずみにする → 動きの一覧の順', JSON.stringify(parts) === JSON.stringify(['数', '動いたものを見る', '確認ずみにする', '一覧']) && (await count('#w-moved .w-mv')) === n, parts);
  // 数えはじめる日は「確認ずみにする」を押した日。この画面を見た日ではないので、「見ました」とは言わない
  const [, fromM, fromD] = jst(back).ymd.split('-').map(Number);
  const fromText = await text('#w-digest');
  check(where, 'ウォッチ：いつからあとの動きを数えているかを、日付で言う（見た日とは言わない）', fromText.includes(`${fromM}月${fromD}日`) && fromText.includes('からあとの動きを、数えています。') && !fromText.includes('見ました'), fromText);
  // 帯の文は、変わるたびに全部が読まれる（aria-live）。数と日は、見えている文で1回ずつ
  const heard = fromText.replace(/[\s\u200b]+/g, '');
  check(where, 'ウォッチ：帯の数と、いつからかは、読み上げでも1回ずつ（見えない文で、もう一度言わない）', heard.startsWith(`前回から、${n}件の動きがあります。`) && (heard.match(/件の(?:動き|変化)/g) || []).length === 1 && heard.split(`${fromM}月${fromD}日`).length === 2, heard);
  check(where, 'ウォッチ：変化の数は、ナビ（電話の幅では、メニューの外の「ウォッチ」）と同じ', (await headerCount()) === n, { header: await headerCount(), n });
  const seenDay = jst(back).ymd;
  if (mfile && mfile.events.some(e => e.date > seenDay)) {
    check(where, 'ウォッチ：前回からの出来事に「新」の印', (await page.locator(`${card} .w-new:visible`).count()) >= 1, undefined);
    // 見えない「しい」を続けて書くと、「12.14新 しい 、」と2つに分かれ、日付にくっついて読まれる
    const dates = await axNames(page, '#w-m .tk-b:has(.w-new)');
    check(where, 'ウォッチ：段階の日付の「新」は、読み上げの名前では「12.14、新しい、…」と、ひとこと', dates.length >= 1 && dates.every(t => /^(?:最新 ?)?[\d.]+ ?、新しい ?、(?:「.+」の段階に進んだ日|いちばん新しい動き)（/.test(t)), dates);
  }
  await noOverflow('watch（変化あり）');
  await shot('watch-changes');
  const movedTexts = await page.locator('#w-moved .w-mv h3 .k-go').evaluateAll(readPlain);
  await go('home');
  const homeSmall = (await page.locator('#homeWatchH').innerText()).replace(/\s+/g, '');
  const pond = await page.locator('#homeWatchRows .hm-pr.is-go').evaluateAll(rs => rs.filter(r => r.querySelector('.hm-pd').textContent !== 'これから').map(r => ({ text: r.querySelector('h3 .hm-cl').textContent.replace(/\s+/g, ''), near: false })));
  // 近い締切の知らせは、すぐ下の締切の行（.hm-pr。押すところが無い）が言うので、変化の行にはしない
  const dueRows = await page.locator('#homeWatchRows .hm-pr:not(.is-go)').count();
  const at = pond.map(p => movedTexts.indexOf(p.text));
  check(
    where,
    'ホーム：ウォッチ中の動きの数も同じ',
    homeSmall === `ウォッチ中の変化は${n}件。` && pond.length <= 3 && pond.length + dueRows >= Math.min(3, n) && at.every((x, i) => x >= 0 && (i === 0 || at[i - 1] < x)),
    { homeSmall, pond, dueRows, movedTexts }
  );
  // チャット：「締切が近いものは？」（作った場合は、上で見た）
  if (jg) await jgChat(jg);

  // 7. 「確認ずみにする」で0件に。読み込み直しても残る
  await go('watch');
  await page.click('#v-watch .k-band-b button:has-text("確認ずみにする")');
  // 画面の時計は、データを集めたあと。確認ずみにした時よりあとの情報はまだ無いので、「動きはありません」とは言い切らない
  const unread = forms.unread(newestAt(data), today);
  check(
    where,
    'ウォッチ：「確認ずみにする」で、新しい情報はまだ無いと言い、数を消す（大きな0は出さない）',
    (await text('#w-digest .k-ans')) === unread.answer && (await count('#w-digest .n, #w-moved')) === 0 && (await sameCount(page)).ok && (await headerCount()) === 0 && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'w-digest',
    await text('#w-digest')
  );
  check(where, 'ウォッチ：いつ集めた情報までかと、このあとどうなるかを言う', (await text('#w-digest .k-sup')) === unread.body, await text('#w-digest'));
  const seenNow = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).seen);
  check(where, 'ウォッチ：見た時刻を保存する', seenNow > back, seenNow);
  await page.reload();
  await page.waitForSelector('section.view[data-view="watch"]');
  if (isOverlay) await closeDock();
  check(
    where,
    'ウォッチ：読み込み直しても残る（案件・待ち受け・締切・0件）',
    (await count(card)) === 1 && (await count(`[id="${ws.id}"]`)) === 1 && (await count('#v-watch .wd')) === (jg ? 1 : 0) && (await text('#w-digest .k-ans')) === unread.answer && (await headerCount()) === 0,
    undefined
  );
  // 政策の動きにも「ウォッチ中」の印
  const watchedUp = (mfile ? [...(mfile.updateIds || []), ...mfile.events.map(e => e.updateId)] : [mid]).find(id => id && data.updates.items.some(u => u.id === id && !u.noise));
  if (watchedUp) {
    await go(UP_LIST);
    await upFill(page, data.updates.items.find(u => u.id === watchedUp).title);
    check(where, '政策の動き：ウォッチしている案件に「ウォッチ中」の印', (await page.locator(`[id="up-${watchedUp}"] .w-on`).count()) === 1, watchedUp);
    await upFill(page, '');
  } else skip(where, '政策の動き：ウォッチしている案件に「ウォッチ中」の印', `ウォッチした案件（${mid}）の動きが、政策の動きに無い`);

  // 8. マイページで、ウォッチをすべて消す（確かめてから）
  await go('me');
  await page.click('#v-me button:has-text("ウォッチをすべて消す")');
  check(where, 'ウォッチを消す前に、たしかめる', (await text('#me-keep .k-sure .k-text')) === 'ウォッチを、すべて消します。もとに戻せません。' && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) !== null, undefined);
  await sureYes(page, '#me-keep');
  check(
    where,
    'ウォッチをすべて消す',
    (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null && (await text('#v-me #me-keep [role="status"]')) === 'ウォッチを、すべて消しました。' && (await count('#v-me button:has-text("ウォッチをすべて消す")')) === 0,
    undefined
  );
  await go('watch');
  check(where, 'ウォッチ：消したあとは「はじめに」に戻る', (await count(`${W} #w-start`)) === 1 && (await headerCount()) === 0, undefined);

  // 9. まだウォッチしていない案件を、アドレスで指して開く（さがした結果などから来たとき）
  if (data.matters && data.matters.items.length) {
    // 候補のボタンに並ばない案件でも開けること（一覧のいちばん後ろの案件でためす）
    const pm = data.matters.items[data.matters.items.length - 1];
    const openAt = async id => {
      await page.evaluate(h => {
        window.location.hash = h;
      }, 'watch/' + encodeURIComponent(id));
      await page.waitForSelector(`li[id="wa-${id}"]`);
      await page.waitForTimeout(150);
    };
    await openAt(pm.id);
    const pv = `li[id="wa-${pm.id}"]`;
    check(
      where,
      'ウォッチ：まだウォッチしていない案件をアドレスで開くと、その中身を、帯のすぐ下に出す',
      (await count(`[id="wa-${pm.id}"]`)) === 1 &&
        (await text(`${pv} h3`)) === namer(data)(pm) &&
        (await count(`${pv} ol.life > li`)) === pm.steps.length &&
        (await page.locator(`${pv} [id="wlog-${pm.id}"]`).isVisible()) &&
        (await count(`${pv} button:has-text("ウォッチする")`)) >= 1 &&
        (await page.evaluate(() => document.querySelector('#v-watch .k-sec').id)) === 'w-this' &&
        (await page.evaluate(id => document.activeElement && document.activeElement.id === 'wa-' + id, pm.id)) &&
        (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null,
      { title: await text(`${pv} h3`), focus: await page.evaluate(() => document.activeElement && document.activeElement.id) }
    );
    await noOverflow('watch（まだウォッチしていない案件）');
    await shot('watch-preview');
    await page.click(`${pv} .k-acts button:has-text("とじる")`);
    await page.waitForSelector(pv, { state: 'detached' });
    check(where, 'ウォッチ：「とじる」で、いつものウォッチに戻る', (await page.evaluate(() => location.hash)) === '#watch' && (await count(`${W} #w-start`)) === 1, await page.evaluate(() => location.hash));
    await openAt(pm.id);
    await page.click(`${pv} .k-act button:has-text("ウォッチする")`);
    await page.waitForSelector(`li[id="wm-${pm.id}"]`);
    check(
      where,
      'ウォッチ：その行の「ウォッチする」で、追っている案件に入る',
      (await count(pv)) === 0 &&
        (await page.evaluate(() => location.hash)) === '#watch' &&
        (await page.evaluate(id => JSON.parse(localStorage.getItem('yukue.watch')).matters.some(m => m.id === id), pm.id)),
      await page.evaluate(() => location.hash)
    );
    // ウォッチしている案件を指したときは、追っている案件の行まで動かす（上には出さない）
    await go('home');
    await page.evaluate(h => {
      window.location.hash = h;
    }, 'watch/' + encodeURIComponent(pm.id));
    await page.waitForSelector(`li[id="wm-${pm.id}"]`);
    await page.waitForTimeout(150);
    check(
      where,
      'ウォッチ：ウォッチしている案件をアドレスで開くと、その行まで動かす',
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
  } else skip(where, 'ウォッチ：まだウォッチしていない案件を、アドレスで指して開く', 'データに、案件が無い');
}

/* ---------- ウォッチ：いろいろな幅で、はみ出さない・ヘッダーが重ならない ---------- */
async function sizes(R) {
  const { browser, NOW_MS } = R;
  for (const width of widths(320, STEP.brandBoth, under(STEP.words), STEP.words, under(COL.rows), COL.rows, STEP.full, under(COL.side), COL.side, STEP.dock, under(COL.amount), STEP.loose)) {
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
        await page.waitForSelector(viewSel(view));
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
            if (r.right > win + 1 && r.width > 0 && getComputedStyle(el).position !== 'fixed' && !el.closest('.flow-scroll, .tbl-wrap, .dock')) wide.push(`${el.tagName.toLowerCase()}.${typeof el.className === 'string' ? el.className : ''} ${Math.round(r.right)}`);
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
          // ナビとリンクの文字が、ことばの途中で2行に折れていないか（読み上げ用の文字は見ない）。
          // 行は、文字の箱のまん中の高さでくらべる（数字の札は字が小さく、上端だけでは同じ行でもずれる）
          const wrapped = [...nav.querySelectorAll('a'), ...act.children].filter(shown).filter(el => {
            const mids = [];
            const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = tw.nextNode(); n; n = tw.nextNode()) {
              // 読み上げだけの文と、せまい幅で目から隠したことば（.nav-long）は見ない
              if (n.parentElement.closest('.sr') || getComputedStyle(n.parentElement).clipPath !== 'none' || !n.textContent.trim()) continue;
              const r = document.createRange();
              r.selectNodeContents(n);
              for (const x of r.getClientRects()) if (x.width > 2) mids.push((x.top + x.bottom) / 2);
            }
            return mids.length > 1 && Math.max(...mids) - Math.min(...mids) > 8;
          }).map(el => el.textContent.trim().slice(0, 10));
          // 項目が、ナビの枠の外へ出ていないか（指で押せる範囲 .nav a::after は、となりとのすき間へ広げてあるので、項目の箱で見る）
          const box = nav.getBoundingClientRect();
          const links = [...nav.querySelectorAll('a')].filter(shown).map(a => a.getBoundingClientRect());
          const navOver = navShown ? Math.round(Math.max(...links.map(r => r.right - box.right), ...links.map(r => box.left - r.left)) * 10) / 10 : 0;
          // その広げた範囲が、となりの項目や、右の虫めがね・「AIに聞く」の上にかぶって、押せる幅を 44px より狭くしていないか
          const taken = [...nav.querySelectorAll('a'), ...act.children].filter(shown).flatMap(el => {
            const r = el.getBoundingClientRect();
            const y = (r.top + r.bottom) / 2;
            let n = 0;
            for (let x = Math.floor(r.left) - 12; x < r.right + 12; x++) if (el.contains(document.elementFromPoint(x + 0.5, y))) n++;
            return n < 44 ? [`${el.textContent.trim().slice(0, 8)} ${n}`] : [];
          });
          return { navShown, wordShown: shown(act.querySelector('a.hdr-watch')), right: Math.round(right), left: Math.round(left), end: Math.round(act.getBoundingClientRect().right), win: innerWidth, navOver, taken, wrapped };
        });
        check(where, `ヘッダーが重ならない：${label}`, h.right <= h.left && h.end <= h.win, h);
        check(where, `ヘッダーのナビが枠からはみ出さず、ことばの途中で折れない：${label}`, h.navOver <= 0 && h.wrapped.length === 0, h);
        check(where, `ヘッダーの項目は、どれも横に44px以上押せる（となりの項目にかぶられない）：${label}`, h.taken.length === 0, h.taken);
        check(where, `ヘッダー：${STEP.words}px からは文字のナビ、それより狭いと「ウォッチ」だけを右に：${label}`, width >= STEP.words ? h.navShown && !h.wordShown : !h.navShown && h.wordShown, h);
      };
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      await noOverflow('watch（はじめて）');
      await header('変化なし');
      // 案件・待ち受け・締切を置き、案件の中身を開く
      const first = page.locator('#v-watch #w-start button[id^="wa-"]').first();
      if (await first.count()) await first.click();
      const ex = page.locator('#w-stand .w-ex button').first();
      if (await ex.count()) await ex.click();
      await go('find');
      await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
      const dl = page.locator('#v-find .fd-jg .tog[aria-pressed="false"]');
      for (let i = 0; i < Math.min(2, await dl.count()); i++) await dl.first().click();
      await noOverflow('find（Jグランツ、締切をウォッチ）');
      await page.click('#v-find .fd-modes button:has-text("すべての制度")');
      // 前回見たのを60日前にして読み込み直す（変化の数が出る）
      await lookedAt(page, new Date(NOW_MS - 60 * 86400000).toISOString(), { follow: ['social', 'industry'] });
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      const opener = page.locator('#v-watch .wm .k-act button[aria-expanded]').first();
      if (await opener.count()) await opener.click();
      const more = page.locator('#v-watch .ws .k-act button[aria-expanded]').first();
      if (await more.count()) await more.click();
      await page.waitForTimeout(150);
      check(where, 'watch（変化あり、中身を開く）：前回からの動きが出ている', (await page.locator('#w-moved .w-mv').count()) > 0, undefined);
      await noOverflow('watch（変化あり、中身を開く）');
      await header('変化あり');
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `watch-filled-${width}-${scheme}.png`), fullPage: true });
      }
      await go('home');
      await noOverflow('home（ウォッチ中の動き）');
      await go(UP_LIST);
      const h = page.locator('#v-updates .up .up-h').first();
      await h.click();
      await noOverflow('updates（ウォッチのボタン）');
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

/*
 * ---------- ウォッチ：狭い幅の段階の線（6つの段階） ----------
 * 実データのどの案件もウォッチして並べ、320・360・390px と、横にならんだ列がせまくなる幅（COL.rows・COL.side・COL.amount）で、段階の名前と次の節目の時期が、ことばの途中で折れない。
 * 折れてよいところは、画面の決まり（components/UpdateBits.tsx の phraseParts）からではなく、ここに手で書いた句の切れ目（PHRASES。「国会に｜提出」は
 * よく、「国会に提｜出」「受け｜付け開始」はだめ）。1つの句が列より長いとき（その句を折らずに並べた幅で測る）だけ、句の中で折れてよい。
 * どのときも、行が「、」「。」「）」「」」「ー」などで始まらない。ひらがなも「、」も無い名前（「概算要求」）は、それで1つの句。
 * 句の切れ目を手で書いていない名前（データに新しく出たもの）は、行のはじめの字だけを見て、名前を並べて飛ばす（skip）。
 * どこで折れたかは、1文字ずつの範囲（Range）の矩形で測る。段階の名前・日付・次の節目の時期・未定の札は、隣の列のものと重ならず、
 * くっつかない（横に2px以上あく）。作った案件（6つの段階。未定の点の短い名前が6字・12字と、実データのいちばん長い問いより長い字数。
 * 短い名前の無い点は、問いがそのまま札に出る）でも、札は自分の列の中に収まり、ページも横にずれない。AIが整理した点の「AIが整理」の札は、
 * 札の下に積む形でも、次の札より自分の札の近く。もう1つの作った案件は、送りがなのある名前（「受け付け開始」「申し込み締切」）と、
 * 「、」のある時期（「早ければ、年内にも」）。3つめの作った案件は、国会の議案の審議状況のことば（「衆議院で｜閉会中｜審査」「参議院で｜議決不要」）
 */
async function track(R) {
  const { browser, data, NOW_MS, today } = R;
  const realMatters = data.matters ? data.matters.items.filter(m => Array.isArray(m.steps) && m.steps.length) : [];
  /** 手で書いた句の切れ目（「｜」）。ひらがなも「、」も無い名前は、句の切れ目のあるもの（「参議院｜議了」）だけを書く（書かなければ、それで1つの句） */
  const PHRASES = Object.fromEntries(
    [
      // 実データの段階の名前と次の節目の時期（いまの段階のことば「参議院で審議中」「政府案を編成中」も：lib/updates.ts の matterStage）
      '編成を｜指示',
      '政府案を｜決定',
      '政府案を｜編成中',
      '参議院で｜審議中',
      '衆議院で｜審議中',
      // 「政策の動き」のふだんのページの、段階の線の名前（lib/changes.ts の billTrack・draftTrack と、lib/updates.ts の endWord）
      '内閣が｜提出',
      '衆議院で｜可決',
      '参議院で｜可決、｜成立',
      '衆議院で｜可決、｜成立',
      '政府案を｜閣議決定',
      '国会で｜話し合い',
      '政府の案',
      'はじまる',
      '話し合いが｜終わらず',
      '参議院で、｜採決しないことに',
      '取り下げ',
      // 審議が止まった法案のいまの段階のことば（止まったことを記録した出来事の文）
      '衆議院で｜否決',
      '参議院で｜否決',
      // 国会だけのことばを、ふだんのことばにしたもの（shared/dietWords.ts）
      '成立せず',
      '参議院で｜採決せず',
      '衆議院で｜継続審議',
      '参議院で｜継続審議',
      // 国会の議案の経過のことばが、そのまま段階の名前になったもの（参議院で否決された法案）。漢字だけの名前だが、院の名前のあとが句の切れ目
      '参議院｜議了',
      '参議院で｜議決不要',
      // 国会が閉じているあいだの審議状況（止まった印ではない）。漢字5字の「閉会中審査」は列に入らないので、「閉会中」のあとも句の切れ目
      '衆議院で｜閉会中｜審査',
      '参議院で｜閉会中｜審査',
      '閉会中｜審査',
      '国会に｜提出',
      '審議会の｜提言',
      '政令を｜決定',
      '日程は｜未公表',
      '例年は｜12月｜下旬',
      // 成立して執行に入った予算の、次の節目（決算）の時期（collector の derive/matters.ts の BUDGET_SETTLEMENT）
      '年度の｜終了後',
      // 作った案件
      '受け付け｜開始',
      '申し込み｜締切',
      '結果の｜お知らせ',
      '交付の｜決定',
      '支払い',
      '早ければ、｜年内にも'
    ].map(s => [s.replace(/｜/g, ''), s.split('｜')])
  );
  const PHRASE_M = 'syn:phrases';
  const phraseLinks = [{ name: '発表', url: 'https://www.example.go.jp/syn' }];
  const phraseMatter = {
    id: PHRASE_M,
    title: '作った案件：送りがなと「、」のある名前',
    type: 'system',
    steps: ['受け付け開始', '申し込み締切', '審査', '結果のお知らせ', '交付の決定', '支払い'],
    cur: 0,
    events: [{ date: today, at: 0, text: '作った案件の受け付け開始', links: phraseLinks }],
    next: { at: 1, when: '早ければ、年内にも', what: '申し込み締切' },
    open: [],
    links: phraseLinks,
    updateIds: [],
    origin: 'curated',
    updatedAt: today
  };
  /** 作った案件：国会の議案の審議状況のことばが段階の名前になったもの（「衆議院で閉会中審査」は、いまの実データに無いこともある） */
  const BILL_M = 'syn:bill-phrases';
  const billLinks = [{ name: '経過', url: 'https://www.example.go.jp/syn' }];
  const billMatter = {
    id: BILL_M,
    title: '作った案件：国会の議案の審議状況の名前',
    type: 'law',
    steps: ['国会審議', '衆議院で閉会中審査', '参議院で閉会中審査', '閉会中審査', '参議院で議決不要', '参議院議了'],
    cur: 0,
    events: [{ date: today, at: 0, text: '作った案件の提出', links: billLinks }],
    open: [],
    links: billLinks,
    updateIds: [],
    origin: 'curated',
    updatedAt: today
  };
  const longestQ = Math.max(0, ...realMatters.flatMap(m => (m.open || []).map(o => [...o.q].length)));
  const NAME_LENS = [6, 12, Math.max(60, longestQ + 12)];
  const longName = n => '作った点の名前がとても長いときに列からはみ出さないかを確かめるための名前です。'.repeat(Math.ceil(n / 30) + 1).slice(0, n);
  const LONG_M = 'syn:long-chips';
  const longLinks = [{ name: '発表', url: 'https://www.example.go.jp/syn' }];
  const longMatter = {
    id: LONG_M,
    title: '作った案件：長い名前の未定の点',
    type: 'system',
    steps: ['編成を指示', '政府案を決定', '国会に提出', '成立', '執行', '決算'],
    cur: 0,
    events: [{ date: today, at: 0, text: '作った案件の編成の指示', links: longLinks }],
    open: [
      // AIが整理した点（短い名前は6字まで）のあとに12字の札。隣どうしの列に、いちばん長い札。その間の列に、AIが整理した点と次の札
      { q: '作った点：AIが整理した6字', s: longName(NAME_LENS[0]), at: 1, basis: 'silent', by: 'ai' },
      { q: '作った点：12字', s: longName(NAME_LENS[1]), at: 1, basis: 'said', by: 'curated' },
      { q: '作った点：いちばん長い名前', s: longName(NAME_LENS[2]), at: 2, basis: 'said', by: 'curated' },
      { q: '作った点：AIが整理した2字', s: '規模', at: 2, basis: 'silent', by: 'ai' },
      { q: '作った点：次の札', s: '日程', at: 2, basis: 'said', by: 'curated' },
      { q: '作った点：隣の列のいちばん長い名前', s: longName(NAME_LENS[2]), at: 3, basis: 'silent', by: 'curated' },
      { q: '作った点：列の終わりのAIが整理した6字', s: longName(NAME_LENS[0]), at: 4, basis: 'silent', by: 'ai' },
      { q: '作った点：終わりの列の12字', s: longName(NAME_LENS[1]), at: 5, basis: 'said', by: 'curated' }
    ],
    links: longLinks,
    updateIds: [],
    origin: 'curated',
    updatedAt: today
  };
  // 政策の動きの開いた中の段階の線を見る、段階のある動き。データに無ければ、閣議の実際の案件を写して、閣議で決めた案件の形
  // （段階のある動き）にしたもの（cases.cjs の decidedKakugi）を、この文脈の動きのファイルに足して答える
  const stagedUpC = cases.reals(data.updates.items.filter(u => !u.noise && u.stage && Array.isArray(u.stage.steps) && u.stage.steps.length)).length ? null : cases.decidedKakugi(data);
  // 電話の幅のほか、段階の線が横にならび、列がせまくなる幅（行を1列に積むのをやめたところ・見出しが左の列に入ったところ・金額が自分の列に出たところ）でも
  for (const width of widths(...PHONES, COL.rows, COL.side, COL.amount)) {
    for (const scheme of width < COL.rows ? SCHEMES : SCHEMES.slice(0, 1)) {
      const where = `ウォッチの段階の線/${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      if (!realMatters.length) {
        skip(where, '実データのどの案件も、狭い幅の段階の線で、ことばの途中で折れず、重ならない', '案件のデータ（matters.json）が無い');
        continue;
      }
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.endsWith('/data/matters.json')) {
          const res = await route.fetch();
          const j = await res.json();
          j.items = [...j.items, longMatter, phraseMatter, billMatter];
          return route.fulfill({ response: res, json: j });
        }
        if (stagedUpC && url.endsWith('/data/updates/latest.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stagedUpC.files['updates/latest.json']) });
        return route.continue();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      const watched = [...realMatters, longMatter, phraseMatter, billMatter].map(m => ({ id: m.id, cur: m.cur, title: m.title }));
      await page.evaluate(([matters, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen })), [watched, new Date(NOW_MS).toISOString()]);
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      if (await page.locator('#shell.dock-open').count()) {
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }
      await page.waitForFunction(n => document.querySelectorAll('#v-watch li.wm ol.life').length >= n, watched.length, { timeout: 10000 }).catch(() => undefined);
      await fontsSettled(page);
      const t = await page.evaluate(([longId, phrases, phraseId]) => {
        /** 行のはじめに来てはいけない字 */
        const noStart = c => '、。，．）」』】〕ー・…ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ'.includes(c);
        /** 2つの四角のいちばん近いところの距離（重なっていれば0） */
        const gap = (a, b) => Math.hypot(Math.max(0, b.left - a.right, a.left - b.right), Math.max(0, b.top - a.bottom, a.top - b.bottom));
        /** 文字の行ごとの四角（読み上げだけの字 .sr は、見えないので測らない） */
        const textRects = el => {
          const out = [];
          const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = tw.nextNode(); n; n = tw.nextNode()) {
            if (n.parentElement.closest('.sr')) continue;
            const g = document.createRange();
            g.selectNodeContents(n);
            out.push(...g.getClientRects());
          }
          return out.filter(r => r.width > 0.5 && r.height > 0.5);
        };
        /** 句を折らずに並べた幅（同じ列の中に、同じ札の形で、折り返さずに置いて測る）。同じ形の、同じ句は、1度だけ測る（案件が140件あると、置いて測るたびに、ページの全部が並べ直される） */
        const widths = new Map();
        const phraseWidth = (el, li, phrase) => {
          const key = [el.className, li.className, li.parentElement.className, phrase].join('|');
          if (widths.has(key)) return widths.get(key);
          const probe = document.createElement('span');
          probe.className = el.className;
          probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap';
          probe.textContent = phrase;
          li.appendChild(probe);
          const w = probe.getBoundingClientRect().width;
          probe.remove();
          widths.set(key, w);
          return w;
        };
        /** 名前の句（手で書いた句の切れ目。ひらがなも「、」も無い名前は、それで1つの句。分からなければ null） */
        const partsOf = text => phrases[text] || (/[\p{sc=Hiragana}、]/u.test(text) ? null : [text]);
        /**
         * 句が入る幅：列の中身の幅を小数のまま測る（clientWidth は整数に丸まる。丸めた数で比べると、列より 1px ほど長くて折れた句を「入るのに折れた」と見誤る。
         * 字の幅は機械ごとに 1〜2px ちがう：CI の機械では「12月下旬」が 320px の列に 1.7px の余りしかなく、手元ではもう少しある。
         * そのため「12月｜下旬」も句の切れ目にしている：UpdateBits.tsx の PHRASE_BREAK）
         */
        const roomOf = li => {
          const cs2 = getComputedStyle(li);
          return li.getBoundingClientRect().width - parseFloat(cs2.paddingLeft) - parseFloat(cs2.paddingRight) - parseFloat(cs2.borderLeftWidth) - parseFloat(cs2.borderRightWidth);
        };
        /**
         * 1文字ずつの矩形から、行ごとの文字と、折れてはいけないところで折れたか（前の字の高さのまん中より下から始まる字が、次の行の始め）。
         * 折れてよいのは、手で書いた句の切れ目（phrases）か、列より長い句の中だけ。どこで折れても、行のはじめに来てはいけない字では始めない。
         * 句の切れ目を手で書いていない名前（ひらがなか「、」のあるもの）は、unknown にして、行のはじめの字だけを見る
         */
        const wrapOf = (el, li) => {
          const cs = [];
          const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = tw.nextNode(); n; n = tw.nextNode())
            for (let i = 0; i < n.length; i++) {
              const r = document.createRange();
              r.setStart(n, i);
              r.setEnd(n, i + 1);
              const x = [...r.getClientRects()].find(y => y.width > 0);
              if (x) cs.push({ c: n.data[i], at: cs.length, top: x.top, mid: (x.top + x.bottom) / 2 });
            }
          const text = cs.map(x => x.c).join('');
          const parts = partsOf(text);
          const room = roomOf(li);
          const lines = [''];
          let bad = false;
          let why = '';
          cs.forEach((x, i) => {
            if (i > 0 && x.top > cs[i - 1].mid) {
              lines.push('');
              if (noStart(x.c)) bad = true;
              else if (parts) {
                let end = 0;
                const p = parts.find(q => (end += q.length) > x.at);
                const start = end - p.length;
                // 句のはじめなら、句の切れ目。句の中なら、その句が列より長いときだけ（列に、はっきり入る＝0.5px 以上の余りがあるのに折れたら、だめ）
                if (x.at !== start) {
                  const w = phraseWidth(el, li, p);
                  if (w <= room - 0.5) {
                    bad = true;
                    why = `（句「${p}」${w.toFixed(2)}px／列 ${room.toFixed(2)}px）`;
                  }
                }
              }
            }
            lines[lines.length - 1] += x.c;
          });
          return { lines, bad, why, unknown: parts ? null : text };
        };
        const cards = [...document.querySelectorAll('#v-watch li.wm')].filter(a => a.querySelector('ol.life'));
        const out = { cards: cards.length, labels: 0, broken: [], unknown: [], seen: [], close: [], chips: 0, outside: [], tagGaps: [], phrases: 0, tight: [], doc: document.documentElement.scrollWidth, win: innerWidth };
        for (const a of cards) {
          const id = a.id.replace(/^wm-/, '');
          const marks = [];
          [...a.querySelectorAll('ol.life > li')].forEach((li, col) => {
            for (const el of li.querySelectorAll('.tk-l, .tk-w, .tk-x')) {
              out.labels++;
              const w = wrapOf(el, li);
              if (w.bad) out.broken.push(`${id}：${w.lines.join('｜')}${w.why}`);
              if (w.unknown && !out.unknown.includes(w.unknown)) out.unknown.push(w.unknown);
              if (id === phraseId) out.seen.push(w.lines.join('｜'));
              for (const r of textRects(el)) marks.push({ col, t: el.textContent, r });
              // 実データの名前の、どの句も、列に3px以上の余りを持って入る（字の幅が少し広い機械でも、句の中で折れない）
              const parts = id === longId || id === phraseId ? null : partsOf(el.textContent);
              for (const p of parts || []) {
                out.phrases++;
                const pw = phraseWidth(el, li, p);
                const room = roomOf(li);
                // 横にならべた線のいちばん右の列は、中身の幅に合わせて広がる（styles/kit.css の .life の auto）。余りは無くてよいが、足りなければだめ
                const grows = !li.nextElementSibling && getComputedStyle(li.parentElement).display === 'grid';
                if (room - pw < (grows ? -0.1 : 3)) out.tight.push(`${id}「${p}」${pw.toFixed(2)}px／列 ${room.toFixed(2)}px`);
              }
            }
            const box = li.getBoundingClientRect();
            for (const el of li.querySelectorAll('.tk-d, .qchip, .up-ai')) {
              const r = el.getBoundingClientRect();
              // 重なりは字で見る（指で押せる 44px の高さは、縦にならべた線では、となりの行の余白にかかる）
              for (const x of textRects(el)) marks.push({ col, t: el.textContent, r: x });
              if (el.matches('.tk-d')) continue;
              out.chips++;
              if (r.left < box.left - 0.5 || r.right > box.right + 0.5) out.outside.push(`${id} ${col + 1}列目「${el.textContent.slice(0, 8)}」${Math.round(r.left)}〜${Math.round(r.right)}（列 ${Math.round(box.left)}〜${Math.round(box.right)}）`);
            }
          });
          // 隣の列のものと、同じ高さで横に2px未満（重なる・くっつく）
          for (let i = 0; i < marks.length; i++)
            for (let j = i + 1; j < marks.length; j++) {
              const [p, q] = [marks[i], marks[j]];
              if (p.col === q.col || Math.min(p.r.bottom, q.r.bottom) - Math.max(p.r.top, q.r.top) <= 0) continue;
              const h = Math.max(q.r.left - p.r.right, p.r.left - q.r.right);
              if (h < 2) out.close.push(`${id}「${p.t.slice(0, 6)}」と「${q.t.slice(0, 6)}」の間 ${h.toFixed(1)}px`);
            }
          if (id !== longId) continue;
          for (const qa of a.querySelectorAll('.tk-q .tk-qa')) {
            const chip = qa.querySelector('.qchip');
            const tag = qa.querySelector('.up-ai');
            const sib = qa.nextElementSibling;
            const next = sib && (sib.matches('.qchip') ? sib : sib.querySelector('.qchip'));
            // 目に見える近さ：札の字どうしの、いちばん近いところ（指で押せる高さの余白は数えない）
            const near = (p, q) => Math.round(Math.min(...textRects(p).flatMap(x => textRects(q).map(y => gap(x, y)))) * 10) / 10;
            out.tagGaps.push({ s: chip.textContent, toTag: near(chip, tag), toNext: next ? near(tag, next) : null });
          }
        }
        return out;
      }, [LONG_M, PHRASES, PHRASE_M]);
      const nChips = longMatter.open.length + longMatter.open.filter(o => o.by === 'ai').length;
      check(where, 'ウォッチの段階の線：実データのどの案件も（と作った案件）、ウォッチの一覧に段階の線つきで並ぶ', t.cards === watched.length, t.cards);
      check(
        where,
        'ウォッチの段階の線：段階の名前と次の節目の時期は、手で書いた句の切れ目か、列より長い句の中でだけ折れ、行が「、」「）」「ー」などで始まらない（1文字ずつの矩形で測る）',
        t.labels > 0 && t.broken.length === 0,
        { labels: t.labels, broken: t.broken.slice(0, 8) }
      );
      // 作った案件の、送りがなと「、」のある名前：「受け付け」「申し込み」の中では折れず、「、」で始まる行が無い。どの名前も、この幅で見えている
      const seenLines = t.seen.join('　');
      /** 語の中の、どこか1か所で折れた形（「受｜け付け」「受け｜付け」「受け付｜け」） */
      const insideOf = w => [...w].slice(1).map((_, i) => `${w.slice(0, i + 1)}｜${w.slice(i + 1)}`);
      check(
        where,
        'ウォッチの段階の線：送りがなのある名前（「受け付け開始」「申し込み締切」）は送りがなの中で折れず、「早ければ、年内にも」は「、」で始まる行を作らない',
        t.seen.length === phraseMatter.steps.length + 1 &&
          !['受け付け', '申し込み', 'お知らせ'].flatMap(insideOf).some(x => seenLines.includes(x)) &&
          !t.seen.some(l => l.split('｜').some(x => /^[、。）」ー]/.test(x))) &&
          t.seen.some(l => l.replace(/｜/g, '') === '早ければ、年内にも'),
        t.seen
      );
      if (t.unknown.length) skip(where, 'ウォッチの段階の線：句の切れ目を手で書いていない名前の、句の中で折れていないか（行のはじめの字だけ見た）', `手で書いた句の切れ目が無い：${t.unknown.join('・')}`);
      check(where, 'ウォッチの段階の線：実データの段階の名前と次の節目の時期の、どの句も、列に3px以上の余りを持って入る', t.phrases > 0 && t.tight.length === 0, { phrases: t.phrases, tight: t.tight.slice(0, 8) });
      // 字の幅が広い機械のまね（CI の機械の字は、ここより1〜2px 広い）：段階の名前と次の節目の時期の字の間を、1字ごとに 0.35px 広げても、
      // 実データの名前は、句の中で折れない（句の切れ目でだけ折れる）
      const wide = await page.evaluate(
        ([longId, phrases, phraseId]) => {
          const els = [...document.querySelectorAll('#v-watch li.wm ol.life .tk-l, #v-watch li.wm ol.life .tk-w, #v-watch li.wm ol.life .tk-x')];
          const was = els.map(el => el.style.letterSpacing);
          // 読んでから、まとめて書く（1つずつ読み書きすると、そのたびに、ページの全部が並べ直される）
          const space = els.map(el => parseFloat(getComputedStyle(el).letterSpacing) || 0);
          els.forEach((el, i) => (el.style.letterSpacing = `${space[i] + 0.35}px`));
          const out = { labels: 0, broken: [] };
          for (const el of els) {
            const id = el.closest('li.wm').id.replace(/^wm-/, '');
            if (id === longId || id === phraseId) continue;
            const cs = [];
            const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = tw.nextNode(); n; n = tw.nextNode())
              for (let i = 0; i < n.length; i++) {
                const r = document.createRange();
                r.setStart(n, i);
                r.setEnd(n, i + 1);
                const x = [...r.getClientRects()].find(y => y.width > 0);
                if (x) cs.push({ c: n.data[i], top: x.top, mid: (x.top + x.bottom) / 2 });
              }
            const text = cs.map(x => x.c).join('');
            const parts = phrases[text] || (/[\p{sc=Hiragana}、]/u.test(text) ? null : [text]);
            if (!parts) continue;
            out.labels++;
            let end = 0;
            const starts = new Set(parts.map(p => ((end += p.length), end - p.length)));
            const lines = [''];
            let bad = false;
            cs.forEach((x, i) => {
              if (i > 0 && x.top > cs[i - 1].mid) {
                lines.push('');
                if (!starts.has(i)) bad = true;
              }
              lines[lines.length - 1] += x.c;
            });
            if (bad) out.broken.push(`${id}：${lines.join('｜')}`);
          }
          els.forEach((el, i) => (el.style.letterSpacing = was[i]));
          return out;
        },
        [LONG_M, PHRASES, PHRASE_M]
      );
      check(where, 'ウォッチの段階の線：字の幅が広い機械のまね（1字ごとに +0.35px）でも、実データの名前は句の中で折れない', wide.labels > 0 && wide.broken.length === 0, { labels: wide.labels, broken: wide.broken.slice(0, 8) });
      check(where, 'ウォッチの段階の線：段階の名前・日付・次の節目の時期・未定の札が、隣の列のものと重ならず、くっつかない（横に2px以上あく）', t.close.length === 0, t.close.slice(0, 8));
      check(
        where,
        `ウォッチの段階の線：未定の札は、短い名前が${NAME_LENS.join('字・')}字でも、自分の列の中に収まる（「AIが整理」の札も）`,
        t.chips >= nChips && t.outside.length === 0,
        { chips: t.chips, outside: t.outside.slice(0, 8) }
      );
      check(where, 'ウォッチの段階の線：長い名前の札があっても、ページは横にずれない', t.doc <= t.win, { doc: t.doc, win: t.win });
      const followed = t.tagGaps.filter(g => g.toNext !== null);
      check(
        where,
        'ウォッチの段階の線：札を縦に積む形でも、「AIが整理」の札は、次の札より、自分の札（AIが整理した点）の近くにある',
        t.tagGaps.length === 3 && followed.length === 2 && followed.every(g => g.toTag < g.toNext),
        t.tagGaps
      );
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.locator(`li[id="wm-${LONG_M}"]`).screenshot({ path: path.join(SHOTS, `watch-track-${width}-${scheme}.png`) });
        await page.locator(`li[id="wm-${PHRASE_M}"]`).screenshot({ path: path.join(SHOTS, `watch-phrases-${width}-${scheme}.png`) });
      }
      // 「その後は？」は、どの案件でも、開いた中身のはじめの同じ所（ひとつだけ、次の行に落ちたり、ほかのボタンのあとになったりしない）
      const asks = await askPlaces(page);
      check(
        where,
        'ウォッチ：「その後は？」は、どの案件でも、開いた中身のはじめの同じ所',
        asks.length === watched.length && asks.every(x => x.seen && Math.abs(x.left - asks[0].left) <= 0.5 && Math.abs(x.top - asks[0].top) <= 0.5),
        asks.filter(x => !x.seen || Math.abs(x.left - asks[0].left) > 0.5 || Math.abs(x.top - asks[0].top) > 0.5).slice(0, 5)
      );
      /*
       * 政策の動きの開いた中の段階の線（components/UpdateBits.tsx の StageLine。ウォッチの段階の線と同じ形）も、同じ幅で：
       * 段階の並び・いまの段階・ことばのちがう動きを1件ずつ開き、どの句も列に3px以上の余りを持って入り、句の中で折れない（字の色は関係ないので、はじめの色だけ）
       */
      if (scheme === SCHEMES[0]) {
        const groups = new Map();
        for (const u of stagedUpC ? [stagedUpC.item] : data.updates.items) {
          if (u.noise || !u.stage || !Array.isArray(u.stage.steps) || !u.stage.steps.length) continue;
          const k = JSON.stringify([u.stage.steps, u.stage.index, u.stage.label]);
          if (!groups.has(k)) groups.set(k, u);
        }
        const up = { opened: 0, phrases: 0, tight: [], broken: [], unknown: [] };
        // 一覧で開いた中と、ふだんのページの行（ある動きだけ）を開いた中の、両方で見る
        for (const [u, hash, must] of [...groups.values()].flatMap(u => [[u, upAt(u.id, !!u.noise), true], [u, `updates/${encodeURIComponent(u.id)}`, false]])) {
          await page.goto(BASE + '#' + hash);
          const sel = must ? `.feed [id="up-${u.id}"] .up-life` : `.chg-d:not([hidden]) .up-life`;
          if (!must && !(await page.waitForSelector('.chg-rows, .up-pt', { timeout: 8000 }).then(() => page.locator('.chg-rows').count()).catch(() => 0))) continue;
          if (!(await page.waitForSelector(sel, { timeout: 8000 }).then(() => true).catch(() => false))) continue;
          if (must) up.opened++;
          await fontsSettled(page);
          const r = await page.evaluate(
            ([sel, phrases]) => {
              const out = { phrases: 0, tight: [], broken: [], unknown: [] };
              const partsOf = text => phrases[text] || (/[\p{sc=Hiragana}、]/u.test(text) ? null : [text]);
              for (const li of document.querySelectorAll(`${sel} > li`)) {
                const cs2 = getComputedStyle(li);
                const room = li.getBoundingClientRect().width - parseFloat(cs2.paddingLeft) - parseFloat(cs2.paddingRight) - parseFloat(cs2.borderLeftWidth) - parseFloat(cs2.borderRightWidth);
                for (const el of li.querySelectorAll('.tk-l')) {
                  const text = el.textContent;
                  const parts = partsOf(text);
                  if (!parts) {
                    out.unknown.push(text);
                    continue;
                  }
                  for (const p of parts) {
                    out.phrases++;
                    const probe = document.createElement('span');
                    probe.className = el.className;
                    probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap';
                    probe.textContent = p;
                    li.appendChild(probe);
                    const w = probe.getBoundingClientRect().width;
                    probe.remove();
                    if (room - w < (!li.nextElementSibling && getComputedStyle(li.parentElement).display === 'grid' ? -0.1 : 3)) out.tight.push(`「${p}」${w.toFixed(2)}px／列 ${room.toFixed(2)}px`);
                  }
                  // 句のはじめ以外で始まる行があれば、句の中で折れた（1文字ずつの矩形で測る）
                  let end = 0;
                  const starts = new Set(parts.map(p => ((end += p.length), end - p.length)));
                  const cs = [];
                  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                  for (let n = tw.nextNode(); n; n = tw.nextNode())
                    for (let i = 0; i < n.length; i++) {
                      const g = document.createRange();
                      g.setStart(n, i);
                      g.setEnd(n, i + 1);
                      const x = [...g.getClientRects()].find(y => y.width > 0);
                      if (x) cs.push({ top: x.top, mid: (x.top + x.bottom) / 2 });
                    }
                  if (cs.some((x, i) => i > 0 && x.top > cs[i - 1].mid && !starts.has(i))) out.broken.push(text);
                }
              }
              return out;
            },
            [sel, PHRASES]
          );
          up.phrases += r.phrases;
          up.tight.push(...r.tight.map(x => `${u.id}${x}`));
          up.broken.push(...r.broken.map(x => `${u.id}：${x}`));
          for (const x of r.unknown) if (!up.unknown.includes(x)) up.unknown.push(x);
        }
        cases.ran(where, '政策の動きの開いた中の段階の線：どの句も列に3px以上の余りを持って入る', stagedUpC ? stagedUpC.item : { id: `段階のある動き ${groups.size}組` }, '段階のある動きが、データに無い', stagedUpC && stagedUpC.from);
        if (!groups.size) check(where, '政策の動きの開いた中の段階の線（作った場合）：データから、作るもとの動きが見つかる', false, undefined);
        else {
          check(where, `政策の動きの開いた中の段階の線：段階の並びとことばのちがう動き（${groups.size}件）が、どれも開いて段階の線を出す`, up.opened === groups.size, up.opened);
          check(where, '政策の動きの開いた中の段階の線：どの句も、列に3px以上の余りを持って入り、句の中で折れない', up.phrases > 0 && up.tight.length === 0 && up.broken.length === 0, { phrases: up.phrases, tight: up.tight.slice(0, 8), broken: up.broken.slice(0, 8) });
          if (up.unknown.length) skip(where, '政策の動きの開いた中の段階の線：句の切れ目を手で書いていない名前', `手で書いた句の切れ目が無い：${up.unknown.join('・')}`);
        }
      }
      await context.close();
    }
  }
}

/* ---------- 待ち受け：決まりの外のことばを、下書きと札で数で見せる。ことばの組の一言と札の名前。前の読み方の札（いろいろな幅で） ---------- */
async function draft(R) {
  const { browser, data, NOW_MS, today } = R;
  /** 題にはあるが、補助金の題には無いことば2つと、補助金の数（いまのデータから、はじめの幅で1回だけさがす。null は、まださがしていない） */
  let away = null;
  // 下の3つの確かめ（中小企業向け・ことばをどれも外した数・個人向け）は、受付中の補助金に合う数を見る。データの日に受付中の補助金
  // （Jグランツ）が無ければ、実際の補助金を写して受付中にしたもの（cases.cjs の openGrant）を、どの幅の文脈でも、Jグランツのファイルに足して答える
  const draftGrantC = cases.reals(listedGrants(data, today)).length ? null : cases.openGrant(data, today);
  for (const label of ['待ち受けの下書き：決まりの外のことばの行（と、保存した待ち受けの行）', '待ち受けの下書きと行：ことばをどれも外した数の行', '前の読み方の待ち受け「法人や個人の補助金」：対象だけなら合うものがあるときの一言'])
    cases.ran('待ち受けの下書き', label, draftGrantC ? draftGrantC.item : { id: `受付中の補助金 ${listedGrants(data, today).length}件` }, `${today} のデータに、受付中の補助金が無い`, draftGrantC && draftGrantC.from);
  for (const width of widths(320, 390, STEP.words, 1440)) {
    for (const scheme of SCHEMES) {
      const where = `待ち受けの下書き/${width}/${scheme}`;
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', cases.serve(BASE, draftGrantC ? draftGrantC.files : {}));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const W = '#v-watch';
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      const noOverflow = async label => {
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
      };
      /** 欄に入れて「条件にする」。下書きが出て、受付中の補助金も読めて数が言い切られるまで待つ */
      const draftOf = async phrase => {
        await page.fill('#standInput', phrase);
        await page.press('#standInput', 'Enter');
        await page.waitForFunction(
          p => {
            const d = document.querySelector('#v-watch .w-draft');
            const cap = d && d.querySelector('.w-draft-n');
            return !!cap && d.querySelector('.k-h3').textContent.includes(`「${p}」`) && !cap.textContent.includes('読み込');
          },
          phrase
        );
      };
      const cancel = async () => {
        await page.click(`${W} .w-draft button:has-text("やめる")`);
        await page.waitForSelector(`${W} .w-draft`, { state: 'detached' });
      };
      const capOf = () => text(`${W} .w-draft-n`);
      const chipNames = () => page.locator(`${W} .w-draft .chips button`).evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')));
      /** 見張りの行の、文・数・ボタン（名前と高さ）と、数が折り返していないか、行の中ではみ出していないか */
      const missRows = sel =>
        page.locator(`${sel} .w-miss li`).evaluateAll(lis =>
          lis.map(li => {
            const span = li.querySelector(':scope > span');
            const b = li.querySelector('b');
            const btn = li.querySelector('button');
            return {
              text: span ? span.textContent : '',
              num: b ? b.textContent : '',
              numLines: b ? b.getClientRects().length : 0,
              inside: !!span && span.scrollWidth <= span.clientWidth + 1 && li.scrollWidth <= li.clientWidth + 1,
              btn: btn ? { h: Math.round(btn.getBoundingClientRect().height), text: btn.textContent.trim(), label: btn.getAttribute('aria-label') } : null
            };
          })
        );
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      if (await page.locator('#shell.dock-open').count()) {
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }

      // 1. 合うもののある下書き：見張りの行は出さない。その数を、決まりの外のことばを外した数としてくらべる
      await draftOf('中小企業向けの補助金');
      // 対象を条件にしているので、数のあとに、だれ向けかが書かれていないものの数の一言が続くことがある。一言ごとくらべる
      const cap0 = await capOf();
      const known = /^いまのデータで、この条件に合うものは(\d+)件です。/.exec(cap0);
      const n0 = known ? Number(known[1]) : 0;
      check(where, '待ち受けの下書き：合うものがあれば、見張りの行は出さない', (await count(`${W} .w-draft .w-miss`)) === 0, await capOf());
      await cancel();
      if (!n0) {
        // 数が読めないのは、データに無いときだけ（一言の形が変わったのなら、見ないで済ませずに失敗にする）
        check(where, '待ち受けの下書き：中小企業向けの補助金の数の一言が読める', cap0.startsWith('いまのデータには、この条件に合うものはありません'), cap0);
        check(where, '待ち受けの下書き：決まりの外のことばの行（と、保存した待ち受けの行）：中小企業向けの補助金がある（受付中の補助金が無ければ作っている）', false, cap0);
      } else {
        // 2. 決まりの外の言い方（「ならば」）：残ったことばと、それを外した数を、数の一言の下に。ボタンは札の「×」と同じ
        const phrase = '中小企業ならば使える補助金';
        const want = `題に「中小企業ならば」があるものは、いまはありません（ほかの条件に合うものは${n0}件）`;
        await draftOf(phrase);
        const rows = await missRows(`${W} .w-draft`);
        const row = rows[0] || {};
        check(where, '待ち受けの下書き：何にも合わないことを、数の一言で', (await capOf()).startsWith('いまのデータには、この条件に合うものはありません'), await capOf());
        check(where, '待ち受けの下書き：題に無いことばと、ほかの条件に合う数を、数の一言の下に1行で', rows.length === 1 && row.text === want && row.num === `${n0}件`, { rows, want });
        check(where, '待ち受けの下書き：見張りの行の数は折り返さず、行からはみ出さない', row.numLines === 1 && row.inside, row);
        check(
          where,
          '待ち受けの下書き：行のボタンは、外すことばを名前で言う（狭い画面では高さ44px以上）',
          !!row.btn && row.btn.text === 'ことば「中小企業ならば」を外す' && row.btn.label === null && (width >= COL.rows || row.btn.h >= 44),
          row.btn
        );
        check(where, '待ち受けの下書き：ことばの札も、これまでどおり押して外せる', (await chipNames()).includes('ことば「中小企業ならば」を外す'), await chipNames());
        await noOverflow('待ち受けの下書き（見張りの行）');
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-draft-miss-${width}-${scheme}.png`) });
        }
        await page.click(`${W} .w-draft .w-miss button`);
        await page.waitForSelector(`${W} .w-draft .w-miss`, { state: 'detached' });
        check(
          where,
          '待ち受けの下書き：行のボタンでことばを外すと、数がその行の数になり、フォーカスは下書きの中',
          (await capOf()) === cap0 &&
            !(await chipNames()).some(n => n.startsWith('ことば')) &&
            (await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.w-draft'))),
          { cap: await capOf(), chips: await chipNames() }
        );
        await cancel();

        // 3. 保存した待ち受けにも同じ行。ボタンで、そのことばを外した待ち受けに置きかえる（チャットで足した待ち受けを直すところ）
        await draftOf(phrase);
        await page.click(`${W} .w-draft button:has-text("保存する")`);
        await page.waitForSelector(`${W} .ws .w-miss li`);
        const cardRows = await missRows(`${W} .ws`);
        check(where, '待ち受けの行：何にも合わなければ、下書きと同じ行とボタン', cardRows.length === 1 && cardRows[0].text === want && !!cardRows[0].btn && cardRows[0].btn.text === 'ことば「中小企業ならば」を外す' && (width >= COL.rows || cardRows[0].btn.h >= 44), cardRows);
        if (SHOTS) await page.locator(`${W} .ws`).first().screenshot({ path: path.join(SHOTS, `watch-card-miss-${width}-${scheme}.png`) });
        const oldId = await page.locator(`${W} .ws`).first().getAttribute('id');
        await page.click(`${W} .ws .w-miss button`);
        await page.waitForFunction(id => !document.getElementById(id) && !!document.querySelector('#v-watch .ws'), oldId);
        // フォーカスは、置きかえた行が描かれた次のフレームで移る（ほかの「足した行へ移る」と同じ）。移るのを待ってから見る
        await page
          .waitForFunction(() => !!document.activeElement && document.activeElement === document.querySelector('#v-watch .ws'), null, { timeout: 3000 })
          .catch(() => undefined);
        const card = await page.evaluate(() => {
          const el = document.querySelector('#v-watch .ws');
          return { text: el.innerText, n: Number(el.querySelector('.k-when .n')?.textContent ?? 0), focus: document.activeElement === el, miss: !!el.querySelector('.w-miss') };
        });
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).conds);
        check(
          where,
          '待ち受けの行：行のボタンで、そのことばを外した待ち受けに置きかえ、合う数はその行の数',
          card.text.includes(`${n0}件を見る`) && card.n === n0 && !card.miss && card.focus && saved.length === 1 && saved[0].words.length === 0,
          { card: card.text.slice(0, 160), saved }
        );
        await noOverflow('待ち受けの札（置きかえたあと）');
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
      }

      // 3b. どのことばも題にはあるのに、1つずつ外しても合うものが出ない条件（「高齢者向けの住宅の補助金」）：
      //     組ごとの行は出せないので、ことばをどれも外した数を1行で。ボタンは、ことばを全部外す（下書きも、保存した待ち受けも）
      if (away === null) {
        away = { words: [], n: 0 };
        for (const w of ['住宅', '高齢者', '学生', '介護', '教育', '観光', '医療', '防災']) {
          await draftOf(`${w}の補助金`);
          const rs = await missRows(`${W} .w-draft`);
          const m = rs.length === 1 ? new RegExp(`^ほかの条件に合う(\\d+)件の題には、「${w}」がありません$`).exec(rs[0].text) : null;
          await cancel();
          if (m && Number(m[1]) > 0 && (!away.n || away.n === Number(m[1]))) {
            away.words.push(w);
            away.n = Number(m[1]);
          }
          if (away.words.length === 2) break;
        }
      }
      if (away.words.length < 2) {
        check(where, '待ち受けの下書きと行：ことばをどれも外した数の行：題にはあるが補助金の題には無いことばが2つある', false, away);
      } else {
        const [a, b] = away.words;
        const phrase = `${a}の${b}の補助金`;
        const wantAll = `ことばのほかの条件に合う${away.n}件に、ことばがどれも題にあるものはありません`;
        const nameAll = `ことば「${a}」と「${b}」を、どれも外す`;
        const focusInDraft = () => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.w-draft'));
        await draftOf(phrase);
        const rows = await missRows(`${W} .w-draft`);
        const row = rows[0] || {};
        const names = await chipNames();
        check(
          where,
          '待ち受けの下書き：どのことばも題にはあるのに何にも合わないときは、ことばをどれも外した数を、数の一言の下に1行で',
          (await capOf()).startsWith('いまのデータには、この条件に合うものはありません') && names.filter(n => n.startsWith('ことば')).length === 2 && rows.length === 1 && row.text === wantAll && row.num === `${away.n}件`,
          { cap: await capOf(), names, rows, wantAll }
        );
        check(where, '待ち受けの下書き：その行の数は折り返さず、行からはみ出さない', row.numLines === 1 && row.inside, row);
        check(
          where,
          '待ち受けの下書き：その行のボタンは、外すことばを全部、名前で言う（狭い画面では高さ44px以上）',
          !!row.btn && row.btn.text === nameAll && row.btn.label === null && (width >= COL.rows || row.btn.h >= 44),
          row.btn
        );
        await noOverflow('待ち受けの下書き（ことばをどれも外した数の行）');
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-draft-miss-all-${width}-${scheme}.png`) });
        }
        await page.click(`${W} .w-draft .w-miss button`);
        await page.waitForSelector(`${W} .w-draft .w-miss`, { state: 'detached' });
        check(
          where,
          '待ち受けの下書き：そのボタンでことばを全部外すと、数がその行の数になり、フォーカスは下書きの中',
          (await capOf()).startsWith(`いまのデータで、この条件に合うものは${away.n}件です。`) && !(await chipNames()).some(n => n.startsWith('ことば')) && (await focusInDraft()),
          { cap: await capOf(), chips: await chipNames() }
        );
        await cancel();

        await draftOf(phrase);
        await page.click(`${W} .w-draft button:has-text("保存する")`);
        await page.waitForSelector(`${W} .ws .w-miss li`);
        const cardRows = await missRows(`${W} .ws`);
        check(
          where,
          '待ち受けの行：下書きと同じ行とボタン（ことばをどれも外した数）',
          cardRows.length === 1 && cardRows[0].text === wantAll && !!cardRows[0].btn && cardRows[0].btn.text === nameAll && cardRows[0].numLines === 1 && cardRows[0].inside && (width >= COL.rows || cardRows[0].btn.h >= 44),
          cardRows
        );
        if (SHOTS) await page.locator(`${W} .ws`).first().screenshot({ path: path.join(SHOTS, `watch-card-miss-all-${width}-${scheme}.png`) });
        const oldId = await page.locator(`${W} .ws`).first().getAttribute('id');
        await page.click(`${W} .ws .w-miss button`);
        await page.waitForFunction(id => !document.getElementById(id) && !!document.querySelector('#v-watch .ws'), oldId);
        // フォーカスは、置きかえた行が描かれた次のフレームで移る。移るのを待ってから見る
        await page
          .waitForFunction(() => !!document.activeElement && document.activeElement === document.querySelector('#v-watch .ws'), null, { timeout: 3000 })
          .catch(() => undefined);
        const card = await page.evaluate(() => {
          const el = document.querySelector('#v-watch .ws');
          return { text: el.innerText, n: Number(el.querySelector('.k-when .n')?.textContent ?? 0), focus: document.activeElement === el, miss: !!el.querySelector('.w-miss') };
        });
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).conds);
        check(
          where,
          '待ち受けの行：そのボタンで、ことばを全部外した待ち受けに置きかえ、合う数はその行の数',
          card.text.includes(`${away.n}件を見る`) && card.n === away.n && !card.miss && card.focus && saved.length === 1 && saved[0].words.length === 0,
          { card: card.text.slice(0, 160), saved }
        );
        await noOverflow('待ち受けの札（ことばを全部外したあと）');
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
      }

      // 4. ことばの組が2つ：どれも題に要ることを一言で。札の名前は、ほかの組との関係を言う
      await draftOf('建築 DX');
      const rel = await page.locator(`${W} .w-draft .k-hint`).allInnerTexts();
      const names = await chipNames();
      check(
        where,
        '待ち受けの下書き：ことばの組が2つなら「ことばは、どれも題にあるものだけ」。札の名前も、そう言う',
        rel.includes('ことばは、どれも題にあるものだけ') && names.includes('ことば「建築」（題に「DX」もあるものだけ）を外す') && names.includes('ことば「DX」（題に「建築」もあるものだけ）を外す'),
        { rel, names }
      );
      await cancel();
      await draftOf('建築か省エネのDX');
      const rel2 = await page.locator(`${W} .w-draft .k-hint`).allInnerTexts();
      const names2 = await chipNames();
      check(
        where,
        '待ち受けの下書き：「か」でつないだことばは、どれか1つ（一言と札の名前）',
        rel2.includes('ことばは、どれも題にあるものだけ（「か」でつないだものは、どれか1つ）') && names2.includes('ことば「建築」か「省エネ」のうち、「省エネ」（題に「DX」もあるものだけ）を外す'),
        { rel2, names2 }
      );
      await cancel();

      // 5. 前の読み方で保存した「法律と税」「全国の補助金」：いまの読み方と同じ意味なので、一言は出ない
      const legacy = [
        { id: 'slegacy1', q: '法律と税', kind: ['法律', '税'], words: [], aud: [], theme: [], area: ['全国'] },
        { id: 'slegacy2', q: '全国の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] }
      ];
      // 前の読み方の「法人や個人の補助金」（種類だけ）：いまの読み方は、対象「個人」と、並べたことば「法人」（並べた意味より狭い）。
      // 対象だけの条件（個人向けの補助金）に合うものがあれば、「合うものは、いまはありません」とは言わない（ちがいだけを言い、入れ直すようにも言わない）
      await draftOf('個人向けの補助金');
      const personCap = await capOf();
      const personN = Number((/^いまのデータで、この条件に合うものは(\d+)件です。/.exec(personCap) || [])[1] || 0);
      await cancel();
      const narrowCard = { id: 'slegacy3', q: '法人や個人の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] };
      await page.evaluate(
        ([conds, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters: [], conds, deadlines: [], follow: [], seen })),
        [[...legacy, narrowCard], new Date(NOW_MS).toISOString()]
      );
      await page.reload();
      await page.waitForSelector('[id="ws-slegacy1"]');
      await page.waitForSelector('[id="ws-slegacy2"]');
      await page.waitForSelector('[id="ws-slegacy3"]');
      /** 待ち受けの条件の限りの一言（合うものがあれば、開いた一覧の上に。無ければ、条件の下に）を、見えている形で読む */
      const capsOf = async id => {
        const b = page.locator(`[id="${id}"] .k-act button[aria-expanded="false"]`);
        if (await b.count()) await b.click();
        return page.locator(`[id="${id}"] .w-limits .k-hint:visible`).allInnerTexts();
      };
      if (!personN) {
        check(where, '待ち受けの下書き：個人向けの補助金の数の一言が読める', personCap.startsWith('いまのデータには、この条件に合うものはありません'), personCap);
        check(where, '前の読み方の待ち受け「法人や個人の補助金」：個人向けの補助金がある（受付中の補助金が無ければ作っている）', false, personCap);
      } else {
        const caps = await capsOf('ws-slegacy3');
        check(
          where,
          '前の読み方の待ち受け「法人や個人の補助金」：対象「個人」が入っていないことだけを言う（対象だけなら合うものがあるので、「いまはありません」とも、入れ直すようにも言わない）',
          caps.includes('「個人」は、この条件に入っていません。') && !caps.some(t => /いまはありません|入れ直して/.test(t)),
          { caps, personN }
        );
      }
      for (const c of legacy) {
        const caps = await capsOf(`ws-${c.id}`);
        const body = await text(`[id="ws-${c.id}"]`);
        check(
          where,
          `前の読み方の待ち受け「${c.q}」：入れたことばと同じ意味なので、ちがいの一言も、入れ直すようにも言わない`,
          !caps.some(t => /入っていません|入れ直して|だけでも合います|いまはありません/.test(t)) && /\d+件\s*いま合うもの|まだ\s*出ていません/.test(body),
          { caps, body: body.slice(0, 120) }
        );
      }
      await noOverflow('前の読み方の待ち受け');
      if (SHOTS) await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-legacy-cards-${width}-${scheme}.png`) });
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

/* ---------- ウォッチ：締切より前に済ませる手順の期限（時計を動かして） ---------- */
// 期限（cutoffs）のある制度のデータから、日を決める：期限の前日・当日・翌日、締切の当日・翌日（日本時間の正午）。
// その制度の締切をウォッチした行・前回からの動き・ホームの行・チャットの答えが、同じ日（動く日）とことばになっているか
async function cutoffDays(R) {
  const { browser, data, today } = R;
  // 期限のある、受付を終えていない制度がデータに無ければ（公募の回が終わると、制度のデータから期限が外れる）、実際の制度を写して、
  // 期限をデータの日の14日あと・締切を30日あとにした受付中の制度を作り（cases.cjs の cutoffProgram）、この確かめの文脈の中だけで答える
  const cutReal = cases.reals(data.programs.filter(p => (p.cutoffs || []).length && p.deadline && p.status !== 'closed'));
  const cutC = cutReal.length ? null : cases.cutoffProgram(data, today);
  const cutProgs = cutC ? [cutC.item] : cutReal;
  const cutFiles = cutC ? { 'programs/curated.json': [...data.programs, cutC.item] } : {};
  if (cutProgs.length) cases.ran('ウォッチ/時計', 'ウォッチの締切で時計を動かす確かめ', cutProgs[0], '先に済ませる手順の期限のある、受付を終えていない制度が、データに無い', cutC && cutC.from);
  // 日付は、その回の時計の日から書く（docs/dates.md：同じ年なら「12月31日（木）」、ちがう年なら年から。短い形は「12.31」）
  let clockDay = today;
  const md = ymd => forms.dayText(ymd, clockDay);
  const mdw = md;
  const flat = t => t.replace(/\s+/g, '');
  if (cutProgs.length) {
    const p0 = cutProgs[0];
    const cut0 = [...p0.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    const days = [addDays(cut0.date, -1), cut0.date, addDays(cut0.date, 1), p0.deadline, addDays(p0.deadline, 1)];
    // 前回見たのは、期限の20日前（期限が14日以内に入ったことも、期限を過ぎたことも、前回のあと）
    const seenDay = addDays(cut0.date, -20);
    const seen = `${seenDay}T03:00:00.000Z`;
    // 並びを見るために、期限と締切の間に締切のある、手順の期限の無い補助金（Jグランツ）を1つ足す（データにあれば。
    // 採択のあとの手続き・練習用の窓口は、補助金として扱わないので選ばない）
    const cutKeys = new Set(cutProgs.flatMap(p => [p.link, ...(p.sources || [])].map(l => (/\/subsidy\/([A-Za-z0-9]+)/.exec((l && l.url) || '') || [])[1]).filter(Boolean)));
    const midReal = cases.real(data.jgrants.items.find(g => !g.procedure && g.end && g.end > cut0.date && g.end < p0.deadline && (!g.start || g.start <= days[0]) && !cutKeys.has(g.id)));
    // データに無ければ、実際の補助金を写して、受付の始まりを期限の30日前、締切を期限と締切のあいだ（期限の翌日）にしたものを、この確かめの文脈の中だけで足す
    const midC = midReal ? null : cases.grantBetween(data, addDays(cut0.date, -30), addDays(cut0.date, 1));
    if (midC) Object.assign(cutFiles, midC.files);
    const mid = midReal || midC.item;
    cases.ran('ウォッチ/時計', '並び：手順の期限と締切のあいだに締切のある補助金', mid, '手順の期限と締切のあいだに締切のある補助金が、データに無い', midC && midC.from);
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
      clockDay = day;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', cases.serve(BASE, cutFiles));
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
      const count = sel => page.locator(sel).count();
      const isOverlay = size.width < STEP.dock;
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
          left: (t.querySelector('.k-when .k-days') || { textContent: '' }).textContent,
          date: [...((t.querySelector('.k-when .k-date') || {}).childNodes || [])].map(n => [...n.childNodes].filter(x => !(x.classList && x.classList.contains('sr'))).map(x => x.textContent).join('')).join(''),
          sr: (t.querySelector('.k-when .sr') || { textContent: '' }).textContent,
          title: t.querySelector('h3').textContent,
          step: (t.querySelector('.fd-cut') || { textContent: '' }).textContent,
          cutpast: (t.querySelector('.fd-cutpast') || { textContent: '' }).textContent,
          meta: [...t.querySelectorAll('.w-mid > .k-sub')].map(x => x.textContent).join(''),
          line: !!t.querySelector('.k-line'),
          bar: t.style.getPropertyValue('--l'),
          apply: [...t.querySelectorAll('.k-act a, .k-act button:not([data-drop])')].map(x => x.textContent)
        }))
      );
      // 変化の文（読み上げだけの「締切：」は見ない）
      const digest = await page.$$eval('#w-moved .w-mv h3', rs => rs.map(r => { const c = r.cloneNode(true); c.querySelectorAll('.sr').forEach(x => x.remove()); return c.textContent.trim(); }));
      const same = await sameCount(page);
      check(where, '前回からの動き：帯・上のメニュー・行の数が、時計の日が変わっても同じ', same.ok, same);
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
          check(where, `${p.id}：締切の行がある`, false, tiles.map(t => t.id));
          continue;
        }
        // 締切：手順の期限が先に来るときは名前の下に「締切 …」、ほかは大きな数のすぐ下に
        const endAt = next ? tile.meta : daysUntil(day, p.deadline) > 99 ? tile.left : tile.date;
        check(where, `${p.id}：行の締切は、制度の締切`, flat(endAt).startsWith(flat(`${next ? '締切 ' : ''}${mdw(p.deadline)}`)), { endAt, tile });
        if (over) {
          check(where, `${p.id}：締切を過ぎたら、手順の期限のことは言わず「締切を過ぎました」`, tile.left === '締切を過ぎました' && tile.cls.includes('is-over') && !tile.cls.includes('is-soon') && !tile.line && !tile.step && !tile.cutpast && !tile.apply.some(x => /申請の準備をする/.test(x)), tile);
          check(where, `${p.id}：締切を過ぎたら、変化として知らせない`, !digest.some(t => cuts.some(c => t.startsWith(c.what))), digest);
        } else if (next) {
          const want = bigLeft(day, next.date);
          check(
            where,
            `${p.id}：期限（${next.date}）の前は、大きな数は期限まで（${want}）。何がいつまでかの1文と、締切。線の長さも期限まで（右はしで30日）、朱は14日まで`,
            tile.left === want && (left > 99 || flat(tile.date) === flat(`${mdw(next.date)}まで`)) && tile.sr === `（${next.what}の期限）` && flat(tile.step) === flat(`${next.what}は、${mdw(next.date)}まで。`) && !tile.cutpast && tile.cls.includes('is-soon') === left <= 14 && Math.abs(parseFloat(tile.bar) - Math.min(1, Math.max(0.015, left / 30)) * 100) < 0.6 && tile.apply.some(x => /申請の準備をする/.test(x)) === !!p.apply,
            tile
          );
          // 前回見たときは、まだ14日より先で、いま14日以内なら、変化
          if (daysUntil(seenDay, next.date) > 14 && left <= 14) changes.push(left === 0 ? `${next.what}は、きょうが期限です` : `${next.what}の期限が近づいています（あと${left}日）`);
          else check(where, `${p.id}：手順の期限が前回から14日以内のままなら、変化として知らせない`, !digest.some(t => t.startsWith(next.what)), digest);
        } else if (passed) {
          check(
            where,
            `${p.id}：期限（${passed.date}）を過ぎたら「あと何日」ではなく、ひとことと、制度をさがすの行と同じ注意の文`,
            tile.left === '依頼済みの人だけ' && !tile.cls.includes('is-over') && !tile.cls.includes('is-soon') && !tile.line && !tile.step && flat(tile.cutpast) === flat(`${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`) && tile.apply.some(x => /申請の準備をする/.test(x)) === !!p.apply,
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
      const rank = t => (t.cls.includes('is-over') ? 2 : t.left === '依頼済みの人だけ' ? 1 : 0);
      const ranks = tiles.map(rank);
      check(where, '締切の行の並び：受付中 → 手順の期限を過ぎたもの → 締切を過ぎたもの', ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), tiles.map(t => `${rank(t)}:${t.id}`));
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
          const line = (ans.split('\n').find(l => l.startsWith(`・${hitTitle(w.p)}：`) || l.startsWith(`・${w.p.name}：`)) || '').trim();
          if (w.over) check(where, `チャット：${w.p.id} の締切を過ぎたら「締切を過ぎました」`, line.endsWith('（締切を過ぎました）'), line);
          else if (w.next)
            check(
              where,
              `チャット：${w.p.id} は、手順の期限を先に言う`,
              line.includes(w.left === 0 ? `${w.next.what}は、きょう${md(w.next.date)}まで。申請の締切は${md(w.p.deadline)}` : `${w.next.what}は${md(w.next.date)}まで（あと${w.left}日）。申請の締切は${md(w.p.deadline)}`),
              line
            );
          else if (w.passed) check(where, `チャット：${w.p.id} は、期限を過ぎたことを言い、「あと何日」と言わない`, line.includes(`${w.passed.what}は${md(w.passed.date)}で締め切られました。すでに依頼した人だけが、${md(w.p.deadline)}`) && !line.includes('あと'), line);
        }
        // 「確認ずみにする」のあと、ホームの「ウォッチ中の締切」も同じ日とことば（ホームに出る、まだの締切の5行の中のもの）
        if (await count('#v-watch .k-band-b button:has-text("確認ずみにする")')) await page.click('#v-watch .k-band-b button:has-text("確認ずみにする")');
        await page.evaluate(() => {
          window.location.hash = 'home';
        });
        await page.waitForSelector('section.view[data-view="home"]');
        const rows = await page.$$eval('#homeWatchRows .hm-pr:not(.is-go)', rs => rs.map(r => ({ d: r.querySelector('.hm-pd').textContent.replace(/\s+/g, ''), t: r.querySelector('h3').textContent, s: r.querySelector('h3 + p').textContent.replace(/\s+/g, '') })));
        const live = tiles.filter(t => !t.cls.includes('is-over'));
        for (const w of wants) {
          if (!w.tile || w.over || live.indexOf(w.tile) >= 5) continue;
          const named = r => r.t === w.p.name || r.t === hitTitle(w.p);
          // 締切の日のあとに、時刻が付くことがある（「2月2日（火）17時まで」）
          const endAt = (r, lead, p) => new RegExp(`${lead}${flat(md(p.deadline)).replace(/[（）]/g, '\\$&')}(\\d{1,2}(:\\d{2}|時(\\d{1,2}分)?))?まで`).test(r.s);
          if (w.next) check(where, `ホーム：${w.p.id} の行は、期限まであと何日かと、期限・締切の日`, rows.some(r => named(r) && r.d === flat(bigLeft(day, w.next.date)) && r.s.includes(flat(w.next.what)) && endAt(r, '申請は', w.p)), rows);
          else if (w.passed) check(where, `ホーム：${w.p.id} の行は、締切の日と、期限を過ぎたこと`, rows.some(r => named(r) && r.d === '依頼済みの人だけ' && r.s.includes(flat(`${w.passed.what}は${md(w.passed.date)}で締め切られました`)) && endAt(r, '', w.p)), rows);
        }
        // 行の名前から、制度をさがすの行（手順の期限の1文がある）を開く
        await page.evaluate(() => {
          window.location.hash = 'watch';
        });
        await page.waitForSelector('#w-dl .wd');
        const w0 = wants.find(x => x.tile && !x.over);
        if (w0) {
          await page.click(`[id="wd-prog:${w0.p.id}"] h3 button`);
          await page.waitForSelector(`[id="prog-${w0.p.id}"]`);
          const hash = await page.evaluate(() => location.hash);
          const card = `[id="prog-${w0.p.id}"]`;
          check(where, `行の名前から、制度をさがすの行（#find/${w0.p.id}）を開き、同じ期限の1文か注意の文がある`, decodeURIComponent(hash) === `#find/${w0.p.id}` && (await count(w0.next ? `${card} .k-name .fd-cut` : `${card} .k-name .fd-cutpast`)) === 1, hash);
        }
      }

      // 待ち受けに合った行も、同じ補助金の制度の手順の期限で読む：期限の前は何がいつまでかの1文（制度をさがすの行と同じことば）と締切、
      // 過ぎたら「依頼済みの人だけ」と制度をさがすの行と同じ注意の文（受付中のようには見せない）。締切を過ぎたら、どちらも出さない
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
        const hits = await page.$$eval('[id^="ws-bc-cut-"] .w-hit', rs =>
          rs.map(r => ({
            title: r.querySelector('h4 .k-go').textContent,
            meta: r.querySelector('.w-facts').textContent,
            st: (r.querySelector('.w-facts b') || { textContent: '' }).textContent,
            step: (r.querySelector('.fd-cut') || { textContent: '' }).textContent,
            cutpast: (r.querySelector('.fd-cutpast') || { textContent: '' }).textContent,
            watchBtn: !!r.querySelector('.w-ways .tog')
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
              `待ち受けの行：${w.p.id} は期限（${w.next.date}）の前、何がいつまでかの1文（制度をさがすの行と同じことば）と締切`,
              flat(h.step) === flat(`${w.next.what}は、${md(w.next.date)}まで。${w.left === 0 ? 'きょうが最後の日です。' : `あと${w.left}日です。`}`) && !h.st && !h.cutpast && flat(h.meta).includes('締切') && h.watchBtn,
              h
            );
          } else if (w.passed) {
            check(
              where,
              `待ち受けの行：${w.p.id} は期限（${w.passed.date}）を過ぎたら「依頼済みの人だけ」と注意の文。何がいつまでかの1文は出さない`,
              h.st === '依頼済みの人だけ' && !h.step && flat(h.cutpast) === flat(`${w.passed.what}は${md(w.passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`) && flat(h.meta).includes('締切'),
              h
            );
          }
        }
        // 日付・時刻・「あと何日」は、途中で折り返さない（「12」と「月4日」、「17」と「時」に分かれない）
        const torn = await tornWords(page, '#v-watch .k-band, #w-moved, #w-dl, #w-stand');
        check(where, '帯・動き・締切・待ち受けの行：日付・時刻・「あと何日」・件数・金額は途中で折り返さない', torn.n > 0 && torn.torn.length === 0, torn);
        if (SHOTS) await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-cutoff-hits-${day}-${size.name}-${scheme}.png`) });
        const m2 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
        check(where, '横にはみ出さない：待ち受けに合った行（時計を動かす）', m2.doc <= m2.win && m2.body <= m2.win, m2);
      } else skip(where, '待ち受けの行：制度の名前のことばの条件', '制度の名前から、2字以上のことばが取れない');
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  } else check('ウォッチ/時計', 'ウォッチの締切で時計を動かす確かめ（作った場合）：データから、作るもとの制度が見つかる', false, undefined);
}

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：案件、締切の行、待ち受け、段階の線の札、前回からの動き */
async function calls(R) {
  for (const size of SIZES) {
    const {
      where, page, go, inner, visit, dayAt, dl, AI_T, CLOSED_T, OPEN_M, OPEN_AI, OPEN_HUMAN, syn,
      tagRows, afterTitle, axNames, lkRows, tour, loneMarks, setDock, pressAsk, watchCall, seenBack, vanish, failMatters, done
    } = await openCalls(R, size);
    for (const id of ['syn:ai-call', 'syn:closed-call']) await watchCall(id);
    // ウォッチの案件：題の札と、公募・意見募集の、きょうの状態
    await go('watch');
    const wm = async id => ({
      title: await inner(`li[id="wm-${id}"] h3`),
      ai: await page.locator(`li[id="wm-${id}"] h3 .up-ai`).count(),
      call: await inner(`li[id="wm-${id}"] .k-when`)
    });
    const wAi = await wm('syn:ai-call');
    const wClosed = await wm('syn:closed-call');
    check(where, 'ウォッチ：AIが書いた動きの案件の題に「AI要約」、意見募集中と締切', wAi.ai === 1 && wAi.call.includes('意見募集中') && wAi.call.replace(/\s/g, '').includes(`${dl(dayAt(3))}まであと3日`), wAi);
    // 押せる行の外の札は、それ自体が「このサイトについて」の札の説明へのリンク（題のすぐあと。読み上げの名前は、何の札かと、説明を開くこと）。
    // キーボードで札まで進んで Enter を押すと、その節が開く
    const wLink = await page.locator('li[id="wm-syn:ai-call"] h3').evaluate(h => {
      const a = h.querySelector('.up-ai');
      const g = document.createRange();
      g.setStart(h, 0);
      if (a) g.setEndBefore(a);
      return { tag: a && a.tagName, href: a && a.getAttribute('href'), name: a && a.getAttribute('aria-label'), before: a ? g.toString() : '' };
    });
    check(
      where,
      'ウォッチ：AIが書いた題のすぐあとの札は、札の説明（#about/about-rules）へのリンクで、読み上げの名前つき',
      wLink.tag === 'A' && wLink.href === '#about/about-rules' && wLink.name === 'AI要約：AIが、発表のページと資料から作った文です。札の説明を開きます' && wLink.before === AI_T,
      wLink
    );
    const loneW = await loneMarks();
    check(where, '札：リンクやボタンの外にある札は、どれも札の説明（#about/about-rules）へのリンク（ウォッチの画面）', loneW.length === 0, loneW);
    // 札がリンクでなければ押さない（そのときは、下の確かめが失敗する）
    const markLink = page.locator('li[id="wm-syn:ai-call"] h3 a.up-ai');
    if (await markLink.count()) {
      await markLink.focus();
      await page.keyboard.press('Enter');
      await page.waitForSelector('#about-rules', { timeout: 8000 }).catch(() => undefined);
    }
    const helpAt = await page.evaluate(() => ({ hash: location.hash, text: (document.getElementById('about-rules') || {}).innerText || '' }));
    check(where, 'ウォッチ：札のリンクをキーボードで押すと、「このサイトについて」の札の説明の節が開く', helpAt.hash === '#about/about-rules' && helpAt.text.includes('の札が付いた文'), { hash: helpAt.hash, text: helpAt.text.slice(0, 120) });
    await go('watch');
    check(where, 'ウォッチ：締切を過ぎた公募の案件は「公募は終了」とその日', wClosed.ai === 0 && wClosed.call.includes('公募は終了') && wClosed.call.replace(/\s/g, '').includes(`${dl(dayAt(-3))}に終了`) && !NOW_WORDS.test(wClosed.call), wClosed);
    // 開いた中身の「内容」にも札。段階の線は、状態を言わない名前
    await page.locator(`li[id="wm-syn:ai-call"] .k-act button[aria-expanded]`).click();
    check(where, 'ウォッチ：AIが書いた「内容」に「AI要約」', (await page.locator('[id="wlog-syn:ai-call"] .k-dl dt:has-text("内容") .up-ai').count()) === 1, undefined);
    const track = await page.locator('li[id="wm-syn:closed-call"] .tk-l').allInnerTexts();
    check(where, 'ウォッチ：段階の線は、状態を言わない名前（「公募中」→「公募」）', JSON.stringify(track) === JSON.stringify(['公募', '採択']), track);
    // 段階の線の日付のボタンの、押す前に出る文（title）は出来事の文。AIが書いた動きから作った文なら、前に［AI要約］（人が書いた文には付けない）
    const tkTitles = id => page.locator(`li[id="wm-${id}"] .tk-b`).evaluateAll(bs => bs.map(b => b.getAttribute('title')));
    const tkAi = await tkTitles('syn:ai-call');
    const tkHuman = await tkTitles('syn:closed-call');
    check(
      where,
      'ウォッチ：段階の線の日付のボタンの文は、AIが書いた動きから作った出来事なら［AI要約］から',
      tkAi.length > 0 && tkAi.every(t => t === `［AI要約］${AI_T}`) && tkHuman.every(t => !!t && !t.includes('AI要約')),
      { tkAi, tkHuman }
    );
    // ウォッチの案件の「その後は？」：AIが書いた題は、聞いた文に引かず、その案件を指してウォッチの画面を開き（#watch/案件）「この件」で聞く。
    // 答えはその案件のことで、画面の1行に、その題と札。人が書いた題なら、これまでどおり題で聞く
    // ボタンは、行を開いた中にある
    const openRow = async id => {
      await setDock(false);
      const b = page.locator(`li[id="wm-${id}"] .k-act button[aria-expanded="false"]`);
      if (await b.count()) await b.click();
    };
    await openRow('syn:ai-call');
    const mAsk = await pressAsk('li[id="wm-syn:ai-call"] button:has-text("その後は")');
    check(
      where,
      'ウォッチの案件の「その後は？」：AIが書いた題を聞いた文に引かず「この件」で聞く。答えはその案件のこと、画面の1行に題と札',
      mAsk.q === 'この件は、その後どうなった？' && mAsk.hash === '#watch/syn:ai-call' && mAsk.a.includes(`［AI要約］「${AI_T}」の意見募集は${dl(dayAt(3))}まで（あと3日）です。`) && mAsk.tags === 1 && mAsk.before.endsWith(` › ${AI_T}`),
      mAsk
    );
    await openRow('syn:closed-call');
    const mHuman = await pressAsk('li[id="wm-syn:closed-call"] button:has-text("その後は")');
    check(where, 'ウォッチの案件の「その後は？」：人が書いた題は、題で聞く', mHuman.q === `「${CLOSED_T}」は、その後どうなった？` && mHuman.a.includes(CLOSED_T), mHuman);
    // 押したあと「戻る」で、押す前の場所に戻る（AIが書いた題も、人が書いた題と同じ。押したときに、いまの履歴を書きかえない）。
    // まだウォッチしていない案件の中身を上に出していたとき（#watch/案件）は、その中身も戻る
    for (const from of ['watch', 'watch/' + encodeURIComponent('syn:closed-comment')]) {
      for (const [id, kind] of [['syn:ai-call', 'AIが書いた題'], ['syn:closed-call', '人が書いた題']]) {
        await setDock(false);
        await go(from);
        await page.waitForSelector(`li[id="wm-${id}"]`);
        await openRow(id);
        const pressed = await pressAsk(`li[id="wm-${id}"] button:has-text("その後は")`);
        await page.goBack();
        const want = '#' + decodeURIComponent(from);
        await page.waitForFunction(h => decodeURIComponent(location.hash) === h, want, { timeout: 5000 }).catch(() => undefined);
        const preview = from.includes('/') ? 'li[id="wa-syn:closed-comment"]' : null;
        if (preview) await page.waitForSelector(preview, { timeout: 5000 }).catch(() => undefined);
        const back = { pressed: pressed.hash, back: await page.evaluate(() => decodeURIComponent(location.hash)), preview: preview ? await page.locator(preview).count() : null };
        check(
          where,
          `ウォッチの案件の「その後は？」（${kind}、${want} から）：押すとその案件（#watch/${id}）、「戻る」で押す前の場所${preview ? 'と、上に出していた案件の中身' : ''}に戻る`,
          back.pressed === `#watch/${id}` && back.back === want && (!preview || back.preview === 1),
          back
        );
      }
    }
    await setDock(false);
    await go('watch');
    // 締切の行：題がAIの題なら、その題のすぐあとに札
    const tileRows = () =>
      page.locator('#w-dl .wd').evaluateAll(ds =>
        ds.map(d => {
          const t = d.querySelector('h3');
          const tag = t.querySelector('.up-ai');
          const g = document.createRange();
          g.setStart(t, 0);
          if (tag) g.setEndBefore(tag);
          return { t: t.textContent, ai: !!tag, before: tag ? g.toString() : null, x: d.querySelector('[data-drop]').textContent.replace(/^外す：/, '') };
        })
      );
    const tiles = await tileRows();
    const tAi = tiles.find(d => d.t.startsWith(AI_T));
    check(where, 'ウォッチ：締切の行の、AIが書いた題に「AI要約」（題のすぐあと）', !!tAi && tAi.ai && tAi.before.endsWith(AI_T) && tiles.filter(d => d.ai).length === 1, tiles);
    // 「外す」ボタンの読み上げの名前も題を引くので、AIが書いた題なら［AI要約］を前に（印の無い題の行には付けない）
    check(
      where,
      'ウォッチ：締切の行の「外す」の読み上げの名前は、AIが書いた題なら［AI要約］から（人が書いた題には付けない）',
      !!tAi && tAi.x === `［AI要約］「${AI_T}」の締切のウォッチをやめる` && tiles.every(d => d.x.startsWith('［AI要約］') === d.ai),
      tiles.map(d => d.x)
    );
    /** 待ち受けに合ったものの一覧は、押すと開く。まだ開いていないものを、どれも開く */
    const openHits = async () => {
      await page.waitForSelector('#w-stand .ws .k-act button[aria-expanded="false"]', { timeout: 8000 }).catch(() => undefined);
      for (const b of await page.locator('#w-stand .ws .k-act button[aria-expanded="false"]').all()) await b.click();
    };
    // 待ち受けに合った行：AIが書いた題なら札
    await page.fill('#standInput', 'AI題テスト');
    await page.press('#standInput', 'Enter');
    await page.click('#v-watch .w-draft button:has-text("保存する")');
    await openHits();
    const hitRows = await page.locator('#w-stand .w-hit').evaluateAll(hs =>
      hs.map(h => {
        // 題のボタンの文（札はボタンの中にあるので、札の文字は除く）
        const b = h.querySelector('h4 button').cloneNode(true);
        for (const t of b.querySelectorAll('.up-ai')) t.remove();
        return { t: b.textContent, ai: !!h.querySelector('h4 .up-ai') };
      })
    );
    check(where, 'ウォッチ：待ち受けに合った行の、AIが書いた題に「AI要約」', hitRows.some(h => h.t === AI_T && h.ai) && hitRows.every(h => h.ai === (h.t === AI_T)), hitRows);
    // 締切の行と待ち受けに合った行の、題のボタン（.k-go）：AIが書いた題なら、札はボタンの中で、Chromium の読み上げの名前にも「AI要約」が入る。
    // 人が書いた題のボタンの名前には入らない（人が書いた題の行も並べるため、「テスト」の待ち受けを足して見る。見たら外す）
    // 題は句の切れ目ごとに分けて描くので、Chromium の名前には句のあいだに空白が入る（空白を除いてくらべる）
    const lkOk = rows => rows.every(r => r.tag === (r.t === AI_T) && r.name.replace(/\s+/g, '').startsWith(r.t.replace(/\s+/g, '')) && r.name.includes('AI要約') === (r.t === AI_T));
    const dlLk = await lkRows('#w-dl .wd h3 button');
    check(where, 'ウォッチ：締切の行の題のボタンは、AIが書いた題なら札がボタンの中で、読み上げの名前（Chromium）にも「AI要約」', dlLk.some(r => r.t === AI_T) && lkOk(dlLk), dlLk);
    const humanTitles = syn.slice(1).map(u => u.title);
    await page.fill('#standInput', 'テスト');
    await page.press('#standInput', 'Enter');
    await page.click('#v-watch .w-draft button:has-text("保存する")');
    await openHits();
    await page
      .waitForFunction(ts => [...document.querySelectorAll('#w-stand .w-hit h4 button')].some(b => ts.includes(b.textContent)), humanTitles, { timeout: 8000 })
      .catch(() => undefined);
    const hitLk = await lkRows('#w-stand .w-hit h4 button');
    check(
      where,
      'ウォッチ：待ち受けに合った行の題のボタンは、AIが書いた題なら札がボタンの中で、読み上げの名前（Chromium）にも「AI要約」。人が書いた題の名前には入らない',
      hitLk.some(r => r.t === AI_T) && hitLk.some(r => humanTitles.includes(r.t)) && lkOk(hitLk),
      hitLk
    );
    const testDrop = '#w-stand [data-drop]:has-text("待ち受けを外す：「テスト」")';
    await page.click(testDrop);
    await page.waitForSelector(testDrop, { state: 'detached' });

    // 段階の線の、まだ決まっていないことの札：AIが整理した点（by: 'ai'）は、札のすぐあとに「AIが整理」の札。押す前に出る文（title）と
    // 読み上げの名前（aria-label。Chromium の名前でも見る）の終わりに「（AIが整理）」。人が整理した点には、どれも付けない
    await setDock(false);
    const chipSel = `li[id="wa-${OPEN_M}"] .tk-q .qchip`;
    await visit('watch/' + encodeURIComponent(OPEN_M), chipSel);
    const chipNames = await axNames(chipSel);
    const chips = (
      await page.locator(chipSel).evaluateAll(qs =>
        qs.map(q => ({ s: q.textContent, title: q.getAttribute('title'), label: q.getAttribute('aria-label'), tag: q.nextElementSibling && q.nextElementSibling.matches('.up-ai') ? q.nextElementSibling.textContent : null }))
      )
    ).map((c, i) => ({ ...c, name: chipNames[i] }));
    const cAi = chips.find(c => c.s === '交付時期');
    const cHuman = chips.find(c => c.s === '対象');
    check(
      where,
      'ウォッチ：段階の線の、AIが整理した未定の点の札のすぐあとに「AIが整理」の札。押す前に出る文の終わりと、読み上げの名前（Chromium）の案件の名前の前に「（AIが整理）」（人が整理した点には付けない）',
      chips.length === 2 &&
        !!cAi &&
        !!cHuman &&
        cAi.tag === 'AIが整理' &&
        cAi.title.startsWith(`${OPEN_AI}：`) &&
        cAi.title.endsWith('（AIが整理）') &&
        cAi.label.startsWith(`まだ決まっていないこと：${OPEN_AI}（`) &&
        cAi.label.endsWith('（AIが整理）：作った案件：未定の点の札') &&
        cAi.name === cAi.label &&
        cHuman.tag === null &&
        cHuman.title.startsWith(`${OPEN_HUMAN}：`) &&
        cHuman.name === cHuman.label &&
        ![cHuman.title, cHuman.label].some(v => v.includes('AIが整理')),
      chips
    );
    // 札と「AIが整理」の札は、ひとまとまり：AIが整理した点の札から「AIが整理」の札までの間は、「AIが整理」の札から次の札までの間より狭い
    // （広い画面の、札が横に並ぶ形でも、狭い画面の、札を縦に積む形でも）。間は、2つの四角のいちばん近いところの距離
    const tagGaps = await page.locator(`li[id="wa-${OPEN_M}"] .tk-q .tk-qa`).evaluateAll(qs =>
      qs.map(qa => {
        const gap = (a, b) => Math.hypot(Math.max(0, b.left - a.right, a.left - b.right), Math.max(0, b.top - a.bottom, a.top - b.bottom));
        const chip = qa.querySelector('.qchip');
        const tag = qa.querySelector('.up-ai');
        const sib = qa.nextElementSibling;
        const next = sib && (sib.matches('.qchip') ? sib : sib.querySelector('.qchip'));
        const at = el => el.getBoundingClientRect();
        return { s: chip.textContent, toTag: Math.round(gap(at(chip), at(tag)) * 10) / 10, toNext: next ? Math.round(gap(at(tag), at(next)) * 10) / 10 : null, next: next ? next.textContent : null };
      })
    );
    check(
      where,
      'ウォッチ：段階の線の「AIが整理」の札は、次の札より、自分の札（AIが整理した点）の近くにある',
      tagGaps.length === 1 && tagGaps[0].s === '交付時期' && tagGaps[0].next === '対象' && tagGaps[0].toTag < tagGaps[0].toNext,
      tagGaps
    );
    // 札を押すと開く、まだ決まっていないことの一覧（OpenPoints）：AIが整理した点の札は、段階の線と同じ共通の札（.up-ai。ことばも、押す前に出る文も同じ）。
    // 人が整理した点には付けない
    const chipTag = await page.locator(`li[id="wa-${OPEN_M}"] .tk-q .up-ai`).evaluateAll(ts => ts.map(t => ({ cls: t.className, text: t.textContent, title: t.getAttribute('title') })));
    await page.locator(chipSel).first().click();
    await page.waitForSelector(`[id="wo-${OPEN_M}"] .wo li`, { timeout: 8000 }).catch(() => undefined);
    const listTags = await page.locator(`[id="wo-${OPEN_M}"] .wo li`).evaluateAll(ls =>
      ls.map(l => ({ q: l.querySelector('b').textContent, tags: [...l.querySelectorAll('.up-ai')].map(t => ({ cls: t.className, text: t.textContent, title: t.getAttribute('title') })) }))
    );
    const lAi = listTags.find(l => l.q === OPEN_AI);
    const lHuman = listTags.find(l => l.q === OPEN_HUMAN);
    check(
      where,
      'ウォッチ：まだ決まっていないことの一覧の、AIが整理した点の札は、段階の線と同じ共通の札（ことばと押す前に出る文も同じ）。人が整理した点には付けない',
      chipTag.length === 1 && !!lAi && !!lHuman && JSON.stringify(lAi.tags) === JSON.stringify(chipTag) && lHuman.tags.length === 0,
      { chipTag, listTags }
    );
    // AIが整理した点の札は、点の頭（問いのすぐあと、点の説明より前）で、札の説明へのリンク
    const lHead = await page.locator(`[id="wo-${OPEN_M}"] .wo li`).evaluateAll((ls, q) => {
      const l = ls.find(x => x.querySelector('b').textContent === q);
      const a = l && l.querySelector('.up-ai');
      const body = l && l.querySelector('.wo-b');
      return a ? { tag: a.tagName, href: a.getAttribute('href'), afterQ: a.previousElementSibling && a.previousElementSibling.tagName, beforeBody: !body || !!(a.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) } : null;
    }, OPEN_AI);
    check(where, 'ウォッチ：AIが整理した点の札は、点の頭（問いのすぐあと）で、札の説明へのリンク', !!lHead && lHead.tag === 'A' && lHead.href === '#about/about-rules' && lHead.afterQ === 'B' && lHead.beforeBody, lHead);

    // 読み上げの名前（Chromium）の見回り：一覧、ウォッチ中の案件、上に出した案件
    await tour('watch', '#w-dl .wd');
    await tour('watch/' + encodeURIComponent('syn:ai-call'), 'li[id="wm-syn:ai-call"]');
    await tour('watch/' + encodeURIComponent(OPEN_M), chipSel);

    await seenBack();
    const digest = await tagRows('#w-moved .w-mv');
    check(
      where,
      'ウォッチ：前回からの変化の、AIの題が入る行に「AI要約」（人の題の行には付けない）',
      digest.some(r => r.t.includes(AI_T) && r.ai) && digest.some(r => (r.t + r.s).includes(CLOSED_T) && !r.ai) && digest.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
      digest
    );
    check(where, 'ウォッチ：前回からの変化の札は、AIが書いた題のすぐあと（「」が出ました」や日付の横ではない）', afterTitle(digest), digest);
    // 題をかぎかっこで囲んだ行（「「題」が出ました」）：札は閉じかっこのあと（「題」［AI要約］が出ました。かっこの中に札を入れない）
    const quoted = digest.filter(r => r.t.includes(`「${AI_T}」`));
    const quotedLabel = 'ウォッチ：前回からの変化の、題をかぎかっこで囲んだ行の札は、閉じかっこのすぐあと（かっこの中ではない）';
    // この行は、上で保存した待ち受け「AI題テスト」に、作った動き（1時間前に見つけた）が新しく合った行（lib/watch.ts の「「題」が出ました」）。
    // どの日のデータでも出るので、無ければ失敗にする（前は、無ければ飛ばしていた）
    check(where, quotedLabel, quoted.length > 0 && quoted.every(r => r.ai && r.before.every(b => b.endsWith(`「${AI_T}」`))), quoted.length ? quoted : digest);

    await vanish();
    const gm = '[id="wm-syn:ai-call"]';
    const goneCard = (await page.locator(`${gm} .k-sub`).count())
      ? { title: await inner(`${gm} h3`), tags: await page.locator(`${gm} h3 .up-ai`).count(), note: await inner(`${gm} .k-sub`) }
      : null;
    check(
      where,
      'ウォッチ（データから消えた）：「いまのデータには見当たりません」の案件も、控えた題がAIの題なら「AI要約」',
      !!goneCard && goneCard.note.startsWith('いまのデータには見当たりません') && goneCard.title.startsWith(AI_T) && goneCard.tags === 1,
      goneCard
    );
    const goneTiles = await tileRows();
    const gtAi = goneTiles.find(d => d.t.startsWith(AI_T));
    check(where, 'ウォッチ（データから消えた）：控えの題で出る締切の行にも「AI要約」（題のすぐあと）', !!gtAi && gtAi.ai && gtAi.before.endsWith(AI_T) && goneTiles.filter(d => d.ai).length === 1, goneTiles);
    await failMatters();
    const waits = await page.locator('#v-watch .wm[aria-busy]').evaluateAll(ws => ws.map(w => ({ id: w.id, t: w.querySelector('h3').textContent, tags: w.querySelectorAll('h3 .up-ai').length, note: w.querySelector('.file-note[data-lf="line"]').textContent })));
    const wf = waits.find(w => w.id === 'wm-syn:ai-call') || null;
    check(
      where,
      'ウォッチ（案件のファイルが読めない）：控えの題だけの案件も、控えた題がAIの題なら「AI要約」（人の題には付けない）',
      !!wf && wf.t.startsWith(AI_T) && wf.tags === 1 && wf.note.startsWith('この案件の中身を読み込めませんでした') && waits.every(w => (w.tags === 1) === w.t.startsWith(AI_T)),
      waits
    );
    await done();
  }
}

/** 公募の動きと、同じ公募の制度の、締切より前に済ませる手順の期限（checks/shared/cutoffs.cjs）：ウォッチの案件の行と、そこから制度へ */
async function cutoffs(R) {
  const { p, runs } = cutoffCase(R);
  for (const run of runs) {
    const { where, page, next, passed, md, flat, nextChip, wide, pastWhole, watchIt, done } = await openCutoff(R, run);
    const wcard = await watchIt();
    // 行のいちばん左：大きなことばと、その下の「依頼済みの人だけ」
    const wChips = (await page.locator(`${wcard} .k-when .k-days, ${wcard} .k-when .k-date`).allTextContents()).filter(t => /^(公募|意見募集|依頼)/.test(t));
    const wCut = (await page.locator(`${wcard} .up-cut`).count()) ? flat(await page.locator(`${wcard} .up-cut`).textContent()) : '';
    const wHref = (await page.locator(`${wcard} .up-cut a`).count()) ? await page.locator(`${wcard} .up-cut a`).getAttribute('href') : null;
    check(
      where,
      passed ? 'ウォッチの案件（同じ動き）：左のことばは「公募中」のまま、その下に「依頼済みの人だけ」' : 'ウォッチの案件（同じ動き）：期限まえは、左のことばは「公募中」だけ',
      JSON.stringify(wChips) === JSON.stringify(passed ? ['公募中', '依頼済みの人だけ'] : ['公募中']),
      wChips
    );
    check(
      where,
      passed ? 'ウォッチの案件（同じ動き）：題の下に、期限を過ぎたことと、すでに依頼した人だけが申請できること' : `ウォッチの案件（同じ動き）：題の下に、期限の1文（${next && next.left === 0 ? 'きょうが最後の日' : `あと${next ? next.left : '-'}日`}）`,
      passed
        ? wCut.includes(flat(`${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`))
        : !!next && wCut.includes(flat(nextChip(next))),
      wCut
    );
    const w3 = await wide();
    check(where, 'ウォッチの案件：横にはみ出さない', w3.doc <= w3.win, w3);
    if (passed) {
      const pw = await pastWhole(wcard);
      check(where, 'ウォッチの案件：期限を過ぎたことの1文の日付と短いかっこ書きは、途中で折れない', pw.ok, pw);
    }
    if (wHref) await page.click(`${wcard} .up-cut a`);
    await page.waitForSelector(`[id="prog-${p.id}"]`, { timeout: 8000 }).catch(() => undefined);
    const wHash = await page.evaluate(() => decodeURIComponent(location.hash));
    check(where, `ウォッチの案件の期限の1行から1回押すと、制度をさがすの行（#find/${p.id}）`, decodeURIComponent(wHref || '') === `#find/${p.id}` && wHash === `#find/${p.id}`, { wHref, wHash });
    await done();
  }
}

// ウォッチに足す候補の行（この動きから作った案件。公募の状態に、手順の期限を言い足したもの）：「＋ ウォッチする」の印とことばは1行で、題と重ならず
// （印だけが上の行に残らない）、状態の行の日付と短いかっこ書きは折れず、横にはみ出さない。
// 実データの案件のファイルに、この動きを段階に持つ案件を1つ足し（はじめの一歩の候補の先頭）、何もウォッチしていない画面で見る。
// となりに、AIが書いた題の意見募集の案件も1つ足す（手順の期限は無く、締切の日付は折らない）：
// 状態が題を押しつぶさず、題が1文字ずつの縦の列にならず、札「AI要約」も1行のまま
async function cutoffChips(R) {
  const { browser } = R;
  const { u, runs, callServe, callItems } = cutoffCase(R);
  for (const run of runs) {
    const { day, size, scheme } = run;
    const { where, next, passed } = cutoffOn(R, run);
    console.log(`\n== ${where}（ウォッチに足す候補の行） ==`);
    const cctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' });
    const CM = 'syn:cut-matter';
    const AM = 'syn:ai-addc';
    const amEnd = new Date(Date.parse(`${day}T00:00:00Z`) + 3 * DAY_MS).toISOString().slice(0, 10);
    const am = { id: AM, sourceId: 'syn', firstSeen: `${day}T00:00:00.000Z`, date: day, theme: u.theme, links: [], ministry: '厚生労働省', importance: 100, enriched: 'ai', type: 'system', title: 'AI題テスト：作った省令案への意見募集', summary: 'AIが書いた要約の文です。', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: amEnd };
    await cctx.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (await callServe(route, url)) return;
      if (url.endsWith('/data/updates/latest.json')) {
        const res = await route.fetch();
        const j = await res.json();
        j.items = [am, ...callItems(j.items)];
        return route.fulfill({ response: res, json: j });
      }
      if (!url.endsWith('/data/matters.json')) return route.continue();
      const res = await route.fetch();
      const j = await res.json();
      const ev = { date: u.date, at: u.stage.index, text: u.title, updateId: u.id, links: [] };
      const aev = { date: day, at: 0, text: am.title, updateId: AM, links: [] };
      j.items = [
        { id: CM, title: u.title, type: u.type, theme: u.theme, steps: u.stage.steps, cur: u.stage.index, summary: u.summary || u.title, events: [ev], links: [], updateIds: [u.id], origin: 'update', top: true, updatedAt: u.date },
        { id: AM, title: am.title, type: am.type, theme: am.theme, steps: am.stage.steps, cur: 0, summary: am.summary, events: [aev], links: [], updateIds: [AM], origin: 'update', top: true, updatedAt: day },
        ...j.items
      ];
      return route.fulfill({ response: res, json: j });
    });
    const cpage = await cctx.newPage();
    const cerrors = [];
    cpage.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) cerrors.push(m.text());
    });
    cpage.on('pageerror', e => cerrors.push('pageerror: ' + String(e)));
    await cpage.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
    await cpage.goto(BASE + '#watch');
    const chipSel = `#v-watch #w-start li:has(button[id="wa-${CM}"])`;
    await cpage.waitForSelector(chipSel, { timeout: 8000 }).catch(() => undefined);
    if (size.width < STEP.dock && (await cpage.locator('#shell.dock-open').count())) {
      await cpage.click('.dock .icon-btn');
      await cpage.waitForSelector('#shell:not(.dock-open)');
    }
    /** 行の形：「＋ ウォッチする」が1行で題と重ならないか、題の幅（1行にしたときの幅と、行の中の幅の半分の、小さいほう以上か）、札「AI要約」が1行か、はみ出さないか */
    const chipOf = sel =>
      cpage
        .locator(sel)
        .evaluate(c => {
          const tog = c.querySelector('.tog');
          const ic = tog.querySelector('svg.ic').getBoundingClientRect();
          const word = document.createRange();
          word.selectNodeContents(tog.lastChild);
          const wr = [...word.getClientRects()];
          const tEl = c.querySelector('h3 button');
          const t = tEl.getBoundingClientRect();
          const one = tEl.cloneNode(true);
          one.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
          c.appendChild(one);
          const full = one.getBoundingClientRect().width;
          one.remove();
          const cs = getComputedStyle(c);
          const room = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          const tag = c.querySelector('.up-ai');
          const cr = c.getBoundingClientRect();
          const nws = [...c.querySelectorAll('.k-sub .up-nw')];
          const b = tog.getBoundingClientRect();
          return {
            cls: c.className,
            beside: wr.length === 1 && ic.right <= wr[0].left + 1 && ic.bottom > wr[0].top && ic.top < wr[0].bottom && (b.left >= t.right - 1 || b.top >= t.bottom - 1 || b.bottom <= t.top + 1),
            icon: [Math.round(ic.top), Math.round(ic.bottom)],
            title: [Math.round(t.top), Math.round(t.bottom)],
            titleW: [Math.round(t.width), Math.round(full), Math.round(room)],
            roomy: t.width + 1 >= Math.min(full, room / 2),
            // 札は1行で、幅も縮んでいない（文字が切れたり、はみ出したりしない）
            tagOne: !tag || (tag.getBoundingClientRect().height < parseFloat(getComputedStyle(tag).fontSize) * 2.2 && tag.scrollWidth <= tag.clientWidth + 1),
            inside: cr.left >= 0 && cr.right <= document.documentElement.clientWidth,
            small: (c.querySelector('.k-sub') || { textContent: '' }).textContent,
            // 左の状態のことば（「意見募集中」「公募中・依頼済みの人だけ」）
            chips: ((c.querySelector('.k-when') || {}).textContent || '').trim().split('・'),
            broken: nws.filter(s => s.getClientRects().length !== 1).map(s => s.textContent)
          };
        })
        .catch(e => ({ error: String(e) }));
    const chip = await chipOf(chipSel);
    const aiChip = await chipOf(`#v-watch #w-start li:has(button[id="wa-${AM}"])`);
    const cw = await cpage.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
    check(
      where,
      'ウォッチに足す候補の行（手順の期限を言い足したもの）：「＋ ウォッチする」は1行で題と重ならず、状態の行の日付と短いかっこ書きは折れず、横にはみ出さない',
      // 期限を過ぎたら、状態のことばに「依頼済みの人だけ」。まだなら、日付の1行に、その期限
      !!chip.cls && chip.chips[0] === '公募中' && chip.beside && chip.roomy && chip.inside && chip.broken.length === 0 && (passed ? (chip.chips || []).includes('依頼済みの人だけ') : chip.small.includes(next.what)) && cw.doc <= cw.win,
      { chip, cw }
    );
    check(
      where,
      'ウォッチに足す候補の行（AIが書いた題・長い状態）：「＋ ウォッチする」は1行で題と重ならず、題は状態に押しつぶされず、札「AI要約」は1行、横にはみ出さない',
      // 状態はことば（「意見募集中」）で、日付は題の下の1行（「締切 …」）
      !!aiChip.cls && aiChip.beside && aiChip.roomy && aiChip.tagOne && aiChip.inside && aiChip.broken.length === 0 && (aiChip.chips || [])[0] === '意見募集中' && aiChip.small.startsWith('締切 '),
      aiChip
    );
    if (SHOTS && size.width <= 390) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await cpage.locator(chipSel).screenshot({ path: path.join(SHOTS, `addchip-${day}-${size.name}-${scheme}.png`) });
      await cpage.locator(`#v-watch #w-start li:has(button[id="wa-${AM}"])`).screenshot({ path: path.join(SHOTS, `addchip-ai-${day}-${size.name}-${scheme}.png`) });
    }
    check(where, 'ウォッチに足す候補の行：コンソールにエラーや警告がない', cerrors.length === 0, cerrors.slice(0, 5));
    await cctx.close();
  }
}

// ウォッチの待ち受けの欄に打っているときに0時をまたぎ、上の「前回からの動き」に行がふえる（締切まで15日の3件が、14日以内に入る）。
// 届いたファイルと同じく、打っている欄は画面の同じ高さのまま（広い画面では、ブラウザーのスクロールの固定が効かないことがある）
async function midnight(R) {
  const { browser } = R;
  const { D, base, jstAt } = midnightFacts(R);
  for (const width of [1280, 390]) {
    const where = `日付が変わる/ウォッチで打っているとき（${width}px）`;
    console.log(`\n== ${where} ==`);
    const D15 = new Date(Date.parse(D + 'T00:00:00Z') + 15 * DAY_MS).toISOString().slice(0, 10);
    const near = [1, 2, 3].map(n => ({ ...base, id: `syn:near-${n}`, type: 'grant', title: `日付テスト：締切まで15日の公募${n}`, stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, deadline: D15 }));
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP' });
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/updates/latest.json')) {
        const res = await route.fetch();
        const j = await res.json();
        j.items = [...near, ...j.items];
        return route.fulfill({ response: res, json: j });
      }
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.clock.install({ time: jstAt(D, '23:59:00') });
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    await page.evaluate(
      ([deadlines, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters: [], conds: [], deadlines, follow: [], seen })),
      [near.map(u => ({ key: 'up:' + u.id, title: u.title, date: D15 })), jstAt(D, '12:00:00').toISOString()]
    );
    await page.evaluate(() => {
      window.location.hash = 'watch';
    });
    await page.reload();
    await page.waitForSelector('#w-digest');
    await page.waitForSelector('#w-dl .wd');
    // 起動のあとに届くファイルが、みな届いてから（届いたときの描き直しと、0時の描き直しを分けて見る）
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    await page.fill('#standInput', '日付テストの補助金');
    await page.evaluate(() => {
      const el = document.getElementById('standInput');
      window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 520);
    });
    await page.waitForTimeout(200);
    const place = () =>
      page.evaluate(() => {
        const el = document.getElementById('standInput');
        return {
          top: Math.round(el.getBoundingClientRect().top),
          focus: document.activeElement && document.activeElement.id,
          typed: el.value,
          rows: document.querySelectorAll('#w-moved .w-mv').length,
          below: Math.round(document.documentElement.scrollHeight - window.innerHeight - window.scrollY)
        };
      });
    const p0 = await place();
    await page.clock.pauseAt(jstAt(D, '23:59:50'));
    await page.clock.fastForward('00:15');
    await page.waitForTimeout(400);
    const p1 = await place();
    const nearRows = (await page.locator('#w-moved .w-mv').allInnerTexts()).filter(t => t.includes('締切が近づいています（あと14日）')).length;
    // 下にスクロールできる余地が無ければ、ブラウザーは読んでいる所を保てない（ページの長さの話で、ここで見たいことではない）
    check(where, '（確かめの前提）0時を過ぎて、前回からの変化に「締切が近づいています（あと14日）」の行が3つふえた。欄の下に、スクロールの余地がある', p0.rows === 0 && p1.rows === 3 && nearRows === 3 && p0.below >= 200, { p0, p1, nearRows });
    check(where, '打っている欄は、画面の同じ高さのまま。フォーカスと打った文字もそのまま', Math.abs(p1.top - p0.top) <= 1 && p1.focus === 'standInput' && p1.typed === '日付テストの補助金', { p0, p1 });
    check(where, 'ページは止まらない', errors.length === 0, errors);
    await context.close();
  }
}

/** 案件のファイルが無いとき・こわれているとき・中身が0件のとき（checks/shared/nofile.cjs） */
async function noFile(R) {
  const { data, today } = R;
  for (const reply of REPLIES) {
    const { where, label, empty, page, file, done } = await openNoFile(R, reply);
    const sugg = await page.locator('#v-watch #w-start button[id^="wa-"]').evaluateAll(bs => bs.map(b => b.id.slice(3)));
    const want = derivedStartIds(data.updates.items);
    if (!empty) {
      const note = page.locator('#v-watch #w-start .file-note');
      check(
        where,
        '読めないときは（ファイルが無いときも）、動きから案件を作らず、読めなかったと書いて、読み直せる',
        sugg.length === 0 && (await note.getAttribute('data-state')) === 'failed' && (await note.innerText()).includes('法案と予算の案件を読み込めませんでした。') && (await note.locator('button:has-text("もう一度読み込む")').count()) === 1 && !JARGON.test(await note.innerText()),
        { sugg, note: await note.innerText().catch(() => '') }
      );
      // アドレスが、動きではない案件を指している：ファイルが読めないあいだは「ここにはありません」と言わず、読めなかったと書いて読み直せる
      await page.evaluate(() => (window.location.hash = 'watch/' + encodeURIComponent('zz-ここにない案件')));
      await page.waitForSelector('#v-watch #w-this .file-note[data-state="failed"]');
      const box = await page.locator('#v-watch #w-this').first().innerText();
      check(
        where,
        'アドレスの案件：ファイルが読めないときは「ありません」と言わず、読めなかったと書き、読み直せる',
        box.includes('読み込めませんでした。') && (await page.locator('#v-watch #w-this button:has-text("もう一度読み込む")').count()) === 1 && (await page.locator('#v-watch .nh').count()) === 0 && !box.includes('ありません'),
        box
      );
      // 読めなかった1行は、画面に1つ：「この案件」の節が言っているので、「はじめに」には同じ1行と「もう一度読み込む」を重ねない
      const failedLines = () => page.locator('#v-watch [data-lf][data-state="failed"]').evaluateAll(ls => ls.map(l => ({ text: l.textContent.trim(), card: !!l.closest('[id^="wm-"]') })));
      const retries = () => page.locator('#v-watch button', { hasText: 'もう一度読み込む' }).count();
      const oneLine = await failedLines();
      check(where, 'アドレスの案件：読めなかった1行と「もう一度読み込む」は、画面に1つだけ（「はじめに」に重ねない）', oneLine.length === 1 && oneLine[0].text.startsWith('法案と予算の案件を読み込めませんでした。') && (await retries()) === 1, { oneLine, retries: await retries() });
      // 読み直して読めたら：その案件は、本当にいまのデータに無いので、一覧の上に1行（アドレスは変えない）
      file.broken = false;
      await page.locator('#v-watch #w-this button:has-text("もう一度読み込む")').click();
      await page.waitForSelector('#v-watch .nh-line', { timeout: 10000 }).catch(() => undefined);
      const line = await page.locator('#v-watch .nh-line').innerText().catch(() => '');
      check(
        where,
        '読み直して読めたら、無い案件は「いまのデータにありません」の1行に変わり、ウォッチの一覧への道を出す（アドレスはそのまま）',
        line.startsWith('この案件は、いまのデータにありません。') && (await page.locator('#v-watch .nh-line a[href="#watch"]').count()) === 1 && (await page.locator('#v-watch #w-this, #v-watch [aria-busy="true"]').count()) === 0 && (await page.evaluate(() => decodeURIComponent(location.hash))) === '#watch/zz-ここにない案件',
        line
      );
      file.broken = true;
      // 待ち受けだけを置いているとき（「ほかに動いている案件」の1行）と、案件を追っているとき（帯の1行と、案件の行）も、
      // 画面全体の「法案と予算の案件を読み込めませんでした」は1つ。追っている案件の行には、その行の中身のことを言う1行が残る
      if (label === 'HTMLが返る') {
        const pointAt = async () => {
          await page.goto('about:blank');
          await page.goto(BASE + '#watch/' + encodeURIComponent('zz-ここにない案件'));
          await page.waitForSelector('#v-watch #w-this .file-note[data-state="failed"]');
        };
        const example = page.locator('#v-watch #w-start .w-ex button').first();
        await page.goto('about:blank');
        await page.goto(BASE + '#watch');
        await page.waitForSelector('section.view[data-view="watch"]');
        // 待ち受けの例（はじめの一歩。lib/watch.ts の exampleConditions：話題のことばが題にある、受付中の補助金などに合う「…の補助金」）が出なければ、
        // 題に話題のことばのある実際の補助金を写して受付中にしたもの（cases.cjs の openGrant）を、この文脈のJグランツのファイルに足して開き直す
        const exLabel = '待ち受けだけのとき：読めなかった1行は1つ';
        const exReal = cases.real((await example.count()) ? { id: await example.innerText() } : null);
        if (!exReal) {
          const b = cases.openGrant(data, today, 0, g => /AI|デジタル|DX|省エネ|脱炭素|GX|子育て|創業|賃上げ|防災|農業|観光|輸出|介護|住宅|医療|教育|研究|再エネ|半導体|物価高/.test(g.title));
          cases.ran(where, exLabel, b.item, '待ち受けの例が出ていない（話題のことばが題にある、受付中の補助金などが無い）', b.from);
          file.extra = { ...file.extra, ...b.files };
          await page.goto('about:blank');
          await page.goto(BASE + '#watch');
          await page.waitForSelector('section.view[data-view="watch"]');
          await example.waitFor({ timeout: 8000 }).catch(() => undefined);
        } else cases.ran(where, exLabel, exReal);
        check(where, '待ち受けだけのとき：待ち受けの例が出ている（データに無ければ作る）', (await example.count()) > 0, undefined);
        if (await example.count()) {
          await example.click();
          await page.waitForFunction(() => (JSON.parse(localStorage.getItem('yukue.watch') || '{}').conds || []).length === 1);
          await pointAt();
          const lines = await failedLines();
          check(where, '待ち受けだけのとき：読めなかった1行と「もう一度読み込む」は、画面に1つだけ', lines.length === 1 && lines[0].text.startsWith('法案と予算の案件を読み込めませんでした。') && (await retries()) === 1, { lines, retries: await retries() });
        }
        // 案件を追う（案件のファイルを読めるあいだに、候補から1つ）。追うのは、案件のファイルにしか無い案件（id が動きの id でないもの。
        // 「令和9年度予算」など）。動きと同じ id の案件（法案）は、ファイルが読めないあいだも、その動きだけの案件として行が出る
        // （lib/matters.ts の matterOf）ので、「この案件の中身を読み込めませんでした」の行にならず、下の確かめは待ったまま止まる。
        // 候補の1つめがどちらになるかは、その日のデータで決まる（2026-12-11 は、成立した法案が1つめだった）
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
        file.broken = false;
        await page.goto('about:blank');
        await page.goto(BASE + '#watch');
        await page.waitForSelector('#v-watch #w-start button[id^="wa-"]');
        const upIds = new Set(data.updates.items.map(u => u.id));
        let fileOnly = cases.real((await page.locator('#v-watch #w-start button[id^="wa-"]').evaluateAll(bs => bs.map(b => b.id))).find(id => !upIds.has(id.slice(3))));
        const foLabel = '案件を追っているとき：画面全体の1行は1つ、追っている案件の行には、その中身の1行';
        if (!fileOnly && data.matters && data.matters.items.length) {
          // 候補に、案件のファイルにしか無い案件が無ければ、実際の案件を写し（id は「syn:」で、動きの id ではない）、候補のいちばん前に置いて開き直す
          const c = cases.candidateMatter(data, data.matters.items.find(m => !upIds.has(m.id)) || data.matters.items[0]);
          cases.ran(where, foLabel, c.item, '候補に、案件のファイルにしか無い案件（動きの id でないもの）が出ていない', c.from);
          file.extra = { ...file.extra, ...c.files };
          await page.goto('about:blank');
          await page.goto(BASE + '#watch');
          await page.waitForSelector(`[id="wa-${c.item.id}"]`, { timeout: 8000 }).catch(() => undefined);
          if (await page.locator(`[id="wa-${c.item.id}"]`).count()) fileOnly = `wa-${c.item.id}`;
        } else if (fileOnly) cases.ran(where, foLabel, { id: fileOnly.slice(3) });
        if (fileOnly) {
          await page.locator(`[id="${fileOnly}"]`).click();
          await page.waitForFunction(() => (JSON.parse(localStorage.getItem('yukue.watch') || '{}').matters || []).length === 1);
        }
        file.broken = true;
        check(where, '案件を追っているとき：候補に、案件のファイルにしか無い案件がある（無ければ作る）', !!fileOnly, undefined);
        if (fileOnly) {
          await pointAt();
          await page.waitForSelector('#v-watch li.wm[aria-busy="false"] .file-note[data-state="failed"]');
          const lines = await failedLines();
          const whole = lines.filter(l => !l.card);
          check(
            where,
            '案件を追っているとき：画面全体の1行は1つ（帯に重ねない）、追っている案件の行には、その中身の1行',
            whole.length === 1 && whole[0].text.startsWith('法案と予算の案件を読み込めませんでした。') && lines.filter(l => l.card).every(l => l.text.startsWith('この案件の中身を読み込めませんでした。')) && lines.length === 2,
            lines
          );
          // 帯は、数を言い切れないこととそのわけを、自分でも言う（上の節の1行は「この案件」のこととして読めるので）。
          // その1行は、読めなかったので変化を言い切れないと言うだけで、「もう一度読み込む」のボタンは重ねない（画面全体のボタンは1つ）
          const dig = await page.evaluate(() => {
            const d = document.querySelector('#w-digest');
            if (!d) return null;
            const buttons = [...document.querySelectorAll('#v-watch .k-band button')].map(b => b.textContent.trim());
            return {
              answer: d.querySelector('.k-ans').textContent,
              n: d.querySelectorAll('.k-ans .n').length,
              notes: [...d.querySelectorAll('.file-note')].map(x => ({ state: x.getAttribute('data-state'), text: x.textContent.trim() })),
              retry: buttons.filter(t => t.includes('もう一度読み込む')).length,
              seen: buttons.some(t => t.includes('確認ずみにする'))
            };
          });
          const wholeRetries = await page.locator('#v-watch button', { hasText: 'もう一度読み込む' }).evaluateAll(bs => bs.filter(b => !b.closest('[id^="wm-"]')).length);
          check(
            where,
            '案件を追っているとき：帯は「数えきれません」と言って数を出さず、言い切れないわけの1行がある（「確認ずみにする」は出さず、「もう一度読み込む」は重ねない。画面全体のボタンは1つ）',
            !!dig &&
              dig.notes.some(x => x.state === 'failed' && x.text.startsWith('法案と予算の案件を読み込めなかったので、前回からの変化を言い切れません。')) &&
              dig.answer === '前回からの動きを、数えきれません。' &&
              dig.n === 0 &&
              !dig.seen &&
              dig.retry === 0 &&
              wholeRetries === 1,
            { dig, wholeRetries }
          );
        }
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
      }
    } else check(where, '段階の付いた動きから案件を組み立て、候補を出す', sugg.length > 0 && sameSet(sugg, want), { sugg, want });
    if (sugg.length) {
      await page.click(`[id="wa-${sugg[0]}"]`);
      await page.waitForSelector(`[id="wm-${sugg[0]}"]`);
      const u = data.updates.items.find(x => x.id === sugg[0]);
      check(where, '組み立てた案件にも、段階の線', (await page.locator(`[id="wm-${sugg[0]}"] ol.life > li`).count()) === u.stage.steps.length, undefined);
    }
    await done();
  }
}

/** アドレスの案件が、いまのデータに無いとき（checks/shared/nothere.cjs。案件のファイルは読めている） */
async function notHere(R) {
  for (const frame of FRAMES) {
    const { where, page, arrive, fromHome, once, sayOf, done } = await openNotHere(R, frame);
    await fromHome();
    const title = 'この案件は、いまのデータにありません。';
    const r = await arrive('watch/zz-もう無い案件', 'watch');
    check(where, 'ウォッチ：無い案件を指すと、いちばん上に1行（「読み込んでいます」とは言わない）', r.lines === 1 && r.line.startsWith(title) && (await page.locator('#v-watch #w-this, #v-watch [aria-busy="true"]').count()) === 0, r);
    check(where, 'ウォッチ：行き先はウォッチの一覧と政策の動き', JSON.stringify(r.ways) === JSON.stringify([['#watch', 'ウォッチの一覧へ'], ['#updates/list', '動きの一覧へ']]), r.ways);
    check(where, 'ウォッチ：アドレスは書きかえず、1回だけ読み上げる', r.hash === '#watch/zz-もう無い案件' && once(r.said, sayOf(title, 'ウォッチの一覧か、政策の動きから、いま動いている案件をさがせます。')), r);
    await done();
  }
}

/** 段階の線・候補の行・「その後は？」・段階の無い発表（checks/shared/stages.cjs）。実データのどの案件もウォッチして、データの読み方と比べる */
async function stages(R) {
  const { data, today, NOW_MS } = R;
  const { upById, staged, want, stageOf, going, goingC, goingW, BARE0, BARE, bare, bareC } = stageFacts(R);
  for (const frame of STAGE_FRAMES) {
    const s = await openStages(R, frame);
    if (!s) continue;
    const { where, useCase, closeDock, done } = s;
    let page = s.page;
    s.onPage(p => (page = p));
    // ウォッチに足す候補の行（まだ何もウォッチしていないとき）：進めている段階のある案件は、そのことば
    await page.goto(BASE + '#watch');
    await page.waitForSelector('section.view[data-view="watch"]');
    await closeDock();
    // 候補（動いている案件のはじめの6つ。startOrder）に並んでいなければ、その案件を写して候補のいちばん前に置いた、作った場合の文脈で見る。
    // 進めている段階のある案件がデータに無ければ、動いている案件を写し、次の段階に出来事を1つ足して作る
    {
      const onChip = cases.real(going && (await page.locator(`button[id="wa-${going.id}"]`).count()) ? going : null);
      const c = onChip ? null : cases.candidateMatter(data, going ? staged.find(x => x.id === going.id) : cases.goingMatter(data, today));
      const w = onChip || (c && { id: c.item.id, title: c.item.title, ...stageOf(c.item) });
      cases.ran(where, 'ウォッチに足す候補の行の、進めている段階', w, going ? `「${going.title}」が候補に並んでいない` : '実データに、着いた段階より先に出来事のある案件が無い', c && c.from);
      const back = c ? await useCase(c.files) : null;
      // 候補の行の左は、いまの段階のことばだけ（段階の点は無い）。まだ着いていない段階を、着いたようには言わない（「政府案を編成中」。「政府案」とは言わない）
      const word = (await page.locator(`#w-start li:has(button[id="wa-${w.id}"]) .k-when`).innerText().catch(() => '')).trim();
      check(where, `ウォッチに足す候補の行：「${w.title}」は、いまの段階のことば（${w.word}）`, w.toward != null && word === w.word, word);
      if (back) await back();
    }

    // 実データのどの案件もウォッチして、段階の線をデータの読み方と比べる
    await page.evaluate(([matters, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen })), [
      staged.map(m => ({ id: m.id, cur: m.cur, title: m.title })),
      new Date(NOW_MS).toISOString()
    ]);
    await page.reload();
    await page.waitForSelector('section.view[data-view="watch"]');
    await closeDock();
    await page.waitForFunction(n => document.querySelectorAll('#v-watch li.wm ol.life').length >= n, want.length, { timeout: 15000 }).catch(() => undefined);
    await fontsSettled(page);
    const t = await page.evaluate(want => {
      const out = { cards: 0, bad: [] };
      /** 読み上げだけの文（.sr）を除いた文字 */
      const textOf = el => {
        const c = el.cloneNode(true);
        for (const s of c.querySelectorAll('.sr')) s.remove();
        return c.textContent;
      };
      for (const w of want) {
        const a = document.getElementById('wm-' + w.id);
        if (!a) {
          out.bad.push(`${w.id}：行が無い`);
          continue;
        }
        out.cards++;
        const lis = [...a.querySelectorAll('ol.life > li')];
        if (lis.length !== w.n) {
          out.bad.push(`${w.id}：段階の数 ${lis.length}（${w.n}のはず）`);
          continue;
        }
        lis.forEach((li, i) => {
          const at = `${w.id} ${i + 1}段階め`;
          // いまの段階より前の段階は、記録（その段階に置いた出来事）があれば塗り（done）、無ければ記録なしの形（unrec）と「記録なし」のことば
          const done = li.classList.contains('done');
          const nr = li.classList.contains('unrec');
          const prior = i < w.reached || (w.toward != null && i === w.reached);
          if (done !== (prior && w.recorded[i])) out.bad.push(`${at}：着いた段階の塗り ${done}`);
          if (nr !== (prior && !w.recorded[i])) out.bad.push(`${at}：記録の無い段階の形 ${nr}`);
          if (nr !== ((li.querySelector(':scope > .tk-unrec') || {}).textContent === '記録なし')) out.bad.push(`${at}：記録の無い段階の「記録なし」`);
          if ((li.getAttribute('aria-current') === 'step') !== (i === w.at)) out.bad.push(`${at}：いまの段階の印`);
          const go = li.classList.contains('go');
          if (go !== (i === w.at && w.toward != null)) out.bad.push(`${at}：進めている段階の形 ${go}`);
          if (go) {
            // 進めている段階：点は半分の塗り、そこまでの線は点線（着いた段階の、塗りの点と実線とちがう）
            const dot = getComputedStyle(li, '::after').backgroundImage;
            // そこまでの線は、前の段階が描く（最後の段階から先には、線が無い）
            const line = li.previousElementSibling ? getComputedStyle(li.previousElementSibling, '::before').backgroundImage : 'repeating-linear-gradient';
            if (!/linear-gradient/.test(dot) || !/repeating-linear-gradient/.test(line)) out.bad.push(`${at}：進めている段階の点と線（${dot}／${line}）`);
            if (!/進めているところ/.test((li.querySelector(':scope > .sr') || {}).textContent || '')) out.bad.push(`${at}：読み上げで、進めているところと言わない`);
          }
          // 段階の名前の欄：いまの段階は、いまの段階のことば（分けて出すときは、段階そのものの名前で、ことばは .tk-w）。ほかの段階は、段階の名前
          const label = textOf(li.querySelector('.tk-l'));
          const sep = li.querySelector('.tk-w');
          const wantLabel = i === w.at && !w.apart ? w.word : w.steps[i];
          if (label !== wantLabel) out.bad.push(`${at}：段階の名前の欄「${label}」（「${wantLabel}」のはず）`);
          if (i === w.at && w.apart) {
            const plainB = li.querySelector('.tk-b:not(.tk-new)');
            const newB = li.querySelector('.tk-new');
            // いまの段階のことばは、進んだ日の下に分けて（区切りの線の下に）出し、「最新」の日はそのあと
            // （線を縦にならべた電話の幅では、日付のとなりに、8px 以上あけて）
            const tall = getComputedStyle(li.parentElement).display === 'block';
            const [rs, rp] = [sep, plainB].map(x => x && x.getBoundingClientRect());
            const below = !!sep && !!plainB && (tall ? rs.left >= rp.right + 8 || rs.top >= rp.bottom - 0.5 : rs.top >= rp.bottom - 0.5) && !!(plainB.compareDocumentPosition(sep) & Node.DOCUMENT_POSITION_FOLLOWING);
            const beforeNew = !newB || (!!sep && !!(sep.compareDocumentPosition(newB) & Node.DOCUMENT_POSITION_FOLLOWING));
            const rule = !sep ? '' : tall ? '横' : getComputedStyle(sep).borderTopStyle;
            if (!sep || textOf(sep) !== w.word || !below || !beforeNew || rule === 'none') out.bad.push(`${at}：いまの段階のことば「${sep ? textOf(sep) : 'なし'}」が、進んだ日の下に分けて出ていない（「${w.word}」のはず。下 ${below}・最新の前 ${beforeNew}・線 ${rule}）`);
            // 読み上げの前置き：動いている案件は「いまは」、審議が止まった案件は、止まったことを記録した出来事なので「この段階で」
            const lead = sep && sep.previousElementSibling && sep.previousElementSibling.matches('.sr') ? sep.previousElementSibling.textContent : null;
            const wantLead = w.stopped ? 'この段階で' : 'いまは';
            if (lead !== wantLead) out.bad.push(`${at}：分けて出すことばの読み上げの前置き「${lead}」（「${wantLead}」のはず）`);
          } else if (sep) out.bad.push(`${at}：分けて出すことばが、ここにある「${textOf(sep)}」`);
          // 段階の下の日付は、その段階に進んだ日だけ。読み上げの名前は、段階そのものの名前で言う。いちばん新しい動きの日は「最新」と書き添える
          const reached = [...li.querySelectorAll('.tk-b:not(.tk-new) time')].map(x => x.getAttribute('datetime'));
          const wantR = w.reachedOn[i] ? [w.reachedOn[i]] : [];
          if (reached.join() !== wantR.join()) out.bad.push(`${at}：着いた日 ${reached.join() || 'なし'}（${wantR.join() || 'なし'}のはず）`);
          for (const b of li.querySelectorAll('.tk-b:not(.tk-new)')) {
            // 名前は、見えている日付から始まり、そのうしろに、段階の名前と日付のことば
            const name = b.textContent.trim();
            if (b.hasAttribute('aria-label') || !/^\d/.test(name) || !name.includes(`、「${w.steps[i]}」の段階に進んだ日（`)) out.bad.push(`${at}：進んだ日の読み上げ「${name}」（「日付、「${w.steps[i]}」の段階に進んだ日（…」のはず）`);
          }
          const latest = [...li.querySelectorAll('.tk-new')].map(b => ({ d: b.querySelector('time').getAttribute('datetime'), lt: (b.querySelector('.tk-lt') || {}).textContent || '' }));
          const wantL = i === w.at && w.latest ? [w.latest] : [];
          if (latest.map(x => x.d).join() !== wantL.join() || latest.some(x => x.lt.trim() !== '最新')) out.bad.push(`${at}：最新の動きの日 ${JSON.stringify(latest)}（${wantL.join() || 'なし'}のはず）`);
        });
      }
      return out;
    }, want);
    check(where, `実データのどの案件も（${want.length}件）、ウォッチの一覧に段階の線つきで並ぶ`, t.cards === want.length, t.cards);
    check(
      where,
      '段階の線がデータの読み方とそろう：着いた段階は塗り、進めている段階は半分の塗りと点線、いまの段階のことば、段階の下は着いた日だけ、いちばん新しい動きには「最新」',
      t.bad.length === 0,
      t.bad.slice(0, 10)
    );
    // 衆議院から参議院へ進んだ法案（実データ：いまの段階のことばが「参議院で…」で、立っている段階の出来事に、衆議院での議決のあと参議院のことがあるもの）。
    // 「参議院で審議中」の上に、国会審議に進んだ日（衆議院への提出の日）を置かない：進んだ日の上は「国会審議」、ことばは進んだ日の下に分け、最新の日はそのあと
    const isMoved = (w, m) => {
      if (!w.apart || !/^参議院/.test(w.word)) return false;
      const evs = m.events.filter(e => e.at === w.at);
      const shu = evs.findIndex(e => /^衆議院で/.test(e.text));
      return shu >= 0 && evs.slice(shu + 1).some(e => /参議院/.test(e.text));
    };
    // データに無ければ、衆議院で議決した審議中の法案を写し、参議院の委員会への付託を1つ足して作り、それだけをウォッチした、作った場合の文脈で見る
    const movedReal = cases.real(want.find(w => isMoved(w, staged.find(x => x.id === w.id))));
    const movedC = movedReal ? null : cases.houseToCouncillors(data, today, (m, u) => {
      if (u) upById.set(u.id, u);
      return isMoved(stageOf(m), m);
    });
    const moved = movedReal || (movedC && { id: movedC.item.id, title: movedC.item.title, ...stageOf(movedC.item) });
    if (moved) cases.ran(where, '衆議院から参議院へ進んだ法案の段階の線', moved, '実データに、衆議院での議決のあと参議院の出来事がある、審議中の法案が無い', movedC && movedC.from);
    else check(where, '衆議院から参議院へ進んだ法案の段階の線（作った場合）：データから、作るもとの法案が見つかる', false, '衆議院で議決し、いまの段階のことばが「参議院…」の、審議中の法案が無い');
    const movedBack = movedC ? await useCase(movedC.files, [movedC.item]) : null;
    if (moved) {
      const g = await page.locator(`li[id="wm-${moved.id}"] ol.life > li`).nth(moved.at).evaluate(li => {
        const textOf = el => {
          if (!el) return null;
          const c = el.cloneNode(true);
          for (const s of c.querySelectorAll('.sr')) s.remove();
          return c.textContent;
        };
        const b = li.querySelector('.tk-b:not(.tk-new)');
        const w = li.querySelector('.tk-w');
        const n = li.querySelector('.tk-new time');
        return {
          label: textOf(li.querySelector('.tk-l')),
          date: b && b.querySelector('time').getAttribute('datetime'),
          name: b && b.textContent.trim(),
          word: textOf(w),
          // 縦にならべた線（電話の幅）では、日付のとなりに、8px 以上あけて
          below: !!(b && w) && (w.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 0.5 || (getComputedStyle(li.parentElement).display === 'block' && w.getBoundingClientRect().left >= b.getBoundingClientRect().right + 8)),
          latest: n && n.getAttribute('datetime')
        };
      });
      check(
        where,
        `衆議院から参議院へ進んだ法案（${moved.title}）：「${moved.word}」の上に提出の日を置かず、「${moved.step}」と、その段階に進んだ日の下に分けて出す。最新の動きの日はそのあと`,
        g.label === moved.step && g.date === moved.reachedOn[moved.at] && /^\d/.test(g.name || '') && g.name.includes(`、「${moved.step}」の段階に進んだ日（`) && g.word === moved.word && g.below && g.latest === moved.latest,
        { id: moved.id, ...g }
      );
    }
    if (movedBack) await movedBack();
    // 「その後は？」は、開いた中身のはじめ。どの案件でも同じ所（どの行も開いて測り、また閉じる）
    const asks = await askPlaces(page);
    check(where, '「その後は？」は、どの案件でも、開いた中身のはじめの同じ所', asks.length >= want.length && asks.every(x => x.seen && Math.abs(x.left - asks[0].left) <= 0.5 && Math.abs(x.top - asks[0].top) <= 0.5), asks.filter(x => !x.seen || Math.abs(x.left - asks[0].left) > 0.5 || Math.abs(x.top - asks[0].top) > 0.5).slice(0, 5));

    ranOnce(where, '進めている段階の案件の段階の線・かんたん応答・さがすの行・政策の動きの行', goingW, '実データに、着いた段階より先に出来事のある案件が無い', goingC && goingC.from);
    if (!goingW) check(where, '進めている段階の案件（作った場合）：データから、作るもとの案件と動きが見つかる', false, undefined);
    const goingBack = goingC ? await useCase(goingC.files, [goingC.item]) : null;
    if (goingW) {
      const going = goingW;
      // 進めている段階の案件：その段階の下に着いた日は無く、「最新」の日だけ。かんたん応答の答えも同じことば
      const card = `li[id="wm-${going.id}"]`;
      const g = await page.locator(`${card} ol.life > li`).nth(going.at).evaluate(li => ({ cls: li.className, plain: li.querySelectorAll('.tk-b:not(.tk-new)').length, latest: li.querySelectorAll('.tk-new').length }));
      check(where, `「${going.title}」：「${going.word}」の段階は進めているところの形で、その下に着いた日の日付を出さない`, g.cls === 'now go' && g.plain === 0, g);
      const before = await page.locator('.dock .msg.ai').count();
      await page.locator(`${card} .k-act button[aria-expanded="false"]`).click();
      await page.locator(`[id="wlog-${going.id}"] button:has-text("その後は")`).click();
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
      await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
      const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
      check(where, `かんたん応答：「${going.title}」のその後は、段階の線と同じことば（いま「${going.word}」の段階）`, ans.includes(`いま「${going.word}」の段階です。`), ans.split('\n')[0]);
      await closeDock();
    }
    if (goingBack) await goingBack();

    // 段階の無い発表：ウォッチの画面に段階の線も「次の節目」も出さず、発表であることと、その日の1行。政策の動きの行にも段階の印を出さない
    ranOnce(where, '段階の無い発表のウォッチの画面', bare, `${BARE0} が無いか、段階がある`, bareC && bareC.from);
    const bareBack = bareC ? await useCase(bareC.files) : null;
    if (bare && !bare.stage) {
      await page.goto(BASE + '#watch/' + encodeURIComponent(BARE));
      await page.waitForSelector(`li[id="wa-${BARE}"]`, { timeout: 15000 });
      await closeDock();
      const card = `li[id="wa-${BARE}"]`;
      // まだウォッチしていない案件の中身は、はじめから開いている
      const ymd = bare.date;
      const b = {
        track: await page.locator(`${card} ol.life`).count(),
        ann: (await page.locator(`${card} .k-name .k-sub`).allInnerTexts()).join(''),
        next: await page.locator(`${card} .k-dl dt:text-is("次の節目")`).count(),
        all: await page.locator(card).innerText()
      };
      const day = forms.dayText(ymd, today);
      check(
        where,
        `段階の無い発表（#watch/${BARE}）：段階の線も「次の節目」も出さず、発表であることとその日の1行`,
        b.track === 0 && b.next === 0 && b.ann.includes(`${day}`) && b.ann.includes('の発表です。段階の情報はありません。') && !/最後の段階|次の段階/.test(b.all),
        { ...b, all: b.all.slice(0, 200) }
      );
    } else check(where, '段階の無い発表のウォッチの画面（作った場合）：データから、作るもとの発表が見つかる', false, BARE);
    if (bareBack) await bareBack();
    await done();
  }
}

/*
 * 審議が止まった法案（否決・審議未了・本院議了・参議院議了・議決不要など）・議員が提出した法案・進んだ日の読み上げの全文（320px・1440px、ライト・ダーク）。
 * 止まった法案は、どの案件も動いている扱いにしない（次の節目の欄の代わりに「審議の状況」の欄で記録だけを形で出し、要約の文はくり返さない・
 * 次の段階の名前も次の節目の印も出さない・未定の点が無ければ「まだ決まっていないこと」の欄も出さない・段階のことばは止まったことを
 * 記録した出来事で、その先を進めているところとしても、これから進む道としても描かない（止まった段階より先の段階は .stp：前の段階とつなぐ線が無く、
 * 点は着いていない段階よりうすい輪（点線にしない）、線の下に「審議が止まり、この先の段階には進んでいません。」を1回だけ）・ウォッチに足す候補にも、ホームの「次は…」にも出さない）。
 * 候補に出さないことを確かめるため、この確かめの中だけ、止まった法案にだけ top を付けた案件のファイルを渡す（前の決まりでは、それが候補の1件めになる）。
 * 見る案件は、決まった番号ではなく、そのときのデータから決まりで選ぶ（止まった法案は止まった印 stop のあるものを先に。議員の法案は動いているものを先に。
 * 進んだ日の読み上げは、進んだ日のいちばん多い案件）。320px・ライトでは、止まったことを記録したどの法案も「審議の状況」の欄を見て、
 * 止まった印の無い前のファイル（stop を抜いて渡す）でも、出来事の文の中のことばで止まった法案として出すことを見る
 */
async function stopped(R) {
  const { data, today } = R;
  const { staged, want, recordedStops, stopped, sw } = stageFacts(R);
  /** 採決まで行かなかった法案（「未了」）の、ことばの意味 */
  const LAPSED = '国会が閉じるまでに、話し合いが終わりませんでした';
  const ymdOf = d => /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
  /** 記録の日付（「11月6日（金）」。きょうと年がちがえば年も。月までの日付は「6月」「2025年6月」：docs/dates.md） */
  const recordDay = d => {
    const p = ymdOf(d);
    const mo = /^(\d{4})-(\d{2})$/.exec(d || '');
    if (!p) return mo ? `${mo[1] === today.slice(0, 4) ? '' : `${mo[1]}年`}${Number(mo[2])}月` : d;
    return forms.dayText(d, today);
  };
  /** 段階の線の日付の読み上げ（「6月3日（水）」。きょうと年がちがえば年も）。文の中の日付と同じ形 */
  const eventDay = recordDay;
  /** 止まった印を抜いても、いちばん新しい出来事の文の中のことばで止まった法案と読める法案（印の無い前のファイルの見え方を見る） */
  const unmarked = recordedStops.find(m => stopOf({ ...m, stop: undefined }));
  const members = staged.filter(m => /^gian:(shu|san)-/.test(m.id));
  const member = members.find(m => !stopOf(m)) || members[0];
  /** 段階の付いた動きのうち、議員が提出した法案のもの（集めたままのものも、人が中身を書いたものも。収集システムの決まり：段階の並びも議員の並び） */
  const memberUps = data.updates.items.filter(u => /議員提出の法案/.test(u.ministry || '') && u.stage && Array.isArray(u.stage.steps));
  /** 進んだ日の読み上げを見る案件：進んだ日のいちばん多い案件（同じなら id の順） */
  const reachCount = w => w.reachedOn.filter(Boolean).length;
  const rw = want.filter(w => reachCount(w) > 0).sort((a, b) => reachCount(b) - reachCount(a) || (a.id < b.id ? -1 : 1))[0] || null;
  for (const [width, scheme] of STOP_FRAMES) {
    const where = `止まった法案・議員の法案/${width}/${scheme}`;
    console.log(`\n== ${where} ==`);
    if (!stopped)
      skip(where, '審議が止まった法案の、審議の状況の欄・段階のことば・候補・ホームの「次は…」', '実データ（matters.json）に、否決・審議未了・本院議了・参議院議了・議決不要などで止まったことを記録した法案が無い');
    if (!members.length) skip(where, '議員が提出した法案の段階の線', '実データ（matters.json）に、衆法・参法の案件が無い');
    if (!memberUps.length) skip(where, '議員が提出した法案の動きの段階の並び', '実データ（updates/latest.json）に、段階の付いた、議員が提出した法案の動きが無い');
    if (!rw) skip(where, '進んだ日の読み上げの全文', '実データ（matters.json）に、進んだ日の記録のある案件が無い');
    if (!stopped && !members.length && !memberUps.length && !rw) continue;
    const { page, file, closeDock, wide, openPreview, done } = await openStopped(R, where, [width, scheme]);

    if (stopped) {
      const s = stopOf(stopped);
      const e = stopped.events[s.idx];
      /** 要約の文と同じ形の、止まった記録の文（lib/watch.ts の stoppedNote。「12月14日に参議院で否決されました。いまの状況は「成立せず」です」）。行では、くり返さない */
      const noteOf = (m, st) => {
        const ev = st.idx != null ? m.events[st.idx] : null;
        const told = ev && ev.text !== st.label ? `${recordDay(ev.date)}に${saidDone(ev.text)}` : /未了/.test(st.label) ? LAPSED : null;
        return `${told ? `${told}。` : ''}いまの状況は「${plainWord(st.label)}」です`;
      };
      /**
       * 「審議の状況」の欄（lib/watch.ts の stoppedState）：止まったことを記録した日（time）、いまの状況（b。止まった印 stop があれば、そのことば。国会だけのことばは、ふだんのことばで）、
       * 次の行に、その出来事の文と、先の段階の記録が無いこと
       */
      const stateOf = (m, st) => {
        const ev = st.idx != null ? m.events[st.idx] : null;
        const small = `${ev && ev.text !== st.label ? `${plainSaid(ev.text)}。` : /未了/.test(st.label) ? `${LAPSED}。` : ''}この先の段階の記録はありません。`;
        const b = plainWord(st.label);
        return { date: ev ? ev.date : null, day: ev ? recordDay(ev.date) : null, b, small, text: `${ev ? `${recordDay(ev.date)}　` : ''}${b}${small}` };
      };
      /** 開いた中身の「審議の状況」の欄の中身と、欄の見出し */
      const stateIn = c =>
        page.locator(c).evaluate(a => {
          const subs = [...a.querySelectorAll('.k-dl dt')].map(x => x.textContent);
          const dt = [...a.querySelectorAll('.k-dl dt')].find(x => x.textContent === '審議の状況' || x.textContent === '次の節目');
          const nx = dt ? dt.nextElementSibling : null;
          const time = nx && nx.querySelector('time');
          return {
            head: dt ? dt.textContent : null,
            text: nx ? nx.textContent : null,
            date: time ? time.getAttribute('datetime') : null,
            b: nx ? [...nx.querySelectorAll('b')].map(x => x.textContent) : [],
            // 日と状況の次の行（改行のあと）
            small: nx && nx.querySelector('br') ? [nx.querySelector('br').nextSibling.textContent] : [],
            subs
          };
        });
      const sameState = (got, want) =>
        !!got.text && got.text === want.text && got.head === '審議の状況' && !got.subs.includes('次の節目') && got.date === want.date && JSON.stringify(got.b) === JSON.stringify([want.b]) && JSON.stringify(got.small) === JSON.stringify([want.small]);
      const note = noteOf(stopped, s);
      const want = stateOf(stopped, s);
      const card = await openPreview(stopped.id);
      const g = await page.locator(card).evaluate((a, at) => {
        const textOf = el => {
          if (!el) return null;
          const c = el.cloneNode(true);
          for (const x of c.querySelectorAll('.sr')) x.remove();
          return c.textContent;
        };
        const ddOf = t => ([...a.querySelectorAll('.k-dl dt')].find(x => x.textContent.startsWith(t)) || {}).nextElementSibling;
        const nx = ddOf('審議の状況') || ddOf('次の節目');
        const lis = [...a.querySelectorAll('ol.life > li')];
        const li = lis[at];
        const w = li && li.querySelector('.tk-w');
        const lead = w && w.previousElementSibling && w.previousElementSibling.matches('.sr') ? w.previousElementSibling.textContent : null;
        const sum = ddOf('内容');
        return {
          next: nx ? nx.textContent : null,
          sum: sum ? sum.textContent : null,
          cur: lis.findIndex(x => x.getAttribute('aria-current') === 'step'),
          cls: lis.map(x => x.className),
          label: li ? textOf(li.querySelector('.tk-l')) : null,
          word: textOf(w),
          lead,
          spoken: li ? li.textContent : '',
          marks: a.querySelectorAll('.tk-x').length,
          // 止まった段階より先の段階：前の段階とつなぐ線（前の段階の ::before が描く）と、その段階から先への線と、点（::after）の形、読み上げの一言
          after: lis.slice(at + 1).map(x => ({
            line: getComputedStyle(x.previousElementSibling, '::before').display,
            on: getComputedStyle(x, '::before').display,
            ring: getComputedStyle(x, '::after').borderTopStyle,
            sr: [...x.querySelectorAll('.sr')].map(y => y.textContent).join('')
          })),
          // 着いていない段階の、ふつうの輪の形（同じ行の段階の輪を、class を外して測る。止まった段階より先の段階の輪は、形と太さがこれと同じで、色がうすい）
          plain: (() => {
            const li = lis[at + 1];
            if (!li) return null;
            const was = li.className;
            li.className = '';
            const cs = getComputedStyle(li, '::after');
            const ring = [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor].join(' ');
            li.className = was;
            return ring;
          })(),
          rings: lis.slice(at + 1).map(x => {
            const cs = getComputedStyle(x, '::after');
            return [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor].join(' ');
          }),
          said: [...a.querySelectorAll('.life-stop')].map(x => (x.previousElementSibling === a.querySelector('ol.life') ? x.innerText.replace(/\s+/g, '') : '線の下ではない')),
          told: a.textContent.split('審議が止まり').length - 1,
          all: a.innerText
        };
      }, sw.at);
      const st0 = await stateIn(card);
      const later = stopped.steps.slice(sw.at + 1);
      check(
        where,
        `止まった法案（#watch/${stopped.id}）：次の節目の欄の代わりに「審議の状況」の欄で、記録だけを形で出す（${want.day || ''}・${want.b}・「${want.small}」）。次の段階の名前も「次の段階」も言わない`,
        // 「成立せず」は、先の段階（成立）の名前を言ったのではない
        sameState(st0, want) && !later.some(x => g.next.replace(want.b, '').includes(x)) && !/次の段階/.test(g.all) && !/次は/.test(g.next),
        { want, got: st0, stop: stopped.stop }
      );
      check(
        where,
        '止まった法案：要約（内容の欄）が言う止まった記録の文を、「審議の状況」の欄でくり返さない。未定の点が無ければ「まだ決まっていないこと」の欄も出さない',
        !!g.next && !g.next.includes(note) && !(g.sum || '').includes(g.next) && (st0.subs.includes('まだ決まっていないこと') === !!(stopped.open && stopped.open.length)),
        { note, next: g.next, sum: g.sum, subs: st0.subs, open: stopped.open }
      );
      check(
        where,
        `止まった法案：止まった段階より先の段階（${later.join('・') || 'なし'}）は、これから進む道としては描かない（.stp：前の段階とつなぐ線が無く、点は着いていない段階よりうすい輪で点線にしない）。線の下の1文「審議が止まり、この先の段階には進んでいません。」は、見える所に1回だけ`,
        later.length === 0 ||
          (g.after.length === later.length &&
            g.cls.slice(sw.at + 1).every(c => /\bstp\b/.test(c)) &&
            g.after.every(x => x.line === 'none' && x.on === 'none' && x.ring === 'solid' && !x.sr) &&
            g.rings.every(r => r !== g.plain && r.split(' ').slice(0, 2).join() === g.plain.split(' ').slice(0, 2).join()) &&
            g.said.join() === '審議が止まり、この先の段階には進んでいません。' &&
            g.told === 1),
        { cls: g.cls, after: g.after, rings: g.rings, plain: g.plain, said: g.said, told: g.told }
      );
      check(
        where,
        `止まった法案：段階のことばは止まったことを記録した出来事（「${sw.word}」）で、読み上げは「この段階で${sw.word}」`,
        sw.stopped && sw.toward == null && g.cur === sw.at && g.label === sw.step && g.word === sw.word && g.word === (e ? plainWord(e.text) : null) && g.lead === 'この段階で' && g.spoken.includes(`この段階で${sw.word}`),
        { want: { at: sw.at, step: sw.step, word: sw.word }, label: g.label, word: g.word, lead: g.lead, spoken: g.spoken }
      );
      check(
        where,
        '止まった法案：その先の段階を進めているところとしては描かず（.go も塗りも無い）、次の節目の印（.tk-x）も付けない',
        g.marks === 0 && g.cls.every((c, i) => !/\bgo\b/.test(c) && (i <= sw.at || !/\bdone\b/.test(c))),
        { cls: g.cls, marks: g.marks }
      );
      const w1 = await wide();
      check(where, '止まった法案の行：横にはみ出さない', w1.doc <= w1.win, w1);

      if (width === 320 && scheme === 'light') {
        // 止まったことを記録した、どの法案も（参議院議了・議決不要を含む）：「審議の状況」の欄は記録のとおり（止まった日・いまの状況・その出来事）。国会だけのことばは、ふだんのことばで
        const notes = [];
        for (const x of recordedStops) {
          const c = await openPreview(x.id);
          const want = stateOf(x, stopOf(x));
          const got = await stateIn(c);
          notes.push({ id: x.id, stop: x.stop, got: got.text, want: want.text, ok: sameState(got, want) });
        }
        const off = notes.filter(n => !n.ok || /(?:廃案|撤回)されました/.test(n.got || '') || DIET_WORDS.test(n.got || ''));
        check(where, `止まったことを記録したどの法案（${notes.length}件）も、「審議の状況」の欄は記録のとおりで、国会だけのことば（「未了」「参議院議了」）は無い`, notes.length > 0 && off.length === 0, off.length ? off : notes.map(n => n.got));
        // 止まった印の無い前のファイル：いちばん新しい出来事の文の中のことばで、止まった法案として出す
        if (!unmarked) skip(where, '止まった印の無い前のファイルの、止まった法案の審議の状況の欄', '実データに、いちばん新しい出来事の文で止まったと読める法案が無い');
        else {
          const plain = stopOf({ ...unmarked, stop: undefined });
          file.dropStop = true;
          await page.goto(BASE + '#watch/' + encodeURIComponent(unmarked.id));
          await page.reload();
          await page.waitForSelector(`li[id="wa-${unmarked.id}"] ol.life`, { timeout: 15000 });
          await closeDock();
          const got = await stateIn(`li[id="wa-${unmarked.id}"]`);
          const marks = await page.locator(`li[id="wa-${unmarked.id}"] .tk-x`).count();
          const stp = await page.locator(`li[id="wa-${unmarked.id}"] ol.life > li.stp`).count();
          const want = stateOf(unmarked, plain);
          check(
            where,
            `止まった印の無い前のファイルでも（#watch/${unmarked.id}）、出来事の文の中のことば（「${plain.label}」）で、止まった法案として記録だけを出す（先の段階も止まった形）`,
            sameState(got, want) && marks === 0 && stp === unmarked.steps.length - 1 - unmarked.cur,
            { got, want, marks, stp }
          );
          file.dropStop = false;
          await page.reload();
        }
      }

      // ウォッチに足す候補：止まった法案にだけ top を付けても、候補には並べない（ほかの動いている案件が並ぶ）
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      await page.waitForSelector('#w-start button[id^="wa-"]', { timeout: 15000 }).catch(() => undefined);
      const chips = await page.locator('button[id^="wa-"]').evaluateAll(bs => bs.map(b => b.id.slice(3)));
      check(where, `止まった法案は、top が付いていても、ウォッチに足す候補に並ばない`, chips.length > 0 && !chips.includes(stopped.id), chips);
    }

    if (members.length) {
      // 議員が提出した法案（衆法・参法）：閣議決定を経ない。段階の並びに「閣議決定」が無く、はじめの段階は「国会審議」
      const plain = members.filter(m => m.steps[0] !== '国会審議' || m.steps.includes('閣議決定')).map(m => m.id);
      check(where, `議員が提出した法案（${members.length}件）の段階の並びは、どれも「国会審議」から始まり、「閣議決定」が無い`, plain.length === 0, plain.slice(0, 5));
      const card = await openPreview(member.id);
      const t = await page.locator(card).evaluate(a => {
        const lis = [...a.querySelectorAll('ol.life > li')];
        return {
          n: lis.length,
          track: lis.map(li => li.textContent).join('｜'),
          first: (lis[0] && lis[0].querySelector('.tk-b:not(.tk-new)') && lis[0].querySelector('.tk-b:not(.tk-new)').textContent.trim()) || null,
          stp: a.querySelectorAll('ol.life > li.stp').length,
          // 2つめから先の段階の、前の段階とつなぐ線（前の段階が描く）
          lines: lis.slice(1).map(li => getComputedStyle(li.previousElementSibling, '::before').display)
        };
      });
      check(
        where,
        `議員が提出した法案（#watch/${member.id}）：段階の線に「閣議決定」が無く、はじめの段階は「国会審議」（進んだ日の読み上げ）`,
        t.n === member.steps.length && !t.track.includes('閣議決定') && /^\d[^、]*、「国会審議」の段階に進んだ日（/.test(t.first || ''),
        t
      );
      // 動いている法案は、先の段階も、これまでどおり線でつなぐ（止まった形 .stp は、止まった法案だけ）
      if (!stopOf(member)) check(where, `動いている議員の法案（#watch/${member.id}）：先の段階も線でつなぎ、止まった形（.stp）は使わない`, t.stp === 0 && t.lines.every(d => d !== 'none'), { stp: t.stp, lines: t.lines });
      const w2 = await wide();
      check(where, '議員が提出した法案の行：横にはみ出さない', w2.doc <= w2.win, w2);
    }

    if (memberUps.length) {
      // 議員が提出した法案の動き（政策の動きの行・関連する動きの行の段階の印）も、議員の段階の並び（「閣議決定」が無く、はじめは「国会審議」）
      const cabinet = memberUps.filter(u => u.stage.steps[0] !== '国会審議' || u.stage.steps.includes('閣議決定')).map(u => `${u.id}：${u.stage.steps.join('→')}`);
      check(where, `議員が提出した法案の動き（${memberUps.length}件）の段階の並びも、どれも「国会審議」から始まり、「閣議決定」が無い`, cabinet.length === 0, cabinet.slice(0, 5));
    }

    if (rw) {
      // 進んだ日の読み上げの全文：見えている日付のうしろに「、「国会に提出」の段階に進んだ日（6月3日（水））の内容を見る：〈案件の題〉」
      const card = await openPreview(rw.id);
      const names = await page.locator(`${card} ol.life .tk-b:not(.tk-new)`).evaluateAll(bs => bs.map(b => b.textContent.trim().replace(b.querySelector('time').textContent, '').replace((b.querySelector('.w-new') || {}).textContent || '', '')));
      const wantNames = rw.reachedOn.map((d, i) => (d ? `、「${rw.steps[i]}」の段階に進んだ日（${eventDay(d)}）の内容を見る：${namer(data)(data.matters.items.find(m => m.id === rw.id))}` : null)).filter(Boolean);
      check(where, `進んだ日の読み上げの全文（#watch/${rw.id}）：「「段階の名前」の段階に進んだ日（日付）の内容を見る：案件の題」`, wantNames.length > 0 && JSON.stringify(names) === JSON.stringify(wantNames), { names, wantNames });
    }
    await done();
  }
}

/** 案件のファイルがおくれて届く・答えないとき（checks/shared/late.cjs） */
async function late(R) {
  const { browser, data, NOW_MS, F } = R;
  const lateMatter = lateMatterOf(data);
if (lateMatter) {
  const where = 'データが届かない';
  const card = `[id="wm-${lateMatter.id}"]`;
  // 3秒おくれて届く案件のファイル
  for (const scheme of SCHEMES) {
    // 届く前と後で入力欄の位置をくらべる。初めて開いた人には、どちらのときも書体はまだ無いので、書体を空で答えてそろえる
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, faces: 'fallback' });
    await context.addInitScript(w => {
      if (!sessionStorage.getItem('yk-seeded')) {
        localStorage.setItem('yukue.watch', w);
        sessionStorage.setItem('yk-seeded', '1');
      }
    }, lateWatch(lateMatter));
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.includes('/data/matters.json')) await new Promise(r => setTimeout(r, 3000));
      return route.continue().catch(() => undefined);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    const t0 = Date.now();
    await page.goto(BASE + '#watch');
    await page.waitForSelector('section.view[data-view="watch"]');
    const shownMs = Date.now() - t0;
    const waitText = await page.locator(card).innerText();
    check(where, `案件のファイルが3秒おくれても、画面はそれを待たずに出る（${scheme}）`, shownMs < 2900 && (await page.locator(`${card}[aria-busy="true"]`).count()) === 1, shownMs);
    check(
      where,
      `届くまでは、追っている案件を「見当たりません」と言わず、ウォッチもやめさせない（${scheme}）`,
      waitText.includes('この案件の中身を読み込んでいます…') && !waitText.includes('見当たりません') && (await page.locator(`${card} [data-drop]`).count()) === 0,
      waitText
    );
    const digest = await page.locator('#v-watch .k-band').innerText();
    check(where, `届くまでは「動きはありません」とも言わず、「確認ずみにする」も出さない（${scheme}）`, digest.includes('前回からの動きを、数えています。') && digest.includes('法案と予算の案件を読み込んでいます…') && !digest.includes('ありません') && (await page.locator('#v-watch button:has-text("確認ずみにする")').count()) === 0, digest);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-matters-waiting-390-${scheme}.png`) });
    // 届く前に、待ち受けの欄に打って、そこにフォーカスを置いておく
    const inp = page.locator('#standInput');
    await inp.scrollIntoViewIfNeeded();
    await inp.fill('GXの補助金');
    const top0 = await inp.evaluate(el => el.getBoundingClientRect().top);
    await page.waitForFunction(sel => !document.querySelector(sel + '[aria-busy]'), card, { timeout: 10000 }).catch(() => undefined);
    const after = await page.locator(card).innerText();
    const top1 = await inp.evaluate(el => el.getBoundingClientRect().top);
    check(where, `届いたら、その案件の行に入れかわる（段階の線つき）（${scheme}）`, (await page.locator(`${card} ol.life > li`).count()) === lateMatter.steps.length && !after.includes('見当たりません'), after.slice(0, 120));
    check(
      where,
      `届いても、打った文字・フォーカス・見ている所はそのまま（${scheme}）`,
      (await inp.inputValue()) === 'GXの補助金' && (await inp.evaluate(el => el === document.activeElement)) && Math.abs(top1 - top0) <= 2,
      { value: await inp.inputValue(), top0, top1 }
    );
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch') || 'null'));
    check(where, `届いても、ウォッチの中身（保存したもの）は変えない（${scheme}）`, !!saved && saved.matters.map(m => m.id).join() === lateMatter.id, saved);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-matters-landed-390-${scheme}.png`) });
    check(where, `コンソールにエラーや警告がない（${scheme}）`, errors.length === 0, errors.slice(0, 5));
    await F.fallbackProof(page, `${where}（${scheme}）`);
    await context.close();
  }

  // アドレスが、まだ届いていない案件を指している（#watch/案件）。何もしていなければ、届いたときに、その案件を見せる
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.includes('/data/matters.json')) await new Promise(r => setTimeout(r, 3000));
      return route.continue().catch(() => undefined);
    });
    const page = await context.newPage();
    await page.goto(BASE + '#watch/' + encodeURIComponent(lateMatter.id));
    await page.waitForSelector('section.view[data-view="watch"]');
    const box = await page.locator('#w-this [aria-busy="true"]').innerText();
    check(where, '指している案件が届くまでは「この案件を読み込んでいます」', box.includes('この案件を読み込んでいます…') && !box.includes('見当たりません'), box);
    await page.waitForSelector(`[id="wa-${lateMatter.id}"]`, { timeout: 10000 }).catch(() => undefined);
    const inView = await page
      .locator(`[id="wa-${lateMatter.id}"]`)
      .evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top < innerHeight && r.bottom > 0;
      })
      .catch(() => false);
    check(where, '届いたら、その案件の中身を出して見せる', inView && (await page.locator('#v-watch [aria-busy="true"]').count()) === 0, undefined);
    await context.close();
  }

  // 答えないままの案件のファイル：時間を区切って「読み込めませんでした」にし、そのファイルだけを読み直せる
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(w => {
      if (!sessionStorage.getItem('yk-seeded')) {
        localStorage.setItem('yukue.watch', w);
        sessionStorage.setItem('yk-seeded', '1');
      }
    }, lateWatch(lateMatter));
    let silent = true;
    const hung = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (silent && url.includes('/data/matters.json')) {
        hung.push(route);
        return undefined;
      }
      return route.continue();
    });
    const page = await context.newPage();
    await page.clock.install({ time: NOW_MS });
    await page.goto(BASE + '#watch');
    await page.clock.fastForward('00:02');
    await page.waitForSelector(`${card}[aria-busy="true"]`, { timeout: 5000 }).catch(() => undefined);
    check(where, '答えないあいだも画面は出て、案件は「読み込んでいます」', (await page.locator(card).innerText()).includes('この案件の中身を読み込んでいます…'), await page.locator('#v-watch').innerText().catch(() => ''));
    await page.clock.fastForward('00:16');
    await page.waitForFunction(sel => /読み込めませんでした/.test((document.querySelector(sel) || {}).textContent || ''), card, { timeout: 5000 }).catch(() => undefined);
    const failed = await page.locator(card).innerText();
    const note = page.locator('#w-digest .file-note');
    check(
      where,
      '答えないままなら、時間を区切って「読み込めませんでした」と書き、読み直せる（「見当たりません」とは言わない）',
      failed.includes('この案件の中身を読み込めませんでした。') && !failed.includes('見当たりません') && (await note.getAttribute('data-state')) === 'failed' && (await page.locator(`${card} button:has-text("もう一度読み込む")`).count()) === 1,
      failed
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'late-matters-failed-1440-light.png') });
    silent = false;
    for (const r of hung) await r.abort().catch(() => undefined);
    await page.locator(`${card} button:has-text("もう一度読み込む")`).click();
    await page.waitForSelector(`${card} ol.life`, { timeout: 8000 }).catch(() => undefined);
    check(where, '「もう一度読み込む」で、その案件の行が入り、フォーカスはその行に残る', (await page.locator(`${card} ol.life`).count()) === 1 && (await page.evaluate(id => (document.activeElement || {}).id === id, `wm-${lateMatter.id}`)), await page.evaluate(() => (document.activeElement || {}).id));
    await context.close();
  }
} else skip('データが届かない', '案件のファイルがおくれて届くとき', 'データに、手で書いた案件（m:）が無い');
}

// ウォッチの待ち受け：受付中の補助金（待ち受けに合うものの一部）が届くまで・読めないあいだは、節の頭にそのファイルの1行（読めなければ読み直せる）。
// 合うものの数は言い切らず（「22+件」、さがすと同じ）、ほかのデータに合うものが無い条件も「まだ出ていません」とは言わない
async function lateStand(R) {
  const { browser, data, today } = R;
  const where = 'データが届かない';
  // ひらがな・かたかなと全角・半角をそろえる（lib/text.ts の foldText と同じ向き）
  const fold = s => String(s).normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const others = [...data.programs.map(p => p.name || ''), ...data.updates.items.map(u => u.title || '')].map(fold);
  // 受付中の補助金の題にだけあることば（制度・政策の動きの題には無い）。この条件に合うものは、受付中の補助金にしかない
  const wordOf = gs =>
    gs
      .map(g => String(g.title).replace(/^[「『]/, '').slice(0, 10))
      .find(w => w.length >= 6 && !others.some(t => t.includes(fold(w))));
  // そういうことばが無いデータでは、実際の補助金を写して受付中にしたもの（cases.cjs の openGrant。題は「確かめ用：」で始まるので、
  // 題のはじめの10字は、制度・政策の動きの題には無い）を、どの文脈でも、Jグランツのファイルに足して答える
  const onlyReal = cases.real(wordOf(listedGrants(data, today)));
  const onlyC = onlyReal ? null : cases.openGrant(data, today);
  const only = onlyReal || wordOf([onlyC.item]);
  cases.ran(where, '受付中の補助金にだけ合う待ち受け', onlyC ? onlyC.item : { id: only }, '受付中の補助金の題にだけあることばが、データに無い', onlyC && onlyC.from);
  const cond = (id, q, words) => ({ id, q, kind: ['補助金・助成金'], words, aud: [], theme: [], area: [] });
  check(where, '受付中の補助金にだけ合う待ち受け：そのことばがある（データに無ければ作る）', !!only, onlyC && onlyC.item.title);
  {
    const conds = [cond('yk-all', '補助金・助成金', []), ...(only ? [cond('yk-only', only, [only])] : [])];
    const watch = JSON.stringify({ matters: [], conds, deadlines: [], follow: [], seen: '2026-01-01T00:00:00.000Z' });
    for (const mode of ['waiting', 'failed']) {
      for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
        const label = `${mode === 'waiting' ? '届くまで' : '読めないとき'}・${size.width}px`;
        const context = await browser.newContext({ viewport: size, colorScheme: size.width === 390 ? 'light' : 'dark' });
        await context.addInitScript(w => {
          if (!sessionStorage.getItem('yk-seeded')) {
            localStorage.setItem('yukue.watch', w);
            sessionStorage.setItem('yk-seeded', '1');
          }
        }, watch);
        let release;
        const gate = new Promise(r => (release = r));
        let fail = mode === 'failed';
        await context.route('**/*', async route => {
          const url = route.request().url();
          if (!url.startsWith(BASE)) return route.abort();
          if (url.includes('/data/programs/jgrants.json')) {
            if (mode === 'waiting') await gate;
            else if (fail) return route.fulfill({ status: 503, body: 'busy' });
            if (onlyC) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(onlyC.files['programs/jgrants.json']) }).catch(() => undefined);
          }
          return route.continue().catch(() => undefined);
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
        await page.goto(BASE + '#watch');
        await page.waitForSelector('section.view[data-view="watch"]');
        await page.waitForSelector(`#w-stand .file-note.w-first[data-state="${mode}"]`, { timeout: 8000 }).catch(() => undefined);
        /** 待ち受けの行の、左の数と、合うものが無いときの文（読み上げだけの文は除く） */
        const cards = () =>
          page.evaluate(() => {
            const seen = el => {
              if (!el) return null;
              const c = el.cloneNode(true);
              for (const s of c.querySelectorAll('.sr')) s.remove();
              return c.textContent.replace(/\s+/g, ' ').trim();
            };
            const card = id => {
              const el = document.getElementById(id);
              if (!el) return null;
              const hits = !!el.querySelector('.k-when .n');
              const none = [seen(el.querySelector('.k-when')), seen(el.querySelector('.k-name .k-sub'))].filter(Boolean).join('。');
              return { count: hits ? seen(el.querySelector('.k-when')) : null, none: hits ? null : none, sr: (el.querySelector('.k-when .sr') || {}).textContent || null };
            };
            const note = document.querySelector('#w-stand .file-note.w-first');
            return { all: card('ws-yk-all'), only: card('ws-yk-only'), note: note ? { state: note.dataset.state, text: note.textContent, retry: !!note.querySelector('button') } : null };
          });
        const late = await cards();
        check(
          where,
          `ウォッチの待ち受け（${label}）：節の頭に、受付中の補助金の1行（${mode === 'waiting' ? '読み込んでいます' : '読めなかったと書いて読み直せる'}）`,
          !!late.note && late.note.state === mode && late.note.text.includes(mode === 'waiting' ? '受付中の補助金を読み込んでいます…' : '受付中の補助金を読み込めませんでした。') && late.note.retry === (mode === 'failed'),
          late.note
        );
        const lateAll = late.all && late.all.count ? Number((late.all.count.match(/^(\d+)\+件いま合うもの/) || [])[1]) : NaN;
        check(
          where,
          `ウォッチの待ち受け（${label}）：合うものの数は言い切らず「N+件」（わけは読み上げで言う）`,
          Number.isFinite(lateAll) && !!late.all.sr && late.all.sr.includes('受付中の補助金は'),
          late.all
        );
        if (only) {
          check(
            where,
            `ウォッチの待ち受け（${label}）：受付中の補助金にしか合わない条件を「まだ出ていません」と言わず、確かめた時刻も出さない`,
            !!late.only && !late.only.count && !!late.only.none && late.only.none.startsWith('読み込めたデータには、合うものはありません') && !late.only.none.includes('まだ出ていません') && late.only.none.includes(mode === 'waiting' ? '受付中の補助金は、読み込んでいます…' : '受付中の補助金は、読み込めませんでした') && !late.only.none.includes('最後に確かめた'),
            { only, card: late.only }
          );
        }
        if (SHOTS) {
          await page.locator('#w-stand').scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(SHOTS, `late-watch-stand-${mode}-${size.width}.png`) });
        }
        // 届く（読み直す）と、節の頭の1行は消え、数は言い切る。受付中の補助金にだけ合う条件にも、合うものが出る
        if (mode === 'waiting') release();
        else {
          fail = false;
          await page.locator('#w-stand .file-note.w-first button').click();
        }
        await page.waitForFunction(o => !document.querySelector('#w-stand .file-note.w-first') && (!o || !!document.querySelector('#ws-yk-only .k-when .n')), !!only, { timeout: 8000 }).catch(() => undefined);
        const done = await cards();
        const doneAll = done.all && done.all.count ? Number((done.all.count.match(/^(\d+)件いま合うもの/) || [])[1]) : NaN;
        check(
          where,
          `ウォッチの待ち受け（${label}）：${mode === 'waiting' ? '届いたら' : '「もう一度読み込む」で読めたら'}、数を言い切り（読めたものだけの数より多いか同じ）、受付中の補助金に合うものも出る`,
          !done.note && Number.isFinite(doneAll) && doneAll >= lateAll && (!only || (!!done.only && /^\d+件いま合うもの/.test(done.only.count || ''))) && !done.all.sr,
          { lateAll, done }
        );
        if (mode === 'failed') check(where, `ウォッチの待ち受け（${label}）：読み直したあとも、フォーカスは待ち受けの節に残る`, await page.evaluate(() => !!(document.activeElement && document.activeElement.closest('#w-stand'))), await page.evaluate(() => (document.activeElement || {}).id));
        check(where, `コンソールにエラーがない（ウォッチの待ち受け・${label}）`, errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }
}

/** おくれて届いたファイルで、読んでいる所が動かない（checks/shared/late.cjs）：ウォッチ */
async function hold(R) {
  await holdReading(R, [
    // ヘッダーの「ウォッチ」でウォッチを開き、待ち受けの節まで読み進める（案件のファイルがおくれる）
    { name: 'ヘッダーのウォッチを押してから読み進める', late: 'matters', sel: '#v-watch .w-form', off: 150, prepare: async page => {
      await page.locator('.hdr a[href="#watch"]:visible').first().click();
      await page.waitForSelector('#v-watch');
    } }
  ]);
  await holdStill(R, 'watch', [
    // 上の帯（狭い画面では下のタブ）のウォッチを押して、そのまま上を見ている（案件のファイルがおくれる）
    { name: 'ウォッチを開いて、いちばん上を見ている', late: /\/data\/matters\.json/, sizes: [{ width: 390, height: 844 }, { width: 1440, height: 900 }], sel: '#v-watch h1', prepare: async page => {
      await page.locator('.tabbar a[href="#watch"]:visible, .hdr a[href="#watch"]:visible').first().click();
      await page.waitForSelector('#v-watch');
      await page.waitForTimeout(200);
    } },
    // 指やトラックパッドが少し触れただけ（題も件数も見えたまま）なら、いちばん上と同じ：届いても、ページを動かさない
    { name: 'ウォッチを開いて、ほんの少しだけ動かした（題は見えたまま）', y: 6, late: /\/data\/matters\.json/, sizes: [{ width: 390, height: 844 }, { width: 1440, height: 900 }], sel: '#v-watch h1', prepare: async page => {
      await page.locator('.tabbar a[href="#watch"]:visible, .hdr a[href="#watch"]:visible').first().click();
      await page.waitForSelector('#v-watch');
      await page.evaluate(() => window.scrollTo(0, 6));
      await page.waitForTimeout(200);
    } }
  ]);
}

/** 1件を見せる動きが止まる位置（checks/shared/reveal.cjs）：ウォッチの案件 */
async function reveal(R) {
  const { data } = R;
  const where = '1件を見せて止まる位置';
  console.log(`\n== ${where} ==`);
  const kinds = [];
  const matter = data.matters && data.matters.items.length ? data.matters.items[data.matters.items.length - 1] : null;
  // ウォッチの案件は、見せた要素にフォーカスも移す
  if (matter) kinds.push({ name: 'ウォッチの案件', addr: 'watch/' + encodeURIComponent(matter.id), sel: `[id="wa-${matter.id}"]`, focus: true });
  else skip(where, 'ウォッチの案件', '案件のファイルが無い');
  await revealStops(R, where, kinds);
}

/* ---------- ウォッチの約束：数がいつもそろう・並び・日数の言い方・もどせること・合うものの数 ---------- */

/** 約束を見る幅：指で使う電話の幅と、広い画面 */
const PROMISE_FRAMES = [
  { width: 390, height: 844, hasTouch: true, isMobile: true },
  { width: 1440, height: 900 }
];

/** その中身を保存した、ウォッチの画面を開く。files はデータの代わりに返すファイル（cases.cjs の serve）。終わりは done() */
async function openPromise(R, name, frame, watch, files = {}) {
  const { browser } = R;
  const where = `ウォッチの約束：${name}/${frame.width}`;
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: frame.width, height: frame.height }, hasTouch: !!frame.hasTouch, isMobile: !!frame.isMobile, locale: 'ja-JP' });
  await context.addInitScript(w => {
    if (!sessionStorage.getItem('yk-seeded')) {
      localStorage.setItem('yukue.watch', w);
      sessionStorage.setItem('yk-seeded', '1');
    }
  }, JSON.stringify({ matters: [], conds: [], deadlines: [], follow: [], ...watch }));
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    const f = cases.fileOf(BASE, url);
    if (f && Object.prototype.hasOwnProperty.call(files, f)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(files[f]) });
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  await page.goto(BASE + '#watch');
  await page.waitForSelector('#v-watch');
  // 必須でないファイル（案件・補助金）も届いてから
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => !document.querySelector('#v-watch [aria-busy="true"], #v-watch .file-note[data-state="waiting"]'));
  await fontsSettled(page);
  /** 押すところが44px以上か（指で使う幅）、文字が15px以上か、横にはみ出さないか */
  const fits = async what => {
    const r = await page.evaluate(() => {
      const root = document.querySelector('#v-watch');
      const vis = el => el.getClientRects().length > 0 && !el.closest('.sr');
      const low = [];
      for (const el of root.querySelectorAll('button, a[href], input')) {
        if (!vis(el)) continue;
        // 文の中の札（AI要約）は、行の高さのまま。行のどこを押してもよい題は、行の高さ（.is-go の ::after）
        if (el.matches('.up-ai')) continue;
        const go = el.matches('.k-go') ? el.closest('li') : null;
        const h = (go ?? el).getBoundingClientRect().height;
        if (h < 43.5) low.push(`${el.textContent.trim().slice(0, 24)} ${Math.round(h * 10) / 10}`);
      }
      const small = new Set();
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.data.trim() || !vis(n.parentElement)) continue;
        const px = parseFloat(getComputedStyle(n.parentElement).fontSize);
        if (px < 15) small.add(`${n.data.trim().slice(0, 20)} ${px}`);
      }
      return { low, small: [...small], doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth };
    });
    check(where, `${what}：横にはみ出さず、文字は15px以上${frame.hasTouch ? '、押すところは44px以上' : ''}`, r.doc <= r.win && !r.small.length && (!frame.hasTouch || !r.low.length), r);
  };
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { where, page, fits, done };
}

/** 画面に描き終わるまで（押したあとの、描き直しとフォーカスの移動） */
const drawn = page => page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok)))));

/** 「前回からの動き」の行：日（datetime）・種類（読み上げの前置き）・ことば */
const movedRows = page =>
  page.locator('#w-moved .w-mv').evaluateAll(rs =>
    rs.map(r => {
      const sr = r.querySelector('h3 .sr').textContent.replace(/：$/, '');
      const t = r.querySelector('time');
      const seen = r.querySelector('h3').cloneNode(true);
      for (const x of seen.querySelectorAll('.sr')) x.remove();
      return { date: t ? t.getAttribute('datetime') : '', kind: sr, text: seen.textContent.replace(/\s+/g, ''), of: (r.querySelector('.k-sub') || { textContent: '' }).textContent.replace(/\s+/g, '') };
    })
  );

/**
 * 数・並び・日数：60日前に見た人の、動いた案件・新しく合った待ち受け・きょうから先のいろいろな日の締切。
 * 帯の数・上のメニューの数・一覧の行の数・節ごとの数は、開いたとき、動きを押したあと、外したあと、もどしたあと、確認ずみにしたあと、
 * 読み込み直したあとの、どのときも同じ。並びは、もう起きたことが新しい順、そのあとにこれからの締切が近い順。
 * 締切は、99日先まで「あとN日」、その先は日付
 */
async function moved(R) {
  const { data, today, NOW_MS } = R;
  const seenDay = addDays(today, -60);
  const seen = new Date(NOW_MS - 60 * 86400000).toISOString();
  const ms = (data.matters ? data.matters.items : []).filter(m => m.events.some(e => e.date.length === 10 && e.date > seenDay)).slice(0, 4);
  const OFFS = [100, 0, 2, 99, -3, 14, 1, 400, 15, 40, 98];
  const dls = OFFS.map(n => ({ key: `up:yk-off${n}`, title: `確かめ用の締切（${n}日）`, date: addDays(today, n) }));
  const word = '確かめ用の待ち受けのことば';
  const g = cases.openGrant(data, today);
  const grant = { ...g.item, title: `${word}の補助金`, start: addDays(today, -5) };
  const files = { 'programs/jgrants.json': { ...data.jgrants, items: [...data.jgrants.items, grant] } };
  const conds = [{ id: 'yk-moved', q: word, kind: [], words: [word], aud: [], theme: [], area: [] }];
  const watch = { matters: ms.map(m => ({ id: m.id, cur: m.cur, title: m.title })), conds, deadlines: dls, follow: ['social'], seen };
  for (const frame of PROMISE_FRAMES) {
    const { where, page, fits, done } = await openPromise(R, '数と並び', frame, watch, files);
    const agree = async (label, n) => {
      const c = await sameCount(page);
      check(where, `数がそろう（${label}）：上のメニュー・帯・一覧の行・節ごとの数`, c.ok && (n === undefined || c.band === n), n === undefined ? c : { want: n, ...c });
      return c.band;
    };
    const n0 = await agree('開いたとき');
    const rows = await movedRows(page);
    // 締切の変化：60日前は14日より先で、いま14日以内（きょう・1・2・14日後）
    const near = OFFS.filter(n => n >= 0 && n <= 14).sort((a, b) => a - b).map(n => addDays(today, n));
    const ahead = r => r.kind === '締切' && r.date >= today;
    const cut = rows.findIndex(ahead);
    const past = cut < 0 ? rows : rows.slice(0, cut);
    const coming = cut < 0 ? [] : rows.slice(cut);
    check(where, '見るものがある：もう起きた動きが3件以上、案件と待ち受けの動き、これからの締切が4件', past.length >= 3 && past.some(r => r.kind === '追っている案件') && past.some(r => r.kind === '待ち受け') && coming.length === near.length, rows);
    check(where, '並び：もう起きたことが先で、新しい順', past.every((r, i) => r.date && (i === 0 || past[i - 1].date >= r.date)) && past.every(r => r.date <= today), past.map(r => r.date));
    check(where, '並び：そのあとに、これからの締切が、近い順', coming.every(ahead) && JSON.stringify(coming.map(r => r.date)) === JSON.stringify(near), coming.map(r => r.date));
    await fits('動きがあるとき');

    // 締切の節の、行の前：お知らせは届かないこと
    const alone = await page.locator('#w-dl').evaluate(s => {
      const p = s.querySelector('.w-alone');
      return p && { t: p.textContent, first: !!(p.compareDocumentPosition(s.querySelector('.wd')) & Node.DOCUMENT_POSITION_FOLLOWING), left: Math.abs(p.getBoundingClientRect().left - s.querySelector('.wd').getBoundingClientRect().left) };
    });
    check(where, '締切：行の前に、近づいてもお知らせは届かないと言う', !!alone && alone.t === '締切が近づいても、お知らせは届きません。このページを開いて確かめてください。' && alone.first, alone);

    // 締切の行：99日先まで、日数。その先は日付。並びは近い順で、過ぎたものは最後
    const tiles = await page.locator('#w-dl .wd').evaluateAll(rs => rs.map(r => ({ id: r.id, left: r.querySelector('.k-when .k-days').textContent.replace(/\s+/g, ''), all: r.querySelector('.k-when').innerText })));
    const order = [...OFFS].filter(n => n >= 0).sort((a, b) => a - b).concat(-3);
    check(where, '締切：近い順で、過ぎたものは最後', JSON.stringify(tiles.map(t => t.id)) === JSON.stringify(order.map(n => `wd-up:yk-off${n}`)), tiles.map(t => t.id));
    for (const n of order) {
      const t = tiles.find(x => x.id === `wd-up:yk-off${n}`);
      const want = n < 0 ? '締切を過ぎました' : bigLeft(today, addDays(today, n));
      check(where, `締切：${n}日先は「${n > 99 ? '日付' : want}」`, !!t && t.left === want.replace(/\s+/g, '') && (n <= 99 || !/あと/.test(t.all)), t);
    }

    // 動きを押すと、その行へ動く。数は変わらない
    await page.locator('#w-moved .k-rest button').click();
    await drawn(page);
    await agree('全部開いたあと', n0);
    for (const i of [0, rows.findIndex(r => r.kind === '待ち受け'), rows.length - 1]) {
      await page.locator('#w-moved .w-mv h3 button').nth(i).click();
      await page.waitForFunction(() => document.activeElement && document.activeElement.matches('li.k-row'));
      // なめらかに動くあいだは、着くまで待つ（着かなければ、下で失敗になる）
      await page
        .waitForFunction(() => {
          const r = document.activeElement.getBoundingClientRect();
          return r.top >= 0 && r.top < innerHeight;
        }, undefined, { timeout: 5000 })
        .catch(() => undefined);
      const at = await page.evaluate(() => {
        const el = document.activeElement;
        const r = el.getBoundingClientRect();
        return { id: el.id, top: r.top, seen: r.top >= 0 && r.top < innerHeight };
      });
      const kind = rows[i].kind;
      check(where, `動きを押すと、その行が見えて、フォーカスが移る（${kind}）`, at.seen && at.id.startsWith({ 締切: 'wd-', 待ち受け: 'ws-', 追っている案件: 'wm-' }[kind]), { row: rows[i], at });
      await agree(`動きを押したあと・${kind}`, n0);
    }

    // 離れたときの位置へ戻した画面（読み込み直し・「戻る」）でも、動きを押すと、その行へ動く
    for (const [how, leave] of [
      ['読み込み直したあと', () => page.reload()],
      ['「戻る」で来たあと', () => page.evaluate(() => (location.hash = '#me')).then(() => page.waitForSelector('#v-me')).then(() => page.goBack())]
    ]) {
      await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
      await page.waitForTimeout(400);
      await leave();
      await page.waitForSelector('#w-moved .w-mv h3 button');
      await page.waitForLoadState('networkidle');
      await page.waitForFunction(() => scrollY > 0, undefined, { timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(400);
      const y = await page.evaluate(() => scrollY);
      await page.locator('#w-moved .w-mv h3 button').first().click();
      const went = await page
        .waitForFunction(() => {
          const el = document.activeElement;
          const r = el && el.matches('li.k-row') && el.getBoundingClientRect();
          return !!r && r.top >= 0 && r.top < innerHeight && el.id;
        }, undefined, { timeout: 5000 })
        .then(h => h.jsonValue(), () => '');
      check(where, `${how}（位置は戻っている）も、動きを押すと、その行へ動く`, y > 0 && !!went, { y, went });
    }

    // 案件と待ち受けを開いた形でも、はみ出さず、押すところは44px以上
    const opens = page.locator('#w-m .k-act button[aria-expanded="false"], #w-stand .k-act button[aria-expanded="false"]');
    while (await opens.count()) await opens.first().click();
    await drawn(page);
    await fits('案件と待ち受けを、どれも開いたとき');
    await agree('どれも開いたあと', n0);

    // 外すと、その分だけ減り、もどすと、もとの数と並びにもどる
    for (const [kind, sel, word] of [
      ['締切', '[data-drop="deadline:up:yk-off2"]', '締切'],
      ['案件', `[data-drop="matter:${ms[0].id}"]`, '追っている案件'],
      ['待ち受け', '[data-drop="cond:yk-moved"]', '待ち受け']
    ]) {
      await page.locator(sel).click();
      await page.waitForSelector('#v-watch li.w-gone');
      const n1 = await agree(`${kind}を外したあと`);
      const left = await movedRows(page);
      check(where, `${kind}を外すと、その動きは、数にも一覧にも入らない`, n1 < n0 && left.length === n1 && left.every(r => rows.some(x => x.text === r.text && x.of === r.of)) && left.filter(r => r.kind === word).length < rows.filter(r => r.kind === word).length, { n0, n1 });
      await page.locator('#v-watch li.w-gone button').click();
      await page.waitForFunction(() => !document.querySelector('#v-watch li.w-gone'));
      await agree(`${kind}をもどしたあと`, n0);
      check(where, `${kind}をもどすと、動きの一覧も、もとの並びにもどる`, JSON.stringify(await movedRows(page)) === JSON.stringify(rows), await movedRows(page));
    }

    // 確認ずみにする → 0件。そのあとに外しても・もどしても、数は0のまま
    await page.locator('#v-watch .k-band button', { hasText: '確認ずみにする' }).click();
    await page.waitForFunction(() => !document.querySelector('#w-moved'));
    await agree('確認ずみにしたあと', 0);
    check(where, '確認ずみにしたら、帯は「新しい情報は、まだありません。」', (await page.locator('#w-digest .k-ans').innerText()).replace(/\s+/g, '') === forms.unread(newestAt(data), today).answer, undefined);
    await page.locator('[data-drop="deadline:up:yk-off1"]').click();
    await page.waitForSelector('#v-watch li.w-gone');
    await agree('確認ずみのあと、外したあと', 0);
    await page.locator('#v-watch li.w-gone button').click();
    await page.waitForFunction(() => !document.querySelector('#v-watch li.w-gone'));
    await agree('確認ずみのあと、もどしたあと', 0);
    await fits('動きが無いとき');
    await page.reload();
    await page.waitForSelector('#w-dl .wd');
    await page.waitForLoadState('networkidle');
    await agree('読み込み直したあと', 0);
    await done();
  }
}

/**
 * 外したものは、同じ所からもどせる：締切・案件・待ち受けのどれも、外した行のあった所に「もどす」の1行が出て、フォーカスはそこへ移る。
 * もどすと、同じ場所に、同じ中身でもどり、フォーカスはその行の「外す」へ。続けて2つ外しても、最後の1つを外しても、もどせる
 */
async function undo(R) {
  const { data, today, NOW_MS } = R;
  const ms = (data.matters ? data.matters.items : []).slice(0, 3);
  const watch = {
    matters: ms.map(m => ({ id: m.id, cur: m.cur, title: m.title })),
    conds: ['確かめ用のことばA', '確かめ用のことばB', '補助金'].map((q, i) => ({ id: `yk-c${i}`, q, kind: ['補助金・助成金'], words: i < 2 ? [q] : [], aud: [], theme: [], area: [] })),
    deadlines: [3, 10, 20].map(n => ({ key: `up:yk-u${n}`, title: `確かめ用の締切（${n}日）`, date: addDays(today, n) })),
    follow: [],
    seen: new Date(NOW_MS).toISOString()
  };
  const PARTS = [
    { name: '締切', list: '#w-dl .k-rows', kind: 'deadline', key: 'deadlines' },
    { name: '追っている案件', list: '#w-m .k-rows', kind: 'matter', key: 'matters' },
    { name: '待ち受け', list: '#w-stand .k-rows', kind: 'cond', key: 'conds' }
  ];
  for (const frame of PROMISE_FRAMES) {
    const { where, page, fits, done } = await openPromise(R, '外す・もどす', frame, watch);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
    const ids = sel => page.locator(sel).first().evaluate(ul => [...ul.children].map(li => (li.classList.contains('w-gone') ? 'もどす' : li.id)));
    const focus = () => page.evaluate(() => ({ text: (document.activeElement || {}).textContent || '', gone: !!document.activeElement.closest('li.w-gone'), drop: document.activeElement.getAttribute('data-drop'), at: [...document.activeElement.closest('ul, ol, body').children].indexOf(document.activeElement.closest('li')) }));
    for (const p of PARTS) {
      const before = await saved();
      const was = await ids(p.list);
      const drops = page.locator(`${p.list} [data-drop^="${p.kind}:"]`);
      for (const byKey of [false, true]) {
        const label = `${p.name}・${byKey ? 'キーボード' : frame.hasTouch ? '指' : 'マウス'}`;
        const key = await drops.nth(1).getAttribute('data-drop');
        const top = () => page.locator(`${p.list} > li`).nth(1).evaluate(li => li.getBoundingClientRect().top + scrollY);
        const top0 = await top();
        if (byKey) {
          await drops.nth(1).focus();
          await page.keyboard.press('Enter');
        } else if (frame.hasTouch) await drops.nth(1).tap();
        else await drops.nth(1).click();
        await page.waitForSelector(`${p.list} > li.w-gone`);
        await drawn(page);
        const f = await focus();
        const gone = await ids(p.list);
        check(where, `外すと、その場所に「もどす」の1行が出て、フォーカスはそこへ（${label}）`, f.gone && f.text.trim() === 'もどす' && f.at === 1 && JSON.stringify(gone) === JSON.stringify([was[0], 'もどす', was[2]]) && Math.abs((await top()) - top0) <= 1, { f, gone });
        const s1 = await saved();
        check(where, `外したものは、保存からも消える（${label}）`, s1[p.key].length === before[p.key].length - 1, s1[p.key]);
        if (byKey) await page.keyboard.press('Enter');
        else if (frame.hasTouch) await page.locator(`${p.list} > li.w-gone button`).tap();
        else await page.locator(`${p.list} > li.w-gone button`).click();
        await page.waitForFunction(sel => !document.querySelector(sel), `${p.list} > li.w-gone`);
        await drawn(page);
        const f2 = await focus();
        check(where, `もどすと、同じ場所に同じ中身でもどり、フォーカスはその行の「外す」へ（${label}）`, f2.drop === key && JSON.stringify(await ids(p.list)) === JSON.stringify(was) && JSON.stringify(await saved()) === JSON.stringify(before), { f2, rows: await ids(p.list), was });
      }
      // 続けて2つ外して、先に外したほうからもどす
      const two = [await drops.nth(0).getAttribute('data-drop'), await drops.nth(1).getAttribute('data-drop')];
      for (const k of two) await page.locator(`[data-drop="${k}"]`).click();
      await page.waitForFunction(sel => document.querySelectorAll(sel).length === 2, `${p.list} > li.w-gone`);
      check(where, `続けて2つ外しても、どちらの場所にも「もどす」（${p.name}）`, JSON.stringify(await ids(p.list)) === JSON.stringify(['もどす', 'もどす', was[2]]), await ids(p.list));
      for (let k = 1; k >= 0; k--) {
        await page.locator(`${p.list} > li.w-gone button`).first().click();
        await page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length === k, [`${p.list} > li.w-gone`, k]);
      }
      check(where, `2つとももどすと、並びも保存の中身も、もとのまま（${p.name}）`, JSON.stringify(await ids(p.list)) === JSON.stringify(was) && JSON.stringify(await saved()) === JSON.stringify(before), await saved());
    }
    // どれも外す：最後の1つのあとも、9つの「もどす」が残り、「はじめに」は、まだ出さない
    for (const p of PARTS) for (let i = 0; i < 3; i++) await page.locator(`${p.list} [data-drop^="${p.kind}:"]`).first().click();
    await drawn(page);
    const all = { gone: await page.locator('#v-watch li.w-gone').count(), start: await page.locator('#w-start').count(), saved: await saved(), f: await focus() };
    check(where, 'どれも外しても、外した9つの場所に「もどす」が残る（「はじめに」を重ねて出さない）', all.gone === 9 && all.start === 0 && all.saved.matters.length + all.saved.conds.length + all.saved.deadlines.length === 0 && all.f.gone, all);
    await fits('どれも外したとき');
    for (let k = 8; k >= 0; k--) {
      await page.locator('#v-watch li.w-gone button').last().click();
      await page.waitForFunction(k => document.querySelectorAll('#v-watch li.w-gone').length === k, k);
    }
    const back = await saved();
    check(where, 'どれももどすと、保存の中身も、もとのまま', ['matters', 'conds', 'deadlines'].every(k => JSON.stringify([...back[k]].sort((a, b) => ((a.id || a.key) < (b.id || b.key) ? -1 : 1))) === JSON.stringify([...watch[k]].sort((a, b) => ((a.id || a.key) < (b.id || b.key) ? -1 : 1)))), back);
    await done();
  }
}

/**
 * 外したあとの「…を外しました。もどす」の1行と、もどしたあとの「外す」は、画面に見えている（上のメニューと下のメニューのあいだに、まるごと入る）。
 * 電話では、1件の案件の行が画面より高いので、「外す」を押すと、短くなった行が、画面の上の外になることがある
 */
async function undoSeen(R) {
  const ms = (R.data.matters ? R.data.matters.items : []).slice(0, 6);
  if (!ms.length) return skip('外す・もどすのあとの場所', '「もどす」の行が見えている', '案件の記録が無い');
  const watch = { matters: ms.map(m => ({ id: m.id, cur: m.cur, title: m.title })), seen: new Date(R.NOW_MS).toISOString() };
  for (const frame of PROMISE_FRAMES) {
    const { where, page, done } = await openPromise(R, '外す・もどすのあとの場所', frame, watch);
    const press = async sel => (frame.hasTouch ? page.locator(sel).tap() : page.locator(sel).click());
    /** 要素の上下が、見えている所（上のメニューの下から、下のメニューの上まで）に入っているか */
    const seen = sel =>
      page.locator(sel).evaluate(el => {
        const bar = s => {
          const b = document.querySelector(s);
          return b && /^(sticky|fixed)$/.test(getComputedStyle(b).position) && b.getBoundingClientRect().height ? b.getBoundingClientRect() : null;
        };
        const [hdr, tab, r] = [bar('.hdr'), bar('.tabbar'), el.getBoundingClientRect()];
        const [top, bottom] = [hdr ? hdr.bottom : 0, tab ? tab.top : innerHeight];
        return { ok: r.top >= top - 0.5 && r.bottom <= bottom + 0.5, at: [r.top, r.bottom].map(Math.round), band: [top, bottom].map(Math.round) };
      });
    const rows = [];
    for (const [i, m] of ms.entries()) {
      const drop = `[data-drop="matter:${m.id}"]`;
      // 行の終わりの「外す」を、画面の上のほう・まん中・下のほうに置いてから押す（上のほうほど、短くなった行が画面の外へ出やすい）
      await page.locator(drop).evaluate((b, at) => window.scrollTo(0, b.getBoundingClientRect().bottom + scrollY - innerHeight * at), [0.25, 0.5, 0.8][i % 3]);
      await drawn(page);
      await press(drop);
      await page.waitForSelector('#w-m li.w-gone');
      await drawn(page);
      const line = await seen('#w-m li.w-gone .k-undo');
      await press('#w-m li.w-gone button');
      await page.waitForFunction(() => !document.querySelector('#w-m li.w-gone'));
      await drawn(page);
      rows.push({ id: m.id, line, back: await seen(drop) });
    }
    check(where, `外すと、「…を外しました。もどす」の1行が、画面の中に見える（${ms.length}件）`, rows.every(r => r.line.ok), rows.filter(r => !r.line.ok).map(r => [r.id, r.line]));
    check(where, `もどすと、その行の「外す」が、画面の中に見える（${ms.length}件）`, rows.every(r => r.back.ok), rows.filter(r => !r.back.ok).map(r => [r.id, r.back]));
    await done();
  }
}

/**
 * 待ち受けに「いま合うもの」：受付が終わった制度・締切を過ぎた制度や補助金は、数にも一覧にも、下書きの数にも入れない。
 * 合うものは20件ずつ開き、ボタンの数（次の20件・のこり・ほかの）は、ほんとうに出る数
 */
async function matches(R) {
  const { data, today, NOW_MS } = R;
  const word = '藍染工芸';
  // 1つだけ受付中で、ほかは受付が終わっている、同じことばの制度と補助金
  const p = cases.openProgramFor(data, today, 'all') || cases.openProgramFor(data, today, 'person');
  const prog = (tag, over) => ({ ...p.item, id: `${p.item.id}-${tag}`, name: `${word}・${tag}`, ...over });
  const progs = [
    prog('受付中の制度', {}),
    prog('受付の終わった制度', { status: 'closed', deadline: addDays(today, -40) }),
    prog('締切はまだ先でも受付の終わった制度', { status: 'closed', deadline: addDays(today, 30) }),
    prog('締切を過ぎた制度', { status: 'open', deadline: addDays(today, -1) })
  ];
  const g = cases.openGrant(data, today);
  const grants = [
    { ...g.item, area: '全国', id: 'yksynclosed', title: `${word}・締切を過ぎた補助金`, end: addDays(today, -1) },
    { ...g.item, area: '全国', id: 'yksynopen', title: `${word}・受付中の補助金`, end: addDays(today, 0) }
  ];
  const files = { 'programs/curated.json': [...data.programs, ...progs], 'programs/jgrants.json': { ...data.jgrants, items: [...data.jgrants.items, ...grants] } };
  const cond = (id, q, over) => ({ id, q, kind: [], words: [], aud: [], theme: [], area: [], ...over });
  const conds = [cond('yk-closed', word, { words: [word] }), cond('yk-many', '補助金・助成金', { kind: ['補助金・助成金'] })];
  for (const frame of PROMISE_FRAMES) {
    const { where, page, fits, done } = await openPromise(R, '合うもの', frame, { conds, seen: new Date(NOW_MS).toISOString() }, files);
    const read = async id => ({
      n: Number(await page.locator(`[id="ws-${id}"] .k-when .n`).innerText()),
      btn: await page.locator(`[id="ws-${id}"] .k-act button`).first().evaluate(b => b.firstChild.textContent),
      titles: await page.locator(`[id="wsl-${id}"] .w-hit h4`).evaluateAll(readPlain)
    });
    await page.locator('[id="ws-yk-closed"] .k-act button[aria-expanded="false"]').click();
    const few = await read('yk-closed');
    check(
      where,
      '受付の終わったもの・締切を過ぎたものは、「いま合うもの」の数にも一覧にも入れない（受付中の制度1つと、きょうが締切の補助金1つだけ）',
      few.n === 2 && few.titles.length === 2 && few.titles.every(t => t.includes('受付中の')),
      few
    );
    // 下書きの「いま合うもの」も同じ
    await page.fill('#standInput', word);
    await page.locator('.w-form button[type="submit"]').click();
    await page.waitForSelector('.w-draft-n');
    const draft = (await page.locator('.w-draft').innerText()).replace(/\s+/g, '');
    check(where, '下書きの「いま合うもの」も、受付の終わったものを数えない（同じことばなら、同じ2件）', /(^|[^\d])2件/.test(draft), draft);
    await page.locator('.w-draft-no').click();

    // ほんとうのデータ：開いた一覧の全部をたどる
    const row = page.locator('[id="ws-yk-many"]');
    const list = '[id="wsl-yk-many"] .w-hits > li';
    const first = await read('yk-many');
    check(where, '合うものを見るボタンの数は、左の「いま合うもの」の数と同じで、40件より多い（20件ずつを2回より多く見る）', first.btn === `${first.n}件を見る` && first.n > 40, first);
    await row.locator('.k-act button[aria-expanded="false"]').click();
    let shown = Math.min(20, first.n);
    let steps = 0;
    const bad = [];
    for (;;) {
      const n = await page.locator(list).count();
      const more = page.locator('[id="wsl-yk-many"] .w-hits + .k-rest .btn');
      const word = (await more.count()) ? (await more.innerText()).trim() : '';
      const rest = first.n - shown;
      const want = rest <= 0 ? '' : rest > 20 ? `次の20件も見る（のこり${rest}件）` : `ほかの${rest}件も見る`;
      if (n !== shown || word !== want) bad.push({ n, shown, word, want });
      if (rest <= 0 || bad.length) break;
      // 1回めはマウスか指、2回めからはキーボード（はじめの新しい行にフォーカスが移る）
      const byKey = steps > 0;
      if (byKey) {
        await more.focus();
        await page.keyboard.press('Enter');
      } else await more.click();
      await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length > n, [list, n]);
      await drawn(page);
      const at = await page.evaluate(sel => [...document.querySelectorAll(sel)].findIndex(li => li.contains(document.activeElement)), list);
      if (at !== shown) bad.push({ focus: at, want: shown });
      shown = Math.min(first.n, shown + 20);
      steps++;
    }
    check(where, '合うものは20件ずつ開き、ボタンの「次の20件」「のこりN件」「ほかのN件」は、ほんとうの数。フォーカスは、出てきたはじめの1件へ', bad.length === 0 && steps >= 2, { steps, bad });
    const allIds = await page.locator(`${list} h4`).evaluateAll(readPlain);
    const closed = [...data.programs.filter(x => x.status === 'closed' || (x.deadline && x.deadline < today)).map(x => x.name), ...data.jgrants.items.filter(x => x.end && x.end.slice(0, 10) < today).map(x => x.title)].map(t => t.replace(/\s+/g, ''));
    const openNow = new Set([...data.programs.filter(x => x.status !== 'closed' && !(x.deadline && x.deadline < today)).map(x => x.name), ...data.jgrants.items.filter(x => !(x.end && x.end.slice(0, 10) < today)).map(x => x.title)].map(t => t.replace(/\s+/g, '')));
    const wrong = allIds.filter(t => closed.includes(t) && !openNow.has(t));
    check(where, `全部開いた数は、「いま合うもの」の数と同じで、その中に、受付の終わったものは無い`, allIds.length === first.n && wrong.length === 0, { n: first.n, opened: allIds.length, wrong });
    await fits('合うものを全部開いたとき');
    await done();
  }
}

/**
 * 「前回から、動きはありません。」と言うのは、前回よりあとに集めた情報を見たときだけ。前回が、いちばん新しい情報を集めた時よりあとなら、
 * 「新しい情報は、まだありません。」と、いつ集めた情報までか。ウォッチの帯・ホームの池・「AIに聞く」の答えが、同じことを言う
 */
async function unread(R) {
  const { data, today } = R;
  const at = newestAt(data);
  const said = forms.unread(at, today);
  const m = data.matters && data.matters.items.find(x => isMovingMatter(x) && !x.top && x.updatedAt < addDays(today, -3));
  if (!m) return skip('ウォッチの約束：新しい情報が無いとき', '帯の文', '3日より前から動きの無い案件が無い');
  // ひとつも変わらない人：いまの段階のまま、出来事は、足したときにどれも見せた（控え）
  const watch = ms => ({ matters: [{ id: m.id, cur: m.cur, title: m.title }], seen: new Date(ms).toISOString() });
  const HOUR = 3600000;
  for (const [name, ms, calm] of [
    ['集めた時より前から数えている', Date.parse(at) - 12 * HOUR, true],
    ['集めた時よりあとから数えている', Date.parse(at) + 60000, false],
    ['集めた時と同じ時', Date.parse(at), false]
  ]) {
    for (const frame of PROMISE_FRAMES) {
      const { where, page, fits, done } = await openPromise(R, `新しい情報が無いとき／${name}`, frame, watch(ms));
      const flat = async sel => (await page.locator(sel).first().innerText()).replace(/\s+/g, '');
      await page.waitForFunction(() => !document.querySelector('#v-watch .file-note[data-state="waiting"]'));
      const band = [await flat('#w-digest .k-ans'), await flat('#w-digest .k-sup')];
      check(where, 'ウォッチの帯', calm ? band[0] === '前回から、動きはありません。' && band[1].endsWith('からあとの動きを、数えています。') : band[0] === said.answer && band[1] === said.body, band);
      await fits('帯');
      await page.evaluate(() => (location.hash = '#home'));
      await page.waitForSelector('.hm-pond .hm-p');
      const lead = await flat('.hm-pond .hm-p');
      check(where, 'ホームの池も、同じことを言う', calm ? lead === '次の節目です。前回から、変化はありません。' : lead === `次の節目です。${said.answer}${said.body}`, lead);
      await page.click(frame.width < STEP.words ? '.tabbar button' : '.hdr .btn-ai');
      await page.waitForSelector('#shell.dock-open');
      await page.fill('#q', 'いま何をウォッチしている？');
      await page.keyboard.press('Enter');
      // 文は少しずつ出る。下のボタンが出たら、終わり（電話の幅では、答えのあとに質問の例が続くので、答えのうちの最後のものを見る）
      await page.waitForFunction(() => [...document.querySelectorAll('.dock .msg.ai')].at(-1)?.querySelector('.act'));
      const talk = (await page.locator('.dock .msg.ai').last().innerText()).replace(/\s+/g, '');
      check(where, '「AIに聞く」の答えも、同じことを言う', calm ? talk.includes('前回から、動きはありません。') && !talk.includes(said.answer) : talk.includes(`${said.answer}${said.body.replace('ここに出します', 'ウォッチとホームに出します')}`) && !talk.includes('動きはありません'), talk.slice(-220));
      await done();
    }
  }
}

/**
 * 国会の議案の案件に、人が書いた動きがあれば：正式な名前の下にその題（行・はじめにの行・ほかに動いている案件の行）、開いた中に
 * その3つの答えといつの動きか。公布された法律は、次の段階（施行）の代わりに、人が書いた「いつから」の文：始まったことは、記録に入らないので。
 * そのほかの、時期の記録の無い次の段階には、先の日を言う「いつから」の文。過ぎた日だけの文は、時期の代わりにしない
 */
async function laws(R) {
  const { data, today } = R;
  const bills = ((data.matters && data.matters.items) || []).filter(m => m.origin === 'bill' && !m.qa && isMovingMatter(m));
  const handOf = m => data.updates.items.filter(u => m.updateIds.includes(u.id) && u.enriched === 'curated' && u.qa).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const withHand = bills.filter(handOf);
  if (!withHand.length) return skip('ウォッチ：人が書いた動きのある法案', '行と開いた中', '当てはまる案件が無い');
  const picks = [...withHand, ...bills.filter(m => !handOf(m)).slice(0, 1)];
  const later = (t, day) => [...t.matchAll(/(\d{4})年(\d{1,2})月(?:(\d{1,2})日)?/g)].some(([, y, m, d]) => { const s = [y, m.padStart(2, '0'), ...(d ? [d.padStart(2, '0')] : [])].join('-'); return s > day.slice(0, s.length); });
  const seen = new Date(R.NOW_MS).toISOString();
  for (const frame of PROMISE_FRAMES) {
    const flat = async l => ((await l.count()) ? (await l.first().textContent()).replace(/\s+/g, '') : null);
    const squash = t => t.replace(/\s+/g, '');
    const { where, page, fits, done } = await openPromise(R, '人が書いた動きのある法案', frame, { matters: picks.map(m => ({ id: m.id, cur: m.cur, title: m.title })), seen });
    await page.waitForSelector('#w-m li.wm h3');
    for (const m of picks) {
      const u = handOf(m);
      const row = page.locator(`#w-m li[id="wm-${m.id}"]`);
      const says = u && u.title !== m.title ? squash(u.title) : null;
      check(where, `${m.id}：名前は正式な名前のまま（同じ題の法案があれば、議案の番号も）、下に人が書いた題`, (await flat(row.locator('h3'))) === squash(namer(data)(m)) && (await flat(row.locator('.w-plain'))) === says, await flat(row.locator('.k-sub')));
      const nx = m.steps[m.cur + 1];
      // 書いた日には先だった日が、もう来ていれば、「時期の記録は、まだありません」とは言わない（記録に、その日がある）
      const dated = !u ? null : later(u.qa.when, today) ? squash(u.qa.when) : later(u.qa.when, u.date) ? 'この段階の記録は、まだありません。' : null;
      const sub = await flat(row.locator('.k-sub'));
      // 税の法律の段階には「公布」が無い（公布の記録は、成立の段階にある）
      const out = nx === '施行' && (m.steps[m.cur] === '公布' || (m.steps[m.cur] === '成立' && m.events.some(e => e.text.startsWith('公布'))));
      const next = out && u ? `いつから：${squash(u.qa.when)}` : `次の段階は「${nx}」です。${dated || '時期の記録は、まだありません。'}`;
      if (nx && nx !== '公布' && !m.next) check(where, `${m.id}：${out && u ? '公布された法律の「いつから」' : '次の段階の時期'}`, sub.endsWith(next), { sub, next });
      await row.locator('.k-act .btn').click();
      const more = await flat(page.locator(`[id="wlog-${m.id}"]`));
      const answers = u ? `何が変わる${u.qa.what}だれに関係${u.qa.who}いつから${u.qa.when}この3つは、${forms.dayText(u.date, today)}の政策の動きに書いたものです。` : null;
      check(where, `${m.id}：開いた中の3つの答え`, u ? more.includes(squash(answers)) : !more.includes('何が変わる'), more.slice(0, 260));
    }
    await fits('人が書いた動きのある法案');
    await done();
    if (!fileStartIds(data.matters).some(id => withHand.some(m => m.id === id))) {
      skip('ウォッチ：人が書いた題：足せる案件の行', '名前の下の題', 'はじめに出す候補に、人が書いた動きのある法案が無い');
      continue;
    }
    const start = await openPromise(R, '人が書いた題：足せる案件の行', frame, { seen });
    await start.page.waitForSelector('#w-start button[id^="wa-"]');
    const bad = [];
    let n = 0;
    for (const b of await start.page.locator('#v-watch button[id^="wa-"]').all()) {
      const id = (await b.getAttribute('id')).slice(3);
      const m = bills.find(x => x.id === id);
      const u = m && handOf(m);
      if (!u) continue;
      n++;
      const t = (await b.evaluate(e => e.closest('li').textContent)).replace(/\s+/g, '');
      if (!t.includes(squash(u.title)) || (await b.textContent()).includes(u.title)) bad.push([id, t]);
    }
    check(start.where, '人が書いた題を、名前の下に（読み上げの名前には入れない）', n > 0 && !bad.length, { n, bad });
    await start.done();
  }
}

/**
 * 追っている案件の行（と、アドレスが指した案件の行）：Tab で進む順が、見える順（上から下、同じ高さなら左から右）と同じ。
 * 前は、電話の幅で、段階の線の下のボタンへ先に進み、そのあと、上の日付へもどっていた。広い幅では、ボタンは名前の横で、線はその下。
 * 行にフォーカスを置いて Tab を押していき、行を出るまでに通った所と、その箱を書きとめる。1つめの行は、くわしい中身も開いておく
 */
async function tabOrder(R) {
  const { data, NOW_MS } = R;
  const items = (data.matters && data.matters.items) || [];
  const dated = m => m.steps.length > 1 && new Set(m.events.filter(e => e.at >= 0).map(e => e.at)).size > 0;
  const pick = [items.find(m => m.origin === 'bill' && !stopOf(m) && dated(m)), items.find(m => m.origin !== 'bill' && dated(m) && m.open && m.open.length)].filter(Boolean);
  const other = items.find(m => m.origin === 'bill' && dated(m) && !pick.includes(m));
  if (!pick.length || !other) return skip('ウォッチの約束：Tab の順', '見える順と同じ', '段階の線に日付のある案件が、データに足りない');
  const watch = { matters: pick.map(m => ({ id: m.id, cur: Math.max(0, m.cur - 1), title: m.title })), seen: new Date(NOW_MS - 60 * 86400000).toISOString() };
  for (const frame of [320, 390, COL.rows, COL.side, STEP.dock, 1440].map(width => (width < 700 ? { width, height: 844, hasTouch: true } : { width, height: 900 }))) {
    const { where, page, done } = await openPromise(R, 'Tab の順', frame, watch);
    const walk = async sel => {
      const row = page.locator(sel);
      await row.evaluate(e => e.focus({ preventScroll: true }));
      const stops = [];
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Tab');
        const at = await row.evaluate(li => {
          const e = document.activeElement;
          if (!li.contains(e) || e === li) return null;
          const [name, box] = [['段階の線', '.w-life'], ['くわしい中身', '.k-more'], ['ボタン', '.k-act .btn'], ['小さなボタン', '.k-act .lnk']].map(([n, s]) => [n, e.closest(s)]).find(x => x[1]) || ['名前', e];
          const b = box.getBoundingClientRect();
          return { name, top: Math.round(b.top + scrollY), bottom: Math.round(b.bottom + scrollY), left: Math.round(b.left) };
        });
        if (!at) break;
        if (!stops.length || stops.at(-1).name !== at.name) stops.push(at);
      }
      return stops;
    };
    await page.locator(`[id="wm-${pick[0].id}"] .k-act .btn`).click();
    const got = [];
    for (const m of pick) got.push([m.title.slice(0, 12), await walk(`[id="wm-${m.id}"]`)]);
    await page.evaluate(h => (location.hash = h), `watch/${encodeURIComponent(other.id)}`);
    await page.waitForSelector(`[id="wa-${other.id}"] ol.life`);
    got.push([`${other.title.slice(0, 12)}（指した案件）`, await walk(`[id="wa-${other.id}"]`)]);
    /** b が、a より下か、同じ高さの右 */
    const after = (a, b) => b.top >= a.bottom - 1 || (b.top < a.bottom && a.top < b.bottom && b.left > a.left);
    const bad = got.filter(([, s]) => !s.some(x => x.name === '段階の線') || !s.some(x => x.name === 'ボタン') || new Set(s.map(x => x.name)).size !== s.length || s.some((x, i) => i > 0 && !after(s[i - 1], x)));
    check(where, '追っている案件：Tab で進む順は、見える順と同じ（段階の線・ボタン・開いた中身。1つの所へ、2回は行かない）', got.length === pick.length + 1 && bad.length === 0, got);
    await done();
  }

  // 縦のスクロールバーが場所を取る窓（いつもの確かめのブラウザーは、消している）：窓が720px でも、本文はそれよりせまく、行は1列に積まれる
  const bars = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await bars.newPage({ viewport: { width: COL.rows, height: 900 }, locale: 'ja-JP' });
    await page.addInitScript(w => localStorage.setItem('yukue.watch', w), JSON.stringify({ conds: [], deadlines: [], follow: [], ...watch }));
    await page.goto(BASE + '#watch');
    await page.waitForSelector(`[id="wm-${pick[0].id}"] ol.life`);
    for (const width of [COL.rows, COL.rows + 40]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      const g = await page.evaluate(id => {
        const row = document.getElementById(id);
        const [life, btn] = [row.querySelector('.w-life'), row.querySelector('.k-act .btn')];
        return {
          main: document.querySelector('#main').clientWidth,
          above: life.getBoundingClientRect().bottom <= btn.getBoundingClientRect().top + 1,
          before: !!(life.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)
        };
      }, `wm-${pick[0].id}`);
      check(`ウォッチの約束：Tab の順/${width}（スクロールバーのある窓）`, '段階の線がボタンの上に見えるときは、文書でもボタンの前', g.main < width && g.above === (g.main < COL.rows) && g.before === g.above, g);
    }
  } finally {
    await bars.close();
  }
}

/**
 * 足せる案件の行は、見えている「ウォッチする」のことばの真ん中を、ほんとうの座標で押しても足せる（1440 はマウス、390 は指）：
 * はじめにの6行と、ほかに動いている案件のはじめの8行の、どれも。押すと、保存され、「追っている案件」に並ぶ
 */
async function pressWords(R) {
  for (const frame of PROMISE_FRAMES) {
    const { where, page, done } = await openPromise(R, 'ウォッチするのことば', frame, { seen: new Date(R.NOW_MS).toISOString() });
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).matters.map(m => m.id));
    const add = async (list, id) => {
      const tog = page.locator(`${list} li:has(button[id="wa-${id}"]) .k-act .tog`);
      const word = (await tog.innerText()).trim();
      await tog.scrollIntoViewIfNeeded();
      // 下のメニューや上の帯の下にならない高さで
      await tog.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const b = await tog.boundingBox();
      const at = [b.x + b.width / 2, b.y + b.height / 2];
      await (frame.hasTouch ? page.touchscreen.tap(...at) : page.mouse.click(...at));
      await page.waitForSelector(`#w-m li[id="wm-${id}"]`, { timeout: 3000 }).catch(() => undefined);
      return { id, word, saved: (await saved()).includes(id), row: await page.locator(`#w-m li[id="wm-${id}"]`).count() };
    };
    const good = x => /ウォッチする$/.test(x.word) && x.saved && x.row === 1;
    const idsOf = list => page.locator(`${list} button[id^="wa-"]`).evaluateAll(bs => bs.map(b => b.id.slice(3)));
    const first = await idsOf('#w-start');
    const got = [];
    for (const id of first) {
      got.push(await add('#w-start', id));
      // 次の行を、また何も置いていないところから
      await page.evaluate(() => localStorage.setItem('yukue.watch', JSON.stringify({ matters: [], conds: [], deadlines: [], follow: [], seen: new Date().toISOString() })));
      // 離れたときの位置へ戻さずに、上から（戻る途中で押さないように）
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(400);
      await page.reload();
      await page.waitForSelector('#w-start .w-cand');
      await page.waitForLoadState('networkidle');
    }
    check(where, 'はじめに：どの行も、「ウォッチする」のことばを押すと足せる', got.length > 0 && got.every(good), got.filter(x => !good(x)));
    // 足すと「はじめに」が無くなり、「ほかに動いている案件」が出る
    await add('#w-start', first[0]);
    await page.locator('.w-others > .btn').click();
    await page.waitForSelector('#w-others .w-cand');
    const more = [];
    for (const id of (await idsOf('#w-others')).slice(0, 8)) more.push(await add('#w-others', id));
    check(where, 'ほかに動いている案件：どの行も、「ウォッチする」のことばを押すと足せる', more.length > 0 && more.every(good), more.filter(x => !good(x)));
    await done();
  }
}

/**
 * ほかに動いている案件：ボタンの数は、開いて全部たどったときの数と同じ（8件で行き止まりにしない）。8件ずつ足し、足した行のはじめへフォーカス。
 * 待ち受けの行の「待ち受けを外す」は、どの幅でも1行で、行の中におさまる
 */
async function others(R) {
  const { data, today, NOW_MS } = R;
  // もう全部始まった法律（人が書いた「変わること」の、どれも、始まる日が来ている）は、動いている案件に入れない
  const begun = s => !!s && !s.none && (s.on ? (s.and || s.on) <= today : s.month ? s.month <= today.slice(0, 7) : s.by ? s.by < today : `${s.fy + 1}-04-01` <= today);
  const over = new Set(data.updates.items.filter(u => u.changes && u.changes.length && u.changes.every(c => begun(c.start))).map(u => u.id));
  const items = data.matters ? data.matters.items : [];
  if (!items.length) return skip('ウォッチの約束：ほかに動いている案件', 'ほかに動いている案件の数', '案件のファイルが無い');
  const cond = { id: 'yk-name', q: '子育ての補助金', kind: ['補助金・助成金'], words: ['子育て'], aud: [], theme: [], area: [] };
  const own = items[0].id;
  for (const frame of PROMISE_FRAMES) {
    const { where, page, fits, done } = await openPromise(R, 'ほかに動いている案件', frame, { conds: [cond], matters: [{ id: own, cur: items[0].cur, title: items[0].title }], seen: new Date(NOW_MS).toISOString() });
    const btn = page.locator('.w-others > .btn');
    const n = Number((/^ほかに動いている案件を見る（(\d+)件）$/.exec((await btn.innerText()).trim()) || [0, 0])[1]);
    await btn.click();
    const rows = '#w-others .w-cand';
    const bad = [];
    let shown = Math.min(8, n);
    let steps = 0;
    for (;;) {
      const at = await page.locator(rows).count();
      const more = page.locator('#w-others > .k-rest .btn');
      const word = (await more.count()) ? (await more.innerText()).trim() : '';
      const rest = n - shown;
      const want = rest <= 0 ? '' : rest > 8 ? `次の8件も見る（のこり${rest}件）` : `ほかの${rest}件も見る`;
      if (at !== shown || word !== want) bad.push({ at, shown, word, want });
      if (rest <= 0 || bad.length) break;
      if (steps) {
        await more.focus();
        await page.keyboard.press('Enter');
      } else await more.click();
      await page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length > k, [rows, at]);
      await drawn(page);
      const focus = await page.evaluate(sel => [...document.querySelectorAll(sel)].findIndex(li => li.contains(document.activeElement)), rows);
      if (focus !== shown) bad.push({ focus, want: shown });
      shown = Math.min(n, shown + 8);
      steps++;
    }
    const ids = await page.locator(`${rows} button[id^="wa-"]`).evaluateAll(bs => bs.map(b => b.id.slice(3)));
    check(where, 'ほかに動いている案件：ボタンの数は、たどれる数と同じ。8件ずつ足し、フォーカスは出てきたはじめの1件へ', n > 0 && bad.length === 0, { n, steps, bad });
    check(where, 'ほかに動いている案件：どれも1回ずつで、案件のファイルにあり、もう追っている案件は無い', new Set(ids).size === n && ids.every(id => id !== own && items.some(m => m.id === id)), { n, ids: ids.length });
    const begunLaws = items.filter(m => m.origin === 'bill' && m.events.some(e => e.text.startsWith('公布')) && m.updateIds.some(id => over.has(id))).map(m => m.id);
    check(where, 'ほかに動いている案件：もう全部始まった法律は、入れない', begunLaws.length > 0 && !ids.some(id => begunLaws.includes(id)), { begun: begunLaws.length, listed: ids.filter(id => begunLaws.includes(id)) });
    await fits('ほかに動いている案件を全部開いたとき');
    if (SHOTS) await page.locator('#w-m').screenshot({ path: path.join(SHOTS, `watch-others-${frame.width}.png`) });
    for (const width of frame.width === 390 ? [320, 390, 820] : [1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await drawn(page);
      const r = await page.locator('[data-drop="cond:yk-name"]').evaluate(b => {
        const c = b.cloneNode(true);
        c.querySelectorAll('.sr').forEach(x => x.remove());
        const range = document.createRange();
        range.selectNodeContents(b.firstChild);
        const box = b.getBoundingClientRect();
        const row = b.closest('li').getBoundingClientRect();
        return { t: b.textContent, seen: c.textContent.trim(), lines: range.getClientRects().length, left: box.left - row.left, right: row.right - box.right, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      check(where, `待ち受けの行のボタンは「待ち受けを外す」と言い、1行で、行の中におさまる（${width}px）`, r.seen === '待ち受けを外す' && r.t === '待ち受けを外す：「子育ての補助金」' && r.lines === 1 && r.left >= -1 && r.right >= -1 && r.over <= 0, r);
    }
    await done();
  }
}

/**
 * 「前回からの動き」は、まだ見せていなかったものだけ。足しただけでは増えない（足したときに見えていたものは、見せたもの）。
 * 前回見た日より前の日付のものでも、あとからデータに載った補助金と案件の出来事、また受付が始まった制度は知らせる。確認ずみにすると、どれも消える。
 * 続けて：都道府県を変えて同じことばで待ち受けると、前のものと、その場所で入れかわる。待ち受けは100件までで、そう言う
 */
async function news(R) {
  const { data, today, NOW_MS } = R;
  const word = '藍染工芸';
  const g = cases.openGrant(data, today);
  const grant = (id, name, start, end) => ({ ...g.item, id, area: '全国', title: `${word}の補助金・${name}`, start: addDays(today, start), end: addDays(today, end), url: `https://www.jgrants-portal.go.jp/subsidy/${id}` });
  const p = cases.openProgramFor(data, today, 'all') || cases.openProgramFor(data, today, 'person');
  const { deadline: _, short: __, ...bare } = p.item;
  const prog = over => ({ ...bare, id: 'yk-next', name: `${word}の助成金`, kind: '助成金', status: 'closed', statusText: '受付は終わりました。', ...over });
  const base = data.matters && data.matters.items[0];
  if (!base) return skip('前回からの動き', '見せていなかったもの', '案件のファイルが無い');
  const bill = (...events) => ({ ...base, id: 'yk-news', title: '確かめ用の案件', cur: 0, updateIds: [], open: undefined, events: events.map(([n, text]) => ({ date: addDays(today, n), at: 0, text })) });
  /** そのデータを、ページが読むファイルに入れる（次に読み込むときから） */
  const put = (files, m, grants, pr) =>
    Object.assign(files, {
      'matters.json': { ...data.matters, items: [...data.matters.items, m] },
      'programs/jgrants.json': { ...data.jgrants, items: [...data.jgrants.items, ...grants] },
      'programs/curated.json': [...data.programs, pr]
    });
  const near = grant('yksynnear', '前からあるもの', -5, 6);
  const m0 = bill([-9, '検討を開始'], [-2, '骨子を公表']);
  const seen = new Date(NOW_MS - 30 * 86400000).toISOString();
  for (const frame of PROMISE_FRAMES) {
    const files = {};
    put(files, m0, [near], prog({}));
    const { where, page, fits, done } = await openPromise(R, '見せていなかったもの', frame, { follow: ['social'], seen }, files);
    const agree = async (label, n) => {
      const c = await sameCount(page);
      check(where, `${label}：動きは${n}件（上のメニュー・帯・行）`, c.ok && c.band === n, c);
    };
    const reload = async () => {
      await page.reload();
      await page.waitForSelector('#v-watch');
      await page.waitForLoadState('networkidle');
      await page.waitForFunction(() => !document.querySelector('#v-watch [aria-busy="true"], #v-watch .file-note[data-state="waiting"]'));
    };
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
    const stand = async q => {
      await page.fill('#standInput', q);
      await page.locator('.w-form button[type="submit"]').click();
      await page.waitForSelector('.w-draft-ok');
    };

    // 1. 案件・待ち受け・締切を足す。どれにも、前回（30日前）より新しい日付の出来事・受付開始・近い締切がある
    await page.evaluate(() => (location.hash = 'watch/yk-news'));
    await page.locator('[id="wa-yk-news"] .btn', { hasText: 'ウォッチする' }).first().click();
    await page.waitForSelector('[id="wm-yk-news"]');
    await stand(`${word}の補助金・助成金`);
    await page.locator('.w-draft-ok').click();
    await page.waitForSelector('#w-stand .ws');
    await page.locator('#w-stand .ws .k-act button[aria-expanded="false"]').click();
    await page.locator('#w-stand .w-hit button', { hasText: '締切をウォッチ' }).first().click();
    await page.waitForSelector('[id="wd-jg:yksynnear"]');
    await agree('案件・待ち受け・6日後の締切を足した', 0);
    check(where, '足したばかりの案件に「前回から動きました」と言わず、待ち受けに「新」を付けない', (await page.locator('#w-m .is-moved, #w-m .w-new, #w-stand .w-new').count()) === 0, undefined);
    await reload();
    await agree('足したあと、読み込み直した', 0);

    // 2. 次の日のデータ：前回見た日より前の日付のものが、あとから載る
    put(files, bill([-9, '検討を開始'], [-4, '与党が了承'], [-2, '骨子を公表']), [near, grant('yksynlate', 'あとから載ったもの', -40, 60)], prog({ status: 'open', deadline: addDays(today, 25), statusText: '受付中' }));
    await reload();
    await agree('あとから載ったもの', 3);
    const rows = await movedRows(page);
    const want = [
      { date: addDays(today, -4), text: '与党が了承' },
      { date: addDays(today, -40), text: `「${word}の補助金・あとから載ったもの」の受付が始まりました` },
      { date: '', text: `「${word}の助成金」を、いま受け付けています` }
    ];
    check(where, '知らせる3件は、案件のあとから載った出来事・あとから載った補助金・また受付が始まった制度（制度には日付を書かない）', rows.length === 3 && want.every(w => rows.some(r => r.date === w.date && r.text === w.text.replace(/\s+/g, ''))), rows);
    await page.locator('[id="wm-yk-news"] .k-act button[aria-expanded="false"]').click();
    const marks = await page.locator('[id="wlog-yk-news"] li').evaluateAll(ls => ls.map(l => ({ t: l.textContent.replace(/\s+/g, ''), on: !!l.querySelector('.w-new') })));
    check(where, '案件の経過の「新」は、あとから載った1つだけ', marks.length === 3 && marks.every(x => x.on === x.t.includes('与党が了承')), marks);
    await fits('あとから載ったものを知らせているとき');
    await page.locator('#v-watch .k-band button', { hasText: '確認ずみにする' }).click();
    await page.waitForFunction(() => !document.querySelector('#w-moved'));
    await agree('確認ずみにした', 0);
    await reload();
    await agree('確認ずみのあと、読み込み直した', 0);

    // 3. 都道府県を変えたあとで、同じことばで待ち受ける
    await stand('染色の補助金');
    await page.locator('.w-draft-ok').click();
    await page.waitForFunction(() => document.querySelectorAll('#w-stand .ws').length === 2);
    await stand(`${word}の補助金・助成金`);
    check(where, '下書き：もうある待ち受けと同じ条件なら、入れかえるとは言わない', !(await page.locator('.w-draft').innerText()).replace(/\s+/g, '').includes('入れかえます'), undefined);
    await page.locator('.w-draft-no').click();
    const was = (await saved()).conds.map(c => c.q);
    await page.evaluate(() => localStorage.setItem('yukue.profile', JSON.stringify({ pref: '大阪府' })));
    await reload();
    await stand(`${word}の補助金・助成金`);
    const draft = (await page.locator('.w-draft').innerText()).replace(/\s+/g, '');
    check(where, '下書き：都道府県を変えたあとなら、同じ名前の待ち受けを入れかえると言う', draft.includes('同じ名前の待ち受けを、この条件に入れかえます。') && draft.includes('大阪府（マイページから）'), draft);
    await fits('入れかえる下書き');
    await page.locator('.w-draft-ok').click();
    await page.waitForFunction(() => !document.querySelector('.w-draft') && document.activeElement && document.activeElement.matches('.ws'));
    const now = (await saved()).conds;
    check(where, '入れかえると、数も並びも同じで、その待ち受けの地域だけが新しい都道府県になり、その行へ動く', JSON.stringify(now.map(c => c.q)) === JSON.stringify(was) && now[1].area[0] === '大阪府（マイページから）' && (await page.evaluate(() => document.activeElement.id)) === `ws-${now[1].id}`, now);

    // 4. 待ち受けは100件まで
    const full = 100;
    await page.evaluate(
      n => {
        const w = JSON.parse(localStorage.getItem('yukue.watch'));
        w.conds = Array.from({ length: n }, (_, i) => ({ id: `yk-f${i}`, q: `確かめ用${i}`, kind: [], words: [`確かめ用${i}`], aud: [], theme: [], area: ['全国'] }));
        localStorage.setItem('yukue.watch', JSON.stringify(w));
      },
      full
    );
    await reload();
    const line = `待ち受けは${full}件までです。足すときは、どれかを外してください。`;
    check(where, '足せる数まで来たら、待ち受けの節がそう言う', (await page.locator('#w-stand').innerText()).replace(/\s+/g, '').includes(line), undefined);
    await stand('染色の補助金');
    await page.locator('.w-draft-ok').click();
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'w-sh', undefined, { timeout: 5000 }).catch(() => undefined);
    const stop = { n: (await saved()).conds.length, draft: await page.locator('.w-draft').count(), at: await page.evaluate(() => `${document.activeElement.tagName}#${document.activeElement.id}`) };
    check(where, '足そうとすると、足さずに、その1文のある見出しへ動く。下書きは残る', stop.n === full && stop.draft === 1 && stop.at === 'H2#w-sh', stop);
    await page.locator('[data-drop="cond:yk-f3"]').click();
    await page.waitForSelector('#w-stand li.w-gone');
    await page.locator('.w-draft-ok').click();
    await page.waitForFunction(() => !document.querySelector('.w-draft'));
    const after = (await saved()).conds;
    check(where, '1つ外せば、足せる', after.length === full && after[0].q === '染色の補助金' && !after.some(c => c.id === 'yk-f3'), after.slice(0, 5));
    await page.locator('#w-stand li.w-gone button').click();
    await page.waitForFunction(() => !document.querySelector('#v-watch li.w-gone'));
    await reload();
    check(where, 'そのあとで、外したものをもどしても、どれも消えない（読み込み直しても101件）', (await saved()).conds.length === full + 1 && (await page.locator('#w-stand .ws').count()) === full + 1, (await saved()).conds.length);
    await done();
  }
}

/**
 * 制度の「次の回を待つ」：押すと、制度の名前で待ち受ける（マイページの立場は入れない）。前に、ちがう設定で足したものも、同じ待ち受け。
 * このブラウザーに保存できないときは、ボタンが「このタブだけ」と言い、行の終わりに、わけと「ファイルに保存」を出す
 */
async function wait(R) {
  const { data, today, NOW_MS } = R;
  const p = cases.openProgramFor(data, today, 'all') || cases.openProgramFor(data, today, 'person');
  const { deadline: _, short: __, ...bare } = p.item;
  const name = '藍染工芸の助成金';
  const files = { 'programs/curated.json': [...data.programs, { ...bare, id: 'yk-wait', name, status: 'closed', statusText: '受付は終わりました。' }] };
  const old = { id: 'yk-old', q: name, kind: ['補助金・助成金'], words: ['藍染工芸'], group: [0], aud: ['事業者（マイページから）'], theme: [], area: ['東京都（マイページから）'] };
  for (const frame of PROMISE_FRAMES) {
    const { where, page, fits, done } = await openPromise(R, '次の回を待つ', frame, { seen: new Date(NOW_MS).toISOString() }, files);
    const conds = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).conds);
    const row = '[id="prog-yk-wait"]';
    const b = page.locator(`${row} .k-act button`).first();
    const open = async () => {
      await page.evaluate(() => (location.hash = 'find/yk-wait'));
      await page.reload();
      await page.waitForSelector(row);
    };
    const now = async () => ({ on: await b.getAttribute('aria-pressed'), t: (await b.textContent()).trim() });
    await page.evaluate(() => localStorage.setItem('yukue.profile', JSON.stringify({ kind: 'corp', pref: '大阪府' })));
    await open();
    check(where, '受付が終わった制度のボタンは「次の回を待つ」', JSON.stringify(await now()) === JSON.stringify({ on: 'false', t: `次の回を待つ：${name}` }), await now());
    await b.click();
    const c = (await conds())[0];
    check(where, '押すと、制度の名前で待ち受ける。地域はマイページの都道府県、立場は入れない', (await now()).on === 'true' && (await now()).t === `待ち受け中：${name}` && c.q === name && c.aud.length === 0 && c.area[0] === '大阪府（マイページから）', { ...(await now()), c });
    await b.click();
    check(where, 'もう一度押すと外れる', (await now()).on === 'false' && (await conds()).length === 0, await now());

    // 前の版が、立場と、前の都道府県を入れて足したもの
    await page.evaluate(c => localStorage.setItem('yukue.watch', JSON.stringify({ ...JSON.parse(localStorage.getItem('yukue.watch')), conds: [c] })), old);
    await open();
    check(where, '前に、ちがう設定で足したものも「待ち受け中」。押すと、それを外す', (await now()).on === 'true', await now());
    await b.click();
    check(where, '前のものも、押すと外れる', (await now()).on === 'false' && (await conds()).length === 0, await conds());

    // 保存できないとき
    await page.evaluate(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'yukue.watch') throw new DOMException('Quota exceeded', 'QuotaExceededError');
        return real.call(this, k, v);
      };
    });
    await b.click();
    const off = await b.evaluate(el => {
      const note = el.getAttribute('aria-describedby') && document.getElementById(el.getAttribute('aria-describedby'));
      return { t: el.textContent.trim(), note: note ? note.textContent.replace(/\s+/g, '') : '', row: el.closest('li').innerText.replace(/\s+/g, ''), below: !!note && note.getBoundingClientRect().top >= el.getBoundingClientRect().bottom };
    });
    check(where, '保存できないときは「待ち受け中（このタブだけ）」と言い、ボタンの下に、わけと「ファイルに保存」', off.t === `待ち受け中（このタブだけ）：${name}` && off.note.length > 10 && off.below && off.row.includes('ファイルに保存') && (await conds()).length === 0, off);
    const room = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
    check(where, 'そのときも、横にはみ出さない', room.doc <= room.win, room);
    if (SHOTS) await page.locator(row).screenshot({ path: path.join(SHOTS, `find-wait-unsaved-${frame.width}.png`) });
    await page.evaluate(() => (location.hash = 'watch'));
    await page.waitForSelector('#w-stand .ws');
    await fits('保存できていない待ち受けのある、ウォッチ');
    await done();
  }
}

/**
 * 待ち受けの欄に、もう記録のある法案の名前で頼んだとき（「藍染工芸振興法が可決されたら教えて」）：待ち受けは、まだ記録の無いものを待つしくみなので、
 * その案件をウォッチする行を、下書きの前に出す。行を押すと案件をウォッチして、欄は空に。もうウォッチしていれば、そう言う
 */
async function offer(R) {
  const { data, NOW_MS } = R;
  const law = '藍染工芸振興法';
  const bill = {
    id: 'yk-bill', title: `${law}の一部を改正する法律案`, type: 'law', theme: 'other', steps: ['国会審議', '成立', '公布', '施行'], cur: 0,
    summary: '参議院議員提出の法案です。', events: [{ date: '2026-12-04', at: 0, text: '提出' }], links: [], updateIds: [], origin: 'bill', updatedAt: '2026-12-04'
  };
  const files = { 'matters.json': { ...data.matters, items: [...((data.matters && data.matters.items) || []), bill] } };
  for (const frame of PROMISE_FRAMES) {
    const { where, page, fits, done } = await openPromise(R, '記録のある法案の頼み', frame, { seen: new Date(NOW_MS).toISOString() }, files);
    const flat = async sel => ((await page.locator(sel).count()) ? (await page.locator(sel).first().textContent()).replace(/\s+/g, '') : null);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
    const focusId = () => page.evaluate(() => document.activeElement && document.activeElement.id);
    const say = async phrase => {
      await page.fill('#standInput', phrase);
      await page.press('#standInput', 'Enter');
      await page.waitForSelector('#v-watch .w-draft');
    };
    await say(`${law}が可決されたら教えて`);
    check(
      where,
      '下書きの前に、題にその名前がある案件と、案件のウォッチならいつ知らせるかを言う',
      (await flat('#v-watch .w-draft-m .k-text')) === `題に「${law}」がある案件が、いまのデータに1件あります。可決や決定を待つなら、案件をウォッチしてください。次の段階に進んだときに、ウォッチとホームに出します。`,
      await flat('#v-watch .w-draft-m .k-text')
    );
    check(where, '「1件あります」の下で、「題にあるものは、いまはありません」とは言わない', (await page.locator('#v-watch .w-draft .w-miss').count()) === 0, await flat('#v-watch .w-draft'));
    check(where, 'フォーカスは、案件の行のボタン', (await focusId()) === `wd-${bill.id}`, await focusId());
    await fits('記録のある法案の下書き');
    if (SHOTS) await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-offer-${frame.width}.png`) });
    await page.keyboard.press('Enter');
    await page.waitForSelector(`[id="wm-${bill.id}"]`);
    await page.waitForTimeout(300);
    const w = await saved();
    check(where, '押すと案件をウォッチし、待ち受けは足さない', w.matters.length === 1 && w.matters[0].id === bill.id && w.conds.length === 0, w);
    check(where, '下書きを閉じ、欄を空にして、案件の行へ動く', (await page.locator('#v-watch .w-draft').count()) === 0 && (await page.inputValue('#standInput')) === '' && (await focusId()) === `wm-${bill.id}`, await focusId());

    await say(law);
    check(where, 'もうウォッチしている案件は、行を出さずに、そう言う', (await flat('#v-watch .w-draft-m')) === `題に「${law}」がある案件は、もうウォッチしています。次の段階に進んだときに、ウォッチとホームに出します。`, await flat('#v-watch .w-draft-m'));
    await page.click('#v-watch .w-draft button:has-text("やめる")');
    await say(`${law}の補助金が出たら教えて`);
    check(where, '補助金を待つ頼みでは、案件を出さない', (await page.locator('#v-watch .w-draft-m').count()) === 0, undefined);
    await done();
  }
}

module.exports = { walk, sizes, offer, track, draft, cutoffDays, calls, cutoffs, cutoffChips, midnight, noFile, notHere, stages, stopped, late, lateStand, hold, reveal, moved, undo, undoSeen, matches, unread, laws, tabOrder, pressWords, others, news, wait };
