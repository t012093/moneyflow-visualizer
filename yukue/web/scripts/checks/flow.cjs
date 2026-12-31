/*
 * 部分「flow」：お金の流れ（全体の図・項目のページ・単位・表・年ごとの金額・アドレス）。
 * どのページかはアドレスだけで決まる：#flow（全体）、#flow/<使いみち・内訳・財源の id>。数と文は、予算のファイルから作ったもの
 * （shared/flow.cjs の factsOf）とくらべる。
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { STEP } = require('../lib/steps.cjs');
const { BASE, SHOTS, SIZES, check, pickByTheme } = require('../lib/kit.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { cutoffCase, openCutoff } = require('./shared/cutoffs.cjs');
const { drawnProblems, drawnYears, factsOf, headOf, lineProblems, linesOf, riverOf, strip, tableOf, trunkOf, yearsOf } = require('./shared/flow.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');

/** 金額の見かた（ボタンの印 → 画面のことば） */
const UNITS = [['cho', '兆円・億円'], ['pc', '国民1人あたり'], ['man', '予算1万円のうち']];
/** その項目（name。全体は「お金の流れ」）のページになるまで待つ */
const shown = (page, hash, name) =>
  page.waitForFunction(
    ([hash, name]) => decodeURIComponent(location.hash) === hash && (document.querySelector('#v-flow h1')?.textContent ?? '').replace(/[\s\u200b]+/g, '').startsWith(name),
    [hash, strip(name)],
    { timeout: 8000 }
  );
const setHash = (page, hash) => page.evaluate(h => (location.hash = h), hash);
/** 金額の見かたを変え、押したボタンの印が変わるまで待つ */
const pressUnit = async (page, v) => {
  await page.click(`#v-flow .mn-units [data-v="${v}"]`);
  await page.waitForSelector(`#v-flow .mn-units [data-v="${v}"][aria-pressed="true"]`);
};
/** フォーカスのある所（リンクなら行き先、ほかは名前） */
const focused = page => page.evaluate(() => document.activeElement?.getAttribute('href') ?? document.activeElement?.tagName ?? '');
/** フォーカスが見出し（h1）に移るまで待つ。移らなければ false */
const onHeading = page => page.waitForFunction(() => document.activeElement?.tagName === 'H1', null, { timeout: 5000 }).then(() => true, () => false);
/** フォーカスが、その行き先のリンクにもどり、見えている高さの中にあるまで待つ。もどらなければ false */
const backOn = (page, href) =>
  page
    .waitForFunction(
      href => {
        const el = document.activeElement;
        const r = el?.getBoundingClientRect();
        return el?.getAttribute('href') === href && r.bottom > 0 && r.top < innerHeight;
      },
      href,
      { timeout: 5000 }
    )
    .then(() => true, () => false);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** お金の流れ：全体の図 → 使いみち → 内訳 → 戻る・進む → キーボード → 金額の見かた → 項目を指すアドレス・知らない項目のアドレス */
async function walk(v) {
  const { where, data, isOverlay, go, noOverflow, text, count, hashNow, shot, closeDock, scheme } = v;
  const page = await v.open();
  const F = factsOf(data.budget);
  const { src, use } = data.budget;
  await go('flow');
  await shown(page, '#flow', 'お金の流れ');

  /* ---------- 全体の図 ---------- */
  const river = await riverOf(page);
  check(where, '全体の図：財源の名前と金額（予算のファイルの並びと数）', same(river.src, src.map(s => ({ name: strip(s.short || s.name), amount: F.official(s) }))), river.src);
  check(where, '全体の図：使いみちの名前・金額・行き先', same(river.use.map(u => [u.href, u.name, u.amount]), use.map(u => [`#flow/${u.id}`, strip(u.name), F.official(u)])), river.use);
  check(where, '全体の図：真ん中に、国の予算の合計', river.total === F.official(data.budget.fy), river.total);
  check(
    where,
    '全体の図：使いみちの下に、前年度からの増減（読み上げでは、全体の割合も）',
    use.every((u, i) => river.use[i] && river.use[i].note.startsWith(`全体の${F.shareOfAll(u)}`) && (!F.changeOf(u) || F.changeOf(u).table.startsWith(river.use[i].note.split('前年度から')[1] || '？'))),
    river.use.map(u => u.note)
  );
  const inks = await page.locator('#v-flow .fl-river path[class^="k"]').evaluateAll(ps => ps.map(p => [getComputedStyle(p).stroke, getComputedStyle(p).fill]));
  check(where, '図の線の色は CSS の変数から決まる（黒や無色にならない。塗らない）', inks.length > 0 && inks.every(([s, f]) => s !== 'none' && s !== 'rgb(0, 0, 0)' && f === 'none'), inks.slice(0, 4));
  check(where, '「サンプル」ということばを出さない', !/サンプル|sample/i.test(await page.locator('#v-flow').innerText()), undefined);
  check(where, '長い説明（続き・年度ごとの金額・資料の中の場所・数字の扱い）は、どれもたたんである', (await count('#v-flow .k-fold-t[aria-expanded="false"]')) >= 3 && (await count('#v-flow .k-fold-t[aria-expanded="true"]')) === 0, undefined);
  await noOverflow('flow');
  await shot('flow');

  /* ---------- 使いみちのページ ---------- */
  const first = use[0];
  await page.locator(`#v-flow a.fl-use[href="#flow/${first.id}"]`).click();
  await shown(page, `#flow/${first.id}`, first.name);
  check(where, '図の使いみちを押すと、そのページ。いちばん上から見え、フォーカスは見出しに', (await onHeading(page)) && (await page.evaluate(() => scrollY)) === 0, await focused(page));
  // 上から：名前 → 金額 → 説明と割合 → 内訳 → 推移 → 表と出典 → 関連する動き
  const order = await page.evaluate(() =>
    ['h1', '.mn-big', '.mn-facts', '.fl-branch h3', '#fl-years', '#fl-table', '.mn-notes a', '#fl-links'].map(sel => {
      const el = document.querySelector(`#v-flow ${sel}`);
      return el ? [...document.querySelectorAll('#v-flow *')].indexOf(el) : -1;
    })
  );
  check(where, '使いみちのページの順（名前・金額・割合・内訳・推移・表・出典・関連する動き）', order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), order);
  let head = await headOf(page);
  check(where, '使いみちの見出しに、正式な名前を添える', head.name === strip(first.name) && (first.long === first.name || first.long.startsWith(`${first.name}（`) || head.term === `（${strip(first.long)}）`), head);
  check(where, '金額を大きく、全体の割合と1人あたりを添える', head.big === F.official(first) && head.facts.startsWith(`国の予算の${F.shareOfAll(first)}、1人あたり${F.perHead(first)}です。`), head.facts);
  const firstSrc = F.sourceById.get(first.exact ? first.exact.src : first.src);
  const link = page.locator(`#v-flow .mn-notes a[href="${firstSrc && firstSrc.url}"]`).first();
  check(where, '出典：資料の名前のリンク（新しいタブ）', !!firstSrc && (await link.count()) === 1 && (await link.getAttribute('target')) === '_blank' && strip(await link.innerText()).startsWith(strip(firstSrc.name)), firstSrc && firstSrc.id);
  const places = page.locator('#fl-table .k-fold-t', { hasText: '資料の中の場所' });
  await places.click();
  await page.waitForSelector('#fl-table .mn-srcs');
  check(where, '出典：たたんだ所に、資料の中の場所', strip(await text('#fl-table .mn-srcs')).includes(strip(first.exact.where)), first.exact.where);
  const drill = F.partsOf(first);
  let trunk = await trunkOf(page);
  check(where, '内訳の図：内訳の名前を省かずに、金額と行き先といっしょに', same(trunk.map(r => [r.href, r.name, r.amount]), drill.map(i => [`#flow/${i.id}`, strip(i.name), F.official(i)])), trunk.map(r => r.name));
  await noOverflow('flow（使いみち）');
  await shot('flowuse');

  /* ---------- 内訳のページ ---------- */
  const withCats = drill.find(i => F.catsOf(i).length);
  const partLink = `#flow/${withCats.id}`;
  await page.locator(`#v-flow .fl-trunk h3 a[href="${partLink}"]`).click();
  await shown(page, partLink, withCats.name);
  check(where, '内訳を押すと、そのページ。いちばん上から見え、フォーカスは見出しに', (await onHeading(page)) && (await page.evaluate(() => scrollY)) === 0, await focused(page));
  head = await headOf(page);
  check(where, '内訳のページ：いまいる場所（国の予算 → 使いみち → 内訳）と、それぞれの金額', same(head.up, [['#flow', `国の予算${F.official(data.budget.fy)}`], [`#flow/${first.id}`, `${strip(first.name)}${F.official(first)}`]]) && head.here === strip(withCats.name), head.up);
  check(where, '内訳のページ：使いみちの中の割合・国の予算の中の割合・1人あたり', head.facts.startsWith(`${strip(first.name)}の中の${F.shareInUse(withCats, first)}、国の予算の${F.shareOfAll(withCats)}、1人あたり${F.perHead(withCats)}です。`), head.facts);
  trunk = await trunkOf(page);
  check(
    where,
    '内訳のページ：同じ使いみちの内訳が並び、いま見ている項目だけに印と色。どれにも、使いみちの中の割合',
    same(trunk.map(r => [r.id, r.on, r.here, r.href]), drill.map(i => [i.id, i.id === withCats.id, i.id === withCats.id ? 'いま見ている項目' : '', i.id === withCats.id ? null : `#flow/${i.id}`])) &&
      trunk.every((r, k) => r.desc === `${strip(first.name)}の中の${F.shareInUse(drill[k], first)}`),
    trunk
  );
  await page.waitForSelector(`#fl-pj-${withCats.id} .cats-head, #fl-pj-${withCats.id} .cats.is-failed`, { timeout: 20000 });
  // 主要経費の名前は、たたんだ説明（数え方のちがい）と、すべて見るリンクにある
  await page.locator(`#fl-pj-${withCats.id} .cats-fold .k-fold-t`).click();
  const note = await page.locator(`#fl-pj-${withCats.id} .cats-note`).innerText();
  check(where, '主要経費のある内訳には、その区分の事業の一覧', (await count(`#fl-pj-${withCats.id} .cats-list a.cats-row`)) >= 1 && F.catsOf(withCats).every(c => strip(note).includes(`「${strip(c)}」`)), note);
  check(where, '内訳のページには、年ごとの図を出さない（年ごとの数が公表されていない）', (await count('#fl-years')) === 0, undefined);
  const itemSrc = F.sourceById.get(withCats.exact ? withCats.exact.src : withCats.src);
  check(where, '内訳の出典：資料のリンク', !!itemSrc && (await count(`#fl-origin a.srcl[href="${itemSrc.url}"][target="_blank"]`)) >= 1, itemSrc && itemSrc.id);
  await noOverflow('flow（内訳）');
  await shot('flowdrill');

  /* ---------- 戻る・進む・いまいる場所 ---------- */
  await page.goBack();
  await shown(page, `#flow/${first.id}`, first.name);
  check(where, '「戻る」で内訳から使いみちのページに。押したリンクにフォーカスがもどり、見えている', await backOn(page, partLink), await focused(page));
  await page.goBack();
  await shown(page, '#flow', 'お金の流れ');
  check(where, 'もう一度「戻る」と、全体の図に。押した使いみちにフォーカスがもどり、見えている', await backOn(page, `#flow/${first.id}`), await focused(page));
  await page.goForward();
  await page.waitForFunction(id => location.hash === `#flow/${id}`, first.id);
  await page.goForward();
  await shown(page, partLink, withCats.name);
  check(where, '「進む」で、また内訳のページ', (await hashNow()) === partLink, await hashNow());
  await page.locator('#v-flow nav[aria-label="いまいる場所"] a').nth(1).click();
  await shown(page, `#flow/${first.id}`, first.name);
  await page.locator('#v-flow nav[aria-label="いまいる場所"] a').first().click();
  await shown(page, '#flow', 'お金の流れ');
  check(where, '「いまいる場所」のリンクで、使いみち、国の予算の全体へ', (await hashNow()) === '#flow', await hashNow());

  /* ---------- 主要経費のない内訳・財源・ほかの使いみち ---------- */
  // 主要経費のない内訳（国債費）には、事業の一覧を出さない。同じ使いみちの内訳どうしは、図のリンクで移れる
  const second = use.find(u => F.partsOf(u).filter(i => !F.catsOf(i).length).length > 1);
  await page.locator(`#v-flow a.fl-use[href="#flow/${second.id}"]`).click();
  await shown(page, `#flow/${second.id}`, second.name);
  for (const it of F.partsOf(second).filter(i => !F.catsOf(i).length).slice(0, 2)) {
    await page.locator(`#v-flow .fl-trunk h3 a[href="#flow/${it.id}"]`).click();
    await shown(page, `#flow/${it.id}`, it.name);
    check(where, `主要経費のない内訳（${it.name}）には事業の一覧を出さない`, (await count('#v-flow .cats, #v-flow .mn-pj')) === 0, undefined);
  }
  check(where, '「ほかの使いみち」：すべての使いみちへのリンク。この内訳の使いみちに印', same(await page.locator('#fl-others li a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('aria-current')])), use.map(u => [`#flow/${u.id}`, u.id === second.id ? 'true' : null])), undefined);
  // 財源の名前は、図の線とは別の所にも：表の行から開く
  await setHash(page, 'flow');
  await shown(page, '#flow', 'お金の流れ');

  /* ---------- キーボード ---------- */
  const third = use[2];
  await page.locator(`#v-flow a.fl-use[href="#flow/${use[1].id}"]`).focus();
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => ({ href: document.activeElement.getAttribute('href'), outline: getComputedStyle(document.activeElement).outlineStyle, w: parseFloat(getComputedStyle(document.activeElement).outlineWidth) }));
  check(where, 'Tab で次の使いみちへ進み、フォーカスの枠が見える', ring.href === `#flow/${third.id}` && ring.outline !== 'none' && ring.w >= 2, ring);
  await page.keyboard.press('Enter');
  await shown(page, `#flow/${third.id}`, third.name);
  check(where, 'Enter で、その使いみちのページ', (await hashNow()) === `#flow/${third.id}`, await hashNow());
  await page.goBack();
  await shown(page, '#flow', 'お金の流れ');

  /* ---------- 金額の見かた・表 ---------- */
  const everyAmount = async unit => {
    const f = F.inUnit[unit];
    const r = await riverOf(page);
    const t = await tableOf(page);
    return {
      river: same([...r.src, ...r.use].map(x => x.amount), [...src, ...use].map(f)) && r.total === f(data.budget.fy),
      table: same(t.rows.map(x => x.amount), [...src, data.budget.fy, ...use].map(f)),
      seen: [r.src[0], r.use[0], r.total, t.rows[0] && t.rows[0].amount]
    };
  };
  for (const [unit, word] of [UNITS[1], UNITS[2], UNITS[0]]) {
    await pressUnit(page, unit);
    const got = await everyAmount(unit);
    check(where, `金額の見かた：「${word}」で、図の財源・使いみち・真ん中の合計と、表の金額が、どれも変わる`, got.river && got.table && strip(await text(`#v-flow .mn-units [data-v="${unit}"]`)) === word, got);
    // 表のほかの列（増減・割合・1人あたりか金額）と、太い線の長さ
    const sheet = await tableOf(page);
    const lines = [...src, data.budget.fy, ...use];
    const off = sheet.rows.filter((r, i) => {
      const x = lines[i];
      const c = x && F.changeOf(x);
      return !x || r.change !== (c ? c.table : '—') || r.cells['国の予算の'] !== F.shareOfAll(x) || r.cells[unit === 'pc' ? '金額' : '1人あたり'] !== (unit === 'pc' ? F.official(x) : F.perHead(x));
    });
    check(where, `全体の表：「${word}」でも、増減・割合・1人あたり（1人あたりを見ているときは金額）は、予算のファイルのとおり`, sheet.rows.length === lines.length && !off.length, off);
    const bars = sheet.rows.map((r, i) => ({ name: r.name, bar: r.bar, x: lines[i] })).filter(r => r.x !== data.budget.fy);
    const bent = bars.filter(r => !r.bar || Math.abs(r.bar / bars[0].bar - F.okuOf(r.x) / F.okuOf(src[0])) >= 0.02).map(r => [r.name, r.bar]);
    check(where, `全体の表：「${word}」でも、太い線の長さは、金額に比例する`, bars.length === src.length + use.length && !bent.length, bent);
    check(where, `金額の見かた：「${word}」でも、使いみちの名前の下の増減が何とのちがいかを、図の説明が1回だけ言う`, strip(await text('#v-flow .mn-cap')).split('名前の下の+と−は、前年度の当初予算とのちがいです。').length === 2, await text('#v-flow .mn-cap'));
    check(where, `金額の見かた：「${word}」の数え方の説明（兆円は、数字だけの出どころの単位）が、図のそばに出る`, unit === 'cho' ? (await text('#v-flow .mn-cap')).includes('単位は兆円です。') && !/総人口|割った|1万円のうち/.test(await text('#v-flow .mn-cap')) : (await text('#v-flow .mn-cap')).includes(unit === 'pc' ? '1人あたり' : '1万円'), await text('#v-flow .mn-cap'));
    // 真ん中の合計は、池の中におさまり、となりの文字に重ならない
    const total = await page.evaluate(() => {
      const box = el => el.getBoundingClientRect();
      const t = box(document.querySelector('#v-flow .fl-total'));
      const pond = box(document.querySelector('#v-flow .fl-river .fl-deep'));
      return { left: t.left - pond.left, right: pond.right - t.right };
    });
    check(where, `金額の見かた：「${word}」でも、真ん中の合計は池の中におさまる`, total.left >= 0 && total.right >= 0, total);
    await noOverflow(`flow（${word}）`);
  }
  const table = await tableOf(page);
  check(where, '表：財源・一般会計・使いみちの順に1項目1行。どの行の名前からも、その項目のページへ', same(table.groups, ['財源（どこから）', '一般会計', '使いみち（どこへ）']) && same(table.rows.map(r => r.href), [...src.map(s => `#flow/${s.id}`), null, ...use.map(u => `#flow/${u.id}`)]), table.groups);
  const known = new Set([...F.sourceById.values()].map(s => s.url));
  check(where, '表：どの行にも出典の番号（新しいタブで資料を開く）', table.rows.every(r => r.refs.length > 0 && r.refs.every(([h, t]) => known.has(h) && t === '_blank')), table.rows.filter(r => !r.refs.length).map(r => r.name));
  await page.locator(`#fl-table tbody th > a[href="#flow/${src[0].id}"]`).click();
  await shown(page, `#flow/${src[0].id}`, src[0].name);
  check(where, '表の行の名前（財源）を押すと、その財源のページ', (await headOf(page)).big === F.official(src[0]), await hashNow());

  /* ---------- 項目を指すアドレスで来たとき ---------- */
  const deep = use[use.length - 2];
  const deepItem = F.partsOf(deep)[0];
  await page.goto('about:blank');
  await page.goto(`${BASE}#flow/${deepItem.id}`);
  await shown(page, `#flow/${deepItem.id}`, deepItem.name);
  const top = await page.evaluate(() => {
    const r = document.querySelector('#v-flow h1').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, h: innerHeight, y: scrollY };
  });
  check(where, '直接のアドレス：その内訳のページが開き、名前が最初の画面に見える', top.top >= 0 && top.bottom <= top.h && top.y === 0, top);
  check(where, '直接のアドレス：ページの題も、その項目', strip(await page.title()).startsWith(strip(deepItem.name)), await page.title());
  // 読み込み直して、知らない項目のアドレスで開く
  await page.goto('about:blank');
  await page.goto(BASE + '#flow/zzz-unknown');
  await page.waitForSelector('#v-flow .nh-line');
  // 知らない項目のアドレスは、上に「図にありません」の1行。下は国の予算の全体で、アドレスは書きかえない（黙って別の項目にしない）
  check(
    where,
    '知らない項目のアドレス：上に1行、下は国の予算の全体、アドレスはそのまま',
    strip(await text('#v-flow .nh-line')).startsWith('この項目は、お金の流れの図にありません。') && (await headOf(page)).name === 'お金の流れ' && (await hashNow()) === '#flow/zzz-unknown',
    await hashNow()
  );
  if (isOverlay) await closeDock();
  // 図で項目をえらぶと、アドレスはその項目になり、1行は消える
  await page.locator(`#v-flow a.fl-use[href="#flow/${use[1].id}"]`).click();
  await shown(page, `#flow/${use[1].id}`, use[1].name);
  check(where, '知らない項目のアドレス：図からえらぶと、アドレスはその項目になり、1行は消える', (await count('#v-flow .nh-line')) === 0, await hashNow());
  void scheme;
}

/** 新しい文脈とページ。コンソールのエラーと警告を控える。終わりは done() */
async function openPlain(R, where, width, height = 900) {
  console.log(`\n== ${where} ==`);
  const context = await R.browser.newContext({ viewport: { width, height }, locale: 'ja-JP' });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && (m.location().url || '').startsWith(BASE)) errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { page, done };
}

/**
 * どの項目（使いみち・内訳・財源）のページも：名前が1つの見出しで、金額（3つの見かた）・割合・前年度からの増減・出典が、予算のファイルのとおり。
 * 前のページでえらんだ金額の見かたは、次のページでもそのまま。図の線の数・表の数・年ごとの数も、同じファイルから数えたものと合う。
 */
async function everyItem(R) {
  const F = factsOf(R.data.budget);
  const { src, use, fy } = R.data.budget;
  for (const width of [1440, 768, 390]) {
    const where = `どの項目のページも/${width}`;
    const { page, done } = await openPlain(R, where, width);
    await page.goto(BASE + '#flow');
    await shown(page, '#flow', 'お金の流れ');
    const bad = { head: [], amount: [], facts: [], unit: [], source: [], ways: [], parts: [], lines: [], words: [], table: [], sums: [], bars: [], years: [], drawn: [], later: [], yearTable: [], projects: [], wide: [] };
    const put = (k, id, got) => bad[k].push({ id, got });

    // 全体の図の線の数：1つの項目の線は、財源の側と使いみちの側で1回ずつ。細い画面では、使いみちの行の先の線も同じ数
    const riverUnit = F.totalOku >= 15e4 ? 1e4 : 1e3;
    const want = xs => xs.map(x => ({ id: x.id, oku: F.okuOf(x) }));
    const river = await linesOf(page, '#v-flow .fl-river svg g[data-of]');
    const rows = await linesOf(page, '#v-flow .fl-river .fl-row[data-of]');
    const only = (got, xs) => got.filter(g => xs.some(x => x.id === g.id));
    const mainArt = river.filter((g, i) => river.findIndex(x => x.id === g.id) === i);
    check(where, '全体の図：財源の線の数は、金額を線1本の金額で割った数', !lineProblems(only(mainArt, src), want(src), riverUnit, F.totalOku).length, lineProblems(only(mainArt, src), want(src), riverUnit, F.totalOku));
    check(where, '全体の図：使いみちの線の数も。行の先の線も、同じ数', !lineProblems(only(mainArt, use), want(use), riverUnit, F.totalOku).length && rows.every(r => same(r, mainArt.find(m => m.id === r.id))), { rows, mainArt });

    let unit = 'cho';
    for (const [n, it] of F.items.entries()) {
      const { id, kind, x } = it;
      await setHash(page, `flow/${id}`);
      if (!(await shown(page, `#flow/${id}`, x.name).then(() => true, () => false))) {
        put('head', id, await headOf(page));
        continue;
      }
      // 3つの見かたを順に。前のページで最後にえらんだものが、着いたときの見かた
      const rest = UNITS.map(u => u[0]).filter(u => u !== unit);
      const turns = [unit, ...(n % 2 ? rest : rest.reverse())];
      for (const u of turns) {
        if (u !== unit) await pressUnit(page, u);
        const h = await headOf(page);
        if (u === turns[0] && h.unit !== unit) put('unit', id, `${h.unit}（前のページで${unit}）`);
        unit = u;
        if (h.h1s !== 1 || h.name !== strip(x.name)) put('head', id, h);
        if (h.big !== F.inUnit[u](x)) put('amount', id, [u, h.big, F.inUnit[u](x)]);
        const c = F.changeOf(x);
        const words = [
          ...(u === 'cho' ? [] : [`金額は${F.official(x)}`]),
          ...(kind === 'item' ? [`${strip(it.use.name)}の中の${F.shareInUse(x, it.use)}`] : []),
          `国の予算の${F.shareOfAll(x)}`,
          `1人あたり${F.perHead(x)}`
        ].join('、');
        if (h.facts !== `${words}です。${c ? c.words : ''}`) put('facts', id, [h.facts, words, c && c.words]);
        const trunk = await trunkOf(page);
        const parts = F.partsOf(kind === 'item' ? it.use : x);
        if (kind !== 'src' && !same(trunk.map(r => [r.id, r.name, r.amount]), parts.map(p => [p.id, strip(p.name), F.inUnit[u](p)]))) put('parts', id, trunk.map(r => [r.name, r.amount]));
        if (kind === 'use') {
          const t = await tableOf(page);
          const line = (r, p, sum) =>
            r && r.amount === F.inUnit[u](p) && r.cells['国の予算の'] === F.shareOfAll(p) && r.cells[`${x.name}の`] === (sum ? '100.0%' : F.shareInUse(p, x)) &&
            r.cells[u === 'pc' ? '金額' : '1人あたり'] === (u === 'pc' ? F.official(p) : F.perHead(p)) && r.change === (F.changeOf(p) ? F.changeOf(p).table : '—') && r.href === (sum ? null : `#flow/${p.id}`);
          if (t.rows.length !== parts.length + 1 || !parts.every((p, i) => t.rows[i].name === strip(p.name) && line(t.rows[i], p, false)) || !line(t.rows[parts.length], x, true) || !t.rows[parts.length].sum) put('table', id, [u, t.rows]);
        }
      }

      // 出典：この項目の金額・増減の資料と、人口の資料
      const hrefs = await page.locator('#v-flow :is(.mn-notes, .mn-srcs) a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
      const need = [x.src, x.exact && x.exact.src].filter(Boolean).slice(-1).map(s => F.sourceById.get(s).url);
      if (!hrefs.length || !need.every(h => hrefs.includes(h))) put('source', id, { hrefs, need });
      const h = await headOf(page);
      if (h.up[0][0] !== '#flow' || h.here !== strip(x.name) || (kind === 'item' && h.up[1][0] !== `#flow/${it.use.id}`)) put('ways', id, h.up);

      // そのあとに成立した補正予算：国の予算全体の額で、この項目の金額には入っていないと言う
      const later = strip((fy.lifeNote || '').split('。')[0] + '。');
      if (/補正予算（[^）]*円/.test(later) && !h.cap.endsWith(`${later}これは国の予算全体の額で、このページの金額（当初予算）には入っていません。`)) put('later', id, h.cap);

      // 図の線の数と、その数え方の文
      if (kind !== 'src') {
        const u = kind === 'item' ? it.use : x;
        const parts = F.partsOf(u);
        const size = F.partUnit(u);
        const trunk = await trunkOf(page);
        const p = lineProblems(trunk, want(parts), size, F.okuOf(u));
        if (p.length) put('lines', id, p);
        const solid = trunk.reduce((s, r) => s + r.lines, 0);
        const dots = trunk.some(r => r.dashed);
        const n = parts.length < 10 ? `${parts.length}つ` : `${parts.length}個`;
        // 幹の線の数は、全体を四捨五入した数。描いてあるのがそれより多ければ、残りは幹のとなりに立つ点線で、その数も言う
        const k = Math.round(F.okuOf(u) / size);
        const beside = solid + trunk.reduce((s, r) => s + r.dashed, 0) - k;
        const one = `線1本が、およそ${F.unitWord(size)}です。`;
        const say = parts.length > 1 && beside > 0
          ? `${one}線${k}本と点線${beside}本が、${n}に分かれます。点線は、${F.unitWord(size)}に満たないものです。`
          : `${one}${parts.length > 1 && k > 1 ? `${k}本が${n}に分かれます。` : ''}${dots ? `${F.unitWord(size)}に満たないものは、点線1本です。` : ''}`;
        if (!h.cap.startsWith(say)) put('words', id, { cap: h.cap, say });
        if (kind === 'use') {
          // 内訳の金額を足すと、使いみちの金額（四捨五入の分だけちがってよい：1つの内訳につき、ファイルの桁の半分まで）
          const sum = parts.reduce((s, p2) => s + F.okuOf(p2), 0);
          const slack = parts.every(q => q.exact) ? parts.length * 0.5 + 0.5 : (parts.length + 1) * 50;
          if (Math.abs(sum - F.okuOf(x)) > slack) put('sums', id, [sum, F.okuOf(x)]);
          const t = await tableOf(page);
          if (!strip(await page.locator('#fl-table .mn-note').innerText()).includes('四捨五入しているので、足した数が合計と少しちがうことがあります。')) put('sums', id, '四捨五入の説明がない');
          if (!parts.every((q, i) => Math.abs(t.rows[i].bar - F.okuOf(q) / F.okuOf(x)) < 0.012)) put('bars', id, t.rows.map(r => r.bar));
        }
      } else if (!h.cap.startsWith('線1本が、およそ')) put('words', id, h.cap);

      // 年ごとの金額：書いてある数はデータの数、いちばん大きい年といちばん新しい年はいつも書く、書かない年の数も読み上げと表に
      const years = await yearsOf(page);
      if (!x.trend) {
        if (years.length) put('years', id, '年ごとの数が無いのに、図がある');
      } else {
        const f1 = n => n.toFixed(1);
        const max = x.trend.indexOf(Math.max(...x.trend));
        const ok =
          years.length === fy.years.length &&
          years.every((y, i) => y.outer.n === f1(fy.trend[i]) && y.inner.n === f1(x.trend[i]) && y.inner.shown === y.outer.shown && y.said.includes(forms.fyLabel(fy.years[i])) && y.said.includes(`${strip(x.name)}${f1(x.trend[i])}兆円`)) &&
          years[max].inner.shown && years[years.length - 1].inner.shown;
        if (!ok) put('years', id, years.map(y => [y.outer.n, y.inner.n, y.inner.shown]));
        const drawn = drawnProblems(await drawnYears(page), x.trend, fy.trend, riverUnit);
        if (drawn.length) put('drawn', id, drawn);
        await page.locator('#fl-years .k-fold-t', { hasText: '年度ごとの金額' }).click();
        await page.waitForSelector('#fl-years .mn-years');
        const cells = await page.locator('#fl-years .mn-years tbody tr').evaluateAll(rs => rs.map(r => [...r.children].map(c => c.textContent.replace(/\s+/g, '')).join()));
        if (!same(cells, x.trend.map((v, i) => `${F.yearFull(i)},${f1(v)}兆円`))) put('yearTable', id, cells);
      }

      // 事業の一覧：主要経費のある内訳だけ。どの内訳も同じ主要経費の使いみち（防衛）は、使いみちのページに1回だけ
      const pj = (await page.locator(`#fl-pj-${id}`).count()) ? 'list' : (await page.locator('#fl-pj button').count()) ? 'to-use' : 'none';
      if (pj !== F.projectsKind(it)) put('projects', id, [pj, F.projectsKind(it)]);
      const doc = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (doc[0] > doc[1]) put('wide', id, doc);
    }
    const all = `${F.items.length}件`;
    const say = (label, k) => check(where, label, bad[k].length === 0, bad[k].slice(0, 3));
    say(`${all}のどのアドレスも、その項目の名前が1つだけの見出しのページを開く`, 'head');
    say(`${all}のどのページも、大きな金額は、3つの見かた（兆円・億円／国民1人あたり／予算1万円のうち）でデータのとおり`, 'amount');
    say('割合・1人あたり・前年度の当初予算からの増減（千円の整数の差）の文', 'facts');
    say('前のページでえらんだ金額の見かたは、次のページでもそのまま', 'unit');
    say('金額の資料へのリンクがある', 'source');
    say('いまいる場所：国の予算（と、内訳では使いみち）へもどるリンク', 'ways');
    say('図の内訳の名前と金額は、どの見かたでもデータのとおり', 'parts');
    say('図の線の数は、内訳の金額を線1本の金額で割った数。1本に満たない内訳は、点線1本', 'lines');
    say('図の説明の、線1本の金額と本数は、図に描いた線の数', 'words');
    say('表の金額・増減・割合・1人あたりは、どの見かたでもデータのとおり（図と同じ数）。終わりに合計', 'table');
    say('内訳を足すと、使いみちの金額（四捨五入の分だけちがってよい）。そのことを、表の説明が言う', 'sums');
    say('表の太い線の長さは、合計の中の割合', 'bars');
    say('年ごとの図：書いてある数はデータの数。いちばん大きい年と、いちばん新しい年には、いつも数がある', 'years');
    say('年ごとの図：線の数は、どの年も、その年の金額を線1本の金額で割った数（0から数える）', 'drawn');
    say('金額の下で、補正予算の額は国の予算全体のもので、このページの金額には入っていないと言う', 'later');
    say('年ごとの図：数を書いていない年も、たたんだ「年度ごとの金額」の表にある', 'yearTable');
    say('事業の一覧は、主要経費のある内訳だけ（どの内訳も同じ主要経費の使いみちは、使いみちのページにまとめる）', 'projects');
    say('横にはみ出さない', 'wide');

    // 国の予算の全体の年ごとの図（いちばん大きい年は、いちばん新しい年とはかぎらない）
    await setHash(page, 'flow');
    await shown(page, '#flow', 'お金の流れ');
    const years = await yearsOf(page);
    const max = fy.trend.indexOf(Math.max(...fy.trend));
    const drawn = drawnProblems(await drawnYears(page), fy.trend, null, riverUnit);
    check(where, '国の予算の年ごとの図も：線の数は、どの年も、その年の金額を線1本の金額で割った数（0から数える）', drawn.length === 0, drawn);
    check(where, '国の予算の年ごとの図も：数はデータのとおりで、いちばん大きい年に数がある', years.length === fy.trend.length && years.every((y, i) => y.outer.n === fy.trend[i].toFixed(1)) && years[max].outer.shown && years[years.length - 1].outer.shown, years.map(y => [y.outer.n, y.outer.shown]));
    await done();
  }
}

/** ほかの画面から、お金の流れの項目へ来る道：どのリンクも、いまの予算にある項目を指し、押すとその項目のページが開く */
async function entrances(R) {
  const { data } = R;
  const F = factsOf(data.budget);
  const byId = new Map(F.items.map(i => [i.id, i]));
  const where = 'お金の流れへの入口';
  const { page, done } = await openPlain(R, where, 1440);
  const read = () => page.locator('main a[href^="#flow"]').evaluateAll(as => as.filter(a => a.getClientRects().length).map(a => a.getAttribute('href')));
  const search = F.items.find(i => i.kind === 'item');
  for (const [name, hash] of [['ホーム', 'home'], ['さがす', `search/${encodeURIComponent(search.x.name)}`], ['1件の事業（いまいる場所）', `project/${data.rs.projects[0].id}`], ['このサイトについて', 'about']]) {
    await page.goto(BASE + '#' + hash);
    await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
    await page.waitForSelector('main a[href^="#flow"]', { timeout: 10000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle');
    const hrefs = [...new Set(await read())];
    const ids = hrefs.map(h => decodeURIComponent(h.split('/')[1] || ''));
    check(where, `${name}：お金の流れへのリンクがあり、どれも、いまの予算にある項目（か、全体）を指す`, hrefs.length > 0 && ids.every(id => !id || byId.has(id)), hrefs);
    if (hash.startsWith('search')) check(where, 'さがす：内訳の名前でさがすと、その内訳のページへのリンク', ids.includes(search.id), ids);
    const wrong = [];
    for (const id of ids) {
      await page.goto(BASE + '#' + hash);
      const a = page.locator(`main a[href="#flow${id ? `/${id}` : ''}"]:visible`).first();
      await a.click({ timeout: 10000 }).then(() => shown(page, `#flow${id ? `/${id}` : ''}`, id ? byId.get(id).x.name : 'お金の流れ')).catch(e => wrong.push([id, String(e).slice(0, 120)]));
    }
    check(where, `${name}：押すと、その項目のページが開く`, wrong.length === 0, wrong);
  }
  // 政策の動きの、要点のある1件のボタン：その動きの分野の、使いみちのページへ（データに無ければ、作った動きで）
  const ofUse = x => !!x.qa && !x.noise && data.budget.use.some(y => y.theme === x.theme);
  let u = cases.real(data.updates.items.find(ofUse) || null);
  if (!u) {
    const made = cases.humanQaUpdate(data);
    u = { ...made.item, theme: data.budget.use[0].theme };
    await page.route('**/data/updates/latest.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...data.updates, items: [u, ...data.updates.items] }) }));
    await page.goto('about:blank');
  }
  const use = u && data.budget.use.find(y => y.theme === u.theme);
  await page.goto(`${BASE}#updates/${encodeURIComponent(u.id)}`);
  await page.locator(`[id="up-${u.id}"] button`, { hasText: 'お金の流れ' }).click();
  check(where, '政策の動きの1件：「お金の流れで見る」で、その分野の使いみちのページが開く', await shown(page, `#flow/${use.id}`, use.name).then(() => true, () => false), await page.evaluate(() => location.hash));
  await done();
}

/** 関連する動きと制度：文の件数は行の数で、どの行も、いまあるデータの1件を開く。選び方は画面とは別に書いた決まり（kit.cjs の pickByTheme）と同じ */
async function related(R) {
  const { data, today } = R;
  const F = factsOf(data.budget);
  const ups = new Map(data.updates.items.map(u => [u.id, u]));
  const progs = new Map(data.programs.map(p => [p.id, p]));
  for (const width of [1440, 390]) {
    const where = `関連する動きと制度/${width}`;
    const { page, done } = await openPlain(R, where, width);
    await page.goto(BASE + '#flow');
    const bad = { count: [], pick: [], aids: [], link: [], wide: [] };
    const rowsNow = () =>
      page.evaluate(() => {
        const list = sel => [...document.querySelectorAll(`#fl-links ${sel} li h4 a`)].map(a => ({ id: decodeURIComponent(a.getAttribute('href').split('/')[1]), view: a.getAttribute('href').split('/')[0], name: (a.firstChild?.parentElement.textContent ?? '').replace(/[\s\u200b]+/g, '') }));
        return { note: (document.querySelector('#fl-links .mn-note')?.textContent ?? '').replace(/[\s\u200b]+/g, ''), title: (document.querySelector('#fl-links h2')?.textContent ?? '').replace(/[\s\u200b]+/g, ''), all: document.querySelector('#fl-links .mn-note a')?.getAttribute('href') ?? null, moves: list('.is-moves'), aids: list('.is-aids'), lines: document.querySelectorAll('#fl-links .mn-into i').length };
      });
    for (const it of [{ id: '', kind: 'whole', x: { name: 'お金の流れ' } }, ...F.items]) {
      const hash = it.id ? `#flow/${it.id}` : '#flow';
      await setHash(page, hash.slice(1));
      await shown(page, hash, it.x.name);
      const u = it.kind === 'item' ? it.use : it.kind === 'use' ? it.x : null;
      const theme = u ? u.theme : 'whole';
      const about = u ? strip(u.name) : '国の予算';
      const max = it.kind === 'use' ? 6 : 2;
      const got = await rowsNow();
      // 目立つものを max 件（いまの動きを先に、重要度の順）えらび、新しい順に並べる
      const want = [...pickByTheme(data.updates.items, theme, max, today)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).map(x => x.id);
      if (!same(got.moves.map(m => m.id), want)) bad.pick.push([it.id, got.moves.map(m => m.id), want]);
      const n = [got.moves.length && `動きを${got.moves.length}件`, got.aids.length && `制度を${got.aids.length}件`].filter(Boolean).join('と、');
      if (n ? !got.note.startsWith(`${about}に関係する${n}、載せています。線1本が1件です。`) || got.lines !== got.moves.length + got.aids.length : got.note) bad.count.push([it.id, got.note, n, got.lines]);
      // 制度：使いみちのページだけ。同じ分野の制度で、データにあるもの。「使える制度」と言うのは、受付の終わったものが無いときだけ
      const pool = data.programs.filter(p => p.theme === theme);
      const over = p => p.status === 'closed' || (p.deadline && p.deadline < today);
      const ok = it.kind === 'use' ? got.aids.length === Math.min(6, pool.filter(p => !over(p) && p.status !== 'soon').length || pool.length) || got.aids.length > 0 : got.aids.length === 0;
      if (!ok || got.aids.some(a => !progs.has(a.id) || progs.get(a.id).theme !== theme) || (/使える制度/.test(got.title) && got.aids.some(a => over(progs.get(a.id)))) || new Set(got.aids.map(a => a.id)).size !== got.aids.length) bad.aids.push([it.id, got.title, got.aids]);
      if (got.moves.some(m => !ups.has(m.id) || m.view !== '#updates') || got.aids.some(a => a.view !== '#find')) bad.link.push([it.id, got.moves, got.aids]);
    }
    check(where, 'どのページも：文の件数（動きN件と、制度N件）と線の数は、並んでいる行の数', bad.count.length === 0, bad.count.slice(0, 3));
    check(where, 'どのページも：動きは、その分野の目立つもの（使いみちは6件、ほかは2件まで）を、新しい順に', bad.pick.length === 0, bad.pick.slice(0, 3));
    check(where, '制度は使いみちのページだけに、その分野のもの。「使える制度」の中に、受付の終わったものは無い', bad.aids.length === 0, bad.aids.slice(0, 3));
    check(where, 'どの行のリンクも、データにある動きか制度を指す', bad.link.length === 0, bad.link.slice(0, 3));
    // 1つの使いみちで、行を全部押してみる。戻ると、押した行に
    const u = data.budget.use.find(x => data.programs.some(p => p.theme === x.theme) && data.updates.items.some(i => !i.noise && i.theme === x.theme));
    await setHash(page, `flow/${u.id}`);
    await shown(page, `#flow/${u.id}`, u.name);
    const { moves, aids } = await rowsNow();
    const wrong = [];
    for (const row of [...moves, ...aids]) {
      const href = await page.locator('#fl-links h4 a').evaluateAll((as, id) => as.map(a => a.getAttribute('href')).find(h => decodeURIComponent(h.split('/')[1]) === id), row.id);
      await page.locator(`#fl-links h4 a[href="${href}"]`).click();
      const want = row.view === '#updates' ? `[id="up-${row.id}"] :is(.up-h, .chg-t)[aria-expanded="true"]` : `[id="prog-${row.id}"]`;
      if (!(await page.waitForSelector(want, { timeout: 8000 }).then(() => true, () => false))) wrong.push([row.id, 'その1件が開かない']);
      await page.goBack();
      await shown(page, `#flow/${u.id}`, u.name);
      if (!(await backOn(page, href))) wrong.push([row.id, '戻ったときの所', await focused(page)]);
    }
    check(where, `${u.name}のページ：どの行を押しても、その1件が開き、「戻る」で押した行にもどる`, moves.length > 0 && aids.length > 0 && wrong.length === 0, wrong);
    await page.locator('#fl-links .mn-note a').click();
    await page.waitForSelector('section.view[data-view="updates"]');
    const cards = await page.locator('[id^="up-"] .up-h').count();
    check(where, `${u.name}のページ：「動きをすべて見る」で、その分野の動きの一覧`, cards > 0 && (await page.evaluate(() => decodeURIComponent(location.hash))).includes(u.theme), await page.evaluate(() => location.hash));
    await done();
  }
}

/** 「AIに聞く」：質問に、見ている項目の名前が入り、答えはその項目の金額で、ページは動かない */
async function ask(R) {
  const { data } = R;
  const F = factsOf(data.budget);
  for (const width of [1440, 390]) {
    const where = `お金の流れの「AIに聞く」/${width}`;
    const { page, done } = await openPlain(R, where, width);
    await page.goto(BASE + '#flow');
    // 分野の補助金を待ち受けると、ボタンが1行の知らせにかわる。となりの「AIに聞く」は、形がかわらず、その行とまっすぐ並ぶ
    const themed = data.budget.use.find(u => u.theme && u.theme !== 'debt');
    await setHash(page, `flow/${themed.id}`);
    await shown(page, `#flow/${themed.id}`, themed.name);
    const acts = page.locator('#v-flow .mn-acts');
    const askBox = () => acts.getByRole('button', { name: 'AIに聞く' }).evaluate(b => [b.offsetWidth, b.offsetHeight].join('x'));
    const box = await askBox();
    await acts.getByRole('button', { name: 'この分野の補助金を待ち受ける' }).click();
    await acts.locator('.w-stand').waitFor();
    const off = await acts.evaluate(e => {
      const [say, b] = ['.w-stand', '.btn'].map(q => e.querySelector(q).getBoundingClientRect());
      return b.left > say.right ? Math.round(Math.abs(say.top + say.bottom - b.top - b.bottom) / 2) : null;
    });
    check(where, '分野の補助金を待ち受けたあとも、「AIに聞く」のボタンは同じ形で、待ち受けの行とまっすぐ並ぶ', (await askBox()) === box && (width >= STEP.dock ? off !== null && off <= 2 : off === null), { box, after: await askBox(), off });
    // 広い画面では、使いみちと財源を全部と、使いみちごとに内訳を1つ（どの内訳の答えも、文は chat/local-budget.test.ts が見る）。
    // 電話の幅では、それぞれ1つ。どちらでも、使いみちと同じ名前の内訳（質問の文だけでは、使いみちと見分けられない）
    const twins = F.items.filter(i => i.kind === 'item' && i.x.name === i.use.name);
    const kinds = ['use', 'src', 'item'].map(k => F.items.filter(i => i.kind === k && !twins.includes(i)));
    const firstPart = kinds[2].filter((i, n, all) => all.findIndex(x => x.use === i.use) === n);
    const bad = [];
    const items = width >= STEP.dock ? [...kinds[0], ...kinds[1], ...firstPart, ...twins] : [...kinds.map(k => k[0]), ...twins];
    for (const it of items) {
      await setHash(page, `flow/${it.id}`);
      await shown(page, `#flow/${it.id}`, it.x.name);
      const before = await page.locator('.dock .msg.user').count();
      await page.locator('#v-flow .mn-acts button', { hasText: 'AIに聞く' }).click();
      await page.waitForFunction(n => document.querySelectorAll('.dock .msg.user').length > n, before, { timeout: 8000 });
      await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
      const q = strip(await page.locator('.dock .msg.user .bub').last().innerText());
      const a = strip(await page.locator('.dock .msg.ai .bub').last().innerText());
      const at = decodeURIComponent(await page.evaluate(() => location.hash));
      // 使いみちの答えは、見出しに添えた正式な名前（文教及び科学振興費）で言ってよい。
      // 内訳の答えは、使いみちの中の割合も言う（使いみちと同じ名前の内訳を、使いみちと取りちがえない）
      const right = q.includes(strip(it.x.name)) && [it.x.name, it.x.long || it.x.name].some(n => a.includes(strip(n))) && a.includes(F.official(it.x)) && (it.kind !== 'item' || a.includes(F.shareInUse(it.x, it.use)));
      if (!right || at !== `#flow/${it.id}`) bad.push([it.id, q, a.slice(0, 120), at]);
      if (width < STEP.dock) {
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }
    }
    check(where, `${items.length}件のページで：質問にその項目の名前、答えにその項目の名前と金額（内訳は、使いみちの中の割合も）。見ているページは変わらない`, bad.length === 0, bad.slice(0, 3));
    await done();
  }
}

/** 関連する動きの行：題（札は除く）・AIの札・受付の状態の札・段階か締切の文と、途中で折れたもの（.nb） */
const readMoves = page =>
  page.locator('#fl-links .is-moves li').evaluateAll(ls => {
    const flat = s => (s ?? '').replace(/[\s\u200b]+/g, '');
    return ls.map(li => {
      const a = li.querySelector('h4 a').cloneNode(true);
      const ai = !!a.querySelector('.up-ai');
      for (const t of a.querySelectorAll('.up-ai')) t.remove();
      const st = li.querySelector('.mn-st');
      const nws = [...(st?.querySelectorAll('.up-nw') ?? [])];
      return { t: flat(a.textContent), ai, m: flat(st?.textContent), chips: [...(st?.querySelectorAll('.st') ?? [])].map(c => flat(c.textContent)), dates: nws.length, broken: nws.filter(s => s.getClientRects().length !== 1).map(s => s.textContent) };
    });
  });

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：使いみちのページの、動きの行 */
async function calls(R) {
  const { data } = R;
  for (const size of SIZES) {
    const { where, page, go, dayAt, dl, AI_T, CLOSED_T, syn, tour, done } = await openCalls(R, size);
    // お金の流れ：関連する動き（足した2件の分野の使いみち）
    // 段階の印は、政策の動き・ホームの行と同じ（状態の札と、締切の日付の1行）
    const use = data.budget.use.find(u => u.theme === syn[0].theme);
    await go(`flow/${use.id}`);
    await shown(page, `#flow/${use.id}`, use.name);
    if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
    const rows = await readMoves(page);
    // 足した2件は、この分野でいちばん目立つもの。並びは新しい順
    const rel = [rows.find(r => r.t === strip(AI_T)), rows.find(r => r.t === strip(CLOSED_T))];
    check(
      where,
      'お金の流れ：関連する動きにも、AIの札と、きょうの状態の札と日付（締切を過ぎたら「…は終了」と締め切られた日）',
      !!rel[0] && !!rel[1] &&
        rel[0].ai && rel[0].chips[0] === '意見募集中' && rel[0].m.includes(strip(`締切 ${dl(dayAt(3))}・あと3日`)) &&
        !rel[1].ai && rel[1].chips[0] === '公募は終了' && rel[1].m.includes(strip(`${dl(dayAt(-3))}で締め切られました`)) && !NOW_WORDS.test(rel[1].m),
      rows
    );
    await tour(`flow/${use.id}`, '#fl-links .is-moves li');
    await done();
  }
}

/** 公募の動きと、同じ公募の制度の、締切より前に済ませる手順の期限（checks/shared/cutoffs.cjs）：「関連する動き」の行 */
async function cutoffs(R) {
  const { u, p, use, runs } = cutoffCase(R);
  for (const run of runs) {
    const { day } = run;
    const { where, page, next, passed, nextText, wide, done } = await openCutoff(R, run);
    // お金の流れの関連する動き（実データの動きも作った動きも、分野に予算の使いみちがあるものをえらんでいる）
    check(where, 'お金の流れの関連する動き：動きの分野に、予算の使いみちがある', !!use, u.theme);
    if (use) {
      await page.evaluate(h => (window.location.hash = h), 'flow/' + encodeURIComponent(use.id));
      await page.waitForSelector('section.view[data-view="flow"]');
      await shown(page, `#flow/${use.id}`, use.name);
      // 日付・残りの日数・短いかっこ書き（.up-nw）は、行が折り返しても途中で折れない（1つの四角に収まる）
      const rel = await readMoves(page);
      const row = rel.find(r => r.t === strip(u.title));
      // 動きの行と同じ印（「公募中」、期限を過ぎたら、となりに「依頼済みの人だけ」）と、締切の日付の1行（期限まえは、そのあとに手順の期限）
      const wantChips = passed ? ['公募中', '依頼済みの人だけ'] : ['公募中'];
      const want = `${forms.deadlineLabel(u.deadline, day, forms.timeOf(p.statusText))}${passed ? '' : ` ・ ${nextText(next)}`}`;
      check(
        where,
        `お金の流れ：関連する動きの行も、印「${wantChips.join('」「')}」と「${want}」`,
        !!row && JSON.stringify(row.chips) === JSON.stringify(wantChips) && row.m.includes(strip(want)),
        rel
      );
      check(where, 'お金の流れ：関連する動きの行の日付・残りの日数・短いかっこ書き（「12月15日（火）」「あと1日」「（あと1日）」）は、途中で折れない', !!row && row.dates >= (passed ? 1 : 2) && row.broken.length === 0, row);
      const w2 = await wide();
      check(where, 'お金の流れ：横にはみ出さない', w2.doc <= w2.win, w2);
    }
    await done();
  }
}

/** アドレスの項目が、図に無いとき（checks/shared/nothere.cjs）。これまでは、黙って #flow/social に書きかえていた */
async function notHere(R) {
  for (const [width, scheme] of FRAMES) {
    const { where, page, arrive, fromHome, count, once, sayOf, done } = await openNotHere(R, [width, scheme]);
    await fromHome();
    const title = 'この項目は、お金の流れの図にありません。';
    const r = await arrive('flow/zz-もう無い項目', 'flow');
    await page.waitForSelector('#v-flow .fl-river a.fl-use');
    check(where, 'お金の流れ：図に無い項目を指すと、図の上に1行。図は出る', r.lines === 1 && r.line.startsWith(title) && (await count('#v-flow .fl-river a.fl-use')) === R.data.budget.use.length && r.first && r.ways.some(([h]) => h === '#flow'), r);
    check(where, 'お金の流れ：アドレスを書きかえない（黙って別の項目に変えない）', (await page.evaluate(() => decodeURIComponent(location.hash))) === '#flow/zz-もう無い項目', await page.evaluate(() => location.hash));
    check(where, 'お金の流れ：1回だけ読み上げる', once(r.said, sayOf(title, '下の図から、えらびなおせます。')), r.said);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-flow-${width}-${scheme}.png`) });
    await done();
  }
}

/**
 * この分野の、ウォッチ中の締切：並びはウォッチの画面と同じ（近い順。先に済ませる手順の期限を過ぎて、もう申請できないものは、締切が近くてもあと）。
 * 外した行は、もとの所に1行（「…を外しました。もどす」）で残り、もどすと同じ所にもどる。締切が同じ日のものどうしでも
 */
async function watched(R) {
  const { browser, data, today } = R;
  const use = data.budget.use.find(u => u.theme);
  const src = data.programs.find(p => p.deadline) || data.programs[0];
  const day = n => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const made = [['cut', 2, [{ what: '発行の依頼', date: day(-1) }]], ['far', 9, []], ['one', 5, []], ['two', 5, []]].map(([id, n, cutoffs]) => {
    const item = { ...src, id: `${cases.SYN}pond-${id}`, name: `作った補助金（${id}）`, status: 'open', theme: use.theme, deadline: day(n), statusText: '受付中', link: { name: 'ページ', url: 'https://example.go.jp/pond' }, cutoffs };
    delete item.sources;
    delete item.apply;
    delete item.short;
    return item;
  });
  const watch = { matters: [], conds: [], deadlines: made.map(p => ({ key: `prog:${p.id}`, title: p.name, date: p.deadline })), follow: [], seen: `${today}T00:00:00.000Z` };
  for (const size of SIZES) {
    const where = `ウォッチ中の締切の並び/${size.name}`;
    const { context, page } = await cases.open(browser, BASE, {
      options: { viewport: { width: size.width, height: size.height }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'yukue.watch', value: JSON.stringify(watch) }] }] } },
      files: { 'programs/curated.json': [...data.programs, ...made] }
    });
    await page.clock.setFixedTime(new Date(`${today}T03:00:00Z`));
    /** 並び：行の「外す」が指すもの。外した行は、その1行のことば */
    const rows = sel => page.$$eval(sel, els => els.map(li => li.querySelector('[data-drop]')?.dataset.drop.split('pond-')[1] ?? li.textContent.replace(/[\s\u200b]+/g, '')));
    await page.goto(BASE + '#watch');
    await page.waitForSelector('#w-dl [data-drop]');
    const onWatch = await rows('#w-dl li');
    await setHash(page, `flow/${use.id}`);
    await shown(page, `#flow/${use.id}`, use.name);
    await page.waitForSelector('#fl-watched [data-drop]');
    const n = () => page.locator('#fl-watched .mn-pn').innerText().then(t => Number(t.replace(/\D/g, '')));
    const before = await rows('#fl-watched li');
    check(where, 'お金の流れ：並びは、ウォッチの画面と同じ（近い順。手順の期限を過ぎたものは、締切が近くてもあと）', same(before, ['one', 'two', 'far', 'cut']) && same(onWatch, before) && (await n()) === 4, { before, onWatch });
    const take = id => page.click(`#fl-watched [data-drop$="pond-${id}"]`);
    const gone = id => `作った補助金（${id}）を外しました。もどす`;
    await take('one');
    await take('far');
    const after = await rows('#fl-watched li');
    check(where, 'お金の流れ：外した行は、もとの所に1行で残る。数は、いまウォッチしているもの', same(after, [gone('one'), 'two', gone('far'), 'cut']) && (await n()) === 2, after);
    await page.locator('#fl-watched li').first().getByRole('button', { name: 'もどす' }).click();
    const back = await rows('#fl-watched li');
    const at = await page.evaluate(() => document.activeElement?.dataset.drop ?? '');
    check(where, 'お金の流れ：もどすと同じ所にもどり、フォーカスは、その行の「外す」へ', same(back, ['one', 'two', gone('far'), 'cut']) && at.endsWith('pond-one') && (await n()) === 3, { back, at });
    await context.close();
  }
}

module.exports = { walk, everyItem, entrances, related, ask, calls, cutoffs, notHere, watched };
